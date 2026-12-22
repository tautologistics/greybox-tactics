// SPDX-License-Identifier: Apache-2.0
// Civilians and incidents: everyday walking, reacting to gunfire and
// explosions they see or hear (fleeing, backing off, gathering to look), and
// the events (gunfire, alarms, sirens) that drive those reactions.

import { CIV_HABITS, CROWD } from '#theme/content/crowd.ts';
import { EVENT_KINDS, type EventKind, INCIDENT_FIRST } from '#theme/content/events.ts';
import { VIEW_MM, hostilesHear } from './awareness.ts';
import { ROAD_PERIOD, ROAD_WIDTH, TILE, isBlocked, isRoad, tileCenter, tileOf } from './map.ts';
import { ONE, dist, idiv, normalize } from './math.ts';
import { clampToMap, hashInt, ownPace, routeUnit } from './movement.ts';
import { reportTrouble } from './police.ts';
import { nextInt } from './rng.ts';
import { randomWalkableTile } from './spawning.ts';
import { CIV_PATHS_PER_TICK, INCIDENT_EVERY, REACT_PATHS_PER_TICK } from './tick.ts';
import { AGENT, CALM, CAUTIOUS, CIVILIAN, CIV_RUN, CIV_SPEED, CURIOUS, FLEEING, type Unit } from './unit.ts';
import { tileLine } from './vision.ts';
import { wardThink } from './mission.ts';
import type { Incident, World } from './worldState.ts';

export function civilianThink(world: World, unit: Unit): void {
  if (unit.job) return; // fire crews and paramedics answer to their call (see emsStep)
  // someone in the squad's charge keeps with it (mission.ts)
  if (unit.ward) return wardThink(world, unit);
  if (unit.react) {
    // reactions get a bigger path budget than idle wandering
    if (world.stats.pathsThisTick >= CIV_PATHS_PER_TICK + REACT_PATHS_PER_TICK) return;
    unit.react = 0;
    unit.repaths = 0;
    unit.idle = 0;
    if (routeUnit(world, unit, unit.rx, unit.ry)) unit.speed = unit.gawk && unit.mood === CURIOUS ? ownPace(unit, CIV_SPEED) : ownPace(unit, moodSpeed(unit.mood));
    else {
      unit.mood = CALM;
      unit.gawk = 0;
    }
    return;
  }
  if (unit.moving) return;
  if (unit.mood !== CALM) {
    // got where the reaction was taking them: linger, onlookers longest
    unit.idle = unit.gawk ? CROWD.stay + nextInt(world.rng, CROWD.stayMore + 1) : unit.mood === CURIOUS ? CIV_HABITS.lookTime.least + nextInt(world.rng, CIV_HABITS.lookTime.spread) : CIV_HABITS.fleeTime.least + nextInt(world.rng, CIV_HABITS.fleeTime.spread);
    unit.mood = CALM;
    return;
  }
  if (unit.idle > 0) {
    unit.idle--;
    return;
  }
  if (world.stats.pathsThisTick >= CIV_PATHS_PER_TICK) return;
  // errands down the street on the sidewalk, or a short stroll; then a pause
  const errand = hashInt(Math.imul(unit.id, 977) + world.tick) % 100 < CROWD.errand;
  const tile = errand ? sidewalkTile(world, tileOf(unit.x), tileOf(unit.y), CROWD.errandMin, CROWD.errandMax) : randomWalkableTile(world, tileOf(unit.x), tileOf(unit.y), CROWD.stroll);
  unit.idle = CROWD.pause + nextInt(world.rng, CROWD.pauseMore + 1);
  if (!tile) return;
  unit.gawk = 0;
  unit.goalFx = 0;
  unit.goalFy = 0;
  unit.repaths = 0;
  if (routeUnit(world, unit, tileCenter(tile[0]), tileCenter(tile[1]))) unit.speed = ownPace(unit, CIV_SPEED);
}

