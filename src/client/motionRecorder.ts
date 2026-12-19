// SPDX-License-Identifier: Apache-2.0
// The Record button: the last 10 seconds of every drawn stick figure, frame
// by frame, saved to a file to look into a glitch with. Each frame keeps
// every figure's joints, its legs as solved (where each ankle was asked to go
// and where it got), each foot from the walker (where it is, where it is
// coming down, in the air or not) and the floor under each foot, with the
// frame's time step; the file also carries the animation settings, and in the
// game the replay (the city and every order), so the play can be run again.
// tools/motion.ts reads it: what went wrong and where, and drawings of it.
// Chris (2026-12-19): "is there a way to capture the browser's play? As a
// video or something that could be analyzed slowly", then "I'd like to have a
// record button ... that saves the last 10 seconds."

import type * as THREE from 'three';
import type { LimbSolve, Skeleton } from './animLab/figure.ts';

/** Seconds of motion kept. */
export const KEEP_SECONDS = 10;

/** The joints kept for each figure, in this order. */
export const JOINTS: (keyof Skeleton)[] = ['pelvis', 'chest', 'head', 'hipL', 'hipR', 'kneeL', 'kneeR', 'ankleL', 'ankleR', 'toeL', 'toeR', 'heelL', 'heelR', 'shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'wristL', 'wristR'];

/** One figure as the recorder reads it (Station.motionSample). Points are in
 *  the figure's own space: the scene for the game's figures, the station's
 *  for the lab's (its origin given). */
export interface MotionSample {
  id: string;
  skeleton: Skeleton | undefined;
  solved: readonly LimbSolve[];
  feet?: readonly { at: THREE.Vector3; target: THREE.Vector3; swinging: boolean }[];
  floor?: (x: number, z: number) => number;
  origin?: THREE.Vector3;
  /** A few numbers worth seeing beside the pose (speed, bank and the like). */
  info?: Record<string, number>;
}

/** One figure in one frame, in millimetres. */
export interface RecordedFigure {
  id: string;
  /** JOINTS, x y z each. */
  p: number[];
  /** Left leg then right: ankle end x y z, ankle target x y z. */
  legs: number[];
  /** Left foot then right: where it is x y z, where it comes down x y z, 1 in the air or 0. */
  feet?: number[];
  /** Floor height under each foot where it is, then under where it comes down. */
  floor?: number[];
  origin?: number[];
  info?: Record<string, number>;
}

export interface RecordedFrame {
  /** Seconds since the recorder started. */
  t: number;
  /** Seconds of animation this frame stepped. */
  dt: number;
  /** In the game: the sim tick drawn and how far toward the next (0 to 1). */
  tick?: number;
  alpha?: number;
  figs: RecordedFigure[];
}

const mm = (v: number): number => Math.round(v * 1000);
const xyz = (out: number[], v: THREE.Vector3): void => {
  out.push(mm(v.x), mm(v.y), mm(v.z));
};

/** Keeps the last KEEP_SECONDS of frames. */
export class MotionRecorder {
  private frames: RecordedFrame[] = [];
  private t = 0;

  /** Add a frame of `dt` seconds with these figures. */
  record(dt: number, samples: MotionSample[], at?: { tick: number; alpha: number }): void {
    this.t += dt;
    const figs: RecordedFigure[] = [];
    for (const s of samples) {
      if (!s.skeleton) continue;
      const p: number[] = [];
      for (const joint of JOINTS) xyz(p, s.skeleton[joint]);
      const legs: number[] = [];
      for (const leg of s.solved.slice(0, 2)) {
        xyz(legs, leg.end);
        xyz(legs, leg.target);
      }
      const fig: RecordedFigure = { id: s.id, p, legs };
      if (s.feet) {
        const feet: number[] = [];
        const floor: number[] = [];
        for (const foot of s.feet) {
          xyz(feet, foot.at);
          xyz(feet, foot.target);
          feet.push(foot.swinging ? 1 : 0);
        }
        if (s.floor) {
          for (const foot of s.feet) floor.push(mm(s.floor(foot.at.x, foot.at.z)));
          for (const foot of s.feet) floor.push(mm(s.floor(foot.target.x, foot.target.z)));
          fig.floor = floor;
        }
        fig.feet = feet;
      }
      if (s.origin) fig.origin = [mm(s.origin.x), mm(s.origin.y), mm(s.origin.z)];
      if (s.info) fig.info = Object.fromEntries(Object.entries(s.info).map(([k, v]) => [k, Math.round(v * 1000) / 1000]));
      figs.push(fig);
    }
    this.frames.push({ t: Math.round(this.t * 10000) / 10000, dt: Math.round(dt * 100000) / 100000, ...(at ? { tick: at.tick, alpha: Math.round(at.alpha * 1000) / 1000 } : {}), figs });
    while (this.frames.length && this.frames[0].t < this.t - KEEP_SECONDS) this.frames.shift();
  }

  /** The frames kept, oldest first. */
  kept(): RecordedFrame[] {
    return this.frames.slice();
  }

  clear(): void {
    this.frames = [];
    this.t = 0;
  }
}

/** The file: what was recorded and what to run it again with. */
export function motionFile(view: string, frames: RecordedFrame[], extra: Record<string, unknown>): Record<string, unknown> {
  return { format: 'greybox-motion', version: 1, view, savedAt: new Date().toISOString(), seconds: KEEP_SECONDS, joints: JOINTS, units: 'mm', ...extra, frames };
}

/** The page host's file saving, where the page runs as a claude.ai artifact
 *  (it may not download files itself there); looked up once, at load. */
interface Downloads {
  save(request: { filename: string; data: Blob }): Promise<{ status: string }>;
}
let hostSaver: Downloads | null | undefined;
{
  const host = (globalThis as { claude?: { use?: (name: string) => Promise<unknown> } }).claude;
  if (host?.use) {
    host.use('downloads').then(
      (ns) => (hostSaver = (ns as Downloads | null) ?? null),
      () => (hostSaver = null),
    );
  }
}

/** Why a save didn't happen, for the toast. */
export class SaveRefused extends Error {}

/** Save `data` to a file; resolves to the file's name. In a claude.ai
 *  artifact the host saves it, as plain JSON (the host takes no .gz), after
 *  the viewer confirms; elsewhere (the demo site, a local build) it is
 *  downloaded gzipped where the browser can gzip. */
export async function saveMotion(data: Record<string, unknown>): Promise<string> {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const text = JSON.stringify(data);
  if (hostSaver) {
    const name = `greybox-motion-${stamp}.json`;
    try {
      await hostSaver.save({ filename: name, data: new Blob([text], { type: 'application/json' }) });
      return name;
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === 'declined') throw new SaveRefused('Not saved');
      if (code === 'host_unavailable') throw new SaveRefused('This app can\'t save files: open the page in a browser or on a computer');
      throw new SaveRefused('Saving isn\'t available here: try the demo site');
    }
  }
  let blob: Blob = new Blob([text], { type: 'application/json' });
  let name = `greybox-motion-${stamp}.json`;
  if (typeof CompressionStream !== 'undefined') {
    const zipped = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
    blob = await new Response(zipped).blob();
    name += '.gz';
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return name;
}
