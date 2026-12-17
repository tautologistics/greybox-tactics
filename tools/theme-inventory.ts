// SPDX-License-Identifier: Apache-2.0
// Writes docs/theme-inventory.md: phase 1 of the engine/theme split. It lists every value
// exported from the starter theme's content and every number the rules book marks hard-coded or fixed,
// each tagged engine or theme, so the line between the open engine and the non-commercial
// themes/ folder can be reviewed before anything moves. Tags are proposals: the review
// changes the lists ENGINE_NAMES and ENGINE_PATTERNS below, then the tool runs again.
//
//   node tools/theme-inventory.ts
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

export const INVENTORY_DOC = 'docs/theme-inventory.md';
/** The starter theme's rules book, whose **hard-coded** and **fixed** marks are listed. */
export const RULES = 'themes/starter/rules';

/** Names that belong to the engine: units of measure, the clock and grid (with the street
 *  lattice that traffic, transit, police posts and hideouts are all laid on), the game-speed
 *  choices, per-tick work budgets that exist for speed rather than for game design, sampling
 *  steps, hash mixers and how long records are kept for the drawing. */
const ENGINE_NAMES = new Set(['TICK_HZ', 'TICK_MS', 'TILE', 'ONE', 'VISION_EVERY', 'STAT_KEYS', 'SPEEDS', 'ROAD_PERIOD', 'ROAD_WIDTH', 'SHOT_KEEP', 'TOPUP_LOOK_EVERY', 'STAGGER_MIX', 'WALL_LOOK', 'ROLL_STEP', 'FACING_MIN', 'PATH_BUDGET', 'STUCK', 'SLOT_SEARCH', 'ONCE_A_SECOND', 'TWICE_A_SECOND', 'DOUBLE_MS', 'DOUBLE_M', 'PATROL_TRIES', 'POLICE_TRIES', 'POLICE_LOOK_EVERY', 'WALKABLE_TRIES', 'CAR_TRIES', 'STREAM_SALTS',
  // the client's own controls, render and sound budgets, and the animation lab's test rigs
  'TARGET_GROUP', 'JUMP_MAX_DIST', 'EDGE_MARGIN_PX', 'PICK_PX', 'PICK_HEIGHT', 'CAR_TOP', 'HOSTILE_PICK', 'PITCH_MIN', 'PITCH_MAX', 'PITCH_ISO', 'DIST_MIN', 'DIST_MAX', 'FIGHT_OVER', 'SPOT_RADIUS', 'MAX_VOICES', 'MAX_LIVE', 'MAX_BODIES', 'TRACER_LIGHTS', 'SHADOW_HALF_PER_METRE', 'SHADOW_HALF_MIN', 'SHADOW_HALF_MAX', 'SEE_THROUGH_MIN_HEIGHT', 'FIGHT_RANGE', 'TIMER_PX_PER_SECOND', 'TRIP_PX_PER_METRE', 'MOUSE_HOLD_MS', 'TALL_RISE', 'POST_DISTANCE', 'CORNER_ANGLES', 'LONGEST_SIDE', 'BOX_MUZZLE_OUT', 'BOX_MUZZLE_UP', 'PING_PERIOD',
]);
/** Name shapes that belong to the engine (work budgets per tick). */
const ENGINE_PATTERNS = [/_PER_TICK$/];

type Tag = 'engine' | 'theme';

function tagFor(name: string): Tag {
  if (ENGINE_NAMES.has(name) || ENGINE_PATTERNS.some((pattern) => pattern.test(name))) return 'engine';
  return 'theme';
}

/** How many plain numbers sit inside a value (a table, a record or a single number). */
function numbersIn(value: unknown): number {
  if (typeof value === 'number') return 1;
  if (Array.isArray(value)) return value.reduce((sum: number, item) => sum + numbersIn(item), 0);
  if (value && typeof value === 'object') return Object.values(value).reduce((sum: number, item) => sum + numbersIn(item), 0);
  return 0;
}

function kindOf(value: unknown): string {
  if (Array.isArray(value)) return `list of ${value.length}`;
  if (value && typeof value === 'object') return `${Object.keys(value).length} fields`;
  return typeof value;
}

/** One table cell: no pipes or line breaks. */
function cell(text: string): string {
  return text.replace(/\|/g, '/').replace(/\s+/g, ' ').trim();
}

interface ContentRow {
  file: string;
  name: string;
  kind: string;
  numbers: number;
  tag: Tag;
}

async function contentRows(): Promise<ContentRow[]> {
  const rows: ContentRow[] = [];
  for (const folder of ['content', 'animation', 'look'])
    for (const file of readdirSync(`themes/starter/${folder}`).filter((name) => name.endsWith('.ts')).sort()) {
      const module = (await import(`../themes/starter/${folder}/${file}`)) as Record<string, unknown>;
      for (const name of Object.keys(module).sort()) {
        const value = module[name];
        if (typeof value === 'function') continue;
        rows.push({ file: `themes/starter/${folder}/${file}`, name, kind: kindOf(value), numbers: numbersIn(value), tag: tagFor(name) });
      }
    }
  return rows;
}

interface MarkRow {
  chapter: string;
  line: number;
  mark: 'hard-coded' | 'fixed';
  where: string;
  names: string[];
  text: string;
  tag: Tag;
}

