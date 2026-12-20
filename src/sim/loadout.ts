// SPDX-License-Identifier: Apache-2.0
// Loadout: what each agent build carries and how it changes speed and armour,
// weapons and magazines, picking up and dropping guns, and reloading.

import { AGENT_BUILDS, type AgentBuild, STAT_EFFECT, capacity } from '#theme/content/agents.ts';
import { CARRY_MAX, CHARGE, DEFAULT_STANCE, DROP_SPACING, FLASH, GRENADE, PICKUP_REACH, SMOKE, STANCES, STICKY, TRIP, WEAPONS } from '#theme/content/combat.ts';
import { damageAt, hitChance, rangeAt } from './cover.ts';
import { isBlocked, tileOf } from './map.ts';
import { dist, idiv } from './math.ts';
import { nextLoot } from './orders.ts';
import { stopHere } from './riding.ts';
import { AGENT, AGENT_SPEED, legSpeed, setPost, type Unit, typeOf } from './unit.ts';
import type { Drop, SquadMember, World } from './worldState.ts';

/** Give an agent or hostile its health and the next weapon in its type's rotation. */
export function equipNextWeapon(world: World, unit: Unit): void {
  const type = typeOf(unit.kind);
  let count = 0;
  for (const other of world.units) if (other.kind === unit.kind) count++;
  unit.hp = unit.maxHp = type.hp;
  unit.weapon = type.weapons[count % type.weapons.length];
  unit.inv = [unit.weapon];
  if (unit.kind === AGENT) {
    setStance(unit, DEFAULT_STANCE);
    unit.nerve = type.nerve;
  }
}

export function setStance(unit: Unit, stance: number): void {
  const st = STANCES[stance];
  if (!st) return;
  unit.stance = stance;
  unit.maxSpeed = idiv(idiv(AGENT_SPEED * st.speed, 100) * speedPct(unit), 100);
  if (!unit.order) unit.speed = legSpeed(unit);
}

// ---------------------------------------------------------------- agent builds

export function buildOf(unit: Unit): AgentBuild | null {
  return unit.build >= 0 ? AGENT_BUILDS[unit.build] ?? null : null;
}

/** A stat's distance from an ordinary operative's 3 (0 for units without a build). */
export function statDelta(unit: Unit, key: keyof AgentBuild['stats']): number {
  const build = buildOf(unit);
  return build ? build.stats[key] - 3 : 0;
}

/** Kilograms carried. */
export function loadOf(unit: Unit): number {
  let kg = 0;
  for (const weapon of unit.inv) kg += WEAPONS[weapon].kg;
  return kg;
}

/** Carrying capacity in kg (no limit but slots for units without a build). */
export function capacityOf(unit: Unit): number {
  const build = buildOf(unit);
  return build ? capacity(build) : 1 << 20;
}

/** Running speed as a percent of an ordinary operative's: the speed stat, less any load. */
export function speedPct(unit: Unit): number {
  const build = buildOf(unit);
  if (!build) return 100;
  let pct = 100 + STAT_EFFECT.speed * (build.stats.speed - 3);
  const frac = idiv(loadOf(unit) * 100, capacity(build));
  if (frac > STAT_EFFECT.loadFree) {
    const slow = idiv((Math.min(frac, 100) - STAT_EFFECT.loadFree) * (100 - STAT_EFFECT.loadSlowest), 100 - STAT_EFFECT.loadFree);
    pct = idiv(pct * (100 - slow), 100);
  }
  return pct;
}

/** Give an agent its build: health from toughness, and its starting kit if it fits. */
/**
 * The weapons a build actually carries from a wished-for kit: in order, no
 * repeats, at most CARRY_MAX, and no heavier in total than the build can carry.
 */
export function fitKit(build: number, wish: readonly number[]): number[] {
  const buildInfo = AGENT_BUILDS[build];
  const kit: number[] = [];
  let kg = 0;
  if (!buildInfo) return kit;
  for (const weapon of wish) {
    if (!WEAPONS[weapon] || kit.includes(weapon) || kit.length >= CARRY_MAX || kg + WEAPONS[weapon].kg > capacity(buildInfo)) continue;
    kit.push(weapon);
    kg += WEAPONS[weapon].kg;
  }
  return kit;
}

export function applyBuild(unit: Unit, member: SquadMember): void {
  const build = AGENT_BUILDS[member.build];
  unit.build = member.build;
  unit.hp = unit.maxHp = typeOf(AGENT).hp + STAT_EFFECT.tough * (build.stats.tough - 3);
  unit.inv = fitKit(member.build, member.kit ?? build.kit);
  unit.weapon = unit.inv.length ? unit.inv[0] : -1;
  setStance(unit, unit.stance);
}

export function fullMags(): number[] {
  return WEAPONS.map((weapon) => weapon.mag);
}

/** Furthest any carried weapon reaches. */
export function longestReach(unit: Unit): number {
  let reach = 0;
  for (const weapon of unit.inv) if (WEAPONS[weapon].range > reach) reach = WEAPONS[weapon].range;
  return reach;
}

/** Whether the unit has a free slot, the strength and no copy of this weapon. */
/** What a unit carries besides its guns, each kind a count on the unit; an agent
 *  carries up to the number it starts with (its table's `agent`), and can top up to it from
 *  what a body leaves. */
export const KIT: readonly { field: 'frags' | 'smokes' | 'flashes' | 'stickies' | 'charges' | 'trips'; table: { agent: number } }[] = [
  { field: 'frags', table: GRENADE },
  { field: 'smokes', table: SMOKE },
  { field: 'flashes', table: FLASH },
  { field: 'stickies', table: STICKY },
  { field: 'charges', table: CHARGE },
  { field: 'trips', table: TRIP },
];

