// SPDX-License-Identifier: Apache-2.0
// The turn mode on screen (sim ../sim/turns.ts; rules ../rules/README.md): a
// tap moves the acting agent within its reach or fires on an enemy tapped; the
// turn bar shows whose turn it is and holds Overwatch, Frag and End turn; the
// reachable tiles are drawn for the acting agent, and each enemy it could fire
// on shows its hit chance. The clock runs only while an action plays out or the
// gangs take their turn, and contact never pauses it.

import { TURNS } from '#theme/content/combat.ts';
import { AGENT, HOSTILE, issue, unitById, type Unit, type World } from '../../../sim/index.ts';
import { SIDE_SQUAD, TURNS_LOST, TURNS_WON, moveCost, reachFrom, seat, shotChance, turnBusy, turnOf } from '../sim/turns.ts';
import type { ClientMode } from '../../../client/clientMode.ts';
import { $ } from '../../../client/dom.ts';
import { badgeLayer } from '../../../client/overlays.ts';
import { hostileNear } from '../../../client/orders.ts';
import { setSelection } from '../../../client/selection.ts';
import { rig, scene, selected } from '../../../client/stage.ts';
import { game } from '../../../client/state.ts';
import { toast } from '../../../client/status.ts';
import { intelShown } from '../../../client/visibility.ts';
import { settings } from '../../../client/settings.ts';
import { mm } from '../../../client/view/kit.ts';
import { unitY } from '../../../client/height.ts';
import { ReachView } from './reachView.ts';

/** The next tap throws a frag. */
let fragArmed = false;

/** The agent who acts on a tap: the first selected with points left. */
export function actor(): Unit | null {
  const world = game.world;
  if (turnOf(world)?.side !== SIDE_SQUAD) return null;
  for (const id of [...selected].sort((a, b) => a - b)) {
    const unit = unitById(world, id);
    if (unit && unit.kind === AGENT && unit.hp > 0 && seat(world, unit).ap > 0) return unit;
  }
  return null;
}

/** A tap at (x, z) metres in turn play: fire on the enemy there, throw the
 *  armed frag there, or walk there. */
function turnTap(x: number, z: number): boolean {
  const world = game.world;
  const turn = turnOf(world);
  if (!turn) return false;
  if (turn.side !== SIDE_SQUAD || turnBusy(world)) {
    toast("Wait for the gangs' turn to finish");
    return true;
  }
  const unit = actor();
  if (!unit) {
    toast(selected.size ? 'That agent has no points left: pick another, or End turn' : 'Select an agent');
    return true;
  }
  const px = Math.round(x * 1000);
  const py = Math.round(z * 1000);
  if (fragArmed) {
    fragArmed = false;
    issue(world, { t: 'mode', act: 'throw', id: unit.id, x: px, y: py });
    if (!turnOf(world)?.act) toast('No frag throw there');
    return true;
  }
  const foe = hostileNear(x, z);
  const target = foe !== null ? unitById(world, foe) : undefined;
  if (target) {
    const chance = shotChance(world, unit, target);
    if (!chance) {
      toast('No shot at them from here');
      return true;
    }
    issue(world, { t: 'mode', act: 'shoot', id: unit.id, target: target.id });
    return true;
  }
  const points = moveCost(world, unit, Math.floor(x), Math.floor(z));
  if (!points) {
    toast('Out of reach this turn');
    return true;
  }
  if (points > seat(world, unit).ap) {
    toast('A dash takes both points');
    return true;
  }
  issue(world, { t: 'mode', act: 'move', id: unit.id, x: px, y: py });
  return true;
}

const CSS = `
#turnBar { position: fixed; left: 50%; top: calc(env(safe-area-inset-top) + 58px); transform: translateX(-50%); z-index: 6; display: flex; gap: 6px; align-items: center; background: rgba(20,22,28,0.85); border-radius: 10px; padding: 5px 8px; color: #e8e8ea; font-size: 13px; white-space: nowrap; }
#turnBar[hidden] { display: none; }
#turnBar span { padding: 0 6px; font-weight: 600; }
.hitpct { position: absolute; transform: translate(-50%, -100%); font-size: 12px; font-weight: 700; color: #111; background: #ffd166; border-radius: 6px; padding: 0 5px; line-height: 17px; }
`;

let built = false;

