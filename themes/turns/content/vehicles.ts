// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Cars: how they drive and who fits in. Distances in millimetres, speeds in
// millimetres per tick (20 ticks a second), times in ticks.

export const VEHICLE = {
  /** Body size: length along the road and width across it. */
  length: 4000,
  width: 1800,
  /** Traffic speed, and when it flees gunfire. */
  cruise: 260,
  flee: 420,
  /** Speed of a car the squad drives. */
  drive: 400,
  /** Speed gained per tick (8: about 3.2 m/s a second), and lost braking (20:
   *  8 m/s a second). Until 2026-12-20 a car gained or lost 30 a tick. */
  accel: 8,
  brake: 20,

  // ---- steering (Chris, 2026-12-15: "proper driving mechanics with just a
  // front-wheel steering and the need to do K-turns or U-turns")
  /** Tightest circle the car's rear axle can drive (mm): its full steering lock. */
  turnRadius: 3500,
  /** How far behind the car's middle its rear axle is (mm). Only the front
   *  wheels steer, so the car turns about its rear axle: the rear follows
   *  inside the front's track and the nose swings wide, as a real car's does. */
  axleBack: 1300,
  /** From the rear axle to the front one (mm), and between the left and right
   *  wheels (mm): the wheels keep to the road, the body may hang over the curb. */
  wheelBase: 2500,
  track: 1500,
  /** Ticks to turn the wheel from straight to full lock. */
  steerTicks: 10,
  /** Most sideways grip on a bend (mm a tick, a tick): a car slows for a
   *  bend to the speed at which it holds it (10: 4 m/s a second, about 4.5 m/s
   *  round the tightest circle). */
  lateral: 10,
  /** How far ahead along its route a driver steers for (mm), plus this many
   *  ticks of its speed. */
  look: 4000,
  lookTicks: 8,
  /** Turning round or taking a corner in goes: the least speed it edges along
   *  at between two moves on different locks (mm a tick; 80 = 1.6 m/s). */
  shuffle: 80,
  /** Speed it slows to for a corner further ahead than the next one (mm a
   *  tick; the next it slows for as its planned moves round it allow). */
  turnSpeed: 100,
  /** How much room a car wants past where it could stop (mm). */
  edge: 300,
  /** Fastest backing up (mm a tick). */
  reverse: 100,
  /** Seats; the first in drives. */
  seats: 4,
  /** How close an agent has to get to climb in. */
  board: 3000,
  /** A car this far ahead in the same lane stops traffic. */
  carAhead: 6500,
  /** Someone on foot this far ahead in the lane stops a car. */
  footAhead: 3200,
  /** After waiting this long behind another car, a car squeezes past it for a
   *  while (never past people). */
  waitPast: 60,
  pastFor: 30,
  /** Held up this long by people in the road (or by a car held up by them),
   *  ordinary traffic turns round and goes another way. */
  turnAfter: 80,
  /** Traffic flees gunfire and explosions this much further out than people do. */
  fearExtra: 10000,
  /** Ticks a car keeps fleeing after the last frightening event. */
  fleeFor: 240,

  // ---- damage
  /** Body strength. Gunfire that misses its target and lands on a car, Fire
   *  here on a car, blasts and crashes wear it down. */
  hp: 3000,
  /** At or below this it catches fire: anyone inside bails out. */
  burnAt: 1200,
  /** A burning car explodes after this many ticks unless the fire is put out. */
  burnFor: 400,
  /** Blast radius and damage at the centre (falls off to nothing at the edge). */
  blast: 8000,
  blastDamage: 1500,
  /** Damage to anyone still inside when it blows (Chris: a really high damage
   *  event). Riders bail out once it catches fire, so this is for anyone who
   *  is still in it when it goes up. */
  blastInside: 2200,
  /** Damage a blast does to other cars it reaches (chain reactions). */
  blastCars: 1500,
  /** Percent of a shot at someone inside a car that gets through to them; the car takes the rest. */
  passThrough: 30,

  // ---- from the car
  /** Accuracy shooting from a moving car (percent of normal); stopped, it's normal. */
  driveBy: 55,
  /** Running someone over: least speed that hurts, and damage per 100 speed. */
  hitSpeed: 120,
  hitDamage: 280,
  /** Damage the car takes per person hit, and the share of its speed it keeps. */
  hitSelf: 120,
  hitKeepPct: 70,

  // ---- arriving by car
  /** Police and gang cars start this far from where they're going (mm, along the roads). */
  arriveFrom: 70000,
};

