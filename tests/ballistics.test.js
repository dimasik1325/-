import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { muzzlePosition, bulletPath, traceBullet, resolveShot, damageBullet } from '../packs/GunsAndHunts_BP/scripts/combat.js';
import { MUZZLES } from '../packs/GunsAndHunts_BP/scripts/muzzles.js';
import { CATALOG } from '../packs/GunsAndHunts_BP/scripts/catalog.js';
const read=path=>JSON.parse(fs.readFileSync(new URL('../'+path,import.meta.url),'utf8'));

test('all 50 barrel estimates are finite, weapon-specific and generated into the pack',()=>{
  assert.deepEqual(MUZZLES,read('data/muzzles.json'));
  assert.equal(Object.keys(MUZZLES).length,50);
  for(const g of CATALOG.weapons){
    const v=MUZZLES[g.id];assert.equal(v.length,3);
    assert.ok(v.every(Number.isFinite));
    assert.ok(v[0]>.1 && v[0]<1); // right of camera
    assert.ok(v[1]<0 && v[1]>-1); // below eye, not face centre
    assert.ok(v[2]>.3 && v[2]<2); // ahead
  }
  assert.notDeepEqual(MUZZLES.glock17,MUZZLES.m249);
});
test('muzzle camera basis follows yaw, pitch and crouched eye without singularities',()=>{
  const head={x:10,y:2,z:-3},o=[.4,-.3,1];
  assert.deepEqual(muzzlePosition(head,{x:0,y:0,z:1},o),{x:9.6,y:1.7,z:-2});
  assert.deepEqual(muzzlePosition(head,{x:1,y:0,z:0},o),{x:11,y:1.7,z:-2.6});
  const crouch=muzzlePosition({...head,y:1.7},{x:0,y:0,z:1},o);
  assert.ok(Math.abs(crouch.y-1.4)<1e-8);
  for(const view of [{x:0,y:1,z:0},{x:0,y:-1,z:0}]){
    assert.ok(Object.values(muzzlePosition(head,view,o)).every(Number.isFinite));
  }
});
test('barrel ray converges on aim point and nearby cover blocks its offset path',()=>{
  const head={x:0,y:1.6,z:0},view={x:0,y:0,z:1};
  const muzzle=muzzlePosition(head,view,MUZZLES.mp5),target={x:0,y:1.6,z:8};
  const path=bulletPath(muzzle,target);
  for(const k of ['x','y','z'])assert.ok(Math.abs(muzzle[k]+path.direction[k]*path.length-target[k])<1e-8);
  assert.ok(path.direction.x>0,'offset barrel aims back toward crosshair');
  // A lip below eye level is invisible to eye aim but obstructs the barrel.
  const player={id:'shooter',dimension:{
    getEntitiesFromRay(){return [];},
    getBlockFromRay(start,direction,options){
      const d=(1.3-start.z)/direction.z;
      const y=start.y+direction.y*d;
      if(d<0 || d>options.maxDistance || y>=1.5)return undefined;
      return {block:{location:{x:-1,y:1,z:1}},faceLocation:{x:start.x+direction.x*d+1,y:y-1,z:.3}};
    },
  }};
  assert.equal(traceBullet(player,head,view,8).length,8);
  const blocked=traceBullet(player,muzzle,path.direction,path.length);
  assert.ok(blocked.length<path.length);
  assert.ok(Math.abs(blocked.point.z-1.3)<1e-8);
});
test('bullet streak uses bounded emitter velocity/lifetime rather than stationary square dots',()=>{
  const particle=read('packs/GunsAndHunts_RP/particles/tracer.json').particle_effect;
  const c=particle.components;
  assert.equal(c['minecraft:emitter_rate_instant'].num_particles,1);
  assert.equal(c['minecraft:particle_initial_speed'],'variable.gh_speed');
  assert.equal(c['minecraft:particle_lifetime_expression'].max_lifetime,'variable.gh_life');
  assert.deepEqual(c['minecraft:emitter_shape_point'].direction,['variable.gh_direction.x','variable.gh_direction.y','variable.gh_direction.z']);
  assert.ok(c['minecraft:particle_motion_dynamic']);
  assert.equal(particle.description.basic_render_parameters.texture,'textures/particle/gh_tracer');
  assert.equal(fs.existsSync(new URL('../packs/GunsAndHunts_RP/textures/particle/gh_square.png',import.meta.url)),false);
});


test('offset barrel cannot erase native eye hit by requiring another entity intersection',()=>{
  const cow={id:'cow',typeId:'minecraft:cow',isValid:true,getComponent:()=>({currentValue:20})};
  let queries=0;
  const player={id:'p',dimension:{getBlockFromRay(){return undefined;},
    getEntitiesFromRay(start){
      queries++;
      // Only the native eye ray intersects this finite silhouette. A shifted
      // second ray would miss at the surface (the 1.4.5 regression).
      return Math.abs(start.x)<1e-9 ? [{entity:cow,distance:5}] : [];
    },
  }};
  const origin={x:0,y:1.3,z:0},view={x:0,y:0,z:1},muzzle={x:-.45,y:1.1,z:1};
  const oldAim=traceBullet(player,origin,view,20),oldPath=bulletPath(muzzle,oldAim.point);
  assert.equal(traceBullet(player,muzzle,oldPath.direction,oldPath.length+.01).entity,undefined);
  queries=0;
  const hit=resolveShot(player,origin,view,20,muzzle);
  assert.equal(hit.entity,cow);assert.equal(queries,1,'no second entity query at AABB boundary');
  assert.equal(hit.length,5);
});
test('preserving eye target still rejects a low block on barrel-to-target path',()=>{
  const cow={id:'cow',getComponent:()=>({})};
  const player={id:'p',dimension:{
    getEntitiesFromRay(){return [{entity:cow,distance:5}];},
    getBlockFromRay(start,dir,opts){
      if(start.y>=1.5)return undefined;
      const d=(2-start.z)/dir.z;
      if(d<0 || d>opts.maxDistance)return undefined;
      const x=start.x+dir.x*d,y=start.y+dir.y*d;
      return {block:{location:{x:-1,y:1,z:2}},faceLocation:{x:x+1,y:y-1,z:0}};
    },
  }};
  const hit=resolveShot(player,{x:0,y:1.6,z:0},{x:0,y:0,z:1},20,{x:-.4,y:1.2,z:1});
  assert.equal(hit.entity,undefined);assert.equal(hit.blocked,true);assert.ok(Math.abs(hit.point.z-2)<1e-8);
});
test('individual fractional damage reaches applyDamage unchanged, not rounded to shared integers',()=>{
  const amounts=[];const target={id:'cow',typeId:'minecraft:cow',isValid:true,
    applyDamage(amount){amounts.push(amount);return true;}};
  assert.equal(new Set(CATALOG.weapons.map(g=>g.damage)).size,50);
  for(const gun of CATALOG.weapons){assert.equal(damageBullet({isValid:true},target,gun.damage,true),true);}
  assert.deepEqual(amounts,CATALOG.weapons.map(g=>g.damage));
});
