import { expect, test } from "@playwright/test";
import { clickEditor, loginEditor, tool } from "./admin-navigation";

for(const width of [375,768,1440]) {
  test("装修候选生成、拒绝越界、预览后应用 "+width+"px",async({page})=>{
    await page.setViewportSize({width,height:width===375?812:900});
    const errors:string[]=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/"))errors.push(r.url());});
    await loginEditor(page);await expect(page).toHaveURL(/tab=decoration/);
    await tool(page,"AI装修");const editor=page.locator(".dc-editor");
    const prompt=editor.getByLabel("装修需求");
    await prompt.fill("改变平台栏宽度");await clickEditor(page,"生成候选");
    await expect(editor.getByText(/不支持更改平台/)).toBeVisible();
    await expect(editor.getByText("应用候选")).toBeDisabled();
    await clickEditor(page,"放弃候选");
    await page.evaluate(()=>window.perfectlyMock!.enqueue({method:"POST",path:"/communities/1/decoration/generate",failure:"timeout"}));
    await prompt.fill("改成墨绿色");await clickEditor(page,"生成候选");
    await expect(editor.getByRole("alert")).toContainText("请求超时");
    await clickEditor(page,"生成候选");await expect(editor.getByText("应用候选")).toBeEnabled();
    await expect(editor.getByText("发布",{exact:true})).toBeDisabled();
    await prompt.fill("改成暖色");await clickEditor(page,"再次生成");
    await clickEditor(page,"应用候选");
    await expect(editor.locator(".dc-bar")).toContainText("本地修改");
    await clickEditor(page,"撤销");await expect(editor.locator(".dc-bar")).toContainText("线上版本 0");
    await clickEditor(page,"重做");await clickEditor(page,"发布");await clickEditor(page,"确认发布");
    await expect(editor.locator(".dc-bar")).toContainText("线上版本 1");
    await tool(page,"历史版本");await editor.getByRole("button",{name:/^第1版/}).click();
    await expect(editor.locator(".dc-tools")).toContainText("外观");
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    expect(errors).toEqual([]);
  });
}
test("装修退出保护和旧书签重定向",async({page})=>{
  await loginEditor(page);await tool(page,"页面与导航");
  const title=page.locator(".dc-tools").getByLabel("页面名称",{exact:true});
  await title.fill("未保存的页面标题");await clickEditor(page,"退出装修");
  await expect(page.getByText("离开前保存修改？")).toBeVisible();
  await clickEditor(page,"取消");await expect(title).toHaveValue("未保存的页面标题");
  await clickEditor(page,"退出装修");await clickEditor(page,"放弃并离开");
  await expect(page.getByRole("heading",{name:"社区资料",exact:true})).toBeVisible();
  await page.goto("/#/pages/card-editor/index?communityId=1&pageKey=announcements");
  await expect(page).toHaveURL(/tab=decoration/);
  await tool(page,"页面与导航");await expect(title).toHaveValue("首页");
});

test("展示候选入口的用途和字段差异，放弃时不写草稿",async({page})=>{
  await page.setViewportSize({width:1440,height:900});
  await loginEditor(page);await tool(page,"AI装修");
  const panel=page.locator(".dc-tools");
  await panel.getByLabel("修改范围").selectOption("all");
  await panel.getByLabel("装修需求").fill("加一个社区云盘入口");
  await clickEditor(page,"生成候选");
  await expect(panel).toContainText("将打开社区云盘");
  await panel.getByText(/查看字段差异/).click();
  await expect(panel).toContainText("document.pages.0.blocks.");
  await clickEditor(page,"放弃候选");
  await expect(page.locator(".dc-bar")).toContainText("线上版本 0");
  await expect(page.locator(".dc-canvas .dc-block-drive")).toHaveCount(0);
});
