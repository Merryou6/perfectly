import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { ForbiddenException, NotFoundException } from "@nestjs/common";
import { PermissionService } from "../../common/permissions/permission.service";
import type { PrismaService } from "../../prisma/prisma.service";
import type { AuthUser } from "../auth/current-user.decorator";
import type { HookService } from "../hooks/hook.service";
import type { FileService } from "../file/file.service";
import type { ModerationService } from "../moderation/moderation.service";
import { PostsService } from "./posts.service";

const postId = 8;
const communityId = 3;
const author: AuthUser = {
  sub: 12,
  username: "author",
  role: "USER",
  sessionId: "author-session",
};
const otherUser: AuthUser = {
  sub: 13,
  username: "other",
  role: "USER",
  sessionId: "other-session",
};

function setup(status: "PUBLISHED" | "DELETED" = "PUBLISHED") {
  const post = {
    findUnique: mock.fn(() => ({ authorId: author.sub, communityId, status })),
    findFirst: mock.fn(),
    updateMany: mock.fn(() => ({ count: 1 })),
  };
  const moderation = { review: mock.fn(), ownerDeleted: mock.fn() };
  const tx = { post };
  const prisma = {
    $transaction: async (fn: (client: typeof tx) => unknown) => fn(tx),
    post,
    community: { findUnique: async () => ({ ownerId: 24 }) },
    communityMember: { findUnique: async () => null },
  } as unknown as PrismaService;
  return { service: new PostsService(prisma, new PermissionService(prisma), {} as FileService, moderation as unknown as ModerationService, {} as HookService), post, moderation };
}

test("普通用户不能修改或删除他人的帖子", async () => {
  const { service, post } = setup();

  await assert.rejects(service.update(otherUser, postId, { body: "新正文" }), ForbiddenException);
  await assert.rejects(service.remove(otherUser, postId), ForbiddenException);
  assert.equal(post.updateMany.mock.callCount(), 0);
});

test("作者删除帖子时将状态设为 DELETED", async () => {
  const { service, post } = setup();

  await service.remove(author, postId);

  assert.equal(post.updateMany.mock.callCount(), 1);
  assert.deepEqual(post.updateMany.mock.calls[0].arguments, [
    { where: { id: postId, status: { not: "DELETED" } }, data: { status: "DELETED" } },
  ]);
});

test("平台管理员可以删除他人的帖子", async () => {
  const { service, moderation } = setup();

  await service.remove({ ...otherUser, role: "ADMIN" }, postId);

  assert.equal(moderation.review.mock.callCount(), 1);
});

test("已删除帖子无法查询、修改或再次删除", async () => {
  const { service, post } = setup("DELETED");

  await assert.rejects(service.get(postId), NotFoundException);
  await assert.rejects(service.update(author, postId, { body: "新正文" }), NotFoundException);
  await assert.rejects(service.remove(author, postId), NotFoundException);

  assert.equal(post.findFirst.mock.callCount(), 1);
  assert.deepEqual(post.findFirst.mock.calls[0].arguments[0].where, {
    id: postId,
    status: "PUBLISHED",
  });
  assert.equal(post.updateMany.mock.callCount(), 0);
});
