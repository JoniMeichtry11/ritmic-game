import { JudgmentRating } from './types';

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private isPlaying = false;
  private playbackStartTime = 0;
  private schedulerTimer: any = null;
  private audioTickTimer: any = null;

  public readonly bpm = 120;
  public readonly beatDuration = 60 / this.bpm; // 0.5s at 120bpm
  private readonly sixteenthDuration = this.beatDuration / 4; // 0.125s

  private nextNoteTime = 0;
  private currentSixteenth = 0;
  private noiseBuffer: AudioBuffer | null = null;

  // 32 measures * 16 sixteenths = 512 sixteenths (64 seconds total)
  private readonly totalSixteenths = 512;

  // Callback for game sync
  private onBeatCallback: ((beat: number, time: number) => void) | null = null;
  private onSongEndCallback: (() => void) | null = null;

  constructor() {}

  public async initialize(): Promise<void> {
    if (this.ctx) return;
    
    // Create audio context
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    this.ctx = new AudioContextClass();
    
    // Generate white noise buffer for hi-hats and snares
    const sampleRate = this.ctx.sampleRate;
    const bufferSize = sampleRate * 1.0; // 1 second buffer
    this.noiseBuffer = this.ctx.createBuffer(1, bufferSize, sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
  }

  public setCallbacks(
    onBeat: (beat: number, time: number) => void,
    onSongEnd: () => void
  ): void {
    this.onBeatCallback = onBeat;
    this.onSongEndCallback = onSongEnd;
  }

  public start(): void {
    if (!this.ctx || this.isPlaying) return;

    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }

    this.isPlaying = true;
    this.playbackStartTime = this.ctx.currentTime + 0.1; // small offset to start smoothly
    this.nextNoteTime = this.playbackStartTime;
    this.currentSixteenth = 0;

    // Start scheduling loop
    this.schedulerTimer = setInterval(() => this.schedulerLoop(), 25);
    
    // Start audio tick timer to trigger beats for visuals
    let lastCheckedBeat = -1;
    this.audioTickTimer = setInterval(() => {
      if (!this.ctx || !this.isPlaying) return;
      const curTime = this.getCurrentTime();
      const curBeat = curTime / this.beatDuration;
      const roundedBeat = Math.floor(curBeat * 4) / 4; // Check 16th notes precision
      
      if (roundedBeat > lastCheckedBeat && this.onBeatCallback) {
        lastCheckedBeat = roundedBeat;
        this.onBeatCallback(roundedBeat, curTime);
      }
    }, 16);
  }

  public stop(): void {
    this.isPlaying = false;
    if (this.schedulerTimer) {
      clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    if (this.audioTickTimer) {
      clearInterval(this.audioTickTimer);
      this.audioTickTimer = null;
    }
  }

  public getCurrentTime(): number {
    if (!this.ctx || !this.isPlaying) return 0;
    return Math.max(0, this.ctx.currentTime - this.playbackStartTime);
  }

  public getProgress(): number {
    const totalTime = (this.totalSixteenths * this.sixteenthDuration);
    return Math.min(1.0, this.getCurrentTime() / totalTime);
  }

  private schedulerLoop(): void {
    if (!this.ctx) return;

    // Schedule audio up to 100ms in advance
    const scheduleAheadTime = 0.1;
    while (this.nextNoteTime < this.ctx.currentTime + scheduleAheadTime) {
      if (this.currentSixteenth >= this.totalSixteenths) {
        this.stop();
        if (this.onSongEndCallback) {
          this.onSongEndCallback();
        }
        break;
      }
      this.scheduleAudio(this.currentSixteenth, this.nextNoteTime);
      this.nextNoteTime += this.sixteenthDuration;
      this.currentSixteenth++;
    }
  }

  private scheduleAudio(step: number, time: number): void {
    const measure = Math.floor(step / 16);
    const stepInMeasure = step % 16;

    // Drum beat pattern (4/4 time signature)
    const isQuarter = stepInMeasure % 4 === 0;
    const isOffbeat8th = stepInMeasure % 4 === 2;

    // Intro vs Drop vs Outro
    const isIntro = measure < 8;
    const isDrop = measure >= 8 && measure < 24;
    const isOutro = measure >= 24;

    // 1. Kick Drum (on beats 1, 2, 3, 4)
    if (isQuarter && !isOutro) {
      this.synthesizeKick(time);
    }
    
    // Snare Drum (on beats 2 and 4 during drop)
    if (isDrop && (stepInMeasure === 4 || stepInMeasure === 12)) {
      this.synthesizeSnare(time);
    }

    // Hi-Hats (offbeats for drive during drop)
    if (isDrop && isOffbeat8th) {
      this.synthesizeHiHat(time);
    }

    // Chord Progression (1 chord per 2 measures / 32 sixteenths)
    // Am (0-31), F (32-63), C (64-95), G (96-127) - loops every 8 measures
    const progMeasure = measure % 8;
    let chordFrequencies: number[] = [];
    let bassFrequency = 110.0; // A2

    if (progMeasure < 2) {
      chordFrequencies = [220.0, 261.63, 329.63]; // Am (A3, C4, E4)
      bassFrequency = 55.0; // A1
    } else if (progMeasure < 4) {
      chordFrequencies = [174.61, 220.0, 261.63]; // F (F3, A3, C4)
      bassFrequency = 43.65; // F1
    } else if (progMeasure < 6) {
      chordFrequencies = [130.81, 164.81, 196.00]; // C (C3, E3, G3)
      bassFrequency = 65.41; // C2
    } else {
      chordFrequencies = [196.00, 246.94, 293.66]; // G (G3, B3, D4)
      bassFrequency = 49.00; // G1
    }

    // Play chord pad on the downbeat of its change (every 32 sixteenths)
    if (step % 32 === 0) {
      this.synthesizePad(time, chordFrequencies, this.beatDuration * 8 * 0.95);
    }

    // Play bassline (pumping offbeat 8ths during intro/drop)
    if (!isOutro) {
      const isBassStep = isOffbeat8th || (isIntro && isQuarter);
      if (isBassStep) {
        this.synthesizeBass(time, bassFrequency, this.sixteenthDuration * 1.5);
      }
    }
  }

  // Kick synth
  private synthesizeKick(time: number): void {
    if (!this.ctx) return;
    
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    
    // Fast pitch sweep from 150Hz to 40Hz
    osc.frequency.setValueAtTime(150, time);
    osc.frequency.exponentialRampToValueAtTime(0.01, time + 0.12);
    
    // Fast volume envelope
    gain.gain.setValueAtTime(1.0, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.15);
    
    osc.start(time);
    osc.stop(time + 0.16);
  }

  // Snare synth
  private synthesizeSnare(time: number): void {
    if (!this.ctx || !this.noiseBuffer) return;

    // Snare tone component (sine wave around 180Hz)
    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(180, time);
    osc.frequency.exponentialRampToValueAtTime(100, time + 0.1);
    
    oscGain.gain.setValueAtTime(0.5, time);
    oscGain.gain.exponentialRampToValueAtTime(0.001, time + 0.08);
    
    osc.connect(oscGain);
    oscGain.connect(this.ctx.destination);

    // Snare noise component (filtered white noise)
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1000, time);
    
    const noiseGain = this.ctx.createGain();
    noiseGain.gain.setValueAtTime(0.7, time);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, time + 0.18);
    
    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(this.ctx.destination);
    
    osc.start(time);
    noise.start(time);
    osc.stop(time + 0.1);
    noise.stop(time + 0.2);
  }

  // Hi-Hat synth
  private synthesizeHiHat(time: number): void {
    if (!this.ctx || !this.noiseBuffer) return;

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(8000, time);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.15, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.04);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);

    noise.start(time);
    noise.stop(time + 0.05);
  }

  // Bass Synth
  private synthesizeBass(time: number, freq: number, duration: number): void {
    if (!this.ctx) return;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, time);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(300, time);

    gain.gain.setValueAtTime(0.25, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + duration);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);

    osc.start(time);
    osc.stop(time + duration);
  }

  // Synth Pad (for background chords)
  private synthesizePad(time: number, freqs: number[], duration: number): void {
    if (!this.ctx) return;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    // Warm filter sweep
    filter.frequency.setValueAtTime(400, time);
    filter.frequency.exponentialRampToValueAtTime(1200, time + duration * 0.4);
    filter.frequency.exponentialRampToValueAtTime(350, time + duration);
    filter.Q.setValueAtTime(2.0, time);

    const masterGain = this.ctx.createGain();
    masterGain.gain.setValueAtTime(0.0, time);
    masterGain.gain.linearRampToValueAtTime(0.12, time + 0.2); // soft attack
    masterGain.gain.exponentialRampToValueAtTime(0.001, time + duration);

    filter.connect(masterGain);
    masterGain.connect(this.ctx.destination);

    const oscs: OscillatorNode[] = [];

    freqs.forEach((freq, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      
      // Slight detune for fat chorus effect
      const detune = idx === 0 ? -5 : idx === 2 ? 5 : 0;
      osc.frequency.setValueAtTime(freq, time);
      osc.detune.setValueAtTime(detune, time);
      
      osc.connect(filter);
      osc.start(time);
      oscs.push(osc);
    });

    oscs.forEach(osc => osc.stop(time + duration));
  }

  // Play a dynamic hit feedback SFX immediately when key is tapped
  public playHitSFX(rating: JudgmentRating | 'MISS'): void {
    if (!this.ctx) return;

    // Make sure context is active
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }

    const time = this.ctx.currentTime;
    
    if (rating === 'PERFECT') {
      // High-pitched crystal bell sound
      const osc1 = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(880, time); // A5
      osc1.frequency.exponentialRampToValueAtTime(1200, time + 0.08);

      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(1760, time); // A6 (harmonics)

      gain.gain.setValueAtTime(0.15, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.15);

      osc1.connect(gain);
      osc2.connect(gain);
      gain.connect(this.ctx.destination);

      osc1.start(time);
      osc2.start(time);
      osc1.stop(time + 0.16);
      osc2.stop(time + 0.16);
    } else if (rating === 'GREAT') {
      // Nice upbeat chirp
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, time); // E5
      osc.frequency.exponentialRampToValueAtTime(880, time + 0.06);

      gain.gain.setValueAtTime(0.12, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.1);

      osc.connect(gain);
      gain.connect(this.ctx.destination);

      osc.start(time);
      osc.stop(time + 0.11);
    } else if (rating === 'GOOD') {
      // Basic blip
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(440, time); // A4

      gain.gain.setValueAtTime(0.1, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.08);

      osc.connect(gain);
      gain.connect(this.ctx.destination);

      osc.start(time);
      osc.stop(time + 0.09);
    } else if (rating === 'MISS') {
      // Low buzz
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(110, time); // A2
      osc.frequency.linearRampToValueAtTime(80, time + 0.15);

      gain.gain.setValueAtTime(0.15, time);
      gain.gain.linearRampToValueAtTime(0.001, time + 0.18);

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(200, time);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);

      osc.start(time);
      osc.stop(time + 0.2);
    }
  }
}
