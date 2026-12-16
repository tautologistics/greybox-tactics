// SPDX-License-Identifier: Apache-2.0
// Status buttons and notices: toasts, the WANTED, awareness and zone buttons,
// incidents the player knows about, and the test helper that makes an event.

import { $ } from './dom.ts';
import { rig, history } from './stage.ts';
import { game } from './state.ts';
import { AGENT, wantedLevel, POLICE, awareness, zoneAlarm, HOSTILE, issue } from '../sim/index.ts';
import { AWARE } from '#theme/content/combat.ts';
import { settings } from './settings.ts';
import { mm } from './view/kit.ts';
import { incidentView, intelShown } from './visibility.ts';
import { jumpCameraTo } from './cameraViews.ts';
import { EVENT_KINDS } from '#theme/content/events.ts';


export function toast(msg: string, ms = 2200): void {
  const toastEl = $('toast');
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout((toast as unknown as { h: number }).h);
  (toast as unknown as { h: number }).h = window.setTimeout(() => toastEl.classList.remove('show'), ms);
}

export function pushHistory(): void {
  const state = rig.target;
  const last = history[history.length - 1];
  if (last && Math.hypot(last.x - state.x, last.z - state.z) < 2) return;
  history.push({ x: state.x, z: state.z, yaw: state.yaw, pitch: state.pitch, dist: state.dist });
  if (history.length > 20) history.shift();
}

/** The WANTED button: shown while any agent is wanted and police are on. */
export function updateWanted(): void {
  if (game.world.wordAt > game.lastWord && game.world.wordAt >= game.world.tick - 20) {
    toast(`Word is out: ${game.world.wordN} more gang${game.world.wordN > 1 ? 's' : ''} know${game.world.wordN > 1 ? '' : 's'} your faces.`, 3500);
  }
  game.lastWord = game.world.wordAt;
  const btn = $('wantedBtn');
  let left = 0;
  const live = new Set<number>();
  for (const unit of game.world.units) {
    if (unit.kind !== AGENT || unit.hp <= 0) continue;
    if (unit.wanted > game.world.tick) {
      left = Math.max(left, unit.wanted - game.world.tick);
      live.add(unit.id);
    }
  }
  const lv = wantedLevel(game.world);
  const on = game.world.opts.police && (left > 0 || lv > 0);
  btn.style.display = on ? '' : 'none';
  if (lv > game.lastLevel && lv >= 2) toast(['', '', 'Wanted level 2: bigger police squads with SMGs, and more on the way.', 'Wanted level 3: armoured squads with rifles keep coming.', 'Wanted level 4: the city is throwing everything at you.'][lv], 4000);
  game.lastLevel = lv;
  if (on) {
    $('wantedStars').textContent = '★'.repeat(lv) + '☆'.repeat(4 - lv);
    $('wantedTime').textContent = left > 0 ? `${Math.ceil(left / 20)}s` : 'cooling';
    // officers fighting any agent, wanted or only recognised
    const agents = new Set(game.world.units.filter((unit) => unit.kind === AGENT && unit.hp > 0).map((unit) => unit.id));
    const engaged = game.world.units.some((other) => other.kind === POLICE && other.hp > 0 && other.target && agents.has(other.target));
    btn.classList.toggle('engaged', engaged);
  }
  document.querySelectorAll<HTMLButtonElement>('#squadRow .agentChip').forEach((button) => {
    button.classList.toggle('wanted', game.world.opts.police && live.has(Number(button.dataset.id)));
  });
}

/** The awareness button: how alarmed the most alarmed gang is. Hidden while nobody suspects a thing. */
export function updateAware(): void {
  const aware = awareness(game.world);
  const btn = $('awareBtn');
  const who = aware.police ? 'POLICE ' : '';
  const label = aware.level === 3 ? `${who}HUNTED` : aware.level === 2 ? `${who}KNOWN ${Math.ceil(aware.left / 20)}s` : aware.level === 1 ? `${who}SUSPICIOUS` : '';
  const fill = aware.level === 1 ? Math.round((aware.meter / AWARE.max) * 100) : 0;
  const key = `${aware.level}|${label}|${fill}`;
  if (key === game.awareKey) return;
  if (aware.level === 1 && !game.awareKey.startsWith('1|'))
    toast(aware.police ? 'Police have noticed a Pursue agent and are getting suspicious. Covert agents pass unnoticed.' : 'A watchful gang has noticed one of your Covert agents and is getting suspicious.', 3500);
  game.awareKey = key;
  btn.style.display = aware.level ? '' : 'none';
  $('awareText').textContent = label;
  btn.classList.toggle('known', aware.level === 2);
  btn.classList.toggle('hunted', aware.level === 3);
  btn.style.setProperty('--fill', `${fill}%`);
  const them = aware.police ? 'Police' : 'A gang';
  btn.title =
    aware.level === 3
      ? `${them} ${aware.police ? 'are' : 'is'} hunting your squad. Get out of sight and the hunt is called off.`
      : aware.level === 2
        ? `${them} would know your agents on sight, Covert or not, until this runs out. Tap to look at them.`
        : aware.police
          ? 'Police have noticed a Pursue agent and are getting suspicious. Ease off the stance or get out of their view.'
          : 'A watchful gang has noticed a Covert agent and is getting suspicious. Back off out of its view.';
}

