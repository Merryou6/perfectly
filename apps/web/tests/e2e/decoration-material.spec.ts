import { expect, test } from "@playwright/test";
import { clickEditor, loginEditor, tool } from "./admin-navigation";

test("组件实体、透明和玻璃分别绘制，组件玻璃数值发布后可读回", async ({page}) => {
  await page.setViewportSize({width:1440,height:900});
  await page.emulateMedia({colorScheme:"light",reducedMotion:"reduce"});
  await loginEditor(page);
  await tool(page,"背景装饰");
  const editor=page.locator(".dc-editor");
  const background=editor.locator(".dc-tools");
  await background.getByText("背景图片或视频",{exact:true}).click();
  await background.getByRole("combobox",{name:"素材来源",exact:true}).selectOption("map");
  const block=editor.locator('[data-block="tools"]');
  await editor.locator("#dc-edit-tools").press("Enter");
  const properties=editor.locator(".dc-props");
  const material=properties.getByRole("combobox",{name:"材质",exact:true});
  const opacity=properties.getByRole("slider",{name:"玻璃底色不透明度",exact:true});
  const blur=properties.getByRole("slider",{name:"玻璃模糊半径",exact:true});

  await material.selectOption("solid");
  await expect(block).toHaveCSS("background-color","rgb(255, 255, 255)");
  await expect(opacity).toHaveCount(0);
  await material.selectOption("transparent");
  await expect(block).toHaveCSS("background-color","rgba(0, 0, 0, 0)");
  await expect(block.locator("nav")).toHaveCSS("background-color","rgba(0, 0, 0, 0)");
  await expect(block).toHaveCSS("backdrop-filter","none");

  await material.selectOption("glass");
  await expect(opacity).toHaveValue("52");
  await expect(blur).toHaveValue("16");
  await expect(block).toHaveCSS("backdrop-filter",/blur\(16px\)/);
  await opacity.fill("35");
  await blur.fill("28");
  await expect(block).toHaveCSS("backdrop-filter",/blur\(28px\)/);
  await expect(block).toHaveCSS("background-color",/0\.35\)$/);
  await expect(block.locator("nav")).toHaveCSS("background-color","rgba(0, 0, 0, 0)");

  await clickEditor(page,"手机预览");
  await expect(block).toHaveCSS("backdrop-filter",/blur\(28px\)/);
  await clickEditor(page,"发布");
  await clickEditor(page,"确认发布");
  await expect(editor.locator(".dc-bar")).toContainText("线上版本 1");
  await clickEditor(page,"退出装修");
  await page.getByRole("button",{name:"返回社区",exact:true}).click();
  const publicBlock=page.locator('.dc-surface [data-block="tools"]').filter({visible:true});
  await expect(publicBlock).toHaveCSS("backdrop-filter",/blur\(28px\)/);
  await expect(publicBlock).toHaveCSS("background-color",/0\.35\)$/);
});

test("帖子列表切换材质会更新折射，发布后保留玻璃参数和侧栏布局", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginEditor(page);
  const editor = page.locator(".dc-editor");
  await editor.locator("#dc-edit-feed").press("Enter");
  const properties = editor.locator(".dc-props");
  const material = properties.getByRole("combobox", { name: "材质", exact: true });
  const block = editor.locator('[data-block="feed"]');
  const card = block.locator(".post-card").first();

  await material.selectOption("transparent");
  await expect(card).toBeVisible();
  await expect(card).not.toHaveAttribute("data-lens", /.+/);
  await expect(block.locator(".post-list")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await material.selectOption("inherit");
  await expect(card).toHaveAttribute("data-lens", /^dc-preview-lens-/);
  await material.selectOption("glass");
  await properties.getByRole("slider", { name: "玻璃模糊半径", exact: true }).fill("28");
  await properties.getByRole("slider", { name: "玻璃底色不透明度", exact: true }).fill("35");
  await expect(block).toHaveCSS("backdrop-filter", /blur\(28px\)/);
  await expect(card).not.toHaveAttribute("data-lens", /.+/);
  await clickEditor(page, "发布");
  await clickEditor(page, "确认发布");
  await expect(editor.locator(".dc-bar")).toContainText("线上版本 1");
  await clickEditor(page, "退出装修");
  await page.getByRole("button", { name: "返回社区", exact: true }).click();
  const feed = page.locator('.dc-surface [data-block="feed"]:visible');
  await expect(feed).toHaveCSS("backdrop-filter", /blur\(28px\)/);
  await expect(feed).toHaveCSS("background-color", /0\.35\)$/);

  const surface = page.locator(".dc-route--liquid:visible");
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/#/pages/channels/index?communityId=1");
  await expect(surface.locator(".channel-sidebar")).toHaveCSS("position", "absolute");
  await expect(surface.locator(".community-rail")).toHaveCSS("position", "absolute");
  await surface.getByRole("button", { name: "展开频道列表" }).click();
  await expect(surface.locator(".channel-sidebar")).toBeVisible();
  await surface.getByRole("button", { name: "收起频道列表" }).click();
  await expect(surface.locator(".channel-sidebar")).toBeHidden();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(surface.locator(".community-rail")).toHaveCSS("overflow-y", "auto");

  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/#/pages/community-files/index?communityId=1");
  await expect(surface.locator(".drive-sidebar")).toHaveCSS("position", "absolute");
  await surface.getByRole("button", { name: "目录导航" }).click();
  await expect(surface.locator(".drive-sidebar")).toBeVisible();
  await surface.locator(".drive-sidebar-scrim").click({ position: { x: 350, y: 100 } });
  await expect(surface.locator(".drive-sidebar")).toBeHidden();
});
