import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import { openDatabase } from '../server/database.mjs';
import { transaction, fault } from '../server/newsroom-db.mjs';
import { runEditor } from '../server/editorial.mjs';
import { seedEdition } from '../server/edition.mjs';
import { isEnglish } from '../server/language.mjs';
import { ingestWire,loadSourcePack,wire } from '../server/wire.mjs';
import { discoverInstagram } from '../server/instagram.mjs';
import { transcribe, removeUpload } from '../server/uploads.mjs';
import { createAnalyzer, pipeline } from '../server/analyses.mjs';
import { enqueue } from '../server/jobs.mjs';
import { discoverYouTube } from './collectors/youtube.mjs';
import { refreshImages } from './refresh-images.mjs';

const channels = ['johnnyharris','thenewsminute','Asianometry','dwnews','Fireship','ColdFusion','TheInfographicsShow'];
const sites=JSON.parse(readFileSync(new URL('./publishers.json',import.meta.url),'utf8'));
const execute=promisify(execFile);

export function initialize(db, {seed = true, sourcePack = true} = {}) {
  if (seed) seedEdition(db);
  return transaction(db,()=>{
    for (const handle of channels) register(db,'youtube',handle);
    for (const id of ['global-voices','pib']) register(db,'article',id);
    for (const site of sites) register(db,'web',site.publisher);
    return sourcePack ? loadSourcePack(db) : null;
  });
}

export async function collectEdition(db, report = () => {}) {
  const accounts=db.prepare('SELECT * FROM accounts WHERE enabled=1 ORDER BY id').all();
  let failures=0;
  const collect=async account=>{
    try {
      const result=await poll(db,account,page,true);
      if (!result || result.partial) failures++;
      report({platform:account.platform,handle:account.handle,...result,status:!result?'deferred':result.partial?'partial':'complete'});
    } catch (error) {
      failures++;
      report({platform:account.platform,handle:account.handle,status:'failed',error:error.message});
    }
  };
  for (let i=0;i<accounts.length;i+=4) await Promise.all(accounts.slice(i,i+4).map(collect));
  return failures;
}

export async function transcribeDue(db, report = () => {}) {
  let failures=0;
  for (const {id} of db.prepare("SELECT id FROM jobs WHERE stage='transcribe' AND ((state IN ('queued','retryable') AND due<=?) OR (state='running' AND expires<=?)) ORDER BY id").all(Date.now(),Date.now())) {
    const start=Date.now();
    try { await transcribe(db,id); report({job:id,ms:Date.now()-start,status:'complete'}); }
    catch (error) { failures++; report({job:id,ms:Date.now()-start,status:'failed',error:error.message}); }
  }
  return failures;
}

export function register(db, platform, handle) {
  if (platform==='youtube' && /^@[\w.-]+$/.test(handle)) handle = handle.slice(1);
  if (!(['youtube','instagram'].includes(platform) && /^[\w.-]{1,100}$/.test(handle)) &&
      !(platform==='article' && ['global-voices','pib'].includes(handle)) &&
      !(platform==='web' && sites.some(s=>s.publisher===handle))) throw fault(400,'Unsupported source account');
  if (platform==='instagram') handle = handle.toLowerCase();
  db.prepare('INSERT OR IGNORE INTO accounts(platform,handle) VALUES(?,?)').run(platform,handle);
}

async function page(account, after) {
  if (account.platform==='instagram') return discoverInstagram(account.handle,after);
  if (account.platform==='web' || (account.platform==='youtube' && !process.env.YOUTUBE_API_KEY)) {
    const script=fileURLToPath(new URL('./collectors/listing.py',import.meta.url));
    const {stdout}=await execute(process.env.KHABAR_PYTHON ?? 'python',[script,account.platform,account.handle],{timeout:150000,maxBuffer:2000000,windowsHide:true});
    return {items:JSON.parse(stdout),next:null};
  }
  if (account.platform==='youtube') {
    const result = await discoverYouTube({channel:'@'+account.handle,limit:50,pages:1,cursor:after,apiKey:process.env.YOUTUBE_API_KEY});
    return {next:result.next,items:result.candidates.map(v=>({url:v.url,title:v.title,kind:'youtube',publisher:account.handle,language:v.language,publishedAt:v.sourcePublishedAt,image:v.image}))};
  }
  const script = fileURLToPath(new URL('./collectors/articles.py',import.meta.url));
  try {
    const {stdout}=await execute(process.env.KHABAR_PYTHON ?? 'python',[script,account.handle,'10'],{maxBuffer:48000000,timeout:180000,windowsHide:true});
    return {items:JSON.parse(stdout),next:null};
  } catch(error) {
    const items=JSON.parse(error.stdout?.trim() || '[]');
    if (!items.length) throw new Error('Article collector could not retrieve publisher content');
    return {items,next:null,partial:true};
  }
}

