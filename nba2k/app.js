/* NBA 2K27 Web — app.js : shell, routing, Play Now, in-game HUD, rewards */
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

  // ── storage keys ──
  const K = { wallet: 'nba2k27_wallet_v1', career: 'nba2k27_career_v1', team: 'nba2k27_myteam_v1', nba: 'nba2k27_mynba_v1', muted: 'nba2k27_muted_v1' };
  function load(k, def) { try { const r = localStorage.getItem(k); return r ? JSON.parse(r) : def; } catch (e) { return def; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } }

  const S = {
    vc: 2500, muted: false, view: 'home',
    playnow: { home: 'GSW', away: 'LAL', conf: 'E', court: 'today', q: 2, diff: 'pro', slot: 'home' },
    career: null, myteam: null, mynba: null,
    guideTab: 'intro',
    game: null, gameCfg: null, hudRaf: 0, touch: false,
    bannerTimer: 0, muted: false
  };

  function loadAll() {
    const w = load(K.wallet, null);
    if (w && typeof w.vc === 'number') S.vc = w.vc;
    S.career = load(K.career, null);
    S.myteam = load(K.team, null);
    S.mynba = load(K.nba, null);
    S.muted = !!load(K.muted, false);
    SFX.muted = S.muted; SFX.setMuted(S.muted);
  }
  function saveWallet() { save(K.wallet, { vc: S.vc }); renderTop(); }
  function addVC(n) { S.vc = Math.max(0, S.vc + n); saveWallet(); }
  function spendVC(n) { if (S.vc < n) return false; S.vc -= n; saveWallet(); return true; }

  function renderTop() {
    const v = $('#vcVal'); if (v) v.textContent = fmt(S.vc);
    const mb = $('#muteBtn'); if (mb) mb.textContent = S.muted ? '🔇' : '🔊';
    const sb = $('#soundBtn'); if (sb) sb.textContent = S.muted ? '🔇' : '🔊';
    const vc = $('#verChip'); if (vc) vc.textContent = 'v' + APP_VERSION + ' 📋';
  }
  function toggleMute() { S.muted = !S.muted; SFX.setMuted(S.muted); save(K.muted, S.muted); renderTop(); }

  let gtoastT = 0;
  function toastGlobal(msg) {
    const el = $('#gtoast'); if (!el) return;
    el.textContent = msg; el.classList.add('on');
    clearTimeout(gtoastT); gtoastT = setTimeout(() => el.classList.remove('on'), 2200);
  }

  // ── modal helpers ──
  let modalOnClose = null;
  let modalDismissable = true;
  function modal(title, bodyHtml, footerHtml, onClose, opts) {
    const root = $('#modalRoot');
    root.innerHTML = '<div class="modal-bd" data-close="1"></div><div class="modal" role="dialog" aria-modal="true"><header><h3>' + title + '</h3><button class="x" data-close="1" type="button" aria-label="닫기">✕</button></header><div class="body">' + bodyHtml + '</div>' + (footerHtml ? '<footer>' + footerHtml + '</footer>' : '') + '</div>';
    root.classList.add('on');
    modalOnClose = onClose || null;
    modalDismissable = !(opts && opts.noDismiss);
    if (opts && opts.noDismiss) { root.querySelectorAll('[data-close]').forEach(b => { if (b.classList.contains('x')) b.style.display = 'none'; else b.removeAttribute('data-close'); }); }
    root.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => closeModal(true)));
  }
  function closeModal(dueToClose) {
    $('#modalRoot').classList.remove('on'); $('#modalRoot').innerHTML = '';
    const cb = modalOnClose; modalOnClose = null;
    if (cb && dueToClose) cb();
  }

  // ── routing ──
  const RENDERERS = { home: renderHome, playnow: renderPlayNow, career: () => APP.modes.career && APP.modes.career(), myteam: () => APP.modes.myteam && APP.modes.myteam(), mynba: () => APP.modes.mynba && APP.modes.mynba(), guide: () => APP.modes.guide && APP.modes.guide() };
  function setView(name) {
    S.view = name;
    $$('.view').forEach(v => v.classList.remove('active'));
    const el = $('#view-' + name); if (el) el.classList.add('active');
    if (RENDERERS[name]) RENDERERS[name]();
    try { window.scrollTo({ top: 0, behavior: 'instant' }); } catch (e) { window.scrollTo(0, 0); }
    renderTop();
  }

  // ── home ──
  function renderHome() {
    const el = $('#view-home');
    const starCount = D.PLAYERS.filter(p => p.star).length;
    el.innerHTML = `
      <div class="hero">
        <div class="kick">NBA 2K27 · WEB EDITION · v${APP_VERSION}</div>
        <h1>코트 위의 모든 순간을<br>브라우저에서.</h1>
        <p>30개 팀·실제 로스터로 즐기는 5대5 리듬 슈팅 농구. Play Now부터 MyCAREER 육성, MyTEAM 카드 수집, MyNBA 단장 모드까지 — 설치 없이 모바일에서도 바로.</p>
        <div class="hstats">
          <div><b>${D.TEAMS.length}</b><span>팀</span></div>
          <div><b>${D.PLAYERS.length}</b><span>선수 (스타 ${starCount})</span></div>
          <div><b>5</b><span>테이크오버</span></div>
          <div><b>7</b><span>코트 프리셋</span></div>
        </div>
      </div>
      <div class="modes">
        <button class="mode-card" data-go="playnow"><span class="ico">🏀</span><div><b>Play Now · 빠른 대전</b><span>동부/서부 30팀 중 내 팀과 상대를 골라 바로 5대5. NBA Today · Eras · Rucker Park 코트와 쿼터 길이·난이도 선택.</span></div><span class="tag">5v5</span></button>
        <button class="mode-card" data-go="career"><span class="ico">🧑‍🎤</span><div><b>MyCAREER · 내 선수 키우기</b><span>포지션·아키타입·시대·외형을 골라 선수를 만들고, 경기로 VC를 벌어 8개 능력치를 강화하세요.</span></div><span class="tag">성장</span></button>
        <button class="mode-card" data-go="myteam"><span class="ico">🃏</span><div><b>MyTEAM · 카드 수집</b><span>에메랄드부터 갤럭시 오팔까지. VC로 팩을 열고 5인 스타팅을 꾸려 경기로 카드를 성장시키세요.</span></div><span class="tag">컬렉션</span></button>
        <button class="mode-card" data-go="mynba"><span class="ico">📋</span><div><b>MyNBA · 구단 운영</b><span>30팀 중 한 팀의 단장이 되어 시즌 시뮬레이션, 순위표, 트레이드, 드래프트, 플레이오프를 운영하세요.</span></div><span class="tag">GM</span></button>
        <button class="mode-card" data-go="guide" style="grid-column:1/-1"><span class="ico">📖</span><div><b>2K27 가이드 &amp; 정보 허브</b><span>추천 입문 순서 · 버튼 대응표(PS5/Xbox/PC/모바일) · 공격·수비 조작 · 픽앤롤 4단계 · 초보 실수 · 2K27 변경점 · NBA 룰 · ProPLAY · 페이스 스캔 · 30팀 능력치 도감.</span></div><span class="tag">도감</span></button>
      </div>
      <div class="sec"><h2>이번 주 팁 <small>처음이라면</small></h2>
        <div class="grid g3">
          <div class="card"><h3>🎯 리듬 슈팅</h3><p>슛 버튼을 누르고 있다가 미터가 <b style="color:#3ecf7a">초록 존</b>에 들어올 때 떼면 Green Release. 늦거나 빠르면 확률이 크게 떨어져요.</p></div>
          <div class="card"><h3>⚡ 테이크오버</h3><p>슈팅·피니싱·플레이메이킹·수비·리바운드 5개 게이지가 행동에 따라 차오르고, 100%에서 자동 발동해 팀 전체가 강해집니다.</p></div>
          <div class="card"><h3>🛡️ 핸즈업 견제</h3><p>수비에서 U(견제)를 누르면 슛을 견제합니다. 배지 색으로 강도를 확인 — <b style="color:#3ecf7a">녹색 약함</b> · <b style="color:#f2c94c">노랑 보통</b> · <b style="color:#ef5454">빨강 강함</b>.</p></div>
        </div>
      </div>`;
    el.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => { SFX.init(); SFX.ui(); setView(b.dataset.go); }));
  }

  // ── team helpers ──
  function teamCardHtml(t, label) {
    const st = t.starters;
    return `<div class="tc-top"><div class="ab">${esc(t.abbr)}</div><div><div class="nm">${esc(label)}</div><b>${esc(t.city)} ${esc(t.name)}</b></div><div class="ovr">${t.ovr}</div></div>
      <ul>${st.map(p => `<li><span class="p">${p.pos}</span>${esc(p.name)}${p.star ? '' : ' <small class="muted">(롤)</small>'}<span class="o">${p.ovr}</span></li>`).join('')}</ul>
      <div class="small muted" style="margin-top:8px">색상 <span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${t.c1};vertical-align:middle"></span> <span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${t.c2};vertical-align:middle"></span></div>`;
  }
  function toGameTeam(t, players) {
    return {
      abbr: t.abbr, name: t.city + ' ' + t.name, colors: { c1: t.c1, c2: t.c2 }, ovr: t.ovr,
      players: (players || t.roster).map(p => ({ name: p.name, ovr: p.ovr, pos: p.pos, attrs: p.attrs, number: p.number, look: p.look || null }))
    };
  }
  function playerById(pid) { return D.PLAYERS.find(p => p.id === pid) || null; }

  // ── Play Now ──
  function renderPlayNow() {
    const el = $('#view-playnow'); const pn = S.playnow;
    const home = D.TEAM_BY_ABBR[pn.home], away = D.TEAM_BY_ABBR[pn.away];
    const slots = [
      ['1', '빠른 경기 · 1분 쿼터', 1], ['2', '2분 쿼터', 2], ['3', '3분 쿼터', 3], ['12', '정규 12분', 12]
    ];
    el.innerHTML = `
      <div class="page-head"><button class="back-btn" data-back="1" type="button">← 홈</button><h1>🏀 Play Now · 빠른 대전</h1><p>내 팀과 상대 팀을 고르고 코트·쿼터 길이·난이도를 정한 뒤 경기 시작. 팀을 누르면 지금 선택 중인 슬롯에 배정됩니다.</p></div>
      <div class="matchup">
        <div class="tcard" id="pnHomeCard" style="--c1:${home.c1};--c2:${home.c2}">${teamCardHtml(home, '내 팀 (홈 · 직접 조작)')}</div>
        <div class="vs">VS</div>
        <div class="tcard" id="pnAwayCard" style="--c1:${away.c1};--c2:${away.c2}">${teamCardHtml(away, '상대 팀 (AI)')}</div>
      </div>
      <div class="sec">
        <h2>팀 선택 <small>지금 고르는 슬롯:</small></h2>
        <div class="seg" style="margin-bottom:10px">
          <button type="button" data-slot="home" class="${pn.slot === 'home' ? 'on' : ''}">내 팀 고르기</button>
          <button type="button" data-slot="away" class="${pn.slot === 'away' ? 'on' : ''}">상대 팀 고르기</button>
        </div>
        <div class="conf-tabs"><button type="button" data-conf="E" class="${pn.conf === 'E' ? 'on' : ''}">동부 컨퍼런스 (15)</button><button type="button" data-conf="W" class="${pn.conf === 'W' ? 'on' : ''}">서부 컨퍼런스 (15)</button></div>
        <div class="team-grid" id="pnTeamGrid"></div>
      </div>
      <div class="sec">
        <h2>경기 설정</h2>
        <div class="opt-grid">
          <div class="field"><label>코트 프리셋</label><select id="pnCourt">${D.COURTS.map(c => `<option value="${c.key}" ${pn.court === c.key ? 'selected' : ''}>${esc(c.name)} — ${esc(c.desc)}</option>`).join('')}</select></div>
          <div class="field"><label>쿼터 길이</label><select id="pnQ">${slots.map(s => `<option value="${s[2]}" ${pn.q === s[2] ? 'selected' : ''}>${esc(s[1])}</option>`).join('')}</select></div>
          <div class="field"><label>난이도</label><select id="pnDiff">${D.DIFFICULTIES.map(d => `<option value="${d.key}" ${pn.diff === d.key ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select></div>
        </div>
        <div style="margin-top:16px;display:flex;gap:10px;flex-wrap:wrap;align-items:center">
          <button class="btn lg" id="pnStart" type="button">🏀 경기 시작</button>
          <button class="btn ghost" id="pnSwap" type="button">⇄ 홈/원정 맞바꾸기</button>
          <span class="small muted">${home.abbr} vs ${away.abbr} · ${esc((D.COURTS.find(c => c.key === pn.court) || {}).name || '')} · ${pn.q}분 쿼터</span>
        </div>
      </div>`;
    renderTeamGrid();
    el.querySelector('[data-back]').addEventListener('click', () => setView('home'));
    el.querySelectorAll('[data-slot]').forEach(b => b.addEventListener('click', () => { pn.slot = b.dataset.slot; renderPlayNow(); SFX.ui(); }));
    el.querySelectorAll('[data-conf]').forEach(b => b.addEventListener('click', () => { pn.conf = b.dataset.conf; renderPlayNow(); SFX.ui(); }));
    $('#pnCourt').addEventListener('change', e => { pn.court = e.target.value; renderPlayNow(); });
    $('#pnQ').addEventListener('change', e => { pn.q = parseInt(e.target.value, 10); renderPlayNow(); });
    $('#pnDiff').addEventListener('change', e => { pn.diff = e.target.value; renderPlayNow(); });
    $('#pnSwap').addEventListener('click', () => { const t = pn.home; pn.home = pn.away; pn.away = t; renderPlayNow(); });
    $('#pnStart').addEventListener('click', () => {
      SFX.init(); SFX.good();
      const cfg = buildPlayNowCfg();
      cfg.rebuild = () => buildPlayNowCfg();
      startGame(cfg);
    });
  }
  function buildPlayNowCfg() {
    const pn = S.playnow;
    const h = D.TEAM_BY_ABBR[pn.home], a = D.TEAM_BY_ABBR[pn.away];
    return {
      mode: 'playnow', returnView: 'playnow',
      home: toGameTeam(h), away: toGameTeam(a), court: pn.court, quarterMinutes: pn.q, difficulty: pn.diff,
      label: 'Play Now ' + h.abbr + ' vs ' + a.abbr
    };
  }
  function renderTeamGrid() {
    const pn = S.playnow; const grid = $('#pnTeamGrid'); if (!grid) return;
    const teams = D.TEAMS.filter(t => t.conf === pn.conf);
    grid.innerHTML = teams.map(t => `<button class="tchip ${pn.home === t.abbr || pn.away === t.abbr ? 'sel' : ''} ${pn.slot === 'home' && pn.away === t.abbr ? 'dis' : (pn.slot === 'away' && pn.home === t.abbr ? 'dis' : '')}" data-team="${t.abbr}" style="--c1:${t.c1}" type="button"><b>${t.abbr}</b><span>${esc(t.city)}</span><i>${t.ovr}</i></button>`).join('');
    grid.querySelectorAll('[data-team]').forEach(b => b.addEventListener('click', () => {
      const ab = b.dataset.team;
      if (pn.slot === 'home') { if (pn.away === ab) pn.away = pn.home; pn.home = ab; pn.slot = 'away'; }
      else { if (pn.home === ab) pn.home = pn.away; pn.away = ab; pn.slot = 'home'; }
      SFX.ui(); renderPlayNow();
    }));
  }

  // ── start / stop a game ──
  function startGame(cfg) {
    if (S.game) { try { S.game.dispose(); } catch (e) { } S.game = null; }
    cancelAnimationFrame(S.hudRaf);
    S.gameCfg = cfg;
    const g = new global.NBA2K_GAME({
      home: cfg.home, away: cfg.away, court: cfg.court, quarterMinutes: cfg.quarterMinutes, difficulty: cfg.difficulty,
      lockSlot: cfg.lockSlot === undefined ? null : cfg.lockSlot,
      onEvent: onGameEvent, onEnd: res => onGameEnd(res, cfg)
    });
    S.game = g;
    const screen = $('#gameScreen');
    screen.classList.add('on');
    document.body.style.overflow = 'hidden';
    $('#pause').classList.remove('on');
    $('#toasts').innerHTML = '';
    $('#banner').className = '';
    setupHudStatic(cfg);
    g.attach($('#gameCanvas'));
    g.resize();
    g.start();
    setupTouch(g);
    S.hudRaf = requestAnimationFrame(hudTick);
    SFX.init();
    if (typeof cfg.onStart === 'function') cfg.onStart(g);
  }
  function quitGame() {
    if (S.game) { try { S.game.dispose(); } catch (e) { } S.game = null; }
    cancelAnimationFrame(S.hudRaf);
    $('#gameScreen').classList.remove('on');
    $('#pause').classList.remove('on');
    document.body.style.overflow = '';
    const rv = (S.gameCfg && S.gameCfg.returnView) || 'home';
    S.gameCfg = null;
    setView(rv);
  }
  function setupHudStatic(cfg) {
    const h = cfg.home, a = cfg.away;
    $('#sbAbH').textContent = h.abbr; $('#sbAbA').textContent = a.abbr;
    $('#sbNopH').textContent = h.name || '홈'; $('#sbNopA').textContent = a.name || '원정';
    $('#sbBarH').style.background = h.colors.c1; $('#sbBarA').style.background = a.colors.c1;
    $('#sbScH').textContent = '0'; $('#sbScA').textContent = '0';
    $('#sbFoulH').textContent = '팀파울 0'; $('#sbFoulA').textContent = '팀파울 0';
    $('#sbClock').textContent = cfg.quarterMinutes + ':00'; $('#sbQ').textContent = '1Q'; $('#sbShot').textContent = '24';
    $('#helpHint').innerHTML = S.touch ? '' : 'WASD 이동 · Shift 스프린트 · Space/J 슛(길게) · K 패스 · L 로브 · Q 픽앤롤 · E 포스트/밀착 · U 핸즈업 · J 스틸 · Space/I 블록 · 1~5 지정패스 · C/V/B/Z 드리블 · T 타임아웃 · P 일시정지';
    $('#pauseInfo').textContent = cfg.label ? cfg.label + ' · P 로 재개' : 'P 또는 재개 버튼으로 계속';
  }
  let lastHud = {};
  function hudTick() {
    const g = S.game; if (!g) return;
    S.hudRaf = requestAnimationFrame(hudTick);
    const pz = $('#pause');
    if (g.paused) { if (!pz.classList.contains('on')) pz.classList.add('on'); }
    else if (pz.classList.contains('on')) pz.classList.remove('on');
    if (!g.attached || !g.ctx) { }
    const h = g.getHud();
    const set = (id, v) => { if (lastHud[id] !== v) { lastHud[id] = v; const el = $(id); if (el) el.textContent = v; } };
    set('#sbScH', String(h.score.home)); set('#sbScA', String(h.score.away));
    set('#sbClock', h.clockStr);
    set('#sbQ', h.quarter <= 4 ? h.quarter + 'Q' : 'OT' + (h.quarter - 4));
    const scEl = $('#sbShot');
    const scTxt = h.state === 'ft' || h.state === 'dead' ? '—' : (h.state === 'shot' ? '●' : (h.shotClock > 9.95 ? String(Math.ceil(h.shotClock)) : h.shotClock.toFixed(1)));
    if (lastHud.sc !== scTxt) { lastHud.sc = scTxt; scEl.textContent = scTxt; }
    scEl.classList.toggle('low', h.state === 'live' && h.shotClock < 5);
    set('#sbFoulH', '팀파울 ' + h.teamFouls.home + (h.teamFouls.home > 4 ? ' · 보너스' : ''));
    set('#sbFoulA', '팀파울 ' + h.teamFouls.away + (h.teamFouls.away > 4 ? ' · 보너스' : ''));
    // takeover gauges
    $$('#to .tg').forEach(el => {
      const k = el.dataset.k, v = h.takeover[k];
      el.classList.toggle('full', v >= 100);
      const bar = el.querySelector('i');
      const w = Math.round(v) + '%';
      if (bar.dataset.w !== w) { bar.dataset.w = w; bar.style.width = w; }
    });
    const ta = $('#toActive');
    if (h.takeoverActive > 0) { ta.classList.remove('hidden'); ta.textContent = '🔥 테이크오버 발동! ' + h.takeoverActive.toFixed(1) + '초'; }
    else if (!ta.classList.contains('hidden')) ta.classList.add('hidden');
    // touch button labels
    if (S.touch) relabelTouch(h.context, h.state);
  }
  function relabelTouch(ctx, state) {
    const map = {
      shoot: { 'off-has': '슛', 'off-ball': '슛', 'def': '블록', 'ft': '자유투', 'inbound': '인바운드' },
      pass: { 'off-has': '패스', 'off-ball': '공요청', 'def': '교체', 'ft': '—', 'inbound': '인바운드' },
      steal: { 'off-has': '크로스', 'off-ball': '공요청', 'def': '스틸', 'ft': '스틸', 'inbound': '스틸' }
    };
    $$('#tbtns .tbtn').forEach(b => {
      const act = b.dataset.act; const m = map[act]; if (!m) return;
      const lbl = m[ctx] || b.textContent;
      if (b.dataset.lbl !== lbl) { b.dataset.lbl = lbl; b.textContent = lbl; }
      b.classList.toggle('sm-lbl', lbl.length >= 4 && b.classList.contains('main'));
    });
  }

  // ── touch controls ──
  const TOUCH_ACT = { shoot: 'shoot', pass: 'pass', jnb: 'jnb', steal: 'steal', sprint: 'sprint', hands: 'hands', pnr: 'pnr', switchP: 'switchP' };
  function setupTouch(g) {
    const coarse = ('ontouchstart' in window) || navigator.maxTouchPoints > 0 || (window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    S.touch = !!(coarse || window.innerWidth <= 820);
    g.touchMode = S.touch;
    $('#touch').classList.toggle('on', S.touch);
    if (S.touch) $('#helpHint').innerHTML = '';
    // joystick
    const joy = $('#joy'), knob = $('#joyKnob');
    let joyId = null, cx = 0, cy = 0, R = 44;
    const move = (ev) => {
      const dx = ev.clientX - cx, dy = ev.clientY - cy;
      const l = Math.hypot(dx, dy) || 1; const cl = Math.min(1, l / R);
      const nx = dx / l * cl, ny = dy / l * cl;
      g.setJoy(nx, ny);
      knob.style.transform = 'translate(' + (nx * R) + 'px,' + (ny * R) + 'px)';
    };
    joy.addEventListener('pointerdown', ev => {
      ev.preventDefault(); joyId = ev.pointerId; try { joy.setPointerCapture(joyId); } catch (e) { }
      const r = joy.getBoundingClientRect(); cx = r.left + r.width / 2; cy = r.top + r.height / 2; R = r.width * 0.36; move(ev); SFX.init();
    });
    joy.addEventListener('pointermove', ev => { if (joyId === ev.pointerId) { ev.preventDefault(); move(ev); } });
    const joyEnd = ev => { if (joyId === ev.pointerId) { joyId = null; g.setJoy(0, 0); knob.style.transform = 'translate(0,0)'; } };
    joy.addEventListener('pointerup', joyEnd); joy.addEventListener('pointercancel', joyEnd);
    // buttons
    $$('#tbtns .tbtn').forEach(b => {
      const act = TOUCH_ACT[b.dataset.act];
      const down = ev => { ev.preventDefault(); SFX.init(); b.classList.add('down'); g.pressAction(act, true); };
      const up = ev => { if (!b.classList.contains('down')) return; b.classList.remove('down'); g.pressAction(act, false); };
      b.addEventListener('pointerdown', down);
      b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('pointerleave', up);
    });
    // pause button + overlay handled by static listeners (bind once)
  }
  function bindStaticOnce() {
    $('#brandHome').addEventListener('click', () => { if (!S.game) setView('home'); });
    $('#muteBtn').addEventListener('click', () => { SFX.init(); toggleMute(); SFX.ui(); });
    $('#soundBtn').addEventListener('click', toggleMute);
    $('#pauseBtn').addEventListener('click', () => { if (S.game) S.game.togglePause(); });
    $('#resumeBtn').addEventListener('click', () => { if (S.game && S.game.paused) { S.game.paused = false; $('#pause').classList.remove('on'); SFX.ui(); } });
    $('#quitGameBtn').addEventListener('click', () => { if (S.game) S.game.paused = false; $('#pause').classList.remove('on'); quitGame(); });
    $('#verChip').addEventListener('click', () => { if (global.NBA2K_UPDATE) global.NBA2K_UPDATE.openPatchNotes(); });
    $('#updBtn').addEventListener('click', () => { if (global.NBA2K_UPDATE) global.NBA2K_UPDATE.check(true); });
    document.addEventListener('keydown', e => {
      if (e.code === 'Escape' && $('#modalRoot').classList.contains('on') && modalDismissable) { closeModal(true); }
    });
  }

  // ── in-game events → toasts/banners ──
  let toastN = 0;
  function addToast(text, kind) {
    const box = $('#toasts'); if (!box) return;
    const el = document.createElement('div');
    el.className = 'toast ' + (kind || ''); el.textContent = text;
    box.appendChild(el);
    while (box.children.length > 4) box.removeChild(box.firstChild);
    const id = ++toastN;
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
    switch (ev.type) {
      case 'toast': addToast(ev.text, ev.kind); break;
      case 'green': showBanner('GREEN RELEASE!', ev.name + ' · 완벽한 릴리스', 'green', 1000); break;
      case 'made': {
        const home = ev.side === 'home';
        if (ev.green) showBanner('GREEN! +' + ev.pts, ev.name + (ev.foul ? ' · 앤드원!' : ''), 'green', 1200);
        else showBanner('+' + ev.pts + (ev.shotType === 'dunk' ? ' 덩크!' : ev.shotType === 'three' ? ' 3점!' : ''), ev.name, home ? '' : 'warn', 1100);
        flashScore(ev.side);
        break;
      }
      case 'block': addToast('🚫 블록! ' + ev.name, 'good'); break;
      case 'steal': addToast('🤝 스틸! ' + ev.name, 'good'); break;
      case 'rebound': break;
      case 'foul': addToast('🔔 파울 — ' + ev.name + ' (' + ev.fouls + '번째)', 'warn'); break;
      case 'violation': showBanner(ev.text, '', 'bad', 1300); addToast(ev.text, 'warn'); break;
      case 'takeover': showBanner('🔥 테이크오버!', TO_NAME[ev.kind] + ' 발동 — 팀 전체 능력치 상승 22초', 'green', 1800); break;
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
    el.animate([{ transform: 'scale(1)', color: '#fff' }, { transform: 'scale(1.35)', color: '#ffd166' }, { transform: 'scale(1)', color: '#fff' }], { duration: 450, easing: 'ease-out' });
  }

  // ── end of game ──
  function onGameEnd(res, cfg) {
    SFX.good();
    const rw = computeReward(res, cfg);
    const win = res.winner === 'home';
    const title = (win ? '🏆 승리!' : '경기 종료') + ' — ' + res.score.home + ' : ' + res.score.away;
    const body = `
      <div class="reward-row">
        <div class="reward"><b>+${fmt(rw.vc)} VC</b><span>획득 VC</span></div>
        ${rw.xp ? `<div class="reward"><b>+${fmt(rw.xp)} XP</b><span>${esc(rw.xpLabel || '경험치')}</span></div>` : ''}
        ${rw.extra.map(x => `<div class="reward"><b>${esc(x.v)}</b><span>${esc(x.k)}</span></div>`).join('')}
      </div>
      ${rw.note ? `<p class="small muted" style="margin:-4px 0 12px">${esc(rw.note)}</p>` : ''}
      ${boxHtml(res)}`;
    const footer = `<button class="btn ghost" data-act="again" type="button">🔁 한 번 더</button><button class="btn" data-act="back" type="button">돌아가기</button>`;
    modal(title, body, footer, () => { /* X on the result modal = 돌아가기 */ quitGame(); });
    $('#modalRoot').querySelector('[data-act="back"]').addEventListener('click', () => { closeModal(); quitGame(); });
    const again = $('#modalRoot').querySelector('[data-act="again"]');
    if (again) again.addEventListener('click', () => {
      closeModal();
      const rv = cfg.returnView;
      quitGame();
      if (cfg.rebuild) { const c2 = cfg.rebuild(); startGame(c2); }
      else setView(rv || 'home');
    });
  }
  function pctStr(m, a) { return a > 0 ? Math.round(m / a * 100) + '%' : '—'; }
  function boxHtml(res) {
    const team = (list, tot, name, colors, score) => `
      <div class="bs-team">
        <div class="h"><span class="bar" style="background:${colors.c1}"></span><b>${esc(name)}</b><span class="badge">${tot.fgm}/${tot.fga} FG (${pctStr(tot.fgm, tot.fga)}) · ${tot.tpm}/${tot.tpa} 3P (${pctStr(tot.tpm, tot.tpa)}) · ${tot.ftm}/${tot.fta} FT</span><span class="ts">${score}</span></div>
        <div class="table-wrap"><table class="tbl"><thead><tr><th>선수</th><th class="num">PTS</th><th class="num">REB</th><th class="num">AST</th><th class="num">STL</th><th class="num">BLK</th><th class="num">FG</th><th class="num">FG%</th><th class="num">3P</th><th class="num">3P%</th><th class="num">TO</th><th class="num">PF</th></tr></thead>
        <tbody>${list.map(p => `<tr><td>${esc(p.name)} <small class="muted">${p.pos} · ${p.ovr}</small></td><td class="num"><b>${p.pts}</b></td><td class="num">${p.reb}</td><td class="num">${p.ast}</td><td class="num">${p.stl}</td><td class="num">${p.blk}</td><td class="num">${p.fgm}/${p.fga}</td><td class="num">${pctStr(p.fgm, p.fga)}</td><td class="num">${p.tpm}/${p.tpa}</td><td class="num">${pctStr(p.tpm, p.tpa)}</td><td class="num">${p.tov}</td><td class="num">${p.pf}</td></tr>`).join('')}</tbody></table></div>
      </div>`;
    return team(res.box.home, res.box.homeTot, (res.home && res.home.name) || '홈', res.home && res.home.colors || { c1: '#e8873a' }, res.score.home)
      + team(res.box.away, res.box.awayTot, (res.away && res.away.name) || '원정', res.away && res.away.colors || { c1: '#4ea1ff' }, res.score.away);
  }

  function computeReward(res, cfg) {
    const win = res.winner === 'home';
    const tot = res.box.homeTot;
    let vc = 0, xp = 0, extra = [], note = '', xpLabel = '경험치';
    if (cfg.mode === 'playnow') {
      vc = 150 + tot.pts * 2 + (win ? 300 : 0);
      extra.push({ k: '승리 보너스', v: win ? '+300' : '+0' });
      note = '득점 보너스 +' + (tot.pts * 2) + ' VC' + (win ? ' · 승리 +300 VC' : '');
    } else if (cfg.mode === 'career') {
      const me = res.box.home.find(p => p.slot === cfg.lockSlot) || res.box.home[0];
      vc = 200 + me.pts * 15 + me.reb * 8 + me.ast * 10 + me.stl * 10 + me.blk * 10 + (win ? 200 : 0);
      xp = 120 + me.pts * 8 + me.reb * 4 + me.ast * 5 + me.stl * 6 + me.blk * 6 + (win ? 100 : 0);
      xpLabel = 'MyCAREER XP';
      extra.push({ k: '내 선수', v: me.pts + '점 ' + me.reb + '리바 ' + me.ast + '어시' });
      note = 'VC = 200 + 득점×15 + 리바×8 + 어시×10 + 스틸×10 + 블록×10' + (win ? ' + 승리 200' : '');
      if (S.career) {
        S.career.xp += xp; S.career.games = (S.career.games || 0) + 1;
        const t = S.career.totals || (S.career.totals = { pts: 0, reb: 0, ast: 0, stl: 0, blk: 0 });
        t.pts += me.pts; t.reb += me.reb; t.ast += me.ast; t.stl += me.stl; t.blk += me.blk;
        let lvUp = 0;
        while (S.career.xp >= S.career.level * 400) { S.career.xp -= S.career.level * 400; S.career.level++; lvUp++; }
        if (lvUp) extra.push({ k: '레벨 업!', v: 'Lv.' + S.career.level });
        save(K.career, S.career);
      }
    } else if (cfg.mode === 'myteam') {
      vc = 180 + tot.pts + (win ? 250 : 0);
      extra.push({ k: '승리 보너스', v: win ? '+250' : '+0' });
      note = '카드 XP: 득점×4 + 리바×2 + 어시×3 + 스틸×4 + 블록×4' + (win ? ' + 승리 25' : '');
      if (S.myteam && cfg.meta && cfg.meta.lineupCids) {
        const up = [];
        cfg.meta.lineupCids.forEach((cid, i) => {
          const card = S.myteam.cards.find(c => c.cid === cid); const st = res.box.home[i]; if (!card || !st) return;
          const gain = st.pts * 4 + st.reb * 2 + st.ast * 3 + st.stl * 4 + st.blk * 4 + (win ? 25 : 0);
          card.xp += gain;
          let lv = 0;
          while (card.xp >= 90 + card.lvl * 70 && card.lvl < 10) { card.xp -= 90 + card.lvl * 70; card.lvl++; lv++; }
          if (lv) up.push(st.name + ' → Lv.' + card.lvl);
        });
        S.myteam.games = (S.myteam.games || 0) + 1; if (win) S.myteam.wins = (S.myteam.wins || 0) + 1;
        save(K.team, S.myteam);
        if (up.length) extra.push({ k: '카드 레벨 업', v: up.join(', ') });
      }
    }
    addVC(vc);
    return { vc, xp, extra, note, xpLabel };
  }

  // ── public API for modes.js / update.js ──
  const APP = global.NBA2K_APP = {
    S, K, D, SFX, APP_VERSION, load, save, saveWallet, addVC, spendVC, fmt, esc, rnd, pick, $, $$,
    setView, renderTop, toastGlobal, modal, closeModal, startGame, quitGame, toGameTeam, teamCardHtml, playerById, boxHtml, modalOpen: () => $('#modalRoot').classList.contains('on'),
    refreshModal: () => { }, modes: {}
  };

  // ── boot ──
  function boot() {
    loadAll();
    bindStaticOnce();
    renderTop();
    setView('home');
    if (global.NBA2K_UPDATE) global.NBA2K_UPDATE.init();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})(window);
