// SPDX-License-Identifier: Apache-2.0
// Corner folds: on a small screen the four clusters of controls (top left:
// pause and speed; top right: view, status and menus with the minimap; bottom
// left: camera pad; bottom right: orders and squad chips) cover much of the
// view. Each cluster has a button in its corner that folds the rest of it away
// and brings it back. Folded corners are kept in the settings so they stay
// folded on the next visit. Keyboard and mouse controls keep working while
// folded; only the buttons are hidden.

import { $ } from './dom.ts';
import { settings, saveSettings } from './settings.ts';

/** Each corner: its button id, glyphs (open, folded) and the name the tooltip uses. */
const CORNERS: Record<string, { id: string; open: string; folded: string; what: string }> = {
  tl: { id: 'foldTL', open: '◤', folded: '◢', what: 'pause and speed' },
  tr: { id: 'foldTR', open: '◥', folded: '◣', what: 'status, menus and minimap' },
  bl: { id: 'foldBL', open: '◣', folded: '◥', what: 'camera' },
  br: { id: 'foldBR', open: '◢', folded: '◤', what: 'orders and squad' },
};

/** Status buttons whose showing means something wants attention in the top-right corner. */
const TOP_RIGHT_NEWS = ['zoneBtn', 'awareBtn', 'wantedBtn'];

function apply(corner: string): void {
  const folded = settings.folded.includes(corner);
  const look = CORNERS[corner];
  const button = $(look.id);
  document.body.classList.toggle(`fold-${corner}`, folded);
  button.textContent = folded ? look.folded : look.open;
  button.title = folded ? `Show the ${look.what} controls` : `Hide the ${look.what} controls`;
  button.setAttribute('aria-label', button.title);
  button.setAttribute('aria-expanded', String(!folded));
}

export function toggleCorner(corner: string): void {
  settings.folded = settings.folded.includes(corner) ? settings.folded.filter((c) => c !== corner) : [...settings.folded, corner];
  saveSettings();
  apply(corner);
}

/** A folded top-right corner marks its button while a status button there is showing
 *  (keep out, aware, wanted) or the alert count is red, so news isn't missed. */
function markNews(): void {
  const button = $('foldTR');
  const news = settings.folded.includes('tr') && (TOP_RIGHT_NEWS.some((id) => $(id).style.display !== 'none') || $('alertBtn').classList.contains('hot'));
  button.classList.toggle('note', news);
}

export function setupCorners(): void {
  if (!Array.isArray(settings.folded)) settings.folded = [];
  for (const corner of Object.keys(CORNERS)) {
    apply(corner);
    $(CORNERS[corner].id).addEventListener('click', () => toggleCorner(corner));
  }
  setInterval(markNews, 400);
}
