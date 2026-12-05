import type { AudioEvent } from '../types';

export class SoundFX {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private disposed = false;

  // Ambient haunted-midway pulse nodes
  private ambientActive = false;
  private ambientGain: GainNode | null = null;
  private ambientOscA: OscillatorNode | null = null;
  private ambientOscB: OscillatorNode | null = null;
  private ambientLfo: OscillatorNode | null = null;

  // Cooldown throttle for rapid spark_scrape bursts
  private lastSparkAt = 0;

  private readonly boundUnlock: () => void;

  constructor() {
    this.boundUnlock = () => this.unlock();
    window.addEventListener('pointerdown', this.boundUnlock, { passive: true });
    window.addEventListener('keydown', this.boundUnlock, { passive: true });
  }

  public unlock(): void {
    if (this.disposed) return;

    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;

      try {
        this.ctx = new AudioCtx();
        const compressor = this.ctx.createDynamicsCompressor();
        compressor.threshold.value = -14;
        compressor.knee.value = 18;
        compressor.ratio.value = 6;
        compressor.attack.value = 0.004;
        compressor.release.value = 0.14;

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.muted ? 0 : 0.72;
        this.masterGain.connect(compressor);
        compressor.connect(this.ctx.destination);

        this.noiseBuffer = this.createNoiseBuffer(this.ctx, 1.2);
      } catch {
        this.ctx = null;
        return;
      }
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }

    if (this.ambientActive) {
      this.ensureAmbientRunning();
    }

