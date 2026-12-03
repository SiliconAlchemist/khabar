import { spawnSync } from 'node:child_process';
import { readFile, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectSources, listSources } from '../server/catalog.mjs';
import { openDatabase } from '../server/database.mjs';
import { discoverYouTube } from './collectors/youtube.mjs';

const usage = `node workers/collect.mjs <pib|global-voices> [1-10] | youtube <@handle|channel-id> [1-50] | import <manifest.json> | list`;

async function loadManifest(path) {
  const directory = await realpath(dirname(resolve(path)));
  const entries = JSON.parse((await readFile(path, 'utf8')).replace(/^\uFEFF/, ''));
  if (!Array.isArray(entries)) throw new Error('Expected an array of sources');
  for (const entry of entries) {
    if (entry.textFile == null) continue;
    if (entry.text !== undefined || isAbsolute(entry.textFile)) throw new Error('Expected one relative textFile per source');
    const file = await realpath(resolve(directory, entry.textFile));
    const rel = relative(directory, file);
    if (!rel || rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) throw new Error('textFile must be inside the manifest directory');
    entry.text = (await readFile(file, 'utf8')).replace(/^\uFEFF/, '');
  }
  return entries;
}

async function main([command, ...args]) {
  if (command === '--help' || command === '-h') return console.log(usage);
  let items;
  if (['pib', 'global-voices'].includes(command) && args.length <= 1) {
    const limit = Number(args[0] ?? 3);
    if (!Number.isInteger(limit) || limit < 1 || limit > 10) throw new Error(usage);
    const script = fileURLToPath(new URL('./collectors/articles.py', import.meta.url));
    const run = spawnSync(process.env.KHABAR_PYTHON ?? 'python', [script, command, String(limit)], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 48 * 1024 * 1024
    });
    if (run.error) throw run.error;
    if (!run.stdout?.trim()) throw new Error('Article collector produced no result');
    items = JSON.parse(run.stdout);
    if (run.status !== 0) process.exitCode = 1;
  } else if (command === 'youtube' && args.length >= 1 && args.length <= 2) {
    const result = await discoverYouTube({ channel: args[0], limit: Number(args[1] ?? 10), apiKey: process.env.YOUTUBE_API_KEY });
    items = result.candidates.map(video => ({
      kind: 'youtube', url: video.url, title: video.title, publisher: result.channel, image: video.image,
      language: video.language, publishedAt: video.sourcePublishedAt
    }));
  } else if (command === 'import' && args.length === 1) {
    items = await loadManifest(args[0]);
  } else if (command !== 'list' || args.length) {
    throw new Error(usage);
  }
  const db = openDatabase();
  try {
    console.log(JSON.stringify(command === 'list' ? listSources(db) : collectSources(db, items), null, 2));
  } finally {
    db.close();
  }
}

main(process.argv.slice(2)).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
