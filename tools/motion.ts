// SPDX-License-Identifier: Apache-2.0
// Reads a file saved by the Record button (src/client/motionRecorder.ts) and
// says what went wrong in the figures' motion, and when: legs that didn't
// reach where their ankle was sent, planted feet off the floor, landings
// planned off the floor, feet flung high, hips dropping low or jumping, joints
// moving impossibly fast. With --sheet it draws one figure frame by frame from
// the side (along the way it moves) into an SVG contact sheet.
//
//   node tools/motion.ts greybox-motion-....json.gz
//   node tools/motion.ts FILE --fig 12 --from 3.2 --to 4.0 --every 2 --sheet out.svg

import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

interface Fig {
  id: string;
  p: number[];
  legs: number[];
  feet?: number[];
  floor?: number[];
  origin?: number[];
  info?: Record<string, number>;
}
interface Frame {
  t: number;
  dt: number;
  tick?: number;
  alpha?: number;
  figs: Fig[];
}
interface MotionFile {
  format: string;
  view: string;
  joints: string[];
  frames: Frame[];
}

type V = [number, number, number];

export function readMotion(path: string): MotionFile {
  const raw = readFileSync(path);
  const text = raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw).toString('utf8') : raw.toString('utf8');
  const data = JSON.parse(text) as MotionFile;
  if (data.format !== 'greybox-motion') throw new Error('not a greybox motion file');
  return data;
}

const at = (arr: number[], k: number): V => [arr[k * 3] / 1000, arr[k * 3 + 1] / 1000, arr[k * 3 + 2] / 1000];
const dist = (a: V, b: V): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** One thing wrong, over a run of frames. */
export interface Finding {
  fig: string;
  what: string;
  from: number;
  to: number;
  worst: number;
  worstAt: number;
}

/** Look for faults in every figure's motion. */
export function findFaults(data: MotionFile): Finding[] {
  const J = Object.fromEntries(data.joints.map((name, i) => [name, i]));
  const open = new Map<string, Finding>();
  const out: Finding[] = [];
  const mark = (fig: string, what: string, t: number, value: number, bad: boolean): void => {
    const key = `${fig}|${what}`;
    const f = open.get(key);
    if (bad) {
      if (f && t - f.to < 0.1) {
        f.to = t;
        if (value > f.worst) {
          f.worst = value;
          f.worstAt = t;
        }
      } else {
        if (f) out.push(f);
        open.set(key, { fig, what, from: t, to: t, worst: value, worstAt: t });
      }
    }
  };
  const last = new Map<string, { t: number; p: number[]; feet?: number[] }>();
  for (const frame of data.frames) {
    for (const fig of frame.figs) {
      const t = frame.t;
      // legs: ankle end against where it was sent
      for (let leg = 0; leg < 2; leg++) {
        const miss = dist(at(fig.legs, leg * 2), at(fig.legs, leg * 2 + 1));
        mark(fig.id, `${leg ? 'right' : 'left'} leg short of its target (m)`, t, miss, miss > 0.05);
      }
      // (on a ladder the hands and feet are on the rungs, drawn apart from
      // the walking feet recorded here, which aren't checked against a floor)
      if (fig.feet && fig.floor && !fig.info?.ladder) {
        for (let k = 0; k < 2; k++) {
          // each foot: where it is (3), where it comes down (3), in the air (1)
          const base = k * 7;
          const inAir = fig.feet[base + 6] === 1;
          const footAt: V = [fig.feet[base] / 1000, fig.feet[base + 1] / 1000, fig.feet[base + 2] / 1000];
          const targetAt: V = [fig.feet[base + 3] / 1000, fig.feet[base + 4] / 1000, fig.feet[base + 5] / 1000];
          const floorAt = fig.floor[k] / 1000;
          const floorTarget = fig.floor[2 + k] / 1000;
          const side = k ? 'right' : 'left';
          if (!inAir) {
            const off = footAt[1] - floorAt;
            // the heel peels up over the toes at the end of a stance (up to ~10 cm)
            mark(fig.id, `${side} planted foot below the floor (m)`, t, -off, off < -0.03);
            mark(fig.id, `${side} planted foot above the floor (m)`, t, off, off > 0.14);
          } else {
            mark(fig.id, `${side} foot coming down off the floor there (m)`, t, Math.abs(targetAt[1] - floorTarget), Math.abs(targetAt[1] - floorTarget) > 0.03);
            const high = footAt[1] - Math.max(floorAt, floorTarget);
            mark(fig.id, `${side} swinging foot high (m above the floor)`, t, high, high > 0.55);
            mark(fig.id, `${side} swinging foot under the floor (m)`, t, -(footAt[1] - floorAt), footAt[1] - floorAt < -0.03);
          }
        }
        // a leg folded under the body: a planted foot's ankle nearer its hip
        // than 0.45 m (standing about 0.87 m, running on the level never under
        // 0.78 m, a step up a 0.3 m tread about 0.58 m), the knee bent deep with the body on it. (Until 2026-12-19
        // this was the hips under 0.55 m over the higher foot, which read
        // every stride down a flight as sunk.)
        for (let k = 0; k < 2; k++) {
          if (fig.feet[k * 7 + 6] === 1) continue;
          const reach = dist(at(fig.p, k ? J.hipR : J.hipL), at(fig.p, k ? J.ankleR : J.ankleL));
          mark(fig.id, `${k ? 'right' : 'left'} planted leg folded (m hip to ankle, under 0.45)`, t, 0.45 - reach, reach < 0.45);
        }
      }
      const before = last.get(fig.id);
      if (before && frame.dt > 0 && t - before.t < 0.1) {
        const dt = t - before.t;
        // the hips' rise or fall in a frame, and any joint's speed
        const dy = Math.abs(fig.p[J.pelvis * 3 + 1] - before.p[J.pelvis * 3 + 1]) / 1000 / dt;
        mark(fig.id, 'hips moving up or down fast (m/s)', t, dy, dy > 3);
        let fastest = 0;
        let which = '';
        for (const [name, i] of Object.entries(J)) {
          const v = dist(at(fig.p, i), at(before.p, i)) / dt;
          if (v > fastest) {
            fastest = v;
            which = name;
          }
        }
        mark(fig.id, `joint flung (m/s; fastest ${which})`, t, fastest, fastest > 14);
        // a foot lifting while still ahead of the hips, along the way they
        // go: the legs out in front of the body (Chris's recording of the
        // lab's Steps, 2026-12-20); a steady stride lifts a foot well behind
        const mx = fig.p[J.pelvis * 3] - before.p[J.pelvis * 3];
        const mz = fig.p[J.pelvis * 3 + 2] - before.p[J.pelvis * 3 + 2];
        const moved = Math.hypot(mx, mz);
        if (fig.feet && before.feet && moved / 1000 / dt > 0.3) {
          for (let k = 0; k < 2; k++) {
            if (!(fig.feet[k * 7 + 6] === 1 && before.feet[k * 7 + 6] !== 1)) continue;
            const ankle = k ? J.ankleR : J.ankleL;
            const ahead = ((before.p[ankle * 3] - before.p[J.pelvis * 3]) * mx + (before.p[ankle * 3 + 2] - before.p[J.pelvis * 3 + 2]) * mz) / moved / 1000;
            mark(fig.id, `${k ? 'right' : 'left'} foot lifted ahead of the hips (m)`, t, ahead, ahead > 0.05);
          }
        }
      }
      last.set(fig.id, { t, p: fig.p, feet: fig.feet });
    }
  }
  out.push(...open.values());
  return out.sort((a, b) => a.from - b.from);
}

