// SPDX-License-Identifier: Apache-2.0
// The top bar on a narrow screen (Chris, 2026-12-21, on a phone: "I can't
// change settings with the gear icon because there is none in the view right
// now ... make sure that the buttons on the top row will fit without being
// like wrapping and then getting obscured by other things"). The two halves of
// the top bar never wrap. Whenever they don't fit side by side, the least
// needed things in them (the volume slider and clock first, the settings
// button last) go into a menu behind a ⋯ button at the right end, until they
// fit; they come back as soon as there is room (a wider
// screen, a status button going away). Status buttons (keep out, aware,
// wanted, alerts) and the fold button always stay in the bar.

import { $ } from './dom.ts';
import { sizeMinimap } from './settingsSheet.ts';

/** What may go into the menu, from either half of the bar, the first to go
 *  first. */
const SPARE = ['volSlider', 'clock', 'recBtn', 'quarterBtn', 'helpBtn', 'squadBtn', 'backBtn', 'viewPick', 'setBtn'];

const holders = new Map<string, Comment>();
let more: HTMLButtonElement;
let menu: HTMLElement;

function overflows(): boolean {
  const top = $('top');
  // (nothing laid out, as before the page shows: nothing to fit)
  if (!top.clientWidth) return false;
  const rows = [...top.children] as HTMLElement[];
  let need = 0;
  for (const row of rows) need += row.scrollWidth;
  need += 8 * Math.max(0, rows.length - 1);
  return need > top.clientWidth;
}

function putBack(): void {
  for (const id of SPARE) {
    const el = $(id);
    const holder = holders.get(id)!;
    if (el.parentElement === menu) holder.parentNode!.insertBefore(el, holder);
  }
}

/** Fit the top bar: everything back in it, then into the menu, least needed
 *  first, while it doesn't fit. */
export function fitTopBar(): void {
  putBack();
  more.hidden = true;
  if (document.body.classList.contains('fold-tr')) {
    menu.hidden = true;
    return;
  }
  if (!overflows()) {
    menu.hidden = true;
    return;
  }
  // (the menu's own button takes room too)
  more.hidden = false;
  for (const id of SPARE) {
    const el = $(id);
    if (getComputedStyle(el).display === 'none' && el.parentElement !== menu) continue;
    menu.appendChild(el);
    if (!overflows()) break;
  }
}

/** Where the top bar ends (px from the top of the window), for what sits under it. */
export function topBarBottom(): number {
  return Math.round($('top').getBoundingClientRect().bottom);
}

export function setupTopBar(): void {
  for (const row of $('top').children) (row as HTMLElement).style.flexWrap = 'nowrap';
  for (const id of SPARE) {
    const holder = document.createComment(id);
    $(id).before(holder);
    holders.set(id, holder);
  }
  more = document.createElement('button');
  more.id = 'moreBtn';
  more.textContent = '⋯';
  more.title = 'More: settings, squad, controls and the rest that does not fit';
  more.setAttribute('aria-label', 'More');
  more.hidden = true;
  $('foldTR').before(more);
  menu = document.createElement('div');
  menu.id = 'moreMenu';
  menu.hidden = true;
  document.body.appendChild(menu);
  more.addEventListener('click', () => {
    menu.hidden = !menu.hidden;
  });
  // a pick from the menu closes it (after the button's own handler); a
  // change of the view picker too
  menu.addEventListener('click', (event) => {
    if ((event.target as HTMLElement).closest('button')) menu.hidden = true;
  });
  menu.addEventListener('change', () => (menu.hidden = true));
  document.addEventListener('pointerdown', (event) => {
    const t = event.target as HTMLElement;
    if (!t.closest?.('#moreMenu') && !t.closest?.('#moreBtn')) menu.hidden = true;
  }, true);
  window.addEventListener('resize', () => {
    fitTopBar();
    sizeMinimap();
  });
  fitTopBar();
  sizeMinimap();
  setInterval(fitTopBar, 500);
}
