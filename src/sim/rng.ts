// SPDX-License-Identifier: Apache-2.0
// xoshiro128** seeded with splitmix32. State is four uint32s so it snapshots
// and hashes trivially. All draws go through the world's single generator in a
// fixed order, which keeps runs reproducible.

export type RngState = Uint32Array;

/** Salts XORed into the city seed so each random stream runs apart from the others (engine: they
 *  only keep the streams independent; changing one changes every city). */
export const STREAM_SALTS = {
  traffic: 0x7a4ff1c,
  lots: 0x5eed_c17e,
  districts: 0x0d15_7c75,
  merges: 0x3e9e_b10c,
  marketLanes: 0x1a9e_5a11,
  landmarks: 0x7a2c_0b1d,
  roofs: 0x700f_5eed,
  footbridges: 0x0b71_d6e5,
  transit: 0x7a1_c0de,
  roofBridges: 0x5b71_d6e7,
  terrain: 0x7e44_a150,
};

export function seedRng(seed: number): RngState {
  const s = new Uint32Array(4);
  let x = seed >>> 0;
  for (let i = 0; i < 4; i++) {
    x = (x + 0x9e3779b9) >>> 0;
    let z = x;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
    s[i] = (z ^ (z >>> 16)) >>> 0;
  }
  if ((s[0] | s[1] | s[2] | s[3]) === 0) s[0] = 1;
  return s;
}

function rotl(x: number, k: number): number {
  return ((x << k) | (x >>> (32 - k))) >>> 0;
}

export function nextU32(rng: RngState): number {
  const result = Math.imul(rotl(Math.imul(rng[1], 5) >>> 0, 7), 9) >>> 0;
  const t = (rng[1] << 9) >>> 0;
  rng[2] ^= rng[0];
  rng[3] ^= rng[1];
  rng[1] ^= rng[2];
  rng[0] ^= rng[3];
  rng[2] ^= t;
  rng[3] = rotl(rng[3], 11);
  return result;
}

/** Integer in [0, n). */
export function nextInt(rng: RngState, n: number): number {
  return nextU32(rng) % n;
}
