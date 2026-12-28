import { openAdminPage } from "./admin-navigation";
import { chooseDropdown, openDropdown } from "../dropdown.cjs";
import { expect, test, type Page } from "@playwright/test";
import type { MockScenario } from "../../src/mocks/transport";

async function login(page: Page, username: string) {
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await page.getByLabel("用户名", { exact: true }).fill(username);
  await page.getByLabel("密码", { exact: true }).fill("demo12345");
  await page.locator(".auth-submit").click();
  await expect(page.getByRole("button", { name: /^个人中心，/ })).toBeVisible();
}

async function fault(page: Page, scenario: MockScenario) {
  await page.evaluate((options) => window.perfectlyMock!.enqueue(options), scenario);
}

for (const width of [375, 768, 1440]) {
  test(`community settings, section rules and labels at ${width}px`, async ({ page, browser }) => {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
    const outbound: string[] = [];
    await page.route((url) => url.pathname.startsWith("/api/") || url.port === "3000", (route) => {
      outbound.push(route.request().url());
      return route.abort();
    });
    page.on("pageerror", (error) => outbound.push(error.message));
    console.log(`${browser.browserType().name()} ${browser.version()}, ${width}px`);
    await page.goto("/");
    await login(page, "momo");
    await page.getByRole("button", { name: "社区管理", exact: true }).click();
    const main = page.locator(".admin-shell");
    await expect(main.getByRole("heading", { name: "内容审核" })).toBeVisible();
    const community = main.getByLabel("当前社区");
    const menu = await openDropdown(community);
    await expect(menu.getByRole("option", { name: "胶片俱乐部" })).toHaveCount(0);
    await community.press("Escape");
    await openAdminPage(page, "社区资料");
    await main.getByLabel("社区简介").fill("管理端保存的社区简介");
    await fault(page, { method: "PATCH", path: "/management/communities/1", delayMs: 300, failure: "network" });
    await main.getByRole("button", { name: "保存社区资料" }).click();
    await expect(main.getByRole("alert")).toContainText("网络请求失败");
    await expect(main.getByLabel("社区简介")).toHaveValue("管理端保存的社区简介");
    await main.getByRole("button", { name: "保存社区资料" }).click();
    await expect(main.getByText("已保存", { exact: true })).toBeVisible();

    await openAdminPage(page, "分区与发帖规则");
    await expect(main.getByRole("listitem").filter({ hasText: "随手分享" })).toContainText("全部类型");
    await main.getByRole("button", { name: "编辑分区 随手分享" }).click();
    await expect(main.getByLabel("排序", { exact: true })).toHaveCount(0);
    await expect(main.getByRole("button", { name: /规则生效时间/ })).toHaveCount(0);
    await expect(main.getByText(/保存后立即生效/)).toBeVisible();
    await expect(main.getByRole("checkbox", { name: /^(标题|正文|附件|标签)必填$/ })).toHaveCount(0);
    await main.getByLabel("此分区强制人工审核").check();
    await main.getByRole("button", { name: "保存分区" }).click();
    const rows = main.getByRole("list", { name: "分区顺序" }).getByRole("listitem");
    await expect(rows.first()).toContainText("随手分享");
    await expect(rows.first()).toContainText("全部类型");
    const handle = main.getByRole("button", { name: "调整分区顺序 路线推荐" });
    if (width === 768) {
      await handle.press("ArrowUp");
      await expect(handle).toBeFocused();
      await fault(page, { method: "PATCH", path: "/communities/1/sections/order", failure: "network" });
      await main.getByRole("button", { name: "保存顺序" }).click();
      await expect(main.getByRole("alert")).toContainText("网络请求失败");
      await expect(rows.first()).toContainText("路线推荐");
    } else {
      const from = (await handle.boundingBox())!;
      const target = (await rows.first().boundingBox())!;
      const x = Math.round(from.x + from.width / 2);
      const y = Math.round(from.y + from.height / 2);
      const top = Math.round(target.y + target.height / 4);
      if (width === 375) {
        const cdp = await page.context().newCDPSession(page);
        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: top }] });
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await cdp.detach();
      } else {
        const list = main.getByRole("list", { name: "分区顺序" });
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x, top, { steps: 8 });
        await expect(list).toHaveAttribute("data-slot", "true");
        await expect(rows.nth(1)).toHaveAttribute("data-dragging", "true");
        await expect(rows.first()).toHaveCSS("transition-property", "transform");
        await expect.poll(async () => (await rows.first().boundingBox())!.y).toBeGreaterThan(target.y + target.height / 2);
        await page.mouse.move(x, y, { steps: 8 });
        await expect(list).not.toHaveAttribute("data-slot", "true");
        await expect.poll(async () => Math.round((await rows.first().boundingBox())!.y)).toBe(Math.round(target.y));
        await page.mouse.move(x, top, { steps: 8 });
        await page.mouse.up();
      }
    }
    await expect(rows.first()).toContainText("路线推荐");
    await main.getByRole("button", { name: "保存顺序" }).click();
    await expect(main.getByRole("status")).toContainText("分区顺序已保存");
    if (width === 768) {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await handle.press("ArrowDown");
      await expect(rows.first()).toContainText("随手分享");
      expect(await rows.first().evaluate(row => row.getAnimations().length)).toBe(0);
      await main.getByRole("button", { name: "取消排序" }).click();
      await expect(rows.first()).toContainText("路线推荐");
    }
    await main.getByRole("button", { name: "标签", exact: true }).click();
    await main.getByRole("button", { name: "编辑标签 步行", exact: true }).click();
    await main.getByLabel("标签名称").fill("步行记录");
    await main.getByRole("button", { name: "保存标签", exact: true }).click();
    await expect(main.getByRole("button", { name: "编辑标签 步行记录", exact: true })).toBeVisible();
    await openAdminPage(page, "操作记录");
    await expect(main.getByText("保存标签 · 步行记录")).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await main.getByRole("button", { name: "返回" }).click();
    await expect(page.locator(".community-hero__description")).toHaveText("管理端保存的社区简介");
    await expect(page.getByRole("button", { name: "随手分享", exact: true })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "社区分区" }).getByRole("button").nth(1)).toHaveText("路线推荐");
    await page.locator(".compose-prompt").click();
    await expect(page.getByText("标题必填，正文和附件至少填写一项。")).toBeVisible();
    const sections = await openDropdown(page.getByRole("combobox", { name: "分区", exact: true }));
    await sections.getByRole("option", { name: "随手分享", exact: true }).click();
    await expect(page.getByText("提交后须审核通过才会公开。")).toBeVisible();
    expect(outbound).toEqual([]);
  });
}

