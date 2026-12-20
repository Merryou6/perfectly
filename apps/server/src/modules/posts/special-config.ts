import { BadRequestException } from "@nestjs/common";

function object(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new BadRequestException("活动配置必须是对象");
  return value as Record<string, unknown>;
}

function text(value: unknown, label: string, limit = 100) {
  if (typeof value !== "string" || !value.trim() || value.length > limit) throw new BadRequestException(`${label} 必须填写且不超过 ${limit} 字`);
  return value.trim();
}

function integer(value: unknown, label: string, min: number, max: number) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw new BadRequestException(`${label} 必须是 ${min}–${max} 之间的整数`);
  }
  return value;
}

function time(value: unknown, label: string, required = false) {
  if (value === undefined) {
    if (required) throw new BadRequestException(`请填写${label}`);
    return null;
  }
  if (required && (value === null || (typeof value === "string" && !value.trim()))) {
    throw new BadRequestException(`请填写${label}`);
  }
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(Date.parse(value))) {
    throw new BadRequestException(`${label}必须使用带时区的 ISO 时间`);
  }
  return new Date(value);
}

function options(value: unknown, minimum: number) {
  if (!Array.isArray(value) || value.length < minimum || value.length > 20) throw new BadRequestException(`需要 ${minimum}–20 个选项`);
  const values = value.map((option) => text(option, "选项"));
  if (new Set(values).size !== values.length) throw new BadRequestException("活动选项不能重复");
  return values.map((label, index) => ({ id: index + 1, label }));
}

export function parseSpecial(type: string, input: unknown) {
  if (type === "NORMAL") {
    if (input !== undefined) throw new BadRequestException("普通帖子不接受活动配置");
    return null;
  }
  const props = type === "QNA" && input === undefined ? {} : object(input);
  const startsAt = time(props.startsAt, "开始时间", type === "PREDICTION");
  const endsAt = time(props.endsAt, "截止时间", type === "LOTTERY" || type === "PREDICTION");
  if (endsAt && (endsAt <= new Date() || (startsAt && endsAt <= startsAt))) throw new BadRequestException("结束时间必须晚于当前时间及开始时间");
  const allowChange = typeof props.allowChange === "boolean" ? props.allowChange : undefined;
  const resultsVisibility = props.resultsVisibility === "AFTER_CLOSE" || props.resultsVisibility === "AFTER_PARTICIPATION"
    ? props.resultsVisibility : undefined;
  switch (type) {
    case "POLL": {
      const entries = options(props.options, 2);
      const maxChoices = integer(props.maxChoices ?? 1, "最多选择数量", 1, entries.length);
      return { startsAt, endsAt, config: { type, topic: text(props.topic, "投票主题"), options: entries, maxChoices, resultsAfterClose: props.resultsAfterClose === true, ...(allowChange === undefined ? {} : { allowChange }), ...(resultsVisibility ? { resultsVisibility } : {}) } };
    }
    case "RATING": {
      const min = integer(props.min ?? 1, "最低分", 0, 99);
      const max = integer(props.max ?? 5, "最高分", min + 1, 100);
      return { startsAt, endsAt, config: { type, topic: text(props.topic, "打分主题"), options: options(props.options, 1), min, max,
        description: props.description ? text(props.description, "打分说明", 500) : "", ...(allowChange === undefined ? {} : { allowChange }) } };
    }
    case "LOTTERY": {
      const winnerCount = integer(props.winnerCount, "中奖人数", 1, 100);
      const minParticipants = props.minParticipants === undefined ? undefined : integer(props.minParticipants, "最低参与人数", winnerCount, 1000000);
      return { startsAt, endsAt, config: { type, prize: text(props.prize, "奖品", 255), winnerCount,
        ...(props.topic ? { topic: text(props.topic, "抽奖主题") } : {}),
        memberOnly: props.memberOnly === true, ...(minParticipants === undefined ? {} : { minParticipants }),
        ...(props.eligibility ? { eligibility: text(props.eligibility, "参与资格说明", 240) } : {}) } };
    }
    case "PREDICTION":
      return { startsAt, endsAt, config: { type, topic: text(props.topic, "竞猜问题"), options: options(props.options, 2),
        ...(allowChange === undefined ? {} : { allowChange }), ...(resultsVisibility ? { resultsVisibility } : {}) } };
    case "QNA":
      return { startsAt, endsAt, config: { type, ...(props.topic ? { topic: text(props.topic, "问答主题") } : {}),
        ...(allowChange === undefined ? {} : { allowChange }) } };
    default:
      throw new BadRequestException("不支持的帖子类型");
  }
}

/** Only text fields visible to readers; skip timestamps, IDs, and rule flags. */
export function specialModerationText(config: unknown): string[] {
  if (!config || typeof config !== "object" || Array.isArray(config)) return [];
  const value = config as Record<string, unknown>;
  const labels = Array.isArray(value.options) ? value.options.map((option: unknown) =>
    option && typeof option === "object" && "label" in option ? option.label : null) : [];
  return [value.topic, value.description, value.prize, value.eligibility, ...labels]
    .filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0);
}
