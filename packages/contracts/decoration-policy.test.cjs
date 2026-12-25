const { test } = require('node:test');
const assert = require('node:assert/strict');
test('数据库重排对象键不产生变更，组件顺序仍参与比较',()=>{
  const {decorationChanges}=require('./decoration-policy.cjs');
  const before=classicDecoration();
  const after=JSON.parse(JSON.stringify(before,(_,v)=>v && typeof v==='object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).reverse()) : v));
  assert.deepEqual(decorationChanges(before,after),[]);
  after.pages[0].order.reverse();
  assert.match(decorationChanges(before,after)[0],/组件顺序/);
});
const {classicDecoration,decorationIssues,decorationRanges,decorationByteLimit,decorationUsesAsset}=require('./decoration-policy.cjs');
test('装修文件只随当前可见页面和组件公开',()=>{
  const fileId='1a63ed2d-c1b7-4a48-8a19-d4c461014102';
  const document=classicDecoration();
  const page=document.pages[0];
  page.order.push('photo');
  page.blocks.photo={id:'photo',type:'image',props:{asset:{fileId,kind:'IMAGE'}}};
  assert.equal(decorationUsesAsset(undefined,fileId),false);
  assert.equal(decorationUsesAsset(document,fileId),true);
  page.blocks.photo.access='admins';
  assert.equal(decorationUsesAsset(document,fileId),false);
  assert.equal(decorationUsesAsset(document,fileId,true),true);
  page.blocks.photo.enabled=false;
  assert.equal(decorationUsesAsset(document,fileId,true),false);
});
test('组件玻璃参数可缺省且只接受约定范围',()=>{
  const document=classicDecoration();
  assert.deepEqual(decorationIssues(document),[]);
  const block=document.pages[0].blocks.tools;
  Object.assign(block,{material:'glass',glassOpacity:0,glassBlur:40});
  assert.deepEqual(decorationIssues(document),[]);
  block.glassBlur=41;
  assert.equal(decorationIssues(document)[0].path,'document.pages.0.blocks.tools.glassBlur');
  block.glassBlur=16;
  block.glassOpacity=101;
  assert.equal(decorationIssues(document)[0].path,'document.pages.0.blocks.tools.glassOpacity');
});
test('路线页的两份顺序和主内容区边界',()=>{
  const d=classicDecoration();
  const p={pageKey:'walks',name:'城市路线',order:['cover','feed','news'],blocks:{cover:{id:'cover',type:'cover'},feed:{id:'feed',type:'post-list',variant:'summary'},news:{id:'news',type:'announcements',variant:'list'}},mobile:{order:['cover','news','feed'],overrides:{news:{variant:'single'}}}};
  d.pages.push(p);
  assert.deepEqual(decorationIssues(d),[]);
  for(const mutate of [q=>q.mobile.order.pop(),q=>q.order.push('feed'),q=>q.blocks.cover.id='oops',q=>q.columns=2,q=>q.blocks.feed.props={script:'code'},q=>q.mobile.overrides.feed={variant:'single'}]){
    const broken=structuredClone(d);mutate(broken.pages[1]);assert.equal(decorationIssues(broken)[0].pageKey,'walks');
  }
  assert.ok(decorationIssues({...d,platform:{}}).length);
  assert.ok(decorationIssues({...d,padding:'图'.repeat(decorationByteLimit/3)})[0].code==='TOO_LARGE');
});
test('所有数值边界',()=>{
  for(const [name,[min,max]] of Object.entries(decorationRanges)){
    const d=classicDecoration(); const b=d.pages[0].blocks;
    const set=value=>{
      if(['x','y','offsetX','offsetY','scale'].includes(name))d.background.media={builtin:'map',[name]:value};
      else if(name==='glassOpacity'||name==='glassBlur')b.tools[name]=value;
      else if(name==='mediaHeight')d.postDefaults.mediaHeight=value;
      else if(['interval','height','thickness','limit'].includes(name))b.cover={id:'cover',type:({interval:'carousel',height:'cover',thickness:'divider',limit:'members'})[name],props:{[name]:value,...(name==='interval'?{slides:[{builtin:'map'}]}:{})}};
      else if(name in d.background)d.background[name]=value;
      else d.theme[name]=value;
    };
    for(const v of [min,max,min-1,max+1]){set(v);assert.equal(decorationIssues(d).length===0,v>=min&&v<=max,name+'='+v)}
  }
});

test('导航染色按整数校验，旧快照与显式默认值等价',()=>{
  const {decorationChanges}=require('./decoration-policy.cjs');
  const old=classicDecoration();
  delete old.theme.navigationTintPercent;
  const next=classicDecoration();
  assert.equal(next.theme.navigationTintPercent,42);
  assert.deepEqual(decorationIssues(old),[]);
  assert.deepEqual(decorationChanges(old,next),[]);
  for(const value of [0,70,100]){
    next.theme.navigationTintPercent=value;
    assert.deepEqual(decorationIssues(next),[]);
    assert.deepEqual(decorationChanges(old,next),['导航染色比例 42% → '+value+'%']);
  }
  for(const value of [null,'42',-1,101,1.5,false]){
    next.theme.navigationTintPercent=value;
    assert.equal(decorationIssues(next)[0].path,'document.theme.navigationTintPercent');
  }
});

test('装修候选差异按字段生成，同名按钮改目标也提示动作',()=>{
  const {candidateReview}=require('./decoration-policy.cjs');
  const doc=classicDecoration();
  const next=structuredClone(doc);
  next.navigation[0].target={type:'drive'};
  next.pages[0].blocks.chat={id:'chat',type:'channel',props:{label:'交流'}};
  next.pages[0].order.push('chat');
  const review=candidateReview(doc,next,'home');
  assert.deepEqual(review.actions.map(item=>item.target),[{type:'drive'},{type:'channels'}]);
  assert.ok(review.differences.some(item=>item.operation==='add'&&item.path==='document.pages.0.blocks.chat'));
  assert.ok(review.differences.some(item=>item.operation==='change'&&item.path==='document.navigation.0.target.type'));
  assert.deepEqual(candidateReview(next,structuredClone(next)).actions,[]);
});

test('局部配色和手动正文冲突时返回具体页面及字段',()=>{
  const {contrastIssues}=require('./decoration-colors.cjs');
  const doc=classicDecoration();
  doc.theme.mode='LIGHT';doc.theme.light.text='#666666';
  assert.deepEqual(contrastIssues(doc.theme),[]);
  doc.pages[0].colors={panel:'#888888'};
  const [issue]=contrastIssues(doc.theme,doc.pages);
  assert.equal(issue.pageKey,'home');assert.equal(issue.path,'document.pages.0.colors');
});

test('内置壁纸素材通过校验且兼容既有内置素材与液态玻璃主题参数',()=>{
  for(const builtin of ['map','film','sakura','tactical','paper','classic','lake','tide','dune','ribbon']){
    const doc=classicDecoration();
    doc.background.media={builtin,fit:'cover'};
    doc.background.scroll='fixed';
    doc.theme.glass=24;
    doc.theme.opacity=34;
    assert.deepEqual(decorationIssues(doc),[],builtin);
  }
  const invalid=classicDecoration();
  invalid.background.media={builtin:'unknown'};
  assert.equal(decorationIssues(invalid)[0].path,'document.background.media.builtin');
});
