// SPDX-License-Identifier: Apache-2.0
// Take cover: the player's order for the selected agents to each find their own spot
// nearby that shields them from the enemies the squad knows about while still letting them
// shoot back, without two of them heading for the same spot.

import { TAKE_COVER } from '#theme/content/combat.ts';
import type { CoverCmd } from './commands.ts';
import { coverAgainst } from './cover.ts';
import { fireLine, isEnemy } from './lineOfFire.ts';
import { longestReach } from './loadout.ts';
import { TILE, isBlocked, tileCenter, tileOf } from './map.ts';
import { dist, normalize } from './math.ts';
import { legSpeed, routeUnit } from './movement.ts';
import { pathLength } from './path.ts';
import { stopHere } from './riding.ts';
import { unitById } from './spawning.ts';
import { AGENT, CIVILIAN, setPost, type Unit } from './unit.ts';
import type { World } from './worldState.ts';

/** Directions used to rate a spot when no enemy is known: the eight around it, far off. */
const AROUND = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

/** An enemy the squad knows about: in sight of the squad now, or shooting at an agent. */
function knownThreats(world: World, agent: Unit): Unit[] {
  const map = world.map;
  const reach = TAKE_COVER.threatReach * TILE;
  const found: { unit: Unit; d: number }[] = [];
  for (const other of world.units) {
    if (other.hp <= 0 || other === agent || !isEnemy(world, agent, other)) continue;
    const d = dist(agent.x, agent.y, other.x, other.y);
    if (d > reach) continue;
    const tx = tileOf(other.x);
    const ty = tileOf(other.y);
    const inSight = tx >= 0 && ty >= 0 && tx < map.w && ty < map.h && world.vision.vis[ty * map.w + tx] === 1;
    const shootingUs = other.target > 0 && unitById(world, other.target)?.kind === AGENT;
    if (inSight || shootingUs) found.push({ unit: other, d });
  }
  // nearest first, ties by id, so the same world always weighs the same enemies
  found.sort((a, b) => a.d - b.d || a.unit.id - b.unit.id);
  return found.slice(0, TAKE_COVER.maxThreats).map((f) => f.unit);
}

/** Whether tile (x, y) is closer than keepOff to a weighed enemy, and closer to it than the agent
 *  is now: such a spot is never picked, so nobody runs up beside an enemy to take cover. */
function besideThreat(agent: Unit, x: number, y: number, threats: Unit[]): boolean {
  const cx = tileCenter(x);
  const cy = tileCenter(y);
  for (const threat of threats) {
    const there = dist(cx, cy, threat.x, threat.y);
    if (there < TAKE_COVER.keepOff * TILE && there < dist(agent.x, agent.y, threat.x, threat.y)) return true;
  }
  return false;
}

/** How good tile (x, y) is for this agent: cover and shots against each threat, less the walk,
 *  and weighted heavily away from the threats: a spot nearer them than the agent is now loses
 *  much more per tile than one further off gains. */
function rateSpot(world: World, agent: Unit, x: number, y: number, threats: Unit[], range: number): number {
  const map = world.map;
  const walk = Math.max(Math.abs(x - tileOf(agent.x)), Math.abs(y - tileOf(agent.y)));
  let score = -walk * TAKE_COVER.perTile;
  if (threats.length === 0) {
    // nobody known yet: the spot with the most sides shielded
    for (const [dx, dy] of AROUND) score += coverAgainst(map, x, y, x + dx * 8, y + dy * 8) * TAKE_COVER.cover;
    return score;
  }
  const cx = tileCenter(x);
  const cy = tileCenter(y);
  // how much nearer (negative) or further (positive) the spot is from the threats, averaged, in mm
  let further = 0;
  for (const threat of threats) further += dist(cx, cy, threat.x, threat.y) - dist(agent.x, agent.y, threat.x, threat.y);
  further = Math.trunc(further / threats.length);
  score += Math.trunc((further * (further < 0 ? TAKE_COVER.closer : TAKE_COVER.away)) / TILE);
  for (const threat of threats) {
    const sx = tileOf(threat.x);
    const sy = tileOf(threat.y);
    const cover = threat.layer ? 0 : coverAgainst(map, x, y, sx, sy);
    const clear = fireLine(map, x, y, sx, sy);
    score += cover * TAKE_COVER.cover;
    if (cover === 0 && clear) score -= TAKE_COVER.exposed;
    if (clear && dist(cx, cy, threat.x, threat.y) <= range) score += TAKE_COVER.shot;
  }
  return score;
}

