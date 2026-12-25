import type { DecorationDocument as Document, DecorationPage as Page, DecorationBlock as Block, DecorationBlockType, DecorationTemplate, DecorationVariant, DecorationTarget } from "@perfectly/contracts";
import { classicDecoration } from "@perfectly/contracts/decoration-policy";

export const names: Record<DecorationBlockType, string> = {
  "rich-text": "富文本", image: "图片", button: "按钮", divider: "分隔线", carousel: "轮播图",
  "image-text": "图文", intro: "社区简介", videos: "视频展示", links: "链接导航", channel: "频道入口", drive: "云盘入口",
  cover: "社区封面", announcements: "公告", stats: "社区统计", members: "成员列表",
  "post-list": "帖子列表", post: "指定帖子", gallery: "媒体展厅", sections: "分区导航", shortcuts: "快捷入口",
  leaderboard: "排行榜", fields: "自定义字段展示",
};
export const templateNames: Record<DecorationTemplate, string> = {
  classic: "Perfectly经典", tactical: "战术竞技", city: "城市漫游", film: "胶片摄影", sakura: "樱花物语", reading: "极简阅读",
};
export const lists = { compact: "紧凑列表", summary: "图文列表", grid: "图片网格", stream: "大图信息流" };
export const details = { modern: "现代社区", classic: "经典贴吧", article: "长文阅读", media: "媒体展示" };
export const variants: Partial<Record<DecorationBlockType, Partial<Record<DecorationVariant, string>>>> = {
  "post-list": lists, gallery: {grid:lists.grid,stream:lists.stream}, sections:{horizontal:"横排",vertical:"纵排"},stats:{compact:"紧凑",list:"列表"},members:{grid:"网格",list:"列表"}, announcements: { list: "列表", single: "单行摘要" },
  videos: {grid:lists.grid,stream:lists.stream}, links: { horizontal: "横排", vertical: "纵排", cover: "融入封面" },
  shortcuts: { horizontal: "横排", vertical: "纵排", cover: "融入封面" },
};
export function uid() { return "b" + crypto.randomUUID().slice(0, 12); }
export function createBlock(type: DecorationBlockType, id = uid()): Block {
  const asset = { builtin: "map" as const };
  const initial: Partial<Record<DecorationBlockType, Block["props"]>> = {
    "rich-text": { text: "欢迎来到社区" }, image: { asset }, carousel: { slides: [asset, { builtin: "sakura" }] },
    button: { label: "全部讨论", target: { type: "discussion" } }, shortcuts: { source: "navigation" },
    "image-text": {asset,text:"欢迎来到社区",direction:"left"}, links:{source:"navigation"},
    channel:{label:"社区频道"}, drive:{label:"社区云盘"}, videos:{limit:9,paginate:true},
    gallery: { media: "image" }, fields: { subject: "self" },
  };
  return { id, type, ...(type==="gallery"?{variant:"grid"}:type==="videos"?{variant:"stream"}:{}), props: initial[type] ?? {}, showTitle: ["members", "gallery", "fields", "leaderboard"].includes(type), title: names[type] } as Block;
}
export function insertBlock(page: Page, block: Block) {
  page.blocks[block.id] = block;
  page.order.push(block.id);
  page.mobile?.order?.push(block.id);
}
export function removeBlock(page: Page, id: string) {
  delete page.blocks[id];
  page.order = page.order.filter(x => x !== id);
  if (page.mobile?.order) page.mobile.order = page.mobile.order.filter(x => x !== id);
  if (page.mobile?.overrides) delete page.mobile.overrides[id];
  for (const block of Object.values(page.blocks)) {
    if (block.type === "sections" && block.props?.targetBlockId === id) delete block.props.targetBlockId;
  }
}
export function moveBlock(page: Page, id: string, index: number, mobile: boolean) {
  const order = mobile ? ((page.mobile ??= {}).order ??= [...page.order]) : page.order;
  const old = order.indexOf(id);
  if (old < 0 || index < 0 || index >= order.length) return;
  order.splice(index, 0, ...order.splice(old, 1));
}
export function effectiveBlock(page: Page, id: string, phone: boolean) {
  const value = page.blocks[id];
  const override = phone && page.mobile?.overrides?.[id];
  if (!override) return value;
  const { hidden, variant, asset, slides } = override;
  return { ...value, enabled: !hidden && value.enabled !== false, variant: variant ?? value.variant,
    props: { ...value.props, ...(asset && {asset}), ...(slides && {slides}) } } as Block;
}
export function pageTargets(page: Page) {
  const targets: DecorationTarget[] = [];
  for (const block of Object.values(page.blocks)) {
    if (block.type === "button" && block.props?.target) targets.push(block.props.target);
    if (block.type === "shortcuts" || block.type === "links") targets.push(...(block.props?.links ?? []).map(x => x.target));
  }
  return targets;
}
export function copyPage(original: Page, pageKey = uid()): Page {
  const copy = structuredClone(original);
  copy.pageKey = pageKey;
  copy.name += "副本";
  const map = new Map(copy.order.map(id => [id, uid()]));
  const mapped = (id: string) => map.get(id) ?? id;
  copy.order = copy.order.map(mapped);
  if (copy.mobile?.order) copy.mobile.order = copy.mobile.order.map(mapped);
  if (copy.mobile?.overrides) copy.mobile.overrides = Object.fromEntries(Object.entries(copy.mobile.overrides).map(([k,v]) => [mapped(k),v]));
  for (const target of pageTargets(copy)) if (target.type === "page" && target.pageKey === original.pageKey) target.pageKey = pageKey;
  copy.blocks = Object.fromEntries(Object.values(copy.blocks).map(block => {
    block.id = mapped(block.id);
    if (block.type === "sections" && block.props?.targetBlockId) block.props.targetBlockId = mapped(block.props.targetBlockId);
    if (block.type === "shortcuts" || block.type === "links") block.props?.links?.forEach(item => item.id = uid());
    return [block.id,block];
  }));
  return copy;
}

