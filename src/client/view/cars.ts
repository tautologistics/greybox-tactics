// SPDX-License-Identifier: Apache-2.0
// Cars on the street: traffic, parked cars, police and gang cars, fire engines and
// ambulances, and the squad's own car. Each is two boxes, a body and a cabin, so their
// direction reads from above. Which cars show under fog is decided by carShown, shared
// with tapping on cars, so the player can only tap a car they can see.

import * as THREE from 'three';
import { CAR_COLOURS } from '#theme/look/vehicles.ts';
import { CAR_AMBULANCE, CAR_FIRE, CAR_GANG, CAR_POLICE, type Vehicle } from '../../sim/index.ts';
import { carShown, isSquadCar } from '../visibility.ts';
import { standY } from '../height.ts';
import { ACCENT, UNIT_SCALE, disposeMesh, emptyInstances, markInstancesChanged, mm, scratch, type ViewState } from './kit.ts';

/** Ordinary car colours and dark roofs: the theme's (themes/starter/look/vehicles.ts). */
export const CAR_PAINT = CAR_COLOURS.paint;
export const CAR_ROOF = CAR_COLOURS.roof;
const SQUAD_CAR = CAR_COLOURS.squad;
/** Police and gang cars arrive after the world is built: leave room for them. */
const SPARE_CARS = 16;
/** Milliseconds per flicker of a burning car. */
const FLAME_FLICKER_MS = 110;

/** A car's body and cabin, shared by street cars and the expressway's. */
export function carGeometries(): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const body = new THREE.BoxGeometry(1.9, 0.9, 3.9);
  body.translate(0, 0.55, 0);
  const cabin = new THREE.BoxGeometry(1.6, 0.55, 2.0);
  cabin.translate(0, 1.27, -0.25);
  return [body, cabin];
}

/** A theme colour pair as [body, roof]. */
function pair(colours: number[]): [number, number] {
  return [colours[0], colours[1]];
}

/** Body and roof colour by role: police blue with a white roof, gang purple, fire red, ambulance white with a red roof. */
function carColours(car: Vehicle, squadSelected: boolean, flickerOn: boolean): [number, number] {
  if (car.wreck) return pair(CAR_COLOURS.wreck);
  if (car.burn) return pair(flickerOn ? CAR_COLOURS.burning : CAR_COLOURS.burningDim);
  if (isSquadCar(car)) return [squadSelected ? ACCENT : SQUAD_CAR, CAR_ROOF];
  switch (car.role) {
    case CAR_POLICE:
      return pair(CAR_COLOURS.police);
    case CAR_GANG:
      return pair(CAR_COLOURS.gang);
    case CAR_FIRE:
      return pair(CAR_COLOURS.fire);
    case CAR_AMBULANCE:
      return pair(CAR_COLOURS.ambulance);
    default:
      return [CAR_PAINT[car.paint % CAR_PAINT.length], CAR_ROOF];
  }
}

export class Cars {
  private bodies: THREE.InstancedMesh | null = null;
  private cabins: THREE.InstancedMesh | null = null;
  private capacity = 0;

  private view: ViewState;

  constructor(view: ViewState) {
    this.view = view;
  }

  /** Make room for the world's cars and the ones that may drive in later. */
  build(group: THREE.Group): void {
    disposeMesh(this.bodies);
    disposeMesh(this.cabins);
    this.capacity = Math.max(1, this.view.world.vehicles.length + SPARE_CARS);
    const [body, cabin] = carGeometries();
    this.bodies = emptyInstances(body, new THREE.MeshLambertMaterial({ color: 0xffffff }), this.capacity);
    this.cabins = emptyInstances(cabin, new THREE.MeshLambertMaterial({ color: 0xffffff }), this.capacity);
    group.add(this.bodies, this.cabins);
  }

  /** Draw the cars the player can see, smoothed between ticks (prev holds each car's [x, y]). */
  sync(prev: Float64Array, alpha: number, selected: Set<number>, group: THREE.Group): void {
    const world = this.view.world;
    if (world.vehicles.length > this.capacity) this.build(group);
    const bodies = this.bodies;
    const cabins = this.cabins;
    if (!bodies || !cabins) return;
    const flickerOn = (Math.floor(performance.now() / FLAME_FLICKER_MS) & 1) === 1;
    let count = 0;
    world.vehicles.forEach((car, i) => {
      const hasPrev = prev.length > i * 2 + 1;
      const px = hasPrev ? prev[i * 2] : car.x;
      const py = hasPrev ? prev[i * 2 + 1] : car.y;
      const x = px + (car.x - px) * alpha;
      const y = py + (car.y - py) * alpha;
      if (!carShown(world, this.view.fogMode, car, x, y)) return;
      scratch.quat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, Math.atan2(car.fx, car.fy));
      scratch.matrix.compose(scratch.pos.set(mm(x), world.map.ground ? standY(world.map, 0, x, y) : 0, mm(y)), scratch.quat, UNIT_SCALE);
      bodies.setMatrixAt(count, scratch.matrix);
      cabins.setMatrixAt(count, scratch.matrix);
      const [paint, roof] = carColours(car, car.riders.some((id) => selected.has(id)), flickerOn);
      bodies.setColorAt(count, scratch.color.setHex(paint));
      cabins.setColorAt(count, scratch.color.setHex(roof));
      count++;
    });
    bodies.count = cabins.count = count;
    markInstancesChanged(bodies);
    markInstancesChanged(cabins);
  }
}
