// SPDX-License-Identifier: Apache-2.0
// The animation lab: a full-screen experiment, apart from the game, with five
// stick figures each doing one thing (walking, running, climbing stairs,
// climbing a ladder, shooting and reloading) and sliders for the springs, IK
// limits and gait, so we can see how far simple procedural animation gets.
// It has its own renderer and loop; the game is paused and not drawn while
// it is open, and nothing here touches the sim.

import * as THREE from 'three';
import { AIM_SLIDERS } from './aimStation.ts';
import { CameraRig } from '../camera.ts';
import { wheelCamera } from '../wheelCamera.ts';
import { game } from '../state.ts';
import { LAB_GUNS, labGun } from './labWeapons.ts';
import { makeStations } from './allStations.ts';
import { freshTune, heldGun, type LabTune, type Station } from './stations.ts';
import { WORKINGS_KEY } from './workings.ts';
import { loadTune, saveTune } from './savedTune.ts';
import { MotionRecorder, motionFile, saveMotion } from '../motionRecorder.ts';
import { TUNABLES, displayValue, rawValue, resetOne, setShown } from '../tuning.ts';
import { saveTuning } from '../settings.ts';
import { makeFitBar } from '../fitBar.ts';

interface Slider {
  label: string;
  hint: string;
  min: number;
  max: number;
  step: number;
  get(t: LabTune): number;
  set(t: LabTune, v: number): void;
  /** Put back the built-in value, for a slider that isn't one of the lab's
   *  own settings (a game tunable); lab settings reset from freshTune(). */
  reset?(): void;
}

const spring = (part: 'body' | 'hands', partLabel: string): Slider[] => [
  {
    label: `${partLabel} speed (Hz)`,
    hint: 'How fast it catches up with where it should be. Low is floaty, high is snappy.',
    min: 0.5,
    max: 12,
    step: 0.1,
    get: (t) => t[part].f,
    set: (t, v) => (t[part].f = v),
  },
  {
    label: `${partLabel} damping`,
    hint: 'Below 1 it overshoots and wobbles; 1 settles without overshoot; above 1 is sluggish.',
    min: 0.05,
    max: 2,
    step: 0.05,
    get: (t) => t[part].z,
    set: (t, v) => (t[part].z = v),
  },
  {
    label: `${partLabel} anticipation`,
    hint: 'Above 1 it leads the motion; below 0 it winds up the other way first.',
    min: -1,
    max: 3,
    step: 0.1,
    get: (t) => t[part].r,
    set: (t, v) => (t[part].r = v),
  },
];

type MoveKey = 'walk' | 'run' | 'stairs';

const num = (label: string, hint: string, min: number, max: number, step: number, get: (t: LabTune) => number, set: (t: LabTune, v: number) => void): Slider => ({ label, hint, min, max, step, get, set });

/** A slider on one of the game's own tunables (as in the Tuning panel, saved
 *  with it), so what the lab shows and what play does are one number. */
const gameNum = (id: string, label: string, hint: string, min: number, max: number, step: number): Slider => {
  const tunable = TUNABLES.find((t) => t.id === id);
  if (!tunable) throw new Error(`no tunable ${id}`);
  return {
    label,
    hint,
    min,
    max,
    step,
    get: () => displayValue(tunable, rawValue(tunable)),
    set: (_t, v) => {
      setShown(tunable, v);
      saveTuning();
    },
    reset: () => {
      resetOne(tunable);
      saveTuning();
    },
  };
};

/** A section of the standing figure with a length and two diameters. */
type SectionKey = 'torso' | 'neck' | 'upperArm' | 'forearm' | 'thigh' | 'shin' | 'foot';

/** The sliders for one walking or running figure. */
const move = (k: MoveKey): Slider[] => [
  num('Speed (m/s)', 'How fast it goes round the loop.', 0.2, 8, 0.1, (t) => t[k].speed, (t, v) => (t[k].speed = v)),
  num('Stride (m)', 'Length of one step.', 0.2, 2, 0.05, (t) => t[k].stride, (t, v) => (t[k].stride = v)),
  num('Time on the ground', 'Share of each stride a foot is planted. Above 0.5 walks (both feet down for a moment); below 0.5 runs (both feet off the ground).', 0.2, 0.8, 0.01, (t) => t[k].duty, (t, v) => (t[k].duty = v)),
  num('Foot lift (m)', 'How high the swinging foot is carried; the heel kick and the pass under the body scale from it.', 0, 0.4, 0.01, (t) => t[k].lift, (t, v) => (t[k].lift = v)),
  num('Heel kick', 'How high the heel comes up behind just after the foot leaves the ground: 0 lifts straight up, 1 is a runner\'s kick.', 0, 2, 0.05, (t) => t[k].kick, (t, v) => (t[k].kick = v)),
  num('Foot loop', 'How far the foot circles back behind the hips as the heel comes up, before coming through (1 = as designed; 0 comes straight forward under an arch).', 0, 3, 0.05, (t) => t[k].footLoop, (t, v) => (t[k].footLoop = v)),
  num('Hips forward (m)', 'How far ahead of the middle of each foot\'s time on the ground the hips are carried: feet land this much closer.', -0.2, 0.3, 0.01, (t) => t[k].hipLead, (t, v) => (t[k].hipLead = v)),
  num('Foot reach', 'How far the foot reaches past its landing spot before coming down, as a share of a step.', 0, 0.5, 0.01, (t) => t[k].reach, (t, v) => (t[k].reach = v)),
  num('Knee bend (m)', 'How far the hips sit below standing, bending the knees.', 0, 0.3, 0.01, (t) => t[k].crouch, (t, v) => (t[k].crouch = v)),
  num('Hip bob (m)', 'How far the hips rise and fall each step.', 0, 0.15, 0.005, (t) => t[k].bob, (t, v) => (t[k].bob = v)),
  num('Lean', 'Torso lean forward with speed, and the tilt into bends (1 = as designed).', 0, 3, 0.05, (t) => t[k].lean, (t, v) => (t[k].lean = v)),
  num('Arm swing', 'How far the arms swing against the legs (1 = as designed).', 0, 3, 0.05, (t) => t[k].armSwing, (t, v) => (t[k].armSwing = v)),
  num('Arm loop', 'How far the hands go round a loop instead of straight forward and back (1 = as designed).', 0, 3, 0.05, (t) => t[k].armLoop, (t, v) => (t[k].armLoop = v)),
];