export async function poll(db, account, fetchPage=page, force=false) {
  // Claim the due slot before doing I/O. The slot expires if the worker dies.
  const leaseUntil = Date.now()+240000;
  account=db.prepare('UPDATE accounts SET poll_lease=? WHERE id=? AND enabled=1 AND (poll_lease IS NULL OR poll_lease<=?) AND (due<=? OR ?=1) RETURNING *')
    .get(leaseUntil,account.id,Date.now(),Date.now(),Number(force));
  if (!account) return;
  const cursor = JSON.parse(account.cursor ?? '{}');
  try {
    const {items,next,partial} = await fetchPage(account,cursor.after);
    return transaction(db,() => {
      if (!db.prepare('SELECT 1 FROM accounts WHERE id=? AND poll_lease=?').get(account.id,leaseUntil)) return;
      ingestWire(db,items);
      for (const item of items.filter(i=>i.text && isEnglish(i.language))) {
        const source=db.prepare('SELECT current_post_id FROM collected_sources WHERE url=?').get(item.url);
        if (source?.current_post_id) enqueue(db,'extract',source.current_post_id,pipeline);
      }
      const newHead = cursor.newHead ?? items[0]?.url ?? cursor.head;
      const more = cursor.head && next && !items.some(item=>item.url===cursor.head);
      const checkpoint = partial ? cursor : more ? {...cursor,after:next,newHead} : {head:newHead};
      db.prepare('UPDATE accounts SET poll_lease=NULL,cursor=?,due=?,last_ok=?,failures=?,error=? WHERE id=?').run(JSON.stringify(checkpoint),
        Date.now()+(partial ? 60000 : more ? 0 : 3600000),partial ? account.last_ok : Date.now(),
        partial ? account.failures+1 : 0,partial ? 'Partial article poll' : null,account.id);
      return {count:items.length,partial:Boolean(partial)};
    });
  } catch(error) {
    db.prepare('UPDATE accounts SET poll_lease=NULL,due=?,failures=failures+1,error=? WHERE id=? AND poll_lease=?')
      .run(Date.now()+Math.min(3600000,60000*2**Math.min(account.failures,6)),String(error.stderr || error.message).trim().slice(0,200),account.id,leaseUntil);
    throw error;
  }
}

async function editEdition(db) {
  const result = await runEditor(db);
  console.log('Local editor:',result);
  return result.failed;
}

async function tick(db) {
  let failures = 0;
  for (const expired of db.prepare("SELECT id,owner FROM uploads WHERE revoked IS NULL AND json_extract(grant_json,'$.expires')<=?").all(Date.now())) {
    removeUpload(db,{id:expired.owner},expired.id);
  }
  for (const account of db.prepare('SELECT * FROM accounts WHERE enabled=1 AND due<=? ORDER BY due,id').all(Date.now())) {
    try { if ((await poll(db,account))?.partial) failures++; }
    catch(error) { console.error(account.handle,error.message); failures++; }
  }
  const analyze = createAnalyzer(db);
  for (const job of db.prepare("SELECT id FROM jobs WHERE stage='transcribe' AND ((state IN ('queued','retryable') AND due<=?) OR (state='running' AND expires<=?)) LIMIT 4").all(Date.now(),Date.now())) {
    try { await transcribe(db,job.id); } catch(error) { console.error('Transcription',error.message); failures++; }
  }
  const due = db.prepare(`SELECT input FROM jobs WHERE stage='extract' AND version=? AND input IN (SELECT id FROM posts WHERE language='en') AND
    ((state IN ('queued','retryable') AND due<=?) OR (state='running' AND expires<=?)) ORDER BY id LIMIT 20`).all(pipeline,Date.now(),Date.now());
  for (const job of due) {
    try { await analyze(job.input); }
    catch(error) { console.error(job.input,error.message); failures++; }
  }
  return failures + await editEdition(db);
}

async function main([command,...args]) {
  const db = openDatabase();
  try {
    if (command==='init') console.log(JSON.stringify(initialize(db)));
    else if (command==='media') {
      const result=await refreshImages(db);
      console.log(JSON.stringify(result));
      if (result.unavailable) process.exitCode=1;
    }
    else if (command==='ingest') {
      console.log('Source pack:',initialize(db));
      let failures=await collectEdition(db,console.log);
      failures += await editEdition(db);
      console.log('Available records:',wire(db,'').length);
      process.exitCode=failures ? 1 : 0;
    }
    else if (command==='add' && args.length===2) register(db,...args);
    else if (command==='edit') { initialize(db); process.exitCode=(await editEdition(db)) ? 1 : 0; }
    else if (command==='once') process.exitCode = (await tick(db)) ? 1 : 0;
    else if (command==='run') { for (;;) { await tick(db); await wait(30000); } }
    else if (command==='status') console.log(JSON.stringify({accounts:db.prepare('SELECT * FROM accounts').all(),
      jobs:db.prepare('SELECT stage,state,count(*) AS count FROM jobs GROUP BY stage,state').all()},null,2));
    else if (command==='retry' && /^\d+$/.test(args[0])) {
      db.prepare("UPDATE jobs SET state='queued',attempts=0,due=0 WHERE id=? AND state IN ('blocked','terminal','retryable')").run(Number(args[0]));
    } else throw new Error('Use init | ingest | edit | media | add <youtube|instagram|article> <handle> | once | run | status | retry <job-id>');
  } finally { db.close(); }
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1;});

