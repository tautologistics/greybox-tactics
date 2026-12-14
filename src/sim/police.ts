// Police: how trouble gets reported, the squad's wanted level, dispatching
// squads to a scene, holding a cordon, hunting wanted agents, and leaving once
// it is quiet.

import { AWARE, GANG, PACE, POLICE_AWARE, POLICE_HEAT, POLICE_RESPONSE, STANCES, SUPPRESS } from '../content/combat.ts';
import { EVENT_KINDS } from '../content/events.ts';
import { PAINT_POLICE, VEHICLE } from '../content/vehicles.ts';
import { alertGroup, heatOf } from './awareness.ts';
import { addEvent } from './civilians.ts';
import { COVERT, seekCover } from './cover.ts';
import { crewCar } from './emergency.ts';
import { chase, gangFighting, isLeader, suspiciousThink } from './gangs.ts';
import { canHit, clearLine } from './lineOfFire.ts';
import { TILE, isBlocked, isRoad, tileCenter, tileOf } from './map.ts';
import { ONE, dist, idiv, normalize } from './math.ts';
import { applyMove, clampToMap, mix } from './movement.ts';
import { stopHere, trainArrival, unloadCar } from './riding.ts';
import { nextInt } from './rng.ts';
import { addUnit, randomWalkableTile, unitById } from './spawning.ts';
import { AGENT, AGENT_SPEED, CAUTIOUS, CIVILIAN, FLEEING, HOSTILE, POLICE, type Unit, typeOf } from './unit.ts';
import { DRIVEN, PARKED, arrivalCar, unstamp, CAR_POLICE } from './vehicle.ts';
import type { PoliceSquad, World } from './worldState.ts';

/** Who police take for armed and dangerous: anyone wanted, and when told to shoot on sight, every agent and gang member. */
export function wantedBy(w: World, a: Unit): boolean {
  return a.wanted > w.tick || (w.posture[1] === 2 && (a.kind === AGENT || a.kind === HOSTILE));
}

/** Who police and that unit fight: anyone wanted, and gang members with guns out
 *  (alerted or shooting), who fight police back, unless the police are corrupt. */
export function policeFoe(w: World, b: Unit): boolean {
  if (b.kind === HOSTILE) return !w.opts.corrupt && (b.alert > 0 || wantedBy(w, b));
  // corrupt police side with a gang against the agents it's fighting
  return wantedBy(w, b) || (w.opts.corrupt && b.kind === AGENT && gangFighting(w, b));
}

/** A police squad knows this agent by sight: its meter is at AWARE.know or above
 *  (seen while wanted, or watched too long with guns showing). */
export function policeKnows(w: World, group: number, a: Unit): boolean {
  if (a.kind !== AGENT || w.posture[1] === 0) return false;
  const h = w.heat.find((t) => t.group === group);
  return !!h && h.meter >= AWARE.know;
}

/** Someone phoned it in: send a squad, or bring the one already nearby. */
export function reportTrouble(w: World, x: number, y: number): void {
  if (w.posture[1] === 0) return;
  const P = POLICE_RESPONSE;
  for (const sq of w.squads) {
    if (sq.leaving || dist(sq.x, sq.y, x, y) > P.scene) continue;
    sq.until = Math.max(sq.until, w.tick + P.stay);
    for (const v of w.units) {
      if (v.kind === POLICE && v.group === sq.group && v.hp > 0 && !v.alert) {
        alertGroup(w, sq.group, x, y);
        break;
      }
    }
    return;
  }
  for (const d of w.dispatches) if (dist(d.x, d.y, x, y) <= P.scene) return;
  callSquad(w, x, y);
}

