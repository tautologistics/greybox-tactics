// SPDX-License-Identifier: Apache-2.0
// The game's top bar (Chris, 2026-12-21, on a phone: "I can't change settings
// with the gear icon because there is none in the view right now ... make sure
// that the buttons on the top row will fit without being like wrapping and
// then getting obscured by other things"). It is a fitting bar (fitBar.ts):
// its two halves never wrap; whenever they don't fit side by side, the least
// needed things in them (the volume slider and clock first, the settings
// button last) go into a menu behind a ⋯ button at the right end, and come
// back when there is room. Status buttons (keep out, aware, wanted, alerts),
// the ⋯ and the fold buttons always stay in the bar; if even they don't fit,
// the left half scrolls sideways so the right end is always on the screen.

import { $ } from './dom.ts';
import { makeFitBar, type FitBar } from './fitBar.ts';
import { sizeMinimap } from './settingsSheet.ts';

/** What may go into the menu, from either half of the bar, the first to go
 *  first. */
const SPARE = ['volSlider', 'clock', 'recBtn', 'quarterBtn', 'helpBtn', 'squadBtn', 'backBtn', 'viewPick', 'setBtn'];

let bar: FitBar | null = null;

/** Fit the top bar now (it also fits itself on a resize and twice a second). */
export function fitTopBar(): void {
  bar?.fit();
}

/** Where the top bar ends (px from the top of the window), for what sits under it. */
export function topBarBottom(): number {
  return Math.round($('top').getBoundingClientRect().bottom);
}

export function setupTopBar(): void {
  const top = $('top');
  const rows = [...top.children] as HTMLElement[];
  bar = makeFitBar({
    bar: top,
    rows,
    spare: SPARE.map((id) => $(id)),
    placeMore: (more) => {
      more.id = 'moreBtn';
      more.title = 'More: settings, squad, controls and the rest that does not fit';
      $('foldTR').before(more);
    },
    menuParent: document.body,
    menuId: 'moreMenu',
    give: rows[0],
  });
  window.addEventListener('resize', sizeMinimap);
  sizeMinimap();
}
