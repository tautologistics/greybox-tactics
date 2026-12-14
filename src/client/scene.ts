// Graybox renderer. Reads sim state, never writes it. Sim millimetres map to
// metres: sim x -> world x, sim y -> world z.

import * as THREE from 'three';
import { AGENT, CIVILIAN, EXTRACT_RADIUS, HOSTILE, LEG, MISSION_EXTRACT, MISSION_RUNNING, POLICE, ROAD_WIDTH, CONTAINER_YARD, districtAt, isRoad, landmarkAt, skyCarsAt, trainsAt, unitById, type Mover, type Transit, type GameMap, type Incident, type World } from '../sim/index.ts';
import { EVENT_KINDS } from '../content/events.ts';
import { AWARE, POLICE_RESPONSE, SUPPRESS, WEAPONS, ZONE } from '../content/combat.ts';
import { roofTop, routeRoof, routeY, segHitsBox, standY } from './height.ts';
import { SUBGROUP_HEX } from './groups.ts';
/** Car colours: muted, so agents and enemies stand out. */
const CAR_PAINT = [0x7a3a36, 0x34506e, 0x9c9585, 0x2e2f35, 0x47684a, 0xa88a3a];
/** Building tint by district (Downtown, Housing blocks, Market, Industrial): a hint, not a paint job. */
const DISTRICT_TINT = [
  [0.93, 1.0, 1.12],
  [1.07, 1.0, 0.92],
  [1.15, 0.95, 0.84],
  [1.05, 1.03, 0.8],
];
/** Shipping container colours in the container yard. */
const CONTAINER_PAINT = [
  [1.5, 0.62, 0.42],
  [0.55, 0.85, 1.3],
  [0.6, 1.15, 0.65],
  [1.35, 1.1, 0.5],
];
/** Landmark buildings read a little brighter and cooler. */
const LANDMARK_TINT = [1.0, 1.12, 1.28];
/** Suppression at which the pinned-down mark shows. */
const SUPP_SHOW = 25;