/** Phone for a squad to (x, y) if the wanted level's limit allows another. */
export function callSquad(w: World, x: number, y: number): boolean {
  if (!w.opts.dispatch) return false;
  const lv = wantedLevel(w);
  const H = POLICE_HEAT;
  const squad = lv >= 2 ? H.squad[lv] : POLICE_RESPONSE.squad;
  const max = lv >= 2 ? H.max[lv] : POLICE_RESPONSE.max;
  let live = 0;
  for (const v of w.units) if (v.kind === POLICE && v.hp > 0) live++;
  if (live + squad * (w.dispatches.length + 1) > max) return false;
  w.dispatches.push({ due: w.tick + (lv >= 2 ? H.delay[lv] : POLICE_RESPONSE.delay), x, y });
  return true;
}

/** The squad's wanted level, 0-4 (always 0 with police off). */
export function wantedLevel(w: World): number {
  if (!w.opts.police) return 0;
  const at = POLICE_HEAT.at;
  let lv = 0;
  for (let i = 1; i < at.length; i++) if (w.wantedPts >= at[i]) lv = i;
  if (lv < 1 && w.units.some((u) => u.kind === AGENT && u.hp > 0 && u.wanted > w.tick)) lv = 1;
  return Math.min(4, lv);
}

/** Points for an agent's hit (and kill) on a person. */
export function earnWanted(w: World, t: Unit): void {
  const H = POLICE_HEAT;
  let pts = 0;
  if (t.kind === CIVILIAN) pts = H.hitCivilian + (t.hp === 0 ? H.killCivilian : 0);
  else if (t.kind === POLICE) pts = H.hitOfficer + (t.hp === 0 ? H.killOfficer : 0);
  else if (t.kind === HOSTILE) pts = H.hitGang + (t.hp === 0 ? H.killGang : 0);
  w.wantedPts = Math.min(H.cap, w.wantedPts + pts);
}

/** Keep the wanted level: note who is wanted, drain points once quiet, send extra squads. */
export function policeHeat(w: World): void {
  if (!w.opts.police) return;
  const H = POLICE_HEAT;
  let hot: Unit | null = null;
  for (const u of w.units) {
    if (u.kind !== AGENT || u.hp <= 0 || u.wanted <= w.tick) continue;
    if (u.wanted > w.wantedLast) w.wantedLast = u.wanted;
    hot ??= u;
  }
  if (w.wantedPts && w.tick - w.wantedLast > H.cool) w.wantedPts = Math.max(0, w.wantedPts - H.drain);
  const lv = wantedLevel(w);
  const every = H.reinforce[lv] ?? 0;
  if (!every || !hot) {
    w.reinforceAt = 0;
    return;
  }
  if (!w.reinforceAt) w.reinforceAt = w.tick + every;
  if (w.tick < w.reinforceAt) return;
  w.reinforceAt = w.tick + every;
  callSquad(w, hot.x, hot.y);
}

// ---------------------------------------------------------------- gang word

/** Centre of a hostile squad's living members, or null if none are left. */
export function groupCentre(w: World, group: number): [number, number] | null {
  let x = 0;
  let y = 0;
  let n = 0;
  for (const v of w.units) {
    if (v.kind !== HOSTILE || v.group !== group || v.hp <= 0) continue;
    x += v.x;
    y += v.y;
    n++;
  }
  return n ? [idiv(x, n), idiv(y, n)] : null;
}

/** Where the car stops: a road tile some way off, out of the squad's sight if it can be. */
export function arrivalTile(w: World, x: number, y: number): [number, number] | null {
  const m = w.map;
  const lo = idiv(POLICE_RESPONSE.arriveMin, TILE);
  const hi = idiv(POLICE_RESPONSE.arriveMax, TILE);
  const cx = tileOf(x);
  const cy = tileOf(y);
  let fallback: [number, number] | null = null;
  for (let tries = 0; tries < 48; tries++) {
    const tx = cx - hi + nextInt(w.rng, hi * 2 + 1);
    const ty = cy - hi + nextInt(w.rng, hi * 2 + 1);
    if (tx < 2 || ty < 2 || tx >= m.w - 2 || ty >= m.h - 2) continue;
    if (!isRoad(tx, ty, m) || isBlocked(m, tx, ty)) continue;
    const d = dist(tx, ty, cx, cy);
    if (d < lo || d > hi) continue;
    if (!w.vision.vis[ty * m.w + tx]) return [tx, ty];
    fallback ??= [tx, ty];
  }
  return fallback ?? randomWalkableTile(w, cx, cy, hi);
}

