// SPDX-License-Identifier: Apache-2.0
// The squad sheet: each agent's build and kit, with the weight they carry.

import { WEAPONS, CARRY_MAX } from '#theme/content/combat.ts';
import { $ } from './dom.ts';
import { settings, saveSettings } from './settings.ts';
import { AGENT_BUILDS, capacity, STAT_KEYS, STAT_LABELS, STAT_EFFECT } from '#theme/content/agents.ts';
import { fitKit } from '../sim/index.ts';

/** Weight of a kit in kilograms. */
export const kitKg = (kit: readonly number[]): number => kit.reduce((total, weapon) => total + (WEAPONS[weapon]?.kg ?? 0), 0);

export function renderSquadSheet(): void {
  const box = $('squadCards');
  box.innerHTML = '';
  settings.squad.forEach((member, i) => {
    const build = AGENT_BUILDS[member.build] ?? AGENT_BUILDS[0];
    const kit = fitKit(member.build, member.kit ?? build.kit);
    const cap = capacity(build);
    const card = document.createElement('div');
    card.className = 'agentCard';
    const head = document.createElement('div');
    head.className = 'head';
    head.innerHTML = `<b>Agent ${i + 1}: ${build.label}</b><span class="blurb">${build.blurb}</span>`;
    const pick = document.createElement('select');
    pick.setAttribute('aria-label', `Agent ${i + 1} build`);
    AGENT_BUILDS.forEach((ob, j) => pick.add(new Option(ob.label, String(j), false, j === member.build)));
    pick.addEventListener('change', () => {
      const nb = Number(pick.value);
      settings.squad[i] = { build: nb, kit: [...AGENT_BUILDS[nb].kit] };
      saveSettings();
      renderSquadSheet();
    });
    head.appendChild(pick);
    card.appendChild(head);
    const stats = document.createElement('div');
    stats.className = 'statRow';
    for (const stat of STAT_KEYS) {
      const value = build.stats[stat];
      const label = document.createElement('span');
      label.textContent = STAT_LABELS[stat];
      const pips = document.createElement('div');
      pips.className = 'pips';
      pips.setAttribute('aria-label', `${STAT_LABELS[stat]} ${value} of 5`);
      for (let pip = 1; pip <= 5; pip++) {
        const dot = document.createElement('i');
        if (pip <= value) dot.className = 'on';
        pips.appendChild(dot);
      }
      stats.append(label, pips);
    }
    card.appendChild(stats);
    const row = document.createElement('div');
    row.className = 'kitRow';
    const kg = kitKg(kit);
    WEAPONS.forEach((wk, weapon) => {
      const on = kit.includes(weapon);
      const btn = document.createElement('button');
      btn.textContent = `${wk.label} ${wk.kg} kg`;
      btn.style.color = wk.color;
      if (on) btn.classList.add('on');
      if (kit[0] === weapon) btn.classList.add('hand');
      btn.disabled = !on && (kit.length >= CARRY_MAX || kg + wk.kg > cap);
      btn.title = on ? (kit[0] === weapon ? 'In hand: tap to drop' : 'Packed: tap to drop') : btn.disabled ? 'Too heavy for this agent with the rest of the kit' : 'Tap to pack';
      btn.addEventListener('click', () => {
        const next = on ? kit.filter((x) => x !== weapon) : [...kit, weapon];
        settings.squad[i] = { build: member.build, kit: next };
        saveSettings();
        renderSquadSheet();
      });
      row.appendChild(btn);
    });
    const load = document.createElement('span');
    const slow = kg * 100 > cap * STAT_EFFECT.loadFree;
    load.className = 'kg' + (slow ? ' heavy' : '');
    load.textContent = `${kg} / ${cap} kg${slow ? ', slowed' : ''}`;
    row.appendChild(load);
    card.appendChild(row);
    box.appendChild(card);
  });
}
