import type { AmbientSoundMode } from '../types/focus';

class AmbientSoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sourceNode: AudioBufferSourceNode | null = null;
  private lfoOsc: OscillatorNode | null = null;
  private currentMode: AmbientSoundMode = 'off';
  private volume = 0.35;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private buildPinkNoiseBuffer(ctx: AudioContext, seconds = 4): AudioBuffer {
    const bufferSize = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const output = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;

    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      output[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.06;
      b6 = white * 0.115926;
    }
    return buffer;
  }

  public start(mode: AmbientSoundMode, volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    if (mode === 'off') {
      this.stop();
      return;
    }

    if (this.currentMode === mode && this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume * 0.55, this.ctx.currentTime, 0.12);
      return;
    }

    this.stopNodesOnly();
    const ctx = this.ensureContext();
    if (!ctx) return;

    this.currentMode = mode;
    const buffer = this.buildPinkNoiseBuffer(ctx, 4);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    const master = ctx.createGain();
    master.gain.setValueAtTime(this.volume * 0.55, ctx.currentTime);

    if (mode === 'rain') {
      // Soft tropical canopy rainfall
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1100, ctx.currentTime);
      filter.Q.setValueAtTime(0.55, ctx.currentTime);
      src.connect(filter);
      filter.connect(master);
    } else if (mode === 'ocean') {
      // Gentle lagoon surf swells using slow 0.11 Hz LFO
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(480, ctx.currentTime);
      filter.Q.setValueAtTime(0.7, ctx.currentTime);

      const waveGain = ctx.createGain();
      waveGain.gain.setValueAtTime(0.62, ctx.currentTime);

      const lfo = ctx.createOscillator();
      const lfoDepth = ctx.createGain();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(0.11, ctx.currentTime);
      lfoDepth.gain.setValueAtTime(0.32, ctx.currentTime);
      lfo.connect(lfoDepth);
      lfoDepth.connect(waveGain.gain);
      lfo.start();
      this.lfoOsc = lfo;

      src.connect(filter);
      filter.connect(waveGain);
      waveGain.connect(master);
    } else {
      // Night jungle breeze: deep warm low-pass wind
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(320, ctx.currentTime);
      filter.Q.setValueAtTime(0.9, ctx.currentTime);

      const lfo = ctx.createOscillator();
      const lfoDepth = ctx.createGain();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(0.08, ctx.currentTime);
      lfoDepth.gain.setValueAtTime(140, ctx.currentTime);
      lfo.connect(lfoDepth);
      lfoDepth.connect(filter.frequency);
      lfo.start();
      this.lfoOsc = lfo;

      src.connect(filter);
      filter.connect(master);
    }

    master.connect(ctx.destination);
    src.start();
    this.sourceNode = src;
    this.masterGain = master;
  }

  public setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume * 0.55, this.ctx.currentTime, 0.1);
    }
  }

  private stopNodesOnly(): void {
    try {
      this.sourceNode?.stop();
      this.sourceNode?.disconnect();
    } catch {
      // Ignore already stopped
    }
    try {
      this.lfoOsc?.stop();
      this.lfoOsc?.disconnect();
    } catch {
      // Ignore already stopped
    }
    try {
      this.masterGain?.disconnect();
    } catch {
      // Ignore
    }
    this.sourceNode = null;
    this.lfoOsc = null;
    this.masterGain = null;
  }

  public stop(): void {
    this.currentMode = 'off';
    this.stopNodesOnly();
  }
}

export const ambientSound = new AmbientSoundEngine();
