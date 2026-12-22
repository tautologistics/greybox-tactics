// SPDX-License-Identifier: Apache-2.0
// Where a unit looks (rules book chapter 2, Looking while walking): its head,
// chest and, with nothing to shoot at, the gun it carries turn together. A wary
// unit walking up to a blind corner on its route looks round it before it gets
// there; with nothing hidden ahead it scans a little each side of the way it
// goes. How wary each unit is (how far it scans; whether it looks at all) is the
// game mode's call, passed in; how the look moves is the engine's.

import { LOOK } from '#theme/content/movement.ts';
import { swingStep } from './fighting.ts';
import { floorOf } from './lineOfFire.ts';
import { TILE, tileOf } from './map.ts';
import { ONE, cosDegrees, dist, idiv, normalize, rotateDegrees, turnToward } from './math.ts';
import { unitById } from './spawning.ts';
import type { Unit } from './unit.ts';
import { tileLine } from './vision.ts';
import { HEIGHT } from '#theme/content/combat.ts';
import type { World } from './worldState.ts';

/** A mode's answer for one unit: how many degrees it scans each side while
 *  walking (0 none, but it still looks round blind corners), or -1: it has no
 *  look of its own and looks the way it faces. */
export type Wariness = (unit: Unit) => number;

/** The unit can see the point (x, y) mm from its eyes (walls, roofs and raised
 *  ground block; smoke and people don't). */
function seesPoint(world: World, unit: Unit, x: number, y: number): boolean {
  const map = world.map;
  if (!unit.layer) return tileLine(map, tileOf(unit.x), tileOf(unit.y), tileOf(x), tileOf(y));
  const eye = floorOf(world, unit) + HEIGHT.eye;
  return tileLine(map, tileOf(unit.x), tileOf(unit.y), tileOf(x), tileOf(y), eye, eye);
}

/** The first point of the unit's route within LOOK.ahead that it can't see,
 *  sampled a tile apart, or null when it sees all of it. */
function hiddenAhead(world: World, unit: Unit): [number, number] | null {
  let x = unit.x;
  let y = unit.y;
  let left = LOOK.ahead;
  for (let i = unit.pathIdx; i + 1 < unit.path.length && left > 0; i += 2) {
    const px = unit.path[i];
    const py = unit.path[i + 1];
    const d = dist(x, y, px, py);
    for (let s = TILE; s < d && s <= left; s += TILE) {
      const sx = x + idiv((px - x) * s, d);
      const sy = y + idiv((py - y) * s, d);
      if (!seesPoint(world, unit, sx, sy)) return [sx, sy];
    }
    if (d <= left && !seesPoint(world, unit, px, py)) return [px, py];
    left -= d;
    x = px;
    y = py;
  }
  return null;
}

/** The scan's offset this tick: a slow sweep from -amp to +amp degrees and back,
 *  each unit at its own point in the sweep. */
function scanOffset(world: World, unit: Unit, amp: number): number {
  const period = LOOK.period;
  const phase = (world.tick + unit.id * 37) % period;
  // a triangle wave, 0 .. period .. 0
  const tri = Math.abs(2 * phase - period);
  return idiv(amp * (2 * tri - period), period);
}

/** Every tick, after the units have moved: turn each unit's look toward where
 *  it wants to look. */
export function lookStep(world: World, wariness: Wariness): void {
  const [c, s] = swingStep(LOOK.turn);
  const most = cosDegrees(LOOK.most);
  for (const unit of world.units) {
    if (unit.hp <= 0) continue;
    if (!unit.lookX && !unit.lookY) {
      unit.lookX = unit.fx;
      unit.lookY = unit.fy;
    }
    const amp = wariness(unit);
    let wantX = unit.fx;
    let wantY = unit.fy;
    const foe = unit.target ? unitById(world, unit.target) : undefined;
    if (amp < 0 || unit.ride) {
      unit.peekX = unit.peekY = 0;
    } else if (foe && foe.hp > 0) {
      // in a fight it looks where it means to shoot
      [wantX, wantY] = normalize(foe.x - unit.x, foe.y - unit.y);
      unit.peekX = unit.peekY = 0;
    } else if (unit.moving && unit.pathIdx < unit.path.length) {
      if ((world.tick + unit.id) % LOOK.every === 0) {
        const hidden = hiddenAhead(world, unit);
        unit.peekX = hidden ? hidden[0] : 0;
        unit.peekY = hidden ? hidden[1] : 0;
      }
      const [px, py] = unit.peekX || unit.peekY ? normalize(unit.peekX - unit.x, unit.peekY - unit.y) : [0, 0];
      if ((px || py) && idiv(px * unit.fx + py * unit.fy, ONE) >= most) {
        // round the blind corner ahead
        wantX = px;
        wantY = py;
      } else if ((px || py) && idiv(px * unit.fx + py * unit.fy, ONE) > 0) {
        // further round than it twists: as far as it goes, that side
        const cross = unit.fx * py - unit.fy * px;
        [wantX, wantY] = rotateDegrees(unit.fx, unit.fy, cross >= 0 ? LOOK.most : -LOOK.most);
      } else if (amp > 0) {
        [wantX, wantY] = rotateDegrees(unit.fx, unit.fy, scanOffset(world, unit, amp));
      }
    } else {
      unit.peekX = unit.peekY = 0;
    }
    const [lx, ly] = turnToward(unit.lookX, unit.lookY, wantX, wantY, c, s, unit.id % 2 === 0);
    unit.lookX = lx;
    unit.lookY = ly;
  }
}
