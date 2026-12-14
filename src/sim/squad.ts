// The player's agents when not under a direct order: guard and patrol duties,
// returning fire, and helping a squadmate who is in a fight.

import { DUTY, HEIGHT, SQUAD_LINK, STANCES } from '../content/combat.ts';
import { squadSees } from './awareness.ts';
import { rangeAt, seekCover } from './cover.ts';
import { chase } from './gangs.ts';
import { canHit, clearLine, fireClear, fireLine, floorOf, isEnemy } from './lineOfFire.ts';
import { reach } from './loadout.ts';
import { tileOf } from './map.ts';
import { dist } from './math.ts';
import { inZone } from './mission.ts';
import { ringPoint } from './orders.ts';
import { boardThink, railThink, stopHere } from './riding.ts';
import { unitById } from './spawning.ts';
import { AGENT, DUTY_FIRE, DUTY_GUARD, DUTY_PATROL, HOSTILE, type Unit } from './unit.ts';
import { tileLine } from './vision.ts';
import type { World } from './worldState.ts';

/** Can u land a shot on the spot (x, y) from where it stands, with some gun it carries? */
export function spotClear(w: World, u: Unit, x: number, y: number): boolean {
  if (dist(u.x, u.y, x, y) > reach(u)) return false;
  if (u.layer) return tileLine(w.map, tileOf(u.x), tileOf(u.y), tileOf(x), tileOf(y), floorOf(w, u) + HEIGHT.eye, HEIGHT.eye);
  return fireLine(w.map, tileOf(u.x), tileOf(u.y), tileOf(x), tileOf(y));
}

/** A shot this unit could take at t, whoever t is. */
export function canShoot(w: World, u: Unit, t: Unit): boolean {
  if (t.hp <= 0 || u.weapon < 0) return false;
  if (dist(u.x, u.y, t.x, t.y) > rangeAt(w, u, t, reach(u))) return false;
  return fireClear(w, u, t);
}

/** Location orders. Returns true when the order has decided what u does this tick. */
export function dutyThink(w: World, u: Unit): boolean {
  if (u.duty === DUTY_FIRE) {
    // stay put while the spot (or something in the zone) can be shot at; else close in
    const t = u.target ? unitById(w, u.target) : undefined;
    const ok = (t && canShoot(w, u, t)) || spotClear(w, u, u.dutyX, u.dutyY);
    if (ok) {
      if (u.moving && u.chasing) stopHere(u);
      u.chasing = 0;
    } else if (!u.moving && (w.tick + u.id) % 20 === 0) chase(w, u, u.dutyX, u.dutyY);
    return true;
  }
  if (u.duty === DUTY_GUARD) {
    const t = u.target ? unitById(w, u.target) : undefined;
    if (t && t.hp > 0 && canShoot(w, u, t)) {
      if (u.moving && u.chasing) stopHere(u);
      u.chasing = 0;
      return true;
    }
    const away = dist(u.x, u.y, u.dutyX, u.dutyY);
    if ((w.tick + u.id) % 10 !== 0) return true;
    if (away <= u.dutyR + DUTY.leash) {
      // go after the nearest enemy in the guarded area that you can see
      let best: Unit | null = null;
      let bd = Infinity;
      for (const h of w.units) {
        if (h.hp <= 0 || !isEnemy(w, u, h) || !inZone(u, h)) continue;
        const d = dist(u.x, u.y, h.x, h.y);
        if (d < bd && clearLine(w, u, h)) {
          best = h;
          bd = d;
        }
      }
      if (best) {
        chase(w, u, best.x, best.y);
        return true;
      }
    }
    // nothing to fight: back to the post
    if (away > 1500 && (!u.moving || u.chasing)) {
      chase(w, u, u.dutyX, u.dutyY);
      u.chasing = 0;
    }
    return true;
  }
  if (u.duty === DUTY_PATROL) {
    if (u.target) {
      // a fight: stop and have it out, then walk on
      if (u.moving) stopHere(u);
      u.dutyT = w.tick;
      return true;
    }
    if (u.moving || w.tick - u.dutyT < DUTY.resume || (w.tick + u.id) % 5 !== 0) return true;
    const [cx, cy] = ringPoint(w, u.dutyX, u.dutyY, u.dutyLeg, u.dutyR);
    // at (or stuck short of) the current point: on to the next one
    if (dist(u.x, u.y, cx, cy) < 2500 || u.dutyT === -1) u.dutyLeg = (u.dutyLeg + 1) & 7;
    const [px, py] = ringPoint(w, u.dutyX, u.dutyY, u.dutyLeg, u.dutyR);
    chase(w, u, px, py);
    u.chasing = 0;
    // a point it can't reach counts as passed next time round
    u.dutyT = u.moving ? -1000 : -1;
    return true;
  }
  return false;
}

