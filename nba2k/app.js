/* NBA 2K27 Web v3.0.0 — app.js : shell (게이트 · 5개 탭), game start/HUD, 3D overlay, touch controls, event capture */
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
    muted: false, view: 'myteam', nick: '',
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
  function leagueEngineTeam(abbr) {
    const t = D.TEAM_BY_ABBR[abbr]; if (!t) return null;
    const CARD = global.NBA2K_CARD; const cards = CARD.aiRoster(abbr);
    const players = cards.map((c, i) => CARD.enginePlayer(c, c.pos, i));
    const ovr = Math.round(players.slice(0, 5).reduce((s, p) => s + p.ovr, 0) / 5);
    return { abbr: t.abbr, name: t.city + ' ' + t.name, colors: { c1: t.c1, c2: t.c2 }, ovr, players };
  }

  // ── top bar ─────────────────────────────────────────────────────────────
  function renderTop() {
    const mb = $('#muteBtn'); if (mb) mb.textContent = S.muted ? '🔇' : '🔊';
    const sb = $('#soundBtn'); if (sb) sb.textContent = S.muted ? '🔇' : '🔊';
    $$('#wnav .wtab').forEach(b => b.classList.toggle('on', b.dataset.view === S.view));
    updateMailBadge();
  }
  function updateMailBadge() {
    const el = $('#mailBadge'); if (!el) return;
    const st = cardState(); const n = st ? (global.NBA2K_CARD ? global.NBA2K_CARD.unclaimed(st).length : 0) : 0;
    el.textContent = String(n); el.classList.toggle('hidden', n <= 0);
  }
  function toggleMute() { S.muted = !S.muted; SFX.setMuted(S.muted); save(K.muted, S.muted); renderTop(); }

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

  // ── routing: 5 windows ──
  const VIEWS = ['myteam', 'league', 'friend', 'contest', 'mailbox'];
  function renderers() {
    return {
      myteam: () => APP.modes.myteam && APP.modes.myteam(),
      league: () => APP.modes.league && APP.modes.league(),
      friend: () => APP.modes.friend && APP.modes.friend(),
      contest: () => APP.modes.contest && APP.modes.contest(),
      mailbox: () => APP.modes.mailbox && APP.modes.mailbox()
    };
  }
  function setView(name) {
    if (VIEWS.indexOf(name) < 0) name = 'myteam';
    const st = cardState();
    if (!st || !st.onboarded) { if (global.NBA2K_GATE) global.NBA2K_GATE.route(global.NBA2K_ACCT ? global.NBA2K_ACCT.me() : null); return; }
    disposeLobby();
    S.view = name;
    $$('.view').forEach(v => v.classList.remove('active'));
    const el = $('#view-' + name); if (el) el.classList.add('active');
    const R = renderers(); if (R[name]) R[name]();
    try { window.scrollTo({ top: 0, behavior: 'instant' }); } catch (e) { window.scrollTo(0, 0); }
    renderTop();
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
      onEvent: onGameEvent, onEnd: res => onGameEnd(res, cfg)
    });
    g.friendMode = cfg.friend ? true : false;
    if (cfg.replay) g.replay = true;
    S.game = g;
    const screen = $('#gameScreen');
    screen.classList.add('on');
    document.body.style.overflow = 'hidden';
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
    const src = (global.NBA2K_IMG && global.NBA2K_IMG[c[0]]) || 'assets/faces3d/' + c[0] + '.webp?v=300';
    return "background-image:url('" + src + "');background-size:" + c[2] * 100 + '% ' + c[3] * 100 + '%;background-position:' + (c[1] % c[2]) / (c[2] - 1) * 100 + '% ' + Math.floor(c[1] / c[2]) / Math.max(1, c[3] - 1) * 100 + '%;';
  }
  function faceHtml(p, cls, color) { const own = S.faces[p.name] || S.faces[p.id]; if (own) return '<span class="p3 ' + (cls || '') + '" style="--tc:' + (color || '#2a3a52') + '"><img src="' + esc(own) + '" alt=""></span>'; const st = portraitCss(p); return '<span class="p3 ' + (cls || '') + '" style="--tc:' + (color || '#2a3a52') + '">' + (st ? '<i style="' + st + '"></i>' : '<b>' + esc(p.num !== undefined ? p.num : (p.number === undefined || p.number === null ? '' : p.number)) + '</b>') + '</span>'; }
  function setupHudStatic(cfg) {
    const h = cfg.home, a = cfg.away;
    $('#sbAbH').textContent = h.abbr; $('#sbAbA').textContent = a.abbr;
    $('#sbNopH').textContent = h.name || '홈'; $('#sbNopA').textContent = a.name || '원정';
    const PR = global.NBA2K_PROFILES; const solid = t => (PR ? PR.kitFor(t, false).base : t.colors.c1); const ch = solid(h), ca = solid(a); const ink = c => (PR && PR.lumHex(c) > 0.45 ? '#10141c' : '#ffffff');
    $('#sbBarH').style.background = ch; $('#sbBarA').style.background = ca; $('#sb .tm.h').style.color = ink(ch); $('#sb .tm.a').style.color = ink(ca);
    $('#sbScH').textContent = '0'; $('#sbScA').textContent = '0';
    $('#sbFoulH').textContent = '파울 0'; $('#sbFoulA').textContent = '파울 0'; lastHud = {};
    $('#sbClock').textContent = cfg.quarterMinutes + ':00'; $('#sbQ').textContent = '1쿼터'; $('#sbShot').textContent = '24';
    if (!S.touch) $('#helpHint').innerHTML = 'WASD 이동 · Shift 스프린트 · Space 슛(길게) · K 패스 · L 로브 · Q 픽앤롤 · E 포스트/밀착 · U 핸즈업 · J 스틸 · I 블록 · 1~5 지정패스 · C/V/B/Z 드리블 · T 타임아웃 · P 일시정지';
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
    set('#sbQ', h.quarter <= 4 ? h.quarter + '쿼터' : '연장' + (h.quarter > 5 ? h.quarter - 4 : ''));
    const scEl = $('#sbShot');
    const scTxt = h.state === 'ft' || h.state === 'dead' ? '—' : (h.state === 'shot' ? '●' : (h.shotClock > 9.95 ? String(Math.ceil(h.shotClock)) : h.shotClock.toFixed(1)));
    if (lastHud.sc !== scTxt) { lastHud.sc = scTxt; scEl.textContent = scTxt; }
    scEl.classList.toggle('low', h.state === 'live' && h.shotClock < 5);
    set('#sbFoulH', h.teamFouls.home > 4 ? '보너스' : '파울 ' + h.teamFouls.home);
    set('#sbFoulA', h.teamFouls.away > 4 ? '보너스' : '파울 ' + h.teamFouls.away);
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
      const label = (g.inboundSide === 'home' ? '패스 버튼으로 인바운드 · ' : '인바운드를 보내세요 · ') + Math.max(0, g.inboundT).toFixed(1) + '초';
      ib.classList.remove('hidden'); ib.textContent = label;
    } else ib.classList.add('hidden');
  }
  function hide3dOverlay() {
    ['#shotMeter', '#ftMeter', '#handsBadge', '#paintBadge', '#inboundBadge'].forEach(id => { const el = $(id); if (el) el.classList.add('hidden'); });
  }

  function relabelTouch(ctx, state, g) {
    const map = {
      shoot: { 'off-has': '슛', 'off-ball': '슛', 'def': '블록', 'ft': '자유투', 'inbound': '인바운드' },
      pass: { 'off-has': '패스', 'off-ball': '공 요청', 'def': '교체', 'ft': '—', 'inbound': '인바운드' },
      drive: { 'off-has': '돌파', 'off-ball': '스프린트', 'def': '스프린트', 'ft': '—', 'inbound': '—' },
      skill: { 'off-has': '스크린', 'off-ball': '공 요청', 'def': '스틸', 'ft': '—', 'inbound': '—' }
    };
    $$('#tbtns .tbtn').forEach(b => {
      const key = b.dataset.tact; const m = map[key]; if (!m) return;
      const lbl = m[ctx] || b.textContent;
      if (b.dataset.lbl !== lbl) { b.dataset.lbl = lbl; const bb = b.querySelector('b'); if (bb) bb.textContent = lbl; }
      b.classList.toggle('off', lbl === '—'); const sp = b.querySelector('span'); if (sp) sp.hidden = !(ctx === 'off-has' || (key === 'shoot' && ctx === 'ft'));
      b.classList.toggle('def', ctx === 'def' || ctx === 'inbound');
    });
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

  // ── touch controls (joystick + 4 big buttons) ──────────────────────────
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
    $$('#tbtns .tbtn').forEach(b => {
      const key = b.dataset.tact;
      let downT = 0;
      const down = ev => {
        ev.preventDefault(); SFX.init(); b.classList.add('down'); downT = performance.now();
        const g = S.game; const ctx = g ? g.context() : 'off-has';
        if (key === 'shoot' || key === 'pass') gPress(key, true);
        else if (key === 'drive') { if (ctx === 'off-has' || ctx === 'off-ball' || ctx === 'def') gPress('sprint', true); }
        else if (key === 'skill') {
          if (ctx === 'def') { gPress('steal', true); gPress('steal', false); }
          else if (ctx === 'off-has') { gPress('pnr', true); gPress('pnr', false); }
          else if (ctx === 'off-ball') { gPress('pass', true); gPress('pass', false); }
        }
      };
      const up = ev => {
        if (!b.classList.contains('down')) return;
        ev.preventDefault(); b.classList.remove('down');
        const g = S.game; const ctx = g ? g.context() : 'off-has';
        if (key === 'shoot' || key === 'pass') gPress(key, false);
        else if (key === 'drive') {
          gPress('sprint', false);
          if ((ctx === 'off-has' || ctx === 'off-ball') && performance.now() - downT < 220) { gPress('cross', true); gPress('cross', false); }
        }
      };
      b.addEventListener('pointerdown', down);
      b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('pointerleave', up);
    });
  }

  function bindStaticOnce() {
    $$('#wnav .wtab').forEach(b => b.addEventListener('click', () => { SFX.init(); SFX.ui(); setView(b.dataset.view); }));
    $('#brandHome').addEventListener('click', () => { if (!S.game) setView('myteam'); });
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
      case 'quarter': showBanner(ev.quarter <= 4 ? ev.quarter + '쿼터 시작' : '연장 ' + (ev.quarter - 4) + ' 시작', '점수 ' + ev.score.home + ' : ' + ev.score.away, 'warn', 1500); break;
      case 'move': addToast(ev.text, 'good'); break;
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
    try { res.quarterScores = calcQuarters(res, cfg); } catch (e) { res.quarterScores = null; }
    try {
      if (cfg.friend && S.friendRole === 'host' && global.NBA2K_FREC) global.NBA2K_FREC.addFromResult('host', res, cfg, S.liveHl);
      if (cfg.mode === 'league' && global.NBA2K_LEAGUE && global.NBA2K_LEAGUE.onDirectEnd) global.NBA2K_LEAGUE.onDirectEnd(res, cfg);
      if (cfg.friend && S.friendRole === 'host' && global.NBA2K_FRIEND) global.NBA2K_FRIEND.hostGameEnded(res);
    } catch (e) { console.warn('onGameEnd', e); }
    const rw = computeReward(res, cfg);
    showResultModal(res, cfg, rw);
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
    const team = (list, tot, name, colors, score) => `
      <div class="bs-team">
        <div class="h"><span class="bar" style="background:${colors.c1}"></span><b>${esc(name)}</b><span class="badge">${tot.fgm}/${tot.fga} FG (${pctStr(tot.fgm, tot.fga)}) · ${tot.tpm}/${tot.tpa} 3P · ${tot.ftm}/${tot.fta} FT</span><span class="ts">${score}</span></div>
        <div class="table-wrap"><table class="tbl"><thead><tr><th>선수</th><th class="num">PTS</th><th class="num">REB</th><th class="num">AST</th><th class="num">STL</th><th class="num">BLK</th><th class="num">FG</th><th class="num">3P</th><th class="num">TO</th><th class="num">PF</th></tr></thead>
        <tbody>${list.map(p => `<tr><td>${esc(p.name)} <small class="muted">${p.pos}</small></td><td class="num"><b>${p.pts}</b></td><td class="num">${p.reb}</td><td class="num">${p.ast}</td><td class="num">${p.stl}</td><td class="num">${p.blk}</td><td class="num">${p.fgm}/${p.fga}</td><td class="num">${p.tpm}/${p.tpa}</td><td class="num">${p.tov}</td><td class="num">${p.pf}</td></tr>`).join('')}</tbody></table></div>
      </div>`;
    return team(res.box.home, res.box.homeTot, hn, hc, res.score.home)
      + team(res.box.away, res.box.awayTot, an, ac, res.score.away);
  }
  function computeReward(res, cfg) {
    const win = res.winner === 'home';
    const extra = [{ k: '결과', v: win ? '승리' : '패배' }];
    const note = cfg && cfg.mode === 'league' && cfg.leagueCtx ? (cfg.leagueCtx.label + ' · 리그 결과가 반영되었습니다') : (cfg && cfg.friend ? '친구 대전 기록이 저장되었습니다' : '');
    return { vc: 0, extra, note };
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

  // ── public API ─────────────────────────────────────────────────────────
  const APP = global.NBA2K_APP = {
    S, K, D, SFX, APP_VERSION, portraitCss, faceHtml, load, save, fmt, esc, rnd, pick, clamp, $, $$,
    setView, renderTop, toastGlobal, modal, closeModal, startGame, quitGame, toGameTeam, leagueEngineTeam, boxHtml, showResultModal, computeReward,
    myGameTeam, myTeamAbbr, lookOverride,
    isModalOpen: () => $('#modalRoot').classList.contains('on'),
    updateOrientationHint, tryLockLandscape, updateMailBadge, routeAfterAuth, hideGate, renderContest,
    modes: {}, onGameEvent, gPress, gJoy, flashScreen
  };
  APP.modes.contest = renderContest;

  function initOverlayRefs() {
    const sm = $('#shotMeter');
    if (sm) { sm._zone = sm.querySelector('.sm-zone'); sm._fill = sm.querySelector('.sm-fill'); sm._mark = sm.querySelector('.sm-mark'); sm._lbl = sm.querySelector('.sm-lbl'); }
    const ft = $('#ftMeter');
    if (ft) { ft._zone = ft.querySelector('.sm-zone'); ft._fill = ft.querySelector('.sm-fill'); ft._mark = ft.querySelector('.sm-mark'); ft._lbl = ft.querySelector('.ft-lbl'); }
  }
  function loadAll() {
    S.muted = !!load(K.muted, false);
    S.nick = load(K.nick, '') || '';
    S.faces = load(K.faces, {}) || {};
    S.looks = load(K.looks, {}) || {};
    SFX.muted = S.muted; SFX.setMuted(S.muted);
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
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})(window);
