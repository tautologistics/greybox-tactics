// SPDX-License-Identifier: Apache-2.0
// The pull-up sheets and the tuning sheet: tabs by actor, a row per tunable
// value, presets, and copying or pasting changes.

import { syncSettingsForm } from './settingsSheet.ts';
import { renderSquadSheet } from './squadSheet.ts';
import { $ } from './dom.ts';
import { canvas } from './stage.ts';
import { type Tunable, changes, ACTORS, TUNABLES, displayStep, displayValue, rawValue, defaultValue, setShown, resetOne, PRESETS, applyPreset, applyChanges } from './tuning.ts';
import { game } from './state.ts';
import { saveTuning, settings, defaultSquad, saveSettings } from './settings.ts';
import { toast } from './status.ts';
import { newWorld } from './worldSetup.ts';
import { setPaused } from './controls.ts';

// sheets
export function openSheet(id: string): void {
  if (id === 'setSheet') syncSettingsForm();
  if (id === 'tuneSheet') renderTuning();
  if (id === 'squadSheet') renderSquadSheet();
  $(id).classList.add('open');
}

export function closeSheets(): void {
  document.querySelectorAll('.sheet').forEach((sheet) => sheet.classList.remove('open'));
  canvas.focus();
}

export const unitLabel = (tunable: Tunable): string => (tunable.unit === 'pts/tick' ? 'pts per tick' : tunable.unit === '/min' ? 'shots/min' : tunable.unit);

export const fmt = (value: number): string => String(Math.round(value * 1000) / 1000);

/** The tuning sheet: tabs by actor, sections by behaviour, a row per value. */
export function renderTuning(): void {
  const tabs = $('tuneTabs');
  tabs.innerHTML = '';
  const changed = changes();
  for (const actor of ACTORS) {
    const button = document.createElement('button');
    const changedCount = TUNABLES.filter((tunable) => tunable.actor === actor && tunable.id in changed).length;
    button.textContent = changedCount ? `${actor} (${changedCount})` : actor;
    button.classList.toggle('on', actor === game.tuneTab);
    button.addEventListener('click', () => {
      game.tuneTab = actor;
      renderTuning();
    });
    tabs.appendChild(button);
  }
  const body = $('tuneBody');
  body.innerHTML = '';
  let group = '';
  for (const tunable of TUNABLES) {
    if (tunable.actor !== game.tuneTab) continue;
    if (tunable.group !== group) {
      group = tunable.group;
      const heading = document.createElement('h3');
      heading.textContent = group;
      body.appendChild(heading);
    }
    const row = document.createElement('div');
    row.className = 'tuneRow';
    row.dataset.id = tunable.id;
    const lab = document.createElement('label');
    lab.htmlFor = `tune-${tunable.id}`;
    lab.innerHTML = `<b></b><small></small>`;
    (lab.firstChild as HTMLElement).textContent = tunable.label + (tunable.city ? ' (next city)' : '');
    (lab.lastChild as HTMLElement).textContent = tunable.help;
    const input = document.createElement('input');
    input.type = 'number';
    input.id = `tune-${tunable.id}`;
    input.min = '0';
    input.step = String(displayStep(tunable));
    input.value = fmt(displayValue(tunable, rawValue(tunable)));
    const unit = document.createElement('span');
    unit.className = 'unit';
    unit.textContent = unitLabel(tunable);
    const reset = document.createElement('button');
    reset.className = 'tuneReset';
    reset.textContent = '↺';
    reset.title = `Back to ${fmt(displayValue(tunable, defaultValue(tunable)))} ${unitLabel(tunable)}`.trim();
    const mark = (): void => {
      row.classList.toggle('changed', rawValue(tunable) !== defaultValue(tunable));
    };
    input.addEventListener('change', () => {
      const value = Number(input.value);
      if (!Number.isFinite(value) || input.value === '') {
        input.value = fmt(displayValue(tunable, rawValue(tunable)));
        return;
      }
      setShown(tunable, value);
      input.value = fmt(displayValue(tunable, rawValue(tunable)));
      saveTuning();
      mark();
      updateTuneCount();
    });
    reset.addEventListener('click', () => {
      resetOne(tunable);
      input.value = fmt(displayValue(tunable, rawValue(tunable)));
      saveTuning();
      mark();
      updateTuneCount();
    });
    mark();
    row.append(lab, input, unit, reset);
    body.appendChild(row);
  }
  updateTuneCount();
}

