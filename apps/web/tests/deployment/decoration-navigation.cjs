const { chromium } = require('@playwright/test');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const root = process.env.DECORATION_EVIDENCE || '.local/navigation';
const base = process.env.PERFECTLY_E2E_URL || 'http://127.0.0.1:10087';
const stage = process.argv[2] || 'after';
fs.mkdirSync(root,{ recursive:true });
async function measure(page) {
  return page.evaluate(() => Array.from(document.querySelectorAll('.app-header__topbar,.app-header button,.app-header input,.feed-sidebar,.feed-sidebar button,.feed-main')).flatMap(node=>{
    const {x,y,width,height}=node.getBoundingClientRect();
    if(!width||!height)return [];
    const {fontSize,fontFamily,borderRadius,boxShadow,opacity}=getComputedStyle(node);
    return [{name:node.className,x,y,width,height:node.matches('.feed-main')?0:height,fontSize,fontFamily,borderRadius,boxShadow,opacity}];
  }));
}
async function glassBounds(page,width){
  const faces=await page.evaluate(()=>{
    const layer=(selector,pseudo='::before')=>{
      const element=document.querySelector(selector);
      const css=getComputedStyle(element,pseudo);
      return {width:parseFloat(css.width),height:parseFloat(css.height),background:css.backgroundImage,filter:css.backdropFilter,opacity:css.opacity};
    };
    const dock=document.querySelector('.app-header__mob-dock');
    const nav=document.querySelector('.community-nav');
    const max=nav.scrollWidth-nav.clientWidth;
    nav.scrollLeft=max;
    const offset=nav.scrollLeft;
    nav.scrollLeft=0;
    const mobile=matchMedia('(max-width: 640px)').matches;
    return {top:mobile?layer('.brand',null):layer('.app-header__topbar'),
      side:layer('.feed-sidebar',matchMedia('(min-width: 901px)').matches?'::before':null),max,offset,
      dock:[dock.offsetWidth,dock.offsetHeight,getComputedStyle(dock).backgroundColor]};
  });
  for(const layer of [faces.top,faces.side]){
    assert.ok(layer.width>0 && layer.height>0,JSON.stringify(layer));
    assert.equal(layer.opacity,'1');
  }
  assert.ok(faces.top.background.includes('linear-gradient'));
  assert.match(faces.top.filter,/blur\((1\.5|22)px\)/);
  assert.match(faces.side.filter,/blur\(1\.5px\)/);
  assert.ok(faces.side.background.includes('linear-gradient'));
  if(width<=900)assert.equal(faces.max,faces.offset);
  if(width<=640)assert.ok(faces.dock[0] && faces.dock[1]);
  fs.writeFileSync(root+'/faces'+width+'.json',JSON.stringify(faces,null,2));
  console.log('faces',width,faces.top.width,faces.top.height,faces.side.width,faces.side.height,faces.offset,faces.dock);
}
async function transitions(page, width, baseline) {
  const search = page.locator('.app-header__search-input');
  if (await search.isVisible()) await search.fill('保留搜索内容');
  const faults = (path,delayMs,fail=false) => page.evaluate(value=>window.perfectlyMock.enqueue(value), {
    method:'GET',path,delayMs,...(fail && {failure:{status:503,message:'验收延迟响应'}})
  });
  const choose = name=>page.locator('.community-nav__item').filter({hasText:name}).click();
  const wait = name=>page.waitForFunction(target=>document.querySelector('.community-hero__title')?.innerText===target && !document.querySelector('main[inert]'),name);
  const cdp = await page.context().newCDPSession(page);
  const heap = async()=>{ await cdp.send('HeapProfiler.collectGarbage'); return (await cdp.send('Runtime.getHeapUsage')).usedSize; };
  const first=await heap();
  await faults('/communities/2',650);
  await page.evaluate(()=>{
    const nodes=[...document.querySelectorAll('.app-header__topbar,.app-header button,.app-header input,.feed-sidebar,.feed-main')].filter(el=>el.offsetWidth && el.offsetHeight);
    const rects=nodes.map(el=>el.getBoundingClientRect());
    window.samples=[];
    const sample=()=>{
      const deviation=nodes.map((el,i)=>{
        if(!el.isConnected)return 10000;
        const rect=el.getBoundingClientRect();
        return Math.max(...['x','y','width','height'].map(k=>k==='height'&&el.matches('.feed-main')?0:Math.abs(rect[k]-rects[i][k])));
      });
      window.samples.push([Math.round(performance.now()),Math.max(...deviation)]);
      window.frame=requestAnimationFrame(sample);
    };
    sample();
  });
  const start=Date.now();
  await choose('胶片俱乐部');
  await page.locator('main[inert]').waitFor({state:'attached'});
  await page.screenshot({path:root+'/switch'+width+'.png'});
  await wait('胶片俱乐部');
  const duration=Date.now()-start;
  const samples=await page.evaluate(()=>{cancelAnimationFrame(window.frame);return window.samples});
  assert.ok(samples.length>=2);
  const max=Math.max(...samples.map(x=>x[1]));
  fs.writeFileSync(root+'/frames'+width+'.json',JSON.stringify(samples));
  assert.ok(max<=1,width+' frame displacement '+max);
  assert.equal((await measure(page)).length,baseline.length);
  await faults('/communities/3',850,true);
  await choose('街角书架'); await choose('城市漫游'); await wait('城市漫游');
  await page.waitForTimeout(950);
  assert.equal(await page.locator('.community-nav__item--active .community-nav__name').innerText(),'城市漫游');
  assert.equal(await page.getByText('验收延迟响应').count(),0);
  if(await search.isVisible()) assert.equal(await search.inputValue(),'保留搜索内容');
  await faults('/communities/2',40,true); await choose('胶片俱乐部');
  await page.locator('main [role=alert]').filter({hasText:'胶片俱乐部'}).waitFor();
  await page.locator('main').getByRole('button',{name:'重试',exact:true}).click();await wait('胶片俱乐部');
  const navigate=async name=>{await choose(name);await wait(name);};
  await navigate('城市漫游');
  const resources=async()=>{
    await page.waitForTimeout(480);
    const state=await page.evaluate(()=>({
      motions:document.getAnimations().filter(animation=>animation.playState==='running').length,
      media:document.querySelectorAll('.feed-shell video,.feed-shell audio,.dc-scene canvas').length,
      requests:performance.getEntriesByType('resource').filter(r=>r.name.includes('/files/')).length,
    }));
    for(const [expression,events] of [['window',['resize']],['document',['visibilitychange']],["document.querySelector('.dc-back')",['load','error']]]){
      const {result}=await cdp.send('Runtime.evaluate',{expression});
      const {listeners}=await cdp.send('DOMDebugger.getEventListeners',{objectId:result.objectId});
      await cdp.send('Runtime.releaseObject',{objectId:result.objectId});
      for(const name of events)state[name]=listeners.filter(item=>item.type===name).length;
    }
    return state;
  };
  const warm=await resources();
  const times=[];
  for(let i=0;i<10;i++){
    const t=Date.now();await navigate('胶片俱乐部');await navigate('城市漫游');times.push(Date.now()-t);
  }
  const settled=await resources();
  console.log('resources',width,JSON.stringify(warm),JSON.stringify(settled));
  assert.deepEqual(settled,warm);
  console.log({width,max,samples:samples.length,duration,first,last:await heap(),times});
}
(async()=>{
  const browser=await chromium.launch();
  try {
    console.log('Chromium',browser.version(),stage);
    for(const width of [375,640,641,768,900,901,1440]){
      const page=await browser.newPage({viewport:{width,height:812}});
      page.setDefaultTimeout(12000);
      await page.goto(base+'/#/pages/feed/index?communityId=1');
      await page.getByRole('button',{name:'登录后加入',exact:true}).click();
      await page.getByLabel('用户名',{exact:true}).fill('demo');
      await page.getByLabel('密码',{exact:true}).fill('demo12345');
      await page.locator('.auth-submit').click();
      await page.locator('.app-header__profile:visible').first().waitFor();
      await page.waitForTimeout(900);
      const result=await measure(page);
      assert.ok(result.length>=5);
      await page.screenshot({path:root+'/'+stage+width+'.png'});
      fs.writeFileSync(root+'/'+stage+width+'.json',JSON.stringify(result,null,2));
      console.log(width,result.length,page.url());
      if(stage!=='before'){
        const reference=JSON.parse(fs.readFileSync(root+'/before'+width+'.json'));
        assert.equal(reference.length,result.length);
        reference.forEach((r,i)=>Object.keys(r).forEach(k=>{
          if(typeof r[k]==='number')assert.ok(Math.abs(result[i][k]-r[k])<=1, width+' '+r.name+' '+k+' '+result[i][k]+' vs '+r[k]);
          else assert.equal(result[i][k],r[k]);
        }));
      }
      if(stage==='after') {
        await glassBounds(page,width);
        if([375,768,1440].includes(width))await transitions(page,width,result);
      }
      await page.close();
    }
  } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
