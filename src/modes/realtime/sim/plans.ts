// SPDX-License-Identifier: Apache-2.0
// Squad plans (src/modes/realtime/rules/README.md, Squad plans): higher orders
// for the selected agents, built from the squad tactics (src/sim/tactics.ts)
// and the location orders (orders.ts applyDuty), given with a spot. Each runs
// over time, one step after another, until it has done its job; any order of
// the player's own to one of its agents takes that agent out of it (orders.ts),
// so the plans sit on top of the direct controls and either or both can be
// used. Chris (2026-12-23): "a set interactions/UX on top of the existing basic
// behaviors and gives the option of using either or both".
//
// - Take a position: bound toward the spot by halves, cover to cover, the
//   half that stays covering the half that moves; there, guard it.
// - Pin and flank: half fire on the spot (Fire here, keeping heads down),
//   the other half go round to its side; once they are there the pinning half
//   stops firing on the spot and everyone fights as their stance says.
// - Break contact: fall back by halves toward a rally spot; there, take cover.
// - Overwatch: everyone takes a covered spot with a line on the spot and
//   holds it, facing it.

import { SQUAD_PLANS } from '#theme/content/combat.ts';
import type { ModeCmd } from '../../../sim/commands.ts';
import type { Hasher } from '../../../sim/mode.ts';
import { applyDuty } from '../../../sim/orders.ts';
import { unitById } from '../../../sim/spawning.ts';
import { applyTactic, atGoal } from '../../../sim/tactics.ts';
import { AGENT, DUTY_FIRE, DUTY_GUARD, TACTIC_ADVANCE, TACTIC_FALL_BACK, TACTIC_FLANK, type Unit } from '../../../sim/unit.ts';
import type { World } from '../../../sim/worldState.ts';

export const PLAN_TAKE = 1;
export const PLAN_FLANK = 2;
export const PLAN_BREAK = 3;
export const PLAN_WATCH = 4;

/** A plan under way. */
interface Plan {
  /** Matches Unit.plan on each agent still in it. */
  id: number;
  kind: number;
  /** Its agents, lowest id first, as given. */
  ids: number[];
  /** Its spot (mm). */
  x: number;
  y: number;
  /** Pin and flank: the half going round (the rest pin). */
  flankers: number[];
  /** How many times a bounding move toward the spot has been started. */
  tries: number;
}

/** The real-time mode's own state (world.modeData). */
export interface RealtimeState {
  plans: Plan[];
  nextPlan: number;
}

/** The real-time state, made on first use (a save from before plans has none). */
export function realtimeState(world: World): RealtimeState {
  const data = world.modeData as RealtimeState | null;
  if (data && Array.isArray(data.plans)) return data;
  const fresh: RealtimeState = { plans: [], nextPlan: 1 };
  world.modeData = fresh;
  return fresh;
}

/** How many bounding moves toward a spot a plan starts before walking the rest of the way. */
const TRIES = 3;

/** Start plan `kind` for agents `ids` at spot (x, y) mm. */
export function startPlan(world: World, kind: number, ids: number[], x: number, y: number): void {
  if (kind < PLAN_TAKE || kind > PLAN_WATCH) return;
  const units = [...new Set(ids)]
    .sort((a, b) => a - b)
    .map((id) => unitById(world, id))
    .filter((u): u is Unit => !!u && u.kind === AGENT && u.hp > 0);
  if (!units.length) return;
  const state = realtimeState(world);
  // a new plan takes its agents out of any they were in
  for (const plan of state.plans) plan.ids = plan.ids.filter((id) => !units.some((u) => u.id === id));
  state.plans = state.plans.filter((plan) => plan.ids.length);
  const plan: Plan = { id: state.nextPlan++, kind, ids: units.map((u) => u.id), x, y, flankers: [], tries: 0 };
  for (const unit of units) unit.plan = plan.id;
  const ids2 = plan.ids;
  if (kind === PLAN_TAKE) {
    applyTactic(world, ids2, TACTIC_ADVANCE, [x, y]);
    plan.tries = 1;
  } else if (kind === PLAN_BREAK) {
    applyTactic(world, ids2, TACTIC_FALL_BACK, [x, y]);
    plan.tries = 1;
  } else if (kind === PLAN_FLANK) {
    // every other agent goes round (one alone goes round); the rest pin the spot
    plan.flankers = ids2.length === 1 ? [...ids2] : ids2.filter((_, i) => i % 2 === 1);
    const pinners = ids2.filter((id) => !plan.flankers.includes(id));
    if (pinners.length) applyDuty(world, { t: 'duty', ids: pinners, duty: DUTY_FIRE, x, y, r: 0 });
    applyTactic(world, plan.flankers, TACTIC_FLANK, [x, y]);
  } else {
    // overwatch: take cover round the spot as though an enemy stood there, and hold
    applyTactic(world, ids2, 0, [x, y]);
    for (const unit of units) unit.plan = 0;
    return;
  }
  state.plans.push(plan);
}

