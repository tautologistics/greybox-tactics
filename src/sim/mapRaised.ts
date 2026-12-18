// SPDX-License-Identifier: Apache-2.0
// Raised walkways and transit: footbridges between buildings across a street,
// the raised railway with its stations, and the expressway, each with its
// pillars and stairs. Each deck is a layer of its own, like a roof.

import { type GameMap, LOW_MAX, ROAD_PERIOD, ROAD_WIDTH, type Transit, inBounds, isRoad } from './map.ts';
import { nextInt, seedRng, STREAM_SALTS } from './rng.ts';
import { BRIDGE_EVERY, PILLAR_EVERY, RAIL_HEIGHT, SKYWAY_HEIGHT, TRANSIT_MIN, WALK_HEIGHT, WALK_MIN_WALL } from '#theme/content/world.ts';
export { BRIDGE_EVERY, PILLAR_EVERY, RAIL_HEIGHT, SKYWAY_HEIGHT, TRANSIT_MIN, WALK_HEIGHT, WALK_MIN_WALL };

/**
 * A few footbridges, each straight across one street between two buildings
 * that face each other across it. Each is a layer of its own, like a roof:
 * the deck over the road, a stair head on the pavement at each end against the
 * wall, and a stair beside each head. A walkway always crosses a street,
 * never runs along one. Own random stream, so nothing else moves.
 */
