// Procedural Web Audio API sound effects engine — zero external audio dependencies
import { VoiceTauntId } from '../types/game';

class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted: boolean = false;

  constructor() {
    if (typeof window !== 'undefined') {
      try {
        this.muted = localStorage.getItem('majlis_sound_muted') === 'true';
      } catch {
        this.muted = false;
      }
    }
  }

  private getContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    try {
      localStorage.setItem('majlis_sound_muted', String(muted));
    } catch {
      // ignore storage errors
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    if (!this.muted) this.uiClick();
    return this.muted;
  }

  public uiClick(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(640, now);
    osc.frequency.exponentialRampToValueAtTime(320, now + 0.045);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  public diceRattle(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const offsets = [0, 0.06, 0.13, 0.21, 0.30, 0.40];
    offsets.forEach((offset, idx) => {
      const t = ctx.currentTime + offset;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const baseFreq = 260 + ((idx * 73) % 190);
      osc.frequency.setValueAtTime(baseFreq, t);
      osc.frequency.exponentialRampToValueAtTime(90, t + 0.045);
      gain.gain.setValueAtTime(0.14 - idx * 0.015, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.055);
    });
  }

  public woodClack(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(380, now);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.065);
    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.075);
  }

  public dominoClack(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Crisp ivory tile double tap
    [0, 0.032].forEach((offset, i) => {
      const t = now + offset;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(i === 0 ? 1150 : 880, t);
      osc.frequency.exponentialRampToValueAtTime(220, t + 0.04);
      gain.gain.setValueAtTime(0.18, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.05);
    });
  }

  public poolCueStrike(power = 0.7): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(420 + power * 260, now);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.08);
    gain.gain.setValueAtTime(Math.min(0.32, 0.1 + power * 0.22), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  public poolBallHit(intensity = 0.6): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const vol = Math.max(0.03, Math.min(0.28, intensity * 0.25));
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1650 + intensity * 450, now);
    osc.frequency.exponentialRampToValueAtTime(480, now + 0.035);
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.045);
  }

  public poolPocket(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(70, now + 0.16);
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  public chessTap(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.055);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  public chessCapture(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(260, now);
    osc.frequency.exponentialRampToValueAtTime(75, now + 0.09);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  public ludoHop(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(680, now + 0.055);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  public ludoCapture(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [520, 320, 180].forEach((freq, i) => {
      const t = now + i * 0.05;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.18, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.075);
    });
  }

  public foulBuzz(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.linearRampToValueAtTime(115, now + 0.22);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  public winFanfare(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      const t = ctx.currentTime + idx * 0.11;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.18, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.38);
    });
  }

  public cardFlick(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bufSize = Math.floor(ctx.sampleRate * 0.055);
    const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufSize * 0.35));
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2100, now);
    filter.Q.setValueAtTime(1.4, now);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
  }

  public cardSlap(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(75, now + 0.08);
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  public playVoiceTaunt(tauntId: VoiceTauntId): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    if (tauntId === 'laugh') {
      // Wicked sneaky villainous laugh cadence: ha-ha-ha-haaa
      const syllables = [
        { offset: 0.0, f0: 290, f1: 235, dur: 0.11 },
        { offset: 0.14, f0: 270, f1: 215, dur: 0.11 },
        { offset: 0.28, f0: 250, f1: 195, dur: 0.11 },
        { offset: 0.43, f0: 225, f1: 165, dur: 0.18 },
        { offset: 0.64, f0: 200, f1: 145, dur: 0.22 },
      ];
      syllables.forEach((s) => {
        const t = now + s.offset;
        const osc = ctx.createOscillator();
        const mod = ctx.createOscillator();
        const modGain = ctx.createGain();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();

        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(s.f0, t);
        osc.frequency.exponentialRampToValueAtTime(s.f1, t + s.dur);

        mod.type = 'sine';
        mod.frequency.setValueAtTime(16, t);
        modGain.gain.setValueAtTime(14, t);
        mod.connect(modGain);
        modGain.connect(osc.frequency);

        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(920, t);
        filter.Q.setValueAtTime(2.6, t);

        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.24, t + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.001, t + s.dur);

        osc.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        mod.start(t);
        osc.stop(t + s.dur + 0.02);
        mod.stop(t + s.dur + 0.02);
      });
      return;
    }

    if (tauntId === 'angry') {
      // Deep growling angry outburst + impact slam thud
      const growl = ctx.createOscillator();
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      const lp = ctx.createBiquadFilter();
      const growlGain = ctx.createGain();

      growl.type = 'sawtooth';
      growl.frequency.setValueAtTime(135, now);
      growl.frequency.linearRampToValueAtTime(88, now + 0.42);
      lfo.type = 'square';
      lfo.frequency.setValueAtTime(28, now);
      lfoGain.gain.setValueAtTime(22, now);
      lfo.connect(lfoGain);
      lfoGain.connect(growl.frequency);

      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(520, now);

      growlGain.gain.setValueAtTime(0.01, now);
      growlGain.gain.linearRampToValueAtTime(0.26, now + 0.05);
      growlGain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);

      growl.connect(lp);
      lp.connect(growlGain);
      growlGain.connect(ctx.destination);
      growl.start(now);
      lfo.start(now);
      growl.stop(now + 0.47);
      lfo.stop(now + 0.47);

      // Impact slam
      const slam = ctx.createOscillator();
      const slamGain = ctx.createGain();
      const slamT = now + 0.36;
      slam.type = 'sine';
      slam.frequency.setValueAtTime(120, slamT);
      slam.frequency.exponentialRampToValueAtTime(38, slamT + 0.24);
      slamGain.gain.setValueAtTime(0.36, slamT);
      slamGain.gain.exponentialRampToValueAtTime(0.001, slamT + 0.26);
      slam.connect(slamGain);
      slamGain.connect(ctx.destination);
      slam.start(slamT);
      slam.stop(slamT + 0.28);
      return;
    }

    if (tauntId === 'tease') {
      // Playful melodic teasing horn/vocal cadence ("na-na-na-naa-na!")
      const notes = [
        { offset: 0.0, freq: 587.33, dur: 0.13 },
        { offset: 0.15, freq: 587.33, dur: 0.13 },
        { offset: 0.3, freq: 493.88, dur: 0.14 },
        { offset: 0.46, freq: 659.25, dur: 0.14 },
        { offset: 0.62, freq: 587.33, dur: 0.26 },
        { offset: 0.9, freq: 493.88, dur: 0.28 },
      ];
      notes.forEach((n) => {
        const t = now + n.offset;
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(n.freq, t);
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(1350, t);
        filter.Q.setValueAtTime(2.0, t);
        gain.gain.setValueAtTime(0.01, t);
        gain.gain.linearRampToValueAtTime(0.2, t + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, t + n.dur);
        osc.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + n.dur + 0.02);
      });
      return;
    }

    if (tauntId === 'clap') {
      // Slow sarcastic rhythmic clapping burst
      const claps = [0.0, 0.34, 0.68, 0.92, 1.08];
      claps.forEach((offset) => {
        const t = now + offset;
        const len = Math.floor(ctx.sampleRate * 0.11);
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i++) {
          data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.22));
        }
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(1550, t);
        bp.Q.setValueAtTime(1.1, t);
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.3, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
        src.connect(bp);
        bp.connect(gain);
        gain.connect(ctx.destination);
        src.start(t);
      });
      return;
    }

    if (tauntId === 'shock') {
      // Dramatic shock suspense diminished chord sting
      const chord = [261.63, 311.13, 369.99, 440.0];
      chord.forEach((freq) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq * 0.98, now);
        osc.frequency.exponentialRampToValueAtTime(freq, now + 0.06);
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(2400, now);
        lp.frequency.exponentialRampToValueAtTime(620, now + 0.72);
        gain.gain.setValueAtTime(0.01, now);
        gain.gain.linearRampToValueAtTime(0.11, now + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.75);
        osc.connect(lp);
        lp.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.78);
      });
    }
  }
}

export const soundEngine = new SoundEngine();
