import { createHash } from 'node:crypto';
import { feed, findStory, membership } from './edition.mjs';
import { enqueue, claim, finish, failJob } from './jobs.mjs';
import { editorialModel, editPassages, editorVersion } from '../workers/editor-model.mjs';

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const words = text => new Set((text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])
  .filter(w => !stopWords.has(w)));
const stopWords = new Set('the and for this that with from have has will was were are about their they its news says said more new into after before over than under had can also one who how why what when where which two first most other those these been would some only people year years today report reports government ministry press'.split(' '));
const segmenter = new Intl.Segmenter('en', {granularity:'sentence'});

function sourceRecord(row) {
  const meta = JSON.parse(row.metadata);
  return {key:'source:'+row.url, version:hash([row.id,row.origin,meta.title,meta.publisher,meta.publishedAt]),
    url:row.url, title:meta.title || meta.publisher || row.url, origin:row.origin,
    publisher:meta.publisher || row.origin, date:meta.publishedAt || '', text:row.text, format:row.format};
}

function corpus(db) {
  const sources = db.prepare('SELECT * FROM editorial_sources ORDER BY url').all().map(sourceRecord);
  const revisions = new Map(membership(db).map(m => [m.slug,m.revision]));
  const stories = feed(db).map(card => {
    const s = findStory(db,card.id);
    return {key:'story:'+s.id,version:revisions.get(s.id),title:s.title,publisher:'Khabar',origin:'Khabar',
      url:'#story/'+s.id+'/post',date:s.date,text:s.body.join('\n'),links:new Set([s.url,...s.sources.map(x=>x.url),
        ...s.perspectives.map(x=>x.url),...s.timeline.map(x=>x.url)])};
  });
  const docs = [...sources,...stories];
  for (const d of docs) {
    d.head = words(d.title);
    d.terms = words(d.title+' '+d.text.slice(0,2400));
  }
  return {sources,targets:[...stories,...sources.filter(s => s.format && s.format !== 'material')]};
}

function related(primary, sources) {
  const ranked = [];
  for (const s of sources) {
    if (s.key === primary.key || s.text === primary.text) continue;
    let overlap = 0, titleHits = 0;
    for (const word of primary.head) {
      if (s.terms.has(word)) overlap++;
      if (s.head.has(word)) titleHits++;
    }
    const linked = primary.links?.has(s.url);
    if (linked || (overlap >= 2 && titleHits >= 1)) ranked.push({s,score:(linked ? 100 : 0)+titleHits*3+overlap});
  }
  return ranked.sort((a,b)=>b.score-a.score || a.s.url.localeCompare(b.s.url)).slice(0,3).map(r=>r.s);
}

function plan(primary,sources) {
  const records=[primary,...related(primary,sources)];
  const inputs=records.map(r=>[r.key,r.version]);
  return {records,inputs,version:hash([editorVersion,inputs])};
}

function passages(records) {
  const result=[];
  for (const [index,record] of records.entries()) {
    const options=[];
    for (const paragraph of record.text.split(/\r?\n/)) {
      for (const {segment} of segmenter.segment(paragraph)) {
        const quote=segment.trim();
        if (quote.length<24 || quote.length>520) continue;
        const terms=words(quote);
        const score=[...records[0].head].filter(w=>terms.has(w)).length;
        options.push({quote,score,position:options.length});
      }
    }
    const chosen=options.sort((a,b)=>b.score-a.score || a.position-b.position).slice(0,index===0 ? 8 : 4);
    for (const p of chosen.sort((a,b)=>a.position-b.position)) {
      result.push({id:result.length,source:index,quote:p.quote});
    }
  }
  return result;
}

