// North-up minimap: a static base image of the city, plus units, alerts and
// the camera footprint drawn each frame.

import { AGENT, isRoad, type World } from '../sim/index.ts';

export class Minimap {
  private base: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private world!: World;
  canvas: HTMLCanvasElement;
  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d')!;
    this.base = document.createElement('canvas');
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
        else v = isRoad(x, y) ? 26 : 44;
        img.data[i * 4] = v;
        img.data[i * 4 + 1] = v;
        img.data[i * 4 + 2] = v + 3;
        img.data[i * 4 + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
  }

  /** Map metres from a client point on the minimap. */
  toWorld(clientX: number, clientY: number): [number, number] {
    const r = this.canvas.getBoundingClientRect();
    const m = this.world.map;
    return [((clientX - r.left) / r.width) * m.w, ((clientY - r.top) / r.height) * m.h];
  }

  draw(selected: Set<number>, footprint: [number, number][], time: number): void {
    const c = this.canvas;
    const g = this.g;
    const w = this.world;
    const s = c.width / w.map.w;
    g.imageSmoothingEnabled = false;
    g.drawImage(this.base, 0, 0, c.width, c.height);
    for (const u of w.units) {
      const x = (u.x / 1000) * s;
      const y = (u.y / 1000) * s;
      if (u.kind === AGENT) {
        g.fillStyle = selected.has(u.id) ? '#1fb6ff' : '#f2f2f2';
        g.fillRect(x - 3, y - 3, 6, 6);
      } else {
        g.fillStyle = '#7d7f86';
        g.fillRect(x - 1, y - 1, 2, 2);
      }
    }
    const pulse = 5 + 2 * Math.sin(time * 6);
    g.strokeStyle = '#ff4d4d';
    g.lineWidth = 2;
    for (const inc of w.incidents) {
      g.beginPath();
      g.arc((inc.x / 1000) * s, (inc.y / 1000) * s, pulse, 0, Math.PI * 2);
      g.stroke();
    }
    if (footprint.length >= 3) {
      g.strokeStyle = 'rgba(255,255,255,0.85)';
      g.lineWidth = 1.5;
      g.beginPath();
      footprint.forEach(([x, z], i) => (i ? g.lineTo(x * s, z * s) : g.moveTo(x * s, z * s)));
      g.closePath();
      g.stroke();
    }
  }
}
