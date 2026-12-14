// Minimap, north-up or turning with the camera (centred on the view, forward
// up, an N on the rim): a static base image of the city, a fog layer, units,
// events and the camera footprint drawn each frame. Events your squad can see
// show as sharp blips at their real spot; events only heard show as radar
// echoes around a guessed spot. Unexplored ground looks like static.

import { AGENT, EXTRACT_RADIUS, HOSTILE, MISSION_EXTRACT, MISSION_RUNNING, POLICE, type World } from '../sim/index.ts';
import { ROAD_WIDTH, districtAt, isRoad, type Transit } from '../sim/index.ts';

/** Building shade shift by district (Downtown, Housing blocks, Market, Industrial). */
const DISTRICT_RGB = [
  [-8, 0, 12],
  [10, 3, -8],
  [16, -4, -14],
  [8, 6, -16],
];
import { EVENT_KINDS } from '../content/events.ts';
import { ZONE } from '../content/combat.ts';
import { incidentView, FOG_MODES, type FogMode } from './scene.ts';

import { SUBGROUP_COLORS } from './groups.ts';

/**
 * A place that sends rings out across the minimap, so its direction reads from the arc
 * even when it is off the edge: x and z in metres, every period seconds.
 */
export interface Ping {
  x: number;
  z: number;
  color: string;
  period: number;
}

/** Seconds between the target's pings, and how long each ring takes to cross the map. */
export const PING_PERIOD = 3;
const PING_SWEEP = 1.8;

