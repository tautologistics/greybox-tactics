// SPDX-License-Identifier: Apache-2.0
// Police: how trouble gets reported, the squad's wanted level, dispatching
// squads to a scene, holding a cordon, hunting wanted agents, and leaving once
// it is quiet.

import { AWARE, GANG, PACE, POLICE_AWARE, POLICE_HABITS, POLICE_CROWD, POLICE_HEAT, POLICE_RESPONSE, STANCES } from '#theme/content/combat.ts';
import { EVENT_KINDS } from '#theme/content/events.ts';
import { PAINT_POLICE, VEHICLE } from '#theme/content/vehicles.ts';
import { alertGroup, heatOf } from './awareness.ts';
import { addEvent } from './civilians.ts';
import { COVERT, rushIn, seekCover } from './cover.ts';
import { crewCar } from './emergency.ts';
import { chasePoint, gangFighting, isLeader, suspiciousThink } from './gangs.ts';
import { canHit, clearLine } from './lineOfFire.ts';
import { TILE, isBlocked, isRoad, tileCenter, tileOf } from './map.ts';
import { ONE, dist, idiv, normalize } from './math.ts';
import { applyMove, clampToMap, hashInt } from './movement.ts';
import { stopHere, trainArrival, unloadCar } from './riding.ts';
import { nextInt } from './rng.ts';
import { addUnit, randomWalkableTile, unitById } from './spawning.ts';
import { AGENT, AGENT_SPEED, CAUTIOUS, CIVILIAN, FLEEING, HOSTILE, ONCE_A_SECOND, POLICE, type Unit, typeOf } from './unit.ts';

import { DRIVEN, PARKED, arrivalCar, unstamp, CAR_POLICE } from './vehicle.ts';
import type { PoliceSquad, World } from './worldState.ts';
import { charges, holdsBack, pinned } from './nerve.ts';

/** How many random tiles the arrival and scene searches try (work budgets, engine). */
const POLICE_TRIES = { arrival: 48, scene: 16 };
/** An officer on foot looks every this many ticks (staggered by id), and a squad's meter is fed at
 *  most this often: the officers' look rate, like VISION_EVERY (engine). */
const POLICE_LOOK_EVERY = 4;

/** Who police take for armed and dangerous: anyone wanted, and when told to shoot on sight, every agent and gang member. */
export function wantedBy(world: World, agent: Unit): boolean {
  return agent.wanted > world.tick || (world.posture[1] === 2 && (agent.kind === AGENT || agent.kind === HOSTILE));
}

/** Who police and that unit fight: anyone wanted, and gang members in a fight
 *  (shooting at someone), who fight police back, unless the police are corrupt.
 *  A gang member who is only alerted (gone to look at a noise, or running) is
 *  no threat (Chris, 2026-12-16: "Just their mere presence, even if they're
 *  running, isn't a threat per se"). */
export function policeFoe(world: World, suspect: Unit): boolean {
  if (suspect.kind === HOSTILE) return !world.opts.corrupt && (gangShooting(world, suspect) || wantedBy(world, suspect));
  // corrupt police side with a gang against the agents it's fighting
  return wantedBy(world, suspect) || (world.opts.corrupt && suspect.kind === AGENT && gangFighting(world, suspect));
}

/** This gang member is shooting at someone: alerted with a living target. */
export function gangShooting(world: World, member: Unit): boolean {
  if (!member.alert || !member.target) return false;
  const aim = unitById(world, member.target);
  return !!aim && aim.hp > 0;
}

/** A police squad knows this agent by sight: its meter is at AWARE.know or above
 *  (seen while wanted, or watched too long with guns showing). */
export function policeKnows(world: World, group: number, agent: Unit): boolean {
  if (agent.kind !== AGENT || world.posture[1] === 0) return false;
  const heat = world.heat.find((heat) => heat.group === group);
  return !!heat && heat.meter >= AWARE.know;
}

/**
 * An officer busy at a scene (not hunting anyone, and its squad not suspicious
 * of an agent) watches the scene, not the faces around it (Chris, 2026-12-14:
 * investigating an event is "kind of like tunnel vision").
 */
