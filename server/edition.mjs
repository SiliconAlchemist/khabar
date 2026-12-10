import { readFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { audit, fault, transaction } from './newsroom-db.mjs';
import { resolveEvidence } from './evidence.mjs';

export function activeEdition(db) {
  return db.prepare("SELECT value FROM newsroom_meta WHERE key='edition'").get()?.value ?? null;
}

export function membership(db) {
  return db.prepare('SELECT slug,revision FROM members WHERE edition=? ORDER BY position').all(activeEdition(db));
}

function currentRevision(db, slug) {
  return db.prepare('SELECT revision FROM members WHERE edition=? AND slug=?').get(activeEdition(db),slug)?.revision ?? null;
}

const invalidInputs = `(coalesce(json_extract(r.payload,'$.language'),'en') <> 'en'
  OR EXISTS (SELECT 1 FROM revision_inputs ri JOIN posts p ON p.id=ri.post_id WHERE ri.revision=r.id AND p.language <> 'en')
  OR EXISTS (SELECT 1 FROM revision_inputs ri JOIN grants g ON g.post_id=ri.post_id
  WHERE ri.revision=r.id AND (g.revoked IS NOT NULL OR g.excerpt=0 OR g.expires<=?)))`;

export function draft(db, story, actor, base, inputs = []) {
  try { validateStory(story); } catch (error) { throw fault(400,error.message); }
  if (currentRevision(db,story.id) !== base) throw fault(409,'Story revision changed');
  if (!Array.isArray(inputs) || inputs.some(id => typeof id !== 'string')) throw fault(400,'Invalid source snapshot IDs');
  const resolved = resolveEvidence(db,story);
  inputs = [...new Set([...inputs,...resolved.inputs])];
  story = resolved.story;
  const id = randomUUID();
  return transaction(db, () => {
    db.prepare('INSERT INTO revisions VALUES(?,?,?,?,?,?,?)').run(id,story.id,base,JSON.stringify(story),'draft',actor,Date.now());
    const attach = db.prepare('INSERT OR IGNORE INTO revision_inputs VALUES(?,?)');
    for (const postId of inputs) {
      if (!db.prepare("SELECT 1 FROM posts WHERE id=? AND language='en'").get(postId)) throw fault(400,'Expected an English source snapshot');
      attach.run(id,postId);
    }
    audit(db,id,actor,'draft');
    return {id,slug:story.id,base};
  });
}

export function approve(db, id, actor) {
  return transaction(db, () => {
    const revision = db.prepare('SELECT * FROM revisions WHERE id=?').get(id);
    if (!revision) throw fault(404,'Unknown revision');
    if (currentRevision(db,revision.slug) !== revision.base) throw fault(409,'Draft is stale');
    if (db.prepare('SELECT 1 FROM revisions r WHERE r.id=? AND '+invalidInputs).get(id,Date.now())) throw fault(409,'Publication grant unavailable');
    db.prepare("UPDATE revisions SET state='approved' WHERE id=?").run(id);
    audit(db,id,actor,'approved');
    return {id};
  });
}

export function activate(db, ids, actor, expected) {
  if (!Array.isArray(ids) || ids.length > 1000 || new Set(ids).size !== ids.length) throw fault(400,'Expected unique revision IDs');
  return transaction(db, () => {
    if (expected !== activeEdition(db)) throw fault(409,'Edition changed');
    const seen = new Set();
    const revisions = ids.map(id => {
      const row = db.prepare('SELECT * FROM revisions r WHERE id=? AND NOT '+invalidInputs).get(id,Date.now());
      if (!row || row.state !== 'approved') throw fault(409,'Revision needs approval and valid publication grants');
      if (seen.has(row.slug) || db.prepare('SELECT 1 FROM withdrawals WHERE slug=?').get(row.slug)) throw fault(409,'Duplicate or withdrawn story');
      if (currentRevision(db,row.slug) !== id && currentRevision(db,row.slug) !== row.base) throw fault(409,'Draft is stale');
      seen.add(row.slug);
      return row;
    });
    const id = randomUUID();
    db.prepare('INSERT INTO editions VALUES(?,?,?)').run(id,Date.now(),actor);
    db.exec('DELETE FROM published_stories');
    for (let i = revisions.length-1; i >= 0; i--) {
      const row = revisions[i];
      db.prepare('INSERT INTO members VALUES(?,?,?,?)').run(id,row.slug,row.id,i);
      project(db,JSON.parse(row.payload));
    }
    db.prepare("INSERT OR REPLACE INTO newsroom_meta VALUES('edition',?)").run(id);
    audit(db,id,actor,'activated');
    return {id,stories:ids.length};
  });
}

export function publishStory(db, story) {
  return transaction(db, () => {
    const edition = activeEdition(db);
    const members = membership(db).filter(item => findStory(db,item.slug));
    const revision = draft(db,story,'local-publisher',currentRevision(db,story.id));
    approve(db,revision.id,'local-publisher');
    if (members.some(item => item.slug === story.id)) members.find(item => item.slug === story.id).revision = revision.id;
    else members.unshift({revision:revision.id});
    return activate(db,members.map(item => item.revision),'local-publisher',edition);
  });
}

export function withdraw(db, slug, reason, actor) {
  if (typeof reason !== 'string' || !reason.trim()) throw fault(400,'Supply a withdrawal reason');
  return transaction(db, () => {
    if (!db.prepare('SELECT 1 FROM revisions WHERE slug=?').get(slug)) throw fault(404,'Unknown story');
    db.prepare('INSERT OR IGNORE INTO withdrawals VALUES(?,?,?)').run(slug,Date.now(),reason);
    db.prepare('DELETE FROM published_stories WHERE id=?').run(slug);
    audit(db,slug,actor,'withdrawn');
    return {slug};
  });
}

const readable = `id IN (SELECT m.slug FROM members m JOIN revisions r ON r.id=m.revision
  WHERE m.edition=(SELECT value FROM newsroom_meta WHERE key='edition') AND NOT ` + invalidInputs +
  ' AND NOT EXISTS (SELECT 1 FROM withdrawals w WHERE w.slug=m.slug))';


function requireText(object, fields) {
  for (const field of fields) {
    if (typeof object?.[field] !== 'string' || !object[field].trim()) {
      throw new Error(`Missing or invalid story field: ${field}`);
    }
  }
}

export function validateStory(story) {
  requireText(story, ['id', 'title', 'summary', 'section', 'date', 'publisher', 'url', 'image']);
  if (story.language !== undefined && story.language !== 'en') throw new Error('Publish stories in English');
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(story.id)) throw new Error('Expected a lowercase story slug');
  if (!Array.isArray(story.body) || !story.body.every(p => typeof p === 'string')) {
    throw new Error('Expected a body array containing paragraphs');
  }
  if (story.memberReports !== undefined && (!Array.isArray(story.memberReports) ||
      story.memberReports.some(url => typeof url !== 'string' || !url.trim()))) {
    throw new Error('Expected member report URLs');
  }
  if (story.video?.language != null && story.video.language !== 'en') throw new Error('Story videos must be in English');
  const collections = {
    timeline: ['date', 'title', 'detail', 'url'],
    perspectives: ['label', 'headline', 'detail', 'publisher', 'url'],
    sources: ['kind', 'title', 'detail', 'publisher', 'url']
  };
  for (const [name, fields] of Object.entries(collections)) {
    if (!Array.isArray(story[name])) throw new Error(`Expected a ${name} array`);
    for (const entry of story[name]) {
      requireText(entry, fields);
      if (entry.language != null && entry.language !== 'en') throw new Error('Story sources must be in English');
    }
  }
}

