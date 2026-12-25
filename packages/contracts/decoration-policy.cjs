'use strict';
const decorationByteLimit = 256 * 1024;
function classicDecoration() {
  const blocks = [
    { id:'cover', type:'cover', props:{ description:true } },
    { id:'news', type:'announcements', variant:'list', props:{limit:3} },
    { id:'tools', type:'shortcuts', props:{source:'navigation'} },
    { id:'sections', type:'sections', props:{targetBlockId:'feed'} },
    { id:'feed', type:'post-list', props:{paginate:true,limit:20} },
  ];
  return {
    kind:'community-decoration', schemaVersion:1, algorithmVersion:1, template:'classic',
    theme:{ mode:'SYSTEM', primary:'#1764cc', secondary:'#31704a', background:'#f5f7fa', panel:'#ffffff', text:'#172333',
      intensity:50, tint:5, navigationTintPercent:42, light:{}, dark:{}, font:'system', fontSize:16, weight:400, lineHeight:1.6,
      density:'normal', width:1120, gap:16, button:'round', tag:'pill', radius:12, border:1, shadow:5, opacity:100, glass:0 },
    background:{fill:'solid', colors:['#f5f7fa'], angle:135, scroll:'scroll', mask:'#000000', maskOpacity:0,
      presence:100,blur:0,brightness:100,saturation:100,layers:{},effect:'none',speed:1,density:30,strength:35},
    homePageKey:'home', navigation:[['discussion','全部讨论'],['drive','社区云盘'],['channels','频道'],['leaderboards','排行榜']]
      .map(([type,title])=>({id:type,title,target:{type}})),
    pages:[{pageKey:'home',name:'首页',order:blocks.map(b=>b.id),blocks:Object.fromEntries(blocks.map(b=>[b.id,b]))}],
    postDefaults:{list:'summary',detail:'modern'},sectionOverrides:{},
  };
}
const decorationRanges = {
  navigationTintPercent:[0,100],fontSize:[14,24],weight:[300,900],lineHeight:[1.2,2.4],width:[480,1600],gap:[0,48],radius:[0,48],border:[0,4],
  angle:[0,360],blur:[0,40],glassOpacity:[0,100],glassBlur:[0,40],brightness:[0,200],saturation:[0,200],speed:[0,3],scale:[10,400],
  offsetX:[-1000,1000],offsetY:[-1000,1000],height:[80,800],mediaHeight:[80,800],limit:[1,50],interval:[2,30],thickness:[1,8],
};
for(const k of 'x y intensity tint glass shadow opacity maskOpacity presence density strength'.split(' ')) decorationRanges[k]=[0,100];
const plain = v=>!!v && typeof v==='object' && !Array.isArray(v) && Object.getPrototypeOf(v)===Object.prototype;
const optional = rule=>({ optional:rule });
const nullable = rule=>({ nullable:rule });
const object = fields=>({fields});
const choice = values=>v=>typeof v==='string' && values.split(' ').includes(v);
const text = (max,min=0)=>v=>typeof v==='string' && v.length<=max && v.trim().length>=min;
const list = (item,max,min=0)=>({item,min,max});
const dictionary = (key,value,max)=>({key,value,max});
const optFields = fields=>Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,optional(v)]));
const named = (keys,rule)=>Object.fromEntries(keys.split(' ').map(k=>[k,rule]));
const numbers = keys=>Object.fromEntries(keys.split(' ').map(k=>[k,v=>{
  const [min,max]=decorationRanges[k];
  return Number.isFinite(v)&&v>=min&&v<=max&&(k!=='limit'||Number.isInteger(v));
}]));
const id = v=>Number.isSafeInteger(v)&&v>0&&v<=2147483647;
const key = v=>typeof v==='string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(v)&&!Object.hasOwn(Object.prototype,v)&&v!=='prototype';
const pageKey = v=>key(v)&&/^[a-z0-9][a-z0-9-]{0,31}$/.test(v)&&!['discussion','announcements'].includes(v);
const bool = v=>typeof v==='boolean';
const color = v=>typeof v==='string'&&/^#[a-f\d]{6}$/i.test(v);
const access = choice('members admins');
const palette = object(optFields(named('heading text muted link surface raised divider border hover pressed focus selected selectedText buttonText pinned featured author admin tag',color)));
const shape = choice('round square pill');
const density = choice('compact normal relaxed');
const template = choice('classic tactical city film sakura reading');
const theme = object({navigationTintPercent:optional(value=>Number.isInteger(value) && value>=0 && value<=100),mode:choice('LIGHT DARK SYSTEM'), ...named('primary secondary background panel text',color),
  light:palette,dark:palette,font:choice('system sans serif'),density,button:shape,tag:shape,
  ...numbers('intensity tint fontSize weight lineHeight width gap radius border shadow opacity glass')});
