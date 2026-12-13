// Cars: how they drive and who fits in. Distances in millimetres, speeds in
// millimetres per tick (20 ticks a second), times in ticks.

export const VEHICLE = {
  /** Body size: length along the road and width across it. */
  length: 4000,
  width: 2000,
  /** Traffic speed, and when it flees gunfire. */
  cruise: 260,
  flee: 420,
  /** Speed of a car the squad drives. */
  drive: 400,
  /** Speed gained or lost per tick. */
  accel: 30,
  /** Seats; the first in drives. */
  seats: 4,
  /** How close an agent has to get to climb in. */
  board: 3000,
  /** A car this far ahead in the same lane stops traffic. */
  carAhead: 6500,
  /** Someone on foot this far ahead in the lane stops a car. */
  footAhead: 3200,
  /** After waiting this long behind something, a car squeezes past for a while. */
  waitPast: 60,
  pastFor: 30,
  /** Traffic flees gunfire and explosions this much further out than people do. */
  fearExtra: 10000,
  /** Ticks a car keeps fleeing after the last frightening event. */
  fleeFor: 240,

  // ---- damage
  /** Body strength. Gunfire that misses its target and lands on a car, Fire
   *  here on a car, blasts and crashes wear it down. */
  hp: 300,
  /** At or below this it catches fire: anyone inside bails out. */
  burnAt: 120,
  /** A burning car explodes after this many ticks unless the fire is put out. */
  burnFor: 400,
  /** Blast radius and damage at the centre (falls off to nothing at the edge). */
  blast: 6000,
  blastDamage: 90,
  /** Damage a blast does to other cars it reaches (chain reactions). */
  blastCars: 150,
  /** Percent of a shot at someone inside a car that gets through to them; the car takes the rest. */
  passThrough: 30,

  // ---- from the car
  /** Accuracy shooting from a moving car (percent of normal); stopped, it's normal. */
  driveBy: 55,
  /** Running someone over: least speed that hurts, and damage per 100 speed. */
  hitSpeed: 120,
  hitDamage: 28,
  /** Damage the car takes per person hit, and the share of its speed it keeps. */
  hitSelf: 12,
  hitKeepPct: 70,

  // ---- arriving by car
  /** Police and gang cars start this far from where they're going (mm, along the roads). */
  arriveFrom: 70000,
};

/** Paint index of a police car, and of a gang car (after the six traffic colours). */
export const PAINT_POLICE = 6;
export const PAINT_GANG = 7;

/** Gangs call in backup by car while they hunt the squad. */
export const GANG_BACKUP = {
  /** Ticks between backup cars while any gang hunts (0 = never). */
  every: 900,
  /** Most backup cars in one city. */
  max: 3,
  /** Gang members per car. */
  squad: 3,
};

/** Traffic cars for a city of this many tiles across (0 when traffic is off). */
export function trafficFor(size: number): number {
  return Math.max(4, Math.floor((size * size) / 2400));
}
