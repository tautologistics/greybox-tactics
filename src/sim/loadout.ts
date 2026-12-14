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
export function arm(w: World, u: Unit): void {
  const type = typeOf(u.kind);
  let n = 0;
  for (const v of w.units) if (v.kind === u.kind) n++;
  u.hp = u.maxHp = type.hp;
  u.weapon = type.weapons[n % type.weapons.length];
  u.inv = [u.weapon];
  if (u.kind === AGENT) setStance(u, DEFAULT_STANCE);
}

export function setStance(u: Unit, stance: number): void {
  const st = STANCES[stance];
  if (!st) return;
  u.stance = stance;
  u.maxSpeed = idiv(idiv(AGENT_SPEED * st.speed, 100) * speedPct(u), 100);
  if (!u.order) u.speed = u.maxSpeed;
}

// ---------------------------------------------------------------- agent builds

export function buildOf(u: Unit): AgentBuild | null {
  return u.build >= 0 ? AGENT_BUILDS[u.build] ?? null : null;
}

/** A stat's distance from an ordinary operative's 3 (0 for units without a build). */
export function statDelta(u: Unit, key: keyof AgentBuild['stats']): number {
  const b = buildOf(u);
  return b ? b.stats[key] - 3 : 0;
}

/** Kilograms carried. */
export function loadOf(u: Unit): number {
  let kg = 0;
  for (const k of u.inv) kg += WEAPONS[k].kg;
  return kg;
}

/** Carrying capacity in kg (no limit but slots for units without a build). */
export function capacityOf(u: Unit): number {
  const b = buildOf(u);
  return b ? capacity(b) : 1 << 20;
}

/** Running speed as a percent of an ordinary operative's: the speed stat, less any load. */
export function speedPct(u: Unit): number {
  const b = buildOf(u);
  if (!b) return 100;
  const S = STAT_EFFECT;
  let pct = 100 + S.speed * (b.stats.speed - 3);
  const frac = idiv(loadOf(u) * 100, capacity(b));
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

export function applyBuild(u: Unit, q: SquadMember): void {
  const b = AGENT_BUILDS[q.build];
  u.build = q.build;
  u.hp = u.maxHp = typeOf(AGENT).hp + STAT_EFFECT.tough * (b.stats.tough - 3);
  u.inv = fitKit(q.build, q.kit ?? b.kit);
  u.weapon = u.inv.length ? u.inv[0] : -1;
  setStance(u, u.stance);
}

export function fullMags(): number[] {
  return WEAPONS.map((k) => k.mag);
}

/** Furthest any carried weapon reaches. */
export function reach(u: Unit): number {
  let r = 0;
  for (const k of u.inv) if (WEAPONS[k].range > r) r = WEAPONS[k].range;
  return r;
}

/** Whether the unit has a free slot, the strength and no copy of this weapon. */
export function canCarry(u: Unit, weapon: number): boolean {
  return u.inv.length < CARRY_MAX && !u.inv.includes(weapon) && loadOf(u) + WEAPONS[weapon].kg <= capacityOf(u);
}

/** The carried weapon with the most expected damage per second at t's range. */
export function bestWeapon(w: World, u: Unit, t: Unit): number {
  const d = dist(u.x, u.y, t.x, t.y);
  let best = -1;
  let bs = -1;
  for (const k of u.inv) {
    const wk = WEAPONS[k];
    if (rangeAt(w, u, t, wk.range) < d || u.ammo[k] <= 0) continue;
    const s = idiv(hitChance(w, u, t, k) * wk.damage * 100, wk.cooldown);
    if (s > bs) {
      best = k;
      bs = s;
    }
  }
  return best;
}

export function dropWeapons(w: World, u: Unit): void {
  const offs = [0, 0, 450, 0, 0, 450, -450, 0, 0, -450];
  u.inv.forEach((k, i) => {
    const x = u.x + offs[(i % 5) * 2];
    const y = u.y + offs[(i % 5) * 2 + 1];
    const [tx, ty] = isBlocked(w.map, tileOf(x), tileOf(y)) ? [tileOf(u.x), tileOf(u.y)] : [tileOf(x), tileOf(y)];
    const px = tx === tileOf(x) && ty === tileOf(y) ? x : u.x;
    const py = tx === tileOf(x) && ty === tileOf(y) ? y : u.y;
    w.drops.push({ id: w.nextDrop++, from: u.id, weapon: k, ammo: u.ammo[k], x: px, y: py, tick: w.tick });
  });
  u.inv = [];
  u.weapon = -1;
}

export function takeDrop(w: World, u: Unit, d: Drop): void {
  u.inv.push(d.weapon);
  u.ammo[d.weapon] = d.ammo;
  if (u.weapon < 0) u.weapon = d.weapon;
  if (u.build >= 0) setStance(u, u.stance); // the extra weight may slow it
  w.drops.splice(w.drops.indexOf(d), 1);
}

/** Agents pick up weapons they were sent to fetch, and (with autoPickup) any they walk over. */
export function pickups(w: World): void {
  if (!w.drops.length) return;
  for (const u of w.units) {
    if (u.kind !== AGENT || u.hp <= 0 || u.ride) continue;
    for (let i = 0; i < w.drops.length; i++) {
      const d = w.drops[i];
      if (dist(u.x, u.y, d.x, d.y) > PICKUP_REACH || !canCarry(u, d.weapon)) continue;
      const wanted = u.pickup === d.id || u.loot.includes(d.id);
      if (!wanted && !w.opts.autoPickup) continue;
      takeDrop(w, u, d);
      i--;
      if (u.loot.includes(d.id)) u.loot.splice(u.loot.indexOf(d.id), 1);
      if (u.pickup === d.id) {
        u.pickup = 0;
        if (u.moving) stopHere(u);
        nextLoot(w, u);
      }
    }
    if (u.pickup && (!u.moving || !w.drops.some((d) => d.id === u.pickup))) {
      u.pickup = 0;
      nextLoot(w, u);
    }
  }
}

export function startReload(u: Unit, k: number): void {
  u.reloading = k + 1;
  u.cooldown = WEAPONS[k].reload;
}

/** Out of a fight: reload the gun in hand first, then any carried gun not full. */
export function topUp(u: Unit): void {
  const order = [u.weapon, ...u.inv.filter((k) => k !== u.weapon)];
  for (const k of order) {
    if (u.ammo[k] < WEAPONS[k].mag) return startReload(u, k);
  }
}
