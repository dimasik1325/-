import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CATALOG } from '../packs/GunsAndHunts_BP/scripts/catalog.js';
import { VIEWMODEL, spriteState, viewmodelFrame } from '../packs/GunsAndHunts_BP/scripts/viewmodel.js';
const read=path=>JSON.parse(fs.readFileSync(new URL('../'+path,import.meta.url),'utf8'));
const controls=read('packs/GunsAndHunts_RP/ui/hud_screen.json').hud_actionbar_text.controls;

test('50 separate original 2D sprites and two lightweight poses per weapon are exported',()=>{
  assert.equal(Object.keys(VIEWMODEL.weaponTokens).length,50);
  assert.equal(VIEWMODEL.frames,2);
  const sprites=controls.filter(c=>Object.keys(c)[0].startsWith('gh_weapon_'));
  assert.equal(sprites.length,100);
  for (const g of CATALOG.weapons) for(let f=0;f<2;f++){
    assert.ok(fs.existsSync(new URL(`../packs/GunsAndHunts_RP/textures/viewmodels/${g.id}_${f}.png`,import.meta.url)));
  }
});
test('no sprite rectangle can cover the center on wide or tall screens',()=>{
  for(const c of controls.filter(c=>Object.keys(c)[0].startsWith('gh_weapon_'))){
    const s=Object.values(c)[0];assert.equal(s.anchor_from,'bottom_right');assert.equal(s.anchor_to,'bottom_right');
    assert.deepEqual(s.size,['40%','35%']);assert.deepEqual(s.offset,[0,'-8%']);
    for(const [w,h] of [[320,180],[640,360],[1920,1080],[2560,1080],[360,640],[854,480]]){
      const left=w-w*.4;assert.ok(left>w*.5,`${w}×${h}: sprite overlaps horizontal center`);
      // Parent-relative percentage offsets: y in [57%,92%], below the crosshair.
      const top=h-h*.35-h*.08;assert.ok(top>h*.5);
    }
  }
});
test('idle and reload sprites have a single unambiguous visible state for every gun',()=>{
  const candidates=CATALOG.weapons.flatMap(g=>VIEWMODEL.frameTokens.map((frame,f)=>({id:g.id,f,weapon:VIEWMODEL.weaponTokens[g.id],frame})));
  for(const g of CATALOG.weapons) for(let f=0;f<2;f++){
    const text=VIEWMODEL.weaponTokens[g.id]+VIEWMODEL.frameTokens[f];
    const visible=candidates.filter(c=>text.includes(c.weapon)&&text.includes(c.frame));
    assert.equal(visible.length,1,g.id+' pose '+f);
    assert.equal(visible[0].id,g.id);assert.equal(visible[0].f,f);
    // State only contains Minecraft color/reset codes, not visible IDs or gibberish.
    assert.equal(text.replace(/§[0-9a-fr]/g,''),'');
  }
});
test('reload uses one lightweight lowered pose and returns to idle after completion',()=>{
  assert.equal(viewmodelFrame(undefined),0);assert.equal(viewmodelFrame(0),1);assert.equal(viewmodelFrame(.5),1);assert.equal(viewmodelFrame(1),1);
  assert.equal(viewmodelFrame(-10),1);assert.equal(viewmodelFrame(10),1);
  assert.ok(spriteState('ak47').includes(VIEWMODEL.frameTokens[0]));
  assert.ok(spriteState('ak47',.7).includes(VIEWMODEL.frameTokens[1]));
});
test('native model cannot reappear at center for normal or reloading weapon',()=>{
  const hold=read('packs/GunsAndHunts_RP/animations/weapons.animation.json').animations['animation.gh.hold'];
  assert.deepEqual(hold.bones.rightitem.scale,Array(3).fill('c.is_first_person ? 0 : 0.75'));
  assert.deepEqual(hold.bones.rightitem.rotation,[0,90,0],'third-person card long axis stays along forward direction');
  for(const g of CATALOG.weapons){
    for(const suffix of ['', '_reloading']){
      const a=read(`packs/GunsAndHunts_RP/attachables/${g.id}${suffix}.json`)['minecraft:attachable'].description;
      assert.ok(a.scripts.animate.includes('hold'));
      assert.equal(a.textures.default,`textures/items/${g.id}`);
    }
    const item=read(`packs/GunsAndHunts_BP/items/${g.id}.json`)['minecraft:item'];
    assert.equal(item.components['minecraft:use_animation'],'none');
  }
});

test('lite HUD asset budget and forward projection metadata',()=>{
  assert.equal(VIEWMODEL.projection,'forward_2d_approximation');
  const path=new URL('../packs/GunsAndHunts_RP/textures/viewmodels/',import.meta.url);
  const files=fs.readdirSync(path).filter(n=>n.endsWith('.png'));
  assert.equal(files.length,100,'old large reload frames must be removed');
  let decodedBytes=0;
  for(const file of files){
    const png=fs.readFileSync(new URL(file,path));
    assert.equal(png.readUInt32BE(16),256);assert.equal(png.readUInt32BE(20),192);
    decodedBytes+=png.readUInt32BE(16)*png.readUInt32BE(20)*4;
  }
  assert.ok(decodedBytes<=20*1024*1024,'base RGBA budget exceeds 20 MiB');
});
