import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { clickEditor, loginEditor, tool } from "./admin-navigation";

test("在装修内直接上传背景和手机素材，重试后自动选用并发布", async ({page}) => {
  await page.setViewportSize({width:768,height:900});
  await loginEditor(page);
  await tool(page,"背景装饰");
  const editor = page.locator(".dc-editor");
  const fields = editor.locator(".dc-tools");
  await fields.getByText("背景图片或视频",{exact:true}).click();
  const background = fields.locator("details").filter({has:page.getByText("背景图片或视频",{exact:true})});
  const input = background.getByLabel("上传图片或视频",{exact:true});
  const file = {name:"desktop.png",mimeType:"image/png",buffer:readFileSync("tests/fixtures/sample-image.png")};
  const source = background.getByRole("combobox",{name:"素材来源",exact:true});
  await expect(source.getByRole("option",{name:"社区云盘",exact:true})).toHaveCount(0);
  await expect(input).toHaveCount(0);
  await source.selectOption("custom");
  await expect(input).toBeAttached();
  await source.selectOption("map");
  await expect(input).toHaveCount(0);
  await source.selectOption("custom");
  await input.setInputFiles({name:"notes.txt",mimeType:"text/plain",buffer:Buffer.from("text")});
  await expect(background.getByRole("alert")).toHaveText("请选择支持的图片或视频文件");
  await page.evaluate(()=>window.perfectlyMock!.enqueue({method:"POST",path:"/communities/1/decoration/assets",failure:"network"}));
  await input.setInputFiles(file);
  const retry = background.getByRole("button",{name:"重试",exact:true});
  await expect(retry).toBeVisible();
  await retry.click();
  const desktop = background.getByText("已选用：desktop.png",{exact:true});
  await expect(desktop).toBeVisible();
  const mobileInput = background.getByLabel("上传手机图片或视频",{exact:true});
  await expect(mobileInput).toHaveCount(0);
  await background.getByRole("combobox",{name:"手机显示",exact:true}).selectOption("custom");
  await background.getByLabel("上传手机图片或视频",{exact:true}).setInputFiles({...file,name:"mobile.png"});
  await expect(background.getByText("已选用：mobile.png",{exact:true})).toBeVisible();
  await expect(desktop).toBeVisible();
  const picture = editor.locator(".dc-back img");
  await expect(picture).toHaveJSProperty("complete",true);
  await expect(picture).toHaveAttribute("src",/^blob:/);
  await clickEditor(page,"发布");
  await clickEditor(page,"确认发布");
  await expect(editor.locator(".dc-bar")).toContainText("线上版本 1");
  const snapshot = await page.evaluate(()=>JSON.parse(sessionStorage.getItem("perfectly_mock_data_v1")!).decorations[1].state.current?.document?.background?.media);
  expect(snapshot).toMatchObject({kind:"IMAGE",fileId:expect.any(String),mobile:{kind:"IMAGE",fileId:expect.any(String)}});
  expect(snapshot.fileId).not.toBe(snapshot.mobile.fileId);
  const uploads = await page.evaluate(() => {
    const {files} = JSON.parse(sessionStorage.getItem("perfectly_mock_data_v1")!) as
      {files: Record<string, {summary: {name: string}}>};
    return Object.values(files).filter(file=>["desktop.png","mobile.png"].includes(file.summary.name));
  });
  expect(uploads).toHaveLength(2);
  for (const upload of uploads) {
    expect(upload).toMatchObject({purpose:"DECORATION"});
    expect(upload).not.toHaveProperty("driveParentId");
  }
});

test("装修直接上传手机图片，发布后保留桌面素材并释放离开社区的临时地址", async ({page}) => {
  const failed: string[] = [];
  page.on("request", request => {
    if (new URL(request.url()).pathname.startsWith("/api/")) failed.push(request.url());
  });
  page.on("pageerror", error => failed.push(error.message));
  await page.setViewportSize({width:1440,height:900});
  await loginEditor(page);
  const buffer = await page.screenshot({clip:{x:0,y:0,width:96,height:32}});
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
  const editor = page.locator(".dc-editor");
  await tool(page,"组件库");
  await editor.locator(".dc-library").getByText("图片",{exact:true}).click();
  const props=editor.locator(".dc-props");
  await props.getByText("图片或视频",{exact:true}).click();
  await props.getByRole("combobox",{name:"手机显示",exact:true}).selectOption("custom");
  await props.getByLabel("上传手机图片或视频",{exact:true}).setInputFiles({name:"river.png",mimeType:"image/png",buffer});
  await expect(props.getByText("已选用：river.png",{exact:true})).toBeVisible();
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
