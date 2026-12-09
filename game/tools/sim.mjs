import chromium from '@sparticuz/chromium';
import puppeteer from 'puppeteer-core';
import http from 'http'; import fs from 'fs'; import path from 'path';
const root=path.resolve('app');
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary'};
const server=http.createServer((req,res)=>{let p=decodeURIComponent(req.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(root,p);if(!fs.existsSync(f)){res.writeHead(404);res.end();return;}res.writeHead(200,{'Content-Type':mime[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(res);});
await new Promise(r=>server.listen(8141,'127.0.0.1',r));
const b=await puppeteer.launch({executablePath:await chromium.executablePath(),args:[...chromium.args,'--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],headless:true,defaultViewport:{width:1280,height:720}});
const pg=await b.newPage();
pg.on('pageerror',e=>console.log('ERR:',e.message));
pg.on('console',m=>{if(m.type()==='error')console.log('CONSOLE-ERR:',m.text().slice(0,200))});
await pg.goto('http://127.0.0.1:8141/',{waitUntil:'load'});
await pg.waitForFunction('window.game && window.game.state === "menu"',{timeout:180000});
const r1 = await pg.evaluate(()=>{
  const g=window.game;
  g.audio.init();
  document.getElementById('menu').classList.add('hidden');
  document.getElementById('hud').classList.remove('hidden');
  g.state='playing';
  g.player.position.set(0,0,10); g.player.yaw=0;
  g._startWave(1);
  return {wave:g.wave,total:g.waveTotal,queue:g.spawnQueue.length};
});
console.log('start', JSON.stringify(r1));
// let 40s of gameplay run with simulated mouse fire and turning
await pg.evaluate(()=>{ window.__auto=true; window.game.input.mouse.left=true; });
for(let i=0;i<12;i++){
  await new Promise(r=>setTimeout(r,2000));
  const st = await pg.evaluate(()=>{
    const g=window.game;
    // auto aim at nearest zombie
    const n = g.zombies.nearestTo(g.player.position);
    if(n){ const d = new (g.player.position.constructor)().subVectors(n.position,g.player.position);
      g.player.yaw = Math.atan2(-d.x,-d.z); /* aim */ g.player.pitch = Math.atan2(1.2 - 1.68, Math.hypot(d.x,d.z)); }
    if(g.player.weapon.ammo<=0) g.player.startReload();
    return {state:g.state, wave:g.wave, alive:g.zombies.aliveCount, kills:g.kills, hp:Math.round(g.player.health), score:Math.round(g.score), pickups:g.pickups.length, ammo:g.player.weapon.ammo};
  });
  console.log(i, JSON.stringify(st));
  if(st.state!=='playing') break;
}
await pg.screenshot({path:'shots/sim_final.png'});
await b.close(); server.close();
