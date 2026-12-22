// SPDX-License-Identifier: Apache-2.0
// Buildings, low cover, park trees and shipping containers, drawn as boxes.
//
// Two effects need care:
// - fog: a building stays hidden until the squad has seen part of it, is dimmed when out of
//   sight in full fog, and fades in rather than popping into view when the fog lifts off it;
// - see-through: a building standing between the camera and the squad (or a fight the squad
//   is in) fades to a faint ghost so the player never loses sight of their agents.
// Fading needs per-building opacity, which a single instanced mesh cannot give, so fading
// buildings move to a second "ghost" mesh whose shader reads an opacity per instance.

import * as THREE from 'three';
import { CITY_COLOURS } from '#theme/look/city.ts';
import { AGENT, CONTAINER_YARD, HOSTILE, POLICE, districtAt, landmarkAt, type GameMap } from '../../sim/index.ts';
import { segHitsBox, unitY } from '../height.ts';
import { inSquadSight } from '../visibility.ts';
import { ZERO_SCALE, emptyInstances, markInstancesChanged, scratch, smoothstep, type ViewState } from './kit.ts';

/** Building tints by district, container paint, landmark tint and the park, cover and
 *  climbable tints: the theme's (themes/starter/look/city.ts). */
const DISTRICT_TINT = CITY_COLOURS.district;
const CONTAINER_PAINT = CITY_COLOURS.containers;
const LANDMARK_TINT = CITY_COLOURS.landmark;
const TINTS = CITY_COLOURS;

/** A building in the way fades to this opacity, over this many seconds, and back over the other. */
const GHOST_OPACITY = 0.14;
const GHOST_FADE_IN = 0.35;
const GHOST_FADE_OUT = 0.5;
/** Seconds a building takes to fade in when the fog lifts off it. */
const REVEAL_FADE = 0.6;
/** Buildings lower than this (metres) are cover you can see over: they never fade. */
const SEE_THROUGH_MIN_HEIGHT = 2.2;
/** An enemy this close to an agent (mm, each axis) counts as part of the squad's fight. */
const FIGHT_RANGE = 30000;

/** One box of solid tiles of equal height on equal ground: tiles x..x+w, y..y+h, height z
 *  in decimetres standing on ground g (decimetres, 0 off the raised quarter). */
export interface BuildingBox {
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
  g: number;
}

/** Fog state of a building: never seen, explored but out of sight, or in sight. */
const UNSEEN = 0;
const EXPLORED = 1;
const IN_SIGHT = 2;

/**
 * Merge blocked tiles of equal height into as few boxes as possible: runs along each row
 * first, then identical runs down the columns. Fewer boxes means fewer instances to draw
 * and fewer to test against the camera's line of sight.
 */
function mergeIntoBoxes(map: GameMap, skipTiles: Set<number>): BuildingBox[] {
  const solid = (i: number): boolean => map.blocked[i] === 1 && !skipTiles.has(i);
  const groundOf = (i: number): number => (map.ground ? map.ground[i] : 0);
  const rows: BuildingBox[][] = [];
  for (let y = 0; y < map.h; y++) {
    const row: BuildingBox[] = [];
    let x = 0;
    while (x < map.w) {
      const i = y * map.w + x;
      if (!solid(i)) {
        x++;
        continue;
      }
      const z = map.height[i] || 10;
      const g = groundOf(i);
      let end = x + 1;
      while (end < map.w && solid(y * map.w + end) && (map.height[y * map.w + end] || 10) === z && groundOf(y * map.w + end) === g) end++;
      row.push({ x, y, w: end - x, h: 1, z, g });
      x = end;
    }
    rows.push(row);
  }
  const out: BuildingBox[] = [];
  let open = new Map<string, BuildingBox>();
  for (let y = 0; y < map.h; y++) {
    const next = new Map<string, BuildingBox>();
    for (const run of rows[y]) {
      const key = `${run.x},${run.w},${run.z},${run.g}`;
      const above = open.get(key);
      if (above && above.y + above.h === y) {
        above.h++;
        next.set(key, above);
        open.delete(key);
      } else next.set(key, run);
    }
    for (const finished of open.values()) out.push(finished);
    open = next;
  }
  for (const finished of open.values()) out.push(finished);
  return out;
}