/** The zone button: shown while an agent stands in a guarded zone, saying how deep. */
export function updateZone(): void {
  const z = zoneAlarm(game.world);
  const btn = $('zoneBtn');
  if (z.level === game.zoneKey) return;
  if (z.level === 1 && game.zoneKey === 0) toast('An agent is inside a guarded zone (red rings). The deeper you go, the faster they notice you; in the core they attack on sight.', 4500);
  if (z.level === 3 && game.zoneKey < 3) toast('Too close: the defenders attack on sight, Covert or not.', 3500);
  game.zoneKey = z.level;
  btn.style.display = z.level ? '' : 'none';
  btn.textContent = z.level === 3 ? 'TOO CLOSE' : z.level === 2 ? 'WARNING' : 'KEEP OUT';
  btn.className = `lvl${z.level}`;
  btn.title = 'An agent is inside a guarded zone. Tap to look at it.';
}

/** The nearest member of the most alarmed gang the squad can see. */
export function nearestAware(): { x: number; z: number } | null {
  const aware = awareness(game.world);
  if (!aware.level) return null;
  const other = game.world.units.find((other) => other.kind === AGENT && other.hp > 0);
  let best: { x: number; z: number } | null = null;
  let bd = Infinity;
  for (const unit of game.world.units) {
    if ((unit.kind !== HOSTILE && unit.kind !== POLICE) || unit.hp <= 0 || unit.group !== aware.group) continue;
    if (!intelShown(game.world, settings.fogMode, unit.x, unit.y)) continue;
    const distance = other ? Math.hypot(unit.x - other.x, unit.y - other.y) : 0;
    if (distance < bd) {
      bd = distance;
      best = { x: mm(unit.x), z: mm(unit.y) };
    }
  }
  return best;
}

export function nearestOfficer(): { x: number; z: number } | null {
  const other = game.world.units.find((other) => other.kind === AGENT && other.hp > 0);
  let best: { x: number; z: number } | null = null;
  let bd = Infinity;
  for (const unit of game.world.units) {
    if (unit.kind !== POLICE || unit.hp <= 0) continue;
    if (!intelShown(game.world, settings.fogMode, unit.x, unit.y)) continue;
    const distanceSq = other ? (unit.x - other.x) ** 2 + (unit.y - other.y) ** 2 : 0;
    if (distanceSq < bd) {
      bd = distanceSq;
      best = { x: mm(unit.x), z: mm(unit.y) };
    }
  }
  return best;
}

/** Incidents the player knows about, where they appear to be (metres). */
export function knownIncidents(): { id: number; kind: number; x: number; z: number; echo: boolean }[] {
  const out: { id: number; kind: number; x: number; z: number; echo: boolean }[] = [];
  for (const inc of game.world.incidents) {
    const view = incidentView(game.world, inc, settings.fogMode);
    if (!view) continue;
    const echo = view === 'echo';
    out.push({ id: inc.id, kind: inc.kind, x: mm(echo ? inc.ex : inc.x), z: mm(echo ? inc.ey : inc.y), echo });
  }
  return out;
}

export function jumpToAlert(): void {
  const list = knownIncidents();
  const inc = list[list.length - 1];
  if (!inc) return toast('No active alerts');
  jumpCameraTo(inc.x, inc.z, Math.min(rig.target.dist, 45));
}

/** Test helper: make an event happen at a map point (metres). Logged like any order. */
export function makeEvent(kind: number, x: number, z: number): void {
  const kindInfo = EVENT_KINDS[kind];
  if (!kindInfo) return;
  issue(game.world, { t: 'event', kind, x: Math.round(x * 1000), y: Math.round(z * 1000) });
  toast(`${kindInfo.label} made here`);
}
