/* NBA 2K27 Web v2.1.0 — renderer3d.js
 * Three.js WebGL 3D renderer (r160 local bundle):
 *  - Physical player models from the 11 superstar profiles (height / weight / wingspan / skin / hair / beard / headband)
 *    + face texture slots (uploaded data URL or playerFaces/{id}.jpg via playerFaces/manifest.json)
 *  - Cinematic arena: PCFSoft shadows, volumetric god-ray beams, hardwood sheen + light pools, ACES tone mapping,
 *    fresnel rim light on players, home-court branded floor (emblem / wordmarks / team paint), LED ribbon, scorer table,
 *    courtside benches, 2 moving referees, multi-tier instanced crowd that stands up and bounces on big plays
 *  - Rich procedural animation (run lean, dribble hand sync, crossover/spin/stepback, dunk/layup/floater, shot follow-through,
 *    pump fake, defensive stance/hands-up/block, steal lunge, rebound catch, ankle-breaker stumble) + light particles
 * World mapping: engine (x 0..94, y 0..50, z up in feet) → three (X = x-47, Y = z, Z = y-25).
 */
(function (global) {
  'use strict';
  const D = global.NBA2K_DATA;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const THREE = global.THREE;

  const STATIC = { geos: {}, mats: {}, tex: {}, jerseyCache: {}, faces: {}, manifest: null };
  function geo(key, make) { return STATIC.geos[key] || (STATIC.geos[key] = make()); }
  function mat(key, make) { return STATIC.mats[key] || (STATIC.mats[key] = make()); }
  function lambert(color, opts) { return new THREE.MeshLambertMaterial(Object.assign({ color }, opts || {})); }
  function phong(color, opts) { return new THREE.MeshPhongMaterial(Object.assign({ color }, opts || {})); }
  function standard(color, opts) { return new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.62, metalness: 0.04 }, opts || {})); }
  function basic(color, opts) { return new THREE.MeshBasicMaterial(Object.assign({ color }, opts || {})); }

  // Fresnel rim light injected into Lambert shaders — wraps every player in a cool arena back-light glow.
  function applyRim(material, strength, color) {
    const c = new THREE.Color(color === undefined ? 0x74b6ff : color);
    const str = strength === undefined ? 0.62 : strength;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uRimColor = { value: c };
      shader.uniforms.uRimStr = { value: str };
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uRimColor;\nuniform float uRimStr;')
        .replace('#include <opaque_fragment>',
          '{\n vec3 rN = normalize(vNormal);\n vec3 rV = normalize(vViewPosition);\n float rF = pow(1.0 - clamp(dot(rN, rV), 0.0, 1.0), 2.6);\n totalEmissiveRadiance += uRimColor * rF * uRimStr;\n}\n#include <opaque_fragment>');
    };
    material.customProgramCacheKey = () => 'nba2k_rim';
    return material;
  }

  function hashStr(s) { let h = 2166136261; s = String(s || ''); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return Math.abs(h); }
  const SKIN_TONES = ['#f1c9a5', '#e2b083', '#c99262', '#a87347', '#82552f', '#5c3a20'];
  const HAIR_TONES = ['#15110e', '#241810', '#3a2414', '#4a2d18', '#1a1a22', '#2b2a28'];

  function hexToRgb(hex) {
    const h = String(hex || '#888888').replace('#', '');
    const s = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
    return { r: parseInt(s.slice(0, 2), 16) || 0, g: parseInt(s.slice(2, 4), 16) || 0, b: parseInt(s.slice(4, 6), 16) || 0 };
  }
  function mixHex(a, b, t) {
    const A = hexToRgb(a), B = hexToRgb(b);
    const c = v => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0');
    return '#' + c(lerp(A.r, B.r, t)) + c(lerp(A.g, B.g, t)) + c(lerp(A.b, B.b, t));
  }
  function luma(hex) { const c = hexToRgb(hex); return (0.299 * c.r + 0.587 * c.g + 0.114 * c.b) / 255; }
  function rgba(hex, a) { const c = hexToRgb(hex); return 'rgba(' + c.r + ',' + c.g + ',' + c.b + ',' + a + ')'; }

  // ───────────────────────── face texture slots ─────────────────────────
  // Face photos are mapped on the 3D head. Sources:
  //  1) uploaded photo (data URL) saved from the player card modal
  //  2) assets/faces/{slug}.webp — cropped & skin-feathered from the 11 superstar photos, listed in assets/faces/manifest.json
  function loadFaceManifest(cb) {
    if (STATIC.manifest) { cb(STATIC.manifest); return; }
    if (STATIC._mfPending) { STATIC._mfPending.push(cb); return; }
    STATIC._mfPending = [cb];
    try {
      fetch('assets/faces/manifest.json?ts=' + Date.now(), { cache: 'no-store' })
        .then(r => (r.ok ? r.json() : {}))
        .then(j => { STATIC.manifest = (j && typeof j === 'object') ? j : {}; const q = STATIC._mfPending; STATIC._mfPending = null; q.forEach(fn => { try { fn(STATIC.manifest); } catch (e) { } }); })
        .catch(() => { STATIC.manifest = {}; const q = STATIC._mfPending; STATIC._mfPending = null; q.forEach(fn => { try { fn({}); } catch (e) { } }); });
    } catch (e) { STATIC.manifest = {}; }
  }
  function getFaceState(url) {
    if (!url) return null;
    if (STATIC.faces[url]) return STATIC.faces[url];
    const st = { status: 'loading', tex: null, subs: [] };
    STATIC.faces[url] = st;
    const start = () => {
      try {
        new THREE.TextureLoader().load(url, (tex) => {
          tex.colorSpace = THREE.SRGBColorSpace;
          // front of the head (+X) is at u=0.5: map the whole square photo across the front hemisphere, edges clamp to skin colour
          tex.wrapS = THREE.ClampToEdgeWrapping; tex.wrapT = THREE.ClampToEdgeWrapping;
          // map the square face photo onto the front ±~52° of the head (rest clamps to skin, covered by hair shells)
          tex.repeat.set(1.8, 1.18); tex.offset.set(-0.4, -0.11);
          st.tex = tex; st.status = 'ok';
          st.subs.forEach(fn => { try { fn(tex); } catch (e) { } }); st.subs = [];
        }, undefined, () => { st.status = 'err'; st.subs = []; });
      } catch (e) { st.status = 'err'; }
    };
    if (url.indexOf('data:') === 0 || url.indexOf('assets/') === 0) start();
    else loadFaceManifest(m => { if (m && m[url]) start(); else { st.status = 'err'; st.subs = []; } });
    return st;
  }
  function attachFace(head, headMat, faceUrl, skin) {
    if (!faceUrl) return;
    const st = getFaceState(faceUrl); if (!st) return;
    const makeMat = (tex) => applyRim(new THREE.MeshLambertMaterial({ map: tex, color: 0xffffff }), 0.45);
    const apply = (tex) => { try { head.material = makeMat(tex); } catch (e) { } };
    if (st.status === 'ok') apply(st.tex);
    else if (st.status === 'loading') st.subs.push(apply);
  }

  // ───────────────────────── court texture (Canvas 2D → CanvasTexture) ─────────────────────────
  // One plane covers the court (94×50 ft) + apron margin → 114 × 69 ft textured canvas (20 px/ft)
  const CTX0 = -10, CTY0 = -9.5, CTW = 114, CTH = 69;
  function drawCourtTexture(courtKey, home, away) {
    const ct = D.COURTS.find(c => c.key === courtKey) || D.COURTS[0];
    const hc = (home && home.colors) || { c1: '#1d428a', c2: '#ffc72c' };
    const ac = (away && away.colors) || { c1: '#552583', c2: '#fdb927' };
    const hAbbr = (home && home.abbr) || 'HOME';
    const aAbbr = (away && away.abbr) || 'AWAY';
    const hName = (home && home.name) || ('팀 ' + hAbbr);
    const W = 2280, H = 1380;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const c = cv.getContext('2d');
    const sx = W / CTW, sy = H / CTH;
    const X = v => (v - CTX0) * sx, Y = v => (v - CTY0) * sy;
    // ── apron (out of bounds) : dark with home team tint & big wordmark
    const apronDark = mixHex(ct.apron || '#0f141d', '#05070c', 0.25);
    c.fillStyle = apronDark; c.fillRect(0, 0, W, H);
    const ag = c.createLinearGradient(0, 0, W, H);
    ag.addColorStop(0, rgba(hc.c1, 0.20)); ag.addColorStop(0.5, rgba(hc.c2, 0.05)); ag.addColorStop(1, rgba(hc.c1, 0.16));
    c.fillStyle = ag; c.fillRect(0, 0, W, H);
    // apron geometric accent stripe
    c.fillStyle = rgba(hc.c2, 0.25); c.fillRect(0, Y(-5.6), W, 4); c.fillRect(0, Y(55.4), W, 4);
    if (!ct.street) {
      // apron wordmark on both baselines (outside the lines)
      c.save(); c.textAlign = 'center'; c.textBaseline = 'middle';
      c.font = '900 ' + Math.round(2.5 * sx) + 'px system-ui, "Apple SD Gothic Neo", sans-serif';
      c.fillStyle = rgba(hc.c1, 0.95);
      c.save(); c.translate(X(-5.1), Y(25)); c.rotate(-Math.PI / 2);
      c.strokeStyle = rgba('#000000', 0.55); c.lineWidth = 8; c.strokeText(hName, 0, 0);
      c.fillText(hName, 0, 0); c.restore();
      c.save(); c.translate(X(99.2), Y(25)); c.rotate(Math.PI / 2);
      c.strokeStyle = rgba('#000000', 0.55); c.lineWidth = 8; c.strokeText(hName, 0, 0);
      c.fillText(hName, 0, 0); c.restore();
      // sideline apron text
      c.font = '800 ' + Math.round(1.15 * sx) + 'px system-ui, sans-serif';
      c.fillStyle = rgba('#ffffff', 0.30);
      for (let k = -2; k <= 2; k++) {
        c.fillText('NBA 2K27  ·  ' + hAbbr + ' HOME COURT', X(47 + k * 23), Y(-7.2));
        c.fillText('NBA 2K27  ·  ' + aAbbr + ' vs ' + hAbbr, X(47 + k * 23), Y(57.2));
      }
      c.restore();
    }
    // ── court base
    c.save();
    c.beginPath(); c.rect(X(0), Y(0), X(94) - X(0), Y(50) - Y(0)); c.clip();
    c.fillStyle = ct.floor; c.fillRect(X(0), Y(0), X(94), Y(50));
    if (ct.street) {
      for (let i = 0; i < 3200; i++) {
        const x = X(0) + Math.random() * X(94), y = Y(0) + Math.random() * Y(50), r = 0.6 + Math.random() * 1.8;
        c.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.07)';
        c.fillRect(x, y, r * 2.4, r);
      }
      c.strokeStyle = 'rgba(0,0,0,0.22)'; c.lineWidth = 2;
      for (let i = 0; i < 8; i++) {
        c.beginPath(); let x = Math.random() * W, y = Math.random() * H; c.moveTo(x, y);
        for (let k = 0; k < 6; k++) { x += (Math.random() - 0.5) * 120; y += (Math.random() - 0.5) * 90; c.lineTo(x, y); }
        c.stroke();
      }
    } else if (ct.era && (ct.era === '1984' || ct.era === '1991')) {
      const cell = 2.35 * sx;
      for (let iy = 0; iy < Math.ceil(H / cell); iy++) for (let ix = 0; ix < Math.ceil(W / cell); ix++) {
        if ((ix + iy) % 2 === 0) continue;
        c.fillStyle = 'rgba(0,0,0,0.06)'; c.fillRect(X(0) + ix * cell, Y(0) + iy * cell, cell, cell);
      }
      c.globalAlpha = 0.10; c.fillStyle = '#7a4a1c'; c.fillRect(X(0), Y(0), X(94), Y(50)); c.globalAlpha = 1;
    }
    // hardwood planks
    if (!ct.street) {
      const plankH = sy * 0.92;
      for (let y = Y(0), i = 0; y < Y(50); y += plankH, i++) {
        if (i % 2 === 0) { c.fillStyle = ct.floor2; c.globalAlpha = 0.42; c.fillRect(X(0), y, X(94), plankH); c.globalAlpha = 1; }
        c.fillStyle = 'rgba(40,22,8,0.20)'; c.fillRect(X(0), y, X(94), 1.5);
      }
      c.fillStyle = 'rgba(40,22,8,0.13)';
      for (let row = 0; row < 50; row++) {
        const y = Y(0) + row * plankH, off = (row % 5) * 1.9;
        for (let x = X(0) + off * sx; x < X(94); x += 9.4 * sx) c.fillRect(x, y, 2, plankH);
      }
      // wood grain streaks
      c.globalAlpha = 0.06; c.strokeStyle = '#3a220c'; c.lineWidth = 1;
      for (let i = 0; i < 150; i++) {
        const yy = Y(0) + Math.random() * Y(50), xx = X(0) + Math.random() * X(94);
        c.beginPath(); c.moveTo(xx, yy); c.lineTo(xx + 60 + Math.random() * 140, yy + (Math.random() - 0.5) * 3); c.stroke();
      }
      c.globalAlpha = 1;
      const gr = c.createLinearGradient(X(0), Y(0), X(94), Y(50));
      gr.addColorStop(0, 'rgba(255,255,255,0.10)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.0)'); gr.addColorStop(1, 'rgba(255,255,255,0.06)');
      c.fillStyle = gr; c.fillRect(X(0), Y(0), X(94), Y(50));
    }
    // paint zones (home team color tint)
    [0, 75].forEach((kx, ki) => {
      const dir = ki === 0 ? 1 : -1;
      const hx = ki === 0 ? 5.25 : 88.75;
      c.fillStyle = ct.keyCol; c.globalAlpha = 0.28; c.fillRect(X(kx), Y(17), X(19), Y(16)); c.globalAlpha = 1;
      c.fillStyle = rgba(hc.c1, 0.68); c.fillRect(X(kx), Y(17), X(19), Y(16));
      // key diagonal stripes
      c.save(); c.beginPath(); c.rect(X(kx), Y(17), X(19), Y(16)); c.clip();
      c.globalAlpha = 0.10; c.strokeStyle = '#ffffff'; c.lineWidth = 14;
      for (let i = -30; i < 30; i++) { c.beginPath(); c.moveTo(X(kx + i * 1.6), Y(17)); c.lineTo(X(kx + i * 1.6 + 16), Y(33)); c.stroke(); }
      c.restore(); c.globalAlpha = 1;
      c.strokeStyle = ct.line; c.lineWidth = Math.max(3, sx * 0.16); c.strokeRect(X(kx), Y(17), X(19), Y(16));
      // center of paint small team emblem
      c.save(); c.globalAlpha = 0.38; c.fillStyle = hc.c2; c.font = '900 ' + Math.round(2.6 * sx) + 'px system-ui, sans-serif';
      c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(hAbbr, X(kx + 9.5), Y(25)); c.restore();
      // FT circle + restricted arc
      c.beginPath(); c.arc(X(hx + dir * 13.75), Y(25), X(6), 0, Math.PI * 2); c.stroke();
      c.setLineDash([sx * 0.7, sx * 0.7]); c.beginPath(); c.arc(X(hx + dir * 13.75), Y(25), X(6), Math.PI / 2, Math.PI * 1.5); c.stroke(); c.setLineDash([]);
      c.beginPath(); c.arc(X(hx), Y(25), X(4), 0, Math.PI * 2); c.stroke();
      // 3pt line
      const arcX = Math.sqrt(23.75 * 23.75 - 22 * 22);
      c.beginPath();
      if (dir > 0) { c.moveTo(X(0), Y(3)); c.lineTo(X(hx + arcX), Y(3)); c.moveTo(X(hx + arcX), Y(47)); c.lineTo(X(0), Y(47)); }
      else { c.moveTo(X(94), Y(3)); c.lineTo(X(hx - arcX), Y(3)); c.moveTo(X(hx - arcX), Y(47)); c.lineTo(X(94), Y(47)); }
      c.stroke();
      c.beginPath();
      const a1 = Math.atan2(3 - 25, arcX), a2 = Math.atan2(47 - 25, arcX);
      if (dir > 0) c.arc(X(hx), Y(25), X(23.75), a1, a2, false); else c.arc(X(hx), Y(25), X(23.75), Math.PI - a2, Math.PI - a1, false);
      c.stroke();
      // lane hash marks
      c.lineWidth = Math.max(2, sx * 0.13);
      for (let i = 0; i < 4; i++) {
        const x = hx + dir * (7 + i * 3.5);
        c.beginPath(); c.moveTo(X(x), Y(17)); c.lineTo(X(x), Y(16.0)); c.stroke();
        c.beginPath(); c.moveTo(X(x), Y(33)); c.lineTo(X(x), Y(34.0)); c.stroke();
      }
      // baseline wordmark (full team name, vertical along baseline)
      c.save(); c.translate(X(dir > 0 ? 90.4 : 3.6), Y(25)); c.rotate(dir > 0 ? -Math.PI / 2 : Math.PI / 2);
      c.font = '900 ' + Math.round(1.85 * sx) + 'px system-ui, "Apple SD Gothic Neo", sans-serif';
      c.textAlign = 'center'; c.textBaseline = 'middle';
      const tm = dir > 0 ? home : away;
      const wm = (tm && tm.name) || (dir > 0 ? hAbbr : aAbbr);
      const wc = (tm && tm.colors && tm.colors.c1) || hc.c1;
      c.lineWidth = 10; c.strokeStyle = rgba('#000000', 0.45); c.strokeText(wm, 0, 0);
      c.fillStyle = mixHex(wc, '#ffffff', 0.35); c.fillText(wm, 0, 0);
      c.restore();
    });
    // border + center line + circle
    const lw = Math.max(4, sx * 0.17);
    c.strokeStyle = ct.line; c.lineWidth = lw; c.lineJoin = 'miter';
    c.strokeRect(X(0.25), Y(0.25), X(93.5), Y(49.5));
    c.beginPath(); c.moveTo(X(47), Y(0.25)); c.lineTo(X(47), Y(49.75)); c.stroke();
    c.beginPath(); c.arc(X(47), Y(25), X(6), 0, Math.PI * 2); c.stroke();
    c.beginPath(); c.arc(X(47), Y(25), X(2), 0, Math.PI * 2); c.stroke();
    // ── center-court home emblem (big, procedural, team colors)
    c.save(); c.translate(X(47), Y(25));
    const R = X(6.0);
    // disc
    c.beginPath(); c.arc(0, 0, R, 0, Math.PI * 2);
    const dg = c.createRadialGradient(-R * 0.3, -R * 0.3, R * 0.1, 0, 0, R);
    dg.addColorStop(0, mixHex(hc.c1, '#ffffff', 0.12)); dg.addColorStop(1, mixHex(hc.c1, '#000000', 0.45));
    c.fillStyle = dg; c.fill();
    // outer rings
    c.lineWidth = R * 0.10; c.strokeStyle = hc.c2; c.stroke();
    c.beginPath(); c.arc(0, 0, R * 0.86, 0, Math.PI * 2); c.lineWidth = R * 0.035; c.strokeStyle = rgba('#ffffff', 0.85); c.stroke();
    // geometric emblem: diamond + stars
    c.save(); c.rotate(Math.PI / 4);
    const sq = R * 0.50;
    c.strokeStyle = rgba(hc.c2, 0.55); c.lineWidth = R * 0.03; c.strokeRect(-sq / 2, -sq / 2, sq, sq);
    c.restore();
    const star = (cx, cy, rr, col) => {
      c.beginPath();
      for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rad = i % 2 ? rr * 0.45 : rr; c.lineTo(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad); }
      c.closePath(); c.fillStyle = col; c.fill();
    };
    star(-R * 0.62, -R * 0.42, R * 0.10, hc.c2); star(R * 0.62, -R * 0.42, R * 0.10, hc.c2);
    star(-R * 0.62, R * 0.42, R * 0.10, hc.c2); star(R * 0.62, R * 0.42, R * 0.10, hc.c2);
    // abbr
    c.fillStyle = '#ffffff'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = '900 ' + Math.round(R * 0.56) + 'px system-ui, "Arial Black", sans-serif';
    c.lineWidth = R * 0.05; c.strokeStyle = rgba('#000000', 0.5); c.strokeText(hAbbr, 0, -R * 0.12);
    c.fillText(hAbbr, 0, -R * 0.12);
    // full team name
    c.font = '800 ' + Math.round(R * 0.145) + 'px system-ui, "Apple SD Gothic Neo", sans-serif';
    c.fillStyle = hc.c2;
    c.fillText(hName, 0, R * 0.36);
    c.font = '700 ' + Math.round(R * 0.115) + 'px system-ui, sans-serif';
    c.fillStyle = rgba('#ffffff', 0.78);
    c.fillText('NBA 2K27 · HOME COURT', 0, R * 0.58);
    c.restore();
    // vintage / street tint inside court
    if (ct.era) {
      const tint = { '1984': 'rgba(120,70,20,0.16)', '1991': 'rgba(60,50,120,0.09)', '2003': 'rgba(30,60,120,0.07)', '2010': 'rgba(120,40,40,0.05)', '2015': 'rgba(255,255,255,0.03)' }[ct.era] || 'rgba(0,0,0,0)';
      c.fillStyle = tint; c.fillRect(X(0), Y(0), X(94), Y(50));
    } else if (ct.street) {
      c.fillStyle = 'rgba(242,193,78,0.09)'; c.fillRect(X(0), Y(0), X(94), Y(50));
    }
    c.restore(); // end court clip
    const tex = new THREE.CanvasTexture(cv);
    tex.anisotropy = 4; tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  // sheen: diagonal arena-light reflections sweeping over the hardwood
  function makeSheenTexture() {
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 512;
    const c = cv.getContext('2d');
    c.clearRect(0, 0, 512, 512);
    for (let i = 0; i < 5; i++) {
      const g = c.createLinearGradient(i * 120 - 160, 0, i * 120 + 60, 512);
      g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, 'rgba(255,246,228,' + (0.10 + (i % 2) * 0.06) + ')'); g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g; c.save(); c.transform(1, 0, -0.5, 1, 180, 0); c.fillRect(-420 + i * 150, 0, 90, 900); c.restore();
    }
    const tex = new THREE.CanvasTexture(cv); tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }
  function makeGlowTexture() {
    const cv = document.createElement('canvas'); cv.width = 128; cv.height = 128;
    const c = cv.getContext('2d');
    const g = c.createRadialGradient(64, 64, 2, 64, 64, 62);
    g.addColorStop(0, 'rgba(255,250,235,0.9)'); g.addColorStop(0.35, 'rgba(255,240,210,0.45)'); g.addColorStop(1, 'rgba(255,240,210,0)');
    c.fillStyle = g; c.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  function makeBeamTexture() {
    const cv = document.createElement('canvas'); cv.width = 32; cv.height = 256;
    const c = cv.getContext('2d');
    const g = c.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, 'rgba(255,244,224,0.0)'); g.addColorStop(0.12, 'rgba(255,244,224,0.85)'); g.addColorStop(0.6, 'rgba(255,240,214,0.28)'); g.addColorStop(1, 'rgba(255,240,214,0.0)');
    c.fillStyle = g; c.fillRect(0, 0, 32, 256);
    // soft horizontal falloff
    const hg = c.createLinearGradient(0, 0, 32, 0);
    hg.addColorStop(0, 'rgba(0,0,0,0.9)'); hg.addColorStop(0.5, 'rgba(0,0,0,0)'); hg.addColorStop(1, 'rgba(0,0,0,0.9)');
    c.globalCompositeOperation = 'destination-out'; c.fillStyle = hg; c.fillRect(0, 0, 32, 256);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  function makeStripeTexture() {
    const cv = document.createElement('canvas'); cv.width = 64; cv.height = 64;
    const c = cv.getContext('2d');
    c.fillStyle = '#f3f4f6'; c.fillRect(0, 0, 64, 64);
    c.fillStyle = '#14171d';
    for (let y = 0; y < 64; y += 16) c.fillRect(0, y, 64, 8);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  function makeBallTexture() {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128;
    const c = cv.getContext('2d');
    c.fillStyle = '#e06a25'; c.fillRect(0, 0, 256, 128);
    for (let i = 0; i < 900; i++) { c.fillStyle = 'rgba(0,0,0,' + (Math.random() * 0.09) + ')'; c.fillRect(Math.random() * 256, Math.random() * 128, 1.5, 1.5); }
    c.strokeStyle = '#1a120c'; c.lineWidth = 4;
    c.beginPath(); c.moveTo(0, 64); c.lineTo(256, 64); c.stroke();
    c.beginPath(); c.moveTo(64, 0); c.lineTo(64, 128); c.stroke();
    c.beginPath(); c.moveTo(192, 0); c.lineTo(192, 128); c.stroke();
    c.beginPath(); c.ellipse(128, 64, 44, 64, 0, 0, Math.PI * 2); c.stroke();
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = THREE.RepeatWrapping;
    return tex;
  }
  function makeBlobTexture() {
    const cv = document.createElement('canvas'); cv.width = 64; cv.height = 64;
    const c = cv.getContext('2d');
    const g = c.createRadialGradient(32, 32, 2, 32, 32, 30);
    g.addColorStop(0, 'rgba(0,0,0,0.62)'); g.addColorStop(0.55, 'rgba(0,0,0,0.32)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g; c.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(cv);
  }
  function makeLedTexture(mode, accent, homeName, awayName) {
    const cv = document.createElement('canvas'); cv.width = 2048; cv.height = 64;
    const c = cv.getContext('2d');
    c.fillStyle = '#0a0e15'; c.fillRect(0, 0, 2048, 64);
    c.fillStyle = accent || '#ffd166'; c.font = '900 34px system-ui, sans-serif'; c.textBaseline = 'middle';
    const txt = '  NBA 2K27 · WEB EDITION  ★  ' + (mode || 'AI MATCH') + '  ★  ' + (homeName || 'HOME') + ' vs ' + (awayName || 'AWAY') + '  ★  ';
    let x = 0; while (x < 2048) { c.fillText(txt, x, 34); x += c.measureText(txt).width; }
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = THREE.RepeatWrapping;
    return tex;
  }
  function makeTableTexture(home, away, hc) {
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 96;
    const c = cv.getContext('2d');
    c.fillStyle = '#0b1018'; c.fillRect(0, 0, 1024, 96);
    c.fillStyle = hc.c1; c.fillRect(0, 0, 1024, 8); c.fillRect(0, 88, 1024, 8);
    c.fillStyle = '#ffffff'; c.font = '900 44px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('NBA 2K27  ·  ' + (home || 'HOME') + '  vs  ' + (away || 'AWAY'), 512, 48);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  function makeBackboardTexture() {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 160;
    const c = cv.getContext('2d');
    c.clearRect(0, 0, 256, 160);
    c.fillStyle = 'rgba(210,235,255,0.16)'; c.fillRect(0, 0, 256, 160);
    c.strokeStyle = '#f4f8ff'; c.lineWidth = 10; c.strokeRect(5, 5, 246, 150);
    c.lineWidth = 6; c.strokeRect(88, 78, 80, 62);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }
  function makeNumberTexture(num, color, outline) {
    const key = num + '|' + color + '|' + outline;
    if (STATIC.jerseyCache[key]) return STATIC.jerseyCache[key];
    const cv = document.createElement('canvas'); cv.width = 128; cv.height = 128;
    const c = cv.getContext('2d');
    c.clearRect(0, 0, 128, 128);
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = '900 86px system-ui, Arial, sans-serif';
    c.lineWidth = 12; c.strokeStyle = outline || '#ffffff'; c.strokeText(String(num), 64, 70);
    c.fillStyle = color || '#ffffff'; c.fillText(String(num), 64, 70);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    STATIC.jerseyCache[key] = tex;
    return tex;
  }

  // ───────────────────────── physical articulated player model ─────────────────────────
  // Model local space: feet at y=MODEL_FEET (1.24), head top at 6.56 → MODEL_H = 5.32 units; root scale = heightFt / MODEL_H.
  const MODEL_FEET = 1.24, MODEL_H = 5.32;
  function buildPlayerModel(opts) {
    const skin = opts.skin || '#c99262';
    const hair = opts.hair || '#1a1512';
    const jersey = opts.jersey || opts.c1 || '#e8873a';
    const jersey2 = opts.jersey2 || opts.c2 || '#ffffff';
    const shorts = opts.shorts || jersey;
    const number = opts.number === undefined ? 0 : opts.number;
    const isRef = !!opts.ref;
    const heightFt = opts.heightFt || 6.6667; // 6'8"
    const weightKg = opts.weightKg || (24.5 * Math.pow(heightFt * 0.3048, 2));
    const wingspanFt = opts.wingspanFt || heightFt * 1.01;
    const bmi = weightKg / Math.pow(heightFt * 0.3048, 2);
    const bulk = clamp((bmi - 23.5) / 5.5, -0.35, 1.0);      // Wemby -0.35 (lean) · Jokic ~0.96 (bulky)
    const girth = 1 + bulk * 0.32;                            // torso depth / width
    const shoulderW = 1 + bulk * 0.16 + (opts.shoulderAdj || 0);
    const armRatio = wingspanFt / heightFt;
    const armScale = clamp(1 + (armRatio - 1.02) * 4.5, 0.94, 1.42);
    const limbT = 1 + bulk * 0.36;
    const legT = 1 + bulk * 0.42;
    const headScale = clamp(1.02 - bulk * 0.05, 0.92, 1.06) * (heightFt > 7 ? 0.97 : 1);
    const hairStyle = opts.hairStyle || 'short';
    const beard = opts.beard || 'none';
    const root = new THREE.Group();
    const body = new THREE.Group(); body.position.y = -MODEL_FEET; root.add(body);

    const skinMat = applyRim(standard(skin, { roughness: 0.58, metalness: 0.02 }), 0.62);
    const hairFlat = (hairStyle === 'curls' || hairStyle === 'curlsFade' || hairStyle === 'afro') ? { flatShading: true } : null;
    const M = {
      skin: skinMat,
      hair: standard(hair, Object.assign({ roughness: 0.78, metalness: 0.0 }, hairFlat || {})), hairFlat: hairFlat ? standard(hair, { roughness: 0.78, metalness: 0, flatShading: true }) : null,
      fade: standard(mixHex(hair, skin, 0.45), { roughness: 0.72 }),
      braid: (function () {
        const cv = document.createElement('canvas'); cv.width = 64; cv.height = 64; const c = cv.getContext('2d');
        c.fillStyle = hair; c.fillRect(0, 0, 64, 64);
        c.fillStyle = mixHex(hair, '#000000', 0.45);
        for (let x = 0; x < 64; x += 8) c.fillRect(x, 0, 3, 64);
        c.fillStyle = mixHex(hair, skin, 0.35);
        for (let x = 4; x < 64; x += 8) c.fillRect(x, 0, 1.5, 64);
        const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 2);
        return standard('#ffffff', { map: t, roughness: 0.78 });
      })(),
      jersey: isRef ? standard('#ffffff', { map: makeStripeTexture(), roughness: 0.6 }) : applyRim(standard(jersey, { roughness: 0.52, metalness: 0.03 }), 0.55),
      jersey2: standard(jersey2, { roughness: 0.52 }), shorts: applyRim(standard(isRef ? '#1b1f27' : shorts, { roughness: 0.55, metalness: 0.03 }), 0.5),
      shoe: standard(opts.shoe || (isRef ? '#15181f' : '#f2f4f8'), { roughness: 0.42, metalness: 0.08 }), sole: standard('#1a1d24', { roughness: 0.7 }), black: standard('#12151c'),
      trim: isRef ? standard('#12151c') : standard(jersey2, { roughness: 0.52 })
    };
    // ── rounded / capsule body (v2.1.0 stage 4) — shoulder, waist, chest, calf thickness from height & weight ──
    const chestGeo = geo('chest', () => new THREE.CapsuleGeometry(0.46, 0.5, 6, 14));
    const torso = new THREE.Mesh(chestGeo, M.jersey);
    torso.position.y = 4.86; torso.scale.set(girth * 0.95, 1, shoulderW * 1.02); body.add(torso);
    const shGeo = geo('shoulder', () => new THREE.SphereGeometry(0.2, 12, 9));
    [-1, 1].forEach(sd => {
      const sh = new THREE.Mesh(shGeo, M.jersey);
      sh.position.set(0, 5.32, sd * 0.47 * shoulderW); sh.scale.set(girth * 0.92, 0.95, 1.12); body.add(sh);
    });
    const waistM = new THREE.Mesh(geo('waist', () => new THREE.CapsuleGeometry(0.38, 0.3, 6, 14)), M.jersey);
    waistM.position.y = 4.08; waistM.scale.set(girth * 0.88, 1, shoulderW * 0.84); body.add(waistM);
    const numFx = 0.46 * girth * 0.95 + 0.022;
    if (!isRef) {
      const numGeo = geo('numplane', () => new THREE.PlaneGeometry(0.62, 0.76));
      const ntex = makeNumberTexture(number, luma(jersey) > 0.62 ? '#101418' : '#ffffff', luma(jersey) > 0.62 ? '#ffffff' : '#101418');
      const nmat = new THREE.MeshBasicMaterial({ map: ntex, transparent: true });
      const front = new THREE.Mesh(numGeo, nmat); front.position.set(numFx, 4.88, 0); front.rotation.y = Math.PI / 2; body.add(front);
      const backM = new THREE.Mesh(numGeo, nmat); backM.position.set(-numFx, 4.92, 0); backM.rotation.y = -Math.PI / 2; body.add(backM);
      const nameCv = document.createElement('canvas'); nameCv.width = 384; nameCv.height = 48;
      const nc = nameCv.getContext('2d'); nc.fillStyle = luma(jersey) > 0.62 ? '#101418' : '#ffffff'; nc.font = '800 30px system-ui, sans-serif'; nc.textAlign = 'center'; nc.textBaseline = 'middle';
      const nmTxt = String(opts.name || '').slice(0, 14); nc.fillText(nmTxt, 192, 26);
      const nmTex = new THREE.CanvasTexture(nameCv); nmTex.colorSpace = THREE.SRGBColorSpace;
      const nameMesh = new THREE.Mesh(geo('nameplane', () => new THREE.PlaneGeometry(1.25, 0.17)), new THREE.MeshBasicMaterial({ map: nmTex, transparent: true }));
      nameMesh.position.set(-numFx, 5.32, 0); nameMesh.rotation.y = -Math.PI / 2; body.add(nameMesh);
    } else {
      const wh = new THREE.Mesh(geo('whistle', () => new THREE.BoxGeometry(0.08, 0.16, 0.12)), standard('#d9dde3', { metalness: 0.6, roughness: 0.3 }));
      wh.position.set(numFx + 0.03, 5.02, 0.08); body.add(wh);
    }
    const shortsM = new THREE.Mesh(geo('shorts', () => new THREE.CapsuleGeometry(0.42, isRef ? 0.62 : 0.36, 6, 14)), M.shorts);
    shortsM.position.y = isRef ? 3.36 : 3.58; shortsM.scale.set(girth * 0.96, 1, shoulderW * 0.86); body.add(shortsM);
    const neck = new THREE.Mesh(geo('neck', () => new THREE.CylinderGeometry(0.18, 0.23, 0.26, 10)), M.skin);
    neck.position.y = 5.74; body.add(neck);
    const headG = new THREE.Group(); headG.position.y = 6.12; body.add(headG);
    const head = new THREE.Mesh(geo('head', () => new THREE.SphereGeometry(0.4, 20, 15)), M.skin);
    head.scale.set(headScale, 1.08 * headScale, 0.95 * headScale); headG.add(head);
    // ears (always present)
    const earGeo = geo('ear', () => new THREE.SphereGeometry(0.085, 8, 6));
    [-1, 1].forEach(sd => {
      const ear = new THREE.Mesh(earGeo, M.skin);
      ear.position.set(-0.03 * headScale, -0.02 * headScale, sd * 0.405 * headScale);
      ear.scale.set(0.55, 1.05, 0.75); headG.add(ear);
    });
    // virtual face (eyes · brows · nose · mouth · chin) for players without a photo face texture
    const faceG = new THREE.Group(); headG.add(faceG);
    {
      const eyeW = standard('#f3f1ea', { roughness: 0.35 });
      const dark = standard(mixHex(hair, '#140c08', 0.35), { roughness: 0.5 });
      const lipCol = standard(mixHex(skin, '#7a3a30', 0.55), { roughness: 0.6 });
      const noseMat = standard(mixHex(skin, '#000000', 0.08), { roughness: 0.55 });
      const hs2 = headScale;
      const eyeGeo = geo('eye', () => new THREE.SphereGeometry(0.062, 10, 8));
      const pupGeo = geo('pupil', () => new THREE.SphereGeometry(0.032, 8, 6));
      [-1, 1].forEach(sd => {
        const z = sd * 0.138 * hs2;
        const ex = 0.352 * hs2 * Math.sqrt(Math.max(0.2, 1 - Math.pow(0.06 / 0.432, 2) - Math.pow(z / (0.38 * hs2), 2)));
        const eye = new THREE.Mesh(eyeGeo, eyeW); eye.position.set(ex, 0.06 * hs2, z); eye.scale.set(0.55, 1, 1); faceG.add(eye);
        const pup = new THREE.Mesh(pupGeo, dark); pup.position.set(ex + 0.028 * hs2, 0.06 * hs2, z); pup.scale.set(0.55, 1, 1); faceG.add(pup);
        const brow = new THREE.Mesh(geo('brow', () => new THREE.BoxGeometry(0.02, 0.028, 0.13)), dark);
        brow.position.set(0.338 * hs2, 0.15 * hs2, z); brow.rotation.x = sd * 0.12; faceG.add(brow);
      });
      const nose = new THREE.Mesh(geo('nose', () => new THREE.ConeGeometry(0.055, 0.17, 7)), noseMat);
      nose.rotation.z = -Math.PI / 2; nose.position.set(0.365 * hs2, -0.01 * hs2, 0); faceG.add(nose);
      const mouth = new THREE.Mesh(geo('mouth', () => new THREE.BoxGeometry(0.025, 0.032, 0.15)), lipCol);
      mouth.position.set(0.356 * hs2, -0.16 * hs2, 0); faceG.add(mouth);
      const chin = new THREE.Mesh(geo('chin', () => new THREE.SphereGeometry(0.09, 8, 6)), M.skin);
      chin.position.set(0.3 * hs2, -0.27 * hs2, 0); chin.scale.set(0.9, 0.85, 1.2); faceG.add(chin);
    }
    if (opts.faceUrl) { attachFace(head, M.skin, opts.faceUrl, skin); faceG.visible = false; }

    // hair meshes by style — crown cap + back/side shell so the face (front +X) stays uncovered
    const hs = headScale;
    if (!isRef) {
      const hairMatTop = (hairStyle === 'curls' || hairStyle === 'curlsFade' || hairStyle === 'afro') ? M.hairFlat : M.hair;
      const addCrown = (r, theta, mat, yOff) => {
        const cap = new THREE.Mesh(new THREE.SphereGeometry(0.42 * r, 14, 7, 0, Math.PI * 2, 0, Math.PI * theta), mat);
        cap.scale.set(1.02 * hs, 1.06 * hs, 0.99 * hs); cap.position.y = (yOff || 0.0); headG.add(cap);
      };
      const addShell = (r, mat, t0, t1, phiSpan) => {
        const span = phiSpan === undefined ? 0.64 : phiSpan; // half-span around the back (phi=0 is -X)
        const sh = new THREE.Mesh(new THREE.SphereGeometry(0.42 * r, 14, 8, -Math.PI * span, Math.PI * span * 2, Math.PI * t0, Math.PI * (t1 - t0)), mat);
        sh.scale.set(1.02 * hs, 1.055 * hs, 0.99 * hs); headG.add(sh);
      };
      if (hairStyle === 'short') {
        addCrown(1.035, 0.285, M.hair); addShell(1.035, M.hair, 0.25, 0.70);
      } else if (hairStyle === 'fade') {
        addCrown(1.03, 0.275, M.hair); addShell(1.03, M.fade, 0.25, 0.58);
      } else if (hairStyle === 'curls') {
        addCrown(1.09, 0.36, M.hairFlat); addShell(1.08, M.hairFlat, 0.24, 0.66);
      } else if (hairStyle === 'curlsFade') {
        addCrown(1.07, 0.33, M.hairFlat); addShell(1.065, M.fade, 0.24, 0.56);
      } else if (hairStyle === 'afro') {
        addCrown(1.22, 0.34, M.hairFlat, 0.05); addShell(1.24, M.hairFlat, 0.16, 0.74, 0.68);
      } else if (hairStyle === 'braids') {
        addCrown(1.035, 0.285, M.braid); addShell(1.035, M.braid, 0.25, 0.66);
        // raised cornrow ridges across the crown
        const bgeo = geo('braid', () => new THREE.BoxGeometry(0.62, 0.05, 0.055));
        [-0.24, -0.12, 0.0, 0.12, 0.24].forEach(z => {
          const b = new THREE.Mesh(bgeo, M.hair);
          b.position.set(-0.04, (Math.sqrt(Math.max(0.01, 0.42 * 0.42 - z * z)) + 0.03) * hs, z * hs);
          b.rotation.x = 0; b.scale.set(1, 1, 1); headG.add(b);
        });
      }
      // facial hair — lower face only (mouth/chin/jaw); skipped when a photo face texture already shows the beard
      if (!opts.faceUrl && beard === 'full') {
        const bd = new THREE.Mesh(geo('beardFull', () => new THREE.SphereGeometry(0.411, 14, 6, Math.PI - 0.82, 1.64, Math.PI * 0.625, Math.PI * 0.235)), M.hair);
        bd.scale.set(1.03 * hs, 1.085 * hs, 0.975 * hs); headG.add(bd);
      } else if (!opts.faceUrl && beard === 'chin') {
        const bd = new THREE.Mesh(geo('beardChin', () => new THREE.SphereGeometry(0.408, 12, 5, Math.PI - 0.5, 1.0, Math.PI * 0.67, Math.PI * 0.19)), M.hair);
        bd.scale.set(1.025 * hs, 1.08 * hs, 0.97 * hs); headG.add(bd);
      }
    }
    if (opts.accessory === 'headband') {
      const hb = new THREE.Mesh(geo('headband', () => new THREE.CylinderGeometry(0.415, 0.415, 0.1, 16, 1, true)), lambert('#f5f5f5', { side: THREE.DoubleSide }));
      hb.scale.set(hs, 1, hs * 0.94); hb.position.y = 0.14; headG.add(hb);
    }

    // arms: pivot at shoulder (y=5.42, z=±0.63*shoulderW) — capsule limbs
    const sleeveGeo = geo('sleeve', () => new THREE.CapsuleGeometry(0.14, 0.08, 4, 10));
    const armGeo = geo('arm', () => new THREE.CapsuleGeometry(0.12, 0.64, 5, 12));
    const foreGeo = geo('fore', () => new THREE.CapsuleGeometry(0.105, 0.56, 5, 12));
    const handGeo = geo('hand', () => new THREE.SphereGeometry(0.16, 10, 8));
    function arm(side) {
      const g = new THREE.Group(); g.position.set(0, 5.36, side * 0.6 * shoulderW);
      g.scale.y = armScale;
      const slv = new THREE.Mesh(sleeveGeo, M.jersey); slv.position.y = -0.16; slv.scale.set(limbT, 1, limbT); g.add(slv);
      const up = new THREE.Mesh(armGeo, M.skin); up.position.y = -0.46; up.scale.set(limbT, 1, limbT * 0.95); g.add(up);
      const fg = new THREE.Group(); fg.position.y = -0.9; g.add(fg);
      const fo = new THREE.Mesh(foreGeo, M.skin); fo.position.y = -0.38; fo.scale.set(limbT * 0.86, 1, limbT * 0.84); fg.add(fo);
      const hd = new THREE.Mesh(handGeo, M.skin); hd.position.y = -0.84; hd.scale.set(limbT * (1 + (armScale - 1) * 0.35), 1, limbT * (1 + (armScale - 1) * 0.35)); fg.add(hd);
      if (opts.accessory === 'armband' && side < 0) {
        const ab = new THREE.Mesh(geo('armband', () => new THREE.CylinderGeometry(0.15, 0.15, 0.14, 12)), standard('#f5f5f5', { roughness: 0.5 }));
        ab.position.y = -0.42; ab.scale.set(limbT, 1, limbT); g.add(ab);
      }
      g.userData.fore = fg;
      body.add(g);
      return g;
    }
    const armL = arm(1), armR = arm(-1);
    // legs: pivot at hip (y=3.32, z=±0.29*shoulderW*0.95) — rounded thighs, calves with a visible bulge
    const thighGeo = geo('thigh', () => new THREE.CapsuleGeometry(0.19, 0.52, 5, 12));
    const calfGeo = geo('calf', () => new THREE.CapsuleGeometry(0.125, 0.66, 5, 12));
    const shoeGeo = geo('shoe', () => new THREE.CapsuleGeometry(0.155, 0.32, 4, 10));
    const sockGeo = geo('sock', () => new THREE.CylinderGeometry(0.125, 0.135, 0.2, 10));
    function leg(side) {
      const g = new THREE.Group(); g.position.set(0, 3.32, side * 0.29 * shoulderW * 0.95);
      const th = new THREE.Mesh(thighGeo, isRef ? M.shorts : M.skin); th.position.y = -0.45; th.scale.set(legT, 1, legT); g.add(th);
      const fg = new THREE.Group(); fg.position.y = -0.86; g.add(fg);
      const sh = new THREE.Mesh(calfGeo, isRef ? M.shorts : M.skin); sh.position.y = -0.4; sh.scale.set(legT * 0.88, 1, legT * 1.02); fg.add(sh);
      const calf = new THREE.Mesh(geo('calfbulge', () => new THREE.SphereGeometry(0.11, 8, 6)), isRef ? M.shorts : M.skin);
      calf.position.set(-0.04 * legT, -0.34, 0); calf.scale.set(0.9 * legT, 1.7, 1.1 * legT); fg.add(calf);
      const sock = new THREE.Mesh(sockGeo, M.shoe); sock.position.y = -0.86; sock.scale.set(legT * 0.9, 1, legT * 0.9); fg.add(sock);
      const shoe = new THREE.Mesh(shoeGeo, M.shoe); shoe.rotation.z = Math.PI / 2; shoe.position.set(0.14, -1.04, 0); shoe.scale.set(1, 1, 1.08); fg.add(shoe);
      const sole = new THREE.Mesh(geo('sole', () => new THREE.BoxGeometry(0.62, 0.06, 0.36)), M.sole); sole.position.set(0.14, -1.17, 0); fg.add(sole);
      g.userData.shin = fg;
      body.add(g);
      return g;
    }
    const legL = leg(1), legR = leg(-1);
    // every body part casts a real shadow
    body.traverse(o => { if (o.isMesh) o.castShadow = true; });
    // ground rings (feet indicator)
    const ringGeo = geo('ring', () => new THREE.RingGeometry(1.05, 1.36, 28));
    const ringMat = basic(opts.ringColor || '#ffffff', { transparent: true, opacity: opts.ringOpacity === undefined ? 0.55 : opts.ringOpacity, depthWrite: false, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(ringGeo, ringMat); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.11; root.add(ring);
    const auraGeo = geo('aura', () => new THREE.RingGeometry(1.3, 2.3, 32));
    const auraMat = basic('#ffb300', { transparent: true, opacity: 0.0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    const aura = new THREE.Mesh(auraGeo, auraMat); aura.rotation.x = -Math.PI / 2; aura.position.y = 0.13; root.add(aura);
    // soft contact blob shadow (in addition to PCF shadow map)
    const blobMat = mat('blob', () => new THREE.MeshBasicMaterial({ map: makeBlobTexture(), transparent: true, depthWrite: false }));
    const blob = new THREE.Mesh(geo('blobplane', () => new THREE.PlaneGeometry(2.4, 2.4)), blobMat);
    blob.rotation.x = -Math.PI / 2; blob.position.y = 0.07; root.add(blob);
    // controlled-player marker cone above head
    const scale = heightFt / MODEL_H;
    const marker = new THREE.Mesh(geo('marker', () => new THREE.ConeGeometry(0.28, 0.5, 4)), basic(opts.markerColor || '#ffd166', { transparent: true, opacity: 0.95 }));
    marker.rotation.x = Math.PI; marker.position.y = MODEL_H + 0.42 / scale; marker.visible = false; root.add(marker);
    const pose = { armLz: 0.08, armRz: 0.08, armLx: 0.12, armRx: -0.12, foreL: 0.3, foreR: 0.3,
      legLz: 0.06, legRz: -0.06, legLx: 0, legRx: 0, shinL: 0, shinR: 0,
      bodyPitch: 0, bodyRoll: 0, crouch: 0, spin: 0, headY: 0 };
    return {
      root, body, torso, headG, head, armL, armR, legL, legR, ring, aura, blob, marker, numMat: null, M, pose,
      base: { ringMat, auraMat, markerMat: marker.material },
      scale, baseBodyY: -MODEL_FEET, isRef, breathSeed: Math.random() * 6.28
    };
  }

  // low-detail seated bench player / coach
  function buildBenchModel(c1, c2, skin, hair, coach) {
    const g = new THREE.Group();
    const M = { jersey: lambert(coach ? '#1b2230' : c1), trim: lambert(c2), skin: lambert(skin), hair: lambert(hair), dark: lambert('#14181f') };
    const torso = new THREE.Mesh(geo('btorso', () => new THREE.BoxGeometry(0.55, 1.25, 0.85)), M.jersey); torso.position.set(0, 2.05, 0); g.add(torso);
    if (!coach) { const tr = new THREE.Mesh(geo('btrim', () => new THREE.BoxGeometry(0.57, 0.1, 0.87)), M.trim); tr.position.set(0, 2.66, 0); g.add(tr); }
    const neck = new THREE.Mesh(geo('bneck', () => new THREE.CylinderGeometry(0.17, 0.2, 0.2, 7)), M.skin); neck.position.set(0, 2.78, 0); g.add(neck);
    const head = new THREE.Mesh(geo('bhead', () => new THREE.SphereGeometry(0.36, 10, 8)), M.skin); head.position.set(0, 3.18, 0); head.scale.set(1, 1.08, 0.95); g.add(head);
    const cap = new THREE.Mesh(geo('bhair', () => new THREE.SphereGeometry(0.375, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.52)), M.hair); cap.position.set(0, 3.2, 0); g.add(cap);
    [-1, 1].forEach(s => {
      const arm = new THREE.Mesh(geo('barm', () => new THREE.BoxGeometry(0.22, 0.85, 0.24)), M.skin);
      arm.position.set(0, 1.95, s * 0.52); arm.rotation.x = -0.25; g.add(arm);
      const thigh = new THREE.Mesh(geo('bthigh', () => new THREE.BoxGeometry(0.3, 0.32, 0.95)), coach ? M.dark : M.skin);
      thigh.position.set(0.32, 1.25, s * 0.24); g.add(thigh);
      const shin = new THREE.Mesh(geo('bshin', () => new THREE.BoxGeometry(0.26, 0.85, 0.28)), coach ? M.dark : M.skin);
      shin.position.set(0.72, 0.62, s * 0.24); g.add(shin);
      const shoe = new THREE.Mesh(geo('bshoe', () => new THREE.BoxGeometry(0.42, 0.18, 0.3)), M.dark);
      shoe.position.set(0.82, 0.12, s * 0.24); g.add(shoe);
    });
    const seat = new THREE.Mesh(geo('bseat', () => new THREE.BoxGeometry(0.95, 0.14, 0.95)), M.dark); seat.position.set(-0.1, 1.0, 0); g.add(seat);
    return g;
  }

  // ───────────────────────── main 3D renderer ─────────────────────────
  class R3D {
    constructor(game, canvas) {
      this.game = game; this.canvas = canvas;
      this.ok = false;
      try {
        this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
      } catch (e) { console.warn('WebGL unavailable', e); return; }
      this.ok = true;
      const mobile = (global.matchMedia && global.matchMedia('(pointer: coarse)').matches) || (global.innerWidth <= 820);
      this.mobile = mobile;
      this.dprCap = 1.5; // v2.1.0 — DPR cap 1.5 keeps mobile cool while sharp on desktop
      this.renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, this.dprCap));
      this.renderer.setClearColor(0x05080f, 1);
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.06; // ACES re-balanced for MeshStandardMaterial
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      this.scene = new THREE.Scene();
      this.scene.background = new THREE.Color(0x05080f);
      this.scene.fog = new THREE.Fog(0x060a12, 105, 225);
      this.camera = new THREE.PerspectiveCamera(52, 1.6, 0.2, 420);
      this.camera.position.set(58, 17.5, 0);
      this.cameraMode = '2k'; // '2k' | 'broadcast'
      this.camBlend = 0; this.swingA = 0; this.camPos = new THREE.Vector3(58, 17.5, 0); this.camLook = new THREE.Vector3(0, 1, 0);
      this.punchV = 0; this.shakeV = 0;
      this.phase = 0; this.camInit = false;
      this.cssW = 1; this.cssH = 1;
      this._frames = 0; this._raf = 0; this._last = 0; this._disposed = false;
      this._proj = new THREE.Vector3();
      this.crowdThrill = 0; this.crowdAnim = false;
      this.parts = []; this.shockT = 0;
      // dynamic auto-quality (keeps ≥30fps on slow phones): 0 = full, 1 = no shadows + lower res, 2 = fewer crowd/beams
      this.qLevel = 0; this._fpsAcc = 0; this._fpsN = 0; this._fpsT = 0;
      this._buildScene();
      this._buildParticles();
      this.resize();
      this._boundLoop = this.frame.bind(this);
      this._raf = requestAnimationFrame(this._boundLoop);
    }

    _buildScene() {
      const sc = this.scene, g = this.game, mobile = this.mobile;
      const hc = (g.opts.home && g.opts.home.colors) || { c1: '#1d428a', c2: '#ffc72c' };
      const ac = (g.opts.away && g.opts.away.colors) || { c1: '#552583', c2: '#fdb927' };
      this.homeColors = [hc.c1, hc.c2, '#ffffff', '#ffd166'];
      this.awayColors = [ac.c1, ac.c2, '#ffffff', '#cfe2ff'];
      const court = g.court || D.COURTS[0];
      const hAbbr = (g.opts.home && g.opts.home.abbr) || 'HOME';
      const aAbbr = (g.opts.away && g.opts.away.abbr) || 'AWAY';
      const hName = (g.opts.home && g.opts.home.name) || hAbbr;
      const aName = (g.opts.away && g.opts.away.name) || aAbbr;

      // ── lights: warm key (shadow) + cool rim + warm fill
      sc.add(new THREE.HemisphereLight(0xcfe0ff, 0x2a1d14, 0.85));
      const key = new THREE.DirectionalLight(0xfff1dc, 2.75);
      key.position.set(16, 54, 16); key.target.position.set(0, 0, 0); sc.add(key.target);
      key.castShadow = true; // the ONLY shadow-casting light (모바일 포함 1024)
      key.shadow.mapSize.set(1024, 1024);
      const cd = 64;
      key.shadow.camera.left = -cd; key.shadow.camera.right = cd; key.shadow.camera.top = cd; key.shadow.camera.bottom = -cd;
      key.shadow.camera.near = 4; key.shadow.camera.far = 150; key.shadow.bias = -0.0009; key.shadow.normalBias = 0.5;
      sc.add(key);
      this.keyLight = key;
      const rimL = new THREE.DirectionalLight(0x74b6ff, 1.55); rimL.position.set(-34, 30, -36); sc.add(rimL);
      const warmL = new THREE.DirectionalLight(0xffb46a, 0.7); warmL.position.set(-14, 20, 34); sc.add(warmL);
      if (!mobile) { const courtSpot = new THREE.SpotLight(0xfff4e0, 2.4, 120, 0.62, 0.55, 1.1); courtSpot.position.set(0, 44, 0); courtSpot.target.position.set(0, 0, 0); sc.add(courtSpot); sc.add(courtSpot.target); }

      // ── arena floor + apron (covers 190×130)
      const arenaFloor = new THREE.Mesh(new THREE.PlaneGeometry(210, 150), lambert('#070b12'));
      arenaFloor.rotation.x = -Math.PI / 2; arenaFloor.position.y = -0.10; sc.add(arenaFloor);

      // ── court + apron single textured plane (114 × 69 ft)
      const courtTex = drawCourtTexture(court.key, g.opts.home, g.opts.away);
      // glossy clear-coat hardwood: standard material with low roughness reflecting the arena lights
      const courtMat = new THREE.MeshStandardMaterial({ map: courtTex, roughness: 0.24, metalness: 0.16 });
      const courtMesh = new THREE.Mesh(new THREE.PlaneGeometry(CTW, CTH), courtMat);
      courtMesh.rotation.x = -Math.PI / 2; courtMesh.position.set(0, 0, 0); courtMesh.receiveShadow = true; sc.add(courtMesh);
      this.courtMesh = courtMesh;
      // hardwood sheen layer (additive reflection sweep)
      this.sheenTex = makeSheenTexture();
      const sheenMat = new THREE.MeshBasicMaterial({ map: this.sheenTex, transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, depthWrite: false });
      const sheen = new THREE.Mesh(new THREE.PlaneGeometry(94, 50), sheenMat);
      sheen.rotation.x = -Math.PI / 2; sheen.position.set(0, 0.025, 0); sc.add(sheen);
      this.sheenMat = sheenMat;

      // ── LED ribbon boards (split around the scorer's table on +Z)
      const ledTex = makeLedTexture(g.opts.friend ? 'FRIEND MATCH' : (g.opts.mode === 'ai' ? 'AI MATCH' : 'NBA 2K27'), hc.c2, hAbbr, aAbbr);
      this.ledTex = ledTex;
      const ledMat = new THREE.MeshBasicMaterial({ map: ledTex });
      this.ledMat = ledMat;
      const mkLed = (w, x, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, 2.3, 0.35), ledMat); m.position.set(x, 1.55, z); sc.add(m); return m; };
      mkLed(104, 0, -30.6);
      mkLed(34, -35, 30.6); mkLed(34, 35, 30.6);
      { const m = new THREE.Mesh(new THREE.BoxGeometry(0.35, 2.3, 56), ledMat); m.position.set(-51.6, 1.55, 0); sc.add(m); }
      { const m = new THREE.Mesh(new THREE.BoxGeometry(0.35, 2.3, 56), ledMat); m.position.set(51.6, 1.55, 0); sc.add(m); }

      // ── scorer's table (mid +Z) with LED front
      const tableTex = makeTableTexture(hAbbr, aAbbr, hc);
      const tMat = new THREE.MeshBasicMaterial({ map: tableTex });
      const tableTop = new THREE.Mesh(new THREE.BoxGeometry(28, 0.35, 3.2), lambert('#1b2330')); tableTop.position.set(0, 2.05, 30.4); sc.add(tableTop);
      const tableFront = new THREE.Mesh(new THREE.PlaneGeometry(28, 1.45), tMat); tableFront.position.set(0, 1.25, 28.78); tableFront.rotation.y = Math.PI; sc.add(tableFront);
      for (let i = 0; i < 6; i++) {
        const seat = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.4, 1.4), lambert('#232c3a')); seat.position.set(-11 + i * 4.4, 1.2, 32.2); sc.add(seat);
        const hd = new THREE.Mesh(new THREE.SphereGeometry(0.36, 8, 6), lambert(SKIN_TONES[i % SKIN_TONES.length])); hd.position.set(-11 + i * 4.4, 2.35, 32.2); sc.add(hd);
      }

      // ── stands (3 tiers sides / ends) + instanced crowd
      const standMat = lambert('#101622');
      const seatMat = lambert('#0c1119');
      const seatY = r => 1.9 * (r + 1) + 1.1;
      for (const side of [-1, 1]) {
        for (let r = 0; r < 6; r++) {
          const top = seatY(r);
          const b = new THREE.Mesh(new THREE.BoxGeometry(116, top, 3.25), standMat);
          b.position.set(0, top / 2, side * (36.2 + r * 3.25)); sc.add(b);
          const lip = new THREE.Mesh(new THREE.BoxGeometry(116, 0.22, 0.6), seatMat);
          lip.position.set(0, top + 0.05, side * (34.9 + r * 3.25)); sc.add(lip);
        }
      }
      for (const side of [-1, 1]) {
        for (let r = 0; r < 5; r++) {
          const top = seatY(r);
          const b = new THREE.Mesh(new THREE.BoxGeometry(3.25, top, 54), standMat);
          b.position.set(side * (54.6 + r * 3.25), top / 2, 0); sc.add(b);
        }
      }
      const crowdN = mobile ? 340 : 780;
      const bodyGeo = geo('crowBody', () => { const gg = new THREE.CylinderGeometry(0.34, 0.46, 1.2, 6); gg.translate(0, 0.6, 0); return gg; });
      const headGeo = geo('crowHead', () => { const gg = new THREE.SphereGeometry(0.3, 6, 5); gg.translate(0, 1.45, 0); return gg; });
      const crowdBodyMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
      const crowdHeadMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
      const cBody = new THREE.InstancedMesh(bodyGeo, crowdBodyMat, crowdN);
      const cHead = new THREE.InstancedMesh(headGeo, crowdHeadMat, crowdN);
      cBody.frustumCulled = false; cHead.frustumCulled = false;
      this.crowdB = new Float32Array(crowdN * 5); // x, y, z, rotY, scale
      this.crowdPhase = new Float32Array(crowdN);
      this.crowdN = crowdN; this.cBody = cBody; this.cHead = cHead;
      const dummy = new THREE.Object3D(); const col = new THREE.Color();
      const palette = [hc.c1, hc.c1, hc.c2, ac.c1, '#31527a', '#253449', '#3b4a60', '#1c2432', '#5c6c84', '#e6e2d8', '#222b3a'];
      const skins = ['#f1c9a5', '#e2b083', '#c99262', '#a87347', '#82552f', '#5c3a20'];
      const rng = D.mulberry32(20270102);
      for (let i = 0; i < crowdN; i++) {
        let x, z, r, y;
        if (rng() < 0.62) {
          const side = rng() < 0.5 ? -1 : 1; r = Math.floor(rng() * 6); x = (rng() * 2 - 1) * 55; z = side * (36.2 + r * 3.25); y = seatY(r) + 0.1;
        } else {
          const side = rng() < 0.5 ? -1 : 1; r = Math.floor(rng() * 5); z = (rng() * 2 - 1) * 25.5; x = side * (54.6 + r * 3.25); y = seatY(r) + 0.1;
        }
        const sc2 = 0.86 + rng() * 0.34;
        const rot = Math.atan2(-x, -z) + Math.PI; // loosely face court centre
        this.crowdB[i * 5] = x; this.crowdB[i * 5 + 1] = y; this.crowdB[i * 5 + 2] = z; this.crowdB[i * 5 + 3] = rot; this.crowdB[i * 5 + 4] = sc2;
        this.crowdPhase[i] = rng() * Math.PI * 2;
        dummy.position.set(x, y, z); dummy.rotation.set(0, rot, 0); dummy.scale.set(sc2, sc2, sc2); dummy.updateMatrix();
        cBody.setMatrixAt(i, dummy.matrix); cHead.setMatrixAt(i, dummy.matrix);
        col.set(palette[Math.floor(rng() * palette.length)]); col.multiplyScalar(0.42 + rng() * 0.45); cBody.setColorAt(i, col);
        col.set(skins[Math.floor(rng() * skins.length)]); col.multiplyScalar(0.62 + rng() * 0.3); cHead.setColorAt(i, col);
      }
      cBody.instanceMatrix.needsUpdate = true; cHead.instanceMatrix.needsUpdate = true;
      if (cBody.instanceColor) cBody.instanceColor.needsUpdate = true; if (cHead.instanceColor) cHead.instanceColor.needsUpdate = true;
      sc.add(cBody); sc.add(cHead);

      // ── courtside benches (seated teammates + coach) on -Z sideline
      const benchG = new THREE.Group();
      const addBench = (startX, c1, c2, seed) => {
        for (let i = 0; i < 5; i++) {
          const rngB = D.mulberry32(seed + i * 17);
          const skin = SKIN_TONES[Math.floor(rngB() * SKIN_TONES.length)], hair = HAIR_TONES[Math.floor(rngB() * HAIR_TONES.length)];
          const m = buildBenchModel(c1, c2, skin, hair, false);
          m.position.set(startX + i * 3.3, 0, -28.9); m.rotation.y = Math.PI / 2; m.scale.setScalar(1.04); benchG.add(m);
        }
        const coach = buildBenchModel(c1, c2, SKIN_TONES[2], HAIR_TONES[1], true);
        coach.position.set(startX + (startX < 0 ? 5 * 3.3 + 1.2 : -1.2), 0, -28.9); coach.rotation.y = Math.PI / 2; coach.scale.setScalar(1.1); benchG.add(coach);
      };
      addBench(-33, hc.c1, hc.c2, 501); addBench(17.5, ac.c1, ac.c2, 907);
      // bench pads
      const pad = new THREE.Mesh(new THREE.BoxGeometry(44, 0.5, 1.6), lambert('#131a26')); pad.position.set(-1.5, 0.55, -28.6); sc.add(pad);
      sc.add(benchG);

      // ── ceiling truss + volumetric light beams + light pools
      const trussMat = lambert('#0d131d');
      [[-18, -14], [8, 6], [22, -10]].forEach(([zz, xx]) => {
        const t = new THREE.Mesh(new THREE.BoxGeometry(120, 0.8, 1.0), trussMat); t.position.set(0, 40, zz); sc.add(t);
      });
      const beamTex = makeBeamTexture();
      const beamMat = new THREE.MeshBasicMaterial({ map: beamTex, transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
      this.beamMat = beamMat;
      this.beams = [];
      const beamXs = mobile ? [-26, -8, 10, 28] : [-32, -17, -2, 13, 28, 38];
      const poolTex = makeGlowTexture();
      const poolMat = new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, opacity: 0.30, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
      this.poolMat = poolMat;
      beamXs.forEach((bx, i) => {
        const zOff = (i % 2 ? 1 : -1) * 5;
        const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 7.4, 40, 12, 1, true), beamMat);
        cone.position.set(bx, 20.5, zOff); cone.rotation.z = (i % 2 ? 1 : -1) * 0.10; cone.rotation.x = (i % 3 - 1) * 0.05;
        sc.add(cone); this.beams.push(cone);
        // light fixture at top
        const fix = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.6, 1.4), basic(0xfff6e0)); fix.position.set(bx, 40.2, zOff); sc.add(fix);
        // floor light pool
        const pool = new THREE.Mesh(new THREE.PlaneGeometry(13, 13), poolMat);
        pool.rotation.x = -Math.PI / 2; pool.position.set(bx + Math.sin(cone.rotation.z) * -6, 0.035, zOff); sc.add(pool);
      });

      // ── hoops
      this.hoops = {};
      [[5.25, 1], [88.75, -1]].forEach(([hx, dir]) => {
        const hp = new THREE.Group(); hp.position.set(hx - 47, 0, 0); sc.add(hp);
        const boardX = -dir * 1.25;
        const bbTex = makeBackboardTexture();
        const bb = new THREE.Mesh(new THREE.BoxGeometry(0.1, 3.5, 6), new THREE.MeshStandardMaterial({ map: bbTex, transparent: true, opacity: 0.86, roughness: 0.12, metalness: 0.2, side: THREE.DoubleSide }));
        bb.position.set(boardX, 11.25, 0); hp.add(bb);
        const frameMat = standard('#e9eef7', { roughness: 0.35, metalness: 0.3 });
        const fb = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 6.1), frameMat); fb.position.set(boardX, 9.5, 0); hp.add(fb);
        const ft2 = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 6.1), frameMat); ft2.position.set(boardX, 13.0, 0); hp.add(ft2);
        const fl = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.5, 0.14), frameMat); fl.position.set(boardX, 11.25, -3); hp.add(fl);
        const fr = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.5, 0.14), frameMat); fr.position.set(boardX, 11.25, 3); hp.add(fr);
        const rimMat = new THREE.MeshStandardMaterial({ color: '#ff6a1c', roughness: 0.26, metalness: 0.75, emissive: 0x391400 });
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.075, 8, 24), rimMat);
        rim.rotation.x = Math.PI / 2; rim.position.set(0, 10, 0); hp.add(rim);
        const neckM = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.24), rimMat); neckM.position.set(boardX + dir * 0.5, 10, 0); hp.add(neckM);
        const netGeo = new THREE.CylinderGeometry(0.72, 0.42, 1.55, 10, 4, true);
        const netMat = new THREE.MeshBasicMaterial({ color: 0xf3f6fb, wireframe: true, transparent: true, opacity: 0.8 });
        const net = new THREE.Mesh(netGeo, netMat); net.position.set(0, 9.2, 0); hp.add(net);
        const poleX = boardX - dir * 3.4;
        const pole = new THREE.Mesh(new THREE.BoxGeometry(0.7, 9.5, 0.7), lambert('#232a36')); pole.position.set(poleX, 4.75, 0); hp.add(pole);
        const padB = new THREE.Mesh(new THREE.BoxGeometry(2.9, 1.5, 2.7), lambert(hc.c1)); padB.position.set(poleX, 0.75, 0); hp.add(padB);
        const arm1 = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(poleX - boardX) + 0.6, 0.45, 0.55), lambert('#2b3442'));
        arm1.position.set((poleX + boardX) / 2, 12.4, 0); hp.add(arm1);
        // shot clock
        const scCv = document.createElement('canvas'); scCv.width = 128; scCv.height = 64;
        const scTex = new THREE.CanvasTexture(scCv); scTex.colorSpace = THREE.SRGBColorSpace;
        const scArm = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.7, 0.45), lambert('#232a36')); scArm.position.set(boardX, 13.3, 0); hp.add(scArm);
        const scBox = new THREE.Mesh(new THREE.BoxGeometry(0.34, 1.0, 2.05), basic('#0c1017')); scBox.position.set(boardX, 14.1, 0); hp.add(scBox);
        const scPlane = new THREE.Mesh(new THREE.PlaneGeometry(1.85, 0.85), new THREE.MeshBasicMaterial({ map: scTex })); scPlane.position.set(boardX + dir * 0.2, 14.1, 0); scPlane.rotation.y = dir > 0 ? -Math.PI / 2 : Math.PI / 2; hp.add(scPlane);
        hp.userData = { rim, net, scTex, scCv, scCtx: scCv.getContext('2d'), scVal: null, netShake: 0 };
        this.hoops[dir > 0 ? 'right' : 'left'] = hp;
      });

      // ── ball
      const ballTex = makeBallTexture();
      this.ball = new THREE.Mesh(new THREE.SphereGeometry(0.46, 18, 14), new THREE.MeshStandardMaterial({ map: ballTex, roughness: 0.46, metalness: 0.05 }));
      this.ball.castShadow = true;
      this.ball.position.set(-45, 3, 0); sc.add(this.ball);
      const ballBlobMat = new THREE.MeshBasicMaterial({ map: makeBlobTexture(), transparent: true, depthWrite: false });
      this.ballBlob = new THREE.Mesh(geo('blobplane', () => new THREE.PlaneGeometry(1.5, 1.5)), ballBlobMat);
      this.ballBlob.rotation.x = -Math.PI / 2; this.ballBlob.position.y = 0.09; sc.add(this.ballBlob);

      // ── players
      this.p3 = new Map();
      this._buildPlayers();

      // ── referees (2, moving around the court; raise an arm on calls)
      this.refs = [];
      const refLooks = [
        { skin: '#d7a77a', hair: '#2a1c12', heightFt: 6.05, weightKg: 82 },
        { skin: '#b98357', hair: '#171310', heightFt: 6.15, weightKg: 88 }
      ];
      refLooks.forEach((rl, i) => {
        const m = buildPlayerModel({ ref: true, skin: rl.skin, hair: rl.hair, hairStyle: 'short', jersey: '#ffffff', jersey2: '#14171d', shorts: '#1b1f27', heightFt: rl.heightFt, weightKg: rl.weightKg, name: 'REF', number: 0, ringColor: '#888888', ringOpacity: 0 });
        m.root.scale.setScalar(m.scale);
        m.root.position.set(i === 0 ? -20 : 14, 0, i === 0 ? -27 : 27);
        m.ring.visible = false; m.blob.visible = true; m.aura.visible = false;
        sc.add(m.root);
        this.refs.push({ m, x: i === 0 ? -20 : 14, z: i === 0 ? -27 : 27, rot: 0, phase: Math.random() * 6, arm: 0 });
      });
    }

    _buildParticles() {
      const N = this.mobile ? 46 : 96;
      this.pN = N;
      const pgeo = new THREE.PlaneGeometry(0.26, 0.15);
      const pmat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
      this.pMesh = new THREE.InstancedMesh(pgeo, pmat, N);
      this.pMesh.frustumCulled = false; this.scene.add(this.pMesh);
      this.parts = []; const d = new THREE.Object3D(); d.scale.setScalar(0); d.updateMatrix();
      for (let i = 0; i < N; i++) { this.pMesh.setMatrixAt(i, d.matrix); this.pMesh.setColorAt(i, new THREE.Color(0xffffff)); }
      this.pMesh.instanceMatrix.needsUpdate = true; if (this.pMesh.instanceColor) this.pMesh.instanceColor.needsUpdate = true;
      this._pDummy = d;
      // shockwave ring
      this.shockMat = new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
      this.shockMesh = new THREE.Mesh(new THREE.RingGeometry(0.85, 1.15, 36), this.shockMat);
      this.shockMesh.rotation.x = -Math.PI / 2; this.shockMesh.position.y = 0.12; this.shockMesh.visible = false; this.scene.add(this.shockMesh);
      this.shockT = 0; this.shockMax = 1; this.shockScale = 8;
    }

    _buildPlayers() {
      const g = this.game;
      for (const p of g.all()) this._addPlayerModel(p);
    }
    _lookFor(p) {
      const prof = p.prof || (D.profileFor ? D.profileFor(p.name) : null);
      const look = p.look || {};
      const A = (prof && prof.app) || {};
      const h = hashStr(p.name + '#' + p.number);
      const heightFt = (p.attrs && p.attrs.height) || (prof ? prof.h / 30.48 : 6.6667);
      const hCm = look.h || (prof ? prof.h : Math.round(heightFt * 30.48));
      let wKg = look.w || (prof ? prof.w : 0);
      if (!wKg) wKg = Math.round(24.5 * Math.pow(hCm / 100, 2));
      let wsCm = look.ws || (prof ? prof.ws : 0);
      if (!wsCm) wsCm = Math.round(hCm * 1.02);
      const acc = look.accessory !== undefined ? look.accessory : (A.accessory || '');
      return {
        skin: look.skin || A.skin || SKIN_TONES[h % SKIN_TONES.length],
        hair: look.hair || A.hair || HAIR_TONES[(h >> 4) % HAIR_TONES.length],
        hairStyle: look.hairStyle || A.hairStyle || 'short',
        beard: look.beard !== undefined ? look.beard : (A.beard || 'none'),
        accessory: acc,
        shoulderAdj: A.shoulderAdj || 0,
        heightFt, weightKg: wKg, wingspanFt: wsCm / 30.48,
        faceUrl: p.faceUrl || look.faceUrl || (prof && prof.face) || null,
        prof
      };
    }
    _addPlayerModel(p) {
      const g = this.game;
      const isHome = p.side === 'home';
      const tm = isHome ? (g.opts.home || {}) : (g.opts.away || {});
      const cols = tm.colors || { c1: isHome ? '#e8873a' : '#4ea1ff', c2: '#ffffff' };
      const lk = this._lookFor(p);
      const m = buildPlayerModel({
        skin: lk.skin, hair: lk.hair, hairStyle: lk.hairStyle, beard: lk.beard, accessory: lk.accessory,
        name: p.name, number: p.number,
        c1: cols.c1, c2: cols.c2, shorts: cols.c1,
        heightFt: lk.heightFt, weightKg: lk.weightKg, wingspanFt: lk.wingspanFt, shoulderAdj: lk.shoulderAdj,
        isHome, faceUrl: lk.faceUrl,
        ringColor: isHome ? cols.c2 : cols.c1, ringOpacity: isHome ? 0.42 : 0.3, markerColor: '#ffd166'
      });
      m.root.position.set(p.x - 47, 0, p.y - 25);
      m.rotY = 0; m.runPhase = Math.random() * 6; m.tilt = 0;
      m.root.scale.setScalar(m.scale);
      this.scene.add(m.root);
      this.p3.set(p, m);
    }

    resize() {
      if (!this.ok) return;
      const el = this.canvas.parentElement || this.canvas;
      const r = el.getBoundingClientRect();
      const w = Math.max(200, Math.round(r.width)), h = Math.max(200, Math.round(r.height));
      this.cssW = w; this.cssH = h;
      this.renderer.setSize(w, h, false);
      this.canvas.style.width = w + 'px'; this.canvas.style.height = h + 'px';
      this.camera.aspect = w / h;
      this.camera.fov = w / h < 0.85 ? 64 : 52;
      this.camera.updateProjectionMatrix();
    }

    toggleCamera() { this.cameraMode = this.cameraMode === '2k' ? 'broadcast' : '2k'; return this.cameraMode; }
    setMode(label) {
      if (!this.ok) return;
      try {
        const g = this.game;
        const nt = makeLedTexture(label || 'NBA 2K27', (g && g.opts && g.opts.home && g.opts.home.colors && g.opts.home.colors.c2) || '#ffd166',
          (g.opts.home && g.opts.home.abbr), (g.opts.away && g.opts.away.abbr));
        this.ledTex = nt;
        if (this.ledMat) { this.ledMat.map = nt; this.ledMat.needsUpdate = true; }
      } catch (e) { }
    }
    punch(v) { this.punchV = Math.max(this.punchV, v === undefined ? 1 : v); this.shakeV = Math.max(this.shakeV, (v === undefined ? 1 : v) * 0.6); }
    emitFx(kind) { this.punchV = Math.max(this.punchV, kind === 'dunk' ? 1.4 : 0.7); }

    // ── celebration FX (called from app on game events) ──
    cheer(kind, ev) {
      const g = this.game; if (!g) return;
      let thr = 0, punch = 0;
      if (kind === 'made') {
        const dunk = ev && ev.shotType === 'dunk';
        const three = ev && ev.shotType === 'three';
        thr = dunk ? 1.0 : (three ? 0.85 : 0.65);
        punch = dunk ? 1.3 : 0.5;
        const hx = ev && ev.side === 'home' ? 41.75 : -41.75;
        const cols = ev && ev.side === 'away' ? this.awayColors : this.homeColors;
        this.spawnBurst(hx, 11, 0, dunk ? 46 : (three ? 38 : 28), cols);
        this.spawnSparks(hx, 9.6, 0, dunk ? 0xffb066 : 0xfff0c8, dunk ? 22 : (three ? 14 : 8));
        this.shockwave(hx, 0, dunk ? 0xff8a3c : 0xffe08a, dunk ? 9 : (three ? 6 : 4.2));
        // signature shot fx for the 11 superstars
        if (ev) { const p = g.all().find(x => x.name === ev.name); if (p && p.prof && p.prof.fx) { const col = new THREE.Color(p.prof.fx.color).getHex(); this.spawnSparks(p.x - 47, 4.5, p.y - 25, col, three ? 16 : 10); this.shockwave(p.x - 47, p.y - 25, col, 5); } }
      } else if (kind === 'block') {
        thr = 0.95; punch = 0.9; const b = g.ball;
        this.spawnSparks(b.x - 47, Math.max(6, b.z || 7), b.y - 25, 0x9fd8ff, 18);
        this.shockwave(b.x - 47, b.y - 25, 0x9fd8ff, 5.5);
      } else if (kind === 'steal') { thr = 0.5; }
      else if (kind === 'green') { thr = 0.35; }
      else if (kind === 'takeover') { thr = 1.0; punch = 0.7; const cp = g.ctrlP || g.ball.carrier; this.shockwave(cp ? cp.x - 47 : 0, cp ? cp.y - 25 : 0, 0xffc84a, 11); }
      if (thr > 0) this.crowdThrill = Math.max(this.crowdThrill, thr);
      if (punch) this.punch(punch);
    }
    spawnBurst(x, y, z, n, colors) {
      const N = this.pN, c = new THREE.Color();
      for (let k = 0; k < n && this.parts.length < N; k++) {
        let slot = 0; while (slot < N && this.parts.some(p => p.i === slot)) slot++;
        if (slot >= N) break;
        const a = Math.random() * Math.PI * 2, sp = 2 + Math.random() * 7;
        this.parts.push({ i: slot, x: x + (Math.random() - 0.5) * 2, y: y + Math.random() * 2, z: z + (Math.random() - 0.5) * 4,
          vx: Math.cos(a) * sp * 0.6, vy: 3 + Math.random() * 7, vz: Math.sin(a) * sp * 0.6,
          rx: Math.random() * 6, ry: Math.random() * 6, rv: (Math.random() - 0.5) * 12, life: 1.5 + Math.random() * 0.8, max: 2.3, s: 0.8 + Math.random() * 0.9 });
        c.set(colors[Math.floor(Math.random() * colors.length)] || '#ffd166');
        this.pMesh.setColorAt(slot, c);
      }
      if (this.pMesh.instanceColor) this.pMesh.instanceColor.needsUpdate = true;
    }
    spawnSparks(x, y, z, hex, n) {
      const N = this.pN, c = new THREE.Color(hex || 0xffd28a);
      for (let k = 0; k < n && this.parts.length < N; k++) {
        let slot = 0; while (slot < N && this.parts.some(p => p.i === slot)) slot++;
        if (slot >= N) break;
        const a = Math.random() * Math.PI * 2, e = Math.random() * Math.PI * 0.5, sp = 4 + Math.random() * 10;
        this.parts.push({ i: slot, x, y, z, vx: Math.cos(a) * Math.cos(e) * sp, vy: Math.sin(e) * sp, vz: Math.sin(a) * Math.cos(e) * sp,
          rx: Math.random() * 6, ry: Math.random() * 6, rv: (Math.random() - 0.5) * 16, life: 0.4 + Math.random() * 0.4, max: 0.8, s: 0.55 + Math.random() * 0.6 });
        this.pMesh.setColorAt(slot, c);
      }
      if (this.pMesh.instanceColor) this.pMesh.instanceColor.needsUpdate = true;
    }
    shockwave(x, z, hex, scale) {
      this.shockMesh.position.set(x, 0.14, z);
      this.shockMat.color.set(hex || 0xffd166); this.shockT = 0.55; this.shockMax = 0.55; this.shockScale = scale || 6;
      this.shockMesh.visible = true;
    }

    project(wx, wy, wz) {
      this._proj.set(wx - 47, wz, wy - 25).project(this.camera);
      return {
        x: (this._proj.x * 0.5 + 0.5) * this.cssW,
        y: (-this._proj.y * 0.5 + 0.5) * this.cssH,
        behind: this._proj.z > 1
      };
    }

    frame() {
      if (this._disposed) return;
      this._raf = requestAnimationFrame(this._boundLoop);
      const now = performance.now();
      let dt = (now - this._last) / 1000; this._last = now;
      if (!(dt > 0) || dt > 0.12) dt = 0.016;
      this.dt = dt;
      const g = this.game;
      if (!g) return;
      try {
        this._updateCamera(dt);
        this._animate(dt);
        this.renderer.render(this.scene, this.camera);
        this._frames++;
        this._autoQuality(dt);
      } catch (e) { if (!this._err) { this._err = true; console.error('r3d frame', e); } }
    }

    // ── auto quality: if sustained FPS drops, step down (shadows → resolution → crowd/beams) ──
    _autoQuality(dt) {
      if (this._frames < 40 || dt <= 0) return;
      this._fpsAcc += dt; this._fpsN++;
      if (this._fpsAcc < 2.2) return;
      const fps = this._fpsN / this._fpsAcc;
      this._fpsAcc = 0; this._fpsN = 0;
      this.lastFps = Math.round(fps);
      if (fps >= 27 || this.qLevel >= 2) return;
      this.qLevel++;
      try {
        if (this.qLevel === 1) {
          // drop shadows & lower render scale
          this.renderer.shadowMap.enabled = false;
          if (this.keyLight) this.keyLight.castShadow = false;
          this.renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 1.0));
          this.resize();
          this._tweakMaterialsForLight();
        } else if (this.qLevel === 2) {
          // halve the crowd and hide god-ray beams + sheen
          if (this.cBody && this.cHead) { const half = Math.max(120, Math.floor(this.crowdN * 0.5)); this.cBody.count = half; this.cHead.count = half; }
          if (this.beams) this.beams.forEach(b => { b.visible = false; });
          if (this.beamMat) this.beamMat.opacity = 0;
          if (this.sheenMat) this.sheenMat.opacity = 0.1;
        }
      } catch (e) { }
    }
    _tweakMaterialsForLight() {
      // without shadow maps / lower res the scene is slightly darker: lift exposure a touch
      try { this.renderer.toneMappingExposure = 1.14; } catch (e) { }
    }

    _updateCamera(dt) {
      const g = this.game;
      const b = g.ball;
      const bx = b.x - 47, bz = b.y - 25;
      const dir = g.poss === 'home' ? 1 : -1;
      const targetA = dir > 0 ? 0 : Math.PI;
      let da = targetA - this.swingA;
      while (da > Math.PI) da -= Math.PI * 2; while (da < -Math.PI) da += Math.PI * 2;
      const k = this.camInit ? Math.min(1, dt * 4.2) : 1;
      this.swingA += da * k;
      const ca = Math.cos(this.swingA), sa = Math.sin(this.swingA);
      // 2K camera (v2.1.0 stage 5): closer & lower behind the offense's target hoop
      const p2x = ca * 49, p2y = 15.2 + Math.abs(sa) * 5, p2z = ca * 8.4;
      const l2x = dir * 9 + clamp(bx, -34, 34) * 0.27, l2y = 2.1, l2z = bz * 0.5;
      // broadcast camera: sideline, closer & lower
      const pBx = clamp(bx * 0.46, -25, 25), pBy = 14.5, pBz = -37;
      const lBx = clamp(bx * 0.36, -20, 20), lBy = 1.8, lBz = bz * 0.24;
      const camT = this.cameraMode === 'broadcast' ? 1 : 0;
      this.camBlend += (camT - this.camBlend) * (this.camInit ? Math.min(1, dt * 5) : 1);
      const bl = this.camBlend;
      const px = lerp(p2x, pBx, bl), py = lerp(p2y, pBy, bl), pz = lerp(p2z, pBz, bl);
      const lx = lerp(l2x, lBx, bl), ly = lerp(l2y, lBy, bl), lz = lerp(l2z, lBz, bl);
      const ks = this.camInit ? Math.min(1, dt * 7) : 1;
      this.camPos.x += (px - this.camPos.x) * ks; this.camPos.y += (py - this.camPos.y) * ks; this.camPos.z += (pz - this.camPos.z) * ks;
      this.camLook.x += (lx - this.camLook.x) * ks; this.camLook.y += (ly - this.camLook.y) * ks; this.camLook.z += (lz - this.camLook.z) * ks;
      this.camInit = true;
      this.punchV = Math.max(0, this.punchV - dt * 3.2);
      this.shakeV = Math.max(0, this.shakeV - dt * 3.5);
      const baseFov = this.cssW / this.cssH < 0.85 ? 64 : 52;
      this.camera.fov = baseFov - this.punchV * 1.8;
      this.camera.updateProjectionMatrix();
      const sh = this.shakeV * 0.25;
      this.camera.position.set(this.camPos.x + (Math.random() - 0.5) * sh, this.camPos.y + (Math.random() - 0.5) * sh, this.camPos.z);
      this.camera.lookAt(this.camLook.x, this.camLook.y, this.camLook.z);
      this.camera.updateMatrixWorld();
      // ── v2.1.0: push the live camera basis to the engine → joystick/keys are always screen-relative
      if (g.setCameraBasis) {
        const e = this.camera.matrixWorld.elements;
        const rx = e[0], rz = e[2];            // camera local +X (screen right) in world
        const fx = -e[8], fz = -e[10];         // camera forward (-Z) in world
        if (Math.hypot(rx, rz) > 1e-4 && Math.hypot(fx, fz) > 1e-4) g.setCameraBasis(rx, rz, fx, fz);
      }
    }

    _animate(dt) {
      const g = this.game, b = g.ball;
      this.phase += dt;
      const ctrlP = g.ctrlP;
      const takeoverOn = g.takeoverActive > 0;
      // LED scroll + sheen sweep + beam pulse
      if (this.ledTex) this.ledTex.offset.x = (this.ledTex.offset.x + dt * 0.035) % 1;
      if (this.sheenTex) { this.sheenTex.offset.x = (this.sheenTex.offset.x + dt * 0.012) % 1; this.sheenMat.opacity = 0.42 + Math.sin(this.phase * 0.7) * 0.08; }
      if (this.beamMat) this.beamMat.opacity = 0.30 + Math.sin(this.phase * 0.9) * 0.05;
      if (this.poolMat) this.poolMat.opacity = 0.26 + Math.sin(this.phase * 1.1) * 0.05;

      // ── crowd cheer (stand-up bounce wave)
      if (g.thrillT > 0) this.crowdThrill = Math.max(this.crowdThrill, Math.min(1, g.thrillT / 1.4));
      this.crowdThrill = Math.max(0, this.crowdThrill - dt * 0.45);
      const thr = this.crowdThrill;
      if (thr > 0.01 || this.crowdAnim) {
        const dummy = this._pDummy || (this._pDummy = new THREE.Object3D());
        const cb = this.crowdB, cp = this.crowdPhase, N = this.crowdN, t = this.phase;
        for (let i = 0; i < N; i++) {
          const x = cb[i * 5], y = cb[i * 5 + 1], z = cb[i * 5 + 2], rot = cb[i * 5 + 3], s = cb[i * 5 + 4];
          const ph = cp[i];
          // staggered jump + rising out of the seats
          const wave = Math.max(0, Math.sin(ph * 3 + t * 8.5)) * 0.55 * thr;
          const rise = thr > 0.4 ? (thr - 0.4) * 0.9 : 0;
          dummy.position.set(x, y + (thr > 0.01 ? (wave + rise * (0.6 + 0.4 * Math.sin(ph))) : 0), z);
          dummy.rotation.set(0, rot, thr > 0.01 ? Math.sin(ph + t * 6) * 0.12 * thr : 0);
          const ss = s * (1 + rise * 0.06);
          dummy.scale.set(ss, ss * (1 + (thr > 0.01 ? 0.08 * thr : 0)), ss);
          dummy.updateMatrix();
          this.cBody.setMatrixAt(i, dummy.matrix); this.cHead.setMatrixAt(i, dummy.matrix);
        }
        this.cBody.instanceMatrix.needsUpdate = true; this.cHead.instanceMatrix.needsUpdate = true;
        this.crowdAnim = thr > 0.01;
      }

      // ── ball
      const bY = Math.max(0, b.z || 0);
      this.ball.position.set(b.x - 47, bY + 0.46, b.y - 25);
      const bSpeed = Math.hypot(b.vx || 0, b.vy || 0) + Math.abs(b.vz || 0) * 0.5;
      const spin = (bSpeed > 0.5 ? bSpeed : (b.state === 'held' || b.state === 'pass' || b.state === 'shot' ? 4 : 0));
      if (b.state === 'held' && b.carrier) { if (spin > 0) this.ball.rotation.x -= dt * 3.5; }
      else if (spin > 0) { this.ball.rotation.x -= dt * spin * 0.55; this.ball.rotation.z += dt * spin * 0.2; }
      const bSh = clamp(1 - bY / 16, 0.35, 1);
      this.ballBlob.position.set(b.x - 47, 0.09, b.y - 25); this.ballBlob.scale.setScalar(bSh); this.ballBlob.material.opacity = 0.85 * bSh;

      // ── rim net shake + shot clock
      ['left', 'right'].forEach(k => {
        const hp = this.hoops[k]; if (!hp) return;
        const ud = hp.userData; const fx = g.rimFx ? g.rimFx[k] : 0;
        if (fx > 0.02) { ud.netShake = Math.max(ud.netShake, fx); }
        ud.netShake = Math.max(0, ud.netShake - dt * 2.4);
        const ns = ud.netShake;
        // v2.1.0 stage 5: the net ripples along the ball's pass-through direction
        const rd = (g.rimDir && g.rimDir[k]) || { x: 0, z: 1 };
        ud.net.scale.set(1 + Math.sin(this.phase * 32) * 0.06 * ns, 1 + ns * 0.38, 1 + Math.cos(this.phase * 28) * 0.06 * ns);
        ud.net.rotation.y = Math.sin(this.phase * 22) * 0.12 * ns;
        ud.net.rotation.x = rd.z * Math.sin(this.phase * 30) * 0.22 * ns;
        ud.net.rotation.z = -rd.x * Math.sin(this.phase * 30) * 0.22 * ns;
        const st = g.state;
        const val = (st === 'ft' || st === 'dead' || st === 'over') ? '--' : (st === 'shot' ? '●' : String(Math.max(0, Math.ceil(g.shotClock))));
        if (ud.scVal !== val) {
          ud.scVal = val; const c = ud.scCtx;
          c.fillStyle = '#0c1017'; c.fillRect(0, 0, 128, 64);
          c.fillStyle = val === '--' ? '#7a8698' : (g.shotClock < 5 && st === 'live' ? '#ff5a4d' : '#ff4136');
          c.font = '900 54px "Courier New", monospace'; c.textAlign = 'center'; c.textBaseline = 'middle';
          c.fillText(val, 64, 34);
          ud.scTex.needsUpdate = true;
        }
      });

      // ── players (v2.1.0 stage 1: every joint eases toward its target pose over ~0.1–0.15 s)
      const shot = b.shot || null;
      for (const p of g.all()) {
        let m = this.p3.get(p);
        if (!m) { this._addPlayerModel(p); m = this.p3.get(p); }
        const P = m.pose;
        const sp = Math.hypot(p.vx || 0, p.vy || 0);
        const moving = sp > 0.8;
        m.runPhase += dt * (5.2 + Math.min(sp, 20) * 1.1);
        const spN = clamp(sp / 13, 0, 1.25);
        const swingAmp = moving ? Math.min(1, sp / 8.5) * 0.95 : 0;
        const swing = moving ? Math.sin(m.runPhase) * swingAmp : 0;
        const bob = moving ? Math.abs(Math.sin(m.runPhase)) * 0.16 * Math.min(1, sp / 9) : 0;
        const z = p.z || 0;
        m.root.position.set(p.x - 47, z + bob, p.y - 25);
        const targetRot = -Math.atan2(p.fy || 0, p.fx || 1);
        let dr = targetRot - m.rotY;
        while (dr > Math.PI) dr -= Math.PI * 2; while (dr < -Math.PI) dr += Math.PI * 2;
        m.rotY += dr * Math.min(1, dt * 10);
        m.root.rotation.y = m.rotY;

        // lean into direction changes (lateral velocity in player-local space)
        const fx0 = p.fx || 1, fy0 = p.fy || 0;
        const latV = (-fy0 * (p.vx || 0) + fx0 * (p.vy || 0));
        const latLean = clamp(latV * 0.035, -0.26, 0.26) * (p.side === g.poss ? 0.6 : 1);

        // ── target pose (T = target, damped into P below)
        const T = { armLz: 0.08, armRz: 0.08, armLx: 0.12, armRx: -0.12, foreL: 0.3, foreR: 0.3,
          legLz: 0.06, legRz: -0.06, legLx: 0, legRx: 0, shinL: 0, shinR: 0,
          bodyPitch: 0, bodyRoll: latLean, crouch: 0, spin: 0, headY: 0 };
        const air = z > 0.05;
        const charging = !!p.charge;
        const isShooter = !!(shot && shot.p === p);
        const isDunk = isShooter && shot.type === 'dunk';
        const isLayup = isShooter && (shot.type === 'layup' || shot.type === 'floater');
        const uShot = isShooter ? clamp(shot.t / shot.dur, 0, 1) : 0;
        const carrier = g.ball.carrier === p || p.hasBall;
        const guarding = p.side !== g.poss && g.ball.carrier && !p.hasBall && Math.hypot(g.ball.carrier.x - p.x, g.ball.carrier.y - p.y) < 5.6;

        if (p.hangT > 0 && p.lastShotType === 'dunk') {
          const sw = Math.sin(this.phase * 14) * 0.25 * (p.hangT / 0.55);
          T.armLz = 3.0; T.armRz = 3.0; T.armLx = 0.18; T.armRx = -0.18; T.foreL = 0.1; T.foreR = 0.1;
          T.bodyRoll = sw; T.bodyPitch = -0.12;
          T.legLz = 0.35 + sw; T.legRz = -0.35 + sw; T.shinL = 0.4; T.shinR = 0.4;
        } else if (charging) {
          // shot: knee bend (crouch) → rise → arms up → wrist snap at release (follow-through held after)
          const cm = clamp(p.charge.m || 0, 0, 1.15);
          const lift = Math.min(1, cm * 2.2);
          T.crouch = -0.46 * (1 - lift);
          const a = 1.05 + cm * 1.85;
          T.armLz = a; T.armRz = a * 0.96; T.armLx = 0.16; T.armRx = -0.16;
          T.foreL = -0.25 * lift; T.foreR = -0.42 * lift;
          if (!air) { T.legLz = 0.12; T.legRz = -0.12; T.shinL = 0.32 * (1 - lift); T.shinR = 0.32 * (1 - lift); }
        } else if (isDunk && !p.hangT) {
          const twoHand = (p.attrs.dunk || 80) >= 94;
          const a = 1.3 + uShot * 1.8;
          T.armLz = twoHand ? a : 0.9 + uShot * 0.6; T.armRz = a; T.armLx = 0.14; T.armRx = -0.14; T.foreL = 0.15; T.foreR = 0.15;
          T.bodyPitch = -0.25 * (1 - uShot); T.legLz = 0.5; T.legRz = -0.35; T.shinL = 0.55; T.shinR = 0.3;
        } else if (isLayup) {
          const a = shot.type === 'floater' ? 2.15 : 2.55 + uShot * 0.3;
          T.armRz = a; T.armLz = 0.5; T.armLx = 0.35; T.armRx = -0.12; T.foreR = -0.18 * uShot;
          T.bodyPitch = -0.1; T.legLz = 0.85; T.legRz = -0.25; T.shinL = 0.85; T.shinR = 0.35;
        } else if (p.followT > 0 && !charging) {
          // follow-through: wrist snap then hold arms high for ~0.4 s
          const ft = p.followT;
          const snap = ft > 0.5 ? (ft - 0.5) / 0.15 : 0;        // wrist snap right after release
          const hold = clamp((ft - 0.05) / 0.2, 0, 1);
          T.armLz = lerp(2.3, 2.95, hold); T.armRz = lerp(2.3, 2.95, hold); T.armLx = 0.14; T.armRx = -0.14;
          T.foreL = -0.5; T.foreR = -0.75 - snap * 0.55;
          if (!air) { T.crouch = -0.1 * hold; T.legLz = 0.08; T.legRz = -0.08; }
        } else if (p.fakeT > 0 && p.gathered) {
          T.armLz = 1.75; T.armRz = 1.75; T.armLx = 0.22; T.armRx = -0.22; T.foreL = -0.55; T.foreR = -0.55; T.crouch = -0.12;
        } else if (air || p.jumpT > 0) {
          const reach = p.jumpT > 0 ? 1 : 0;
          T.armLz = 2.75 + reach * 0.2; T.armRz = 2.75 + reach * 0.2; T.armLx = 0.18; T.armRx = -0.18; T.foreL = 0.05; T.foreR = 0.05;
          T.legLz = 0.4; T.legRz = -0.3; T.shinL = 0.55; T.shinR = 0.3;
        } else if (p.handsUp) {
          T.crouch = -0.3; T.armLz = 2.9; T.armRz = 2.9; T.armLx = 0.28; T.armRx = -0.28; T.foreL = 0.06; T.foreR = 0.06;
          T.legLz = 0.08; T.legRz = -0.08; T.legLx = 0.2; T.legRx = -0.2;
        } else if (p.stealT > 0) {
          const st = clamp(p.stealT / 0.36, 0, 1);
          T.armRz = 0.8 + st * 0.8; T.armRx = -0.1; T.foreR = -0.15; T.armLz = 0.4; T.bodyPitch = -0.28 * st; T.crouch = -0.2;
          T.legLz = 0.45; T.legRz = -0.2; T.shinL = 0.4;
        } else if (p.catchT > 0 && !p.hasBall) {
          T.armLz = 2.55; T.armRz = 2.55; T.armLx = 0.2; T.armRx = -0.2; T.foreL = 0.1; T.foreR = 0.1;
        } else if (guarding || (p.tight && p.side !== g.poss)) {
          // defense: low knees, wide arms, side-step shuffle
          T.crouch = -0.38; T.legLx = 0.3; T.legRx = -0.3;
          const shuff = Math.sin(m.runPhase) * Math.min(1, sp / 8);
          T.armLz = 0.55 + shuff * 0.14; T.armRz = 0.55 - shuff * 0.14; T.armLx = 1.15; T.armRx = -1.15; T.foreL = 0.35; T.foreR = 0.35;
          T.legLz = 0.1 + shuff * 0.3; T.legRz = -0.1 - shuff * 0.3; T.shinL = 0.34; T.shinR = 0.34;
        } else if (p.postUp) {
          T.crouch = -0.2; T.bodyPitch = 0.08; T.armLz = 1.0; T.armRz = 1.0; T.armLx = 1.0; T.armRx = -1.0; T.foreL = 0.6; T.foreR = 0.6;
        } else if (carrier && b.state === 'held' && !charging) {
          if (p.gathered) {
            T.armLz = 1.4; T.armRz = 1.4; T.armLx = 0.25; T.armRx = -0.25; T.foreL = -0.4; T.foreR = -0.4; T.crouch = -0.12;
          } else {
            // dribble: the hand on the ball's side tracks the ball height & bounce (ball z = bounce sine)
            const bh = clamp(b.z || 0, 0, 1.3);
            const dxB = b.x - p.x, dyB = b.y - p.y;
            const lat = -fy0 * dxB + fx0 * dyB;         // + = left arm side (+Z local)
            const hand = (Math.abs(lat) > 0.08 ? (lat > 0 ? 1 : -1) : (p.dribHand || 1));
            const ang = 0.42 + bh * 1.0;
            if (hand > 0) {
              T.armLz = ang; T.armLx = 0.24 + clamp(lat * 0.55, -0.3, 0.45); T.foreL = 0.42 - bh * 0.28;
              T.armRz = 0.7 + Math.sin(m.runPhase) * 0.22; T.armRx = -0.32; T.foreR = 0.5;
            } else {
              T.armRz = ang; T.armRx = -0.24 + clamp(lat * 0.55, -0.45, 0.3); T.foreR = 0.42 - bh * 0.28;
              T.armLz = 0.7 + Math.sin(m.runPhase) * 0.22; T.armLx = 0.32; T.foreL = 0.5;
            }
            T.bodyPitch = -0.06 - 0.16 * spN;
            if (!moving) { T.crouch = -0.14 + bh * 0.05; T.legLz = 0.16; T.legRz = -0.16; T.shinL = 0.3 + bh * 0.28; T.shinR = 0.3 + bh * 0.28; }
          }
        } else if (moving) {
          // off-ball run: body leans forward, arms & legs swing
          T.bodyPitch = -0.05 - 0.22 * spN;
          T.armLz = -swing * 0.95 + 0.08; T.armRz = swing * 0.95 + 0.08; T.foreL = 0.35 + Math.max(0, swing) * 0.4; T.foreR = 0.35 + Math.max(0, -swing) * 0.4;
          T.legLz = swing; T.legRz = -swing;
          T.shinL = Math.max(0, -Math.sin(m.runPhase)) * 0.7 * Math.min(1, sp / 9);
          T.shinR = Math.max(0, Math.sin(m.runPhase)) * 0.7 * Math.min(1, sp / 9);
        } else {
          // idle: ready stance + breathing & tiny sway
          const br = Math.sin(this.phase * 1.7 + m.breathSeed);
          T.crouch = -0.1 + br * 0.012;
          T.legLz = 0.08; T.legRz = -0.08; T.shinL = 0.2; T.shinR = 0.2; T.legLx = 0.1; T.legRx = -0.1;
          T.armLz = 0.1 + br * 0.02; T.armRz = 0.1 - br * 0.02; T.armLx = 0.14 + br * 0.015; T.armRx = -0.14 - br * 0.015;
          T.foreL = 0.32; T.foreR = 0.32; T.bodyRoll += br * 0.012; T.headY = Math.sin(this.phase * 0.8 + m.breathSeed) * 0.05;
        }
        // ankle-breaker stumble
        if (p.stun > 0.12 && !charging) {
          const wob = Math.sin(this.phase * 18) * 0.24;
          T.bodyRoll += wob; T.armLz = 0.9 + wob; T.armRz = 0.9 - wob; T.armLx = 1.0; T.armRx = -1.0;
        }
        // dribble moves body english (spin adds a decaying full turn)
        if (p.moveT > 0 && p.moveKind) {
          const mt = clamp(p.moveT / 0.45, 0, 1);
          if (p.moveKind === 'cross') T.bodyRoll += Math.sin(mt * Math.PI) * 0.36;
          else if (p.moveKind === 'spin') { T.spin = (1 - mt) * Math.PI * 2; T.bodyRoll += Math.sin(mt * Math.PI) * 0.12; }
          else if (p.moveKind === 'stepback') { T.bodyPitch += Math.sin(mt * Math.PI) * 0.2; T.crouch -= mt * 0.1; }
          else if (p.moveKind === 'hesi') T.bodyRoll += Math.sin(mt * Math.PI * 2) * 0.18;
        }
        if (p.sprinting && moving) T.bodyPitch -= 0.1 * spN;

        // ── damp every joint toward its target (tau ≈ 0.09–0.12 s to settle)
        const kPose = 1 - Math.exp(-dt / 0.075);
        const kLeg = 1 - Math.exp(-dt / (moving ? 0.045 : 0.08));
        for (const key in T) {
          const kk = (key === 'legLz' || key === 'legRz' || key === 'shinL' || key === 'shinR') ? kLeg : kPose;
          P[key] += (T[key] - P[key]) * kk;
        }
        const B = m.body;
        m.tilt = P.bodyRoll;
        B.rotation.x = P.bodyRoll;
        B.rotation.y = P.spin;
        B.rotation.z = P.bodyPitch;
        B.position.y = m.baseBodyY + P.crouch;
        m.legL.rotation.z = P.legLz; m.legR.rotation.z = P.legRz;
        m.legL.rotation.x = P.legLx; m.legR.rotation.x = P.legRx;
        m.legL.userData.shin.rotation.z = -P.shinL; m.legR.userData.shin.rotation.z = -P.shinR;
        m.armL.rotation.z = P.armLz; m.armR.rotation.z = P.armRz; m.armL.rotation.x = P.armLx; m.armR.rotation.x = P.armRx;
        m.armL.userData.fore.rotation.z = P.foreL; m.armR.userData.fore.rotation.z = P.foreR;
        m.headG.rotation.y = P.headY;
        // feet rings
        const isCtrl = p === ctrlP;
        const pulse = 1 + Math.sin(this.phase * 6) * 0.06;
        if (isCtrl) {
          m.base.ringMat.color.set('#ffe08a'); m.base.ringMat.opacity = 0.95;
          m.ring.scale.setScalar(pulse * 1.05);
        } else {
          m.base.ringMat.color.set(p.side === 'home' ? ((g.opts.home && g.opts.home.colors && g.opts.home.colors.c2) || '#ffe08a') : ((g.opts.away && g.opts.away.colors && g.opts.away.colors.c2) || '#4ea1ff'));
          m.base.ringMat.opacity = p.side === 'home' ? 0.42 : 0.30;
          m.ring.scale.setScalar(1);
        }
        // takeover aura (either team when its takeover is active)
        const sideTk = p.side === 'home' ? takeoverOn : (g.takeoverActiveAway > 0);
        if (sideTk) {
          const auraCol = p.side === 'home' ? 0xffb300 : 0x4ea1ff;
          m.base.auraMat.color.setHex(auraCol);
          m.base.auraMat.opacity = 0.38 + Math.sin(this.phase * 7 + p.slot) * 0.16;
          m.aura.scale.setScalar(1 + Math.sin(this.phase * 5 + p.slot) * 0.08);
          m.aura.visible = true;
        } else m.aura.visible = false;
        m.marker.visible = isCtrl && !m.isRef;
        if (isCtrl) m.marker.position.y = (MODEL_H + 0.44 / m.scale) + Math.sin(this.phase * 5) * 0.12;
        m.blob.position.y = 0.07 - (z + bob);
        const shs = clamp(1 - z / 10, 0.45, 1); m.blob.scale.setScalar(shs);
        m.blob.visible = true;
      }

      // ── referees: follow the ball, raise arm on calls
      const refArm = g.refArm > 0;
      const offHoopX = g.poss === 'home' ? 41.75 : -41.75, offDir = g.poss === 'home' ? 1 : -1;
      const ballX = b.x - 47, ballZ = b.y - 25;
      const refTargets = [
        { x: offHoopX + offDir * 5.8, z: ballZ > 0 ? -15 : 15 },                        // lead official on the baseline
        { x: clamp(ballX * 0.72 - offDir * 7, -40, 40), z: (ballZ > 0 ? 27.0 : -27.0) } // trail official on the sideline
      ];
      this.refs.forEach((R, i) => {
        const tg = refTargets[i];
        const dx = tg.x - R.x, dz = tg.z - R.z, dd = Math.hypot(dx, dz);
        const spd = 15 * dt;
        let moving = false;
        if (dd > 0.4) { const step = Math.min(dd, spd); R.x += dx / dd * step; R.z += dz / dd * step; moving = step > 0.03; }
        R.phase += dt * (moving ? 9 : 1.5);
        const m = R.m;
        m.root.position.set(R.x, moving ? Math.abs(Math.sin(R.phase)) * 0.12 : 0, R.z);
        // face the ball
        const fr = Math.atan2(-(ballZ - R.z), ballX - R.x);
        let d = fr - R.rot; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
        R.rot += d * Math.min(1, dt * 6); m.root.rotation.y = R.rot;
        const sw = moving ? Math.sin(R.phase) * 0.6 : 0;
        m.legL.rotation.z = sw; m.legR.rotation.z = -sw;
        m.legL.userData.shin.rotation.z = moving ? -Math.max(0, -Math.sin(R.phase)) * 0.5 : 0;
        m.legR.userData.shin.rotation.z = moving ? -Math.max(0, Math.sin(R.phase)) * 0.5 : 0;
        // referee stance (slight crouch, hands on knees) + arm raise on foul/violation/score
        const raise = refArm ? clamp((g.refArm > 0.25 ? 1 : g.refArm / 0.25), 0, 1) : 0;
        R.arm += (raise - R.arm) * Math.min(1, dt * 14);
        m.body.position.y = m.baseBodyY - 0.08;
        if (R.arm > 0.05) {
          m.armR.rotation.z = lerp(0.35, 3.0, R.arm); m.armR.rotation.x = -0.05;
          m.armR.userData.fore.rotation.z = lerp(0.5, 0.05, R.arm);
        } else { m.armR.rotation.z = 0.35; m.armR.rotation.x = -0.25; m.armR.userData.fore.rotation.z = 0.6; }
        m.armL.rotation.z = 0.35; m.armL.rotation.x = 0.25; m.armL.userData.fore.rotation.z = 0.6;
        m.blob.position.y = 0.07 - m.root.position.y;
      });

      // ── particles (confetti / sparks) & shockwave
      const parts = this.parts;
      if (parts.length) {
        const dummy = this._pDummy;
        for (let k = parts.length - 1; k >= 0; k--) {
          const p = parts[k];
          p.life -= dt;
          if (p.life <= 0) {
            dummy.position.set(0, -50, 0); dummy.scale.setScalar(0); dummy.updateMatrix(); this.pMesh.setMatrixAt(p.i, dummy.matrix);
            parts.splice(k, 1); continue;
          }
          p.vy -= 16 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
          if (p.y < 0.08) { p.y = 0.08; p.vy = -p.vy * 0.32; p.vx *= 0.7; p.vz *= 0.7; }
          p.rx += p.rv * dt; p.ry += p.rv * 0.7 * dt;
          const lifeK = clamp(p.life / (p.max * 0.5), 0, 1);
          dummy.position.set(p.x, p.y, p.z); dummy.rotation.set(p.rx, p.ry, p.rv);
          dummy.scale.setScalar(p.s * (0.4 + 0.6 * lifeK)); dummy.updateMatrix();
          this.pMesh.setMatrixAt(p.i, dummy.matrix);
        }
        this.pMesh.instanceMatrix.needsUpdate = true;
      }
      if (this.shockT > 0) {
        this.shockT -= dt;
        const u = 1 - clamp(this.shockT / this.shockMax, 0, 1);
        const sc = 0.6 + u * this.shockScale;
        this.shockMesh.scale.setScalar(sc);
        this.shockMat.opacity = Math.max(0, 0.75 * (1 - u));
        if (this.shockT <= 0) this.shockMesh.visible = false;
      }
    }

    dispose() {
      this._disposed = true; cancelAnimationFrame(this._raf);
      try {
        if (this.renderer) { this.renderer.dispose(); }
        if (this.courtMesh && this.courtMesh.material && this.courtMesh.material.map) this.courtMesh.material.map.dispose();
      } catch (e) { }
    }
  }

  // ───────────────────────── MY TEAM lobby preview ─────────────────────────
  class Lobby3D {
    constructor(canvas) {
      this.canvas = canvas; this.ok = false;
      try { this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }); } catch (e) { return; }
      this.ok = true;
      this.renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 1.5));
      this.renderer.setClearColor(0x000000, 0);
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.15;
      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(36, 1.6, 0.1, 200);
      this.camera.position.set(9.2, 5.6, 9.6); this.camera.lookAt(0, 3.5, 0);
      this.scene.add(new THREE.HemisphereLight(0xdce9ff, 0x241a12, 0.9));
      const key = new THREE.DirectionalLight(0xfff2df, 2.4); key.position.set(6, 14, 8); this.scene.add(key);
      const rim = new THREE.DirectionalLight(0x6fb4ff, 1.6); rim.position.set(-8, 6, -7); this.scene.add(rim);
      const warm = new THREE.DirectionalLight(0xffb46a, 0.9); warm.position.set(-6, 3, 8); this.scene.add(warm);
      this.pedestal = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.9, 0.4, 32), lambert('#1b2330'));
      this.pedestal.position.y = -0.2; this.scene.add(this.pedestal);
      this.glow = new THREE.Mesh(new THREE.RingGeometry(2.75, 3.15, 40), basic('#ffd166', { transparent: true, opacity: 0.65, side: THREE.DoubleSide }));
      this.glow.rotation.x = -Math.PI / 2; this.glow.position.y = 0.03; this.scene.add(this.glow);
      // backdrop light cone for a showroom feel
      const bg = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 4.2, 12, 16, 1, true), new THREE.MeshBasicMaterial({ map: makeBeamTexture(), color: 0xffe9c4, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
      bg.position.y = 6; this.scene.add(bg);
      this.root = new THREE.Group(); this.scene.add(this.root);
      this.model = null; this.phase = 0; this._last = 0; this._disposed = false;
      this._bound = this.frame.bind(this);
      this.resize();
      this._raf = requestAnimationFrame(this._bound);
    }
    setPlayer(p, team) {
      if (!this.ok) return;
      if (this.model) { this.root.remove(this.model.root); this.model = null; }
      const prof = p.prof || (D.profileFor ? D.profileFor(p.name) : null);
      const look = p.look || {}; const A = (prof && prof.app) || {};
      const h = hashStr(p.name + p.number);
      const heightFt = (p.attrs && p.attrs.height) || (prof ? prof.h / 30.48 : 6.6667);
      const hCm = look.h || (prof ? prof.h : Math.round(heightFt * 30.48));
      let wKg = look.w || (prof ? prof.w : 0) || Math.round(24.5 * Math.pow(hCm / 100, 2));
      let wsCm = look.ws || (prof ? prof.ws : 0) || Math.round(hCm * 1.02);
      const m = buildPlayerModel({
        skin: look.skin || A.skin || SKIN_TONES[h % SKIN_TONES.length],
        hair: look.hair || A.hair || HAIR_TONES[(h >> 3) % HAIR_TONES.length],
        hairStyle: look.hairStyle || A.hairStyle || 'short', beard: look.beard !== undefined ? look.beard : (A.beard || 'none'),
        accessory: look.accessory !== undefined ? look.accessory : (A.accessory || ''),
        name: p.name, number: p.number === undefined ? 7 : p.number,
        c1: team.c1, c2: team.c2, shorts: team.c1,
        heightFt, weightKg: wKg, wingspanFt: wsCm / 30.48, shoulderAdj: A.shoulderAdj || 0,
        ringColor: team.c2, ringOpacity: 0.85, isHome: true, faceUrl: p.faceUrl || look.faceUrl || (prof && prof.face) || null
      });
      // constant showroom height (~5.4 units) on the pedestal
      m.root.scale.setScalar(5.4 / MODEL_H);
      m.ring.visible = true; m.marker.visible = false; m.aura.visible = false;
      m.armL.rotation.z = 0.35; m.armR.rotation.z = 0.35; m.armL.rotation.x = 0.55; m.armR.rotation.x = -0.55;
      m.armL.userData.fore.rotation.z = 0.9; m.armR.userData.fore.rotation.z = 0.9;
      m.legL.rotation.z = 0.08; m.legR.rotation.z = -0.08;
      this.root.add(m.root); this.model = m;
      this.pedestal.material.color.set(team.c1); this.glow.material.color.set(team.c2);
      this.team = team;
    }
    resize() {
      if (!this.ok) return;
      const el = this.canvas.parentElement || this.canvas; const r = el.getBoundingClientRect();
      const w = Math.max(160, Math.round(r.width)), h = Math.max(160, Math.round(r.height));
      this.renderer.setSize(w, h, false);
      this.canvas.style.width = w + 'px'; this.canvas.style.height = h + 'px';
      this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    }
    frame() {
      if (this._disposed) return;
      this._raf = requestAnimationFrame(this._bound);
      const now = performance.now(); let dt = (now - this._last) / 1000; this._last = now; if (!(dt > 0) || dt > 0.1) dt = 0.016;
      this.phase += dt;
      if (this.model) {
        this.model.root.rotation.y = -Math.PI * 0.25 + Math.sin(this.phase * 0.55) * 0.75;
        this.model.root.position.y = Math.sin(this.phase * 1.4) * 0.05;
        if (this.model.base && this.model.base.auraMat) this.model.base.auraMat.opacity = 0;
        if (this.model.aura) this.model.aura.visible = false;
        if (this.model.marker) this.model.marker.visible = false;
      }
      this.glow.material.opacity = 0.5 + Math.sin(this.phase * 2.2) * 0.18;
      try { this.renderer.render(this.scene, this.camera); } catch (e) { }
    }
    dispose() { this._disposed = true; cancelAnimationFrame(this._raf); try { this.renderer.dispose(); } catch (e) { } }
  }

  global.NBA2K_R3D = { R3D, Lobby3D, buildPlayerModel, hasWebGL: () => { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; } } };
})(window);
