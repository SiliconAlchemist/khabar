import { requireEnglish } from './language.mjs';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { collectSources, identifySource } from './catalog.mjs';
import { fault, transaction, audit } from './newsroom-db.mjs';
import { enqueue } from './jobs.mjs';
import { pipeline } from './analyses.mjs';

const version = 'v27.0';
export const digest = value => createHash('sha256').update(value).digest('hex');
const nonce = () => randomBytes(32).toString('hex');

function config(env) {
  const key = Buffer.from(env.KHABAR_TOKEN_KEY ?? '', 'base64');
  if (!env.INSTAGRAM_APP_ID || !env.INSTAGRAM_APP_SECRET || !env.INSTAGRAM_REDIRECT_URI || key.length !== 32)
    throw fault(503,'Instagram Login is not configured');
  return {key, client_id:env.INSTAGRAM_APP_ID, client_secret:env.INSTAGRAM_APP_SECRET, redirect_uri:env.INSTAGRAM_REDIRECT_URI};
}

function encrypt(key, value) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm',key,iv);
  const data = Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);
  return [iv,cipher.getAuthTag(),data].map(b => b.toString('base64')).join('.');
}

function decrypt(key, value) {
  const [iv,tag,data] = value.split('.').map(s => Buffer.from(s,'base64'));
  const cipher = createDecipheriv('aes-256-gcm',key,iv);
  cipher.setAuthTag(tag);
  return Buffer.concat([cipher.update(data),cipher.final()]).toString('utf8');
}

export async function providerJSON(url, options = {}, fetchImpl = fetch) {
  const res = await fetchImpl(url,{...options,redirect:'error',signal:AbortSignal.timeout(15000)});
  if (!res.ok) throw fault(res.status === 429 ? 429 : 502,'Instagram request failed ('+res.status+')');
  const result = await res.json();
  if (result.error) throw fault(502,'Instagram returned an error');
  return result;
}

export function startLogin(db,env=process.env) {
  const cfg = config(env);
  const state = nonce(), session = nonce();
  db.prepare('DELETE FROM oauth_states WHERE expires<=?').run(Date.now());
  db.prepare('INSERT INTO oauth_states VALUES(?,?,?)').run(digest(state),digest(session),Date.now()+600000);
  const url = new URL('https://www.instagram.com/oauth/authorize');
  url.search = new URLSearchParams({client_id:cfg.client_id,redirect_uri:cfg.redirect_uri,response_type:'code',scope:'instagram_business_basic',state});
  return {session,url:url.href};
}

export async function completeLogin(db, session, params, env=process.env, fetchImpl=fetch) {
  const cfg = config(env);
  if (!session || !params.get('code') || !db.prepare('DELETE FROM oauth_states WHERE state=? AND session_hash=? AND expires>? RETURNING state')
    .get(digest(params.get('state') ?? ''),digest(session),Date.now())) throw fault(403,'Invalid or expired login');
  const token = await providerJSON('https://api.instagram.com/oauth/access_token',{method:'POST',body:new URLSearchParams({
    client_id:cfg.client_id,client_secret:cfg.client_secret,grant_type:'authorization_code',redirect_uri:cfg.redirect_uri,code:params.get('code')
  })},fetchImpl);
  if (!token.access_token) throw fault(502,'Missing Instagram token');
  const identity = await providerJSON('https://graph.instagram.com/'+version+'/me?fields=user_id,username',
    {headers:{Authorization:'Bearer '+token.access_token}},fetchImpl);
  if (!identity.user_id || !identity.username) throw fault(502,'Instagram account could not be verified');
  const id = String(identity.user_id), next = nonce();
  const ttl = Math.min(Number(token.expires_in) || 3600,3600);
  db.prepare(`INSERT INTO connections VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
    username=excluded.username,token=excluded.token,session_hash=excluded.session_hash,expires=excluded.expires`)
    .run(id,identity.username,encrypt(cfg.key,token.access_token),digest(next),Date.now()+ttl*1000);
  return {id,username:identity.username,session:next};
}

export function connection(db,session) {
  const account = session && db.prepare('SELECT * FROM connections WHERE session_hash=? AND expires>?').get(digest(session),Date.now());
  if (!account) throw fault(401,'Sign in with Instagram');
  return account;
}

export async function ownMedia(db,account,after,env=process.env,fetchImpl=fetch) {
  const url = new URL('https://graph.instagram.com/'+version+'/me/media');
  url.search = new URLSearchParams({fields:'id,permalink,media_product_type,timestamp',limit:'40'});
  if (after) url.searchParams.set('after',after);
  const page = await providerJSON(url,{headers:{Authorization:'Bearer '+decrypt(config(env).key,account.token)}},fetchImpl);
  const entries = [];
  transaction(db,() => {
    connectionStillActive(db,account);
    for (const media of page.data ?? []) {
      if (media.media_product_type !== 'REELS') continue;
      const item = identifySource({url:media.permalink,kind:'reel'});
      db.prepare('INSERT OR REPLACE INTO creator_media VALUES(?,?,?)').run(item.url,account.id,String(media.id));
      entries.push({url:item.url,publishedAt:media.timestamp});
    }
  });
  return {items:entries,next:page.paging?.next ? page.paging.cursors?.after : null};
}

