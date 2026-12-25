require('tsx/cjs');
const { template, applyLook } = require('../../src/decoration/model.ts');
const { chromium, expect } = require('@playwright/test');
const { login, community, joinMember, sendFile, signIn, api, put, post, patch } = require('./joint-drive-verification.cjs');
const { randomUUID } = require('node:crypto');
const { readFileSync, mkdirSync } = require('node:fs');
const assert = require('node:assert/strict');
const base=process.env.PERFECTLY_LIVE_BASE;
const dir=process.env.DECORATION_EVIDENCE || '.local/content';
async function run(){
  assert.equal(process.env.PERFECTLY_LIVE_DISPOSABLE,'yes');
  assert.equal(new URL(base).hostname,'127.0.0.1');
  assert.equal((await api('/health')).disposableAcceptanceDatabase,true);
  const [owner,admin,member]=await Promise.all(['momo','admin','demo'].map(login));
  const c=await community({owner,admin},'look');
  const {token,root}=c;
  await joinMember(c,member);
  const dec=root+'/decoration', url=base+'/#/pages/feed/index?communityId='+c.id;
  await put(root+'/moderation?scope=CLOUD',token,{mode:'PASS'});
  const release=async document=>{
    const state=await api(dec+'/draft',{token});
    const baseVersionId=state.currentVersionId;
    const draft=await put(dec+'/draft',token,{document,baseVersionId,expectedRevision:state.revision});
    return post(dec+'/publish',token,{baseVersionId,expectedRevision:draft.revision,operationId:randomUUID(),changeSummary:'检查空列表及长标题'});
  };
  const browser=await chromium.launch();
  mkdirSync(dir,{recursive:true});
  try {
    console.log('Chromium',browser.version());
    const guest=await browser.newPage();
    const restricted=[];
    guest.on('request',r=>{if(r.url().includes(dec)||r.url().includes('/files/')||r.url().includes(root+'/presence-ticket'))restricted.push(r.url())});
    await guest.goto(url); await guest.getByText('你还没有加入社区',{exact:true}).waitFor();
    await guest.waitForTimeout(300);assert.deepEqual(restricted,[]);await guest.close();console.log('PASS 访客0次受限请求');
    const page=await browser.newPage();
    await signIn(page,'demo');await page.goto(url);
    const waits=[];
    page.on('requestfinished',r=>{if(r.url().includes(dec)){const t=r.timing();if(t.responseEnd>=0)waits.push(t.responseEnd)}});
    const title='海边的第一个清晨 · '+ '沿着旧铁路向北穿过松林与码头'.repeat(5);
    const list=page.locator('.dc-block-post-list');
    const image=await sendFile(c,'封面.png',readFileSync(__dirname+'/../fixtures/sample-image.png'),{type:'image/png'});
    let entry;
    for(const mode of ['empty','long']) {
      if(mode==='long')entry=await post('/posts',token,{communityId:c.id,sectionId:c.sectionId,title,body:'凌晨五点出发。'.repeat(98),fileIds:[image.id]});
      for(const key of ['classic','tactical','city','sakura','reading','film']){
        const doc=template(key);
        const look=applyLook(template('classic'),key);
        assert.deepEqual(look.pages,template('classic').pages);
        assert.deepEqual(look,applyLook(look,key));
        assert.deepEqual(doc,template(key));
        const current=await release(doc);assert.deepEqual(current.current.document,doc);
        await page.reload();await page.locator('.dc-surface.dc-'+key).waitFor();
        for(const width of [375,768,1440]){
          await page.setViewportSize({width,height:900});
          await list.scrollIntoViewIfNeeded();
          await expect(list).toContainText(mode==='empty'?'这个社区还没有帖子':title,{timeout:12000});
          await page.waitForTimeout(145);
          assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
          await page.screenshot({path:dir+'/'+mode+'-'+key+'-'+width+'.png',animations:'disabled'});
        }
        console.log('PASS',mode,key,current.current.versionNo);
      }
    }
    const edited='更新后的路线';
    await patch('/posts/'+entry.id,token,{title:edited});
    for(const hidden of [false,true]){
      if(hidden)await api('/posts/'+entry.id,{token,method:'DELETE'});
      await page.reload();
      for(const selector of ['.dc-block-gallery','.dc-block-post-list']){
        const node=page.locator(selector);await node.scrollIntoViewIfNeeded();
        await expect(node).toContainText(hidden?(selector.includes('gallery')?'暂无可展示的内容':'这个社区还没有帖子'):edited);
      }
      await page.goto(url+'&pageKey=discussion');
      await expect(page.locator('#community-posts')).toContainText(hidden?'这个社区还没有帖子':edited);
      await page.goto(url);
    }
    waits.sort((a,b)=>a-b);
    console.log('PASS 展厅、讨论和首页同步更新与撤下，装修请求毫秒数',{count:waits.length,median:waits[Math.floor(waits.length/2)],p95:waits[Math.floor(waits.length*0.95)]});
  } finally {await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
