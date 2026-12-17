// SPDX-License-Identifier: Apache-2.0
// Picking up weapons: tapping weapons on the ground opens a list of everything
// lying at that spot. Tapping a weapon sends the selected agent it suits best and
// who has room for it; Pick up all shares the whole spot out the same way, each
// agent fetching its share in turn. With nobody selected, every agent on foot counts.

import { type Drop, type Unit, agents, loadOf, capacityOf, canCarry, issue } from '../sim/index.ts';
import { settings } from './settings.ts';
import { game } from './state.ts';
import { mm } from './view/kit.ts';
import { dropNear } from './orders.ts';
import { selected, scene } from './stage.ts';
import { toast } from './status.ts';
import { openSheet, closeSheets } from './sheets.ts';
import { $ } from './dom.ts';
import { AGENT_BUILDS } from '#theme/content/agents.ts';
import { CARRY_MAX, LOOT_PICK, WEAPONS } from '#theme/content/combat.ts';
import { dropShown } from './visibility.ts';

/**
 * How far (metres) from the tapped pile a weapon can lie and still count as the same
 * spot. A body's guns scatter up to half a metre (see dropWeapons), so this takes in
 * one body's whole kit and anything dropped right beside it.
 */
const SPOT_RADIUS = 1.5;

/**
 * The weapons lying at the spot nearest a ground point (metres). The spot is the body
 * nearest the tap when it has guns by it, else the nearest shown weapon. Empty when
 * there is none within reach.
 */
export function lootAtSpot(x: number, z: number, reach = 1.6): Drop[] {
  const world = game.world;
  const shown = (drop: Drop): boolean => dropShown(world, settings.fogMode, drop);
  let spot: { x: number; y: number } | undefined;
  let nearest = reach * reach;
  for (const unit of world.units) {
    if (unit.hp > 0 || !world.drops.some((drop) => drop.from === unit.id && shown(drop))) continue;
    const distanceSq = (mm(unit.x) - x) ** 2 + (mm(unit.y) - z) ** 2;
    if (distanceSq < nearest) {
      nearest = distanceSq;
      spot = unit;
    }
  }
  if (!spot) {
    const id = dropNear(x, z);
    spot = id !== null ? world.drops.find((drop) => drop.id === id) : undefined;
    if (!spot) return [];
  }
  const centre = spot;
  return world.drops.filter((drop) => shown(drop) && (drop.x - centre.x) ** 2 + (drop.y - centre.y) ** 2 <= (SPOT_RADIUS * 1000) ** 2);
}

/** Agents who may be sent: the selected agents on foot, or every agent on foot when none is selected. */
function lootCandidates(): Unit[] {
  return agents(game.world).filter((agent) => agent.hp > 0 && !agent.ride && (selected.size === 0 || selected.has(agent.id)));
}

/** What an agent would be carrying once its planned pick-ups are in hand. */
interface PlannedKit {
  agent: Unit;
  weapons: number[];
  kg: number;
}

function planFor(agent: Unit): PlannedKit {
  return { agent, weapons: [...agent.inv], kg: loadOf(agent) };
}

function fits(plan: PlannedKit, weapon: number): boolean {
  return !plan.weapons.includes(weapon) && plan.weapons.length < CARRY_MAX && plan.kg + WEAPONS[weapon].kg <= capacityOf(plan.agent);
}

// Range bands for "does this agent already have a gun for this job": a second SMG adds
// little to someone holding a machine pistol, while a long rifle gives them reach.
const SHORT_RANGE_MM = LOOT_PICK.short;
const LONG_RANGE_MM = LOOT_PICK.long;
function rangeBand(weapon: number): number {
  const range = WEAPONS[weapon].range;
  return range < SHORT_RANGE_MM ? 0 : range > LONG_RANGE_MM ? 2 : 1;
}

/**
 * How well a weapon suits an agent, higher is better. In order of weight:
 * - it fills a gap: the agent has nothing in that range band yet;
 * - aim: a long gun rewards a good shot, while a shotgun's spread forgives a poor one;
 * - load: the agent stays furthest below the weight that starts to slow it down;
 * - distance: the nearer agent, as a tie-break.
 */
function suitability(plan: PlannedKit, drop: Drop): number {
  const band = rangeBand(drop.weapon);
  const fillsGap = plan.weapons.every((weapon) => rangeBand(weapon) !== band) ? 1 : 0;
  const build = plan.agent.build >= 0 ? AGENT_BUILDS[plan.agent.build] : undefined;
  const aimAboveAverage = (build ? build.stats.aim : LOOT_PICK.averageAim) - LOOT_PICK.averageAim;
  const aimFit = band === 2 ? aimAboveAverage : band === 0 ? -aimAboveAverage : 0;
  const loadShare = (plan.kg + WEAPONS[drop.weapon].kg) / capacityOf(plan.agent);
  const distanceM = Math.hypot(plan.agent.x - drop.x, plan.agent.y - drop.y) / 1000;
  return fillsGap * LOOT_PICK.gap + aimFit * LOOT_PICK.aim - loadShare * LOOT_PICK.load - distanceM / LOOT_PICK.perMetre;
}

