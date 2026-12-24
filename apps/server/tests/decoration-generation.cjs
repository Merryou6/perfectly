const {api,login,root}=require('./decoration-live.cjs');
const {classicDecoration}=require('@perfectly/contracts/decoration-policy');
const assert=require('node:assert/strict');
(async()=>{
  assert.equal((await api('/health')).disposableAcceptanceDatabase,true);
  const user=await login('momo');
  const state=await api(root+'/draft',user);
  const document=classicDecoration();
  const input={expectedRevision:state.revision,baseVersionId:state.currentVersionId,document,pageKey:'home',blockId:'cover'};
  const generate=(scope,prompt,status)=>api(root+'/generate',user,'POST',{...input,scope,prompt},status);
  if(process.env.PERFECTLY_MODEL_FIXTURE!=='1'){
    await generate('theme','绿色主题',503);
  }else{
    const all=await generate('all','规划城市路线首页');
    assert.equal(all.document.template,'city');assert.ok(all.changes.length);
    assert.equal((await generate('theme','绿色主题')).document.theme.primary,'#156045');
    assert.equal((await generate('block','标题改为城市路线')).document.pages[0].blocks.cover.title,'城市路线');
    assert.deepEqual((await generate('order','倒序排列')).document.pages[0].order,document.pages[0].order.slice().reverse());
    const denied=await generate('all','调整平台导航宽度');
    assert.deepEqual(denied.document,document);assert.ok(denied.unsupported.length);
    await generate('theme','fixture-invalid',400);
    await generate('theme','fixture-timeout',503);
  }
  assert.deepEqual(await api(root+'/draft',user),state);
  console.log('候选生成不改变服务器草稿与发布版本');
})().catch(e=>{console.error(e);process.exitCode=1});
