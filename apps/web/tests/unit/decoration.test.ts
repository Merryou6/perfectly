import assert from "node:assert/strict";
import { test } from "node:test";
import type { DecorationTemplate } from "@perfectly/contracts";
import { decorationChanges, decorationIssues } from "@perfectly/contracts/decoration-policy";
import { applyLook, copyPage, effectiveBlock, insertBlock, moveBlock, removeBlock, template, templateNames } from "../../src/decoration/model";
import { contrast, samplePalettes } from "../../src/decoration/palette";
import { themeColors } from "../../src/decoration/theme";

test("六套装修模板均能通过发布结构校验，仅应用外观时保留布局、导航与手动配色", () => {
  const base = template("tactical");
  base.theme.light.link = "#111111";
  base.theme.dark.link = "#ffffff";
  assert.equal(Object.keys(templateNames).length, 6);
  for (const key of Object.keys(templateNames) as DecorationTemplate[]) {
    const next = template(key);
    assert.equal(next.template, key);
    assert.deepEqual(decorationIssues(next), []);
    const changed = applyLook(base, key);
    assert.deepEqual(changed.pages, base.pages);
    assert.deepEqual(changed.navigation, base.navigation);
    assert.deepEqual(changed.theme.light, base.theme.light);
    assert.deepEqual(changed.theme.dark, base.theme.dark);
    assert.equal(changed.theme.primary, next.theme.primary);
    assert.deepEqual(decorationIssues(changed), []);
  }
});

test("复制页面同步替换分区绑定、页面内链接、手机排序与覆盖项，删除组件清除关联", () => {
  const doc = template("city");
  const home = doc.pages[0];
  insertBlock(home, { id: "jump", type: "button", props: { label: "返回本页", target: { type: "page", pageKey: home.pageKey } } });
  moveBlock(home, "news", 0, true);
  assert.equal(home.order[0], "cover");
  const cloned = copyPage(home, "second");
  doc.pages.push(cloned);
  const blocks = Object.values(cloned.blocks);
  const news = blocks.find(b => b.type === "announcements")!;
  const sections = blocks.find(b => b.type === "sections")!;
  const feed = blocks.find(b => b.type === "post-list")!;
  const jump = blocks.find(b => b.type === "button")!;
  assert.equal(cloned.mobile?.order?.[0], news.id);
  assert.equal(effectiveBlock(cloned, news.id, true).variant, "single");
  assert.equal(effectiveBlock(cloned, news.id, false).variant, "list");
  assert.equal(sections.props?.targetBlockId, feed.id);
  assert.deepEqual(jump.props?.target, { type: "page", pageKey: "second" });
  assert.ok(cloned.order.every(id => !home.order.includes(id)));
  assert.deepEqual(decorationIssues(doc), []);
  const before = structuredClone(doc);
  removeBlock(cloned, feed.id);
  removeBlock(cloned, news.id);
  assert.equal(sections.props?.targetBlockId, undefined);
  assert.equal(cloned.mobile?.overrides?.[news.id], undefined);
  assert.ok(!cloned.mobile?.order?.includes(feed.id));
  assert.ok(decorationChanges(before, doc).some(change => change.includes("已移除")));
  assert.deepEqual(decorationIssues(doc), []);
});

test("取色忽略透明像素，合并相近颜色，明暗主题分别校正对比度且不改动原始色值", () => {
  const pixels = new Uint8ClampedArray([255,0,0,0, 0,130,150,255, 0,131,151,255, 230,90,65,255]);
  const [a, b] = samplePalettes(pixels);
  assert.equal(a.primary, "#008397");
  assert.equal(b.primary, "#e65a41");
  assert.equal(a.primary, b.secondary);
  const theme = template("classic").theme;
  theme.light.text = "#ffffff";
  theme.dark.text = "#000000";
  const before = structuredClone(theme);
  for (const dark of [true, false]) {
    const computed = themeColors(theme, dark);
    assert.equal(computed.dark, dark);
    assert.ok(computed.problems.some(issue => issue.token === "text"));
    assert.ok(contrast(computed.tokens.text, computed.tokens.surface) >= 4.5);
  }
  assert.deepEqual(theme, before);
});
