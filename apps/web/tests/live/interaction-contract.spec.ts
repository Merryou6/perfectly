import { chooseDropdown } from "../dropdown.cjs";
import { test, expect } from "@playwright/test";
import type { Comment } from "@perfectly/contracts";

const now = "2026-12-10T00:00:00.000Z";
const user = { id: 1, username: "demo", displayName: "Demo", avatarUrl: null, status: "ACTIVE", role: "USER", createdAt: now };
const community = { id: 1, name: "联调社区", slug: "test", description: "", ownerId: 5, joinApprovalRequired: false,
  memberPostingOnly: true, memberCount: 2, postCount: 1, status: "NORMAL", createdAt: now };
const section = { id: 2, communityId: 1, name: "交流", sortOrder: 1 };
const post = { id: 9, title: "联调互动帖", body: "帖文", postType: "NORMAL", status: "PUBLISHED", createdAt: now,
  updatedAt: now, author: user, community, section, attachments: [], tags: [], commentCount: 0 };
const paged = <T,>(items: T[]) => ({ items, total: items.length, page: 1, pageSize: 20 });

test("viewer can comment, reply and rate over the live HTTP contract", async ({ page }) => {
  const comments: Comment[] = [];
  let score: number | null = null;
  await page.route("**/api/v1/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.slice("/api/v1".length);
    const signedIn = req.headers().authorization === "Bearer fixture-token";
    const done = (data: unknown) => route.fulfill({ json: { code: 0, message: "success", data } });
    if (path === "/auth/login") return done({ token: "fixture-token", user, expiresIn: 3600 });
    if (path === "/auth/me") return done(user);
    if (path === "/communities") return done(paged([community]));
    if (path === "/posts") return done(paged([post]));
    if (path === "/posts/9") return done(post);
    if (path === "/posts/9/interaction") return done({
      commentCount: comments.length, comments: { maxBodyLength: 4000, create: { allowed: signedIn, signInRequired: !signedIn } },
      rating: { average: score, count: score === null ? 0 : 1, minScore: 1, maxScore: 5,
        allowUpdate: true, myScore: signedIn ? score : null, submit: { allowed: signedIn, signInRequired: !signedIn } },
    });
    if (path === "/posts/9/discussion") {
      const parent = url.searchParams.has("parentId") ? Number(url.searchParams.get("parentId")) : null;
      return done(paged(comments.filter((row) => row.parentId === parent).map((row) => ({
        ...row, replyCount: comments.filter((reply) => reply.parentId === row.id).length,
        actions: { reply: signedIn && row.parentId === null, edit: signedIn, remove: signedIn },
      }))));
    }
    if (path === "/posts/9/comments" && req.method() === "POST") {
      expect(signedIn).toBeTruthy();
      expect(url.searchParams.get("view")).toBe("discussion");
      const { body, fileIds, parentId } = req.postDataJSON();
      expect(fileIds).toEqual([]);
      expect(req.postDataJSON()).not.toHaveProperty("attachments");
      const row: Comment = { id: 100 + comments.length, postId: 9, parentId: parentId ?? null,
        author: user, body, attachments: [], status: "PUBLISHED", createdAt: now, updatedAt: now,
        replyCount: 0, actions: { reply: parentId === undefined, edit: true, remove: true } };
      comments.push(row);
      return done({ comment: row, commentCount: comments.length });
    }
    if (path === "/posts/9/rating") {
      expect(signedIn).toBeTruthy();
      score = req.postDataJSON().score;
      return done({ score, average: score, count: 1, min: 1, max: 5 });
    }
    return route.fulfill({ status: 404, json: { code: 404, message: "fixture route unavailable", data: null } });
  });

  await page.goto("/#/pages/post-detail/index?id=9");
  await expect(page.getByRole("button", { name: "登录后评论" })).toBeVisible();
  await page.goto("/");
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await page.getByLabel("用户名", { exact: true }).fill("demo");
  await page.getByLabel("密码", { exact: true }).fill("demo12345");
  await page.locator(".auth-submit").click();
  await expect(page.getByRole("button", { name: /^个人中心，/ })).toBeVisible();
  await page.goto("/#/pages/post-detail/index?id=9");

  await page.getByRole("button", { name: "写评论", exact: true }).click();
  await page.getByLabel("发表评论").fill("评论联调");
  await page.getByRole("button", { name: "发布评论", exact: true }).click();
  await expect(page.getByText("评论联调", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "回复", exact: true }).click();
  await page.getByLabel("回复 Demo").fill("回复联调");
  await page.getByRole("button", { name: "发布回复", exact: true }).click();
  await expect(page.getByText("回复联调", { exact: true })).toBeVisible();
  expect(comments[1]?.parentId).toBe(comments[0]?.id);
  await chooseDropdown(page.getByRole("combobox", { name: "选择分数", exact: true }), "4");
  await page.getByRole("button", { name: "提交评分", exact: true }).click();
  await expect(page.getByText("我的评分 4 分", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText("我的评分 4 分", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "查看 1 条回复" })).toBeVisible();
});
