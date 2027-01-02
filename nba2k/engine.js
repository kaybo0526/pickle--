/* NBA 2K27 Web — engine.js
 * 5-on-5 top-down (2.5D) Canvas 2D basketball engine.
 * World units: feet. Court 94 x 50. Home attacks the right hoop (x=88.75), away attacks left (x=5.25).
 */
(function (global) {
  'use strict';
  const D = global.NBA2K_DATA, SFX = global.NBA2K_SFX;
  const clamp = D.clamp;
  const CW = 94, CH = 50;
  const HOOP = { left: { x: 5.25, y: 25 }, right: { x: 88.75, y: 25 } };
  // v2.1.0 FIX: 키 기준값도 ft+in → 십진 피트 (6'2" = 6.1667 ft) 기준으로 통일
  const HEIGHT_REF = 6 + 2 / 12;
  const POS_ORDER = { PG: 0, SG: 1, SF: 2, PF: 3, C: 4 };
  const SPOTS = [ // v2.2.0: NBA spacing — top, two wings, corner three, dunker spot
    { d: 25.6, y: 25 },   // PG top
    { d: 17.5, y: 6.4 },  // SG wing
    { d: 17.5, y: 43.6 }, // SF wing
    { d: 2.8, y: 2.3 },   // PF corner three
    { d: 6, y: 35.0 }     // C dunker spot (outside the paint)
  ];
  const INBOUND_SPOTS = [{ d: 0, y: 25 }, { d: 13, y: 22 }, { d: 24, y: 8 }, { d: 27, y: 42 }, { d: 38, y: 27 }];
  // ── v4.0.0: 개인기 6종 정의 (별 등급 해금 · 물리 기본값) ──
  //  crossover(1★) · stepback(2★) · inandout(2★) · behindback(3★) · turnaround(3★) · doubleclutch(3★)
  //  legacy: 기존 키보드 C/V/B/Z(who) 도 같은 물리 엔진을 탄다
  const DRIBBLE_KINDS = {
    cross:        { name: '크로스오버',   minStars: 1, burstV: 20, burstT: 0.24, moveT: 0.42, lateral: 1.00, fwd: 0.28, stun: 0.65, stunTime: 0.28, range: 2.6, cd: 0.85, legacy: true },
    stepback:     { name: '스텝백',       minStars: 2, burstV: 21, burstT: 0.26, moveT: 0.45, lateral: 0.00, fwd: 0.00, away: true, stun: 0.30, stunTime: 0.20, range: 2.8, cd: 0.90 },
    inandout:     { name: '인앤아웃',     minStars: 2, burstV: 18, burstT: 0.22, moveT: 0.40, lateral: 0.80, fwd: 0.75, stun: 0.55, stunTime: 0.26, range: 2.5, cd: 0.80 },
    behindback:   { name: '비하인드 백',  minStars: 3, burstV: 22, burstT: 0.27, moveT: 0.48, lateral: 0.90, fwd: 0.40, stun: 0.72, stunTime: 0.33, range: 2.8, cd: 0.95 },
    turnaround:   { name: '턴어라운드',   minStars: 3, burstV: 23, burstT: 0.30, moveT: 0.50, lateral: 0.30, fwd: 0.90, stun: 0.78, stunTime: 0.36, range: 2.9, cd: 1.00 },
    doubleclutch: { name: '더블 클러치',  minStars: 3, burstV: 17, burstT: 0.30, moveT: 0.52, lateral: 0.50, fwd: 0.85, stun: 0.92, stunTime: 0.42, range: 3.0, cd: 1.10 },
    spin:         { name: '스핀 무브',    minStars: 1, burstV: 24, burstT: 0.30, moveT: 0.50, lateral: 0.25, fwd: 0.95, stun: 0.80, stunTime: 0.40, range: 2.8, cd: 1.00, spin: 0.45, legacy: true },
    hesi:         { name: '헤지테이션',   minStars: 1, burstV: 20, burstT: 0.22, moveT: 0.40, lateral: 0.40, fwd: 0.90, stun: 0.50, stunTime: 0.22, range: 2.4, cd: 0.75, legacy: true }
  };

  function hyp(x, y) { return Math.sqrt(x * x + y * y); }
  function dst(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  const other = s => (s === 'home' ? 'away' : 'home');
  const fmtClock = t => {
    t = Math.max(0, t);
    const m = Math.floor(t / 60), s = Math.floor(t % 60);
    return m + ':' + (s < 10 ? '0' : '') + s;
  };

  function newStats() { return { pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0, tov: 0, pf: 0 }; }

  class Game {
    constructor(opts) {
      this.opts = opts || {};
      this.touchMode = false;
      this.court = D.COURTS.find(c => c.key === this.opts.court) || D.COURTS[0];
      this.diff = D.DIFFICULTIES.find(d => d.key === this.opts.difficulty) || D.DIFFICULTIES[1];
      this.qLen = (this.opts.quarterMinutes || 2) * 60;
      this.onEvent = this.opts.onEvent || function () { };
      this.onEnd = this.opts.onEnd || function () { };
      this.lockSlot = (this.opts.lockSlot === undefined || this.opts.lockSlot === null) ? null : this.opts.lockSlot;
      // v3.1.0: 쿼터 수(친구 매치 1~4쿼터) · 자동 선수 교체 ON/OFF · 직접 전술
      this.qCount = clamp(Math.round(this.opts.quarters || 4), 1, 4);
      this.allowSubs = this.opts.subs !== false;
      this.tactics = { off: (this.opts.tactics && this.opts.tactics.off) || 'spacing', def: (this.opts.tactics && this.opts.tactics.def) || 'man' };
      // 친구 매치: 게스트(어웨이)의 전술 설정
      this.tacticsAway = { off: (this.opts.tacticsAway && this.opts.tacticsAway.off) || 'spacing', def: (this.opts.tacticsAway && this.opts.tacticsAway.def) || 'man' };

      this.quarter = 1; this.clock = this.qLen; this.otLen = Math.max(30, Math.min(300, this.qLen));
      this.score = { home: 0, away: 0 };
      this.teamFouls = { home: 0, away: 0 };
      this.timeouts = { home: 3, away: 3 };
      this.poss = 'home';
      this.shotClock = 24; this.backcourtT = 8; this.backcourtDone = false;
      this.state = 'inbound'; this.paused = false; this.freeze = 0; this.deadT = 0; this.pending = null;
      this.takeover = { shoot: 0, finish: 0, play: 0, def: 0, reb: 0 };
      this.takeoverActive = 0; this.takeoverKind = null;
      // v2.1.0 FIX: away team takeover (friend match guest plays the away side on the host simulation)
      this.takeoverAway = { shoot: 0, finish: 0, play: 0, def: 0, reb: 0 };
      this.takeoverActiveAway = 0; this.takeoverKindAway = null;
      this.lastPass = null; this.pnr = null;
      this.inboundT = 5; this.inboundSide = 'home'; this.inbounder = null; this.inboundAuto = 1.5;
      this.buzzerPending = false; this.over = false;
      this.ft = null; this.madeT = 0;
      this.msg = null;
      this.frameId = 0;
      this.keys = {};
      this.joy = { x: 0, y: 0 };
      // Camera basis in engine XZ plane, expressed as engine coords (x right along court, y along court width).
      // Desktop 2D fallback default: screen right = +x, screen up = -y.
      // R3D overwrites this every frame via setCameraBasis() so joystick/keys are always screen-relative.
      this.camBasis = { rx: 1, ry: 0, fx: 0, fy: -1 };
      this.refArm = 0;        // referee arm-raise timer (foul / violation / made bucket)
      this.thrillT = 0;       // crowd cheer intensity timer
      this.input = { post: false, hands: false, sprint: false, defend: false };
      this.dbl = null; this.dblCd = 0; this.deadSpot = null; this.inboundLoc = null;
      this.ctrl = 0;
      this.rimFx = { left: 0, right: 0 };
      this.rimDir = { left: { x: 0, z: 1 }, right: { x: 0, z: 1 } };
      this.crowdLvl = 12;
      this.centerFx = 0;
      this.rng = D.mulberry32((Date.now() & 0xffffff) ^ 0x5bd1e995);

      this.teams = {
        home: this.buildTeam('home', this.opts.home),
        away: this.buildTeam('away', this.opts.away)
      };
      this.home = this.teams.home.start;
      this.away = this.teams.away.start;
      this.bench = { home: this.teams.home.bench, away: this.teams.away.bench };
      this.subUsed = { home: 0, away: 0 };
      this.ctrl = 0; this.ctrlP = this.home[0];
      this.skip2D = false;
      this.remote = null;   // second human controller (friend match guest)
      this.replay = false;  // guest view-only instance driven by host snapshots
      this.replayHook = null;
      this.ball = { x: 1, y: 25, z: 0, vx: 0, vy: 0, vz: 0, carrier: null, state: 'dead', shot: null, pass: null };
      this.cam = { x: 47, y: 25, scale: 18, tx: 47, ty: 25 };
      this.W = 1280; this.H = 800; this.dpr = 1;
      this.startSide = 'home';

      this._boundKey = this.onKey.bind(this);
      this._boundKeyUp = this.onKeyUp.bind(this);
      this._boundLoop = this.loop.bind(this);
      this._boundResize = this.resize.bind(this);
      this._raf = 0; this._last = 0;
      this._attached = false;
    }

    // ───────────────────────── setup ─────────────────────────
    buildTeam(side, data) {
      data = data || {};
      const list = (data.players || []).slice();
      const starters = list.slice(0, 5).sort((a, b) => (POS_ORDER[a.pos] - POS_ORDER[b.pos]) || (b.ovr - a.ovr));
      const bench = list.slice(5);
      while (starters.length < 5) starters.push(this.filler(side, starters.length, data.ovr || 78));
      while (bench.length < 5) bench.push(this.filler(side, 5 + bench.length, (data.ovr || 78) - 9));
      const mk = (src, i, isBench) => {
        const attrs = src.attrs ? Object.assign({}, src.attrs) : D.makeAttrs(src.ovr || 75, src.pos || 'SF', 77 + i * 13, src.name);
        return {
          side, idx: i, slot: i, name: src.name || ('선수 ' + (i + 1)), pos: src.pos || D.POS_LIST[i], ovr: src.ovr || 75,
          number: (src.number !== undefined && src.number !== null && src.number !== '') ? src.number : (i + 4),
          attrs, look: src.look || null, prof: src.prof || (D.profileFor ? D.profileFor(src.name) : null), faceUrl: src.faceUrl || null,
          stats: newStats(), fouls: 0,
          followT: 0, lastShotType: null, fakeT: 0, stealT: 0, catchT: 0, hangT: 0, moveT: 0, moveKind: null, dribHand: 1,
          x: 0, y: 0, vx: 0, vy: 0, fx: side === 'home' ? 1 : -1, fy: 0, z: 0,
          stamina: 1, hasBall: false, charging: null, charge: null, jumpT: 0, jumpMax: 1.7, jumping: false,
          stars: (src.stars !== undefined && src.stars !== null) ? Math.max(1, Math.min(3, Math.round(Number(src.stars) || 2))) : 3,
          stun: 0, rebT: 0, paintT: 0, handsUp: false, tight: false, postUp: false, sprinting: false,
          stealCd: 0, dribT: 0.3, aiT: 0, driving: false, driveT: 0, aiTarget: { x: 50, y: 25 },
          passTarget: false, crash: null, spinT: 0, stepbackT: 0, hesiT: 0, burstT: 0, burstVx: 0, burstVy: 0,
          skillCd: 0, skillKind: null, skillPower: 1, dclutchT: 0, inoutT: 0, behindT: 0,
          isBench: !!isBench, subbedIn: false, foulOut: false, griT: 0, faceT: 0
        };
      };
      return { start: starters.map((s, i) => mk(s, i, false)), bench: bench.map((b, i) => mk(b, 5 + i, true)) };
    }
    filler(side, i, ovr) {
      const pos = D.POS_LIST[i % 5];
      return { name: '롤 플레이어 ' + (i + 1), ovr: clamp(ovr, 58, 85), pos, attrs: D.makeAttrs(clamp(ovr, 58, 85), pos, 333 + i * 17) };
    }

    attach(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d', { alpha: false });
      window.addEventListener('keydown', this._boundKey, { passive: false });
      window.addEventListener('keyup', this._boundKeyUp, { passive: false });
      window.addEventListener('resize', this._boundResize);
      if (global.ResizeObserver && canvas.parentElement) {
        this._ro = new ResizeObserver(() => this.resize());
        this._ro.observe(canvas.parentElement);
      }
      this.resize();
    }
    resize() {
      if (!this.canvas) return;
      const r = this.canvas.parentElement ? this.canvas.parentElement.getBoundingClientRect() : this.canvas.getBoundingClientRect();
      const w = Math.max(200, Math.round(r.width)), h = Math.max(200, Math.round(r.height));
      this.dpr = Math.min(2, window.devicePixelRatio || 1);
      this.W = w; this.H = h;
      this.canvas.width = Math.round(w * this.dpr);
      this.canvas.height = Math.round(h * this.dpr);
      const aspect = w / h;
      let visW, visH;
      if (aspect >= 1) { visW = 66; visH = 44; } else { visW = 52; visH = 64; }
      this.cam.scale = Math.min(w / visW, h / visH);
    }

    start() {
      this.setupQuarterStart();
      this._last = 0;
      this._raf = requestAnimationFrame(this._boundLoop);
    }
    dispose() {
      cancelAnimationFrame(this._raf);
      window.removeEventListener('keydown', this._boundKey);
      window.removeEventListener('keyup', this._boundKeyUp);
      window.removeEventListener('resize', this._boundResize);
      if (this._ro) { try { this._ro.disconnect(); } catch (e) { } }
      this._attached = false;
    }

    // ───────────────────────── helpers ─────────────────────────
    all() { return this.home.concat(this.away); }
    opp(side) { return side === 'home' ? this.away : this.home; }
    attackDir(side) { return side === 'home' ? 1 : -1; }
    attackHoop(side) { return side === 'home' ? HOOP.right : HOOP.left; }
    ownHoop(side) { return side === 'home' ? HOOP.left : HOOP.right; }
    takeoverOf(side) { return side === 'away' ? this.takeoverAway : this.takeover; }
    takeoverActiveOf(side) { return side === 'away' ? this.takeoverActiveAway : this.takeoverActive; }
    eff(p) {
      const a = p.attrs;
      if (this.takeoverActiveOf(p.side) > 0) {
        if (!p._eff) { p._eff = {}; for (const k in a) p._eff[k] = a[k]; }
        for (const k in a) p._eff[k] = a[k] + (k === 'height' ? 0 : (k === 'speed' ? 1.5 : 7));
        p._eff.height = a.height;
        return p._eff;
      }
      return a;
    }
    isThree(x, y, side) {
      const h = this.attackHoop(side);
      const dx = Math.abs(x - h.x), dy = Math.abs(y - h.y);
      if (Math.hypot(dx, dy) >= 23.75) return true;
      return dy >= 22 && dx <= 8.94;
    }
    inPaint(x, y, side) {
      const dir = this.attackDir(side);
      const yin = y > 17.4 && y < 32.6;
      return yin && (dir > 0 ? x > 75.4 && x < 94 : x < 18.6 && x > 0);
    }
    frontcourt(side, x) { return side === 'home' ? x > 47 : x < 47; }
    nearestOpp(p, x, y) {
      let best = null, bd = 1e9;
      for (const o of this.opp(p.side)) {
        const d = Math.hypot(o.x - (x === undefined ? p.x : x), o.y - (y === undefined ? p.y : y));
        if (d < bd) { bd = d; best = o; }
      }
      return { p: best, d: bd };
    }
    isControlled(p) { return p.side === 'home' && p.slot === this.ctrl && this.ctrlP === p; }
    setCtrl(slot) {
      if (this.lockSlot !== null) { this.ctrl = this.lockSlot; this.ctrlP = this.home[this.lockSlot]; return; }
      this.ctrl = slot; this.ctrlP = this.home[slot];
    }
    emit(ev) { if (this._muteMove && ev.type === 'move') return; try { this.onEvent(ev); } catch (e) { } }
    toast(text, kind) { this.msg = { text, kind: kind || 'info', t: 2.2 }; this.emit({ type: 'toast', text, kind: kind || 'info' }); }

    // ───────────────────────── input ─────────────────────────
    onKey(e) {
      if (e.repeat) { if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault(); return; }
      const act = this.mapKey(e.code);
      if (!act) return;
      e.preventDefault();
      this.pressAction(act, true);
    }
    onKeyUp(e) {
      const act = this.mapKey(e.code);
      if (!act) return;
      e.preventDefault();
      this.pressAction(act, false);
    }
    mapKey(code) {
      switch (code) {
        case 'KeyW': case 'ArrowUp': return 'up';
        case 'KeyS': case 'ArrowDown': return 'down';
        case 'KeyA': case 'ArrowLeft': return 'left';
        case 'KeyD': case 'ArrowRight': return 'right';
        case 'ShiftLeft': case 'ShiftRight': return 'sprint';
        case 'Space': return 'shoot';
        case 'KeyJ': return 'steal';
        case 'KeyI': return 'jnb';
        case 'KeyF': return 'defend';
        case 'KeyG': return 'double';
        case 'KeyK': case 'KeyX': return 'pass';
        case 'KeyL': case 'KeyO': return 'lob';
        case 'KeyQ': return 'pnr';
        case 'KeyE': return 'post';
        case 'KeyU': return 'hands';
        case 'KeyC': return 'cross';
        case 'KeyV': return 'stepback';
        case 'KeyB': return 'spin';
        case 'KeyZ': return 'hesi';
        case 'KeyT': return 'timeout';
        case 'KeyP': case 'Escape': return 'pause';
        case 'Digit1': return 'icon1'; case 'Digit2': return 'icon2'; case 'Digit3': return 'icon3';
        case 'Digit4': return 'icon4'; case 'Digit5': return 'icon5';
      }
      return null;
    }
    setJoy(x, y) { this.joy.x = x; this.joy.y = y; }
    // R3D calls this each frame with the camera's screen-right and screen-up directions projected on the court (XZ).
    setCameraBasis(rx, ry, fx, fy) {
      let fl = Math.hypot(fx, fy);
      if (fl < 1e-4) { fx = 0; fy = -1; fl = 1; }
      fx /= fl; fy /= fl;
      // orthogonalize right against forward (Gram-Schmidt in XZ)
      const dot = rx * fx + ry * fy;
      let ox = rx - dot * fx, oy = ry - dot * fy;
      let rl = Math.hypot(ox, oy);
      if (rl < 1e-4) { ox = -fy; oy = fx; rl = 1; }
      this.camBasis.rx = ox / rl; this.camBasis.ry = oy / rl;
      this.camBasis.fx = fx; this.camBasis.fy = fy;
    }
    // screen-space input (ix = right+, iy = down+) → world/court direction using the live camera basis.
    // world = right * ix + forward * (-iy)   (joystick up → into the screen/up on screen)
    screenInputToWorld(ix, iy) {
      const b = this.camBasis;
      const up = -iy;
      return { x: b.rx * ix + b.fx * up, y: b.ry * ix + b.fy * up };
    }

    // ───────────────────────── remote human controller (friend match guest) ─────────────────────────
    enableRemote(side) {
      side = side || 'away';
      this.remote = { side, keys: {}, joy: { x: 0, y: 0 }, basis: null, input: { sprint: false, post: false, hands: false, defend: false }, ctrlP: null, slot: 0, q: [], switchPending: false };
      this._resolveRemoteCtrl();
      return this.remote;
    }
    disableRemote() {
      if (!this.remote) return;
      const side = this.remote.side;
      this.remote = null;
      for (const p of this.teams[side].start) { p.sprinting = false; p.handsUp = false; p.tight = false; p.postUp = false; }
    }
    remoteSetJoy(x, y) { if (this.remote) { this.remote.joy.x = x; this.remote.joy.y = y; } }
    remoteSetBasis(b) { if (this.remote && b && b.length === 4) this.remote.basis = b.slice(); }
    remotePress(act, down) { if (this.remote) this.remote.q.push([act, !!down]); }
    _remoteInputDir() {
      const R = this.remote, k = R.keys;
      let ix = (k.right ? 1 : 0) - (k.left ? 1 : 0) + (R.joy.x || 0);
      let iy = (k.down ? 1 : 0) - (k.up ? 1 : 0) + (R.joy.y || 0);
      const l = Math.hypot(ix, iy); if (l > 1) { ix /= l; iy /= l; }
      // guest sends screen-space input with its own camera basis; convert using that so it is right on the guest's screen
      const b = R.basis ? { rx: R.basis[0], ry: R.basis[1], fx: R.basis[2], fy: R.basis[3] } : this.camBasis;
      const up = -iy;
      return { x: b.rx * ix + b.fx * up, y: b.ry * ix + b.fy * up, l };
    }
    _resolveRemoteCtrl() {
      const R = this.remote; if (!R) return;
      const side = R.side, arr = this.teams[side].start, b = this.ball;
      let cur = null;
      if (this.state === 'ft' && this.ft && this.ft.shooter.side === side) cur = this.ft.shooter;
      else if (this.state === 'inbound' && this.inboundSide === side && this.inbounder) cur = this.inbounder;
      else if (this.state === 'live' && this.poss === side) {
        if (b.carrier && b.carrier.side === side) cur = b.carrier;
        else if (b.state === 'pass' && b.pass && b.pass.to && b.pass.to.side === side) cur = b.pass.to;
        else cur = (R.ctrlP && R.ctrlP.side === side) ? R.ctrlP : arr[0];
      } else {
        const bx = b.carrier ? b.carrier.x : b.x, by = b.carrier ? b.carrier.y : b.y;
        let best = null, bd = 1e9;
        for (const p of arr) { const d = Math.hypot(p.x - bx, p.y - by); if (d < bd) { bd = d; best = p; } }
        if (best) {
          if (R.switchPending) {
            R.switchPending = false;
            const sorted = arr.slice().sort((a, c) => Math.hypot(a.x - bx, a.y - by) - Math.hypot(c.x - bx, c.y - by));
            const ci = sorted.indexOf(R.ctrlP);
            cur = sorted[(ci + 1) % sorted.length];
          } else if (R.ctrlP && R.ctrlP.side === side) {
            const cd = Math.hypot(R.ctrlP.x - bx, R.ctrlP.y - by);
            cur = (this.state === 'live' && cd <= bd + 1.6) ? R.ctrlP : best;
          } else cur = best;
        }
      }
      if (cur) { R.ctrlP = cur; R.slot = cur.slot; }
    }
    _processRemoteQueue() {
      const R = this.remote; if (!R || !R.q.length) return;
      const q = R.q.splice(0, R.q.length);
      for (let i = 0; i < q.length; i++) {
        try { this._remoteAction(q[i][0], q[i][1]); } catch (e) { if (global.console) console.error('remote action', e); }
      }
    }
    _remoteAction(act, down) {
      const R = this.remote; const p = R.ctrlP; if (!p) return;
      const side = R.side, poss = this.poss, k = R.keys;
      switch (act) {
        case 'up': k.up = down; break;
        case 'down': k.down = down; break;
        case 'left': k.left = down; break;
        case 'right': k.right = down; break;
        case 'sprint': R.input.sprint = down; break;
        case 'post': R.input.post = down; break;
        case 'hands': R.input.hands = down; break;
        case 'defend': R.input.defend = down; break;
        case 'double': if (down) this.callDoubleTeam(side, p); else this.releaseDoubleTeam(side); break; // v4.1.0: 홀드 유지 · 떼면 해제
        case 'shoot':
          if (down) {
            if (this.state === 'ft') { if (this.ft && this.ft.shooter === p) this.ftShootDown(); return; }
            if (this.state === 'inbound') { if (this.inboundSide === side) this.doInboundPassFor(side); return; }
            if (this.state === 'loose' || this.state === 'shot' || this.state === 'made') { this.jump(p); return; }
            if (this.state !== 'live') return;
            if (poss === side && p.hasBall) this.startCharge(p, false);
            else if (poss === side) this.callForBall(p);
            else this.jump(p);
          } else {
            if (this.state === 'ft') { if (this.ft && this.ft.shooter === p) this.ftShootUp(); return; }
            if (p.charge && !p.charge.ai) this.releaseShot(p);
          }
          break;
        case 'jnb':
          if (!down) break;
          if (this.state === 'live' && poss === side && p.hasBall) this.startCharge(p, false);
          else this.jump(p);
          break;
        case 'pass':
          if (!down) break;
          if (this.state === 'inbound') { if (this.inboundSide === side) this.doInboundPassFor(side); return; }
          if (this.state !== 'live') return;
          if (poss === side) {
            if (p.hasBall) { const t = this.bestPassTarget(p, this._remoteInputDir()); if (t !== null) this.doPass(p, t); }
            else this.callForBall(p);
          } else R.switchPending = true;
          break;
        case 'lob':
          if (down && this.state === 'live' && poss === side && p.hasBall) this.doLob(p);
          break;
        case 'pnr':
          if (down && this.state === 'live' && poss === side && p.hasBall) this.callPnR(p);
          break;
        case 'steal':
          if (!down) break;
          if (this.state === 'ft') { if (this.ft && this.ft.shooter === p) this.ftShootDown(); }
          else if (this.state === 'live' && poss !== side) this.trySteal(p);
          break;
        case 'cross': case 'stepback': case 'spin': case 'hesi':
          if (down) this.dribbleMove(p, act); break;
        case 'shotintent':
          if (down && act.indexOf('shotintent:') === 0) { p._shotIntent = act.slice(11); this._applyShotIntent(p); }
          break;
        case 'drib':
        default:
          if (act && act.indexOf('drib:') === 0) { if (down) this.dribbleMove(p, act.slice(5)); break; }
          if (act && act.indexOf('shotintent:') === 0) { if (down) { p._shotIntent = act.slice(11); this._applyShotIntent(p); } break; }
          if (act && act.indexOf('shoot:') === 0) { if (down) { p._shotIntent = act.slice(6); this._remoteShootDown(p); } else this._remoteShootUp(p); break; }
          break;
        case 'icon1': case 'icon2': case 'icon3': case 'icon4': case 'icon5':
          if (down && this.state === 'live' && poss === side && p.hasBall) {
            const i = parseInt(act.slice(4), 10) - 1; if (i !== p.slot) this.doPass(p, i);
          }
          break;
      }
    }

    pressAction(act, down) {
      if (this.replay) return;
      if (act === 'pause') { if (down) this.togglePause(); return; }
      if (this.paused || this.state === 'over') return;
      SFX.init();
      const k = this.keys;
      switch (act) {
        case 'up': k.up = down; break;
        case 'down': k.down = down; break;
        case 'left': k.left = down; break;
        case 'right': k.right = down; break;
        case 'sprint': this.input.sprint = down; break;
        case 'post': this.input.post = down; break;
        case 'hands': this.input.hands = down; break;
        case 'defend': this.input.defend = down; break;
        case 'double': if (down) this.callDoubleTeam('home', this.ctrlP); else this.releaseDoubleTeam('home'); break; // v4.1.0: 홀드 유지 · 떼면 해제
        case 'shoot': down ? this.onShootDown() : this.onShootUp(); break;
        case 'steal':
          if (this.state === 'live' && this.poss !== 'home') { if (down) this.trySteal(this.ctrlP); }
          else if (this.state === 'ft') { down ? this.onShootDown() : this.onShootUp(); }
          else if (down) this.onShootDown(); else this.onShootUp();
          break;
        case 'switchP':
          if (down) {
            if (this.state === 'live' && this.poss !== 'home') this.switchDefender();
            else if (this.state === 'live' && this.poss === 'home' && this.ctrlP && !this.ctrlP.hasBall) this.callForBall(this.ctrlP);
          }
          break;
        case 'jnb': if (down) this.onJumpDown(); break;
        case 'pass': if (down) this.onPassDown(); break;
        case 'lob': if (down) this.onLobDown(); break;
        case 'pnr': if (down) this.onPnrDown(); break;
        case 'timeout': if (down) this.onTimeout(); break;
        case 'cross': if (down) this.onDribbleMove('cross'); break;
        case 'stepback': if (down) this.onDribbleMove('stepback'); break;
        case 'spin': if (down) this.onDribbleMove('spin'); break;
        case 'hesi': if (down) this.onDribbleMove('hesi'); break;
        default:
          // v4.0.0: 개인기 휠 — 'drib:<skill>' (crossover·stepback·inandout·behindback·turnaround·doubleclutch)
          if (act && act.indexOf('drib:') === 0) { if (down) this.onDribbleMove(act.slice(5), true); }
          // v4.0.0: 슛 버튼 4방향 드래그 — 'shotintent:<intent>' (jumpshot·floater·dunk·hook·layup) · 'shoot:<intent>'
          else if (act && act.indexOf('shotintent:') === 0) { if (down) this.onShotIntent(act.slice(11)); }
          else if (act && act.indexOf('shoot:') === 0) {
            const intent = act.slice(6);
            if (down) { const p = this.ctrlP; if (p && this.state === 'live' && this.poss === 'home' && p.hasBall) { p._shotIntent = intent; this.startCharge(p, false); } else this.onShootDown(); }
            else this.onShootUp();
          }
          break;
        case 'icon1': case 'icon2': case 'icon3': case 'icon4': case 'icon5':
          if (down) this.onIconPass(parseInt(act.slice(4), 10) - 1); break;
      }
    }
    togglePause() {
      if (this.state === 'over') return;
      this.paused = !this.paused;
      this.emit({ type: 'pause', paused: this.paused });
      SFX.ui();
    }
    // v4.1.0: 진짜 더블팀 — 볼 핸들러의 1차 매치업 수비수 + 볼 핸들러와 가장 가까운 동료 수비수 1명(헬프)이
    //   볼 핸들러 양옆으로 실제로 달려들어 트랩 압박. 헬프 수비수가 자기 매치업을 비워 오픈 찬스를 주는 리스크-리워드.
    callDoubleTeam(side, p) {
      if (this.state !== 'live' || this.poss === side) return;
      const carrier = this.ball.carrier; if (!carrier || carrier.side === side) return;
      // 이미 같은 팀이 더블팀 중이면 홀드 갱신만
      if (this.dbl && this.dbl.side === side) { this.dbl.held = true; this.dbl.heldT = Math.max(this.dbl.heldT || 0, 0.3); this.dbl.t = Math.max(this.dbl.t || 0, 0.4); return; }
      if ((this.dblCd || 0) > 0) return;
      const arr = this.teams[side].start;
      // 1차 매치업 수비수: 볼 핸들러와 같은 슬롯의 수비수 (없으면 가장 가까운 수비수)
      let primary = arr[carrier.slot] || null;
      if (!primary || primary.side !== side) { let bd = 1e9; primary = null; for (const d of arr) { const dd = dst(d, carrier); if (dd < bd) { bd = dd; primary = d; } } }
      if (!primary) return;
      // 헬프 수비수 = 볼 핸들러와 가장 가까운 동료 수비수 1명 (1차 제외)
      let helper = null, hb = 1e9;
      for (const d of arr) { if (d === primary) continue; const dd = dst(d, carrier); if (dd < hb) { hb = dd; helper = d; } }
      if (!helper) return;
      // 두 수비수가 서로 다른 쪽(왼쪽/오른쪽 플랭크)에서 트랩하도록 배정
      const own = this.ownHoop(side);
      const dx = own.x - carrier.x, dy = own.y - carrier.y, l = Math.hypot(dx, dy) || 1;
      const px = -dy / l, py = dx / l;
      const latP = (primary.x - carrier.x) * px + (primary.y - carrier.y) * py;
      const signP = latP >= 0 ? 1 : -1, signH = -signP;
      this.dbl = {
        side, primarySlot: primary.slot, helperSlot: helper.slot, held: true, heldT: 0, t: 1.8, active: true,
        sideSign: { [primary.slot]: signP, [helper.slot]: signH }, trapT: 0, closeT: 0
      };
      this.dblCd = 1.0;
      if (side === 'home') this.toast('더블팀! ' + primary.name + ' + ' + helper.name + ' 트랩', 'good');
      this.emit({ type: 'doubleTeam', side, primary: primary.name, helper: helper.name, primarySlot: primary.slot, helperSlot: helper.slot });
      SFX.ui();
    }
    // 버튼 해제: 길게 홀드했으면 즉시 해제(헬프 수비수 즉시 자기 매치업 복귀), 짧게 눌렀으면(스와이프·탭) 1.8초 타이머 유지
    releaseDoubleTeam(side) {
      const d = this.dbl; if (!d || (side && d.side !== side)) return;
      if ((d.heldT || 0) >= 0.45) this.endDoubleTeam('release');
      else { d.held = false; d.t = Math.max(d.t || 0, 1.8 - (d.heldT || 0)); }
    }
    endDoubleTeam(reason) {
      const d = this.dbl; if (!d) return;
      const helper = this.teams[d.side] && this.teams[d.side].start[d.helperSlot];
      if (helper) { helper.returnT = 1.25; helper.handsUp = false; helper.tight = false; helper.handsUp = false; helper.screenHold = false; }
      this.dbl = null;
      this.dblCd = Math.max(this.dblCd || 0, reason === 'release' ? 0.9 : 0.5);
      this.emit({ type: 'doubleTeamEnd', reason: reason || 'end' });
    }
    isDoubleTeamDefender(p) { const d = this.dbl; return !!(d && p && d.side === p.side && (p.slot === d.primarySlot || p.slot === d.helperSlot)); }
    isTrappedCarrier(p) { const d = this.dbl; return !!(d && p && this.ball.carrier === p && p.side !== d.side && this.state === 'live'); }
    // 두 수비수가 볼 핸들러 양옆(골대 쪽 플랭크)에서 트랩할 목표 좌표
    trapTarget(p) {
      const d = this.dbl; const c = this.ball.carrier; if (!d || !c || !p) return null;
      const own = this.ownHoop(d.side);
      const dx = own.x - c.x, dy = own.y - c.y, l = Math.hypot(dx, dy) || 1;
      const fx = dx / l, fy = dy / l, px = -fy, py = fx;
      const s = (d.sideSign && d.sideSign[p.slot]) || 1;
      // 두 수비수가 서로 다른 플랭크에서 몸이 겹치지 않게(충돌 반경 밖) 붙는다
      return { x: clamp(c.x + fx * 1.28 + px * s * 1.48, 0.6, 93.4), y: clamp(c.y + fy * 1.28 + py * s * 1.48, 0.6, 49.4) };
    }
    context() {
      if (this.state === 'ft') return 'ft';
      if (this.state === 'inbound') return this.inboundSide === 'home' ? 'inbound' : 'def';
      if (this.state === 'over') return 'over';
      return this.poss === 'home' ? (this.ctrlP && this.ctrlP.hasBall ? 'off-has' : 'off-ball') : 'def';
    }

    // ───────────────────────── user actions ─────────────────────────
    onShootDown() {
      if (this.state === 'ft') { this.ftShootDown(); return; }
      if (this.state === 'inbound') { if (this.inboundSide === 'home') this.doInboundPass(); return; }
      if (this.state === 'loose' || this.state === 'shot' || this.state === 'made') { if (this.ctrlP) this.jump(this.ctrlP); return; }
      if (this.state !== 'live') return;
      const p = this.ctrlP; if (!p) return;
      if (this.poss === 'home' && p.hasBall) {
        // v4.0.0: 드래그 없이 누르면 점프슛(거리에 따라 미드/3점) — 드래그하면 onShotIntent 가 슛 종류를 바꾼다
        if (!p._shotIntent) p._shotIntent = 'jumpshot';
        this.startCharge(p, false);
      }
      else if (this.poss === 'home' && !p.hasBall) this.callForBall(p);
      else if (this.poss !== 'home') this.jump(p);
    }
    onShootUp() {
      if (this.state === 'ft') { this.ftShootUp(); return; }
      if (p_charging(this.ctrlP)) this.releaseShot(this.ctrlP);
    }
    // v4.0.0: 슛 버튼 드래그로 슛 종류 선택 — 차징 중에도 즉시 미터·성공률·동작이 바뀐다
    onShotIntent(kind) {
      const p = this.ctrlP; if (!p || !p.charge || p.charge.ai || p.charge.isFT) return;
      if (this.state !== 'live' || !p.hasBall) return;
      if (p._shotIntent === kind) return;
      p._shotIntent = kind;
      this._applyShotIntent(p);
    }
    _applyShotIntent(p) {
      const c = p.charge; if (!c || c.ai || c.isFT) return;
      const estType = this.shotTypeFor(p);
      const r = this.ratingFor(p, estType); const mp = this.meterParams(r, estType);
      c.type = estType; c.rating = r; c.g = mp.g; c.win = mp.win; c.dur = this.durFor(estType);
      p._fin = (estType === 'dunk' || estType === 'layup') ? estType : null;
      this.emit({ type: 'shotintent', name: p.name, shotType: estType, intent: p._shotIntent });
    }
    _remoteShootDown(p) {
      if (this.state === 'ft') { if (this.ft && this.ft.shooter === p) this.ftShootDown(); return; }
      if (this.state === 'inbound') { if (this.inboundSide === 'away') this.doInboundPassFor('away'); return; }
      if (this.state === 'loose' || this.state === 'shot' || this.state === 'made') { this.jump(p); return; }
      if (this.state !== 'live') return;
      if (this.poss === 'away' && p.hasBall) this.startCharge(p, false);
      else if (this.poss === 'away') this.callForBall(p);
      else this.jump(p);
    }
    _remoteShootUp(p) {
      if (this.state === 'ft') { if (this.ft && this.ft.shooter === p) this.ftShootUp(); return; }
      if (p.charge && !p.charge.ai) this.releaseShot(p);
    }
    onJumpDown() {
      if (this.state !== 'live' && this.state !== 'loose' && this.state !== 'shot') return;
      const p = this.ctrlP; if (!p) return;
      if (this.state === 'live' && this.poss === 'home' && p.hasBall) { this.startCharge(p, false); return; }
      this.jump(p);
    }
    onPassDown() {
      if (this.state === 'inbound') { if (this.inboundSide === 'home') this.doInboundPass(); return; }
      if (this.state !== 'live') return;
      const p = this.ctrlP; if (!p) return;
      if (this.poss === 'home') {
        if (p.hasBall) { const t = this.bestPassTarget(p); if (t !== null) this.doPass(p, t); }
        else this.callForBall(p);
      } else this.switchDefender();
    }
    onLobDown() {
      if (this.state !== 'live') return;
      const p = this.ctrlP; if (!p) return;
      if (this.poss === 'home' && p.hasBall) this.doLob(p);
      else if (this.poss !== 'home') this.switchDefender();
    }
    onPnrDown() {
      if (this.state !== 'live') return;
      const p = this.ctrlP; if (!p) return;
      if (this.poss === 'home' && p.hasBall) this.callPnR(p);
    }
    onTimeout() {
      if (this.state !== 'live' || this.poss !== 'home' || this.timeouts.home <= 0) return;
      this.timeouts.home--; this.freeze = 1.4;
      for (const p of this.home) p.stamina = Math.min(1, p.stamina + 0.35);
      this.toast('타임아웃! 스태미나 회복', 'info');
      SFX.whistle();
    }
    onDribbleMove(kind, fromWheel) {
      if (this.state !== 'live' || this.poss !== 'home') return;
      const p = this.ctrlP; if (!p) return;
      if (fromWheel) {
        const def = DRIBBLE_KINDS[kind] || null;
        if (!def) return;
        const stars = p.stars || 3;
        if (stars < def.minStars) {
          this.toast('🔒 ' + def.name + ' — ' + (def.minStars === 3 ? '★★★' : '★★') + ' 카드에서 해금! (현재 ' + ('★'.repeat(stars)) + ')', 'warn');
          SFX.ui(); return;
        }
      }
      this.dribbleMove(p, kind);
    }
    // ── v4.0.0: 개인기 물리 파라미터 ────────────────────────────────────────────
    //  민첩성(agi) · 밸런스(bal) · 속력(spd) · 가속력(acc) (+드리블 handle) 이 강화·시너지 반영값으로 적용된다.
    //  낮으면 둔하고 느리게(짧은 이동·긴 동작·긴 쿨다운·낮은 제침 확률), 높으면 빠르고 민첩하게(긴 이동·짧은 동작·높은 앵클브레이커 확률).
    dribFactor(p) {
      const a = this.eff(p) || {};
      const agi = (a.agi !== undefined) ? a.agi : clamp((a.handle !== undefined ? a.handle : (a.speed || 70)) * 0.9 + (a.speed || 70) * 0.1, 40, 99);
      const bal = (a.bal !== undefined) ? a.bal : 70;
      const spd = (a.spd !== undefined) ? a.spd : (a.speed !== undefined ? a.speed : 70);
      const acc = (a.acc !== undefined) ? a.acc : (a.speed !== undefined ? a.speed : 70);
      const handle = (a.handle !== undefined) ? a.handle : 60;
      const q = agi * 0.34 + bal * 0.16 + spd * 0.26 + acc * 0.24;   // 40..99
      const f = clamp(0.62 + (q - 40) / 59 * 0.74, 0.58, 1.42);
      const hv = clamp(0.85 + (handle - 60) * 0.0035, 0.78, 1.0);
      return { f, q, agi, bal, spd, acc, handle, hv };
    }
    dribbleParams(p, kind) {
      const def = DRIBBLE_KINDS[kind] || DRIBBLE_KINDS.cross;
      const df = this.dribFactor(p);
      const f = df.f;
      const burstV = def.burstV * Math.pow(f, 1.35);
      const burstT = def.burstT * clamp(1.20 - 0.30 * f, 0.78, 1.15);
      const dur = def.moveT * clamp(1.22 - 0.28 * f, 0.80, 1.10);
      const cd = def.cd * clamp(1.45 - 0.45 * f, 0.65, 1.25);
      const stunChance = clamp(def.stun * (0.35 + 0.65 * f * df.hv), 0.05, 0.95);
      const stunTime = def.stunTime * (0.80 + 0.35 * f);
      return {
        kind, name: def.name, f, q: df.q, agi: df.agi, bal: df.bal, spd: df.spd, acc: df.acc, handle: df.handle,
        dur, burstV, burstT, dist: burstV * burstT, cd, stunChance, stunTime, range: def.range, minStars: def.minStars
      };
    }
    dribbleMove(p, kind) {
      if (this.state !== 'live' || !p || !p.hasBall) return;
      const def = DRIBBLE_KINDS[kind]; if (!def) return;
      if ((p.skillCd || 0) > 0) return;
      if (def.legacy && p.burstT > 0.3) return;
      const side = p.side;
      if (p.gathered) { this.violation(side, '더블 드리블 바이얼레이션!'); return; }
      const hoop = this.attackHoop(side), dir = this.attackDir(side);
      const dd = this.nearestOpp(p);
      const prm = this.dribbleParams(p, kind);
      // facing basis (toward hoop or current facing)
      let nx = p.fx, ny = p.fy; if (!isFinite(nx) || (nx === 0 && ny === 0)) { nx = dir; ny = 0; }
      const px = -ny, py = nx; // left/right of facing
      let bvx, bvy;
      if (def.away) { // stepback — away from the hoop
        const a = Math.atan2(p.y - hoop.y, p.x - hoop.x);
        bvx = Math.cos(a) * prm.burstV; bvy = Math.sin(a) * prm.burstV;
      } else {
        const latSign = (p.y < 25 ? 1 : -1) * ((Math.random() < 0.25) ? -1 : 1);
        bvx = (px * latSign * def.lateral + nx * def.fwd) * prm.burstV;
        bvy = (py * latSign * def.lateral + ny * def.fwd) * prm.burstV;
      }
      p.moveT = prm.dur; p.moveKind = kind;
      p.burstVx = bvx; p.burstVy = bvy; p.burstT = prm.burstT;
      p.skillCd = prm.cd; p.skillKind = kind; p.skillPower = prm.f;
      if (def.stepback) p.stepbackT = prm.dur * 1.25;
      if (def.spin) p.spinT = prm.dur * 0.95;
      if (kind === 'turnaround') p.spinT = prm.dur * 0.9;
      if (kind === 'doubleclutch') p.dclutchT = prm.dur;
      if (kind === 'inandout') p.inoutT = prm.dur;
      if (kind === 'behindback') p.behindT = prm.dur;
      p.stealCd = Math.max(p.stealCd, 0.22);
      // 수비수 제침(앵클 브레이커 / 공간 창출) — 민첩성·밸런스·속력·가속력·드리블에 비례
      let ankle = false;
      if (dd.d < prm.range && Math.random() < prm.stunChance) {
        dd.p.stun = Math.max(dd.p.stun, prm.stunTime);
        ankle = true;
        this.emit({ type: 'ankle', name: p.name, defender: dd.p.name, skill: def.name, chance: prm.stunChance });
      }
      this.emit({ type: 'move', text: def.name + '!' + (ankle ? ' 앵클 브레이커!' : ''), kind, ankle, f: prm.f });
      SFX.squeak();
    }
    onIconPass(i) {
      if (this.state !== 'live' || this.poss !== 'home') return;
      const p = this.ctrlP; if (!p || !p.hasBall) return;
      if (i === p.slot) return;
      this.doPass(p, i);
    }
    callForBall(p) {
      if (this.lockSlot === null) return;
      this.callBallT = 1.2;
      this.emit({ type: 'move', text: '공 요청!' });
    }
    switchDefender() {
      if (this.lockSlot !== null) return;
      // cycle to next defender sorted by distance to ball
      const arr = this.home.map((p, i) => ({ i, d: Math.hypot(p.x - this.ball.x, p.y - this.ball.y) })).sort((a, b) => a.d - b.d);
      let cur = arr.findIndex(o => o.i === this.ctrl);
      const next = arr[(cur + 1) % arr.length];
      this.setCtrl(next.i);
      SFX.ui();
    }
    jump(p) {
      if (p.jumpT > 0 || p.stun > 0.2) return;
      p.jumpT = 0.58; p.jumping = true; p.jumpMax = 1.7 + (p.attrs.height - HEIGHT_REF) * 0.4;
    }

    // one bounce in seconds — the 3D hand and the dribble sound use the same clock
    dribPeriod(p) { return p.sprinting ? 0.43 : ((p.moveT || 0) > 0 ? 0.40 : 0.53); }

    // ───────────────────────── shooting ─────────────────────────
    shotTypeFor(p) {
      const hoop = this.attackHoop(p.side), d = dst(p, hoop);
      const a = this.eff(p);
      const sp = Math.hypot(p.vx, p.vy);
      // v4.0.0: 슛 버튼 드래그로 고른 슛 의도가 최우선 — 거리·위치에 맞게 자연스럽게 연결/보정
      const intent = p._shotIntent || null;
      if (intent) {
        const three = this.isThree(p.x, p.y, p.side);
        if (intent === 'dunk') {
          if (d <= 8.5) return 'dunk';                       // 링 근처 → 덩크
          if (d <= 14) return 'floater';                     // 3점 라인 밖 → 가까이 파고들면 덩크, 아니면 플로터로 연결
          return three ? 'three' : 'mid';
        }
        if (intent === 'layup') return d <= 12 ? 'layup' : (d <= 18 ? 'floater' : (three ? 'three' : 'mid'));
        if (intent === 'floater') return d <= 20 ? 'floater' : (three ? 'three' : 'mid');
        if (intent === 'hook') return d <= 13 ? 'hook' : (d <= 18 ? 'floater' : (three ? 'three' : 'mid'));
        if (intent === 'jumpshot') return three ? 'three' : 'mid';
      }
      if (d < 7.6 && p._fin && (p.charge || p._finT === this.gameTime)) return p._fin;
      if (d < 7.2) {
        const od = this.nearestOpp(p).d; const size = Math.max(0, (a.height || 6.5) - 6.5) * 0.5;
        const ai = !this.isControlled(p), pd = clamp((a.dunk - (ai ? 76 : 64)) / (ai ? 42 : 30) + size * (ai ? 0.6 : 1) + (sp > 7 ? 0.14 : sp < 3 ? -0.25 : 0) - (od < 2.4 ? 0.22 : 0) + (od > 6 ? 0.25 : 0), 0, 0.94);
        return (a.dunk >= 62 && p.stamina > 0.12 && this._rimRoll(p) < pd) ? 'dunk' : 'layup';
      }
      if (d < 13 && (sp > 7 || (p._floT !== undefined && this.gameTime - p._floT < 1.1))) return 'floater';
      if (this.isThree(p.x, p.y, p.side)) return 'three';
      return 'mid';
    }
    _rimRoll(p) { if (p._rollT !== this.looseId + ':' + Math.floor(this.gameTime / 1.5)) { p._rollT = this.looseId + ':' + Math.floor(this.gameTime / 1.5); p._roll = Math.random(); } return p._roll; }
    ratingFor(p, type) {
      const a = this.eff(p);
      switch (type) {
        case 'three': return a.three; case 'mid': return a.mid; case 'layup': return a.layup;
        case 'dunk': return a.dunk;
        // v4.0.0: 슛 종류별 실제 능력치 — 플로터(floater) · 훅슛(close/골밑 + layup)
        case 'floater': return (a.floater !== undefined) ? a.floater : a.layup;
        case 'hook': { const close = (a.close !== undefined) ? a.close : a.layup; return Math.round(close * 0.65 + (a.layup || 60) * 0.35); }
        default: return a.mid;
      }
    }
    meterParams(rating, type) {
      const r = clamp(Number(rating) || 50, 25, 99);
      const g = clamp(0.70 + (r - 75) * 0.0012 + (type === 'three' ? 0.0 : 0.01), 0.6, 0.82);
      // v3.5.0: 슛 차징 안정 존(그린) 폭이 해당 슛 능력치에 비례 — 낮으면 좁게(약 4%), 높으면 넓게(약 18%)
      //   능력치는 engineAttrs → effectiveAttrs(카드 강화 + 시너지 반영)에서 나온다.
      let win = clamp(0.020 + Math.max(0, r - 35) * 0.00115, 0.019, 0.092);
      if (type === 'three') win *= 0.94; else if (type === 'layup' || type === 'dunk') win = Math.min(0.096, win * 1.08); else if (type === 'floater' || type === 'hook') win = Math.min(0.094, win * 1.04);
      return { g, win };
    }
    durFor(type) {
      switch (type) { case 'dunk': return 0.42; case 'layup': return 0.48; case 'floater': return 0.54; case 'hook': return 0.58; case 'three': return 0.70; default: return 0.62; }
    }
    startCharge(p, isAI) {
      if (p.charge || this.state !== 'live' || !p.hasBall) return;
      p.gathered = false; p._fin = null;
      const estType = this.shotTypeFor(p); p._fin = estType === 'dunk' || estType === 'layup' ? estType : null;
      const r = this.ratingFor(p, estType);
      const mp = this.meterParams(r, estType);
      const dur = this.durFor(estType);
      p.charge = { t: 0, m: 0, dur, g: mp.g, win: mp.win, rating: r, type: estType, ai: isAI, green: false };
      if (isAI) {
        // AI release timing: green chance rises with rating and difficulty
        const gc = clamp(0.16 + (r - 65) * 0.005, 0.08, 0.6) * (p.side === 'away' ? (0.75 + this.diff.aiReact * 0.22) : 1);
        const err = Math.random() < gc ? rnd(-mp.win * 0.7, mp.win * 0.7) : rnd(mp.win * 1.05, 0.26) * (Math.random() < 0.6 ? 1 : -1);
        p.charge.releaseM = clamp(mp.g + err, 0.05, 1.2);
      }
      p.jumping = false; p.jumpT = 0;
      if (p.side === 'away' || this.lockSlot !== null) { /* ok */ }
      // defenders react: raise hands / jump
      for (const o of this.opp(p.side)) {
        const d = dst(o, p);
        if (d < 5.5 && o.jumpT <= 0) {
          o.handsUp = o.stun <= 0 && (o.side === 'away' ? Math.random() < 0.55 * this.diff.aiReact : !this.isControlled(o));
          if (!this.isControlled(o) && d < 3.6 && Math.random() < 0.42 * (o.side === 'away' ? this.diff.aiReact : 1)) { o.jumpT = 0.55; o.jumping = true; o.jumpMax = 1.7 + (o.attrs.height - HEIGHT_REF) * 0.4; }
        }
      }
    }
    // v4.0.0: 블록 확률 — 리치(키·점프력) 상향 + 점프 타이밍(상승~정점) 보너스 + 거리 감쇠
    blockParams(blocker, shooter, type, blockerD) {
      const ba = this.eff(blocker);
      const reach = 2.55 + (ba.height - HEIGHT_REF) * 0.95 + 2.35 + (((ba.vertical || 70) - 70) * 0.014);
      const jt = blocker.jumpT || 0, phase = clamp(1 - jt / 0.58, 0, 1); // 0 점프 시작 → 1 착지
      const inReach = blockerD < reach;
      let timing = 0.9;
      if (phase >= 0.10 && phase <= 0.80) timing = 1.28;      // 상승~정점 = 좋은 타이밍
      else if (phase > 0.80) timing = 0.72;                    // 늦은 타이밍(내려오는 중)
      let base = 0.10 + 0.56 * ((ba.block - 55) / 44);
      base = clamp(base, 0.05, 0.68);
      let chance = base * timing * (type === 'dunk' ? 0.55 : (type === 'three' || type === 'mid' ? 1.0 : 0.80));
      if (inReach) chance *= clamp(1 - Math.max(0, blockerD - reach * 0.55) / (reach * 0.45) * 0.45, 0.55, 1);
      chance = clamp(chance, 0.03, 0.80);
      return { reach, inReach, chance, timing, phase };
    }
    releaseShot(p) {
      const c = p.charge; if (!c) return;
      p.charge = null; p._finT = this.gameTime;
      if (this.state !== 'live' || !p.hasBall) return;
      if (!c.ai && c.m < 0.12) { this.toast('페이크! (이제 슛 또는 패스만 — 드리블하면 더블 드리블)', 'info'); p.gathered = true; p.gatherX = p.x; p.gatherY = p.y; p.fakeT = 0.5; SFX.ui(); return; }


      const side = p.side, dir = this.attackDir(side), hoop = this.attackHoop(side);
      const a = this.eff(p);
      const d = dst(p, hoop);
      let type = this.shotTypeFor(p);
      if (c.isFT) type = 'ft';
      p._shotIntent = null; // 다음 슛을 위해 드래그 의도 초기화
      // v2.1.0 stage 1: jump shot rises off the floor; follow-through held ~0.4s after release
      p.followT = 0.68; p.lastShotType = type;
      if (type === 'three' || type === 'mid') { p.jumpT = 0.56; p.jumping = true; p.jumpMax = 1.05 + Math.max(0, (a.height - HEIGHT_REF)) * 0.28; }
      else if (type === 'hook') { p.jumpT = 0.54; p.jumping = true; p.jumpMax = 1.25 + Math.max(0, (a.height - HEIGHT_REF)) * 0.28; }
      else if (type === 'floater') { p.jumpT = 0.56; p.jumping = true; p.jumpMax = 1.55; }
      const rating = c.isFT ? a.ft : this.ratingFor(p, type);
      const mp = c.isFT ? this.meterParams(rating, 'mid') : this.meterParams(rating, type);
      const g = mp.g, win = mp.win;
      const off = Math.abs(c.m - g);
      const green = off <= win;
      // v3.5.0: 레이업·골밑슛(레이업·던크)은 타이밍이 어느 정도만 맞아도(안정 존 주변) 성공률이 완만하게 떨어진다
      const isFinish = (type === 'layup' || type === 'dunk' || type === 'hook');
      const finishSoft = isFinish ? 0.28 : (type === 'floater' ? 0.38 : 0.50);
      const qSpan = isFinish ? 0.42 : (type === 'floater' ? 0.36 : 0.30);
      const q = green ? 1 : clamp(1 - (off - win) / qSpan, 0, 0.85);
      const sp = Math.hypot(p.vx, p.vy);

      // contest from closest defenders
      let contest = 0, blocker = null, blockerD = 9;
      for (const o of this.opp(side)) {
        const dd = dst(o, p);
        if (dd < 8.2) {
          let cf = (1 - dd / 8.2) * 1.05;
          cf *= 0.5 + 0.5 * (o.handsUp ? 1 : 0);
          cf *= (o.jumpT > 0 ? 1.2 : 1);
          cf *= 0.55 + 0.45 * (this.eff(o).def / 99);
          if (p.stepbackT > 0) cf *= 0.45;
          if (type === 'dunk' || type === 'layup' || type === 'hook') cf *= 0.78;
          if (cf > contest) { contest = cf; blocker = o; blockerD = dd; }
        }
      }
      contest = clamp(contest, 0, 1);

      // shooting foul roll
      let fouled = false;
      if (blocker && blockerD < 3.4) {
        let fp = (blocker.tight ? 0.11 : 0.05) + (blocker.jumpT > 0 ? 0.08 : 0) + (blocker.handsUp ? 0.04 : 0);
        fp *= (type === 'three' ? 0.65 : (type === 'dunk' || type === 'layup' || type === 'floater' || type === 'hook' ? 1.15 : 1));
        if (type === 'dunk' && Math.random() < 0.10) fp += 0.1; // hard foul at the rim
        fouled = Math.random() < fp && blocker.fouls < 6;
      }
      // block roll — v4.0.0: 블록 판정 타이밍·거리·높이 범위 상향 (타이밍이 맞으면 블록이 잘 먹힌다)
      let blocked = false;
      if (blocker && blocker.jumpT > 0 && type !== 'ft') {
        const bp = this.blockParams(blocker, p, type, blockerD);
        if (bp.inReach) blocked = Math.random() < bp.chance;
      }

      // probability
      let prob;
      if (c.isFT) {
        prob = 0.60 + (rating - 70) * 0.006;
        if (green) prob = Math.min(0.97, prob + 0.24); else prob *= (0.55 + 0.45 * q);
        this.resolveFTShot(p, { green, prob, fouled: false, blocked: false, type: 'ft' });
        return;
      }
      const rn = clamp(rating, 30, 99) / 100;
      switch (type) {
        case 'three': prob = 0.14 + 0.52 * Math.pow(rn, 1.8); break;
        case 'mid': prob = 0.28 + 0.34 * Math.pow(rn, 1.5); break;
        // v3.5.0: 레이업·던크·골밑 플로터 상향 — 타이밍만 어느 정도 맞으면 잘 들어간다 (과도한 컨테스트·블록은 그대로 방어)
        case 'layup': prob = 0.52 + 0.42 * Math.pow(rn, 1.3); break;
        case 'dunk': prob = 0.74 + 0.25 * Math.pow(rn, 2); break;
        case 'floater': prob = 0.42 + 0.38 * Math.pow(rn, 1.3); break;
        case 'hook': prob = 0.46 + 0.42 * Math.pow(rn, 1.3); break; // v4.0.0: 훅슛 (골밑·레이업 능력치)
        default: prob = 0.3;
      }
      if (green) prob = prob * 1.2 + 0.17; else prob *= (1 - finishSoft + finishSoft * q);
      prob *= (1 - (isFinish ? 0.42 : 0.5) * contest);
      prob *= 0.82 + 0.18 * p.stamina;
      if (type === 'three' && d > 27) prob *= Math.max(0.5, 1 - (d - 27) * 0.06);
      if ((type === 'three' || type === 'mid') && sp > 9) prob *= 0.86;
      if (type === 'dunk' && sp < 3) prob *= 0.75;
      if (side === 'away' && !this.remote) prob += this.diff.aiShot;
      if (this.takeoverActiveOf(side) > 0) prob *= 1.12;
      // v4.1.0: 더블팀 트랩 압박 속 슛 성공률 저하
      if (this.isTrappedCarrier(p)) prob *= 0.70;
      prob = clamp(prob, 0.02, 0.97);

      const made = blocked ? false : (Math.random() < prob);
      const pts = type === 'three' ? 3 : 2;

      // stats
      p.stats.fga++; if (type === 'three') p.stats.tpa++;
      if (made) { p.stats.fgm++; if (type === 'three') p.stats.tpm++; }
      if (blocked) { blocker.stats.blk++; }

      if (green) { SFX.green(); this.emit({ type: 'green', name: p.name, side }); }

      // last pass tracker (assist)
      if (this.lastPass && this.lastPass.to === p && this.lastPass.side === side) {
        const dtPass = this.gameTime - this.lastPass.time;
        p._assistFrom = (dtPass < 7) ? this.lastPass.from : null;
        this.lastPass = null;
      } else { p._assistFrom = null; p._assistDrib = 0; }

      if (blocked) {
        // ball knocked loose
        SFX.block(); this.refArm = Math.max(this.refArm, 0.8); this.thrillT = Math.max(this.thrillT, 1.8);
        blocker.catchT = 0.4;
        this.emit({ type: 'block', name: blocker.name });
        const ang = rnd(0, Math.PI * 2);
        this.turnBallLoose(p.x + Math.cos(ang) * 1.2, p.y + Math.sin(ang) * 1.2, 7, 5, rnd(5, 8), p.side, { foul: fouled ? blocker : null });
        blocker.handsUp = false;
        if (fouled) { this.applyFoul(blocker, p, true, pts); }
        return;
      }
      this.lastShotFoul = fouled ? blocker : null;
      this.launchShot(p, { type, make: made, green, fouled, pts, contest, d, rating });
    }

    launchShot(p, info) {
      const hoop = this.attackHoop(p.side);
      const b = this.ball;
      p.hasBall = false; b.carrier = null; b.state = 'shot';
      const d = dst(p, hoop);
      // v2.2.0: gravity-true parabola (rise above the chord = g/8·t²) released from above the head
      const jumper = info.type === 'three' || info.type === 'mid' || info.type === 'hook', dur = clamp(0.74 + d * 0.019, 0.74, 1.5);
      const arc = jumper ? 4.03 * dur * dur : 1.5;
      b.shot = Object.assign({ p, sx: p.x, sy: p.y, sz: ((p.attrs && p.attrs.height) || 6.5) + (jumper ? 2.1 : 1.8), hoop, t: 0, dur, arc, fouled: info.fouled, blocker: this.lastShotFoul || null }, info);
      this.state = 'shot'; this.buzzerPending = this.clock <= 0;
      p.paintT = 0;
      // everyone crashes the glass (reaction delay by rebound rating)
      for (const q of this.all()) {
        const a = this.eff(q);
        q.rebT = clamp((1 - a.reb / 115) * 0.34, 0.0, 0.4) + rnd(0, 0.07);
        // v2.2.0 FIX: everybody reacts to the basket that is being shot at (defenders used to run to the other end)
        const onOff = q.side === p.side, sd = this.attackDir(p.side); let cx, cy;
        if (q === p) { const k = clamp(d / 30, 0.1, 0.5); cx = lerp(p.x, hoop.x - sd * 6, k * 0.5); cy = lerp(p.y, 25, k * 0.5); }
        else if (onOff && q.slot <= 1) { cx = hoop.x - sd * rnd(24, 30); cy = lerp(q.y, 25, 0.35); } // guards balance the floor
        else {
          const side = q.y < 25 ? -1 : 1, ang = rnd(0.15, 1.15), rr = onOff ? rnd(4.5, 8.5) : rnd(3, 6.2);
          cx = hoop.x - sd * Math.cos(ang) * rr; cy = clamp(25 + side * Math.sin(ang) * rr, 3, 47);
          if (!onOff && q.slot === 0) { cx = hoop.x - sd * 16; cy = lerp(q.y, 25, 0.5); }
        }
        q.crash = { x: cx, y: cy };
      }
      // nearest AI defenders jump visually to contest
      for (const o of this.opp(p.side)) {
        if (!this.isControlled(o) && o.jumpT <= 0 && dst(o, p) < 4.2 && Math.random() < 0.5 * (o.side === 'away' ? this.diff.aiReact : 1)) {
          o.jumpT = 0.5; o.jumping = true; o.jumpMax = 1.7 + (o.attrs.height - HEIGHT_REF) * 0.4;
        }
      }
      SFX.pass();
      this.emit({ type: 'shot', name: p.name, side: p.side, shotType: info.type });
    }

    resolveFTShot(p, r) {
      // executed from FT flow — see updateFT (inline implementation)
    }

    // ───────────────────────── passing ─────────────────────────
    // v3.1.0: 패스 — 조이스틱(입력) 방향의 아군을 우선 선택, 중립이면 가장 가까운/유리한 아군
    bestPassTarget(p, inpO) {
      const inp = inpO || this.userInputDir();
      const hasDir = Math.abs(inp.x) + Math.abs(inp.y) > 0.3;
      const dir = this.attackDir(p.side);
      let best = null, bestScore = -1e9;
      for (const m of this.teams[p.side].start) {
        if (m === p) continue;
        const dx = m.x - p.x, dy = m.y - p.y, d = Math.hypot(dx, dy) || 1;
        let sc = 0;
        const od = this.nearestOpp(m).d;
        if (hasDir) {
          const dot = ((dx / d) * inp.x + (dy / d) * inp.y) / (Math.hypot(inp.x, inp.y) || 1);
          sc += dot * 12;
          if (dot < 0.15) sc -= 6;
          sc -= d * 0.02;
          sc += Math.min(4, od) * 0.18;
        } else {
          sc -= d * 0.075;
          sc += Math.min(4, od) * 0.5;
          sc += (m.x - p.x) * dir * 0.03;
        }
        // v4.1.0: 픽앤롤/픽앤팝 — 스크린 후 롤/팝 중인 스크리너에게 패스가 자연스럽게 우선 연결
        if (this.pnr && this.pnr.side === p.side && this.pnr.handler === p && this.pnr.stage !== 'set' && m.slot === this.pnr.slot) sc += 9;
        if (sc > bestScore) { bestScore = sc; best = m.slot; }
      }
      return best;
    }
    doPass(p, targetSlot) {
      if (!p.hasBall || this.state !== 'live') return;
      p.gathered = false;
      const t = this.teams[p.side].start[targetSlot];
      if (!t || t === p) return;
      const b = this.ball;
      p.hasBall = false; b.carrier = null; b.state = 'pass';
      t.passTarget = true;
      b.pass = { from: p, to: t, x: p.x, y: p.y, t: 0, dur: Math.max(0.16, Math.hypot(t.x - p.x, t.y - p.y) / 40), lob: false, checked: false };
      this.lastPass = { from: p, to: t, side: p.side, time: this.gameTime };
      SFX.pass();
      if (p.side === 'home' && this.lockSlot === null) this.setCtrl(t.slot);
      if (p.side === 'home' && this.lockSlot !== null && t.slot !== this.lockSlot) this.setCtrl(this.lockSlot);
    }
    doInboundPassFor(side) {
      if (this.state !== 'inbound' || this.inboundSide !== side) return;
      const inb = this.inbounder; if (!inb) return;
      if (!this.inbReady) { this.inbQueued = true; return; } // pressed early: pass as soon as he has the ball
      inb.hasBall = false;
      const t = this.inbReceiver || this.teams[side].start[0];
      this.ball.carrier = null; this.ball.state = 'pass';
      t.passTarget = true;
      this.ball.pass = { from: inb, to: t, x: inb.x, y: inb.y, t: 0, dur: Math.max(0.2, Math.hypot(t.x - inb.x, t.y - inb.y) / 34), lob: false, inbound: true };
      this.state = 'live';
      this.backcourtT = 8; this.backcourtDone = false; this.shotClock = 24;
      SFX.pass();
      if (side === 'home') { if (this.lockSlot === null) this.setCtrl(t.slot); else this.setCtrl(this.lockSlot); }
    }
    doInboundPass() { this.doInboundPassFor('home'); }
    doLob(p) {
      if (!p.hasBall || this.state !== 'live') return;
      const dir = this.attackDir(p.side), hoop = this.attackHoop(p.side);
      // target = teammate closest to the hoop (ideally cutting)
      let best = null, bd = 1e9;
      for (const m of this.teams[p.side].start) {
        if (m === p) continue;
        const d = dst(m, hoop) - (m.slot >= 3 ? 4 : 0);
        if (d < bd) { bd = d; best = m; }
      }
      if (!best) return;
      p.hasBall = false; this.ball.carrier = null; this.ball.state = 'pass';
      p.gathered = false;
      best.passTarget = true;
      const tx = this.attackDir(p.side) > 0 ? Math.min(hoop.x - 1.5, best.x + 3) : Math.max(hoop.x + 1.5, best.x - 3);
      this.ball.pass = { from: p, to: best, x: p.x, y: p.y, t: 0, dur: 0.62, lob: true, tx, ty: hoop.y + (best.y < hoop.y ? -2.5 : 2.5), checked: false };
      this.lastPass = { from: p, to: best, side: p.side, time: this.gameTime };
      SFX.pass();
      if (p.side === 'home' && this.lockSlot === null) this.setCtrl(best.slot);
    }
    // v4.1.0: 진짜 픽앤롤 / 픽앤팝 — 빅맨(C/PF) 최우선으로 스크리너를 부르고, 3점 능력치에 따라 롤/팝을 자동 선택
    pickScreener(handler) {
      const arr = this.teams[handler.side].start;
      const tier = m => { const pos = m.pos || ''; return (pos === 'C' || pos === 'PF') ? 3 : (pos === 'SF' ? 2 : 1); };
      let best = null, bt = -1, bd = 1e9;
      for (const m of arr) {
        if (m === handler) continue;
        const t = tier(m), dd = dst(m, handler);
        if (t > bt || (t === bt && dd < bd)) { bt = t; bd = dd; best = m; }
      }
      return best;
    }
    pickRollOrPop(screener) {
      const a = this.eff(screener) || screener.attrs || {};
      const three = (a.three !== undefined) ? a.three : (screener.attrs && screener.attrs.three) || 50;
      // 스트레치 빅맨/포워드(3점 >= 70)는 팝, 인사이더/저 3점 빅맨은 롤
      return (three >= 70) ? 'pop' : 'roll';
    }
    callPnR(p) {
      if (this.state !== 'live' || !p || !p.hasBall) return;
      if (this.pnr && this.pnr.side === p.side && this.pnr.handler === p) {
        // 한 번 더 누르면 롤 ↔ 팝 수동 전환 (스크린부터 다시)
        this.pnr.mode = this.pnr.mode === 'roll' ? 'pop' : 'roll';
        this.pnr.stage = 'set'; this.pnr.t = 0; this.pnr.setT = 0; this.pnr.set = false; this.pnr.hit = false; this.pnr.target = null;
        this.emit({ type: 'move', text: this.pnr.mode === 'roll' ? '픽앤롤 · 롤' : '픽앤팝 · 팝' });
        SFX.ui();
        return;
      }
      const scr = this.pickScreener(p); if (!scr) return;
      const mode = this.pickRollOrPop(scr);
      const a = this.eff(scr) || {}; const three = (a.three !== undefined) ? a.three : (scr.attrs && scr.attrs.three) || 50;
      this.pnr = { side: p.side, handler: p, slot: scr.slot, mode, stage: 'set', t: 0, setT: 0, set: false, hit: false, target: null, screenTarget: null };
      this.emit({ type: 'pnr', side: p.side, scr: scr.name, slot: scr.slot, pos: scr.pos, mode, three });
      if (this.isControlled(p)) { this.emit({ type: 'move', text: '스크린! → ' + (mode === 'pop' ? '팝!' : '롤!') }); SFX.ui(); }
    }

    // ───────────────────────── defense actions ─────────────────────────
    // v4.0.0: 스틸 성공률·파울 위험 — 깔끔한 스틸 범위(2.3ft 이내)는 성공률↑·파울↓, 먼 리치(2.8ft 밖)는 파울 위험↑
    stealParams(p, h, d) {
      const a = this.eff(p), ha = this.eff(h);
      let sp = 0.16 + (a.steal - ha.handle) * 0.004 + (a.def - 70) * 0.0018;
      if (h.charge) sp += 0.05; if (h.stun > 0) sp += 0.15;
      if (d <= 2.3) sp += 0.03;
      sp = clamp(sp, 0.04, 0.46);
      let fp = d <= 2.3 ? 0.06 : (d <= 2.8 ? 0.10 : 0.16);
      if (h.charge) fp *= 0.80;
      // v4.1.0: 더블팀 트랩 속 볼 핸들러 — 스틸·턴오버 확률 상승, 파울 위험은 낮게
      if (this.isTrappedCarrier(h)) { sp = clamp(sp + 0.10, 0.04, 0.55); fp *= 0.78; }
      return { chance: sp, foulChance: clamp(fp, 0, 0.30) };
    }
    trySteal(p) {
      if (p.stealCd > 0 || this.state !== 'live') return;
      const b = this.ball;
      if (!b.carrier || b.carrier.side === p.side) return;
      const h = b.carrier;
      p.stealCd = 0.65; p.stealT = 0.36;
      const d = dst(p, h);
      if (d > 3.4) { p.stun = Math.max(p.stun, 0.12); return; }
      const pr = this.stealParams(p, h, d);
      if (Math.random() < pr.chance) {
        h.hasBall = false; h.charge = null;
        p.hasBall = true; b.carrier = p; b.state = 'held';
        p.stats.stl++; h.stats.tov++;
        this.setPossession(p.side, 'steal');
        if (p.side === 'home') this.setCtrl(p.slot);
        SFX.steal(); this.emit({ type: 'steal', name: p.name, side: p.side });
        this.addTakeover('def', 13, p.side);
      } else {
        p.stun = Math.max(p.stun, 0.3);
        h.burstVx = h.fx * 14; h.burstVy = h.fy * 14; h.burstT = 0.25;
        // reach-in foul risk (v4.0.0: 범위·확률 모두 축소)
        if (Math.random() < pr.foulChance) this.foul(p, h, false);
        else if (this.isControlled(p)) { SFX.ui(); this.emit({ type: 'move', text: '스틸 실패' }); }
      }
    }

    // ───────────────────────── possession & clock ─────────────────────────
    setPossession(side, reason) {
      this.poss = side; this.possN = (this.possN || 0) + 1;
      this.shotClock = 24; this.backcourtT = 8; this.backcourtDone = false;
      this.pnr = null;
      if (this.dbl) this.endDoubleTeam('possession'); // v4.1.0: 공수 전환 시 더블팀 해제 → 헬프 수비수 즉시 복귀
      for (const q of this.all()) { q.paintT = 0; q.gathered = false; }
      this.refArm = Math.max(this.refArm, 1.2);
      if (side === 'home') { const c = this.home.find(q => q.hasBall); if (c && this.lockSlot === null) this.setCtrl(c.slot); }
      else if (this.lockSlot === null) {
        // pick defender nearest ball carrier
        const c = this.ball.carrier;
        if (c) { let bs = 0, bd = 1e9; this.home.forEach((p, i) => { const d = Math.hypot(p.x - c.x, p.y - c.y); if (d < bd) { bd = d; bs = i; } }); this.setCtrl(bs); }
      }
    }
    // v3.1.0: 파울·바이얼레이션 지점 → 인바운드 위치 (사이드라인 / 홈·원정 베이스라인)
    deriveInboundLoc(side, spot) {
      if (!spot) return null;
      const x = clamp(spot.x, 1, 93), y = clamp(spot.y, 1, 49);
      const leftBase = x <= 4.5, rightBase = x >= 89.5;
      if (leftBase || rightBase) {
        return { kind: 'baseline', end: leftBase ? 'left' : 'right', x: leftBase ? 0.6 : 93.4, y: clamp(y, 6, 44), label: leftBase ? '홈 베이스라인 인바운드' : '원정 베이스라인 인바운드' };
      }
      const top = y <= 25;
      return { kind: 'sideline', end: top ? 'top' : 'bottom', x: clamp(x, 3, 91), y: top ? 0.6 : 49.4, label: top ? '사이드라인(위쪽) 인바운드' : '사이드라인(아래쪽) 인바운드' };
    }
    startInbound(side, reason, loc) {
      this.poss = side; this.state = 'inbound'; this.inboundSide = side; this.possN = (this.possN || 0) + 1;
      this.inboundT = 5.0; this.inboundAuto = (side === 'away' && !(this.remote && this.remote.side === 'away')) ? rnd(0.5, 1.1) : 2.4;
      this.ball.state = 'held'; this.ball.carrier = null; this.ball.shot = null; this.ball.pass = null; this.shotClock = 24;
      const dir = this.attackDir(side), hoop = this.attackHoop(side);
      this.pnr = null;
      // offense formation — v2.2.0: the nearest big man takes the ball out, the point guard receives it
      const off = this.teams[side].start, def = this.teams[other(side)].start;
      const baseX = side === 'home' ? -1.1 : 95.1, farBase = p => Math.hypot(p.x - baseX, p.y - 25);
      let inb = off[4]; if (farBase(off[3]) + 4 < farBase(off[4])) inb = off[3];
      if (this.lockSlot !== null && side === 'home' && inb.slot === this.lockSlot) inb = inb === off[4] ? off[3] : off[4];
      const recv = off[0]; this.inbSpots = []; let cut = false;
      const defTactic = this.defTactic(other(side));
      const press = defTactic === 'press';
      // v3.1.0: 데드볼 인바운드는 파울·바이얼레이션 위치를 따른다 (사이드라인 / 베이스라인)
      let useLoc = null;
      if ((reason === 'dead' || reason === 'violation') && loc) useLoc = loc;
      else if (reason === 'violation' && this.inboundLoc && this.inboundLoc.kind !== 'baseline') useLoc = this.inboundLoc;
      if (useLoc) {
        const loc0 = useLoc;
        this.inboundLoc = { kind: loc0.kind, end: loc0.end, x: loc0.x, y: loc0.y, label: loc0.label };
        if (loc0.kind === 'sideline') {
          const top = loc0.y <= 25; const sideY = top ? 0.5 : 49.5; const tw = top ? 1 : -1;
          const bx = clamp(loc0.x, 3, 91);
          this.inbSpots[inb.slot] = { x: bx, y: sideY };
          const offs = [{ dx: dir * 2.0, dy: tw * 8.0 }, { dx: dir * 9.5, dy: tw * 5.5 }, { dx: dir * 17, dy: tw * 12 }, { dx: -dir * 5, dy: tw * 5 }];
          let oi = 0;
          off.forEach(p => { if (p === inb) return; const o = offs[oi++]; this.inbSpots[p.slot] = { x: clamp(bx + o.dx, 2.5, 91.5), y: clamp(sideY + o.dy, 3, 47) }; });
        } else {
          const leftBase = loc0.end === 'left';
          this.inbSpots[inb.slot] = { x: leftBase ? 0.6 : 93.4, y: clamp(loc0.y, 6, 44) };
          let k = 1;
          off.forEach(p => { if (p === inb) return; const sp = INBOUND_SPOTS[k++]; this.inbSpots[p.slot] = { x: leftBase ? sp.d : 94 - sp.d, y: sp.y }; });
        }
        cut = true;
      } else {
        this.inboundLoc = { kind: 'baseline', end: side === 'home' ? 'left' : 'right', x: side === 'home' ? 0.6 : 93.4, y: 25, label: side === 'home' ? '홈 베이스라인 인바운드' : '원정 베이스라인 인바운드' };
        let k = 2;
        off.forEach((p, i) => { const sp = p === inb ? INBOUND_SPOTS[0] : p === recv ? INBOUND_SPOTS[1] : INBOUND_SPOTS[k++]; this.inbSpots[i] = { x: p === inb ? baseX : (side === 'home' ? sp.d : 94 - sp.d), y: sp.y }; });
        let far = 0; off.forEach((p, i) => { far = Math.max(far, Math.hypot(p.x - this.inbSpots[i].x, p.y - this.inbSpots[i].y)); });
        cut = reason === 'start' || reason === 'quarter' || farBase(inb) > 34 || far > 62;
      }
      this.cutN = (this.cutN || 0) + (cut ? 1 : 0);
      off.forEach((p) => { const sp = this.inbSpots[p.slot]; if (cut && sp) { p.x = sp.x; p.y = sp.y; p.vx = p.vy = 0; p.fx = this.attackDir(side); p.fy = 0; } p.hasBall = false; p.charge = null; p.paintT = 0; p.driving = false; p.gathered = false; p.passTarget = false; p.handsUp = false; p.tight = false; p.crash = null; p.rebT = 0; });
      def.forEach((p) => {
        const m = this.inbSpots[p.slot]; if (!m) return; const oh = this.ownHoop(p.side); const dx = oh.x - m.x, dy = oh.y - m.y; const l = Math.hypot(dx, dy) || 1;
        const g0 = press ? 3.0 : (m === this.inbSpots[inb.slot] ? 24 : 9);
        if (cut) { p.x = clamp(m.x + dx / l * g0, 1, 93); p.y = clamp(m.y + dy / l * (press ? 4 : 6), 1, 49); p.vx = p.vy = 0; p.fx = -this.attackDir(side); p.fy = 0; }
        p.hasBall = false; p.charge = null; p.handsUp = false; p.tight = false; p.paintT = 0; p.crash = null; p.rebT = 0;
      });
      this.inbounder = inb; this.inbReceiver = recv; this.inbReady = false; this.inbWait = 0; this.inbQueued = false;
      if (cut) this._inbReadyNow();
      if (this.lockSlot === null) this.setCtrl(side === 'home' ? inb.slot : this.nearestHomeDefender()); else this.setCtrl(this.lockSlot);
      this.emit({ type: 'inbound', side, kind: this.inboundLoc.kind, label: this.inboundLoc.label });
    }
    nearestHomeDefender() { const r = this.inbReceiver; let bs = 0, bd = 1e9; this.home.forEach((p, i) => { const d = r ? Math.hypot(p.x - r.x, p.y - r.y) : i; if (d < bd) { bd = d; bs = i; } }); return bs; }
    _inbReadyNow() { const inb = this.inbounder; if (!inb) return; this.inbReady = true; inb.hasBall = true; inb.charge = null; this.ball.carrier = inb; this.ball.state = 'held'; this.ball.x = inb.x; this.ball.y = inb.y; this.ball.z = 3; }
    beginDead(text, pending, delay) {
      this.state = 'dead'; this.deadT = delay || 1.15; this.pending = pending;
      // v3.1.0: 데드볼이 된 지점을 기록 → 인바운드 위치(사이드라인/베이스라인) 결정에 사용
      this.deadSpot = { x: clamp(Number(this.ball.x) || 47, 1, 93), y: clamp(Number(this.ball.y) || 25, 1, 49) };
      this.ball.carrier = null; this.ball.state = 'dead'; this.ball.shot = null; this.ball.pass = null; this.refArm = Math.max(this.refArm, 1.6);
      for (const q of this.all()) { q.hasBall = false; q.charge = null; q.passTarget = false; }
      if (text) this.toast(text, 'warn');
    }
    violation(side, text) {
      SFX.whistle(); this.refArm = Math.max(this.refArm, 1.9);
      const s = other(side);
      if (this.buzzerPending) { this.buzzerPending = false; this.endQuarter(); return; }
      this.beginDead(text, { type: 'inbound', side: s }, 1.2);
      this.emit({ type: 'violation', text, side });
    }
    applyFoul(defPlayer, offPlayer, shooting, pts) {
      this.refArm = Math.max(this.refArm, 1.9); this.thrillT = Math.max(this.thrillT, 0.5);
      defPlayer.fouls++; defPlayer.stats.pf++;
      this.teamFouls[defPlayer.side]++;
      if (this.teamFouls[defPlayer.side] === 5) this.toast(defPlayer.side === 'away' ? '상대 팀파울 5 — 보너스! 이후 파울은 자유투 2개' : '우리 팀파울 5 — 보너스 진입', 'warn');
      this.emit({ type: 'foul', name: defPlayer.name, side: defPlayer.side, fouls: defPlayer.fouls, teamFouls: this.teamFouls[defPlayer.side] });
      SFX.whistle();
      if (defPlayer.fouls >= 6) this.foulOut(defPlayer);
    }
    foul(defPlayer, offPlayer, shooting) {
      this.applyFoul(defPlayer, offPlayer, shooting);
      const bonus = this.teamFouls[defPlayer.side] > 4;
      if (shooting) return; // shooting fouls handled in shot resolution
      if (bonus) {
        this.beginDead('팀 파울 보너스! 자유투 2개', { type: 'ft', shooter: offPlayer, count: 2 }, 1.2);
      } else {
        this.beginDead('파울 — 상대 공', { type: 'inbound', side: offPlayer.side }, 1.1);
      }
    }
    foulOut(p) {
      const benchList = this.bench[p.side];
      const sub = benchList[this.subUsed[p.side]++];
      if (!sub) { return; }
      (this.gone = this.gone || { home: [], away: [] })[p.side].push({ name: p.name, pos: p.pos, ovr: p.ovr, number: p.number, slot: p.slot, stats: Object.assign({}, p.stats, { pf: 6 }) }); // v2.2.0 FIX: his line stays in the box score
      const out = p.name; p.name = sub.name; p.pos = sub.pos; p.ovr = sub.ovr; p.number = sub.number; p.attrs = Object.assign({}, sub.attrs);
      p.look = sub.look; p.prof = sub.prof || null; p.faceUrl = sub.faceUrl || null; p.stats = newStats(); p.fouls = 0; p.subbedIn = true;
      this.emit({ type: 'sub', text: '6반칙 퇴장: ' + out + ' → ' + p.name + ' 투입' });
    }
    addScore(side, pts, p) {
      this.score[side] += pts;
      if (p) p.stats.pts += pts;
      this.emit({ type: 'score', side, pts, name: p ? p.name : '', score: { home: this.score.home, away: this.score.away } });
    }
    addTakeover(kind, amt, side) {
      side = side || 'home';
      if (this.takeoverActiveOf(side) > 0) return;
      const tk = this.takeoverOf(side);
      tk[kind] = clamp(tk[kind] + amt, 0, 100);
      if (tk[kind] >= 100) {
        tk[kind] = 100;
        if (side === 'away') { this.takeoverActiveAway = 22; this.takeoverKindAway = kind; }
        else { this.takeoverActive = 22; this.takeoverKind = kind; }
        SFX.takeover(); this.thrillT = Math.max(this.thrillT, 2.4);
        this.emit({ type: 'takeover', kind, side });
        this.toast(side === 'away' ? '🔥 상대 팀 테이크오버 발동!' : '🔥 테이크오버 발동!', 'good');
      }
    }
    updateTakeover(dt) {
      if (this.takeoverActive > 0) {
        this.takeoverActive -= dt;
        if (this.takeoverKind) this.takeover[this.takeoverKind] = clamp(this.takeoverActive / 22 * 100, 0, 100);
        if (this.takeoverActive <= 0) { this.takeoverActive = 0; this.takeoverKind = null; }
      }
      if (this.takeoverActiveAway > 0) {
        this.takeoverActiveAway -= dt;
        if (this.takeoverKindAway) this.takeoverAway[this.takeoverKindAway] = clamp(this.takeoverActiveAway / 22 * 100, 0, 100);
        if (this.takeoverActiveAway <= 0) { this.takeoverActiveAway = 0; this.takeoverKindAway = null; }
      }
    }

    // ───────────────────────── game flow ─────────────────────────
    setupQuarterStart() {
      this.quarter = 1; this.clock = this.qLen; this.score = { home: 0, away: 0 };
      this.teamFouls = { home: 0, away: 0 };
      this.startSide = 'home';
      this.gameTime = 0;
      this.startInbound('home', 'start');
    }
    onClockZero() {
      if (this.state === 'shot') { this.buzzerPending = true; return; }
      if (this.state === 'made' || this.state === 'dead' || this.state === 'ft') return;
      this.endQuarter();
    }
    // v3.1.0: 쿼터·연장 종료 — 쿼터 수(qCount: 친구 매치 1~4쿼터)와 쿼터 버저
    endQuarter() {
      this.buzzerPending = false;
      SFX.quarterBuzzer();
      const tied = this.score.home === this.score.away;
      if (this.quarter >= this.qCount && !tied) { this.endGame(); return; }
      this.quarter++;
      this.clock = this.quarter > this.qCount ? this.otLen : this.qLen;
      this.teamFouls = { home: 0, away: 0 };
      this.timeouts = { home: Math.max(this.timeouts.home, 2), away: Math.max(this.timeouts.away, 2) };
      for (const q of this.all()) q.stamina = Math.min(1, q.stamina + 0.35);
      if (this.allowSubs) this.autoSubs();
      this.emit({ type: 'quarter', quarter: this.quarter, qCount: this.qCount, score: { home: this.score.home, away: this.score.away } });
      this.startInbound(this.quarter % 2 === 0 ? 'home' : 'away', 'quarter');
    }
    // v3.1.0: 자동 선수 교체 (친구 매치 '선수 교체 ON') — 쿼터 사이 지친 선수·파울 트러블 선수를 벤치 선수로 교체
    swapPlayer(p, b) {
      const fields = ['name', 'pos', 'ovr', 'number', 'attrs', 'look', 'prof', 'faceUrl', 'stats', 'fouls', 'subbedIn', 'stamina'];
      for (const f of fields) { const t = p[f]; p[f] = b[f]; b[f] = t; }
      p.charge = null; p.stun = 0; p.burstT = 0;
    }
    autoSubs() {
      for (const sd of ['home', 'away']) {
        const arr = this.teams[sd].start, bench = this.bench[sd]; if (!bench || !bench.length) continue;
        for (const p of arr) {
          const tired = p.stamina < 0.52 || p.fouls >= 4;
          if (!tired) continue;
          const b = bench.slice().sort((x, y) => (y.stamina - x.stamina) || (y.ovr - x.ovr))[0];
          if (!b || b.ovr + 6 < p.ovr) continue;
          const outName = p.name, inName = b.name;
          this.swapPlayer(p, b);
          if (sd === 'home') this.emit({ type: 'sub', text: '교체: ' + outName + ' OUT → ' + inName + ' IN' });
        }
      }
    }
    endGame() {
      if (this.state === 'over') return;
      this.state = 'over';
      SFX.quarterBuzzer();
      const res = this.result();
      this.emit({ type: 'end', result: res });
      this.onEnd(res);
    }
    result() {
      const box = this.boxScore();
      const win = this.score.home > this.score.away ? 'home' : (this.score.away > this.score.home ? 'away' : 'tie');
      return { score: { home: this.score.home, away: this.score.away }, winner: win, quarter: this.quarter, box, home: this.opts.home, away: this.opts.away };
    }
    boxScore() {
      const played = s => (this.bench[s] || []).filter(p => { const st = p.stats; return st.pts || st.reb || st.ast || st.stl || st.blk || st.fgm || st.fga || st.fta || st.tov || st.pf; });
      const side = s => this.teams[s].start.concat(played(s)).concat((this.gone && this.gone[s]) || []).map(p => ({
        name: p.name, pos: p.pos, ovr: p.ovr, number: p.number, slot: p.slot,
        pts: p.stats.pts, reb: p.stats.reb, ast: p.stats.ast, stl: p.stats.stl, blk: p.stats.blk,
        fgm: p.stats.fgm, fga: p.stats.fga, tpm: p.stats.tpm, tpa: p.stats.tpa, ftm: p.stats.ftm, fta: p.stats.fta, tov: p.stats.tov, pf: p.stats.pf
      }));
      const tot = arr => {
        const t = { pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0, tov: 0, pf: 0 };
        arr.forEach(r => { for (const k in t) t[k] += r[k]; });
        return t;
      };
      const home = side('home'), away = side('away');
      return { home, away, homeTot: tot(home), awayTot: tot(away) };
    }

    // ───────────────────────── loop ─────────────────────────
    loop(ts) {
      this._raf = requestAnimationFrame(this._boundLoop);
      if (!this._last) this._last = ts;
      let dt = (ts - this._last) / 1000; this._last = ts;
      if (dt > 0.05) dt = 0.05;
      if (!this.paused && this.state !== 'over') {
        this.frameId++;
        try { this.update(dt); } catch (e) { if (global.console) console.error('engine update', e); }
      }
      try { this.render(dt); } catch (e) { if (global.console && !this._rerr) { this._rerr = true; console.error('engine render', e); } }
    }

    update(dt) {
      if (this.replay) { if (this.replayHook) this.replayHook(dt); return; }
      if (this.freeze > 0) { this.freeze -= dt; return; }
      if (this.remote) { this._processRemoteQueue(); this._resolveRemoteCtrl(); }
      this.gameTime += dt;
      if (this.msg) { this.msg.t -= dt; if (this.msg.t <= 0) this.msg = null; }
      this.updateTakeover(dt);
      // clock
      const runClock = ['live', 'shot', 'loose', 'made'].includes(this.state) || (this.state === 'inbound' && this.inbReady);
      if (runClock && this.clock > 0) {
        this.clock -= dt;
        if (this.clock <= 0) { this.clock = 0; this.onClockZero(); if (this.state === 'over') return; }
      }
      // shared per-player timers
      for (const p of this.all()) {
        if (p.stun > 0) p.stun -= dt;
        if (p.stealCd > 0) p.stealCd -= dt;
        if (p.skillCd > 0) p.skillCd -= dt;
        if (p.dclutchT > 0) p.dclutchT -= dt;
        if (p.inoutT > 0) p.inoutT -= dt;
        if (p.behindT > 0) p.behindT -= dt;
        if (p.burstT > 0) { p.burstT -= dt; if (p.burstT <= 0) { p.burstT = 0; } }
        if (p.stepbackT > 0) p.stepbackT -= dt;
        if (p.spinT > 0) p.spinT -= dt;
        if (p.followT > 0) p.followT -= dt;
        if (p.fakeT > 0) p.fakeT -= dt;
        if (p.stealT > 0) p.stealT -= dt;
        if (p.catchT > 0) p.catchT -= dt;
        if (p.hangT > 0) p.hangT -= dt;
        if (p.moveT > 0) p.moveT -= dt;
        if (p.jumpT > 0) {
          p.jumpT -= dt;
          const u = 1 - Math.max(0, p.jumpT) / 0.58;
          p.z = Math.sin(clamp(u, 0, 1) * Math.PI) * p.jumpMax;
          if (p.jumpT <= 0) { p.jumpT = 0; p.jumping = false; p.z = 0; }
        } else p.z = 0;
        if (p.charge) {
          const c = p.charge; c.t += dt; c.m = c.t / c.dur;
          if (c.ai && c.m >= c.releaseM) this.releaseShot(p);
          else if (!c.ai && c.m >= 1.3) this.releaseShot(p);
        }
      }
      if (this.callBallT > 0) this.callBallT -= dt;
      if (this.dblCd > 0) this.dblCd -= dt;
      // v4.1.0: 더블팀 유지/종료 — 홀드 중이면 유지, 탭/스와이프는 1.8초 타이머 · 패스/공수 전환/경기 종료 시 즉시 해제
      if (this.dbl) {
        const d = this.dbl;
        if (d.held) d.heldT = (d.heldT || 0) + dt; else d.t -= dt;
        if (!(d.t > 0)) this.endDoubleTeam('timeout');
        else if (this.state !== 'live' || this.poss === d.side || !this.ball.carrier || this.ball.carrier.side === d.side) this.endDoubleTeam('possession');
        else {
          const c = this.ball.carrier, arr = this.teams[d.side].start;
          const pd = arr[d.primarySlot], hd = arr[d.helperSlot];
          if (pd && hd && dst(pd, c) < 3.6 && dst(hd, c) < 3.6) { d.trapT = (d.trapT || 0) + dt; if (dst(pd, c) < 2.2 && dst(hd, c) < 2.2) d.closeT = (d.closeT || 0) + dt; }
        }
      }
      for (const p of this.all()) { if (p.returnT > 0) p.returnT -= dt; }
      if (this.refArm > 0) this.refArm -= dt;
      if (this.thrillT > 0) this.thrillT -= dt;
      this.crowdLvl = this.crowdLevel();
      // rim effects
      this.rimFx.left = Math.max(0, this.rimFx.left - dt * 1.8);
      this.rimFx.right = Math.max(0, this.rimFx.right - dt * 1.8);
      switch (this.state) {
        case 'inbound': this.updateInbound(dt); break;
        case 'live': this.updateLive(dt); break;
        case 'shot': this.updateShot(dt); break;
        case 'loose': this.updateLoose(dt); break;
        case 'dead': this.updateDead(dt); break;
        case 'ft': this.updateFT(dt); break;
        case 'made': this.updateMade(dt); break;
      }
      if (this.state === 'live' || this.state === 'shot' || this.state === 'loose') this.resolveCollisions();
    }

    // v2.1.0 stage 5: crowd loudness scales with how close & late the game is (clutch = Q4/OT last 2:00)
    crowdLevel() {
      const margin = Math.abs(this.score.home - this.score.away);
      const close = clamp(1 - margin / 18, 0.12, 1);
      const late = this.quarter > this.qCount ? 1.25 : (this.quarter === this.qCount ? 1 : (this.quarter === this.qCount - 1 ? 0.6 : 0.32));
      const clutch = ((this.quarter >= this.qCount) && this.clock < 120) ? 1 : 0;
      const lvl = 10 + close * 52 * late + clutch * 34 + Math.min(22, Math.max(0, this.thrillT) * 12);
      return clamp(lvl, 0, 100);
    }
    // ───────────────────────── movement core ─────────────────────────
    steer(p, ix, iy, dt, mul) {
      const a = this.eff(p);
      let maxSpeed = 12.6 + (a.speed - 60) * 0.16; // 60→12.6, 99→18.8 ft/s
      if (p.hasBall) maxSpeed *= 0.94;
      if (p.postUp) maxSpeed *= 0.55;
      if (p.gathered) maxSpeed *= 0.55;
      // v4.1.0: 더블팀 트랩에 갇힌 볼 핸들러는 이동 속도 저하
      if (this.dbl && this.ball.carrier === p && p.side !== this.dbl.side) maxSpeed *= 0.66;
      const sprint = p.sprinting && p.stamina > 0.04;
      if (sprint) maxSpeed *= 1.28;
      if (p.stun > 0) maxSpeed *= 0.35;
      if (p.charge) maxSpeed *= 0.55;
      maxSpeed *= (0.82 + 0.18 * p.stamina) * (mul === undefined ? 1 : mul);
      let dvx = ix * maxSpeed, dvy = iy * maxSpeed;
      if (p.burstT > 0) { dvx = p.burstVx; dvy = p.burstVy; }
      // ── v2.1.0 stage 2: weight-feel movement (start ≈0.25s · stop ≈0.2s · sharp cuts slow down briefly)
      //    acceleration differs by body weight & speed rating; top speed still comes from attrs.
      const desired = Math.hypot(dvx, dvy);
      const curSp = Math.hypot(p.vx, p.vy);
      const wKg = this.weightOf(p);
      const accelMod = clamp(1.22 - (wKg - 86) * 0.0036 + ((a.speed || 70) - 70) * 0.006, 0.62, 1.55);
      let tau;
      if (desired < 0.05) tau = 0.068;                                  // stopping: ~95% stopped in ~0.2s
      else if (curSp > 1.5 && (p.vx * dvx + p.vy * dvy) < 0) tau = 0.05; // reversing: brief brake before cutting back
      else tau = 0.092 * accelMod;                                      // launch: ~95% of top speed in ~0.25s
      const k = 1 - Math.exp(-dt / Math.max(0.02, tau));
      p.vx += (dvx - p.vx) * k; p.vy += (dvy - p.vy) * k;
      const sp = Math.hypot(p.vx, p.vy);
      if (sp > maxSpeed && p.burstT <= 0) { p.vx *= maxSpeed / sp; p.vy *= maxSpeed / sp; }
      p.x = clamp(p.x + p.vx * dt, -1.0, 95.0); p.y = clamp(p.y + p.vy * dt, -1.0, 51.0);
      if (sp > 1.4) { p.fx = p.vx / sp; p.fy = p.vy / sp; }
      // stamina
      if (sprint && sp > 8) p.stamina = Math.max(0, p.stamina - 0.115 * dt);
      else p.stamina = Math.min(1, p.stamina + (sp < 1.5 ? 0.10 : (sp < 8 ? 0.075 : 0.02)) * dt);
      // squeak on hard cuts
      if (sp > 13 && Math.random() < dt * 0.9) SFX.squeak();
    }
    weightOf(p) {
      if (p.prof && p.prof.w) return p.prof.w;
      if (p.look && p.look.w) return p.look.w;
      const hM = ((p.attrs && p.attrs.height) || 6.55) * 0.3048;
      return Math.round(24.5 * hM * hM);
    }
    // soft-body collision: players can't overlap; heavier players push lighter ones aside
    resolveCollisions() {
      const all = this.all();
      for (let i = 0; i < all.length; i++) {
        const a = all[i];
        for (let j = i + 1; j < all.length; j++) {
          const b = all[j];
          if ((a.z || 0) > 2.4 || (b.z || 0) > 2.4) continue; // jumpers clear
          let dx = b.x - a.x, dy = b.y - a.y;
          let d = Math.hypot(dx, dy);
          const ra = 0.82 + (((a.attrs && a.attrs.height) || 6.55) - 6.16) * 0.34;
          const rb = 0.82 + (((b.attrs && b.attrs.height) || 6.55) - 6.16) * 0.34;
          const minD = ra + rb;
          if (d >= minD) continue;
          if (d < 1e-4) { dx = (i % 2 ? 1 : -1) * 0.02; dy = 0.01; d = 0.02; }
          const nx = dx / d, ny = dy / d;
          const ma = this.weightOf(a), mb = this.weightOf(b);
          const wa = mb / (ma + mb), wb = ma / (ma + mb); // lighter gets pushed more
          const overlap = minD - d;
          a.x -= nx * overlap * wa; a.y -= ny * overlap * wa;
          b.x += nx * overlap * wb; b.y += ny * overlap * wb;
          // push impulse: moving player shoves the other (heavier shoves more)
          const relN = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
          if (relN < 0) {
            const imp = relN * 0.55;
            a.vx += nx * imp * wa; a.vy += ny * imp * wa;
            b.vx -= nx * imp * wb; b.vy -= ny * imp * wb;
          }
          a.x = clamp(a.x, -1.0, 95.0); a.y = clamp(a.y, -1.0, 51.0);
          b.x = clamp(b.x, -1.0, 95.0); b.y = clamp(b.y, -1.0, 51.0);
        }
      }
    }
    moveTo(p, tx, ty, dt, mul) {
      const dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy);
      if (d < 0.3) { this.steer(p, 0, 0, dt, mul); return; }
      const m = Math.min(1, 0.35 + d / 1.6);
      this.steer(p, dx / d * m, dy / d * m, dt, mul);
    }
    userInputDir() {
      const k = this.keys;
      // screen-space input: ix right+, iy down+ (joystick up = negative y)
      let ix = (k.right ? 1 : 0) - (k.left ? 1 : 0) + (this.joy.x || 0);
      let iy = (k.down ? 1 : 0) - (k.up ? 1 : 0) + (this.joy.y || 0);
      const l = Math.hypot(ix, iy);
      if (l > 1) { ix /= l; iy /= l; }
      // v2.1.0 FIX: convert screen-space input to world movement using the live camera forward/right basis.
      // In the 2K camera the old code pushed the player toward the wrong side (reverse/rotated movement).
      const w = this.screenInputToWorld(ix, iy);
      return { x: w.x, y: w.y, l };
    }

    // ───────────────────────── inbound ─────────────────────────
    updateInbound(dt) {
      const side = this.inboundSide;
      this.inboundT -= dt;
      const off = this.teams[side].start, def = this.teams[other(side)].start;
      const inb = this.inbounder;
      const spots = this.inbSpots || []; const sprintTo = (p, x, y, mul) => { const d = Math.hypot(x - p.x, y - p.y); p.sprinting = d > 12 && p.stamina > 0.15; this.moveTo(p, x, y, dt, mul); if (d < 0.8) { const fx = this.attackDir(p.side); p.fx += (fx - p.fx) * Math.min(1, dt * 8); p.fy += (0 - p.fy) * Math.min(1, dt * 8); } };
      const s0 = spots[inb.slot] || { x: inb.x, y: 25 };
      sprintTo(inb, s0.x, s0.y, 1.05);
      if (!this.inbReady) { this.inboundT = 5.0; this.inbWait += dt; const ds = Math.hypot(inb.x - s0.x, inb.y - s0.y); if (ds < 1.6 || this.inbWait > 3.2) { if (ds > 2.2) { inb.x = s0.x; inb.y = s0.y; inb.vx = inb.vy = 0; } this._inbReadyNow(); } }
      else { this.ball.x = inb.x; this.ball.y = inb.y; this.ball.z = 3.2; }
      for (let i = 0; i < 5; i++) { const p = off[i]; if (p === inb) continue; const sp = spots[i] || { x: p.x, y: p.y }; sprintTo(p, sp.x, sp.y, 1); }
      const defSide = other(side);
      const defTactic = this.defTactic(defSide);
      const pressD = defTactic === 'press' ? 2.8 : (this.poss === 'home' ? 15 : 13); // pick the ball up near half court instead of crowding the baseline
      for (let i = 0; i < 5; i++) {
        const p = def[i]; const m = off[i]; const oh = this.ownHoop(p.side); const dx = oh.x - m.x, dy = oh.y - m.y, l = Math.hypot(dx, dy) || 1; const g0 = m === inb ? (defTactic === 'press' ? 3.0 : 34) : pressD;
        if (defTactic === 'zone23' || defTactic === 'zone32') { const zs = this.zoneSpot(p.side, p.slot, defTactic); sprintTo(p, zs.x, zs.y, 0.95); continue; }
        sprintTo(p, clamp(m.x + dx / l * g0, 1, 93), clamp(m.y + dy / l * g0 * (defTactic === 'press' ? 0.5 : 0.6), 1, 49), 0.95);
      }
      // user-driven inbound (the passer is controlled until the ball leaves his hands)
      if (this.lockSlot === null && side === 'home') this.setCtrl(inb.slot);
      if (!this.inbReady) return;
      if (this.inbQueued) { this.inbQueued = false; this.doInboundPassFor(side); return; }
      const aiInbound = side === 'away' && !(this.remote && this.remote.side === 'away');
      this.inboundAuto -= dt;
      if (this.inboundAuto <= 0) {
        // v2.1.0 FIX: 입력이 없어도 일정 시간이 지나면 자동으로 인바운드 패스 (첫 공격 포함)
        if (aiInbound) this.doInboundPassAI();
        else {
          if (!this._autoInbWarned) { this._autoInbWarned = side + ':' + this.quarter; this.toast('자동 인바운드 패스', 'info'); }
          this.doInboundPassFor(side);
        }
        return;
      }
      if (!aiInbound && this.inboundT <= 0) {
        // user must pass within 5 seconds
        SFX.whistle(); this.toast('5초 인바운드 바이얼레이션!', 'warn');
        this.emit({ type: 'violation', text: '5초 인바운드 바이얼레이션', side });
        this.startInbound(other(side), 'violation');
      }
    }
    doInboundPassAI() {
      if (this.state !== 'inbound' || this.inboundSide !== 'away' || !this.inbReady) return;
      const inb = this.inbounder; if (!inb) return;
      inb.hasBall = false; this.ball.carrier = null; this.ball.state = 'pass';
      const t = this.inbReceiver || this.away[0]; t.passTarget = true;
      this.ball.pass = { from: inb, to: t, x: inb.x, y: inb.y, t: 0, dur: Math.max(0.2, Math.hypot(t.x - inb.x, t.y - inb.y) / 34), lob: false, inbound: true };
      this.state = 'live';
      this.shotClock = 24; this.backcourtT = 8; this.backcourtDone = false;
      SFX.pass();
    }

    // ───────────────────────── live play ─────────────────────────
    updateLive(dt) {
      const b = this.ball;
      const poss = this.poss;
      const carrier = b.carrier;
      // ---------- user controlled player ----------
      let up = this.ctrlP;
      if (up) {
        const defending = poss !== 'home';
        up.postUp = this.input.post && up.hasBall;
        up.handsUp = (this.input.hands || (this.input.defend && defending)) && defending;
        up.tight = (this.input.post || this.input.defend) && defending;
        if (this.state === 'live') {
          const carrierD = b.carrier;
          // v3.5.0: 수비 버튼은 '현재 공 핸들러(또는 패스를 받는 선수)의 매치업 수비수(slot 일치)'가 붙는다
          const passToD = (b.state === 'pass' && b.pass && b.pass.to && b.pass.to.side !== 'home') ? b.pass.to : null;
          const defTarget = defending ? ((carrierD && carrierD.side !== 'home') ? carrierD : passToD) : null;
          // v4.1.0: 더블팀 트랩 — 조작 수비수가 1차 매치업/헬프로 지정되면 양옆 플랭크로 자동 달려든다
          const trapActive = defending && this.dbl && this.dbl.side === 'home' && this.isDoubleTeamDefender(up) && carrierD && carrierD.side !== 'home';
          if (this.input.defend && defending && defTarget && this.lockSlot === null && !trapActive) {
            // 상대 패스로 핸들러가 바뀌면 → 새 핸들러의 매치업 수비수로 자연스럽게 전환 (전 코트를 쫓지 않고 자기 매치업으로 복귀)
            const guard = this.home[defTarget.slot] || null;
            if (guard && (this.ctrl !== defTarget.slot || up !== guard)) { this.setCtrl(defTarget.slot); up = this.ctrlP; }
          }
          if (trapActive) {
            const tgt = this.trapTarget(up);
            if (tgt) {
              up.handsUp = true; up.tight = true;
              up.sprinting = Math.hypot(tgt.x - up.x, tgt.y - up.y) > 2.2 && up.stamina > 0.12;
              this.moveTo(up, tgt.x, tgt.y, dt, 1.06);
            } else { up.sprinting = false; this.steer(up, 0, 0, dt, 1); }
          } else if (this.input.defend && defending && defTarget) {
            // v3.1.0/v3.5.0: 수비 버튼 누르고 있기 → 매치업 선수가 공 핸들러에게 밀착 수비 (자동 클로즈아웃)
            const tgt = defTarget;
            up.handsUp = true; up.tight = true;
            const own = this.ownHoop('home'); const dx = own.x - tgt.x, dy = own.y - tgt.y, l = Math.hypot(dx, dy) || 1;
            const tx = tgt.x + dx / l * 1.15, ty = tgt.y + dy / l * 1.15;
            up.sprinting = Math.hypot(tx - up.x, ty - up.y) > 3 && up.stamina > 0.12;
            this.moveTo(up, tx, ty, dt, 1.05);
          } else {
            const inp = this.userInputDir();
            const jl = Math.hypot(this.joy.x || 0, this.joy.y || 0);
            const jRun = jl > 0.72;               // v3.1.0: 조이스틱을 많이 당기면 달리기
            if (inp.l > 0.08) {
              up.sprinting = (this.input.sprint || jRun) && up.stamina > 0.04;
              const walkMul = (jl > 0.05 && jl <= 0.72) ? (0.5 + 0.32 * (jl / 0.72)) : 1; // 조금 당기면 걷기
              const d = inp.l || 1;
              this.steer(up, inp.x / d, inp.y / d, dt, walkMul);
            } else if (defending && this.lockSlot === null) {
              // v3.5.0: 수비 중 조이스틱·수비 입력이 없어도(idle) 제자리에 멈추지 않고 자기 매치업(공 핸들러면 핸들러)을 자동으로 따라가며 수비 자세 유지
              //   조이스틱을 당기는 순간 위 inp.l > 0.08 수동 입력이 즉시 우선한다.
              this.aiDefender(up, dt);
            } else { up.sprinting = false; this.steer(up, 0, 0, dt, 1); }
          }
        }
      }
      // ---------- remote human player (friend match guest) ----------
      let rup = this.remote ? this.remote.ctrlP : null;
      if (this.remote && rup) {
        const R = this.remote;
        const defendingR = poss !== R.side;
        rup.postUp = R.input.post && rup.hasBall;
        rup.handsUp = (R.input.hands || (R.input.defend && defendingR)) && defendingR;
        rup.tight = (R.input.post || R.input.defend) && defendingR;
        if (this.state === 'live') {
          const carrierD = b.carrier;
          const passToR = (b.state === 'pass' && b.pass && b.pass.to && b.pass.to.side !== R.side) ? b.pass.to : null;
          const defTargetR = defendingR ? ((carrierD && carrierD.side !== R.side) ? carrierD : passToR) : null;
          const trapActiveR = defendingR && this.dbl && this.dbl.side === R.side && this.isDoubleTeamDefender(rup) && carrierD && carrierD.side !== R.side;
          if (R.input.defend && defendingR && defTargetR && this.lockSlot === null && !trapActiveR) {
            const guard = this.teams[R.side].start[defTargetR.slot] || null;
            if (guard && R.ctrlP !== guard) { R.ctrlP = guard; R.slot = guard.slot; rup = guard; }
          }
          if (trapActiveR) {
            const tgt = this.trapTarget(rup);
            if (tgt) {
              rup.handsUp = true; rup.tight = true;
              rup.sprinting = Math.hypot(tgt.x - rup.x, tgt.y - rup.y) > 2.2 && rup.stamina > 0.12;
              this.moveTo(rup, tgt.x, tgt.y, dt, 1.06);
            } else { rup.sprinting = false; this.steer(rup, 0, 0, dt, 1); }
          } else if (R.input.defend && defendingR && defTargetR) {
            const tgt = defTargetR;
            rup.handsUp = true; rup.tight = true;
            const own = this.ownHoop(R.side); const dx = own.x - tgt.x, dy = own.y - tgt.y, l = Math.hypot(dx, dy) || 1;
            const tx = tgt.x + dx / l * 1.15, ty = tgt.y + dy / l * 1.15;
            rup.sprinting = Math.hypot(tx - rup.x, ty - rup.y) > 3 && rup.stamina > 0.12;
            this.moveTo(rup, tx, ty, dt, 1.05);
          } else {
            const inpR = this._remoteInputDir();
            const jlR = Math.hypot(R.joy.x || 0, R.joy.y || 0);
            if (b.state === 'pass' && b.pass && b.pass.to === rup && inpR.l <= 0.08) {
              rup.sprinting = true; this.moveTo(rup, b.x, b.y, dt, 1.05);
            } else if (inpR.l > 0.08) {
              rup.sprinting = (R.input.sprint || jlR > 0.72) && rup.stamina > 0.04;
              const walkMul = (jlR > 0.05 && jlR <= 0.72) ? (0.5 + 0.32 * (jlR / 0.72)) : 1;
              const d = inpR.l || 1;
              this.steer(rup, inpR.x / d, inpR.y / d, dt, walkMul);
            } else if (defendingR && this.lockSlot === null) {
              this.aiDefender(rup, dt, true);
            } else { rup.sprinting = false; this.steer(rup, 0, 0, dt, 1); }
          }
        }
      }
      // ---------- AI ----------
      for (const p of this.all()) {
        if (p === up || p === rup) continue;
        if (p.side === poss) {
          if (p === b.carrier) { this.aiBall(p, dt); continue; }
          if (b.state === 'pass' && b.pass && p === b.pass.to) { p.sprinting = true; this.moveTo(p, b.pass.lob ? b.pass.tx : b.x, b.pass.lob ? b.pass.ty : b.y, dt, 1.05); continue; }
          this.aiOffBall(p, dt);
        } else {
          this.aiDefender(p, dt);
        }
      }
      // ---------- ball held or in flight ----------
      const carry = b.carrier;
      if (carry) {
        const period = this.dribPeriod(carry);
        carry.dribT -= dt;
        if (carry.dribT <= 0) {
          carry.dribT += period; if (carry.dribT <= 0 || carry.dribT > period) carry.dribT = period;
          if (!carry.charge && carry.hasBall) SFX.dribble();
        }
        if (carry.charge) {
          const m = carry.charge.m;
          b.x = carry.x + carry.fx * 0.25; b.y = carry.y + carry.fy * 0.25; b.z = 3.3 + clamp(m, 0, 1) * 2.4;
        } else if (carry.gathered) {
          // pump-fake / gathered: ball held at chest (no dribble)
          b.x = carry.x + carry.fx * 0.42; b.y = carry.y + carry.fy * 0.42; b.z = 3.35;
        } else {
          const ph = clamp(carry.dribT / period, 0, 1);
          b.z = Math.sin(ph * Math.PI) * 1.0;
          const off = 0.85;
          // dribble hand alternates left/right on every bounce and syncs with the bounce height
          if (carry.dribT > period - 0.02 && carry._dribSeen !== carry.dribBounce) { carry.dribBounce = (carry.dribBounce || 0) + 1; carry.dribHand = (carry.dribHand || 1) * -1; }
          const handOff = (carry.dribHand || 1) * (0.36 - 0.10 * Math.sin(ph * Math.PI));
          b.x = carry.x + carry.fx * off + (-carry.fy) * handOff; b.y = carry.y + carry.fy * off + (carry.fx) * handOff;
        }
      } else if (b.state === 'pass' && b.pass) {
        this.updatePass(dt);
      }
      // ---------- timers ----------
      if (this.state !== 'live') return; // a foul or interception may have ended live play
      if (b.carrier && b.state === 'held') {
        // shot clock only ticks while a team holds the ball in live play
        this.shotClock -= dt;
        if (this.shotClock <= 0) {
          this.shotClock = 0;
          if (b.carrier) b.carrier.stats.tov++;
          SFX.shotClockBuzzer();
          this.violation(this.poss, '24초 샷클락 바이얼레이션!');
          return;
        }
      }
      // 8 second backcourt (possession team must cross)
      if (!this.backcourtDone) {
        const bx = b.carrier ? b.carrier.x : b.x;
        if (this.frontcourt(poss, bx)) { this.backcourtDone = true; }
        else {
          this.backcourtT -= dt;
          if (this.backcourtT <= 0) { this.violation(poss, '8초 백코트 바이얼레이션!'); return; }
        }
      }
      // 3 second paint (offense in frontcourt)
      if (this.frontcourt(poss, b.x)) {
        for (const p of this.teams[poss].start) {
          if (this.inPaint(p.x, p.y, poss)) {
            p.paintT += dt;
            if (p.paintT >= 2.0 && p.paintT < 2.0 + dt * 1.5 && poss === 'home') this.emit({ type: 'paintWarn', name: p.name });
            if (p.paintT > 3.0) { this.violation(poss, '3초 페인트존 바이얼레이션!'); return; }
          } else p.paintT = 0;
        }
      } else { for (const p of this.teams[poss].start) p.paintT = 0; }
      // traveling: a gathered (pump-faked) player may only pivot — moving too far is a violation
      if (this.poss === 'home' && this.ctrlP && this.ctrlP.hasBall && this.ctrlP.gathered) {
        if (Math.hypot(this.ctrlP.x - this.ctrlP.gatherX, this.ctrlP.y - this.ctrlP.gatherY) > 3.4) { this.violation('home', '트래블링 바이얼레이션!'); return; }
      }
      // P&R resolution
      this.updatePnR(dt);
      // ---------- out of bounds (ball) ----------
      if (!b.carrier && b.state === 'pass' && !(b.pass && b.pass.inbound) && (b.x < 0.2 || b.x > 93.8 || b.y < 0.2 || b.y > 49.8)) {
        SFX.whistle(); this.toast('아웃 오브 바운드', 'warn');
        this.beginDead('아웃 오브 바운드 — 상대 공', { type: 'inbound', side: other(poss) }, 1.0);
        this.emit({ type: 'violation', text: '아웃 오브 바운드', side: poss });
      }
    }

    updatePass(dt) {
      const b = this.ball, ps = b.pass;
      if (!ps) return;
      ps.t += dt;
      const u = clamp(ps.t / ps.dur, 0, 1);
      const to = ps.to;
      let tx = ps.lob ? ps.tx : to.x + to.vx * 0.08, ty = ps.lob ? ps.ty : to.y + to.vy * 0.08;
      if (ps.inbound) { tx = to.x; ty = to.y; }
      b.x = lerp(ps.x, tx, u); b.y = lerp(ps.y, ty, u);
      b.z = ps.lob ? lerp(5, 10, u) + 14 * u * (1 - u) : (ps.inbound ? 2.4 : 2.0 + Math.sin(u * Math.PI) * 0.6);
      // interception check
      if (!ps.inbound && !ps.checked) {
        for (const o of this.opp(ps.from.side)) {
          if (dst(o, b) < 1.5 && b.z < 3.2) {
            ps.checked = true;
            const a = this.eff(o), pa = this.eff(ps.from);
            // v2.2.0: the passer's own defender rarely gets it — the pass goes around him
            const ip = clamp(0.16 + (a.steal - 60) * 0.005, 0.03, 0.45) * (Math.hypot(b.x - ps.x, b.y - ps.y) < 4.5 ? 0.22 : 1);
            if (Math.random() < ip) {
              // intercept
              to.passTarget = false;
              o.hasBall = true; b.carrier = o; b.state = 'held'; b.pass = null;
              o.stats.stl++; ps.from.stats.tov++;
              this.setPossession(o.side, 'intercept');
              if (o.side === 'home') this.setCtrl(o.slot);
              SFX.steal(); this.emit({ type: 'steal', name: o.name, side: o.side });
              return;
            }
          }
        }
      }
      if (u >= 1) {
        to.passTarget = false;
        // alley-oop finish?
        const from = ps.from;
        if (ps.lob) {
          const hoop = this.attackHoop(from.side);
          const d = dst(to, hoop);
          if (d < 7.5 && to.attrs.dunk >= 74) {
            this.emit({ type: 'move', text: '앨리웁!' });
            const a = this.eff(to), ba = this.eff(to);
            let prob = clamp(0.55 + 0.4 * ((a.dunk - 70) / 29), 0.4, 0.95);
            const defD = this.nearestOpp(to).d;
            if (defD < 2.2) prob *= 0.65;
            const made = Math.random() < prob;
            to.stats.fga++; to.stats.fgm += made ? 1 : 0;
            if (made) to.stats.pts += 2;
            b.carrier = null; b.pass = null; b.state = 'shot';
            const sh = { p: to, sx: to.x, sy: to.y, sz: 9, hoop, t: 0, dur: 0.34, arc: 1.2, type: 'dunk', make: made, green: true, fouled: false, pts: 2, contest: defD < 2.2 ? 0.6 : 0.1, d, rating: a.dunk, oop: true };
            b.shot = sh; this.state = 'shot'; this.buzzerPending = this.clock <= 0;
            this.lastPass = { from, to, side: from.side, time: this.gameTime };
            to._assistFrom = from; to.paintT = 0;
            SFX.catchBall();
            return;
          }
        }
        to.hasBall = true; b.carrier = to; b.state = 'held'; b.pass = null;
        to.gathered = false;
        SFX.catchBall();
        if (ps.inbound) { this.backcourtT = 8; this.backcourtDone = false; this.shotClock = 24; }
        if (to.side === 'home' && this.lockSlot === null) this.setCtrl(to.slot);
        this.emit({ type: 'catch', name: to.name });
      }
    }

    updatePnR(dt) {
      const pnr = this.pnr; if (!pnr) return;
      const h = pnr.handler;
      if (!h || !h.hasBall || h.side !== pnr.side || this.state !== 'live') {
        const oldScr0 = this.teams[pnr.side] && this.teams[pnr.side].start[pnr.slot]; if (oldScr0) oldScr0.screenHold = false;
        this.pnr = null; return;
      }
      const scr = this.teams[pnr.side].start[pnr.slot];
      if (!scr || scr === h) { this.pnr = null; return; }
      const dir = this.attackDir(pnr.side), hoop = this.attackHoop(pnr.side);
      // on-ball defender = 핸들러와 같은 슬롯의 수비수 (없으면 가장 가까운 수비수)
      let hDef = this.opp(pnr.side)[h.slot] || null; if (!hDef) hDef = this.nearestOpp(h).p;
      pnr.t += dt;
      if (pnr.stage === 'set') {
        // v4.1.0: 스크린 위치 = 핸들러의 수비수 옆(source 쪽으로 살짝) — 수비수 동선을 몸으로 막는 각도
        let tx, ty;
        if (hDef) {
          let ux = hDef.x - h.x, uy = hDef.y - h.y; const ul = Math.hypot(ux, uy) || 1; ux /= ul; uy /= ul;
          const px = -uy, py = ux;
          const latH = (h.x - hDef.x) * px + (h.y - hDef.y) * py;
          const sign = latH >= 0 ? 1 : -1;
          tx = hDef.x + px * sign * 1.15 - ux * 0.85; ty = hDef.y + py * sign * 1.15 - uy * 0.85;
        } else { tx = h.x + dir * 1.9; ty = clamp(h.y + 1.2, 2, 48); }
        tx = clamp(tx, 1.5, 92.5); ty = clamp(ty, 1.5, 48.5);
        pnr.screenTarget = { x: tx, y: ty };
        scr.screenTarget = pnr.screenTarget;
        const ds = Math.hypot(scr.x - tx, scr.y - ty);
        if (ds < 1.05) {
          pnr.set = true;
          // 실제 스크린 충돌: 수비수가 스크리너 몸에 걸리면 잠깐 걸림(스턴) + 속도 저하
          if (hDef && Math.hypot(hDef.x - scr.x, hDef.y - scr.y) < 1.85) {
            if (!pnr.hit) {
              pnr.hit = true; hDef.stun = Math.max(hDef.stun || 0, 0.45);
              this.emit({ type: 'screenHit', side: pnr.side, scr: scr.name, def: hDef.name });
              if (pnr.side === 'home') this.toast('스크린! ' + hDef.name + ' 걸림', 'good');
              SFX.ui();
            }
          }
          pnr.setT += dt;
          if (pnr.setT > 0.42 || pnr.t > 2.4) { pnr.stage = pnr.mode; pnr.t = 0; pnr.set = false; }
        } else {
          pnr.set = false;
          if (pnr.t > 3.4) { scr.screenHold = false; this.pnr = null; return; }
        }
      } else {
        // 롤: 림 쪽으로 강하게 컷 / 팝: 3점 라인 외곽으로 빠져 오픈 슛 창출
        if (pnr.mode === 'roll') {
          pnr.target = { x: hoop.x - dir * 2.6, y: clamp(25 + (scr.y < 25 ? -2.4 : 2.4), 19, 31) };
        } else {
          const sideY = scr.y < 25 ? 8.8 : 41.2;
          pnr.target = { x: hoop.x - dir * 23.2, y: sideY };
        }
        if (pnr.t > 4.0) { scr.screenHold = false; this.pnr = null; }
      }
    }

    // ───────────────────────── AI: off ball offense ─────────────────────────
    offTactic(side) { return side === 'home' ? this.tactics.off : (this.tacticsAway.off || 'spacing'); }
    defTactic(side) { return side === 'home' ? this.tactics.def : (this.tacticsAway.def || 'man'); }
    spotFor(side, slot, front) {
      const dir = this.attackDir(side), hoop = this.attackHoop(side);
      if (!front) {
        const y = [25, 10, 40, 6, 34][slot];
        return { x: hoop.x - dir * (slot === 0 ? 20 : 24), y };
      }
      const flip = (this.possN || 0) % 3 === 1; // one possession in three is run to the other side
      const tact = this.offTactic(side);
      // v3.1.0: 직접 전술 설정 — 공 없는 AI 선수 오프볼 포지셔닝
      if (tact === 'inside') { // 인사이드 포스트: 빅맨 둘이 양쪽 로우 포스트, 가드는 탑·윙
        const y = [25, 8, 42, flip ? 33.8 : 16.2, flip ? 16.2 : 33.8][slot];
        const d = [25.6, 20, 20, 3.6, 3.6][slot];
        return { x: clamp(hoop.x - dir * d, 1.5, 92.5), y };
      }
      if (tact === 'highlow') { // 하이-로우: 한 빅맨 엘보우(하이), 한 빅맨 로우 포스트
        const y = [25, 6.5, 43.5, flip ? 33.8 : 16.2, 25][slot];
        const d = [25.5, 18, 18, 3.6, 15.5][slot];
        return { x: clamp(hoop.x - dir * d, 1.5, 92.5), y };
      }
      if (tact === 'corner') { // 코너 집중: 양 코너 3점 고정 + 탑·윙·덩커 스팟
        const y = [25, 2.6, 47.4, flip ? 40 : 10, flip ? 33.8 : 16.2][slot];
        const d = [25.6, 2.8, 2.8, 19, 5.2][slot];
        return { x: clamp(hoop.x - dir * d, 1.5, 92.5), y };
      }
      if (tact === 'pnr') { // 픽앤롤 중심: 스크리너 빅맨이 탑 외곽까지 올라와 스크린
        const y = [25, 5.8, 44.2, flip ? 33.8 : 16.2, 27][slot];
        const d = [25.5, 18.5, 18.5, 5.2, 20.5][slot];
        return { x: clamp(hoop.x - dir * d, 1.5, 92.5), y };
      }
      const sp = SPOTS[slot];
      let y = sp.y, d = sp.d;
      if (slot === 4 && this.teams[side].start[4].attrs.three >= 78 && (this.possN || 0) % 2) { d = 21; y = 38.6; } // stretch big
      if (flip) y = 50 - y;
      return { x: clamp(hoop.x - dir * d, 1.5, 92.5), y };
    }
    aiOffBall(p, dt) {
      const side = p.side, poss = this.poss, dir = this.attackDir(side), hoop = this.attackHoop(side);
      // three seconds: nobody camps in the lane
      if (p.paintT > 1.7) { p.cutT = 0; if (this.pnr && this.pnr.slot === p.slot && this.pnr.side === side) this.pnr = null; const q = this.spotFor(side, p.slot, true); p.sprinting = true; this.moveTo(p, q.x, this.inPaint(q.x, q.y, side) ? (p.y < 25 ? 14 : 36) : q.y, dt, 1.05); return; }
      // screener — v4.1.0: 스크린 위치로 달려가 몸으로 막고(정지·팔 보호) → 자동 롤/팝
      if (!(this.pnr && this.pnr.side === side && this.pnr.slot === p.slot)) p.screenHold = false;
      if (this.pnr && this.pnr.side === side && this.pnr.slot === p.slot) {
        if (this.pnr.stage === 'set') {
          const t = p.screenTarget || this.pnr.screenTarget || { x: p.x, y: p.y };
          if (this.pnr.set) { p.sprinting = false; p.screenHold = true; this.steer(p, 0, 0, dt, 1); }
          else { p.sprinting = true; p.screenHold = false; this.moveTo(p, t.x, t.y, dt, 1.08); }
          return;
        }
        p.screenHold = false;
        const t = this.pnr.target || { x: p.x, y: p.y };
        p.sprinting = true;
        this.moveTo(p, t.x, t.y, dt, 1.06);
        return;
      }
      // inbound / bringing up: run to frontcourt spots
      const teamFront = this.frontcourt(side, this.ball.carrier ? this.ball.carrier.x : this.ball.x);
      const target = this.spotFor(side, p.slot, teamFront);
      // cut to the basket occasionally if ball is in the paint
      const ballInPaint = this.inPaint(this.ball.x, this.ball.y, side);
      if (p.cutT === undefined) p.cutT = 0;
      if (p.cutT > 0) {
        p.cutT -= dt;
        this.moveTo(p, hoop.x - dir * 2.0, 25 + (p.slot % 2 ? 2.5 : -2.5), dt, 1);
        p.sprinting = true;
        return;
      }
      if (ballInPaint && p.slot >= 1 && p.slot <= 3 && Math.random() < dt * 1.2) { p.cutT = 0.8; }
      // v2.2.0: players without the ball keep moving — V-cuts, basket cuts, drifting along the arc
      const tact = this.offTactic(side);
      const holdBig = ((tact === 'inside' || tact === 'highlow') && p.slot >= 3) || (tact === 'pnr' && p.slot >= 3);
      const holdCorner = tact === 'corner' && (p.slot === 1 || p.slot === 2);
      if (teamFront && !holdBig && !holdCorner && !(tact === 'spacing' && p.slot === 4)) {
        if (p.offT === undefined) { p.offT = rnd(1, 4); p.offX = 0; p.offY = 0; }
        p.offT -= dt;
        if (p.offT <= 0) {
          const r = Math.random();
          if (p.offV) { p.offV = 0; p.offX = 0; p.offY = rnd(-2.2, 2.2); p.offT = rnd(1.6, 3.6); }
          else if (r < 0.45) { p.offV = 1; p.offX = dir * rnd(4, 6.5); p.offY = (25 - target.y) * 0.16; p.offT = 0.55; }
          else if (r < 0.62 && p.slot !== 0 && Math.hypot(this.ball.x - p.x, this.ball.y - p.y) > 14) { p.cutT = 1.25; p.offX = p.offY = 0; p.offT = rnd(3, 5); }
          else { p.offX = 0; p.offY = rnd(-2.6, 2.6); p.offT = rnd(1.4, 3.2); }
        }
        target.x = clamp(target.x + p.offX, 2, 92); target.y = clamp(target.y + p.offY, 1.8, 48.2);
      }
      const d = Math.hypot(target.x - p.x, target.y - p.y);
      p.sprinting = (d > 8 || !!p.offV) && teamFront;
      this.moveTo(p, target.x, target.y, dt, 0.92);
    }
    // passing lane risk 0..1 : how close a defender stands to the line of the pass
    laneRisk(p, m) {
      const dx = m.x - p.x, dy = m.y - p.y, L = Math.hypot(dx, dy) || 1; let r = 0;
      for (const o of this.opp(p.side)) {
        const t = clamp(((o.x - p.x) * dx + (o.y - p.y) * dy) / (L * L), 0.08, 0.97);
        const q = Math.hypot(p.x + dx * t - o.x, p.y + dy * t - o.y); if (q < 2.9) r = Math.max(r, clamp((2.9 - q) / 1.4, 0, 1));
      }
      return r;
    }
    // drive-and-kick: best open three-point shooter with a clean passing lane
    kickOut(p) {
      let best = null, bs = 1.1;
      for (const m of this.teams[p.side].start) {
        if (m === p) continue;
        const od = this.nearestOpp(m).d;
        if (!this.isThree(m.x, m.y, p.side)) { // dump-off to the big man left alone at the rim
          const md = dst(m, this.attackHoop(p.side)), s = md < 12 && od > 3.6 ? 1.2 + od * 0.2 - this.laneRisk(p, m) * 2 : -9; if (s > bs) { bs = s; best = m.slot; } continue;
        }
        const s = Math.min(7, od) * 0.34 + (m.attrs.three - 72) * 0.035 - this.laneRisk(p, m) * 2.6 - dst(p, m) * 0.012 + (m.slot === this.lockSlot && this.callBallT > 0 ? 2 : 0);
        if (s > bs) { bs = s; best = m.slot; }
      }
      return best;
    }
    aiMove(p, kind) { this._muteMove = true; this.dribbleMove(p, kind); this._muteMove = false; }

    // ───────────────────────── AI: ball handler ─────────────────────────
    // v2.2.0: NBA-like shot selection — transition push, pick & roll, drive-and-kick, catch-and-shoot threes, late-clock shots
    aiBall(p, dt) {
      const side = p.side, dir = this.attackDir(side), hoop = this.attackHoop(side);
      const a = this.eff(p);
      const d = dst(p, hoop);
      if (p.charge) { p.sprinting = false; this.steer(p, 0, 0, dt, 1); return; }
      let ahead = 0; for (const o of this.opp(side)) if ((o.x - p.x) * dir > -1.5) ahead++; // defenders between him and the rim
      // bring the ball up
      if (!this.frontcourt(side, p.x)) {
        const open = ahead <= 1;
        const tx = hoop.x - dir * (open ? 8 : 26), ty = 25 + (p.y < 25 ? -3 : 3);
        p.sprinting = p.stamina > 0.3;
        this.moveTo(p, tx, ty, dt, 1.05);
        p.aiT = open ? 0 : 0.25; p.driving = false;
        return;
      }
      const sc = this.shotClock, def = this.nearestOpp(p), three = this.isThree(p.x, p.y, side);
      if (p.driving) {
        p.driveT -= dt;
        let tx = hoop.x - dir * 1.5, ty = hoop.y + (p.y < 25 ? -1.8 : 1.8);
        if (def.p && def.d < 3.2) { ty += (def.p.y > p.y ? -1 : 1) * 1.8; }
        p.sprinting = p.stamina > 0.12;
        this.moveTo(p, tx, ty, dt, 1.08);
        // the defence collapses on the drive → kick it out to an open shooter
        let near = 0; for (const o of this.opp(side)) if (dst(o, p) < 6 && (o.x - p.x) * dir > -1.5) near++;
        if (near >= 2 && d < 20 && Math.random() < dt * (3.4 + (a.pass - 70) * 0.07)) {
          const k = this.kickOut(p); if (k !== null) { p.driving = false; this.doPass(p, k); return; }
        }
        if (def.d < 1.4 && def.p.stun <= 0 && Math.random() < dt * 1.2) {
          const k = this.kickOut(p), t = k !== null ? k : this.bestPassTarget(p, { x: 0, y: 0 });
          if (t !== null && this.laneRisk(p, this.teams[side].start[t]) < 0.5) { p.driving = false; this.doPass(p, t); return; }
        }
        // rim protected → floater or pull-up instead of running into the big man
        if (d > 7.6 && d < 17.5 && this.opp(side).some(o => dst(o, hoop) < 7 && dst(o, p) < 11)) {
          const rate = d < 12.5 ? 1.3 + (a.layup - 78) * 0.05 : 0.9 + (a.mid - 78) * 0.06 + (def.d > 3 ? 0.5 : 0);
          if (Math.random() < dt * Math.max(0, rate)) { p.driving = false; if (d < 12.5) p._floT = this.gameTime; this.startCharge(p, true); return; }
        }
        if (d < 6.6) { p.driving = false; this.startCharge(p, true); return; }
        if (p.driveT <= 0) {
          p.driving = false;
          if (d < 20 && (sc < 4 || Math.random() < (def.d > 3.2 ? 0.42 : 0.12) + (a.mid - 76) * 0.012)) { this.startCharge(p, true); return; } // pull-up
          const k = this.kickOut(p); if (k !== null) { this.doPass(p, k); return; }
          p.aiTarget = { x: hoop.x - dir * 25.2, y: clamp(p.y + rnd(-6, 6), 8, 42) }; p.aiT = 0.8;
        }
        return;
      }
      // open floor → attack the rim before the defence is set
      if (ahead <= 1 && d > 7 && d < 44) { p.driving = true; p.driveT = 2.6; p.aiT = 0; return; }
      if (p.aiT > 0) {
        p.aiT -= dt;
        p.sprinting = false;
        // drift toward target spot while thinking
        if (p.aiTarget) this.moveTo(p, p.aiTarget.x, p.aiTarget.y, dt, 0.7);
        else this.steer(p, 0, 0, dt, 0.5);
        return;
      }
      // ---------- decide ----------
      const lp = this.lastPass, caught = !!(lp && lp.to === p && this.gameTime - lp.time < 1.7);
      p.aiTarget = { x: p.x, y: p.y };
      if (sc <= 3.2) {
        if (d < 29) { this.startCharge(p, true); return; }
        p.driving = true; p.driveT = 1.6; p.aiT = 0; return;
      }
      if (p.sbShot) { const ok = this.gameTime - p.sbShot < 0.8 && d < 29; p.sbShot = 0; if (ok) { this.startCharge(p, true); return; } }
      const open = clamp((def.d - 2.1) / 4.2, 0, 1), hurry = clamp((13 - sc) / 11, 0, 1);
      let pShoot = 0;
      if (three) { if (d < 28) pShoot = clamp((a.three - 60) * 0.021, 0, 0.6) * (0.08 + open * 1.9 + hurry * 0.5) * (caught ? 1.7 : 0.8); }
      else if (d > 7.4 && d < 22) pShoot = clamp((a.mid - 64) * 0.009, 0, 0.3) * (0.25 + open * 0.9 + hurry * 0.9) * (d < 13 ? 1.25 : 0.8);
      // lane openness
      let lane = 0;
      for (const o of this.opp(side)) {
        const between = (o.x - p.x) * dir > 0 && Math.abs(o.x - hoop.x) < Math.abs(p.x - hoop.x) + 1;
        if (between && Math.abs(o.y - p.y) < 3.4) lane = Math.max(lane, 1 - Math.abs(o.y - p.y) / 3.4);
      }
      const rolling = this.pnr && this.pnr.side === side && this.pnr.stage !== 'set';
      let pDrive = (0.02 + (a.layup - 70) * 0.0018 + (a.dunk - 60) * 0.0006 + (a.speed - 70) * 0.0018 + (1 - lane) * 0.10) * (sc > 15 ? 0.6 : 1) + hurry * 0.12 + (rolling ? 0.22 : 0) + (d < 13 ? 0.3 : 0);
      if (p.slot === 4 && d > 13) pDrive *= 0.45;
      if (!this.frontcourt(side, p.x + dir * 2)) pDrive = 0;
      pDrive = clamp(pDrive, 0.01, 0.6);
      // pass options
      let best = { slot: null, score: -1 };
      for (const m of this.teams[side].start) {
        if (m === p) continue;
        const od = this.nearestOpp(m).d;
        const md = dst(m, hoop);
        if (!this.frontcourt(side, m.x)) continue; // never back over half court
        let s = Math.min(6, od) * 0.42 - Math.hypot(m.x - p.x, m.y - p.y) * 0.02 - this.laneRisk(p, m) * 2.6;
        if (m.slot === this.lockSlot && this.callBallT > 0) s += 3;
        if (this.isThree(m.x, m.y, side) && od > 4) s += 0.5 + clamp((m.attrs.three - 74) * 0.03, -0.3, 0.7);
        if (md < 8 && od > 2.6) s += 1.1;
        if (this.pnr && this.pnr.side === side && this.pnr.handler === p && this.pnr.stage !== 'set' && m.slot === this.pnr.slot && od > 1.6) s += 1.0; // v4.1.0: 롤/팝으로 열린 스크리너
        if (lp && lp.from === m && this.gameTime - lp.time < 2.5) s -= 0.7; // no ping-pong
        s += (m.ovr - 82) * 0.012;
        if (s > best.score) best = { slot: m.slot, score: s };
      }
      let pPass = best.slot !== null ? clamp(0.06 + best.score * (0.11 + (a.pass - 70) * 0.003), 0.03, 0.55) : 0;
      if (def.d < 1.7 && p.slot < 4) pPass += 0.1;
      // pick & roll call (v3.1.0: 픽앤롤 중심 전술이면 훨씬 자주 부른다)
      const pnrTac = this.offTactic(side) === 'pnr';
      if (p.slot <= 2 && sc < 21 && sc > 6 && !this.pnr && d > 20 && Math.random() < (pnrTac ? 0.78 : 0.3)) {
        this.callPnR(p); if (this.pnr) { const scr = this.teams[side].start[this.pnr.slot]; if (scr && scr.attrs.three >= 76 && Math.random() < 0.5) this.pnr.mode = 'pop'; }
        p.aiT = 0.9; return;
      }
      const roll = Math.random();
      if (roll < pShoot) { this.startCharge(p, true); return; }
      if (roll < pShoot + pDrive) {
        if (def.d < 3.4 && a.handle > 72 && Math.random() < 0.55) this.aiMove(p, Math.random() < 0.72 ? 'cross' : (Math.random() < 0.5 ? 'hesi' : 'spin'));
        p.driving = true; p.driveT = clamp(d / 11, 1.1, 2.4); p.aiT = 0; return;
      }
      // star guards create their own look: step back behind the line, then fire
      if (d > 17 && d < 26.5 && sc < 17 && open < 0.5 && a.three >= 82 && a.handle >= 80 && Math.random() < 0.09 + (a.three - 82) * 0.008) {
        this.aiMove(p, 'stepback'); p.sbShot = this.gameTime; p.aiT = 0.3; p.aiTarget = null; return;
      }
      if (roll < pShoot + pDrive + pPass) { this.doPass(p, best.slot); return; }
      // relocate / dribble around
      p.aiTarget = { x: hoop.x - dir * (three || d > 18 ? 25.2 : rnd(15, 24)), y: clamp(p.y + rnd(-9, 9) + (25 - p.y) * 0.2, 6, 44) };
      p.aiT = rnd(0.55, 1.15);
      p.sprinting = false;
      if (def.d < 3 && a.handle > 78 && Math.random() < 0.28) this.aiMove(p, 'cross');
      this.moveTo(p, p.aiTarget.x, p.aiTarget.y, dt, 0.85);
    }

    // ───────────────────────── AI: defense ─────────────────────────
    // v3.1.0: 존 디펜스 포지션 (2-3 존 / 3-2 존) — 공 위치에 따라 존이 볼 쪽으로 이동
    zoneSpot(side, slot, tactic) {
      const own = this.ownHoop(side), dir = this.attackDir(side); // dir = 상대 골대 방향
      const b = this.ball; const bx = b.carrier ? b.carrier.x : b.x, by = b.carrier ? b.carrier.y : b.y;
      let d, y;
      if (tactic === 'zone23') { // 가드 2명 탑, SF· PF·C 3명 백라인
        if (slot === 0) { d = 19.5; y = 19; }
        else if (slot === 1) { d = 19.5; y = 31; }
        else if (slot === 2) { d = 6.5; y = 8; }
        else if (slot === 4) { d = 4.5; y = 25; }
        else { d = 6.5; y = 42; }
      } else { // 3-2 존: 가드 3명 외곽, 빅맨 2명 페인트
        if (slot === 0) { d = 20; y = 25; }
        else if (slot === 1) { d = 19; y = 14; }
        else if (slot === 2) { d = 19; y = 36; }
        else if (slot === 3) { d = 6; y = 20; }
        else { d = 6; y = 30; }
      }
      const ballD = (bx - own.x) * dir;
      const shiftD = clamp((ballD - d) * 0.22, -6, 5), shiftY = clamp((by - y) * 0.30, -7, 7);
      let tx = own.x + dir * (d + shiftD), ty = clamp(y + shiftY, 3, 47);
      if (Math.abs(bx - own.x) < 19 && by > 17 && by < 33) tx = own.x + dir * Math.min(d, 9); // 볼이 페인트에 들어오면 수축
      return { x: clamp(tx, 2, 92), y: ty };
    }
    aiDefender(p, dt, human) {
      const side = p.side, b = this.ball, carrier = b.carrier;
      const own = this.ownHoop(side);
      const offTeam = this.teams[other(side)].start;
      const man = offTeam[p.slot] || offTeam[0];
      // v3.5.0: human=true → 원격 조작 수비수(친구 매치 게스트)의 idle 자동 수비. 이 경우 AI 보정·자동 스틸 없이 사람 입력을 존중한다.
      const humanInput = human ? (this.remote ? this.remote.input : null) : null;
      const isHumanCtl = human ? true : this.isControlled(p);
      const ctlAI = !isHumanCtl;
      // jumping defenders hold their spot in the air
      let tx, ty, mul = 0.98 * ((side === 'away' && !human) ? (1 + this.diff.aiSpeed) : 1);
      const dtact = this.defTactic(side);
      const press = dtact === 'press';
      if (this.state === 'loose') {
        p.handsUp = false; p.tight = false;
        if (p.rebT > 0) { this.steer(p, 0, 0, dt, 0.6); return; }
        const lx = b.x + b.vx * 0.25, ly = b.y + b.vy * 0.25;
        // closest 2 defenders crash; others box out
        p.sprinting = p.stamina > 0.1;
        this.moveTo(p, clamp(lx, 1, 93), clamp(ly, 1, 49), dt, 1.05);
        return;
      }
      if (this.state === 'shot') {
        p.handsUp = false; p.tight = false;
        if (p.rebT > 0) { this.steer(p, 0, 0, dt, 0.5); return; }
        const ang = Math.PI * 0.15 + (p.slot % 3) * Math.PI * 0.35;
        const rr = 3.5 + p.slot * 1.4;
        this.moveTo(p, clamp(own.x - this.attackDir(side) * Math.cos(ang) * rr, 1, 93), clamp(25 + Math.sin(ang) * rr, 2, 48), dt, 1);
        return;
      }
      // v4.1.0: 진짜 더블팀 — 1차 매치업 수비수 + 헬프 수비수 두 명이 볼 핸들러 양옆 플랭크에서 트랩 압박
      if (this.dbl && this.dbl.side === side && (p.slot === this.dbl.primarySlot || p.slot === this.dbl.helperSlot) && carrier && carrier.side !== side) {
        p.handsUp = true; p.tight = true;
        const tgt = this.trapTarget(p);
        const d = dst(p, carrier);
        p.sprinting = d > 2.6 && p.stamina > 0.12;
        if (isHumanCtl) p.handsUp = !!(humanInput ? humanInput.hands : this.input.hands);
        if (p.jumpT > 0) { this.steer(p, 0, 0, dt, 0.4); return; }
        if (ctlAI && p.stealCd <= 0 && d < 2.7 && Math.random() < dt * (p.slot === this.dbl.helperSlot ? 1.05 : 0.85) * (side === 'away' ? this.diff.aiReact : 1)) { this.trySteal(p); return; }
        if (tgt) this.moveTo(p, tgt.x, tgt.y, dt, 1.06); else this.moveTo(p, carrier.x, carrier.y, dt, 1.04);
        return;
      }
      // v4.1.0: 더블팀 해제 후 헬프 수비수는 자기 매치업으로 즉시 복귀(스프린트)
      if (p.returnT > 0 && man && carrier && man !== carrier) {
        const rdx = own.x - man.x, rdy = own.y - man.y, rl = Math.hypot(rdx, rdy) || 1;
        p.handsUp = false; p.tight = false; p.sprinting = true;
        if (p.jumpT > 0) { this.steer(p, 0, 0, dt, 0.4); return; }
        this.moveTo(p, clamp(man.x + rdx / rl * 1.7, 1.5, 92.5), clamp(man.y + rdy / rl * 1.7, 1.5, 48.5), dt, 1.05);
        return;
      }
      // v3.1.0: 존 디펜스 (2-3 / 3-2) — 매치업 대신 존 위치를 지킨다
      if ((dtact === 'zone23' || dtact === 'zone32') && carrier) {
        const zs = this.zoneSpot(side, p.slot, dtact);
        let onBall = null, bd0 = 1e9;
        for (const q of this.teams[side].start) { const dd = dst(q, carrier); if (dd < bd0) { bd0 = dd; onBall = q; } }
        let zx = zs.x, zy = zs.y;
        if (p === onBall || dst(p, carrier) < 4.2) {
          const dx = own.x - carrier.x, dy = own.y - carrier.y, l = Math.hypot(dx, dy) || 1;
          const gap = p.tight ? 1.3 : 1.9; zx = carrier.x + dx / l * gap; zy = carrier.y + dy / l * gap;
        } else if (man && !this.isThree(man.x, man.y, other(side))) {
          zx = lerp(zx, man.x, 0.35); zy = lerp(zy, man.y, 0.35); // 근처 상대를 놓치지 않게 살그머니 따라감
        }
        p.handsUp = !!((carrier.charge && dst(p, carrier) < 5.2) || (isHumanCtl && (humanInput ? humanInput.hands : this.input.hands)));
        p.tight = isHumanCtl ? !!(humanInput ? (humanInput.post || humanInput.defend) : (this.input.post || this.input.defend)) : false;
        p.sprinting = Math.hypot(zx - p.x, zy - p.y) > 6 && p.stamina > 0.12;
        if (p.jumpT > 0) { this.steer(p, 0, 0, dt, 0.4); return; }
        if (ctlAI && p.stealCd <= 0 && p === onBall && dst(p, carrier) < 2.6) {
          const a = this.eff(p);
          if (Math.random() < dt * clamp(0.04 + (a.steal - 70) * 0.003, 0.02, 0.15) * this.diff.aiReact) { this.trySteal(p); return; }
        }
        this.moveTo(p, zx, zy, dt, mul);
        return;
      }
      const isOnBall = carrier && man === carrier;
      if (isOnBall) {
        const dx = own.x - man.x, dy = own.y - man.y, l = Math.hypot(dx, dy) || 1;
        // v3.5.0: 사용자가 조종하는 수비수(또는 idle 자동 수비)는 일반 AI보다 한 발짝 더 붙어서 자기 매치업을 따라간다
        const gap = p.tight ? 1.35 : (press ? 1.6 : (isHumanCtl ? 2.05 : 2.5));
        tx = man.x + dx / l * gap; ty = man.y + dy / l * gap;
        const d = dst(p, man);
        // hands up when shooter charging nearby
        p.handsUp = (man.charge && d < 5.2) || (isHumanCtl && (humanInput ? humanInput.hands : this.input.hands));
        if (isHumanCtl) p.tight = !!(humanInput ? (humanInput.post || humanInput.defend) : (this.input.post || this.input.defend));
        else p.tight = d > 4.5 || press;
        // AI steal attempts
        if (ctlAI && p.stealCd <= 0 && d < 2.6) {
          const a = this.eff(p);
          if (Math.random() < dt * clamp(0.05 + (a.steal - 70) * 0.003, 0.02, 0.15) * (this.isControlled(man) ? 2.2 : 1) * this.diff.aiReact * (press ? 1.7 : 1)) { this.trySteal(p); return; } // v2.2.0: no constant reaching
        }
        p.sprinting = d > gap + 1.2 && p.stamina > 0.12;
      } else {
        // off-ball: sag toward ball / help in paint
        // v2.2.0: help position depends on how far the ball is; on the pass he closes out to his man
        const bx = b.x, by = b.y, far = Math.hypot(bx - man.x, by - man.y);
        const coming = b.state === 'pass' && b.pass && b.pass.to === man && b.pass.t > 0.24;
        const gx = lerp(bx, own.x, 0.42), gy = lerp(by, own.y, 0.42);
        const dx = gx - man.x, dy = gy - man.y, l = Math.hypot(dx, dy) || 1;
        const mh = Math.hypot(own.x - man.x, own.y - man.y);
        const oppFront = this.frontcourt(other(side), bx);
        const sag = press ? (oppFront ? Math.min(mh * 0.3, 4.2) : 1.9) : (coming ? 3.2 : Math.min(mh * 0.42, clamp(far * 0.27, 2.6, 8.4) + (man.attrs.three < 70 && mh > 20 ? 2 : 0)));
        tx = man.x + dx / l * sag; ty = man.y + dy / l * sag;
        // the defender closest to the rim steps in front of a drive
        if (carrier && carrier !== man) {
          const cd = Math.hypot(own.x - carrier.x, own.y - carrier.y), v = (carrier.vx * (own.x - carrier.x) + carrier.vy * (own.y - carrier.y)) / (cd || 1);
          if (cd < 20 && (v > 6 || cd < 9)) {
            let hp = null, hd = 1e9; for (const o of this.teams[side].start) { if (offTeam[o.slot] === carrier) continue; const q = dst(o, own); if (q < hd) { hd = q; hp = o; } }
            if (hp === p) { const k = clamp(4.2 / (cd || 1), 0.2, 0.75); tx = lerp(own.x, carrier.x, k); ty = lerp(own.y, carrier.y, k); }
          }
        }
        tx = clamp(tx, 1.5, 92.5); ty = clamp(ty, 1.5, 48.5);
        p.handsUp = isHumanCtl ? !!(humanInput ? humanInput.hands : this.input.hands) : false;
        p.tight = isHumanCtl ? !!(humanInput ? (humanInput.post || humanInput.defend) : (this.input.post || this.input.defend)) : false;
        p.sprinting = Math.hypot(tx - p.x, ty - p.y) > (coming ? 4 : 7) && p.stamina > 0.12;
        // transition defence: get back in front of the ball before finding your man
        if (carrier && Math.abs(own.x - carrier.x) > 29) {
          const od = this.attackDir(other(side));
          if ((tx - carrier.x) * od < 10) { const lim = own.x - od * (5 + p.slot * 2); tx = carrier.x + od * (11 + p.slot * 2.5); if ((tx - lim) * od > 0) tx = lim; ty = lerp(ty, 25, 0.4); p.sprinting = p.stamina > 0.05; }
        }
      }
      // P&R screen resistance: screener body slows the on-ball defender
      if (this.pnr && this.pnr.stage === 'set' && this.pnr.side !== side) {
        const scr = this.teams[this.pnr.side].start[this.pnr.slot];
        if (scr && Math.hypot(scr.x - p.x, scr.y - p.y) < 1.7) mul *= 0.55;
      }
      if (p.jumpT > 0) { this.steer(p, 0, 0, dt, 0.4); return; }
      this.moveTo(p, tx, ty, dt, mul);
    }

    // ───────────────────────── shot flight ─────────────────────────
    updateShot(dt) {
      const b = this.ball, sh = b.shot;
      if (!sh) { this.state = 'live'; return; }
      // players crash the glass
      const up = this.ctrlP;
      for (const p of this.all()) {
        p.passTarget = false;
        if (p === up) continue;
        if (p.rebT > 0) { p.rebT -= dt; this.steer(p, 0, 0, dt, 0.7); continue; }
        if (p.crash) { p.sprinting = p.stamina > 0.1 && p.side !== sh.p.side; this.moveTo(p, p.crash.x, p.crash.y, dt, p.side === sh.p.side ? 0.9 : 1.02); }
      }
      // user controlled player still moves
      if (up) {
        up.handsUp = this.input.hands && this.poss !== 'home';
        if (up.rebT > 0) up.rebT -= dt;
        const inp = this.userInputDir();
        if (inp.l > 0.08 && up.jumpT <= 0) { up.sprinting = this.input.sprint; this.steer(up, inp.x, inp.y, dt, 1); }
        else if (up.jumpT <= 0) { up.sprinting = false; this.steer(up, 0, 0, dt, 0.6); }
      }
      sh.t += dt;
      const u = clamp(sh.t / sh.dur, 0, 1);
      b.x = lerp(sh.sx, sh.hoop.x, u);
      b.y = lerp(sh.sy, sh.hoop.y, u);
      b.z = lerp(sh.sz, 10, u) + 4 * sh.arc * u * (1 - u);
      // goaltending: a defender touching the ball on its downward flight near the rim → basket counts
      for (const o of this.opp(sh.p.side)) {
        if (!sh.gt && o.jumpT > 0 && u > 0.62 && b.z > 9.0 && b.z < 12.6) {
          const dd = Math.hypot(o.x - sh.hoop.x, o.y - sh.hoop.y);
          if (dd < 2.4 && Math.abs(o.x - b.x) < 1.6 && Math.abs(o.y - b.y) < 1.6) {
            sh.gt = true;
            SFX.whistle(); this.toast('골텐딩! 수비가 내려가는 공을 건드렸습니다 — 득점 인정', 'warn');
            this.emit({ type: 'goaltending', name: o.name });
            sh.make = true; sh.green = false; sh.contest = 0;
            break;
          }
        }
      }
      if (u >= 1) this.resolveShot();
    }

    resolveShot() {
      const b = this.ball, sh = b.shot;
      if (!sh) return;
      b.shot = null;
      const p = sh.p, hoop = sh.hoop, side = p.side;
      const rimSide = hoop.x > 47 ? 'right' : 'left';
      this.rimFx[rimSide] = 1;
      // net ripple direction = ball travel direction as it passes through the rim
      { const ddx = hoop.x - sh.sx, ddy = hoop.y - sh.sy, dl = Math.hypot(ddx, ddy) || 1; this.rimDir[rimSide] = { x: ddx / dl, z: ddy / dl }; }
      if (sh.make) {
        this.refArm = Math.max(this.refArm, 1.6);
        this.thrillT = Math.max(this.thrillT, sh.type === 'dunk' ? 2.2 : 1.4);
        if (sh.type === 'dunk') p.hangT = 0.55;
        this.addScore(side, sh.pts, p);
        // takeover gains — both teams (v2.1.0 FIX)
        {
          if (sh.pts === 3) this.addTakeover('shoot', 9, side);
          else if (sh.type === 'dunk') this.addTakeover('finish', 11, side);
          else if (sh.type === 'layup' || sh.type === 'floater') this.addTakeover('finish', 8, side);
          else this.addTakeover('shoot', 6, side);
          if (sh.green) this.addTakeover('shoot', 4, side);
        }
        // assist
        if (p._assistFrom && p._assistFrom.side === side) {
          const best = (p._assistFrom !== p);
          if (best) { p._assistFrom.stats.ast++; this.addTakeover('play', 12, side); }
        }
        p._assistFrom = null;
        const clean = sh.green || sh.contest < 0.28;
        if (clean) SFX.swish(); else { SFX.rim(); setTimeout(() => SFX.swish(), 90); }
        SFX.cheer();
        this.emit({
          type: 'made', side, pts: sh.pts, name: p.name, green: sh.green, shotType: sh.type,
          score: { home: this.score.home, away: this.score.away }, foul: sh.fouled
        });
        this.state = 'made'; this.madeT = sh.fouled ? 0.75 : 0.5;
        this.pending = sh.fouled ? { type: 'ft', shooter: p, count: 1 } : { type: 'inbound', side: other(side) };
        b.z = 9.5; b.x = hoop.x; b.y = hoop.y; b.vx = 0; b.vy = 0;
        if (this.buzzerPending) {
          this.buzzerPending = false;
          this.clock = 0; this.endQuarter();
        }
        return;
      }
      // miss
      SFX.rim();
      if (Math.random() < 0.25) SFX.backboard();
      if (sh.fouled && sh.blocker) {
        // shooting foul on a miss → free throws, ball dead
        const n = sh.type === 'three' ? 3 : 2;
        this.applyFoul(sh.blocker, p, true);
        this.beginDead('슛 파울! 자유투 ' + n + '개', { type: 'ft', shooter: p, count: n }, 1.25);
        if (this.buzzerPending) { this.buzzerPending = false; this.endQuarter(); }
        return;
      }
      if (this.buzzerPending) { this.buzzerPending = false; this.clock = 0; this.endQuarter(); return; }
      // loose ball rebound
      const ang = rnd(0, Math.PI * 2), sp = rnd(3.5, 9.5);
      // rebound bounces toward the paint (away from baseline)
      const dirIn = this.attackDir(side) > 0 ? -1 : 1;
      this.turnBallLoose(hoop.x + dirIn * rnd(0.5, 1.6), hoop.y + rnd(-0.8, 0.8), dirIn * rnd(2, 6) + Math.cos(ang) * sp * 0.5, Math.sin(ang) * sp, rnd(6.5, 10.5), side, {});
    }

    turnBallLoose(x, y, vx, vy, vz, offenseSide, info) {
      const b = this.ball;
      b.carrier = null; b.state = 'loose'; b.shot = null; b.pass = null;
      b.x = x; b.y = y; b.z = 8.5; b.vx = vx; b.vy = vy; b.vz = vz;
      this.state = 'loose';
      this.looseOffense = offenseSide;
      this.looseT = 0; this.looseId = (this.looseId || 0) + 1;
      for (const q of this.all()) { q.hasBall = false; q.charge = null; q.passTarget = false; q.paintT = 0; if (q.rebT === undefined) q.rebT = 0; }
      this.emit({ type: 'loose' });
    }

    updateLoose(dt) {
      const b = this.ball;
      // physics
      b.vz -= 30 * dt;
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      const fr = Math.exp(-1.1 * dt);
      if (b.z <= 0.42) {
        b.z = 0.42;
        if (b.vz < -1.2) { b.vz = -b.vz * 0.55; b.vx *= 0.82; b.vy *= 0.82; SFX.dribble(); }
        else { b.vz = 0; b.vx *= fr; b.vy *= fr; }
        if (Math.abs(b.vx) < 0.4) b.vx = 0; if (Math.abs(b.vy) < 0.4) b.vy = 0;
      }
      this.looseT += dt;
      // out of bounds
      if (b.x < -0.6 || b.x > 94.6 || b.y < -0.6 || b.y > 50.6) {
        if (this.buzzerPending) { this.buzzerPending = false; this.clock = 0; this.endQuarter(); return; }
        SFX.whistle(); this.toast('아웃 오브 바운드', 'warn');
        this.beginDead('아웃 오브 바운드 — 상대 공', { type: 'inbound', side: other(this.looseOffense) }, 1.0);
        this.emit({ type: 'violation', text: '아웃 오브 바운드', side: this.looseOffense });
        return;
      }
      // players chase
      const up = this.ctrlP;
      // lead the ball by its estimated landing time
      const tLand = b.z > 0.5 ? Math.max(0, (b.vz + Math.sqrt(Math.max(0, b.vz * b.vz + 60 * b.z))) / 30) : 0;
      const lx = clamp(b.x + b.vx * Math.min(tLand, 0.5), 1, 93), ly = clamp(b.y + b.vy * Math.min(tLand, 0.5), 1, 49);
      // v2.2.0: only the two closest players of each team fight for the ball, the others box out or keep the floor balanced
      for (const sd of ['home', 'away']) {
        const near = this.teams[sd].start.filter(p => p !== up).sort((p, q) => Math.hypot(p.x - lx, p.y - ly) - Math.hypot(q.x - lx, q.y - ly));
        near.forEach((p, i) => {
          if (p.rebT > 0) { p.rebT -= dt; this.steer(p, 0, 0, dt, 0.5); return; }
          if (i < 2 || this.looseT > 2.4) { p.sprinting = p.stamina > 0.08 && this.looseT < 0.9; this.moveTo(p, lx, ly, dt, 1.05); return; }
          p.sprinting = false; let tx = p.crash ? p.crash.x : p.x, ty = p.crash ? p.crash.y : p.y;
          const q = Math.hypot(tx - lx, ty - ly); if (q < 6) { const k = (6 - q) / (q || 1); tx += (tx - lx) * k || 3; ty += (ty - ly) * k || 3; } // leave the two in the scrum some room
          this.moveTo(p, clamp(tx, 2, 92), clamp(ty, 2, 48), dt, 0.72);
          const fx = lx - p.x, fy = ly - p.y, fl = Math.hypot(fx, fy) || 1; if (Math.hypot(p.vx, p.vy) < 3) { p.fx += (fx / fl - p.fx) * Math.min(1, dt * 7); p.fy += (fy / fl - p.fy) * Math.min(1, dt * 7); }
        });
      }
      if (up && up.rebT > 0) up.rebT -= dt;
      if (up) {
        const inp = this.userInputDir();
        if (inp.l > 0.08) { up.sprinting = this.input.sprint && up.stamina > 0.04; this.steer(up, inp.x, inp.y, dt, 1); }
        else { up.sprinting = false; this.steer(up, 0, 0, dt, 1); }
      }
      // v2.2.0: bigs go up for the ball and can catch it above the rim line while it is coming down
      if (b.vz < 2 && b.z > 5 && this.looseT > 0.12) {
        for (const p of this.all()) {
          if (p === up || p.jumpT > 0 || p.rebT > 0 || p.jumpedFor === this.looseId) continue; const reach = p.attrs.height * 1.30 + 0.9; const tt = (b.vz + Math.sqrt(Math.max(0, b.vz * b.vz + 64 * Math.max(0, b.z - reach)))) / 32;
          if (tt < 0.30 && Math.hypot(b.x + b.vx * tt - p.x, b.y + b.vy * tt - p.y) < 2.3) { p.jumpedFor = this.looseId; this.jump(p); }
        }
      }
      if (b.vz < 0 && b.z >= 2.7) {
        let best = null, bd = 1e9; for (const p of this.all()) { if (p.jumpT <= 0 || p.rebT > 0) continue; const reach = p.attrs.height * 1.30 + p.z; const d = Math.hypot(p.x - b.x, p.y - b.y) - (this.eff(p).reb - 70) * 0.012; if (b.z < reach && b.z > p.attrs.height * 0.8 && d < 1.55 && d < bd) { bd = d; best = p; } }
        if (best) { this.grabRebound(best); return; }
      }
      // pickup
      if (b.z < 2.7) {
        let best = null, bd = 1e9;
        for (const p of this.all()) {
          if (p.rebT > 0) continue;
          const reach = 1.3 + (p.attrs.height - HEIGHT_REF) * 0.16;
          const d = Math.hypot(p.x - b.x, p.y - b.y);
          if (d < reach && d < bd) { bd = d; best = p; }
        }
        if (best) this.grabRebound(best);
      }
      // dead-ball safety (if nobody grabs for 6 sec, nearest player gets it)
      if (this.looseT > 6) { let best = null, bd = 1e9; for (const p of this.all()) { const d = Math.hypot(p.x - b.x, p.y - b.y); if (d < bd) { bd = d; best = p; } if (p.rebT <= 0) { } } if (best) this.grabRebound(best, true); }
    }

    grabRebound(p, force) {
      if (this.state !== 'loose') return;
      const b = this.ball;
      const prev = this.looseOffense;
      p.hasBall = true; b.carrier = p; b.state = 'held'; b.vx = b.vy = b.vz = 0;
      p.catchT = 0.45; p.stats.reb++;
      const offReb = p.side === prev;
      this.setPossession(p.side, offReb ? 'oreb' : 'dreb');
      if (offReb) this.shotClock = Math.min(this.shotClock, 14);
      // scrum winner on offense keeps ball; set state live
      this.state = 'live';
      this.backcourtDone = this.frontcourt(p.side, p.x);
      if (!this.backcourtDone) this.backcourtT = 8;
      SFX.catchBall();
      this.emit({ type: 'rebound', name: p.name, side: p.side, offReb });
      this.addTakeover('reb', offReb ? 12 : 9, p.side);
      this.toast(offReb ? (p.name + ' 공격 리바운드! (14초)') : (p.name + ' 수비 리바운드'), offReb ? 'good' : 'info');
      if (p.side === 'home' && this.lockSlot === null) this.setCtrl(p.slot);
    }

    // ───────────────────────── dead ball ─────────────────────────
    updateDead(dt) {
      this.deadT -= dt;
      // players drift back to spots
      for (const p of this.all()) { p.sprinting = false; this.steer(p, 0, 0, dt, 0.5); }
      if (this.deadT <= 0) {
        const pd = this.pending; this.pending = null;
        if (!pd) { this.startInbound(this.poss, 'dead'); return; }
        if (pd.type === 'inbound') {
          if (this.clock <= 0) { this.endQuarter(); return; }
          this.startInbound(pd.side, 'dead', this.deriveInboundLoc(pd.side, this.deadSpot));
        } else if (pd.type === 'ft') {
          this.startFT(pd.shooter, pd.count);
        }
      }
    }
    updateMade(dt) {
      const b = this.ball;
      this.madeT -= dt;
      b.z = Math.max(0.4, b.z - dt * 17);
      for (const p of this.all()) { p.sprinting = false; if (!this.isControlled(p)) this.steer(p, 0, 0, dt, 0.6); }
      if (this.madeT <= 0) {
        const pd = this.pending; this.pending = null;
        if (this.clock <= 0) { this.endQuarter(); return; }
        if (pd && pd.type === 'ft') this.startFT(pd.shooter, pd.count);
        else this.startInbound(pd ? pd.side : other(this.poss), 'made');
      }
    }

    // ───────────────────────── free throws ─────────────────────────
    startFT(shooter, count) {
      this.state = 'ft'; this.ft = { shooter, left: count, total: count, phase: 'setup', t: 0, charge: null, results: [], autoT: 0 };
      this.ball.carrier = null; this.ball.state = 'ft'; this.ball.z = 3;
      const side = shooter.side, dir = this.attackDir(side), hoop = this.attackHoop(side);
      const lineX = hoop.x - dir * 13.75; // 19 ft from baseline; hoop 5.25 from baseline → 13.75 ft back
      // shooter
      shooter.x = lineX; shooter.y = 25; shooter.vx = shooter.vy = 0; shooter.hasBall = true;
      // other players
      const off = this.teams[side].start, def = this.teams[other(side)].start;
      let oi = 0, di = 0;
      for (const p of this.all().sort((a, b) => b.slot - a.slot)) {
        p.charge = null; p.hasBall = (p === shooter); p.handsUp = false; p.tight = false; p.sprinting = false; p.vx = p.vy = 0; p.driving = false;
        if (p === shooter) continue;
        if (p.side === side) {
          const spots = [[lineX + dir * 8, 16.1], [lineX + dir * 8, 33.9], [lineX - dir * 10.5, 13], [lineX - dir * 10.5, 37]];
          const s = spots[oi++ % 4]; p.x = s[0]; p.y = s[1];
        } else {
          const spots = [[lineX + dir * 11.4, 16.1], [lineX + dir * 11.4, 33.9], [lineX + dir * 4.6, 16.1], [lineX + dir * 4.6, 33.9], [lineX - dir * 13, 27]]; // official lane spaces, defence closest to the rim
          const s = spots[di++ % 5]; p.x = s[0]; p.y = s[1];
        }
      }
      this.ball.x = shooter.x; this.ball.y = shooter.y; this.ball.z = 3.2;
      if (this.lockSlot === null) this.setCtrl(shooter.slot);
      const remoteShoots = !!(this.remote && shooter.side === this.remote.side);
      this.ft.autoT = ((shooter.side === 'away' && !remoteShoots) || (shooter.side === 'home' && this.lockSlot !== null && shooter.slot !== this.lockSlot)) ? 0.9 : 0;
    }
    ftShootDown() {
      const ft = this.ft; if (!ft || ft.phase !== 'ready' || ft.charge) return;
      ft.charge = { t: 0, m: 0, dur: 0.68, ai: false };
    }
    ftShootUp() {
      const ft = this.ft; if (!ft || !ft.charge) return;
      this.resolveFT();
    }
    updateFT(dt) {
      const ft = this.ft; if (!ft) { this.state = 'live'; return; }
      const sh = ft.shooter;
      if (ft.phase !== 'flight' && ft.phase !== 'result') { this.ball.x = sh.x; this.ball.y = sh.y; } else { const h = this.attackHoop(sh.side), u = ft.phase === 'flight' ? clamp(ft.t / 0.86, 0, 1) : 1; this.ball.x = lerp(sh.x, h.x, u); this.ball.y = lerp(sh.y, h.y, u); this.ball.z = lerp(8.4, 10, u) + 12 * u * (1 - u); }
      if (ft.phase !== 'flight' && ft.phase !== 'result') this.ball.z = ft.charge ? 3.4 + clamp(ft.charge.m, 0, 1) * 2.4 : 3.2;
      if (ft.phase === 'setup') {
        ft.t += dt;
        if (ft.t > 0.75) { ft.phase = 'ready'; ft.t = 0; }
        return;
      }
      if (ft.phase === 'ready') {
        ft.t += dt;
        // AI / non-user shooter auto releases
        const userShoots = ft.autoT === 0;
        if (userShoots) {
          if (ft.charge) { ft.charge.t += dt; ft.charge.m = ft.charge.t / ft.charge.dur; if (ft.charge.t >= 1.28) this.resolveFT(); }
        } else {
          // AI ft: auto charge after delay (release when meter reaches the target)
          if (!ft.charge && ft.t > 0.55) {
            const a = this.eff(sh);
            const rating = a.ft;
            const mp = this.meterParams(rating, 'mid');
            const gc = clamp(0.74 + (rating - 72) * 0.012, 0.25, 0.95);
            const err = Math.random() < gc ? rnd(-mp.win * 0.6, mp.win * 0.6) : rnd(mp.win * 1.1, 0.24) * (Math.random() < 0.5 ? 1 : -1);
            ft.charge = { t: 0, m: 0, dur: 1, ai: true, target: clamp(mp.g + err, 0.05, 1.2) };
          }
          if (ft.charge) { ft.charge.t += dt * 1.45; ft.charge.m = ft.charge.t; if (ft.charge.m >= ft.charge.target) this.resolveFT(); }
        }
        // user idle for 4s → rushed auto release
        if (userShoots && !ft.charge && ft.t > 4) { ft.charge = { t: 0.9, m: 0.96, dur: 1, ai: false }; this.resolveFT(); }
        return;
      }
      if (ft.phase === 'flight') { ft.t += dt; if (ft.t >= 0.86) this._applyFT(); return; }
      if (ft.phase === 'result') {
        ft.t += dt;
        if (ft.t > 0.85) {
          ft.t = 0;
          if (ft.left > 0) { ft.phase = 'setup'; ft.charge = null; }
          else { this.finishFT(); }
        }
      }
    }
    resolveFT() {
      const ft = this.ft, sh = ft.shooter, a = this.eff(sh);
      const c = ft.charge; ft.charge = null;
      const rating = a.ft;
      const mp = this.meterParams(rating, 'mid');
      const off = Math.abs(c.m - mp.g);
      const green = off <= mp.win;
      const q = green ? 1 : clamp(1 - (off - mp.win) / 0.3, 0, 0.85);
      let prob = 0.60 + (rating - 70) * 0.006;
      if (green) prob = Math.min(0.97, prob + 0.24); else prob *= (0.55 + 0.45 * q);
      if (sh.side === 'away' && !this.remote) prob += this.diff.aiShot * 0.4;
      const made = Math.random() < clamp(prob, 0.05, 0.97);
      ft.phase = 'flight'; ft.t = 0; ft.made = made; ft.green = green; sh.followT = 0.68; sh.lastShotType = 'ft'; SFX.pass();
      if (green) { SFX.green(); this.emit({ type: 'green', name: sh.name, side: sh.side }); }
    }
    _applyFT() {
      const ft = this.ft, sh = ft.shooter, made = ft.made, green = ft.green;
      sh.stats.fta++; if (made) { sh.stats.ftm++; sh.stats.pts++; }
      ft.left--; ft.results.push(made);
      if (made) { SFX.swish(); this.addScore(sh.side, 1, null); this.addTakeover('shoot', 2, sh.side); }
      else SFX.rim();
      this.emit({ type: 'ft', made, green, name: sh.name, side: sh.side, left: ft.left, score: { home: this.score.home, away: this.score.away } });
      ft.phase = 'result'; ft.t = 0; ft.lastMade = made;
      this.rimFx[this.attackHoop(sh.side).x > 47 ? 'right' : 'left'] = 1;
    }
    finishFT() {
      const ft = this.ft; const sh = ft.shooter;
      const made = ft.lastMade;
      this.ft = null; sh.hasBall = false;
      if (this.clock <= 0 && this.quarter >= this.qCount && this.score.home !== this.score.away) { this.endQuarter(); return; }
      if (made) { this.startInbound(other(sh.side), 'ft'); return; }
      // missed last FT → live rebound
      const hoop = this.attackHoop(sh.side);
      const dirIn = this.attackDir(sh.side) > 0 ? -1 : 1;
      this.turnBallLoose(hoop.x + dirIn * 1.2, 25 + rnd(-0.8, 0.8), dirIn * rnd(2, 5) + rnd(-2, 2), rnd(-4, 4), rnd(7, 9.5), sh.side, {});
      for (const q of this.all()) { q.rebT = q === sh ? 0.15 : clamp((1 - this.eff(q).reb / 115) * 0.3, 0, 0.35) + rnd(0, 0.05); }
    }

    // ───────────────────────── HUD snapshot ─────────────────────────
    getHud() {
      const st = this.state;
      return {
        state: st, paused: this.paused, quarter: this.quarter, qCount: this.qCount, qLen: this.qLen, clock: Math.max(0, this.clock), clockStr: fmtClock(this.clock),
        // v4.1.0: 경기 중 상황 음악·배지용 — 더블팀/픽앤롤 상태
        dbl: this.dbl ? { side: this.dbl.side, primarySlot: this.dbl.primarySlot, helperSlot: this.dbl.helperSlot, held: !!this.dbl.held, t: this.dbl.t, trapT: this.dbl.trapT || 0, closeT: this.dbl.closeT || 0 } : null,
        pnr: this.pnr ? { side: this.pnr.side, slot: this.pnr.slot, mode: this.pnr.mode, stage: this.pnr.stage, set: !!this.pnr.set, hit: !!this.pnr.hit } : null,
        shotClock: Math.max(0, this.shotClock), shotOn: st === 'live' && !!this.ball.carrier && this.ball.carrier.side === this.poss && !this.backcourtDone ? true : (st === 'live' && !!this.ball.carrier),
        score: { home: this.score.home, away: this.score.away },
        teamFouls: { home: this.teamFouls.home, away: this.teamFouls.away },
        timeouts: { home: this.timeouts.home, away: this.timeouts.away },
        poss: this.poss,
        takeover: { shoot: this.takeover.shoot, finish: this.takeover.finish, play: this.takeover.play, def: this.takeover.def, reb: this.takeover.reb },
        takeoverActive: this.takeoverActive, takeoverKind: this.takeoverKind,
        takeoverAway: { shoot: this.takeoverAway.shoot, finish: this.takeoverAway.finish, play: this.takeoverAway.play, def: this.takeoverAway.def, reb: this.takeoverAway.reb },
        takeoverActiveAway: this.takeoverActiveAway, takeoverKindAway: this.takeoverKindAway,
        ft: st === 'ft' && this.ft ? { left: this.ft.left, total: this.ft.total, idx: Math.min(this.ft.total, this.ft.total - this.ft.left + (this.ft.phase === 'result' ? 0 : 1)), phase: this.ft.phase, m: this.ft.charge ? this.ft.charge.m : 0 } : null,
        inbound: st === 'inbound' ? { t: this.inboundT, side: this.inboundSide, kind: this.inboundLoc ? this.inboundLoc.kind : 'baseline', label: this.inboundLoc ? this.inboundLoc.label : '' } : null,
        stamina: this.ctrlP ? this.ctrlP.stamina : 1,
        tactics: { off: this.tactics.off, def: this.tactics.def },
        context: this.context(),
        charge: this.ctrlP && this.ctrlP.charge ? { m: this.ctrlP.charge.m, g: this.ctrlP.charge.g, win: this.ctrlP.charge.win } : null,
        ctrlName: this.ctrlP ? this.ctrlP.name : '',
        msg: this.msg ? this.msg.text : null,
        backcourt: this.backcourtDone ? null : this.backcourtT,
        paintWarn: this.poss === 'home' && this.ctrlP && this.ctrlP.paintT > 1.6 ? this.ctrlP.paintT : 0
      };
    }

    // ───────────────────────── render ─────────────────────────
    render(dt) {
      if (this.skip2D) return;
      const c = this.ctx; if (!c) return;
      const W = this.W, H = this.H, s = this.cam.scale;
      // camera target
      const b = this.ball, up = this.ctrlP;
      const rx = b.x * 0.68 + (up ? up.x : b.x) * 0.32, ry = b.y * 0.68 + (up ? up.y : b.y) * 0.32;
      const halfW = W / (2 * s), halfH = H / (2 * s);
      const mx = 3, my = 3.5;
      const tx = halfW * 2 >= CW + 2 * mx ? 47 : clamp(rx, halfW - mx, CW + mx - halfW);
      const ty = halfH * 2 >= CH + 2 * my ? 25 : clamp(ry, halfH - my, CH + my - halfH);
      const k = dt > 0 ? Math.min(1, dt * 7) : 1;
      this.cam.x += (tx - this.cam.x) * k; this.cam.y += (ty - this.cam.y) * k;

      c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      c.fillStyle = '#070b12'; c.fillRect(0, 0, W, H);
      c.save();
      c.translate(W / 2, H / 2); c.scale(s, s); c.translate(-this.cam.x, -this.cam.y);
      this.drawCourt(c);
      this.drawHoops(c);
      this.drawShadows(c);
      this.drawPlayers(c);
      this.drawBall(c);
      c.restore();
      this.drawOverlay(c);
    }

    drawCourt(c) {
      const ct = this.court;
      // apron / stands
      c.fillStyle = ct.apron; c.fillRect(-24, -20, 142, 90);
      if (ct.street) {
        // chain-link fence lines around court
        c.strokeStyle = 'rgba(255,255,255,0.06)'; c.lineWidth = 0.12;
        for (let i = -16; i < 112; i += 2.2) { c.beginPath(); c.moveTo(i, -8); c.lineTo(i + 6, -3); c.stroke(); }
      } else {
        // subtle stand rows
        c.fillStyle = 'rgba(255,255,255,0.022)';
        for (let i = 0; i < 6; i++) { c.fillRect(-20, -18 + i * 2.6, 134, 1.2); c.fillRect(-20, 58 - i * 2.6 + 0.0, 134, 1.2); }
        // center court logo text on apron
        c.save(); c.globalAlpha = 0.35; c.fillStyle = ct.accent; c.font = '700 3.4px sans-serif'; c.textAlign = 'center'; c.fillText('NBA 2K27', 47, 62.5); c.restore();
      }
      // floor
      const g = c.createLinearGradient(0, 0, 94, 50);
      g.addColorStop(0, ct.floor); g.addColorStop(0.5, ct.floor2); g.addColorStop(1, ct.floor);
      c.fillStyle = g; c.fillRect(0, 0, CW, CH);
      // wood planks
      if (!ct.street) {
        for (let y = 0; y < CH; y += 1.25) {
          c.fillStyle = (Math.floor(y / 1.25) % 2) ? 'rgba(60,30,10,0.07)' : 'rgba(255,240,210,0.035)';
          c.fillRect(0, y, CW, 1.25);
        }
        for (let x = 0; x < CW; x += 9.4) { c.fillStyle = 'rgba(40,20,5,0.05)'; c.fillRect(x, 0, 0.08, CH); }
      } else {
        // asphalt speckle
        for (let i = 0; i < 260; i++) {
          const px = (i * 37.3) % 94, py = (i * 21.7) % 50;
          c.fillStyle = i % 3 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.10)';
          c.fillRect(px, py, 0.35, 0.35);
        }
        // street mural dots (Rucker vibe)
        c.save(); c.globalAlpha = 0.5; c.fillStyle = ct.accent;
        c.beginPath(); c.arc(47, 25, 5.6, 0, Math.PI * 2); c.fillStyle = '#c0392b'; c.fill();
        c.fillStyle = '#f2c14e'; c.beginPath(); c.arc(47, 25, 3.6, 0, Math.PI * 2); c.fill();
        c.restore();
      }
      // sheen
      const sg = c.createRadialGradient(40, 12, 4, 47, 25, 70);
      sg.addColorStop(0, 'rgba(255,255,255,0.12)'); sg.addColorStop(0.5, 'rgba(255,255,255,0.02)'); sg.addColorStop(1, 'rgba(0,0,0,0.25)');
      c.fillStyle = sg; c.fillRect(-24, -20, 142, 90);

      // lines
      c.strokeStyle = ct.line; c.lineWidth = 0.22; c.lineJoin = 'round';
      c.strokeRect(0, 0, CW, CH);
      c.beginPath(); c.moveTo(47, 0); c.lineTo(47, 50); c.stroke();
      c.beginPath(); c.arc(47, 25, 6, 0, Math.PI * 2); c.stroke();
      c.beginPath(); c.arc(47, 25, 2, 0, Math.PI * 2); c.stroke();

      for (const side of ['left', 'right']) {
        const hx = side === 'left' ? HOOP.left.x : HOOP.right.x;
        const x0 = side === 'left' ? 0 : 75;
        // paint
        c.fillStyle = ct.keyCol; c.globalAlpha = 0.82; c.fillRect(x0, 17, 19, 16); c.globalAlpha = 1;
        c.strokeRect(x0, 17, 19, 16);
        // FT circle
        const ftx = side === 'left' ? 19 : 75;
        c.beginPath(); c.arc(ftx, 25, 6, 0, Math.PI * 2); c.stroke();
        // dashed half circle inside paint
        c.save(); c.setLineDash([0.6, 0.45]); c.beginPath();
        if (side === 'left') c.arc(ftx, 25, 6, Math.PI / 2, Math.PI * 1.5); else c.arc(ftx, 25, 6, -Math.PI / 2, Math.PI / 2);
        c.stroke(); c.restore();
        // restricted arc
        c.beginPath();
        if (side === 'left') c.arc(hx, 25, 4, -Math.PI / 2, Math.PI / 2); else c.arc(hx, 25, 4, Math.PI / 2, Math.PI * 1.5);
        c.stroke();
        // 3pt line
        c.beginPath();
        if (side === 'left') {
          c.moveTo(0, 3); c.lineTo(hx + 8.94, 3);
          c.moveTo(hx + 8.94, 47); c.lineTo(0, 47);
          c.moveTo(hx + 8.94, 3); c.arc(hx, 25, 23.75, -1.186, 1.186);
        } else {
          c.moveTo(94, 3); c.lineTo(hx - 8.94, 3);
          c.moveTo(hx - 8.94, 47); c.lineTo(94, 47);
          c.moveTo(hx - 8.94, 3); c.arc(hx, 25, 23.75, Math.PI - 1.186, Math.PI + 1.186);
        }
        c.stroke();
        // lane hash marks
        c.lineWidth = 0.16;
        for (const off of [7, 8.5, 11, 12.5]) {
          const bx = side === 'left' ? off : 94 - off;
          c.beginPath(); c.moveTo(bx, 17); c.lineTo(bx, 18.2); c.moveTo(bx, 33); c.lineTo(bx, 31.8); c.stroke();
        }
        c.lineWidth = 0.22;
      }
      if (ct.era) {
        // vintage filter tint
        const tint = { '1984': 'rgba(120,70,20,0.16)', '1991': 'rgba(60,50,120,0.09)', '2003': 'rgba(30,60,120,0.07)', '2010': 'rgba(120,40,40,0.05)', '2015': 'rgba(255,255,255,0.03)' }[ct.era] || 'rgba(0,0,0,0)';
        c.fillStyle = tint; c.fillRect(-24, -20, 142, 90);
        // vignette
        const vg = c.createRadialGradient(47, 25, 20, 47, 25, 68);
        vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(20,10,0,0.42)');
        c.fillStyle = vg; c.fillRect(-24, -20, 142, 90);
      } else if (ct.street) {
        const vg = c.createRadialGradient(47, 25, 22, 47, 25, 66);
        vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.38)');
        c.fillStyle = vg; c.fillRect(-24, -20, 142, 90);
      }
    }

    drawHoops(c) {
      for (const side of ['left', 'right']) {
        const hx = side === 'left' ? HOOP.left.x : HOOP.right.x;
        const dirOut = side === 'left' ? -1 : 1; // toward baseline
        const bbX = hx + dirOut * 1.25;
        // pole
        c.strokeStyle = '#2a2f38'; c.lineWidth = 0.35; c.beginPath(); c.moveTo(bbX + dirOut * 1.4, 25); c.lineTo(HOOP[side].x + dirOut * 4.5, 25); c.stroke();
        // backboard
        c.strokeStyle = '#f2f4f8'; c.lineWidth = 0.3; c.beginPath(); c.moveTo(bbX, 22); c.lineTo(bbX, 28); c.stroke();
        c.strokeStyle = 'rgba(240,90,40,0.9)'; c.lineWidth = 0.12; c.beginPath(); c.moveTo(bbX - dirOut * 0.15, 24); c.lineTo(bbX - dirOut * 0.15, 26); c.stroke();
        // rim
        c.strokeStyle = '#f26430'; c.lineWidth = 0.17; c.beginPath(); c.arc(hx, 25, 0.75, 0, Math.PI * 2); c.stroke();
        // net (sways when scored on)
        const sway = this.rimFx[side] || 0;
        const nx = hx + Math.sin(sway * 12) * 0.35 * sway, ny = 25 + Math.cos(sway * 9) * 0.2 * sway;
        c.strokeStyle = 'rgba(255,255,255,0.72)'; c.lineWidth = 0.07;
        for (let i = 0; i < 8; i++) {
          const a = i / 8 * Math.PI * 2;
          c.beginPath(); c.moveTo(hx + Math.cos(a) * 0.75, 25 + Math.sin(a) * 0.75); c.lineTo(nx + Math.cos(a) * 0.36, ny + Math.sin(a) * 0.36); c.stroke();
        }
        c.beginPath(); c.arc(nx, ny, 0.36, 0, Math.PI * 2); c.stroke();
      }
    }

    drawShadows(c) {
      c.save();
      for (const p of this.all()) {
        const sc = 1 - Math.min(0.55, p.z * 0.16);
        c.fillStyle = 'rgba(0,0,0,' + (0.30 * sc).toFixed(3) + ')';
        c.beginPath(); c.ellipse(p.x + 0.35, p.y + 0.55, 1.15 * sc, 0.85 * sc, 0, 0, Math.PI * 2); c.fill();
      }
      // ball shadow
      const b = this.ball;
      const bs = clamp(1 - b.z * 0.055, 0.3, 1);
      c.fillStyle = 'rgba(0,0,0,' + (0.32 * bs).toFixed(3) + ')';
      c.beginPath(); c.ellipse(b.x + 0.2, b.y + 0.35, 0.42 * bs, 0.32 * bs, 0, 0, Math.PI * 2); c.fill();
      c.restore();
    }

    drawPlayers(c) {
      const s = this.cam.scale;
      const showNum = s > 11;
      // takeover aura drawn first (under players)
      if (this.takeoverActive > 0) {
        const pulse = 0.5 + 0.5 * Math.sin(this.gameTime * 9);
        for (const p of this.home) {
          const g = c.createRadialGradient(p.x, p.y, 0.4, p.x, p.y, 2.6 + pulse * 0.5);
          g.addColorStop(0, 'rgba(255,196,64,' + (0.42 + 0.2 * pulse).toFixed(3) + ')');
          g.addColorStop(1, 'rgba(255,196,64,0)');
          c.fillStyle = g; c.beginPath(); c.arc(p.x, p.y, 2.8 + pulse * 0.5, 0, Math.PI * 2); c.fill();
        }
      }
      const order = this.all().slice().sort((a, b) => (a.z - b.z));
      for (const p of order) {
        const team = this.opts[p.side] || {};
        const col = team.colors || { c1: '#3b82f6', c2: '#ffffff' };
        const look = p.look || {};
        const skin = look.skin || (p.side === 'home' ? '#8d5524' : '#a06a3a');
        const hair = look.hair || '#1b1512';
        const r = 0.98 + (p.attrs.height - HEIGHT_REF) * 0.11;
        const py = p.y - p.z * 0.75;
        // ball carrier floor ring
        if (p.hasBall && this.state !== 'over') {
          c.strokeStyle = 'rgba(255,255,255,0.75)'; c.lineWidth = 0.13;
          c.beginPath(); c.arc(p.x, p.y, r + 0.32, 0, Math.PI * 2); c.stroke();
        }
        // user controlled ring
        if (p === this.ctrlP && this.state !== 'over') {
          const col2 = this.poss === 'home' ? '#ffd166' : '#57c7ff';
          c.strokeStyle = col2; c.lineWidth = 0.2;
          c.beginPath(); c.arc(p.x, p.y, r + 0.5, 0, Math.PI * 2); c.stroke();
          // arrow above
          c.fillStyle = col2; c.beginPath(); c.moveTo(p.x, py - r - 1.35); c.lineTo(p.x - 0.55, py - r - 0.55); c.lineTo(p.x + 0.55, py - r - 0.55); c.closePath(); c.fill();
        }
        // body
        c.fillStyle = col.c1; c.beginPath(); c.arc(p.x, py, r, 0, Math.PI * 2); c.fill();
        // side ring: home = light, away = dark (keeps teams readable even when secondary colors match)
        c.strokeStyle = p.side === 'home' ? 'rgba(255,255,255,0.95)' : 'rgba(8,11,17,0.92)'; c.lineWidth = 0.17; c.stroke();
        // jersey number hint (inner arc shading)
        c.fillStyle = 'rgba(0,0,0,0.16)'; c.beginPath(); c.arc(p.x, py, r * 0.62, 0, Math.PI * 2); c.fill();
        // head (shifted toward facing)
        const hx = p.x + p.fx * r * 0.42, hy = py + p.fy * r * 0.42;
        c.fillStyle = skin; c.beginPath(); c.arc(hx, hy, r * 0.46, 0, Math.PI * 2); c.fill();
        if (look.accessory === 'headband') { c.strokeStyle = '#ffffff'; c.lineWidth = 0.14; c.beginPath(); c.arc(hx, hy, r * 0.44, -0.9, 0.9); c.stroke(); }
        else if (look.hair !== null) { c.fillStyle = hair; c.beginPath(); c.arc(hx - p.fx * r * 0.12, hy - p.fy * r * 0.12, r * 0.4, 0, Math.PI * 2); c.globalAlpha = 0.55; c.fill(); c.globalAlpha = 1; }
        if (look.accessory === 'armband') { c.strokeStyle = '#ffffff'; c.lineWidth = 0.12; c.beginPath(); c.arc(p.x, py, r * 0.98, 0.2, 1.2); c.stroke(); }
        // number
        if (showNum) {
          c.fillStyle = '#ffffff'; c.globalAlpha = 0.9; c.font = '700 0.95px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
          c.fillText(String(p.number), p.x, py + 0.05); c.globalAlpha = 1;
        }
        // name tag for user player
        if (p === this.ctrlP && s > 9) {
          c.font = '600 1.05px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'alphabetic';
          const label = p.name;
          c.fillStyle = 'rgba(8,12,20,0.72)';
          const w = c.measureText(label).width + 0.9;
          c.fillRect(p.x - w / 2, py - r - 3.2, w, 1.6);
          c.fillStyle = '#ffe7a3'; c.fillText(label, p.x, py - r - 1.95);
        }
        // stamina bar for user
        if (p === this.ctrlP && p.stamina < 0.999) {
          c.fillStyle = 'rgba(0,0,0,0.5)'; c.fillRect(p.x - 1.1, p.y + r + 0.45, 2.2, 0.32);
          c.fillStyle = p.stamina > 0.35 ? '#5fd68a' : '#f0a23a'; c.fillRect(p.x - 1.1, p.y + r + 0.45, 2.2 * p.stamina, 0.32);
        }
      }
      // icon pass numbers for home teammates when user has ball
      if (this.state === 'live' && this.poss === 'home' && this.ctrlP && this.ctrlP.hasBall) {
        c.font = '700 1.15px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
        this.home.forEach((p, i) => {
          if (p === this.ctrlP) return;
          c.fillStyle = 'rgba(12,18,28,0.85)'; c.beginPath(); c.arc(p.x + 1.55, p.y - 1.55, 0.85, 0, Math.PI * 2); c.fill();
          c.fillStyle = '#cfe2ff'; c.fillText(String(i + 1), p.x + 1.55, p.y - 1.5);
        });
      }
    }

    drawBall(c) {
      const b = this.ball;
      const y = b.y - b.z * 0.75;
      const r = 0.42;
      c.fillStyle = '#e07f2c'; c.beginPath(); c.arc(b.x, y, r, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#7a3d12'; c.lineWidth = 0.07; c.stroke();
      c.beginPath(); c.moveTo(b.x - r, y); c.lineTo(b.x + r, y); c.moveTo(b.x, y - r); c.lineTo(b.x, y + r); c.stroke();
      c.beginPath(); c.ellipse(b.x, y, r * 0.55, r, 0, 0, Math.PI * 2); c.stroke();
    }

    // screen-space overlay: meters, badges, prompts
    drawOverlay(c) {
      const W = this.W, H = this.H, s = this.cam.scale;
      const toS = (wx, wy, wz) => ({ x: (wx - this.cam.x) * s + W / 2, y: (wy - (wz || 0) * 0.75 - this.cam.y) * s + H / 2 });
      // shot meter (jump shot / layup / dunk) above the charging player
      const cp = this.ctrlP;
      if (cp && cp.charge && !cp.charge.ai && this.state === 'live') {
        const p = toS(cp.x, cp.y, cp.z);
        const mh = Math.max(64, Math.min(H * 0.24, 130)), mw = 12;
        const bx = p.x + 56, by = Math.max(118, p.y - mh - 36);
        this.drawMeterBar(c, bx, by, mw, mh, cp.charge.m, cp.charge.g, cp.charge.win, false);
      }
      // AI charging indicator (subtle ring fill)
      for (const p of this.all()) {
        if (p.charge && p.charge.ai) {
          const sp = toS(p.x, p.y, p.z);
          const r = 26;
          c.strokeStyle = 'rgba(255,255,255,0.28)'; c.lineWidth = 3; c.beginPath(); c.arc(sp.x, sp.y, r, 0, Math.PI * 2); c.stroke();
          c.strokeStyle = '#ffcf5c'; c.lineWidth = 3; c.beginPath(); c.arc(sp.x, sp.y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(p.charge.m, 0, 1)); c.stroke();
        }
      }
      // hands-up contest badge (user defender)
      if (cp && this.state === 'live' && this.poss !== 'home') {
        const h = this.ball.carrier;
        if (h) {
          const d = Math.hypot(cp.x - h.x, cp.y - h.y);
          if (d < 6 || cp.handsUp) {
            let strength = d > 5.5 ? 0 : (1 - d / 5.5) * (0.35 + 0.45 * (cp.handsUp ? 1 : 0) + (cp.tight ? 0.15 : 0) + (cp.jumpT > 0 ? 0.25 : 0));
            strength = clamp(strength, 0, 1);
            const col = strength < 0.3 ? '#3ecf7a' : (strength < 0.6 ? '#f2c94c' : '#ef4b4b');
            const lbl = strength < 0.3 ? '약' : (strength < 0.6 ? '보통' : '강');
            const sp = toS(cp.x, cp.y, cp.z + 1);
            c.fillStyle = 'rgba(8,12,20,0.82)'; c.beginPath(); c.arc(sp.x, sp.y - 34, 15, 0, Math.PI * 2); c.fill();
            c.strokeStyle = col; c.lineWidth = 3; c.stroke();
            c.fillStyle = col; c.font = '700 12px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
            c.fillText(lbl, sp.x, sp.y - 33);
          }
        }
      }
      // v4.1.0: 더블팀 트랩 표시(2D) — 두 수비수 연결선 + '트랩' 배지 / 픽앤롤 '스크린! → 롤!/팝!' 상태 배지
      if (this.dbl && this.state === 'live') {
        const d = this.dbl, arr = this.teams[d.side].start;
        const da = arr[d.primarySlot], dh = arr[d.helperSlot], dc = this.ball.carrier;
        if (da && dh) {
          const pa = toS(da.x, da.y, 1.2), ph = toS(dh.x, dh.y, 1.2);
          c.save(); c.strokeStyle = 'rgba(255,179,61,0.92)'; c.lineWidth = 3; c.setLineDash([7, 6]);
          c.beginPath(); c.moveTo(pa.x, pa.y - 26); c.lineTo(ph.x, ph.y - 26); c.stroke(); c.setLineDash([]); c.restore();
          if (dc) {
            const pc = toS(dc.x, dc.y, (dc.z || 0) + ((dc.attrs && dc.attrs.height) || 6.6) + 2.6);
            const lbl = '더블팀 · 트랩!';
            c.font = '800 13px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
            const w = c.measureText(lbl).width + 22;
            c.fillStyle = 'rgba(34,16,6,0.9)'; c.beginPath(); c.roundRect(pc.x - w / 2, pc.y - 30, w, 26, 9); c.fill();
            c.strokeStyle = 'rgba(255,166,64,0.95)'; c.lineWidth = 1.5; c.stroke();
            c.fillStyle = '#ffd08a'; c.fillText(lbl, pc.x, pc.y - 16);
          }
        }
      }
      if (this.pnr && this.state === 'live') {
        const scr = this.teams[this.pnr.side].start[this.pnr.slot];
        if (scr) {
          const ps = toS(scr.x, scr.y, (scr.z || 0) + ((scr.attrs && scr.attrs.height) || 6.6) + 2.6);
          const lbl = '스크린! → ' + (this.pnr.mode === 'pop' ? '팝!' : '롤!');
          c.font = '800 13px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
          const w = c.measureText(lbl).width + 22;
          c.fillStyle = 'rgba(7,20,34,0.9)'; c.beginPath(); c.roundRect(ps.x - w / 2, ps.y - 30, w, 26, 9); c.fill();
          c.strokeStyle = this.pnr.mode === 'pop' ? 'rgba(255,214,106,0.95)' : 'rgba(108,184,255,0.95)'; c.lineWidth = 1.5; c.stroke();
          c.fillStyle = this.pnr.mode === 'pop' ? '#ffe08a' : '#bfe3ff'; c.fillText(lbl, ps.x, ps.y - 16);
        }
      }
      // paint 3-sec warning over controlled player
      if (this.poss === 'home' && cp && cp.paintT > 1.6 && this.state === 'live') {
        const sp = toS(cp.x, cp.y, 2.4);
        c.fillStyle = '#ffb020'; c.font = '800 15px sans-serif'; c.textAlign = 'center';
        c.fillText('3초! ' + Math.max(0, 3 - cp.paintT).toFixed(1), sp.x, sp.y - 22);
      }
      // free throw meter
      if (this.state === 'ft' && this.ft) {
        const ft = this.ft;
        const mh = Math.min(150, H * 0.26), mw = 16;
        const bx = W / 2 - mw / 2, by = this.touchMode ? Math.max(130, Math.min(H * 0.44, H - mh - 250)) : H - mh - Math.max(70, H * 0.12);
        const a = this.eff(ft.shooter);
        const mp = this.meterParams(a.ft, 'mid');
        c.fillStyle = 'rgba(8,12,20,0.55)'; c.beginPath(); c.roundRect(bx - 10, by - 14, mw + 20, mh + 28, 10); c.fill();
        this.drawMeterBar(c, bx, by, mw, mh, ft.charge ? ft.charge.m : 0, mp.g, mp.win, true);
        c.fillStyle = '#e8eef7'; c.font = '600 13px sans-serif'; c.textAlign = 'center';
        c.fillText('자유투 ' + (ft.total - ft.left + 1) + ' / ' + ft.total, W / 2, by - 22);
        if (ft.autoT === 0 && ft.phase === 'ready' && !ft.charge) {
          c.fillStyle = '#ffd166'; c.font = '700 12px sans-serif';
          c.fillText('슛 버튼을 누르고 계세요 — 초록 존에서 떼기', W / 2, by + mh + 44);
        }
      }
      // 8-second backcourt countdown chip (when under 5s)
      if (this.state === 'live' && !this.backcourtDone && this.poss === 'home' && this.ball.carrier) {
        const t = Math.max(0, this.backcourtT);
        if (t < 5) {
          c.fillStyle = 'rgba(8,12,20,0.72)'; c.beginPath(); c.roundRect(W / 2 - 74, 16, 148, 26, 13); c.fill();
          c.fillStyle = t < 2.5 ? '#ff6b6b' : '#ffd166'; c.font = '700 13px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
          c.fillText('백코트 8초 · ' + t.toFixed(1), W / 2, 30);
        }
      }
      // inbound prompt
      if (this.state === 'inbound' && this.inboundSide === 'home') {
        const t = Math.max(0, this.inboundT);
        const py = this.touchMode ? 126 : H - 96;
        const label = (this.touchMode ? '패스 버튼으로 인바운드 · ' : '패스(K)로 인바운드 · ') + t.toFixed(1) + '초';
        c.font = '700 14px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
        const tw = Math.max(220, c.measureText(label).width + 34);
        c.fillStyle = 'rgba(8,12,20,0.78)'; c.beginPath(); c.roundRect(W / 2 - tw / 2, py - 20, tw, 40, 12); c.fill();
        c.fillStyle = t < 2 ? '#ff6b6b' : '#ffd166';
        c.fillText(label, W / 2, py);
      }
    }
    drawMeterBar(c, bx, by, mw, mh, m, g, win, big) {
      // background
      c.fillStyle = 'rgba(10,15,24,0.85)'; c.beginPath(); c.roundRect(bx - 3, by - 3, mw + 6, mh + 6, 6); c.fill();
      c.strokeStyle = 'rgba(255,255,255,0.25)'; c.lineWidth = 1; c.stroke();
      // meter fill direction: fills from top (m=0) to bottom (m=1)
      const yOf = v => by + clamp(v, 0, 1.25) * mh;
      // green window
      c.fillStyle = 'rgba(62,207,122,0.85)';
      c.fillRect(bx, yOf(Math.max(0, g - win)), mw, Math.max(2, (Math.min(1, g + win) - Math.max(0, g - win)) * mh));
      // fill
      const col = Math.abs(m - g) <= win ? '#3ecf7a' : (m > g ? '#ff8a4c' : '#6cb8ff');
      c.fillStyle = col;
      const ym = clamp(m, 0, 1.2) * mh;
      c.fillRect(bx, by, mw, Math.min(mh * 1.2, ym));
      // pointer
      c.fillStyle = '#ffffff'; c.fillRect(bx - 6, yOf(m) - 1.5, mw + 12, 3);
      // ── v3.5.0: 슛 미터 2D 프리뷰에도 계산된 안정 존 폭을 % 로 표시 ──
      c.fillStyle = '#bfe9cf'; c.font = '700 10px sans-serif'; c.textAlign = 'left'; c.textBaseline = 'middle';
      c.fillText('안정 ' + Math.round(win * 200) + '%', bx + mw + 6, by + clamp(g, 0, 1) * mh);
      // green label
      if (Math.abs(m - g) <= win && big) { c.fillStyle = '#3ecf7a'; c.font = '800 13px sans-serif'; c.textAlign = 'center'; c.fillText('GREEN!', bx + mw / 2, by + mh + 22); }
    }
  }

  function p_charging(p) { return !!(p && p.charge && !p.charge.ai); }

  global.NBA2K_GAME = Game;
})(window);
