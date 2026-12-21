// SPDX-License-Identifier: Apache-2.0
// The tuning panel's list: every behaviour number a player may want to play
// with, grouped by who it drives and then by what it controls. Each entry points
// at a field of a content table the sim reads live, so an edit takes effect on
// the next tick (entries marked `city` only when the next city is built).
// Values are shown in everyday units and stored back as the sim's integers.
import { AWARE, BACK_TO_POST, DUTY, GANG, HEIGHT, LOOKOUT, PACE, POLICE_RESPONSE, POLICE_HEAT, GANG_WORD, REACTION, STANCES, SUPPRESS, NERVE, UNIT_TYPES, WEAPONS, ZONE, FIGHT_PACE, ENEMY_RAMP, AIM, SQUAD_LINK, POLICE_AWARE, POLICE_CROWD, GRENADE, SMOKE, FLASH, STICKY, CHARGE, TRIP, TAKE_COVER } from '#theme/content/combat.ts';
import { EMS, GANG_BACKUP, VEHICLE } from '#theme/content/vehicles.ts';
import { CROWD } from '#theme/content/crowd.ts';
import { SPEED_RAMP, TURNS } from '#theme/content/movement.ts';

export type Unit = 'm' | 's' | 'm/s' | '%' | 'pts' | 'pts/tick' | 'kg' | 'tiles' | 'dm' | 'hp' | '/min' | '°/s' | '°' | '';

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
const SCALE: Record<Unit, number> = { m: 1000, s: 20, 'm/s': 50, '%': 1, pts: 1, 'pts/tick': 1, kg: 1, tiles: 1, dm: 1, hp: 1, '/min': 1, '°/s': 1, '°': 1, '': 1 };
const STEP: Record<Unit, number> = { m: 0.5, s: 0.05, 'm/s': 0.1, '%': 1, pts: 1, 'pts/tick': 1, kg: 1, tiles: 1, dm: 1, hp: 1, '/min': 5, '°/s': 10, '°': 5, '': 1 };

export const ACTORS = ['Gangs', 'Police', 'Agents', 'Everyone', 'Traffic', 'Weapons'];

const list: Tunable[] = [];
function addTunable(actor: string, group: string, name: string, obj: object, key: string, unit: Unit, label: string, help: string, city = false): void {
  list.push({ id: `${name}.${key}`, actor, group, label, help, obj: obj as Record<string, unknown>, key, unit, city });
}

// ---- gangs
const gang = UNIT_TYPES[1];
addTunable('Gangs', 'Noticing', 'gang', gang, 'spot', 'm', 'Sight range', 'How far a gang member notices an agent in Engage stance. Covert and Pursue scale it (see Agents > Stances).');
addTunable('Gangs', 'Noticing', 'GANG', GANG, 'closeNotice', 'm', 'Notice all round within', 'Closer than this, a gang member notices an agent whichever way it faces.');
addTunable('Gangs', 'Awareness', 'AWARE', AWARE, 'know', 'pts', 'Knows you on sight at', 'Meter level (out of 1000) from which the gang recognises Covert agents and attacks them.');
addTunable('Gangs', 'Awareness', 'AWARE', AWARE, 'suspect', 'pts', 'Suspicious at', 'Meter level from which the gang stops and its leader comes over to look.');
addTunable('Gangs', 'Awareness', 'AWARE', AWARE, 'gainFar', 'pts', 'Suspicion per look, far', 'Meter added per look (5 looks a second) at a Covert agent at the edge of sight, for watchful gangs.');
addTunable('Gangs', 'Awareness', 'AWARE', AWARE, 'gainNear', 'pts', 'Suspicion per look, close', 'Meter added per look at a Covert agent right next to them.');
addTunable('Gangs', 'Awareness', 'AWARE', AWARE, 'hold', 's', 'Memory before cooling', 'Out of sight this long before the meter starts to drain.');
addTunable('Gangs', 'Awareness', 'AWARE', AWARE, 'decay', 'pts/tick', 'Cooling rate', 'Meter drained per tick (20 a second) once the hunt is off and nobody sees you.');
addTunable('Gangs', 'Awareness', 'AWARE', AWARE, 'forget', 's', 'Recognition wears off after', 'This long after a gang came to know the agents, or after the agents last shot at it, it starts to forget their faces, even while watching them. Seeing them again doesn\'t renew it.');
addTunable('Gangs', 'Awareness', 'AWARE', AWARE, 'covertRecognise', '%', 'Recognises Covert agents within', 'Until it wears off, a gang recognises a Covert agent it knows only this close, percent of the range it would notice them from.');
addTunable('Gangs', 'Awareness', 'AWARE', AWARE, 'distractedPct', '%', 'Sight while distracted', 'A gang member hunting a noise or event, not anyone it knows, notices agents only this far, percent of its usual range.');
addTunable('Gangs', 'Awareness', 'AWARE', AWARE, 'investigate', 'm', 'Comes to look until within', 'A suspicious squad walks over until this close to where it saw something.');
addTunable('Gangs', 'Hunting', 'GANG', GANG, 'search', 's', 'Gives up the hunt after', 'Hunting without seeing anyone this long sends the squad back to patrolling.');
addTunable('Gangs', 'Hunting', 'PACE', PACE, 'patrol', 'm/s', 'Patrol pace', 'Walking speed on patrol (police looking round use it too).');
addTunable('Gangs', 'Fighting', 'gang', gang, 'hp', 'hp', 'Health', 'Hit points of a gang member (next city).', true);
addTunable('Gangs', 'Fighting', 'gang', gang, 'tactics', '%', 'Target sense', '0 shoots whoever is closest; 100 picks the biggest threat in range.');
addTunable('Gangs', 'Fighting', 'gang', gang, 'nerve', '%', 'Nerve', 'How much risk gang members take: 0 rarely look out from cover and are easily pinned; 100 always look for a shot, are never pinned and take no cover. Each one is up to 15 either side of this.');
addTunable('Gangs', 'Guarded zones', 'ZONE', ZONE, 'radius', 'm', 'Zone radius', 'How far out a guarded zone (the target’s compound, gang hideouts) reaches.');
addTunable('Gangs', 'Guarded zones', 'ZONE', ZONE, 'warnPct', '%', 'Warning ring', 'Inner ring, as a share of the radius. Inside it suspicion fills faster still.');
addTunable('Gangs', 'Guarded zones', 'ZONE', ZONE, 'corePct', '%', 'Core', 'The heart of the zone, as a share of the radius. Inside it they attack on sight, Covert or not.');
addTunable('Gangs', 'Guarded zones', 'ZONE', ZONE, 'gainOuterPct', '%', 'Suspicion, outer ring', 'How fast suspicion fills in the outer ring, percent of normal (any defender watches, lookout or not).');
addTunable('Gangs', 'Guarded zones', 'ZONE', ZONE, 'gainWarnPct', '%', 'Suspicion, warning ring', 'How fast suspicion fills in the warning ring, percent of normal.');
addTunable('Gangs', 'Guarded zones', 'ZONE', ZONE, 'reachPct', '%', 'Sight inside the zone', 'How far defenders notice agents anywhere in their zone, percent of normal.');
addTunable('Gangs', 'Guarded zones', 'ZONE', ZONE, 'reactPct', '%', 'Reaction, set off in the core', 'Time to open fire when set off by an agent in the core, percent of normal.');
addTunable('Gangs', 'Guarded zones', 'ZONE', ZONE, 'huntPct', '%', 'Hunt length', 'How long defenders hunt before giving up, percent of the gang hunt time.');
addTunable('Gangs', 'Guarded zones', 'ZONE', ZONE, 'leash', 'm', 'Chase beyond the edge', 'Defenders never follow further than this past the zone’s edge.');
addTunable('Gangs', 'Lookouts', 'LOOKOUT', LOOKOUT, 'every', '', 'One lookout per this many squads', '1 gives every squad a lookout.', true);
addTunable('Gangs', 'Lookouts', 'LOOKOUT', LOOKOUT, 'reach', 'tiles', 'Roof search radius', 'Only roofs this close to where the squad starts.', true);
addTunable('Gangs', 'Lookouts', 'LOOKOUT', LOOKOUT, 'minHeight', 'dm', 'Lowest roof used', 'Roofs lower than this get no lookout.', true);
addTunable('Gangs', 'Lookouts', 'LOOKOUT', LOOKOUT, 'spotPct', '%', 'Height bonus on watch', 'Share of the roof-height sight bonus a lookout gets before it is alerted.');
addTunable('Gangs', 'Lookouts', 'LOOKOUT', LOOKOUT, 'aimPenalty', 'pts', 'Aim penalty', 'Hit chance taken off a lookout’s shots.');
addTunable('Gangs', 'Passing word', 'GANG_WORD', GANG_WORD, 'reach', 'm', 'Word reaches', 'Gang squads within this distance of a sighting hear about it (0 turns word off).');
addTunable('Gangs', 'Passing word', 'GANG_WORD', GANG_WORD, 'help', 'm', 'Come to help within', 'If the first gang is hunting, squads this close join the hunt.');
addTunable('Gangs', 'Passing word', 'GANG_WORD', GANG_WORD, 'delay', 's', 'Word takes', 'Time for word to get round.');
addTunable('Gangs', 'Passing word', 'GANG_WORD', GANG_WORD, 'meter', 'pts', 'Word gives awareness', 'Meter (out of 1000) a warned gang gets; 500 or more means it knows you on sight.');
addTunable('Gangs', 'Passing word', 'GANG_WORD', GANG_WORD, 'every', 's', 'Passes word at most every', 'How often one gang squad can spread the word.');

