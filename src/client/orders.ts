// SPDX-License-Identifier: Apache-2.0
// Giving orders: where a tap lands (roof or ground), move orders with
// formation, facing and waypoints, attack, stance, location duties (fire here,
// guard, patrol), hold and stop. Each becomes a sim command through issue().

import { clientModeOf } from './clientMode.ts';
import * as THREE from 'three';
import { rig, selected, SPACINGS, scene } from './stage.ts';
import { groundTop, roofTop } from './height.ts';
import { game } from './state.ts';
import { type MoveCmd, type MovePlan, planMove, HOSTILE, POLICE, issue, unitById, AGENT, CHARGE_REMOTE, TICK_HZ, floorAt, escapeAt, tileCenter as tileCenterMm, type Unit } from '../sim/index.ts';
import { ESCAPE_DEPTH } from './escapeRoute.ts';
import { settings } from './settings.ts';
import { mm } from './view/kit.ts';
import { toast } from './status.ts';
import { $ } from './dom.ts';
import { CHARGE, LASSO, TRIP, DUTY, DUTY_MAX_R, DUTY_MIN_R, NERVE_STEPS, WEAPONS, STANCES } from '#theme/content/combat.ts';
import { refreshButtons, setRoute } from './controls.ts';
import { carAt, enterCar } from './boarding.ts';
import { carShown } from './visibility.ts';
import { VEHICLE } from '#theme/content/vehicles.ts';
import { lootAtSpot, openLoot } from './lootPanel.ts';
import { agentList } from './selection.ts';
import { dropShown, groundShown, intelShown } from './visibility.ts';

/** How tall a car is to a throw being aimed, m (the drawn body's roof). */
const CAR_TOP = 1.4;

/** How tall whatever stands at (x, z) metres is to a throw being aimed, m: any
 *  blocked tile at its full height (a building's wall, a crate, a parked car),
 *  or a car in sight on the move; 0 for open ground. */
function aimTop(x: number, z: number): number {
  const map = game.world.map;
  const tx = Math.floor(x);
  const tz = Math.floor(z);
  if (tx < 0 || tz < 0 || tx >= map.w || tz >= map.h) return 0;
  const i = tz * map.w + tx;
  const ground = groundTop(map, x, z);
  if (map.blocked[i]) return ground + map.height[i] / 10;
  for (const car of game.world.vehicles) {
    if (!carShown(game.world, settings.fogMode, car)) continue;
    const rx = x * 1000 - car.x;
    const rz = z * 1000 - car.y;
    if (Math.abs(rx * car.fx + rz * car.fy) / 1024 <= VEHICLE.length / 2 && Math.abs(rx * car.fy - rz * car.fx) / 1024 <= VEHICLE.width / 2) return ground + CAR_TOP;
  }
  return ground;
}

/** The last orderAt landed on the top of a building, crate or low wall with no way onto it
 *  (and so gave no point). */
export let pickedUnreachable = false;

/** Where an order lands: the top of an accessible roof under the pointer, else the ground.
 *  The pointer passes through the walls of buildings, crates and low walls (the camera fades
 *  what stands in front of it) to the ground or roof seen past them (Chris: "I can't expect people
 *  to only specify waypoints when they have a direct line of sight unobstructed by a
 *  building... The rule should only hold for rooftops."). On the top of one with no way onto
 *  it, it gives no point at all (pickedUnreachable is set), so no order goes out: not to the
 *  ground seen past it, nor to its foot (Chris: "if the rooftop of a building is not
 *  navigable, but it's clicked, it shouldn't automatically pass through to the navigable
 *  surface below and behind it", then "it shouldn't accept a waypoint assignment at all").
 *  A parked car does not stop it: tapping a car picks the car, to board it.
 *  While a grenade or sticky bomb is being aimed, or a tripwire mine placed, the first thing
 *  the pointer is over, a wall's face or a car included, so that it can be thrown at it or
 *  the mine set on it. */
/** The level the last orderAt with a tripwire mine armed landed on: a raised
 *  walkway's deck (its side or rail too) or a walkable roof's top gives that
 *  layer, so the mine goes on its rail or edge; else 0, the street. */
export let tripLayer = 0;

/** A tripwire mine's spot: as a throw's, but a raised deck counts as solid
 *  (its side and rail catch the pointer), and a walkable roof's top, or a
 *  deck, puts it on that level (tripLayer). */
