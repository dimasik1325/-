import * as THREE from 'three';
import { OBSTACLES } from './rules.js';
export const mat=(color,roughness=.85,metalness=0)=>new THREE.MeshStandardMaterial({color,roughness,metalness});
export function box(parent,w,h,d,x,y,z,material){const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),material);m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;parent.add(m);return m;}
function cylinder(parent,rt,rb,h,x,y,z,material,segments=10){const m=new THREE.Mesh(new THREE.CylinderGeometry(rt,rb,h,segments),material);m.position.set(x,y,z);m.castShadow=true;parent.add(m);return m;}
function texture(kind){const c=document.createElement('canvas');c.width=c.height=256;const ctx=c.getContext('2d');ctx.fillStyle=kind==='wall'?'#c9b38d':'#b9ad93';ctx.fillRect(0,0,256,256);let seed=42;const random=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};for(let i=0;i<8500;i++){const v=Math.floor(random()*80);ctx.fillStyle=`rgba(${v},${v-5},${v-10},${random()*.13})`;ctx.fillRect(random()*256,random()*256,random()*3+1,random()*3+1);}if(kind==='ground'){ctx.strokeStyle='#857f6b33';ctx.lineWidth=2;for(let y=0;y<256;y+=64){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(256,y);ctx.stroke();for(let x=(y%128?32:0);x<256;x+=64){ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x,y+64);ctx.stroke();}}}const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(kind==='ground'?20:2,kind==='ground'?24:2);t.colorSpace=THREE.SRGBColorSpace;return t;}
function sign(parent,text,x,y,z,width=3,rotation=0,bg='#244b58',fg='#efe4bf'){const c=document.createElement('canvas');c.width=512;c.height=160;const ctx=c.getContext('2d');ctx.fillStyle=bg;ctx.fillRect(0,0,512,160);ctx.strokeStyle='#e8d8ae';ctx.lineWidth=5;ctx.strokeRect(10,10,492,140);ctx.fillStyle=fg;ctx.font='bold 72px Arial';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(text,256,85);const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;const m=new THREE.Mesh(new THREE.PlaneGeometry(width,width*.3125),new THREE.MeshStandardMaterial({map:t,roughness:.8,side:THREE.DoubleSide}));m.position.set(x,y,z);m.rotation.y=rotation;parent.add(m);return m;}
export function buildWorld(scene){
  scene.background=new THREE.Color('#b7cbd4');scene.fog=new THREE.Fog('#c7c8b9',35,110);
  const hemi=new THREE.HemisphereLight(0xdbeeff,0xa48658,2);scene.add(hemi);
  const sun=new THREE.DirectionalLight(0xffe4b3,3.2);sun.position.set(-25,40,18);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);Object.assign(sun.shadow.camera,{left:-42,right:42,top:42,bottom:-42,near:1,far:110});sun.shadow.bias=-.0005;sun.shadow.normalBias=.04;scene.add(sun);
  const world=new THREE.Group();scene.add(world);const collision=[];
  const wall=mat(0xcab893);wall.map=texture('wall');const groundMat=mat(0xb9ac91);groundMat.map=texture('ground');
  box(world,160,.3,160,0,-.16,0,groundMat);
  const dark=mat(0x383e3b),trim=mat(0xc6bfa9),blue=mat(0x3b6576),wood=mat(0x89704c),woodEdge=mat(0x594a36),red=mat(0x9f6e50);
  for(const o of OBSTACLES){
    let material=o.type==='building'?wall:o.type==='container'?blue:wood;
    const m=box(world,o.w,o.h,o.d,o.x,o.h/2,o.z,material);collision.push(m);
    if(o.type==='building'){
      box(world,o.w+.3,.22,o.d+.3,o.x,o.h,o.z,trim);box(world,o.w+.2,.25,o.d+.2,o.x,.2,o.z,trim);
      for(let i=0;i<Math.floor(o.w/2.5);i++){
        const x=o.x-o.w/2+1.3+i*2.6;
        box(world,.85,1.25,.08,x,3.7,o.z+o.d/2+.05,dark);
        box(world,.95,.12,.22,x,3.05,o.z+o.d/2+.08,trim);
        box(world,.04,1.25,.1,x,3.7,o.z+o.d/2+.1,trim);
        if(o.h>7)box(world,.85,1.1,.08,x,6.2,o.z+o.d/2+.05,blue);
      }
      box(world,1.25,2.3,.09,o.x,1.15,o.z+o.d/2+.06,blue);
      box(world,.35,.5,.15,o.x+o.w/2+.05,o.h-.3,o.z,trim);
      const tank=cylinder(world,.7,.7,1.25,o.x+1,o.h+.65,o.z,dark);tank.castShadow=true;
      cylinder(world,.04,.04,2.4,o.x-1,o.h+1.2,o.z+1,dark);
      const dish=new THREE.Mesh(new THREE.SphereGeometry(.65,14,8,0,Math.PI*2,0,Math.PI*.5),trim);dish.position.set(o.x-1,o.h+1.8,o.z+1);dish.rotation.z=.9;world.add(dish);
      if(o.d>10){for(let z=o.z-o.d/2+2;z<o.z+o.d/2;z+=3.8){const side= o.x<0?1:-1;box(world,.09,1.25,.8,o.x+side*(o.w/2+.05),3.8,z,dark);}}
    }else if(o.type==='container'){
      for(let x=o.x-o.w/2+.25;x<o.x+o.w/2;x+=.45){box(world,.045,o.h-.15,.08,x,o.h/2,o.z+o.d/2+.04,trim);box(world,.045,o.h-.15,.08,x,o.h/2,o.z-o.d/2-.04,blue);}
      box(world,o.w+.1,.1,o.d+.1,o.x,o.h,o.z,dark);
      sign(world,'SECTOR / 01',o.x,o.h*.6,o.z+o.d/2+.09,Math.min(2.6,o.w*.6),0,'#345665','#d5d5bc');
    }else{
      for(const y of [.15,o.h-.15])box(world,o.w+.06,.13,o.d+.06,o.x,y,o.z,woodEdge);
      for(const x of [-1,1])box(world,.13,o.h,.08,o.x+x*(o.w/2-.15),o.h/2,o.z+o.d/2+.05,woodEdge);
      const brace=box(world,.12,Math.hypot(o.w*.8,o.h*.8),.09,o.x,o.h/2,o.z+o.d/2+.07,woodEdge);brace.rotation.z=-Math.atan2(o.w,o.h);
    }
  }
  for(const o of [{x:0,z:-30,w:52,d:1,h:3.5},{x:0,z:30,w:52,d:1,h:3.5},{x:-25,z:0,w:1,d:60,h:4},{x:25,z:0,w:1,d:60,h:4}])collision.push(box(world,o.w,o.h,o.d,o.x,o.h/2,o.z,wall));
  // Original decorative skyline, completely outside the playable area.
  for(let i=0;i<16;i++){const x=-60+i*8;const h=5+(i*7%13);box(world,6,h,8,x,h/2,-42-(i%3)*5,i%2?wall:trim);}
  for(let i=0;i<8;i++){box(world,8,5+i%4,8,-36,(5+i%4)/2,-25+i*9,wall);box(world,8,7+i%5,7,36,(7+i%5)/2,-25+i*9,wall);}
  sign(world,'A  →',-10.95,2.2,0,2.6,Math.PI/2,'#b56c3a');
  sign(world,'QUARTIER 01',-7,4.9,4.06,4);
  sign(world,'←  SECTOR B',17,3,14.56,3.4);
  sign(world,'NO ENTRY',4,2.2,-14.94,2.5,0,'#8f4738');
  const paint=new THREE.Mesh(new THREE.RingGeometry(2.7,2.82,48),new THREE.MeshBasicMaterial({color:0xc78848,transparent:true,opacity:.65,side:THREE.DoubleSide}));paint.rotation.x=-Math.PI/2;paint.position.set(8,.015,-10);world.add(paint);
  const site=sign(world,'A',8,.025,-10,2.5,0,'#aa875b','#e2c488');site.rotation.x=-Math.PI/2;
  for(let i=0;i<8;i++){const x=-23+(i*7)%46,z=-27+(i*13)%54;const barrel=cylinder(world,.38,.38,.95,x,.475,z,i%2?red:blue);for(const y of [.2,.75])cylinder(world,.395,.395,.05,x,y,z,dark);}
  // Cables across the street.
  for(const z of [-13,10]){const pts=[];for(let i=0;i<=24;i++)pts.push(new THREE.Vector3(-24+i*2,9-Math.sin(i/24*Math.PI)*2,z));const wire=new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),new THREE.LineBasicMaterial({color:0x393b36}));world.add(wire);}
  return{world,collision,sun};
}
export { makeBot, makeWeapon } from './models.js';
