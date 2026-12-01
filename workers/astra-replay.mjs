import { spawn } from 'node:child_process';
import { mkdtemp, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { editReport, system } from './editor-run.mjs';
import { readJson, writeJson } from './local-models.mjs';

const model = 'gpt-6.2-astra';

function codex(cwd, args, input = '') {
  const windows = process.platform === 'win32';
  // Only fixed CLI options enter the Windows command line. All case data goes through stdin.
  const env = {...process.env};
  delete env.OPENAI_API_KEY;
  delete env.CODEX_API_KEY;
  return new Promise((resolve, reject) => {
    const child = spawn(windows ? 'cmd.exe' : 'codex', windows ? ['/d','/c','codex',...args] : args,
      {cwd,env,windowsHide:true,stdio:'pipe'});
    let stdout = '', stderr = '';
    child.stdout.setEncoding('utf8').on('data', text => { stdout += text; });
    child.stderr.setEncoding('utf8').on('data', text => { stderr += text; });
    child.once('error', reject);
    child.stdin.on('error', error => { if (error.code !== 'EPIPE') reject(error); });
    child.once('close', code => code === 0 ? resolve(stdout + (args[0] === 'login' ? stderr : '')) :
      reject(Error((stderr || stdout || 'Codex CLI failed').trim().slice(-1200))));
    child.stdin.end(input);
  });
}

export async function replayAstra(dir, cases, tools, score, gold) {
  const path = join(dir,'astra-replay.json');
  const saved = await readJson(path) ?? {model,rows:[],calls:[]};
  const history = saved.rows.filter(r => r.decision).map(r => ({reportId:r.id,...r.decision}));
  const completed = new Set(saved.rows.map(r => r.id));
  const cwd = await mkdtemp(join(tmpdir(),'khabar-astra-'));
  try {
    if (completed.size < cases.length) {
      const login = await codex(cwd,['login','status']);
      if (!/logged in using chatgpt/i.test(login)) throw Error('Run codex login and sign in with your personal ChatGPT account.');
    }
    for (const source of cases) {
      if (completed.has(source.id)) continue;
      console.log('Astra replay', saved.rows.length+1, '/', cases.length, source.id);
      let failure;
      const infer = async (prompt, meta, budget) => {
        try {
          const start = Date.now();
          const output = await codex(cwd,['exec','--model',model,'--ephemeral','--skip-git-repo-check',
            '--ignore-user-config','--sandbox','read-only','-c','forced_login_method=chatgpt',
            '-c','model_reasoning_effort=low','--json','-'],
            system+' Use only the supplied packet. Do not invoke any CLI tools. Aim for at most '+budget+' output tokens.\n'+prompt);
          const events = output.trim().split(/\r?\n/).map(line => JSON.parse(line));
          const end = events.find(e => e.type === 'turn.completed');
          if (!end) throw Error('Codex turn did not complete.');
          saved.calls.push({reportId:meta.reportId,ms:Date.now()-start,usage:end.usage});
          const items = events.filter(e=>e.type==='item.completed').map(e=>e.item);
          if (items.some(i=>!['reasoning','agent_message'].includes(i.type))) throw Error('Unexpected external tool use in replay.');
          const answer = items.filter(i=>i.type==='agent_message').at(-1)?.text ?? '';
          try { return JSON.parse(answer); }
          catch { return {}; } // Score malformed responses as case errors.
        } catch (error) { failure = error; throw error; }
      };
      try {
        const decision = await editReport(source,tools,history,infer,()=>{});
        saved.rows.push({id:source.id,decision});
        history.push({reportId:source.id,...decision});
      } catch (error) {
        if (failure) { await writeJson(path,saved); throw failure; }
        saved.rows.push({id:source.id,error:error.message});
      }
      saved.evaluation = score(gold,saved.rows);
      await writeJson(path,saved);
    }
    console.log('Astra replay results:',path);
  } finally { await rmdir(cwd).catch(()=>{}); }
}
