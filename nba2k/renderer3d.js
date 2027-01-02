/* NBA 2K27 Web v2.2.0 — renderer3d.js
 * Live match renderer: real-proportion 3D players (human3d.js), procedural motion (anim3d.js), arena (arena3d.js),
 * 2K / broadcast / action cameras, scorer close-ups, free-throw view, ball physics, floor reflection and auto quality.
 */
(function (global) {
  'use strict';
  const THREE = global.THREE, H = global.NBA2K_H3, AN = global.NBA2K_ANIM, AR = global.NBA2K_ARENA, PR = global.NBA2K_PROFILES, D = global.NBA2K_DATA;
  const PI = Math.PI, TAU = PI * 2; const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), lerp = (a, b, t) => a + (b - a) * t, sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const hasWebGL = () => { try { const c = document.createElement('canvas'); return !!(THREE && H && AN && AR && c.getContext('webgl2')); } catch (e) { return false; } };
  if (!THREE || !H || !AN || !AR) { global.NBA2K_R3D = { hasWebGL: () => false }; return; }
  const BR = AN.BR, damp = AN.damp, angDiff = AN.angDiff; const V = (x, y, z) => new THREE.Vector3(x || 0, y || 0, z || 0);

  // ───────────────────────── player → 3D spec ─────────────────────────
  const ROM = { 카터: 'CARTER', 브룩스: 'BROOKS', 헤이스: 'HAYES', 콜먼: 'COLEMAN', 월리스: 'WALLACE', 반스: 'BARNES', 그레이엄: 'GRAHAM', 체임버스: 'CHAMBERS', 리드: 'REED', 워커: 'WALKER', 스콧: 'SCOTT', 그린: 'GREEN', 터너: 'TURNER', 벨: 'BELL', 포스터: 'FOSTER', 레이놀즈: 'REYNOLDS', 오스틴: 'AUSTIN', 웨스트: 'WEST', 파커: 'PARKER', 홀: 'HALL', 킹: 'KING', 라이트: 'WRIGHT', 보이드: 'BOYD', 돈: 'DUNN', 하딩: 'HARDING', 스톤: 'STONE', 모스: 'MOSS', 네빌: 'NEVILLE', 프라이스: 'PRICE', 록하트: 'LOCKHART' };
  function backName(p, prof) { if (prof && prof.back) return prof.back; const q = String(p.name || '').trim().split(/\s+/), l = q[q.length - 1]; return ROM[l] || l.toUpperCase().slice(0, 14); }
  const SHOES = [['#f3f4f6', 0], ['#17191e', 0], ['#f3f4f6', 1], [null, 2]];
  function specFor(p, kit, o) {
    o = o || {}; const prof = p.prof || (D && D.profileFor ? D.profileFor(p.name) : null); const key = (prof && prof.id) || (p.name + '#' + p.number); const seed = PR.hash(key); const ed = p.look || {};
    let look = prof && prof.look ? prof.look : PR.fillerLook(key); if (ed.hairStyle || ed.skin || ed.hair || ed.beard !== undefined) { const base = prof && prof.app ? prof.app : {}; const changed = !prof || ['skin', 'hair', 'hairStyle', 'beard'].some(k => ed[k] !== undefined && ed[k] !== base[k]); if (changed) look = PR.lookFromEditor(Object.assign({}, base, ed), key); } look = Object.assign({}, look);
    if (ed.accessory !== undefined) { if (ed.accessory === 'headband') look.band = look.band || '#f4f5f7'; else if (ed.accessory === '' && look.band) delete look.band; if (ed.accessory === 'armband') look.armband = 'B'; }
    const ft = (p.attrs && p.attrs.height) || 6.6; const h = ed.h || (prof ? prof.h : Math.round(ft * 30.48)); const POSW = { PG: 23.6, SG: 23.9, SF: 24.4, PF: 25.1, C: 26.0 }; const w = ed.w || (prof ? prof.w : Math.round((POSW[p.pos] || 24.4) * (h / 100) * (h / 100) + ((seed >> 5) % 9) - 4)); const ws = ed.ws || (prof ? prof.ws : Math.round(h * (1.03 + ((seed >> 9) % 5) * 0.008)));
    const sh = SHOES[seed % 4]; const s = Object.assign({ key, h, w, ws, kit, num: p.number, back: backName(p, prof), shoe: sh[0] || kit.trim, shoe2: sh[1] === 2 ? '#f3f4f6' : sh[1] === 1 ? kit.trim : kit.base }, look); if (s.shoe2 === s.shoe) s.shoe2 = kit.trim === s.shoe ? '#9aa0a8' : kit.trim;
    if (!look.sleeve && seed % 7 === 2) { s.sleeve = seed % 2 ? 'R' : 'L'; s.sleeveC = kit.away ? '#f3f4f6' : '#15171b'; } if (!look.tights && seed % 6 === 1) { s.tights = 'B'; s.tightsC = '#15171b'; } if (seed % 5 === 3) s.wrist = seed % 2 ? 'R' : 'L'; if (seed % 9 === 4) s.kneepad = 'L'; s.sockT = [1.50, 1.42, 1.62, 1.50][(seed >> 3) % 4]; s.sock = (seed >> 6) % 3 === 0 ? '#15171b' : '#eceef1'; if (p.faceUrl && /^data:/.test(p.faceUrl)) s.photo = p.faceUrl; return s;
  }

  // ───────────────────────── graphics quality ─────────────────────────
  const GFX = [
    { name: '낮음', dpr: 1.0, shadow: 1024, refl: 0, human: 'low', locks: 0.22, refs: 0, tex: 512 },
    { name: '보통', dpr: 1.5, shadow: 1536, refl: 0.32, human: 'mid', locks: 0.34, refs: 2, tex: 512 },
    { name: '높음', dpr: 2.0, shadow: 2048, refl: 0.5, human: 'high', locks: 0.6, refs: 3, tex: 1024 }
  ];
  function gfxSetting() { let v = 'auto'; try { v = localStorage.getItem('nba2k27w_gfx') || 'auto'; } catch (e) { } return v; }
  function pickLevel(renderer) {
    const v = gfxSetting(); if (v === '0' || v === '1' || v === '2') return +v; let gpu = ''; try { const gl = renderer.getContext(), e = gl.getExtension('WEBGL_debug_renderer_info'); gpu = String(e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)); } catch (e) { } if (/swiftshader|llvmpipe|software|basic render/i.test(gpu)) return 0; const mobile = (global.matchMedia && global.matchMedia('(pointer: coarse)').matches) || global.innerWidth <= 820; const cores = navigator.hardwareConcurrency || 4, mem = navigator.deviceMemory || 4; if (mobile) return (cores <= 4 && mem <= 3) ? 0 : 1; return cores >= 8 && mem >= 8 ? 2 : 1;
  }
  const humanQ = lv => { const g = GFX[lv], q = Object.assign({}, H.QUAL[g.human]); q.locks = Math.min(q.locks, g.locks); if (lv === 1) { q.headTex = 512; q.torTex = 768; } return q; };

  function ballTextures() {
    if (ballTextures.t) return ballTextures.t; const W = 1024, hh = 512; const map = AR.ctex(W, hh, c => { c.fillStyle = '#c2612c'; c.fillRect(0, 0, W, hh); const g = c.createLinearGradient(0, 0, 0, hh); g.addColorStop(0, 'rgba(255,190,120,.16)'); g.addColorStop(1, 'rgba(60,15,0,.20)'); c.fillStyle = g; c.fillRect(0, 0, W, hh); let s = 7; const R = () => (s = (s * 16807) % 2147483647) / 2147483647; for (let i = 0; i < 9000; i++) { c.fillStyle = R() < 0.5 ? 'rgba(90,30,8,.20)' : 'rgba(255,170,110,.14)'; c.beginPath(); c.arc(R() * W, R() * hh, 1.3, 0, 7); c.fill(); } c.strokeStyle = '#1b0f0a'; c.lineWidth = 9; const line = f => { c.beginPath(); for (let i = 0; i <= 200; i++) { const q = f(i / 200); i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]); } c.stroke(); }; line(t => [t * W, hh / 2]); line(t => [W * 0.25, t * hh]); line(t => [W * 0.75, t * hh]); for (const k of [0, 0.5, 1]) for (const sg of [-1, 1]) line(t => { const a = (t - 0.5) * PI; return [W * (k + sg * 0.118 * Math.cos(a)), hh / 2 + Math.sin(a) * hh * 0.33]; }); }, { an: 4 });
    const n = 128, d = new Uint8Array(n * n * 4); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const u = (x % 8) / 8 - 0.5 + 0.0625, v = ((y + (Math.floor(x / 8) % 2) * 4) % 8) / 8 - 0.5 + 0.0625, r = Math.hypot(u, v), k = (y * n + x) * 4; const m = r < 0.42 ? 1 : 0; d[k] = 128 + u * 190 * m; d[k + 1] = 128 + v * 190 * m; d[k + 2] = 225; d[k + 3] = 255; } const nm = new THREE.DataTexture(d, n, n); nm.wrapS = nm.wrapT = THREE.RepeatWrapping; nm.repeat.set(10, 5); nm.generateMipmaps = true; nm.minFilter = THREE.LinearMipmapLinearFilter; nm.magFilter = THREE.LinearFilter; nm.needsUpdate = true; return (ballTextures.t = { map, nm });
  }

  // ═════════════════════════ match renderer ═════════════════════════
  class R3D {
    constructor(game, canvas) {
      this.game = game; this.canvas = canvas; this.ok = false; let r;
      try { r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: !!global.NBA2K_CAPTURE }); } catch (e) { console.warn('WebGL unavailable', e); return; }
      this.ok = true; this.mobile = (global.matchMedia && global.matchMedia('(pointer: coarse)').matches) || global.innerWidth <= 820; this.lv = pickLevel(r); this.Q = Object.assign({}, GFX[this.lv]); this.auto = gfxSetting() === 'auto'; this.dpr = Math.min(global.devicePixelRatio || 1, this.Q.dpr);
      r.setPixelRatio(this.dpr); r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.06; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.setClearColor(0x05070b, 1);
      const o = game.opts || {}; const mk = (t, d) => Object.assign({ abbr: d, name: d, colors: { c1: '#1d428a', c2: '#ffc72c' } }, t || {}); this.homeT = mk(o.home, 'HOME'); this.awayT = mk(o.away, 'AWAY'); this.flip = !!game.replay; /* a guest's own team is the host's away side: it attacks the left basket and wears white */ this.kitH = PR.kitFor(this.homeT, this.flip); this.kitA = PR.kitFor(this.awayT, !this.flip); this.kitH.solid = PR.kitFor(this.homeT, false).base; this.kitA.solid = PR.kitFor(this.awayT, false).base;
      const sc = this.scene = new THREE.Scene(); const street = !!(game.court && game.court.street); this.street = street; sc.background = new THREE.Color(street ? '#8fb6dc' : '#05070b'); sc.fog = street ? new THREE.FogExp2(0xb9cbdc, 0.0011) : new THREE.FogExp2(0x07090f, 0.0040);
      this.camera = new THREE.PerspectiveCamera(34, 1.6, 0.4, 700); this.rig = { p: V(-30, 14, 0), t: V(10, 4, 0), fov: 34, yaw: 0 }; this.cameraMode = '2k'; try { const cm = localStorage.getItem('nba2k27w_cam'); if (cm === '2k' || cm === 'broadcast' || cm === 'action') this.cameraMode = cm; } catch (e) { }
      this.F = V(0, 3, 0); this.dirA = (game.poss === 'away') !== !!game.replay ? PI : 0; this.cssW = this.cssH = 1; this.vis = new Map(); this.list = []; this.ballP = V(0, 4, 0); this.ballPrev = V(0, 4, 0); this.ballVel = V(); this.ballOff = V(); this.ballMode = 'hand'; this.shakeV = 0; this.punchV = 0; this.hype = 0.15; this.hypeHold = 0; this.flash = 0; this.parts = []; this.cine = null; this.t = 0; this._last = 0; this._frames = 0; this._acc = 0; this._n = 0; this._disposed = false; this._proj = V(); this._v = V(); this._w = V(); this.hudT = 0; this.ready = false; this.reflTick = 0;
      this._scene(); this.resize(); this._queue(); this._overlay(); this._loop = this.frame.bind(this); this._raf = requestAnimationFrame(this._loop);
      this._onKey = () => { this.skipCine(); }; global.addEventListener('keydown', this._onKey); global.addEventListener('pointerdown', this._onKey);
    }
    _scene() {
      const sc = this.scene, g = this.game, st = this.street; sc.environment = H.makeEnv(this.renderer, st ? { wall: '#8fb2d8', floor: '#77716a', light: '#ffffff' } : { wall: '#232a3c', floor: '#c79a66' }); const fl = this.flip, hk = PR.kitFor(fl ? this.awayT : this.homeT, false); this.arena = new AR.Arena(this.renderer, sc, { court: g.court, home: fl ? this.awayT : this.homeT, away: fl ? this.homeT : this.awayT, homeKit: hk, awayKit: { trim: fl ? this.kitH.solid : this.kitA.solid }, quality: this.lv });
      const hemi = new THREE.HemisphereLight(st ? 0xcfe2ff : 0xdfe8ff, st ? 0x6b5f50 : 0x7a5636, st ? 0.75 : 0.55); hemi.layers.enable(2); sc.add(hemi); const k = this.key = new THREE.DirectionalLight(st ? 0xfff0d6 : 0xfff6ea, st ? 3.2 : 2.5); k.castShadow = true; k.shadow.mapSize.set(this.Q.shadow, this.Q.shadow); const d = 27; Object.assign(k.shadow.camera, { left: -d, right: d, top: d, bottom: -d, near: 10, far: 110 }); k.shadow.bias = -0.0007; k.shadow.normalBias = 0.035; k.shadow.radius = 3; k.layers.enable(2); sc.add(k); sc.add(k.target); this.keyOff = st ? V(26, 42, 20) : V(9, 52, 15);
      const f = this.fill = new THREE.DirectionalLight(st ? 0x9fc0ff : 0xcfe0ff, st ? 0.5 : 0.85); f.position.set(-30, 40, -38); f.layers.enable(2); sc.add(f); this.painter = new H.Painter(this.renderer); const bt = ballTextures(); this.ball = new THREE.Mesh(new THREE.SphereGeometry(BR, 28, 20), new THREE.MeshStandardMaterial({ map: bt.map, normalMap: bt.nm, normalScale: new THREE.Vector2(0.55, 0.55), roughness: 0.58, envMapIntensity: 0.8 })); this.ball.castShadow = true; this.ball.layers.enable(2); sc.add(this.ball);
      // ball trail (perfect release)
      const tn = 16; this.trail = { p: [], n: tn, k: 0, col: new THREE.Color('#5dffb0') }; const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tn * 6), 3)); const ta = new Float32Array(tn * 2); for (let i = 0; i < tn; i++) ta[i * 2] = ta[i * 2 + 1] = 1 - i / (tn - 1); tg.setAttribute('a', new THREE.BufferAttribute(ta, 1)); const ix = []; for (let i = 0; i < tn - 1; i++) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); tg.setIndex(ix); this.trailM = new THREE.Mesh(tg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { k: { value: 0 }, c: { value: this.trail.col } }, vertexShader: 'attribute float a; varying float v; void main(){ v=a; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }', fragmentShader: 'uniform float k; uniform vec3 c; varying float v; void main(){ gl_FragColor=vec4(c,v*v*.55*k); }' })); this.trailM.frustumCulled = false; this.trailM.visible = false; sc.add(this.trailM);
      // floor markers
      const ring = (c, big) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 4.4), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { c: { value: new THREE.Color(c) }, s: { value: 1 }, a: { value: 1 }, t: { value: 0 } }, vertexShader: 'varying vec2 u; void main(){ u=uv*2.-1.; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'uniform vec3 c; uniform float s,a,t; varying vec2 u; void main(){ float r=length(u); float w=fwidth(r)+.004; float ring=smoothstep(.060+w,.060,abs(r-.60)); float an=atan(u.x,-u.y)/6.28318+.5; float st=step(an,s); vec3 k=mix(vec3(.95,.28,.20),c,smoothstep(.12,.45,s)); float g=smoothstep(.98,.60,r)*smoothstep(.30,.60,r)*.28; float al=ring*(st*.95+(1.-st)*.22)+g; gl_FragColor=vec4(mix(vec3(.05),k*1.35,st),al*a); }' })); m.rotation.x = -PI / 2; m.position.y = 0.03; m.renderOrder = 2; m.visible = false; sc.add(m); return m; }; this.ringA = ring('#ffffff'); this.ringB = ring('#ffb13d');
      // v4.1.0: 더블팀 트랩 수비수 링 2개 + 픽앤롤 스크리너 링
      this.ringD1 = ring('#ffb13d'); this.ringD2 = ring('#ff7a45'); this.ringS = ring('#6cb8ff'); const nc = document.createElement('canvas'); nc.width = 512; nc.height = 96; this.nameC = nc; this.nameT = new THREE.CanvasTexture(nc); this.nameT.colorSpace = THREE.SRGBColorSpace; this.nameM = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 1.2), new THREE.MeshBasicMaterial({ map: this.nameT, transparent: true, depthWrite: false, toneMapped: false })); this.nameM.renderOrder = 3; this.nameM.visible = false; sc.add(this.nameM);
      const pg = new THREE.PlaneGeometry(0.34, 0.20); this.confN = 260; this.conf = new THREE.InstancedMesh(pg, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), this.confN); this.conf.frustumCulled = false; this.conf.count = 0; sc.add(this.conf); this._m4 = new THREE.Matrix4(); this._q4 = new THREE.Quaternion(); this._e3 = new THREE.Euler(); this.rcam = new THREE.PerspectiveCamera(); this.rcam.layers.set(2);
    }
    // ── loading: one player per frame so the page never freezes ──
    _queue() {
      const g = this.game; this.todo = g.all().map(p => () => this._make(p)); const nr = this.street ? 0 : this.Q.refs; this.refs = []; for (let i = 0; i < nr; i++) this.todo.push(() => this._makeRef(i)); this.total = this.todo.length; if (!g.replay && !g.remote && !g.friendMode) { this.holdEngine = true; g.freeze = 1e6; }
    }
    _make(p) {
      const old = this.vis.get(p); const kit = p.side === 'home' ? this.kitH : this.kitA; const spec = specFor(p, kit); const hu = new H.Human(spec, { Q: humanQ(this.lv), painter: this.painter }); hu.setLayer(2); this.scene.add(hu.root); const an = new AN.Animator(hu, PR.hash(spec.key) % 100); const v = { p, hu, an, key: p.name + '#' + p.number, S: {}, spec, press: 0, ath: clamp(((p.attrs && p.attrs.dunk) || 60) - 60, 0, 39) / 39, prof: p.prof || null, tag: this._nameTag(p, kit) }; if (v.tag) this.scene.add(v.tag); an.reset(p.x - 47, p.y - 25, Math.atan2(p.fy, p.fx)); if (old) { this.scene.remove(old.hu.root); old.hu.dispose(); if (old.tag) { this.scene.remove(old.tag); if (old.tag.material && old.tag.material.map) old.tag.material.map.dispose(); if (old.tag.material) old.tag.material.dispose(); } } this.vis.set(p, v); this.list = Array.from(this.vis.values()); return v;
    }
    _makeRef(i) { const look = PR.fillerLook('ref' + i * 7); look.hair = Object.assign({}, look.hair, { t: ['fade', 'crew', 'bald'][i % 3] }); look.beard = {}; const hu = new H.Human(Object.assign({ key: 'ref' + i, h: 186, w: 84, ws: 188, num: [27, 48, 9][i], tee: '#a3a9b1', pants: '#17191e', kit: { ref: true, base: '#a3a9b1', trim: '#15171b', text: '#15171b' }, kneepad: null, shoe: '#15171b', shoe2: '#15171b', sole: '#15171b', sock: '#15171b' }, look), { Q: humanQ(Math.min(this.lv, 1)), painter: this.painter }); hu.setLayer(2); this.scene.add(hu.root); const an = new AN.Animator(hu, 40 + i * 9); const r = { hu, an, i, x: [0, -44, 30][i], z: [-22.5, 14, 23.5][i], S: {} }; an.reset(r.x, r.z, 0); this.refs.push(r); }
    // ── v4.0.0: 선수 이름 배지 — 바닥에 붙은 글자가 아니라 머리 위로 충분히 띄운 3D 빌보드 배지 ──
    //  반투명 다크 라운드 배지 + 흰색 글씨 + 팀 컬러 테두리. 조작 선수는 골드 테두리로 강조한다.
    _tagCanvas(p, kit, accent) {
      const c = document.createElement('canvas'); c.width = 512; c.height = 128; const x = c.getContext('2d');
      const label = String(p.name || '') + '  ' + String(p.pos || '');
      x.clearRect(0, 0, 512, 128);
      x.font = '800 52px ' + AR.FONT; x.textAlign = 'center'; x.textBaseline = 'middle';
      const tw = Math.min(470, x.measureText(label).width + 44); const bx = 256 - tw / 2, by = 18, bw = tw, bh = 92, r = 30;
      const rr = (X, Y, W, H, R) => { x.beginPath(); x.moveTo(X + R, Y); x.arcTo(X + W, Y, X + W, Y + H, R); x.arcTo(X + W, Y + H, X, Y + H, R); x.arcTo(X, Y + H, X, Y, R); x.arcTo(X, Y, X + W, Y, R); x.closePath(); };
      x.fillStyle = 'rgba(8, 13, 22, 0.72)'; rr(bx, by, bw, bh, r); x.fill();
      x.lineWidth = 5; x.strokeStyle = accent || 'rgba(255, 255, 255, 0.55)'; rr(bx + 2.5, by + 2.5, bw - 5, bh - 5, r - 2); x.stroke();
      x.lineWidth = 8; x.lineJoin = 'round'; x.strokeStyle = 'rgba(0,0,0,.65)'; x.strokeText(label, 256, 66);
      x.fillStyle = accent ? '#ffe7a3' : '#ffffff'; x.shadowColor = 'rgba(0,0,0,.8)'; x.shadowBlur = 6; x.fillText(label, 256, 66);
      return c;
    }
    _nameTag(p, kit) {
      try {
        const tex = new THREE.CanvasTexture(this._tagCanvas(p, kit, null)); tex.colorSpace = THREE.SRGBColorSpace;
        const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, opacity: 0.96 });
        const sp = new THREE.Sprite(mat); sp.scale.set(6.6, 1.65, 1); sp.center.set(0.5, 0); sp.renderOrder = 30; sp.position.set(p.x - 47, 9.4, p.y - 25);
        return sp;
      } catch (e) { return null; }
    }
    _overlay() { const h = this.canvas.parentElement; if (!h) return; let el = h.querySelector('.r3d-load'); if (!el) { el = document.createElement('div'); el.className = 'r3d-load'; h.appendChild(el); } this.loadEl = el; el.innerHTML = '<div><b></b><i><u></u></i><span></span></div>'; el.querySelector('b').textContent = (this.homeT.name || '') + '  vs  ' + (this.awayT.name || ''); el.classList.add('on'); let c = h.querySelector('.r3d-cap'); if (!c) { c = document.createElement('div'); c.className = 'r3d-cap'; h.appendChild(c); } this.capEl = c; c.className = 'r3d-cap'; }
    _loadStep() {
      const t0 = performance.now(); while (this.todo.length && performance.now() - t0 < 26) { const f = this.todo.shift(); try { f(); } catch (e) { console.error('build player', e); } } const done = this.total - this.todo.length; if (this.loadEl) { this.loadEl.querySelector('u').style.width = Math.round(done / this.total * 100) + '%'; this.loadEl.querySelector('span').textContent = '선수 입장 준비 중 ' + done + ' / ' + this.total; }
      if (!this.todo.length) { this.ready = true; try { this._sync(0.016); this.renderer.compile(this.scene, this.camera); } catch (e) { } if (this.loadEl) { this.loadEl.classList.remove('on'); } if (this.holdEngine) { this.holdEngine = false; this._intro(); } }
    }
    _caption(html, dur) { const c = this.capEl; if (!c) return; if (!html) { c.classList.remove('on'); return; } c.innerHTML = html; c.classList.add('on'); clearTimeout(this._capT); this._capT = setTimeout(() => c.classList.remove('on'), (dur || 2) * 1000); }
    _capFor(p) { const prof = p.prof; const t = p.side === 'home' ? this.homeT : this.awayT; const esc = s => String(s).replace(/[<>&"]/g, ''); return '<i style="background:' + (p.side === 'home' ? this.kitH.base : this.kitA.solid) + '"></i><b>' + esc(p.name) + '</b><span>#' + esc(p.number) + ' · ' + esc(p.pos) + (prof ? ' · ' + prof.h + 'cm ' + prof.w + 'kg' : '') + ' · ' + esc(t.abbr || '') + '</span>'; }
    _intro() {
      const g = this.game; const best = a => a.slice().sort((x, y) => y.ovr - x.ovr)[0]; const A = best(g.away), B = best(g.home); this.cine = { kind: 'intro', t: 0, dur: 5.2, a: A, b: B }; g.freeze = 5.3; this._caption('<i style="background:' + this.kitH.base + '"></i><b>' + (this.homeT.name || '') + ' <em>VS</em> ' + (this.awayT.name || '') + '</b><span>' + (this.street ? 'STREET COURT' : 'KAYBO ARENA') + '</span>', 1.9);
    }
    _fade() { const h = this.canvas.parentElement; if (!h) return; let el = h.querySelector('.r3d-fade'); if (!el) { el = document.createElement('div'); el.className = 'r3d-fade'; h.appendChild(el); } el.style.transition = 'none'; el.style.opacity = '1'; void el.offsetWidth; el.style.transition = 'opacity .32s ease-out'; el.style.opacity = '0'; }
    skipCine() { const c = this.cine; if (!c || c.t < 0.25) return; if (c.kind === 'intro') { const g = this.game; if (g.freeze > 0.15) g.freeze = 0.15; } this.cine = null; this._caption(''); }

    resize() {
      if (!this.ok) return; const el = this.canvas.parentElement || this.canvas, b = el.getBoundingClientRect(); const w = Math.max(200, Math.round(b.width)), h = Math.max(200, Math.round(b.height)); this.cssW = w; this.cssH = h; this.renderer.setPixelRatio(this.dpr); this.renderer.setSize(w, h, false); this.canvas.style.width = w + 'px'; this.canvas.style.height = h + 'px'; this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); const dw = Math.round(w * this.dpr), dh = Math.round(h * this.dpr); if (this.arena) { this.arena.floorU.uRes.value.set(dw, dh); const k = this.Q.refl; if (k > 0) this.arena.reflRT.setSize(Math.max(64, Math.round(dw * k)), Math.max(64, Math.round(dh * k))); }
    }
    toggleCamera() { const m = ['2k', 'broadcast', 'action']; this.cameraMode = m[(m.indexOf(this.cameraMode) + 1) % m.length]; try { localStorage.setItem('nba2k27w_cam', this.cameraMode); } catch (e) { } return this.cameraMode; }
    setMode() { }
    punch(v) { this.punchV = Math.max(this.punchV, v === undefined ? 1 : v); }
    emitFx(kind) { if (kind === 'dunk') { this.shakeV = Math.max(this.shakeV, 1); this.punchV = Math.max(this.punchV, 1.2); } }
    project(wx, wy, wz) { this._proj.set(wx - 47, wz, wy - 25).project(this.camera); return { x: (this._proj.x * 0.5 + 0.5) * this.cssW, y: (-this._proj.y * 0.5 + 0.5) * this.cssH, behind: this._proj.z > 1 }; }
    cheer(kind, ev) {
      const g = this.game; if (!g) return; const home = !ev || ev.side !== 'away'; if (kind === 'made') { const big = ev && (ev.shotType === 'dunk' || ev.pts === 3); this.hypeHold = home ? (big ? 2.6 : 1.5) : 0.5; this.hypeV = home ? (big ? 1 : 0.72) : 0.25; if (big && home) this.flash = 1; if (ev && ev.shotType === 'dunk') this.shakeV = Math.max(this.shakeV, 0.8); this._afterMade(ev); } else if (kind === 'block') { this.hypeHold = 1.4; this.hypeV = 0.8; const v = this._byName(ev && ev.name); if (v) v.an.celebrate('flex', 1.2); } else if (kind === 'steal') { this.hypeHold = 0.9; this.hypeV = 0.6; } else if (kind === 'green') { this.trail.k = 1; } else if (kind === 'takeover') { this.hypeHold = 2.5; this.hypeV = 1; if (ev && ev.side !== 'away') this.spawnBurst(0, 26, 0, 70, [this.kitH.base, this.kitH.trim, '#ffffff'], 26); }
    }
    _byName(n) { return this.list.find(v => v.p.name === n); }
    _afterMade(ev) {
      const v = ev && this._byName(ev.name); if (!v) return; const home = ev.side !== 'away'; const dunk = ev.shotType === 'dunk', three = ev.pts === 3; const kinds = dunk ? ['flex', 'chest', 'pump', 'arms'] : three ? ['point', 'pump', 'arms', 'chest'] : ['pump', 'clap', 'point']; const kd = kinds[Math.floor(Math.random() * kinds.length)]; v.celNext = { kind: kd, dur: 1.9 }; for (const o of this.list) { if (o === v) continue; if (o.p.side === v.p.side) { if (Math.random() < 0.55) o.celNext = { kind: Math.random() < 0.6 ? 'clap' : 'pump', dur: 1.3, d: 0.2 + Math.random() * 0.4 }; } else if (Math.random() < 0.35) o.celNext = { kind: Math.random() < 0.5 ? 'hips' : 'slump', dur: 1.3, d: 0.3 }; }
      const g = this.game; const user = g.poss === 'home' ? home : home; const ok = !g.replay && !g.remote && !g.friendMode; if (ok && (dunk || three || ev.foul || Math.random() < 0.18) && (home || dunk)) this.cineNext = { v, d: dunk ? 0.62 : 0.10, dur: home ? 1.75 : 1.2, ev };
    }
    spawnBurst(x, y, z, n, cols, spread) { const c = new THREE.Color(); for (let i = 0; i < n && this.parts.length < this.confN; i++) { const a = Math.random() * TAU, s = 3 + Math.random() * 7, w = spread || 2; this.parts.push({ x: x + (Math.random() - .5) * w * 2, y: y + Math.random() * 3, z: z + (Math.random() - .5) * w * 1.4, vx: Math.cos(a) * s * .5, vy: 3 + Math.random() * 6, vz: Math.sin(a) * s * .5, r: Math.random() * 6, rv: (Math.random() - .5) * 12, life: 3.4 + Math.random(), c: c.set(cols[i % cols.length]).clone() }); } }
    spawnSparks() { } shockwave() { }

    // ═════════ frame ═════════
    frame() {
      if (this._disposed) return; this._raf = requestAnimationFrame(this._loop); const now = performance.now(); let dt = (now - this._last) / 1000; this._last = now; if (!(dt > 0) || dt > 0.1) dt = 0.016; const g = this.game; if (!g) return;
      const cn = !!(this.cine && this.ready); if (cn !== this._cineOn) { this._cineOn = cn; const gs = document.getElementById('gameScreen'); if (gs) gs.classList.toggle('cine', cn); } // close-ups: only the name caption stays on screen
      try {
        if (!this.ready) { this._loadStep(); this.renderer.setRenderTarget(null); this._cam(0.016); this.renderer.render(this.scene, this.camera); return; }
        const paused = g.paused; const real = dt; if (paused) dt = 0; this.t += dt; if (dt > 0) { this._sync(dt); this._hype(dt); this._cam(dt); this.arena.update(dt, this.camera, this.hype, this.flash); this._confetti(dt); this._hud(dt); } this._render(); this._frames++; if (!paused) this._autoQ(real);
      } catch (e) { if (!this._err) { this._err = true; console.error('r3d frame', e); if (this.holdEngine || g.freeze > 100) g.freeze = 0; } }
    }
    _render() {
      const r = this.renderer, A = this.arena; A.hideNear(this.camera); this._nearCull(); const k = this.Q.refl; r.shadowMap.autoUpdate = true;
      if (k > 0 && !this.street) { const c = this.camera, m = this.rcam; const d = c.getWorldDirection(this._v); const p = c.position; m.fov = c.fov; m.aspect = c.aspect; m.near = c.near; m.far = c.far; m.up.set(0, -1, 0); m.position.set(p.x, -p.y, p.z); m.lookAt(p.x + d.x, -(p.y + d.y), p.z + d.z); m.updateProjectionMatrix(); m.updateMatrixWorld(); const fl = A.floor; fl.visible = false; const bg = this.scene.background; r.setRenderTarget(A.reflRT); r.clear(); r.render(this.scene, m); r.setRenderTarget(null); fl.visible = true; this.scene.background = bg; r.shadowMap.autoUpdate = false; A.floorU.uReflK.value = 1; } else A.floorU.uReflK.value = 0;
      r.render(this.scene, this.camera); r.shadowMap.autoUpdate = true;
    }
    _autoQ(dt) { // hold ≥ 30 fps: resolution first, then reflection, then shadow size
      if (!this.auto || this._frames < 90) return; this._acc += dt; this._n++; if (this._acc < 2.5) return; const fps = this._n / this._acc; this._acc = this._n = 0; this.fps = Math.round(fps); if (fps >= 33) return; if (this.dpr > 1.01) { this.dpr = Math.max(1, this.dpr - 0.25); this.resize(); return; } if (this.Q.refl > 0) { this.Q.refl = 0; return; } if (this.key.shadow.mapSize.x > 1024) { this.key.shadow.mapSize.set(1024, 1024); if (this.key.shadow.map) { this.key.shadow.map.dispose(); this.key.shadow.map = null; } return; } if (fps < 24 && this.dpr > 0.76) { this.dpr = 0.75; this.resize(); return; } if (fps < 22 && this.arena.crowdG && this.arena.crowdG.instanceCount > 1200) this.arena.crowdG.instanceCount = Math.floor(this.arena.crowdG.instanceCount * 0.6);
    }
    _hype(dt) { const g = this.game; this.hypeHold -= dt; const base = 0.10 + clamp((g.crowdLvl || 12) / 100, 0, 1) * 0.34; this.hype = this.hypeHold > 0 ? Math.max(base, this.hypeV || 0.5) : base; if (g.state === 'ft' && g.ft && g.ft.shooter.side === 'away') this.hype = Math.max(this.hype, 0.5); this.flash = Math.max(0, this.flash - dt * 0.55); }
    _hud(dt) { this.hudT -= dt; if (this.hudT > 0) return; this.hudT = 0.12; const g = this.game; const sc = Math.ceil(Math.max(0, g.shotClock || 0)); const q = g.quarter <= 4 ? 'Q' + g.quarter : 'OT'; const c = Math.max(0, g.clock || 0); const clk = c >= 60 ? Math.floor(c / 60) + ':' + String(Math.floor(c % 60)).padStart(2, '0') : c.toFixed(1); if (this.arena._shotClock) this.arena._shotClock(String(sc), sc <= 5); const last = this.lastScorer; this.arena.jumbo && this.arena.jumbo({ h: g.score.home, a: g.score.away, clock: c >= 60 ? clk : c.toFixed(0), q, sc: String(sc), msg: this.hypeHold > 0 && last ? last : 'KAYBO ARENA' }); this.arena.bbLed.color.set(c <= 0 || sc <= 0 ? '#ff1a10' : '#2a0505'); }

    // ═════════ simulation → animation state ═════════
    _sync(dt) {
      const g = this.game, b = g.ball, all = this.list; const live = ['live', 'shot', 'loose', 'inbound'].includes(g.state); const guest = !!g.replay; let holder = b.carrier || null; if (g.state === 'ft' && g.ft) holder = g.ft.phase === 'flight' || g.ft.phase === 'result' ? null : g.ft.shooter; if (!holder && guest) { for (const p of g.all()) if (p.hasBall) { holder = p; break; } } this.holder = holder;
      const bx = this.ballP.x, by = this.ballP.y, bz = this.ballP.z; const shot = b.state === 'shot' ? b.shot : null; const pass = b.state === 'pass' ? b.pass : null; const hx = side => (side === 'home') !== this.flip ? AR.HX : -AR.HX; const nearHoop = (p) => Math.hypot(p.x - 47 - hx(p.side), p.y - 25);
      for (const v of all) {
        const p = v.p; if (v.key !== p.name + '#' + p.number && !v.re) { v.re = true; this.todo.push(() => this._make(p)); }
        const S = v.S; const has = holder === p; S.x = p.x - 47; S.z = p.y - 25; S.fa = Math.atan2(p.fy, p.fx); S.hoopX = hx(p.side); S.hoopZ = 0; S.ballX = bx; S.ballY = by; S.ballZ = bz; S.live = live; S.has = has; S.ath = v.ath; S.def = live && p.side !== g.poss && !has && g.state !== 'loose'; S.sprint = !!p.sprinting; S.stun = p.stun || 0; S.steal = p.stealT || 0; S.caught = (p.catchT || 0) > 0; S.fake = p.fakeT || 0; S.gathered = !!p.gathered; S.spin = p.spinT || 0; S.step = (p.stepbackT || 0) > 0.1; S.post = !!p.postUp && has; S.hands = !!p.handsUp; S.tight = !!p.tight; S.inb = has && g.state === 'inbound'; S.ft = g.state === 'ft'; S.ftShooter = !!(g.ft && g.ft.shooter === p); S.screen = false; S.recv = !!(pass && pass.to === p) || (guest && b.state === 'pass' && !!p.passTarget); S.dribFT = false;
        const jumper = p.lastShotType === 'three' || p.lastShotType === 'mid' || p.lastShotType === 'floater' || p.lastShotType === 'hook'; S.follow = jumper || p.lastShotType === 'ft' ? (p.followT || 0) : 0; S.rimF = !jumper; S.jz = (p.z || 0); if ((p.followT || 0) > 0 || (shot && shot.p === p)) S.jz = 0;
        // nearest opponent
        let nd = 1e9, no = null; for (const q of (p.side === 'home' ? g.away : g.home)) { const d = Math.hypot(q.x - p.x, q.y - p.y); if (d < nd) { nd = d; no = q; } } if (no) { S.defX = no.x - 47; S.defZ = no.y - 25; S.defD = nd; } v.press = damp(v.press, has ? clamp(1 - (nd - 2.2) / 5.5, 0, 1) : 0, 5, dt); S.pressure = v.press;
        // moves
        if ((p.moveT || 0) > 0 && p.moveKind === 'cross') { if (!v.cr) v.cr = (v.crN = (v.crN || 0) + 1); S.cross = v.cr; S.crossU = 1 - p.moveT / 0.42; } else { v.cr = 0; S.cross = 0; }
        // v4.0.0: 개인기 3D 동작 차별화 — 인앤아웃 · 비하인드 백 · 턴어라운드 · 더블 클러치
        S.inout = (p.inoutT || 0) > 0.02; S.inoutU = S.inout ? clamp(1 - p.inoutT / 0.40, 0, 1) : 0;
        S.behind = (p.behindT || 0) > 0.02; S.behindU = S.behind ? clamp(1 - p.behindT / 0.48, 0, 1) : 0;
        S.dclutch = (p.dclutchT || 0) > 0.02; S.dclutchU = S.dclutch ? clamp(1 - p.dclutchT / 0.52, 0, 1) : 0;
        S.turn = p.moveKind === 'turnaround' && (p.moveT || 0) > 0;
        S.spinDir = v.an.side > 0 ? -1 : 1;
        // dribble clock from the engine (sound stays in sync)
        if (has && live && g.dribPeriod && p.dribT !== undefined && !guest) { S.dribT = p.dribT; S.dribP = g.dribPeriod(p); } else S.dribT = undefined;
        // shooting
        let ch = null; if (has && p.charge) { if (!v.ct) v.ct = guest ? (nearHoop(p) < 7.2 ? 'layup' : 'mid') : g.shotTypeFor(p); ch = p.charge; S.charge = v.C || (v.C = {}); S.charge.m = ch.m; S.charge.g = ch.g; } else if (has && S.ftShooter && g.ft.charge) { v.ct = 'ft'; const mp = g.meterParams(g.eff(p).ft, 'mid'); S.charge = v.C || (v.C = {}); S.charge.m = g.ft.charge.m; S.charge.g = mp.g; } else if (guest && has && b.z > 3.32 && g.state !== 'inbound') { if (!v.ct) v.ct = nearHoop(p) < 7.2 ? 'dunk' : 'mid'; S.charge = v.C || (v.C = {}); S.charge.m = (b.z - 3.3) / 2.4; S.charge.g = 0.72; } else { S.charge = null; if (!shot) v.ct = null; } S.stype = v.ct; S.rim = !!S.charge && (v.ct === 'dunk' || v.ct === 'layup');
        if (S.rim) { v.adv = Math.min(1.7, (v.adv || 0) + dt * 6); const d = Math.hypot(S.hoopX - S.x, -S.z) || 1, k = Math.min(v.adv, Math.max(0, d - 3.4)); S.x += (S.hoopX - S.x) / d * k; S.z += -S.z / d * k; } else if (v.adv > 0) v.adv = Math.max(0, v.adv - dt * 6);
        // start the scripted finish when the engine releases the shot
        if (shot && shot.p === p && v.sh !== shot) { v.sh = shot; v.ct = shot.type; const two = p.attrs && p.attrs.height > 6.75 && Math.random() < 0.55, hand = v.an.side > 0 ? 1 : -1; if (shot.type === 'dunk') { const F = v.an.startFlight('dunk', Math.max(0.3, shot.dur - 0.03), hx(p.side), 0, { two: two || shot.oop, hand, hang: shot.make ? (Math.random() < 0.7 ? 0.48 : 0.12) : 0, ath: v.ath, oop: shot.oop }); F.rx = hx(p.side); F.rz = 0; } else if (shot.type === 'layup') { const F = v.an.startFlight('layup', Math.max(0.28, shot.dur - 0.40), hx(p.side), 0, { hand: (p.y - 25) * (hx(p.side) > 0 ? 1 : -1) >= 0 ? 1 : -1, ath: v.ath, under: Math.random() < 0.4 }); F.rx = hx(p.side); F.rz = 0; } else if (shot.type === 'floater' && !v.an.jump) v.an.startJump(1.55); else if (shot.type === 'hook' && !v.an.jump) v.an.startJump(1.45); }
        if (v.an.fly && v.an.fly.t <= v.an.fly.dur) { S.has = true; S.dribT = undefined; }
        // alley-oop: leave the floor before the ball arrives
        if (pass && pass.lob && pass.to === p && !v.an.fly && pass.dur - pass.t < 0.36 && Math.hypot(pass.tx - 47 - hx(p.side), pass.ty - 25) < 7.5 && p.attrs && p.attrs.dunk >= 74) { S.recv = true; if (!v.an.jump) v.an.startJump(2.6); }
        // on-ball / off-ball assignment for facing
        if (S.def) { const c = holder; let man = c; S.onBall = false; if (c) { const dd = Math.hypot(c.x - p.x, c.y - p.y); S.onBall = dd < 9; } if (S.onBall || !p.slot && p.slot !== 0) { S.gx = bx; S.gz = bz; } else { const off = p.side === 'home' ? g.away : g.home; man = off[p.slot] || off[0]; S.gx = lerp(man.x - 47, bx, 0.62); S.gz = lerp(man.y - 25, bz, 0.62); } } else S.gx = undefined;
        if (g.pnr && g.pnr.side === p.side && g.pnr.slot === p.slot && g.pnr.stage === 'set' && g.pnr.set && g.pnr.handler) { S.screen = true; S.screenYaw = Math.atan2(g.pnr.handler.y - p.y, g.pnr.handler.x - p.x); }
        S.reb = !has && ((g.state === 'loose' && by > 3.2) || (shot && shot.t / shot.dur > 0.62 && shot.p !== p)) && Math.hypot(bx - S.x, bz - S.z) < 6.5; if (S.reb) { S.hands = false; }
        if (S.steal > 0) { v.an.w2c(bx, by, bz, this._w); S.stealSide = this._w.z >= 0 ? 1 : -1; }
        // pass follow-through
        if (pass && pass.from === p && v.ps !== pass) { v.ps = pass; v.an.passT = 0; const to = pass.to; v.an.w2c(to.x - 47, 4.6, to.y - 25, this._w); this._w.y -= v.an.M.shY; v.an.passDir.copy(this._w).normalize(); if (pass.lob) v.an.passDir.y = 0.7; }
        // celebrations once the body is free
        if (v.celNext) { v.celNext.d = (v.celNext.d || 0) - dt; if (v.celNext.d <= 0 && !v.an.fly && !(S.follow > 0.25) && !has) { v.an.celebrate(v.celNext.kind, v.celNext.dur); v.celNext = null; } } if (has && v.an.cel) v.an.cel = null;
        v.an.update(dt, S);
      }
      if (this.todo.length && this.ready) { const f = this.todo.shift(); try { f(); } catch (e) { console.error(e); } }
      this._refs(dt); this._ball(dt, holder, shot, pass); this._markers(dt);
      const bl = this.arena.floorU.uBlob.value; let i = 0; for (const v of all) { if (i >= 12) break; const a = v.an; bl[i++].set(a.px, a.pz, 0.62 * (1 - sstep(0, 4, a.y))); } for (const r of this.refs) if (i < 13) bl[i++].set(r.an.px, r.an.pz, 0.55); while (i < 13) bl[i++].set(0, 0, 0); bl[13].set(this.ballP.x, this.ballP.z, 0.5 * (1 - sstep(0.4, 3, this.ballP.y)));
    }
    _refs(dt) {
      const g = this.game, dir = (g.poss === 'home') !== this.flip ? 1 : -1, bx = this.ballP.x, bz = this.ballP.z; for (const r of this.refs) { let tx, tz; if (r.i === 0) { tx = clamp(bx - dir * 9, -40, 40); tz = -23.6; } else if (r.i === 1) { tx = dir * 49.5; tz = bz > 0 ? -11 : 11; } else { tx = clamp(bx - dir * 20, -30, 30); tz = 23.8; } if (g.state === 'ft' && g.ft) { const s = (g.ft.shooter.side === 'home') !== this.flip ? 1 : -1; if (r.i === 1) { tx = s * 49; tz = 7; } } const dx = tx - r.x, dz = tz - r.z, d = Math.hypot(dx, dz); const sp = Math.min(17, d * 1.7); if (d > 0.6) { r.x += dx / d * sp * dt; r.z += dz / d * sp * dt; } const S = r.S; S.x = r.x; S.z = r.z; S.fa = Math.atan2(bz - r.z, bx - r.x); S.hoopX = dir * AR.HX; S.hoopZ = 0; S.ballX = bx; S.ballY = this.ballP.y; S.ballZ = bz; S.live = true; S.jz = 0; S.follow = 0; S.steal = 0; S.spin = 0; S.stun = 0; if ((g.refArm || 0) > 0.9 && r.i < 2 && !(r.an.cel && r.an.cel.t < r.an.cel.dur)) r.an.celebrate(g.state === 'made' && this.lastPts === 3 ? 'arms' : 'point', 1.2); r.an.update(dt, S); }
    }

    // ═════════ ball ═════════
    _ball(dt, holder, shot, pass) {
      const g = this.game, b = g.ball, P = this.ballP, prev = this.ballPrev.copy(P); let mode, tx, ty, tz; const v = holder && this.vis.get(holder); const carryV = this._flyer(); const off = this.ballOff;
      const from = (m) => { this.ballMode = m; }; let soft = 16;
      if (carryV) { mode = 'hand'; const a = carryV.an.ball; tx = a.x; ty = a.y; tz = a.z; }
      else if (v && v.an.hasBall) { mode = 'hand'; const a = v.an.ball; tx = a.x; ty = a.y; tz = a.z; soft = 18; }
      else if (shot) {
        mode = 'shot'; const fl = this.fl; if (!fl || fl.s !== shot) { const s = shot.hoop.x > 47 ? 1 : -1; const miss = !shot.make; const a = Math.random() * TAU; const q = this.fl = { s: shot, t: 0, x0: P.x, y0: P.y, z0: P.z, sd: s, dur: 0, x1: s * AR.HX + (miss ? Math.cos(a) * 0.62 : 0), z1: miss ? Math.sin(a) * 0.62 : 0, y1: miss ? 10.42 : 10.15, bank: shot.type === 'layup' }; q.dur = Math.max(0.12, shot.dur - shot.t); if (q.bank) { const hz = clamp((P.z) * 0.5, -0.9, 0.9); q.gx = s * (AR.HX + 0.84); q.gz = hz; q.gy = 11.25; } off.set(0, 0, 0); this.spinV = shot.type === 'three' || shot.type === 'mid' ? -11 : (shot.type === 'hook' ? -8 : -4); }
        const q = this.fl; q.t += dt; let u = clamp(shot.t / shot.dur, 0, 1); const u0 = clamp(1 - q.dur / shot.dur, 0, 0.98); u = clamp((u - u0) / (1 - u0), 0, 1); const arc = 4.03 * q.dur * q.dur; if (q.bank) { const k = 0.62; if (u < k) { const e = u / k; tx = lerp(q.x0, q.gx, e); tz = lerp(q.z0, q.gz, e); ty = lerp(q.y0, q.gy, e) + arc * 0.9 * 4 * e * (1 - e) * 0.5; } else { const e = (u - k) / (1 - k); tx = lerp(q.gx, q.x1, e); tz = lerp(q.gz, q.z1, e); ty = lerp(q.gy, q.y1, e); } } else { tx = lerp(q.x0, q.x1, u); tz = lerp(q.z0, q.z1, u); ty = lerp(q.y0, q.y1, u) + 4 * arc * u * (1 - u); }
      } else if (pass) {
        mode = 'pass'; const fl = this.fl; if (!fl || fl.s !== pass) { const d = Math.max(0.12, pass.dur - pass.t); this.fl = { s: pass, x0: P.x, y0: P.y, z0: P.z, dur: d, t0: pass.t }; off.set(0, 0, 0); this.spinV = 9; } const q = this.fl; const u = clamp((pass.t - q.t0) / Math.max(0.05, pass.dur - q.t0), 0, 1); const to = this.vis.get(pass.to); let ex, ey, ez; if (pass.lob) { ex = pass.tx - 47; ez = pass.ty - 25; ey = 10.2; } else if (to) { const a = to.an; ex = a.px + Math.cos(a.yaw) * 1.15; ez = a.pz + Math.sin(a.yaw) * 1.15; ey = a.M.shY - 0.55; } else { ex = b.x - 47; ez = b.y - 25; ey = 4.4; } const arc = pass.lob ? 3.6 : Math.min(2.4, 4.03 * q.dur * q.dur * 1.15); tx = lerp(q.x0, ex, u); tz = lerp(q.z0, ez, u); ty = lerp(q.y0, ey, u) + 4 * arc * u * (1 - u);
      } else if (g.state === 'ft' && g.ft && (g.ft.phase === 'flight' || g.ft.phase === 'result')) {
        mode = 'ft'; const f = g.ft; const s = (f.shooter.side === 'home') !== this.flip ? 1 : -1; if (this.ballMode !== 'ft' && f.phase === 'flight') { const a = Math.random() * TAU; this.fl = { s: f, x0: P.x, y0: P.y, z0: P.z, x1: s * AR.HX + (f.made ? 0 : Math.cos(a) * 0.6), z1: f.made ? 0 : Math.sin(a) * 0.6, y1: f.made ? 10.15 : 10.42, sd: s, hit: false }; this.fall = null; this.spinV = -10; }
        const q = this.fl; if (f.phase === 'flight') { const u = clamp(f.t / 0.86, 0, 1); tx = lerp(q.x0, q.x1, u); tz = lerp(q.z0, q.z1, u); ty = lerp(q.y0, q.y1, u) + 4 * 3.1 * u * (1 - u); } else { const r = this._fall(dt, s, f.lastMade); tx = r.x; ty = r.y; tz = r.z; }
      } else if (g.state === 'made' || ((g.state === 'inbound' || g.state === 'dead' || g.state === 'over') && !holder)) { mode = 'fall'; const r = this._fall(dt, P.x > 0 ? 1 : -1, g.state === 'made'); tx = r.x; ty = r.y; tz = r.z; }
      else { mode = 'sim'; tx = b.x - 47; tz = b.y - 25; ty = Math.max(BR, b.z || 0); if (g.state === 'loose') this.spinV = 5; soft = 9; }
      if (mode !== this.ballMode) { // keep the picture continuous across state changes
        if (mode === 'sim' || mode === 'hand' || mode === 'fall') off.set(P.x - tx, P.y - ty, P.z - tz); else off.set(0, 0, 0); if (this.ballMode === 'shot' && shot === null && mode !== 'hand') { const s = P.x > 0 ? 1 : -1; if (mode === 'fall') { const d = this._v.copy(this.ballVel); this.arena.hit(s, clamp(d.x * 0.06, -1, 1), clamp(d.z * 0.06, -1, 1), this.lastDunk ? 1.7 : 1); } else this.arena.rimShake(s, 1); } if (mode !== 'fall' && mode !== 'ft') this.fall = null; this.ballMode = mode; if (off.length() > 26) off.set(0, 0, 0);
      }
      off.multiplyScalar(Math.exp(-dt * (mode === 'hand' ? Math.max(7, soft - off.length() * 1.4) : soft))); P.set(tx + off.x, Math.max(BR, ty + off.y), tz + off.z);
      const iv = 1 / Math.max(dt, 1e-3); this.ballVel.set((P.x - prev.x) * iv, (P.y - prev.y) * iv, (P.z - prev.z) * iv); const m = this.ball; m.position.copy(P); const vx = this.ballVel.x, vz = this.ballVel.z, vh = Math.hypot(vx, vz); if (mode !== 'hand' || (v && v.an.dr && !(v.an.holdK > 0.35) && v.an.tau < 0)) { const sp = mode === 'shot' || mode === 'pass' || mode === 'ft' ? (this.spinV || 6) : vh / BR * 0.5 + 2.2; const ax = this._w.set(vh > 0.5 ? vz / vh : 0, 0, vh > 0.5 ? -vx / vh : 1); this._q4.setFromAxisAngle(ax, sp * dt); m.quaternion.premultiply(this._q4); }
      // perfect-release trail
      const T = this.trail; T.k = Math.max(0, T.k - dt * (mode === 'shot' ? 0.5 : 2.6)); this.trailM.visible = T.k > 0.02; if (this.trailM.visible) { T.p.unshift(P.clone()); if (T.p.length > T.n) T.p.pop(); const a = this.trailM.geometry.attributes.position; const cp = this.camera.position; for (let i = 0; i < T.n; i++) { const q = T.p[Math.min(i, T.p.length - 1)], n = T.p[Math.min(i + 1, T.p.length - 1)]; const dx = q.x - n.x, dy = q.y - n.y, dz = q.z - n.z; this._v.set(dx, dy, dz).cross(this._w.set(cp.x - q.x, cp.y - q.y, cp.z - q.z)).normalize().multiplyScalar(0.30 * (1 - i / T.n)); a.setXYZ(i * 2, q.x + this._v.x, q.y + this._v.y, q.z + this._v.z); a.setXYZ(i * 2 + 1, q.x - this._v.x, q.y - this._v.y, q.z - this._v.z); } a.needsUpdate = true; this.trailM.material.uniforms.k.value = T.k; } else T.p.length = 0;
    }
    _flyer() { for (const v of this.list) { const F = v.an.fly; if (F && F.t <= F.dur && v.an.hasBall) { this.lastDunk = F.kind === 'dunk'; return v; } } return null; }
    _fall(dt, s, made) { // ball drops through the net, bounces under the basket
      let f = this.fall; if (!f) { const ve = this.ballVel; f = this.fall = { x: this.ballP.x, y: this.ballP.y, z: this.ballP.z, vx: made ? ve.x * 0.05 : -s * (2 + Math.random() * 4), vy: made ? -9 : 7, vz: made ? ve.z * 0.05 : (Math.random() - .5) * 6, net: made ? 0.11 : 0 }; if (made && Math.hypot(f.x - s * AR.HX, f.z) < 2.5 && f.y > 8) { f.x = lerp(f.x, s * AR.HX, 0.6); f.z *= 0.4; } this.spinV = 3; } if (f.net > 0) { f.net -= dt; f.vy = -8; } else f.vy -= 32 * dt; f.x += f.vx * dt; f.y += f.vy * dt; f.z += f.vz * dt; if (f.y < BR) { f.y = BR; if (f.vy < -2) { f.vy = -f.vy * 0.62; f.vx = f.vx * 0.8 + (Math.random() - .5) * 1.2; f.vz = f.vz * 0.8 + (Math.random() - .5) * 1.2; } else { f.vy = 0; f.vx *= Math.exp(-dt * 0.8); f.vz *= Math.exp(-dt * 0.8); } } return f;
    }
    _markers(dt) {
      const g = this.game; const put = (m, p, col) => { const v = p && this.vis.get(p); if (!v || this.cine) { m.visible = false; return null; } m.visible = true; m.position.x = v.an.px; m.position.z = v.an.pz; m.material.uniforms.s.value = clamp(p.stamina === undefined ? 1 : p.stamina, 0.02, 1); m.material.uniforms.a.value = 1 - sstep(1, 4, v.an.y) * 0.5; if (col) m.material.uniforms.c.value.set(col); return v; };
      const cp = g.ctrlP; const v = g.state === 'over' ? null : put(this.ringA, cp, PR.lumHex(this.kitH.trim) > 0.18 ? this.kitH.trim : '#ffd166'); if (!v) this.ringA.visible = false; if (g.remote && g.remote.ctrlP) put(this.ringB, g.remote.ctrlP, '#ff8a4c'); else this.ringB.visible = false;
      // v4.1.0: 더블팀 트랩 수비수 2명 링 + 픽앤롤/픽앤팝 스크리너 링
      {
        const dbl = g.dbl && g.state === 'live' ? g.dbl : null; const arr = dbl ? g.teams[dbl.side].start : null;
        put(this.ringD1, arr ? arr[dbl.primarySlot] : null, '#ffb13d'); put(this.ringD2, arr ? arr[dbl.helperSlot] : null, '#ff7a45');
        const pnr = g.pnr && g.state === 'live' ? g.pnr : null; const scr = pnr ? g.teams[pnr.side].start[pnr.slot] : null;
        put(this.ringS, scr, pnr && pnr.mode === 'pop' ? '#6cb8ff' : '#8be9a4');
      }
      // v4.0.0: 모든 선수 이름 배지를 머리 위(Y = 선수 키 + 1.6ft)로 충분히 띄워 표시 — 바닥에 붙지 않고 가독성↑
      if (this.nameM) this.nameM.visible = false;
      const cpHolder = g.ball.carrier || cp;
      for (const w of this.list) {
        const T = w.tag; if (!T) continue;
        const S = w.S || {};
        const onCourt = !w.hu.root.visible === false;
        const show = !this.cine && g.state !== 'over' && onCourt && !w.p.isBench;
        T.visible = show;
        if (!show) continue;
        const H = (w.an.M && w.an.M.H) || 7;
        T.position.set(w.an.px, H + 1.6 + (w.an.y || 0), w.an.pz);
        const isCtrl = (w.p === cp) || (g.remote && w.p === g.remote.ctrlP);
        const hasBall = w.p === cpHolder;
        // 카메라 거리에 비례해 화면상 크기를 일정하게 유지 — 가까운 선수 배지가 화면을 덮지 않고 먼 선수도 읽힌다
        const camP = this.camera.position; const cdist = Math.hypot(w.an.px - camP.x, (H + 1.6) - camP.y, w.an.pz - camP.z);
        const tBase = clamp(cdist * 0.14, 2.4, 7.4); const tW = isCtrl ? tBase * 1.1 : (hasBall ? tBase * 1.04 : tBase * 0.92);
        T.scale.set(tW, tW * 0.25, 1);
        T.material.opacity = isCtrl ? 1 : (hasBall ? 0.96 : 0.86);
        if (isCtrl !== w._tagHi) {
          w._tagHi = isCtrl;
          const oldMap = T.material.map; const col = w.p.side === 'home' ? (PR.lumHex(this.kitH.trim) > 0.2 ? this.kitH.trim : '#ffd166') : (this.kitA.trim || '#8fd0ff');
          T.material.map = new THREE.CanvasTexture(this._tagCanvas(w.p, null, isCtrl ? (col || '#ffd166') : null)); T.material.map.colorSpace = THREE.SRGBColorSpace; T.material.needsUpdate = true;
          if (oldMap) oldMap.dispose();
        }
      }
    }
    _confetti(dt) { const P = this.parts; if (!P.length) { this.conf.count = 0; return; } for (let i = P.length - 1; i >= 0; i--) { const q = P[i]; q.life -= dt; if (q.life <= 0) { P.splice(i, 1); continue; } q.vy -= 9 * dt; q.vy = Math.max(q.vy, -4.2); q.vx *= 0.985; q.vz *= 0.985; q.x += q.vx * dt + Math.sin(q.r) * dt * 1.4; q.y = Math.max(0.05, q.y + q.vy * dt); q.z += q.vz * dt; if (q.y > 0.06) q.r += q.rv * dt; } P.forEach((q, i) => { this._e3.set(q.r, q.r * 0.7, q.r * 0.3); this._q4.setFromEuler(this._e3); this._m4.compose(this._v.set(q.x, q.y, q.z), this._q4, this._w.set(1, 1, 1)); this.conf.setMatrixAt(i, this._m4); this.conf.setColorAt(i, q.c); }); this.conf.count = P.length; this.conf.instanceMatrix.needsUpdate = true; if (this.conf.instanceColor) this.conf.instanceColor.needsUpdate = true; }

    // ═════════ cameras ═════════
    _cam(dt) {
      const g = this.game, R = this.rig, F = this.F, portrait = this.cssW / this.cssH < 1; const asp = this.camera.aspect; const hp = this.holder && this.vis.get(this.holder); let fx = this.ballP.x, fz = this.ballP.z; if (hp) { fx = hp.an.px; fz = hp.an.pz; } const inFlight = g.ball.state === 'shot'; const kf = this._camInit ? (inFlight ? 2.6 : 4.2) : 1e3; F.x = damp(F.x, fx, kf, dt); F.z = damp(F.z, fz, kf, dt);
      const ck = (g.cutN || 0) * 2 + (g.state === 'ft' ? 1 : 0); if (this._ck !== undefined && ck !== this._ck) { this._camInit = false; this._fade(); } this._ck = ck; const fv = g.state === 'ft' && g.ft && g.ft.phase === 'setup'; if (fv !== this._fv) { if (this._fv !== undefined && g.state === 'ft') this._camInit = false; this._fv = fv; }
      let side = (g.poss === 'away') !== this.flip ? -1 : 1; if (g.state === 'made' || g.state === 'dead') side = this._sd || side; else this._sd = side; if (g.state === 'ft' && g.ft) side = (g.ft.shooter.side === 'home') !== this.flip ? 1 : -1; const ta = side > 0 ? 0 : PI; const da = angDiff(this.dirA, ta); this.dirA += this._camInit ? clamp(da * (1 - Math.exp(-dt * 3.4)), -dt * 4.2, dt * 4.2) : da; const ca = Math.cos(this.dirA), sa = Math.sin(this.dirA); let p = this._p || (this._p = V()), t = this._t || (this._t = V()), fov; const X = F.x, Z = F.z, mode = this.cameraMode;
      if (g.state === 'ft' && g.ft && mode !== 'broadcast') { const s = this.vis.get(g.ft.shooter); const sx = s ? s.an.px : side * 28, sz = s ? s.an.pz : 0; if (g.ft.phase === 'setup') { p.set(sx + side * 9.5, 6.4, sz + 4.6); t.set(sx, s ? s.an.M.H * 0.90 : 6, sz); fov = portrait ? 40 : 24; } else { p.set(sx - side * 12.5, 8.2, sz + 3.4); t.set(sx + side * 7, 7.4, 0); fov = portrait ? 56 : 38; } }
      else if (mode === 'broadcast') { const half = portrait ? 19 : 27; const dist = 70; const hf = Math.atan(half / dist); fov = clamp(2 * Math.atan(Math.tan(hf) / asp) * 180 / PI, 14, 52); const cx = clamp(X * 0.80, -33, 33); p.set(cx * 0.82, 24.5, 62); t.set(cx, 4.1, Z * 0.22 - 1.5); if (this.street) { p.z = 42; p.y = 16; fov = Math.min(56, fov * 1.45); } }
      else if (mode === 'action') { const d = portrait ? 21 : 16.5; p.set(X - ca * d + sa * 4, portrait ? 9.4 : 7.4, Z * 0.92 - sa * d * 0.9 + 2.2); t.set(X + ca * 9, 5.0, Z * 0.72 + sa * 9); fov = portrait ? 56 : 42; }
      else { const d = portrait ? 34 : 29; const h = portrait ? 17.5 : 13.2; p.set(X * 0.98 - ca * d, h + Math.abs(sa) * 3, Z * 0.60 - sa * d * 0.75); t.set(X + ca * (portrait ? 8 : 10), portrait ? 3.0 : 4.2, Z * 0.72); fov = portrait ? 54 : 35; }
      if (mode !== 'broadcast') { const lim = this.street ? 62 : 63; const bx = clamp(p.x, -lim, lim); if (bx !== p.x) { const over = Math.abs(p.x - bx); p.x = bx; p.y += over * 0.12; } p.z = clamp(p.z, -30, 30); }
      const kp = this._camInit ? 5.5 : 1e3; R.p.x = damp(R.p.x, p.x, kp, dt); R.p.y = damp(R.p.y, p.y, kp, dt); R.p.z = damp(R.p.z, p.z, kp, dt); R.t.x = damp(R.t.x, t.x, kp * 1.15, dt); R.t.y = damp(R.t.y, t.y, kp, dt); R.t.z = damp(R.t.z, t.z, kp * 1.15, dt); R.fov = damp(R.fov, fov, 4, dt); this._camInit = true;
      // controls always follow the gameplay camera, never the cut-away shots
      const dx = R.t.x - R.p.x, dz = R.t.z - R.p.z, dl = Math.hypot(dx, dz) || 1; if (g.setCameraBasis) g.setCameraBasis(-dz / dl, dx / dl, dx / dl, dz / dl);
      const C = this.camera; let cp = R.p, ct = R.t, cf = R.fov; if (this.cineNext && !this.cine) { const n = this.cineNext; n.d -= dt; if (n.d <= 0) { this.cineNext = null; if (!(g.joy && Math.hypot(g.joy.x, g.joy.y) > 0.25)) { this.cine = { kind: 'scorer', v: n.v, t: 0, dur: n.dur, s: Math.random() < 0.5 ? -1 : 1 }; this.lastScorer = String(n.v.spec.back || ''); this._caption(this._capFor(n.v.p) + '<em>' + (n.v.p.stats ? n.v.p.stats.pts + '점' : '') + '</em>', n.dur); } } }
      if (g.state === 'ft') { this.cineNext = null; if (this.cine && this.cine.kind === 'scorer') { this.cine = null; this._caption(''); } } const c = this.cine; if (c) { c.t += dt; if (c.t >= c.dur || (c.kind === 'scorer' && g.joy && Math.hypot(g.joy.x, g.joy.y) > 0.4 && c.t > 0.3)) { this.cine = null; this._caption(''); } else { const o = this._cineCam(c, asp); if (o) { cp = o.p; ct = o.t; cf = o.f; } this._hid = true; this._clearView(c, o && o.s, o ? o.p : R.p); } } if (!this.cine && this._hid) { this._hid = false; this._clearView(null); }
      this.shakeV = Math.max(0, this.shakeV - dt * 3.2); this.punchV = Math.max(0, this.punchV - dt * 3); const sh = this.shakeV * 0.16; C.position.set(cp.x + Math.sin(this.t * 61) * sh, cp.y + Math.sin(this.t * 53 + 1) * sh, cp.z + Math.cos(this.t * 47) * sh * 0.6); C.up.set(0, 1, 0); C.lookAt(ct.x, ct.y, ct.z); const nf = cf - this.punchV * 1.1; if (Math.abs(C.fov - nf) > 0.01) { C.fov = nf; C.updateProjectionMatrix(); } C.updateMatrixWorld();
      const k = this.key, ax = c && c.fx !== undefined ? c.fx : clamp(F.x + ca * 7, -36, 36), az = c && c.fz !== undefined ? c.fz : F.z * 0.5; const sn = 54 / this.Q.shadow * 4; k.target.position.set(Math.round(ax / sn) * sn, 0, Math.round(az / sn) * sn); k.position.copy(k.target.position).add(this.keyOff); k.target.updateMatrixWorld();
    }
      _clearView(c, subj, cam) { // hide bodies that would block a close-up
      for (const v of this.list.concat(this.refs)) { let vis = true; if (c && subj && v.an !== subj.an) { const dx = subj.an.px - cam.x, dz = subj.an.pz - cam.z, l = Math.hypot(dx, dz) || 1, ox = v.an.px - cam.x, oz = v.an.pz - cam.z; const along = (ox * dx + oz * dz) / l, side = Math.abs(ox * dz - oz * dx) / l; if (along > -2 && along < l + 1.2 && side < 1.0 + along * 0.22) vis = false; } v.hu.root.visible = vis; }
    }
    _nearCull() { const p = this.camera.position; for (const v of this.list) { const d = Math.hypot(v.an.px - p.x, v.an.pz - p.z); if (!this.cine) v.hu.root.visible = d > 4.6 || p.y > 11; } }
    _cineCam(c, asp) {
      const o = this._cc || (this._cc = { p: V(), t: V(), f: 30 }); const face = (v, d, ang, h, f) => { const a = v.an; if (c.yaw === undefined || c.who !== v) { c.yaw = a.yaw; c.who = v; c.hd = null; } c.yaw += angDiff(c.yaw, a.yaw) * 0.09; const y = c.yaw + ang; const w = a.c2w(v.hu.headPos, this._w); if (!c.hd) c.hd = w.clone(); else { c.hd.x += a.vx / 60; c.hd.z += a.vz / 60; c.hd.lerp(w, 0.16); } const hx = c.hd.x, hy = c.hd.y, hz = c.hd.z; o.p.set(hx + Math.cos(y) * d, Math.max(3.2, hy + h), hz + Math.sin(y) * d); o.t.set(hx, hy - 0.30, hz); o.f = f; o.s = v; c.fx = a.px; c.fz = a.pz; };
      if (c.kind === 'scorer') { const u = c.t / c.dur; if (c.v.an.fly && c.v.an.fly.t < c.v.an.fly.dur + 0.1) return null; face(c.v, lerp(7.4, 6.2, u) * (asp < 1 ? 1.5 : 1), c.s * lerp(0.55, 0.28, u), lerp(-0.15, 0.25, u), 25); return o; }
      if (c.kind === 'intro') { const t = c.t; if (t < 1.9) { const u = sstep(0, 1.9, t); c.fx = 0; c.fz = 0; o.p.set(lerp(-46, -8, u), lerp(34, 19, u), lerp(33, 30, u)); o.t.set(lerp(6, 4, u), lerp(8, 3, u), lerp(-6, -4, u)); o.f = asp < 1 ? 62 : 48; o.s = null; return o; } const second = t > 3.5; const v = this.vis.get(second ? c.b : c.a); if (!v) return null; if (c.cap !== second) { c.cap = second; this._caption(this._capFor(v.p), 1.6); } const u = (t - (second ? 3.5 : 1.9)) / 1.65; face(v, lerp(8.6, 7.2, u) * (asp < 1 ? 1.5 : 1), (second ? 1 : -1) * lerp(0.60, 0.32, u), lerp(-0.1, 0.15, u), 24); return o; }
      return null;
    }
    dispose() {
      const gs0 = document.getElementById('gameScreen'); if (gs0) gs0.classList.remove('cine');
      this._disposed = true; cancelAnimationFrame(this._raf); clearTimeout(this._capT); global.removeEventListener('keydown', this._onKey); global.removeEventListener('pointerdown', this._onKey); if (this.game && this.game.freeze > 100) this.game.freeze = 0; try { for (const v of this.vis.values()) v.hu.dispose(); this.refs.forEach(r => r.hu.dispose()); this.painter.dispose(); this.arena.dispose(); [ballTextures.t && ballTextures.t.map, ballTextures.t && ballTextures.t.nm, H.clothNormal(), H.hairTex(0), H.hairTex(1), H.hairTex(2), AR.woodTex()].forEach(t => t && t.dispose()); const gl = this.renderer.getContext(); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); this.renderer.dispose(); } catch (e) { } if (this.loadEl) this.loadEl.classList.remove('on'); if (this.capEl) this.capEl.classList.remove('on');
    }
  }

  // ═════════════════════════ lobby showcase ═════════════════════════
  class Lobby3D {
    constructor(canvas) {
      this.canvas = canvas; this.ok = false; try { this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }); } catch (e) { return; } this.ok = true; const r = this.renderer; r.setPixelRatio(Math.min(global.devicePixelRatio || 1, 2)); r.setClearColor(0, 0); r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
      const sc = this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(26, 1.6, 0.1, 200); sc.environment = H.makeEnv(r); const k = new THREE.DirectionalLight(0xfff1de, 2.8); k.position.set(6, 13, 7); k.castShadow = true; k.shadow.mapSize.set(1024, 1024); Object.assign(k.shadow.camera, { left: -6, right: 6, top: 9, bottom: -4, near: 1, far: 40 }); k.shadow.bias = -0.0007; k.shadow.normalBias = 0.03; sc.add(k); const rim = new THREE.DirectionalLight(0x6fb0ff, 2.0); rim.position.set(-8, 8, -7); sc.add(rim); this.painter = new H.Painter(r);
      const wood = AR.woodTex().clone(); wood.needsUpdate = true; wood.repeat.set(1.1, 1.1); wood.colorSpace = THREE.SRGBColorSpace; const fl = new THREE.Mesh(new THREE.CircleGeometry(5.2, 48), new THREE.MeshStandardMaterial({ map: wood, color: '#e3b27c', roughness: 0.32 })); fl.rotation.x = -PI / 2; fl.receiveShadow = true; sc.add(fl); this.edge = new THREE.Mesh(new THREE.TorusGeometry(5.2, 0.06, 8, 72), new THREE.MeshBasicMaterial({ color: '#ffd166', toneMapped: false })); this.edge.rotation.x = PI / 2; sc.add(this.edge); const bt = ballTextures(); this.ball = new THREE.Mesh(new THREE.SphereGeometry(BR, 28, 20), new THREE.MeshStandardMaterial({ map: bt.map, normalMap: bt.nm, roughness: 0.58 })); this.ball.castShadow = true; sc.add(this.ball);
      this.yaw = 0; this.drag = null; this.phase = 0; this._last = 0; this._disposed = false; this._pd = e => { this.drag = { x: e.clientX, y: this.yaw }; }; this._pm = e => { if (this.drag) { this.yaw = this.drag.y + (e.clientX - this.drag.x) * 0.012; this.hold = 2; } }; this._pu = () => { this.drag = null; }; canvas.style.touchAction = 'pan-y'; canvas.addEventListener('pointerdown', this._pd); global.addEventListener('pointermove', this._pm); global.addEventListener('pointerup', this._pu); this._bound = this.frame.bind(this); this.resize(); this._raf = requestAnimationFrame(this._bound);
    }
    setPlayer(p, team) {
      if (!this.ok) return; if (this.hu) { this.scene.remove(this.hu.root); this.hu.dispose(); this.hu = null; } const t = Object.assign({ abbr: team.abbr || (p.prof && p.prof.team) }, { colors: team }); const kit = PR.kitFor(t, false); const hu = this.hu = new H.Human(specFor(p, kit), { Q: Object.assign({}, H.QUAL.high, { locks: 0.7 }), painter: this.painter }); this.scene.add(hu.root); this.an = new AN.Animator(hu, 7); this.an.reset(0, 0, 0); this.edge.material.color.set(kit.trim === '#ffffff' ? kit.base : kit.trim);
    }
    // 'body' = full figure with the ball, 'face' = head-and-shoulders close-up (drag to turn in both)
    setView(v) { this.view = v; this.yaw = 0; this.hold = 0; this.k = this.k === undefined ? (v === 'face' ? 1 : 0) : this.k; }
    resize() { if (!this.ok) return; const el = this.canvas.parentElement || this.canvas; const w = this._w = Math.max(160, el.clientWidth), h = this._h = Math.max(160, el.clientHeight); this.renderer.setSize(w, h, false); this.canvas.style.width = w + 'px'; this.canvas.style.height = h + 'px'; this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
    frame() {
      if (this._disposed) return; if (!document.body.contains(this.canvas)) { this.dispose(); return; } this._raf = requestAnimationFrame(this._bound);
      const mr = document.getElementById('modalRoot'); if (mr && mr.classList.contains('on') && !mr.contains(this.canvas)) { this._last = 0; return; } // hidden behind a dialog
      const pe = this.canvas.parentElement; if (pe && pe.clientWidth > 40 && (pe.clientWidth !== this._w || Math.max(160, pe.clientHeight) !== this._h)) this.resize(); // rotated phone, opened panel
      const now = performance.now(); let dt = (now - this._last) / 1000; this._last = now; if (!(dt > 0) || dt > 0.1) dt = 0.016; this.phase += dt;
      const face = this.view === 'face'; if (!this.drag) { this.hold = Math.max(0, (this.hold || 0) - dt); if (!this.hold) this.yaw += (Math.sin(this.phase * 0.45) * (face ? 0.62 : 0.75) - this.yaw) * Math.min(1, dt * 1.2); }
      try {
        if (this.an) {
          const a = 0.35, C = this.camera.position; this.k = this.k === undefined ? (face ? 1 : 0) : this.k + ((face ? 1 : 0) - this.k) * Math.min(1, dt * 5);
          this.an.update(dt, { x: 0, z: 0, fa: a, hoopX: 30 * Math.cos(a), hoopZ: 30 * Math.sin(a), ballX: face ? 14 * Math.cos(a) : 20, ballY: face ? this.an.M.H * 0.93 : 5, ballZ: face ? 14 * Math.sin(a) : 7, live: !face, has: !face, def: false, jz: 0, follow: 0, steal: 0, spin: 0, stun: 0, pressure: 0.25, defX: 5, defZ: -3, defD: 6 });
          this.ball.visible = !face; this.ball.position.copy(this.an.ball); this.ball.rotation.z -= dt * 3;
          const H0 = this.an.M.H, k = this.k, d = H0 * 2.55, y = this.yaw + 0.55, hp = this.hu.head.getWorldPosition(this._hp || (this._hp = V())); hp.y -= 0.10; const fy = a + this.yaw, fd = 3.25 * Math.max(1, 1.02 / this.camera.aspect);
          C.set((Math.cos(y) * d) * (1 - k) + (hp.x + Math.cos(fy) * fd) * k, (H0 * 0.66) * (1 - k) + (hp.y + 0.12) * k, (Math.sin(y) * d) * (1 - k) + (hp.z + Math.sin(fy) * fd) * k);
          this.camera.lookAt(hp.x * k, (H0 * 0.53) * (1 - k) + hp.y * k, hp.z * k);
        }
        this.renderer.render(this.scene, this.camera);
      } catch (e) { if (!this._e) { this._e = 1; console.error('lobby', e); } }
    }
    dispose() { if (this._disposed) return; this._disposed = true; cancelAnimationFrame(this._raf); this.canvas.removeEventListener('pointerdown', this._pd); global.removeEventListener('pointermove', this._pm); global.removeEventListener('pointerup', this._pu); try { if (this.hu) this.hu.dispose(); this.painter.dispose(); this.renderer.dispose(); this.renderer.forceContextLoss(); } catch (e) { } }
  }

  global.NBA2K_R3D = { R3D, Lobby3D, hasWebGL, specFor, GFX, gfxSetting, buildPlayerModel: null };
})(typeof window !== 'undefined' ? window : globalThis);