/** The agents still in a plan: alive, and given no order of the player's since. */
function membersOf(world: World, plan: Plan): Unit[] {
  const out: Unit[] = [];
  for (const id of plan.ids) {
    const unit = unitById(world, id);
    if (unit && unit.hp > 0 && unit.plan === plan.id) out.push(unit);
  }
  return out;
}

/** End a plan: its agents are free again, each as it stands. */
function endPlan(world: World, plan: Plan): void {
  for (const unit of membersOf(world, plan)) unit.plan = 0;
  plan.ids = [];
}

/** Each plan's next step, once its last one is done (every SQUAD_PLANS.every ticks). */
export function planStep(world: World): void {
  if (world.tick % SQUAD_PLANS.every !== 0) return;
  const data = world.modeData as RealtimeState | null;
  if (!data || !Array.isArray(data.plans) || !data.plans.length) return;
  for (const plan of data.plans) {
    const group = membersOf(world, plan);
    plan.ids = group.map((u) => u.id);
    if (!group.length) continue;
    // a step under way: wait for it
    const moving = (u: Unit): boolean => u.tactic !== 0;
    if (plan.kind === PLAN_FLANK) {
      const flankers = group.filter((u) => plan.flankers.includes(u.id));
      if (flankers.some(moving)) continue;
      // round its side (or the flankers fell): the pinning half stops firing on the spot
      const pinners = group.filter((u) => !plan.flankers.includes(u.id) && u.duty === DUTY_FIRE);
      for (const unit of pinners) unit.duty = 0;
      endPlan(world, plan);
      continue;
    }
    if (group.some(moving)) continue;
    const ids = group.map((u) => u.id);
    const there = atGoal(group, plan.x, plan.y);
    if (plan.kind === PLAN_TAKE) {
      if (!there && plan.tries < TRIES) {
        applyTactic(world, ids, TACTIC_ADVANCE, [plan.x, plan.y]);
        plan.tries++;
        if (group.some(moving)) continue;
      }
      // there (or as near as bounding gets it): hold the spot, the rest round it
      applyDuty(world, { t: 'duty', ids, duty: DUTY_GUARD, x: plan.x, y: plan.y, r: SQUAD_PLANS.ring });
      endPlan(world, plan);
    } else if (plan.kind === PLAN_BREAK) {
      if (!there && plan.tries < TRIES) {
        applyTactic(world, ids, TACTIC_FALL_BACK, [plan.x, plan.y]);
        plan.tries++;
        if (group.some(moving)) continue;
      }
      // at the rally spot: into cover there
      applyTactic(world, ids, 0);
      endPlan(world, plan);
    }
  }
  data.plans = data.plans.filter((plan) => plan.ids.length);
}

/** A squad plan command (t: 'mode', act: 'plan', id: the plan's kind). */
export function planCommand(world: World, command: ModeCmd): void {
  if (command.act !== 'plan') return;
  startPlan(world, command.id, command.ids ?? [], command.x ?? 0, command.y ?? 0);
}

/** The plans into a world hash. */
export function hashPlans(world: World, hasher: Hasher): void {
  const data = world.modeData as RealtimeState | null;
  const plans = data && Array.isArray(data.plans) ? data.plans : [];
  hasher.int(plans.length);
  for (const plan of plans) {
    hasher.int(plan.id);
    hasher.int(plan.kind);
    hasher.int(plan.x);
    hasher.int(plan.y);
    hasher.int(plan.tries);
    hasher.int(plan.ids.length);
    for (const id of plan.ids) hasher.int(id);
    for (const id of plan.flankers) hasher.int(id);
  }
}