// ---- police
const cop = UNIT_TYPES[2];
addTunable('Police', 'Response', 'POLICE', POLICE_RESPONSE, 'delay', 's', 'Arrives after', 'From the first report of trouble to the squad stepping out of the car.');
addTunable('Police', 'Response', 'POLICE', POLICE_RESPONSE, 'squad', '', 'Officers per car', 'Officers in each squad.');
addTunable('Police', 'Response', 'POLICE', POLICE_RESPONSE, 'max', '', 'Most officers at once', 'No new squads while this many are on the streets.');
addTunable('Police', 'Response', 'POLICE', POLICE_RESPONSE, 'arriveMin', 'm', 'Car stops at least', 'The car stops at least this far from the scene, out of sight if it can.');
addTunable('Police', 'Response', 'POLICE', POLICE_RESPONSE, 'arriveMax', 'm', 'Car stops at most', 'And no further than this.');
addTunable('Police', 'Response', 'POLICE', POLICE_RESPONSE, 'stay', 's', 'Stays on a quiet scene', 'How long a squad looks round a quiet scene before leaving.');
addTunable('Police', 'Response', 'POLICE', POLICE_RESPONSE, 'scene', 'm', 'Fresh trouble keeps them within', 'New trouble this close to a squad on the scene keeps it there.');
addTunable('Police', 'Response', 'POLICE', POLICE_RESPONSE, 'hearPct', '%', 'Officers hear trouble within', 'Officers on foot come to look at gunfire, blasts, alarms and run-overs out to this share of how far the noise carries. Gangs hear out to 60%.');
addTunable('Police', 'Awareness', 'POLICE_AWARE', POLICE_AWARE, 'gainFar', 'pts', 'Suspicion per look, far', 'Meter added per look at a Pursue agent at the edge of sight. Covert agents add nothing. Thresholds and cooling are the gangs\' (Gangs > Awareness).');
addTunable('Police', 'Awareness', 'POLICE_AWARE', POLICE_AWARE, 'gainNear', 'pts', 'Suspicion per look, close', 'Meter added per look at a Pursue agent right next to them.');
addTunable('Police', 'Awareness', 'POLICE_AWARE', POLICE_AWARE, 'readyPct', '%', 'Suspicion of Engage agents', 'How suspicious police get of Engage agents, percent of Pursue. 0: carrying openly is no crime.');
addTunable('Police', 'Awareness', 'POLICE_AWARE', POLICE_AWARE, 'forget', 's', 'Recognition wears off after', 'Once the wanted level is back to 0, police start to forget the agents\' faces this long after they came to know them, even while watching them.');
addTunable('Police', 'Awareness', 'POLICE_AWARE', POLICE_AWARE, 'covertRecognise', '%', 'Recognises Covert agents within', 'Until it wears off, police recognise a Covert agent they know (and who isn\'t wanted) only this close, percent of the range they would notice them from.');
addTunable('Police', 'Awareness', 'POLICE_AWARE', POLICE_AWARE, 'distractedPct', '%', 'Sight while distracted', 'An officer working a scene (not hunting anyone, not suspicious of an agent) notices people only this far, percent of its usual range.');
addTunable('Police', 'Wanted', 'POLICE', POLICE_RESPONSE, 'wanted', 's', 'Wanted for', 'Anyone who attacks police, or is seen by police attacking anyone, is wanted this long. Gangs also recognise a Covert agent who attacked anyone within this time.');
addTunable('Police', 'Wanted', 'POLICE', POLICE_RESPONSE, 'search', 's', 'Gives up the hunt after', 'How long officers hunt a wanted unit they have lost sight of.');
addTunable('Police', 'Wanted', 'cop', cop, 'spot', 'm', 'Sight range', 'How far an officer notices a wanted agent in Engage stance.');
addTunable('Police', 'Crowd control', 'POLICE', POLICE_RESPONSE, 'cordon', 'm', 'Cordon radius', 'Officers keep bystanders this far back from a scene.');
addTunable('Police', 'Crowd control', 'POLICE_CROWD', POLICE_CROWD, 'near', 'm', 'Bystander near the target within', 'A bystander this close to an officer\'s target makes the officer hesitate to shoot.');
addTunable('Police', 'Crowd control', 'POLICE_CROWD', POLICE_CROWD, 'lane', 'm', 'Bystander in the line of fire within', 'A bystander this close to the line between an officer and its target, short of the target, makes the officer hesitate.');
addTunable('Police', 'Crowd control', 'POLICE_CROWD', POLICE_CROWD, 'perPerson', '%', 'Hesitation per bystander', 'Chance an officer ready to shoot holds fire instead, for each bystander in the way.');
addTunable('Police', 'Crowd control', 'POLICE_CROWD', POLICE_CROWD, 'fleeingPct', '%', 'A fleeing bystander counts', 'A bystander running away counts this much, percent of a calm one.');
addTunable('Police', 'Crowd control', 'POLICE_CROWD', POLICE_CROWD, 'maxHold', '%', 'Most hesitation', 'The chance of holding fire never goes above this, so a crowd slows police but never stops them.');
addTunable('Police', 'Crowd control', 'POLICE_CROWD', POLICE_CROWD, 'pause', 's', 'Wait after holding fire', 'An officer who holds fire waits this long before trying again.');
addTunable('Police', 'Crowd control', 'POLICE', POLICE_RESPONSE, 'clearReach', 'm', 'Moves people within', 'Officers move along bystanders this close to them.');
addTunable('Police', 'Fighting', 'cop', cop, 'hp', 'hp', 'Health', 'Hit points of an officer (next squad).');
addTunable('Police', 'Fighting', 'cop', cop, 'tactics', '%', 'Target sense', '0 shoots whoever is closest; 100 picks the biggest threat in range.');
addTunable('Police', 'Fighting', 'cop', cop, 'nerve', '%', 'Nerve', 'How much risk officers take: 0 rarely look out from cover and are easily pinned; 100 always look for a shot, are never pinned and take no cover. Each one is up to 15 either side of this.');
addTunable('Police', 'Wanted level', 'HEAT', POLICE_HEAT, 'hitCivilian', 'pts', 'Points per civilian hit', 'Wanted points an agent earns for each hit on a civilian.');
addTunable('Police', 'Wanted level', 'HEAT', POLICE_HEAT, 'killCivilian', 'pts', 'Points per civilian killed', 'Extra wanted points when the hit kills.');
addTunable('Police', 'Wanted level', 'HEAT', POLICE_HEAT, 'hitOfficer', 'pts', 'Points per officer hit', 'Wanted points for each hit on an officer.');
addTunable('Police', 'Wanted level', 'HEAT', POLICE_HEAT, 'killOfficer', 'pts', 'Points per officer killed', 'Extra wanted points when the hit kills an officer.');
addTunable('Police', 'Wanted level', 'HEAT', POLICE_HEAT, 'killGang', 'pts', 'Points per gang member killed', 'Extra wanted points for killing a gang member.');
addTunable('Police', 'Wanted level', 'HEAT', POLICE_HEAT, 'hitGang', 'pts', 'Points per gang member hit', 'Wanted points for each hit on a gang member.');
addTunable('Police', 'Wanted level', 'HEAT', POLICE_HEAT, 'shotOfficer', 'pts', 'Points per shot at an officer', 'Wanted points for each shot an agent fires at an officer, hit or miss.');
addTunable('Police', 'Wanted level', 'HEAT', POLICE_HEAT, 'hitPoliceCar', 'pts', 'Points per hit on a police car', 'Wanted points for each hit an agent lands on a police car.');
addTunable('Police', 'Wanted level', 'HEAT_AT', POLICE_HEAT.at, '2', 'pts', '2 stars at', 'Wanted points that reach 2 stars.');
addTunable('Police', 'Wanted level', 'HEAT_AT', POLICE_HEAT.at, '3', 'pts', '3 stars at', 'Wanted points that reach 3 stars.');
addTunable('Police', 'Wanted level', 'HEAT_AT', POLICE_HEAT.at, '4', 'pts', '4 stars at', 'Wanted points that reach 4 stars.');
addTunable('Police', 'Wanted level', 'HEAT', POLICE_HEAT, 'cool', 's', 'Quiet before stars drain', 'With no agent wanted this long, the points start to drain.');
addTunable('Police', 'Wanted level', 'HEAT', POLICE_HEAT, 'drain', 'pts/tick', 'Drain rate', 'Points lost per tick (20 a second) once quiet.');
addTunable('Police', 'Escalation', 'HEAT_SQUAD', POLICE_HEAT.squad, '2', '', 'Squad size at 2 stars', 'Officers per car at 2 stars.');
addTunable('Police', 'Escalation', 'HEAT_MAX', POLICE_HEAT.max, '2', '', 'Most officers at 2 stars', 'Officers on the streets at once at 2 stars.');
addTunable('Police', 'Escalation', 'HEAT_DELAY', POLICE_HEAT.delay, '2', 's', 'Response time at 2 stars', 'From the call to the squad stepping out of the car.');
addTunable('Police', 'Escalation', 'HEAT_ARMOUR', POLICE_HEAT.armour, '2', 'hp', 'Armour at 2 stars', 'Extra health per officer.');
addTunable('Police', 'Escalation', 'HEAT_REINF', POLICE_HEAT.reinforce, '2', 's', 'Extra squad every, at 2 stars', 'While an agent is wanted, another squad is sent after them this often (0 = none).');
addTunable('Police', 'Escalation', 'HEAT_SQUAD', POLICE_HEAT.squad, '3', '', 'Squad size at 3 stars', 'Officers per car at 3 stars.');
addTunable('Police', 'Escalation', 'HEAT_MAX', POLICE_HEAT.max, '3', '', 'Most officers at 3 stars', 'Officers on the streets at once at 3 stars.');
addTunable('Police', 'Escalation', 'HEAT_DELAY', POLICE_HEAT.delay, '3', 's', 'Response time at 3 stars', 'From the call to the squad stepping out of the car.');
addTunable('Police', 'Escalation', 'HEAT_ARMOUR', POLICE_HEAT.armour, '3', 'hp', 'Armour at 3 stars', 'Extra health per officer.');
addTunable('Police', 'Escalation', 'HEAT_REINF', POLICE_HEAT.reinforce, '3', 's', 'Extra squad every, at 3 stars', 'While an agent is wanted, another squad is sent after them this often (0 = none).');
addTunable('Police', 'Escalation', 'HEAT_SQUAD', POLICE_HEAT.squad, '4', '', 'Squad size at 4 stars', 'Officers per car at 4 stars.');
addTunable('Police', 'Escalation', 'HEAT_MAX', POLICE_HEAT.max, '4', '', 'Most officers at 4 stars', 'Officers on the streets at once at 4 stars.');
addTunable('Police', 'Escalation', 'HEAT_DELAY', POLICE_HEAT.delay, '4', 's', 'Response time at 4 stars', 'From the call to the squad stepping out of the car.');
addTunable('Police', 'Escalation', 'HEAT_ARMOUR', POLICE_HEAT.armour, '4', 'hp', 'Armour at 4 stars', 'Extra health per officer.');
addTunable('Police', 'Escalation', 'HEAT_REINF', POLICE_HEAT.reinforce, '4', 's', 'Extra squad every, at 4 stars', 'While an agent is wanted, another squad is sent after them this often (0 = none).');

