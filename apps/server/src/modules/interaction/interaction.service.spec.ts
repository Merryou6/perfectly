import assert from "node:assert/strict";
import { mock, test } from "node:test";
import type { PermissionService } from "../../common/permissions/permission.service";
import type { PrismaService } from "../../prisma/prisma.service";
import type { AuthUser } from "../auth/current-user.decorator";
import type { FileService } from "../file/file.service";
import type { HookService } from "../hooks/hook.service";
import type { ModerationService } from "../moderation/moderation.service";
import { InteractionService } from "./interaction.service";

function setup(first: boolean) {
  const user: AuthUser = { sub: 8, role: "USER", username: "editor", sessionId: "test" };
  const post = { id: 17, authorId: 9, communityId: 2, sectionId: 4, status: "PUBLISHED", commentsEnabled: true,
    community: { status: "NORMAL" }, section: { status: "NORMAL" } };
  const parent = { id: 52, authorId: 10 };
  const comment = { id: 53, postId: post.id, parentId: parent.id, authorId: user.sub, status: "PENDING", body: "原文",
    updatedAt: new Date(), attachments: [], post };
  const current = { ...comment, status: "PUBLISHED" };
  const tx = {
    $queryRaw: async () => [{ id: post.id }],
    post: { findFirst: async () => post },
    comment: {
      findUnique: async () => comment,
      findFirst: async () => parent,
      findUniqueOrThrow: async () => current,
      updateMany: async () => ({ count: 1 }),
    },
    communityMember: { findUnique: async () => null },
  };
  let committed = false;
  const prisma = {
    ...tx,
    $transaction: async (fn: (client: typeof tx) => unknown) => {
      const result = await fn(tx);
      committed = true;
      return result;
    },
  } as unknown as PrismaService;
  const moderation = {
    evaluate: async () => ({ verdict: "PASS" }),
    contentStatus: () => "PUBLISHED",
    isFirstPublication: async () => first,
    record: async () => {},
    notifyCommentPublished: mock.fn((_tx: unknown, _post: unknown, _current: unknown, _parent: unknown) => {
      assert.equal(committed, false);
    }),
  };
  const dispatch = mock.fn(async (_communityId: unknown, _event: unknown, _data: unknown) => {
    assert.equal(committed, true);
    return null;
  });
  const files = { attachable: async () => [] } as unknown as FileService;
  const service = new InteractionService(prisma, {} as PermissionService, files,
    moderation as unknown as ModerationService, { dispatch } as unknown as HookService);
  return { service, user, comment, post, current, parent, moderation, dispatch, tx };
}

test("待审回复首次编辑通过后通知楼主，事务提交后触发回调", async () => {
  const { service, user, comment, post, current, parent, moderation, dispatch, tx } = setup(true);
  const result = await service.update(user, comment.id, { body: "修改后通过审核" });
  assert.equal(result.status, "PUBLISHED");
  assert.deepEqual(moderation.notifyCommentPublished.mock.calls[0].arguments, [tx, post, current, parent]);
  assert.deepEqual(dispatch.mock.calls[0].arguments, [post.communityId, "AFTER_COMMENT", { actor: user, post, comment: result }]);
});

test("曾发布过的回复不重复发送通知或发布回调", async () => {
  const { service, user, comment, moderation, dispatch } = setup(false);
  await service.update(user, comment.id, { body: "再次修改" });
  assert.equal(moderation.notifyCommentPublished.mock.callCount(), 0);
  assert.equal(dispatch.mock.callCount(), 0);
});
