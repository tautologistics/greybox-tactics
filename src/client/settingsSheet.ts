// SPDX-License-Identifier: Apache-2.0
// The settings sheet and the buttons that start over: every setting's control,
// the place name under the minimap, and new city, restart and replay.

import { $ } from './dom.ts';
import { settings, type Settings, saveSettings } from './settings.ts';
import { game } from './state.ts';
import { rig, scene, mini, sound, MAX_AGENTS } from './stage.ts';
import { landmarkAt, DISTRICTS, districtAt, LANDMARKS, zoneAlarm, issue, AGENT, makeReplay } from '../sim/index.ts';
import { type FogMode, FOG_MODES } from './visibility.ts';
import { sunStart, type SunSettings } from './view/lighting.ts';
import { makeEvent, nearestAware, toast, nearestOfficer } from './status.ts';
import { closeSheets } from './sheets.ts';
import { takeAllLoot } from './lootPanel.ts';
import { jumpCameraTo } from './cameraViews.ts';
import { jumpToObjective, snapshotPrev } from './missionHud.ts';
import { newWorld } from './worldSetup.ts';
import { setPaused, buildSquadChips, refreshButtons } from './controls.ts';
import { agentList } from './selection.ts';
import { changes } from './tuning.ts';
import { loadTune, saveTune } from './animLab/savedTune.ts';
import { bodyLook, setBodyLook, setBodyModel, sizeNote } from './animLab/bodyLook.ts';
import { makeStandIn, type BodyLook } from './animLab/skinnedBody.ts';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as THREE from 'three';

export function syncSettingsForm(): void {
  ($('sLeftMove') as HTMLInputElement).checked = settings.leftMove;
  ($('sPaths') as HTMLInputElement).checked = settings.paths;
  ($('sOrtho') as HTMLInputElement).checked = settings.ortho;
  ($('sEdge') as HTMLInputElement).checked = settings.edge;
  ($('sWheelPan') as HTMLInputElement).checked = settings.wheelPan;
  ($('sWheelTilt') as HTMLInputElement).checked = settings.wheelTilt;
  ($('sInvTilt') as HTMLInputElement).checked = settings.invertTilt;
  ($('sInvRot') as HTMLInputElement).checked = settings.invertRotate;
  ($('sFog') as HTMLSelectElement).value = settings.fogMode;
  ($('sStats') as HTMLInputElement).checked = settings.stats;
  ($('sInc') as HTMLInputElement).checked = settings.incidents;
  ($('sPolice') as HTMLInputElement).checked = settings.police;
  ($('sMission') as HTMLInputElement).checked = settings.mission;
  ($('sLookouts') as HTMLInputElement).checked = settings.lookouts;
  ($('sAutoPickup') as HTMLInputElement).checked = settings.autoPickup;
  ($('sArrivals') as HTMLInputElement).checked = settings.arrivals;
  ($('sCorrupt') as HTMLInputElement).checked = settings.corrupt;
  ($('sEms') as HTMLInputElement).checked = settings.ems;
  ($('sSound') as HTMLInputElement).checked = settings.sound;
  ($('sVolume') as HTMLInputElement).value = String(settings.volume);
  ($('sXray') as HTMLInputElement).checked = settings.xray;
  ($('sMiniTurn') as HTMLInputElement).checked = settings.miniTurn;
  ($('sContact') as HTMLSelectElement).value = settings.onContact;
  ($('sLighting') as HTMLSelectElement).value = settings.lighting;
  showSun();
  ($('sCivs') as HTMLSelectElement).value = String(settings.civs);
  ($('sHostiles') as HTMLSelectElement).value = String(settings.hostiles);
  ($('sTraffic') as HTMLSelectElement).value = String(settings.traffic);
  ($('sHideouts') as HTMLSelectElement).value = String(settings.hideouts);
  ($('sSize') as HTMLSelectElement).value = String(settings.mapSize);
  ($('sMiniLarge') as HTMLInputElement).checked = settings.miniLarge;
  ($('sAnimFigures') as HTMLInputElement).checked = settings.animFigures;
  ($('sTracers') as HTMLInputElement).checked = settings.tracers;
  // the lab keeps this switch with its own settings, so the two can't disagree
  ($('sWorkings') as HTMLInputElement).checked = loadTune().showWorkings;
  ($('sBodyLook') as HTMLSelectElement).value = bodyLook.look;
  $('sBodyModelName').textContent = bodyLook.modelName ? `(now: ${bodyLook.modelName}, ${sizeNote(bodyLook.modelSize!)})` : '';
  ($('sTracerEvery') as HTMLInputElement).value = String(settings.tracerEvery);
  ($('sSeed') as HTMLInputElement).value = String(settings.seed);
  ($('sLevel') as HTMLInputElement).value = String(settings.level);
}

