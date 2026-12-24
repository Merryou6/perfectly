const { chromium, expect } = require('@playwright/test');
const { classicDecoration } = require('@perfectly/contracts/decoration-policy');
const { randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chooseDropdown } = require('../dropdown.cjs');
const { login, button, publish } = require('./decoration-templates.cjs');
const base = process.env.PERFECTLY_LIVE_BASE;
const folder = process.env.JOINT_EVIDENCE || '.local/joint-reading';
const tag = randomUUID().slice(0,8);
const route = (page, path) => page.goto(base+'/#/pages/'+path);
async function api(path, token, data, method=data===undefined?'GET':'POST', status) {
  const res = await fetch(base+'/api/v1'+path, {method, headers:{'Content-Type':'application/json',...(token && {Authorization:'Bearer '+token})},body:JSON.stringify(data)});
  const result = await res.json();
  console.log(method,path,res.status,result.requestId);
  if(status) {assert.equal(res.status,status,result.message);return result;}
  assert.equal(result.code,0,path+' '+result.message);return result.data;
}
const auth = username=>api('/auth/login',null,{username,password:'demo12345'});
const version = state=>({expectedRevision:state.revision,baseVersionId:state.currentVersionId});
async function run() {
  assert.ok(process.env.PERFECTLY_LIVE_DISPOSABLE==='yes'&&new URL(base).hostname==='127.0.0.1');
  assert.equal((await api('/health')).disposableAcceptanceDatabase,true);
  fs.mkdirSync(folder,{recursive:true});
  const [admin,owner,member]=await Promise.all(['admin','momo','demo'].map(auth));
  const {token}=owner;
  const {id,sections:[section]}=await api('/communities',admin.token,{slug:'read-'+tag,name:'漫游实测'+tag,ownerId:owner.user.id,joinApprovalRequired:false});
  const root='/communities/'+id;
  const dec=root+'/decoration';
  const home='feed/index?communityId='+id;
  const manage='community-admin/index?communityId='+id+'&tab=';
  await api(root+'/join',member.token,{});
  const post=await api('/posts',token,{communityId:id,sectionId:section.id,title:'骑行路线 '+tag,body:'完整路线说明'+tag+'。沿河岸向北。'.repeat(55)});
  const field=(key,name,value)=>api(root+'/custom-fields',token,{key,name,kind:'NUMBER',defaultValue:value,public:true,memberEditable:false,adminEditable:true,hookEditable:key!=='level'});
  const level=await field('level','等级',4);
  const coins=await field('coins','金币',0);
  const board=await api(root+'/leaderboards',token,{name:'金币榜',fieldId:coins.id,public:true,direction:'DESC'});
  const profile=root+'/profiles/'+member.user.id+'/fields';
  const balance=async()=>(await api(profile,member.token)).fields.find(f=>f.key==='coins').value;
  const setField=(f,value)=>api(profile+'/'+f.id,token,{value},'PUT');
  const hook=async(event,script)=>{
    const row=await api(root+'/hooks',token,{name:event,event,script});
    return api('/hooks/'+row.id,token,{version:row.version,enabled:true},'PATCH');
  };
  const runs=async row=>(await api('/hooks/'+row.id+'/runs',token)).items;
  const online=await hook('USER_ONLINE','community.broadcast("欢迎到达'+tag+'")');
  const document=classicDecoration();
  const page=document.pages[0];
  page.blocks.wallet={id:'wallet',type:'fields',props:{fieldIds:[coins.id],subject:'self'}};
  page.blocks.ranks={id:'ranks',type:'leaderboard',props:{leaderboardId:board.id,limit:5}};
  page.order.splice(1,0,'wallet','ranks');
  const draft=()=>api(dec+'/draft',token);
  const save=async()=>api(dec+'/draft',token,{...version(await draft()),document},'PUT');
  const commit=async state=>api(dec+'/publish',token,{...version(state),operationId:randomUUID(),changeSummary:'联动 '+tag});
  await save();
  assert.equal((await api(dec,member.token)).versionId,null);
  const browser=await chromium.launch();
  const manager=await browser.newPage({viewport:{width:1440,height:940}});
  const reader=await browser.newPage({viewport:{width:1440,height:940}});
  try {
    console.log('Chromium',browser.version(),{id,post:post.id,user:member.user.id});
    await login(manager,'momo');await login(reader,'demo');
    const requests=[];
    manager.on('request',r=>{if(r.url().includes(root+'/presence-ticket')||r.url().includes('/posts/'+post.id+'?visitId='))requests.push(r.url())});
    await route(manager,manage+'decoration');
    const editor=manager.locator('dialog.dc-editor');
    await editor.getByLabel('预览视角').selectOption('member');
    await expect(editor.locator('[data-block=ranks]')).toContainText('0');
    await editor.getByText(post.title,{exact:true}).first().click();
    await expect(editor.getByText(/完整路线说明/).first()).toBeVisible();
    await button(editor,'返回编辑').click();
    await button(editor.locator('.dc-template').filter({hasText:'樱花物语'}),'仅外观').click();
    await button(editor,'撤销').click();
    await manager.screenshot({path:folder+'/preview.png'});
    assert.deepEqual(requests,[]);assert.equal((await runs(online)).length,0);assert.equal(await balance(),0);
    const published=await publish(manager);
    assert.equal((await api(dec,member.token)).versionId,published.currentVersionId);
    console.log('L01 PASS',published.currentVersionId);
    if(process.env.PERFECTLY_MODEL_FIXTURE==='1'){
      await button(editor,'AI装修').click();
      await editor.getByLabel('修改范围').selectOption('all');
      await editor.getByLabel('装修需求').fill('规划城市路线首页');
      await button(editor,'生成候选').click();await button(editor,'放弃候选').click();
      assert.equal((await draft()).currentVersionId,published.currentVersionId);
      await button(editor,'生成候选').click();await button(editor,'应用候选').click();
      const city=await publish(manager);assert.equal(city.current.document.template,'city');
      Object.assign(document,city.current.document);
      await route(manager,manage+'hooks');
      await button(manager,'新建回调').click();await manager.getByLabel('回调名称').fill('阅读奖励'+tag);
      await chooseDropdown(manager.getByRole('combobox',{name:'触发事件'}),'AFTER_POST_VIEW');
      await manager.getByText('用AI生成脚本').click();
      await manager.getByLabel('描述希望执行的操作').fill('阅读一次增加5枚金币');
      await button(manager,'生成候选脚本').click();await button(manager,'放弃候选').click();
      assert.equal((await api(root+'/hooks',token)).length,1);
      await button(manager,'生成候选脚本').click();await button(manager,'填入编辑器').click();
      await manager.getByText('确定',{exact:true}).click();await button(manager,'保存回调').click();
      await button(manager,'启用回调').click();await manager.getByText('确定',{exact:true}).click();
      await manager.getByText('版本 2 · 已启用').waitFor();
      await manager.screenshot({path:folder+'/enabled.png'});
    } else await hook('AFTER_POST_VIEW','user.fields.coins += 5');
    await manager.close();
    const award=(await api(root+'/hooks',token)).find(h=>h.event==='AFTER_POST_VIEW');
    const gate=await hook('BEFORE_POST_VIEW','if(user.fields.level < 5){alert("等级不足");return false;}');
    const summary=await api(dec+'/preview',token,{document,blockId:'feed',perspective:'member'});
    assert.ok(summary.data.items[0].body.length<post.body.length);
    assert.ok(!('hooks' in summary.data.items[0].community));
    await api(dec+'/preview',token,{document,postId:post.id,perspective:'member'},'POST',403);
    assert.equal((await runs(gate)).length,0);assert.equal((await runs(award)).length,0);
    const enter=async status=>{
      const response=reader.waitForResponse(r=>r.url().includes('/posts/'+post.id+'?visitId='));
      await reader.getByText(post.title,{exact:true}).first().click();
      const r=await response;assert.equal(r.status(),status);const url=new URL(r.url());
      console.log('visit',url.search,(await r.json()).requestId);
      assert.ok(url.searchParams.get('visitId'));return url.search;
    };
    const first=async()=>{
      if(reader.url().includes('post-detail')){
        await button(reader,'返回').first().click();
        await reader.waitForURL('**/feed/index?communityId='+id);
      }else if(!reader.url().endsWith(home))await route(reader,home);
      else await reader.reload();
      await expect(reader.locator('[data-block=wallet]:visible')).toContainText('金币');
      await expect(reader.locator('[data-block=ranks]')).toContainText(member.user.displayName);
    };
    await first();
    if(process.env.PERFECTLY_MODEL_FIXTURE==='1')await expect(reader.locator('.dc-surface.dc-city')).toBeVisible();
    const countOnline=async()=>(await runs(online)).filter(row=>row.info.userId===member.user.id).length;
    await expect.poll(countOnline).toBe(1);
    await button(reader,'社区频道').click();await reader.locator('.channel-workspace').waitFor();
    await first();await button(reader,'社区云盘').click();await reader.locator('.drive-content').waitFor();
    const ids=new Set();
    for(const detail of ['modern','classic','article','media']){
      document.postDefaults.detail=detail;
      await commit(await save());await setField(level,4);await setField(coins,0);
      await first();await enter(403);await reader.getByText('等级不足',{exact:true}).first().waitFor();
      assert.equal(await reader.locator('.detail-content').count(),0);assert.equal(await balance(),0);
      await setField(level,5);
      for(const amount of [5,10]){
        await first();const query=await enter(200);assert.ok(!ids.has(query));ids.add(query);
        await expect(reader.locator('[data-detail='+detail+'] .detail-content')).toContainText(tag);
        await api('/posts/'+post.id+query,member.token);assert.equal(await balance(),amount);
      }
      await reader.screenshot({path:folder+'/'+detail+'.png'});
      await first();await expect(reader.locator('[data-block=wallet] strong')).toHaveText('10');
      await expect(reader.locator('[data-block=ranks] li').first()).toContainText('10');
      console.log('L02 PASS',detail,await balance());
    }
    assert.equal((await runs(award)).length,8);assert.equal(await countOnline(),1);
    await reader.screenshot({path:folder+'/rewards.png'});
    await route(reader,'feed/index?communityId=2');
    await reader.locator('.community-hero__title').filter({hasText:'胶片'}).waitFor();
    await expect(reader.locator('[data-block=wallet]:visible')).toHaveCount(0);
    await hook('AFTER_POST_VIEW','community.broadcast("甲的消息'+tag+'")');
    await api('/posts/'+post.id+'?visitId=late',member.token);
    await reader.waitForTimeout(750);assert.equal(await reader.getByText('甲的消息'+tag).count(),0);
    console.log('L03 PASS',await countOnline(), 'L08',process.env.PERFECTLY_MODEL_FIXTURE==='1'?'fixture PASS':'not configured');
  }catch(error){
    for(const [name,tab] of [['manager',manager],['member',reader]])if(!tab.isClosed()){
      console.error(name,(await tab.locator('body').innerText()).slice(-380));await tab.screenshot({path:folder+'/'+name+'-error.png'});
    }
    throw error;
  }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
