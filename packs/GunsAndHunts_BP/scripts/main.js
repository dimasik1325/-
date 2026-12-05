import {
  world, system, ItemStack, EntityDamageCause, HudElement, HudVisibility,
} from "@minecraft/server";
import { ActionFormData, MessageFormData, FormCancelationReason } from "@minecraft/server-ui";
import { CATALOG } from "./catalog.js";
import {
  NS, RELOAD_SUFFIX, baseId, roundsOf, countItems, removeItems,
  roundsToLoad, spreadDirection, distance, purchasePlan, commitPurchase,
} from "./core.js";

const guns = new Map(CATALOG.weapons.map(g => [NS + g.id, g]));
const ammo = new Map(CATALOG.ammo.map(a => [a.id, a]));
const players = new Map();
const forms = new Set();
let serialCounter = 0;
let lastLog = -200;

function report(error) {
  if (system.currentTick - lastLog > 100) {
    lastLog = system.currentTick;
    console.warn(`[Guns and Hunts] ${error?.stack ?? error}`);
  }
}
function cosmetic(fn) { try { fn(); } catch { /* Sound/particles must never break game logic. */ } }
function inventory(player) { return player.getComponent("minecraft:inventory")?.container; }
function state(player) {
  let s = players.get(player.id);
  if (!s) {
    s = { trigger: false, nextShot: 0, reload: undefined, hud: false, lastDry: -100, hitsUntil: 0, holdingSerial: "", holdingSlot: -1 };
    players.set(player.id, s);
  }
  return s;
}
function gunOf(item) { return item ? guns.get(baseId(item.typeId)) : undefined; }
function isReloadItem(item) { return item?.typeId.endsWith(RELOAD_SUFFIX); }
function serial(item) { return item?.getDynamicProperty("gh:serial"); }
function setLore(item, gun) {
  const a = ammo.get(gun.ammo);
  item.setLore([
    `§7${a.name} §8| §e${roundsOf(item, gun)}/${gun.magazine}`,
    `§7Урон: §f${gun.damage}${gun.pellets > 1 ? ` × ${gun.pellets}` : ""} §8| §7${gun.range} м`,
    `§7${gun.automatic ? "Авто" : "Одиночный"} §8| §7Присесть + использовать: зарядить`,
  ]);
}
function initialize(item, gun) {
  let changed = false;
  if (typeof serial(item) !== "string") {
    item.setDynamicProperty("gh:serial", `${system.currentTick}-${++serialCounter}-${Math.random().toString(36).slice(2)}`);
    changed = true;
  }
  if (typeof item.getDynamicProperty("gh:rounds") !== "number") {
    item.setDynamicProperty("gh:rounds", 0); changed = true;
  }
  if (changed) setLore(item, gun);
  return changed;
}
function convert(item, id, gun) {
  const next = new ItemStack(id, 1);
  for (const key of item.getDynamicPropertyIds()) next.setDynamicProperty(key, item.getDynamicProperty(key));
  if (item.nameTag) next.nameTag = item.nameTag;
  next.keepOnDeath = item.keepOnDeath;
  next.lockMode = item.lockMode;
  setLore(next, gun);
  return next;
}
function equipped(player) {
  const inv = inventory(player);
  return inv && { inv, slot: player.selectedSlotIndex, item: inv.getItem(player.selectedSlotIndex) };
}
function play(player, sound, volume = 1) {
  cosmetic(() => player.dimension.playSound(`gh.${sound}`, player.location, { volume, pitch: .97 + Math.random() * .06 }));
}
function tell(player, message) { player.sendMessage(`§6[Guns and Hunts] §r${message}`); }