/** Volume from either slider (0 to 100). Raising it while muted turns sound back on,
 *  since that is what someone reaching for the slider wants. */
function setVolume(value: number): void {
  settings.volume = Math.max(0, Math.min(100, value || 0));
  sound.setVolume(settings.volume / 100);
  if (!settings.sound && settings.volume > 0) {
    settings.sound = true;
    sound.setEnabled(true);
    sound.unlock();
  }
  saveSettings();
  showSound();
}

/** The mute button and volume slider beside the speed buttons mirror
 *  Settings > Sound and Volume, so both places always agree. */
export function showSound(): void {
  ($('sSound') as HTMLInputElement).checked = settings.sound;
  ($('sVolume') as HTMLInputElement).value = String(settings.volume);
  ($('volSlider') as HTMLInputElement).value = String(settings.volume);
  const mute = $('muteBtn');
  const silent = !settings.sound || settings.volume === 0;
  mute.textContent = silent ? '🔇' : '🔊';
  mute.classList.toggle('on', silent);
  mute.title = settings.sound ? 'Mute sound' : 'Turn sound on';
  mute.setAttribute('aria-label', mute.title);
}

/** The Sun sliders and the Sun setting each moves. */
const SUN_SLIDERS: [string, keyof SunSettings][] = [
  ['sSunHeight', 'height'],
  ['sSunTurn', 'turn'],
  ['sSunBright', 'brightness'],
  ['sSkyBright', 'sky'],
];

/** Put the Sun settings on their sliders, with each value beside its name. */
function showSun(): void {
  const sun = settings.sun;
  for (const [id, key] of SUN_SLIDERS) ($(id) as HTMLInputElement).value = String(sun[key]);
  $('sSunHeightVal').textContent = `${Math.round(sun.height)}°`;
  $('sSunTurnVal').textContent = `${Math.round(sun.turn)}°`;
  $('sSunBrightVal').textContent = sun.brightness.toFixed(2);
  $('sSkyBrightVal').textContent = sun.sky.toFixed(2);
}

export const bindCheck = (id: string, key: keyof Settings, after?: () => void): void => {
  $(id).addEventListener('change', (event) => {
    (settings as unknown as Record<string, boolean>)[key] = (event.target as HTMLInputElement).checked;
    saveSettings();
    after?.();
  });
};

/** The district and landmark under the middle of the view, under the minimap. */
export function showPlace(): void {
  const map = game.world.map;
  const tx = Math.floor(rig.current.x);
  const tz = Math.floor(rig.current.z);
  let text = '';
  if (map.districts && tx >= 0 && tz >= 0 && tx < map.w && tz < map.h) {
    const lm = landmarkAt(map, tx, tz);
    text = DISTRICTS[districtAt(map, tx, tz)] + (lm ? ` · ${LANDMARKS[lm.kind]}` : '');
  }
  if (text === game.placeShown) return;
  game.placeShown = text;
  $('place').textContent = text;
}

export function sizeMinimap(): void {
  const el = $<HTMLCanvasElement>('mini');
  const small = window.innerWidth < 480;
  el.classList.toggle('small', small);
  el.classList.toggle('large', !small && settings.miniLarge);
  const px = small ? 192 : settings.miniLarge ? 440 : 296;
  if (el.width !== px) el.width = el.height = px;
}

