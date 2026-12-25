import assert from "node:assert/strict";
import { test } from "node:test";
import { postingCapability, type PostingCommunity } from "./posting-capability";
import { PermissionService } from "./permission.service";
import { CommunityService } from "../../modules/community/community.service";
import type { AuthUser } from "../../modules/auth/current-user.decorator";

const regular = { role: "USER", sub: 2 } as AuthUser;
const owner = { ...regular, sub: 1 };
const platformAdmin = { ...regular, role: "ADMIN" } as AuthUser;
const community: PostingCommunity = { id: 4, ownerId: 1, memberPostingOnly: true, status: "NORMAL" };
const approved = { id: 8, role: "MEMBER", status: "APPROVED", postingRestricted: false };
const restricted = { ...approved, postingRestricted: true };
const restrictedAdmin = { ...restricted, role: "ADMIN" };

test("posting capability respects lifecycle, privileged exceptions, restrictions and approved membership", () => {
  const frozen = { ...community, status: "FROZEN" } as const;
  const publicPosting = { ...community, memberPostingOnly: false };
  assert.equal(postingCapability(platformAdmin, frozen, restricted).allowed, false);
  assert.equal(postingCapability(owner, frozen, null).allowed, false);
  assert.equal(postingCapability(platformAdmin, community, restricted).allowed, true);
  assert.equal(postingCapability(owner, community, restricted).allowed, true);
  assert.deepEqual(postingCapability(regular, community, restrictedAdmin), { allowed: false, reason: "你在该社区的发帖权限已受限" });
  assert.deepEqual(postingCapability(regular, community, { ...approved, status: "PENDING" }), { allowed: false, reason: "加入社区后才能发布帖子" });
  assert.equal(postingCapability(regular, community, approved).allowed, true);
  assert.equal(postingCapability(regular, publicPosting, null).allowed, false);
  assert.equal(postingCapability(platformAdmin, community, null).allowed, false);
  assert.equal(postingCapability(regular, publicPosting, restricted).allowed, false);
});

test("viewer projection and the create/edit write guard agree with a restricted community administrator", async () => {
  const prisma = {
    community: { findUnique: async () => community },
    communityMember: { findUnique: async ({ select, where }: { select: Record<string, boolean>; where: unknown }) => {
      assert.equal(select.postingRestricted, true);
      assert.deepEqual(where, { communityId_userId: { communityId: 4, userId: 2 } });
      return restrictedAdmin;
    } },
    communityJoinRequest: { findFirst: async () => null },
    $transaction: (queries: Promise<unknown>[]) => Promise.all(queries),
  };
  const permissions = new PermissionService(prisma as never);
  const service = new CommunityService(prisma as never, permissions, {} as never);
  const viewer = await service.getViewerState(4, regular);
  assert.equal(viewer.membership?.postingRestricted, true);
  assert.deepEqual(viewer.posting, { allowed: false, reason: "你在该社区的发帖权限已受限" });
  await assert.rejects(permissions.assertCanPost(regular, community), /你在该社区的发帖权限已受限/);
  assert.deepEqual((await service.getViewerState(4, platformAdmin)).posting, { allowed: true });
  await assert.doesNotReject(permissions.assertCanPost(platformAdmin, community));
});
