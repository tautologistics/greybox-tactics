// SPDX-License-Identifier: Apache-2.0
// The view picker: a small dropdown at the top of the screen that switches
// between the game's city, the testing ground and the animation lab. It sat
// in Settings before, where nobody new would find it. The same picker is
// drawn in the lab's own bar, since the lab covers the game's top bar.
// This module only builds the control; worldSetup.ts does the switching.
// It also lists the games (themes) the page holds (Chris, 2026-12-22: two themes
// "that can be loaded and swapped ... another drop down"): picking another one
// keeps the choice and reloads the page with that theme's build (tools/build.mjs
// puts every theme's build in the page; a short loader runs the chosen one).

export type View = 'city' | 'range' | 'lab';

const VIEWS: [View, string, string][] = [
  ['city', 'City', 'The game: a city with a mission'],
  ['range', 'Testing ground', 'A small empty block to set up fights: place gangs, police and civilians, set how they behave, pause, step and reset'],
  ['lab', 'Animation lab', 'An experiment apart from the game: stick figures walking, running, climbing and shooting, with sliders for the springs and joint limits'],
];

/** The themes this page holds and the one running (set by the page's loader; one theme in a single-theme build). */
interface PageThemes {
  GRAYBOX_THEMES?: { id: string; label: string }[];
  GRAYBOX_THEME?: string;
}

/** Where the picked theme is kept between loads (the page's loader reads it). */
export const THEME_KEY = 'graybox-tactics.theme';

/** Switch to another theme: keep the choice and load the page again. */
export function switchTheme(id: string): void {
  try {
    localStorage.setItem(THEME_KEY, id);
  } catch {
    return;
  }
  location.reload();
}

/** Fill `select` with the views, showing `current`; picking one calls `pick`. */
export function fillViewPicker(select: HTMLSelectElement, current: View, pick: (view: View) => void): HTMLSelectElement {
  select.textContent = '';
  select.title = 'Switch view: city, testing ground or animation lab';
  select.setAttribute('aria-label', 'View');
  for (const [value, label, hint] of VIEWS) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    option.title = hint;
    select.appendChild(option);
  }
  const page = window as unknown as PageThemes;
  const themes = page.GRAYBOX_THEMES ?? [];
  if (themes.length > 1) {
    const group = document.createElement('optgroup');
    group.label = 'Game';
    for (const theme of themes) {
      const option = document.createElement('option');
      option.value = `theme:${theme.id}`;
      option.textContent = `${theme.id === page.GRAYBOX_THEME ? '✓ ' : ''}${theme.label}`;
      option.title = theme.id === page.GRAYBOX_THEME ? 'The game running now' : 'Switch to this game (reloads the page)';
      group.appendChild(option);
    }
    select.appendChild(group);
  }
  select.value = current;
  // the view shown before a pick (the view can also be switched elsewhere), to go back to after a game pick
  let shown = current;
  const note = () => {
    if (!select.value.startsWith('theme:')) shown = select.value as View;
  };
  select.addEventListener('focus', note);
  select.addEventListener('pointerdown', note);
  select.addEventListener('change', () => {
    // hand the keys back to the view straight away
    select.blur();
    if (select.value.startsWith('theme:')) {
      const id = select.value.slice('theme:'.length);
      select.value = shown;
      if (id !== page.GRAYBOX_THEME) switchTheme(id);
      return;
    }
    shown = select.value as View;
    pick(select.value as View);
  });
  return select;
}
