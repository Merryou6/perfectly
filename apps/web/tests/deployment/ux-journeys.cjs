// Fresh applications, posts and replies. Run only on the isolated loopback stack.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, expect } = require('@playwright/test');
const { chooseDropdown } = require('../dropdown.cjs');
const base = new URL(process.env.PERFECTLY_LIVE_BASE);
assert.equal(base.hostname, '127.0.0.1');
assert.equal(process.env.PERFECTLY_LIVE_DISPOSABLE, 'yes');
const dir = path.resolve(process.env.UX_EVIDENCE || '.local/ux-audit/journeys');
const tag = Date.now().toString(36);
const button = (p, name) => p.getByRole('button', { name, exact: typeof name === 'string' });
const route = (page, name, query = {}) => page.goto(base.origin + '/#/pages/' + name + '/index?' + new URLSearchParams(query));
const label = (page, name) => page.getByLabel(name, { exact: true });
const password = 'demo12345';
async function api(url, token, data, method = data ? 'POST' : 'GET') {
  const res = await fetch(base.origin + '/api/v1' + url, {
    method, headers: { 'Content-Type': 'application/json', ...token && {Authorization: 'Bearer ' + token} },
    body: JSON.stringify(data),
  });
  const body = await res.json();
  assert.equal(body.code, 0, method + ' ' + url + ' ' + body.message);
  return body.data;
}
async function signIn(p, username, register = false, pass = password) {
  if (!register) await route(p, 'login');
  else await p.locator('.auth-tab').filter({ hasText: '注册' }).click();
  await label(p, '用户名').fill(username);
  await label(p, '密码').fill(pass);
  await p.locator('.auth-submit').click();
  if (!register) await p.locator('.app-header__profile:visible').first().waitFor();
}
async function capture(page, key) {
  await page.waitForTimeout(420);
  const width = page.viewportSize().width;
  await page.screenshot({ path: path.join(dir, key + '-' + width + '.png'), animations: 'disabled' });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), key);
}

