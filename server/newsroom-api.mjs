import { randomUUID, timingSafeEqual } from 'node:crypto';
import { collectSources, identifySource } from './catalog.mjs';
import { activeEdition, membership, draft, approve, activate, withdraw, findStory } from './edition.mjs';
import { fault, transaction, audit } from './newsroom-db.mjs';
import { readJson } from './posts.mjs';
import { searchEvidence } from './evidence.mjs';
import { investigate } from './investigate.mjs';
import { acquire } from './artifacts.mjs';
import { upload, removeUpload } from './uploads.mjs';
import { digest, startLogin, completeLogin, connection, ownMedia, contribute, revoke, providerJSON } from './instagram.mjs';

async function object(req,limit=256000) {
  const value = await readJson(req,limit);
  if (!value || typeof value!=='object' || Array.isArray(value)) throw fault(400,'Expected a JSON object');
  return value;
}

export function submit(db,body,client,key) {
  if (typeof body.url!=='string' || body.url.length>4000 || typeof (body.note ?? '')!=='string' || (body.note?.length ?? 0)>2000 ||
    (key!=null && (typeof key!=='string' || !key.length || key.length>128))) throw fault(400,'Invalid submission');
  let item;
  try { item=identifySource({url:body.url.trim()}); } catch { throw fault(400,'Invalid source URL'); }
  return transaction(db,() => {
    const prior = key && db.prepare('SELECT * FROM submissions WHERE client=? AND replay_key=?').get(client,key);
    if (prior) {
      if (prior.url!==item.url || prior.note!==(body.note ?? '')) throw fault(409,'Submission key already used for different content');
      return {receipt:prior.id};
    }
    const recent = db.prepare('SELECT count(*) AS n FROM submissions WHERE client=? AND created>?').get(client,Date.now()-3600000);
    if (recent.n>=20) throw fault(429,'Hourly submission limit reached');
    const receipt=randomUUID();
    collectSources(db,[item]);
    db.prepare('INSERT INTO submissions(id,client,replay_key,url,note,created) VALUES(?,?,?,?,?,?)')
      .run(receipt,client,key ?? null,item.url,body.note ?? '',Date.now());
    return {receipt};
  });
}

function editor(req) {
  const supplied=req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
  for (const [role,value] of [['publisher',process.env.KHABAR_PUBLISHER_TOKEN],['editor',process.env.KHABAR_EDITOR_TOKEN]]) {
    if (supplied && value && timingSafeEqual(Buffer.from(digest(supplied)),Buffer.from(digest(value)))) return role;
  }
  throw fault(401,'Editorial credentials required');
}

function local(req) { return ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress); }