function cancelReload(player, s) {
  if (!s.reload) return;
  const r = s.reload; s.reload = undefined; s.trigger = false;
  const inv = inventory(player);
  if (!inv) return;
  for (let i = 0; i < inv.size; i++) {
    const item = inv.getItem(i);
    if (isReloadItem(item) && serial(item) === r.serial) inv.setItem(i, convert(item, NS + r.gun.id, r.gun));
  }
  // If dropped, the internal reload item is restored on pickup, with no free ammo.
}
function startReload(player, s, eq, gun) {
  if (s.reload || isReloadItem(eq.item)) return;
  initialize(eq.item, gun);
  eq.inv.setItem(eq.slot, eq.item); // Persist an empty creative/give weapon, too.
  const loaded = roundsOf(eq.item, gun);
  if (loaded >= gun.magazine) { play(player, "dry", .2); return; }
  if (!countItems(eq.inv, NS + gun.ammo)) {
    s.trigger = false;
    if (system.currentTick - s.lastDry > 30) {
      s.lastDry = system.currentTick;
      tell(player, `§cНет патронов: §e${ammo.get(gun.ammo).name}§r. Купи их на столе патронов.`);
      play(player, "dry", .45);
    }
    return;
  }
  s.trigger = false;
  s.reload = { serial: serial(eq.item), gun, slot: eq.slot, start: system.currentTick, end: system.currentTick + gun.reloadTicks, phase: 0 };
  // The temporary non-usable item synchronizes the magazine animation to every client.
  // It has the same serial and ammo, and is not available in the creative inventory.
  eq.inv.setItem(eq.slot, convert(eq.item, NS + gun.id + RELOAD_SUFFIX, gun));
  play(player, "mag_out", .65);
  cosmetic(() => player.playAnimation(`animation.gh.${gun.id}.arms_reload`, { blendOutTime: .1, controller: "gh_reload" }));
}
function updateReload(player, s, eq) {
  const r = s.reload;
  if (!r) return;
  if (!eq || eq.slot !== r.slot || !isReloadItem(eq.item) || serial(eq.item) !== r.serial) {
    cancelReload(player, s); return;
  }
  const progress = (system.currentTick - r.start) / r.gun.reloadTicks;
  if (r.phase === 0 && progress >= .72) { r.phase = 1; play(player, "mag_in", .6); }
  if (system.currentTick < r.end) return;
  const current = roundsOf(eq.item, r.gun);
  const amount = roundsToLoad(current, r.gun.magazine, countItems(eq.inv, NS + r.gun.ammo));
  // Inventory is re-read at completion. Moved ammo cannot be duplicated or loaded for free.
  if (amount && removeItems(eq.inv, NS + r.gun.ammo, amount)) eq.item.setDynamicProperty("gh:rounds", current + amount);
  eq.inv.setItem(eq.slot, convert(eq.item, NS + r.gun.id, r.gun));
  s.reload = undefined; s.nextShot = system.currentTick + 3; s.trigger = false;
  play(player, "bolt", .65);
}
function recoverInterruptedReloads(player, s) {
  const inv = inventory(player);
  if (!inv) return;
  for (let i = 0; i < inv.size; i++) {
    const item = inv.getItem(i);
    if (!isReloadItem(item)) continue;
    if (s.reload && i === s.reload.slot && serial(item) === s.reload.serial) continue;
    const gun = gunOf(item);
    if (gun) inv.setItem(i, convert(item, NS + gun.id, gun));
  }
}

