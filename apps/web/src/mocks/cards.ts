import type {
  CommunityPageDraftState, CommunityPageSchema, PublishedCommunityPage, PublishPageInput,
  RollbackPageInput, SavePageDraftInput, User,
} from "@perfectly/contracts";
import { starterSchema, type MockPage } from "./fixtures";
import { communityBackgroundId } from "./files";
import {
  body, canManage, communityById, inputText, MockError, positiveInt, sessionAccount,
  type MockContext, type MockRoute,
} from "./router";

const pageRoot = /^\/communities\/(\d+)\/pages\/([^/]+)/;

function route(suffix = "") {
  return new RegExp(`${pageRoot.source}${suffix}$`);
}

function pageContext({ state, params }: MockContext) {
  const community = communityById(state, Number(params[1]));
  const pageKey = params[2];
  if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(pageKey)) throw new MockError(400, "页面标识不合法");
  const key = `${community.id}:${pageKey}`;
  return { community, pageKey, key, page: state.pages[key] as MockPage | undefined };
}

function managedPage(context: MockContext) {
  const { user } = sessionAccount(context).account;
  const target = pageContext(context);
  if (!canManage(context.state, target.community.id, user)) throw new MockError(403, "没有管理该社区的权限");
  return { ...target, user };
}

function published(pageKey: string, page?: MockPage): PublishedCommunityPage | null {
  const version = page?.versions[0];
  if (!page || !version?.summary.publishedAt) return null;
  return { pageId: page.id, pageKey, schema: version.schema, versionNo: version.summary.versionNo,
    publishedAt: version.summary.publishedAt };
}

function draftState(target: ReturnType<typeof pageContext>): CommunityPageDraftState {
  const { page, pageKey, community } = target;
  return {
    pageId: page?.id ?? null,
    pageKey,
    draftSchema: page?.draft ?? starterSchema(community),
    published: published(pageKey, page),
    versions: page?.versions.slice(0, 12).map(({ summary }) => summary) ?? [],
  };
}

function validateSchema(context: MockContext, communityId: number, schema: CommunityPageSchema): CommunityPageSchema {
  if (schema?.version !== 1 || !["forest", "ocean", "amber"].includes(schema.theme?.accent) ||
      !Array.isArray(schema.cards) || schema.cards.length < 1 || schema.cards.length > 8) {
    throw new MockError(422, "页面格式、强调色或卡片数量不合法");
  }
  const { accent, cardStyle, backgroundFileId } = schema.theme;
  if (cardStyle !== undefined && cardStyle !== "outlined" && cardStyle !== "tinted") {
    throw new MockError(422, "卡片样式不合法");
  }
  const theme = {
    accent,
    ...(cardStyle === undefined ? {} : { cardStyle }),
    ...(backgroundFileId === undefined ? {} : { backgroundFileId: communityBackgroundId(context.state, backgroundFileId, communityId) }),
  };
  const ids = new Set<string>();
  const cards = schema.cards.map((card, index) => {
    const id = inputText(card?.id, 32, "卡片 ID");
    const title = inputText(card.title, 60, "卡片标题");
    const text = inputText(card.body, 240, "卡片正文");
    const action = card.action ?? null;
    if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(id) || ids.has(id) || !title ||
        !["hero", "notice", "stats", "action"].includes(card.type) ||
        (card.enabled !== undefined && typeof card.enabled !== "boolean") ||
        (action !== null && !["publish-post", "join-community", "browse-posts"].includes(action)) ||
        (card.type === "action" && action === null)) {
      throw new MockError(422, `第 ${index + 1} 张卡片的格式、标题或动作不合法`);
    }
    ids.add(id);
    return { id, title, body: text, type: card.type, action: card.type === "action" ? action : null,
      ...(card.enabled === undefined ? {} : { enabled: card.enabled }) };
  });
  return { version: 1, theme, cards };
}

function savePage(context: MockContext, target: ReturnType<typeof pageContext>, schema: CommunityPageSchema) {
  const { state } = context;
  const page = target.page ?? { id: state.nextId++, draft: schema, versions: [] };
  page.draft = schema;
  state.pages[target.key] = page;
  return page;
}

function publishPage(
  context: MockContext, target: ReturnType<typeof pageContext>, user: User,
  schema: CommunityPageSchema, changeSummary?: string,
) {
  const note = changeSummary == null ? null : inputText(changeSummary, 255, "变更说明") || null;
  const page = savePage(context, target, schema);
  const previous = page.versions[0];
  if (previous) previous.summary.status = "ARCHIVED";
  const now = new Date().toISOString();
  page.versions.unshift({
    schema,
    summary: {
      id: context.state.nextId++, versionNo: (previous?.summary.versionNo ?? 0) + 1,
      status: "PUBLISHED", changeSummary: note, createdBy: { id: user.id, displayName: user.displayName },
      publishedAt: now, createdAt: now,
    },
  });
  return draftState({ ...target, page });
}

export const cardRoutes: MockRoute[] = [
  ["GET", route(), (context) => {
    const { pageKey, page } = pageContext(context);
    return published(pageKey, page);
  }],
  ["GET", route("/draft"), (context) => draftState(managedPage(context))],
  ["GET", route("/versions/(\\d+)"), (context) => {
    const { page } = managedPage(context);
    const versions = page?.versions ?? [];
    const index = versions.findIndex(({ summary }) => summary.id === positiveInt(context.params[3]));
    if (index === -1) throw new MockError(404, "目标版本不存在");
    const { summary: version, schema } = versions[index];
    const previous = versions[index + 1];
    return { version, schema, previous: previous ? { versionNo: previous.summary.versionNo, schema: previous.schema } : null };
  }],
  ["PUT", route("/draft"), (context) => {
    const target = managedPage(context);
    const { schema } = body<SavePageDraftInput>(context.request);
    return draftState({ ...target, page: savePage(context, target, validateSchema(context, target.community.id, schema)) });
  }],
  ["POST", route("/publish"), (context) => {
    const target = managedPage(context);
    const { schema, changeSummary } = body<PublishPageInput>(context.request);
    return publishPage(context, target, target.user, validateSchema(context, target.community.id, schema), changeSummary);
  }],
  ["POST", route("/rollback"), (context) => {
    const target = managedPage(context);
    const { versionId, changeSummary } = body<RollbackPageInput>(context.request);
    const id = positiveInt(versionId);
    const version = target.page?.versions.find(({ summary }) => summary.id === id);
    if (!version) throw new MockError(404, "目标版本不存在");
    return publishPage(context, target, target.user, validateSchema(context, target.community.id, version.schema), changeSummary);
  }],
];
