// SPDX-License-Identifier: Apache-2.0
// The shock lasso drawn (sim lasso.ts; Chris, 2026-12-22: "a blue staticky
// electrical line ... if it lands, it sticks with the target, and maybe even
// shows a little bit of like electrical sheen jumping around over its
// surface"): a crackling blue line from the holder's hand to a loop round the
// captive's chest and arms, sparks jumping over them; a loop fired flies out
// along the line, and one that misses crackles past and fades. Redrawn every
// frame with fresh jitter, so it flickers while the game is paused too.

import * as THREE from 'three';
import { LASSO } from '#theme/content/combat.ts';
import { unitById, type Unit } from '../../sim/index.ts';
import { standY } from '../height.ts';
import { intelShown } from '../visibility.ts';
import { mm, type ViewState } from './kit.ts';

/** Chest and hand heights (m) the line runs between. */
const CHEST = 1.15;
const HAND = 1.1;
/** Kinks along a line, how far they jump sideways (m), and the loop's size (m). */
const KINKS = 14;
const JUMP = 0.09;
const LOOP_R = 0.32;
const LOOP_KINKS = 18;
/** Sparks jumping over a captive, and how long each (m). */
const SPARKS = 6;
const SPARK = 0.22;
/** Line segments held at most (two points each). */
const CAPACITY = 4000;
const CORE = 0xbff4ff;
const GLOW = 0x2f9dff;

export class LassoFx {
  private core: THREE.LineSegments;
  private glow: THREE.LineSegments;
  private corePos = new Float32Array(CAPACITY * 6);
  private glowPos = new Float32Array(CAPACITY * 6);
  private coreN = 0;
  private glowN = 0;
  private view: ViewState;

  constructor(view: ViewState) {
    this.view = view;
    const make = (positions: Float32Array, color: number, opacity: number) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
      geo.setDrawRange(0, 0);
      const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false });
      const lines = new THREE.LineSegments(geo, mat);
      lines.frustumCulled = false;
      lines.renderOrder = 5;
      return lines;
    };
    this.core = make(this.corePos, CORE, 0.95);
    this.glow = make(this.glowPos, GLOW, 0.75);
    view.scene.add(this.glow, this.core);
  }

  private seg(core: boolean, ax: number, ay: number, az: number, bx: number, by: number, bz: number): void {
    const n = core ? this.coreN : this.glowN;
    if (n >= CAPACITY) return;
    const out = core ? this.corePos : this.glowPos;
    out.set([ax, ay, az, bx, by, bz], n * 6);
    if (core) this.coreN++;
    else this.glowN++;
  }

  /** A crackling line from a to b: a jagged core and a looser glow beside it, `upTo` of the way along. */
  private bolt(ax: number, ay: number, az: number, bx: number, by: number, bz: number, upTo = 1): void {
    for (const core of [true, false]) {
      const jump = core ? JUMP : JUMP * 2.2;
      let px = ax;
      let py = ay;
      let pz = az;
      const steps = Math.max(1, Math.ceil(KINKS * upTo));
      for (let k = 1; k <= steps; k++) {
        const f = Math.min(upTo, k / KINKS);
        const end = k === steps;
        const qx = ax + (bx - ax) * f + (end && upTo >= 1 ? 0 : (Math.random() - 0.5) * 2 * jump);
        const qy = ay + (by - ay) * f + (end && upTo >= 1 ? 0 : (Math.random() - 0.5) * 2 * jump);
        const qz = az + (bz - az) * f + (end && upTo >= 1 ? 0 : (Math.random() - 0.5) * 2 * jump);
        this.seg(core, px, py, pz, qx, qy, qz);
        px = qx;
        py = qy;
        pz = qz;
      }
    }
  }

  /** The loop round someone's chest and arms, and sparks jumping over them. */
  private wrap(x: number, y: number, z: number): void {
    for (const [h, r] of [
      [0, LOOP_R],
      [-0.22, LOOP_R * 0.95],
    ]) {
      let prev: [number, number, number] | null = null;
      for (let k = 0; k <= LOOP_KINKS; k++) {
        const a = (k / LOOP_KINKS) * Math.PI * 2;
        const rr = r + (Math.random() - 0.5) * 0.06;
        const p: [number, number, number] = [x + Math.cos(a) * rr, y + h + (Math.random() - 0.5) * 0.05, z + Math.sin(a) * rr];
        if (prev) this.seg(true, prev[0], prev[1], prev[2], p[0], p[1], p[2]);
        prev = p;
      }
    }
    for (let k = 0; k < SPARKS; k++) {
      // a spark leaps between two points on the body, head to knees
      const a = Math.random() * Math.PI * 2;
      const sx = x + Math.cos(a) * 0.25;
      const sz = z + Math.sin(a) * 0.25;
      const sy = y - 0.6 + Math.random() * 1.1;
      const b = a + (Math.random() - 0.5) * 1.4;
      this.bolt(sx, sy, sz, x + Math.cos(b) * 0.25, sy + (Math.random() - 0.5) * SPARK * 2, z + Math.sin(b) * 0.25);
    }
  }

  private chest(unit: Unit, height: number): [number, number, number] {
    const map = this.view.world.map;
    return [mm(unit.x), standY(map, unit.layer, unit.x, unit.y) + height, mm(unit.y)];
  }

  /** Lines for this frame: every line held, and loops fired lately (alpha: the way into the next tick). */
  sync(alpha: number): void {
    this.coreN = 0;
    this.glowN = 0;
    const world = this.view.world;
    for (const holder of world.units) {
      if (!holder.towing || holder.hp <= 0) continue;
      const captive = unitById(world, holder.towing);
      if (!captive) continue;
      const [hx, hy, hz] = this.chest(holder, HAND);
      const [cx, cy, cz] = this.chest(captive, CHEST);
      this.bolt(hx, hy, hz, cx, cy, cz);
      this.wrap(cx, cy, cz);
    }
    for (const zap of world.zaps) {
      const holder = unitById(world, zap.by);
      const prey = unitById(world, zap.to);
      if (!holder || !prey) continue;
      if (!intelShown(world, this.view.fogMode, prey.x, prey.y) && !intelShown(world, this.view.fogMode, holder.x, holder.y)) continue;
      const age = world.tick - zap.at + alpha;
      const [hx, hy, hz] = this.chest(holder, HAND);
      let [tx, ty, tz] = this.chest(prey, CHEST);
      if (!zap.hit) {
        // a miss crackles past them, a little to one side
        const dx = tx - hx;
        const dz = tz - hz;
        const len = Math.hypot(dx, dz) || 1;
        tx += (-dz / len) * 0.9 + (dx / len) * 1.2;
        tz += (dx / len) * 0.9 + (dz / len) * 1.2;
        ty -= 0.3;
      }
      const flying = Math.min(1, age / LASSO.fly);
      if (flying < 1 || !zap.hit) {
        if (!zap.hit && age > LASSO.fly && Math.random() < (age - LASSO.fly) / (LASSO.show - LASSO.fly)) continue;
        this.bolt(hx, hy, hz, tx, ty, tz, flying);
      }
    }
    for (const [lines, n] of [
      [this.core, this.coreN],
      [this.glow, this.glowN],
    ] as const) {
      lines.geometry.setDrawRange(0, n * 2);
      (lines.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      lines.visible = n > 0;
    }
  }
}
