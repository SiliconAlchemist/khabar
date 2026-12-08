import {build} from 'esbuild-wasm';

await build({
  entryPoints: ['preview/chocolate.jsx'],
  outfile: 'web/chocolate/chocolate.js',
  bundle: true,
  minify: true,
  jsx: 'automatic',
  define: {'process.env.NODE_ENV': '"production"'},
  loader: {'.woff2': 'dataurl'},
});
