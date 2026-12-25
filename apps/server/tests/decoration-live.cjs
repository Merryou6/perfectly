const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {classicDecoration,decorationByteLimit}=require('@perfectly/contracts/decoration-policy');
const base=(process.env.PERFECTLY_LIVE_BASE||'http://127.0.0.1:3000')+'/api/v1';
const root='/communities/1/decoration';
async function api(path,token,method='GET',data,status=200){
  const response=await fetch(base+path,{method,headers:{'Content-Type':'application/json',...(token&&{Authorization:'Bearer '+token})},body:JSON.stringify(data)});
  const b=await response.json();
  console.log(method,path,response.status,b.requestId,b.data?.revision??'',b.data?.currentVersionId??'');
  assert.equal(response.status,status===200&&method==='POST'?201:status,b.message);
  if(status>=400){assert.equal(b.data,null);return b}
  return b.data;
}
async function login(username){return (await api('/auth/login',null,'POST',{username,password:'demo12345'})).token}
async function run(){
  assert.ok(['127.0.0.1','localhost'].includes(new URL(base).hostname));
  assert.equal((await api('/health')).disposableAcceptanceDatabase,true);
  const [momo,admin,demo]=await Promise.all(['momo','admin','demo'].map(login));
  await api(root+'/draft',demo,'GET',undefined,403);
  let state=await api(root+'/draft',momo);
  const revision=()=>({expectedRevision:state.revision,baseVersionId:state.currentVersionId});
  const save=async document=>state=await api(root+'/draft',momo,'PUT',{...revision(),document});
  const publish=async()=>{
    const input={...revision(),operationId:randomUUID(),changeSummary:'版本 '+state.revision};
    state=await api(root+'/publish',momo,'POST',input);
    const retry=await api(root+'/publish',momo,'POST',input);
    assert.equal(retry.currentVersionId,state.currentVersionId);
    await api(root+'/publish',momo,'POST',{...input,changeSummary:'不同操作'},409);
    assert.equal(state.draft,null);
    return state.currentVersionId;
  };
  const d=classicDecoration();
  const invalid=await api(root+'/draft',momo,'PUT',{...revision(),document:{...d,platform:{}}},400);
  assert.equal(invalid.issues[0].path,'document.platform');
  const large=classicDecoration();
  for(let i=0;i<33;i++){
    const id='body'+i;large.pages[0].order.push(id);large.pages[0].blocks[id]={id,type:'rich-text',props:{text:'x'.repeat(8000)}};
  }
  const last=large.pages[0].blocks.body32.props;
  last.text=last.text.slice(0,8000+decorationByteLimit-Buffer.byteLength(JSON.stringify(large)));
  assert.equal(Buffer.byteLength(JSON.stringify(large)),decorationByteLimit);
  await save(large);last.text+='x';
  await api(root+'/draft',momo,'PUT',{...revision(),document:large},413);
  for(let i=0;i<3;i++){
    d.pages[0].name='路线'+i;
    await save(d);await publish();
  }
  const source=state.currentVersionId, start=state.revision;
  const race=await Promise.all([admin,momo].map(token=>fetch(base+root+'/draft',{method:'PUT',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({...revision(),document:classicDecoration()})})));
  assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);
  state=await api(root+'/draft',momo);
  assert.equal(state.revision,start+1);
  const rollback=()=>({...revision(),operationId:randomUUID(),targetVersionId:source,changeSummary:'恢复路线2'});
  await api(root+'/rollback',momo,'POST',rollback(),409);
  await publish();
  state=await api(root+'/rollback',momo,'POST',rollback());
  assert.equal(state.revision,start+3);assert.equal(state.current.sourceVersionId,source);
  assert.equal(state.current.document.pages[0].name,'路线2');
  const original=await api(root+'/versions/'+source,momo);
  assert.deepEqual(state.current.document,original.document);
  await api('/communities/2/decoration/versions/'+source,admin,'GET',undefined,404);
  console.log('装修并发与历史通过',start,state.revision);
}
if(require.main===module)run().catch(e=>{console.error(e);process.exitCode=1});
module.exports={api,login,root};