function connectionStillActive(db,account) {
  if (!db.prepare('SELECT 1 FROM connections WHERE id=? AND session_hash=? AND expires>?').get(account.id,account.session_hash,Date.now()))
    throw fault(401,'Creator connection expired');
}

export function contribute(db, account, body) {
  let url;
  try { url = identifySource({url:body.url,kind:'reel'}).url; } catch { throw fault(400,'Expected a Reel permalink'); }
  if (!db.prepare('SELECT 1 FROM creator_media WHERE owner=? AND url=?').get(account.id,url)) throw fault(403,'Select a Reel from your connected account');
  const g = body.grant;
  if (g?.analyze !== true || typeof g.excerpt !== 'boolean' || typeof g.hosted !== 'boolean' ||
    (g.expires != null && (!Number.isSafeInteger(g.expires) || g.expires<=Date.now()))) throw fault(400,'Supply explicit grant terms');
  const segments = body.segments ?? [];
  if (!Array.isArray(segments) || segments.length>5000) throw fault(400,'Invalid transcript segments');
  let previous = 0;
  for (const s of segments) {
    if (!Number.isSafeInteger(s?.startMs) || !Number.isSafeInteger(s.endMs) || s.startMs<previous ||
      s.endMs<=s.startMs || typeof s.text!=='string' || !s.text.trim()) throw fault(400,'Invalid transcript segment');
    previous = s.endMs;
  }
  const text = segments.length ? segments.map(s=>s.text).join('\n') : body.text;
  const language = requireEnglish(body.language);
  if (typeof text !== 'string' || !text.trim()) throw fault(400,'Supply an English transcript');
  return transaction(db,() => {
    const [post] = collectSources(db,[{url,kind:'reel',language,text,publisher:account.username,transcriptSource:'creator'}],{submitted:true}).posts;
    const old = db.prepare('SELECT * FROM grants WHERE post_id=?').get(post.id);
    if (old && (old.owner!==account.id || old.revoked || old.hosted!==Number(g.hosted) || old.excerpt!==Number(g.excerpt) ||
      old.expires!==(g.expires ?? null))) throw fault(409,'Transcript already has different grant terms');
    if (!old) {
      db.prepare('INSERT INTO grants VALUES(?,?,?,?,?,NULL,?)').run(post.id,account.id,account.username,Number(g.hosted),Number(g.excerpt),g.expires ?? null);
      for (const [i,s] of segments.entries()) db.prepare('INSERT INTO segments VALUES(?,?,?,?,?)').run(post.id,i,s.startMs,s.endMs,s.text);
      audit(db,post.id,account.id,'granted');
    }
    enqueue(db,'extract',post.id,pipeline);
    return post;
  });
}

export function revoke(db, account, id) {
  return transaction(db,() => {
    if (!db.prepare('UPDATE grants SET revoked=coalesce(revoked,?) WHERE owner=? AND post_id=?').run(Date.now(),account.id,id).changes)
      throw fault(404,'Unknown contribution');
    db.prepare("UPDATE jobs SET state='blocked',lease=NULL,expires=NULL WHERE input=?").run(id);
    audit(db,id,account.id,'revoked');
    return {id};
  });
}

export async function discoverInstagram(handle, after, env=process.env, fetchImpl=fetch) {
  if (!/^[a-zA-Z0-9._]{1,30}$/.test(handle)) throw fault(400,'Invalid Instagram handle');
  if (!/^\d+$/.test(env.INSTAGRAM_DISCOVERY_USER_ID ?? '') || !env.INSTAGRAM_DISCOVERY_TOKEN) throw fault(503,'Instagram discovery credentials missing');
  if (after && !/^[\w=+/.-]{1,2048}$/.test(after)) throw fault(400,'Invalid Instagram cursor');
  const url = new URL('https://graph.facebook.com/'+version+'/'+env.INSTAGRAM_DISCOVERY_USER_ID);
  const media = 'media.limit(40)' + (after ? '.after('+after+')' : '');
  url.searchParams.set('fields','business_discovery.username('+handle+'){username,'+media+'{id,permalink,caption,media_type,media_url,thumbnail_url,media_product_type,timestamp}}');
  const page = (await providerJSON(url,{headers:{Authorization:'Bearer '+env.INSTAGRAM_DISCOVERY_TOKEN}},fetchImpl)).business_discovery?.media;
  if (!Array.isArray(page?.data)) throw fault(502,'No professional account media returned');
  const items=[];
  for (const entry of page.data) {
    const permalink=URL.parse(entry.permalink);
    if (!permalink || !['www.instagram.com','instagram.com'].includes(permalink.hostname) ||
        !/^\/(reel|p)\/[\w-]+\/?$/.test(permalink.pathname)) continue;
    const reel=permalink.pathname.startsWith('/reel/');
    const video=reel || entry.media_type==='VIDEO';
    const title=entry.caption?.split(/\r?\n/).find(line=>line.trim())?.trim().slice(0,200);
    items.push({kind:reel?'reel':'instagram',url:permalink.href,format:video?'watch':'read',
      publishedAt:entry.timestamp,publisher:handle,title:title || (reel?'Reel':'Post')+' from @'+handle,
      image:{url:entry.thumbnail_url || (entry.media_type==='IMAGE' ? entry.media_url : null)}});
  }
  return {items,next:page.paging?.next ? page.paging.cursors.after : null};
}

