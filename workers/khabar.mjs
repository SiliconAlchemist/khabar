import { storyCoverage } from '../server/story-availability.mjs';
import { visibleStories } from '../server/edition.mjs';
import { parseArgs } from 'node:util';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync } from 'node:fs';
import { readFile, mkdir, open, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { networkInterfaces } from 'node:os';
import { createServer } from 'node:net';
import { openDatabase } from '../server/database.mjs';
import { ingestWire, wire } from '../server/wire.mjs';
import { identifySource } from '../server/catalog.mjs';
import { transaction } from '../server/newsroom-db.mjs';
import { extractDocument, fetchDocument } from '../server/artifacts.mjs';
import { collectEdition, initialize, transcribeDue } from './newsroom.mjs';
import { data, root, install, profile, profiles, readJson, writeJson, serveModel, startService, stopService } from './local-models.mjs';
import { editorVersion, editReport, generate, hash, liveEvidence, makeTools, materialize, readCorpus } from './editor-run.mjs';
import { astraModel, withAstra } from './astra-replay.mjs';
import { headlinePacket, publishHeadlineCoverage } from './headline-coverage.mjs';
import { refreshReaderSummaries } from './reader-summaries.mjs';
import { benchmark, summarize } from './benchmark.mjs';

function runPath(name) {
  if (!/^[a-z\d][a-z\d-]{0,63}$/.test(name ?? '')) throw Error('Supply a run ID using lowercase letters, numbers and hyphens.');
  return join(data,'runs',name);
}

async function lock(path, operation) {
  await mkdir(path,{recursive:true});
  const file = join(path,'lock');
  let handle;
  try { handle=await open(file,'wx'); }
  catch (error) {
    if (error.code!=='EEXIST') throw error;
    const owner=Number(await readFile(file,'utf8'));
    if (!owner) throw Error('Run is starting: '+path);
    try { process.kill(owner,0); }
    catch (failure) {
      if (failure.code!=='ESRCH') throw failure;
      await rm(file,{force:true});
      return lock(path,operation);
    }
    throw Error('Run or model operation is active: '+path);
  }
  try { await handle.writeFile(String(process.pid)); return await operation(); }
  finally { await handle.close(); await rm(file,{force:true}); }
}

function modelLock(operation) { return lock(join(data,'gpu'),operation); }

function editorConfig(name = 'astra') {
  if (name === 'astra') return {name, sha:astraModel};
  return profile(name);
}

async function withEditor(name, emit, edit) {
  const start = performance.now();
  if (name === 'astra') return withAstra(infer => {
    emit({type:'model-ready',model:astraModel,ms:Math.round(performance.now()-start)});
    return edit(infer);
  },emit);
  return modelLock(async () => {
    const model = await serveModel(name);
    emit({type:'model-ready',model:model.alias,weightsHash:model.sha,ms:Math.round(performance.now()-start)});
    return edit((prompt,meta,max)=>generate(model,prompt,emit,meta,max));
  });
}

function importReports(db, items) {
  if (!Array.isArray(items)) throw Error('Input must be a JSON array of source records.');
  transaction(db,()=>{
    ingestWire(db,items);
    for (const item of items.filter(item=>item.excerptAllowed===true && item.text)) {
      const {url}=identifySource(item);
      const row=db.prepare('SELECT current_post_id FROM collected_sources WHERE url=?').get(url);
      if (!row?.current_post_id) continue;
      db.prepare('INSERT OR IGNORE INTO grants VALUES (?,?,?,?,?,NULL,NULL)')
        .run(row.current_post_id,'editor:local-cli',item.publisher,Number(item.hostedAllowed===true),1);
      if (item.origin) db.prepare('INSERT OR IGNORE INTO source_origins VALUES (?,?)').run(url,item.origin);
      if (Array.isArray(item.parts) && item.parts.length && item.parts.map(part=>part.text).join('\n')===item.text) {
        db.prepare('INSERT OR IGNORE INTO artifacts VALUES (?,?,?,?,?,?,?)')
          .run(row.current_post_id,item.documentHash ?? hash(item.text),item.publisher,'Operator-approved excerpt',
            item.mime ?? 'text/plain',JSON.stringify(item.parts),Date.parse(item.capturedAt) || Date.now());
      }
    }
  });
}

function probeFeedPort(port, lan) {
  return new Promise((resolve,reject)=>{
    const probe=createServer();
    probe.once('error',error=>error.code==='EADDRINUSE'?resolve(null):reject(error));
    probe.listen(port,lan?'0.0.0.0':'127.0.0.1',()=>{
      const available=probe.address().port;
      probe.close(error=>error?reject(error):resolve(available));
    });
  });
}

async function feed(name, options) {
  const database = join(runPath(name),'edition.sqlite');
  if (!existsSync(database) || !await readJson(join(runPath(name),'summary.json'))) throw Error('Run has no feed yet.');
  const old=await readJson(join(runPath(name),'feed.json'));
  const lan=options.lan ?? old?.lan ?? false;
  let port=Number(options.port ?? old?.port ?? 4181);
  if (!Number.isInteger(port) || port<1024 || port>65535) throw Error('Invalid feed port.');
  const ready = async () => {
    try {
      const res=await fetch('http://127.0.0.1:'+port+'/health',{signal:AbortSignal.timeout(1000)});
      if (!res.ok) return false;
      return (await res.json()).run===name;
    } catch { return false; }
  };
  const samePreview=await ready();
  if (!samePreview && await probeFeedPort(port,lan)===null) {
    if (options.port) throw Error('Feed port '+port+' is in use. Omit --port to choose a free port or specify a different port.');
    const occupied=port;
    port=await probeFeedPort(0,lan);
    console.log('Feed port '+occupied+' is in use. Using '+port+'.');
  }
  if (old && (old.port!==port || old.lan!==lan)) await stopService('feed-'+name);
  await startService('feed-'+name,process.execPath,[join(root,'server.mjs'),'--preview',...(lan?['--lan']:[])],
    ready,{KHABAR_DB:database,KHABAR_PREVIEW_RUN:name,PORT:String(port),KHABAR_PUBLIC_ORIGIN:''});
  await writeJson(join(runPath(name),'feed.json'),{port,lan});
  console.log('http://127.0.0.1:'+port+'/');
  if (lan) for (const address of Object.values(networkInterfaces()).flat().filter(a=>a.family==='IPv4'&&!a.internal)) {
    console.log('Phone: http://'+address.address+':'+port+'/');
  }
}

async function run(command, options) {
  const name=options.run;
  const path=runPath(name);
  if (options.clean) {
    if (command!=='ingest' || options.from || options.input) throw Error('--clean requires live ingest.');
    await mkdir(join(data,'runs'),{recursive:true});
    try { await mkdir(path); }
    catch (error) { if (error.code==='EEXIST') throw Error('Clean ingestion requires a new run ID.'); throw error; }
  }
  await lock(path,async()=>{
    const manifestPath=join(path,'manifest.json');
    let manifest=await readJson(manifestPath);
    if (command==='resume' && !manifest) throw Error('Unknown run '+name);
    if (manifest && command!=='resume') throw Error('Run already exists. Use resume --run '+name);
    const emit=event=>appendFileSync(join(path,'events.jsonl'),JSON.stringify({at:new Date().toISOString(),...event})+'\n');
    const inputDb=join(path,'input.sqlite');
    const editionDb=join(path,'edition.sqlite');
    if (!manifest) {
      const config=editorConfig(options.editor);
      const evidence=options.evidence ? await readJson(resolve(options.evidence)) : [];
      if (!Array.isArray(evidence)) throw Error('Evidence must be a JSON array of source records.');
      for (const item of evidence) if (item.excerptAllowed!==true || !item.text || !Number.isFinite(Date.parse(item.publishedAt)))
        throw Error('Each captured source needs text, publishedAt and excerptAllowed=true.');
      manifest={name,editor:config.name,modelHash:config.sha,editorVersion,from:options.from,input:options.input?resolve(options.input):undefined,
        clean:Boolean(options.clean),summaries:Boolean(options.summaries),liveWeb:Boolean(options['live-web']),evidence,createdAt:new Date().toISOString()};
      if (command==='edit' && !options.from) throw Error('Use edit --from <run>.');
      if (options.from===name) throw Error('Use a different run ID for a replay.');
      if (options.from && options['live-web']) throw Error('Use the original run’s frozen evidence for replay.');
      await writeJson(manifestPath,manifest);
    }
    if (manifest.editorVersion!==editorVersion || manifest.modelHash!==editorConfig(manifest.editor).sha)
      throw Error('Run settings changed. Start a new run.');
    if (!manifest.inputHash) {
      const phase=performance.now();
      let failures=0;
      if (manifest.from) {
        const parent=runPath(manifest.from);
        const original=await readJson(join(parent,'manifest.json'));
        if (!original?.inputHash) throw Error('Source run has no frozen input.');
        manifest.evidence=original.evidence;
        manifest.liveWeb=false;
        manifest.sourceRunUsedLiveWeb=Boolean(original.liveWeb || original.sourceRunUsedLiveWeb);
        const source=openDatabase(join(parent,'input.sqlite'));
        try { await backup(source,inputDb); } finally { source.close(); }
      } else {
        const db=openDatabase(inputDb);
        try {
          if (manifest.input) importReports(db,JSON.parse((await readFile(manifest.input,'utf8')).replace(/^\uFEFF/,'')));
          else {
            initialize(db,{seed:false,sourcePack:!manifest.clean});
            if (manifest.clean && !manifest.initialCounts) {
              manifest.initialCounts=Object.fromEntries(['wire','posts','published_stories']
                .map(table=>[table,db.prepare('SELECT count(*) AS count FROM '+table).get().count]));
              await writeJson(manifestPath,manifest);
            }
            failures=await collectEdition(db,event=>emit({type:'collection',...event}));
          }
          importReports(db,manifest.evidence.map(item=>({...item,format:'material'})));
          failures+=await transcribeDue(db,event=>emit({type:'transcription',...event}));
        } finally { db.close(); }
      }
      const db=openDatabase(inputDb);
      try { manifest.inputHash=hash([readCorpus(db),manifest.evidence]); } finally { db.close(); }
      manifest.collectionFailures=failures;
      await writeJson(manifestPath,manifest);
      emit({type:'freeze',ms:Math.round(performance.now()-phase),failures,inputHash:manifest.inputHash});
    }
    const frozen=openDatabase(inputDb);
    let sources;
    let excludedLocalOnly=0;
    try {
      sources=readCorpus(frozen);
      if (hash([sources,manifest.evidence])!==manifest.inputHash) throw Error('Frozen input changed.');
      if (manifest.editor==='astra') {
        const restricted=new Set(frozen.prepare('SELECT post_id FROM grants WHERE hosted=0').all().map(row=>row.post_id));
        excludedLocalOnly=sources.filter(source=>restricted.has(source.postId)).length;
        sources=sources.filter(source=>!restricted.has(source.postId));
      }
      if (!existsSync(editionDb)) await backup(frozen,editionDb);
    } finally { frozen.close(); }
    const entries=await readJson(join(path,'decisions.json')) ?? [];
    const finished=new Set(entries.map(e=>e.reportId));
    const targets=sources.filter(s=>s.format && s.format!=='material');
    const db=openDatabase(editionDb);
    let headlineGroups=0, headlineError;
    try {
      if (!targets.length && (manifest.editor!=='astra' || new Set(headlinePacket(db).map(r=>r.publisher)).size<2))
        throw Error(excludedLocalOnly ? 'No hosted-eligible reports. Use a local editor for local-only sources.'
          : 'No eligible reports for editorial review.');
      const externalUrls=new Set(manifest.evidence.map(item=>identifySource(item).url));
      const tools=makeTools(sources.filter(s=>!externalUrls.has(s.url)),sources.filter(s=>externalUrls.has(s.url)),
        manifest.liveWeb?liveEvidence(db):undefined);
      try {
        if (targets.some(s=>!finished.has(s.id))) await withEditor(manifest.editor,emit,async infer=>{
          for (const source of targets) {
            if (finished.has(source.id)) { emit({type:'cache',reportId:source.id}); continue; }
            try {
              const decision=await editReport(source,tools,entries,infer,emit);
              entries.push({reportId:source.id,...decision});
              await writeJson(join(path,'decisions.json'),entries);
            } catch (error) {
              emit({type:'failure',reportId:source.id,error:error.message});
              console.error(source.id+': '+error.message);
              if (error.astraUnavailable) throw error;
            }
          }
        });
        const start=performance.now();
        materialize(db,entries,tools,manifest.editor);
        if (manifest.editor==='astra') {
          try {
            headlineGroups=await publishHeadlineCoverage(db,path,prompt=>withEditor('astra',emit,
              infer=>infer(prompt,{track:'headline-coverage'},2600)));
          } catch (error) {
            headlineError=error.message;
            emit({type:'failure',track:'headline-coverage',error:headlineError});
            console.error('Headline coverage: '+headlineError);
          }
        }
        emit({type:'edition-ready',ms:Math.round(performance.now()-start),reports:entries.length});
      } finally { tools.close(); }
    } finally { db.close(); }
    if (options.summaries || manifest.summaries) await summarizeEdition(editionDb);
    const finalDb=openDatabase(editionDb);
    let coverage;
    try {
      const index=storyCoverage(finalDb);
      const reports=wire(finalDb,'',index).filter(r=>r.format!=='material');
      const stories=visibleStories(finalDb).map(s=>index.story(s.id));
      coverage={read:reports.filter(r=>r.format==='read').length,watch:reports.filter(r=>r.format==='watch').length,
        fullText:reports.filter(r=>r.textId).length,readerSummaries:reports.filter(r=>r.hasSummary).length,
        reportTimelines:reports.filter(r=>r.availability.hasTimeline).length,
        reportPerspectives:reports.filter(r=>r.availability.hasPerspectives).length,
        storyTimelines:stories.filter(s=>s?.availability.hasTimeline).length,
        storyPerspectives:stories.filter(s=>s?.availability.hasPerspectives).length};
    } finally { finalDb.close(); }
    const events=(await readFile(join(path,'events.jsonl'),'utf8')).trim().split('\n').filter(Boolean).map(JSON.parse);
    const collectionOutcomes=Object.groupBy(events.filter(event=>event.type==='collection'),event=>event.status);
    const collectionStatus=Object.fromEntries(Object.entries(collectionOutcomes).map(([status,rows])=>[status,rows.length]));
    const summary={name,editor:manifest.editor,inputHash:manifest.inputHash,startedAt:manifest.createdAt,
      liveWeb:manifest.liveWeb,sourceRunUsedLiveWeb:manifest.sourceRunUsedLiveWeb ?? false,
      elapsedMs:Date.now()-Date.parse(manifest.createdAt),targets:targets.length,excludedLocalOnly,completed:entries.length,
      coverage,collectionStatus,initialCounts:manifest.initialCounts,headlineGroups,headlineError,finishedAt:new Date().toISOString(),collectionFailures:manifest.collectionFailures,...summarize(events)};
    await writeJson(join(path,'summary.json'),summary);
    console.log(JSON.stringify(summary,null,2));
    if (options.view) await feed(name,options);
    if (headlineError || summary.collectionFailures || summary.completed!==summary.targets) process.exitCode=1;
  });
}

async function summarizeEdition(database) {
  if (!existsSync(database)) throw Error('Run has no edition yet.');
  const db=openDatabase(database);
  try {
    const counts=await modelLock(()=>refreshReaderSummaries(db,()=>serveModel('qwen')));
    console.log('Reader summaries',counts);
    if (counts.failed) process.exitCode=1;
  } finally { db.close(); }
}

async function main([command, ...argv]) {
  const {values:options,positionals:args}=parseArgs({args:argv,allowPositionals:true,options:{
    run:{type:'string'},editor:{type:'string'},editors:{type:'string'},from:{type:'string'},runs:{type:'string'},
    input:{type:'string'},evidence:{type:'string'},'live-web':{type:'boolean'},view:{type:'boolean'},port:{type:'string'},
    lan:{type:'boolean'},suite:{type:'string'},answers:{type:'string'},'dry-run':{type:'boolean'},
    output:{type:'string'},limit:{type:'string'},summaries:{type:'boolean'},clean:{type:'boolean'}
  }});
  if (options.clean && command!=='ingest') throw Error('--clean is only supported by ingest.');
  switch (command) {
    case 'doctor': {
      const db=new DatabaseSync(':memory:');
      try { db.exec('CREATE VIRTUAL TABLE probe USING fts5(text)'); }
      finally { db.close(); }
      console.log('Node '+process.version+' · SQLite FTS5 available · '+root);
      for (const key of Object.keys(profiles)) console.log(key,existsSync(profile(key).weights)?'installed':'missing',profile(key).weights);
      break;
    }
    case 'evidence': {
      if (args[0]!=='capture' || !options.input || !options.output) throw Error('Use evidence capture --input <approved URLs JSON> --output <evidence JSON>.');
      const records=await readJson(resolve(options.input));
      if (!Array.isArray(records) || !records.length || records.some(item=>item.excerptAllowed!==true ||
          !item.title || !item.publisher || !Number.isFinite(Date.parse(item.publishedAt)))) {
        throw Error('Supply approved source records with URL, title, publisher, language, publishedAt and excerptAllowed=true.');
      }
      const captured=[];
      for (const record of records) {
        const {bytes,type}=await fetchDocument(record.url);
        const parts=await extractDocument(bytes,type);
        const text=parts.map(part=>part.text).join('\n');
        if (!text.trim()) throw Error('No extractable passages at '+record.url);
        captured.push({...record,kind:'article',format:'material',text,capturedAt:new Date().toISOString(),parts,
          mime:type,documentHash:createHash('sha256').update(bytes).digest('hex')});
      }
      await writeJson(resolve(options.output),captured);
      console.log('Captured '+captured.length+' sources to '+resolve(options.output));
      break;
    }
    case 'models':
      if (args[0]==='list') for (const name of Object.keys(profiles)) console.log(name,existsSync(profile(name).weights)?'installed':'missing',profile(name).weights);
      else if (args[0]==='install' && args.length>1) await modelLock(async()=>{
        for (const name of args.slice(1)) {
          try { console.log(await install(name)); }
          catch (error) { console.error(name+': '+error.message); process.exitCode=1; }
        }
      });
      else if (args[0]==='serve') console.log(await modelLock(()=>serveModel(args[1])));
      else if (args[0]==='stop') console.log(await modelLock(()=>stopService('model-'+profile(args[1]).name))?'Stopped':'No managed model running');
      else throw Error('Use models list | install <profiles> | serve <profile> | stop <profile>.');
      break;
    case 'ingest': case 'edit': case 'resume': await run(command,options); break;
    case 'summarize': {
      const path=runPath(options.run);
      await lock(path,()=>summarizeEdition(join(path,'edition.sqlite')));
      break;
    }
    case 'feed':
      if (args[0]==='stop') console.log(await stopService('feed-'+runPath(options.run).split(/[\\/]/).at(-1))?'Stopped':'No managed feed running');
      else await feed(options.run,options);
      break;
    case 'status': {
      const path=runPath(options.run);
      const manifest=await readJson(join(path,'manifest.json'));
      if (!manifest) throw Error('Unknown run.');
      console.log({run:manifest.name,editor:manifest.editor,phase:manifest.inputHash?'editing or complete':'collecting',
        completed:(await readJson(join(path,'decisions.json')) ?? []).length,summary:await readJson(join(path,'summary.json'))});
      break;
    }
    case 'report': {
      const names=options.runs?.split(',') ?? [];
      if (!names.length) throw Error('Supply --runs name,name.');
      const rows=[];
      const posts=new Map();
      for (const name of names) {
        const row=await readJson(join(runPath(name),'summary.json'));
        if (!row) throw Error('No summary for '+name);
        const preview=await readJson(join(runPath(name),'feed.json'));
        const url=preview?'http://127.0.0.1:'+preview.port+'/':null;
        rows.push({...row,feed:url});
        for (const decision of await readJson(join(runPath(name),'decisions.json')) ?? []) {
          if (!posts.has(decision.reportId)) posts.set(decision.reportId,{});
          posts.get(decision.reportId)[name]=url ? url+'#story/'+encodeURIComponent(decision.story)+'/post' : decision.story;
        }
      }
      console.log(JSON.stringify({comparable:new Set(rows.map(r=>r.inputHash)).size===1 && rows.every(r=>!r.liveWeb) && new Set(rows.map(r=>r.excludedLocalOnly ?? 0)).size===1,
        runs:rows,reportLinks:Object.fromEntries(posts)},null,2));
      break;
    }
    case 'bench': await benchmark(args[0],options,modelLock); break;
    default: console.log('Use doctor | models | ingest | edit | feed | status | resume | report | bench');
  }
}

main(process.argv.slice(2)).catch(error=>{ console.error(error.message); process.exitCode=1; });
