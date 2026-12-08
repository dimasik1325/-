import test from 'node:test';
import assert from 'node:assert/strict';
import { world, system, tick, Player, ItemStack, LivingEntity } from './mocks/server.js';
import { responses, pages } from './mocks/server-ui.js';
import { CATALOG } from '../packs/GunsAndHunts_BP/scripts/catalog.js';
import { countItems } from '../packs/GunsAndHunts_BP/scripts/core.js';
await import('../packs/GunsAndHunts_BP/scripts/main.js');
let sequence=0;
function setup(gun='glock17',calibre='9mm',amount=32) {
  const p=new Player(`player-${++sequence}`);world.players=[p];world.gameRules.pvp=true;
  p.inv.setItem(0,new ItemStack('gh:'+gun));p.inv.setItem(1,new ItemStack('gh:ammo_'+calibre,amount));
  return p;
}
function start(p) { p.nativeUsing=true;world.afterEvents.itemStartUse.emit({source:p,itemStack:p.inv.getItem(p.selectedSlotIndex)}); }
function stop(p) { if(p.nativeUsing){p.nativeUsing=false;world.afterEvents.itemStopUse.emit({source:p});} }
function rounds(p,slot=0) { return p.inv.getItem(slot)?.getDynamicProperty('gh:rounds'); }
function loaded(p,n) { const i=p.inv.getItem(0);i.setDynamicProperty('gh:rounds',n);p.inv.setItem(0,i); }

