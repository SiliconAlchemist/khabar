import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { collectSources } from '../server/catalog.mjs';
import { defaultImage } from '../server/wire.mjs';

// Restrict page visits to configured publishers inside the Python collector.
export function visitPages(rows, operation='media') {
  return new Promise((resolve,reject)=>{
    const script=fileURLToPath(new URL('./collectors/listing.py',import.meta.url));
    const child=spawn(process.env.KHABAR_PYTHON ?? 'python',['-X','utf8',script,operation],{stdio:['pipe','pipe','pipe'],windowsHide:true,timeout:120000});
    const chunks=[],errors=[];
    child.stdout.on('data',chunk=>chunks.push(chunk));
    child.stderr.on('data',chunk=>errors.push(chunk));
    child.on('error',reject);
    child.stdin.on('error',reject);
    child.on('close',code=>{
      if (code!==0) return reject(new Error(Buffer.concat(errors).toString().trim() || 'Publisher preview collection failed'));
      try {resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));} catch(error){reject(error);}
    });
    child.stdin.end(JSON.stringify(rows));
  });
}

export async function refreshImages(db) {
  const missing=db.prepare(`SELECT c.url,c.kind FROM wire JOIN collected_sources c USING(url)
    WHERE json_extract(c.metadata,'$.language')='en' AND wire.format IN ('read','watch') AND json_extract(c.metadata,'$.image.url') IS NULL ORDER BY wire.seen DESC`).all();
  const known=[],articles=[];
  for (const row of missing) {
    const image=defaultImage(row.url,row.kind);
    if (image) known.push({...row,image});
    else if (row.kind==='article' && !new URL(row.url).pathname.toLowerCase().endsWith('.pdf')) articles.push(row);
  }
  collectSources(db,known);
  let discovered=0, unavailable=0, noPreview=0, skipped=0;
  for (let offset=0;offset<articles.length;offset+=12) {
    const results=await visitPages(articles.slice(offset,offset+12));
    const found=results.filter(item=>item.image);
    unavailable+=results.filter(item=>item.mediaStatus==='unavailable').length;
    skipped+=results.filter(item=>item.mediaStatus==='skipped').length;
    noPreview+=results.filter(item=>!item.image && !item.mediaStatus).length;
    collectSources(db,found);
    discovered+=found.length;
  }
  return {known:known.length,articlePages:articles.length,discovered,unavailable,noPreview,skipped,remaining:missing.length-known.length-discovered};
}