export function policeDistracted(world: World, officer: Unit): boolean {
  if (officer.alert) return false;
  const sq = world.squads.find((squad) => squad.group === officer.group);
  if (!sq || sq.leaving) return false;
  const heat = world.heat.find((entry) => entry.group === officer.group);
  return !heat || heat.meter < AWARE.suspect;
}

/** How far this officer notices someone: its sight, the agent's stance, and
 *  whether it's distracted. */
export function policeReach(world: World, officer: Unit, other: Unit): number {
  const base = typeOf(POLICE).spot;
  let reach = other.kind === AGENT ? idiv(base * STANCES[other.stance].noticed, 100) : base;
  if (policeDistracted(world, officer)) reach = idiv(reach * POLICE_AWARE.distractedPct, 100);
  return reach;
}

/** The officer recognises this agent from where it stands: the squad knows
 *  the face, and a Covert one is placed only within covertRecognise of the
 *  usual reach. Used for spotting and for choosing whom to shoot. */
export function policeRecognises(world: World, officer: Unit, agent: Unit): boolean {
  if (!policeKnows(world, officer.group, agent)) return false;
  if (agent.stance !== COVERT || policeFoe(world, agent)) return true;
  return dist(officer.x, officer.y, agent.x, agent.y) <= idiv(policeReach(world, officer, agent) * POLICE_AWARE.covertRecognise, 100);
}

/**
 * How many bystanders are in the way of this officer's shot: near the target,
 * or near the line of fire short of it. 100 per calm bystander, a fleeing one
 * counting POLICE_CROWD.fleeingPct.
 */
export function bystandersInWay(world: World, officer: Unit, target: Unit): number {
  const dx = target.x - officer.x;
  const dy = target.y - officer.y;
  const len = Math.max(1, dist(officer.x, officer.y, target.x, target.y));
  let weight = 0;
  for (const other of world.units) {
    if (other.kind !== CIVILIAN || other.hp <= 0 || other.ride) continue;
    let counts = dist(other.x, other.y, target.x, target.y) <= POLICE_CROWD.near;
    if (!counts) {
      const along = idiv((other.x - officer.x) * dx + (other.y - officer.y) * dy, len);
      counts = along > 0 && along < len && Math.abs(idiv((other.x - officer.x) * dy - (other.y - officer.y) * dx, len)) <= POLICE_CROWD.lane;
    }
    if (counts) weight += other.mood === FLEEING ? POLICE_CROWD.fleeingPct : 100;
  }
  return weight;
}

/**
 * An officer ready to shoot holds fire this time for the bystanders in the
 * way: a chance of perPerson percent each, up to maxHold, so a crowd slows
 * police without stopping them. Gangs never hold back like this. The roll is
 * a hash of the tick and the officer, not the shared random stream.
 */
export function policeHoldsFire(world: World, officer: Unit, target: Unit): boolean {
  const weight = bystandersInWay(world, officer, target);
  if (!weight) return false;
  const chance = Math.min(POLICE_CROWD.maxHold, idiv(weight * POLICE_CROWD.perPerson, 100));
  return hashInt(world.tick * 7919 + officer.id) % 100 < chance;
}

/**
 * Someone phoned it in: every squad that hears it (an officer on foot within
 * `hear` times POLICE.hearPct) or is working a scene nearby comes to look and
 * stays longer; if none is on a scene nearby, send one.
 */
export function reportTrouble(world: World, x: number, y: number, hear = 0): void {
  if (world.posture[1] === 0) return;
  const reach = idiv(hear * POLICE_RESPONSE.hearPct, 100);
  let covered = false;
  for (const sq of world.squads) {
    if (sq.leaving) continue;
    const onScene = dist(sq.x, sq.y, x, y) <= POLICE_RESPONSE.scene;
    let hears = onScene;
    let calm = false;
    for (const unit of world.units) {
      if (unit.kind !== POLICE || unit.group !== sq.group || unit.hp <= 0) continue;
      if (!unit.alert) calm = true;
      // inside a car or train the noise is muffled; the squad hears it once out
      if (!hears && !unit.ride && dist(unit.x, unit.y, x, y) <= reach) hears = true;
    }
    if (!hears) continue;
    sq.until = Math.max(sq.until, world.tick + POLICE_RESPONSE.stay);
    if (calm) alertGroup(world, sq.group, x, y);
    if (onScene) covered = true;
  }
  if (covered) return;
  for (const dispatch of world.dispatches) if (dist(dispatch.x, dispatch.y, x, y) <= POLICE_RESPONSE.scene) return;
  callSquad(world, x, y);
}