/** The sliders for one section of the standing figure: its length and its
 *  diameter at each end. */
const section = (name: string, key: SectionKey, from: string, to: string, longest: number, widest: number): Slider[] => [
  num(`${name} length (m)`, `Length of the ${name.toLowerCase()}, ${from} to ${to}.`, 0.05, longest, 0.01, (t) => t.shape[key].length, (t, v) => (t.shape[key].length = v)),
  num(`${name} at ${from} (cm)`, `Diameter of the ${name.toLowerCase()} where it starts, at the ${from}.`, 1, widest, 0.5, (t) => t.shape[key].start, (t, v) => (t.shape[key].start = v)),
  num(`${name} at ${to} (cm)`, `Diameter of the ${name.toLowerCase()} where it ends, at the ${to}.`, 1, widest, 0.5, (t) => t.shape[key].end, (t, v) => (t.shape[key].end = v)),
];

/** The panel's groups, in order: what every figure shares, then one per animation. */
const GROUPS: { title: string; station?: string; sliders: Slider[] }[] = [
  {
    title: 'All figures',
    sliders: [
      ...spring('body', 'Body'),
      ...spring('hands', 'Hands'),
      num('Knee bend limit (°)', 'The furthest a knee may fold.', 60, 170, 1, (t) => t.kneeLimit, (t, v) => (t.kneeLimit = v)),
      num('Elbow bend limit (°)', 'The furthest an elbow may fold.', 60, 170, 1, (t) => t.elbowLimit, (t, v) => (t.elbowLimit = v)),
      num('Time scale', 'Slow motion below 1.', 0.05, 2, 0.05, (t) => t.timeScale, (t, v) => (t.timeScale = v)),
    ],
  },
  { title: 'Walk', station: 'Walk', sliders: move('walk') },
  { title: 'Run', station: 'Run', sliders: move('run') },
  { title: 'Stairs', station: 'Stairs', sliders: move('stairs') },
  {
    title: 'Ladder',
    station: 'Ladder',
    sliders: [
      num('Climb speed', 'Climbing moves per second; each lifts one hand and the opposite foot two rungs.', 0.2, 3, 0.05, (t) => t.ladder.speed, (t, v) => (t.ladder.speed = v)),
      num('Lean', 'Torso lean in toward the ladder (1 = as designed).', 0, 3, 0.05, (t) => t.ladder.lean, (t, v) => (t.ladder.lean = v)),
    ],
  },
  {
    title: 'Shoot and reload',
    station: 'Shoot and reload',
    sliders: [
      num('Rate of fire', 'Shots a minute while the trigger is held, or as fast as the shooter works the action and fires again (the gap between shots is 60 / this). A self-loading action cycles within the gap; a bolt or pump is worked by hand in it.', 10, 1500, 5, (t) => heldGun(t).rate, (t, v) => (heldGun(t).rate = v)),
      num('Burst', 'Shots fired before the reload, up to a magazine.', 1, 30, 1, (t) => heldGun(t).burst, (t, v) => (heldGun(t).burst = v)),
      num('Push back', 'Each shot\'s push straight back along the barrel (m/s): a long gun moves shoulder and gun together, a pistol the hands.', 0, 8, 0.05, (t) => heldGun(t).kickBack, (t, v) => (heldGun(t).kickBack = v)),
      num('Muzzle rise', 'How far each shot tips the muzzle up (degrees at the peak).', 0, 30, 0.5, (t) => heldGun(t).muzzleRise, (t, v) => (heldGun(t).muzzleRise = v)),
      num('Climb', 'Degrees each shot after the first adds to the aim through a burst, coming back down after it: the muzzle walking up under fast fire.', 0, 3, 0.05, (t) => heldGun(t).climb, (t, v) => (heldGun(t).climb = v)),
      num('Lean', 'Torso lean into the gun (1 = as designed), the same for every gun.', 0, 5, 0.05, (t) => t.shoot.lean, (t, v) => (t.shoot.lean = v)),
      num('Spread', 'The farthest a shot strays from where the barrel points (degrees). Holes on the post fade out by 10 seconds.', 0, 10, 0.1, (t) => heldGun(t).spread, (t, v) => (heldGun(t).spread = v)),
    ],
  },
  {
    // the game's own settings (AIM, also under Tuning > Everyone > Aiming): changing them here changes play
    title: 'Aim while moving (lab and game)',
    station: 'Aim while moving',
    sliders: [
      num('Chest twist', 'Furthest (degrees) the chest turns off the hips toward the gun. Aimed further round than this from the way it goes, the hips turn too and the figure sidesteps; within it, it runs at full speed.', 20, 120, 1, () => AIM_SLIDERS.twistFree.get(), (_t, v) => AIM_SLIDERS.twistFree.set(v)),
      num('Backpedal from', 'Aimed this far (degrees) or more off the way it goes, it backpedals facing the gun at the backpedal speed; between the chest twist and this it slows evenly.', 60, 180, 1, () => AIM_SLIDERS.twistBack.get(), (_t, v) => AIM_SLIDERS.twistBack.set(v)),
      num('Backpedal speed', 'How fast (m/s) it goes backwards with the gun aimed behind it.', 0.4, 4.4, 0.1, () => AIM_SLIDERS.backpedal.get(), (_t, v) => AIM_SLIDERS.backpedal.set(v)),
    ],
  },
  {
    // no station of its own: the shooter fires these, and the game draws them the same way
    title: 'Tracers (every gun, lab and game)',
    sliders: [
      num('Speed (% of real)', 'Share of each gun\'s own bullet speed (Tuning > Weapons > Bullet speed) a tracer is drawn flying at; real rounds are too fast to follow on screen. At 25% a rifle round flies at 212 m/s, a pistol\'s at 90.', 1, 100, 1, (t) => t.tracer.speed, (t, v) => (t.tracer.speed = v)),
      num('Tail length (m)', 'The fading tail behind the round, as the eye keeps seeing a bright point for a moment after it has moved on. After the round lands the tail fades into the landing point.', 0, 20, 0.1, (t) => t.tracer.tail, (t, v) => (t.tracer.tail = v)),
      num('Afterglow (s)', 'Once the round lands, how long its tail takes to fade out where it is, as the eye keeps an afterimage of a bright streak. Keeps a short, fast shot visible: at 25% a rifle round crosses 4 m in about one frame.', 0, 1, 0.01, (t) => t.tracer.afterglow, (t, v) => (t.tracer.afterglow = v)),
      num('Tail drop-off', 'How quickly the tail dims from the round back: 1 dims evenly along it; higher keeps only the part near the round bright.', 0.2, 6, 0.1, (t) => t.tracer.fade, (t, v) => (t.tracer.fade = v)),
      num('Brightness', 'Of the round and its tail (1 = as designed).', 0, 3, 0.05, (t) => t.tracer.brightness, (t, v) => (t.tracer.brightness = v)),
      num('Round size (m)', 'How big the glowing round is drawn across.', 0, 1, 0.01, (t) => t.tracer.size, (t, v) => (t.tracer.size = v)),
      num('Light', 'Brightness of the red light the round casts on the ground and walls (0: none). In play the first 8 tracers in flight carry one.', 0, 30, 0.5, (t) => t.tracer.glow, (t, v) => (t.tracer.glow = v)),
      num('Light reach (m)', 'How far the round\'s light reaches.', 0.5, 15, 0.1, (t) => t.tracer.reach, (t, v) => (t.tracer.reach = v)),
      num('Shot line (%)', 'Brightness of the faint line drawn for every shot, tracer or not, against full. 0 draws none.', 0, 100, 1, (t) => t.tracer.line, (t, v) => (t.tracer.line = v)),
    ],
  },
  {
    title: 'Corners',
    station: 'Corners',
    sliders: [
      gameNum('TURNS.lookAhead', 'Turn starts (s ahead)', 'How long before a corner, at the Run speed, the turn starts. This is the game\'s own setting (Tuning: Everyone, Movement): people in play round their route corners by it too. Speed and stride come from Run.', 0, 1.5, 0.05),
      gameNum('TURNS.max', 'Most reach (m)', 'The furthest before a corner the turn can start, however fast. The game\'s own setting, as above. Never more than half of either side.', 0, 3, 0.05),
      gameNum('TURNS.shrink', 'Tight-turn shrink (%)', 'For a turn past a right angle, how much the reach shrinks toward a sharp pivot: 100 shrinks it to nothing at an about-turn (reach times 1 + cos of the turn), 0 rounds every corner as wide. The game\'s own setting, as above.', 0, 100, 5),
      num('Outside foot out (m)', 'How much wider the foot on the outside of a turn is set down, to push off into it. Full on a turn of half a g sideways, less on gentler ones.', 0, 0.3, 0.01, (t) => t.corners.plant, (t, v) => (t.corners.plant = v)),
      num('Lean from (m/s)', 'Below this speed the body doesn\'t tip into a bend at all, so a walk round a corner stays upright. Walk is 1.4 m/s, run 4.2. In play too.', 0, 6, 0.1, (t) => t.corners.leanFrom, (t, v) => (t.corners.leanFrom = v)),
      num('Full lean at (m/s)', 'From this speed the tip into a bend is full; between Lean from and this it blends in smoothly. In play too.', 0, 8, 0.1, (t) => t.corners.leanFull, (t, v) => (t.corners.leanFull = v)),
      gameNum('TURNS.pivotOver', 'Pivot corners over (°)', 'A corner turning further than this is not rounded: here the runner brakes into it and pivots as at the shuttle\'s ends (with the Shuttle run\'s pivot settings), if Run\'s speed is over the shuttle\'s Pivot above; in play people go to the corner and turn there. The game\'s own setting, as above. The triangle turns 80°, 130° and 150°.', 90, 180, 5),
    ],
  },
  {
    title: 'Shuttle run',
    station: 'Shuttle run',
    sliders: [
      num('Line length (m)', 'Distance between the two ends.', 3, 14, 0.5, (t) => t.shuttle.length, (t, v) => (t.shuttle.length = v)),
      num('Top speed (m/s)', 'How fast it goes along the line. The gait blends from the Walk settings at Walk\'s speed to the Run settings at Run\'s.', 0.8, 8, 0.1, (t) => t.shuttle.top, (t, v) => (t.shuttle.top = v)),
      num('Pivot above (m/s)', 'Faster than this, it turns round with a pivot; slower, it stops and steps round on the spot. The same speed decides whether sharp corners on the Corners loop are pivots.', 0.5, 6, 0.1, (t) => t.shuttle.pivotAbove, (t, v) => (t.shuttle.pivotAbove = v)),
      num('Catch from (m/s)', 'The speed the pivot starts at: braking down to this, the body starts to turn and the foot on the ground catches it while the other steps out. Higher starts the turn sooner.', 1, 8, 0.1, (t) => t.shuttle.catchFrom, (t, v) => (t.shuttle.catchFrom = v)),
      num('Speed-up distance (m)', 'How far it takes to reach Run\'s speed from a stand (a lower top speed is reached sooner, at the same rate).', 0.5, 8, 0.1, (t) => t.shuttle.accel, (t, v) => (t.shuttle.accel = v)),
      num('Braking distance (m)', 'How far it takes to stop from Run\'s speed, at the same rate from any speed. Braking ends where the pivot\'s catch starts.', 0.5, 8, 0.1, (t) => t.shuttle.brake, (t, v) => (t.shuttle.brake = v)),
      num('Pivot time (s)', 'How long the turn round takes: catching on the planted foot while the other steps out, then turning on both feet. A fast catch takes longer, so it never brakes harder than 8 m/s².', 0.2, 2, 0.05, (t) => t.shuttle.pivot, (t, v) => (t.shuttle.pivot = v)),
      num('Step out (m)', 'How far behind the catching foot, along the way out, the other foot lands, with the body half turned, before it turns the rest of the way. Never so far that the back leg straightens: it lands closer if it would, so the knee stays bent to push off.', 0.3, 1.4, 0.05, (t) => t.shuttle.stepOut, (t, v) => (t.shuttle.stepOut = v)),
      num('Squat (m)', 'How much lower the hips sit while braking and pivoting, on top of Run\'s knee bend.', 0, 0.35, 0.01, (t) => t.shuttle.squat, (t, v) => (t.shuttle.squat = v)),
      num('Lean', 'Lean into the turn: to the side as the body turns side-on in the catch, then forward into the way out to push off (1 = as designed). Braking leans back only a little.', 0, 3, 0.05, (t) => t.shuttle.lean, (t, v) => (t.shuttle.lean = v)),
      num('Ease out (s)', 'How long the lean and low stance the pivot ends in take to ease away as it runs off, here and at the Corners loop\'s pivots, so the body rises and straightens gradually instead of snapping upright.', 0.1, 2, 0.05, (t) => t.shuttle.ease, (t, v) => (t.shuttle.ease = v)),
    ],
  },
  {
    title: 'Grenade',
    station: 'Grenade',
    sliders: [
      num('Throw speed (m/s)', 'How fast it leaves the hand. Lab only: the game\'s throws keep their own range and flight time.', 3, 20, 0.5, (t) => t.grenade.speed, (t, v) => (t.grenade.speed = v)),
      num('Throw angle (°)', 'Above level as it leaves the hand. Lab only.', 0, 70, 1, (t) => t.grenade.angle, (t, v) => (t.grenade.angle = v)),
      num('Bounce energy kept (%)', 'Share of its up-and-down energy each bounce gives back: each bounce rises this share of the height it fell from. 0 lands dead; it stops bouncing once a bounce would be under 2 cm. Also how grenades bounce in play.', 0, 80, 1, (t) => t.grenade.energy, (t, v) => (t.grenade.energy = v)),
      num('Speed kept per bounce (%)', 'Share of its speed along the ground each bounce keeps; the rest is lost to the scuff on the ground. Also how grenades bounce in play.', 0, 100, 1, (t) => t.grenade.keep, (t, v) => (t.grenade.keep = v)),
      num('Rolling slow-down (m/s²)', 'How fast it slows once rolling: higher stops it sooner.', 0.5, 15, 0.1, (t) => t.grenade.drag, (t, v) => (t.grenade.drag = v)),
    ],
  },
  {
    title: 'Body shape',
    station: 'Body shape',
    sliders: [
      ...section('Torso', 'torso', 'pelvis', 'neck', 1, 50),
      ...section('Neck', 'neck', 'shoulders', 'head', 0.5, 25),
      num('Shoulder width (m)', 'Distance between the shoulder joints.', 0.15, 0.7, 0.01, (t) => t.shape.shoulders.width, (t, v) => (t.shape.shoulders.width = v)),
      num('Shoulder bar (cm)', 'Thickness of the bar across the shoulders.', 1, 25, 0.5, (t) => t.shape.shoulders.diameter, (t, v) => (t.shape.shoulders.diameter = v)),
      num('Hip width (m)', 'Distance between the hip joints; the feet stand this far apart.', 0.1, 0.5, 0.01, (t) => t.shape.hips.width, (t, v) => (t.shape.hips.width = v)),
      num('Hip bar (cm)', 'Thickness of the bar across the hips.', 1, 30, 0.5, (t) => t.shape.hips.diameter, (t, v) => (t.shape.hips.diameter = v)),
      ...section('Upper arm', 'upperArm', 'shoulder', 'elbow', 0.6, 20),
      ...section('Forearm', 'forearm', 'elbow', 'wrist', 0.6, 20),
      ...section('Thigh', 'thigh', 'hip', 'knee', 0.8, 30),
      ...section('Shin', 'shin', 'knee', 'ankle', 0.8, 25),
      ...section('Foot', 'foot', 'ankle', 'toes', 0.35, 15),
      num('Head width (cm)', 'Width and depth of the head.', 8, 40, 0.5, (t) => t.shape.head.width, (t, v) => (t.shape.head.width = v)),
      num('Head height (cm)', 'Height of the head.', 8, 45, 0.5, (t) => t.shape.head.height, (t, v) => (t.shape.head.height = v)),
    ],
  },
];

