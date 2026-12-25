import assert from "node:assert/strict";
import test from "node:test";
import type { CommunitySummary, CommunityViewerState, User } from "@perfectly/contracts";
import { communityPosting } from "../../src/utils/community-posting";

const user = { id: 1, role: "USER" } as User;
const community = { ownerId: 5, status: "NORMAL", memberPostingOnly: false } as CommunitySummary;
const restricted = { membership: { id: 9, role: "MEMBER", status: "APPROVED", postingRestricted: true }, joinRequest: null } as CommunityViewerState;

test("community posting fails closed until viewer is loaded and prefers the server decision", () => {
  assert.equal(communityPosting(user, community, null).allowed, false);
  assert.deepEqual(communityPosting(user, community, restricted), { allowed: false, reason: "你在此社区已被限制发帖" });
  const decision = { allowed: false, reason: "服务器给出的限制说明" } as const;
  assert.deepEqual(communityPosting(user, community, { membership: null, joinRequest: null, posting: decision }), decision);
  assert.deepEqual(communityPosting(user, community, { ...restricted, posting: { allowed: true } }), { allowed: true });
});

test("privileged accounts bypass posting restrictions after joining and every community needs approval", () => {
  assert.equal(communityPosting({ ...user, id: 5 }, community, restricted).allowed, true);
  assert.equal(communityPosting({ ...user, role: "ADMIN" }, community, restricted).allowed, true);
  assert.equal(communityPosting(user, community, { membership: null, joinRequest: null }).allowed, false);
  assert.equal(communityPosting({ ...user, role: "ADMIN" }, community, { membership: null, joinRequest: null }).allowed, false);
});