/** Another fighter (not one of this order's agents) stands on or is heading for the spot. */
function heldByOther(world: World, ids: Set<number>, x: number, y: number): boolean {
  for (const other of world.units) {
    if (ids.has(other.id) || other.hp <= 0 || other.kind === CIVILIAN) continue;
    if (dist(other.x, other.y, x, y) < TAKE_COVER.held) return true;
    if (other.moving && dist(other.goalX, other.goalY, x, y) < TAKE_COVER.held) return true;
  }
  return false;
}

/** Send one agent to the best free spot; returns the tile it took, or null if it stayed. */
function sendToCover(world: World, agent: Unit, ids: Set<number>, claimed: number[][]): number[] | null {
  const map = world.map;
  const ux = tileOf(agent.x);
  const uy = tileOf(agent.y);
  const threats = knownThreats(world, agent);
  const range = longestReach(agent);
  const spots: { x: number; y: number; score: number }[] = [];
  for (let dy = -TAKE_COVER.reach; dy <= TAKE_COVER.reach; dy++) {
    for (let dx = -TAKE_COVER.reach; dx <= TAKE_COVER.reach; dx++) {
      const x = ux + dx;
      const y = uy + dy;
      if (x < 0 || y < 0 || x >= map.w || y >= map.h || isBlocked(map, x, y)) continue;
      if (claimed.some(([cx, cy]) => Math.max(Math.abs(cx - x), Math.abs(cy - y)) < TAKE_COVER.apart)) continue;
      if (heldByOther(world, ids, tileCenter(x), tileCenter(y))) continue;
      if (besideThreat(agent, x, y, threats)) continue;
      spots.push({ x, y, score: rateSpot(world, agent, x, y, threats, range) });
    }
  }
  // best first; ties go to the nearer tile, then to the lower row and column
  spots.sort((a, b) => b.score - a.score || Math.abs(a.x - ux) + Math.abs(a.y - uy) - (Math.abs(b.x - ux) + Math.abs(b.y - uy)) || a.y - b.y || a.x - b.x);
  // face the nearest known enemy once there
  const facing = threats[0];
  for (const spot of spots.slice(0, TAKE_COVER.tries)) {
    const gx = tileCenter(spot.x);
    const gy = tileCenter(spot.y);
    agent.order = 0;
    agent.chasing = 0;
    agent.pace = 0;
    agent.focus = 0;
    agent.duty = 0;
    agent.repaths = 0;
    if (agent.hold === 2) agent.hold = 0;
    const [fx, fy] = facing && (facing.x !== gx || facing.y !== gy) ? normalize(facing.x - gx, facing.y - gy) : [0, 0];
    agent.goalFx = fx;
    agent.goalFy = fy;
    if (spot.x === ux && spot.y === uy) {
      // already the best spot: stay, and make it the agent's post
      stopHere(agent);
      setPost(agent, agent.x, agent.y);
      return [spot.x, spot.y];
    }
    if (!routeUnit(world, agent, gx, gy)) continue;
    if (pathLength(agent.x, agent.y, agent.path) > TAKE_COVER.maxPath * TILE) {
      stopHere(agent);
      continue;
    }
    // run there
    agent.legs[4] = 1;
    agent.speed = legSpeed(agent);
    setPost(agent, gx, gy);
    return [spot.x, spot.y];
  }
  return null;
}

/** The take-cover order: each agent in turn (lowest id first) takes the best spot left. */
export function applyTakeCover(world: World, command: CoverCmd): void {
  const ids = new Set(command.ids);
  const claimed: number[][] = [];
  for (const id of [...command.ids].sort((a, b) => a - b)) {
    const agent = unitById(world, id);
    // on a roof or in a car there is no ground spot to pick
    if (!agent || agent.kind !== AGENT || agent.hp <= 0 || agent.ride || agent.layer) continue;
    const took = sendToCover(world, agent, ids, claimed);
    if (took) claimed.push(took);
  }
}