const STYLE = `
#animLab { position: fixed; inset: 0; z-index: 30; background: #16171b; color: #d8dbe0; font: 13px system-ui, sans-serif; }
#animLab canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; touch-action: none; }
#animLab .labels div { position: absolute; transform: translate(-50%, -100%); pointer-events: none; font-size: 12px; color: #9aa0aa; white-space: nowrap; }
#animLab .bar { position: absolute; left: 8px; top: 8px; right: 8px; display: flex; flex-wrap: nowrap; gap: 6px; pointer-events: none; }
#animLab .bar > *, #animLab .fitMenu { pointer-events: auto; }
#animLab .bar > * { flex: 0 0 auto; }
#animLab button { background: #2a2c32; color: inherit; border: 1px solid #3a3d44; border-radius: 8px; padding: 6px 10px; font: inherit; cursor: pointer; }
#animLab select.views { background: #2a2c32; color: inherit; border: 1px solid #3a3d44; border-radius: 8px; padding: 6px 8px; font: inherit; cursor: pointer; }
#animLab button.on { border-color: #6aa2ff; }
#animLab .panel { position: absolute; right: 8px; top: 52px; bottom: 8px; width: 280px; overflow: auto; background: rgba(30,31,36,.92); border: 1px solid #3a3d44; border-radius: 12px; padding: 10px 12px; }
#animLab .panel.hide { display: none; }
#animLab .panel details { border-bottom: 1px solid #3a3d44; padding: 6px 0; }
#animLab .panel summary { cursor: pointer; font-weight: 600; padding: 2px 0 6px; }
#animLab .panel details > button { margin: 0 0 6px; }
#animLab .row { margin: 0 0 10px; }
#animLab .row label { display: flex; justify-content: space-between; }
#animLab .row input { width: 100%; }
#animLab .row p { margin: 2px 0 0; font-size: 11px; color: #8a909a; }
#animLab .key { position: absolute; left: 8px; bottom: 8px; max-width: 330px; background: rgba(30,31,36,.92); border: 1px solid #3a3d44; border-radius: 12px; padding: 8px 10px; font-size: 12px; pointer-events: none; }
#animLab .key div { display: flex; gap: 8px; align-items: baseline; margin: 2px 0; }
#animLab .key span { flex: 0 0 auto; width: 14px; height: 4px; border-radius: 2px; transform: translateY(-2px); }
@media (max-width: 640px) { #animLab .key { bottom: auto; top: 96px; max-width: 60%; } }
@media (max-width: 640px) { #animLab .panel { left: 8px; width: auto; top: auto; height: 45%; } }
`;

