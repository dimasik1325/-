import { EntityDamageCause } from "@minecraft/server";

export function along(origin, direction, distance) {
  return { x: origin.x + direction.x * distance, y: origin.y + direction.y * distance, z: origin.z + direction.z * distance };
}

/** Native entity bounds, not a homemade sphere or a radius-damage approximation. */
export function traceBullet(player, origin, direction, range) {
  const dimension = player.dimension;
  // A bounded ray works for long sniper ranges and near the edge of loaded chunks.
  const step = 32;
  for (let offset = 0; offset < range; offset += step) {
    const start = along(origin, direction, offset), length = Math.min(step, range - offset);
    let block;
    try {
      block = dimension.getBlockFromRay(start, direction, { maxDistance: length, includeLiquidBlocks: false, includePassableBlocks: false });
    } catch (error) {
      // Never continue a shot through an unloaded/unqueryable region.
      return { point: start, length: offset, blocked: true, error: String(error) };
    }
    let wallDistance = length;
    if (block) {
      const b = block.block.location, f = block.faceLocation;
      wallDistance = Math.max(0, Math.min(length,
        (b.x + f.x - start.x) * direction.x + (b.y + f.y - start.y) * direction.y + (b.z + f.z - start.z) * direction.z));
    }
    let hits = [];
    if (wallDistance > .0001) {
      try {
        hits = dimension.getEntitiesFromRay(start, direction, {
          maxDistance: wallDistance, ignoreBlockCollision: false,
          includeLiquidBlocks: false, includePassableBlocks: false,
        });
      } catch (error) {
        return { point: start, length: offset, blocked: true, error: String(error) };
      }
    }
    hits.sort((a, b) => a.distance - b.distance);
    for (const hit of hits) {
      if (!Number.isFinite(hit.distance) || hit.distance < 0 || hit.distance > wallDistance + .0001) continue;
      if (hit.entity.id === player.id) continue;
      if (block && hit.distance >= wallDistance - .0001) continue;
      try {
        if (hit.entity.isValid === false || !hit.entity.getComponent("minecraft:health")) continue;
        const distance = offset + hit.distance;
        return { entity: hit.entity, point: along(origin, direction, distance), length: distance };
      } catch { /* One despawning entity must not swallow the next valid target. */ }
    }
    if (block) return { point: along(start, direction, wallDistance), length: offset + wallDistance, blocked: true };
  }
  return { point: along(origin, direction, range), length: range };
}

/** Hitscan has no projectile Entity. Use a valid attributed direct-damage source. */
export function damageBullet(player, target, damage, pvp) {
  if (!Number.isFinite(damage) || damage <= 0 || player.isValid === false || target.isValid === false) return false;
  if (target.typeId === "minecraft:player" && !pvp) return false;
  // Do not bypass creative/spectator immunity, armor, shields or hurt cooldowns.
  const mode = target.typeId === "minecraft:player" ? String(target.getGameMode?.() ?? "").toLowerCase() : "";
  if (mode === "creative" || mode === "spectator") return false;
  return target.applyDamage(Math.max(.1, damage), {
    cause: EntityDamageCause.entityAttack, damagingEntity: player,
  });
}

/** Camera-basis estimate of the generated PNG barrel tip, in blocks.
 * Script API 2.0 has no rendered-bone query; offsets target the standard non-VR
 * first-person rig and must be checked on device at other FOVs/animations.
 */
export function muzzlePosition(head, view, offset) {
  const vlen = Math.hypot(view.x, view.y, view.z) || 1;
  const forward = { x: view.x / vlen, y: view.y / vlen, z: view.z / vlen };
  const horizontal = Math.hypot(view.x, view.z);
  const right = horizontal > 1e-6 ? { x: -view.z / horizontal, y: 0, z: view.x / horizontal } : { x: -1, y: 0, z: 0 };
  const up = { x: right.y * forward.z - right.z * forward.y, y: right.z * forward.x - right.x * forward.z, z: right.x * forward.y - right.y * forward.x };
  const [r, u, f] = offset;
  return { x: head.x + right.x * r + up.x * u + forward.x * f,
    y: head.y + right.y * r + up.y * u + forward.y * f,
    z: head.z + right.z * r + up.z * u + forward.z * f };
}
export function bulletPath(start, end) {
  const dx = end.x - start.x, dy = end.y - start.y, dz = end.z - start.z;
  const length = Math.hypot(dx, dy, dz);
  return { length, direction: length > 1e-8 ? { x: dx / length, y: dy / length, z: dz / length } : { x: 0, y: 0, z: 1 } };
}

/** Preserve the eye-ray target; do NOT require a second offset ray to rediscover
 * the same entity at the exact boundary of its AABB. That ray can graze/miss the
 * face even though the crosshair has a valid hit. Check barrel-to-impact BLOCKS
 * only, so the visual barrel cannot discard a native entity hit or shoot cover.
 */
export function resolveShot(player, origin, direction, range, muzzle) {
  const aim = traceBullet(player, origin, direction, range);
  const path = bulletPath(muzzle, aim.point);
  for (let offset = 0; offset < path.length; offset += 32) {
    const start = along(muzzle, path.direction, offset);
    const length = Math.min(32, path.length - offset);
    let block;
    try {
      block = player.dimension.getBlockFromRay(start, path.direction, {
        maxDistance: length, includeLiquidBlocks: false, includePassableBlocks: false,
      });
    } catch (error) {
      return { point: start, length: offset, blocked: true, error: String(error) };
    }
    if (block) {
      const b = block.block.location, f = block.faceLocation;
      const d = Math.max(0, Math.min(length, (b.x + f.x - start.x) * path.direction.x +
        (b.y + f.y - start.y) * path.direction.y + (b.z + f.z - start.z) * path.direction.z));
      // A wall at the aim endpoint is still a wall, never a target behind it.
      return { point: along(start, path.direction, d), length: offset + d, blocked: true };
    }
  }
  return aim;
}
