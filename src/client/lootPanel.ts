// Picking up weapons: tapping weapons on the ground opens a list of everything
// lying at that spot. Tapping a weapon in the list sends an agent for it; Pick up
// all at the top sends one agent for everything it can carry, fetched in turn.

import { type Drop, type Unit, agents, unitById, loadOf, capacityOf, canCarry, issue } from '../sim/index.ts';
import { settings } from './settings.ts';
import { game } from './state.ts';
import { mm } from './view/kit.ts';
import { dropNear } from './orders.ts';
import { selected, scene } from './stage.ts';
import { toast } from './status.ts';
import { openSheet, closeSheets } from './sheets.ts';
import { $ } from './dom.ts';
import { AGENT_BUILDS } from '../content/agents.ts';
import { CARRY_MAX, WEAPONS } from '../content/combat.ts';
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

/** Who fetches from a spot: the selected agent nearest it, else the nearest agent on foot. */
export function looter(drop: Drop): Unit | undefined {
  const pool = agents(game.world).filter((other) => other.hp > 0 && !other.ride && (selected.size === 0 || selected.has(other.id)));
  let best: Unit | undefined;
  let nearest = Infinity;
  for (const unit of pool) {
    const distanceSq = (unit.x - drop.x) ** 2 + (unit.y - drop.y) ** 2;
    if (distanceSq < nearest) {
      nearest = distanceSq;
      best = unit;
    }
  }
  return best;
}

/** Open the pick-up list for the weapons at one spot. */
export function openLoot(drops: Drop[]): void {
  const agent = looter(drops[0]);
  if (!agent) {
    toast('Nobody free to pick these up');
    return;
  }
  game.lootDrops = drops;
  game.lootAgent = agent.id;
  renderLoot();
  openSheet('lootSheet');
}

/** Why the agent can't take this weapon now, or '' when it can. */
function cannotTakeReason(agent: Unit, weapon: number): string {
  if (agent.inv.includes(weapon)) return 'already has one';
  if (agent.inv.length >= CARRY_MAX) return 'no free slot';
  if (loadOf(agent) + WEAPONS[weapon].kg > capacityOf(agent)) return 'too heavy';
  return canCarry(agent, weapon) ? '' : "can't carry";
}

/**
 * The weapons Pick up all fetches, in list order: each one that still fits once the
 * ones before it are taken. Checked here rather than left to the sim so the button can
 * say how many will come back.
 */
function weaponsThatFit(agent: Unit, drops: Drop[]): Drop[] {
  let kg = loadOf(agent);
  let slots = agent.inv.length;
  const carried = new Set(agent.inv);
  const fit: Drop[] = [];
  for (const drop of drops) {
    const weapon = WEAPONS[drop.weapon];
    if (carried.has(drop.weapon) || slots >= CARRY_MAX || kg + weapon.kg > capacityOf(agent)) continue;
    fit.push(drop);
    kg += weapon.kg;
    slots++;
    carried.add(drop.weapon);
  }
  return fit;
}

export function renderLoot(): void {
  const agent = unitById(game.world, game.lootAgent);
  const list = $('lootList');
  list.textContent = '';
  if (!agent) return;
  const build = agent.build >= 0 ? AGENT_BUILDS[agent.build] : undefined;
  $('lootWho').textContent = `${build ? build.label : 'Agent'} carries ${loadOf(agent)} of ${capacityOf(agent)} kg, ${agent.inv.length} of ${CARRY_MAX} slots. Tap a weapon to fetch it.`;
  for (const drop of game.lootDrops) {
    const weapon = WEAPONS[drop.weapon];
    const reason = cannotTakeReason(agent, drop.weapon);
    const row = document.createElement('button');
    row.className = 'lootRow';
    row.dataset.drop = String(drop.id);
    row.disabled = reason !== '';
    row.textContent = `${weapon.label}: ${drop.ammo} rounds, ${weapon.kg} kg${reason ? ` (${reason})` : ''}`;
    row.addEventListener('click', () => sendLooter([drop]));
    list.append(row);
  }
  const fit = weaponsThatFit(agent, game.lootDrops);
  const all = $('lootAllBtn') as HTMLButtonElement;
  all.disabled = fit.length === 0;
  all.textContent = fit.length === game.lootDrops.length ? 'Pick up all' : `Pick up all that fit (${fit.length})`;
}

/** Send the list's agent for these weapons in order, and close the list. */
function sendLooter(drops: Drop[]): void {
  closeSheets();
  if (!drops.length || !unitById(game.world, game.lootAgent)) return;
  issue(game.world, { t: 'loot', ids: [game.lootAgent], drops: drops.map((drop) => drop.id) });
  scene.flashMarker(mm(drops[0].x), mm(drops[0].y));
  toast(drops.length === 1 ? `Fetching the ${WEAPONS[drops[0].weapon].label.toLowerCase()}` : `Fetching ${drops.length} weapons`);
}

/** Pick up all: everything at the spot the agent can carry. */
export function takeAllLoot(): void {
  const agent = unitById(game.world, game.lootAgent);
  if (agent) sendLooter(weaponsThatFit(agent, game.lootDrops));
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
