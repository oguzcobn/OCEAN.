import { AudioSettings, SeaStateParameters } from './types';

/**
 * 100% Procedural Web Audio Environmental Soundscape for Zen Ocean Cruising:
 * - Layered ocean swell wash (brown noise + slow period-synced filter modulation)
 * - Breaking wave crest hiss & surf (bandpass pink noise scaled by wind/Hs)
 * - Atmospheric wind breeze (resonant bandpass noise)
 * - Rain patter (highpass crisp droplets)
 * - Underwater muffled deep acoustic resonance
 * - Soft, tranquil 4-stroke outboard purr scaled subtly by Zodiac throttle
 * Strictly waits for explicit user gesture before initializing AudioContext.
 */
export class AudioSystem {
  public settings: AudioSettings = {
    enabled: false,
    muted: false,
    volume: 0.6,
  };

  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;

  private waveGain: GainNode | null = null;
  private waveFilter: BiquadFilterNode | null = null;
  private breakGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;
  private underwaterGain: GainNode | null = null;
  private underwaterFilter: BiquadFilterNode | null = null;

  // Soft 4-stroke outboard hum (kept very gentle and warm for Zen cruising)
  private motorOscMain: OscillatorNode | null = null;
  private motorOscSub: OscillatorNode | null = null;
  private motorFilter: BiquadFilterNode | null = null;
  private motorGain: GainNode | null = null;

  private sources: AudioBufferSourceNode[] = [];
  private waveLfoPhase = 0;

