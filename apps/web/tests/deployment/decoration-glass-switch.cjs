const {chromium,expect}=require('@playwright/test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {classicDecoration}=require('@perfectly/contracts/decoration-policy');
const {contrast,blend}=require('@perfectly/contracts/decoration-colors');

const root=process.env.DECORATION_EVIDENCE || '.local/navigation';
const base=process.env.PERFECTLY_E2E_URL || 'http://127.0.0.1:10087';
const names=['城市漫游','胶片俱乐部','街角书架'];
async function run(){
  fs.mkdirSync(root,{recursive:true});
  process.env.PERFECTLY_LIVE_BASE=base;
  const {login}=require('./decoration-templates.cjs');
  const browser=await chromium.launch();
  try{
    for(const width of [375,768,1440]){
      const page=await browser.newPage({viewport:{width,height:812}});
      const errors=[];
      page.on('pageerror',err=>errors.push(err.message));
      await login(page,'demo');
      await page.evaluate(doc=>{
        const key='perfectly_mock_data_v1';
        const state=JSON.parse(sessionStorage.getItem(key));
        state.viewers['3:1']={membership:{id:109,role:'MEMBER',status:'APPROVED'},joinRequest:null};
        state.decorations={};
        for(const id of [1,2,3]){
          const document=structuredClone(doc);
          document.background.fill='linear';document.background.angle=90;
          document.background.colors=[['#165d51','#165d51','#ff9940','#ff9940'],['#263857','#263857'],['#ffe377','#f37655']][id-1];
          if(id===2)document.background.media={builtin:'map'};
          const current={versionId:id,versionNo:1,document};
          state.decorations[id]={state:{current,currentVersionId:id,revision:1},versions:[current],operations:{}};
        }
        sessionStorage.setItem(key,JSON.stringify(state));
      },classicDecoration());
      await page.reload();
      const choose=async i=>{
        await page.locator('.community-nav__item').filter({hasText:names[i]}).click();
        await expect(page.locator('.community-hero__title')).toHaveText(names[i]);
      };
      const edge=()=>page.locator('.feed-shell').evaluate(el=>el.style.getPropertyValue('--dc-edge-0'));
      await expect.poll(edge).toBe('#99b8b4');
      await page.evaluate(()=>{
        // Delay only the native decoding of B's built-in map. A late event must
        // really fire, even if React already detached the obsolete image.
        const proto=HTMLImageElement.prototype;
        const src=Object.getOwnPropertyDescriptor(proto,'src');
        const set=proto.setAttribute;
        window.arrivals=[];
        function hold(el,value,apply){
          if(!value.includes('b3dccf') || !window.delayMap)return apply(value);
          const fail=window.delayMap==='error';
          for(const event of ['load','error'])el.addEventListener(event,()=>window.arrivals.push([event,el.isConnected]),{once:true});
          setTimeout(()=>{el.loading='eager';apply(fail?'data:image/png;base64,AAAA':value);},900);
        }
        Object.defineProperty(proto,'src',{...src,set(value){hold(this,value,url=>src.set.call(this,url));}});
        proto.setAttribute=function(k,v){if(k==='src')hold(this,v,url=>set.call(this,k,url));else set.call(this,k,v);};
      });
      const target=blend('#f8fafc',blend('#ffe377','#f37655',.0625),.42);
      for(const event of ['load','error']){
        await page.evaluate(mode=>{
          window.delayMap=mode;
          window.framesRead=[];
          const root=document.querySelector('.feed-shell');
          const read=()=>{
            const color=name=>root.style.getPropertyValue('--dc-'+name);
            window.framesRead.push(['edge-0','edge-1','edge-2','edge-3','edge-4','nav-ink','nav-muted','nav-accent','nav-mark'].map(color));
            window.frame=requestAnimationFrame(read);
          };read();
        },event);
        await choose(1);
        await page.waitForFunction(()=>window.framesRead.some(row=>!['#99b8b4','#a0a9b7'].includes(row[0])));
        if(event==='load')await page.screenshot({path:root+'/mid'+width+'.png'});
        await choose(2);
        await page.waitForTimeout(370);
        const color=await edge();
        console.log('target',color,target);
        assert.equal(color,target);
        await page.waitForFunction(mode=>window.arrivals.some(([type,attached])=>type===mode && !attached),event);
        await page.waitForTimeout(240);
        assert.equal(await edge(),color);
        await expect(page.locator('.community-nav__item--active .community-nav__name')).toHaveText(names[2]);
        await expect(page.locator('.community-hero__title')).toHaveText(names[2]);
        const frames=await page.evaluate(()=>{cancelAnimationFrame(window.frame);return window.framesRead});
        const minima=[Infinity,Infinity,Infinity];
        for(const row of frames){
          const [, , , , ,ink,muted,accent,mark]=row;
          for(const [a,b] of [[0,1],[1,2],[0,3],[3,4]])for(const t of [0,.25,.5,.75,1]){
            const bg=blend('#000000',blend(row[a],row[b],t),.94);
            minima[0]=Math.min(minima[0],contrast(ink,bg),contrast(muted,bg));
            minima[1]=Math.min(minima[1],contrast(accent,bg));
            minima[2]=Math.min(minima[2],contrast('#ffffff',accent),contrast(mark,accent));
          }
        }
        console.log(browser.version(),width,event,frames.length,color,minima);
        fs.writeFileSync(root+'/switch-'+width+'-'+event+'.json',JSON.stringify(frames));
        assert.ok(minima[0]>=4.5 && minima[1]>=3 && minima[2]>=4.5);
        await choose(0);await expect.poll(edge).toBe('#99b8b4');
      }
      if(width===1440){
        const cdp=await page.context().newCDPSession(page);
        await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-transparency',value:'reduce'}]});
        const top=page.locator('.app-header__topbar');
        assert.equal(await top.evaluate(el=>getComputedStyle(el,'::before').opacity),'1');
        await page.emulateMedia({forcedColors:'active'});
        await expect(page.locator('.dc-scene')).toHaveCount(0);
        await page.emulateMedia({forcedColors:'none'});
        await expect.poll(edge).toBe('#99b8b4');
        await page.getByRole('button',{name:'退出社区',exact:true}).click();
        await page.getByRole('button',{name:'退出',exact:true}).last().click();
        await expect.poll(edge).toBe('#f8fafc');
        await expect(page.locator('.feed-shell .dc-surface')).toHaveCount(0);
        await choose(2);
      }
      await page.evaluate(()=>window.perfectlyMock.enqueue({method:'GET',path:'/communities/2',delayMs:700}));
      await page.locator('.community-nav__item').filter({hasText:names[1]}).click();
      await page.locator('.app-header__logout').click();
      await expect.poll(edge).toBe('#f8fafc');
      await page.waitForTimeout(820);assert.equal(await edge(),'#f8fafc');
      assert.deepEqual(errors,[]);await page.close();
    }
  }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