test("community scope and join request actions are checked in the browser", async ({ page }) => {
  await page.goto("/");
  await login(page, "demo");
  await page.goto("/#/pages/community-admin/index?communityId=1");
  await expect(page.getByText("没有此社区的管理权限")).toBeVisible();
  await chooseDropdown(page.getByRole("combobox", { name: "当前社区", exact: true }), "2");
  await openAdminPage(page, "加入申请");
  await page.getByRole("button", { name: "批准", exact: true }).click();
  await page.getByLabel("审批说明 pending").fill("符合加入条件");
  await fault(page, { method: "POST", path: "/management/communities/2/join-requests/201/review", failure: "timeout" });
  await page.getByRole("button", { name: "确认批准" }).click();
  await expect(page.getByRole("alert")).toContainText("请求超时");
  await expect(page.getByLabel("审批说明 pending")).toHaveValue("符合加入条件");
  await page.getByRole("button", { name: "确认批准" }).click();
  await expect(page.getByText("暂无符合条件的申请")).toBeVisible();
  await openAdminPage(page, "成员管理");
  const member = page.getByRole("listitem").filter({ hasText: "@pending" });
  await expect(member).toContainText("已批准");
  await member.getByRole("button", { name: "限制发帖" }).click();
  await member.getByLabel("处理原因 pending").fill("限制测试");
  await member.getByRole("button", { name: "确认限制发帖" }).click();
  await expect(member).toContainText("已限制发帖");
  await member.getByRole("button", { name: "移出社区" }).click();
  await member.getByLabel("处理原因 pending").fill("移除测试");
  await member.getByRole("button", { name: "确认移出社区" }).click();
  await page.getByText("移出", { exact: true }).click();
  await expect(member).toContainText("已退出或移除");
});