export class Buildings {
  private boxes: BuildingBox[] = [];
  private shade: number[] = [];
  /** In a park: trees, hedges and the pond. */
  private inPark: boolean[] = [];
  /** Roofs the squad can climb onto read faintly cool. */
  private climbable: boolean[] = [];
  /** Colour multipliers per box: district, landmark or container paint. */
  private tint: number[][] = [];
  /** 1 for a building destroyed by sabotage: drawn burnt. */
  private burnt = new Uint8Array(0);
  private lastLit: boolean[] = [];
  private fogState = new Int8Array(0);
  private solidMesh!: THREE.InstancedMesh;
  /** Buildings fading in or out, drawn with an opacity each. */
  private ghostMesh!: THREE.InstancedMesh;
  private ghostOpacity!: THREE.InstancedBufferAttribute;
  /** 1 while a building is drawn by the ghost mesh instead of solid. */
  private drawnAsGhost = new Uint8Array(0);
  /** 1 while a building stands in the camera's way and should fade out. */
  private inTheWay = new Uint8Array(0);
  /** How far each building has faded out, 0 solid to 1 a faint ghost. */
  private fadeOut = new Float32Array(0);
  /** How far each building has faded in after the fog lifted, 0 unseen to 1 solid. */
  private fadeIn = new Float32Array(0);
  /** Buildings fading or faded: the only ones the per-frame fade has to look at. */
  private fading = new Set<number>();
  /** Per map tile, the building drawn there (its index in boxes, plus one), or 0. */
  private boxAt = new Int32Array(0);
  private mapW = 0;
  /** Who is kept in view, as last found: (x, chest y, z) triples, metres. */
  keepInView: number[] = [];

  private view: ViewState;

  constructor(view: ViewState) {
    this.view = view;
  }

  /** Is the building on the tile under (x, z) metres faded to see through (half way or more)?
   *  A tap there passes through it to what is behind and below, as the eye does
   *  (Chris, 2026-12-20: "When a building's transparent, clicking should pass through to
   *  whatever's below it that's solid"). */
  seeThroughAt(x: number, z: number): boolean {
    const tx = Math.floor(x);
    const tz = Math.floor(z);
    if (tx < 0 || tz < 0 || tx >= this.mapW) return false;
    const k = this.boxAt[tz * this.mapW + tx];
    return k > 0 && this.fadeOut[k - 1] >= 0.5;
  }

  /** Buildings drawn as ghosts right now. */
  get ghostCount(): number {
    return this.ghostMesh ? this.ghostMesh.count : 0;
  }

