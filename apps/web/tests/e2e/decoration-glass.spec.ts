import { test, expect } from "@playwright/test";
import { clickEditor, loginEditor, tool } from "./admin-navigation";
import { classicDecoration } from "@perfectly/contracts/decoration-policy";

test.use({viewport:{width:1440,height:900}});

test("导航染色只改社区图标，一次拖动可撤销，三种模板操作都保留零值",async({page})=>{
  await loginEditor(page);
  const tools=page.locator(".dc-tools");
  const shell=page.locator(".dc-preview-shell");
  const slider=tools.getByRole("slider",{name:"导航染色比例"});
  const color=()=>shell.evaluate(el=>el.style.getPropertyValue("--dc-nav-surface"));
  const theme=async()=>{
    await tool(page,"主题");
    await tools.getByText("阅读与材质",{exact:true}).click();
  };
  await theme();
  await expect(slider).toHaveValue("42");
  await slider.press("ArrowRight");
  await expect(slider).toHaveAttribute("aria-valuetext","43%");
  await tools.getByText("恢复默认",{exact:true}).click();
  const base=await color();
  const primary=await tools.getByLabel("主色十六进制",{exact:true}).inputValue();
  const bg=()=>shell.locator(".dc-surface").evaluate(el=>getComputedStyle(el).backgroundColor);
  const before=await bg();
  const box=(await slider.boundingBox())!;
  await page.mouse.move(box.x+box.width*.42,box.y+box.height/2);
  await page.mouse.down();
  await page.mouse.move(box.x+box.width,box.y+box.height/2,{steps:12});
  await page.mouse.up();
  await expect(slider).toHaveValue("100");
  expect(await color()).toBe(primary);
  await clickEditor(page,"撤销");
  await expect(slider).toHaveValue("42");
  expect(await color()).toEqual(base);
  await clickEditor(page,"重做");
  await expect(slider).toHaveValue("100");
  await slider.fill("0");
  expect(await color()).toBe("#f8fafc");
  expect(await bg()).toBe(before);
  await tool(page,"模板");
  page.on("dialog",dialog=>dialog.accept());
  const city=tools.locator(".dc-template").filter({hasText:"城市漫游"});
  for(const action of ["仅内容编排","仅外观","整套应用"]) {
    await city.getByText(action,{exact:true}).click();
    expect(await color()).toBe("#f8fafc");
  }
  await tool(page,"背景装饰");
  await tools.getByText("恢复模板背景").click();
  await theme();
  await expect(slider).toHaveValue("0");
  await tools.getByText("恢复模板主题").click();
  await expect(slider).toHaveValue("42");
  await slider.fill("70");
  await expect(page.locator(".dc-props")).toContainText("导航染色比例 42% → 70%");
  await clickEditor(page,"保存草稿");
  await expect(page.locator(".dc-bar")).toContainText("已保存未发布");
  await page.reload();await theme();
  await expect(slider).toHaveValue("70");
  await page.getByLabel("预览视角").selectOption("guest");
  await expect(shell.locator(".dc-guest")).toBeVisible();
  expect(await color()).toBe("#f8fafc");
  await expect(slider).toHaveCount(0);
});