// ---- agents
for (const st of STANCES) {
  addTunable('Agents', 'Stances', `stance.${st.id}`, st, 'speed', '%', `${st.label}: speed`, `Movement speed in ${st.label} stance, percent of full.`);
  addTunable('Agents', 'Stances', `stance.${st.id}`, st, 'noticed', '%', `${st.label}: noticed from`, `How far enemies notice an agent in ${st.label} stance, percent of their sight range.`);
  addTunable('Agents', 'Stances', `stance.${st.id}`, st, 'runOver', '', `${st.label}: runs people over`, `A driver in ${st.label} stance: 0 stops for anyone, 1 runs down gangs and police, 2 runs down anyone in the way.`);
  // a stance that never moves on its own (Covert) has no leash to tune
  if (st.seekCover) addTunable('Agents', 'Stances', `stance.${st.id}`, st, 'leash', 'm', `${st.label}: strays from its spot`, `How far an agent in ${st.label} stance moves on its own from where you put it, for cover or a shot. 0: no limit.`);
}
const agent = UNIT_TYPES[0];
addTunable('Agents', 'Senses and fighting', 'agent', agent, 'spot', 'm', 'Closes in on enemies within', 'How far off an agent in Pursue stance goes after an enemy it can see (the eyesight stat adjusts it).');
addTunable('Agents', 'Senses and fighting', 'agent', agent, 'tactics', '%', 'Target sense', '0 shoots whoever is closest; 100 picks the biggest threat in range.');
addTunable('Agents', 'Take cover', 'TAKE_COVER', TAKE_COVER, 'reach', 'tiles', 'Looks this far', 'How far each way an agent looks for a spot when you press Cover.');
addTunable('Agents', 'Take cover', 'TAKE_COVER', TAKE_COVER, 'threatReach', 'tiles', 'Enemies within', 'Enemies further off than this are left out of the choice.');
addTunable('Agents', 'Take cover', 'TAKE_COVER', TAKE_COVER, 'maxThreats', '', 'Enemies weighed', 'At most this many known enemies, nearest first, are weighed.');
addTunable('Agents', 'Take cover', 'TAKE_COVER', TAKE_COVER, 'cover', 'pts', 'Cover worth', 'Points for each level of cover against each enemy (half cover 1, a wall 2).');
addTunable('Agents', 'Take cover', 'TAKE_COVER', TAKE_COVER, 'exposed', 'pts', 'Exposure cost', 'Points off for each enemy with a clear line to the spot and no cover from it.');
addTunable('Agents', 'Take cover', 'TAKE_COVER', TAKE_COVER, 'shot', 'pts', 'Shot worth', 'Points for each enemy in gun range the agent could shoot from the spot.');
addTunable('Agents', 'Take cover', 'TAKE_COVER', TAKE_COVER, 'perTile', 'pts', 'Walk cost', 'Points off for each tile of the way to the spot.');
addTunable('Agents', 'Take cover', 'TAKE_COVER', TAKE_COVER, 'closer', 'pts', 'Toward-enemy cost', 'Points off for each tile a spot is nearer the enemies than the agent is now (averaged over them).');
addTunable('Agents', 'Take cover', 'TAKE_COVER', TAKE_COVER, 'away', 'pts', 'Away-from-enemy worth', 'Points for each tile a spot is further from the enemies than the agent is now (averaged over them).');
addTunable('Agents', 'Take cover', 'TAKE_COVER', TAKE_COVER, 'keepOff', 'tiles', 'Keep off enemies', 'A spot closer than this to an enemy, and closer to it than the agent is now, is never picked.');
addTunable('Agents', 'Take cover', 'TAKE_COVER', TAKE_COVER, 'apart', 'tiles', 'Spots apart', 'Spots picked by one Cover order stay at least this far apart.');
addTunable('Agents', 'Take cover', 'TAKE_COVER', TAKE_COVER, 'maxPath', 'tiles', 'Longest way there', 'A spot whose route is longer than this is skipped (it is round the far side of a building).');
addTunable('Agents', 'Stances', 'BACK_TO_POST', BACK_TO_POST, 'calm', 's', 'Goes back after a quiet', 'How long with no target, no hit taken and no shot fired before an agent walks back to where you put it.');
addTunable('Agents', 'Stances', 'BACK_TO_POST', BACK_TO_POST, 'slack', 'm', 'Counts as at its spot within', 'An agent closer than this to where you put it stays where it is.');
addTunable('Agents', 'Squad link', 'SQUAD_LINK', SQUAD_LINK, 'radius', 'm', 'Squad link range', 'Agents this close share what they see, and an idle one moves up to help a squadmate who is shooting or being shot. 0 turns it off.');
addTunable('Agents', 'Squad link', 'SQUAD_LINK', SQUAD_LINK, 'recent', 's', 'Counts as in a fight for', 'How long after a squadmate last fired or was hit the others still come to help.');
addTunable('Agents', 'Squad link', 'SQUAD_LINK', SQUAD_LINK, 'hear', 'm', 'Hear gunfire within', 'Idle agents turn towards enemy gunfire this close; Pursue ones go to look.');
addTunable('Agents', 'Location orders', 'DUTY', DUTY, 'fireRadius', 'm', 'Fire here: zone on a tap', 'Zone size when Fire here is given with a plain tap.');
addTunable('Agents', 'Location orders', 'DUTY', DUTY, 'splash', 'm', 'Fire here: spread at a bare spot', 'Shots at an empty spot land this far round it and rattle anyone this close.');
addTunable('Agents', 'Location orders', 'DUTY', DUTY, 'guardRadius', 'm', 'Guard: ring on a tap', 'Guard ring size when given with a plain tap.');
addTunable('Agents', 'Location orders', 'DUTY', DUTY, 'leash', 'm', 'Guard: follows past the ring', 'How far past the ring a guard chases an intruder before going back.');
addTunable('Agents', 'Location orders', 'DUTY', DUTY, 'patrolRadius', 'm', 'Patrol: ring on a tap', 'Patrol ring size when given with a plain tap.');
addTunable('Agents', 'Location orders', 'DUTY', DUTY, 'resume', 's', 'Patrol: walks on after', 'Quiet time after a fight before a patrol walks on.');

