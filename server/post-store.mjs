import { requireEnglish } from './language.mjs';
import { randomUUID, createHash } from 'node:crypto';

function invalid(message) {
  return Object.assign(new Error(message), { status: 400 });
}

export function normalizePost(input) {
  if (!input || typeof input.url !== 'string' || !URL.canParse(input.url)) throw invalid('Expected a source URL');
  const url = new URL(input.url);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw invalid('Invalid source URL');
  const language = requireEnglish(input.language);
  if (typeof input.text !== 'string' || !input.text.trim()) throw invalid('Expected article or transcript text');
  return { url: url.href, language, text: input.text };
}

export function storePost(db, post) {
  const hash = createHash('sha256').update(JSON.stringify(post)).digest('hex');
  const write = db.prepare('INSERT INTO posts(id,fingerprint,url,language,text) VALUES (?,?,?,?,?) ON CONFLICT(fingerprint) DO NOTHING')
    .run(randomUUID(), hash, post.url, post.language, post.text);
  const { id } = db.prepare('SELECT id FROM posts WHERE fingerprint=?').get(hash);
  return { id, created: Boolean(write.changes) };
}