export function squadIds(w: World, group: number): number[] {
  const ids: number[] = [];
  for (const v of w.units) if (v.kind === POLICE && v.group === group && v.hp > 0) ids.push(v.id);
  return ids;
}

export function sendSquad(w: World, group: number, x: number, y: number, speed: number): void {
  const ids = squadIds(w, group);
  for (const id of ids) unitById(w, id)!.maxSpeed = speed;
  if (ids.length) applyMove(w, { t: 'move', ids, x, y, formation: 'wedge', spacing: 1600, together: true });
}

export function dispatchPolice(w: World): void {
  if (!w.dispatches.length) return;
  const P = POLICE_RESPONSE;
  for (let i = 0; i < w.dispatches.length; i++) {
    const d = w.dispatches[i];
    if (d.due > w.tick) continue;
    w.dispatches.splice(i--, 1);
    const t = arrivalTile(w, d.x, d.y);
    if (!t) continue;
    const group = w.nextGroup++;
    const cx = tileCenter(t[0]);
    const cy = tileCenter(t[1]);
    const lv = wantedLevel(w);
    const H = POLICE_HEAT;
    const size = lv >= 2 ? H.squad[lv] : P.squad;
    // by train when one stops near the scene, else by car
    const byTrain = w.opts.arrivals ? trainArrival(w, POLICE, size, group, d.x, d.y) : [];
    const car = w.opts.arrivals && !byTrain.length ? arrivalCar(w, cx, cy, VEHICLE.arriveFrom, CAR_POLICE, PAINT_POLICE) : null;
    const crew = byTrain.length ? byTrain : car ? crewCar(w, car, POLICE, size, group) : [];
    for (let k = 0; k < size; k++) {
      const u = crew.length ? crew[k] : addUnit(w, POLICE, cx + ((k & 1) * 2 - 1) * 700 + (k >> 2) * 900, cy + (((k >> 1) & 1) * 2 - 1) * 700);
      u.group = group;
      if (lv >= 2) {
        // a hotter call brings heavier guns and body armour
        const kit = H.kit[lv];
        u.weapon = kit[k % kit.length];
        u.inv = [u.weapon];
        u.hp = u.maxHp = u.maxHp + H.armour[lv];
      }
    }
    w.squads.push({ group, x: d.x, y: d.y, until: w.tick + P.stay + 600 + (car ? 400 : byTrain.length ? 800 : 0), exitX: cx, exitY: cy, leaving: 0 });
    if (crew.length) continue; // the car or train brings them; they get out and go to the scene
    const siren = EVENT_KINDS.findIndex((k) => !k.police && k.id === 'siren');
    if (siren >= 0) addEvent(w, siren, cx, cy);
    sendSquad(w, group, d.x, d.y, AGENT_SPEED);
  }
}

/** The nearest wanted unit this officer can see, or agent the squad knows by sight. */
export function spotWanted(w: World, u: Unit): Unit | null {
  if (w.posture[1] === 0) return null;
  const base = typeOf(POLICE).spot;
  let best: Unit | null = null;
  let bd = Infinity;
  for (const a of w.units) {
    if (a.hp <= 0 || a.kind === POLICE || a.kind === CIVILIAN || !(policeFoe(w, a) || policeKnows(w, u.group, a))) continue;
    const d = dist(u.x, u.y, a.x, a.y);
    const reach = a.kind === AGENT ? idiv(base * STANCES[a.stance].noticed, 100) : base;
    if (d >= bd || d > reach || !clearLine(w, u, a)) continue;
    best = a;
    bd = d;
  }
  return best;
}