// ---- everyone
addTunable('Everyone', 'Fight length', 'FIGHT_PACE', FIGHT_PACE, 'toughness', '%', 'Toughness', 'Agents, gangs and police take this much punishment, percent of their health. Higher makes fights last longer.');
addTunable('Everyone', 'Fight length', 'FIGHT_PACE', FIGHT_PACE, 'agents', '%', 'Agents tougher still', 'Extra toughness for your agents on top, percent. Longer fights favour the bigger side, so this keeps a squad able to take on more than one gang.');
addTunable('Everyone', 'Fight length', 'FIGHT_PACE', FIGHT_PACE, 'damage', '%', 'Damage', 'Every weapon hit, percent of the weapon’s own damage (civilians too).');
addTunable('Everyone', 'Fight length', 'FIGHT_PACE', FIGHT_PACE, 'rate', '%', 'Fire rate', 'How fast every gun fires, percent of its own rate. Lower also spreads out suppression.');
addTunable('Everyone', 'Fight length', 'FIGHT_PACE', FIGHT_PACE, 'burst', '%', 'Agents: quick-kill guard from', 'Gunfire past this much of an agent’s health within one span does only the cut below. Lower makes a sudden death rarer.');
addTunable('Everyone', 'Fight length', 'FIGHT_PACE', FIGHT_PACE, 'burstOthers', '%', 'Gangs and police: guard from', 'The same guard for gang members and officers.');
addTunable('Everyone', 'Fight length', 'FIGHT_PACE', FIGHT_PACE, 'burstCut', '%', 'Damage past the guard', 'Percent of its damage a hit still does once the guard is passed. 100 turns the guard off.');
addTunable('Everyone', 'Fight length', 'FIGHT_PACE', FIGHT_PACE, 'span', 's', 'Guard span', 'How long the guard adds up hits before starting again.');
addTunable('Everyone', 'Aiming', 'AIM', AIM, 'raise', 's', 'Engage: low ready to aimed', 'Time to bring a gun held pointed down up onto a target (Engage stance, and the low half of a draw from Covert).');
addTunable('Everyone', 'Aiming', 'AIM', AIM, 'lower', 's', 'Lowers the gun after', 'Quiet time with nothing to shoot before a gun goes back to the stance\'s carry.');
addTunable('Everyone', 'Aiming', 'AIM', AIM, 'twistFree', '°', 'Full pace aiming within', 'Moving with the gun up and pointing within this angle of the way it goes, a person keeps their full pace (the chest twists to aim).');
addTunable('Everyone', 'Aiming', 'AIM', AIM, 'twistBack', '°', 'Backpedals aiming past', 'With the gun pointing this far off the way it goes or more, a person backpedals at the speed below.');
addTunable('Everyone', 'Aiming', 'AIM', AIM, 'backpedal', 'm/s', 'Backpedal speed', 'The most a person moves with the gun pointing back behind them; between the two angles above, a sidestep, in between.');
addTunable('Everyone', 'Mission ramp', 'ENEMY_RAMP', ENEMY_RAMP, 'toughness', '%', 'Enemy toughness, mission 1', 'How much punishment gang members and officers take in the first mission, percent of the usual. Lower makes them go down faster.');
addTunable('Everyone', 'Mission ramp', 'ENEMY_RAMP', ENEMY_RAMP, 'damage', '%', 'Enemy damage, mission 1', 'How hard their hits on your agents land in the first mission, percent of the usual.');
addTunable('Everyone', 'Mission ramp', 'ENEMY_RAMP', ENEMY_RAMP, 'step', '%', 'Added each mission', 'Both of the above rise by this much with every mission.');
addTunable('Everyone', 'Mission ramp', 'ENEMY_RAMP', ENEMY_RAMP, 'max', '%', 'Ceiling', 'Neither goes past this, however many missions.');
addTunable('Everyone', 'Reaction', 'REACTION', REACTION, 'base', 's', 'First-shot delay', 'Gang members and officers wait this long after first going on alert before they can fire.');
addTunable('Everyone', 'Reaction', 'REACTION', REACTION, 'spread', 's', 'Extra delay, up to', 'Some wait up to this much longer, so a squad doesn’t all open up at once.');
addTunable('Everyone', 'Suppression', 'SUPPRESS', SUPPRESS, 'decay', 'pts/tick', 'Fades by', 'Suppression lost per tick once the shooting stops (out of 100).');
addTunable('Everyone', 'Suppression', 'SUPPRESS', SUPPRESS, 'aim', 'pts', 'Aim lost when fully rattled', 'Hit chance lost at full suppression, less when partly rattled.');
addTunable('Everyone', 'Suppression', 'SUPPRESS', SUPPRESS, 'pin', 'pts', 'Pinned down at', 'At or above this (for a Steady nerve; half this for Cautious, never for Reckless), a fighter stays in cover: it doesn\'t lean out to fire or look, and enemies stop pushing forward.');
addTunable('Everyone', 'Nerve', 'NERVE', NERVE, 'peekSlow', 's', 'Looks out every, Cautious', 'Behind cover with no shot, how long a Cautious fighter waits between looks out for one.');
addTunable('Everyone', 'Nerve', 'NERVE', NERVE, 'peekFast', 's', 'Looks out every, Reckless', 'The same for a Reckless fighter; in between, in proportion.');
addTunable('Everyone', 'Nerve', 'NERVE', NERVE, 'lookShort', 's', 'A look lasts, Cautious', 'How long a Cautious fighter stays leaned out looking (it can be hit while out).');
addTunable('Everyone', 'Nerve', 'NERVE', NERVE, 'lookLong', 's', 'A look lasts, Reckless', 'The same for a Reckless fighter.');
addTunable('Everyone', 'Nerve', 'NERVE', NERVE, 'linger', 's', 'Stays out after a shot', 'After firing leaned out, how long past the next shot being due it stays out.');
addTunable('Everyone', 'Nerve', 'NERVE', NERVE, 'holdBack', '%', 'Holds back at or below', 'Gangs and police this careful wait in cover rather than push in on someone they can\'t hit.');
addTunable('Everyone', 'Nerve', 'NERVE', NERVE, 'charge', '%', 'Charges at or above', 'Fighters this bold take no cover, and with a shot they keep running at the target, firing as they go.');
addTunable('Everyone', 'Nerve', 'NERVE', NERVE, 'rushTo', 'm', 'Charges to within', 'How close a charging fighter runs in before it stops to fire.');
addTunable('Everyone', 'High ground', 'HEIGHT', HEIGHT, 'rise', 'dm', 'Counts as high ground from', 'A shooter at least this much higher than its target has the high ground.');
addTunable('Everyone', 'High ground', 'HEIGHT', HEIGHT, 'aim', 'pts', 'Aim bonus', 'Hit chance added from the high ground.');
addTunable('Everyone', 'High ground', 'HEIGHT', HEIGHT, 'range', '%', 'Range bonus', 'Extra weapon range from the high ground, percent.');
addTunable('Everyone', 'High ground', 'HEIGHT', HEIGHT, 'viewPer', 'dm', 'One extra tile of sight per', 'Sight from a roof grows one tile per this much height.');
addTunable('Everyone', 'High ground', 'HEIGHT', HEIGHT, 'viewMax', 'tiles', 'Most extra sight', 'Cap on the extra sight from height.');

