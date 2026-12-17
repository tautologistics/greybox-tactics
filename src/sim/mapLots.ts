// SPDX-License-Identifier: Apache-2.0
// Filling one block with what stands on it: buildings split into lots with
// alleys between them, parks, yards, plazas, the landmarks, market stalls and
// street clutter. Each function draws on the tile grid inside its rectangle.

import { CAR_HEIGHT, DOWNTOWN, type GameMap, INDUSTRIAL, ROAD_PERIOD, ROAD_WIDTH, inBounds, isBlocked, isRoad } from './map.ts';
import { type RngState, nextInt } from './rng.ts';
import { CITY_HEIGHTS, CITY_RECIPES, LOTS } from '#theme/content/world.ts';
export { LOTS };

/** A number from the range [least, most], both included. */
function span(rng: RngState, range: number[]): number {
  return range[0] + nextInt(rng, range[1] - range[0] + 1);
}

export function fillArea(map: GameMap, x0: number, y0: number, w: number, h: number, hgt: number): void {
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      if (!inBounds(map, x, y)) continue;
      map.blocked[y * map.w + x] = 1;
      map.height[y * map.w + x] = hgt;
    }
  }
}

export function clearArea(map: GameMap, x0: number, y0: number, w: number, h: number): void {
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      if (!inBounds(map, x, y)) continue;
      map.blocked[y * map.w + x] = 0;
      map.height[y * map.w + x] = 0;
    }
  }
}

/** A park: lawns, scattered trees, hedges, a pond, benches, and paths kept open across it. */
export function buildPark(map: GameMap, rng: RngState, x: number, y: number, w: number, h: number): void {
  for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) if (inBounds(map, xx, yy)) map.park![yy * map.w + xx] = 1;
  // two paths through the middle (kept clear), so nothing below may sit on them
  const px = x + (w >> 1) - 1;
  const py = y + (h >> 1) - 1;
  const onPath = (tx: number, ty: number): boolean => (tx >= px - 1 && tx <= px + 2) || (ty >= py - 1 && ty <= py + 2);
  // a pond in one quarter
  const qx = nextInt(rng, 2) ? x + 3 : px + 5;
  const qy = nextInt(rng, 2) ? y + 3 : py + 5;
  const pw = span(rng, CITY_RECIPES.park.pondWide);
  const ph = span(rng, CITY_RECIPES.park.pondDeep);
  for (let yy = qy; yy < qy + ph; yy++)
    for (let xx = qx; xx < qx + pw; xx++) {
      // round the corners off
      const cx = Math.min(xx - qx, qx + pw - 1 - xx);
      const cy = Math.min(yy - qy, qy + ph - 1 - yy);
      if (cx + cy < 1 || onPath(xx, yy) || xx >= x + w - 1 || yy >= y + h - 1) continue;
      fillArea(map, xx, yy, 1, 1, CITY_HEIGHTS.pond);
    }
  // trees: tall, block sight, cover
  const trees = Math.floor((w * h) / CITY_RECIPES.park.treeArea);
  for (let i = 0; i < trees; i++) {
    const tx = x + 1 + nextInt(rng, w - 2);
    const ty = y + 1 + nextInt(rng, h - 2);
    if (onPath(tx, ty) || map.blocked[ty * map.w + tx]) continue;
    fillArea(map, tx, ty, 1, 1, span(rng, CITY_HEIGHTS.tree));
  }
  // low hedges and benches: half cover
  const hedges = span(rng, CITY_RECIPES.park.hedges);
  for (let i = 0; i < hedges; i++) {
    const horiz = nextInt(rng, 2) === 0;
    const len = span(rng, CITY_RECIPES.park.hedgeLength);
    const hx = x + 2 + nextInt(rng, Math.max(1, w - 4 - (horiz ? len : 0)));
    const hy = y + 2 + nextInt(rng, Math.max(1, h - 4 - (horiz ? 0 : len)));
    for (let step = 0; step < len; step++) {
      const tx = hx + (horiz ? step : 0);
      const ty = hy + (horiz ? 0 : step);
      if (!onPath(tx, ty) && !map.blocked[ty * map.w + tx]) fillArea(map, tx, ty, 1, 1, CITY_HEIGHTS.hedge);
    }
  }
}

