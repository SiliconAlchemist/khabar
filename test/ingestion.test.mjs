import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import test from 'node:test';
import { openDatabase } from '../server/database.mjs';
import { handlePost } from '../server/posts.mjs';

test('batch ingestion shares IDs with single posts and rolls back incomplete batches', async t => {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  function submit(path, body) {
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), {
      method: 'POST', url: path, headers: { 'content-type': 'application/json' }
    });
    return handlePost(req, (status, data) => ({ status, data }), db);
  }
  const original = { url: 'https://example.org/report', language: 'en', text: 'The report was published on Monday.' };
  const edited = { ...original, text: 'The revised report was published on Tuesday.' };
  const single = await submit('/posts', original);
  const batch = await submit('/posts/batch', [original, edited, edited]);
  const ids = batch.data.posts.map(post => post.id);
  assert.equal(single.data.id, ids[0]);
  assert.notEqual(ids[0], ids[1]);
  assert.equal(ids[1], ids[2]);
  assert.equal(batch.status, 201);
  assert.deepEqual(batch.data.posts.map(post => post.created), [false, true, false]);
  const retry = await submit('/posts/batch', [original, edited]);
  assert.equal(retry.status, 200);
  assert.deepEqual(retry.data.posts.map(p => p.id), ids.slice(0, 2));
  await assert.rejects(submit('/posts/batch', [original, { ...edited, text: '' }]), /Post 2/);
  await assert.rejects(submit('/posts/batch', [original, { ...edited, language: 'hi' }]), /Post 2.*English/);
  const fresh = { ...original, text: 'A new passage' };
  db.exec("CREATE TRIGGER simulate_failure BEFORE INSERT ON posts WHEN NEW.text='fail' BEGIN SELECT RAISE(ABORT,'insert failed'); END");
  await assert.rejects(submit('/posts/batch', [fresh, { ...fresh, text: 'fail' }]), /insert failed/);
  assert.equal(db.prepare('SELECT count(*) AS n FROM posts').get().n, 2);
});