function addScaled(origin, direction, scale) {
  return { x: origin.x + direction.x * scale, y: origin.y + direction.y * scale, z: origin.z + direction.z * scale };
}
function trace(player, origin, direction, range) {
  const dimension = player.dimension;
  const block = dimension.getBlockFromRay(origin, direction, { maxDistance: range, includeLiquidBlocks: false, includePassableBlocks: false });
  const limit = block ? distance(origin, {
    x: block.block.location.x + block.faceLocation.x,
    y: block.block.location.y + block.faceLocation.y,
    z: block.block.location.z + block.faceLocation.z,
  }) : range;
  const targets = dimension.getEntitiesFromRay(origin, direction, { maxDistance: limit, ignoreBlockCollision: true })
    .filter(hit => hit.entity.id !== player.id && hit.distance < limit - .001 && hit.entity.getComponent("minecraft:health"))
    .sort((a, b) => a.distance - b.distance);
  const hit = targets[0];
  return { entity: hit?.entity, point: addScaled(origin, direction, hit?.distance ?? limit), length: hit?.distance ?? limit };
}
function shoot(player, s, eq, gun) {
  if (s.reload || isReloadItem(eq.item) || system.currentTick < s.nextShot) return;
  if (initialize(eq.item, gun)) eq.inv.setItem(eq.slot, eq.item);
  const loaded = roundsOf(eq.item, gun);
  if (!loaded) { s.trigger = false; startReload(player, s, eq, gun); return; }
  s.nextShot = system.currentTick + gun.interval;
  // Persist ammunition before damage/effects. Dropping or changing slots cannot refund a shot.
  eq.item.setDynamicProperty("gh:rounds", loaded - 1); setLore(eq.item, gun); eq.inv.setItem(eq.slot, eq.item);
  const origin = player.getHeadLocation(), view = player.getViewDirection();
  const hits = new Map();
  for (let pellet = 0; pellet < gun.pellets; pellet++) {
    const dir = spreadDirection(view, gun.spread);
    const result = trace(player, origin, dir, gun.range);
    if (result.entity && (result.entity.typeId !== "minecraft:player" || world.gameRules.pvp)) {
      const entry = hits.get(result.entity.id) ?? { entity: result.entity, damage: 0 };
      const headshot = gun.pellets === 1 && distance(result.point, result.entity.getHeadLocation()) < .32;
      const falloff = 1 - .35 * Math.max(0, result.length / gun.range - .4) / .6;
      entry.damage += gun.damage * falloff * (headshot ? 1.4 : 1);
      hits.set(result.entity.id, entry);
    }
    if (pellet === 0) {
      cosmetic(() => {
        const dim = player.dimension;
        dim.spawnParticle("gh:muzzle", addScaled(origin, view, .9));
        // Six short-lived particles maximum per shot, not an entity per bullet.
        for (let d = 3; d < Math.min(result.length, 39); d += 6) dim.spawnParticle("gh:tracer", addScaled(origin, dir, d));
      });
    }
  }
  for (const { entity, damage } of hits.values()) {
    try {
      if (entity.applyDamage(damage, { cause: EntityDamageCause.projectile, damagingEntity: player })) {
        s.hitsUntil = system.currentTick + 5;
        cosmetic(() => player.playSound("gh.hit", { volume: .3 }));
      }
    } catch (error) { report(error); }
  }
  play(player, gun.category, gun.id === "vss" ? .35 : .8);
  s.holdingSerial = serial(eq.item); s.holdingSlot = eq.slot;
}
function startUse(player) {
  try {
    if (!player.isValid || forms.has(player.id)) return;
    const eq = equipped(player), gun = gunOf(eq?.item);
    if (!gun || isReloadItem(eq.item)) return;
    const s = state(player);
    if (s.reload) return;
    if (initialize(eq.item, gun)) eq.inv.setItem(eq.slot, eq.item);
    s.holdingSerial = serial(eq.item); s.holdingSlot = eq.slot;
    if (player.isSneaking) { startReload(player, s, eq, gun); return; }
    s.trigger = true;
    shoot(player, s, eq, gun);
  } catch (error) { report(error); }
}
world.afterEvents.itemStartUse.subscribe(event => startUse(event.source));
world.afterEvents.itemStopUse.subscribe(event => { const s = players.get(event.source.id); if (s) s.trigger = false; });

function clearHud(player, s) {
  if (!s.hud) return;
  player.onScreenDisplay.setActionBar("");
  player.onScreenDisplay.setHudVisibility(HudVisibility.Reset, [HudElement.Crosshair]);
  s.hud = false;
}
function hud(player, s, eq, gun) {
  if (!gun) { clearHud(player, s); return; }
  if (!s.hud) {
    player.onScreenDisplay.setHudVisibility(HudVisibility.Hide, [HudElement.Crosshair]);
    s.hud = true;
  }
  const marker = gun.category === "shotgun" ? "S" : gun.category === "sniper" ? "N" : "R";
  const reserve = countItems(eq.inv, NS + gun.ammo);
  let text;
  if (s.reload) {
    const ratio = Math.min(1, (system.currentTick - s.reload.start) / gun.reloadTicks);
    const n = Math.floor(ratio * 12);
    text = `§eПерезарядка §6${"▰".repeat(n)}§8${"▱".repeat(12 - n)} §f${Math.max(0, (s.reload.end - system.currentTick) / 20).toFixed(1)} с`;
  } else {
    const n = roundsOf(eq.item, gun);
    text = `§f${gun.name}  ${n ? "§e" : "§c"}${n}§7/§f${gun.magazine}  §8│ §7${ammo.get(gun.ammo).name}: §f${reserve}${s.hitsUntil > system.currentTick ? "  §c×" : ""}`;
  }
  player.onScreenDisplay.setActionBar(`§0GH_${marker}§r${text}`);
}
system.runInterval(() => {
  for (const player of world.getAllPlayers()) {
    try {
      const s = state(player);
      let eq = equipped(player);
      updateReload(player, s, eq);
      if (system.currentTick % 20 === 0) recoverInterruptedReloads(player, s);
      eq = equipped(player);
      const gun = gunOf(eq?.item);
      if (!gun || (s.holdingSerial && (serial(eq.item) !== s.holdingSerial || eq.slot !== s.holdingSlot))) s.trigger = false;
      if (gun && !isReloadItem(eq.item) && initialize(eq.item, gun)) eq.inv.setItem(eq.slot, eq.item);
      if (gun && s.trigger && gun.automatic) shoot(player, s, eq, gun);
      if (system.currentTick % 3 === 0) hud(player, s, equipped(player), gun);
    } catch (error) { report(error); }
  }
}, 1);

