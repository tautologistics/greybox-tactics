// Civilians and incidents: everyday walking, reacting to gunfire and
// explosions they see or hear (fleeing, backing off, gathering to look), and
// the events (gunfire, alarms, sirens) that drive those reactions.

import { CROWD } from '../content/crowd.ts';
import { EVENT_KINDS, type EventKind } from '../content/events.ts';
import { VIEW_MM, hostilesHear } from './awareness.ts';
import { ROAD_PERIOD, ROAD_WIDTH, TILE, isBlocked, isRoad, tileCenter, tileOf } from './map.ts';
import { ONE, dist, idiv, normalize } from './math.ts';
import { clampToMap, mix, ownPace, routeUnit } from './movement.ts';
import { reportTrouble } from './police.ts';
import { nextInt } from './rng.ts';
import { randomWalkableTile } from './spawning.ts';
import { CIV_PATHS_PER_TICK, INCIDENT_EVERY, REACT_PATHS_PER_TICK } from './tick.ts';
import { AGENT, CALM, CAUTIOUS, CIVILIAN, CIV_RUN, CIV_SPEED, CURIOUS, FLEEING, type Unit } from './unit.ts';
import { tileLine } from './vision.ts';
import type { Incident, World } from './worldState.ts';

export function civilianThink(w: World, u: Unit): void {
  if (u.job) return; // fire crews and paramedics answer to their call (see emsStep)
  if (u.react) {
    // reactions get a bigger path budget than idle wandering
    if (w.stats.pathsThisTick >= CIV_PATHS_PER_TICK + REACT_PATHS_PER_TICK) return;
    u.react = 0;
    u.repaths = 0;
    u.idle = 0;
    if (routeUnit(w, u, u.rx, u.ry)) u.speed = u.gawk && u.mood === CURIOUS ? ownPace(u, CIV_SPEED) : ownPace(u, moodSpeed(u.mood));
    else {
      u.mood = CALM;
      u.gawk = 0;
    }
    return;
  }
  if (u.moving) return;
  if (u.mood !== CALM) {
    // got where the reaction was taking them: linger, onlookers longest
    u.idle = u.gawk ? CROWD.stay + nextInt(w.rng, CROWD.stayMore + 1) : u.mood === CURIOUS ? 160 + nextInt(w.rng, 240) : 60 + nextInt(w.rng, 100);
    u.mood = CALM;
    return;
  }
  if (u.idle > 0) {
    u.idle--;
    return;
  }
  if (w.stats.pathsThisTick >= CIV_PATHS_PER_TICK) return;
  // errands down the street on the sidewalk, or a short stroll; then a pause
  const errand = mix(Math.imul(u.id, 977) + w.tick) % 100 < CROWD.errand;
  const t = errand ? sidewalkTile(w, tileOf(u.x), tileOf(u.y), CROWD.errandMin, CROWD.errandMax) : randomWalkableTile(w, tileOf(u.x), tileOf(u.y), CROWD.stroll);
  u.idle = CROWD.pause + nextInt(w.rng, CROWD.pauseMore + 1);
  if (!t) return;
  u.gawk = 0;
  u.goalFx = 0;
  u.goalFy = 0;
  u.repaths = 0;
  if (routeUnit(w, u, tileCenter(t[0]), tileCenter(t[1]))) u.speed = ownPace(u, CIV_SPEED);
}

