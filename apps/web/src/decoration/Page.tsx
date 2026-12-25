import { useMemo, useEffect, useState, useRef, type CSSProperties, type ReactNode } from "react";
import type { CommunityAnnouncement, CommunityDetail, DecorationBlock as Block, DecorationDocument, DecorationView, DecorationTarget, DecorationData, DecorationNav, Post, AssetRef } from "@perfectly/contracts";
import { Archive, ExternalLink, HardDrive, MessageCircle, RefreshCcw, Trophy } from "lucide-react";
import { PostCard } from "@/components/PostCard";
import { LiveAttachment } from "@/components/media/LivePostMedia";
import { MediaAttachment } from "@/components/media/MediaAttachment";
import { Avatar } from "@/components/Avatar";
import { CommunityAnnouncements } from "@/pages/feed/CommunityAnnouncements";
import { decorationApi } from "@/services/decoration";
import { ApiError } from "@/services/transport";
import { fromLivePost, type LivePost } from "@/services/live-post-contract";
import { effectiveBlock, names } from "./model";
import { Picture, useMotion } from "./Surface";
import { blockGlass } from "./theme";

interface Props {
  community: CommunityDetail; view: DecorationView; mobile: boolean; active: boolean; refresh: number;
  onTarget: (target: DecorationTarget) => void; onExpired?: () => void; preview?: DecorationDocument;
  wrap?: (block: Block, node: ReactNode, index: number) => ReactNode;
  defaultList?: ReactNode; actions?: ReactNode; onSection?: (id:number | null)=>void; section?:number | null;
}
function Slides({ slides, interval, mobile, preview, active }: { slides: AssetRef[]; interval?: number; mobile:boolean; preview:boolean; active:boolean }) {
  const [index,set] = useState(0);
  const [paused,pause] = useState(false);
  const motion = useMotion(active && !paused);
  useEffect(()=>{
    if (!motion || slides.length < 2) return;
    const timer = setInterval(()=>set(i=>(i+1)%slides.length),Math.max(3,interval??6)*1000);
    return () => clearInterval(timer);
  },[motion,slides.length,interval]);
  if (!slides.length) return <p>尚未选择图片</p>;
  return <div className="dc-slides"><Picture asset={slides[index%slides.length]} mobile={mobile} manage={preview} animate={motion}/>
    <div className="dc-slide-controls"><button onClick={()=>set(i=>(i+slides.length-1)%slides.length)}>上一张</button>
      <button onClick={()=>pause(x=>!x)}>{paused ? "继续轮播" : "暂停轮播"}</button><button onClick={()=>set(i=>(i+1)%slides.length)}>下一张</button></div></div>;
}
function ListMedia({post,active,video}:{post:Post;active:boolean;video:boolean}) {
  const root=useRef<HTMLDivElement>(null);
  const [near,setNear]=useState(false);
  const live=post.liveAttachments?.find(f=>f.kind==="VIDEO");
  const file=post.attachments?.find(a=>a.file.kind===(video?"VIDEO":"IMAGE") && a.file.availability==="AVAILABLE");
  useEffect(()=>{
    if(!active || !root.current)return;
    const observer=new IntersectionObserver(([entry])=>setNear(entry.isIntersecting),{rootMargin:"100px"});
    observer.observe(root.current);
    return ()=>observer.disconnect();
  },[active]);
  if(!file && !(video && live))return null;
  return <div className="dc-list-media" ref={root} onPlayCapture={event=>{
    const player=event.target;
    if(player instanceof HTMLVideoElement)document.querySelectorAll<HTMLVideoElement>(".dc-list-media video").forEach(other=>{
      if(player!==other)other.pause();
    });
  }}>
    {active && near && (file ? <MediaAttachment active file={file.file} altText={file.altText}/> : <LiveAttachment file={live!}/>)}
  </div>;
}
function Rows({block,rows,props,filter}:{block:Block;rows:DecorationData["items"];props:Props;filter?:number}) {
  const {view,active,onTarget} = props;
  if (block.type === "post-list" || block.type === "gallery" || block.type === "videos" || block.type === "post") {
    const id = block.type === "post" ? undefined : filter ?? block.props?.sectionId;
    const variant = block.variant ?? (id && view.sectionOverrides[id]?.list) ?? view.postDefaults.list;
    return <div className={"post-list dc-list-"+variant}>{rows.map(row=>{
      const post = __MOCK_MODE__ ? row as unknown as Post : fromLivePost(row as unknown as LivePost);
      const card=<PostCard key={post.id} post={post} active={active} onOpen={p=>onTarget({type:"post",id:p.id})}/>;
      if (block.type!=="videos" && block.type!=="gallery" && variant!=="stream")return card;
      const hasVideo=post.liveAttachments?.some(f=>f.kind==="VIDEO") || post.attachments?.some(a=>a.file.kind==="VIDEO");
      const video=block.type==="videos" || (!!hasVideo && (block.type!=="gallery" || block.props?.media!=="image"));
      return <div key={post.id} className="dc-media-entry"><ListMedia post={post} active={active} video={video}/>{card}</div>;
    })}</div>;
  }
  return <ul className="dc-rows">{rows.map((item,i)=>{
    const user = (item.user??item) as { displayName?:string; avatarUrl?:string; avatarFileId?:number };
    return <li key={i} data-medal={block.type === "leaderboard" && block.props?.podium && Number(item.rank)<=3 || undefined}>
      {block.type === "leaderboard" && <b>{String(item.rank)}</b>}
      {user.displayName && !(block.type === "leaderboard" && block.props?.avatar===false) && <Avatar name={user.displayName} src={user.avatarUrl} fileId={user.avatarFileId} active={active}/>}
      <span>{String(user.displayName ?? item.name ?? "")}</span>
      {"value" in item && !(block.type === "leaderboard" && block.props?.value===false) && <strong>{String(item.value??"未填写")}</strong>}
    </li>;
  })}</ul>;
}
function PreviewAnnouncements({document,communityId,pageKey,block,limit}:{document:DecorationDocument;communityId:number;pageKey:string;block:Block;limit:number}) {
  const load=useMemo(()=>async(id:number,page:number,signal:AbortSignal)=>{
    const {data}=await decorationApi(id).preview({document,perspective:"member",pageKey,blockId:block.id,page},signal);
    if(!data) throw new Error("预览中暂时无法读取公告");
    return {...data,items:data.items as unknown as CommunityAnnouncement[]};
  },[document,pageKey,block.id]);
  return <CommunityAnnouncements id={communityId} load={load} refreshKey={0} hideWhenEmpty={block.hideWhenEmpty} previewLimit={limit}/>;
}
// A request belongs only to this mounted page and this projection. An individual
// list may change its filter without cancelling another list's pending read.
function pageReads() {
  const pending=new Map<string,{controller:AbortController; data:Promise<DecorationData>; users:number}>();
  return (key:string,signal:AbortSignal,read:(signal:AbortSignal)=>Promise<DecorationData>)=>{
    let entry=pending.get(key);
    if(!entry){
      const controller=new AbortController();
      const data=read(controller.signal).finally(()=>{
        if(pending.get(key)?.controller===controller)pending.delete(key);
      });
      entry={controller,data,users:0};
      pending.set(key,entry);
    }
    const shared=entry;
    shared.users++;
    signal.addEventListener("abort",()=>{
      if(--shared.users===0 && pending.get(key)===shared){
        pending.delete(key);
        shared.controller.abort();
      }
    },{once:true});
    return shared.data;
  };
}
function DataBlock({block,props,filter,read}:{block:Block;props:Props;filter?:number;read:ReturnType<typeof pageReads>}) {
  const {view,preview,active,refresh,community} = props;
  const ref = useRef<HTMLDivElement>(null);
  const [near,setNear] = useState(false);
  const [rows,setRows] = useState<DecorationData>();
  const [page,setPage] = useState(1);
  const [retry,bump] = useState(0);
  const [error,fail] = useState("");
  const [busy,setBusy] = useState(false);
  useEffect(()=>{
    const observer = new IntersectionObserver(([entry])=>{if(entry.isIntersecting){setNear(true);observer.disconnect();}},{rootMargin:"600px"});
    if (ref.current) observer.observe(ref.current);
    return ()=>observer.disconnect();
  },[]);
  useEffect(()=>{
    if(!near || !active) return;
    const abort = new AbortController();
    const api = decorationApi(community.id);
    const load = (n:number) => read(JSON.stringify([block.type,block.access,block.hideWhenEmpty,block.props,filter,n]),abort.signal,async signal=>{
      if(!preview) return api.data(view,block.id,n,filter,signal);
      const result = await api.preview({document:preview,perspective:"member",pageKey:view.page.pageKey,blockId:block.id,page:n,sectionId:filter},signal);
      if (!result.data) throw new Error("当前视角无法读取此组件");
      return result.data;
    });
    setBusy(true);fail("");
    const start = rows && page === rows.page + 1 ? page : 1;
    void Promise.all(Array.from({length:page-start+1},(_,i)=>load(start+i))).then(parts=>{
      if (abort.signal.aborted) return;
      setRows({...parts[parts.length-1],items:[...(start>1 ? rows!.items : []),...parts.flatMap(r=>r.items)]});
    },e=>{
      if(abort.signal.aborted)return;
      if(e instanceof ApiError && [403,409].includes(e.statusCode)) {setRows(undefined);props.onExpired?.();}
      fail(e.message);
    }).finally(()=>{if(!abort.signal.aborted)setBusy(false);});
    return ()=>abort.abort();
  },[near,active,community.id,preview,view.versionId,view.page.pageKey,block.id,page,retry,refresh,filter,read]);
  if(rows?.hidden && !error) return <div ref={ref} hidden className="dc-empty-data"/>;
  return <div ref={ref} className="dc-data" aria-busy={busy}>
    {rows?.items.length ? <Rows block={block} rows={rows.items} props={props} filter={filter}/> : !error && <p>{busy||!near ? "正在加载" : block.type==="post-list" ? "这个社区还没有帖子" : "暂无可展示的内容"}</p>}
    <div className="dc-data-footer">{error ? <div role="alert">{error} <button className="secondary-button" onClick={()=>bump(n=>n+1)}>重试</button></div> :
      rows && rows.total > rows.items.length && (block.type === "post-list" || block.type === "gallery" || block.type === "videos") && block.props?.paginate !== false && <button className="secondary-button" disabled={busy} onClick={()=>setPage(n=>n+1)}>{busy ? "正在加载" : "加载更多"}</button>}
    </div>
  </div>;
}
function links(nav:DecorationNav[],run:(t:DecorationTarget,id?:string)=>void,variant?:string) {
  return <nav className={"dc-links dc-links-"+variant} aria-label="社区导航">{nav.filter(item=>!item.hidden).map(item=>{
    const Icon = ({drive:HardDrive,channels:MessageCircle,leaderboards:Trophy,external:ExternalLink,refresh:RefreshCcw} as Record<string,typeof HardDrive>)[item.icon??item.target.type] ?? Archive;
    return <button type="button" className="community-tool" aria-label={item.title==="频道"?"社区频道":item.title==="排行榜"?"社区排行榜":undefined} key={item.id} onClick={()=>run(item.target,item.id)}><Icon size={16}/>{item.title}{item.target.type==="external" && <small>{item.target.url.split("/")[2]}</small>}</button>;
  })}</nav>;
}
export function DecorationPage(props:Props) {
  const {community,view,mobile,actions,preview,onTarget,wrap,active} = props;
  const [filters,setFilters] = useState<Record<string,number|undefined>>({});
  const [error,setError] = useState("");
  const page = view.page;
  const read=useMemo(pageReads,[community.id,view.versionId,page.pageKey,preview,props.refresh,active]);
  const motion = useMotion(active);
  const picture = {mobile,manage:!!preview,animate:motion};
  function render(b:Block) {
    const run = (target:DecorationTarget,itemId?:string) => {
      if (preview) {onTarget(target);return;}
      setError("");
      void decorationApi(community.id).action(view,b.id,itemId).then(onTarget,e=>{setError(e.message); if(e.statusCode===409)props.onExpired?.();});
    };
    switch(b.type) {
      case "rich-text": return <div className="dc-rich">{b.props?.description ? community.description : b.props?.text}{b.props?.runs?.map((run,i)=>"asset" in run ? <Picture key={i} {...picture} asset={run.asset}/> : <span key={i} style={{fontWeight:run.bold?700:undefined,fontStyle:run.italic?"italic":undefined}}>{run.text}</span>)}</div>;
      case "intro":return <p className="dc-rich">{b.props?.text || community.description || "社区暂未填写简介"}</p>;
      case "image-text":return <div className="dc-pair" data-direction={b.props?.direction}>
        <Picture {...picture} asset={b.props?.asset}/><p className="dc-rich">{b.props?.text}</p></div>;
      case "channel":case "drive": {
        const channel=b.type==="channel";
        const target:DecorationTarget=channel && b.props?.channelId ? {type:"channel",id:b.props.channelId} : {type:channel?"channels":"drive"};
        const Icon=channel?MessageCircle:HardDrive;
        return <button type="button" className="community-tool" onClick={()=>run(target)}><Icon size={16}/>{b.props?.label || (channel?"社区频道":"社区云盘")}</button>;
      }
      case "image": return <Picture {...picture} asset={b.props?.asset}/>;
      case "button": return <button type="button" className="primary-button" onClick={()=>b.props?.target && run(b.props.target)}>{b.props?.label||"打开"}</button>;
      case "divider": return <hr style={{borderWidth:(b.props?.thickness??1)+"px 0 0"}}/>;
      case "carousel": return <Slides {...picture} active={active} preview={!!preview} slides={b.props?.slides??[]} interval={b.props?.interval}/>;
      case "cover": return <div className="dc-cover" style={{minHeight:b.props?.height}}>
        <Picture {...picture} asset={b.props?.asset} decorative/>
        <div className="dc-cover-copy"><h1 className="community-hero__title">{community.name}</h1>
          {b.props?.description!==false && <p className="community-hero__description">{community.description}</p>}
          <small>
            <span>{community.memberCount} 位成员 · {community.postCount} 篇帖子</span>{" "}
            <span>{community.joinApprovalRequired ? "加入需审核" : "可直接加入"}</span>
          </small>
          {b.props?.navigation && links(view.navigation,run,"cover")}</div>
      </div>;
      case "announcements":return preview ? <PreviewAnnouncements document={preview} pageKey={page.pageKey} communityId={community.id} block={b} limit={b.variant==="single" ? 1 : b.props?.limit??3}/> : <CommunityAnnouncements id={community.id} refreshKey={props.refresh} hideWhenEmpty={b.hideWhenEmpty} previewLimit={b.variant==="single" ? 1 : b.props?.limit??3}/>;
      case "stats":return <div className="dc-stats">{(b.props?.fields??["members","posts","sections"]).map(field=><div key={field}><strong>{{members:community.memberCount,posts:community.postCount,sections:community.sections.length}[field]}</strong>{{members:"成员",posts:"帖子",sections:"分区"}[field]}</div>)}</div>;
      case "links":case "shortcuts":return links(b.props?.source==="custom" ? b.props.links??[] : view.navigation,run,b.variant);
      case "sections": {
        const target = b.props?.targetBlockId;
        const selected = target && !props.defaultList ? filters[target] : props.section;
        const select = (id?:number) => {
          if(target && !props.defaultList) setFilters(x=>({...x,[target]:id}));
          else if(props.onSection) props.onSection(id??null);
          else onTarget(id ? {type:"section",id} : {type:"discussion"});
        };
        return <nav className="section-filter" aria-label="社区分区">{[{id:0,name:"全部"},...community.sections].map(s=><button key={s.id} type="button" className="section-filter__item" aria-current={(selected??0)===s.id?"true":undefined} onClick={()=>select(s.id||undefined)}>{s.name}</button>)}</nav>;
      }
      default: return b.type === "post-list" && props.defaultList ? props.defaultList : <DataBlock read={read} key={b.id+":"+filters[b.id]} props={props} block={b} filter={filters[b.id]}/>;
    }
  }
  const order = mobile && page.mobile?.order || page.order;
  return <div className="dc-page">
    {order[0]!==undefined && page.blocks[order[0]]?.type==="cover" && effectiveBlock(page,order[0],mobile).enabled!==false ? null : actions}{error && <div role="alert">{error}</div>}
    {order.map((id,index)=>{
      const b = effectiveBlock(page,id,mobile);
      if (!b || (!wrap && b.enabled===false)) return null;
      const hidden = b.enabled===false ? "此组件已停用或在当前设备上隐藏" : wrap && (page.access==="admins" || b.access==="admins") ? "仅管理员可见，成员预览不读取此组件" : null;
      const glass = b.material==="glass" ? blockGlass(view.theme,b) : undefined;
      const materialStyle = glass ? {"--dc-glass-opacity":glass.opacity+"%","--dc-glass-blur":glass.blur+"px"} as CSSProperties : undefined;
      const node = <section className={"dc-block dc-block-"+b.type} key={id} data-block={id} data-border={b.showBorder} data-material={b.material} data-variant={b.variant} data-disabled={!!hidden || undefined} style={materialStyle}>
        {b.showTitle && <h2>{b.title || names[b.type]}</h2>}{hidden ? <p>{hidden}</p> : render(b)}
      </section>;
      return wrap ? wrap(b,node,index) : index===0 && b.type==="cover" ? <div className="dc-intro" key={id}>{node}{actions}</div> : node;
    })}
  </div>;
}