test('empty gun reloads, consumes matching ammo at completion, and fires one round per press',async()=>{
  const p=setup();start(p);
  assert.equal(p.inv.getItem(0).typeId,'gh:glock17_reloading');assert.equal(countItems(p.inv,'gh:ammo_9mm'),32);
  await tick(33);assert.equal(rounds(p),0);
  await tick(1);assert.equal(p.inv.getItem(0).typeId,'gh:glock17');assert.equal(rounds(p),17);assert.equal(countItems(p.inv,'gh:ammo_9mm'),15);
  await tick(3);start(p);assert.equal(rounds(p),16);
  await tick(15);assert.equal(rounds(p),16);
  stop(p);start(p);assert.equal(rounds(p),15);
  assert.equal(p.animations.length,0,'reload must not rotate the player arm toward the neck');
});
test('manual reload preserves bullets; switching slots cancels without consuming ammo',async()=>{
  const p=setup();loaded(p,10);p.isSneaking=true;start(p);await tick(8);
  p.selectedSlotIndex=2;await tick(1);
  assert.equal(p.inv.getItem(0).typeId,'gh:glock17');assert.equal(rounds(p),10);assert.equal(countItems(p.inv,'gh:ammo_9mm'),32);
  p.selectedSlotIndex=0;start(p);await tick(34);
  assert.equal(rounds(p),17);assert.equal(countItems(p.inv,'gh:ammo_9mm'),25);
});
test('only the correct calibre is consumed and scarce reserve yields a partial magazine',async()=>{
  const p=setup('ak47','9mm',32);start(p);await tick(60);
  assert.equal(p.inv.getItem(0).typeId,'gh:ak47');assert.equal(rounds(p),0);
  p.inv.setItem(2,new ItemStack('gh:ammo_762',4));start(p);await tick(54);
  assert.equal(rounds(p),4);assert.equal(countItems(p.inv,'gh:ammo_762'),0);assert.equal(countItems(p.inv,'gh:ammo_9mm'),32);
});
test('automatic fire honors interval and stops on release',async()=>{
  const p=setup('mp5');loaded(p,30);start(p);await tick(6);
  assert.equal(rounds(p),26);stop(p);await tick(10);assert.equal(rounds(p),26);
});
test('ammo removed from inventory during reload is not magically restored',async()=>{
  const p=setup();start(p);await tick(20);p.inv.setItem(1,undefined);await tick(14);
  assert.equal(rounds(p),0);assert.equal(p.inv.getItem(0).typeId,'gh:glock17');
});
test('reload items surviving a disconnect recover without free ammo',async()=>{
  const p=setup();start(p);const saved=p.inv.getItem(0);world.afterEvents.playerLeave.emit({playerId:p.id});
  const q=setup();q.inv.setItem(0,saved);await tick(20);
  assert.equal(q.inv.getItem(0).typeId,'gh:glock17');assert.equal(rounds(q),0);
  assert.equal(countItems(q.inv,'gh:ammo_9mm'),32);
});
test('gun identity and magazine follow the item between players',async()=>{
  const p=setup();loaded(p,9);await tick(1);const saved=p.inv.getItem(0);
  const q=setup();q.inv.setItem(0,saved);start(q);assert.equal(rounds(q),8);
  assert.equal(q.inv.getItem(0).getDynamicProperty('gh:serial'),saved.getDynamicProperty('gh:serial'));
});
test('raycast does not deal damage through a blocking wall; respects PvP=false',async()=>{
  const p=setup();loaded(p,17);let damage=0;
  const target={id:'target',typeId:'minecraft:player',getComponent:()=>({}),getHeadLocation:()=>({x:0,y:1.6,z:8}),applyDamage:n=>{damage+=n;return true;}};
  p.dimension.targets=[{entity:target,distance:8}];
  p.dimension.wall={block:{location:{x:0,y:1,z:3}},faceLocation:{x:0,y:.6,z:0}};
  start(p);assert.equal(damage,0);await tick(5);stop(p);p.dimension.wall=undefined;
  world.gameRules.pvp=false;start(p);assert.equal(damage,0);await tick(5);stop(p);
  world.gameRules.pvp=true;start(p);await tick(1);assert.ok(damage>0);
});
test('HUD is active only while holding a gun and normal crosshair is restored',async()=>{
  const p=setup();await tick(3);assert.equal(p.visible,false);assert.ok(p.actionbar.includes('GH_R'));
  p.selectedSlotIndex=5;await tick(3);assert.equal(p.visible,true);assert.equal(p.actionbar,'');
});
test('weapon table GUI charges iron and delivers an empty weapon',async()=>{
  const p=setup();p.selectedSlotIndex=4;p.inv.setItem(2,new ItemStack('minecraft:iron_ingot',64));
  responses.push({selection:0,canceled:false},{selection:0,canceled:false},{selection:1,canceled:false},{canceled:true});
  const event={player:p,block:p.block,isFirstEvent:true,cancel:false};world.beforeEvents.playerInteractWithBlock.emit(event);
  assert.equal(event.cancel,true);await tick(2);
  assert.equal(countItems(p.inv,'minecraft:iron_ingot'),46);assert.equal(countItems(p.inv,'gh:glock17'),2);
  assert.equal(rounds(p,3),0);
});
test('ammo table purchases the requested bundle, not a whole magazine',async()=>{
  const p=setup();p.selectedSlotIndex=4;p.block.typeId='gh:ammo_table';p.inv.setItem(2,new ItemStack('minecraft:iron_ingot',16));
  responses.push({selection:0,canceled:false},{selection:1,canceled:false},{canceled:true});
  world.beforeEvents.playerInteractWithBlock.emit({player:p,block:p.block,isFirstEvent:true,cancel:false});await tick(2);
  assert.equal(countItems(p.inv,'minecraft:iron_ingot'),8);assert.equal(countItems(p.inv,'gh:ammo_9mm'),96);
});
test('replacing a gun for reload may stop native use without cancelling the reload',async()=>{
  const p=setup();start(p);stop(p);await tick(34);
  assert.equal(rounds(p),17);assert.equal(countItems(p.inv,'gh:ammo_9mm'),15);
});
test('changing selected slot stops automatic fire even if the same serial moves with it',async()=>{
  const p=setup('mp5');loaded(p,30);start(p);const item=p.inv.getItem(0);
  p.inv.setItem(3,item);p.inv.setItem(0,undefined);p.selectedSlotIndex=3;await tick(10);
  assert.equal(rounds(p,3),29);
});
test('delayed join reset does not leave vanilla crosshair visible over the custom reticle',async()=>{
  const p=setup();world.afterEvents.playerSpawn.emit({player:p,initialSpawn:true});await tick(3);
  assert.equal(p.inv.getItem(0).typeId,'gh:field_guide');
  p.selectedSlotIndex=2;await tick(3);
  assert.equal(p.visible,false);assert.ok(p.actionbar.includes('GH_R'));
});
test('all 50 gun definitions can reload and fire with their configured ammo in the simulator',async()=>{
  const { CATALOG }=await import('../packs/GunsAndHunts_BP/scripts/catalog.js');
  for(const gun of CATALOG.weapons){
    const p=setup(gun.id,gun.ammo.replace('ammo_',''),64);start(p);stop(p);await tick(gun.reloadTicks+3);
    const expected=Math.min(gun.magazine,64);assert.equal(rounds(p),expected,gun.id+' reload');
    start(p);stop(p);assert.equal(rounds(p),expected-1,gun.id+' fire');
    world.afterEvents.playerLeave.emit({playerId:p.id});
  }
});
test('a hitscan shot really reduces a living mobs health with a valid attributed source',async()=>{
  const p=setup();loaded(p,17);const cow=new LivingEntity('cow');
  p.dimension.targets=[{entity:cow,distance:8}];start(p);
  assert.equal(cow.health,20);await tick(1);
  assert.ok(cow.health<20);assert.ok(cow.health>0);
  assert.equal(cow.damageCalls.length,1);
  assert.equal(cow.damageCalls[0].options.cause,'entityAttack');
  assert.equal(cow.damageCalls[0].options.damagingEntity,p);
  assert.ok(p.sounds.includes('gh.hit'));
});
test('a broken optional head position cannot cancel body damage',async()=>{
  const p=setup();loaded(p,17);const cow=new LivingEntity('cow-head');
  cow.getHeadLocation=()=>{throw Error('No head locator');};
  p.dimension.targets=[{entity:cow,distance:8}];start(p);await tick(1);
  assert.equal(cow.health,15);
});
test('a stale ray target is skipped instead of aborting all remaining hits',async()=>{
  const p=setup();loaded(p,17);const cow=new LivingEntity('cow-next');
  const stale={id:'stale',getComponent(){throw Error('Entity removed');}};
  p.dimension.targets=[{entity:stale,distance:3},{entity:cow,distance:8}];start(p);await tick(1);
  assert.ok(cow.health<20);
});
test('shotgun pellets are aggregated into one health-damage call per target',async()=>{
  const p=setup('m870','12g');loaded(p,8);const cow=new LivingEntity('shotgun-cow','minecraft:cow',100);
  p.dimension.targets=[{entity:cow,distance:8}];start(p);await tick(1);
  assert.equal(cow.damageCalls.length,1);assert.equal(cow.health,68);
});
test('sniper rays query in bounded segments and stop at a distant wall',async()=>{
  const p=setup('awp','308');loaded(p,5);const cow=new LivingEntity('far-cow','minecraft:cow',100);
  p.getViewDirection=()=>({x:0,y:0,z:1});p.dimension.targets=[{entity:cow,distance:90}];
  p.dimension.wall={block:{location:{x:0,y:1,z:60}},faceLocation:{x:0,y:.6,z:0}};
  start(p);await tick(1);assert.equal(cow.health,100);
  await tick(30);stop(p);p.dimension.wall=undefined;start(p);await tick(1);assert.ok(cow.health<100);
});
test('creative, spectator and PvP-disabled players remain immune',async()=>{
  const p=setup();loaded(p,17);const q=new LivingEntity('immune','minecraft:player');
  p.dimension.targets=[{entity:q,distance:8}];
  for (const mode of ['creative','spectator']) {
    q.mode=mode;start(p);await tick(6);stop(p);assert.equal(q.health,20);
  }
  q.mode='survival';world.gameRules.pvp=false;start(p);await tick(6);stop(p);assert.equal(q.health,20);
  world.gameRules.pvp=true;start(p);await tick(1);assert.ok(q.health<20);
});
test('interacting with a mob while holding a gun fires instead of opening its interaction',async()=>{
  const p=setup();loaded(p,17);const cow=new LivingEntity('interact-cow');p.dimension.targets=[{entity:cow,distance:4}];
  const event={player:p,itemStack:p.inv.getItem(0),target:cow,cancel:false};
  world.beforeEvents.playerInteractWithEntity.emit(event);assert.equal(event.cancel,true);await tick(2);
  assert.equal(rounds(p),16);assert.ok(cow.health<20);
});
test('spawn puts the encyclopedia into slot one, moving but not deleting the weapon',async()=>{
  const p=setup();loaded(p,9);const before=p.inv.getItem(0);
  world.afterEvents.playerSpawn.emit({player:p,initialSpawn:true});await tick(2);
  assert.equal(p.inv.getItem(0).typeId,'gh:field_guide');assert.equal(p.inv.getItem(0).keepOnDeath,true);
  assert.equal(p.inv.getItem(2).typeId,before.typeId);assert.equal(rounds(p,2),9);
  assert.equal(countItems(p.inv,'gh:field_guide'),1);
  // Re-enter / respawn: no duplicates, the same guide moves back to first slot.
  p.inv.setItem(4,p.inv.getItem(0));p.inv.setItem(0,new ItemStack('minecraft:stone',32));
  world.afterEvents.playerSpawn.emit({player:p,initialSpawn:false});await tick(2);
  assert.equal(p.inv.getItem(0).typeId,'gh:field_guide');assert.equal(p.inv.getItem(4).typeId,'minecraft:stone');
  assert.equal(countItems(p.inv,'gh:field_guide'),1);
});
test('full inventory defers guide delivery instead of destroying or dropping an item',async()=>{
  const p=setup();for(let i=0;i<p.inv.size;i++)p.inv.setItem(i,new ItemStack('minecraft:stone',64));
  world.afterEvents.playerSpawn.emit({player:p,initialSpawn:true});await tick(3);
  assert.equal(countItems(p.inv,'minecraft:stone'),36*64);assert.equal(countItems(p.inv,'gh:field_guide'),0);
  p.inv.setItem(8,undefined);await tick(20);
  assert.equal(p.inv.getItem(0).typeId,'gh:field_guide');assert.equal(p.inv.getItem(8).typeId,'minecraft:stone');
  assert.equal(countItems(p.inv,'minecraft:stone'),35*64);
});
test('encyclopedia navigation exposes an actual weapon page without allowing purchases',async()=>{
  const p=setup();p.inv.setItem(0,new ItemStack('gh:field_guide'));
  const components={};system.beforeEvents.startup.emit({itemComponentRegistry:{registerCustomComponent(id,c){components[id]=c;}}});
  responses.push({selection:0,canceled:false},{selection:0,canceled:false},{selection:0,canceled:false},{canceled:true},{canceled:true},{canceled:true});
  components['gh:guide'].onUse({source:p});await tick(2);
  const page=pages.find(x=>x.title==='Glock 17' && x.body.includes('Темп'));
  assert.ok(page);assert.ok(page.body.includes('9×19'));assert.ok(page.body.includes('17'));assert.ok(page.body.includes('18 железных'));
  assert.equal(countItems(p.inv,'minecraft:iron_ingot'),0);
});
test('guide also opens through the native start-use fallback at full hunger',async()=>{
  const p=setup();p.inv.setItem(0,new ItemStack('gh:field_guide'));const previous=pages.length;
  responses.push({canceled:true});start(p);await tick(1);
  assert.equal(pages.length,previous+1);assert.ok(pages.at(-1).title.includes('Энциклопедия'));
  assert.equal(p.inv.getItem(0).typeId,'gh:field_guide');
});
test('rejected damage does not fake a hitmarker or force health changes',async()=>{
  const p=setup();loaded(p,17);const cow=new LivingEntity('immune-cow');cow.applyDamage=()=>false;
  p.dimension.targets=[{entity:cow,distance:8}];start(p);await tick(1);
  assert.equal(cow.health,20);assert.equal(p.sounds.includes('gh.hit'),false);
});
test('native model reload keeps HUD text without image state tokens',async()=>{
  const p=setup();await tick(3);
  assert.ok(p.actionbar.includes('Glock 17'));
  assert.equal(p.actionbar.includes('§r§0§r§0'),false);
  start(p);await tick(3);assert.ok(p.actionbar.includes('Перезарядка'));
  assert.equal(p.inv.getItem(0).typeId,'gh:glock17_reloading');
  await tick(34);assert.ok(p.actionbar.includes('Glock 17'));
  assert.equal(p.inv.getItem(0).typeId,'gh:glock17');
  p.selectedSlotIndex=5;await tick(3);assert.equal(p.actionbar,'');
});

