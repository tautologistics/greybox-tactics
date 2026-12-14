// The frame loop: stepping the simulation at a fixed rate, pausing on contact,
// sounds, and refreshing the scene, minimap and HUD every frame.

import { scene, rig, sound, incidentsHeard, seenIncidents, carried, downSeen, selected, mini } from './stage.ts';
import { refreshButtons, syncExitBtn } from './controls.ts';
import { TICK_HZ, AGENT, HOSTILE, POLICE, DRIVEN, TICK_MS, step, unitById, CIVILIAN } from '../sim/index.ts';
import { game } from './state.ts';
import { STANCES, WEAPONS } from '../content/combat.ts';
import { settings } from './settings.ts';
import { $ } from './dom.ts';
import { toast, knownIncidents, updateWanted, updateAware, updateZone } from './status.ts';
import { mm } from './scene.ts';
import { EVENT_KINDS } from '../content/events.ts';
import type { SirenSrc } from './sound.ts';
import { snapshotPrev, watchMission, updateObjective } from './missionHud.ts';
import { syncRange } from './worldSetup.ts';
import { syncHoldBtn } from './orders.ts';
import { keyboardCamera } from './keyboard.ts';
import { selectionCentre, agentList } from './selection.ts';
import { drawOverlays, updatePuck } from './overlays.ts';
import { showPlace } from './settingsSheet.ts';


export function resize(): void {
  const w = window.innerWidth;
  const h = window.innerHeight;
  scene.resize(w, h);
  rig.resize(w, h);
  refreshButtons();
}

export const FIGHT_OVER = 20 * TICK_HZ;

/** Game time after one contact pause before another can happen. */
export function checkContact(): boolean {
  const w = game.world;
  const m = w.map;
  let inSight = 0;
  // a squad passing as people on the street isn't in a fight with gangs who haven't made it
  const armed = w.units.some((u) => u.kind === AGENT && u.hp > 0 && !u.ride && STANCES[u.stance].id !== 'covert');
  for (const u of w.units) {
    if ((u.kind !== HOSTILE && u.kind !== POLICE) || u.hp <= 0) continue;
    if (!u.alert && (u.kind === POLICE || !armed)) continue;
    const tx = Math.floor(u.x / 1000);
    const ty = Math.floor(u.y / 1000);
    if (tx < 0 || ty < 0 || tx >= m.w || ty >= m.h || !w.vision.vis[ty * m.w + tx]) continue;
    inSight++;
  }
  const hurt = w.squadHurtTick > game.lastHurtSeen && w.squadHurtTick >= 0;
  if (hurt) game.lastHurtSeen = w.squadHurtTick;
  if (!inSight && !hurt) return false;
  // stop once when a fight starts, not again for every newcomer while it goes on
  const ongoing = w.tick - game.lastFightTick <= FIGHT_OVER;
  game.lastFightTick = w.tick;
  if (!ongoing) sound.cue('contact');
  if (ongoing || settings.onContact === 'off') return false;
  const what = !inSight ? 'Squad under fire' : `Contact: ${inSight} ${inSight === 1 ? 'enemy' : 'enemies'} in sight`;
  if (settings.onContact === 'slow') {
    if (game.speed > 0.25) {
      game.speed = 0.25;
      refreshButtons();
    }
    toast(`${what}. Slowed to ¼×.`, 3500);
    return false;
  }
  game.paused = true;
  refreshButtons();
  toast(`${what}. Paused: give orders, then press ▶ to carry on.`, 4500);
  return true;
}

