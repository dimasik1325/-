// Engine-independent functions. Keep inventory transactions synchronous.
export const NS = "gh:";
export const RELOAD_SUFFIX = "_reloading";
export function baseId(typeId) {
  return typeId.endsWith(RELOAD_SUFFIX) ? typeId.slice(0, -RELOAD_SUFFIX.length) : typeId;
}
export function roundsOf(item, gun) {
  const value = item.getDynamicProperty("gh:rounds");
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.min(gun.magazine, Math.floor(value))) : 0;
}
export function countItems(container, typeId) {
  let total = 0;
  for (let i = 0; i < container.size; i++) {
    const item = container.getItem(i);
    if (item?.typeId === typeId) total += item.amount;
  }
  return total;
}
export function removeItems(container, typeId, count) {
  if (!Number.isInteger(count) || count < 0 || countItems(container, typeId) < count) return false;
  let left = count;
  for (let i = 0; i < container.size && left > 0; i++) {
    const item = container.getItem(i);
    if (item?.typeId !== typeId) continue;
    const take = Math.min(left, item.amount);
    left -= take;
    if (take === item.amount) container.setItem(i, undefined);
    else { item.amount -= take; container.setItem(i, item); }
  }
  return true;
}
export function roundsToLoad(loaded, capacity, reserve) {
  return Math.max(0, Math.min(capacity - loaded, reserve));
}
export function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}
export function spreadDirection(view, degrees, random = Math.random) {
  const length = Math.hypot(view.x, view.y, view.z) || 1;
  const v = { x: view.x / length, y: view.y / length, z: view.z / length };
  const horizontal = Math.hypot(v.x, v.z);
  const right = horizontal > 1e-6 ? { x: v.z / horizontal, y: 0, z: -v.x / horizontal } : { x: 1, y: 0, z: 0 };
  const up = { x: v.y * right.z - v.z * right.y, y: v.z * right.x - v.x * right.z, z: v.x * right.y - v.y * right.x };
  const r = Math.sqrt(random()) * Math.tan(degrees * Math.PI / 180), theta = random() * 2 * Math.PI;
  const a = Math.cos(theta) * r, b = Math.sin(theta) * r;
  const d = { x: v.x + right.x * a + up.x * b, y: v.y + right.y * a + up.y * b, z: v.z + right.z * a + up.z * b };
  const n = Math.hypot(d.x, d.y, d.z);
  return { x: d.x / n, y: d.y / n, z: d.z / n };
}
// Preflight using an exact inventory clone, including iron freed by the purchase.
// Do not use emptySlotsCount: ammo can fit into existing partially filled stacks.
export function purchasePlan(container, item, price) {
  if (!Number.isInteger(price) || price < 0) return { error: "invalid" };
  if (countItems(container, "minecraft:iron_ingot") < price) return { error: "iron" };
  const slots = Array.from({ length: container.size }, (_, i) => container.getItem(i));
  let debt = price;
  for (let i = 0; i < slots.length && debt; i++) {
    const s = slots[i];
    if (s?.typeId !== "minecraft:iron_ingot") continue;
    const n = Math.min(debt, s.amount); debt -= n;
    if (n === s.amount) slots[i] = undefined;
    else s.amount -= n;
  }
  let left = item.amount;
  for (const s of slots) {
    if (!s || !s.isStackableWith(item)) continue;
    const n = Math.min(left, s.maxAmount - s.amount);
    s.amount += n; left -= n;
    if (!left) break;
  }
  for (let i = 0; i < slots.length && left; i++) {
    if (slots[i]) continue;
    const s = item.clone(); s.amount = Math.min(left, item.maxAmount);
    slots[i] = s; left -= s.amount;
  }
  return left ? { error: "space" } : { slots };
}
export function commitPurchase(container, plan) {
  if (plan.error || !plan.slots) return false;
  // No await or callbacks between planning and commit: no competing transaction.
  for (let i = 0; i < plan.slots.length; i++) container.setItem(i, plan.slots[i]);
  return true;
}

// First hotbar slot is index 0. Never delete, drop, or overwrite an existing item.
export function placeGuideFirst(container, createGuide) {
  const first = container.getItem(0);
  if (first?.typeId === "gh:field_guide") return true;
  let existing = -1, empty = -1;
  for (let i = 1; i < container.size; i++) {
    const item = container.getItem(i);
    if (item?.typeId === "gh:field_guide" && existing < 0) existing = i;
    if (!item && empty < 0) empty = i;
  }
  if (existing >= 0) {
    const guide = container.getItem(existing);
    container.setItem(existing, first);
    container.setItem(0, guide);
    return true;
  }
  if (first && empty < 0) return false;
  const guide = createGuide();
  if (first) container.setItem(empty, first);
  container.setItem(0, guide);
  return true;
}
