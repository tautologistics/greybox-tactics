// SPDX-License-Identifier: Apache-2.0
// People: agents, gang members, police and civilians.
//
// Every kind goes through the same steps, so a rule fixed for one kind holds for all:
// 1. visibility: figureShown decides from fog and whether the unit is aboard a car or train
//    (aboard, the vehicle is drawn in its place and its own figure is hidden);
// 2. pose: where it stands this frame (smoothed between sim ticks, on a roof or walkway if
//    it is up there), which way it faces, and lying down once dead;
// 3. look: what only differs by kind, the mesh, the colour and which overhead marks show
//    (the LOOKS table below).
// Agents are separate meshes (each needs a selection material and a ring under it); the
// other kinds are one instanced mesh each, since there can be hundreds of them.

import * as THREE from 'three';
import { PEOPLE_COLOURS } from '#theme/look/people.ts';
import { AGENT, CIVILIAN, HOSTILE, POLICE, type Unit, type World } from '../../sim/index.ts';
import { SUBGROUP_HEX } from '../groups.ts';
import { type Climber, climberAt } from '../escapeRoute.ts';
import { unitY } from '../height.ts';
import { figureShown } from '../visibility.ts';
import { ACCENT, FIGURE_HEIGHT, HOLD, UNIT_SCALE, emptyInstances, groundRing, markInstancesChanged, mergeGeometries, mm, scratch, type ViewState } from './kit.ts';
import { LiveFigures } from './liveFigures.ts';
import { OverheadMarks, PINNED_SHOWS_AT } from './overheadMarks.ts';

/** An animated figure is about twice a box's height, so its marks go up by the difference. */
const LIVE_MARKS_LIFT = 0.9;

/** Where a unit is this frame, in scene metres. */
export interface UnitPose {
  x: number;
  z: number;
  /** Height of the floor it stands on: 0 on the street, else its roof or walkway. */
  floor: number;
  yaw: number;
  /** On a ladder or fire escape: where along it. */
  climber?: Climber;
}

/** Smooth a unit's position between the previous tick (prev holds x, y per unit index) and this one. */
export function unitPose(world: World, unit: Unit, index: number, prev: Float64Array, alpha: number): UnitPose {
  const hasPrev = prev.length > index * 2 + 1;
  const px = hasPrev ? prev[index * 2] : unit.x;
  const py = hasPrev ? prev[index * 2 + 1] : unit.y;
  const xMm = px + (unit.x - px) * alpha;
  const yMm = py + (unit.y - py) * alpha;
  // on a ladder or fire escape: where along it, which the sim doesn't place
  const climber = climberAt(world.map, unit, alpha);
  if (climber) return { x: climber.x, z: climber.z, floor: climber.y, yaw: climber.yaw, climber };
  return {
    x: mm(xMm),
    z: mm(yMm),
    floor: unitY(world.map, unit, xMm, yMm),
    yaw: Math.atan2(unit.fx, unit.fy),
  };
}

/** What differs between kinds of unit drawn as crowds. */
interface CrowdLook {
  colour(unit: Unit, world: World): number;
  /** How high a lying body's centre sits: half the figure's width. */
  lyingLift: number;
  /** Health bar, pinned mark and, for gangs, how close they are to spotting the squad. */
  marks: boolean;
}

/** How close a gang member's group is to recognising the agents (0 when it already has, or isn't looking). */
function suspicionOf(unit: Unit, world: World): number {
  if (unit.alert) return 0;
  return world.heat.find((heat) => heat.group === unit.group)?.meter ?? 0;
}

/** Colours by state: the theme's (themes/starter/look/people.ts). */
const SQUAD = PEOPLE_COLOURS.agent;
const GANG = PEOPLE_COLOURS.gang;
const COPS = PEOPLE_COLOURS.police;
const CIVVIES = PEOPLE_COLOURS.civilian;

const LOOKS: Record<number, CrowdLook> = {
  // rooftop lookouts read orange so a sniper on a roof stands out
  [HOSTILE]: {
    colour: (unit) => (unit.hp <= 0 ? GANG.dead : unit.post ? (unit.alert ? GANG.lookoutAlert : GANG.lookout) : unit.alert ? GANG.alert : GANG.plain),
    lyingLift: 0.36,
    marks: true,
  },
  [POLICE]: {
    colour: (unit) => (unit.hp <= 0 ? COPS.dead : unit.alert ? COPS.alert : COPS.plain),
    lyingLift: 0.36,
    marks: true,
  },
  // fire crews red, paramedics white; a body a paramedic has tended shows a pale sheet
  [CIVILIAN]: {
    colour: (unit) => (unit.hp <= 0 ? (unit.tended ? CIVVIES.tended : CIVVIES.dead) : unit.job === 1 ? CIVVIES.fire : unit.job === 2 ? CIVVIES.medic : CIVVIES.plain),
    lyingLift: 0.25,
    marks: false,
  },
};

/** An instanced mesh that grows as more units of its kind appear (police and crews arrive mid-game). */
class Crowd {
  private mesh: THREE.InstancedMesh | null = null;
  private count = 0;

