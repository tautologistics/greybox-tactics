// SPDX-License-Identifier: Apache-2.0
// The simulation's public face: a fixed 20 Hz tick, integer state, commands in,
// state out. No rendering, DOM or network code lives in the simulation. The
// client changes the game only through issue(), and every issued command is
// logged with its tick so a run can be replayed bit-for-bit.
//
// The code is split by system in the files named below; this file only lists
// what the rest of the game may use.

export { TICK_HZ, TICK_MS, AGENT, CIVILIAN, HOSTILE, POLICE, AGENT_RADIUS, CIV_RADIUS, AGENT_SPEED, CIV_SPEED, CIV_RUN, CALM, CURIOUS, CAUTIOUS, FLEEING, DUTY_NONE, DUTY_FIRE, DUTY_GUARD, DUTY_PATROL, TACTIC_ADVANCE, TACTIC_FALL_BACK, TACTIC_FLANK } from './unit.ts';
export type { Unit } from './unit.ts';
export { LEG } from './commands.ts';
export type { MoveCmd, LootCmd, HoldCmd, StopCmd, SpawnCmd, EventCmd, StanceCmd, PickupCmd, AttackCmd, DutyCmd, EnterCmd, BoardCmd, ExitCmd, PlaceCmd, PostureCmd, ClearCmd, ThrowCmd, PlantCmd, DetonateCmd, RestockCmd, Command } from './commands.ts';
export { CHARGE_REMOTE, CHARGE_TIMED, FLASHBANG, FRAG, NEVER, SMOKE_GRENADE, PROXIMITY, STICKY_BOMB, TRIPWIRE } from './worldState.ts';
export { MISSION_RUNNING, MISSION_EXTRACT, MISSION_WON, MISSION_LOST, EXTRACT_RADIUS, MISSION_GUARDS, TARGET_HP_PCT, POSTURES } from './worldState.ts';
export type { Drop, Shot, Incident, WorldOptions, SquadMember, Mission, PoliceSquad, Dispatch, World, EmsCall, Warn, Zone, Heat, Throw, Cloud } from './worldState.ts';
export { createWorld, unitById, allAgents as agents } from './spawning.ts';
export { buildOf, loadOf, capacityOf, speedPct, fitKit, canCarry, canTake, isKit, kitRoom, KIT } from './loadout.ts';
export { zoneOf, zoneLevelAt, zoneAlarm, KIND_ELIMINATE, KIND_ESCORT, KIND_RESCUE, KIND_SABOTAGE, KIND_SUBDUE, SABOTAGE_VEHICLE, SABOTAGE_DEVICE, SABOTAGE_BUILDING } from './mission.ts';
export { lassoChance, lassoBusy } from './lasso.ts';
export { FIX_DEVICE, FIX_BUILDING, fixtureById, damageFixture, type Fixture } from './fixtures.ts';
export { WARD_HELD, WARD_WITH } from './unit.ts';
export { planMove } from './movement.ts';
export type { MovePlan } from './movement.ts';
export { issue } from './orders.ts';
export { addEvent } from './civilians.ts';
export { heatOf, watchful, awareness } from './awareness.ts';
export type { Awareness } from './awareness.ts';
export { coverAgainst, hitChance } from './cover.ts';
export { fireLine, fireClear, fireLean, shotPath, carBlocks } from './lineOfFire.ts';
export { wantedLevel } from './police.ts';
export { enemyRamp } from './fighting.ts';
export { damageCar } from './carDamage.ts';
export { stepWorld as step } from './tick.ts';
export { canThrow, landingSpot } from './grenades.ts';
export { cloudRadius, smokeBlocks } from './smoke.ts';
export { hashWorld, snapshot, restore, makeReplay, runReplay } from './snapshot.ts';
export type { Snapshot, Replay } from './snapshot.ts';
export * from './turns.ts';