function tripAt(sx: number, sy: number) {
  const map = game.world.map;
  tripLayer = 0;
  const deckTop = (x: number, z: number): number => {
    const tx = Math.floor(x);
    const tz = Math.floor(z);
    if (tx < 0 || tz < 0 || tx >= map.w || tz >= map.h) return 0;
    const i = tz * map.w + tx;
    return map.deck && map.deck[i] && map.roof && map.roof[i] ? floorAt(map, map.roof[i], tx, tz) / 10 : aimTop(x, z);
  };
  const point = rig.pointAt(sx, sy, deckTop);
  if (!point || !map.roof) return point;
  const tx = Math.floor(point.x);
  const tz = Math.floor(point.z);
  if (tx < 0 || tz < 0 || tx >= map.w || tz >= map.h) return point;
  const i = tz * map.w + tx;
  if (map.deck && map.deck[i] && map.roof[i]) tripLayer = map.roof[i];
  else if (map.blocked[i] && map.roof[i]) {
    // a roof's top (not its side): the pointer lands there with tops alone counting too
    const top = rig.pointAt(sx, sy, deckTop, undefined, undefined, true);
    if (top && Math.floor(top.x) === tx && Math.floor(top.z) === tz) tripLayer = map.roof[i];
  }
  return point;
}

export function orderAt(sx: number, sy: number) {
  pickedUnreachable = false;
  if (game.throwArmed === TRIP_ARMED) return tripAt(sx, sy);
  if (game.throwArmed && game.throwArmed < PLANTED_FROM) return rig.pointAt(sx, sy, aimTop);
  const map = game.world.map;
  const carTiles = new Set<number>();
  for (const car of game.world.vehicles) for (const tile of car.cells) carTiles.add(tile);
  const solidTop = (x: number, z: number): number => {
    const tx = Math.floor(x);
    const tz = Math.floor(z);
    if (tx < 0 || tz < 0 || tx >= map.w || tz >= map.h) return 0;
    const i = tz * map.w + tx;
    return !map.blocked[i] || carTiles.has(i) ? 0 : groundTop(map, x, z) + map.height[i] / 10;
  };
  const point = rig.pointAt(sx, sy, (x, z) => roofTop(map, x, z) || solidTop(x, z) || groundTop(map, x, z), undefined, undefined, true);
  // open ground (the raised quarter's too, or the street seen past its wall), or a roof
  if (!point || point.y <= groundTop(map, point.x, point.z) || roofTop(map, point.x, point.z) > 0) return point;
  pickedUnreachable = true;
  return null;
}

export function inMap(x: number, z: number): boolean {
  return x >= 0 && z >= 0 && x < game.world.map.w && z < game.world.map.h;
}

export function makeCmd(x: number, z: number, facing?: [number, number], queue = false, hold = false): MoveCmd {
  const cmd: MoveCmd = {
    t: 'move',
    ids: [...selected].sort((a, b) => a - b),
    x: Math.round(x * 1000),
    y: Math.round(z * 1000),
    formation: game.formation,
    spacing: facing && game.facingSpacing ? game.facingSpacing : SPACINGS[game.spacingIdx],
    together: game.together,
  };
  if (queue) cmd.queue = true;
  if (hold) cmd.hold = true;
  if (facing) {
    cmd.fx = Math.round(facing[0] * 1024);
    cmd.fy = Math.round(facing[1] * 1024);
  }
  return cmd;
}

export function previewFor(x: number, z: number, facing?: [number, number], queue = false): MovePlan | null {
  const move = makeCmd(x, z, facing, queue);
  return planMove(game.world, move.ids, move.x, move.y, move.formation, move.spacing, move.fx, move.fy, queue);
}

/** Whether the next order adds a waypoint. Shift (mouse) or route mode (touch). */
export function wantQueue(shift: boolean): boolean {
  if (shift) return true;
  if (game.routeArmed) return !game.routeFresh;
  return false;
}

/** A living hostile the squad can see near a ground point (metres), or null. */
/** How near (m) a tap must land to a gang member or officer to attack it. */
const HOSTILE_PICK = 1.6;

export function hostileNear(x: number, z: number, reach = HOSTILE_PICK): number | null {
  let best: number | null = null;
  let bd = reach * reach;
  for (const unit of game.world.units) {
    if ((unit.kind !== HOSTILE && unit.kind !== POLICE) || unit.hp <= 0) continue;
    if (!intelShown(game.world, settings.fogMode, unit.x, unit.y)) continue;
    const distanceSq = (mm(unit.x) - x) ** 2 + (mm(unit.y) - z) ** 2;
    if (distanceSq < bd) {
      bd = distanceSq;
      best = unit.id;
    }
  }
  return best;
}

