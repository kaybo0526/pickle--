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
  const SPOTS = [
    { d: 26, y: 25 },   // PG top
    { d: 21.5, y: 6.5 }, // SG right wing
    { d: 21.5, y: 43.5 },// SF left wing
    { d: 2.6, y: 5.2 },  // PF corner
    { d: 7, y: 35.2 }    // C block (outside paint)
  ];
  const INBOUND_SPOTS = [{ d: 0, y: 25 }, { d: 12, y: 24 }, { d: 20, y: 8 }, { d: 20, y: 42 }, { d: 29, y: 31 }];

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
      this.input = { post: false, hands: false, sprint: false };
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
          stun: 0, rebT: 0, paintT: 0, handsUp: false, tight: false, postUp: false, sprinting: false,
          stealCd: 0, dribT: 0.3, aiT: 0, driving: false, driveT: 0, aiTarget: { x: 50, y: 25 },
          passTarget: false, crash: null, spinT: 0, stepbackT: 0, hesiT: 0, burstT: 0, burstVx: 0, burstVy: 0,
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
    emit(ev) { try { this.onEvent(ev); } catch (e) { } }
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
      this.remote = { side, keys: {}, joy: { x: 0, y: 0 }, basis: null, input: { sprint: false, post: false, hands: false }, ctrlP: null, slot: 0, q: [], switchPending: false };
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
      if (this.poss === 'home' && p.hasBall) this.startCharge(p, false);
      else if (this.poss === 'home' && !p.hasBall) this.callForBall(p);
      else if (this.poss !== 'home') this.jump(p);
    }
    onShootUp() {
      if (this.state === 'ft') { this.ftShootUp(); return; }
      if (p_charging(this.ctrlP)) this.releaseShot(this.ctrlP);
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
    onDribbleMove(kind) {
      if (this.state !== 'live' || this.poss !== 'home') return;
      this.dribbleMove(this.ctrlP, kind);
    }
    dribbleMove(p, kind) {
      if (this.state !== 'live' || !p || !p.hasBall) return;
      const side = p.side;
      if (p.gathered) { this.violation(side, '더블 드리블 바이얼레이션!'); return; }
      const hoop = this.attackHoop(side), dir = this.attackDir(side);
      const dd = this.nearestOpp(p);
      if (kind === 'cross') {
        if (p.burstT > 0.35) return;
        p.moveT = 0.42; p.moveKind = 'cross';
        const side = (p.y < 25 ? 1 : -1) * (Math.random() < 0.25 ? -1 : 1);
        const nx = p.fx, ny = p.fy;
        p.burstVx = (-ny * side) * 20 + nx * 6; p.burstVy = (nx * side) * 20 + ny * 6; p.burstT = 0.24;
        if (dd.d < 2.6 && Math.random() < 0.65) dd.p.stun = Math.max(dd.p.stun, 0.28);
        p.stealCd = Math.max(p.stealCd, 0.25);
        this.emit({ type: 'move', text: '크로스오버!' }); SFX.squeak();
      } else if (kind === 'stepback') {
        if (p.burstT > 0.35) return;
        p.moveT = 0.45; p.moveKind = 'stepback';
        const a = Math.atan2(p.y - hoop.y, p.x - hoop.x);
        p.burstVx = Math.cos(a) * 21; p.burstVy = Math.sin(a) * 21; p.burstT = 0.26;
        p.stepbackT = 0.55;
        this.emit({ type: 'move', text: '스텝백!' }); SFX.squeak();
      } else if (kind === 'spin') {
        if (p.burstT > 0.35) return;
        p.moveT = 0.5; p.moveKind = 'spin'; p.spinT = 0.45;
        p.burstVx = p.fx * 24 + p.vx * 0.4; p.burstVy = p.fy * 24 + p.vy * 0.4; p.burstT = 0.3;
        if (dd.d < 2.8) { dd.p.stun = Math.max(dd.p.stun, 0.4); }
        this.emit({ type: 'move', text: '스핀 무브!' }); SFX.squeak();
      } else if (kind === 'hesi') {
        if (p.burstT > 0.3) return;
        p.moveT = 0.4; p.moveKind = 'hesi';
        p.burstVx = p.fx * 20; p.burstVy = p.fy * 20; p.burstT = 0.22;
        if (dd.d < 2.4 && Math.random() < 0.5) dd.p.stun = Math.max(dd.p.stun, 0.22);
        this.emit({ type: 'move', text: '헤지테이션' });
      }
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

    // ───────────────────────── shooting ─────────────────────────
    shotTypeFor(p) {
      const hoop = this.attackHoop(p.side), d = dst(p, hoop);
      const a = this.eff(p);
      const sp = Math.hypot(p.vx, p.vy);
      if (d < 7.2) {
        const canDunk = a.dunk >= 70 && (sp > 5 || p.stamina > 0.3);
        return canDunk ? 'dunk' : 'layup';
      }
      if (d < 12.5 && sp > 7) return 'floater';
      if (this.isThree(p.x, p.y, p.side)) return 'three';
      return 'mid';
    }
    ratingFor(p, type) {
      const a = this.eff(p);
      switch (type) {
        case 'three': return a.three; case 'mid': return a.mid; case 'layup': return a.layup;
        case 'dunk': return a.dunk; case 'floater': return a.layup; default: return a.mid;
      }
    }
    meterParams(rating, type) {
      const g = clamp(0.70 + (rating - 75) * 0.0012 + (type === 'three' ? 0.0 : 0.01), 0.6, 0.82);
      const win = clamp(0.042 + (rating - 60) * 0.00095, 0.036, 0.09);
      return { g, win };
    }
    durFor(type) {
      switch (type) { case 'dunk': return 0.42; case 'layup': return 0.48; case 'floater': return 0.54; case 'three': return 0.70; default: return 0.62; }
    }
    startCharge(p, isAI) {
      if (p.charge || this.state !== 'live' || !p.hasBall) return;
      p.gathered = false;
      const estType = this.shotTypeFor(p);
      const r = this.ratingFor(p, estType);
      const mp = this.meterParams(r, estType);
      const dur = this.durFor(estType);
      p.charge = { t: 0, m: 0, dur, g: mp.g, win: mp.win, ai: isAI, green: false };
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
          if (o.side === 'away' && d < 3.6 && Math.random() < 0.42 * this.diff.aiReact) { o.jumpT = 0.55; o.jumping = true; o.jumpMax = 1.7 + (o.attrs.height - HEIGHT_REF) * 0.4; }
        }
      }
    }
    releaseShot(p) {
      const c = p.charge; if (!c) return;
      p.charge = null;
      if (this.state !== 'live' || !p.hasBall) return;
      if (!c.ai && c.m < 0.12) { this.toast('페이크! (이제 슛 또는 패스만 — 드리블하면 더블 드리블)', 'info'); p.gathered = true; p.gatherX = p.x; p.gatherY = p.y; p.fakeT = 0.5; SFX.ui(); return; }


      const side = p.side, dir = this.attackDir(side), hoop = this.attackHoop(side);
      const a = this.eff(p);
      const d = dst(p, hoop);
      let type = this.shotTypeFor(p);
      if (c.isFT) type = 'ft';
      // v2.1.0 stage 1: jump shot rises off the floor; follow-through held ~0.4s after release
      p.followT = 0.68; p.lastShotType = type;
      if (type === 'three' || type === 'mid') { p.jumpT = 0.56; p.jumping = true; p.jumpMax = 1.05 + Math.max(0, (a.height - HEIGHT_REF)) * 0.28; }
      const rating = c.isFT ? a.ft : this.ratingFor(p, type);
      const mp = c.isFT ? this.meterParams(rating, 'mid') : this.meterParams(rating, type);
      const g = mp.g, win = mp.win;
      const off = Math.abs(c.m - g);
      const green = off <= win;
      const q = green ? 1 : clamp(1 - (off - win) / 0.30, 0, 0.85);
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
          if (type === 'dunk') cf *= 0.75;
          if (cf > contest) { contest = cf; blocker = o; blockerD = dd; }
        }
      }
      contest = clamp(contest, 0, 1);

      // shooting foul roll
      let fouled = false;
      if (blocker && blockerD < 3.4) {
        let fp = (blocker.tight ? 0.11 : 0.05) + (blocker.jumpT > 0 ? 0.08 : 0) + (blocker.handsUp ? 0.04 : 0);
        fp *= (type === 'three' ? 0.65 : (type === 'dunk' || type === 'layup' || type === 'floater' ? 1.15 : 1));
        if (type === 'dunk' && Math.random() < 0.10) fp += 0.1; // hard foul at the rim
        fouled = Math.random() < fp && blocker.fouls < 6;
      }
      // block roll
      let blocked = false;
      if (blocker && blocker.jumpT > 0 && type !== 'ft') {
        const ba = this.eff(blocker);
        const reach = 2.2 + (ba.height - HEIGHT_REF) * 0.85 + 2.1;
        if (blockerD < reach) {
          let bp = 0.06 + 0.52 * ((ba.block - 60) / 39);
          bp *= (type === 'dunk' ? 0.5 : (type === 'three' || type === 'mid' ? 1.0 : 0.75));
          bp = clamp(bp, 0.03, 0.62);
          blocked = Math.random() < bp;
        }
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
        case 'mid': prob = 0.20 + 0.32 * Math.pow(rn, 1.5); break;
        case 'layup': prob = 0.35 + 0.45 * Math.pow(rn, 1.5); break;
        case 'dunk': prob = 0.70 + 0.27 * Math.pow(rn, 2); break;
        case 'floater': prob = 0.32 + 0.36 * Math.pow(rn, 1.3); break;
        default: prob = 0.3;
      }
      if (green) prob = prob * 1.2 + 0.17; else prob *= (0.5 + 0.5 * q);
      prob *= (1 - 0.5 * contest);
      prob *= 0.82 + 0.18 * p.stamina;
      if (type === 'three' && d > 27) prob *= Math.max(0.5, 1 - (d - 27) * 0.06);
      if ((type === 'three' || type === 'mid') && sp > 9) prob *= 0.86;
      if (type === 'dunk' && sp < 3) prob *= 0.75;
      if (side === 'away' && !this.remote) prob += this.diff.aiShot;
      if (this.takeoverActiveOf(side) > 0) prob *= 1.12;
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
      const arc = 5.2 + d * 0.32;
      b.shot = Object.assign({ p, sx: p.x, sy: p.y, sz: 6 + p.z, hoop, t: 0, dur: clamp(0.72 + d * 0.018, 0.72, 1.45), arc, fouled: info.fouled, blocker: this.lastShotFoul || null }, info);
      this.state = 'shot'; this.buzzerPending = this.clock <= 0;
      p.paintT = 0;
      // everyone crashes the glass (reaction delay by rebound rating)
      for (const q of this.all()) {
        const a = this.eff(q);
        q.rebT = clamp((1 - a.reb / 115) * 0.34, 0.0, 0.4) + rnd(0, 0.07);
        const ha = this.attackHoop(q.side);
        const onOff = q.side === p.side;
        let cx, cy;
        const ang = rnd(0, Math.PI * 2), rr = rnd(2.5, 8);
        if (onOff && q.slot <= 2) { // backcourt players don't crash as hard
          cx = this.attackDir(q.side) > 0 ? ha.x - 22 : ha.x + 22; cy = q.y;
        } else {
          cx = ha.x - this.attackDir(q.side) * rr; cy = clamp(ha.y + Math.sin(ang) * rr, 3, 47);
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
    bestPassTarget(p, inpO) {
      const inp = inpO || this.userInputDir();
      const dir = this.attackDir(p.side);
      let best = null, bestScore = -1e9;
      for (const m of this.home.concat([])) { /* noop */ }
      for (const m of this.teams[p.side].start) {
        if (m === p) continue;
        const dx = m.x - p.x, dy = m.y - p.y, d = Math.hypot(dx, dy) || 1;
        let sc = 0;
        if (Math.abs(inp.x) + Math.abs(inp.y) > 0.2) {
          sc += ((dx / d) * inp.x + (dy / d) * inp.y) * 3;
        }
        sc -= d * 0.06;
        // prefer open teammates
        const od = this.nearestOpp(m).d;
        sc += Math.min(4, od) * 0.25;
        // prefer ahead toward hoop
        sc += (m.x - p.x) * dir * 0.03;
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
      b.pass = { from: p, to: t, x: p.x, y: p.y, t: 0, dur: Math.max(0.16, Math.hypot(t.x - p.x, t.y - p.y) / 36), lob: false, checked: false };
      this.lastPass = { from: p, to: t, side: p.side, time: this.gameTime };
      SFX.pass();
      if (p.side === 'home' && this.lockSlot === null) this.setCtrl(t.slot);
      if (p.side === 'home' && this.lockSlot !== null && t.slot !== this.lockSlot) this.setCtrl(this.lockSlot);
    }
    doInboundPassFor(side) {
      if (this.state !== 'inbound' || this.inboundSide !== side) return;
      const inb = this.inbounder; if (!inb) return;
      inb.hasBall = false;
      const t = this.teams[side].start[1];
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
    callPnR(p) {
      if (this.pnr && this.pnr.side === p.side) {
        this.pnr.mode = this.pnr.mode === 'roll' ? 'pop' : 'roll';
        this.pnr.stage = 'set';
        this.emit({ type: 'move', text: this.pnr.mode === 'roll' ? '픽앤롤 · 롤' : '픽앤롤 · 페이드' });
        SFX.ui();
        return;
      }
      let slot = 4; if (p.slot === 4) slot = 3; if (p.slot === 3) slot = 4;
      this.pnr = { side: p.side, handler: p, slot, mode: 'roll', stage: 'set', t: 0, setT: 0 };
      this.emit({ type: 'move', text: '스크린! (Q: 롤/페이드)' });
      SFX.ui();
    }

    // ───────────────────────── defense actions ─────────────────────────
    trySteal(p) {
      if (p.stealCd > 0 || this.state !== 'live') return;
      const b = this.ball;
      if (!b.carrier || b.carrier.side === p.side) return;
      const h = b.carrier;
      p.stealCd = 0.7; p.stealT = 0.36;
      const d = dst(p, h);
      if (d > 3.4) { p.stun = Math.max(p.stun, 0.12); return; }
      const a = this.eff(p), ha = this.eff(h);
      let sp = 0.13 + (a.steal - ha.handle) * 0.004 + (a.def - 70) * 0.0018;
      if (h.charge) sp += 0.05; if (h.stun > 0) sp += 0.15;
      sp = clamp(sp, 0.03, 0.42);
      if (Math.random() < sp) {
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
        // reach-in foul risk
        if (Math.random() < 0.17) this.foul(p, h, false);
        else { SFX.ui(); this.emit({ type: 'move', text: '스틸 실패' }); }
      }
    }

    // ───────────────────────── possession & clock ─────────────────────────
    setPossession(side, reason) {
      this.poss = side;
      this.shotClock = 24; this.backcourtT = 8; this.backcourtDone = false;
      this.pnr = null;
      for (const q of this.all()) { q.paintT = 0; q.gathered = false; }
      this.refArm = Math.max(this.refArm, 1.2);
      if (side === 'home') { const c = this.home.find(q => q.hasBall); if (c && this.lockSlot === null) this.setCtrl(c.slot); }
      else if (this.lockSlot === null) {
        // pick defender nearest ball carrier
        const c = this.ball.carrier;
        if (c) { let bs = 0, bd = 1e9; this.home.forEach((p, i) => { const d = Math.hypot(p.x - c.x, p.y - c.y); if (d < bd) { bd = d; bs = i; } }); this.setCtrl(bs); }
      }
    }
    startInbound(side, reason) {
      this.poss = side; this.state = 'inbound'; this.inboundSide = side;
      this.inboundT = 5.0; this.inboundAuto = (side === 'away' && !(this.remote && this.remote.side === 'away')) ? rnd(1.3, 2.3) : 2.6;
      this.ball.state = 'held'; this.ball.carrier = null; this.ball.shot = null; this.ball.pass = null;
      const dir = this.attackDir(side), hoop = this.attackHoop(side);
      const dirOpp = this.attackDir(other(side)), oppHoop = this.attackHoop(other(side));
      this.pnr = null;
      // offense formation
      const off = this.teams[side].start;
      off.forEach((p, i) => {
        const sp = INBOUND_SPOTS[i];
        p.x = side === 'home' ? sp.d : 94 - sp.d;
        p.y = sp.y; p.vx = p.vy = 0; p.hasBall = false; p.charge = null; p.paintT = 0; p.driving = false; p.gathered = false;
        p.passTarget = false; p.handsUp = false; p.tight = false;
      });
      const inb = off[0];
      inb.x = side === 'home' ? 1.4 : 92.6; inb.y = 25; inb.hasBall = true; inb.charge = null;
      this.inbounder = inb;
      this.ball.carrier = inb; this.ball.x = inb.x; this.ball.y = inb.y; this.ball.z = 3;
      // defense: each defender mirrors matchup toward own hoop
      const def = this.teams[other(side)].start;
      def.forEach((p, i) => {
        const m = off[i];
        const dx = this.ownHoop(p.side).x - m.x, dy = 25 - m.y; const l = Math.hypot(dx, dy) || 1;
        p.x = clamp(m.x + dx / l * 3.4, 1, 93); p.y = clamp(m.y + dy / l * 3.4, 1, 49);
        p.vx = p.vy = 0; p.hasBall = false; p.charge = null; p.handsUp = false; p.tight = false; p.paintT = 0;
      });
      if (this.lockSlot === null) this.setCtrl(0); else this.setCtrl(this.lockSlot);
      this.emit({ type: 'inbound', side });
    }
    beginDead(text, pending, delay) {
      this.state = 'dead'; this.deadT = delay || 1.15; this.pending = pending;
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
      this.emit({ type: 'foul', name: defPlayer.name, side: defPlayer.side, fouls: defPlayer.fouls });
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
      const keep = { side: p.side, slot: p.slot, idx: p.idx };
      p.name = sub.name; p.pos = sub.pos; p.ovr = sub.ovr; p.number = sub.number; p.attrs = Object.assign({}, sub.attrs);
      p.look = sub.look; p.stats = newStats(); p.fouls = 0; p.subbedIn = true;
      this.emit({ type: 'sub', text: p.name + ' 투입 (' + sub.name + ')' });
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
    endQuarter() {
      this.buzzerPending = false;
      SFX.buzzer();
      const tied = this.score.home === this.score.away;
      if (this.quarter >= 4 && !tied) { this.endGame(); return; }
      this.quarter++;
      this.clock = this.quarter >= 5 ? this.otLen : this.qLen;
      this.teamFouls = { home: 0, away: 0 };
      this.timeouts = { home: Math.max(this.timeouts.home, 2), away: Math.max(this.timeouts.away, 2) };
      for (const q of this.all()) q.stamina = Math.min(1, q.stamina + 0.35);
      this.emit({ type: 'quarter', quarter: this.quarter, score: { home: this.score.home, away: this.score.away } });
      this.startInbound(this.quarter % 2 === 0 ? 'home' : 'away', 'quarter');
    }
    endGame() {
      if (this.state === 'over') return;
      this.state = 'over';
      SFX.buzzer();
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
      const side = s => this.teams[s].start.map(p => ({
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
      const runClock = ['live', 'shot', 'loose', 'inbound', 'made'].includes(this.state);
      if (runClock && this.clock > 0) {
        this.clock -= dt;
        if (this.clock <= 0) { this.clock = 0; this.onClockZero(); if (this.state === 'over') return; }
      }
      // shared per-player timers
      for (const p of this.all()) {
        if (p.stun > 0) p.stun -= dt;
        if (p.stealCd > 0) p.stealCd -= dt;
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
      const late = this.quarter >= 5 ? 1.25 : (this.quarter === 4 ? 1 : (this.quarter === 3 ? 0.6 : 0.32));
      const clutch = ((this.quarter >= 4) && this.clock < 120) ? 1 : 0;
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
      if (sprint && sp > 8) p.stamina = Math.max(0, p.stamina - 0.058 * dt);
      else p.stamina = Math.min(1, p.stamina + (sp < 1.5 ? 0.085 : 0.042) * dt);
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
      // hold ball for inbounder
      if (this.ball.carrier === inb) { this.ball.x = inb.x; this.ball.y = inb.y; this.ball.z = 3.2; }
      for (let i = 1; i < 5; i++) {
        const p = off[i], sp = INBOUND_SPOTS[i];
        p.sprinting = false;
        this.moveTo(p, side === 'home' ? sp.d : 94 - sp.d, sp.y, dt, 1);
      }
      for (let i = 0; i < 5; i++) {
        const p = def[i]; const m = off[i];
        const oh = this.ownHoop(p.side);
        const dx = oh.x - m.x, dy = oh.y - m.y, l = Math.hypot(dx, dy) || 1;
        p.sprinting = false;
        this.moveTo(p, clamp(m.x + dx / l * 3.4, 1, 93), clamp(m.y + dy / l * 3.4, 1, 49), dt, 0.9);
      }
      // user-driven inbound? (ctrlP stays the inbounder)
      if (this.lockSlot === null) this.setCtrl(0);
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
      if (this.state !== 'inbound' || this.inboundSide !== 'away') return;
      const inb = this.inbounder; if (!inb) return;
      inb.hasBall = false; this.ball.carrier = null; this.ball.state = 'pass';
      const t = this.away[1]; t.passTarget = true;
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
      const up = this.ctrlP;
      if (up) {
        up.postUp = this.input.post && up.hasBall;
        up.handsUp = this.input.hands && poss !== 'home';
        up.tight = this.input.post && poss !== 'home';
        if (this.state === 'live') {
          const inp = this.userInputDir();
          if (inp.l > 0.08) {
            up.sprinting = this.input.sprint && up.stamina > 0.04;
            this.steer(up, inp.x, inp.y, dt, 1);
          } else { up.sprinting = false; this.steer(up, 0, 0, dt, 1); }
        }
      }
      // ---------- remote human player (friend match guest) ----------
      const rup = this.remote ? this.remote.ctrlP : null;
      if (this.remote && rup) {
        const R = this.remote;
        rup.postUp = R.input.post && rup.hasBall;
        rup.handsUp = R.input.hands && poss !== R.side;
        rup.tight = R.input.post && poss !== R.side;
        if (this.state === 'live') {
          const inpR = this._remoteInputDir();
          if (b.state === 'pass' && b.pass && b.pass.to === rup && inpR.l <= 0.08) {
            rup.sprinting = true; this.moveTo(rup, b.x, b.y, dt, 1.05);
          } else if (inpR.l > 0.08) {
            rup.sprinting = R.input.sprint && rup.stamina > 0.04;
            this.steer(rup, inpR.x, inpR.y, dt, 1);
          } else { rup.sprinting = false; this.steer(rup, 0, 0, dt, 1); }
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
        const period = carry.sprinting ? 0.26 : 0.36;
        carry.dribT -= dt;
        if (carry.dribT <= 0) {
          carry.dribT = period;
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
      if (!b.carrier && b.state === 'pass' && (b.x < 0.2 || b.x > 93.8 || b.y < 0.2 || b.y > 49.8)) {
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
      b.z = ps.lob ? Math.sin(u * Math.PI) * 9 + 2 : (ps.inbound ? 2.4 : 2.0 + Math.sin(u * Math.PI) * 0.6);
      // interception check
      if (!ps.inbound && !ps.checked) {
        for (const o of this.opp(ps.from.side)) {
          if (dst(o, b) < 1.5 && b.z < 3.2) {
            ps.checked = true;
            const a = this.eff(o), pa = this.eff(ps.from);
            const ip = clamp(0.16 + (a.steal - 60) * 0.005 + (o.handsUp ? 0 : 0.0), 0.03, 0.45);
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
      if (!h || !h.hasBall || h.side !== pnr.side) { this.pnr = null; return; }
      const scr = this.teams[pnr.side].start[pnr.slot];
      if (!scr || scr === h) { this.pnr = null; return; }
      const dir = this.attackDir(pnr.side), hoop = this.attackHoop(pnr.side);
      const hDef = this.nearestOpp(h).p;
      pnr.t += dt;
      if (pnr.stage === 'set') {
        const tx = h.x + dir * 1.9, ty = clamp((hDef ? (h.y + hDef.y) / 2 : h.y) + (hDef && hDef.y > h.y ? -1.2 : 1.2), 2, 48);
        scr.screenTarget = { x: tx, y: ty };
        if (Math.hypot(scr.x - tx, scr.y - ty) < 1.3) {
          if (hDef && Math.hypot(hDef.x - tx, hDef.y - ty) < 1.8) hDef.stun = Math.max(hDef.stun, 0.06);
          pnr.setT += dt;
          if (pnr.setT > 0.5 || pnr.t > 2.2) { pnr.stage = pnr.mode; pnr.t = 0; }
        }
      } else {
        pnr.target = pnr.stage === 'roll' ? { x: hoop.x - dir * 2.5, y: 25 + (scr.y < 25 ? -1 : 1) } : { x: hoop.x - dir * 25, y: 25 };
        if (pnr.t > 3.5) this.pnr = null;
      }
    }

    // ───────────────────────── AI: off ball offense ─────────────────────────
    spotFor(side, slot, front) {
      const dir = this.attackDir(side), hoop = this.attackHoop(side);
      if (!front) {
        const y = [25, 10, 40, 6, 34][slot];
        return { x: hoop.x - dir * (slot === 0 ? 20 : 24), y };
      }
      const sp = SPOTS[slot];
      let y = sp.y;
      // ball-side shading
      if (slot === 1) y = this.ball.y < 25 ? 5.5 : 9;
      if (slot === 2) y = this.ball.y > 25 ? 44.5 : 41;
      return { x: clamp(hoop.x - dir * sp.d, 1.5, 92.5), y };
    }
    aiOffBall(p, dt) {
      const side = p.side, poss = this.poss, dir = this.attackDir(side), hoop = this.attackHoop(side);
      // screener
      if (this.pnr && this.pnr.side === side && this.pnr.slot === p.slot) {
        const t = this.pnr.stage === 'set' ? (p.screenTarget || { x: p.x, y: p.y }) : (this.pnr.target || { x: p.x, y: p.y });
        p.sprinting = this.pnr.stage !== 'set';
        this.moveTo(p, t.x, t.y, dt, 1.05);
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
      const d = Math.hypot(target.x - p.x, target.y - p.y);
      p.sprinting = d > 8 && teamFront;
      this.moveTo(p, target.x, target.y, dt, 0.92);
    }

    // ───────────────────────── AI: ball handler ─────────────────────────
    aiBall(p, dt) {
      const side = p.side, dir = this.attackDir(side), hoop = this.attackHoop(side);
      const a = this.eff(p);
      const d = dst(p, hoop);
      if (p.charge) { p.sprinting = false; this.steer(p, 0, 0, dt, 1); return; }
      // bring the ball up
      if (!this.frontcourt(side, p.x)) {
        const tx = hoop.x - dir * 26, ty = 25 + (p.y < 25 ? -3 : 3);
        p.sprinting = p.stamina > 0.3;
        this.moveTo(p, tx, ty, dt, 1.05);
        p.aiT = 0.25; p.driving = false;
        return;
      }
      if (p.driving) {
        p.driveT -= dt;
        const def = this.nearestOpp(p);
        let tx = hoop.x - dir * 1.5, ty = hoop.y + (p.y < 25 ? -1.8 : 1.8);
        if (def.p && def.d < 3.2) { ty += (def.p.y > p.y ? -1 : 1) * 1.8; }
        p.sprinting = p.stamina > 0.12;
        this.moveTo(p, tx, ty, dt, 1.08);
        // pass out if walled off
        if (def.d < 1.4 && def.p.stun <= 0 && Math.random() < dt * 1.6) {
          const t = this.bestPassTarget(p);
          if (t !== null) { p.driving = false; this.doPass(p, t); return; }
        }
        if (d < 6.6 || p.driveT <= 0) { p.driving = false; this.startCharge(p, true); return; }
        return;
      }
      if (p.aiT > 0) {
        p.aiT -= dt;
        p.sprinting = false;
        // drift toward target spot while thinking
        if (p.aiTarget) this.moveTo(p, p.aiTarget.x, p.aiTarget.y, dt, 0.7);
        else this.steer(p, 0, 0, dt, 0.5);
        return;
      }
      // ---------- decide ----------
      const sc = this.shotClock;
      const def = this.nearestOpp(p);
      const three = this.isThree(p.x, p.y, side);
      p.aiTarget = { x: p.x, y: p.y };
      if (sc <= 3.2) {
        if (d < 29) { this.startCharge(p, true); return; }
        p.driving = true; p.driveT = 1.6; p.aiT = 0; return;
      }
      const diffR = a.three - 70;
      let pShoot = 0;
      if (three && d < 28.5 && a.three >= 72) pShoot = 0.08 + diffR * 0.005 + (def.d > 6 ? 0.16 : 0) + (sc < 12 ? 0.08 : 0);
      if (!three && d > 8 && d < 23 && a.mid >= 76) pShoot = 0.07 + (a.mid - 70) * 0.004 + (def.d > 5 ? 0.12 : 0);
      // lane openness
      let lane = 0;
      for (const o of this.opp(side)) {
        const between = (o.x - p.x) * dir > 0 && Math.abs(o.x - hoop.x) < Math.abs(p.x - hoop.x) + 1;
        if (between && Math.abs(o.y - p.y) < 3.4) lane = Math.max(lane, 1 - Math.abs(o.y - p.y) / 3.4);
      }
      let pDrive = 0.10 + (a.dunk - 60) * 0.0028 + (a.speed - 70) * 0.0026 + (1 - lane) * 0.24 + (p.slot >= 3 ? 0.06 : 0);
      if (sc < 8) pDrive += 0.22;
      if (d < 12) pDrive += 0.15;
      // pass options
      let best = { slot: null, score: -1 };
      for (const m of this.teams[side].start) {
        if (m === p) continue;
        const od = this.nearestOpp(m).d;
        const md = dst(m, hoop);
        let s = Math.min(5, od) * 0.5 - Math.hypot(m.x - p.x, m.y - p.y) * 0.025;
        if (m.slot === this.lockSlot && this.callBallT > 0) s += 3;
        if (this.isThree(m.x, m.y, side) && od > 4.5) s += 0.6;
        if (md < 8 && od > 3) s += 0.5;
        if (s > best.score) best = { slot: m.slot, score: s };
      }
      let pPass = best.slot !== null ? clamp(0.12 + best.score * (0.16 + (a.pass - 70) * 0.004), 0.05, 0.62) : 0;
      if (def.d < 1.6 && p.slot < 4) pPass += 0.25;
      // pick & roll call
      if (p.slot <= 2 && Math.random() < 0.22 && !this.pnr) {
        this.callPnR(p);
        p.aiT = 0.7; return;
      }
      const roll = Math.random();
      if (roll < pShoot) { this.startCharge(p, true); return; }
      if (roll < pShoot + pDrive) { p.driving = true; p.driveT = 1.5; p.aiT = 0; return; }
      if (roll < pShoot + pDrive + pPass) { this.doPass(p, best.slot); return; }
      // relocate / dribble around
      const ty = rnd(6, 44);
      p.aiTarget = { x: hoop.x - dir * (three ? 25.5 : rnd(14, 22)), y: ty };
      p.aiT = rnd(0.5, 1.0);
      p.sprinting = false;
      this.moveTo(p, p.aiTarget.x, p.aiTarget.y, dt, 0.85);
    }

    // ───────────────────────── AI: defense ─────────────────────────
    aiDefender(p, dt) {
      const side = p.side, b = this.ball, carrier = b.carrier;
      const own = this.ownHoop(side);
      const offTeam = this.teams[other(side)].start;
      const man = offTeam[p.slot] || offTeam[0];
      // jumping defenders hold their spot in the air
      let tx, ty, mul = 0.98 * (side === 'away' ? (1 + this.diff.aiSpeed) : 1);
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
      const isOnBall = carrier && man === carrier;
      if (isOnBall) {
        const dx = own.x - man.x, dy = own.y - man.y, l = Math.hypot(dx, dy) || 1;
        const gap = p.tight ? 1.35 : 2.5;
        tx = man.x + dx / l * gap; ty = man.y + dy / l * gap;
        const d = dst(p, man);
        // hands up when shooter charging nearby
        p.handsUp = (man.charge && d < 5.2) || (this.isControlled(p) && this.input.hands);
        if (this.isControlled(p)) p.tight = this.input.post;
        else p.tight = d > 4.5;
        // AI steal attempts
        if (!this.isControlled(p) && p.stealCd <= 0 && d < 2.6) {
          const a = this.eff(p);
          if (Math.random() < dt * (0.5 + (a.steal - 70) * 0.035) * this.diff.aiReact) { this.trySteal(p); return; }
        }
        p.sprinting = d > gap + 1.2 && p.stamina > 0.12;
      } else {
        // off-ball: sag toward ball / help in paint
        const bx = b.x, by = b.y;
        const dx = bx - man.x, dy = by - man.y, l = Math.hypot(dx, dy) || 1;
        const sag = 3.0;
        tx = man.x + dx / l * sag; ty = man.y + dy / l * sag;
        // help if ball in paint and man far from ball
        if (this.inPaint(bx, by, other(side)) && p.slot >= 3) {
          tx = bx + (own.x - bx) * 0.25; ty = by + (own.y - by) * 0.25;
        }
        tx = clamp(tx, 1.5, 92.5); ty = clamp(ty, 1.5, 48.5);
        p.handsUp = false; p.tight = false;
        p.sprinting = Math.hypot(tx - p.x, ty - p.y) > 7 && p.stamina > 0.12;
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
      b.z = lerp(sh.sz, 10, u) + Math.sin(u * Math.PI) * sh.arc;
      // goaltending: a defender touching the ball on its downward flight near the rim → basket counts
      for (const o of this.opp(sh.p.side)) {
        if (!sh.gt && o.jumpT > 0 && u > 0.62 && b.z > 9.0) {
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
      this.looseT = 0;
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
      for (const p of this.all()) {
        if (p.rebT > 0) { p.rebT -= dt; if (p !== up) this.steer(p, 0, 0, dt, 0.5); continue; }
        if (p === up) continue;
        // lead the ball by its estimated landing time
        const tLand = b.z > 0.5 ? Math.max(0, (b.vz + Math.sqrt(Math.max(0, b.vz * b.vz + 60 * b.z))) / 30) : 0;
        const lx = clamp(b.x + b.vx * Math.min(tLand, 0.5), 1, 93), ly = clamp(b.y + b.vy * Math.min(tLand, 0.5), 1, 49);
        p.sprinting = p.stamina > 0.08 && this.looseT < 0.9;
        this.moveTo(p, lx, ly, dt, 1.05);
      }
      if (up) {
        const inp = this.userInputDir();
        if (inp.l > 0.08) { up.sprinting = this.input.sprint && up.stamina > 0.04; this.steer(up, inp.x, inp.y, dt, 1); }
        else { up.sprinting = false; this.steer(up, 0, 0, dt, 1); }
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
          this.startInbound(pd.side, 'dead');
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
      for (const p of this.all()) {
        p.charge = null; p.hasBall = (p === shooter); p.handsUp = false; p.tight = false; p.sprinting = false; p.vx = p.vy = 0; p.driving = false;
        if (p === shooter) continue;
        if (p.side === side) {
          const spots = [[lineX + dir * 4, 16.8], [lineX + dir * 4, 33.2], [lineX - dir * 1.5, 21.5], [lineX - dir * 1.5, 28.5]];
          const s = spots[oi++ % 4]; p.x = s[0]; p.y = s[1];
        } else {
          const spots = [[lineX + dir * 4, 19], [lineX + dir * 4, 31], [lineX + dir * 2.5, 16.8], [lineX + dir * 2.5, 33.2]];
          const s = spots[di++ % 4]; p.x = s[0]; p.y = s[1];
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
      this.ball.x = sh.x; this.ball.y = sh.y; this.ball.z = ft.charge ? 3.4 + clamp(ft.charge.m, 0, 1) * 2.4 : 3.2;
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
            const gc = clamp(0.18 + (rating - 65) * 0.006, 0.1, 0.62);
            const err = Math.random() < gc ? rnd(-mp.win * 0.6, mp.win * 0.6) : rnd(mp.win * 1.1, 0.24) * (Math.random() < 0.5 ? 1 : -1);
            ft.charge = { t: 0, m: 0, dur: 1, ai: true, target: clamp(mp.g + err, 0.05, 1.2) };
          }
          if (ft.charge) { ft.charge.t += dt * 1.45; ft.charge.m = ft.charge.t; if (ft.charge.m >= ft.charge.target) this.resolveFT(); }
        }
        // user idle for 4s → rushed auto release
        if (userShoots && !ft.charge && ft.t > 4) { ft.charge = { t: 0.9, m: 0.96, dur: 1, ai: false }; this.resolveFT(); }
        return;
      }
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
      sh.stats.fta++; if (made) { sh.stats.ftm++; sh.stats.pts++; }
      ft.left--; ft.results.push(made);
      if (green) { SFX.green(); this.emit({ type: 'green', name: sh.name, side: sh.side }); }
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
      if (this.clock <= 0 && this.quarter >= 4 && this.score.home !== this.score.away) { this.endQuarter(); return; }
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
        state: st, paused: this.paused, quarter: this.quarter, clock: Math.max(0, this.clock), clockStr: fmtClock(this.clock),
        shotClock: Math.max(0, this.shotClock), shotOn: st === 'live' && !!this.ball.carrier && this.ball.carrier.side === this.poss && !this.backcourtDone ? true : (st === 'live' && !!this.ball.carrier),
        score: { home: this.score.home, away: this.score.away },
        teamFouls: { home: this.teamFouls.home, away: this.teamFouls.away },
        timeouts: { home: this.timeouts.home, away: this.timeouts.away },
        poss: this.poss,
        takeover: { shoot: this.takeover.shoot, finish: this.takeover.finish, play: this.takeover.play, def: this.takeover.def, reb: this.takeover.reb },
        takeoverActive: this.takeoverActive, takeoverKind: this.takeoverKind,
        takeoverAway: { shoot: this.takeoverAway.shoot, finish: this.takeoverAway.finish, play: this.takeoverAway.play, def: this.takeoverAway.def, reb: this.takeoverAway.reb },
        takeoverActiveAway: this.takeoverActiveAway, takeoverKindAway: this.takeoverKindAway,
        ft: st === 'ft' && this.ft ? { left: this.ft.left, total: this.ft.total, idx: this.ft.total - this.ft.left + 1, phase: this.ft.phase, m: this.ft.charge ? this.ft.charge.m : 0 } : null,
        inbound: st === 'inbound' ? { t: this.inboundT, side: this.inboundSide } : null,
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
      // green label
      if (Math.abs(m - g) <= win && big) { c.fillStyle = '#3ecf7a'; c.font = '800 13px sans-serif'; c.textAlign = 'center'; c.fillText('GREEN!', bx + mw / 2, by + mh + 22); }
    }
  }

  function p_charging(p) { return !!(p && p.charge && !p.charge.ai); }

  global.NBA2K_GAME = Game;
})(window);