export function agentThink(w: World, u: Unit): void {
  if (u.ride || u.hold) return;
  if (u.board) return boardThink(w, u);
  if (u.rail) return railThink(w, u);
  if (u.duty && dutyThink(w, u)) return;
  if (u.focus) {
    // attack order: close in until there is a clear shot
    const f = unitById(w, u.focus);
    if (!f || f.hp <= 0) {
      u.focus = 0;
      if (u.chasing) stopHere(u);
      u.chasing = 0;
    } else if (canHit(w, u, f)) {
      if (u.chasing === 2) {
        if (!u.moving) u.chasing = 0;
      } else {
        if (u.chasing && u.moving) stopHere(u);
        u.chasing = 0;
        if (!u.moving && STANCES[u.stance].seekCover) seekCover(w, u, f);
      }
    } else if ((!u.moving || u.chasing) && (w.tick + u.id) % 20 === 0) chase(w, u, f.x, f.y);
    return;
  }
  if (u.chasing === 2) {
    if (!u.moving) u.chasing = 0;
    return;
  }
  if (u.chasing) {
    const t = u.target ? unitById(w, u.target) : undefined;
    if (t && canHit(w, u, t)) stopHere(u);
    if (!u.moving) u.chasing = 0;
    return;
  }
  if (!u.moving && u.target && STANCES[u.stance].seekCover) {
    const t = unitById(w, u.target);
    if (t && t.hp > 0 && seekCover(w, u, t)) return;
  }
  if (u.moving || (w.tick + u.id) % 10 !== 0) return;
  const cur = u.target ? unitById(w, u.target) : undefined;
  if (cur && cur.hp > 0 && canHit(w, u, cur)) return;
  if (assistThink(w, u)) return;
  if (!STANCES[u.stance].chase) return;
  // aggressive and idle: close in on the nearest hostile the squad can see
  let best: Unit | null = null;
  let bd = Infinity;
  for (const h of w.units) {
    if (h.kind !== HOSTILE || h.hp <= 0) continue;
    const d = dist(u.x, u.y, h.x, h.y);
    if (d < bd && squadSees(w, u, h)) {
      best = h;
      bd = d;
    }
  }
  if (best) chase(w, u, best.x, best.y);
}

/**
 * Squad link: an idle agent with no shot of its own moves up on the enemy that
 * a squadmate nearby is shooting at or being shot by, until it has a shot too.
 * Ready and Aggressive do it at once; Covert only once the squad is under fire.
 * Location orders and train trips keep an agent where it was told to be.
 */
export function assistThink(w: World, u: Unit): boolean {
  const r = SQUAD_LINK.radius;
  if (r <= 0 || u.duty || u.weapon < 0) return false;
  if (!STANCES[u.stance].fireAtWill && (w.squadHurtTick < 0 || w.tick - w.squadHurtTick > 200)) return false;
  let best: Unit | null = null;
  let bd = Infinity;
  const consider = (e: Unit | undefined): void => {
    if (!e || e.hp <= 0 || e.ride || !isEnemy(w, u, e)) return;
    const d = dist(u.x, u.y, e.x, e.y);
    if (d < bd) {
      best = e;
      bd = d;
    }
  };
  for (const a of w.units) {
    if (a.kind !== AGENT || a === u || a.hp <= 0 || dist(a.x, a.y, u.x, u.y) > r) continue;
    const busy = w.tick - a.busyTick <= SQUAD_LINK.recent;
    const hit = w.tick - a.hurtTick <= SQUAD_LINK.recent;
    if (!busy && !hit) continue;
    if (busy && a.target) consider(unitById(w, a.target));
    if (hit) for (const e of w.units) if (e.target === a.id && e.kind !== AGENT) consider(e);
  }
  if (!best) return false;
  const e: Unit = best;
  chase(w, u, e.x, e.y);
  return u.chasing === 1;
}
