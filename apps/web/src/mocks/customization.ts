import type {
  CustomField, CustomFieldInput, CustomFieldValue, EditableProfileFields, FieldLimits, FieldValue,
  Leaderboard, LeaderboardInput, LeaderboardResult, ProfileCardConfig, PublicProfileCard, User,
} from "@perfectly/contracts";
import type { MockState } from "./fixtures";
import { body, canManage, communityById, inputText, membershipOf, MockError, positiveInt, sessionAccount, type MockContext, type MockRoute } from "./router";

const dayMs = 86_400_000;
const member = (state: MockState, communityId: number, userId: number) => membershipOf(state, communityId, userId)?.status === "APPROVED";
const identity = ({ id, username, displayName, avatarUrl, avatarFileId }: User) => ({ id, username, displayName, avatarUrl, avatarFileId });

function scope(context: MockContext) {
  const { state } = context;
  const communityId = communityById(state, positiveInt(context.params[1])).id;
  return { state, communityId, fields: (state.customFields ?? []).filter((field) => field.communityId === communityId) };
}

function management(context: MockContext) {
  const result = scope(context);
  const { user } = sessionAccount(context).account;
  if (!canManage(result.state, result.communityId, user)) throw new MockError(403, "只有社区管理员可以管理自定义信息");
  return result;
}

function scopedField(fields: CustomField[], id: unknown) {
  const fieldId = positiveInt(id);
  const field = fields.find((field) => field.id === fieldId);
  if (!field) throw new MockError(404, "字段不属于当前社区或不存在");
  return field;
}

