// SPDX-License-Identifier: Apache-2.0
// Turn play on screen (sim turns.ts; .context/turn-based.md): a tap moves the
// acting agent within its reach or fires on an enemy tapped; the turn bar
// shows whose turn it is and holds Overwatch, Frag and End turn; the reachable
// tiles are drawn for the acting agent, and each enemy it could fire on shows
// its hit chance.

import { TURNS } from '#theme/content/combat.ts';
import { AGENT, HOSTILE, SIDE_SQUAD, TURNS_LOST, TURNS_WON, issue, moveCost, reachFrom, shotChance, turnBusy, unitById, type Unit } from '../sim/index.ts';
import { $ } from './dom.ts';
import { badgeLayer } from './overlays.ts';
import { hostileNear } from './orders.ts';
import { setSelection } from './selection.ts';
import { rig, scene, selected } from './stage.ts';
import { game } from './state.ts';
import { toast } from './status.ts';
import { intelShown } from './visibility.ts';
import { settings } from './settings.ts';
import { mm } from './view/kit.ts';
import { unitY } from './height.ts';

/** The agent who acts on a tap: the first selected with points left. */
export function actor(): Unit | null {
  const world = game.world;
  if (!world.turn || world.turn.side !== SIDE_SQUAD) return null;
  for (const id of [...selected].sort((a, b) => a - b)) {
    const unit = unitById(world, id);
    if (unit && unit.kind === AGENT && unit.hp > 0 && unit.ap > 0) return unit;
  }
  return null;
}

/** A tap at (x, z) metres in turn play: fire on the enemy there, throw the
 *  armed frag there, or walk there. */
export function turnTap(x: number, z: number): void {
  const world = game.world;
  const turn = world.turn!;
  if (turn.side !== SIDE_SQUAD || turnBusy(world)) {
    toast("Wait for the gangs' turn to finish");
    return;
  }
  const unit = actor();
  if (!unit) {
    toast(selected.size ? 'That agent has no points left: pick another, or End turn' : 'Select an agent');
    return;
  }
  const px = Math.round(x * 1000);
  const py = Math.round(z * 1000);
  if (game.turnFrag) {
    game.turnFrag = false;
    issue(world, { t: 'turn', act: 'throw', id: unit.id, x: px, y: py });
    if (!world.turn?.act) toast('No frag throw there');
    return;
  }
  const foe = hostileNear(x, z);
  const target = foe !== null ? unitById(world, foe) : undefined;
  if (target) {
    const chance = shotChance(world, unit, target);
    if (!chance) {
      toast('No shot at them from here');
      return;
    }
    issue(world, { t: 'turn', act: 'shoot', id: unit.id, target: target.id });
    return;
  }
  const points = moveCost(world, unit, Math.floor(x), Math.floor(z));
  if (!points) {
    toast('Out of reach this turn');
    return;
  }
  if (points > unit.ap) {
    toast('A dash takes both points');
    return;
  }
  issue(world, { t: 'turn', act: 'move', id: unit.id, x: px, y: py });
}

/** Wire the turn bar's buttons. */
export function setupTurnBar(): void {
  $('tWatchBtn').addEventListener('click', () => {
    const unit = actor();
    if (!unit || turnBusy(game.world)) return;
    issue(game.world, { t: 'turn', act: 'watch', id: unit.id });
    toast('On overwatch: fires at the first enemy that moves in sight');
  });
  $('tFragBtn').addEventListener('click', () => {
    const unit = actor();
    if (!unit || !unit.frags) {
      toast(unit ? 'No frags left' : 'Select an agent with points');
      return;
    }
    game.turnFrag = !game.turnFrag;
    toast(game.turnFrag ? 'Frag: tap where it should land (1 point, ends their turn)' : 'Frag cancelled');
  });
  $('tEndBtn').addEventListener('click', () => {
    if (turnBusy(game.world)) return;
    game.turnFrag = false;
    issue(game.world, { t: 'turn', act: 'end', id: 0 });
  });
}

const hitPool: HTMLDivElement[] = [];
let reachKey = '';

/** Every frame in turn play: the bar, the next agent picked, the reachable tiles, the hit chances. */
export function syncTurnPlay(): void {
  const world = game.world;
  const turn = world.turn;
  const bar = $('turnBar');
  bar.hidden = !turn;
  if (!turn) {
    if (reachKey) scene.showReach(null, null, 0, 0, 0);
    reachKey = '';
    return;
  }
  const busy = turnBusy(world);
  const gangsLeft = world.units.filter((u) => u.kind === HOSTILE && u.hp > 0).length;
  $('turnText').textContent =
    turn.state === TURNS_WON ? 'Area cleared' : turn.state === TURNS_LOST ? 'Squad lost' : `Round ${turn.round} · ${turn.side === SIDE_SQUAD ? 'Your turn' : "Gangs' turn"} · ${gangsLeft} left`;
  for (const id of ['tWatchBtn', 'tFragBtn', 'tEndBtn']) ($(id) as HTMLButtonElement).disabled = busy || turn.side !== SIDE_SQUAD;
  $('tFragBtn').classList.toggle('on', game.turnFrag);
  // the acting agent spent: pick the next with points
  if (turn.side === SIDE_SQUAD && !busy && !actor()) {
    const next = world.units.find((u) => u.kind === AGENT && u.hp > 0 && u.ap > 0);
    if (next) setSelection([next.id]);
  }
  const unit = busy ? null : actor();
  const key = unit ? `${unit.id}:${unit.x}:${unit.y}:${unit.ap}:${world.tick}` : '';
  if (key.split(':').slice(0, 4).join() !== reachKey.split(':').slice(0, 4).join()) {
    reachKey = key;
    scene.showReach(world.map, unit ? reachFrom(world, unit, TURNS.move * 2) : null, TURNS.move, TURNS.move * 2, unit ? unit.ap : 0);
  }
  // hit chances over the enemies the acting agent could fire on
  let k = 0;
  if (unit) {
    for (const foe of world.units) {
      if (foe.kind !== HOSTILE || foe.hp <= 0 || !intelShown(world, settings.fogMode, foe.x, foe.y)) continue;
      const chance = shotChance(world, unit, foe);
      if (!chance) continue;
      const p = rig.project(mm(foe.x), unitY(world.map, foe, foe.x, foe.y) + 2.2, mm(foe.y));
      if (p.z > 1) continue;
      let el = hitPool[k];
      if (!el) {
        el = document.createElement('div');
        el.className = 'hitpct';
        badgeLayer.appendChild(el);
        hitPool[k] = el;
      }
      el.style.display = 'block';
      el.style.left = `${p.x}px`;
      el.style.top = `${p.y}px`;
      el.textContent = `${chance}%`;
      k++;
    }
  }
  for (let i = k; i < hitPool.length; i++) hitPool[i].style.display = 'none';
}
