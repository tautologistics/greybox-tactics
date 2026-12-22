// SPDX-License-Identifier: Apache-2.0
// The animated figures in play: they walk where the units go, aim at their
// targets, stay whole, and fall limp when they die, onto, off and against
// what is around them.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { AGENT, HOSTILE, DUTY_FIRE, createWorld, DRIVEN, issue, makeVehicle, step, type World } from '../src/sim/index.ts';
import { addUnit } from '../src/sim/spawning.ts';
import { AIM } from '#theme/content/combat.ts';
import { LiveFigures, MAX_BODIES, MAX_LIVE } from '../src/client/view/liveFigures.ts';
import { unitPose } from '../src/client/view/units.ts';
import { BODY, type Skeleton } from '../src/client/animLab/figure.ts';
import { Ragdoll, type SolidAt } from '../src/client/view/ragdoll.ts';
import { Gunfire } from '../src/client/view/shots.ts';
import { aimedAt } from '../src/client/view/aimPoint.ts';
import { isOpaque } from '../src/sim/map.ts';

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
        live.drive(w, u, unitPose(w, u, i, prev, f / 3), 1 / 60, 0xffffff, 0);
      });
      live.finish(w);
      each?.();
    }
  }
}

type Figs = { figures: Map<number, { ragdoll: { settled: boolean } | null; figure: { lastSkeleton?: Skeleton; solved: { end: THREE.Vector3; target: THREE.Vector3 }[]; muzzle(): { at: THREE.Vector3; along: THREE.Vector3 } | undefined }; group: THREE.Group }> };

/** A world with one agent standing near the east edge of a roof at least 6 m up, open street east of it. */
function onRoof(): { w: World; agent: World['units'][number] } {
  const w = createWorld({ seed: 3, civilians: 0, hostiles: 0, mission: false, incidents: false, traffic: 0 });
  const m = w.map;
  let pick = -1;
  for (let i = 0; i < m.w * m.h && pick < 0; i++) {
    if (!m.roof?.[i] || (i % m.w) + 12 >= m.w) continue;
    if (!isOpaque(m, i + 1) && !isOpaque(m, i + 10) && m.roofs![m.roof[i] - 1].height >= 60) pick = i;
  }
  expect(pick).toBeGreaterThanOrEqual(0);
  const agent = w.units.find((u) => u.kind === AGENT)!;
  for (const other of w.units) if (other.kind === AGENT && other !== agent) other.hp = 0;
  agent.layer = m.roof![pick];
  agent.x = (pick % m.w) * 1000 + 700;
  agent.y = Math.floor(pick / m.w) * 1000 + 500;
  return { w, agent };
}

/** Play 200 ticks; each frame the agent's gun is fully up (not reloading), how far (degrees)
 *  its drawn barrel is off the line from its muzzle to `point()`, sorted, and the steepest that line went down. */
