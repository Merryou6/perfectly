import { chooseDropdown } from "../dropdown.cjs";
import { expect, test } from "@playwright/test";
import { openCommunityCards } from "./admin-navigation";

for (const width of [375, 768, 1440]) {
  test(`回调编辑、启停与帖子反馈（${width}px）`, async ({ page, browser }) => {
    console.log(`${browser.browserType().name()} ${browser.version()}, ${width}px`);
    await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => {
      if (/^\/(api|communities|hooks)\//.test(new URL(request.url()).pathname)) errors.push(request.url());
    });
    await page.goto("/");
    await page.getByRole("button", { name: "登录", exact: true }).click();
    await page.getByLabel("用户名", { exact: true }).fill("momo");
    await page.getByLabel("密码", { exact: true }).fill("demo12345");
    await page.locator(".auth-submit").click();
    const management = "/#/pages/community-admin/index?communityId=1&tab=hooks";
    await page.goto(management);
    await page.reload();
    await page.getByRole("button", { name: "新建回调" }).click();
    const editor = page.getByRole("region", { name: "回调编辑器" });
    await editor.getByLabel("回调名称").fill("暂缓开放");
    await chooseDropdown(editor.getByRole("combobox", { name: "触发事件" }), "BEFORE_POST_VIEW");
    const script = editor.locator(".cm-content");
    await expect(script).toBeVisible();
    await editor.getByText("用AI生成脚本").click();
    await editor.getByLabel("描述希望执行的操作").fill("等级不足时拒绝访问");
    await editor.getByRole("button", { name: "生成候选脚本" }).click();
    await expect(editor.locator("pre")).toContainText("user.fields.level");
    await editor.getByText("用AI生成脚本").click();
    await script.click(); await page.keyboard.press("Control+a"); await page.keyboard.insertText("return false");
    await editor.getByRole("button", { name: "保存回调" }).click();
    await expect(editor.getByText("版本 1 · 已停用")).toBeVisible();
    await editor.getByRole("button", { name: "启用回调" }).click();
    await page.getByText("确定", { exact: true }).click();
    await expect(editor.getByText("版本 2 · 已启用")).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.goto("/#/pages/post-detail/index?id=25"); await page.reload();
    await expect(page.getByText("本次操作未通过社区规则", { exact: true })).toBeVisible();
    await page.goto(management); await page.reload();
    await page.getByRole("button", { name: "暂缓开放", exact: true }).click();
    await expect(editor.getByText(/已拦截/).first()).toBeVisible();
    await editor.getByRole("button", { name: "停用回调" }).click();
    await expect(editor.getByText("版本 3 · 已停用")).toBeVisible();
    await editor.getByRole("button", { name: "删除回调" }).click();
    await page.getByText("确定", { exact: true }).click();
    await expect(page.getByText("回调已删除")).toBeVisible();
    await page.getByRole("button", { name: "新建回调" }).click();
    await editor.getByLabel("回调名称").fill("上线欢迎");
    await editor.getByRole("button", { name: "保存回调" }).click();
    await editor.getByRole("button", { name: "启用回调" }).click();
    await page.getByText("确定", { exact: true }).click();
    await expect(editor.getByText("版本 2 · 已启用")).toBeVisible();
    await page.reload();
    await expect(page.locator(".community-broadcast")).toContainText("闪亮登场");
    await expect(page.locator(".community-broadcast")).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test("装修预览只显示帖子，不触发阅读回调，未发布的修改不出现在成员页", async ({ page }) => {
  await page.goto("/");await page.getByRole("button", { name: "登录", exact: true }).click();
  await page.getByLabel("用户名",{exact:true}).fill("momo");await page.getByLabel("密码",{exact:true}).fill("demo12345");await page.locator(".auth-submit").click();
  await openCommunityCards(page);
  const editor=page.locator(".dc-editor");
  await editor.locator(".dc-template").nth(2).getByText("仅外观").click();
  const reads=()=>page.evaluate(()=>JSON.stringify(JSON.parse(sessionStorage.getItem("perfectly_mock_data_v1")!).hookLogs??{}));
  const before=await reads();await editor.getByLabel("预览视角").selectOption("member");
  await editor.locator(".post-card").first().click();
  await expect(editor.locator(".dc-post-preview .detail-title")).toContainText("城市漫游记录 25");
  expect(await reads()).toBe(before);
  await editor.getByText("返回编辑").click();await editor.getByText("保存草稿",{exact:true}).click();
  await expect(editor.locator(".dc-bar")).toContainText("已保存未发布");
  await editor.getByRole("button",{name:"退出装修"}).click();
  await page.getByRole("button",{name:"返回社区",exact:true}).click();
  await expect(page.locator(".dc-classic")).toBeVisible();await expect(page.locator(".dc-city")).toHaveCount(0);
});
