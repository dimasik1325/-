import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
const root=new URL('../public/models/',import.meta.url);
const manifest=JSON.parse(fs.readFileSync(new URL('manifest.json',root),'utf8'));
for(const item of manifest) {
  test(`vendored ${item.file}: valid self-contained GLB, attribution and checksum`,()=>{
    const buffer=fs.readFileSync(new URL(item.file,root));
    assert.equal(buffer.subarray(0,4).toString(),'glTF');
    assert.equal(buffer.readUInt32LE(4),2);
    assert.equal(buffer.readUInt32LE(8),buffer.length);
    assert.equal(buffer.length,item.bytes);
    assert.equal(createHash('sha256').update(buffer).digest('hex'),item.sha256);
    const gltf=JSON.parse(buffer.subarray(20,20+buffer.readUInt32LE(12)).toString());
    assert.ok(gltf.asset.extras.license.includes('CC-BY-4.0'));
    assert.equal(gltf.asset.extras.source,item.source);
    assert.ok(item.author.length>0);
    for(const image of gltf.images||[])assert.ok(!image.uri||image.uri.startsWith('data:'));
    for(const buf of gltf.buffers||[])assert.ok(!buf.uri||buf.uri.startsWith('data:'));
    if(item.file==='ak47.glb')assert.ok(gltf.nodes.some(n=>n.name==='AK47_static'));
    if(item.file==='swat.glb')for(const clip of ['Carry','Walk'])assert.ok(gltf.animations.some(a=>a.name===clip));
  });
}
test('all four original works appear in offline attribution',()=>{
  const text=fs.readFileSync(new URL('ATTRIBUTION.md',root),'utf8');
  for(const item of manifest){assert.ok(text.includes(item.file));assert.ok(text.includes(item.source));}
});