export function building(map: GameMap, rng: RngState, x: number, y: number, w: number, h: number, district: number): void {
  const lot = LOTS[district];
  // industrial lots are sometimes open yards: a fence of crates and a few stacks inside
  if (district === INDUSTRIAL && w >= 8 && h >= 8 && nextInt(rng, CITY_RECIPES.yard.yardOneIn) === 0) return buildYard(map, rng, x, y, w, h);
  const hgt = lot.lo + nextInt(rng, lot.hi - lot.lo + 1);
  // downtown towers often stand on a lower podium, set back from its edge
  if (district === DOWNTOWN && w >= 8 && h >= 8 && nextInt(rng, CITY_RECIPES.downtown.podiumOneIn) === 0) {
    fillArea(map, x, y, w, h, span(rng, CITY_HEIGHTS.podium));
    fillArea(map, x + 2, y + 2, w - 4, h - 4, hgt);
    return;
  }
  fillArea(map, x, y, w, h, hgt);
  // Some larger buildings are hollow with one door: interiors to path through.
  if (w >= 9 && h >= 9 && nextInt(rng, 6) < lot.hollow) {
    clearArea(map, x + 1, y + 1, w - 2, h - 2);
    // a pillar or two inside; warehouses get a row of them
    if (district === INDUSTRIAL) {
      for (let py = y + 3; py < y + h - 2; py += 4) for (let px = x + 3; px < x + w - 2; px += 4) fillArea(map, px, py, 1, 1, hgt);
    } else if (w >= 11 && h >= 11) fillArea(map, x + (w >> 1), y + (h >> 1), 1, 1, hgt);
    const side = nextInt(rng, 4);
    if (side === 0) clearArea(map, x + (w >> 1) - 1, y, 2, 1);
    else if (side === 1) clearArea(map, x + (w >> 1) - 1, y + h - 1, 2, 1);
    else if (side === 2) clearArea(map, x, y + (h >> 1) - 1, 1, 2);
    else clearArea(map, x + w - 1, y + (h >> 1) - 1, 1, 2);
    return;
  }
  // a corner cut out: an L-shaped building, a nook on the street
  if (w >= 6 && h >= 6 && nextInt(rng, 6) < lot.notch) {
    const cw = 2 + nextInt(rng, Math.max(1, (w >> 1) - 1));
    const ch = 2 + nextInt(rng, Math.max(1, (h >> 1) - 1));
    const right = nextInt(rng, 2) === 0;
    const down = nextInt(rng, 2) === 0;
    clearArea(map, right ? x + w - cw : x, down ? y + h - ch : y, cw, ch);
  }
}

/** An open industrial yard: low crates along the edge with gaps, a few stacks inside. */
export function buildYard(map: GameMap, rng: RngState, x: number, y: number, w: number, h: number): void {
  for (let col = 0; col < w; col++) {
    if (nextInt(rng, CITY_RECIPES.yard.fenceGapOneIn) !== 0) fillArea(map, x + col, y, 1, 1, CITY_HEIGHTS.yardCrate);
    if (nextInt(rng, CITY_RECIPES.yard.fenceGapOneIn) !== 0) fillArea(map, x + col, y + h - 1, 1, 1, CITY_HEIGHTS.yardCrate);
  }
  for (let row = 1; row < h - 1; row++) {
    if (nextInt(rng, CITY_RECIPES.yard.fenceGapOneIn) !== 0) fillArea(map, x, y + row, 1, 1, CITY_HEIGHTS.yardCrate);
    if (nextInt(rng, CITY_RECIPES.yard.fenceGapOneIn) !== 0) fillArea(map, x + w - 1, y + row, 1, 1, CITY_HEIGHTS.yardCrate);
  }
  const stacks = 1 + Math.floor((w * h) / CITY_RECIPES.yard.stackArea);
  for (let i = 0; i < stacks; i++) {
    const sw = span(rng, CITY_RECIPES.yard.stackSize);
    const sh = span(rng, CITY_RECIPES.yard.stackSize);
    fillArea(map, x + 2 + nextInt(rng, Math.max(1, w - 3 - sw)), y + 2 + nextInt(rng, Math.max(1, h - 3 - sh)), sw, sh, nextInt(rng, 2) ? CITY_HEIGHTS.yardStack[0] : CITY_HEIGHTS.yardStack[1]);
  }
}

export function splitLot(map: GameMap, rng: RngState, x: number, y: number, w: number, h: number, depth: number, district: number): void {
  const lot = LOTS[district];
  const canSplitW = w >= lot.split;
  const canSplitH = h >= lot.split;
  const min = lot.split >> 1;
  if (depth >= lot.depth || (!canSplitW && !canSplitH) || (depth >= 2 && nextInt(rng, 2) === 0)) {
    building(map, rng, x, y, w, h, district);
    return;
  }
  const alley = lot.alleys[nextInt(rng, lot.alleys.length)];
  if ((canSplitW && w >= h) || !canSplitH) {
    const cut = min + nextInt(rng, Math.max(1, w - 2 * min - alley + 1));
    splitLot(map, rng, x, y, cut, h, depth + 1, district);
    splitLot(map, rng, x + cut + alley, y, w - cut - alley, h, depth + 1, district);
  } else {
    const cut = min + nextInt(rng, Math.max(1, h - 2 * min - alley + 1));
    splitLot(map, rng, x, y, w, cut, depth + 1, district);
    splitLot(map, rng, x, y + cut + alley, w, h - cut - alley, depth + 1, district);
  }
}

