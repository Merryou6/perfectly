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
(async()=>{
  const browser=await chromium.launch();
  try {
    console.log('Chromium',browser.version(),stage);
    for(const width of [375,768,1440]){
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
      await page.close();
    }
  } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
