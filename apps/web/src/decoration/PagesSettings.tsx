import { useState } from "react";
import type { DecorationPage, DecorationTemplate } from "@perfectly/contracts";
import { decorationChanges } from "@perfectly/contracts/decoration-policy";
import { Asset, Color, Links, Section, check, field, type EditProps } from "./Controls";
import { applyComposition, applyLook, copyPage, pageTargets, template, templateNames, uid } from "./model";
import { themeColors, tokenNames } from "./theme";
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
    const ref=doc.pages.filter(p=>p!==page).flatMap(p=>Object.values(p.blocks).flatMap(b=>{
      const targets=b.type==="button"?[{title:b.props?.label,target:b.props?.target}]:
        b.type==="shortcuts"||b.type==="links" ? b.props?.links??[] : [];
      return targets.filter(item=>item.target?.type==="page" && item.target.pageKey===page.pageKey)
        .map(item=>p.name+" / "+(b.title||b.id)+" / "+(item.title||"按钮"));
    }));
    const links=doc.navigation.filter(n=>n.target.type==="page"&&n.target.pageKey===page.pageKey);
    const message=[...ref,...links.map(n=>"社区导航 / "+n.title)].join("、");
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
    <Asset key={page.pageKey} id={id} label="页面背景" value={page.background} change={background=>patch({background})}/>
    <Section title="页面配色">
      {(["background","panel","text","primary"] as const).map((key,i)=><Color key={key} label={["页面底色","面板底色","文字基调","主色"][i]}
        value={page.colors?.[key]??doc.theme[key]} change={color=>patch({colors:{...page.colors,[key]:color}})}
        reset={page.colors?.[key]?()=>{const colors={...page.colors}; delete colors[key];patch({colors:Object.keys(colors).length?colors:undefined});}:undefined}/>)}
      {page.colors && (["light","dark"] as const).map(mode=>{
        const result=themeColors({...doc.theme,...page.colors},mode==="dark");
        if(result.dark!==(mode==="dark"))return null;
        return result.problems.map(p=><button key={mode+p.token} onClick={()=>{
          const overrides={...doc.theme[mode]};delete overrides[p.token];
          update({...doc,theme:{...doc.theme,[mode]:overrides}});
        }}>{mode==="light"?"浅色":"深色"} · {tokenNames[p.token]}对比度{p.ratio.toFixed(2)}，恢复全社区自动配色（仅此项）</button>);
      })}
    </Section>
    <Section title="新建与复制页面" open>{field("新页面名称",name,setName)}{field("页面键（留空自动生成）",slug,setSlug)}
      <div className="dc-row"><button onClick={()=>create(false)}>新建页面</button><button onClick={()=>create(true)}>复制页面</button></div>{error && <div role="alert">{error}</div>}
    </Section>
    <Section title="社区导航"><Links id={id} doc={doc} items={doc.navigation} change={navigation=>update({...doc,navigation})}/></Section>
  </div>;
}
export function Templates({doc,update,choose,pageKey}:EditProps&{pageKey:string;choose:(key:string)=>void}) {
  const apply=(key:DecorationTemplate)=>{
    const next=template(key);
    if(doc.theme.navigationTintPercent===undefined) delete next.theme.navigationTintPercent;
    else next.theme.navigationTintPercent=doc.theme.navigationTintPercent;
    const differences=decorationChanges(doc,next);
    for(const mode of ["light","dark"] as const) {
      const overrides=Object.keys(doc.theme[mode]);
      if(overrides.length)differences.push((mode==="light"?"浅色":"深色")+"手动配色 · "+overrides.join("、"));
    }
    for(const page of doc.pages) {
      const bindings=Object.values(page.blocks).filter(b=>b.props && Object.keys(b.props).length);
      if(bindings.length) differences.push(page.name+" · 原有配置与引用「"+bindings.map(b=>b.title||b.id).join("、")+"」");
    }
    if (!confirm("整套应用「"+templateNames[key]+"」？\n"+differences.join("、")+"\n会替换已编辑的页面、手动配色和资源引用。可撤销。"))return;
    update(next);choose(next.homePageKey);
  };
  return <div className="dc-fields"><small className="dc-glass-hint">模板是一键预设（打包了主题配色、背景壁纸与页面组件编排）；套用后可在「主题」和「背景装饰」中单独微调。</small>{(Object.keys(templateNames) as DecorationTemplate[]).map(key=>{
    const {theme}=template(key);
    return <section key={key} className="dc-template">
      <div style={{background:theme.panel,color:theme.text}}><Picture asset={{builtin:key==="city"?"map":key==="reading"?"paper":key}} mobile={false}/><strong>{templateNames[key]}</strong></div>
      <div className="dc-row"><button onClick={()=>update(applyLook(doc,key))}>仅外观</button>
        <button onClick={()=>update(applyComposition(doc,pageKey,key))}>仅内容编排</button>
        <button onClick={()=>apply(key)}>整套应用</button></div>
    </section>;
  })}<button onClick={()=>apply("classic")}>恢复默认</button></div>;
}