// ---- traffic
addTunable('Traffic', 'Driving', 'VEHICLE', VEHICLE, 'cruise', 'm/s', 'Cruising speed', 'Speed of traffic going about its business.');
addTunable('Traffic', 'Driving', 'VEHICLE', VEHICLE, 'drive', 'm/s', 'Squad car speed', 'Speed of a car your agents drive.');
addTunable('Traffic', 'Driving', 'VEHICLE', VEHICLE, 'turnRadius', 'm', 'Tightest turn', 'Radius of the tightest circle a car drives on full lock (at its rear axle); tighter streets than this make it turn round in goes.');
addTunable('Traffic', 'Driving', 'VEHICLE', VEHICLE, 'steerTicks', 's', 'Wheel to full lock in', 'How long the driver takes to turn the wheel from straight to full lock.');
addTunable('Traffic', 'Driving', 'VEHICLE', VEHICLE, 'shuffle', 'm/s', 'Turning-round speed', 'Speed backing up and edging round when turning in goes.');
addTunable('Traffic', 'Driving', 'VEHICLE', VEHICLE, 'board', 'm', 'Get in from', 'Agents get in once this close to the car.');
addTunable('Traffic', 'Stopping', 'VEHICLE', VEHICLE, 'carAhead', 'm', 'Stops behind a car within', 'Traffic stops for a car this far ahead in its lane.');
addTunable('Traffic', 'Stopping', 'VEHICLE', VEHICLE, 'footAhead', 'm', 'Stops for people within', 'Traffic stops for someone on foot this far ahead in its lane.');
addTunable('Traffic', 'Stopping', 'VEHICLE', VEHICLE, 'waitPast', 's', 'Squeezes past after', 'A car stuck this long behind another car squeezes past it (never past people).');
addTunable('Traffic', 'Stopping', 'VEHICLE', VEHICLE, 'turnAfter', 's', 'Turns round after', 'Held up this long by people in the road, a car turns round and goes another way.');
addTunable('Traffic', 'Stopping', 'VEHICLE', VEHICLE, 'pastFor', 's', 'Squeezes past for', 'How long it ignores what is ahead while squeezing past.');
addTunable('Traffic', 'Fleeing', 'VEHICLE', VEHICLE, 'flee', 'm/s', 'Fleeing speed', 'Speed of traffic getting away from trouble.');
addTunable('Traffic', 'Fleeing', 'VEHICLE', VEHICLE, 'fearExtra', 'm', 'Scared from further by', 'Traffic flees trouble from this much further than people on foot.');
addTunable('Traffic', 'Fleeing', 'VEHICLE', VEHICLE, 'fleeFor', 's', 'Flees for', 'How long a scared car keeps fleeing.');
addTunable('Traffic', 'Damage', 'VEHICLE', VEHICLE, 'hp', 'hp', 'Car strength', 'How much gunfire, blasts and crashes a car takes (next city for parked cars).');
addTunable('Traffic', 'Damage', 'VEHICLE', VEHICLE, 'burnAt', 'hp', 'Catches fire at', 'Strength left at which a car catches fire and everyone gets out.');
addTunable('Traffic', 'Damage', 'VEHICLE', VEHICLE, 'burnFor', 's', 'Burns for', 'A burning car blows up after this long unless the fire crew puts it out.');
addTunable('Traffic', 'Damage', 'VEHICLE', VEHICLE, 'blast', 'm', 'Blast radius', 'How far an exploding car hurts people and other cars.');
addTunable('Traffic', 'Damage', 'VEHICLE', VEHICLE, 'blastDamage', 'hp', 'Blast damage', 'Damage to someone right beside an exploding car (less further out).');
addTunable('Traffic', 'Damage', 'VEHICLE', VEHICLE, 'blastInside', 'hp', 'Blast damage inside', 'Damage to anyone still inside when the car blows (riders normally bail out once it catches fire).');
addTunable('Traffic', 'Damage', 'VEHICLE', VEHICLE, 'blastCars', 'hp', 'Blast damage to cars', 'Damage an explosion does to cars close by (chain reactions).');
addTunable('Traffic', 'Damage', 'VEHICLE', VEHICLE, 'passThrough', '%', 'Shots through to riders', 'Share of a shot at someone inside a car that reaches them; the car takes the rest.');
addTunable('Traffic', 'From the car', 'VEHICLE', VEHICLE, 'driveBy', '%', 'Drive-by accuracy', 'Accuracy shooting from a moving car, percent of normal.');
addTunable('Traffic', 'From the car', 'VEHICLE', VEHICLE, 'hitSpeed', 'm/s', 'Hurts from', 'Least speed at which a squad car hurts someone it hits.');
addTunable('Traffic', 'From the car', 'VEHICLE', VEHICLE, 'hitDamage', '%', 'Hit damage', 'Damage per hit, as a percent of the car speed in mm per tick (at full speed 400, 28% is 112).');
addTunable('Traffic', 'Arrivals', 'VEHICLE', VEHICLE, 'arriveFrom', 'm', 'Police and gang cars start', 'How far off a police or gang car starts on its way in.');
addTunable('Traffic', 'Arrivals', 'GANG_BACKUP', GANG_BACKUP, 'every', 's', 'Gang backup every', 'While a gang hunts you, another car of gang members comes this often (0 = never).');
addTunable('Traffic', 'Arrivals', 'GANG_BACKUP', GANG_BACKUP, 'max', '', 'Most gang backup cars', 'Gang backup cars in one city.');
addTunable('Traffic', 'Arrivals', 'GANG_BACKUP', GANG_BACKUP, 'squad', '', 'Gang members per car', 'How many gang members each backup car brings.');
addTunable('Traffic', 'Emergency services', 'EMS', EMS, 'arriveFrom', 'm', 'Fire engines and ambulances start', 'How far off a fire engine or ambulance starts on its way in.');
addTunable('Traffic', 'Emergency services', 'EMS', EMS, 'fireDelay', 's', 'Fire engine sets off after', 'From a car catching fire to the fire engine setting off.');
addTunable('Traffic', 'Emergency services', 'EMS', EMS, 'douse', 's', 'Spraying to put a fire out', 'Seconds of spraying by one firefighter (two share it) to put a burning car out.');
addTunable('Traffic', 'Emergency services', 'EMS', EMS, 'sprayReach', 'm', 'Spray reach', 'Firefighters spray from this close.');
addTunable('Traffic', 'Emergency services', 'EMS', EMS, 'ambulanceDelay', 's', 'Ambulance sets off after', 'From someone going down to the ambulance setting off.');
addTunable('Traffic', 'Emergency services', 'EMS', EMS, 'tend', 's', 'Time with each casualty', 'How long a paramedic spends with each person before moving on.');
addTunable('Traffic', 'Emergency services', 'EMS', EMS, 'scene', 'm', 'Scene size', 'Casualties within this distance are seen to on one visit.');
addTunable('Traffic', 'Emergency services', 'EMS', EMS, 'safeReach', 'm', 'Wait while shooting within', 'Crews wait while there has been gunfire or a blast this close lately.');
addTunable('Traffic', 'Emergency services', 'EMS', EMS, 'safeFor', 's', 'Quiet needed', 'How long it must be quiet before crews go in.');
addTunable('Traffic', 'Emergency services', 'EMS', EMS, 'crew', '', 'Crew per vehicle', 'Firefighters or paramedics in each vehicle.');
addTunable('Traffic', 'Emergency services', 'EMS', EMS, 'max', '', 'Most out at once', 'Fire engines and ambulances out at the same time.');
addTunable('Everyone', 'Walking about', 'CROWD', CROWD, 'paceSpread', '%', 'Pace spread', 'People walk this much faster or slower than the usual pace, each their own.');
addTunable('Everyone', 'Walking about', 'CROWD', CROWD, 'errand', '%', 'Errands', 'Share of walks that go somewhere down the street on the sidewalk (the rest are short strolls).');
addTunable('Everyone', 'Walking about', 'CROWD', CROWD, 'errandMax', 'tiles', 'Longest errand', 'How far an errand can take someone.');
addTunable('Everyone', 'Walking about', 'CROWD', CROWD, 'pauseMore', 's', 'Pauses between walks', 'Up to this long standing about between walks.');
addTunable('Everyone', 'Onlookers', 'CROWD', CROWD, 'see', 'm', 'Seen from', 'Bodies, burning cars and fresh wrecks draw onlookers who see them from this far.');
addTunable('Everyone', 'Onlookers', 'CROWD', CROWD, 'chance', '%', 'Chance to come and look', 'Each check (every second), the chance someone who sees it walks over to look.');
addTunable('Everyone', 'Onlookers', 'CROWD', CROWD, 'coveredChance', '%', 'Chance for a covered body', 'The same once a paramedic has covered the body.');
addTunable('Everyone', 'Onlookers', 'CROWD', CROWD, 'cap', '', 'Most onlookers', 'Most people gathered round one sight.');
addTunable('Everyone', 'Onlookers', 'CROWD', CROWD, 'near', 'm', 'Keep back at least', 'Onlookers stand at least this far off.');
addTunable('Everyone', 'Onlookers', 'CROWD', CROWD, 'stay', 's', 'Stay at least', 'How long an onlooker stays, at least.');
addTunable('Everyone', 'Onlookers', 'CROWD', CROWD, 'again', 's', 'Before looking again', 'After looking, how long before the same person comes to look again.');
addTunable('Everyone', 'Movement', 'SPEED_RAMP', SPEED_RAMP, 'speedUp', 's', 'Standing to a full run in', 'People speed up rather than setting off at full speed: this long from standing to a full run, so a walk is reached sooner. 0 is instant.');
addTunable('Everyone', 'Movement', 'SPEED_RAMP', SPEED_RAMP, 'slowDown', 's', 'Full run to standing in', 'People slow down rather than stopping dead, starting in time to stop at the end of the route or at a hold point. 0 is instant.');
addTunable('Everyone', 'Movement', 'TURNS', TURNS, 'lookAhead', 's', 'Start a turn before the corner by', 'People round the corners of their routes: they start curving this long before reaching a corner, at the speed they are going, so runners swing wider than walkers. 0 turns on the spot. The animation lab\'s Corners loop uses this too.');
addTunable('Everyone', 'Movement', 'TURNS', TURNS, 'max', 'm', 'Never start a turn further out than', 'Caps how far before a corner the curve starts, however fast.');
addTunable('Everyone', 'Movement', 'TURNS', TURNS, 'shrink', '%', 'Tight turns curve in closer by', 'Past a right angle the curve starts nearer the corner: 100 shrinks it to nothing at an about-turn, 0 rounds every corner as wide.');
addTunable('Everyone', 'Movement', 'TURNS', TURNS, 'pivotOver', '°', 'Don\'t round corners sharper than', 'A corner turning further than this is not curved round at all: people go to the corner and turn there (in the animation lab a runner pivots there).');
addTunable('Everyone', 'Movement', 'TURNS', TURNS, 'pivotAbove', 'm/s', 'Pivot at a sharp corner above', 'Faster than this when they reach a sharp corner (or turn back on a new order), people brake hard, plant a foot and pivot, as in the animation lab\'s Shuttle. Slower, they stop and step round.');
addTunable('Everyone', 'Movement', 'TURNS', TURNS, 'pivotTicks', 's', 'A pivot takes', 'How long a runner stands at a sharp corner while pivoting before setting off the other way.');
addTunable('Everyone', 'Movement', 'TURNS', TURNS, 'stepRoundTicks', 's', 'Stepping round takes', 'How long a walker stands at a sharp corner while stepping round to face the new way.');