/** Put the turn bar on the page and wire its buttons; once. */
function buildTurnBar(): void {
  if (built) return;
  built = true;
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  const bar = document.createElement('div');
  bar.id = 'turnBar';
  bar.hidden = true;
  bar.innerHTML =
    '<span id="turnText"></span>' +
    '<button id="tWatchBtn" title="Overwatch: the acting agent uses its points to watch; it fires on the first enemy that moves in sight during the gangs\' turn, at 15 points less">Overwatch</button>' +
    '<button id="tFragBtn" title="Frag: the next tap throws one (1 point; ends that agent\'s turn)">Frag</button>' +
    '<button id="tEndBtn" title="End the squad\'s turn: the gangs move">End turn</button>';
  document.body.appendChild(bar);
  $('tWatchBtn').addEventListener('click', () => {
    const unit = actor();
    if (!unit || turnBusy(game.world)) return;
    issue(game.world, { t: 'mode', act: 'watch', id: unit.id });
    toast('On overwatch: fires at the first enemy that moves in sight');
  });
  $('tFragBtn').addEventListener('click', () => {
    const unit = actor();
    if (!unit || !unit.frags) {
      toast(unit ? 'No frags left' : 'Select an agent with points');
      return;
    }
    fragArmed = !fragArmed;
    toast(fragArmed ? 'Frag: tap where it should land (1 point, ends their turn)' : 'Frag cancelled');
  });
  $('tEndBtn').addEventListener('click', () => {
    if (turnBusy(game.world)) return;
    fragArmed = false;
    issue(game.world, { t: 'mode', act: 'end', id: 0 });
  });
}

const hitPool: HTMLDivElement[] = [];
const reach = new ReachView();
let reachKey = '';

function hideHits(from: number): void {
  for (let i = from; i < hitPool.length; i++) hitPool[i].style.display = 'none';
}

/** Every frame in turn play: the bar, the next agent picked, the reachable tiles, the hit chances. */
function syncTurnPlay(): void {
  const world = game.world;
  const turn = turnOf(world);
  if (!turn) return;
  const busy = turnBusy(world);
  const gangsLeft = world.units.filter((u) => u.kind === HOSTILE && u.hp > 0).length;
  $('turnText').textContent =
    turn.state === TURNS_WON ? 'Area cleared' : turn.state === TURNS_LOST ? 'Squad lost' : `Round ${turn.round} · ${turn.side === SIDE_SQUAD ? 'Your turn' : "Gangs' turn"} · ${gangsLeft} left`;
  for (const id of ['tWatchBtn', 'tFragBtn', 'tEndBtn']) ($(id) as HTMLButtonElement).disabled = busy || turn.side !== SIDE_SQUAD;
  $('tFragBtn').classList.toggle('on', fragArmed);
  // the acting agent spent: pick the next with points
  if (turn.side === SIDE_SQUAD && !busy && !actor()) {
    const next = world.units.find((u) => u.kind === AGENT && u.hp > 0 && seat(world, u).ap > 0);
    if (next) setSelection([next.id]);
  }
  const unit = busy ? null : actor();
  const points = unit ? seat(world, unit).ap : 0;
  const key = unit ? `${unit.id}:${unit.x}:${unit.y}:${points}` : '';
  if (key !== reachKey) {
    reachKey = key;
    reach.show(scene.scene, world.map, unit ? reachFrom(world, unit, TURNS.move * 2) : null, TURNS.move, TURNS.move * 2, points);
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
  hideHits(k);
}

export const TURN_CLIENT: ClientMode = {
  id: 'turns',
  enter() {
    buildTurnBar();
    $('turnBar').hidden = false;
    fragArmed = false;
    reachKey = '';
    // smoke-test hook (tools/smoke-turns.mjs)
    const hook = (window as unknown as { graybox?: Record<string, unknown> }).graybox;
    if (hook) hook.turns = { tap: turnTap, moveCost: (id: number, tx: number, ty: number) => moveCost(game.world, unitById(game.world, id)!, tx, ty) };
  },
  leave() {
    $('turnBar').hidden = true;
    fragArmed = false;
    reachKey = '';
    reach.show(scene.scene, null, null, 0, 0, 0);
    hideHits(0);
  },
  sync: syncTurnPlay,
  tap: turnTap,
  ticking: (world: World) => turnBusy(world),
  pausesOnContact: false,
};
