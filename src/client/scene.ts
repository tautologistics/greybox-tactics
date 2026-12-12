// Graybox renderer. Reads sim state, never writes it. Sim millimetres map to
// metres: sim x -> world x, sim y -> world z.

import * as THREE from 'three';
import { AGENT, isRoad, type GameMap, type World } from '../sim/index.ts';

export const ACCENT = 0x1fb6ff;
const AGENT_H = 0.9;
const PATH_FLOATS = 12 * 128 * 6;

export function mm(v: number): number {
  return v / 1000;
}

function makeRoadTexture(m: GameMap): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = m.w;
  c.height = m.h;
  const g = c.getContext('2d')!;
  const img = g.createImageData(m.w, m.h);
  for (let y = 0; y < m.h; y++) {
    for (let x = 0; x < m.w; x++) {
      const i = (y * m.w + x) * 4;
      const road = isRoad(x, y);
      const v = road ? 58 : 84;
      img.data[i] = v;
      img.data[i + 1] = v;
      img.data[i + 2] = v + 4;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Run-length merge blocked tiles of equal height along rows, then down columns. */
function buildingBoxes(m: GameMap): { x: number; y: number; w: number; h: number; z: number }[] {
  const rows: { x: number; y: number; w: number; h: number; z: number }[][] = [];
  for (let y = 0; y < m.h; y++) {
    const row: { x: number; y: number; w: number; h: number; z: number }[] = [];
    let x = 0;
    while (x < m.w) {
      const i = y * m.w + x;
      if (!m.blocked[i]) {
        x++;
        continue;
      }
      const z = m.height[i] || 10;
      let x2 = x + 1;
      while (x2 < m.w && m.blocked[y * m.w + x2] && (m.height[y * m.w + x2] || 10) === z) x2++;
      row.push({ x, y, w: x2 - x, h: 1, z });
      x = x2;
    }
    rows.push(row);
  }
  // merge vertically identical runs
  const out: { x: number; y: number; w: number; h: number; z: number }[] = [];
  const open = new Map<string, { x: number; y: number; w: number; h: number; z: number }>();
  for (let y = 0; y < m.h; y++) {
    const next = new Map<string, { x: number; y: number; w: number; h: number; z: number }>();
    for (const r of rows[y]) {
      const key = `${r.x},${r.w},${r.z}`;
      const prev = open.get(key);
      if (prev && prev.y + prev.h === y) {
        prev.h++;
        next.set(key, prev);
        open.delete(key);
      } else {
        next.set(key, r);
      }
    }
    for (const v of open.values()) out.push(v);
    open.clear();
    for (const [k, v] of next) open.set(k, v);
  }
  for (const v of open.values()) out.push(v);
  return out;
}

function ring(inner: number, outer: number, color: number, opacity = 1): THREE.Mesh {
  const geo = new THREE.RingGeometry(inner, outer, 32);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthTest: false,
    depthWrite: false,
  });
  const r = new THREE.Mesh(geo, mat);
  r.renderOrder = 10;
  return r;
}

interface AgentView {
  id: number;
  body: THREE.Mesh;
  ring: THREE.Mesh;
}