/** Shots, blasts and sirens since the last frame, heard from where the camera looks. */
export function playSounds(): void {
  sound.listen(rig.c.x, rig.c.z, rig.c.yaw);
  const m = game.world.map;
  const hidden = (x: number, y: number): boolean => {
    if (settings.fogMode === 'off') return false;
    const tx = Math.floor(x / 1000);
    const ty = Math.floor(y / 1000);
    return tx < 0 || ty < 0 || tx >= m.w || ty >= m.h || !game.world.vision.vis[ty * m.w + tx];
  };
  let top = game.lastShotHeard;
  for (const s of game.world.shots) {
    if (s.tick <= game.lastShotHeard) continue;
    if (s.tick > top) top = s.tick;
    sound.shot(WEAPONS[s.weapon]?.id ?? 'pistol', mm(s.x0), mm(s.y0), hidden(s.x0, s.y0));
  }
  game.lastShotHeard = top;
  for (const inc of game.world.incidents) {
    if (incidentsHeard.has(inc.id)) continue;
    incidentsHeard.add(inc.id);
    if (game.world.tick - inc.tick > 10) continue; // already going when the city was built or loaded
    const x = mm(inc.x);
    const z = mm(inc.y);
    const muf = hidden(inc.x, inc.y);
    const id = EVENT_KINDS[inc.kind]?.id;
    if (id === 'explosion') sound.boom(x, z, muf);
    else if (id === 'crash') sound.crash(x, z, muf);
    else if (id === 'alarm') sound.alarm(x, z, muf);
    else if (id === 'fire') sound.ignite(x, z, muf);
  }
  const sirens: SirenSrc[] = [];
  if (!game.paused) {
    for (const v of game.world.vehicles) {
      if (!v.unload || v.mode !== DRIVEN || v.wreck || (v.role !== 1 && v.role !== 3 && v.role !== 4)) continue;
      sirens.push({ id: v.id, kind: v.role, x: mm(v.x), z: mm(v.y), muffled: hidden(v.x, v.y) });
    }
  }
  sound.sirensUpdate(sirens);
}