/** Phone for a squad to (x, y) if the wanted level's limit allows another. */
export function callSquad(world: World, x: number, y: number): boolean {
  if (!world.opts.dispatch) return false;
  const lv = wantedLevel(world);
  const squad = lv >= 2 ? POLICE_HEAT.squad[lv] : POLICE_RESPONSE.squad;
  const max = lv >= 2 ? POLICE_HEAT.max[lv] : POLICE_RESPONSE.max;
  let live = 0;
  for (const unit of world.units) if (unit.kind === POLICE && unit.hp > 0) live++;
  if (live + squad * (world.dispatches.length + 1) > max) return false;
  world.dispatches.push({ due: world.tick + (lv >= 2 ? POLICE_HEAT.delay[lv] : POLICE_RESPONSE.delay), x, y });
  return true;
}

/** The squad's wanted level, 0-4 (always 0 with police off). */
export function wantedLevel(world: World): number {
  if (!world.opts.police) return 0;
  const at = POLICE_HEAT.at;
  let lv = 0;
  for (let i = 1; i < at.length; i++) if (world.wantedPts >= at[i]) lv = i;
  if (lv < 1 && world.units.some((unit) => unit.kind === AGENT && unit.hp > 0 && unit.wanted > world.tick)) lv = 1;
  return Math.min(4, lv);
}

/** An officer on foot can see this unit now. */
export function policeWitness(world: World, unit: Unit): boolean {
  if (!world.opts.police) return false;
  for (const officer of world.units) {
    if (officer.kind !== POLICE || officer.hp <= 0 || officer.ride || officer === unit) continue;
    if (dist(officer.x, officer.y, unit.x, unit.y) <= policeReach(world, officer, unit) && clearLine(world, officer, unit)) return true;
  }
  return false;
}

/**
 * The unit attacked someone (a shot, a grenade, a charge, a run-over). Gangs
 * know a Covert agent who did for a while; police make it wanted only when the
 * attack was on them or their car, or an officer on foot saw it (Chris,
 * 2026-12-16: dial wanted down unless police are fired on). Officers' own
 * attacks never count.
 */
export function noteAttack(world: World, unit: Unit, onPolice: boolean): void {
  if (unit.kind === POLICE) return;
  unit.fired = world.tick + POLICE_RESPONSE.wanted;
  if (onPolice || policeWitness(world, unit)) unit.wanted = world.tick + POLICE_RESPONSE.wanted;
}

/** Add wanted points an agent earned (police on, up to the cap). */
export function addWantedPts(world: World, src: Unit | null, pts: number): void {
  if (!src || src.kind !== AGENT || !world.opts.police || pts <= 0) return;
  world.wantedPts = Math.min(POLICE_HEAT.cap, world.wantedPts + pts);
}

/** Points for an agent's hit (and kill) on a person. */
export function earnWanted(world: World, target: Unit): void {
  let pts = 0;
  if (target.kind === CIVILIAN) pts = POLICE_HEAT.hitCivilian + (target.hp === 0 ? POLICE_HEAT.killCivilian : 0);
  else if (target.kind === POLICE) pts = POLICE_HEAT.hitOfficer + (target.hp === 0 ? POLICE_HEAT.killOfficer : 0);
  else if (target.kind === HOSTILE) pts = POLICE_HEAT.hitGang + (target.hp === 0 ? POLICE_HEAT.killGang : 0);
  world.wantedPts = Math.min(POLICE_HEAT.cap, world.wantedPts + pts);
}