export const ACCENT = 0x1fb6ff;
export const HOLD = 0xffb020;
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
      const road = isRoad(x, y, m);
      const v = road ? 58 : 84;
      if (m.park && m.park[y * m.w + x]) {
        // grass, with the two paths across it paved
        img.data[i] = 52;
        img.data[i + 1] = 86;
        img.data[i + 2] = 50;
      } else {
        img.data[i] = v;
        img.data[i + 1] = v;
        img.data[i + 2] = v + 4;
      }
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
function buildingBoxes(m: GameMap, skip: Set<number> = new Set()): { x: number; y: number; w: number; h: number; z: number }[] {
  const solid = (i: number): boolean => m.blocked[i] === 1 && !skip.has(i);
  const rows: { x: number; y: number; w: number; h: number; z: number }[][] = [];
  for (let y = 0; y < m.h; y++) {
    const row: { x: number; y: number; w: number; h: number; z: number }[] = [];
    let x = 0;
    while (x < m.w) {
      const i = y * m.w + x;
      if (!solid(i)) {
        x++;
        continue;
      }
      const z = m.height[i] || 10;
      let x2 = x + 1;
      while (x2 < m.w && solid(y * m.w + x2) && (m.height[y * m.w + x2] || 10) === z) x2++;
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

/** A soft round glow (white centre fading to nothing), for muzzle flashes. */
function glowTexture(): THREE.Texture {
  const n = 64;
  const px = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const r = Math.min(1, Math.hypot(x + 0.5 - n / 2, y + 0.5 - n / 2) / (n / 2));
      const a = Math.pow(1 - r, 2.2);
      const k = (y * n + x) * 4;
      px[k] = 255;
      px[k + 1] = Math.round(255 * (0.55 + 0.45 * (1 - r)));
      px[k + 2] = Math.round(255 * (0.25 + 0.75 * Math.pow(1 - r, 3)));
      px[k + 3] = Math.round(255 * a);
    }
  }
  const t = new THREE.DataTexture(px, n, n, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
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

type Box = { x: number; y: number; w: number; h: number; z: number };

/**
 * How fog of war is shown (the sim always tracks it):
 * - off: everything shown, events at their real spot
 * - intel: the city is fully shown and alive; only intel (events now, enemies
 *   later) is limited to what the squad has seen or heard
 * - explored: unexplored ground hidden; explored ground shown fully
 * - full: unexplored hidden, explored but out of sight dimmed
 */
export type FogMode = 'off' | 'intel' | 'explored' | 'full';
export const FOG_MODES: FogMode[] = ['intel', 'explored', 'full', 'off'];

/** How an incident shows: at its true place, as a heard-only echo, or not at all. */
export function incidentView(w: World, inc: Incident, fog: boolean): 'seen' | 'echo' | null {
  if (!fog) return 'seen';
  const m = w.map;
  const tx = Math.floor(inc.x / 1000);
  const ty = Math.floor(inc.y / 1000);
  if (inc.seen || w.vision.vis[ty * m.w + tx]) return 'seen';
  return inc.heard ? 'echo' : null;
}

interface AgentView {
  id: number;
  body: THREE.Mesh;
  ring: THREE.Mesh;
}

const TRACER_MAX = 96;
const MARKS_MAX = 192;
const FLASHES = 6;
/** Muzzle flash sprites alive at once, and how long one shows (seconds). */
const FLASH_SPRITES = 48;
const FLASH_LIFE = 0.07;
/** Peak brightness and reach (m) of a flash's light, which falls on the
 *  ground, walls, cars and people nearby. */
const FLASH_LIGHT = 40;
const FLASH_REACH = 8;

/** A building in the way fades to this opacity, over this many seconds, and back over the other. */
const GHOST_OPACITY = 0.14;
const GHOST_FADE_IN = 0.35;
const GHOST_FADE_OUT = 0.5;
/** Seconds a building takes to fade in when the fog lifts off it. */
const REVEAL_FADE = 0.6;

export class Scene {
  scene = new THREE.Scene();
  renderer: THREE.WebGLRenderer;
  private world!: World;
  private mapGroup = new THREE.Group();
  private agentViews: AgentView[] = [];
  /** Agent id to subgroup number (shown as the colour of the ring under them). */
  groups = new Map<number, number>();
  private civMesh!: THREE.InstancedMesh;
  private civCap = 0;
  private pathLines: THREE.LineSegments;
  private ghostGroup = new THREE.Group();
  private ghostPool: THREE.Mesh[] = [];
  private arrow: THREE.Mesh;
  private marker: THREE.Mesh;
  private markerT = 0;
  private incidentGroup = new THREE.Group();
  /** Rings for the location orders of the selected agents. */
  private dutyGroup = new THREE.Group();
  private dutyPool: THREE.Mesh[] = [];
  private carBody: THREE.InstancedMesh | null = null;
  private carTop: THREE.InstancedMesh | null = null;
  private wpGroup = new THREE.Group();
  private wpPool: THREE.Mesh[] = [];
  private wpGeo = new THREE.CircleGeometry(0.2, 16).rotateX(-Math.PI / 2);
  private wpMat = new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.9, depthTest: false, depthWrite: false });
  /** A hold point on a route: agents wait there until released. */
  private wpHoldMat = new THREE.MeshBasicMaterial({ color: HOLD, transparent: true, opacity: 0.95, depthTest: false, depthWrite: false });
  private incidentPool: THREE.Group[] = [];
  private tmpM = new THREE.Matrix4();
  private tmpQ = new THREE.Quaternion();
  private tmpS = new THREE.Vector3();
  private tmpP = new THREE.Vector3();
  private agentMat = new THREE.MeshLambertMaterial({ color: 0xd8d8d8 });
  private agentSelMat = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x0a3d5c });
  private civMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  private agentGeo: THREE.BufferGeometry;
  private agentDeadMat = new THREE.MeshLambertMaterial({ color: 0x5a5a5a });
  private hostMesh!: THREE.InstancedMesh;
  private dropMesh: THREE.InstancedMesh | null = null;
  private copMesh: THREE.InstancedMesh | null = null;
  private copCap = 0;
  private cordons: THREE.Mesh[] = [];
  /** Guarded zones: three red rings each (edge, warning, core). */
  private zoneRings: THREE.Mesh[] = [];
  /** Mission markers: target ring, extraction ring and its beacon. */
  private targetRing = ring(1.1, 1.4, 0xffc640, 0.95);
  private extractRing = ring(EXTRACT_RADIUS / 1000 - 0.2, EXTRACT_RADIUS / 1000, 0x40ff9a, 0.35);
  private beacon = new THREE.Mesh(
    new THREE.CylinderGeometry(0.12, 0.12, 14, 8, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x40ff9a, transparent: true, opacity: 0.35, depthWrite: false }),
  );
  private dropCap = 0;
  private hostCap = 0;
  private barBg!: THREE.InstancedMesh;
  private barFg!: THREE.InstancedMesh;
  private barCap = 0;
  private marks!: THREE.InstancedMesh;
  private tmpQ2 = new THREE.Quaternion();
  private zAxis = new THREE.Vector3(0, 0, 1);
  private tmpV = new THREE.Vector3();
  private camQ = new THREE.Quaternion();
  private camRight = new THREE.Vector3(1, 0, 0);
  private tracers: THREE.LineSegments;
  private flashes: THREE.PointLight[] = [];
  private flashT: number[] = [];
  /** Muzzle flash sprites: a glow at the muzzle and a short flare towards the target. */
  private flashMesh!: THREE.InstancedMesh;
  private flashFx = new Float32Array(FLASH_SPRITES * 6); // x, y, z, dir x, dir z, size
  private flashAge = new Float32Array(FLASH_SPRITES).fill(99);
  private flashK = 0;
  private camUp = new THREE.Vector3(0, 1, 0);
  private lastShotTick = -1;
  private tmpC = new THREE.Color();
  private tmpE = new THREE.Euler();
  fogMode: FogMode = 'intel';
  private fogCanvas = document.createElement('canvas');
  private fogTex!: THREE.CanvasTexture;
  private fogShown = -1;
  private boxes: Box[] = [];
  private boxShade: number[] = [];
  /** In a park: trees, hedges and the pond. */
  private boxPark: boolean[] = [];
  /** Colour multipliers per box: district, landmark or container paint. */
  private boxTint: number[][] = [];
  private boxState = new Int8Array(0);
  private buildMesh!: THREE.InstancedMesh;
  /** Faint copies of buildings that stand between the camera and the squad. */
  private ghostMesh!: THREE.InstancedMesh;
  /** 1 while a building is drawn by the ghost mesh (fading or faded) instead of solid. */
  private boxGhost = new Uint8Array(0);
  /** 1 while a building stands in the way and should fade out. */
  private boxHit = new Uint8Array(0);
  /** How far each building has faded, 0 solid to 1 a faint ghost. */
  private boxFade = new Float32Array(0);
  /** Buildings fading or faded: the only ones the per-frame fade looks at. */
  private ghostActive = new Set<number>();
  /** How far each building has faded in after the fog lifted, 0 unseen to 1 solid. */
  private boxReveal = new Float32Array(0);
  /** Fog mode the buildings were last drawn for: a mode switch shows them at once. */
  private fogModeShown = '';
  private ghostAlpha!: THREE.InstancedBufferAttribute;
  private fadeClock = 0;
  private xrayFrame = 0;
  /** Fade buildings that hide the squad or a fight from the camera. */
  xray = true;
  /** Buildings drawn as ghosts right now. */
  get ghostCount(): number {
    return this.ghostMesh ? this.ghostMesh.count : 0;
  }
  /** Accessible roofs read faintly cool; their stairs are drawn as slanted flights. */
  private boxRoof: boolean[] = [];
  private stairMesh: THREE.InstancedMesh | null = null;
  private stairTiles: number[] = [];
  private stairMats: THREE.Matrix4[] = [];
  private stairState = new Int8Array(0);
  /** Height the unit being drawn stands at, for its bars. */
  private baseY = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.scene.background = new THREE.Color(0x1c1d20);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x404048, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(0.6, 1, 0.35);
    this.scene.add(sun);
    this.scene.add(this.mapGroup, this.ghostGroup, this.incidentGroup, this.wpGroup, this.dutyGroup);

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

    // tracers for shots fired in the last few ticks
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRACER_MAX * 6), 3).setUsage(THREE.DynamicDrawUsage));
    tg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(TRACER_MAX * 6), 3).setUsage(THREE.DynamicDrawUsage));
    tg.setDrawRange(0, 0);
    this.tracers = new THREE.LineSegments(
      tg,
      new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.tracers.frustumCulled = false;
    this.tracers.renderOrder = 8;
    this.scene.add(this.tracers);
    // hit markers: an X where a shot lands on a unit, a small spark where it misses
    this.marks = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false }),
      MARKS_MAX,
    );
    this.marks.frustumCulled = false;
    this.marks.renderOrder = 9;
    this.marks.count = 0;
    this.scene.add(this.marks);
    // muzzle flashes: a fixed pool of lights so shaders never recompile mid-fight
    for (let i = 0; i < FLASHES; i++) {
      const l = new THREE.PointLight(0xffc870, 0, FLASH_REACH, 1.4);
      this.flashes.push(l);
      this.flashT.push(0);
      this.scene.add(l);
    }
    this.flashMesh = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      FLASH_SPRITES * 2,
    );
    this.flashMesh.frustumCulled = false;
    this.flashMesh.renderOrder = 9;
    this.flashMesh.count = 0;
    this.scene.add(this.flashMesh);
  }

  /** Start a muzzle flash at (x, y, z) metres, pointing along (dx, dz). */
  private addFlash(x: number, y: number, z: number, dx: number, dz: number, size: number): void {
    const i = this.flashK++ % FLASH_SPRITES;
    this.flashFx.set([x, y, z, dx, dz, size], i * 6);
    this.flashAge[i] = 0;
  }

  private syncFlashes(dt: number): void {
    this.camUp.set(0, 1, 0).applyQuaternion(this.camQ);
    let m = 0;
    for (let i = 0; i < FLASH_SPRITES; i++) {
      const age = this.flashAge[i];
      if (age >= FLASH_LIFE) continue;
      this.flashAge[i] = age + dt;
      const k = i * 6;
      const f = this.flashFx;
      const life = 1 - age / FLASH_LIFE;
      const sz = f[k + 5];
      // a round glow at the muzzle, flickering a little
      const flick = 0.85 + 0.3 * ((i * 7919 + Math.floor(age * 240)) % 5) / 4;
      this.tmpP.set(f[k], f[k + 1], f[k + 2]);
      this.tmpM.compose(this.tmpP, this.camQ, this.tmpS.set(sz * flick, sz * flick, 1));
      this.flashMesh.setMatrixAt(m, this.tmpM);
      this.flashMesh.setColorAt(m++, this.tmpC.setRGB(1 * life, 0.85 * life, 0.55 * life));
      // a short flare towards the target, turned to match its direction on screen
      this.tmpV.set(f[k + 3], 0, f[k + 4]);
      const ang = Math.atan2(this.tmpV.dot(this.camUp), this.tmpV.dot(this.camRight));
      const len = sz * 2.2;
      this.tmpP.set(f[k] + f[k + 3] * len * 0.4, f[k + 1], f[k + 2] + f[k + 4] * len * 0.4);
      this.tmpQ.copy(this.camQ).multiply(this.tmpQ2.setFromAxisAngle(this.zAxis, ang));
      this.tmpM.compose(this.tmpP, this.tmpQ, this.tmpS.set(len, sz * 0.45, 1));
      this.flashMesh.setMatrixAt(m, this.tmpM);
      this.flashMesh.setColorAt(m++, this.tmpC.setRGB(1 * life, 0.7 * life, 0.3 * life));
    }
    this.flashMesh.count = m;
    if (m) {
      this.flashMesh.instanceMatrix.needsUpdate = true;
      if (this.flashMesh.instanceColor) this.flashMesh.instanceColor.needsUpdate = true;
    }
  }

  private visAt(x: number, y: number): boolean {
    const w = this.world;
    return !!w.vision.vis[Math.floor(y / 1000) * w.map.w + Math.floor(x / 1000)];
  }

  /** The city's own life (passers-by, traffic, the dead, empty cars) shows wherever the map does:
   *  everywhere, or once explored when unexplored ground is hidden. Only living police and gangs
   *  need the squad's sight. */
  private shownAt(x: number, y: number): boolean {
    if (this.fogMode !== 'explored' && this.fogMode !== 'full') return true;
    const w = this.world;
    return !!w.vision.seen[Math.floor(y / 1000) * w.map.w + Math.floor(x / 1000)];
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

    // cars are drawn on their own, so they can drive off
    const carTiles = new Set<number>();
    for (const v of w.vehicles) for (const c of v.cells) carTiles.add(c);
    const boxes = buildingBoxes(m, carTiles);
    this.buildCars(w);
    this.buildTransit(m);
    const geo = new THREE.BoxGeometry(1, 1, 1);
    geo.translate(0.5, 0.5, 0.5);
    const mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: 0xffffff }), boxes.length);
    this.boxes = boxes;
    this.boxShade = boxes.map((b) => {
      const hm = b.z / 10;
      return hm < 1.6 ? 0.42 : 0.5 + Math.min(0.35, hm / 60);
    });
    this.boxState = new Int8Array(boxes.length).fill(-1);
    this.boxRoof = boxes.map((b) => !!(m.roof && m.roof[b.y * m.w + b.x]));
    this.boxPark = boxes.map((b) => !!(m.park && m.park[b.y * m.w + b.x]));
    this.boxTint = boxes.map((b) => {
      const lm = landmarkAt(m, b.x, b.y);
      if (lm && lm.kind === CONTAINER_YARD) return CONTAINER_PAINT[(b.x * 7 + b.y * 13) % CONTAINER_PAINT.length];
      if (lm && b.z >= 30) return LANDMARK_TINT;
      return DISTRICT_TINT[districtAt(m, b.x, b.y)] ?? DISTRICT_TINT[0];
    });
    this.buildStairs(m);
    this.buildMesh = mesh;
    // instances appear as fog lifts, so a bounding sphere computed early would cull them
    mesh.frustumCulled = false;
    this.mapGroup.add(mesh);
    this.boxGhost = new Uint8Array(boxes.length);
    this.boxHit = new Uint8Array(boxes.length);
    this.boxFade = new Float32Array(boxes.length);
    this.boxReveal = new Float32Array(boxes.length).fill(1);
    this.ghostActive = new Set();
    // ghosts fade in and out: each instance carries its own opacity
    const ghostGeo = geo.clone();
    this.ghostAlpha = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, boxes.length)).fill(1), 1);
    ghostGeo.setAttribute('iAlpha', this.ghostAlpha);
    const ghostMat = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 1, depthWrite: false });
    ghostMat.onBeforeCompile = (sh) => {
      sh.vertexShader = 'attribute float iAlpha;\nvarying float vAlpha;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vAlpha = iAlpha;');
      sh.fragmentShader = 'varying float vAlpha;\n' + sh.fragmentShader.replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( diffuse, opacity * vAlpha );');
    };
    const ghost = new THREE.InstancedMesh(ghostGeo, ghostMat, Math.max(1, boxes.length));
    ghost.count = 0;
    ghost.frustumCulled = false;
    ghost.renderOrder = 6;
    this.ghostMesh = ghost;
    this.mapGroup.add(ghost);

    // fog overlay: a map-sized alpha texture just above the ground
    this.fogCanvas.width = m.w;
    this.fogCanvas.height = m.h;
    this.fogTex = new THREE.CanvasTexture(this.fogCanvas);
    this.fogTex.magFilter = THREE.LinearFilter;
    this.fogTex.minFilter = THREE.LinearFilter;
    const fog = new THREE.Mesh(
      new THREE.PlaneGeometry(m.w, m.h),
      new THREE.MeshBasicMaterial({ map: this.fogTex, transparent: true, depthWrite: false }),
    );
    fog.rotation.x = -Math.PI / 2;
    fog.position.set(m.w / 2, 0.015, m.h / 2);
    fog.renderOrder = 2;
    this.mapGroup.add(fog);
    this.fogShown = -1;
    this.updateFog();

    this.rebuildUnits();
  }

  /** Solid matrix for building i: hidden while unseen or drawn as a ghost. */
  private placeBox(i: number): void {
    const b = this.boxes[i];
    const show = this.boxState[i] > 0 && !this.boxGhost[i];
    this.tmpM.compose(this.tmpP.set(b.x, 0, b.y), this.tmpQ.identity(), show ? this.tmpS.set(b.w, b.z / 10, b.h) : this.tmpS.set(0, 0, 0));
    this.buildMesh.setMatrixAt(i, this.tmpM);
  }

  /**
   * Buildings that cut the line from the camera to a living agent, or to an
   * enemy in sight within fighting range of one, turn into faint ghosts so the
   * squad and the fight stay visible. Low cover never fades.
   */
  private updateXray(camera: THREE.Camera): void {
    const w = this.world;
    if (!w || !this.boxes.length) return;
    const m = w.map;
    const pts: number[] = [];
    if (this.xray) {
      const ag = w.units.filter((u) => u.kind === AGENT && u.hp > 0);
      for (const u of w.units) {
        if (u.hp <= 0) continue;
        let want = u.kind === AGENT;
        if (!want && (u.kind === HOSTILE || u.kind === POLICE) && this.visAt(u.x, u.y))
          want = ag.some((a) => Math.abs(a.x - u.x) < 30000 && Math.abs(a.y - u.y) < 30000);
        if (!want) continue;
        const x = u.x / 1000;
        const z = u.y / 1000;
        pts.push(x, (u.layer ? standY(m, u.layer, x, z) : 0) + 1.0, z);
      }
    }
    camera.getWorldPosition(this.tmpP);
    const ox = this.tmpP.x;
    const oy = this.tmpP.y;
    const oz = this.tmpP.z;
    for (let i = 0; i < this.boxes.length; i++) {
      const b = this.boxes[i];
      const top = b.z / 10;
      let hit = 0;
      if (pts.length && this.boxState[i] > 0 && top >= 2.2) {
        for (let p = 0; p < pts.length && !hit; p += 3) {
          if (segHitsBox(ox, oy, oz, pts[p], pts[p + 1], pts[p + 2], b.x, 0, b.y, b.x + b.w, top, b.y + b.h)) hit = 1;
        }
      }
      this.boxHit[i] = hit;
      if (hit) this.ghostActive.add(i);
    }
  }

  /**
   * Ease each building in the way towards a faint ghost, and each one no longer in the way
   * back to solid, every frame (smoothstep over GHOST_FADE_IN / GHOST_FADE_OUT seconds).
   */
  private fadeGhosts(dt: number): void {
    if (!this.ghostMesh) return;
    let changed = false;
    let n = 0;
    const col = this.tmpC;
    for (const i of this.ghostActive) {
      const want = this.boxHit[i] && this.boxState[i] > 0 ? 1 : 0;
      let f = this.boxFade[i];
      f = want ? Math.min(1, f + dt / GHOST_FADE_IN) : Math.max(0, f - dt / GHOST_FADE_OUT);
      this.boxFade[i] = f;
      let r = this.boxReveal[i];
      if (r < 1) {
        r = this.boxState[i] > 0 ? Math.min(1, r + dt / REVEAL_FADE) : 1;
        this.boxReveal[i] = r;
      }
      const inGhost = f > 0 || r < 1 ? 1 : 0;
      if (inGhost !== this.boxGhost[i]) {
        this.boxGhost[i] = inGhost;
        this.placeBox(i);
        changed = true;
      }
      if (!inGhost) {
        if (!want) this.ghostActive.delete(i);
        continue;
      }
      const b = this.boxes[i];
      this.tmpM.compose(this.tmpP.set(b.x, 0, b.y), this.tmpQ.identity(), this.tmpS.set(b.w, b.z / 10, b.h));
      this.ghostMesh.setMatrixAt(n, this.tmpM);
      this.buildMesh.getColorAt(i, col);
      this.ghostMesh.setColorAt(n, col);
      const e = f * f * (3 - 2 * f);
      const re = r * r * (3 - 2 * r);
      this.ghostAlpha.setX(n, (1 - (1 - GHOST_OPACITY) * e) * re);
      n++;
    }
    if (changed) this.buildMesh.instanceMatrix.needsUpdate = true;
    this.ghostMesh.count = n;
    if (n) {
      this.ghostMesh.instanceMatrix.needsUpdate = true;
      if (this.ghostMesh.instanceColor) this.ghostMesh.instanceColor.needsUpdate = true;
      this.ghostAlpha.needsUpdate = true;
    }
  }

  /** Redraw the fog and building visibility when the sim's vision changes. */
  updateFog(): void {
    const w = this.world;
    const v = w.vision;
    const mode = this.fogMode;
    const hideUnseen = mode === 'explored' || mode === 'full';
    const dim = mode === 'full';
    const key = hideUnseen ? v.version * 4 + FOG_MODES.indexOf(mode) : -2 - FOG_MODES.indexOf(mode);
    if (key === this.fogShown) return;
    this.fogShown = key;
    const m = w.map;
    const g = this.fogCanvas.getContext('2d')!;
    const img = g.createImageData(m.w, m.h);
    for (let i = 0; i < m.w * m.h; i++) {
      const a = !hideUnseen || v.vis[i] ? 0 : v.seen[i] ? (dim ? 135 : 0) : 236;
      img.data[i * 4] = 6;
      img.data[i * 4 + 1] = 7;
      img.data[i * 4 + 2] = 10;
      img.data[i * 4 + 3] = a;
    }
    g.putImageData(img, 0, 0);
    this.fogTex.needsUpdate = true;
    // buildings: hidden until seen, dimmed when out of sight; ones the fog lifts off fade in
    const animate = mode === this.fogModeShown;
    this.fogModeShown = mode;
    const mesh = this.buildMesh;
    const col = new THREE.Color();
    let dirty = false;
    this.boxes.forEach((b, i) => {
      let st = 2;
      if (hideUnseen) {
        st = 0;
        for (let y = b.y; y < b.y + b.h && st < 2; y++) {
          for (let x = b.x; x < b.x + b.w; x++) {
            const k = y * m.w + x;
            if (v.vis[k]) {
              st = 2;
              break;
            }
            if (v.seen[k]) st = 1;
          }
        }
      }
      if (st === this.boxState[i]) return;
      if (animate && this.boxState[i] === 0 && st > 0) {
        this.boxReveal[i] = 0;
        this.boxGhost[i] = 1;
        this.ghostActive.add(i);
      }
      this.boxState[i] = st;
      dirty = true;
      const hm = b.z / 10;
      this.placeBox(i);
      const lit = st === 2 || !dim;
      const shade = this.boxShade[i] * (lit ? 1 : 0.5);
      // park: water blue, hedges and trees green; low obstacles (cover you can shoot over) read slightly warm
      if (this.boxPark[i]) {
        if (hm < 0.75) col.setRGB(shade * 0.55, shade * 0.8, shade * 1.4);
        else col.setRGB(shade * 0.62, shade * (hm < 1.65 ? 1.15 : 1.05), shade * 0.55);
      } else if (hm < 1.65 && hm > 0.6) col.setRGB(shade * 1.25, shade * 1.08, shade * 0.78);
      else if (this.boxRoof[i]) col.setRGB(shade * 0.86, shade * 1.0, shade * 1.14);
      else {
        const t = this.boxTint[i];
        col.setRGB(shade * t[0], shade * t[1], shade * t[2] * (lit ? 1.03 : 1.12));
      }
      mesh.setColorAt(i, col);
    });
    if (dirty) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    // stairs follow the same rule as buildings: hidden until seen
    const sm = this.stairMesh;
    if (sm) {
      let sd = false;
      this.stairTiles.forEach((t, i) => {
        const st = !hideUnseen || v.vis[t] || v.seen[t] ? 1 : 0;
        if (st === this.stairState[i]) return;
        this.stairState[i] = st;
        sd = true;
        sm.setMatrixAt(i, st ? this.stairMats[i] : this.tmpM.makeScale(0, 0, 0));
      });
      if (sd) sm.instanceMatrix.needsUpdate = true;
    }
  }

  /** One slanted flight per stair landing, from the street up to the roof edge,
   *  and the decks and rails of raised walkways. */
  private buildStairs(m: GameMap): void {
    if (this.stairMesh) {
      this.scene.remove(this.stairMesh);
      this.stairMesh.dispose();
      this.stairMesh = null;
    }
    this.stairTiles = [];
    this.stairMats = [];
    if (!m.roofs || !m.roof) return;
    const ry = new THREE.Vector3(0, 1, 0);
    const rx = new THREE.Vector3(1, 0, 0);
    const q2 = new THREE.Quaternion();
    m.roofs.forEach((r, k) => {
      const rid = k + 1;
      const H = r.height / 10;
      for (const g of r.landings) {
        const tx = g % m.w;
        const ty = (g - tx) / m.w;
        let dx = 0;
        let dy = 0;
        if (m.roof![g + 1] === rid) dx = 1;
        else if (m.roof![g - 1] === rid) dx = -1;
        else if (m.roof![g + m.w] === rid) dy = 1;
        else dy = -1;
        const len = Math.hypot(1, H);
        // a slab along +z, tilted up by the climb angle, then turned to face the wall
        this.tmpQ.setFromAxisAngle(ry, Math.atan2(dx, dy));
        q2.setFromAxisAngle(rx, -Math.atan2(H, 1));
        this.tmpQ.multiply(q2);
        const mt = new THREE.Matrix4().compose(this.tmpP.set(tx + 0.5, H / 2, ty + 0.5), this.tmpQ, this.tmpS.set(0.8, 0.14, len));
        this.stairTiles.push(g);
        this.stairMats.push(mt);
      }
    });
    // raised walkways: a slab over each open tile, with a rail along open edges
    const deck = m.deck;
    if (deck) {
      for (let t = 0; t < deck.length; t++) {
        if (!deck[t]) continue;
        const rid = m.roof[t];
        const H = m.roofs[rid - 1].height / 10;
        const tx = t % m.w;
        const ty = (t - tx) / m.w;
        this.stairTiles.push(t);
        this.stairMats.push(new THREE.Matrix4().compose(this.tmpP.set(tx + 0.5, H - 0.15, ty + 0.5), this.tmpQ.identity(), this.tmpS.set(1, 0.3, 1)));
        const sides: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        for (const [dx, dy] of sides) {
          const nx = tx + dx;
          const ny = ty + dy;
          if (nx >= 0 && ny >= 0 && nx < m.w && ny < m.h && m.roof[ny * m.w + nx] === rid) continue;
          this.stairTiles.push(t);
          this.stairMats.push(
            new THREE.Matrix4().compose(
              this.tmpP.set(tx + 0.5 + dx * 0.47, H + 0.45, ty + 0.5 + dy * 0.47),
              this.tmpQ.identity(),
              this.tmpS.set(dx ? 0.06 : 1, 0.9, dy ? 0.06 : 1),
            ),
          );
        }
      }
    }
    if (!this.stairTiles.length) return;
    const mesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshLambertMaterial({ color: 0x6f8fa0 }),
      this.stairTiles.length,
    );
    mesh.frustumCulled = false;
    this.stairState = new Int8Array(this.stairTiles.length).fill(-1);
    for (let i = 0; i < this.stairTiles.length; i++) mesh.setMatrixAt(i, this.tmpM.makeScale(0, 0, 0));
    this.stairMesh = mesh;
    this.scene.add(mesh);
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
    const hosts = this.world.units.filter((u) => u.kind === HOSTILE).length;
    if (!this.hostMesh || hosts > this.hostCap) {
      if (this.hostMesh) {
        this.scene.remove(this.hostMesh);
        this.hostMesh.dispose();
      }
      this.hostCap = Math.max(16, hosts + 8);
      this.hostMesh = new THREE.InstancedMesh(this.agentGeo, new THREE.MeshLambertMaterial({ color: 0xffffff }), this.hostCap);
      this.hostMesh.frustumCulled = false;
      this.scene.add(this.hostMesh);
    }
    const fighters = this.agentViews.length + hosts;
    if (!this.barBg || fighters > this.barCap) {
      for (const b of [this.barBg, this.barFg]) {
        if (!b) continue;
        this.scene.remove(b);
        b.dispose();
      }
      this.barCap = fighters * 4 + 64; // room for police, who arrive later
      const g = new THREE.PlaneGeometry(1, 1);
      const mk = (op: number): THREE.InstancedMesh => {
        const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: op, depthTest: false, depthWrite: false });
        const im = new THREE.InstancedMesh(g, mat, this.barCap);
        im.frustumCulled = false;
        im.count = 0;
        this.scene.add(im);
        return im;
      };
      this.barBg = mk(0.55);
      this.barBg.renderOrder = 12;
      this.barFg = mk(0.95);
      this.barFg.renderOrder = 13;
    }
    const civs = this.world.units.length - this.agentViews.length - hosts;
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
  /** planAll (while paused): every agent's route, waypoints and destination show, not only the selection's. */
  syncUnits(prev: Float64Array, alpha: number, selected: Set<number>, showPaths: boolean, planAll = false): void {
    const w = this.world;
    if (this.agentViews.length + 0 !== w.units.filter((u) => u.kind === AGENT).length) this.rebuildUnits();
    const fogged = this.fogMode !== 'off';
    let ci = 0;
    let hi = 0;
    let pi = 0;
    let bi = 0;
    let ai = 0;
    let wi = 0;
    const pts: number[] = [];
    for (let i = 0; i < w.units.length; i++) {
      const u = w.units[i];
      const px = prev[i * 2];
      const py = prev[i * 2 + 1];
      const ix = px + (u.x - px) * alpha;
      const iy = py + (u.y - py) * alpha;
      const x = mm(ix);
      const z = mm(iy);
      const yaw = Math.atan2(u.fx, u.fy);
      const dead = u.hp <= 0;
      const ly = u.layer ? standY(w.map, u.layer, ix, iy) : 0;
      this.baseY = ly;
      // aboard a train, the carriage stands for them (tinted red or blue while in sight), as for agents
      if (u.ride < 0 && u.kind !== AGENT && !dead) continue;
      if (u.kind === AGENT) {
        const v = this.agentViews[ai++];
        const sel = selected.has(u.id);
        v.body.position.set(x, ly + (dead ? 0.36 : 0), z);
        v.body.rotation.set(0, yaw, dead ? Math.PI / 2 : 0, 'YXZ');
        v.body.material = dead ? this.agentDeadMat : sel ? this.agentSelMat : this.agentMat;
        // inside a car: the car stands for them
        const out = !u.ride;
        v.body.visible = out;
        v.ring.visible = !dead && out;
        if (!dead && out) bi = this.bar(bi, x, z, u.hp / u.maxHp, sel, u.cover);
        if (!dead && out && u.weapon >= 0) bi = this.ammoBar(bi, x, z, u);
        if (!dead && out && u.supp >= SUPP_SHOW) bi = this.suppMark(bi, x, z, u.supp);
        v.ring.position.set(x, ly + 0.02, z);
        // held agents (Hold, or waiting at a hold point) get an amber ring
        // otherwise the subgroup's colour, if in one
        const sg = this.groups.get(u.id) ?? 0;
        (v.ring.material as THREE.MeshBasicMaterial).color.setHex(u.hold ? HOLD : sel ? ACCENT : SUBGROUP_HEX[sg]);
        (v.ring.material as THREE.MeshBasicMaterial).opacity = sel || u.hold ? 1 : sg ? 0.9 : 0.55;
        const plan = (sel || planAll) && !dead && u.moving;
        if (plan) {
          // waypoints still ahead on this unit's route
          for (let k = 0; k < u.legs.length; k += LEG) {
            if (u.legs[k + 2] <= u.pathIdx) continue;
            let m = this.wpPool[wi];
            if (!m) {
              m = new THREE.Mesh(this.wpGeo, this.wpMat);
              m.renderOrder = 10;
              this.wpPool.push(m);
              this.wpGroup.add(m);
            }
            m.visible = true;
            m.material = u.legs[k + 3] ? this.wpHoldMat : this.wpMat;
            m.scale.setScalar(u.legs[k + 3] ? 1.6 : 1);
            m.position.set(mm(u.legs[k]), roofTop(w.map, mm(u.legs[k]), mm(u.legs[k + 1])) + 0.04, mm(u.legs[k + 1]));
            wi++;
          }
        }
        if (planAll && plan && u.path.length >= 2) {
          // paused: where it ends up
          let m = this.wpPool[wi];
          if (!m) {
            m = new THREE.Mesh(this.wpGeo, this.wpMat);
            m.renderOrder = 10;
            this.wpPool.push(m);
            this.wpGroup.add(m);
          }
          const ex = u.path[u.path.length - 2];
          const ez = u.path[u.path.length - 1];
          m.visible = true;
          m.material = this.wpMat;
          m.scale.setScalar(sel ? 1.3 : 0.9);
          m.position.set(mm(ex), roofTop(w.map, mm(ex), mm(ez)) + 0.04, mm(ez));
          wi++;
        }
        if ((showPaths || planAll) && plan) {
          let lx = x;
          let lz = z;
          let lyy = ly;
          const p = u.path;
          let prevRoof = u.layer;
          for (let k = u.pathIdx; k < p.length; k += 2) {
            const nx = mm(p[k]);
            const nz = mm(p[k + 1]);
            const nextRoof = k + 3 < p.length ? routeRoof(w.map, p[k + 2], p[k + 3]) : 0;
            const ny = routeY(w.map, p[k], p[k + 1], prevRoof, nextRoof);
            pts.push(lx, lyy + 0.05, lz, nx, ny + 0.05, nz);
            prevRoof = routeRoof(w.map, p[k], p[k + 1]);
            lx = nx;
            lz = nz;
            lyy = ny;
          }
        }
      } else if (u.kind === HOSTILE) {
        // hostiles are intel: shown only while the squad can see them; the dead stay where they fell
        if (dead ? !this.shownAt(u.x, u.y) : fogged && !this.visAt(u.x, u.y)) continue;
        this.tmpQ.setFromEuler(this.tmpE.set(0, yaw, dead ? Math.PI / 2 : 0, "YXZ"));
        this.tmpM.compose(this.tmpP.set(x, ly + (dead ? 0.36 : 0), z), this.tmpQ, this.tmpS.set(1, 1, 1));
        this.hostMesh.setMatrixAt(hi, this.tmpM);
        // rooftop lookouts read orange so a sniper on a roof stands out
        this.hostMesh.setColorAt(hi, this.tmpC.setHex(dead ? 0x4a2626 : u.post ? (u.alert ? 0xff8a2a : 0xd2763a) : u.alert ? 0xff3b3b : 0xc85050));
        hi++;
        if (!dead && (u.hp < u.maxHp || u.cover || u.supp >= SUPP_SHOW)) bi = this.bar(bi, x, z, u.hp / u.maxHp, false, u.cover);
        if (!dead && u.supp >= SUPP_SHOW) bi = this.suppMark(bi, x, z, u.supp);
        const heat = dead || u.alert ? 0 : (w.heat.find((t) => t.group === u.group)?.meter ?? 0);
        if (heat > 0) bi = this.awareMark(bi, x, z, heat);
      } else if (u.kind === POLICE) {
        if (dead ? !this.shownAt(u.x, u.y) : fogged && !this.visAt(u.x, u.y)) continue;
        if (!this.copMesh || pi >= this.copCap) {
          this.growCops(pi);
        }
        this.tmpQ.setFromEuler(this.tmpE.set(0, yaw, dead ? Math.PI / 2 : 0, "YXZ"));
        this.tmpM.compose(this.tmpP.set(x, ly + (dead ? 0.36 : 0), z), this.tmpQ, this.tmpS.set(1, 1, 1));
        this.copMesh!.setMatrixAt(pi, this.tmpM);
        this.copMesh!.setColorAt(pi, this.tmpC.setHex(dead ? 0x1d2a4a : u.alert ? 0x6fb0ff : 0x3d6fd8));
        pi++;
        if (!dead && (u.hp < u.maxHp || u.supp >= SUPP_SHOW)) bi = this.bar(bi, x, z, u.hp / u.maxHp, false, u.cover);
        if (!dead && u.supp >= SUPP_SHOW) bi = this.suppMark(bi, x, z, u.supp);
      } else if (u.kind === CIVILIAN) {
        // passers-by wherever the map shows
        if (!this.shownAt(u.x, u.y)) continue;
        // lying down when dead; a paramedic's sheet shows pale. Fire crews red, paramedics white.
        this.tmpQ.setFromEuler(this.tmpE.set(0, yaw, dead ? Math.PI / 2 : 0, "YXZ"));
        this.tmpM.compose(this.tmpP.set(x, dead ? 0.25 : 0, z), this.tmpQ, this.tmpS.set(1, 1, 1));
        this.civMesh.setMatrixAt(ci, this.tmpM);
        const col = dead ? (u.tended ? 0xd8d6c8 : 0x4a4646) : u.job === 1 ? 0xc8401e : u.job === 2 ? 0xeef4f4 : 0x8a8a8a;
        this.civMesh.setColorAt(ci++, this.tmpC.setHex(col));
      }
    }
    for (let k = wi; k < this.wpPool.length; k++) this.wpPool[k].visible = false;
    this.civMesh.count = ci;
    this.civMesh.instanceMatrix.needsUpdate = true;
    if (this.civMesh.instanceColor) this.civMesh.instanceColor.needsUpdate = true;
    this.hostMesh.count = hi;
    if (this.copMesh) {
      this.copMesh.count = pi;
      this.copMesh.instanceMatrix.needsUpdate = true;
      if (this.copMesh.instanceColor) this.copMesh.instanceColor.needsUpdate = true;
    }
    this.hostMesh.instanceMatrix.needsUpdate = true;
    if (this.hostMesh.instanceColor) this.hostMesh.instanceColor.needsUpdate = true;
    this.barBg.count = this.barFg.count = bi;
    for (const b of [this.barBg, this.barFg]) {
      b.instanceMatrix.needsUpdate = true;
      if (b.instanceColor) b.instanceColor.needsUpdate = true;
    }
    this.syncShots(fogged);
    this.syncMission(prev, alpha, fogged);
    this.syncZones(fogged);
    this.syncCordons(fogged);
    this.syncMission(prev, alpha, fogged);
    const g = this.pathLines.geometry;
    const attr = g.getAttribute('position') as THREE.BufferAttribute;
    const n = Math.min(pts.length, PATH_FLOATS);
    (attr.array as Float32Array).set(pts.length > n ? pts.slice(0, n) : pts);
    attr.needsUpdate = true;
    g.setDrawRange(0, Math.floor(n / 3));
  }

  /** A camera-facing health bar above a unit; returns the next bar index. */
  /** Thin strip under an agent's health bar: rounds left, or reload progress in amber. */
  private ammoBar(i: number, x: number, z: number, u: World['units'][number]): number {
    if (i + 1 > this.barCap) return i;
    const W = 0.9;
    const y = this.baseY + AGENT_H + 0.55 - 0.12;
    let f: number;
    let c: number;
    if (u.reloading) {
      const k = WEAPONS[u.reloading - 1];
      f = 1 - u.cooldown / k.reload;
      c = 0xffb020;
    } else {
      f = u.ammo[u.weapon] / WEAPONS[u.weapon].mag;
      c = f > 0.25 ? 0x7fd0ff : 0xff6040;
    }
    const fw = Math.max(0.001, W * f);
    const off = (W - fw) / 2;
    this.tmpP.set(x - this.camRight.x * off, y - this.camRight.y * off, z - this.camRight.z * off);
    this.tmpM.compose(this.tmpP, this.camQ, this.tmpS.set(fw, 0.05, 1));
    this.barFg.setMatrixAt(i, this.tmpM);
    this.barFg.setColorAt(i, this.tmpC.setHex(c));
    this.tmpP.set(x, y, z);
    this.tmpM.compose(this.tmpP, this.camQ, this.tmpS.set(W + 0.04, 0.09, 1));
    this.barBg.setMatrixAt(i, this.tmpM);
    this.barBg.setColorAt(i, this.tmpC.setHex(0x111111));
    return i + 1;
  }

  /** Suspicion mark left of the health bar: an amber tick that grows as the gang's
   *  awareness fills, orange once it would know the agents on sight. */
  private awareMark(i: number, x: number, z: number, meter: number): number {
    if (i + 1 > this.barCap) return i;
    const f = Math.min(1, meter / AWARE.max);
    const cx = -(0.9 / 2 + 0.16);
    const y = this.baseY + AGENT_H + 0.55;
    this.tmpP.set(x + this.camRight.x * cx, y + this.camRight.y * cx, z + this.camRight.z * cx);
    this.tmpM.compose(this.tmpP, this.camQ, this.tmpS.set(0.14, 0.1 + 0.3 * f, 1));
    this.barFg.setMatrixAt(i, this.tmpM);
    this.barFg.setColorAt(i, this.tmpC.setHex(meter >= AWARE.know ? 0xff8a2a : 0xffc040));
    this.tmpM.compose(this.tmpP, this.camQ, this.tmpS.set(0.2, 0.16 + 0.3 * f, 1));
    this.barBg.setMatrixAt(i, this.tmpM);
    this.barBg.setColorAt(i, this.tmpC.setHex(0x111111));
    return i + 1;
  }

  /** Pinned-down mark right of the health bar: a violet tick that grows with suppression. */
  private suppMark(i: number, x: number, z: number, supp: number): number {
    if (i + 1 > this.barCap) return i;
    const f = supp / SUPPRESS.max;
    const cx = 0.9 / 2 + 0.16;
    const y = this.baseY + AGENT_H + 0.55;
    this.tmpP.set(x + this.camRight.x * cx, y + this.camRight.y * cx, z + this.camRight.z * cx);
    this.tmpM.compose(this.tmpP, this.camQ, this.tmpS.set(0.14, 0.1 + 0.26 * f, 1));
    this.barFg.setMatrixAt(i, this.tmpM);
    this.barFg.setColorAt(i, this.tmpC.setHex(f > 0.7 ? 0xe080ff : 0xa070d0));
    this.tmpM.compose(this.tmpP, this.camQ, this.tmpS.set(0.2, 0.16 + 0.26 * f, 1));
    this.barBg.setMatrixAt(i, this.tmpM);
    this.barBg.setColorAt(i, this.tmpC.setHex(0x111111));
    return i + 1;
  }

  private bar(i: number, x: number, z: number, f: number, sel: boolean, cover = 0): number {
    if (i + 2 > this.barCap) return i;
    const W = 0.9;
    const H = 0.11;
    const y = this.baseY + AGENT_H + 0.55;
    this.tmpM.compose(this.tmpP.set(x, y, z), this.camQ, this.tmpS.set(W + 0.06, H + 0.06, 1));
    this.barBg.setMatrixAt(i, this.tmpM);
    this.barBg.setColorAt(i, this.tmpC.setHex(sel ? 0x0a3d5c : 0x111111));
    const fw = Math.max(0.001, W * f);
    const off = (W - fw) / 2;
    this.tmpP.set(x - this.camRight.x * off, y - this.camRight.y * off, z - this.camRight.z * off);
    this.tmpM.compose(this.tmpP, this.camQ, this.tmpS.set(fw, H, 1));
    this.barFg.setMatrixAt(i, this.tmpM);
    this.barFg.setColorAt(i, this.tmpC.setHSL(0.33 * f, 0.85, 0.5));
    if (!cover) return i + 1;
    // cover mark left of the bar: amber half, bright blue-white full
    const cx = W / 2 + 0.16;
    this.tmpP.set(x - this.camRight.x * cx, y - this.camRight.y * cx, z - this.camRight.z * cx);
    this.tmpM.compose(this.tmpP, this.camQ, this.tmpS.set(0.18, cover === 2 ? 0.26 : 0.16, 1));
    this.barFg.setMatrixAt(i + 1, this.tmpM);
    this.barFg.setColorAt(i + 1, this.tmpC.setHex(cover === 2 ? 0xbfe8ff : 0xffb020));
    this.tmpS.set(0.24, cover === 2 ? 0.32 : 0.22, 1);
    this.tmpM.compose(this.tmpP, this.camQ, this.tmpS);
    this.barBg.setMatrixAt(i + 1, this.tmpM);
    this.barBg.setColorAt(i + 1, this.tmpC.setHex(0x111111));
    return i + 2;
  }

  /** Tracers for recent shots and a muzzle flash for each new one. */
  /** A faint blue police line round each scene a squad is holding. */
  private syncCordons(fogged: boolean): void {
    let n = 0;
    const r = POLICE_RESPONSE.cordon / 1000;
    for (const q of this.world.squads) {
      if (q.leaving || (fogged && !this.visAt(q.x, q.y))) continue;
      if (n >= this.cordons.length) {
        const m = ring(r - 0.12, r, 0x4d9dff, 0.45);
        this.scene.add(m);
        this.cordons.push(m);
      }
      this.cordons[n].position.set(mm(q.x), 0.04, mm(q.y));
      this.cordons[n++].visible = true;
    }
    for (let i = n; i < this.cordons.length; i++) this.cordons[i].visible = false;
  }

  /**
   * The target wears a gold ring where the squad can see it, else at its post
   * (the briefing says where). Extraction shows dim from the start so a route
   * can be planned, and lights up once the target is down.
   */
  private syncMission(prev: Float64Array, alpha: number, fogged: boolean): void {
    const ms = this.world.mission;
    const tr = this.targetRing;
    const er = this.extractRing;
    const bc = this.beacon;
    if (!tr.parent) this.scene.add(tr, er, bc);
    tr.visible = er.visible = bc.visible = !!ms;
    if (!ms) return;
    const i = this.world.units.findIndex((u) => u.id === ms.target);
    const t = i >= 0 ? this.world.units[i] : undefined;
    if (ms.state === MISSION_RUNNING && t && t.hp > 0) {
      let x = ms.postX;
      let y = ms.postY;
      if (!fogged || this.visAt(t.x, t.y)) {
        const px = prev.length > i * 2 + 1 ? prev[i * 2] : t.x;
        const py = prev.length > i * 2 + 1 ? prev[i * 2 + 1] : t.y;
        x = px + (t.x - px) * alpha;
        y = py + (t.y - py) * alpha;
      }
      tr.position.set(mm(x), 0.05, mm(y));
      const pulse = 1 + 0.12 * Math.sin(performance.now() / 180);
      tr.scale.set(pulse, 1, pulse);
    } else tr.visible = false;
    const open = ms.state >= MISSION_EXTRACT;
    er.position.set(mm(ms.ex), 0.05, mm(ms.ey));
    bc.position.set(mm(ms.ex), 7, mm(ms.ey));
    (er.material as THREE.MeshBasicMaterial).opacity = open ? 0.9 : 0.3;
    (bc.material as THREE.MeshBasicMaterial).opacity = open ? 0.55 : 0.15;
  }

  /**
   * Guarded zones show as three faint red rings (edge, warning, core) once the
   * squad has seen the spot (the target's compound always), while defenders live.
   */
  private syncZones(fogged: boolean): void {
    const w = this.world;
    let n = 0;
    const m = w.map;
    for (const z of w.zones) {
      if (!w.units.some((u) => u.kind === HOSTILE && u.group === z.group && u.hp > 0)) continue;
      const own = w.mission && z.group === w.mission.group;
      const i = Math.floor(z.y / 1000) * m.w + Math.floor(z.x / 1000);
      if (fogged && !own && !w.vision.seen[i]) continue;
      const radii = [ZONE.radius, (ZONE.radius * ZONE.warnPct) / 100, (ZONE.radius * ZONE.corePct) / 100];
      const alpha = [0.22, 0.32, 0.5];
      for (let k = 0; k < 3; k++) {
        if (n >= this.zoneRings.length) {
          const g = ring(0.985, 1, 0xff3b3b, 0.3);
          (g.geometry as THREE.RingGeometry).dispose();
          g.geometry = new THREE.RingGeometry(0.985, 1, 64).rotateX(-Math.PI / 2);
          this.scene.add(g);
          this.zoneRings.push(g);
        }
        const g = this.zoneRings[n++];
        g.visible = true;
        g.position.set(mm(z.x), 0.035, mm(z.y));
        const r = radii[k] / 1000;
        g.scale.set(r, 1, r);
        (g.material as THREE.MeshBasicMaterial).opacity = alpha[k];
      }
    }
    for (let i = n; i < this.zoneRings.length; i++) this.zoneRings[i].visible = false;
  }

  /** Police come and go, so their mesh grows on demand. */
  private growCops(n: number): void {
    const old = this.copMesh;
    this.copCap = Math.max(16, this.copCap * 2);
    this.copMesh = new THREE.InstancedMesh(this.agentGeo, new THREE.MeshLambertMaterial({ color: 0xffffff }), this.copCap);
    this.copMesh.frustumCulled = false;
    this.copMesh.count = 0;
    if (old) {
      for (let i = 0; i < n; i++) {
        old.getMatrixAt(i, this.tmpM);
        this.copMesh.setMatrixAt(i, this.tmpM);
        if (old.instanceColor) {
          old.getColorAt(i, this.tmpC);
          this.copMesh.setColorAt(i, this.tmpC);
        }
      }
      this.scene.remove(old);
      old.dispose();
    }
    this.scene.add(this.copMesh);
  }

  /** Weapons on the ground: small boxes in the weapon's colour, spinning slowly. */
  private syncDrops(fogged: boolean): void {
    const drops = this.world.drops;
    if (!this.dropMesh || drops.length > this.dropCap) {
      if (this.dropMesh) {
        this.scene.remove(this.dropMesh);
        this.dropMesh.dispose();
      }
      this.dropCap = Math.max(32, drops.length * 2);
      this.dropMesh = new THREE.InstancedMesh(
        new THREE.BoxGeometry(0.7, 0.14, 0.24),
        new THREE.MeshBasicMaterial({ color: 0xffffff }),
        this.dropCap,
      );
      this.dropMesh.frustumCulled = false;
      this.scene.add(this.dropMesh);
    }
    const t = performance.now() / 1000;
    let n = 0;
    for (const d of drops) {
      if (fogged && !this.visAt(d.x, d.y)) continue;
      this.tmpQ.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, t * 1.2 + d.id);
      this.tmpM.compose(this.tmpP.set(mm(d.x), 0.12 + 0.05 * Math.sin(t * 3 + d.id), mm(d.y)), this.tmpQ, this.tmpS.set(1, 1, 1));
      this.dropMesh.setMatrixAt(n, this.tmpM);
      this.dropMesh.setColorAt(n, this.tmpC.set(WEAPONS[d.weapon].color));
      n++;
    }
    this.dropMesh.count = n;
    this.dropMesh.instanceMatrix.needsUpdate = true;
    if (this.dropMesh.instanceColor) this.dropMesh.instanceColor.needsUpdate = true;
  }

  private syncShots(fogged: boolean): void {
    const w = this.world;
    const pos = this.tracers.geometry.getAttribute('position') as THREE.BufferAttribute;
    const col = this.tracers.geometry.getAttribute('color') as THREE.BufferAttribute;
    const pa = pos.array as Float32Array;
    const ca = col.array as Float32Array;
    let n = 0;
    let fl = 0;
    for (const s of w.shots) {
      const age = w.tick - s.tick;
      if (age > 2 || n >= TRACER_MAX) continue;
      if (fogged && !this.visAt(s.x0, s.y0) && !this.visAt(s.x1, s.y1)) continue;
      const k = n * 6;
      const h0 = this.unitY(s.from, s.x0, s.y0);
      const h1 = this.unitY(s.to, s.x1, s.y1);
      pa.set([mm(s.x0), h0 + 1.0, mm(s.y0), mm(s.x1), h1 + (s.hit ? 0.8 : 0.4), mm(s.y1)], k);
      const b = 1 - age * 0.35;
      const c = s.hit ? [1 * b, 0.78 * b, 0.35 * b] : [0.75 * b, 0.65 * b, 0.45 * b];
      ca.set([c[0], c[1], c[2], c[0] * 0.4, c[1] * 0.4, c[2] * 0.4], k);
      n++;
      if (s.tick > this.lastShotTick) {
        // muzzle half a metre out from the shooter, towards the target
        let dx = s.x1 - s.x0;
        let dz = s.y1 - s.y0;
        const d = Math.hypot(dx, dz) || 1;
        dx /= d;
        dz /= d;
        const mx = mm(s.x0) + dx * 0.5;
        const mz = mm(s.y0) + dz * 0.5;
        const wk = WEAPONS[s.weapon];
        const size = 0.35 + Math.min(0.45, (wk ? wk.damage : 20) / 90);
        this.addFlash(mx, h0 + 1.0, mz, dx, dz, size);
        if (fl < FLASHES) {
          const l = this.flashes[(this.flashI++) % FLASHES];
          l.position.set(mx, h0 + 1.1, mz);
          l.intensity = FLASH_LIGHT;
          fl++;
        }
      }
    }
    // markers last the whole life of a shot record (6 ticks)
    let m = 0;
    for (const s of w.shots) {
      if (m + 2 > MARKS_MAX) break;
      if (fogged && !this.visAt(s.x1, s.y1)) continue;
      const age = w.tick - s.tick;
      const b = Math.max(0, 1 - age / 6);
      this.tmpP.set(mm(s.x1), this.unitY(s.to, s.x1, s.y1) + (s.hit ? 1.0 : 0.15), mm(s.y1));
      if (s.hit) {
        const sz = 0.35 + age * 0.05;
        const tint = s.to && this.isAgent(s.to) ? [1, 0.25, 0.2] : [1, 1, 1];
        for (const r of [Math.PI / 4, -Math.PI / 4]) {
          this.tmpQ.copy(this.camQ).multiply(this.tmpQ2.setFromAxisAngle(this.zAxis, r));
          this.tmpM.compose(this.tmpP, this.tmpQ, this.tmpS.set(sz, 0.07, 1));
          this.marks.setMatrixAt(m, this.tmpM);
          this.marks.setColorAt(m++, this.tmpC.setRGB(tint[0] * b, tint[1] * b, tint[2] * b));
        }
      } else {
        const sz = 0.12 + age * 0.03;
        this.tmpM.compose(this.tmpP, this.camQ, this.tmpS.set(sz, sz, 1));
        this.marks.setMatrixAt(m, this.tmpM);
        this.marks.setColorAt(m++, this.tmpC.setRGB(0.6 * b, 0.55 * b, 0.45 * b));
      }
    }
    this.marks.count = m;
    this.marks.instanceMatrix.needsUpdate = true;
    if (this.marks.instanceColor) this.marks.instanceColor.needsUpdate = true;
    for (const s of w.shots) if (s.tick > this.lastShotTick) this.lastShotTick = s.tick;
    if (this.lastShotTick > w.tick) this.lastShotTick = -1; // a new world or a restore
    pos.needsUpdate = col.needsUpdate = true;
    this.tracers.geometry.setDrawRange(0, n * 2);
  }
  private flashI = 0;

  /** Height a shot's shooter or target stands at (metres). */
  private unitY(id: number, x: number, y: number): number {
    const u = id ? unitById(this.world, id) : undefined;
    return u && u.layer ? standY(this.world.map, u.layer, x, y) : 0;
  }

  private isAgent(id: number): boolean {
    const u = this.world.units.find((v) => v.id === id);
    return !!u && u.kind === AGENT;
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
      if (!g.visible) return;
      g.position.set(mm(p.slots[i][0]), roofTop(this.world.map, mm(p.slots[i][0]), mm(p.slots[i][1])) + 0.03, mm(p.slots[i][1]));
      // tint slots that sit beside cover: amber for low cover, pale for a wall
      const c = this.coverNear(Math.floor(p.slots[i][0] / 1000), Math.floor(p.slots[i][1] / 1000));
      (g.material as THREE.MeshBasicMaterial).color.setHex(c === 2 ? 0xbfe8ff : c === 1 ? 0xffb020 : ACCENT);
    });
    this.arrow.visible = showArrow;
    if (showArrow) {
      this.arrow.position.set(mm(p.cx), roofTop(this.world.map, mm(p.cx), mm(p.cy)) + 0.04, mm(p.cy));
      this.arrow.rotation.y = Math.atan2(p.fx, p.fy);
    }
  }

  /** Best cover any neighbouring tile offers: 0 none, 1 low obstacle, 2 wall. */
  private coverNear(tx: number, ty: number): number {
    const m = this.world.map;
    let c = 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = tx + dx;
      const y = ty + dy;
      if (x < 0 || y < 0 || x >= m.w || y >= m.h) continue;
      const i = y * m.w + x;
      if (!m.blocked[i]) continue;
      c = Math.max(c, m.low && m.low[i] ? 1 : 2);
    }
    return c;
  }

  private trainMesh: THREE.InstancedMesh | null = null;
  private skyMesh: THREE.InstancedMesh | null = null;
  private skyTop: THREE.InstancedMesh | null = null;

  /**
   * The raised railway and expressway: a deck down the street on pillars (the
   * pillars are buildings), and room for the trains and cars that run on them.
   * The decks are see-through enough that people under them stay in view.
   */
  /** Raised rail and expressway decks, one instance per metre along. */
  private deckSegs: { mesh: THREE.InstancedMesh; t: Transit; a: number; b: number; len: number }[] = [];
  private deckShown = -1;
  /** Is the ground under deck piece i (any metre across it) shown by the map? */
  private deckOpen(t: Transit, a: number, b: number, i: number): boolean {
    if (this.fogMode !== 'explored' && this.fogMode !== 'full') return true;
    const m = this.world.map;
    const seen = this.world.vision.seen;
    for (let k = Math.floor(a); k < Math.ceil(b); k++) {
      const x = t.vert ? t.c + k : i;
      const y = t.vert ? i : t.c + k;
      if (x >= 0 && y >= 0 && x < m.w && y < m.h && seen[y * m.w + x]) return true;
    }
    return false;
  }
  /** Show each deck piece over ground the map shows, hide it over unexplored ground. */
  private syncDecks(): void {
    if (!this.world || !this.deckSegs.length) return;
    const key = this.world.vision.version * 4 + FOG_MODES.indexOf(this.fogMode);
    if (key === this.deckShown) return;
    this.deckShown = key;
    for (const d of this.deckSegs) {
      for (let i = 0; i < d.len; i++) {
        const on = this.deckOpen(d.t, d.a, d.b, i);
        this.tmpM.compose(this.tmpP.set(d.t.vert ? d.t.c : i, 0, d.t.vert ? i : d.t.c), this.tmpQ.identity(), on ? this.tmpS.set(1, 1, 1) : this.tmpS.set(0, 0, 0));
        d.mesh.setMatrixAt(i, this.tmpM);
      }
      d.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  private buildTransit(m: GameMap): void {
    for (const k of ['trainMesh', 'skyMesh', 'skyTop'] as const) {
      const o = this[k];
      if (o) {
        this.mapGroup.remove(o);
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
      this[k] = null;
    }
    for (const d of this.deckSegs) {
      this.mapGroup.remove(d.mesh);
      d.mesh.geometry.dispose();
      (d.mesh.material as THREE.Material).dispose();
    }
    this.deckSegs = [];
    this.deckShown = -1;
    // each deck is a row of one-metre pieces, so it shows only over ground the map shows
    const deck = (t: Transit | undefined, a: number, b: number, rails: boolean): void => {
      if (!t) return;
      const H = t.h / 10;
      const geos: THREE.BufferGeometry[] = [];
      const slab = (lo: number, hi: number, y: number, thick: number): void => {
        const g = new THREE.BoxGeometry(t.vert ? hi - lo : 1, thick, t.vert ? 1 : hi - lo);
        g.translate(t.vert ? (lo + hi) / 2 : 0.5, y, t.vert ? 0.5 : (lo + hi) / 2);
        geos.push(g);
      };
      slab(a, b, H - 0.25, 0.5);
      // low walls along both edges
      slab(a, a + 0.12, H + 0.45, 0.9);
      slab(b - 0.12, b, H + 0.45, 0.9);
      if (rails) for (const r of [1.3, 2.7, 3.3, 4.7]) slab(r - 0.05, r + 0.05, H + 0.06, 0.12);
      const len = t.vert ? m.h : m.w;
      const mesh = new THREE.InstancedMesh(
        mergeGeos(geos),
        new THREE.MeshLambertMaterial({ color: 0x8a8f98, transparent: true, opacity: 0.62, depthWrite: false }),
        len,
      );
      mesh.renderOrder = 5;
      mesh.frustumCulled = false;
      this.mapGroup.add(mesh);
      this.deckSegs.push({ mesh, t, a, b, len });
    };
    deck(m.rail, 1, ROAD_WIDTH - 1, true);
    deck(m.skyway, 0, ROAD_WIDTH, false);
    this.syncDecks();
    const mk = (geo: THREE.BufferGeometry, n: number): THREE.InstancedMesh => {
      const im = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: 0xffffff }), n);
      im.count = 0;
      im.frustumCulled = false;
      this.mapGroup.add(im);
      return im;
    };
    if (m.rail) {
      const g = new THREE.BoxGeometry(1.9, 2.8, 8.4);
      g.translate(0, 1.45, 0);
      this.trainMesh = mk(g, 8);
    }
    if (m.skyway) {
      const n = 2 * Math.max(1, Math.floor((m.skyway.vert ? m.h : m.w) / 26)) + 2;
      const body = new THREE.BoxGeometry(1.9, 0.9, 3.9);
      body.translate(0, 0.55, 0);
      const top = new THREE.BoxGeometry(1.6, 0.55, 2.0);
      top.translate(0, 1.27, -0.25);
      this.skyMesh = mk(body, n);
      this.skyTop = mk(top, n);
    }
  }

  /** Trains and expressway cars, from the timetable, smoothed between ticks; only while in sight. */
  syncTransit(alpha: number, selected: Set<number>): void {
    const w = this.world;
    const m = w.map;
    // carriages carrying agents: their colour, or the accent while selected
    // (riders stand at their carriage's middle); gang or police aboard tint it red or blue
    const riders = w.units.filter((u) => u.ride < 0 && u.hp > 0);
    const fog = this.fogMode !== 'off';
    const hideUnseen = this.fogMode === 'explored' || this.fogMode === 'full';
    const tint = (v: Mover): number => {
      let col = -1;
      // who rides a carriage is only known where the squad can see it
      if (fog && !w.vision.vis[Math.floor(v.y / 1000) * m.w + Math.floor(v.x / 1000)]) return col;
      for (const u of riders) {
        if (Math.abs(u.x - v.x) > 1500 || Math.abs(u.y - v.y) > 1500) continue;
        if (u.kind === AGENT) {
          if (selected.has(u.id)) return ACCENT;
          col = 0x5aa6c8;
        } else if (col < 0) col = u.kind === POLICE ? 0x4a6fc0 : 0xb04848;
      }
      return col;
    };
    const put = (list: Mover[], before: Mover[], tr: Transit, meshes: THREE.InstancedMesh[], paint: (v: Mover) => number[]): void => {
      const h = tr.h / 10;
      const was = new Map(before.map((v) => [v.id, v]));
      let n = 0;
      for (const v of list) {
        const p = was.get(v.id) ?? v;
        const x = p.x + (v.x - p.x) * alpha;
        const y = p.y + (v.y - p.y) * alpha;
        const tx = Math.floor(x / 1000);
        const ty = Math.floor(y / 1000);
        // elevated traffic shows wherever the ground beneath it does, whether or not the squad sees it
        if (tx < 0 || ty < 0 || tx >= m.w || ty >= m.h) continue;
        if (hideUnseen && !this.deckOpen(tr, 0, ROAD_WIDTH, tr.vert ? ty : tx)) continue;
        if (n >= meshes[0].instanceMatrix.count) break;
        this.tmpQ.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, ((2 - v.h) * Math.PI) / 2);
        this.tmpM.compose(this.tmpP.set(mm(x), h, mm(y)), this.tmpQ, this.tmpS.set(1, 1, 1));
        const cols = paint(v);
        meshes.forEach((mesh, k) => {
          mesh.setMatrixAt(n, this.tmpM);
          mesh.setColorAt(n, this.tmpC.setHex(cols[k]));
        });
        n++;
      }
      for (const mesh of meshes) {
        mesh.count = n;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    };
    if (this.trainMesh && m.rail) put(trainsAt(m, w.tick), trainsAt(m, w.tick - 1), m.rail, [this.trainMesh], (v) => {
        const c = tint(v);
        return [c >= 0 ? c : v.paint ? 0xd0c49a : 0xb8b3a4];
      });
    if (this.skyMesh && this.skyTop && m.skyway)
      put(skyCarsAt(m, w.tick), skyCarsAt(m, w.tick - 1), m.skyway, [this.skyMesh, this.skyTop], (v) => [CAR_PAINT[v.paint % CAR_PAINT.length], 0x1c1d22]);
  }

  private carCap = 0;

  private buildCars(w: World): void {
    for (const mesh of [this.carBody, this.carTop]) {
      if (!mesh) continue;
      this.mapGroup.remove(mesh);
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
    // room for police and gang cars that drive in later
    const n = Math.max(1, w.vehicles.length + 16);
    this.carCap = n;
    const body = new THREE.BoxGeometry(1.9, 0.9, 3.9);
    body.translate(0, 0.55, 0);
    const top = new THREE.BoxGeometry(1.6, 0.55, 2.0);
    top.translate(0, 1.27, -0.25);
    this.carBody = new THREE.InstancedMesh(body, new THREE.MeshLambertMaterial({ color: 0xffffff }), n);
    this.carTop = new THREE.InstancedMesh(top, new THREE.MeshLambertMaterial({ color: 0xffffff }), n);
    for (const mesh of [this.carBody, this.carTop]) {
      mesh.count = 0;
      mesh.frustumCulled = false;
      this.mapGroup.add(mesh);
    }
  }

  /** Cars: parked ones once the squad has seen the spot, moving ones only while in sight. */
  syncVehicles(prev: Float64Array, alpha: number, selected: Set<number>): void {
    const w = this.world;
    if (!this.carBody || !this.carTop) return;
    if (w.vehicles.length > this.carCap) this.buildCars(w);
    if (!this.carBody || !this.carTop) return;
    const flick = Math.floor(performance.now() / 110) & 1;
    const hide = this.fogMode === 'explored' || this.fogMode === 'full';
    const m = w.map;
    let n = 0;
    for (let i = 0; i < w.vehicles.length; i++) {
      const v = w.vehicles[i];
      const px = prev.length > i * 2 + 1 ? prev[i * 2] : v.x;
      const py = prev.length > i * 2 + 1 ? prev[i * 2 + 1] : v.y;
      const ix = px + (v.x - px) * alpha;
      const iy = py + (v.y - py) * alpha;
      const t = Math.floor(iy / 1000) * m.w + Math.floor(ix / 1000);
      const ours = v.riders.length > 0 && v.role === 0;
      // a police or gang car with its crew aboard is intel: in sight only; every other car
      // (traffic, fire and ambulance, parked, empty, wrecked) wherever the map shows
      const manned = (v.role === 1 || v.role === 2) && v.riders.length > 0 && !v.wreck;
      if (!ours) {
        if (manned ? this.fogMode !== 'off' && !w.vision.vis[t] : hide && !w.vision.seen[t]) continue;
      }
      const yaw = Math.atan2(v.fx, v.fy);
      this.tmpQ.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, yaw);
      this.tmpM.compose(this.tmpP.set(mm(ix), 0, mm(iy)), this.tmpQ, this.tmpS.set(1, 1, 1));
      this.carBody.setMatrixAt(n, this.tmpM);
      this.carTop.setMatrixAt(n, this.tmpM);
      const sel = ours && v.riders.some((id) => selected.has(id));
      let paint = ours ? (sel ? ACCENT : 0x5aa6c8) : v.role === 1 ? 0x2a4f9e : v.role === 2 ? 0x5a2a6e : v.role === 3 ? 0xb0281c : v.role === 4 ? 0xe8ecec : CAR_PAINT[v.paint % CAR_PAINT.length];
      let roof = v.role === 1 || v.role === 3 ? 0xe8eef8 : v.role === 4 ? 0xc03030 : 0x1c1d22;
      if (v.wreck) {
        paint = 0x1a1817;
        roof = 0x0d0d0d;
      } else if (v.burn) {
        paint = flick ? 0xff6a00 : 0xc23a00;
        roof = flick ? 0xffb020 : 0x401808;
      }
      this.carBody.setColorAt(n, this.tmpC.setHex(paint));
      this.carTop.setColorAt(n, this.tmpC.setHex(roof));
      n++;
    }
    this.carBody.count = n;
    this.carTop.count = n;
    this.carBody.instanceMatrix.needsUpdate = true;
    this.carTop.instanceMatrix.needsUpdate = true;
    if (this.carBody.instanceColor) this.carBody.instanceColor.needsUpdate = true;
    if (this.carTop.instanceColor) this.carTop.instanceColor.needsUpdate = true;
  }

  /** Show where the selected agents' location orders point, ringed at their radius. */
  updateDuties(selected: Set<number>, preview: [number, number, number, number] | null = null): void {
    const seen = new Set<string>();
    // a ring being dragged out comes first, in mm like the rest
    const rings: [number, number, number, number][] = preview ? [preview] : [];
    for (const id of selected) {
      const u = unitById(this.world, id);
      if (!u || u.hp <= 0 || !u.duty) continue;
      // a guard group stands round one spot: ring the radius once, from its first post
      const key = `${u.duty}:${u.duty === 2 ? '' : `${u.dutyX},${u.dutyY}`}:${u.dutyR}`;
      if (seen.has(key)) continue;
      seen.add(key);
      rings.push([u.duty, u.dutyX, u.dutyY, u.dutyR]);
    }
    while (this.dutyPool.length < rings.length) {
      const r = ring(0.95, 1, 0xffffff, 0.55);
      this.dutyPool.push(r);
      this.dutyGroup.add(r);
    }
    this.dutyPool.forEach((r, i) => {
      r.visible = i < rings.length;
      if (!r.visible) return;
      const [d, x, y, rad] = rings[i];
      const m = rad / 1000;
      r.scale.set(m, 1, m);
      r.position.set(x / 1000, 0.05, y / 1000);
      (r.material as THREE.MeshBasicMaterial).color.setHex(d === 1 ? 0xff6a3d : d === 2 ? 0x4dd2ff : 0xffd84d);
    });
  }

  flashMarker(x: number, z: number): void {
    this.marker.position.set(x, roofTop(this.world.map, x, z) + 0.03, z);
    this.marker.visible = true;
    this.markerT = 0;
  }

  updateIncidents(): void {
    const shown: { inc: Incident; echo: boolean }[] = [];
    for (const inc of this.world.incidents) {
      const v = incidentView(this.world, inc, this.fogMode !== 'off');
      if (v) shown.push({ inc, echo: v === 'echo' });
    }
    while (this.incidentPool.length < shown.length) {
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
      g.visible = i < shown.length;
      if (!g.visible) return;
      const { inc, echo } = shown[i];
      const color = EVENT_KINDS[inc.kind]?.color ?? '#ff4d4d';
      ((g.children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial).color.set(color);
      ((g.children[1] as THREE.Mesh).material as THREE.MeshBasicMaterial).color.set(color);
      g.children[1].visible = !echo;
      g.userData.echo = echo;
      g.userData.phase = (inc.id * 0.37) % 1;
      if (echo) g.position.set(mm(inc.ex), 0, mm(inc.ey));
      else g.position.set(mm(inc.x), 0, mm(inc.y));
    });
  }

  render(camera: THREE.Camera, dt: number, time: number): void {
    this.camQ.copy(camera.quaternion);
    this.camRight.set(1, 0, 0).applyQuaternion(this.camQ);
    for (const l of this.flashes) if (l.intensity > 0) l.intensity = Math.max(0, l.intensity - dt * (FLASH_LIGHT / 0.11));
    this.syncFlashes(dt);
    if (this.marker.visible) {
      this.markerT += dt;
      const s = 1 + this.markerT * 3;
      this.marker.scale.set(s, 1, s);
      (this.marker.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - this.markerT * 2);
      if (this.markerT > 0.5) this.marker.visible = false;
    }
    const pulse = 1 + 0.15 * Math.sin(time * 6);
    for (const g of this.incidentPool) {
      if (!g.visible) continue;
      const mat = (g.children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial;
      if (g.userData.echo) {
        // heard, not seen: a widening ring around the guessed spot
        const ph = (time * 0.7 + (g.userData.phase as number)) % 1;
        const sc = 1.5 + ph * 5;
        g.children[0].scale.set(sc, 1, sc);
        mat.opacity = 0.55 * (1 - ph);
      } else {
        g.children[0].scale.set(pulse, 1, pulse);
        mat.opacity = 0.9;
      }
    }
    if (this.xrayFrame++ % 3 === 0) this.updateXray(camera);
    this.syncDecks();
    const now = performance.now();
    this.fadeGhosts(this.fadeClock ? Math.min(0.1, (now - this.fadeClock) / 1000) : 0);
    this.fadeClock = now;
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