export async function newsroom(req,res,send,db,url) {
  const path=url.pathname;
  const method=req.method;
  if (path==='/api/submissions' && method==='POST') {
    const client=digest(req.socket.remoteAddress ?? 'local');
    return send(202,submit(db,await object(req,8000),client,req.headers['idempotency-key']));
  }
  if (path.startsWith('/api/creator/')) {
    const session = req.headers.cookie?.match(/(?:^|;\s*)khabar_creator=([a-f0-9]{64})(?:;|$)/)?.[1];
    const sameOriginTLS=process.env.KHABAR_PUBLIC_ORIGIN?.startsWith('https://');
    if (!sameOriginTLS && !local(req)) throw fault(403,'Creator login requires HTTPS or loopback');
    const cookie=(value,ttl)=>res.setHeader('Set-Cookie','khabar_creator='+value+'; HttpOnly; SameSite=Lax; Path=/api/creator/; Max-Age='+ttl+(sameOriginTLS?'; Secure':''));
    if (path==='/api/creator/connect' && method==='POST') {
      await object(req);
      const start=startLogin(db);
      cookie(start.session,600);
      return send(200,{authorizationUrl:start.url});
    }
    if (path==='/api/creator/callback' && method==='GET') {
      const result=await completeLogin(db,session,url.searchParams);
      cookie(result.session,3600);
      res.writeHead(303,{Location:'/#creator','Cache-Control':'no-store','Referrer-Policy':'no-referrer'});
      return res.end();
    }
    const account=connection(db,session);
    if (method==='GET' && path==='/api/creator/account') return send(200,{id:account.id,username:account.username,
      uploads:db.prepare('SELECT id,url,post_id,revoked FROM uploads WHERE owner=? ORDER BY created DESC LIMIT 100').all(account.id),
      transcripts:db.prepare('SELECT post_id,revoked FROM grants WHERE owner=?').all(account.id)});
    if (method==='GET' && path==='/api/creator/media') return send(200,await ownMedia(db,account,url.searchParams.get('after')));
    if (method==='POST' && path==='/api/creator/transcripts') return send(201,contribute(db,account,await object(req)));
    if (method==='POST' && path==='/api/creator/uploads') return send(202,upload(db,account,await object(req,16100000)));
    if (method==='POST' && path==='/api/creator/uploads/revoke') return send(200,removeUpload(db,account,(await object(req)).id));
    if (method==='POST' && path==='/api/creator/revoke') return send(200,revoke(db,account,(await object(req)).postId));
    if (method==='POST' && path==='/api/creator/disconnect') {
      await object(req);
      db.prepare('DELETE FROM connections WHERE id=?').run(account.id);
      cookie('',0);
      return send(200,{disconnected:true});
    }
    throw fault(404,'Unknown creator route');
  }
  if (path.startsWith('/api/editor/')) {
    if (!local(req) || req.headers.host===new URL(process.env.KHABAR_PUBLIC_ORIGIN ?? 'https://unused.invalid').host)
      throw fault(403,'Editorial API requires local access');
    const role=editor(req);
    if (method==='GET' && path==='/api/editor/inbox') return send(200,{submissions:db.prepare('SELECT id,url,note,state,created FROM submissions ORDER BY created DESC LIMIT 200').all(),
      drafts:db.prepare("SELECT id,slug,base,state,created FROM revisions WHERE state='draft' ORDER BY created DESC LIMIT 200").all()});
    if (method==='GET' && path==='/api/editor/edition') return send(200,{edition:activeEdition(db),members:membership(db)});
    if (method==='GET' && path==='/api/editor/revision') {
      const row=db.prepare('SELECT * FROM revisions WHERE id=?').get(url.searchParams.get('id'));
      if (!row) throw fault(404,'Unknown revision');
      return send(200,{...row,payload:JSON.parse(row.payload)});
    }
    if (method!=='POST') throw fault(405,'Unsupported editorial method');
    const body=await object(req,1000000);
    if (path==='/api/editor/submissions') {
      if (!['accepted','rejected'].includes(body.state)) throw fault(400,'Invalid submission decision');
      transaction(db,() => {
        if (!db.prepare("UPDATE submissions SET state=? WHERE id=? AND state='pending'").run(body.state,body.id ?? '').changes) throw fault(409,'Submission was already reviewed or is missing');
        audit(db,body.id,role,body.state);
      });
      return send(200,{id:body.id,state:body.state});
    }
    if (path==='/api/editor/search') return send(200,await searchEvidence(db,body.postId,body.query,body.online===true));
    if (path==='/api/editor/investigate') return send(200,await investigate(db,body.postIds));
    if (path==='/api/editor/artifacts') return send(201,await acquire(db,body,role));
    if (path==='/api/editor/origin') {
      if (typeof body.origin!=='string' || !body.origin.trim() || !db.prepare('SELECT 1 FROM collected_sources WHERE url=?').get(body.url ?? '')) throw fault(400,'Supply an existing source and origin');
      db.prepare('INSERT OR REPLACE INTO source_origins VALUES(?,?)').run(body.url,body.origin.trim());
      return send(200,{url:body.url,origin:body.origin.trim()});
    }
    if (path==='/api/editor/drafts') return send(201,draft(db,body.story,role,body.base,body.inputs));
    if (path==='/api/editor/approve') return send(200,approve(db,body.id,role));
    if (role!=='publisher') throw fault(403,'Publisher credentials required');
    if (path==='/api/editor/activate') return send(200,activate(db,body.revisions,role,body.expectedEdition));
    if (path==='/api/editor/withdraw') return send(200,withdraw(db,body.slug,body.reason,role));
    throw fault(404,'Unknown editorial route');
  }
  const embed = /^\/api\/stories\/([a-z0-9-]+)\/instagram$/.exec(path);
  if (method==='GET' && embed) {
    const story=findStory(db,embed[1]);
    let item;
    try { item=identifySource({kind:'reel',url:story?.video?.url}); } catch {throw fault(404,'No published Reel');}
    const endpoint=new URL('https://graph.facebook.com/v27.0/instagram_oembed');
    endpoint.searchParams.set('url',item.url);
    const result=await providerJSON(endpoint);
    if (typeof result.html!=='string') throw fault(404,'Reel is unavailable');
    return send(200,{embedUrl:item.url+'embed/'});
  }
  throw fault(404,'Unknown route');
}

