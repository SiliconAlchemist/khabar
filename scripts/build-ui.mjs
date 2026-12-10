import { build } from 'esbuild-wasm';
import { cp, mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { reviewedImage } from '../shared/image-credits.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const web = join(root, 'web');
const publicDir = join(web, 'public');
const dist = join(web, 'dist');
const staging = await mkdtemp(join(web, '.build-'));

try {
  await cp(publicDir, staging, {
    recursive: true,
    filter(file) {
      const url = '/' + relative(publicDir, file).split(sep).join('/');
      if (!url.startsWith('/media/') || !/\.(?:avif|gif|jpe?g|png|svg|webp)$/i.test(url)) return true;
      return Boolean(reviewedImage(url));
    }
  });
  await mkdir(join(staging, 'styles'), { recursive: true });
  await cp(join(web, 'src/styles/reader.css'), join(staging, 'styles/reader.css'));

  await build({
    absWorkingDir: root,
    entryPoints: ['web/src/app/app.jsx'],
    outfile: join(staging, 'ui/reader.js'),
    bundle: true, format: 'esm', minify: true, target: 'es2022',
    define: { 'process.env.NODE_ENV': '"production"' }
  });
  await build({
    stdin: {
      contents: '@import "@astryxdesign/core/reset.css"; @import "@astryxdesign/core/astryx.css";',
      loader: 'css', resolveDir: root
    },
    outfile: join(staging, 'ui/reader.css'),
    bundle: true, minify: true
  });

  await rm(dist, { recursive: true, force: true });
  await rename(staging, dist);
} finally {
  await rm(staging, { recursive: true, force: true });
}