/** A dropped weapon shown near a ground point (metres), or null. */
export function dropNear(x: number, z: number, reach = 1.2): number | null {
  let best: number | null = null;
  let bd = reach * reach;
  for (const drop of game.world.drops) {
    if (!dropShown(game.world, settings.fogMode, drop)) continue;
    const dd = (mm(drop.x) - x) ** 2 + (mm(drop.y) - z) ** 2;
    if (dd < bd) {
      bd = dd;
      best = drop.id;
    }
  }
  return best;
}

export function orderAttack(target: number): void {
  if (selected.size === 0) return;
  const prey = unitById(game.world, target);
  // the one a mission wants alive: a tap sends the lasso after them, never gunfire
  if (prey && game.world.mission && game.world.mission.ward === prey.id) {
    if (prey.tether) toast('Caught: bring them to extraction');
    else {
      issue(game.world, { t: 'lasso', ids: [...selected].sort((a, b) => a - b), target });
      const going = [...selected].some((id) => unitById(game.world, id)?.lassoAt === target);
      toast(going ? 'Lasso: going after them (they must be taken alive)' : 'They must be taken alive: nobody selected has a lasso left');
    }
    return;
  }
  issue(game.world, { t: 'attack', ids: [...selected].sort((a, b) => a - b), target });
  const foe = unitById(game.world, target)!;
  scene.flashMarker(mm(foe.x), mm(foe.y));
  toast(`Attack: ${WEAPONS[foe.weapon]?.label ?? 'armed'} ${foe.kind === POLICE ? 'officer' : 'hostile'}`);
}

export function setStance(stance: number): void {
  game.stance = stance;
  if (selected.size) issue(game.world, { t: 'stance', ids: [...selected].sort((a, b) => a - b), stance: stance });
  refreshButtons();
  toast(`${STANCES[stance].label}${selected.size ? '' : ' (select agents to apply)'}`);
}

/** True if every living selected agent is set to walk. */
export function selectionWalks(): boolean {
  const sel = [...selected].map((id) => unitById(game.world, id)).filter((unit) => unit && unit.hp > 0);
  return sel.length > 0 && sel.every((unit) => unit!.walking);
}

/** Switch the selected agents between walking and running on their move orders. */
export function togglePace(): void {
  if (!selected.size) return toast('Select agents to set them walking or running');
  const walk = !selectionWalks();
  issue(game.world, { t: 'pace', ids: [...selected].sort((a, b) => a - b), walk });
  refreshButtons();
  toast(walk ? 'Walking: a double-click still runs them there' : 'Running');
}

/** Set how much risk the selected agents take in a fight (NERVE_STEPS). */
export function setNerve(nerve: number): void {
  game.nerve = nerve;
  if (selected.size) issue(game.world, { t: 'nerve', ids: [...selected].sort((a, b) => a - b), nerve });
  refreshButtons();
  const step = NERVE_STEPS.find((entry) => entry.nerve === nerve);
  toast(`${step ? step.label : `Nerve ${nerve}`}${selected.size ? '' : ' (select agents to apply)'}`);
}

export const DUTY_NAMES = ['', 'Fire here', 'Guard', 'Patrol'];

/** Ring a plain tap gives each order, in mm, read live from the Tuning
 *  panel's numbers (DUTY); a press-and-drag sets it instead. */
export function dutyDefaultR(duty: number): number {
  return [0, DUTY.fireRadius, DUTY.guardRadius, DUTY.patrolRadius][duty] ?? 0;
}

/** A drag's radius limits: the theme's. */
export { DUTY_MAX_R, DUTY_MIN_R };

export function armDuty(duty: number): void {
  if (!selected.size) {
    toast('Select agents first');
    return;
  }
  game.dutyArmed = game.dutyArmed === duty ? 0 : duty;
  if (game.dutyArmed) {
    game.planArmed = 0;
    game.throwArmed = 0;
    game.lassoArmed = false;
    game.boxArmed = false;
    if (game.routeArmed) setRoute(false);
  }
  refreshButtons();
  const hint = [
    '',
    'Fire here: tap a spot or a target, or press and drag to widen the zone',
    'Guard: tap the post, or press there and drag out the ring',
    'Patrol: tap the centre, or press there and drag out the ring',
  ];
  toast(game.dutyArmed ? hint[game.dutyArmed] : `${DUTY_NAMES[duty]} cancelled`);
}

/**
 * Squad plans (the real-time mode's plans.ts): higher orders for the selected
 * agents, each given with a spot, sent as the mode's own command. By kind:
 * take a position, pin and flank, break contact, overwatch.
 */
