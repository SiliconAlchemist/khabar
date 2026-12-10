import { extname, relative, resolve, sep } from 'node:path';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { reviewedImage } from '../shared/image-credits.js';

const publicDir = fileURLToPath(new URL('../web/dist', import.meta.url));
const previewDir = fileURLToPath(new URL('../preview/dist', import.meta.url));
const previewFiles = new Set(['chocolate.html', 'chocolate/chocolate.js', 'chocolate/chocolate.css']);
const assetTypes = new Map([
  ['.html', 'text/html; charset=utf-8'], ['.css', 'text/css; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'], ['.svg', 'image/svg+xml'],
  ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'], ['.png', 'image/png'], ['.pdf', 'application/pdf'],
  ['.webp', 'image/webp'], ['.avif', 'image/avif'], ['.ttf', 'font/ttf'], ['.woff2','font/woff2']
]);

export async function servePage(req, res) {
  const path = new URL(req.url, 'http://localhost').pathname;
  const name = path === '/' ? 'index.html' : path.slice(1);
  const type = assetTypes.get(extname(name)) ?? (name === 'fonts/LICENSE_STIX' && 'text/plain');
  if (!type || !/^[\w./-]+$/.test(name)) return false;
  const root = previewFiles.has(name) ? previewDir : publicDir;
  const file = resolve(root, name);
  if (!file.startsWith(root + sep)) return false;
  const asset = '/' + relative(root, file).split(sep).join('/');
  if (/^\/media\//i.test(asset) && type.startsWith('image/') && !reviewedImage(asset)) return false;
  let bytes;
  try { bytes = await readFile(file); }
  catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return false;
    throw error;
  }
  res.writeHead(200, {
    'Content-Type': type, 'Content-Length': bytes.length,
    'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff'
  });
  res.end(req.method === 'HEAD' ? undefined : bytes);
  return true;
}
