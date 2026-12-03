import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { extract } from './extract.mjs';
import { localModels } from '../server/model-config.mjs';

const { model, endpoint } = localModels.inkling;
const filename = 'Inkling-2-Mini-UD-IQ3_XXS.gguf';
const weights = fileURLToPath(new URL('../data/models/' + filename, import.meta.url));
const source = 'https://huggingface.co/unsloth/Inkling-2-Mini-GGUF/resolve/main/Mainline_Support/' + filename + '_file';
const sha256 = 'fd9ccedae17c1bb89744612fbb46730b5275f2a342133d0419776bd1ae311657';

async function start() {
  const version = spawnSync('llama', ['serve', '--version'], { encoding: 'utf8' });
  const build = /(?:\bbuild\s*[: ]\s*|\bversion:\s*(?:b)?)(\d{4,})/i.exec(
    (version.stderr ?? '') + (version.stdout ?? '')
  );
  if (version.status !== 0 || Number(build?.[1] ?? 0) < 12611) {
    throw new Error('Install or update llama.cpp (build 12611 or newer) with winget, then reopen PowerShell.');
  }

  if (!existsSync(weights)) {
    await mkdir(dirname(weights), { recursive: true });
    const partial = weights + '.part';
    const download = spawnSync('curl.exe', ['--fail', '--location', '--retry', '3',
      '--continue-at', '-', '--output', partial, source], { stdio: 'inherit' });
    if (download.status !== 0) throw new Error('Download interrupted. Run this command again to resume.');
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(partial)) hash.update(chunk);
    if (hash.digest('hex') !== sha256) {
      await rm(partial);
      throw new Error('Model checksum mismatch. Check the upstream model revision before retrying.');
    }
    await rename(partial, weights);
  }

  const server = spawnSync('llama', ['serve', '-m', weights, '--alias', model,
    '--host', '127.0.0.1', '--port', '8082', '-c', '4096', '-np', '1', '--jinja',
    '--temp', '1', '--top-p', '1', '--top-k', '0', '--min-p', '0'], { stdio: 'inherit' });
  if (server.error) throw server.error;
  process.exitCode = server.status ?? 1;
}

async function check() {
  const response = await fetch(endpoint + '/models', { signal: AbortSignal.timeout(10000) });
  if (!response.ok || !(await response.json()).data?.some(entry => entry.id === model)) {
    throw new Error('The local server on port 8082 did not advertise ' + model);
  }
  const post = { language: 'en', text: 'The library announced that it opened two reading rooms on Monday.' };
  const started = Date.now();
  const result = await extract(post, endpoint, model);
  if (!result.claims.length) throw new Error('Expected a quoted claim');
  console.log(JSON.stringify({ language: post.language, elapsedMs: Date.now() - started, ...result }, null, 2));
}

try {
  if (process.argv.length === 2) await start();
  else if (process.argv.length === 3 && process.argv[2] === '--check') await check();
  else throw new Error('Usage: node workers/inkling-local.mjs [--check]');
} catch (error) {
  console.error(error.message, error.cause?.message ?? '');
  process.exitCode = 1;
}
