import assert from "node:assert/strict";
import test from "node:test";
import { runProgram, validateProgram } from "../src/modules/hooks/hook-program";

test("hook programs can match only guest viewers with typed public settings", () => {
  const program = validateProgram("AFTER_POST_VIEW", {
    when: [
      { field: "actor.signedIn", op: "eq", value: false },
      { field: "community.memberPostingOnly", op: "eq", value: true },
      { field: "post.id", op: "eq", value: 29 },
    ],
    actions: [{ type: "ANNOUNCE", text: "游客读帖" }],
  });
  const scenario = { "actor.signedIn": false, "community.memberPostingOnly": true, "post.id": 29 };
  assert.equal(runProgram(program, scenario).length, 1);
  assert.deepEqual(runProgram(program, { ...scenario, "actor.signedIn": true }), []);
  assert.deepEqual(runProgram(program, { ...scenario, "post.id": 30 }), []);
});

test("hook rejects mis-typed conditions and unavailable fields or actions", () => {
  const actions = [{ type: "ANNOUNCE", text: "社区提示" }];
  assert.throws(() => validateProgram("AFTER_POST_VIEW", { when: [{ field: "actor.signedIn", op: "eq", value: "false" }], actions }), /boolean/);
  assert.throws(() => validateProgram("USER_ONLINE", { when: [{ field: "post.id", op: "eq", value: 29 }], actions }), /未开放/);
  assert.throws(() => validateProgram("BEFORE_POST_VIEW", { actions }), /不可用于/);
});
