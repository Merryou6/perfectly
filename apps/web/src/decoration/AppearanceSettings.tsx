import { useRef, useState } from "react";
import type { DecorationBackground, DecorationPostRules, DecorationTheme, DecorationToken } from "@perfectly/contracts";
import { WALLPAPER_CHOICES, isBuiltinWallpaper, type BuiltinWallpaper } from "@/store/wallpaper";
import { Asset, Section, Color, check, range, select, Resource, type EditProps } from "./Controls";
import { details, lists, template, names } from "./model";
import { useAsset } from "./Surface";
import { themeColors, tokenNames } from "./theme";
import { sampleImage, samplePalettes } from "./palette";

const baseColors = {primary:"主色",secondary:"辅色",background:"页面底色",panel:"面板底色",text:"文字基调"};
const themeRanges = { intensity:"色彩浓度",tint:"背景染色",fontSize:"字号",weight:"字重",lineHeight:"行高",width:"内容宽度",gap:"组件间距",radius:"圆角",border:"边框",shadow:"阴影",opacity:"不透明度",glass:"玻璃强度" };
const bgRanges = { angle:"渐变方向",maskOpacity:"遮罩透明度",presence:"图像存在感",blur:"模糊",brightness:"亮度",saturation:"饱和度",speed:"动效速度",density:"动效密度",strength:"动效强度" };
const slots = {left:"左侧立绘",right:"右侧立绘",texture:"纹理",corner:"边角图片",floating:"悬浮图片",cover:"封面装饰"};
const shapes = {round:"圆角",square:"方形",pill:"胶囊"};
const densities = {compact:"紧凑",normal:"标准",relaxed:"宽松"};
function keys<T extends object>(obj:T){return Object.keys(obj) as Array<keyof T>;}
export function ThemeSettings({id,doc,update}:EditProps) {
  const gesture=useRef(0);
  const t=doc.theme;
  const change=(values:Partial<DecorationTheme>,group?:string)=>update({...doc,theme:{...t,...values}},group);
  const [mode,setMode]=useState<"light"|"dark">(t.mode==="DARK"?"dark":"light");
  const {tokens,problems}=themeColors({...t,mode:"SYSTEM"},mode==="dark");
  const [proposals,set]=useState<ReturnType<typeof samplePalettes>>([]);
  const [sample,choose]=useState(doc.background.media?.fileId && doc.background.media.kind==="VIDEO" ? undefined : doc.background.media);
  const request=useRef(0);
  const url=useAsset(sample,true);
  const [notice,setNotice]=useState("");
  const propose=async()=>{
    const sequence=++request.current;
    try {
      if(!url)throw new Error();
      const proposals=await sampleImage(url);
      if(sequence===request.current){ set(proposals);setNotice(""); }
    }
    catch {if(sequence!==request.current)return;set(samplePalettes(new Uint8ClampedArray()));setNotice("无法读取图片颜色，可从默认配色继续修改");}
  };
  const override=(token:DecorationToken,v?:string)=>{
    const values={...t[mode]};
    if (v === undefined) delete values[token];
    else values[token]=v;
    change({[mode]:values},v===undefined ? undefined : token);
  };
  return <div className="dc-fields">
    <small className="dc-glass-hint">控制全社区的明暗模式、配色、字号间距、圆角与玻璃强度；社区管理页与首页同步遵循这里的明暗主题。</small>
    <Section title="基础配色" open>
      {select("明暗策略",t.mode,{SYSTEM:"跟随系统",LIGHT:"浅色",DARK:"深色"},mode=>change({mode}))}
      {keys(baseColors).map(k=><Color key={k} label={baseColors[k]} value={t[k]} change={v=>change({[k]:v},k)}/>)}
    </Section>
    <Section title="图片取色"><Asset id={id} imageOnly label="取样图片" value={sample} change={value=>{request.current++;choose(value);set([]);setNotice("");}}/><button onClick={propose} disabled={!!sample&&!url}>提取配色</button>{notice}
      {proposals.map((p,i)=>{
        const colors=themeColors({...t,...p},mode==="dark");
        const home=doc.pages.find(item=>item.pageKey===doc.homePageKey)!;
        return <button key={i} className="dc-swatch" style={{background:colors.background,color:colors.tokens.text}} onClick={()=>change(p)}>
          <b style={{color:colors.accent}}>{home.name} · 配色{i+1}</b>
          {home.order.filter(id=>home.blocks[id].enabled!==false).slice(0,3).map(id=>{
            const block=home.blocks[id];
            return <span key={id} style={{background:colors.tokens.surface,borderColor:colors.tokens.divider}}>
              <strong style={{color:colors.tokens.heading}}>{block.title||names[block.type]}</strong>
              <i style={{background:colors.tokens.muted}}/><i style={{background:colors.accent}}/>
            </span>;
          })}
        </button>;
      })}
    </Section>
    <Section title="阅读与材质">
      {select("字体",t.font,{system:"系统字体",sans:"无衬线",serif:"宋体"},font=>change({font}))}
      {select("内容密度",t.density,densities,density=>change({density}))}
      {select("按钮",t.button,shapes,button=>change({button}))}{select("标签",t.tag,shapes,tag=>change({tag}))}
      {keys(themeRanges).map(k=><div key={k}>
        {range(k,themeRanges[k],t[k],v=>k==="glass" && v===0 && t.opacity===100 ? change({glass:0,opacity:99},k) : change({[k]:v},k))}
        {k==="glass" && <small className="dc-glass-hint">大于 0 时启用液态玻璃与独立帖子玻璃卡片，可搭配背景壁纸、渐变或自定义图片使用；设为 0 恢复实体面板。</small>}
        {k==="tint" && <div className="dc-navigation-tint">
          {range("navigationTintPercent","导航染色比例",t.navigationTintPercent??42,
            navigationTintPercent=>change({navigationTintPercent},"navigationTint-"+gesture.current),true,()=>gesture.current++)}
          <button type="button" onClick={()=>change({navigationTintPercent:42})} disabled={(t.navigationTintPercent??42)===42}>恢复默认</button>
          <small>仅调整侧栏当前社区的图标底色。0%为平台底色，100%为当前主题主色。</small>
        </div>}
      </div>)}
    </Section>
    <Section title="高级配色">
      {select<"light"|"dark">("覆盖模式",mode,{light:"浅色",dark:"深色"},setMode)}
      {keys(tokenNames).map(k=><Color key={k} label={tokenNames[k]+(t[mode][k]?" · 手动":" · 自动")} value={t[mode][k]??tokens[k]} change={v=>override(k,v)} reset={t[mode][k]?()=>override(k):undefined}/>)}
      <button onClick={()=>change({[mode]:{}})}>恢复整组自动配色</button>
    </Section>
    {problems.map(p=><button key={p.token} onClick={()=>override(p.token,p.to)}>{tokenNames[p.token]}对比度{p.ratio.toFixed(2)}，将{p.from}改为{p.to}</button>)}
    <button onClick={()=>update({...doc,theme:template(doc.template).theme})}>恢复模板主题</button>
  </div>;
}
const wallpaperKeys: BuiltinWallpaper[] = ["lake", "tide", "dune", "ribbon"];

