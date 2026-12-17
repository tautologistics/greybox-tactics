// SPDX-License-Identifier: Apache-2.0
// The raised railway and expressway: their decks, the trains and the expressway's cars.
//
// Decks are drawn as a row of one-metre pieces so each piece can show or hide with the fog
// on the ground beneath it. Trains and expressway cars follow the same rule: they run high
// above the street, so they show wherever the ground under them is shown, not only in
// sight (in-sight-only made them pop in and out every block). Who rides a carriage is
// intel, though: a carriage is tinted for its riders only while the squad can see it.

import * as THREE from 'three';
import { TRAIN_COLOURS } from '#theme/look/vehicles.ts';
import { AGENT, POLICE, ROAD_WIDTH, skyCarsAt, trainsAt, type GameMap, type Mover, type Transit } from '../../sim/index.ts';
import { FOG_MODES, groundShownUnderLine, inSquadSight, raisedMoverShown } from '../visibility.ts';
import { ACCENT, UNIT_SCALE, disposeMesh, emptyInstances, markInstancesChanged, mergeGeometries, mm, scratch, type ViewState } from './kit.ts';
import { CAR_PAINT, CAR_ROOF, carGeometries } from './cars.ts';

/** Most trains on the line at once (one each way, with room to spare). */
const MAX_TRAINS = 8;
/** A carriage this close (mm, each axis) to a rider is the one carrying them. */
const RIDER_REACH = 1500;
/** Carriage tints: the squad aboard (the accent while selected), gang or police aboard. */
const SQUAD_ABOARD = TRAIN_COLOURS.squadAboard;
const POLICE_ABOARD = TRAIN_COLOURS.policeAboard;
const GANG_ABOARD = TRAIN_COLOURS.gangAboard;
const NO_TINT = -1;

/** One deck, drawn as one piece per metre along its length. */
interface Deck {
  mesh: THREE.InstancedMesh;
  line: Transit;
  /** Across the deck, from metre `from` to metre `to` of the street. */
  from: number;
  to: number;
  length: number;
}

export class RaisedTransit {
  private decks: Deck[] = [];
  /** Vision version and fog mode the decks were last shown for. */
  private decksShownFor = -1;
  private trains: THREE.InstancedMesh | null = null;
  private skyBodies: THREE.InstancedMesh | null = null;
  private skyCabins: THREE.InstancedMesh | null = null;

  private view: ViewState;

  constructor(view: ViewState) {
    this.view = view;
  }

  build(map: GameMap, group: THREE.Group): void {
    disposeMesh(this.trains);
    disposeMesh(this.skyBodies);
    disposeMesh(this.skyCabins);
    this.trains = this.skyBodies = this.skyCabins = null;
    for (const deck of this.decks) disposeMesh(deck.mesh);
    this.decks = [];
    this.decksShownFor = -1;
    this.addDeck(map, map.rail, 1, ROAD_WIDTH - 1, true, group);
    this.addDeck(map, map.skyway, 0, ROAD_WIDTH, false, group);
    this.showDecks();
    const plain = (): THREE.Material => new THREE.MeshLambertMaterial({ color: 0xffffff });
    if (map.rail) {
      const carriage = new THREE.BoxGeometry(1.9, 2.8, 8.4);
      carriage.translate(0, 1.45, 0);
      this.trains = emptyInstances(carriage, plain(), MAX_TRAINS);
      group.add(this.trains);
    }
    if (map.skyway) {
      // two lanes with a car every 26 m or so, and a little room for bunching
      const room = 2 * Math.max(1, Math.floor((map.skyway.vert ? map.h : map.w) / 26)) + 2;
      const [body, cabin] = carGeometries();
      this.skyBodies = emptyInstances(body, plain(), room);
      this.skyCabins = emptyInstances(cabin, plain(), room);
      group.add(this.skyBodies, this.skyCabins);
    }
  }

  /** A deck slab with low walls along both edges, and rails for trains; see-through enough that people under it stay in view. */
  private addDeck(map: GameMap, line: Transit | undefined, from: number, to: number, rails: boolean, group: THREE.Group): void {
    if (!line) return;
    const height = line.height / 10;
    const parts: THREE.BufferGeometry[] = [];
    // one metre-long piece; lo..hi is its span across the street
    const slab = (lo: number, hi: number, y: number, thickness: number): void => {
      const geometry = new THREE.BoxGeometry(line.vert ? hi - lo : 1, thickness, line.vert ? 1 : hi - lo);
      geometry.translate(line.vert ? (lo + hi) / 2 : 0.5, y, line.vert ? 0.5 : (lo + hi) / 2);
      parts.push(geometry);
    };
    slab(from, to, height - 0.25, 0.5);
    slab(from, from + 0.12, height + 0.45, 0.9);
    slab(to - 0.12, to, height + 0.45, 0.9);
    if (rails) for (const offset of [1.3, 2.7, 3.3, 4.7]) slab(offset - 0.05, offset + 0.05, height + 0.06, 0.12);
    const length = line.vert ? map.h : map.w;
    const mesh = emptyInstances(
      mergeGeometries(parts),
      new THREE.MeshLambertMaterial({ color: TRAIN_COLOURS.deck, transparent: true, opacity: 0.62, depthWrite: false }),
      length,
    );
    mesh.count = length;
    mesh.renderOrder = 5;
    group.add(mesh);
    this.decks.push({ mesh, line, from, to, length });
  }

