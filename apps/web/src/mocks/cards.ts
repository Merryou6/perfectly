import type {
  CardBinding, CardDataQuery, CardGenerationAudit, CommunityPageDraftState, CommunityPageSchema,
  GenerateCardDraftInput, GeneratedCardDraft, PublishedCommunityPage, PublishPageInput, RollbackPageInput,
  SavePageDraftInput, User,
} from "@perfectly/contracts";
import { starterSchema, type MockPage } from "./fixtures";
import { communityBackgroundId } from "./files";
import { cardData, cardResources, resourceIssue } from "./card-data";
import { schemaIssues } from "../utils/community-cards";
import { cardPageLabels, cardSchemaDiff } from "../utils/card-schema-diff";
import { generateCardSchema } from "./card-generation";
import { wait } from "./wait";
import {
  body, canManage, communityById, inputText, membershipOf, MockError, positiveInt, sessionAccount,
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
    ...(page?.draftGeneration ? { draftGeneration: page.draftGeneration } : {}),
  };
}

function pageIssues(context: MockContext, communityId: number, schema: CommunityPageSchema) {
  const issues = schemaIssues(schema);
  if (issues.length) return issues;
  if (schema.theme.backgroundFileId !== undefined) {
    try {
      communityBackgroundId(context.state, schema.theme.backgroundFileId, communityId);
    } catch (error) {
      if (!(error instanceof MockError)) throw error;
      issues.push({ path: "theme.backgroundFileId", message: error.message });
    }
  }
  schema.cards.forEach(({ binding }, index) => {
    if (!binding) return;
    const issue = resourceIssue(context.state, communityId, binding, `cards.${index}.binding`);
    if (issue) issues.push(issue);
  });
  return issues;
}

function validateSchema(context: MockContext, communityId: number, schema: CommunityPageSchema): CommunityPageSchema {
  const [issue] = pageIssues(context, communityId, schema);
  if (issue) throw new MockError(422, `${issue.path} ${issue.message}`);
  return { ...schema, cards: schema.cards.map((card) => ({
    ...card, title: card.title.trim(), body: card.body.trim(), action: card.type === "action" ? card.action : null,
  })) };
}

function savedGeneration(context: MockContext, target: ReturnType<typeof pageContext>, id: number | undefined) {
  if (id === undefined) return undefined;
  const draft = generatedDraft(context, target.key, id);
  validateSchema(context, target.community.id, draft.schema);
  if (draft.audit.basePublishedVersionId !== (target.page?.versions[0]?.summary.id ?? null)) {
    throw new MockError(409, "线上版本已更新，请重新载入页面后再生成");
  }
  return draft.audit;
}

function generatedDraft(context: MockContext, key: string, value: unknown): GeneratedCardDraft {
  const id = positiveInt(value);
  const draft = context.state.cardGenerations?.[key]?.find(({ audit }) => audit.id === id);
  if (!draft) throw new MockError(404, "此页面没有该生成草稿");
  return draft;
}

function savePage(
  context: MockContext, target: ReturnType<typeof pageContext>, schema: CommunityPageSchema, generation?: CardGenerationAudit,
) {
  const { state } = context;
  const page: MockPage = target.page ?? { id: state.nextId++, draft: schema, versions: [] };
  page.draft = schema;
  page.draftGeneration = generation;
  state.pages[target.key] = page;
  return page;
}

function publishPage(
  context: MockContext, target: ReturnType<typeof pageContext>, user: User,
  schema: CommunityPageSchema, changeSummary?: string, generation?: CardGenerationAudit,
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
      ...(generation ? { generation } : {}),
    },
  });
  return draftState({ ...target, page });
}