// ---- weapons
for (const wk of WEAPONS) {
  const weaponLabel = wk.label;
  const tunableId = `weapon.${wk.id}`;
  addTunable('Weapons', weaponLabel, tunableId, wk, 'range', 'm', 'Range', 'Furthest it can hit.');
  addTunable('Weapons', weaponLabel, tunableId, wk, 'effective', 'm', 'Best range', 'How close an agent in Pursue stance gets before it stops closing in.');
  addTunable('Weapons', weaponLabel, tunableId, wk, 'damage', 'hp', 'Damage', 'Hit points per hit, out to its effective range.');
  addTunable('Weapons', weaponLabel, tunableId, wk, 'farDamage', '%', 'Damage at full range', 'Percent of its damage a hit still does at the furthest it can hit, falling evenly from its effective range.');
  addTunable('Weapons', weaponLabel, tunableId, wk, 'rate', '/min', 'Rate of fire', 'Shots a minute, the same as the animation lab\'s Rate of fire for this gun; Fight length > Fire rate slows every gun from this. At most 1200 a minute (one shot a tick) after that.');
  addTunable('Weapons', weaponLabel, tunableId, wk, 'draw', 's', 'Draw time', 'Covert: from put away (holstered or slung) to aimed.');
  addTunable('Weapons', weaponLabel, tunableId, wk, 'swing', '°/s', 'Swing speed', 'How fast an aimed gun turns onto a new target; Pursue holds the gun up, so this is all the delay there.');
  addTunable('Weapons', weaponLabel, tunableId, wk, 'accuracy', '%', 'Hit chance up close', 'Hit chance at point blank, before other effects.');
  addTunable('Weapons', weaponLabel, tunableId, wk, 'falloff', 'pts', 'Hit chance lost per 10 m', 'How fast accuracy drops with distance.');
  addTunable('Weapons', weaponLabel, tunableId, wk, 'moving', 'pts', 'Hit chance lost on the move', 'Lost while the shooter is moving.');
  addTunable('Weapons', weaponLabel, tunableId, wk, 'climb', 'pts', 'Hit chance lost per shot in a run', 'Muzzle climb: each shot takes this off the next one\'s hit chance; it settles back 15% a tick once firing stops.');
  if (wk.close !== undefined) addTunable('Weapons', weaponLabel, tunableId, wk, 'close', 'pts', 'Clumsy up close by', 'Hit chance lost at point blank, fading out by 10 m.');
  addTunable('Weapons', weaponLabel, tunableId, wk, 'mag', '', 'Magazine', 'Rounds per magazine.');
  addTunable('Weapons', weaponLabel, tunableId, wk, 'reload', 's', 'Reload time', 'Time to reload.');
  addTunable('Weapons', weaponLabel, tunableId, wk, 'suppress', 'pts', 'Suppression per shot', 'Added to the target, hit or miss (out of 100).');
  addTunable('Weapons', weaponLabel, tunableId, wk, 'kg', 'kg', 'Weight', 'Counted against an agent’s carrying strength.');
  addTunable('Weapons', weaponLabel, tunableId, wk, 'velocity', 'm/s', 'Bullet speed', 'How fast its rounds fly, as drawn: its tracers fly at this, slowed by the animation lab\'s Tracers > Speed share. Hits are still settled the moment it fires.');
}

