import { CONFIG as C, clamp, lerp } from './config.js';

export class FlightAudio {
  constructor() {
    this.context = null; this.muted = false; this.alarmClock = 0; this.available = true;
    try { this.muted = localStorage.getItem('cangqiong-muted') === 'true'; } catch { /* 隐私模式仍可正常飞行。 */ }
  }

  // 浏览器要求用户手势：直到第一次点击或按键才创建与恢复音频上下文。
  unlock() {
    if (!this.available) return;
    try {
      if (!this.context) {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (!AudioContext) { this.available = false; return; }
        const ctx = this.context = new AudioContext();
        this.master = ctx.createGain(); this.master.gain.value = this.muted ? 0 : .55; this.master.connect(ctx.destination);
        const buffer = this.noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
        const values = buffer.getChannelData(0); for (let i = 0; i < values.length; i++) values[i] = Math.random() * 2 - 1;
        this.noise = ctx.createBufferSource(); this.noise.buffer = buffer; this.noise.loop = true;
        this.filter = ctx.createBiquadFilter(); this.filter.type = 'lowpass'; this.filter.frequency.value = 400; this.filter.Q.value = .8;
        this.engineGain = ctx.createGain(); this.engineGain.gain.value = 0;
        this.modulation = ctx.createGain(); this.modulation.gain.value = .82;
        this.lfo = ctx.createOscillator(); this.lfo.type = 'sawtooth'; this.lfo.frequency.value = 40;
        const lfoGain = ctx.createGain(); lfoGain.gain.value = .18;
        this.lfo.connect(lfoGain); lfoGain.connect(this.modulation.gain);
        this.noise.connect(this.filter); this.filter.connect(this.modulation); this.modulation.connect(this.engineGain); this.engineGain.connect(this.master);
        this.noise.start(); this.lfo.start();
      }
      if (this.context.state === 'suspended') this.context.resume().catch(() => {});
    } catch { this.available = false; }
  }

  tone(frequency, duration = .1, offset = 0, type = 'sine', volume = .15, endFrequency = frequency) {
    const ctx = this.context; if (!ctx || ctx.state !== 'running') return;
    const start = ctx.currentTime + offset;
    const oscillator = ctx.createOscillator(), gain = ctx.createGain();
    oscillator.type = type; oscillator.frequency.setValueAtTime(frequency, start); oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, endFrequency), start + duration);
    gain.gain.setValueAtTime(0, start); gain.gain.linearRampToValueAtTime(volume, start + .008); gain.gain.exponentialRampToValueAtTime(.0001, start + duration);
    oscillator.connect(gain); gain.connect(this.master); oscillator.start(start); oscillator.stop(start + duration + .02);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
  }

  burst(duration, volume, cutoff = 600) {
    const ctx = this.context; if (!ctx || ctx.state !== 'running') return;
    const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
    source.buffer = this.noiseBuffer; filter.type = 'lowpass'; filter.frequency.value = cutoff;
    gain.gain.setValueAtTime(volume, ctx.currentTime); gain.gain.exponentialRampToValueAtTime(.0001, ctx.currentTime + duration);
    source.connect(filter); filter.connect(gain); gain.connect(this.master); source.start(); source.stop(ctx.currentTime + duration);
    source.onended = () => { source.disconnect(); filter.disconnect(); gain.disconnect(); };
  }

  ignition() { this.burst(.7, 1.5, 650); }
  separation() { this.burst(.11, .55, 2200); this.tone(430, .5, .04, 'sine', .18, 100); }
  milestone() { this.tone(660, .22, 0, 'sine', .12); this.tone(990, .3, .16, 'sine', .1); }
  countdown() { this.tone(720, .07, 0, 'sine', .1); }
  explosion() { this.burst(1.3, 2, 1100); this.tone(70, .8, 0, 'sawtooth', .3, 23); }
  success() { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.tone(f, .6, i * .16, 'sine', .12)); }

  toggle() {
    this.unlock(); this.muted = !this.muted;
    if (this.context) this.master.gain.setTargetAtTime(this.muted ? 0 : .55, this.context.currentTime, .04);
    try { localStorage.setItem('cangqiong-muted', String(this.muted)); } catch { /* 声音偏好存储为可选项。 */ }
    return this.muted;
  }

  update(sim, dt, paused) {
    const ctx = this.context; if (!ctx || ctx.state !== 'running') return;
    const air = clamp(sim.density / C.seaLevelDensity, 0, 1);
    const gain = paused || document.hidden ? 0 : sim.effectiveThrottle * Math.sqrt(air) * .9;
    this.engineGain.gain.setTargetAtTime(gain, ctx.currentTime, .1);
    this.filter.frequency.setTargetAtTime(lerp(120, 400, air), ctx.currentTime, .2);
    if (!paused && sim.dynamicPressure > C.criticalQ && sim.phase !== 'FAIL') {
      this.alarmClock += dt;
      if (this.alarmClock > 1 / 3) { this.alarmClock = 0; this.tone(800, .06, 0, 'square', .05); this.tone(800, .06, .1, 'square', .05); }
    } else this.alarmClock = 0;
  }

  reset() { if (this.context) this.engineGain.gain.setTargetAtTime(0, this.context.currentTime, .04); this.alarmClock = 0; }
}
