const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const { resolve } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { classicDecoration } = require('@perfectly/contracts/decoration-policy');
const { api, login, root } = require('./decoration-live.cjs');

async function run() {
  const base = new URL(process.env.PERFECTLY_LIVE_BASE);
  assert.equal(base.hostname, '127.0.0.1');
  assert.equal((await api('/health')).disposableAcceptanceDatabase, true);
  const [manager, member] = await Promise.all(['momo', 'demo'].map(login));
  const image = await readFile(resolve(__dirname, '../../web/tests/fixtures/sample-image.png'));
  const video = await readFile(resolve(__dirname, '../../web/tests/fixtures/sample-video.webm'));
  const revision = state => ({ expectedRevision: state.revision, baseVersionId: state.currentVersionId });

  async function upload(token, bytes, name, type, uploadId, status = 201) {
    const body = new FormData();
    body.set('file', new Blob([bytes], { type }), name);
    body.set('uploadId', uploadId);
    const response = await fetch(new URL('/api/v1' + root + '/assets', base), {
      method: 'POST', headers: { Authorization: 'Bearer ' + token }, body,
    });
    const payload = await response.json();
    assert.equal(response.status, status, payload.message);
    return payload.data;
  }

  await upload(member, image, 'denied.png', 'image/png', randomUUID(), 403);
  await upload(manager, Buffer.from('invalid'), 'invalid.png', 'image/png', randomUUID(), 400);
  const id = randomUUID();
  const picture = await upload(manager, image, 'direct-decoration.png', 'image/png', id);
  assert.deepEqual(picture, { id, name: 'direct-decoration.png', kind: 'IMAGE', status: 'READY', error: null });
  assert.deepEqual(await upload(manager, image, 'direct-decoration.png', 'image/png', id), picture);
  await api(root + '/assets/' + id, member, 'GET', undefined, 403);
  const clip = await upload(manager, video, 'direct-decoration.webm', 'video/webm', randomUUID());
  let processed = clip;
  for (let attempt = 0; attempt < 30 && processed.status === 'PROCESSING'; attempt++) {
    await delay(500);
    processed = await api(root + '/assets/' + clip.id, manager);
  }
  assert.equal(processed.status, 'READY', processed.error);
  assert.equal(processed.kind, 'VIDEO');

  const path = '/files/' + id + '/access';
  await api(path, member, 'GET', undefined, 404);
  const preview = await api(path + '?manage=1', manager);
  assert.deepEqual(Buffer.from(await (await fetch(new URL(preview.url, base))).arrayBuffer()), image);
  const drive = await api('/files?communityId=1', manager);
  assert.ok(!drive.items.some(file => file.id === id || file.id === clip.id));
  let state = await api(root + '/draft', manager);
  const document = classicDecoration();
  document.background.media = { fileId: id, kind: 'IMAGE' };
  document.background.layers.left = { fileId: clip.id, kind: 'VIDEO' };
  state = await api(root + '/draft', manager, 'PUT', { ...revision(state), document });
  await api(path, member, 'GET', undefined, 404);
  await api(root + '/publish', manager, 'POST', {
    ...revision(state), operationId: randomUUID(), changeSummary: '装修独立素材上传验收',
  });
  const published = await api(root, member);
  assert.equal(published.background.media.fileId, id);
  assert.equal(published.background.layers.left.fileId, clip.id);
  const access = await api(path, member);
  const response = await fetch(new URL(access.url, base));
  assert.equal(response.status, 200);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), image);
  const content = await api('/files/' + clip.id + '/access', member);
  const range = await fetch(new URL(content.url, base), { headers: { Range: 'bytes=0-15' } });
  assert.equal(range.status, 206);
  assert.equal(range.headers.get('content-type'), 'video/mp4');
  console.log('装修图片上传、视频转码、草稿隔离、发布读回和云盘隔离通过');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
