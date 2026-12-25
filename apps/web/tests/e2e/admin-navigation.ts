import type { Page } from "@playwright/test";

export async function openAdminPage(page: Page, name: string) {
  if ((page.viewportSize()?.width ?? 1280) < 1100) {
    await page.getByRole("button", { name: "管理菜单", exact: true }).click();
  }
  await page.getByRole("navigation", { name: "社区管理导航" }).getByRole("button", { name, exact: true }).click();
}

export async function openCommunityCards(page: Page) {
  await page.getByRole("button", { name: "社区管理", exact: true }).click();
  await openAdminPage(page, "社区装修");
  await page.locator(".dc-editor").waitFor();
}

export async function tool(page:Page,name:string){
  const open = page.getByRole("button",{name:"工具与模板",exact:true});
  if(await open.isVisible())await open.click();
  await page.locator(".dc-tools-tabs").getByRole("button",{name,exact:true}).click();
}
export const clickEditor = (page:Page,name:string) => page.locator("dialog.dc-editor").getByRole("button",{name,exact:true}).click();
export async function loginEditor(page:Page){
  await page.goto("/");
  await page.getByRole("button", { name: "登录", exact:true }).click();
  await page.getByLabel("用户名", { exact: true }).fill("momo");
  await page.getByLabel("密码", { exact: true }).fill("demo12345");
  await page.locator(".auth-submit").click();
  await openCommunityCards(page);
}
