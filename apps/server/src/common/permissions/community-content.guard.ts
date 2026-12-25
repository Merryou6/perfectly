import { applyDecorators, BadRequestException, Injectable, NotFoundException, SetMetadata, UseGuards,
  type CanActivate, type ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import type { AuthUser } from "../../modules/auth/current-user.decorator";
import { JwtAuthGuard } from "../../modules/auth/jwt-auth.guard";
import { PrismaService } from "../../prisma/prisma.service";
import { PermissionService } from "./permission.service";

const scopeKey = Symbol("communityContentScope");
type ContentScope = "communityId" | "id" | "post" | "comment";

export function RequireCommunityContent(scope: ContentScope = "communityId") {
  return applyDecorators(SetMetadata(scopeKey, scope), UseGuards(CommunityContentGuard));
}

@Injectable()
class CommunityContentGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly auth: JwtAuthGuard,
    private readonly prisma: PrismaService, private readonly permissions: PermissionService) {}

  async canActivate(context: ExecutionContext) {
    const scope = this.reflector.get<ContentScope>(scopeKey, context.getHandler());
    const request = context.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const value = request.params[scope === "communityId" ? scope : "id"];
    if (typeof value !== "string" || !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
      throw new BadRequestException("无效的资源 ID");
    }
    const id = Number(value);
    let communityId = id;
    if (scope === "post") {
      const post = await this.prisma.post.findFirst({ where: { id, status: "PUBLISHED" }, select: { communityId: true } });
      if (!post) throw new NotFoundException("帖子不存在或不可见");
      communityId = post.communityId;
    } else if (scope === "comment") {
      const comment = await this.prisma.comment.findUnique({ where: { id }, select: { post: { select: { communityId: true } } } });
      if (!comment) throw new NotFoundException("评论不存在");
      communityId = comment.post.communityId;
    }
    await this.permissions.assertCanReadCommunity(request.user ?? await this.auth.optional(request.headers.authorization), communityId);
    return true;
  }
}
