// Builds a single Windows executable that serves the embedded game locally.
// Build with Node 22; the Windows runtime must match the host Node version.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const cp = require('node:child_process');
const root = path.resolve(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'desert-strike-'));
const version = process.versions.node;
if (!version.startsWith('22.')) throw Error('Build this executable with Node.js 22.');
function run(command, args, options = {}) { cp.execFileSync(command, args, { cwd: root, stdio: 'inherit', ...options }); }
function list(dir) { return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? list(path.join(dir,e.name)) : [path.join(dir,e.name)]); }
run('npm', ['run', 'build']);
const files = list(path.join(root, 'dist'));
const assets = Object.fromEntries(files.map(file => [path.relative(path.join(root,'dist'),file).replaceAll('\\','/'), file]));
const main = `
'use strict';
const http = require('node:http');
const { getAsset } = require('node:sea');
const { execFile } = require('node:child_process');
const names = ${JSON.stringify(Object.keys(assets))};
const types = {html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8',png:'image/png',jpg:'image/jpeg',svg:'image/svg+xml',woff:'font/woff',woff2:'font/woff2'};
const server = http.createServer((req, res) => {
  let key;
  try { key = decodeURIComponent(new URL(req.url, 'http://localhost').pathname).replace(/^\\/+/, '') || 'index.html'; } catch { res.writeHead(400); return res.end(); }
  if (!names.includes(key)) { res.writeHead(404); return res.end('Not found'); }
  res.writeHead(200, { 'Content-Type': types[key.split('.').pop()] || 'application/octet-stream', 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff' });
  res.end(Buffer.from(getAsset(key)));
});
server.listen(0, '127.0.0.1', () => {
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  console.log('Desert Strike is running at ' + url);
  console.log('Keep this window open while playing. Close it to exit.');
  execFile('cmd.exe', ['/c', 'start', '', url], error => { if(error) console.log('Open the address above in your browser.'); });
});
`;
fs.writeFileSync(path.join(tmp,'main.cjs'), main);
fs.writeFileSync(path.join(tmp,'sea.json'), JSON.stringify({ main: path.join(tmp,'main.cjs'), output: path.join(tmp,'sea.blob'), disableExperimentalSEAWarning: true, useSnapshot: false, useCodeCache: false, assets }));
run(process.execPath, ['--experimental-sea-config', path.join(tmp,'sea.json')]);
const archive = cp.execFileSync('npm', ['pack', `node-win-x64@${version}`, '--pack-destination', tmp, '--silent'], { cwd: root, encoding:'utf8' }).trim().split('\n').pop();
run('tar', ['-xzf', path.join(tmp,archive), '-C', tmp]);
const output = path.join(root, 'artifacts', 'Desert-Strike.exe');
fs.mkdirSync(path.dirname(output), {recursive:true});
fs.copyFileSync(path.join(tmp,'package','bin','node.exe'), output);
run(process.execPath, [require.resolve('postject/dist/cli.js'), output, 'NODE_SEA_BLOB', path.join(tmp,'sea.blob'), '--sentinel-fuse', 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2']);
console.log('Created ' + output);
fs.rmSync(tmp,{recursive:true,force:true});
