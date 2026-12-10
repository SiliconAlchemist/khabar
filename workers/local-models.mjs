import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, closeSync, openSync, existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

export const root = fileURLToPath(new URL('../', import.meta.url));
export const data = join(root, 'data');
export const localAiDir = resolve(process.env.KHABAR_LOCAL_AI_DIR || join(data, 'local-ai'));
export const profiles = {
  qwen: { port: 8081, alias: 'khabar-qwen', file: 'qwen3-4b-instruct-2507-q4_k_m.gguf',
    repo: 'unsloth/Qwen3-4B-Instruct-2507-GGUF', remote: 'Qwen3-4B-Instruct-2507-Q4_K_M.gguf',
    sha: '3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597' },
  inkling: { port: 8082, alias: 'inkling-2-mini-ud-iq3-xxs', file: 'Inkling-2-Mini-UD-IQ3_XXS.gguf',
    repo: 'unsloth/Inkling-2-Mini-GGUF', remote: 'Mainline_Support/Inkling-2-Mini-UD-IQ3_XXS.gguf_file',
    sha: 'fd9ccedae17c1bb89744612fbb46730b5275f2a342133d0419776bd1ae311657' },
  ministral: { port: 8083, alias: 'ministral-3-3b-instruct', file: 'Ministral-3-3B-Instruct-2512-Q5_K_M.gguf',
    repo: 'mistralai/Ministral-3-3B-Instruct-2512-GGUF',
    sha: 'e23dd88b0e0951d3f5784d6d4092210cda2b006b251f33b226b283a6c9d1f6bb' }
};

export function profile(name) {
  if (!Object.hasOwn(profiles, name)) throw Error('Choose qwen, inkling or ministral.');
  const p = profiles[name];
  const cached = join(data, 'models', p.file);
  const existing = join(localAiDir, p.file);
  return {...p, name, cached, weights: existsSync(cached) || !existsSync(existing) ? cached : existing,
    endpoint: 'http://127.0.0.1:'+p.port};
}

export async function readJson(path) {
  try { return JSON.parse(await readFile(path, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}

export async function writeJson(path, value) {
  const tmp = path+'.'+randomUUID()+'.tmp';
  await writeFile(tmp, JSON.stringify(value, null, 2)+'\n');
  await rename(tmp, path);
}

function child(command, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const proc = spawn(command, args, {windowsHide:true, stdio:'inherit', ...opts});
    proc.once('error', reject);
    proc.once('exit', code => code === 0 ? resolve() : reject(Error(command+' exited with '+code)));
  });
}

async function digest(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

export async function install(name) {
  const p = profile(name);
  if (existsSync(p.weights)) {
    if (await digest(p.weights) !== p.sha) throw Error('Checksum mismatch: '+p.weights);
    return {profile:name, weights:p.weights, downloadedBytes:0};
  }
  await mkdir(join(data,'models'), {recursive:true});
  const partial = p.cached+'.part';
  const existingBytes=existsSync(partial)?(await stat(partial)).size:0;
  const curl = process.platform === 'win32' ? 'curl.exe' : 'curl';
  await child(curl, ['--fail','--location','--retry','2','--connect-timeout','12','--continue-at','-','--output',partial,
    'https://huggingface.co/'+p.repo+'/resolve/main/'+(p.remote ?? p.file)]);
  if (await digest(partial) !== p.sha) {
    await rm(partial);
    throw Error('Checksum mismatch for '+name);
  }
  await rename(partial,p.cached);
  return {profile:name, weights:p.cached, downloadedBytes:(await stat(p.cached)).size-existingBytes};
}

function runtime(p) {
  if (process.env.KHABAR_LLAMA_SERVER) return [process.env.KHABAR_LLAMA_SERVER];
  const bundled = join(localAiDir,'llama-b12441-vulkan','llama-server.exe');
  if (p.name === 'qwen' && existsSync(bundled)) return [bundled];
  return ['llama','serve'];
}

async function get(url) {
  try {
    const res = await fetch(url,{signal:AbortSignal.timeout(1500)});
    if (res.ok) return await res.json();
  } catch { /* A starting or stopped server has no health response. */ }
}

const stateDir = join(data,'services');
const serviceFile = key => join(stateDir,key+'.json');

export async function startService(key, command, args, ready, env = {}) {
  await mkdir(stateDir,{recursive:true});
  if (await ready()) return {reused:true, ...(await readJson(serviceFile(key)))};
  const previous = await readJson(serviceFile(key));
  if (previous && alive(previous.pid) && !existsSync(previous.done)) {
    return await awaitReady(previous,ready);
  }
  const stem = join(stateDir,key+'-'+randomUUID());
  const state = {stop:stem+'.stop', done:stem+'.done', log:stem+'.log'};
  const log = openSync(state.log,'a');
  try {
    const supervisor = spawn(process.execPath,[fileURLToPath(new URL('./service-host.mjs',import.meta.url)),
      state.stop,state.done,command,...args],{detached:true,windowsHide:true,stdio:['ignore',log,log],
      env:{...process.env,...env}});
    await new Promise((resolve,reject) => { supervisor.once('spawn',resolve); supervisor.once('error',reject); });
    state.pid = supervisor.pid;
    supervisor.unref();
    await writeJson(serviceFile(key),state);
  } finally { closeSync(log); }
  try { return await awaitReady(state,ready); }
  catch (error) { await writeFile(state.stop,'stop'); throw error; }
}

async function awaitReady(state, ready) {
  for (let i=0;i<90;i++) {
    if (existsSync(state.done) || !alive(state.pid)) break;
    if (await ready()) return state;
    await sleep(1000);
  }
  throw Error('Service did not become ready. See '+state.log);
}

function alive(pid) {
  try { process.kill(pid,0); return true; } catch { return false; }
}

export async function stopService(key) {
  const state = await readJson(serviceFile(key));
  if (!state || existsSync(state.done) || !alive(state.pid)) return false;
  await writeFile(state.stop,'stop');
  for (let i=0;i<40;i++) {
    if (existsSync(state.done) || !alive(state.pid)) return true;
    await sleep(250);
  }
  throw Error('Service is still shutting down. See '+state.log);
}

export async function serveModel(name) {
  const p = profile(name);
  const advertised = () => get(p.endpoint+'/v1/models');
  const current = await advertised();
  if (current && !current.data?.some(entry => entry.id === p.alias)) throw Error('Different model occupies '+p.endpoint);
  if (!current) {
    if (!existsSync(p.weights)) throw Error('Install '+name+' with models install '+name);
    for (const other of Object.keys(profiles).filter(key => key !== name)) {
      await stopService('model-'+other);
      if (await get(profile(other).endpoint+'/v1/models')) throw Error('Stop the externally managed '+other+' server before switching models.');
    }
  }
  const [command,...prefix] = runtime(p);
  const args = [...prefix,'-m',p.weights,'--alias',p.alias,'--host','127.0.0.1','--port',String(p.port),
    '-c','4096','-np','1','-ngl',process.env.KHABAR_GPU_LAYERS ?? '99',
    ...(name==='inkling'?['--jinja','--no-reasoning-preserve','--reasoning-budget','384','--temp','1','--top-p','1','--top-k','0','--min-p','0']:[])];
  const service = await startService('model-'+name,command,args,
    async () => (await advertised())?.data?.some(entry => entry.id === p.alias));
  return {...p, service};
}
