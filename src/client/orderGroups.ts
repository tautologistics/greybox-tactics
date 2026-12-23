// SPDX-License-Identifier: Apache-2.0
// Order groups (Chris, 2026-12-21: on a phone "all the buttons in the bottom
// right especially take up way too much room"). Each group of related orders
// in the bottom-right corner is one row up the side, folded to one button.
// For a group of choices (stance, nerve, formation, the order or grenade
// waiting for its tap) that button shows the one chosen; otherwise the group's
// name, or the one that is on (Follow, Hold), lit. A tap slides its options out
// to the left on the same row (Chris, the same day: "each expanding button
// section or group is one row going up the side"). Picking a choice slides
// them back in; a group of separate actions (Move, Tactics) stays out until
// its button is tapped again. Explosives turn red while there are remote
// charges to set off. Keyboard shortcuts work whatever is folded.

import { $ } from './dom.ts';

interface Group {
  /** Rows (element ids) that go in it, top to bottom. */
  rows: string[];
  /** What it is called when nothing in it is chosen or on. */
  name: string;
  /** The buttons whose being on is shown on the folded button. */
  pick: string;
  /** Buttons that leave it open when pressed (switches tapped more than once). */
  stay?: string;
  /** Separate actions, not one choice among them: the group stays open until
   *  its button is tapped again. */
  keep?: boolean;
  /** The folded button shows red while this is true. */
  hot?: () => boolean;
  /** For a row of choices, the chosen one is shown plain; for actions, lit. */
  choice?: boolean;
}

const GROUPS: Group[] = [
  { rows: ['actRow'], name: 'Move', pick: 'button', keep: true },
  { rows: ['tacticRow'], name: 'Tactics', pick: 'button', keep: true },
  { rows: ['planRow'], name: 'Plans', pick: '[data-plan]' },
  { rows: ['stanceRow'], name: 'Stance', pick: '[data-stance]', choice: true },
  { rows: ['nerveRow'], name: 'Nerve', pick: '[data-nerve]', choice: true },
  { rows: ['dutyRow'], name: 'Orders', pick: 'button' },
  { rows: ['explRow'], name: 'Explosives', pick: 'button:not(#detonateBtn)', hot: () => !$('detonateBtn').classList.contains('dim') },
  { rows: ['formRow', 'fmtRow'], name: 'Formation', pick: '[data-form]', stay: '#spacingBtn, #togetherBtn, #paceBtn', choice: true },
];

interface Built {
  group: Group;
  box: HTMLElement;
  summary: HTMLButtonElement;
  shown: string;
}

const built: Built[] = [];

/** Bring each folded button up to date with what its row has chosen or on. */
export function syncOrderGroups(): void {
  for (const b of built) {
    const on = b.box.querySelector<HTMLButtonElement>(`.gopts ${b.group.pick}.on`);
    const inner = on ? on.innerHTML : b.group.name;
    const lit = !!on && !b.group.choice;
    const hot = !!b.group.hot?.();
    const key = `${inner}|${lit}|${hot}`;
    if (key === b.shown) continue;
    b.shown = key;
    b.summary.innerHTML = inner;
    b.summary.classList.toggle('on', lit);
    b.summary.classList.toggle('hot', hot);
    const what = on ? (on.getAttribute('aria-label') ?? on.textContent ?? '').trim() : '';
    b.summary.title = `${b.group.name}${what ? `: ${what}` : ''}${hot ? ' (charges ready to detonate)' : ''}. Tap to choose.`;
    b.summary.setAttribute('aria-label', b.summary.title);
  }
}

export function setupOrderGroups(): void {
  const orders = $('orders');
  const holder = document.createElement('div');
  holder.id = 'groups';
  const first = $(GROUPS[0].rows[0]);
  orders.insertBefore(holder, first);
  for (const group of GROUPS) {
    const box = document.createElement('div');
    box.className = 'grp';
    const opts = document.createElement('div');
    opts.className = 'gopts';
    for (const id of group.rows) opts.appendChild($(id));
    const summary = document.createElement('button');
    summary.className = 'gsum';
    summary.setAttribute('aria-haspopup', 'true');
    box.append(opts, summary);
    holder.appendChild(box);
    const b: Built = { group, box, summary, shown: '' };
    built.push(b);
    summary.setAttribute('aria-expanded', 'false');
    summary.addEventListener('click', () => {
      const open = !box.classList.contains('open');
      box.classList.toggle('open', open);
      summary.setAttribute('aria-expanded', String(open));
    });
    // picking a choice folds the group again (after the button's own handler)
    opts.addEventListener('click', (event) => {
      const button = (event.target as HTMLElement).closest('button');
      if (!button || group.keep || (group.stay && button.matches(group.stay))) return;
      box.classList.remove('open');
      summary.setAttribute('aria-expanded', 'false');
      syncOrderGroups();
    });
  }
  syncOrderGroups();
  setInterval(syncOrderGroups, 150);
}