export const PLAN_NAMES = ['', 'Take position', 'Pin and flank', 'Break contact', 'Overwatch'];
const PLAN_HINTS = [
  '',
  'Take position: tap the spot to take. Half move up cover to cover while the rest cover them, then they guard it',
  'Pin and flank: tap the enemy or spot. Half fire on it to keep heads down while the rest go round its side',
  'Break contact: tap where to rally. They pull back by halves, covering each other, and take cover there',
  'Overwatch: tap the spot to watch. Each takes nearby cover with a line on it and holds',
];
const PLAN_SENT = ['', 'Taking position by halves', 'Pinning and flanking', 'Breaking contact by halves', 'Overwatch'];

/** Arm a squad plan (a second press of the same one disarms it); the next tap on the map gives its spot. */
export function armPlan(kind: number): void {
  if (!selected.size) {
    toast('Select agents first');
    return;
  }
  game.planArmed = game.planArmed === kind ? 0 : kind;
  if (game.planArmed) {
    game.dutyArmed = 0;
    game.throwArmed = 0;
    game.lassoArmed = false;
    game.boxArmed = false;
    if (game.routeArmed) setRoute(false);
  }
  refreshButtons();
  toast(game.planArmed ? PLAN_HINTS[kind] : `${PLAN_NAMES[kind]} cancelled`);
}

/** Give the armed plan its spot (x, z metres; a tapped enemy's own spot). */
export function givePlan(x: number, z: number): void {
  const kind = game.planArmed;
  game.planArmed = 0;
  refreshButtons();
  const hostile = hostileNear(x, z);
  const target = hostile !== null ? unitById(game.world, hostile) : undefined;
  const px = target ? target.x : Math.round(x * 1000);
  const py = target ? target.y : Math.round(z * 1000);
  const ids = [...selected].sort((a, b) => a - b);
  issue(game.world, { t: 'mode', act: 'plan', id: kind, ids, x: px, y: py });
  scene.flashMarker(mm(px), mm(py));
  toast(`${PLAN_SENT[kind]}${game.paused ? ' (paused: press ▶ to carry on)' : ''}`);
}

export function giveDuty(x: number, z: number, radius = 0): void {
  const duty = game.dutyArmed;
  const ringRadius = radius || dutyDefaultR(duty);
  game.dutyArmed = 0;
  refreshButtons();
  // fire here on a target aims at where it stands
  const hostile = duty === 1 ? hostileNear(x, z) : null;
  const target = hostile !== null ? unitById(game.world, hostile) : undefined;
  const px = target ? target.x : Math.round(x * 1000);
  const py = target ? target.y : Math.round(z * 1000);
  issue(game.world, {
    t: 'duty',
    ids: [...selected].sort((a, b) => a - b),
    duty: duty,
    x: px,
    y: py,
    r: ringRadius,
  });
  scene.flashMarker(mm(px), mm(py));
  toast(`${DUTY_NAMES[duty]}: ${Math.round(ringRadius / 1000)} m ${duty === 1 ? 'zone' : 'ring'}${game.paused ? ' (paused: press ▶ to carry on)' : ''}`);
}

export const THROW_NAMES = ['', 'Frag', 'Smoke', 'Flashbang', 'Sticky bomb', 'Timed charge', 'Remote charge', 'Mine'];

/** Armed kinds 5 and 6 are charges and 7 a tripwire mine, planted rather than thrown. */
const PLANTED_FROM = 5;

/** The armed kind of a tripwire mine, set on a wall face. */
export const TRIP_ARMED = 7;

/** The armed kind of a timed charge, whose timer a press and drag sets. */
export const TIMED_ARMED = 5;

/** A timed charge's timer set by a press and drag upward: a vertical meter stands
 *  on the press, this many screen pixels a second tall, and the drag fills it to the
 *  pointer (whole seconds, kept between the sim's least and most). Screen pixels, not
 *  metres, so the meter is the same size at any zoom. */
export const TIMER_PX_PER_SECOND = 4;

/** The least and most a timer can be set to, s. */
export function timerLimits(): [number, number] {
  return [Math.ceil(CHARGE.timerMin / TICK_HZ), Math.floor(CHARGE.timerMax / TICK_HZ)];
}

/** The timer a drag this many pixels up from the press sets, s. */
export function timerForDrag(up: number): number {
  const [least, most] = timerLimits();
  return Math.max(least, Math.min(most, Math.round(up / TIMER_PX_PER_SECOND)));
}

/** The least and most a trip line can be set to, m. */
export function tripLimits(): [number, number] {
  return [Math.ceil(TRIP.lengthMin / 500) / 2, Math.floor(TRIP.lengthMax / 500) / 2];
}