let close: (() => void) | null = null;

/** How the lab hooks into the game's view switching: `picker` fills the
 *  lab's own copy of the view picker (the lab covers the game's top bar),
 *  and `closed` is told when the lab closes. */
export interface LabHooks {
  picker?: (select: HTMLSelectElement) => void;
  closed?: () => void;
}

/** Close the lab if it is open. */
export function closeAnimLab(): void {
  close?.();
}

/** Open the lab over the game. Does nothing if it is already open. */
export function openAnimLab(hooks: LabHooks = {}): void {
  if (close) return;
  const wasPaused = game.paused;
  game.lab = true;
  game.paused = true;
  const tune = loadTune();
  const save = (): void => saveTune(tune);

  const root = document.createElement('div');
  root.id = 'animLab';
  const style = document.createElement('style');
  style.textContent = STYLE;
  root.appendChild(style);
  const canvas = document.createElement('canvas');
  root.appendChild(canvas);
  const labels = document.createElement('div');
  labels.className = 'labels';
  root.appendChild(labels);
  const bar = document.createElement('div');
  bar.className = 'bar';
  root.appendChild(bar);
  const panel = document.createElement('div');
  panel.className = 'panel';
  root.appendChild(panel);
  document.body.appendChild(root);

  // scene
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x16171b);
  // the same camera rig and controls as the game view, allowed closer in
  const rig = new CameraRig(-1.5, 0);
  rig.bounds = { minX: -18, maxX: 14, minZ: -11, maxZ: 11 };
  rig.minDist = 1.5;
  rig.maxDist = 60;
  // low enough to watch the legs from the side
  rig.minPitch = (3 * Math.PI) / 180;
  rig.persp.near = 0.05;
  rig.target.dist = rig.current.dist = 32;
  rig.target.yaw = rig.current.yaw = 0.35;
  rig.target.pitch = rig.current.pitch = (30 * Math.PI) / 180;
  const stopCamera = cameraInput(rig, canvas);
  scene.add(new THREE.HemisphereLight(0xdfe6f0, 0x30323a, 1.4));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(6.5, 14, 6);
  sun.target.position.set(-1.5, 0, 0);
  scene.add(sun.target);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -19, right: 19, top: 19, bottom: -19, near: 1, far: 60 });
  scene.add(sun);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(56, 32), new THREE.MeshStandardMaterial({ color: 0x2c2e34, roughness: 1 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.x = 3.5;
  floor.receiveShadow = true;
  scene.add(floor);
  const grid = new THREE.GridHelper(40, 40, 0x3a3d44, 0x26282d);
  grid.position.x = -1.5;
  grid.position.y = 0.002;
  scene.add(grid);

  const stations: Station[] = makeStations();
  const tags: HTMLDivElement[] = [];
  for (const station of stations) {
    scene.add(station.group);
    station.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
    const tag = document.createElement('div');
    tag.textContent = station.label;
    labels.appendChild(tag);
    tags.push(tag);
  }

  // bar: back, focus a station, panel, joints, reset, copy
  const button = (text: string, onClick: () => void): HTMLButtonElement => {
    const b = document.createElement('button');
    b.textContent = text;
    b.addEventListener('click', onClick);
    bar.appendChild(b);
    return b;
  };
  button('Back to game', () => close?.());
  let picker: HTMLSelectElement | null = null;
  if (hooks.picker) {
    const select = document.createElement('select');
    picker = select;
    select.className = 'views';
    hooks.picker(select);
    bar.appendChild(select);
  }
  // the Record button: the last 10 seconds of every station's figure to a file
  const recorder = new MotionRecorder();
  const rec = button('⏺ Rec', () => {
    const frames = recorder.kept();
    if (!frames.length) return;
    rec.textContent = 'Saving';
    saveMotion(motionFile('lab', frames, { labTune: tune })).then(
      () => {
        rec.textContent = 'Saved';
        setTimeout(() => (rec.textContent = '⏺ Rec'), 2000);
      },
      (err: unknown) => {
        rec.textContent = 'Not saved';
        rec.title = err instanceof Error ? err.message : 'Saving was blocked';
        setTimeout(() => (rec.textContent = '⏺ Rec'), 3000);
      },
    );
  });
  rec.title = 'Record: save the last 10 seconds of every figure\'s motion to a file, to look into a glitch';
  // centre a point `height` up (a figure's middle) at `distance`
  const focus = (at: THREE.Vector3, height: number, distance: number): void => {
    rig.target.dist = distance;
    const [x, z] = rig.groundBehind(at.x, at.z, height);
    rig.jumpTo(x, z);
  };
  const allBtn = button('All', () => focus(new THREE.Vector3(3.5, 0, 0), 0.9, 38));
  const stationBtns: HTMLButtonElement[] = [];
  for (const station of stations)
    stationBtns.push(button(station.label, () => {
      // the shooter's view takes in its 10 m range from beside the middle of it
      if (station.label === 'Shoot and reload') focus(station.origin.clone().setZ(station.origin.z - 5), 0.9, 12);
      // the courses go round a building: take it all in
      else if (station.label === 'Carved stairs' || station.label === 'Fire escape') focus(station.origin, 2, 16);
      else if (station.label === 'Steps') focus(station.origin, 0.9, 11);
      else focus(station.origin, station.label === 'Ladder' ? 1.6 : 0.9, 7);
      // open that animation's settings too
      const section = sections.get(station.label);
      if (section) {
        section.open = true;
        section.scrollIntoView?.({ block: 'nearest' });
      }
    }));
  // pause and speed, as in the game's speed row, plus a single-frame step
  let paused = false;
  let stepOnce = false;
  const pauseBtn = button('❚❚', () => setPaused(!paused));
  pauseBtn.title = 'Pause (P or Space)';
  const setPaused = (on: boolean): void => {
    paused = on;
    pauseBtn.textContent = on ? '▶' : '❚❚';
    pauseBtn.title = on ? 'Play (P or Space)' : 'Pause (P or Space)';
    pauseBtn.classList.toggle('on', on);
  };
  const speedBtns: [number, HTMLButtonElement][] = [];
  const showSpeed = (): void => {
    for (const [v, b] of speedBtns) b.classList.toggle('on', Math.abs(tune.timeScale - v) < 1e-6);
  };
  for (const [v, text] of [
    [0.1, '⅒×'],
    [0.25, '¼×'],
    [0.5, '½×'],
    [1, '1×'],
    [2, '2×'],
  ] as const) {
    const b = button(text, () => {
      tune.timeScale = v;
      save();
      showSpeed();
      build();
    });
    b.title = `${v}× speed`;
    speedBtns.push([v, b]);
  }
  const stepBtn = button('Step', () => {
    setPaused(true);
    stepOnce = true;
  });
  stepBtn.title = 'Pause and move on one frame (a 60th of a second of animation)';
  const workingsBtn = button('Show workings', () => {
    tune.showWorkings = !tune.showWorkings;
    save();
    showWorkings();
  });
  workingsBtn.title = 'Draw how each pose is worked out: paths, springs, joint steering and limits';
  const key = document.createElement('div');
  key.className = 'key';
  for (const [colour, text] of WORKINGS_KEY) {
    const line = document.createElement('div');
    const swatch = document.createElement('span');
    swatch.style.background = colour;
    line.append(swatch, text);
    key.appendChild(line);
  }
  root.appendChild(key);
  const showWorkings = (): void => {
    workingsBtn.textContent = tune.showWorkings ? 'Hide workings' : 'Show workings';
    workingsBtn.classList.toggle('on', tune.showWorkings);
    key.style.display = tune.showWorkings ? '' : 'none';
  };
  showWorkings();
  const panelBtn = button('Settings', () => {
    panel.classList.toggle('hide');
    panelBtn.classList.toggle('on', !panel.classList.contains('hide'));
  });
  panelBtn.classList.add('on');
  // the bar fits any screen (fitBar.ts): Back and pause always show; the rest
  // goes into a ⋯ menu while it doesn't fit, the least needed first
  const speedOrder = [0.1, 2, 0.25, 0.5, 1];
  const fitted = makeFitBar({
    bar,
    rows: [bar],
    spare: [
      rec,
      workingsBtn,
      ...[...stationBtns].reverse(),
      allBtn,
      ...speedOrder.map((v) => speedBtns.find(([s]) => s === v)![1]),
      stepBtn,
      ...(picker ? [picker] : []),
      panelBtn,
    ],
    placeMore: (more) => bar.appendChild(more),
    menuParent: root,
  });

  // panel: one folding group of sliders per animation, then joint markers, reset, copy
  const open = new Set<string>(['All figures']);
  const sections = new Map<string, HTMLDetailsElement>();
  const sliderRow = (s: Slider): HTMLDivElement => {
    const row = document.createElement('div');
    row.className = 'row';
    const label = document.createElement('label');
    const name = document.createElement('span');
    name.textContent = s.label;
    const value = document.createElement('span');
    value.textContent = String(s.get(tune));
    label.append(name, value);
    const input = document.createElement('input');
    input.type = 'range';
    input.min = String(s.min);
    input.max = String(s.max);
    input.step = String(s.step);
    input.value = String(s.get(tune));
    input.addEventListener('input', () => {
      s.set(tune, Number(input.value));
      value.textContent = input.value;
      save();
      showSpeed();
    });
    const hint = document.createElement('p');
    hint.textContent = s.hint;
    row.append(label, input, hint);
    return row;
  };
  // the shooter's gun: step through the game's weapons, each with its own settings
  const cycleGun = (by: number): void => {
    const at = LAB_GUNS.findIndex((g) => g.id === labGun(tune.shoot.gun).id);
    tune.shoot.gun = LAB_GUNS[(at + by + LAB_GUNS.length) % LAB_GUNS.length].id;
    save();
    build();
  };
  const gunPicker = (): HTMLDivElement => {
    const row = document.createElement('div');
    row.className = 'row';
    row.style.display = 'flex';
    row.style.alignItems = 'center';
    row.style.gap = '6px';
    const prev = button('◀', () => cycleGun(-1));
    prev.title = 'Previous weapon';
    const next = button('▶', () => cycleGun(1));
    next.title = 'Next weapon (G)';
    const gun = labGun(tune.shoot.gun);
    const name = document.createElement('span');
    name.style.flex = '1';
    name.style.textAlign = 'center';
    name.textContent = gun.label;
    name.title = `In the game: a shot every ${gun.gameInterval.toFixed(2)} s, ${gun.mag} to a magazine${gun.pellets > 1 ? `, ${gun.pellets} pellets a shot` : ''}`;
    row.append(prev, name, next);
    return row;
  };
  const build = (): void => {
    panel.textContent = '';
    sections.clear();
    for (const group of GROUPS) {
      const section = document.createElement('details');
      section.open = open.has(group.title);
      section.addEventListener('toggle', () => (section.open ? open.add(group.title) : open.delete(group.title)));
      const summary = document.createElement('summary');
      summary.textContent = group.title;
      section.appendChild(summary);
      if (group.title === 'Shoot and reload') section.appendChild(gunPicker());
      for (const s of group.sliders) section.appendChild(sliderRow(s));
      const undo = document.createElement('button');
      undo.textContent = `Reset ${group.title.toLowerCase()}`;
      undo.addEventListener('click', () => {
        const defaults = freshTune();
        // the shoot sliders are the held gun's, so reset that gun's
        defaults.shoot.gun = tune.shoot.gun;
        for (const s of group.sliders) {
          if (s.reset) s.reset();
          else s.set(tune, s.get(defaults));
        }
        save();
        build();
        showSpeed();
      });
      section.appendChild(undo);
      panel.appendChild(section);
      if (group.station) sections.set(group.station, section);
    }
    const joints = document.createElement('button');
    const showJoints = (): void => {
      joints.textContent = tune.showJoints ? 'Hide joint markers' : 'Show joint markers';
    };
    showJoints();
    joints.addEventListener('click', () => {
      tune.showJoints = !tune.showJoints;
      showJoints();
      save();
    });
    const reset = document.createElement('button');
    reset.textContent = 'Reset all';
    reset.addEventListener('click', () => {
      Object.assign(tune, freshTune());
      for (const group of GROUPS) for (const s of group.sliders) s.reset?.();
      save();
      build();
      showSpeed();
    });
    const copy = document.createElement('button');
    copy.textContent = 'Copy settings';
    copy.title = 'Copies the values as text, to paste into a message';
    copy.addEventListener('click', () => {
      void navigator.clipboard?.writeText(JSON.stringify(tune)).then(
        () => (copy.textContent = 'Copied'),
        () => (copy.textContent = 'Copy failed'),
      );
    });
    const row = document.createElement('div');
    row.style.display = 'flex';
    row.style.flexWrap = 'wrap';
    row.style.gap = '6px';
    row.append(joints, reset, copy);
    panel.appendChild(row);
  };
  build();
  showSpeed();

  const resize = (): void => {
    const w = window.innerWidth;
    const hgt = window.innerHeight;
    renderer.setSize(w, hgt, false);
    rig.resize(w, hgt);
  };
  resize();
  window.addEventListener('resize', resize);
  // keys move the camera as in the game: W A S D or arrows pan, Q E rotate, R F tilt
  const held = new Set<string>();
  const onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') close?.();
    else if ((event.code === 'KeyP' || event.code === 'Space') && (event.target as HTMLElement)?.tagName !== 'INPUT') {
      event.preventDefault();
      setPaused(!paused);
    }
    else if (event.code === 'KeyG' && (event.target as HTMLElement)?.tagName !== 'INPUT') cycleGun(1);
    else if ((event.target as HTMLElement)?.tagName !== 'INPUT' && !event.metaKey && !event.ctrlKey) held.add(event.code);
  };
  const onKeyUp = (event: KeyboardEvent): void => {
    held.delete(event.code);
  };
  const onBlur = (): void => held.clear();
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  const stepKeys = (dt: number): void => {
    const pan = rig.target.dist * 1.1 * dt;
    let right = 0;
    let forward = 0;
    if (held.has('KeyW') || held.has('ArrowUp')) forward += pan;
    if (held.has('KeyS') || held.has('ArrowDown')) forward -= pan;
    if (held.has('KeyA') || held.has('ArrowLeft')) right -= pan;
    if (held.has('KeyD') || held.has('ArrowRight')) right += pan;
    if (right || forward) rig.panRelative(right, forward);
    if (held.has('KeyQ')) rig.rotate(1.8 * dt);
    if (held.has('KeyE')) rig.rotate(-1.8 * dt);
    if (held.has('KeyR')) rig.tilt(1.2 * dt);
    if (held.has('KeyF')) rig.tilt(-1.2 * dt);
  };

  let frame = 0;
  let last = performance.now();
  const tmp = new THREE.Vector3();
  // every figure is built to the Body shape settings (thicknesses and head), rebuilt when they change
  let shapeBuilt = '';
  const tick = (now: number): void => {
    const real = Math.min(0.05, (now - last) / 1000);
    last = now;
    const shapeKey = JSON.stringify(tune.shape);
    if (shapeKey !== shapeBuilt) {
      shapeBuilt = shapeKey;
      for (const station of stations) station.figure.setShape(tune.shape);
    }
    const dt = !paused ? real * tune.timeScale : stepOnce ? 1 / 60 : 0;
    if (dt > 0) {
      for (const station of stations) station.update(dt, tune);
      recorder.record(dt, stations.map((station) => station.motionSample()));
    }
    stepOnce = false;
    stepKeys(real);
    rig.update(real);
    renderer.render(scene, rig.camera);
    stations.forEach((station, i) => {
      tmp.copy(station.origin).setY(station.label === 'Ladder' ? 3.8 : 2.3).project(rig.camera);
      const tag = tags[i];
      const text = station.note() ? `${station.label}: ${station.note()}` : station.label;
      if (tag.textContent !== text) tag.textContent = text;
      tag.style.display = tmp.z < 1 ? '' : 'none';
      tag.style.left = `${((tmp.x + 1) / 2) * window.innerWidth}px`;
      tag.style.top = `${((1 - tmp.y) / 2) * window.innerHeight}px`;
    });
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);

  close = () => {
    cancelAnimationFrame(frame);
    window.removeEventListener('resize', resize);
    fitted.stop();
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onBlur);
    stopCamera();
    scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) m.dispose();
      }
    });
    renderer.dispose();
    root.remove();
    game.lab = false;
    game.paused = wasPaused;
    game.lastT = performance.now();
    close = null;
    hooks.closed?.();
  };
}

