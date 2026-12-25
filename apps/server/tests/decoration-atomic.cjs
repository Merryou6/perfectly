const { api, login } = require('./decoration-live.cjs');
const { classicDecoration } = require('@perfectly/contracts/decoration-policy');
const { randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');
const mariadb = require('mariadb');

async function run() {
  const database = new URL(process.env.DATABASE_URL);
  assert.equal(process.env.PERFECTLY_LIVE_DISPOSABLE, 'yes');
  assert.ok(['localhost','127.0.0.1'].includes(database.hostname));
  assert.match(database.pathname.slice(1), /^perfectly_test_[a-z0-9_]+$/);
  assert.equal((await api('/health')).disposableAcceptanceDatabase, true);
  const connection = await mariadb.createConnection({ host: database.hostname, port: Number(database.port || 3306),
    user: decodeURIComponent(database.username), password: decodeURIComponent(database.password), database: database.pathname.slice(1) });
  const query = (text, values) => connection.query(text, values);
  try {
    const admin = await login('admin');
    const {token, user} = await api('/auth/login', null, 'POST', {username:'momo',password:'demo12345'});
    const slug = 'atomic-' + randomUUID().slice(0,8);
    const {id} = await api('/communities', admin, 'POST', {slug, name:slug, ownerId:user.id, joinApprovalRequired:false});
    assert.ok(Number.isSafeInteger(id));
    assert.equal((await query('SELECT id FROM community WHERE id=? AND slug=?',[id,slug])).length, 1);
    const root = '/communities/' + id + '/decoration';
    const before = await api(root, token);
    assert.equal(before.versionId, null);
    assert.equal(before.template,'classic');
    const document = classicDecoration();
    document.pages[0].name = '首次发布';
    const draft = await api(root + '/draft',token,'PUT',{expectedRevision:0,baseVersionId:null,document});
    const release = {expectedRevision:draft.revision,baseVersionId:null,operationId:randomUUID(),changeSummary:'验证发布事务'};
    const trigger = 'test_decoration_audit_' + id;
    await query('CREATE TRIGGER ' + trigger + " BEFORE INSERT ON audit_log FOR EACH ROW BEGIN IF NEW.community_id=" + id +
      " AND NEW.action='DECORATION_RELEASE' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='test audit failure'; END IF; END");
    try {
      await api(root + '/publish',token,'POST',release,500);
      assert.deepEqual(await api(root + '/draft',token),draft);
      assert.deepEqual(await api(root,token),before);
      assert.equal((await query('SELECT id FROM community_decoration_version WHERE operation_id=?',[release.operationId])).length,0);
    } finally {
      await query('DROP TRIGGER ' + trigger);
    }
    const published = await api(root + '/publish',token,'POST',release);
    assert.equal(published.current.versionNo,1);
    assert.equal((await api(root + '/publish',token,'POST',release)).currentVersionId,published.currentVersionId);
    await api(root + '/pages/home/blocks/feed/data?versionId=default',token,'GET',undefined,409);
    await api(root + '/pages/home/blocks/tools/action',token,'POST',{versionId:null,itemId:'discussion'},409);
    const version = [published.currentVersionId];
    const read = async () => (await query('SELECT CAST(document AS CHAR) AS content FROM community_decoration_version WHERE id=?', version))[0].content;
    const original = await read();
    await query('UPDATE community_decoration_version SET document=JSON_OBJECT() WHERE id=?', version);
    try {
      const damaged = await api(root, token);
      assert.equal(damaged.damaged,true);
      assert.equal(await read(),'{}');
      assert.equal((await api(root + '/draft',token)).damaged,true);
    } finally {
      await query('UPDATE community_decoration_version SET document=? WHERE id=?',[original,...version]);
    }
    assert.equal((await api(root, token)).damaged,false);
    assert.equal((await query("SELECT id FROM audit_log WHERE community_id=? AND action='DECORATION_RELEASE'",[id])).length,1);
    console.log('PASS A02 A15',slug,'新社区默认模板、审计故障整笔回滚、重试一次、过期动作冲突、损坏版本只读降级、恢复');
  } finally { await connection.end(); }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
