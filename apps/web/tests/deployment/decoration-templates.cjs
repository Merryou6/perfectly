const { chromium,expect }=require('@playwright/test');
const fs=require('node:fs');
const assert=require('node:assert/strict');
const base=process.env.PERFECTLY_LIVE_BASE||process.env.PERFECTLY_LIVE_URL;
const dir=process.env.DECORATION_EVIDENCE||'.local/templates';
const templates={classic:'Perfectly经典',tactical:'战术竞技',city:'城市漫游',film:'胶片摄影',sakura:'樱花物语',reading:'极简阅读'};
async function login(page,name){
  page.setDefaultTimeout(14000);
  page.on('pageerror',e=>console.error('PAGE',e.message));
  page.on('response',r=>{if(r.url().includes('/decoration')&&r.status()>=400)console.error(r.url(),r.status(),r.request().postDataJSON()?.blockId)});
  await page.goto(base+'/#/pages/feed/index?communityId=1');
  await page.getByRole('button',{name:'登录后加入',exact:true}).click();
  await page.getByLabel('用户名',{exact:true}).fill(name);
  await page.getByLabel('密码',{exact:true}).fill('demo12345');
  await page.locator('.auth-submit').click();
  await page.locator('.app-header__profile:visible').first().waitFor();
}
const button=(loc,name)=>loc.getByRole('button',{name,exact:true});
async function publish(page){
  const editor=page.locator('dialog.dc-editor');
  await button(editor,'发布').click();
  const response=page.waitForResponse(r=>r.url().endsWith('/decoration/publish'));
  await button(editor,'确认发布').click();
  const result=await (await response).json();
  assert.equal(result.code,0,result.message);
  await expect(editor.locator('.dc-confirm')).toHaveCount(0);
  return result.data;
}
async function run(){
  assert.ok(process.env.PERFECTLY_LIVE_DISPOSABLE==='yes'&&new URL(base).hostname==='127.0.0.1');
  const health=await (await fetch(base+'/api/v1/health')).json();assert.equal(health.data.disposableAcceptanceDatabase,true);
  fs.mkdirSync(dir,{recursive:true});
  const browser=await chromium.launch();
  const manager=await browser.newPage({viewport:{width:1440,height:940}});
  const member=await browser.newPage();
  try{
    console.log('Chromium',browser.version());
    const failures=[];
    for(const page of [manager,member])page.on('response',r=>{if(r.url().includes('/decoration')&&r.status()>=400)failures.push([r.url(),r.status()])});
    await login(manager,'momo');await login(member,'demo');
    await manager.goto(base+'/#/pages/community-admin/index?communityId=1&tab=decoration');
    const editor=manager.locator('dialog.dc-editor');await editor.waitFor();
    manager.on('dialog',d=>d.accept());
    for(const [key,title] of Object.entries(templates)){
      const tpl=editor.locator('.dc-template').filter({hasText:title});
      await button(tpl,'仅外观').click();
      await button(editor,'撤销').click();
      await button(tpl,'仅内容编排').click();
      const order=()=>editor.locator('.dc-editable [data-block]').evaluateAll(nodes=>nodes.map(n=>n.dataset.block));
      const once=await order();assert.ok(once.length>0);
      await button(tpl,'仅内容编排').click();assert.deepEqual(await order(),once);
      await button(editor,'撤销').click();
      await button(tpl,'整套应用').click();
      await button(editor,'撤销').click();await button(editor,'重做').click();
      const applied=await order();
      await button(tpl,'整套应用').click();assert.deepEqual(await order(),applied);
      await button(editor,'恢复默认').click();await editor.locator('.dc-surface.dc-classic').waitFor();
      await button(editor,'撤销').click();await editor.locator('.dc-surface.dc-'+key).waitFor();
      assert.deepEqual(await order(),applied);
      await editor.getByLabel('预览视角').selectOption('guest');await editor.locator('.dc-guest').waitFor();
      await editor.getByLabel('预览视角').selectOption('member');await editor.locator('.dc-surface.dc-'+key).waitFor();
      for(const device of ['手机','平板','桌面']){
        await button(editor,device+'预览').click();await manager.waitForTimeout(130);
        await manager.screenshot({path:dir+'/'+key+'-preview-'+device+'.png'});
      }
      await button(editor,'返回编辑').click();
      if(await button(editor,'保存草稿').isEnabled()){
        const save=manager.waitForResponse(r=>r.url().endsWith('/decoration/draft')&&r.request().method()==='PUT');
        await button(editor,'保存草稿').click();
        const result=await (await save).json();assert.equal(result.code,0,result.message);assert.equal(result.data.draft.template,key);
        const published=await publish(manager);assert.equal(published.current.document.template,key);
        console.log('发布',key,published.revision,published.current.versionNo);
      }
      for(const width of [375,768,1440]){
        await member.setViewportSize({width,height:width===375?812:960});
        await member.evaluate(()=>{history.scrollRestoration="manual";window.scrollTo(0,0)});
        await member.reload();
        await member.locator('.dc-surface.dc-'+key+':visible').first().waitFor();
        await member.waitForTimeout(550);
        const policy=member.locator('.dc-cover-copy:visible small span:last-child');
        await expect(policy).toHaveText(/^(加入需审核|可直接加入)$/);
        const lines=await policy.evaluate(el=>{
          const range=document.createRange();
          range.selectNodeContents(el);
          return new Set(Array.from(range.getClientRects(),rect=>rect.top)).size;
        });
        assert.equal(lines,1,key+' '+width+' join policy should stay on one line');
        const overflow=await member.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
        await member.screenshot({path:dir+'/'+key+'-'+width+'.png'});
        console.log(key,width,'overflow',overflow);
        assert.ok(overflow<=1);
        await member.mouse.move(width*0.75,400);await member.mouse.wheel(0,680);await member.waitForTimeout(320);
        await member.screenshot({path:dir+'/'+key+'-'+width+'-scroll.png'});
      }
    }
    assert.deepEqual(failures,[]);
  }catch(e){
    console.error((await manager.locator('body').innerText()).slice(-500));
    await manager.screenshot({path:dir+'/error.png'});await member.screenshot({path:dir+'/member-error.png'});throw e;
  }finally{await browser.close()}
}
if(require.main===module)run().catch(e=>{console.error(e);process.exitCode=1});
module.exports={login,publish,button};