test("手机审核返回保留筛选、目标和原因，继续编辑保留社区资料", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await login(page, "momo");
  await page.getByRole("button", { name: "社区管理" }).click();
  const queue = page.getByRole("region", { name: "审核队列" });
  await chooseDropdown(queue.getByRole("combobox", { name: "内容状态" }), "PUBLISHED");
  await chooseDropdown(queue.getByRole("combobox", { name: "内容类型" }), "POST");
  const row = queue.getByRole("button", { name: /^查看帖子/ }).first();
  const target = await row.getAttribute("aria-label");
  await row.click();
  await expect(queue).toBeHidden();
  await page.getByLabel("处置原因").fill("核实后再处理");
  await page.getByRole("button", { name: "返回列表" }).click();
  await expect(queue.getByRole("combobox", { name: "内容状态" })).toHaveText("已发布");
  await openAdminPage(page, "社区资料");
  await page.getByLabel("社区简介").fill("保留编辑内容");
  await openAdminPage(page, "内容审核");
  const dialog = page.getByRole("dialog", { name: "放弃未保存的更改？" });
  await expect(dialog.getByRole("button", { name: "继续编辑" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByLabel("社区简介")).toHaveValue("保留编辑内容");
  await openAdminPage(page, "内容审核");
  await page.getByText("放弃更改", { exact: true }).click();
  await expect(queue.getByRole("combobox", { name: "内容类型" })).toHaveText("帖子");
  await expect(row).toHaveAttribute("aria-label", target!);
  await row.click();
  await expect(page.getByLabel("处置原因")).toHaveValue("核实后再处理");
});

test("低高度侧栏可用键盘访问，旧工具页回到审核，文件审核可直达", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 540 });
  await page.goto("/");
  await login(page, "momo");
  await page.getByRole("button", { name: "社区管理" }).click();
  const nav = page.getByRole("navigation", { name: "社区管理导航" });
  await expect(nav).toHaveCSS("scrollbar-width", "none");
  await expect(nav.getByRole("button", { name: "频道与云盘" })).toHaveCount(0);
  const entries = nav.getByRole("button");
  await entries.first().focus();
  for (let i = 1; i < await entries.count(); i++) await page.keyboard.press("Tab");
  await expect(entries.last()).toBeFocused();
  await expect(entries.last()).toBeInViewport({ ratio: 0.95 });
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "操作记录" })).toBeVisible();
  await openAdminPage(page, "社区装修");
  await expect(page.getByRole("dialog", { name: "社区装修", exact: true }).getByRole("button", { name: "保存草稿" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "目标页面" })).toHaveCount(0);
  await page.goto("about:blank");
  await page.goto("/#/pages/community-admin/index?communityId=1&tab=tools");
  await expect(page).toHaveURL(/tab=moderation$/);
  await expect(page.getByRole("heading", { name: "内容审核" })).toBeVisible();
  await page.goto("about:blank");
  await page.goto("/#/pages/community-admin/index?communityId=1&tab=moderation&type=FILE");
  await expect(page.getByRole("combobox", { name: "内容类型" })).toHaveText("文件");
});

test("手机成员详情可以返回列表并直达本人字段", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await login(page, "momo");
  await page.getByRole("button", { name: "社区管理" }).click();
  await openAdminPage(page, "成员管理");
  const member = page.getByRole("button", { name: "管理成员 demo" });
  await member.click();
  await expect(page.getByLabel("用户名或昵称")).toBeHidden();
  await expect(page.getByRole("button", { name: "限制发帖" })).toBeVisible();
  await page.getByRole("button", { name: "返回成员列表" }).click();
  await expect(member).toBeFocused();
  await member.click();
  await page.getByRole("button", { name: "编辑成员资料" }).click();
  await expect(page.getByRole("heading", { name: /@demo/ })).toBeVisible();
  await expect(page.getByLabel("成员用户名")).toBeHidden();
  await expect(page.getByText("私有", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "切换成员" }).click();
  await expect(page.getByLabel("成员用户名")).toHaveValue("demo");
  await expect(page.getByRole("combobox", { name: "选择成员" })).toContainText("@demo");
  await page.getByRole("button", { name: "返回成员管理" }).click();
  await expect(page.getByLabel("用户名或昵称")).toHaveValue("demo");
});

test("审核版本冲突要求重新读取，取消隐藏保留原因", async ({ page }) => {
  await page.goto("/");
  await login(page, "momo");
  await page.getByRole("button", { name: "社区管理" }).click();
  const detail = page.getByRole("region", { name: "审核详情" });
  const reason = detail.getByLabel("处置原因");
  const pass = detail.getByRole("button", { name: "通过", exact: true });
  const target = await page.getByRole("button", { name: /^查看帖子/ }).first().getAttribute("aria-label");
  await reason.fill("需要核实");
  await detail.getByRole("button", { name: "隐藏", exact: true }).click();
  await page.getByText("取消", { exact: true }).click();
  await expect(reason).toHaveValue("需要核实");
  await fault(page, { method: "POST", path: "/management/moderation/posts/" + target?.match(/\d+/)?.[0] + "/review",
    failure: { status: 409, message: "版本不一致" } });
  await pass.click();
  await expect(detail.getByRole("alert")).toContainText("重新读取");
  await expect(pass).toBeDisabled();
  await detail.getByRole("button", { name: "重新读取最新结果" }).click();
  await expect(pass).toBeEnabled();
  await expect(detail.getByRole("alert")).toHaveCount(0);
  await expect(reason).toHaveValue("需要核实");
});

