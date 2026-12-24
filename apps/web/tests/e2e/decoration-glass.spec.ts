import { test, expect } from "@playwright/test";
import { clickEditor, loginEditor, tool } from "./admin-navigation";
import { classicDecoration } from "@perfectly/contracts/decoration-policy";

test.use({viewport:{width:1440,height:900}});

test("导航染色只改两栏，一次拖动可撤销，三种模板操作都保留零值",async({page})=>{
  await loginEditor(page);
  const tools=page.locator(".dc-tools");
  const shell=page.locator(".dc-preview-shell");
  const slider=tools.getByRole("slider",{name:"导航染色比例"});
  const edge=()=>shell.evaluate(el=>el.style.getPropertyValue("--dc-edge-0"));
  const theme=async()=>{
    await tool(page,"主题");
    await tools.getByText("阅读与材质",{exact:true}).click();
  };
  await theme();
  await expect(slider).toHaveValue("42");
  await slider.press("ArrowRight");
  await expect(slider).toHaveAttribute("aria-valuetext","43%");
  await tools.getByText("恢复默认",{exact:true}).click();
  const base=await edge();
  const bg=()=>shell.locator(".dc-surface").evaluate(el=>getComputedStyle(el).backgroundColor);
  const before=await bg();
  const box=(await slider.boundingBox())!;
  await page.mouse.move(box.x+box.width*.42,box.y+box.height/2);
  await page.mouse.down();
  await page.mouse.move(box.x+box.width,box.y+box.height/2,{steps:12});
  await page.mouse.up();
  await expect(slider).toHaveValue("100");
  await clickEditor(page,"撤销");
  await expect(slider).toHaveValue("42");
  expect(await edge()).toEqual(base);
  await clickEditor(page,"重做");
  await expect(slider).toHaveValue("100");
  await slider.fill("0");
  expect(await edge()).toBe("#f8fafc");
  expect(await bg()).toBe(before);
  await tool(page,"模板");
  page.on("dialog",dialog=>dialog.accept());
  const city=tools.locator(".dc-template").filter({hasText:"城市漫游"});
  for(const action of ["仅内容编排","仅外观","整套应用"]) {
    await city.getByText(action,{exact:true}).click();
    expect(await edge()).toBe("#f8fafc");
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
  expect(await edge()).toBe("#f8fafc");
  await expect(slider).toHaveCount(0);
});

test("发布的渐变与主色分离，手机底部不染色，减少动效时切换及退出清除旧色",async({page})=>{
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
      const current={versionId:id,versionNo:1,document};
      state.decorations[id]={state:{current,currentVersionId:id,revision:1},versions:[current],operations:{}};
    }
    sessionStorage.setItem(key,JSON.stringify(state));
  },d);
  await page.reload();
  const shell=page.locator(".feed-shell");
  const colors=()=>shell.evaluate(el=>[0,1,2,3,4].map(i=>el.style.getPropertyValue("--dc-edge-"+i)));
  await expect(page.locator(".community-hero__title")).toHaveText("城市漫游");
  await expect.poll(async()=>(await colors())[0]).toBe("#99b8b4");
  const first=await colors();
  expect(first[0]).toEqual(first[4]);
  expect(first[2]).not.toEqual(first[0]);
  const choose=async(name:string)=>{
    await page.locator(".community-nav__item").filter({hasText:name}).click();
    await expect(page.locator(".community-hero__title")).toHaveText(name);
  };
  await page.setViewportSize({width:375,height:812});
  const dock=page.locator(".app-header__publish");
  await expect(dock).toHaveCSS("background-color","rgb(36, 93, 168)");
  const buttonColor=await dock.evaluate(el=>getComputedStyle(el).backgroundColor);
  await choose("胶片俱乐部");
  expect((await colors())[0]).not.toBe(first[0]);
  expect(await dock.evaluate(el=>getComputedStyle(el).backgroundColor)).toBe(buttonColor);
  await page.locator(".app-header__logout").click();
  await expect.poll(async()=>(await colors())[0]).toBe("#f8fafc");
});
