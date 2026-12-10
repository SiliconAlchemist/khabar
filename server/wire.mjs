import { readFileSync } from 'node:fs';
import { collectSources,identifySource } from './catalog.mjs';
import { transaction } from './newsroom-db.mjs';
import { isEnglish } from './language.mjs';
import { publishedReview } from './editorial.mjs';
import { noAvailability, storyCoverage } from './story-availability.mjs';
const packImages = JSON.parse(readFileSync(new URL('./seed/source-images.json',import.meta.url),'utf8'));

export function defaultImage(url,kind) {
  if (packImages[url]) return packImages[url];
  if (kind==='youtube') {
    const id=new URL(url).searchParams.get('v');
    if (/^[\w-]{11}$/.test(id ?? '')) return {url:'https://i.ytimg.com/vi/'+id+'/hqdefault.jpg',sourceUrl:url};
  }
  return null;
}

export function ingestWire(db, items) {
  return transaction(db,()=>{
    // Skip out-of-scope entries without losing the rest of a publisher page.
    // Untagged links may be discovered privately until their language is confirmed.
    const eligible = [];
    for (const item of items) {
      if (item.language != null && !isEnglish(item.language)) {
        // A publisher can correct a previously English language tag.
        db.prepare("UPDATE collected_sources SET metadata=json_set(metadata,'$.language',?) WHERE url=?")
          .run(String(item.language),identifySource(item).url);
      } else if (!item.text || isEnglish(item.language)) {
        eligible.push(item);
      }
    }
    const totals=collectSources(db,eligible);
    const put=db.prepare(`INSERT INTO wire(url,desk,format,seen,public_text_id) VALUES(?,?,?,?,?)
      ON CONFLICT(url) DO UPDATE SET desk=excluded.desk,format=excluded.format,public_text_id=coalesce(excluded.public_text_id,wire.public_text_id)`);
    for (const item of eligible) {
      const {url,kind}=identifySource(item);
      if (!item.title || !item.publisher) continue;
      const format=item.format ?? (kind==='article'?'read':'watch');
      if (!['watch','read','material'].includes(format)) throw new Error('Unknown wire format');
      const publicText=item.textScope==='full' && item.text && item.licenseUrl && item.attribution &&
        ((item.publisher==='Global Voices' && new URL(url).hostname.endsWith('globalvoices.org')) ||
         (item.publisher==='Press Information Bureau' && ['www.pib.gov.in','pib.gov.in'].includes(new URL(url).hostname)));
      const snapshot=publicText ? db.prepare('SELECT current_post_id FROM collected_sources WHERE url=?').get(url).current_post_id : null;
      put.run(url,item.desk ?? item.topic ?? 'News',format,Date.now(),snapshot);
    }
    return totals;
  });
}

export function loadSourcePack(db) {
  const files=['source-wire.json','readable-wire.json'];
  const items=files.flatMap(name=>JSON.parse(readFileSync(new URL('./seed/'+name,import.meta.url),'utf8')));
  const exists=db.prepare('SELECT c.metadata FROM wire JOIN collected_sources c USING(url) WHERE wire.url=?');
  const missing=[];
  const images=[];
  for (const item of items.filter(item => isEnglish(item.language))) {
    const {url,kind}=identifySource(item);
    const image=defaultImage(url,kind);
    const row=exists.get(url);
    if (!row) missing.push({...item,image});
    else if (image && !JSON.parse(row.metadata).image) images.push({url,kind,image});
  }
  collectSources(db,images);
  return ingestWire(db,missing);
}

const readableSnapshot = `w.public_text_id=c.current_post_id AND NOT EXISTS (
  SELECT 1 FROM grants g WHERE g.post_id=w.public_text_id AND
  (g.excerpt=0 OR g.revoked IS NOT NULL OR g.expires<=unixepoch('subsec')*1000))`;
const wireRows = `SELECT w.url,w.desk,w.format,w.seen AS discoveredAt,
  CASE WHEN ${readableSnapshot} THEN w.public_text_id END AS textId,c.current_post_id AS snapshot,c.kind,c.metadata
  FROM wire w JOIN collected_sources c USING(url) WHERE json_extract(c.metadata,'$.language')='en'`;

function readerBrief({metadata,snapshot,textId}) {
  const {readerBrief:brief,title}=JSON.parse(metadata);
  return brief && brief.title===title && brief.snapshot===snapshot && (!snapshot || textId===snapshot)
    ? {text:brief.text,model:brief.model} : null;
}

function publicItem({metadata,snapshot,...row}) {
  const {title,publisher,author,language,publishedAt,image}=JSON.parse(metadata);
  return {...row,title,publisher,author,language,publishedAt,image:image ?? defaultImage(row.url,row.kind),
    hasSummary:Boolean(readerBrief({metadata,snapshot,textId:row.textId}))};
}

export function wire(db,view,index = storyCoverage(db)) {
  return db.prepare(wireRows+` AND (?='' OR w.format=?) ORDER BY coalesce(json_extract(c.metadata,'$.publishedAt'),'') DESC,w.seen DESC,w.rowid`)
    .all(view,view).map(row => ({...publicItem(row), availability:index.forSource(row.url)?.availability ?? noAvailability}));
}

export function sourceReport(db,url) {
  const row=db.prepare(wireRows+' AND w.url=?').get(url);
  if (!row) return null;
  const index = storyCoverage(db);
  const coverage = index.forSource(row.url);
  const item={...publicItem(row), availability:coverage?.availability ?? noAvailability};
  const review=publishedReview(db,'source:'+url);
  const eligible=db.prepare('SELECT 1 FROM editorial_sources WHERE url=?').get(url);
  return {item,article:item.textId ? wireText(db,item.textId,index) : null,brief:readerBrief(row),coverage,review,
    editorialStatus:review ? 'published' : eligible ? 'pending' : 'metadata_only'};

}

export function wireText(db,id,index) {
  const row=db.prepare(`SELECT p.text,p.url,c.metadata FROM wire w JOIN posts p ON p.id=w.public_text_id
    JOIN collected_sources c ON c.url=w.url WHERE w.public_text_id=? AND ${readableSnapshot}
    AND p.language='en' AND json_extract(c.metadata,'$.language')='en'`).get(id);
  if (!row) return null;
  const {title,publisher,author,attribution,licenseUrl,licenseName,image}=JSON.parse(row.metadata);
  const availability = (index ?? storyCoverage(db)).forSource(row.url)?.availability ?? noAvailability;
  return {text:row.text,url:row.url,title,publisher,author,attribution,licenseUrl,licenseName,image:image ?? defaultImage(row.url,'article'),availability,
    brief:readerBrief({metadata:row.metadata,snapshot:id,textId:id})};
}