/** A sidewalk tile (walkable, off the road, next to it) between `lo` and `hi` tiles away. */
export function sidewalkTile(world: World, cx: number, cy: number, lo: number, hi: number): [number, number] | null {
  const map = world.map;
  for (let tries = 0; tries < 10; tries++) {
    const reach = lo + nextInt(world.rng, hi - lo + 1);
    const side = nextInt(world.rng, 4);
    const offset = nextInt(world.rng, 2 * reach + 1) - reach;
    let x = side === 0 ? cx + reach : side === 1 ? cx - reach : cx + offset;
    let y = side === 2 ? cy + reach : side === 3 ? cy - reach : cy + offset;
    if (x < 1 || y < 1 || x >= map.w - 1 || y >= map.h - 1) continue;
    // slide onto the nearest sidewalk across the street grid
    for (let step = 0; step < 4 && isRoad(x, y, map); step++) {
      if (x % ROAD_PERIOD < ROAD_WIDTH) x += ROAD_WIDTH - (x % ROAD_PERIOD);
      if (y % ROAD_PERIOD < ROAD_WIDTH) y += ROAD_WIDTH - (y % ROAD_PERIOD);
    }
    if (x >= map.w - 1 || y >= map.h - 1 || isRoad(x, y, map) || isBlocked(map, x, y)) continue;
    if (!isRoad(x - 1, y, map) && !isRoad(x + 1, y, map) && !isRoad(x, y - 1, map) && !isRoad(x, y + 1, map)) continue;
    return [x, y];
  }
  return null;
}

/** Bodies, burning cars and fresh wrecks draw a ring of onlookers. */
export function gawkers(world: World): void {
  if (!CROWD.every || world.tick % CROWD.every !== 0) return;
  const map = world.map;
  const sights: [number, number, number, number][] = []; // key, x, y, chance
  for (const unit of world.units) {
    if (unit.hp > 0 || unit.ride) continue;
    sights.push([unit.id, unit.x, unit.y, unit.tended ? CROWD.coveredChance : CROWD.chance]);
  }
  for (const car of world.vehicles) {
    if (car.burn || (car.wreck && world.tick - car.wreckAt < CROWD.wreckFor)) sights.push([-car.id, car.x, car.y, CROWD.chance]);
  }
  if (!sights.length) return;
  const count = new Map<number, number>();
  for (const unit of world.units) if (unit.gawk && unit.hp > 0) count.set(unit.gawk, (count.get(unit.gawk) ?? 0) + 1);
  for (const unit of world.units) {
    if (unit.kind !== CIVILIAN || unit.job || unit.ward || unit.hp <= 0 || unit.mood !== CALM || unit.react || unit.gawk) continue;
    if (world.tick - unit.gawkAt < CROWD.again) continue;
    for (const [key, x, y, chance] of sights) {
      if ((count.get(key) ?? 0) >= CROWD.cap) continue;
      const distance = dist(unit.x, unit.y, x, y);
      if (distance > CROWD.see || distance < CROWD.near) continue;
      if (hashInt(Math.imul(key, 40503) + Math.imul(unit.id, 977) + world.tick) % 100 >= chance) continue;
      if (!tileLine(map, tileOf(unit.x), tileOf(unit.y), tileOf(x), tileOf(y))) continue;
      // a spot on the ring, on their side of it, spread round by who they are
      let [dx, dy] = normalize(unit.x - x, unit.y - y);
      const turn = (hashInt(unit.id) % 9) - 4; // a few steps either way round
      const [px, py] = [dx - idiv(dy * turn, 8), dy + idiv(dx * turn, 8)];
      [dx, dy] = normalize(px, py);
      const radius = CROWD.near + (hashInt(unit.id + key) % (CROWD.far - CROWD.near + 1));
      unit.gawk = key;
      unit.gawkAt = world.tick;
      unit.mood = CURIOUS;
      unit.react = 1;
      unit.rx = clampToMap(world, x + idiv(dx * radius, ONE), map.w * TILE);
      unit.ry = clampToMap(world, y + idiv(dy * radius, ONE), map.h * TILE);
      unit.goalFx = -dx;
      unit.goalFy = -dy;
      count.set(key, (count.get(key) ?? 0) + 1);
      break;
    }
  }
}

export function moodSpeed(mood: number): number {
  if (mood === FLEEING) return CIV_RUN;
  if (mood === CURIOUS) return idiv(CIV_SPEED * CIV_HABITS.curiousPct, 100);
  return CIV_SPEED;
}

