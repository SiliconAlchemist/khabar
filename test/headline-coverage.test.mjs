import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openDatabase } from '../server/database.mjs';
import { ingestWire, sourceReport } from '../server/wire.mjs';
import { headlinePacket, headlineStory, publishHeadlineCoverage } from '../workers/headline-coverage.mjs';

test('a saved headline group reaches linked feed cards and resumes without inference',async t=>{
  const db=openDatabase(':memory:');
  const dir=await mkdtemp(join(tmpdir(),'khabar-headlines-'));
  t.after(async()=>{db.close(); await rm(dir,{recursive:true,force:true});});
  const rows=['City council introduces transit proposal','Residents seek changes to transit proposal','Library opens a new wing']
    .map((title,i)=>({url:'https://example.org/report-'+i,title,publisher:'Publisher '+i,language:'en',
      publishedAt:'2026-11-'+(10+i),kind:'article'}));
  ingestWire(db,[...rows,{...rows[0],url:'https://example.org/private',text:'Restricted snapshot.'}]);
  const reports=headlinePacket(db);
  assert.equal(reports.length,3);
  const members=rows.slice(0,2).map(r=>reports.find(v=>v.url===r.url).id);
  const group={title:'Transit proposal',members,timeline:members,angles:members.map((id,i)=>({id,label:['Council','Residents'][i]}))};
  assert.equal(await publishHeadlineCoverage(db,dir,async()=>({groups:[group]})),1);
  assert.equal(await publishHeadlineCoverage(db,dir,()=>assert.fail('paid replay')),1);
  assert.equal(sourceReport(db,rows[0].url).item.availability.hasTimeline,true);
  assert.equal(sourceReport(db,rows[1].url).item.availability.hasPerspectives,true);
  assert.equal(sourceReport(db,rows[2].url).item.availability.hasPerspectives,false);
  assert.equal(headlineStory(group,reports.map(r=>({...r,publishedAt:null})),'astra').timeline.length,0);
  assert.throws(()=>headlineStory({...group,members:[members[0]]},reports,'astra'),/two publishers/);
  assert.throws(()=>headlineStory({...group,timeline:['missing']},reports,'astra'),/Unknown headline citation/);
});
