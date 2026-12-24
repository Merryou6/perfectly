import { chooseDropdown } from "../dropdown.cjs";
import { expect, test } from "@playwright/test";
import { openCommunityCards } from "./admin-navigation";

for (const width of [375, 768, 1440]) {
  test(`回调试运行、启停与帖子反馈（${width}px）`, async ({ page, browser }) => {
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
    await chooseDropdown(editor.getByRole("combobox", { name: "事件类型" }), "post.beforeView");
    const script = editor.getByLabel("回调脚本");
    if (width === 375) {
      await script.fill("log {{post.id}}\nlog {{post.body}}");
      await editor.getByRole("button", { name: "校验脚本" }).click();
      await expect(editor.getByRole("alert")).toContainText("PARAMETER");
      await editor.getByRole("button", { name: "第 2 行" }).click();
      await expect(script).toBeFocused();
      expect(await script.evaluate((node: HTMLTextAreaElement) => node.value.slice(node.selectionStart, node.selectionEnd))).toBe("log {{post.body}}");
    }
    await editor.getByText("自然语言生成回调", { exact: true }).click();
    await editor.getByLabel("生成要求").fill("拒绝进入帖子 25");
    await editor.getByRole("button", { name: "生成建议" }).click();
    const suggestion = editor.getByRole("region", { name: "生成建议" });
    await expect(suggestion).toContainText("post.id");
    await expect(page.getByRole("region", { name: "回调列表" }).getByText("当前社区还没有回调。")).toBeVisible();
    await suggestion.getByRole("button", { name: "填入编辑器" }).click();
    await editor.getByRole("button", { name: "试运行" }).click();
    await expect(editor.getByRole("region", { name: "试运行结果" })).toContainText("拒绝访问");
    await editor.getByRole("button", { name: "保存回调" }).click();
    await expect(editor.getByRole("heading", { name: /v1 · 已停用/ })).toBeVisible();
    if (width === 375) {
      await page.evaluate(() => {
        const state = JSON.parse(sessionStorage.getItem("perfectly_mock_data_v1") ?? "null");
        const hook = state?.hooks?.find(({ name }: { name: string }) => name === "暂缓开放");
        window.perfectlyMock!.enqueue({
          method: "PUT", path: `/communities/1/hooks/${hook.id}/enabled`, failure: { status: 503, message: "启用暂时失败" },
        });
      });
      await editor.getByRole("button", { name: "启用回调" }).click();
      await page.getByText("确认启用", { exact: true }).click();
      await expect(editor.getByRole("alert")).toContainText("启用暂时失败");
      await expect(editor.getByRole("heading", { name: /v1 · 已停用/ })).toBeVisible();
    }
    await editor.getByRole("button", { name: "启用回调" }).click();
    await page.getByText("确认启用", { exact: true }).click();
    await expect(editor.getByRole("heading", { name: /v1 · 已启用/ })).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.goto("/#/pages/post-detail/index?id=25");
    await page.reload();
    await expect(page.getByText("帖子访问被拒绝", { exact: true })).toBeVisible();
    await expect(page.getByText("社区暂时限制了此帖子访问", { exact: true })).toBeVisible();
    await page.goto(management);
    await page.reload();
    const logs = page.getByRole("region", { name: "回调日志" });
    await expect(logs.getByText(/暂缓开放 · 业务事件 · 成功/).first()).toBeVisible();
    await page.getByRole("button", { name: "暂缓开放", exact: true }).click();
    await editor.getByRole("button", { name: "停用回调" }).click();
    await expect(editor.getByRole("heading", { name: /v1 · 已停用/ })).toBeVisible();
    if (width === 375) {
      await editor.getByLabel("超时（ms）").fill("1");
      await editor.getByRole("button", { name: "试运行" }).click();
      await expect(editor.getByRole("region", { name: "试运行结果" })).toContainText("超时");
      await chooseDropdown(logs.getByRole("combobox", { name: "日志状态" }), "TIMEOUT");
      await expect(logs.getByText(/试运行 · 超时/)).toBeVisible();
      await editor.getByRole("button", { name: "保存回调" }).click();
      await expect(editor.getByRole("heading", { name: /v2 · 已停用/ })).toBeVisible();
      await editor.getByRole("button", { name: "启用回调" }).click();
      await page.getByText("确认启用", { exact: true }).click();
      await expect(editor.getByRole("heading", { name: /v2 · 已启用/ })).toBeVisible();
    }
    await page.goto("/#/pages/post-detail/index?id=25");
    await page.reload();
    await expect(page.locator(".detail-title")).toHaveText("城市漫游记录 25");
    expect(errors).toEqual([]);
  });
}

test("数据卡动作生成后可预览，发布前访客页面没有该数据卡", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await page.getByLabel("用户名", { exact: true }).fill("momo");
  await page.getByLabel("密码", { exact: true }).fill("demo12345");
  await page.locator(".auth-submit").click();
  await openCommunityCards(page);
  await page.getByRole("button", { name: "数据卡", exact: true }).click();
  const card = page.locator(".editor-card").last();
  await card.getByText("自然语言生成动作", { exact: true }).click();
  await card.getByLabel("生成要求").fill("打开帖子详情");
  await card.getByRole("button", { name: "生成建议" }).click();
  const draft = card.getByRole("region", { name: "生成建议" });
  await expect(draft).toContainText("公开帖子 ID");
  const action = card.getByRole("combobox", { name: "数据卡动作" });
  await expect(action).toHaveText("无动作");
  await draft.getByRole("button", { name: "填入编辑器" }).click();
  await expect(action).toHaveText("打开帖子详情");
  const preview = page.getByRole("region", { name: "帖子数据" });
  await preview.getByRole("button", { name: "城市漫游记录 25" }).click();
  await expect(preview.getByText("预览动作 · 打开帖子详情", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "保存草稿" }).click();
  await expect(page.getByText("草稿已保存", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "返回社区", exact: true }).click();
  await expect(preview).toHaveCount(0);
});
