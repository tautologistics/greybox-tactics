// Picking up weapons: what a body dropped, who should get it, and the pick-up
// list the player ticks.

import { type Drop, type Unit, agents, unitById, loadOf, capacityOf, canCarry, issue } from '../sim/index.ts';
import { settings } from './settings.ts';
import { game } from './state.ts';
import { mm } from './scene.ts';
import { dropNear } from './orders.ts';
import { selected, scene } from './stage.ts';
import { toast } from './status.ts';
import { openSheet, closeSheets } from './sheets.ts';
import { $ } from './dom.ts';
import { AGENT_BUILDS } from '../content/agents.ts';
import { CARRY_MAX, WEAPONS } from '../content/combat.ts';

/**
 * The weapons lying by one body near a ground point (metres): the body nearest
 * the tap, or the body a tapped drop fell from. Empty when there is none.
 */
export function bodyLoot(x: number, z: number, reach = 1.6): Drop[] {
  const seen = (d: Drop) => settings.fogMode === 'off' || game.world.vision.vis[Math.floor(d.y / 1000) * game.world.map.w + Math.floor(d.x / 1000)];
  let from = 0;
  let bd = reach * reach;
  for (const u of game.world.units) {
    if (u.hp > 0 || !game.world.drops.some((d) => d.from === u.id)) continue;
    const dd = (mm(u.x) - x) ** 2 + (mm(u.y) - z) ** 2;
    if (dd < bd) {
      bd = dd;
      from = u.id;
    }
  }
  if (!from) {
    const id = dropNear(x, z);
    const d = id !== null ? game.world.drops.find((v) => v.id === id) : undefined;
    if (!d) return [];
    if (!d.from) return [d];
    from = d.from;
  }
  return game.world.drops.filter((d) => d.from === from && seen(d));
}

/** Who a pick-up list goes to: the selected agent nearest the body, else the nearest living agent. */
export function looter(d: Drop): Unit | undefined {
  const pool = agents(game.world).filter((u) => u.hp > 0 && !u.ride && (selected.size === 0 || selected.has(u.id)));
  let best: Unit | undefined;
  let bd = Infinity;
  for (const u of pool) {
    const dd = (u.x - d.x) ** 2 + (u.y - d.y) ** 2;
    if (dd < bd) {
      bd = dd;
      best = u;
    }
  }
  return best;
}

/** Open the pick-up list for the weapons by one body. */
export function openLoot(drops: Drop[]): void {
  const a = looter(drops[0]);
  if (!a) {
    toast('Nobody free to pick these up');
    return;
  }
  game.lootDrops = drops;
  game.lootAgent = a.id;
  renderLoot();
  openSheet('lootSheet');
}

export function renderLoot(): void {
  const a = unitById(game.world, game.lootAgent);
  const box = $('lootList');
  box.textContent = '';
  if (!a) return;
  const b = a.build >= 0 ? AGENT_BUILDS[a.build] : undefined;
  $('lootWho').textContent = `${b ? b.label : 'Agent'} carries ${loadOf(a)} of ${capacityOf(a)} kg, ${a.inv.length} of ${CARRY_MAX} slots. Pick what to take; each pick is fetched in turn.`;
  let kg = loadOf(a);
  let n = a.inv.length;
  const have = new Set(a.inv);
  for (const d of game.lootDrops) {
    const wk = WEAPONS[d.weapon];
    const row = document.createElement('label');
    row.className = 'lootRow';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.dataset.drop = String(d.id);
    let why = '';
    if (have.has(d.weapon)) why = 'already has one';
    else if (n >= CARRY_MAX) why = 'no free slot';
    else if (kg + wk.kg > capacityOf(a)) why = 'too heavy';
    cb.disabled = why !== '' || !canCarry(a, d.weapon);
    // tick what fits, in order, so one press takes the sensible set
    if (!cb.disabled) {
      cb.checked = true;
      kg += wk.kg;
      n++;
      have.add(d.weapon);
    }
    cb.addEventListener('change', renderLootCount);
    row.append(cb, ` ${wk.label}: ${d.ammo} rounds, ${wk.kg} kg${why ? ` (${why})` : ''}`);
    box.append(row);
  }
  renderLootCount();
}

export function renderLootCount(): void {
  const n = document.querySelectorAll('#lootList input:checked').length;
  ($('lootTakeBtn') as HTMLButtonElement).disabled = n === 0;
  $('lootTakeBtn').textContent = n ? `Take ${n}` : 'Take';
}

export function takeLoot(): void {
  const ids = [...document.querySelectorAll<HTMLInputElement>('#lootList input:checked')].map((c) => Number(c.dataset.drop));
  closeSheets();
  if (!ids.length || !unitById(game.world, game.lootAgent)) return;
  issue(game.world, { t: 'loot', ids: [game.lootAgent], drops: ids });
  const d = game.world.drops.find((v) => v.id === ids[0]);
  if (d) scene.flashMarker(mm(d.x), mm(d.y));
  toast(`Fetching ${ids.length} weapon${ids.length > 1 ? 's' : ''}`);
}

export function pickup(drop: number): void {
  if (selected.size === 0) return;
  const d = game.world.drops.find((v) => v.id === drop);
  if (!d) return;
  issue(game.world, { t: 'pickup', ids: [...selected].sort((a, b) => a - b), drop });
  scene.flashMarker(mm(d.x), mm(d.y));
  toast(`Fetch the ${WEAPONS[d.weapon].label.toLowerCase()}`);
}