export function buildPlaza(map: GameMap, rng: RngState, x: number, y: number, w: number, h: number): void {
  // pillars on a loose grid and a couple of low walls
  for (let py = y + 3; py < y + h - 2; py += CITY_RECIPES.plaza.pillarEvery) {
    for (let px = x + 3; px < x + w - 2; px += CITY_RECIPES.plaza.pillarEvery) {
      if (nextInt(rng, CITY_RECIPES.plaza.pillarGapOneIn) !== 0) fillArea(map, px, py, 1, 1, CITY_HEIGHTS.pillar);
    }
  }
  const walls = span(rng, CITY_RECIPES.plaza.walls);
  for (let i = 0; i < walls; i++) {
    const horiz = nextInt(rng, 2) === 0;
    const len = span(rng, CITY_RECIPES.plaza.wallLength);
    const wx = x + 1 + nextInt(rng, Math.max(1, w - (horiz ? len : 1) - 2));
    const wy = y + 1 + nextInt(rng, Math.max(1, h - (horiz ? 1 : len) - 2));
    fillArea(map, wx, wy, horiz ? len : 1, horiz ? 1 : len, CITY_HEIGHTS.plazaWall);
  }
  // the monument in the middle: tall, blocks sight
  clearArea(map, x + (w >> 1) - 2, y + (h >> 1) - 2, 4, 4);
  fillArea(map, x + (w >> 1) - 1, y + (h >> 1) - 1, 2, 2, CITY_HEIGHTS.monument);
}

/**
 * The arcology: one huge hollow tower filling a downtown block, a hall inside
 * on a grid of columns, low counters for cover and a door in every wall.
 */
export function arcology(map: GameMap, rng: RngState, x: number, y: number, w: number, h: number): void {
  const towerHeight = CITY_HEIGHTS.arcology;
  fillArea(map, x, y, w, h, towerHeight);
  clearArea(map, x + 1, y + 1, w - 2, h - 2);
  for (let py = y + 4; py < y + h - 3; py += CITY_RECIPES.arcology.columnEvery) for (let px = x + 4; px < x + w - 3; px += CITY_RECIPES.arcology.columnEvery) fillArea(map, px, py, 1, 1, towerHeight);
  // counters and planters: low cover across the hall
  const towers = span(rng, CITY_RECIPES.arcology.counters);
  for (let i = 0; i < towers; i++) {
    const horiz = nextInt(rng, 2) === 0;
    const len = span(rng, CITY_RECIPES.arcology.counterLength);
    const cx = x + 2 + nextInt(rng, Math.max(1, w - 4 - (horiz ? len : 1)));
    const cy = y + 2 + nextInt(rng, Math.max(1, h - 4 - (horiz ? 1 : len)));
    for (let step = 0; step < len; step++) {
      const tx = cx + (horiz ? step : 0);
      const ty = cy + (horiz ? 0 : step);
      if (!map.blocked[ty * map.w + tx]) fillArea(map, tx, ty, 1, 1, CITY_HEIGHTS.counter);
    }
  }
  // doors, two wide, in the middle of each wall (and the tiles inside them kept clear)
  clearArea(map, x + (w >> 1) - 1, y, 2, 2);
  clearArea(map, x + (w >> 1) - 1, y + h - 2, 2, 2);
  clearArea(map, x, y + (h >> 1) - 1, 2, 2);
  clearArea(map, x + w - 2, y + (h >> 1) - 1, 2, 2);
}

/** A container yard: rows of shipping containers, one or two high, with lanes between. */
export function containerYard(map: GameMap, rng: RngState, x: number, y: number, w: number, h: number): void {
  const across = w >= h;
  const long = across ? w : h;
  const wide = across ? h : w;
  // rows two deep with lanes between; containers `length` long with a gap now and then
  const { length, rowEvery, doubleOneIn, gapOneIn, gap } = CITY_RECIPES.containers;
  for (let row = 1; row + 2 <= wide - 1; row += rowEvery) {
    for (let col = 1; col + length <= long - 1; ) {
      const hgt = nextInt(rng, doubleOneIn) === 0 ? CITY_HEIGHTS.containerDouble : CITY_HEIGHTS.container;
      if (across) fillArea(map, x + col, y + row, length, 2, hgt);
      else fillArea(map, x + row, y + col, 2, length, hgt);
      col += length + (nextInt(rng, gapOneIn) === 0 ? gap : 1);
    }
  }
}

