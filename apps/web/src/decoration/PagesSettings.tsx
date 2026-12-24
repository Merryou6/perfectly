import { useState } from "react";
import type { DecorationPage, DecorationTemplate } from "@perfectly/contracts";
import { decorationChanges } from "@perfectly/contracts/decoration-policy";
import { Asset, Links, Section, check, field, type EditProps } from "./Controls";
import { applyLook, copyPage, pageTargets, template, templateNames, uid } from "./model";
import { Picture } from "./Surface";

export function PagesSettings({page,choose,id,doc,update}:EditProps&{page:DecorationPage;choose:(key:string)=>void}) {
  const [name,setName]=useState("");
  const [slug,setSlug]=useState("");
  const [error,fail]=useState("");
  const index=doc.pages.indexOf(page);
  const home=page.pageKey===doc.homePageKey;
  const patch=(v:Partial<DecorationPage>)=>update({...doc,pages:doc.pages.map(p=>p===page?{...p,...v}:p)},"name");
  function create(copy:boolean){
    const pageKey=slug.trim()||uid();
    if(!/^[a-z0-9][a-z0-9-]{0,31}$/.test(pageKey)||["announcements","discussion",...doc.pages.map(p=>p.pageKey)].includes(pageKey)){fail("页面键已占用或格式有误");return;}
    const next:DecorationPage=copy?copyPage(page,pageKey):{pageKey,name:name.trim()||"新页面",blocks:{},order:[]};
    update({...doc,pages:[...doc.pages,next]});choose(pageKey);setSlug("");setName("");fail("");
  }
  function remove(){
    const ref=doc.pages.filter(p=>p!==page&&pageTargets(p).some(t=>t.type==="page"&&t.pageKey===page.pageKey));
    const links=doc.navigation.filter(n=>n.target.type==="page"&&n.target.pageKey===page.pageKey);
    const message=[...ref.map(p=>p.name),...links.map(n=>n.title)].join("、");
    if(!confirm("删除「"+page.name+"」？"+(message?"引用它的入口有"+message+"。同步删除导航项，其他链接改为返回首页。":"")))return;
    const d=structuredClone({...doc,pages:doc.pages.filter(p=>p!==page),navigation:doc.navigation.filter(n=>!links.includes(n))});
    for(const p of d.pages)for(const t of pageTargets(p))if(t.type==="page"&&t.pageKey===page.pageKey)t.pageKey=d.homePageKey;
    update(d);choose(d.homePageKey);
  }
  return <div className="dc-fields">
    {doc.pages.map(p=><button key={p.pageKey} aria-pressed={p===page} onClick={()=>choose(p.pageKey)}>{p.name}{p.pageKey===doc.homePageKey?" · 首页":""}</button>)}
    {field("页面名称",page.name,name=>patch({name}))}<small>页面键　{page.pageKey}</small>
    {!home && check("仅管理员可见",page.access==="admins",v=>patch({access:v?"admins":"members"}))}
    <div className="dc-row">{[-1,1].map(n=><button key={n} disabled={!doc.pages[index+n]} onClick={()=>{const pages=doc.pages.slice();pages.splice(index+n,0,...pages.splice(index,1));update({...doc,pages});}}>{n===-1?"上移":"下移"}</button>)}
      <button disabled={home || page.access==="admins"} onClick={()=>update({...doc,homePageKey:page.pageKey})}>设为首页</button><button disabled={home} onClick={remove}>删除页面</button></div>
    <button onClick={()=>update({...doc,navigation:[...doc.navigation,{id:uid(),title:page.name,target:{type:"page",pageKey:page.pageKey}}]})}>添加到社区导航</button>
    <Asset id={id} label="页面背景" value={page.background} change={background=>patch({background})}/>
    <Section title="新建与复制页面" open>{field("新页面名称",name,setName)}{field("页面键（留空自动生成）",slug,setSlug)}
      <div className="dc-row"><button onClick={()=>create(false)}>新建页面</button><button onClick={()=>create(true)}>复制页面</button></div>{error && <div role="alert">{error}</div>}
    </Section>
    <Section title="社区导航"><Links id={id} doc={doc} items={doc.navigation} change={navigation=>update({...doc,navigation})}/></Section>
  </div>;
}
export function Templates({doc,update,choose}:EditProps&{choose:(key:string)=>void}) {
  const apply=(key:DecorationTemplate)=>{
    const next=template(key); const differences=decorationChanges(doc,next);
    if (!confirm("整套应用「"+templateNames[key]+"」？\n"+differences.join("、")+"\n会替换已编辑的页面、手动配色和资源引用。可撤销。"))return;
    update(next);choose(next.homePageKey);
  };
  return <div className="dc-fields">{(Object.keys(templateNames) as DecorationTemplate[]).map(key=>{
    const {theme}=template(key);
    return <section key={key} className="dc-template">
      <div style={{background:theme.panel,color:theme.text}}><Picture asset={{builtin:key==="city"?"map":key==="reading"?"paper":key}} mobile={false}/><strong>{templateNames[key]}</strong></div>
      <div className="dc-row"><button onClick={()=>update(applyLook(doc,key))}>仅外观</button><button onClick={()=>apply(key)}>整套应用</button></div>
    </section>;
  })}<button onClick={()=>apply("classic")}>恢复默认</button></div>;
}
