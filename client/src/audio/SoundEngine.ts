/**
 * Procedural Web Audio API sound & ambience engine for "Overtime Liars / 凌晨甩锅局".
 * Zero external dependencies and zero external audio asset files.
 * Safe across desktop & mobile (iOS Safari, Android Chrome) with lazy AudioContext
 * initialization and gesture-driven unlock/resume.
 */

interface WindowWithWebkitAudio extends Window {
  webkitAudioContext?: typeof AudioContext;
}

interface AmbientNodes {
  humOsc60: OscillatorNode;
  humOsc120: OscillatorNode;
  humLfo: OscillatorNode;
  humLfoGain: GainNode;
  humFilter: BiquadFilterNode;
  humGain: GainNode;
  roomSource: AudioBufferSourceNode;
  roomLowpass: BiquadFilterNode;
  roomBandpass: BiquadFilterNode;
  roomGain: GainNode;
  busGain: GainNode;
}

const MIN_EXP_GAIN = 0.0001;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function jitter(base: number, ratio = 0.04): number {
  return base * (1 + (Math.random() * 2 - 1) * ratio);
}

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;

  private whiteNoiseBuffer: AudioBuffer | null = null;
  private roomToneBuffer: AudioBuffer | null = null;

  private ambientNodes: AmbientNodes | null = null;
  private heartbeatTimerId: number | null = null;
  private heartbeatBpm = 0;

  private muted = false;
  private masterVolume = 0.8;
  private ambientEnabled = true;
  private ambientActive = false;
  private unlocked = false;

  /**
   * Lazily creates and resumes the AudioContext.
   * Call synchronously inside the first pointerdown / touchstart / click / keydown handler
   * to unlock audio on iOS Safari and mobile Chrome.
   */
  public unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      void ctx
        .resume()
        .then(() => {
          this.onUnlocked(ctx);
        })
        .catch(() => {
          // Ignore autoplay rejection; next user gesture will retry.
        });
    } else if (ctx.state === 'running') {
      this.onUnlocked(ctx);
    }

    // Play a 1-sample silent buffer synchronously to reliably unlock iOS Safari.
    if (!this.unlocked) {
      try {
        const silentBuffer = ctx.createBuffer(1, 1, 22050);
        const source = ctx.createBufferSource();
        source.buffer = silentBuffer;
        source.connect(ctx.destination);
        source.start(0);
      } catch {
        // Non-fatal on browsers that restrict pre-resume playback.
      }
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = Boolean(muted);
    this.applyMasterGain(0.03);

    if (this.muted) {
      this.stopAmbienceNodes(0.15);
    } else if (this.ambientActive && this.ambientEnabled) {
      this.tryStartAmbienceNow();
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public setMasterVolume(volume: number): void {
    this.masterVolume = clamp(volume, 0, 1);
    this.applyMasterGain(0.03);
  }

  public getMasterVolume(): number {
    return this.masterVolume;
  }

  public setAmbientEnabled(enabled: boolean): void {
    this.ambientEnabled = Boolean(enabled);
    if (!this.ambientEnabled) {
      this.stopAmbienceNodes(0.4);
    } else if (this.ambientActive && !this.muted) {
      this.tryStartAmbienceNow();
    }
  }

  public isAmbientEnabled(): boolean {
    return this.ambientEnabled;
  }

  /**
   * Starts the subtle late-night office ambience (soft fluorescent ballast hum + warm HVAC room tone).
   * Safe to call before unlock(); it will begin automatically once the AudioContext unlocks.
   */
  public startAmbience(): void {
    this.ambientActive = true;
    if (!this.ambientEnabled || this.muted) return;
    this.tryStartAmbienceNow();
  }

  /**
   * Smoothly fades out and stops the dark-office ambience loop.
   */
  public stopAmbience(): void {
    this.ambientActive = false;
    this.stopAmbienceNodes(0.5);
  }

  /**
   * For what the new look plays itself (`foley.ts`, `voices.ts`): the running context and the two ways out of it, behind the
   * same switch and volume. Null until the browser lets sound through.
   */
  public port(): { ctx: AudioContext; effects: AudioNode; master: AudioNode } | null {
    const { ctx, sfxGain, masterGain } = this;
    return ctx && ctx.state === 'running' && sfxGain && masterGain ? { ctx, effects: sfxGain, master: masterGain } : null;
  }

  /** Told every time sound comes through again (the first touch or key, and after a break). */
  public whenRunning(run: () => void): void {
    this.running.push(run);
  }
  private readonly running: (() => void)[] = [];

  /**
   * Releases all audio resources cleanly.
   */
  public dispose(): void {
    this.ambientActive = false;
    this.stopAmbienceNodes(0.05);
    if (this.ctx) {
      const closing = this.ctx;
      this.ctx = null;
      this.masterGain = null;
      this.sfxGain = null;
      this.whiteNoiseBuffer = null;
      this.roomToneBuffer = null;
      this.unlocked = false;
      void closing.close().catch(() => {});
    }
  }

  // =========================================================================
  // Procedural Sound Effects
  // =========================================================================

  /** Crisp mechanical keyboard keycap click for UI buttons. */
  public playClick(): void {
    const out = this.prepareSfx();
    if (!out) return;
    const { ctx, dest, now } = out;

    // 1. Tactile switch snap (short bandpass noise)
    const snap = this.createNoiseSource(ctx, this.getWhiteNoiseBuffer(ctx));
    const snapFilter = ctx.createBiquadFilter();
    snapFilter.type = 'bandpass';
    snapFilter.frequency.setValueAtTime(jitter(3300, 0.06), now);
    snapFilter.Q.setValueAtTime(2.6, now);

    const snapGain = ctx.createGain();
    snapGain.gain.setValueAtTime(MIN_EXP_GAIN, now);
    snapGain.gain.linearRampToValueAtTime(0.28, now + 0.002);
    snapGain.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, now + 0.016);

    snap.connect(snapFilter);
    snapFilter.connect(snapGain);
    snapGain.connect(dest);
    snap.start(now, Math.random() * 0.5, 0.025);

    // 2. Keycap PBT housing "thock"
    const thock = ctx.createOscillator();
    thock.type = 'triangle';
    thock.frequency.setValueAtTime(jitter(310, 0.05), now);
    thock.frequency.exponentialRampToValueAtTime(105, now + 0.024);

    const thockGain = ctx.createGain();
    thockGain.gain.setValueAtTime(MIN_EXP_GAIN, now);
    thockGain.gain.linearRampToValueAtTime(0.22, now + 0.002);
    thockGain.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, now + 0.028);

    thock.connect(thockGain);
    thockGain.connect(dest);
    thock.start(now);
    thock.stop(now + 0.032);
  }

  /** Soft cardstock paper tick when selecting/hovering a card. */
  public playCardSelect(): void {
    const out = this.prepareSfx();
    if (!out) return;
    const { ctx, dest, now } = out;

    // Airy paper edge flick
    const noise = this.createNoiseSource(ctx, this.getWhiteNoiseBuffer(ctx));
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(jitter(2800, 0.08), now);
    bp.frequency.exponentialRampToValueAtTime(1500, now + 0.035);
    bp.Q.setValueAtTime(1.8, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(MIN_EXP_GAIN, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.003);
    gain.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, now + 0.038);

    noise.connect(bp);
    bp.connect(gain);
    gain.connect(dest);
    noise.start(now, Math.random() * 0.5, 0.045);

    // Subtle paper body tap
    const tap = ctx.createOscillator();
    tap.type = 'sine';
    tap.frequency.setValueAtTime(jitter(720, 0.06), now);
    tap.frequency.exponentialRampToValueAtTime(340, now + 0.02);

    const tapGain = ctx.createGain();
    tapGain.gain.setValueAtTime(MIN_EXP_GAIN, now);
    tapGain.gain.linearRampToValueAtTime(0.08, now + 0.002);
    tapGain.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, now + 0.024);

    tap.connect(tapGain);
    tapGain.connect(dest);
    tap.start(now);
    tap.stop(now + 0.028);
  }

  /** Layered crisp card slap & air whoosh onto the conference table. */
  public playCardThrow(count = 1): void {
    const out = this.prepareSfx();
    if (!out) return;
    const { ctx, dest, now } = out;

    const cards = Math.round(clamp(count, 1, 5));
    const noiseBuf = this.getWhiteNoiseBuffer(ctx);

    for (let i = 0; i < cards; i++) {
      const t = now + i * 0.062 + (i > 0 ? Math.random() * 0.012 : 0);

      // 1. Air whoosh as card slides
      const whoosh = this.createNoiseSource(ctx, noiseBuf);
      const whooshFilter = ctx.createBiquadFilter();
      whooshFilter.type = 'bandpass';
      whooshFilter.frequency.setValueAtTime(jitter(1600, 0.08), t);
      whooshFilter.frequency.exponentialRampToValueAtTime(480, t + 0.075);
      whooshFilter.Q.setValueAtTime(1.4, t);

      const whooshGain = ctx.createGain();
      whooshGain.gain.setValueAtTime(MIN_EXP_GAIN, t);
      whooshGain.gain.linearRampToValueAtTime(0.18, t + 0.018);
      whooshGain.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, t + 0.08);

      whoosh.connect(whooshFilter);
      whooshFilter.connect(whooshGain);
      whooshGain.connect(dest);
      whoosh.start(t, Math.random() * 0.6, 0.09);

      // 2. Crisp slap transient on table
      const slapTime = t + 0.042;
      const slapNoise = this.createNoiseSource(ctx, noiseBuf);
      const slapFilter = ctx.createBiquadFilter();
      slapFilter.type = 'highpass';
      slapFilter.frequency.setValueAtTime(jitter(1200, 0.1), slapTime);

      const slapGain = ctx.createGain();
      slapGain.gain.setValueAtTime(MIN_EXP_GAIN, slapTime);
      slapGain.gain.linearRampToValueAtTime(0.24, slapTime + 0.003);
      slapGain.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, slapTime + 0.032);

      slapNoise.connect(slapFilter);
      slapFilter.connect(slapGain);
      slapGain.connect(dest);
      slapNoise.start(slapTime, Math.random() * 0.6, 0.04);

      // 3. Conference table wood thud
      const thud = ctx.createOscillator();
      thud.type = 'sine';
      thud.frequency.setValueAtTime(jitter(170, 0.06), slapTime);
      thud.frequency.exponentialRampToValueAtTime(62, slapTime + 0.065);

      const thudGain = ctx.createGain();
      thudGain.gain.setValueAtTime(MIN_EXP_GAIN, slapTime);
      thudGain.gain.linearRampToValueAtTime(0.24, slapTime + 0.004);
      thudGain.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, slapTime + 0.072);

      thud.connect(thudGain);
      thudGain.connect(dest);
      thud.start(slapTime);
      thud.stop(slapTime + 0.08);
    }
  }

  // ---- the things of the item mode on the glass (dry: no tail, no tune)

  /** A band of noise that swells and dies away. */
  private rasp(at: number, from: number, to: number, q: number, gain: number, swell: number, seconds: number): void {
    const out = this.prepareSfx();
    if (!out) return;
    const { ctx, dest } = out;
    const noise = this.createNoiseSource(ctx, this.getWhiteNoiseBuffer(ctx));
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.setValueAtTime(jitter(from, 0.06), at);
    band.frequency.exponentialRampToValueAtTime(to, at + seconds);
    band.Q.setValueAtTime(q, at);
    const level = ctx.createGain();
    level.gain.setValueAtTime(MIN_EXP_GAIN, at);
    level.gain.linearRampToValueAtTime(gain, at + swell);
    level.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, at + seconds);
    noise.connect(band);
    band.connect(level);
    level.connect(dest);
    noise.loop = true;
    noise.start(at, Math.random() * 0.5);
    noise.stop(at + seconds + 0.02);
  }

  /** A struck body: one falling tone. */
  private knock(at: number, from: number, to: number, gain: number, seconds: number, type: OscillatorType = 'sine'): void {
    const out = this.prepareSfx();
    if (!out) return;
    const { ctx, dest } = out;
    const tone = ctx.createOscillator();
    tone.type = type;
    tone.frequency.setValueAtTime(jitter(from, 0.05), at);
    tone.frequency.exponentialRampToValueAtTime(to, at + seconds);
    const level = ctx.createGain();
    level.gain.setValueAtTime(MIN_EXP_GAIN, at);
    level.gain.linearRampToValueAtTime(gain, at + 0.002);
    level.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, at + seconds);
    tone.connect(level);
    level.connect(dest);
    tone.start(at);
    tone.stop(at + seconds + 0.01);
  }

  /** Iron on glass: a few tones that do not fit each other, the high ones gone first. */
  private iron(at: number, gain: number, ring: number): void {
    for (const [tone, share, last] of [[287, 1, 1], [761, 0.62, 0.62], [1423, 0.4, 0.4], [2290, 0.26, 0.24], [3370, 0.16, 0.14]]) {
      this.knock(at, tone, tone * 0.994, gain * share, ring * last, 'sine');
    }
    this.rasp(at, 4200, 2600, 0.9, gain * 0.9, 0.001, 0.018);
  }

  /** What is heard of a thing that is used at the table (`near`: in the player's own hands). */
  public playTableItem(what: 'fetch' | 'bite' | 'crack' | 'snap' | 'put' | 'clank' | 'slide' | 'rock' | 'stamp', near: boolean): void {
    const out = this.prepareSfx();
    if (!out) return;
    const { now } = out;
    // (set by measure against the cards on the table: the bite and the joints as loud as those, the seal and the iron louder)
    const k = { fetch: 2.4, bite: 4.2, crack: 3.1, snap: 1.2, put: 2.6, clank: 1.8, slide: 2.4, rock: 1.5, stamp: 2.1 }[what] * (near ? 1 : 0.72);
    switch (what) {
      case 'fetch':
        this.rasp(now, 620, 380, 0.7, 0.07 * k, 0.05, 0.17);
        break;
      case 'bite':
        // the skin gives, then the flesh, in a few small breaks
        this.knock(now, 210, 88, 0.2 * k, 0.05, 'triangle');
        [0, 0.022, 0.041, 0.069, 0.088].forEach((at, i) => this.rasp(now + at, jitter(2300 - i * 260, 0.12), 900, 1.6, (0.3 - i * 0.035) * k, 0.001, 0.022));
        this.rasp(now + 0.1, 760, 420, 1.1, 0.07 * k, 0.03, 0.14);
        break;
      case 'crack':
        // joints, one after the other
        [0, 0.017 + Math.random() * 0.01, 0.046 + Math.random() * 0.014].forEach((at, i) => {
          this.rasp(now + at, 1500 - i * 220, 880, 5, (0.42 - i * 0.07) * k, 0.0008, 0.013);
          this.knock(now + at, 460 - i * 60, 170, 0.15 * k, 0.018, 'triangle');
        });
        this.rasp(now + 0.02, 240, 330, 7, 0.08 * k, 0.05, 0.13);
        break;
      case 'snap':
        this.rasp(now, 1100, 260, 1, 0.12 * k, 0.03, 0.1);
        this.rasp(now + 0.085, 1250, 700, 4, 0.36 * k, 0.0008, 0.016);
        this.knock(now + 0.085, 150, 62, 0.24 * k, 0.08);
        break;
      case 'put':
        this.knock(now, 240, 120, 0.13 * k, 0.045);
        this.rasp(now, 1500, 900, 1.2, 0.07 * k, 0.001, 0.02);
        break;
      case 'clank':
        this.knock(now, 104, 44, 0.36 * k, 0.16);
        this.iron(now, 0.15 * k, 0.42);
        this.iron(now + 0.052, 0.06 * k, 0.2);
        break;
      case 'slide':
        this.rasp(now, 880, 340, 0.8, 0.15 * k, 0.06, 0.95);
        this.rasp(now, 190, 92, 1.2, 0.3 * k, 0.05, 1.05);
        break;
      case 'rock': {
        // round its bottom, lower and faster until it lies
        let at = now;
        for (let i = 0; i < 8; i += 1) {
          this.iron(at, (0.05 * k) / (1 + i * 0.35), 0.09);
          this.knock(at, 96, 70, (0.1 * k) / (1 + i * 0.4), 0.05);
          at += 0.17 * 0.84 ** i;
        }
        break;
      }
      case 'stamp':
        this.knock(now, 128, 40, 0.5 * k, 0.19);
        this.knock(now, 520, 210, 0.16 * k, 0.035, 'triangle');
        this.rasp(now, 1700, 800, 0.8, 0.24 * k, 0.001, 0.035);
        // (the ink lets go of the paper)
        this.rasp(now + 0.27, 2900, 3600, 2.4, 0.045 * k, 0.02, 0.05);
        break;
    }
  }

  /** Dramatic low brass & desk-slam tension sting when calling LIAR / 甩锅质疑. */
  public playLiarCall(): void {
    const out = this.prepareSfx();
    if (!out) return;
    const { ctx, dest, now } = out;

    // 1. Heavy palm desk slam (sub impact + woody crack)
    const slamOsc = ctx.createOscillator();
    slamOsc.type = 'sine';
    slamOsc.frequency.setValueAtTime(140, now);
    slamOsc.frequency.exponentialRampToValueAtTime(34, now + 0.22);

    const slamGain = ctx.createGain();
    slamGain.gain.setValueAtTime(MIN_EXP_GAIN, now);
    slamGain.gain.linearRampToValueAtTime(0.55, now + 0.005);
    slamGain.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, now + 0.28);

    slamOsc.connect(slamGain);
    slamGain.connect(dest);
    slamOsc.start(now);
    slamOsc.stop(now + 0.3);

    const slamNoise = this.createNoiseSource(ctx, this.getWhiteNoiseBuffer(ctx));
    const slamLP = ctx.createBiquadFilter();
    slamLP.type = 'lowpass';
    slamLP.frequency.setValueAtTime(950, now);
    slamLP.frequency.exponentialRampToValueAtTime(180, now + 0.14);

    const slamNoiseGain = ctx.createGain();
    slamNoiseGain.gain.setValueAtTime(MIN_EXP_GAIN, now);
    slamNoiseGain.gain.linearRampToValueAtTime(0.4, now + 0.004);
    slamNoiseGain.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, now + 0.16);

    slamNoise.connect(slamLP);
    slamLP.connect(slamNoiseGain);
    slamNoiseGain.connect(dest);
    slamNoise.start(now, 0, 0.18);

    // 2. Dramatic low brass tension chord (D2 + A2 + Eb3 + D3 dark sting)
    const brassFreqs = [73.42, 110.0, 155.56, 146.83];
    const brassFilter = ctx.createBiquadFilter();
    brassFilter.type = 'lowpass';
    brassFilter.Q.setValueAtTime(2.2, now);
    brassFilter.frequency.setValueAtTime(160, now + 0.015);
    brassFilter.frequency.exponentialRampToValueAtTime(1450, now + 0.09);
    brassFilter.frequency.exponentialRampToValueAtTime(320, now + 0.78);

    const brassBus = ctx.createGain();
    brassBus.gain.setValueAtTime(MIN_EXP_GAIN, now + 0.01);
    brassBus.gain.linearRampToValueAtTime(0.28, now + 0.055);
    brassBus.gain.setValueAtTime(0.24, now + 0.32);
    brassBus.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, now + 0.85);

    brassFilter.connect(brassBus);
    brassBus.connect(dest);

    for (let i = 0; i < brassFreqs.length; i++) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(brassFreqs[i], now + 0.01);
      osc.detune.setValueAtTime((i % 2 === 0 ? -7 : 7) + i * 2, now + 0.01);
      osc.connect(brassFilter);
      osc.start(now + 0.01);
      osc.stop(now + 0.88);
    }
  }

  /** Realistic multi-tap wooden/plastic dice cup rattle. */
  public playDiceRoll(): void {
    const out = this.prepareSfx();
    if (!out) return;
    const { ctx, dest, now } = out;

    const noiseBuf = this.getWhiteNoiseBuffer(ctx);
    const offsets = [0, 0.036, 0.072, 0.115, 0.155, 0.205, 0.26, 0.325, 0.4, 0.49];

    for (let i = 0; i < offsets.length; i++) {
      const t = now + offsets[i] + Math.random() * 0.008;
      const intensity = i < 6 ? 0.85 + Math.random() * 0.2 : 0.75 - (i - 5) * 0.12;

      // Hard plastic/resin click
      const click = this.createNoiseSource(ctx, noiseBuf);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2200 + Math.random() * 1900, t);
      bp.Q.setValueAtTime(4.5, t);

      const clickGain = ctx.createGain();
      clickGain.gain.setValueAtTime(MIN_EXP_GAIN, t);
      clickGain.gain.linearRampToValueAtTime(0.24 * intensity, t + 0.002);
      clickGain.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, t + 0.02);

      click.connect(bp);
      bp.connect(clickGain);
      clickGain.connect(dest);
      click.start(t, Math.random() * 0.8, 0.025);

      // Resonant woody/acrylic knock overtone
      const knock = ctx.createOscillator();
      knock.type = 'triangle';
      const basePitch = 950 + Math.random() * 900;
      knock.frequency.setValueAtTime(basePitch, t);
      knock.frequency.exponentialRampToValueAtTime(basePitch * 0.62, t + 0.018);

      const knockGain = ctx.createGain();
      knockGain.gain.setValueAtTime(MIN_EXP_GAIN, t);
      knockGain.gain.linearRampToValueAtTime(0.11 * intensity, t + 0.0015);
      knockGain.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, t + 0.022);

      knock.connect(knockGain);
      knockGain.connect(dest);
      knock.start(t);
      knock.stop(t + 0.026);
    }
  }

  /** Clean upward marimba/glass chime when raising a dice bid. */
  public playDiceBid(): void {
    const out = this.prepareSfx();
    if (!out) return;
    const { ctx, dest, now } = out;

    const notes = [523.25, 783.99]; // C5 -> G5
    notes.forEach((freq, idx) => {
      const t = now + idx * 0.075;

      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);

      const overtone = ctx.createOscillator();
      overtone.type = 'sine';
      overtone.frequency.setValueAtTime(freq * 3.98, t);

      const fundGain = ctx.createGain();
      fundGain.gain.setValueAtTime(MIN_EXP_GAIN, t);
      fundGain.gain.linearRampToValueAtTime(0.22, t + 0.004);
      fundGain.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, t + 0.28);

      const overGain = ctx.createGain();
      overGain.gain.setValueAtTime(MIN_EXP_GAIN, t);
      overGain.gain.linearRampToValueAtTime(0.06, t + 0.002);
      overGain.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, t + 0.08);

      osc.connect(fundGain);
      overtone.connect(overGain);
      fundGain.connect(dest);
      overGain.connect(dest);

      osc.start(t);
      overtone.start(t);
      osc.stop(t + 0.3);
      overtone.stop(t + 0.1);
    });
  }

  /** Corporate Slack/Teams/WeChat-style urgent notification tri-tone. */
  public playPhoneRing(): void {
    const out = this.prepareSfx();
    if (!out) return;
    const { ctx, dest, now } = out;

    // Bright corporate tri-tone: F5 -> A5 -> C6
    const notes = [698.46, 880.0, 1046.5];
    notes.forEach((freq, idx) => {
      const t = now + idx * 0.085;
      const dur = idx === notes.length - 1 ? 0.32 : 0.15;

      const body = ctx.createOscillator();
      body.type = 'triangle';
      body.frequency.setValueAtTime(freq, t);

      const chime = ctx.createOscillator();
      chime.type = 'sine';
      chime.frequency.setValueAtTime(freq * 2, t);

      const bodyGain = ctx.createGain();
      bodyGain.gain.setValueAtTime(MIN_EXP_GAIN, t);
      bodyGain.gain.linearRampToValueAtTime(0.2, t + 0.006);
      bodyGain.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, t + dur);

      const chimeGain = ctx.createGain();
      chimeGain.gain.setValueAtTime(MIN_EXP_GAIN, t);
      chimeGain.gain.linearRampToValueAtTime(0.075, t + 0.004);
      chimeGain.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, t + dur * 0.65);

      body.connect(bodyGain);
      chime.connect(chimeGain);
      bodyGain.connect(dest);
      chimeGain.connect(dest);

      body.start(t);
      chime.start(t);
      body.stop(t + dur + 0.02);
      chime.stop(t + dur + 0.02);
    });

    // Subtle phone-on-desk vibration buzz underneath
    const buzz = ctx.createOscillator();
    buzz.type = 'sawtooth';
    buzz.frequency.setValueAtTime(145, now);

    const buzzFilter = ctx.createBiquadFilter();
    buzzFilter.type = 'lowpass';
    buzzFilter.frequency.setValueAtTime(320, now);

    const buzzGain = ctx.createGain();
    buzzGain.gain.setValueAtTime(MIN_EXP_GAIN, now);
    buzzGain.gain.linearRampToValueAtTime(0.055, now + 0.02);
    buzzGain.gain.setValueAtTime(0.055, now + 0.18);
    buzzGain.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, now + 0.25);

    buzz.connect(buzzFilter);
    buzzFilter.connect(buzzGain);
    buzzGain.connect(dest);
    buzz.start(now);
    buzz.stop(now + 0.27);
  }

  /** Crisp centerpiece card flip + warm brass resonance on round target reveal. */
  public playTargetReveal(): void {
    const out = this.prepareSfx();
    if (!out) return;
    const { ctx, dest, now } = out;

    // Crisp cardstock flip snap
    const noise = this.createNoiseSource(ctx, this.getWhiteNoiseBuffer(ctx), false);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1650, now);
    bp.Q.setValueAtTime(1.8, now);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(MIN_EXP_GAIN, now);
    ng.gain.linearRampToValueAtTime(0.28, now + 0.01);
    ng.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, now + 0.11);
    noise.connect(bp);
    bp.connect(ng);
    ng.connect(dest);
    noise.start(now);
    noise.stop(now + 0.13);

    // Moody noir low brass/chime chord
    [196.0, 293.66, 440.0].forEach((freq, i) => {
      const t = now + 0.03 + i * 0.035;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1350, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(MIN_EXP_GAIN, t);
      g.gain.linearRampToValueAtTime(0.11 - i * 0.02, t + 0.025);
      g.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, t + 0.62);
      osc.connect(lp);
      lp.connect(g);
      g.connect(dest);
      osc.start(t);
      osc.stop(t + 0.65);
    });
  }

  /** Rapid tactile card-dealing flick as cards fly from the deck to all 4 seats. */
  public playCardDealTick(index = 0): void {
    const out = this.prepareSfx();
    if (!out) return;
    const { ctx, dest, now } = out;

    const noise = this.createNoiseSource(ctx, this.getWhiteNoiseBuffer(ctx), false);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(jitter(1800 + (index % 5) * 140, 0.03), now);
    bp.Q.setValueAtTime(2.4, now);
    const g = ctx.createGain();
    g.gain.setValueAtTime(MIN_EXP_GAIN, now);
    g.gain.linearRampToValueAtTime(0.18, now + 0.006);
    g.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, now + 0.068);
    noise.connect(bp);
    bp.connect(g);
    g.connect(dest);
    noise.start(now);
    noise.stop(now + 0.08);
  }

  /** Breath-holding 1.1s haptic phone vibration + sub-bass riser right before revealing the message! */
  public playPhoneSuspenseBuzz(): void {
    this.stopHeartbeatLoop();
    const out = this.prepareSfx();
    if (!out) return;
    const { ctx, dest, now } = out;

    // Two realistic smartphone linear-actuator buzz pulses ("bzzzt... bzzzt...")
    for (const startOff of [0.02, 0.44]) {
      const t = now + startOff;
      const dur = 0.28;
      const o1 = ctx.createOscillator();
      const o2 = ctx.createOscillator();
      o1.type = 'sawtooth';
      o2.type = 'sine';
      o1.frequency.setValueAtTime(148, t);
      o2.frequency.setValueAtTime(155, t);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(340, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(MIN_EXP_GAIN, t);
      g.gain.linearRampToValueAtTime(0.22, t + 0.02);
      g.gain.setValueAtTime(0.20, t + dur - 0.04);
      g.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, t + dur);
      o1.connect(lp);
      o2.connect(lp);
      lp.connect(g);
      g.connect(dest);
      o1.start(t);
      o2.start(t);
      o1.stop(t + dur + 0.02);
      o2.stop(t + dur + 0.02);
    }

    // Sub-bass dread riser + faint high tinnitus wire
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(42, now);
    sub.frequency.exponentialRampToValueAtTime(98, now + 1.05);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(MIN_EXP_GAIN, now);
    sg.gain.linearRampToValueAtTime(0.34, now + 0.88);
    sg.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, now + 1.12);
    sub.connect(sg);
    sg.connect(dest);
    sub.start(now);
    sub.stop(now + 1.15);
  }

  public startHeartbeatLoop(bpm: number): void {
    const clampedBpm = clamp(bpm, 72, 188);
    if (this.heartbeatTimerId !== null && Math.abs(this.heartbeatBpm - clampedBpm) < 5) {
      return;
    }
    this.stopHeartbeatLoop();
    this.heartbeatBpm = clampedBpm;
    const intervalMs = Math.round(60_000 / clampedBpm);
    const intensity = clamp((clampedBpm - 75) / 85, 0, 1);
    this.playHeartbeat(intensity);
    this.heartbeatTimerId = window.setInterval(() => {
      if (this.muted) return;
      this.playHeartbeat(intensity);
    }, intervalMs);
  }

  public stopHeartbeatLoop(): void {
    if (this.heartbeatTimerId !== null) {
      window.clearInterval(this.heartbeatTimerId);
      this.heartbeatTimerId = null;
    }
    this.heartbeatBpm = 0;
  }

  /** Suspenseful low double-thump heartbeat during the 1/7 phone check. */
  public playHeartbeat(intensity = 0.35): void {
    const out = this.prepareSfx();
    if (!out) return;
    const { ctx, dest, now } = out;

    const beats = [
      { offset: 0, startFreq: 76 + intensity * 12, endFreq: 34, peak: 0.44 + intensity * 0.28, dur: 0.15 },
      { offset: 0.18 - intensity * 0.03, startFreq: 88 + intensity * 14, endFreq: 39, peak: 0.34 + intensity * 0.22, dur: 0.13 },
    ];

    for (const beat of beats) {
      const t = now + beat.offset;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(beat.startFreq, t);
      osc.frequency.exponentialRampToValueAtTime(beat.endFreq, t + beat.dur);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(140, t);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(MIN_EXP_GAIN, t);
      gain.gain.linearRampToValueAtTime(beat.peak, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, t + beat.dur + 0.03);

      osc.connect(lp);
      lp.connect(gain);
      gain.connect(dest);
      osc.start(t);
      osc.stop(t + beat.dur + 0.05);
    }
  }

  /** Warm relief chime when the checked phone app has no P0 incident. */
  public playPhoneSafe(): void {
    const out = this.prepareSfx();
    if (!out) return;
    const { ctx, dest, now } = out;

    // Gentle ascending Cmaj9 relief bloom
    const notes = [523.25, 659.25, 783.99, 1174.66]; // C5, E5, G5, D6
    notes.forEach((freq, idx) => {
      const t = now + idx * 0.055;
      const dur = 0.45 + idx * 0.06;

      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);

      const warm = ctx.createOscillator();
      warm.type = 'triangle';
      warm.frequency.setValueAtTime(freq, t);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(2200, t);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(MIN_EXP_GAIN, t);
      gain.gain.linearRampToValueAtTime(0.11, t + 0.018);
      gain.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, t + dur);

      osc.connect(lp);
      warm.connect(lp);
      lp.connect(gain);
      gain.connect(dest);

      osc.start(t);
      warm.start(t);
      osc.stop(t + dur + 0.02);
      warm.stop(t + dur + 0.02);
    });
  }

  /** Jarring P0 pager alarm + heavy metallic laptop slam when eliminated! */
  public playPhoneP0Hit(): void {
    const out = this.prepareSfx();
    if (!out) return;
    const { ctx, dest, now } = out;

    // 1. Urgent P0 pager klaxon (3 harsh alternating pulses)
    const pulses = [
      { t: 0, freq: 980 },
      { t: 0.11, freq: 740 },
      { t: 0.22, freq: 980 },
    ];
    for (const p of pulses) {
      const t = now + p.t;
      const osc = ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.setValueAtTime(p.freq, t);

      const osc2 = ctx.createOscillator();
      osc2.type = 'sawtooth';
      osc2.frequency.setValueAtTime(p.freq * 1.015, t);

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1250, t);
      bp.Q.setValueAtTime(1.6, t);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(MIN_EXP_GAIN, t);
      gain.gain.linearRampToValueAtTime(0.24, t + 0.006);
      gain.gain.setValueAtTime(0.22, t + 0.075);
      gain.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, t + 0.098);

      osc.connect(bp);
      osc2.connect(bp);
      bp.connect(gain);
      gain.connect(dest);

      osc.start(t);
      osc2.start(t);
      osc.stop(t + 0.105);
      osc2.stop(t + 0.105);
    }

    // 2. Heavy metallic laptop lid slam / crash at 0.33s
    const slamTime = now + 0.33;

    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(125, slamTime);
    sub.frequency.exponentialRampToValueAtTime(28, slamTime + 0.34);

    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(MIN_EXP_GAIN, slamTime);
    subGain.gain.linearRampToValueAtTime(0.6, slamTime + 0.005);
    subGain.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, slamTime + 0.42);

    sub.connect(subGain);
    subGain.connect(dest);
    sub.start(slamTime);
    sub.stop(slamTime + 0.45);

    // Metallic chassis clang (inharmonic partials)
    const partials = [395, 682, 1140, 1785];
    partials.forEach((freq, idx) => {
      const m = ctx.createOscillator();
      m.type = idx % 2 === 0 ? 'triangle' : 'square';
      m.frequency.setValueAtTime(freq, slamTime);
      m.frequency.exponentialRampToValueAtTime(freq * 0.94, slamTime + 0.25);

      const mg = ctx.createGain();
      mg.gain.setValueAtTime(MIN_EXP_GAIN, slamTime);
      mg.gain.linearRampToValueAtTime(0.11 / (idx + 1), slamTime + 0.003);
      mg.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, slamTime + 0.28 - idx * 0.04);

      m.connect(mg);
      mg.connect(dest);
      m.start(slamTime);
      m.stop(slamTime + 0.32);
    });

    const crash = this.createNoiseSource(ctx, this.getWhiteNoiseBuffer(ctx));
    const crashFilter = ctx.createBiquadFilter();
    crashFilter.type = 'bandpass';
    crashFilter.frequency.setValueAtTime(1600, slamTime);
    crashFilter.Q.setValueAtTime(0.9, slamTime);

    const crashGain = ctx.createGain();
    crashGain.gain.setValueAtTime(MIN_EXP_GAIN, slamTime);
    crashGain.gain.linearRampToValueAtTime(0.36, slamTime + 0.004);
    crashGain.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, slamTime + 0.22);

    crash.connect(crashFilter);
    crashFilter.connect(crashGain);
    crashGain.connect(dest);
    crash.start(slamTime, 0, 0.25);
  }

  /** Fizzy expired energy drink gulp + eerie dissonance. */
  public playPoisonDrink(): void {
    const out = this.prepareSfx();
    if (!out) return;
    const { ctx, dest, now } = out;

    // 1. Fizzy carbonation hiss
    const fizz = this.createNoiseSource(ctx, this.getWhiteNoiseBuffer(ctx));
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(3800, now);

    const fizzGain = ctx.createGain();
    fizzGain.gain.setValueAtTime(MIN_EXP_GAIN, now);
    fizzGain.gain.linearRampToValueAtTime(0.14, now + 0.04);
    fizzGain.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, now + 0.36);

    fizz.connect(hp);
    hp.connect(fizzGain);
    fizzGain.connect(dest);
    fizz.start(now, 0, 0.38);

    // 2. Two bubbly gulps
    [0.06, 0.2].forEach((offset, idx) => {
      const t = now + offset;
      const gulp = ctx.createOscillator();
      gulp.type = 'sine';
      const base = idx === 0 ? 220 : 250;
      gulp.frequency.setValueAtTime(base, t);
      gulp.frequency.exponentialRampToValueAtTime(base * 2.1, t + 0.055);
      gulp.frequency.exponentialRampToValueAtTime(base * 0.72, t + 0.11);

      const gGain = ctx.createGain();
      gGain.gain.setValueAtTime(MIN_EXP_GAIN, t);
      gGain.gain.linearRampToValueAtTime(0.2, t + 0.015);
      gGain.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, t + 0.12);

      gulp.connect(gGain);
      gGain.connect(dest);
      gulp.start(t);
      gulp.stop(t + 0.13);
    });

    // 3. Eerie dissonant tritone + minor-second shimmer with queasy pitch sag
    const eerieStart = now + 0.24;
    const eerieFreqs = [311.13, 440.0, 466.16]; // Eb4, A4 (tritone), Bb4 (minor 2nd)
    for (const freq of eerieFreqs) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, eerieStart);
      osc.frequency.linearRampToValueAtTime(freq * 0.94, eerieStart + 0.65);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(MIN_EXP_GAIN, eerieStart);
      gain.gain.linearRampToValueAtTime(0.085, eerieStart + 0.08);
      gain.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, eerieStart + 0.68);

      osc.connect(gain);
      gain.connect(dest);
      osc.start(eerieStart);
      osc.stop(eerieStart + 0.72);
    }
  }

  /** Soft pop notification for incoming chat messages. */
  public playChatMsg(): void {
    const out = this.prepareSfx();
    if (!out) return;
    const { ctx, dest, now } = out;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(jitter(440, 0.04), now);
    osc.frequency.exponentialRampToValueAtTime(jitter(880, 0.04), now + 0.045);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(MIN_EXP_GAIN, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, now + 0.075);

    osc.connect(gain);
    gain.connect(dest);
    osc.start(now);
    osc.stop(now + 0.085);
  }

  /** Playful bubbly boop for emoji reactions. */
  public playEmoji(): void {
    const out = this.prepareSfx();
    if (!out) return;
    const { ctx, dest, now } = out;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(jitter(500, 0.05), now);
    osc.frequency.exponentialRampToValueAtTime(790, now + 0.05);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.085);
    osc.frequency.exponentialRampToValueAtTime(1020, now + 0.14);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(MIN_EXP_GAIN, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.008);
    gain.gain.setValueAtTime(0.14, now + 0.085);
    gain.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, now + 0.17);

    osc.connect(gain);
    gain.connect(dest);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  /** Satisfying metallic coin clink / register chime for shop purchases. */
  public playShopBuy(): void {
    const out = this.prepareSfx();
    if (!out) return;
    const { ctx, dest, now } = out;

    const chimes = [
      { t: 0, freq: 987.77, dur: 0.22 }, // B5
      { t: 0.075, freq: 1318.51, dur: 0.42 }, // E6
    ];

    for (const c of chimes) {
      const t = now + c.t;
      const fund = ctx.createOscillator();
      fund.type = 'sine';
      fund.frequency.setValueAtTime(c.freq, t);

      const bell = ctx.createOscillator();
      bell.type = 'triangle';
      bell.frequency.setValueAtTime(c.freq * 2.0, t);

      const shimmer = ctx.createOscillator();
      shimmer.type = 'sine';
      shimmer.frequency.setValueAtTime(c.freq * 3.01, t);

      const gFund = ctx.createGain();
      gFund.gain.setValueAtTime(MIN_EXP_GAIN, t);
      gFund.gain.linearRampToValueAtTime(0.22, t + 0.003);
      gFund.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, t + c.dur);

      const gBell = ctx.createGain();
      gBell.gain.setValueAtTime(MIN_EXP_GAIN, t);
      gBell.gain.linearRampToValueAtTime(0.08, t + 0.002);
      gBell.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, t + c.dur * 0.6);

      const gShim = ctx.createGain();
      gShim.gain.setValueAtTime(MIN_EXP_GAIN, t);
      gShim.gain.linearRampToValueAtTime(0.045, t + 0.002);
      gShim.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, t + c.dur * 0.35);

      fund.connect(gFund);
      bell.connect(gBell);
      shimmer.connect(gShim);
      gFund.connect(dest);
      gBell.connect(dest);
      gShim.connect(dest);

      fund.start(t);
      bell.start(t);
      shimmer.start(t);
      fund.stop(t + c.dur + 0.02);
      bell.stop(t + c.dur + 0.02);
      shimmer.stop(t + c.dur + 0.02);
    }
  }

  /** Triumphant corporate-escape synth chord arpeggio. */
  public playVictory(): void {
    const out = this.prepareSfx();
    if (!out) return;
    const { ctx, dest, now } = out;

    // Bright ascending arpeggio: C4 -> E4 -> G4 -> B4 -> C5 -> E5 -> G5
    const arp = [261.63, 329.63, 392.0, 493.88, 523.25, 659.25, 783.99];
    arp.forEach((freq, idx) => {
      const t = now + idx * 0.072;
      const isLast = idx === arp.length - 1;
      const dur = isLast ? 0.95 : 0.32;

      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);

      const bright = ctx.createOscillator();
      bright.type = 'sawtooth';
      bright.frequency.setValueAtTime(freq, t);
      bright.detune.setValueAtTime(5, t);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2800, t);
      filter.frequency.exponentialRampToValueAtTime(900, t + dur);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(MIN_EXP_GAIN, t);
      gain.gain.linearRampToValueAtTime(isLast ? 0.18 : 0.13, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, t + dur);

      osc.connect(filter);
      bright.connect(filter);
      filter.connect(gain);
      gain.connect(dest);

      osc.start(t);
      bright.start(t);
      osc.stop(t + dur + 0.03);
      bright.stop(t + dur + 0.03);
    });

    // Warm triumphant Cmaj9 pad landing
    const padStart = now + 0.44;
    const padChord = [261.63, 329.63, 392.0, 493.88, 587.33]; // C4, E4, G4, B4, D5
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.setValueAtTime(700, padStart);
    padFilter.frequency.exponentialRampToValueAtTime(2400, padStart + 0.28);
    padFilter.frequency.exponentialRampToValueAtTime(850, padStart + 1.35);

    const padGain = ctx.createGain();
    padGain.gain.setValueAtTime(MIN_EXP_GAIN, padStart);
    padGain.gain.linearRampToValueAtTime(0.14, padStart + 0.14);
    padGain.gain.setValueAtTime(0.12, padStart + 0.7);
    padGain.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, padStart + 1.45);

    padFilter.connect(padGain);
    padGain.connect(dest);

    padChord.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, padStart);
      osc.detune.setValueAtTime(idx % 2 === 0 ? -6 : 6, padStart);
      osc.connect(padFilter);
      osc.start(padStart);
      osc.stop(padStart + 1.5);
    });
  }

  /** Comical descending "wah-wah-wah-waaaah" overtime trombone. */
  public playDefeat(): void {
    const out = this.prepareSfx();
    if (!out) return;
    const { ctx, dest, now } = out;

    const steps = [
      { t: 0.0, freq: 233.08, endFreq: 229.0, dur: 0.28, vibrato: false }, // Bb3
      { t: 0.31, freq: 220.0, endFreq: 216.0, dur: 0.28, vibrato: false }, // A3
      { t: 0.62, freq: 207.65, endFreq: 204.0, dur: 0.28, vibrato: false }, // Ab3
      { t: 0.94, freq: 196.0, endFreq: 174.61, dur: 0.78, vibrato: true }, // G3 -> F3 sag
    ];

    for (const s of steps) {
      const t = now + s.t;
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(s.freq, t);
      osc.frequency.linearRampToValueAtTime(s.endFreq, t + s.dur);

      const oscSub = ctx.createOscillator();
      oscSub.type = 'triangle';
      oscSub.frequency.setValueAtTime(s.freq * 0.5, t);
      oscSub.frequency.linearRampToValueAtTime(s.endFreq * 0.5, t + s.dur);

      // Comical vibrato on the last drawn-out note
      if (s.vibrato) {
        const vib = ctx.createOscillator();
        vib.type = 'sine';
        vib.frequency.setValueAtTime(5.5, t);
        const vibGain = ctx.createGain();
        vibGain.gain.setValueAtTime(4.5, t);
        vib.connect(vibGain);
        vibGain.connect(osc.frequency);
        vib.start(t);
        vib.stop(t + s.dur + 0.04);
      }

      // "Wah" muted-trombone formant filter envelope
      const wahFilter = ctx.createBiquadFilter();
      wahFilter.type = 'lowpass';
      wahFilter.Q.setValueAtTime(3.2, t);
      wahFilter.frequency.setValueAtTime(320, t);
      wahFilter.frequency.exponentialRampToValueAtTime(1150, t + 0.075);
      wahFilter.frequency.exponentialRampToValueAtTime(340, t + s.dur);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(MIN_EXP_GAIN, t);
      gain.gain.linearRampToValueAtTime(0.22, t + 0.025);
      gain.gain.setValueAtTime(0.19, t + s.dur * 0.65);
      gain.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, t + s.dur + 0.03);

      osc.connect(wahFilter);
      oscSub.connect(wahFilter);
      wahFilter.connect(gain);
      gain.connect(dest);

      osc.start(t);
      oscSub.start(t);
      osc.stop(t + s.dur + 0.05);
      oscSub.stop(t + s.dur + 0.05);
    }
  }

  // =========================================================================
  // Internal Audio Graph & Ambience Helpers
  // =========================================================================

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    if (typeof window === 'undefined') return null;

    const AudioCtxCtor =
      window.AudioContext ?? (window as WindowWithWebkitAudio).webkitAudioContext;
    if (!AudioCtxCtor) return null;

    try {
      const ctx = new AudioCtxCtor();
      const masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(this.muted ? 0 : this.masterVolume, ctx.currentTime);
      masterGain.connect(ctx.destination);

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-14, ctx.currentTime);
      compressor.knee.setValueAtTime(18, ctx.currentTime);
      compressor.ratio.setValueAtTime(4, ctx.currentTime);
      compressor.attack.setValueAtTime(0.003, ctx.currentTime);
      compressor.release.setValueAtTime(0.18, ctx.currentTime);
      compressor.connect(masterGain);

      const sfxGain = ctx.createGain();
      sfxGain.gain.setValueAtTime(0.95, ctx.currentTime);
      sfxGain.connect(compressor);

      this.ctx = ctx;
      this.masterGain = masterGain;
      this.sfxGain = sfxGain;
      return ctx;
    } catch {
      return null;
    }
  }

  private onUnlocked(ctx: AudioContext): void {
    this.unlocked = true;
    this.applyMasterGain(0.02);
    if (this.ambientActive && this.ambientEnabled && !this.muted && !this.ambientNodes) {
      this.startAmbienceNodes(ctx);
    }
    this.running.forEach((run) => run());
  }

  private prepareSfx(): { ctx: AudioContext; dest: AudioNode; now: number } | null {
    if (this.muted || this.masterVolume <= 0) return null;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return null;

    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    return { ctx, dest: this.sfxGain, now: ctx.currentTime };
  }

  private applyMasterGain(rampSec = 0.03): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const target = this.muted ? 0 : this.masterVolume;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
    this.masterGain.gain.linearRampToValueAtTime(target, now + Math.max(0.005, rampSec));
  }

  private tryStartAmbienceNow(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    if (ctx.state === 'running') {
      this.startAmbienceNodes(ctx);
    } else if (ctx.state === 'suspended') {
      void ctx
        .resume()
        .then(() => {
          this.onUnlocked(ctx);
        })
        .catch(() => {
          // Will start automatically once unlock() succeeds on user gesture.
        });
    }
  }

  private startAmbienceNodes(ctx: AudioContext): void {
    if (!this.masterGain) return;

    if (this.ambientNodes) {
      const now = ctx.currentTime;
      const g = this.ambientNodes.busGain.gain;
      g.cancelScheduledValues(now);
      g.setValueAtTime(g.value, now);
      g.linearRampToValueAtTime(1.0, now + 0.8);
      return;
    }

    const now = ctx.currentTime;
    const busGain = ctx.createGain();
    busGain.gain.setValueAtTime(MIN_EXP_GAIN, now);
    busGain.gain.linearRampToValueAtTime(1.0, now + 1.2);
    busGain.connect(this.masterGain);

    // Layer 1: Soft low-pass filtered fluorescent light ballast hum (60Hz + 120Hz)
    const humOsc60 = ctx.createOscillator();
    humOsc60.type = 'sine';
    humOsc60.frequency.setValueAtTime(60, now);

    const humOsc120 = ctx.createOscillator();
    humOsc120.type = 'triangle';
    humOsc120.frequency.setValueAtTime(120, now);

    const humFilter = ctx.createBiquadFilter();
    humFilter.type = 'lowpass';
    humFilter.frequency.setValueAtTime(185, now);
    humFilter.Q.setValueAtTime(0.7, now);

    const humGain = ctx.createGain();
    humGain.gain.setValueAtTime(0.028, now);

    // Very gentle slow breathing LFO on the fluorescent ballast
    const humLfo = ctx.createOscillator();
    humLfo.type = 'sine';
    humLfo.frequency.setValueAtTime(0.14, now);
    const humLfoGain = ctx.createGain();
    humLfoGain.gain.setValueAtTime(0.006, now);

    humLfo.connect(humLfoGain);
    humLfoGain.connect(humGain.gain);

    humOsc60.connect(humFilter);
    humOsc120.connect(humFilter);
    humFilter.connect(humGain);
    humGain.connect(busGain);

    // Layer 2: Subtle late-night office HVAC / room tone (warm filtered brown noise)
    const roomSource = this.createNoiseSource(ctx, this.getRoomToneBuffer(ctx), true);

    const roomLowpass = ctx.createBiquadFilter();
    roomLowpass.type = 'lowpass';
    roomLowpass.frequency.setValueAtTime(210, now);
    roomLowpass.Q.setValueAtTime(0.5, now);

    const roomBandpass = ctx.createBiquadFilter();
    roomBandpass.type = 'peaking';
    roomBandpass.frequency.setValueAtTime(95, now);
    roomBandpass.Q.setValueAtTime(1.0, now);
    roomBandpass.gain.setValueAtTime(3.0, now);

    const roomGain = ctx.createGain();
    roomGain.gain.setValueAtTime(0.07, now);

    roomSource.connect(roomLowpass);
    roomLowpass.connect(roomBandpass);
    roomBandpass.connect(roomGain);
    roomGain.connect(busGain);

    humOsc60.start(now);
    humOsc120.start(now);
    humLfo.start(now);
    roomSource.start(now);

    this.ambientNodes = {
      humOsc60,
      humOsc120,
      humLfo,
      humLfoGain,
      humFilter,
      humGain,
      roomSource,
      roomLowpass,
      roomBandpass,
      roomGain,
      busGain,
    };
  }

  private stopAmbienceNodes(fadeSec = 0.5): void {
    const nodes = this.ambientNodes;
    if (!nodes || !this.ctx) return;

    const now = this.ctx.currentTime;
    const fade = Math.max(0.02, fadeSec);
    const g = nodes.busGain.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(0, now + fade);

    this.ambientNodes = null;

    setTimeout(() => {
      const stopSafe = (node: AudioScheduledSourceNode): void => {
        try {
          node.stop();
        } catch {
          // Already stopped
        }
        try {
          node.disconnect();
        } catch {
          // Ignore disconnect errors
        }
      };

      stopSafe(nodes.humOsc60);
      stopSafe(nodes.humOsc120);
      stopSafe(nodes.humLfo);
      stopSafe(nodes.roomSource);

      try {
        nodes.busGain.disconnect();
      } catch {
        // Ignore disconnect errors
      }
    }, Math.ceil((fade + 0.05) * 1000));
  }

  private getWhiteNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.whiteNoiseBuffer && this.whiteNoiseBuffer.sampleRate === ctx.sampleRate) {
      return this.whiteNoiseBuffer;
    }
    const length = Math.floor(ctx.sampleRate * 1.5);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.whiteNoiseBuffer = buffer;
    return buffer;
  }

  private getRoomToneBuffer(ctx: AudioContext): AudioBuffer {
    if (this.roomToneBuffer && this.roomToneBuffer.sampleRate === ctx.sampleRate) {
      return this.roomToneBuffer;
    }
    // 4-second seamless crossfaded brown noise buffer for fatigue-free office room tone
    const length = Math.floor(ctx.sampleRate * 4.0);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = clamp(last * 3.2, -1, 1);
    }

    // Crossfade last 256 samples with first 256 samples to eliminate loop clicks
    const fadeLen = Math.min(256, Math.floor(length / 8));
    for (let i = 0; i < fadeLen; i++) {
      const alpha = i / fadeLen;
      data[length - fadeLen + i] =
        data[length - fadeLen + i] * (1 - alpha) + data[i] * alpha;
    }

    this.roomToneBuffer = buffer;
    return buffer;
  }

  private createNoiseSource(
    ctx: AudioContext,
    buffer: AudioBuffer,
    loop = false
  ): AudioBufferSourceNode {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = loop;
    return source;
  }

  // ---- the later things of the item mode: dry and close, none of them longer than the act

  /** `stretch`: the neck goes over the table. `switch`, `static`: a jammer. `shred`: a card through the rollers. `chair`: somebody has left it. `ear`: the boss, too far from the ear to be understood. `gone`: a red dot goes out. */
  public playTableGadget(what: 'stretch' | 'switch' | 'static' | 'shred' | 'chair' | 'ear' | 'gone', near: boolean): void {
    const out = this.prepareSfx();
    if (!out) return;
    const { ctx, dest, now } = out;
    const k = near ? 1 : 0.72;
    /** a tone that wavers, through a filter: motors, skin, a voice in a phone */
    const drone = (type: OscillatorType, tones: [at: number, hertz: number][], band: number, q: number, gains: [at: number, gain: number][]): void => {
      const source = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      source.type = type;
      filter.type = 'bandpass';
      filter.frequency.value = band;
      filter.Q.value = q;
      tones.forEach(([at, hertz], i) => (i ? source.frequency.linearRampToValueAtTime(hertz, now + at) : source.frequency.setValueAtTime(hertz, now + at)));
      gain.gain.setValueAtTime(0, now);
      gains.forEach(([at, level]) => gain.gain.linearRampToValueAtTime(level * k, now + at));
      source.connect(filter);
      filter.connect(gain);
      gain.connect(dest);
      const end = Math.max(...gains.map(([at]) => at)) + 0.02;
      source.start(now);
      source.stop(now + end);
      source.onended = () => gain.disconnect();
    };
    switch (what) {
      case 'stretch':
        // skin over something hard: a tight creak that climbs, with the joints ticking under it
        drone('sawtooth', [[0, 58], [0.3, 96], [0.62, 132]], 640, 5, [[0.05, 0.11], [0.4, 0.15], [0.66, 0]]);
        [0.03, 0.1, 0.19, 0.27, 0.38, 0.47, 0.55].forEach((at, i) => this.rasp(now + at, jitter(1250 + i * 60, 0.1), 700, 6, 0.42 * k, 0.0008, 0.012));
        this.rasp(now, 420, 900, 1.4, 0.16 * k, 0.1, 0.6);
        break;
      case 'switch':
        this.knock(now, 1650, 900, 0.2 * k, 0.012, 'triangle');
        this.rasp(now, 3900, 2600, 2, 0.5 * k, 0.0006, 0.009);
        this.rasp(now + 0.034, 2700, 1900, 2, 0.3 * k, 0.0006, 0.01);
        break;
      case 'static':
        // what a loudspeaker makes of it when a phone loses its line: the pulses first, then snow that is cut off
        [0, 0.06, 0.12, 0.24, 0.3].forEach((at) => drone('square', [[at, 217], [at + 0.04, 217]], 1400, 0.8, [[at, 0], [at + 0.004, 0.09], [at + 0.036, 0.09], [at + 0.042, 0]]));
        this.rasp(now + 0.05, 3400, 2600, 0.5, 0.34 * k, 0.03, 0.44);
        this.rasp(now + 0.47, 1200, 500, 1.2, 0.2 * k, 0.001, 0.025);
        break;
      case 'shred':
        // a small motor, loaded as the card comes, and paper cut into strips
        drone('sawtooth', [[0, 40], [0.07, 178], [0.16, 128], [0.74, 124], [0.86, 186], [1.02, 60]], 520, 1.1, [[0.03, 0.2], [0.8, 0.22], [0.94, 0.14], [1.04, 0]]);
        drone('square', [[0, 122], [0.1, 530], [0.8, 372], [1.0, 180]], 1500, 2.2, [[0.05, 0.05], [0.8, 0.06], [1.0, 0]]);
        for (let at = 0.1; at < 0.8; at += 0.026) this.rasp(now + at, jitter(3300, 0.2), 2200, 1.1, (0.3 + Math.random() * 0.2) * k, 0.0015, 0.024);
        this.rasp(now + 0.86, 1900, 1200, 0.9, 0.1 * k, 0.03, 0.16);
        break;
      case 'chair':
        // the gas spring lets go, the bearing runs out
        this.rasp(now, 900, 520, 0.9, 0.2 * k, 0.02, 0.2);
        [0.25, 0.52, 0.86, 1.3, 1.9].forEach((at, i) => drone('triangle', [[at, 520 - i * 30], [at + 0.07, 430 - i * 24]], 900, 6, [[at, 0], [at + 0.02, 0.2 - i * 0.03], [at + 0.08, 0]]));
        break;
      case 'ear':
        // somebody who does not wait for answers: short falling phrases through a telephone
        [[0, 0.16], [0.2, 0.09], [0.32, 0.22], [0.62, 0.1], [0.74, 0.12]].forEach(([at, long], i) =>
          drone('sawtooth', [[at, 168 - (i % 2) * 24], [at + long, 118]], 1300, 3.2, [[at, 0], [at + 0.015, 0.17], [at + long * 0.7, 0.13], [at + long, 0]]));
        break;
      case 'gone':
        this.knock(now, 980, 620, 0.16 * k, 0.03, 'sine');
        this.rasp(now, 2600, 1500, 3, 0.16 * k, 0.0008, 0.014);
        break;
    }
  }

  /**
   * The paperwork and the chair. `paper`: a sheet comes up. `slap`: it is on the glass. `strike`: a felt tip, once across. `print`: the
   * stamp's spring and its foot. `pierce`: a slip goes down on the spike. `bell`: one dry stroke. `spin`: somebody goes round with
   * their chair. `arrow`: one of the arrows has come round.
   */
  public playTablePaper(what: 'paper' | 'slap' | 'strike' | 'print' | 'pierce' | 'bell' | 'spin' | 'arrow', near: boolean): void {
    const out = this.prepareSfx();
    if (!out) return;
    const { now } = out;
    const k = near ? 1 : 0.72;
    switch (what) {
      case 'paper':
        [0, 0.05, 0.13].forEach((at, i) => this.rasp(now + at, jitter(3600 - i * 700, 0.1), 2100, 0.8, (0.13 - i * 0.03) * k, 0.012, 0.05));
        break;
      case 'slap':
        this.knock(now, 176, 74, 0.42 * k, 0.07);
        this.rasp(now, 2700, 900, 0.7, 0.62 * k, 0.0008, 0.045);
        this.rasp(now + 0.03, 3800, 2400, 0.8, 0.12 * k, 0.01, 0.07);
        break;
      case 'strike':
        // (felt that is pressed too hard on dry paper)
        this.rasp(now, 1500, 2300, 3.2, 0.34 * k, 0.03, 0.19);
        this.rasp(now, 4600, 3300, 1.2, 0.2 * k, 0.02, 0.18);
        this.knock(now, 320, 190, 0.1 * k, 0.03, 'triangle');
        break;
      case 'print':
        this.knock(now, 142, 52, 0.55 * k, 0.12);
        this.rasp(now, 1900, 700, 1.1, 0.44 * k, 0.0008, 0.024);
        // (the spring takes it up again)
        this.rasp(now + 0.13, 2900, 1700, 3, 0.16 * k, 0.001, 0.02);
        this.knock(now + 0.13, 610, 380, 0.09 * k, 0.03, 'triangle');
        break;
      case 'pierce':
        this.rasp(now, 3300, 1200, 1.6, 0.5 * k, 0.0008, 0.03);
        this.rasp(now + 0.02, 1700, 900, 1, 0.16 * k, 0.01, 0.14);
        this.knock(now + 0.1, 210, 110, 0.22 * k, 0.05);
        this.knock(now + 0.004, 1480, 1440, 0.05 * k, 0.12);
        break;
      case 'bell':
        // the flat of a hand on the button: it rings, and the room is too small for it
        this.knock(now, 260, 120, 0.2 * k, 0.03, 'triangle');
        this.rasp(now, 5200, 3600, 1, 0.24 * k, 0.0006, 0.012);
        for (const [tone, share, last] of [[2093, 1, 1.05], [2112, 0.4, 0.8], [3278, 0.42, 0.55], [5046, 0.3, 0.32], [7120, 0.16, 0.16]]) this.knock(now, tone, tone * 0.9985, 0.15 * share * k, last, 'sine');
        break;
      case 'spin':
        // off with the hand, five castors that do not move, a bearing that has never been oiled
        this.rasp(now, 700, 360, 0.8, 0.26 * k, 0.03, 0.2);
        this.rasp(now + 0.05, 300, 190, 1.2, 0.3 * k, 0.12, 1.15);
        [0.12, 0.27, 0.45, 0.66, 0.92, 1.24].forEach((at, i) => this.knock(now + at, 640 - i * 26, 560 - i * 26, (0.1 - i * 0.011) * k, 0.055 + i * 0.012, 'triangle'));
        this.knock(now + 1.42, 118, 60, 0.18 * k, 0.09);
        break;
      case 'arrow':
        this.rasp(now, 2300, 1500, 1.8, 0.13 * k, 0.004, 0.05);
        this.knock(now + 0.05, 1240, 860, 0.05 * k, 0.02, 'triangle');
        break;
    }
  }
}

export const soundEngine = new SoundEngine();
