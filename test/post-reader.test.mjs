import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../server/database.mjs';
import { ingestWire, sourceReport, wireText } from '../server/wire.mjs';
import { wholeArticleBrief } from '../workers/reader-summaries.mjs';
import { sourceArticle, summarySection } from '../web/src/features/wire/index.js';

test('a reader summary stays attached to the current public article and follows its grant',t=>{
  const db=openDatabase(':memory:');
  t.after(()=>db.close());
  const url='https://globalvoices.org/library-update/';
  const title='Library adds two new rooms';
  ingestWire(db,[{url,title,kind:'article',language:'en',publisher:'Global Voices',textScope:'full',
    attribution:'A. Writer',licenseUrl:'https://creativecommons.org/licenses/by/3.0/',licenseName:'CC BY',
    text:'The library opened two rooms.\nVisitors can use both rooms on Monday.'}]);
  const id=sourceReport(db,url).item.textId;
  const brief={snapshot:id,title,text:'A brief about both reading rooms.',model:'qwen'};
  db.prepare("UPDATE collected_sources SET metadata=json_set(metadata,'$.readerBrief',json(?)) WHERE url=?")
    .run(JSON.stringify(brief),url);
  const html=sourceArticle(sourceReport(db,url).article);
  assert.match(html,/Article summary/);
  assert.match(html,/Visitors can use both rooms/);
  assert.match(html,/CC BY/);
  db.prepare('INSERT INTO grants VALUES (?,?,?,?,?,?,NULL)').run(id,'owner','publisher',0,0,Date.now());
  assert.equal(wireText(db,id),null);
  assert.equal(sourceReport(db,url).brief,null);
});

test('a headline alone has no summary and a summary-only report exposes no source body',t=>{
  const db=openDatabase(':memory:');
  t.after(()=>db.close());
  const url='https://example.org/book',title='New library hours';
  ingestWire(db,[{url,title,kind:'article',language:'en',publisher:'Library News'}]);
  assert.equal(sourceReport(db,url).item.hasSummary,false);
  db.prepare("UPDATE collected_sources SET metadata=json_set(metadata,'$.readerBrief',json(?)) WHERE url=?")
    .run(JSON.stringify({snapshot:null,title,text:'<Monday> hours are changing.',model:'qwen'}),url);
  const report=sourceReport(db,url);
  assert.equal(report.item.hasSummary,true);
  assert.equal(report.article,null);
  assert.match(summarySection(report.brief),/&lt;Monday&gt;/);
  ingestWire(db,[{url,title:'A different edition',kind:'article',language:'en',publisher:'Library News'}]);
  assert.equal(sourceReport(db,url).brief,null);
});

test('long article summaries include the closing paragraphs',async()=>{
  const text='opening '.repeat(800)+'Closing qualification.';
  const result=await wholeArticleBrief(text,'Library',async part=>part.includes('Closing qualification.')?'Closing qualification.':'Opening.');
  assert.equal(result,'Closing qualification.');
});
