// Status buttons and notices: toasts, the WANTED, awareness and zone buttons,
// incidents the player knows about, and the test helper that makes an event.

import { $ } from './dom.ts';
import { rig, history } from './stage.ts';
import { game } from './state.ts';
import { AGENT, wantedLevel, POLICE, awareness, zoneAlarm, HOSTILE, issue } from '../sim/index.ts';
import { AWARE } from '../content/combat.ts';
import { settings } from './settings.ts';
import { mm, incidentView } from './scene.ts';
import { jump } from './cameraViews.ts';
import { EVENT_KINDS } from '../content/events.ts';


export function toast(msg: string, ms = 2200): void {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout((toast as unknown as { h: number }).h);
  (toast as unknown as { h: number }).h = window.setTimeout(() => t.classList.remove('show'), ms);
}

export function pushHistory(): void {
  const t = rig.t;
  const last = history[history.length - 1];
  if (last && Math.hypot(last.x - t.x, last.z - t.z) < 2) return;
  history.push({ x: t.x, z: t.z, yaw: t.yaw, pitch: t.pitch, dist: t.dist });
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
  for (const u of game.world.units) {
    if (u.kind !== AGENT || u.hp <= 0) continue;
    if (u.wanted > game.world.tick) {
      left = Math.max(left, u.wanted - game.world.tick);
      live.add(u.id);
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
    const engaged = game.world.units.some((v) => v.kind === POLICE && v.hp > 0 && v.target && live.has(v.target));
    btn.classList.toggle('engaged', engaged);
  }
  document.querySelectorAll<HTMLButtonElement>('#squadRow .agentChip').forEach((b) => {
    b.classList.toggle('wanted', game.world.opts.police && live.has(Number(b.dataset.id)));
  });
}

/** The awareness button: how alarmed the most alarmed gang is. Hidden while nobody suspects a thing. */
export function updateAware(): void {
  const a = awareness(game.world);
  const btn = $('awareBtn');
  const who = a.police ? 'POLICE ' : '';
  const label = a.level === 3 ? `${who}HUNTED` : a.level === 2 ? `${who}KNOWN ${Math.ceil(a.left / 20)}s` : a.level === 1 ? `${who}SUSPICIOUS` : '';
  const fill = a.level === 1 ? Math.round((a.meter / AWARE.max) * 100) : 0;
  const key = `${a.level}|${label}|${fill}`;
  if (key === game.awareKey) return;
  if (a.level === 1 && !game.awareKey.startsWith('1|'))
    toast(a.police ? 'Police have noticed an Aggressive agent and are getting suspicious. Covert agents pass unnoticed.' : 'A watchful gang has noticed one of your Covert agents and is getting suspicious.', 3500);
  game.awareKey = key;
  btn.style.display = a.level ? '' : 'none';
  $('awareText').textContent = label;
  btn.classList.toggle('known', a.level === 2);
  btn.classList.toggle('hunted', a.level === 3);
  btn.style.setProperty('--fill', `${fill}%`);
  const them = a.police ? 'Police' : 'A gang';
  btn.title =
    a.level === 3
      ? `${them} ${a.police ? 'are' : 'is'} hunting your squad. Get out of sight and the hunt is called off.`
      : a.level === 2
        ? `${them} would know your agents on sight, Covert or not, until this runs out. Tap to look at them.`
        : a.police
          ? 'Police have noticed an Aggressive agent and are getting suspicious. Ease off the stance or get out of their view.'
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
  const a = awareness(game.world);
  if (!a.level) return null;
  const c = game.world.units.find((u) => u.kind === AGENT && u.hp > 0);
  let best: { x: number; z: number } | null = null;
  let bd = Infinity;
  for (const u of game.world.units) {
    if ((u.kind !== HOSTILE && u.kind !== POLICE) || u.hp <= 0 || u.group !== a.group) continue;
    if (settings.fogMode !== 'off' && !game.world.vision.vis[Math.floor(u.y / 1000) * game.world.map.w + Math.floor(u.x / 1000)]) continue;
    const d = c ? Math.hypot(u.x - c.x, u.y - c.y) : 0;
    if (d < bd) {
      bd = d;
      best = { x: mm(u.x), z: mm(u.y) };
    }
  }
  return best;
}

export function nearestOfficer(): { x: number; z: number } | null {
  const c = game.world.units.find((u) => u.kind === AGENT && u.hp > 0);
  let best: { x: number; z: number } | null = null;
  let bd = Infinity;
  for (const u of game.world.units) {
    if (u.kind !== POLICE || u.hp <= 0) continue;
    if (settings.fogMode !== 'off' && !game.world.vision.vis[Math.floor(u.y / 1000) * game.world.map.w + Math.floor(u.x / 1000)]) continue;
    const d = c ? (u.x - c.x) ** 2 + (u.y - c.y) ** 2 : 0;
    if (d < bd) {
      bd = d;
      best = { x: mm(u.x), z: mm(u.y) };
    }
  }
  return best;
}

/** Incidents the player knows about, where they appear to be (metres). */
export function knownIncidents(): { id: number; kind: number; x: number; z: number; echo: boolean }[] {
  const out: { id: number; kind: number; x: number; z: number; echo: boolean }[] = [];
  for (const inc of game.world.incidents) {
    const v = incidentView(game.world, inc, settings.fogMode !== 'off');
    if (!v) continue;
    const echo = v === 'echo';
    out.push({ id: inc.id, kind: inc.kind, x: mm(echo ? inc.ex : inc.x), z: mm(echo ? inc.ey : inc.y), echo });
  }
  return out;
}

export function jumpToAlert(): void {
  const list = knownIncidents();
  const inc = list[list.length - 1];
  if (!inc) return toast('No active alerts');
  jump(inc.x, inc.z, Math.min(rig.t.dist, 45));
}

/** Test helper: make an event happen at a map point (metres). Logged like any order. */
export function makeEvent(kind: number, x: number, z: number): void {
  const k = EVENT_KINDS[kind];
  if (!k) return;
  issue(game.world, { t: 'event', kind, x: Math.round(x * 1000), y: Math.round(z * 1000) });
  toast(`${k.label} made here`);
}
