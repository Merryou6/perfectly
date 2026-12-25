import { expect, test } from "@playwright/test";
import { clickEditor, loginEditor, tool } from "./admin-navigation";

test.beforeEach(async ({page}) => {
  await page.setViewportSize({width:1440,height:900});
  await loginEditor(page);
});

test("只读帖子详情复用四种模板，阅读规则生效时不打开正文", async ({page}) => {
  const editor = page.locator(".dc-editor");
  const preview = editor.getByLabel("预览视角");
  const reader = editor.getByRole("region", {name:"帖子详情预览"});
  const logs = () => page.evaluate(() => JSON.stringify(JSON.parse(sessionStorage.getItem("perfectly_mock_data_v1")!).hookLogs ?? {}));
  const before = await logs();
  await tool(page,"帖子样式");
  for (const template of ["classic","media","article","modern"]) {
    await editor.getByRole("combobox",{name:"详情模板"}).selectOption(template);
    await preview.selectOption("member");
    await editor.locator(".post-card").first().click();
    await expect(reader.locator("[data-detail]")).toHaveAttribute("data-detail", template);
    await expect(reader.getByRole("heading")).toHaveText("城市漫游记录 25");
    await expect(reader.locator(".detail-content")).toHaveText("沿着河道走过旧街，记录沿途的店铺与路标。");
    await expect(reader.locator("button")).toHaveCount(1);
    const viewport=await editor.locator(".dc-viewport").boundingBox();
    const surface=await editor.locator(".dc-canvas .dc-surface").boundingBox();
    expect(surface!.height).toBeGreaterThanOrEqual(viewport!.height-1);
    await expect(reader.locator(".dc-floor")).toBeVisible({visible:template==="classic"});
    await reader.getByRole("button",{name:"返回列表"}).click();
    await expect(reader).toHaveCount(0);
    await clickEditor(page,"返回编辑");
  }
  await preview.selectOption("member");
  await expect(editor.locator(".post-card").first()).toBeVisible();
  await page.evaluate(() => window.perfectlyMock!.enqueue({method:"POST", path:"/communities/1/decoration/preview", failure:{status:403,message:"该帖需要执行阅读规则，预览仅显示摘要"}}));
  await editor.locator(".post-card").first().click();
  await expect(reader.getByRole("alert")).toContainText("不会触发阅读回调");
  await expect(reader.locator(".detail-content")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(reader).toHaveCount(0);
  await expect(preview).toHaveValue("member");
  expect(await logs()).toBe(before);
});

test("草稿保存失败可重试，保存中的新输入保留，清除草稿不影响线上版本", async ({page}) => {
  const editor=page.locator(".dc-editor");
  const status=editor.locator(".dc-bar");
  const field=editor.locator(".dc-tools").getByLabel("页面名称", {exact:true});
  await tool(page,"页面与导航");
  await field.fill("城市档案");
  await page.evaluate(() => window.perfectlyMock!.enqueue({method:"PUT",path:"/communities/1/decoration/draft",failure:"network"}));
  await clickEditor(page,"保存草稿");
  await expect(editor.getByRole("alert")).toContainText("网络请求失败");
  await expect(field).toHaveValue("城市档案");
  await page.evaluate(() => window.perfectlyMock!.enqueue({method:"PUT",path:"/communities/1/decoration/draft",delayMs:800}));
  await clickEditor(page,"保存草稿");
  await expect(status).toContainText("保存中");
  await field.fill("沿河散步");
  await expect(editor.locator(".dc-notice")).toContainText("保存期间有新修改");
  await expect(field).toHaveValue("沿河散步");
  await clickEditor(page,"保存草稿");
  await expect(status).toContainText("已保存未发布");
  await page.reload();
  await tool(page,"页面与导航");
  await expect(field).toHaveValue("沿河散步");
  await field.fill("本地改名");
  page.on("dialog", d=>d.accept());
  await clickEditor(page,"放弃本地修改");
  await expect(field).toHaveValue("沿河散步");
  await clickEditor(page,"清除已保存草稿");
  await expect(status).toContainText("线上版本 0");
  await expect(field).toHaveValue("首页");
  await page.reload();
  await expect(status).toContainText("线上版本 0");
  await expect(editor.getByText("清除已保存草稿")).toHaveCount(0);
});
