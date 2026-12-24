const { chromium, expect } = require('@playwright/test');
require('tsx/cjs');
const { clickEditor, loginEditor, tool } = require('../e2e/admin-navigation.ts');
const assert = require('node:assert/strict');
const baseURL = process.env.PERFECTLY_E2E_URL;
async function run() {
  assert.equal(new URL(baseURL).hostname, '127.0.0.1');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ baseURL, hasTouch: true, viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(8000);
    page.on('dialog', d => d.accept());
    const requests = [];
    page.on('request', r => { if (new URL(r.url()).pathname.startsWith('/api/')) requests.push(r.url()); });
    await page.goto('/');
    await page.waitForFunction(() => !!window.perfectlyMock);
    await loginEditor(page);
    const editor = page.locator('dialog.dc-editor');
    const panel = editor.locator('.dc-tools');
    const select = name => panel.getByRole('combobox', { name, exact: true });
    const click = name => clickEditor(page, name);
    const surface = key => editor.locator('.dc-surface.dc-' + key);
    for (const key of ['classic', 'tactical', 'city', 'film', 'sakura', 'reading']) {
      await editor.locator('.dc-template').filter({ hasText: require('../../src/decoration/model.ts').templateNames[key] }).getByText('整套应用').click();
      await expect(surface(key)).toBeVisible();
      await click('恢复默认');
      await expect(surface('classic')).toBeVisible();
      await click('撤销');
      await expect(surface(key)).toBeVisible();
    }
    await click('恢复默认');
    console.log('PASS A13 六套模板逐一恢复默认、撤销');
    await tool(page, 'AI装修');
    await panel.getByLabel('装修需求').fill('换成暖色');
    await page.evaluate(() => window.perfectlyMock.enqueue({ method:'POST', path:'/communities/1/decoration/generate', delayMs:1400 }));
    await click('生成候选');
    await tool(page, '页面与导航');
    const name = panel.getByLabel('页面名称', { exact: true });
    await name.fill('生成期间的新标题');
    await expect(editor.locator('.dc-notice')).toContainText('未应用迟到的结果');
    await expect(name).toHaveValue('生成期间的新标题');
    await tool(page, 'AI装修');
    await expect(panel.getByText('应用候选')).toHaveCount(0);
    console.log('PASS A17 迟到候选不替换后续编辑');
    await tool(page, '帖子样式');
    await select('详情模板').selectOption('article');
    await select('帖子列表').selectOption('grid');
    await select('指定分区').selectOption({ label:'随手分享' });
    await select('详情模板').selectOption('classic');
    await select('帖子列表').selectOption('stream');
    await click('恢复社区默认');
    await expect(select('详情模板')).toHaveValue('article');
    await expect(select('帖子列表')).toHaveValue('grid');
    await click('撤销');
    await expect(select('详情模板')).toHaveValue('classic');
    await click('发布');
    await click('确认发布');
    await expect(editor.locator('.dc-bar')).toContainText('线上版本 1');
    for (const [list, detail] of [['stream', 'classic'], ['grid', 'article']]) {
      if (list === 'grid') {
        await page.goto('/?entry=reset#/pages/community-admin/index?communityId=1&tab=decoration');
        await tool(page, '帖子样式');
        await select('指定分区').selectOption({ label:'随手分享' });
        await click('恢复社区默认');
        await click('发布');
        await click('确认发布');
        await expect(editor.locator('.dc-bar')).toContainText('线上版本 2');
      }
      await page.goto('/?entry=' + list + '#/pages/feed/index?communityId=1&sectionId=1');
      const feed = page.locator('.post-list.dc-list-' + list + ':visible');
      await feed.locator('.post-card').first().click();
      await expect(page.locator('[data-detail=' + detail + ']:visible')).toBeVisible();
    }
    console.log('PASS A10 A11 分区覆盖与社区默认列表、详情发布后独立生效');
    for (const tab of ['cards', 'theme']) {
      await page.goto('/?entry=' + tab + '#/pages/community-admin/index?communityId=1&tab=' + tab);
      await expect(editor).toBeVisible();
      await click('退出装修');
    }
    await page.goto('/?entry=card#/pages/community-admin/index?communityId=1&tab=card');
    await expect(page.locator('.admin-bar:visible')).toContainText('成员资料卡');
    await page.setViewportSize({ width:375, height:812 });
    await page.goto('/?entry=touch#/pages/community-admin/index?communityId=1&tab=decoration');
    const first = editor.locator('.dc-editable').first();
    await expect(first).toBeVisible();
    const initial = await first.getAttribute('id');
    await first.tap();
    await editor.getByRole('button', { name:'收起属性' }).tap();
    await first.getByRole('button', { name:'下移组件' }).tap();
    await expect(first).not.toHaveAttribute('id', initial);
    await editor.getByRole('button', { name:'撤销', exact:true }).tap();
    await expect(first).toHaveAttribute('id', initial);
    console.log('PASS A12 375px 触摸排序与撤销');
    assert.deepEqual(requests, []);
    console.log('PASS A02 旧入口跳转，模拟未访问真实API', browser.version());
  } finally { await browser.close(); }
}
run().catch(e => { console.error(e); process.exitCode = 1; });