export function BackgroundSettings({id,doc,update}:EditProps) {
  const bg=doc.background;
  const change=(values:Partial<DecorationBackground>,group?:string)=>update({...doc,background:{...bg,...values}},group);
  const activeBuiltin = isBuiltinWallpaper(bg.media?.builtin) ? bg.media.builtin : null;
  const legacyDefaultGlass = doc.theme.glass === 0 && doc.theme.opacity === 100;
  const glassEnabled = doc.theme.glass > 0 || legacyDefaultGlass;
  const applyWallpaper = (choice: BuiltinWallpaper | "plain") => {
    if (choice === "plain") {
      update({
        ...doc,
        background: { ...bg, media: null },
      });
      return;
    }
    const enableGlass = doc.theme.glass === 0;
    const nextTheme = enableGlass
      ? {
          ...doc.theme,
          glass: 24,
          opacity: doc.theme.opacity >= 99 ? (doc.theme.mode === "DARK" ? 56 : 34) : doc.theme.opacity,
          radius: Math.max(doc.theme.radius, 22),
          gap: Math.max(doc.theme.gap, 16),
        }
      : doc.theme;
    update({
      ...doc,
      theme: nextTheme,
      background: {
        ...bg,
        fill: "solid",
        scroll: "fixed",
        media: { builtin: choice, fit: "cover" },
      },
    });
  };
  const toggleLiquidGlass = (enabled: boolean) => {
    if (enabled) {
      const dark = doc.theme.mode === "DARK";
      const hasBackdrop = Boolean(bg.media || bg.fill !== "solid" || Object.values(bg.layers).some(Boolean));
      const nextBackground: DecorationBackground = hasBackdrop
        ? { ...bg, scroll: "fixed" }
        : dark
          ? { ...bg, fill: "linear", angle: 135, colors: [doc.theme.background, doc.theme.primary, doc.theme.background], scroll: "fixed" }
          : { ...bg, scroll: "fixed", media: { builtin: "lake", fit: "cover" } };
      update({
        ...doc,
        theme: {
          ...doc.theme,
          glass: doc.theme.glass > 0 ? doc.theme.glass : 24,
          opacity: doc.theme.opacity >= 99 ? (dark ? 58 : 34) : doc.theme.opacity,
          radius: Math.max(doc.theme.radius, 22),
          gap: Math.max(doc.theme.gap, 16),
        },
        background: nextBackground,
      });
    } else {
      update({
        ...doc,
        theme: { ...doc.theme, glass: 0, opacity: 99 },
      });
    }
  };
  return <div className="dc-fields">
    <small className="dc-glass-hint">控制玻璃卡片背后的整页背景（壁纸、渐变、自定义图/视频、遮罩与动效），首页与社区管理页同步展示。</small>
    <Section title="液态玻璃与壁纸预设" open>
      {check("启用液态玻璃与独立帖子卡片", glassEnabled, toggleLiquidGlass)}
      <div className="dc-wallpaper-grid" role="group" aria-label="内置壁纸预设">
        {wallpaperKeys.map(key => (
          <button
            key={key}
            type="button"
            className="dc-wallpaper-card"
            data-swatch={key}
            aria-pressed={activeBuiltin === key}
            onClick={() => applyWallpaper(key)}
          >
            <span className="dc-wallpaper-card__preview" />
            <span>{WALLPAPER_CHOICES[key]}</span>
          </button>
        ))}
        <button
          key="plain"
          type="button"
          className="dc-wallpaper-card"
          data-swatch="plain"
          aria-pressed={!bg.media}
          onClick={() => applyWallpaper("plain")}
        >
          <span className="dc-wallpaper-card__preview" />
          <span>无壁纸</span>
        </button>
      </div>
      <small>选择内置壁纸会自动设为固定背景并开启液态玻璃；也可在下方上传自定义图片或视频配合玻璃强度使用。</small>
    </Section>
    {select("底色",bg.fill,{solid:"纯色",linear:"线性渐变",radial:"径向渐变"},fill=>change({fill,colors:bg.colors.length<2&&fill!=="solid"?[doc.theme.background,doc.theme.secondary]:bg.colors}))}
    {bg.fill==="solid" ? <Color label="页面底色" value={doc.theme.background} change={background=>update({...doc,theme:{...doc.theme,background}},"background")}/> : <>
      {bg.colors.map((value,i)=><Color key={i} label={"颜色"+(i+1)} value={value} change={v=>change({colors:bg.colors.map((c,j)=>i===j?v:c)},"color"+i)} reset={bg.colors.length>2?()=>change({colors:bg.colors.filter((_,j)=>i!==j)}):undefined}/>)}
      <button disabled={bg.colors.length>=8} onClick={()=>change({colors:[...bg.colors,doc.theme.primary]})}>添加渐变色</button></>}
    <Asset id={id} label="背景图片或视频" value={bg.media} change={media=>change(media && doc.theme.glass > 0 && bg.scroll === "scroll" ? {media, scroll:"fixed"} : {media})}/><Asset id={id} imageOnly label="视频海报" value={bg.poster} change={poster=>change({poster})}/>
    {select("背景渐隐",bg.fade??"none",{none:"无",top:"顶部",bottom:"底部",sides:"两侧",radial:"径向"},fade=>change({fade}))}
    {select("滚动方式",bg.scroll,{fixed:"固定",scroll:"随页滚动",parallax:"视差"},scroll=>change({scroll}))}
    <Section title="装饰图层">{keys(slots).map(k=><Asset key={k} id={id} label={slots[k]} value={bg.layers[k]} change={asset=>change({layers:{...bg.layers,[k]:asset}})}/>)}</Section>
    {select("背景动效",bg.effect,{none:"无",snow:"飘雪",sakura:"樱花",particles:"粒子",gradient:"动态渐变"},effect=>change({effect}))}
    <Color label="遮罩颜色" value={bg.mask} change={mask=>change({mask},"mask")}/>
    {keys(bgRanges).map(k=>range(k,bgRanges[k],bg[k],v=>change({[k]:v},k)))}
    <button onClick={()=>update({...doc,background:template(doc.template).background})}>恢复模板背景</button>
  </div>;
}
export function PostSettings({id,doc,update}:EditProps) {
  const [section,set]=useState(0);
  const r={...doc.postDefaults,...doc.sectionOverrides[section]};
  const patch=(values:Partial<DecorationPostRules>,group?:string)=>update(section?
    {...doc,sectionOverrides:{...doc.sectionOverrides,[section]:{...doc.sectionOverrides[section],...values}}}:
    {...doc,postDefaults:{...r,...values}},group);
  return <div className="dc-fields"><Resource id={id} label="指定分区" kind="sections" value={section} pick={x=>set(Number(x?.id??0))}/>
    <b>{section?"分区单独设置":"社区默认设置"}</b>
    {select("帖子列表",r.list,lists,list=>patch({list}))}{select("详情模板",r.detail,details,detail=>patch({detail}))}
    {select("密度",r.density??doc.theme.density,densities,density=>patch({density}))}
    {range("width","正文宽度",r.width??820,width=>patch({width},"width"))}{range("mediaHeight","媒体高度",r.mediaHeight??520,mediaHeight=>patch({mediaHeight},"mediaHeight"))}
    {check("显示作者信息",r.showAuthor!==false,showAuthor=>patch({showAuthor}))}
    {!!section && <button onClick={()=>{const d=structuredClone(doc);delete d.sectionOverrides[section];update(d);}}>恢复社区默认</button>}
  </div>;
}