/** Keep the wanted level: note who is wanted, drain points once quiet, send extra squads. */
export function policeHeat(world: World): void {
  if (!world.opts.police) return;
  let hot: Unit | null = null;
  for (const unit of world.units) {
    if (unit.kind !== AGENT || unit.hp <= 0 || unit.wanted <= world.tick) continue;
    if (unit.wanted > world.wantedLast) world.wantedLast = unit.wanted;
    hot ??= unit;
  }
  if (world.wantedPts && world.tick - world.wantedLast > POLICE_HEAT.cool) world.wantedPts = Math.max(0, world.wantedPts - POLICE_HEAT.drain);
  const lv = wantedLevel(world);
  const every = POLICE_HEAT.reinforce[lv] ?? 0;
  if (!every || !hot) {
    world.reinforceAt = 0;
    return;
  }
  if (!world.reinforceAt) world.reinforceAt = world.tick + every;
  if (world.tick < world.reinforceAt) return;
  world.reinforceAt = world.tick + every;
  callSquad(world, hot.x, hot.y);
}

/** Centre of a hostile squad's living members, or null if none are left. */
export function groupCentre(world: World, group: number): [number, number] | null {
  let x = 0;
  let y = 0;
  let count = 0;
  for (const unit of world.units) {
    if (unit.kind !== HOSTILE || unit.group !== group || unit.hp <= 0) continue;
    x += unit.x;
    y += unit.y;
    count++;
  }
  return count ? [idiv(x, count), idiv(y, count)] : null;
}

/** Where the car stops: a road tile some way off, out of the squad's sight if it can be. */
export function arrivalTile(world: World, x: number, y: number): [number, number] | null {
  const map = world.map;
  const lo = idiv(POLICE_RESPONSE.arriveMin, TILE);
  const hi = idiv(POLICE_RESPONSE.arriveMax, TILE);
  const cx = tileOf(x);
  const cy = tileOf(y);
  let fallback: [number, number] | null = null;
  for (let tries = 0; tries < POLICE_TRIES.arrival; tries++) {
    const tx = cx - hi + nextInt(world.rng, hi * 2 + 1);
    const ty = cy - hi + nextInt(world.rng, hi * 2 + 1);
    if (tx < 2 || ty < 2 || tx >= map.w - 2 || ty >= map.h - 2) continue;
    if (!isRoad(tx, ty, map) || isBlocked(map, tx, ty)) continue;
    const distance = dist(tx, ty, cx, cy);
    if (distance < lo || distance > hi) continue;
    if (!world.vision.vis[ty * map.w + tx]) return [tx, ty];
    fallback ??= [tx, ty];
  }
  return fallback ?? randomWalkableTile(world, cx, cy, hi);
}

export function squadIds(world: World, group: number): number[] {
  const ids: number[] = [];
  for (const unit of world.units) if (unit.kind === POLICE && unit.group === group && unit.hp > 0) ids.push(unit.id);
  return ids;
}

export function sendSquad(world: World, group: number, x: number, y: number, speed: number): void {
  const ids = squadIds(world, group);
  for (const id of ids) unitById(world, id)!.maxSpeed = speed;
  if (ids.length) applyMove(world, { t: 'move', ids, x, y, formation: 'wedge', spacing: POLICE_HABITS.spacing, together: true });
}