const source = value=>Object.hasOwn(value,'builtin')?{builtin:choice('map film sakura tactical paper classic lake tide dune ribbon')}:
  {fileId:v=>typeof v==='string'&&/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(v),kind:choice('IMAGE VIDEO')};
const asset = {select:v=>object({...source(v),...optFields({alt:text(200),fit:choice('cover contain original scale tile'),
  ...numbers('x y offsetX offsetY scale'),mobile:nullable({select:m=>object(source(m))})})})};
const background = object({fade:optional(choice('none top bottom sides radial')),fill:choice('solid linear radial'),colors:list(color,8,1),media:optional(nullable(asset)),poster:optional(nullable(asset)),
  scroll:choice('fixed scroll parallax'),mask:color,layers:object(optFields(named('left right texture corner floating cover',asset))),
  effect:choice('none snow sakura particles gradient'),...numbers('angle maskOpacity presence blur brightness saturation speed density strength')});
const url = v=>{try{ return text(2048,1)(v)&&/^https?:\/\//i.test(v)&&!!new URL(v).hostname }catch{return false}};
const target = {select:v=>{
  if(v.type==='page')return object({type:choice('page'),pageKey});
  if(v.type==='external')return object({type:choice('external'),url});
  if(choice('section post channel leaderboard')(v.type))return object({type:choice('section post channel leaderboard'),id});
  return object({type:choice('drive discussion publish refresh channels leaderboards')});
}};
const nav = list(object({id:key,title:text(60,1),icon:optional(key),hidden:optional(bool),access:optional(access),target}),50);
const feed = {sectionId:id,tagIds:list(id,20),sort:choice('newest oldest comments'),media:choice('all image video mixed'),query:text(100),...numbers('limit'),paginate:bool};
const props = {
  'rich-text':{text:text(8000),description:bool,runs:list({select:v=>Object.hasOwn(v,'asset')?object({asset}):object({text:text(8000),bold:optional(bool),italic:optional(bool)})},100)},
  'image-text':{asset,text:text(8000),direction:choice('left right top')},intro:{text:text(2000)},
  videos:feed,links:{source:choice('navigation custom'),links:nav},channel:{label:text(60),channelId:id},drive:{label:text(60)},
  image:{asset},button:{label:text(60),target},divider:numbers('thickness'),carousel:{slides:list(asset,20),...numbers('interval')},
  cover:{asset,...numbers('height'),description:bool,navigation:bool},announcements:numbers('limit'),stats:{fields:list(choice('members posts sections'),3)},
  members:numbers('limit'),'post-list':feed,post:{postId:id},gallery:feed,sections:{targetBlockId:key},shortcuts:{source:choice('navigation custom'),links:nav},
  leaderboard:{leaderboardId:id,...numbers('limit'),avatar:bool,value:bool,podium:bool},fields:{fieldIds:list(id,30),subject:choice('self member'),userId:id},
};
const variants = {videos:'grid stream',links:'horizontal vertical cover','post-list':'compact summary grid stream',gallery:'compact summary grid stream',announcements:'list single',shortcuts:'horizontal vertical cover',sections:'horizontal vertical',stats:'compact list',members:'list grid'};
const variant = type=>choice('default '+(Object.hasOwn(variants,type)?variants[type]:''));
const block = {select:v=>object({id:key,type:choice(Object.keys(props).join(' ')),...optFields({enabled:bool,access,title:text(80),showTitle:bool,showBorder:bool,origin:object({template,id:key}),
  material:choice('inherit solid transparent glass'),...numbers('glassOpacity glassBlur'),hideWhenEmpty:bool,variant:variant(v.type),props:object(optFields(Object.hasOwn(props,v.type)?props[v.type]:{}))})})};
const order = list(key,60);
const page = object({colors:optional(object(optFields(named('primary background panel text',color)))),pageKey,name:text(40,1),access:optional(access),order,blocks:dictionary(key,block,60),background:optional(nullable(asset)),
  mobile:optional(object(optFields({order,overrides:dictionary(key,object(optFields({hidden:bool,variant:text(20),asset,slides:list(asset,20)})),60)})))});
const rules = {list:choice('compact summary grid stream'),detail:choice('modern classic article media'),...optFields({...numbers('width mediaHeight'),density,showAuthor:bool})};
const schema = object({kind:v=>v==='community-decoration',schemaVersion:v=>v===1,algorithmVersion:v=>v===1,
  template,theme,background,homePageKey:pageKey,navigation:nav,pages:list(page,20,1),postDefaults:object(rules),
  sectionOverrides:dictionary(k=>/^[1-9]\d*$/.test(k)&&id(+k),object({...rules,list:optional(rules.list),detail:optional(rules.detail)}),200)});

function check(rule,v,path,fail){
  if(rule.optional) return v===undefined||check(rule.optional,v,path,fail);
  if(rule.nullable) return v===null||check(rule.nullable,v,path,fail);
  if(typeof rule==='function')return rule(v)||fail(path,'字段值不在允许范围内');
  if(rule.item){
    if(!Array.isArray(v)||v.length>rule.max||v.length<rule.min)return fail(path,'列表长度不符合要求');
    return v.every((item,i)=>check(rule.item,item,path+'.'+i,fail));
  }
  if(!plain(v))return fail(path,'需要配置对象');
  if(rule.select)return check(rule.select(v),v,path,fail);
  if(rule.key){
    if(Object.keys(v).length>rule.max)return fail(path,'条目数量超过限制');
    return Object.keys(v).every(k=>rule.key(k)?check(rule.value,v[k],path+'.'+k,fail):fail(path,'编号格式不正确'));
  }
  for(const k of Object.keys(v))if(!Object.hasOwn(rule.fields,k))return fail(path+'.'+k,'不支持的配置字段');
  return Object.entries(rule.fields).every(([k,r])=>check(r,v[k],path+'.'+k,fail));
}
function decorationIssues(doc){
  const issues=[];
  function fail(path,message,code='INVALID'){
    const parts=path.split('.'); const p=parts[1]==='pages'?doc?.pages?.[parts[2]]:null;
    const b=parts[3]==='blocks'?parts[4]:parts[4]==='overrides'?parts[5]:undefined;
    issues.push({path,message,code,...(pageKey(p?.pageKey)?{pageKey:p.pageKey}:{}),...(key(b)?{blockId:b}:{})});return false;
  }
  if(new TextEncoder().encode(JSON.stringify(doc)).length>decorationByteLimit)fail('document','装修配置超过256KiB','TOO_LARGE');
  if(issues.length||!check(schema,doc,'document',fail))return issues;
  const keys=new Set(doc.pages.map(p=>p.pageKey));
  if(keys.size!==doc.pages.length)fail('document.pages','页面键重复');
  if(!doc.pages.some(p=>p.pageKey===doc.homePageKey&&p.access!=='admins'))fail('document.homePageKey','请选择所有成员可访问的首页');
  if(doc.background.fill!=='solid'&&doc.background.colors.length<2)fail('document.background.colors','渐变至少需要两种颜色');
  function link(t,path){if(t?.type==='page'&&!keys.has(t.pageKey))fail(path+'.pageKey','链接指向不存在的页面')}
  function links(nav,path){
    if(new Set(nav.map(n=>n.id)).size!==nav.length)fail(path,'导航编号重复');
    nav.forEach((n,i)=>link(n.target,path+'.'+i+'.target'));
  }
  links(doc.navigation,'document.navigation');
  doc.pages.forEach((p,i)=>{
    const base='document.pages.'+i; const ids=Object.keys(p.blocks);
    for(const [k,arr] of [['order',p.order],['mobile.order',p.mobile?.order]]){
      if(arr&&(arr.length!==ids.length||new Set(arr).size!==ids.length||!ids.every(x=>arr.includes(x))))fail(base+'.'+k,'组件顺序必须完整且不重复');
    }
    for(const [id,m] of Object.entries(p.mobile?.overrides||{})){
      const b=p.blocks[id];
      if(!b||(m.variant!==undefined&&!variant(b.type)(m.variant))||(m.asset&&!['image','cover','image-text'].includes(b.type))||(m.slides&&b.type!=='carousel'))fail(base+'.mobile.overrides.'+id,'手机配置与组件不匹配');
    }
    for(const [id,b] of Object.entries(p.blocks)){
      const path=base+'.blocks.'+id;const a=b.props||{};
      if(b.id!==id)fail(path+'.id','组件编号不一致');
      if(a.targetBlockId&&!['post-list','gallery','videos'].includes(p.blocks[a.targetBlockId]?.type))fail(path+'.props.targetBlockId','请关联本页列表');
      link(a.target,path+'.props.target'); if(a.links)links(a.links,path+'.props.links');
      if(b.enabled===false)continue;
      const required={'image-text':'asset',image:'asset',button:'target',carousel:'slides',post:'postId',leaderboard:'leaderboardId',fields:'fieldIds'}[b.type];
      if(required&&(!a[required]||a[required].length===0))fail(path+'.props.'+required,'请补全组件配置','UNBOUND');
      if(a.subject==='member'&&!a.userId)fail(path+'.props.userId','请选择成员','UNBOUND');
    }
  });
  return issues;
}
function decorationChanges(before,after){
  const changes=[];
  // MySQL may reorder JSON object keys. Array order still carries layout information.
  const canonical=value=>JSON.stringify(value,(_,v)=>v && typeof v==='object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])) : v);
  const compare=(name,a,b)=>{if(canonical(a)!==canonical(b))changes.push(name)};
  const { navigationTintPercent:from=42, ...previousTheme }=before.theme;
  const { navigationTintPercent:to=42, ...nextTheme }=after.theme;
  if(from!==to)changes.push('导航染色比例 '+from+'% → '+to+'%');
  compare('外观',previousTheme,nextTheme);
  for(const [k,label] of Object.entries({template:'模板',background:'背景与装饰',navigation:'社区导航',homePageKey:'首页',postDefaults:'帖子样式',sectionOverrides:'分区样式'}))compare(label,before[k],after[k]);
  compare('页面顺序',before.pages.map(p=>p.pageKey),after.pages.map(p=>p.pageKey));
  for(const old of before.pages)if(!after.pages.some(p=>p.pageKey===old.pageKey))changes.push('移除页面 '+old.name);
  for(const p of after.pages){
    const old=before.pages.find(x=>x.pageKey===p.pageKey);
    if(!old)changes.push('新增页面 '+p.name);
    for(const [k,label] of Object.entries({name:'名称',access:'可见范围',background:'素材',colors:'页面配色',order:'组件顺序',mobile:'手机设置'}))compare(p.name+' · '+label,old?.[k],p[k]);
    for(const id of new Set([...Object.keys(old?.blocks||{}),...p.order])){
      const b=p.blocks[id],prev=old?.blocks[id];const name=p.name+' · '+(b?.title||prev?.title||id);
      compare(name+(!b?' 已移除':!prev?' 已添加':' 已修改'),prev,b);
      compare(name+' 可见范围',prev?.access,b?.access);
      compare(name+' 资源与绑定',prev?.props,b?.props);
    }
  }
  return changes;
}
// Derive the review from validated documents. Never trust a model's description
// of which fields changed or where a proposed action would take a member.
function candidateReview(before,after,pageKey,blockId){
  const differences=[],actions=[];
  const object=value=>value!==null && typeof value==='object';
  function diff(a,b,path){
    if(a===b)return;
    if(object(a)&&object(b)){
      for(const field of new Set([...Object.keys(a),...Object.keys(b)])){
        diff(a[field],b[field],path+'.'+field);
      }
    }else differences.push({path,operation:a===undefined?'add':b===undefined?'remove':'change'});
  }
  diff(before,after,'document');
  function targets(doc){
    const entries=new Map();
    const add=(path,label,target)=>{if(target)entries.set(path,{path,label,target});};
    const links=(path,items)=>items?.forEach(item=>add(path+'.'+item.id,item.title,item.target));
    links('navigation',doc.navigation);
    for(const page of doc.pages)for(const b of Object.values(page.blocks)){
      const path='pages.'+page.pageKey+'.blocks.'+b.id;
      const p=b.props||{};
      if(b.type==='button')add(path,p.label||'按钮',p.target);
      if(b.type==='channel')add(path,p.label||'频道',p.channelId?{type:'channel',id:p.channelId}:{type:'channels'});
      if(b.type==='drive')add(path,p.label||'云盘',{type:'drive'});
      if((b.type==='shortcuts'||b.type==='links')&&p.source==='custom')links(path+'.links',p.links);
    }
    return entries;
  }
  const original=targets(before);
  for(const [path,item] of targets(after)){
    const previous=original.get(path);
    if(!previous||previous.label!==item.label||Object.keys(item.target).some(k=>item.target[k]!==previous.target[k]))actions.push(item);
  }
  return {pageKey,blockId,changes:decorationChanges(before,after),differences,actions};
}
function decorationUsesAsset(document, fileId, manager = false) {
  const matches = value => value && typeof value === 'object' &&
    (value.fileId === fileId || Object.values(value).some(matches));
  if (matches(document?.background)) return true;
  if (!Array.isArray(document?.pages)) return false;
  return document.pages.some(page => {
    if (!page || (!manager && page.access === 'admins')) return false;
    if (matches(page.background)) return true;
    const desktop = Array.isArray(page.order) ? page.order : [];
    const mobile = Array.isArray(page.mobile?.order) ? page.mobile.order : [];
    return [...desktop, ...mobile].some(id => {
      const block = page.blocks?.[id];
      return block && block.enabled !== false && (manager || block.access !== 'admins') &&
        (matches(block.props) || matches(page.mobile?.overrides?.[id]));
    });
  });
}
module.exports={candidateReview,classicDecoration,decorationIssues,decorationChanges,decorationByteLimit,decorationRanges,decorationUsesAsset};