// grenades: what agents and gang members throw (agents with the Frag and Smoke buttons)
addTunable('Weapons', 'Grenades', 'GRENADE', GRENADE, 'range', 'm', 'Throw range', 'Furthest a frag can be thrown (gang members throw only frags); a spot further off is thrown at as far as it goes.');
addTunable('Weapons', 'Grenades', 'GRENADE', GRENADE, 'scatter', '%', 'Lands off the spot by up to', 'Percent of the throw\'s distance it can land away from the spot, in each direction.');
addTunable('Weapons', 'Grenades', 'GRENADE', GRENADE, 'roll', '%', 'Rolls on up to', 'Percent of the throw\'s distance a grenade bounces and rolls on after it comes down: a third to all of this, mostly the way it was thrown; it bounces off walls, cars and people in its way.');
addTunable('Weapons', 'Grenades', 'GRENADE', GRENADE, 'underhand', 'm', 'Toss underhand below', 'A throw coming down closer than this, with nothing in the way to clear, is tossed underhand on a low arc.');
addTunable('Weapons', 'Grenades', 'GRENADE', GRENADE, 'wallBack', '%', 'Comes back off a wall', 'Percent of the way it had still to go that a grenade drops back off a wall it hits in flight.');
addTunable('Weapons', 'Grenades', 'GRENADE', GRENADE, 'rebound', '%', 'Rolls on after a bounce', 'Percent of the roll it had left that a grenade keeps each time it bounces off a wall, car or person.');
addTunable('Weapons', 'Grenades', 'GRENADE', GRENADE, 'rollSpeed', 'm/s', 'Rolling speed', 'How fast it rolls on; it only lands (and its fuse only starts) once it stops.');
addTunable('Weapons', 'Grenades', 'GRENADE', GRENADE, 'fuse', 's', 'Goes off after landing', 'How long a frag lies on the ground before it explodes.');
addTunable('Weapons', 'Grenades', 'GRENADE', GRENADE, 'damage', 'hp', 'Damage at the centre', 'Less further out, none at the blast radius; anything solid in between shields.');
addTunable('Weapons', 'Grenades', 'GRENADE', GRENADE, 'radius', 'm', 'Blast radius', 'How far a frag hurts people.');
addTunable('Weapons', 'Grenades', 'GRENADE', GRENADE, 'cars', 'hp', 'Damage to cars', 'At the centre, less further out.');
addTunable('Weapons', 'Grenades', 'GRENADE', GRENADE, 'suppress', 'pts', 'Suppression', 'Added to everyone close enough to be rattled (out of 100).');
addTunable('Weapons', 'Grenades', 'GRENADE', GRENADE, 'shock', 'm', 'Rattles everyone within', 'How far the blast adds its suppression, walls or not.');
addTunable('Weapons', 'Grenades', 'GRENADE', GRENADE, 'react', 's', 'People run clear after', 'How long after a frag lands that people near it start running clear.');
addTunable('Weapons', 'Grenades', 'GRENADE', GRENADE, 'agent', '', 'Frags per agent', 'Each agent sets out with this many (and Restock grenades gives this many back).');
addTunable('Weapons', 'Grenades', 'GRENADE', GRENADE, 'gangPct', '%', 'Gang members carrying one', 'About this share of gang members carry one frag.');
addTunable('Weapons', 'Flashbang', 'FLASH', FLASH, 'range', 'm', 'Throw range', 'Furthest a flashbang can be thrown; lighter than a frag, it goes further. A spot further off is thrown at as far as it goes.');
addTunable('Weapons', 'Flashbang', 'FLASH', FLASH, 'fuse', 's', 'Goes off after landing', 'How long a flashbang lies on the ground before it goes off.');
addTunable('Weapons', 'Flashbang', 'FLASH', FLASH, 'radius', 'm', 'Dazes everyone within', 'How far the flash dazes people who have a clear line to it (walls and smoke stop it).');
addTunable('Weapons', 'Flashbang', 'FLASH', FLASH, 'ticks', 's', 'Dazed for', 'How long someone right at it stays dazed: no aiming, no throwing, pinned down.');
addTunable('Weapons', 'Flashbang', 'FLASH', FLASH, 'edge', '%', 'At the edge, dazed for', 'Percent of that time for someone at the edge of its reach; in between it shrinks evenly.');
addTunable('Weapons', 'Flashbang', 'FLASH', FLASH, 'suppress', 'pts', 'Suppression', 'Added to everyone it dazes (out of 100).');
addTunable('Weapons', 'Flashbang', 'FLASH', FLASH, 'agent', '', 'Flashbangs per agent', 'Each agent sets out with this many (and Restock grenades gives this many back).');
addTunable('Weapons', 'Smoke', 'SMOKE', SMOKE, 'range', 'm', 'Throw range', 'Furthest a smoke grenade can be thrown; the canister is heavier than a frag, so it falls shorter. A spot further off is thrown at as far as it goes.');
addTunable('Weapons', 'Smoke', 'SMOKE', SMOKE, 'radius', 'm', 'Cloud radius', 'How wide a smoke cloud spreads; no one sees or shoots into, out of or through it.');
addTunable('Weapons', 'Smoke', 'SMOKE', SMOKE, 'ticks', 's', 'Cloud lasts', 'From landing to gone, including the last moments when it thins and stops blocking.');
addTunable('Weapons', 'Smoke', 'SMOKE', SMOKE, 'agent', '', 'Smoke grenades per agent', 'Each agent sets out with this many (and Restock grenades gives this many back).');
addTunable('Weapons', 'Sticky bomb', 'STICKY', STICKY, 'range', 'm', 'Throw range', 'Furthest a sticky bomb can be thrown; the heaviest thing thrown, so the shortest. A spot (or wall) further off is thrown at as far as it goes.');
addTunable('Weapons', 'Sticky bomb', 'STICKY', STICKY, 'grab', 'm', 'Sticks to anyone within', 'Where it comes down it sticks to the nearest living person this close (not the thrower), or else to a car it hits, and goes where they go.');
addTunable('Weapons', 'Sticky bomb', 'STICKY', STICKY, 'fuse', 's', 'Goes off after hitting', 'How long after it comes down it explodes, as a frag does (the frag\'s damage and reach).');
addTunable('Weapons', 'Sticky bomb', 'STICKY', STICKY, 'agent', '', 'Sticky bombs per agent', 'Each agent sets out with this many (and Restock grenades gives this many back).');
addTunable('Weapons', 'Charges', 'CHARGE', CHARGE, 'reach', 'm', 'Plants from within', 'How close the agent must get to the spot before setting the charge.');
addTunable('Weapons', 'Charges', 'CHARGE', CHARGE, 'plant', 's', 'Time to set', 'How long setting a charge takes; the agent can\'t fire meanwhile, and gives it up if moved off the spot.');
addTunable('Weapons', 'Charges', 'CHARGE', CHARGE, 'timer', 's', 'Timed charge goes off after', 'From when it is set.');
addTunable('Weapons', 'Charges', 'CHARGE', CHARGE, 'damage', 'hp', 'Damage at the centre', 'Less further out, none at the blast radius; anything solid in between shields.');
addTunable('Weapons', 'Charges', 'CHARGE', CHARGE, 'radius', 'm', 'Blast radius', 'How far a charge hurts people.');
addTunable('Weapons', 'Charges', 'CHARGE', CHARGE, 'cars', 'hp', 'Damage to cars', 'At the centre, less further out.');
addTunable('Weapons', 'Charges', 'CHARGE', CHARGE, 'shock', 'm', 'Rattles everyone within', 'How far the blast adds a frag\'s suppression, walls or not.');
addTunable('Weapons', 'Charges', 'CHARGE', CHARGE, 'agent', '', 'Charges per agent', 'Timed and remote come from the same stock. Each agent sets out with this many (and Restock grenades gives this many back).');
addTunable('Weapons', 'Tripwire mine', 'TRIP', TRIP, 'reach', 'm', 'Plants from within', 'How close the agent must get to the spot on the wall before fixing the mine.');
addTunable('Weapons', 'Tripwire mine', 'TRIP', TRIP, 'plant', 's', 'Time to fix', 'How long fixing a mine to the wall takes; the agent can\'t fire meanwhile.');
addTunable('Weapons', 'Tripwire mine', 'TRIP', TRIP, 'length', 'm', 'Trip line length', 'How far the trip line runs straight out from the wall, unless you drag it out as you place the mine.');
addTunable('Weapons', 'Tripwire mine', 'TRIP', TRIP, 'lengthMin', 'm', 'Shortest trip line', 'The least a press and drag can set the trip line to.');
addTunable('Weapons', 'Tripwire mine', 'TRIP', TRIP, 'lengthMax', 'm', 'Longest trip line', 'The most a press and drag can set the trip line to.');
addTunable('Weapons', 'Tripwire mine', 'TRIP', TRIP, 'near', 'm', 'Trips anyone within', 'Anyone on foot this close to the line sets it off.');
addTunable('Weapons', 'Tripwire mine', 'TRIP', TRIP, 'ring', 'm', 'Proximity ring', 'Set on open ground, a mine is a proximity mine: anyone on foot this close sets it off, unless you drag its ring out as you place it.');
addTunable('Weapons', 'Tripwire mine', 'TRIP', TRIP, 'ringMin', 'm', 'Smallest proximity ring', 'The least a press and drag on the ground can set the ring to.');
addTunable('Weapons', 'Tripwire mine', 'TRIP', TRIP, 'ringMax', 'm', 'Largest proximity ring', 'The most a press and drag on the ground can set the ring to.');
addTunable('Weapons', 'Tripwire mine', 'TRIP', TRIP, 'arm', 's', 'Goes live after', 'From when it is fixed; it waits longer while anyone is on the line.');
addTunable('Weapons', 'Tripwire mine', 'TRIP', TRIP, 'fuse', 's', 'Goes off after tripped', 'From when someone walks into the line.');
addTunable('Weapons', 'Tripwire mine', 'TRIP', TRIP, 'anyone', '', 'Agents set it off too', '1: anyone on foot sets it off, your agents included. 0: only others do.');
addTunable('Weapons', 'Tripwire mine', 'TRIP', TRIP, 'damage', 'hp', 'Damage at the centre', 'Less further out, none at the blast radius; anything solid in between shields.');
addTunable('Weapons', 'Tripwire mine', 'TRIP', TRIP, 'radius', 'm', 'Blast radius', 'How far the blast hurts people.');
addTunable('Weapons', 'Tripwire mine', 'TRIP', TRIP, 'cars', 'hp', 'Damage to cars', 'At the centre, less further out.');
addTunable('Weapons', 'Tripwire mine', 'TRIP', TRIP, 'shock', 'm', 'Rattles everyone within', 'How far the blast adds a frag\'s suppression, walls or not.');
addTunable('Weapons', 'Tripwire mine', 'TRIP', TRIP, 'agent', '', 'Tripwire mines per agent', 'Each agent sets out with this many (and Restock grenades gives this many back).');

