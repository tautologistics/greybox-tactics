// SPDX-License-Identifier: Apache-2.0
// Fixtures (sim fixtures.ts): a device is drawn as a squat cabinet with a lit
// panel, dark and tipped over once destroyed; a destroyed building is drawn
// scorched (the buildings view does that, told here when one goes).

import * as THREE from 'three';
import { FIX_BUILDING, FIX_DEVICE } from '../../sim/index.ts';
import { standY } from '../height.ts';
import { groundShown } from '../visibility.ts';
import { disposeTree, mm, type ViewState } from './kit.ts';

/** Cabinet size (m): across, tall, deep; FIXTURE.deviceHeight in the sim is its cover. */
const CABINET = [0.9, 1.4, 0.6];
const BODY = 0x3a4048;
const PANEL = 0x35e0ff;
const WRECK = 0x1b1b1b;
/** Milliseconds per blink of the panel. */
const BLINK_MS = 700;

export class FixtureView {
  private devices = new Map<number, { root: THREE.Group; panel: THREE.MeshBasicMaterial; body: THREE.MeshLambertMaterial; wreck: boolean }>();
  /** Buildings already drawn scorched. */
  private scorched = new Set<number>();
  private view: ViewState;
  private scorch: (cells: number[]) => void;

  constructor(view: ViewState, scorch: (cells: number[]) => void) {
    this.view = view;
    this.scorch = scorch;
  }

  build(group: THREE.Group): void {
    for (const device of this.devices.values()) disposeTree(device.root);
    this.devices.clear();
    this.scorched.clear();
    const world = this.view.world;
    for (const fixture of world.fixtures) {
      if (fixture.kind !== FIX_DEVICE) continue;
      const root = new THREE.Group();
      const body = new THREE.MeshLambertMaterial({ color: BODY });
      const cabinet = new THREE.Mesh(new THREE.BoxGeometry(CABINET[0], CABINET[1], CABINET[2]), body);
      cabinet.position.y = CABINET[1] / 2;
      const panel = new THREE.MeshBasicMaterial({ color: PANEL });
      // a lit strip on each long face, so it reads from any side
      for (const side of [-1, 1]) {
        const strip = new THREE.Mesh(new THREE.BoxGeometry(CABINET[0] * 0.7, 0.12, 0.02), panel);
        strip.position.set(0, CABINET[1] * 0.75, side * (CABINET[2] / 2 + 0.011));
        root.add(strip);
      }
      root.add(cabinet);
      root.position.set(mm(fixture.x), world.map.ground ? standY(world.map, 0, fixture.x, fixture.y) : 0, mm(fixture.y));
      group.add(root);
      this.devices.set(fixture.id, { root, panel, body, wreck: false });
    }
  }

  sync(): void {
    const world = this.view.world;
    const blink = (Math.floor(performance.now() / BLINK_MS) & 1) === 1;
    for (const fixture of world.fixtures) {
      if (fixture.kind === FIX_BUILDING) {
        if (fixture.wreck && !this.scorched.has(fixture.id)) {
          this.scorched.add(fixture.id);
          this.scorch(fixture.cells);
        }
        continue;
      }
      const device = this.devices.get(fixture.id);
      if (!device) continue;
      device.root.visible = groundShown(world, this.view.fogMode, fixture.x, fixture.y);
      if (fixture.wreck && !device.wreck) {
        device.wreck = true;
        device.body.color.setHex(WRECK);
        device.panel.color.setHex(WRECK);
        device.root.rotation.z = 0.35;
        device.root.scale.y = 0.7;
      }
      if (!fixture.wreck) device.panel.color.setHex(blink ? PANEL : 0x147080);
    }
  }
}