/** Mouse, touch and wheel on the lab's view, as in the game: drag pans (any
 *  button, or one finger), Shift+drag or Alt+drag orbits (rotate and tilt),
 *  two fingers pan, pinch to zoom and twist to rotate, and the wheel does what
 *  it does in the game. Returns a function that removes the listeners. */
function cameraInput(rig: CameraRig, canvas: HTMLCanvasElement): () => void {
  const pointers = new Map<number, { x: number; y: number }>();
  let orbit = false;
  let pair: { mx: number; my: number; d: number; a: number } | null = null;
  const twoFingers = (): { mx: number; my: number; d: number; a: number } | null => {
    const [a, b] = [...pointers.values()];
    if (!a || !b) return null;
    return { mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, d: Math.max(10, Math.hypot(b.x - a.x, b.y - a.y)), a: Math.atan2(b.y - a.y, b.x - a.x) };
  };
  const down = (event: PointerEvent): void => {
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    orbit = event.shiftKey || event.altKey;
    pair = twoFingers();
    rig.vx = rig.vz = 0;
    event.preventDefault();
  };
  const move = (event: PointerEvent): void => {
    const p = pointers.get(event.pointerId);
    if (!p) return;
    const lx = p.x;
    const ly = p.y;
    p.x = event.clientX;
    p.y = event.clientY;
    if (pointers.size >= 2) {
      const now = twoFingers();
      if (!now || !pair) return;
      rig.panScreen(pair.mx, pair.my, now.mx, now.my);
      rig.zoomAt(now.mx, now.my, pair.d / now.d, true);
      let da = now.a - pair.a;
      if (da > Math.PI) da -= Math.PI * 2;
      if (da < -Math.PI) da += Math.PI * 2;
      rig.rotateAround(now.mx, now.my, da);
      pair = now;
    } else if (orbit) {
      rig.rotate(-(p.x - lx) * 0.008, true);
      rig.tilt((p.y - ly) * 0.006, true);
    } else rig.panScreen(lx, ly, p.x, p.y);
  };
  const up = (event: PointerEvent): void => {
    pointers.delete(event.pointerId);
    pair = twoFingers();
  };
  const wheel = (event: WheelEvent): void => {
    event.preventDefault();
    wheelCamera(rig, event);
  };
  const menu = (event: Event): void => event.preventDefault();
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', wheel, { passive: false });
  canvas.addEventListener('contextmenu', menu);
  return () => {
    canvas.removeEventListener('pointerdown', down);
    canvas.removeEventListener('pointermove', move);
    canvas.removeEventListener('pointerup', up);
    canvas.removeEventListener('pointercancel', up);
    canvas.removeEventListener('wheel', wheel);
    canvas.removeEventListener('contextmenu', menu);
  };
}
