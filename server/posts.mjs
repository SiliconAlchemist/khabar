import { collectSources } from './catalog.mjs';
import { normalizePost } from './post-store.mjs';

function fail(status, message) {
  return Object.assign(new Error(message), { status });
}

export async function readJson(req, maxBytes) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') throw fail(415, 'Send application/json');
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > maxBytes) throw fail(413, `Request exceeds ${maxBytes / 1000} KB`);
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw fail(400, 'Invalid JSON'); }
}

async function ingestBatch(req, db) {
  const inputs = await readJson(req, 4000000);
  if (!Array.isArray(inputs) || inputs.length < 1 || inputs.length > 100) {
    throw fail(400, 'Send an array containing 1 to 100 posts');
  }
  const posts = inputs.map((input, i) => {
    try {
      if (Buffer.byteLength(JSON.stringify(input)) > 256000) throw fail(413, 'Post exceeds 256 KB');
      return normalizePost(input);
    } catch (error) {
      throw fail(error.status ?? 400, `Post ${i + 1}: ${error.message}`);
    }
  });
  return collectSources(db, posts, { submitted: true }).posts;
}

export async function handlePost(req, send, db, analyze) {
  if (req.url === '/posts/batch') {
    if (req.method !== 'POST') throw fail(405, 'Unsupported method');
    const posts = await ingestBatch(req, db);
    return send(posts.some(post => post.created) ? 201 : 200, { posts });
  }
  if (req.method === 'POST' && req.url === '/posts') {
    const { id, created } = collectSources(db, [normalizePost(await readJson(req, 256000))], { submitted: true }).posts[0];
    return send(created ? 201 : 200, { id });
  }
  const route = /^\/posts\/([a-f0-9-]{36})(\/analyze|\/versions)?$/.exec(req.url);
  if (!route) throw fail(404, 'Unknown route');
  const post = db.prepare('SELECT id,url,language,text,created_at FROM posts WHERE id=?').get(route[1]);
  if (!post) throw fail(404, 'Post not found');
  if (req.method === 'POST' && route[2] === '/analyze') return send(200, await analyze(post.id));
  if (req.method === 'GET' && route[2] === '/versions') {
    const versions = db.prepare(`SELECT p.id,p.language,p.created_at,c.current_post_id=p.id AS is_current
      FROM source_versions v JOIN posts p ON p.id=v.post_id JOIN collected_sources c ON c.url=v.url
      WHERE v.url=(SELECT url FROM source_versions WHERE post_id=? LIMIT 1)
      ORDER BY p.created_at DESC,p.rowid DESC`).all(post.id);
    return send(200, { versions: versions.map(v => ({ ...v, is_current: Boolean(v.is_current) })) });
  }
  if (req.method === 'GET' && !route[2]) {
    const rows = db.prepare('SELECT result FROM analyses WHERE post_id=? ORDER BY created_at, rowid').all(post.id);
    return send(200, { ...post, analyses: rows.map(row => JSON.parse(row.result)) });
  }
  throw fail(405, 'Unsupported method');
}