/**
 * Who fetches which weapon. Heaviest weapons are placed first, since they have the
 * fewest agents with room for them; each goes to the most suitable agent who still has
 * room once the weapons already given out are counted. Weapons nobody can carry are left out.
 */
export function planPickups(drops: Drop[]): Map<Drop, Unit> {
  const plans = lootCandidates().map(planFor);
  const assigned = new Map<Drop, Unit>();
  const heaviestFirst = [...drops].sort((a, b) => WEAPONS[b.weapon].kg - WEAPONS[a.weapon].kg || a.id - b.id);
  for (const drop of heaviestFirst) {
    let best: PlannedKit | undefined;
    let bestScore = -Infinity;
    for (const plan of plans) {
      if (!fits(plan, drop.weapon) || !canCarry(plan.agent, drop.weapon)) continue;
      const score = suitability(plan, drop);
      if (score > bestScore) {
        bestScore = score;
        best = plan;
      }
    }
    if (!best) continue;
    assigned.set(drop, best.agent);
    best.weapons.push(drop.weapon);
    best.kg += WEAPONS[drop.weapon].kg;
  }
  return assigned;
}

/** The agent's number on its chip (1 for the first agent). */
function agentNumber(agent: Unit): number {
  return agents(game.world).findIndex((other) => other.id === agent.id) + 1;
}

/** Open the pick-up list for the weapons at one spot. */
export function openLoot(drops: Drop[]): void {
  if (!lootCandidates().length) {
    toast('Nobody free to pick these up');
    return;
  }
  game.lootDrops = drops;
  renderLoot();
  openSheet('lootSheet');
}

/** Why nobody can take this weapon now. */
function nobodyCanTakeReason(weapon: number): string {
  const candidates = lootCandidates();
  if (candidates.every((agent) => agent.inv.includes(weapon))) return candidates.length > 1 ? 'all have one' : 'already has one';
  if (candidates.every((agent) => agent.inv.length >= CARRY_MAX)) return 'no free slot';
  return 'too heavy';
}

export function renderLoot(): void {
  const list = $('lootList');
  list.textContent = '';
  const candidates = lootCandidates();
  $('lootWho').textContent =
    candidates.length > 1
      ? `Tap a weapon to send the agent it suits best, out of the ${candidates.length} ${selected.size ? 'selected' : 'on foot'}.`
      : 'Tap a weapon to fetch it.';
  for (const drop of game.lootDrops) {
    const weapon = WEAPONS[drop.weapon];
    // who would take this one on its own, if tapped
    const taker = planPickups([drop]).get(drop);
    const row = document.createElement('button');
    row.className = 'lootRow';
    row.dataset.drop = String(drop.id);
    row.disabled = !taker;
    const who = taker ? `agent ${agentNumber(taker)}` : nobodyCanTakeReason(drop.weapon);
    row.textContent = `${weapon.label}: ${drop.ammo} rounds, ${weapon.kg} kg (${who})`;
    row.addEventListener('click', () => sendLooters([drop]));
    list.append(row);
  }
  const fitCount = planPickups(game.lootDrops).size;
  const all = $('lootAllBtn') as HTMLButtonElement;
  all.disabled = fitCount === 0;
  all.textContent = fitCount === game.lootDrops.length ? 'Pick up all' : `Pick up all that fit (${fitCount})`;
}

/** Share these weapons out among the agents who suit them, send each its list, and close. */
function sendLooters(drops: Drop[]): void {
  closeSheets();
  const plan = planPickups(drops);
  if (!plan.size) return;
  const byAgent = new Map<Unit, Drop[]>();
  // keep the list's order within each agent's run
  for (const drop of drops) {
    const agent = plan.get(drop);
    if (!agent) continue;
    if (!byAgent.has(agent)) byAgent.set(agent, []);
    byAgent.get(agent)!.push(drop);
  }
  for (const [agent, mine] of byAgent) issue(game.world, { t: 'loot', ids: [agent.id], drops: mine.map((drop) => drop.id) });
  scene.flashMarker(mm(drops[0].x), mm(drops[0].y));
  const first = [...plan.keys()][0];
  toast(
    plan.size === 1
      ? `Agent ${agentNumber(plan.get(first)!)} fetching the ${WEAPONS[first.weapon].label.toLowerCase()}`
      : `Fetching ${plan.size} weapons${byAgent.size > 1 ? `, ${byAgent.size} agents` : ''}`,
  );
}

/** Pick up all: everything at the spot that some agent has room for. */
export function takeAllLoot(): void {
  sendLooters(game.lootDrops);
}

/** Send the selection for one weapon (the nearest selected agent goes). */
export function pickup(drop: number): void {
  if (selected.size === 0) return;
  const dropRecord = game.world.drops.find((candidate) => candidate.id === drop);
  if (!dropRecord) return;
  issue(game.world, { t: 'pickup', ids: [...selected].sort((a, b) => a - b), drop });
  scene.flashMarker(mm(dropRecord.x), mm(dropRecord.y));
  toast(`Fetch the ${WEAPONS[dropRecord.weapon].label.toLowerCase()}`);
}
