// SPDX-License-Identifier: Apache-2.0
// Sound cues, all made on the fly with Web Audio (no sound files): gunshots by
// weapon, explosions, crashes, car alarms, fires catching, sirens on police
// cars, fire engines and ambulances, and two plain cues for the player (a fight
// starting, an agent going down). Louder near the middle of the view and panned
// left or right of it; muffled when it happens somewhere your squad can't see.
// Placeholders: the point is to draw attention, not to sound finished. The recipes are
// here; their numbers (voices, pitches, reaches) are the theme's.

import { ALARM, CLANG, CUES, SHOT_VOICES, SIRENS, SOUND_REACH } from '#theme/look/sound.ts';

/** A siren on a moving emergency vehicle this frame. */
export interface SirenSrc {
  id: number;
  /** 1 police, 3 fire engine, 4 ambulance (the vehicle's role). */
  kind: number;
  x: number;
  z: number;
  muffled: boolean;
}

interface ShotVoice {
  /** Filter: lowpass or bandpass, and its frequency. */
  filter: BiquadFilterType;
  freq: number;
  /** Seconds the crack takes to die away. */
  decay: number;
  /** The low thump under it, in Hz (0 = none). */
  thump: number;
  gain: number;
}

/** Gunshot voices by weapon, how far each kind of sound carries (m), sirens, the car alarm,
 *  the crash's clang and the player's cues: the theme's (themes/starter/look/sound.ts). */
const SHOTS = SHOT_VOICES as Record<string, ShotVoice>;
const REACH = SOUND_REACH;
const MAX_VOICES = 32;

/** A wailing siren's pitch (Hz) at time `ph` seconds: from `low` up to `high` and back once a `cycle`. */
function wail(siren: { low: number; high: number; cycle: number }, ph: number): number {
  return siren.low + (siren.high - siren.low) * (0.5 - 0.5 * Math.cos((2 * Math.PI * ph) / siren.cycle));
}

export class Sound {
  enabled = true;
  /** 0 to 1. */
  volume = 0.7;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private voices = 0;
  private lx = 0;
  private lz = 0;
  private rx = 1;
  private rz = 0;
  private sirens = new Map<number, { osc: OscillatorNode; gain: GainNode; pan: StereoPannerNode; lp: BiquadFilterNode; kind: number }>();

  /** Browsers only allow sound after the player touches the page: call on every press. */
  unlock(): void {
    if (!this.enabled) return;
    const AC: typeof AudioContext | undefined = (globalThis as any).AudioContext ?? (globalThis as any).webkitAudioContext;
    if (!AC) return;
    if (!this.ctx) {
      try {
        this.ctx = new AC();
      } catch {
        return;
      }
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.ctx.destination);
      const sampleCount = this.ctx.sampleRate;
      this.noise = this.ctx.createBuffer(1, sampleCount, sampleCount);
      const samples = this.noise.getChannelData(0);
      for (let i = 0; i < sampleCount; i++) samples[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    if (!on) this.sirensUpdate([]);
    if (this.master) this.master.gain.value = on ? this.volume : 0;
  }

  setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    if (this.master && this.enabled) this.master.gain.value = this.volume;
  }

  /** Where the player listens from: the point the camera looks at, and its turn. */
  listen(x: number, z: number, yaw: number): void {
    this.lx = x;
    this.lz = z;
    // the view's right-hand direction on the ground
    this.rx = Math.cos(yaw);
    this.rz = -Math.sin(yaw);
  }

  private ready(): AudioContext | null {
    if (!this.enabled || !this.ctx || !this.master || this.ctx.state !== 'running') return null;
    return this.ctx;
  }

  /** Loudness (0-1) and pan (-1..1) for a sound at (x, z) that carries `reach` metres. */
  private place(x: number, z: number, reach: number): [number, number] {
    const dx = x - this.lx;
    const dz = z - this.lz;
    const distance = Math.hypot(dx, dz);
    if (distance >= reach) return [0, 0];
    const gain = (1 - distance / reach) ** 2;
    const pan = distance < 1 ? 0 : Math.max(-1, Math.min(1, ((dx * this.rx + dz * this.rz) / distance) * Math.min(1, distance / 15)));
    return [gain, pan];
  }