test("顶部玻璃和白色侧栏保持中性，社区图标随选中项切换",async({page})=>{
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.goto("/");
  await page.getByRole("button",{name:"登录",exact:true}).click();
  await page.getByLabel("用户名",{exact:true}).fill("demo");
  await page.getByLabel("密码",{exact:true}).fill("demo12345");
  await page.locator(".auth-submit").click();
  await page.locator(".community-hero__title").waitFor();
  const d=classicDecoration();
  await page.evaluate(doc=>{
    const key="perfectly_mock_data_v1";
    const state=JSON.parse(sessionStorage.getItem(key)!);
    state.decorations={};
    for(const id of [1,2]){
      const document=structuredClone(doc);
      document.background.fill="linear";
      document.background.angle=90;
      document.background.colors=id===1?["#165d51","#165d51","#ff9940","#ff9940"]:["#263857","#203957"];
      document.theme.primary=id===1?"#164760":"#a72e54";
      document.theme.navigationTintPercent=100;
      const current={versionId:id,versionNo:1,document};
      state.decorations[id]={state:{current,currentVersionId:id,revision:1},versions:[current],operations:{}};
    }
    sessionStorage.setItem(key,JSON.stringify(state));
  },d);
  await page.reload();
  const shell=page.locator(".feed-shell");
  const side=page.locator(".feed-sidebar");
  const tint=()=>shell.evaluate(el=>el.style.getPropertyValue("--dc-nav-surface"));
  const face=(selector:string)=>page.locator(selector).evaluate(el=>{
    const css=getComputedStyle(el,"::before");
    return {color:css.backgroundColor,filter:css.backdropFilter,shadow:css.boxShadow};
  });
  await expect(page.locator(".community-hero__title")).toHaveText("城市漫游");
  await expect.poll(tint).toBe("#164760");
  const header=await face(".app-header__topbar");
  expect(header.filter).toContain("blur(");
  expect(header.shadow).toContain("inset");
  expect(header.color).toMatch(/^rgba\(255, 255, 255, 0\./);
  const mark=page.locator(".community-nav__item--active .community-nav__mark");
  await expect(mark).toHaveCSS("background-color","rgb(22, 71, 96)");
  await expect(side).toHaveCSS("background-color","rgb(255, 255, 255)");
  await expect(side).toHaveCSS("backdrop-filter","none");
  const panel=page.locator(".dc-intro");
  await expect(panel).toBeVisible();
  expect((await side.boundingBox())!.y).toBeCloseTo((await panel.boundingBox())!.y,0);
  await expect(side).toHaveCSS("box-shadow",await panel.evaluate(el=>getComputedStyle(el).boxShadow));
  const choose=async(name:string)=>{
    await page.locator(".community-nav__item").filter({hasText:name}).click();
    await expect(page.locator(".community-hero__title")).toHaveText(name);
  };
  await page.setViewportSize({width:768,height:900});
  await expect(side).toHaveCSS("position","static");
  expect(await face(".app-header__topbar")).toEqual(header);
  await page.setViewportSize({width:375,height:812});
  const brand=page.locator(".brand");
  await expect(brand).toHaveCSS("background-color",header.color);
  await expect(brand).toHaveCSS("backdrop-filter",/blur\(/);
  await expect(page.locator(".app-header__mob-dock")).toHaveCSS("backdrop-filter",/blur\(/);
  const dock=page.locator(".app-header__publish");
  await expect(dock).toHaveCSS("backdrop-filter",/blur\(/);
  const buttonColor=await dock.evaluate(el=>getComputedStyle(el).backgroundColor);
  await choose("胶片俱乐部");
  await expect.poll(tint).toBe("#a72e54");
  await expect(mark).toHaveCSS("background-color","rgb(167, 46, 84)");
  await expect(brand).toHaveCSS("background-color",header.color);
  await expect(side).toHaveCSS("background-color","rgb(255, 255, 255)");
  expect(await dock.evaluate(el=>getComputedStyle(el).backgroundColor)).toBe(buttonColor);
  await page.locator(".app-header__logout").click();
  await expect.poll(()=>shell.evaluate(el=>el.style.getPropertyValue("--dc-nav-surface"))).toBe("#f8fafc");
});

test("未选中社区的描述随悬停展开和收起，减少动态效果时直接切换",async({page})=>{
  await page.emulateMedia({reducedMotion:"no-preference"});
  await page.goto("/");
  const item=page.locator(".community-nav__item").filter({hasText:"胶片俱乐部"});
  const meta=item.locator(".community-nav__meta");
  await expect(meta).toHaveCSS("max-height","0px");
  const heights=item.evaluate(el=>new Promise<number[]>(resolve=>{
    const samples:number[]=[];
    const start=performance.now();
    const sample=()=>{
      samples.push(el.getBoundingClientRect().height);
      if(performance.now()-start<480)requestAnimationFrame(sample);
      else resolve(samples);
    };
    sample();
  }));
  await item.hover();
  await expect(meta).toHaveCSS("opacity","1");
  const samples=await heights;
  const start=samples[0],end=samples.at(-1)!;
  expect(end).toBeGreaterThan(start);
  expect(samples.some(height=>height>start+.3 && height<end-.3)).toBe(true);
  await page.locator(".brand").hover();
  await expect(meta).toHaveCSS("max-height","0px");
  await expect(meta).toHaveCSS("visibility","hidden");
  await page.emulateMedia({reducedMotion:"reduce"});
  await item.hover();
  await expect(meta).toHaveCSS("opacity","1");
  await expect(meta).toHaveCSS("transition-property","none");
});