export function dispatchPolice(world: World): void {
  if (!world.dispatches.length) return;
  for (let i = 0; i < world.dispatches.length; i++) {
    const dispatch = world.dispatches[i];
    if (dispatch.due > world.tick) continue;
    world.dispatches.splice(i--, 1);
    const tile = arrivalTile(world, dispatch.x, dispatch.y);
    if (!tile) continue;
    const group = world.nextGroup++;
    const cx = tileCenter(tile[0]);
    const cy = tileCenter(tile[1]);
    const lv = wantedLevel(world);
    const size = lv >= 2 ? POLICE_HEAT.squad[lv] : POLICE_RESPONSE.squad;
    // by train when one stops near the scene, else by car
    const byTrain = world.opts.arrivals ? trainArrival(world, POLICE, size, group, dispatch.x, dispatch.y) : [];
    const car = world.opts.arrivals && !byTrain.length ? arrivalCar(world, cx, cy, VEHICLE.arriveFrom, CAR_POLICE, PAINT_POLICE) : null;
    const crew = byTrain.length ? byTrain : car ? crewCar(world, car, POLICE, size, group) : [];
    for (let index = 0; index < size; index++) {
      const unit = crew.length ? crew[index] : addUnit(world, POLICE, cx + ((index & 1) * 2 - 1) * POLICE_HABITS.stand + (index >> 2) * POLICE_HABITS.row, cy + (((index >> 1) & 1) * 2 - 1) * POLICE_HABITS.stand);
      unit.group = group;
      if (lv >= 2) {
        // a hotter call brings heavier guns and body armour
        const kit = POLICE_HEAT.kit[lv];
        unit.weapon = kit[index % kit.length];
        unit.inv = [unit.weapon];
        unit.hp = unit.maxHp = unit.maxHp + POLICE_HEAT.armour[lv];
      }
    }
    world.squads.push({ group, x: dispatch.x, y: dispatch.y, until: world.tick + POLICE_RESPONSE.stay + POLICE_HABITS.leave + (car ? POLICE_HABITS.leaveCar : byTrain.length ? POLICE_HABITS.leaveTrain : 0), exitX: cx, exitY: cy, leaving: 0 });
    if (crew.length) continue; // the car or train brings them; they get out and go to the scene
    const siren = EVENT_KINDS.findIndex((kind) => !kind.police && kind.id === 'siren');
    if (siren >= 0) addEvent(world, siren, cx, cy);
    sendSquad(world, group, dispatch.x, dispatch.y, AGENT_SPEED);
  }
}

/** The nearest wanted unit this officer can see, or agent the squad knows by sight. */
export function spotWanted(world: World, unit: Unit): Unit | null {
  if (world.posture[1] === 0) return null;
  let best: Unit | null = null;
  let bd = Infinity;
  for (const agent of world.units) {
    if (agent.hp <= 0 || agent.kind === POLICE || agent.kind === CIVILIAN) continue;
    const foe = policeFoe(world, agent);
    if (!foe && !policeKnows(world, unit.group, agent)) continue;
    const distance = dist(unit.x, unit.y, agent.x, agent.y);
    let reach = policeReach(world, unit, agent);
    // a Covert agent they only remember is recognised only up close
    if (!foe && agent.kind === AGENT && agent.stance === COVERT) reach = idiv(reach * POLICE_AWARE.covertRecognise, 100);
    if (distance >= bd || distance > reach || !clearLine(world, unit, agent)) continue;
    best = agent;
    bd = distance;
  }
  return best;
}

/** A walkable tile a few metres from a scene, for officers looking round. */
export function sceneTile(world: World, x: number, y: number): [number, number] | null {
  const map = world.map;
  const cx = tileOf(x);
  const cy = tileOf(y);
  const far = POLICE_HABITS.sceneFar;
  for (let tries = 0; tries < POLICE_TRIES.scene; tries++) {
    const tx = cx - far + nextInt(world.rng, 2 * far + 1);
    const ty = cy - far + nextInt(world.rng, 2 * far + 1);
    if (tx < 2 || ty < 2 || tx >= map.w - 2 || ty >= map.h - 2 || isBlocked(map, tx, ty)) continue;
    const distance = dist(tx, ty, cx, cy);
    if (distance >= POLICE_HABITS.sceneNear && distance <= far) return [tx, ty];
  }
  return null;
}

