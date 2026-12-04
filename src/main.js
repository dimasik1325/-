import './style.css';
import * as THREE from 'three';
import { WEAPONS, OBSTACLES, moveSlide, findPath, applyDamage, formatTime } from './rules.js';
import { buildWorld, makeBot, makeWeapon } from './world.js';
import { AudioEngine } from './audio.js';
import { loadModels, modelsReady } from './models.js';
const $=id=>document.getElementById(id),show=id=>$(id).classList.remove('hidden'),hide=id=>$(id).classList.add('hidden');
const safeLoad=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback;}catch{return fallback;}};
const save=(key,value)=>{try{localStorage.setItem(key,JSON.stringify(value));}catch{}};
const settings=safeLoad('sector-settings',{sensitivity:1,volume:60,shadows:true});
const stats=safeLoad('sector-stats',{kills:0,wins:0});
const audio=new AudioEngine();audio.volume=settings.volume/100;
let difficulty='normal', state='menu', practice=false;
let testDriving=false;
let renderer,scene,camera,gunScene,gunCamera,world,bots=[],weapons=[],effects=[];
let player={x:0,z:24,y:1.68,yaw:0,pitch:0,vy:0,health:100,armor:100};
let rounds={player:0,enemy:0,number:1},roundTime=120,roundEnd=0,gameFinished=false;
let inventory=WEAPONS.map(w=>({ammo:w.magazine,reserve:w.reserve})),weaponIndex=0;
let shootCooldown=0,reloadTime=0,recoil=0,flashTime=0,hitTime=0,damageTime=0,walkTime=0,stepTime=0;
let shooting=false,aiming=false,keys=new Set(),lastTime=0,radarTick=0,toastTimer,rafStarted=false;
const ray=new THREE.Raycaster(),direction=new THREE.Vector3(),origin=new THREE.Vector3();
const names=['VIPER','NOMAD','GHOST','FALCON','ROOK'];
function updateStats(){$('stat-kills').textContent=stats.kills;$('stat-wins').textContent=stats.wins;}
updateStats();
function selectTab(tab){document.querySelectorAll('.nav-button').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab));document.querySelectorAll('.tab').forEach(t=>t.classList.toggle('active',t.id===`${tab}-tab`));}
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>selectTab(b.dataset.tab));
document.querySelectorAll('.back-play').forEach(b=>b.onclick=()=>selectTab('play'));
$('map-info').onclick=()=>selectTab('guide');
document.querySelectorAll('[data-difficulty]').forEach(b=>b.onclick=()=>{difficulty=b.dataset.difficulty;document.querySelectorAll('[data-difficulty]').forEach(e=>e.classList.toggle('selected',e===b));});
$('weapon-cards').innerHTML=WEAPONS.map((w,i)=>`<article class="weapon-card"><span class="card-label">0${i+1} / ${w.label}</span><div class="weapon-drawing"><svg viewBox="0 0 300 100" fill="none" aria-label="${w.name}"><path d="${i===2?'M80 22H205V44H145L138 85H107L111 42H80Z M205 29H255V38H205':'M18 30H72L86 22H166V29H214V34H280V40H212V48H153L147 80H128L123 48H110L103 70H90L92 47H70L22 58Z'}" fill="#77858d"/><path d="M84 28H147V43H84Z" fill="${i===0?'#98643f':'#424e55'}"/><path d="M20 94H280" stroke="#ffffff20"/></svg></div><h3>${w.name}</h3><p>${i===0?'Мощь и характер. Для уверенной руки.':i===1?'Контроль очереди. Хирургическая точность.':'Компактный пистолет Макарова. Надёжный резерв.'}</p><div class="spec"><span>УРОН</span><b>${w.damage}</b></div><div class="spec"><span>МАГАЗИН</span><b>${w.magazine} / ${w.reserve}</b></div><div class="spec"><span>ПЕРЕЗАРЯДКА</span><b>${w.reload} СЕК</b></div></article>`).join('');
function applySettings(){$('sensitivity').value=settings.sensitivity;$('sensitivity-value').value=Number(settings.sensitivity).toFixed(1);$('volume').value=settings.volume;$('volume-value').value=`${settings.volume}%`;$('shadows').checked=settings.shadows;audio.volume=settings.volume/100;if(renderer)renderer.shadowMap.enabled=settings.shadows;}
applySettings();
$('settings-open').onclick=()=>show('settings');
$('settings-close').onclick=()=>{hide('settings');save('sector-settings',settings);};
$('sensitivity').oninput=e=>{settings.sensitivity=Number(e.target.value);applySettings();};
$('volume').oninput=e=>{settings.volume=Number(e.target.value);applySettings();};
$('shadows').onchange=e=>{settings.shadows=e.target.checked;applySettings();};
function toast(text,ms=2200){$('game-toast').textContent=text;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('game-toast').textContent='',ms);}
function init(){
  renderer=new THREE.WebGLRenderer({canvas:$('game'),antialias:true,powerPreference:'high-performance'});
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.75));renderer.setSize(innerWidth,innerHeight);renderer.shadowMap.enabled=settings.shadows;renderer.shadowMap.type=THREE.PCFSoftShadowMap;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.05;renderer.autoClear=false;
  scene=new THREE.Scene();camera=new THREE.PerspectiveCamera(78,innerWidth/innerHeight,.05,160);camera.rotation.order='YXZ';world=buildWorld(scene);
  gunScene=new THREE.Scene();gunCamera=new THREE.PerspectiveCamera(65,innerWidth/innerHeight,.01,10);gunScene.add(new THREE.HemisphereLight(0xe7f2ff,0x716147,2.5));const light=new THREE.DirectionalLight(0xffe4bd,3);light.position.set(-2,5,3);gunScene.add(light);
  weapons=WEAPONS.map((_,i)=>{const w=makeWeapon(i);gunScene.add(w.root);return w;});
  window.addEventListener('resize',()=>{if(!renderer)return;renderer.setSize(innerWidth,innerHeight);camera.aspect=gunCamera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();gunCamera.updateProjectionMatrix();});
}
function resetRound(){
  bots.forEach(b=>{scene.remove(b.root);b.dispose?.();});
  bots=[];for(let i=0;i<5;i++){const bot=makeBot();const spawn=[[-20,-26],[-1,-25],[20,-27],[-20,1],[10,-13]][i];Object.assign(bot,{health:100,index:i,alive:true,path:[],pathTimer:i*.2,fireTimer:1+i*.24,death:0});bot.root.position.set(spawn[0],0,spawn[1]);scene.add(bot.root);bots.push(bot);}
  Object.assign(player,{x:0,z:24,y:1.68,yaw:0,pitch:0,vy:0,health:100,armor:100});
  inventory=WEAPONS.map(w=>({ammo:w.magazine,reserve:w.reserve}));reloadTime=0;recoil=0;roundTime=120;roundEnd=0;gameFinished=false;shooting=false;aiming=false;
  hide('round-banner');hide('reload-indicator');$('kill-feed').innerHTML='';switchWeapon(0);updateHUD();
  toast(practice?'ТИР · Боты не стреляют. Отработай точность.':'ОПЕРАЦИЯ НАЧАЛАСЬ · Ликвидируй 5 противников',3500);
}
let starting=false;
async function startGame(isPractice=false){
  if(starting)return; starting=true;
  practice=isPractice;audio.init();
  try{if(!modelsReady())show('loading');await loadModels();if(!renderer)init();}catch(e){$('error-message').textContent=`Не удалось загрузить игру: ${e.message}. Проверь целостность файлов и поддержку WebGL 2.`;show('error');return;}finally{hide('loading');starting=false;}
  rounds={player:0,enemy:0,number:1};resetRound();state='playing';hide('menu');hide('pause');show('hud');
  requestLock();lastTime=performance.now();if(!rafStarted){rafStarted=true;requestAnimationFrame(frame);}
}
function requestLock(){if(testDriving)return;try{const result=$('game').requestPointerLock();result?.catch(()=>{if(state==='playing'){state='paused';show('pause');toast('Нажми «Продолжить» для захвата мыши.');}});}catch{state='paused';show('pause');}}
$('play').onclick=()=>startGame(false);$('practice').onclick=()=>startGame(true);
$('resume').onclick=()=>{state='playing';hide('pause');audio.init();requestLock();};
$('restart').onclick=()=>startGame(practice);
$('leave').onclick=()=>{state='menu';document.exitPointerLock?.();hide('pause');hide('hud');show('menu');updateStats();};
function pause(){if(state!=='playing')return;state='paused';shooting=false;aiming=false;keys.clear();document.exitPointerLock?.();show('pause');}
document.addEventListener('pointerlockchange',()=>{if(!document.pointerLockElement&&state==='playing')pause();});
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause();});
window.addEventListener('blur',()=>{keys.clear();shooting=false;if(state==='playing')pause();});
document.addEventListener('mousemove',e=>{if(state!=='playing'||document.pointerLockElement!==$('game'))return;player.yaw-=e.movementX*.002*settings.sensitivity;player.pitch=THREE.MathUtils.clamp(player.pitch-e.movementY*.002*settings.sensitivity,-1.4,1.4);});
document.addEventListener('keydown',e=>{
  if(['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code)&&state==='playing')e.preventDefault();
  if(e.code==='Escape'){if(state==='playing')pause();return;}
  if(state!=='playing')return;keys.add(e.code);
  if(e.code==='KeyR')reload();
  if(['Digit1','Digit2','Digit3'].includes(e.code))switchWeapon(Number(e.code.slice(-1))-1);
  if(e.code==='KeyM'&&!e.repeat){audio.muted=!audio.muted;toast(audio.muted?'ЗВУК ВЫКЛЮЧЕН':'ЗВУК ВКЛЮЧЕН');}
  if(e.code==='Space'&&player.y<=1.69&&player.health>0)player.vy=5;
});
document.addEventListener('keyup',e=>keys.delete(e.code));
document.addEventListener('mousedown',e=>{if(state!=='playing'||document.pointerLockElement!==$('game'))return;if(e.button===0)shooting=true;if(e.button===2)aiming=true;});
document.addEventListener('mouseup',e=>{if(e.button===0)shooting=false;if(e.button===2)aiming=false;});
document.addEventListener('contextmenu',e=>{if(state!=='menu')e.preventDefault();});
function switchWeapon(index){weaponIndex=index;reloadTime=0;hide('reload-indicator');shootCooldown=.25;weapons.forEach((w,i)=>w.root.visible=i===index);updateHUD();}
function reload(){if(roundEnd||reloadTime||player.health<=0)return;const inv=inventory[weaponIndex],w=WEAPONS[weaponIndex];if(inv.ammo===w.magazine||inv.reserve<=0)return;reloadTime=w.reload;show('reload-indicator');const bar=$('reload-indicator').querySelector('i');bar.style.animation='none';void bar.offsetWidth;bar.style.animation=`reload ${w.reload}s linear forwards`;audio.reload();}
function updateHUD(){const inv=inventory[weaponIndex];$('health').textContent=player.health;$('armor').textContent=player.armor;$('health-bar').style.width=`${player.health}%`;$('health').style.color=player.health<30?'#ff8d75':'';$('ammo').textContent=inv.ammo;$('reserve').textContent=inv.reserve;$('weapon-name').textContent=WEAPONS[weaponIndex].name;$('alive-count').textContent=bots.filter(b=>b.alive).length;$('player-score').textContent=rounds.player;$('enemy-score').textContent=rounds.enemy;$('round-label').textContent=`${practice?'ТИР':'РАУНД'} ${String(rounds.number).padStart(2,'0')}`;}
function feed(name,head=false){const div=document.createElement('div');div.className='kill-entry';div.innerHTML=`<b>ТЫ</b> &nbsp; ${head?'⌖':'━╾'} &nbsp; <span>${name}</span>`;$('kill-feed').prepend(div);while($('kill-feed').children.length>5)$('kill-feed').lastChild.remove();setTimeout(()=>div.remove(),6000);}
function tracer(from,to,color=0xffdc8c){const geom=new THREE.BufferGeometry().setFromPoints([from.clone(),to.clone()]);const line=new THREE.Line(geom,new THREE.LineBasicMaterial({color,transparent:true,opacity:.6}));scene.add(line);effects.push({mesh:line,life:.07,max:.07});}
function shot(){
  if(shootCooldown>0||reloadTime>0||roundEnd||player.health<=0)return;
  const inv=inventory[weaponIndex],w=WEAPONS[weaponIndex];if(inv.ammo<=0){reload();return;}
  inv.ammo--;shootCooldown=w.rate;audio.shot(weaponIndex);recoil=Math.min(.13,recoil+w.recoil);flashTime=.045;
  const moving=keys.has('KeyW')||keys.has('KeyA')||keys.has('KeyS')||keys.has('KeyD');const spread=w.spread*(aiming?.28:1)*(moving?2.4:1);
  camera.getWorldDirection(direction);direction.x+=(Math.random()-.5)*spread;direction.y+=(Math.random()-.5)*spread;direction.normalize();ray.set(camera.position,direction);ray.far=100;
  const targets=[...world.collision,...bots.filter(b=>b.alive).flatMap(b=>b.hitboxes||[b.root])];const hits=ray.intersectObjects(targets,true);const hit=hits[0];const to=hit?hit.point:camera.position.clone().addScaledVector(direction,80);
  const from=new THREE.Vector3(.3,-.2,-.8).applyQuaternion(camera.quaternion).add(camera.position);tracer(from,to);
  if(hit?.object.userData.botRoot){
    const bot=bots.find(b=>b.root===hit.object.userData.botRoot);const head=!!hit.object.userData.head;bot.health-=w.damage*(head?3:1);hitTime=.13;$('hitmarker').style.color=head?'#f5a34b':'#fff';audio.hit(head);
    if(bot.health<=0){bot.alive=false;bot.death=0;stats.kills++;save('sector-stats',stats);feed(names[bot.index],head);if(bots.every(b=>!b.alive))endRound(true);}
  }else if(hit){const m=new THREE.Mesh(new THREE.SphereGeometry(.045,5,4),new THREE.MeshBasicMaterial({color:0x473f32}));m.position.copy(hit.point).addScaledVector(direction,-.015);scene.add(m);effects.push({mesh:m,life:5,max:5});}
  updateHUD();
}
function endRound(win){
  if(roundEnd)return;roundEnd=4;shooting=false;reloadTime=0;hide('reload-indicator');
  if(win)rounds.player++;else rounds.enemy++;
  gameFinished=rounds.player>=5||rounds.enemy>=5;
  if(gameFinished&&win&&!practice){stats.wins++;save('sector-stats',stats);}
  $('banner-eyebrow').textContent=win?'СЕКТОР ЗАЧИЩЕН':'ОПЕРАЦИЯ ПРЕРВАНА';$('banner-title').textContent=gameFinished?(win?'ОПЕРАЦИЯ ВЫПОЛНЕНА':'ОПЕРАЦИЯ ПРОВАЛЕНА'):(win?'РАУНД ВЫИГРАН':'РАУНД ПРОИГРАН');$('banner-title').style.color=win?'#c7dce2':'#e4a18d';$('banner-subtitle').textContent=gameFinished?`Итоговый счёт ${rounds.player} : ${rounds.enemy} · Возвращение в меню…`:'Следующий раунд через 4 секунды';show('round-banner');if(win)audio.win();updateHUD();
}
function botUpdate(bot,dt){
  if(!bot.alive){bot.death=Math.min(1,bot.death+dt*2);bot.root.rotation.z=-bot.death*Math.PI/2;bot.root.position.y=-.2*bot.death;return;}
  if(roundEnd||player.health<=0)return;
  const pos=bot.root.position;const dx=player.x-pos.x,dz=player.z-pos.z,distance=Math.hypot(dx,dz);
  origin.set(pos.x,1.48,pos.z);direction.set(player.x-pos.x,player.y-0.15-1.48,player.z-pos.z).normalize();ray.set(origin,direction);ray.far=distance;const obstacles=ray.intersectObjects(world.collision,false);const visible=distance<35&&obstacles.length===0;
  let moving=false;
  if(!visible||distance>14){
    bot.pathTimer-=dt;if(bot.pathTimer<=0){bot.path=findPath(pos,{x:player.x,z:player.z});bot.pathTimer=.8+bot.index*.08;}
    const target=bot.path[0];if(target){const tx=target.x-pos.x,tz=target.z-pos.z,len=Math.hypot(tx,tz);if(len<.3)bot.path.shift();else{const speed=difficulty==='hard'?2.9:2.2;moveSlide(pos,tx/len*speed*dt,tz/len*speed*dt,.43);moving=true;bot.root.rotation.y=Math.atan2(-tx,-tz);}}
  }
  if(visible){bot.root.rotation.y=Math.atan2(-dx,-dz);bot.fireTimer-=dt;
    if(bot.fireTimer<=0&&!practice){
      bot.fireTimer=(difficulty==='easy'?.95:difficulty==='hard'?.38:.65)+Math.random()*.3;audio.shot(0,true);
      const from=new THREE.Vector3(pos.x+.1,1.2,pos.z);const target=new THREE.Vector3(player.x+(Math.random()-.5)*1.1,player.y-.2,player.z);tracer(from,target,0xffbe6b);
      const chance=(difficulty==='easy'?.23:difficulty==='hard'?.62:.4)*Math.max(.3,1-distance/60);
      if(Math.random()<chance){const hit=applyDamage(player.health,player.armor,difficulty==='hard'?20:15);Object.assign(player,hit);damageTime=.35;updateHUD();if(player.health<=0)endRound(false);}
    }
  }
  bot.animate?.(dt,moving);
  bot.legs.forEach((leg,i)=>leg.rotation.x=moving?Math.sin(walkTime*9+bot.index+i*Math.PI)*.5:0);
}
function radar(){
  const c=$('radar'),ctx=c.getContext('2d'),s=3;ctx.clearRect(0,0,200,200);ctx.fillStyle='#14212b';ctx.fillRect(0,0,200,200);ctx.strokeStyle='#283a46';ctx.lineWidth=.5;for(let i=10;i<200;i+=20){ctx.beginPath();ctx.moveTo(i,0);ctx.lineTo(i,200);ctx.moveTo(0,i);ctx.lineTo(200,i);ctx.stroke();}
  ctx.strokeStyle='#64727b';ctx.strokeRect(25,10,150,180);ctx.fillStyle='#61717a';for(const o of OBSTACLES){ctx.fillStyle=o.type==='building'?'#64717a':o.type==='container'?'#456777':'#827c66';ctx.fillRect(100+(o.x-o.w/2)*s,100+(o.z-o.d/2)*s,o.w*s,o.d*s);}
  ctx.fillStyle='#d7a168';ctx.font='bold 12px Arial';ctx.fillText('A',121,72);
  for(const b of bots)if(b.alive){ctx.fillStyle='#e6a06d';ctx.beginPath();ctx.arc(100+b.root.position.x*s,100+b.root.position.z*s,3,0,Math.PI*2);ctx.fill();}
  ctx.save();ctx.translate(100+player.x*s,100+player.z*s);ctx.rotate(-player.yaw);ctx.fillStyle='#d3eaf3';ctx.beginPath();ctx.moveTo(0,-6);ctx.lineTo(4,5);ctx.lineTo(0,3);ctx.lineTo(-4,5);ctx.closePath();ctx.fill();ctx.restore();
}
function update(dt){
  shootCooldown=Math.max(0,shootCooldown-dt);flashTime=Math.max(0,flashTime-dt);hitTime=Math.max(0,hitTime-dt);damageTime=Math.max(0,damageTime-dt);recoil=THREE.MathUtils.damp(recoil,0,12,dt);walkTime+=dt;
  if(roundEnd){roundEnd-=dt;if(roundEnd<=0){if(gameFinished){state='menu';document.exitPointerLock?.();hide('hud');show('menu');updateStats();return;}rounds.number++;resetRound();}}
  else{
    roundTime-=dt;if(roundTime<=0)endRound(false);
    if(reloadTime>0){reloadTime-=dt;if(reloadTime<=0){const inv=inventory[weaponIndex],w=WEAPONS[weaponIndex],amount=Math.min(w.magazine-inv.ammo,inv.reserve);inv.ammo+=amount;inv.reserve-=amount;hide('reload-indicator');audio.reload();updateHUD();}}
    if(player.health>0){
      const forward=(keys.has('KeyW')?1:0)-(keys.has('KeyS')?1:0),right=(keys.has('KeyD')?1:0)-(keys.has('KeyA')?1:0),len=Math.hypot(forward,right)||1;
      const speed=keys.has('ShiftLeft')||keys.has('ShiftRight')?2.1:aiming?2.5:4.8;
      moveSlide(player,(-Math.sin(player.yaw)*forward+Math.cos(player.yaw)*right)/len*speed*dt,(-Math.cos(player.yaw)*forward-Math.sin(player.yaw)*right)/len*speed*dt);
      if(forward||right){stepTime-=dt;if(stepTime<=0&&player.y<=1.69){audio.step();stepTime=.4;}}
      player.vy-=13*dt;player.y+=player.vy*dt;if(player.y<1.68){player.y=1.68;player.vy=0;}
    }
  }
  camera.position.set(player.x,player.y,player.z);camera.rotation.set(player.pitch+recoil*.4,player.yaw,player.health<=0?-.2:0,'YXZ');
  const targetFov=aiming?59:78;camera.fov=THREE.MathUtils.damp(camera.fov,targetFov,10,dt);camera.updateProjectionMatrix();
  if(shooting)shot();bots.forEach(b=>botUpdate(b,dt));
  weapons.forEach((w,i)=>{if(i!==weaponIndex)return;const move=keys.has('KeyW')||keys.has('KeyS')||keys.has('KeyA')||keys.has('KeyD');const bob=move?Math.sin(walkTime*10)*.008:Math.sin(walkTime*1.8)*.002;w.root.position.set(aiming?.025:.25,(aiming?-.13:-.23)+bob,-.68+recoil*.7);w.root.rotation.set(recoil*.7,0,reloadTime>0?-.6:0);w.root.position.y-=reloadTime>0?.2:0;w.flash.visible=flashTime>0;w.flash.rotation.y=walkTime*33;});
  for(let i=effects.length-1;i>=0;i--){const e=effects[i];e.life-=dt;if(e.life<=0){scene.remove(e.mesh);e.mesh.geometry.dispose();e.mesh.material.dispose();effects.splice(i,1);}else if(e.mesh.material.transparent)e.mesh.material.opacity=e.life/e.max*.6;}
  $('hitmarker').style.opacity=hitTime>0?'1':'0';$('damage-overlay').style.opacity=String(damageTime*1.5);$('crosshair').style.transform=`translate(-50%,-50%) scale(${(aiming?.7:1)+recoil*8})`;$('timer').textContent=formatTime(roundTime);$('timer').style.color=roundTime<20?'#edaa7c':'';
  radarTick-=dt;if(radarTick<=0){radar();radarTick=.08;}
}
function frame(now){const dt=Math.min(.05,(now-lastTime)/1000);lastTime=now;if(state==='playing')update(dt);if(state!=='menu'&&renderer){renderer.clear();renderer.render(scene,camera);renderer.clearDepth();if(player.health>0)renderer.render(gunScene,gunCamera);}requestAnimationFrame(frame);}
// Explicit opt-in harness for automated WebGL smoke tests; not enabled in normal games.
if(new URLSearchParams(location.search).has('test'))window.sectorTest={start:async()=>{testDriving=true;await startGame(true);state='playing';hide('pause');},tick:(seconds)=>{for(let t=0;t<seconds;t+=.016)update(.016);},snapshot:()=>({state,modelsLoaded:modelsReady(),importedBots:bots.filter(b=>b.imported).length,importedWeapons:weapons.filter(w=>w.imported).length,alive:bots.filter(b=>b.alive).length,bots:bots.length,health:player.health,ammo:inventory[weaponIndex].ammo,position:{x:player.x,z:player.z},round:rounds.number}),shoot:()=>{shootCooldown=0;shot();},reload,aimAtBot:(i=0)=>{const b=bots[i];player.x=b.root.position.x;player.z=b.root.position.z+4;player.yaw=0;player.pitch=0;},win:()=>endRound(true),pause};

// Warm the local model cache while the player reads the main menu.
loadModels().catch(()=>{});

$('credits-open').onclick=()=>show('credits');
$('credits-close').onclick=()=>hide('credits');
// Vite bundles the complete offline license notice as text, including in Electron file:// mode.
import creditNotice from '../public/models/ATTRIBUTION.md?raw';
$('credits-full').textContent=creditNotice;
