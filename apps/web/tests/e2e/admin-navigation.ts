import type { Page } from "@playwright/test";

export async function openAdminPage(page: Page, name: string) {
  if ((page.viewportSize()?.width ?? 1280) < 1100) {
    await page.getByRole("button", { name: "管理菜单", exact: true }).click();
  }
  await page.getByRole("navigation", { name: "社区管理导航" }).getByRole("button", { name, exact: true }).click();
}

export async function openCommunityCards(page: Page) {
  await page.getByRole("button", { name: "社区管理", exact: true }).click();
  await openAdminPage(page, "社区卡片");
}

export function firstCardTitle(page: Page) {
  return page.locator(".editor-card").first().locator(".editor-field")
    .filter({ has: page.getByText("标题", { exact: true }) }).getByRole("textbox");
}