function validated(result, records, excerpts) {
  const citations=new Map();
  function cite(id) {
    if (!Number.isInteger(id) || !excerpts[id]) throw Error('Unknown editorial passage');
    const p=excerpts[id], s=records[p.source], key='ai-'+id;
    citations.set(key,{id:key,url:s.url,origin:s.publisher,quote:p.quote});
    return {p,s,key};
  }
  function list(key) {
    if (!Array.isArray(result?.[key]) || result[key].length>8) throw Error('Invalid editorial '+key);
    return result[key];
  }
  const timeline=[];
  for (const e of list('events')) {
    const {p,s,key}=cite(e.passage);
    // Dates are taken verbatim from the cited sentence; ambiguous dates are omitted.
    if (typeof e.dateText!=='string' || !p.quote.includes(e.dateText) ||
        !/^(?:\d{4}-\d{2}-\d{2}|\d{1,2}\s+[A-Za-z]{3,9},?\s+\d{4}|[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4})$/.test(e.dateText)) continue;
    const stamp=Date.parse(e.dateText.length===10 && /^\d{4}-/.test(e.dateText) ? e.dateText : e.dateText+' UTC');
    if (Number.isFinite(stamp) && typeof e.title==='string' && e.title.trim()) {
      timeline.push({date:new Date(stamp).toISOString().slice(0,10),title:e.title.slice(0,180),detail:p.quote,url:s.url,publisher:s.publisher,citationIds:[key]});
    }
  }
  const perspectives=list('perspectives').map(a=>{
    const {p,s,key}=cite(a.passage);
    if (typeof a.label!=='string' || !a.label.trim()) throw Error('Missing perspective label');
    return {label:a.label.slice(0,100),headline:s.title,publisher:s.publisher,detail:p.quote,url:s.url,citationIds:[key]};
  });
  const assessments=list('checks').map(a=>{
    const {p,s,key}=cite(a.claim);
    if (p.source!==0 || !['supported','contradicted','mixed','unconfirmed'].includes(a.verdict) || !Array.isArray(a.evidence)) throw Error('Invalid editorial check');
    const evidence=[...new Set(a.evidence)].map(cite).filter(entry=>entry.p.source!==0 &&
      entry.s.origin.toLowerCase()!==s.origin.toLowerCase() && entry.s.publisher.toLowerCase()!==s.publisher.toLowerCase() &&
      entry.p.quote.toLowerCase()!==p.quote.toLowerCase());
    const verdict=a.verdict==='unconfirmed' || !evidence.length ? 'unconfirmed' : a.verdict;
    return {claim:p.quote,claimCitation:key,verdict,evidence:verdict==='unconfirmed'?[]:evidence.map(e=>e.key)};
  });
  return {timeline,perspectives,assessments,citations:[...citations.values()]};
}

function currentInput(db,[key,version]) {
  if (key.startsWith('story:')) {
    const slug=key.slice(6);
    return Boolean(findStory(db,slug)) && membership(db).some(m=>m.slug===slug && m.revision===version);
  }
  const row=db.prepare('SELECT * FROM editorial_sources WHERE url=?').get(key.slice(7));
  return row && sourceRecord(row).version===version;
}

export function publishedReview(db,key) {
  const row=db.prepare('SELECT * FROM editorial_reviews WHERE target=?').get(key);
  if (!row || !JSON.parse(row.inputs).every(input=>currentInput(db,input))) return null;
  return {...JSON.parse(row.payload),model:row.model,created:row.created};
}

export function withEditorialReview(story, review) {
  if (!review) return story;
  return {...story, timeline:story.timeline?.length ? story.timeline : review.timeline,
    perspectives:story.perspectives?.length ? story.perspectives : review.perspectives,
    assessments:story.assessments?.length ? story.assessments : review.assessments,
    citations:[...(story.citations ?? []),...review.citations],editorial:{model:review.model,created:review.created}};
}

export async function runEditor(db, infer=editPassages) {
  const {targets,sources}=corpus(db);
  const totals={published:0,cached:0,deferred:0,failed:0};
  for (const target of targets) {
    const {records,inputs,version}=plan(target,sources);
    const saved=db.prepare('SELECT version FROM editorial_reviews WHERE target=?').get(target.key);
    if (saved?.version===version) { totals.cached++; continue; }
    const queued=enqueue(db,'editor',target.key,version);
    const job=claim(db,queued.id,Date.now(),360000);
    if (!job) { totals.deferred++; continue; }
    try {
      const excerpts=passages(records);
      if (!excerpts.some(p=>p.source===0)) throw Error('No citable source passages');
      const result=await infer({sources:records.map(({title,publisher,date})=>({title,publisher,date})),passages:excerpts});
      const payload=validated(result,records,excerpts);
      finish(db,job,()=>{
        const latest=corpus(db);
        const primary=latest.targets.find(t=>t.key===target.key);
        if (!primary || plan(primary,latest.sources).version!==version) throw Error('Editorial inputs changed during inference');
        db.prepare(`INSERT INTO editorial_reviews VALUES(?,?,?,?,?,?) ON CONFLICT(target) DO UPDATE SET
          version=excluded.version,inputs=excluded.inputs,payload=excluded.payload,model=excluded.model,created=excluded.created`)
          .run(target.key,version,JSON.stringify(inputs),JSON.stringify(payload),editorialModel,Date.now());
      });
      totals.published++;
    } catch(error) {
      failJob(db,job,error);
      totals.failed++;
      console.error('Local editor:',target.title,error.message);
      if (error.unavailable) break;
    }
  }
  return totals;
}
