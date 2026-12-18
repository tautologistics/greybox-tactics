// SPDX-License-Identifier: Apache-2.0
// The animation lab's building blocks: the two-bone IK solver keeps bone
// lengths, reaches what it can and respects the bend limit; the springs
// settle on their target; and every station runs for a while without its
// figure flying apart.

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { solveTwoBone } from '../src/client/animLab/ik.ts';
import { SpringPoint } from '../src/client/animLab/springs.ts';
import { BODY, GUN_BUTT, type PoseTargets } from '../src/client/animLab/figure.ts';
import { makeStations } from '../src/client/animLab/allStations.ts';
import { actionBack, bankShare, easeBank, freshTune, type LabTune, ShootStation, type Station } from '../src/client/animLab/stations.ts';
import { CornerPath, type CornerStation, ShuttleStation } from '../src/client/animLab/turns.ts';
import { standingSkeleton } from '../src/client/animLab/shape.ts';
import { landing, ShotFx, strayed } from '../src/client/animLab/shotFx.ts';
import { burstOf, LAB_GUNS, labGun, shotGap } from '../src/client/animLab/labWeapons.ts';

const v = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

describe('two-bone IK', () => {
  it('reaches a target in range and keeps both bone lengths', () => {
    const root = v(0, 1, 0);
    const target = v(0.3, 0.3, 0.2);
    const [mid, end] = solveTwoBone(root, target, v(0, 0.6, 1), 0.45, 0.45, 150);
    expect(end.distanceTo(target)).toBeLessThan(1e-4);
    expect(mid.distanceTo(root)).toBeCloseTo(0.45, 4);
    expect(mid.distanceTo(end)).toBeCloseTo(0.45, 4);
  });

  it('bends toward the pole', () => {
    const [mid] = solveTwoBone(v(0, 1, 0), v(0, 0.3, 0), v(0, 0.6, 1), 0.45, 0.45, 150);
    expect(mid.z).toBeGreaterThan(0);
    const [back] = solveTwoBone(v(0, 1, 0), v(0, 0.3, 0), v(0, 0.6, -1), 0.45, 0.45, 150);
    expect(back.z).toBeLessThan(0);
  });

  it('stops short of a target out of reach', () => {
    const [, end] = solveTwoBone(v(0, 1, 0), v(0, -2, 0), v(0, 0, 1), 0.45, 0.45, 150);
    expect(end.distanceTo(v(0, 1, 0))).toBeLessThan(0.9);
    expect(end.distanceTo(v(0, 1, 0))).toBeGreaterThan(0.89);
  });

  it('never folds past the bend limit', () => {
    const root = v(0, 1, 0);
    const [mid, end] = solveTwoBone(root, v(0, 0.98, 0), v(0, 1, 1), 0.45, 0.45, 90);
    const upper = root.clone().sub(mid);
    const lower = end.clone().sub(mid);
    // interior angle at the joint is at least 180 - 90 degrees
    expect((upper.angleTo(lower) * 180) / Math.PI).toBeGreaterThan(89.9);
  });
});

describe('spring', () => {
  it('settles on a still target', () => {
    const s = new SpringPoint();
    s.reset(v(0, 0, 0));
    for (let i = 0; i < 200; i++) s.update(v(1, 2, 3), 1 / 60, { f: 3, z: 0.7, r: 0.5 });
    expect(s.value.distanceTo(v(1, 2, 3))).toBeLessThan(1e-3);
  });

  it('overshoots with low damping and not with critical damping', () => {
    const peak = (z: number): number => {
      const s = new SpringPoint();
      s.reset(v(0, 0, 0));
      let max = 0;
      for (let i = 0; i < 300; i++) max = Math.max(max, s.update(v(1, 0, 0), 1 / 60, { f: 2, z, r: 0 }).x);
      return max;
    };
    expect(peak(0.2)).toBeGreaterThan(1.2);
    expect(peak(1)).toBeLessThan(1.001);
  });
});