export const TUNABLES: readonly Tunable[] = list;

/** Each entry's built-in value, in sim units. */
const DEFAULTS = new Map<string, number>(list.map((tunable) => [tunable.id, tunable.obj[tunable.key] as number]));

export function rawValue(tunable: Tunable): number {
  return tunable.obj[tunable.key] as number;
}
export function defaultValue(tunable: Tunable): number {
  return DEFAULTS.get(tunable.id)!;
}
/** Shown value of a sim value. */
export function displayValue(tunable: Tunable, raw: number): number {
  const shown = raw / SCALE[tunable.unit];
  return Math.round(shown * 1000) / 1000;
}
export function displayStep(tunable: Tunable): number {
  return STEP[tunable.unit];
}
/** Set from a shown value; stored as a whole number, never below zero. Returns the sim value. */
export function setShown(tunable: Tunable, shown: number): number {
  const raw = Math.max(0, Math.round(shown * SCALE[tunable.unit]));
  tunable.obj[tunable.key] = raw;
  return raw;
}
export function resetOne(tunable: Tunable): void {
  tunable.obj[tunable.key] = defaultValue(tunable);
}

/** Changed values only, by id, in sim units. */
export function changes(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const tunable of list) if (rawValue(tunable) !== defaultValue(tunable)) out[tunable.id] = rawValue(tunable);
  return out;
}

/**
 * Starting points for the panel: each sets some values to a percentage of
 * their built-in number and puts everything else back. The balance report
 * takes them too (`npm run balance -- --preset hard`).
 */
export const PRESETS: { id: string; label: string; help: string; pct: Record<string, number> }[] = [
  { id: 'builtin', label: 'Built-in', help: 'Every value as shipped.', pct: {} },
  {
    id: 'forgiving',
    label: 'Forgiving',
    help: 'Gangs notice later, open fire slower and calm down sooner; agents are tougher; police take more to escalate.',
    pct: {
      'gang.spot': 80,
      'AWARE.gainFar': 70,
      'AWARE.gainNear': 70,
      'AWARE.decay': 200,
      'REACTION.base': 175,
      'REACTION.spread': 150,
      'gang.hp': 85,
      'FIGHT_PACE.agents': 115,
      'gang.tactics': 60,
      'HEAT.hitCivilian': 60,
      'HEAT.killCivilian': 60,
      'HEAT.hitOfficer': 60,
      'HEAT.killOfficer': 60,
      'HEAT.drain': 200,
      'GANG_WORD.help': 60,
      'GANG_BACKUP.every': 150,
    },
  },
  {
    id: 'hard',
    label: 'Hard',
    help: 'Gangs notice sooner, fire faster, fight smarter and hold a grudge; agents are less tough; police escalate quickly.',
    pct: {
      'gang.spot': 115,
      'AWARE.gainFar': 130,
      'AWARE.gainNear': 130,
      'AWARE.decay': 50,
      'REACTION.base': 50,
      'REACTION.spread': 50,
      'gang.hp': 120,
      'FIGHT_PACE.agents': 85,
      'gang.tactics': 180,
      'cop.tactics': 130,
      'HEAT.hitCivilian': 150,
      'HEAT.killCivilian': 150,
      'HEAT.hitOfficer': 150,
      'HEAT.killOfficer': 150,
      'GANG_WORD.help': 140,
      'GANG_BACKUP.every': 70,
    },
  },
];

/** Put everything back, then apply a preset. Returns how many values it changed. */
export function applyPreset(id: string): number {
  const preset = PRESETS.find((candidate) => candidate.id === id);
  for (const tunable of list) resetOne(tunable);
  if (!preset) return 0;
  let count = 0;
  for (const tunable of list) {
    const pc = preset.pct[tunable.id];
    if (pc === undefined) continue;
    tunable.obj[tunable.key] = Math.max(0, Math.round((defaultValue(tunable) * pc) / 100));
    if (rawValue(tunable) !== defaultValue(tunable)) count++;
  }
  return count;
}

/** Apply saved changes (unknown ids and bad values are skipped); everything else goes back to default. */
export function applyChanges(saved: Record<string, unknown>): number {
  let count = 0;
  for (const tunable of list) {
    const savedValue = saved[tunable.id];
    if (typeof savedValue === 'number' && Number.isFinite(savedValue) && savedValue >= 0) {
      tunable.obj[tunable.key] = Math.round(savedValue);
      count++;
    } else resetOne(tunable);
  }
  return count;
}
