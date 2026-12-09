import {build} from 'esbuild-wasm';

await build({
  entryPoints:{reader:'web/reader/app.jsx'},
  outdir:'web/ui', bundle:true, format:'esm', minify:true, target:'es2022',
  define:{'process.env.NODE_ENV':'"production"'},
  logLevel:'info'
});
await build({
  stdin:{contents:'@import "@astryxdesign/core/reset.css"; @import "@astryxdesign/core/astryx.css";',loader:'css',resolveDir:process.cwd()},
  outfile:'web/ui/reader.css',bundle:true,minify:true,logLevel:'info'
});
