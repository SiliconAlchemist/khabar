import { appendFileSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { data, root, readJson, writeJson, serveModel, profile } from './local-models.mjs';
import { editReport, editorVersion, generate, hash, makeTools, packetFor, system, validateDecision } from './editor-run.mjs';
import { replayAstra } from './astra-replay.mjs';

const ratio = (n,d) => d ? n/d : null;
const f1 = (p,r) => p===null || r===null ? null : p+r ? 2*p*r/(p+r) : 0;

export function pairs(gold, predicted, key) {
  let tp=0,fp=0,fn=0;
  for (let i=0;i<gold.length;i++) for (let j=i+1;j<gold.length;j++) {
    const [a,b]=[gold[i],gold[j]];
    const same=a[key]===b[key];
    const p=predicted.get(a.id)?.[key], q=predicted.get(b.id)?.[key];
    if (p && p===q) { if (same) tp++; else fp++; }
    else if (same) fn++;
  }
  const precision=ratio(tp,tp+fp),recall=ratio(tp,tp+fn);
  return {tp,fp,fn,precision,recall,f1:ratio(2*tp,2*tp+fp+fn)};
}

function bcubed(gold,predicted,key) {
  const valid=gold.filter(g=>predicted.has(g.id));
  let p=0,r=0;
  for (const g of valid) {
    const actual=gold.filter(other=>other[key]===g[key]);
    const cluster=valid.filter(other=>predicted.get(other.id)[key]===predicted.get(g.id)[key]);
    const intersection=actual.filter(other=>cluster.includes(other)).length;
    p+=intersection/cluster.length;
    r+=intersection/actual.length;
  }
  const precision=ratio(p,valid.length),recall=ratio(r,valid.length);
  return {precision,recall,f1:f1(precision,recall),completed:valid.length,total:gold.length};
}

export function score(gold, rows) {
  const predictions=new Map(rows.filter(r=>r.decision).map(r=>[r.id,r.decision]));
  const timeline={tp:0,fp:0,fn:0}, angles={tp:0,fp:0,fn:0};
  const stance={};
  let attribution=0, observations=0, checks=0, grounded=0, unsupported=0, decisive=0;
  const detail=[];
  for (const g of gold) {
    const result=predictions.get(g.id) ?? {};
    const entry={id:g.id,missing:!predictions.has(g.id)};
    for (const [key,metrics,match] of [
      ['events',timeline,(a,b)=>a.date===b.date && b.passages.includes(a.passage) && contains(a.title,b.terms)],
      ['angles',angles,(a,b)=>b.passages.includes(a.passage) && contains(a.speaker,b.speaker) &&
        contains(a.target,b.target) && contains(a.label,b.terms)]
    ]) {
      if (!g[key]) continue;
      const expected=[...g[key]];
      const actual=result[key] ?? [];
      let matched=0;
      for (const a of actual) {
        const i=expected.findIndex(b=>match(a,b));
        if (i>=0) { expected.splice(i,1); matched++; }
      }
      metrics.tp+=matched; metrics.fp+=actual.length-matched; metrics.fn+=expected.length;
      entry[key]={matched,extra:actual.length-matched,missing:expected.length};
    }
    for (const a of g.angles ?? []) {
      const guess=result.angles?.find(x=>a.passages.includes(x.passage) && contains(x.target,a.target));
      const attributed=guess && contains(guess.speaker,a.speaker);
      observations++;
      if (attributed) attribution++;
      const confusion=stance[a.stance] ??= {};
      const key=attributed?guess.stance:'missing';
      confusion[key]=(confusion[key] ?? 0)+1;
    }
    for (const c of g.checks ?? []) {
      checks++;
      const hit=result.checks?.find(x=>c.claim===x.claim);
      const ok=hit && hit.verdict===c.verdict && c.sets.some(set=>set.every(id=>hit.evidence.includes(id)));
      if (ok) grounded++;
      entry.checks ??= [];
      entry.checks.push({claim:c.claim,accepted:Boolean(ok)});
    }
    for (const c of result.checks ?? []) if (c.verdict!=='unconfirmed') {
      decisive++;
      if (!g.checks?.some(x=>x.claim===c.claim && x.verdict===c.verdict &&
        x.sets.some(set=>set.every(id=>c.evidence.includes(id))))) unsupported++;
    }
    detail.push(entry);
  }
  function metrics(m) {
    const precision=ratio(m.tp,m.tp+m.fp),recall=ratio(m.tp,m.tp+m.fn);
    return {...m,precision,recall,f1:ratio(2*m.tp,2*m.tp+m.fp+m.fn)};
  }
  const classes=['for','against','conditional','unstated'].map(label=>{
    const tp=stance[label]?.[label] ?? 0;
    const support=Object.values(stance[label] ?? {}).reduce((a,b)=>a+b,0);
    const fp=Object.entries(stance).reduce((sum,[key,row])=>sum+(key===label?0:row[label] ?? 0),0);
    return {label,support,f1:support ? 2*tp/(support+tp+fp) : null};
  });
  const valid=classes.filter(c=>c.f1!==null);
  return {count:gold.length,completed:predictions.size,story:pairs(gold,predictions,'story'),
    development:pairs(gold,predictions,'development'),b3:bcubed(gold,predictions,'development'),
    timeline:metrics(timeline),angles:metrics(angles),stance:{confusion:stance,classes,
      macroF1:ratio(valid.reduce((sum,c)=>sum+c.f1,0),valid.length),attribution,observations},
    factCheck:{grounded,checks,accuracy:ratio(grounded,checks),decisive,unsupported},detail};
}

function contains(value, alternatives) {
  return !alternatives?.length || alternatives.some(term=>value.toLowerCase().includes(term.toLowerCase()));
}

export function summarize(events) {
  const calls=events.filter(e=>e.type==='inference');
  const durations=calls.map(e=>e.ms).sort((a,b)=>a-b);
  const percentile=p=>durations.length?durations[Math.ceil(durations.length*p)-1]:null;
  const stats=key=>{
    const values=calls.map(e=>e[key]).filter(Number.isFinite);
    return {total:values.length?values.reduce((a,b)=>a+b,0):null,reportedCalls:values.length};
  };
  const speed=calls.map(e=>e.tokensPerSecond).filter(Number.isFinite);
  const stages={};
  for (const event of events) {
    const stage=stages[event.type] ??= {count:0,measuredMs:0};
    stage.count++;
    if (Number.isFinite(event.ms)) stage.measuredMs+=event.ms;
  }
  return {calls:calls.length,failedCalls:calls.filter(e=>e.failure).length,p50Ms:percentile(.5),p95Ms:percentile(.95),
    promptTokens:stats('promptTokens'),completionTokens:stats('completionTokens'),reasoningTokens:stats('reasoningTokens'),
    meanReportedGenerationTokensPerSecond:ratio(speed.reduce((a,b)=>a+b,0),speed.length),
    cacheHits:events.filter(e=>e.type==='cache').length,toolCalls:events.filter(e=>e.type==='tool').length,stages};
}

async function loadSuite(name) {
  if (!/^[a-z\d-]+$/.test(name)) throw Error('Invalid suite name.');
  const dir=join(root,'bench',name);
  const sources=await readJson(join(dir,'sources.json'));
  const gold=await readJson(join(dir,'gold.json'));
  if (!Array.isArray(sources) || !Array.isArray(gold)) throw Error('Suite needs bench/'+name+'/sources.json and gold.json.');
  const web=await readJson(join(dir,'evidence.json')) ?? [];
  const ids=new Set([...sources,...web].map(s=>s.id));
  if (ids.size!==sources.length+web.length || [...sources,...web].some(s=>!s.text?.trim() || !s.origin || !s.url ||
    !Number.isFinite(Date.parse(s.availableAt)) || !/^[a-z\d-]+$/.test(s.id)) ||
    new Set(gold.map(x=>x.id)).size!==gold.length || sources.some(s=>!gold.some(g=>g.id===s.id)))
    throw Error('Invalid benchmark source or gold records.');
  const order=(a,b)=>a.availableAt.localeCompare(b.availableAt)||a.id.localeCompare(b.id);
  sources.sort(order);
  return {sources,gold,web,digest:hash([sources,gold,web,editorVersion])};
}

const astraIds=['r09','r11','r15','r19'];

function frozenCards(sources,source,tools) {
  const related=[...new Set(tools.related(source).map(p=>p.source))];
  const previous=new Set(sources.slice(0,sources.indexOf(source)).map(s=>s.id));
  return related.filter(id=>previous.has(id)).slice(0,3).map(id=>({
    story:'story-'+id,development:'event-'+id,title:tools.source(id).title
  }));
}

function resolveAnchors(rows) {
  const prior=new Map();
  return rows.map(row=>{
    if (!row.decision) return row;
    const d=row.decision;
    const linked=prior.get(d.story);
    const parent=prior.get(d.development);
    const decision={...d,story:linked?.story ?? d.story,development:parent?.development ?? d.development};
    prior.set('story-'+row.id,decision);
    prior.set('event-'+row.id,decision);
    return {...row,decision};
  });
}

function astraPackets(suite,tools) {
  return astraIds.map(id=>{
    const source=suite.sources.find(s=>s.id===id);
    if (!source?.hosted) throw Error('Astra packet is missing a hosted-eligible source: '+id);
    const p=packetFor(source,tools,id==='r09'?frozenCards(suite.sources,source,tools).slice(0,1):[]);
    p.evidence=p.evidence.filter(e=>tools.source(e.source)?.hosted).slice(0,4);
    const original=JSON.parse(p.prompt);
    const render=()=>JSON.stringify({...original,evidence:p.evidence.map(({id,quote,origin})=>({id,quote,origin}))});
    p.prompt=render();
    while (Buffer.byteLength(system+'\n'+p.prompt)>1600 && p.evidence.length>1) {
      p.evidence.pop();
      p.prompt=render();
    }
    p.inputBytes=Buffer.byteLength(system+'\n'+p.prompt);
    if (p.inputBytes>1600) throw Error('Packet exceeds the conservative byte budget: '+id);
    return {...p,digest:hash([system,p.prompt])};
  });
}

export async function benchmark(command, options, modelLock) {
  const name=options.suite ?? 'v1';
  const suite=await loadSuite(name);
  const limit=options.limit===undefined ? Infinity : Number(options.limit);
  if (limit!==Infinity && (!Number.isInteger(limit) || limit<1)) throw Error('Invalid --limit.');
  const dir=join(data,'bench',name,suite.digest.slice(0,12)+(limit===Infinity?'':'-sample-'+limit));
  const tools=makeTools(suite.sources,suite.web);
  const goldById=new Map(suite.gold.map(g=>[g.id,g]));
  const heldOut=suite.sources.map(s=>goldById.get(s.id)).filter(g=>g.split!=='dev');
  const locked=heldOut.slice(0,limit);
  const lockedIds=new Set(locked.map(g=>g.id));
  const results={};
  try {
    if (command==='validate') {
      console.log({suite:name,items:suite.sources.length,locked:locked.length,digest:suite.digest});
      return;
    }
    const packets=limit===Infinity ? astraPackets(suite,tools) : [];
    if (!packets.length && ['export-astra','import-astra'].includes(command)) throw Error('Astra packets use the full suite.');
    await mkdir(dir,{recursive:true});
    if (command==='replay-astra') {
      if ([...suite.sources,...suite.web].some(source=>source.hosted!==true)) throw Error('Replay requires hosted-eligible inputs.');
      const cases=suite.sources.filter(source=>lockedIds.has(source.id));
      if (options['dry-run']) {
        console.log({model:'gpt-6.2-astra',cases:cases.length,maxModelTurns:2*cases.length,directory:dir});
        return;
      }
      await modelLock(()=>replayAstra(dir,cases,tools,score,locked));
      return;
    }
    if (command==='export-astra') {
      if (!options['dry-run']) {
        await writeJson(join(dir,'astra-packets.json'),packets.map(p=>({id:p.id,digest:p.digest,system,prompt:p.prompt,maxOutputTokens:400})));
      }
      console.log({directory:dir,packets:packets.map(({id,inputBytes,digest})=>({id,inputBytes,digest})),
        estimatedInputCeiling:packets.reduce((n,p)=>n+p.inputBytes,0),requestedOutputCeiling:1600});
      return;
    }
    if (command==='import-astra') {
      if (!options.answers) throw Error('Supply --answers <directory>.');
      const rows=[];
      for (const file of (await readdir(resolve(options.answers))).filter(f=>f.endsWith('.json'))) {
        const payload=await readJson(join(resolve(options.answers),file));
        const packet=packets.find(p=>p.id===payload.id && p.digest===payload.digest);
        if (!packet || rows.some(r=>r.id===packet.id)) throw Error('Unknown or duplicate packet: '+file);
        try { rows.push({id:packet.id,decision:validateDecision(payload.answer,packet.source,packet.cards,packet.evidence)}); }
        catch (error) { rows.push({id:packet.id,error:error.message}); }
      }
      const evaluation=score(locked.filter(g=>astraIds.includes(g.id)),rows);
      await writeJson(join(dir,'astra-results.json'),{rows,evaluation});
      console.log(JSON.stringify(evaluation,null,2));
      return;
    }
    if (command && command!=='compare') throw Error('Use bench [validate|compare|export-astra|import-astra].');
    const editors=[...new Set(options.editors?.split(',') ?? ['qwen','inkling'])];
    for (const editor of editors) profile(editor);
    results['all-singletons']={replay:score(locked,locked.map(g=>({id:g.id,decision:{story:g.id,development:g.id}})))};
    const baseline=[];
    const scoredSources=suite.sources.filter(s=>lockedIds.has(s.id));
    for (const source of scoredSources) {
      const lead=frozenCards(scoredSources,source,tools)[0];
      baseline.push({id:source.id,decision:{story:lead?.story ?? 'story-'+source.id,development:lead?.development ?? 'event-'+source.id}});
    }
    results.lexical={replay:score(locked,resolveAnchors(baseline))};
    for (const editor of editors) {
      const saved=await readJson(join(dir,editor+'.json'));
      const rows=saved?.rows ?? {};
      const eventFile=join(dir,editor+'.jsonl');
      const emit=e=>appendFileSync(eventFile,JSON.stringify(e)+'\n');
      const tracks=packets.length?['fixed','replay','astra-packets']:['fixed','replay'];
      async function evaluate(p) {
        const infer=(prompt,meta,max)=>generate(p,prompt,emit,meta,max);
        for (const track of tracks) {
          const history=[];
          const cases=track==='astra-packets'?packets.map(p=>p.source):suite.sources.filter(s=>lockedIds.has(s.id));
          for (const source of cases) {
            const key=track+':'+source.id;
            if (!rows[key]) {
              try {
                const packet=track==='astra-packets'?packets.find(p=>p.id===source.id):packetFor(source,tools,frozenCards(scoredSources,source,tools));
                const decision=track==='replay'?await editReport(source,tools,history,infer,emit):
                  validateDecision(await infer(packet.prompt,{track,reportId:source.id},track==='astra-packets'?400:850),
                    source,packet.cards,packet.evidence);
                rows[key]={id:source.id,decision};
              } catch(error) { rows[key]={id:source.id,error:error.message}; }
              await writeJson(join(dir,editor+'.json'),{rows,model:p.alias,weightsHash:p.sha});
            }
            if (rows[key].decision) history.push({reportId:source.id,...rows[key].decision});
          }
        }
      }
      const complete=tracks.every(track=>(track==='astra-packets'?astraIds:[...lockedIds]).every(id=>rows[track+':'+id]));
      if (!complete && command!=='compare') {
        try { await modelLock(async()=>evaluate(await serveModel(editor))); }
        catch(error) { results[editor]={unavailable:error.message}; process.exitCode=1; continue; }
      }
      results[editor]=Object.fromEntries(tracks.map(track=>{
        const predictions=Object.entries(rows).filter(([key])=>key.startsWith(track+':')).map(([,row])=>row);
        return [track,score(track==='astra-packets'?locked.filter(g=>astraIds.includes(g.id)):locked,
          track==='fixed'?resolveAnchors(predictions):predictions)];
      }));
      try { results[editor].telemetry=summarize((await readFile(eventFile,'utf8')).trim().split('\n').filter(Boolean).map(JSON.parse)); }
      catch (error) { if (error.code!=='ENOENT') throw error; }
    }
    const astra=await readJson(join(dir,'astra-results.json'));
    if (astra) results.astra={'astra-packets':astra.evaluation};
    const replay=await readJson(join(dir,'astra-replay.json'));
    if (replay?.evaluation) results.astra={...results.astra,replay:replay.evaluation};
    await writeJson(join(dir,'results.json'),{suite:name,digest:suite.digest,results});
    const heading=['# Khabar editor results','','| Editor | Track | Completed | Story F1 | Development F1 | Event F1 | Angle F1 | Stance F1 | Grounded checks |',
      '| --- | --- | --- | --- | --- | --- | --- | --- | --- |'];
    for (const [model,value] of Object.entries(results)) for (const [track,r] of Object.entries(value)) if (r.story) {
      heading.push('| '+[model,track,r.completed+'/'+r.count,r.story.f1,r.development.f1,r.timeline.f1,r.angles.f1,
        r.stance.macroF1,r.factCheck.accuracy].map(v=>typeof v==='number'?v.toFixed(3):v ?? 'N/A').join(' | ')+' |');
    }
    for (const [model,value] of Object.entries(results)) if (value.unavailable) heading.push('',model+' unavailable. '+value.unavailable);
    await writeFile(join(dir,'report.md'),heading.join('\n')+'\n');
    console.log('Benchmark report: '+join(dir,'report.md'));
  } finally { tools.close(); }
}