function gunAgainst(w: World, agent: World['units'][number], point: () => THREE.Vector3 | null, live = new LiveFigures(new THREE.Scene())): { errors: number[]; steepest: number } {
  const errors: number[] = [];
  let steepest = 0;
  play(w, live, 200, () => {
    const fig = (live as unknown as { figures: Map<number, { liftNow: number }> }).figures.get(agent.id);
    const at = point();
    if (!at || agent.reloading || !fig || fig.liftNow < 0.99) return;
    const muzzle = (live as unknown as Figs).figures.get(agent.id)?.figure.muzzle();
    if (!muzzle) return;
    const to = at.clone().sub(muzzle.at).normalize();
    steepest = Math.max(steepest, -THREE.MathUtils.radToDeg(Math.asin(to.y)));
    errors.push(THREE.MathUtils.radToDeg(to.angleTo(muzzle.along)));
  });
  errors.sort((a, b) => a - b);
  return { errors, steepest };
}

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

  it("from a roof, points the gun down at the chest of the one it shoots in the street (Chris: \"the weapon is going to be pointed down at the target\")", () => {
    const { w, agent } = onRoof();
    issue(w, { t: 'place', what: 'gang', x: agent.x + 9000, y: agent.y, n: 1 });
    issue(w, { t: 'posture', side: 0, level: 2 });
    const { errors, steepest } = gunAgainst(w, agent, () => (agent.target ? aimedAt(w, agent) : null));
    expect(errors.length).toBeGreaterThan(20);
    // well below level, and the gun along it
    expect(steepest).toBeGreaterThan(30);
    expect(errors[Math.floor(errors.length / 2)]).toBeLessThan(4);
  });

  it('from a roof on Fire here, points the gun down at the spot it fires on (Chris: "the gun is pointed straight out ahead")', () => {
    const { w, agent } = onRoof();
    const spot = { x: agent.x + 9000, y: agent.y };
    issue(w, { t: 'duty', ids: [agent.id], duty: DUTY_FIRE, x: spot.x, y: spot.y, r: 2000 });
    const live = new LiveFigures(new THREE.Scene());
    const { errors, steepest } = gunAgainst(w, agent, () => aimedAt(w, agent), live);
    expect(w.shots.length + errors.length).toBeGreaterThan(0);
    expect(errors.length).toBeGreaterThan(20);
    expect(steepest).toBeGreaterThan(30);
    expect(errors[Math.floor(errors.length / 2)]).toBeLessThan(4);
  });

  it('starts each muzzle flash and tracer at the tip of the drawn gun', () => {
    // Chris (2026-12-16): the flash came "from their pelvis instead of the
    // actual muzzle of each weapon"; it must always line up with the end of
    // the gun as drawn.
    const w = range();
    const scene = new THREE.Scene();
    const live = new LiveFigures(scene);
    const gunfire = new Gunfire({ scene, world: w, fogMode: 'off', cameraQuat: new THREE.Quaternion(), cameraRight: new THREE.Vector3(1, 0, 0), cameraUp: new THREE.Vector3(0, 1, 0) });
    gunfire.muzzleOf = (id) => live.muzzleOf(id);
    const agent = w.units.find((u) => u.kind === AGENT)!;
    issue(w, { t: 'place', what: 'gang', x: agent.x + 14000, y: agent.y });
    issue(w, { t: 'posture', side: 0, level: 2 });
    const inner = gunfire as unknown as { flashData: Float32Array; nextFlash: number; flying: { data: Float32Array; next: number } };
    let checked = 0;
    let lastFlashes = 0;
    play(w, live, 200, () => {
      gunfire.sync();
      if (inner.nextFlash === lastFlashes) return;
      lastFlashes = inner.nextFlash;
      const newest = w.shots[w.shots.length - 1];
      const tip = live.muzzleOf(newest.from);
      // any agent's shot: which one fires first shifts with small timing changes
      const shooter = w.units.find((u) => u.id === newest.from);
      if (!shooter || shooter.kind !== AGENT || !tip) return;
      const i = ((inner.nextFlash - 1) % 48) * 6;
      const flash = new THREE.Vector3(inner.flashData[i], inner.flashData[i + 1], inner.flashData[i + 2]);
      expect(flash.distanceTo(tip.at)).toBeLessThan(0.001);
      // the gun is up at the shoulder, not at the hips
      expect(tip.at.y).toBeGreaterThan(1.15);
      const s = ((inner.flying.next - 1) % 64) * 9;
      const data = inner.flying.data;
      expect(new THREE.Vector3(data[s], data[s + 1], data[s + 2]).distanceTo(tip.at)).toBeLessThan(0.001);
      checked++;
    });
    expect(checked).toBeGreaterThan(0);
  });

  it('draws no more than its limit and drops figures no longer drawn', () => {
    const w = createWorld({ seed: 3, size: 128, hostiles: 8, civilians: 60, mission: false, lookouts: false, hideouts: 0, incidents: false, traffic: 0 });
    const scene = new THREE.Scene();
    const live = new LiveFigures(scene);
    play(w, live, 10);
    expect(scene.children.length).toBeLessThanOrEqual(MAX_LIVE + MAX_BODIES);
    live.choose(w, () => false, 0, 0);
    live.finish(w);
    expect(scene.children.length).toBe(0);
  });

  /** Bones keep their length, and nothing is under the floor (at 0 here). */
  function whole(p: Skeleton): void {
    const bones: [THREE.Vector3, THREE.Vector3, number][] = [
      [p.hipL, p.kneeL, BODY.thigh],
      [p.hipR, p.kneeR, BODY.thigh],
      [p.kneeL, p.ankleL, BODY.shin],
      [p.kneeR, p.ankleR, BODY.shin],
      [p.shoulderL, p.elbowL, BODY.upperArm],
      [p.shoulderR, p.elbowR, BODY.upperArm],
      [p.elbowL, p.wristL, BODY.forearm],
      [p.elbowR, p.wristR, BODY.forearm],
      [p.hipL, p.hipR, BODY.hipHalf * 2],
      [p.shoulderL, p.shoulderR, BODY.shoulderHalf * 2],
    ];
    for (const [a, b, length] of bones) expect(Math.abs(a.distanceTo(b) - length)).toBeLessThan(0.03);
    for (const point of Object.values(p)) expect(point.y).toBeGreaterThan(-0.01);
  }

  it('drops limp when shot dead, pushed away from the shooter, and lies still', () => {
    const w = range();
    const live = new LiveFigures(new THREE.Scene());
    const agent = w.units.find((u) => u.kind === AGENT)!;
    play(w, live, 20);
    const fig = (live as unknown as Figs).figures.get(agent.id)!;
    const before = fig.figure.lastSkeleton!.chest.clone();
    // a rifle shot from 10 m to its west (-x) kills it
    agent.hp = 0;
    w.shots.push({ tick: w.tick, from: 0, to: agent.id, x0: agent.x - 10000, y0: agent.y, x1: agent.x, y1: agent.y, lx: 0, ly: 0, hit: 1, weapon: 2 });
    let lowest = 9;
    play(w, live, 120, () => {
      lowest = Math.min(lowest, fig.figure.lastSkeleton!.head.y);
    });
    expect(fig.ragdoll?.settled).toBe(true);
    const lying = fig.figure.lastSkeleton!;
    whole(lying);
    expect(lying.head.y).toBeLessThan(0.3);
    expect(lying.chest.y).toBeLessThan(0.3);
    expect(lying.pelvis.y).toBeLessThan(0.3);
    // knocked back along the shot (+x), not toward the shooter
    expect(lying.chest.x - before.x).toBeGreaterThan(0.2);
    expect(lowest).toBeGreaterThan(0.05);
  });

  it('lays out a body that died out of view, and keeps how it lies', () => {
    const w = range();
    const scene = new THREE.Scene();
    const live = new LiveFigures(scene);
    const agent = w.units.find((u) => u.kind === AGENT)!;
    agent.hp = 0;
    play(w, live, 2);
    const figs = (live as unknown as Figs).figures;
    const lying = figs.get(agent.id)!.figure.lastSkeleton!;
    expect(figs.get(agent.id)!.ragdoll?.settled).toBe(true);
    whole(lying);
    expect(lying.head.y).toBeLessThan(0.3);
    // out of the drawn set and back: the same body, lying the same way
    live.choose(w, () => false, 0, 0);
    live.finish(w);
    expect(figs.has(agent.id)).toBe(false);
    play(w, live, 1);
    expect(figs.get(agent.id)!.figure.lastSkeleton!.head.distanceTo(lying.head)).toBeLessThan(1e-6);
  });
  /** A standing figure as drawn in play, moved so its pelvis is over (x, z)
   *  with its feet at height y. */
  function standingAt(x: number, y: number, z: number): Skeleton {
    const w = range();
    const live = new LiveFigures(new THREE.Scene());
    const agent = w.units.find((u) => u.kind === AGENT)!;
    play(w, live, 20);
    const stood = (live as unknown as Figs).figures.get(agent.id)!.figure.lastSkeleton!;
    const by = new THREE.Vector3(x - stood.pelvis.x, y, z - stood.pelvis.z);
    return Object.fromEntries(Object.entries(stood).map(([name, at]) => [name, at.clone().add(by)])) as unknown as Skeleton;
  }
  const still = new THREE.Vector3();
  const points = (p: Skeleton): THREE.Vector3[] => Object.values(p);

  it('slumps over a roof edge and falls off it to the street', () => {
    // a 10 m roof for x < 20; shot from the roof toward the edge, 0.25 m in
    const roof: SolidAt = (x) => (x < 20 ? 10 : 0);
    const body = new Ragdoll(standingAt(19.75, 10, 5), still, new THREE.Vector3(1.4, 0, 0), roof);
    body.settle();
    const lying = body.skeleton();
    whole(lying);
    for (const p of points(lying)) expect(p.y).toBeLessThan(0.5);
    // down on the street side, not through the building
    for (const p of points(lying)) expect(p.x).toBeGreaterThan(19.9);
  });

  it('lies on the roof when it falls away from the edge', () => {
    const roof: SolidAt = (x) => (x < 20 ? 10 : 0);
    const body = new Ragdoll(standingAt(17, 10, 5), still, new THREE.Vector3(-1.4, 0, 0), roof);
    body.settle();
    const lying = body.skeleton();
    for (const p of points(lying)) expect(p.y).toBeGreaterThan(10);
    expect(lying.head.y).toBeLessThan(10.3);
  });

  it('ends against a wall it is knocked into, not inside it', () => {
    // a 6 m wall from x = 6 on; standing 0.5 m off it, knocked hard at it
    const wall: SolidAt = (x) => (x >= 6 ? 6 : 0);
    const body = new Ragdoll(standingAt(5.5, 0, 5), still, new THREE.Vector3(3, 0, 0), wall, new THREE.Vector3(2, 0, 0));
    body.settle();
    const lying = body.skeleton();
    whole(lying);
    for (const p of points(lying)) expect(p.x).toBeLessThan(6.01);
    expect(lying.pelvis.y).toBeLessThan(0.6);
  });

  it('drapes over a crate it falls across', () => {
    // a 0.9 m crate tile just behind it
    const crate: SolidAt = (x, z) => (x >= 6 && x < 7 && z >= 4 && z < 6 ? 0.9 : 0);
    const body = new Ragdoll(standingAt(5.6, 0, 5), still, new THREE.Vector3(1.8, 0, 0), crate);
    body.settle();
    const lying = body.skeleton();
    whole(lying);
    const onCrate = points(lying).filter((p) => p.x >= 6 && p.x < 7);
    for (const p of onCrate) expect(p.y).toBeGreaterThan(0.85);
  });

  it('goes down hard when a car hits it: swept off its feet and thrown along', () => {
    const open: SolidAt = () => 0;
    const from = standingAt(5, 0, 5);
    const body = new Ragdoll(from, still, still, open, new THREE.Vector3(4, 0, 1.5));
    let highest = 0;
    for (let t = 0; t < 600 && !body.settled; t++) {
      body.step(1 / 60);
      highest = Math.max(highest, body.skeleton().ankleL.y);
    }
    const lying = body.skeleton();
    whole(lying);
    expect(lying.head.y).toBeLessThan(0.3);
    expect(lying.pelvis.distanceTo(from.pelvis)).toBeGreaterThan(1.2);
    // the feet went up off the road
    expect(highest).toBeGreaterThan(0.15);
  });
  it('throws a body the way a car ran it down, to where the sim put it', () => {
    const w = range();
    const live = new LiveFigures(new THREE.Scene());
    const agent = w.units.find((u) => u.kind === AGENT)!;
    play(w, live, 20);
    const fig = (live as unknown as Figs).figures.get(agent.id)!;
    const before = fig.figure.lastSkeleton!.pelvis.clone();
    // a car driving east (+x) at 7 m/s hits it; the sim throws it 2 m north (-y)
    // (no one drives it, so the sim would stop it: hold its speed)
    const car = makeVehicle(900, agent.x - 1500, agent.y, 1, DRIVEN);
    Object.defineProperty(car, 'speed', { get: () => 350, set: () => {} });
    w.vehicles.push(car);
    agent.hp = 0;
    agent.y -= 2000;
    play(w, live, 1);
    w.vehicles.splice(w.vehicles.indexOf(car), 1);
    play(w, live, 120);
    const lying = fig.figure.lastSkeleton!;
    whole(lying);
    expect(lying.head.y).toBeLessThan(0.3);
    // along the car's way and off to the side it was thrown
    expect(lying.pelvis.x - before.x).toBeGreaterThan(0.5);
    expect(before.z - lying.pelvis.z).toBeGreaterThan(0.8);
  });
  it('crouches behind a crate it fires over, and stands behind a car', () => {
    for (const [height, crouched] of [
      [9, true],
      [15, false],
    ] as const) {
      const w = range();
      const live = new LiveFigures(new THREE.Scene());
      const agent = w.units.find((u) => u.kind === AGENT)!;
      // everyone else out of the way; a crate (or car) just east of the agent
      for (const other of w.units) if (other !== agent) other.hp = 0;
      const tx = Math.floor(agent.x / 1000) + 1;
      const ty = Math.floor(agent.y / 1000);
      const i = ty * w.map.w + tx;
      w.map.blocked[i] = 1;
      w.map.low![i] = 1;
      w.map.height[i] = height;
      issue(w, { t: 'place', what: 'gang', x: agent.x + 12000, y: agent.y });
      issue(w, { t: 'posture', side: 0, level: 2 });
      let lowest = 9;
      // only once it has stood on one spot for half a second: the hips dip
      // for a moment as it pulls up from a run, which isn't the crouch
      let at = '';
      let since = 0;
      play(w, live, 160, () => {
        const here = `${agent.x},${agent.y}`;
        if (here !== at) {
          at = here;
          since = w.tick;
        }
        const pelvis = (live as unknown as Figs).figures.get(agent.id)?.figure.lastSkeleton?.pelvis;
        if (pelvis && agent.target && agent.cover === 1 && !agent.moving && w.tick - since >= 10) lowest = Math.min(lowest, pelvis.y);
      });
      expect(lowest).toBeLessThan(9);
      // standing hips are about 0.95 m up; over a 0.9 m crate they come down about 0.3 m
      if (crouched) expect(lowest).toBeLessThan(0.75);
      else expect(lowest).toBeGreaterThan(0.8);
    }
  });

  it('leans out the whole way while the sim has it out from cover, then back', () => {
    const w = range();
    const live = new LiveFigures(new THREE.Scene());
    const agent = w.units.find((u) => u.kind === AGENT)!;
    play(w, live, 20);
    const fig = (live as unknown as Figs).figures.get(agent.id)!;
    const stood = fig.figure.lastSkeleton!.chest.clone();
    // out 0.7 m east, past a pillar's side
    agent.outUntil = w.tick + 1000;
    agent.outX = 700;
    agent.outY = 0;
    let most = 0;
    play(w, live, 20, () => {
      most = Math.max(most, fig.figure.lastSkeleton!.chest.x - stood.x);
    });
    // the chest clears a 1 m pillar's side (0.5 m off where it stands)
    expect(most).toBeGreaterThan(0.55);
    agent.outUntil = 0;
    play(w, live, 60);
    expect(Math.abs(stood.x - fig.figure.lastSkeleton!.chest.x)).toBeLessThan(0.1);
  });

  it('starts from a stop into a run without the hips sinking into a deep knee bend', () => {
    // a walk's stride stretched to a jog put the feet so far apart the hips
    // sank to 0.58 m at 2.4 m/s (Chris, 2026-12-16); the walk's own hip height
    // is about 0.95 m and the run's, crouched, about 0.82 m
    const w = range();
    const live = new LiveFigures(new THREE.Scene());
    const agents = w.units.filter((u) => u.kind === AGENT);
    const a = agents[0];
    issue(w, { t: 'move', ids: agents.map((u) => u.id), x: a.x + 20000, y: a.y, formation: 'line', spacing: 1500, together: false, run: true });
    let lowest = Infinity;
    let lowestRunning = Infinity;
    let fastest = 0;
    play(w, live, 30, () => {
      const fig = (live as unknown as { figures: Map<number, { speed: number; figure: { lastSkeleton?: Skeleton } }> }).figures.get(a.id);
      const pelvis = fig?.figure.lastSkeleton?.pelvis;
      if (!fig || !pelvis) return;
      fastest = Math.max(fastest, fig.speed);
      if (fig.speed > 1.5 && fig.speed < 3) lowest = Math.min(lowest, pelvis.y);
      if (fig.speed > 4) lowestRunning = Math.min(lowestRunning, pelvis.y);
    });
    expect(fastest).toBeGreaterThan(4);
    expect(lowest).toBeGreaterThan(0.84);
    // at full speed the hips ride high, not cramped low (Chris, 2026-12-16:
    // the run's 0.15 m knee bend looked "very tight or constrained")
    expect(lowestRunning).toBeGreaterThan(0.82);
  });

  it('turns round to face the way it goes when it doubles back', () => {
    const w = range();
    const live = new LiveFigures(new THREE.Scene());
    const a = w.units.find((u) => u.kind === AGENT)!;
    issue(w, { t: 'move', ids: [a.id], x: a.x + 6000, y: a.y, formation: 'line', spacing: 1500, together: false, run: true });
    play(w, live, 40);
    issue(w, { t: 'move', ids: [a.id], x: a.x - 6000, y: a.y, formation: 'line', spacing: 1500, together: false, run: true });
    play(w, live, 30);
    const fig = (live as unknown as { figures: Map<number, { heading: THREE.Vector3 }> }).figures.get(a.id)!;
    // the sim's x is the view's x: heading back the way it came
    expect(fig.heading.x).toBeLessThan(-0.9);
  });

  it('pivots on a planted foot when sent back mid-run, and steps round from a walk', () => {
    // about-turns in play (2026-12-16): the sim stands the unit to turn and
    // the figure plays the lab's Shuttle pivot (from a run) or stop turn
    for (const run of [true, false]) {
      const w = range();
      const live = new LiveFigures(new THREE.Scene());
      const a = w.units.find((u) => u.kind === AGENT)!;
      issue(w, { t: 'pace', ids: [a.id], walk: !run });
      issue(w, { t: 'move', ids: [a.id], x: a.x + 20000, y: a.y, formation: 'line', spacing: 1500, together: false, run });
      play(w, live, 40);
      issue(w, { t: 'move', ids: [a.id], x: a.x - 10000, y: a.y, formation: 'line', spacing: 1500, together: false, run });
      const kinds = new Set<string>();
      let simTurned = false;
      play(w, live, 60, () => {
        const fig = (live as unknown as { figures: Map<number, { turnKind: string | null; figure: { solved: { end: THREE.Vector3 }[] } }> }).figures.get(a.id)!;
        if (fig.turnKind) kinds.add(fig.turnKind);
        if (a.turn > 0) simTurned = true;
        for (const leg of fig.figure.solved) expect(Number.isFinite(leg.end.x + leg.end.y + leg.end.z)).toBe(true);
      });
      expect(simTurned).toBe(true);
      expect([...kinds]).toEqual([run ? 'pivot' : 'stop']);
      const fig = (live as unknown as { figures: Map<number, { heading: THREE.Vector3; turnKind: string | null }> }).figures.get(a.id)!;
      expect(fig.turnKind).toBeNull();
      expect(fig.heading.x).toBeLessThan(-0.9);
    }
  });

  // Chris (2026-12-20): "if someone is running away and there's a threat behind them, their
  // whole body will twist 180 degrees backwards ... There has to be constraints on the torso
  // rotation, and or ... being able to walk backwards or kind of trot backwards"
  it('backing away firing at someone behind, it backpedals, the chest never twisted more than AIM.twistFree off the hips', () => {
    const w = range();
    const agents = w.units.filter((u) => u.kind === AGENT);
    const a = agents[0];
    for (const o of agents.slice(1)) o.hp = 0;
    a.stance = 2;
    // it has seen the foe (looking west at it) before it is sent off east
    Object.assign(a, { fx: -1024, fy: 0, lookX: -1024, lookY: 0 });
    const foe = addUnit(w, HOSTILE, a.x - 8000, a.y);
    foe.alert = 1;
    foe.weapon = -1;
    foe.hp = foe.maxHp = 100000;
    const live = new LiveFigures(new THREE.Scene());
    play(w, live, 40);
    issue(w, { t: 'move', ids: [a.id], x: a.x + 15000, y: a.y, formation: 'line', spacing: 1500, together: false });
    let most = 0;
    let backwards = 0;
    let slowest = Infinity;
    const fig = (live as unknown as Figs).figures.get(a.id)!;
    play(w, live, 120, () => {
      const s = fig.figure.lastSkeleton;
      if (!s || !a.moving) return;
      const hips = Math.atan2(s.hipR.z - s.hipL.z, s.hipR.x - s.hipL.x);
      const chest = Math.atan2(s.shoulderR.z - s.shoulderL.z, s.shoulderR.x - s.shoulderL.x);
      most = Math.max(most, Math.abs(Math.atan2(Math.sin(chest - hips), Math.cos(chest - hips))));
      // facing back the way it came (-x, the hips' right along -z): backpedalling
      if (s.hipR.z - s.hipL.z < -0.1) backwards++;
    });
    for (let t = 0; t < 20; t++) {
      step(w);
      if (a.target === foe.id && a.moving) slowest = Math.min(slowest, a.nowSpeed);
    }
    expect((most * 180) / Math.PI).toBeLessThan(AIM.twistFree + 2);
    expect(backwards).toBeGreaterThan(60);
    // the sim slows it to a backpedal, not a full run with the gun round behind
    expect(slowest).toBeLessThanOrEqual(AIM.backpedal);
  });
});
