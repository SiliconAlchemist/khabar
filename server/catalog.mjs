import { requireEnglish } from './language.mjs';
import { normalizePost, storePost } from './post-store.mjs';

function httpsUrl(value) {
  if (typeof value !== 'string' || value.length > 8192) return null;
  const parsed = URL.parse(value);
  return parsed?.protocol === 'https:' && !parsed.username && !parsed.password ? parsed.href : null;
}

export function sourceImage(input, source) {
  const url = httpsUrl(input?.url);
  if (!url) return null;
  const image = { url, sourceUrl: httpsUrl(input.sourceUrl) ?? source };
  for (const key of ['alt','credit']) {
    if (typeof input[key] === 'string' && input[key].trim()) image[key] = input[key].trim().slice(0,500);
  }
  if (httpsUrl(input.licenseUrl)) image.licenseUrl = input.licenseUrl;
  return image;
}

export function identifySource(item) {
  const url = new URL(item.url);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Invalid source URL');
  url.hash = '';
  const host = url.host;
  const igPost = ['instagram.com','www.instagram.com'].includes(host) && /^\/p\/([\w-]+)\/?$/.exec(url.pathname);
  const reel = ['instagram.com', 'www.instagram.com'].includes(host) && /^\/reel\/([\w-]+)\/?$/.exec(url.pathname);
  let videoId;
  if (host === 'youtu.be') videoId = url.pathname.slice(1);
  else if (['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(host)) {
    videoId = url.pathname === '/watch' ? url.searchParams.get('v') : /^\/(?:shorts|embed)\/([^/]+)\/?$/.exec(url.pathname)?.[1];
  }
  const isVideo = /^[\w-]{11}$/.test(videoId ?? '');
  const kind = item.kind ?? (reel ? 'reel' : igPost ? 'instagram' : isVideo ? 'youtube' : 'article');
  if (kind === 'instagram' && igPost) return {kind,url:'https://www.instagram.com/p/'+igPost[1]+'/'};
  if (kind === 'article') return { kind, url: url.href };
  if (kind === 'reel' && reel) return { kind, url: 'https://www.instagram.com/reel/' + reel[1] + '/' };
  if (kind === 'youtube' && isVideo) return { kind, url: 'https://www.youtube.com/watch?v=' + videoId };
  throw new Error('Source kind must match its article, YouTube or Reel URL');
}

export function collectSources(db, inputs, { submitted = false } = {}) {
  if (!Array.isArray(inputs)) throw new Error('Expected an array of sources');
  const totals = { added: 0, updated: 0, unchanged: 0, newSnapshots: 0 };
  const posts = [];
  db.exec('SAVEPOINT collect_sources');
  try {
    for (const item of inputs) {
      const { kind, url } = identifySource(item);
      const prior = db.prepare('SELECT * FROM collected_sources WHERE url=?').get(url);
      if (prior && prior.kind !== kind) throw new Error('Conflicting source kinds for ' + url);
      const info = JSON.parse(prior?.metadata ?? '{}');
      const image = sourceImage(item.image, url);
      if (image) info.image = info.image?.url === image.url ? {...info.image, ...image} : image;
      for (const key of ['title', 'publisher', 'author', 'language', 'publishedAt', 'attribution', 'licenseName', 'licenseUrl', 'transcriptSource']) {
        if (item[key] == null) continue;
        if (typeof item[key] !== 'string' || !item[key].trim()) throw new Error('Invalid ' + key + ' for ' + url);
        info[key] = item[key].trim();
      }
      if (item.language != null) info.language = requireEnglish(item.language);
      let snapshot = prior?.current_post_id ?? null;
      if (item.text !== undefined) {
        if (item.textScope && item.textScope !== 'full') throw new Error('Only full source text can create a snapshot');
        const canonicalPost = normalizePost({ url, language: info.language, text: item.text });
        // Retain IDs issued before canonical media URLs were introduced.
        const legacy = prior && db.prepare(`SELECT p.id FROM source_versions v JOIN posts p ON p.id=v.post_id
          WHERE v.url=? AND p.url<>? AND p.language=? AND p.text=? LIMIT 1`).get(url, url, info.language, item.text);
        const post = legacy ? { id: legacy.id, created: false } : storePost(db, canonicalPost);
        if (submitted) posts.push(post);
        snapshot = post.id;
        if (post.created) totals.newSnapshots++;
      } else if (snapshot && item.language && info.language !== db.prepare('SELECT language FROM posts WHERE id=?').get(snapshot).language) {
        throw new Error('A language correction requires the corresponding text for ' + url);
      }
      const metadata = JSON.stringify(info);
      if (!prior || prior.metadata !== metadata || prior.current_post_id !== snapshot) {
        db.prepare(`INSERT INTO collected_sources(url,kind,metadata,current_post_id) VALUES(?,?,?,?)
          ON CONFLICT(url) DO UPDATE SET metadata=excluded.metadata,current_post_id=excluded.current_post_id,
          updated_at=CURRENT_TIMESTAMP`).run(url, kind, metadata, snapshot);
        if (snapshot) db.prepare('INSERT OR IGNORE INTO source_versions(url,post_id) VALUES(?,?)').run(url, snapshot);
        totals[prior ? 'updated' : 'added']++;
      } else totals.unchanged++;
    }
    db.exec('RELEASE collect_sources');
    return submitted ? { posts } : totals;
  } catch (error) {
    db.exec('ROLLBACK TO collect_sources');
    db.exec('RELEASE collect_sources');
    throw error;
  }
}

export function migrateCatalog(db) {
  if (db.prepare('PRAGMA user_version').get().user_version >= 1) return;
  db.exec('BEGIN IMMEDIATE');
  try {
    if (db.prepare('PRAGMA user_version').get().user_version === 0) {
      const insert = db.prepare('INSERT OR IGNORE INTO collected_sources(url,kind,metadata,current_post_id,updated_at) VALUES(?,?,?,?,?)');
      const link = db.prepare('INSERT OR IGNORE INTO source_versions(url,post_id) VALUES(?,?)');
      for (const row of db.prepare('SELECT id,url,language,created_at FROM posts ORDER BY created_at DESC,rowid DESC').iterate()) {
        const { url, kind } = identifySource(row);
        insert.run(url, kind, JSON.stringify({ language: row.language }), row.id, row.created_at);
        link.run(url, row.id);
      }
      db.exec('PRAGMA user_version=1');
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function listSources(db) {
  return db.prepare(`SELECT c.*, (SELECT count(*) FROM source_versions v WHERE v.url=c.url) AS versions
    FROM collected_sources c ORDER BY updated_at DESC, c.rowid DESC`).all().map(row => ({
    url: row.url, kind: row.kind, ...JSON.parse(row.metadata), postId: row.current_post_id,
    status: row.current_post_id ? 'ready' : 'metadata_only', versions: row.versions
  }));
}