/** An SVG contact sheet of one figure, seen from its right side (along the
 *  way it moves), every `every` frames from `from` to `to` seconds. */
export function drawSheet(data: MotionFile, id: string, from: number, to: number, every: number): string {
  const J = Object.fromEntries(data.joints.map((name, i) => [name, i]));
  const frames = data.frames.filter((f) => f.t >= from && f.t <= to).filter((_, i) => i % every === 0);
  const W = 220;
  const H = 260;
  const cols = 6;
  const rows = Math.ceil(frames.length / cols);
  const parts: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" width="${cols * W}" height="${rows * H}" font-family="sans-serif" font-size="11"><rect width="100%" height="100%" fill="white"/>`];
  const bones: [string, string][] = [['pelvis', 'chest'], ['chest', 'head'], ['pelvis', 'hipL'], ['pelvis', 'hipR'], ['hipL', 'kneeL'], ['kneeL', 'ankleL'], ['ankleL', 'heelL'], ['heelL', 'toeL'], ['ankleL', 'toeL'], ['hipR', 'kneeR'], ['kneeR', 'ankleR'], ['ankleR', 'heelR'], ['heelR', 'toeR'], ['ankleR', 'toeR'], ['chest', 'shoulderL'], ['chest', 'shoulderR'], ['shoulderL', 'elbowL'], ['elbowL', 'wristL'], ['shoulderR', 'elbowR'], ['elbowR', 'wristR']];
  // the way it moves each frame: the hips' travel over the frames either side
  const all = data.frames.map((f) => f.figs.find((g) => g.id === id));
  const wayAt = (frame: Frame): [number, number] => {
    const i = data.frames.indexOf(frame);
    const a = all[Math.max(0, i - 6)] ?? all[i]!;
    const b = all[Math.min(all.length - 1, i + 6)] ?? all[i]!;
    const pa = at(a.p, J.pelvis);
    const pb = at(b.p, J.pelvis);
    const len = Math.hypot(pb[0] - pa[0], pb[2] - pa[2]);
    return len > 0.05 ? [(pb[0] - pa[0]) / len, (pb[2] - pa[2]) / len] : [1, 0];
  };
  frames.forEach((frame, n) => {
    const fig = frame.figs.find((g) => g.id === id);
    if (!fig) return;
    const [ax, az] = wayAt(frame);
    const ox = (n % cols) * W;
    const oy = Math.floor(n / cols) * H;
    const pelvis = at(fig.p, J.pelvis);
    const ground = fig.floor ? Math.min(...fig.floor) / 1000 : pelvis[1] - 0.9;
    // 100 px a metre, the hips in the middle, the lowest floor near the foot of the panel
    const sx = (v: V): number => ox + W / 2 + ((v[0] - pelvis[0]) * ax + (v[2] - pelvis[2]) * az) * 100;
    const sy = (y: number): number => oy + H - 30 - (y - ground) * 100;
    parts.push(`<rect x="${ox}" y="${oy}" width="${W}" height="${H}" fill="none" stroke="#ccc"/>`);
    parts.push(`<text x="${ox + 4}" y="${oy + 13}">t ${frame.t.toFixed(3)} s${frame.tick !== undefined ? ` tick ${frame.tick}` : ''}</text>`);
    if (fig.feet && fig.floor) {
      for (let k = 0; k < 2; k++) {
        const base = k * 7;
        const foot: V = [fig.feet[base] / 1000, fig.feet[base + 1] / 1000, fig.feet[base + 2] / 1000];
        const target: V = [fig.feet[base + 3] / 1000, fig.feet[base + 4] / 1000, fig.feet[base + 5] / 1000];
        const colour = k ? '#c33' : '#36c';
        // floor under the foot and under where it comes down
        parts.push(`<line x1="${sx(foot) - 12}" x2="${sx(foot) + 12}" y1="${sy(fig.floor[k] / 1000)}" y2="${sy(fig.floor[k] / 1000)}" stroke="#888" stroke-width="3"/>`);
        parts.push(`<line x1="${sx(target) - 12}" x2="${sx(target) + 12}" y1="${sy(fig.floor[2 + k] / 1000)}" y2="${sy(fig.floor[2 + k] / 1000)}" stroke="#bbb" stroke-width="3"/>`);
        if (fig.feet[base + 6] === 1) parts.push(`<circle cx="${sx(target)}" cy="${sy(target[1])}" r="4" fill="none" stroke="${colour}"/>`);
      }
    }
    for (const [p, q] of bones) {
      const P = at(fig.p, J[p]);
      const Q = at(fig.p, J[q]);
      const colour = p.endsWith('L') || q.endsWith('L') ? '#36c' : p.endsWith('R') || q.endsWith('R') ? '#c33' : '#222';
      parts.push(`<line x1="${sx(P).toFixed(1)}" y1="${sy(P[1]).toFixed(1)}" x2="${sx(Q).toFixed(1)}" y2="${sy(Q[1]).toFixed(1)}" stroke="${colour}" stroke-width="2"/>`);
    }
    // where each ankle was sent: a cross, joined to where it got when short
    for (let leg = 0; leg < 2; leg++) {
      const end = at(fig.legs, leg * 2);
      const target = at(fig.legs, leg * 2 + 1);
      const x = sx(target);
      const y = sy(target[1]);
      parts.push(`<path d="M${x - 3} ${y - 3}L${x + 3} ${y + 3}M${x - 3} ${y + 3}L${x + 3} ${y - 3}" stroke="#090"/>`);
      if (dist(end, target) > 0.03) parts.push(`<line x1="${sx(end)}" y1="${sy(end[1])}" x2="${x}" y2="${y}" stroke="#090" stroke-dasharray="2 2"/>`);
    }
    if (fig.info) parts.push(`<text x="${ox + 4}" y="${oy + H - 8}" fill="#555">${Object.entries(fig.info).map(([k, v]) => `${k} ${v}`).join(' ')}</text>`);
  });
  parts.push('</svg>');
  return parts.join('');
}

