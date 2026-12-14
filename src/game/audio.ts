import type { SurfaceType } from './types';

export interface EnvironmentAudioSnapshot {
  poolEdgeDist: number;
  waterfallDist: number;
  waterfallPan: number;
  treeDist: number;
  treePan: number;
}

/**
 * Web Audio soundscape & tactile sound effects running on the shared AudioContext:
 * - Distance-attenuated pool water ambience (0.0 at 16+ units -> 0.22 at pool edge)
 * - Distance-attenuated waterfall cascade, tree-canopy leaf rustle, and courtyard songbirds
 * - Surface-aware footsteps, jump/land foley, and red stone placement chimes
 */
export class RuinsAudioEngine {
  private ctx: AudioContext | null = null;
  private ownsContext = true;
  private masterGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private poolWaterGain: GainNode | null = null;
  private waterfallGain: GainNode | null = null;
  private waterfallPanner: StereoPannerNode | null = null;
  private foliageGain: GainNode | null = null;
  private foliagePanner: StereoPannerNode | null = null;
  private birdGain: GainNode | null = null;
  private birdPanner: StereoPannerNode | null = null;
  private birdTimer: number | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private paused = false;
  private disposed = false;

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

  public ensureStarted(sharedCtx?: AudioContext, destinationNode?: AudioNode): void {
    if (typeof window === 'undefined') return;

    if (!this.ctx) {
      if (sharedCtx) {
        this.ctx = sharedCtx;
        this.ownsContext = false;
      } else {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        this.ctx = new AudioCtx();
        this.ownsContext = true;
      }

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted || this.paused ? 0 : 0.72;
      this.masterGain.connect(destinationNode ?? this.ctx.destination);

      this.noiseBuffer = this.createPinkNoiseBuffer(this.ctx, 3);
      this.startAmbience();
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

    // 1. Soft sunlit breeze bed
    this.ambientGain = this.ctx.createGain();
    this.ambientGain.gain.value = 0.055;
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

    // 2. Distance-attenuated soothing pool water bed (0.0 at >= 16u, max 0.22 next to pool edge)
    this.poolWaterGain = this.ctx.createGain();
    this.poolWaterGain.gain.value = 0.0;
    const poolSrc = this.ctx.createBufferSource();
    poolSrc.buffer = this.noiseBuffer;
    poolSrc.loop = true;

    const poolLp = this.ctx.createBiquadFilter();
    poolLp.type = 'lowpass';
    poolLp.frequency.value = 920;

    poolSrc.connect(poolLp);
    poolLp.connect(this.poolWaterGain);
    this.poolWaterGain.connect(this.masterGain);
    poolSrc.start();

    // 3. Spatialized waterfall cascade layer (rushing roar + mist near the waterfall cliff)
    this.waterfallGain = this.ctx.createGain();
    this.waterfallGain.gain.value = 0.0;
    this.waterfallPanner = this.ctx.createStereoPanner();
    const wfSrc = this.ctx.createBufferSource();
    wfSrc.buffer = this.noiseBuffer;
    wfSrc.loop = true;

    const wfLp = this.ctx.createBiquadFilter();
    wfLp.type = 'lowpass';
    wfLp.frequency.value = 480;

    wfSrc.connect(wfLp);
    wfLp.connect(this.waterfallPanner);
    this.waterfallPanner.connect(this.waterfallGain);
    this.waterfallGain.connect(this.masterGain);
    wfSrc.start();

    // 4. Spatialized tree-canopy leaf rustle (0.0 at >= 14u -> 0.085 under gnarled courtyard trees)
    this.foliageGain = this.ctx.createGain();
    this.foliageGain.gain.value = 0.0;
    this.foliagePanner = this.ctx.createStereoPanner();
    const leafSrc = this.ctx.createBufferSource();
    leafSrc.buffer = this.noiseBuffer;
    leafSrc.loop = true;

    const leafBp = this.ctx.createBiquadFilter();
    leafBp.type = 'bandpass';
    leafBp.frequency.value = 1750;
    leafBp.Q.value = 1.25;

    leafSrc.connect(leafBp);
    leafBp.connect(this.foliagePanner);
    this.foliagePanner.connect(this.foliageGain);
    this.foliageGain.connect(this.masterGain);
    leafSrc.start();

    // 5. Spatialized courtyard songbird chirps near trees & sunlit arches
    this.birdGain = this.ctx.createGain();
    this.birdGain.gain.value = 0.0;
    this.birdPanner = this.ctx.createStereoPanner();
    this.birdPanner.connect(this.birdGain);
    this.birdGain.connect(this.masterGain);
    this.scheduleNextBirdCall(true);
  }

  private scheduleNextBirdCall(initial = false): void {
    if (this.disposed) return;
    const delayMs = initial ? 1800 : 4200 + Math.random() * 4400;
    this.birdTimer = window.setTimeout(() => {
      if (!this.disposed && !this.muted && !this.paused && this.ctx?.state === 'running') {
        this.playAmbientBirdChirp();
      }
      this.scheduleNextBirdCall(false);
    }, delayMs);
  }

  private smoothAttenuation(distance: number, minDist: number, maxDist: number, maxVolume: number): number {
    const t = Math.max(0, Math.min(1, 1 - (distance - minDist) / (maxDist - minDist)));
    const smooth = t * t * (3 - 2 * t);
    return smooth * maxVolume;
  }

  public updateEnvironmentProximities(env: EnvironmentAudioSnapshot): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;

    // 1. Pool water edge sound: 0.0 at >= 16 units away -> 0.22 right next to water
    if (this.poolWaterGain) {
      const waterLevel = this.smoothAttenuation(env.poolEdgeDist, 0.35, 16.0, 0.22);
      this.poolWaterGain.gain.setTargetAtTime(waterLevel, now, 0.14);
    }

    // 2. Waterfall cascade rush: 0.0 at >= 16 units away -> 0.11 near cascade cliff
    if (this.waterfallGain) {
      const wfLevel = this.smoothAttenuation(env.waterfallDist, 3.0, 16.0, 0.11);
      this.waterfallGain.gain.setTargetAtTime(wfLevel, now, 0.14);
    }
    if (this.waterfallPanner) {
      this.waterfallPanner.pan.setTargetAtTime(Math.max(-0.85, Math.min(0.85, env.waterfallPan)), now, 0.14);
    }

    // 3. Tree canopy leaf rustle: 0.0 at >= 14 units -> 0.085 beneath gnarled trees
    if (this.foliageGain) {
      const leafLevel = this.smoothAttenuation(env.treeDist, 2.2, 14.0, 0.085);
      this.foliageGain.gain.setTargetAtTime(leafLevel, now, 0.16);
    }
    if (this.foliagePanner) {
      this.foliagePanner.pan.setTargetAtTime(Math.max(-0.85, Math.min(0.85, env.treePan)), now, 0.14);
    }

    // 4. Courtyard songbirds near garden trees: 0.0 at >= 22 units -> 0.075 nearby
    if (this.birdGain) {
      const birdLevel = this.smoothAttenuation(env.treeDist, 3.0, 22.0, 0.075);
      this.birdGain.gain.setTargetAtTime(birdLevel, now, 0.2);
    }
    if (this.birdPanner) {
      this.birdPanner.pan.setTargetAtTime(Math.max(-0.85, Math.min(0.85, env.treePan)), now, 0.16);
    }
  }

