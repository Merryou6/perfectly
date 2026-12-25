import { memberView } from './community-fixture';
import { expect, test, type Page } from "@playwright/test";

const now = "2026-12-10T00:00:00.000Z";
const user = { id: 1, username: "demo", displayName: "Demo", avatarUrl: null, status: "ACTIVE", role: "USER", createdAt: now };
const other = { ...user, id: 2, username: "other", displayName: "Other" };
const section = { id: 2, communityId: 1, name: "交流", sortOrder: 1 };
const community = { id: 1, name: "测试社区", slug: "test", description: "", ownerId: 5, joinApprovalRequired: false,
  memberPostingOnly: true, memberCount: 2, postCount: 1, status: "NORMAL", createdAt: now };
const post = { id: 99, title: "已获准查看的帖子", body: "原作者草稿正文", postType: "NORMAL", status: "PUBLISHED", createdAt: now,
  updatedAt: now, author: user, community, section, attachments: [], tags: [], commentCount: 0, special: null };
const member = { id: 1, role: "MEMBER", status: "APPROVED" };
const pageData = <T,>(items: T[]) => ({ items, total: items.length, page: 1, pageSize: 20 });

async function login(page: Page, path = "/") {
  await page.addInitScript(() => localStorage.setItem("perfectly_token", JSON.stringify({ data: "fixture-author" })));
  await page.goto(path);
}

async function switchViewer(page: Page, token: string) {
  await page.evaluate((next) => {
    const key = "perfectly_token";
    const oldValue = localStorage.getItem(key);
    const newValue = JSON.stringify({ data: next });
    localStorage.setItem(key, newValue);
    window.dispatchEvent(new StorageEvent("storage", { key, oldValue, newValue, storageArea: localStorage }));
  }, token);
}

test("post detail clears the previous viewer immediately and recovers after access is granted", async ({ page }) => {
  let deleteAttempts = 0;
  let releaseDenied!: () => void;
  const denied = new Promise<void>((resolve) => { releaseDenied = resolve; });
  let releaseOldRead!: () => void;
  const oldRead = new Promise<void>((resolve) => { releaseOldRead = resolve; });
  let completeOldRead!: () => void;
  const oldReadComplete = new Promise<void>((resolve) => { completeOldRead = resolve; });
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const token = request.headers().authorization;
    const path = new URL(request.url()).pathname;
    const done = (data: unknown) => route.fulfill({ json: { code: 0, data } });
    if (path === "/api/v1/auth/me") return done(token.endsWith("author") ? user : other);
    if (path === "/api/v1/posts/99" && request.method() === "DELETE") { deleteAttempts++; return done(null); }
    if (path === "/api/v1/posts/99" && token.endsWith("denied")) {
      await denied;
      return route.fulfill({ status: 403, json: { code: 403, message: "没有此帖查看权限" } });
    }
    if (path === "/api/v1/posts/99" && token.endsWith("old-reader")) {
      await oldRead;
      // Its fetch may already have been aborted.
      await done({ ...post, title: "旧会话响应" }).catch(() => {});
      return completeOldRead();
    }
    if (path === "/api/v1/posts/99") return done(post);
    if (path.endsWith('/decoration/appearance')) return done(memberView);
    if (path.endsWith('/discussion')) return done(pageData([]));
    if (path.endsWith('/interaction')) return done({commentCount:0, comments:{maxBodyLength:4000,create:{allowed:true}}});
    if (path.includes('/profiles/')) return done({fields:[]});
    return done(null);
  });

  await login(page, "/#/pages/post-detail/index?id=99");
  const title = page.getByRole("heading", { name: post.title });
  await expect(title).toBeVisible();
  await page.getByRole("button", { name: "删除帖子" }).click();
  const previousConfirmation = page.getByText("删除", { exact: true });
  await expect(previousConfirmation).toBeVisible();
  const nextRequest = page.waitForRequest((req) => new URL(req.url()).pathname === "/api/v1/posts/99" && new URL(req.url()).searchParams.has("visitId") && req.headers().authorization === "Bearer fixture-denied");
  await switchViewer(page, "fixture-denied");
  await nextRequest;
  await expect(title).toHaveCount(0);
  await expect(page.getByText("正在打开这篇帖子")).toBeVisible();
  if (await previousConfirmation.isVisible()) await previousConfirmation.click();
  releaseDenied();
  await expect(page.getByText("帖子访问被拒绝")).toBeVisible();
  expect(deleteAttempts).toBe(0);

  const pendingOldRead = page.waitForRequest((req) => new URL(req.url()).pathname === "/api/v1/posts/99" && new URL(req.url()).searchParams.has("visitId") && req.headers().authorization === "Bearer fixture-old-reader");
  await switchViewer(page, "fixture-old-reader");
  await pendingOldRead;
  await switchViewer(page, "fixture-reader");
  await expect(title).toBeVisible();
  releaseOldRead();
  await oldReadComplete;
  await expect(title).toBeVisible();
  await expect(page.getByRole("heading", { name: "旧会话响应" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "编辑帖子" })).toHaveCount(0);
});

test("posting restriction is reflected on feed and edit; recheck keeps the edit draft", async ({ page }) => {
  let restricted = true;
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const done = (data: unknown) => route.fulfill({ json: { code: 0, data } });
    if (path.endsWith("/auth/me")) return done(user);
    if (path.endsWith("/communities")) return done(pageData([community]));
    if (path.endsWith("/communities/1")) return done({ ...community, canReadContent: true, sections: [section] });
    if (path.endsWith('/decoration') || path.endsWith('/decoration/appearance')) return done(memberView);
    if (path.endsWith('/announcements')) return done(pageData([]));
    if (path.endsWith("/communities/1/me")) return done({
      membership: { ...member, postingRestricted: restricted }, joinRequest: null,
      posting: restricted ? { allowed: false, reason: "你在此社区已被限制发帖" } : { allowed: true },
    });
    if (path.endsWith("/posts/mine/99")) return done(post);
    if (path.endsWith("/posts") || path.endsWith("/tags")) return done(pageData([]));
    return done(null);
  });
  await login(page);
  await expect(page.locator(".compose-prompt")).toHaveText("你在此社区已被限制发帖");
  await expect(page.locator("button.compose-prompt")).toBeDisabled();
  await page.goto("/#/pages/publish/index?id=99");
  const submit = page.locator(".publish-footer button");
  await expect(page.locator(".publish-permission").getByText("你在此社区已被限制发帖")).toBeVisible();
  await expect(submit).toBeDisabled();
  await page.locator(".publish-title input").fill("本地未保存的编辑");
  restricted = false;
  await page.getByRole("button", { name: "重新检查权限" }).click();
  await expect(submit).toBeEnabled();
  await expect(page.locator(".publish-title input")).toHaveValue("本地未保存的编辑");
});
