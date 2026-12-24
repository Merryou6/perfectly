const {api,login,root}=require('./decoration-live.cjs');
const assert=require('node:assert/strict');
const {classicDecoration}=require('@perfectly/contracts/decoration-policy');
const {randomUUID}=require('node:crypto');
(async()=>{
  assert.equal((await api('/health')).disposableAcceptanceDatabase,true);
  const [manager,user,visitor,admin]=await Promise.all(['momo','demo','newbie','admin'].map(login));
  const no=await api(root,visitor,'GET',undefined,403); assert.equal(no.communityAccessRequired.communityId,1);
  const initial=await api(root,user);
  const state=await api(root+'/draft',manager);
  const rev={expectedRevision:state.revision,baseVersionId:state.currentVersionId};
  const doc=classicDecoration();const p=doc.pages[0];
  p.blocks.secure={type:'rich-text',id:'secure',access:'admins',props:{text:'manager-only'}};
  const extra=[
    {type:'intro',props:{text:'路线创作'}},
    {type:'image-text',props:{asset:{builtin:'map'},direction:'right',text:'路线地图'}},
    {type:'videos',variant:'grid',props:{limit:3,paginate:true}},
    {type:'channel',props:{label:'实时讨论'}},{type:'drive',props:{label:'路线资料'}},
    {type:'links',props:{source:'custom',links:[
      {id:'public',title:'全部讨论',target:{type:'discussion'}},
      {id:'restricted',title:'管理页',access:'admins',target:{type:'page',pageKey:'private'}},
    ]}},
  ];
  for(const block of extra){p.blocks[block.type]={id:block.type,...block};p.order.push(block.type)}
  p.colors={primary:'#165d51'};doc.background.fade='sides';doc.theme.navigationTintPercent=70;
  p.order.push('secure');p.mobile={order:[...p.order].reverse(),overrides:{secure:{hidden:true}}};
  doc.pages.push({pageKey:'private',name:'管理页',access:'admins',order:[],blocks:{}});
  doc.navigation.push({id:'internal',title:'管理页',target:{type:'page',pageKey:'private'}});
  for(const kind of ['sections','posts','channels','members','fields','tags','leaderboards','assets']){
    const resources=await api(root+'/resources?kind='+kind+'&pageSize=1',manager);
    assert.ok(resources.items.length<=1);
  }
  const guest=await api(root+'/preview',admin,'POST',{document:doc,perspective:'guest',blockId:'feed'});
  assert.equal(guest.view,null);assert.equal(guest.data,undefined);
  const preview=await api(root+'/preview',manager,'POST',{document:doc,perspective:'member',blockId:'feed'});
  assert.ok(preview.data.items.length);assert.equal(preview.view.page.blocks.secure,undefined);
  await api(root+'/preview',manager,'POST',{document:doc,perspective:'member',postId:preview.data.items[0].id});
  assert.equal((await api(root+'/draft',manager)).revision,rev.expectedRevision);
  const bad=structuredClone(doc);bad.background.media={kind:'IMAGE',fileId:randomUUID()};
  const error=await api(root+'/draft',manager,'PUT',{...rev,document:bad},400);
  assert.equal(error.issues[0].path,'document.background.media.fileId');
  const draft=await api(root+'/draft',manager,'PUT',{...rev,document:doc});
  assert.equal((await api(root,user)).versionId,initial.versionId);
  const published=await api(root+'/publish',manager,'POST',{...rev,expectedRevision:draft.revision,operationId:randomUUID(),changeSummary:'检查访问范围'});
  const view=await api(root,user);assert.equal(view.versionId,published.currentVersionId);
  assert.ok(!JSON.stringify(view).includes('secure'));assert.ok(!JSON.stringify(view).includes('管理页'));
  assert.ok((await api(root,manager)).page.blocks.secure);
  await api(root+'?pageKey=private',user,'GET',undefined,404);
  await api(root+'/pages/home/blocks/secure/data?versionId='+view.versionId,user,'GET',undefined,404);
  await api(root+'/pages/home/blocks/feed/data?versionId=default',user,'GET',undefined,409);
  assert.equal(view.theme.navigationTintPercent,70);
  assert.deepEqual(view.page.colors,p.colors);assert.equal(view.background.fade,'sides');
  for(const block of extra)assert.equal(view.page.blocks[block.type].type,block.type);
  const videos=await api(root+'/pages/home/blocks/videos/data?versionId='+view.versionId,user);
  assert.equal(videos.pageSize,3);
  for(const [name,type] of [['drive','drive'],['channel','channels'],['links','discussion']]){
    const target=await api(root+'/pages/home/blocks/'+name+'/action',user,'POST',{versionId:view.versionId,...(name==='links'&&{itemId:'public'})});
    assert.equal(target.type,type);
  }
  await api(root+'/pages/home/blocks/links/action',user,'POST',{versionId:view.versionId,itemId:'restricted'},404);
  const started=Date.now();
  const list=await api(root+'/pages/home/blocks/feed/data?versionId='+view.versionId,user);
  console.log('列表耗时',Date.now()-started,'ms');assert.equal(list.total,preview.data.total);
  const action=root+'/pages/home/blocks/tools/action';
  await api(action,user,'POST',{versionId:null,itemId:'drive'},409);
  assert.equal((await api(action,user,'POST',{versionId:view.versionId,itemId:'drive'})).type,'drive');
  await api(action,user,'POST',{versionId:view.versionId,itemId:'internal'},404);
  await api(root+'/appearance?sectionId='+list.items[0].section.id,user);
  console.log('成员过滤、资源、预览、动作与版本校验通过');
})().catch(e=>{console.error(e);process.exitCode=1});
