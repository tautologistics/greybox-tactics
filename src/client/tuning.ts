// The tuning panel's list: every behaviour number a player may want to play
// with, grouped by who it drives and then by what it controls. Each entry points
// at a field of a content table the sim reads live, so an edit takes effect on
// the next tick (entries marked `city` only when the next city is built).
// Values are shown in everyday units and stored back as the sim's integers.
import { AWARE, DUTY, GANG, HEIGHT, LOOKOUT, PACE, POLICE_RESPONSE, REACTION, STANCES, SUPPRESS, UNIT_TYPES, WEAPONS, ZONE } from '../content/combat.ts';
import { VEHICLE } from '../content/vehicles.ts';

export type Unit = 'm' | 's' | 'm/s' | '%' | 'pts' | 'pts/tick' | 'kg' | 'tiles' | 'dm' | 'hp' | '';

export interface Tunable {
  id: string;
  actor: string;
  group: string;
  label: string;
  help: string;
  obj: Record<string, unknown>;
  key: string;
  unit: Unit;
  /** Next city only. */
  city?: boolean;
}

/** Sim units per shown unit. */
const SCALE: Record<Unit, number> = { m: 1000, s: 20, 'm/s': 50, '%': 1, pts: 1, 'pts/tick': 1, kg: 1, tiles: 1, dm: 1, hp: 1, '': 1 };
const STEP: Record<Unit, number> = { m: 0.5, s: 0.05, 'm/s': 0.1, '%': 1, pts: 1, 'pts/tick': 1, kg: 1, tiles: 1, dm: 1, hp: 1, '': 1 };

export const ACTORS = ['Gangs', 'Police', 'Agents', 'Everyone', 'Traffic', 'Weapons'];

const list: Tunable[] = [];
function add(actor: string, group: string, name: string, obj: object, key: string, unit: Unit, label: string, help: string, city = false): void {
  list.push({ id: `${name}.${key}`, actor, group, label, help, obj: obj as Record<string, unknown>, key, unit, city });
}

