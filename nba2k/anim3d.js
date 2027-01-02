/* NBA 2K27 Web v2.2.0 — anim3d.js
 * Procedural basketball animation: foot-planted gait, defensive slides, dribble / crossover / spin / step-back,
 * jump shot (dip → set → release → follow-through), layup, dunk with rim hang, pass, catch, contest, block, steal, celebrations.
 * Works on the skeleton of human3d.js. World: three.js X / Z on the floor, Y up, feet.
 */
(function (global) {
  'use strict';
  const H = global.NBA2K_H3; if (!H) return;
  const { THREE, PI, clamp, lerp, sstep } = H; const TAU = PI * 2;
  const BR = 0.395; // ball radius (ft)
  const G = 32.2;
  const angDiff = (a, b) => { let d = (b - a) % TAU; if (d > PI) d -= TAU; if (d < -PI) d += TAU; return d; };
  const damp = (a, b, k, dt) => b + (a - b) * Math.exp(-k * dt);
  const ease = t => t * t * (3 - 2 * t);
  const V = () => new THREE.Vector3();
  const _s = V(), _a = V(), _b = V(), _c = V(), _n = V();

  const mkArm = () => ({ x: 0, y: 3, z: 0, ex: -1, ey: -0.3, ez: 0, fx: 0, fy: -1, fz: 0, px: 0, py: 0, pz: 0, w: 0, curl: 0.4 });
  const KEYS = ['x', 'y', 'z', 'ex', 'ey', 'ez', 'fx', 'fy', 'fz', 'px', 'py', 'pz', 'w', 'curl'];

  class Animator {
    constructor(human, seed) {
      this.h = human; this.M = human.M; this.P = human.pose; this.seed = seed || Math.random() * 100; this.k = human.M.H / 6.6; // body scale
      this.px = 0; this.pz = 0; this.vx = 0; this.vz = 0; this.ax = 0; this.az = 0; this.yaw = 0; this.y = 0; this.vyaw = 0; this.ph = Math.random(); this.t = Math.random() * 50; this.ready = false;
      this.feet = [0, 1].map(() => ({ x: 0, z: 0, y: 0, sx: 0, sz: 0, tx: 0, tz: 0, down: true, yaw: 0, pitch: 0, q: 0 }));
      this.free = [mkArm(), mkArm()]; this.goal = [mkArm(), mkArm()]; this.out = [mkArm(), mkArm()]; this.grip = [mkArm(), mkArm()]; this.gw = [0, 0];
      this.B = { hy: 0, pitch: 0.05, roll: 0, tw: 0, sp: 0.04, sy: 0, sr: 0, ly: 0, lp: 0, lat: 0, fwd: 0 }; this.T = Object.assign({}, this.B);
      this.ball = V(); this.ballC = V(); this.hasBall = false; this.side = 1; this.sideT = 0; this.dr = { u: 0, cross: 0, from: 1, rate: 2 }; this.holdK = 0; this.bc = { x: 0.9, y: 3.6, z: 0.2 };
      this.jump = null; this.fly = null; this.shotK = 0; this.cel = null; this.offX = 0; this.offZ = 0; this.lastHas = false; this.airK = 0; this.air = false; this.spin = 0; this.act = 'idle'; this.relT = 9; this.passDir = V(); this.passT = 9; this.passKind = 0; this.land = 0;
      this.hemV = [0, 0];
    }
    reset(x, z, yaw) { this.px = x; this.pz = z; this.vx = this.vz = this.ax = this.az = 0; this.yaw = yaw; this.y = 0; this.offX = this.offZ = 0; this.jump = this.fly = null; this.land = 0; const c = Math.cos(yaw), s = Math.sin(yaw); this.feet.forEach((f, i) => { const sd = i ? -1 : 1, w = this.M.hipW * 1.5 * sd; f.x = f.sx = x - s * w; f.z = f.sz = z + c * w; f.down = true; f.y = 0; f.pitch = 0; }); this.ready = true; }
    c2w(c, out) { const cs = Math.cos(this.yaw), sn = Math.sin(this.yaw); return out.set(this.px + c.x * cs - c.z * sn, this.y + c.y, this.pz + c.x * sn + c.z * cs); }
    w2c(x, y, z, out) { const cs = Math.cos(this.yaw), sn = Math.sin(this.yaw), dx = x - this.px, dz = z - this.pz; return out.set(dx * cs + dz * sn, y - this.y, -dx * sn + dz * cs); }
    celebrate(kind, dur) { this.cel = { kind, t: 0, dur: dur || 1.6 }; }

    // ─────────────── main step ───────────────
    update(dt, S) {
      dt = clamp(dt, 0.001, 0.05); this.t += dt; const P = this.P, M = this.M, k = this.k;
      if (!this.ready || Math.hypot(S.x - this.px + this.offX, S.z - this.pz + this.offZ) > 9) this.reset(S.x, S.z, S.fa);
      this.relT += dt; this.passT += dt; this.sideT += dt;
      this._root(dt, S); this._ballSide(dt, S); this._body(dt, S); this._legs(dt, S);
      // body smoothing
      const B = this.B, T = this.T, kb = this.fly || this.jump ? 16 : 11; for (const q in B) B[q] = damp(B[q], T[q], q === 'ly' || q === 'lp' ? 9 : kb, dt);
      P.hx = B.fwd; P.hz = B.lat; P.hy = B.hy; P.pitch = B.pitch; P.roll = B.roll; P.yaw = B.tw; P.sp = B.sp; P.sy = B.sy; P.sr = B.sr; P.ly = B.ly; P.lp = B.lp;
      this.h.solveTorso(); this._arms(dt, S); this._write(dt); this.h.solveLimbs();
      const r = this.h.root; r.position.set(this.px, this.y, this.pz); r.rotation.y = -this.yaw;
      if (this.hasBall) this.c2w(this.ballC, this.ball);
      this._cloth(dt);
    }

    // ─────────────── root: follow the simulation, scripted flights to the rim, facing ───────────────
    _root(dt, S) {
      const ox = this.px, oz = this.pz; let tx = S.x, tz = S.z;
      // scripted approach + flight (layup / dunk)
      const F = this.fly;
      if (F) {
        F.t += dt; const a = F.t / F.dur;
        if (F.t < F.tj) { const u = ease(clamp(F.t / F.tj, 0, 1)); this.px = lerp(F.x0, F.xj, u); this.pz = lerp(F.z0, F.zj, u); this.y = 0; }
        else if (F.t < F.dur + F.hang) { const u = clamp((F.t - F.tj) / (F.dur - F.tj), 0, 1); this.px = lerp(F.xj, F.x1, u); this.pz = lerp(F.zj, F.z1, u); const t = F.t - F.tj, td = F.dur - F.tj; if (F.t < F.dur) this.y = Math.max(0, F.h * (1 - Math.pow(1 - t / td, 2))); else this.y = F.h + Math.sin((F.t - F.dur) * 9) * 0.10 * (F.hang > 0 ? 1 : 0); }
        else { const t = F.t - F.dur - F.hang; const v0 = F.hang > 0 ? 0 : 0; this.y = F.h - v0 * t - 0.5 * G * t * t; this.px += F.vx * dt; this.pz += F.vz * dt; if (this.y <= 0) { this.y = 0; this.land = 0.26; this.offX = this.px - S.x; this.offZ = this.pz - S.z; this.fly = null; this._plant(); } }
      } else {
        // vertical: own ballistic jump for shots, engine jump for blocks / rebounds
        if (this.jump) { const J = this.jump; J.t += dt; this.y = Math.max(0, J.v * J.t - 0.5 * G * J.t * J.t); if (J.t > 0.05 && this.y <= 0) { this.y = 0; this.jump = null; this.land = 0.24; this._plant(); } }
        else { const ny = S.jz || 0; if (this.y > 0.05 && ny <= 0.05) { this.land = 0.22; this._plant(); } this.y = ny; }
        const dk = Math.exp(-dt * 5.2); this.offX *= dk; this.offZ *= dk; if (Math.abs(this.offX) < 0.01) this.offX = 0; if (Math.abs(this.offZ) < 0.01) this.offZ = 0;
        const kf = 1 - Math.exp(-dt * 24); this.px += (tx + this.offX - this.px) * kf; this.pz += (tz + this.offZ - this.pz) * kf;
      }
      const ivx = (this.px - ox) / dt, ivz = (this.pz - oz) / dt; const pvx = this.vx, pvz = this.vz; const kv = 1 - Math.exp(-dt * 16); this.vx += (ivx - this.vx) * kv; this.vz += (ivz - this.vz) * kv; const ka = 1 - Math.exp(-dt * 8); this.ax += ((this.vx - pvx) / dt - this.ax) * ka; this.az += ((this.vz - pvz) / dt - this.az) * ka;
      if (this.land > 0) this.land -= dt;
      const sp = this.sp = Math.hypot(this.vx, this.vz); const mv = Math.atan2(this.vz, this.vx);
      // desired facing
      let ya = S.fa; const toHoop = Math.atan2(S.hoopZ - this.pz, S.hoopX - this.px), toBall = Math.atan2(S.ballZ - this.pz, S.ballX - this.px);
      if (F) ya = F.yaw;
      else if (this.cel && this.cel.t < this.cel.dur) ya = this.cel.yaw !== undefined ? this.cel.yaw : (sp > 3 ? mv : this.yaw);
      else if (S.charge || S.follow > 0.12) ya = toHoop;
      else if (S.post) ya = toHoop + PI;
      else if (S.ft) ya = S.ftShooter ? toHoop : toBall;
      else if (S.has) { if (S.step || S.cross) ya = toHoop; else { const w = clamp((sp - 2.5) / 7, 0, 1); ya = toHoop + angDiff(toHoop, mv) * w; } }
      else if (S.def) { const gt = S.gx !== undefined ? Math.atan2(S.gz - this.pz, S.gx - this.px) : toBall; const d = Math.abs(angDiff(gt, mv)); const run = clamp((sp - 9) / 5, 0, 1) * (d > 0.9 ? 1 : 0.6); ya = gt + angDiff(gt, mv) * run; }
      else if (S.screen) ya = S.screenYaw !== undefined ? S.screenYaw : toBall;
      else { const w = clamp((sp - 3.5) / 4.5, 0, 1); ya = toBall + angDiff(toBall, mv) * w; if (S.recv) ya = toBall + angDiff(toBall, mv) * w * 0.55; }
      if (this.cel && this.cel.t < this.cel.dur) this.cel.t += dt;
      const d = angDiff(this.yaw, ya); const rate = F ? 14 : S.charge ? 13 : 9.5; let dy = d * (1 - Math.exp(-dt * rate)); const mx = (F || S.charge ? 15 : 11) * dt; dy = clamp(dy, -mx, mx); this.vyaw = dy / dt; this.yaw += dy;
      if (S.spin > 0) { if (!this.spin) this.spin = S.spinDir || 1; this.yaw += this.spin * TAU * dt / 0.45; } else this.spin = 0;
      const cs = Math.cos(this.yaw), sn = Math.sin(this.yaw); this.vf = this.vx * cs + this.vz * sn; this.vs = -this.vx * sn + this.vz * cs; this.af = this.ax * cs + this.az * sn; this.as = -this.ax * sn + this.az * cs;
    }
    _plant() { this.feet.forEach(f => { f.down = true; f.sx = f.x; f.sz = f.z; f.y = 0; }); }

    startJump(h) { if (this.jump || this.fly) return; this.jump = { t: 0, v: Math.sqrt(2 * G * h), h }; }
    // dur: seconds until the ball / hand reaches the rim
    startFlight(kind, dur, hoopX, hoopZ, opt) {
      const dx = hoopX - this.px, dz = hoopZ - this.pz, d = Math.hypot(dx, dz) || 1; const ux = dx / d, uz = dz / d; const M = this.M; const reach = this.M.shY + (this.M.up + this.M.fo) * 0.97 + this.M.ha * 0.45 + 0.25; opt = opt || {};
      const F = { kind, t: 0, dur, x0: this.px, z0: this.pz, hang: opt.hang || 0, two: !!opt.two, hand: opt.hand || 1, yaw: Math.atan2(dz, dx), oop: !!opt.oop, under: !!opt.under, rev: 0 };
      const stop = kind === 'dunk' ? 1.35 : 2.0; const tf = kind === 'dunk' ? Math.min(0.46, dur * 0.72) : Math.min(0.40, dur * 0.62); F.tj = Math.max(0.0, dur - tf); const fin = Math.max(0, d - stop); const leap = Math.min(fin, kind === 'dunk' ? 6.5 : 4.5);
      // finish slightly to the side of the rim so the body does not pass through the basket
      const sd = kind === 'dunk' ? 0.15 : 0.75; const lx = -uz * sd * (F.hand > 0 ? -1 : 1), lz = ux * sd * (F.hand > 0 ? -1 : 1);
      F.x1 = hoopX - ux * stop + lx; F.z1 = hoopZ - uz * stop + lz; const jd = Math.min(fin, leap); F.xj = F.x1 - ux * jd; F.zj = F.z1 - uz * jd; if (Math.hypot(F.xj - this.px, F.zj - this.pz) > Math.max(1, F.tj * 20)) { F.xj = this.px + (F.xj - this.px) * 0.6; F.zj = this.pz + (F.zj - this.pz) * 0.6; }
      F.h = kind === 'dunk' ? clamp(10.55 - reach, 1.2, 4.2) : clamp(1.5 + (S_ath(opt.ath)) * 0.9, 1.4, 2.6); F.vx = ux * (F.hang > 0 ? -1.5 : 2.0); F.vz = uz * (F.hang > 0 ? -1.5 : 2.0); this.jump = null; this.fly = F; return F;
    }

    // ─────────────── which hand has the ball ───────────────
    _ballSide(dt, S) {
      this.hasBall = !!S.has; if (S.has && !this.lastHas) { this.holdK = S.caught ? 1 : 0.6; this.dr.u = 0.5; if (S.defX !== undefined) this.side = this._safeSide(S); this.bcInit = true; } this.lastHas = S.has;
      if (!S.has) return; const live = !(S.charge || S.gathered || S.ft || S.inb || this.fly); this.holdK = live ? Math.max(0, this.holdK - dt * 2.6) : 1;
      const D = this.dr; const low = S.pressure || 0; const per = S.dribT !== undefined && S.dribP ? S.dribP : (S.sprint ? 0.44 : 0.54); const u0 = D.u;
      if (S.dribT !== undefined && S.dribP) { const e = clamp(1 - S.dribT / S.dribP, 0, 0.9999); let dd = e - D.u; if (dd < -0.5) dd += 1; if (dd > 0.5) dd -= 1; D.u += dt / per + dd * Math.min(1, dt * 8); } else D.u += dt / per; const wrapped = Math.floor(D.u) !== 0; D.u = ((D.u % 1) + 1) % 1;
      if (S.cross && this._cr !== S.cross) { this._cr = S.cross; D.want = -this.side; this.sideT = 0; } if (!S.cross) this._cr = 0;
      if (this.sideT > 1.5 && S.defX !== undefined && S.defD < 7) { const w = this._safeSide(S); if (w !== this.side) { D.want = w; this.sideT = 0; } }
      // swap hands through a low bounce in front of the body
      if (D.want && D.want !== this.side && D.cross <= 0 && D.u > 0.55 && D.u < 0.9) { D.cross = 1; D.from = this.side; D.u0 = D.u; }
      if (D.cross > 0) { const span = 1.35 - D.u0; D.cross -= dt / (per * span); if (D.cross <= 0) { this.side = D.want; D.want = 0; D.cross = 0; } }
    }
    _safeSide(S) { this.w2c(S.defX, 0, S.defZ, _a); return _a.z > 0 ? -1 : 1; }

    // ─────────────── torso / pelvis targets ───────────────
    _body(dt, S) {
      const T = this.T, M = this.M, k = this.k, sp = this.sp; const run = sstep(4, 15, sp); const ph = this.ph * TAU; let cr = 0.035 + 0.045 * run, pitch = 0.05 + 0.0115 * clamp(this.vf, -6, 20) + clamp(this.af, -40, 40) * 0.0045, roll = clamp(this.as, -40, 40) * 0.0052 + this.vs * 0.006; let sP = 0.05 + 0.05 * run, sY = 0, sR = -roll * 0.5; let tw = 0; let lat = 0, fwd = 0;
      const amp = 0.05 + 0.13 * run; tw = amp * Math.cos(ph) * Math.min(1, sp / 3); sY = -tw * 1.9; const breathe = Math.sin(this.t * 1.7 + this.seed) * 0.5; sP += breathe * 0.012; if (sp < 1) lat = Math.sin(this.t * 0.6 + this.seed) * 0.05;
      const live = S.live; let act = 'idle';
      if (S.def && live && !S.hands) { const c = S.onBall ? 0.155 : 0.085; const w = 1 - 0.55 * run; cr += c * w; pitch += 0.16 * w; sP += 0.10 * w; act = 'def'; }
      if (S.has && live) { cr += (0.05 + 0.075 * (S.pressure || 0)) * (1 - run * 0.5); pitch += 0.07 + 0.07 * (S.pressure || 0); act = 'dribble'; if (S.gathered) { cr += 0.05; act = 'hold'; } }
      if (!S.has && !S.def && live && sp < 3) { cr += 0.045; pitch += 0.05; } // ready without the ball
      if (S.recv) { cr += 0.03; act = 'recv'; }
      if (S.post) { cr += 0.11; pitch = -0.04 - 0.05 * Math.abs(Math.sin(this.t * 3)); sP = 0.16; act = 'post'; }
      if (S.screen && sp < 2) { cr += 0.06; act = 'screen'; }
      if (S.hands && !S.charge) { cr += 0.04; pitch = 0.02; sP = -0.02; act = 'hands'; }
      if (S.cross) { const s = -this.side; cr += 0.09; roll += s * -0.20 * Math.sin(PI * clamp(S.crossU || 0, 0, 1)); pitch += 0.08; }
      if (S.inout) { const iu = clamp(S.inoutU || 0, 0, 1); roll += Math.sin(PI * iu) * -0.26; cr += 0.06 * Math.sin(PI * iu); pitch += 0.05 * Math.sin(PI * iu); } // v4.0.0: 인앤아웃 페이크
      if (S.behind) { const bu = clamp(S.behindU || 0, 0, 1); cr += 0.07 * Math.sin(PI * bu); roll += Math.sin(PI * bu) * 0.16; } // v4.0.0: 비하인드 백
      if (S.dclutch) { const du = clamp(S.dclutchU || 0, 0, 1); cr += 0.10 * Math.abs(Math.sin(du * TAU)); pitch += 0.07 * Math.sin(du * TAU); sP += 0.04 * Math.abs(Math.sin(du * TAU)); } // v4.0.0: 더블 클러치
      if (S.step) { pitch -= 0.20; cr += 0.06; }
      if (S.spin > 0) { cr += 0.08; }
      if (S.stun > 0.1 && !S.has) { roll += Math.sin(this.t * 14 + this.seed) * 0.10; cr += 0.05; pitch -= 0.10; }
      if (S.ft && !S.ftShooter) { cr += 0.07; pitch += 0.14; act = 'lane'; }
      // jump shot timeline
      this.tau = -1; if (S.charge && !S.rim) { const u = S.charge.m / Math.max(0.2, S.charge.g); this.tau = u; act = 'shot'; const dip = sstep(0, 0.28, u) * (1 - sstep(0.42, 0.80, u)); cr = 0.035 + (S.ftShooter ? 0.085 : 0.145) * dip; pitch = 0.07 * (1 - sstep(0.4, 0.9, u)) - 0.03; sP = 0.05 * (1 - u) - 0.03; roll = 0; tw = -0.16; sY = 0.02; const jH = S.stype === 'three' ? 1.05 : S.stype === 'floater' ? 1.72 : S.stype === 'hook' ? 1.5 : (S.stype === 'layup' || S.stype === 'dunk') ? 1.25 : 1.45; if (!S.ftShooter && u > 0.56 && !this.jump && !this.shotJumped) { this.shotJumped = true; this.startJump(jH * (0.85 + 0.3 * S_ath(S.ath)) * (S.step ? 0.9 : 1)); } if (S.stype === 'hook') { roll += 0.20 * dip; tw += 0.12 * dip; pitch += 0.05 * dip; } else if (S.stype === 'floater') { pitch += 0.06 * dip; } }
      else if (!S.charge) this.shotJumped = false;
      if (S.follow > 0 && !this.fly && !S.rimF) { act = 'follow'; pitch = -0.02; sP = -0.03; tw = -0.14; sY = 0.02; cr = 0.03; }
      if (S.charge && S.rim && !this.fly) { act = 'gather'; cr = 0.13; pitch = 0.20; sP = 0.14; }
      if (this.passT < 0.28) { act = 'pass'; const q = Math.sin(PI * clamp(this.passT / 0.28, 0, 1)); sP += 0.14 * q; pitch += 0.06 * q; fwd += 0.10 * q; }
      if (S.steal > 0) { act = 'steal'; const q = Math.sin(PI * clamp(1 - S.steal / 0.36, 0, 1)); pitch += 0.22 * q; sP += 0.14 * q; cr += 0.06; }
      if (S.jz > 0.1 && !S.has && !this.fly) { act = 'block'; pitch = -0.02; sP = -0.06; cr = 0.0; }
      if (S.reb && !(S.jz > 0.1)) act = 'reb';
      if (this.cel && this.cel.t < this.cel.dur && !S.has) { act = 'cel'; const c = this.cel; if (c.kind === 'pump' || c.kind === 'flex') { sP = 0.10; cr += 0.05; } if (c.kind === 'slump') { sP = 0.16; pitch = 0.05; } if (c.kind === 'chest') { sP = -0.10; } }
      const F = this.fly; if (F) { act = F.kind; const u = clamp(F.t / F.dur, 0, 1); cr = F.t < F.tj ? 0.10 : 0.0; if (F.kind === 'dunk') { const c = sstep(0.35, 0.75, u) * (1 - sstep(0.84, 1, u)); pitch = F.t < F.tj ? 0.18 : 0.05 - 0.14 * c; sP = -0.16 * c + 0.20 * sstep(0.86, 1, u); sY = (F.two ? 0 : 0.28 * c * F.hand); } else { pitch = F.t < F.tj ? 0.16 : 0.04; sP = -0.05; roll = F.hand * -0.10 * sstep(0.3, 0.8, u); } if (F.t > F.dur && F.hang > 0) { sP = 0.02; pitch = -0.10 + 0.14 * Math.sin((F.t - F.dur) * 7); } }
      if (this.land > 0 && !F) cr += 0.13 * Math.sin(PI * clamp(1 - this.land / 0.24, 0, 1));
      this.act = act;
      // pelvis height with two soft bounces per stride
      const bob = (0.045 + 0.0075 * sp) * Math.min(1, sp / 2.5) * k; const beta = this.beta || 0.5; const hyB = -bob * Math.cos(2 * TAU * (this.ph - beta * 0.5)); T.hy = M.hipY * (1 - cr) + hyB - 0.03; T.pitch = pitch; T.roll = roll; T.tw = tw; T.sp = sP; T.sy = sY; T.sr = sR; T.lat = lat; T.fwd = fwd + (act === 'def' ? -0.16 : 0) - pitch * 0.10;
      // look
      let lx = S.ballX, ly = S.ballY, lz = S.ballZ; if (S.charge || (S.follow > 0.1 && !S.rimF) || F) { lx = S.hoopX; ly = 10; lz = S.hoopZ; } else if (S.has) { lx = S.hoopX; ly = 7; lz = S.hoopZ; } this.w2c(lx, ly, lz, _a); const yawL = Math.atan2(_a.z, Math.max(0.3, _a.x + 0.01)), ds = Math.hypot(_a.x, _a.z); let yl = Math.atan2(_a.z, _a.x); yl = clamp(yl, -1.15, 1.15); const pl = clamp(-Math.atan2(_a.y - M.headCY, Math.max(1.2, ds)), -0.55, 0.45); T.ly = yl * (Math.abs(Math.atan2(_a.z, _a.x)) > 2.4 ? 0.25 : 0.9); T.lp = pl + (act === 'dribble' ? 0.03 : 0);
      if (this.cel && act === 'cel') { T.ly *= 0.5; if (this.cel.kind === 'slump') T.lp = 0.4; }
    }

    // ─────────────── legs: world-anchored feet ───────────────
    _legs(dt, S) {
      const M = this.M, P = this.P, k = this.k, sp = this.sp; const cs = Math.cos(this.yaw), sn = Math.sin(this.yaw); const act = this.act; const latK = clamp(Math.abs(this.vs) / (sp + 0.01), 0, 1);
      // stance geometry
      let wid = 1.25, fx = 0.02, fx2 = 0.02; if (act === 'def' || act === 'hands') { wid = 2.35; fx = -0.10; fx2 = 0.22; } else if (act === 'dribble' || act === 'hold') { wid = 1.95; fx = this.side > 0 ? -0.42 : 0.34; fx2 = this.side > 0 ? 0.34 : -0.42; } else if (act === 'post') { wid = 2.3; } else if (act === 'screen') wid = 2.2; else if (act === 'shot' || act === 'follow') { wid = 1.5; fx = 0.16; fx2 = -0.06; } else if (act === 'lane') wid = 1.9; else if (act === 'recv' || act === 'reb') wid = 1.8; else if (act === 'idle') { wid = 1.45; fx = Math.sin(this.seed) * 0.18; fx2 = -fx; }
      wid = lerp(wid, 0.85, sstep(5, 13, sp) * (1 - latK)); let hw = M.hipW * wid;
      const airborne = this.y > 0.03 || (this.fly && this.fly.t >= this.fly.tj);
      const slide = latK > 0.6 && sp > 1 && sp < 12; if (slide) hw = M.hipW * 2.9; const L = (slide ? 1.05 + 0.20 * sp : 2.3 + 0.47 * sp) * k; const beta = this.beta = clamp(0.66 - 0.021 * sp, 0.34, 0.64); let freq = sp / L; const feet = this.feet;
      // foot error while nearly still → take a corrective step
      let need = 0; if (sp < 0.9 && !airborne) { feet.forEach((f, i) => { const sd = i ? -1 : 1, ox = i ? fx2 : fx, oz = hw * sd; const wx = this.px + ox * cs - oz * sn, wz = this.pz + ox * sn + oz * cs; f.ex = Math.hypot(wx - f.x, wz - f.z); if (f.ex > need) need = f.ex; }); }
      const moving = sp > 0.9 || need > 0.42 || feet.some(f => !f.down); if (moving) { freq = Math.max(freq, sp < 2.2 ? 1.25 : 0.95); this.ph = (this.ph + freq * dt) % 1; }
      // a planted foot may never be left too far behind: start its step early instead of stretching the legs
      if (!airborne) { const lim = (1.15 + 0.085 * sp) * k; for (let i = 0; i < 2; i++) { const f = feet[i], o = feet[1 - i]; if (!f.down || !o.down) continue; const sd = i ? -1 : 1, ox = i ? fx2 : fx, oz = hw * sd; const wx = this.px + ox * cs - oz * sn, wz = this.pz + ox * sn + oz * cs; if (Math.hypot(wx - f.x, wz - f.z) > lim) { const ph = (this.ph + (i ? 0.5 : 0)) % 1; if (ph < beta) { this.ph = (beta - (i ? 0.5 : 0) + 1.0001) % 1; break; } } } }
      const rem = 1 / Math.max(0.5, freq);
      for (let i = 0; i < 2; i++) {
        const f = feet[i], sd = i ? -1 : 1, F = P.f[i]; const ph = (this.ph + (i ? 0.5 : 0)) % 1; const ox = i ? fx2 : fx, oz = hw * sd; // neutral spot under the hip
        let ty = M.ankY, pitch = 0, toe = 0, cx, cz;
        if (airborne) {
          f.down = true; const A = this._airLeg(i, S); cx = A.x; cz = A.z; ty = A.y; pitch = A.p; toe = 0; // keep world copy for landing
          f.x = this.px + cx * cs - cz * sn; f.z = this.pz + cx * sn + cz * cs; f.sx = f.x; f.sz = f.z; f.bl = Math.min(1, (f.bl || 0) + dt * 9); const bl = ease(f.bl); cx = lerp(f.lx || cx, cx, bl); cz = lerp(f.lz || cz, cz, bl); ty = lerp(Math.max(M.ankY - this.y, M.ankY - 0.5), ty, bl);
        } else {
          f.bl = 0; const predict = (rem * beta) * 0.5;
          if (moving && ph >= beta && (sp > 0.9 || f.ex > 0.16 || !f.down)) { // swing
            if (f.down) { f.down = false; f.sx = f.x; f.sz = f.z; }
            const q = (ph - beta) / (1 - beta), left = (1 - q) * (1 - beta) * rem; const gx = this.px + this.vx * (left + predict) + ox * cs - oz * sn, gz = this.pz + this.vz * (left + predict) + ox * sn + oz * cs; const e = sp > 8 ? Math.pow(ease(q), 1.10) : ease(q); f.x = lerp(f.sx, gx, e); f.z = lerp(f.sz, gz, e); f.q = q;
            const lift = (slide ? 0.16 + 0.012 * sp : 0.20 + 0.074 * sp) * k; f.y = lift * Math.pow(Math.sin(PI * Math.pow(q, sp > 7 ? 0.72 : 0.9)), 1.15); pitch = (sp > 3 && !slide ? lerp(0.95, -0.22, ease(clamp(q * 1.15, 0, 1))) * clamp(sp / 9, 0.3, 1) : 0.18 * Math.sin(PI * q)); toe = pitch > 0.3 ? -0.2 : 0;
          } else { // stance: planted in the world
            if (!f.down) { f.down = true; f.y = 0; } const q = clamp(ph / beta, 0, 1); f.q = q; f.y = 0;
            if (moving && sp > 2.2 && !slide) { const fwd = this.vf >= 0 ? 1 : -1; const off = sstep(0.55, 1, q) * clamp(sp / 9, 0.35, 1); pitch = fwd > 0 ? lerp(-0.16 * clamp(sp / 8, 0, 1) * (1 - sstep(0, 0.22, q)), 0.92, off) : 0.35 * (1 - q); toe = -0.62 * off; f.y = Math.sin(Math.max(0, pitch)) * M.foot * 0.52; }
          }
          this.w2c(f.x, 0, f.z, _a); cx = _a.x; cz = _a.z; ty = M.ankY + f.y; f.lx = cx; f.lz = cz;
          if (cz * sd < 0.10 * k && !slide) cz = lerp(cz, 0.10 * k * sd, 0.7);
          // heel lifts when the body has travelled past the planted foot
          const dxh = cx - P.hx; if (f.down && dxh < -0.9 * k) { const l = clamp((-dxh - 0.9 * k) / (1.1 * k), 0, 1); pitch = Math.max(pitch, l * 0.95); ty = Math.max(ty, M.ankY + Math.sin(l * 0.95) * M.foot * 0.52); toe = Math.min(toe, -0.6 * l); }
          if (act === 'shot' && this.tau > 0.4) { const l = sstep(0.42, 0.62, this.tau); pitch = 0.75 * l; ty = M.ankY + Math.sin(pitch) * M.foot * 0.50; toe = -0.5 * l; }
        }
        if (!airborne) { const ex = cx - P.hx, ez = cz - P.hz - sd * M.hipW, el = Math.hypot(ex, ez), mx = 2.05 * k; if (el > mx) { cx = P.hx + ex / el * mx; cz = P.hz + sd * M.hipW + ez / el * mx; if (f.down) { this.c2w(_b.set(cx, 0, cz), _c); f.x = _c.x; f.z = _c.z; } } }
        const ty2 = ty; F.x = cx; F.z = cz; F.y = ty2; F.pitch = damp(F.pitch, pitch, 26, dt); F.toe = damp(F.toe, toe, 26, dt); const vyaw = sp > 2 ? clamp(Math.atan2(this.vs, Math.abs(this.vf) + 0.01) * (this.vf < -1 ? -0.3 : 0.45), -0.6, 0.6) * (act === 'def' ? 0.35 : 1) : 0; F.yaw = damp(F.yaw, sd * (act === 'def' || act === 'post' ? 0.34 : sp > 7 ? 0.06 : 0.20) + vyaw, 14, dt);
      }
      P.kn = damp(P.kn, act === 'def' || act === 'post' ? 0.22 : 0.05, 8, dt);
    }
    _airLeg(i, S) { // targets relative to the body while in the air
      const M = this.M, k = this.k, sd = i ? -1 : 1, leg = M.hipY - M.ankY; const o = this._al || (this._al = [{}, {}]); const r = o[i]; const u = clamp(this.y / 0.5, 0, 1); const F = this.fly;
      r.x = -0.05 + 0.10 * sd; r.z = M.hipW * 1.15 * sd; r.y = M.ankY - 0.06 - 0.05 * u; r.p = 0.75 * u;
      if (F && F.t < F.dur + F.hang + 0.05) { const a = clamp((F.t - F.tj) / Math.max(0.05, F.dur - F.tj), 0, 1); const lead = F.hand > 0 ? 0 : 1; const c = Math.sin(PI * clamp(a * 0.92, 0, 1)); if (F.kind === 'dunk') { if (F.two) { r.x = -0.35 - 0.75 * c; r.y = M.ankY + 0.35 + 1.0 * c; } else if (i === lead) { r.x = 0.55 - 0.9 * a; r.y = M.ankY + 1.35 * c + 0.2; } else { r.x = -0.5 - 0.5 * c; r.y = M.ankY + 0.55 * c; } } else { if (i === lead) { r.x = 0.50 - 0.35 * a; r.y = M.ankY + 1.55 * c + 0.1; r.p = 0.35; } else { r.x = -0.35 - 0.2 * a; r.y = M.ankY - 0.02; } } if (F.t > F.dur && F.hang > 0) { const sw = Math.sin((F.t - F.dur) * 8 + i); r.x = 0.15 + 0.45 * sw; r.y = M.ankY + 0.30; } }
      else if (this.act === 'block' || this.act === 'reb') { r.x = i ? -0.35 : -0.05; r.y = M.ankY + (i ? 0.30 : -0.02) * u; }
      return r;
    }

    // ─────────────── arms ───────────────
    _set(a, x, y, z, ex, ey, ez, curl) { a.x = x; a.y = y; a.z = z; a.ex = ex; a.ey = ey; a.ez = ez; a.w = 0; if (curl !== undefined) a.curl = curl; }
    _hand(a, fx, fy, fz, px, py, pz, w) { a.fx = fx; a.fy = fy; a.fz = fz; a.px = px; a.py = py; a.pz = pz; a.w = w === undefined ? 1 : w; }
    // palm centre → wrist
    _palm(a, x, y, z, fx, fy, fz, px, py, pz, ex, ey, ez, curl) { const l = Math.hypot(fx, fy, fz) || 1; fx /= l; fy /= l; fz /= l; const d = this.M.ha * 0.42; a.x = x - fx * d; a.y = y - fy * d; a.z = z - fz * d; a.ex = ex; a.ey = ey; a.ez = ez; a.fx = fx; a.fy = fy; a.fz = fz; a.px = px; a.py = py; a.pz = pz; a.w = 1; a.curl = curl === undefined ? 0.28 : curl; }
    _arms(dt, S) {
      const M = this.M, P = this.P, k = this.k, g = this.goal, sp = this.sp; const arm = M.up + M.fo; const ph = this.ph * TAU; const act = this.act; const run = sstep(3, 13, sp); const sh = [this.h.shoulder(0, this._s0 || (this._s0 = V())), this.h.shoulder(1, this._s1 || (this._s1 = V()))];
      let rate = 15; let want = [0, 0];
      // base: hanging ↔ running swing
      for (let i = 0; i < 2; i++) { const s = i ? -1 : 1, S0 = sh[i]; const sw = (i ? 1 : -1) * Math.cos(ph) * Math.min(1, sp / 4); const f = sw * 0.5 + 0.5; const hx = lerp(0.10, lerp(-0.58, 0.98, f), run), hy = lerp(-arm * 0.955, lerp(-1.02, -0.42, f * f), run), hz = s * lerp(0.13, lerp(0.16, -0.16, f), run); const sway = Math.sin(this.t * 1.3 + this.seed + i) * 0.03; const wk = (1 - run) * sw * 0.55; this._set(g[i], S0.x + hx * k + sway + wk, S0.y + hy * k + Math.abs(wk) * 0.14, S0.z + hz * k, -1, -0.15, s * 0.30, lerp(0.42, 0.95, run)); }
      const live = S.live;
      if (act === 'def') { // wide active hands
        const w = 1 - 0.75 * run; for (let i = 0; i < 2; i++) { const s = i ? -1 : 1, S0 = sh[i], lead = (this.vs >= 0 ? 1 : -1) === s ? 1 : 0; const wob = Math.sin(this.t * 5 + i * 2 + this.seed) * 0.09; const a = g[i]; const tx = S0.x + (S.onBall ? (lead ? 1.25 : 0.95) : 0.75) * k, ty = S0.y + (S.tight && lead ? -0.55 : -0.95 + (lead ? 0 : 0.30)) * k + wob, tz = S0.z + s * (S.onBall ? 0.92 : 0.62) * k; a.x = lerp(a.x, tx, w); a.y = lerp(a.y, ty, w); a.z = lerp(a.z, tz, w); a.ex = -0.55; a.ey = -0.8; a.ez = s * 0.55; this._hand(a, 0.85, 0.15, s * 0.45, 0.25, 0.25, -s * 0.9, 0.7 * w); a.curl = 0.18; }
      } else if (act === 'hands') { for (let i = 0; i < 2; i++) { const s = i ? -1 : 1, S0 = sh[i]; const up = i === 0 ? 1 : 0.86; this._set(g[i], S0.x + 0.55 * k, S0.y + arm * 0.88 * up, S0.z + s * 0.28 * k + Math.sin(this.t * 7 + i) * 0.05, -0.2, 0.2, s, 0.08); this._hand(g[i], 0.25, 0.97, 0, 0.95, -0.2, 0, 0.9); } }
      else if (act === 'recv' || (act === 'reb')) { this.w2c(S.ballX, S.ballY, S.ballZ, _a); const d = _a.length(); const near = 1 - sstep(4, 20, d); for (let i = 0; i < 2; i++) { const s = i ? -1 : 1, S0 = sh[i]; let tx = S0.x + 0.95 * k, ty = S0.y - 0.35 * k, tz = S0.z - s * 0.12 * k; if (near > 0) { _b.set(_a.x - S0.x, _a.y - S0.y, _a.z + s * 0.35 - S0.z); const l = _b.length() || 1, r = Math.min(arm * 0.92, l); tx = lerp(tx, S0.x + _b.x / l * r, near); ty = lerp(ty, S0.y + _b.y / l * r, near); tz = lerp(tz, S0.z + _b.z / l * r, near); } const w = act === 'reb' ? near : 1 - run * 0.45; const a = g[i]; a.x = lerp(a.x, tx, w); a.y = lerp(a.y, ty, w); a.z = lerp(a.z, tz, w); a.ex = -0.3; a.ey = -0.9; a.ez = s * 0.5; this._hand(a, 0.35, 0.93, 0, 0.9, 0.1, -s * 0.3, 0.75 * w); a.curl = 0.16; } rate = 18; }
      else if (act === 'lane') { for (let i = 0; i < 2; i++) { const s = i ? -1 : 1, S0 = sh[i]; this._set(g[i], S0.x + 0.75 * k, S0.y - 1.15 * k, S0.z + s * 0.10 * k, -0.4, -0.6, s * 0.7, 0.3); } }
      else if (act === 'screen') { for (let i = 0; i < 2; i++) { const s = i ? -1 : 1, S0 = sh[i]; this._set(g[i], 0.52 * k, S0.y - 1.75 * k, s * 0.10 * k, -0.2, -0.4, s, 0.5); } }
      else if (act === 'steal') { const i = S.stealSide < 0 ? 1 : 0; const S0 = sh[i]; this.w2c(S.ballX, S.ballY, S.ballZ, _a); _b.copy(_a).sub(S0); const l = _b.length() || 1; _b.multiplyScalar(Math.min(arm * 0.99, l) / l); this._set(g[i], S0.x + _b.x, S0.y + _b.y, S0.z + _b.z, -0.5, -0.5, i ? -0.6 : 0.6, 0.15); this._hand(g[i], _b.x, _b.y, _b.z, 0, -0.9, i ? 0.4 : -0.4, 0.8); rate = 26; }
      else if (act === 'block') { this.w2c(S.ballX, S.ballY, S.ballZ, _a); const i = _a.z >= 0 ? 0 : 1; for (let j = 0; j < 2; j++) { const s = j ? -1 : 1, S0 = sh[j]; if (j === i || S.reb) { _b.set(clamp(_a.x - S0.x, -0.2, 1.6), 1.9, clamp(_a.z - S0.z, -0.7, 0.7)).normalize().multiplyScalar(arm * 0.985); this._set(g[j], S0.x + _b.x, S0.y + _b.y, S0.z + _b.z, -0.3, 0.1, s, 0.05); this._hand(g[j], 0.2, 0.97, 0, 0.95, -0.2, 0, 1); } else this._set(g[j], S0.x + 0.7, S0.y - 0.3, S0.z + s * 0.9, -0.3, -0.5, s, 0.2); } rate = 22; }
      else if (act === 'pass') { const u = clamp(this.passT / 0.24, 0, 1), e = Math.sin(PI * clamp(u * 0.72 + 0.14, 0, 1)); _n.copy(this.passDir); for (let i = 0; i < 2; i++) { const s = i ? -1 : 1, S0 = sh[i]; const r = arm * 0.97; this._set(g[i], S0.x + _n.x * r * e + 0.1, S0.y + (_n.y - 0.10) * r * e - 0.15, S0.z * 0.55 + _n.z * r * e, -0.4, -0.5, s, 0.1); this._hand(g[i], _n.x, _n.y - 0.25, _n.z + s * 0.25, -s * _n.z * 0.2, -0.55, s * 0.75, 0.9); } rate = 34; }
      else if (act === 'follow') { const hold = S.follow > 0.20 ? 1 : S.follow / 0.20; const r = sh[0], l = sh[1]; const a = g[0], b = g[1]; _b.set(0.62, 0.80, -0.10).normalize().multiplyScalar(arm * 0.985); a.x = lerp(a.x, r.x + _b.x, hold); a.y = lerp(a.y, r.y + _b.y, hold); a.z = lerp(a.z, r.z + _b.z, hold); a.ex = -0.2; a.ey = -0.3; a.ez = 1; const fl = sstep(0.0, 0.10, 0.68 - S.follow); this._hand(a, lerp(0.1, 0.80, fl), lerp(0.99, -0.60, fl), 0, lerp(0.99, -0.60, fl), lerp(-0.1, -0.80, fl), 0, hold); a.curl = 0.22; _b.set(0.62, 0.64, 0.12).normalize().multiplyScalar(arm * 0.90); b.x = lerp(b.x, l.x + _b.x, hold); b.y = lerp(b.y, l.y + _b.y, hold); b.z = lerp(b.z, l.z + _b.z, hold); b.ex = -0.3; b.ey = -0.6; b.ez = -0.8; this._hand(b, 0.25, 0.97, 0, 0.1, 0, 1, hold); b.curl = 0.12; rate = 30; }
      else if (act === 'cel') this._celArms(g, sh, S);
      const F = this.fly;
      if (F && F.t > F.dur * 0.999) { // after the finish: rim hang or falling arms
        const i = F.hand > 0 ? 0 : 1; if (F.kind === 'dunk' && F.t < F.dur + F.hang) { this.w2c(F.rx, 10.0, F.rz, _a); for (let j = 0; j < 2; j++) if (j === i || F.two) { const s = j ? -1 : 1; this._palm(g[j], _a.x - 0.60, _a.y + 0.10, _a.z + (F.two ? s * 0.32 : 0), 0.85, 0.35, 0, 0.1, -0.95, 0, -0.3, 0.2, s, 0.85); } else { const s = j ? -1 : 1; this._set(g[j], sh[j].x + 0.5, sh[j].y - 1.1, sh[j].z + s * 0.5, -0.5, -0.3, s, 0.3); } rate = 40; }
        else if (F.kind !== 'dunk') { const s = F.hand > 0 ? 1 : -1; this._set(g[i], sh[i].x + 0.75, sh[i].y + arm * 0.72, sh[i].z, -0.2, 0, s, 0.1); }
      }
      // ── ball in hands ──
      if (this.hasBall) this._ballHands(dt, S, g, sh, want); else if (this.pump) this.pump = 0;
      // smoothing + blending free hand ↔ ball grip
      for (let i = 0; i < 2; i++) { const fr = this.free[i], go = g[i], gr = this.grip[i], o = this.out[i]; const q = 1 - Math.exp(-rate * dt); for (const n of KEYS) fr[n] += (go[n] - fr[n]) * q; const tw = want[i]; this.gw[i] += clamp(tw - this.gw[i], -dt * 9, dt * (S.caught ? 16 : 9)); const w = ease(clamp(this.gw[i], 0, 1)); for (const n of KEYS) o[n] = w > 0 ? lerp(fr[n], gr[n], w) : fr[n]; if (w > 0.98) for (const n of KEYS) fr[n] = gr[n]; }
    }
    _celArms(g, sh, S) {
      const c = this.cel, t = c.t, k = this.k, M = this.M, arm = M.up + M.fo; const fade = Math.min(1, t / 0.15) * (1 - sstep(c.dur - 0.3, c.dur, t)); const put = (i, x, y, z, ex, ey, ez, curl) => { const a = g[i]; a.x = lerp(a.x, x, fade); a.y = lerp(a.y, y, fade); a.z = lerp(a.z, z, fade); a.ex = ex; a.ey = ey; a.ez = ez; a.curl = curl; a.w *= 1 - fade; }; const R = sh[0], L = sh[1];
      if (c.kind === 'pump') { const q = Math.max(0, Math.sin(t * 7.5)); put(0, R.x + 0.85, R.y - 0.55 + 0.75 * q, R.z - 0.05, -0.3, -0.9, 0.4, 1); put(1, L.x + 0.45, L.y - 1.1, L.z - 0.25, -0.7, -0.4, -0.5, 0.9); }
      else if (c.kind === 'flex') { for (let i = 0; i < 2; i++) { const s = i ? -1 : 1; put(i, sh[i].x + 0.45, sh[i].y - 0.55 + 0.12 * Math.sin(t * 18), sh[i].z + s * 0.35, -0.3, -0.2, s, 1); } }
      else if (c.kind === 'point') { put(0, R.x + 0.4, R.y + arm * 0.93, R.z - 0.1, 0, 0, 1, 0.9); }
      else if (c.kind === 'arms') { for (let i = 0; i < 2; i++) { const s = i ? -1 : 1; put(i, sh[i].x + 0.25, sh[i].y + arm * (0.62 + 0.1 * Math.sin(t * 6)), sh[i].z + s * 0.95, -0.2, 0, s, 0.15); } }
      else if (c.kind === 'chest') { const q = Math.sin(t * 9) > 0 ? 0.0 : 0.12; put(0, 0.55 + q, R.y - 0.45, 0.10, -0.1, -0.5, 1, 1); put(1, L.x + 0.2, L.y - 1.5, L.z - 0.2, -0.9, -0.2, -0.3, 0.6); }
      else if (c.kind === 'clap') { const q = Math.abs(Math.sin(t * 9)) * 0.42 + 0.06; for (let i = 0; i < 2; i++) { const s = i ? -1 : 1; put(i, 1.15, sh[i].y - 0.55, s * q, -0.3, -0.6, s * 0.8, 0.1); } }
      else if (c.kind === 'what') { for (let i = 0; i < 2; i++) { const s = i ? -1 : 1; put(i, sh[i].x + 0.75, sh[i].y - 0.75, sh[i].z + s * 0.85, -0.6, -0.5, s * 0.3, 0.1); this._hand(g[i], 0.6, 0.1, s * 0.75, 0, 1, 0, fade); } }
      else if (c.kind === 'hips') { for (let i = 0; i < 2; i++) { const s = i ? -1 : 1; put(i, 0.05, M.hipY + 0.25, s * (M.hipW + 0.42), -0.5, 0.1, s, 0.8); } }
    }
    // ball position in character space + both hands on / over it
    _ballHands(dt, S, g, sh, want) {
      const M = this.M, k = this.k, B = this.ballC, arm = M.up + M.fo, gr = this.grip, side = this.side, F = this.fly; const mi = side > 0 ? 0 : 1, ot = 1 - mi; const r = BR + 0.03; const bc = this.bc; let snap = 16;
      const two = (bx, by, bz, splay) => { for (let i = 0; i < 2; i++) { const s = i ? -1 : 1; const nx = -0.28, ny = -0.10, nz = s * 0.95, l = Math.hypot(nx, ny, nz); this._palm(gr[i], bx + nx / l * r, by + ny / l * r, bz + nz / l * r, 0.72, 0.62, -s * 0.12, -nx, -ny, -nz, -0.35, -0.75, s * (splay || 0.55), 0.30); want[i] = 1; } };
      if (F && F.t <= F.dur) { // drive finish with the ball in hand
        const u = F.t / F.dur, hi = F.hand > 0 ? 0 : 1, hs = F.hand > 0 ? 1 : -1, S0 = sh[hi]; const w = (F.t - F.tj) / Math.max(0.05, F.dur - F.tj); let tx, ty, tz;
        if (F.kind === 'dunk') {
          this.w2c(F.rx, 10.55, F.rz, _a); const cockX = F.two ? -0.10 : -0.35, cock = sstep(0.0, 0.55, w), slam = sstep(0.66, 1.0, w); const ax = 0.75 * k, ay = M.hipY + 0.75 * k, az = hs * 0.15; const cx = cockX + 0.15, cy = S0.y + (F.two ? 1.35 : 1.45) * k, cz = F.two ? 0 : S0.z + hs * 0.25;
          tx = lerp(ax, cx, cock); ty = lerp(ay, cy, cock) ; tz = lerp(az, cz, cock); const arc = Math.sin(PI * slam) * 0.35; tx = lerp(tx, _a.x, slam); ty = lerp(ty, _a.y - 0.15, slam) + arc; tz = lerp(tz, _a.z, slam); B.set(tx, ty, tz);
          if (F.two) { for (let i = 0; i < 2; i++) { const s = i ? -1 : 1; const ny = lerp(-0.1, 0.75, slam), nx = -0.45, nz = s * 0.8, l = Math.hypot(nx, ny, nz); this._palm(gr[i], tx + nx / l * r, ty + ny / l * r, tz + nz / l * r, lerp(0.1, 0.8, slam), lerp(0.95, -0.4, slam), 0, -nx, -ny, -nz, -0.1, 0.1, s, 0.3); want[i] = 1; } }
          else { const ny = lerp(-0.25, 0.85, slam), nx = -lerp(0.85, 0.45, slam), l = Math.hypot(nx, ny); this._palm(gr[hi], tx + nx / l * r, ty + ny / l * r, tz, lerp(-0.25, 0.85, slam), lerp(0.95, 0.45, slam), 0, -nx, -ny, 0, -0.2, 0.25, hs, 0.35); want[hi] = 1; if (cock < 0.45) { const s = -hs; this._palm(gr[1 - hi], tx - 0.1, ty, tz + s * r, 0.5, 0.8, 0, 0, 0, -s, -0.4, -0.7, s * 0.6, 0.3); want[1 - hi] = 1 - cock * 2.2; } else { const s = -hs, j = 1 - hi; this._set(g[j], sh[j].x + 0.75, sh[j].y - 0.45, sh[j].z + s * 0.55, -0.4, -0.5, s, 0.3); } }
          bc.x = tx; bc.y = ty; bc.z = tz; return;
        }
        // layup
        this.w2c(F.rx, 10.9, F.rz, _a); const up = sstep(0.05, 0.85, w), ax = 0.70 * k, ay = M.hipY + 0.85 * k, az = hs * 0.25; _b.set(_a.x - S0.x, _a.y - S0.y, _a.z - S0.z).normalize(); _b.y = Math.max(_b.y, 0.75); _b.normalize().multiplyScalar(arm * 0.97 + M.ha * 0.35); tx = lerp(ax, S0.x + _b.x, up); ty = lerp(ay, S0.y + _b.y, up); tz = lerp(az, S0.z + _b.z, up); B.set(tx, ty, tz);
        const ny = F.under ? -0.95 : lerp(-0.4, -0.45, up), nx = F.under ? -0.2 : -0.85, l = Math.hypot(nx, ny); this._palm(gr[hi], tx + nx / l * r, ty + ny / l * r, tz, F.under ? 0.95 : -0.3, F.under ? 0.2 : 0.95, 0, -nx, -ny, 0, -0.3, -0.5, hs, 0.25); want[hi] = 1; { const j = 1 - hi, s = -hs; if (up < 0.4) { this._palm(gr[j], tx, ty, tz + s * r, 0.5, 0.8, 0, 0, 0, -s, -0.4, -0.7, s * 0.6, 0.3); want[j] = 1 - up * 2.4; } else this._set(g[j], sh[j].x + 0.55, sh[j].y - 0.6, sh[j].z + s * 0.45, -0.4, -0.5, s, 0.3); }
        bc.x = tx; bc.y = ty; bc.z = tz; return;
      }
      if (this.tau >= 0) { // jump shot / free throw: dip → set → release
        const u = this.tau, hy = M.headCY; const P1 = [0.72, M.hipY + 0.55 * k, 0.16], P2 = [0.60 * k, hy + 0.42 * k, 0.16], P3 = [0.95 * k, hy + 1.45 * k, 0.12]; const a = sstep(0.0, 0.26, u), b = sstep(0.36, 0.76, u), c = sstep(0.80, 1.04, u); let x = lerp(bc.x, P1[0], a), y = lerp(bc.y, P1[1], a), z = lerp(bc.z, P1[2], a); if (u < 0.28) { bc.x = lerp(bc.x, P1[0], 1 - Math.exp(-dt * 20)); bc.y = lerp(bc.y, P1[1], 1 - Math.exp(-dt * 20)); bc.z = lerp(bc.z, P1[2], 1 - Math.exp(-dt * 20)); x = bc.x; y = bc.y; z = bc.z; } else { x = P1[0]; y = P1[1]; z = P1[2]; }
        x = lerp(x, P2[0], b) + Math.sin(PI * b) * 0.10; y = lerp(y, P2[1], b); z = lerp(z, P2[2], b); x = lerp(x, P3[0], c); y = lerp(y, P3[1], c); z = lerp(z, P3[2], c); B.set(x, y, z);
        const nx = -lerp(0.55, 0.80, b), ny = -lerp(0.55, 0.60, b), l = Math.hypot(nx, ny); this._palm(gr[0], x + nx / l * r, y + ny / l * r, z + 0.03, lerp(0.35, -0.55, b) + 0.75 * c, lerp(0.85, 0.83, b), 0, -nx, -ny, 0, -0.35, -0.85, lerp(0.35, 0.10, b), 0.22); want[0] = 1;
        this._palm(gr[1], x - 0.05, y - 0.02, z - r, 0.25, 0.95, 0, 0, 0, 1, -0.2, -0.65, -0.75, 0.16); want[1] = 1 - sstep(0.92, 1.05, u) * 0.4; if (u > 0.3) { bc.x = x; bc.y = y; bc.z = z; } return;
      }
      if (this.holdK > 0.35 || S.gathered || S.inb || (S.ft && !S.dribFT)) { // two-hand control
        let x = 0.80 * k, y = M.hipY + 1.05 * k, z = 0.10; if (S.inb) { x = 0.72 * k; y = M.hipY + 1.35 * k; z = 0; } if (S.post) { x = 0.72; y = M.hipY + 0.9 * k; z = -0.25; } if (S.fake > 0) { const q = Math.sin(PI * clamp(1 - S.fake / 0.5, 0, 1)); y = lerp(y, M.headCY + 0.45, q); x = lerp(x, 0.62, q); } if (S.charge && S.rim) { x = 0.55 * k; y = M.hipY + 0.75 * k; z = side * 0.35; }
        const q = 1 - Math.exp(-dt * snap); bc.x += (x - bc.x) * q; bc.y += (y - bc.y) * q; bc.z += (z - bc.z) * q; B.set(bc.x, bc.y, bc.z); two(B.x, B.y, B.z); return;
      }
      // dribble
      const D = this.dr, u = D.u, sp = this.sp, low = S.pressure || 0; const run = sstep(5, 15, sp); let top = lerp(lerp(3.05, 2.35, low), 3.35, run) * k; if (D.cross > 0) top = 2.05 * k; if (S.post) top = 2.5 * k; this.topY = damp(this.topY || top, top, 9, dt); top = this.topY; const Yc = top - 0.42 * k; const ur = 0.36, ud = 0.62; let y, hold = 0;
      if (u < ur) { const q = u / ur; y = BR + (Yc - BR) * (1 - (1 - q) * (1 - q)); } else if (u < ud) { const q = (u - ur) / (ud - ur); y = Yc + (top - Yc) * Math.sin(PI * q); hold = 1; } else { const q = (u - ud) / (1 - ud); y = Yc - (Yc - BR) * Math.pow(q, 1.28); }
      const near = 1 - clamp((y - BR) / (Yc - BR), 0, 1); const fwd = 0.62 + 0.055 * sp * (this.vf >= 0 ? 1 : -0.35); let x = lerp(0.50 + 0.022 * sp, fwd + 0.15, near) * k, zs = lerp(M.shW + 0.18, M.shW + 0.42, near); let z = side * zs; let hand = mi;
      if (S.post) { x = -0.15; z = side * (M.shW + 0.55); }
      if (D.cross > 0) { const c = 1 - D.cross; const e = sstep(0.05, 0.95, c); z = lerp(D.from, -D.from, e) * zs * 0.95; x = lerp(0.62, 1.25, Math.sin(PI * e)) * k; y = Math.min(y, top); hand = c < 0.45 ? (D.from > 0 ? 0 : 1) : (D.from > 0 ? 1 : 0); }
      if (S.inout) { const iu = clamp(S.inoutU || 0, 0, 1); const e = Math.sin(PI * iu); z = lerp(z, z * 0.25 + side * 0.55 * k, e); x = lerp(x, x + 0.55 * k * e, 1); y = Math.min(y, top); } // 인앤아웃: 앞으로 찌르는 페이크
      if (S.behind) { const bu = clamp(S.behindU || 0, 0, 1); const e = Math.sin(PI * bu); z = lerp(z, -side * (M.shW + 0.18) * k, e); x = lerp(x, x - 0.55 * k * e, 1); hand = bu < 0.5 ? mi : (mi ? 0 : 1); } // 비하인드 백: 등 뒤로 공을 넘김
      if (S.dclutch) { const du = clamp(S.dclutchU || 0, 0, 1); const e = Math.abs(Math.sin(du * TAU)); x = lerp(x, x + 0.30 * k, e); y = Math.min(y, top - 0.25 * k * e); } // 더블 클러치: 두 번 튀기듯 낮게
      const qs = D.cross > 0 ? 40 : 22; bc.x = damp(bc.x, x, qs, dt); bc.z = damp(bc.z, z, qs, dt); bc.y = Math.abs(bc.y - y) > 0.8 && this.holdK > 0 ? damp(bc.y, y, 24, dt) : y; B.set(bc.x, bc.y, bc.z);
      // dribbling hand floats above the ball, touches it at the top of the bounce
      const hs = hand ? -1 : 1, a = gr[hand]; const hy = Math.max(B.y + r, Yc + r - 0.02 + (hold ? 0 : 0.10)); const hxo = hold ? 0 : lerp(0, -0.12, near); this._palm(a, B.x + hxo, hy, lerp(B.z, hs * (M.shW + 0.22), D.cross > 0 ? 0.15 : near * 0.35), 0.86, hold ? -0.10 : -0.32, hs * 0.16, 0.05, -1, 0, -0.75, 0.10, hs * 0.75, 0.24); want[hand] = 1;
      const o = 1 - hand, os = o ? -1 : 1; if (D.cross > 0 && D.cross < 0.75 && o !== hand) { this._palm(gr[o], lerp(0.55, B.x, 0.35), Yc + 0.25, os * (M.shW + 0.15), 0.85, -0.3, -os * 0.3, 0, -0.7, -os * 0.7, -0.7, 0, os * 0.8, 0.2); want[o] = 0.6; }
      else if (sp < 9 || S.post) { const gk = (0.45 + 0.55 * low) * (1 - sstep(6, 11, sp)); const ga = g[o], S0 = sh[o]; ga.x = lerp(ga.x, S0.x + 0.85 * k, gk); ga.y = lerp(ga.y, S0.y - 0.75 * k, gk); ga.z = lerp(ga.z, S0.z + os * 0.50 * k, gk); ga.ex = lerp(ga.ex, -0.3, gk); ga.ey = -0.4; ga.ez = os; ga.curl = 0.4; }
    }
    _write(dt) { const P = this.P, k = 1; for (let i = 0; i < 2; i++) { const o = this.out[i], h = P.h[i]; for (const n of KEYS) h[n] = o[n]; } }
    _cloth(dt) { const hl = this.h.hemLag; for (let i = 0; i < 2; i++) { const f = this.P.f[i]; const sw = clamp(-this.vf * 0.010 - this.af * 0.0022 + (this.y > 0.2 ? 0.10 : 0), -0.34, 0.26); hl[i] = damp(hl[i], sw + Math.sin(this.ph * TAU * 2 + i * PI) * 0.045 * Math.min(1, this.sp / 8), 9, dt); hl[i + 2] = damp(hl[i + 2], clamp(-this.vs * 0.012, -0.2, 0.2), 9, dt); } }
  }
  function S_ath(a) { return a === undefined ? 0.5 : clamp(a, 0, 1); }

  global.NBA2K_ANIM = { Animator, BR, angDiff, damp };
})(typeof window !== 'undefined' ? window : globalThis);