/** A walkable tile a few metres from a scene, for officers looking round. */
export function sceneTile(w: World, x: number, y: number): [number, number] | null {
  const m = w.map;
  const cx = tileOf(x);
  const cy = tileOf(y);
  for (let tries = 0; tries < 16; tries++) {
    const tx = cx - 18 + nextInt(w.rng, 37);
    const ty = cy - 18 + nextInt(w.rng, 37);
    if (tx < 2 || ty < 2 || tx >= m.w - 2 || ty >= m.h - 2 || isBlocked(m, tx, ty)) continue;
    const d = dist(tx, ty, cx, cy);
    if (d >= 5 && d <= 18) return [tx, ty];
  }
  return null;
}

/** An officer near the scene moves bystanders back behind the cordon. */
export function clearScene(w: World, u: Unit, sq: PoliceSquad): void {
  const P = POLICE_RESPONSE;
  if (dist(u.x, u.y, sq.x, sq.y) > P.cordon + P.clearReach) return;
  const maxX = w.map.w * TILE;
  const maxY = w.map.h * TILE;
  for (const c of w.units) {
    if (c.kind !== CIVILIAN || c.job || c.mood === FLEEING || c.react) continue;
    const d = dist(c.x, c.y, sq.x, sq.y);
    if (d >= P.cordon || dist(c.x, c.y, u.x, u.y) > P.clearReach) continue;
    // already walking out past the line
    if (c.moving && dist(c.goalX, c.goalY, sq.x, sq.y) >= P.cordon) continue;
    const roll = mix(Math.imul(sq.group, 97) + c.id) % 100;
    let [dx, dy] = normalize(c.x - sq.x, c.y - sq.y);
    if (d === 0) [dx, dy] = roll & 1 ? [ONE, 0] : [0, ONE];
    const reach = P.cordon + 3000 + (roll % 6) * 1000;
    c.mood = CAUTIOUS;
    c.react = 1;
    c.gawk = 0;
    c.rx = clampToMap(w, sq.x + idiv(dx * reach, ONE), maxX);
    c.ry = clampToMap(w, sq.y + idiv(dy * reach, ONE), maxY);
    c.goalFx = -dx;
    c.goalFy = -dy;
  }
}

/** The squad drives off: living officers leave the map; the fallen stay. */
export function despawnSquad(w: World, sq: PoliceSquad): void {
  w.units = w.units.filter((v) => !(v.kind === POLICE && v.group === sq.group && v.hp > 0));
  // their car drives off with them, unless it's been shot up
  const car = w.vehicles.find((v) => v.role === CAR_POLICE && v.group === sq.group && !v.burn && !v.wreck && !v.riders.length);
  if (car) {
    if (car.mode === PARKED) unstamp(w, car);
    w.vehicles = w.vehicles.filter((v) => v !== car);
  }
  w.squads = w.squads.filter((q) => q !== sq);
}

/**
 * What an officer makes of what it can see: anyone wanted (or an agent the
 * squad knows by sight) sets the squad off, and an agent seen while wanted is
 * known by sight from then on. Aggressive agents (and Ready ones, by
 * POLICE_AWARE.readyPct) fill the squad's meter while watched.
 */
export function policeWatch(w: World, u: Unit): void {
  if (w.posture[1] === 0) return;
  const h = heatOf(w, u.group);
  const a = spotWanted(w, u);
  if (a) {
    if (a.kind === AGENT) {
      h.meter = AWARE.max;
      h.seen = w.tick;
      h.x = a.x;
      h.y = a.y;
    }
    alertGroup(w, u.group, a.x, a.y);
    return;
  }
  const base = typeOf(POLICE).spot;
  let sus: Unit | null = null;
  let gain = 0;
  for (const b of w.units) {
    if (b.kind !== AGENT || b.hp <= 0 || b.ride || b.stance === COVERT) continue;
    const d = dist(u.x, u.y, b.x, b.y);
    const reach = idiv(base * STANCES[b.stance].noticed, 100);
    if (d > reach) continue;
    if (d > GANG.closeNotice && u.fx * (b.x - u.x) + u.fy * (b.y - u.y) < -idiv(d * ONE, 3)) continue;
    if (!clearLine(w, u, b)) continue;
    let g = POLICE_AWARE.gainFar + idiv((POLICE_AWARE.gainNear - POLICE_AWARE.gainFar) * (reach - d), Math.max(1, reach));
    if (!STANCES[b.stance].chase) g = idiv(g * POLICE_AWARE.readyPct, 100);
    if (g <= 0) continue;
    if (g > gain) {
      gain = g;
      sus = b;
    }
  }
  if (!sus) return;
  h.seen = w.tick;
  h.x = sus.x;
  h.y = sus.y;
  if (w.tick - h.fed < 4 && h.fed) return;
  h.fed = w.tick;
  h.meter = Math.min(AWARE.max, h.meter + gain);
  if (h.meter >= AWARE.max) alertGroup(w, u.group, sus.x, sus.y);
}

