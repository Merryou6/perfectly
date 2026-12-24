import { cityAnnouncements } from './communities';
import type { DecorationDocument, DecorationDraftState, DecorationRelease, DecorationBlock, DecorationPreviewInput, DecorationResource, SaveDecoration, RollbackDecoration, GenerateDecoration, DecorationPage } from "@perfectly/contracts";
import { contrastIssues } from "@perfectly/contracts/decoration-colors";
import { candidateReview, classicDecoration, decorationChanges, decorationIssues, decorationUsesAsset } from "@perfectly/contracts/decoration-policy";
import { body, communityById, canManage, canReadCommunity, isPublicPost, MockError, paginate, requireCommunityContent, sessionAccount, type MockContext, type MockRoute } from "./router";
import { leaderboardResult } from "./customization";
import { tagsIn, type MockState } from "./fixtures";

import type { MockFile } from "./files";
import { mockDecorationFileId } from "./decoration-file-id";

function availableAsset(file?:MockFile) {
  if (!file || !file.communityId || (file.purpose!=="DRIVE" && file.purpose!=="DECORATION") || file.private || file.processingError || file.contentError) return;
  const f=file.summary;
  if (f.availability!=="AVAILABLE" || (f.reviewStatus && f.reviewStatus!=="PUBLISHED")) return;
  if (f.kind!=="IMAGE" && f.kind!=="VIDEO") return;
  if (f.video && Date.now()<file.uploadedAt+(file.processingMs??2400)) return;
  return {id:mockDecorationFileId(f.id),name:f.name,kind:f.kind} satisfies DecorationResource;
}
function checkAssets(state:MockState,communityId:number,value:unknown) {
  if (!value || typeof value!=="object") return;
  if ("fileId" in value && typeof value.fileId==="string") {
    const file=state.files?.[Number(value.fileId.slice(-12))];
    const item=availableAsset(file);
    if (file?.communityId!==communityId || item?.id!==value.fileId || !("kind" in value) || item.kind!==value.kind) {
      throw new MockError(422,"装修素材已不可用，请重新选择社区云盘文件");
    }
  }
  for (const child of Object.values(value)) checkAssets(state,communityId,child);
}