// ---- gangs
const gang = UNIT_TYPES[1];
add('Gangs', 'Noticing', 'gang', gang, 'spot', 'm', 'Sight range', 'How far a gang member notices an agent in Ready stance. Covert and Aggressive scale it (see Agents > Stances).');
add('Gangs', 'Noticing', 'GANG', GANG, 'closeNotice', 'm', 'Notice all round within', 'Closer than this, a gang member notices an agent whichever way it faces.');
add('Gangs', 'Awareness', 'AWARE', AWARE, 'know', 'pts', 'Knows you on sight at', 'Meter level (out of 1000) from which the gang recognises Covert agents and attacks them.');
add('Gangs', 'Awareness', 'AWARE', AWARE, 'suspect', 'pts', 'Suspicious at', 'Meter level from which the gang stops and its leader comes over to look.');
add('Gangs', 'Awareness', 'AWARE', AWARE, 'gainFar', 'pts', 'Suspicion per look, far', 'Meter added per look (5 looks a second) at a Covert agent at the edge of sight, for watchful gangs.');
add('Gangs', 'Awareness', 'AWARE', AWARE, 'gainNear', 'pts', 'Suspicion per look, close', 'Meter added per look at a Covert agent right next to them.');
add('Gangs', 'Awareness', 'AWARE', AWARE, 'hold', 's', 'Memory before cooling', 'Out of sight this long before the meter starts to drain.');
add('Gangs', 'Awareness', 'AWARE', AWARE, 'decay', 'pts/tick', 'Cooling rate', 'Meter drained per tick (20 a second) once the hunt is off and nobody sees you.');
add('Gangs', 'Awareness', 'AWARE', AWARE, 'investigate', 'm', 'Comes to look until within', 'A suspicious squad walks over until this close to where it saw something.');
add('Gangs', 'Hunting', 'GANG', GANG, 'search', 's', 'Gives up the hunt after', 'Hunting without seeing anyone this long sends the squad back to patrolling.');
add('Gangs', 'Hunting', 'PACE', PACE, 'patrol', 'm/s', 'Patrol pace', 'Walking speed on patrol (police looking round use it too).');
add('Gangs', 'Fighting', 'gang', gang, 'hp', 'hp', 'Health', 'Hit points of a gang member (next city).', true);
add('Gangs', 'Fighting', 'gang', gang, 'tactics', '%', 'Target sense', '0 shoots whoever is closest; 100 picks the biggest threat in range.');
add('Gangs', 'Guarded zones', 'ZONE', ZONE, 'radius', 'm', 'Zone radius', 'How far out a guarded zone (the target’s compound, gang hideouts) reaches.');
add('Gangs', 'Guarded zones', 'ZONE', ZONE, 'warnPct', '%', 'Warning ring', 'Inner ring, as a share of the radius. Inside it suspicion fills faster still.');
add('Gangs', 'Guarded zones', 'ZONE', ZONE, 'corePct', '%', 'Core', 'The heart of the zone, as a share of the radius. Inside it they attack on sight, Covert or not.');
add('Gangs', 'Guarded zones', 'ZONE', ZONE, 'gainOuterPct', '%', 'Suspicion, outer ring', 'How fast suspicion fills in the outer ring, percent of normal (any defender watches, lookout or not).');
add('Gangs', 'Guarded zones', 'ZONE', ZONE, 'gainWarnPct', '%', 'Suspicion, warning ring', 'How fast suspicion fills in the warning ring, percent of normal.');
add('Gangs', 'Guarded zones', 'ZONE', ZONE, 'reachPct', '%', 'Sight inside the zone', 'How far defenders notice agents anywhere in their zone, percent of normal.');
add('Gangs', 'Guarded zones', 'ZONE', ZONE, 'reactPct', '%', 'Reaction, set off in the core', 'Time to open fire when set off by an agent in the core, percent of normal.');
add('Gangs', 'Guarded zones', 'ZONE', ZONE, 'huntPct', '%', 'Hunt length', 'How long defenders hunt before giving up, percent of the gang hunt time.');
add('Gangs', 'Guarded zones', 'ZONE', ZONE, 'leash', 'm', 'Chase beyond the edge', 'Defenders never follow further than this past the zone’s edge.');
add('Gangs', 'Lookouts', 'LOOKOUT', LOOKOUT, 'every', '', 'One lookout per this many squads', '1 gives every squad a lookout.', true);
add('Gangs', 'Lookouts', 'LOOKOUT', LOOKOUT, 'reach', 'tiles', 'Roof search radius', 'Only roofs this close to where the squad starts.', true);
add('Gangs', 'Lookouts', 'LOOKOUT', LOOKOUT, 'minHeight', 'dm', 'Lowest roof used', 'Roofs lower than this get no lookout.', true);
add('Gangs', 'Lookouts', 'LOOKOUT', LOOKOUT, 'spotPct', '%', 'Height bonus on watch', 'Share of the roof-height sight bonus a lookout gets before it is alerted.');
add('Gangs', 'Lookouts', 'LOOKOUT', LOOKOUT, 'aimPenalty', 'pts', 'Aim penalty', 'Hit chance taken off a lookout’s shots.');

// ---- police
const cop = UNIT_TYPES[2];
const P = POLICE_RESPONSE;
add('Police', 'Response', 'POLICE', P, 'delay', 's', 'Arrives after', 'From the first report of trouble to the squad stepping out of the car.');
add('Police', 'Response', 'POLICE', P, 'squad', '', 'Officers per car', 'Officers in each squad.');
add('Police', 'Response', 'POLICE', P, 'max', '', 'Most officers at once', 'No new squads while this many are on the streets.');
add('Police', 'Response', 'POLICE', P, 'arriveMin', 'm', 'Car stops at least', 'The car stops at least this far from the scene, out of sight if it can.');
add('Police', 'Response', 'POLICE', P, 'arriveMax', 'm', 'Car stops at most', 'And no further than this.');
add('Police', 'Response', 'POLICE', P, 'stay', 's', 'Stays on a quiet scene', 'How long a squad looks round a quiet scene before leaving.');
add('Police', 'Response', 'POLICE', P, 'scene', 'm', 'Fresh trouble keeps them within', 'New trouble this close to a squad on the scene keeps it there.');
add('Police', 'Wanted', 'POLICE', P, 'wanted', 's', 'Wanted for', 'Anyone seen firing is wanted this long. Gangs also recognise a Covert agent who fired within this time.');
add('Police', 'Wanted', 'POLICE', P, 'search', 's', 'Gives up the hunt after', 'How long officers hunt a wanted unit they have lost sight of.');
add('Police', 'Wanted', 'cop', cop, 'spot', 'm', 'Sight range', 'How far an officer notices a wanted agent in Ready stance.');
add('Police', 'Crowd control', 'POLICE', P, 'cordon', 'm', 'Cordon radius', 'Officers keep bystanders this far back from a scene.');
add('Police', 'Crowd control', 'POLICE', P, 'clearReach', 'm', 'Moves people within', 'Officers move along bystanders this close to them.');
add('Police', 'Fighting', 'cop', cop, 'hp', 'hp', 'Health', 'Hit points of an officer (next squad).');
add('Police', 'Fighting', 'cop', cop, 'tactics', '%', 'Target sense', '0 shoots whoever is closest; 100 picks the biggest threat in range.');

