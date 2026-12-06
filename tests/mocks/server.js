// A deliberately small Script API simulator. Not a replacement for a Bedrock runtime test.
class Signal {
  callbacks = [];
  subscribe(callback) { this.callbacks.push(callback); }
  emit(event) { for (const callback of this.callbacks) callback(event); }
}
const signals = () => new Proxy({}, { get(target, key) { return target[key] ??= new Signal(); } });
export const world = {
  beforeEvents: signals(), afterEvents: signals(), gameRules: { pvp: true }, players: [],
  getAllPlayers() { return this.players; },
};
export const system = {
  currentTick: 0, beforeEvents: signals(), tasks: [], intervals: [],
  run(fn) { this.runTimeout(fn, 1); },
  runTimeout(fn, ticks) { this.tasks.push({ at: this.currentTick + ticks, fn }); },
  runInterval(fn, every) { this.intervals.push({ fn, every }); },
  waitTicks(ticks) { return new Promise(resolve => this.runTimeout(resolve, ticks)); },
};
export async function tick(n = 1) {
  for (let i = 0; i < n; i++) {
    system.currentTick++;
    const tasks = system.tasks.filter(t => t.at <= system.currentTick);
    system.tasks = system.tasks.filter(t => t.at > system.currentTick);
    for (const { fn } of tasks) fn();
    for (const { fn, every } of system.intervals) if (system.currentTick % every === 0) fn();
    for (let j = 0; j < 30; j++) await Promise.resolve();
  }
}
export class ItemStack {
  constructor(typeId, amount = 1) {
    this.typeId = typeId; this.amount = amount;
    this.maxAmount = typeId.startsWith('gh:') && !typeId.startsWith('gh:ammo_') ? 1 : 64;
    this.properties = {}; this.lore = []; this.nameTag = undefined; this.keepOnDeath = false; this.lockMode = 'none';
    if (amount < 1 || amount > this.maxAmount) throw Error('Invalid stack size');
  }
  getDynamicProperty(key) { return this.properties[key]; }
  getDynamicPropertyIds() { return Object.keys(this.properties); }
  setDynamicProperty(key, value) { this.properties[key] = value; }
  setLore(lines) { this.lore = [...lines]; }
  clone() { const n = new ItemStack(this.typeId, this.amount); Object.assign(n, structuredClone(this)); return n; }
  isStackableWith(other) { return this.maxAmount > 1 && this.typeId === other.typeId && JSON.stringify(this.properties) === JSON.stringify(other.properties); }
}
export class Container {
  constructor(size = 36) { this.size = size; this.slots = Array(size); }
  getItem(i) { return this.slots[i]?.clone(); }
  setItem(i, item) {
    this.replacements = (this.replacements ?? 0) + 1;
    // Regression model: replacing the active stack may interrupt native use
    // without producing the release that the old script latch expected.
    if (this.owner?.nativeUsing && this.owner.selectedSlotIndex === i) this.owner.nativeUsing = false;
    this.slots[i] = item?.clone();
  }
  getSlot(i) {
    const container=this;
    return new Proxy({}, { get(_target,key) {
      if(key==='getItem')return ()=>container.getItem(i);
      const item=container.slots[i];if(!item)throw Error('Empty live slot');
      const value=item[key];return typeof value==='function' ? value.bind(item) : value;
    }});
  }
}
export class Player {
  constructor(id) {
    this.id = id; this.typeId = 'minecraft:player'; this.isValid = true; this.selectedSlotIndex = 0;
    this.isSneaking = false; this.location = { x: 0, y: 0, z: 0 }; this.inv = new Container();
    this.inv.owner=this;this.nativeUsing=false;
    this.messages = []; this.properties = {}; this.animations = []; this.sounds = []; this.visible = true;
    this.onScreenDisplay = {
      setActionBar: text => { this.actionbar = text; },
      setHudVisibility: visibility => { this.visible = visibility !== HudVisibility.Hide; },
    };
    this.dimension = {
      id: 'minecraft:overworld', targets: [], wall: undefined,
      getBlockFromRay(origin, direction, options) {
        if (!this.wall) return undefined;
        const b=this.wall.block.location,f=this.wall.faceLocation;
        const distance=(b.x+f.x-origin.x)*direction.x+(b.y+f.y-origin.y)*direction.y+(b.z+f.z-origin.z)*direction.z;
        return distance>=0 && distance<=options.maxDistance ? this.wall : undefined;
      },
      getEntitiesFromRay(origin, direction, options) {
        // Targets are planes at world Z=distance. Unlike the old eye-origin
        // projection stub this also handles offset barrel rays and converging aim.
        if(Math.abs(direction.z)<1e-8)return [];
        return this.targets.map(h=>({...h,distance:(h.distance-origin.z)/direction.z}))
          .filter(h=>h.distance>=0 && h.distance<=options.maxDistance+1e-8);
      },
      particles: [],
      spawnParticle(id, location, variables) { this.particles.push({ id, location: {...location}, variables }); }, playSound() {},
      getBlock: location => this.block,
    };
    this.block = { typeId: 'gh:weapon_table', location: { x: 1, y: 0, z: 0 }, dimension: this.dimension };
  }
  getComponent(id) { return id === 'minecraft:inventory' ? { container: this.inv } : undefined; }
  getDynamicProperty(key) { return this.properties[key]; }
  setDynamicProperty(key, value) { this.properties[key] = value; }
  sendMessage(message) { this.messages.push(message); }
  getHeadLocation() { return { x: 0, y: 1.6, z: 0 }; }
  getViewDirection() { return { x: 0, y: 0, z: 1 }; }
  playAnimation(name) { this.animations.push(name); }
  playSound(name) { this.sounds.push(name); }
}
export const EntityDamageCause = { projectile: 'projectile', entityAttack: 'entityAttack' };
export const HudElement = { Crosshair: 4 };
export const HudVisibility = { Hide: 0, Reset: 1 };

export class LivingEntity {
  constructor(id, typeId='minecraft:cow', health=20) {
    this.id=id;this.typeId=typeId;this.isValid=true;this.health=health;this.damageCalls=[];this.mode='survival';
  }
  getComponent(id) { return id==='minecraft:health' ? {currentValue:this.health} : undefined; }
  getHeadLocation() { return {x:0,y:1.6,z:8}; }
  getGameMode() { return this.mode; }
  applyDamage(amount, options) {
    this.damageCalls.push({amount,options});
    // Strict regression stub: do not silently accept a phantom projectile source.
    if (options.cause==='projectile' && !options.damagingProjectile) throw Error('No projectile Entity');
    if (!this.isValid || this.health<=0 || ['creative','spectator'].includes(this.mode)) return false;
    this.health=Math.max(0,this.health-amount);return true;
  }
}

export class MolangVariableMap {
  values = {};
  setFloat(name,value) { this.values[name]=value; }
  setVector3(name,value) { this.values[name]={...value}; }
}