if (process.argv[1]?.endsWith('motion.ts')) {
  const args = process.argv.slice(2);
  const file = args[0];
  if (!file) {
    console.log('node tools/motion.ts FILE [--fig ID --from S --to S --every N --sheet OUT.svg]');
    process.exit(1);
  }
  const flag = (name: string): string | undefined => {
    const i = args.indexOf(`--${name}`);
    return i > 0 ? args[i + 1] : undefined;
  };
  const data = readMotion(file);
  const first = data.frames[0]?.t ?? 0;
  const lastT = data.frames[data.frames.length - 1]?.t ?? 0;
  const ids = [...new Set(data.frames.flatMap((f) => f.figs.map((g) => g.id)))];
  console.log(`${data.view}: ${data.frames.length} frames, ${first.toFixed(2)} to ${lastT.toFixed(2)} s, figures ${ids.join(', ')}`);
  const sheet = flag('sheet');
  if (sheet) {
    const id = flag('fig') ?? ids[0];
    writeFileSync(sheet, drawSheet(data, id, Number(flag('from') ?? first), Number(flag('to') ?? first + 1), Number(flag('every') ?? 1)));
    console.log(`drew ${id} to ${sheet}`);
  } else {
    const only = flag('fig');
    for (const f of findFaults(data)) {
      if (only && f.fig !== only) continue;
      console.log(`${f.fig}\t${f.from.toFixed(2)}-${f.to.toFixed(2)} s\t${f.what}: worst ${f.worst.toFixed(3)} at ${f.worstAt.toFixed(2)} s`);
    }
  }
}