/** The least and most a proximity mine's ring can be set to, m. */
export function ringLimits(): [number, number] {
  return [Math.ceil(TRIP.ringMin / 500) / 2, Math.floor(TRIP.ringMax / 500) / 2];
}

/** A proximity mine's ring for a drag this far from it, m: half metres, within ringLimits. */
export function ringForDrag(out: number): number {
  const [least, most] = ringLimits();
  return Math.min(most, Math.max(least, Math.round(out * 2) / 2));
}

/** The trip line for a drag this far out from the wall along the line, m: half metres,
 *  kept between the least and most. */
export function tripForDrag(out: number): number {
  const [least, most] = tripLimits();
  return Math.max(least, Math.min(most, Math.round(out * 2) / 2));
}

/** What the armed kind is called with a/an, for "Nobody selected can ...". */
const THROW_ARTICLES = ['', 'a frag grenade', 'a smoke grenade', 'a flashbang', 'a sticky bomb', 'a timed charge', 'a remote charge', 'a mine'];
/** ... and in the plural, for "No ... left". */
const THROW_PLURALS = ['', 'frag grenades', 'smoke grenades', 'flashbangs', 'sticky bombs', 'charges', 'charges', 'mines'];

/** Grenades or charges of this armed kind (1 frag, 2 smoke, 3 flashbang, 4 sticky bomb,
 *  5 or 6 charges, 7 tripwire mines) the selected agents carry between them. */
export function grenadesLeft(kind: number): number {
  let count = 0;
  for (const id of selected) {
    const unit = unitById(game.world, id);
    if (unit && unit.kind === AGENT && unit.hp > 0) count += kind === 1 ? unit.frags : kind === 3 ? unit.flashes : kind === 4 ? unit.stickies : kind === TRIP_ARMED ? unit.trips : kind >= PLANTED_FROM ? unit.charges : unit.smokes;
  }
  return count;
}

/** Arm a frag (1), smoke (2), flashbang (3) or sticky bomb (4), a timed (5) or remote (6)
 *  charge, or a tripwire mine (7): the next tap marks where it goes. Pressing the same again calls it off. */
export function armThrow(kind: number): void {
  if (!selected.size) {
    toast('Select agents first');
    return;
  }
  if (game.throwArmed !== kind && !grenadesLeft(kind)) {
    toast(`No ${THROW_PLURALS[kind]} left`);
    return;
  }
  game.throwArmed = game.throwArmed === kind ? 0 : kind;
  if (game.throwArmed) {
    game.planArmed = 0;
    game.dutyArmed = 0;
    game.lassoArmed = false;
    game.boxArmed = false;
    if (game.routeArmed) setRoute(false);
  }
  refreshButtons();
  const where = kind === TIMED_ARMED ? 'to plant it, or press and drag up to set its timer' : kind === TRIP_ARMED ? 'on a wall for a tripwire mine (press and drag out to stretch its line), or on open ground for a proximity mine (press and drag out to set how near sets it off)' : kind >= PLANTED_FROM ? 'to plant it' : 'it should land, or a wall or car to throw it at';
  toast(game.throwArmed ? (kind === TRIP_ARMED ? `Mine: tap ${where}` : `${THROW_NAMES[kind]}: tap where ${where}`) : `${THROW_NAMES[kind]} cancelled`);
}

/** Where a tap at screen (sx, sy) would aim the armed grenade or sticky bomb, scene metres:
 *  the point under the pointer as orderAt finds it, or the feet of a gang member or officer
 *  within reach of it, as giveThrow throws. Null when nothing is armed or under it. */
export function throwPointAt(sx: number, sy: number): THREE.Vector3 | null {
  if (!game.throwArmed || game.throwArmed >= PLANTED_FROM) return null;
  const point = orderAt(sx, sy);
  if (!point) return null;
  const hostile = hostileNear(point.x, point.z);
  const target = hostile !== null ? unitById(game.world, hostile) : undefined;
  return target ? new THREE.Vector3(mm(target.x), 0, mm(target.y)) : point;
}

/** Throw the armed grenade at (x, z) metres (at a gang member's feet if one is tapped), or
 *  send the nearest agent with a charge to plant it there (a tripwire mine on the wall face
 *  there); a timed one set to go off
 *  `seconds` after it is set, if given (else the usual CHARGE.timer); a tripwire mine's
 *  trip line `metres` long, if given (else the usual TRIP.length). */