  private scene: THREE.Scene;
  private geometry: THREE.BufferGeometry;
  private material: THREE.Material;
  private minCapacity: number;

  constructor(scene: THREE.Scene, geometry: THREE.BufferGeometry, material: THREE.Material, minCapacity: number) {
    this.scene = scene;
    this.geometry = geometry;
    this.material = material;
    this.minCapacity = minCapacity;
  }

  begin(): void {
    this.count = 0;
  }

  add(matrix: THREE.Matrix4, colour: number): void {
    if (!this.mesh || this.count >= this.mesh.instanceMatrix.count) this.grow();
    this.mesh!.setMatrixAt(this.count, matrix);
    this.mesh!.setColorAt(this.count, scratch.color.setHex(colour));
    this.count++;
  }

  end(): void {
    if (!this.mesh) return;
    this.mesh.count = this.count;
    markInstancesChanged(this.mesh);
  }

  /** Double the capacity, keeping the instances already placed this frame. */
  private grow(): void {
    const old = this.mesh;
    const capacity = Math.max(this.minCapacity, old ? old.instanceMatrix.count * 2 : 0);
    const grown = emptyInstances(this.geometry, this.material, capacity);
    const keep = new THREE.Matrix4();
    const keepColour = new THREE.Color();
    if (old) {
      for (let i = 0; i < this.count; i++) {
        old.getMatrixAt(i, keep);
        grown.setMatrixAt(i, keep);
        if (old.instanceColor) {
          old.getColorAt(i, keepColour);
          grown.setColorAt(i, keepColour);
        }
      }
      this.scene.remove(old);
      old.dispose();
    }
    this.mesh = grown;
    this.scene.add(grown);
  }
}

interface AgentFigure {
  id: number;
  body: THREE.Mesh;
  ring: THREE.Mesh;
}

export class UnitFigures {
  /** Agent id to subgroup number, shown as the colour of the ring under them. */
  groups = new Map<number, number>();
  private agents: AgentFigure[] = [];
  /** A body with a nose, so facing reads at a glance. Shared by every fighter. */
  private figureGeometry: THREE.BufferGeometry;
  private agentMat = new THREE.MeshLambertMaterial({ color: SQUAD.plain });
  private agentSelectedMat = new THREE.MeshLambertMaterial({ color: SQUAD.selected, emissive: SQUAD.selectedGlow });
  private agentDeadMat = new THREE.MeshLambertMaterial({ color: SQUAD.dead });
  private crowds: Record<number, Crowd>;
  readonly marks: OverheadMarks;
  /** The animation lab's figures standing in for the nearest boxes, living and dead. */
  readonly live: LiveFigures;
  /** Draw the nearest living units as animated figures. */
  animated = true;

  private view: ViewState;

  constructor(view: ViewState) {
    this.view = view;
    const body = new THREE.BoxGeometry(0.7, FIGURE_HEIGHT, 0.7);
    body.translate(0, FIGURE_HEIGHT / 2, 0);
    const nose = new THREE.BoxGeometry(0.22, 0.22, 0.3);
    nose.translate(0, FIGURE_HEIGHT * 0.7, 0.45);
    this.figureGeometry = mergeGeometries([body, nose]);
    // passers-by are smaller and plain, so fighters stand out in a crowd
    const civilian = new THREE.BoxGeometry(0.5, 0.7, 0.5);
    civilian.translate(0, 0.35, 0);
    const scene = view.scene;
    this.crowds = {
      [HOSTILE]: new Crowd(scene, this.figureGeometry, new THREE.MeshLambertMaterial({ color: 0xffffff }), 16),
      [POLICE]: new Crowd(scene, this.figureGeometry, new THREE.MeshLambertMaterial({ color: 0xffffff }), 16),
      [CIVILIAN]: new Crowd(scene, civilian, new THREE.MeshLambertMaterial({ color: 0xffffff }), 64),
    };
    this.marks = new OverheadMarks(view);
    this.live = new LiveFigures(scene);
  }

  /** Make one figure and ring per agent, and room for every fighter's marks. Call when the squad changes. */
  rebuild(): void {
    const world = this.view.world;
    this.live.clear();
    for (const agent of this.agents) this.view.scene.remove(agent.body, agent.ring);
    this.agents = [];
    for (const unit of world.units) {
      if (unit.kind !== AGENT) continue;
      const body = new THREE.Mesh(this.figureGeometry, this.agentMat);
      const ring = groundRing(0.48, 0.62, 0xbfbfbf, 0.9);
      this.view.scene.add(body, ring);
      this.agents.push({ id: unit.id, body, ring });
    }
    this.marks.reserve(world.units.filter((other) => other.kind === AGENT || other.kind === HOSTILE).length);
  }

