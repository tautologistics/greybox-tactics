// SPDX-License-Identifier: Apache-2.0
// The view picker: a small dropdown at the top of the screen that switches
// between the game's city, the testing ground and the animation lab. It sat
// in Settings before, where nobody new would find it. The same picker is
// drawn in the lab's own bar, since the lab covers the game's top bar.
// This module only builds the control; worldSetup.ts does the switching.

export type View = 'city' | 'range' | 'lab';

const VIEWS: [View, string, string][] = [
  ['city', 'City', 'The game: a city with a mission'],
  ['range', 'Testing ground', 'A small empty block to set up fights: place gangs, police and civilians, set how they behave, pause, step and reset'],
  ['lab', 'Animation lab', 'An experiment apart from the game: stick figures walking, running, climbing and shooting, with sliders for the springs and joint limits'],
];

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
  select.value = current;
  select.addEventListener('change', () => {
    // hand the keys back to the view straight away
    select.blur();
    pick(select.value as View);
  });
  return select;
}
