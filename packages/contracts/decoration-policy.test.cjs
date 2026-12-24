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
const {classicDecoration,decorationIssues,decorationRanges,decorationByteLimit}=require('./decoration-policy.cjs');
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