/** An officer near the scene moves bystanders back behind the cordon. */
export function clearScene(world: World, unit: Unit, sq: PoliceSquad): void {
  if (dist(unit.x, unit.y, sq.x, sq.y) > POLICE_RESPONSE.cordon + POLICE_RESPONSE.clearReach) return;
  const maxX = world.map.w * TILE;
  const maxY = world.map.h * TILE;
  for (const other of world.units) {
    if (other.kind !== CIVILIAN || other.job || other.mood === FLEEING || other.react) continue;
    const distance = dist(other.x, other.y, sq.x, sq.y);
    if (distance >= POLICE_RESPONSE.cordon || dist(other.x, other.y, unit.x, unit.y) > POLICE_RESPONSE.clearReach) continue;
    // already walking out past the line
    if (other.moving && dist(other.goalX, other.goalY, sq.x, sq.y) >= POLICE_RESPONSE.cordon) continue;
    const roll = hashInt(Math.imul(sq.group, 97) + other.id) % 100;
    let [dx, dy] = normalize(other.x - sq.x, other.y - sq.y);
    if (distance === 0) [dx, dy] = roll & 1 ? [ONE, 0] : [0, ONE];
    const reach = POLICE_RESPONSE.cordon + POLICE_HABITS.clearBeyond + (roll % POLICE_HABITS.clearSteps) * POLICE_HABITS.clearStep;
    other.mood = CAUTIOUS;
    other.react = 1;
    other.gawk = 0;
    other.rx = clampToMap(world, sq.x + idiv(dx * reach, ONE), maxX);
    other.ry = clampToMap(world, sq.y + idiv(dy * reach, ONE), maxY);
    other.goalFx = -dx;
    other.goalFy = -dy;
  }
}

/** The squad drives off: living officers leave the map; the fallen stay. */
export function despawnSquad(world: World, sq: PoliceSquad): void {
  world.units = world.units.filter((unit) => !(unit.kind === POLICE && unit.group === sq.group && unit.hp > 0));
  // their car drives off with them, unless it's been shot up
  const car = world.vehicles.find((otherCar) => otherCar.role === CAR_POLICE && otherCar.group === sq.group && !otherCar.burn && !otherCar.wreck && !otherCar.riders.length);
  if (car) {
    if (car.mode === PARKED) unstamp(world, car);
    world.vehicles = world.vehicles.filter((otherCar) => otherCar !== car);
  }
  world.squads = world.squads.filter((squad) => squad !== sq);
}

/**
 * What an officer makes of what it can see: anyone wanted (or an agent the
 * squad knows by sight) sets the squad off, and an agent seen while wanted is
 * known by sight from then on. Pursue agents (and Engage ones, by
 * POLICE_AWARE.readyPct) fill the squad's meter while watched.
 */
export function policeWatch(world: World, unit: Unit): void {
  if (world.posture[1] === 0) return;
  const heat = heatOf(world, unit.group);
  const wanted = spotWanted(world, unit);
  if (wanted) {
    if (wanted.kind === AGENT) {
      // seen wanted: known by sight, starting the clock again; merely
      // recognised: the squad goes after it, but that doesn't renew recognition
      if (policeFoe(world, wanted)) {
        heat.meter = AWARE.max;
        heat.knownAt = world.tick;
      } else if (heat.knownAt === undefined) heat.knownAt = world.tick; // came to know it by suspicion
      heat.seen = world.tick;
      heat.x = wanted.x;
      heat.y = wanted.y;
    }
    alertGroup(world, unit.group, wanted.x, wanted.y);
    return;
  }
  let sus: Unit | null = null;
  let gain = 0;
  for (const other of world.units) {
    if (other.kind !== AGENT || other.hp <= 0 || other.ride || other.stance === COVERT) continue;
    const distance = dist(unit.x, unit.y, other.x, other.y);
    const reach = policeReach(world, unit, other);
    if (distance > reach) continue;
    if (distance > GANG.closeNotice && unit.fx * (other.x - unit.x) + unit.fy * (other.y - unit.y) < -idiv(distance * ONE, POLICE_HABITS.blindCos)) continue;
    if (!clearLine(world, unit, other)) continue;
    let gained = POLICE_AWARE.gainFar + idiv((POLICE_AWARE.gainNear - POLICE_AWARE.gainFar) * (reach - distance), Math.max(1, reach));
    if (!STANCES[other.stance].chase) gained = idiv(gained * POLICE_AWARE.readyPct, 100);
    if (gained <= 0) continue;
    if (gained > gain) {
      gain = gained;
      sus = other;
    }
  }
  if (!sus) return;
  heat.seen = world.tick;
  heat.x = sus.x;
  heat.y = sus.y;
  if (world.tick - heat.fed < POLICE_LOOK_EVERY && heat.fed) return;
  heat.fed = world.tick;
  heat.meter = Math.min(AWARE.max, heat.meter + gain);
  if (heat.meter >= AWARE.max) {
    heat.knownAt = world.tick;
    alertGroup(world, unit.group, sus.x, sus.y);
  }
}

