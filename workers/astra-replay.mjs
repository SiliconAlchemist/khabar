import { spawn } from 'node:child_process';
import { mkdtemp, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { editReport, system } from './editor-run.mjs';
import { readJson, writeJson } from './local-models.mjs';

export const astraModel = 'gpt-6.2-astra';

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

// Codex emits warnings as error items, even on a successful turn. Only the final
// agent message is editorial content. Keep unknown item types closed by default.
const passiveItems = new Set(['reasoning','agent_message','error','todo_list','plan','context_compaction']);

export function readAstraAnswer(events) {
  const completed = events.find(e=>e.type==='turn.completed');
  if (!completed || events.some(e=>e.type==='turn.failed')) {
    throw Error('Codex turn did not complete.');
  }
  const activity = events.filter(e=>['item.started','item.updated','item.completed'].includes(e.type));
  const unexpected = activity.map(e=>e.item?.type ?? 'unknown').filter(type=>!passiveItems.has(type));
  if (unexpected.length) throw Error('Astra returned disallowed CLI activity: '+[...new Set(unexpected)].join(', '));
  const answer = activity.findLast(e=>e.type==='item.completed' && e.item.type==='agent_message')?.item.text;
  try { return JSON.parse(answer); }
  catch { throw new SyntaxError('Astra returned invalid JSON.'); }
}

// Both edition runs and benchmarks use the same ChatGPT session and inference settings.
export async function withAstra(operation, logCall) {
  const cwd = await mkdtemp(join(tmpdir(),'khabar-astra-'));
  try {
    const login = await codex(cwd,['login','status']);
    if (!/logged in using chatgpt/i.test(login)) throw Error('Run codex login and sign in with your personal ChatGPT account.');
    const infer = async (prompt, meta, budget) => {
      const start = Date.now();
      let usage, failure, itemTypes;
      try {
        const output = await codex(cwd,['exec','--model',astraModel,'--ephemeral','--skip-git-repo-check',
          '--ignore-user-config','--sandbox','read-only','--disable','shell_tool','--disable','unified_exec',
          '--disable','apps','--disable','plugins',
          '-c','web_search=disabled','-c','forced_login_method=chatgpt','-c','model_reasoning_effort=low','--json','-'],
          system+' Use only the supplied packet. Express any requested searches as JSON actions for Khabar to execute. Do not call tools yourself. Aim for at most '+budget+' output tokens.\n'+prompt)
          .catch(error=>{ error.astraUnavailable=true; throw error; });
        const events = output.trim().split(/\r?\n/).map(line => JSON.parse(line));
        itemTypes = [...new Set(events.map(e=>e.item?.type).filter(Boolean))];
        usage = events.find(e=>e.type==='turn.completed')?.usage;
        return readAstraAnswer(events);
      } catch (error) {
        failure = error.message;
        throw error;
      } finally {
        logCall({type:'inference',...meta,model:astraModel,ms:Date.now()-start,usage,failure,itemTypes,
          promptTokens:usage?.input_tokens ?? null,completionTokens:usage?.output_tokens ?? null,
          reasoningTokens:usage?.reasoning_output_tokens ?? null});
      }
    };
    return await operation(infer);
  } finally { await rmdir(cwd).catch(()=>{}); }
}

export async function replayAstra(dir, cases, tools, score, gold) {
  const path = join(dir,'astra-replay.json');
  const saved = await readJson(path) ?? {model:astraModel,rows:[],calls:[]};
  const history = saved.rows.filter(r => r.decision).map(r => ({reportId:r.id,...r.decision}));
  const completed = new Set(saved.rows.map(r => r.id));
  const pending = cases.filter(s=>!completed.has(s.id));
  if (pending.length) await withAstra(async infer => {
    for (const source of pending) {
      console.log('Astra replay', saved.rows.length+1, '/', cases.length, source.id);
      let failure;
      const benchmarkInfer = async (...args) => {
        try { return await infer(...args); }
        catch (error) {
          if (error instanceof SyntaxError) return {};
          if (error.astraUnavailable) failure = error;
          throw error;
        }
      };
      try {
        const decision = await editReport(source,tools,history,benchmarkInfer,()=>{});
        saved.rows.push({id:source.id,decision});
        history.push({reportId:source.id,...decision});
      } catch (error) {
        if (failure) { await writeJson(path,saved); throw failure; }
        saved.rows.push({id:source.id,error:error.message});
      }
      saved.evaluation = score(gold,saved.rows);
      await writeJson(path,saved);
    }
  },call=>saved.calls.push(call));
  console.log('Astra replay results:',path);
}