describe('lab stations', () => {
  it('run for 30 seconds with every part of every figure at a finite place', () => {
    const tune = freshTune();
    const stations = makeStations();
    for (let i = 0; i < 30 * 30; i++) for (const s of stations) s.update(1 / 30, tune);
    for (const s of stations) {
      s.group.updateMatrixWorld(true);
      s.figure.group.traverse((obj) => {
        const p = obj.getWorldPosition(new THREE.Vector3());
        expect(Number.isFinite(p.x + p.y + p.z)).toBe(true);
        // nothing ends up far from its station
        expect(p.distanceTo(s.origin)).toBeLessThan(8);
      });
    }
  });

  it('stay finite at the ends of every animation slider', () => {
    for (const end of [0, 1]) {
      const tune = freshTune();
      for (const k of ['walk', 'run', 'stairs'] as const) {
        Object.assign(tune[k], end ? { speed: 8, stride: 2, duty: 0.8, lift: 0.4, kick: 2, reach: 0.5, crouch: 0.3, bob: 0.15 } : { speed: 0.2, stride: 0.2, duty: 0.2, lift: 0, kick: 0, reach: 0, crouch: 0, bob: 0 });
      }
      const stations = makeStations();
      for (let i = 0; i < 10 * 30; i++) for (const s of stations) s.update(1 / 30, tune);
      for (const s of stations) s.figure.group.traverse((obj) => expect(Number.isFinite(obj.position.x + obj.position.y + obj.position.z)).toBe(true));
    }
  });

  const find = (stations: Station[], label: string): Station => stations.find((s) => s.label === label) as Station;
  const knee = (hip: THREE.Vector3, k: THREE.Vector3, foot: THREE.Vector3): number => (hip.clone().sub(k).angleTo(foot.clone().sub(k)) * 180) / Math.PI;

  it('carries the running foot high behind and bends the knee hard', () => {
    const tune = freshTune();
    const run = find(makeStations(), 'Run');
    const marks = (): THREE.Vector3[] => (run.figure as unknown as { joints: THREE.Mesh[] }).joints.map((m) => m.position);
    let lift = 0;
    let bend = 180;
    for (let i = 0; i < 6 * 60; i++) {
      run.update(1 / 60, tune);
      const p = marks();
      lift = Math.max(lift, p[4].y, p[5].y);
      bend = Math.min(bend, knee(p[0], p[2], p[4]), knee(p[1], p[3], p[5]));
    }
    expect(lift).toBeGreaterThan(0.35);
    expect(bend).toBeLessThan(90);
  });

  it('puts the rifle stock against the front of the right shoulder while aiming', () => {
    const tune = freshTune();
    const shoot = find(makeStations(), 'Shoot and reload');
    for (let i = 0; i < 30; i++) shoot.update(1 / 60, tune);
    const fig = shoot.figure as unknown as { joints: THREE.Mesh[]; gun: THREE.Group };
    const butt = new THREE.Vector3(0, GUN_BUTT.up, -GUN_BUTT.back).applyQuaternion(fig.gun.quaternion).add(fig.gun.position);
    const shoulderR = fig.joints[7].position;
    expect(butt.distanceTo(shoulderR)).toBeLessThan(0.08);
    // in front of the shoulder, along the aim (the station faces -z)
    expect(butt.z).toBeLessThan(shoulderR.z);
  });

  it('keeps the stock at the shoulder through the shots, pushes back along the barrel and lifts the muzzle', () => {
    const tune = freshTune();
    tune.shoot.guns.rifle.kickBack = 3.6;
    tune.shoot.guns.rifle.muzzleRise = 24;
    const shoot = find(makeStations(), 'Shoot and reload');
    const fig = shoot.figure as unknown as { joints: THREE.Mesh[]; gun: THREE.Group };
    let startZ = 0;
    let startX = 0;
    let back = 0;
    let sideways = 0;
    let rise = 0;
    for (let i = 1; i <= 96; i++) {
      shoot.update(1 / 60, tune);
      const butt = new THREE.Vector3(0, GUN_BUTT.up, -GUN_BUTT.back).applyQuaternion(fig.gun.quaternion).add(fig.gun.position);
      const shoulderR = fig.joints[7].position;
      if (i === 35) {
        startZ = shoulderR.z;
        startX = shoulderR.x;
      }
      if (i > 35) {
        // shots at 0.6 s onward: the stock never leaves the shoulder
        expect(butt.distanceTo(shoulderR)).toBeLessThan(0.08);
        back = Math.max(back, shoulderR.z - startZ);
        sideways = Math.max(sideways, Math.abs(shoulderR.x - startX));
        const along = new THREE.Vector3(0, 0, 1).applyQuaternion(fig.gun.quaternion);
        rise = Math.max(rise, along.y);
      }
    }
    expect(back).toBeGreaterThan(0.05);
    expect(sideways).toBeLessThan(0.01);
    expect(rise).toBeGreaterThan(0.2);
  });

  it('keeps a swinging foot within the leg\'s reach, knee bent, walking and running', () => {
    for (const name of ['Walk', 'Run']) {
      const tune = freshTune();
      const station = find(makeStations(), name);
      const walker = (station as unknown as { walker: { feet: { swinging: boolean }[] } }).walker;
      let worstMiss = 0;
      let bentMidSwing = 180;
      for (let i = 0; i < 240; i++) {
        station.update(1 / 60, tune);
        const legs = station.figure.solved.slice(0, 2);
        // the first 1.5 s the springs are still catching up from a standstill
        // (body anticipation 1.5 overshoots the first step)
        if (i < 90) continue;
        legs.forEach((leg, side) => {
          if (!walker.feet[side].swinging) return;
          worstMiss = Math.max(worstMiss, leg.end.distanceTo(leg.target));
          bentMidSwing = Math.min(bentMidSwing, leg.interior);
        });
      }
      // the foot goes where it is sent, and the knee folds as it comes through
      expect(worstMiss).toBeLessThan(0.03);
      expect(bentMidSwing).toBeLessThan(name === 'Run' ? 80 : 125);
    }
  });

  it('on the stairs leans forward both ways and keeps both feet on their treads', () => {
    const tune = freshTune();
    const station = find(makeStations(), 'Stairs');
    const track = (station as unknown as { track: { at(d: number): { pos: THREE.Vector3; heading: THREE.Vector3 } }; distance: number });
    let leastLeanUp = 90;
    let leastLeanDown = 90;
    let worstMiss = 0;
    for (let i = 0; i < 60 * 30; i++) {
      station.update(1 / 60, tune);
      if (i < 120) continue;
      const { pos, heading } = track.track.at(track.distance);
      // only on the two flights (the straight across the stairs runs along +x)
      const onUp = pos.x > -2.3 && pos.x < -1.3 && heading.x > 0.9;
      const onDown = pos.x > 1.3 && pos.x < 2.3 && heading.x > 0.9;
      if (!onUp && !onDown) continue;
      const joints = (station.figure as unknown as { joints: THREE.Mesh[] }).joints;
      const pelvis = joints[0].position.clone().add(joints[1].position).multiplyScalar(0.5);
      const chest = joints[6].position.clone().add(joints[7].position).multiplyScalar(0.5);
      const lean = THREE.MathUtils.radToDeg(Math.atan2(chest.clone().sub(pelvis).dot(heading), chest.y - pelvis.y));
      if (onUp) leastLeanUp = Math.min(leastLeanUp, lean);
      else leastLeanDown = Math.min(leastLeanDown, lean);
      for (const leg of station.figure.solved.slice(0, 2)) worstMiss = Math.max(worstMiss, leg.end.distanceTo(leg.target));
    }
    // the torso tips forward from the hips going up and going down, never back
    expect(leastLeanUp).toBeGreaterThan(8);
    expect(leastLeanDown).toBeGreaterThan(5);
    // the hips lower before a foot steps down, so it reaches the lower tread
    expect(worstMiss).toBeLessThan(0.01);
  });

  it('on the tall flight, steps twice as high, climbs both ways with the feet on the treads', () => {
    const tune = freshTune();
    const station = find(makeStations(), 'Stairs');
    const track = (station as unknown as { track: { at(d: number): { pos: THREE.Vector3; heading: THREE.Vector3 } }; distance: number });
    let worstMiss = 0;
    let highest = 0;
    let leastLean = 90;
    let samples = 0;
    for (let i = 0; i < 60 * 40; i++) {
      station.update(1 / 60, tune);
      if (i < 120) continue;
      const { pos, heading } = track.track.at(track.distance);
      // the way back runs along -x, over the tall flight
      if (heading.x > -0.9 || Math.abs(pos.x) > 2.3 || Math.abs(pos.x) < 1.3) continue;
      samples++;
      const joints = (station.figure as unknown as { joints: THREE.Mesh[] }).joints;
      const pelvis = joints[0].position.clone().add(joints[1].position).multiplyScalar(0.5);
      const chest = joints[6].position.clone().add(joints[7].position).multiplyScalar(0.5);
      leastLean = Math.min(leastLean, THREE.MathUtils.radToDeg(Math.atan2(chest.clone().sub(pelvis).dot(heading), chest.y - pelvis.y)));
      highest = Math.max(highest, pelvis.y);
      for (const leg of station.figure.solved.slice(0, 2)) worstMiss = Math.max(worstMiss, leg.end.distanceTo(leg.target));
    }
    expect(samples).toBeGreaterThan(60);
    // the hips climb with the tall treads (top tread 4 x 0.34 m up)
    expect(highest).toBeGreaterThan(1.2 + 0.9);
    expect(leastLean).toBeGreaterThan(5);
    // just after each foot lands on a tall tread the hips' spring carries them
    // a little past where the leg reaches, leaving the foot up to 2 cm short
    // for a few frames (1 cm on the low flight)
    expect(worstMiss).toBeLessThan(0.025);
  });

  it('on the stairs carries the hips from the floors the feet stand on, lap after lap', () => {
    const tune = freshTune();
    const station = find(makeStations(), 'Stairs');
    const st = station as unknown as { distance: number; track: { at(d: number): { pos: THREE.Vector3; heading: THREE.Vector3 } }; walker: { bodyFloor: number } };
    let worst = 0;
    // three minutes: the feet drift against the flights over the laps, and the
    // hips used to stay with the floor under them and squat
    for (let i = 0; i < 60 * 180; i++) {
      station.update(1 / 60, tune);
      const { pos, heading } = st.track.at(st.distance);
      if (Math.abs(heading.x) < 0.9 || Math.abs(pos.x) > 2.6) continue;
      // only going up: going down the hips lower on purpose for the next tread
      if ((heading.x > 0) !== (pos.x < 0)) continue;
      const joints = (station.figure as unknown as { joints: THREE.Mesh[] }).joints;
      const pelvisY = (joints[0].position.y + joints[1].position.y) / 2;
      worst = Math.max(worst, st.walker.bodyFloor + BODY.stand - tune.stairs.crouch - pelvisY);
    }
    // was 0.55 m on the tall flight after a few laps
    expect(worst).toBeLessThan(0.2);
  });

  it('climbs the carved stairs and the fire escapes, round the turns, and comes down the far side', () => {
    for (const [name, top] of [
      ['Carved stairs', 2.4],
      ['Fire escape', 6],
    ] as const) {
      const tune = freshTune();
      const station = find(makeStations(), name);
      const st = station as unknown as { distance: number; track: { length: number }; walker: { feet: { swinging: boolean; at: THREE.Vector3; planted: THREE.Vector3 }[] }; ground: { height(x: number, z: number): number } };
      let highest = 0;
      let worstMiss = 0;
      let short = 0;
      let frames = 0;
      let worstFloor = 0;
      for (let i = 0; i < 60 * 120; i++) {
        station.update(1 / 60, tune);
        if (i < 120) continue;
        const joints = (station.figure as unknown as { joints: THREE.Mesh[] }).joints;
        highest = Math.max(highest, (joints[0].position.y + joints[1].position.y) / 2);
        const miss = Math.max(...station.figure.solved.slice(0, 2).map((leg) => leg.end.distanceTo(leg.target)));
        worstMiss = Math.max(worstMiss, miss);
        frames++;
        if (miss > 0.05) short++;
        // a planted foot stands on the floor under it (its toes may reach over a tread's nose)
        for (const foot of st.walker.feet) if (!foot.swinging) worstFloor = Math.max(worstFloor, Math.abs(foot.planted.y - st.ground.height(foot.planted.x, foot.planted.z)));
      }
      // right round, more than once, up to the top
      expect(st.distance).toBeGreaterThan(st.track.length);
      expect(highest).toBeGreaterThan(top + 0.8);
      // never a foot sent off a landing's edge or up onto the wall beside it (was
      // 1.3 m short on the carved stairs' landing and 5 m off the fire escape's
      // roof before feet were kept within reach); a few frames short as a foot
      // lands on a tall tread or comes round a landing
      expect(worstFloor).toBeLessThan(0.01);
      expect(worstMiss).toBeLessThan(0.3);
      expect(short / frames).toBeLessThan(0.03);
    }
  });

  it('draws the workings when asked and nothing when not', () => {
    const tune = freshTune();
    tune.showWorkings = false;
    const run = find(makeStations(), 'Run');
    for (let i = 0; i < 60; i++) run.update(1 / 60, tune);
    expect(run.workings.group.visible).toBe(false);
    tune.showWorkings = true;
    for (let i = 0; i < 60; i++) run.update(1 / 60, tune);
    expect(run.workings.group.visible).toBe(true);
    let drawn = 0;
    run.workings.group.traverse((o) => {
      if (o instanceof THREE.Line && o.geometry.drawRange.count > 0) drawn++;
    });
    // four paths and the springs, steering and plumb lines
    expect(drawn).toBeGreaterThanOrEqual(5);
  });
});