export function policeThink(world: World, unit: Unit): void {
  if (unit.ride) return; // on the way in a car
  if ((world.tick + unit.id) % POLICE_LOOK_EVERY === 0) policeWatch(world, unit);
  const sq = world.squads.find((squad) => squad.group === unit.group);
  if (unit.alert) {
    const target = unit.target ? unitById(world, unit.target) : undefined;
    // carrying out a squad tactic (tactics.ts): it moves where that sends it, shooting as it goes
    if (unit.tactic) {
      if (target && canHit(world, unit, target)) {
        unit.lastX = target.x;
        unit.lastY = target.y;
        unit.alertTick = world.tick;
      }
      return;
    }
    if (target && canHit(world, unit, target)) {
      unit.lastX = target.x;
      unit.lastY = target.y;
      unit.alertTick = world.tick;
      if (rushIn(world, unit, target)) return;
      if (unit.chasing === 2) {
        if (!unit.moving) unit.chasing = 0;
        return;
      }
      if (unit.moving) stopHere(unit);
      unit.chasing = 0;
      if (!charges(unit)) seekCover(world, unit, target);
      return;
    }
    if (unit.moving) return;
    if (world.tick - unit.alertTick > POLICE_RESPONSE.search) {
      unit.alert = 0;
      unit.maxSpeed = PACE.patrol;
      unit.idle = POLICE_HABITS.giveUpPause;
      if (sq && !sq.leaving) sq.until = Math.max(sq.until, world.tick + idiv(POLICE_RESPONSE.stay, POLICE_HABITS.huntLeaveDiv));
      return;
    }
    // pinned down, or too careful to push in on a foe it can't hit: hold
  if (pinned(unit) || holdsBack(unit)) return;
    if (dist(unit.x, unit.y, unit.lastX, unit.lastY) > POLICE_HABITS.lastSeen && (world.tick + unit.id) % ONCE_A_SECOND === 0) chasePoint(world, unit, unit.lastX, unit.lastY);
    return;
  }
  // suspicious: stop and look, the leader going over
  const heat = world.heat.find((entry) => entry.group === unit.group);
  if (heat && heat.meter >= AWARE.suspect && !sq?.leaving && world.posture[1] !== 0) return suspiciousThink(world, unit, heat);
  if (sq && !sq.leaving && (world.tick + unit.id) % 10 === 0) clearScene(world, unit, sq);
  if (!sq || unit.moving || !isLeader(world, unit)) return;
  for (const other of world.units) if (other.kind === POLICE && other.group === unit.group && other.hp > 0 && other.alert) return;
  if (sq.leaving) {
    if (dist(unit.x, unit.y, sq.exitX, sq.exitY) < POLICE_HABITS.exitReach || world.tick > sq.until + POLICE_HABITS.overstay) despawnSquad(world, sq);
    else if ((world.tick + unit.id) % ONCE_A_SECOND === 0) sendSquad(world, sq.group, sq.exitX, sq.exitY, PACE.patrol);
    return;
  }
  if (world.tick >= sq.until) {
    sq.leaving = 1;
    sendSquad(world, sq.group, sq.exitX, sq.exitY, PACE.patrol);
    return;
  }
  if (unit.idle > 0) {
    unit.idle--;
    return;
  }
  // look round the scene
  unit.idle = POLICE_HABITS.pause.least + nextInt(world.rng, POLICE_HABITS.pause.spread);
  const tile = sceneTile(world, sq.x, sq.y);
  if (tile) sendSquad(world, sq.group, tileCenter(tile[0]), tileCenter(tile[1]), PACE.patrol);
}

/** Cars that have reached the end of their run let their squads out. */
export function arrivals(world: World): void {
  // there, or held up by people in the road a while: everyone out here
  for (const car of world.vehicles) if (car.unload && car.mode === DRIVEN && (car.ri >= car.route.length || car.foot > VEHICLE.turnAfter)) unloadCar(world, car);
}
