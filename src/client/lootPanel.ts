// Picking up weapons: what a body dropped, who should get it, and the pick-up
// list the player ticks.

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
import { intelShown } from './visibility.ts';

/**
 * The weapons lying by one body near a ground point (metres): the body nearest
 * the tap, or the body a tapped drop fell from. Empty when there is none.
 */
export function bodyLoot(x: number, z: number, reach = 1.6): Drop[] {
  const seen = (drop: Drop): boolean => intelShown(game.world, settings.fogMode, drop.x, drop.y);
  let from = 0;
  let bd = reach * reach;
  for (const unit of game.world.units) {
    if (unit.hp > 0 || !game.world.drops.some((loot) => loot.from === unit.id)) continue;
    const dd = (mm(unit.x) - x) ** 2 + (mm(unit.y) - z) ** 2;
    if (dd < bd) {
      bd = dd;
      from = unit.id;
    }
  }
  if (!from) {
    const id = dropNear(x, z);
    const picked = id !== null ? game.world.drops.find((candidate) => candidate.id === id) : undefined;
    if (!picked) return [];
    if (!picked.from) return [picked];
    from = picked.from;
  }
  return game.world.drops.filter((loot) => loot.from === from && seen(loot));
}

/** Who a pick-up list goes to: the selected agent nearest the body, else the nearest living agent. */
export function looter(drop: Drop): Unit | undefined {
  const pool = agents(game.world).filter((other) => other.hp > 0 && !other.ride && (selected.size === 0 || selected.has(other.id)));
  let best: Unit | undefined;
  let bd = Infinity;
  for (const unit of pool) {
    const dd = (unit.x - drop.x) ** 2 + (unit.y - drop.y) ** 2;
    if (dd < bd) {
      bd = dd;
      best = unit;
    }
  }
  return best;
}

/** Open the pick-up list for the weapons by one body. */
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

export function renderLoot(): void {
  const agent = unitById(game.world, game.lootAgent);
  const box = $('lootList');
  box.textContent = '';
  if (!agent) return;
  const build = agent.build >= 0 ? AGENT_BUILDS[agent.build] : undefined;
  $('lootWho').textContent = `${build ? build.label : 'Agent'} carries ${loadOf(agent)} of ${capacityOf(agent)} kg, ${agent.inv.length} of ${CARRY_MAX} slots. Pick what to take; each pick is fetched in turn.`;
  let kg = loadOf(agent);
  let freeSlots = agent.inv.length;
  const have = new Set(agent.inv);
  for (const drop of game.lootDrops) {
    const wk = WEAPONS[drop.weapon];
    const row = document.createElement('label');
    row.className = 'lootRow';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.dataset.drop = String(drop.id);
    let why = '';
    if (have.has(drop.weapon)) why = 'already has one';
    else if (freeSlots >= CARRY_MAX) why = 'no free slot';
    else if (kg + wk.kg > capacityOf(agent)) why = 'too heavy';
    cb.disabled = why !== '' || !canCarry(agent, drop.weapon);
    // tick what fits, in order, so one press takes the sensible set
    if (!cb.disabled) {
      cb.checked = true;
      kg += wk.kg;
      freeSlots++;
      have.add(drop.weapon);
    }
    cb.addEventListener('change', renderLootCount);
    row.append(cb, ` ${wk.label}: ${drop.ammo} rounds, ${wk.kg} kg${why ? ` (${why})` : ''}`);
    box.append(row);
  }
  renderLootCount();
}

export function renderLootCount(): void {
  const checkedCount = document.querySelectorAll('#lootList input:checked').length;
  ($('lootTakeBtn') as HTMLButtonElement).disabled = checkedCount === 0;
  $('lootTakeBtn').textContent = checkedCount ? `Take ${checkedCount}` : 'Take';
}

export function takeLoot(): void {
  const ids = [...document.querySelectorAll<HTMLInputElement>('#lootList input:checked')].map((box) => Number(box.dataset.drop));
  closeSheets();
  if (!ids.length || !unitById(game.world, game.lootAgent)) return;
  issue(game.world, { t: 'loot', ids: [game.lootAgent], drops: ids });
  const drop = game.world.drops.find((candidate) => candidate.id === ids[0]);
  if (drop) scene.flashMarker(mm(drop.x), mm(drop.y));
  toast(`Fetching ${ids.length} weapon${ids.length > 1 ? 's' : ''}`);
}

export function pickup(drop: number): void {
  if (selected.size === 0) return;
  const dropRecord = game.world.drops.find((candidate) => candidate.id === drop);
  if (!dropRecord) return;
  issue(game.world, { t: 'pickup', ids: [...selected].sort((a, b) => a - b), drop });
  scene.flashMarker(mm(dropRecord.x), mm(dropRecord.y));
  toast(`Fetch the ${WEAPONS[dropRecord.weapon].label.toLowerCase()}`);
}
