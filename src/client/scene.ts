// SPDX-License-Identifier: Apache-2.0
// The 3D view of the city. It reads the sim's state and never writes it.
//
// This file only wires the view together: it owns the renderer, the lights and the state
// every part reads (ViewState), and hands each job to a part in ./view/:
//   ground and fog overlay, buildings, stairs and walkways, cars, raised rail and expressway,
//   people (with their overhead marks and routes), gunfire, grenades and smoke, weapons on the ground,
//   map markers, order previews.
// The rest of the game talks to the view through the methods here, so the parts can change
// without touching the interface code.
//
// Units: sim millimetres become scene metres, and sim (x, y) becomes scene (x, z).

import * as THREE from 'three';
import { FIX_DEVICE, type World } from '../sim/index.ts';
import { FOG_MODES, hidesUnexplored, type FogMode } from './visibility.ts';
import { Buildings } from './view/buildings.ts';
import { Cars } from './view/cars.ts';
import { FixtureView } from './view/fixtures.ts';
import { LassoFx } from './view/lassoFx.ts';
import { Ground } from './view/ground.ts';
import { DroppedWeapons } from './view/drops.ts';
import { disposeTree, type ViewState } from './view/kit.ts';
import { MapMarkers } from './view/mapMarkers.ts';
import { ThrowAim } from './view/throwAim.ts';
import { OrderPreview, type DutyRing, type MovePreview } from './view/orderPreview.ts';
import { Routes } from './view/routes.ts';
import type { Panorama, PanoramaView } from './view/panorama.ts';
import { Lighting, type LightingMode, type SunSettings } from './view/lighting.ts';
import { Gunfire } from './view/shots.ts';
import { GrenadeView, type RingPreview, type TripPreview } from './view/grenades.ts';
import { Stairs } from './view/stairs.ts';
import { RaisedTransit } from './view/transit.ts';
import { UnitFigures } from './view/units.ts';
import type { RecordedFrame } from './motionRecorder.ts';

/** Find buildings in the camera's way every this many frames: it tests every building against every agent. */
const SEE_THROUGH_EVERY_FRAMES = 3;

