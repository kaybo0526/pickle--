/* NBA 2K27 Web — sound.js
 * Warm synthesized basketball SFX with Web Audio (all voices low-passed, no harsh highs).
 */
(function (global) {
  'use strict';
  const SFX = {
    ctx: null, master: null, lp: null, muted: false, noiseBuf: null, last: {}, crowdGain: null, crowdSrc: null, crowdTarget: 0,

    init() {
      if (this.ctx) { if (this.ctx.state === 'suspended') { try { this.ctx.resume(); } catch (e) { } } return; }
      const AC = global.AudioContext || global.webkitAudioContext;
      if (!AC) return;
      try {
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : 0.55;
        this.lp = this.ctx.createBiquadFilter();
        this.lp.type = 'lowpass';
        this.lp.frequency.value = 5200;
        this.lp.Q.value = 0.4;
        this.master.connect(this.lp);
        this.lp.connect(this.ctx.destination);
        // shared noise buffer (1s)
        const len = this.ctx.sampleRate;
        this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = this.noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        this._startCrowd();
      } catch (e) { this.ctx = null; }
    },
    _startCrowd() {
      const c = this.ctx; if (!c || !this.noiseBuf || this.crowdSrc) return;
      try {
        const s = c.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
        const f1 = c.createBiquadFilter(); f1.type = 'bandpass'; f1.frequency.value = 480; f1.Q.value = 0.45;
        const f2 = c.createBiquadFilter(); f2.type = 'lowpass'; f2.frequency.value = 1500; f2.Q.value = 0.3;
        const g = c.createGain(); g.gain.value = 0.0001;
        s.connect(f1); f1.connect(f2); f2.connect(g); g.connect(this.master);
        s.start(0);
        this.crowdSrc = s; this.crowdGain = g;
        if (this.crowdTarget > 0) this.setCrowd(this.crowdTarget, true);
      } catch (e) { }
    },
    // crowd noise level 0..100 — louder as the game gets close/late
    setCrowd(level, instant) {
      this.crowdTarget = level;
      if (!this.ctx || !this.crowdGain) return;
      const t = this.ctx.currentTime;
      const vol = Math.max(0.0001, 0.008 + (Math.max(0, Math.min(100, level)) / 100) * 0.085);
      try {
        if (instant) this.crowdGain.gain.setValueAtTime(vol, t);
        else this.crowdGain.gain.setTargetAtTime(vol, t, 0.35);
      } catch (e) { }
    },

    setMuted(m) {
      this.muted = !!m;
      if (this.master) this.master.gain.value = this.muted ? 0 : 0.55;
    },

    _ok(tag, gap) {
      if (!this.ctx || this.muted) return false;
      const now = performance.now();
      if (tag && gap && now - (this.last[tag] || 0) < gap) return false;
      if (tag) this.last[tag] = now;
      if (this.ctx.state === 'suspended') { try { this.ctx.resume(); } catch (e) { } }
      return true;
    },

    _tone(freq, dur, type, vol, opts) {
      if (!this.ctx) return;
      opts = opts || {};
      const c = this.ctx, t = c.currentTime + (opts.delay || 0);
      const o = c.createOscillator();
      const g = c.createGain();
      const f = c.createBiquadFilter();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(freq, t);
      if (opts.to) o.frequency.exponentialRampToValueAtTime(Math.max(30, opts.to), t + dur);
      f.type = 'lowpass';
      f.frequency.value = opts.cut || 1800;
      f.Q.value = 0.7;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + Math.min(0.02, dur * 0.25));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(f); f.connect(g); g.connect(this.master);
      o.start(t); o.stop(t + dur + 0.03);
    },

    _noise(dur, vol, ftype, f0, f1, q, opts) {
      if (!this.ctx || !this.noiseBuf) return;
      opts = opts || {};
      const c = this.ctx, t = c.currentTime + (opts.delay || 0);
      const s = c.createBufferSource();
      s.buffer = this.noiseBuf;
      s.loop = true;
      const f = c.createBiquadFilter();
      f.type = ftype || 'bandpass';
      f.frequency.setValueAtTime(f0, t);
      if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
      f.Q.value = q || 0.8;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + (opts.attack || 0.008));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      s.connect(f); f.connect(g); g.connect(this.master);
      s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.04);
    },

    // ── SFX ──
    dribble() {
      if (!this._ok('dribble', 70)) return;
      const p = 0.9 + Math.random() * 0.2;
      this._tone(120 * p, 0.11, 'sine', 0.32, { to: 52, cut: 420 });
      this._noise(0.05, 0.12, 'lowpass', 900, 300, 0.6);
    },
    pass() {
      if (!this._ok('pass', 60)) return;
      this._noise(0.12, 0.16, 'bandpass', 1200, 500, 0.9, { attack: 0.02 });
    },
    catchBall() {
      if (!this._ok('catch', 80)) return;
      this._tone(95, 0.08, 'sine', 0.22, { to: 60, cut: 400 });
      this._noise(0.04, 0.1, 'lowpass', 800, 300, 0.6);
    },
    swish() {
      if (!this._ok('swish', 90)) return;
      this._noise(0.34, 0.3, 'bandpass', 2600, 900, 0.9, { attack: 0.03 });
      this._tone(300, 0.25, 'sine', 0.1, { to: 180, cut: 900, delay: 0.02 });
    },
    rim() {
      if (!this._ok('rim', 60)) return;
      this._tone(370, 0.22, 'triangle', 0.16, { to: 300, cut: 1500 });
      this._tone(560, 0.16, 'triangle', 0.1, { to: 470, cut: 1600 });
      this._noise(0.05, 0.14, 'bandpass', 1400, 700, 1.2);
    },
    backboard() {
      if (!this._ok('bb', 60)) return;
      this._tone(160, 0.14, 'sine', 0.26, { to: 80, cut: 500 });
    },
    squeak() {
      if (!this._ok('squeak', 260)) return;
      this._tone(720 + Math.random() * 160, 0.06, 'sawtooth', 0.05, { to: 520, cut: 1300 });
    },
    whistle() {
      if (!this._ok('whistle', 350)) return;
      const c = this.ctx; if (!c) return;
      this._tone(1450, 0.22, 'triangle', 0.11, { to: 1320, cut: 2300 });
      this._tone(1470, 0.22, 'triangle', 0.1, { to: 1340, cut: 2300, delay: 0.24 });
    },
    buzzer() {
      if (!this._ok('buzzer', 300)) return;
      this._tone(170, 0.95, 'sawtooth', 0.2, { cut: 700 });
      this._tone(172.5, 0.95, 'square', 0.08, { cut: 600 });
    },
    // v3.1.0: 샷클락 버저 — 경기장 샷클락 혼을 닮은 짧은 2연타 (낮고 따뜻한 톤, 귀를 찌르지 않음)
    shotClockBuzzer() {
      if (!this._ok('shotclk', 450)) return;
      for (const d of [0, 0.2]) {
        this._tone(196, 0.15, 'sawtooth', 0.15, { cut: 600, delay: d });
        this._tone(293.7, 0.15, 'triangle', 0.09, { cut: 850, delay: d });
      }
      this._noise(0.14, 0.035, 'lowpass', 520, 320, 0.5, { delay: 0.2 });
    },
    // v3.1.0: 쿼터 버저 — 경기장 장혼 느낌의 화음 (부드러운 어택, 낮은 로우패스)
    quarterBuzzer() {
      if (!this._ok('qbuzzer', 300)) return;
      this._tone(185, 1.0, 'sawtooth', 0.16, { cut: 640 });
      this._tone(246.9, 1.0, 'triangle', 0.12, { cut: 820, delay: 0.01 });
      this._tone(293.7, 0.95, 'sine', 0.09, { cut: 1000, delay: 0.02 });
      this._noise(0.55, 0.04, 'lowpass', 600, 380, 0.5, { attack: 0.05 });
    },
    green() {
      if (!this._ok('green', 120)) return;
      this._tone(523, 0.16, 'sine', 0.16, { cut: 2400 });
      this._tone(784, 0.26, 'sine', 0.15, { cut: 2600, delay: 0.07 });
    },
    steal() {
      if (!this._ok('steal', 90)) return;
      this._noise(0.09, 0.24, 'bandpass', 1500, 600, 0.9);
      this._tone(140, 0.08, 'sine', 0.16, { to: 70, cut: 420 });
    },
    block() {
      if (!this._ok('block', 90)) return;
      this._tone(110, 0.16, 'sine', 0.3, { to: 50, cut: 380 });
      this._noise(0.07, 0.22, 'lowpass', 1200, 400, 0.6);
    },
    cheer() {
      if (!this._ok('cheer', 500)) return;
      this._noise(1.1, 0.13, 'bandpass', 900, 600, 0.4, { attack: 0.18 });
      this._noise(1.0, 0.07, 'lowpass', 1400, 800, 0.5, { attack: 0.2, delay: 0.05 });
    },
    ui() {
      if (!this._ok('ui', 40)) return;
      this._tone(520, 0.05, 'sine', 0.08, { cut: 1600 });
    },
    good() {
      if (!this._ok('good', 100)) return;
      this._tone(440, 0.1, 'sine', 0.12, { cut: 2000 });
      this._tone(660, 0.18, 'sine', 0.12, { cut: 2200, delay: 0.08 });
    },
    bad() {
      if (!this._ok('bad', 120)) return;
      this._tone(220, 0.2, 'triangle', 0.12, { to: 150, cut: 900 });
    },
    takeover() {
      if (!this._ok('takeover', 400)) return;
      [392, 523, 659, 784].forEach((f, i) => this._tone(f, 0.34, 'sine', 0.13, { cut: 2600, delay: i * 0.09 }));
      this._noise(0.9, 0.1, 'bandpass', 700, 1100, 0.5, { attack: 0.2 });
    },
    // ══ v3.4.0: 카드 강화 · 팩 개봉 — 부드럽고 따뜻한 Web Audio (고음 배음 없이 lowpass 1.8~3kHz) ══
    // 강화 충전: 0.75초 동안 빛이 모이는 상승 스웰
    enhCharge() {
      if (!this._ok('enhCharge', 250)) return;
      this._tone(180, 0.72, 'sine', 0.13, { to: 420, cut: 1300, delay: 0.02 });
      this._tone(270, 0.72, 'triangle', 0.07, { to: 630, cut: 1700, delay: 0.04 });
      this._noise(0.72, 0.05, 'bandpass', 500, 1900, 0.7, { attack: 0.5 });
    },
    // 강화 성공 — tier 1(+1~2): 밝은 블루/화이트, tier 2(+3~4): 퍼플/에메랄드, tier 3(+5 MAX): 웅장한 화음
    enhSuccess(tier) {
      if (!this._ok('enhSuccess', 180)) return;
      const t = tier || 1;
      if (t <= 1) {
        this._tone(523, 0.34, 'sine', 0.15, { cut: 2400 });
        this._tone(784, 0.4, 'sine', 0.12, { cut: 2600, delay: 0.06 });
        this._tone(988, 0.42, 'sine', 0.08, { cut: 2500, delay: 0.12 });
        this._noise(0.35, 0.07, 'bandpass', 1900, 900, 0.6, { attack: 0.03 });
      } else if (t === 2) {
        [392, 523, 659, 784].forEach((f, i) => this._tone(f, 0.5, 'sine', 0.13, { cut: 2500, delay: i * 0.055 }));
        this._tone(196, 0.5, 'triangle', 0.14, { cut: 800 });
        this._noise(0.55, 0.09, 'bandpass', 1300, 2200, 0.5, { attack: 0.06 });
      } else {
        [262, 392, 523, 659, 784, 1047].forEach((f, i) => this._tone(f, 0.9, 'sine', 0.12, { cut: 2700, delay: i * 0.07 }));
        this._tone(131, 0.9, 'triangle', 0.18, { cut: 700 });
        this._tone(196, 0.85, 'sine', 0.12, { cut: 900, delay: 0.02 });
        this._noise(1.0, 0.11, 'bandpass', 800, 2100, 0.45, { attack: 0.08 });
        this._noise(0.5, 0.08, 'lowpass', 900, 420, 0.5, { delay: 0.02 });
      }
    },
    // 강화 실패: 낮고 묵직한 "쿵" + 짧은 하강음 (귀를 찌르지 않게)
    enhFail() {
      if (!this._ok('enhFail', 160)) return;
      this._tone(120, 0.24, 'sine', 0.26, { to: 58, cut: 420 });
      this._tone(180, 0.22, 'triangle', 0.08, { to: 110, cut: 700, delay: 0.03 });
      this._noise(0.16, 0.08, 'lowpass', 650, 260, 0.5);
    },
    // 팩 개봉 카드 뒤집기 휘익
    packFlip() {
      if (!this._ok('packFlip', 120)) return;
      this._noise(0.3, 0.12, 'bandpass', 480, 1500, 0.7, { attack: 0.09 });
      this._tone(240, 0.24, 'sine', 0.07, { to: 460, cut: 1200 });
    },
    // 팩 개봉 등급별 오픈 사운드 — 0 일반 · 1 레어(에메랄드/시안) · 2 엘리트(퍼플/골드) · 3 슈퍼스타/올스타
    packReveal(tier) {
      if (!this._ok('packReveal', 220)) return;
      const t = Math.max(0, Math.min(3, tier | 0));
      if (t === 0) {
        this._tone(523, 0.3, 'sine', 0.12, { cut: 2200 });
        this._tone(659, 0.34, 'sine', 0.09, { cut: 2300, delay: 0.06 });
        this._noise(0.26, 0.06, 'bandpass', 1500, 900, 0.6, { attack: 0.03 });
      } else if (t === 1) {
        [440, 554, 659, 880].forEach((f, i) => this._tone(f, 0.4, 'sine', 0.11, { cut: 2400, delay: i * 0.055 }));
        this._noise(0.5, 0.07, 'bandpass', 1200, 1900, 0.55, { attack: 0.05 });
      } else if (t === 2) {
        [392, 494, 587, 784, 988].forEach((f, i) => this._tone(f, 0.55, 'sine', 0.11, { cut: 2500, delay: i * 0.06 }));
        this._tone(174, 0.55, 'triangle', 0.15, { cut: 760 });
        this._tone(261, 0.5, 'sine', 0.09, { cut: 900, delay: 0.03 });
        this._noise(0.65, 0.09, 'bandpass', 900, 2000, 0.5, { attack: 0.06 });
      } else {
        [262, 330, 392, 523, 659, 784, 1047].forEach((f, i) => this._tone(f, 0.95, 'sine', 0.11, { cut: 2700, delay: i * 0.065 }));
        this._tone(131, 1.0, 'triangle', 0.18, { cut: 700 });
        this._tone(196, 0.95, 'sine', 0.12, { cut: 850, delay: 0.02 });
        this._noise(1.1, 0.11, 'bandpass', 750, 2100, 0.45, { attack: 0.09 });
        this._noise(0.5, 0.09, 'lowpass', 900, 420, 0.5, { delay: 0.02 });
      }
    }
  };
  global.NBA2K_SFX = SFX;
})(window);
