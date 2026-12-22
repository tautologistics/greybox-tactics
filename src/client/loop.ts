// SPDX-License-Identifier: Apache-2.0
// The frame loop: stepping the simulation at a fixed rate, pausing on contact,
// sounds, and refreshing the scene, minimap and HUD every frame.

import { clientModeOf, modeTicking, syncClientMode } from './clientMode.ts';
import { drawEyesOn } from './eyesOn.ts';
import { scene, rig, sound, incidentsHeard, seenIncidents, carried, downSeen, selected, mini } from './stage.ts';
import { refreshButtons, syncExitBtn } from './controls.ts';
import { TICK_HZ, AGENT, HOSTILE, POLICE, DRIVEN, TICK_MS, step, unitById, CIVILIAN, CAR_AMBULANCE, CAR_FIRE, CAR_POLICE } from '../sim/index.ts';
import { game } from './state.ts';
import { STANCES, WEAPONS } from '#theme/content/combat.ts';
import { settings } from './settings.ts';
import { $ } from './dom.ts';
import { toast, knownIncidents, updateWanted, updateAware, updateZone } from './status.ts';
import { mm } from './view/kit.ts';
import { EVENT_KINDS } from '#theme/content/events.ts';
import type { SirenSrc } from './sound.ts';
import { snapshotPrev, watchMission, updateObjective } from './missionHud.ts';
import { syncRange } from './worldSetup.ts';
import { syncDetonateBtn, syncHoldBtn, throwPointAt } from './orders.ts';
import { keyboardCamera } from './keyboard.ts';
import { selectionAimPoint, agentList } from './selection.ts';
import { drawOverlays, updatePuck } from './overlays.ts';
import { showPlace } from './settingsSheet.ts';
import { intelShown } from './visibility.ts';


export function resize(): void {
  const width = window.innerWidth;
  const height = window.innerHeight;
  scene.resize(width, height);
  rig.resize(width, height);
  refreshButtons();
}

export const FIGHT_OVER = 20 * TICK_HZ;

/** Game time after one contact pause before another can happen. */
export function checkContact(): boolean {
  const world = game.world;
  // a mode whose clock waits on the player anyway (turn play) never pauses on contact
  if (clientModeOf(world).pausesOnContact === false) return false;
  const map = world.map;
  let inSight = 0;
  // a squad passing as people on the street isn't in a fight with gangs who haven't made it
  const armed = world.units.some((other) => other.kind === AGENT && other.hp > 0 && !other.ride && STANCES[other.stance].id !== 'covert');
  for (const unit of world.units) {
    if ((unit.kind !== HOSTILE && unit.kind !== POLICE) || unit.hp <= 0) continue;
    if (!unit.alert && (unit.kind === POLICE || !armed)) continue;
    const tx = Math.floor(unit.x / 1000);
    const ty = Math.floor(unit.y / 1000);
    if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h || !world.vision.vis[ty * map.w + tx]) continue;
    inSight++;
  }
  const hurt = world.squadHurtTick > game.lastHurtSeen && world.squadHurtTick >= 0;
  if (hurt) game.lastHurtSeen = world.squadHurtTick;
  if (!inSight && !hurt) return false;
  // stop once when a fight starts, not again for every newcomer while it goes on
  const ongoing = world.tick - game.lastFightTick <= FIGHT_OVER;
  game.lastFightTick = world.tick;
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
  sound.listen(rig.current.x, rig.current.z, rig.current.yaw);
  const map = game.world.map;
  const hidden = (x: number, y: number): boolean => {
    if (settings.fogMode === 'off') return false;
    const tx = Math.floor(x / 1000);
    const ty = Math.floor(y / 1000);
    return tx < 0 || ty < 0 || tx >= map.w || ty >= map.h || !game.world.vision.vis[ty * map.w + tx];
  };
  let top = game.lastShotHeard;
  for (const shot of game.world.shots) {
    if (shot.tick <= game.lastShotHeard) continue;
    if (shot.tick > top) top = shot.tick;
    sound.shot(WEAPONS[shot.weapon]?.id ?? 'pistol', mm(shot.x0), mm(shot.y0), hidden(shot.x0, shot.y0));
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
    for (const car of game.world.vehicles) {
      if (!car.unload || car.mode !== DRIVEN || car.wreck || (car.role !== CAR_POLICE && car.role !== CAR_FIRE && car.role !== CAR_AMBULANCE)) continue;
      sirens.push({ id: car.id, kind: car.role, x: mm(car.x), z: mm(car.y), muffled: hidden(car.x, car.y) });
    }
  }
  sound.sirensUpdate(sirens);
}

