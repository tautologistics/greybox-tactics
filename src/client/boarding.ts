// SPDX-License-Identifier: Apache-2.0
// Getting in and out of vehicles: which car or train carriage is under the
// pointer, and sending the selection to climb in, board or get off. A car or
// carriage is only pickable where the scene draws it.

import { type Vehicle, PARKED, TRAFFIC, unitById, AGENT, issue, type Mover, trainsAt, type Unit, servesLane, trainState, CAR_ORDINARY } from '../sim/index.ts';
import { game } from './state.ts';
import { selected, scene, rig } from './stage.ts';
import { settings } from './settings.ts';
import { toast } from './status.ts';
import { refreshButtons } from './controls.ts';
import { floorTop } from './height.ts';
import { carShown, raisedMoverShown } from './visibility.ts';

/** A car under the ground point (x, z) in metres that the selection could climb into. */
export function carAt(x: number, z: number): Vehicle | null {
  const px = x * 1000;
  const pz = z * 1000;
  for (const car of game.world.vehicles) {
    if (car.mode !== PARKED && car.mode !== TRAFFIC && !car.riders.length) continue;
    // wrecks, burning cars and police or gang cars can't be taken
    if (car.wreck || car.burn || car.role !== CAR_ORDINARY) continue;
    if (!carShown(game.world, settings.fogMode, car)) continue;
    const ax = Math.abs(car.fx) > Math.abs(car.fy);
    const hx = (ax ? 2000 : 1000) + 500;
    const hz = (ax ? 1000 : 2000) + 500;
    if (Math.abs(px - car.x) <= hx && Math.abs(pz - car.y) <= hz) {
      // a car the whole selection already rides: that's a drive, not a climb
      if ([...selected].every((id) => unitById(game.world, id)?.ride === car.id)) return null;
      return car;
    }
  }
  return null;
}

export function enterCar(car: Vehicle): void {
  const ids = [...selected].filter((id) => {
    const unit = unitById(game.world, id);
    return unit && unit.hp > 0 && unit.kind === AGENT && !unit.ride;
  });
  if (!ids.length) return;
  const free = 4 - car.riders.length;
  if (free <= 0) return toast('That car is full');
  issue(game.world, { t: 'enter', ids: ids.sort((a, b) => a - b), vehicle: car.id });
  scene.flashMarker(car.x / 1000, car.y / 1000);
  toast(ids.length > free ? `Getting in: ${free} seats, the rest wait beside it` : car.mode === TRAFFIC ? 'Taking that car' : 'Getting in');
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

/** A train carriage under the screen point, if the view draws it. */
export function trainUnder(sx: number, sy: number): Mover | null {
  const map = game.world.map;
  const line = map.rail;
  if (!line) return null;
  const cars = trainsAt(map, game.world.tick).filter((trainCar) => raisedMoverShown(game.world, settings.fogMode, line, trainCar.x, trainCar.y));
  if (!cars.length) return null;
  const top = line.height / 10 + 2.9;
  const inside = (carriage: Mover, x: number, z: number): boolean => {
    const along = Math.abs((line.vert ? z * 1000 - carriage.y : x * 1000 - carriage.x));
    const across = Math.abs((line.vert ? x * 1000 - carriage.x : z * 1000 - carriage.y));
    return along <= 4700 && across <= 1300;
  };
  const ground = rig.pointAt(sx, sy, (x, z) => (cars.some((trainCar) => inside(trainCar, x, z)) ? top : floorTop(map, x, z)));
  if (!ground || ground.y < top - 0.05) return null;
  return cars.find((trainCar) => inside(trainCar, ground.x, ground.z)) ?? null;
}

/**
 * Tap a train with agents selected: they head for the platform on that train's
 * side nearest them, from which that track still goes somewhere, and board the
 * next train going that way. When the tapped train stands at that platform and
 * they're on it, they step straight on. Riders tapping their own train do nothing.
 */
export function boardTap(sx: number, sy: number): boolean {
  const carriage = trainUnder(sx, sy);
  if (!carriage) return false;
  const map = game.world.map;
  const line = map.rail!;
  const lane = carriage.lane ?? 0;
  const us = [...selected].map((id) => unitById(game.world, id)).filter((unit): unit is Unit => !!unit && unit.hp > 0 && unit.kind === AGENT && !unit.ride);
  if (!us.length) return true;
  const cx = us.reduce((sum, unit) => sum + unit.x, 0) / us.length;
  const cy = us.reduce((sum, unit) => sum + unit.y, 0) / us.length;
  const mid = (station: number): number => line.stations[station].b0 + line.stations[station].b1;
  // only the platforms beside that train's track
  const ks = line.stations.map((_, station) => station).filter((index) => servesLane(line.stations[index], lane));
  if (!ks.length) {
    toast('That train has no platform on its side');
    return true;
  }
  const far = (station: number): number => {
    const door = line.stations[station].door;
    return Math.hypot((door % map.w) * 1000 + 500 - cx, Math.floor(door / map.w) * 1000 + 500 - cy);
  };
  // the end of the line that way takes nobody on
  // (a short line's trains turn round there and come back, so every stop takes riders)
  const last = line.shuttle ? -1 : ks.reduce((chosen, station) => ((lane === 0 ? mid(station) > mid(chosen) : mid(station) < mid(chosen)) ? station : chosen), ks[0]);
  const near = ks.reduce((chosen, station) => (far(station) < far(chosen) ? station : chosen), ks[0]);
  let best = -1;
  for (const station of ks) if ((station !== last || ks.length === 1) && (best < 0 || far(station) < far(best))) best = station;
  issue(game.world, { t: 'board', ids: us.map((unit) => unit.id).sort((a, b) => a - b), station: best, lane });
  const exitDoor = line.stations[best].door;
  scene.flashMarker((exitDoor % map.w) + 0.5, Math.floor(exitDoor / map.w) + 0.5);
  const train = trainState(map, lane, game.world.tick);
  const onIt = us.every((unit) => unit.layer === line.stations[best].roof);
  const msg =
    train?.stop === best && onIt
      ? 'Boarding'
      : near === last && near !== best
        ? 'That train ends at the station nearest them, so they head back one station to catch the next one going that way'
        : onIt
          ? 'Waiting on the platform for the next train that way'
          : 'Climbing to the platform on that side to catch the next train that way';
  toast(msg);
  return true;
}