async function run(browser, width, manager, admin) {
  const viewport = { width, height: width === 375 ? 812 : width === 768 ? 1024 : 900 };
  const make = () => browser.newPage({ viewport, hasTouch: width < 1000, deviceScaleFactor: 1 });
  const [member, owner] = await Promise.all([make(), make()]);
  const errors = [];
  for (const page of [member, owner]) {
    page.setDefaultTimeout(9500);
    page.on('pageerror', e => errors.push(e.message));
  }
  const username = 'walk' + tag + width;
  const marker = '栈桥' + tag + width;
  const community = await api('/communities', admin.token, {
    name: '江岸散步 ' + width + ' ' + tag, slug: 'river-' + tag + '-' + width,
    ownerId: manager.user.id, joinApprovalRequired: true,
  });
  const root = '/communities/' + community.id;
  const loc = { communityId: community.id, sectionId: community.sections[0].id };
  const manage = tab => route(owner, 'community-admin', { communityId: community.id, tab });
  const create = (title, body) => api('/posts', manager.token, { ...loc, title, body });
  const first = await create(marker + '的第一班渡轮', '由东门出发，经过旧码头。');
  const comment = '周日还可以上船吗' + tag;
  const reply = '周日七点开船' + tag;
  try {
    await signIn(owner, 'momo');
    await route(member, 'post-detail', { id: first.id });
    await button(member, '登录后加入').click();
    await signIn(member, username, true);
    await button(member, '申请加入').click();
    await expect(button(member, '审核中')).toBeDisabled();
    await expect(member.locator('.detail-content')).toHaveCount(0);
    const review = async (action) => {
      await manage('requests');
      await owner.reload();
      const row = owner.getByRole('listitem').filter({ hasText: '@' + username });
      await button(row, action).click();
      await owner.getByLabel('审批说明 ' + username).fill(action === '批准' ? '通过申请' : '请再提交一次');
      await button(row, '确认' + action).click();
      await owner.getByText('已' + action + ' @' + username + ' 的申请').waitFor();
      await member.reload();
    };
    await review('拒绝');
    await expect(member.getByText('请再提交一次')).toBeVisible();
    await capture(member, 'J01-rejected');
    await button(member, '重新申请').click();
    await expect(button(member, '审核中')).toBeDisabled();
    await review('批准');
    await expect(member.locator('.detail-title')).toHaveText(first.title);
    await capture(member, 'J01-approved');
    console.log(width, 'J01 PASS', community.id, first.id);

    await button(member, '写评论').click();
    await label(member, '发表评论').fill(comment);
    await button(member, '发布评论').click();
    await expect(member.locator('.comment-body:visible')).toContainText([comment]);
    await route(owner, 'post-detail', { id: first.id });
    await owner.getByText(comment, { exact: true }).waitFor();
    await button(owner, '回复').first().click();
    await owner.getByLabel(/^回复 /).fill(reply);
    await button(owner, '发布回复').click();
    await expect(owner.locator('.comment-body:visible')).toContainText([comment, reply]);
    await route(member, 'feed', loc);
    await button(member, /^通知中心/).first().click();
    const note = member.getByRole('article').filter({ hasText: '评论回复' }).first();
    await button(note, '标记已读').click();
    await note.getByText(/· 已读/).waitFor();
    await capture(member, 'J05-read');
    await button(note, '打开关联对象').click();
    await member.getByText(comment, { exact: true }).first().waitFor();
    await route(member, 'my-comments');
    const own = member.getByRole('listitem').filter({ hasText: comment }).first();
    await own.getByRole('button', { name: /打开帖子|原帖/ }).click();
    await expect(member.locator('.detail-title:visible')).toHaveText(first.title);
    await capture(member, 'J05-reopen');
    console.log(width, 'J05 PASS');

    const title = '周日的栈桥照片' + tag;
    const name = '渡轮时刻表.txt';
    const word = 'ferry' + tag;
    const memberSession = await api('/auth/login', null, { username, password });
    await api('/sensitive-words?communityId=' + community.id, manager.token, { word, active: true, action: 'PENDING' });
    await route(member, 'community-files', { communityId: community.id });
    await label(member, '上传云盘文件').setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from('Sunday 07:00') });
    await button(member, '更多 ' + name).waitFor();
    await route(member, 'publish', loc);
    const titleField = member.locator('.publish-title input');
    const body = label(member, '正文');
    await body.fill('在东门集合 ' + word);
    const submit = button(member.locator('.publish-footer'), '发布帖子');
    await label(member, '图片').setInputFiles(path.resolve(__dirname, '../fixtures/sample-image.png'));
    await expect(submit).toBeEnabled();
    const picker = button(member, '从社区云盘选择');
    if (!await picker.isVisible()) await button(member, '云盘文件').click();
    await picker.click();
    const dialog = member.getByRole('dialog', { name: '从社区云盘选择' });
    await label(dialog, '引用 ' + name).check();
    await button(dialog, '确认引用').click();
    await submit.click();
    await member.getByText('请填写标题', { exact: true }).waitFor();
    await expect(body).toHaveValue('在东门集合 ' + word);
    await expect(member.locator('.attachment-item__name')).toHaveCount(2);
    await capture(member, 'J04-validation');
    await titleField.fill(title);
    const postResponse = member.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith('/posts'));
    await submit.click();
    const created = (await (await postResponse).json()).data;
    assert.equal(created.status, 'PENDING');
    assert.equal((await api('/posts/mine/' + created.id, memberSession.token)).status, 'PENDING');
    assert.equal((await fetch(base.origin + '/api/v1/posts/' + created.id)).status, 404);
    await manage('moderation');
    await button(owner, '查看帖子 ' + created.id).click();
    await owner.getByLabel('处置原因').fill('时刻表与图片已核实');
    await capture(owner, 'J04-review');
    await button(owner, '通过').click();
    await expect.poll(async () => (await api('/moderation/' + created.id + '?targetType=POST', manager.token)).item.status).toBe('PASS');
    const live = await api('/posts/' + created.id, manager.token);
    assert.equal(live.status, 'PUBLISHED');
    assert.equal(live.attachments.length, 2);
    await route(member, 'my-posts');
    const match = member.locator('.post-card:visible').filter({hasText:title});
    await expect(match).toHaveCount(1);
    await button(match, '阅读全文').click();
    await button(member, '编辑帖子').click();
    await expect(titleField).toHaveValue(title);
    await body.fill('改在西门集合');
    await button(member.locator('.publish-footer'), '保存修改').click();
    await expect.poll(async () => (await api('/posts/' + created.id, manager.token)).body).toBe('改在西门集合');
    await capture(member, 'J04-edited');
    console.log(width, 'J04 PASS', created.id);

    await route(member, 'feed', { communityId: community.id });
    await button(member, /^个人中心，/).click();
    await button(member, '编辑主页').click();
    const displayName = '江边的摄影师' + width;
    await label(member, '昵称').fill(displayName);
    await label(member, '上传头像').setInputFiles(path.resolve(__dirname, '../fixtures/sample-image.png'));
    await button(member, '应用裁剪').click();
    await button(member, '保存资料').click();
    await button(member, /^置顶到主页/).first().click();
    await button(member, '取消置顶').waitFor();
    await route(owner, 'member-profile', { userId: memberSession.user.id });
    await owner.getByText(displayName, {exact:true}).first().waitFor();
    await expect(owner.locator('.post-card:visible').filter({hasText:title})).toHaveCount(1);
    await expect(button(owner, '编辑主页')).toHaveCount(0);
    await capture(owner, 'J03-pinned');
    console.log(width, 'J03 PASS');


    const tab = async name => {
      if (width < 1100) await button(owner, '管理菜单').click();
      await button(owner, name).click();
    };
    await manage('settings');
    const bio = owner.getByLabel('社区简介');
    await bio.fill('尚未保存的介绍');
    await tab('社区公告');
    await button(owner, '继续编辑').click();
    await expect(bio).toHaveValue('尚未保存的介绍');
    await tab('社区公告');
    await button(owner, '放弃更改').click();
    const news = '渡轮时刻有变 ' + tag;
    await label(owner, '标题').fill(news);
    await button(owner, '发布公告').click();
    await owner.getByText('公告已发布').waitFor();
    await tab('社区资料');
    await expect(bio).not.toHaveValue('尚未保存的介绍');
    await bio.fill('收集江边散步路线');
    await button(owner, '保存社区资料').click();
    await expect.poll(async () => (await api(root, manager.token)).description).toBe('收集江边散步路线');
    await tab('分区与发帖规则');
    await button(owner, '编辑分区 ' + community.sections[0].name).click();
    const guideline = '注明路线起点与终点';
    await owner.getByLabel(/发帖说明/).fill(guideline);
    await button(owner, '保存分区').click();
    await expect(button(owner, '编辑分区 ' + community.sections[0].name)).toBeVisible();
    await route(member, 'feed', {communityId: community.id});
    await member.getByText(news, { exact: true }).first().waitFor();
    await capture(member, 'J09-announcement');
    await route(member, 'feed', { ...loc, pageKey: 'discussion' });
    await member.getByText(guideline, { exact: true }).first().waitFor();
    await capture(member, 'J09-rule');
    await chooseDropdown(owner.getByRole('combobox', { name: '当前社区' }).first(), 1);
    await expect(owner.getByRole('combobox', { name: '当前社区' }).first()).toContainText('城市漫游');
    await expect(owner.getByText('收集江边散步路线')).toHaveCount(0);
    console.log(width, 'J09 PASS');

    for (let n = 1; n <= 21; n++) await create(marker + '沿岸记录 ' + n, '北门至江畔步道，约三公里。');
    await member.reload();
    await member.locator('.post-list-footer__more:visible').click();
    await member.getByText(first.title, { exact: true }).waitFor();
    await button(member, '检索帖子').click();
    const search = member.locator('.post-search-form input[type="search"]');
    await search.fill(marker);
    await chooseDropdown(member.getByRole('combobox', { name: '社区', exact: true }), community.id);
    await chooseDropdown(member.getByRole('combobox', { name: '分区', exact: true }), loc.sectionId);
    await button(member.locator('.post-search-form'), '搜索').click();
    const results = member.locator('.post-results:visible');
    await expect(results.locator('.post-card')).toHaveCount(20);
    await button(results, '加载更多').click();
    const last = results.locator('.post-card').filter({ hasText: first.title });
    await last.scrollIntoViewIfNeeded();
    await capture(member, 'J02-search');
    const position = (await last.boundingBox()).y;
    await button(last, '阅读全文').click();
    await member.locator('.detail-author__avatar:visible').click();
    await button(member, '好友操作').click();
    await button(member, '发送好友申请').click();
    await member.getByText(/待处理|已发送/).first().waitFor();
    await route(owner, 'social', { userId: memberSession.user.id });
    await button(owner, '接受').click();
    await owner.getByText('已是好友').waitFor();
    assert.equal((await api('/social/profiles/' + manager.user.id, memberSession.token)).relationship.status, 'APPROVED');
    await button(member, '返回').click();
    await button(member, '好友操作').waitFor();
    await button(member, '返回').click();
    await expect(member.locator('.detail-title:visible')).toHaveText(first.title);
    await button(member, '返回').click();
    await expect(search).toHaveValue(marker);
    await expect(results.locator('.post-card')).toHaveCount(22);
    await capture(member, 'J02-return');
    assert.ok(Math.abs((await last.boundingBox()).y - position) <= 1, 'result moved on return');
    await button(member, '返回').click();
    await expect(member.locator('.post-list:visible').getByText(first.title, { exact:true })).toHaveCount(1);
    console.log(width, 'J02 PASS', position);

    const invalidSession = async token => {
      const res = await fetch(base.origin + '/api/v1/auth/me', { headers: { Authorization: 'Bearer ' + token } });
      assert.ok([401, 403].includes(res.status), String(res.status));
    };
    await button(member, /^个人中心，/).click();
    await button(member, '账号设置').click();
    const replacement = 'River' + tag + '7';
    await label(member, '原密码').fill(password);
    await label(member, '新密码').fill(replacement);
    const changed = member.waitForResponse(r => r.url().endsWith('/users/me/password') && r.request().method() === 'PATCH');
    await button(member, '更新密码').click();
    const updatedSession = (await (await changed).json()).data;
    await invalidSession(memberSession.token);
    await button(member, '退出登录').click();
    await button(member, '登录').waitFor();
    await invalidSession(updatedSession.token);
    await signIn(member, 'demo');
    await button(member, /^个人中心，/).click();
    await button(member, '账号设置').click();
    await expect(member.locator('.profile-identity:visible')).not.toContainText(displayName);
    await expect(member.locator('.profile-identity:visible')).toContainText('@demo');
    await capture(member, 'J03-switched');
    await button(member, '退出登录').click();
    await button(member, '登录').waitFor();
    await signIn(member, username, false, replacement);
    const activeSession = await api('/auth/login', null, { username, password: replacement });
    console.log(width, 'J03 PASS password, sign out and switch');

    const platform = await make();
    platform.setDefaultTimeout(10000);
    platform.on('pageerror', e => errors.push(e.message));
    try {
      await signIn(platform, 'admin');
      const tap = name => button(platform, name).click();
      await tap('平台管理');
      await tap('平台社区');
      await tap('新建社区');
      const communityName = '街区地图' + width + tag;
      await label(platform, '社区名称').fill(communityName);
      await label(platform, '社区标识').fill('map-' + width + '-' + tag);
      await tap('创建社区');
      const selected = platform.getByRole('region', {name:'平台社区详情'});
      await expect(selected.getByRole('heading', { name: communityName + ' · 启用' })).toBeFocused();
      await capture(platform, 'J12-created');
      await button(selected, '进入社区管理').click();
      if (width < 1100) await tap('管理菜单');
      await tap('社区资料');
      await expect(label(platform,'社区名称').filter({visible:true})).toHaveValue(communityName);
      await route(platform, 'platform-admin');
      await tap('全局标签');
      await tap('新增全局标签');
      const topic = '码头' + width + tag;
      await label(platform, '标签名称').fill(topic);
      await tap('保存全局标签');
      await button(platform, '编辑标签 ' + topic).waitFor();
      await capture(platform,'J12-tags');
      await tap('用户管理');
      await label(platform, '用户名').fill(username);
      await tap('查询用户');
      await expect(platform.getByRole('list', {name:'用户列表'}).getByRole('listitem')).toHaveCount(1);
      await tap('查看用户 ' + username);
      const panel = platform.getByRole('region', {name:'用户详情'});
      const change = async (action, result) => {
        await panel.getByLabel('处理原因').fill('核实账号状态 ' + tag);
        await button(panel, '提交账号操作').click();
        const warn = platform.getByRole('dialog');
        await expect(warn).toContainText('@' + username);
        await button(warn, action).click();
        await expect(panel).toContainText(result);
      };
      await route(member, 'platform-admin');
      await member.getByText('只有平台管理员可以访问').waitFor();
      await expect(button(member, '用户管理')).toHaveCount(0);
      await change('禁用账号', '已禁用');
      await capture(platform,'J12-disabled');
      await invalidSession(activeSession.token);
      await change('解禁账号', '正常');
      await tap('平台内容审核');
      await platform.getByRole('combobox', {name:'所属社区'}).waitFor();
      await tap('操作记录');
      await platform.getByText('核实账号状态 ' + tag).first().waitFor();
      await capture(platform, 'J12-records');
      await tap('使用统计');
      await expect(platform.getByRole('region', {name:'统计结果'})).toContainText('当前平台账号');
      await capture(platform, 'J12-statistics');
      console.log(width, 'J12 PASS');
    } catch (e) {
      console.log(platform.url(), (await platform.locator('body').innerText()).slice(-530));
      throw e;
    } finally { await platform.close(); }
    assert.deepEqual(errors, []);

  } catch (error) {
    for (const [id, p] of [['member', member], ['owner', owner]]) {
      console.log(width, id, p.url(), (await p.locator('body').innerText()).slice(-470));
      await p.screenshot({path: path.join(dir, 'failure-' + width + '-' + id + '.png'),mask:[p.locator('input[type=password]')]});
    }
    throw error;
  } finally { await Promise.all([member.close(), owner.close()]); }
}
(async () => {
  assert.equal((await api('/health')).disposableAcceptanceDatabase, true);
  fs.mkdirSync(dir, { recursive: true });
  const login = username => api('/auth/login', null, { username, password });
  const [manager, admin] = await Promise.all(['momo', 'admin'].map(login));
  const browser = await chromium.launch();
  try {
    for (const width of (process.env.UX_WIDTHS || '375 768 1440').split(' ').map(Number)) await run(browser, width, manager, admin);
  } finally { await browser.close(); }
})().catch(error => {console.error(error); process.exitCode = 1;});
