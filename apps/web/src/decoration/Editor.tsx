import { useMemo, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Type, Image, PanelsTopLeft, MousePointerClick, Minus, GalleryHorizontal, PanelTop, AlignLeft,
  Megaphone, ChartColumn, Users, List, FileText, Images, Video, ListFilter, LayoutGrid, Link, Trophy,
  MessagesSquare, HardDrive, ListChecks, type LucideIcon, ArrowDown, ArrowLeft, ArrowUp, Copy, GripVertical, Monitor, Redo2, Smartphone, Tablet, Trash2, Undo2, X } from "lucide-react";
import type { CommunityAdminDetail, DecorationBlock, DecorationBlockType, DecorationCandidate, DecorationDocument, DecorationDraftState, DecorationIssue, DecorationPage as Page, DecorationRelease, DecorationVersion, DecorationView, GenerateDecoration, DecorationTarget } from "@perfectly/contracts";
import { classicDecoration, decorationChanges, decorationIssues } from "@perfectly/contracts/decoration-policy";
import { decorationApi } from "@/services/decoration";
import { ApiError } from "@/services/transport";
import { useWallpaperStore } from "@/store/wallpaper";
import { useDecorationPreviewRefraction } from "@/pages/feed/useRefraction";
import { DecorationPage } from "./Page";
import { PostPreview } from "./PostPreview";
import { pageTheme } from "./useNavigationTint";
import { navigationColors } from "./navigation";
import { Surface, useMediaQuery } from "./Surface";
import { PagesSettings, Templates } from "./PagesSettings";
import { BackgroundSettings, PostSettings, ThemeSettings } from "./AppearanceSettings";
import { BlockSettings } from "./BlockSettings";
import { field, select, targetNames } from "./Controls";
import { createBlock, insertBlock, moveBlock, names, removeBlock, uid } from "./model";
import { themeColors, tokenNames } from "./theme";
import "./editor.css";

const catalog:Record<string,[DecorationBlockType,LucideIcon][]>={
  基础:[["rich-text",Type],["image",Image],["image-text",PanelsTopLeft],["button",MousePointerClick],["divider",Minus],["carousel",GalleryHorizontal]],
  社区:[["cover",PanelTop],["intro",AlignLeft],["announcements",Megaphone],["stats",ChartColumn],["members",Users]],
  内容:[["post-list",List],["post",FileText],["gallery",Images],["videos",Video]],
  导航:[["sections",ListFilter],["shortcuts",LayoutGrid],["links",Link]],
  扩展:[["leaderboard",Trophy],["channel",MessagesSquare],["drive",HardDrive],["fields",ListChecks]],
};
const tabs=["模板","主题","背景装饰","页面与导航","组件库","帖子样式","AI装修","历史版本"] as const;
const sizes = [[1440,"桌面",Monitor],[768,"平板",Tablet],[375,"手机",Smartphone]] as const;
const clone = (doc:DecorationDocument) => structuredClone(doc);
function initial(s:DecorationDraftState) {return s.draft??s.current?.document??classicDecoration();}
function revision(s:DecorationDraftState) {return {expectedRevision:s.revision,baseVersionId:s.currentVersionId};}
function message(e:unknown){return e instanceof Error?e.message:"操作失败，请重试";}
const missingBinding: Partial<Record<DecorationBlockType, string>> = {
  leaderboard: "请选择榜单", fields: "请选择要展示的字段", post: "请选择帖子",
  image: "请选择图片", carousel: "请添加轮播内容", button: "请选择跳转目标",
};
function issueLabel(doc: DecorationDocument, issue: DecorationIssue) {
  const page = doc.pages.find(item => item.pageKey === issue.pageKey);
  const block = issue.blockId && page?.blocks[issue.blockId];
  const section = issue.path.split(".")[1];
  const sections: Record<string, string> = {
    theme: "主题", background: "背景装饰", pages: "页面", navigation: "社区导航",
    postDefaults: "帖子样式", sectionOverrides: "分区样式", homePageKey: "首页",
  };
  const where = [page?.name || sections[section], block && (block.title || names[block.type])].filter(Boolean);
  const action = block && issue.code === "UNBOUND" ? missingBinding[block.type] : undefined;
  return (where.length ? where.join(" · ") + "，" : "") + (action || issue.message);
}
function Launch({community,onDirty,onExit}:{community:CommunityAdminDetail;onDirty:(v:boolean)=>void;onExit:()=>void}) {
  const [saved,set]=useState<DecorationDraftState>();
  const [error,fail]=useState(""); const [retry,reload]=useState(0);
  useEffect(()=>{
    const abort=new AbortController(); fail("");
    void decorationApi(community.id).draft(abort.signal).then(s=>{if(!abort.signal.aborted)set(s);},e=>{if(!abort.signal.aborted)fail(message(e));});
    return ()=>abort.abort();
  },[community.id,retry]);
  if(!saved)return error?<p role="alert">{error} <button className="secondary-button" onClick={()=>reload(n=>n+1)}>重试</button></p>:<p role="status">正在读取装修草稿</p>;
  return createPortal(<Editor community={community} saved={saved} setSaved={set} onDirty={onDirty} onExit={onExit}/>,document.body);
}
export default Launch;

