/* NBA 2K27 Web v3.1.0 — app.js : shell (게이트 · 6개 탭), game start/HUD, 3D overlay, touch controls (수비 스와이프 · 공격 방향 패스 · 걷기/달리기), event capture, 재화 보상 */
(function (global) {
  'use strict';
  const D = global.NBA2K_DATA, SFX = global.NBA2K_SFX;
  const APP_VERSION = D.VERSION;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = s => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = n => Number(n || 0).toLocaleString('ko-KR');
  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = arr => arr[Math.floor(Math.random() * arr.length)];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  const K = { muted: 'nba2k27_muted_v1', nick: 'nba2k27_nick_v1', faces: 'nba2k27_faces_v1', looks: 'nba2k27_looks_v1' };
  function load(k, def) { try { const r = localStorage.getItem(k); return r ? JSON.parse(r) : def; } catch (e) { return def; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } }

  const S = {
    muted: false, view: 'home', nick: '', homeTab: 'attend',
    faces: {}, looks: {},
    guideTab: 'intro',
    game: null, gameCfg: null, hudRaf: 0, touch: false, r3d: null, lobby3d: null,
    bannerTimer: 0, friendRole: null, friendCtx: null, touchHeld: {}, lastPack: null,
    liveQ: [], liveHl: [], portraitOk: false
  };

  // look overrides (headband toggle / uploaded face) for any player name — 3D renderer reads these
  function lookOverride(pid) {
    const lo = S.looks[pid] || {}; const face = S.faces[pid] || null;
    const out = Object.assign({}, lo); if (face) out.faceUrl = face;
    return (out.accessory !== undefined || out.faceUrl) ? out : null;
  }

  // ── team helpers (cards.js 기반) ────────────────────────────────────────
  function cardState() { return global.NBA2K_CARD ? global.NBA2K_CARD.state() : null; }
  function myTeamAbbr() { const st = cardState(); return (st && st.team) || null; }
  function myGameTeam() {
    const st = cardState(); if (!st || !global.NBA2K_CARD) return null;
    const tm = global.NBA2K_CARD.myTeamEngine(st); if (!tm) return null;
    // look overrides
    tm.players.forEach(p => { const fo = lookOverride(p.name); if (fo) { p.look = Object.assign({}, p.look || {}, fo); p.faceUrl = fo.faceUrl || null; } });
    return tm;
  }
  function toGameTeam(t, roster) {
    return {
      abbr: t.abbr, name: t.city + ' ' + t.name, colors: { c1: t.c1, c2: t.c2 }, ovr: t.ovr,
      players: (roster || t.roster).map(p => {
        const fo = lookOverride(p.id); const look = fo ? Object.assign({}, p.look || {}, fo) : (p.look || null);
        return { name: p.name, ovr: p.ovr, pos: p.pos, attrs: p.attrs, number: p.number, look, prof: p.prof || D.profileFor(p.name) || null, faceUrl: (fo && fo.faceUrl) || p.faceUrl || null };
      })
    };
  }
  // AI 리그 팀을 3D 엔진 팀 형식으로 (카드 능력치 → 엔진 능력치)
  // v3.1.1: 리그 레벨 보너스(+OVR/능력치) 반영 · 내 팀 약어는 상대로 반환하지 않는다
  function leagueEngineTeam(abbr) {
    const t = D.TEAM_BY_ABBR[abbr]; if (!t) return null;
    const st = cardState(); if (st && st.team === abbr) return null;
    const CARD = global.NBA2K_CARD; const cards = CARD.aiRoster(abbr);
    const bonus = (global.NBA2K_PROGRESS && global.NBA2K_PROGRESS.aiBonus) ? global.NBA2K_PROGRESS.aiBonus(st) : 0;
    const players = cards.map((c, i) => {
      const p = CARD.enginePlayer(c, c.pos, i);
      if (bonus > 0) {
        p.ovr = Math.min(99, (p.ovr || 0) + bonus);
        const a = {}; for (const k in p.attrs) a[k] = (k === 'height') ? p.attrs[k] : Math.min(99, (Number(p.attrs[k]) || 0) + bonus);
        p.attrs = a;
      }
      return p;
    });
    const ovr = Math.round(players.slice(0, 5).reduce((s, p) => s + (p.ovr || 0), 0) / 5);
    return { abbr: t.abbr, name: t.city + ' ' + t.name, colors: { c1: t.c1, c2: t.c2 }, ovr, players };
  }

  // ── top bar ─────────────────────────────────────────────────────────────
  function renderTop() {
    const mb = $('#muteBtn'); if (mb) { mb.textContent = S.muted ? '🔇' : '🔊'; mb.classList.toggle('bgm-off', !!S.muted); mb.title = S.muted ? '음소거 · BGM 꺼짐 (눌러서 켜기)' : '음소거 · BGM 켜짐 (눌러서 끄기)'; }
    const sb = $('#soundBtn'); if (sb) sb.textContent = S.muted ? '🔇' : '🔊';
    const navView = (S.view === 'league' || S.view === 'friend' || S.view === 'contest') ? 'play' : S.view;
    $$('#wnav .wtab').forEach(b => b.classList.toggle('on', b.dataset.view === navView));
    const wv = $('#wonVal');
    if (wv) { const st = cardState(); wv.textContent = String(st ? (global.NBA2K_CARD ? global.NBA2K_CARD.wonOf(st) : 0) : 0); }
    updateMailBadge();
    updateAchBadge();
    updateHomeBadge();
  }
  function updateHomeBadge() {
    const el = $('#homeBadge'); if (!el) return;
    const st = cardState(); const n = st && global.NBA2K_HOME ? global.NBA2K_HOME.claimableCount(st) : 0;
    el.textContent = String(n); el.classList.toggle('hidden', n <= 0);
  }
  function updateAchBadge() {
    const el = $('#achBadge'); if (!el) return;
    const st = cardState(); const n = st && global.NBA2K_PROGRESS ? global.NBA2K_PROGRESS.claimableCount(st) : 0;
    el.textContent = String(n); el.classList.toggle('hidden', n <= 0);
  }
  function updateMailBadge() {
    const el = $('#mailBadge'); if (!el) return;
    const st = cardState(); const n = st ? (global.NBA2K_CARD ? global.NBA2K_CARD.unclaimed(st).length : 0) : 0;
    el.textContent = String(n); el.classList.toggle('hidden', n <= 0);
  }
  function toggleMute() { S.muted = !S.muted; SFX.setMuted(S.muted); if (global.NBA2K_BGM) global.NBA2K_BGM.setMuted(S.muted); save(K.muted, S.muted); renderTop(); }

  let gtoastT = 0;
  function toastGlobal(msg) {
    const el = $('#gtoast'); if (!el) return;
    el.textContent = msg; el.classList.add('on');
    clearTimeout(gtoastT); gtoastT = setTimeout(() => el.classList.remove('on'), 2400);
  }

  // ── modal helpers ──
  let modalOnClose = null, modalDismissable = true;
  function modal(title, bodyHtml, footerHtml, onClose, opts) {
    const root = $('#modalRoot');
    root.innerHTML = '<div class="modal-bd" data-close="1"></div><div class="modal" role="dialog" aria-modal="true"><header><h3>' + title + '</h3><button class="x" data-close="1" type="button" aria-label="닫기">✕</button></header><div class="body">' + bodyHtml + '</div>' + (footerHtml ? '<footer>' + footerHtml + '</footer>' : '') + '</div>';
    root.classList.add('on');
    modalOnClose = onClose || null;
    modalDismissable = !(opts && opts.noDismiss);
    if (opts && opts.noDismiss) { root.querySelectorAll('[data-close]').forEach(b => b.removeAttribute('data-close')); }
    root.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => closeModal(true)));
  }
  function closeModal(dueToClose) {
    $('#modalRoot').classList.remove('on'); $('#modalRoot').innerHTML = '';
    const cb = modalOnClose; modalOnClose = null;
    if (cb && dueToClose) cb();
  }

  // ── routing: 6 windows ──
  const VIEWS = ['home', 'play', 'myteam', 'league', 'achievements', 'friend', 'shop', 'contest', 'mailbox'];
  function renderers() {
    return {
      home: () => global.NBA2K_HOME && global.NBA2K_HOME.renderHome(),
      play: () => global.NBA2K_HOME && global.NBA2K_HOME.renderPlay(),
      myteam: () => APP.modes.myteam && APP.modes.myteam(),
      league: () => APP.modes.league && APP.modes.league(),
      achievements: () => APP.modes.achievements && APP.modes.achievements(),
      friend: () => APP.modes.friend && APP.modes.friend(),
      shop: () => APP.modes.shop && APP.modes.shop(),
      contest: () => APP.modes.contest && APP.modes.contest(),
      mailbox: () => APP.modes.mailbox && APP.modes.mailbox()
    };
  }
  function setView(name) {
    if (VIEWS.indexOf(name) < 0) name = 'home';
    const st = cardState();
    if (!st || !st.onboarded) { if (global.NBA2K_GATE) global.NBA2K_GATE.route(global.NBA2K_ACCT ? global.NBA2K_ACCT.me() : null); return; }
    disposeLobby();
    S.view = name;
    $$('.view').forEach(v => v.classList.remove('active'));
    const el = $('#view-' + name); if (el) el.classList.add('active');
    const R = renderers(); if (R[name]) R[name]();
    try { window.scrollTo({ top: 0, behavior: 'instant' }); } catch (e) { window.scrollTo(0, 0); }
    renderTop();
    syncBgm();
  }
  // v4.1.0: 배경음악 모드 동기화 — 경기 화면 활성 중이면 game 모드(일반 상황 배경음 정지 · 2쿼터 후반/클러치 공수 음악),
  //   리그 플레이오프 대기 화면이면 playoffs 단독 반복, 그 외 기본 BGM(bgm1→bgm2→bgm3) 순환
  function syncBgm() {
    const B = global.NBA2K_BGM; if (!B) return;
    const gs = $('#gameScreen'); const inGame = !!(S.game && gs && gs.classList.contains('on'));
    if (inGame) { B.setMode('game'); return; }
    let po = false;
    if (S.view === 'league') { const st = cardState(); const lg = st && st.league; po = !!(lg && lg.phase === 'playoffs'); }
    B.setMode(po ? 'playoffs' : 'default');
  }
  function disposeLobby() {
    if (S.lobby3d) { try { S.lobby3d.dispose(); } catch (e) { } S.lobby3d = null; }
  }
  function routeAfterAuth() {
    if (global.NBA2K_GATE) global.NBA2K_GATE.route(global.NBA2K_ACCT ? global.NBA2K_ACCT.me() : null);
  }
  function hideGate() { const g = $('#gate'); if (g) { g.classList.remove('on'); g.innerHTML = ''; } document.body.classList.remove('gated'); }

  // ── start / stop a game ────────────────────────────────────────────────
  function updateOrientationHint() {
    const scr = $('#gameScreen'); if (!scr) return;
    const portrait = S.touch && window.innerHeight > window.innerWidth;
    scr.classList.toggle('portrait', !!portrait && !S.portraitOk); scr.classList.toggle('tall', !!portrait && !!S.portraitOk);
  }
  function tryLockLandscape() {
    try {
      if (S.touch && screen.orientation && screen.orientation.lock) {
        const pr = screen.orientation.lock('landscape');
        if (pr && pr.catch) pr.catch(() => { });
      }
    } catch (e) { }
  }
  function startGame(cfg) {
    if (S.game) { try { S.game.dispose(); } catch (e) { } S.game = null; }
    disposeLobby();
    if (S.r3d) { try { S.r3d.dispose(); } catch (e) { } S.r3d = null; }
    cancelAnimationFrame(S.hudRaf);
    S.gameCfg = cfg;
    S.liveQ = []; S.liveHl = [];
    const g = new global.NBA2K_GAME({
      home: cfg.home, away: cfg.away, court: cfg.court, quarterMinutes: cfg.quarterMinutes, difficulty: cfg.difficulty,
      lockSlot: cfg.lockSlot === undefined ? null : cfg.lockSlot,
      quarters: cfg.quarters || 4, subs: cfg.subs !== false,
      tactics: cfg.tactics || (cardState() && global.NBA2K_CARD ? global.NBA2K_CARD.tacticsOf(cardState()) : { off: 'spacing', def: 'man' }),
      tacticsAway: cfg.tacticsAway || null,
      onEvent: onGameEvent, onEnd: res => onGameEnd(res, cfg)
    });
    g.friendMode = cfg.friend ? true : false;
    if (cfg.replay) g.replay = true;
    S.game = g;
    const screen = $('#gameScreen');
    screen.classList.add('on');
    document.body.style.overflow = 'hidden';
    syncBgm(); // v4.1.0: 경기 시작 → 메뉴 배경음 페이드아웃 · game 모드(클러치/2쿼터 후반 공수 음악)
    $('#pause').classList.remove('on');
    $('#toasts').innerHTML = '';
    $('#banner').className = '';
    setupTouch();
    tryLockLandscape();
    updateOrientationHint();
    setupHudStatic(cfg);
    const cv2d = $('#gameCanvas'), gl = $('#glCanvas');
    const has3d = !!(global.NBA2K_R3D && global.NBA2K_R3D.hasWebGL());
    const cine = $('#cineOverlay'); if (cine) cine.classList.toggle('on', has3d);
    g.attach(cv2d);
    if (has3d) {
      g.skip2D = true;
      cv2d.style.display = 'none'; gl.style.display = 'block';
      S.r3d = new global.NBA2K_R3D.R3D(cfg.replay ? g : g, gl);
      if (!S.r3d.ok) { S.r3d = null; g.skip2D = false; cv2d.style.display = 'block'; gl.style.display = 'none'; }
      if (S.r3d) S.r3d.setMode(cfg.friend ? 'FRIEND MATCH' : 'LEAGUE MATCH');
      $('#glFallback').classList.toggle('on', !S.r3d);
    } else {
      g.skip2D = false;
      cv2d.style.display = 'block'; gl.style.display = 'none';
      $('#glFallback').classList.add('on');
    }
    $('#r3dOverlay').classList.toggle('on', !!S.r3d);
    g.resize();
    if (S.r3d) S.r3d.resize();
    if (cfg.remote) g.enableRemote('away');
    if (typeof cfg.onStart === 'function') cfg.onStart(g);
    g.start();
    S.touchHeld = {};
    S.hudRaf = requestAnimationFrame(hudTick);
    SFX.init();
    if (cfg.remote || cfg.replay) {
      const isGuest = !!cfg.replay;
      $('#helpHint').innerHTML = isGuest ? '친구 대전 · 상대(호스트)와 실시간 대전 중' : (S.touch ? '' : 'WASD 이동 · Shift 스프린트 · Space 슛(길게) · K 패스 · Q 스크린 · J 스틸 · I 블록 · U 견제 · P 일시정지');
    }
  }
  function quitGame() {
    if (S.game) { try { S.game.dispose(); } catch (e) { } S.game = null; }
    if (S.r3d) { try { S.r3d.dispose(); } catch (e) { } S.r3d = null; }
    cancelAnimationFrame(S.hudRaf);
    $('#gameScreen').classList.remove('on');
    $('#pause').classList.remove('on');
    $('#r3dOverlay').classList.remove('on');
    $('#touch').classList.remove('on');
    const cine = $('#cineOverlay'); if (cine) cine.classList.remove('on');
    document.body.style.overflow = '';
    const rv = (S.gameCfg && S.gameCfg.returnView) || S.view || 'myteam';
    S.gameCfg = null;
    setView(rv);
  }
  const CAMS = { '2k': ['🎥', '2K 캠'], broadcast: ['📺', '방송 캠'], action: ['🏃', '액션 캠'] };
  function camLabel(mode) { const c = CAMS[mode] || CAMS['2k']; return S.touch ? c[0] : c[0] + ' ' + c[1]; }
  // v2.2.0: 3D-rendered portrait sheets — every player in the league has his own face in menus too
  let _p3 = null;
  function portraitCss(p) {
    const PR = global.NBA2K_PROFILES; if (!PR || !p) return '';
    if (!_p3) { _p3 = {}; PR.LIST.forEach((e, i) => { _p3[e.match] = ['stars', i, 10, Math.ceil(PR.LIST.length / 10)]; }); const role = D.PLAYERS.filter(x => !x.star); role.forEach((x, i) => { _p3[x.id] = ['roles', i, 20, Math.ceil(role.length / 20)]; }); }
    const prof = p.prof || null; const c = (prof && _p3[prof.match]) || _p3[p.id] || _p3[p.name]; if (!c) return '';
    const src = (global.NBA2K_IMG && global.NBA2K_IMG[c[0]]) || 'assets/faces3d/' + c[0] + '.webp?v=301';
    return "background-image:url('" + src + "');background-size:" + c[2] * 100 + '% ' + c[3] * 100 + '%;background-position:' + (c[1] % c[2]) / (c[2] - 1) * 100 + '% ' + Math.floor(c[1] / c[2]) / Math.max(1, c[3] - 1) * 100 + '%;';
  }
  // ── v3.3.0: 투명 페이스 온(얼굴+상체) — assets/players/<id>.webp ──
  // 시즌1 537명은 season1_faces.js의 선수 id(s1_*), 올스타 전용 4명(폴·라우리·워커·웨스트브룩)은 allstar_cards.js의 as_* 얼굴을 쓴다.
  // 얼굴 이미지가 있는 선수만 이 경로로 그리고, 없으면 기존 3D 초상화 시트(assets/faces3d) → 등번호 순으로 폴백한다.
  const FACE_ON_VER = '330';
  function faceOnUrl(p) {
    if (!p) return '';
    const name = p.name || p.match || ''; if (!name) return '';
    const S1 = global.NBA2K_SEASON1;
    if (S1 && typeof S1.find === 'function') { const s = S1.find(name); if (s && s.id) return 'assets/players/' + s.id + '.webp?v=' + FACE_ON_VER; }
    const AS = global.NBA2K_ALLSTAR;
    if (AS && typeof AS.find === 'function') { const a = AS.find(name); if (a && a.look && a.id) return 'assets/players/' + a.id + '.webp?v=' + FACE_ON_VER; }
    return '';
  }
  function faceHtml(p, cls, color) {
    const own = S.faces[p.name] || S.faces[p.id];
    if (own) return '<span class="p3 ' + (cls || '') + '" style="--tc:' + (color || '#2a3a52') + '"><img src="' + esc(own) + '" alt=""></span>';
    const fon = faceOnUrl(p);
    if (fon) return '<span class="p3 fo ' + (cls || '') + '" style="--tc:' + (color || '#2a3a52') + '"><img class="fon" src="' + esc(fon) + '" alt="" draggable="false" decoding="async"></span>';
    const st = portraitCss(p);
    return '<span class="p3 ' + (cls || '') + '" style="--tc:' + (color || '#2a3a52') + '">' + (st ? '<i style="' + st + '"></i>' : '<b>' + esc(p.num !== undefined ? p.num : (p.number === undefined || p.number === null ? '' : p.number)) + '</b>') + '</span>';
  }
  function setupHudStatic(cfg) {
    const h = cfg.home, a = cfg.away;
    $('#sbAbH').textContent = h.abbr; $('#sbAbA').textContent = a.abbr;
    $('#sbNopH').textContent = h.name || '홈'; $('#sbNopA').textContent = a.name || '원정';
    const PR = global.NBA2K_PROFILES; const solid = t => (PR ? PR.kitFor(t, false).base : t.colors.c1); const ch = solid(h), ca = solid(a); const ink = c => (PR && PR.lumHex(c) > 0.45 ? '#10141c' : '#ffffff');
    $('#sbBarH').style.background = ch; $('#sbBarA').style.background = ca; $('#sb .tm.h').style.color = ink(ch); $('#sb .tm.a').style.color = ink(ca);
    $('#sbScH').textContent = '0'; $('#sbScA').textContent = '0';
    $('#sbFoulH').textContent = '팀파울 0'; $('#sbFoulA').textContent = '팀파울 0'; lastHud = {};
    $('#sbClock').textContent = cfg.quarterMinutes + ':00'; $('#sbQ').textContent = '1쿼터'; $('#sbShot').textContent = '24';
    const sf = $('#stamFill'); if (sf) sf.style.width = '100%'; const sv = $('#stamVal'); if (sv) sv.textContent = '100';
    const canAutoFinish = !!(cfg.mode === 'league' && cfg.leagueCtx && !cfg.friend && !cfg.replay);
    const af1 = $('#autoFinishBtn'), af2 = $('#autoFinishBtn2');
    if (af1) af1.classList.toggle('hidden', !canAutoFinish);
    if (af2) af2.style.display = canAutoFinish ? '' : 'none';
    if (!S.touch) $('#helpHint').innerHTML = 'WASD 이동 · Shift 스프린트 · Space 슛(길게) · K 패스 · Q 픽 · E/F 밀착수비 · J 스틸 · G 더블팀 · I 점프/블록 · L 로브 · U 핸즈업 · C/V/B/Z 드리블 · T 타임아웃 · P 일시정지';
    else $('#helpHint').innerHTML = '';
    $('#pauseInfo').textContent = cfg.label ? cfg.label + ' · P 로 재개' : 'P 또는 재개 버튼으로 계속';
    const camBtn = $('#camBtn'); if (camBtn) camBtn.textContent = camLabel(S.r3d && S.r3d.cameraMode);
    const guest = !!(cfg.replay);
    $('#pauseBtn').style.display = guest ? 'none' : '';
  }

  // ── HUD tick + 3D DOM overlay ──────────────────────────────────────────
  let lastHud = {};
  function hudTick() {
    const g = S.game; if (!g) return;
    S.hudRaf = requestAnimationFrame(hudTick);
    const pz = $('#pause');
    if (g.paused && !g.replay) { if (!pz.classList.contains('on')) pz.classList.add('on'); }
    else if (pz.classList.contains('on')) pz.classList.remove('on');
    const h = g.getHud();
    const set = (id, v) => { if (lastHud[id] !== v) { lastHud[id] = v; const el = $(id); if (el) el.textContent = v; } };
    set('#sbScH', String(h.score.home)); set('#sbScA', String(h.score.away));
    set('#sbClock', h.clockStr);
    const qc = h.qCount || 4;
    set('#sbQ', h.quarter <= qc ? h.quarter + '쿼터' : '연장' + (h.quarter > qc + 1 ? h.quarter - qc : ''));
    const scEl = $('#sbShot');
    const scTxt = h.state === 'ft' || h.state === 'dead' ? '—' : (h.state === 'shot' ? '●' : (h.shotClock > 9.95 ? String(Math.ceil(h.shotClock)) : h.shotClock.toFixed(1)));
    if (lastHud.sc !== scTxt) { lastHud.sc = scTxt; scEl.textContent = scTxt; }
    scEl.classList.toggle('low', h.state === 'live' && h.shotClock < 5);
    set('#sbFoulH', h.teamFouls.home >= 5 ? '보너스 · 팀파울 ' + h.teamFouls.home : '팀파울 ' + h.teamFouls.home);
    set('#sbFoulA', h.teamFouls.away >= 5 ? '보너스 · 팀파울 ' + h.teamFouls.away : '팀파울 ' + h.teamFouls.away);
    // v3.1.0: 현재 조작 선수의 스태미너 HUD
    const stamPct = Math.round(clamp(typeof h.stamina === 'number' ? h.stamina : 1, 0, 1) * 100);
    if (lastHud.stam !== stamPct) {
      lastHud.stam = stamPct;
      const sf = $('#stamFill'), sv = $('#stamVal');
      if (sf) { sf.style.width = stamPct + '%'; sf.style.background = stamPct > 50 ? 'linear-gradient(90deg,#3ecf7a,#8be9a4)' : (stamPct > 22 ? 'linear-gradient(90deg,#f2c94c,#ffb648)' : 'linear-gradient(90deg,#ef4b4b,#ff8a4c)'); }
      if (sv) sv.textContent = String(stamPct);
    }
    $$('#to .tg').forEach(el => {
      const k = el.dataset.k, v = h.takeover[k] || 0;
      el.classList.toggle('full', v >= 100);
      const bar = el.querySelector('i'); const w = Math.round(v) + '%';
      if (bar.dataset.w !== w) { bar.dataset.w = w; bar.style.width = w; }
    });
    const ta = $('#toActive');
    if (h.takeoverActive > 0) { ta.classList.remove('hidden'); ta.textContent = '🔥 테이크오버 발동! ' + h.takeoverActive.toFixed(1) + '초'; }
    else if (!ta.classList.contains('hidden')) ta.classList.add('hidden');
    if (S.touch) relabelTouch(h.context, h.state, g);
    if (SFX.setCrowd) SFX.setCrowd(g.crowdLvl || 12);
    // v4.1.0: 경기 중 2쿼터 후반/클러치 공수 음악 — BGM이 상황(공격/수비/정지)을 스스로 판단해 재생·페이드아웃
    if (global.NBA2K_BGM && global.NBA2K_BGM.setGameState) {
      global.NBA2K_BGM.setGameState({
        active: true, over: g.state === 'over', paused: !!g.paused,
        q: h.quarter, clock: h.clock, qLen: g.qLen || 120, hs: h.score.home, as: h.score.away, poss: h.poss,
        mySide: S.friendRole === 'guest' ? 'away' : 'home'
      });
    }
    if (S.r3d) update3dOverlay(g, h);
    else hide3dOverlay();
  }

  function update3dOverlay(g, h) {
    const r3d = S.r3d; if (!r3d) return;
    const cp = g.ctrlP;
    const sm = $('#shotMeter');
    if (cp && cp.charge && !cp.charge.ai && (h.state === 'live' || h.state === 'shot')) {
      const c = cp.charge;
      const pr = r3d.project(cp.x, cp.y, (cp.z || 0) + (((cp.attrs && cp.attrs.height) || 6.6667)) + 0.6);
      if (!pr.behind) {
        sm.classList.remove('hidden');
        const left = clamp(pr.x + 34, 8, window.innerWidth - 78);
        const top = clamp(pr.y - 168, 78, window.innerHeight - 250);
        sm.style.transform = 'translate(' + Math.round(left) + 'px,' + Math.round(top) + 'px)';
        const gpos = clamp(c.g - c.win, 0, 1) * 100, gh = clamp(c.win * 2, 0.02, 1) * 100;
        sm._zone.style.top = gpos + '%'; sm._zone.style.height = gh + '%';
        // v3.5.0: 실제 계산된 안정 존(그린) 폭을 % 로 표시 — 능력치(강화+시너지 반영)가 높을수록 넓게 보인다
        const winPct = Math.round(clamp(c.win, 0, 0.5) * 200);
        sm.dataset.win = String(c.win); sm.dataset.winPct = String(winPct); sm.dataset.rating = String(c.rating === undefined ? '' : c.rating); sm.dataset.type = String(c.type || '');
        if (sm._winlbl) { sm._winlbl.textContent = '안정 ' + winPct + '%'; sm._winlbl.style.color = winPct >= 14 ? '#3ecf7a' : (winPct >= 9 ? '#ffd166' : '#ff9c6b'); }
        const mm = clamp(c.m, 0, 1.2);
        sm._fill.style.height = Math.min(100, mm * 100) + '%';
        sm._mark.style.top = Math.min(112, mm * 100) + '%';
        const inGreen = Math.abs(c.m - c.g) <= c.win;
        const col = inGreen ? '#3ecf7a' : (c.m > c.g ? '#ff8a4c' : '#6cb8ff');
        sm._fill.style.background = col; sm._mark.style.background = inGreen ? '#3ecf7a' : '#ffffff';
        sm._lbl.style.opacity = inGreen ? '1' : '0';
      } else sm.classList.add('hidden');
    } else sm.classList.add('hidden');
    const ft = $('#ftMeter');
    if (h.state === 'ft' && h.ft && g.ft) {
      const a = g.eff(g.ft.shooter); const mp = g.meterParams(a.ft, 'mid');
      const m = h.ft.m || 0;
      ft.classList.remove('hidden');
      ft._zone.style.top = clamp(mp.g - mp.win, 0, 1) * 100 + '%'; ft._zone.style.height = clamp(mp.win * 2, 0.02, 1) * 100 + '%';
      ft._fill.style.height = Math.min(100, m * 100) + '%';
      ft._mark.style.top = Math.min(112, m * 100) + '%';
      const inG = Math.abs(m - mp.g) <= mp.win;
      ft._fill.style.background = inG ? '#3ecf7a' : (m > mp.g ? '#ff8a4c' : '#6cb8ff');
      ft._lbl.textContent = '자유투 ' + h.ft.idx + ' / ' + h.ft.total + (inG ? ' · GREEN!' : '');
    } else ft.classList.add('hidden');
    const hb = $('#handsBadge');
    if (cp && h.state === 'live' && g.poss !== 'home' && g.ball.carrier) {
      const carrier = g.ball.carrier;
      const d = Math.hypot(cp.x - carrier.x, cp.y - carrier.y);
      if (d < 6 || cp.handsUp) {
        let strength = d > 5.5 ? 0 : (1 - d / 5.5) * (0.35 + 0.45 * (cp.handsUp ? 1 : 0) + (cp.tight ? 0.15 : 0) + (cp.jumpT > 0 ? 0.25 : 0));
        strength = clamp(strength, 0, 1);
        const col = strength < 0.3 ? '#3ecf7a' : (strength < 0.6 ? '#f2c94c' : '#ef4b4b');
        const lbl = strength < 0.3 ? '약' : (strength < 0.6 ? '보통' : '강');
        const pr = r3d.project(cp.x, cp.y, 7.9);
        hb.classList.remove('hidden');
        hb.textContent = lbl; hb.style.borderColor = col; hb.style.color = col;
        hb.style.transform = 'translate(' + Math.round(clamp(pr.x - 19, 4, window.innerWidth - 44)) + 'px,' + Math.round(clamp(pr.y - 20, 70, window.innerHeight - 80)) + 'px)';
      } else hb.classList.add('hidden');
    } else hb.classList.add('hidden');
    const pb = $('#paintBadge');
    if (cp && g.poss === 'home' && cp.paintT > 1.6 && g.state === 'live') {
      const pr = r3d.project(cp.x, cp.y, 8.2);
      pb.classList.remove('hidden'); pb.textContent = '3초! ' + Math.max(0, 3 - cp.paintT).toFixed(1);
      pb.style.transform = 'translate(' + Math.round(clamp(pr.x - 34, 4, window.innerWidth - 80)) + 'px,' + Math.round(clamp(pr.y - 46, 70, window.innerHeight - 90)) + 'px)';
    } else pb.classList.add('hidden');
    const ib = $('#inboundBadge');
    if (g.state === 'inbound' && (g.inboundSide === 'home' || (g.remote && g.remote.side === g.inboundSide)) && !g.replay) {
      const loc = g.inboundLoc ? g.inboundLoc.label.replace(' 인바운드', '') : '';
      const label = (g.inboundSide === 'home' ? '패스 버튼으로 인바운드' : '인바운드를 보내세요') + (loc ? ' · ' + loc : '') + ' · ' + Math.max(0, g.inboundT).toFixed(1) + '초';
      ib.classList.remove('hidden'); ib.textContent = label;
    } else ib.classList.add('hidden');
    // v4.1.0: 더블팀 '트랩' 배지 — 볼 핸들러 머리 위 · 두 수비수는 링으로 강조
    const tb = $('#trapBadge');
    if (tb) {
      const dbl = g.dbl, carrier = g.ball.carrier;
      if (dbl && carrier && h.state === 'live' && !g.replay && !r3d.cine) {
        const pr = r3d.project(carrier.x, carrier.y, ((carrier.attrs && carrier.attrs.height) || 6.6) + 3.3);
        if (!pr.behind) {
          tb.classList.remove('hidden'); tb.textContent = '더블팀 · 트랩!';
          tb.style.transform = 'translate(' + Math.round(clamp(pr.x, 70, window.innerWidth - 70)) + 'px,' + Math.round(clamp(pr.y, 110, window.innerHeight - 130)) + 'px) translate(-50%,-100%)';
        } else tb.classList.add('hidden');
      } else tb.classList.add('hidden');
    }
    // v4.1.0: 픽앤롤/픽앤팝 상태 배지 — 스크리너 머리 위에 '스크린! → 롤!' / '스크린! → 팝!'
    const pnb = $('#pnrBadge');
    if (pnb) {
      const pnr = g.pnr; const scr = pnr ? g.teams[pnr.side].start[pnr.slot] : null;
      if (pnr && scr && h.state === 'live' && !g.replay && !r3d.cine) {
        const pr = r3d.project(scr.x, scr.y, ((scr.attrs && scr.attrs.height) || 6.6) + 3.3);
        if (!pr.behind) {
          pnb.classList.remove('hidden');
          pnb.textContent = '스크린! → ' + (pnr.mode === 'pop' ? '팝!' : '롤!');
          pnb.classList.toggle('pop', pnr.mode === 'pop'); pnb.classList.toggle('ready', pnr.stage !== 'set');
          pnb.style.transform = 'translate(' + Math.round(clamp(pr.x, 78, window.innerWidth - 78)) + 'px,' + Math.round(clamp(pr.y, 110, window.innerHeight - 130)) + 'px) translate(-50%,-100%)';
        } else pnb.classList.add('hidden');
      } else pnb.classList.add('hidden');
    }
  }
  function hide3dOverlay() {
    ['#shotMeter', '#ftMeter', '#handsBadge', '#paintBadge', '#inboundBadge', '#trapBadge', '#pnrBadge'].forEach(id => { const el = $(id); if (el) el.classList.add('hidden'); });
  }

  // v3.1.0: 새 터치 버튼(가운데 수비(스와이프) / 왼쪽 스틸·패스 / 왼쪽 위 더블·픽 / 위 블록·슛) 라벨
  function relabelTouch(ctx, state, g) {
    const set = (el, lbl, sub, off, asDef, empty) => {
      if (!el) return;
      const key = lbl + '|' + (sub || '') + '|' + (off ? 1 : 0) + (asDef ? 1 : 0) + (empty ? 1 : 0);
      if (el.dataset.lbl !== key) {
        el.dataset.lbl = key;
        const b = el.querySelector('b'); if (b) b.textContent = lbl;
        const sp = el.querySelector('span'); if (sp) { sp.textContent = sub || ''; sp.style.display = sub ? '' : 'none'; }
        el.classList.toggle('off', !!off); el.classList.toggle('def', !!asDef); el.classList.toggle('empty', !!empty);
      }
    };
    const center = $('#tbtns .b-center'), left = $('#tbtns .b-left'), ul = $('#tbtns .b-upleft'), up = $('#tbtns .b-up');
    if (ctx === 'def') {
      set(center, '수비', '매치업 밀착', false, true, false);
      set(left, '스틸', '←', false, true, false);
      set(ul, '더블', '트랩', false, true, false);
      set(up, '블록', '↑', false, true, false);
    } else if (ctx === 'off-has') {
      // v4.0.0: 공격 가운데 버튼 = 개인기 (8방향 드래그 휠)
      set(center, '개인기', '드래그', false, false, false);
      set(left, '패스', '방향', false, false, false);
      set(ul, '픽', '롤/팝', false, false, false);
      set(up, '슛', '길게', false, false, false);
    } else if (ctx === 'off-ball') {
      set(center, '', '', true, false, true);
      set(left, '공 요청', '', false, false, false);
      set(ul, '—', '', true, false, false);
      set(up, '슛', '', false, false, false);
    } else if (ctx === 'ft') {
      set(center, '', '', true, false, true);
      set(left, '—', '', true, false, false);
      set(ul, '—', '', true, false, false);
      set(up, '자유투', '길게', false, false, false);
    } else if (ctx === 'inbound') {
      set(center, '', '', true, false, true);
      set(left, '인바운드', '', false, false, false);
      set(ul, '—', '', true, false, false);
      set(up, '—', '', true, false, false);
    } else {
      [center, left, ul, up].forEach(el => set(el, '', '', true, false, true));
    }
    const gear = $('#dribbleCfgBtn'); if (gear) gear.classList.toggle('hidden', ctx !== 'off-has');
  }

  // ── input routing (host vs guest) ──────────────────────────────────────
  function gPress(act, down) {
    const g = S.game; if (!g) return;
    if (S.friendRole === 'guest' && global.NBA2K_FRIEND) { global.NBA2K_FRIEND.guestPress(act, down); return; }
    if (g.replay) return;
    g.pressAction(act, down);
  }
  function gJoy(x, y) {
    const g = S.game; if (!g) return;
    if (S.friendRole === 'guest' && global.NBA2K_FRIEND) { global.NBA2K_FRIEND.guestJoy(x, y); return; }
    if (g.replay) return;
    g.setJoy(x, y);
  }

  // ── touch controls v3.1.0: 조이스틱(걷기/달리기) + 4버튼 클러스터 ──
  //   수비: 가운데=수비(누르면 밀착, 누른 채 왼쪽=스틸 / 왼쪽 위=더블팀 / 위=블록 스와이프) · 왼쪽=스틸 · 왼쪽 위=더블 · 위=블록
  //   공격: 가운데=비어 있음 · 왼쪽=패스(조이스틱 방향) · 왼쪽 위=픽 · 위=슛
  function setupTouch() {
    const coarse = ('ontouchstart' in window) || navigator.maxTouchPoints > 0 || (window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    S.touch = !!(coarse || window.innerWidth <= 820);
    const g = S.game; if (g) g.touchMode = S.touch;
    $('#touch').classList.toggle('on', S.touch);
    if (S.touch) $('#helpHint').innerHTML = '';
  }
  function initTouchOnce() {
    const joy = $('#joy'), knob = $('#joyKnob');
    let joyId = null, cx = 0, cy = 0, R = 48;
    const move = ev => {
      const dx = ev.clientX - cx, dy = ev.clientY - cy;
      const l = Math.hypot(dx, dy) || 1; const cl = Math.min(1, l / R);
      const nx = dx / l * cl, ny = dy / l * cl;
      gJoy(nx, ny);
      knob.style.transform = 'translate(' + (nx * R) + 'px,' + (ny * R) + 'px)';
    };
    if (joy) {
      joy.addEventListener('pointerdown', ev => {
        ev.preventDefault(); joyId = ev.pointerId; try { joy.setPointerCapture(joyId); } catch (e) { }
        const r = joy.getBoundingClientRect(); cx = r.left + r.width / 2; cy = r.top + r.height / 2; R = r.width * 0.34; move(ev); SFX.init();
      });
      joy.addEventListener('pointermove', ev => { if (joyId === ev.pointerId) { ev.preventDefault(); move(ev); } });
      const joyEnd = ev => { if (joyId === ev.pointerId) { joyId = null; gJoy(0, 0); knob.style.transform = 'translate(0,0)'; } };
      joy.addEventListener('pointerup', joyEnd); joy.addEventListener('pointercancel', joyEnd);
    }
    const ctxNow = () => { const g = S.game; return g ? g.context() : 'off-has'; };
    // 가운데 버튼 v4.0.0 — 수비: 누르고 밀착 + 스와이프(스틸/더블/블록) · 공격(볼 소유): 개인기 8방향 드래그 휠
    const center = $('#tbtns .b-center');
    const wheel = $('#dribbleWheel');
    let wheelDir = -1;
    function wheelOpen() {
      if (!wheel || !global.NBA2K_DRIBBLE) return;
      const g = S.game; const w = global.NBA2K_DRIBBLE.wheelOf();
      const stars = (g && g.ctrlP && g.ctrlP.stars) || 1;
      wheel.innerHTML = '<div class="dw-disc"></div>' + w.map((k, i) => {
        const sk = k ? global.NBA2K_DRIBBLE.skillByKey(k) : null;
        if (!sk) return '';
        const locked = stars < sk.minStars;
        const a = i * Math.PI / 4, R = 96; const x = Math.round(Math.sin(a) * R), y = Math.round(-Math.cos(a) * R);
        return '<div class="dw-slot' + (locked ? ' locked' : '') + '" data-dir="' + i + '" data-skill="' + sk.key + '" style="left:' + x + 'px;top:' + y + 'px"><b>' + esc(sk.name) + '</b><span>' + (locked ? ('🔒 ' + '★'.repeat(sk.minStars)) : sk.icon) + '</span></div>';
      }).join('') + '<div class="dw-hub">개인기<small>드래그 후 놓기</small></div>';
      const r = center.getBoundingClientRect();
      // 모바일에서 휠이 화면 밖으로 잘리지 않도록 중심을 안쪽으로 보정 (휠 반지름+슬롯 여백 ≈ 142px)
      const wx = clamp(r.left + r.width / 2, 142, Math.max(142, window.innerWidth - 142));
      const wy = clamp(r.top + r.height / 2, 142, Math.max(142, window.innerHeight - 142));
      wheel.style.left = Math.round(wx) + 'px'; wheel.style.top = Math.round(wy) + 'px';
      wheel.classList.remove('hidden'); wheel.classList.add('on');
      wheelDir = -1;
    }
    function wheelHighlight(dir) {
      if (!wheel) return;
      wheelDir = dir;
      wheel.querySelectorAll('.dw-slot').forEach(el => el.classList.toggle('on', Number(el.dataset.dir) === dir));
    }
    function wheelClose() { if (wheel) { wheel.classList.add('hidden'); wheel.classList.remove('on'); } wheelDir = -1; }
    function fireWheelSkill(dir) {
      const DD = global.NBA2K_DRIBBLE; const g = S.game; if (!DD || !g) return;
      const w = DD.wheelOf(); const sk = DD.skillByKey(w[dir]); if (!sk) return;
      const stars = (g.ctrlP && g.ctrlP.stars) || 1;
      if (stars < sk.minStars) { toastGlobal('🔒 ' + sk.name + ' — ' + ('★'.repeat(sk.minStars)) + ' 카드에서 해금됩니다 (현재 ' + ('★'.repeat(stars)) + ')'); SFX.bad(); return; }
      gPress('drib:' + sk.engine, true); gPress('drib:' + sk.engine, false);
    }
    if (center) {
      let cId = null, sx = 0, sy = 0, fired = {}, holding = false, mode = null;
      const flash = cls => { center.classList.add(cls); setTimeout(() => center.classList.remove(cls), 240); };
      const endHold = () => { if (holding) { holding = false; gPress('defend', false); } };
      center.addEventListener('pointerdown', ev => {
        ev.preventDefault(); SFX.init();
        const ctx = ctxNow();
        if (ctx === 'off-has') {
          cId = ev.pointerId; mode = 'wheel'; try { center.setPointerCapture(cId); } catch (e) { }
          sx = ev.clientX; sy = ev.clientY; holding = false; center.classList.add('down'); wheelOpen();
          return;
        }
        if (ctx !== 'def') return; // off-ball · 자유투 · 인바운드에서는 비어 있음
        cId = ev.pointerId; mode = 'def'; try { center.setPointerCapture(cId); } catch (e) { }
        sx = ev.clientX; sy = ev.clientY; fired = {}; holding = true;
        center.classList.add('down');
        gPress('defend', true);
      });
      center.addEventListener('pointermove', ev => {
        if (cId !== ev.pointerId) return;
        if (mode === 'wheel') {
          ev.preventDefault();
          const dx = ev.clientX - sx, dy = ev.clientY - sy;
          const dir = (global.NBA2K_DRIBBLE && global.NBA2K_DRIBBLE.dirOfVector) ? global.NBA2K_DRIBBLE.dirOfVector(dx, dy) : -1;
          if (dir !== wheelDir) wheelHighlight(dir);
          return;
        }
        if (!holding) return;
        ev.preventDefault();
        const dx = ev.clientX - sx, dy = ev.clientY - sy;
        if (Math.hypot(dx, dy) < 12) { fired = {}; return; }
        if (dx < -14 && dy < -14 && !fired.ul) { fired.ul = 1; flash('sw-ul'); gPress('double', true); gPress('double', false); }
        else if (dy < -26 && Math.abs(dy) >= Math.abs(dx) && !fired.up) { fired.up = 1; flash('sw-up'); gPress('jnb', true); gPress('jnb', false); }
        else if (dx < -22 && Math.abs(dx) > Math.abs(dy) && !fired.left) { fired.left = 1; flash('sw-left'); gPress('steal', true); gPress('steal', false); }
      });
      const cUp = ev => {
        if (ev && ev.pointerId !== undefined && cId !== null && ev.pointerId !== cId) return;
        if (mode === 'wheel') {
          const dir = wheelDir; center.classList.remove('down');
          cId = null; mode = null; wheelClose();
          if (dir >= 0) fireWheelSkill(dir);
          return;
        }
        if (!holding && cId === null) return;
        cId = null; mode = null; center.classList.remove('down'); endHold();
      };
      center.addEventListener('pointerup', cUp); center.addEventListener('pointercancel', cUp);
    }
    // 개인기 설정 톱니바퀴 (가운데 개인기 버튼 옆)
    const cfgBtn = $('#dribbleCfgBtn');
    if (cfgBtn) cfgBtn.addEventListener('pointerdown', ev => { ev.preventDefault(); ev.stopPropagation(); SFX.init(); SFX.ui(); if (global.NBA2K_DRIBBLE) global.NBA2K_DRIBBLE.settingsModal(); });
    // 왼쪽 / 왼쪽 위 / 위 버튼 (개별 터치)
    const bindBtn = (sel, onDown, onUp) => {
      const b = $(sel); if (!b) return;
      let down = false;
      const dn = ev => { ev.preventDefault(); SFX.init(); if (b.classList.contains('off') || b.classList.contains('empty')) return; down = true; b.classList.add('down'); onDown(b); };
      const upF = ev => { if (!down) return; ev.preventDefault(); down = false; b.classList.remove('down'); if (onUp) onUp(b); };
      b.addEventListener('pointerdown', dn); b.addEventListener('pointerup', upF); b.addEventListener('pointercancel', upF); b.addEventListener('pointerleave', upF);
    };
    bindBtn('#tbtns .b-left', () => {
      const ctx = ctxNow();
      if (ctx === 'def') { gPress('steal', true); gPress('steal', false); }
      else if (ctx === 'off-has' || ctx === 'off-ball' || ctx === 'inbound') { gPress('pass', true); gPress('pass', false); }
    });
    let ulHold = null;
    bindBtn('#tbtns .b-upleft', () => {
      const ctx = ctxNow();
      // v4.1.0: 수비 더블 — 누르고 있는 동안 두 수비수가 트랩 유지, 떼면 헬프 수비수 즉시 복귀
      if (ctx === 'def') { ulHold = 'double'; gPress('double', true); }
      else if (ctx === 'off-has') { gPress('pnr', true); gPress('pnr', false); }
    }, () => {
      if (ulHold === 'double') gPress('double', false);
      ulHold = null;
    });
    // 슛 버튼 v4.0.0 — 드래그 없이 누르면 점프슛 · 위로 드래그 플로터 · 오른쪽 덩크 · 왼쪽 훅슛 · 아래 레이업
    const upBtn = $('#tbtns .b-up');
    const shotAim = $('#shotAim');
    function shotAimSet(intent) {
      if (!shotAim) return;
      shotAim.querySelectorAll('[data-sa]').forEach(el => el.classList.toggle('on', el.dataset.sa === intent));
      shotAim.dataset.intent = intent;
    }
    function shotAimShow() {
      if (!shotAim || !upBtn) return;
      const r = upBtn.getBoundingClientRect();
      // 화면 오른쪽 끝에서 '→ 덩크' 배지가 잘리지 않도록 가로 위치를 안쪽으로 보정
      const cx = clamp(r.left + r.width / 2, 112, window.innerWidth - 112);
      const cy = Math.max(140, r.top + r.height / 2);
      shotAim.style.left = Math.round(cx) + 'px';
      shotAim.style.top = Math.round(cy) + 'px';
      shotAim.classList.remove('hidden'); shotAimSet('jumpshot');
    }
    function shotAimHide() { if (shotAim) shotAim.classList.add('hidden'); }
    if (upBtn) {
      let sDown = false, sx = 0, sy = 0, sIntent = null, sPid = null;
      const ST = 20; // 드래그 임계 거리(px)
      upBtn.addEventListener('pointerdown', ev => {
        ev.preventDefault(); SFX.init();
        if (upBtn.classList.contains('off') || upBtn.classList.contains('empty')) return;
        sDown = true; upBtn.classList.add('down'); sPid = ev.pointerId; try { upBtn.setPointerCapture(sPid); } catch (e) { }
        const ctx = ctxNow();
        if (ctx === 'def') { gPress('jnb', true); gPress('jnb', false); return; }
        if (ctx === 'off-has') {
          sx = ev.clientX; sy = ev.clientY; sIntent = 'jumpshot'; shotAimShow();
          gPress('shoot', true);
        } else if (ctx === 'ft' || ctx === 'off-ball') gPress('shoot', true);
        else if (ctx === 'inbound') { gPress('shoot', true); gPress('shoot', false); }
      });
      upBtn.addEventListener('pointermove', ev => {
        if (!sDown || sPid !== ev.pointerId) return;
        if (ctxNow() !== 'off-has') return;
        ev.preventDefault();
        const dx = ev.clientX - sx, dy = ev.clientY - sy;
        let nt = 'jumpshot';
        if (Math.hypot(dx, dy) >= ST) {
          if (Math.abs(dy) >= Math.abs(dx)) nt = dy < 0 ? 'floater' : 'layup';
          else nt = dx > 0 ? 'dunk' : 'hook';
        }
        if (nt !== sIntent) { sIntent = nt; shotAimSet(nt); gPress('shotintent:' + nt, true); }
      });
      const sUp = ev => {
        if (!sDown) return;
        if (ev && ev.pointerId !== undefined && sPid !== null && ev.pointerId !== sPid) return;
        sDown = false; upBtn.classList.remove('down'); sPid = null;
        const ctx = ctxNow(); shotAimHide();
        if (ctx === 'def') { sIntent = null; return; }
        if (ctx === 'off-has' || ctx === 'ft' || ctx === 'off-ball') gPress('shoot', false);
        sIntent = null;
      };
      upBtn.addEventListener('pointerup', sUp); upBtn.addEventListener('pointercancel', sUp);
    }
  }

  function bindStaticOnce() {
    $$('#wnav .wtab').forEach(b => b.addEventListener('click', () => { SFX.init(); SFX.ui(); setView(b.dataset.view); }));
    const wc = $('#wonChip'); if (wc) wc.addEventListener('click', () => { SFX.ui(); setView('shop'); });
    const ptb = $('#pauseTacBtn'); if (ptb) ptb.addEventListener('click', () => { SFX.ui(); if (global.NBA2K_TACTICS) global.NBA2K_TACTICS.open(() => { if (S.gameCfg) S.gameCfg.tactics = global.NBA2K_CARD ? global.NBA2K_CARD.tacticsOf(cardState()) : S.gameCfg.tactics; if (S.game) { const t = S.gameCfg.tactics; if (t) S.game.tactics = { off: t.off, def: t.def }; } }); });
    const afb = $('#autoFinishBtn'), afb2 = $('#autoFinishBtn2');
    const doAuto = () => { if (S.game && S.game.paused) { S.game.paused = false; $('#pause').classList.remove('on'); } convertToAutoFinish(); };
    if (afb) afb.addEventListener('click', () => { SFX.ui(); doAuto(); });
    if (afb2) afb2.addEventListener('click', () => { SFX.ui(); doAuto(); });
    $('#brandHome').addEventListener('click', () => { if (!S.game) setView('home'); });
    const mailTop = $('#mailTopBtn'); if (mailTop) mailTop.addEventListener('click', () => { SFX.init(); SFX.ui(); setView('mailbox'); });
    const pauseDrib = $('#pauseDribbleBtn'); if (pauseDrib) pauseDrib.addEventListener('click', () => { SFX.ui(); if (global.NBA2K_DRIBBLE) global.NBA2K_DRIBBLE.settingsModal(); });
    $('#muteBtn').addEventListener('click', () => { SFX.init(); toggleMute(); SFX.ui(); });
    $('#soundBtn').addEventListener('click', toggleMute);
    $('#pauseBtn').addEventListener('click', () => { if (S.game && !S.game.replay) S.game.togglePause(); });
    $('#resumeBtn').addEventListener('click', () => { if (S.game && S.game.paused) { S.game.paused = false; $('#pause').classList.remove('on'); SFX.ui(); } });
    $('#quitGameBtn').addEventListener('click', () => {
      if (S.game) S.game.paused = false; $('#pause').classList.remove('on');
      if (S.friendRole && global.NBA2K_FRIEND) {
        if (global.NBA2K_FRIEND.leaveFromGame) { try { global.NBA2K_FRIEND.leaveFromGame(); } catch (e) { } }
        S.friendRole = null;
      }
      quitGame();
    });
    window.addEventListener('resize', () => { updateOrientationHint(); if (S.r3d) S.r3d.resize(); });
    window.addEventListener('orientationchange', () => { setTimeout(() => { updateOrientationHint(); if (S.r3d) S.r3d.resize(); }, 120); });
    const rs = $('#rhSkip'); if (rs) rs.addEventListener('click', () => { S.portraitOk = true; updateOrientationHint(); if (S.r3d) S.r3d.resize(); SFX.ui(); });
    $('#camBtn').addEventListener('click', () => {
      if (!S.r3d) return;
      const m = S.r3d.toggleCamera();
      $('#camBtn').textContent = camLabel(m);
      SFX.ui();
    });
    const gq = $('#gfxSeg'); if (gq) {
      const R3 = global.NBA2K_R3D; const paint = () => { const cur = R3 && R3.gfxSetting ? R3.gfxSetting() : 'auto'; $$('#gfxSeg button').forEach(b => b.classList.toggle('on', b.dataset.g === cur)); }; paint();
      $$('#gfxSeg button').forEach(b => b.addEventListener('click', () => {
        try { localStorage.setItem('nba2k27w_gfx', b.dataset.g); } catch (e) { } paint(); SFX.ui();
        if (S.r3d && S.game) { const g = S.game, mode = S.r3d.cameraMode; try { S.r3d.dispose(); } catch (e) { } const hold = g.friendMode; g.friendMode = true; S.r3d = new R3.R3D(g, $('#glCanvas')); g.friendMode = hold; S.r3d.cameraMode = mode; }
      }));
    }
    $('#guideBtn').addEventListener('click', () => { SFX.ui(); if (global.NBA2K_GUIDE) global.NBA2K_GUIDE.open(); });
    $('#infoBtn').addEventListener('click', () => { SFX.ui(); if (global.NBA2K_UPDATE) global.NBA2K_UPDATE.openPatchNotes(); });
    document.addEventListener('keydown', e => {
      if (e.code === 'Escape' && $('#modalRoot').classList.contains('on') && modalDismissable) { closeModal(true); }
    });
    window.addEventListener('keydown', e => {
      if (S.friendRole !== 'guest' || !S.game || e.repeat) return;
      const act = S.game.mapKey(e.code); if (!act) return;
      e.preventDefault(); gPress(act, true);
    }, { passive: false });
    window.addEventListener('keyup', e => {
      if (S.friendRole !== 'guest' || !S.game) return;
      const act = S.game.mapKey(e.code); if (!act) return;
      e.preventDefault(); gPress(act, false);
    }, { passive: false });
  }

  // ── in-game events → toasts/banners + league/friend capture ─────────────
  let toastN = 0;
  function addToast(text, kind) {
    const box = $('#toasts'); if (!box) return;
    const el = document.createElement('div');
    el.className = 'toast ' + (kind || ''); el.textContent = text;
    box.appendChild(el);
    const mx = window.innerHeight < 540 ? 2 : 4; while (box.children.length > mx) box.removeChild(box.firstChild);
    setTimeout(() => { if (el.parentNode === box) box.removeChild(el); }, 2600);
  }
  function showBanner(big, small, cls, ms) {
    const b = $('#banner'); if (!b) return;
    b.querySelector('.b1').textContent = big; b.querySelector('.b2').textContent = small || '';
    b.className = 'on ' + (cls || '');
    clearTimeout(S.bannerTimer);
    S.bannerTimer = setTimeout(() => { b.className = cls || ''; }, ms || 1200);
  }
  const TO_NAME = { shoot: '슈팅', finish: '피니싱', play: '플레이메이킹', def: '수비', reb: '리바운드' };
  function onGameEvent(ev) {
    if (!ev) return;
    const g = S.game; const cfg = S.gameCfg;
    // ── capture for league quarter scores + friend match highlights ──
    try {
      if (ev.type === 'quarter' && g) S.liveQ.push({ home: ev.score.home, away: ev.score.away });
      if (cfg && cfg.friend && g) {
        if (ev.type === 'made') S.liveHl.push({ k: 'made', side: ev.side, name: ev.name, pts: ev.pts, st: ev.shotType, green: !!ev.green, foul: !!ev.foul, q: g.quarter, c: Math.max(0, g.clock), sc: { home: ev.score.home, away: ev.score.away } });
        else if (ev.type === 'block') S.liveHl.push({ k: 'block', side: null, name: ev.name, q: g.quarter, c: Math.max(0, g.clock), sc: { home: g.score.home, away: g.score.away } });
        else if (ev.type === 'steal') S.liveHl.push({ k: 'steal', side: ev.side, name: ev.name, q: g.quarter, c: Math.max(0, g.clock), sc: { home: g.score.home, away: g.score.away } });
      }
    } catch (e) { }
    switch (ev.type) {
      case 'toast': addToast(ev.text, ev.kind); break;
      case 'green': if (ev.side !== 'away') addToast('🟢 완벽한 릴리스! ' + ev.name, 'good'); if (S.r3d) S.r3d.cheer('green', ev); break;
      case 'made': {
        const home = ev.side === 'home';
        const what = ev.shotType === 'dunk' ? '덩크' : ev.shotType === 'three' ? '3점슛' : ev.shotType === 'layup' ? '레이업' : ev.shotType === 'floater' ? '플로터' : '점프슛';
        showBanner('+' + ev.pts + ' ' + what + (ev.foul ? ' · 앤드원!' : ''), ev.name + (ev.green ? ' · GREEN' : ''), ev.green ? 'green' : home ? '' : 'warn', 1100);
        flashScore(ev.side);
        if (S.r3d) { S.r3d.emitFx(ev.shotType === 'dunk' ? 'dunk' : 'shot'); S.r3d.cheer('made', ev); }
        if (ev.shotType === 'dunk' && g && !g.replay) g.freeze = 0.05;
        break;
      }
      case 'block': addToast('🚫 블록! ' + ev.name, 'good'); if (S.r3d) { S.r3d.punch(0.8); S.r3d.cheer('block', ev); } break;
      case 'steal': addToast('🤝 스틸! ' + ev.name, 'good'); if (S.r3d) S.r3d.cheer('steal', ev); break;
      case 'rebound': break;
      case 'foul': addToast('🔔 파울 — ' + ev.name + ' (' + ev.fouls + '번째)', 'warn'); break;
      case 'violation': showBanner(ev.text, '', 'bad', 1300); addToast(ev.text, 'warn'); break;
      case 'takeover': showBanner('🔥 테이크오버!', TO_NAME[ev.kind] + ' 발동 — 팀 전체 능력치 상승 22초', 'green', 1800); if (S.r3d) S.r3d.cheer('takeover', ev); break;
      case 'quarter': showBanner(ev.quarter <= (ev.qCount || 4) ? ev.quarter + '쿼터 시작' : '연장 ' + (ev.quarter - (ev.qCount || 4)) + ' 시작', '점수 ' + ev.score.home + ' : ' + ev.score.away, 'warn', 1500); break;
      case 'move': addToast(ev.text, 'good'); break;
      case 'ankle': addToast('🌀 ' + ev.name + ' — ' + ev.skill + '(으)로 ' + ev.defender + ' 앵클 브레이커!', 'good'); if (S.r3d) S.r3d.punch && S.r3d.punch(0.35); break;
      case 'paintWarn': addToast('⚠ 3초! 페인트존을 벗어나세요', 'warn'); break;
      case 'sub': addToast(ev.text, 'info'); break;
      case 'ft': if (ev.made) addToast('자유투 성공' + (ev.green ? ' (그린!)' : '') + (ev.left > 0 ? ' · ' + ev.left + '개 남음' : ''), ''); else addToast('자유투 실패' + (ev.left > 0 ? ' · ' + ev.left + '개 남음' : ''), 'warn'); break;
      case 'loose': break;
    }
  }
  function flashScore(side) {
    const el = $(side === 'home' ? '#sbScH' : '#sbScA'); if (!el) return;
    try { el.animate([{ transform: 'scale(1)', color: '#fff' }, { transform: 'scale(1.35)', color: '#ffd166' }, { transform: 'scale(1)', color: '#fff' }], { duration: 450, easing: 'ease-out' }); } catch (e) { }
  }
  function flashScreen(a) {
    const el = $('#flashOverlay'); if (!el) return;
    el.style.transition = 'none'; el.style.opacity = String(a === undefined ? 0.25 : a);
    requestAnimationFrame(() => { el.style.transition = 'opacity .38s ease-out'; el.style.opacity = '0'; });
  }

  // ── quarter score calculation from captured quarter events ─────────────
  function calcQuarters(res, cfg) {
    const home = [], away = [];
    const cuts = S.liveQ || []; let ph = 0, pa = 0;
    for (const c of cuts) { home.push(Math.max(0, c.home - ph)); away.push(Math.max(0, c.away - pa)); ph = c.home; pa = c.away; }
    home.push(Math.max(0, res.score.home - ph)); away.push(Math.max(0, res.score.away - pa));
    // stripes with zero only if nothing captured at all → split into 4
    if (!cuts.length) {
      const h = res.score.home, a = res.score.away, hs = [], as = [];
      for (let i = 0; i < 4; i++) { const hi = Math.round(h * (i + 1) / 4) - Math.round(h * i / 4); const ai = Math.round(a * (i + 1) / 4) - Math.round(a * i / 4); hs.push(hi); as.push(ai); }
      return { home: hs, away: as };
    }
    return { home, away };
  }

  // ── end of game ────────────────────────────────────────────────────────
  function onGameEnd(res, cfg) {
    SFX.good();
    if (S._noEnd) return;
    try { res.quarterScores = calcQuarters(res, cfg); } catch (e) { res.quarterScores = null; }
    try {
      if (cfg.friend && S.friendRole === 'host' && global.NBA2K_FREC) global.NBA2K_FREC.addFromResult('host', res, cfg, S.liveHl);
      if (cfg.friend && S.friendRole === 'host' && global.NBA2K_PROGRESS) {
        // v3.1.1: 친구와 매치도 업적 카운터(직접 플레이 누적 득점 · 한 선수 최다 득점 · 친구와 매치)에 집계
        try { global.NBA2K_PROGRESS.recordManualGame(res.score.home, res.box && res.box.home); global.NBA2K_PROGRESS.onFriendGame(); } catch (e) { }
      }
      if (cfg.mode === 'league' && global.NBA2K_LEAGUE && global.NBA2K_LEAGUE.onDirectEnd) global.NBA2K_LEAGUE.onDirectEnd(res, cfg);
      if (cfg.friend && S.friendRole === 'host' && global.NBA2K_FRIEND) global.NBA2K_FRIEND.hostGameEnded(res);
    } catch (e) { console.warn('onGameEnd', e); }
    const rw = computeReward(res, cfg);
    try { awardReward(rw); } catch (e) { }
    showResultModal(res, cfg, rw);
  }
  function awardReward(rw) {
    if (!rw || !rw.won) return 0;
    const bal = global.NBA2K_CARD ? global.NBA2K_CARD.addWon(rw.won) : 0;
    renderTop();
    return bal;
  }
  function showResultModal(res, cfg, rw) {
    const win = res.winner === 'home';
    const title = (win ? '🏆 승리!' : '경기 종료') + ' — ' + res.score.home + ' : ' + res.score.away;
    const body = `
      <div class="reward-row">
        ${rw.extra.map(x => `<div class="reward"><b>${esc(x.v)}</b><span>${esc(x.k)}</span></div>`).join('')}
      </div>
      ${rw.note ? `<p class="small muted" style="margin:-4px 0 12px">${esc(rw.note)}</p>` : ''}
      ${boxHtml(res, cfg)}`;
    const footer = `<button class="btn" data-act="back" type="button">돌아가기</button>`;
    modal(title, body, footer, () => { onResultBack(cfg); });
    const root = $('#modalRoot');
    const bk = root.querySelector('[data-act="back"]');
    if (bk) bk.addEventListener('click', () => { closeModal(); onResultBack(cfg); });
    if (global.NBA2K_PLAYER) global.NBA2K_PLAYER.bind(root, () => { try { showResultModal(res, cfg, rw); } catch (e) { } });
  }
  function onResultBack(cfg) {
    if (cfg.friend && global.NBA2K_FRIEND) { const r = global.NBA2K_FRIEND.leaveFromGame(); if (r === 'handled') return; }
    quitGame();
  }
  function pctStr(m, a) { return a > 0 ? Math.round(m / a * 100) + '%' : '—'; }
  function boxHtml(res, cfg) {
    const hn = (res.home && res.home.name) || (cfg && cfg.home && cfg.home.name) || '홈';
    const an = (res.away && res.away.name) || (cfg && cfg.away && cfg.away.name) || '원정';
    const hc = (res.home && res.home.colors) || (cfg && cfg.home && cfg.home.colors) || { c1: '#e8873a' };
    const ac = (res.away && res.away.colors) || (cfg && cfg.away && cfg.away.colors) || { c1: '#4ea1ff' };
    const ha = (res.home && res.home.abbr) || (cfg && cfg.home && cfg.home.abbr) || '';
    const aa = (res.away && res.away.abbr) || (cfg && cfg.away && cfg.away.abbr) || '';
    const pcell = (p, abbr) => (global.NBA2K_PLAYER && abbr) ? `<button type="button" class="pl-link" data-pd-team="${esc(abbr)}" data-pd-name="${esc(p.name)}" data-pd-pos="${esc(p.pos || '')}">${esc(p.name)}</button> <small class="muted">${esc(p.pos)}</small>` : `${esc(p.name)} <small class="muted">${p.pos}</small>`;
    const team = (list, tot, name, colors, score, abbr) => `
      <div class="bs-team">
        <div class="h"><span class="bar" style="background:${colors.c1}"></span><b>${esc(name)}</b><span class="badge">${tot.fgm}/${tot.fga} FG (${pctStr(tot.fgm, tot.fga)}) · ${tot.tpm}/${tot.tpa} 3P · ${tot.ftm}/${tot.fta} FT</span><span class="ts">${score}</span></div>
        <div class="table-wrap"><table class="tbl"><thead><tr><th>선수</th><th class="num">PTS</th><th class="num">REB</th><th class="num">AST</th><th class="num">STL</th><th class="num">BLK</th><th class="num">FG</th><th class="num">3P</th><th class="num">TO</th><th class="num">PF</th></tr></thead>
        <tbody>${list.map(p => `<tr><td>${pcell(p, abbr)}</td><td class="num"><b>${p.pts}</b></td><td class="num">${p.reb}</td><td class="num">${p.ast}</td><td class="num">${p.stl}</td><td class="num">${p.blk}</td><td class="num">${p.fgm}/${p.fga}</td><td class="num">${p.tpm}/${p.tpa}</td><td class="num">${p.tov}</td><td class="num">${p.pf}</td></tr>`).join('')}</tbody></table></div>
      </div>`;
    return team(res.box.home, res.box.homeTot, hn, hc, res.score.home, ha)
      + team(res.box.away, res.box.awayTot, an, ac, res.score.away, aa);
  }
  // v3.1.0: 원(₩) 보상 — 리그 직접플레이 쿼터당 100원, 친구 매치 쿼터당 100원 (리그 자동 진행 10원/경기는 league.js)
  function computeReward(res, cfg) {
    const win = res.winner === 'home';
    const extra = [{ k: '결과', v: win ? '승리' : '패배' }];
    const notes = [];
    let won = 0;
    if (cfg && cfg.mode === 'league' && cfg.leagueCtx) {
      const q = Math.min(4, Math.max(1, Math.round(res.quarter || 1)));
      won = q * 100;
      extra.push({ k: '원 보상 · 쿼터당 100원 (' + q + '쿼터)', v: '+' + won + '원' });
      notes.push(cfg.leagueCtx.label + ' · 직접플레이(승패만 리그 순위 반영, 개인 스탯 미집계)');
    } else if (cfg && cfg.friend) {
      const qc = cfg.quarters || 4; const q = Math.min(qc, Math.max(1, Math.round(res.quarter || 1)));
      won = q * 100;
      extra.push({ k: '원 보상 · 쿼터당 100원 (' + q + '쿼터)', v: '+' + won + '원' });
      notes.push('친구 대전 기록이 저장되었습니다');
    }
    return { vc: 0, won, extra, note: notes.join(' · ') };
  }

  // ── v3.1.0: 직접플레이 도중 → 자동 진행 전환 ─────────────────────────────
  //  이미 진행한 쿼터는 직접플레이 보상(쿼터당 100원)으로 지급, 남은 쿼터는 현재 점수·스코어링 페이스·팀 능력치 기반 승률로 자동 마무리.
  //  경기 결과는 승패만 리그에 반영(개인 스탯 누적 없음)되고 잔여 쿼터에 대한 추가 보상은 없습니다.
  function simulateAutoRemaining(g, cfg) {
    const qLen = g.qLen || 120;
    const qCount = g.qCount || 4;
    const elapsed = (g.quarter - 1) + (1 - clamp(g.clock / qLen, 0, 1));
    const playedQ = clamp(Math.floor(elapsed + 1e-6), 0, qCount);
    const rem = Math.max(0, qCount - elapsed);
    const prior = 16; // 쿼터당 평균 기대 득점(2분 쿼터 기준)
    const rateH = (g.score.home + prior) / (elapsed + 1), rateA = (g.score.away + prior) / (elapsed + 1);
    const ovrH = (cfg.home && cfg.home.ovr) || 60, ovrA = (cfg.away && cfg.away.ovr) || 60;
    const ovrDiff = (ovrH - ovrA) * 0.05;
    const noise = Math.sqrt(Math.max(0.2, rem)) * 6.5;
    let addH = Math.max(0, Math.round(rem * (rateH + ovrDiff) + (Math.random() - 0.5) * noise));
    let addA = Math.max(0, Math.round(rem * (rateA - ovrDiff) + (Math.random() - 0.5) * noise));
    let hs = g.score.home + addH, as = g.score.away + addA;
    if (hs === as) { if (Math.random() < 0.5 + ovrDiff * 0.1) hs += 2; else as += 2; }
    return { score: { home: hs, away: as }, winner: hs > as ? 'home' : 'away', quarter: qCount, playedQ, simulated: true };
  }
  function convertToAutoFinish() {
    const g = S.game, cfg = S.gameCfg; if (!g || !cfg) return;
    if (!(cfg.mode === 'league' && cfg.leagueCtx && !cfg.friend) || S.friendRole) { toastGlobal('리그 직접플레이 경기에서만 자동 진행으로 전환할 수 있습니다'); return; }
    const sim = simulateAutoRemaining(g, cfg);
    // v3.5.0: 지금까지의 엔진 박스스코어를 시리즈 MVP 산정용 버퍼로 넘긴다 (리그 개인 순위엔 미집계)
    try { if (g && typeof g.boxScore === 'function') sim.box = g.boxScore(); } catch (e) { }
    const playedQ = sim.playedQ; const won = playedQ * 100;
    S._noEnd = true;
    try { g.paused = false; g.state = 'over'; } catch (e) { }
    try { if (global.NBA2K_LEAGUE && global.NBA2K_LEAGUE.finishDirectAsAuto) global.NBA2K_LEAGUE.finishDirectAsAuto(sim, cfg, playedQ); } catch (e) { console.warn('finishDirectAsAuto', e); }
    if (won > 0 && global.NBA2K_CARD) global.NBA2K_CARD.addWon(won);
    try { if (global.NBA2K_PROGRESS) global.NBA2K_PROGRESS.addDirectPoints(Math.round(g.score.home || 0)); } catch (e) { }
    S._noEnd = false;
    try { SFX.good(); } catch (e) { }
    quitGame();
    const win = sim.score.home > sim.score.away;
    toastGlobal('⏩ 자동 진행으로 전환 — 최종 ' + sim.score.home + ' : ' + sim.score.away + (win ? ' 승리' : ' 패배') + (won ? ' · 직접 플레이 ' + playedQ + '쿼터 보상 +' + won + '원' : '') + ' (남은 쿼터 자동 시뮬레이션 · 승패만 반영)');
  }

  // ── contest (coming soon) ───────────────────────────────────────────────
  function renderContest() {
    const el = $('#view-contest'); if (!el) return;
    el.innerHTML = `
      <div class="contest-wrap">
        <div class="contest-soon">
          <div class="cs-glow"></div>
          <div class="cs-ico">🎮</div>
          <div class="cs-kick">CONTEST</div>
          <h1>콘테스트</h1>
          <div class="cs-badge">COMING SOON</div>
          <p>새로운 콘테스트를 준비하고 있습니다.<br>곧 이곳에서 만나요!</p>
        </div>
      </div>`;
  }

  // ── v3.4.0: 카드 개봉(뽑기) 연출 등급 — 0 일반(~54) · 1 레어(55~64) · 2 엘리트(65~74) · 3 슈퍼스타/올스타(75+ 또는 allstar) ──
  function revealTierOf(card) {
    if (!card) return 0;
    const ovr = Math.round(Number(card.ovr) || 0);
    if (card.season === 'allstar' || ovr >= 75) return 3;
    if (ovr >= 65) return 2;
    if (ovr >= 55) return 1;
    return 0;
  }
  const REVEAL_TIER_NAME = ['일반', '레어', '엘리트', '슈퍼스타'];
  const REVEAL_TIER_COLOR = ['#8fb8e8', '#5fe0c2', '#c79bff', '#ffd76a'];
  // 방사형 스파크/컨페티 파티클 — CSS 변수(--a 각도, --d 거리, --c 색, --s 크기)로 GPU transform 만 사용
  function revealSparksHtml(n, colors) {
    const cs = colors && colors.length ? colors : ['#ffffff', '#ffe08a', '#8fd8ff'];
    let out = '';
    for (let i = 0; i < n; i++) {
      const a = Math.round(i * 360 / n + ((i * 37) % 23) - 11);
      const d = 78 + ((i * 53) % 132);
      const c = cs[i % cs.length];
      const s = 0.65 + ((i * 29) % 5) * 0.16;
      const k = i % 6;
      out += `<i style="--a:${a}deg;--d:${d}px;--c:${c};--s:${s.toFixed(2)};--k:${k}"></i>`;
    }
    return out;
  }

  // ── public API ─────────────────────────────────────────────────────────
  const APP = global.NBA2K_APP = {
    S, K, D, SFX, APP_VERSION, portraitCss, faceOnUrl, faceHtml, load, save, fmt, esc, rnd, pick, clamp, $, $$,
    setView, renderTop, toastGlobal, modal, closeModal, startGame, quitGame, toGameTeam, leagueEngineTeam, boxHtml, showResultModal, computeReward, awardReward,
    convertToAutoFinish, simulateAutoRemaining,
    myGameTeam, myTeamAbbr, lookOverride,
    revealTierOf, REVEAL_TIER_NAME, REVEAL_TIER_COLOR, revealSparksHtml,
    isModalOpen: () => $('#modalRoot').classList.contains('on'),
    updateOrientationHint, tryLockLandscape, updateMailBadge, updateAchBadge, updateHomeBadge, syncBgm, toggleMute, routeAfterAuth, hideGate, renderContest,
    openDribbleSettings: () => { if (global.NBA2K_DRIBBLE) global.NBA2K_DRIBBLE.settingsModal(); },
    modes: {}, onGameEvent, gPress, gJoy, flashScreen
  };
  APP.modes.contest = renderContest;

  function initOverlayRefs() {
    const sm = $('#shotMeter');
    if (sm) { sm._zone = sm.querySelector('.sm-zone'); sm._fill = sm.querySelector('.sm-fill'); sm._mark = sm.querySelector('.sm-mark'); sm._lbl = sm.querySelector('.sm-lbl'); sm._winlbl = sm.querySelector('.sm-winlbl'); }
    const ft = $('#ftMeter');
    if (ft) { ft._zone = ft.querySelector('.sm-zone'); ft._fill = ft.querySelector('.sm-fill'); ft._mark = ft.querySelector('.sm-mark'); ft._lbl = ft.querySelector('.ft-lbl'); }
  }
  function loadAll() {
    S.muted = !!load(K.muted, false);
    S.nick = load(K.nick, '') || '';
    S.faces = load(K.faces, {}) || {};
    S.looks = load(K.looks, {}) || {};
    SFX.muted = S.muted; SFX.setMuted(S.muted);
    if (global.NBA2K_BGM) global.NBA2K_BGM.setMuted(S.muted);
  }
  function boot() {
    loadAll();
    bindStaticOnce();
    initTouchOnce();
    initOverlayRefs();
    if (global.NBA2K_ACCT) {
      try {
        global.NBA2K_ACCT.init();
        // 로그아웃 등으로 세션이 사라지면 즉시 로그인 게이트로 되돌린다
        global.NBA2K_ACCT.setAuthHook(me => { if (!me && global.NBA2K_GATE) global.NBA2K_GATE.route(null); });
      } catch (e) { console.warn('acct', e); }
    }
    renderTop();
    routeAfterAuth();
    if (global.NBA2K_UPDATE) global.NBA2K_UPDATE.init();
    // v4.0.0: iOS/모바일 자동재생 정책 — 첫 사용자 터치에 BGM 안전 재생
    const unlockBgm = () => { try { if (global.NBA2K_BGM) global.NBA2K_BGM.unlock(); } catch (e) { } };
    ['pointerdown', 'touchstart', 'keydown'].forEach(ev => window.addEventListener(ev, unlockBgm, { passive: true }));
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})(window);