// ---- agents
for (const st of STANCES) {
  add('Agents', 'Stances', `stance.${st.id}`, st, 'speed', '%', `${st.label}: speed`, `Movement speed in ${st.label} stance, percent of full.`);
  add('Agents', 'Stances', `stance.${st.id}`, st, 'noticed', '%', `${st.label}: noticed from`, `How far enemies notice an agent in ${st.label} stance, percent of their sight range.`);
}
const agent = UNIT_TYPES[0];
add('Agents', 'Senses and fighting', 'agent', agent, 'spot', 'm', 'Closes in on enemies within', 'How far off an agent in Aggressive stance goes after an enemy it can see (the eyesight stat adjusts it).');
add('Agents', 'Senses and fighting', 'agent', agent, 'tactics', '%', 'Target sense', '0 shoots whoever is closest; 100 picks the biggest threat in range.');
add('Agents', 'Location orders', 'DUTY', DUTY, 'fireRadius', 'm', 'Fire here: zone on a tap', 'Zone size when Fire here is given with a plain tap.');
add('Agents', 'Location orders', 'DUTY', DUTY, 'splash', 'm', 'Fire here: spread at a bare spot', 'Shots at an empty spot land this far round it and rattle anyone this close.');
add('Agents', 'Location orders', 'DUTY', DUTY, 'guardRadius', 'm', 'Guard: ring on a tap', 'Guard ring size when given with a plain tap.');
add('Agents', 'Location orders', 'DUTY', DUTY, 'leash', 'm', 'Guard: follows past the ring', 'How far past the ring a guard chases an intruder before going back.');
add('Agents', 'Location orders', 'DUTY', DUTY, 'patrolRadius', 'm', 'Patrol: ring on a tap', 'Patrol ring size when given with a plain tap.');
add('Agents', 'Location orders', 'DUTY', DUTY, 'resume', 's', 'Patrol: walks on after', 'Quiet time after a fight before a patrol walks on.');

// ---- everyone
add('Everyone', 'Reaction', 'REACTION', REACTION, 'base', 's', 'First-shot delay', 'Gang members and officers wait this long after first going on alert before they can fire.');
add('Everyone', 'Reaction', 'REACTION', REACTION, 'spread', 's', 'Extra delay, up to', 'Some wait up to this much longer, so a squad doesn’t all open up at once.');
add('Everyone', 'Suppression', 'SUPPRESS', SUPPRESS, 'decay', 'pts/tick', 'Fades by', 'Suppression lost per tick once the shooting stops (out of 100).');
add('Everyone', 'Suppression', 'SUPPRESS', SUPPRESS, 'aim', 'pts', 'Aim lost when fully rattled', 'Hit chance lost at full suppression, less when partly rattled.');
add('Everyone', 'Suppression', 'SUPPRESS', SUPPRESS, 'pin', 'pts', 'Pinned down at', 'At or above this, enemies stop pushing forward.');
add('Everyone', 'High ground', 'HEIGHT', HEIGHT, 'rise', 'dm', 'Counts as high ground from', 'A shooter at least this much higher than its target has the high ground.');
add('Everyone', 'High ground', 'HEIGHT', HEIGHT, 'aim', 'pts', 'Aim bonus', 'Hit chance added from the high ground.');
add('Everyone', 'High ground', 'HEIGHT', HEIGHT, 'range', '%', 'Range bonus', 'Extra weapon range from the high ground, percent.');
add('Everyone', 'High ground', 'HEIGHT', HEIGHT, 'viewPer', 'dm', 'One extra tile of sight per', 'Sight from a roof grows one tile per this much height.');
add('Everyone', 'High ground', 'HEIGHT', HEIGHT, 'viewMax', 'tiles', 'Most extra sight', 'Cap on the extra sight from height.');