/** Make an event happen now. `report` false: nobody calls the police (their own shots). */
export function addEvent(world: World, kind: number, x: number, y: number, report = true): Incident | null {
  const kindInfo = EVENT_KINDS[kind];
  if (!kindInfo) return null;
  const id = world.nextIncident++;
  const hash = hashInt(Math.imul(id, 2654435761) ^ world.opts.seed);
  const inc: Incident = {
    id,
    tick: world.tick,
    kind,
    x,
    y,
    life: kindInfo.life,
    seen: 0,
    heard: 0,
    ex: x + ((hash & 1023) - 512) * CIV_HABITS.eventFuzz,
    ey: y + (((hash >>> 10) & 1023) - 512) * CIV_HABITS.eventFuzz,
  };
  senseIncident(world, inc);
  world.incidents.push(inc);
  reactCrowd(world, inc, kindInfo);
  hostilesHear(world, inc, kindInfo);
  if (kindInfo.police && report && world.opts.police) reportTrouble(world, x, y, kindInfo.hear);
  return inc;
}

export function senseIncident(world: World, inc: Incident): void {
  const map = world.map;
  const kind = EVENT_KINDS[inc.kind];
  const tx = tileOf(inc.x);
  const ty = tileOf(inc.y);
  if (world.vision.vis[ty * map.w + tx]) inc.seen = 1;
  inc.heard = 0;
  for (const unit of world.units) {
    if (unit.kind === AGENT && unit.hp > 0 && dist(unit.x, unit.y, inc.x, inc.y) <= kind.hear) {
      inc.heard = 1;
      break;
    }
  }
}

export function reactCrowd(world: World, inc: Incident, kind: EventKind): void {
  const map = world.map;
  const etx = tileOf(inc.x);
  const ety = tileOf(inc.y);
  const maxX = map.w * TILE;
  const maxY = map.h * TILE;
  for (const unit of world.units) {
    if (unit.kind !== CIVILIAN || unit.job || unit.ward || unit.hp <= 0) continue;
    const distance = dist(unit.x, unit.y, inc.x, inc.y);
    if (distance > kind.hear) continue;
    const los = distance <= VIEW_MM && tileLine(map, tileOf(unit.x), tileOf(unit.y), etx, ety);
    const roll = hashInt(Math.imul(inc.id, 31) + unit.id) % 100;
    let [dx, dy] = normalize(unit.x - inc.x, unit.y - inc.y);
    if (distance === 0) [dx, dy] = (roll & 1) ? [ONE, 0] : [0, ONE];
    let mood = CALM;
    let reach = 0;
    if (kind.fear > 0 && distance < kind.fear && (los || distance * 2 < kind.fear)) {
      // close and seen (or very close): run
      mood = FLEEING;
      reach = kind.fear + CIV_HABITS.fleeBeyond + (roll % CIV_HABITS.fleeSteps) * CIV_HABITS.step;
    } else if (unit.mood === FLEEING) {
      continue;
    } else if (roll < kind.curiosity && distance > kind.watch + CIV_HABITS.watchMargin) {
      // far enough to feel safe: come and look
      mood = CURIOUS;
      reach = kind.watch + (roll % CIV_HABITS.lookSteps) * CIV_HABITS.step;
    } else if (kind.fear > 0 && distance < kind.fear * 2 && los) {
      // seen at a distance: back off quietly
      mood = CAUTIOUS;
      reach = kind.fear * 2 + CIV_HABITS.backOff;
    } else continue;
    // onlookers spread out sideways so they don't stack on one tile
    const side = mood === CURIOUS ? ((roll * 7) % 11) - 5 : 0;
    const tx = inc.x + idiv(dx * reach, ONE) + idiv(-dy * side * CIV_HABITS.sideStep, ONE);
    const ty = inc.y + idiv(dy * reach, ONE) + idiv(dx * side * CIV_HABITS.sideStep, ONE);
    unit.mood = mood;
    unit.react = 1;
    unit.gawk = 0;
    unit.rx = clampToMap(world, tx, maxX);
    unit.ry = clampToMap(world, ty, maxY);
    // onlookers turn to face what they came to see
    unit.goalFx = mood === CURIOUS ? -dx : 0;
    unit.goalFy = mood === CURIOUS ? -dy : 0;
  }
}

export function updateIncidents(world: World): void {
  world.incidents = world.incidents.filter((incident) => world.tick - incident.tick < incident.life);
  if (!world.opts.incidents) return;
  if (world.tick % INCIDENT_EVERY === INCIDENT_FIRST) {
    const map = world.map;
    const kind = nextInt(world.rng, EVENT_KINDS.length);
    const tile = randomWalkableTile(world, map.w >> 1, map.h >> 1, (map.w >> 1) - 4);
    if (tile) addEvent(world, kind, tileCenter(tile[0]), tileCenter(tile[1]));
  }
}
