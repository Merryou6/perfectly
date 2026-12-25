const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, expect } = require('@playwright/test');
const { classicDecoration } = require('@perfectly/contracts/decoration-policy');

const base = process.env.PERFECTLY_LIVE_BASE;
const tag = randomUUID().slice(0, 8);
const folder = path.join(process.env.JOINT_EVIDENCE || '.local/joint-city-route', tag);
const button = (parent, name) => parent.getByRole('button', { name, exact: true });
const api = async (endpoint, token, data, method = data === undefined ? 'GET' : 'POST') => {
  const response = await fetch(base + '/api/v1' + endpoint, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
    body: JSON.stringify(data),
  });
  const result = await response.json();
  console.log(method, endpoint, response.status, result.requestId);
  assert.equal(result.code, 0, endpoint + ' ' + result.message);
  return result.data;
};
const revision = state => ({ expectedRevision: state.revision, baseVersionId: state.currentVersionId });
async function prepare() {
  const login = username => api('/auth/login', null, { username, password: 'demo12345' });
  const [admin, owner, member] = await Promise.all(['admin','momo','demo'].map(login));
  const name = '城市漫游' + tag;
  const { id, sections: [other] } = await api('/communities', admin.token, {
    name, slug: 'walk-' + tag, ownerId: owner.user.id, joinApprovalRequired: false,
  });
  console.log('New community', id, name);
  const root = '/communities/' + id;
  const dec = root + '/decoration';
  const write = (suffix, data, method) => api(root + suffix, owner.token, data, method);
  const read = suffix => api(root + suffix, member.token);
  await api(root + '/join', member.token, {});
  const section = await write('/sections', { name: '路线推荐', sortOrder: 1 });
  const createPost = (sectionId, title) => api('/posts', owner.token, {
    communityId: id, sectionId, title, body: '周末从南门步行到旧站，沿着河岸向北。',
  });
  const post = await createPost(section.id, '沿河步道 ' + tag);
  const control = await createPost(other.id, '社区日常 ' + tag);
  for (const text of ['南门集合时间为上午九点', '周末沿河步道开放']) {
    await write('/announcements', { text, clientRequestId: randomUUID().replaceAll('-', '') });
  }
  // A sixth ranked member distinguishes a real top-five cutoff from a short source list.
  const userIds = [member.user.id, owner.user.id];
  for (let i = 0; i < 4; i++) {
    const credentials = { username: 'walk' + tag + i, password: 'City!' + randomUUID().slice(0, 10) + '2' };
    await api('/auth/register', null, credentials);
    const user = await api('/auth/login', null, credentials);
    await api(root + '/join', user.token, {});
    userIds.push(user.user.id);
  }
  const field = await write('/custom-fields', {
    key: 'distance', name: '步行里程', kind: 'NUMBER', defaultValue: 0,
    public: true, memberEditable: false, adminEditable: true, hookEditable: false,
  });
  for (const [index, userId] of userIds.entries()) {
    await write('/profiles/' + userId + '/fields/' + field.id, { value: 60 - 7 * index }, 'PUT');
  }
  const board = await write('/leaderboards', { name: '步行里程榜', fieldId: field.id, public: true, direction: 'DESC', limit: 10 });
  const scores = async () => (await read('/leaderboards/' + board.id)).items.map(row => row.value);
  assert.deepEqual(await scores(), [60, 53, 46, 39, 32, 25]);
  const draft = () => api(dec + '/draft', owner.token);
  const state = await draft();
  assert.equal(state.currentVersionId, null);
  const seed = await write('/decoration/draft', { ...revision(state), document: classicDecoration() }, 'PUT');
  const initial = await write('/decoration/publish', {
    ...revision(seed), operationId: randomUUID(), changeSummary: '经典首页',
  });
  assert.equal(initial.current.versionNo, 1);
  assert.equal(initial.current.document.template, 'classic');
  return { id, root, name, section, post, control, board, scores, read, draft, initial };
}