  /** Make the meshes for a new map. Car tiles are skipped: cars are drawn on their own so they can drive off. */
  build(map: GameMap, carTiles: Set<number>, group: THREE.Group): void {
    // stair treads are drawn by the stairs, as steps
    const skip = new Set(carTiles);
    for (const roof of map.roofs ?? []) for (const flight of roof.flights ?? []) for (let k = 1; k < flight.length; k++) skip.add(flight[k]);
    const boxes = mergeIntoBoxes(map, skip);
    this.boxes = boxes;
    this.shade = boxes.map((box) => {
      const metres = box.z / 10;
      return metres < 1.6 ? 0.42 : 0.5 + Math.min(0.35, metres / 60);
    });
    this.fogState = new Int8Array(boxes.length).fill(-1);
    this.climbable = boxes.map((box) => !!(map.roof && map.roof[box.y * map.w + box.x]));
    this.inPark = boxes.map((box) => !!(map.park && map.park[box.y * map.w + box.x]));
    this.tint = boxes.map((box) => {
      const landmark = landmarkAt(map, box.x, box.y);
      if (landmark && landmark.kind === CONTAINER_YARD) return CONTAINER_PAINT[(box.x * 7 + box.y * 13) % CONTAINER_PAINT.length];
      if (landmark && box.z >= 30) return LANDMARK_TINT;
      return DISTRICT_TINT[districtAt(map, box.x, box.y)] ?? DISTRICT_TINT[0];
    });
    this.mapW = map.w;
    this.boxAt = new Int32Array(map.w * map.h);
    boxes.forEach((box, k) => {
      for (let y = box.y; y < box.y + box.h; y++) for (let x = box.x; x < box.x + box.w; x++) this.boxAt[y * map.w + x] = k + 1;
    });
    this.drawnAsGhost = new Uint8Array(boxes.length);
    this.burnt = new Uint8Array(boxes.length);
    this.lastLit = boxes.map(() => true);
    this.inTheWay = new Uint8Array(boxes.length);
    this.fadeOut = new Float32Array(boxes.length);
    this.fadeIn = new Float32Array(boxes.length).fill(1);
    this.fading = new Set();

    const cube = new THREE.BoxGeometry(1, 1, 1);
    cube.translate(0.5, 0.5, 0.5);
    this.solidMesh = emptyInstances(cube, new THREE.MeshLambertMaterial({ color: 0xffffff }), boxes.length);
    this.solidMesh.count = boxes.length;
    group.add(this.solidMesh);

    const ghostGeo = cube.clone();
    const capacity = Math.max(1, boxes.length);
    this.ghostOpacity = new THREE.InstancedBufferAttribute(new Float32Array(capacity).fill(1), 1);
    ghostGeo.setAttribute('iAlpha', this.ghostOpacity);
    const ghostMat = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 1, depthWrite: false });
    // three.js materials have one opacity; this patch multiplies it by the instance's own
    ghostMat.onBeforeCompile = (shader) => {
      shader.vertexShader =
        'attribute float iAlpha;\nvarying float vAlpha;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vAlpha = iAlpha;');
      shader.fragmentShader =
        'varying float vAlpha;\n' + shader.fragmentShader.replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( diffuse, opacity * vAlpha );');
    };
    this.ghostMesh = emptyInstances(ghostGeo, ghostMat, capacity);
    this.ghostMesh.renderOrder = 6;
    group.add(this.ghostMesh);
  }

  /** Solid matrix for building i: zero size while unseen or drawn as a ghost. */
  private placeSolid(i: number): void {
    const box = this.boxes[i];
    const show = this.fogState[i] > UNSEEN && !this.drawnAsGhost[i];
    const size = show ? scratch.scale.set(box.w, box.z / 10, box.h) : ZERO_SCALE;
    this.solidMesh.setMatrixAt(i, scratch.matrix.compose(scratch.pos.set(box.x, box.g / 10, box.y), scratch.quat.identity(), size));
  }

  /**
   * Recolour and show or hide buildings for the squad's current vision.
   * animate: fade in buildings the fog lifts off (not when the player switches fog mode,
   * where everything should change at once).
   */
  applyFog(hideUnseen: boolean, dimOutOfSight: boolean, animate: boolean): void {
    const map = this.view.world.map;
    const vision = this.view.world.vision;
    const colour = new THREE.Color();
    let changed = false;
    this.boxes.forEach((box, i) => {
      let state = IN_SIGHT;
      if (hideUnseen) {
        state = UNSEEN;
        for (let y = box.y; y < box.y + box.h && state < IN_SIGHT; y++) {
          for (let x = box.x; x < box.x + box.w; x++) {
            const tile = y * map.w + x;
            if (vision.vis[tile]) {
              state = IN_SIGHT;
              break;
            }
            if (vision.seen[tile]) state = EXPLORED;
          }
        }
      }
      if (state === this.fogState[i]) return;
      if (animate && this.fogState[i] === UNSEEN && state > UNSEEN) {
        this.fadeIn[i] = 0;
        this.drawnAsGhost[i] = 1;
        this.fading.add(i);
      }
      this.fogState[i] = state;
      changed = true;
      this.placeSolid(i);
      const lit = state === IN_SIGHT || !dimOutOfSight;
      this.lastLit[i] = lit;
      this.solidMesh.setColorAt(i, this.colourOf(i, lit, colour));
    });
    if (changed) markInstancesChanged(this.solidMesh);
  }

  /** Draw the buildings standing on these tiles burnt (a building destroyed by sabotage). */
  scorch(cells: number[]): void {
    if (!this.solidMesh) return;
    for (const tile of cells) {
      const k = this.boxAt[tile];
      if (!k || this.burnt[k - 1]) continue;
      this.burnt[k - 1] = 1;
      this.solidMesh.setColorAt(k - 1, this.colourOf(k - 1, this.lastLit[k - 1] ?? true, scratch.color));
    }
    markInstancesChanged(this.solidMesh);
  }

  /** Park water reads blue, hedges and trees green; low cover warm; climbable roofs cool; the rest by district. */
  private colourOf(i: number, lit: boolean, out: THREE.Color): THREE.Color {
    const metres = this.boxes[i].z / 10;
    const shade = this.shade[i] * (lit ? 1 : TINTS.unseen);
    const tinted = (rgb: number[]) => out.setRGB(shade * rgb[0], shade * rgb[1], shade * rgb[2]);
    if (this.burnt[i]) return tinted(TINTS.scorched);
    if (this.inPark[i]) return tinted(metres < 0.75 ? TINTS.water : metres < 1.65 ? TINTS.hedge : TINTS.tree);
    if (metres < 1.65 && metres > 0.6) return tinted(TINTS.cover);
    if (this.climbable[i]) return tinted(TINTS.climbable);
    const tint = this.tint[i];
    return out.setRGB(shade * tint[0], shade * tint[1], shade * tint[2] * (lit ? TINTS.seenBlue : TINTS.unseenBlue));
  }

  /**
   * Find the buildings that cut the line from the camera to a living agent, or to an enemy
   * in sight near one. Those fade to ghosts so the squad and its fight stay visible.
   * Run every few frames: it tests every building against every such unit.
   */
  findBuildingsInTheWay(camera: THREE.Camera, enabled: boolean): void {
    const world = this.view.world;
    if (!world || !this.boxes.length) return;
    const targets: number[] = [];
    if (enabled) {
      const agents = world.units.filter((other) => other.kind === AGENT && other.hp > 0);
      for (const unit of world.units) {
        if (unit.hp <= 0) continue;
        let keepInView = unit.kind === AGENT;
        if (!keepInView && (unit.kind === HOSTILE || unit.kind === POLICE) && inSquadSight(world, unit.x, unit.y))
          keepInView = agents.some((agent) => Math.abs(agent.x - unit.x) < FIGHT_RANGE && Math.abs(agent.y - unit.y) < FIGHT_RANGE);
        if (!keepInView) continue;
        const x = unit.x / 1000;
        const z = unit.y / 1000;
        targets.push(x, unitY(world.map, unit, unit.x, unit.y) + 1.0, z);
      }
    }
    this.keepInView = targets;
    const eye = camera.getWorldPosition(scratch.pos);
    const [ex, ey, ez] = [eye.x, eye.y, eye.z];
    for (let i = 0; i < this.boxes.length; i++) {
      const box = this.boxes[i];
      const top = box.z / 10;
      let blocks = 0;
      if (targets.length && this.fogState[i] > UNSEEN && top >= SEE_THROUGH_MIN_HEIGHT) {
        for (let at = 0; at < targets.length && !blocks; at += 3) {
          if (segHitsBox(ex, ey, ez, targets[at], targets[at + 1], targets[at + 2], box.x, box.g / 10, box.y, box.x + box.w, box.g / 10 + top, box.y + box.h)) blocks = 1;
        }
      }
      this.inTheWay[i] = blocks;
      if (blocks) this.fading.add(i);
    }
  }

  /** Draw every building solid (true), as a unit on the street sees it, with
   *  none faded for the overhead camera; false puts the fades back. For a view
   *  drawn from someone's eyes (Scene.renderInset). Cheap: only fading
   *  buildings change. */
  solidView(on: boolean): void {
    if (!this.ghostMesh) return;
    let changed = false;
    for (const i of this.fading) {
      if (!this.drawnAsGhost[i]) continue;
      this.drawnAsGhost[i] = 0;
      this.placeSolid(i);
      this.drawnAsGhost[i] = 1;
      if (!on) this.placeSolid(i);
      changed = true;
    }
    this.ghostMesh.visible = !on;
    if (changed) this.solidMesh.instanceMatrix.needsUpdate = true;
  }

  /**
   * Every frame: ease each building in the way towards a faint ghost, each one no longer in
   * the way back to solid, and each one the fog just lifted off from nothing to solid.
   */
  fade(dt: number): void {
    if (!this.ghostMesh) return;
    let solidChanged = false;
    let count = 0;
    for (const i of this.fading) {
      const wantGhost = this.inTheWay[i] && this.fogState[i] > UNSEEN ? 1 : 0;
      const out = wantGhost ? Math.min(1, this.fadeOut[i] + dt / GHOST_FADE_IN) : Math.max(0, this.fadeOut[i] - dt / GHOST_FADE_OUT);
      this.fadeOut[i] = out;
      let reveal = this.fadeIn[i];
      if (reveal < 1) {
        reveal = this.fogState[i] > UNSEEN ? Math.min(1, reveal + dt / REVEAL_FADE) : 1;
        this.fadeIn[i] = reveal;
      }
      const asGhost = out > 0 || reveal < 1 ? 1 : 0;
      if (asGhost !== this.drawnAsGhost[i]) {
        this.drawnAsGhost[i] = asGhost;
        this.placeSolid(i);
        solidChanged = true;
      }
      if (!asGhost) {
        if (!wantGhost) this.fading.delete(i);
        continue;
      }
      const box = this.boxes[i];
      this.ghostMesh.setMatrixAt(count, scratch.matrix.compose(scratch.pos.set(box.x, box.g / 10, box.y), scratch.quat.identity(), scratch.scale.set(box.w, box.z / 10, box.h)));
      this.solidMesh.getColorAt(i, scratch.color);
      this.ghostMesh.setColorAt(count, scratch.color);
      this.ghostOpacity.setX(count, (1 - (1 - GHOST_OPACITY) * smoothstep(out)) * smoothstep(reveal));
      count++;
    }
    if (solidChanged) this.solidMesh.instanceMatrix.needsUpdate = true;
    this.ghostMesh.count = count;
    if (count) {
      markInstancesChanged(this.ghostMesh);
      this.ghostOpacity.needsUpdate = true;
    }
  }
}
