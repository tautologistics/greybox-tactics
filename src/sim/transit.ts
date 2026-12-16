// SPDX-License-Identifier: Apache-2.0
// Trains on the raised railway and cars on the raised expressway. Both run to a
// fixed timetable, so where each one is follows from the map and the tick alone:
// nothing to save, and replays and network peers agree without sending them.

import { ROAD_WIDTH, TILE, type GameMap, type Transit } from './map.ts';

/** A train carriage or an expressway car: centre (mm), heading (0 N, 1 E, 2 S, 3 W), paint. */
export interface Mover {
  x: number;
  y: number;
  heading: number;
  /** Which train or car (stable while it runs), for drawing. */
  id: number;
  paint: number;
  /** Trains: the track it is on now (0 with the street, 1 against it). */
  lane?: number;
}

/** Train timetable: speed (mm per tick), wait at each station, pause off the map
 *  between runs, carriages and their length and gap (mm). */
export const TRAIN = { speed: 500, dwell: 160, layover: 300, cars: 2, carLength: 8400, gap: 800, turn: 100 };
/** Expressway traffic: speed (mm per tick), one car per this much road, per lane. */
export const SKYWAY = { speed: 650, every: 26000 };

/** Lane centres across the deck: the first runs with the street (south or east), the second against it. */
function laneAt(line: Transit, lane: number): number {
  return line.road * TILE + (lane === 0 ? 2000 : (ROAD_WIDTH - 2) * TILE);
}

function heading(line: Transit, lane: number): number {
  return line.vert ? (lane === 0 ? 2 : 0) : lane === 0 ? 1 : 3;
}

function makeMover(line: Transit, lane: number, along: number, id: number, paint: number): Mover {
  const across = laneAt(line, lane);
  return line.vert ? { x: across, y: along, heading: heading(line, lane), id, paint } : { x: along, y: across, heading: heading(line, lane), id, paint };
}

/** How far along its run (mm) a train is at this time in its cycle, or -1 while it is off the map. */
function trainProgress(stops: number[], end: number, time: number): number {
  const speed = TRAIN.speed;
  let pos = 0;
  for (const stop of stops) {
    const tt = Math.floor((stop - pos + speed - 1) / speed);
    if (time < tt) return pos + time * speed;
    time -= tt;
    pos = stop;
    if (time < TRAIN.dwell) return pos;
    time -= TRAIN.dwell;
  }
  const tt = Math.floor((end - pos + speed - 1) / speed);
  return time < tt ? pos + time * speed : -1;
}

/** Where one track's train is: which run of the timetable, its middle (mm along
 *  the street, from the street's start), the station it stands at (index into
 *  m.rail.stations, -1 while moving) and the stations still ahead on this run. */
export interface TrainState {
  run: number;
  centre: number;
  stop: number;
  ahead: number[];
  /** Short lines: which of the two trains (0, 1), which way it faces (0 as it
   *  started, 1 turned round) and how far across to the other track it has slid
   *  while turning round (0-1000). Always 0 on a through line. */
  train: number;
  leg: number;
  shift: number;
}

/** Station middles (mm along the street). */
export function stationMid(station: { b0: number; b1: number }): number {
  return ((station.b0 + station.b1 + 1) * TILE) >> 1;
}

/** Whether a platform is beside this track (0 runs with the street on the west
 *  or north side, 1 against it on the east or south side). */
export function servesLane(station: { east: boolean }, lane: number): boolean {
  return station.east === (lane === 1);
}

/** A short line's stops for one track, as distance from where its run starts,
 *  and how long the run takes from start to end. */
function shuttleRun(map: GameMap, lane: number): { order: { k: number; at: number }[]; ticks: number; lo: number; len: number } {
  const line = map.rail!;
  const len = (line.vert ? map.h : map.w) * TILE;
  const train = TRAIN.cars * TRAIN.carLength + (TRAIN.cars - 1) * TRAIN.gap;
  // the whole train stays on the map: buffers a metre in from each end
  const lo = (train >> 1) + 1000;
  const order = line.stations
    .map((station, index) => ({ k: index, s: station, at: (lane === 0 ? stationMid(station) : len - stationMid(station)) - lo }))
    .filter((entry) => servesLane(entry.s, lane))
    .map(({ k, at }) => ({ k, at }))
    .sort((a, b) => a.at - b.at);
  const ticks = Math.floor((len - 2 * lo + TRAIN.speed - 1) / TRAIN.speed) + order.length * TRAIN.dwell;
  return { order, ticks, lo, len };
}

/** Ticks a short line's train spends on one track, turning round at the end
 *  included: both tracks' runs take this long, so each always has one train. */
export function shuttleHalf(map: GameMap): number {
  return Math.max(shuttleRun(map, 0).ticks, shuttleRun(map, 1).ticks) + TRAIN.turn;
}