export function updateTuneCount(): void {
  const changedCount = Object.keys(changes()).length;
  $('tuneCount').textContent = changedCount ? `${changedCount} changed from the built-in values` : 'All at the built-in values';
  $('tuneOpenBtn').textContent = changedCount ? `Tune behaviour (${changedCount} changed)` : 'Tune behaviour';
  document.querySelectorAll<HTMLButtonElement>('#tuneTabs button').forEach((button, i) => {
    const actor = ACTORS[i];
    const actorChanged = TUNABLES.filter((tunable) => tunable.actor === actor && rawValue(tunable) !== defaultValue(tunable)).length;
    button.textContent = actorChanged ? `${actor} (${actorChanged})` : actor;
  });
}

/** Start-up wiring for this part of the interface; main.ts runs each part's in turn. */
export function setupSheets(): void {
  $('helpBtn').addEventListener('click', () => openSheet('helpSheet'));
  $('setBtn').addEventListener('click', () => openSheet('setSheet'));
  $('squadBtn').addEventListener('click', () => openSheet('squadSheet'));
  $('tuneOpenBtn').addEventListener('click', () => {
    closeSheets();
    openSheet('tuneSheet');
  });
  $('tuneResetTab').addEventListener('click', () => {
    for (const tunable of TUNABLES) if (tunable.actor === game.tuneTab) resetOne(tunable);
    saveTuning();
    renderTuning();
  });
  // presets: a starting point; everything else goes back to built-in
  for (const preset of PRESETS) {
    const button = document.createElement('button');
    button.className = 'presetBtn';
    button.dataset.preset = preset.id;
    button.textContent = preset.label;
    button.title = preset.help;
    button.addEventListener('click', () => {
      const applied = applyPreset(preset.id);
      saveTuning();
      renderTuning();
      toast(applied ? `${preset.label}: ${applied} values changed. ${preset.help}` : `${preset.label}: every value back to built-in`);
    });
    $('tunePresets').appendChild(button);
  }
  $('tuneResetAll').addEventListener('click', () => {
    for (const tunable of TUNABLES) resetOne(tunable);
    saveTuning();
    renderTuning();
    toast('All behaviour values back to built-in');
  });
  $('tuneCopy').addEventListener('click', () => {
    const text = JSON.stringify(changes(), null, 1);
    const box = $<HTMLTextAreaElement>('tuneText');
    box.value = text;
    navigator.clipboard?.writeText(text).then(
      () => toast('Changed values copied'),
      () => toast('Copy was blocked: the values are in the box below'),
    );
  });
  $('tunePaste').addEventListener('click', () => {
    const box = $<HTMLTextAreaElement>('tuneText');
    try {
      const parsed = JSON.parse(box.value || '{}');
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
      const applied = applyChanges(parsed);
      saveTuning();
      renderTuning();
      toast(applied ? `Applied ${applied} values` : 'Nothing in the box matched; everything is back to built-in');
    } catch {
      toast('The box needs the values as copied from here');
    }
  });
  $('resultSquadBtn').addEventListener('click', () => openSheet('squadSheet'));
  $('squadApplyBtn').addEventListener('click', () => {
    closeSheets();
    newWorld(game.world.opts.seed);
    setPaused(false);
    toast('Squad ready');
  });
  $('squadResetBtn').addEventListener('click', () => {
    settings.squad = defaultSquad();
    saveSettings();
    renderSquadSheet();
  });
  document.querySelectorAll('.sheet').forEach((sheet) =>
    sheet.addEventListener('click', (event) => {
      const target = event.target as HTMLElement;
      if (target === sheet || target.hasAttribute('data-close')) closeSheets();
    }),
  );
}
