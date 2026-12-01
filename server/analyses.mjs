import { fork } from 'node:child_process';
import { promptVersion } from '../workers/extract.mjs';
import { modelConfig } from './model-config.mjs';
import { checkGrant, claim, enqueue, failJob, finish } from './jobs.mjs';

export const { endpoint, model, key: apiKey } = modelConfig(process.env);
export const analysisVersion = process.env.KHABAR_MODEL_BUILD ? promptVersion + '/' + process.env.KHABAR_MODEL_BUILD : promptVersion;
export const pipeline = JSON.stringify([endpoint,model,analysisVersion]);

function runWorker(post) {
  return new Promise((resolve, reject) => {
    const child = fork(new URL('../workers/analyze.mjs', import.meta.url), [], { execArgv: [] });
    child.once('error', reject);
    child.once('exit', code => reject(new Error(`Analysis worker exited (${code})`)));
    child.once('message', message => {
      if (message.error) reject(new Error(message.error));
      else resolve(message.result);
    });
    child.send(post, error => { if (error) reject(error); });
  });
}

export function createAnalyzer(db, run = runWorker) {
  const pending = new Map();
  const stored = db.prepare('SELECT result FROM analyses WHERE post_id=? AND endpoint=? AND model=? AND prompt_version=?');
  const insert = db.prepare('INSERT OR IGNORE INTO analyses(post_id,endpoint,model,prompt_version,result) VALUES(?,?,?,?,?)');
  return async function analyze(id) {
    const key = [id, endpoint, model, analysisVersion];
    checkGrant(db,id,endpoint);
    const cached = stored.get(...key);
    if (cached) return JSON.parse(cached.result);
    if (!pending.has(id)) {
      const post = db.prepare('SELECT id,url,language,text,created_at FROM posts WHERE id=?').get(id);
      if (!post) throw Object.assign(new Error('Post not found'), { status: 404 });
      pending.set(id, (async () => {
        const job = claim(db,enqueue(db,'extract',id,pipeline).id);
        if (!job) throw Object.assign(new Error('Extraction is leased, awaiting retry or blocked'), {status:409});
        try {
          const extraction = await run(post);
          checkGrant(db,id,endpoint);
          return finish(db,job,() => {
            insert.run(...key, JSON.stringify({model,prompt_version:analysisVersion,...extraction}));
            return JSON.parse(stored.get(...key).result);
          });
        }
        catch (error) {
          failJob(db,job,error);
          if (error.status) throw error;
          console.error('Extraction failed:', error.message);
          throw Object.assign(new Error('Model unavailable or invalid extraction. Check the model endpoint and context size, then retry.'), { status: 502 });
        }
      })().finally(() => pending.delete(id)));
    }
    return pending.get(id);
  };
}