/** Market lanes: a street between two market blocks closed to traffic and set with stalls. */
export function marketLane(map: GameMap, rng: RngState, vert: boolean, x: number, y: number, len: number): void {
  // two rows of stalls along the lane, an aisle two wide down the middle, the ends left open
  for (const off of [1, ROAD_WIDTH - 2]) {
    for (let step = 1; step + 2 < len; ) {
      const sl = span(rng, CITY_RECIPES.stalls.length);
      if (nextInt(rng, CITY_RECIPES.stalls.emptyOneIn) !== 0) {
        if (vert) fillArea(map, x + off, y + step, 1, sl, CITY_HEIGHTS.stall);
        else fillArea(map, x + step, y + off, sl, 1, CITY_HEIGHTS.stall);
      }
      step += sl + span(rng, CITY_RECIPES.stalls.gap);
    }
  }
}

export function clutter(map: GameMap, rng: RngState): void {
  // crates and parked cars go against the curb (the first two tiles of a road),
  // clear of the lanes and the crossings, so traffic can drive past them
  const count = Math.floor((map.w * map.h) / CITY_RECIPES.clutter.curbArea);
  const cars: number[] = [];
  for (let i = 0; i < count; i++) {
    const x = 1 + nextInt(rng, map.w - 2);
    const y = 1 + nextInt(rng, map.h - 2);
    if (!isRoad(x, y, map)) continue;
    const kind = nextInt(rng, CITY_RECIPES.clutter.crateOneIn);
    const px = x % ROAD_PERIOD;
    const py = y % ROAD_PERIOD;
    const onV = px < ROAD_WIDTH;
    const onH = py < ROAD_WIDTH;
    if (onV && onH) continue; // a crossing
    const cx = onV ? x - px + (kind === 0 ? px & 1 : 0) : x;
    const cy = onV ? y : y - py + (kind === 0 ? py & 1 : 0);
    const width = kind === 0 ? 1 : onV ? 2 : 4;
    const height = kind === 0 ? 1 : onV ? 4 : 2;
    let ok = true;
    for (let yy = cy; yy < cy + height && ok; yy++)
      for (let xx = cx; xx < cx + width && ok; xx++) {
        if (!inBounds(map, xx, yy) || xx < 1 || yy < 1 || !isRoad(xx, yy, map) || map.blocked[yy * map.w + xx]) ok = false;
        else if ((onV && yy % ROAD_PERIOD < ROAD_WIDTH) || (!onV && xx % ROAD_PERIOD < ROAD_WIDTH)) ok = false;
      }
    if (!ok) continue;
    fillArea(map, cx, cy, width, height, kind === 0 ? CITY_HEIGHTS.crate : CAR_HEIGHT);
    if (kind !== 0) cars.push(cx, cy, width, height);
  }
  map.cars = cars;
  // sidewalk furniture against building walls (planters, bins, barriers): low
  // cover along the streets, never in front of an alley or a door
  const clutterCount = Math.floor((map.w * map.h) / CITY_RECIPES.clutter.furnitureArea);
  for (let i = 0; i < clutterCount; i++) {
    const x = 1 + nextInt(rng, map.w - 2);
    const y = 1 + nextInt(rng, map.h - 2);
    if (isRoad(x, y, map) || isBlocked(map, x, y)) continue;
    const px = x % ROAD_PERIOD;
    const py = y % ROAD_PERIOD;
    // which side the road is on; the building wall must be on the other side
    let wx = 0;
    let wy = 0;
    if (px === ROAD_WIDTH) wx = 1;
    else if (px === ROAD_PERIOD - 1) wx = -1;
    else if (py === ROAD_WIDTH) wy = 1;
    else if (py === ROAD_PERIOD - 1) wy = -1;
    else continue;
    const len = span(rng, CITY_RECIPES.clutter.furnitureLength);
    let ok = true;
    for (let step = 0; step < len && ok; step++) {
      const tx = x + (wy !== 0 ? step : 0);
      const ty = y + (wx !== 0 ? step : 0);
      if (isBlocked(map, tx, ty) || !isBlocked(map, tx + wx, ty + wy)) ok = false;
    }
    if (ok) fillArea(map, x, y, wy !== 0 ? len : 1, wx !== 0 ? len : 1, CITY_HEIGHTS.furniture);
  }
}
