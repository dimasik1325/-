import test from 'node:test';
import assert from 'node:assert/strict';
import { ItemStack, Container } from './mocks/server.js';
import { CATALOG } from '../packs/GunsAndHunts_BP/scripts/catalog.js';
import { baseId, roundsOf, roundsToLoad, removeItems, countItems, spreadDirection, purchasePlan, commitPurchase } from '../packs/GunsAndHunts_BP/scripts/core.js';

test('exactly 50 unique guns, six categories and eight supported calibres', () => {
  assert.equal(CATALOG.weapons.length, 50);
  assert.equal(new Set(CATALOG.weapons.map(g => g.id)).size, 50);
  assert.equal(CATALOG.ammo.length, 8);
  assert.deepEqual(CATALOG.categories.map(c => CATALOG.weapons.filter(g => g.category === c.id).length), [10,8,12,6,8,6]);
  for (const g of CATALOG.weapons) {
    assert.ok(CATALOG.ammo.find(a => a.id === g.ammo));
    for (const key of ['damage','magazine','reloadTicks','interval','range','spread','price','pellets']) assert.ok(g[key] > 0);
  }
});
test('magazine input is sanitized and never starts loaded', () => {
  const gun = { magazine: 17 }, item = new ItemStack('gh:glock17');
  assert.equal(roundsOf(item,gun),0);
  for (const [input, expected] of [[-8,0],[1000,17],[7.9,7],[NaN,0],['17',0],[Infinity,0]]) {
    item.setDynamicProperty('gh:rounds',input);assert.equal(roundsOf(item,gun),expected);
  }
  assert.equal(baseId('gh:ak47_reloading'),'gh:ak47');
  assert.equal(baseId('gh:ak47'),'gh:ak47');
});
test('partial reload keeps remaining rounds and never overfills', () => {
  assert.equal(roundsToLoad(12,30,50),18);
  assert.equal(roundsToLoad(12,30,5),5);
  assert.equal(roundsToLoad(30,30,50),0);
  assert.equal(roundsToLoad(40,30,50),0);
});
test('ammo removal spans stacks and is atomic when insufficient', () => {
  const c=new Container(3);c.setItem(0,new ItemStack('gh:ammo_9mm',3));c.setItem(2,new ItemStack('gh:ammo_9mm',8));
  assert.equal(removeItems(c,'gh:ammo_9mm',12),false);assert.equal(countItems(c,'gh:ammo_9mm'),11);
  assert.equal(removeItems(c,'gh:ammo_9mm',7),true);assert.equal(c.getItem(0),undefined);assert.equal(c.getItem(2).amount,4);
  assert.equal(removeItems(c,'gh:ammo_9mm',-1),false);
});
test('purchase: insufficient iron leaves all slots unchanged', () => {
  const c=new Container(2);c.setItem(0,new ItemStack('minecraft:iron_ingot',3));
  const plan=purchasePlan(c,new ItemStack('gh:glock17'),18);
  assert.equal(plan.error,'iron');assert.equal(commitPurchase(c,plan),false);assert.equal(c.getItem(0).amount,3);
});
test('purchase: full inventory rejects without charging', () => {
  const c=new Container(2);c.setItem(0,new ItemStack('minecraft:iron_ingot',64));c.setItem(1,new ItemStack('minecraft:stone',64));
  assert.equal(purchasePlan(c,new ItemStack('gh:glock17'),18).error,'space');assert.equal(c.getItem(0).amount,64);
});
test('purchase can use a slot freed by spending the exact amount of iron', () => {
  const c=new Container(1);c.setItem(0,new ItemStack('minecraft:iron_ingot',18));
  const plan=purchasePlan(c,new ItemStack('gh:glock17'),18);
  assert.equal(c.getItem(0).typeId,'minecraft:iron_ingot');
  assert.ok(commitPurchase(c,plan));assert.equal(c.getItem(0).typeId,'gh:glock17');
});
test('purchase fits existing ammo stacks, and splits across an empty slot', () => {
  const c=new Container(3);c.setItem(0,new ItemStack('minecraft:iron_ingot',64));c.setItem(1,new ItemStack('gh:ammo_9mm',60));
  assert.ok(commitPurchase(c,purchasePlan(c,new ItemStack('gh:ammo_9mm',32),4)));
  assert.equal(c.getItem(0).amount,60);assert.equal(c.getItem(1).amount,64);assert.equal(c.getItem(2).amount,28);
});
test('spread vectors remain normalized, finite and inside the cone even looking straight up/down', () => {
  for (const v of [{x:0,y:1,z:0},{x:0,y:-1,z:0},{x:0,y:0,z:1},{x:1,y:1,z:1}]) {
    for (let i=0;i<100;i++) {
      const d=spreadDirection(v,6.5);
      assert.ok(Math.abs(Math.hypot(d.x,d.y,d.z)-1)<1e-10);
      const cos=(v.x*d.x+v.y*d.y+v.z*d.z)/Math.hypot(v.x,v.y,v.z);
      assert.ok(cos>=Math.cos(6.5*Math.PI/180)-1e-10);
    }
  }
});

test('every encyclopedia page has a unique description and actual catalogue stats',async()=>{
  const {weaponPage}=await import('../packs/GunsAndHunts_BP/scripts/guide.js');
  assert.equal(new Set(CATALOG.weapons.map(g=>g.description)).size,50);
  for(const g of CATALOG.weapons){
    assert.ok(g.description.length>40);
    const a=CATALOG.ammo.find(a=>a.id===g.ammo),page=weaponPage(g,a);
    for(const token of [g.name,g.description,a.name,String(g.magazine),String(g.price)])assert.ok(page.includes(token),g.id+' '+token);
  }
});
test('guide delivery fills an empty first slot without disturbing other inventory',async()=>{
  const {placeGuideFirst}=await import('../packs/GunsAndHunts_BP/scripts/core.js');const c=new Container(3);
  c.setItem(1,new ItemStack('minecraft:iron_ingot',20));
  assert.ok(placeGuideFirst(c,()=>new ItemStack('gh:field_guide')));
  assert.equal(c.getItem(0).typeId,'gh:field_guide');assert.equal(c.getItem(1).amount,20);
});
test('guide delivery swaps an existing guide without duplication in a full inventory',async()=>{
  const {placeGuideFirst}=await import('../packs/GunsAndHunts_BP/scripts/core.js');const c=new Container(2);
  c.setItem(0,new ItemStack('minecraft:iron_ingot',64));c.setItem(1,new ItemStack('gh:field_guide'));
  assert.ok(placeGuideFirst(c,()=>{throw Error('Must not create duplicate');}));
  assert.equal(c.getItem(0).typeId,'gh:field_guide');assert.equal(c.getItem(1).amount,64);
});
