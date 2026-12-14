// Getting in and out of vehicles: which car or train carriage is under the
// pointer, and sending the selection to climb in, board or get off. A car or
// carriage is only pickable where the scene draws it.

import { type Vehicle, PARKED, TRAFFIC, unitById, AGENT, issue, type Mover, trainsAt, type Unit, servesLane, trainState } from '../sim/index.ts';
import { game } from './state.ts';
import { selected, scene, rig } from './stage.ts';
import { settings } from './settings.ts';
import { toast } from './status.ts';
import { refreshButtons } from './controls.ts';
import { roofTop } from './height.ts';

/** A car under the ground point (x, z) in metres that the selection could climb into. */
export function carAt(x: number, z: number): Vehicle | null {
  const px = x * 1000;
  const pz = z * 1000;
  for (const v of game.world.vehicles) {
    if (v.mode !== PARKED && v.mode !== TRAFFIC && !v.riders.length) continue;
    // wrecks, burning cars and police or gang cars can't be taken
    if (v.wreck || v.burn || v.role) continue;
    if (!carShown(v)) continue;
    const ax = Math.abs(v.fx) > Math.abs(v.fy);
    const hx = (ax ? 2000 : 1000) + 500;
    const hz = (ax ? 1000 : 2000) + 500;
    if (Math.abs(px - v.x) <= hx && Math.abs(pz - v.y) <= hz) {
      // a car the whole selection already rides: that's a drive, not a climb
      if ([...selected].every((id) => unitById(game.world, id)?.ride === v.id)) return null;
      return v;
    }
  }
  return null;
}

/** Drawn and pickable: as the scene shows cars (a crewed police or gang car only in sight). */
export function carShown(v: Vehicle): boolean {
  if (v.riders.length > 0 && v.role === 0) return true;
  const m = game.world.map;
  const i = Math.floor(v.y / 1000) * m.w + Math.floor(v.x / 1000);
  if ((v.role === 1 || v.role === 2) && v.riders.length > 0 && !v.wreck) return settings.fogMode === 'off' || !!game.world.vision.vis[i];
  return (settings.fogMode !== 'explored' && settings.fogMode !== 'full') || !!game.world.vision.seen[i];
}

export function visTile(x: number, y: number): boolean {
  const m = game.world.map;
  const tx = Math.floor(x / 1000);
  const ty = Math.floor(y / 1000);
  return tx >= 0 && ty >= 0 && tx < m.w && ty < m.h && !!game.world.vision.vis[ty * m.w + tx];
}

export function enterCar(v: Vehicle): void {
  const ids = [...selected].filter((id) => {
    const u = unitById(game.world, id);
    return u && u.hp > 0 && u.kind === AGENT && !u.ride;
  });
  if (!ids.length) return;
  const free = 4 - v.riders.length;
  if (free <= 0) return toast('That car is full');
  issue(game.world, { t: 'enter', ids: ids.sort((a, b) => a - b), vehicle: v.id });
  scene.flashMarker(v.x / 1000, v.y / 1000);
  toast(ids.length > free ? `Getting in: ${free} seats, the rest wait beside it` : v.mode === TRAFFIC ? 'Taking that car' : 'Getting in');
}

export function exitSelected(): void {
  const ids = [...selected].filter((id) => unitById(game.world, id)?.ride).sort((a, b) => a - b);
  if (!ids.length) return toast('Nobody selected is in a car or on a train');
  issue(game.world, { t: 'exit', ids });
  const train = ids.some((id) => unitById(game.world, id)!.ride < 0);
  const car = ids.some((id) => unitById(game.world, id)!.ride > 0);
  toast(train && car ? 'Out of the car, and off the train at the next station' : train ? 'Getting off at the next station' : 'Out of the car');
  refreshButtons();
}

/** A train carriage under the screen point, if the squad can see it. */
export function trainUnder(sx: number, sy: number): Mover | null {
  const m = game.world.map;
  const r = m.rail;
  if (!r) return null;
  const cars = trainsAt(m, game.world.tick).filter((c) => settings.fogMode === 'off' || visTile(c.x, c.y));
  if (!cars.length) return null;
  const top = r.h / 10 + 2.9;
  const inside = (c: Mover, x: number, z: number): boolean => {
    const along = Math.abs((r.vert ? z * 1000 - c.y : x * 1000 - c.x));
    const across = Math.abs((r.vert ? x * 1000 - c.x : z * 1000 - c.y));
    return along <= 4700 && across <= 1300;
  };
  const g = rig.pointAt(sx, sy, (x, z) => (cars.some((c) => inside(c, x, z)) ? top : roofTop(m, x, z)));
  if (!g || g.y < top - 0.05) return null;
  return cars.find((c) => inside(c, g.x, g.z)) ?? null;
}

/**
 * Tap a train with agents selected: they head for the platform on that train's
 * side nearest them, from which that track still goes somewhere, and board the
 * next train going that way. When the tapped train stands at that platform and
 * they're on it, they step straight on. Riders tapping their own train do nothing.
 */
export function boardTap(sx: number, sy: number): boolean {
  const c = trainUnder(sx, sy);
  if (!c) return false;
  const m = game.world.map;
  const r = m.rail!;
  const lane = c.lane ?? 0;
  const us = [...selected].map((id) => unitById(game.world, id)).filter((u): u is Unit => !!u && u.hp > 0 && u.kind === AGENT && !u.ride);
  if (!us.length) return true;
  const cx = us.reduce((a, u) => a + u.x, 0) / us.length;
  const cy = us.reduce((a, u) => a + u.y, 0) / us.length;
  const mid = (k: number): number => r.stations[k].b0 + r.stations[k].b1;
  // only the platforms beside that train's track
  const ks = r.stations.map((_, k) => k).filter((k) => servesLane(r.stations[k], lane));
  if (!ks.length) {
    toast('That train has no platform on its side');
    return true;
  }
  const far = (k: number): number => {
    const d = r.stations[k].door;
    return Math.hypot((d % m.w) * 1000 + 500 - cx, Math.floor(d / m.w) * 1000 + 500 - cy);
  };
  // the end of the line that way takes nobody on
  // (a short line's trains turn round there and come back, so every stop takes riders)
  const last = r.shuttle ? -1 : ks.reduce((a, k) => ((lane === 0 ? mid(k) > mid(a) : mid(k) < mid(a)) ? k : a), ks[0]);
  const near = ks.reduce((a, k) => (far(k) < far(a) ? k : a), ks[0]);
  let best = -1;
  for (const k of ks) if ((k !== last || ks.length === 1) && (best < 0 || far(k) < far(best))) best = k;
  issue(game.world, { t: 'board', ids: us.map((u) => u.id).sort((a, b) => a - b), station: best, lane });
  const d = r.stations[best].door;
  scene.flashMarker((d % m.w) + 0.5, Math.floor(d / m.w) + 0.5);
  const t = trainState(m, lane, game.world.tick);
  const onIt = us.every((u) => u.layer === r.stations[best].roof);
  const msg =
    t?.stop === best && onIt
      ? 'Boarding'
      : near === last && near !== best
        ? 'That train ends at the station nearest them, so they head back one station to catch the next one going that way'
        : onIt
          ? 'Waiting on the platform for the next train that way'
          : 'Climbing to the platform on that side to catch the next train that way';
  toast(msg);
  return true;
}
