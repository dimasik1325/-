import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CATALOG } from '../packs/GunsAndHunts_BP/scripts/catalog.js';
import { VIEWMODEL } from '../packs/GunsAndHunts_BP/scripts/viewmodel.js';
const read=path=>JSON.parse(fs.readFileSync(new URL('../'+path,import.meta.url),'utf8'));
const controls=read('packs/GunsAndHunts_RP/ui/hud_screen.json').hud_actionbar_text.controls;

test('native 3D replaces every HUD weapon image and old PNG frame',()=>{
  assert.equal(VIEWMODEL.mode,'extruded_png_3d');assert.equal(VIEWMODEL.muzzle_axis,'-Z');
  assert.equal(VIEWMODEL.hud_weapon_controls,0);
  assert.equal(controls.filter(c=>Object.keys(c)[0].startsWith('gh_weapon_')).length,0);
  assert.equal(controls.length,5); // state, status, three reticles
  const frames=new URL('../packs/GunsAndHunts_RP/textures/viewmodels/',import.meta.url);
  assert.equal(fs.existsSync(frames)?fs.readdirSync(frames).filter(n=>n.endsWith('.png')).length:0,0);
});
test('all 50 guns export solid geometry, bounded cube counts and explicit hand anchors',()=>{
  for(const g of CATALOG.weapons){
    const geometry=read(`packs/GunsAndHunts_RP/models/entity/${g.id}.geo.json`)['minecraft:geometry'][0];
    const cubes=geometry.bones.flatMap(b=>b.cubes??[]);
    assert.ok(cubes.length>=1 && cubes.length<=128,g.id);
    for(const cube of cubes){assert.ok(cube.size.every(d=>d>0),g.id+' contains a flat card');assert.equal(Object.keys(cube.uv).length,6);}
    assert.equal(geometry.bones.some(b=>b.name==='magazine'),false);
    assert.equal(geometry.description.texture_width,256);assert.equal(geometry.description.texture_height,128);
    const root=geometry.bones.find(b=>b.name==='hand_anchor');
    assert.equal(root.binding,"q.item_slot_to_bone_name('main_hand')");
    assert.deepEqual(root.pivot,[0,24,0]);
  }
});
test('normal and reload attachables use native geometry and are visible in first person',()=>{
  const animations=read('packs/GunsAndHunts_RP/animations/weapons.animation.json').animations;
  const hold=animations['animation.gh.hold'].bones.hand_anchor;
  assert.deepEqual(hold,VIEWMODEL.hold);
  assert.deepEqual(hold.scale,[.65,.65,.65]);assert.deepEqual(hold.position,[0,0,0]);assert.deepEqual(hold.rotation,[0,0,0]);
  for(const g of CATALOG.weapons){
    for(const suffix of ['', '_reloading']){
      const a=read(`packs/GunsAndHunts_RP/attachables/${g.id}${suffix}.json`)['minecraft:attachable'].description;
      assert.ok(a.scripts.animate.includes('hold'));
      assert.equal(a.textures.default,`textures/entity/${g.id}`);
      assert.equal(a.geometry.default,`geometry.gh.${g.id}`);
      assert.equal(a.scripts.animate.includes('reload_controller'),suffix==='_reloading');
    }
    const reload=animations[`animation.gh.${g.id}.reload`];
    assert.ok(reload.bones.body);assert.equal(reload.bones.magazine,undefined);
    assert.equal(reload.animation_length,g.reloadTicks/20);
    const item=read(`packs/GunsAndHunts_BP/items/${g.id}.json`)['minecraft:item'];
    assert.equal(item.components['minecraft:use_animation'],'none');
  }
});
test('all native weapon atlases stay within the small 256x128 texture budget',()=>{
  for(const g of CATALOG.weapons){
    const png=fs.readFileSync(new URL(`../packs/GunsAndHunts_RP/textures/entity/${g.id}.png`,import.meta.url));
    assert.equal(png.readUInt32BE(16),256);assert.equal(png.readUInt32BE(20),128);
  }
  assert.ok(CATALOG.weapons.length*256*128*4 < 7*1024*1024);
});