test('unchanged idle HUD is cached but ammo, reload and unequip still update',async()=>{
  const p=setup();loaded(p,17);
  const original=p.onScreenDisplay.setActionBar.bind(p.onScreenDisplay);let calls=0;
  p.onScreenDisplay.setActionBar=text=>{calls++;original(text);};
  await tick(3);assert.ok(p.actionbar.includes('Glock 17'));const initial=calls;
  await tick(15);assert.equal(calls,initial,'idle actionbar should not rebuild every three ticks');
  await tick(9);assert.ok(calls>initial,'unchanged HUD must refresh before expiry');
  const beforeShot=calls;start(p);await tick(3);stop(p);assert.ok(calls>beforeShot);
  p.isSneaking=true;start(p);await tick(3);assert.ok(p.actionbar.includes('Перезарядка'));
  p.selectedSlotIndex=5;await tick(3);assert.equal(p.actionbar,'');assert.equal(p.visible,true);
});


test('native tap release survives shooting: no held-stack replacement or runaway magazine',async()=>{
  const p=setup('mp5');loaded(p,30);
  const replaced=p.inv.replacements;
  start(p);
  assert.equal(p.nativeUsing,true,'shot must not replace/abort the active native item');
  assert.equal(p.inv.replacements,replaced,'initialize/round debit must use live ContainerSlot');
  assert.equal(rounds(p),29);stop(p);await tick(100);
  assert.equal(rounds(p),29,'a tap must not drain the magazine');
  start(p);stop(p);await tick(100);assert.equal(rounds(p),28);
});
test('release-use and completed-use both stop automatic fire without itemStopUse',async()=>{
  for(const event of ['itemReleaseUse','itemCompleteUse']){
    const p=setup('mp5');loaded(p,30);start(p);
    world.afterEvents[event].emit({source:p,itemStack:p.inv.getItem(0)});
    await tick(50);assert.equal(rounds(p),29,event);
  }
});
test('long held burst persists ammo without replacing the stack, then stops exactly',async()=>{
  const p=setup('mp5');loaded(p,30);const replaced=p.inv.replacements;start(p);await tick(12);
  assert.equal(rounds(p),23);assert.equal(p.nativeUsing,true);assert.equal(p.inv.replacements,replaced);
  stop(p);await tick(50);assert.equal(rounds(p),23);
  assert.ok(p.inv.getItem(0).lore.some(line=>line.includes('23/30')),'lore updated on release');
});
test('dimension change cancels held burst without a native stop event',async()=>{
  const p=setup('mp5');loaded(p,30);start(p);p.dimension.id='minecraft:nether';await tick(50);
  assert.equal(rounds(p),29);
});
test('tracer is one moving streak from the same muzzle as the flash, not head-centred dots',async()=>{
  const p=setup('mp5');loaded(p,30);start(p);stop(p);
  const flash=p.dimension.particles.find(x=>x.id==='gh:muzzle');
  const bullets=p.dimension.particles.filter(x=>x.id==='gh:tracer');
  assert.ok(flash);assert.equal(bullets.length,1);
  assert.deepEqual(bullets[0].location,flash.location);
  assert.ok(Math.abs(flash.location.x)>.1);assert.ok(flash.location.y<p.getHeadLocation().y);
  const vars=bullets[0].variables.values;assert.equal(vars['variable.gh_speed'],100);
  assert.ok(vars['variable.gh_life']>0 && vars['variable.gh_life']<=.35);
  const dir=vars['variable.gh_direction'];assert.ok(Math.abs(Math.hypot(dir.x,dir.y,dir.z)-1)<1e-8);
  assert.ok(dir.z>.9);
});


