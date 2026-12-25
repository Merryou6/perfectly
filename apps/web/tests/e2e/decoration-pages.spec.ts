import { test, expect, type Locator, type Page } from "@playwright/test";
import path from "node:path";
import type { DecorationDocument } from "@perfectly/contracts";
import { clickEditor, loginEditor, openCommunityCards, tool } from "./admin-navigation";

const types = {
  "rich-text":"富文本", image:"图片", button:"按钮", divider:"分隔线", carousel:"轮播图",
  "image-text":"图文", intro:"社区简介", videos:"视频展示", links:"链接导航", channel:"频道入口", drive:"云盘入口",
  cover:"社区封面", announcements:"公告", stats:"社区统计", members:"成员列表",
  "post-list":"帖子列表", post:"指定帖子", gallery:"媒体展厅", sections:"分区导航",
  shortcuts:"快捷入口", leaderboard:"排行榜", fields:"自定义字段展示",
};
const button = (panel:Locator, name:string) => panel.getByRole("button", {name, exact:true});
const field = (panel:Locator, name:string) => panel.locator('label.dc-field').filter({has: panel.page().locator('span').and(panel.page().getByText(name,{exact:true}))}).locator('input,textarea,select')
  .or(panel.getByRole('slider',{name,exact:true})).or(panel.getByRole('checkbox',{name,exact:true}));
const add = (page:Page, name:string) => button(page.locator(".dc-library"),name).click();
const current = (page:Page) => page.getByLabel("当前页面", {exact:true});
const canvas = (page:Page) => page.locator(".dc-canvas");
const edit = (page:Page, name:string) => canvas(page).locator('.dc-editable[aria-label="'+name+'"]');
const order = (panel:Locator) => panel.locator("[data-block]").evaluateAll(nodes=>nodes.map(n=>n.getAttribute("data-block")));

async function createPage(page:Page,key:string,name:string,copy=false) {
  await tool(page,"页面与导航");
  const panel=page.locator(".dc-tools");
  await field(panel,"新页面名称").fill(name);
  await field(panel,"页面键（留空自动生成）").fill(key);
  await button(panel,copy?"复制页面":"新建页面").click();
}
async function save(page:Page):Promise<DecorationDocument> {
  await clickEditor(page,"保存草稿");
  await expect(page.locator(".dc-bar")).toContainText("已保存未发布");
  return page.evaluate(()=>JSON.parse(sessionStorage.getItem("perfectly_mock_data_v1")!).decorations[1].state.draft);
}
async function publish(page:Page) {
  await clickEditor(page,"发布");
  await clickEditor(page,"确认发布");
  await expect(page.locator(".dc-bar")).toContainText("线上版本 1");
  await clickEditor(page,"退出装修");
  await page.getByRole("button",{name:"返回社区",exact:true}).click();
}
async function publishImage(page:Page) {
  await clickEditor(page,"退出装修");
  await page.getByRole("button",{name:"返回社区",exact:true}).click();
  await page.locator(".compose-prompt").click();
  await page.locator('input[placeholder="给帖子一个清楚的标题"]').fill("沿河散步照片");
  await page.getByRole("textbox",{name:"正文",exact:true}).fill("路边的指示牌");
  await page.getByLabel("图片",{exact:true}).setInputFiles(path.resolve(__dirname,"../fixtures/sample-image.png"));
  await expect(page.getByText("已上传",{exact:true})).toBeVisible();
  await button(page.locator(".publish-footer"),"发布帖子").click();
  await expect(page.locator(".detail-title")).toContainText("沿河散步照片");
  await page.goBack();
  await openCommunityCards(page);
}
async function configure(props:Locator,type:string) {
  const input=(name:string)=>field(props,name);
  const click=(name:string)=>button(props,name).click();
  switch(type){
    case "rich-text":
      await input("正文").fill("河畔导览");
      await click("插入图片");await click("添加段落");
      await input("段落").fill("从南门出发");await input("粗体").check();break;
    case "image-text":await input("正文").fill("沿河向南");await input("图片位置").selectOption("right");break;
    case "intro":await input("简介（留空使用社区简介）").fill("城市散步指南");break;
    case "videos":await input("每页数量").fill("3");break;
    case "links":await input("展示方式").selectOption("horizontal");break;
    case "channel":case "drive":await input("入口名称").fill(type==="channel"?"进入会客厅":"打开资料库");break;
    case "image":
      await props.getByText("图片或视频",{exact:true}).click();
      await input("素材来源").selectOption("sakura");await input("替代文字").fill("河边樱花");break;
    case "button":await input("按钮名称").fill("回到本页");await input("目标").selectOption("page");await input("页面").selectOption("walk");break;
    case "divider":await input("线宽").fill("3");break;
    case "carousel":await input("轮播间隔（秒）").fill("15");break;
    case "cover":await input("封面高度").fill("212");await input("显示简介").check();break;
    case "announcements":await input("展示方式").selectOption("single");break;
    case "stats":await input("分区数").uncheck();break;
    case "members":await input("显示数量").fill("2");break;
    case "post-list":await input("关键词").fill("漫游记录");await input("每页数量").fill("2");break;
    case "post":await input("指定帖子").selectOption({label:"城市漫游记录 10"});break;
    case "gallery":await input("媒体筛选").selectOption("image");await input("展示方式").selectOption("grid");break;
    case "sections":await input("关联列表").selectOption({label:"河畔帖子列表"});break;
    case "shortcuts":await input("展示方式").selectOption("vertical");break;
    case "leaderboard":await input("选择榜单").selectOption({label:"步行次数榜"});await input("突出前三名").check();break;
    case "fields":await input("常走路线").check();await input("管理员备注").check();break;
  }
}

