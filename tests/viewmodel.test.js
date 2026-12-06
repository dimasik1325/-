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
  assert.equal(VIEWMODEL.rig_mode,'player_skeleton');assert.equal(VIEWMODEL.hand_parent,'rightItem');
  assert.deepEqual(VIEWMODEL.hand_pivot,[-6,15,1]);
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
    const bones=Object.fromEntries(geometry.bones.map(b=>[b.name,b]));
    assert.ok(geometry.bones.every(b=>!('binding' in b)),'mixed binding/skeleton coordinate systems');
    assert.equal(bones.rightItem.parent,'rightArm');assert.equal(bones.rightArm.parent,'body');
    assert.deepEqual(bones.rightItem.pivot,[-6,15,1]);
    assert.equal(bones.view_alignment.parent,'rightItem');assert.deepEqual(bones.view_alignment.pivot,[-6,15,1]);
    assert.equal(bones.weapon_body.parent,'view_alignment');assert.deepEqual(bones.weapon_body.pivot,[-6,15,1]);
    assert.ok(geometry.bones.filter(b=>b.name!=='weapon_body').every(b=>!b.cubes));

  }
});
test('normal and reload attachables use native geometry and are visible in first person',()=>{
  const animations=read('packs/GunsAndHunts_RP/animations/weapons.animation.json').animations;
  const hold=animations['animation.gh.hold'].bones.weapon_body;
  assert.deepEqual(hold,VIEWMODEL.hold);
  assert.deepEqual(Object.keys(animations['animation.gh.hold'].bones).sort(),['view_alignment','weapon_body']);
  const alignment=animations['animation.gh.hold'].bones.view_alignment;
  assert.deepEqual(alignment,VIEWMODEL.first_person_transform);
  for(const values of Object.values(alignment))for(const v of values){
    assert.match(v,/^c\.is_first_person \? -?[0-9.]+ : 0$/);
  }
  assert.deepEqual(hold.scale,[.75,.75,.75]);assert.deepEqual(hold.position,[0,0,0]);assert.deepEqual(hold.rotation,[0,0,0]);
  for(const g of CATALOG.weapons){
    for(const suffix of ['', '_reloading']){
      const a=read(`packs/GunsAndHunts_RP/attachables/${g.id}${suffix}.json`)['minecraft:attachable'].description;
      assert.ok(a.scripts.animate.includes('hold'));
      assert.equal(a.textures.default,`textures/entity/${g.id}`);
      assert.equal(a.geometry.default,`geometry.gh.${g.id}`);
      assert.equal(a.scripts.animate.includes('reload_controller'),suffix==='_reloading');
    }
    const reload=animations[`animation.gh.${g.id}.reload`];
    assert.ok(reload.bones.weapon_body);assert.equal(reload.bones.body,undefined);assert.equal(reload.bones.magazine,undefined);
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