describe('lab gunfire', () => {
  it('strays a shot no farther than the spread', () => {
    const along = v(0, 0.1, -1).normalize();
    for (let i = 0; i < 500; i++) expect(strayed(along, THREE.MathUtils.degToRad(2)).angleTo(along)).toBeLessThanOrEqual(THREE.MathUtils.degToRad(2) + 1e-9);
  });

  it('lands on the post face, else on the ground', () => {
    const face = { centre: v(0, 0.9, -4.95), halfWidth: 0.2, halfHeight: 0.9 };
    const hit = landing(v(0, 1.4, 0), v(0, 0, -1), face);
    expect(hit.hitFace).toBe(true);
    expect(hit.end.z).toBeCloseTo(-4.95, 6);
    const wide = landing(v(0, 1.4, 0), v(0.2, -0.1, -1).normalize(), face);
    expect(wide.hitFace).toBe(false);
    expect(wide.end.y).toBeCloseTo(0, 6);
  });

  it('marks each of the rifle\'s three shots on the post and clears them by 10 seconds', () => {
    const tune = freshTune();
    const shoot = makeStations().find((s) => s instanceof ShootStation) as ShootStation;
    const run = (seconds: number): void => {
      for (let i = 0; i < Math.round(seconds * 60); i++) shoot.update(1 / 60, tune);
    };
    // the long rifle fires 29 a minute (about the game's 2.1 s): 0.6, 2.67 and 4.74 s
    run(5);
    expect(shoot.shotFx.markCount).toBe(3);
    // the bolt is worked after the last shot too (0.78 s), then the reload:
    // the cycle is 10.22 s, the next shots at 10.82, 12.89 and 14.96 s
    run(5.2);
    expect(shoot.shotFx.markCount).toBe(3);
    run(5); // 15.2 s: the first three are over 10 s old, the second three are not
    expect(shoot.shotFx.markCount).toBe(3);
  });

  it('fires at the set rate and burst, working the action and throwing out a case per shot', () => {
    const tune = freshTune();
    tune.shoot.gun = 'mpistol';
    const settings = tune.shoot.guns.mpistol;
    // no spread or rise, so every shot lands on the post
    settings.spread = 0;
    settings.muzzleRise = 0;
    settings.climb = 0;
    settings.rate = 1200;
    settings.burst = 12;
    const shoot = makeStations().find((s) => s instanceof ShootStation) as ShootStation;
    // 12 shots 0.05 s apart from 0.6 s: all fired by 1.2 s
    for (let i = 0; i < Math.round(1.2 * 60); i++) shoot.update(1 / 60, tune);
    expect(shoot.shotFx.markCount).toBe(12);
    // the last case leaves about 18 ms after the last shot
    for (let i = 0; i < 6; i++) shoot.update(1 / 60, tune);
    expect(shoot.casings.count).toBe(12);
    // slower: 300 a minute, 0.2 s apart, so by 1.2 s only 4 have gone
    const slow = makeStations().find((s) => s instanceof ShootStation) as ShootStation;
    settings.rate = 300;
    for (let i = 0; i < Math.round(1.25 * 60); i++) slow.update(1 / 60, tune);
    expect(slow.shotFx.markCount).toBe(4);
  });

  it('cycles a self-loading action quickly and a bolt or pump by hand between shots', () => {
    // the slide is right back 35 ms after a fast gun's shot and home by 0.1 s
    expect(actionBack('shot', 0.035, 0.05)).toBeLessThan(1);
    expect(actionBack('shot', 0.014, 0.05)).toBeCloseTo(1, 5);
    expect(actionBack('shot', 0.05, 0.3)).toBeGreaterThan(0);
    expect(actionBack('shot', 0.11, 0.3)).toBe(0);
    // a bolt waits for the recoil, is back at 0.5 s, home by 0.78 s
    expect(actionBack('hand', 0.2, 2)).toBe(0);
    expect(actionBack('hand', 0.55, 2)).toBe(1);
    expect(actionBack('hand', 0.8, 2)).toBe(0);
    // squeezed into a short gap
    expect(actionBack('hand', 0.3, 0.5)).toBe(1);
  });

  it('draws, fires and holds every gun, each shot on the post with no spread', () => {
    for (const gun of LAB_GUNS) {
      const tune = freshTune();
      tune.shoot.gun = gun.id;
      // no spread or rise: at a fast gun's rate the muzzle hasn't come back
      // down before the next shot, so its own rise would send it over the post
      tune.shoot.guns[gun.id].spread = 0;
      tune.shoot.guns[gun.id].muzzleRise = 0;
      tune.shoot.guns[gun.id].climb = 0;
      const shoot = makeStations().find((s) => s instanceof ShootStation) as ShootStation;
      const settings = tune.shoot.guns[gun.id];
      const burst = burstOf(gun, settings);
      const shots = 0.6 + (burst - 1) * shotGap(settings);
      for (let i = 0; i < Math.round((shots + 0.1) * 60); i++) shoot.update(1 / 60, tune);
      expect(shoot.held.id).toBe(gun.id);
      expect(shoot.shotFx.markCount, gun.id).toBe(burst * gun.pellets);
      // through the reload and into the next cycle, every joint stays put together
      for (let i = 0; i < 6 * 60; i++) {
        shoot.update(1 / 60, tune);
        const fig = shoot.figure as unknown as { joints: THREE.Mesh[] };
        for (const j of fig.joints) expect(Number.isFinite(j.position.x + j.position.y + j.position.z), gun.id).toBe(true);
      }
    }
  });

  it('leaves a hole per pellet for the shotgun', () => {
    const shotgun = labGun('shotgun');
    expect(shotgun.pellets).toBe(8);
    const fx = new ShotFx();
    const face = { centre: v(0, 0.9, -4.95), halfWidth: 0.2, halfHeight: 0.9 };
    const results = fx.fire(v(0, 1.3, 0), v(0, 0, -1), 0, face, shotgun.pellets, shotgun.flash);
    expect(results.length).toBe(8);
    expect(fx.markCount).toBe(8);
  });

  it('starts a changed gun afresh, with the old holes cleared', () => {
    const tune = freshTune();
    const shoot = makeStations().find((s) => s instanceof ShootStation) as ShootStation;
    for (let i = 0; i < 90; i++) shoot.update(1 / 60, tune);
    expect(shoot.shotFx.markCount).toBeGreaterThan(0);
    tune.shoot.gun = 'pistol';
    shoot.update(1 / 60, tune);
    expect(shoot.held.id).toBe('pistol');
    expect(shoot.shotFx.markCount).toBe(0);
  });
});


