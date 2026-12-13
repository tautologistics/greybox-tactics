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
};

/** Traffic cars for a city of this many tiles across (0 when traffic is off). */
export function trafficFor(size: number): number {
  return Math.max(4, Math.floor((size * size) / 2400));
}