export function giveThrow(x: number, z: number, seconds = 0, metres = 0, layer = tripLayer): void {
  const kind = game.throwArmed;
  game.throwArmed = 0;
  const ids = [...selected].sort((a, b) => a - b);
  if (kind >= PLANTED_FROM) {
    const px = Math.round(x * 1000);
    const py = Math.round(z * 1000);
    issue(game.world, { t: 'plant', ids, mode: kind === TRIP_ARMED ? 3 : kind - PLANTED_FROM + 1, x: px, y: py, ...(seconds > 0 ? { timer: Math.round(seconds * TICK_HZ) } : {}), ...(metres > 0 ? { reach: Math.round(metres * 1000) } : {}), ...(kind === TRIP_ARMED && layer ? { layer } : {}) });
    scene.flashMarker(mm(px), mm(py));
    refreshButtons();
    // a paused game applies the order at once, so whether it went is known now
    const going = ids.some((id) => (unitById(game.world, id)?.plant ?? 0) > 0);
    if (game.paused && !going) toast(`Nobody selected can plant ${THROW_ARTICLES[kind]} there`);
    else {
      // a mine at a wall is a tripwire mine, on open ground a proximity mine (the sim decides)
      const mode = ids.map((id) => unitById(game.world, id)?.plant ?? 0).find((m) => m >= 3);
      const name = kind === TRIP_ARMED ? (mode === 4 ? 'Proximity mine' : mode === 3 ? 'Tripwire mine' : 'Mine') : THROW_NAMES[kind];
      toast(`${name}${seconds > 0 ? ` (${seconds} s)` : metres > 0 ? ` (${metres} m)` : ''}: on the way to plant it${game.paused ? ' (paused: press ▶ to carry on)' : ''}`);
    }
    return;
  }
  const hostile = hostileNear(x, z);
  const target = hostile !== null ? unitById(game.world, hostile) : undefined;
  const px = target ? target.x : Math.round(x * 1000);
  const py = target ? target.y : Math.round(z * 1000);
  const before = game.world.throws.length;
  issue(game.world, { t: 'throw', ids, kind: kind - 1, x: px, y: py });
  scene.flashMarker(mm(px), mm(py));
  refreshButtons();
  if (game.world.throws.length === before) toast(`Nobody selected can throw ${THROW_ARTICLES[kind]} there`);
  else toast(`${THROW_NAMES[kind]} thrown${game.paused ? ' (paused: press ▶ to carry on)' : ''}`);
}

/** Remote charges the agents have planted and not yet set off. */
export function remoteCharges(): number {
  let count = 0;
  for (const thrown of game.world.throws) if (thrown.kind === CHARGE_REMOTE && unitById(game.world, thrown.by)?.kind !== POLICE) count++;
  return count;
}

/** Set off every remote charge the agents have planted. */
export function detonateCharges(): void {
  const count = remoteCharges();
  if (!count) {
    toast('No remote charges planted');
    return;
  }
  issue(game.world, { t: 'detonate' });
  toast(`Detonated ${count} charge${count > 1 ? 's' : ''}${game.paused ? ' (paused: press ▶ to carry on)' : ''}`);
}

let detonateShown = -1;
/** Every frame: the Detonate button shows how many remote charges are down, and is dim with none. */
export function syncDetonateBtn(): void {
  const count = remoteCharges();
  if (count === detonateShown) return;
  detonateShown = count;
  const button = $('detonateBtn');
  button.textContent = count ? `Detonate ${count}` : 'Detonate';
  button.classList.toggle('dim', !count);
}

/** A second move order this soon (ms) and this close (m) to the last is a double-click: run
 *  (input handling, engine). */
const DOUBLE_MS = 400;
const DOUBLE_M = 1.5;

/** A fire escape's platform under a screen pixel, nearer than the street or
 *  roof behind it: the escape's landing tile, the stop's index and where it
 *  was hit. Its rails count as well as its floor. */