/** Every **hard-coded** and **fixed** mark in the rules chapters, with the sentence around it. */
function markRows(): MarkRow[] {
  const rows: MarkRow[] = [];
  const chapters = readdirSync(RULES)
    .filter((name) => /^0[1-7].*\.md$/.test(name))
    .sort();
  for (const chapter of chapters) {
    const lines = readFileSync(`${RULES}/${chapter}`, 'utf8').split('\n');
    lines.forEach((line, index) => {
      const marks = /\*\*(hard-coded|fixed)\*\*([^)]*\)?)/g;
      for (let found = marks.exec(line); found; found = marks.exec(line)) {
        const after = found[2];
        const names = [...after.matchAll(/`([A-Za-z_][\w.]*)`/g)].map((match) => match[1]);
        const pathMatch = /src\/[\w/.]+/.exec(after);
        const bare = /src\/[\w/.]+\.ts,\s*([A-Za-z_]\w*)/.exec(after);
        if (bare && !names.length) names.push(bare[1]);
        // the sentence the mark sits in: from the last full stop before it, cut to a readable length
        const stop = line.lastIndexOf('. ', found.index);
        const start = stop < 0 ? 0 : stop + 2;
        const sentence = line.slice(start, found.index).replace(/^[-\d.\s]+/, '');
        const head = names[0]?.split('.')[0] ?? '';
        rows.push({
          chapter: chapter.replace(/\.md$/, ''),
          line: index + 1,
          mark: found[1] as MarkRow['mark'],
          where: pathMatch ? pathMatch[0] : '',
          names,
          text: sentence.length > 150 ? sentence.slice(0, 147) + '...' : sentence,
          tag: head ? tagFor(head) : 'theme',
        });
      }
    });
  }
  return rows;
}

/** Client-side data that is theme by the plan (animation, look, sound): listed by file. */
const CLIENT_THEME_DATA = [
  ['src/client/index.html', 'HUD and help text (stays with the engine for now: the controls it describes are engine)'],
];

export async function inventoryMarkdown(): Promise<string> {
  const content = await contentRows();
  const marks = markRows();
  const count = (rows: { tag: Tag }[], tag: Tag) => rows.filter((row) => row.tag === tag).length;
  const lines = [
    '# Theme inventory (generated)',
    '',
    'Phase 1 of the engine/theme split (plan: engine-theme-split.md in the project files). Every value exported from the starter theme content and animation data (`themes/starter/content`, formerly `src/content`, `themes/starter/animation` and `themes/starter/look`), and every number the rules book (`themes/starter/rules`) marks **hard-coded** or **fixed**, tagged **engine** (belongs in the open engine) or **theme** (belongs in `themes/starter/`, non-commercial). Tags are proposals for review. Do not edit this file by hand: change the engine lists in `tools/theme-inventory.ts` and run `node tools/theme-inventory.ts`.',
    '',
    'Rule of thumb used: units of measure, the clock, the grid and per-tick work budgets are engine. Every design number (speeds, ranges, damage, timers, odds, counts, names, colours) is theme.',
    '',
    `## Content, animation and look values (themes/starter/content, themes/starter/animation, themes/starter/look): ${content.length} exports, ${content.reduce((sum, row) => sum + row.numbers, 0)} numbers`,
    '',
    `${count(content, 'theme')} theme, ${count(content, 'engine')} engine. The engine has no values of its own: the build loads a theme, the starter by default. The ones tagged engine are candidates to move back into engine code.`,
    '',
    '| Export | File | Shape | Numbers | Tag |',
    '|---|---|---|---|---|',
    ...content.map((row) => `| \`${row.name}\` | ${row.file} | ${row.kind} | ${row.numbers} | ${row.tag} |`),
    '',
    `## Hard-coded and fixed values in the rules book: ${marks.length} marks`,
    '',
    `${count(marks, 'theme')} theme, ${count(marks, 'engine')} engine. A **fixed** value already lives in the theme's content; a **hard-coded** one sits inside engine code and gets promoted into theme data in phase 6, chapter by chapter.`,
    '',
    '| Chapter | Line | Mark | Names | Where | Rule (start of sentence) | Tag |',
    '|---|---|---|---|---|---|---|',
    ...marks.map((row) => `| ${row.chapter} | ${row.line} | ${row.mark} | ${row.names.map((name) => `\`${name}\``).join(', ') || '-'} | ${row.where || '-'} | ${cell(row.text)} | ${row.tag} |`),
    '',
    '## Theme data in the client',
    '',
    'Theme-like data still outside the theme folder. Look and sound moved into themes/starter/look in phase 5; the engine keeps only its own interface colours (selection accent, routes, rings, marks, minimap, animation lab).',
    '',
    '| File | What |',
    '|---|---|',
    ...CLIENT_THEME_DATA.map(([file, what]) => `| ${file} | ${what} |`),
  ];
  return lines.join('\n') + '\n';
}

if (process.argv[1]?.endsWith('theme-inventory.ts')) {
  const text = await inventoryMarkdown();
  writeFileSync(INVENTORY_DOC, text);
  console.log(`wrote ${INVENTORY_DOC}`);
}