export function policeThink(w: World, u: Unit): void {
  if (u.ride) return; // on the way in a car
  if ((w.tick + u.id) % 4 === 0) policeWatch(w, u);
  const sq = w.squads.find((q) => q.group === u.group);
  if (u.alert) {
    const t = u.target ? unitById(w, u.target) : undefined;
    if (t && canHit(w, u, t)) {
      u.lastX = t.x;
      u.lastY = t.y;
      u.alertTick = w.tick;
      if (u.chasing === 2) {
        if (!u.moving) u.chasing = 0;
        return;
      }
      if (u.moving) stopHere(u);
      u.chasing = 0;
      seekCover(w, u, t);
      return;
    }
    if (u.moving) return;
    if (w.tick - u.alertTick > POLICE_RESPONSE.search) {
      u.alert = 0;
      u.maxSpeed = PACE.patrol;
      u.idle = 20;
      if (sq && !sq.leaving) sq.until = Math.max(sq.until, w.tick + (POLICE_RESPONSE.stay >> 1));
      return;
    }
    if (u.supp >= SUPPRESS.pin) return; // pinned down: hold rather than push on
    if (dist(u.x, u.y, u.lastX, u.lastY) > 2500 && (w.tick + u.id) % 20 === 0) chase(w, u, u.lastX, u.lastY);
    return;
  }
  // suspicious: stop and look, the leader going over
  const heat = w.heat.find((t) => t.group === u.group);
  if (heat && heat.meter >= AWARE.suspect && !sq?.leaving && w.posture[1] !== 0) return suspiciousThink(w, u, heat);
  if (sq && !sq.leaving && (w.tick + u.id) % 10 === 0) clearScene(w, u, sq);
  if (!sq || u.moving || !isLeader(w, u)) return;
  for (const v of w.units) if (v.kind === POLICE && v.group === u.group && v.hp > 0 && v.alert) return;
  if (sq.leaving) {
    if (dist(u.x, u.y, sq.exitX, sq.exitY) < 4000 || w.tick > sq.until + 1200) despawnSquad(w, sq);
    else if ((w.tick + u.id) % 20 === 0) sendSquad(w, sq.group, sq.exitX, sq.exitY, PACE.patrol);
    return;
  }
  if (w.tick >= sq.until) {
    sq.leaving = 1;
    sendSquad(w, sq.group, sq.exitX, sq.exitY, PACE.patrol);
    return;
  }
  if (u.idle > 0) {
    u.idle--;
    return;
  }
  // look round the scene
  u.idle = 30 + nextInt(w.rng, 50);
  const t = sceneTile(w, sq.x, sq.y);
  if (t) sendSquad(w, sq.group, tileCenter(t[0]), tileCenter(t[1]), PACE.patrol);
}

/** Cars that have reached the end of their run let their squads out. */
export function arrivals(w: World): void {
  // there, or held up by people in the road a while: everyone out here
  for (const v of w.vehicles) if (v.unload && v.mode === DRIVEN && (v.ri >= v.route.length || v.foot > VEHICLE.turnAfter)) unloadCar(w, v);
}
