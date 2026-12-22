// SPDX-License-Identifier: Apache-2.0
// Client entry: starts each part of the interface in order, then the first city and
// the frame loop. Every change to the game goes through sim commands (issue), so a
// replay of the command log reproduces any session exactly.
//
// The interface is split by job into the files imported below; this file only
// runs their start-up in order and exposes a debugging hook for tests.

import { moveCost, unitById } from '../sim/index.ts';
import { turnTap } from './turnPlay.ts';
import { rig, scene, mini, canvas, selected, setupStage } from './stage.ts';
import { settings, setupSettings } from './settings.ts';
import { FOG_MODES } from './visibility.ts';
import { resize, runFrame, setupLoop } from './loop.ts';
import { newWorld, setupWorldSetup } from './worldSetup.ts';
import { toast } from './status.ts';
import { game } from './state.ts';
import { orderAt, orderAttack, setStance, hostileNear, dropNear } from './orders.ts';
import { trainUnder } from './boarding.ts';
import { trainsAt, issue } from '../sim/index.ts';
import { subgroup, setSubgroup, setupSelection, pickAgent } from './selection.ts';
import { lootAtSpot, openLoot, pickup } from './lootPanel.ts';
import { setupControls } from './controls.ts';
import { setupSheets } from './sheets.ts';
import { setupSettingsSheet } from './settingsSheet.ts';
import { setupCameraControls } from './cameraControls.ts';
import { setupPointerInput } from './pointerInput.ts';
import { setupKeyboard } from './keyboard.ts';
import { setupTopBar } from './topBar.ts';
import { setupOrderGroups } from './orderGroups.ts';
import { setupCorners } from './corners.ts';

setupSettings();
setupStage();
setupWorldSetup();
setupSelection();
setupControls();
setupSheets();
setupSettingsSheet();
setupCameraControls();
setupPointerInput();
setupKeyboard();
setupLoop();
setupCorners();
setupOrderGroups();
setupTopBar();


rig.useOrtho = settings.ortho;
scene.xray = settings.xray;
scene.setLighting(settings.lighting, settings.sun);
if (!FOG_MODES.includes(settings.fogMode)) settings.fogMode = 'explored';
scene.fogMode = mini.fogMode = settings.fogMode;
resize();
newWorld(settings.seed);
canvas.focus();
requestAnimationFrame(runFrame);
setTimeout(() => toast('Tap ? for controls. Your four agents are selected.'), 400);
// debugging hook for the console and for automated smoke tests
(window as unknown as { graybox: unknown }).graybox = {
  get world() {
    return game.world;
  },
  rig,
  orderAt,
  turnTap,
  moveCost: (id: number, tx: number, ty: number) => moveCost(game.world, unitById(game.world, id)!, tx, ty),
  pickAgent,
  trainUnder,
  trains: () => trainsAt(game.world.map, game.world.tick),
  mini,
  selected,
  get ghosts() {
    return scene.ghostCount;
  },
  get dropsShown() {
    return scene.droppedWeaponsShown;
  },
  /** Forget which enemies were seen and the quiet spell (for tests). */
  resetContact() {
    game.lastFightTick = -100000;
  },
  issueEvent(kind: number, x: number, y: number) {
    issue(game.world, { t: 'event', kind, x, y });
  },
  attack: orderAttack,
  setStance,
  hostileNear,
  subgroup,
  setSubgroup,
  dropNear,
  lootAtSpot,
  openLoot,
  pickup,
  get pickups() {
    return game.pickups;
  },
  get paused() {
    return game.paused;
  },
};
