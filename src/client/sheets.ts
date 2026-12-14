// The pull-up sheets and the tuning sheet: tabs by actor, a row per tunable
// value, presets, and copying or pasting changes.

import { syncSettingsForm } from './settingsSheet.ts';
import { renderSquadSheet } from './squadSheet.ts';
import { $ } from './dom.ts';
import { canvas } from './stage.ts';
import { type Tunable, changes, ACTORS, TUNABLES, stepOf, shown, rawValue, defaultValue, setShown, resetOne, PRESETS, applyPreset, applyChanges } from './tuning.ts';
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
  document.querySelectorAll('.sheet').forEach((s) => s.classList.remove('open'));
  canvas.focus();
}

export const unitLabel = (t: Tunable): string => (t.unit === 'pts/tick' ? 'pts per tick' : t.unit);

export const fmt = (v: number): string => String(Math.round(v * 1000) / 1000);

/** The tuning sheet: tabs by actor, sections by behaviour, a row per value. */
export function renderTuning(): void {
  const tabs = $('tuneTabs');
  tabs.innerHTML = '';
  const changed = changes();
  for (const a of ACTORS) {
    const b = document.createElement('button');
    const n = TUNABLES.filter((t) => t.actor === a && t.id in changed).length;
    b.textContent = n ? `${a} (${n})` : a;
    b.classList.toggle('on', a === game.tuneTab);
    b.addEventListener('click', () => {
      game.tuneTab = a;
      renderTuning();
    });
    tabs.appendChild(b);
  }
  const body = $('tuneBody');
  body.innerHTML = '';
  let group = '';
  for (const t of TUNABLES) {
    if (t.actor !== game.tuneTab) continue;
    if (t.group !== group) {
      group = t.group;
      const h = document.createElement('h3');
      h.textContent = group;
      body.appendChild(h);
    }
    const row = document.createElement('div');
    row.className = 'tuneRow';
    row.dataset.id = t.id;
    const lab = document.createElement('label');
    lab.htmlFor = `tune-${t.id}`;
    lab.innerHTML = `<b></b><small></small>`;
    (lab.firstChild as HTMLElement).textContent = t.label + (t.city ? ' (next city)' : '');
    (lab.lastChild as HTMLElement).textContent = t.help;
    const input = document.createElement('input');
    input.type = 'number';
    input.id = `tune-${t.id}`;
    input.min = '0';
    input.step = String(stepOf(t));
    input.value = fmt(shown(t, rawValue(t)));
    const unit = document.createElement('span');
    unit.className = 'unit';
    unit.textContent = unitLabel(t);
    const reset = document.createElement('button');
    reset.className = 'tuneReset';
    reset.textContent = '↺';
    reset.title = `Back to ${fmt(shown(t, defaultValue(t)))} ${unitLabel(t)}`.trim();
    const mark = (): void => {
      row.classList.toggle('changed', rawValue(t) !== defaultValue(t));
    };
    input.addEventListener('change', () => {
      const v = Number(input.value);
      if (!Number.isFinite(v) || input.value === '') {
        input.value = fmt(shown(t, rawValue(t)));
        return;
      }
      setShown(t, v);
      input.value = fmt(shown(t, rawValue(t)));
      saveTuning();
      mark();
      updateTuneCount();
    });
    reset.addEventListener('click', () => {
      resetOne(t);
      input.value = fmt(shown(t, rawValue(t)));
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
  const n = Object.keys(changes()).length;
  $('tuneCount').textContent = n ? `${n} changed from the built-in values` : 'All at the built-in values';
  $('tuneOpenBtn').textContent = n ? `Tune behaviour (${n} changed)` : 'Tune behaviour';
  document.querySelectorAll<HTMLButtonElement>('#tuneTabs button').forEach((b, i) => {
    const a = ACTORS[i];
    const k = TUNABLES.filter((t) => t.actor === a && rawValue(t) !== defaultValue(t)).length;
    b.textContent = k ? `${a} (${k})` : a;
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
    for (const t of TUNABLES) if (t.actor === game.tuneTab) resetOne(t);
    saveTuning();
    renderTuning();
  });
  // presets: a starting point; everything else goes back to built-in
  for (const p of PRESETS) {
    const b = document.createElement('button');
    b.className = 'presetBtn';
    b.dataset.preset = p.id;
    b.textContent = p.label;
    b.title = p.help;
    b.addEventListener('click', () => {
      const n = applyPreset(p.id);
      saveTuning();
      renderTuning();
      toast(n ? `${p.label}: ${n} values changed. ${p.help}` : `${p.label}: every value back to built-in`);
    });
    $('tunePresets').appendChild(b);
  }
  $('tuneResetAll').addEventListener('click', () => {
    for (const t of TUNABLES) resetOne(t);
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
      const n = applyChanges(parsed);
      saveTuning();
      renderTuning();
      toast(n ? `Applied ${n} values` : 'Nothing in the box matched; everything is back to built-in');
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
  document.querySelectorAll('.sheet').forEach((s) =>
    s.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t === s || t.hasAttribute('data-close')) closeSheets();
    }),
  );
}
