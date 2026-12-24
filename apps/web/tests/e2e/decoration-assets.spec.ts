import { expect, test } from "@playwright/test";
import { clickEditor, openCommunityCards, tool } from "./admin-navigation";

test("装修从同一社区云盘选择图片，手机覆盖不改动桌面内容", async ({page}) => {
  const failed: string[] = [];
  page.on("request", request => {
    if (new URL(request.url()).pathname.startsWith("/api/")) failed.push(request.url());
  });
  page.on("pageerror", error => failed.push(error.message));
  await page.setViewportSize({width:1440,height:900});
  await page.goto("/");
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await page.getByLabel("用户名", { exact: true }).fill("momo");
  await page.getByLabel("密码", { exact: true }).fill("demo12345");
  await page.locator(".auth-submit").click();
  await page.getByRole("button", {name:"社区云盘", exact:true}).click();
  const upload = page.getByLabel("上传云盘文件", {exact:true});
  const buffer = await page.screenshot({clip:{x:0,y:0,width:96,height:32}});
  await upload.setInputFiles({name:"river.png",mimeType:"image/png",buffer});
  await expect(page.getByRole("region", { name: "云盘文件" }).getByText("river.png", {exact:true})).toBeVisible();
  await page.goto("/");
  await page.evaluate(() => {
    const active = new Set<string>();
    const create = URL.createObjectURL.bind(URL);
    const release = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = value => {
      const url = create(value);
      active.add(url);
      return url;
    };
    URL.revokeObjectURL = url => {
      active.delete(url);
      release(url);
    };
    Object.defineProperty(window, "testAssetUrls", { value: active });
  });
  const activeUrls = () => page.evaluate(() => (window as Window & { testAssetUrls?: Set<string> }).testAssetUrls?.size);
  await openCommunityCards(page);
  const editor = page.locator(".dc-editor");
  await tool(page,"组件库");
  await editor.locator(".dc-library").getByText("图片",{exact:true}).click();
  const props=editor.locator(".dc-props");
  await props.getByText("图片或视频",{exact:true}).click();
  await props.getByRole("combobox",{name:"手机显示",exact:true}).selectOption("drive");
  await props.getByRole("combobox",{name:"手机素材",exact:true}).selectOption({label:"river.png"});
  await expect(props.getByRole("combobox",{name:"素材来源",exact:true})).toHaveValue("map");
  await clickEditor(page,"手机预览");
  const picture=editor.locator(".dc-block-image img");
  await picture.scrollIntoViewIfNeeded();
  await expect(picture).toHaveJSProperty("naturalWidth",96);
  await clickEditor(page,"桌面预览");
  await expect(picture).toHaveJSProperty("naturalWidth",960);
  await clickEditor(page,"发布");
  await clickEditor(page,"确认发布");
  await expect(editor.locator(".dc-bar")).toContainText("线上版本 1");
  await clickEditor(page,"退出装修");
  await page.getByRole("button",{name:"返回社区",exact:true}).click();
  await page.setViewportSize({width:375,height:812});
  const publicImage=page.locator(".dc-block-image img");
  await expect(publicImage).toHaveAttribute("src",/^blob:/);
  await publicImage.scrollIntoViewIfNeeded();
  await expect(publicImage).toHaveJSProperty("naturalWidth",96);
  await page.setViewportSize({width:641,height:812});
  await expect(publicImage).toHaveAttribute("src", /^data:image/);
  await expect.poll(activeUrls).toBe(0);
  await page.setViewportSize({width:640,height:812});
  await expect(publicImage).toHaveAttribute("src", /^blob:/);
  for (let i=0;i<10;i++) {
    await page.getByRole("button",{name:/^胶片俱乐部/}).click();
    await expect(page.locator(".community-hero__title")).toHaveText("胶片俱乐部");
    await expect.poll(activeUrls).toBe(0);
    await page.getByRole("button",{name:/^城市漫游/}).first().click();
    await expect(publicImage).toHaveAttribute("src", /^blob:/);
    await expect.poll(activeUrls).toBe(1);
  }
  expect(failed).toEqual([]);
});
