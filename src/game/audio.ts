import type { SurfaceType } from './types';

/**
 * 100% procedural Web Audio soundscape & tactile sound effects.
 * - Gentle proximity-attenuated waterfall + morning breeze ambience
 * - Surface-aware footsteps (grass, stone, shallow water splash, red cube stone)
 * - Jump whoosh, landing thud, stone pickup chime, heavy stone stack clack, 3-stone cairn chord
 */
export class RuinsAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private waterfallGain: GainNode | null = null;
  private oudGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private chimeTimer: number | null = null;
  private oudPhraseIndex = 0;
  private muted = false;
  private paused = false;
  private started = false;

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    this.syncMasterGain();
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    this.syncMasterGain();
  }

  private syncMasterGain(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const target = this.muted || this.paused ? 0 : 0.72;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(target, now, 0.06);
  }

  public ensureStarted(): void {
    if (typeof window === 'undefined') return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted || this.paused ? 0 : 0.72;
      this.masterGain.connect(this.ctx.destination);

      this.noiseBuffer = this.createPinkNoiseBuffer(this.ctx, 3);
      this.startAmbience();
      this.started = true;
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.syncMasterGain();
  }

  private createPinkNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.055;
      b6 = white * 0.115926;
    }
    return buffer;
  }

  private startAmbience(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;

    // Gentle sunlit breeze bed
    this.ambientGain = this.ctx.createGain();
    this.ambientGain.gain.value = 0.14;
    const windSrc = this.ctx.createBufferSource();
    windSrc.buffer = this.noiseBuffer;
    windSrc.loop = true;

    const windFilter = this.ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 420;
    windFilter.Q.value = 0.7;

    windSrc.connect(windFilter);
    windFilter.connect(this.ambientGain);
    this.ambientGain.connect(this.masterGain);
    windSrc.start();

    // Waterfall rushing stream bed (volume updates with player distance)
    this.waterfallGain = this.ctx.createGain();
    this.waterfallGain.gain.value = 0.12;
    const wfSrc = this.ctx.createBufferSource();
    wfSrc.buffer = this.noiseBuffer;
    wfSrc.loop = true;

    const wfFilter = this.ctx.createBiquadFilter();
    wfFilter.type = 'lowpass';
    wfFilter.frequency.value = 1150;

    wfSrc.connect(wfFilter);
    wfFilter.connect(this.waterfallGain);
    this.waterfallGain.connect(this.masterGain);
    wfSrc.start();

    // Dedicated Syrian Oud proximity bus
    this.oudGain = this.ctx.createGain();
    this.oudGain.gain.value = 0.24;
    this.oudGain.connect(this.masterGain);

    // Expressive Syrian Oud Maqam Taqsim phrases played continuously with natural rests
    const scheduleNextOud = (initial = false) => {
      const delayMs = initial ? 450 : 2100 + Math.random() * 1900;
      this.chimeTimer = window.setTimeout(() => {
        if (this.started && !this.muted && !this.paused && this.ctx?.state === 'running') {
          this.playSyrianOudMelody();
        }
        scheduleNextOud(false);
      }, delayMs);
    };
    scheduleNextOud(true);
  }

  private pluckOudNote(when: number, freq: number, duration: number, level: number, glideFrom?: number): void {
    if (!this.ctx || !this.oudGain) return;

    // Double-course Syrian oud string synthesis (warm body filter + slight unison chorus)
    const bodyFilter = this.ctx.createBiquadFilter();
    bodyFilter.type = 'lowpass';
    bodyFilter.frequency.setValueAtTime(Math.min(3400, freq * 6.5), when);
    bodyFilter.frequency.exponentialRampToValueAtTime(Math.max(320, freq * 1.9), when + duration * 0.75);
    bodyFilter.Q.value = 1.8;

    const woodRes = this.ctx.createBiquadFilter();
    woodRes.type = 'peaking';
    woodRes.frequency.value = 285; // Oud bowl resonance
    woodRes.Q.value = 2.1;
    woodRes.gain.value = 4.5;

    const noteGain = this.ctx.createGain();
    noteGain.gain.setValueAtTime(0.0001, when);
    noteGain.gain.linearRampToValueAtTime(level, when + 0.012);
    noteGain.gain.exponentialRampToValueAtTime(level * 0.42, when + 0.16);
    noteGain.gain.exponentialRampToValueAtTime(0.0001, when + duration);

    const oscA = this.ctx.createOscillator();
    oscA.type = 'sawtooth';
    const oscB = this.ctx.createOscillator();
    oscB.type = 'triangle';

    const startFreq = glideFrom ?? freq;
    oscA.frequency.setValueAtTime(startFreq, when);
    oscB.frequency.setValueAtTime(startFreq * 1.0018, when);
    if (glideFrom) {
      oscA.frequency.exponentialRampToValueAtTime(freq, when + 0.075);
      oscB.frequency.exponentialRampToValueAtTime(freq * 1.0018, when + 0.075);
    }

    const mixA = this.ctx.createGain();
    mixA.gain.value = 0.42;
    const mixB = this.ctx.createGain();
    mixB.gain.value = 0.75;

    oscA.connect(mixA);
    oscB.connect(mixB);
    mixA.connect(bodyFilter);
    mixB.connect(bodyFilter);
    bodyFilter.connect(woodRes);
    woodRes.connect(noteGain);
    noteGain.connect(this.oudGain);

    oscA.start(when);
    oscB.start(when);
    oscA.stop(when + duration + 0.04);
    oscB.stop(when + duration + 0.04);
  }

  private playSyrianOudMelody(): void {
    if (!this.ctx || !this.oudGain) return;
    const now = this.ctx.currentTime;

    // Traditional Maqam Hijaz on D (D3=146.83, D4=293.66, Eb4=311.13, F#4=369.99, G4=392.00, A4=440.00, Bb4=466.16, C5=523.25)
    // and Maqam Bayati on D (E-half-flat=320.2 Hz, F4=349.23 Hz)
    const phrases: Array<Array<{ f: number; dt: number; dur: number; amp: number; glide?: number }>> = [
      // Phrase 1: Warm Hijaz opening Taqsim with Karar bass pluck
      [
        { f: 146.83, dt: 0.0, dur: 1.45, amp: 0.24 },
        { f: 293.66, dt: 0.14, dur: 0.72, amp: 0.26 },
        { f: 369.99, dt: 0.56, dur: 0.65, amp: 0.23, glide: 311.13 },
        { f: 392.00, dt: 1.02, dur: 0.58, amp: 0.24 },
        { f: 369.99, dt: 1.38, dur: 0.46, amp: 0.20 },
        { f: 311.13, dt: 1.72, dur: 0.55, amp: 0.22 },
        { f: 293.66, dt: 2.15, dur: 1.25, amp: 0.26 },
      ],
      // Phrase 2: Upper Hijaz ascending ornament
      [
        { f: 196.00, dt: 0.0, dur: 1.1, amp: 0.18 },
        { f: 392.00, dt: 0.10, dur: 0.48, amp: 0.24 },
        { f: 440.00, dt: 0.46, dur: 0.52, amp: 0.25 },
        { f: 466.16, dt: 0.86, dur: 0.42, amp: 0.22 },
        { f: 440.00, dt: 1.18, dur: 0.65, amp: 0.24, glide: 466.16 },
        { f: 392.00, dt: 1.68, dur: 0.46, amp: 0.21 },
        { f: 369.99, dt: 2.02, dur: 0.85, amp: 0.23 },
      ],
      // Phrase 3: Soulful Syrian Bayati descending cadence (with E-half-flat ~320.2 Hz)
      [
        { f: 146.83, dt: 0.0, dur: 1.35, amp: 0.22 },
        { f: 440.00, dt: 0.12, dur: 0.55, amp: 0.25 },
        { f: 392.00, dt: 0.54, dur: 0.44, amp: 0.23 },
        { f: 349.23, dt: 0.88, dur: 0.48, amp: 0.24 },
        { f: 320.20, dt: 1.24, dur: 0.56, amp: 0.22, glide: 349.23 },
        { f: 293.66, dt: 1.70, dur: 1.25, amp: 0.26 },
      ],
      // Phrase 4: Gentle rhythmic Aleppo Samai motif
      [
        { f: 293.66, dt: 0.0, dur: 0.42, amp: 0.24 },
        { f: 311.13, dt: 0.30, dur: 0.34, amp: 0.20 },
        { f: 369.99, dt: 0.56, dur: 0.55, amp: 0.25 },
        { f: 392.00, dt: 0.98, dur: 0.38, amp: 0.22 },
        { f: 311.13, dt: 1.28, dur: 0.42, amp: 0.20 },
        { f: 293.66, dt: 1.62, dur: 0.95, amp: 0.25 },
        { f: 220.00, dt: 2.15, dur: 1.15, amp: 0.19 },
      ],
    ];

    const phrase = phrases[this.oudPhraseIndex % phrases.length];
    this.oudPhraseIndex += 1;

    for (const note of phrase) {
      this.pluckOudNote(now + note.dt, note.f, note.dur, note.amp, note.glide);
    }
  }

  public updateWaterfallProximity(distance: number): void {
    if (!this.ctx || !this.waterfallGain) return;
    const clamped = Math.max(3, Math.min(34, distance));
    const level = 0.05 + 0.24 * Math.pow(1 - (clamped - 3) / 31, 1.5);
    this.waterfallGain.gain.setTargetAtTime(level, this.ctx.currentTime, 0.15);
  }

  public updateOudProximity(distance: number): void {
    if (!this.ctx || !this.oudGain) return;
    const clamped = Math.max(2.2, Math.min(28, distance));
    const level = 0.09 + 0.42 * Math.pow(1 - (clamped - 2.2) / 25.8, 1.6);
    this.oudGain.gain.setTargetAtTime(level, this.ctx.currentTime, 0.15);
  }

  private playAmbientBirdOrChime(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const pentatonic = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    const freq = pentatonic[Math.floor(Math.random() * pentatonic.length)];

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.015, now + 0.35);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.045, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.4);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 1.45);
  }

  public playFootstep(surface: SurfaceType): void {
    if (!this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    const pitchVar = 0.92 + Math.random() * 0.16;

    if (surface === 'water') {
      // Soft shallow pond splash
      this.playFilteredNoise(now, 0.14, 1800 * pitchVar, 'bandpass', 0.16);
      return;
    }

    if (surface === 'grass') {
      // Soft mossy grass rustle
      this.playFilteredNoise(now, 0.09, 1350 * pitchVar, 'bandpass', 0.08);
      return;
    }

    // Flagstone or red cube stone tap
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    const baseFreq = surface === 'redstone' ? 190 * pitchVar : 155 * pitchVar;
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(68, now + 0.065);

    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.075);
  }

  public playJump(): void {
    if (!this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(210, now);
    osc.frequency.exponentialRampToValueAtTime(380, now + 0.13);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.09, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  public playLand(surface: SurfaceType, impactSpeed: number): void {
    if (!this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    const weight = Math.min(1, Math.max(0.25, impactSpeed / 10));

    if (surface === 'water') {
      this.playFilteredNoise(now, 0.24, 1200, 'lowpass', 0.22 * weight);
      return;
    }

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(surface === 'redstone' ? 145 : 115, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.12);

    gain.gain.setValueAtTime(0.16 * weight, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  public playPickupStone(): void {
    if (!this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;

    // Tactile earthen lift + warm hollow wooden chime
    this.playFilteredNoise(now, 0.1, 700, 'bandpass', 0.1);

    const notes = [330, 440];
    notes.forEach((f, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const t = now + idx * 0.045;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.11, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.24);
    });
  }

  public playPlaceStone(stackLevel: number): void {
    if (!this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;

    // Solid stone-on-stone clack
    const thud = this.ctx.createOscillator();
    const thudGain = this.ctx.createGain();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(165 + stackLevel * 18, now);
    thud.frequency.exponentialRampToValueAtTime(54, now + 0.11);
    thudGain.gain.setValueAtTime(0.22, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    thud.connect(thudGain);
    thudGain.connect(this.masterGain);
    thud.start(now);
    thud.stop(now + 0.13);

    // Rising pentatonic resonance on stacked stones
    const scale = [392.0, 440.0, 523.25, 587.33, 659.25];
    const chimeFreq = scale[Math.min(scale.length - 1, Math.max(0, stackLevel - 1))];
    const chime = this.ctx.createOscillator();
    const chimeGain = this.ctx.createGain();
    chime.type = 'sine';
    chime.frequency.setValueAtTime(chimeFreq, now + 0.02);
    chimeGain.gain.setValueAtTime(0.001, now + 0.02);
    chimeGain.gain.linearRampToValueAtTime(0.1, now + 0.04);
    chimeGain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    chime.connect(chimeGain);
    chimeGain.connect(this.masterGain);
    chime.start(now + 0.02);
    chime.stop(now + 0.45);
  }

  public playCairnCelebration(): void {
    if (!this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    const chord = [523.25, 659.25, 783.99, 1046.5];
    chord.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const t = now + idx * 0.09;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.11, t + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 1.1);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 1.15);
    });
  }

  private playFilteredNoise(
    when: number,
    duration: number,
    freq: number,
    type: BiquadFilterType,
    volume: number,
  ): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, when);
    filter.Q.value = 1.2;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, when);
    gain.gain.exponentialRampToValueAtTime(0.001, when + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(when);
    src.stop(when + duration + 0.02);
  }

  public dispose(): void {
    if (this.chimeTimer !== null) {
      window.clearTimeout(this.chimeTimer);
      this.chimeTimer = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
