import assert from "node:assert/strict";
import { test } from "node:test";
import { parseSpecial, specialModerationText } from "./special-config";

test("投票存储参与后可见和禁止改票的发帖设置", () => {
  const parsed = parseSpecial("POLL", {
    topic: "选主题", options: ["甲", "乙"], resultsVisibility: "AFTER_PARTICIPATION", allowChange: false,
  });
  assert.deepEqual(parsed?.config, {
    type: "POLL", topic: "选主题", options: [{ id: 1, label: "甲" }, { id: 2, label: "乙" }],
    maxChoices: 1, resultsAfterClose: false, resultsVisibility: "AFTER_PARTICIPATION", allowChange: false,
  });
});

test("抽奖接受最低参与人数并拒绝小于奖项数量的限制", () => {
  const endsAt = new Date(Date.now() + 3600000).toISOString();
  const input = { endsAt, prize: "纪念卡", winnerCount: 2, minParticipants: 5, eligibility: "社区活动说明" };
  const parsed = parseSpecial("LOTTERY", input)?.config;
  assert.equal(parsed && "minParticipants" in parsed ? parsed.minParticipants : undefined, 5);
  assert.throws(() => parseSpecial("LOTTERY", { ...input, minParticipants: 1 }), /最低参与人数/);
});

test("活动审核收集公开文案，不包含选项 ID、时间或控制字段", () => {
  const poll = parseSpecial("POLL", { topic: "活动主题", options: ["方案甲", "方案乙"] });
  assert.deepEqual(specialModerationText(poll?.config), ["活动主题", "方案甲", "方案乙"]);
  const rating = parseSpecial("RATING", { topic: "打分主题", options: ["项目"], description: "打分说明" });
  assert.deepEqual(specialModerationText(rating?.config), ["打分主题", "打分说明", "项目"]);
  const lottery = parseSpecial("LOTTERY", { prize: "奖品", topic: "抽奖主题", eligibility: "资格说明",
    endsAt: "2099-01-01T00:00:00Z", winnerCount: 1 });
  assert.deepEqual(specialModerationText(lottery?.config), ["抽奖主题", "奖品", "资格说明"]);
  assert.deepEqual(specialModerationText(null), []);
});

test("打分帖采用固定分制，兼容旧客户端传入的范围", () => {
  const input = { topic: "打分主题", options: ["项目"] };
  const config = parseSpecial("RATING", input)?.config;
  assert.ok(config?.type === "RATING");
  assert.equal(config.min, 2);
  assert.equal(config.max, 10);
  assert.deepEqual(parseSpecial("RATING", { ...input, min: 0, max: 100 })?.config, config);
});

test("竞猜和抽奖校验必填起止时间，投票打分问答允许留空截止时间", () => {
  const future = new Date(Date.now() + 3600_000).toISOString();
  assert.throws(
    () => parseSpecial("PREDICTION", { topic: "明天晴吗", options: ["晴", "雨"], endsAt: future }),
    { message: "请填写开始时间" },
  );
  assert.throws(
    () => parseSpecial("PREDICTION", { topic: "明天晴吗", options: ["晴", "雨"], startsAt: future }),
    { message: "请填写截止时间" },
  );
  assert.throws(
    () => parseSpecial("PREDICTION", { topic: "明天晴吗", options: ["晴", "雨"], startsAt: null, endsAt: future }),
    { message: "请填写开始时间" },
  );
  assert.throws(
    () => parseSpecial("PREDICTION", { topic: "明天晴吗", options: ["晴", "雨"], startsAt: future, endsAt: "" }),
    { message: "请填写截止时间" },
  );
  assert.throws(
    () => parseSpecial("LOTTERY", { prize: "纪念卡", winnerCount: 1 }),
    { message: "请填写截止时间" },
  );
  assert.throws(
    () => parseSpecial("PREDICTION", { topic: "明天晴吗", options: ["晴", "雨"], startsAt: "2099-01-01 12:00", endsAt: future }),
    { message: "开始时间必须使用带时区的 ISO 时间" },
  );
  assert.throws(
    () => parseSpecial("LOTTERY", { prize: "纪念卡", winnerCount: 1, endsAt: "2099-01-01 12:00" }),
    { message: "截止时间必须使用带时区的 ISO 时间" },
  );
  assert.equal(parseSpecial("POLL", { topic: "投票", options: ["甲", "乙"] })?.endsAt, null);
  assert.equal(parseSpecial("RATING", { topic: "打分", options: ["项目"] })?.endsAt, null);
  assert.equal(parseSpecial("QNA", { topic: "问答" })?.endsAt, null);
});