test.use({viewport:{width:1440,height:900}});
test("22种组件逐项配置、移动、复制、隐藏、删除，保存后核对双端顺序和成员数据", async({page})=>{
  test.setTimeout(120_000);
  await loginEditor(page);await publishImage(page);
  await createPage(page,"walk","沿河散步");
  await clickEditor(page,"设为首页");
  await tool(page,"组件库");
  const props=page.locator(".dc-props");
  const entries=Object.entries(types);
  for (const [type,name] of entries) {
    await test.step("添加并配置"+name,async()=>{
      await add(page,name);
      if (type === "leaderboard") {
        const notice = page.locator(".dc-notice");
        await expect(notice).toContainText("沿河散步 · 排行榜，请选择榜单");
        await expect(notice).not.toContainText("document.pages");
        await notice.getByRole("button", { name: /请选择榜单/ }).click();
        await expect(field(props,"选择榜单")).toBeVisible();
      }
      await field(props,"标题").fill("河畔"+name);
      await field(props,"显示标题").check();
      await configure(props,type);
      await expect(edit(page,name).locator("h2").first()).toHaveText("河畔"+name);
    });
  }
  await expect(page.locator(".dc-notice")).toHaveCount(0);
  const initial=await order(canvas(page));
  expect(initial).toHaveLength(22);
  for(const [,name] of entries){
    await test.step("移动、复制并删除"+name,async()=>{
      const item=edit(page,name);
      const before=await order(canvas(page));
      await item.press((await item.evaluate(el=>!!el.previousElementSibling))?"Alt+ArrowUp":"Alt+ArrowDown");
      expect(await order(canvas(page))).not.toEqual(before);
      await button(item,"复制组件").click();
      await expect(item).toHaveCount(2);
      const duplicate=item.last();
      await expect(duplicate.locator("h2").first()).toHaveText("河畔"+name);
      await button(duplicate,"删除组件").click();
      await expect(item).toHaveCount(1);
    });
  }
  const desktop=await order(canvas(page));
  await clickEditor(page,"手机预览");
  const first=canvas(page).locator(".dc-editable").first();
  await first.press("Alt+ArrowDown");
  const phone=[desktop[1],desktop[0],...desktop.slice(2)];
  expect(await order(canvas(page))).toEqual(phone);
  for(const [,name] of entries){
    await test.step("手机隐藏"+name,async()=>{
      const item=edit(page,name);
      await item.press("Enter");
      await field(props,"手机隐藏").check();
      await expect(item.locator("[data-block]")).toHaveAttribute("data-disabled","true");
    });
  }
  const draft=await save(page);
  const walk=draft.pages.find(p=>p.pageKey==="walk")!;
  expect(walk.order).toEqual(desktop);
  expect(walk.mobile?.order).toEqual(phone);
  expect(Object.keys(walk.mobile?.overrides??{})).toHaveLength(22);
  expect(Object.values(walk.blocks).map(b=>b.type).sort()).toEqual(Object.keys(types).sort());
  await page.reload();
  await expect(current(page)).toHaveValue("walk");
  expect(await order(canvas(page))).toEqual(desktop);
  await clickEditor(page,"手机预览");
  expect(await order(canvas(page))).toEqual(phone);
  await expect(canvas(page).locator("[data-disabled=true]")).toHaveCount(22);
  await page.getByLabel("预览视角").selectOption("member");
  await expect(canvas(page).locator(".dc-page")).toBeVisible();
  await expect(canvas(page).locator("[data-block]")).toHaveCount(0);
  await clickEditor(page,"返回编辑");
  for(const [,name] of entries){
    await edit(page,name).press("Enter");
    await clickEditor(page,"恢复手机继承");
  }
  expect(await order(canvas(page))).toEqual(phone);
  await tool(page,"组件库");await add(page,"分隔线");
  const appended=(await order(canvas(page))).at(-1);
  await clickEditor(page,"平板预览");
  expect(await order(canvas(page))).toEqual([...desktop,appended]);
  await button(edit(page,"分隔线").last(),"删除组件").click();
  await clickEditor(page,"手机预览");
  expect(await order(canvas(page))).toEqual(phone);
  await clickEditor(page,"继承默认顺序");
  expect(await order(canvas(page))).toEqual(desktop);
  await first.press("Alt+ArrowDown");
  await edit(page,"自定义字段展示").press("Enter");
  await field(props,"展示对象").selectOption("member");
  await field(props,"选择成员").selectOption({label:"林晚"});
  const fields=canvas(page).locator(".dc-block-fields");
  await fields.scrollIntoViewIfNeeded();
  await expect(fields).toContainText("河岸到旧站");
  await expect(fields).not.toContainText("管理员备注");
  await field(props,"展示对象").selectOption("self");
  await expect(fields).toContainText("南门环线");
  await expect(fields).toContainText("管理员备注");
  await publish(page);
  const home=page.locator(".dc-page");
  await expect(home.locator("[data-block]")).toHaveCount(22);
  for(const width of [1440,768,640,375,641]){
    await page.setViewportSize({width,height:900});
    await expect.poll(()=>order(home)).toEqual(width<=640 ? phone : desktop);
  }
  const block=(type:string)=>home.locator(".dc-block-"+type);
  await expect(block("rich-text")).toHaveText("河畔富文本河畔导览从南门出发");
  await expect(block("rich-text").locator("img")).toHaveCount(1);
  await expect(block("rich-text").locator("span")).toHaveCSS("font-weight","700");
  await expect(block("image-text")).toContainText("沿河向南");
  await expect(block("intro")).toContainText("城市散步指南");
  await expect(block("links").locator("nav")).toHaveClass(/dc-links-horizontal/);
  await expect(block("channel")).toContainText("进入会客厅");
  await expect(block("drive")).toContainText("打开资料库");
  await expect(block("image").getByAltText("河边樱花")).toBeVisible();
  await expect(block("button").getByText("回到本页")).toBeVisible();
  await expect(block("divider").locator("hr")).toHaveCSS("border-top-width","3px");
  await button(block("carousel"),"暂停轮播").click();
  const slide=block("carousel").locator("img");
  const src=await slide.getAttribute("src");
  await button(block("carousel"),"下一张").click();
  await expect(slide).not.toHaveAttribute("src",src!);
  await expect(block("cover")).toContainText("记录步行经过的街巷。");
  await expect(block("announcements").getByRole("listitem")).toHaveCount(1);
  await expect(block("stats").locator(".dc-stats > div")).toHaveCount(2);
  for(const type of ["members","post-list","post","gallery","leaderboard","fields"]){
    await block(type).scrollIntoViewIfNeeded();
    await expect(block(type).locator(".dc-data")).toHaveAttribute("aria-busy","false");
  }
  await expect(block("members")).toContainText("莫默");
  await expect(block("post-list").locator(".post-card")).toHaveCount(2);
  await expect(block("post")).toContainText("城市漫游记录 10");
  await expect(block("gallery").locator(".dc-list-grid .post-card")).toHaveCount(1);
  await expect(block("gallery")).toContainText("沿河散步照片");
  await expect(block("shortcuts").locator(".dc-links-vertical")).toContainText("社区云盘");
  await expect(block("leaderboard").locator("[data-medal=true]").first()).toContainText("18");
  await expect(block("fields")).toContainText("南门环线");
  await button(block("sections"),"路线推荐").click();
  await expect(block("post-list").locator(".post-card")).toHaveCount(0);
  await expect(block("gallery")).toContainText("沿河散步照片");
});