export function template(key: DecorationTemplate): Document {
  const d = classicDecoration();
  if (key === "classic") return d;
  d.template = key;
  const page = d.pages.find(p => p.pageKey === d.homePageKey)!;
  const colors = {
    tactical: ["#f29946", "#aec3dd", "#111822", "#202938", "#ecf1fa"],
    city: ["#125b4e", "#b9521e", "#ecf1ea", "#ffffff", "#203532"],
    film: ["#733428", "#90634c", "#eae6de", "#fffdf8", "#28251e"],
    sakura: ["#9f3e61", "#765271", "#fbefef", "#fffafb", "#422831"],
    reading: ["#425457", "#806c48", "#f6f5f0", "#fffefb", "#212525"],
  }[key];
  const [primary,secondary,background,panel,text] = colors;
  Object.assign(d.theme, { primary, secondary, background, panel, text, mode: key === "tactical" ? "DARK" : "LIGHT" });
  page.blocks = {}; page.order = []; delete page.mobile;
  const cover: Block = { id: "cover", type: "cover", props: { height: key === "reading" ? 112 : 208, description: true,
    asset: { builtin: key === "city" ? "map" : key === "reading" ? "paper" : key }, navigation: key === "sakura" } };
  const news: Block = { id: "news", type: "announcements", variant: key === "tactical" ? "single" : "list" };
  const tools = createBlock("shortcuts", "tools");
  const feed: Block = { id: "feed", type: "post-list", props: { limit: 20, paginate: true } };
  const sections: Block = { id: "sections", type: "sections", props: { targetBlockId: "feed" } };
  const gallery: Block = { id: "gallery", type: "gallery", variant: "grid", props: { media: "mixed", limit: 9 } };
  const add = (...blocks: Block[]) => blocks.forEach(block => insertBlock(page,block));
  if (key === "tactical") {
    Object.assign(d.theme,{ density: "compact", radius: 16, gap: 14, glass: 22, opacity: 58, button: "square" });
    d.background.scroll = "fixed";
    d.background.layers.texture = { builtin: "tactical" };
    d.postDefaults = { list: "compact", detail: "classic" };
    add(cover,news,tools,sections,feed,{...createBlock("leaderboard", "ranks"),enabled:false});
    page.mobile = { order: ["sections","feed","cover","news","tools","ranks"] };
  } else if (key === "city") {
    Object.assign(d.theme,{ radius: 22, gap: 16, glass: 24, opacity: 34 });
    d.background.scroll = "fixed";
    d.background.media = { builtin: "lake", fit: "cover" };
    add(cover,tools,news,sections,feed);
    page.mobile = { overrides: { news: { variant: "single" } } };
    d.postDefaults.detail = "article";
  } else if (key === "film") {
    Object.assign(d.theme,{ radius: 18, border: 0, gap: 14, glass: 20, opacity: 44 });
    d.background.scroll = "fixed";
    d.background.media = { builtin: "dune", fit: "cover" };
    d.postDefaults = { list: "grid", detail: "media" };
    add(cover,tools,gallery,sections,feed);
  } else if (key === "sakura") {
    Object.assign(d.theme,{ radius: 22, gap: 16, glass: 22, opacity: 38, button: "pill" });
    d.background.scroll = "fixed";
    d.background.media = { builtin: "ribbon", fit: "cover" };
    d.background.effect = "sakura";
    add(cover,{...gallery,material:"glass"},sections,feed);
  } else {
    Object.assign(d.theme,{ width: 780, font: "serif", fontSize: 17, density: "relaxed", lineHeight: 1.9, radius: 18, gap: 14, border: 0, glass: 18, opacity: 50 });
    d.background.scroll = "fixed";
    d.background.media = { builtin: "tide", fit: "cover" };
    d.postDefaults = { list: "summary", detail: "article" };
    add(cover,tools,sections,feed);
  }
  return d;
}
export function applyLook(current: Document, key: DecorationTemplate) {
  const next = template(key);
  return { ...current, template:key, background:next.background, theme:{...next.theme,navigationTintPercent:current.theme.navigationTintPercent,light:current.theme.light,dark:current.theme.dark} };
}

export function applyComposition(current: Document, pageKey: string, key:DecorationTemplate) {
  const next=structuredClone(current);
  const page=next.pages.find(p=>p.pageKey===pageKey)!;
  const source=template(key).pages[0];
  const original=[...page.order];
  const mapped=new Map<string,string>();
  for (const id of source.order) {
    const seed=source.blocks[id];
    const existing=original.find(k=>{
      const block=page.blocks[k];
      if(block.type!==seed.type) return false;
      if(block.origin) return block.origin.template===key && block.origin.id===id;
      return k===id && current.template===key;
    });
    if(existing) {
      mapped.set(id,existing);
      continue;
    }
    const block=structuredClone(seed);
    block.id=uid();
    block.origin={template:key,id};
    mapped.set(id,block.id);
    insertBlock(page,block);
  }
  for(const [id,instance] of mapped) {
    const block=page.blocks[instance];
    if(original.includes(instance)) continue;
    const seed=source.blocks[id];
    if(block.type==="sections" && seed.type==="sections" && seed.props?.targetBlockId) {
      block.props={targetBlockId:mapped.get(seed.props.targetBlockId)};
    }
  }
  const arranged=[...mapped.values()];
  page.order=[...arranged,...original.filter(id=>!arranged.includes(id))];
  return next;
}