describe('turning stations', () => {
  const find = (stations: Station[], label: string): Station => stations.find((s) => s.label === label) as Station;
  it('rounds the triangle corners as the game rounds route corners, the path unbroken', () => {
    const path = new CornerPath({ reach: 0.84, shrink: 1 });
    expect(path.corners.length).toBe(3);
    for (const c of path.corners) {
      // past a right angle the reach shrinks by (1 + cos turn), as in src/sim/movement.ts
      const cos = Math.cos(c.turn);
      expect(c.reach).toBeCloseTo(0.84 * (cos < 0 ? 1 + cos : 1), 6);
      expect(c.radius).toBeCloseTo(c.reach / Math.tan(c.turn / 2), 6);
    }
    // three different corners
    const turns = path.corners.map((c) => Math.round((c.turn * 180) / Math.PI)).sort((a, b) => a - b);
    expect(turns).toEqual([80, 130, 150]);
    // no jumps along the way, and the heading follows the way it moves
    const step = 0.01;
    for (let s = 0; s < path.length; s += step) {
      const a = path.at(s);
      const b = path.at(s + step);
      expect(a.pos.distanceTo(b.pos)).toBeLessThan(step * 1.01);
      const along = b.pos.clone().sub(a.pos).normalize();
      expect(along.dot(a.heading)).toBeGreaterThan(0.97);
    }
  });

  it('the shuttle runner stops at each end and comes back', () => {
    const tune = freshTune();
    const shuttle = find(makeStations(), 'Shuttle run') as ShuttleStation;
    const dirs: number[] = [];
    let furthest = 0;
    for (let i = 0; i < 20 * 60; i++) {
      shuttle.update(1 / 60, tune);
      if (dirs[dirs.length - 1] !== shuttle.dir) dirs.push(shuttle.dir);
      furthest = Math.max(furthest, Math.abs(shuttle.x));
    }
    // several turns back and forth in 20 s
    expect(dirs.length).toBeGreaterThan(4);
    expect(furthest).toBeLessThan(tune.shuttle.length / 2 + 0.5);
    expect(furthest).toBeGreaterThan(tune.shuttle.length / 2 - 0.5);
  });

  it('the shuttle runner starts its pivot at Catch from, half turned and leaning to the side as the other foot lands', () => {
    const tune = freshTune();
    const shuttle = find(makeStations(), 'Shuttle run') as ShuttleStation;
    const up = new THREE.Vector3(0, 1, 0);
    let startSpeed = -1;
    let before = 0;
    let checked = false;
    for (let i = 0; i < 6 * 60 && !checked; i++) {
      const speed = shuttle.speed;
      // the pose aimed at, before the springs
      const pose = (shuttle as unknown as { targets(dt: number, t: LabTune): PoseTargets }).targets(1 / 60, tune);
      if (shuttle.state === 'pivot' && startSpeed < 0) startSpeed = speed;
      if (shuttle.state !== 'pivot') continue;
      // when the body is side-on to the line, the lean is to the side, not back
      const heading = new THREE.Vector3(pose.facing.x, 0, pose.facing.z).normalize();
      if (Math.abs(heading.x) < 0.1 && before) {
        const right = new THREE.Vector3().crossVectors(heading, up);
        const lean = pose.chest.clone().sub(pose.pelvis);
        expect(Math.abs(lean.dot(right))).toBeGreaterThan(3 * Math.abs(lean.dot(heading)));
        checked = true;
      }
      before++;
    }
    expect(startSpeed).toBeGreaterThan(tune.shuttle.catchFrom - 0.5);
    expect(startSpeed).toBeLessThanOrEqual(tune.shuttle.catchFrom + 0.01);
    expect(checked).toBe(true);
  });

  it('the shuttle and corner runners leave a pivot without a jolt: lean and hip height ease away', () => {
    const tune = freshTune();
    const stations = makeStations();
    const aim = (station: Station, dt: number): PoseTargets => {
      station.update(dt, tune);
      return station.aimed!;
    };
    const forwardLean = (pose: PoseTargets): number => {
      const heading = new THREE.Vector3(pose.facing.x, 0, pose.facing.z).normalize();
      const spine = pose.chest.clone().sub(pose.pelvis);
      return Math.atan2(spine.dot(heading), spine.y);
    };
    for (const name of ['Shuttle run', 'Corners']) {
      const station = find(stations, name) as ShuttleStation | CornerStation;
      const pivoting = (): boolean => ('state' in station ? station.state === 'pivot' : station.pivoting);
      let was = false;
      let last: PoseTargets | null = null;
      let exits = 0;
      let since = Infinity;
      for (let i = 0; i < 12 * 60; i++) {
        // pivoting as this frame starts: the frame that ends a turn still
        // poses from it, so the first frame off is the next one
        const now = pivoting();
        const pose = aim(station, 1 / 60);
        if (last && was && !now) {
          // the frame after the turn ends is close to the turn's last frame
          expect(Math.abs(forwardLean(pose) - forwardLean(last))).toBeLessThan(0.06);
          expect(Math.abs(pose.pelvis.y - last.pelvis.y)).toBeLessThan(0.03);
          exits++;
          since = 0;
        }
        // and on through the ease the lean never jumps (the hips' target
        // bobs with each stride, which the springs smooth)
        if (last && since < tune.shuttle.ease) expect(Math.abs(forwardLean(pose) - forwardLean(last))).toBeLessThan(0.06);
        since += 1 / 60;
        was = now;
        last = pose;
      }
      expect(exits).toBeGreaterThan(0);
    }
  });

  it('the foot that steps out in a pivot never lands so far that its knee straightens', () => {
    const tune = freshTune();
    tune.shuttle.stepOut = 1.4;
    const shuttle = find(makeStations(), 'Shuttle run') as ShuttleStation;
    let worst = 0;
    for (let i = 0; i < 8 * 60; i++) {
      const pose = (shuttle as unknown as { targets(dt: number, t: LabTune): PoseTargets }).targets(1 / 60, tune);
      if (shuttle.state !== 'pivot') continue;
      const right = new THREE.Vector3().crossVectors(new THREE.Vector3(pose.facing.x, 0, pose.facing.z).normalize(), new THREE.Vector3(0, 1, 0));
      const free = 1 - shuttle.pivotTurn.plantFoot;
      const foot = (free === 0 ? pose.footL : pose.footR).clone().setY((free === 0 ? pose.footL : pose.footR).y + BODY.ankle);
      const hip = pose.pelvis.clone().addScaledVector(right, (free === 0 ? -1 : 1) * BODY.hipHalf);
      worst = Math.max(worst, hip.distanceTo(foot) / (BODY.thigh + BODY.shin));
    }
    expect(worst).toBeGreaterThan(0.5);
    // under 0.92 of full length, a knee still bent near 135 degrees: with the
    // run's knee bend 0.07 m (2026-12-16) the hips rise to go 0.89 m up, where
    // even a foot right under them is 0.9 of the leg away
    expect(worst).toBeLessThan(0.92);
  });

  it('a walker on the shuttle line stops and steps round instead of pivoting', () => {
    const tune = freshTune();
    tune.shuttle.top = tune.walk.speed;
    const shuttle = find(makeStations(), 'Shuttle run') as ShuttleStation;
    const states = new Set<string>();
    const dirs: number[] = [];
    for (let i = 0; i < 20 * 60; i++) {
      shuttle.update(1 / 60, tune);
      states.add(shuttle.state);
      if (dirs[dirs.length - 1] !== shuttle.dir) dirs.push(shuttle.dir);
    }
    expect(states.has('stop')).toBe(true);
    expect(states.has('pivot')).toBe(false);
    expect(dirs.length).toBeGreaterThan(2);
  });

  it('the corners loop pivots at its sharpest corner when running, and rounds every corner when not', () => {
    const tune = freshTune();
    const corners = find(makeStations(), 'Corners') as CornerStation;
    let pivoted = false;
    for (let i = 0; i < 8 * 60; i++) {
      corners.update(1 / 60, tune);
      pivoted ||= corners.pivoting;
    }
    expect(corners.path.pivots.length).toBe(1);
    expect(Math.abs(corners.path.pivots[0].angle)).toBeCloseTo((150 * Math.PI) / 180, 3);
    expect(pivoted).toBe(true);
    tune.shuttle.pivotAbove = tune.run.speed + 1;
    corners.update(1 / 60, tune);
    expect(corners.path.pivots.length).toBe(0);
  });

  it('stepping down the tall flight, the leg behind never folds into a deep squat', () => {
    const tune = freshTune();
    const stairs = find(makeStations(), 'Stairs') as Station & { walker: { feet: { swinging: boolean; at: THREE.Vector3 }[] } };
    let lowest = Infinity;
    for (let i = 0; i < 120 * 60; i++) {
      stairs.update(1 / 60, tune);
      const pose = stairs.aimed!;
      const planted = stairs.walker.feet.filter((foot) => !foot.swinging).map((foot) => foot.at.y);
      // the tall flight's straight, going down (x falling)
      if (!planted.length || Math.abs(pose.pelvis.z - 1.6) > 0.7 || pose.pelvis.x > -0.5 || pose.pelvis.x < -2.7) continue;
      lowest = Math.min(lowest, pose.pelvis.y - Math.max(...planted));
    }
    // hips at least this far above the higher planted foot (they sank to
    // 0.42 m when the last step on the landing stopped well short of the edge)
    expect(lowest).toBeGreaterThan(0.47);
  });

  it('builds the standing figure to the shape settings', () => {
    const tune = freshTune();
    tune.shape.thigh.length = 0.55;
    tune.shape.torso.length = 0.6;
    const s = standingSkeleton(tune.shape, 0);
    expect(s.hipL.distanceTo(s.kneeL)).toBeCloseTo(0.55, 6);
    expect(s.pelvis.distanceTo(s.chest)).toBeCloseTo(0.6, 6);
    expect(s.shoulderL.distanceTo(s.shoulderR)).toBeCloseTo(tune.shape.shoulders.width, 6);
    const station = find(makeStations(), 'Body shape');
    station.update(1 / 30, tune);
    expect(station.figure.lastSkeleton?.hipL.distanceTo(station.figure.lastSkeleton.kneeL)).toBeCloseTo(0.55, 6);
  });
});

describe('tipping into a bend', () => {
  const corners = freshTune().corners;
  const settle = (speed: number) => {
    let bank = 0;
    for (let i = 0; i < 200; i++) bank = easeBank(bank, 1, speed, 1, 0.02, corners);
    return bank;
  };
  it('stays upright walking round a tight corner', () => {
    expect(settle(1.4)).toBe(0);
    expect(settle(corners.leanFrom)).toBe(0);
  });
  it('tips fully at a run and blends in between', () => {
    const run = settle(4.2);
    expect(run).toBeGreaterThan(0.1);
    const mid = settle((corners.leanFrom + corners.leanFull) / 2);
    expect(mid).toBeGreaterThan(0);
    expect(bankShare((corners.leanFrom + corners.leanFull) / 2, corners)).toBeCloseTo(0.5);
    expect(bankShare(corners.leanFull, corners)).toBe(1);
    expect(bankShare(9, { leanFrom: 3, leanFull: 3 })).toBe(1);
  });
});
