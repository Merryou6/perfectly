import { openAdminPage } from "./admin-navigation";
import { chooseDropdown } from "../dropdown.cjs";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import type { MockScenario } from "../../src/mocks/transport";

async function login(page: Page, username: string) {
  await page.goto("/");
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await page.getByLabel("用户名", { exact: true }).fill(username);
  await page.getByLabel("密码", { exact: true }).fill("demo12345");
  await page.locator(".auth-submit").click();
  await expect(page.getByRole("button", { name: /^个人中心，/ })).toBeVisible();
}

async function fault(page: Page, scenario: MockScenario) {
  await page.evaluate((options) => window.perfectlyMock!.enqueue(options), scenario);
}

function monitor(page: Page) {
  const failures: string[] = [];
  page.on("pageerror", (error) => failures.push(error.message));
  page.on("request", (request) => {
    if (/^\/(api|files|channels|communities)\//.test(new URL(request.url()).pathname)) failures.push(request.url());
  });
  return failures;
}

for (const width of [375, 768, 1440]) {
  test.describe(`社区扩展 ${width}px`, () => {
    test.use({ viewport: { width, height: width === 375 ? 812 : 900 } });

    test("drive uploads and saves real bytes from a post reference", async ({ page, browser }) => {
      console.log(`${browser.browserType().name()} ${browser.version()}, ${width}px`);
      const failures = monitor(page);
      await login(page, "demo");
      await page.getByRole("button", { name: "社区云盘", exact: true }).click();
      const bytes = Buffer.from("River walk map\n");
      const upload = page.getByLabel("上传云盘文件", { exact: true });
      await expect(upload).toBeEnabled();
      await upload.setInputFiles({ name: "route.txt", mimeType: "text/plain", buffer: bytes });
      await expect(page.getByRole("region", { name: "云盘文件" }).getByText("route.txt", { exact: true })).toBeVisible();
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await page.goto("/#/pages/publish/index?communityId=1&sectionId=1");
      await page.getByRole("button", { name: "云盘文件", exact: true }).click();
      await page.getByRole("button", { name: "从社区云盘选择" }).click();
      await page.getByRole("checkbox", { name: "引用 route.txt" }).check();
      await page.getByRole("button", { name: "确认引用" }).click();
      await page.locator('input[placeholder="给帖子一个清楚的标题"]').fill("社区资料下载");
      await page.locator(".publish-footer").getByRole("button", { name: "发布帖子", exact: true }).click();
      const attachments = page.getByRole("region", { name: "帖子附件" });
      await expect(attachments.getByText("route.txt")).toBeVisible();
      const detail = page.url();
      await page.reload();
      const received = page.waitForEvent("download");
      await attachments.getByRole("button", { name: "下载", exact: true }).click();
      const downloaded = await received;
      expect(downloaded.suggestedFilename()).toBe("route.txt");
      expect(await readFile((await downloaded.path())!)).toEqual(bytes);
      if (width === 375) {
        await page.goto("/");
        await page.getByRole("button", { name: "社区云盘", exact: true }).click();
        await page.getByRole("button", { name: "更多 route.txt" }).click();
        await page.getByRole("button", { name: "删除 route.txt" }).click();
        await page.getByText("继续", { exact: true }).click();
        await expect(page.getByText("当前没有文件")).toBeVisible();
        await page.goto(detail);
        await expect(attachments.getByText("云盘文件不可用")).toBeVisible();
        await expect(attachments.getByRole("button", { name: "下载" })).toHaveCount(0);
      }
      expect(failures).toEqual([]);
    });

    test("channel retries failed sends and receives another account after reconnect", async ({ page }) => {
      const failures = monitor(page);
      await login(page, "momo");
      await page.getByRole("button", { name: "社区频道", exact: true }).click();
      await expect(page.getByText("已连接", { exact: true })).toBeVisible();
      await fault(page, { method: "POST", path: "/channels/701/messages", channel: { dropAck: true } });
      await page.getByPlaceholder("发送文字消息").fill("今晚更新路线");
      await page.getByRole("button", { name: "发送", exact: true }).click();
      await expect(page.getByText("消息待重试")).toBeVisible();
      await page.getByRole("button", { name: "重试发送" }).click();
      await expect(page.getByText("今晚更新路线", { exact: true })).toHaveCount(1);
      await fault(page, { method: "GET", path: "/channels/701/events", failure: "network" });
      await expect(page.getByText("正在重连", { exact: true })).toBeVisible();
      await fault(page, { method: "GET", path: "/channels/701/events", channel: { reorderEvents: true } });
      await page.evaluate(() => window.perfectlyMock!.channelPeerMessage(701, "demo", "西桥可以通行"));
      await page.evaluate(() => window.perfectlyMock!.channelPeerMessage(701, "demo", "东桥维修中"));
      const peer = page.locator(".channel-message").filter({ hasText: "西桥可以通行" });
      await expect(peer).toContainText("林晚");
      await expect(peer).toHaveCount(1);
      await expect(page.locator(".channel-message").last()).toContainText("东桥维修中");
      if (width === 375) {
        await peer.hover();
        await peer.getByRole("button", { name: "移除消息" }).click();
        await page.getByText("删除", { exact: true }).click();
        await expect(page.locator(".channel-message").getByText("消息已删除")).toBeVisible();
        await page.getByRole("button", { name: "展开频道列表" }).click();
        await page.getByRole("button", { name: "在文字分组新建频道" }).click();
        await page.getByLabel("频道名称").fill("步行通知");
        await page.getByRole("button", { name: "创建频道", exact: true }).click();
        await expect(page.getByRole("heading", { name: "步行通知" })).toBeVisible();
        await expect(page.getByText("今晚更新路线", { exact: true })).toHaveCount(0);
      }
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      expect(failures).toEqual([]);
    });

    test("失效榜单切回全部榜单保留输入，资料卡提示无效成员", async ({ page }) => {
      await login(page, "demo");
      const path = "/#/pages/customization/index?communityId=1";
      await page.goto(path + "&leaderboardId=9999999");
      await expect(page.getByText("该排行榜暂不可用")).toBeVisible();
      await page.getByLabel("步行次数").fill("0");
      await page.getByRole("button", { name: "查看全部排行榜" }).click();
      await expect(page.getByRole("heading", { name: "步行次数榜" })).toBeVisible();
      await expect(page.getByLabel("步行次数")).toHaveValue("0");
      await page.goto(path + "&userId=0");
      await expect(page.getByRole("alert")).toContainText("成员编号无效");
      await page.goto(path + "&mine=1");
      await expect(page.getByRole("heading", { name: "我的社区资料" })).toHaveCount(1);
      await expect(page.getByLabel("步行次数")).toBeVisible();
    });

    test("community profiles show public fields automatically and rankings use defaults", async ({ page }) => {
      const failures = monitor(page);
      await login(page, "demo");
      await page.getByRole("button", { name: "社区排行榜", exact: true }).click();
      const ranking = page.getByRole("table");
      await expect(ranking.getByRole("row").nth(1)).toContainText("莫默");
      await ranking.getByRole("button", { name: "林晚" }).click();
      await expect(page.getByText("河岸到旧站", { exact: true })).toBeVisible();
      await expect(page.getByText("管理员备注", { exact: true })).toHaveCount(0);
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      if (width === 375) {
        await page.goto("/");
        await page.getByRole("button", { name: "退出登录", exact: true }).click();
        await login(page, "momo");
        await page.getByRole("button", { name: "社区管理", exact: true }).click();
        await openAdminPage(page, "成员资料卡");
        await page.getByRole("button", { name: "新增自定义字段" }).click();
        await page.getByLabel("字段名称").fill("路线积分");
        await page.getByLabel("字段标识").fill("routePoints");
        const permissions = page.getByRole("group", { name: "值编辑权限" });
        await expect(permissions.getByRole("checkbox", { name: "回调", exact: true })).toBeEnabled();
        await chooseDropdown(page.getByRole("combobox", { name: "字段类型", exact: true }), "NUMBER");
        await permissions.getByRole("checkbox", { name: "用户本人", exact: true }).uncheck();
        await permissions.getByRole("checkbox", { name: "回调", exact: true }).check();
        await page.getByLabel("最小值").fill("0");
        await page.getByLabel("默认值").fill("2");
        await page.getByRole("button", { name: "创建字段", exact: true }).click();
        await page.getByRole("button", { name: "编辑 路线积分", exact: true }).click();
        await expect(permissions.getByRole("checkbox", { name: "用户本人", exact: true })).not.toBeChecked();
        await expect(permissions.getByRole("checkbox", { name: "管理员", exact: true })).toBeChecked();
        await expect(permissions.getByRole("checkbox", { name: "回调", exact: true })).toBeChecked();
        await page.getByRole("button", { name: "返回字段列表", exact: true }).click();
        await expect(page.getByRole("button", { name: "资料卡片设置", exact: true })).toHaveCount(0);
        await page.goto("/#/pages/post-detail/index?id=1");
        await page.getByRole("button", { name: "社区资料卡片", exact: true }).click();
        await expect(page.locator(".profile-field-list div").filter({ hasText: "路线积分" }).locator("dd")).toHaveText("2");
        await page.goto("/#/pages/community-admin/index?communityId=1&tab=boards");
        await page.getByRole("button", { name: "新增排行榜", exact: true }).click();
        await page.getByLabel("榜单名称").fill("路线积分榜");
        await page.getByRole("combobox", { name: "排名字段", exact: true }).click();
        await page.getByRole("option", { name: "路线积分", exact: true }).click();
        await page.getByRole("button", { name: "创建排行榜", exact: true }).click();
        await expect(page.getByRole("button", { name: "编辑 路线积分榜", exact: true })).toBeVisible();
        await page.getByRole("button", { name: "查看社区排行榜", exact: true }).click();
        const newBoard = page.locator("section.management-panel").filter({ has: page.getByRole("heading", { name: "路线积分榜" }) });
        await expect(newBoard.getByRole("cell", { name: "2", exact: true })).toHaveCount(2);
      }
      expect(failures).toEqual([]);
    });
  });
}

test.describe("手机云盘与频道", () => {
  test.use({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });

  test("长名称操作、删除对象、目录焦点和搜索范围", async ({ page }) => {
    await login(page, "momo");
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await button("社区云盘").tap();
    const name = "春季活动报名及交通指南".repeat(4) + ".abcdefghijkl";
    const search = page.getByLabel("搜索云盘文件");
    await page.getByLabel("上传云盘文件").setInputFiles({ name, mimeType: "text/plain", buffer: Buffer.from("route") });
    await expect(button("更多 " + name)).toBeVisible();
    await button("清除结束项").tap();
    await expect(page.getByRole("complementary", { name: "上传任务" })).toHaveCount(0);
    const suffix = page.locator(".drive-row__long-name span").last();
    const menu = button("更多 " + name);
    expect((await suffix.boundingBox())!.x + (await suffix.boundingBox())!.width).toBeLessThan((await menu.boundingBox())!.x);
    await menu.tap();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toHaveAccessibleName(name);
    expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    await button("删除 " + name).tap();
    await expect(dialog).toContainText(name);
    await expect(button("取消")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await search.fill("春季");
    await search.press("Enter");
    await expect(page.getByText("搜索结果", { exact: true })).toBeVisible();
    await button("目录导航").tap();
    await expect(button("最近上传")).toBeFocused();
    await button("我的上传").tap();
    await expect(search).toHaveValue("");
    await expect(button("目录导航")).toBeFocused();
  });

  test("浏览历史时保留位置，本人发送后显示最新消息", async ({ page }) => {
    await login(page, "momo");
    await page.getByRole("button", { name: "社区频道" }).tap();
    await expect(page.getByText("已连接", { exact: true })).toBeVisible();
    await page.evaluate(() => {
      for (let i = 1; i <= 19; i++) window.perfectlyMock!.channelPeerMessage(701, "demo", "路线变更 " + i);
    });
    const list = page.locator(".channel-messages");
    await expect(page.getByText("路线变更 19", { exact: true })).toBeInViewport();
    await list.evaluate(node => { node.scrollTop = 0; });
    await expect(page.getByText("路线变更 1", { exact: true })).toBeInViewport();
    await page.evaluate(() => window.perfectlyMock!.channelPeerMessage(701, "demo", "第20次调整"));
    await expect(page.getByText("第20次调整")).toBeAttached();
    await expect(page.getByText("路线变更 1", { exact: true })).toBeInViewport();
    await page.getByLabel("消息正文").fill("收到，明天见");
    await page.getByRole("button", { name: "发送", exact: true }).tap();
    await expect(page.getByText("收到，明天见")).toBeInViewport();
  });
});