async function generate(context: MockContext): Promise<GeneratedCardDraft> {
  await wait(200, context.request.signal);
  const target = managedPage(context);
  const { page, pageKey, community, key, user } = target;
  if (!Object.prototype.hasOwnProperty.call(cardPageLabels, pageKey)) throw new MockError(422, "该页面暂不支持生成");
  const { prompt, baseVersionId, basePublishedVersionId, baseSchema } = body<GenerateCardDraftInput>(context.request);
  const description = inputText(prompt, 1000, "页面需求");
  if (!description) throw new MockError(422, "请输入页面需求");
  if (basePublishedVersionId !== (page?.versions[0]?.summary.id ?? null)) {
    throw new MockError(409, "线上版本已更新，请重新载入页面");
  }
  let parent = draftState(target).draftSchema;
  if (baseVersionId !== undefined) {
    const id = positiveInt(baseVersionId);
    const version = page?.versions.find(({ summary }) => summary.id === id);
    parent = version?.schema ?? generatedDraft(context, key, id).schema;
  }
  const base = validateSchema(context, community.id, baseSchema === undefined ? parent : baseSchema);
  const schema = generateCardSchema(base, description, cardResources(context.state, community.id),
    Boolean(context.invalidCardGeneration));
  const changes = cardSchemaDiff(base, schema);
  const result: GeneratedCardDraft = {
    status: "DRAFT", pageKey, schema,
    audit: {
      id: context.state.nextId++, baseVersionId: baseVersionId ?? null, basePublishedVersionId,
      prompt: description,
      summary: changes.length ? changes.map(({ label }) => label).join("、") : "保留当前页面配置",
      changes, model: { provider: "mock", name: "社区卡片生成", version: "1" },
      createdBy: { id: user.id, displayName: user.displayName }, createdAt: new Date().toISOString(),
    },
  };
  const storage = (context.state.cardGenerations ??= {});
  (storage[key] ??= []).push(result);
  return result;
}

export const cardRoutes: MockRoute[] = [
  ["GET", route(), (context) => {
    const { pageKey, page } = pageContext(context);
    return published(pageKey, page);
  }],
  ["GET", route("/draft"), (context) => draftState(managedPage(context))],
  ["POST", route("/drafts"), generate],
  ["GET", route("/drafts/(\\d+)"), (context) =>
    generatedDraft(context, managedPage(context).key, context.params[3])],
  ["DELETE", route("/drafts/(\\d+)"), (context) => {
    const { page, key } = managedPage(context);
    const { audit } = generatedDraft(context, key, context.params[3]);
    const drafts = context.state.cardGenerations![key];
    if (page?.draftGeneration?.id === audit.id || page?.versions.some(({ summary }) => summary.generation?.id === audit.id) ||
        drafts.some((draft) => draft.audit.baseVersionId === audit.id)) {
      throw new MockError(409, "该生成草稿已关联版本记录");
    }
    context.state.cardGenerations![key] = drafts.filter((item) => item.audit.id !== audit.id);
    return null;
  }],
  ["GET", route("/resources"), (context) => cardResources(context.state, managedPage(context).community.id)],
  ["POST", route("/validate"), (context) => pageIssues(context, managedPage(context).community.id,
    body<SavePageDraftInput>(context.request).schema)],
  ["POST", route("/preview-data"), (context) => {
    const { community } = managedPage(context);
    const input = body<CardDataQuery & { binding: CardBinding }>(context.request);
    return cardData(context.state, community, input.binding, input);
  }],
  ["GET", route("/card-data/([a-z0-9-]+)"), (context) => {
    const { community, pageKey, page } = pageContext(context);
    const online = published(pageKey, page);
    if (online && online.versionNo !== positiveInt(context.query.get("versionNo"))) {
      throw new MockError(409, "页面版本已更新，请重新打开页面");
    }
    const binding = online?.schema.version === 2
      ? online.schema.cards.find(({ id, enabled }) => id === context.params[3] && enabled !== false)?.binding : undefined;
    if (!binding) throw new MockError(404, "数据卡未发布");
    if (binding.audience === "members") {
      const { user } = sessionAccount(context).account;
      if (!canManage(context.state, community.id, user) &&
          membershipOf(context.state, community.id, user.id)?.status !== "APPROVED") {
        throw new MockError(403, "数据卡仅向社区成员开放");
      }
    }
    return cardData(context.state, community, binding, {
      page: positiveInt(context.query.get("page") ?? 1), filter: context.query.get("filter") ?? undefined,
    });
  }],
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
    const { schema, generationId } = body<SavePageDraftInput>(context.request);
    const generation = savedGeneration(context, target, generationId);
    return draftState({ ...target, page: savePage(context, target, validateSchema(context, target.community.id, schema), generation) });
  }],
  ["POST", route("/publish"), (context) => {
    const target = managedPage(context);
    const { schema, changeSummary, generationId } = body<PublishPageInput>(context.request);
    const generation = savedGeneration(context, target, generationId);
    return publishPage(context, target, target.user, validateSchema(context, target.community.id, schema), changeSummary, generation);
  }],
  ["POST", route("/rollback"), (context) => {
    const target = managedPage(context);
    const { versionId, changeSummary } = body<RollbackPageInput>(context.request);
    const id = positiveInt(versionId);
    const version = target.page?.versions.find(({ summary }) => summary.id === id);
    if (!version) throw new MockError(404, "目标版本不存在");
    return publishPage(context, target, target.user, validateSchema(context, target.community.id, version.schema),
      changeSummary, version.summary.generation);
  }],
];
