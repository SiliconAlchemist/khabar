import { randomUUID } from 'node:crypto';

export function transaction(db, operation) {
  const savepoint = 'tx_' + randomUUID().replaceAll('-', '');
  db.exec('SAVEPOINT ' + savepoint);
  try {
    const result = operation();
    db.exec('RELEASE ' + savepoint);
    return result;
  } catch (error) {
    db.exec('ROLLBACK TO ' + savepoint);
    db.exec('RELEASE ' + savepoint);
    throw error;
  }
}

export function migrateNewsroom(db) {
  if (db.prepare('PRAGMA user_version').get().user_version >= 7) return;
  db.exec('BEGIN IMMEDIATE');
  try {
    if (db.prepare('PRAGMA user_version').get().user_version < 2) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS newsroom_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS submissions (id TEXT PRIMARY KEY, client TEXT NOT NULL, replay_key TEXT,
          url TEXT NOT NULL, note TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'pending', created INTEGER NOT NULL,
          UNIQUE(client,replay_key));
        CREATE INDEX IF NOT EXISTS submissions_client ON submissions(client,created);
        CREATE TABLE IF NOT EXISTS accounts (id INTEGER PRIMARY KEY, platform TEXT NOT NULL, handle TEXT NOT NULL,
          enabled INTEGER NOT NULL DEFAULT 1, cursor TEXT, due INTEGER NOT NULL DEFAULT 0, last_ok INTEGER,
          failures INTEGER NOT NULL DEFAULT 0, error TEXT, UNIQUE(platform,handle));
        CREATE TABLE IF NOT EXISTS jobs (id INTEGER PRIMARY KEY, stage TEXT NOT NULL, input TEXT NOT NULL, version TEXT NOT NULL,
          state TEXT NOT NULL DEFAULT 'queued', due INTEGER NOT NULL DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0,
          lease TEXT, expires INTEGER, error TEXT, UNIQUE(stage,input,version));
        CREATE INDEX IF NOT EXISTS jobs_due ON jobs(state,due);
        CREATE TABLE IF NOT EXISTS oauth_states (state TEXT PRIMARY KEY, session_hash TEXT NOT NULL, expires INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS connections (id TEXT PRIMARY KEY, username TEXT NOT NULL, token TEXT NOT NULL,
          session_hash TEXT UNIQUE NOT NULL, expires INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS creator_media (url TEXT PRIMARY KEY, owner TEXT NOT NULL, media_id TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS grants (post_id TEXT PRIMARY KEY REFERENCES posts(id), owner TEXT NOT NULL,
          attribution TEXT NOT NULL, hosted INTEGER NOT NULL, excerpt INTEGER NOT NULL, revoked INTEGER, expires INTEGER);
        CREATE TABLE IF NOT EXISTS segments (post_id TEXT NOT NULL REFERENCES posts(id), ordinal INTEGER NOT NULL,
          start_ms INTEGER NOT NULL,end_ms INTEGER NOT NULL,text TEXT NOT NULL,PRIMARY KEY(post_id,ordinal));
        CREATE TABLE IF NOT EXISTS revisions (id TEXT PRIMARY KEY, slug TEXT NOT NULL, base TEXT, payload TEXT NOT NULL,
          state TEXT NOT NULL, actor TEXT NOT NULL, created INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS revision_inputs (revision TEXT NOT NULL REFERENCES revisions(id),post_id TEXT NOT NULL REFERENCES posts(id),
          PRIMARY KEY(revision,post_id));
        CREATE TABLE IF NOT EXISTS editions (id TEXT PRIMARY KEY,created INTEGER NOT NULL,actor TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS members (edition TEXT NOT NULL REFERENCES editions(id),slug TEXT NOT NULL,
          revision TEXT NOT NULL REFERENCES revisions(id),position INTEGER NOT NULL,PRIMARY KEY(edition,slug),UNIQUE(edition,position));
        CREATE TABLE IF NOT EXISTS withdrawals (slug TEXT PRIMARY KEY,created INTEGER NOT NULL,reason TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS review_log (id INTEGER PRIMARY KEY,object TEXT NOT NULL,actor TEXT NOT NULL,
          decision TEXT NOT NULL,created INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS evidence_searches (id INTEGER PRIMARY KEY,post_id TEXT NOT NULL REFERENCES posts(id),
          query TEXT NOT NULL,status TEXT NOT NULL,results TEXT NOT NULL,created INTEGER NOT NULL);
        PRAGMA user_version=2;
      `);
    }
    if (db.prepare('PRAGMA user_version').get().user_version < 3) {
      db.exec(`CREATE TABLE IF NOT EXISTS media_blobs(hash TEXT PRIMARY KEY,bytes BLOB NOT NULL);
        CREATE TABLE IF NOT EXISTS uploads(id TEXT PRIMARY KEY,hash TEXT NOT NULL,owner TEXT NOT NULL,url TEXT NOT NULL,
          language TEXT NOT NULL,grant_json TEXT NOT NULL,created INTEGER NOT NULL,post_id TEXT REFERENCES posts(id),revoked INTEGER,
          UNIQUE(hash,owner,url,language));
        CREATE TABLE IF NOT EXISTS source_origins(url TEXT PRIMARY KEY REFERENCES collected_sources(url),origin TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS source_aliases(alias TEXT PRIMARY KEY,url TEXT NOT NULL REFERENCES collected_sources(url));
        CREATE TABLE IF NOT EXISTS investigations(id TEXT PRIMARY KEY,inputs TEXT NOT NULL,pipeline TEXT NOT NULL,
          result TEXT NOT NULL,created INTEGER NOT NULL);
        PRAGMA user_version=3;`);
    }
    if (db.prepare('PRAGMA user_version').get().user_version < 4) {
      db.exec(`CREATE TABLE IF NOT EXISTS artifacts(post_id TEXT REFERENCES posts(id),hash TEXT NOT NULL,issuer TEXT NOT NULL,
        authorization TEXT NOT NULL,mime TEXT NOT NULL,parts TEXT NOT NULL,retrieved INTEGER NOT NULL,PRIMARY KEY(post_id,hash));
        CREATE TABLE IF NOT EXISTS wire(url TEXT PRIMARY KEY REFERENCES collected_sources(url),desk TEXT NOT NULL,
        format TEXT NOT NULL,seen INTEGER NOT NULL,public_text_id TEXT REFERENCES posts(id));
        PRAGMA user_version=4;`);
    }
    if (db.prepare('PRAGMA user_version').get().user_version < 5) {
      const columns=db.prepare('PRAGMA table_info(accounts)').all();
      if (!columns.some(column=>column.name==='poll_lease')) db.exec('ALTER TABLE accounts ADD COLUMN poll_lease INTEGER');
      db.exec('PRAGMA user_version=5');
    }
    if (db.prepare('PRAGMA user_version').get().user_version < 6) {
      // Retire the previous built-in polling list while preserving cursors and custom accounts.
      db.exec(`UPDATE accounts SET enabled=0 WHERE
        (platform='youtube' AND handle IN ('PeekTVOfficial','UNFILTEREDbySamdish','amitkilhor','VivekOnPoint','mohak_mangal',
          'newslaundryhindi','KhabarLahariyaDigital','ChalChitraAbhiyaan','SundaySarthak','TheLallantop','LabourLawAdvisor'))
        OR (platform='instagram' AND handle IN ('peektv_in','unfiltered_bysamdish','amitkilhor','vivekonpoint'));
        PRAGMA user_version=6;`);
    }
    if (db.prepare('PRAGMA user_version').get().user_version < 7) {
      db.exec(`CREATE TABLE editorial_reviews (
        target TEXT PRIMARY KEY, version TEXT NOT NULL, inputs TEXT NOT NULL,
        payload TEXT NOT NULL, model TEXT NOT NULL, created INTEGER NOT NULL);
        CREATE VIEW editorial_sources AS
        SELECT c.url,c.metadata,p.id,p.text,w.format,coalesce(o.origin,json_extract(c.metadata,'$.publisher'),c.url) AS origin
        FROM collected_sources c JOIN posts p ON p.id=c.current_post_id
        LEFT JOIN wire w ON w.url=c.url LEFT JOIN source_origins o ON o.url=c.url
        LEFT JOIN grants g ON g.post_id=p.id
        WHERE p.language='en' AND json_extract(c.metadata,'$.language')='en'
        AND (w.public_text_id=p.id OR g.excerpt=1) AND (g.post_id IS NULL OR g.excerpt=1) AND g.revoked IS NULL
        AND (g.expires IS NULL OR g.expires>unixepoch('subsec')*1000);
        PRAGMA user_version=7;`);
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function fault(status, message) { return Object.assign(new Error(message), { status }); }
export function audit(db, object, actor, decision) {
  db.prepare('INSERT INTO review_log(object,actor,decision,created) VALUES(?,?,?,?)').run(object,actor,decision,Date.now());
}