export function platformAt(sx: number, sy: number): { landing: number; stop: number; at: THREE.Vector3 } | null {
  const world = game.world;
  const map = world.map;
  if (!map.escapes) return null;
  const ray = rig.rayAt(sx, sy);
  const box = new THREE.Box3();
  const hit = new THREE.Vector3();
  let best: { landing: number; stop: number; at: THREE.Vector3 } | null = null;
  let bestD = Infinity;
  for (const escape of map.escapes) {
    const lx = escape.landing % map.w;
    const ly = (escape.landing - lx) / map.w;
    if (!groundShown(world, settings.fogMode, tileCenterMm(lx), tileCenterMm(ly))) continue;
    const ground = map.ground ? map.ground[escape.landing] / 10 : 0;
    // its footprint: across the wall from the near end to the far, out to its depth
    const corner = (s: number, o: number): [number, number] => [lx + 0.5 + escape.wx * (0.5 - o) + escape.ax * s, ly + 0.5 + escape.wy * (0.5 - o) + escape.ay * s];
    const [x0, z0] = corner(-0.45, 0);
    const [x1, z1] = corner(escape.width - 0.55, ESCAPE_DEPTH);
    for (let stop = 1; stop < escape.stops.length - 1; stop++) {
      const y = ground + escape.stops[stop] / 10;
      box.min.set(Math.min(x0, x1), y - 0.1, Math.min(z0, z1));
      box.max.set(Math.max(x0, x1), y + 1, Math.max(z0, z1));
      if (!ray.intersectBox(box, hit)) continue;
      const d = hit.distanceTo(ray.origin);
      if (d < bestD) {
        bestD = d;
        best = { landing: escape.landing, stop, at: hit.clone().setY(y) };
      }
    }
  }
  if (!best) return null;
  // a roof or wall in front of it wins
  const behind = orderAt(sx, sy);
  if (behind && behind.distanceTo(ray.origin) < bestD - 0.3) return null;
  return best;
}

/** Send the selected agents to the fire escape platform under a screen
 *  pixel; false if there's none there. */
export function orderPerchAt(sx: number, sy: number): boolean {
  if (selected.size === 0 || game.throwArmed || game.dutyArmed) return false;
  const platform = platformAt(sx, sy);
  if (!platform) return false;
  const ids = [...selected].filter((id) => unitById(game.world, id)?.kind === AGENT).sort((a, b) => a - b);
  if (!ids.length) return false;
  issue(game.world, { t: 'perch', ids, landing: platform.landing, stop: platform.stop });
  scene.flashMarker(platform.at.x, platform.at.z);
  const escape = escapeAt(game.world.map, platform.landing)!;
  toast(`Fire escape: platform ${platform.stop} of ${escape.stops.length - 2}`);
  return true;
}

/** Lassos the selected agents carry between them. */
export function lassosLeft(): number {
  let count = 0;
  for (const id of selected) {
    const unit = unitById(game.world, id);
    if (unit && unit.kind === AGENT && unit.hp > 0) count += unit.lassos;
  }
  return count;
}

/** A selected agent holding someone on the lasso, or null. */
export function selectedHolder(): number | null {
  for (const id of [...selected].sort((a, b) => a - b)) {
    const unit = unitById(game.world, id);
    if (unit && unit.kind === AGENT && unit.hp > 0 && unit.towing) return unit.id;
  }
  return null;
}

/** The lasso button: let go if a selected agent holds someone, else arm the
 *  lasso (the next tap picks who to catch), or call it off. */
export function lassoButton(): void {
  if (!selected.size) {
    toast('Select agents first');
    return;
  }
  const holder = selectedHolder();
  if (holder !== null && !game.lassoArmed) {
    issue(game.world, { t: 'release', ids: [...selected].sort((a, b) => a - b) });
    refreshButtons();
    toast('Let go of the lasso');
    return;
  }
  if (!game.lassoArmed && !lassosLeft()) {
    toast('No lassos left');
    return;
  }
  game.lassoArmed = !game.lassoArmed;
  if (game.lassoArmed) {
    game.planArmed = 0;
    game.throwArmed = 0;
    game.dutyArmed = 0;
    game.boxArmed = false;
    if (game.routeArmed) setRoute(false);
  }
  refreshButtons();
  toast(game.lassoArmed ? `Lasso: tap the person to catch (up to ${LASSO.range / 1000} m; the nearest selected agent goes after them)` : 'Lasso cancelled');
}

/** A living person shown near a ground point (metres) who could be caught: not an agent, on foot. */
function personNear(x: number, z: number, reach = HOSTILE_PICK): Unit | null {
  let best: Unit | null = null;
  let bd = reach * reach;
  for (const unit of game.world.units) {
    if (unit.kind === AGENT || unit.hp <= 0 || unit.ride || unit.tether) continue;
    if (!intelShown(game.world, settings.fogMode, unit.x, unit.y)) continue;
    const distanceSq = (mm(unit.x) - x) ** 2 + (mm(unit.y) - z) ** 2;
    if (distanceSq < bd) [best, bd] = [unit, distanceSq];
  }
  return best;
}

/** Send the nearest selected agent with a lasso after the person tapped at (x, z) metres. */
export function giveLasso(x: number, z: number): void {
  game.lassoArmed = false;
  const prey = personNear(x, z);
  refreshButtons();
  if (!prey) {
    toast('Lasso: tap a person to catch');
    return;
  }
  const ids = [...selected].sort((a, b) => a - b);
  issue(game.world, { t: 'lasso', ids, target: prey.id });
  scene.flashMarker(mm(prey.x), mm(prey.y));
  const going = ids.some((id) => unitById(game.world, id)?.lassoAt === prey.id);
  toast(going ? `Lasso: going after them${game.paused ? ' (paused: press ▶ to carry on)' : ''}` : 'Nobody selected can lasso them');
}

