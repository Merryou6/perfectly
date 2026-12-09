import type {
  CardBinding, CardDataQuery, CardDataRow, CardIssue, CardResources, CardValue, CommunityDetail, PageResult,
} from "@perfectly/contracts";
import { bindingIssues } from "../utils/community-cards";
import { summarizeCommunity } from "./admin-support";
import { leaderboardResult } from "./customization";
import type { MockState } from "./fixtures";
import { isPublicPost, membershipOf, MockError } from "./router";

function publicFields(state: MockState, communityId: number) {
  return (state.customFields ?? []).filter((field) =>
    field.communityId === communityId && field.active && field.visibility === "PUBLIC");
}

function publicBoards(state: MockState, communityId: number) {
  const fields = publicFields(state, communityId);
  return (state.leaderboards ?? []).filter((board) => board.communityId === communityId && board.active &&
    fields.some(({ id, type }) => id === board.fieldId && type === "NUMBER"));
}

export function cardResources(state: MockState, communityId: number): CardResources {
  return {
    fields: publicFields(state, communityId).map(({ id, name }) => ({ id, name })),
    leaderboards: publicBoards(state, communityId).map(({ id, name }) => ({ id, name })),
  };
}

export function resourceIssue(state: MockState, communityId: number, binding: CardBinding, path: string): CardIssue | undefined {
  const resources = binding.source === "custom-field" ? publicFields(state, communityId)
    : binding.source === "leaderboard" ? publicBoards(state, communityId) : undefined;
  if (resources && !resources.some(({ id }) => id === binding.resourceId)) {
    return { path: `${path}.resourceId`, message: "数据资源不可用，请选择本社区已启用的公开资源" };
  }
}

type Row = { id: number; fields: Record<string, CardValue> };

function rowsFor(state: MockState, community: CommunityDetail, binding: CardBinding): Row[] {
  const { id } = community;
  if (binding.source === "community") {
    const { name, description, memberCount, postCount } = summarizeCommunity(state, community);
    return [{ id, fields: { name, description, memberCount, postCount } }];
  }
  if (binding.source === "posts") {
    return state.posts
      .filter((post) => post.community.id === id && isPublicPost(state, post))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id)
      .map((post) => ({ id: post.id, fields: { title: post.title, author: post.author.displayName, createdAt: post.createdAt } }));
  }
  if (binding.source === "leaderboard") {
    const board = publicBoards(state, id).find((item) => item.id === binding.resourceId)!;
    return leaderboardResult(state, board, Date.now()).entries.map(({ user, value, rank }) =>
      ({ id: user.id, fields: { name: user.displayName, value, rank } }));
  }
  const field = publicFields(state, id).find((item) => item.id === binding.resourceId);
  return state.accounts.flatMap(({ user }) => {
    if (user.status !== "ACTIVE" || membershipOf(state, id, user.id)?.status !== "APPROVED") return [];
    const value = field ? state.customFieldValues?.find((item) => item.fieldId === field.id && item.userId === user.id)?.value
      ?? field.defaultValue : null;
    return [{ id: user.id, fields: { name: user.displayName, value } }];
  });
}

export function cardData(
  state: MockState, community: CommunityDetail, binding: CardBinding, { page, filter }: CardDataQuery,
): PageResult<CardDataRow> {
  const issue = bindingIssues(binding)[0];
  if (issue) throw new MockError(422, `${issue.path} ${issue.message}`);
  if (resourceIssue(state, community.id, binding, "binding")) throw new MockError(404, "数据资源已不可用");
  if (!Number.isSafeInteger(page) || page < 1 ||
      (filter !== undefined && (typeof filter !== "string" || [...filter].length > 80))) {
    throw new MockError(400, "分页或筛选参数无效");
  }
  const { titleField, detailField, pageSize, sortBy, direction } = binding;
  const project = (row: Row): CardDataRow => ({
    id: row.id, title: row.fields[titleField] ?? null, detail: detailField ? row.fields[detailField] ?? null : null,
  });
  const keywords = [binding.filter, filter].map((value) => value?.trim().toLowerCase()).filter(Boolean);
  const rows = rowsFor(state, community, binding).filter((row) => {
    const { title, detail } = project(row);
    return keywords.every((word) => `${title ?? ""} ${detail ?? ""}`.toLowerCase().includes(word!));
  });
  if (sortBy) rows.sort((a, b) => {
    const left = a.fields[sortBy], right = b.fields[sortBy];
    if (left == null || right == null) return Number(left == null) - Number(right == null) || a.id - b.id;
    const order = typeof left === "number" && typeof right === "number" ? left - right : String(left).localeCompare(String(right), "zh-CN");
    return order * (direction === "desc" ? -1 : 1) || a.id - b.id;
  });
  return { items: rows.slice((page - 1) * pageSize, page * pageSize).map(project), page, pageSize, total: rows.length };
}