    window.removeEventListener('pointerdown', this.boundUnlock);
    window.removeEventListener('keydown', this.boundUnlock);
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx && this.ctx.state !== 'closed') {
      try {
        const now = this.ctx.currentTime;
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.72, now, 0.02);
      } catch {
        // Ignore iOS WebKit audio session interruptions
      }
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setAmbientActive(active: boolean): void {
    this.ambientActive = active;
    if (!this.ctx || !this.masterGain || this.ctx.state === 'closed') return;

    try {
      if (active) {
        this.ensureAmbientRunning();
      } else if (this.ambientGain) {
        const now = this.ctx.currentTime;
        this.ambientGain.gain.cancelScheduledValues(now);
        this.ambientGain.gain.setTargetAtTime(0, now, 0.18);
      }
    } catch {
      // Ignore iOS WebKit audio session interruptions
    }
  }

  private ensureAmbientRunning(): void {
    if (!this.ctx || !this.masterGain || this.disposed) return;

    if (!this.ambientGain) {
      const now = this.ctx.currentTime;
      const gain = this.ctx.createGain();
      gain.gain.value = 0;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 155;
      filter.Q.value = 2.4;

      // Dark detuned haunted-midway sub drone
      const oscA = this.ctx.createOscillator();
      oscA.type = 'sawtooth';
      oscA.frequency.value = 46.25; // F#1

      const oscB = this.ctx.createOscillator();
      oscB.type = 'triangle';
      oscB.frequency.value = 69.3; // C#2 eerie fifth

      // Slow pulse LFO modulating filter cutoff
      const lfo = this.ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.35;
      const lfoGain = this.ctx.createGain();
      lfoGain.gain.value = 48;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);

      oscA.connect(filter);
      oscB.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);

      oscA.start(now);
      oscB.start(now);
      lfo.start(now);

      this.ambientGain = gain;
      this.ambientOscA = oscA;
      this.ambientOscB = oscB;
      this.ambientLfo = lfo;
    }

    const now = this.ctx.currentTime;
    this.ambientGain.gain.cancelScheduledValues(now);
    this.ambientGain.gain.setTargetAtTime(0.065, now, 0.35);
  }

  public play(event: AudioEvent): void {
    if (this.disposed || this.muted) return;
    if (!this.ctx || !this.masterGain) {
      this.unlock();
      if (!this.ctx || !this.masterGain) return;
    }
    if (this.ctx.state === 'closed') return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }

    const now = this.ctx.currentTime;
    if (!Number.isFinite(now)) return;

    try {
      switch (event.type) {
        case 'slide_drop':
          this.playSlideDrop(now, event.tier, event.clack);
          break;
        case 'spark_scrape':
          this.playSparkScrape(now, event.intensity);
          break;
        case 'hit_enemy':
          this.playHitEnemy(now, event.combo, event.titanium);
          break;
        case 'hit_boss':
          this.playHitBoss(now, event.dizzy);
          break;
        case 'gear_unlock':
          this.playGearUnlock(now, event.tier);
          break;
        case 'player_hurt':
          this.playPlayerHurt(now, event.stunned);
          break;
        case 'shockwave':
          this.playShockwave(now, event.big);
          break;
        case 'boss_intro':
          this.playBossIntro(now);
          break;
        case 'boss_stomp':
          this.playBossStomp(now);
          break;
        case 'boss_dizzy':
          this.playBossDizzy(now);
          break;
        case 'ally_recruit':
          this.playAllyRecruit(now);
          break;
        case 'victory':
          this.playVictory(now);
          break;
        case 'gameover':
          this.playGameOver(now);
          break;
        case 'ui_click':
          this.playUiClick(now);
          break;
      }
    } catch {
      // Never allow Web Audio scheduling edge cases to interrupt the game loop
    }
  }

  private playSlideDrop(now: number, tier: number, clack: boolean): void {
    // 1. Heavy knee-pad drop thump onto asphalt
    this.playTone(now, 'sine', 135, 38, 0.14, 0.36);

    // 2. Gritty UHMW polyethylene asphalt glide noise
    const glideDur = 0.24 + Math.min(tier, 6) * 0.018;
    const centerFreq = 950 + Math.min(tier, 6) * 180;
    this.playNoise(now + 0.015, glideDur, 'bandpass', centerFreq, 1.4, 0.22);

    // 3. Sharp metallic electrical-conduit CLACK-CLACK
    if (clack || tier >= 2) {
      this.playMetalClack(now + 0.012, 1950, 0.26);
      this.playMetalClack(now + 0.052, 2650, 0.2);
    }

    // 4. Ferrocerium / Magnesium spark crackle on higher tiers
    if (tier >= 4) {
      this.playNoise(now + 0.03, 0.2, 'highpass', 4800, 1.0, 0.16);
    }
  }

  private playMetalClack(startTime: number, freq: number, volume: number): void {
    if (!this.ctx || !this.masterGain) return;
    // Sharp metallic transient via narrow bandpass noise + high-Q ping
    this.playNoise(startTime, 0.035, 'bandpass', freq, 8.5, volume);
    this.playTone(startTime, 'triangle', freq * 1.12, freq * 0.85, 0.045, volume * 0.55);
  }

  private playSparkScrape(now: number, intensity: number): void {
    if (now - this.lastSparkAt < 0.055) return;
    this.lastSparkAt = now;
    const clamped = Math.max(0.15, Math.min(1.5, intensity));

    // High-frequency ferrocerium sizzle
    this.playNoise(now, 0.09, 'highpass', 5200, 1.2, 0.11 * clamped);
    // Micro spark crackle pops
    const popFreq = 2800 + Math.random() * 2400;
    this.playTone(now + 0.01, 'square', popFreq, popFreq * 0.5, 0.025, 0.055 * clamped);
  }

  private playHitEnemy(now: number, combo: number, titanium: boolean): void {
    const pitchMult = 1 + Math.min(combo, 12) * 0.065;

    // Punchy impact thump
    this.playTone(now, 'sine', 165 * pitchMult, 52, 0.11, 0.34);
    // Eerie scare sting
    this.playTone(
      now + 0.01,
      'sawtooth',
      260 * pitchMult,
      440 * pitchMult,
      0.09,
      0.13,
      1800,
    );

    if (titanium) {
      // Grade-5 titanium bright resonant ping
      this.playTone(now, 'triangle', 1480 * pitchMult, 1220 * pitchMult, 0.14, 0.15);
      this.playNoise(now, 0.08, 'highpass', 5400, 1.4, 0.12);
    }
  }

  private playHitBoss(now: number, dizzy: boolean): void {
    // Heavy sub slam
    this.playTone(now, 'sine', 120, 34, 0.18, 0.42);
    this.playNoise(now, 0.11, 'bandpass', 720, 1.5, 0.22);

    if (dizzy) {
      // Critical 2x damage metallic chime
      this.playTone(now, 'triangle', 880, 1320, 0.16, 0.2);
      this.playTone(now + 0.04, 'sine', 1320, 1760, 0.18, 0.14);
    }
  }

  private playGearUnlock(now: number, tier: number): void {
    const base = 330 + Math.min(tier, 6) * 42;
    this.playMetalClack(now, 2200, 0.2);
    this.playTone(now + 0.02, 'triangle', base, base * 1.25, 0.14, 0.2);
    this.playTone(now + 0.1, 'triangle', base * 1.25, base * 1.5, 0.16, 0.2);
    this.playTone(now + 0.18, 'sine', base * 1.5, base * 2.0, 0.26, 0.22);
    this.playNoise(now + 0.16, 0.2, 'highpass', 4600, 1.0, 0.12);
  }

  private playPlayerHurt(now: number, stunned: boolean): void {
    // Crunch + descending sting
    this.playTone(now, 'sawtooth', 190, 58, 0.22, 0.26, 900);
    this.playNoise(now, 0.14, 'bandpass', 420, 1.2, 0.24);

    if (stunned) {
      // R4+ Taser Warden electric zap
      this.playTone(now + 0.02, 'sawtooth', 620, 180, 0.28, 0.16, 2600);
      this.playTone(now + 0.06, 'square', 920, 290, 0.22, 0.11, 3200);
      this.playNoise(now + 0.02, 0.26, 'highpass', 3800, 2.2, 0.16);
    }
  }

  private playShockwave(now: number, big: boolean): void {
    const dur = big ? 0.42 : 0.28;
    const vol = big ? 0.38 : 0.26;
    // Sub boom
    this.playTone(now, 'sine', big ? 105 : 130, 28, dur, vol);
    // Resonant titanium metallic ring
    this.playTone(now, 'triangle', big ? 1180 : 1460, big ? 760 : 980, dur * 0.85, 0.18);
    this.playMetalClack(now, 2400, 0.24);
    this.playNoise(now + 0.01, dur * 0.7, 'bandpass', 1600, 1.1, 0.18);
  }

  private playBossIntro(now: number): void {
    // Deep ominous haunted horn swell + metallic scrape
    this.playTone(now, 'sawtooth', 65, 49, 0.95, 0.26, 420);
    this.playTone(now + 0.08, 'sawtooth', 97.5, 73.4, 0.88, 0.18, 560);
    this.playNoise(now + 0.15, 0.55, 'bandpass', 980, 2.4, 0.16);
  }

  private playBossStomp(now: number): void {
    this.playTone(now, 'sine', 96, 24, 0.34, 0.46);
    this.playNoise(now, 0.26, 'lowpass', 520, 1.0, 0.3);
  }

  private playBossDizzy(now: number): void {
    // Rim crash clang + wobbling dizzy chime
    this.playMetalClack(now, 1650, 0.32);
    this.playTone(now + 0.05, 'sine', 640, 480, 0.16, 0.18);
    this.playTone(now + 0.18, 'sine', 540, 410, 0.18, 0.16);
    this.playTone(now + 0.32, 'sine', 460, 360, 0.2, 0.14);
  }

  private playAllyRecruit(now: number): void {
    // Twin clack salute + triumphant triad
    this.playMetalClack(now, 2100, 0.22);
    this.playMetalClack(now + 0.07, 2500, 0.22);
    this.playTone(now + 0.12, 'triangle', 440, 440, 0.14, 0.18);
    this.playTone(now + 0.2, 'triangle', 554.37, 554.37, 0.14, 0.18);
    this.playTone(now + 0.28, 'triangle', 659.25, 659.25, 0.24, 0.2);
  }

  private playVictory(now: number): void {
    const notes = [392.0, 493.88, 587.33, 783.99];
    notes.forEach((freq, idx) => {
      this.playTone(now + idx * 0.085, 'triangle', freq, freq * 1.01, 0.28, 0.2);
    });
    this.playNoise(now + 0.24, 0.35, 'highpass', 4800, 1.0, 0.1);
  }

  private playGameOver(now: number): void {
    this.playTone(now, 'sawtooth', 180, 52, 0.65, 0.24, 520);
    this.playTone(now + 0.18, 'sine', 110, 36, 0.72, 0.28);
  }

  private playUiClick(now: number): void {
    this.playTone(now, 'triangle', 920, 540, 0.032, 0.14);
  }

  private playTone(
    startTime: number,
    type: OscillatorType,
    startFreq: number,
    endFreq: number,
    duration: number,
    volume: number,
    lowpassFreq?: number,
  ): void {
    if (!this.ctx || !this.masterGain) return;
    const safeStart = Math.max(0, startTime);
    const safeDur = Math.max(0.015, duration);
    const safeVol = Math.max(0.001, volume);
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, startFreq), safeStart);
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(20, endFreq),
      safeStart + safeDur,
    );

    gain.gain.setValueAtTime(0.0001, safeStart);
    gain.gain.linearRampToValueAtTime(safeVol, safeStart + Math.min(0.012, safeDur * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, safeStart + safeDur);

    if (lowpassFreq && lowpassFreq > 20) {
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(lowpassFreq, safeStart);
      osc.connect(filter);
      filter.connect(gain);
    } else {
      osc.connect(gain);
    }

    gain.connect(this.masterGain);
    osc.start(safeStart);
    osc.stop(safeStart + safeDur + 0.02);
  }

  private playNoise(
    startTime: number,
    duration: number,
    filterType: BiquadFilterType,
    freq: number,
    q: number,
    volume: number,
  ): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const safeStart = Math.max(0, startTime);
    const safeDur = Math.max(0.015, duration);
    const safeVol = Math.max(0.001, volume);

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(Math.max(20, freq), safeStart);
    filter.Q.setValueAtTime(Math.max(0.001, q), safeStart);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, safeStart);
    gain.gain.linearRampToValueAtTime(safeVol, safeStart + Math.min(0.01, safeDur * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, safeStart + safeDur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);

    const maxOffset = Math.max(0, this.noiseBuffer.duration - safeDur - 0.05);
    const offset = maxOffset > 0 ? Math.random() * maxOffset : 0;
    src.start(safeStart, offset, safeDur + 0.02);
  }

  private createNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  public dispose(): void {
    this.disposed = true;
    window.removeEventListener('pointerdown', this.boundUnlock);
    window.removeEventListener('keydown', this.boundUnlock);

    try {
      this.ambientOscA?.stop();
      this.ambientOscB?.stop();
      this.ambientLfo?.stop();
    } catch {
      // ignore if already stopped
    }
    this.ambientOscA = null;
    this.ambientOscB = null;
    this.ambientLfo = null;
    this.ambientGain = null;

    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.masterGain = null;
    this.noiseBuffer = null;
  }
}
