// The animation-test branch's animated figures in play: they walk where the
// units go, aim at their targets and stay whole.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { AGENT, createWorld, issue, step, type World } from '../src/sim/index.ts';
import { LiveFigures, MAX_LIVE } from '../src/client/view/liveFigures.ts';
import { unitPose } from '../src/client/view/units.ts';

function range(seed = 7): World {
  return createWorld({ seed, size: 80, hostiles: 0, civilians: 0, mission: false, lookouts: false, hideouts: 0, incidents: false, traffic: 0 });
}

/** Run the sim and the figures together at 60 frames a second (3 frames a tick). */
function play(w: World, live: LiveFigures, ticks: number, each?: () => void): void {
  for (let t = 0; t < ticks; t++) {
    const prev = new Float64Array(w.units.length * 2);
    w.units.forEach((u, i) => {
      prev[i * 2] = u.x;
      prev[i * 2 + 1] = u.y;
    });
    step(w);
    for (let f = 1; f <= 3; f++) {
      live.choose(w, () => true, 40, 40);
      w.units.forEach((u, i) => {
        if (u.hp > 0) live.drive(w, u, unitPose(w, u, i, prev, f / 3), 1 / 60, 0xffffff, 0);
      });
      live.finish(w);
      each?.();
    }
  }
}

type Figs = { figures: Map<number, { figure: { solved: { end: THREE.Vector3; target: THREE.Vector3 }[]; muzzle(): { at: THREE.Vector3; along: THREE.Vector3 } | undefined }; group: THREE.Group }> };

describe('animated figures in play', () => {
  it('walks the agents where they are sent, feet reaching the ground', () => {
    const w = range();
    const scene = new THREE.Scene();
    const live = new LiveFigures(scene);
    const agents = w.units.filter((u) => u.kind === AGENT);
    issue(w, { t: 'move', ids: agents.map((a) => a.id), x: agents[0].x + 12000, y: agents[0].y, formation: 'line', spacing: 1500, together: false });
    let worstMiss = 0;
    play(w, live, 120, () => {
      for (const fig of (live as unknown as Figs).figures.values()) {
        for (const leg of fig.figure.solved.slice(0, 2)) worstMiss = Math.max(worstMiss, leg.end.distanceTo(leg.target));
        for (const leg of fig.figure.solved) expect(Number.isFinite(leg.end.x + leg.end.y + leg.end.z)).toBe(true);
      }
    });
    expect((live as unknown as Figs).figures.size).toBe(agents.length);
    expect(scene.children.length).toBe(agents.length);
    // the feet go where they're sent (a little short at most while starting off)
    expect(worstMiss).toBeLessThan(0.08);
  });

  it('points an agent\'s gun at the gang member it is shooting', () => {
    const w = range();
    const live = new LiveFigures(new THREE.Scene());
    const agent = w.units.find((u) => u.kind === AGENT)!;
    issue(w, { t: 'place', what: 'gang', x: agent.x + 14000, y: agent.y });
    issue(w, { t: 'posture', side: 0, level: 2 });
    let best = 180;
    play(w, live, 200, () => {
      if (!agent.target || agent.reloading) return;
      const target = w.units.find((u) => u.id === agent.target)!;
      const muzzle = (live as unknown as Figs).figures.get(agent.id)?.figure.muzzle();
      if (!muzzle) return;
      const to = new THREE.Vector3(target.x / 1000, 1.3, target.y / 1000).sub(muzzle.at).normalize();
      best = Math.min(best, THREE.MathUtils.radToDeg(to.angleTo(muzzle.along)));
    });
    expect(w.shots.length + best).toBeGreaterThan(0);
    expect(best).toBeLessThan(6);
  });

  it('draws no more than its limit and drops figures no longer drawn', () => {
    const w = createWorld({ seed: 3, size: 128, hostiles: 8, civilians: 60, mission: false, lookouts: false, hideouts: 0, incidents: false, traffic: 0 });
    const scene = new THREE.Scene();
    const live = new LiveFigures(scene);
    play(w, live, 10);
    expect(scene.children.length).toBeLessThanOrEqual(MAX_LIVE);
    live.choose(w, () => false, 0, 0);
    live.finish(w);
    expect(scene.children.length).toBe(0);
  });
});
