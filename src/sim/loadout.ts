// Loadout: what each agent build carries and how it changes speed and armour,
// weapons and magazines, picking up and dropping guns, and reloading.

import { AGENT_BUILDS, type AgentBuild, STAT_EFFECT, capacity } from '../content/agents.ts';
import { CARRY_MAX, DEFAULT_STANCE, PICKUP_REACH, STANCES, WEAPONS } from '../content/combat.ts';
import { hitChance, rangeAt } from './cover.ts';
import { isBlocked, tileOf } from './map.ts';
import { dist, idiv } from './math.ts';
import { nextLoot } from './orders.ts';
import { stopHere } from './riding.ts';
import { AGENT, AGENT_SPEED, type Unit, typeOf } from './unit.ts';
import type { Drop, SquadMember, World } from './worldState.ts';

/** Give an agent or hostile its health and the next weapon in its type's rotation. */
export function equipNextWeapon(world: World, unit: Unit): void {
  const type = typeOf(unit.kind);
  let n = 0;
  for (const other of world.units) if (other.kind === unit.kind) n++;
  unit.hp = unit.maxHp = type.hp;
  unit.weapon = type.weapons[n % type.weapons.length];
  unit.inv = [unit.weapon];
  if (unit.kind === AGENT) setStance(unit, DEFAULT_STANCE);
}

export function setStance(unit: Unit, stance: number): void {
  const st = STANCES[stance];
  if (!st) return;
  unit.stance = stance;
  unit.maxSpeed = idiv(idiv(AGENT_SPEED * st.speed, 100) * speedPct(unit), 100);
  if (!unit.order) unit.speed = unit.maxSpeed;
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
  for (const k of unit.inv) kg += WEAPONS[k].kg;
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
  const S = STAT_EFFECT;
  let pct = 100 + S.speed * (build.stats.speed - 3);
  const frac = idiv(loadOf(unit) * 100, capacity(build));
  if (frac > S.loadFree) {
    const slow = idiv((Math.min(frac, 100) - S.loadFree) * (100 - S.loadSlowest), 100 - S.loadFree);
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
  const b = AGENT_BUILDS[build];
  const kit: number[] = [];
  let kg = 0;
  if (!b) return kit;
  for (const k of wish) {
    if (!WEAPONS[k] || kit.includes(k) || kit.length >= CARRY_MAX || kg + WEAPONS[k].kg > capacity(b)) continue;
    kit.push(k);
    kg += WEAPONS[k].kg;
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
  return WEAPONS.map((k) => k.mag);
}

/** Furthest any carried weapon reaches. */
export function longestReach(unit: Unit): number {
  let r = 0;
  for (const k of unit.inv) if (WEAPONS[k].range > r) r = WEAPONS[k].range;
  return r;
}

/** Whether the unit has a free slot, the strength and no copy of this weapon. */
export function canCarry(unit: Unit, weapon: number): boolean {
  return unit.inv.length < CARRY_MAX && !unit.inv.includes(weapon) && loadOf(unit) + WEAPONS[weapon].kg <= capacityOf(unit);
}

/** The carried weapon with the most expected damage per second at t's range. */
export function bestWeapon(world: World, unit: Unit, target: Unit): number {
  const d = dist(unit.x, unit.y, target.x, target.y);
  let best = -1;
  let bs = -1;
  for (const k of unit.inv) {
    const wk = WEAPONS[k];
    if (rangeAt(world, unit, target, wk.range) < d || unit.ammo[k] <= 0) continue;
    const s = idiv(hitChance(world, unit, target, k) * wk.damage * 100, wk.cooldown);
    if (s > bs) {
      best = k;
      bs = s;
    }
  }
  return best;
}

export function dropWeapons(world: World, unit: Unit): void {
  const offs = [0, 0, 450, 0, 0, 450, -450, 0, 0, -450];
  unit.inv.forEach((k, i) => {
    const x = unit.x + offs[(i % 5) * 2];
    const y = unit.y + offs[(i % 5) * 2 + 1];
    const [tx, ty] = isBlocked(world.map, tileOf(x), tileOf(y)) ? [tileOf(unit.x), tileOf(unit.y)] : [tileOf(x), tileOf(y)];
    const px = tx === tileOf(x) && ty === tileOf(y) ? x : unit.x;
    const py = tx === tileOf(x) && ty === tileOf(y) ? y : unit.y;
    world.drops.push({ id: world.nextDrop++, from: unit.id, weapon: k, ammo: unit.ammo[k], x: px, y: py, tick: world.tick });
  });
  unit.inv = [];
  unit.weapon = -1;
}

export function takeDrop(world: World, unit: Unit, drop: Drop): void {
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
      if (dist(unit.x, unit.y, drop.x, drop.y) > PICKUP_REACH || !canCarry(unit, drop.weapon)) continue;
      const wanted = unit.pickup === drop.id || unit.loot.includes(drop.id);
      if (!wanted && !world.opts.autoPickup) continue;
      takeDrop(world, unit, drop);
      i--;
      if (unit.loot.includes(drop.id)) unit.loot.splice(unit.loot.indexOf(drop.id), 1);
      if (unit.pickup === drop.id) {
        unit.pickup = 0;
        if (unit.moving) stopHere(unit);
        nextLoot(world, unit);
      }
    }
    if (unit.pickup && (!unit.moving || !world.drops.some((d) => d.id === unit.pickup))) {
      unit.pickup = 0;
      nextLoot(world, unit);
    }
  }
}

export function startReload(unit: Unit, k: number): void {
  unit.reloading = k + 1;
  unit.cooldown = WEAPONS[k].reload;
}

/** Out of a fight: reload the gun in hand first, then any carried gun not full. */
export function topUp(unit: Unit): void {
  const order = [unit.weapon, ...unit.inv.filter((k) => k !== unit.weapon)];
  for (const k of order) {
    if (unit.ammo[k] < WEAPONS[k].mag) return startReload(unit, k);
  }
}
