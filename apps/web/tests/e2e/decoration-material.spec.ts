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