export function orderMove(x: number, z: number, facing?: [number, number], queue = false): void {
  if (selected.size === 0 || !inMap(x, z)) return;
  if (clientModeOf(game.world).tap?.(x, z)) return;
  if (game.lassoArmed) return giveLasso(x, z);
  if (game.throwArmed) return giveThrow(x, z);
  if (game.planArmed) return givePlan(x, z);
  if (game.dutyArmed) return giveDuty(x, z);
  if (!facing && !queue) {
    const car = carAt(x, z);
    if (car) return enterCar(car);
    const hostile = hostileNear(x, z);
    if (hostile !== null) return orderAttack(hostile);
    const loot = lootAtSpot(x, z);
    if (loot.length) return openLoot(loot);
  }
  if (game.routeArmed) game.routeFresh = false;
  if ([...selected].some((id) => (unitById(game.world, id)?.ride ?? 0) < 0)) toast('Riders get off at the station nearest there, then walk');
  // a second click on the spot just ordered, quickly: run there instead
  const now = performance.now();
  const last = game.lastMove;
  game.lastMove = { t: now, x, z };
  if (!facing && now - last.t < DOUBLE_MS && Math.hypot(x - last.x, z - last.z) < DOUBLE_M) {
    game.lastMove.t = 0;
    issue(game.world, { t: 'hurry', ids: [...selected].sort((a, b) => a - b) });
    scene.flashMarker(x, z);
    toast('Running there');
    return;
  }
  const hold = game.holdPtArmed || game.holdMod;
  game.holdMod = false;
  const plan = previewFor(x, z, facing, queue);
  issue(game.world, makeCmd(x, z, facing, queue, hold));
  if (hold) {
    game.holdPtArmed = false;
    refreshButtons();
    toast(queue ? 'Hold point: they wait there until you release them' : 'Hold point: they stop there and wait for release');
  }
  scene.flashMarker(x, z);
  game.previewHold = 0.9;
  scene.setPreview(plan, !!facing);
}

/** Hold or release the selection; with nobody selected, release everyone held. */
export function toggleHold(): void {
  const alive = (id: number) => {
    const unit = unitById(game.world, id);
    return !!unit && unit.hp > 0 && unit.kind === AGENT;
  };
  let ids = [...selected].filter(alive);
  if (!ids.length) {
    ids = agentList().filter((id) => alive(id) && unitById(game.world, id)!.hold);
    if (!ids.length) return toast('Select agents to hold them in place');
  }
  ids.sort((a, b) => a - b);
  const anyHeld = ids.some((id) => unitById(game.world, id)!.hold);
  issue(game.world, { t: 'hold', ids, on: !anyHeld });
  toast(anyHeld ? `Released ${ids.length}` : `Holding ${ids.length}: give orders, they wait until you release them`);
  refreshButtons();
}

export function armHoldPoint(): void {
  game.holdPtArmed = !game.holdPtArmed;
  refreshButtons();
  if (game.holdPtArmed) toast('Hold point: the next point you send them to, they wait there until released');
}

export function syncHoldBtn(): void {
  if (!game.world) return;
  const ids = [...selected];
  const held = ids.length
    ? ids.some((id) => unitById(game.world, id)?.hold)
    : agentList().some((id) => unitById(game.world, id)?.hold);
  const holdButton = $('holdBtn');
  const label = held ? 'Release' : 'Hold';
  if (holdButton.textContent !== label) holdButton.textContent = label;
  holdButton.classList.toggle('on', held);
}

/** Take cover: each selected agent runs to its own nearby covered spot (sim/tactics.ts). */
export function takeCoverSelected(): void {
  if (selected.size) issue(game.world, { t: 'cover', ids: [...selected].sort((a, b) => a - b) });
}

/** A squad tactic for the selection (sim/tactics.ts): advance, fall back or flank. */
export function tacticSelected(tactic: number): void {
  if (!selected.size) return;
  issue(game.world, { t: 'cover', ids: [...selected].sort((a, b) => a - b), tactic });
  toast(['', 'Advancing by halves', 'Falling back by halves', 'Flanking'][tactic] ?? '');
}

export function stopSelected(): void {
  if (selected.size) issue(game.world, { t: 'stop', ids: [...selected].sort((a, b) => a - b) });
}