export function frame(now: number): void {
  const dt = Math.min(0.1, (now - game.lastT) / 1000);
  game.lastT = now;
  game.fps = game.fps * 0.95 + (dt > 0 ? 1 / dt : 60) * 0.05;

  if (!game.paused) {
    game.acc += dt * 1000 * game.speed;
    let n = 0;
    while (game.acc >= TICK_MS && n < 8) {
      snapshotPrev();
      const t0 = performance.now();
      step(game.world);
      game.tickCost = game.tickCost * 0.9 + (performance.now() - t0) * 0.1;
      game.acc -= TICK_MS;
      n++;
      if (checkContact()) {
        game.acc = 0;
        break;
      }
    }
    if (n === 8) game.acc = 0;
  }
  if (game.prev.length !== game.world.units.length * 2) snapshotPrev();
  if (game.rangeMode && game.world.tick % 10 === 0) syncRange();
  syncExitBtn();
  syncHoldBtn();
  const alpha = Math.min(1, game.acc / TICK_MS);

  keyboardCamera(dt);
  if (game.follow) {
    const c = selectionCentre();
    if (c) {
      rig.t.x = c[0];
      rig.t.z = c[1];
    } else game.follow = false;
  }
  rig.update(dt);

  if (game.previewHold > 0) {
    game.previewHold -= dt;
    if (game.previewHold <= 0 && game.mode !== 'facing') scene.setPreview(null, false);
  }

  playSounds();

  // alerts
  const known = knownIncidents();
  for (const inc of known) {
    const key = inc.echo ? -inc.id : inc.id;
    if (seenIncidents.has(inc.id) || seenIncidents.has(key)) continue;
    seenIncidents.add(key);
    if (!inc.echo) seenIncidents.add(inc.id);
    const label = EVENT_KINDS[inc.kind]?.label ?? 'Alert';
    toast(`${label} ${inc.echo ? 'heard' : 'spotted'}. Press J or tap ! to jump there.`);
  }
  // pickups
  for (const id of agentList()) {
    const u = unitById(game.world, id);
    if (!u) continue;
    const had = carried.get(id);
    if (had !== undefined && u.inv.length > had) {
      toast(`Agent ${agentList().indexOf(id) + 1} picked up the ${WEAPONS[u.inv[u.inv.length - 1]].label.toLowerCase()}`);
      game.pickups++;
    }
    carried.set(id, u.inv.length);
  }
  watchMission();
  // police: a new car on its way is heard as sirens
  if (game.world.squads.length > game.squadsSeen) toast('Sirens: police arriving');
  game.squadsSeen = game.world.squads.length;
  // casualties
  for (const u of game.world.units) {
    if (u.hp > 0 || u.kind === CIVILIAN || downSeen.has(u.id)) continue;
    downSeen.add(u.id);
    if (u.kind === AGENT) {
      selected.delete(u.id);
      toast(`Agent ${agentList().indexOf(u.id) + 1} is down`);
      sound.cue('down');
      refreshButtons();
    } else if (u.kind === POLICE) {
      if (settings.fogMode === 'off' || game.world.vision.vis[Math.floor(u.y / 1000) * game.world.map.w + Math.floor(u.x / 1000)]) toast('Officer down');
    } else if (settings.fogMode === 'off' || game.world.vision.vis[Math.floor(u.y / 1000) * game.world.map.w + Math.floor(u.x / 1000)]) {
      const left = game.world.units.filter((v) => v.kind === HOSTILE && v.hp > 0).length;
      toast(left ? `Hostile down. ${left} left.` : 'All hostiles down');
    }
  }
  game.chipT += dt;
  if (game.chipT > 0.2) {
    game.chipT = 0;
    updateObjective();
    document.querySelectorAll<HTMLButtonElement>('#squadRow .agentChip').forEach((b) => {
      const u = unitById(game.world, Number(b.dataset.id));
      if (!u) return;
      const f = Math.max(0, u.hp) / u.maxHp;
      b.style.setProperty('--hp', `${(f * 100).toFixed(0)}%`);
      b.style.setProperty('--hpc', `hsl(${(f * 120).toFixed(0)} 80% 50%)`);
      b.classList.toggle('dead', u.hp <= 0);
      const n = agentList().indexOf(u.id) + 1;
      const label = u.reloading ? 'RLD' : u.weapon >= 0 ? WEAPONS[u.weapon].short : '';
      if (b.dataset.w !== label) {
        b.dataset.w = label;
        b.innerHTML = label ? `${n}<small>${label}</small>` : String(n);
      }
      b.title = `Agent ${n}: ${u.inv.map((k) => `${WEAPONS[k].label} ${u.ammo[k]}/${WEAPONS[k].mag}`).join(', ') || 'unarmed'}`;
      b.classList.toggle('reloading', !!u.reloading);
    });
  }
  updateWanted();
  updateAware();
  updateZone();
  $('alertCount').textContent = String(known.length);
  $('alertBtn').classList.toggle('hot', known.length > 0);
  scene.updateFog();

  scene.syncUnits(game.prev, alpha, selected, settings.paths, game.paused);
  scene.syncVehicles(game.prevCars, alpha, selected);
  scene.syncTransit(alpha, selected);
  scene.updateDuties(selected, game.dutyPreview);
  scene.updateIncidents();
  scene.render(rig.camera, dt, now / 1000);
  drawOverlays(alpha);
  updatePuck();
  if (!game.miniHeld || !mini.view) mini.view = settings.miniTurn ? { x: rig.c.x, z: rig.c.z, yaw: rig.c.yaw } : null;
  mini.draw(selected, rig.footprint(), now / 1000);

  showPlace();
  const secs = Math.floor(game.world.tick / 20);
  $('clock').textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
  game.statT += dt;
  const st = $('stats');
  st.style.display = settings.stats ? 'block' : 'none';
  if (settings.stats && game.statT > 0.25) {
    game.statT = 0;
    st.textContent =
      `tick ${game.world.tick}  fps ${game.fps.toFixed(0)}\n` +
      `units ${game.world.units.length}  paths ${game.world.stats.pathsTotal}\n` +
      `sim ${game.tickCost.toFixed(3)} ms/tick\n` +
      `pitch ${((rig.c.pitch * 180) / Math.PI).toFixed(0)}°  dist ${rig.c.dist.toFixed(0)} m\n` +
      `hostiles ${game.world.units.filter((u) => u.kind === HOSTILE && u.hp > 0).length} alive, ${game.world.units.filter((u) => u.kind === HOSTILE && u.alert && u.hp > 0).length} alert\n` +
      `police ${game.world.units.filter((u) => u.kind === POLICE && u.hp > 0).length} on the streets, ${game.world.dispatches.length} on the way\n` +
      `explored ${((game.world.vision.seen.reduce((a, b) => a + b, 0) * 100) / game.world.vision.seen.length).toFixed(1)}%`;
  }
  requestAnimationFrame(frame);
}

/** Start-up wiring for this part of the interface; main.ts runs each part's in turn. */
export function setupLoop(): void {
  window.addEventListener('resize', resize);
}