  /** Show each deck piece over ground the map shows. Cheap to call every frame: it redraws only when vision or fog mode changed. */
  showDecks(): void {
    if (!this.view.world || !this.decks.length) return;
    const key = this.view.world.vision.version * 4 + FOG_MODES.indexOf(this.view.fogMode);
    if (key === this.decksShownFor) return;
    this.decksShownFor = key;
    for (const deck of this.decks) {
      for (let along = 0; along < deck.length; along++) {
        const show = groundShownUnderLine(this.view.world, this.view.fogMode, deck.line, along, deck.from, deck.to);
        scratch.pos.set(deck.line.vert ? deck.line.road : along, 0, deck.line.vert ? along : deck.line.road);
        deck.mesh.setMatrixAt(along, scratch.matrix.compose(scratch.pos, scratch.quat.identity(), show ? UNIT_SCALE : scratch.scale.set(0, 0, 0)));
      }
      deck.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** Tint for a carriage: who rides it, as far as the squad can see. */
  private carriageTint(carriage: Mover, selected: Set<number>): number {
    const world = this.view.world;
    if (this.view.fogMode !== 'off' && !inSquadSight(world, carriage.x, carriage.y)) return NO_TINT;
    let tint = NO_TINT;
    for (const unit of world.units) {
      if (unit.ride >= 0 || unit.hp <= 0) continue;
      if (Math.abs(unit.x - carriage.x) > RIDER_REACH || Math.abs(unit.y - carriage.y) > RIDER_REACH) continue;
      // the squad's own colour wins over anyone else aboard
      if (unit.kind === AGENT) {
        if (selected.has(unit.id)) return ACCENT;
        tint = SQUAD_ABOARD;
      } else if (tint === NO_TINT) tint = unit.kind === POLICE ? POLICE_ABOARD : GANG_ABOARD;
    }
    return tint;
  }

  /** Draw trains and expressway cars where the timetable puts them, smoothed between ticks. */
  sync(alpha: number, selected: Set<number>): void {
    const world = this.view.world;
    const map = world.map;
    if (this.trains && map.rail)
      this.place(trainsAt(map, world.tick), trainsAt(map, world.tick - 1), map.rail, [this.trains], alpha, (train) => {
        const tint = this.carriageTint(train, selected);
        return [tint !== NO_TINT ? tint : train.paint ? TRAIN_COLOURS.painted : TRAIN_COLOURS.plain];
      });
    if (this.skyBodies && this.skyCabins && map.skyway)
      this.place(skyCarsAt(map, world.tick), skyCarsAt(map, world.tick - 1), map.skyway, [this.skyBodies, this.skyCabins], alpha, (car) => [
        CAR_PAINT[car.paint % CAR_PAINT.length],
        CAR_ROOF,
      ]);
  }

  /** Put each mover of a line on its meshes (one colour per mesh), where the ground beneath it is shown. */
  private place(now: Mover[], before: Mover[], line: Transit, meshes: THREE.InstancedMesh[], alpha: number, colours: (carriage: Mover) => number[]): void {
    const height = line.height / 10;
    const previous = new Map(before.map((carriage) => [carriage.id, carriage]));
    let count = 0;
    for (const mover of now) {
      const was = previous.get(mover.id) ?? mover;
      const x = was.x + (mover.x - was.x) * alpha;
      const y = was.y + (mover.y - was.y) * alpha;
      if (!raisedMoverShown(this.view.world, this.view.fogMode, line, x, y)) continue;
      if (count >= meshes[0].instanceMatrix.count) break;
      // heading is in quarter turns, 0 north
      scratch.quat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, ((2 - mover.heading) * Math.PI) / 2);
      scratch.matrix.compose(scratch.pos.set(mm(x), height, mm(y)), scratch.quat, UNIT_SCALE);
      const cs = colours(mover);
      meshes.forEach((mesh, meshIndex) => {
        mesh.setMatrixAt(count, scratch.matrix);
        mesh.setColorAt(count, scratch.color.setHex(cs[meshIndex]));
      });
      count++;
    }
    for (const mesh of meshes) {
      mesh.count = count;
      markInstancesChanged(mesh);
    }
  }
}