async function direct(page:Page,params:string) {
  await page.goto("/?entry="+encodeURIComponent(params)+"#/pages/feed/index?communityId=1&"+params);
}

test("页面复制重写自指和绑定，删除修复入口，发布后导航、直达地址和手机回退仍可用",async({page})=>{
  test.setTimeout(90_000);
  await loginEditor(page);
  const tools=page.locator(".dc-tools");
  const props=page.locator(".dc-props");
  await createPage(page,"announcements","旧公告");
  await expect(tools.getByRole("alert")).toContainText("页面键已占用");
  await createPage(page,"discussion","全部讨论");
  await expect(tools.getByRole("alert")).toContainText("页面键已占用");
  await createPage(page,"trail","沿河步道");
  await clickEditor(page,"添加到社区导航");
  await tool(page,"组件库");
  await add(page,"按钮");
  await field(props,"目标").selectOption("page");
  await field(props,"页面").selectOption("trail");
  await field(props,"按钮名称").fill("回到步道");
  await add(page,"帖子列表");
  await add(page,"分区导航");
  await field(props,"关联列表").selectOption({label:"帖子列表"});
  await createPage(page,"archive","",true);
  await expect(field(tools,"页面名称")).toHaveValue("沿河步道副本");
  await field(tools,"页面名称").fill("旧城档案");
  await button(tools,"上移").click();
  await clickEditor(page,"添加到社区导航");
  const copied=await save(page);
  expect(copied.pages.map(p=>p.pageKey)).toEqual(["home","archive","trail"]);
  const [,copy,source]=copied.pages;
  expect(copy.order.some(id=>source.order.includes(id))).toBe(false);
  for (const p of [copy,source]) {
    expect(p.blocks[p.order[0]].props).toMatchObject({target:{type:"page",pageKey:p.pageKey}});
    expect(p.blocks[p.order[2]].props).toMatchObject({targetBlockId:p.order[1]});
  }
  await createPage(page,"lobby","步道导航");
  await clickEditor(page,"设为首页");
  await expect(button(tools,"删除页面")).toBeDisabled();
  await tool(page,"组件库");
  await add(page,"快捷入口");
  await field(props,"展示方式").selectOption("vertical");
  await clickEditor(page,"手机预览");
  await field(props,"手机隐藏").check();
  await clickEditor(page,"桌面预览");
  await add(page,"按钮");
  await field(props,"按钮名称").fill("访问档案");
  await field(props,"目标").selectOption("page");
  await field(props,"页面").selectOption("archive");
  await current(page).selectOption("archive");
  await tool(page,"页面与导航");
  let deletion="";
  page.once("dialog",d=>{deletion=d.message();void d.accept();});
  await clickEditor(page,"删除页面");
  await expect(current(page)).toHaveValue("lobby");
  expect(deletion).toContain("步道导航");
  expect(deletion).toContain("旧城档案");
  const repaired=await save(page);
  const lobby=repaired.pages.find(p=>p.pageKey==="lobby")!;
  expect(lobby.blocks[lobby.order[1]].props).toMatchObject({target:{type:"page",pageKey:"lobby"}});
  expect(repaired.navigation.some(n=>n.target.type==="page" && n.target.pageKey==="archive")).toBe(false);
  await createPage(page,"staff","值班记录");
  await field(tools,"仅管理员可见").check();
  await expect(button(tools,"设为首页")).toBeDisabled();
  await current(page).selectOption("lobby");
  await tools.getByText("社区导航",{exact:true}).click();
  for(const [label,type,value] of [["路线分区","section","随手分享"],["精选记录","post","城市漫游记录 10"],["站外地图","external","https://example.org/map"]]){
    await button(tools,"添加入口").click();
    await tools.getByText("新入口",{exact:true}).click();
    const link=tools.locator("details[open] details[open]").last();
    await field(link,"名称").fill(label);
    await field(link,"目标").selectOption(type);
    if(type==="external")await field(link,"站外地址").fill(value);
    else await field(link,type==="post"?"指定帖子":"分区").selectOption({label:value});
    await link.locator("summary").click();
  }
  await save(page);
  await page.reload();
  await expect(current(page)).toHaveValue("lobby");
  await expect(current(page).locator("option")).toHaveText(["首页","沿河步道","步道导航","值班记录"]);
  await publish(page);
  const home=page.locator(".dc-page");
  const nav=home.locator(".dc-links-vertical");
  await expect(nav).toContainText("沿河步道");
  await expect(nav).not.toContainText("旧城档案");
  await expect(home.locator(".post-card")).toHaveCount(0);
  await button(nav,"沿河步道").click();
  await expect(page).toHaveURL(/pageKey=trail/);
  await expect(button(home,"回到步道")).toBeVisible();
  await button(home,"返回社区主页").click();
  await button(nav,"路线分区").click();
  await expect(page).toHaveURL(/sectionId=1/);
  await expect(button(home,"随手分享")).toHaveAttribute("aria-current","true");
  await button(home,"返回社区主页").click();
  await button(nav,"精选记录").click();
  await expect(page.locator(".detail-title")).toHaveText("城市漫游记录 10");
  await page.goBack();
  await button(nav,"社区频道").click();
  await expect(page).toHaveURL(/pages\/channels\/index/);
  await page.getByRole("button",{name:"返回社区首页",exact:true}).click();
  await page.context().route("https://example.org/map",route=>route.fulfill({body:"map"}));
  const [map]=await Promise.all([page.context().waitForEvent("page"),nav.getByRole("button",{name:/站外地图/}).click()]);
  await expect(map).toHaveURL("https://example.org/map");
  await map.close();
  await direct(page,"pageKey=trail&sectionId=2");
  await expect(button(home,"路线推荐")).toHaveAttribute("aria-current","true");
  await expect(button(home,"回到步道")).toHaveCount(0);
  await direct(page,"pageKey=archive");
  await expect(page.getByText("页面不可用",{exact:true})).toBeVisible();
  await page.getByRole("button",{name:"返回社区主页",exact:true}).click();
  await expect(nav).toContainText("沿河步道");
  await direct(page,"pageKey=announcements");
  await expect(nav).toContainText("沿河步道");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.setViewportSize({width:375,height:812});
  await expect(nav).toHaveCount(0);
  await button(home,"全部讨论").click();
  await expect(home.locator(".post-card").first()).toBeVisible();
  await page.setViewportSize({width:1440,height:900});
  await page.getByRole("button",{name:"退出登录",exact:true}).click();
  await expect(page.getByRole("button",{name:"登录",exact:true})).toBeVisible();
  await direct(page,"pageKey=trail");
  await expect(home).toHaveCount(0);
  await page.getByRole("button",{name:"登录后加入",exact:true}).click();
  await page.getByLabel("用户名",{exact:true}).fill("demo");
  await page.getByLabel("密码",{exact:true}).fill("demo12345");
  await page.locator(".auth-submit").click();
  await expect(button(home,"回到步道")).toBeVisible();
  await direct(page,"pageKey=staff");
  await expect(page.getByText("页面不可用",{exact:true})).toBeVisible();
  await expect(page.getByText("值班记录",{exact:true})).toHaveCount(0);
});