export class Minimap {
  /** Agent id to subgroup number: drawn as a coloured outline. */
  groups = new Map<number, number>();
  /** Other places to ping (beacons, waypoints), set by the caller; the mission's own are added on top. */
  pings: Ping[] = [];
  private base: HTMLCanvasElement;
  private fog: HTMLCanvasElement;
  private noise = new Uint8Array(0);
  private fogShown = -1;
  private g: CanvasRenderingContext2D;
  private world!: World;
  canvas: HTMLCanvasElement;
  fogMode: FogMode = 'intel';
  /** Turning view: centre (metres) and camera yaw, or null for north-up. */
  view: { x: number; z: number; yaw: number } | null = null;
  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d')!;
    this.base = document.createElement('canvas');
    this.fog = document.createElement('canvas');
  }

  setWorld(w: World): void {
    this.world = w;
    const m = w.map;
    this.base.width = m.w;
    this.base.height = m.h;
    const g = this.base.getContext('2d')!;
    const img = g.createImageData(m.w, m.h);
    for (let y = 0; y < m.h; y++) {
      for (let x = 0; x < m.w; x++) {
        const i = y * m.w + x;
        let v: number;
        if (m.blocked[i]) v = 110 + Math.min(110, m.height[i] / 2);
        else v = isRoad(x, y, m) ? 26 : 44;
        // raised walkways read as a pale strip over the street
        if (m.deck && m.deck[i]) v = 92;
        // accessible roofs read faintly cool, their stairs a little brighter
        const cool = m.roof && m.roof[i] ? 18 : m.stair && m.stair[i] ? 40 : 0;
        const green = !m.blocked[i] && m.park && m.park[i] ? 14 : 0;
        const t = m.blocked[i] && m.height[i] >= 30 && !cool ? DISTRICT_RGB[districtAt(m, x, y)] : DISTRICT_RGB[0].map(() => 0);
        img.data[i * 4] = v - (cool >> 1) - green + t[0];
        img.data[i * 4 + 1] = v + green + t[1];
        img.data[i * 4 + 2] = v + 3 + cool - green + t[2];
        img.data[i * 4 + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    // the raised railway and expressway: thin strips down their streets
    const strip = (t: Transit | undefined, a: number, b: number, col: string): void => {
      if (!t) return;
      g.fillStyle = col;
      if (t.vert) g.fillRect(t.c + a, 0, b - a, m.h);
      else g.fillRect(0, t.c + a, m.w, b - a);
    };
    strip(m.skyway, 0, ROAD_WIDTH, 'rgba(150,150,165,0.55)');
    strip(m.rail, 1, ROAD_WIDTH - 1, 'rgba(190,150,90,0.6)');
    // landmarks: a thin outline, so they can be found at a glance
    g.strokeStyle = 'rgba(140,220,255,0.75)';
    g.lineWidth = 1;
    for (const l of m.landmarks ?? []) g.strokeRect(l.x + 0.5, l.y + 0.5, l.w - 1, l.h - 1);
    this.fog.width = m.w;
    this.fog.height = m.h;
    this.noise = new Uint8Array(m.w * m.h);
    let s = (m.seed ^ 0x9e3779b9) >>> 0;
    for (let i = 0; i < this.noise.length; i++) {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      this.noise[i] = 8 + (s >>> 28);
    }
    this.fogShown = -1;
  }

  private updateFog(): void {
    const v = this.world.vision;
    const mode = this.fogMode;
    const key = mode === 'off' ? -1 : v.version * 4 + FOG_MODES.indexOf(mode);
    if (key === this.fogShown) return;
    this.fogShown = key;
    const m = this.world.map;
    const g = this.fog.getContext('2d')!;
    const img = g.createImageData(m.w, m.h);
    for (let i = 0; i < m.w * m.h; i++) {
      let a = 0;
      let c = 0;
      if (mode !== 'off' && !v.vis[i]) {
        if (mode === 'intel') a = 70; // shade outside current sight so its edge reads
        else if (v.seen[i]) a = mode === 'full' ? 115 : 50;
        else {
          a = 245;
          c = this.noise[i];
        }
      }
      img.data[i * 4] = c;
      img.data[i * 4 + 1] = c + 2;
      img.data[i * 4 + 2] = c + 3;
      img.data[i * 4 + 3] = a;
    }
    g.putImageData(img, 0, 0);
  }

  /** Map metres from a client point on the minimap. */
  toWorld(clientX: number, clientY: number): [number, number] {
    const r = this.canvas.getBoundingClientRect();
    const m = this.world.map;
    const v = this.view;
    if (!v) return [((clientX - r.left) / r.width) * m.w, ((clientY - r.top) / r.height) * m.h];
    // undo the turn: offset from the centre, rotated back by the yaw
    const dx = ((clientX - r.left) / r.width - 0.5) * m.w;
    const dy = ((clientY - r.top) / r.height - 0.5) * m.h;
    const c = Math.cos(-v.yaw);
    const sn = Math.sin(-v.yaw);
    return [v.x + dx * c - dy * sn, v.z + dx * sn + dy * c];
  }

  /** Where the target is known to be (mm): live while in sight, else its post; null once it's done. */
  private targetSpot(): [number, number] | null {
    const w = this.world;
    const ms = w.mission;
    if (!ms || ms.state !== MISSION_RUNNING) return null;
    const t = w.units.find((u) => u.id === ms.target);
    const seen = t && (this.fogMode === 'off' || !!w.vision.vis[Math.floor(t.y / 1000) * w.map.w + Math.floor(t.x / 1000)]);
    return seen && t ? [t.x, t.y] : [ms.postX, ms.postY];
  }

  /** Every place pinging now: the target while it's running, extraction once open, then the caller's. */
  activePings(): Ping[] {
    const out: Ping[] = [];
    const ms = this.world?.mission;
    const t = this.targetSpot();
    if (t) out.push({ x: t[0] / 1000, z: t[1] / 1000, color: '#ffc640', period: PING_PERIOD });
    else if (ms && ms.state >= MISSION_EXTRACT) out.push({ x: ms.ex / 1000, z: ms.ey / 1000, color: '#40ff9a', period: PING_PERIOD });
    return out.concat(this.pings);
  }

  /** Rings going out from each ping, wide enough to cross whatever part of the map is showing. */
  private drawPings(s: number, time: number): void {
    const g = this.g;
    const m = this.world.map;
    const v = this.view;
    for (const [k, p] of this.activePings().entries()) {
      const ph = (time + k * 0.4) % p.period;
      if (ph > PING_SWEEP) continue;
      const f = ph / PING_SWEEP;
      // reach the far side of the view: the map's diagonal, or from the turning view's centre
      const reach = v ? Math.hypot(p.x - v.x, p.z - v.z) + m.w * 0.75 : Math.hypot(m.w, m.h);
      const r = (1 - (1 - f) * (1 - f)) * reach * s;
      g.strokeStyle = p.color;
      g.globalAlpha = 0.85 * (1 - f);
      g.lineWidth = 2;
      g.beginPath();
      g.arc(p.x * s, p.z * s, Math.max(2, r), 0, Math.PI * 2);
      g.stroke();
    }
    g.globalAlpha = 1;
  }

  /** Mission marks: a gold diamond on the target (live if in sight, else its post), a green ring at extraction. */
  private drawMission(s: number, time: number): void {
    const w = this.world;
    const ms = w.mission;
    if (!ms) return;
    const g = this.g;
    const spot = this.targetSpot();
    if (spot) {
      const x = (spot[0] / 1000) * s;
      const y = (spot[1] / 1000) * s;
      g.fillStyle = '#ffc640';
      g.strokeStyle = '#111';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x, y - 6);
      g.lineTo(x + 6, y);
      g.lineTo(x, y + 6);
      g.lineTo(x - 6, y);
      g.closePath();
      g.fill();
      g.stroke();
    }
    const open = ms.state >= MISSION_EXTRACT;
    const ex = (ms.ex / 1000) * s;
    const ey = (ms.ey / 1000) * s;
    const r = Math.max(5, (EXTRACT_RADIUS / 1000) * s);
    g.strokeStyle = '#40ff9a';
    g.globalAlpha = open ? 0.6 + 0.4 * Math.abs(Math.sin(time * 3)) : 0.45;
    g.lineWidth = open ? 2.5 : 1.5;
    g.beginPath();
    g.arc(ex, ey, r, 0, Math.PI * 2);
    g.stroke();
    g.globalAlpha = 1;
  }

  draw(selected: Set<number>, footprint: [number, number][], time: number): void {
    const c = this.canvas;
    const g = this.g;
    const w = this.world;
    const m = w.map;
    const s = c.width / m.w;
    this.updateFog();
    g.imageSmoothingEnabled = false;
    const v = this.view;
    g.save();
    if (v) {
      g.fillStyle = '#08090b';
      g.fillRect(0, 0, c.width, c.height);
      g.translate(c.width / 2, c.height / 2);
      g.rotate(v.yaw);
      g.translate(-v.x * s, -v.z * s);
    }
    g.drawImage(this.base, 0, 0, c.width, c.height);
    g.drawImage(this.fog, 0, 0, c.width, c.height);
    for (const u of w.units) {
      const x = (u.x / 1000) * s;
      const y = (u.y / 1000) * s;
      const vis = !!w.vision.vis[Math.floor(u.y / 1000) * m.w + Math.floor(u.x / 1000)];
      if (u.kind === AGENT) {
        g.fillStyle = u.hp <= 0 ? '#5a5a5a' : selected.has(u.id) ? '#1fb6ff' : '#f2f2f2';
        g.fillRect(x - 3, y - 3, 6, 6);
        const sg = this.groups.get(u.id) ?? 0;
        if (sg && u.hp > 0) {
          g.strokeStyle = SUBGROUP_COLORS[sg];
          g.lineWidth = 2;
          g.strokeRect(x - 5, y - 5, 10, 10);
        }
      } else if (u.kind === HOSTILE || u.kind === POLICE) {
        // enemies and police only while in sight, unless fog is off; the dead stay on explored ground
        const hideUnseen = this.fogMode === 'explored' || this.fogMode === 'full';
        if (u.hp > 0 ? this.fogMode !== 'off' && !vis : hideUnseen && !w.vision.seen[Math.floor(u.y / 1000) * m.w + Math.floor(u.x / 1000)]) continue;
        if (u.kind === POLICE) g.fillStyle = u.hp <= 0 ? '#28324a' : '#4d9dff';
        else g.fillStyle = u.hp <= 0 ? '#5a3030' : '#ff3b3b';
        g.beginPath();
        g.moveTo(x, y - 4);
        g.lineTo(x + 4, y + 3);
        g.lineTo(x - 4, y + 3);
        g.closePath();
        g.fill();
      } else {
        if ((this.fogMode === 'explored' || this.fogMode === 'full') && !w.vision.seen[Math.floor(u.y / 1000) * m.w + Math.floor(u.x / 1000)]) continue;
        g.fillStyle = '#7d7f86';
        g.fillRect(x - 1, y - 1, 2, 2);
      }
    }
    for (const inc of w.incidents) {
      const view = incidentView(w, inc, this.fogMode !== 'off');
      if (!view) continue;
      const color = EVENT_KINDS[inc.kind]?.color ?? '#ff4d4d';
      const ph = (time * 0.8 + ((inc.id * 0.37) % 1)) % 1;
      g.strokeStyle = color;
      g.fillStyle = color;
      if (view === 'seen') {
        // blip at the real spot, with a ping going out from it
        const x = (inc.x / 1000) * s;
        const y = (inc.y / 1000) * s;
        g.globalAlpha = 1;
        g.beginPath();
        g.arc(x, y, 3, 0, Math.PI * 2);
        g.fill();
        g.globalAlpha = 1 - ph;
        g.lineWidth = 1.5;
        g.beginPath();
        g.arc(x, y, 3 + ph * 10, 0, Math.PI * 2);
        g.stroke();
      } else {
        // heard only: echo rings and a dashed circle around where it might be
        const x = (inc.ex / 1000) * s;
        const y = (inc.ey / 1000) * s;
        const unsure = Math.max(6, 9 * s);
        g.lineWidth = 1;
        g.globalAlpha = 0.55;
        g.setLineDash([2, 3]);
        g.beginPath();
        g.arc(x, y, unsure, 0, Math.PI * 2);
        g.stroke();
        g.setLineDash([]);
        for (let k = 0; k < 2; k++) {
          const p = (ph + k * 0.5) % 1;
          g.globalAlpha = 0.8 * (1 - p);
          g.beginPath();
          g.arc(x, y, 2 + p * unsure, 0, Math.PI * 2);
          g.stroke();
        }
      }
      g.globalAlpha = 1;
    }
    // guarded zones: a red circle once seen (the target's compound always)
    for (const z of w.zones) {
      if (!w.units.some((u) => u.kind === HOSTILE && u.group === z.group && u.hp > 0)) continue;
      const own = w.mission && z.group === w.mission.group;
      if (this.fogMode !== 'off' && !own && !w.vision.seen[Math.floor(z.y / 1000) * m.w + Math.floor(z.x / 1000)]) continue;
      g.strokeStyle = 'rgba(255,59,59,0.7)';
      g.lineWidth = 1.2;
      g.beginPath();
      g.arc((z.x / 1000) * s, (z.y / 1000) * s, (ZONE.radius / 1000) * s, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = 'rgba(255,59,59,0.12)';
      g.beginPath();
      g.arc((z.x / 1000) * s, (z.y / 1000) * s, ((ZONE.radius * ZONE.corePct) / 100000) * s, 0, Math.PI * 2);
      g.fill();
    }
    this.drawPings(s, time);
    this.drawMission(s, time);
    if (footprint.length >= 3) {
      g.strokeStyle = 'rgba(255,255,255,0.85)';
      g.lineWidth = 1.5;
      g.beginPath();
      footprint.forEach(([x, z], i) => (i ? g.lineTo(x * s, z * s) : g.moveTo(x * s, z * s)));
      g.closePath();
      g.stroke();
    }
    g.restore();
    if (v) {
      // which way is north, on the rim
      const rr = c.width / 2 - 8;
      const nx = c.width / 2 + Math.sin(v.yaw) * rr;
      const ny = c.height / 2 - Math.cos(v.yaw) * rr;
      g.fillStyle = 'rgba(0,0,0,0.6)';
      g.beginPath();
      g.arc(nx, ny, 7, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#fff';
      g.font = 'bold 10px system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('N', nx, ny + 0.5);
    }
  }
}