type Store = { draftModel?: string; state: DecorationDraftState; versions: DecorationRelease[]; operations: Record<string,string> };
type WithStore = MockState & { decorations?: Record<number,Store> };
function project(doc: DecorationDocument, key: string | undefined, admin: boolean) {
  const page = doc.pages.find(p => p.pageKey === (key || doc.homePageKey));
  if (!page || (!admin && page.access === "admins")) throw new MockError(404,"页面不可用");
  const allowed = (item: {access?:string;hidden?:boolean}) => !item.hidden && (admin || item.access !== "admins");
  const visiblePage = (key:string) => doc.pages.some(p=>p.pageKey===key && allowed(p));
  const visibleLink = (item: DecorationDocument["navigation"][number]) => allowed(item) && (item.target.type!=="page" || visiblePage(item.target.pageKey));
  const result = structuredClone(page);
  result.order = page.order.filter(id => {
    const block=page.blocks[id];
    if (block.type==="button" && block.props?.target?.type==="page" && !visiblePage(block.props.target.pageKey)) return false;
    return allowed(block) && block.enabled !== false;
  });
  if (result.mobile?.order) result.mobile.order = result.mobile.order.filter(k=>result.order.includes(k));
  if (result.mobile?.overrides) for (const k in result.mobile.overrides) if (!result.order.includes(k)) delete result.mobile.overrides[k];
  for (const [id,block] of Object.entries(result.blocks)) {
    if (!result.order.includes(id)) delete result.blocks[id];
    else if ((block.type === "shortcuts" || block.type === "links") && block.props?.links) block.props.links = block.props.links.filter(visibleLink);
  }
  return { page: result, navigation:doc.navigation.filter(visibleLink), homePageKey:doc.homePageKey };
}
function mockDecoration(c: MockContext) {
  const state = c.state as WithStore;
  const id = Number(c.params[1]);
  const community = communityById(state,id);
  const user = sessionAccount(c).account.user;
  const manager = canManage(state,id,user);
  const suffix = c.params[2] ?? "";
  const method = c.request.method;
  const block = /^\/pages\/([^/]+)\/blocks\/([^/]+)\/(data|action)$/.exec(suffix);
  if (block || !suffix || suffix === "/appearance") requireCommunityContent(c,id);
  else if (!manager) throw new MockError(403,"需要社区管理权限");
  const store = (state.decorations ??= {})[id] ??= { versions:[],operations:{},state:{communityId:id,revision:0,currentVersionId:null,baseVersionId:null,current:null,draft:null,updatedAt:null,updatedById:null,changes:[],issues:[]} } as Store;
  const s = store.state;
  const damaged = !!s.current && decorationIssues(s.current.document).length>0;
  const current = damaged ? classicDecoration() : s.current?.document ?? classicDecoration();
  const appearance = (d:DecorationDocument) => ({damaged,communityId:id,versionId:s.currentVersionId,versionNo:s.current?.versionNo ?? 0,
    template:d.template,algorithmVersion:d.algorithmVersion,theme:d.theme,background:d.background,postDefaults:d.postDefaults,sectionOverrides:d.sectionOverrides});
  const posts = state.posts.filter(p=>p.community.id === id && isPublicPost(state,p));
  const members = state.accounts.filter(a=>canReadCommunity(state,id,a.user)).map(({user:{id,displayName,avatarUrl}})=>({id,displayName,avatarUrl}));
  function data(page:DecorationPage,blockId:string,n:number,sectionId?:number) {
    const b:DecorationBlock = page.blocks[blockId];
    if (!b) throw new MockError(404,"组件不可用");
    let rows:unknown[]=[];
    const limit = b.props && "limit" in b.props && b.props.limit || 20;
    if (b.type === "post-list" || b.type === "gallery" || b.type === "videos") {
      const f = b.props ?? {};
      rows = posts.filter(p=>!(sectionId ?? f.sectionId) || p.section.id === (sectionId ?? f.sectionId))
        .filter(p=>!f.query || [p.title,p.body].join(" ").includes(f.query))
        .filter(p=>!f.tagIds?.length || p.tags?.some(t=>f.tagIds?.includes(t.id)))
        .filter(p=>{
          const media=b.type==="videos"?"video":f.media??(b.type==="gallery"?"mixed":"all");
          return media==="all" || p.attachments?.some(a=>a.file.availability==="AVAILABLE" &&
            (media==="mixed" ? ["IMAGE","VIDEO"].includes(a.file.kind) : a.file.kind.toLowerCase()===media));
        })
        .sort((a,b)=> (f.sort === "comments" ? (b.interactionSummary?.commentCount??0)-(a.interactionSummary?.commentCount??0) :
          (f.sort === "oldest" ? 1 : -1)*a.createdAt.localeCompare(b.createdAt)) || b.id-a.id);
    } else if (b.type === "post") rows = posts.filter(p=>p.id === b.props?.postId);
    else if (b.type === "members") rows = members;
    else if (b.type === "announcements") rows = [...(state.publishedAnnouncements?.[id] ?? []).map(x=>x.announcement),...(id===1 ? cityAnnouncements : [])];
    else if (b.type === "leaderboard") {
      const board = state.leaderboards?.find(x=>x.id===b.props?.leaderboardId && x.communityId===id && x.active);
      if (board) rows = leaderboardResult(state,board,Date.now()).entries;
    } else if (b.type === "fields") {
      const target = b.props?.subject === "member" ? b.props.userId : user.id;
      if (members.some(m=>m.id===target)) rows = (state.customFields??[]).filter(f=>f.communityId===id && f.active &&
        (f.visibility!=="PRIVATE" || target===user.id) && (!b.props?.fieldIds?.length || b.props.fieldIds.includes(f.id)))
        .map(f=>({id:f.id,name:f.name,value:state.customFieldValues?.find(v=>v.userId===target && v.fieldId===f.id)?.value ?? f.defaultValue}));
    }
    return {...paginate(rows,new URLSearchParams({page:String(n),pageSize:String(limit)})),hidden:!!b.hideWhenEmpty && !rows.length};
  }
  if (suffix === "/appearance") return appearance(current);
  if (!suffix) return {...appearance(current),...project(current,damaged ? undefined : c.query.get("pageKey")??undefined,manager)};
  if (block) {
    if(damaged)throw new MockError(409,"装修配置不可用");
    const input = body<{itemId?:string;versionId:number|null}>(c.request);
    if (method === "GET" ? c.query.get("versionId")!==String(s.currentVersionId??"default") : input.versionId!==s.currentVersionId) throw new MockError(409,"装修版本已更新，请刷新");
    const view = project(current,block[1],manager);
    if (block[3] === "data") return data(view.page,block[2],Number(c.query.get("page")??1),Number(c.query.get("sectionId"))||undefined);
    const b = view.page.blocks[block[2]];
    if(b?.type==="drive") return {type:"drive"};
    if(b?.type==="channel") return b.props?.channelId ? {type:"channel",id:b.props.channelId} : {type:"channels"};
    const menu=b?.type==="shortcuts" || b?.type==="links";
    const entries=menu && b.props?.source==="custom" ? b.props.links : view.navigation;
    const target = b?.type==="button" ? b.props?.target : menu || (b?.type==="cover" && b.props?.navigation) ? entries?.find(i=>i.id===input.itemId)?.target : undefined;
    if (!b || !target) throw new MockError(404,"入口不可用");
    return target;
  }
  if (suffix === "/resources") {
    let rows:DecorationResource[]=[];
    const inCommunity = (x:{communityId:number})=>x.communityId===id;
    switch(c.query.get("kind")) {
      case "sections": rows=community.sections;break;
      case "posts": rows=posts.map(p=>({id:p.id,name:p.title||p.body.slice(0,40)}));break;
      case "members": rows=members.map(m=>({id:m.id,name:m.displayName}));break;
      case "fields": rows=state.customFields?.filter(f=>inCommunity(f)&&f.active)??[];break;
      case "tags": rows=tagsIn(state,id).filter(t=>t.status==="ACTIVE");break;
      case "channels": rows=state.channels?.filter(inCommunity)??[];break;
      case "leaderboards": rows=state.leaderboards?.filter(b=>inCommunity(b)&&b.active)??[];break;
      case "assets": for (const file of Object.values(state.files??{})) {
        const item=availableAsset(file);
        if (item && file.communityId===id) rows.push(item);
      } break;
    }
    return paginate(rows.filter(x=>x.name.includes(c.query.get("query")??"")),c.query);
  }
  if (suffix === "/preview") {
    const {document,perspective,pageKey,blockId,page,sectionId,postId} = body<DecorationPreviewInput>(c.request);
    const issues = decorationIssues(document);
    const base = { community:{id,name:community.name,description:community.description},issues };
    if (perspective==="guest") return {...base,view:null};
    if (!canReadCommunity(state,id,user)) throw new MockError(403,"当前账号没有社区内容查看权限，无法预览成员内容");
    if (postId) {
      const beforeRead = (hook: {communityId: number; enabled: boolean; event?: string; eventType?: string}) =>
        hook.communityId === id && hook.enabled && (hook.event === "BEFORE_POST_VIEW" || hook.eventType === "post.beforeView");
      if (state.hooks?.some(beforeRead)) throw new MockError(403,"该帖需要执行阅读规则，预览仅显示摘要");
      if (!posts.some(p=>p.id===postId)) throw new MockError(404,"帖子不可用");
    }
    const view = {...appearance(document),...project(document,pageKey,false)};
    return {...base,view, data:blockId ? data(view.page,blockId,page??1,sectionId) : undefined,post:postId ? posts.find(p=>p.id===postId) : undefined};
  }
  if (suffix==="/versions") return paginate(store.versions.map(({document,issues,...meta})=>meta),c.query);
  if (suffix.startsWith("/versions/")) {
    const found=store.versions.find(v=>v.versionId===Number(suffix.slice(10)));
    if (!found) throw new MockError(404,"找不到该版本");
    return found;
  }
  if (method==="GET") return s;
  const input=body<SaveDecoration & RollbackDecoration & GenerateDecoration>(c.request);
  if (input.operationId && store.operations[input.operationId]) {
    if (store.operations[input.operationId]!==JSON.stringify(input)) throw new MockError(409,"操作参数冲突");
    return s;
  }
  if (input.expectedRevision!==s.revision || input.baseVersionId!==s.baseVersionId) throw new MockError(409,"草稿版本已变化，请先读取最新版本");
  if (suffix==="/generate") {
    const doc=structuredClone(input.document);
    const page=doc.pages.find(p=>p.pageKey===input.pageKey)??doc.pages[0];
    const unsupported = /顶部栏|平台栏|侧栏|分栏/.test(input.prompt) ? ["不支持更改平台导航或页面分栏"] : [];
    if (!unsupported.length) {
      if (input.scope==="block" && input.blockId && page.blocks[input.blockId]) Object.assign(page.blocks[input.blockId],{title:input.prompt.slice(0,20),showTitle:true});
      else if (input.scope==="order") page.order.reverse();
      else if(input.scope==="all" && /云盘/.test(input.prompt)){
        const id="b"+crypto.randomUUID().slice(0,12);
        page.blocks[id]={id,type:"drive",props:{label:"社区云盘"}};
        page.order.push(id);page.mobile?.order?.push(id);
      }
      else doc.theme.primary = /绿/.test(input.prompt) ? "#156657" : "#85405a";
    }
    return {document:doc,unsupported,...candidateReview(input.document,doc,input.pageKey,input.blockId),scope:input.scope,generationId:crypto.randomUUID(),model:"mock"};
  }
  if (suffix==="/draft") {
    const draft = method==="DELETE" ? null : structuredClone(input.document);
    const issues = draft ? decorationIssues(draft) : [];
    const invalid=issues.find(issue=>issue.code!=="UNBOUND");
    if (invalid) throw new MockError(422,invalid.path+" · "+invalid.message);
    s.sourceVersionId=draft ? input.sourceVersionId??null : null;
    store.draftModel=draft && input.generationId ? "mock" : undefined;
    s.draft=draft; s.issues=draft ? [...issues,...contrastIssues(draft.theme,draft.pages)] : issues; s.changes=draft ? decorationChanges(current,draft) : [];
  } else {
    const source = suffix==="/rollback" ? store.versions.find(v=>v.versionId===input.targetVersionId) : undefined;
    if (suffix==="/rollback" && s.draft) throw new MockError(409,"请先发布或放弃已保存的草稿");
    const document = suffix==="/rollback" ? source?.document : s.draft;
    if (!document) throw new MockError(422,"缺少草稿或历史版本");
    const problem=decorationIssues(document)[0]??contrastIssues(document.theme,document.pages)[0];
    if(problem) throw new MockError(422,problem.path+" · "+problem.message);
    checkAssets(state,id,document);
    const version:DecorationRelease = { communityId:id,versionId:state.nextId++,versionNo:store.versions.length+1,document:structuredClone(document),
      model:source?source.model:store.draftModel,sourceVersionId:source?.versionId??s.sourceVersionId??null,createdAt:new Date().toISOString(),createdById:user.id,changes:decorationChanges(current,document),changeSummary:input.changeSummary,issues:[] };
    store.versions.unshift(version); s.current=version; s.currentVersionId=s.baseVersionId=version.versionId; s.draft=null;s.sourceVersionId=null;s.changes=[];
    store.operations[input.operationId]=JSON.stringify(input);
  }
  s.revision++; s.updatedAt=new Date().toISOString(); s.updatedById=user.id;
  return s;
}
export const decorationRoutes: MockRoute[] = [
  ["GET",/^\/files\/00000000-0000-4000-8000-(\d{12})\/access$/,async c=>{
    const file=c.state.files?.[Number(c.params[1])];
    if (!file?.communityId || !availableAsset(file)) throw new MockError(404,"装修素材不可用");
    if (file.purpose==="DECORATION" && c.query.get("manage")==="1") {
      if (!canManage(c.state,file.communityId,sessionAccount(c).account.user)) throw new MockError(403,"需要社区管理权限");
    } else {
      requireCommunityContent(c,file.communityId);
      if (file.purpose==="DECORATION") {
        const published=(c.state as WithStore).decorations?.[file.communityId]?.state.current?.document;
        const user=sessionAccount(c).account.user;
        if (!decorationUsesAsset(published,mockDecorationFileId(file.summary.id),canManage(c.state,file.communityId,user))) {
          throw new MockError(404,"装修素材不可用");
        }
      }
    }
    const content=await c.media.get(file.summary.id);
    if (!content) throw new MockError(404,"装修素材内容不存在");
    return content;
  }],
  ["GET",/^\/communities\/(\d+)\/decoration(\/(?:appearance|draft|resources|versions(?:\/\d+)?|pages\/[\w-]+\/blocks\/[\w-]+\/data))?$/,mockDecoration],
  ["POST",/^\/communities\/(\d+)\/decoration(\/(?:publish|rollback|preview|generate|pages\/[\w-]+\/blocks\/[\w-]+\/action))$/,mockDecoration],
  ["PUT",/^\/communities\/(\d+)\/decoration(\/draft)$/,mockDecoration],
  ["DELETE",/^\/communities\/(\d+)\/decoration(\/draft)$/,mockDecoration],
];
