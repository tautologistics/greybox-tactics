// SPDX-License-Identifier: Apache-2.0
// Every station in the animation lab and where each stands. The first five
// run along x = 0 to 8.5; the turning stations and the standing figure are
// in a column at x = -11; the grenade station throws along x from
// (-11.5, -12), across the far end of the floor. The carved stairs stand
// beyond the stairs at z = 11.5, the fire escapes off to the right at x = 19,
// and the runner aiming while it moves beyond them at (19, -9), its post
// toward the ladder.

import * as THREE from 'three';
import { ShapeStation } from './shape.ts';
import { GrenadeStation } from './throwStation.ts';
import { LadderStation, LoopStation, ShootStation, type Station, StairsStation, Track } from './stations.ts';
import { CornerStation, ShuttleStation } from './turns.ts';
import { carvedStairsStation, fireEscapeStation, stepsStation } from './courses.ts';
import { AimStation } from './aimStation.ts';

export function makeStations(): Station[] {
  return [
    new LoopStation('Walk', new THREE.Vector3(0, 0, -6.2), new Track(4, 1.6), 'walk'),
    new LoopStation('Run', new THREE.Vector3(0, 0, -1), new Track(5, 2.4), 'run'),
    new StairsStation(new THREE.Vector3(0, 0, 4.8)),
    new LadderStation(new THREE.Vector3(8.5, 0, -4.5)),
    // set back so its post, 10 m off, stands where the 5 m one did, clear of the ladder
    new ShootStation(new THREE.Vector3(8.5, 0, 9.5)),
    new CornerStation(new THREE.Vector3(-11.5, 0, -5)),
    new ShuttleStation(new THREE.Vector3(-11.5, 0, 2)),
    new ShapeStation(new THREE.Vector3(-11.5, 0, 7)),
    new GrenadeStation(new THREE.Vector3(-11.5, 0, -12)),
    // beyond the stairs; and off to the right of the ladder and the shooter
    carvedStairsStation(new THREE.Vector3(-1, 0, 11.5)),
    stepsStation(new THREE.Vector3(19, 0, 12.5)),
    fireEscapeStation(new THREE.Vector3(19, 0, 4)),
    new AimStation(new THREE.Vector3(19, 0, -9)),
  ];
}
