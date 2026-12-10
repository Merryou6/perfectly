import { BadRequestException } from "@nestjs/common";
import type {
  BackendCommunityCard as CommunityCard,
  CommunityCardAction,
  CommunityCardBinding,
  CommunityCardType,
  BackendCommunityPageSchema as CommunityPageSchema,
} from "@perfectly/contracts";

const CARD_TYPES: CommunityCardType[] = ["hero", "notice", "stats", "action"];
const CARD_ACTIONS: CommunityCardAction[] = [
  "publish-post",
  "join-community",
  "browse-posts",
  "view-post",
  "refresh",
  "filter-posts",
];
const ACCENTS = ["forest", "ocean", "amber"] as const;
const BINDING_FIELDS = {
  community: ["name", "description", "memberCount", "postCount"],
  posts: ["id", "title", "body", "createdAt", "author", "section"],
  members: ["id", "displayName", "avatarUrl"],
  leaderboard: ["rank", "user", "value"],
  "custom-fields": ["fieldId", "key", "name", "value", "user"],
} satisfies Record<CommunityCardBinding["source"], string[]>;
const CARD_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,31}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function text(
  value: unknown,
  field: string,
  maxLength: number,
  required = false,
) {
  if (typeof value !== "string") {
    throw new BadRequestException(`${field} 必须是字符串`);
  }
  const result = value.trim();
  if (required && !result) {
    throw new BadRequestException(`${field} 不能为空`);
  }
  if (result.length > maxLength) {
    throw new BadRequestException(`${field} 不能超过 ${maxLength} 个字符`);
  }
  return result;
}

function positiveId(value: unknown, field: string) {
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1 || value > 2_147_483_647) {
    throw new BadRequestException(`${field} 必须是正整数`);
  }
  return value;
}

function binding(value: unknown, field: string): CommunityCardBinding | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value) || typeof value.source !== "string" || !Object.hasOwn(BINDING_FIELDS, value.source)) {
    throw new BadRequestException(`${field} 的数据源不在白名单内`);
  }
  const source = value.source as CommunityCardBinding["source"];
  const resourceId = positiveId(value.resourceId, `${field}.resourceId`);
  const sectionId = positiveId(value.sectionId, `${field}.sectionId`);
  const limit = positiveId(value.limit, `${field}.limit`);
  if ((source === "leaderboard" || source === "custom-fields") !== (resourceId !== undefined)) throw new BadRequestException(`${field} 引用的数据资源不合法`);
  if (limit !== undefined && limit > 20) throw new BadRequestException(`${field} 每页最多 20 条数据`);
  if (sectionId !== undefined && source !== "posts") throw new BadRequestException(`${field} 的数据源不支持分区筛选`);
  if (value.order !== undefined && value.order !== "newest" && value.order !== "oldest") throw new BadRequestException(`${field} 的排序不合法`);
  if (value.fields !== undefined && (!Array.isArray(value.fields) ||
    !value.fields.every((entry) => typeof entry === "string" && BINDING_FIELDS[source].includes(entry)))) {
    throw new BadRequestException(`${field} 包含未开放的字段`);
  }
  const query = value.query === undefined ? undefined : text(value.query, `${field}.query`, 80) || undefined;
  if (query && source !== "posts") throw new BadRequestException(`${field} 的数据源不支持关键词筛选`);
  if (value.hideWhenEmpty !== undefined && typeof value.hideWhenEmpty !== "boolean") throw new BadRequestException(`${field} 的展示条件不合法`);
  return { source, resourceId, sectionId, limit, query, order: value.order, fields: value.fields as string[] | undefined, hideWhenEmpty: value.hideWhenEmpty };
}

