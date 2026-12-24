import { canManage, communityById, MockError, requireCommunityContent, sessionAccount, type MockContext, type MockRoute } from "./router";

const message = "旧社区卡片已停用，请进入社区管理的社区装修";
function retired(context: MockContext) {
  const { user } = sessionAccount(context).account;
  if (context.params[1]) {
    const community = communityById(context.state, Number(context.params[1]));
    if (!canManage(context.state, community.id, user)) throw new MockError(403, "需要社区管理权限");
  }
  throw new MockError(410, message);
}

function published(context: MockContext) {
  const community = communityById(context.state, Number(context.params[1]));
  requireCommunityContent(context, community.id);
  if (context.params[2]) throw new MockError(410, message);
  return null;
}

export const retiredPageRoutes: MockRoute[] = [
  ["POST", new RegExp("^/communities/([0-9]+)/hooks/assist$"), retired],
  ["GET", /^\/communities\/(\d+)\/pages\/[\w-]+(\/(?:cards\/[\w-]+\/data|card-data\/[\w-]+))?$/, published],
  ["POST", /^\/communities\/(\d+)\/pages\/[\w-]+(\/cards\/[\w-]+\/action)$/, published],
  ["GET", /^\/communities\/(\d+)\/pages\/[\w-]+\/(?:draft|resources|(?:versions|drafts)\/\d+)$/, retired],
  ["PUT", /^\/communities\/(\d+)\/pages\/[\w-]+\/draft$/, retired],
  ["DELETE", /^\/communities\/(\d+)\/pages\/[\w-]+\/drafts\/\d+$/, retired],
  ["POST", /^\/communities\/(\d+)\/pages\/[\w-]+\/(?:validate|drafts|preview-data|action-suggestion|publish|rollback)$/, retired],
  ["GET", /^\/community-pages\/\d+\/versions\/\d+$/, retired],
  ["PATCH", /^\/community-pages\/\d+\/drafts\/\d+$/, retired],
  ["DELETE", /^\/community-pages\/\d+\/drafts\/\d+$/, retired],
  ["POST", /^\/community-pages\/\d+\/(?:preview|publish|rollback)$/, retired],
];