  /** Draw every unit for this frame. prev holds each unit's [x, y] from the previous tick; alpha is 0..1 between ticks.
   *  animDt is the seconds of play since the last frame (0 while paused); focusX, focusZ the view's centre, where
   *  animated figures are drawn nearest. */
  sync(prev: Float64Array, alpha: number, selected: Set<number>, animDt = 0, focusX = 0, focusZ = 0): void {
    const world = this.view.world;
    const mode = this.view.fogMode;
    if (this.agents.length !== world.units.filter((other) => other.kind === AGENT).length) this.rebuild();
    for (const crowd of Object.values(this.crowds)) crowd.begin();
    this.marks.begin();
    if (this.animated) this.live.choose(world, (unit) => figureShown(world, mode, unit), focusX, focusZ);
    else this.live.choose(world, () => false, 0, 0);
    let agentIndex = 0;
    for (let i = 0; i < world.units.length; i++) {
      const unit = world.units[i];
      const agent = unit.kind === AGENT ? this.agents[agentIndex++] : undefined;
      const shown = figureShown(world, mode, unit);
      if (agent) {
        agent.body.visible = shown;
        agent.ring.visible = shown && unit.hp > 0;
      }
      if (!shown) continue;
      const pose = unitPose(world, unit, i, prev, alpha);
      const isSelected = selected.has(unit.id);
      const colour = agent ? (unit.hp <= 0 ? SQUAD.dead : isSelected ? SQUAD.selected : SQUAD.plain) : (LOOKS[unit.kind]?.colour(unit, world) ?? CIVVIES.plain);
      const animated = this.live.drive(world, unit, pose, animDt, colour, agent && isSelected ? SQUAD.selectedGlow : 0);
      if (agent) this.drawAgent(agent, unit, pose, isSelected, animated);
      else this.drawInCrowd(unit, pose, animated);
    }
    this.live.finish(world);
    this.live.record(animDt, world.tick, alpha);
    for (const crowd of Object.values(this.crowds)) crowd.end();
    this.marks.end();
  }

  private drawAgent(agent: AgentFigure, unit: Unit, pose: UnitPose, selected: boolean, animated: boolean): void {
    const dead = unit.hp <= 0;
    // an animated figure stands in for the box; the ring and marks stay
    agent.body.visible = !animated;
    agent.body.position.set(pose.x, pose.floor + (dead ? 0.36 : 0), pose.z);
    agent.body.rotation.set(0, pose.yaw, dead ? Math.PI / 2 : 0, 'YXZ');
    agent.body.material = dead ? this.agentDeadMat : selected ? this.agentSelectedMat : this.agentMat;
    agent.ring.position.set(pose.x, pose.floor + 0.02, pose.z);
    // held agents (Hold, or waiting at a hold point) get an amber ring, else the selection's or subgroup's colour
    const subgroup = this.groups.get(unit.id) ?? 0;
    const ringMat = agent.ring.material as THREE.MeshBasicMaterial;
    ringMat.color.setHex(unit.hold ? HOLD : selected ? ACCENT : SUBGROUP_HEX[subgroup]);
    ringMat.opacity = selected || unit.hold ? 1 : subgroup ? 0.9 : 0.55;
    if (dead) return;
    // agents always show their health and ammo: the player manages them
    this.marks.over(pose.x, pose.floor + (animated ? LIVE_MARKS_LIFT : 0), pose.z).health(unit.hp / unit.maxHp, selected, unit.cover);
    if (unit.weapon >= 0) this.marks.ammo(unit);
    if (unit.supp >= PINNED_SHOWS_AT || unit.dazed > 0) this.marks.pinned(unit.supp, unit.dazed > 0);
  }

  private drawInCrowd(unit: Unit, pose: UnitPose, animated: boolean): void {
    const look = LOOKS[unit.kind];
    const crowd = this.crowds[unit.kind];
    if (!look || !crowd) return;
    const dead = unit.hp <= 0;
    if (animated) {
      if (!dead && look.marks) this.crowdMarks(unit, pose.x, pose.floor + LIVE_MARKS_LIFT, pose.z);
      return;
    }
    scratch.quat.setFromEuler(scratch.euler.set(0, pose.yaw, dead ? Math.PI / 2 : 0, 'YXZ'));
    crowd.add(scratch.matrix.compose(scratch.pos.set(pose.x, pose.floor + (dead ? look.lyingLift : 0), pose.z), scratch.quat, UNIT_SCALE), look.colour(unit, this.view.world));
    if (dead || !look.marks) return;
    this.crowdMarks(unit, pose.x, pose.floor, pose.z);
  }

  /** A fighter's marks over (x, y, z): only when something is happening to it. */
  private crowdMarks(unit: Unit, x: number, y: number, z: number): void {
    // others show a health bar only when something is happening to them, to keep crowds readable
    const pinned = unit.supp >= PINNED_SHOWS_AT || unit.dazed > 0;
    this.marks.over(x, y, z);
    if (unit.hp < unit.maxHp || unit.cover || pinned) this.marks.health(unit.hp / unit.maxHp, false, unit.cover);
    if (pinned) this.marks.pinned(unit.supp, unit.dazed > 0);
    const suspicion = unit.kind === HOSTILE ? suspicionOf(unit, this.view.world) : 0;
    if (suspicion > 0) this.marks.suspicion(suspicion);
  }
}
