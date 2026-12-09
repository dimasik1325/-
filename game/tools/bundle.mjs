// Builds app/game.bundle.js: the whole game (three.js + addons + sources) in
// ONE classic script. No ES modules, no import maps, no cross-file requests —
// the most robust delivery path for an embedded WebView.
import * as esbuild from 'esbuild';
import fs from 'fs'; import path from 'path';

const root = path.resolve('app');
const out = path.join(root, 'game.bundle.js');

const result = await esbuild.build({
  entryPoints: [path.join(root, 'js/main.js')],
  bundle: true,
  format: 'iife',
  target: ['chrome100'],
  minify: true,
  legalComments: 'none',
  write: false,
  logLevel: 'warning',
  alias: {
    // the import map in index.html -> explicit aliases for the bundler
    'three': path.join(root, 'vendor/three/three.module.js'),
  },
  plugins: [{
    name: 'three-addons',
    setup(build) {
      build.onResolve({ filter: /^three\/addons\// }, (args) => ({
        path: path.join(root, 'vendor/three/addons', args.path.replace('three/addons/', '')),
      }));
    },
  }],
});
const code = result.outputFiles[0].text;
fs.writeFileSync(out, code);
console.log('game.bundle.js', (code.length / 1024).toFixed(1), 'KB');
