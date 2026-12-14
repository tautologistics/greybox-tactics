// Sound cues, all made on the fly with Web Audio (no sound files): gunshots by
// weapon, explosions, crashes, car alarms, fires catching, sirens on police
// cars, fire engines and ambulances, and two plain cues for the player (a fight
// starting, an agent going down). Louder near the middle of the view and panned
// left or right of it; muffled when it happens somewhere your squad can't see.
// Placeholders: the point is to draw attention, not to sound finished.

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

const SHOTS: Record<string, ShotVoice> = {
  pistol: { filter: 'lowpass', freq: 3200, decay: 0.12, thump: 150, gain: 0.55 },
  smg: { filter: 'bandpass', freq: 2300, decay: 0.06, thump: 190, gain: 0.38 },
  rifle: { filter: 'lowpass', freq: 2000, decay: 0.45, thump: 85, gain: 0.85 },
  shotgun: { filter: 'lowpass', freq: 1400, decay: 0.3, thump: 70, gain: 0.85 },
  mpistol: { filter: 'bandpass', freq: 2900, decay: 0.05, thump: 210, gain: 0.32 },
};

/** How far each kind of sound carries, in metres. */
const REACH = { shot: 70, boom: 130, crash: 45, alarm: 55, fire: 50, siren: 90 };
const MAX_VOICES = 32;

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
      const n = this.ctx.sampleRate;
      this.noise = this.ctx.createBuffer(1, n, n);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    if (!on) this.sirensUpdate([]);
    if (this.master) this.master.gain.value = on ? this.volume : 0;
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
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
    const d = Math.hypot(dx, dz);
    if (d >= reach) return [0, 0];
    const g = (1 - d / reach) ** 2;
    const pan = d < 1 ? 0 : Math.max(-1, Math.min(1, ((dx * this.rx + dz * this.rz) / d) * Math.min(1, d / 15)));
    return [g, pan];
  }

  /** Send a one-off sound out through gain, pan and (if muffled) a low filter. */
  private out(ctx: AudioContext, gain: number, pan: number, muffled: boolean, life: number): AudioNode {
    const g = ctx.createGain();
    g.gain.value = muffled ? gain * 0.6 : gain;
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    g.connect(p);
    let head: AudioNode = g;
    if (muffled) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 650;
      lp.connect(g);
      head = lp;
    }
    p.connect(this.master!);
    this.voices++;
    setTimeout(() => {
      this.voices--;
      p.disconnect();
    }, life * 1000 + 100);
    return head;
  }

  private noiseBurst(ctx: AudioContext, to: AudioNode, t: number, len: number): AudioBufferSourceNode {
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    s.connect(to);
    s.start(t, Math.random() * 0.5, len);
    return s;
  }

  shot(weapon: string, x: number, z: number, muffled: boolean): void {
    const ctx = this.ready();
    if (!ctx || this.voices >= MAX_VOICES) return;
    const [g, pan] = this.place(x, z, REACH.shot);
    if (g < 0.015) return;
    const v = SHOTS[weapon] ?? SHOTS.pistol;
    const t = ctx.currentTime;
    const life = v.decay * 3 + 0.05;
    const bus = this.out(ctx, g * v.gain, pan, muffled, life);
    // the crack: filtered noise, struck hard and dying fast
    const filter = ctx.createBiquadFilter();
    filter.type = v.filter;
    filter.frequency.value = v.freq * (0.9 + Math.random() * 0.2);
    filter.Q.value = v.filter === 'bandpass' ? 0.9 : 0.7;
    const env = ctx.createGain();
    env.gain.setValueAtTime(1, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + v.decay * 3);
    filter.connect(env);
    env.connect(bus);
    this.noiseBurst(ctx, filter, t, life);
    // the thump
    if (v.thump) {
      const oscillator = ctx.createOscillator();
      oscillator.frequency.setValueAtTime(v.thump, t);
      oscillator.frequency.exponentialRampToValueAtTime(v.thump * 0.45, t + 0.09);
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.9, t);
      og.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
      oscillator.connect(og);
      og.connect(bus);
      oscillator.start(t);
      oscillator.stop(t + 0.15);
    }
  }

  boom(x: number, z: number, muffled: boolean): void {
    const ctx = this.ready();
    if (!ctx) return;
    const [g, pan] = this.place(x, z, REACH.boom);
    if (g < 0.01) return;
    const t = ctx.currentTime;
    const bus = this.out(ctx, Math.min(1, g * 1.4), pan, muffled, 2.6);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2400, t);
    filter.frequency.exponentialRampToValueAtTime(120, t + 1.6);
    const env = ctx.createGain();
    env.gain.setValueAtTime(1, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + 2.4);
    filter.connect(env);
    env.connect(bus);
    this.noiseBurst(ctx, filter, t, 2.5);
    const oscillator = ctx.createOscillator();
    oscillator.frequency.setValueAtTime(70, t);
    oscillator.frequency.exponentialRampToValueAtTime(28, t + 0.9);
    const og = ctx.createGain();
    og.gain.setValueAtTime(1, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 1.2);
    oscillator.connect(og);
    og.connect(bus);
    oscillator.start(t);
    oscillator.stop(t + 1.25);
  }

  crash(x: number, z: number, muffled: boolean): void {
    const ctx = this.ready();
    if (!ctx) return;
    const [g, pan] = this.place(x, z, REACH.crash);
    if (g < 0.01) return;
    const t = ctx.currentTime;
    const bus = this.out(ctx, g * 0.8, pan, muffled, 0.8);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 900;
    const env = ctx.createGain();
    env.gain.setValueAtTime(1, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    filter.connect(env);
    env.connect(bus);
    this.noiseBurst(ctx, filter, t, 0.4);
    // a metal clang
    for (const hz of [163, 241, 389]) {
      const oscillator = ctx.createOscillator();
      oscillator.type = 'square';
      oscillator.frequency.value = hz;
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.08, t);
      og.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
      oscillator.connect(og);
      og.connect(bus);
      oscillator.start(t);
      oscillator.stop(t + 0.62);
    }
  }

  /** A car alarm: two notes back and forth for a couple of seconds. */
  alarm(x: number, z: number, muffled: boolean): void {
    const ctx = this.ready();
    if (!ctx) return;
    const [g, pan] = this.place(x, z, REACH.alarm);
    if (g < 0.01) return;
    const t = ctx.currentTime;
    const bus = this.out(ctx, g * 0.22, pan, muffled, 2.6);
    const oscillator = ctx.createOscillator();
    oscillator.type = 'square';
    for (let i = 0; i < 16; i++) oscillator.frequency.setValueAtTime(i % 2 ? 900 : 1300, t + i * 0.15);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2600;
    oscillator.connect(lp);
    lp.connect(bus);
    oscillator.start(t);
    oscillator.stop(t + 2.4);
  }

  /** A car catching fire: a rush of flame. */
  ignite(x: number, z: number, muffled: boolean): void {
    const ctx = this.ready();
    if (!ctx) return;
    const [g, pan] = this.place(x, z, REACH.fire);
    if (g < 0.01) return;
    const t = ctx.currentTime;
    const bus = this.out(ctx, g * 0.7, pan, muffled, 1.8);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 700;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, t);
    env.gain.exponentialRampToValueAtTime(1, t + 0.35);
    env.gain.exponentialRampToValueAtTime(0.001, t + 1.6);
    filter.connect(env);
    env.connect(bus);
    this.noiseBurst(ctx, filter, t, 1.7);
  }

  /** Plain cues for the player, the same wherever the camera is. */
  cue(kind: 'contact' | 'down'): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    const bus = this.out(ctx, 0.25, 0, false, 0.7);
    const notes = kind === 'contact' ? [660, 880] : [440, 330, 220];
    notes.forEach((hz, i) => {
      const oscillator = ctx.createOscillator();
      oscillator.type = kind === 'contact' ? 'square' : 'sine';
      oscillator.frequency.value = hz;
      const og = ctx.createGain();
      const s = t + i * 0.11;
      og.gain.setValueAtTime(0.001, s);
      og.gain.exponentialRampToValueAtTime(kind === 'contact' ? 0.35 : 0.8, s + 0.01);
      og.gain.exponentialRampToValueAtTime(0.001, s + 0.16);
      oscillator.connect(og);
      og.connect(bus);
      oscillator.start(s);
      oscillator.stop(s + 0.17);
    });
  }

  /** Keep a looping siren on each vehicle in the list, and stop the rest. Call every frame. */
  sirensUpdate(list: SirenSrc[]): void {
    const ctx = this.ready();
    const keep = new Set<number>();
    if (ctx) {
      const t = ctx.currentTime;
      for (const s of list) {
        const [g, pan] = this.place(s.x, s.z, REACH.siren);
        if (g < 0.01) continue;
        keep.add(s.id);
        let v = this.sirens.get(s.id);
        if (!v) {
          const osc = ctx.createOscillator();
          osc.type = 'sawtooth';
          const lp = ctx.createBiquadFilter();
          lp.type = 'lowpass';
          const gain = ctx.createGain();
          gain.gain.value = 0;
          const p = ctx.createStereoPanner();
          osc.connect(lp);
          lp.connect(gain);
          gain.connect(p);
          p.connect(this.master!);
          osc.start();
          v = { osc, gain, pan: p, lp, kind: s.kind };
          this.sirens.set(s.id, v);
        }
        // each vehicle starts its cycle at its own point, so two cars don't sound as one
        const ph = t + s.id * 0.37;
        let hz: number;
        if (s.kind === 4) hz = Math.floor(ph / 0.6) % 2 ? 960 : 770; // ambulance: hi-lo
        else if (s.kind === 3) hz = 480 + 560 * (0.5 - 0.5 * Math.cos((2 * Math.PI * ph) / 6)); // fire engine: slow wail
        else hz = 650 + 650 * (0.5 - 0.5 * Math.cos((2 * Math.PI * ph) / 4)); // police: wail
        v.osc.frequency.setTargetAtTime(hz, t, s.kind === 4 ? 0.01 : 0.05);
        v.lp.frequency.setTargetAtTime(s.muffled ? 600 : 2400, t, 0.1);
        v.gain.gain.setTargetAtTime(g * (s.muffled ? 0.06 : 0.1), t, 0.08);
        v.pan.pan.setTargetAtTime(pan, t, 0.08);
      }
    }
    for (const [id, v] of this.sirens) {
      if (keep.has(id)) continue;
      this.sirens.delete(id);
      const t = this.ctx ? this.ctx.currentTime : 0;
      v.gain.gain.setTargetAtTime(0, t, 0.1);
      v.osc.stop(t + 0.5);
      setTimeout(() => v.pan.disconnect(), 700);
    }
  }
}
