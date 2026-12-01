import assert from 'node:assert/strict';
import test from 'node:test';
import { ingestWire, loadSourcePack, sourceReport, wire, wireText } from '../server/wire.mjs';
import { collectSources, listSources, migrateCatalog } from '../server/catalog.mjs';
import { openDatabase } from '../server/database.mjs';
import { modelConfig } from '../server/model-config.mjs';
import { storePost } from '../server/post-store.mjs';
import { handlePost } from '../server/posts.mjs';
import { discoverYouTube } from '../workers/collectors/youtube.mjs';

test('video discovery, text submission and corrections share an identity across URL forms', async t => {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const video = { kind: 'youtube', title: 'A report', url: 'https://youtube.com/shorts/abcdefghijk' };
  collectSources(db, [video]);
  assert.equal(listSources(db)[0].status, 'metadata_only');
  assert.equal(db.prepare('SELECT count(*) AS n FROM posts').get().n, 0);
  const text = { url: 'https://youtu.be/abcdefghijk?t=10', language: 'en', text: 'The report was published on Monday.' };
  const first = collectSources(db, [text], { submitted: true }).posts[0];
  assert.equal(collectSources(db, [video]).unchanged, 1);
  const corrected = { ...text, text: 'The revised report was published on Tuesday.' };
  const second = collectSources(db, [corrected], { submitted: true }).posts[0];
  assert.notEqual(second.id, first.id);
  assert.equal(collectSources(db, [corrected]).unchanged, 1);
  const [entry] = listSources(db);
  assert.deepEqual([entry.title, entry.versions, entry.postId], ['A report', 2, second.id]);
  const history = await handlePost({ method: 'GET', url: '/posts/' + first.id + '/versions' }, (_, body) => body.versions, db);
  assert.deepEqual(history.map(v => [v.id, v.is_current]), [[second.id, true], [first.id, false]]);
  const reel = { kind: 'reel', url: 'https://instagram.com/reel/Example/?igsh=test' };
  assert.throws(() => collectSources(db, [reel, { ...reel, url: 'https://example.org/' }]));
  assert.equal(listSources(db).length, 1);
  collectSources(db, [reel, { ...reel, url: 'https://www.instagram.com/reel/Example/' }]);
  assert.equal(listSources(db).length, 2);
});

test('migration preserves a pre-catalog video snapshot and makes its canonical URL reusable', t => {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const input = { url: 'https://youtu.be/abcdefghijk', language: 'en', text: 'Original transcript.' };
  const { id } = storePost(db, input);
  db.exec('PRAGMA user_version=0');
  migrateCatalog(db);
  const [entry] = listSources(db);
  assert.equal(entry.postId, id);
  const result = collectSources(db, [{ ...input, url: entry.url }], { submitted: true });
  assert.deepEqual(result.posts, [{ id, created: false }]);
});

test('explicit local model profiles override hosted settings and omit hosted credentials', () => {
  const env = { KHABAR_LLM_BASE_URL: 'https://provider.example/v1/', KHABAR_LLM_MODEL: 'hosted', KHABAR_LLM_API_KEY: 'example' };
  assert.equal(modelConfig(env).endpoint, 'https://provider.example/v1');
  for (const [name, port] of [['qwen', 8081], ['inkling', 8082]]) {
    const config = modelConfig({ ...env, KHABAR_LLM_PROFILE: name });
    assert.equal(config.endpoint, 'http://127.0.0.1:' + port + '/v1');
    assert.equal(config.key, undefined);
  }
});

test('YouTube collector handles channel uploads and skips videos with unsupported spoken languages', async () => {
  const ids = ['00000000001', '00000000002', '00000000003', '00000000004'];
  const responses = {
    channels: { items: [{ contentDetails: { relatedPlaylists: { uploads: 'uploads' } } }] },
    playlistItems: { items: ids.map(videoId => ({ contentDetails: { videoId } })) },
    videos: { items: ids.map((id, i) => ({
      id, snippet: { title: 'Video', defaultAudioLanguage: ['en-IN', 'hi', undefined, 'de'][i], defaultLanguage: 'en', liveBroadcastContent: 'none' },
      status: { privacyStatus: 'public', embeddable: true }, contentDetails: { duration: 'PT12M' }
    })) }
  };
  const result = await discoverYouTube({ apiKey: 'dummy', channel: '@example',
    fetchImpl: async url => Response.json(responses[url.pathname.split('/').pop()]) });
  assert.deepEqual(result.candidates.map(v => [v.id, v.language]), [[ids[0], 'en']]);
});

test('the public wire and direct links share the English source policy across imports and rediscovery', t => {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  loadSourcePack(db);
  const starters = wire(db, '');
  assert.ok(starters.some(item => item.format === 'watch'));
  assert.ok(starters.some(item => item.format === 'read' && item.textId));
  assert.ok(starters.every(item => item.language === 'en'));

  const english = {publisher: 'Example', title: 'New housing report', url: 'https://example.org/housing', language: 'en-GB'};
  const unknown = {...english, url: 'https://example.org/work', language: undefined};
  const hindi = {...english, url: 'https://example.org/study', language: 'hi'};
  ingestWire(db, [unknown, hindi, english]);
  assert.equal(sourceReport(db, unknown.url), null);
  assert.equal(sourceReport(db, hindi.url), null);
  assert.equal(sourceReport(db, english.url).item.language, 'en');
  collectSources(db,[{url:unknown.url,language:'en'}]);
  assert.ok(sourceReport(db,unknown.url));

  const article = starters.find(item => item.textId);
  assert.ok(wireText(db,article.textId));
  ingestWire(db,[{...article,language:'hi'}, {url:article.url,title:article.title,publisher:article.publisher}]);
  assert.equal(sourceReport(db,article.url), null);
  assert.equal(wireText(db,article.textId), null);
  assert.ok(!wire(db,'read').some(item => item.url === article.url));
  assert.ok(db.prepare('SELECT 1 FROM posts WHERE id=?').get(article.textId));
});
