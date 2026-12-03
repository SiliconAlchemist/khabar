import { randomUUID } from 'node:crypto';
import { fault, transaction } from './newsroom-db.mjs';

export function enqueue(db, stage, input, version) {
  db.prepare('INSERT OR IGNORE INTO jobs(stage,input,version) VALUES(?,?,?)').run(stage,input,version);
  return db.prepare('SELECT * FROM jobs WHERE stage=? AND input=? AND version=?').get(stage,input,version);
}

export function claim(db, id, now = Date.now(), ttl = 180000) {
  return db.prepare(`UPDATE jobs SET state='running',attempts=attempts+1,lease=?,expires=?,error=NULL
    WHERE id=? AND ((state IN ('queued','retryable') AND due<=?) OR (state='running' AND expires<=?))
    RETURNING *`).get(randomUUID(), now+ttl, id, now, now);
}

export function finish(db, job, write) {
  return transaction(db, () => {
    const done = db.prepare("UPDATE jobs SET state='succeeded',lease=NULL,expires=NULL WHERE id=? AND lease=? AND expires>?")
      .run(job.id,job.lease,Date.now());
    if (!done.changes) throw fault(409,'Worker lease expired');
    return write();
  });
}

export function failJob(db, job, error) {
  const state = error.status === 403 ? 'blocked' : job.attempts >= 5 ? 'terminal' : 'retryable';
  const delay = Math.min(3600000,1000*2**job.attempts) + Math.floor(Math.random()*1000);
  db.prepare('UPDATE jobs SET state=?,due=?,error=?,lease=NULL,expires=NULL WHERE id=? AND lease=?')
    .run(state,Date.now()+delay,String(error.message).slice(0,250),job.id,job.lease);
}

export function checkGrant(db, id, endpoint) {
  if (db.prepare("SELECT 1 FROM posts WHERE id=? AND language<>'en'").get(id)) throw fault(403,'Only English sources are eligible for analysis');
  const grant = db.prepare('SELECT * FROM grants WHERE post_id=?').get(id);
  if (!grant) return; // Operator-supplied legacy inputs follow the existing local submission contract.
  const local = ['127.0.0.1','localhost','[::1]'].includes(new URL(endpoint).hostname);
  if (grant.revoked || (grant.expires != null && grant.expires<=Date.now()) || (!local && !grant.hosted))
    throw fault(403,'This source grant does not authorize this extraction');
}