/** Kit (grenades, charges, mines) rather than a weapon. */
export function isKit(drop: Drop): boolean {
  return (drop.kit ?? -1) >= 0;
}

/** How many more of kit kind `kit` an agent has room for (none for anyone else). */
export function kitRoom(unit: Unit, kit: number): number {
  return unit.kind === AGENT ? Math.max(0, KIT[kit].table.agent - unit[KIT[kit].field]) : 0;
}

/** Can this unit take (some of) what lies there: a weapon it can carry, or kit it has room for. */
export function canTake(unit: Unit, drop: Drop): boolean {
  return isKit(drop) ? kitRoom(unit, drop.kit!) > 0 : canCarry(unit, drop.weapon);
}

export function canCarry(unit: Unit, weapon: number): boolean {
  return unit.inv.length < CARRY_MAX && !unit.inv.includes(weapon) && loadOf(unit) + WEAPONS[weapon].kg <= capacityOf(unit);
}

/** The carried weapon with the most expected damage per second at t's range. */
export function bestWeapon(world: World, unit: Unit, target: Unit): number {
  const distance = dist(unit.x, unit.y, target.x, target.y);
  let best = -1;
  let bs = -1;
  for (const weapon of unit.inv) {
    const wk = WEAPONS[weapon];
    if (rangeAt(world, unit, target, wk.range) < distance || unit.ammo[weapon] <= 0) continue;
    // hit chance x damage x shots a minute / 12: the same as x 100 / ticks between shots
    const score = idiv(hitChance(world, unit, target, weapon) * damageAt(wk, distance) * wk.rate, 12);
    if (score > bs) {
      best = weapon;
      bs = score;
    }
  }
  return best;
}

/** A body leaves everything it carried where it fell: each weapon, and each
 *  kind of kit it had any of (grenades, charges, mines) as one pile with its count. */
export function dropWeapons(world: World, unit: Unit): void {
  const d = DROP_SPACING;
  const offs = [0, 0, d, 0, 0, d, -d, 0, 0, -d, d, d, -d, d, -d, -d, d, -d];
  let n = 0;
  const place = (): [number, number] => {
    const k = n++ % (offs.length / 2);
    const x = unit.x + offs[k * 2];
    const y = unit.y + offs[k * 2 + 1];
    return isBlocked(world.map, tileOf(x), tileOf(y)) ? [unit.x, unit.y] : [x, y];
  };
  for (const weapon of unit.inv) {
    const [x, y] = place();
    world.drops.push({ id: world.nextDrop++, from: unit.id, weapon: weapon, ammo: unit.ammo[weapon], x, y, tick: world.tick });
  }
  KIT.forEach((kind, kit) => {
    const count = unit[kind.field];
    if (count <= 0) return;
    const [x, y] = place();
    world.drops.push({ id: world.nextDrop++, from: unit.id, weapon: -1, ammo: 0, kit, count, x, y, tick: world.tick });
    unit[kind.field] = 0;
  });
  unit.inv = [];
  unit.weapon = -1;
}

export function takeDrop(world: World, unit: Unit, drop: Drop): void {
  if (isKit(drop)) {
    // as many as it has room for; the rest stays on the ground
    const kind = KIT[drop.kit!];
    const take = Math.min(drop.count ?? 0, kitRoom(unit, drop.kit!));
    unit[kind.field] += take;
    drop.count = (drop.count ?? 0) - take;
    if (drop.count <= 0) world.drops.splice(world.drops.indexOf(drop), 1);
    return;
  }
  unit.inv.push(drop.weapon);
  unit.ammo[drop.weapon] = drop.ammo;
  if (unit.weapon < 0) unit.weapon = drop.weapon;
  if (unit.build >= 0) setStance(unit, unit.stance); // the extra weight may slow it
  world.drops.splice(world.drops.indexOf(drop), 1);
}

/** Agents pick up weapons they were sent to fetch, and (with autoPickup) any they walk over. */
export function pickups(world: World): void {
  if (!world.drops.length) return;
  for (const unit of world.units) {
    if (unit.kind !== AGENT || unit.hp <= 0 || unit.ride) continue;
    for (let i = 0; i < world.drops.length; i++) {
      const drop = world.drops[i];
      if (dist(unit.x, unit.y, drop.x, drop.y) > PICKUP_REACH || !canTake(unit, drop)) continue;
      const wanted = unit.pickup === drop.id || unit.loot.includes(drop.id);
      if (!wanted && !world.opts.autoPickup) continue;
      takeDrop(world, unit, drop);
      // kit it had room for only some of stays, the rest taken
      if (world.drops[i] !== drop) i--;
      if (unit.loot.includes(drop.id)) unit.loot.splice(unit.loot.indexOf(drop.id), 1);
      if (unit.pickup === drop.id) {
        unit.pickup = 0;
        if (unit.moving) stopHere(unit);
        setPost(unit, unit.x, unit.y);
        nextLoot(world, unit);
      }
    }
    if (unit.pickup && (!unit.moving || !world.drops.some((item) => item.id === unit.pickup))) {
      unit.pickup = 0;
      nextLoot(world, unit);
    }
  }
}

export function startReload(unit: Unit, weapon: number): void {
  unit.reloading = weapon + 1;
  unit.cooldown = WEAPONS[weapon].reload;
}

/** Out of a fight: reload the gun in hand first, then any carried gun not full. */
export function topUp(unit: Unit): void {
  const order = [unit.weapon, ...unit.inv.filter((weapon) => weapon !== unit.weapon)];
  for (const weapon of order) {
    if (unit.ammo[weapon] < WEAPONS[weapon].mag) return startReload(unit, weapon);
  }
}