function project(db, story) {
  const { body, sources, timeline, perspectives, assessments, citations, memberReports, ...card } = story;
  const themes = new Map();
  for (const { label, color } of perspectives) {
    if (!themes.has(label)) themes.set(label, { label, color });
  }
  card.themes = [...themes.values()].slice(0, 3);
  const search = [story.title, story.shortTitle, story.section, story.location, story.summary,
    story.publisher, ...body, ...sources.flatMap(s => [s.title, s.publisher, s.kind]),
    ...perspectives.flatMap(p => [p.label, p.headline, p.publisher])].join(' ').toLowerCase();
  db.prepare(`INSERT INTO published_stories(id,story,card,search_text) VALUES(?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET story=excluded.story, card=excluded.card, search_text=excluded.search_text`)
    .run(story.id, JSON.stringify(story), JSON.stringify(card), search);
}

export function seedEdition(db) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const seed = JSON.parse(readFileSync(new URL('./seed/edition.json', import.meta.url), 'utf8'));
    const noida = JSON.parse(readFileSync(new URL('./seed/noida-workers-protest.json', import.meta.url), 'utf8'));
    if (!activeEdition(db)) {
      const rows = db.prepare('SELECT story FROM published_stories ORDER BY position DESC').all();
      const stories = rows.length ? rows.map(row => JSON.parse(row.story)).filter(story => (story.language ?? 'en') === 'en') : [...seed, noida];
      const ids = stories.map(story => approve(db,draft(db,story,'bootstrap',null).id,'bootstrap').id);
      activate(db,ids,'bootstrap',null);
    }
    // Replace only the original bundled revision. Preserve edits, withdrawals and edition order.
    if (!db.prepare("SELECT 1 FROM newsroom_meta WHERE key='english-starter-edition'").get()) {
      const original = findStory(db,'delhi-air');
      if (original && createHash('sha256').update(JSON.stringify(original)).digest('hex') ===
          'd38e0bcaf81c2574fdcab2d069fe1fbfabf7d49c0a6573d4379d90506addcffe') {
        publishStory(db,seed.find(story => story.id === 'delhi-air'));
      }
      db.prepare("INSERT INTO newsroom_meta VALUES('english-starter-edition','1')").run();
    }
    // Add the investigation to existing reader editions once. A previous revision
    // may have been edited, withdrawn or intentionally left out of a later edition.
    const currentNoida = findStory(db, noida.id);
    const originalNoida = currentNoida && createHash('sha256').update(JSON.stringify(currentNoida)).digest('hex') ===
      'cb73607f3f50535fe6505e4d2a4a7c32f16b431ed72370f91666f393c55610dc';
    if (originalNoida || !db.prepare('SELECT 1 FROM revisions WHERE slug=? LIMIT 1').get(noida.id)) {
      publishStory(db, noida);
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function feed(db, query = '', filters = {}) {
  const rows = db.prepare('SELECT card FROM published_stories WHERE '+readable+' AND instr(search_text, ?) > 0 ORDER BY position DESC')
    .all(Date.now(),query.trim().toLowerCase());
  return rows.map(row => JSON.parse(row.card)).filter(card => {
    const formats = card.formats ?? (card.video?.url ? ['read','watch'] : ['read']);
    return (!filters.view || formats.includes(filters.view)) && (!filters.language || (card.language ?? 'en') === filters.language)
      && (!filters.section || card.section.toLowerCase() === filters.section.toLowerCase());
  });
}

export function findStory(db, id) {
  const row = db.prepare('SELECT story FROM published_stories WHERE id=? AND '+readable).get(id,Date.now());
  return row ? JSON.parse(row.story) : null;
}

export function visibleStories(db) {
  return db.prepare('SELECT story FROM published_stories WHERE '+readable+' ORDER BY position DESC')
    .all(Date.now()).map(row => JSON.parse(row.story));
}

export function visibleStoryInputs(db) {
  return db.prepare(`SELECT m.slug,sv.url FROM members m JOIN revision_inputs ri ON ri.revision=m.revision
    JOIN source_versions sv ON sv.post_id=ri.post_id
    WHERE m.edition=(SELECT value FROM newsroom_meta WHERE key='edition')
      AND m.slug IN (SELECT id FROM published_stories WHERE ${readable})`).all(Date.now());
}
