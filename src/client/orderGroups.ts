// SPDX-License-Identifier: Apache-2.0
// Order groups (Chris, 2026-12-21: on a phone "all the buttons in the bottom
// right especially take up way too much room"). Each row of related orders in
// the bottom-right corner folds to one button. For a row of choices (stance,
// nerve, formation) that button shows the one chosen; for a row of actions it
// shows the row's name, or the one that is armed or on (Follow, Hold, a
// grenade waiting for its tap), lit. A tap opens the row beside it; picking
// from it folds it again, as does a tap anywhere outside the orders.
// Explosives turn red while there are remote charges to set off, so Detonate
// is one tap from being reached. Keyboard shortcuts work whatever is folded;
// only the buttons are hidden.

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
  /** The folded button shows red while this is true. */
  hot?: () => boolean;
  /** For a row of choices, the chosen one is shown plain; for actions, lit. */
  choice?: boolean;
}

const GROUPS: Group[] = [
  { rows: ['actRow'], name: 'Move', pick: 'button' },
  { rows: ['tacticRow'], name: 'Tactics', pick: 'button' },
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

function close(except?: Built): void {
  for (const b of built) if (b !== except) b.box.classList.remove('open');
}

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
    summary.addEventListener('click', () => {
      const open = !box.classList.contains('open');
      close(b);
      box.classList.toggle('open', open);
      summary.setAttribute('aria-expanded', String(open));
    });
    // picking from the row folds it again (after the button's own handler)
    opts.addEventListener('click', (event) => {
      const button = (event.target as HTMLElement).closest('button');
      if (!button || (group.stay && button.matches(group.stay))) return;
      box.classList.remove('open');
      summary.setAttribute('aria-expanded', 'false');
      syncOrderGroups();
    });
  }
  // a tap anywhere outside the orders folds whatever is open
  document.addEventListener('pointerdown', (event) => {
    if (!(event.target as HTMLElement).closest?.('#groups')) close();
  }, true);
  syncOrderGroups();
  setInterval(syncOrderGroups, 150);
}