/** A sidewalk tile (walkable, off the road, next to it) between `lo` and `hi` tiles away. */
export function sidewalkTile(w: World, cx: number, cy: number, lo: number, hi: number): [number, number] | null {
  const m = w.map;
  for (let tries = 0; tries < 10; tries++) {
    const r = lo + nextInt(w.rng, hi - lo + 1);
    const side = nextInt(w.rng, 4);
    const k = nextInt(w.rng, 2 * r + 1) - r;
    let x = side === 0 ? cx + r : side === 1 ? cx - r : cx + k;
    let y = side === 2 ? cy + r : side === 3 ? cy - r : cy + k;
    if (x < 1 || y < 1 || x >= m.w - 1 || y >= m.h - 1) continue;
    // slide onto the nearest sidewalk across the street grid
    for (let s = 0; s < 4 && isRoad(x, y, m); s++) {
      if (x % ROAD_PERIOD < ROAD_WIDTH) x += ROAD_WIDTH - (x % ROAD_PERIOD);
      if (y % ROAD_PERIOD < ROAD_WIDTH) y += ROAD_WIDTH - (y % ROAD_PERIOD);
    }
    if (x >= m.w - 1 || y >= m.h - 1 || isRoad(x, y, m) || isBlocked(m, x, y)) continue;
    if (!isRoad(x - 1, y, m) && !isRoad(x + 1, y, m) && !isRoad(x, y - 1, m) && !isRoad(x, y + 1, m)) continue;
    return [x, y];
  }
  return null;
}

/** Bodies, burning cars and fresh wrecks draw a ring of onlookers. */
export function gawkers(w: World): void {
  const C = CROWD;
  if (!C.every || w.tick % C.every !== 0) return;
  const m = w.map;
  const sights: [number, number, number, number][] = []; // key, x, y, chance
  for (const u of w.units) {
    if (u.hp > 0 || u.ride) continue;
    sights.push([u.id, u.x, u.y, u.tended ? C.coveredChance : C.chance]);
  }
  for (const v of w.vehicles) {
    if (v.burn || (v.wreck && w.tick - v.wreckAt < C.wreckFor)) sights.push([-v.id, v.x, v.y, C.chance]);
  }
  if (!sights.length) return;
  const count = new Map<number, number>();
  for (const u of w.units) if (u.gawk && u.hp > 0) count.set(u.gawk, (count.get(u.gawk) ?? 0) + 1);
  for (const u of w.units) {
    if (u.kind !== CIVILIAN || u.job || u.hp <= 0 || u.mood !== CALM || u.react || u.gawk) continue;
    if (w.tick - u.gawkAt < C.again) continue;
    for (const [key, x, y, chance] of sights) {
      if ((count.get(key) ?? 0) >= C.cap) continue;
      const d = dist(u.x, u.y, x, y);
      if (d > C.see || d < C.near) continue;
      if (mix(Math.imul(key, 40503) + Math.imul(u.id, 977) + w.tick) % 100 >= chance) continue;
      if (!tileLine(m, tileOf(u.x), tileOf(u.y), tileOf(x), tileOf(y))) continue;
      // a spot on the ring, on their side of it, spread round by who they are
      let [dx, dy] = normalize(u.x - x, u.y - y);
      const turn = (mix(u.id) % 9) - 4; // a few steps either way round
      const [px, py] = [dx - idiv(dy * turn, 8), dy + idiv(dx * turn, 8)];
      [dx, dy] = normalize(px, py);
      const r = C.near + (mix(u.id + key) % (C.far - C.near + 1));
      u.gawk = key;
      u.gawkAt = w.tick;
      u.mood = CURIOUS;
      u.react = 1;
      u.rx = clampToMap(w, x + idiv(dx * r, ONE), m.w * TILE);
      u.ry = clampToMap(w, y + idiv(dy * r, ONE), m.h * TILE);
      u.goalFx = -dx;
      u.goalFy = -dy;
      count.set(key, (count.get(key) ?? 0) + 1);
      break;
    }
  }
}

export function moodSpeed(mood: number): number {
  if (mood === FLEEING) return CIV_RUN;
  if (mood === CURIOUS) return idiv(CIV_SPEED * 13, 10);
  return CIV_SPEED;
}

