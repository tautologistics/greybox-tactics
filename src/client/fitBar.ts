// SPDX-License-Identifier: Apache-2.0
// A bar of buttons that never wraps and never runs off the screen, on any
// screen (Chris, 2026-12-21, on a phone: the game's top bar wrapped and hid
// the settings button; the animation lab's bar was "this huge blast of
// buttons all over the top"). One way for every bar, not a fix per bar:
//
// - the bar's rows never wrap;
// - while they don't fit side by side, the things the bar can spare go into a
//   menu behind a ⋯ button, the least needed first, until they fit; they come
//   back as soon as there is room (a wider screen, a fold, a status button
//   going away); in the menu they keep the bar's order;
// - what is hidden at the time (a folded corner, a status button not showing)
//   takes no room and is left where it is;
// - if even that is not enough, the row that is allowed to give way scrolls
//   sideways, so the buttons in the other rows (the ⋯ and fold buttons) are
//   always on the screen and can always be reached;
// - nothing moves while the menu is open, or when nothing the fit depends on
//   has changed: moving an element closes a dropdown open on it (the view
//   picker's list closed as it opened).

export interface FitBarOptions {
  /** The bar: what its rows must fit in. */
  bar: HTMLElement;
  /** Its rows, side by side (the bar itself when it is one row). */
  rows: HTMLElement[];
  /** What may go into the menu, the first to go first. */
  spare: HTMLElement[];
  /** Put the ⋯ button in the bar. */
  placeMore: (more: HTMLButtonElement) => void;
  /** Where the menu lives (the page, or a view drawn over it). */
  menuParent: HTMLElement;
  /** The row that scrolls sideways when even an emptied bar does not fit. */
  give?: HTMLElement;
  /** The id of the menu, for the page's own look of it. */
  menuId?: string;
}

export interface FitBar {
  more: HTMLButtonElement;
  menu: HTMLElement;
  /** Fit now (does nothing if nothing it depends on changed or the menu is open). */
  fit: () => void;
  /** Stop fitting and take the menu away (the bar is going). */
  stop: () => void;
}

const STYLE = `
.fitMenu { position: fixed; z-index: 40; display: flex; flex-direction: column; align-items: stretch; gap: 6px; padding: 6px;
  overflow-y: auto; background: rgba(12, 14, 20, 0.96); border: 1px solid #3a3d44; border-radius: 12px; }
.fitMenu[hidden] { display: none; }
.fitMenu > * { min-width: 120px; flex: 0 0 auto; }
.fitGive { min-width: 0; overflow-x: auto; scrollbar-width: none; }
.fitGive::-webkit-scrollbar { display: none; }
`;

function addStyle(): void {
  if (document.getElementById('fitBarStyle')) return;
  const style = document.createElement('style');
  style.id = 'fitBarStyle';
  style.textContent = STYLE;
  document.head.appendChild(style);
}

export function makeFitBar(opts: FitBarOptions): FitBar {
  addStyle();
  const { bar, rows, spare, menuParent } = opts;
  // where each spare thing came from, and its place in the bar
  const holders = new Map<HTMLElement, Comment>();
  const order = new Map<HTMLElement, number>();
  const all = rows.flatMap((row) => [...row.children]);
  for (const el of spare) {
    const holder = document.createComment('fit');
    el.before(holder);
    holders.set(el, holder);
    order.set(el, all.indexOf(el));
  }
  for (const row of rows) {
    row.style.flexWrap = 'nowrap';
    if (row !== opts.give) row.style.flexShrink = '0';
  }
  opts.give?.classList.add('fitGive');

  const more = document.createElement('button');
  more.className = 'fitMore';
  more.textContent = '⋯';
  more.title = 'More: what does not fit in the bar';
  more.setAttribute('aria-label', 'More');
  more.hidden = true;
  opts.placeMore(more);
  const menu = document.createElement('div');
  menu.className = 'fitMenu';
  if (opts.menuId) menu.id = opts.menuId;
  menu.hidden = true;
  menuParent.appendChild(menu);

  const place = (): void => {
    const b = bar.getBoundingClientRect();
    const m = more.getBoundingClientRect();
    menu.style.top = `${Math.round(b.bottom + 6)}px`;
    menu.style.right = `${Math.max(8, Math.round(window.innerWidth - m.right))}px`;
    menu.style.maxHeight = `${Math.max(120, Math.round(window.innerHeight - b.bottom - 14))}px`;
  };
  const setOpen = (open: boolean): void => {
    if (open) place();
    menu.hidden = !open;
    more.classList.toggle('on', open);
  };
  more.addEventListener('click', () => setOpen(menu.hidden));
  // a pick from the menu closes it (after the button's own handler); a change
  // of a picker in it too; a tap anywhere else too
  menu.addEventListener('click', (event) => {
    if ((event.target as HTMLElement).closest('button')) setOpen(false);
  });
  menu.addEventListener('change', () => setOpen(false));
  const outside = (event: PointerEvent): void => {
    const t = event.target as Node;
    if (!menu.contains(t) && !more.contains(t)) setOpen(false);
  };
  document.addEventListener('pointerdown', outside, true);

  const overflows = (): boolean => {
    // (nothing laid out, as before the page shows: nothing to fit)
    const room = bar.clientWidth;
    if (!room) return false;
    let need = 0;
    for (const row of rows) need += row.scrollWidth;
    const gap = parseFloat(getComputedStyle(bar).columnGap) || 0;
    need += gap * Math.max(0, rows.length - 1);
    return need > room;
  };
  const putBack = (): void => {
    for (const [el, holder] of holders) if (el.parentElement === menu) holder.parentNode?.insertBefore(el, holder);
  };
  // what the fit depends on: the width, the page's classes (folds), and what
  // shows in the bar besides the spare things, and how long their text is
  let fitFor = '';
  const fitKey = (): string => {
    const parts = [String(window.innerWidth), document.body.className];
    for (const row of rows)
      for (const el of row.children)
        if (el instanceof HTMLElement && !holders.has(el) && el !== more) parts.push(`${el.style.display}:${el.hidden}:${el.className}:${el.textContent?.length ?? 0}`);
    return parts.join('|');
  };
  const fit = (): void => {
    if (!menu.hidden) return;
    const key = fitKey();
    if (key === fitFor) return;
    fitFor = key;
    putBack();
    more.hidden = true;
    if (!overflows()) return;
    // (the menu's own button takes room too)
    more.hidden = false;
    const gone: HTMLElement[] = [];
    for (const el of spare) {
      if (getComputedStyle(el).display === 'none') continue;
      menu.appendChild(el);
      gone.push(el);
      if (!overflows()) break;
    }
    // in the menu, in the bar's order
    gone.sort((a, b) => order.get(a)! - order.get(b)!);
    for (const el of gone) menu.appendChild(el);
  };
  const onResize = (): void => {
    if (!menu.hidden) setOpen(false);
    fit();
  };
  window.addEventListener('resize', onResize);
  const timer = setInterval(fit, 500);
  fit();
  return {
    more,
    menu,
    fit,
    stop: () => {
      clearInterval(timer);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('pointerdown', outside, true);
      menu.remove();
    },
  };
}