async function signIn(page, home, username) {
  page.setDefaultTimeout(14000);
  await page.goto(home);
  await button(page, '登录后加入').click();
  await page.getByLabel('用户名', { exact: true }).fill(username);
  await page.getByLabel('密码', { exact: true }).fill('demo12345');
  await page.locator('.auth-submit').click();
  await page.locator('.dc-surface.dc-classic:visible').first().waitFor();
}
async function submit(editor, endpoint, action, method = 'POST') {
  const pending = editor.page().waitForResponse(r => r.url().endsWith('/decoration/' + endpoint) && r.request().method() === method);
  await button(editor, action).click();
  const response = await (await pending).json();
  console.log(action, response.requestId);
  assert.equal(response.code, 0, response.message);
  return response.data;
}
const shot = (page, file) => page.screenshot({ path: path.join(folder, file + '.png'), animations: 'disabled' });
const bg = page => page.locator('.dc-surface:visible').first().evaluate(el => getComputedStyle(el).backgroundColor);
async function run() {
  assert.ok(process.env.PERFECTLY_LIVE_DISPOSABLE === 'yes' && new URL(base).hostname === '127.0.0.1');
  assert.equal((await api('/health')).disposableAcceptanceDatabase, true);
  fs.mkdirSync(folder, { recursive: true });
  const { id, root, name, section, post, control, board, scores, read, draft, initial } = await prepare();
  const home = base + '/#/pages/feed/index?communityId=' + id;
  const browser = await chromium.launch();
  const newPage = () => browser.newPage({ viewport: { width: 1440, height: 960 }, colorScheme: 'light' });
  const manager = await newPage();
  const reader = await newPage();
  const errors = [];
  const requests = [];
  for (const page of [manager, reader]) {
    page.on('pageerror', e => errors.push(e.message));
    page.on('response', r => {
      if (r.url().includes(root + '/decoration') && r.status() >= 400) errors.push([r.status(), r.url()]);
    });
  }
  try {
    console.log('Chromium', browser.version(), { id, name, post: post.id, section: section.id, board: board.id, folder });
    await Promise.all([signIn(manager, home, 'momo'), signIn(reader, home, 'demo')]);
    const nav = reader.locator('.dc-block-shortcuts .dc-links');
    const main = reader.locator('.dc-page');
    const verifyClassic = async () => {
      await expect(reader.locator('.dc-surface.dc-classic:visible')).toBeVisible();
      await expect(main.locator('.community-hero__title')).toHaveText(name);
      await expect(button(nav, '路线推荐')).toHaveCount(0);
      await expect(main.locator('.dc-block-post-list .post-card')).toHaveCount(2);
      await expect(main.locator('.dc-block-post-list')).toContainText(post.title);
      await expect(main.locator('.dc-block-post-list')).toContainText(control.title);
      await expect(main.locator('.dc-block-announcements li')).toHaveCount(2);
    };
    await verifyClassic();
    const originalBackground = await bg(reader);
    const originalNav = await nav.innerText();
    await shot(reader, '01-classic');
    await manager.goto(base + '/#/pages/community-admin/index?communityId=' + id + '&tab=decoration');
    const editor = manager.locator('dialog.dc-editor');
    const props = editor.locator('.dc-props');
    const tools = editor.locator('.dc-tools');
    const canvas = editor.locator('.dc-canvas');
    const click = name => button(editor, name).click();
    const item = name => canvas.locator('.dc-editable[aria-label="' + name + '"]');
    const select = (label, value) => props.getByRole('combobox', { name: label, exact: true }).selectOption(value);
    const add = name => button(tools.locator('.dc-library'), name).click();
    await expect(editor.locator('.dc-bar')).toContainText('线上版本 1');
    manager.on('request', r => {
      const pathname = new URL(r.url()).pathname;
      if (!pathname.startsWith('/api/v1/')) return;
      const preview = pathname.endsWith('/decoration/preview') ? r.postDataJSON() : undefined;
      requests.push({ pathname, method: r.method(), block: preview?.blockId, perspective: preview?.perspective });
    });
    await button(tools.locator('.dc-template').filter({hasText: '城市漫游'}), '仅外观').click();
    await expect(canvas.locator('.dc-city')).toBeVisible();
    await click('页面与导航');
    await tools.getByLabel('新页面名称').fill('路线推荐');
    await tools.getByLabel('页面键（留空自动生成）').fill('routes');
    await click('新建页面');
    await click('添加到社区导航');
    await click('组件库');
    await add('帖子列表');
    await select('绑定分区', String(section.id));
    await expect(canvas.locator('.post-card')).toHaveCount(1);
    await add('排行榜');
    await select('选择榜单', String(board.id));
    await props.getByRole('slider', { name: '展示人数' }).fill('5');
    await expect(canvas.locator('.dc-block-leaderboard li')).toHaveCount(5);
    await add('公告');
    await expect(canvas.locator('.dc-block-announcements li')).toHaveCount(2);
    const order = () => canvas.locator('.dc-editable').evaluateAll(rows => rows.map(el => el.getAttribute('aria-label')));
    assert.deepEqual(await order(), ['帖子列表','排行榜','公告']);
    await item('排行榜').dragTo(item('公告'));
    await expect.poll(order).toEqual(['帖子列表','公告','排行榜']);
    await shot(manager, '02-drag');
    await click('手机预览');
    await item('公告').click();
    await select('手机展示', 'single');
    await item('排行榜').click();
    await props.getByRole('checkbox', { name: '手机隐藏' }).check();
    await expect(canvas.locator('.dc-block-leaderboard')).toHaveAttribute('data-disabled', 'true');
    await expect(canvas.locator('.dc-block-announcements li')).toHaveCount(1);
    const guestStart = requests.length;
    await editor.getByLabel('预览视角').selectOption('guest');
    await expect(canvas.locator('.dc-guest')).toContainText('你还没有加入社区');
    await expect(button(canvas, '加入社区')).toBeDisabled();
    await expect(canvas.locator('[data-block]')).toHaveCount(0);
    await shot(manager, '03-guest');
    const guest = requests.slice(guestStart).filter(r => r.pathname.includes('/decoration/'));
    assert.equal(guest.length, 1);
    assert.equal(guest[0].perspective, 'guest');
    assert.equal(guest[0].block, undefined);
    await editor.getByLabel('预览视角').selectOption('member');
    await expect(canvas.locator('.post-card')).toContainText(post.title);
    await expect(canvas.locator('.dc-block-leaderboard')).toHaveCount(0);
    await expect(canvas.locator('.dc-block-announcements li')).toHaveCount(1);
    await click('桌面预览');
    await expect(canvas.locator('.dc-block-leaderboard li')).toHaveCount(5);
    await click('返回编辑');
    assert.deepEqual(requests.filter(r => r.method !== 'GET' && !r.pathname.endsWith('/decoration/preview')), []);
    console.log('Preview requests', requests.filter(r => r.perspective).length, 'guest requests', guest.length);
    const saved = await submit(editor, 'draft', '保存草稿', 'PUT');
    await expect(editor.locator('.dc-bar')).toContainText('已保存未发布');
    const city = saved.draft;
    const classic = initial.current.document;
    assert.equal(city.template, 'city');
    assert.notEqual(city.theme.background, classic.theme.background);
    assert.equal(city.homePageKey, classic.homePageKey);
    assert.deepEqual(city.pages[0], classic.pages[0]);
    assert.deepEqual(city.postDefaults, classic.postDefaults);
    assert.deepEqual(city.navigation.slice(0, -1), classic.navigation);
    assert.deepEqual(city.navigation.at(-1).target, {type: 'page', pageKey: 'routes'});
    const routes = city.pages.find(p => p.pageKey === 'routes');
    const [list, news, ranks] = routes.order.map(key => routes.blocks[key]);
    assert.deepEqual([list.type, news.type, ranks.type], ['post-list','announcements','leaderboard']);
    assert.equal(list.props.sectionId, section.id);
    assert.equal(ranks.props.leaderboardId, board.id);
    assert.equal(ranks.props.limit, 5);
    assert.equal(routes.mobile.overrides[news.id].variant, 'single');
    assert.equal(routes.mobile.overrides[ranks.id].hidden, true);
    assert.deepEqual((await draft()).draft, city);
    assert.equal((await read('/decoration')).versionId, initial.currentVersionId);
    await reader.reload();
    await verifyClassic();
    assert.equal(await bg(reader), originalBackground);
    await shot(reader, '04-draft-isolated');
    await manager.reload();
    await expect(editor.locator('.dc-bar')).toContainText('已保存未发布');
    await editor.getByLabel('当前页面', {exact:true}).selectOption('routes');
    await expect.poll(order).toEqual(['帖子列表','公告','排行榜']);
    await click('发布');
    await expect(editor.getByRole('alertdialog')).toContainText('路线推荐');
    const published = await submit(editor, 'publish', '确认发布');
    assert.equal(published.current.versionNo, 2);
    assert.deepEqual(published.current.document, city);
    assert.equal((await read('/decoration')).versionId, published.currentVersionId);
    console.log('Published city', published.currentVersionId);
    let cityBackground;
    for (const width of [1440, 768, 375]) {
      const mobile = width === 375;
      await reader.setViewportSize({width, height:mobile ? 812 : 960});
      if (!reader.url().endsWith('communityId=' + id)) await button(main, '返回社区主页').click();
      await reader.reload();
      await expect(reader.locator('.dc-surface.dc-city:visible')).toBeVisible();
      await expect(button(nav, '路线推荐')).toBeVisible();
      cityBackground = await bg(reader);
      assert.notEqual(cityBackground, originalBackground);
      await shot(reader, '05-city-home-' + width);
      await button(nav, '路线推荐').click();
      await expect(reader).toHaveURL(/pageKey=routes/);
      await expect(main.locator('.dc-block-post-list .post-card')).toHaveCount(1);
      await expect(main.locator('.dc-block-post-list')).toContainText(post.title);
      await expect(main.locator('.dc-block-post-list')).not.toContainText(control.title);
      await expect(main.locator('.dc-block-announcements li')).toHaveCount(mobile ? 1 : 2);
      const blocks = main.locator('[data-block]');
      await expect(blocks).toHaveCount(mobile ? 2 : 3);
      assert.deepEqual(await blocks.evaluateAll(els => els.map(el => el.dataset.block)), mobile ? [list.id, news.id] : routes.order);
      const boardBlock = main.locator('.dc-block-leaderboard');
      if (mobile) await expect(boardBlock).toHaveCount(0);
      else {
        await boardBlock.scrollIntoViewIfNeeded();
        await expect(boardBlock.locator('li strong')).toHaveText(['60','53','46','39','32']);
      }
      assert.equal(await reader.evaluate(() => document.documentElement.scrollWidth), width);
      await shot(reader, '06-routes-' + width);
      console.log('Routes', width, 'announcement rows', mobile ? 1 : 2, 'ranks', mobile ? 0 : 5);
    }
    await button(main, '返回社区主页').click();
    await expect(button(nav, '路线推荐')).toBeVisible();
    await click('历史版本');
    await tools.getByRole('button', {name:/第1版.*经典首页/}).click();
    await expect(canvas.locator('.dc-surface.dc-classic')).toBeVisible();
    await expect(button(nav, '路线推荐')).toBeVisible();
    await shot(manager, '07-history');
    await click('回滚到此版本');
    await expect(editor.getByRole('alertdialog')).toContainText('确认回滚到第1版');
    const restored = await submit(editor, 'rollback', '确认回滚');
    assert.equal(restored.current.versionNo, 3);
    assert.equal(restored.current.sourceVersionId, initial.currentVersionId);
    assert.deepEqual(restored.current.document, classic);
    assert.deepEqual((await draft()).current.document, classic);
    const current = await read('/decoration');
    assert.equal(current.versionId, restored.currentVersionId);
    assert.deepEqual(current.navigation, classic.navigation);
    assert.deepEqual(current.background, classic.background);
    for (const width of [375, 1440]) {
      await reader.setViewportSize({width, height:width === 375 ? 812 : 960});
      await reader.reload();
      await verifyClassic();
      assert.equal(await bg(reader), originalBackground);
      assert.equal(await nav.innerText(), originalNav);
      await shot(reader, '08-restored-' + width);
    }
    assert.ok((await read('')).sections.some(s => s.id === section.id && s.name === '路线推荐'));
    const restoredScores = await scores();
    assert.deepEqual(restoredScores, [60, 53, 46, 39, 32, 25]);
    await button(main.locator('.section-filter'), '路线推荐').click();
    await expect(main.locator('.post-card')).toHaveCount(1);
    await main.locator('.post-card').first().click();
    await expect(reader).toHaveURL(new RegExp('post-detail/index[?]id=' + post.id + '(?:&|$)'));
    await expect(reader.locator('.detail-title:visible')).toHaveText(post.title);
    const body = reader.locator('.detail-content:visible');
    await expect(body).toContainText('沿着河岸向北');
    await expect(body).toBeInViewport();
    await shot(reader, '09-original-post');
    assert.deepEqual(errors, []);
    const report = {
      browser: browser.version(), communityId: id, name, sectionId: section.id, boardId: board.id, postId: post.id,
      versionIds: [initial, published, restored].map(state => state.currentVersionId),
      originalBackground, cityBackground, guestRequests: guest.length,
      visibleRanks: [60,53,46,39,32], mobileRanks: 0, restoredScores,
    };
    fs.writeFileSync(path.join(folder, 'result.json'), JSON.stringify(report, null, 2));
    console.log('A14 city route PASS', report);
  } catch (e) {
    for (const [label, page] of [['manager',manager], ['member',reader]]) {
      console.error(label, (await page.locator('body').innerText()).slice(-520));
      await shot(page, label + '-error');
    }
    throw e;
  } finally {
    await browser.close();
  }
}
run().catch(e => { console.error(e); process.exitCode = 1; });