  private playAmbientBirdChirp(): void {
    if (!this.ctx || !this.birdPanner) return;
    const now = this.ctx.currentTime;
    const baseFreqs = [1760, 1975, 2217, 2489, 2637];
    const f1 = baseFreqs[Math.floor(Math.random() * baseFreqs.length)];
    const notes = Math.random() > 0.4 ? 3 : 2;

    for (let i = 0; i < notes; i++) {
      const t = now + i * (0.11 + Math.random() * 0.05);
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      const pitch = f1 * (i === 1 ? 1.12 : i === 2 ? 0.96 : 1.0);
      osc.frequency.setValueAtTime(pitch * 0.92, t);
      osc.frequency.exponentialRampToValueAtTime(pitch * 1.08, t + 0.065);

      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.35, t + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);

      osc.connect(gain);
      gain.connect(this.birdPanner);
      osc.start(t);
      osc.stop(t + 0.12);
    }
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

  public playDuckSqueak(): void {
    if (!this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    const base = 760 + Math.random() * 140;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.48, now + 0.045);
    osc.frequency.exponentialRampToValueAtTime(base * 1.12, now + 0.11);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  public playDuckThrow(): void {
    if (!this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    this.playFilteredNoise(now, 0.16, 1100, 'bandpass', 0.18);
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.08);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  public playDuckBlock(): void {
    if (!this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    this.playFilteredNoise(now, 0.08, 1500, 'bandpass', 0.15);
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.09);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  public playDuckHit(isLocalVictim = false): void {
    if (!this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    this.playDuckSqueak();
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(isLocalVictim ? 165 : 230, now);
    osc.frequency.exponentialRampToValueAtTime(isLocalVictim ? 58 : 88, now + 0.18);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.21);
  }

  public playLobsterEmerge(): void {
    if (!this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    this.playFilteredNoise(now, 0.72, 640, 'lowpass', 0.28);
    // Bubbling water rise + dramatic evil chord
    const bubbleFreqs = [190, 275, 360, 480];
    bubbleFreqs.forEach((f, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const t = now + idx * 0.08;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.exponentialRampToValueAtTime(f * 1.45, t + 0.11);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.11, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.15);
    });
  }

  public playGreenWaterShoot(): void {
    if (!this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    this.playFilteredNoise(now, 0.22, 1380, 'bandpass', 0.22);
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(195, now + 0.17);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  public playGreenWaterHit(isLocalVictim = false): void {
    if (!this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    this.playFilteredNoise(now, 0.2, 920, 'bandpass', isLocalVictim ? 0.26 : 0.16);
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(isLocalVictim ? 210 : 280, now);
    osc.frequency.exponentialRampToValueAtTime(isLocalVictim ? 72 : 110, now + 0.16);
    gain.gain.setValueAtTime(isLocalVictim ? 0.15 : 0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.19);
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
    this.disposed = true;
    if (this.birdTimer !== null) {
      window.clearTimeout(this.birdTimer);
      this.birdTimer = null;
    }
    if (this.ctx && this.ownsContext) {
      this.ctx.close().catch(() => {});
    }
    this.ctx = null;
  }
}
