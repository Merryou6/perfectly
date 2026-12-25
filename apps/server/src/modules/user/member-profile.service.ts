import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import type { EditMemberProfileInput, OwnMemberProfile, PublicMemberProfile } from "@perfectly/contracts";
import { randomUUID } from "node:crypto";
import type { Prisma } from "../../generated/prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import { publicAuthorPosts } from "../posts/public-author-posts";
import type { AuthUser } from "../auth/current-user.decorator";
import { PermissionService } from "../../common/permissions/permission.service";

export const profileImageLimit = 5 * 1024 ** 2;
type ProfileUpload = { buffer: Buffer; size: number };
export type ProfileUploads = { avatar?: ProfileUpload[]; cover?: ProfileUpload[] };

function picture(file: ProfileUpload | undefined) {
  if (!file) return;
  const { buffer } = file;
  if (file.size > profileImageLimit) throw new BadRequestException("图片不能超过 5 MiB");
  const mimeType = buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) ? "image/jpeg"
    : buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ? "image/png"
    : buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP" ? "image/webp" : null;
  if (!mimeType || buffer.length < 24) throw new BadRequestException("请选择有效的 JPEG、PNG 或 WebP 图片");
  return { content: new Uint8Array(buffer), mimeType };
}

const profileImagePath = (id: string) => "/api/v1/users/profile-images/" + id;

@Injectable()
export class MemberProfileService {
  constructor(private readonly prisma: PrismaService, private readonly permissions: PermissionService) {}

  async get(userId: number, viewer?: AuthUser): Promise<PublicMemberProfile> {
    const { birthDate, ...profile } = await this.read(userId, viewer);
    return profile;
  }

  async getOwn(userId: number): Promise<OwnMemberProfile> {
    return this.read(userId, { sub: userId });
  }

  private async read(userId: number, viewer?: Pick<AuthUser, "sub">): Promise<OwnMemberProfile> {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, status: "ACTIVE" },
      select: { id: true, username: true, displayName: true, avatarUrl: true, coverUrl: true, bio: true,
        birthDate: true, gender: true, interests: true, pinnedPostId: true },
    });
    if (!user) throw new NotFoundException("个人主页不存在或不可用");
    const pinned = user.pinnedPostId === null ? null : await this.prisma.post.findFirst({
      where: { ...publicAuthorPosts(userId), id: user.pinnedPostId,
        community: this.permissions.contentScope(viewer) }, select: { id: true },
    });
    const birthDate = user.birthDate?.toISOString().slice(0, 10) ?? null;
    return { ...user, birthDate, birthday: birthDate?.slice(5) ?? null,
      interests: Array.isArray(user.interests) ? user.interests.filter((item): item is string => typeof item === "string") : [],
      pinnedPostId: pinned?.id ?? null };
  }

  async save(userId: number, input: EditMemberProfileInput, uploads: ProfileUploads) {
    const avatar = picture(uploads.avatar?.[0]);
    const cover = picture(uploads.cover?.[0]);
    if ((avatar && input.removeAvatar) || (cover && input.removeCover)) throw new BadRequestException("替换和移除图片只能选择一种");
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: {
        displayName: input.displayName, bio: input.bio || null, interests: input.interests, gender: input.gender,
        birthDate: input.birthDate ? new Date(input.birthDate + "T00:00:00Z") : input.birthDate,
      } });
      const avatarUrl = await this.saveImage(tx, userId, "avatar", avatar, input.removeAvatar);
      const coverUrl = await this.saveImage(tx, userId, "cover", cover, input.removeCover);
      if (avatarUrl !== undefined || coverUrl !== undefined) {
        await tx.user.update({ where: { id: userId }, data: { avatarUrl, coverUrl } });
      }
    });
    return this.getOwn(userId);
  }

  private async saveImage(tx: Prisma.TransactionClient, userId: number, kind: "avatar" | "cover", image: ReturnType<typeof picture>, remove?: boolean) {
    if (!image && !remove) return;
    await tx.profileImage.deleteMany({ where: { userId, kind } });
    if (!image) return null;
    const id = randomUUID();
    await tx.profileImage.create({ data: { id, userId, kind, ...image } });
    return profileImagePath(id);
  }

  async image(id: string) {
    const url = profileImagePath(id);
    const image = await this.prisma.profileImage.findFirst({
      where: { id, user: { status: "ACTIVE", OR: [{ avatarUrl: url }, { coverUrl: url }] } },
      select: { mimeType: true, content: true },
    });
    if (!image) throw new NotFoundException("图片不存在");
    return image;
  }

  async pin(userId: number, postId: number | null) {
    if (postId === undefined) throw new BadRequestException("请选择要置顶的帖子");
    await this.prisma.$transaction(async (tx) => {
      if (postId !== null && !await tx.post.count({ where: { ...publicAuthorPosts(userId), id: postId } })) {
        throw new BadRequestException("只能置顶自己已公开的帖子");
      }
      await tx.user.update({ where: { id: userId }, data: { pinnedPostId: postId } });
    });
    const { birthDate, ...profile } = await this.getOwn(userId);
    return profile;
  }
}
