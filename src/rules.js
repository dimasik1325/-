export const WEAPONS = [
  { name: 'AK-47', label: 'ШТУРМОВАЯ ВИНТОВКА', damage: 34, rate: .105, magazine: 30, reserve: 120, reload: 2.2, spread: .009, recoil: .018, color: 0x805031 },
  { name: 'M4A1', label: 'ШТУРМОВАЯ ВИНТОВКА', damage: 28, rate: .085, magazine: 30, reserve: 120, reload: 2.0, spread: .006, recoil: .012, color: 0x353f43 },
  { name: 'МАКАРОВ ПМ', label: 'ТАКТИЧЕСКИЙ ПИСТОЛЕТ', damage: 43, rate: .24, magazine: 12, reserve: 60, reload: 1.65, spread: .005, recoil: .025, color: 0x272e33 }
];
export const OBSTACLES = [
  { x:-20,z:-13,w:10,d:22,h:8,type:'building' },
  { x:20,z:-16,w:10,d:16,h:9,type:'building' },
  { x:-7,z:-1,w:8,d:10,h:6,type:'building' },
  { x:17,z:8,w:10,d:13,h:7,type:'building' },
  { x:-20,z:21,w:10,d:10,h:7,type:'building' },
  { x:4,z:-18,w:7,d:6,h:5,type:'building' },
  { x:-14,z:10,w:7,d:3,h:2.8,type:'container' },
  { x:3,z:8,w:5,d:3,h:2.8,type:'container' },
  { x:18,z:21,w:6,d:3,h:2.8,type:'container' },
  { x:0,z:-7,w:2.3,d:2.3,h:1.7,type:'crate' },
  { x:10,z:-4,w:2.3,d:2.3,h:1.7,type:'crate' },
  { x:-13,z:-23,w:2.5,d:2,h:1.4,type:'crate' },
  { x:-4,z:19,w:2.5,d:2.5,h:1.7,type:'crate' }
];
export function blocked(x,z,r=.38, obstacles=OBSTACLES) {
  if (Math.abs(x)>24.5-r || Math.abs(z)>29.5-r) return true;
  return obstacles.some(o=>Math.abs(x-o.x)<o.w/2+r && Math.abs(z-o.z)<o.d/2+r);
}
export function moveSlide(position, dx, dz, radius=.38) {
  const steps=Math.max(1,Math.ceil(Math.hypot(dx,dz)/.2));
  for(let i=0;i<steps;i++){
    if(!blocked(position.x+dx/steps,position.z,radius)) position.x+=dx/steps;
    if(!blocked(position.x,position.z+dz/steps,radius)) position.z+=dz/steps;
  }
  return position;
}
const GRID=2, NX=25, NZ=30;
export function findPath(start, goal) {
  const cell=p=>({x:Math.max(0,Math.min(NX-1,Math.round((p.x+24)/GRID))),z:Math.max(0,Math.min(NZ-1,Math.round((p.z+29)/GRID)))});
  const a=cell(start), b=cell(goal), id=p=>p.z*NX+p.x, aid=id(a), bid=id(b);
  const open=[aid], came=new Map(), g=new Map([[aid,0]]), f=new Map([[aid,0]]), done=new Set();
  let best=aid, bestDistance=Infinity;
  while(open.length){
    open.sort((u,v)=>f.get(u)-f.get(v));const cur=open.shift();
    const cx=cur%NX,cz=Math.floor(cur/NX), dist=Math.abs(cx-b.x)+Math.abs(cz-b.z);
    if(dist<bestDistance){bestDistance=dist;best=cur;}
    if(cur===bid)break;
    done.add(cur);
    for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]){
      const x=cx+dx,z=cz+dz,n=z*NX+x;
      if(x<0||z<0||x>=NX||z>=NZ||done.has(n)||blocked(x*GRID-24,z*GRID-29,.55))continue;
      const cost=g.get(cur)+1;
      if(cost<(g.get(n)??Infinity)){came.set(n,cur);g.set(n,cost);f.set(n,cost+Math.abs(x-b.x)+Math.abs(z-b.z));if(!open.includes(n))open.push(n);}
    }
  }
  const path=[];let cur=best;
  while(cur!==aid && came.has(cur)){path.unshift({x:(cur%NX)*GRID-24,z:Math.floor(cur/NX)*GRID-29});cur=came.get(cur);}
  return path;
}
export function applyDamage(health,armor,damage){const absorbed=Math.min(armor,damage*.45);return{health:Math.max(0,Math.round(health-(damage-absorbed))),armor:Math.max(0,Math.round(armor-absorbed))};}
export function formatTime(seconds){const n=Math.max(0,Math.ceil(seconds));return `${Math.floor(n/60)}:${String(n%60).padStart(2,'0')}`;}
