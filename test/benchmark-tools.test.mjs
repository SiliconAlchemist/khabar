import test from 'node:test';
import assert from 'node:assert/strict';
import { makeTools, editReport, splitPassages, validateDecision } from '../workers/editor-run.mjs';
import { pairs } from '../workers/benchmark.mjs';
import { readAstraAnswer } from '../workers/astra-replay.mjs';

test('Astra accepts a completed JSON answer alongside CLI bookkeeping',()=>{
  const result=readAstraAnswer([
    {type:'item.completed',item:{type:'error',message:'retrying connection'}},
    {type:'item.completed',item:{type:'todo_list',items:[]}},
    {type:'item.completed',item:{type:'agent_message',text:'{"actions":[]}'}},
    {type:'turn.completed'}
  ]);
  assert.deepEqual(result,{actions:[]});
});

test('Astra rejects tool attempts and unknown items even with a valid final answer',()=>{
  const answer={type:'item.completed',item:{type:'agent_message',text:'{}'}};
  for (const type of ['mcp_tool_call','command_execution','web_search','unrecognized']) {
    assert.throws(()=>readAstraAnswer([{type:'item.started',item:{type}},answer,{type:'turn.completed'}]),
      new RegExp(type));
  }
  assert.throws(()=>readAstraAnswer([answer,{type:'turn.failed'}]),/did not complete/);
  assert.throws(()=>readAstraAnswer([{type:'turn.completed'}]),/invalid JSON/);
});

const record=(id,text,availableAt,origin=id)=>({id,text,availableAt,origin,title:id,url:'https://example.org/'+id});
const oldest=record('old','Review notice. A decisive clause concerns blue permits.','2026-01-01');
const newer=record('new','The commission voted on 4 January 2026.','2026-01-04');
const future=record('future','The blue permits were revoked.','2026-01-05');

test('retrieval finds later passages and excludes records after the case date',async()=>{
  const tools=makeTools([oldest,newer],[future]);
  try {
    const hits=await tools.call({tool:'search_corpus',query:'blue permits'},newer,[]);
    assert.equal(hits[0].id,'old:1');
    assert.deepEqual(await tools.call({tool:'open_source',id:'future:0'},newer,[]),[]);
    assert.deepEqual(await tools.call({tool:'search_web',query:'blue permits'},newer,[]),[]);
    const unicode=record('unicode','📰  नमस्ते दुनिया।\nA follow-up.',oldest.availableAt);
    const offsets=splitPassages(unicode);
    assert.equal(Array.from(unicode.text).slice(offsets[1].start,offsets[1].end).join(''),'A follow-up.');
  } finally { tools.close(); }
});

test('a scripted editor uses the same retrieval and validation as the live runner',async()=>{
  const tools=makeTools([oldest,newer]);
  const events=[];
  try {
    const decision=await editReport(newer,tools,[],async prompt=>{
      const input=JSON.parse(prompt);
      if (!input.evidence) return {actions:[{tool:'search_corpus',query:'blue permits'}]};
      assert.ok(input.evidence.some(p=>p.id==='old:1'));
      return {story:null,development:null,title:'Commission vote',
        events:[{date:'2026-01-04',title:'Commission voted',passage:'new:0'}],angles:[],checks:[]};
    },event=>events.push(event));
    assert.equal(decision.story,'story-new');
    assert.equal(events[0].tool,'search_corpus');
    assert.throws(()=>validateDecision({story:null,development:null,title:'Vote',events:[],angles:[],
      checks:[{claim:'new:0',verdict:'supported',evidence:['future:0']}]},newer,[],[tools.lookup('new:0')]),
    /Passage was not opened/);
  } finally { tools.close(); }
});

test('pairwise scorer identifies two false joins and one missed join',()=>{
  const gold=['A','B','C','D'].map((id,i)=>({id,development:i<2?'one':'two'}));
  const guessed=new Map(gold.map(({id},i)=>[id,{development:i<3?'one':'two'}]));
  assert.deepEqual(pairs(gold,guessed,'development'),{tp:1,fp:2,fn:1,precision:1/3,recall:1/2,f1:.4});
  assert.equal(pairs(gold,new Map(),'development').f1,0);
});
