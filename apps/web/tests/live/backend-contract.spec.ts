import { memberView, posting } from './community-fixture';
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const png = readFileSync(resolve(__dirname, "../fixtures/sample-image.png"));
const now = "2026-12-10T00:00:00.000Z";
const user = { id: 1, username: "demo", displayName: "Demo", avatarUrl: null, status: "ACTIVE", role: "USER", createdAt: now };
const section = { id: 2, communityId: 1, name: "交流", sortOrder: 1 };
const community = { id: 1, name: "测试社区", slug: "test", description: "", ownerId: 5, joinApprovalRequired: false,
  memberPostingOnly: true, memberCount: 2, postCount: 1, status: "NORMAL", createdAt: now };
const id = "ab74dcb4-bfb7-4fb4-80da-c06df32c85bf";
const file = { id, name: "test.png", kind: "IMAGE", url: `/api/v1/files/${id}/content`, available: true, mimeType: "image/png", size: png.length };
const post = { id: 99, title: "联调照片", body: "", postType: "NORMAL", status: "PUBLISHED", createdAt: now, updatedAt: now,
  author: user, community, section, attachments: [file], tags: [], commentCount: 0, rating: { average: null, count: 0 }, special: null };
const pageData = <T,>(items: T[]) => ({ items, total: items.length, page: 1, pageSize: 20 });

async function fixture(page: Page) {
  const state = { upload: 0, poll: 0, published: false, reads: 0 };
  await page.route("**/api/v1/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.slice("/api/v1".length);
    const done = (data: unknown) => route.fulfill({ json: { code: 0, message: "success", data } });
    if (path === "/auth/login") return done({ token: "fixture-token", user, expiresIn: 3600 });
    if (path === "/auth/me") return done(user);
    if (path === "/communities") return done(pageData([community]));
    if (path === "/communities/1") return done({ ...community, canReadContent: !!req.headers().authorization, sections: [section] });
    if (path === '/communities/1/decoration' || path === '/communities/1/decoration/appearance') return done(memberView);
    if (path === '/files/'+id+'/access') return done({url:file.url});
    if (path === "/communities/1/me") return done({ posting, membership: { id: 1, role: "MEMBER", status: "APPROVED" }, joinRequest: null });
    if (path === "/tags") return done(pageData([{ id: 3, name: "摄影", active: true }]));
    if (path === "/files" && req.method() === "POST") {
      expect(req.headers().authorization).toBe("Bearer fixture-token");
      expect(req.headers()["content-type"]).toMatch(/^multipart\/form-data; boundary=/);
      expect(req.postData()).toContain('name="communityId"');
      expect(req.postData()).toContain('name="purpose"');
      expect(req.postData()).toContain('filename="test.png"');
      state.upload++;
      return done({ ...file, status: "PROCESSING", reviewStatus: "PENDING", url: null, available: false });
    }
    if (path === `/files/${id}`) {
      state.poll++;
      return done({ ...file, status: "READY", reviewStatus: "PUBLISHED" });
    }
    if (path === "/posts" && req.method() === "POST") {
      expect(req.postDataJSON()).toMatchObject({ communityId: 1, sectionId: 2, title: post.title, body: "", fileIds: [id] });
      expect(req.postDataJSON()).not.toHaveProperty("attachments");
      state.published = true;
      return done(post);
    }
    if (path === "/posts/99" && state.published) { state.reads++; return done(post); }
    if (path === `/files/${id}/content` && state.published) return route.fulfill({ body: png, contentType: "image/png" });
    if (path === "/posts") return done(pageData(state.published || url.searchParams.get("keyword") ? [post] : []));
    return route.fulfill({ status: 404, json: { code: 404, message: "fixture route unavailable", data: null } });
  });
  return state;
}

test("posts an uploaded image by ID and renders fetched attachment after a reload", async ({ page }) => {
  const state = await fixture(page);
  await page.goto("/");
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await page.getByLabel("用户名", { exact: true }).fill("demo");
  await page.getByLabel("密码", { exact: true }).fill("demo12345");
  await page.locator(".auth-submit").click();
  await expect(page.getByRole("button", { name: /^个人中心，/ })).toBeVisible();
  await page.locator(".compose-prompt").click();
  await page.locator('.publish-title input').fill(post.title);
  await page.getByLabel("图片", { exact: true }).setInputFiles({ name: "test.png", mimeType: "image/png", buffer: png });
  await expect(page.getByRole("button", { name: "移除 test.png" })).toBeEnabled();
  await page.locator(".publish-footer").getByRole("button", { name: "发布帖子", exact: true }).click();
  await page.waitForURL('**/pages/post-detail/index?id=99');
  await expect(page.getByRole('heading',{name:post.title})).toBeVisible();
  await expect(page.getByRole("img", { name: "test.png" })).toBeVisible();
  await page.reload();
  const image = page.getByRole("img", { name: "test.png" });
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  expect(state).toMatchObject({ upload: 1, poll: 1, published: true });
  expect(state.reads).toBeGreaterThanOrEqual(2);
});

test("visitor search calls the backend and displays matching results", async ({ page }) => {
  await fixture(page);
  await page.goto("/");
  await page.getByRole("button", { name: "检索帖子", exact: true }).click();
  await page.getByPlaceholder("搜索标题或正文").fill("联调");
  const search = page.waitForRequest((req) => new URL(req.url()).searchParams.get("keyword") === "联调");
  await page.getByRole("button", { name: "搜索", exact: true }).click();
  await search;
  await expect(page.getByText("联调照片", { exact: true })).toBeVisible();
});