/** Paint index of a police car, and of a gang car (after the six traffic colours). */
export const PAINT_POLICE = 6;
export const PAINT_GANG = 7;
export const PAINT_FIRE = 8;
export const PAINT_AMBULANCE = 9;

/**
 * Emergency services. A fire engine comes for a burning car and its crew puts
 * the fire out before it blows (leaving a burnt-out shell). An ambulance comes
 * once people are down; paramedics treat hurt civilians and officers and cover
 * the dead. Both wait while there's shooting close to the scene. Times in
 * ticks, distances in mm.
 */
/**
 * Traffic habits (chapter 6). Cars start at least `startAway` mm from the squad's start and
 * `apart` mm from each other; a car slows `brake` times as fast as it speeds up; it stops for
 * people within `footSide` mm of its line and cars within `carSide`; a sideways hop under `hop` mm
 * keeps its facing. People get out `exitSide` mm to either side, `exitBack` mm behind (first
 * pair) or `exitAlong` - `exitBack` mm ahead. A traffic driver bails out and runs `bailRun` mm.
 * A burning car makes a fire incident every `fireEvery` ticks. A held emergency call tries again
 * after `retry` ticks; arriving cars stop at least `arriveApart` mm from other cars; a crew waits
 * up to `crewWait` ticks for its members to get back.
 */
export const TRAFFIC_HABITS = {
  startAway: 30000,
  apart: 9000,
  footSide: 1300,
  carSide: 1700,
  exitSide: 2200,
  exitBack: 600,
  exitAlong: 1200,
  bailRun: 25000,
  fireEvery: 160,
  retry: 40,
  arriveApart: 7000,
  crewWait: 600,
};

export const EMS = {
  /** From a car catching fire to the fire engine setting off. */
  fireDelay: 80,
  /** From someone going down to the ambulance setting off. */
  ambulanceDelay: 300,
  /** Fire engines and ambulances start this far from the call (mm, along the
   *  roads): nearer than police and gang cars come from, so a fire engine
   *  taking the corners on the way as a real one would still makes a burning
   *  car in time. */
  arriveFrom: 45000,
  /** Crew per vehicle. */
  crew: 2,
  /** A firefighter sprays from this close; the fire is out after this many crew-ticks of spraying. */
  sprayReach: 7000,
  douse: 120,
  /** A paramedic works within this close of a casualty, for this long each. */
  tendReach: 1500,
  tend: 100,
  /** Casualties within this distance of the call are treated on the same visit. */
  scene: 25000,
  /** No setting off (or working) while there was gunfire this close lately (ticks). */
  safeReach: 30000,
  safeFor: 200,
  /** Most vehicles out at once (fire engines and ambulances together). */
  max: 3,
  /** After the job: hang about this long, then drive off. */
  linger: 200,
  /** Give up and leave after this long on the scene. */
  maxOnScene: 2400,
};

/** Gangs call in backup by car while they hunt the squad. */
export const GANG_BACKUP = {
  /** Ticks between backup cars while any gang hunts (0 = never). */
  every: 900,
  /** Most backup cars in one city. */
  max: 3,
  /** Gang members per car. */
  squad: 3,
};

/** People on the raised railway's trains. */
export const RAIL_RIDE = {
  /** Police and gang backup come by train when a platform the next train stops
   *  at is this close (mm) to where they're going; otherwise by car. */
  arriveNear: 30000,
  /** Percent of a hit on someone aboard a train that gets through the carriage. */
  passThrough: 35,
  /** Hit chance, percent of the usual, shooting from a moving train. */
  rideBy: 60,
};

/** Traffic cars for a city of this many tiles across (0 when traffic is off). */
export function trafficFor(size: number): number {
  return Math.max(4, Math.floor((size * size) / 2400));
}

/** How far off a police car placed in the testing ground starts driving in (mm). */
export const PLACED_CAR_FROM = 30000;