export class Scene {
  scene = new THREE.Scene();
  renderer: THREE.WebGLRenderer;
  /** Fade buildings that hide the squad or a fight from the camera. */
  xray = true;
  private view: ViewState;
  /** Everything built from the map, cleared whole when a new world is set. */
  private mapGroup = new THREE.Group();
  private ground = new Ground();
  private buildings: Buildings;
  private stairs = new Stairs();
  private cars: Cars;
  private fixtures: FixtureView;
  private lasso: LassoFx;
  private transit: RaisedTransit;
  private figures: UnitFigures;
  private routes: Routes;
  private gunfire: Gunfire;
  private grenades: GrenadeView;
  private drops: DroppedWeapons;
  private markers: MapMarkers;
  private aim: ThrowAim;
  private orders: OrderPreview;
  /** Vision version and fog mode the fog was last drawn for. */
  private fogDrawnFor = -1;
  /** Fog mode the buildings were last drawn for: switching mode shows them at once, without fading. */
  private fogModeDrawn: FogMode | '' = '';
  private frame = 0;
  private lighting: Lighting;
  private lastFrameTime = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.lighting = new Lighting(this.scene, this.renderer);
    this.scene.add(this.mapGroup);
    this.view = {
      scene: this.scene,
      world: undefined as unknown as World,
      fogMode: 'intel',
      cameraQuat: new THREE.Quaternion(),
      cameraRight: new THREE.Vector3(1, 0, 0),
      cameraUp: new THREE.Vector3(0, 1, 0),
    };
    this.buildings = new Buildings(this.view);
    this.cars = new Cars(this.view);
    this.fixtures = new FixtureView(this.view, (cells) => this.buildings.scorch(cells));
    this.transit = new RaisedTransit(this.view);
    this.figures = new UnitFigures(this.view);
    this.routes = new Routes(this.view);
    this.gunfire = new Gunfire(this.view);
    // flashes and tracers leave the end of each figure's drawn gun
    this.gunfire.muzzleOf = (id) => this.figures.live.muzzleOf(id);
    this.grenades = new GrenadeView(this.view);
    this.lasso = new LassoFx(this.view);
    this.drops = new DroppedWeapons(this.view);
    this.markers = new MapMarkers(this.view);
    this.aim = new ThrowAim(this.view);
    this.orders = new OrderPreview(this.view);
  }

  get fogMode(): FogMode {
    return this.view.fogMode;
  }
  set fogMode(mode: FogMode) {
    this.view.fogMode = mode;
  }

  /** Agent id to subgroup number, shown as the colour of the ring under them. */
  get groups(): Map<number, number> {
    return this.figures.groups;
  }
  set groups(groups: Map<number, number>) {
    this.figures.groups = groups;
  }

  /** Weapons on the ground drawn this frame. */
  get droppedWeaponsShown(): number {
    return this.drops.shownCount;
  }

  /** Is the building at (x, z) metres faded to see through? (Buildings.seeThroughAt) */
  seeThroughAt(x: number, z: number): boolean {
    return this.buildings.seeThroughAt(x, z);
  }

  /** Buildings drawn as see-through ghosts right now. */
  get ghostCount(): number {
    return this.buildings.ghostCount;
  }

  /** Build everything for a new world. */
  setWorld(world: World): void {
    this.view.world = world;
    for (const child of [...this.mapGroup.children]) {
      this.mapGroup.remove(child);
      disposeTree(child);
    }
    const map = world.map;
    this.ground.build(map, this.mapGroup);
    // parked cars and devices are blocked tiles in the sim, but they are drawn as themselves, not buildings
    const carTiles = new Set<number>();
    for (const car of world.vehicles) for (const tile of car.cells) carTiles.add(tile);
    for (const fixture of world.fixtures) if (fixture.kind === FIX_DEVICE) for (const tile of fixture.cells) carTiles.add(tile);
    this.buildings.build(map, carTiles, this.mapGroup);
    this.fixtures.build(this.mapGroup);
    this.stairs.build(map, this.mapGroup);
    this.cars.build(this.mapGroup);
    this.transit.build(map, this.mapGroup);
    this.fogDrawnFor = -1;
    this.updateFog();
    this.rebuildUnits();
  }

  /** Draw the nearest living people as the animation lab's figures (experiment). */
  set animatedFigures(on: boolean) {
    this.figures.animated = on;
  }

  /** The last 10 seconds of the animated figures (the Record button). */
  get recordedMotion(): RecordedFrame[] {
    return this.figures.live.recorder.kept();
  }

  /** Read the lab's saved settings again for the animated figures. */
  reloadFigureTune(): void {
    this.figures.live.reloadTune();
    this.grenades.reloadTune();
    this.gunfire.reloadTune();
  }

  /** Call when agents join or leave the squad. */
  rebuildUnits(): void {
    this.figures.rebuild();
  }

  /** Redraw the fog, buildings and stairs when the squad's vision or the fog mode changed. */
  updateFog(): void {
    const world = this.view.world;
    const mode = this.view.fogMode;
    const hideUnseen = hidesUnexplored(mode);
    // with nothing hidden, vision changes don't change the picture: only a mode switch does
    const key = hideUnseen ? world.vision.version * 4 + FOG_MODES.indexOf(mode) : -2 - FOG_MODES.indexOf(mode);
    if (key === this.fogDrawnFor) return;
    this.fogDrawnFor = key;
    const dim = mode === 'full';
    this.ground.drawFog(world.map, world.vision, hideUnseen, dim);
    this.buildings.applyFog(hideUnseen, dim, mode === this.fogModeDrawn);
    this.fogModeDrawn = mode;
    this.stairs.applyFog(world.vision.vis, world.vision.seen, hideUnseen);
  }

  /** Show a proximity mine's ring being dragged out (null to clear it). */
  setRingPreview(preview: RingPreview | null): void {
    this.grenades.ringPreview = preview;
  }

  /** Show a tripwire mine being dragged out (null to clear it). */
  setTripPreview(preview: TripPreview | null): void {
    this.grenades.tripPreview = preview;
  }

  /**
   * Draw people, routes, gunfire, grenades and smoke, weapons on the ground and map markers for this frame. prev holds each unit's
   * [x, y] from the previous tick; alpha (0..1) is how far we are towards the current one.
   * planAll (while paused): every agent's route, waypoints and destination show, not only
   * the selection's.
   */
  syncUnits(prev: Float64Array, alpha: number, selected: Set<number>, showPaths: boolean, planAll = false, animDt = 0, focusX = 0, focusZ = 0): void {
    this.figures.sync(prev, alpha, selected, animDt, focusX, focusZ);
    this.routes.sync(prev, alpha, selected, showPaths, planAll);
    this.gunfire.sync();
    this.grenades.sync(alpha);
    this.lasso.sync(alpha);
    this.drops.sync();
    this.markers.sync(prev, alpha);
    this.fixtures.sync();
  }

  /** Aiming the armed grenade or sticky bomb (game.throwArmed, 0 for none): a dashed line from
   *  the agent who would throw it to a ring at the pointer's point (scene metres, null for
   *  none), the ring stopping at the furthest that kind can be thrown. */
  syncThrowAim(prev: Float64Array, alpha: number, selected: Set<number>, armed: number, pointer: THREE.Vector3 | null): void {
    this.aim.sync(prev, alpha, selected, armed, pointer);
  }

  /** Trains and expressway cars for this frame. */
  syncTransit(alpha: number, selected: Set<number>): void {
    this.transit.sync(alpha, selected);
  }


  /** Street cars for this frame; prev holds each car's [x, y] from the previous tick. */
  syncVehicles(prev: Float64Array, alpha: number, selected: Set<number>): void {
    this.cars.sync(prev, alpha, selected, this.mapGroup);
  }

  /** Rings for the selected agents' location orders, and one being dragged out. */
  updateDuties(selected: Set<number>, preview: DutyRing | null = null): void {
    this.orders.showDuties(selected, preview);
  }

  /** Incident rings; call when incidents or vision change. */
  updateIncidents(): void {
    this.markers.syncIncidents();
  }

  /** Where each agent of a planned move will stand, and its facing arrow; null hides it. */
  setPreview(preview: MovePreview | null, showArrow: boolean): void {
    this.orders.show(preview, showArrow);
  }

  /** A ring that pops where the player tapped (scene metres). */
  flashMarker(x: number, z: number): void {
    this.orders.popTapRing(x, z);
  }

  /** Tracers: one every `every` rounds a gun fires, 0 for none. */
  set tracerEvery(every: number) {
    this.gunfire.tracerEvery = every;
  }

  /** Light the city: the Lighting setting (day, dusk or night) and the Sun settings. */
  setLighting(mode: LightingMode, sun: SunSettings): void {
    this.lighting.set(mode, sun);
  }

  /** Fly tracers on by this much game time (s; 0 while paused). */
  flyTracers(gameDt: number): void {
    this.gunfire.flyTracers(gameDt);
  }

  render(camera: THREE.Camera, dt: number, time: number): void {
    const view = this.view;
    view.cameraQuat.copy(camera.quaternion);
    view.cameraRight.set(1, 0, 0).applyQuaternion(view.cameraQuat);
    view.cameraUp.set(0, 1, 0).applyQuaternion(view.cameraQuat);
    this.gunfire.animate(dt);
    this.grenades.animate(dt);
    this.orders.animate(dt);
    this.markers.animate(time);
    if (this.frame++ % SEE_THROUGH_EVERY_FRAMES === 0) {
      this.buildings.findBuildingsInTheWay(camera, this.xray);
      this.ground.keepInView(this.buildings.keepInView);
    }
    this.transit.showDecks();
    // building fades run on wall-clock time: dt can be zero while paused, and fades should still finish
    const now = performance.now();
    this.buildings.fade(this.lastFrameTime ? Math.min(0.1, (now - this.lastFrameTime) / 1000) : 0);
    this.lastFrameTime = now;
    this.lighting.follow(camera);
    this.renderer.render(this.scene, camera);
  }

  resize(width: number, height: number): void {
    this.renderer.setSize(width, height, false);
  }

  /** Draw the scene again from `camera` into a box of the screen (CSS px from
   *  the top left), over the main view; the shadows drawn for the main view are kept.
   *  It is drawn as seen from the street: nothing is faded or cut away to keep
   *  the squad in the overhead camera's view. */
  /** Draw the scene from someone's eyes into a box on screen (CSS px from the top left):
   *  buildings whole (not faded or cut away for the overhead camera), as a panorama
   *  as wide as `view.across` (./view/panorama.ts). */
  renderInset(panorama: Panorama, view: PanoramaView, left: number, top: number, width: number, height: number): void {
    const renderer = this.renderer;
    this.buildings.solidView(true);
    this.ground.keepInView([]);
    const size = renderer.getSize(this.insetSize);
    const bottom = size.y - top - height;
    const shadows = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    panorama.draw(renderer, this.scene, view, left, bottom, width, height);
    renderer.setViewport(0, 0, size.x, size.y);
    renderer.shadowMap.autoUpdate = shadows;
    this.buildings.solidView(false);
    this.ground.keepInView(this.buildings.keepInView);
  }

  private insetSize = new THREE.Vector2();
}