export function runFrame(now: number): void {
  if (game.lab) {
    // the animation lab draws its own scene; keep the clock current so the
    // game doesn't jump when it closes
    game.lastT = now;
    requestAnimationFrame(runFrame);
    return;
  }
  const dt = Math.min(0.1, (now - game.lastT) / 1000);
  game.lastT = now;
  game.fps = game.fps * 0.95 + (dt > 0 ? 1 / dt : 60) * 0.05;

  if (!game.paused) {
    game.acc += dt * 1000 * game.speed;
    let count = 0;
    // the mode says when its clock runs (turn play: only while an action plays out or the gangs move)
    if (!modeTicking(game.world)) game.acc = 0;
    while (game.acc >= TICK_MS && count < 8 && modeTicking(game.world)) {
      snapshotPrev();
      const t0 = performance.now();
      step(game.world);
      game.tickCost = game.tickCost * 0.9 + (performance.now() - t0) * 0.1;
      game.acc -= TICK_MS;
      count++;
      if (checkContact()) {
        game.acc = 0;
        break;
      }
    }
    if (count === 8) game.acc = 0;
  }
  if (game.prev.length !== game.world.units.length * 2) snapshotPrev();
  if (game.rangeMode && game.world.tick % 10 === 0) syncRange();
  syncExitBtn();
  syncHoldBtn();
  syncDetonateBtn();
  const alpha = Math.min(1, game.acc / TICK_MS);

  keyboardCamera(dt);
  if (game.follow) {
    const aim = selectionAimPoint();
    if (aim) {
      rig.target.x = aim[0];
      rig.target.z = aim[1];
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
    const other = unitById(game.world, id);
    if (!other) continue;
    const had = carried.get(id);
    if (had !== undefined && other.inv.length > had) {
      toast(`Agent ${agentList().indexOf(id) + 1} picked up the ${WEAPONS[other.inv[other.inv.length - 1]].label.toLowerCase()}`);
      game.pickups++;
    }
    carried.set(id, other.inv.length);
  }
  watchMission();
  // police: a new car on its way is heard as sirens
  if (game.world.squads.length > game.squadsSeen) toast('Sirens: police arriving');
  game.squadsSeen = game.world.squads.length;
  // casualties
  for (const unit of game.world.units) {
    if (unit.hp > 0 || unit.kind === CIVILIAN || downSeen.has(unit.id)) continue;
    downSeen.add(unit.id);
    if (unit.kind === AGENT) {
      selected.delete(unit.id);
      toast(`Agent ${agentList().indexOf(unit.id) + 1} is down`);
      sound.cue('down');
      refreshButtons();
    } else if (unit.kind === POLICE) {
      if (intelShown(game.world, settings.fogMode, unit.x, unit.y)) toast('Officer down');
    } else if (intelShown(game.world, settings.fogMode, unit.x, unit.y)) {
      const left = game.world.units.filter((hostile) => hostile.kind === HOSTILE && hostile.hp > 0).length;
      toast(left ? `Hostile down. ${left} left.` : 'All hostiles down');
    }
  }
  game.chipT += dt;
  if (game.chipT > 0.2) {
    game.chipT = 0;
    updateObjective();
    document.querySelectorAll<HTMLButtonElement>('#squadRow .agentChip').forEach((button) => {
      const unit = unitById(game.world, Number(button.dataset.id));
      if (!unit) return;
      const healthFraction = Math.max(0, unit.hp) / unit.maxHp;
      button.style.setProperty('--hp', `${(healthFraction * 100).toFixed(0)}%`);
      button.style.setProperty('--hpc', `hsl(${(healthFraction * 120).toFixed(0)} 80% 50%)`);
      button.classList.toggle('dead', unit.hp <= 0);
      const number = agentList().indexOf(unit.id) + 1;
      const label = unit.reloading ? 'RLD' : unit.weapon >= 0 ? WEAPONS[unit.weapon].short : '';
      if (button.dataset.w !== label) {
        button.dataset.w = label;
        button.innerHTML = label ? `${number}<small>${label}</small>` : String(number);
      }
      button.title = `Agent ${number}: ${unit.inv.map((weapon) => `${WEAPONS[weapon].label} ${unit.ammo[weapon]}/${WEAPONS[weapon].mag}`).join(', ') || 'unarmed'}`;
      button.classList.toggle('reloading', !!unit.reloading);
    });
  }
  updateWanted();
  updateAware();
  updateZone();
  $('alertCount').textContent = String(known.length);
  $('alertBtn').classList.toggle('hot', known.length > 0);
  scene.updateFog();

  scene.animatedFigures = settings.animFigures;
  scene.tracerEvery = settings.tracers ? settings.tracerEvery : 0;
  scene.flyTracers(game.paused ? 0 : dt * game.speed);
  scene.syncUnits(game.prev, alpha, selected, settings.paths, game.paused, game.paused ? 0 : dt * game.speed, rig.target.x, rig.target.z);
  scene.syncVehicles(game.prevCars, alpha, selected);
  scene.syncTransit(alpha, selected);
  scene.updateDuties(selected, game.dutyPreview);
  const aimAt = game.aimTouch ?? (game.mouseIn ? { x: game.mouseX, y: game.mouseY } : null);
  scene.syncThrowAim(game.prev, alpha, selected, game.throwArmed, aimAt && game.throwArmed ? throwPointAt(aimAt.x, aimAt.y) : null);
  scene.updateIncidents();
  scene.render(rig.camera, dt, now / 1000);
  drawEyesOn(game.prev, alpha);
  drawOverlays(alpha);
  syncClientMode(game.world);
  updatePuck();
  if (!game.miniHeld || !mini.view) mini.view = settings.miniTurn ? { x: rig.current.x, z: rig.current.z, yaw: rig.current.yaw } : null;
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
      `pitch ${((rig.current.pitch * 180) / Math.PI).toFixed(0)}°  dist ${rig.current.dist.toFixed(0)} m\n` +
      `hostiles ${game.world.units.filter((person) => person.kind === HOSTILE && person.hp > 0).length} alive, ${game.world.units.filter((person) => person.kind === HOSTILE && person.alert && person.hp > 0).length} alert\n` +
      `police ${game.world.units.filter((person) => person.kind === POLICE && person.hp > 0).length} on the streets, ${game.world.dispatches.length} on the way\n` +
      `explored ${((game.world.vision.seen.reduce((sum, tile) => sum + tile, 0) * 100) / game.world.vision.seen.length).toFixed(1)}%`;
  }
  requestAnimationFrame(runFrame);
}

/** Start-up wiring for this part of the interface; main.ts runs each part's in turn. */
export function setupLoop(): void {
  window.addEventListener('resize', resize);
}