function shopValid(player, shop) {
  if (!player.isValid || player.dimension.id !== shop.dimensionId || distance(player.location, shop.location) > 7) return false;
  return player.dimension.getBlock(shop.location)?.typeId === shop.typeId;
}
async function showForm(player, form) {
  for (let tries = 0; tries < 4 && player.isValid; tries++) {
    const response = await form.show(player);
    if (response.cancelationReason !== FormCancelationReason.UserBusy) return response;
    await system.waitTicks(8);
  }
  return undefined;
}
function balance(player) { return countItems(inventory(player), "minecraft:iron_ingot"); }
function buy(player, shop, id, count, cost, gun) {
  if (!shopValid(player, shop)) { tell(player, "§cПодойди к своему столу: покупка отменена."); return false; }
  const inv = inventory(player); if (!inv) return false;
  const item = new ItemStack(NS + id, count);
  if (gun) { initialize(item, gun); setLore(item, gun); }
  // Recheck balance and capacity only now, never trust a form's stale balance.
  const plan = purchasePlan(inv, item, cost);
  if (plan.error) {
    tell(player, plan.error === "iron" ? `§cНужно ${cost} железных слитков. Сейчас: ${balance(player)}.` : "§cНедостаточно места в инвентаре.");
    return false;
  }
  commitPurchase(inv, plan); play(player, "buy", .5);
  tell(player, `§aКуплено: §f${gun?.name ?? ammo.get(id).name} × ${count} §7за ${cost} железа.${gun ? " Оружие пустое — купи патроны и перезаряди." : ""}`);
  return true;
}
async function confirmGun(player, shop, gun) {
  const a = ammo.get(gun.ammo);
  const form = new MessageFormData().title(gun.name).body(
    `§6Guns and Hunts\n\n§fУрон: ${gun.damage}${gun.pellets > 1 ? ` × ${gun.pellets} дробин` : " HP"}\nМагазин: ${gun.magazine}\nПатроны: ${a.name}\nПерезарядка: ${gun.reloadTicks / 20} с\nДальность: ${gun.range} блоков\nРежим: ${gun.automatic ? "автоматический" : "одиночный"}\n\n§eЦена: ${gun.price} железных слитков\n§7Баланс: ${balance(player)}\n§7Продаётся без патронов.`
  ).button1("Назад").button2(`Купить — ${gun.price} железа`);
  const res = await showForm(player, form);
  if (!res?.canceled && res?.selection === 1) buy(player, shop, gun.id, 1, gun.price, gun);
}
async function weaponShop(player, shop) {
  while (shopValid(player, shop)) {
    const form = new ActionFormData().title("Guns and Hunts · Оружие").body(`§7Валюта: железные слитки в инвентаре\n§eБаланс: ${balance(player)} §8| §f50 видов оружия`);
    for (const c of CATALOG.categories) form.button(c.name + ` §8(${CATALOG.weapons.filter(g => g.category === c.id).length})`);
    form.button("Закрыть");
    const res = await showForm(player, form);
    if (!res || res.canceled || res.selection >= CATALOG.categories.length || !shopValid(player, shop)) return;
    const category = CATALOG.categories[res.selection];
    while (shopValid(player, shop)) {
      const list = CATALOG.weapons.filter(g => g.category === category.id);
      const page = new ActionFormData().title(category.name).body(`§eЖелезо: ${balance(player)} §7| Нажми на оружие для характеристик`);
      for (const gun of list) page.button(`${gun.name}\n§8${gun.price} железа · ${gun.magazine} патронов`, `textures/items/${gun.id}`);
      page.button("← Категории");
      const pick = await showForm(player, page);
      if (!pick || pick.canceled) return;
      if (pick.selection >= list.length) break;
      if (!shopValid(player, shop)) return;
      await confirmGun(player, shop, list[pick.selection]);
    }
  }
}
async function ammoShop(player, shop) {
  while (shopValid(player, shop)) {
    const form = new ActionFormData().title("Guns and Hunts · Патроны").body(`§eЖелезо: ${balance(player)}\n§7Одна пачка = число патронов под названием.`);
    for (const a of CATALOG.ammo) form.button(`${a.name}\n§8${a.bundle} шт. за ${a.price} железа`, `textures/items/${a.id}`);
    form.button("Закрыть");
    const res = await showForm(player, form);
    if (!res || res.canceled || res.selection >= CATALOG.ammo.length || !shopValid(player, shop)) return;
    const a = CATALOG.ammo[res.selection];
    const quantity = new ActionFormData().title(a.name).body(`§7Выбери количество. Баланс: §e${balance(player)}`);
    // Keep each purchase within one ItemStack (maximum 64); no overflow or item drops.
    const bundles = [1, 2, 4, 8].filter(n => n * a.bundle <= 64);
    for (const n of bundles) quantity.button(`${n * a.bundle} патронов — ${n * a.price} железа`);
    quantity.button("← Назад");
    const pick = await showForm(player, quantity);
    if (!pick || pick.canceled) return;
    if (pick.selection < bundles.length) {
      const n = bundles[pick.selection]; buy(player, shop, a.id, a.bundle * n, a.price * n, undefined);
    }
  }
}
async function openShop(player, shop) {
  if (forms.has(player.id)) return;
  forms.add(player.id);
  const s = state(player); s.trigger = false;
  try {
    if (!shopValid(player, shop)) return;
    cancelReload(player, s);
    if (shop.typeId === NS + "weapon_table") await weaponShop(player, shop);
    else await ammoShop(player, shop);
  } catch (error) { report(error); }
  finally { forms.delete(player.id); }
}
world.beforeEvents.playerInteractWithBlock.subscribe(event => {
  const typeId = event.block.typeId;
  if (typeId !== NS + "weapon_table" && typeId !== NS + "ammo_table") return;
  // Sneak + a block in hand still lets the player build next to the workbench.
  if (event.player.isSneaking && !gunOf(event.itemStack)) return;
  event.cancel = true;
  if (!event.isFirstEvent) return;
  const shop = { typeId, location: { ...event.block.location }, dimensionId: event.block.dimension.id };
  system.run(() => { void openShop(event.player, shop); });
});