function shuttleState(map: GameMap, lane: number, tick: number): TrainState {
  const half = shuttleHalf(map);
  const { order, lo, len } = shuttleRun(map, lane);
  const cyc = Math.floor(tick / half);
  const tt = tick % half;
  let progress = trainProgress(
    order.map((entry) => entry.at),
    len - 2 * lo,
    tt,
  );
  // at the end of its run: wait at the buffers, then cross to the other track
  if (progress < 0) progress = len - 2 * lo;
  const turning = tt - (half - TRAIN.turn);
  const here = order.find((entry) => entry.at === progress);
  const other = shuttleRun(map, 1 - lane).order.map((entry) => entry.k);
  return {
    run: cyc,
    centre: lane === 0 ? lo + progress : len - lo - progress,
    stop: here ? here.k : -1,
    // the train turns round and comes back on the other track, so riders stay aboard
    ahead: [...order.filter((entry) => entry.at > progress).map((ahead) => ahead.k), ...other],
    train: (lane + cyc) & 1,
    leg: cyc & 1,
    shift: turning > 0 ? Math.min(1000, Math.floor((turning * 1000) / TRAIN.turn)) : 0,
  };
}

/** The train on one track (0 runs with the street, 1 against it), or null while it is off the map. */
export function trainState(map: GameMap, lane: number, tick: number): TrainState | null {
  const line = map.rail;
  if (!line) return null;
  if (line.shuttle) return shuttleState(map, lane, tick);
  const len = (line.vert ? map.h : map.w) * TILE;
  const train = TRAIN.cars * TRAIN.carLength + (TRAIN.cars - 1) * TRAIN.gap;
  const lead = (train >> 1) + 2000;
  const end = len + 2 * lead;
  // stations in the order this train meets them, as distance along its run
  // only the platforms beside this track: east (or south) for the second
  const order = line.stations
    .map((station, index) => ({ k: index, s: station, at: (lane === 0 ? stationMid(station) : len - stationMid(station)) + lead }))
    .filter((entry) => servesLane(entry.s, lane))
    .map(({ k, at }) => ({ k, at }))
    .sort((a, b) => a.at - b.at);
  const stops = order.map((entry) => entry.at);
  let period = Math.floor((end + TRAIN.speed - 1) / TRAIN.speed) + TRAIN.layover;
  for (let i = 0; i < stops.length; i++) period += TRAIN.dwell;
  const phase = lane === 0 ? 0 : period >> 1;
  const run = Math.floor((tick + phase) / period);
  const progress = trainProgress(stops, end, (tick + phase) % period);
  if (progress < 0) return null;
  const here = order.find((entry) => entry.at === progress);
  return {
    run,
    centre: lane === 0 ? progress - lead : len - (progress - lead),
    stop: here ? here.k : -1,
    ahead: order.filter((entry) => entry.at > progress).map((ahead) => ahead.k),
    train: 0,
    leg: 0,
    shift: 0,
  };
}

/** Where a carriage of a train (counted from the front) is. */
export function carriageAt(map: GameMap, lane: number, train: TrainState, carriage: number): Mover {
  const line = map.rail!;
  const dir = lane === 0 ? 1 : -1;
  // carriages either side of the train's middle, which stops at each station's middle
  const along = train.centre + ((dir * (TRAIN.cars - 1 - 2 * carriage) * (TRAIN.carLength + TRAIN.gap)) >> 1);
  if (!line.shuttle) return { ...makeMover(line, lane, along, lane * 100000 + train.run * 10 + carriage, carriage === 0 ? 1 : 0), lane };
  // a short line's two trains keep their ids; turned round, the front carriage is the other one
  const phys = train.leg ? TRAIN.cars - 1 - carriage : carriage;
  const mv = makeMover(line, lane, along, 200000 + train.train * 10 + phys, carriage === 0 ? 1 : 0);
  if (train.shift) {
    // sliding across to the other track at the buffers, turning as it goes
    const shiftMm = idivT((laneAt(line, 1 - lane) - laneAt(line, lane)) * train.shift, 1000);
    if (line.vert) mv.x += shiftMm;
    else mv.y += shiftMm;
    if (train.shift >= 500) mv.heading = (mv.heading + 2) & 3;
  }
  mv.lane = lane;
  return mv;
}

function idivT(numerator: number, denominator: number): number {
  return Math.trunc(numerator / denominator);
}

/** The train carriages on the map at this tick: one train per track, each way. */
export function trainsAt(map: GameMap, tick: number): Mover[] {
  const out: Mover[] = [];
  for (const lane of [0, 1]) {
    const train = trainState(map, lane, tick);
    if (!train) continue;
    for (let carriage = 0; carriage < TRAIN.cars; carriage++) out.push(carriageAt(map, lane, train, carriage));
  }
  return out;
}

/** Cars on the expressway at this tick, both ways. */
export function skyCarsAt(map: GameMap, tick: number): Mover[] {
  const line = map.skyway;
  if (!line) return [];
  const len = (line.vert ? map.h : map.w) * TILE;
  const loop = len + 20000;
  const count = Math.max(1, Math.floor(len / SKYWAY.every));
  const gap = Math.floor(loop / count);
  const out: Mover[] = [];
  for (const lane of [0, 1]) {
    for (let i = 0; i < count; i++) {
      const jitter = ((i * 7919 + lane * 104729 + map.seed) >>> 0) % 9000;
      const run = i * gap + jitter + tick * SKYWAY.speed;
      const offset = (run % loop) - 10000;
      const along = lane === 0 ? offset : len - offset;
      // a new paint each time round, as if it were another car
      const lap = Math.floor(run / loop);
      out.push(makeMover(line, lane, along, lane * 1000 + i, (i * 3 + lap * 5 + lane) % 6));
    }
  }
  return out;
}