function Editor({community,saved,setSaved,onDirty,onExit}:{community:CommunityAdminDetail;saved:DecorationDraftState;setSaved:(s:DecorationDraftState)=>void;onDirty:(v:boolean)=>void;onExit:()=>void}) {
  const id=community.id;const api=decorationApi(id);
  const narrow=useMediaQuery("(max-width:1000px)");
  const [width,setWidth]=useState(narrow?375:1440); const mobile=width<=640;
  const [doc,setDoc]=useState(()=>initial(saved)); const [key,setKey]=useState(doc.homePageKey);
  const [blockId,selectBlock]=useState(""); const [tab,open]=useState<typeof tabs[number]>("模板");
  const [drawer,setDrawer]=useState<"tools"|"props"|null>(null);
  const [preview,setPreview]=useState<"guest"|"member"|"edit">("edit");
  const [previewPost,setPreviewPost]=useState<number>();
  const listPosition=useRef(0);
  const [projected,project]=useState<{
    document: DecorationDocument; pageKey: string; perspective: typeof preview; view: DecorationView|null;
  }>();
  const [history,setHistory]=useState<DecorationVersion[]>([]);const [more,setMore]=useState<number|null>(1);
  const [comparison,compare]=useState<DecorationRelease>();
  const [old,inspect]=useState<DecorationRelease>();const [source,setSource]=useState(saved.sourceVersionId);
  const [candidate,propose]=useState<DecorationCandidate>(); const generation=useRef<string>();
  const [scope,setScope]=useState<GenerateDecoration["scope"]>("theme");const [prompt,setPrompt]=useState("");
  const [busy,setBusy]=useState(""); const [notice,tell]=useState(""); const [error,fail]=useState("");
  const [remoteIssues,setIssues]=useState<DecorationIssue[]>(saved.issues);
  const [conflict,mark]=useState(false);
  const [summary,setSummary]=useState("");
  const [confirming,confirmOp]=useState<"publish"|"rollback"|"leave">();
  const remote=useRef(false);const pending=useRef<string>();const timer=useRef({key:"",time:0});
  const undo=useRef<DecorationDocument[]>([]);const redo=useRef<DecorationDocument[]>([]);
  const sequence=useRef(0); const drag=useRef("");const [drop,setDrop]=useState("");
  const dialog=useRef<HTMLDialogElement>(null);const viewport=useRef<HTMLDivElement>(null);
  const [available,setAvailable]=useState(0);
  const [viewportHeight,setViewportHeight]=useState(0);
  const shown = old?.document??candidate?.document??doc;
  const page = shown.pages.find(p=>p.pageKey===key)??shown.pages.find(p=>p.pageKey===shown.homePageKey)??shown.pages[0];
  const block=page.blocks[blockId];
  const readOnly=!!old||!!candidate||preview!=="edit";
  const dirty=JSON.stringify(doc)!==JSON.stringify(initial(saved));
  const problems = [...decorationIssues(doc),...remoteIssues];
  const lowContrast = [false,true].flatMap(dark=>[
    ...themeColors(doc.theme,dark).problems.map(p=>tokenNames[p.token]),
    ...doc.pages.flatMap(page=>page.colors ? themeColors({...doc.theme,...page.colors},dark).problems.map(p=>page.name+" · "+tokenNames[p.token]) : []),
  ]);
  const changes=decorationChanges(saved.current?.document??classicDecoration(),shown);
  const editKey=useRef(""); editKey.current=key+":"+blockId+":"+sequence.current+":"+saved.revision;
  useEffect(()=>{onDirty(dirty);},[dirty]);
  useEffect(()=>{
    const dlg=dialog.current!; dlg.showModal();
    const resize=new ResizeObserver(()=>{
      setAvailable(viewport.current?.clientWidth??0);
      setViewportHeight(viewport.current?.clientHeight??0);
    });resize.observe(viewport.current!);
    return ()=>{resize.disconnect();dlg.close();onDirty(false);};
  },[]);
  useEffect(()=>{
    if(!dirty)return;
    const prevent=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue="";};
    window.addEventListener("beforeunload",prevent);return ()=>window.removeEventListener("beforeunload",prevent);
  },[dirty]);
  useEffect(()=>{
    setPreviewPost(undefined);
    if(!readOnly) return;
    const abort=new AbortController();
    const scope={document:shown,pageKey:page.pageKey,perspective:preview};
    project(undefined);
    void api.preview({document:shown,pageKey:page.pageKey,perspective:preview==="guest"?"guest":"member"},abort.signal)
      .then(r=>{if(!abort.signal.aborted)project({...scope,view:r.view});},e=>{if(!abort.signal.aborted){project({...scope,view:null});fail(message(e));}});
    return ()=>abort.abort();
  },[shown,preview,page.pageKey,readOnly]);
  useEffect(()=>{
    if(tab!=="历史版本")return;
    const abort=new AbortController();
    void api.versions(1,abort.signal).then(r=>{if(!abort.signal.aborted){setHistory(r.items);setMore(r.total>r.items.length?2:null);}},e=>{if(!abort.signal.aborted)fail(message(e));});
    return ()=>abort.abort();
  },[tab,saved.revision]);
  function replace(d:DecorationDocument){
    sequence.current++;setDoc(d);propose(undefined);inspect(undefined);setIssues([]);generation.current=undefined;pending.current=undefined;
    setPreview("edit");fail("");tell("");
  }
  function update(next:DecorationDocument,group="") {
    const now=Date.now();const groupKey=group+blockId+key;
    if(!group||timer.current.key!==groupKey||(!group.startsWith("navigationTint-") && now-timer.current.time>650))undo.current=[...undo.current.slice(-59),doc];
    redo.current=[];timer.current={key:groupKey,time:now};replace(next);
  }
  function mutate(fn:(p:Page)=>void){const d=clone(doc);fn(d.pages.find(p=>p.pageKey===page.pageKey)!);update(d);}
  function travel(back:boolean){
    const [from,to]=back?[undo.current,redo.current]:[redo.current,undo.current];
    const target=from.pop();if(target){to.push(doc);replace(target);timer.current.key="";}
  }
  function choose(k:string){setKey(k);selectBlock("");viewport.current?.scrollTo(0,0);}
  function locateIssue(issue:DecorationIssue) {
    if(issue.pageKey)choose(issue.pageKey);
    if(issue.blockId)select(issue.blockId);
    else {
      const field=issue.path.split(".")[1];
      open(field==="theme"?"主题":field==="background"?"背景装饰":field==="postDefaults"||field==="sectionOverrides"?"帖子样式":"页面与导航");
      if(narrow)setDrawer("tools");
    }
    requestAnimationFrame(()=>{
      const area=dialog.current?.querySelector(issue.blockId?".dc-props":".dc-tools .dc-panel");
      if(!area)return;
      const section=issue.path.includes(".colors")?"页面配色":issue.path.includes(".navigation")?"社区导航":
        issue.path.includes(".media")?"背景图片或视频":issue.path.includes(".poster")?"视频海报":
        issue.path.includes(".layers")?"装饰图层":issue.path.includes(".theme.")?"高级配色":undefined;
      const parent=section && Array.from(area.querySelectorAll("details")).find(item=>item.querySelector("summary")?.textContent===section);
      if(parent)parent.open=true;
      const input=(parent||area).querySelector<HTMLElement>('[aria-invalid="true"], select, textarea, input, summary');
      input?.focus();input?.scrollIntoView({block:"center"});
    });
  }
  function select(id:string){selectBlock(id);if(narrow)setDrawer("props");}
  function reorder(id:string,to:number){mutate(p=>moveBlock(p,id,to,mobile));selectBlock(id);}
  function reset(s:DecorationDraftState){setSaved(s);replace(initial(s));setSource(s.sourceVersionId);mark(false);setIssues(s.issues);undo.current=[];redo.current=[];}
  async function task(title:string,fn:()=>Promise<void>){
    if(remote.current)return; remote.current=true;setBusy(title);fail("");tell("");
    try{await fn();}catch(e){fail(message(e));if(e instanceof ApiError){if(e.issues)setIssues(e.issues);if(e.statusCode===409)mark(true);}}
    finally{setBusy("");remote.current=false;}
  }
  const save=async()=>{
    if(dialog.current?.querySelector('[aria-invalid="true"]'))throw new Error("请先修正色值");
    const n=sequence.current;
    const result=await api.save({...revision(saved),document:doc,sourceVersionId:source,generationId:generation.current});
    setSaved(result);mark(false);pending.current=undefined;
    if(n===sequence.current){setDoc(initial(result));setIssues(result.issues);tell("已保存草稿");}
    else tell("保存期间有新修改，请再次保存");
    return result;
  };
  const commit=()=>task("提交中",async()=>{
    if(confirming==="leave"){await save();onExit();return;}
    const n=sequence.current;
    const state=dirty?await save():saved;
    if(n!==sequence.current){confirmOp(undefined);return;}
    const info={...revision(state),operationId:pending.current??=crypto.randomUUID(),changeSummary:summary.trim()};
    const result=confirming==="rollback"&&old?await api.rollback({...info,targetVersionId:old.versionId}):await api.publish(info);
    reset(result);confirmOp(undefined);choose(initial(result).homePageKey);tell("已发布第"+result.current?.versionNo+"版");
  });
  const request=(kind:"publish"|"rollback")=>{
    if(kind==="publish" && (problems.length||lowContrast.length)){fail(lowContrast.length?"请在主题中修正对比度不足的颜色 · "+[...new Set(lowContrast)].join("、"):"请先处理装修配置中的问题");return;}
    if(kind==="rollback" && (dirty || saved.draft)){fail("请先保存并发布或放弃当前草稿");return;}
    setSummary(kind==="rollback"?"回滚到第"+old?.versionNo+"版":changes.join("、").slice(0,200)||"发布社区装修");confirmOp(kind);
  };
  const exit=()=>{if(dirty)confirmOp("leave");else onExit();};
  const generate=()=>task("正在生成",async()=>{
    const token=editKey.current;
    const r=await api.generate({...revision(saved),document:candidate?.document??doc,scope,prompt,pageKey:page.pageKey,blockId:scope==="block"?blockId:undefined});
    if(editKey.current!==token){tell("编辑内容已变化，未应用迟到的结果");return;}
    propose(r);inspect(undefined);setPreview("member");
  });
  const previewTarget=(target:DecorationTarget)=>{
    if(target.type==="page")return choose(target.pageKey);
    if(target.type==="post"){
      listPosition.current=viewport.current?.scrollTop??0;
      viewport.current?.scrollTo(0,0);
      setPreviewPost(target.id);
      return;
    }
    tell("预览中不会执行此操作");
  };
  const view:DecorationView={...shown,communityId:id,page,versionId:saved.currentVersionId,versionNo:saved.current?.versionNo??0};
  const controls={doc,id,update};
  const library=<div className="dc-library">{Object.entries(catalog).map(([category,entries])=><section key={category}><h3>{category}</h3>{entries.map(([type,Icon])=><button key={type} onClick={()=>{
    const b=createBlock(type);mutate(p=>insertBlock(p,b));select(b.id);
    requestAnimationFrame(()=>document.getElementById("dc-edit-"+b.id)?.scrollIntoView({block:"center"}));
  }}><Icon size={21} aria-hidden/>{names[type]}</button>)}</section>)}</div>;
  const tools={
    "模板":<Templates {...controls} choose={choose} pageKey={page.pageKey}/>,"主题":<ThemeSettings {...controls}/>,"背景装饰":<BackgroundSettings {...controls}/>,
    "帖子样式":<PostSettings {...controls}/>,"页面与导航":<PagesSettings {...controls} page={page} choose={choose}/>,"组件库":library,
    "AI装修":<div className="dc-fields">{selectScope(scope,setScope)}{field("装修需求",prompt,setPrompt,true)}
      <button className="primary-button" disabled={!!busy||!prompt.trim()||scope==="block"&&!block} onClick={generate}>{candidate?"再次生成":"生成候选"}</button>
      {candidate && <><b>{candidate.model}</b>{candidate.unsupported.map(t=><p key={t}>{t}</p>)}{candidate.changes.join("、")}
        {candidate.actions?.map(({path,label,target})=><p key={path}>「{label}」将打开{targetNames[target.type]}{target.type==="external"?" · "+target.url:target.type==="page"?" · "+target.pageKey:"id" in target?" · "+target.id:""}</p>)}
        {!!candidate.differences?.length && <details><summary>查看字段差异（{candidate.differences.length}）</summary>
          {candidate.differences.map(({operation,path})=><p key={path}>{({add:"新增",remove:"删除",change:"修改"})[operation]} <code>{path}</code></p>)}
        </details>}
        <button disabled={!candidate.changes.length} onClick={()=>{update(candidate.document);generation.current=candidate.generationId;choose(candidate.document.homePageKey);}}>应用候选</button>
        <button onClick={()=>{propose(undefined);setPreview("edit");}}>放弃候选</button></>}
    </div>,
    "历史版本":<div className="dc-fields dc-history">{!history.length && <p>暂未发布版本</p>}{history.map(v=><button key={v.versionId} aria-pressed={old?.versionId===v.versionId} onClick={()=>task("读取版本",async()=>{
      const record=await api.version(v.versionId); inspect(record);compare(undefined);propose(undefined);setPreview("member");choose(record.document.homePageKey);
    })}><span>第{v.versionNo}版 · {v.changeSummary}</span><small>{new Date(v.createdAt).toLocaleString("zh-CN", { hour12: false })} · 操作者{v.createdById}</small></button>)}
    {!!more && <button onClick={()=>task("加载中",async()=>{const r=await api.versions(more);setHistory([...history,...r.items]);setMore(r.total>r.page*r.pageSize?more+1:null);})}>加载更多</button>}
    {old && <>{old.model && <p>生成模型　{old.model}</p>}<p>{old.changes.join("、")}</p>
      <label className="dc-field">对比版本<select value={comparison?.versionId??""} disabled={!!busy} onChange={e=>{
        const id=Number(e.target.value);
        if(!id)compare(undefined);
        else void task("读取对比版本",async()=>compare(await api.version(id)));
      }}><option value="">当前线上版本</option>{history.filter(v=>v.versionId!==old.versionId).map(v=><option key={v.versionId} value={v.versionId}>第{v.versionNo}版</option>)}</select></label>
      <section aria-label="版本差异"><strong>第{comparison?.versionNo??saved.current?.versionNo??0}版 → 第{old.versionNo}版</strong>
        <p>{decorationChanges(comparison?.document??saved.current?.document??classicDecoration(),old.document).join("、")||"两版配置相同"}</p>
        {old.issues.map(issue=><p key={issue.path}>{issueLabel(old.document,issue)}</p>)}
      </section><button onClick={()=>request("rollback")}>回滚到此版本</button><button onClick={()=>{update(old.document);setSource(old.versionId);}}>复制为本地草稿</button></>}
    </div>,
  }[tab];
  function wrap(b:DecorationBlock,node:ReactNode,i:number){
    return <div className="dc-editable" id={"dc-edit-"+b.id} key={b.id} tabIndex={0} draggable aria-label={names[b.type]} data-selected={blockId===b.id} data-drop={drop===b.id}
      onDragStart={e=>{drag.current=b.id;e.dataTransfer.setData("text/plain",b.id);}}
      onDragOver={e=>{if(drag.current){e.preventDefault();setDrop(b.id);}}} onDragEnd={()=>{setDrop("");drag.current="";}}
      onDrop={e=>{e.preventDefault();if(drag.current)reorder(drag.current,i);drag.current="";setDrop("");}}
      onKeyDown={e=>{if(e.target!==e.currentTarget)return;if(e.key==="Enter")select(b.id);if(e.altKey&&["ArrowUp","ArrowDown"].includes(e.key)){e.preventDefault();reorder(b.id,i+(e.key==="ArrowUp"?-1:1));}}}
      onClick={()=>select(b.id)}>
      <div ref={el=>{if(el)el.inert=true;}}>{node}</div>
      <div className="dc-move" onClick={e=>e.stopPropagation()}><GripVertical size={14}/>{b.title||names[b.type]}
        <button aria-label="上移组件" disabled={!i} onClick={()=>reorder(b.id,i-1)}><ArrowUp/></button>
        <button aria-label="下移组件" disabled={i===page.order.length-1} onClick={()=>reorder(b.id,i+1)}><ArrowDown/></button>
        <button aria-label="复制组件" onClick={()=>{const next={...structuredClone(page.blocks[b.id]),id:uid()};delete next.origin;mutate(p=>insertBlock(p,next));selectBlock(next.id);}}><Copy/></button>
        <button aria-label="删除组件" onClick={()=>{mutate(p=>removeBlock(p,b.id));selectBlock("");}}><Trash2/></button>
      </div>
    </div>;
  }
  const scale=Math.min(1,(available||width)/width);
  const matchesPreview = projected?.document === shown && projected.pageKey === page.pageKey && projected.perspective === preview;
  const stage = readOnly ? (matchesPreview ? projected.view : undefined) : view;
  const stageTheme = stage ? pageTheme(stage) : undefined;
  const siteWallpaper = useWallpaperStore((state) => state.wallpaper);
  const solidPreview = useMediaQuery("(prefers-reduced-transparency: reduce), (forced-colors: active)");
  const stageLegacyGlass = Boolean(!solidPreview && siteWallpaper !== "plain" && stageTheme && stageTheme.glass === 0 && stageTheme.opacity === 100);
  const stageLiquid = Boolean(!solidPreview && stageTheme && (stageTheme.glass > 0 || stageLegacyGlass));
  useDecorationPreviewRefraction(
    viewport,
    stageLiquid && !mobile,
    `${page.pageKey}:${stageTheme?.glass ?? 0}:${stageTheme?.opacity ?? 100}:${stageTheme?.radius ?? 0}:${page.order.join(",")}:${width}`,
  );
  const navigationStyle=navigationColors(stageTheme) as React.CSSProperties;
  // Navigation tint is applied locally. Data blocks only need a new projection
  // when their input document changes beyond this display-only percentage.
  const previewKey=JSON.stringify(shown,(name,value)=>name==="navigationTintPercent"?undefined:value);
  const dataDocument=useMemo(()=>shown,[previewKey]);
  const returnToList=()=>{
    setPreviewPost(undefined);
    requestAnimationFrame(()=>viewport.current?.scrollTo(0,listPosition.current));
  };
  const closePreview=()=>{setPreviewPost(undefined);setPreview("edit");propose(undefined);inspect(undefined);};
  return <dialog ref={dialog} className="dc-editor" aria-label="社区装修" onCancel={e=>{e.preventDefault();if(confirming)confirmOp(undefined);else if(drawer)setDrawer(null);else if(previewPost)returnToList();else if(readOnly)closePreview();else exit();}}>
    <header className="dc-bar">
      <button aria-label="退出装修" onClick={exit}><ArrowLeft size={18}/></button><strong>{community.name}</strong>
      <span role="status">{busy||(dirty?"本地修改":saved.draft?"已保存未发布":"线上版本 "+(saved.current?.versionNo??0))}</span>
      <button aria-label="撤销" disabled={!undo.current.length||readOnly} onClick={()=>travel(true)}><Undo2/></button>
      <button aria-label="重做" disabled={!redo.current.length||readOnly} onClick={()=>travel(false)}><Redo2/></button>
      <div className="dc-size">{sizes.map(([v,title,Icon])=><button aria-label={title+"预览"} key={v} aria-pressed={width===v} onClick={()=>setWidth(v)}><Icon/></button>)}</div>
      <select aria-label="预览视角" value={preview} onChange={e=>{if(e.target.value==="edit")closePreview();else setPreview(e.target.value as "member"|"guest");}}><option value="edit">编辑</option><option value="member">成员预览</option><option value="guest">访客预览</option></select>
      <button disabled={!!busy||readOnly||!dirty} onClick={()=>task("保存中",async()=>{await save();})}>保存草稿</button>
      <button className="primary-button" disabled={!!busy||readOnly||(!dirty&&!saved.draft)} onClick={()=>request("publish")}>发布</button>
    </header>
    {(notice||error||problems.length>0) && <div className="dc-notice" role={error?"alert":"status"}>{error||notice}
      {problems.slice(0,3).map((p,i)=>!readOnly
        ? <button key={i} data-issue-path={p.path} onClick={()=>locateIssue(p)}>{issueLabel(doc,p)}</button>
        : <span key={i}>{issueLabel(doc,p)}</span>)}
      {conflict && <button onClick={()=>task("读取最新草稿",async()=>{const latest=await api.draft();
        const diff=decorationChanges(initial(latest),doc);
        undo.current=[...undo.current.slice(-59),initial(latest)];redo.current=[];
        setSaved(latest);mark(false);tell("已读取最新版本，本地修改已保留。撤销可切回最新版本。差异为"+(diff.join("、")||"无"));})}>保留本地修改并读取最新版本</button>}
      {(error || notice) && <button aria-label="关闭提示" onClick={()=>{fail("");tell("");}}><X size={16}/></button>}</div>}
    <div className="dc-work">
      <aside className="dc-tools" data-open={drawer==="tools"}><div className="dc-tools-tabs">{tabs.map(t=><button key={t} aria-pressed={t===tab} onClick={()=>{open(t);if(old||candidate)closePreview();}}>{t}</button>)}</div>
        <div className="dc-panel" key={tab}><h3>{tab}</h3>
          {readOnly && tab!=="历史版本" && tab!=="AI装修" ? <p>预览时只能浏览内容。要修改设置，请先退出预览。</p> : tools}
        </div></aside>
      <main className="dc-workspace"><div className="dc-scope">
        <select aria-label="当前页面" value={page.pageKey} onChange={e=>choose(e.target.value)}>{shown.pages.map(p=><option value={p.pageKey} key={p.pageKey}>{p.name}</option>)}</select>
        <span>{width}px</span>{mobile && !readOnly && <button onClick={()=>mutate(p=>{if(p.mobile)delete p.mobile.order;})}>继承默认顺序</button>}
        {readOnly && <button onClick={closePreview}>返回编辑</button>}
      </div><div ref={viewport} className="dc-viewport">
        <div className="dc-canvas" style={{width,zoom:Math.max(.1,scale),"--dc-preview-height":Math.ceil(viewportHeight/Math.max(.1,scale))+"px"} as React.CSSProperties}>
          <div className="dc-preview-shell" data-horizontal={width<=900} data-detail-open={!!previewPost} data-liquid-glass={stageLiquid ? "1" : undefined} style={navigationStyle}>
          <div className="dc-preview-header" aria-hidden="true"><strong>Perfectly</strong>{!mobile && <span>搜索社区、帖子或标签</span>}
            {mobile ? <small>{preview==="guest"?"登录":"退出"}</small> : <b>{preview==="guest"?"登录":"发布帖子"}</b>}</div>
          <div className="dc-preview-side" aria-hidden="true"><span>浏览社区</span><strong>{community.name}</strong></div>
          {stage ? <Surface appearance={{...stage,theme:stageTheme!}} mobile={mobile} preview legacyLiquidGlass={stageLegacyGlass} extraClass={previewPost ? (stageLiquid ? "dc-route dc-route--custom dc-route--liquid" : "dc-route dc-route--custom") : undefined} media={stage.page.background}>
            {previewPost && readOnly && preview==="member" && <PostPreview communityId={id} postId={previewPost} doc={shown} pageKey={stage.page.pageKey} back={returnToList}/>}
            <div hidden={!!previewPost}><DecorationPage key={stage.page.pageKey} active mobile={mobile} view={stage} community={community} refresh={0} preview={dataDocument} onTarget={previewTarget} wrap={readOnly?undefined:wrap}/></div>
          </Surface> : stage===null && preview!=="guest" ? <p className="dc-guest">当前账号无法预览该页面的成员内容</p> : stage===null ? <section className="dc-guest"><h1>{community.name}</h1><p>{community.description}</p><h2>你还没有加入社区</h2><button disabled>加入社区</button></section>:<p>正在读取预览</p>}
          </div>
        </div></div></main>
      <aside className="dc-props dc-panel" data-open={drawer==="props"}>
        {!readOnly && block ? <BlockSettings key={blockId} {...controls} page={page} block={block} mobile={mobile}/> : <><h3>{old?"历史版本":candidate?"候选修改":"当前页面"}</h3><p>{page.name}</p>
          {!readOnly && page.order.map(item=><button key={item} onClick={()=>select(item)}>{page.blocks[item].title||names[page.blocks[item].type]}</button>)}
          {!readOnly && <button onClick={()=>{open("组件库");setDrawer("tools");}}>添加组件</button>}</>}
        <hr/><h3>变更摘要</h3><p>{changes.join("、")||"与线上版本相同"}</p>
        {!readOnly && dirty && <button onClick={()=>{if(confirm("放弃本地修改？"))reset(saved);}}>放弃本地修改</button>}
        {!readOnly && saved.draft && <button disabled={!!busy||dirty} onClick={()=>{if(confirm("清除已保存的草稿？"))void task("清除中",async()=>reset(await api.clear(revision(saved))));}}>清除已保存草稿</button>}
      </aside>
    </div>
    {narrow && <footer><button onClick={()=>setDrawer(drawer==="tools"?null:"tools")}>{drawer==="tools"?"收起工具":"工具与模板"}</button><button onClick={()=>setDrawer(null)}>查看页面</button><button onClick={()=>setDrawer(drawer==="props"?null:"props")}>{drawer==="props"?"收起属性":"组件属性"}</button></footer>}
    {confirming && <div className="dc-confirm"><section role="alertdialog"><h3>{confirming==="leave"?"离开前保存修改？":confirming==="rollback"?"确认回滚到第"+old?.versionNo+"版？":"确认发布整套装修？"}</h3>
      <p>{changes.join("、")||"未更改配置"}</p>{confirming!=="leave"&&field("版本说明",summary,v=>{setSummary(v);pending.current=undefined;},true)}
      {error && <p role="alert">{error}</p>}<div className="dc-row"><button disabled={!!busy} onClick={()=>confirmOp(undefined)}>取消</button>{confirming==="leave" && <button onClick={onExit}>放弃并离开</button>}
        <button disabled={!!busy || (confirming!=="leave"&&!summary.trim())} className="primary-button" onClick={commit}>{confirming==="leave"?"保存并离开":confirming==="rollback"?"确认回滚":"确认发布"}</button></div></section></div>}
  </dialog>;
}
function selectScope(scope:GenerateDecoration["scope"],change:(s:GenerateDecoration["scope"])=>void){
  return select("修改范围",scope,{all:"整套装修",theme:"配色",order:"组件顺序",block:"选中组件"},change);
}
