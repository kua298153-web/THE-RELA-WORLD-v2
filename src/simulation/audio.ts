import type { WeatherType } from '../types/world';

/**
 * Procedural Web Audio foley & ambient soundscape synthesizer (zero external MP3s).
 */
export class WildernessAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private muted = false;
  private masterVol = 0.75;
  private ambientVol = 0.65;
  private sfxVol = 0.85;
  private initialized = false;

  public unlock(): void {
    if (this.initialized) {
      if (this.ctx?.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.ambientGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();
      this.ambientGain.connect(this.masterGain);
      this.sfxGain.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      // Filtered white noise buffer for continuous wind & rain
      const bufSize = this.ctx.sampleRate * 2;
      const noiseBuf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;

      const windSrc = this.ctx.createBufferSource();
      windSrc.buffer = noiseBuf;
      windSrc.loop = true;
      const windFilter = this.ctx.createBiquadFilter();
      windFilter.type = 'lowpass';
      windFilter.frequency.value = 340;
      this.windGain = this.ctx.createGain();
      this.windGain.gain.value = 0.06;
      windSrc.connect(windFilter).connect(this.windGain).connect(this.ambientGain);
      windSrc.start();

      const rainSrc = this.ctx.createBufferSource();
      rainSrc.buffer = noiseBuf;
      rainSrc.loop = true;
      const rainFilter = this.ctx.createBiquadFilter();
      rainFilter.type = 'bandpass';
      rainFilter.frequency.value = 1850;
      rainFilter.Q.value = 0.6;
      this.rainGain = this.ctx.createGain();
      this.rainGain.gain.value = 0.0;
      rainSrc.connect(rainFilter).connect(this.rainGain).connect(this.ambientGain);
      rainSrc.start();

      this.initialized = true;
      this.applyVolumes();
    } catch {
      // Headless or blocked audio context safely ignored
    }
  }

  public setVolumes(master: number, ambient: number, sfx: number, muted: boolean): void {
    this.masterVol = master;
    this.ambientVol = ambient;
    this.sfxVol = sfx;
    this.muted = muted;
    this.applyVolumes();
  }

  private applyVolumes(): void {
    if (!this.masterGain || !this.ambientGain || !this.sfxGain) return;
    this.masterGain.gain.value = this.muted ? 0 : this.masterVol;
    this.ambientGain.gain.value = this.ambientVol;
    this.sfxGain.gain.value = this.sfxVol;
  }

  public updateAtmosphere(weather: WeatherType, waterfallDist: number): void {
    if (!this.windGain || !this.rainGain || !this.ctx) return;
    const t = this.ctx.currentTime;
    const fallsBonus = Math.max(0, 1 - waterfallDist / 38) * 0.14;
    this.windGain.gain.setTargetAtTime(weather === 'storm' ? 0.2 : 0.055 + fallsBonus, t, 0.2);
    this.rainGain.gain.setTargetAtTime(
      weather === 'storm' ? 0.22 : weather === 'rain' ? 0.12 : 0,
      t,
      0.25
    );
  }

  public playFootstep(surface: 'grass' | 'stone' | 'water', isHeavy = false): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = surface === 'water' ? 'sine' : 'triangle';
    const base = surface === 'stone' ? 160 : surface === 'water' ? 320 : 95;
    osc.frequency.setValueAtTime(base * (isHeavy ? 1.15 : 0.94), this.ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(42, this.ctx.currentTime + 0.09);
    g.gain.setValueAtTime(isHeavy ? 0.18 : 0.09, this.ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.1);
    osc.connect(g).connect(this.sfxGain);
    osc.start();
    osc.stop(this.ctx.currentTime + 0.11);
  }

  public playSplash(skipIndex = 0): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(280 + skipIndex * 90, t);
    osc.frequency.exponentialRampToValueAtTime(95, t + 0.18);
    g.gain.setValueAtTime(0.16, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    osc.connect(g).connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.21);
  }

  public playChime(freq = 523.25, duration = 0.55): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.5, t + duration * 0.4);
    g.gain.setValueAtTime(0.14, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);
    osc.connect(g).connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  public playAuroraFanfare(): void {
    const notes = [261.63, 329.63, 392.0, 523.25, 659.25];
    notes.forEach((f, idx) => {
      window.setTimeout(() => this.playChime(f, 1.1), idx * 180);
    });
  }

  public playBuildSound(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(140, t);
    osc.frequency.exponentialRampToValueAtTime(62, t + 0.14);
    g.gain.setValueAtTime(0.22, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    osc.connect(g).connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.17);
  }

  public playThunder(): void {
    if (!this.ctx || !this.ambientGain || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(52, t);
    osc.frequency.exponentialRampToValueAtTime(28, t + 1.8);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 110;
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.18, t + 0.12);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.9);
    osc.connect(filter).connect(g).connect(this.ambientGain);
    osc.start(t);
    osc.stop(t + 1.95);
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