test('all 50 weapons debit one round and apply their own exact body damage to a cow',async()=>{
  for(const gun of CATALOG.weapons){
    const p=setup(gun.id,gun.ammo.slice(5));loaded(p,gun.magazine);
    const cow=new LivingEntity('damage-'+gun.id,'minecraft:cow',1000);
    cow.getHeadLocation=()=>({x:0,y:3,z:5}); // Body hit, no head bonus.
    p.dimension.targets=[{entity:cow,distance:5}];
    start(p);stop(p);await tick(1);
    assert.equal(rounds(p),gun.magazine-1,gun.id+' ammo');
    assert.equal(cow.damageCalls.length,1,gun.id+' damage calls (pellets aggregate)');
    const expected=gun.damage*gun.pellets;
    assert.ok(Math.abs(cow.damageCalls[0].amount-expected)<1e-8,gun.id+' uses own catalogue HP');
    assert.ok(Math.abs(cow.health-(1000-expected))<1e-8,gun.id+' reduces health');
  }
});

test('failed native ray reports an actionable error instead of silently simulating a hit',async()=>{
  const p=setup();loaded(p,17);
  p.dimension.getEntitiesFromRay=()=>{throw Error('Simulated native ray failure');};
  const warn=console.warn;console.warn=()=>{};
  try{start(p);stop(p);await tick(1);}finally{console.warn=warn;}
  assert.ok(p.messages.some(x=>x.includes('Ошибка проверки попадания')));
  assert.equal(p.sounds.includes('gh.hit'),false);
});
test('native damage rejection is visible and never forces health or fakes hitmarker',async()=>{
  const p=setup();loaded(p,17);const cow=new LivingEntity('rejected-damage');
  cow.applyDamage=()=>false;p.dimension.targets=[{entity:cow,distance:5}];
  start(p);stop(p);await tick(1);
  assert.equal(cow.health,20);assert.equal(p.sounds.includes('gh.hit'),false);
  assert.ok(p.messages.some(x=>x.includes('Minecraft отклонил урон')));
});