export function validateCommunityPageSchema(
  input: unknown,
): CommunityPageSchema {
  if (!isRecord(input) || input.version !== 1) {
    throw new BadRequestException("卡片页面 Schema 版本必须为 1");
  }
  if (!isRecord(input.theme) || !ACCENTS.includes(input.theme.accent as never)) {
    throw new BadRequestException("卡片主题配色不合法");
  }
  if (!Array.isArray(input.cards) || input.cards.length < 1 || input.cards.length > 8) {
    throw new BadRequestException("卡片数量需要在 1 到 8 张之间");
  }

  const ids = new Set<string>();
  const cards: CommunityCard[] = input.cards.map((raw, index) => {
    if (!isRecord(raw)) {
      throw new BadRequestException(`第 ${index + 1} 张卡片格式不合法`);
    }
    const id = text(raw.id, `第 ${index + 1} 张卡片 ID`, 32, true);
    if (!CARD_ID_PATTERN.test(id) || ids.has(id)) {
      throw new BadRequestException(`第 ${index + 1} 张卡片 ID 不合法或重复`);
    }
    ids.add(id);

    if (!CARD_TYPES.includes(raw.type as CommunityCardType)) {
      throw new BadRequestException(`第 ${index + 1} 张卡片组件不在白名单内`);
    }
    const type = raw.type as CommunityCardType;
    const action =
      raw.action === null || raw.action === undefined
        ? null
        : (raw.action as CommunityCardAction);
    if (action !== null && !CARD_ACTIONS.includes(action)) {
      throw new BadRequestException(`第 ${index + 1} 张卡片动作不在白名单内`);
    }
    if (type === "action" && action === null) {
      throw new BadRequestException(`第 ${index + 1} 张动作卡片需要选择动作`);
    }

    if (raw.access !== undefined && raw.access !== "public" && raw.access !== "members") {
      throw new BadRequestException(`第 ${index + 1} 张卡片访问范围不合法`);
    }
    if (raw.enabled !== undefined && typeof raw.enabled !== "boolean") throw new BadRequestException(`第 ${index + 1} 张卡片的启停状态不合法`);
    const params = raw.actionParams;
    if (params !== undefined && !isRecord(params)) throw new BadRequestException("卡片动作参数必须为对象");
    const postId = positiveId(params?.postId, "actionParams.postId");
    const sectionId = positiveId(params?.sectionId, "actionParams.sectionId");
    if (action === "view-post" && !postId) throw new BadRequestException("查看帖子动作必须指定帖子");
    if (action === "filter-posts" && !sectionId) throw new BadRequestException("筛选帖子动作必须指定分区");
    const dataBinding = binding(raw.binding, `cards[${index}].binding`);
    if (action === "refresh" && !dataBinding) throw new BadRequestException("刷新动作需要配置数据源");
    return {
      id,
      type,
      title: text(raw.title, `第 ${index + 1} 张卡片标题`, 60, true),
      body: text(raw.body, `第 ${index + 1} 张卡片正文`, 240),
      action: type === "action" ? action : null,
      ...(raw.access ? { access: raw.access } : {}),
      ...(raw.enabled === false ? { enabled: false } : {}),
      ...(dataBinding ? { binding: dataBinding } : {}),
      ...(type === "action" && params ? { actionParams: { postId, sectionId } } : {}),
    };
  });

  let layout: CommunityPageSchema["layout"];
  if (input.layout !== undefined) {
    if (!isRecord(input.layout)) throw new BadRequestException("布局须为单列堆叠或 1–3 列网格");
    const { type, columns } = input.layout;
    if ((type !== "grid" && type !== "stack") || (columns !== 1 && columns !== 2 && columns !== 3) || (type === "stack" && columns !== 1)) {
      throw new BadRequestException("布局须为单列堆叠或 1–3 列网格");
    }
    layout = { type, columns };
  }
  return {
    version: 1,
    theme: { accent: input.theme.accent as CommunityPageSchema["theme"]["accent"] },
    cards,
    ...(layout ? { layout } : {}),
  };
}

export function defaultCommunityPageSchema(input: {
  name: string;
  description: string;
}): CommunityPageSchema {
  return {
    version: 1,
    theme: { accent: "forest" },
    cards: [
      {
        id: "welcome",
        type: "hero",
        title: input.name,
        body: input.description || "欢迎来到这个社区。",
        action: null,
      },
      {
        id: "overview",
        type: "stats",
        title: "社区概览",
        body: "成员与帖子数据会实时更新。",
        action: null,
      },
      {
        id: "participate",
        type: "action",
        title: "加入讨论",
        body: "分享你的近况，或看看大家正在聊什么。",
        action: "publish-post",
      },
    ],
  };
}

export function safeCommunityPageSchema(
  input: unknown,
  fallback: CommunityPageSchema,
) {
  try {
    return validateCommunityPageSchema(input);
  } catch {
    return fallback;
  }
}
