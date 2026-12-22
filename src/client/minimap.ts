// SPDX-License-Identifier: Apache-2.0
// Minimap, north-up or turning with the camera (centred on the view, forward
// up, an N on the rim): a static base image of the city, a fog layer, units,
// events and the camera footprint drawn each frame. Events your squad can see
// show as sharp blips at their real spot; events only heard show as radar
// echoes around a guessed spot. Unexplored ground looks like static.

import { deedSpot, wardWith } from './missionFocus.ts';
import { AGENT, EXTRACT_RADIUS, HOSTILE, MISSION_EXTRACT, POLICE, type World } from '../sim/index.ts';
import { ROAD_WIDTH, districtAt, isRoad, type Transit } from '../sim/index.ts';

/** Building shade shift by district (Downtown, Housing blocks, Market, Industrial). */
const DISTRICT_RGB = [
  [-8, 0, 12],
  [10, 3, -8],
  [16, -4, -14],
  [8, 6, -16],
];
import { EVENT_KINDS } from '#theme/content/events.ts';
import { ZONE } from '#theme/content/combat.ts';
import { incidentView, FOG_MODES, type FogMode, unitKnown, zoneShown } from './visibility.ts';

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

  setWorld(world: World): void {
    this.world = world;
    const map = world.map;
    this.base.width = map.w;
    this.base.height = map.h;
    const ctx = this.base.getContext('2d')!;
    const img = ctx.createImageData(map.w, map.h);
    for (let y = 0; y < map.h; y++) {
      for (let x = 0; x < map.w; x++) {
        const i = y * map.w + x;
        let shade: number;
        if (map.blocked[i]) shade = 110 + Math.min(110, map.height[i] / 2);
        else shade = isRoad(x, y, map) ? 26 : 44;
        // the raised quarter's open ground a little lighter, its ramps and stairs between
        if (!map.blocked[i] && map.ground && map.ground[i]) shade += Math.round((map.ground[i] * 10) / 60);
        // raised walkways read as a pale strip over the street
        if (map.deck && map.deck[i]) shade = 92;
        // accessible roofs read faintly cool, their stairs a little brighter
        const cool = map.roof && map.roof[i] ? 18 : map.stair && map.stair[i] ? 40 : 0;
        const green = !map.blocked[i] && map.park && map.park[i] ? 14 : 0;
        const tint = map.blocked[i] && map.height[i] >= 30 && !cool ? DISTRICT_RGB[districtAt(map, x, y)] : DISTRICT_RGB[0].map(() => 0);
        img.data[i * 4] = shade - (cool >> 1) - green + tint[0];
        img.data[i * 4 + 1] = shade + green + tint[1];
        img.data[i * 4 + 2] = shade + 3 + cool - green + tint[2];
        img.data[i * 4 + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    // the raised railway and expressway: thin strips down their streets
    const strip = (line: Transit | undefined, fromTile: number, toTile: number, col: string): void => {
      if (!line) return;
      ctx.fillStyle = col;
      if (line.vert) ctx.fillRect(line.road + fromTile, 0, toTile - fromTile, map.h);
      else ctx.fillRect(0, line.road + fromTile, map.w, toTile - fromTile);
    };
    strip(map.skyway, 0, ROAD_WIDTH, 'rgba(150,150,165,0.55)');
    strip(map.rail, 1, ROAD_WIDTH - 1, 'rgba(190,150,90,0.6)');
    // landmarks: a thin outline, so they can be found at a glance
    ctx.strokeStyle = 'rgba(140,220,255,0.75)';
    ctx.lineWidth = 1;
    for (const landmark of map.landmarks ?? []) ctx.strokeRect(landmark.x + 0.5, landmark.y + 0.5, landmark.w - 1, landmark.h - 1);
    this.fog.width = map.w;
    this.fog.height = map.h;
    this.noise = new Uint8Array(map.w * map.h);
    let noiseSeed = (map.seed ^ 0x9e3779b9) >>> 0;
    for (let i = 0; i < this.noise.length; i++) {
      noiseSeed = (Math.imul(noiseSeed, 1664525) + 1013904223) >>> 0;
      this.noise[i] = 8 + (noiseSeed >>> 28);
    }
    this.fogShown = -1;
  }

  private updateFog(): void {
    const vision = this.world.vision;
    const mode = this.fogMode;
    const key = mode === 'off' ? -1 : vision.version * 4 + FOG_MODES.indexOf(mode);
    if (key === this.fogShown) return;
    this.fogShown = key;
    const map = this.world.map;
    const ctx = this.fog.getContext('2d')!;
    const img = ctx.createImageData(map.w, map.h);
    for (let i = 0; i < map.w * map.h; i++) {
      let alpha = 0;
      let colour = 0;
      if (mode !== 'off' && !vision.vis[i]) {
        if (mode === 'intel') alpha = 70; // shade outside current sight so its edge reads
        else if (vision.seen[i]) alpha = mode === 'full' ? 115 : 50;
        else {
          alpha = 245;
          colour = this.noise[i];
        }
      }
      img.data[i * 4] = colour;
      img.data[i * 4 + 1] = colour + 2;
      img.data[i * 4 + 2] = colour + 3;
      img.data[i * 4 + 3] = alpha;
    }
    ctx.putImageData(img, 0, 0);
  }

  /** Map metres from a client point on the minimap. */
  toWorld(clientX: number, clientY: number): [number, number] {
    const rect = this.canvas.getBoundingClientRect();
    const map = this.world.map;
    const view = this.view;
    if (!view) return [((clientX - rect.left) / rect.width) * map.w, ((clientY - rect.top) / rect.height) * map.h];
    // undo the turn: offset from the centre, rotated back by the yaw
    const dx = ((clientX - rect.left) / rect.width - 0.5) * map.w;
    const dy = ((clientY - rect.top) / rect.height - 0.5) * map.h;
    const cos = Math.cos(-view.yaw);
    const sn = Math.sin(-view.yaw);
    return [view.x + dx * cos - dy * sn, view.z + dx * sn + dy * cos];
  }

  /** Where the mission's deed is to be done (mm; missionFocus.ts): null once it's done. */
  private targetSpot(): [number, number] | null {
    return deedSpot(this.world, this.fogMode);
  }

  /** Every place pinging now: the target while it's running, extraction once open, then the caller's. */
  activePings(): Ping[] {
    const out: Ping[] = [];
    const ms = this.world?.mission;
    const tile = this.targetSpot();
    if (tile) out.push({ x: tile[0] / 1000, z: tile[1] / 1000, color: '#ffc640', period: PING_PERIOD });
    else if (ms && ms.state >= MISSION_EXTRACT) out.push({ x: ms.ex / 1000, z: ms.ey / 1000, color: '#40ff9a', period: PING_PERIOD });
    return out.concat(this.pings);
  }

  /** Rings going out from each ping, wide enough to cross whatever part of the map is showing. */
  private drawPings(scale: number, time: number): void {
    const ctx = this.g;
    const map = this.world.map;
    const view = this.view;
    for (const [k, p] of this.activePings().entries()) {
      const ph = (time + k * 0.4) % p.period;
      if (ph > PING_SWEEP) continue;
      const progress = ph / PING_SWEEP;
      // reach the far side of the view: the map's diagonal, or from the turning view's centre
      const reach = view ? Math.hypot(p.x - view.x, p.z - view.z) + map.w * 0.75 : Math.hypot(map.w, map.h);
      const radius = (1 - (1 - progress) * (1 - progress)) * reach * scale;
      ctx.strokeStyle = p.color;
      ctx.globalAlpha = 0.85 * (1 - progress);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x * scale, p.z * scale, Math.max(2, radius), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  /** Mission marks: a gold diamond on the target (live if in sight, else its post), a green ring at extraction. */
  private drawMission(scale: number, time: number): void {
    const world = this.world;
    const ms = world.mission;
    if (!ms) return;
    const ctx = this.g;
    const spot = this.targetSpot();
    if (spot) {
      const x = (spot[0] / 1000) * scale;
      const y = (spot[1] / 1000) * scale;
      ctx.fillStyle = '#ffc640';
      ctx.strokeStyle = '#111';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, y - 6);
      ctx.lineTo(x + 6, y);
      ctx.lineTo(x, y + 6);
      ctx.lineTo(x - 6, y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    // the person in the squad's charge: a cyan dot with a ring
    const ward = wardWith(world);
    if (ward) {
      ctx.fillStyle = '#5fe3ff';
      ctx.strokeStyle = '#111';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc((ward.x / 1000) * scale, (ward.y / 1000) * scale, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    const open = ms.state >= MISSION_EXTRACT;
    const ex = (ms.ex / 1000) * scale;
    const ey = (ms.ey / 1000) * scale;
    const radius = Math.max(5, (EXTRACT_RADIUS / 1000) * scale);
    ctx.strokeStyle = '#40ff9a';
    ctx.globalAlpha = open ? 0.6 + 0.4 * Math.abs(Math.sin(time * 3)) : 0.45;
    ctx.lineWidth = open ? 2.5 : 1.5;
    ctx.beginPath();
    ctx.arc(ex, ey, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  draw(selected: Set<number>, footprint: [number, number][], time: number): void {
    const canvas = this.canvas;
    const ctx = this.g;
    const world = this.world;
    const map = world.map;
    const scale = canvas.width / map.w;
    this.updateFog();
    ctx.imageSmoothingEnabled = false;
    const viewState = this.view;
    ctx.save();
    if (viewState) {
      ctx.fillStyle = '#08090b';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate(viewState.yaw);
      ctx.translate(-viewState.x * scale, -viewState.z * scale);
    }
    ctx.drawImage(this.base, 0, 0, canvas.width, canvas.height);
    ctx.drawImage(this.fog, 0, 0, canvas.width, canvas.height);
    for (const unit of world.units) {
      const x = (unit.x / 1000) * scale;
      const y = (unit.y / 1000) * scale;
      if (unit.kind === AGENT) {
        ctx.fillStyle = unit.hp <= 0 ? '#5a5a5a' : selected.has(unit.id) ? '#1fb6ff' : '#f2f2f2';
        ctx.fillRect(x - 3, y - 3, 6, 6);
        const sg = this.groups.get(unit.id) ?? 0;
        if (sg && unit.hp > 0) {
          ctx.strokeStyle = SUBGROUP_COLORS[sg];
          ctx.lineWidth = 2;
          ctx.strokeRect(x - 5, y - 5, 10, 10);
        }
      } else if (unit.kind === HOSTILE || unit.kind === POLICE) {
        if (!unitKnown(world, this.fogMode, unit)) continue;
        if (unit.kind === POLICE) ctx.fillStyle = unit.hp <= 0 ? '#28324a' : '#4d9dff';
        else ctx.fillStyle = unit.hp <= 0 ? '#5a3030' : '#ff3b3b';
        ctx.beginPath();
        ctx.moveTo(x, y - 4);
        ctx.lineTo(x + 4, y + 3);
        ctx.lineTo(x - 4, y + 3);
        ctx.closePath();
        ctx.fill();
      } else {
        if (!unitKnown(world, this.fogMode, unit)) continue;
        ctx.fillStyle = '#7d7f86';
        ctx.fillRect(x - 1, y - 1, 2, 2);
      }
    }
    for (const inc of world.incidents) {
      const view = incidentView(world, inc, this.fogMode);
      if (!view) continue;
      const color = EVENT_KINDS[inc.kind]?.color ?? '#ff4d4d';
      const ph = (time * 0.8 + ((inc.id * 0.37) % 1)) % 1;
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      if (view === 'seen') {
        // blip at the real spot, with a ping going out from it
        const x = (inc.x / 1000) * scale;
        const y = (inc.y / 1000) * scale;
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.arc(x, y, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1 - ph;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(x, y, 3 + ph * 10, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        // heard only: echo rings and a dashed circle around where it might be
        const x = (inc.ex / 1000) * scale;
        const y = (inc.ey / 1000) * scale;
        const unsure = Math.max(6, 9 * scale);
        ctx.lineWidth = 1;
        ctx.globalAlpha = 0.55;
        ctx.setLineDash([2, 3]);
        ctx.beginPath();
        ctx.arc(x, y, unsure, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        for (let ring = 0; ring < 2; ring++) {
          const phase = (ph + ring * 0.5) % 1;
          ctx.globalAlpha = 0.8 * (1 - phase);
          ctx.beginPath();
          ctx.arc(x, y, 2 + phase * unsure, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
    }
    // guarded zones: a red circle once seen (the target's compound always)
    for (const zone of world.zones) {
      if (!world.units.some((other) => other.kind === HOSTILE && other.group === zone.group && other.hp > 0)) continue;
      if (!zoneShown(world, this.fogMode, zone)) continue;
      ctx.strokeStyle = 'rgba(255,59,59,0.7)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc((zone.x / 1000) * scale, (zone.y / 1000) * scale, (ZONE.radius / 1000) * scale, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,59,59,0.12)';
      ctx.beginPath();
      ctx.arc((zone.x / 1000) * scale, (zone.y / 1000) * scale, ((ZONE.radius * ZONE.corePct) / 100000) * scale, 0, Math.PI * 2);
      ctx.fill();
    }
    this.drawPings(scale, time);
    this.drawMission(scale, time);
    if (footprint.length >= 3) {
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      footprint.forEach(([x, z], i) => (i ? ctx.lineTo(x * scale, z * scale) : ctx.moveTo(x * scale, z * scale)));
      ctx.closePath();
      ctx.stroke();
    }
    ctx.restore();
    if (viewState) {
      // which way is north, on the rim
      const rr = canvas.width / 2 - 8;
      const nx = canvas.width / 2 + Math.sin(viewState.yaw) * rr;
      const ny = canvas.height / 2 - Math.cos(viewState.yaw) * rr;
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.beginPath();
      ctx.arc(nx, ny, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 10px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('N', nx, ny + 0.5);
    }
  }
}