export function addWalkways(map: GameMap, blocks: number, forceRail = false): void {
  const tiles = map.w * map.h;
  const rng = seedRng((map.seed ^ STREAM_SALTS.footbridges) >>> 0);
  if (!map.roof) {
    map.roof = new Uint16Array(tiles);
    map.stair = new Uint16Array(tiles);
    map.roofs = [];
  }
  const roof = map.roof;
  const stair = map.stair!;
  const roofs = map.roofs!;
  const deck = new Uint8Array(tiles);
  const used = new Uint8Array(tiles); // walkways keep a few tiles apart
  const period = ROAD_PERIOD;
  const columns = Math.floor((map.w - 1 - ROAD_WIDTH) / period) + 1;
  const rows = Math.floor((map.h - 1 - ROAD_WIDTH) / period) + 1;
  type T = [number, number];
  interface Plan {
    decks: T[];
    heads: T[];
    landings: T[][]; // per head: the stair spots to choose from
  }
  // walkways and transit keep off raised ground (the raised quarter)
  const open = (x: number, y: number): boolean => inBounds(map, x, y) && x > 0 && y > 0 && x < map.w - 1 && y < map.h - 1 && !(map.ground && map.ground[y * map.w + x]);
  const free = (x: number, y: number): boolean => {
    const i = y * map.w + x;
    return !used[i] && !roof[i] && !stair[i] && !deck[i];
  };
  const fits = (plan: Plan): T[] | null => {
    for (const [x, y] of plan.decks) if (!open(x, y) || !isRoad(x, y, map) || !free(x, y)) return null;
    for (const [x, y] of plan.heads) if (!open(x, y) || isRoad(x, y, map) || map.blocked[y * map.w + x] || !free(x, y) || (map.park && map.park[y * map.w + x])) return null;
    const picks: T[] = [];
    for (const opts of plan.landings) {
      const ok = opts.filter(([x, y]) => open(x, y) && !isRoad(x, y, map) && !map.blocked[y * map.w + x] && free(x, y));
      if (!ok.length) return null;
      picks.push(ok[nextInt(rng, ok.length)]);
    }
    return picks;
  };
  const build = (plan: Plan, picks: T[], hgt: number): void => {
    const id = roofs.length + 1;
    for (const [x, y] of plan.decks) {
      roof[y * map.w + x] = id;
      deck[y * map.w + x] = 1;
    }
    for (const [x, y] of plan.heads) {
      const i = y * map.w + x;
      roof[i] = id;
      map.blocked[i] = 1;
      map.height[i] = hgt;
      if (map.low) map.low[i] = 0;
    }
    for (const [x, y] of picks) stair[y * map.w + x] = id;
    for (const [x, y] of [...plan.decks, ...plan.heads, ...picks]) {
      for (let yy = y - 3; yy <= y + 3; yy++) for (let xx = x - 3; xx <= x + 3; xx++) if (inBounds(map, xx, yy)) used[yy * map.w + xx] = 1;
    }
    roofs.push({ height: hgt, landings: picks.map(([x, y]) => y * map.w + x), walk: true });
  };
  // (across, along) to (x, y): a north-south street runs along y
  const at = (vert: boolean, across: number, along: number): T => (vert ? [across, along] : [along, across]);
  const rect = (vert: boolean, a0: number, a1: number, b0: number, b1: number): T[] => {
    const out: T[] = [];
    for (let along = b0; along <= b1; along++) for (let across = a0; across <= a1; across++) out.push(at(vert, across, along));
    return out;
  };

  // a raised railway along one whole street and an expressway along another the
  // other way, before the walkways so they keep clear of both. Each stands on
  // pillars on the pavement; the railway has stations, platforms reached by stairs.
  if (blocks >= TRANSIT_MIN || forceRail) addTransit();
  function addTransit(): void {
    const trng = seedRng((map.seed ^ STREAM_SALTS.transit) >>> 0);
    const whole = (vert: boolean, road: number): boolean => {
      const len = vert ? map.h : map.w;
      if (road + ROAD_WIDTH >= (vert ? map.w : map.h) - 1) return false;
      for (let along = 1; along < len - 1; along++)
        for (let across = road - 1; across <= road + ROAD_WIDTH; across++) {
          const [x, y] = at(vert, across, along);
          if (map.ground && inBounds(map, x, y) && map.ground[y * map.w + x]) return false;
          if (across >= road && across < road + ROAD_WIDTH && !isRoad(x, y, map)) return false;
        }
      return true;
    };
    const pick = (vert: boolean): number => {
      const roads = vert ? columns : rows;
      const opts: number[] = [];
      for (let index = 1; index < roads; index++) if (whole(vert, index * period)) opts.push(index * period);
      return opts.length ? opts[nextInt(trng, opts.length)] : -1;
    };
    let railVert = nextInt(trng, 2) === 0;
    let railC = pick(railVert);
    if (forceRail && railC < 0) {
      railVert = !railVert;
      railC = pick(railVert);
    }
    const skyC = forceRail ? -1 : pick(!railVert);
    const line = (vert: boolean, road: number, deckHeight: number): Transit => {
      const len = vert ? map.h : map.w;
      // nothing else raised along this street
      for (let along = 0; along < len; along++) {
        for (let across = road - 2; across <= road + ROAD_WIDTH + 1; across++) {
          const [x, y] = at(vert, across, along);
          if (inBounds(map, x, y)) used[y * map.w + x] = 1;
        }
      }
      return { vert, road: road, height: deckHeight, stations: [] };
    };
    const pillars = (line: Transit): void => {
      const len = line.vert ? map.h : map.w;
      for (let along = PILLAR_EVERY >> 1; along < len - 1; along += PILLAR_EVERY) {
        for (const across of [line.road - 1, line.road + ROAD_WIDTH]) {
          const [x, y] = at(line.vert, across, along);
          if (!open(x, y)) continue;
          const i = y * map.w + x;
          if (isRoad(x, y, map) || map.blocked[i] || roof[i] || stair[i] || deck[i] || (map.park && map.park[i])) continue;
          map.blocked[i] = 1;
          map.height[i] = line.height;
          if (map.low) map.low[i] = 0;
        }
      }
    };
    const clearGround = ([x, y]: T): boolean => {
      const i = y * map.w + x;
      return open(x, y) && !isRoad(x, y, map) && !map.blocked[i] && !roof[i] && !stair[i];
    };
    if (railC >= 0) {
      const rail = line(railVert, railC, RAIL_HEIGHT);
      // stations every other block (every block on the testing ground): a
      // platform on each side over the pavement and the kerb lane, beside its own
      // track, a stair head at each end and a stair beyond it
      const segs = Math.floor(((railVert ? map.h : map.w) - 1 - ROAD_WIDTH) / period);
      for (let block = forceRail ? 0 : 1; block < segs; block += forceRail ? 1 : 2) {
        const first = nextInt(trng, 2) === 1;
        if (forceRail) {
          // the testing ground needs both stations: move pavement furniture out of the way
          for (const pave of [railC - 1, railC + ROAD_WIDTH]) {
            for (let along = block * period + ROAD_WIDTH; along < (block + 1) * period; along++) {
              const [x, y] = at(railVert, pave, along);
              const i = y * map.w + x;
              if (open(x, y) && !isRoad(x, y, map) && map.blocked[i] && map.height[i] <= LOW_MAX && !(map.park && map.park[i]) && !roof[i]) {
                map.blocked[i] = 0;
                map.height[i] = 0;
              }
            }
          }
        }
        // a platform on each side, one for each track, each as long as it fits
        const cuts = [0, 3, 6];
        for (const east of [first, !first]) {
          for (const cut of cuts) {
            const pave = east ? railC + ROAD_WIDTH : railC - 1;
            const kerb = east ? railC + ROAD_WIDTH - 1 : railC;
            // the whole pavement between two crossings, less a tile at each end for the stairs
            const b0 = block * period + ROAD_WIDTH + 1 + cut;
            const b1 = (block + 1) * period - 2 - cut;
            const decks = [...rect(railVert, pave, pave, b0 + 1, b1 - 1), ...rect(railVert, kerb, kerb, b0, b1)];
            if (decks.some(([x, y]) => !open(x, y) || (!isRoad(x, y, map) && map.blocked[y * map.w + x]) || (map.park && map.park[y * map.w + x]) || roof[y * map.w + x] || stair[y * map.w + x])) continue;
            const heads = [at(railVert, pave, b0), at(railVert, pave, b1)];
            const lands = [at(railVert, pave, b0 - 1), at(railVert, pave, b1 + 1)];
            // the street is marked used, so check the ends here rather than with fits
            if (!heads.every(clearGround) || !lands.every(clearGround)) continue;
            build({ decks, heads, landings: lands.map((x) => [x]) }, lands, RAIL_HEIGHT);
            roofs[roofs.length - 1].station = true;
            const [dx, dy] = at(railVert, kerb, (b0 + b1) >> 1);
            rail.stations.push({ b0, b1, east, roof: roofs.length, door: dy * map.w + dx });
            break;
          }
        }
      }
      pillars(rail);
      if (forceRail) rail.shuttle = true;
      map.rail = rail;
    }
    if (skyC >= 0) {
      const skyway = line(!railVert, skyC, SKYWAY_HEIGHT);
      pillars(skyway);
      map.skyway = skyway;
    }
  }

  // footbridges: straight across one street between two buildings whose faces
  // sit right at the pavement, directly opposite each other. The deck spans the
  // road; at each end a stair head on the pavement against the wall, with a
  // stair beside it.
  const face = (x: number, y: number): number => {
    if (!open(x, y)) return 0;
    const i = y * map.w + x;
    if (!map.blocked[i] || (map.low && map.low[i]) || (map.park && map.park[i]) || roof[i]) return 0;
    return map.height[i];
  };
  const cands: { vert: boolean; c: number; b: number; hgt: number }[] = [];
  for (const vert of [true, false]) {
    const kMax = vert ? columns : rows;
    const lMax = vert ? rows : columns;
    for (let road = 1; road < kMax; road++) {
      for (let block = 0; block < lMax; block++) {
        const roadStart = road * period;
        for (let along = block * period + ROAD_WIDTH + 3; along + 3 < (block + 1) * period; along++) {
          // the same building wall on each side, four tiles along, facing the street
          let lo = 255;
          let ok = true;
          for (const side of [roadStart - 2, roadStart + ROAD_WIDTH + 1]) {
            const h0 = face(...at(vert, side, along - 1));
            for (let step = -1; step <= 2 && ok; step++) {
              const wallHeight = face(...at(vert, side, along + step));
              if (!wallHeight || wallHeight !== h0) ok = false;
            }
            if (h0 < lo) lo = h0;
          }
          if (!ok || lo < WALK_MIN_WALL) continue;
          cands.push({ vert, c: roadStart, b: along, hgt: Math.min(WALK_HEIGHT, lo - 15) });
        }
      }
    }
  }
  const bridges = blocks >= 9 ? Math.max(1, Math.floor(blocks / BRIDGE_EVERY)) : 0;
  let made = 0;
  while (made < bridges && cands.length) {
    const { vert, c, b, hgt } = cands.splice(nextInt(rng, cands.length), 1)[0];
    const plan: Plan = {
      decks: rect(vert, c, c + ROAD_WIDTH - 1, b, b + 1),
      heads: [...rect(vert, c - 1, c - 1, b, b + 1), ...rect(vert, c + ROAD_WIDTH, c + ROAD_WIDTH, b, b + 1)],
      landings: [
        [at(vert, c - 1, b - 1), at(vert, c - 1, b + 2)],
        [at(vert, c + ROAD_WIDTH, b - 1), at(vert, c + ROAD_WIDTH, b + 2)],
      ],
    };
    const picks = fits(plan);
    if (!picks) continue;
    build(plan, picks, hgt);
    made++;
  }
  if (deck.some((raised) => raised)) map.deck = deck;
  if (!roofs.length) {
    map.roof = undefined;
    map.stair = undefined;
    map.roofs = undefined;
  }
}
