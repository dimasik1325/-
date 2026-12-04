const { spawnSync } = require('node:child_process');
const path = require('node:path');
const exe = path.resolve('release/win-unpacked/Sector Strike.exe');
const result = spawnSync(exe, ['--smoke-test'], { timeout: 90000, encoding: 'utf8', env: { ...process.env, ELECTRON_ENABLE_LOGGING: '1' } });
console.log(result.stdout || '');
console.error(result.stderr || '');
if (result.error) throw result.error;
if (result.status !== 0) throw new Error(`Windows startup failed (exit ${result.status}, signal ${result.signal})`);
console.log('Windows file:// startup, 4 GLBs, WebGL scene, 5 SWAT bots, 3 guns and reload: PASS');
