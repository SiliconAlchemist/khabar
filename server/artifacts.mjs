import { requireEnglish } from './language.mjs';
import https from 'node:https';
import { lookup } from 'node:dns/promises';
import { BlockList, isIPv4 } from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { digest } from './instagram.mjs';
import { fault, transaction, audit } from './newsroom-db.mjs';
import { collectSources } from './catalog.mjs';

const excluded=new BlockList();
for (const [addr,bits] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],
  ['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.88.99.0',24],['192.168.0.0',16],['198.18.0.0',15],
  ['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',4],['240.0.0.0',4]]) excluded.addSubnet(addr,bits);

export async function fetchDocument(input) {
  let url;
  try { url=new URL(input); } catch {throw fault(400,'Invalid document URL');}
  if (url.protocol!=='https:' || url.username || url.password || (url.port && url.port!=='443')) throw fault(400,'Supply an HTTPS document URL');
  const signal=AbortSignal.timeout(20000);
  const addresses=await lookup(url.hostname,{family:4,all:true});
  if (!addresses.length || addresses.some(r=>!isIPv4(r.address) || excluded.check(r.address))) throw fault(400,'Expected a public document host');
  // Pin the checked IPv4 address for this request. TLS still verifies the original hostname.
  return new Promise((resolve,reject)=>{
    const req=https.get(url,{agent:false,family:4,autoSelectFamily:false,signal,lookup:(_host,_opts,cb)=>cb(null,addresses[0].address,4)},res=>{
      const type=res.headers['content-type']?.split(';')[0]?.trim();
      if (res.statusCode!==200 || !['application/pdf','text/html','text/plain','text/csv','image/png','image/jpeg'].includes(type)) {
        res.destroy(); reject(fault(422,'Original document unavailable or unsupported; use its final URL')); return;
      }
      const chunks=[];
      let size=0;
      res.on('error',reject);
      res.on('data',chunk=>{
        size+=chunk.length;
        if (size>8000000) res.destroy(fault(413,'Document exceeds 8 MB'));
        else chunks.push(chunk);
      });
      res.on('end',()=>resolve({bytes:Buffer.concat(chunks),type}));
    });
    req.on('error',reject);
  });
}

export function extractDocument(bytes,type) {
  return new Promise((resolve,reject)=>{
    const script=fileURLToPath(new URL('../workers/document.py',import.meta.url));
    const child=spawn(process.env.KHABAR_PYTHON ?? 'python',[script,type],{windowsHide:true,stdio:['pipe','pipe','ignore'],timeout:90000});
    let size=0;
    const chunks=[];
    child.stdout.on('data',chunk=>{
      size+=chunk.length;
      if (size>2000000) child.kill();
      else chunks.push(chunk);
    });
    child.on('error',reject);
    child.stdin.on('error',()=>{});
    child.on('close',code=>{
      if (code!==0) return reject(fault(422,'Document extraction failed. Check parser dependencies or supply a transcript.'));
      try {resolve(JSON.parse(Buffer.concat(chunks).toString()));} catch {reject(fault(422,'Document extraction failed'));}
    });
    child.stdin.end(bytes);
  });
}

export async function acquire(db, body, actor, fetcher=fetchDocument, parser=extractDocument) {
  const language = requireEnglish(body.language);
  if (typeof body.issuer!=='string' || !body.issuer.trim() ||
    typeof body.authorization!=='string' || !body.authorization.trim() || typeof body.excerpt!=='boolean') throw fault(400,'Supply issuer, language, processing authorization and excerpt permission');
  const {bytes,type}=await fetcher(body.url);
  const parts=await parser(bytes,type,language);
  const text=parts.map(p=>p.text).join('\n\n');
  if (!text.trim()) throw fault(422,'Original has no extractable text');
  const hash=digest(bytes);
  return transaction(db,()=>{
    const [post]=collectSources(db,[{url:body.url,language,text,publisher:body.issuer,attribution:body.issuer}],{submitted:true}).posts;
    const grant=db.prepare('SELECT * FROM grants WHERE post_id=?').get(post.id);
    if (grant && (grant.owner!=='editor:'+actor || grant.excerpt!==Number(body.excerpt) || grant.revoked)) throw fault(409,'Conflicting source grant');
    db.prepare('INSERT OR IGNORE INTO grants VALUES(?,?,?,?,?,NULL,NULL)').run(post.id,'editor:'+actor,body.issuer,0,Number(body.excerpt));
    db.prepare('INSERT OR IGNORE INTO artifacts(post_id,hash,issuer,authorization,mime,parts,retrieved) VALUES(?,?,?,?,?,?,?)')
      .run(post.id,hash,body.issuer,body.authorization,type,JSON.stringify(parts),Date.now());
    audit(db,post.id,actor,'acquired original');
    return {postId:post.id,hash,parts:parts.length};
  });
}

