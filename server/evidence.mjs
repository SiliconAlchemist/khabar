import { fault } from './newsroom-db.mjs';
import { checkGrant } from './jobs.mjs';

const terms = s => [...new Set(s.toLowerCase().match(/[\p{L}\p{M}\p{N}]{2,}/gu) ?? [])];
const verdicts = new Set(['supported','contradicted','mixed','no_independent_evidence','incomplete']);

export async function searchEvidence(db, postId, query, online=false, fetchImpl=fetch) {
  if (typeof query!=='string' || !query.trim() || query.length>400) throw fault(400,'Supply a query up to 400 characters');
  if (!db.prepare('SELECT 1 FROM posts WHERE id=?').get(postId)) throw fault(404,'Unknown source snapshot');
  checkGrant(db,postId,online ? 'https://api.search.brave.com' : 'http://localhost');
  const keywords = terms(query);
  const local = [];
  for (const row of db.prepare(`SELECT p.id,p.url,p.text,c.metadata FROM collected_sources c JOIN posts p ON p.id=c.current_post_id
    LEFT JOIN grants g ON g.post_id=p.id WHERE p.language='en' AND p.id<>? AND g.revoked IS NULL AND (g.expires IS NULL OR g.expires>?)`).iterate(postId,Date.now())) {
    const text = row.text.toLowerCase();
    const score = keywords.reduce((sum,k) => sum+Number(text.includes(k)),0);
    if (score) local.push({postId:row.id,url:row.url,publisher:JSON.parse(row.metadata).publisher,score});
  }
  local.sort((a,b)=>b.score-a.score);
  const results = {local:local.slice(0,10),web:[]};
  let status = 'local_only';
  if (online) {
    status = 'incomplete';
    if (process.env.BRAVE_SEARCH_API_KEY) {
      const url = new URL('https://api.search.brave.com/res/v1/web/search');
      url.search = new URLSearchParams({q:query,count:'5',search_lang:'en'});
      try {
        const response = await fetchImpl(url,{headers:{'X-Subscription-Token':process.env.BRAVE_SEARCH_API_KEY},redirect:'error',signal:AbortSignal.timeout(12000)});
        if (response.ok) {
          const data = await response.json();
          results.web = (data.web?.results ?? []).slice(0,5).map(({title,url})=>({title,url}));
          status = 'searched';
        }
      } catch { /* Keep local leads and persist the incomplete search. */ }
    }
  }
  const record = db.prepare('INSERT INTO evidence_searches(post_id,query,status,results,created) VALUES(?,?,?,?,?) RETURNING id')
    .get(postId,query,status,JSON.stringify(results),Date.now());
  return {...record,status,...results};
}

// Resolve private snapshot IDs to inspectable public citations. Never export the entire source.
export function resolveEvidence(db, story) {
  const inputs = new Set();
  const ids = new Set();
  const origins = new Map();
  if (!Array.isArray(story.citations ?? []) || !Array.isArray(story.assessments ?? [])) throw fault(400,'Expected citation and assessment arrays');
  const citations = (story.citations ?? []).map(c => {
    if (!c || typeof c.id!=='string' || !c.id || ids.has(c.id)) throw fault(400,'Supply unique citation IDs');
    const source = db.prepare('SELECT * FROM posts WHERE id=?').get(c.postId ?? '');
    if (!source) throw fault(400,'Citation requires a known source snapshot');
    const text = Array.from(source.text);
    if (!Number.isSafeInteger(c.start) || !Number.isSafeInteger(c.end) || c.start<0 || c.end<=c.start || c.end>text.length ||
      typeof c.quote!=='string' || !c.quote.trim() || text.slice(c.start,c.end).join('')!==c.quote) throw fault(400,'Citation offsets do not match source');
    if (typeof c.origin!=='string' || !c.origin.trim()) throw fault(400,'Identify the original reporting source');
    ids.add(c.id); origins.set(c.id,c.origin.trim()); inputs.add(source.id);
    return {id:c.id,url:source.url,language:source.language,origin:c.origin.trim(),start:c.start,end:c.end,quote:c.quote,locator:c.locator};
  });
  const resolve = references => {
    if (!Array.isArray(references) || !references.length || references.some(id=>!ids.has(id))) throw fault(400,'Unresolved citation');
  };
  for (const section of ['timeline','perspectives']) for (const item of story[section] ?? []) {
    if (item.citationIds) resolve(item.citationIds);
  }
  for (const a of story.assessments ?? []) {
    if (!a || !verdicts.has(a.verdict) || typeof a.claim!=='string' || !a.claim.trim()) throw fault(400,'Invalid assessment');
    resolve([a.claimCitation]);
    if (['supported','contradicted','mixed'].includes(a.verdict)) {
      resolve(a.evidence);
      if (a.evidence.every(id=>origins.get(id)===origins.get(a.claimCitation))) throw fault(400,'Supply evidence from a distinct origin');
    } else if (a.verdict==='no_independent_evidence') {
      const claimPost = story.citations.find(c=>c.id===a.claimCitation).postId;
      if (!db.prepare("SELECT 1 FROM evidence_searches WHERE id=? AND status='searched' AND post_id=?").get(a.searchId ?? null,claimPost))
        throw fault(400,'A completed search for this source is required');
    }
  }
  return {story:{...story,...(story.citations ? {citations} : {})}, inputs:[...inputs]};
}

