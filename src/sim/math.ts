// SPDX-License-Identifier: Apache-2.0
// Deterministic integer math. The sim never uses floats for state, never calls
// Math.sin/cos/atan2/pow/exp (implementation-approximated in JS engines), and
// never calls Math.random / Date.now. Lengths are integer millimetres.

/** Exact integer square root: floor(sqrt(n)) for n >= 0. */
export function isqrt(n: number): number {
  if (n <= 0) return 0;
  let r = Math.floor(Math.sqrt(n));
  while (r * r > n) r--;
  while ((r + 1) * (r + 1) <= n) r++;
  return r;
}

/** Integer division truncating toward zero. */
export function idiv(a: number, b: number): number {
  return Math.trunc(a / b);
}

/** Unit-vector scale used for facings and directions. */
export const ONE = 1024;

/** Normalise (dx, dy) to length ONE. Returns [0, -ONE] for a zero vector. */
export function normalize(dx: number, dy: number): [number, number] {
  const len = isqrt(dx * dx + dy * dy);
  if (len === 0) return [0, -ONE];
  return [idiv(dx * ONE, len), idiv(dy * ONE, len)];
}

export function dist(ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  return isqrt(dx * dx + dy * dy);
}

/**
 * The cosine of a whole number of degrees, scaled by ONE, by Bhaskara I's
 * rational approximation (within about 0.002 of the true value): integer
 * arithmetic only, so every machine gets the same answer.
 */
export function cosDegrees(deg: number): number {
  let d = Math.abs(deg) % 360;
  if (d > 180) d = 360 - d;
  const sign = d > 90 ? -1 : 1;
  if (d > 90) d = 180 - d;
  return sign * idiv(ONE * (32400 - 4 * d * d), 32400 + d * d);
}

/** Turn the direction (x, y) (length ONE) toward (bx, by) (length ONE) by the
 *  angle whose cos and sin (scaled by ONE) are c and s: the short way round,
 *  straight behind to the left when `left` is true. Snaps on once within that
 *  angle. Returns the new direction and whether it now points there. */
export function turnToward(x: number, y: number, bx: number, by: number, c: number, s: number, left: boolean): [number, number, boolean] {
  if (x * bx + y * by >= c * ONE) return [bx, by, true];
  const cross = x * by - y * bx;
  const toLeft = cross > 0 || (cross === 0 && left);
  const px = toLeft ? -y : y;
  const py = toLeft ? x : -x;
  const [nx, ny] = normalize(x * c + px * s, y * c + py * s);
  return [nx, ny, false];
}

/** (x, y) (length ONE) turned by `deg` whole degrees (positive to the left: x toward y). */
export function rotateDegrees(x: number, y: number, deg: number): [number, number] {
  const c = cosDegrees(deg);
  const s = cosDegrees(90 - deg);
  return normalize(idiv(x * c - y * s, ONE), idiv(x * s + y * c, ONE));
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** 32-bit FNV-1a over a stream of integers. */
export class Hasher {
  h = 0x811c9dc5;
  int(v: number): void {
    let x = v | 0;
    for (let i = 0; i < 4; i++) {
      this.h ^= x & 0xff;
      this.h = Math.imul(this.h, 0x01000193) >>> 0;
      x >>>= 8;
    }
  }
  hex(): string {
    return (this.h >>> 0).toString(16).padStart(8, '0');
  }
}
