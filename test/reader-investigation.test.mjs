import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../server/database.mjs';
import {publishStory, seedEdition, findStory, withdraw} from '../server/edition.mjs';
import {ingestWire, sourceReport, wire} from '../server/wire.mjs';
import {storyCoverage} from '../server/story-availability.mjs';
import {investigatedSource} from '../web/src/features/wire/index.js';
import {renderInvestigation} from '../web/src/features/story/investigation/index.js';

test('readers see a published check with its sources on the investigation and linked report', t => {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  seedEdition(db);
  const story = findStory(db, 'delhi-air');
  const reports = [
    {url: story.url, publisher: 'Local report', text: 'The station reopened on Monday.'},
    {url: 'https://example.org/notice', publisher: 'Service notice', text: 'Service resumed on Monday.'}
  ].map(report => ({...report, title: 'Station reopening', language: 'en'}));
  ingestWire(db, reports);
  const reportView = () => investigatedSource(sourceReport(db,story.url));
  assert.match(renderInvestigation(reportView(),'fact-checks'), /Checks need article text/);
  const citations = reports.map(({url,text,publisher}, i) => ({
    id: 'c'+i, postId: db.prepare('SELECT id FROM posts WHERE url=?').get(url).id,
    start: 0, end: Array.from(text).length, quote: text, origin: publisher
  }));
  publishStory(db, {...story, citations, assessments: [{
    claim: 'The station reopened on Monday.', verdict: 'supported', claimCitation: 'c0', evidence: ['c1']
  }]});
  for (const input of [findStory(db, story.id), reportView()]) {
    const html = renderInvestigation(input,'fact-checks');
    assert.match(html,/Supported by the evidence/);
    assert.match(html,/Service resumed on Monday/);
    assert.match(html,/https:\/\/example\.org\/notice/);
    assert.match(renderInvestigation(input,'timeline'), /Story events/);
    assert.match(renderInvestigation(input,'perspectives'), /Map of reporting angles/);
  }
});

test('availability follows distinct member posts and the content readers can open', t => {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const first = 'https://www.youtube.com/watch?v=DLA_64yz8Ss';
  const alias = 'https://www.youtube-nocookie.com/embed/DLA_64yz8Ss';
  const second = 'https://example.org/second-report';
  const document = 'https://example.org/official.pdf';
  const evidenceOnly = 'https://example.org/external-reference';
  const unlinked = 'https://example.org/unlinked';
  const base = {publisher:'One desk',title:'Related coverage',detail:'Source details'};
  ingestWire(db, [first,second,document,evidenceOnly,unlinked].map(url => ({
    ...base, url, language:'en', ...(url === document ? {format:'material'} : {})
  })));
  const sources = [
    {...base,kind:'Reporting',url:first}, {...base,kind:'Reporting',url:alias},
    {...base,kind:'Document',url:document}
  ];
  const event = {...base,date:'2026-04-18',title:'Debate opens',url:document};
  const timeline = [event, {...event,title:' Debate  OPENS ',date:'2026-04-18T00:00:00Z'},
    {...event,title:'Vote scheduled'}, {...event,title:'Report added to Khabar'}];
  const angle = {...base,label:'Support',headline:'First argument',url:first,target:'The proposal',stance:'for'};
  const perspectives = [angle, {...angle,label:' SUPPORT  ',url:second},
    {...angle,label:'Opposition',url:evidenceOnly,target:'the  proposal',stance:'against'}];
  const story = {...base,id:'availability-fixture',url:first,summary:'Overview',image:'/icon-192.png',
    section:'News',date:event.date,body:[],sources,timeline,perspectives};
  const detail = () => storyCoverage(db).story(story.id);
  publishStory(db, story);
  assert.deepEqual(detail().availability, {memberPostCount:1,timelineEventCount:2,perspectiveAngleCount:2,
    hasTimeline:false,hasPerspectives:false});
  assert.doesNotMatch(renderInvestigation(detail(),'sources'), /\/(timeline|perspectives)"/);
  assert.deepEqual(investigatedSource(sourceReport(db,unlinked)).timeline, []);
  assert.equal(sourceReport(db,second).item.availability.hasTimeline,false);
  const memberSources = [...sources, {...base,kind:'Reporting',url:second}];
  publishStory(db, {...story,sources:memberSources,perspectives:[angle]});
  assert.equal(detail().availability.hasTimeline, true);
  assert.equal(detail().availability.hasPerspectives, false);
  publishStory(db, {...story,sources:memberSources,timeline:[event]});
  assert.equal(detail().availability.hasTimeline, false);
  assert.equal(detail().availability.hasPerspectives, true);
  publishStory(db, {...story,sources:memberSources});
  const both = detail().availability;
  assert.deepEqual(both, {memberPostCount:2,timelineEventCount:2,perspectiveAngleCount:2,hasTimeline:true,hasPerspectives:true});
  for (const url of [first,second]) {
    assert.deepEqual(wire(db,'').find(item => item.url === url).availability, both);
    const view = investigatedSource(sourceReport(db,url));
    assert.deepEqual(view.availability, both);
    assert.match(renderInvestigation(view,'timeline'), /2 events/);
    assert.match(renderInvestigation(view,'perspectives'), /2 reporting angles/);
  }
  for (const url of [document,evidenceOnly]) assert.equal(sourceReport(db,url).item.availability.hasTimeline,false);
  publishStory(db, {...story,sources});
  assert.equal(sourceReport(db,first).item.availability.hasTimeline,false);
  withdraw(db, story.id,'Withdraw fixture','test');
  assert.equal(detail(),null);
  assert.equal(sourceReport(db,first).coverage,null);
});
