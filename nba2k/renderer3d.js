/* NBA 2K27 Web — renderer3d.js
 * Three.js WebGL 3D renderer for the 5v5 engine (court, hoops, 10 articulated players, ball, arena)
 * + a small 3D lobby preview for the MY TEAM window.
 * World mapping: engine (x 0..94, y 0..50, z up in feet) → three (X = x-47, Y = z, Z = y-25).
 */
(function (global) {
  'use strict';
  const D = global.NBA2K_DATA;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const THREE = global.THREE;

  const STATIC = {  // ── shared resources ──
    geos: {}, mats: {}, tex: {}, jerseyCache: {}
  };
  function geo(key, make) { return STATIC.geos[key] || (STATIC.geos[key] = make()); }
  function mat(key, make) { return STATIC.mats[key] || (STATIC.mats[key] = make()); }
  function lambert(color, opts) { return new THREE.MeshLambertMaterial(Object.assign({ color }, opts || {})); }
  function basic(color, opts) { return new THREE.MeshBasicMaterial(Object.assign({ color }, opts || {})); }

  function hashStr(s) { let h = 2166136261; s = String(s || ''); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return Math.abs(h); }
  const SKIN_TONES = ['#f1c9a5', '#e2b083', '#c99262', '#a87347', '#82552f', '#5c3a20'];
  const HAIR_TONES = ['#15110e', '#241810', '#3a2414', '#4a2d18', '#1a1a22', '#2b2a28'];

  // ───────────────────────── court texture (Canvas 2D → CanvasTexture) ─────────────────────────
  function drawCourtTexture(courtKey, home, away) {
    const ct = D.COURTS.find(c => c.key === courtKey) || D.COURTS[0];
    const W = 2048, H = 1088;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const c = cv.getContext('2d');
    const sx = W / 94, sy = H / 50;
    const X = v => v * sx, Y = v => v * sy;
    // base
    c.fillStyle = ct.floor; c.fillRect(0, 0, W, H);
    if (ct.street) {
      // asphalt
      for (let i = 0; i < 2600; i++) {
        const x = Math.random() * W, y = Math.random() * H, r = 0.6 + Math.random() * 1.8;
        c.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.07)';
        c.fillRect(x, y, r * 2.4, r);
      }
      c.strokeStyle = 'rgba(0,0,0,0.22)'; c.lineWidth = 2;
      for (let i = 0; i < 8; i++) { // cracks
        c.beginPath(); let x = Math.random() * W, y = Math.random() * H; c.moveTo(x, y);
        for (let k = 0; k < 6; k++) { x += (Math.random() - 0.5) * 120; y += (Math.random() - 0.5) * 90; c.lineTo(x, y); }
        c.stroke();
      }
    } else if (ct.era && (ct.era === '1984' || ct.era === '1991')) {
      // vintage parquet checker
      const cell = 2.35 * sx;
      for (let iy = 0; iy < Math.ceil(H / cell); iy++) for (let ix = 0; ix < Math.ceil(W / cell); ix++) {
        if ((ix + iy) % 2 === 0) continue;
        c.fillStyle = 'rgba(0,0,0,0.06)'; c.fillRect(ix * cell, iy * cell, cell, cell);
      }
      c.globalAlpha = 0.10; c.fillStyle = '#7a4a1c'; c.fillRect(0, 0, W, H); c.globalAlpha = 1;
    }
    // hardwood planks (lengthwise)
    if (!ct.street) {
      const plankH = sy * 0.92;
      for (let y = 0, i = 0; y < H; y += plankH, i++) {
        if (i % 2 === 0) { c.fillStyle = ct.floor2; c.globalAlpha = 0.42; c.fillRect(0, y, W, plankH); c.globalAlpha = 1; }
        c.fillStyle = 'rgba(40,22,8,0.20)'; c.fillRect(0, y, W, 1.5);
      }
      // plank end seams staggered
      c.fillStyle = 'rgba(40,22,8,0.13)';
      for (let row = 0; row < 50; row++) {
        const y = row * plankH, off = (row % 5) * 1.9;
        for (let x = off * sx; x < W; x += 9.4 * sx) c.fillRect(x, y, 2, plankH);
      }
      // soft sheen
      const gr = c.createLinearGradient(0, 0, W, H);
      gr.addColorStop(0, 'rgba(255,255,255,0.10)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.0)'); gr.addColorStop(1, 'rgba(255,255,255,0.06)');
      c.fillStyle = gr; c.fillRect(0, 0, W, H);
    }
    // out of bounds border line
    const lw = Math.max(3, sx * 0.16);
    c.strokeStyle = ct.line; c.lineWidth = lw; c.lineJoin = 'miter';
    c.strokeRect(X(0.25), Y(0.25), X(93.5), Y(49.5));
    // center line + circle + logo
    c.beginPath(); c.moveTo(X(47), Y(0.25)); c.lineTo(X(47), Y(49.75)); c.stroke();
    c.beginPath(); c.arc(X(47), Y(25), X(6), 0, Math.PI * 2); c.stroke();
    c.beginPath(); c.arc(X(47), Y(25), X(2), 0, Math.PI * 2); c.stroke();
    // center logo (home team)
    c.save(); c.translate(X(47), Y(25));
    c.fillStyle = home && home.colors ? home.colors.c1 : '#222'; c.globalAlpha = 0.88;
    c.beginPath(); c.arc(0, 0, X(4.1), 0, Math.PI * 2); c.fill(); c.globalAlpha = 1;
    c.strokeStyle = home && home.colors ? home.colors.c2 : '#fff'; c.lineWidth = lw * 1.4; c.stroke();
    c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = '900 ' + Math.round(X(3.3)) + 'px system-ui, sans-serif';
    c.fillText(home && home.abbr ? home.abbr : '2K', 0, -X(0.55));
    c.font = '700 ' + Math.round(X(1.0)) + 'px system-ui, sans-serif'; c.fillStyle = 'rgba(255,255,255,0.85)';
    c.fillText('NBA 2K27', 0, X(1.75));
    c.restore();
    // both halves
    [[5.25, 1], [88.75, -1]].forEach(([hx, dir]) => {
      const dirIn = dir; // toward center
      // paint / key
      const keyX0 = dir > 0 ? 0 : 94 - 19;
      c.fillStyle = ct.keyCol; c.globalAlpha = 0.9;
      c.fillRect(X(keyX0), Y(17), X(19), Y(16)); c.globalAlpha = 1;
      c.strokeStyle = ct.line; c.lineWidth = lw; c.strokeRect(X(keyX0), Y(17), X(19), Y(16));
      // FT circle
      c.beginPath(); c.arc(X(hx + dir * 13.75), Y(25), X(6), 0, Math.PI * 2); c.stroke();
      c.setLineDash([lw * 2, lw * 2]); c.beginPath(); c.arc(X(hx + dir * 13.75), Y(25), X(6), Math.PI / 2, Math.PI * 1.5); c.stroke(); c.setLineDash([]);
      // restricted area arc
      c.beginPath(); c.arc(X(hx), Y(25), X(4), 0, Math.PI * 2); c.stroke();
      // three point line: corner lines at 22ft from hoop center, arc r=23.75
      const cornerY1 = 25 - 22, cornerY2 = 25 + 22;
      const dxArc = Math.sqrt(23.75 * 23.75 - 22 * 22); // 8.94
      c.beginPath();
      if (dir > 0) { c.moveTo(X(0.25), Y(cornerY1)); c.lineTo(X(hx + dxArc), Y(cornerY1)); }
      else { c.moveTo(X(93.75), Y(cornerY1)); c.lineTo(X(hx - dxArc), Y(cornerY1)); }
      c.stroke();
      c.beginPath();
      if (dir > 0) { c.moveTo(X(0.25), Y(cornerY2)); c.lineTo(X(hx + dxArc), Y(cornerY2)); }
      else { c.moveTo(X(93.75), Y(cornerY2)); c.lineTo(X(hx - dxArc), Y(cornerY2)); }
      c.stroke();
      c.beginPath();
      const a1 = Math.atan2(cornerY1 - 25, dxArc), a2 = Math.atan2(cornerY2 - 25, dxArc);
      if (dir > 0) c.arc(X(hx), Y(25), X(23.75), a1, a2, false);
      else c.arc(X(hx), Y(25), X(23.75), Math.PI - a2, Math.PI - a1, false);
      c.stroke();
      // lane hash marks
      for (let i = 0; i < 4; i++) {
        const x = hx + dir * (7 + i * 3.5);
        c.beginPath(); c.moveTo(X(x), Y(17)); c.lineTo(X(x), Y(16.0)); c.stroke();
        c.beginPath(); c.moveTo(X(x), Y(33)); c.lineTo(X(x), Y(34.0)); c.stroke();
      }
      // baseline team wordmark
      c.save();
      const tx = dir > 0 ? X(81) : X(13);
      c.translate(tx, Y(25)); c.rotate(dir > 0 ? -Math.PI / 2 : Math.PI / 2);
      c.fillStyle = 'rgba(255,255,255,0.20)'; c.font = '900 ' + Math.round(X(5.4)) + 'px system-ui, sans-serif';
      c.textAlign = 'center'; c.textBaseline = 'middle';
      const tm = dir > 0 ? away : home;
      c.fillText((tm && tm.abbr ? tm.abbr : 'NBA'), 0, 0);
      c.restore();
    });
    // street court extra: painted key accent + chain-link border
    if (ct.street) {
      c.fillStyle = 'rgba(242,193,78,0.09)'; c.fillRect(0, 0, W, H);
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.anisotropy = 4; tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  function makeBallTexture() {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128;
    const c = cv.getContext('2d');
    c.fillStyle = '#e06a25'; c.fillRect(0, 0, 256, 128);
    // subtle pebble
    for (let i = 0; i < 900; i++) { c.fillStyle = 'rgba(0,0,0,' + (Math.random() * 0.09) + ')'; c.fillRect(Math.random() * 256, Math.random() * 128, 1.5, 1.5); }
    c.strokeStyle = '#1a120c'; c.lineWidth = 4;
    c.beginPath(); c.moveTo(0, 64); c.lineTo(256, 64); c.stroke();             // horizontal seam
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
    g.addColorStop(0, 'rgba(0,0,0,0.55)'); g.addColorStop(0.6, 'rgba(0,0,0,0.28)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g; c.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(cv);
  }
  function makeBallNodeTexture(mode, accent) {
    const cv = document.createElement('canvas'); cv.width = 2048; cv.height = 64;
    const c = cv.getContext('2d');
    c.fillStyle = '#0a0e15'; c.fillRect(0, 0, 2048, 64);
    c.fillStyle = accent || '#ffd166'; c.font = '900 34px system-ui, sans-serif'; c.textBaseline = 'middle';
    const txt = '  NBA 2K27 · WEB EDITION  ★  ' + (mode || 'AI MATCH') + '  ★  ';
    let x = 0; while (x < 2048) { c.fillText(txt, x, 34); x += c.measureText(txt).width; }
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = THREE.RepeatWrapping;
    return tex;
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

  // ───────────────────────── articulated player model ─────────────────────────
  function buildPlayerModel(opts) {
    const skin = opts.skin || '#c99262';
    const hair = opts.hair || '#1a1512';
    const jersey = opts.c1 || '#e8873a';
    const jersey2 = opts.c2 || '#ffffff';
    const shorts = opts.shorts || jersey;
    const number = opts.number === undefined ? 0 : opts.number;
    const isHome = !!opts.isHome;
    const dark = new THREE.Color(jersey).getHSL({}).l > 0.62;
    const numCol = dark ? '#101418' : '#ffffff';
    const numOut = dark ? '#ffffff' : '#101418';
    const root = new THREE.Group();
    const body = new THREE.Group(); root.add(body);
    const M = {
      skin: lambert(skin), hair: lambert(hair), jersey: lambert(jersey), jersey2: lambert(jersey2),
      shorts: lambert(shorts), shoe: lambert(opts.shoe || '#f2f4f8'), sole: lambert('#1a1d24'), black: lambert('#12151c')
    };
    // torso
    const torso = new THREE.Mesh(geo('torso', () => new THREE.BoxGeometry(0.62, 1.72, 1.0)), M.jersey);
    torso.position.y = 4.72; body.add(torso);
    // shoulder pads / trim
    const trim = new THREE.Mesh(geo('trim', () => new THREE.BoxGeometry(0.65, 0.16, 1.04)), M.jersey2);
    trim.position.y = 5.5; body.add(trim);
    const waistTrim = new THREE.Mesh(geo('trim2', () => new THREE.BoxGeometry(0.64, 0.12, 1.02)), M.jersey2);
    waistTrim.position.y = 4.06; body.add(waistTrim);
    // number planes (front + back)
    const numGeo = geo('numplane', () => new THREE.PlaneGeometry(0.66, 0.8));
    const ntex = makeNumberTexture(number, numCol, numOut);
    const nmat = new THREE.MeshBasicMaterial({ map: ntex, transparent: true });
    const front = new THREE.Mesh(numGeo, nmat); front.position.set(0.312, 4.78, 0); front.rotation.y = Math.PI / 2; body.add(front);
    const backM = new THREE.Mesh(numGeo, nmat); backM.position.set(-0.312, 4.82, 0); backM.rotation.y = -Math.PI / 2; body.add(backM);
    // name strip on back (small)
    const nameCv = document.createElement('canvas'); nameCv.width = 256; nameCv.height = 48;
    const nc = nameCv.getContext('2d'); nc.fillStyle = numCol; nc.font = '800 30px system-ui, sans-serif'; nc.textAlign = 'center'; nc.textBaseline = 'middle';
    const nmTxt = String(opts.name || '').split(' ')[0].slice(0, 9); nc.fillText(nmTxt, 128, 26);
    const nmTex = new THREE.CanvasTexture(nameCv); nmTex.colorSpace = THREE.SRGBColorSpace;
    const nameMesh = new THREE.Mesh(geo('nameplane', () => new THREE.PlaneGeometry(0.95, 0.18)), new THREE.MeshBasicMaterial({ map: nmTex, transparent: true }));
    nameMesh.position.set(-0.312, 5.32, 0); nameMesh.rotation.y = -Math.PI / 2; body.add(nameMesh);
    // shorts
    const shortsM = new THREE.Mesh(geo('shorts', () => new THREE.BoxGeometry(0.66, 0.92, 1.08)), M.shorts);
    shortsM.position.y = 3.55; body.add(shortsM);
    const shortTrim = new THREE.Mesh(geo('strim', () => new THREE.BoxGeometry(0.68, 0.12, 1.1)), M.jersey2);
    shortTrim.position.y = 3.12; body.add(shortTrim);
    // neck + head
    const neck = new THREE.Mesh(geo('neck', () => new THREE.CylinderGeometry(0.19, 0.22, 0.24, 8)), M.skin);
    neck.position.y = 5.74; body.add(neck);
    const headG = new THREE.Group(); headG.position.y = 6.12; body.add(headG);
    const head = new THREE.Mesh(geo('head', () => new THREE.SphereGeometry(0.4, 12, 10)), M.skin);
    head.scale.set(1, 1.08, 0.95); headG.add(head);
    const hairM = new THREE.Mesh(geo('hair', () => new THREE.SphereGeometry(0.42, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.52)), M.hair);
    hairM.scale.set(1, 1.05, 0.97); hairM.position.y = 0.03; headG.add(hairM);
    if (opts.accessory === 'headband') {
      const hb = new THREE.Mesh(geo('headband', () => new THREE.CylinderGeometry(0.415, 0.415, 0.1, 14, 1, true)), lambert('#f5f5f5', { side: THREE.DoubleSide }));
      hb.position.y = 0.12; headG.add(hb);
    }
    // arms: pivot at shoulder (y=5.42, z=±0.62)
    const armGeo = geo('arm', () => new THREE.BoxGeometry(0.24, 0.86, 0.26));
    const foreGeo = geo('fore', () => new THREE.BoxGeometry(0.21, 0.82, 0.22));
    const handGeo = geo('hand', () => new THREE.SphereGeometry(0.16, 8, 6));
    const sleeveGeo = geo('sleeve', () => new THREE.BoxGeometry(0.28, 0.3, 0.3));
    function arm(side) {
      const g = new THREE.Group(); g.position.set(0, 5.42, side * 0.63);
      const slv = new THREE.Mesh(sleeveGeo, M.jersey); slv.position.y = -0.14; g.add(slv);
      const up = new THREE.Mesh(armGeo, M.skin); up.position.y = -0.52; g.add(up);
      const fg = new THREE.Group(); fg.position.y = -0.95; g.add(fg);
      const fo = new THREE.Mesh(foreGeo, M.skin); fo.position.y = -0.38; fg.add(fo);
      const hd = new THREE.Mesh(handGeo, M.skin); hd.position.y = -0.84; fg.add(hd);
      if (opts.accessory === 'armband' && side < 0) {
        const ab = new THREE.Mesh(geo('armband', () => new THREE.CylinderGeometry(0.19, 0.19, 0.14, 10)), lambert('#f5f5f5'));
        ab.position.y = -0.42; g.add(ab);
      }
      g.userData.fore = fg;
      body.add(g);
      return g;
    }
    const armL = arm(1), armR = arm(-1);
    // legs: pivot at hip (y=3.32, z=±0.3)
    const thighGeo = geo('thigh', () => new THREE.BoxGeometry(0.32, 0.9, 0.36));
    const shinGeo = geo('shin', () => new THREE.BoxGeometry(0.24, 0.95, 0.26));
    const shoeGeo = geo('shoe', () => new THREE.BoxGeometry(0.62, 0.24, 0.34));
    const sockGeo = geo('sock', () => new THREE.BoxGeometry(0.25, 0.22, 0.27));
    function leg(side) {
      const g = new THREE.Group(); g.position.set(0, 3.32, side * 0.29);
      const th = new THREE.Mesh(thighGeo, M.skin); th.position.y = -0.42; g.add(th);
      const fg = new THREE.Group(); fg.position.y = -0.86; g.add(fg);
      const sh = new THREE.Mesh(shinGeo, M.skin); sh.position.y = -0.4; fg.add(sh);
      const sock = new THREE.Mesh(sockGeo, M.shoe); sock.position.y = -0.86; fg.add(sock);
      const shoe = new THREE.Mesh(shoeGeo, M.shoe); shoe.position.set(0.14, -1.04, 0); fg.add(shoe);
      const sole = new THREE.Mesh(geo('sole', () => new THREE.BoxGeometry(0.64, 0.06, 0.36)), M.sole); sole.position.set(0.14, -1.16, 0); fg.add(sole);
      g.userData.shin = fg;
      body.add(g);
      return g;
    }
    const legL = leg(1), legR = leg(-1);
    // ground rings (feet indicator)
    const ringGeo = geo('ring', () => new THREE.RingGeometry(1.05, 1.36, 26));
    const ringMat = basic(opts.ringColor || '#ffffff', { transparent: true, opacity: opts.ringOpacity === undefined ? 0.55 : opts.ringOpacity, depthWrite: false, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(ringGeo, ringMat); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.11; root.add(ring);
    const auraGeo = geo('aura', () => new THREE.RingGeometry(1.3, 2.3, 30));
    const auraMat = basic('#ffb300', { transparent: true, opacity: 0.0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    const aura = new THREE.Mesh(auraGeo, auraMat); aura.rotation.x = -Math.PI / 2; aura.position.y = 0.13; root.add(aura);
    // blob shadow
    const blobMat = mat('blob', () => new THREE.MeshBasicMaterial({ map: makeBlobTexture(), transparent: true, depthWrite: false }));
    const blob = new THREE.Mesh(geo('blobplane', () => new THREE.PlaneGeometry(2.4, 2.4)), blobMat);
    blob.rotation.x = -Math.PI / 2; blob.position.y = 0.07; root.add(blob);
    // player tag for controlled marker — small arrow cone above head
    const marker = new THREE.Mesh(geo('marker', () => new THREE.ConeGeometry(0.28, 0.5, 4)), basic(opts.markerColor || '#ffd166', { transparent: true, opacity: 0.95 }));
    marker.rotation.x = Math.PI; marker.position.y = 7.3; marker.visible = false; root.add(marker);
    return {
      root, body, torso, headG, armL, armR, legL, legR, ring, aura, blob, marker, numMat: nmat, M,
      base: { ringMat, auraMat, markerMat: marker.material },
      scale: opts.height ? opts.height / 6.8 : 1
    };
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
      this.dprCap = mobile ? 1.35 : 1.6;
      this.renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, this.dprCap));
      this.renderer.setClearColor(0x070b12, 1);
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.scene = new THREE.Scene();
      this.scene.background = new THREE.Color(0x070b12);
      this.scene.fog = new THREE.Fog(0x070b12, 90, 175);
      this.camera = new THREE.PerspectiveCamera(52, 1.6, 0.2, 400);
      this.camera.position.set(58, 17.5, 0);
      this.cameraMode = '2k'; // '2k' | 'broadcast'
      this.camBlend = 0; this.swingA = 0; this.camPos = new THREE.Vector3(58, 17.5, 0); this.camLook = new THREE.Vector3(0, 1, 0);
      this.punchV = 0; this.shakeV = 0;
      this.phase = 0; this.camInit = false;
      this.cssW = 1; this.cssH = 1;
      this._frames = 0; this._raf = 0; this._last = 0; this._disposed = false;
      this._proj = new THREE.Vector3();
      this._buildScene();
      this.resize();
      this._boundLoop = this.frame.bind(this);
      this._raf = requestAnimationFrame(this._boundLoop);
    }

    _buildScene() {
      const sc = this.scene, g = this.game;
      // lights
      sc.add(new THREE.HemisphereLight(0xe6efff, 0x1a1f2b, 0.85));
      const d1 = new THREE.DirectionalLight(0xffffff, 1.15); d1.position.set(10, 46, 16); sc.add(d1);
      const d2 = new THREE.DirectionalLight(0xffe2bd, 0.45); d2.position.set(-24, 30, -20); sc.add(d2);
      // arena floor (apron)
      const ct = g.court || D.COURTS[0];
      const apronMat = lambert(ct.apron || '#0f141d');
      const apron = new THREE.Mesh(new THREE.PlaneGeometry(150, 104), apronMat);
      apron.rotation.x = -Math.PI / 2; apron.position.y = -0.05; sc.add(apron);
      // team-color boundary band
      const hc = (g.opts.home && g.opts.home.colors) || { c1: '#1d428a', c2: '#ffc72c' };
      const ac = (g.opts.away && g.opts.away.colors) || { c1: '#552583', c2: '#fdb927' };
      const bandL = new THREE.Mesh(new THREE.PlaneGeometry(96, 5), lambert(hc.c1));
      bandL.rotation.x = -Math.PI / 2; bandL.position.set(0, -0.02, -27.5); sc.add(bandL);
      const bandR = new THREE.Mesh(new THREE.PlaneGeometry(96, 5), lambert(ac.c1));
      bandR.rotation.x = -Math.PI / 2; bandR.position.set(0, -0.02, 27.5); sc.add(bandR);
      // court
      const courtMat = new THREE.MeshLambertMaterial({ map: drawCourtTexture(ct.key, g.opts.home, g.opts.away) });
      const court = new THREE.Mesh(new THREE.PlaneGeometry(94, 50), courtMat);
      court.rotation.x = -Math.PI / 2; court.position.y = 0; sc.add(court);
      this.courtMesh = court;
      // LED ribbon boards around the court
      const ledTex = makeBallNodeTexture(g.opts.friend ? 'FRIEND MATCH' : (g.opts.mode === 'ai' ? 'AI MATCH' : 'NBA 2K27'), hc.c2);
      const ledMat = new THREE.MeshBasicMaterial({ map: ledTex });
      this.ledMat = ledMat;
      const mkLed = (w, x, z, ry) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, 2.2, 0.3), ledMat); m.position.set(x, 2.1, z); m.rotation.y = ry; sc.add(m); return m; };
      mkLed(100, 0, -32.5, 0); mkLed(100, 0, 32.5, Math.PI);
      mkLed(54, -55, 0, Math.PI / 2); mkLed(54, 55, 0, -Math.PI / 2);
      this.ledTex = ledTex;
      // stands + instanced crowd (low poly)
      const standMat = lambert('#10151f');
      const tier1 = new THREE.Mesh(new THREE.BoxGeometry(104, 4.5, 9), standMat); tier1.position.set(0, 2.0, -38.5); sc.add(tier1);
      const tier1b = new THREE.Mesh(new THREE.BoxGeometry(104, 4.5, 9), standMat); tier1b.position.set(0, 2.0, 38.5); sc.add(tier1b);
      const tier2 = new THREE.Mesh(new THREE.BoxGeometry(112, 8, 9), standMat); tier2.position.set(0, 4.0, -48); sc.add(tier2);
      const tier2b = new THREE.Mesh(new THREE.BoxGeometry(112, 8, 9), standMat); tier2b.position.set(0, 4.0, 48); sc.add(tier2b);
      const crowdN = this.mobile ? 260 : 420;
      const crowdGeo = new THREE.ConeGeometry(0.55, 1.9, 5);
      const crowdMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
      const crowd = new THREE.InstancedMesh(crowdGeo, crowdMat, crowdN);
      const dummy = new THREE.Object3D(); const col = new THREE.Color();
      const palette = ['#3a4354', '#232a37', '#586274', '#2c3442', '#4a5566', '#1d2532', hc.c1, ac.c1, '#6b7688'];
      for (let i = 0; i < crowdN; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const row = Math.floor(Math.random() * 4);
        const x = (Math.random() * 2 - 1) * 53;
        const z = side * (34.5 + row * 2.6 + Math.random() * 0.6);
        const y = 3.2 + row * 1.7 + (row > 1 ? 1.2 : 0);
        dummy.position.set(x, y, z); dummy.rotation.set(0, Math.random() * 6, 0);
        const sc2 = 0.85 + Math.random() * 0.35; dummy.scale.set(sc2, 1, sc2);
        dummy.updateMatrix(); crowd.setMatrixAt(i, dummy.matrix);
        col.set(palette[Math.floor(Math.random() * palette.length)]); col.multiplyScalar(0.42 + Math.random() * 0.4);
        crowd.setColorAt(i, col);
      }
      crowd.instanceMatrix.needsUpdate = true; if (crowd.instanceColor) crowd.instanceColor.needsUpdate = true;
      sc.add(crowd);

      // hoops
      this.hoops = {};
      [[5.25, 1], [88.75, -1]].forEach(([hx, dir]) => {
        const hp = new THREE.Group(); hp.position.set(hx - 47, 0, 0); sc.add(hp);
        const boardX = -dir * 1.25; // board is 1.25ft behind rim center
        // backboard (glass) with frame texture
        const bbTex = makeBackboardTexture();
        const bb = new THREE.Mesh(new THREE.BoxGeometry(0.1, 3.5, 6), new THREE.MeshLambertMaterial({ map: bbTex, transparent: true, opacity: 0.92, side: THREE.DoubleSide }));
        bb.position.set(boardX, 11.25, 0); hp.add(bb);
        const frameMat = lambert('#e9eef7');
        const fb = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 6.1), frameMat); fb.position.set(boardX, 9.5, 0); hp.add(fb);
        const ft2 = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 6.1), frameMat); ft2.position.set(boardX, 13.0, 0); hp.add(ft2);
        const fl = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.5, 0.14), frameMat); fl.position.set(boardX, 11.25, -3); hp.add(fl);
        const fr = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.5, 0.14), frameMat); fr.position.set(boardX, 11.25, 3); hp.add(fr);
        // rim
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.075, 8, 22), lambert('#f06a1a', { emissive: '#3a1600' }));
        rim.rotation.x = Math.PI / 2; rim.position.set(0, 10, 0); hp.add(rim);
        const neckM = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.24), lambert('#f06a1a')); neckM.position.set(boardX + dir * 0.5, 10, 0); hp.add(neckM);
        // net (wireframe-ish translucent cylinder, shakeable)
        const netGeo = new THREE.CylinderGeometry(0.72, 0.42, 1.55, 10, 4, true);
        const netMat = new THREE.MeshBasicMaterial({ color: 0xf3f6fb, wireframe: true, transparent: true, opacity: 0.78 });
        const net = new THREE.Mesh(netGeo, netMat); net.position.set(0, 9.2, 0); hp.add(net);
        // support pole + arm
        const poleX = boardX - dir * 3.4;
        const pole = new THREE.Mesh(new THREE.BoxGeometry(0.7, 9.5, 0.7), lambert('#232a36')); pole.position.set(poleX, 4.75, 0); hp.add(pole);
        const basePl = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.0, 2.4), lambert('#1a202b')); basePl.position.set(poleX, 0.5, 0); hp.add(basePl);
        const arm1 = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(poleX - boardX) + 0.6, 0.45, 0.55), lambert('#2b3442'));
        arm1.position.set((poleX + boardX) / 2, 12.4, 0); hp.add(arm1);
        // shot clock above backboard (canvas texture, updated each frame)
        const scCv = document.createElement('canvas'); scCv.width = 128; scCv.height = 64;
        this._scCtx = this._scCtx || {}; this._scCtx[dir > 0 ? 'right' : 'left'] = scCv.getContext('2d');
        const scTex = new THREE.CanvasTexture(scCv); scTex.colorSpace = THREE.SRGBColorSpace;
        const scArm = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.7, 0.45), lambert('#232a36')); scArm.position.set(boardX, 13.3, 0); hp.add(scArm);
        const scBox = new THREE.Mesh(new THREE.BoxGeometry(0.34, 1.0, 2.05), basic('#0c1017')); scBox.position.set(boardX, 14.1, 0); hp.add(scBox);
        const scPlane = new THREE.Mesh(new THREE.PlaneGeometry(1.85, 0.85), new THREE.MeshBasicMaterial({ map: scTex })); scPlane.position.set(boardX + dir * 0.2, 14.1, 0); scPlane.rotation.y = dir > 0 ? -Math.PI / 2 : Math.PI / 2; hp.add(scPlane);
        hp.userData = { rim, net, scTex, scCv, scCtx: scTex.image.getContext('2d'), scVal: null, netShake: 0 };
        this.hoops[dir > 0 ? 'right' : 'left'] = hp;
      });

      // ball
      const ballTex = makeBallTexture();
      this.ball = new THREE.Mesh(new THREE.SphereGeometry(0.46, 16, 12), new THREE.MeshLambertMaterial({ map: ballTex }));
      this.ball.position.set(-45, 3, 0); sc.add(this.ball);
      const ballBlobMat = mat('blob', () => new THREE.MeshBasicMaterial({ map: makeBlobTexture(), transparent: true, depthWrite: false }));
      this.ballBlob = new THREE.Mesh(geo('blobplane', () => new THREE.PlaneGeometry(1.5, 1.5)), ballBlobMat);
      this.ballBlob.rotation.x = -Math.PI / 2; this.ballBlob.position.y = 0.09; sc.add(this.ballBlob);

      // players
      this.p3 = new Map();
      this._buildPlayers();
    }

    _buildPlayers() {
      const g = this.game;
      for (const p of g.all()) this._addPlayerModel(p);
    }
    _lookFor(p) {
      // skin/hair from player's stored look or deterministic hash
      const look = p.look || {};
      const h = hashStr(p.name + '#' + p.number);
      return {
        skin: look.skin || SKIN_TONES[h % SKIN_TONES.length],
        hair: look.hair || HAIR_TONES[(h >> 4) % HAIR_TONES.length],
        accessory: look.accessory || ''
      };
    }
    _addPlayerModel(p) {
      const g = this.game;
      const isHome = p.side === 'home';
      const tm = isHome ? (g.opts.home || {}) : (g.opts.away || {});
      const cols = tm.colors || { c1: isHome ? '#e8873a' : '#4ea1ff', c2: '#ffffff' };
      const lk = this._lookFor(p);
      const m = buildPlayerModel({
        skin: lk.skin, hair: lk.hair, accessory: lk.accessory, name: p.name, number: p.number,
        c1: cols.c1, c2: cols.c2, shorts: cols.c1, height: (p.attrs && p.attrs.height) || 6.6,
        isHome,
        ringColor: isHome ? cols.c2 : cols.c1, ringOpacity: isHome ? 0.42 : 0.3,
        markerColor: '#ffd166'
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
      this.camera.fov = w / h < 0.85 ? 64 : 52; // wider FOV on portrait phones
      this.camera.updateProjectionMatrix();
    }

    toggleCamera() { this.cameraMode = this.cameraMode === '2k' ? 'broadcast' : '2k'; return this.cameraMode; }
    setMode(label) {
      if (!this.ok) return;
      try {
        const nt = makeBallNodeTexture(label || 'NBA 2K27', (this.game && this.game.opts && this.game.opts.home && this.game.opts.home.colors && this.game.opts.home.colors.c2) || '#ffd166');
        this.ledTex = nt;
        if (this.ledMat) { this.ledMat.map = nt; this.ledMat.needsUpdate = true; }
      } catch (e) { }
    }
    punch(v) { this.punchV = Math.max(this.punchV, v === undefined ? 1 : v); this.shakeV = Math.max(this.shakeV, (v === undefined ? 1 : v) * 0.6); }
    emitFx(kind) { this.punchV = Math.max(this.punchV, kind === 'dunk' ? 1.4 : 0.7); }

    project(wx, wy, wz) {
      // engine coords (feet) → CSS px inside canvas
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
      } catch (e) { if (!this._err) { this._err = true; console.error('r3d frame', e); } }
    }

    _updateCamera(dt) {
      const g = this.game;
      const b = g.ball;
      const bx = b.x - 47, bz = b.y - 25;
      // offense direction (team with ball attacks that way)
      const dir = g.poss === 'home' ? 1 : -1;
      const targetA = dir > 0 ? 0 : Math.PI;
      // shortest angular delta
      let da = targetA - this.swingA;
      while (da > Math.PI) da -= Math.PI * 2; while (da < -Math.PI) da += Math.PI * 2;
      const k = this.camInit ? Math.min(1, dt * 4.2) : 1;
      this.swingA += da * k;
      const ca = Math.cos(this.swingA), sa = Math.sin(this.swingA);
      // 2K camera: behind the offense's target hoop, elevated, angled down
      const p2x = ca * 61, p2y = 23 + Math.abs(sa) * 8, p2z = ca * 11.5;
      const l2x = dir * 6 + clamp(bx, -34, 34) * 0.22, l2y = 1.0, l2z = bz * 0.42;
      // broadcast camera: sideline elevated
      const pBx = clamp(bx * 0.42, -24, 24), pBy = 19.5, pBz = -44;
      const lBx = clamp(bx * 0.34, -20, 20), lBy = 1.5, lBz = bz * 0.22;
      const camT = this.cameraMode === 'broadcast' ? 1 : 0;
      this.camBlend += (camT - this.camBlend) * (this.camInit ? Math.min(1, dt * 5) : 1);
      const bl = this.camBlend;
      const px = lerp(p2x, pBx, bl), py = lerp(p2y, pBy, bl), pz = lerp(p2z, pBz, bl);
      const lx = lerp(l2x, lBx, bl), ly = lerp(l2y, lBy, bl), lz = lerp(l2z, lBz, bl);
      // smooth
      const ks = this.camInit ? Math.min(1, dt * 7) : 1;
      this.camPos.x += (px - this.camPos.x) * ks; this.camPos.y += (py - this.camPos.y) * ks; this.camPos.z += (pz - this.camPos.z) * ks;
      this.camLook.x += (lx - this.camLook.x) * ks; this.camLook.y += (ly - this.camLook.y) * ks; this.camLook.z += (lz - this.camLook.z) * ks;
      this.camInit = true;
      // punch / shake
      this.punchV = Math.max(0, this.punchV - dt * 3.2);
      this.shakeV = Math.max(0, this.shakeV - dt * 3.5);
      const baseFov = this.cssW / this.cssH < 0.85 ? 64 : 52;
      this.camera.fov = baseFov - this.punchV * 1.8; // quick zoom-in punch
      this.camera.updateProjectionMatrix();
      const sh = this.shakeV * 0.25;
      this.camera.position.set(this.camPos.x + (Math.random() - 0.5) * sh, this.camPos.y + (Math.random() - 0.5) * sh, this.camPos.z);
      this.camera.lookAt(this.camLook.x, this.camLook.y, this.camLook.z);
    }

    _animate(dt) {
      const g = this.game, b = g.ball;
      this.phase += dt;
      const ctrlP = g.ctrlP;
      const takeoverOn = g.takeoverActive > 0;
      // LED scroll
      if (this.ledTex) this.ledTex.offset.x = (this.ledTex.offset.x + dt * 0.035) % 1;
      // ball
      const bY = Math.max(0, b.z || 0);
      this.ball.position.set(b.x - 47, bY + 0.46, b.y - 25);
      const bSpeed = Math.hypot(b.vx || 0, b.vy || 0) + Math.abs(b.vz || 0) * 0.5;
      const spin = (bSpeed > 0.5 ? bSpeed : (b.state === 'held' || b.state === 'pass' || b.state === 'shot' ? 4 : 0));
      if (b.state === 'held' && b.carrier) spin > 0 && (this.ball.rotation.x -= dt * 3.5);
      else if (spin > 0) { this.ball.rotation.x -= dt * spin * 0.55; this.ball.rotation.z += dt * spin * 0.2; }
      const bSh = clamp(1 - bY / 16, 0.35, 1);
      this.ballBlob.position.set(b.x - 47, 0.09, b.y - 25); this.ballBlob.scale.setScalar(bSh); this.ballBlob.material.opacity = 0.85 * bSh;
      // rim net shake
      ['left', 'right'].forEach(k => {
        const hp = this.hoops[k]; if (!hp) return;
        const ud = hp.userData; const fx = g.rimFx ? g.rimFx[k] : 0;
        if (fx > 0.02) { ud.netShake = Math.max(ud.netShake, fx); }
        ud.netShake = Math.max(0, ud.netShake - dt * 2.4);
        const ns = ud.netShake;
        ud.net.scale.set(1 + Math.sin(this.phase * 32) * 0.06 * ns, 1 + ns * 0.35, 1 + Math.cos(this.phase * 28) * 0.06 * ns);
        ud.net.rotation.y = Math.sin(this.phase * 22) * 0.12 * ns;
        // shot clock digits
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
      // players
      for (const p of g.all()) {
        let m = this.p3.get(p);
        if (!m) { this._addPlayerModel(p); m = this.p3.get(p); }
        const sp = Math.hypot(p.vx || 0, p.vy || 0);
        const moving = sp > 0.8;
        m.runPhase += dt * (5.5 + Math.min(sp, 20) * 1.05);
        const swing = moving ? Math.sin(m.runPhase) * Math.min(1, sp / 8.5) * 0.85 : 0;
        const bob = moving ? Math.abs(Math.sin(m.runPhase)) * 0.16 * Math.min(1, sp / 9) : 0;
        // root transform
        const z = p.z || 0;
        m.root.position.set(p.x - 47, z + bob, p.y - 25);
        // facing
        const targetRot = -Math.atan2(p.fy || (p.side === 'home' ? 0 : 0), p.fx || 1);
        let dr = targetRot - m.rotY;
        while (dr > Math.PI) dr -= Math.PI * 2; while (dr < -Math.PI) dr += Math.PI * 2;
        m.rotY += dr * Math.min(1, dt * 10);
        m.root.rotation.y = m.rotY;
        // stun wobble (ankle breaker)
        const stunned = p.stun > 0.12;
        m.tilt += ((stunned ? Math.sin(this.phase * 18) * 0.22 : 0) - m.tilt) * Math.min(1, dt * 12);
        m.body.rotation.x = m.tilt;
        // legs
        const air = z > 0.05;
        const legAmp = air ? 0.35 : swing;
        m.legL.rotation.z = legAmp + (air ? 0.35 : 0);
        m.legR.rotation.z = -legAmp - (air ? 0.2 : 0);
        m.legL.userData.shin.rotation.z = air ? -0.7 : Math.max(0, -Math.sin(m.runPhase)) * 0.7 * Math.min(1, sp / 9);
        m.legR.userData.shin.rotation.z = air ? -0.5 : Math.max(0, Math.sin(m.runPhase)) * 0.7 * Math.min(1, sp / 9);
        // arms
        const charging = !!p.charge;
        if (p.handsUp) {
          m.armL.rotation.z = 2.85; m.armR.rotation.z = 2.85; m.armL.rotation.x = 0.3; m.armR.rotation.x = -0.3;
          m.armL.userData.fore.rotation.z = -0.08; m.armR.userData.fore.rotation.z = -0.08;
        } else if (charging) {
          const cm = clamp(p.charge.m || 0, 0, 1.15);
          const a = 1.1 + cm * 1.75;
          m.armL.rotation.z = a; m.armR.rotation.z = a * 0.96; m.armL.rotation.x = 0.16; m.armR.rotation.x = -0.16;
          m.armL.userData.fore.rotation.z = -0.25 * cm; m.armR.userData.fore.rotation.z = -0.35 * cm;
          m.body.position.y = -0.28 * (1 - Math.min(1, cm)) - 0.06;
        } else if (p.hasBall && b.state === 'held' && !air) {
          // dribble hand follows ball height
          const bh = clamp(b.z || 0, 0, 1.3);
          m.armR.rotation.z = 0.55 + bh * 0.95; m.armR.rotation.x = -0.15;
          m.armR.userData.fore.rotation.z = 0.25;
          m.armL.rotation.z = 0.4 + Math.sin(m.runPhase) * 0.5 * Math.min(1, sp / 8);
          m.armL.rotation.x = 0.18;
          m.armL.userData.fore.rotation.z = 0.2;
          m.body.position.y = 0;
        } else if (air) {
          m.armL.rotation.z = 2.5; m.armR.rotation.z = 2.5; m.armL.rotation.x = 0.2; m.armR.rotation.x = -0.2;
          m.body.position.y = 0;
        } else {
          m.armL.rotation.z = -swing * 0.9 + 0.06; m.armR.rotation.z = swing * 0.9 + 0.06;
          m.armL.rotation.x = 0.12; m.armR.rotation.x = -0.12;
          m.armL.userData.fore.rotation.z = 0.25; m.armR.userData.fore.rotation.z = 0.25;
          m.body.position.y = 0;
        }
        // head look toward ball slightly
        m.headG.rotation.y = clamp((b.x - p.x) * (p.fx >= 0 ? 1 : -1) * 0.02, -0.4, 0.4) * 0;
        // feet rings
        const isCtrl = p === ctrlP;
        const pulse = 1 + Math.sin(this.phase * 6) * 0.06;
        if (isCtrl) {
          m.base.ringMat.color.set('#ffe08a'); m.base.ringMat.opacity = 0.95;
          m.ring.scale.setScalar(pulse * 1.05);
          m.blob.visible = true;
        } else {
          m.base.ringMat.color.set(p.side === 'home' ? ((g.opts.home && g.opts.home.colors && g.opts.home.colors.c2) || '#ffe08a') : ((g.opts.away && g.opts.away.colors && g.opts.away.colors.c1) || '#4ea1ff'));
          m.base.ringMat.opacity = p.side === 'home' ? 0.42 : 0.30;
          m.ring.scale.setScalar(1);
        }
        // takeover aura (home players when active)
        if (takeoverOn && p.side === 'home') {
          m.base.auraMat.opacity = 0.38 + Math.sin(this.phase * 7 + p.slot) * 0.16;
          m.aura.scale.setScalar(1 + Math.sin(this.phase * 5 + p.slot) * 0.08);
          m.aura.visible = true;
        } else { m.aura.visible = false; }
        // controlled marker cone
        m.marker.visible = isCtrl;
        if (isCtrl) m.marker.position.y = 7.35 + Math.sin(this.phase * 5) * 0.12 + z;
        // shadow shrinks when jumping
        m.blob.position.y = 0.07 - (z + bob);
        const shs = clamp(1 - z / 10, 0.45, 1); m.blob.scale.setScalar(shs);
        // spin in air (dunk)
        if (p.driveT > 0 && p.driving && z > 0.4) m.body.rotation.y = Math.sin(this.phase * 12) * 0.2;
        else m.body.rotation.y = 0;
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
      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(38, 1.6, 0.1, 200);
      this.camera.position.set(9.5, 6.4, 9.5); this.camera.lookAt(0, 4.4, 0);
      this.scene.add(new THREE.HemisphereLight(0xeaf1ff, 0x1a1f2b, 1.1));
      const d = new THREE.DirectionalLight(0xffffff, 1.4); d.position.set(6, 14, 8); this.scene.add(d);
      const d2 = new THREE.DirectionalLight(0xffd08a, 0.7); d2.position.set(-8, 6, -6); this.scene.add(d2);
      this.pedestal = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.9, 0.4, 32), lambert('#1b2330'));
      this.pedestal.position.y = -0.2; this.scene.add(this.pedestal);
      this.glow = new THREE.Mesh(new THREE.RingGeometry(2.75, 3.15, 40), basic('#ffd166', { transparent: true, opacity: 0.65, side: THREE.DoubleSide }));
      this.glow.rotation.x = -Math.PI / 2; this.glow.position.y = 0.03; this.scene.add(this.glow);
      this.root = new THREE.Group(); this.scene.add(this.root);
      this.model = null; this.phase = 0; this._last = 0; this._disposed = false; this.faceAway = false;
      this._bound = this.frame.bind(this);
      this.resize();
      this._raf = requestAnimationFrame(this._bound);
    }
    setPlayer(p, team) {
      if (!this.ok) return;
      if (this.model) { this.root.remove(this.model.root); this.model = null; }
      const h = hashStr(p.name + p.number);
      const look = p.look || {};
      const m = buildPlayerModel({
        skin: look.skin || SKIN_TONES[h % SKIN_TONES.length], hair: look.hair || HAIR_TONES[(h >> 3) % HAIR_TONES.length],
        accessory: look.accessory || '', name: p.name, number: p.number === undefined ? 7 : p.number,
        c1: team.c1, c2: team.c2, shorts: team.c1, height: (p.attrs && p.attrs.height) || 6.7,
        ringColor: team.c2, ringOpacity: 0.85, isHome: true
      });
      m.scale = ((p.attrs && p.attrs.height) || 6.7) / 6.8;
      m.root.scale.setScalar(1.02);
      m.ring.visible = true; m.marker.visible = false; m.aura.visible = false;
      m.armL.rotation.z = 0.35; m.armR.rotation.z = 0.35; m.armL.rotation.x = 0.55; m.armR.rotation.x = -0.55;
      m.armL.userData.fore.rotation.z = 0.9; m.armR.userData.fore.rotation.z = 0.9;
      m.legL.rotation.z = 0.08; m.legR.rotation.z = -0.08;
      this.root.add(m.root); this.model = m;
      // jersey-coloured pedestal glow + backdrop ring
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
        // slow showroom turntable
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
