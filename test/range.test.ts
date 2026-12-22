// SPDX-License-Identifier: Apache-2.0
// The testing ground and mission strength: fight pace, enemy numbers, squad link range.
import { describe, expect, it } from 'vitest';
import { VEHICLE } from '#theme/content/vehicles.ts';
import { SQUAD_LINK } from '#theme/content/combat.ts';
import { SPEED_RAMP } from '#theme/content/movement.ts';
import { TRAIN, servesLane, shuttleHalf, trainState, trainsAt } from '../src/sim/transit.ts';
import { tileOf } from '../src/sim/map.ts';
import { AGENT, CIVILIAN, HOSTILE, POLICE, createWorld, enemyRamp, fireClear, hashWorld, issue, restore, snapshot, step, type World } from '../src/sim/index.ts';

/** A bare testing ground: four agents, nobody else. */
function range(seed = 7): World {
  return createWorld({ seed, size: 80, hostiles: 0, civilians: 0, mission: false, lookouts: false, hideouts: 0, incidents: false, traffic: 0 });
}

const live = (w: World, kind: number): number => w.units.filter((u) => u.kind === kind && u.hp > 0).length;

function run(w: World, n: number): void {
  for (let i = 0; i < n; i++) step(w);
}

describe('testing ground', () => {
  it('places gangs, police and civilians where asked, and clears them', () => {
    const w = range();
    const a = w.units.find((u) => u.kind === AGENT)!;
    issue(w, { t: 'place', what: 'gang', x: a.x + 30000, y: a.y });
    issue(w, { t: 'place', what: 'gang', x: a.x, y: a.y + 30000 });
    issue(w, { t: 'place', what: 'police', x: a.x - 20000, y: a.y });
    issue(w, { t: 'place', what: 'civ', x: a.x, y: a.y - 10000 });
    const cars = w.vehicles.length;
    issue(w, { t: 'place', what: 'car', x: 26000 * 1 + 4000, y: 40000 });
    expect(w.vehicles.length).toBe(cars + 1);
    step(w);
    expect(live(w, HOSTILE)).toBe(8);
    expect(live(w, POLICE)).toBe(4);
    expect(live(w, CIVILIAN)).toBe(5);
    const groups = new Set(w.units.filter((u) => u.kind === HOSTILE).map((u) => u.group));
    expect(groups.size).toBe(2);
    // placed police stay put rather than driving off after a while
    run(w, 3000);
    expect(w.units.filter((u) => u.kind === POLICE).length).toBe(4);
    issue(w, { t: 'clear', what: 'gang' });
    issue(w, { t: 'clear', what: 'police' });
    step(w);
    expect(w.units.some((u) => u.kind === HOSTILE || u.kind === POLICE)).toBe(false);
    expect(w.squads.length).toBe(0);
    run(w, 100);
    issue(w, { t: 'clear', what: 'car' });
    expect(w.vehicles.length).toBe(cars);
  });

  it('a gang told to hold fire leaves Covert agents alone; one told to hunt comes for them', () => {
    for (const level of [0, 2]) {
      const w = range(3);
      const a = w.units.find((u) => u.kind === AGENT)!;
      // Covert agents don't open fire themselves
      issue(w, { t: 'stance', ids: w.units.filter((u) => u.kind === AGENT).map((u) => u.id), stance: 0 });
      issue(w, { t: 'posture', side: 0, level });
      issue(w, { t: 'place', what: 'gang', x: a.x + 25000, y: a.y });
      run(w, 600);
      const hurt = w.units.filter((u) => u.kind === AGENT && u.hp < u.maxHp).length;
      const alert = w.units.filter((u) => u.kind === HOSTILE && u.alert).length;
      if (level === 0) {
        expect(hurt).toBe(0);
        expect(alert).toBe(0);
      } else {
        expect(alert).toBeGreaterThan(0);
        expect(hurt).toBeGreaterThan(0);
      }
    }
  });

  it('a gang holding fire still answers when the agents open up on it', () => {
    const w = range(3);
    const a = w.units.find((u) => u.kind === AGENT)!;
    issue(w, { t: 'posture', side: 0, level: 0 });
    // the squad looks east, where the gang is put (a view cone, sight.ts)
    for (const u of w.units) if (u.kind === AGENT) Object.assign(u, { fx: 1024, fy: 0, lookX: 1024, lookY: 0 });
    issue(w, { t: 'place', what: 'gang', x: a.x + 25000, y: a.y });
    run(w, 300);
    expect(w.units.filter((u) => u.kind === HOSTILE && u.alert).length).toBeGreaterThan(0);
  });

  it('police told to stay out send nobody and ignore gunfire; told to shoot on sight they hunt the agents', () => {
    const w = range(5);
    const a = w.units.find((u) => u.kind === AGENT)!;
    issue(w, { t: 'posture', side: 1, level: 0 });
    issue(w, { t: 'place', what: 'police', x: a.x + 12000, y: a.y });
    issue(w, { t: 'event', kind: 0, x: a.x, y: a.y });
    run(w, 600);
    expect(w.units.filter((u) => u.kind === POLICE && u.alert).length).toBe(0);
    expect(live(w, POLICE)).toBe(4);
    expect(w.dispatches.length).toBe(0);
    issue(w, { t: 'posture', side: 1, level: 2 });
    run(w, 600);
    expect(w.units.filter((u) => u.kind === AGENT && u.hp < u.maxHp).length).toBeGreaterThan(0);
  });

  it('police and gangs fight once the gang is shooting; corrupt police join the gang instead', () => {
    for (const corrupt of [false, true]) {
      const w = createWorld({ seed: 4, size: 80, hostiles: 0, civilians: 0, mission: false, lookouts: false, hideouts: 0, incidents: false, traffic: 0, corrupt });
      const a = w.units.find((u) => u.kind === AGENT)!;
      issue(w, { t: 'stance', ids: w.units.filter((u) => u.kind === AGENT).map((u) => u.id), stance: 0 });
      issue(w, { t: 'place', what: 'police', x: a.x + 14000, y: a.y });
      issue(w, { t: 'place', what: 'gang', x: a.x + 28000, y: a.y });
      issue(w, { t: 'posture', side: 0, level: 2 });
      let duel = 0;
      let copsOnAgents = 0;
      const seen = new Set<string>();
      for (let i = 0; i < 600; i++) {
        step(w);
        for (const s of w.shots) {
          const key = `${s.tick}:${s.from}:${s.to}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const f = w.units.find((u) => u.id === s.from);
          const t = w.units.find((u) => u.id === s.to);
          if (f && t && ((f.kind === POLICE && t.kind === HOSTILE) || (f.kind === HOSTILE && t.kind === POLICE))) duel++;
          if (f && t && f.kind === POLICE && t.kind === AGENT) copsOnAgents++;
        }
      }
      if (corrupt) {
        // corrupt police side with the gang against the agents
        expect(duel).toBe(0);
        expect(copsOnAgents).toBeGreaterThan(0);
      } else expect(duel).toBeGreaterThan(0);
    }
  });

  it('honest police leave an alerted gang alone until it is shooting at someone', () => {
    // Chris, 2026-12-16: "Just their mere presence, even if they're running, isn't a threat per se."
    const w = createWorld({ seed: 4, size: 80, hostiles: 0, civilians: 0, mission: false, lookouts: false, hideouts: 0, incidents: false, traffic: 0 });
    const a = w.units.find((u) => u.kind === AGENT)!;
    issue(w, { t: 'place', what: 'police', x: a.x + 30000, y: a.y + 20000 });
    issue(w, { t: 'place', what: 'gang', x: a.x + 36000, y: a.y + 20000 });
    step(w);
    for (const u of w.units) if (u.kind === HOSTILE) u.alert = 1; // gone to look at a noise
    let duel = 0;
    for (let i = 0; i < 200; i++) {
      step(w);
      for (const s of w.shots) {
        const f = w.units.find((u) => u.id === s.from);
        const t = w.units.find((u) => u.id === s.to);
        if (f && t && ((f.kind === POLICE && t.kind === HOSTILE) || (f.kind === HOSTILE && t.kind === POLICE))) duel++;
      }
    }
    expect(duel).toBe(0);
  });

  it('with corrupt police, a gang near police fighting the agents joins in', () => {
    const w = createWorld({ seed: 4, size: 80, hostiles: 0, civilians: 0, mission: false, lookouts: false, hideouts: 0, incidents: false, traffic: 0, corrupt: true });
    const a = w.units.find((u) => u.kind === AGENT)!;
    issue(w, { t: 'stance', ids: w.units.filter((u) => u.kind === AGENT).map((u) => u.id), stance: 0 });
    issue(w, { t: 'place', what: 'police', x: a.x + 20000, y: a.y });
    issue(w, { t: 'place', what: 'gang', x: a.x + 30000, y: a.y });
    issue(w, { t: 'posture', side: 1, level: 2 });
    run(w, 400);
    expect(w.units.filter((u) => u.kind === HOSTILE && u.alert).length).toBeGreaterThan(0);
  });

  it('replays and restores the same', () => {
    const go = (): World => {
      const w = range(9);
      const a = w.units.find((u) => u.kind === AGENT)!;
      issue(w, { t: 'posture', side: 0, level: 2 });
      issue(w, { t: 'place', what: 'gang', x: a.x + 20000, y: a.y });
      run(w, 200);
      return w;
    };
    const w1 = go();
    const w2 = go();
    expect(hashWorld(w1)).toBe(hashWorld(w2));
    const w3 = restore(JSON.parse(JSON.stringify(snapshot(w1))));
    expect(w3.posture).toEqual([2, 1]);
    run(w1, 200);
    run(w3, 200);
    expect(hashWorld(w3)).toBe(hashWorld(w1));
  });
});

describe('fight pace in the testing ground', () => {
  it('a 4-on-4 lasts a while, and nobody at full health dies within 2 s of the first hit', () => {
    let quick = 0;
    let deaths = 0;
    let wins = 0;
    let long = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const w = createWorld({ seed, size: 80, squad: [0, 1, 2, 3].map((build) => ({ build })), hostiles: 0, civilians: 0, police: false, mission: false, lookouts: false, hideouts: 0, incidents: false, traffic: 0 });
      const ag = w.units.filter((u) => u.kind === AGENT);
      const cx = ag.reduce((a, u) => a + u.x, 0) / 4;
      const cy = ag.reduce((a, u) => a + u.y, 0) / 4;
      issue(w, { t: 'place', what: 'gang', x: Math.round(cx + (cx < 50000 ? 16000 : -16000)), y: Math.round(cy) });
      step(w);
      const hs = w.units.filter((u) => u.kind === HOSTILE);
      const all = [...ag, ...hs];
      const firstHit = new Map<number, number>();
      let t0 = -1;
      let t = 0;
      for (; t < 4000 && ag.some((u) => u.hp > 0) && hs.some((u) => u.hp > 0); t++) {
        const was = all.map((u) => u.hp);
        step(w);
        all.forEach((u, i) => {
          if (u.hp < was[i]) {
            if (t0 < 0) t0 = t;
            if (!firstHit.has(u.id)) firstHit.set(u.id, t);
          }
          if (was[i] > 0 && u.hp === 0) {
            deaths++;
            if (t - firstHit.get(u.id)! < 40) quick++;
          }
        });
      }
      if (hs.every((u) => u.hp <= 0)) wins++;
      // from the first hit to the end: at least 12 s
      if (t0 >= 0 && t - t0 >= 240) long++;
    }
    expect(deaths).toBeGreaterThan(10);
    expect(quick / deaths).toBeLessThan(0.08);
    expect(wins).toBeGreaterThanOrEqual(5);
    expect(long).toBeGreaterThanOrEqual(5);
  });
});

describe('enemy strength by mission', () => {
  it('ramps from weaker than base at mission 1 to stronger by mission 8; no mission number means base', () => {
    const at = (level: number) => enemyRamp(createWorld({ seed: 1, size: 80, level, hostiles: 0, civilians: 0, incidents: false, traffic: 0 }));
    expect(at(0)).toEqual({ toughness: 100, damage: 100 });
    expect(at(1).toughness).toBeLessThan(100);
    expect(at(1).damage).toBeLessThan(100);
    expect(at(4)).toEqual({ toughness: 100, damage: 100 });
    expect(at(8).toughness).toBeGreaterThan(100);
    expect(at(30)).toEqual(at(8));
    const w = createWorld({ seed: 2, size: 80, level: 3, hostiles: 0, civilians: 0, incidents: false, traffic: 0 });
    expect(restore(snapshot(w)).opts.level).toBe(3);
  });

  it('agents take less punishment and finish sooner in mission 1 than in mission 8', () => {
    const fight = (level: number) => {
      let lost = 0;
      let ticks = 0;
      for (const seed of [1, 2, 3, 4]) {
        const w = createWorld({ seed, size: 80, level, squad: [0, 1, 2, 3].map((build) => ({ build })), hostiles: 0, civilians: 0, police: false, mission: false, lookouts: false, hideouts: 0, incidents: false, traffic: 0 });
        const ag = w.units.filter((u) => u.kind === AGENT);
        const cx = ag.reduce((a, u) => a + u.x, 0) / 4;
        const cy = ag.reduce((a, u) => a + u.y, 0) / 4;
        issue(w, { t: 'place', what: 'gang', x: Math.round(cx + (cx < 50000 ? 16000 : -16000)), y: Math.round(cy) });
        step(w);
        const hs = w.units.filter((u) => u.kind === HOSTILE);
        let t = 0;
        for (; t < 4000 && ag.some((u) => u.hp > 0) && hs.some((u) => u.hp > 0); t++) step(w);
        ticks += t;
        lost += ag.reduce((a, u) => a + u.maxHp - u.hp, 0);
      }
      return { lost, ticks };
    };
    const easy = fight(1);
    const hard = fight(8);
    expect(easy.lost).toBeLessThan(hard.lost);
    expect(easy.ticks).toBeLessThan(hard.ticks);
  });
});

describe('squad link', () => {
  it('when one agent opens fire, the idle others join in sooner than without the link', () => {
    // with people easing up to speed (SPEED_RAMP, 2026-12-16) the gang ends up
    // somewhere else in three of eight seeds, out of reach of any spot within
    // Engage's leash, and the others wait idle (rules book open points); the
    // squad link itself is measured here with instant speeds
    const ramp = { ...SPEED_RAMP };
    const joinTime = (radius: number) => {
      const was = SQUAD_LINK.radius;
      SQUAD_LINK.radius = radius;
      SPEED_RAMP.speedUp = 0;
      SPEED_RAMP.slowDown = 0;
      let total = 0;
      try {
        for (const seed of [1, 2, 3, 4]) {
          const w = createWorld({ seed, size: 80, squad: [0, 1, 2, 3].map((build) => ({ build })), hostiles: 0, civilians: 0, police: false, mission: false, lookouts: false, hideouts: 0, incidents: false, traffic: 0 });
          const ag = w.units.filter((u) => u.kind === AGENT);
          const cx = ag.reduce((a, u) => a + u.x, 0) / 4;
          const cy = ag.reduce((a, u) => a + u.y, 0) / 4;
          issue(w, { t: 'posture', side: 0, level: 0 });
          issue(w, { t: 'place', what: 'gang', x: Math.round(cx + (cx < 40000 ? 34000 : -34000)), y: Math.round(cy) });
          step(w);
          const g = w.units.find((u) => u.kind === HOSTILE)!;
          issue(w, { t: 'attack', ids: [ag[0].id], target: g.id });
          for (const a of ag) a.busyTick = -1000;
          let t = 0;
          for (; t < 1200 && ag.some((a) => a.busyTick < 0); t++) step(w);
          total += t;
        }
      } finally {
        SQUAD_LINK.radius = was;
        Object.assign(SPEED_RAMP, ramp);
      }
      return total;
    };
    const linked = joinTime(50000);
    expect(linked).toBeLessThan(joinTime(0));
    // all four firing within about 5 s of the order on average (a little
    // slack: where the first one stops to fire shifts with small route
    // changes, and with it when one seed's others join; and since 2026-12-15
    // the others need the target in their own or a squadmate's sight; and
    // since the aiming delay each one raises and swings its gun onto the
    // target before its first shot, about 1 s more: 90 before, 119 after)
    expect(linked / 4).toBeLessThan(130);
  });
});

describe('exploding cars', () => {
  it('anyone still inside when a car blows is thrown out badly hurt, and those close by are hurt too', () => {
    const w = createWorld({ seed: 4, size: 80, hostiles: 0, civilians: 0, police: false, mission: false, lookouts: false, hideouts: 0, incidents: false, traffic: 0 });
    const ag = w.units.filter((u) => u.kind === AGENT);
    issue(w, { t: 'place', what: 'car', x: ag[0].x, y: ag[0].y });
    const v = w.vehicles[w.vehicles.length - 1];
    v.speed = 0;
    v.riders.push(ag[0].id);
    ag[0].ride = v.id;
    // a bystander just outside the car
    ag[1].x = v.x + 3000;
    ag[1].y = v.y;
    v.hp = 1;
    v.burn = 1;
    v.burn = VEHICLE.burnFor - 1;
    run(w, 3);
    expect(v.wreck).toBe(1);
    expect(ag[0].ride).toBe(0);
    expect(ag[0].hp).toBe(0);
    expect(ag[1].hp).toBeLessThan(ag[1].maxHp - 40);
  });
});

describe('testing ground: only what is placed', () => {
  it('a firefight brings no police on its own; a placed police car drives in and lets its squad out', () => {
    const mk = () => createWorld({ seed: 5, size: 80, squad: [0, 1, 2, 3].map((build) => ({ build })), hostiles: 0, civilians: 0, police: true, dispatch: false, mission: false, lookouts: false, hideouts: 0, incidents: false, traffic: 0, arrivals: false, ems: false });
    const w = mk();
    const ag = w.units.filter((u) => u.kind === AGENT);
    issue(w, { t: 'posture', side: 0, level: 2 });
    issue(w, { t: 'place', what: 'gang', x: ag[0].x + 18000, y: ag[0].y });
    run(w, 1500);
    expect(w.units.some((u) => u.kind === POLICE)).toBe(false);
    expect(w.dispatches.length).toBe(0);
    expect(w.vehicles.some((v) => v.role !== 0)).toBe(false);

    const w2 = mk();
    const a = w2.units.find((u) => u.kind === AGENT)!;
    issue(w2, { t: 'place', what: 'copcar', x: a.x + 10000, y: a.y });
    const car = w2.vehicles.find((v) => v.role === 1)!;
    expect(car).toBeDefined();
    expect(w2.units.filter((u) => u.kind === POLICE && u.ride === car.id).length).toBe(4);
    run(w2, 1200);
    // out of the car, and still there
    expect(w2.units.filter((u) => u.kind === POLICE && !u.ride && u.hp > 0).length).toBe(4);
    issue(w2, { t: 'clear', what: 'police' });
    step(w2);
    expect(w2.units.some((u) => u.kind === POLICE)).toBe(false);
    expect(w2.vehicles.some((v) => v.role === 1)).toBe(false);
  });
});

describe('testing ground railway', () => {
  const railRange = (): World => createWorld({ seed: 7, size: 80, hostiles: 0, civilians: 0, mission: false, lookouts: false, hideouts: 0, incidents: false, traffic: 0, rail: true });

  it('has one raised line with two stations, a platform with stairs beside each track', () => {
    const m = railRange().map;
    expect(m.rail).toBeDefined();
    expect(m.skyway).toBeUndefined();
    const st = m.rail!.stations;
    expect(st.length).toBe(4);
    expect(st.filter((s) => s.east).length).toBe(2);
    for (const s of st) expect(m.roofs![s.roof - 1].landings.length).toBe(2);
    // two stations: the platforms pair up along the street
    expect(new Set(st.map((s) => Math.floor(s.b0 / 26))).size).toBe(2);
    // a city of the same size without the switch has none
    expect(range(7).map.rail).toBeUndefined();
  });

  for (const lane of [0, 1]) {
    it(`agents ride the ${lane ? 'second' : 'first'} track from one station to the other`, () => {
      const w = railRange();
      const m = w.map;
      const r = m.rail!;
      // this track's platforms, in the order its train meets them
      const ks = r.stations.map((_, k) => k).filter((k) => servesLane(r.stations[k], lane));
      ks.sort((a, b) => (lane === 0 ? 1 : -1) * (r.stations[a].b0 - r.stations[b].b0));
      expect(ks.length).toBe(2);
      const ids = w.units.filter((u) => u.kind === AGENT).map((u) => u.id);
      const us = ids.map((id) => w.units.find((u) => u.id === id)!);
      issue(w, { t: 'board', ids, station: ks[0], lane });
      for (let t = 0; t < 8000 && !us.every((u) => u.ride < 0); t++) step(w);
      expect(us.every((u) => u.ride === -(lane + 1))).toBe(true);
      // the train they got on stands beside their platform
      const t0 = trainState(m, lane, w.tick)!;
      expect(t0.stop).toBe(ks[0]);
      // then, turned round at the buffers, back along the other track
      expect(t0.ahead[0]).toBe(ks[1]);
      expect(t0.ahead.length).toBe(3);
      for (let t = 0; t < 2000 && trainState(m, lane, w.tick)!.stop >= 0; t++) step(w);
      // Get off: at the next station, onto the platform beside the track
      issue(w, { t: 'exit', ids });
      for (let t = 0; t < 4000 && us.some((u) => u.ride < 0); t++) step(w);
      expect(us.every((u) => u.ride === 0 && u.layer === r.stations[ks[1]].roof)).toBe(true);
      // and down the stairs to the street
      const [gx, gy] = [tileOf(us[0].x) * 1000 + 500, tileOf(us[0].y) * 1000 + 500];
      // a street-level spot about 6 m off the platform, away from the track (not a roof or a walkway)
      const off = r.stations[ks[1]].east ? 6 : -6;
      const tx = tileOf(r.vert ? gx + off * 1000 : gx);
      const ty = tileOf(r.vert ? gy : gy + off * 1000);
      let away = [gx, gy];
      let bestD = Infinity;
      for (let y = ty - 6; y <= ty + 6; y++)
        for (let x = tx - 6; x <= tx + 6; x++) {
          const i = y * m.w + x;
          if (x < 1 || y < 1 || x >= m.w - 1 || y >= m.h - 1 || m.blocked[i] || (m.deck && m.deck[i])) continue;
          const d = (x - tx) ** 2 + (y - ty) ** 2;
          if (d < bestD) [bestD, away] = [d, [x * 1000 + 500, y * 1000 + 500]];
        }
      issue(w, { t: 'move', ids, x: away[0], y: away[1], formation: 'line', spacing: 1500, together: false });
      for (let t = 0; t < 3000 && us.some((u) => u.moving); t++) step(w);
      expect(us.every((u) => u.layer === 0)).toBe(true);
    });
  }

  it('trains turn round at the end of the line and come back on the other track, riders aboard', () => {
    const w = railRange();
    const m = w.map;
    const r = m.rail!;
    expect(r.shuttle).toBe(true);
    const half = shuttleHalf(m);
    // always one train on each track, never off the map
    for (let t = 0; t < 2 * half; t += 37) {
      expect(trainState(m, 0, t)).not.toBeNull();
      expect(trainState(m, 1, t)).not.toBeNull();
      for (const c of trainsAt(m, t)) {
        const along = r.vert ? c.y : c.x;
        expect(along).toBeGreaterThan(0);
        expect(along).toBeLessThan((r.vert ? m.h : m.w) * 1000);
      }
    }
    // a train ends its run on one track and starts back on the other: same carriages
    const before = trainsAt(m, half - 1).filter((c) => c.lane === 0);
    const after = trainsAt(m, half).filter((c) => c.lane === 1);
    expect(after.map((c) => c.id).sort()).toEqual(before.map((c) => c.id).sort());
    for (const c of after) {
      const b = before.find((x) => x.id === c.id)!;
      expect(Math.hypot(b.x - c.x, b.y - c.y)).toBeLessThan(TRAIN.speed * 2);
    }
    // riders who stay aboard past the last stop ride back the other way
    const ks = r.stations.map((_, k) => k).filter((k) => servesLane(r.stations[k], 0));
    ks.sort((a, b) => r.stations[a].b0 - r.stations[b].b0);
    const ids = w.units.filter((u) => u.kind === AGENT).map((u) => u.id);
    const us = ids.map((id) => w.units.find((u) => u.id === id)!);
    issue(w, { t: 'board', ids, station: ks[1], lane: 0 });
    for (let t = 0; t < 8000 && !us.every((u) => u.ride < 0); t++) step(w);
    expect(us.every((u) => u.ride === -1)).toBe(true);
    for (let t = 0; t < 3000 && us.every((u) => u.ride === -1); t++) step(w);
    expect(us.every((u) => u.ride === -2)).toBe(true);
    // now off at the first platform on the way back
    issue(w, { t: 'exit', ids });
    for (let t = 0; t < 4000 && us.some((u) => u.ride < 0); t++) step(w);
    const back = r.stations.findIndex((s, k) => us[0].layer === s.roof && servesLane(r.stations[k], 1));
    expect(back).toBeGreaterThanOrEqual(0);
  });

  it('a gang tapped onto a train gets off at its next stop and stays on that platform', () => {
    const w = railRange();
    const t = trainState(w.map, 0, w.tick)!;
    const k = t.stop >= 0 ? t.stop : t.ahead[0];
    issue(w, { t: 'place', what: 'gang', x: 0, y: 0, train: 0 });
    step(w);
    const gang = w.units.filter((u) => u.kind === HOSTILE);
    expect(gang.length).toBe(4);
    expect(gang.every((u) => u.ride === -1)).toBe(true);
    for (let i = 0; i < 3000 && gang.some((u) => u.ride < 0); i++) step(w);
    expect(gang.every((u) => u.ride === 0 && u.layer === w.map.rail!.stations[k].roof)).toBe(true);
  });

  it('a carriage blocks fire across the tracks; riders shoot out and can be shot', () => {
    const w = railRange();
    const m = w.map;
    const r = m.rail!;
    // the two platforms of one station, face to face across the tracks
    const west = r.stations.find((s) => !s.east)!;
    const east = r.stations.find((s) => s.east && Math.abs(s.b0 + s.b1 - west.b0 - west.b1) < 8)!;
    const a = w.units.find((u) => u.kind === AGENT)!;
    issue(w, { t: 'place', what: 'gang', x: 0, y: 0, n: 1 });
    step(w);
    const g = w.units.find((u) => u.kind === HOSTILE)!;
    const stand = (u: typeof a, s: typeof west): void => {
      u.layer = s.roof;
      u.x = (s.door % m.w) * 1000 + 500;
      u.y = Math.floor(s.door / m.w) * 1000 + 500;
    };
    stand(a, west);
    stand(g, east);
    const k = r.stations.indexOf(west);
    // a tick with track 0's train standing at the west platform, between them
    let at = -1;
    for (let t = 0; t < 4 * shuttleHalf(m) && at < 0; t++) if (trainState(m, 0, t)!.stop === k && trainState(m, 1, t)!.stop < 0) at = t;
    expect(at).toBeGreaterThanOrEqual(0);
    w.tick = at;
    expect(fireClear(w, a, g)).toBe(false);
    // and one with no carriage near
    let clear = -1;
    for (let t = 0; t < 4 * shuttleHalf(m) && clear < 0; t++) {
      const near = trainsAt(m, t).some((c) => Math.abs((r.vert ? c.y : c.x) - (r.vert ? a.y : a.x)) < 8000);
      if (!near) clear = t;
    }
    w.tick = clear;
    expect(fireClear(w, a, g)).toBe(true);
    // a rider in that standing train: the agent on its platform has a shot, and so does the rider
    w.tick = at;
    g.layer = 0;
    g.ride = -1;
    const c = trainsAt(m, at).find((x) => x.lane === 0)!;
    g.x = c.x;
    g.y = c.y;
    expect(fireClear(w, a, g)).toBe(true);
    expect(fireClear(w, g, a)).toBe(true);
  });

  it('police called near the line come by train', () => {
    const w = createWorld({ seed: 7, size: 80, hostiles: 0, civilians: 0, mission: false, lookouts: false, hideouts: 0, incidents: false, traffic: 0, rail: true, police: true, arrivals: true });
    const r = w.map.rail!;
    const d = r.stations[0].door;
    issue(w, { t: 'event', kind: 0, x: (d % w.map.w) * 1000 + 500, y: Math.floor(d / w.map.w) * 1000 + 500 });
    let rode = false;
    for (let i = 0; i < 1200 && !rode; i++) {
      step(w);
      rode = w.units.some((u) => u.kind === POLICE && u.ride < 0);
    }
    expect(rode).toBe(true);
    for (let i = 0; i < 4000 && w.units.some((u) => u.kind === POLICE && u.ride < 0); i++) step(w);
    expect(w.units.filter((u) => u.kind === POLICE).every((u) => u.ride === 0)).toBe(true);
  });

  it('replays a ride the same after a save', () => {
    const w = railRange();
    const r = w.map.rail!;
    const k = r.stations.findIndex((s) => !s.east && s.b0 < 26);
    const ids = w.units.filter((u) => u.kind === AGENT).map((u) => u.id);
    issue(w, { t: 'board', ids, station: k, lane: 0 });
    run(w, 900);
    const copy = restore(snapshot(w));
    issue(w, { t: 'exit', ids });
    issue(copy, { t: 'exit', ids });
    run(w, 1500);
    run(copy, 1500);
    expect(hashWorld(copy)).toBe(hashWorld(w));
  });
});