  private createNoiseBuffer(ctx: AudioContext, seconds: number, color: 'white' | 'pink' | 'brown'): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      let lastBrown = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        if (color === 'white') {
          data[i] = white * 0.5;
        } else if (color === 'pink') {
          b0 = 0.99886 * b0 + white * 0.0555179;
          b1 = 0.99332 * b1 + white * 0.0750759;
          b2 = 0.96900 * b2 + white * 0.1538520;
          b3 = 0.86650 * b3 + white * 0.3104856;
          b4 = 0.55000 * b4 + white * 0.5329522;
          b5 = -0.7616 * b5 - white * 0.0168980;
          data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.07;
          b6 = white * 0.115926;
        } else {
          lastBrown = (lastBrown + 0.02 * white) / 1.02;
          data[i] = lastBrown * 2.4;
        }
      }
    }
    return buffer;
  }

  public async enable(): Promise<boolean> {
    try {
      if (!this.ctx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return false;
        const ctx = new AudioCtx();
        this.ctx = ctx;

        this.masterGain = ctx.createGain();
        this.masterGain.gain.value = this.settings.muted ? 0 : this.settings.volume;
        this.masterGain.connect(ctx.destination);

        const brownBuf = this.createNoiseBuffer(ctx, 6, 'brown');
        const pinkBuf = this.createNoiseBuffer(ctx, 5, 'pink');
        const whiteBuf = this.createNoiseBuffer(ctx, 4, 'white');

        const makeLoop = (buf: AudioBuffer): AudioBufferSourceNode => {
          const src = ctx.createBufferSource();
          src.buffer = buf;
          src.loop = true;
          this.sources.push(src);
          return src;
        };

        // 1. Gentle ocean swell wash
        const waveSrc = makeLoop(brownBuf);
        this.waveFilter = ctx.createBiquadFilter();
        this.waveFilter.type = 'lowpass';
        this.waveFilter.frequency.value = 320;
        this.waveGain = ctx.createGain();
        this.waveGain.gain.value = 0.001;
        waveSrc.connect(this.waveFilter).connect(this.waveGain).connect(this.masterGain);

        // 2. Breaking wave foam hiss
        const breakSrc = makeLoop(pinkBuf);
        const breakFilter = ctx.createBiquadFilter();
        breakFilter.type = 'bandpass';
        breakFilter.frequency.value = 1150;
        breakFilter.Q.value = 0.7;
        this.breakGain = ctx.createGain();
        this.breakGain.gain.value = 0.001;
        breakSrc.connect(breakFilter).connect(this.breakGain).connect(this.masterGain);

        // 3. Wind breeze
        const windSrc = makeLoop(pinkBuf);
        this.windFilter = ctx.createBiquadFilter();
        this.windFilter.type = 'bandpass';
        this.windFilter.frequency.value = 420;
        this.windFilter.Q.value = 2.4;
        this.windGain = ctx.createGain();
        this.windGain.gain.value = 0.001;
        windSrc.connect(this.windFilter).connect(this.windGain).connect(this.masterGain);

        // 4. Rain patter
        const rainSrc = makeLoop(whiteBuf);
        const rainFilter = ctx.createBiquadFilter();
        rainFilter.type = 'highpass';
        rainFilter.frequency.value = 2200;
        this.rainGain = ctx.createGain();
        this.rainGain.gain.value = 0.001;
        rainSrc.connect(rainFilter).connect(this.rainGain).connect(this.masterGain);

        // 5. Underwater muffled deep ambience
        const underSrc = makeLoop(brownBuf);
        this.underwaterFilter = ctx.createBiquadFilter();
        this.underwaterFilter.type = 'lowpass';
        this.underwaterFilter.frequency.value = 165;
        this.underwaterFilter.Q.value = 1.6;
        this.underwaterGain = ctx.createGain();
        this.underwaterGain.gain.value = 0.001;
        underSrc.connect(this.underwaterFilter).connect(this.underwaterGain).connect(this.masterGain);

        // 6. Soft warm 4-stroke Zodiac outboard motor purr
        this.motorFilter = ctx.createBiquadFilter();
        this.motorFilter.type = 'lowpass';
        this.motorFilter.frequency.value = 140;
        this.motorGain = ctx.createGain();
        this.motorGain.gain.value = 0.0001;
        this.motorFilter.connect(this.motorGain).connect(this.masterGain);

        this.motorOscMain = ctx.createOscillator();
        this.motorOscMain.type = 'triangle';
        this.motorOscMain.frequency.value = 54;
        this.motorOscMain.connect(this.motorFilter);

        this.motorOscSub = ctx.createOscillator();
        this.motorOscSub.type = 'sine';
        this.motorOscSub.frequency.value = 27;
        this.motorOscSub.connect(this.motorFilter);

        this.sources.forEach((s) => s.start());
        this.motorOscMain.start();
        this.motorOscSub.start();
      }

      if (this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }
      this.settings.enabled = true;
      this.settings.muted = false;
      this.applyMasterGain();
      return true;
    } catch {
      return false;
    }
  }

  public setMuted(muted: boolean): void {
    this.settings.muted = muted;
    this.applyMasterGain();
  }

  public setVolume(volume: number): void {
    this.settings.volume = Math.max(0, Math.min(1, volume));
    this.applyMasterGain();
  }

  private applyMasterGain(): void {
    if (!this.ctx || !this.masterGain) return;
    const target = this.settings.enabled && !this.settings.muted ? this.settings.volume : 0;
    this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.08);
  }

  public update(
    dt: number,
    params: SeaStateParameters,
    cameraAltitude: number,
    isUnderwater: boolean,
    motorThrottle = 0,
    cameraToBoatDist = 10
  ): void {
    if (!this.ctx || !this.settings.enabled || this.settings.muted) return;

    const now = this.ctx.currentTime;
    const period = Math.max(2.5, params.peakWavePeriod);
    this.waveLfoPhase += (dt * Math.PI * 2) / period;
    const waveSurge = 0.5 + 0.5 * Math.sin(this.waveLfoPhase);

    const altAtten = isUnderwater ? 0.0 : 1.0 / (1.0 + Math.max(0, cameraAltitude - 2.0) * 0.045);
    const windNorm = Math.min(1.0, params.windSpeed / 26.0);
    const waveEnergy = Math.min(1.0, params.significantWaveHeight / 4.5);

    if (this.waveGain && this.waveFilter) {
      const targetWave = (0.14 + waveEnergy * 0.36 + waveSurge * 0.14) * altAtten;
      this.waveGain.gain.setTargetAtTime(targetWave, now, 0.12);
      this.waveFilter.frequency.setTargetAtTime(220 + waveSurge * 280 + windNorm * 320, now, 0.12);
    }

    if (this.breakGain) {
      const foamActivity = Math.max(0, (params.windSpeed - 3.5) / 20.0) * params.foamIntensity;
      const targetBreak = Math.min(0.45, foamActivity * (0.35 + 0.65 * waveSurge)) * altAtten;
      this.breakGain.gain.setTargetAtTime(targetBreak, now, 0.14);
    }

    if (this.windGain && this.windFilter) {
      const targetWind = isUnderwater ? 0.0 : Math.min(0.42, Math.pow(windNorm, 1.45) * 0.48);
      this.windGain.gain.setTargetAtTime(targetWind, now, 0.14);
      this.windFilter.frequency.setTargetAtTime(
        260 + windNorm * 880 + Math.sin(this.waveLfoPhase * 0.4) * 90,
        now,
        0.15
      );
    }

    if (this.rainGain) {
      const targetRain = isUnderwater ? 0.0 : params.rainIntensity * 0.34;
      this.rainGain.gain.setTargetAtTime(targetRain, now, 0.12);
    }

    if (this.underwaterGain && this.underwaterFilter) {
      const targetUnder = isUnderwater ? 0.42 + waveEnergy * 0.18 : 0.0;
      this.underwaterGain.gain.setTargetAtTime(targetUnder, now, 0.1);
      this.underwaterFilter.frequency.setTargetAtTime(140 + waveSurge * 70, now, 0.15);
    }

    // Gentle outboard motor hum (quiet idle when drifting, warm low purr while gliding)
    if (this.motorGain && this.motorFilter && this.motorOscMain && this.motorOscSub) {
      const absThr = Math.min(1, Math.abs(motorThrottle));
      const distAtten = 1.0 / (1.0 + Math.max(0, cameraToBoatDist - 5) * 0.08);
      const targetGain = isUnderwater
        ? absThr * 0.018 * distAtten
        : absThr > 0.03
          ? (0.018 + absThr * 0.042) * distAtten
          : 0.0001;
      const baseFreq = 46 + absThr * 52;
      this.motorGain.gain.setTargetAtTime(targetGain, now, 0.15);
      this.motorOscMain.frequency.setTargetAtTime(baseFreq, now, 0.12);
      this.motorOscSub.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.12);
      this.motorFilter.frequency.setTargetAtTime(isUnderwater ? 95 : 120 + absThr * 160, now, 0.12);
    }
  }

  /** Short filtered noise burst for physical hull bow splashes */
  public playSplash(intensity = 0.6): void {
    if (!this.ctx || !this.masterGain || !this.settings.enabled || this.settings.muted) return;
    const now = this.ctx.currentTime;
    const dur = 0.26 + Math.min(0.4, intensity * 0.32);
    const buf = this.createNoiseBuffer(this.ctx, dur, 'pink');
    const src = this.ctx.createBufferSource();
    src.buffer = buf;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(920 + intensity * 650, now);
    filter.frequency.exponentialRampToValueAtTime(340, now + dur);
    filter.Q.value = 0.9;

    const gain = this.ctx.createGain();
    const peak = Math.min(0.26, 0.07 + intensity * 0.18);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + dur);

    src.connect(filter).connect(gain).connect(this.masterGain);
    src.start(now);
    src.stop(now + dur + 0.02);
  }

  public dispose(): void {
    this.sources.forEach((s) => {
      try {
        s.stop();
        s.disconnect();
      } catch {
        // Ignore already stopped source
      }
    });
    this.sources.length = 0;
    try {
      this.motorOscMain?.stop();
      this.motorOscMain?.disconnect();
      this.motorOscSub?.stop();
      this.motorOscSub?.disconnect();
    } catch {
      // Ignore
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
