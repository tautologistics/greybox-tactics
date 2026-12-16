// SPDX-License-Identifier: Apache-2.0
// Min-cost assignment (Hungarian / Kuhn-Munkres, O(n^3)) on integer costs.
// Used to hand formation slots to units so total travel is minimal and paths
// rarely cross.

/** cost[i][j] = cost of worker i doing job j. Square matrix. Returns job for each worker. */
export function hungarian(cost: number[][]): number[] {
  const size = cost.length;
  if (size === 0) return [];
  const INF = Number.MAX_SAFE_INTEGER;
  const u = new Array<number>(size + 1).fill(0);
  const v = new Array<number>(size + 1).fill(0);
  const p = new Array<number>(size + 1).fill(0); // p[j] = worker assigned to job j (1-based)
  const way = new Array<number>(size + 1).fill(0);
  for (let i = 1; i <= size; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Array<number>(size + 1).fill(INF);
    const used = new Array<boolean>(size + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = INF;
      let j1 = 0;
      for (let j = 1; j <= size; j++) {
        if (used[j]) continue;
        const cur = cost[i0 - 1][j - 1] - u[i0] - v[j];
        if (cur < minv[j]) {
          minv[j] = cur;
          way[j] = j0;
        }
        if (minv[j] < delta) {
          delta = minv[j];
          j1 = j;
        }
      }
      for (let j = 0; j <= size; j++) {
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else {
          minv[j] -= delta;
        }
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0);
  }
  const result = new Array<number>(size).fill(-1);
  for (let j = 1; j <= size; j++) if (p[j] > 0) result[p[j] - 1] = j - 1;
  return result;
}
