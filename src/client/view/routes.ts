// SPDX-License-Identifier: Apache-2.0
// The routes of moving agents: a line along the path still ahead, a dot at each waypoint
// still to reach (larger and amber where the agent will wait), and, while paused for
// planning, a dot where each agent ends up.
// Routes go over roofs and walkways, so the line follows the height of each stretch.

import * as THREE from 'three';
import { AGENT, LEG } from '../../sim/index.ts';
import { floorTop, routeRoof, routeY } from '../height.ts';
import { ACCENT, HOLD, mm, type ViewState } from './kit.ts';
import { unitPose } from './units.ts';

/** Room in the line buffer: 12 agents x 128 path points x one segment (6 floats) each. */
const PATH_FLOATS = 12 * 128 * 6;

export class Routes {
  private lines: THREE.LineSegments;
  private dots = new THREE.Group();
  private dotPool: THREE.Mesh[] = [];
  private dotGeometry = new THREE.CircleGeometry(0.2, 16).rotateX(-Math.PI / 2);
  private waypointMat = new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.9, depthTest: false, depthWrite: false });
  /** A hold point on a route: agents wait there until released. */
  private holdMat = new THREE.MeshBasicMaterial({ color: HOLD, transparent: true, opacity: 0.95, depthTest: false, depthWrite: false });
  private dotsUsed = 0;

  private view: ViewState;

  constructor(view: ViewState) {
    this.view = view;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(PATH_FLOATS), 3).setUsage(THREE.DynamicDrawUsage));
    geo.setDrawRange(0, 0);
    this.lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.55, depthTest: false }));
    this.lines.renderOrder = 9;
    this.lines.frustumCulled = false;
    view.scene.add(this.lines, this.dots);
  }

  /**
   * Show routes for the selected agents that are moving, or for every agent while paused
   * for planning (planAll), which also marks where each one ends up. showLines draws the path.
   */
  sync(prev: Float64Array, alpha: number, selected: Set<number>, showLines: boolean, planAll: boolean): void {
    const world = this.view.world;
    const map = world.map;
    const segments: number[] = [];
    this.dotsUsed = 0;
    world.units.forEach((unit, i) => {
      if (unit.kind !== AGENT || unit.hp <= 0 || !unit.moving) return;
      const isSelected = selected.has(unit.id);
      if (!isSelected && !planAll) return;
      // waypoints still ahead on this route
      for (let at = 0; at < unit.legs.length; at += LEG) {
        if (unit.legs[at + 2] <= unit.pathIdx) continue;
        const hold = !!unit.legs[at + 3];
        this.dot(mm(unit.legs[at]), mm(unit.legs[at + 1]), hold ? this.holdMat : this.waypointMat, hold ? 1.6 : 1);
      }
      const path = unit.path;
      if (planAll && path.length >= 2) this.dot(mm(path[path.length - 2]), mm(path[path.length - 1]), this.waypointMat, isSelected ? 1.3 : 0.9);
      if (!showLines && !planAll) return;
      const pose = unitPose(world, unit, i, prev, alpha);
      let [lastX, lastY, lastZ] = [pose.x, pose.floor, pose.z];
      let fromRoof = unit.layer;
      for (let at = unit.pathIdx; at < path.length; at += 2) {
        const x = mm(path[at]);
        const z = mm(path[at + 1]);
        const toRoof = at + 3 < path.length ? routeRoof(map, path[at + 2], path[at + 3]) : 0;
        const y = routeY(map, path[at], path[at + 1], fromRoof, toRoof);
        segments.push(lastX, lastY + 0.05, lastZ, x, y + 0.05, z);
        fromRoof = routeRoof(map, path[at], path[at + 1]);
        [lastX, lastY, lastZ] = [x, y, z];
      }
    });
    for (let index = this.dotsUsed; index < this.dotPool.length; index++) this.dotPool[index].visible = false;
    const geo = this.lines.geometry;
    const positions = geo.getAttribute('position') as THREE.BufferAttribute;
    const floatCount = Math.min(segments.length, PATH_FLOATS);
    (positions.array as Float32Array).set(segments.length > floatCount ? segments.slice(0, floatCount) : segments);
    positions.needsUpdate = true;
    geo.setDrawRange(0, Math.floor(floatCount / 3));
  }

  private dot(x: number, z: number, material: THREE.Material, size: number): void {
    let mesh = this.dotPool[this.dotsUsed];
    if (!mesh) {
      mesh = new THREE.Mesh(this.dotGeometry, material);
      mesh.renderOrder = 10;
      this.dotPool.push(mesh);
      this.dots.add(mesh);
    }
    mesh.visible = true;
    mesh.material = material;
    mesh.scale.setScalar(size);
    mesh.position.set(x, floorTop(this.view.world.map, x, z) + 0.04, z);
    this.dotsUsed++;
  }
}
