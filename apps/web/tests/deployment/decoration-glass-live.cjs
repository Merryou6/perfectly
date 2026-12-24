const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {chromium,expect}=require('@playwright/test');
const {classicDecoration}=require('@perfectly/contracts/decoration-policy');
const {blend}=require('@perfectly/contracts/decoration-colors');
const {api,login,root}=require('../../../server/tests/decoration-live.cjs');
const {login:signIn,button,publish}=require('./decoration-templates.cjs');
const base=process.env.PERFECTLY_LIVE_BASE;
const dir=process.env.DECORATION_EVIDENCE;

async function run(){
  assert.equal(process.env.PERFECTLY_LIVE_DISPOSABLE,'yes');
  assert.equal(new URL(base).hostname,'127.0.0.1');
  assert.equal((await api('/health')).disposableAcceptanceDatabase,true);
  const manager=await login('momo');
  const member=await login('demo');
  const initial=await api(root+'/draft',manager);
  assert.equal(initial.draft,null);
  const revision=s=>({baseVersionId:s.currentVersionId,expectedRevision:s.revision});
  const document=classicDecoration();
  delete document.theme.navigationTintPercent;
  document.background.fill='linear';
  document.background.angle=90;
  document.background.colors=['#165d51','#165d51','#fa9940','#fa9940'];
  const body={...revision(initial),document};
  await api(root+'/draft',member,'PUT',body,403);
  for(const invalid of [null,'42',1.5,-1,101]){
    const broken=structuredClone(body);
    broken.document.theme.navigationTintPercent=invalid;
    const failure=await api(root+'/draft',manager,'PUT',broken,400);
    assert.ok(JSON.stringify(failure).includes('navigationTintPercent'));
  }
  assert.deepEqual(await api(root+'/draft',manager),initial);
  const draft=await api(root+'/draft',manager,'PUT',body);
  const old=await api(root+'/publish',manager,'POST',{...revision(draft),changeSummary:'旧快照',operationId:randomUUID()});
  const online=async()=> (await api(root,member)).theme.navigationTintPercent??42;
  assert.equal(await online(),42);
  const browser=await chromium.launch();
  try{
    const admin=await browser.newPage({viewport:{width:1440,height:920}});
    const reader=await browser.newPage({viewport:{width:1440,height:812}});
    await signIn(admin,'momo');await signIn(reader,'demo');
    await admin.goto(base+'/#/pages/community-admin/index?communityId=1&tab=decoration');
    const ed=admin.locator('.dc-editor');
    const openTheme=async()=>{
      await button(ed,'主题').click();
      await ed.getByText('阅读与材质',{exact:true}).click();
    };
    const slider=ed.getByRole('slider',{name:'导航染色比例'});
    const record=async value=>{
      await reader.reload();
      await reader.locator('.dc-surface').waitFor();
      await reader.waitForTimeout(400);
      const color=await reader.locator('.feed-shell').evaluate(el=>el.style.getPropertyValue('--dc-nav-surface'));
      console.log('member',value,color);
      assert.equal(color,blend('#f8fafc',document.theme.primary,value/100));
      if(dir)await reader.screenshot({path:dir+'/live-'+value+'.png'});
      return color;
    };
    await openTheme();
    await expect(slider).toHaveValue('42');
    await expect(button(ed,'保存草稿')).toBeDisabled();
    const start=await record(42);
    const calls=[];
    admin.on('request',request=>{if(/\/files\/|\/decoration\/preview/.test(request.url()))calls.push(request.method())});
    for(const value of ['0','42','100','42','70'])await slider.fill(value);
    await admin.waitForTimeout(360);
    assert.equal(calls.length,0);
    console.log('G01 slider requests',calls.length);
    await button(ed,'撤销').click();await expect(slider).toHaveValue('42');
    await button(ed,'重做').click();await expect(slider).toHaveValue('70');
    await slider.scrollIntoViewIfNeeded();
    if(dir)await admin.screenshot({path:dir+'/slider-70.png'});
    assert.equal(await ed.evaluate(node=>getComputedStyle(node).getPropertyValue('--dc-nav-surface')),'');
    assert.equal(await ed.locator('.dc-preview-header,.dc-preview-side').locator('a,button,input,select,[tabindex]').count(),0);
    await button(ed,'保存草稿').click();await expect(ed.locator('.dc-bar')).toContainText('已保存未发布');
    await admin.reload();await openTheme();await expect(slider).toHaveValue('70');
    assert.equal(await online(),42);assert.deepEqual(await record(42),start);
    const seventy=await publish(admin);assert.equal(await online(),70);
    assert.deepEqual(seventy.current.changes,['导航染色比例 42% → 70%']);
    assert.notDeepEqual(await record(70),start);
    await slider.fill('0');await publish(admin);assert.equal(await online(),0);await record(0);
    await button(ed,'历史版本').click();
    await ed.locator('.dc-history button').filter({hasText:'第'+old.current.versionNo+'版 · 旧快照'}).click();
    await ed.getByLabel('对比版本').selectOption(String(seventy.currentVersionId));
    await expect(ed.getByRole('region',{name:'版本差异'})).toContainText('70% → 42%');
    if(dir)await admin.screenshot({path:dir+'/history.png'});
    await button(ed,'回滚到此版本').click();await button(ed,'确认回滚').click();
    await expect(ed.locator('.dc-confirm')).toHaveCount(0);
    assert.equal(await online(),42);assert.deepEqual(await record(42),start);
    assert.deepEqual((await api(root+'/versions/'+old.currentVersionId,manager)).document,document);
    console.log('G05 G06 PASS',browser.version());
  }finally{await browser.close()}
}
run().catch(error=>{console.error(error);process.exitCode=1});
