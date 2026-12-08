import {build} from 'esbuild-wasm';
import {copyFile} from 'node:fs/promises';
await build({
  stdin: {contents: '@import "@astryxdesign/theme-stone/theme.css"; @import "@fontsource-variable/bodoni-moda/standard.css";', loader:'css',resolveDir:process.cwd()},
  outfile:'web/ui/stone.css', bundle:true,minify:true,loader:{'.woff2':'file'},assetNames:'fonts/[name]'
});
await copyFile('node_modules/@fontsource-variable/bodoni-moda/LICENSE','web/ui/fonts/LICENSE-Bodoni');
await build({entryPoints:['web/pages/investigation/atlas.js'],outfile:'web/ui/atlas.js',bundle:true,format:'esm',minify:true});
