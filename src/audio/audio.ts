export interface SoundEvents {
  hosTears: number;
  ladder: number;
  skirtSplits: number;
  snap: number;
  /** 0..1+, how close the stretched fabric is to failing */
  strain: number;
  /** hem speed, m/s */
  skirtSpeed: number;
  /** tights sliding over skin, m/s */
  slide: number;
  /** -1..1 stereo position of the action */
  pan: number;
}

interface Layer {
  filter: BiquadFilterNode;
  gain: GainNode;
  level: number;
}

/** every sound is synthesised from filtered noise; there are no audio files */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private rustle!: Layer;
  private slide!: Layer;
  private creak!: Layer;
  private creakLfo!: OscillatorNode;
  muted = false;
  /** the sound device has been let go because nothing moves (see rest) */
  private resting = false;
  volume = 0.7;
  /** number of grains started, exposed for verification */
  grainCount = 0;

  /** must be called from a user gesture */
  unlock() {
    if (this.ctx) {
      this.resting = false;
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AC: typeof AudioContext = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 6;
    this.master.connect(comp).connect(ctx.destination);

    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    this.rustle = this.layer('bandpass', 1500, 0.5);
    this.slide = this.layer('bandpass', 5200, 0.9);
    this.creak = this.layer('bandpass', 2600, 7);
    // the creak is chopped by a slow saw so it reads as fibres slipping one by one
    const lfo = (this.creakLfo = ctx.createOscillator());
    lfo.type = 'sawtooth';
    lfo.frequency.value = 45;
    const depth = ctx.createGain();
    depth.gain.value = 0;
    lfo.connect(depth).connect(this.creak.gain.gain);
    lfo.start();
    (this.creak as any).depth = depth;
    if (ctx.state === 'suspended') void ctx.resume();
  }

  private layer(type: BiquadFilterType, freq: number, q: number): Layer {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(filter).connect(gain).connect(this.master);
    src.start(0, Math.random());
    return { filter, gain, level: 0 };
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : v, this.ctx.currentTime, 0.03);
  }

  setMuted(m: boolean) {
    this.muted = m;
    this.setVolume(this.volume);
  }

  private grain(freq: number, q: number, dur: number, gain: number, pan: number, delay = 0, type: BiquadFilterType = 'bandpass', sweep = 1) {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(freq, t);
    if (sweep !== 1) f.frequency.exponentialRampToValueAtTime(freq * sweep, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + Math.min(0.004, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    src.connect(f).connect(g).connect(p).connect(this.master);
    src.start(t, Math.random() * 1.8, dur + 0.02);
    this.grainCount++;
  }

  click(high = false) {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(high ? 1250 : 920, t);
    o.frequency.exponentialRampToValueAtTime(high ? 900 : 640, t + 0.05);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.06, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 0.09);
  }

  /** soft chime used when the fabric is mended */
  mend() {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    for (let i = 0; i < 5; i++) this.grain(2400 + i * 900, 6, 0.22, 0.05, (i - 2) * 0.2, i * 0.07);
  }

  /** one of the running sounds (rustle, slide, creak) can still be heard */
  get sounding() {
    return this.ctx !== null && (this.rustle.level > 2e-4 || this.slide.level > 2e-4 || this.creak.level > 2e-4);
  }

  /**
   * Nothing moves any more and nothing will be heard until something does: the running sounds
   * are shut, and the sound device let go (`on`), or taken up again.
   */
  rest(on: boolean) {
    const ctx = this.ctx;
    if (!ctx || on === this.resting) return;
    if (!on) {
      this.resting = false;
      if (ctx.state === 'suspended') void ctx.resume();
      return;
    }
    const now = ctx.currentTime;
    for (const l of [this.rustle, this.slide, this.creak]) { l.level = 0; l.gain.gain.setTargetAtTime(0, now, 0.02); }
    ((this.creak as any).depth as GainNode).gain.setTargetAtTime(0, now, 0.02);
    this.resting = true;
    // (once what was sounding has died away: a click or a rip takes a quarter of a second)
    window.setTimeout(() => { if (this.resting && ctx.state === 'running') void ctx.suspend(); }, 600);
  }

  update(dt: number, ev: SoundEvents) {
    const ctx = this.ctx;
    if (!ctx) return;
    const pan = ev.pan;
    const rnd = Math.random;
    // nylon: bright, dry crackle
    const nTear = Math.min(6, ev.hosTears);
    for (let i = 0; i < nTear; i++) {
      const d = rnd() * dt;
      this.grain(3600 + rnd() * 3800, 1.1, 0.03 + rnd() * 0.045, 0.3, pan, d);
      this.grain(900 + rnd() * 700, 0.8, 0.05, 0.12, pan, d);
    }
    // ladder: a thin fast zip
    const nLad = Math.min(5, ev.ladder);
    for (let i = 0; i < nLad; i++) this.grain(6200 + rnd() * 3200, 3.2, 0.012 + rnd() * 0.012, 0.075, pan, rnd() * dt);
    // woven cloth: lower and coarser
    const nSplit = Math.min(5, ev.skirtSplits);
    for (let i = 0; i < nSplit; i++) {
      const d = rnd() * dt;
      this.grain(700 + rnd() * 1300, 0.7, 0.06 + rnd() * 0.06, 0.5, pan, d);
      this.grain(3800 + rnd() * 2500, 1.4, 0.03, 0.2, pan, d + 0.004);
      this.grain(180 + rnd() * 120, 0.9, 0.09, 0.22, pan, d, 'lowpass');
    }
    if (ev.snap > 0) this.grain(2200, 2.5, 0.07, 0.12, pan, 0, 'bandpass', 0.3);

    const now = ctx.currentTime;
    const follow = (l: Layer, target: number, rate: number) => {
      l.level += (target - l.level) * Math.min(1, dt * rate);
      l.gain.gain.setTargetAtTime(l.level, now, 0.02);
    };
    follow(this.rustle, Math.min(0.11, Math.max(0, ev.skirtSpeed - 0.03) * 0.11), ev.skirtSpeed > 0.2 ? 14 : 6);
    this.rustle.filter.frequency.setTargetAtTime(1100 + Math.min(2500, ev.skirtSpeed * 1500), now, 0.05);
    follow(this.slide, Math.min(0.05, ev.slide * 0.06), 18);
    const st = Math.max(0, Math.min(1.2, ev.strain) - 0.62) / 0.38;
    const depth = (this.creak as any).depth as GainNode;
    this.creak.level += (st * st * 0.07 - this.creak.level) * Math.min(1, dt * 16);
    depth.gain.setTargetAtTime(this.creak.level, now, 0.02);
    this.creak.gain.gain.setTargetAtTime(this.creak.level * 0.5, now, 0.02);
    this.creak.filter.frequency.setTargetAtTime(2100 + st * 1800, now, 0.04);
    this.creakLfo.frequency.setTargetAtTime(32 + st * 70, now, 0.04);
  }
}