// ---- traffic
const V = VEHICLE;
add('Traffic', 'Driving', 'VEHICLE', V, 'cruise', 'm/s', 'Cruising speed', 'Speed of traffic going about its business.');
add('Traffic', 'Driving', 'VEHICLE', V, 'drive', 'm/s', 'Squad car speed', 'Speed of a car your agents drive.');
add('Traffic', 'Driving', 'VEHICLE', V, 'board', 'm', 'Get in from', 'Agents get in once this close to the car.');
add('Traffic', 'Stopping', 'VEHICLE', V, 'carAhead', 'm', 'Stops behind a car within', 'Traffic stops for a car this far ahead in its lane.');
add('Traffic', 'Stopping', 'VEHICLE', V, 'footAhead', 'm', 'Stops for people within', 'Traffic stops for someone on foot this far ahead in its lane.');
add('Traffic', 'Stopping', 'VEHICLE', V, 'waitPast', 's', 'Squeezes past after', 'A car stuck this long squeezes past what blocks it.');
add('Traffic', 'Stopping', 'VEHICLE', V, 'pastFor', 's', 'Squeezes past for', 'How long it ignores what is ahead while squeezing past.');
add('Traffic', 'Fleeing', 'VEHICLE', V, 'flee', 'm/s', 'Fleeing speed', 'Speed of traffic getting away from trouble.');
add('Traffic', 'Fleeing', 'VEHICLE', V, 'fearExtra', 'm', 'Scared from further by', 'Traffic flees trouble from this much further than people on foot.');
add('Traffic', 'Fleeing', 'VEHICLE', V, 'fleeFor', 's', 'Flees for', 'How long a scared car keeps fleeing.');

// ---- weapons
for (const wk of WEAPONS) {
  const g = wk.label;
  const n = `weapon.${wk.id}`;
  add('Weapons', g, n, wk, 'range', 'm', 'Range', 'Furthest it can hit.');
  add('Weapons', g, n, wk, 'damage', 'hp', 'Damage', 'Hit points per hit.');
  add('Weapons', g, n, wk, 'cooldown', 's', 'Time between shots', 'Shorter fires faster.');
  add('Weapons', g, n, wk, 'accuracy', '%', 'Hit chance up close', 'Hit chance at point blank, before other effects.');
  add('Weapons', g, n, wk, 'falloff', 'pts', 'Hit chance lost per 10 m', 'How fast accuracy drops with distance.');
  add('Weapons', g, n, wk, 'moving', 'pts', 'Hit chance lost on the move', 'Lost while the shooter is moving.');
  if (wk.close !== undefined) add('Weapons', g, n, wk, 'close', 'pts', 'Clumsy up close by', 'Hit chance lost at point blank, fading out by 10 m.');
  add('Weapons', g, n, wk, 'mag', '', 'Magazine', 'Rounds per magazine.');
  add('Weapons', g, n, wk, 'reload', 's', 'Reload time', 'Time to reload.');
  add('Weapons', g, n, wk, 'suppress', 'pts', 'Suppression per shot', 'Added to the target, hit or miss (out of 100).');
  add('Weapons', g, n, wk, 'kg', 'kg', 'Weight', 'Counted against an agent’s carrying strength.');
}

export const TUNABLES: readonly Tunable[] = list;

/** Each entry's built-in value, in sim units. */
const DEFAULTS = new Map<string, number>(list.map((t) => [t.id, t.obj[t.key] as number]));

export function rawValue(t: Tunable): number {
  return t.obj[t.key] as number;
}
export function defaultValue(t: Tunable): number {
  return DEFAULTS.get(t.id)!;
}
/** Shown value of a sim value. */
export function shown(t: Tunable, raw: number): number {
  const v = raw / SCALE[t.unit];
  return Math.round(v * 1000) / 1000;
}
export function stepOf(t: Tunable): number {
  return STEP[t.unit];
}
/** Set from a shown value; stored as a whole number, never below zero. Returns the sim value. */
export function setShown(t: Tunable, v: number): number {
  const raw = Math.max(0, Math.round(v * SCALE[t.unit]));
  t.obj[t.key] = raw;
  return raw;
}
export function resetOne(t: Tunable): void {
  t.obj[t.key] = defaultValue(t);
}

/** Changed values only, by id, in sim units. */
export function changes(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const t of list) if (rawValue(t) !== defaultValue(t)) out[t.id] = rawValue(t);
  return out;
}

/** Apply saved changes (unknown ids and bad values are skipped); everything else goes back to default. */
export function applyChanges(saved: Record<string, unknown>): number {
  let n = 0;
  for (const t of list) {
    const v = saved[t.id];
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
      t.obj[t.key] = Math.round(v);
      n++;
    } else resetOne(t);
  }
  return n;
}