/** Make an event happen now. `report` false: nobody calls the police (their own shots). */
export function addEvent(w: World, kind: number, x: number, y: number, report = true): Incident | null {
  const k = EVENT_KINDS[kind];
  if (!k) return null;
  const id = w.nextIncident++;
  const h = mix(Math.imul(id, 2654435761) ^ w.opts.seed);
  const inc: Incident = {
    id,
    tick: w.tick,
    kind,
    x,
    y,
    life: k.life,
    seen: 0,
    heard: 0,
    ex: x + ((h & 1023) - 512) * 16,
    ey: y + (((h >>> 10) & 1023) - 512) * 16,
  };
  senseIncident(w, inc);
  w.incidents.push(inc);
  reactCrowd(w, inc, k);
  hostilesHear(w, inc, k);
  if (k.police && report && w.opts.police) reportTrouble(w, x, y);
  return inc;
}

export function senseIncident(w: World, inc: Incident): void {
  const m = w.map;
  const k = EVENT_KINDS[inc.kind];
  const tx = tileOf(inc.x);
  const ty = tileOf(inc.y);
  if (w.vision.vis[ty * m.w + tx]) inc.seen = 1;
  inc.heard = 0;
  for (const u of w.units) {
    if (u.kind === AGENT && u.hp > 0 && dist(u.x, u.y, inc.x, inc.y) <= k.hear) {
      inc.heard = 1;
      break;
    }
  }
}

export function reactCrowd(w: World, inc: Incident, k: EventKind): void {
  const m = w.map;
  const etx = tileOf(inc.x);
  const ety = tileOf(inc.y);
  const maxX = m.w * TILE;
  const maxY = m.h * TILE;
  for (const u of w.units) {
    if (u.kind !== CIVILIAN || u.job || u.hp <= 0) continue;
    const d = dist(u.x, u.y, inc.x, inc.y);
    if (d > k.hear) continue;
    const los = d <= VIEW_MM && tileLine(m, tileOf(u.x), tileOf(u.y), etx, ety);
    const roll = mix(Math.imul(inc.id, 31) + u.id) % 100;
    let [dx, dy] = normalize(u.x - inc.x, u.y - inc.y);
    if (d === 0) [dx, dy] = (roll & 1) ? [ONE, 0] : [0, ONE];
    let mood = CALM;
    let reach = 0;
    if (k.fear > 0 && d < k.fear && (los || d * 2 < k.fear)) {
      // close and seen (or very close): run
      mood = FLEEING;
      reach = k.fear + 15000 + (roll % 8) * 1000;
    } else if (u.mood === FLEEING) {
      continue;
    } else if (roll < k.curiosity && d > k.watch + 3000) {
      // far enough to feel safe: come and look
      mood = CURIOUS;
      reach = k.watch + (roll % 6) * 1000;
    } else if (k.fear > 0 && d < k.fear * 2 && los) {
      // seen at a distance: back off quietly
      mood = CAUTIOUS;
      reach = k.fear * 2 + 5000;
    } else continue;
    // onlookers spread out sideways so they don't stack on one tile
    const side = mood === CURIOUS ? ((roll * 7) % 11) - 5 : 0;
    const tx = inc.x + idiv(dx * reach, ONE) + idiv(-dy * side * 1500, ONE);
    const ty = inc.y + idiv(dy * reach, ONE) + idiv(dx * side * 1500, ONE);
    u.mood = mood;
    u.react = 1;
    u.gawk = 0;
    u.rx = clampToMap(w, tx, maxX);
    u.ry = clampToMap(w, ty, maxY);
    // onlookers turn to face what they came to see
    u.goalFx = mood === CURIOUS ? -dx : 0;
    u.goalFy = mood === CURIOUS ? -dy : 0;
  }
}

export function updateIncidents(w: World): void {
  w.incidents = w.incidents.filter((e) => w.tick - e.tick < e.life);
  if (!w.opts.incidents) return;
  if (w.tick % INCIDENT_EVERY === 150) {
    const m = w.map;
    const kind = nextInt(w.rng, EVENT_KINDS.length);
    const t = randomWalkableTile(w, m.w >> 1, m.h >> 1, (m.w >> 1) - 4);
    if (t) addEvent(w, kind, tileCenter(t[0]), tileCenter(t[1]));
  }
}

// ---------------------------------------------------------------- combat
