/* NBA 2K27 Web v2.2.0 — human3d.js
 * Procedural human generator: sculpted head (distance-field), GPU-painted skin / eyes / brows / beard, hair styles,
 * muscular skinned body, real jersey + shorts + sneakers, full skeleton with two-bone IK.
 * Units: feet for the body, inches for the head sculpt. Character space: +X forward, +Y up, +Z right.
 * No photographs are used: every face is modelled from parameters (see profiles.js).
 */
(function (global) {
  'use strict';
  const THREE = global.THREE; if (!THREE) return;
  const PI = Math.PI;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const DEG = 180 / PI;

  // ───────────────────────── small math / noise ─────────────────────────
  function rng32(a) { return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function hashStr(s) { let h = 2166136261; s = String(s || ''); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function hsh(i, j, k) { let n = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 1274126177); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; }
  function vnoise(x, y, z) {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    let u = x - xi, v = y - yi, w = z - zi; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
    const a = lerp(lerp(hsh(xi, yi, zi), hsh(xi + 1, yi, zi), u), lerp(hsh(xi, yi + 1, zi), hsh(xi + 1, yi + 1, zi), u), v);
    const b = lerp(lerp(hsh(xi, yi, zi + 1), hsh(xi + 1, yi, zi + 1), u), lerp(hsh(xi, yi + 1, zi + 1), hsh(xi + 1, yi + 1, zi + 1), u), v);
    return lerp(a, b, w);
  }
  // smooth table lookup: rows [t, v0, v1, ...]
  function table(tab, t, out) {
    const n = tab.length; let i = 0;
    if (t <= tab[0][0]) { for (let k = 1; k < tab[0].length; k++) out[k - 1] = tab[0][k]; return out; }
    if (t >= tab[n - 1][0]) { for (let k = 1; k < tab[0].length; k++) out[k - 1] = tab[n - 1][k]; return out; }
    while (i < n - 2 && t > tab[i + 1][0]) i++;
    const a = tab[i], b = tab[i + 1], p = tab[i ? i - 1 : 0], q = tab[i + 2 < n ? i + 2 : n - 1];
    const h = b[0] - a[0], s = (t - a[0]) / h, s2 = s * s, s3 = s2 * s;
    const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
    for (let k = 1; k < a.length; k++) {
      const ma = i ? (b[k] - p[k]) / (b[0] - p[0]) : (b[k] - a[k]) / h;
      const mb = i + 2 < n ? (q[k] - a[k]) / (q[0] - a[0]) : (b[k] - a[k]) / h;
      out[k - 1] = h00 * a[k] + h10 * h * ma + h01 * b[k] + h11 * h * mb;
    }
    return out;
  }
  const _c = new THREE.Color();
  function lin(hex) { _c.set(hex); return [_c.r, _c.g, _c.b]; } // linear-sRGB triple
  function mixA(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }
  function scaleA(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
  function bodySkin(hex) { const c = lin(hex), l = 0.3 * c[0] + 0.6 * c[1] + 0.1 * c[2], q = sstep(0.35, 0.62, l); return [c[0] * lerp(1, 0.86, q), c[1] * lerp(1, 0.79, q), c[2] * lerp(1, 0.74, q)]; }
  function luma(hex) { const c = lin(hex); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }

  // ───────────────────────── geometry builder ─────────────────────────
  class Geo {
    constructor() { this.P = []; this.N = []; this.U = []; this.C = []; this.SI = []; this.SW = []; this.I = []; this.X = []; this.A = []; }
    // rows × (cols+1) grid. f(i, j, v, u, out) fills out.{x,y,z,r,g,b,w:[bone,weight,...]}
    grid(rows, cols, f, o) {
      o = o || {};
      const base = this.P.length / 3, nc = cols + 1, wrap = o.wrap !== false, flip = !!o.flip;
      const P = new Float32Array(rows * nc * 3);
      const out = { x: 0, y: 0, z: 0, r: 1, g: 1, b: 1, u: 0, v: 0, a: 1, w: null, ex: null };
      for (let i = 0; i < rows; i++) for (let j = 0; j < nc; j++) {
        const v = i / (rows - 1), u = j / cols; out.u = u; out.v = v; out.w = null; out.ex = null; out.a = 1;
        f(i, j, v, u, out);
        const k = (i * nc + j) * 3; P[k] = out.x; P[k + 1] = out.y; P[k + 2] = out.z;
        this.P.push(out.x, out.y, out.z); this.U.push(out.u, out.v); this.C.push(out.r, out.g, out.b); this.A.push(out.a);
        const w = out.w || [0, 1];
        this.SI.push(w[0], w.length > 2 ? w[2] : 0, w.length > 4 ? w[4] : 0, 0);
        this.SW.push(w[1], w.length > 2 ? w[3] : 0, w.length > 4 ? w[5] : 0, 0);
        if (o.extra) { for (let q = 0; q < o.extra; q++) this.X.push(out.ex ? out.ex[q] : 0); }
      }
      const at = (i, j, k) => P[(i * nc + j) * 3 + k];
      for (let i = 0; i < rows; i++) for (let j = 0; j < nc; j++) {
        const jl = j > 0 ? j - 1 : (wrap ? cols - 1 : 0), jr = j < cols ? j + 1 : (wrap ? 1 : cols), iu = i > 0 ? i - 1 : 0, id = i < rows - 1 ? i + 1 : rows - 1;
        const ax = at(i, jr, 0) - at(i, jl, 0), ay = at(i, jr, 1) - at(i, jl, 1), az = at(i, jr, 2) - at(i, jl, 2);
        const bx = at(id, j, 0) - at(iu, j, 0), by = at(id, j, 1) - at(iu, j, 1), bz = at(id, j, 2) - at(iu, j, 2);
        let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx; let l = Math.hypot(nx, ny, nz);
        if (l < 1e-9) { // pole: use direction from the next ring centre
          let cx = 0, cy = 0, cz = 0; const ri = i === 0 ? 1 : rows - 2; for (let q = 0; q < cols; q++) { cx += at(ri, q, 0); cy += at(ri, q, 1); cz += at(ri, q, 2); }
          nx = at(i, j, 0) - cx / cols; ny = at(i, j, 1) - cy / cols; nz = at(i, j, 2) - cz / cols; l = Math.hypot(nx, ny, nz) || 1; if (flip) { l = -l; }
        }
        if (flip) l = -l; nx /= l; ny /= l; nz /= l; if (!(nx * nx + ny * ny + nz * nz > 0.2)) { nx = 0; ny = 1; nz = 0; }
        this.N.push(nx, ny, nz);
      }
      for (let i = 0; i < rows - 1; i++) for (let j = 0; j < cols; j++) {
        const a = base + i * nc + j, b = a + 1, c = a + nc, d = c + 1;
        if (flip) this.I.push(a, c, b, b, c, d); else this.I.push(a, b, c, b, d, c);
      }
      return base;
    }
    build(skinned, extraName, extraSize, alpha) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(this.U, 2));
      if (alpha) { const n = this.A.length, c4 = new Float32Array(n * 4); for (let i = 0; i < n; i++) { c4[i * 4] = this.C[i * 3]; c4[i * 4 + 1] = this.C[i * 3 + 1]; c4[i * 4 + 2] = this.C[i * 3 + 2]; c4[i * 4 + 3] = this.A[i]; } g.setAttribute('color', new THREE.BufferAttribute(c4, 4)); } else g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3));
      if (skinned) { g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.SI, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.SW, 4)); }
      if (extraName) g.setAttribute(extraName, new THREE.Float32BufferAttribute(this.X, extraSize));
      g.setIndex(this.P.length / 3 > 65000 ? new THREE.Uint32BufferAttribute(this.I, 1) : new THREE.Uint16BufferAttribute(this.I, 1));
      return g;
    }
  }

  // ───────────────────────── skeleton layout ─────────────────────────
  const BN = ['hips', 'spine', 'chest', 'neck', 'head', 'clavR', 'armR', 'foreR', 'handR', 'f1R', 'f2R', 'thR', 'clavL', 'armL', 'foreL', 'handL', 'f1L', 'f2L', 'thL',
    'thighR', 'shinR', 'footR', 'toeR', 'thighL', 'shinL', 'footL', 'toeL', 'hemR', 'hemL'];
  const BI = {}; BN.forEach((n, i) => { BI[n] = i; });
  const PARENT = { spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck', clavR: 'chest', armR: 'clavR', foreR: 'armR', handR: 'foreR', f1R: 'handR', f2R: 'f1R', thR: 'handR', clavL: 'chest', armL: 'clavL', foreL: 'armL', handL: 'foreL', f1L: 'handL', f2L: 'f1L', thL: 'handL',
    thighR: 'hips', shinR: 'thighR', footR: 'shinR', toeR: 'footR', thighL: 'hips', shinL: 'thighL', footL: 'shinL', toeL: 'footL', hemR: 'thighR', hemL: 'thighL' };

  function metrics(s) {
    const H = s.h / 30.48, lb = s.w / 0.45359, WS = s.ws / 30.48;
    const k = clamp(Math.sqrt((lb / H) / 32.7), 0.86, 1.2);
    const b = s.body || {};
    const headH = (0.787 + (H - 6.5) * 0.06) * 1.045 * (b.head || 1);
    const M = { H, k, headH };
    M.hipY = H * 0.520; M.kneeY = H * 0.286; M.ankY = H * 0.043 + 0.07;
    M.neckY = H - headH + 0.045 * (H / 6.6); M.torso = M.neckY - M.hipY;
    M.shY = M.hipY + M.torso * 0.872;
    M.shW = 0.628 * (0.45 + 0.55 * k) * (H / 6.6) * (b.sh || 1);
    const arm = clamp(WS / 2 - M.shW - 0.02, 2.1, 3.6);
    M.up = arm * 0.395; M.fo = arm * 0.338; M.ha = arm * 0.267;
    M.hipW = 0.30 * (0.5 + 0.5 * k) * (H / 6.6);
    M.thigh = M.hipY - M.kneeY; M.shin = M.kneeY - M.ankY;
    M.kArm = k * (b.arm || 1); M.kLeg = k * (b.leg || 1); M.kWaist = k * (b.waist || 1); M.kChest = (0.4 + 0.6 * k) * (b.chest || 1);
    M.foot = (0.86 + (H - 6.5) * 0.11);
    M.headS = headH / 9.2;             // inch → ft scale of the sculpt
    M.headCY = H - headH * 0.5;        // eye line
    return M;
  }
  function bonePositions(M) {
    const t = f => M.hipY + M.torso * f; const P = {};
    P.hips = [0, M.hipY, 0]; P.spine = [0, t(0.16), 0]; P.chest = [-0.02, t(0.46), 0]; P.neck = [0.0, t(0.985), 0]; P.head = [0.07, M.headCY - 2.5 * M.headS, 0];
    [['R', 1], ['L', -1]].forEach(([n, s]) => {
      P['clav' + n] = [0.0, t(0.90), s * 0.12]; P['arm' + n] = [0, M.shY, s * M.shW]; P['fore' + n] = [0, M.shY - M.up, s * M.shW]; P['hand' + n] = [0, M.shY - M.up - M.fo, s * M.shW];
      const hy = M.shY - M.up - M.fo; P['f1' + n] = [0, hy - M.ha * 0.53, s * M.shW]; P['f2' + n] = [0, hy - M.ha * 0.76, s * M.shW]; P['th' + n] = [0.075, hy - M.ha * 0.12, s * M.shW];
      P['thigh' + n] = [0, M.hipY, s * M.hipW]; P['shin' + n] = [0, M.kneeY, s * M.hipW]; P['foot' + n] = [0, M.ankY, s * M.hipW]; P['toe' + n] = [M.foot * 0.56, 0.1, s * M.hipW];
      P['hem' + n] = [0, M.hipY - M.thigh * 0.18, s * M.hipW];
    });
    return P;
  }

  // ───────────────────────── limb & torso profiles (ft, 6'7" 215 lb athlete) ─────────────────────────
  // arm: s, front(biceps), back(triceps), outer, inner       s: 0 shoulder joint · 1 elbow · 2 wrist
  const ARM = [
    [-0.125, 0.02, 0.02, 0.02, 0.05], [-0.115, 0.085, 0.085, 0.070, 0.12], [-0.075, 0.150, 0.150, 0.128, 0.18], [0.0, 0.198, 0.196, 0.182, 0.19], [0.13, 0.212, 0.206, 0.210, 0.172], [0.27, 0.200, 0.195, 0.205, 0.156],
    [0.42, 0.188, 0.190, 0.168, 0.152], [0.56, 0.190, 0.185, 0.150, 0.150], [0.70, 0.174, 0.168, 0.140, 0.143], [0.86, 0.140, 0.146, 0.130, 0.132], [1.0, 0.118, 0.138, 0.130, 0.128],
    [1.12, 0.130, 0.124, 0.150, 0.138], [1.27, 0.136, 0.118, 0.156, 0.138], [1.45, 0.122, 0.106, 0.134, 0.120], [1.68, 0.094, 0.084, 0.104, 0.094], [1.88, 0.073, 0.068, 0.092, 0.084], [2.02, 0.066, 0.063, 0.094, 0.088]];
  // leg: s, front, back, outer, inner                         s: 0 hip · 1 knee · 2 ankle
  const LEG = [
    [-0.12, 0.27, 0.31, 0.27, 0.24], [0.0, 0.30, 0.335, 0.295, 0.265], [0.15, 0.312, 0.325, 0.300, 0.272], [0.34, 0.300, 0.288, 0.278, 0.252], [0.55, 0.268, 0.246, 0.242, 0.226], [0.74, 0.226, 0.200, 0.200, 0.204],
    [0.89, 0.196, 0.168, 0.172, 0.182], [1.0, 0.192, 0.155, 0.166, 0.168], [1.1, 0.160, 0.168, 0.158, 0.158], [1.25, 0.138, 0.212, 0.172, 0.172], [1.38, 0.130, 0.212, 0.168, 0.166], [1.56, 0.118, 0.166, 0.138, 0.134], [1.76, 0.104, 0.118, 0.108, 0.106], [1.93, 0.098, 0.108, 0.102, 0.102], [2.1, 0.10, 0.11, 0.10, 0.10]];
  // torso: t, side, front, back, x-offset
  const TORSO = [
    [-0.10, 0.50, 0.33, 0.42, -0.02], [0.02, 0.545, 0.365, 0.43, -0.02], [0.12, 0.54, 0.37, 0.39, -0.015], [0.22, 0.495, 0.362, 0.325, -0.005], [0.32, 0.465, 0.352, 0.305, 0.0], [0.44, 0.490, 0.372, 0.322, -0.005], [0.56, 0.545, 0.412, 0.365, -0.015],
    [0.68, 0.598, 0.448, 0.405, -0.025], [0.77, 0.622, 0.442, 0.412, -0.035], [0.845, 0.645, 0.392, 0.392, -0.04], [0.895, 0.620, 0.325, 0.345, -0.035], [0.932, 0.530, 0.262, 0.298, -0.02], [0.965, 0.380, 0.228, 0.262, -0.005], [1.00, 0.272, 0.206, 0.236, 0.01], [1.07, 0.218, 0.194, 0.214, 0.03], [1.18, 0.204, 0.192, 0.204, 0.055], [1.30, 0.19, 0.19, 0.19, 0.075]];

  // jersey coverage in torso parameter space (a = angle, 0 = front). returns 0..1
  function jerseyMask(t, a, tee) {
    const ca = Math.cos(a), sa = Math.abs(Math.sin(a)); const tb = _tb; table(TORSO, t, tb);
    const z = sa * tb[0], x = ca * (ca > 0 ? tb[1] : tb[2]);
    let m = 1;
    // neckline (round-V in front, shallow at the back)
    const drop = ca > 0 ? 0.855 : 0.945, half = 0.275;
    const nl = drop + (z / half) * (z / half) * (ca > 0 ? 0.095 : 0.02); // height (t) of neckline edge at this z
    if (z < half * 1.05) m = Math.min(m, 1 - sstep(nl - 0.006, nl + 0.006, t));
    if (tee) { const z2 = z / 0.30; const top = (ca > 0 ? 0.925 : 0.955) + z2 * z2 * 0.02; return z < 0.33 ? 1 - sstep(top - 0.006, top + 0.006, t) : (t > 1.0 ? 0 : 1); }
    // straps: outer edge; arm-hole goes down to the arm pit
    const pit = 0.655;
    if (t > pit) { const q = clamp((t - pit) / (0.93 - pit), 0, 1); const edge = lerp(0.64, 0.452, Math.pow(q, 0.42)); m = Math.min(m, 1 - sstep(edge - 0.012, edge + 0.012, z)); }
    if (t > 0.945) m = 0;
    return m;
  }
  const _tb = [0, 0, 0, 0];

  function sup(c, p) { return c < 0 ? -Math.pow(-c, p) : Math.pow(c, p); }

  // ───────────────────────── body geometry ─────────────────────────
  function buildBody(spec, Q) {
    const M = metrics(spec), BP = bonePositions(M); const b = spec.body || {};
    const hs = M.H / 6.6; const o4 = [0, 0, 0, 0, 0];
    const skin = bodySkin(spec.skin);
    const white = lin('#e9ebee'), black = lin('#15171c');
    const limb = new Geo();
    // ── arms + hands
    [['R', 1], ['L', -1]].forEach(([n, s]) => {
      const sleeve = spec.sleeve && (spec.sleeve === 'B' || spec.sleeve === n) ? lin(spec.sleeveC || '#111318') : null;
      const wrist = spec.wrist && (spec.wrist === 'B' || spec.wrist === n) ? white : null;
      const band = spec.armband && (spec.armband === 'B' || spec.armband === n) ? black : null;
      const tee = spec.tee ? lin(spec.tee) : null;
      const clv = BI['clav' + n], ar = BI['arm' + n], fo = BI['fore' + n], ha = BI['hand' + n];
      const rows = Q.armR, cols = Q.armC;
      limb.grid(rows, cols, (i, j, v, u, out) => {
        const q = v; const st = -0.125 + 2.145 * (q < 0.14 ? q * 0.72 : 0.1008 + (q - 0.14) * (0.8992 / 0.86));
        table(ARM, st, o4); const a = u * 2 * PI, ca = Math.cos(a), sa = Math.sin(a) * s; // a: 0 front → outer
        const kk = M.kArm * lerp(1, 0.92, sstep(1.4, 2, st)) * hs ** 0.35; let rf = o4[0], rb = o4[1], ro = o4[2], ri = o4[3];
        const side = sa * s > 0 ? ro : ri; let rx = ca > 0 ? rf : rb; let rad = 1;
        if (sleeve && st > 0.30 && st < 1.9) rad += 0.03; if (band && st > 0.42 && st < 0.62) rad += 0.05; if (wrist && st > 1.78 && st < 1.97) rad += 0.16; if (tee && st < 0.60) rad += 0.10 + 0.10 * Math.max(0, st);
        out.x = sup(ca, 0.94) * rx * kk * rad + 0.012; out.z = s * M.shW + sup(sa, 0.94) * side * kk * rad;
        out.y = st < 1 ? M.shY - st * M.up : M.shY - M.up - (st - 1) * M.fo;
        // colour + soft occlusion
        let c = skin; const inner = sa * s < 0 ? -sa * s : 0; let ao = 1 - 0.34 * inner * (1 - sstep(0.1, 0.7, st)); ao *= 1 - 0.10 * (1 - Math.abs(ca)) * sstep(0.2, 0.5, st) * (1 - sstep(0.7, 0.95, st));
        if (Math.abs(st - 1) < 0.10 && ca < -0.5) ao *= 0.86;
        if (sleeve && st > 0.30 && st < 1.9) c = sleeve; else if (band && st > 0.42 && st < 0.62) c = band; else if (wrist && st > 1.78 && st < 1.97) c = wrist; if (tee && st < 0.60) c = tee;
        out.r = c[0] * ao; out.g = c[1] * ao; out.b = c[2] * ao; out.u = (s > 0 ? 0 : 0.25) + u * 0.25; out.v = q;
        if (st < 0.0) { const w = 0.45 * (1 - sstep(-0.125, 0.0, st)); out.w = [ar, 1 - w, clv, w]; }
        else if (st < 1.16 && st > 0.84) { const w = sstep(0.84, 1.16, st); out.w = [ar, 1 - w, fo, w]; }
        else if (st >= 1.16) { const w = sstep(1.86, 2.02, st); out.w = [fo, 1 - w, ha, w]; } else out.w = [ar, 1];
      }, { flip: s < 0 });
      // palm
      const hy = M.shY - M.up - M.fo, hz = s * M.shW, kh = (M.ha / 0.74) * 0.98; const pr = 6, pc = 10;
      const PALM = [[0, 0.088, 0.060], [0.2, 0.108, 0.064], [0.5, 0.150, 0.068], [0.8, 0.166, 0.062], [1.0, 0.160, 0.050], [1.1, 0.12, 0.03]];
      limb.grid(pr + 1, pc, (i, j, v, u, out) => {
        const t2 = [0, 0]; table(PALM, v * 1.1, t2); const a = u * 2 * PI;
        out.x = Math.cos(a) * t2[0] * kh + 0.012; out.z = hz + Math.sin(a) * s * t2[1] * kh; out.y = hy + 0.01 - v * 1.1 * M.ha * 0.53;
        const pal = -Math.sin(a) > 0.2 ? 1.16 : 1; out.r = skin[0] * pal; out.g = skin[1] * pal; out.b = skin[2] * pal; out.u = 0.02; out.v = 0.98;
        const w = 1 - sstep(0, 0.25, v); out.w = [ha, 1 - w * 0.5, fo, w * 0.5];
      }, { flip: s < 0 });
      // fingers
      const FX = [[0.112, 0.335, 0.034], [0.038, 0.37, 0.036], [-0.036, 0.348, 0.034], [-0.104, 0.275, 0.030]];
      FX.forEach(([fx, fl, fr]) => {
        limb.grid(6, 6, (i, j, v, u, out) => {
          const a = u * 2 * PI, r = (i === 5 ? 0.012 : i === 4 ? fr * 0.82 : fr * (1 - v * 0.14)) * kh; const sp = 1 + v * 0.10;
          out.x = fx * sp * kh + 0.012 + Math.cos(a) * r; out.z = hz + Math.sin(a) * s * r; out.y = hy - M.ha * 0.50 - v * fl * kh * 1.0;
          const sh = 1 - 0.18 * sstep(0.1, 0, v); out.r = skin[0] * sh; out.g = skin[1] * sh; out.b = skin[2] * sh; out.u = 0.02; out.v = 0.98;
          const w = sstep(0.34, 0.6, v); out.w = [BI['f1' + n], 1 - w, BI['f2' + n], w];
        }, { flip: s < 0 });
      });
      // thumb
      limb.grid(6, 6, (i, j, v, u, out) => {
        const a = u * 2 * PI, r = (i === 5 ? 0.014 : lerp(0.058, 0.036, v)) * kh; const cx = lerp(0.055, 0.235, v) * kh, cy = -lerp(0.06, 0.30, v) * kh;
        out.x = cx + 0.012 + Math.cos(a) * r * 0.8; out.y = hy + cy + Math.cos(a) * r * 0.6; out.z = hz + Math.sin(a) * s * r - s * 0.02 * kh;
        out.r = skin[0]; out.g = skin[1]; out.b = skin[2]; out.u = 0.02; out.v = 0.98; const w = sstep(0.0, 0.3, v); out.w = [BI['th' + n], w, ha, 1 - w];
      }, { flip: s < 0 });
    });
    // ── legs (sock + optional tights painted in vertex colour)
    const sockC = lin(spec.sock || '#eceef1');
    [['R', 1], ['L', -1]].forEach(([n, s]) => {
      const th = BI['thigh' + n], sh = BI['shin' + n], ft = BI['foot' + n];
      const tight = spec.tights && (spec.tights === 'B' || spec.tights === n) ? lin(spec.tightsC || '#111318') : null;
      const pad = spec.kneepad && (spec.kneepad === 'B' || spec.kneepad === n) ? lin('#14161b') : null;
      limb.grid(Q.legR, Q.legC, (i, j, v, u, out) => {
        const st = lerp(-0.12, 2.1, v); table(LEG, st, o4); const a = u * 2 * PI, ca = Math.cos(a), sa = Math.sin(a) * s;
        const kk = M.kLeg * lerp(1, 0.95, sstep(1.5, 2, st)) * hs ** 0.35; const side = sa * s > 0 ? o4[2] : o4[3]; let rad = 1; const sockT = spec.sockT || 1.50;
        const sock = st > sockT; const pant = spec.pants ? lin(spec.pants) : null; if (sock) rad += 0.10 + 0.05 * sstep(sockT + 0.05, sockT, st); if (tight && st < 1.62) rad += 0.02; rad *= lerp(0.70, 1, sstep(0.36, 0.60, st)); if (pad && st > 0.8 && st < 1.2) rad += 0.07;
        out.x = sup(ca, 0.95) * (ca > 0 ? o4[0] : o4[1]) * kk * rad; out.z = s * M.hipW + sup(sa, 0.95) * side * kk * rad;
        out.y = st < 1 ? M.hipY - st * M.thigh : M.kneeY - (st - 1) * M.shin;
        let c = skin; let ao = 1 - 0.30 * (sa * s < 0 ? -sa * s : 0) * (1 - sstep(0.5, 1.0, st)); ao *= 1 - 0.35 * (1 - sstep(0.45, 0.78, st)); if (Math.abs(st - 1) < 0.09 && ca > 0.4) ao *= 0.9;
        if (sock) c = sockC; else if (pad && st > 0.8 && st < 1.2) c = pad; else if (tight && st < 1.62) c = tight;
        if (pant && st < 1.97) c = pant; out.r = c[0] * ao; out.g = c[1] * ao; out.b = c[2] * ao; out.u = (s > 0 ? 0.5 : 0.75) + u * 0.25; out.v = v;
        if (st > 0.8 && st < 1.2) { const w = sstep(0.8, 1.2, st); out.w = [th, 1 - w, sh, w]; } else if (st >= 1.2) { const w = sstep(1.9, 2.1, st) * 0.6; out.w = [sh, 1 - w, ft, w]; }
        else if (st < 0.1) { const w = 0.5 * (1 - sstep(-0.12, 0.1, st)); out.w = [th, 1 - w, BI.hips, w]; } else out.w = [th, 1];
      }, { flip: s < 0 });
    });

    // ── torso (skin + jersey in one skin-tight atlas, jersey pushed outwards)
    const torso = new Geo();
    torso.grid(Q.torR, Q.torC, (i, j, v, u, out) => {
      const t = lerp(-0.10, 1.30, v); table(TORSO, t, o4); const a = PI / 2 - u * 2 * PI, ca = Math.cos(a), sa = Math.sin(a);
      const up = sstep(0.55, 0.8, t), lo = 1 - sstep(0.5, 0.7, t), nk = sstep(0.93, 1.02, t);
      const neckK = (0.35 + 0.65 * M.k) * (b.neck || 1);
      let ks = lerp(lerp(M.kChest, M.kWaist, lo), neckK, nk), kd = lerp(lerp(M.kChest * (0.5 + 0.5 * M.k), M.kWaist, lo), neckK, nk);
      const wide = lerp(1, M.shW / 0.606 / Math.max(0.8, M.kChest), up * (1 - nk)); const jm = jerseyMask(t, a, spec.tee);
      let belly = (b.belly || 0) * Math.exp(-Math.pow((t - 0.30) / 0.20, 2)) * (ca > 0 ? ca : 0);
      const loose = jm * (0.026 + 0.060 * sstep(0.72, 0.42, t) * sstep(0.20, 0.36, t) + 0.016 * Math.sin(a * 7 + t * 22) * sstep(0.7, 0.35, t) * sstep(0.22, 0.34, t)) - 0.03 * sstep(0.24, 0.16, t);
      const pec = 0.030 * Math.exp(-Math.pow((t - 0.72) / 0.07, 2)) * Math.exp(-Math.pow((Math.abs(a) - 0.55) / 0.35, 2)) * M.k;
      const rs = (o4[0] * ks * wide + loose) * hs ** 0.5, rx = ((ca > 0 ? o4[1] + pec + belly : o4[2]) * kd + loose) * hs ** 0.5;
      out.x = sup(ca, 0.86) * rx + o4[3]; out.z = sup(sa, 0.90) * rs; out.y = t <= 1 ? M.hipY + M.torso * t : M.neckY + (t - 1) / 0.30 * Math.min(0.30 * M.torso, 0.44 * (M.H / 6.6)); out.r = out.g = out.b = 1; out.u = u; out.v = v;
      if (t < 0.34) { const w = sstep(0.02, 0.34, t); out.w = [BI.hips, 1 - w, BI.spine, w]; } else if (t < 0.66) { const w = sstep(0.34, 0.66, t); out.w = [BI.spine, 1 - w, BI.chest, w]; }
      else if (t < 0.93) { const sd = clamp((Math.abs(out.z) / (M.shW) - 0.55) / 0.5, 0, 1) * sstep(0.70, 0.84, t) * 0.55; out.w = [BI.chest, 1 - sd, out.z > 0 ? BI.clavR : BI.clavL, sd]; }
      else if (t < 1.1) { const w = sstep(0.93, 1.1, t); out.w = [BI.chest, 1 - w, BI.neck, w]; } else { const w = sstep(1.1, 1.3, t) * 0.7; out.w = [BI.neck, 1 - w, BI.head, w]; }
    }, { flip: false });

    // ── shorts: pelvis + two loose legs
    const sh = new Geo();
    const SL = 0.70 * (spec.shortLen || 1);
    const kkL = M.kLeg * hs ** 0.35, stC = 0.27; const flare = st => 0.110 * sstep(-0.02, 0.28, st) + 0.105 * clamp((st - 0.08) / (SL - 0.08), 0, 1);
    const pa = [0, 0, 0, 0, 0], tC = -stC * M.thigh / M.torso; table(LEG, stC, pa); const fC = flare(stC), rF = pa[0] * kkL + fC, rB = pa[1] * kkL + fC, rO = pa[2] * kkL + fC * 1.05;
    sh.grid(11, Q.shC, (i, j, v, u, out) => { // waistband → seat: one continuous panel whose lower edge lies exactly on the two legs
      const t = lerp(0.262, tC, v); table(TORSO, Math.max(t, -0.06), o4); const a = PI / 2 - u * 2 * PI, ca = Math.cos(a), sa = Math.sin(a);
      const off = 0.045 + 0.045 * sstep(0, 0.22, v); const bl = (b.belly || 0) * 0.7 * (ca > 0 ? ca : 0) * (1 - v); const x1 = (sup(ca, 0.86) * ((ca > 0 ? o4[1] + bl : o4[2]) * M.kWaist + off) + o4[3]) * hs ** 0.5, z1 = sup(sa, 0.9) * (o4[0] * M.kWaist + off) * (hs ** 0.5);
      const A = Math.min(Math.abs(a), Math.abs(Math.abs(a) - PI)), A1 = 0.55, rx = ca >= 0 ? rF : rB, sg = sa >= 0 ? 1 : -1; let x2, z2; if (A < A1) { x2 = rx; z2 = sg * M.hipW * A / A1; } else { const ps = (A - A1) / (PI / 2 - A1) * PI / 2; x2 = rx * Math.cos(ps); z2 = sg * (M.hipW + rO * Math.sin(ps)); } if (ca < 0) x2 = -x2;
      const w = sstep(0.22, 1, v); out.x = lerp(x1, x2, w); out.z = lerp(z1, z2, w); out.y = M.hipY + M.torso * t; out.r = out.g = out.b = 1 - 0.16 * Math.exp(-Math.pow(out.z / 0.06, 2)) * sstep(0.45, 1, v); out.u = u * 0.5; out.v = 1 - v * 0.5;
      const wt = 0.55 * sstep(0.35, 1, v) * sstep(0.0, 0.2, Math.abs(out.z)); out.w = [BI.hips, 1 - wt, out.z > 0 ? BI.thighR : BI.thighL, wt];
    }, { flip: true });
    [['R', 1], ['L', -1]].forEach(([n, s]) => {
      const th = BI['thigh' + n], hm = BI['hem' + n];
      sh.grid(10, Q.shC, (i, j, v, u, out) => {
        const a = s * PI / 2 - u * 2 * PI, ca = Math.cos(a), sa = Math.sin(a); const st = lerp(0.04, SL, v); table(LEG, st, o4);
        const fold = (0.020 * Math.sin(a * 5 + 1.3 * s) + 0.012 * Math.sin(a * 9 + 0.4)) * sstep(0.3, 1, v); const fl = flare(st) + fold; const sz = sa * s; const tuck = 1 - 0.16 * sstep(stC - 0.01, stC - 0.14, st);
        const out1 = ((sz > 0 ? o4[2] : o4[3]) * kkL + fl * (sz > 0 ? 1.05 : 0.45)) * tuck;
        out.x = ca * ((ca > 0 ? o4[0] : o4[1]) * kkL + fl) * tuck; out.z = s * M.hipW + sa * out1; out.y = M.hipY - st * M.thigh;
        const ao = 1 - 0.26 * (sz < 0 ? -sz : 0) * (1 - 0.4 * v); out.r = out.g = out.b = ao; out.u = 0.5 + u * 0.5; out.v = 1 - v;
        const hw = sstep(0.35, 1, v) * 0.85; const hp = 0.35 * (1 - sstep(0.1, 0.42, v)); out.w = [th, (1 - hw) * (1 - hp), hm, hw, BI.hips, (1 - hw) * hp];
      }, { flip: true });
      // inner lining closes the hem so you never look into an empty tube
      sh.grid(2, Q.shC, (i, j, v, u, out) => {
        const a = PI / 2 - u * 2 * PI, ca = Math.cos(a), sa = Math.sin(a); table(LEG, SL, o4); const kk = M.kLeg * hs ** 0.35; const fl = lerp(flare(SL) - 0.005, 0.0, v); const sz = sa * s;
        out.x = ca * ((ca > 0 ? o4[0] : o4[1]) * kk + fl); out.z = s * M.hipW + sa * ((sz > 0 ? o4[2] : o4[3]) * kk + fl * (sz > 0 ? 1.05 : 0.45)); out.y = M.hipY - (SL - v * 0.16) * M.thigh;
        out.r = out.g = out.b = 0.20; out.u = 0.6; out.v = 0.5; out.w = [th, 0.15, hm, 0.85];
      }, { flip: true });
    });

    // ── sneakers
    const shoe = new Geo(); const cU = lin(spec.shoe || '#f2f3f5'), cA = lin(spec.shoe2 || '#c8102e'), cS = lin(spec.sole || '#f4f4f2'), cO = scaleA(lin(spec.shoe2 || '#2a2d33'), 0.8);
    const FL = M.foot * 1.16, hb = -0.30 * FL;
    [['R', 1], ['L', -1]].forEach(([n, s]) => {
      const ft = BI['foot' + n], to = BI['toe' + n], z0 = s * M.hipW;
      const outl = (q, a) => { // foot outline half widths along x (q 0 heel..1 toe)
        const hw = [0]; table([[0, 0.0], [0.03, 0.085], [0.12, 0.125], [0.3, 0.128], [0.5, 0.145], [0.72, 0.172], [0.88, 0.148], [0.96, 0.095], [1.0, 0.0]], q, hw); return hw[0] * (FL / 1.06) * (a > 0 ? 1.03 : 0.97);
      };
      const wgt = (x) => { const w = sstep(0.50, 0.66, (x - hb) / FL); return w > 0 ? [ft, 1 - w, to, w] : [ft, 1]; };
      // midsole + outsole
      const LY = [0.0, 0.012, 0.055, 0.105, 0.125], LX = [0.97, 1.0, 1.03, 1.015, 0.96];
      shoe.grid(5, 22, (i, j, v, u, out) => {
        const a = u * 2 * PI; const q = 0.5 - 0.5 * Math.cos(a); const sg = Math.sin(a) >= 0 ? 1 : -1; const k2 = LX[i]; const spring = 0.05 * sstep(0.72, 1, q) + 0.015 * sstep(0.12, 0, q);
        out.x = hb + FL * (0.5 + (q - 0.5) * (1 + (k2 - 1) * 0.4)); out.z = z0 + sg * outl(q, sg * s) * k2; out.y = LY[i] + spring; const c = i < 2 ? cO : cS; const sh2 = i === 0 ? 0.5 : 1; out.r = c[0] * sh2; out.g = c[1] * sh2; out.b = c[2] * sh2; out.w = wgt(out.x);
      }, { flip: false });
      // upper (sections along the foot)
      shoe.grid(Q.shoeR || 20, Q.shoeC || 20, (i, j, v, u, out) => {
        const q = v; const a = lerp(-0.14, PI + 0.14, u); const hh = [0]; table([[0, 0.22], [0.06, 0.37], [0.16, 0.43], [0.30, 0.41], [0.42, 0.335], [0.55, 0.255], [0.72, 0.190], [0.88, 0.150], [0.96, 0.11], [1, 0.0]], q, hh);
        const w = outl(q, 1) * 0.985; const ca = Math.cos(a), sa = Math.sin(a); const top = hh[0] * (FL / 1.06); const nar = lerp(1, 0.60, sstep(0.30, 1, sa) * (1 - sstep(0.52, 0.80, q)));
        out.x = hb + FL * q; out.z = z0 + sup(ca, 0.62) * w * nar; out.y = 0.10 + Math.max(-0.02, sup(Math.max(sa, -0.06), 0.78) * top) + 0.05 * sstep(0.72, 1, q);
        let c = cU; const h01 = clamp(sa, 0, 1); if (q < 0.20) c = cA; else if (q < 0.27) c = mixA(cU, cA, 0.35); else if (q > 0.30 && q < 0.60 && h01 < 0.62) c = mixA(cU, cA, 0.16);
        if (h01 > 0.90 && q > 0.34 && q < 0.68) c = (Math.floor(q * 46) % 2) ? mixA(cU, black, 0.42) : mixA(cU, white, 0.25); if (q > 0.88) c = mixA(cU, black, 0.12);
        const ao = lerp(0.70, 1, sstep(-0.06, 0.45, sa)); out.r = c[0] * ao; out.g = c[1] * ao; out.b = c[2] * ao; out.w = wgt(out.x);
      }, { flip: true, wrap: false });
      // collar
      shoe.grid(4, 12, (i, j, v, u, out) => {
        const a = u * 2 * PI; const rr = lerp(0.158, 0.140, v) * (FL / 1.06) * (i === 3 ? 0.86 : 1); out.x = -0.01 + Math.cos(a) * rr * 1.14; out.z = z0 + Math.sin(a) * s * rr * 0.90; out.y = lerp(0.40, 0.555 + 0.035 * Math.cos(a), v) * (FL / 1.06); const c = i === 3 ? scaleA(cU, 0.35) : i === 2 ? mixA(cU, cA, 0.55) : cU; out.r = c[0]; out.g = c[1]; out.b = c[2]; out.w = [ft, 0.8, BI['shin' + n], 0.2];
      }, { flip: s > 0 });
    });
    return { M, BP, limb: limb.build(true), torso: torso.build(true), shorts: sh.build(true), shoes: shoe.build(true) };
  }

  global.H3_CORE = { THREE, PI, DEG, clamp, lerp, sstep, rng32, hashStr, vnoise, hsh, table, lin, mixA, scaleA, luma, bodySkin, Geo, BN, BI, PARENT, metrics, bonePositions, jerseyMask, buildBody, TORSO, sup };
})(typeof window !== 'undefined' ? window : globalThis);
/* ── head: distance-field sculpt + GPU skin painter + hair ── */
(function (global) {
  'use strict';
  const C = global.H3_CORE; if (!C) return;
  const { THREE, PI, DEG, clamp, lerp, sstep, rng32, vnoise, lin, mixA, scaleA, Geo } = C;

  const FD = { w: 1, cw: 1, len: 1, jw: 1, jd: 0, ch: 1, cl: 0, cx: 0, c2: 1, ck: 1, cf: 0, br: 1, fh: 0, nw: 1, nl: 1, nb: 1, np: 1, lp: 1, mw: 1, es: 1, ez: 0, et: 0, el: 0, ear: 1 };
  const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
  const smax = (a, b, k) => -smin(-a, -b, k);
  const ell = (x, y, z, rx, ry, rz) => { const a = x / rx, b = y / ry, c = z / rz; const k0 = Math.sqrt(a * a + b * b + c * c); if (k0 < 1e-3) return -Math.min(rx, ry, rz); const a2 = a / rx, b2 = b / ry, c2 = c / rz; return k0 * (k0 - 1) / Math.sqrt(a2 * a2 + b2 * b2 + c2 * c2); };
  const cap = (x, y, z, ax, ay, az, bx, by, bz, ra, rb) => { const px = x - ax, py = y - ay, pz = z - az, dx = bx - ax, dy = by - ay, dz = bz - az; const h = clamp((px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz), 0, 1); const qx = px - dx * h, qy = py - dy * h, qz = pz - dz * h; return Math.sqrt(qx * qx + qy * qy + qz * qz) - (ra + (rb - ra) * h); };
  const EYE_Z = 1.27, MOUTH_Y = -2.54;

  function mkSDF(f) {
    const F = Object.assign({}, FD, f || {}); F.cf += 0.22; const ez = EYE_Z + F.ez; const nl = F.nl, np = (F.np - 1) * 0.55;
    const s = function (x, y, z) {
      z = z < 0 ? -z : z; const yl = y < 0 ? y / F.len : y;
      let d = ell(x + 0.38, yl - 1.18, z, 3.70, 3.42, 2.98 * F.cw);
      d = smin(d, ell(x - 1.22 - F.fh * 0.12, yl - 1.42 - F.fh * 0.25, z, 2.44, 2.32, 2.46 * F.w), 0.8);
      d = smin(d, ell(x - 1.22, yl + 1.35, z, 2.14, 2.55, (2.36 + F.cf * 0.40) * F.w), 0.8);
      d = smin(d, ell(x - 1.00, yl + 2.92, z, 2.10, 1.42 + F.jd * 0.22, (1.92 + F.cf * 0.34) * F.jw), 0.8);
      d = smin(d, ell(x - 0.00, yl + 2.35 + F.jd * 0.15, z - 1.28 * F.jw, 1.15, 1.30 + F.jd * 0.2, 0.92), 0.75);
      d = smin(d, ell(x - 2.50 - F.cx, yl + 3.84 + F.cl, z, 0.92 * F.ch, 0.76 * F.ch, 1.12 * F.c2), 0.95);
      if (F.cf > 0) d = smin(d, ell(x - 1.95, yl + 1.95, z - 1.45 * F.w, 1.0, 1.0, 0.72 + F.cf * 0.25), 0.7);
      d = smin(d, ell(x - 1.95, yl + 0.95, z - 1.66 * F.w, 0.98 * F.ck, 0.74 * F.ck, 0.80 * F.ck), 0.95);
      d = smin(d, ell(x - 3.05, yl - 0.74, z - 1.02, 0.62 * F.br, 0.34 * F.br, 1.05), 0.42);
      d = smax(d, -ell(x - 3.92, yl - 0.08, z - ez, 0.86, 0.46 * F.es, 0.80 * F.es), 0.52);
      d = smin(d, Math.sqrt((x - 2.79) * (x - 2.79) + (yl + 0.02) * (yl + 0.02) + (z - ez) * (z - ez)) - 0.565 * (0.6 + 0.4 * F.es), 0.10);
      // nose
      d = smin(d, cap(x, yl, z, 3.28, 0.44, 0, 4.08 + np, -1.10 * nl, 0, 0.22 * F.nb, 0.33 * (0.6 + 0.4 * F.nw)), 0.36);
      d = smin(d, ell(x - 4.10 - np, yl + 1.28 * nl, z, 0.46, 0.40, 0.46 * (0.55 + 0.45 * F.nw)), 0.30);
      d = smin(d, ell(x - 3.52 - np * 0.5, yl + 1.42 * nl, z - 0.44 * F.nw, 0.56, 0.38, 0.36 * F.nw), 0.34);
      d = smax(d, -ell(x - 3.80 - np * 0.6, yl + 1.84 * nl, z - 0.27 * F.nw, 0.30, 0.15, 0.13 * F.nw), 0.12);
      // mouth
      d = smin(d, ell(x - 2.72, yl - MOUTH_Y - 0.02, z, 0.94, 0.98, 1.40 * F.mw), 0.6);
      d = smin(d, ell(x - 3.52, yl - MOUTH_Y - 0.19, z, 0.32 * (0.6 + 0.4 * F.lp), 0.20 * F.lp, 0.90 * F.mw), 0.13);
      d = smin(d, ell(x - 3.46, yl - MOUTH_Y + 0.22, z, 0.34 * (0.6 + 0.4 * F.lp), 0.24 * F.lp, 0.78 * F.mw), 0.13);
      d = smax(d, -cap(x, yl, z, 3.98, MOUTH_Y, 0, 3.46, MOUTH_Y - 0.03, 1.0 * F.mw, 0.115, 0.07), 0.09);
      return d;
    };
    s.F = F; return s;
  }
  const OX = 0.25, OY = -0.35;
  function mkSculpt(f) {
    const sdf = mkSDF(f), F = sdf.F; const oy = OY;
    const hit = (dx, dy, dz) => { // march inwards
      let r = 6.6; for (let i = 0; i < 42; i++) { const d = sdf(OX + dx * r, oy + dy * r, dz * r); if (d < 0.006) break; r -= Math.max(0.006, d * 0.86); if (r < 0.5) break; } return r;
    };
    return { sdf, F, hit, oy };
  }
  const dirOf = (th, ph) => { const s = Math.sin(ph); return [Math.cos(th) * s, Math.cos(ph), Math.sin(th) * s]; };

  // ── hairline: height (inch above eye line) at every 15° from the front (0) to the back (180)
  const HAIRLINES = {
    std: [2.72, 2.72, 2.66, 2.30, 1.35, -0.55, -0.95, 1.10, 0.50, -1.70, -2.60, -2.85, -2.90],
    round: [2.62, 2.58, 2.42, 1.95, 1.05, -0.55, -0.95, 1.05, 0.45, -1.70, -2.60, -2.85, -2.90],
    high: [3.05, 3.08, 3.08, 2.75, 1.65, -0.45, -0.90, 1.15, 0.55, -1.65, -2.55, -2.80, -2.85],
    recede: [3.15, 3.30, 3.62, 3.35, 2.05, -0.35, -0.85, 1.20, 0.60, -1.60, -2.50, -2.80, -2.85],
    soft: [2.60, 2.66, 2.74, 2.45, 1.55, -0.45, -1.05, 1.05, 0.40, -1.75, -2.70, -2.95, -3.00]
  };
  function hairlineAt(hl, thDeg) { const q = clamp(thDeg / 15, 0, 11.999), i = Math.floor(q); let t = q - i; t = t * t * (3 - 2 * t); return hl[i] + (hl[i + 1] - hl[i]) * t; }

  // ── hair style table → geometry + paint parameters
  // paint: d density, ft/fb fade top / bottom height on the sides, pat pattern (0 plain,1 waves,2 curls,3 straight,4 cornrows), thick[mm-ish inches]
  const STYLES = {
    bald: { paint: { d: 0.10, ft: 3, fb: -1, pat: 0 }, th: 0 },
    buzz: { paint: { d: 0.86, ft: 0.9, fb: -1.4, pat: 0 }, th: 0.05 },
    caesar: { paint: { d: 1.0, ft: 1.0, fb: -1.2, pat: 1 }, th: 0.09 },
    waves: { paint: { d: 1.0, ft: 1.5, fb: -0.7, pat: 1 }, th: 0.10 },
    fade: { paint: { d: 1.0, ft: 2.2, fb: 0.2, pat: 2 }, th: 0.20 },
    short: { paint: { d: 1.0, ft: 1.3, fb: -1.0, pat: 2 }, th: 0.24 },
    curls: { paint: { d: 1.0, ft: 2.0, fb: 0.1, pat: 2 }, th: 0.10, shell: { top: 0.62, side: 0.12, back: 0.22, nz: 0.34, f: 1.7, cut: 1.9 }, coil: 1, locks: { n: 250, len: [0.55, 1.0], r: 0.185, curl: 1, lift: 0.8, cut: 1.8 } },
    curlsLong: { paint: { d: 1.0, ft: 1.2, fb: -1.0, pat: 2 }, th: 0.10, shell: { top: 1.0, side: 0.42, back: 0.60, nz: 0.42, f: 1.4, cut: 0.6 }, coil: 1, locks: { n: 300, len: [0.9, 1.7], r: 0.20, curl: 1.1, lift: 0.7, cut: 0.4, grav: 0.25 } },
    afro: { paint: { d: 1.0, ft: 1.0, fb: -1.2, pat: 2 }, th: 0.10, shell: { top: 1.30, side: 0.85, back: 1.1, nz: 0.22, f: 1.5, cut: -0.4, round: 1, fuzz: 1, rim: 1.25 } },
    afroBig: { paint: { d: 1.0, ft: 1.0, fb: -1.2, pat: 2 }, th: 0.10, shell: { top: 2.35, side: 1.85, back: 2.1, nz: 0.26, f: 1.1, cut: -0.6, round: 1, fuzz: 1, rim: 2.0 } },
    afroFade: { paint: { d: 1.0, ft: 2.2, fb: 0.1, pat: 2 }, th: 0.10, shell: { top: 0.90, side: 0.12, back: 0.3, nz: 0.20, f: 1.7, cut: 1.7, fuzz: 1, rim: 0.9 } },
    hightop: { paint: { d: 1.0, ft: 2.2, fb: 0.2, pat: 2 }, th: 0.10, shell: { top: 1.20, side: 0.10, back: 0.25, nz: 0.14, f: 1.8, cut: 1.8, flat: 5.55, fuzz: 1, rim: 0.6 } },
    twists: { paint: { d: 1.0, ft: 2.0, fb: 0.0, pat: 2 }, th: 0.10, shell: { top: 0.36, side: 0.08, back: 0.16, nz: 0.12, f: 2, cut: 1.9 }, coil: 1, locks: { n: 300, len: [0.45, 0.85], r: 0.205, curl: 0.30, lift: 0.85, cut: 1.7, blunt: 1, lean: 1 } },
    twistsLong: { paint: { d: 1.0, ft: 1.7, fb: -0.3, pat: 2 }, th: 0.10, shell: { top: 0.42, side: 0.10, back: 0.20, nz: 0.12, f: 2, cut: 1.5 }, coil: 1, locks: { n: 210, len: [1.3, 2.3], r: 0.20, curl: 0.25, lift: 0.6, cut: 1.3, grav: 0.85, blunt: 1, lean: 1 } },
    dreads: { paint: { d: 1.0, ft: 0.8, fb: -1.0, pat: 2 }, th: 0.12, shell: { top: 0.40, side: 0.22, back: 0.30, nz: 0.1, f: 2, cut: 0.2 }, locks: { n: 120, len: [3.6, 5.6], r: 0.175, curl: 0.10, lift: 0.45, cut: 0.4, grav: 1.5, blunt: 1, back: 0.8 } },
    dreadsTied: { paint: { d: 1.0, ft: 0.6, fb: -1.2, pat: 4 }, th: 0.16, shell: { top: 0.26, side: 0.16, back: 0.24, nz: 0.06, f: 2, cut: 0.0 }, tails: { n: 34, len: [3.0, 5.2], r: 0.18 } },
    rows: { paint: { d: 1.0, ft: 0.4, fb: -1.6, pat: 4 }, th: 0.16, ridges: 1 },
    rowsTail: { paint: { d: 1.0, ft: 0.4, fb: -1.6, pat: 4 }, th: 0.16, ridges: 1, tails: { n: 16, len: [2.4, 4.0], r: 0.17 } },
    crew: { paint: { d: 1.0, ft: 1.8, fb: -0.9, pat: 3 }, th: 0.06, shell: { top: 0.34, side: 0.05, back: 0.12, nz: 0.10, f: 2.6, cut: 0.9, quiff: 0.12, comb: 'fwd', rg: 0.10 } },
    side: { paint: { d: 1.0, ft: 1.4, fb: -1.2, pat: 3 }, th: 0.06, shell: { top: 0.62, side: 0.10, back: 0.24, nz: 0.10, f: 1.6, cut: 1.0, quiff: 0.42, comb: 'side', rg: 0.24 }, locks: { n: 34, len: [1.3, 2.0], r: 0.22, comb: 'side', lift: 0.30, cut: 2.6, taper: 1, flat: 0.30 } },
    messy: { paint: { d: 1.0, ft: 1.0, fb: -1.4, pat: 3 }, th: 0.06, shell: { top: 0.78, side: 0.22, back: 0.38, nz: 0.22, f: 1.5, cut: 0.4, quiff: 0.30, comb: 'messy', rg: 0.34 }, locks: { n: 70, len: [1.0, 1.9], r: 0.20, comb: 'messy', lift: 0.45, cut: 1.6, taper: 1, curl: 0.30, flat: 0.34 } },
    wavy: { paint: { d: 1.0, ft: 0.4, fb: -1.6, pat: 3 }, th: 0.06, shell: { top: 0.85, side: 0.42, back: 0.62, nz: 0.20, f: 1.2, cut: -0.5, quiff: 0.35, comb: 'back', rg: 0.34, wave: 1 }, locks: { n: 60, len: [1.4, 2.4], r: 0.22, comb: 'back', lift: 0.30, cut: -0.2, taper: 1, curl: 0.5, grav: 0.4, flat: 0.34 } },
    slick: { paint: { d: 1.0, ft: 0.4, fb: -1.6, pat: 3 }, th: 0.06, shell: { top: 0.50, side: 0.18, back: 0.30, nz: 0.05, f: 1.4, cut: -0.4, quiff: 0.30, comb: 'back', rg: 0.20 } },
    bun: { paint: { d: 1.0, ft: 0.0, fb: -1.8, pat: 3 }, th: 0.06, shell: { top: 0.34, side: 0.20, back: 0.26, nz: 0.05, f: 1.4, cut: -0.8, comb: 'back', rg: 0.16 }, bun: 1 },
    long: { paint: { d: 1.0, ft: 0.2, fb: -2.2, pat: 3 }, th: 0.06, shell: { top: 0.50, side: 0.46, back: 0.60, nz: 0.06, f: 1.3, cut: -1.4, comb: 'back', rg: 0.16 }, locks: { n: 130, len: [5.5, 8.0], r: 0.46, curl: 0.06, lift: 0.30, cut: -1.0, grav: 1.9, back: 0.7, taper: 1, flat: 0.34 } },
    thin: { paint: { d: 0.72, ft: 1.2, fb: -1.0, pat: 2 }, th: 0.06, shell: { top: 0.34, side: 0.10, back: 0.24, nz: 0.30, f: 1.9, cut: 1.2, quiff: -0.25 }, coil: 1, locks: { n: 120, len: [0.30, 0.62], r: 0.15, curl: 0.6, lift: 0.7, cut: 1.2, blunt: 1 } }
  };

  // ───────────────────────── head mesh ─────────────────────────
  function beardThick(B, F, x, y, z) { // inches of beard volume at a surface point
    if (!B || !B.len) return 0; const az = Math.abs(z), th = Math.atan2(az, x) * DEG; const yl = y < 0 ? y / F.len : y;
    const yc = lerp(-2.45, B.cheek === undefined ? -0.9 : B.cheek, sstep(18, 78, th)); let m = 0;
    if (B.jaw > 0.3) m = Math.max(m, sstep(0.05, -0.75 - B.len * 0.8, yl - yc) * sstep(99, 84 - B.len * 9, th) * B.jaw);
    if (B.chin > 0.3) m = Math.max(m, sstep(1.45, 0.85, az) * sstep(-3.0, -3.45, yl) * B.chin);
    if (B.must > 0.3) m = Math.max(m, 0.28 * sstep(-1.78, -2.02, yl) * sstep(1.5, 1.2, az) * B.must * sstep(-2.6, -2.35, yl));
    const lip = Math.max(Math.abs(z) / (0.98 * F.mw) - 1, Math.abs(yl - MOUTH_Y + 0.04) / 0.46 - 1); m *= sstep(0.0, 0.35, lip);
    return m * B.len;
  }
  function buildHead(spec, Q) {
    const face = spec.face || {}, S = mkSculpt(face), F = S.F; const style = STYLES[spec.hair.t] || STYLES.short;
    const hl = (spec.hair.hl && HAIRLINES[spec.hair.hl]) || HAIRLINES.std; const hlOff = spec.hair.ho || 0; const HL = hl.map((v, i) => v + hlOff * (i < 5 ? 1 : i < 6 ? 0.4 : 0));
    const B = spec.beard || {}; const nU = Q.headU, nV = Q.headV, half = nU / 2; const thick = (spec.hair.th === undefined ? style.th : spec.hair.th);
    const g = new Geo(); const pts = []; // mirrored ray casting
    const thOf = u => { const w = 2 * u - 1; return PI * (0.40 * w + 0.60 * w * w * w); }; const phOf = v => PI * clamp(v + 0.062 * Math.sin(2 * PI * v) + 0.0, 0.0001, 0.9999);
    for (let i = 0; i <= nV; i++) { const ph = phOf(i / nV); const row = []; for (let j = 0; j <= half; j++) { const th = Math.abs(thOf(j / nU)); const d = dirOf(th, ph); const r = S.hit(d[0], d[1], d[2]); row.push([OX + d[0] * r, S.oy + d[1] * r, d[2] * r, d, r]); } pts.push(row); }
    const ridge = (x, y, z) => { // corn-row ridges running front → back
      const psi = Math.atan2(z, y - 0.6); return Math.pow(Math.abs(Math.sin(psi * 4.5 + 0.0001)), 0.7); };
    g.grid(nV + 1, nU, (i, j, v, u, out) => {
      const mj = j <= half ? j : nU - j, sg = j <= half ? -1 : 1; const q = pts[i][mj]; let x = q[0], y = q[1], z = q[2]; const d = q[3];
      // ambient occlusion from the field (cheap two-tap)
      const ao = clamp(0.5 * (S.sdf(x + d[0] * 0.22, y + d[1] * 0.22, z + d[2] * 0.22) / 0.22 + S.sdf(x + d[0] * 0.65, y + d[1] * 0.65, z + d[2] * 0.65) / 0.65), 0, 1);
      const th = Math.atan2(z, x) * DEG; const hd = y - hairlineAt(HL, th); let add = 0;
      if (thick > 0) { const side = sstep(46, 66, th); const fade = lerp(1, sstep(style.paint.fb - 0.2, style.paint.ft, y + 0.8 * sstep(112, 168, th)), side); let m = sstep(-0.02, 0.30, hd) * fade; if (style.ridges) m *= 0.25 + 0.95 * ridge(x, y, z * 1); add += thick * m * (spec.hair.vol || 1) + (style.paint.pat === 2 ? (vnoise(x * 3.1, y * 3.1, z * sg * 3.1) - 0.5) * 0.16 * m * Math.min(1, thick * 5) : 0); }
      const bt = beardThick(B, F, x, y, z); if (bt > 0) add += bt * (0.82 + 0.36 * vnoise(x * 2.2, y * 2.2, z * sg * 2.2));
      out.ex = [x, y, z * sg, ao]; out.x = x + d[0] * add; out.y = y + d[1] * add; out.z = (z + d[2] * add) * sg; out.u = u; out.v = 1 - v; out.r = out.g = out.b = 1;
    }, { extra: 4 });
    for (let i = 0; i <= nV; i++) for (let j = 0; j <= nU; j++) { // smooth normals straight from the distance field on bare skin
      const k = i * (nU + 1) + j, x = g.X[k * 4], y = g.X[k * 4 + 1], z = g.X[k * 4 + 2]; const dx = g.P[k * 3] - x, dy = g.P[k * 3 + 1] - y, dz = g.P[k * 3 + 2] - z; const w = 1 - sstep(0.01, 0.12, Math.hypot(dx, dy, dz)); if (w <= 0) continue; const e = 0.13; const a = S.sdf(x + e, y, z) - S.sdf(x - e, y, z), b = S.sdf(x, y + e, z) - S.sdf(x, y - e, z), c = z === 0 ? 0 : S.sdf(x, y, z + e) - S.sdf(x, y, z - e); const l = Math.hypot(a, b, c) || 1; const rx = x - OX, ry = y - OY, rl = Math.hypot(rx, ry, z) || 1, nb = (0.14 + 0.50 * sstep(2.3, 3.2, x) * sstep(1.5, 1.0, Math.abs(z)) * sstep(-2.3, -1.9, y) * sstep(0.4, -0.2, y)) * w; let nx = lerp(g.N[k * 3], a / l, w) + rx / rl * nb, ny = lerp(g.N[k * 3 + 1], b / l, w) + ry / rl * nb, nz = lerp(g.N[k * 3 + 2], c / l, w) + z / rl * nb; const m = Math.hypot(nx, ny, nz) || 1; g.N[k * 3] = nx / m; g.N[k * 3 + 1] = ny / m; g.N[k * 3 + 2] = nz / m;
    }
    // ears (painted through vertex colour; uv points at plain skin beside the cheekbone: outside hair, beard and an uploaded picture)
    const ej = Math.round(0.212 * nU), eu = ej / nU; let ev = 0.6; for (let i = 0; i <= nV; i++) if (pts[i][ej][1] < -0.45) { ev = 1 - i / nV; break; }
    const eS = F.ear * 0.94; const ed = dirOf(1.74, PI / 2), ezs = ed[2] * S.hit(ed[0], ed[1], ed[2]);
    [1, -1].forEach(s => { // ρ (radius), depth, shade — concha → antihelix → helix rim → back side
      const RW = [[0.0, 0.02, 0.40], [0.22, 0.00, 0.40], [0.42, 0.08, 0.58], [0.56, 0.24, 0.96], [0.68, 0.26, 1.0], [0.80, 0.15, 0.66], [0.90, 0.28, 1.0], [0.98, 0.31, 1.04], [1.02, 0.22, 0.95], [0.95, 0.06, 0.75], [0.62, -0.16, 0.5]];
      g.grid(RW.length, Q.ear, (i, j, v, u, out) => {
        const a = u * 2 * PI, ca = Math.cos(a), sa = Math.sin(a), q = RW[i]; const ry = (sa > 0 ? 1.16 : 1.10) * eS, rb = (ca > 0 ? 0.72 : 0.50) * (sa > 0 ? 1 : 1 - 0.42 * sa * sa) * eS; const b = ca * rb * q[0], y = sa * ry * q[0];
        const fa = Math.atan2(sa, -ca), front = Math.exp(-Math.pow((fa + 0.12) / 0.62, 2)) * sstep(0.35, 0.8, q[0]); const lobe = sstep(-0.55, -0.9, sa * q[0]); const dep = (lerp(q[1], 0.20, lobe * (i < 9 ? 1 : 0)) * (1 - 0.62 * front)) * eS;
        const fl = 0.42; out.x = -0.34 - b * Math.cos(fl) + 0.16 * y; out.y = -0.34 + y; out.z = s * (ezs + 0.13 + 0.20 * y - 0.05 * front + dep * Math.cos(fl) + Math.max(0, b + 0.26) * Math.sin(fl)); const sh = lerp(q[2], 1, lobe); out.u = eu; out.v = ev; out.r = sh * 1.03; out.g = sh * 0.94; out.b = sh * 0.91; out.ex = [0, 0, 0, 1];
      }, { flip: s < 0, extra: 4 });
    });
    const geo = g.build(false, 'aP', 4);
    geo.userData = { HL, style, F, sculpt: S, thick: thick * (spec.hair.vol || 1) };
    return geo;
  }

  // ───────────────────────── hair volume ─────────────────────────
  function buildHair(spec, headGeo, Q) {
    const style = headGeo.userData.style, HL = headGeo.userData.HL, S = headGeo.userData.sculpt; const hs = spec.hair; const vol = hs.vol || 1;
    if (!style.shell && !style.locks && !style.tails && !style.bun) return null;
    const R = rng32(C.hashStr(spec.key || 'x') ^ 0x51ab); const g = new Geo(); const base = lin(hs.c || '#15110e'), tip = hs.tip ? lin(hs.tip) : null; const straight = style.paint.pat === 3;
    const surf = (th, ph) => { const d = dirOf(Math.abs(th), ph); const r = S.hit(d[0], d[1], d[2]); return { d: [d[0], d[1], th < 0 ? -d[2] : d[2]], r }; };
    if (style.shell) {
      const sh = style.shell, nU = Q.hairU, nV = Q.hairV, layers = sh.fuzz && Q.fuzz ? 2 : 1;
      const cache = []; for (let i = 0; i <= nV; i++) { const ph = lerp(0.0001, 0.80 * PI, i / nV); const row = []; for (let j = 0; j <= nU / 2; j++) { const th = PI * (1 - j / (nU / 2)); const d = dirOf(th, ph); row.push([d, S.hit(d[0], d[1], d[2])]); } cache.push(row); }
      for (let L = 0; L < layers; L++) g.grid(nV + 1, nU, (i, j, v, u, out) => {
        const mj = j <= nU / 2 ? j : nU - j, sg = j <= nU / 2 ? -1 : 1; const q = cache[i][mj], d = q[0], r = q[1]; const x = OX + d[0] * r, y = S.oy + d[1] * r, z = d[2] * r; const th = Math.atan2(z, x) * DEG; const hd = y - hairlineAt(HL, th);
        const sideW = sstep(48, 82, th) * (1 - sstep(120, 150, th)), backW = sstep(115, 155, th); const cutY = sh.cut - 0.55 * sstep(120, 170, th); const sw = sstep(48, 80, th); const soft = sh.hard ? 0.14 : straight ? 0.95 : 0.55; const inR = sstep(-0.02, sh.rim || 0.46, hd) * lerp(1, sstep(cutY - soft * 0.5, cutY + soft, y), sw);
        let nn2 = 0.5; let T = lerp(lerp(sh.top, sh.side, sideW * (1 - sstep(2.6, 4.2, y))), sh.back, backW * (1 - sstep(2.6, 4.0, y))) * vol;
        T *= lerp(1, sstep(cutY - 0.1, cutY + 1.9, y) * 0.94 + 0.06, sw); if (sh.round) T *= 0.72 + 0.28 * sstep(-1, 3, y); if (sh.quiff) T += sh.quiff * sstep(60, 10, th) * sstep(1.8, 2.9, y) * sstep(4.5, 3.4, y); const nn = vnoise(x * sh.f + 7, y * sh.f, z * sg * sh.f) * 0.65 + vnoise(x * sh.f * 2.6, y * sh.f * 2.6 + 3, z * sg * sh.f * 2.6) * 0.35; T += (nn - 0.5) * 2 * sh.nz * Math.min(1, T * 1.4); let uu = u * (straight ? 9 : 12), vv = v * (straight ? 3 : 7);
        if (sh.comb) { const zz = z * sg; let a, b; if (sh.comb === 'side') { a = x * 0.96 + zz * 0.28 + Math.abs(y - 4) * 0.3; b = zz; } else if (sh.comb === 'back') { a = Math.atan2(zz, y + 0.4) * 3.6 + (sh.wave ? 0.35 * Math.sin(x * 1.9 + zz) : 0); b = x; } else if (sh.comb === 'messy') { const wp = vnoise(x * 0.5 + 9, y * 0.5, zz * 0.5) * 5; a = x * 0.8 + zz * 0.7 + wp; b = zz - x * 0.5; } else { a = zz + 0.25 * Math.sin(x * 1.3); b = x + y * 0.5; } const ri = vnoise(a * 1.9 + 11, b * 0.42 + 5, 2.5) * 0.65 + vnoise(a * 4.1, b * 0.6 + 2, 7.5) * 0.35; T += (ri - 0.5) * 2 * sh.rg * Math.min(1, T * 1.6); nn2 = ri; uu = a * 0.42; vv = b * 0.16; }
        T *= 1 + L * 0.09; let rr = inR < 0.002 ? r * 0.55 : r + lerp(-0.16, Math.max(0.03, T) + headGeo.userData.thick, inR); if (sh.flat) { const yy = S.oy + d[1] * rr; if (yy > sh.flat * 1.0) rr *= (sh.flat - S.oy) / (yy - S.oy); }
        out.x = OX + d[0] * rr; out.y = S.oy + d[1] * rr; out.z = d[2] * rr * sg; const sd = straight ? 0.72 + 0.95 * nn2 : (0.62 + 0.55 * nn) * 1.15; out.a = clamp(inR * 3.4 - 0.05, 0, 1); const cc = tip ? mixA(base, tip, sstep(0.3, 1, inR * T / (sh.top + 0.01)) * 0.5) : base; out.r = cc[0] * sd; out.g = cc[1] * sd; out.b = cc[2] * sd; out.u = uu; out.v = vv;
      });
    }
    // strands / twists / locs
    const addLock = (P, rad, o) => {
      const n = P.length; const sides = o.sides || 4; const cv = o.col; const acc = [];
      g.grid(n, sides, (i, j, v, u, out) => {
        const a = P[Math.max(0, i - 1)], b = P[Math.min(n - 1, i + 1)], p = P[i]; let tx = b[0] - a[0], ty = b[1] - a[1], tz = b[2] - a[2]; const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
        if (!acc[i]) { let ux, uy, uz; if (o.nrm) { const m = [p[0] - OX, p[1] - S.oy, p[2]]; ux = ty * m[2] - tz * m[1]; uy = tz * m[0] - tx * m[2]; uz = tx * m[1] - ty * m[0]; if (Math.hypot(ux, uy, uz) < 1e-3) { ux = -tz; uy = 0; uz = tx; } } else { ux = Math.abs(ty) < 0.9 ? -tz : 1; uy = 0; uz = Math.abs(ty) < 0.9 ? tx : 0; } const ul = Math.hypot(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul; acc[i] = [ux, uy, uz, ty * uz - tz * uy, tz * ux - tx * uz, tx * uy - ty * ux]; }
        const q = acc[i], an = u * 2 * PI, ca = Math.cos(an), sa = Math.sin(an) * (o.flat || 1); let r = rad * (o.taper ? Math.pow(1 - v, 0.55) * 0.95 + 0.05 : (i === n - 1 ? 0.25 : i === n - 2 ? 0.92 : lerp(0.85, 1, sstep(0, 0.3, v)))); if (o.knob) r *= 1 + 0.14 * Math.sin(v * 24);
        out.x = p[0] + (q[0] * ca + q[3] * sa) * r; out.y = p[1] + (q[1] * ca + q[4] * sa) * r; out.z = p[2] + (q[2] * ca + q[5] * sa) * r; const sd = o.shade * lerp(0.60, 1.12, v); const cc = tip ? mixA(cv, tip, sstep(0.35, 0.9, v)) : cv; out.r = cc[0] * sd; out.g = cc[1] * sd; out.b = cc[2] * sd; out.u = u * 1.5; out.v = v * 2;
      });
    };
    const LK = style.locks;
    if (LK && Q.locks > 0) {
      const N = Math.round(LK.n * Q.locks), GA = PI * (3 - Math.sqrt(5)); const segs = LK.grav ? 6 : 4; let made = 0;
      for (let i = 0; i < N * 2.1 && made < N; i++) {
        const yy = 1 - (i + 0.5) / (N * 2.1) * 1.75; const ph = Math.acos(clamp(yy, -1, 1)); let th = ((i * GA + 9 * R() * 0.02) % (2 * PI)) - PI; const s0 = surf(th, ph); const d = s0.d; const x = OX + d[0] * s0.r, y = S.oy + d[1] * s0.r, z = d[2] * s0.r; const aT = Math.atan2(Math.abs(z), x) * DEG;
        if (y - hairlineAt(HL, aT) < 0.16) continue; if (aT > 46 && y < LK.cut + (R() - 0.5) * 0.5) continue; made++;
        const len = lerp(LK.len[0], LK.len[1], R()) * vol; const sh = style.shell; const th0 = sh ? Math.min(0.9, (aT > 60 && aT < 125 ? sh.side : sh.top) * 0.75) : 0.1; let px = x + d[0] * (th0 - 0.12), py = y + d[1] * (th0 - 0.12), pz = z + d[2] * (th0 - 0.12); const P = [[px, py, pz]]; let comb = null;
        if (LK.comb === 'fwd') comb = [0.85, 0.1, (R() - 0.5) * 0.5]; else if (LK.comb === 'side') { const side = hs.part === 'R' ? -1 : 1; comb = [0.28, 0.05, side * (z * side < -0.9 ? -0.9 : 1)]; } else if (LK.comb === 'back') comb = [-1, 0.05 - (y < 2.6 ? 0.5 : 0), z * 0.10]; else if (LK.comb === 'messy') { const q = vnoise(x * 0.9 + 3, y * 0.9, z * 0.9) * 2 * PI * 1.4; comb = [Math.cos(q) * 0.8 + 0.35, 0.15, Math.sin(q)]; } else if (LK.comb === 'bun') comb = [-4.3 - x, 3.3 - y, -z];
        const cl = comb ? Math.hypot(comb[0], comb[1], comb[2]) || 1 : 1; const jx = (R() - 0.5), jy = (R() - 0.5), jz = (R() - 0.5); const ph0 = R() * 6.28; const st = len / segs;
        for (let k = 1; k <= segs; k++) {
          const f = k / segs; let vx, vy, vz; if (comb) { const ox = px - OX, oy = py - S.oy, ol = Math.hypot(ox, oy, pz) || 1, nx = ox / ol, ny = oy / ol, nz = pz / ol; let cx = comb[0] / cl + jx * 0.45, cy = comb[1] / cl + jy * 0.35, cz = comb[2] / cl + jz * 0.45; const dt = cx * nx + cy * ny + cz * nz; cx -= nx * dt; cy -= ny * dt; cz -= nz * dt; const q = Math.hypot(cx, cy, cz) || 1; const l = LK.lift * (1 - f * 2.1); vx = cx / q + nx * l; vy = cy / q + ny * l; vz = cz / q + nz * l; } else { const le = LK.lean ? 1.25 : 0.55; vx = d[0] * LK.lift + jx * le + (LK.lean ? 0.18 : 0); vy = d[1] * LK.lift + jy * 0.45; vz = d[2] * LK.lift + jz * le; }
          if (LK.grav) { vy -= LK.grav * f * 1.35; if (LK.back) vx -= LK.back * (x > 0 ? 0.9 : 0.35) * (1 - f * 0.5); } if (LK.curl) { const am = LK.curl * 0.95; vx += Math.sin(ph0 + k * 2.1) * am; vz += Math.cos(ph0 + k * 2.1) * am; vy += Math.sin(ph0 * 1.7 + k * 1.6) * am * 0.4; }
          const vl = Math.hypot(vx, vy, vz) || 1; px += vx / vl * st; py += vy / vl * st; pz += vz / vl * st; const sd = S.sdf(px, py, pz), mn = (LK.flat ? LK.r * LK.flat * 0.5 : LK.r * 0.9) + (sh ? (comb ? Math.max(0.05, (aT > 60 ? sh.side : sh.top) * 0.9 * (1 - f * 0.25)) : 0.10) : 0); if (sd < mn) { const ox = px - OX, oy = py - S.oy, ol = Math.hypot(ox, oy, pz) || 1, psh = mn - sd; px += ox / ol * psh; py += oy / ol * psh; pz += pz / ol * psh; } P.push([px, py, pz]);
        }
        if (LK.blunt || !LK.taper) { const a = P[P.length - 2], b = P[P.length - 1]; P.push([b[0] + (b[0] - a[0]) * 0.22, b[1] + (b[1] - a[1]) * 0.22, b[2] + (b[2] - a[2]) * 0.22]); }
        addLock(P, LK.r * (0.8 + R() * 0.45), { taper: LK.taper, col: base, shade: 0.80 + R() * 0.50, sides: Q.lockS, knob: LK.blunt, flat: LK.flat, nrm: LK.flat });
      }
    }
    if (style.tails) { // braids / locs gathered at the back
      const t = style.tails, n = Math.max(6, Math.round(t.n * Q.locks));
      for (let i = 0; i < n; i++) { const a = (i / (n - 1) - 0.5) * 1.9 + (R() - 0.5) * 0.15; const ph = 1.50 + (R() - 0.5) * 0.55; const s0 = surf(PI - a * (a < 0 ? -1 : 1) * 1 * (a < 0 ? -1 : 1) > PI ? PI : (a < 0 ? -(PI + a) : PI - a), ph); const d = s0.d; let px = OX + d[0] * (s0.r + 0.1), py = S.oy + d[1] * (s0.r + 0.1), pz = d[2] * (s0.r + 0.1); const P = [[px, py, pz]]; const len = lerp(t.len[0], t.len[1], R()) * vol, seg = 6; for (let k = 1; k <= seg; k++) { const f = k / seg; let vx = d[0] * (0.8 - f) - 0.10, vy = -0.5 - f * 1.2, vz = d[2] * (0.5 - f * 0.4) + (R() - 0.5) * 0.2; const vl = Math.hypot(vx, vy, vz); px += vx / vl * len / seg; py += vy / vl * len / seg; pz += vz / vl * len / seg; const sd = S.sdf(px, py, pz); if (sd < t.r) { const ol = Math.hypot(px - OX, pz) || 1; px += (px - OX) / ol * (t.r - sd); pz += pz / ol * (t.r - sd); } P.push([px, py, pz]); } P.push([px, py - 0.08, pz]); addLock(P, t.r * (0.85 + R() * 0.3), { col: base, shade: 0.75 + R() * 0.45, sides: Q.lockS, knob: 1 }); }
    }
    if (style.bun) { const bx = -4.25, by = 2.75; g.grid(9, 12, (i, j, v, u, out) => { const a = u * 2 * PI, p = v * PI, r = 1.0 + 0.10 * Math.sin(a * 5 + p * 6) + 0.05 * Math.sin(a * 11); const s = Math.sin(p); out.x = bx - Math.cos(p) * r * 0.95; out.y = by + Math.cos(a) * s * r + 0.1; out.z = Math.sin(a) * s * r; const sd = 0.7 + 0.4 * Math.abs(Math.sin(a * 5 + p * 6)); out.r = base[0] * sd; out.g = base[1] * sd; out.b = base[2] * sd; out.u = u * 6; out.v = v * 3; }); }
    if (!g.P.length) return null; return g.build(false, null, 0, true);
  }
  // headband that follows the sculpt
  function buildBand(headGeo, color, o) {
    const S = headGeo.userData.sculpt, c = lin(color); o = o || {}; const g = new Geo(); const y0 = o.y0 || 1.72, y1 = o.y1 || 2.62, n = 40, rows = [[0, 0.02], [0.06, 0.16], [0.5, 0.20], [0.94, 0.16], [1, 0.02]]; const extra = o.extra || 0.0;
    const cache = rows.map(q => { const arr = []; for (let j = 0; j <= n / 2; j++) { const th = PI * (1 - j / (n / 2)); const tilt = -0.62 * (0.5 - 0.5 * Math.cos(th)); const y = lerp(y1, y0, q[0]) + tilt; // solve direction whose hit has height y
      let ph = Math.PI / 2; let r = 3.6; for (let k = 0; k < 5; k++) { ph = Math.acos(clamp((y - S.oy) / r, -0.99, 0.99)); const d = dirOf(th, ph); r = S.hit(d[0], d[1], d[2]); } const d = dirOf(th, ph); arr.push([OX + d[0] * (r + q[1] + extra), S.oy + d[1] * (r + q[1] * 0.3), d[2] * (r + q[1] + extra)]); } return arr; });
    g.grid(rows.length, n, (i, j, v, u, out) => { const mj = j <= n / 2 ? j : n - j, sg = j <= n / 2 ? -1 : 1; const p = cache[i][mj]; out.x = p[0]; out.y = p[1]; out.z = p[2] * sg; const s = i === 0 || i === 4 ? 0.6 : 1; out.r = c[0] * s; out.g = c[1] * s; out.b = c[2] * s; out.u = u * 20; out.v = v; });
    return g.build(false);
  }

  // ───────────────────────── GPU skin painter ─────────────────────────
  const PV = 'attribute vec4 aP; varying vec4 vA; uniform float uS; void main(){ vA=aP; gl_Position=vec4((uv*2.0-1.0)*uS,0.0,1.0); }'; const INSET = 0.965; // the sheet is drawn twice: a slightly larger underlay fills the border, so no seam at the crown / back of the head
  const PF = `
  precision highp float; varying vec4 vA;
  uniform vec3 uSkin,uHair,uBrowC,uBeardC,uIris,uLip; uniform vec4 uEye,uEye2,uBrow,uBrow2,uMouth,uNose,uHairP,uHairQ,uBeard,uBeard2,uMisc; uniform float uHL[13]; uniform sampler2D uPhoto; uniform vec4 uPh; uniform vec3 uPhC; uniform float uSeed;
  float h13(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
  float n3(vec3 x){ vec3 i=floor(x),f=fract(x); f=f*f*(3.-2.*f); i+=100.;
    return mix(mix(mix(h13(i),h13(i+vec3(1,0,0)),f.x),mix(h13(i+vec3(0,1,0)),h13(i+vec3(1,1,0)),f.x),f.y),mix(mix(h13(i+vec3(0,0,1)),h13(i+vec3(1,0,1)),f.x),mix(h13(i+vec3(0,1,1)),h13(i+vec3(1,1,1)),f.x),f.y),f.z); }
  float fbm(vec3 p){ float a=.5,s=0.; for(int i=0;i<4;i++){ s+=a*n3(p); p=p*2.03+17.1; a*=.5; } return s/.9375; }
  float g3(vec3 p,vec3 c,vec3 r){ vec3 q=(p-c)/r; return exp(-dot(q,q)); }
  float ln(float d,float w){ d/=w; return exp(-d*d); }
  float hairY(float th){ float q=clamp(th/15.,0.,11.999); int i=int(q); float t=fract(q); t=t*t*(3.-2.*t); float a=0.,b=0.; for(int k=0;k<12;k++){ if(k==i){ a=uHL[k]; b=uHL[k+1]; } } return mix(a,b,t); }
  void main(){
    vec3 p=vA.xyz; float ao=vA.w; float az=abs(p.z); float th=degrees(atan(az,p.x)); float len=uMisc.x, age=uMisc.y; float y=p.y<0.?p.y/len:p.y; vec3 m=vec3(p.x,y,az); float front=smoothstep(1.2,2.4,p.x);
    float m1=fbm(p*.5+uSeed), m2=fbm(p*2.1+uSeed*1.7), m3=n3(p*12.), m4=n3(p*25.);
    vec3 sk=uSkin; { float l=dot(sk,vec3(.3,.6,.1)); sk*=mix(vec3(1.),vec3(.86,.79,.74),smoothstep(.35,.62,l)); } vec3 c=sk*(.93+.14*m1)*(.94+.12*m2)*(.95+.07*m3+.03*m4); float gl=.50+.05*m2;
    float warm=.55*g3(m,vec3(2.8,-1.25,1.5),vec3(1.1,.8,.9))+.65*g3(m,vec3(4.2,-1.35*uNose.x,0.),vec3(.7,.5,.6))+.25*g3(m,vec3(2.9,-3.9,0.),vec3(.8,.6,.9));
    c=mix(c,c*vec3(1.20,.84,.80),clamp(warm*uMisc.z,0.,1.)); c*=1.+.07*g3(m,vec3(3.5,1.9,0.),vec3(1.5,1.,1.6))+.05*g3(m,vec3(2.6,-.95,1.75),vec3(.8,.4,.6)); gl+=.10*g3(m,vec3(3.6,1.9,0.),vec3(1.5,1.,1.6))+.14*g3(m,vec3(4.1,-.9,0.),vec3(.7,.9,.5))+.08*g3(m,vec3(2.6,-.9,1.7),vec3(.8,.5,.6));
    float EZ=uEye.x, EW=uEye.y, EH=uEye.z; float sock=g3(m,vec3(3.3,.12,EZ),vec3(.7,.62,1.0)); c*=1.-.07*sock; c=mix(c,c*vec3(.99,.90,.89),sock*.6);
    float bag=g3(m,vec3(3.2,-.55,EZ+.05),vec3(.6,.22,.7)); c*=1.-(.03+.14*age)*bag;
    // folds
    float tN=clamp((-1.50-y)/1.30,0.,1.); float fz=mix(.74,1.30*uMouth.x,pow(tN,.8)); c*=1.-front*ln(az-fz,.11)*smoothstep(0.,.15,tN)*smoothstep(1.,.65,tN)*(.13+.20*age);
    float wr=0.; for(int i=0;i<3;i++){ float fy=1.45+float(i)*.48; wr+=ln(y-fy-.06*sin(p.z*1.5+float(i)*2.)-.05*n3(vec3(p.z*1.2,float(i)*9.,uSeed)),.045)*smoothstep(1.9,1.1,az); } c*=1.-wr*age*.20*front; c*=1.-ln(az-EZ-EW-.35-.3*abs(y),.03)*0.;
    float glab=ln(az-.28,.05)*smoothstep(.45,.65,y)*smoothstep(1.05,.85,y)*front; c*=1.-glab*(.04+.16*age);
    c*=1.-.16*front*g3(m,vec3(3.35,-3.28,0.),vec3(.6,.16,.75)); // under lower lip
    c*=1.-.08*ln(az,.10)*smoothstep(-1.85,-1.95,y)*smoothstep(-2.35,-2.25,y)*front; // philtrum
    float ao2=mix(ao,1.,clamp(sock*.85+bag*.4,0.,1.)); c*=mix(vec3(.36,.28,.27),vec3(1.),pow(vec3(ao2),vec3(.85,.95,1.)));
    // freckles / spots
    float fr=smoothstep(.80,.9,n3(p*6.5+uSeed))*uMisc.w; c=mix(c,c*vec3(.74,.60,.52),fr*front*smoothstep(-2.,-.8,y)*smoothstep(1.2,.2,y));
    // nostrils
    float no=1.-smoothstep(.5,1.,length((m-vec3(3.84+uNose.z,-1.74*uNose.x,.29*uNose.y))/vec3(.34,.15,.17))); c=mix(c,c*.07,no); gl=mix(gl,.1,no);

    // ── lips
    float mw=uMouth.x*.98, mx=p.z/mw, am=abs(mx), yM=uMouth.y-.015+.055*am*am*uMouth.w+.02*cos(mx*6.)*(1.-am); float lp=uMouth.z; float e1=1.-pow(min(am,1.),2.3), e2=1.-pow(min(am,1.),2.6);
    float hU=.265*lp*e1*(1.-.24*exp(-mx*mx*70.)+.12*ln(am-.20,.14)); float hL=.345*lp*e2; float inU=smoothstep(.035,-.03,y-(yM+hU))*smoothstep(-.015,.015,y-yM), inL=smoothstep(-.035,.03,y-(yM-hL))*smoothstep(.015,-.015,y-yM); float fm=smoothstep(2.7,3.0,p.x)*step(am,1.);
    float lw=n3(vec3(p.z*17.,y*2.5,uSeed)); vec3 lc=mix(c,uLip,.80)*(.86+.24*lw); vec3 lu=lc*.80, ll=lc*mix(1.16,.90,smoothstep(0.,hL+.001,yM-y)); float li=max(inU,inL)*fm; c=mix(c,inU>inL?lu:ll,li*.94); gl=mix(gl,.60+.1*inL,li);
    float ml=ln(y-yM,.030+.016*(1.-am))*smoothstep(1.10,.92,am)*smoothstep(2.6,2.9,p.x); c=mix(c,c*vec3(.12,.07,.07),ml*.95); float mc=g3(vec3(az,y,0.),vec3(mw,yM,0.),vec3(.12,.09,1.))*front; c*=1.-.45*mc;

    // ── facial hair
    float bn=n3(p*vec3(19.,23.,19.)+uSeed), b2=n3(p*vec3(38.,44.,38.)); float str=bn*.58+b2*.42; float yc=mix(-2.42,uBeard.w,smoothstep(18.,78.,th)); float D=0.; float ed=(n3(p*5.)-.5)*.16*(1.-uBeard2.w*.7);
    float dl=max((am-1.)*mw,max(y-(yM+hU),(yM-hL)-y)); float lipOut=smoothstep(.02,.13,dl);
    float jz=smoothstep(.10,-.12,y-yc+ed)*smoothstep(99.,90.,th)*smoothstep(-.2,.8,p.x+.35*step(y,-3.)); float sb=smoothstep(66.,72.,th)*smoothstep(95.,89.,th)*smoothstep(uBeard.w-.3,uBeard.w,y)*smoothstep(uBeard2.x+.25,uBeard2.x-.15,y); D=max(D,max(jz,sb)*uBeard.z);
    float gz=smoothstep(1.34,1.12,az+ed)*smoothstep(yM-hL-.16,yM-hL-.30,y); float sp=smoothstep(.34,.20,az)*smoothstep(yM-hL-.04,yM-hL-.12,y); D=max(D,max(gz*uBeard.y,sp*uBeard2.z)); float st=smoothstep(.96,1.06,az/uMouth.x)*smoothstep(1.46,1.28,az/uMouth.x)*smoothstep(-1.95,-2.15,y)*smoothstep(-3.7,-3.3,y); D=max(D,st*min(uBeard.x,uBeard.y)*uBeard2.y);
    float mu=smoothstep(-1.86,-1.98,y)*smoothstep(1.40,1.16,az/uMouth.x)*smoothstep(yM-.25,yM+.02,y)*(1.-.35*ln(az,.07)); D=max(D,mu*uBeard.x); D*=lipOut*smoothstep(.1,.9,p.x+2.*step(70.,th)); D=clamp(D,0.,1.);
    float cov=smoothstep(str-.24,str+.24,D*1.30-.14); c=mix(c,c*vec3(.70,.72,.76),D*.55*(1.-cov)); c=mix(c,uBeardC*(.55+.8*str),cov*.95*step(.02,D)); gl=mix(gl,.20,cov*step(.02,D));

    // ── scalp hair (painted part)
    float hy=hairY(th); float hd=y-hy; if(p.y<0.) hd=p.y-hy; float sharp=uHairQ.y; float en=(n3(p*7.)-.5)*mix(.28,.05,sharp)+(n3(p*19.)-.5)*mix(.16,.05,sharp); float hm=smoothstep(-.05,mix(.22,.06,sharp),hd+en); float side=smoothstep(46.,64.,th); float fd=mix(1.,smoothstep(uHairP.y,uHairP.z,p.y+.8*smoothstep(112.,168.,th)+(n3(p*3.)-.5)*.15),side); float sd=uHairP.x*fd*hm; sd*=1.-uHairQ.x*smoothstep(60.,10.,th)*smoothstep(4.6,2.6,p.y)*.75*n3(p*4.);
    float pat=uHairP.w; vec3 hc=uHair; float hg=.22;
    if(pat<.5){ hc*=.7+.6*str; }
    else if(pat<1.5){ float dc=length(p-vec3(-1.6,4.1,0.)); float w=sin(dc*8.5+n3(p*1.3)*5.); hc*=.62+.5*(.5+.5*w)+.25*(str-.5); hg=.20+.08*w; }
    else if(pat<2.5){ float q=n3(p*5.)*.5+n3(p*11.)*.5; hc*=.45+1.1*q; hg=.14; }
    else if(pat<3.5){ vec3 k=vec3(p.x*2.,p.y*3.,p.z*13.); float q=n3(k)*.6+n3(k*2.3)*.4; hc*=.36+.78*q; hg=.34; }
    else { float psi=atan(p.z,p.y-.6); float r=abs(sin(psi*4.5)); float br=.5+.5*sin(length(vec2(p.x,p.y))*7.+p.x*9.); hc*=(.45+.65*smoothstep(.2,.9,r))*(.75+.35*br); float part=smoothstep(.30,.12,r)*step(1.0,p.y); sd*=1.-.85*part; hg=.26; }
    float hcov=smoothstep(str-.26,str+.26,sd*1.34-.15); c=mix(c,c*vec3(.66,.68,.72),sd*.6*(1.-hcov)); c=mix(c,hc,hcov*.97*step(.02,sd)); gl=mix(gl,hg,hcov*step(.02,sd));

    // ── brows
    float bx=(az-uBrow2.x)/(uBrow2.y-uBrow2.x); float yb=uBrow.x+uBrow.z*sin(clamp(bx,0.,1.)*2.5)-.15*smoothstep(.60,1.05,bx)+uBrow2.w*(bx-.4); float bt=uBrow.y*mix(1.,.55,smoothstep(.45,1.05,bx))*smoothstep(-.12,.10,bx)*smoothstep(1.16,.92,bx); float bd=1.-abs(y-yb)/max(bt,.01); float bs=n3(vec3(az*4.5-y*3.,(y*1.-az*.42)*21.,uSeed))*.7+n3(vec3(az*11.,y*26.,3.))*.3; float bm=smoothstep(-.05,.55,bd+(bs-.5)*.9)*step(-.06,bx)*step(bx,1.08)*uBrow.w; bm=max(bm,uBrow2.z*ln(y-uBrow.x+.02,.13)*smoothstep(.62,.3,az)*smoothstep(.35,.7,bs+.15)); bm*=front*smoothstep(1.05,.84,bx); c=mix(c,uBrowC*(.6+.7*bs),clamp(bm*1.15,0.,1.)*.93); gl=mix(gl,.25,bm);

    // ── eyes
    vec2 q=vec2(az-EZ,y-uEye.w); q.y-=q.x*uEye2.x; float s=q.x/EW, as=abs(s); float up=EH*(1.-pow(min(as,1.),2.2))*(1.+.16*s)*(1.-uEye2.y*.35), lo=-EH*.66*(1.-pow(min(as,1.),2.))*(1.+.10*s); float fe=step(2.2,p.x);
    float crease=ln(q.y-(EH*(1.-pow(min(as,1.2)/1.2,2.))*(1.+.16*s)+.155+uEye2.z*.10),.042)*smoothstep(1.25,.8,as)*fe; c*=1.-crease*.42; float lb=ln(q.y-(lo-.17-.05*(1.-as)),.05)*smoothstep(1.2,.6,as)*fe; c*=1.-lb*(.05+.20*age);
    float ins=smoothstep(-.012,.022,up-q.y)*smoothstep(-.012,.022,q.y-lo)*step(as,1.)*fe; vec3 sc=vec3(.50,.465,.44); sc=mix(sc,vec3(.52,.27,.23),smoothstep(.60,1.,as)*.6); sc*=mix(.34,1.,smoothstep(0.,.19,up-q.y))*mix(.72,1.,smoothstep(0.,.07,q.y-lo));
    vec2 iq=vec2(q.x+.02,q.y-.025); float r=length(iq)/.245; float an=atan(iq.y,iq.x); float ir=n3(vec3(an*5.,r*2.5,uSeed))*.6+n3(vec3(an*12.,r*2.,2.))*.4; vec3 ic=uIris*(.55+1.0*ir)*mix(1.35,.6,smoothstep(.35,1.,r)); ic=mix(ic,ic*.16,smoothstep(.78,1.,r)); vec3 ec=mix(sc,ic*mix(.45,1.,smoothstep(0.,.14,up-q.y)),smoothstep(1.05,.95,r)); ec=mix(ec,vec3(.006),smoothstep(.47,.40,r)); vec2 hp=iq-vec2(-sign(p.z)*.075,.095); ec+=vec3(1.0)*smoothstep(.060,.030,length(hp))*.95; ec+=vec3(.25)*smoothstep(.05,.02,length(iq+vec2(-sign(p.z)*.07,.09)));
    c=mix(c,ec,ins); gl=mix(gl,.97,ins); float la=ln(q.y-up,.034)*smoothstep(1.10,.96,as)*fe; c=mix(c,vec3(.018,.012,.010),la*.92); float ll2=ln(q.y-lo,.026)*smoothstep(1.06,.92,as)*fe; c=mix(c,c*vec3(.45,.33,.30),ll2*.6); float ca=g3(vec3(s,q.y/EH,0.),vec3(-1.02,-.05,0.),vec3(.14,.22,1.))*fe; c=mix(c,vec3(.34,.13,.11),ca*.55);

    // ── optional own-photo projection (players the user uploads a picture for)
    if(uPh.x>.5){ vec2 uv2=vec2(.5-p.z/uPh.z,.5+(p.y-uPh.w)/uPh.y); vec3 ph=texture2D(uPhoto,uv2).rgb*uPhC; float mk=smoothstep(66.,40.,th)*smoothstep(-5.0*len,-4.3*len,p.y)*smoothstep(3.1,2.3,p.y); float er=length((uv2-vec2(.5,.49))/vec2(.37,.42)); mk*=smoothstep(1.,.74,er)*(1.-smoothstep(.45,.75,er)*smoothstep(.10,.26,distance(normalize(ph+.004),normalize(uSkin+.004)))); c=mix(c,ph,mk*.95); gl=mix(gl,.45,mk); }
    gl_FragColor=vec4(max(c,0.),clamp(gl,0.,1.)); }`;

  const EYE = { brown: '#3d2113', dark: '#23130b', hazel: '#6b4a22', green: '#5b6b3a', blue: '#4f7391', grey: '#6c7c86', amber: '#7a4c1b' };
  function painterUniforms(spec, geo) {
    const F = geo.userData.F, st = geo.userData.style.paint, HL = geo.userData.HL; const br = spec.brow || {}, B = spec.beard || {}, e = spec.eye || {}; const sk = lin(spec.skin); const hairC = lin(spec.hair.c || '#15110e');
    const v3 = a => new THREE.Vector3(a[0], a[1], a[2]); const v4 = (a, b, c, d) => new THREE.Vector4(a, b, c, d); const lum = 0.3 * sk[0] + 0.6 * sk[1] + 0.1 * sk[2];
    const lip = spec.lip ? lin(spec.lip) : [clamp(sk[0] * 0.86 + 0.03, 0, 1), sk[1] * 0.56, sk[2] * 0.60]; const hp = spec.hair.fade || {};
    return {
      uSkin: { value: v3(sk) }, uHair: { value: v3(scaleA(hairC, 1)) }, uBrowC: { value: v3(br.c ? lin(br.c) : scaleA(hairC, lum > 0.35 ? 0.85 : 0.7)) }, uBeardC: { value: v3(B.c ? lin(B.c) : scaleA(hairC, 0.95)) }, uIris: { value: v3(lin(EYE[e.c] || e.c || EYE.brown)) }, uLip: { value: v3(lip) },
      uEye: { value: v4(EYE_Z + F.ez, 0.60 * F.es, 0.185 * F.es * (e.open || 1), 0.0) }, uEye2: { value: v4((e.tilt || 0), (e.lid || 0), (e.crease || 0), 0) },
      uBrow: { value: v4(0.74 + (br.y || 0), 0.168 * (br.t || 1), 0.10 * (br.a === undefined ? 1 : br.a), br.d === undefined ? 0.95 : br.d) }, uBrow2: { value: v4(0.46 + (br.in || 0), 2.12 + (br.out || 0), br.uni || 0, br.tilt || 0) },
      uMouth: { value: v4(1.03 * F.mw, MOUTH_Y, F.lp, e.mood === undefined ? 1 : e.mood) }, uNose: { value: v4(F.nl, F.nw, (F.np - 1) * 0.33, 0) },
      uHairP: { value: v4(st.d * (spec.hair.d || 1), hp.b === undefined ? st.fb : hp.b, hp.t === undefined ? st.ft : hp.t, st.pat) }, uHairQ: { value: v4(spec.hair.thin || 0, spec.hair.line === undefined ? 0.85 : spec.hair.line, 0, 0) },
      uBeard: { value: v4(B.must || 0, B.chin || 0, B.jaw || 0, B.cheek === undefined ? -0.9 : B.cheek) }, uBeard2: { value: v4(st.d < 0.3 ? 0.05 : 1.2, B.link === undefined ? 1 : B.link, B.soul === undefined ? (B.chin || 0) : B.soul, B.sharp === undefined ? 0.7 : B.sharp) },
      uMisc: { value: v4(F.len, spec.age || 0, lum > 0.3 ? 1.0 : 0.45, spec.freck || 0) }, uHL: { value: HL.slice() }, uS: { value: 1 }, uSeed: { value: (C.hashStr(spec.key || 'p') % 997) / 31 }, uPhoto: { value: null }, uPh: { value: v4(0, 9.6, 7.4, -0.9) }, uPhC: { value: new THREE.Vector3(1, 1, 1) }
    };
  }
  class Painter { // one per WebGL context
    constructor(renderer) { this.r = renderer; this.scene = new THREE.Scene(); this.cam = new THREE.Camera(); this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), null); this.mesh.frustumCulled = false; this.scene.add(this.mesh); this.rts = []; }
    paint(spec, geo, size) {
      const w = size, h = Math.round(size * 0.75); const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, colorSpace: THREE.SRGBColorSpace, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, anisotropy: 4 });
      const u = painterUniforms(spec, geo); const mat = new THREE.ShaderMaterial({ uniforms: u, vertexShader: PV, fragmentShader: PF, side: THREE.DoubleSide, depthTest: false, depthWrite: false });
      const draw = () => { const r = this.r, prev = r.getRenderTarget(), ac = r.autoClear, cc = new THREE.Color(); r.getClearColor(cc); const ca = r.getClearAlpha(); this.mesh.geometry = geo; this.mesh.material = mat; r.setRenderTarget(rt); r.autoClear = true; const sk = lin(spec.skin); r.setClearColor(new THREE.Color(sk[0], sk[1], sk[2]), 0.5); u.uS.value = 1.02; r.render(this.scene, this.cam); r.autoClear = false; u.uS.value = INSET; r.render(this.scene, this.cam); r.setRenderTarget(prev); r.autoClear = ac; r.setClearColor(cc, ca); };
      draw(); rt.texture.repeat.set(INSET, INSET); rt.texture.offset.set((1 - INSET) / 2, (1 - INSET) / 2); rt.userData = { redraw: draw, u }; this.rts.push(rt);
      if (spec.photo) { new THREE.TextureLoader().load(spec.photo, t => { t.colorSpace = THREE.SRGBColorSpace; u.uPhoto.value = t; u.uPh.value.x = 1;
        const im = t.image; if (im && im.width) u.uPh.value.z = 9.6 * im.width / im.height; // keep the picture's proportions
        try { // pull the picture's skin tone towards the head's so neck and ears match
          const cv = document.createElement('canvas'); cv.width = 24; cv.height = 32; const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0, 24, 32); const a = [0, 0, 0]; let n = 0;
          for (const [x0, y0] of [[6, 16], [15, 16]]) { const q = g.getImageData(x0, y0, 3, 3).data; for (let i = 0; i < q.length; i += 4) { const l = lin('#' + [q[i], q[i + 1], q[i + 2]].map(v => v.toString(16).padStart(2, '0')).join('')); a[0] += l[0]; a[1] += l[1]; a[2] += l[2]; n++; } }
          const sk = lin(spec.skin), f = i => Math.pow(clamp(sk[i] / Math.max(0.004, a[i] / n), 0.35, 2.6), 0.72); u.uPhC.value.set(f(0), f(1), f(2));
        } catch (e) { }
        try { draw(); } catch (e) { } }); }
      return rt;
    }
    dispose() { this.rts.forEach(r => r.dispose()); this.rts = []; }
  }
  Object.assign(C, { STYLES, HAIRLINES, buildHead, buildHair, buildBand, Painter, mkSculpt, EYE });
})(typeof window !== 'undefined' ? window : globalThis);
/* ── materials, uniforms (kit) textures, skeleton + IK solver ── */
(function (global) {
  'use strict';
  const C = global.H3_CORE; if (!C) return;
  const { THREE, PI, clamp, lerp, sstep, vnoise, lin, luma, BN, BI, PARENT, metrics, jerseyMask, buildBody, buildHead, buildHair, buildBand } = C;
  const hexOf = (a) => '#' + new THREE.Color(a[0], a[1], a[2]).getHexString();

  // ───────────────────────── quality presets ─────────────────────────
  const QUAL = {
    high: { armR: 24, armC: 14, legR: 24, legC: 14, torR: 34, torC: 36, shC: 26, headU: 84, headV: 56, ear: 14, hairU: 52, hairV: 28, fuzz: 0, locks: 1, lockS: 4, headTex: 1024, torTex: 1024 },
    mid: { armR: 19, armC: 11, legR: 19, legC: 11, torR: 28, torC: 30, shC: 20, headU: 60, headV: 42, ear: 9, hairU: 38, hairV: 20, fuzz: 0, locks: 0.62, lockS: 3, headTex: 768, torTex: 768, shoeR: 13, shoeC: 12 },
    low: { armR: 14, armC: 8, legR: 14, legC: 8, torR: 20, torC: 22, shC: 14, headU: 42, headV: 30, ear: 7, hairU: 26, hairV: 14, fuzz: 0, locks: 0.30, lockS: 3, headTex: 512, torTex: 512, shoeR: 9, shoeC: 10 }
  };

  // ───────────────────────── shared procedural textures ─────────────────────────
  const T = {};
  function clothNormal() { // folds + mesh weave, tiling normal map
    if (T.cloth) return T.cloth; const n = 256, h = new Float32Array(n * n);
    const per = (x, y, f) => { const a = vnoise(x * f, y * f, 3), b = vnoise((x - 1) * f, y * f, 3), c = vnoise(x * f, (y - 1) * f, 3), d = vnoise((x - 1) * f, (y - 1) * f, 3); return lerp(lerp(a, b, sstep(0, 1, x)), lerp(c, d, sstep(0, 1, x)), sstep(0, 1, y)); };
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const u = x / n, v = y / n; const f = per(u, v, 5) * 1.0 + per(u, v, 9) * 0.55 + per(v, u, 4) * 0.5; const w = (Math.sin(u * 2 * PI * 64) * Math.sin(v * 2 * PI * 64)) * 0.035; h[y * n + x] = f + w; }
    const d = new Uint8Array(n * n * 4); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const a = h[y * n + (x + 1) % n] - h[y * n + (x + n - 1) % n], b = h[((y + 1) % n) * n + x] - h[((y + n - 1) % n) * n + x]; let nx = -a * 5.0, ny = -b * 5.0, nz = 1; const l = Math.hypot(nx, ny, nz); const k = (y * n + x) * 4; d[k] = (nx / l * 0.5 + 0.5) * 255; d[k + 1] = (ny / l * 0.5 + 0.5) * 255; d[k + 2] = (nz / l * 0.5 + 0.5) * 255; d[k + 3] = 255; }
    const t = new THREE.DataTexture(d, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.needsUpdate = true; T.cloth = t; return t;
  }
  function hairTex(kind) { // 0 afro-textured · 1 straight strands · 2 coils — alpha carries the dissolve noise for soft hair edges
    if (T['hair' + kind]) return T['hair' + kind]; const n = 128, d = new Uint8Array(n * n * 4); const pts = []; if (kind === 2) { const R = C.rng32(77); for (let i = 0; i < 64; i++) pts.push([((i % 8) + 0.15 + R() * 0.7) / 8, (Math.floor(i / 8) + 0.15 + R() * 0.7) / 8]); }
    const pn = (u, v, f, s) => { const a = vnoise(u * f, v * f, s), b = vnoise((u - 1) * f, v * f, s), c = vnoise(u * f, (v - 1) * f, s), e = vnoise((u - 1) * f, (v - 1) * f, s); return lerp(lerp(a, b, u), lerp(c, e, u), v); };
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const u = x / n, v = y / n; let q, al = pn(u, v, 26, 9) * 0.6 + pn(u, v, 48, 4) * 0.4;
      if (kind === 1) { const a = vnoise(u * 34, v * 3, 1), b = vnoise((u - 1) * 34, v * 3, 1); q = 0.45 + 0.75 * lerp(a, b, u); al = lerp(vnoise(u * 44, v * 5, 6), vnoise((u - 1) * 44, v * 5, 6), u); }
      else if (kind === 2) { let m1 = 9, m2 = 9; for (const p of pts) { let dx = Math.abs(u - p[0]), dy = Math.abs(v - p[1]); if (dx > 0.5) dx = 1 - dx; if (dy > 0.5) dy = 1 - dy; const l = dx * dx + dy * dy; if (l < m1) { m2 = m1; m1 = l; } else if (l < m2) m2 = l; } q = 0.22 + 1.05 * sstep(0.0, 0.055, Math.sqrt(m2) - Math.sqrt(m1)) * (0.8 + 0.3 * pn(u, v, 20, 2)); }
      else q = 0.35 + 0.95 * pn(u, v, 12, 5);
      const k = (y * n + x) * 4, g = clamp(q * 200, 0, 255); d[k] = d[k + 1] = d[k + 2] = g; d[k + 3] = clamp(0.70 + 0.34 * al, 0, 1) * 255; }
    const t = new THREE.DataTexture(d, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.needsUpdate = true; T['hair' + kind] = t; return t;
  }

  // ── athletic block numerals drawn as vector strokes (same look on every phone)
  const DIG = { 0: [[0, 0, 1, 0, 1, 1.6, 0, 1.6, 'z']], 1: [[0.12, 0.30, 0.55, 0, 0.55, 1.6], [0.08, 1.6, 1.0, 1.6]], 2: [[0, 0.28, 0, 0, 1, 0, 1, 0.78, 0, 1.6, 1.05, 1.6]], 3: [[0, 0.20, 0, 0, 1, 0, 1, 1.6, 0, 1.6, 0, 1.36], [0.34, 0.78, 1, 0.78]], 4: [[0.72, 1.78, 0.72, 0, 0, 1.06, 1.12, 1.06]], 5: [[1, 0, 0, 0, 0, 0.66, 1, 0.66, 1, 1.6, 0, 1.6, 0, 1.34]], 6: [[1, 0.26, 1, 0, 0, 0, 0, 1.6, 1, 1.6, 1, 0.72, 0.1, 0.72]], 7: [[0, 0.22, 0, 0, 1, 0, 0.42, 1.78]], 8: [[0, 0, 1, 0, 1, 1.6, 0, 1.6, 'z'], [0, 0.78, 1, 0.78]], 9: [[0, 1.34, 0, 1.6, 1, 1.6, 1, 0, 0, 0, 0, 0.88, 0.9, 0.88]] };
  function drawNumber(c, num, cx, cy, h, sx, fill, line) { // centred, h = digit height in px
    const s = String(num); const u = h / 2.0; const w = u * 1.0, gap = u * 0.50, adv = (w + gap) * sx; const tot = s.length * adv - gap * sx; c.save(); c.translate(cx - tot / 2, cy - h / 2 + u * 0.2);
    for (let p = 0; p < 2; p++) { c.save(); for (const ch of s) { const G = DIG[ch]; if (G) { c.save(); c.scale(sx, 1); c.beginPath(); G.forEach(path => { for (let i = 0; i < path.length; i += 2) { if (path[i] === 'z') { c.closePath(); break; } const X = path[i] * w, Y = path[i + 1] * u; i ? c.lineTo(X, Y) : c.moveTo(X, Y); } }); c.restore(); c.lineJoin = 'bevel'; c.lineCap = 'butt'; c.lineWidth = (p ? 0.36 : 0.56) * u * (0.5 + 0.5 * sx); c.strokeStyle = p ? fill : line; c.stroke(); } c.translate(adv, 0); } c.restore(); }
    c.restore();
  }

  // ───────────────────────── torso atlas (skin + jersey) ─────────────────────────
  let MASKS = {};
  function masks(W, H, tee) {
    const key = W + 'x' + H + (tee ? 't' : ''); if (MASKS[key]) return MASKS[key];
    const mk = () => { const q = document.createElement('canvas'); q.width = W; q.height = H; return q; }; const m = mk(), c = m.getContext('2d'); const id = c.createImageData(W, H), d = id.data;
    for (let y = 0; y < H; y++) { const t = lerp(1.30, -0.10, 1 - y / (H - 1)) , tt = lerp(-0.10, 1.30, 1 - (y + 0.5) / H); for (let x = 0; x < W; x++) { const a = PI / 2 - ((x + 0.5) / W) * 2 * PI; const v = tt < 0.60 ? 1 : jerseyMask(tt, a, tee); const k = (y * W + x) * 4; d[k] = d[k + 1] = d[k + 2] = 255; d[k + 3] = v * 255; } } c.putImageData(id, 0, 0);
    const er = (rad) => { const e = mk(), q = e.getContext('2d'); q.drawImage(m, 0, 0); q.globalCompositeOperation = 'destination-in'; for (let i = 0; i < 14; i++) { const an = i / 14 * 2 * PI, dx = Math.round(Math.cos(an) * rad), dy = Math.round(Math.sin(an) * rad); const sh = mk(), sc = sh.getContext('2d'); for (let o = -1; o <= 1; o++) sc.drawImage(m, dx + o * W, dy); if (dy < 0) sc.fillRect(0, H + dy, W, -dy); q.drawImage(sh, 0, 0); } return e; };
    const band = (a, b) => { const e = mk(), q = e.getContext('2d'); q.drawImage(a, 0, 0); q.globalCompositeOperation = 'destination-out'; q.drawImage(b, 0, 0); return e; };
    const r1 = Math.max(2, W / 1024 * 9), e1 = er(r1), e2 = er(r1 * 1.9); return (MASKS[key] = { m, t1: band(m, e1), t2: band(e1, e2) });
  }
  const NARROW = '"Arial Narrow","Roboto Condensed","HelveticaNeue-CondensedBold","Helvetica Neue","Noto Sans KR",Arial,sans-serif';
  function paintTorso(spec, W) {
    const H = Math.round(W * 0.66), K = spec.kit || {}; const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const c = cv.getContext('2d'); const S = W / 1024; const M = masks(W, H, spec.tee); const Y = t => (1 - (t + 0.10) / 1.40) * H; const FX = W * 0.25, BX = W * 0.75, SXY = (W / 3.77) / (H / (1.40 * 2.27));
    const sk = C.bodySkin(spec.skin); c.fillStyle = hexOf(sk); c.fillRect(0, 0, W, H);
    // skin relief: collar bones, sternum notch, traps
    c.save(); c.filter = 'none'; const soft = (x, y, rx, ry, col, a) => { c.save(); c.translate(x, y); c.scale(rx, ry); const g = c.createRadialGradient(0, 0, 0, 0, 0, 1); g.addColorStop(0, col.replace('A', a)); g.addColorStop(1, col.replace('A', 0)); c.fillStyle = g; c.fillRect(-1, -1, 2, 2); c.restore(); };
    const dk = 'rgba(20,6,2,A)', lt = 'rgba(255,225,195,A)'; for (const s of [-1, 1]) { for (let i = 0; i < 7; i++) { const f = i / 6; soft(FX + s * lerp(26, 150, f) * S, Y(lerp(0.905, 0.925, f)), 34 * S, 9 * S, dk, 0.10); soft(FX + s * lerp(26, 150, f) * S, Y(lerp(0.925, 0.945, f)), 34 * S, 8 * S, lt, 0.05); } soft(FX + s * 92 * S, Y(0.985), 46 * S, 34 * S, dk, 0.10); } soft(FX, Y(0.905), 20 * S, 26 * S, dk, 0.20); soft(FX, Y(1.12), W * 0.13, 60 * S, dk, 0.22); soft(0, Y(0.70), 90 * S, 70 * S, dk, 0.25); soft(W / 2, Y(0.70), 90 * S, 70 * S, dk, 0.25); soft(W, Y(0.70), 90 * S, 70 * S, dk, 0.25); soft(BX, Y(0.90), 16 * S, 110 * S, dk, 0.12);
    c.restore();
    if (spec.bare) { const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t; }
    // jersey layer
    const J = document.createElement('canvas'); J.width = W; J.height = H; const j = J.getContext('2d'); const base = K.base || '#1d428a', trim = K.trim || '#ffc72c', txt = K.text || '#ffffff', line = K.line || trim; j.fillStyle = base; j.fillRect(0, 0, W, H);
    if (K.ref) { j.fillStyle = '#a3a9b1'; j.fillRect(0, 0, W, H); j.fillStyle = '#1a1c21'; for (const x of [0, W / 2, W]) j.fillRect(x - W * 0.055, 0, W * 0.11, H); if (spec.num !== undefined && spec.num !== '') drawNumber(j, spec.num, BX, Y(0.66), 120 * S, SXY, '#1a1c21', '#a3a9b1'); }
    else if (!K.plain) { // side panels
      const pw = W * 0.046; const side = K.side || trim; for (const x of [0, W / 2, W]) { j.fillStyle = side; j.beginPath(); j.moveTo(x - pw * 1.25, H); j.lineTo(x - pw * 0.75, Y(0.45)); j.lineTo(x - pw * 0.55, Y(0.66)); j.lineTo(x + pw * 0.55, Y(0.66)); j.lineTo(x + pw * 0.75, Y(0.45)); j.lineTo(x + pw * 1.25, H); j.fill(); j.fillStyle = K.side2 || txt; j.globalAlpha = 0.9; j.fillRect(x - pw * 0.10, Y(0.64), pw * 0.20, H); j.globalAlpha = 1; } }
    if (!K.ref) {
      const nh = 132 * S; if (spec.num !== undefined && spec.num !== null && spec.num !== '') { drawNumber(j, spec.num, FX, Y(0.560), nh, SXY, txt, line); drawNumber(j, spec.num, BX, Y(0.61), nh * 1.42, SXY, txt, line); }
      const fit = (s, x, y, px, max, col, ol, sp) => { j.save(); j.translate(x, y); j.font = '800 ' + Math.round(px) + 'px ' + NARROW; let w = 0; const ls = (sp || 0) * px; for (const ch of s) w += j.measureText(ch).width + ls; w -= ls; const k = Math.min(SXY, max / w); j.scale(k, 1); j.textBaseline = 'middle'; j.textAlign = 'left'; let cx = -w / 2; for (const ch of s) { if (ol) { j.lineWidth = px * 0.16; j.lineJoin = 'round'; j.strokeStyle = ol; j.strokeText(ch, cx, 0); } j.fillStyle = col; j.fillText(ch, cx, 0); cx += j.measureText(ch).width + ls; } j.restore(); };
      if (K.word) { const words = K.word.split('|'); if (words.length > 1) { fit(words[0], FX, Y(0.755), 34 * S, 215 * S, txt, line !== base ? line : null, 0.05); fit(words[1], FX, Y(0.695), 44 * S, 215 * S, txt, line !== base ? line : null, 0.05); } else fit(K.word, FX, Y(0.725), 54 * S, 225 * S, txt, line !== base ? line : null, 0.05); }
      if (spec.back) fit(spec.back, BX, Y(0.838), 44 * S, 196 * S, txt, null, 0.07);
    }
    j.globalCompositeOperation = 'destination-in'; j.drawImage(M.m, 0, 0); j.globalCompositeOperation = 'source-over';
    const tb = document.createElement('canvas'); tb.width = W; tb.height = H; const q = tb.getContext('2d'); const paintBand = (mask, col) => { q.globalCompositeOperation = 'source-over'; q.clearRect(0, 0, W, H); q.drawImage(mask, 0, 0); q.globalCompositeOperation = 'source-in'; q.fillStyle = col; q.fillRect(0, 0, W, H); j.drawImage(tb, 0, 0); }; if (!K.plain) paintBand(M.t1, K.ref ? '#15171b' : trim); if (!K.ref && !K.plain) paintBand(M.t2, K.trim2 || txt);
    c.save(); c.shadowColor = 'rgba(0,0,0,0.75)'; c.shadowBlur = 11 * S; c.shadowOffsetY = 2 * S; c.drawImage(J, 0, 0); c.restore(); c.drawImage(J, 0, 0);
    // baked cloth shading
    const gr = c.createLinearGradient(0, Y(0.45), 0, H); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.20)'); c.fillStyle = gr; c.fillRect(0, 0, W, H);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.wrapS = THREE.RepeatWrapping; return t;
  }
  function paintShorts(K, W) {
    const key = [K.base, K.trim, K.side, K.side2, K.text, K.ref ? 1 : 0, W].join('|'); T.sh = T.sh || {}; if (T.sh[key]) return T.sh[key]; const H = W / 2; const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const c = cv.getContext('2d'); const base = K.ref ? '#17191e' : K.base, side = K.side || K.trim; c.fillStyle = base; c.fillRect(0, 0, W, H);
    if (!K.ref) { const st = (x, w) => { c.fillStyle = side; c.fillRect(x - w / 2, 0, w, H); c.fillStyle = K.side2 || K.text || '#fff'; c.fillRect(x - w * 0.07, 0, w * 0.14, H); }; for (const x of [0, 0.25, 0.5]) st(x * W, W * 0.045); for (const x of [0.5, 1.0]) { st(x * W, W * 0.068); } c.fillStyle = base; c.fillRect(W * 0.01, 0, 0, 0); c.fillStyle = K.trim; c.fillRect(W / 2, H - H * 0.045, W / 2, H * 0.045); c.fillStyle = K.text || '#fff'; c.fillRect(W / 2, H - H * 0.062, W / 2, H * 0.014); c.fillStyle = K.trim; c.fillRect(0, 0, W / 2, H * 0.085); c.fillStyle = 'rgba(0,0,0,.25)'; for (let i = 0; i < 60; i++) c.fillRect(i * W / 120, 0, 1, H * 0.085); }
    else { c.fillStyle = '#0d0e11'; c.fillRect(0, 0, W / 2, H * 0.09); }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.wrapS = THREE.RepeatWrapping; T.sh[key] = t; return t;
  }

  // ───────────────────────── materials ─────────────────────────
  const SSS = '#include <lights_fragment_end>\n{ float nv_=1.0-saturate(dot(normal,normalize(vViewPosition))); reflectedLight.indirectDiffuse += diffuseColor.rgb*vec3(.60,.24,.14)*nv_*nv_*nv_*SK_; }';
  function headMat(map) {
    const m = new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 1, metalness: 0, envMapIntensity: 0.9 });
    m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(.96,.16,sampledDiffuseColor.a);').replace('#include <lights_fragment_end>', SSS.replace('SK_', 'smoothstep(.3,.45,sampledDiffuseColor.a)*.9')); }; m.customProgramCacheKey = () => 'h3head'; return m;
  }
  function limbMat() { if (T.limbM) return T.limbM; const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.50, metalness: 0, envMapIntensity: 0.9 }); m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_end>', SSS.replace('SK_', '.8')); }; m.customProgramCacheKey = () => 'h3limb'; return m; }
  function clothMat(map, o) {
    const m = new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.80, metalness: 0, normalMap: clothNormal(), normalScale: new THREE.Vector2(0.55, 0.55), envMapIntensity: 0.65 }); m.normalMap = clothNormal();
    const torso = !!(o && o.torso);
    m.onBeforeCompile = s => {
      s.vertexShader = s.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n vNormalMapUv = uv*vec2(' + (torso ? '3.0,2.0' : '5.0,1.5') + ');');
      if (torso) { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aJ; varying float vJ;').replace('#include <begin_vertex>', '#include <begin_vertex>\n vJ=aJ;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vJ;').replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps.replace('mapN.xy *= normalScale;', 'mapN.xy *= normalScale*smoothstep(.3,.8,vJ);')).replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(.50,.80,smoothstep(.35,.65,vJ));').replace('#include <lights_fragment_end>', SSS.replace('SK_', '(1.0-smoothstep(.35,.65,vJ))*.8')); }
    }; m.customProgramCacheKey = () => torso ? 'h3torso' : 'h3cloth'; return m;
  }
  const shoeMat = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.02, envMapIntensity: 0.9 });
  const hairMat = (kind) => new THREE.MeshStandardMaterial({ vertexColors: true, map: hairTex(kind), alphaTest: 0.5, roughness: kind === 1 ? 0.56 : 0.88, metalness: 0, envMapIntensity: kind === 1 ? 0.7 : 0.45 });

  // ───────────────────────── IK helpers (no allocation) ─────────────────────────
  const V = () => new THREE.Vector3(), Q4 = () => new THREE.Quaternion(); const AX = new THREE.Vector3(1, 0, 0), AY = new THREE.Vector3(0, 1, 0), AZ = new THREE.Vector3(0, 0, 1); const _m = new THREE.Matrix4(), _x = V(), _y = V(), _z = V(), _a = V(), _b = V(), _c = V(), _d = V(), _e = V(), _q = Q4(), _q2 = Q4(), _q3 = Q4(), _h = V(), _s = V(), _t = V();
  const basisQ = (x, y, z, out) => { _m.makeBasis(x, y, z); return out.setFromRotationMatrix(_m); };
  const ypr = (out, yaw, pitch, roll) => { out.setFromAxisAngle(AY, -yaw); _q.setFromAxisAngle(AZ, -pitch); out.multiply(_q); _q.setFromAxisAngle(AX, roll); return out.multiply(_q); };

  function newPose(M) {
    const hand = s => ({ x: 0.15, y: M.hipY - 0.05, z: s * (M.shW + 0.12), ex: -1, ey: -0.2, ez: s * 0.35, fx: 0.1, fy: -1, fz: 0, px: 0, py: 0, pz: -s, w: 0, curl: 0.45 });
    const foot = s => ({ x: 0, y: M.ankY, z: s * M.hipW * 1.15, yaw: s * 0.16, pitch: 0, toe: 0 });
    return { hx: 0, hy: M.hipY, hz: 0, yaw: 0, pitch: 0, roll: 0, sp: 0.04, sy: 0, sr: 0, ly: 0, lp: 0, h: [hand(1), hand(-1)], f: [foot(1), foot(-1)], kn: 0.0 };
  }

  let UID = 0;
  class Human {
    constructor(spec, ctx) {
      this.spec = spec; this.ctx = ctx; const Q = ctx.Q; const B = buildBody(spec, Q); this.M = B.M; const M = B.M, BP = B.BP; this.uid = UID++;
      this.root = new THREE.Group(); this.root.name = 'human'; this.bones = BN.map(n => { const b = new THREE.Bone(); b.name = n; return b; });
      const inv = []; BN.forEach((n, i) => { const p = PARENT[n], b = this.bones[i]; if (p) { this.bones[BI[p]].add(b); b.position.set(BP[n][0] - BP[p][0], BP[n][1] - BP[p][1], BP[n][2] - BP[p][2]); } else { this.root.add(b); b.position.set(BP[n][0], BP[n][1], BP[n][2]); } inv.push(new THREE.Matrix4().makeTranslation(-BP[n][0], -BP[n][1], -BP[n][2])); });
      this.BP = BP; this.skel = new THREE.Skeleton(this.bones, inv); this.meshes = []; const id = new THREE.Matrix4();
      const add = (geo, mat, o) => { const m = new THREE.SkinnedMesh(geo, mat); m.bind(this.skel, id); m.frustumCulled = false; m.castShadow = !(o && o.noShadow); m.receiveShadow = true; this.root.add(m); this.meshes.push(m); return m; };
      this.limb = add(B.limb, limbMat());
      const tg = B.torso, pos = tg.attributes.position, uv = tg.attributes.uv; const aj = new Float32Array(pos.count); if (!spec.bare) for (let i = 0; i < pos.count; i++) { const t = lerp(-0.10, 1.30, uv.getY(i)), a = PI / 2 - uv.getX(i) * 2 * PI; aj[i] = t < 0.6 ? 1 : jerseyMask(t, a, spec.tee); } tg.setAttribute('aJ', new THREE.BufferAttribute(aj, 1));
      this.torso = add(tg, clothMat(paintTorso(spec, Q.torTex), { torso: true })); this.shorts = add(B.shorts, clothMat(paintShorts(spec.kit || { base: '#222', trim: '#fff' }, 512))); this.shoes = add(B.shoes, shoeMat());
      // head group (inches → feet)
      const hg = this.headG = new THREE.Group(); hg.scale.setScalar(M.headS); hg.position.set(0.085 - BP.head[0], M.headCY - BP.head[1], 0); this.bones[BI.head].add(hg);
      const geo = this.headGeo = buildHead(spec, Q); this.rt = ctx.painter.paint(spec, geo, Q.headTex); const hm = this.head = new THREE.Mesh(geo, headMat(this.rt.texture)); hm.castShadow = true; hm.receiveShadow = true; hg.add(hm); this.meshes.push(hm);
      const hr = buildHair(spec, geo, Q); if (hr) { const mm = this.hair = new THREE.Mesh(hr, hairMat(geo.userData.style.paint.pat === 3 ? 1 : geo.userData.style.coil ? 2 : 0)); mm.castShadow = true; mm.receiveShadow = false; hg.add(mm); this.meshes.push(mm); }
      if (spec.band) { const bm = new THREE.Mesh(buildBand(geo, spec.band === true ? '#f4f5f7' : spec.band, { extra: geo.userData.style.shell ? 0.10 : 0 }), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 })); bm.castShadow = true; hg.add(bm); this.meshes.push(bm); }
      geo.userData.sculpt = null; this.pose = newPose(M); this.qH = Q4(); this.qS = Q4(); this.qC = Q4(); this.qHead = Q4(); this.palm = [V(), V()]; this.wrist = [V(), V()]; this.headPos = V(); this.chestPos = V(); this.hipPos = V(); this.BPA = ['R', 'L'].map(n => [BP['arm' + n][0] - BP['clav' + n][0], BP['arm' + n][1] - BP['clav' + n][1], BP['arm' + n][2] - BP['clav' + n][2]]); this.hemLag = [0, 0, 0, 0]; this.solve();
    }
    // character-space solve: hips/spine → look → legs (IK) → arms (IK) → fingers
    solve() { this.solveTorso(); this.solveLimbs(); }
    shoulder(i, out) { const n = i ? 'L' : 'R', cl = this.bones[BI['clav' + n]].position, ar = this.BPA[i]; return out.set(cl.x + ar[0], cl.y + ar[1], cl.z + ar[2]).applyQuaternion(this.qC).add(this.chestPos); }
    solveTorso() {
      const P = this.pose, B = this.bones, M = this.M; const hips = B[BI.hips]; hips.position.set(P.hx, P.hy, P.hz); ypr(this.qH, P.yaw, P.pitch, P.roll); hips.quaternion.copy(this.qH);
      const sp = B[BI.spine], ch = B[BI.chest]; ypr(_q2, P.sy * 0.42, P.sp * 0.45, P.sr * 0.45); sp.quaternion.copy(_q2); this.qS.copy(this.qH).multiply(_q2); ypr(_q2, P.sy * 0.58, P.sp * 0.55, P.sr * 0.55); ch.quaternion.copy(_q2); this.qC.copy(this.qS).multiply(_q2);
      const hipP = _h.copy(hips.position); _a.copy(sp.position).applyQuaternion(this.qH).add(hipP); _b.copy(ch.position).applyQuaternion(this.qS).add(_a); const chestP = this.chestPos.copy(_b); this.hipPos.copy(hipP);
      // head: requested yaw / pitch in character space
      ypr(_q2, P.ly, P.lp, 0); _q3.copy(this.qC).invert().multiply(_q2); const nk = B[BI.neck], hd = B[BI.head]; _q.identity(); nk.quaternion.copy(_q).slerp(_q3, 0.42); _q.copy(nk.quaternion).invert().multiply(_q3); hd.quaternion.copy(_q); _a.copy(nk.position).applyQuaternion(this.qC).add(chestP); _q.copy(this.qC).multiply(nk.quaternion); this.headPos.copy(hd.position).applyQuaternion(_q).add(_a); _q.multiply(hd.quaternion); this.qHead.copy(_q); _a.copy(this.headG.position).applyQuaternion(_q); this.headPos.add(_a);
    }
    solveLimbs() {
      const P = this.pose, B = this.bones, M = this.M; const hipP = _h.copy(this.hipPos), chestP = this.chestPos;
      // legs
      for (let i = 0; i < 2; i++) {
        const s = i ? -1 : 1, n = i ? 'L' : 'R', F = P.f[i]; const th = B[BI['thigh' + n]], sh = B[BI['shin' + n]], ft = B[BI['foot' + n]], to = B[BI['toe' + n]]; _s.set(0, 0, s * M.hipW).applyQuaternion(this.qH).add(hipP); _t.set(F.x, F.y, F.z); const a = M.thigh, b = M.shin; _d.copy(_t).sub(_s); let d = _d.length() || 1e-4; const mx = (a + b) * 0.9985; if (d > mx) { _t.copy(_s).addScaledVector(_d, mx / d); d = mx; } const mn = Math.abs(a - b) + 0.35; if (d < mn) { _t.copy(_s).addScaledVector(_d, mn / d); d = mn; } _d.copy(_t).sub(_s).divideScalar(d);
        const ky = F.yaw * 0.7 + P.yaw * 0.3 + s * P.kn; _c.set(Math.cos(ky), 0.25, Math.sin(ky)); _c.addScaledVector(_d, -_c.dot(_d)).normalize(); const ca = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1), sa = Math.sqrt(1 - ca * ca); _e.copy(_s).addScaledVector(_d, a * ca).addScaledVector(_c, a * sa); // knee
        _y.copy(_s).sub(_e).normalize(); _x.copy(_c).addScaledVector(_y, -_c.dot(_y)).normalize(); _z.crossVectors(_x, _y); basisQ(_x, _y, _z, _q2); _q3.copy(this.qH).invert().multiply(_q2); th.quaternion.copy(_q3); _y.copy(_e).sub(_t).normalize(); _x.crossVectors(_y, _z); basisQ(_x, _y, _z, _q3); _q.copy(_q2).invert().multiply(_q3); sh.quaternion.copy(_q); ypr(_q2, F.yaw, F.pitch, F.roll || 0); _q.copy(_q3).invert().multiply(_q2); ft.quaternion.copy(_q); to.quaternion.setFromAxisAngle(AZ, F.toe || 0);
        const hm = B[BI['hem' + n]]; _q.setFromAxisAngle(AZ, this.hemLag[i]); hm.quaternion.copy(_q); _q.setFromAxisAngle(AX, this.hemLag[i + 2]); hm.quaternion.multiply(_q);
      }
      // arms
      for (let i = 0; i < 2; i++) {
        const s = i ? -1 : 1, n = i ? 'L' : 'R', H = P.h[i]; const cl = B[BI['clav' + n]], ar = B[BI['arm' + n]], fo = B[BI['fore' + n]], ha = B[BI['hand' + n]]; _a.copy(cl.position).applyQuaternion(this.qC).add(chestP); _t.set(H.x, H.y, H.z);
        _s.copy(ar.position).applyQuaternion(this.qC).add(_a); _d.copy(_t).sub(_s); let d = _d.length() || 1e-4; _b.copy(_d).divideScalar(d); _c.copy(_b).applyQuaternion(_q.copy(this.qC).invert()); const el = clamp((_c.y + 0.25) * 0.42, -0.06, 0.52) * clamp(d / (M.up + M.fo), 0.3, 1), pr = clamp(_c.x * 0.22, -0.16, 0.26) * clamp(d / (M.up + M.fo) * 1.3 - 0.3, 0, 1); _q.setFromAxisAngle(AX, -s * el); _q2.setFromAxisAngle(AY, s * pr); _q2.multiply(_q); cl.quaternion.copy(_q2); _q3.copy(this.qC).multiply(_q2); _s.copy(ar.position).applyQuaternion(_q3).add(_a);
        const a = M.up, b = M.fo; _d.copy(_t).sub(_s); d = _d.length() || 1e-4; const mx = (a + b) * 0.998; if (d > mx) { _t.copy(_s).addScaledVector(_d, mx / d); d = mx; } const mn = 0.55; if (d < mn) { _t.copy(_s).addScaledVector(_d, mn / d); d = mn; } _d.copy(_t).sub(_s).divideScalar(d); _c.set(H.ex, H.ey, H.ez); _c.addScaledVector(_d, -_c.dot(_d)); if (_c.lengthSq() < 1e-4) { _c.set(-0.5, 0, s); _c.addScaledVector(_d, -_c.dot(_d)); } _c.normalize(); const ca = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1), sa = Math.sqrt(1 - ca * ca); _e.copy(_s).addScaledVector(_d, a * ca).addScaledVector(_c, a * sa);
        _y.copy(_s).sub(_e).normalize(); _x.copy(_c).multiplyScalar(-1); _x.addScaledVector(_y, -_x.dot(_y)).normalize(); _z.crossVectors(_x, _y); basisQ(_x, _y, _z, _q2); _q.copy(_q3).invert().multiply(_q2); ar.quaternion.copy(_q); _y.copy(_e).sub(_t).normalize(); _x.crossVectors(_y, _z); basisQ(_x, _y, _z, _q3);
        // hand orientation (blend forearm-aligned ↔ requested)
        if (H.w > 0.001) { _y.set(-H.fx, -H.fy, -H.fz).normalize(); _z.set(H.px, H.py, H.pz).multiplyScalar(-s); _z.addScaledVector(_y, -_z.dot(_y)); if (_z.lengthSq() < 1e-5) _z.set(0, 0, 1); _z.normalize(); _x.crossVectors(_y, _z); basisQ(_x, _y, _z, _q2); _q.copy(_q3).invert().multiply(_q2); const ang = 2 * Math.acos(clamp(Math.abs(_q.w), 0, 1)); let w = H.w; const lim = 1.75; if (ang * w > lim) w = lim / ang; _q2.identity().slerp(_q, w);
          // roll half of the twist into the forearm
          _q.copy(_q2); const tl = Math.hypot(_q.y, _q.w) || 1; _q.set(0, _q.y / tl, 0, _q.w / tl); const tw = 2 * Math.atan2(_q.y, _q.w); let t2 = tw; while (t2 > PI) t2 -= 2 * PI; while (t2 < -PI) t2 += 2 * PI; _q.setFromAxisAngle(AY, t2 * 0.55); _q3.multiply(_q); _q.invert().multiply(_q2); ha.quaternion.copy(_q); } else ha.quaternion.identity();
        _q2.copy(this.qC).multiply(cl.quaternion).multiply(ar.quaternion).invert().multiply(_q3); fo.quaternion.copy(_q2); this.wrist[i].copy(_t); _q3.multiply(ha.quaternion); this.palm[i].set(0, -M.ha * 0.42, 0).applyQuaternion(_q3).add(_t);
        const cu = H.curl, f1 = B[BI['f1' + n]], f2 = B[BI['f2' + n]], tb = B[BI['th' + n]]; f1.quaternion.setFromAxisAngle(AX, s * cu * 1.15); f2.quaternion.setFromAxisAngle(AX, s * cu * 1.35); _q.setFromAxisAngle(AX, s * cu * 0.7); _q2.setFromAxisAngle(AZ, -cu * 0.35); tb.quaternion.copy(_q).multiply(_q2);
      }
    }
    setLayer(l) { this.meshes.forEach(m => m.layers.enable(l)); }
    dispose() { this.meshes.forEach(m => { m.geometry.dispose(); if (m.material.map && m.material.map.isCanvasTexture && !(T.sh && Object.values(T.sh).includes(m.material.map))) m.material.map.dispose(); m.material.dispose(); }); this.rt.dispose(); this.skel.dispose(); }
  }

  // ───────────────────────── arena light environment (image based lighting) ─────────────────────────
  function makeEnv(renderer, o) {
    o = o || {}; const sc = new THREE.Scene(); const box = (w, h, d, x, y, z, col, k) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(x, y, z); sc.add(m); };
    const rb = new THREE.Mesh(new THREE.BoxGeometry(60, 30, 60), new THREE.MeshBasicMaterial({ color: new THREE.Color(o.wall || '#1b2130').multiplyScalar(0.55), side: THREE.BackSide })); rb.position.y = 6; sc.add(rb); box(58, 0.2, 58, 0, -8.5, 0, o.floor || '#b98a58', 0.55); const L = o.light || '#fff6e6';
    for (let i = -2; i <= 2; i++) for (let k = -2; k <= 2; k++) box(3.4, 0.3, 1.5, i * 8.5, 19, k * 8, L, 15); box(50, 2.2, 0.3, 0, 2, -29, '#9fb8ff', 1.6); box(50, 2.2, 0.3, 0, 2, 29, '#ffd9a8', 1.3); box(0.3, 2.2, 50, 29, 2, 0, '#ffe6c8', 1.1); box(0.3, 2.2, 50, -29, 2, 0, '#c8d8ff', 1.1);
    const pm = new THREE.PMREMGenerator(renderer); const rt = pm.fromScene(sc, 0.03, 0.1, 100); pm.dispose(); sc.traverse(x => { if (x.isMesh) { x.geometry.dispose(); x.material.dispose(); } }); return rt.texture;
  }
  Object.assign(C, { QUAL, Human, newPose, makeEnv, paintTorso, paintShorts, drawNumber, clothNormal, hairTex, headMat, ypr, basisQ });
  global.NBA2K_H3 = C;
})(typeof window !== 'undefined' ? window : globalThis);
