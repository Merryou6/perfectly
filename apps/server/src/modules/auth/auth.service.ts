import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import type { UserRole } from "@perfectly/contracts";
import bcrypt from "bcrypt";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { Prisma } from "../../generated/prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import type { ChangePasswordDto } from "../user/dto/change-password.dto";
import type { AuthUser } from "./current-user.decorator";
import { AuthSessionEvents } from "./auth-session.events";
import { LoginDto } from "./dto/login.dto";
import { RegisterDto } from "./dto/register.dto";

export const ACCESS_TOKEN_SECONDS = 7200;
const BROWSER_SESSION_MS = 400 * 24 * 60 * 60 * 1000;
const refreshHash = (value: string) => createHash("sha256").update(value).digest("hex");

const publicUserSelect = {
  id: true,
  username: true,
  displayName: true,
  avatarUrl: true,
  role: true,
  status: true,
  createdAt: true,
} as const;

type SessionUser = Prisma.UserGetPayload<{ select: typeof publicUserSelect }>;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly events: AuthSessionEvents,
  ) {}

  async register(dto: RegisterDto) {
    this.assertPasswordPolicy(dto.password);
    const username = dto.username.trim();
    const existing = await this.prisma.user.findUnique({ where: { username } });
    if (existing) {
      throw new ConflictException("用户名已被占用");
    }

    const passwordHash = await bcrypt.hash(dto.password, 10);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: { username, passwordHash, displayName: dto.displayName?.trim() || username },
          select: publicUserSelect,
        });
        return this.issueSession(user, tx, dto.autoLogin);
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("用户名已被占用");
      }
      throw error;
    }
  }

  async login(dto: LoginDto) {
    const username = dto.username.trim();
    const result = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: number }[]>`SELECT id FROM user WHERE username = ${username} FOR UPDATE`;
      if (!rows.length) return { error: "用户名或密码错误" };
      const user = await tx.user.findUniqueOrThrow({ where: { id: rows[0].id } });
      const now = new Date();
      if (user.loginLockedUntil && user.loginLockedUntil > now) return { error: "账号已临时锁定，请 15 分钟后重试" };
      const valid = Buffer.byteLength(dto.password) <= 72 && await bcrypt.compare(dto.password, user.passwordHash);
      if (!valid || user.status !== "ACTIVE") {
        if (user.status === "ACTIVE") {
          const failedLogins = (user.loginLockedUntil ? 0 : user.failedLogins) + 1;
          await tx.user.update({
            where: { id: user.id }, data: { failedLogins, loginLockedUntil: failedLogins >= 5 ? new Date(+now + 15 * 60_000) : null },
          });
        }
        return { error: "用户名或密码错误" };
      }
      const safeUser = await tx.user.update({
        where: { id: user.id }, data: { failedLogins: 0, loginLockedUntil: null }, select: publicUserSelect,
      });
      return { session: await this.issueSession(safeUser, tx, dto.autoLogin) };
    });
    if (!result.session) throw new UnauthorizedException(result.error);
    const { body: { user: account }, sessionId } = result.session;
    this.events.emit("online", { sub: account.id, username: account.username, role: account.role, sessionId } satisfies AuthUser);
    return result.session;
  }

  async refresh(sessionId: string, value: string | undefined) {
    if (!value) throw new UnauthorizedException("登录状态已失效，请重新登录");
    const now = new Date();
    const where = {
      id: sessionId, refreshHash: refreshHash(value), revokedAt: null,
      expiresAt: { gt: now }, user: { status: "ACTIVE" as const },
    };
    return this.prisma.$transaction(async (tx) => {
      const expiresAt = new Date(+now + BROWSER_SESSION_MS);
      const { count } = await tx.authSession.updateMany({ where, data: { expiresAt } });
      if (!count) throw new UnauthorizedException("登录状态已失效，请重新登录");
      const { persistent, user } = await tx.authSession.findUniqueOrThrow({
        where: { id: sessionId },
        select: { persistent: true, user: { select: publicUserSelect } },
      });
      return {
        sessionId,
        body: { ...(await this.issueAccess(user, sessionId, tx)), sessionId },
        cookie: persistent ? { value, expires: expiresAt } : undefined,
      };
    });
  }

  async getProfile(userId: number) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: publicUserSelect,
    });
    if (!user || user.status !== "ACTIVE") {
      throw new UnauthorizedException("登录状态已失效");
    }
    return this.withCommunityScope(user, this.prisma);
  }

  async logout(user: AuthUser) {
    await this.prisma.authSession.updateMany({
      where: {
        id: user.sessionId,
        userId: user.sub,
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });
    return null;
  }

  async logoutBrowserSession(sessionId: string, value: string) {
    await this.prisma.authSession.updateMany({
      where: { id: sessionId, refreshHash: refreshHash(value), revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return null;
  }

  async changePassword(user: AuthUser, dto: ChangePasswordDto) {
    this.assertPasswordPolicy(dto.newPassword);
    const currentUser = await this.prisma.user.findUnique({
      where: { id: user.sub },
      select: { passwordHash: true },
    });
    if (!currentUser) {
      throw new UnauthorizedException("登录状态已失效");
    }

    const valid = await bcrypt.compare(dto.oldPassword, currentUser.passwordHash);
    if (!valid) {
      throw new BadRequestException("原密码不正确");
    }
    if (await bcrypt.compare(dto.newPassword, currentUser.passwordHash)) {
      throw new BadRequestException("新密码不能与原密码相同");
    }

    const passwordHash = await bcrypt.hash(dto.newPassword, 10);
    return this.prisma.$transaction(async (tx) => {
      const changed = await tx.user.updateMany({
        where: { id: user.sub, status: "ACTIVE", passwordHash: currentUser.passwordHash },
        data: { passwordHash, failedLogins: 0, loginLockedUntil: null },
      });
      if (!changed.count) throw new ConflictException("账号已变化，请重新登录");
      const previous = await tx.authSession.findUnique({
        where: { id: user.sessionId },
        select: { refreshHash: true, persistent: true },
      });
      const updated = await tx.user.findUniqueOrThrow({ where: { id: user.sub }, select: publicUserSelect });
      await tx.authSession.updateMany({
        where: { userId: updated.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      return this.issueSession(updated, tx, previous?.refreshHash ? previous.persistent : undefined);
    });
  }

  private async withCommunityScope<T extends { id: number; role: UserRole }>(user: T, tx: Prisma.TransactionClient) {
    const managed = user.role === "ADMIN" ? [] : await tx.community.findMany({
      where: { OR: [{ ownerId: user.id }, { members: { some: { userId: user.id, role: "ADMIN", status: "APPROVED" } } }] },
      select: { id: true }, orderBy: { id: "asc" },
    });
    return {
      ...user,
      moderationRole: user.role === "ADMIN" ? "PLATFORM_ADMIN" as const : managed.length ? "COMMUNITY_ADMIN" as const : "USER" as const,
      communityIds: managed.map(({ id }) => id),
    };
  }

  private async issueSession(user: SessionUser, tx: Prisma.TransactionClient, persistent?: boolean) {
    const sessionId = randomUUID();
    const value = persistent === undefined ? undefined : randomBytes(32).toString("hex");
    const expiresAt = new Date(Date.now() + (value ? BROWSER_SESSION_MS : ACCESS_TOKEN_SECONDS * 1000));
    await tx.authSession.create({
      data: { id: sessionId, userId: user.id, expiresAt, refreshHash: value && refreshHash(value), persistent },
    });
    const access = await this.issueAccess(user, sessionId, tx);
    return {
      sessionId,
      body: value ? { ...access, sessionId } : access,
      cookie: value ? { value, expires: persistent ? expiresAt : undefined } : undefined,
    };
  }

  private async issueAccess(user: SessionUser, sessionId: string, tx: Prisma.TransactionClient) {
    const token = await this.jwt.signAsync({
      sub: user.id,
      username: user.username,
      role: user.role,
      sessionId,
    });
    return {
      token,
      expiresIn: ACCESS_TOKEN_SECONDS,
      user: await this.withCommunityScope(user, tx),
    };
  }

  private assertPasswordPolicy(password: string) {
    if (Buffer.byteLength(password) > 72) throw new BadRequestException("密码 UTF-8 编码不能超过 72 字节");
    const categories = [
      /[a-z]/.test(password),
      /[A-Z]/.test(password),
      /\d/.test(password),
      /[^A-Za-z0-9]/.test(password),
    ].filter(Boolean).length;
    if (categories < 2) {
      throw new BadRequestException(
        "密码至少包含小写字母、大写字母、数字、特殊符号中的两类",
      );
    }
  }
}