/** Start-up wiring for this part of the interface; main.ts runs each part's in turn. */
export function setupSettingsSheet(): void {
  bindCheck('sLeftMove', 'leftMove');
  bindCheck('sPaths', 'paths');
  bindCheck('sOrtho', 'ortho', () => (rig.useOrtho = settings.ortho));
  bindCheck('sEdge', 'edge');
  bindCheck('sWheelPan', 'wheelPan');
  bindCheck('sWheelTilt', 'wheelTilt');
  bindCheck('sInvTilt', 'invertTilt');
  bindCheck('sInvRot', 'invertRotate');
  $('sFog').addEventListener('change', (event) => {
    const mode = (event.target as HTMLSelectElement).value as FogMode;
    settings.fogMode = FOG_MODES.includes(mode) ? mode : 'explored';
    saveSettings();
    scene.fogMode = mini.fogMode = settings.fogMode;
    scene.updateFog();
  });
  document.querySelectorAll<HTMLButtonElement>('[data-event]').forEach((button) =>
    button.addEventListener('click', () => {
      makeEvent(Number(button.dataset.event), rig.target.x, rig.target.z);
      closeSheets();
    }),
  );
  bindCheck('sStats', 'stats');
  bindCheck('sInc', 'incidents');
  bindCheck('sPolice', 'police');
  bindCheck('sMission', 'mission');
  bindCheck('sLookouts', 'lookouts');
  bindCheck('sAutoPickup', 'autoPickup');
  bindCheck('sArrivals', 'arrivals');
  bindCheck('sCorrupt', 'corrupt');
  bindCheck('sEms', 'ems');
  bindCheck('sSound', 'sound', () => {
    sound.setEnabled(settings.sound);
    if (settings.sound) sound.unlock();
    showSound();
  });
  $('sVolume').addEventListener('input', (event) => setVolume(Number((event.target as HTMLInputElement).value)));
  $('volSlider').addEventListener('input', (event) => setVolume(Number((event.target as HTMLInputElement).value)));
  // let go of the slider so arrow keys move the camera again
  $('volSlider').addEventListener('change', (event) => (event.target as HTMLInputElement).blur());
  $('muteBtn').addEventListener('click', () => {
    settings.sound = !settings.sound;
    sound.setEnabled(settings.sound);
    if (settings.sound) sound.unlock();
    saveSettings();
    showSound();
  });
  showSound();
  $('lootAllBtn').addEventListener('click', takeAllLoot);
  bindCheck('sXray', 'xray', () => (scene.xray = settings.xray));
  bindCheck('sMiniTurn', 'miniTurn');
  $('sLighting').addEventListener('change', (event) => {
    const choice = (event.target as HTMLSelectElement).value;
    settings.lighting = choice === 'day' || choice === 'night' ? choice : 'dusk';
    // a Lighting setting starts the sun where it puts it
    settings.sun = sunStart(settings.lighting);
    scene.setLighting(settings.lighting, settings.sun);
    showSun();
    saveSettings();
  });
  for (const [id, key] of SUN_SLIDERS) {
    $(id).addEventListener('input', (event) => {
      settings.sun = { ...settings.sun, [key]: Number((event.target as HTMLInputElement).value) };
      scene.setLighting(settings.lighting, settings.sun);
      showSun();
    });
    $(id).addEventListener('change', () => saveSettings());
  }
  $('sContact').addEventListener('change', (event) => {
    const choice = (event.target as HTMLSelectElement).value;
    settings.onContact = choice === 'slow' || choice === 'off' ? choice : 'pause';
    saveSettings();
  });
  $('sSize').addEventListener('change', (event) => {
    settings.mapSize = Number((event.target as HTMLSelectElement).value) || 192;
    saveSettings();
  });
  bindCheck('sMiniLarge', 'miniLarge', () => sizeMinimap());
  bindCheck('sAnimFigures', 'animFigures');
  bindCheck('sTracers', 'tracers');
  $('sWorkings').addEventListener('change', (event) => {
    const tune = loadTune();
    tune.showWorkings = (event.target as HTMLInputElement).checked;
    saveTune(tune);
    scene.reloadFigureTune();
  });
  // Spike (2026-12-16): figures drawn as a skeleton or a skinned model
  $('sBodyLook').addEventListener('change', (event) => {
    const look = (event.target as HTMLSelectElement).value as BodyLook;
    setBodyLook(look);
    if (look === 'custom' && !bodyLook.model) toast('No model loaded yet: showing the stand-in');
  });
  $('sBodyModel').addEventListener('change', async (event) => {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      // meshopt-compressed files (gltf-transform optimize's default) read too
      const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(await file.arrayBuffer(), '');
      const missing = setBodyModel(gltf.scene, file.name);
      if (missing.length) toast(`${file.name} lacks these bones: ${missing.join(', ')}`);
      else {
        toast(`Figures now drawn with ${file.name}: ${sizeNote(bodyLook.modelSize!)}`);
        syncSettingsForm();
      }
    } catch (error) {
      toast(`Couldn't read ${file.name}: ${(error as Error).message}`);
    }
  });
  // the claude.ai page viewer doesn't save .glb files, so the button only
  // shows when the game is opened from its own file (dist/index.html)
  if ((window as unknown as { claude?: unknown }).claude) ($('sStandInSave').parentElement as HTMLElement).hidden = true;
  $('sStandInSave').addEventListener('click', async () => {
    const scene = new THREE.Scene();
    scene.add(makeStandIn(new THREE.MeshStandardMaterial({ color: 0xb8bcc4 })));
    const glb = (await new GLTFExporter().parseAsync(scene, { binary: true })) as ArrayBuffer;
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([glb], { type: 'model/gltf-binary' }));
    link.download = 'greybox-stand-in.glb';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  });
  $('sTracerEvery').addEventListener('change', (event) => {
    const every = Math.round(Number((event.target as HTMLInputElement).value));
    settings.tracerEvery = Math.max(1, Math.min(20, every || 1));
    (event.target as HTMLInputElement).value = String(settings.tracerEvery);
    saveSettings();
  });
  $('zoneBtn').addEventListener('click', () => {
    const z = zoneAlarm(game.world).zone;
    if (z) jumpCameraTo(z.x / 1000, z.y / 1000);
  });
  $('awareBtn').addEventListener('click', () => {
    const target = nearestAware();
    if (target) jumpCameraTo(target.x, target.z);
    else toast('They are out of sight');
  });
  $('wantedBtn').addEventListener('click', () => {
    const officer = nearestOfficer();
    if (officer) jumpCameraTo(officer.x, officer.z);
    else toast('No officers in sight');
  });
  $('sCivs').addEventListener('change', (event) => {
    settings.civs = Number((event.target as HTMLSelectElement).value);
    saveSettings();
  });
  $('sHostiles').addEventListener('change', (event) => {
    settings.hostiles = Number((event.target as HTMLSelectElement).value);
    saveSettings();
  });
  $('sHideouts').addEventListener('change', (event) => {
    settings.hideouts = Math.max(0, Math.min(8, Number((event.target as HTMLSelectElement).value) || 0));
    saveSettings();
  });
  $('sTraffic').addEventListener('change', (event) => {
    const choice = Number((event.target as HTMLSelectElement).value);
    settings.traffic = choice === 0 || choice === 2 ? choice : 1;
    saveSettings();
  });
  $('sLevel').addEventListener('change', (event) => {
    settings.level = Math.max(1, Math.min(99, Math.floor(Number((event.target as HTMLInputElement).value) || 1)));
    saveSettings();
  });
  $('sSeed').addEventListener('change', (event) => {
    const seed = Math.max(1, Math.min(999999, Math.floor(Number((event.target as HTMLInputElement).value) || 1)));
    settings.seed = seed;
    saveSettings();
  });
  $('objective').addEventListener('click', jumpToObjective);
  $('againBtn').addEventListener('click', () => {
    closeSheets();
    newWorld(game.world.opts.seed);
    setPaused(false);
  });
  $('nextCityBtn').addEventListener('click', () => {
    if ($('nextCityBtn').dataset.won) {
      settings.level = Math.min(99, game.world.opts.level + 1);
      saveSettings();
    }
    closeSheets();
    $('newCityBtn').click();
    setPaused(false);
  });
  $('restartBtn').addEventListener('click', () => {
    newWorld(settings.seed);
    closeSheets();
    toast(`City ${settings.seed}`);
  });
  $('newCityBtn').addEventListener('click', () => {
    settings.seed = 1 + Math.floor(Math.random() * 999998);
    saveSettings();
    newWorld(settings.seed);
    closeSheets();
    toast(`City ${settings.seed}`);
  });
  $('addAgentBtn').addEventListener('click', () => {
    if (agentList().length >= MAX_AGENTS) return toast(`Up to ${MAX_AGENTS} agents`);
    const map = game.world.map;
    issue(game.world, { t: 'spawn', kind: AGENT, x: (map.spawnX * 1000) + 500, y: (map.spawnY * 1000) + 500 });
    snapshotPrev();
    scene.rebuildUnits();
    buildSquadChips();
    refreshButtons();
    toast(`Agent ${agentList().length} added at the start point`);
  });
  $('replayBtn').addEventListener('click', () => {
    const tuned = changes();
    const text = JSON.stringify(Object.keys(tuned).length ? { ...makeReplay(game.world), tuning: tuned } : makeReplay(game.world));
    navigator.clipboard?.writeText(text).then(
      () => toast(`Replay copied (${game.world.log.length} orders)`),
      () => toast('Copy was blocked by the browser'),
    );
  });
}
