const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { createRequire } = require('node:module');
const { chromium, expect } = require('@playwright/test');
const { classicDecoration } = require('@perfectly/contracts/decoration-policy');
const { api, login, community, joinMember, files, fillQuota, sendFile, signIn, browse, put, post, patch, maxBytes } = require('./joint-drive-verification.cjs');

async function run() {
  assert.equal(process.env.PERFECTLY_LIVE_DISPOSABLE, 'yes');
  assert.equal(new URL(process.env.PERFECTLY_LIVE_BASE).hostname, '127.0.0.1');
  assert.equal((await api('/health')).disposableAcceptanceDatabase, true);
  const db = process.env.DRIVE_TEST_DATABASE_URL;
  const [owner, admin, member] = await Promise.all(['momo','admin','demo'].map(login));
  const c = await community({owner,admin}, 'race');
  await joinMember(c,member);
  const { root, token } = c;
  const check = file => api('/files/' + file.id,{ token: member.token });
  const balance = async () => maxBytes - (await files(c)).quota.usedBytes;
  const hook = await post(root+'/hooks',token,{name:'上传次数',event:'AFTER_FILE_UPLOAD',script:'console.log(file.id)'});
  await patch('/hooks/'+hook.id,token,{version:hook.version,enabled:true});
  const runs = async () => (await api('/hooks/'+hook.id+'/runs',{token})).total;
  await put(root + '/moderation?scope=CLOUD',token,{mode:'MANUAL'});
  const video = execFileSync(process.env.FFMPEG_PATH || 'ffmpeg',['-v','error','-f','lavfi','-i','color=c=teal:s=128x96:r=12:d=1','-c:v','libvpx-vp9','-threads','1','-f','webm','pipe:1']);
  await fillQuota(c, db, video.length);
  const uploaded = await sendFile(c,'小视频.webm',video,{type:'video/webm',token:member.token});
  await expect.poll(async ()=>(await check(uploaded)).status,{timeout:20000}).toBe('READY');
  const converted = await check(uploaded);
  assert.ok(converted.size > video.length);
  assert.equal(converted.reviewStatus,'HIDDEN');
  assert.equal(converted.error,'社区云盘剩余空间不足');
  assert.equal(await balance(),video.length);
  assert.equal(await runs(),0);
  console.log('PASS 转码超额', video.length, converted.size);
  const browser = await chromium.launch();
  try {
    const page=await browser.newPage();
    await signIn(page,'demo'); await browse(page,c);
    let transfers=0;
    page.on('request', r=>{if (r.method()==='POST' && r.url().endsWith('/api/v1/files')) transfers++;});
    await page.locator('.drive-upload-input').setInputFiles({name:'超余额.txt',mimeType:'text/plain',buffer:Buffer.alloc(video.length+1,97)});
    await expect(page.locator('.drive-jobs')).toContainText('需要');
    assert.equal(transfers,0);
    console.log('PASS 余额加一字节，H5未发送文件');
  } finally { await browser.close(); }
  const size=Math.ceil(video.length * 0.7);
  const send = name => sendFile(c,name,'a'.repeat(size),{token:member.token});
  const pending = [await send('并发一.txt'),await send('并发二.txt')];
  const approve = (file,actor)=>fetch(process.env.PERFECTLY_LIVE_BASE+'/api/v1/moderation/'+file.moderationId+'/review',{
    method:'POST',headers:{Authorization:'Bearer '+actor.token,'Content-Type':'application/json'},body:JSON.stringify({targetType:'FILE',verdict:'PASS',reason:'容量边界'})
  }).then(async r=>{const b=await r.json();console.log('审批',actor.user.id,r.status,b.message,b.requestId);return r.status});
  const result=await Promise.all([approve(pending[0],owner),approve(pending[1],admin)]);
  assert.deepEqual(result.sort(),[201,409]);
  const after=await Promise.all(pending.map(check));
  assert.deepEqual(after.map(f=>f.reviewStatus).sort(),['HIDDEN','PUBLISHED']);
  const rejected=after.find(f=>f.reviewStatus==='HIDDEN');
  // A retry after the decision has settled is an idempotent no-op.
  assert.equal(await approve(rejected,owner),201);
  assert.equal((await check(rejected)).reviewStatus,'HIDDEN');
  const notices=await api('/notifications?pageSize=100',{token:member.token});
  assert.equal(notices.items.filter(n=>n.data?.targetId===rejected.moderationId && n.data.targetType==='FILE' && n.data.reason===converted.error).length,1);
  assert.equal(await balance(),video.length-size);
  await expect.poll(runs).toBe(1);
  console.log('PASS 两位管理员并发、重复驳回通知一次、E17一次');

  const other = await community({owner,admin}, 'shared');
  await put(other.root+'/moderation?scope=CLOUD',token,{mode:'MODEL',aiEnabled:true,lowRisk:'PASS',onFailure:'BLOCK'});
  const image = await sendFile(other,'素材.png',readFileSync(join(__dirname,'../fixtures/sample-image.png')),{type:'image/png'});
  assert.equal(image.reviewStatus,'PUBLISHED');
  assert.equal((await api('/moderation/'+image.moderationId+'/ai-review?targetType=FILE',{token})).riskLevel,'LOW');
  const doc=classicDecoration(), deco=other.root+'/decoration';
  doc.background.media={kind:'IMAGE',fileId:image.id};
  const draft=await put(deco+'/draft',token,{document:doc,expectedRevision:0,baseVersionId:null});
  const published=await post(deco+'/publish',token,{operationId:randomUUID(),expectedRevision:draft.revision,baseVersionId:null,changeSummary:'共享素材校验'});
  const url=new URL(db);
  const connection=await createRequire(join(__dirname,'../../../server/package.json'))('mariadb').createConnection({host:url.hostname,port:Number(url.port),user:decodeURIComponent(url.username),password:decodeURIComponent(url.password),database:url.pathname.slice(1)});
  const shared=value=>connection.query('UPDATE drive_file SET shared=? WHERE id=? AND community_id=?',[value,image.id,other.id]);
  try {
    assert.equal((await shared(false)).affectedRows,1);
    assert.ok(!(await api(deco,{token})).background.media);
    const history=await api(deco+'/versions/'+published.currentVersionId,{token});
    assert.equal(history.document.background.media.fileId,image.id);
    console.log('PASS 模型协议低风险放行、隔离库取消共享后不再投影、历史不变');
  } finally { await shared(true); await connection.end(); }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
