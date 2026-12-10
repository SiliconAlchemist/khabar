import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {openDatabase} from '../server/database.mjs';
import {initialize} from '../workers/newsroom.mjs';

test('clean initialization registers sources without importing bundled content',()=>{
  const db=openDatabase(':memory:');
  try {
    initialize(db,{seed:false,sourcePack:false});
    assert.ok(db.prepare('SELECT count(*) AS n FROM accounts').get().n>0);
    for (const table of ['wire','posts','published_stories'])
      assert.equal(db.prepare('SELECT count(*) AS n FROM '+table).get().n,0);
    initialize(db,{seed:false});
    assert.ok(db.prepare('SELECT count(*) AS n FROM wire').get().n>0);
  } finally { db.close(); }
});

test('clean ingest refuses imported inputs',()=>{
  const cli=new URL('../workers/khabar.mjs',import.meta.url);
  const run=(...args)=>spawnSync(process.execPath,[fileURLToPath(cli),...args],{encoding:'utf8'});
  assert.match(run('ingest','--clean','--run','fixture','--input','fixture.json').stderr,/requires live ingest/);
});