async function openGuide(player) {
  if (forms.has(player.id)) return;
  forms.add(player.id);
  try {
    state(player).trigger = false;
    const form = new ActionFormData().title("Guns and Hunts · Руководство").body(
      "§6Охота начинается здесь.\n\n§f1. Создай стол оружия и стол патронов на верстаке.\n2. Используй стол, выбери товар. Валюта — железные слитки в инвентаре.\n3. Купи нужный калибр, возьми оружие, присядь и нажми использование.\n4. Дождись конца перезарядки и стреляй.\n\n§eПК: ПКМ — огонь. Shift + ПКМ — перезарядка.\n§eТелефон: кнопка использования — огонь; присесть + кнопка — перезарядка.\n§eГеймпад: LT/L2 — огонь; присесть + LT/L2 — перезарядка.\n\n§7Автоматическое оружие стреляет при удержании. Одиночное — по нажатию. Пустое оружие начинает перезарядку при использовании. Отпускать кнопку во время перезарядки можно. Смена слота отменяет её.\n\n§7Патроны списываются при завершении перезарядки, магазин сохраняется у предмета. Оружие покупается пустым. Урон указан в HP: 2 HP = 1 сердце.\n\n§7Прицел отображается только с оружием в руке. Оптический рисунок не приближает камеру. Оружие не разрушает блоки. PvP следует правилу мира.\n\n§8Рецепты доступны в книге верстака. Нужны оба пакета и разрешённые сценарии мира."
    ).button("Понятно");
    await showForm(player, form);
  } catch (error) { report(error); }
  finally { forms.delete(player.id); }
}
system.beforeEvents.startup.subscribe(event => {
  event.itemComponentRegistry.registerCustomComponent("gh:guide", {
    onUse(event) { if (event.source.typeId === "minecraft:player") system.run(() => { void openGuide(event.source); }); },
  });
});
world.afterEvents.playerSpawn.subscribe(event => {
  if (!event.initialSpawn) return;
  const player = event.player;
  system.runTimeout(() => {
    try {
      if (!player.isValid) return;
      // Reset a crosshair hidden by an interrupted script session, without affecting other HUD parts.
      player.onScreenDisplay.setHudVisibility(HudVisibility.Reset, [HudElement.Crosshair]);
      state(player).hud = false; // Re-hide next frame if the player already equipped a gun.
      if (!player.getDynamicProperty("gh:welcomed")) {
        tell(player, "§aАддон загружен: 50 видов оружия. §fРуководство: бумага + кусочек железа на верстаке. Столы ищи в книге рецептов.");
        player.setDynamicProperty("gh:welcomed", true);
      }
    } catch (error) { report(error); }
  }, 30);
});
world.afterEvents.entityDie.subscribe(event => {
  if (event.deadEntity.typeId !== "minecraft:player") return;
  const player = event.deadEntity;
  const s = players.get(player.id);
  if (s) {
    s.trigger = false; s.reload = undefined;
    cosmetic(() => clearHud(player, s));
  }
});
world.afterEvents.playerLeave.subscribe(event => {
  players.delete(event.playerId); forms.delete(event.playerId);
});