  /** Send a one-off sound out through gain, pan and (if muffled) a low filter. */
  private out(ctx: AudioContext, gain: number, pan: number, muffled: boolean, life: number): AudioNode {
    const gainNode = ctx.createGain();
    gainNode.gain.value = muffled ? gain * 0.6 : gain;
    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    gainNode.connect(panner);
    let head: AudioNode = gainNode;
    if (muffled) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 650;
      lp.connect(gainNode);
      head = lp;
    }
    panner.connect(this.master!);
    this.voices++;
    setTimeout(() => {
      this.voices--;
      panner.disconnect();
    }, life * 1000 + 100);
    return head;
  }

  private noiseBurst(ctx: AudioContext, to: AudioNode, startAt: number, len: number): AudioBufferSourceNode {
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    source.connect(to);
    source.start(startAt, Math.random() * 0.5, len);
    return source;
  }

  shot(weapon: string, x: number, z: number, muffled: boolean): void {
    const ctx = this.ready();
    if (!ctx || this.voices >= MAX_VOICES) return;
    const [g, pan] = this.place(x, z, REACH.shot);
    if (g < 0.015) return;
    const voice = SHOTS[weapon] ?? SHOTS.pistol;
    const now = ctx.currentTime;
    const life = voice.decay * 3 + 0.05;
    const bus = this.out(ctx, g * voice.gain, pan, muffled, life);
    // the crack: filtered noise, struck hard and dying fast
    const filter = ctx.createBiquadFilter();
    filter.type = voice.filter;
    filter.frequency.value = voice.freq * (0.9 + Math.random() * 0.2);
    filter.Q.value = voice.filter === 'bandpass' ? 0.9 : 0.7;
    const env = ctx.createGain();
    env.gain.setValueAtTime(1, now);
    env.gain.exponentialRampToValueAtTime(0.001, now + voice.decay * 3);
    filter.connect(env);
    env.connect(bus);
    this.noiseBurst(ctx, filter, now, life);
    // the thump
    if (voice.thump) {
      const oscillator = ctx.createOscillator();
      oscillator.frequency.setValueAtTime(voice.thump, now);
      oscillator.frequency.exponentialRampToValueAtTime(voice.thump * 0.45, now + 0.09);
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.9, now);
      og.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      oscillator.connect(og);
      og.connect(bus);
      oscillator.start(now);
      oscillator.stop(now + 0.15);
    }
  }

  boom(x: number, z: number, muffled: boolean): void {
    const ctx = this.ready();
    if (!ctx) return;
    const [g, pan] = this.place(x, z, REACH.boom);
    if (g < 0.01) return;
    const now = ctx.currentTime;
    const bus = this.out(ctx, Math.min(1, g * 1.4), pan, muffled, 2.6);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2400, now);
    filter.frequency.exponentialRampToValueAtTime(120, now + 1.6);
    const env = ctx.createGain();
    env.gain.setValueAtTime(1, now);
    env.gain.exponentialRampToValueAtTime(0.001, now + 2.4);
    filter.connect(env);
    env.connect(bus);
    this.noiseBurst(ctx, filter, now, 2.5);
    const oscillator = ctx.createOscillator();
    oscillator.frequency.setValueAtTime(70, now);
    oscillator.frequency.exponentialRampToValueAtTime(28, now + 0.9);
    const og = ctx.createGain();
    og.gain.setValueAtTime(1, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 1.2);
    oscillator.connect(og);
    og.connect(bus);
    oscillator.start(now);
    oscillator.stop(now + 1.25);
  }

  crash(x: number, z: number, muffled: boolean): void {
    const ctx = this.ready();
    if (!ctx) return;
    const [g, pan] = this.place(x, z, REACH.crash);
    if (g < 0.01) return;
    const now = ctx.currentTime;
    const bus = this.out(ctx, g * 0.8, pan, muffled, 0.8);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 900;
    const env = ctx.createGain();
    env.gain.setValueAtTime(1, now);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
    filter.connect(env);
    env.connect(bus);
    this.noiseBurst(ctx, filter, now, 0.4);
    // a metal clang
    for (const hz of CLANG) {
      const oscillator = ctx.createOscillator();
      oscillator.type = 'square';
      oscillator.frequency.value = hz;
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.08, now);
      og.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
      oscillator.connect(og);
      og.connect(bus);
      oscillator.start(now);
      oscillator.stop(now + 0.62);
    }
  }

  /** A car alarm: two notes back and forth for a couple of seconds. */
  alarm(x: number, z: number, muffled: boolean): void {
    const ctx = this.ready();
    if (!ctx) return;
    const [g, pan] = this.place(x, z, REACH.alarm);
    if (g < 0.01) return;
    const now = ctx.currentTime;
    const bus = this.out(ctx, g * 0.22, pan, muffled, 2.6);
    const oscillator = ctx.createOscillator();
    oscillator.type = 'square';
    for (let i = 0; i < ALARM.times; i++) oscillator.frequency.setValueAtTime(ALARM.notes[i % ALARM.notes.length], now + i * ALARM.hold);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2600;
    oscillator.connect(lp);
    lp.connect(bus);
    oscillator.start(now);
    oscillator.stop(now + 2.4);
  }

  /** A car catching fire: a rush of flame. */
  ignite(x: number, z: number, muffled: boolean): void {
    const ctx = this.ready();
    if (!ctx) return;
    const [g, pan] = this.place(x, z, REACH.fire);
    if (g < 0.01) return;
    const now = ctx.currentTime;
    const bus = this.out(ctx, g * 0.7, pan, muffled, 1.8);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 700;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, now);
    env.gain.exponentialRampToValueAtTime(1, now + 0.35);
    env.gain.exponentialRampToValueAtTime(0.001, now + 1.6);
    filter.connect(env);
    env.connect(bus);
    this.noiseBurst(ctx, filter, now, 1.7);
  }

  /** Plain cues for the player, the same wherever the camera is. */
  cue(kind: 'contact' | 'down'): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bus = this.out(ctx, 0.25, 0, false, 0.7);
    const notes = CUES[kind];
    notes.forEach((hz, i) => {
      const oscillator = ctx.createOscillator();
      oscillator.type = kind === 'contact' ? 'square' : 'sine';
      oscillator.frequency.value = hz;
      const og = ctx.createGain();
      const startAt = now + i * 0.11;
      og.gain.setValueAtTime(0.001, startAt);
      og.gain.exponentialRampToValueAtTime(kind === 'contact' ? 0.35 : 0.8, startAt + 0.01);
      og.gain.exponentialRampToValueAtTime(0.001, startAt + 0.16);
      oscillator.connect(og);
      og.connect(bus);
      oscillator.start(startAt);
      oscillator.stop(startAt + 0.17);
    });
  }

  /** Keep a looping siren on each vehicle in the list, and stop the rest. Call every frame. */
  sirensUpdate(list: SirenSrc[]): void {
    const ctx = this.ready();
    const keep = new Set<number>();
    if (ctx) {
      const now = ctx.currentTime;
      for (const siren of list) {
        const [g, pan] = this.place(siren.x, siren.z, REACH.siren);
        if (g < 0.01) continue;
        keep.add(siren.id);
        let voice = this.sirens.get(siren.id);
        if (!voice) {
          const osc = ctx.createOscillator();
          osc.type = 'sawtooth';
          const lp = ctx.createBiquadFilter();
          lp.type = 'lowpass';
          const gain = ctx.createGain();
          gain.gain.value = 0;
          const panner = ctx.createStereoPanner();
          osc.connect(lp);
          lp.connect(gain);
          gain.connect(panner);
          panner.connect(this.master!);
          osc.start();
          voice = { osc, gain, pan: panner, lp, kind: siren.kind };
          this.sirens.set(siren.id, voice);
        }
        // each vehicle starts its cycle at its own point, so two cars don't sound as one
        const ph = now + siren.id * 0.37;
        let hz: number;
        if (siren.kind === 4) hz = Math.floor(ph / SIRENS.ambulance.swap) % 2 ? SIRENS.ambulance.high : SIRENS.ambulance.low; // ambulance: hi-lo
        else hz = wail(siren.kind === 3 ? SIRENS.fire : SIRENS.police, ph); // fire engine: slow wail; police: wail
        voice.osc.frequency.setTargetAtTime(hz, now, siren.kind === 4 ? 0.01 : 0.05);
        voice.lp.frequency.setTargetAtTime(siren.muffled ? 600 : 2400, now, 0.1);
        voice.gain.gain.setTargetAtTime(g * (siren.muffled ? 0.06 : 0.1), now, 0.08);
        voice.pan.pan.setTargetAtTime(pan, now, 0.08);
      }
    }
    for (const [id, v] of this.sirens) {
      if (keep.has(id)) continue;
      this.sirens.delete(id);
      const now = this.ctx ? this.ctx.currentTime : 0;
      v.gain.gain.setTargetAtTime(0, now, 0.1);
      v.osc.stop(now + 0.5);
      setTimeout(() => v.pan.disconnect(), 700);
    }
  }
}
