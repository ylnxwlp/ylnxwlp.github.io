/**
 * 湖边的声音。没有任何音频文件，全部由 Web Audio 现场合成：
 * 水拍岸、风、风铃、水滴。默认静音，只有访客自己打开才会响。
 */
import { wind } from "./wind.js";

const SCALE = [587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51]; // D E G A C D E

class Sound {
  constructor() {
    this.on = false;
    this.ctx = null;
  }

  _build() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return false;
    const ctx = (this.ctx = new Ctx());
    const now = ctx.currentTime;

    this.master = ctx.createGain();
    this.master.gain.value = 0;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -16;
    limiter.ratio.value = 6;
    this.master.connect(limiter).connect(ctx.destination);

    // 一段自己算出来的混响，模拟空旷的湖面
    this.room = ctx.createConvolver();
    const length = ctx.sampleRate * 2.8;
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const channel = impulse.getChannelData(c);
      let low = 0;
      for (let i = 0; i < length; i++) {
        low += ((Math.random() * 2 - 1) * Math.pow(1 - i / length, 3.2) - low) * 0.35;
        channel[i] = low;
      }
    }
    this.room.buffer = impulse;
    const wet = ctx.createGain();
    wet.gain.value = 0.55;
    this.room.connect(wet).connect(this.master);

    // 粉噪声，水和风都从它身上滤出来
    const noise = ctx.createBuffer(1, ctx.sampleRate * 6, ctx.sampleRate);
    const samples = noise.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < samples.length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      samples[i] = (b0 + b1 + b2 + white * 0.1848) * 0.16;
    }
    this.noise = noise;
    const loop = (rate) => {
      const source = ctx.createBufferSource();
      source.buffer = noise;
      source.loop = true;
      source.playbackRate.value = rate;
      source.start(now, Math.random() * 4);
      return source;
    };
    const wave = (hz, depth, target) => {
      const osc = ctx.createOscillator();
      const amount = ctx.createGain();
      osc.frequency.value = hz;
      amount.gain.value = depth;
      osc.connect(amount).connect(target);
      osc.start();
    };

    const water = ctx.createBiquadFilter();
    water.type = "lowpass";
    water.frequency.value = 520;
    const waterGain = ctx.createGain();
    waterGain.gain.value = 0.3;
    loop(0.7).connect(water).connect(waterGain).connect(this.master);
    wave(0.083, 220, water.frequency);
    wave(0.117, 0.12, waterGain.gain);
    wave(0.061, 0.08, waterGain.gain);

    this.air = ctx.createBiquadFilter();
    this.air.type = "bandpass";
    this.air.Q.value = 0.8;
    this.air.frequency.value = 520;
    this.airGain = ctx.createGain();
    this.airGain.gain.value = 0.02;
    loop(1.1).connect(this.air).connect(this.airGain).connect(this.master);
    this.nextChime = now + 4;
    return true;
  }

  async toggle(on) {
    if (on && !this.ctx && !this._build()) return;
    if (!this.ctx) return;
    this.on = on;
    const { ctx, master } = this;
    if (on) await ctx.resume();
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setTargetAtTime(on ? 0.62 : 0, ctx.currentTime, on ? 0.8 : 0.25);
    if (!on) setTimeout(() => !this.on && ctx.suspend(), 1400);
    else this.chime(2);
  }

  /** 每帧跟着风走 */
  update() {
    if (!this.on) return;
    const { ctx } = this;
    const v = Math.min(3, Math.abs(wind.x));
    this.airGain.gain.setTargetAtTime(0.015 + v * 0.11, ctx.currentTime, 0.25);
    this.air.frequency.setTargetAtTime(420 + v * 420, ctx.currentTime, 0.3);
    if (ctx.currentTime > this.nextChime) {
      const breezy = v > 0.45;
      if (breezy) this.chime(1 + Math.floor(Math.random() * 3));
      this.nextChime = ctx.currentTime + (breezy ? 2.5 + Math.random() * 5 : 1);
    }
  }

  /** 风铃：几个不成整数倍的泛音，才像玻璃而不像琴 */
  chime(count = 1) {
    if (!this.on) return;
    const { ctx } = this;
    for (let i = 0; i < count; i++) {
      const at = ctx.currentTime + i * (0.12 + Math.random() * 0.22);
      const base = SCALE[Math.floor(Math.random() * SCALE.length)] * 2;
      const pan = ctx.createStereoPanner();
      pan.pan.value = Math.random() * 1.2 - 0.6;
      pan.connect(this.room);
      for (const [ratio, level, decay] of [[1, 0.05, 2.4], [2.76, 0.018, 1.1], [5.4, 0.007, 0.5]]) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.value = base * ratio;
        gain.gain.setValueAtTime(0, at);
        gain.gain.linearRampToValueAtTime(level, at + 0.004);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + decay);
        osc.connect(gain).connect(pan);
        osc.start(at);
        osc.stop(at + decay + 0.05);
      }
    }
  }

  /** 水滴 */
  drop(x = 0.5) {
    if (!this.on) return;
    const { ctx } = this;
    const at = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const pan = ctx.createStereoPanner();
    const f = 480 + Math.random() * 260;
    pan.pan.value = x * 1.4 - 0.7;
    osc.frequency.setValueAtTime(f, at);
    osc.frequency.exponentialRampToValueAtTime(f * 2.3, at + 0.09);
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(0.16, at + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.17);
    osc.connect(gain).connect(pan);
    pan.connect(this.room);
    pan.connect(this.master);
    osc.start(at);
    osc.stop(at + 0.2);
  }

  /** 翻页 */
  page() {
    if (!this.on) return;
    const { ctx } = this;
    const at = ctx.currentTime;
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.value = 0.7;
    filter.frequency.setValueAtTime(900, at);
    filter.frequency.exponentialRampToValueAtTime(3200, at + 0.16);
    filter.frequency.exponentialRampToValueAtTime(700, at + 0.5);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(0.32, at + 0.1);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.55);
    source.connect(filter).connect(gain).connect(this.master);
    source.start(at, Math.random() * 4, 0.7);
  }

  /** 天色变化：入夜往下走，天亮往上走 */
  chord(toNight) {
    if (!this.on) return;
    const { ctx } = this;
    const notes = toNight ? [880, 659.25, 587.33, 440] : [440, 587.33, 659.25, 880];
    notes.forEach((f, i) => {
      const at = ctx.currentTime + i * 0.13;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.value = f;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(0.06, at + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 1.9);
      osc.connect(gain).connect(this.room);
      osc.start(at);
      osc.stop(at + 2);
    });
  }
}

export const sound = new Sound();
