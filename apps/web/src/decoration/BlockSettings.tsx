import type { DecorationBlock as Block, DecorationPage as Page, DecorationMobileOverride, AssetRef, DecorationProps } from "@perfectly/contracts";
import { Asset, Resource, Section, Target, Links, check, field, range, select, type EditProps } from "./Controls";
import { createBlock, names, variants } from "./model";
import { blockGlass } from "./theme";

function toggle<T>(values:T[], v:T) { return values.includes(v) ? values.filter(x=>x!==v) : [...values,v]; }
export function BlockSettings({id,doc,update,page,block:b,mobile}:{page:Page;block:Block;mobile:boolean}&EditProps) {
  const patch=(changes:Partial<Block>,group?:string)=>{
    const d=structuredClone(doc); Object.assign(d.pages.find(p=>p.pageKey===page.pageKey)!.blocks[b.id],changes);update(d,group);
  };
  const props=(changes:Partial<DecorationProps[keyof DecorationProps]>,group?:string)=>patch({props:{...b.props,...changes}} as Partial<Block>,group);
  const override = page.mobile?.overrides?.[b.id];
  const phone=(changes?:DecorationMobileOverride)=>{
    const d=structuredClone(doc);
    const mobile = d.pages.find(p=>p.pageKey===page.pageKey)!.mobile ??= {};
    const overrides = mobile.overrides ??= {};
    if(!changes)delete overrides[b.id];else overrides[b.id]={...override,...changes};update(d);
  };
  const addSlides=(slides:AssetRef[],set:(next:AssetRef[])=>void)=><>
    {slides.map((asset,i)=><div key={i}><Asset id={id} label={"第"+(i+1)+"张"} value={asset} slotCount={slides.length} change={a=>set(a ? slides.map((s,j)=>j===i?a:s) : slides.filter((_,j)=>i!==j))}/>
      <div className="dc-row"><button disabled={!i} onClick={()=>{const arr=slides.slice();arr.splice(i-1,0,...arr.splice(i,1));set(arr);}}>前移</button><button onClick={()=>set(slides.filter((_,j)=>i!==j))}>移除</button></div></div>)}
    <button onClick={()=>set([...slides,{builtin:"map"}])}>添加图片</button></>;
  const variant = variants[b.type];
  const glass = blockGlass(doc.theme,b);
  const common=<>
    {field("标题",b.title,v=>patch({title:v},"title"))}
    {check("显示边框",b.showBorder!==false,showBorder=>patch({showBorder}))}
    {check("显示标题",b.showTitle,v=>patch({showTitle:v}))}
    {check("启用组件",b.enabled!==false,v=>patch({enabled:v}))}
    {select("谁可以看到",b.access??"members",{members:"社区成员",admins:"仅管理员"},v=>patch({access:v}))}
    {select("材质",b.material??"inherit",{inherit:"继承",solid:"实体",transparent:"透明",glass:"玻璃"},v=>patch({material:v}))}
    {b.material==="glass" && <>
      {range("glassOpacity","玻璃底色不透明度",glass.opacity,glassOpacity=>patch({glassOpacity},"glassOpacity"),true)}
      {range("glassBlur","玻璃模糊半径",glass.blur,glassBlur=>patch({glassBlur},"glassBlur"),"px")}
      {(b.glassOpacity!==undefined || b.glassBlur!==undefined) && <button type="button" onClick={()=>{
        const next=structuredClone(doc);
        const block=next.pages.find(p=>p.pageKey===page.pageKey)!.blocks[b.id];
        delete block.glassOpacity;
        delete block.glassBlur;
        update(next);
      }}>恢复主题玻璃设置</button>}
    </>}
    {variant && select("展示方式",b.variant??"default",{default:"继承",...variant},v=>patch({variant:v==="default"?undefined:v}))}
    {check("没有数据时隐藏",b.hideWhenEmpty,v=>patch({hideWhenEmpty:v}))}
  </>;
  const specific=()=>{
    switch(b.type) {
      case "intro":return field("简介（留空使用社区简介）",b.props?.text,text=>props({text},"intro"),true);
      case "channel":case "drive":return <>
        {field("入口名称",b.props?.label,label=>props({label},"label"))}
        {b.type==="channel" && <Resource id={id} label="指定频道（留空打开频道列表）" kind="channels" value={b.props?.channelId} pick={x=>props({channelId:x?Number(x.id):undefined})}/>}
      </>;
      case "image-text":return <>
        {field("正文",b.props?.text,text=>props({text},"text"),true)}
        {select("图片位置",b.props?.direction??"left",{left:"左侧",right:"右侧",top:"上方"},direction=>props({direction}))}
        <Asset id={id} label="配图" imageOnly value={b.props?.asset} change={asset=>props({asset})}/>
      </>;
      case "cover":case "image":return <>
        {b.type==="cover" && <>{range("height","封面高度",b.props?.height??180,height=>props({height},"height"))}
          {check("显示简介",b.props?.description!==false,description=>props({description}))}{check("融入社区导航",b.props?.navigation,navigation=>props({navigation}))}</>}
        <Asset id={id} label="图片或视频" value={b.props?.asset} change={asset=>props({asset})}/></>;
      case "rich-text": {
        const runs = b.props?.runs ?? [];
        return <>{check("显示社区简介",b.props?.description,description=>props({description}))}
          {field("正文",b.props?.text,text=>props({text},"text"),true)}
          {runs.map((run,i)=><div key={i}>{"asset" in run ? <Asset id={id} label="插图" value={run.asset} slotCount={runs.length} change={asset=>props({runs:asset?runs.map((r,j)=>i===j?{asset}:r):runs.filter((_,j)=>i!==j)})}/> : <>
          {field("段落",run.text,text=>props({runs:runs.map((r,j)=>i===j?{...run,text}:r)},"run"+i),true)}
          {check("粗体",run.bold,bold=>props({runs:runs.map((r,j)=>i===j?{...run,bold}:r)}))}
          {check("斜体",run.italic,italic=>props({runs:runs.map((r,j)=>i===j?{...run,italic}:r)}))}</>}
          <button onClick={()=>props({runs:runs.filter((_,j)=>j!==i)})}>移除段落</button></div>)}
          <div className="dc-row"><button onClick={()=>props({runs:[...runs,{text:""}]})}>添加段落</button><button onClick={()=>props({runs:[...runs,{asset:{builtin:"map"}}]})}>插入图片</button></div></>;
      }
      case "button":return <>{field("按钮名称",b.props?.label,label=>props({label},"label"))}<Target id={id} doc={doc} value={b.props?.target} change={target=>props({target})}/></>;
      case "divider":return range("thickness","线宽",b.props?.thickness??1,thickness=>props({thickness},"thickness"));
      case "carousel":return <>{range("interval","轮播间隔（秒）",b.props?.interval??6,interval=>props({interval},"interval"))}{addSlides(b.props?.slides??[],slides=>props({slides}))}</>;
      case "stats": {
        const current=b.props?.fields??["members","posts","sections"];
        return (["members","posts","sections"] as const).map((key,i)=><div key={key}>{check(["成员数","帖子数","分区数"][i],current.includes(key),()=>props({fields:toggle(current,key)}))}</div>);
      }
      case "announcements":case "members":return range("limit","显示数量",b.props?.limit??3,limit=>props({limit},"limit"));
      case "post-list":case "gallery":case "videos":return <>
        <Resource id={id} label="绑定分区" kind="sections" value={b.props?.sectionId} pick={x=>props({sectionId:x?Number(x.id):undefined})}/>
        {field("关键词",b.props?.query,query=>props({query},"query"))}
        {select("排序",b.props?.sort??"newest",{newest:"最新发布",oldest:"最早发布",comments:"评论最多"},sort=>props({sort}))}
        {b.type!=="videos" && select("媒体筛选",b.props?.media??"all",{all:"全部",image:"仅有图",video:"仅视频",mixed:"图片或视频"},media=>props({media}))}
        {range("limit","每页数量",b.props?.limit??20,limit=>props({limit},"limit"))}{check("允许分页",b.props?.paginate!==false,paginate=>props({paginate}))}
        <Resource id={id} label="标签" kind="tags" multiple value={b.props?.tagIds} pick={x=>props({tagIds:toggle(b.props?.tagIds??[],Number(x?.id))})}/></>;
      case "post":return <Resource id={id} label="指定帖子" kind="posts" value={b.props?.postId} pick={x=>props({postId:x?Number(x.id):undefined})}/>;
      case "sections":return select("关联列表",b.props?.targetBlockId??"",{"":"打开分区讨论",...Object.fromEntries(Object.values(page.blocks).filter(x=>x.type==="post-list"||x.type==="gallery"||x.type==="videos").map(x=>[x.id,x.title||names[x.type]]))},v=>props({targetBlockId:v||undefined}));
      case "links":case "shortcuts":return <>{select("入口来源",b.props?.source??"navigation",{navigation:"社区导航",custom:"自定义链接"},source=>props({source}))}
        {b.props?.source==="custom" && <Links id={id} doc={doc} items={b.props.links??[]} change={links=>props({links})}/>}</>;
      case "leaderboard":return <><Resource id={id} label="选择榜单" kind="leaderboards" value={b.props?.leaderboardId} pick={x=>props({leaderboardId:x?Number(x.id):undefined})}/>
        {range("limit","展示人数",b.props?.limit??10,limit=>props({limit},"limit"))}
        {check("显示头像",b.props?.avatar!==false,avatar=>props({avatar}))}{check("显示数值",b.props?.value!==false,value=>props({value}))}{check("突出前三名",b.props?.podium,podium=>props({podium}))}</>;
      case "fields":return <>{select("展示对象",b.props?.subject??"self",{self:"当前读者",member:"指定成员"},subject=>props({subject}))}
        {b.props?.subject==="member" && <Resource id={id} label="选择成员" kind="members" value={b.props?.userId} pick={x=>props({userId:x?Number(x.id):undefined})}/>}
        <Resource id={id} label="展示字段" kind="fields" multiple value={b.props?.fieldIds} pick={x=>props({fieldIds:toggle(b.props?.fieldIds??[],Number(x?.id))})}/></>;
    }
  };
  return <div className="dc-fields"><h3>{names[b.type]}</h3>
    {mobile && <Section title="手机设置" open>
      {check("手机隐藏",override?.hidden,hidden=>phone({hidden}))}
      {variant && select("手机展示",override?.variant??"default",{default:"继承",...variant},v=>phone({variant:v==="default"?undefined:v}))}
      {(b.type==="cover"||b.type==="image"||b.type==="image-text") && <Asset id={id} label="替换手机素材" value={override?.asset} change={asset=>phone({asset})}/>}
      {b.type==="carousel" && addSlides(override?.slides??b.props?.slides??[],slides=>phone({slides}))}
      <button onClick={()=>phone()}>恢复手机继承</button>
    </Section>}
    {specific()}{common}
    <button onClick={()=>{
      const next=createBlock(b.type,b.id);
      if(b.origin)next.origin=b.origin;
      if(b.access)next.access=b.access;
      if(b.enabled===false)next.enabled=false;
      const d=structuredClone(doc);
      d.pages.find(p=>p.pageKey===page.pageKey)!.blocks[b.id]=next;
      update(d);
    }}>恢复组件默认设置</button>
  </div>;
}
