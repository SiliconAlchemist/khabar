import { requireEnglish } from './language.mjs';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdtemp, writeFile, unlink, rmdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { contribute, digest, revoke } from './instagram.mjs';
import { identifySource } from './catalog.mjs';
import { enqueue, claim, finish, failJob } from './jobs.mjs';
import { transaction, fault, audit } from './newsroom-db.mjs';

const run = promisify(execFile);
export function upload(db,account,body) {
  let item;
  try { item=identifySource({kind:'reel',url:body.url}); } catch { throw fault(400,'Select a Reel'); }
  if (!db.prepare('SELECT 1 FROM creator_media WHERE url=? AND owner=?').get(item.url,account.id)) throw fault(403,'Unknown creator media');
  const grant=body.grant;
  const language = requireEnglish(body.language);
  if (grant?.transcribe!==true || grant.analyze!==true ||
    typeof grant.excerpt!=='boolean' || typeof grant.hosted!=='boolean' ||
    (grant.expires!=null && (!Number.isSafeInteger(grant.expires) || grant.expires<=Date.now()))) throw fault(400,'Supply language and media grant');
  if (typeof body.base64!=='string' || body.base64.length>16000000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(body.base64)) throw fault(400,'Invalid media upload');
  const bytes=Buffer.from(body.base64,'base64');
  const wave=bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WAVE';
  const mp4=bytes.toString('ascii',4,8)==='ftyp';
  if (!wave && !mp4) throw fault(415,'Supply original WAV or MP4 media');
  const hash=digest(bytes);
  const encoded=JSON.stringify({analyze:true,transcribe:true,excerpt:grant.excerpt,hosted:grant.hosted,expires:grant.expires ?? null});
  return transaction(db,()=> {
    const prior=db.prepare('SELECT id,revoked,grant_json FROM uploads WHERE hash=? AND owner=? AND url=? AND language=?').get(hash,account.id,item.url,language);
    if (prior) {
      if (prior.revoked || prior.grant_json!==encoded) throw fault(409,'Upload has prior grant terms');
      return {id:prior.id};
    }
    const id=randomUUID();
    db.prepare('INSERT OR IGNORE INTO media_blobs VALUES(?,?)').run(hash,bytes);
    db.prepare('INSERT INTO uploads(id,hash,owner,url,language,grant_json,created) VALUES(?,?,?,?,?,?,?)').run(id,hash,account.id,item.url,language,encoded,Date.now());
    enqueue(db,'transcribe',id,'whisper-1');
    audit(db,id,account.id,'media granted');
    return {id};
  });
}

function purge(db,hash) {
  db.prepare(`DELETE FROM media_blobs WHERE hash=? AND NOT EXISTS
    (SELECT 1 FROM uploads WHERE hash=? AND revoked IS NULL AND post_id IS NULL)`).run(hash,hash);
}

export function removeUpload(db,account,id) {
  return transaction(db,()=>{
    const asset=db.prepare('UPDATE uploads SET revoked=coalesce(revoked,?) WHERE id=? AND owner=? RETURNING *').get(Date.now(),id,account.id);
    if (asset && asset.language !== 'en') throw fault(403,'Only English media can be transcribed');
    if (!asset) throw fault(404,'Unknown upload');
    if (asset.post_id) revoke(db,account,asset.post_id);
    db.prepare("UPDATE jobs SET state='blocked',lease=NULL,expires=NULL WHERE stage='transcribe' AND input=?").run(id);
    purge(db,asset.hash);
    audit(db,id,account.id,'media revoked');
    return {id};
  });
}

export async function transcribe(db, jobId, transcriber=localWhisper) {
  const job=claim(db,jobId,Date.now(),1800000);
  if (!job) return;
  const read=()=>db.prepare(`SELECT u.*,c.username FROM uploads u LEFT JOIN connections c ON c.id=u.owner
    WHERE u.id=? AND u.revoked IS NULL AND (json_extract(grant_json,'$.expires') IS NULL OR json_extract(grant_json,'$.expires')>?)`).get(job.input,Date.now());
  try {
    const asset=read();
    if (asset && asset.language !== 'en') throw fault(403,'Only English media can be transcribed');
    if (!asset) throw fault(403,'Media processing grant unavailable');
    const data=db.prepare('SELECT bytes FROM media_blobs WHERE hash=?').get(asset.hash);
    const segments=await transcriber(data.bytes,asset.language);
    return finish(db,job,()=>{
      if (!read()) throw fault(403,'Media processing grant expired');
      const result=contribute(db,{id:asset.owner,username:asset.username ?? asset.owner},{url:asset.url,language:asset.language,segments,grant:JSON.parse(asset.grant_json)});
      db.prepare('UPDATE uploads SET post_id=? WHERE id=?').run(result.id,asset.id);
      db.prepare("UPDATE collected_sources SET metadata=json_set(metadata,'$.transcriptSource','creator media / local Whisper') WHERE url=?").run(asset.url);
      purge(db,asset.hash);
      return result;
    });
  } catch(error) { failJob(db,job,error); throw error; }
}

async function localWhisper(bytes) {
  const dir=await mkdtemp(join(tmpdir(),'khabar-audio-')), file=join(dir,'source');
  try {
    await writeFile(file,bytes,{mode:0o600});
    const script=fileURLToPath(new URL('../workers/transcribe.py',import.meta.url));
    const {stdout}=await run(process.env.KHABAR_WHISPER_PYTHON ?? 'python',[script,file],
      {timeout:1500000,maxBuffer:2000000,windowsHide:true,encoding:'utf8'});
    return JSON.parse(stdout);
  } catch { throw new Error('Local transcription failed. Check media duration and Whisper configuration.'); }
  finally { await unlink(file).catch(()=>{}); await rmdir(dir); }
}

