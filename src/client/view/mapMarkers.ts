// SPDX-License-Identifier: Apache-2.0
// Rings on the ground that tell the player about the mission and the city's response:
// - the target's gold ring and the extraction ring with its beacon;
// - the red rings of a guarded zone (edge, warning, core) while its defenders live;
// - a blue police line round each scene a police squad is holding;
// - incidents (crimes, fights): a pulsing ring and beam where seen, a widening echo ring,
//   none where an agent can see the spot right now
//   round the guessed spot where only heard.

import * as THREE from 'three';
import { EVENT_KINDS } from '#theme/content/events.ts';
import { POLICE_RESPONSE, ZONE } from '#theme/content/combat.ts';
import { EXTRACT_RADIUS, HOSTILE, KIND_SABOTAGE, MISSION_EXTRACT, type Incident } from '../../sim/index.ts';
import { deedSpot, wardWith } from '../missionFocus.ts';
import { incidentView, inSquadSight, intelShown, zoneShown } from '../visibility.ts';
import { groundRing, mm, type ViewState } from './kit.ts';
import { standY } from '../height.ts';

/** Zone rings as fractions of the zone's radius, and how strongly each shows. */
const ZONE_RING_OPACITY = [0.22, 0.32, 0.5];

export class MapMarkers {
  private targetRing = groundRing(1.1, 1.4, 0xffc640, 0.95);
  /** Round the person in the squad's charge (a mission's client or freed hostage). */
  private wardRing = groundRing(0.8, 1.05, 0x5fe3ff, 0.9);
  private extractRing = groundRing(EXTRACT_RADIUS / 1000 - 0.2, EXTRACT_RADIUS / 1000, 0x40ff9a, 0.35);
  private extractBeacon = new THREE.Mesh(
    new THREE.CylinderGeometry(0.12, 0.12, 14, 8, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x40ff9a, transparent: true, opacity: 0.35, depthWrite: false }),
  );
  private zoneRings: THREE.Mesh[] = [];
  private cordons: THREE.Mesh[] = [];
  private incidents = new THREE.Group();
  private incidentPool: THREE.Group[] = [];

  private view: ViewState;

  constructor(view: ViewState) {
    this.view = view;
    view.scene.add(this.targetRing, this.wardRing, this.extractRing, this.extractBeacon, this.incidents);
  }

  /** Each frame the units are drawn. prev and alpha smooth the target's position as for every unit. */
  sync(prev: Float64Array, alpha: number): void {
    this.syncMission(prev, alpha);
    this.syncZones();
    this.syncCordons();
  }

  /**
   * The target wears a gold ring where the squad can see it, else at its post (the briefing
   * says where). Extraction shows dim from the start so a route can be planned, and lights
   * up once the target is down.
   */
  private syncMission(prev: Float64Array, alpha: number): void {
    const world = this.view.world;
    const mission = world.mission;
    const target = this.targetRing;
    const extract = this.extractRing;
    const beacon = this.extractBeacon;
    target.visible = extract.visible = beacon.visible = !!mission;
    this.wardRing.visible = false;
    if (!mission) return;
    // a unit's spot eased between ticks
    const eased = (id: number, x: number, y: number): [number, number] => {
      const i = world.units.findIndex((other) => other.id === id);
      if (i < 0 || prev.length <= i * 2 + 1) return [x, y];
      return [prev[i * 2] + (x - prev[i * 2]) * alpha, prev[i * 2 + 1] + (y - prev[i * 2 + 1]) * alpha];
    };
    // the deed's spot (missionFocus.ts): the target, the hostage, the car to destroy
    const spot = deedSpot(world, this.view.fogMode);
    if (spot) {
      const who = mission.target || mission.ward;
      const unit = who ? world.units.find((other) => other.id === who) : undefined;
      const [x, y] = unit && unit.x === spot[0] && unit.y === spot[1] ? eased(unit.id, spot[0], spot[1]) : spot;
      const size = mission.kind === KIND_SABOTAGE ? 2.2 : 1;
      target.position.set(mm(x), this.groundY(x, y) + 0.05, mm(y));
      const pulse = size * (1 + 0.12 * Math.sin(performance.now() / 180));
      target.scale.set(pulse, 1, pulse);
    } else target.visible = false;
    const ward = wardWith(world);
    if (ward) {
      const [x, y] = eased(ward.id, ward.x, ward.y);
      this.wardRing.visible = true;
      this.wardRing.position.set(mm(x), this.groundY(x, y) + 0.05, mm(y));
    }
    const open = mission.state >= MISSION_EXTRACT;
    extract.position.set(mm(mission.ex), this.groundY(mission.ex, mission.ey) + 0.05, mm(mission.ey));
    beacon.position.set(mm(mission.ex), this.groundY(mission.ex, mission.ey) + 7, mm(mission.ey));
    (extract.material as THREE.MeshBasicMaterial).opacity = open ? 0.9 : 0.3;
    (beacon.material as THREE.MeshBasicMaterial).opacity = open ? 0.55 : 0.15;
  }

  /** Guarded zones once the squad has seen the spot (the target's compound always, from the briefing), while defenders live. */
  private syncZones(): void {
    const world = this.view.world;
    let count = 0;
    for (const zone of world.zones) {
      if (!world.units.some((other) => other.kind === HOSTILE && other.group === zone.group && other.hp > 0)) continue;
      if (!zoneShown(world, this.view.fogMode, zone)) continue;
      const radii = [ZONE.radius, (ZONE.radius * ZONE.warnPct) / 100, (ZONE.radius * ZONE.corePct) / 100];
      for (let ringIndex = 0; ringIndex < 3; ringIndex++) {
        if (count >= this.zoneRings.length) {
          // a thin unit ring with more segments, scaled to each radius: zones are large
          const ring = groundRing(0.985, 1, 0xff3b3b, 0.3);
          ring.geometry.dispose();
          ring.geometry = new THREE.RingGeometry(0.985, 1, 64).rotateX(-Math.PI / 2);
          this.view.scene.add(ring);
          this.zoneRings.push(ring);
        }
        const ring = this.zoneRings[count++];
        ring.visible = true;
        ring.position.set(mm(zone.x), this.groundY(zone.x, zone.y) + 0.035, mm(zone.y));
        const radius = radii[ringIndex] / 1000;
        ring.scale.set(radius, 1, radius);
        (ring.material as THREE.MeshBasicMaterial).opacity = ZONE_RING_OPACITY[ringIndex];
      }
    }
    for (let i = count; i < this.zoneRings.length; i++) this.zoneRings[i].visible = false;
  }

  /** A faint blue police line round each scene a police squad is holding, where the squad can see it. */
  private syncCordons(): void {
    const world = this.view.world;
    const radius = POLICE_RESPONSE.cordon / 1000;
    let count = 0;
    for (const squad of world.squads) {
      if (squad.leaving || !intelShown(world, this.view.fogMode, squad.x, squad.y)) continue;
      if (count >= this.cordons.length) {
        const ring = groundRing(radius - 0.12, radius, 0x4d9dff, 0.45);
        this.view.scene.add(ring);
        this.cordons.push(ring);
      }
      this.cordons[count].position.set(mm(squad.x), this.groundY(squad.x, squad.y) + 0.04, mm(squad.y));
      this.cordons[count++].visible = true;
    }
    for (let i = count; i < this.cordons.length; i++) this.cordons[i].visible = false;
  }

  /** The street's height (metres) under a sim point (mm): the raised quarter's ground, else 0. */
  private groundY(x: number, y: number): number {
    const map = this.view.world.map;
    return map.ground ? standY(map, 0, x, y) : 0;
  }

  /** Place a ring for each incident the player knows of. Call when incidents or vision change. */
  syncIncidents(): void {
    const world = this.view.world;
    const shown: { incident: Incident; echo: boolean }[] = [];
    for (const incident of world.incidents) {
      // the agents can see what caused it, so a marker there only adds clutter
      if (inSquadSight(world, incident.x, incident.y)) continue;
      const how = incidentView(world, incident, this.view.fogMode);
      if (how) shown.push({ incident, echo: how === 'echo' });
    }
    while (this.incidentPool.length < shown.length) {
      const marker = new THREE.Group();
      const ring = groundRing(1.2, 1.6, 0xff4d4d, 0.9);
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.12, 30, 8),
        new THREE.MeshBasicMaterial({ color: 0xff4d4d, transparent: true, opacity: 0.35, depthWrite: false }),
      );
      beam.position.y = 15;
      marker.add(ring, beam);
      this.incidentPool.push(marker);
      this.incidents.add(marker);
    }
    this.incidentPool.forEach((marker, i) => {
      marker.visible = i < shown.length;
      if (!marker.visible) return;
      const { incident, echo } = shown[i];
      const colour = EVENT_KINDS[incident.kind]?.color ?? '#ff4d4d';
      const [ring, beam] = marker.children as THREE.Mesh[];
      (ring.material as THREE.MeshBasicMaterial).color.set(colour);
      (beam.material as THREE.MeshBasicMaterial).color.set(colour);
      // only a seen incident gets a beam: an echo is a guess, so it shouldn't look exact
      beam.visible = !echo;
      marker.userData.echo = echo;
      // each incident pulses out of step with the others
      marker.userData.phase = (incident.id * 0.37) % 1;
      const [ix, iy] = echo ? [incident.ex, incident.ey] : [incident.x, incident.y];
      marker.position.set(mm(ix), this.groundY(ix, iy), mm(iy));
    });
  }

  /** Every frame: pulse the seen incidents' rings, widen the heard ones' echoes. */
  animate(time: number): void {
    const pulse = 1 + 0.15 * Math.sin(time * 6);
    for (const marker of this.incidentPool) {
      if (!marker.visible) continue;
      const ring = marker.children[0] as THREE.Mesh;
      const mat = ring.material as THREE.MeshBasicMaterial;
      if (marker.userData.echo) {
        const phase = (time * 0.7 + (marker.userData.phase as number)) % 1;
        const size = 1.5 + phase * 5;
        ring.scale.set(size, 1, size);
        mat.opacity = 0.55 * (1 - phase);
      } else {
        ring.scale.set(pulse, 1, pulse);
        mat.opacity = 0.9;
      }
    }
  }
}
