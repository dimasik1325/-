import test from 'node:test';
import assert from 'node:assert/strict';
import { world, system, tick, Player, ItemStack } from './mocks/server.js';
import { responses } from './mocks/server-ui.js';
import { countItems } from '../packs/GunsAndHunts_BP/scripts/core.js';
await import('../packs/GunsAndHunts_BP/scripts/main.js');
let sequence=0;
function setup(gun='glock17',calibre='9mm',amount=32) {
  const p=new Player(`player-${++sequence}`);world.players=[p];world.gameRules.pvp=true;
  p.inv.setItem(0,new ItemStack('gh:'+gun));p.inv.setItem(1,new ItemStack('gh:ammo_'+calibre,amount));
  return p;
}
function start(p) { world.afterEvents.itemStartUse.emit({source:p,itemStack:p.inv.getItem(p.selectedSlotIndex)}); }
function stop(p) { world.afterEvents.itemStopUse.emit({source:p}); }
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
  assert.ok(p.animations.includes('animation.gh.glock17.arms_reload'));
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
  world.gameRules.pvp=true;start(p);assert.ok(damage>0);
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
  const p=setup();world.afterEvents.playerSpawn.emit({player:p,initialSpawn:true});await tick(33);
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