test("跨页审核保留滚动位置，隐藏后可以恢复公开", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await login(page, "momo");
  await page.getByRole("button", { name: "社区管理" }).click();
  const queue = page.getByRole("region", { name: "审核队列" });
  const status = queue.getByRole("combobox", { name: "内容状态" });
  await chooseDropdown(status, "PUBLISHED");
  await queue.getByRole("button", { name: "下一页" }).click();
  await expect(queue).toContainText("第 2 页");
  const row = queue.getByRole("listitem").nth(8).getByRole("button");
  const label = await row.getAttribute("aria-label");
  await row.click();
  const position = () => queue.locator(".review-results").evaluate(el => el.scrollTop);
  await expect.poll(position).toBeGreaterThan(0);
  const top = await position();
  const detail = page.getByRole("region", { name: "审核详情" });
  await detail.getByLabel("处置原因").fill("暂时隐藏");
  await openAdminPage(page, "成员管理");
  await openAdminPage(page, "内容审核");
  await expect(queue).toContainText("第 2 页");
  await expect(row).toHaveAttribute("aria-pressed", "true");
  await expect.poll(position).toBe(top);
  await expect(detail.getByLabel("处置原因")).toHaveValue("暂时隐藏");
  await detail.getByRole("button", { name: "隐藏", exact: true }).click();
  await page.getByText("确认隐藏", { exact: true }).click();
  await expect(queue.getByRole("status")).toContainText("已隐藏");
  await chooseDropdown(status, "HIDDEN");
  await queue.getByRole("button", { name: label!, exact: true }).click();
  await detail.getByLabel("处置原因").fill("复核完成");
  await detail.getByRole("button", { name: "恢复公开" }).click();
  await page.getByText("确认恢复", { exact: true }).click();
  await expect(queue.getByRole("status")).toContainText("已发布");
});

test("榜单草稿跨字段管理保留，字段修改离开前可取消", async ({ page }) => {
  await page.goto("/");
  await login(page, "momo");
  await page.getByRole("button", { name: "社区管理" }).click();
  await openAdminPage(page, "排行榜");
  await page.getByRole("button", { name: "新增排行榜" }).click();
  await page.getByLabel("榜单名称").fill("周末徒步榜");
  await page.getByRole("button", { name: "管理排名字段" }).click();
  await page.getByRole("button", { name: "编辑 管理员备注" }).click();
  await page.getByLabel("字段说明").fill("活动签到");
  await page.getByRole("button", { name: "返回编辑榜单" }).click();
  await page.getByText("继续编辑", { exact: true }).click();
  await expect(page.getByLabel("字段说明")).toHaveValue("活动签到");
  await page.getByRole("button", { name: "返回编辑榜单" }).click();
  await page.getByText("放弃更改", { exact: true }).click();
  await expect(page.getByLabel("榜单名称")).toHaveValue("周末徒步榜");
  await page.getByRole("button", { name: "创建排行榜" }).click();
  await expect(page.getByRole("button", { name: "编辑 周末徒步榜" })).toBeVisible();
});

test("平板按编号和标题查找已处置的帖子", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 900 });
  await page.goto("/");
  await login(page, "momo");
  await page.getByRole("button", { name: "社区管理" }).click();
  const queue = page.getByRole("region", { name: "审核队列" });
  const first = queue.getByRole("button", { name: /^查看帖子/ }).first();
  const id = (await first.getAttribute("aria-label"))!.split(" ")[1];
  const title = await first.locator("strong").innerText();
  await page.getByLabel("处置原因").fill("已确认路线");
  await page.getByRole("button", { name: "通过", exact: true }).click();
  await queue.getByRole("button", { name: "查看记录" }).click();
  await expect(page.getByRole("dialog", { name: "处置记录" })).toContainText("已确认路线");
  await page.keyboard.press("Escape");
  await queue.getByRole("button", { name: "查看全部内容" }).click();
  for (const term of ["#" + id, title]) {
    await queue.getByRole("button", { name: /^筛选/ }).click();
    await queue.getByLabel("内容编号或关键词").fill(term);
    await queue.getByRole("button", { name: "应用筛选" }).click();
    await expect(queue.getByRole("button", { name: "查看帖子 " + id, exact: true })).toBeVisible();
    await expect(queue.getByRole("button", { name: "筛选（1）" })).toBeVisible();
    for (const name of ["全部状态", "全部类型"]) {
      expect(await queue.getByText(name, { exact: true }).evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
  }
});