function date(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

function valueFor(field: Pick<CustomField, "type" | "limits">, value: unknown): FieldValue {
  if (value === null) return null;
  const limits = field.limits ?? {};
  if (field.type === "TEXT") return inputText(value, limits.maxLength ?? 200, "字段内容") || null;
  if (field.type === "NUMBER" && typeof value === "number" && Number.isFinite(value) &&
      value >= (limits.min ?? -Infinity) && value <= (limits.max ?? Infinity)) return value;
  if (field.type === "BOOLEAN" && typeof value === "boolean") return value;
  if (field.type === "DATE" && date(value) && (!limits.earliest || value >= limits.earliest) &&
      (!limits.latest || value <= limits.latest)) return value;
  throw new MockError(422, "字段值不符合类型或取值范围");
}

function checkedLimits(type: CustomField["type"], limits: FieldLimits = {}): FieldLimits {
  if (!limits || typeof limits !== "object" || Array.isArray(limits)) throw new MockError(400, "字段限制格式无效");
  if (type === "TEXT" && Object.keys(limits).every((key) => key === "maxLength")) {
    const length = limits.maxLength;
    if (length === undefined || (Number.isInteger(length) && length >= 1 && length <= 1000)) return limits;
  }
  if (type === "NUMBER" && Object.keys(limits).every((key) => key === "min" || key === "max") &&
      (limits.min === undefined || Number.isFinite(limits.min)) && (limits.max === undefined || Number.isFinite(limits.max)) &&
      (limits.min ?? -Infinity) <= (limits.max ?? Infinity)) return limits;
  if (type === "DATE" && Object.keys(limits).every((key) => key === "earliest" || key === "latest") &&
      (limits.earliest === undefined || date(limits.earliest)) && (limits.latest === undefined || date(limits.latest)) &&
      (!limits.earliest || !limits.latest || limits.earliest <= limits.latest)) return limits;
  if (type === "BOOLEAN" && !Object.keys(limits).length) return {};
  throw new MockError(422, "字段限制无效");
}

function fieldDefinition(input: CustomFieldInput): CustomFieldInput {
  const key = inputText(input.key, 40, "字段标识");
  const name = inputText(input.name, 60, "字段名称");
  if (!name || !/^[A-Za-z][A-Za-z0-9_]*$/.test(key)) throw new MockError(400, "请填写字段名称及英文标识");
  if (!["TEXT", "NUMBER", "BOOLEAN", "DATE"].includes(input.type) || !["PUBLIC", "MEMBERS", "PRIVATE"].includes(input.visibility) ||
      !["USER", "ADMIN"].includes(input.editableBy) || typeof input.required !== "boolean") throw new MockError(400, "字段配置无效");
  const limits = checkedLimits(input.type, input.limits);
  const defaultValue = valueFor({ type: input.type, limits }, input.defaultValue ?? null);
  return { key, name, description: inputText(input.description ?? "", 200, "字段说明"), limits, defaultValue,
    type: input.type, visibility: input.visibility, editableBy: input.editableBy, required: input.required };
}

function findMember(state: MockState, id: number, userId: number) {
  const user = state.accounts.find(({ user }) => user.id === userId && user.status === "ACTIVE")?.user;
  if (!user || !member(state, id, userId)) throw new MockError(404, "社区成员不存在");
  return user;
}

function storedValue(state: MockState, field: CustomField, userId: number) {
  return state.customFieldValues?.find((entry) => entry.fieldId === field.id && entry.userId === userId)?.value ?? field.defaultValue;
}

function editableFields(context: MockContext): EditableProfileFields {
  const { state, communityId, fields } = scope(context);
  const { user } = sessionAccount(context).account;
  const target = findMember(state, communityId, positiveInt(context.params[2]));
  const manager = canManage(state, communityId, user);
  if (!manager && user.id !== target.id) throw new MockError(403, "不能读取其他成员的字段值");
  return { user: identity(target), items: fields.filter((field) => field.active && (manager || field.visibility !== "PRIVATE" || field.editableBy === "USER"))
    .map((field) => ({ field, value: storedValue(state, field, target.id), canEdit: manager || field.editableBy === "USER" })) };
}

function publicCard(context: MockContext): PublicProfileCard {
  const { state, communityId, fields } = scope(context);
  const target = findMember(state, communityId, positiveInt(context.params[2]));
  const viewer = context.request.headers.Authorization ? sessionAccount(context).account.user : undefined;
  const isMember = !!viewer && (member(state, communityId, viewer.id) || canManage(state, communityId, viewer));
  return {
    user: identity(target),
    fields: (state.communityProfileFields?.[communityId] ?? []).flatMap((id) => {
      const field = fields.find((item) => item.id === id && item.active &&
        (item.visibility === "PUBLIC" || (item.visibility === "MEMBERS" && isMember)));
      return field ? [{ id, name: field.name, value: storedValue(state, field, target.id) }] : [];
    }),
  };
}

function rankingField(fields: CustomField[], id: number) {
  return fields.find((field) => field.id === id && field.active && field.type === "NUMBER" && field.visibility === "PUBLIC");
}

function boardDefinition(fields: CustomField[], input: LeaderboardInput): LeaderboardInput {
  const name = inputText(input.name, 60, "榜单名称");
  const fieldId = positiveInt(input.fieldId);
  if (!rankingField(fields, fieldId)) throw new MockError(422, "排行榜只能使用启用的公开数值字段");
  if (!name || !["ALL_TIME", "WEEK", "MONTH"].includes(input.period) || !["ASC", "DESC"].includes(input.sort) ||
      !Number.isInteger(input.limit) || input.limit < 1 || input.limit > 100) throw new MockError(422, "排行榜配置无效");
  return { name, description: inputText(input.description ?? "", 200, "榜单说明"), fieldId,
    period: input.period, sort: input.sort, limit: input.limit };
}

export function leaderboardResult(state: MockState, board: Leaderboard, now: number): LeaderboardResult {
  const cutoff = board.period === "ALL_TIME" ? -Infinity : now - (board.period === "WEEK" ? 7 : 30) * dayMs;
  const rows = (state.customFieldValues ?? []).flatMap(({ fieldId, userId, value, updatedAt }) => {
    if (fieldId !== board.fieldId || typeof value !== "number" || Date.parse(updatedAt) < cutoff ||
        !member(state, board.communityId, userId)) return [];
    const { user } = state.accounts.find(({ user }) => user.id === userId && user.status === "ACTIVE") ?? {};
    return user ? [{ user: identity(user), value }] : [];
  }).sort((a, b) => (board.sort === "DESC" ? b.value - a.value : a.value - b.value) || a.user.id - b.user.id)
    .slice(0, board.limit);
  let rank = 0;
  return { leaderboard: board, calculatedAt: new Date(now).toISOString(), entries: rows.map((row, index) => {
    if (!index || rows[index - 1].value !== row.value) rank = index + 1;
    return { ...row, rank };
  }) };
}

export const customizationRoutes: MockRoute[] = [
  ["GET", /^\/communities\/(\d+)\/customization$/, (context) => {
    const { state, communityId, fields } = management(context);
    return { fields, fieldIds: state.communityProfileFields?.[communityId] ?? [],
      boards: (state.leaderboards ?? []).filter((item) => item.communityId === communityId) };
  }],
  ["POST", /^\/communities\/(\d+)\/custom-fields$/, (context) => {
    const { state, communityId, fields } = management(context);
    const definition = fieldDefinition(body(context.request));
    if (fields.some(({ key }) => key.toLowerCase() === definition.key.toLowerCase())) throw new MockError(409, "字段标识已存在");
    const field: CustomField = { ...definition, id: state.nextId++, communityId, active: true, createdAt: new Date().toISOString() };
    (state.customFields ??= []).push(field);
    return field;
  }],
  ["PATCH", /^\/communities\/(\d+)\/custom-fields\/(\d+)$/, (context) => {
    const { state, fields } = management(context);
    const field = scopedField(fields, context.params[2]);
    const input = body<Partial<CustomFieldInput> & { active?: boolean }>(context.request);
    if ((input.type !== undefined && field.type !== input.type) || (input.key !== undefined && field.key !== input.key)) {
      throw new MockError(409, "字段类型和标识已固定，历史值继续保留");
    }
    if (input.active !== undefined && typeof input.active !== "boolean") throw new MockError(400, "字段状态无效");
    const next = fieldDefinition({ ...field, ...input });
    for (const entry of state.customFieldValues ?? []) if (entry.fieldId === field.id) valueFor(next, entry.value);
    Object.assign(field, next, { active: input.active ?? field.active });
    return field;
  }],
  ["GET", /^\/communities\/(\d+)\/custom-fields\/values\/(\d+)$/, editableFields],
  ["PUT", /^\/communities\/(\d+)\/custom-fields\/values\/(\d+)$/, (context) => {
    const { state, fields } = scope(context);
    const view = editableFields(context);
    const { values } = body<{ values: Array<{ fieldId: number; value: unknown }> }>(context.request);
    if (!Array.isArray(values)) throw new MockError(400, "字段值格式无效");
    const seen = new Set<number>();
    const now = new Date().toISOString();
    const next = values.map((item): CustomFieldValue => {
      if (!item || typeof item !== "object") throw new MockError(400, "字段值格式无效");
      const { fieldId, value } = item;
      const field = scopedField(fields, fieldId);
      if (!view.items.some(({ field: definition, canEdit }) => definition.id === field.id && canEdit)) throw new MockError(403, "没有该字段的编辑权限");
      if (seen.has(field.id)) throw new MockError(400, "同一字段只能提交一次");
      seen.add(field.id);
      const parsed = valueFor(field, value);
      if (field.required && parsed === null && field.defaultValue === null) throw new MockError(422, `${field.name}不能为空`);
      return { fieldId: field.id, userId: view.user.id, value: parsed, updatedAt: now };
    });
    state.customFieldValues = [...(state.customFieldValues ?? []).filter((item) => item.userId !== view.user.id || !seen.has(item.fieldId)), ...next];
    return editableFields(context);
  }],
  ["GET", /^\/communities\/(\d+)\/profile-card\/(\d+)$/, publicCard],
  ["PUT", /^\/communities\/(\d+)\/profile-card$/, (context): ProfileCardConfig => {
    const { state, communityId, fields } = management(context);
    const { fieldIds } = body<Pick<ProfileCardConfig, "fieldIds">>(context.request);
    if (!Array.isArray(fieldIds) || new Set(fieldIds).size !== fieldIds.length) throw new MockError(400, "资料卡字段格式无效");
    for (const id of fieldIds) {
      const field = scopedField(fields, id);
      if (!field.active || field.visibility === "PRIVATE") throw new MockError(422, "只能选择已启用且允许展示的字段");
    }
    (state.communityProfileFields ??= {})[communityId] = [...fieldIds];
    return { communityId, fieldIds };
  }],
  ["GET", /^\/communities\/(\d+)\/leaderboards$/, (context) => {
    const { state, communityId, fields } = scope(context);
    const now = Date.now();
    return (state.leaderboards ?? []).filter((item) => item.communityId === communityId && item.active && rankingField(fields, item.fieldId))
      .map((item) => leaderboardResult(state, item, now));
  }],
  ["POST", /^\/communities\/(\d+)\/leaderboards$/, (context) => {
    const { state, communityId, fields } = management(context);
    const board = { ...boardDefinition(fields, body(context.request)), id: state.nextId++, communityId, active: true };
    (state.leaderboards ??= []).push(board);
    return board;
  }],
  ["PATCH", /^\/communities\/(\d+)\/leaderboards\/(\d+)$/, (context) => {
    const { state, communityId, fields } = management(context);
    const id = positiveInt(context.params[2]);
    const board = state.leaderboards?.find((item) => item.id === id && item.communityId === communityId);
    if (!board) throw new MockError(404, "排行榜不存在");
    const input = body<Partial<LeaderboardInput> & { active?: boolean }>(context.request);
    if (input.active !== undefined && typeof input.active !== "boolean") throw new MockError(400, "排行榜状态无效");
    if (input.active === false && Object.keys(input).length === 1) {
      board.active = false;
      return board;
    }
    const next = boardDefinition(fields, { ...board, ...input });
    Object.assign(board, next, { active: input.active ?? board.active });
    return board;
  }],
  ["DELETE", /^\/communities\/(\d+)\/leaderboards\/(\d+)$/, (context) => {
    const { state, communityId } = management(context);
    const id = positiveInt(context.params[2]);
    state.leaderboards = state.leaderboards?.filter((item) => item.id !== id || item.communityId !== communityId);
    return null;
  }],
];