export class Scene {
  scene = new THREE.Scene();
  renderer: THREE.WebGLRenderer;
  private world!: World;
  private mapGroup = new THREE.Group();
  private agentViews: AgentView[] = [];
  private civMesh!: THREE.InstancedMesh;
  private civCap = 0;
  private pathLines: THREE.LineSegments;
  private ghostGroup = new THREE.Group();
  private ghostPool: THREE.Mesh[] = [];
  private arrow: THREE.Mesh;
  private marker: THREE.Mesh;
  private markerT = 0;
  private incidentGroup = new THREE.Group();
  private wpGroup = new THREE.Group();
  private wpPool: THREE.Mesh[] = [];
  private wpGeo = new THREE.CircleGeometry(0.2, 16).rotateX(-Math.PI / 2);
  private wpMat = new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.9, depthTest: false, depthWrite: false });
  private incidentPool: THREE.Group[] = [];
  private tmpM = new THREE.Matrix4();
  private tmpQ = new THREE.Quaternion();
  private tmpS = new THREE.Vector3();
  private tmpP = new THREE.Vector3();
  private agentMat = new THREE.MeshLambertMaterial({ color: 0xd8d8d8 });
  private agentSelMat = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x0a3d5c });
  private civMat = new THREE.MeshLambertMaterial({ color: 0x8a8a8a });
  private agentGeo: THREE.BufferGeometry;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.scene.background = new THREE.Color(0x1c1d20);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x404048, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(0.6, 1, 0.35);
    this.scene.add(sun);
    this.scene.add(this.mapGroup, this.ghostGroup, this.incidentGroup, this.wpGroup);

    // agent body with a nose so facing reads at a glance
    const body = new THREE.BoxGeometry(0.7, AGENT_H, 0.7);
    body.translate(0, AGENT_H / 2, 0);
    const nose = new THREE.BoxGeometry(0.22, 0.22, 0.3);
    nose.translate(0, AGENT_H * 0.7, 0.45);
    this.agentGeo = mergeGeos([body, nose]);

    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(PATH_FLOATS), 3).setUsage(THREE.DynamicDrawUsage));
    pg.setDrawRange(0, 0);
    this.pathLines = new THREE.LineSegments(
      pg,
      new THREE.LineBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.55, depthTest: false }),
    );
    this.pathLines.renderOrder = 9;
    this.pathLines.frustumCulled = false;
    this.scene.add(this.pathLines);

    const arrowShape = new THREE.Shape();
    arrowShape.moveTo(-0.5, 0);
    arrowShape.lineTo(0.5, 0);
    arrowShape.lineTo(0.5, 2.2);
    arrowShape.lineTo(1.2, 2.2);
    arrowShape.lineTo(0, 3.6);
    arrowShape.lineTo(-1.2, 2.2);
    arrowShape.lineTo(-0.5, 2.2);
    arrowShape.closePath();
    const ag = new THREE.ShapeGeometry(arrowShape);
    ag.rotateX(Math.PI / 2); // shape +y -> world +z
    this.arrow = new THREE.Mesh(
      ag,
      new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.6, depthTest: false, side: THREE.DoubleSide }),
    );
    this.arrow.renderOrder = 11;
    this.arrow.visible = false;
    this.scene.add(this.arrow);

    this.marker = ring(0.2, 0.55, ACCENT);
    this.marker.visible = false;
    this.scene.add(this.marker);
  }

  setWorld(w: World): void {
    this.world = w;
    // clear map group
    for (const c of [...this.mapGroup.children]) {
      this.mapGroup.remove(c);
      disposeTree(c);
    }
    const m = w.map;
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(m.w, m.h),
      new THREE.MeshLambertMaterial({ map: makeRoadTexture(m) }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(m.w / 2, 0, m.h / 2);
    this.mapGroup.add(ground);
    const grid = new THREE.GridHelper(m.w, m.w, 0x4a4a50, 0x4a4a50);
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.18;
    grid.position.set(m.w / 2, 0.01, m.h / 2);
    this.mapGroup.add(grid);

    const boxes = buildingBoxes(m);
    const geo = new THREE.BoxGeometry(1, 1, 1);
    geo.translate(0.5, 0.5, 0.5);
    const mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: 0xffffff }), boxes.length);
    const col = new THREE.Color();
    boxes.forEach((b, i) => {
      const hm = b.z / 10;
      this.tmpM.compose(this.tmpP.set(b.x, 0, b.y), this.tmpQ.identity(), this.tmpS.set(b.w, hm, b.h));
      mesh.setMatrixAt(i, this.tmpM);
      const shade = hm < 1.6 ? 0.42 : 0.5 + Math.min(0.35, hm / 60);
      col.setRGB(shade, shade, shade * 1.03);
      mesh.setColorAt(i, col);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    this.mapGroup.add(mesh);

    this.rebuildUnits();
  }

  rebuildUnits(): void {
    for (const a of this.agentViews) {
      this.scene.remove(a.body, a.ring);
    }
    this.agentViews = [];
    for (const u of this.world.units) {
      if (u.kind !== AGENT) continue;
      const body = new THREE.Mesh(this.agentGeo, this.agentMat);
      const r = ring(0.48, 0.62, 0xbfbfbf, 0.9);
      this.scene.add(body, r);
      this.agentViews.push({ id: u.id, body, ring: r });
    }
    const civs = this.world.units.length - this.agentViews.length;
    if (!this.civMesh || civs > this.civCap) {
      if (this.civMesh) {
        this.scene.remove(this.civMesh);
        this.civMesh.dispose();
      }
      this.civCap = Math.max(64, civs + 32);
      const g = new THREE.BoxGeometry(0.5, 0.7, 0.5);
      g.translate(0, 0.35, 0);
      this.civMesh = new THREE.InstancedMesh(g, this.civMat, this.civCap);
      this.civMesh.frustumCulled = false;
      this.scene.add(this.civMesh);
    }
  }

  /**
   * Draw units at interpolated positions. prev holds [x,y] per unit index from
   * the previous tick; alpha in [0,1].
   */
  syncUnits(prev: Float64Array, alpha: number, selected: Set<number>, showPaths: boolean): void {
    const w = this.world;
    if (this.agentViews.length + 0 !== w.units.filter((u) => u.kind === AGENT).length) this.rebuildUnits();
    let ci = 0;
    let ai = 0;
    let wi = 0;
    const pts: number[] = [];
    for (let i = 0; i < w.units.length; i++) {
      const u = w.units[i];
      const px = prev[i * 2];
      const py = prev[i * 2 + 1];
      const x = mm(px + (u.x - px) * alpha);
      const z = mm(py + (u.y - py) * alpha);
      const yaw = Math.atan2(u.fx, u.fy);
      if (u.kind === AGENT) {
        const v = this.agentViews[ai++];
        const sel = selected.has(u.id);
        v.body.position.set(x, 0, z);
        v.body.rotation.y = yaw;
        v.body.material = sel ? this.agentSelMat : this.agentMat;
        v.ring.position.set(x, 0.02, z);
        (v.ring.material as THREE.MeshBasicMaterial).color.setHex(sel ? ACCENT : 0xbfbfbf);
        (v.ring.material as THREE.MeshBasicMaterial).opacity = sel ? 1 : 0.55;
        if (sel && u.moving) {
          // waypoints still ahead on this unit's route
          for (let k = 0; k < u.legs.length; k += 3) {
            if (u.legs[k + 2] <= u.pathIdx) continue;
            let m = this.wpPool[wi];
            if (!m) {
              m = new THREE.Mesh(this.wpGeo, this.wpMat);
              m.renderOrder = 10;
              this.wpPool.push(m);
              this.wpGroup.add(m);
            }
            m.visible = true;
            m.position.set(mm(u.legs[k]), 0.04, mm(u.legs[k + 1]));
            wi++;
          }
        }
        if (showPaths && sel && u.moving) {
          let lx = x;
          let lz = z;
          for (let k = u.pathIdx; k < u.path.length; k += 2) {
            const nx = mm(u.path[k]);
            const nz = mm(u.path[k + 1]);
            pts.push(lx, 0.05, lz, nx, 0.05, nz);
            lx = nx;
            lz = nz;
          }
        }
      } else {
        this.tmpQ.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, yaw);
        this.tmpM.compose(this.tmpP.set(x, 0, z), this.tmpQ, this.tmpS.set(1, 1, 1));
        this.civMesh.setMatrixAt(ci++, this.tmpM);
      }
    }
    for (let k = wi; k < this.wpPool.length; k++) this.wpPool[k].visible = false;
    this.civMesh.count = ci;
    this.civMesh.instanceMatrix.needsUpdate = true;
    const g = this.pathLines.geometry;
    const attr = g.getAttribute('position') as THREE.BufferAttribute;
    const n = Math.min(pts.length, PATH_FLOATS);
    (attr.array as Float32Array).set(pts.length > n ? pts.slice(0, n) : pts);
    attr.needsUpdate = true;
    g.setDrawRange(0, Math.floor(n / 3));
  }

  /** Ghost slots and facing arrow for an order preview; null hides it. */
  setPreview(p: { cx: number; cy: number; fx: number; fy: number; slots: [number, number][] } | null, showArrow: boolean): void {
    if (!p) {
      this.ghostGroup.visible = false;
      this.arrow.visible = false;
      return;
    }
    this.ghostGroup.visible = true;
    while (this.ghostPool.length < p.slots.length) {
      const g = ring(0.3, 0.5, ACCENT, 0.75);
      this.ghostPool.push(g);
      this.ghostGroup.add(g);
    }
    this.ghostPool.forEach((g, i) => {
      g.visible = i < p.slots.length;
      if (g.visible) g.position.set(mm(p.slots[i][0]), 0.03, mm(p.slots[i][1]));
    });
    this.arrow.visible = showArrow;
    if (showArrow) {
      this.arrow.position.set(mm(p.cx), 0.04, mm(p.cy));
      this.arrow.rotation.y = Math.atan2(p.fx, p.fy);
    }
  }

  flashMarker(x: number, z: number): void {
    this.marker.position.set(x, 0.03, z);
    this.marker.visible = true;
    this.markerT = 0;
  }

  updateIncidents(): void {
    const list = this.world.incidents;
    while (this.incidentPool.length < list.length) {
      const g = new THREE.Group();
      const r = ring(1.2, 1.6, 0xff4d4d, 0.9);
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.12, 30, 8),
        new THREE.MeshBasicMaterial({ color: 0xff4d4d, transparent: true, opacity: 0.35, depthWrite: false }),
      );
      beam.position.y = 15;
      g.add(r, beam);
      this.incidentPool.push(g);
      this.incidentGroup.add(g);
    }
    this.incidentPool.forEach((g, i) => {
      g.visible = i < list.length;
      if (g.visible) g.position.set(mm(list[i].x), 0, mm(list[i].y));
    });
  }

  render(camera: THREE.Camera, dt: number, time: number): void {
    if (this.marker.visible) {
      this.markerT += dt;
      const s = 1 + this.markerT * 3;
      this.marker.scale.set(s, 1, s);
      (this.marker.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - this.markerT * 2);
      if (this.markerT > 0.5) this.marker.visible = false;
    }
    const pulse = 1 + 0.15 * Math.sin(time * 6);
    for (const g of this.incidentPool) g.children[0].scale.set(pulse, 1, pulse);
    this.renderer.render(this.scene, camera);
  }

  resize(w: number, h: number): void {
    this.renderer.setSize(w, h, false);
  }
}

function mergeGeos(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  for (const g of geos) {
    const ng = g.index ? g.toNonIndexed() : g;
    pos.push(...(ng.getAttribute('position').array as Float32Array));
    nor.push(...(ng.getAttribute('normal').array as Float32Array));
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return out;
}

function disposeTree(o: THREE.Object3D): void {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
    else if (mat) {
      const mm2 = mat as THREE.MeshLambertMaterial;
      if (mm2.map) mm2.map.dispose();
      mat.dispose();
    }
  });
}
