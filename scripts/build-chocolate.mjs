import {copyFile} from 'node:fs/promises';
import {build} from 'esbuild-wasm';

await build({
  entryPoints: ['preview/chocolate.jsx'],
  outfile: 'preview/dist/chocolate/chocolate.js',
  bundle: true,
  minify: true,
  jsx: 'automatic',
  define: {'process.env.NODE_ENV': '"production"'},
  loader: {'.woff2': 'dataurl'},
});
await copyFile('preview/chocolate.html', 'preview/dist/chocolate.html');
