import { useEffect, useState, type ReactNode } from "react";
import type { DecorationResourceKind, DecorationResource, DecorationTarget, DecorationDocument, DecorationNav, AssetRef } from "@perfectly/contracts";
import { decorationRanges } from "@perfectly/contracts/decoration-policy";
import { decorationApi } from "@/services/decoration";
import { AssetUpload, type UploadedAsset } from "./AssetUpload";
import { uid } from "./model";

export interface EditProps { id:number; doc:DecorationDocument; update:(next:DecorationDocument,group?:string)=>void }
export function Section({title,children,open}:{title:string;children:ReactNode;open?:boolean}) {
  return <details open={open}><summary>{title}</summary><div className="dc-fields">{children}</div></details>;
}
export function field(label:string,value:string|undefined,change:(v:string)=>void,large=false) {
  return <label className="dc-field"><span>{label}</span>{large ? <textarea value={value??""} onChange={e=>change(e.target.value)}/> : <input value={value??""} onChange={e=>change(e.target.value)}/>}</label>;
}
export function check(label:string,value:boolean|undefined,change:(v:boolean)=>void) {
  return <label className="dc-check"><input type="checkbox" checked={!!value} onChange={e=>change(e.target.checked)}/>{label}</label>;
}
export function select<T extends string>(label:string,value:string|undefined,items:Partial<Record<T,string>>,change:(v:T)=>void) {
  return <label className="dc-field"><span>{label}</span><select value={value??""} onChange={e=>change(e.target.value as T)}>
    {Object.entries(items as Record<string,string>).map(([k,name])=><option value={k} key={k}>{name}</option>)}
  </select></label>;
}
export function range(key:string,label:string,value:number,change:(v:number)=>void, unit:boolean|"px"=false, begin?:()=>void) {
  const [min,max] = decorationRanges[key];
  const suffix = unit===true ? "%" : unit || "";
  const displayValue = value+suffix;
  return <label key={key} className="dc-range"><span>{label}</span><output>{displayValue}</output><input aria-label={label} aria-valuetext={suffix?displayValue:undefined} onPointerDown={begin} onKeyDown={e=>{if(!e.repeat)begin?.();}} type="range" min={min} max={max} step={["speed","lineHeight"].includes(key)?0.1:key==="weight"?100:1} value={value} onChange={e=>change(Number(e.target.value))}/></label>;
}
export function Color({label,value,change,reset}:{label:string;value:string;change:(v:string)=>void;reset?:()=>void}) {
  const [text,set] = useState(value);
  useEffect(()=>set(value),[value]);
  const valid = /^#[a-f0-9]{6}$/i.test(text);
  return <div className="dc-color"><label>{label}<input type="color" value={value} onChange={e=>change(e.target.value)}/></label>
    <input aria-label={label+"十六进制"} aria-invalid={!valid} value={text} onChange={e=>{const v=e.target.value;set(v);if(/^#[a-f0-9]{6}$/i.test(v))change(v);}}/>
    {reset && <button onClick={reset}>还原</button>}{!valid && <small role="alert">请输入六位色值</small>}</div>;
}
export function Resource({id,label,kind,value,pick,multiple,imageOnly}:{id:number;label:string;kind:DecorationResourceKind;imageOnly?:boolean;value?:number|string|number[];pick:(item?:DecorationResource)=>void;multiple?:boolean}) {
  const [items,set] = useState<DecorationResource[]>([]);
  const [query,search] = useState(""); const [page,go] = useState(1); const [more,next]=useState(false);const [error,fail]=useState("");
  useEffect(()=>{
    const abort=new AbortController();
    const t=setTimeout(()=>void decorationApi(id).resources(kind,query,page,abort.signal).then(r=>{
      if(abort.signal.aborted)return;
      const choices=imageOnly?r.items.filter(item=>item.kind==="IMAGE"):r.items;
      set(old=>page>1?[...old,...choices]:choices);next(r.total>r.page*r.pageSize);fail("");
    },e=>{if(!abort.signal.aborted) fail(e.message);}),query?200:0);
    return ()=>{clearTimeout(t);abort.abort();};
  },[id,kind,query,page,imageOnly]);
  return <div className="dc-fields">
    {(["posts","assets","members"].includes(kind)||page>1||more||query) && field("搜索"+label,query,q=>{search(q);go(1);})}
    {multiple ? <fieldset><legend>{label}</legend>{items.map(item=><div key={item.id}>{check(item.name,Array.isArray(value)&&value.includes(Number(item.id)),()=>pick(item))}</div>)}{!items.length && "暂无可选项"}</fieldset> :
      select(label,String(value??""),{"":"请选择",...Object.fromEntries(items.map(item=>[item.id,item.name]))},key=>pick(items.find(item=>String(item.id)===key)))}
    {more && <button onClick={()=>go(p=>p+1)}>加载更多</button>}{error && <small role="alert">{error}</small>}
  </div>;
}
const builtins = {
  lake: "晓湖壁纸",
  tide: "潮汐壁纸",
  dune: "沙丘壁纸",
  ribbon: "流光壁纸",
  map: "路线地图",
  film: "胶片风景",
  sakura: "樱花枝",
  tactical: "斜纹",
  paper: "纸张",
  classic: "浅色波纹",
};
export function Asset({id,label,value,change,imageOnly,slotCount}:{id:number;label:string;imageOnly?:boolean;value?:AssetRef|null;change:(asset?:AssetRef)=>void;slotCount?:number}) {
  const [custom,setCustom] = useState(false);
  const [customMobile,setCustomMobile] = useState(false);
  const [recent,setRecent] = useState<UploadedAsset>();
  const [recentMobile,setRecentMobile] = useState<UploadedAsset>();
  useEffect(()=>setCustom(false),[id,value?.fileId,value?.builtin]);
  useEffect(()=>setCustomMobile(false),[id,value?.mobile?.fileId,value?.mobile?.builtin,value?.mobile===null]);
  const source = custom || value?.fileId ? "custom" : value?.builtin??"";
  const mobileSource = customMobile || value?.mobile?.fileId ? "custom" : value?.mobile===null ? "hide" : value?.mobile?.builtin??"";
  const acceptUpload = (asset:UploadedAsset) => {
    setRecent(asset);
    const {builtin: _builtin,...settings} = value ?? {};
    change({...settings,fileId:asset.fileId,kind:asset.kind});
  };
  return <Section title={label}>
    {select("素材来源",source,{"":"无",...builtins,custom:"自定义"},key=>{
      setCustom(key==="custom"); if(key!=="custom") change(key ? {builtin:key} : undefined);
    })}
    {source==="custom" && <AssetUpload key={[id,slotCount,value?.fileId??value?.builtin].join(":")} id={id} imageOnly={imageOnly}
      fileId={value?.fileId} fileName={recent?.fileId===value?.fileId ? recent?.name : undefined} apply={acceptUpload}/>}
    {value && <>{field("替代文字",value.alt,v=>change({...value,alt:v}))}
      {select("裁剪",value.fit??"cover",{cover:"铺满",contain:"完整",tile:"平铺",original:"原始",scale:"比例缩放"},fit=>change({...value,fit}))}
      {(["x","y","offsetX","offsetY","scale"] as const).map((key,i)=>range(key,["水平位置","垂直位置","横向偏移","纵向偏移","缩放比例"][i],value[key]??[50,50,0,0,100][i],v=>change({...value,[key]:v})))}
      {select("手机显示",mobileSource,{"":"继承",hide:"隐藏",...builtins,custom:"自定义"},key=>{
        setCustomMobile(key==="custom");if(key!=="custom")change({...value,mobile:key==="hide"?null:key?{builtin:key}:undefined});
      })}
      {mobileSource==="custom" && <AssetUpload key={[id,slotCount,value.mobile?.fileId??value.mobile?.builtin,value.mobile===null].join(":")}
        id={id} imageOnly={imageOnly} mobile fileId={value.mobile?.fileId} fileName={recentMobile?.fileId===value.mobile?.fileId ? recentMobile?.name : undefined} apply={asset=>{
          setRecentMobile(asset);
          change({...value,mobile:{fileId:asset.fileId,kind:asset.kind}});
        }}/>}
    </>}
  </Section>;
}
export const targetNames = {page:"装修页面",discussion:"全部讨论",section:"分区",post:"指定帖子",channel:"指定频道",channels:"社区频道",leaderboard:"指定榜单",leaderboards:"排行榜",drive:"社区云盘",publish:"发帖",refresh:"刷新",external:"站外链接"};
export function Target({id,doc,value,change}:{id:number;doc:DecorationDocument;value?:DecorationTarget;change:(target:DecorationTarget)=>void}) {
  const options = targetNames;
  const kinds = {section:"sections",post:"posts",channel:"channels",leaderboard:"leaderboards"} as const;
  return <>{select("目标",value?.type??"discussion",options,type=>{
    if(type==="page")change({type,pageKey:doc.homePageKey});else if(type==="external")change({type,url:"https://"});
    else if(type==="section"||type==="post"||type==="channel"||type==="leaderboard")change({type,id:0});else change({type});
  })}
    {value?.type==="page" && select("页面",value.pageKey,Object.fromEntries(doc.pages.map(p=>[p.pageKey,p.name])),pageKey=>change({type:"page",pageKey}))}
    {value?.type==="external" && field("站外地址",value.url,url=>change({type:"external",url}))}
    {value && "id" in value && <Resource id={id} label={options[value.type]} kind={kinds[value.type]} value={value.id} pick={item=>change({...value,id:Number(item?.id??0)})}/>}
  </>;
}
export function Links({id,doc,items,change}:{id:number;doc:DecorationDocument;items:DecorationNav[];change:(items:DecorationNav[])=>void}) {
  return <>{items.map((item,i)=>{
    const patch=(value:Partial<DecorationNav>)=>change(items.map(x=>x===item?{...x,...value}:x));
    return <Section title={item.title||"新入口"} key={item.id}>
      {field("名称",item.title,title=>patch({title}))}
      <Target id={id} doc={doc} value={item.target} change={target=>patch({target})}/>
      {select("图标",item.icon??"",{"":"自动",channels:"对话",drive:"云盘",leaderboards:"奖杯",external:"外链",refresh:"刷新"},icon=>patch({icon:icon||undefined}))}
      {check("隐藏入口",item.hidden,hidden=>patch({hidden}))}
      {check("仅管理员",item.access==="admins",v=>patch({access:v?"admins":"members"}))}
      <div className="dc-row">{[-1,1].map(n=><button disabled={!items[i+n]} key={n} onClick={()=>{const a=items.slice();a.splice(i+n,0,...a.splice(i,1));change(a);}}>{n===1?"下移":"上移"}</button>)}
        <button onClick={()=>change(items.filter(x=>x!==item))}>删除入口</button></div>
    </Section>;
  })}<button onClick={()=>change([...items,{id:uid(),title:"新入口",target:{type:"discussion"}}])}>添加入口</button></>;
}
