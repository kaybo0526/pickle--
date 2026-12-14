'use strict';
/* =========================================================
   미니게임 — 계정 · 메인 메뉴 · 흑과 백(AI/1대1 실시간)
   ========================================================= */
(function () {
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtAt = (ts) => {
    if (!ts) return '';
    const d = new Date(ts);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
  };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  const BW = window.BW;
  const AK = window.AccountKit;
  const Net = window.MGNet;

  const errors = [];
  window.__mgErrors = errors;
  window.addEventListener('error', (e) => errors.push(String(e.message || e.error)));

  /* 섯다(/seotda/)와 같은 계정 저장소를 쓴다 — 한쪽에서 만들고 로그인하면 다른 쪽도 자동 로그인 */
  const Store = AK.openShared({ minPw: 4 });

  /* ---------------------------------------------------------
     사운드
     --------------------------------------------------------- */
  const PREF_KEY = 'minigame.prefs.v1';
  let PREF = { muted: false };
  try { PREF = Object.assign(PREF, JSON.parse(localStorage.getItem(PREF_KEY) || '{}')); } catch (e) { /* ignore */ }
  function savePref() { try { localStorage.setItem(PREF_KEY, JSON.stringify(PREF)); } catch (e) { /* ignore */ } }
  let actx = null, master = null;
  function ac() {
    if (!actx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      actx = new AC();
      master = actx.createGain();
      master.gain.value = 0.7;
      master.connect(actx.destination);
    }
    if (actx.state === 'suspended') { try { actx.resume(); } catch (e) { /* ignore */ } }
    return actx;
  }
  function tone(freq, dur, type, vol, slideTo, delay) {
    if (PREF.muted) return;
    const a = ac(); if (!a) return;
    try {
      const t0 = a.currentTime + (delay || 0);
      const o = a.createOscillator();
      const g = a.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(freq, t0);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol || 0.05), t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(master);
      o.start(t0); o.stop(t0 + dur + 0.03);
    } catch (e) { /* ignore */ }
  }
  const sfx = {
    tap: () => tone(660, 0.05, 'triangle', 0.025),
    place: () => { tone(300, 0.12, 'triangle', 0.05, 210); tone(900, 0.06, 'square', 0.014, null, 0.03); },
    win: () => { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.2, 'triangle', 0.04, null, i * 0.07)); },
    lose: () => { [392, 330, 262].forEach((f, i) => tone(f, 0.22, 'sine', 0.035, null, i * 0.09)); },
    draw: () => tone(440, 0.18, 'sine', 0.03),
    over: () => { [523, 784, 1047, 1319].forEach((f, i) => tone(f, 0.3, 'triangle', 0.045, null, i * 0.1)); },
    bad: () => tone(200, 0.16, 'square', 0.03, 130),
    /* 라운드 연출용 */
    flip: () => { tone(760, 0.05, 'square', 0.02); tone(1040, 0.05, 'triangle', 0.018, null, 0.06); },
    slide: () => { tone(420, 0.16, 'sine', 0.03, 720); },
    suspense: () => { tone(196, 0.62, 'sine', 0.022, 392); tone(294, 0.5, 'triangle', 0.012, 588, 0.05); },
    clash: () => { tone(150, 0.2, 'sawtooth', 0.05, 80); tone(1400, 0.07, 'square', 0.014, 700); },
    zero: () => { [880, 660, 990, 1320, 660, 1480].forEach((f, i) => tone(f, 0.18, 'square', 0.035, null, i * 0.06)); },
    early: () => { [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => tone(f, 0.3, 'triangle', 0.05, null, i * 0.08)); },
    count: () => tone(1180, 0.04, 'square', 0.012),
    /* 십이장기 */
    tgMove: () => { tone(520, 0.08, 'triangle', 0.035, 640); },
    tgCapture: () => { tone(240, 0.16, 'sawtooth', 0.045, 120); tone(900, 0.08, 'square', 0.02, null, 0.05); },
    tgSelect: () => tone(880, 0.045, 'sine', 0.02),
    tgCheck: () => { [740, 990, 740].forEach((f, i) => tone(f, 0.12, 'square', 0.03, null, i * 0.09)); },
    tgTry: () => { [392, 523, 659, 784].forEach((f, i) => tone(f, 0.26, 'triangle', 0.045, null, i * 0.1)); },
    tgWin: () => { [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.28, 'triangle', 0.05, null, i * 0.08)); },
  };
  function updateSoundBtn() {
    for (const id of ['#btnSound', '#gSound', '#tgSound']) {
      const el = $(id);
      if (el) { el.textContent = PREF.muted ? '🔇' : '🔊'; el.classList.toggle('off', PREF.muted); }
    }
  }

  /* ---------------------------------------------------------
     계정 · 프로필
     --------------------------------------------------------- */
  const PROF_KEY = 'minigame.profiles.v1';
  let ACC = null;
  let PROF = null;

  function emptyProfile() {
    return {
      nick: '', played: 0, wins: 0, losses: 0, draws: 0,
      duel: { played: 0, wins: 0, losses: 0, draws: 0 },
      ai: { played: 0, wins: 0, losses: 0, draws: 0 },
      rounds: 0, roundWins: 0,
      byColor: { black: { rounds: 0, wins: 0 }, white: { rounds: 0, wins: 0 } },
      streak: 0, bestStreak: 0, early5: 0, zeroCatch: 0, zeroCaught: 0, bestScore: 0,
      recent: [], since: Date.now(), lastAt: 0, tutoSeen: false, aiLevel: 'normal',
      aiGame: 'bw', tgTutoSeen: false,
      tg: {
        played: 0, wins: 0, losses: 0, draws: 0,
        tryWins: 0, captureWins: 0, tryLost: 0, captureLost: 0,
        vsAI: { played: 0, wins: 0, losses: 0, draws: 0 },
        vsDuel: { played: 0, wins: 0, losses: 0, draws: 0 },
        recent: [], streak: 0, bestStreak: 0, aiLevel: 'normal',
      },
    };
  }
  function num(v) { return Number.isFinite(Number(v)) ? Math.max(0, Math.round(Number(v))) : 0; }
  function normProfile(raw) {
    const p = emptyProfile();
    if (!raw || typeof raw !== 'object') return p;
    ['played', 'wins', 'losses', 'draws', 'rounds', 'roundWins', 'streak', 'bestStreak', 'early5', 'zeroCatch', 'zeroCaught', 'bestScore'].forEach((k) => { p[k] = num(raw[k]); });
    for (const m of ['duel', 'ai']) {
      const src = raw[m] || {};
      p[m] = { played: num(src.played), wins: num(src.wins), losses: num(src.losses), draws: num(src.draws) };
    }
    for (const c of ['black', 'white']) {
      const src = (raw.byColor || {})[c] || {};
      p.byColor[c] = { rounds: num(src.rounds), wins: Math.min(num(src.wins), num(src.rounds)) };
    }
    p.roundWins = Math.min(p.roundWins, p.rounds);
    p.since = num(raw.since) || Date.now();
    p.lastAt = num(raw.lastAt);
    p.nick = typeof raw.nick === 'string' ? raw.nick.slice(0, 10) : '';
    p.tutoSeen = !!raw.tutoSeen;
    p.aiLevel = ['easy', 'normal', 'hard'].includes(raw.aiLevel) ? raw.aiLevel : 'normal';
    p.aiGame = raw.aiGame === 's12' ? 's12' : 'bw';
    p.tgTutoSeen = !!raw.tgTutoSeen;
    /* 십이장기 전적 */
    const tg = raw.tg && typeof raw.tg === 'object' ? raw.tg : {};
    for (const k of ['played', 'wins', 'losses', 'draws', 'tryWins', 'captureWins', 'tryLost', 'captureLost', 'streak', 'bestStreak']) {
      p.tg[k] = num(tg[k]);
    }
    for (const k of ['vsAI', 'vsDuel']) {
      const src = tg[k] || {};
      p.tg[k] = { played: num(src.played), wins: num(src.wins), losses: num(src.losses), draws: num(src.draws) };
    }
    p.tg.aiLevel = ['easy', 'normal', 'hard'].includes(tg.aiLevel) ? tg.aiLevel : 'normal';
    p.tg.recent = Array.isArray(tg.recent) ? tg.recent
      .filter((r) => r && ['w', 'l', 'd'].includes(r.r) && ['duel', 'ai'].includes(r.m))
      .slice(0, 20)
      .map((r) => ({
        m: r.m, r: r.r, s: String(r.s || '').slice(0, 12), at: num(r.at),
        why: typeof r.why === 'string' ? r.why.slice(0, 8) : '',
        g: Array.isArray(r.g) ? r.g.slice(0, 80).map((x) => ({
          n: num(x && x.n), seat: x && x.seat === 'p2' ? 'p2' : 'p1',
          piece: typeof (x && x.piece) === 'string' ? x.piece.slice(0, 4) : '',
          type: x && x.type === 'drop' ? 'drop' : 'move',
          from: num(x && x.from), to: num(x && x.to),
          capture: typeof (x && x.capture) === 'string' ? x.capture.slice(0, 4) : '',
          try: !!(x && x.try), promoted: !!(x && x.promoted),
        })) : undefined,
      })) : [];
    p.recent = Array.isArray(raw.recent) ? raw.recent
      .filter((r) => r && ['w', 'l', 'd'].includes(r.r) && ['duel', 'ai'].includes(r.m))
      .slice(0, 20)
      .map((r) => ({
        m: r.m, r: r.r, s: String(r.s || '').slice(0, 10), at: num(r.at), me: r.me === 'p2' ? 'p2' : 'p1',
        g: Array.isArray(r.g) ? r.g.slice(0, 9).map((x) => ({
          rd: num(x && x.rd),
          lead: x && x.lead === 'p2' ? 'p2' : 'p1',
          mine: num(x && x.mine) % 9, opp: num(x && x.opp) % 9,
          res: ['w', 'l', 'd'].includes(x && x.res) ? x.res : 'd',
          zc: !!(x && x.zc),
        })) : undefined,
      })) : [];
    return p;
  }
  function readProfiles() {
    try { return JSON.parse(localStorage.getItem(PROF_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function writeProfiles(all) {
    try { localStorage.setItem(PROF_KEY, JSON.stringify(all)); } catch (e) { /* ignore */ }
  }
  function loadProfile(id) {
    const p = normProfile((readProfiles() || {})[id]);
    if (!p.since) p.since = Date.now();
    return p;
  }
  function saveProfile() {
    if (!ACC || !PROF) return;
    PROF.nick = ACC.nick;
    const all = readProfiles() || {};
    all[ACC.id] = PROF;
    writeProfiles(all);
  }

  function winRateOf(p) { return p.played ? Math.round((p.wins / p.played) * 100) : 0; }
  function roundRateOf(part) { return part.rounds ? Math.round((part.wins / part.rounds) * 100) : 0; }

  /* ---------------------------------------------------------
     화면 전환
     --------------------------------------------------------- */
  const SCREENS = ['scAccount', 'scHome', 'scDuel', 'scLobby', 'scWait', 'scGame', 'scTg'];
  let screen = '';
  function go(name) {
    screen = name;
    for (const id of SCREENS) {
      const el = document.getElementById(id);
      if (!el) continue;
      const on = id === name;
      el.classList.toggle('on', on);
      el.hidden = !on;
    }
    document.body.dataset.screen = name;
    if (name === 'scLobby') { renderLobby(); ensureNet(); }
    if (name === 'scWait') renderWait();
    if (name === 'scHome') renderHome();
    if (name === 'scTg') renderS12();
    else { const tb = $('#tgBoard'); if (tb) tb.innerHTML = ''; }
    window.scrollTo && window.scrollTo(0, 0);
  }
  function toast(msg, bad) {
    const el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.className = 'toast show' + (bad ? ' bad' : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { el.className = 'toast'; }, 2600);
  }
  function notice(text, cb) {
    $('#noticeText').textContent = text;
    $('#modalNotice').hidden = false;
    $('#noticeOk').onclick = () => { $('#modalNotice').hidden = true; if (cb) cb(); };
  }
  const openModal = (id) => { const m = document.getElementById(id); if (m) m.hidden = false; };
  const closeModal = (id) => { const m = document.getElementById(id); if (m) m.hidden = true; };

  function setNetPill(el, s) {
   if (!el) return;
    const label = s === 'on' ? '연결됨' : s === 'connecting' ? '연결 중…' : s === 'fail' ? '연결 실패' : s === 'off' ? '끊김' : '대기';
    el.textContent = label;
    el.className = 'netpill ' + (s === 'on' ? 'on' : s === 'connecting' ? '' : 'off');
  }
  function renderNetPills(s) {
    ['#netPill', '#duelNet', '#lobbyNet', '#waitNet'].forEach((id) => setNetPill($(id), s));
  }

  /* ---------------------------------------------------------
     계정 화면
     --------------------------------------------------------- */
  let acctTab = 'login';
  function showAccountScreen(tab) {
    AIG.on = false;
    if (tab) acctTab = tab;
    const list = Store.list();
    if (!list.length) acctTab = 'create';
    go('scAccount');
    renderAccountScreen();
    $('#acctNick').value = ACC ? ACC.nick : '';
    $('#acctPw').value = '';
    $('#acctPw2').value = '';
    setTimeout(() => {
      const field = acctTab === 'create' ? $('#acctNick') : ($('#acctNick').value ? $('#acctPw') : $('#acctNick'));
      if (field) field.focus();
    }, 80);
  }
  function renderAccountScreen() {
    const list = Store.list();
    $$('#acctTabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === acctTab));
    $('#acctPw2Field').hidden = acctTab !== 'create';
    $('#acctGo').textContent = acctTab === 'create' ? '계정 만들기' : '로그인';
    $('#acctLead').textContent = acctTab === 'create'
      ? '닉네임과 비밀번호만 정하면 바로 시작합니다.'
      : '계정으로 로그인하면 전적이 계정에 쌓입니다.';
    $('#acctPw').setAttribute('autocomplete', acctTab === 'create' ? 'new-password' : 'current-password');
    const others = $('#acctOthers');
    const box = $('#acctList');
    if (list.length) {
      others.hidden = false;
      box.innerHTML = list.map((a) => `<button type="button" data-id="${esc(a.id)}" data-nick="${esc(a.nick)}">${esc(a.nick)}${a.current ? ' · 사용 중' : ''}</button>`).join('');
      $$('#acctList button').forEach((b) => {
        b.onclick = () => {
          acctTab = 'login';
          renderAccountScreen();
          $('#acctNick').value = b.dataset.nick;
          $('#acctPw').value = '';
          $('#acctErr').textContent = '';
          $('#acctPw').focus();
        };
      });
    } else {
      others.hidden = true;
      box.innerHTML = '';
    }
    setErr('');
  }
  function setErr(text, ok) {
    const el = $('#acctErr');
    if (!el) return;
    el.textContent = text || '';
    el.classList.toggle('ok', !!ok);
  }

  async function submitAccount() {
    const nick = $('#acctNick').value;
    const pw = $('#acctPw').value;
    $('#acctGo').disabled = true;
    try {
      if (acctTab === 'create') {
        const pw2 = $('#acctPw2').value;
        if (pw !== pw2) { setErr('비밀번호 확인이 맞지 않습니다.'); $('#acctGo').disabled = false; return; }
        const r = await Store.create(nick, pw);
        if (r.err) { setErr(r.err); sfx.bad(); return; }
        enterAccount(r.account, true);
      } else {
        const r = await Store.login(nick, pw);
        if (r.err) { setErr(r.err); sfx.bad(); return; }
        enterAccount(r.account, false);
      }
    } catch (e) {
      setErr('계정 처리 중 문제가 생겼습니다: ' + (e && e.message ? e.message : e));
    } finally {
      $('#acctGo').disabled = false;
    }
  }

  function enterAccount(acc, isNew) {
    ACC = acc;
    PROF = loadProfile(acc.id);
    PROF.nick = acc.nick;
    if (!PROF.since) PROF.since = Date.now();
    saveProfile();
    Net.setNick(ACC.nick);
    renderNetPills(Net.status);
    go('scHome');
    ensureNet();
    if (isNew) toast(acc.nick + ' 계정을 만들었습니다. 첫 게임은 AI 연습으로 시작해 보세요.');
    else toast(acc.nick + '님, 다시 오셨네요.');
  }

  function logoutAccount() {
    saveProfile();
    leaveRoom(true);
    Store.logout();
    ACC = null; PROF = null;
    try { Net.disconnect(); } catch (e) { /* ignore */ }
    closeModal('modalAccount');
    showAccountScreen('login');
    toast('로그아웃했습니다.');
  }

  /* ---------------------------------------------------------
     홈
     --------------------------------------------------------- */
  function renderHome() {
    if (!ACC || !PROF) return;
    $('#homeNick').textContent = ACC.nick;
    $('#homeRate').textContent = winRateOf(PROF) + '%';
    const hs = $('#heroStats');
    if (hs) {
      const rate = winRateOf(PROF);
      hs.innerHTML = [
        { lab: '총 전적', val: PROF.played + '판' },
        { lab: '승 / 패 / 무', val: `${PROF.wins}·${PROF.losses}·${PROF.draws}` },
        { lab: '승률', val: rate + '%' },
        { lab: '현재 연승', val: PROF.streak + '연승' },
      ].map((x) => `<div class="hs"><span>${x.lab}</span><b>${x.val}</b></div>`).join('');
    }
    const rec = (PROF.recent || []).slice(0, 3);
    const box = $('#homeRecent');
    if (box) {
      box.innerHTML = rec.length ? rec.map((r) => `<div class="hf-line">
        <span class="hf-res ${r.r}">${r.r === 'w' ? '승' : r.r === 'l' ? '패' : '무'}</span>
        <span class="hf-mode">${r.m === 'duel' ? '1대1' : 'AI'}</span>
        <span class="hf-score">${esc(r.s)}</span>
        <span class="hf-at">${fmtAt(r.at)}</span>
      </div>`).join('') : '<div class="hf-empty">아직 경기 기록이 없습니다 · AI 연습으로 첫 판을 해 보세요.</div>';
      const note = $('#recentNote');
      if (note) note.textContent = PROF.played ? `전체 ${PROF.played}판` : '';
    }
    updateSoundBtn();
  }

  /* ---------------------------------------------------------
     통계
     --------------------------------------------------------- */
  function statBlocksBW() {
    const p = PROF;
    const rate = winRateOf(p);
    const duelRate = p.duel.played ? Math.round((p.duel.wins / p.duel.played) * 100) : 0;
    const aiRate = p.ai.played ? Math.round((p.ai.wins / p.ai.played) * 100) : 0;
    const blk = p.byColor.black, wht = p.byColor.white;
    const rows = [];
    rows.push(`<div class="st-hero">
      <div class="st-cell"><span>총 판수</span><b>${p.played}</b></div>
      <div class="st-cell"><span>승리</span><b>${p.wins}</b></div>
      <div class="st-cell"><span>무승부</span><b>${p.draws}</b></div>
      <div class="st-cell"><span>패배</span><b>${p.losses}</b></div>
    </div>`);
    rows.push(`<div class="st-block"><h3>승률 <em>${p.played ? '최근 기록 포함' : '아직 기록 없음'}</em></h3>
      <div class="st-rows">
        <div class="st-row"><span class="sr-lab">전체 승률</span><span class="sr-bar"><i style="width:${rate}%"></i></span><span class="sr-val">${rate}%</span></div>
        <div class="st-row"><span class="sr-lab">1대1 승률</span><span class="sr-bar alt"><i style="width:${duelRate}%"></i></span><span class="sr-val">${duelRate}% (${p.duel.wins}-${p.duel.losses})</span></div>
        <div class="st-row"><span class="sr-lab">AI 승률</span><span class="sr-bar alt"><i style="width:${aiRate}%"></i></span><span class="sr-val">${aiRate}% (${p.ai.wins}-${p.ai.losses})</span></div>
      </div></div>`);
    rows.push(`<div class="st-block"><h3>연승 <em>무승부는 끊기지 않습니다</em></h3>
      <div class="st-hero">
        <div class="st-cell"><span>현재 연승</span><b>${p.streak}</b></div>
        <div class="st-cell"><span>최고 연승</span><b>${p.bestStreak}</b></div>
        <div class="st-cell"><span>5승 조기승</span><b>${p.early5}</b></div>
        <div class="st-cell"><span>최고 점수</span><b>${p.bestScore}</b></div>
      </div></div>`);
    rows.push(`<div class="st-block"><h3>라운드 · 타일 색 <em>내가 낸 타일 기준</em></h3>
      <div class="st-rows">
        <div class="st-row"><span class="sr-lab">총 라운드</span><span class="sr-val" style="flex:1;text-align:left">${p.rounds}라운드 · ${p.roundWins}승</span></div>
        <div class="st-row"><span class="sr-lab">흑 (0·2·4·6·8)</span><span class="sr-bar"><i style="width:${roundRateOf(blk)}%"></i></span><span class="sr-val">${roundRateOf(blk)}% (${blk.wins}/${blk.rounds})</span></div>
        <div class="st-row"><span class="sr-lab">백 (1·3·5·7)</span><span class="sr-bar"><i style="width:${roundRateOf(wht)}%"></i></span><span class="sr-val">${roundRateOf(wht)}% (${wht.wins}/${wht.rounds})</span></div>
      </div></div>`);
    rows.push(`<div class="st-block"><h3>특수 기록 <em>0은 8을 이깁니다</em></h3>
      <div class="st-hero">
        <div class="st-cell"><span>0으로 8 잡기</span><b>${p.zeroCatch}</b></div>
        <div class="st-cell"><span>8이 0에 잡힘</span><b>${p.zeroCaught}</b></div>
        <div class="st-cell"><span>1대1 판수</span><b>${p.duel.played}</b></div>
        <div class="st-cell"><span>AI 판수</span><b>${p.ai.played}</b></div>
      </div></div>`);
    const rec = (p.recent || []).slice(0, 8);
    rows.push(`<div class="st-block"><h3>최근 경기 <em>${rec.length ? '최근 ' + rec.length + '판 · 복기 가능' : ''}</em></h3>
      <div class="st-recent">${rec.length ? rec.map((r, i) => `<div class="sr-line">
        <span class="srl-res ${r.r}">${r.r === 'w' ? '승' : r.r === 'l' ? '패' : '무'}</span>
        <span class="srl-mode">${r.m === 'duel' ? '1대1' : 'AI'}</span>
        <span class="srl-score">${esc(r.s)}</span>
        <span class="srl-at">${fmtAt(r.at)}</span>
        ${arrayRounds(r).length ? `<button class="srl-rev" type="button" data-review="${i}">복기</button>` : '<span class="srl-norev">기록 없음</span>'}
      </div>`).join('') : '<div class="st-empty">아직 경기 기록이 없습니다. 한 판 해 보세요.</div>'}</div></div>`);
    return rows.join('');
  }

  /* ---------------------------------------------------------
     십이장기 통계
     --------------------------------------------------------- */
  function tgRateOf(part) { return part.played ? Math.round((part.wins / part.played) * 100) : 0; }
  function statBlocksTG() {
    const t = PROF.tg;
    const rate = tgRateOf(t);
    const rows = [];
    rows.push(`<div class="st-hero">
      <div class="st-cell"><span>총 판수</span><b>${t.played}</b></div>
      <div class="st-cell"><span>승리</span><b>${t.wins}</b></div>
      <div class="st-cell"><span>무승부</span><b>${t.draws}</b></div>
      <div class="st-cell"><span>패배</span><b>${t.losses}</b></div>
    </div>`);
    rows.push(`<div class="st-block"><h3>승률 <em>십이장기</em></h3>
      <div class="st-rows">
        <div class="st-row"><span class="sr-lab">전체 승률</span><span class="sr-bar"><i style="width:${rate}%"></i></span><span class="sr-val">${rate}%</span></div>
        <div class="st-row"><span class="sr-lab">1대1 승률</span><span class="sr-bar alt"><i style="width:${tgRateOf(t.vsDuel)}%"></i></span><span class="sr-val">${tgRateOf(t.vsDuel)}% (${t.vsDuel.wins}-${t.vsDuel.losses})</span></div>
        <div class="st-row"><span class="sr-lab">AI 승률</span><span class="sr-bar alt"><i style="width:${tgRateOf(t.vsAI)}%"></i></span><span class="sr-val">${tgRateOf(t.vsAI)}% (${t.vsAI.wins}-${t.vsAI.losses})</span></div>
      </div></div>`);
    rows.push(`<div class="st-block"><h3>이기는 길 <em>트라이 · 왕 포획</em></h3>
      <div class="st-hero">
        <div class="st-cell"><span>트라이 승</span><b>${t.tryWins}</b></div>
        <div class="st-cell"><span>왕 포획 승</span><b>${t.captureWins}</b></div>
        <div class="st-cell"><span>트라이에 패</span><b>${t.tryLost}</b></div>
        <div class="st-cell"><span>왕을 잃고 패</span><b>${t.captureLost}</b></div>
      </div></div>`);
    rows.push(`<div class="st-block"><h3>연승 <em>무승부는 끊기지 않습니다</em></h3>
      <div class="st-hero">
        <div class="st-cell"><span>현재 연승</span><b>${t.streak}</b></div>
        <div class="st-cell"><span>최고 연승</span><b>${t.bestStreak}</b></div>
        <div class="st-cell"><span>1대1 판수</span><b>${t.vsDuel.played}</b></div>
        <div class="st-cell"><span>AI 판수</span><b>${t.vsAI.played}</b></div>
      </div></div>`);
    const rec = (t.recent || []).slice(0, 8);
    rows.push(`<div class="st-block"><h3>최근 경기 <em>${rec.length ? '최근 ' + rec.length + '판 · 복기 가능' : ''}</em></h3>
      <div class="st-recent">${rec.length ? rec.map((r, i) => `<div class="sr-line">
        <span class="srl-res ${r.r}">${r.r === 'w' ? '승' : r.r === 'l' ? '패' : '무'}</span>
        <span class="srl-mode">${r.m === 'duel' ? '1대1' : 'AI'}</span>
        <span class="srl-score">${esc(r.s)}</span>
        <span class="srl-at">${r.why ? esc(r.why) + ' · ' : ''}${fmtAt(r.at)}</span>
        ${Array.isArray(r.g) && r.g.length ? `<button class="srl-rev" type="button" data-tgreview="${i}">복기</button>` : ''}
      </div>`).join('') : '<div class="st-empty">아직 십이장기 기록이 없습니다. 한 판 해 보세요.</div>'}</div></div>`);
    rows.push(`<p class="st-note">십이장기 전적은 흑과 백과 따로 쌓입니다. 홈의 <b>AI 연습 · 1대1</b>에서 십이장기를 고르세요.</p>`);
    return rows.join('');
  }

  let statTab = 'bw';
  function openStats(tab) {
    if (!ACC) return showAccountScreen();
    saveProfile();
    if (tab) statTab = tab;
    $('#statsNick').textContent = ACC.nick + '님';
    const tabs = $('#statsTabs');
    if (tabs) {
      tabs.innerHTML = `<button type="button" data-stat="bw" class="${statTab === 'bw' ? 'on' : ''}">흑과 백</button>
        <button type="button" data-stat="s12" class="${statTab === 's12' ? 'on' : ''}">십이장기</button>`;
      tabs.querySelectorAll('[data-stat]').forEach((b) => {
        b.onclick = () => { statTab = b.dataset.stat; openStats(statTab); };
      });
    }
    $('#statsBody').innerHTML = statTab === 's12' ? statBlocksTG() : statBlocksBW();
    bindStatReviews();
    openModal('modalStats');
  }
  function bindStatReviews() {
    const body = $('#statsBody');
    if (!body) return;
    body.querySelectorAll('[data-review]').forEach((b) => {
      b.onclick = () => {
        const r = (PROF.recent || [])[Number(b.dataset.review)];
        if (!r) return;
        openReviewGame(r, 'bw');
      };
    });
    body.querySelectorAll('[data-tgreview]').forEach((b) => {
      b.onclick = () => {
        const r = (PROF.tg.recent || [])[Number(b.dataset.tgreview)];
        if (!r) return;
        openReviewGame(r, 's12');
      };
    });
  }

  /* ---------------------------------------------------------
     저장 코드
     --------------------------------------------------------- */
  function openSaveCode() {
    if (!ACC) return showAccountScreen();
    saveProfile();
    $('#saveOut').value = AK.pack({ v: 1, t: Date.now(), n: ACC.nick, s: ACC.salt, h: ACC.hash, c: ACC.created, p: PROF }, 'MG1');
    $('#saveIn').value = '';
    setSaveMsg('');
    openModal('modalSave');
  }
  function setSaveMsg(text, bad) {
    const el = $('#saveMsg');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'cp-msg' + (bad ? ' bad' : '');
  }
  async function copySaveCode() {
    const out = $('#saveOut');
    if (!out) return;
    try {
      await navigator.clipboard.writeText(out.value);
      setSaveMsg('저장 코드를 복사했습니다. 메모·카톡 등 안전한 곳에 보관하세요.');
    } catch (e) {
      out.focus(); out.select();
      setSaveMsg('복사가 막혀 있습니다 — 코드가 선택되었으니 직접 복사해 주세요.', true);
    }
  }
  function importSaveCode() {
    const r = AK.unpack($('#saveIn').value, 'MG1');
    if (r.err) { setSaveMsg(r.err, true); return; }
    const d = r.data;
    if (d.v !== 1) { setSaveMsg('이 버전에서 읽을 수 없는 코드입니다.', true); return; }
    if (!d.n || !d.s || !d.h) { setSaveMsg('계정 정보가 담기지 않은 코드입니다.', true); return; }
    const adopted = Store.adopt(d);
    if (adopted.err) { setSaveMsg(adopted.err, true); return; }
    ACC = adopted.account;
    PROF = normProfile(d.p);
    PROF.nick = ACC.nick;
    saveProfile();
    Net.setNick(ACC.nick);
    closeModal('modalSave');
    closeModal('modalAccount');
    go('scHome');
    renderHome();
    toast(`${ACC.nick} 계정을 불러왔습니다 · 전적 ${PROF.played}판`);
  }

  /* ---------------------------------------------------------
     계정 관리 모달
     --------------------------------------------------------- */
  function openAccountModal() {
    if (!ACC) return showAccountScreen();
    const list = Store.list();
    const body = $('#accountBody');
    body.innerHTML = `
      <div class="acc-me">
        <span class="am-av">👤</span>
        <span class="am-info"><b class="am-nm">${esc(ACC.nick)}</b>
          <span class="am-sub">전적 ${PROF.played}판 · 승률 ${winRateOf(PROF)}% · ${fmtAt(ACC.created)} 생성</span></span>
      </div>
      <label class="field"><span>닉네임 변경</span>
        <input id="accRename" type="text" maxlength="10" value="${esc(ACC.nick)}" aria-label="새 닉네임">
      </label>
      <div class="rowbtns" style="padding:0;border:0;justify-content:flex-start">
        <button class="btn ghost" id="accRenameGo" type="button" style="min-width:0;padding:8px 14px">닉네임 저장</button>
      </div>
      <div class="acc-list" style="margin-top:16px">
        <div class="ao-head">이 기기의 계정 ${list.length}개</div>
        ${list.map((a) => `<div class="acc-row">
          <b>${esc(a.nick)}</b>
          ${a.current ? '<span class="acc-cur">사용 중</span>' : `<button type="button" data-switch="${esc(a.id)}">전환</button>`}
          <span>${fmtAt(a.seen)}</span>
        </div>`).join('')}
      </div>
      <div class="acc-actions">
        <button class="btn ghost" id="accSave" type="button">저장 코드로 옮기기</button>
        <button class="btn ghost" id="accLogout" type="button">로그아웃</button>
        <button class="btn ghost" id="accNew" type="button">새 계정 만들기</button>
      </div>`;
    openModal('modalAccount');
    body.querySelector('#accRenameGo').onclick = () => {
      const r = Store.rename(ACC.id, $('#accRename').value);
      if (r.err) { toast(r.err, true); return; }
      ACC = Store.get(ACC.id);
      PROF.nick = ACC.nick; saveProfile();
      Net.setNick(ACC.nick);
      renderHome(); openAccountModal();
      toast('닉네임을 바꿨습니다: ' + ACC.nick);
    };
    body.querySelectorAll('[data-switch]').forEach((b) => {
      b.onclick = async () => {
        const id = b.dataset.switch;
        const a = Store.get(id);
        if (!a) return;
        closeModal('modalAccount');
        leaveRoom(true);
        Store.touch(a);
        enterAccount(a, false);
        openModal('modalAccount');
      };
    });
    body.querySelector('#accSave').onclick = () => { closeModal('modalAccount'); openSaveCode(); };
    body.querySelector('#accLogout').onclick = logoutAccount;
    body.querySelector('#accNew').onclick = () => {
      closeModal('modalAccount');
      saveProfile();
      leaveRoom(true);
      Store.logout();
      ACC = null; PROF = null;
      showAccountScreen('create');
    };
  }

  /* ---------------------------------------------------------
     게임 방법 · 튜토리얼
     --------------------------------------------------------- */
  const GUIDE_HTML = `
    <div class="tuto-hero"><span class="th-tile black">0</span><span class="th-tile white">7</span><span class="th-tile black">8</span></div>
    <h3>흑과 백 한눈에</h3>
    <ul class="tuto-list">
      <li><i>1</i><span>두 사람 모두 <b>0~8 숫자 타일 9장</b>을 가집니다. 짝수(0·2·4·6·8)는 <b>흑 5장</b>, 홀수(1·3·5·7)는 <b>백 4장</b>입니다.</span></li>
      <li><i>2</i><span><b>선(先)</b>이 타일 1장을 비공개로 냅니다. <b>후(後)</b>는 그 타일의 <b>색(흑/백)만</b> 보고 자기 타일 1장을 고릅니다.</span></li>
      <li><i>3</i><span>두 타일의 <b>숫자는 공개되지 않습니다.</b> 라운드의 <b>승/패/무</b>만 공개되고, 더 큰 숫자를 낸 쪽이 <b>승점 +1</b>. 같으면 무승부(점수 없음)입니다.</span></li>
      <li><i>4</i><span><b>특수 룰 — 0은 8을 이깁니다.</b> 가장 약한 0으로 상대의 8을 잡는 한 방이 있습니다.</span></li>
      <li><i>5</i><span>쓴 타일은 다시 못 씁니다. 라운드 승자가 다음 라운드의 <b>선</b>이 되고, 무승부면 선이 그대로 유지됩니다.</span></li>
      <li><i>6</i><span><b>5승을 먼저</b> 하면 즉시 승리, 아니면 <b>9라운드</b>까지 해서 승점이 높은 쪽이 이깁니다. 4-4로 끝나면 무승부입니다.</span></li>
    </ul>
    <p style="margin-top:14px">AI 연습은 내가 낸 색과 라운드 결과를 보고 <b>상대의 남은 타일을 추론</b>해 수를 냅니다. 통계창에서 흑·백 승률, 0으로 8 잡기 기록도 확인하세요.</p>`;

  function openGuide() {
    $('#guideBody').innerHTML = GUIDE_HTML;
    openModal('modalGuide');
  }

  const TUTO_STEPS = [
    {
      h: '흑과 백은 9장의 타일 싸움',
      body: `<div class="tuto-hero"><span class="th-tile black">0</span><span class="th-tile black">2</span><span class="th-tile white">3</span><span class="th-tile black">8</span></div>
        <h3>타일 0~8, 모두 9장</h3>
        <p>두 사람이 똑같이 <b>0부터 8까지 9장</b>을 받습니다. 짝수는 <b>흑(0·2·4·6·8) 5장</b>, 홀수는 <b>백(1·3·5·7) 4장</b>입니다.<br>한 라운드에 한 장씩, 쓴 타일은 다시 쓸 수 없습니다.</p>`,
    },
    {
      h: '선은 숨기고, 후는 색만 본다',
      body: `<div class="tuto-hero"><span class="th-tile black">?</span><span class="th-tile white">?</span></div>
        <h3>선 → 후, 색만 공개</h3>
        <p><b>선</b>이 타일을 비공개로 내면, <b>후</b>는 그 타일이 <b>흑인지 백인지</b>만 봅니다. 숫자는 끝까지 공개되지 않습니다.<br>후는 그 색을 보고 자기 타일 한 장을 고릅니다.</p>
        <p class="dim">예: 상대가 흑을 냈다 → 흑은 0·2·4·6·8. 내 백 7은 0·2·4·6을 이깁니다.</p>`,
    },
    {
      h: '큰 수가 이기고, 0은 8을 잡는다',
      body: `<div class="tuto-hero"><span class="th-tile black">0</span><span class="th-tile black">8</span></div>
        <h3>승점은 1점</h3>
        <p>더 큰 숫자를 낸 쪽이 <b>+1점</b>, 같으면 <b>무승부</b>로 점수 없이 넘어갑니다.<br><b>특수 룰: 0은 8을 이깁니다.</b> 0은 약해 보이지만 8을 잡는 한 방이 있습니다.</p>`,
    },
    {
      h: '5승 선점 또는 9라운드',
      body: `<div class="tuto-hero"><span class="th-tile white">5</span><span class="th-tile black">9</span></div>
        <h3>먼저 5승이면 끝</h3>
        <p>라운드 승자가 다음 라운드의 <b>선</b>이 됩니다(무승부면 선 유지).<br><b>5승</b>을 먼저 하면 즉시 승리, 아니면 <b>9라운드</b>까지 승점이 높은 쪽이 이깁니다.</p>
        <p class="dim">타일이 줄수록 상대의 남은 패가 좁혀집니다. 기록을 잘 보세요.</p>`,
    },
  ];
  let tutoStep = 0;
  let tutoAfter = null;
  function openTuto(step, after) {
    tutoStep = clamp(step | 0, 0, TUTO_STEPS.length - 1);
    tutoAfter = typeof after === 'function' ? after : null;
    renderTuto();
    openModal('modalTuto');
  }
  function renderTuto() {
    const st = TUTO_STEPS[tutoStep];
    $('#tutoBody').innerHTML = st.body;
    $('#tutoStep').textContent = (tutoStep + 1) + ' / ' + TUTO_STEPS.length;
    $('#tutoDots').innerHTML = TUTO_STEPS.map((_, i) => `<i class="${i === tutoStep ? 'on' : ''}"></i>`).join('');
    $('#tutoPrev').disabled = tutoStep === 0;
    $('#tutoNext').textContent = tutoStep === TUTO_STEPS.length - 1 ? '시작하기' : '다음';
  }
  function endTuto(skipped) {
    closeModal('modalTuto');
    if (ACC && PROF && !PROF.tutoSeen) { PROF.tutoSeen = true; saveProfile(); }
    sfx.tap();
    const cb = tutoAfter;
    tutoAfter = null;
    if (cb) cb(skipped);
  }

  /* ---------------------------------------------------------
     AI 연습
     --------------------------------------------------------- */
  const AIG = {
    on: false, level: 'normal', seat: 'p1', game: null, ai: null,
    myTiles: [], oppTiles: [], busy: false, timer: null, recorded: false,
    flash: null, paused: false, lastTile: [],
  };
  const LEVEL_NAME = { easy: '쉬움', normal: '보통', hard: '어려움' };

  function openAIModal() {
    if (!ACC) return showAccountScreen();
    const cur = PROF.aiLevel || 'normal';
    const tgCur = PROF.tg.aiLevel || 'normal';
    let game = PROF.aiGame === 's12' ? 's12' : 'bw';
    const info = [
      { k: 'easy', ic: '🌱', t: '쉬움', d: '무작위에 가깝게 둡니다. 처음 익히기 좋습니다.' },
      { k: 'normal', ic: '🎯', t: '보통', d: '상대 패를 추론해 최선의 한 장을 냅니다.' },
      { k: 'hard', ic: '🔥', t: '어려움', d: '추론에 더해 큰 타일을 아끼고 0으로 8 잡기를 노립니다.' },
    ];
    const infoTg = [
      { k: 'easy', ic: '🌱', t: '쉬움', d: '가끔 수를 흘려둡니다. 규칙을 익히기 좋습니다.' },
      { k: 'normal', ic: '🎯', t: '보통', d: '두 수 앞을 보고 왕과 포로를 활용합니다.' },
      { k: 'hard', ic: '🔥', t: '어려움', d: '네 수 앞까지 읽고 트라이·포획을 노립니다.' },
    ];
    const renderLevels = () => {
      const list = game === 's12' ? infoTg : info;
      const sel = game === 's12' ? tgCur : cur;
      return `<div class="ai-levels">${list.map((x) => `<button class="ai-level ${x.k === sel ? 'on' : ''}" data-level="${x.k}" type="button">
          <span class="al-ic">${x.ic}</span>
          <span class="al-tx"><b>${x.t}</b><span>${x.d}</span></span>
          <span class="al-check">${x.k === sel ? '✓' : ''}</span>
        </button>`).join('')}</div>`;
    };
    const paint = () => {
      $('#aiBody').innerHTML = `
        <p style="margin:0 0 8px;font-size:12.5px;color:#95a99c">${esc(ACC.nick)}님 · 게임과 난이도를 고르면 바로 시작합니다. 선공은 무작위로 정해집니다.</p>
        <div class="ai-games">
          <button type="button" class="aig ${game === 'bw' ? 'on' : ''}" data-aig="bw"><b>흑과 백</b><span>타일 9장 · 최대 9라운드</span></button>
          <button type="button" class="aig ${game === 's12' ? 'on' : ''}" data-aig="s12"><b>십이장기</b><span>3×4 보드 · 왕을 노려라</span></button>
        </div>
        ${renderLevels()}
        <div class="rowbtns" style="border:0;padding:10px 0 0">
          <button class="btn primary big" id="aiStart" type="button">${game === 's12' ? '십이장기 시작' : '흑과 백 시작'}</button>
        </div>`;
      $$('#aiBody [data-aig]').forEach((b) => {
        b.onclick = () => { game = b.dataset.aig; PROF.aiGame = game; saveProfile(); sfx.tap(); paint(); };
      });
      $$('#aiBody .ai-level').forEach((b) => {
        b.onclick = () => {
          if (game === 's12') PROF.tg.aiLevel = b.dataset.level; else PROF.aiLevel = b.dataset.level;
          saveProfile();
          $$('#aiBody .ai-level').forEach((x) => {
            x.classList.toggle('on', x === b);
            x.querySelector('.al-check').textContent = x === b ? '✓' : '';
          });
          sfx.tap();
        };
      });
      $('#aiStart').onclick = () => {
        closeModal('modalAI');
        if (game === 's12') startTgAI(PROF.tg.aiLevel);
        else startAIGame(PROF.aiLevel);
      };
    };
    paint();
    openModal('modalAI');
  }

  function clearAITimers() {
    if (AIG.timer) { clearTimeout(AIG.timer); AIG.timer = null; }
  }

  function startAIGame(level) {
    if (!ACC) return showAccountScreen();
    leaveRoom(true);
    clearAITimers();
    AIG.on = true;
    AIG.level = level || PROF.aiLevel || 'normal';
    AIG.seat = 'p1';
    AIG.game = BW.createGame(Math.random() < 0.5 ? 'p1' : 'p2');
    AIG.ai = BW.createAI(AIG.level);
    AIG.myTiles = AIG.game.tiles.p1.slice();
    AIG.oppTiles = AIG.game.tiles.p2.slice();
    AIG.busy = false; AIG.recorded = false; AIG.flash = null; AIG.ended = false;
    AIG.paused = false;
    FX.key = '';
    fxClear();
    go('scGame');
    renderGame();
    if (!PROF.tutoSeen) {
      AIG.paused = true;
      openTuto(0, () => { AIG.paused = false; kickAI(); });
    } else {
      kickAI();
      if (AIG.game.lead === 'p2') toast('AI가 선공입니다. 상대가 낼 색을 기다리세요.');
    }
  }

  function aiView() {
    const g = AIG.game;
    return {
      mode: 'ai', seat: 'p1', round: g.round, leadSeat: g.lead,
      phase: g.phase === 'over' ? 'over' : (g.phase === 'leading' ? 'follow' : 'lead'),
      leadColor: g.pending ? g.pending.color : null,
      scores: { p1: g.scores.p1, p2: g.scores.p2 },
      over: g.over,
      myTiles: g.tiles.p1.slice(),
      oppLeft: g.tiles.p2.length,
      log: g.log.map((e) => ({ round: e.round, leadSeat: e.leadSeat, winner: e.winner, leadColor: e.leadColor })),
      names: { p1: ACC ? ACC.nick : '나', p2: 'AI · ' + LEVEL_NAME[AIG.level] },
      specs: 0, remain: 0, awaiting: g.phase === 'over' ? null : (g.phase === 'leading' ? BW.other(g.lead) : g.lead),
      status: g.phase === 'over' ? 'over' : 'playing',
    };
  }

  function kickAI() {
    const g = AIG.game;
    if (!g || AIG.paused) return;
    renderGame();
    if (g.phase === 'over') return finishAI();
    if (g.phase === 'open' && g.lead === 'p2') {
      clearAITimers();
      AIG.timer = setTimeout(aiLead, 850);
    } else if (g.phase === 'leading' && g.lead === 'p1') {
      clearAITimers();
      AIG.timer = setTimeout(aiFollow, 750);
    }
  }

  function aiLead() {
    const g = AIG.game;
    if (!g || g.phase !== 'open' || g.lead !== 'p2') return;
    const t = AIG.ai.pickLead(AIG.oppTiles);
    const r = BW.playLead(g, t);
    if (r.err) { console.warn('aiLead', r.err); return; }
    AIG.oppTiles = g.tiles.p2.slice();
    sfx.place();
    renderGame();
    toast('AI가 흑 또는 백을 냈습니다 · 색을 보고 고르세요');
  }

  function aiFollow() {
    const g = AIG.game;
    if (!g || g.phase !== 'leading' || g.lead !== 'p1') return;
    const lead = g.pending;
    const t = AIG.ai.pickFollow(AIG.oppTiles, lead.color);
    const r = BW.playFollow(g, t);
    if (r.err) { console.warn('aiFollow', r.err); return; }
    AIG.oppTiles = g.tiles.p2.slice();
    const e = r.entry;
    AIG.ai.observe(e.followTile, e.winner === 'p2' ? 'win' : e.winner === 'p1' ? 'lose' : 'draw', e.leadColor);
    afterAIRound(e);
  }

  function afterAIRound(e) {
    AIG.busy = true;
    AIG.lastTile = [e.leadTile, e.followTile];
    const me = 'p1';
    const mineLead = e.leadSeat === me;
    const mine = mineLead ? e.leadTile : e.followTile;
    const opp = mineLead ? e.followTile : e.leadTile;
    const res = e.winner === me ? 'w' : e.winner ? 'l' : 'd';
    const zc = mine === 0 && opp === 8;
    const scoreAfter = AIG.game.scores.p1;
    const oppAfter = AIG.game.scores.p2;
    AIG.flash = {
      round: e.round,
      text: res === 'w' ? '승리 +1' : res === 'l' ? '패배' : '무승부',
      kind: res === 'w' ? 'win' : res === 'l' ? 'lose' : 'draw',
    };
    clearAITimers();
    runRoundFx({
      round: e.round,
      leftLabel: '나', rightLabel: 'AI',
      leftColor: BW.colorOf(mine), rightColor: BW.colorOf(opp),
      leftTile: mine, rightTile: opp,
      resultText: zc ? '0으로 8 잡기!' : (res === 'w' ? '승리 +1' : res === 'l' ? '패배' : '무승부'),
      resultKind: res === 'w' ? 'win' : res === 'l' ? 'lose' : 'draw',
      zc,
      scoreEl: $('#plMeScore'), scoreFrom: scoreAfter - (res === 'w' ? 1 : 0), scoreTo: scoreAfter,
      oppEl: $('#plOppScore'), oppFrom: oppAfter - (res === 'l' ? 1 : 0), oppTo: oppAfter,
    });
    renderGame();
    afterFx(() => {
      AIG.busy = false;
      AIG.flash = null;
      if (AIG.game.phase === 'over') finishAI();
      else kickAI();
    }, 60);
  }

  function aiHumanPlay(tile) {
    const g = AIG.game;
    if (!g || AIG.busy || AIG.paused) return;
    if (g.phase === 'open' && g.lead === 'p1') {
      const r = BW.playLead(g, tile);
      if (r.err) return;
      AIG.myTiles = g.tiles.p1.slice();
      sfx.place();
      renderGame();
      kickAI();
      return;
    }
    if (g.phase === 'leading' && g.lead === 'p2') {
      const lead = g.pending;
      const r = BW.playFollow(g, tile);
      if (r.err) return;
      AIG.myTiles = g.tiles.p1.slice();
      const e = r.entry;
      AIG.ai.observe(e.leadTile, e.winner === 'p2' ? 'win' : e.winner === 'p1' ? 'lose' : 'draw', null);
      afterAIRound(e);
    }
  }

  function finishAI() {
    const g = AIG.game;
    if (!g || !g.over || AIG.ended) return;
    AIG.ended = true;
    renderGame();
    if (!AIG.recorded) {
      AIG.recorded = true;
      recordFromGame('ai', 'p1', g);
    }
    sfx.over();
    showResult(aiView(), { mode: 'ai' });
  }

  /* ---------------------------------------------------------
     전적 기록
     --------------------------------------------------------- */
  function recordFromGame(mode, seat, g) {
    const over = g.over;
    if (!over) return;
    const mine = over.scores[seat];
    const theirs = over.scores[BW.other(seat)];
    const rounds = g.log.map((e) => {
      const mineLead = e.leadSeat === seat;
      const myTile = mineLead ? e.leadTile : e.followTile;
      const oppTile = mineLead ? e.followTile : e.leadTile;
      return {
        tile: myTile, won: e.winner === seat,
        zeroCatch: myTile === 0 && oppTile === 8, zeroCaught: myTile === 8 && oppTile === 0,
        rd: e.round, lead: e.leadSeat, mine: myTile, opp: oppTile,
        res: e.winner === seat ? 'w' : e.winner ? 'l' : 'd',
        zc: myTile === 0 && oppTile === 8,
      };
    });
    applyRecord(mode, {
      result: over.winner === seat ? 'w' : over.winner === 'draw' ? 'd' : 'l',
      mine, theirs, reason: over.reason, rounds, seat,
    });
  }

  function applyRecord(mode, data) {
    if (!PROF) return;
    const p = PROF;
    const resKey = data.result === 'w' ? 'wins' : data.result === 'l' ? 'losses' : 'draws';
    p.played += 1;
    p[resKey] += 1;
    p[mode].played += 1;
    p[mode][resKey] += 1;
    let zeroCatch = 0, zeroCaught = 0;
    (data.rounds || []).forEach((r) => {
      const color = BW.colorOf(r.tile);
      p.rounds += 1;
      p.byColor[color].rounds += 1;
      if (r.won) { p.roundWins += 1; p.byColor[color].wins += 1; }
      if (r.zeroCatch) zeroCatch += 1;
      if (r.zeroCaught) zeroCaught += 1;
    });
    p.zeroCatch += data.zeroCatch != null ? data.zeroCatch : zeroCatch;
    p.zeroCaught += data.zeroCaught != null ? data.zeroCaught : zeroCaught;
    if (data.reason === 'early' && data.result === 'w') p.early5 += 1;
    if (data.mine > p.bestScore) p.bestScore = data.mine;
    if (data.result === 'w') { p.streak += 1; p.bestStreak = Math.max(p.bestStreak, p.streak); }
    else if (data.result === 'l') p.streak = 0;
    p.lastAt = Date.now();
    p.recent.unshift({
      m: mode, r: data.result, s: `${data.mine}-${data.theirs}`, at: Date.now(), me: data.seat || 'p1',
      g: (data.rounds || []).map((r) => ({ rd: r.rd, lead: r.lead, mine: r.mine, opp: r.opp, res: r.res, zc: !!r.zc })),
    });
    p.recent = p.recent.slice(0, 20);
    saveProfile();
    if (screen === 'scHome') renderHome();
  }

  /* ---------------------------------------------------------
     결과 모달
     --------------------------------------------------------- */
  let resultCtx = null;
  function reasonText(reason) {
    if (reason === 'early') return '5승 선점';
    if (reason === 'rounds') return '9라운드 종료';
    if (reason === 'decided') return '승부 확정';
    return '경기 종료';
  }
  function showResult(view, ctx) {
    resultCtx = Object.assign({}, ctx || {});
    const over = view.over || { winner: 'draw', scores: view.scores, reason: 'rounds' };
    const me = view.seat;
    const iWon = over.winner === me;
    const draw = over.winner === 'draw';
    /* 복기용 라운드 기록 — 경기가 완전히 끝난 뒤에만 만든다 */
    if (!resultCtx.rounds) {
      if (AIG.on && AIG.game) resultCtx.rounds = reviewRoundsFromGame(AIG.game, 'p1');
      else if (!AIG.on && MP.pub) resultCtx.rounds = reviewRoundsFromMP(me);
    }
    const hero = $('#resultHero');
    if (hero) {
      hero.className = 'result-hero' + (iWon ? ' win' : draw ? ' draw' : ' lose')
        + (over.reason === 'early' ? ' early' : '')
        + ((resultCtx.rounds || []).some((r) => r.zc && r.res === 'w') ? ' zero' : '');
    }
    $('#rhBadge').textContent = draw ? '무승부' : iWon ? '승리' : '패배';
    $('#resultTitle').textContent = `${over.scores[me]} : ${over.scores[BW.other(me)]}`;
    $('#resultSub').textContent = reasonText(over.reason)
      + (over.reason === 'early' ? ' · 5승 조기 승리!' : '')
      + ((resultCtx.rounds || []).some((r) => r.zc && r.res === 'w') ? ' · 0으로 8 잡기!' : '');
    const p = PROF;
    const rounds = Array.isArray(view.log) ? view.log.length : 0;
    const myRoundWins = (view.log || []).filter((e) => e.winner === me).length;
    const lines = [
      { lab: '라운드', val: `${rounds}라운드 · ${myRoundWins}승`, cls: '' },
      { lab: '이번 판 총 전적', val: `${p.wins}승 ${p.draws}무 ${p.losses}패`, cls: '' },
      { lab: '승률', val: winRateOf(p) + '%', cls: '' },
      { lab: '현재 연승', val: p.streak + '연승', cls: p.streak ? 'good' : '' },
    ];
    if (p.zeroCatch) lines.push({ lab: '0으로 8 잡기', val: '누적 ' + p.zeroCatch + '회', cls: 'good' });
    $('#resultBody').innerHTML = lines.map((l) => `<div class="rb-line ${l.cls}"><span>${l.lab}</span><b>${l.val}</b></div>`).join('')
      + (ctx && ctx.mode === 'mp' && MP.role !== 'spec'
        ? `<div class="rb-line" id="rematchLine"><span>다시 하기</span><b id="rematchVal">…</b></div>` : '');
    const rv = $('#resultReview');
    if (rv) {
      const has = (resultCtx.rounds || []).length > 0;
      rv.hidden = !has;
      rv.textContent = '복기 보기';
    }
    $('#resultAgain').textContent = ctx && ctx.mode === 'mp' ? '다시 하기' : '다시 하기';
    $('#resultAgain').disabled = false;
    openModal('modalResult');
    if (over.reason === 'early') sfx.early();
    else if ((resultCtx.rounds || []).some((r) => r.zc)) sfx.zero();
    updateRematchLine();
  }
  function updateRematchLine() {
    const el = $('#rematchVal');
    if (!el || !MP.pub) return;
    const r = MP.pub.rematch || {};
    const me = MP.seat === 'p2' ? 'p2' : 'p1';
    const opp = me === 'p1' ? 'p2' : 'p1';
    el.textContent = `${r[me] ? '나 ✓' : '나 ·'} / 상대 ${r[opp] ? '✓' : '…'}`;
  }

  /* ---------------------------------------------------------
     라운드 연출 — ① 양쪽 타일 색 공개(약 1초) ② 승패 발표
     --------------------------------------------------------- */
  const FX = { key: '', timers: [], busy: false, until: 0, phase: '', scoreEl: null, oppEl: null, scoreFrom: 0, oppFrom: 0, scoreTo: null };
  /* 연출 시간 — 색 공개 뒤 약 1초를 두고 승패를 발표한다 */
  const FX_T = { reveal: 1000, result: 900 };
  const FX_REVEAL_MS = () => FX_T.reveal;
  const FX_RESULT_MS = () => FX_T.result;
  function fxClear() {
    FX.timers.forEach((t) => clearTimeout(t));
    FX.timers = [];
    FX.busy = false;
    FX.until = 0;
    FX.phase = '';
    FX.scoreEl = null;
    FX.oppEl = null;
    const st = $('#fxStage');
    if (st) { st.hidden = true; st.innerHTML = ''; }
  }
  function fxLater(fn, ms) {
    FX.timers.push(setTimeout(fn, ms));
  }
  function countTo(el, from, to, dur) {
    if (!el) return;
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dur);
      const v = Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3)));
      el.textContent = String(v);
      if (k < 1) requestAnimationFrame(step);
      else { el.textContent = String(to); sfx.count(); }
    };
    requestAnimationFrame(step);
  }
  /**
   * 카드 두 장이 날아와 색을 공개하고, 1초 긴장 뒤에 승패를 발표한다.
   * cfg: {round, leftLabel, rightLabel, leftColor, rightColor, leftTile, rightTile,
   *       resultText, resultKind:'win'|'lose'|'draw', zc, scoreEl, scoreFrom, scoreTo, skipColor}
   */
  function runRoundFx(cfg) {
    const st = $('#fxStage');
    if (!st || !cfg) return;
    fxClear();
    FX.busy = true;
    FX.phase = 'reveal';
    FX.scoreEl = cfg.scoreEl || null;
    FX.oppEl = cfg.oppEl || null;
    FX.scoreFrom = cfg.scoreFrom != null ? cfg.scoreFrom : 0;
    FX.oppFrom = cfg.oppFrom != null ? cfg.oppFrom : 0;
    FX.scoreTo = cfg.scoreTo != null ? cfg.scoreTo : null;
    const REVEAL = FX_REVEAL_MS();
    const RESULT = FX_RESULT_MS();
    FX.until = Date.now() + REVEAL + RESULT + 260;
    st.hidden = false;
    const colName = (c) => (c === 'black' ? '흑' : c === 'white' ? '백' : '?');
    st.innerHTML = `
      <div class="fxflash" id="fxFlash"></div>
      <div class="fxduo" id="fxDuo">
        <div class="fxcol">
          <span class="fxwho">${esc(cfg.leftLabel || '나')}</span>
          <div class="fxtile ${cfg.leftColor || 'black'}" id="fxLeft">
            <span class="fxc">${colName(cfg.leftColor)}</span>
            <span class="fxn" hidden>${cfg.leftTile != null ? cfg.leftTile : ''}</span>
          </div>
        </div>
        <div class="fxvs" id="fxVs">VS</div>
        <div class="fxcol">
          <span class="fxwho">${esc(cfg.rightLabel || '상대')}</span>
          <div class="fxtile ${cfg.rightColor || 'white'}" id="fxRight">
            <span class="fxc">${colName(cfg.rightColor)}</span>
            <span class="fxn" hidden>${cfg.rightTile != null ? cfg.rightTile : ''}</span>
          </div>
        </div>
      </div>
      <div class="fxlabel" id="fxLabel">${esc(cfg.leftLabel || '나')} <b>${colName(cfg.leftColor)}</b> · ${esc(cfg.rightLabel || '상대')} <b>${colName(cfg.rightColor)}</b></div>
      <div class="fxbanner" id="fxBanner" hidden></div>`;
    sfx.flip();
    sfx.slide();
    fxLater(() => sfx.suspense(), 180);
    if (cfg.scoreEl) cfg.scoreEl.textContent = String(cfg.scoreFrom != null ? cfg.scoreFrom : 0);

    /* ② 약 1초 뒤 승패 발표 */
    fxLater(() => {
      const banner = $('#fxBanner');
      const label = $('#fxLabel');
      if (!banner) return;
      FX.phase = 'result';
      banner.hidden = false;
      banner.className = 'fxbanner show ' + (cfg.resultKind || 'draw') + (cfg.zc ? ' zero' : '');
      banner.textContent = cfg.resultText || '';
      if (label) label.hidden = true;
      const flash = $('#fxFlash');
      if (flash) { flash.className = 'fxflash on ' + (cfg.resultKind || 'draw'); }
      if (cfg.zc) {
        const l = $('#fxLeft'), r = $('#fxRight');
        [l, r].forEach((el) => {
          if (!el) return;
          const c = el.querySelector('.fxc'), n = el.querySelector('.fxn');
          if (c && n && String(n.textContent) !== '') { c.hidden = true; n.hidden = false; }
        });
        sfx.zero();
        const zb = $('#fxZero');
        if (!zb) banner.insertAdjacentHTML('afterend', '<div class="fxzero" id="fxZero">0으로 8 잡기!</div>');
      } else if (cfg.resultKind === 'win') sfx.win();
      else if (cfg.resultKind === 'lose') sfx.lose();
      else sfx.draw();
      sfx.clash();
      if (cfg.scoreEl && cfg.scoreTo != null) {
        countTo(cfg.scoreEl, cfg.scoreFrom != null ? cfg.scoreFrom : 0, cfg.scoreTo, 380);
      }
      if (cfg.oppEl && cfg.oppTo != null) {
        countTo(cfg.oppEl, cfg.oppFrom != null ? cfg.oppFrom : 0, cfg.oppTo, 380);
      }
    }, REVEAL);

    fxLater(() => {
      FX.busy = false;
      FX.phase = '';
      FX.until = 0;
      const stage = $('#fxStage');
      if (stage) { const duo = $('#fxDuo'); if (duo) duo.classList.add('out'); }
    }, REVEAL + RESULT);
    fxLater(() => {
      const stage = $('#fxStage');
      if (stage) { stage.hidden = true; stage.innerHTML = ''; }
    }, REVEAL + RESULT + 240);
  }
  /** 연출이 끝난 뒤에 할 일 */
  function afterFx(fn, extraMs) {
    const wait = FX.busy ? Math.max(0, FX.until - Date.now()) : 0;
    setTimeout(fn, wait + (extraMs || 0));
  }

  /** 1대1·관전 화면 — 공개된 라운드 기록에서 새 라운드를 찾아 연출한다 */
  function maybeFxMP(v, isSpec) {
    if (!v || !Array.isArray(v.log) || !v.log.length) return;
    const last = v.log[v.log.length - 1];
    const key = 'mp:' + last.round + ':' + (last.winner || 'd') + ':' + (v.log.length) + ':' + ((v.scores && v.scores.p1) | 0) + ':' + ((v.scores && v.scores.p2) | 0);
    if (FX.key === key) return;
    FX.key = key;
    const sc = v.scores || { p1: 0, p2: 0 };
    if (isSpec) {
      const nm = v.names || {};
      const who = last.winner === 'p1' ? (nm.p1 || '플레이어 1') + ' 승리' : last.winner === 'p2' ? (nm.p2 || '플레이어 2') + ' 승리' : '무승부';
      runRoundFx({
        round: last.round,
        leftLabel: '선', rightLabel: '후',
        leftColor: last.leadColor, rightColor: last.followColor || null,
        leftTile: Array.isArray(last.zt) ? last.zt[0] : null,
        rightTile: Array.isArray(last.zt) ? last.zt[1] : null,
        resultText: who,
        resultKind: last.winner === 'p1' ? 'win' : last.winner === 'p2' ? 'lose' : 'draw',
        zc: !!Array.isArray(last.zt),
      });
      return;
    }
    const seat = MP.seat;
    const myLead = last.leadSeat === seat;
    const myTilePick = MP.myPicks[last.round];
    const myColor = myTilePick != null ? BW.colorOf(myTilePick)
      : (myLead ? last.leadColor : (last.followColor || null));
    const oppColor = myLead ? (last.followColor || null) : last.leadColor;
    const res = last.winner === seat ? 'w' : last.winner ? 'l' : 'd';
    let zcMine = false, zcOpp = false;
    if (Array.isArray(last.zt)) {
      const myT = myLead ? last.zt[0] : last.zt[1];
      const opT = myLead ? last.zt[1] : last.zt[0];
      zcMine = myT === 0 && opT === 8;
      zcOpp = myT === 8 && opT === 0;
    }
    const nm = v.names || {};
    runRoundFx({
      round: last.round,
      leftLabel: '나', rightLabel: (nm[BW.other(seat)] || '상대'),
      leftColor: myColor, rightColor: oppColor,
      leftTile: myLead ? (Array.isArray(last.zt) ? last.zt[0] : null) : (Array.isArray(last.zt) ? last.zt[1] : null),
      rightTile: myLead ? (Array.isArray(last.zt) ? last.zt[1] : null) : (Array.isArray(last.zt) ? last.zt[0] : null),
      resultText: zcMine ? '0으로 8 잡기!' : zcOpp ? '8이 0에 잡힘' : res === 'w' ? '승리 +1' : res === 'l' ? '패배' : '무승부',
      resultKind: res === 'w' ? 'win' : res === 'l' ? 'lose' : 'draw',
      zc: zcMine || zcOpp,
      scoreEl: $('#plMeScore'),
      scoreFrom: (sc[seat] | 0) - (res === 'w' ? 1 : 0), scoreTo: sc[seat] | 0,
      oppEl: $('#plOppScore'),
      oppFrom: (sc[BW.other(seat)] | 0) - (res === 'l' ? 1 : 0), oppTo: sc[BW.other(seat)] | 0,
    });
  }

  /* ---------------------------------------------------------
     복기(리뷰) — 끝난 경기의 라운드별 패를 다시 본다
     --------------------------------------------------------- */
  function arrayRounds(r) { return Array.isArray(r && r.g) ? r.g : []; }
  function reasonShort(reason) {
    if (reason === 'early') return '5승 선점';
    if (reason === 'rounds') return '9라운드 종료';
    if (reason === 'decided') return '승부 확정';
    return '경기 종료';
  }
  function reviewRoundsFromGame(g, seat) {
    return g.log.map((e) => {
      const mineLead = e.leadSeat === seat;
      const mine = mineLead ? e.leadTile : e.followTile;
      const opp = mineLead ? e.followTile : e.leadTile;
      return { rd: e.round, lead: e.leadSeat, mine, opp, res: e.winner === seat ? 'w' : e.winner ? 'l' : 'd', zc: mine === 0 && opp === 8 };
    });
  }
  function reviewRoundsFromMP(seat) {
    const rev = MP.endExtra && Array.isArray(MP.endExtra.review) ? MP.endExtra.review : null;
    if (rev) {
      return rev.map((x) => {
        const mineLead = x.leadSeat === seat;
        const mine = mineLead ? x.leadTile : x.followTile;
        const opp = mineLead ? x.followTile : x.leadTile;
        const winner = x.winner;
        return { rd: x.round, lead: x.leadSeat, mine, opp, res: winner === seat ? 'w' : winner ? 'l' : 'd', zc: mine === 0 && opp === 8 };
      });
    }
    /* 기록이 없으면 내가 낸 타일만이라도 */
    const st = MP.pub || {};
    return (st.log || []).map((e) => ({
      rd: e.round, lead: e.leadSeat, mine: MP.myPicks[e.round] != null ? MP.myPicks[e.round] : null,
      opp: null, res: e.winner === seat ? 'w' : e.winner ? 'l' : 'd', zc: false,
    }));
  }
  function tileChip(t, mine) {
    if (t == null) return '<span class="rv-tile none">?</span>';
    const c = BW.colorOf(t);
    return `<span class="rv-tile ${c}${mine ? ' mine' : ''}">${t}</span>`;
  }
  function openReview(rounds, meta) {
    const body = $('#reviewBody');
    const head = $('#reviewHead');
    if (!body) return;
    const list = Array.isArray(rounds) ? rounds : [];
    if (head) {
      head.innerHTML = `<b class="rv-badge ${meta && meta.result ? meta.result : ''}">${esc(meta && meta.title ? meta.title : '복기')}</b>
        <span class="rv-sub">${esc(meta && meta.sub ? meta.sub : '')}</span>`;
    }
    if (!list.length) {
      body.innerHTML = '<div class="st-empty">이 판의 라운드 기록이 없습니다.</div>';
      openModal('modalReview');
      return;
    }
    const wins = list.filter((r) => r.res === 'w').length;
    body.innerHTML = `<div class="rv-sum">
        <span>총 <b>${list.length}</b>라운드</span><span>내 승 <b>${wins}</b></span>
        <span>상대 승 <b>${list.length - wins - list.filter((r) => r.res === 'd').length}</b></span>
      </div>
      <div class="rv-table">
        <div class="rv-row head"><span>라운드</span><span>선</span><span>내 타일</span><span>상대 타일</span><span>결과</span><span>비고</span></div>
        ${list.map((r) => `<div class="rv-row ${r.res}${r.zc ? ' zc' : ''}">
          <span class="rv-rd">${r.rd}R</span>
          <span class="rv-lead">${r.lead === meta.me ? '나' : '상대'}</span>
          <span class="rv-cell">${tileChip(r.mine, true)}</span>
          <span class="rv-cell">${tileChip(r.opp, false)}</span>
          <span class="rv-res ${r.res}">${r.res === 'w' ? '승' : r.res === 'l' ? '패' : '무'}</span>
          <span class="rv-note">${r.zc ? '0으로 8 잡기' : (!r.zc && r.mine === 8 && r.opp === 0) ? '8이 0에 잡힘' : ''}</span>
        </div>`).join('')}
      </div>
      <p class="rv-note-line">복기는 경기가 끝난 뒤에만 열립니다. 게임 중에는 상대 숫자가 공개되지 않습니다.</p>`;
    openModal('modalReview');
  }
  function openS12Review(record) {
    const body = $('#reviewBody');
    const head = $('#reviewHead');
    if (!body) return;
    const moves = Array.isArray(record && record.g) ? record.g : [];
    if (head) {
      head.innerHTML = `<b class="rv-badge">십이장기 복기</b><span class="rv-sub">${record && record.m === 'duel' ? '1대1' : 'AI 연습'} · ${esc(record && record.s ? record.s : '')} · ${record && record.why ? esc(record.why) + ' · ' : ''}${fmtAt(record && record.at)}</span>`;
    }
    if (!moves.length) {
      body.innerHTML = '<div class="st-empty">이 판의 수 기록이 없습니다.</div>';
      openModal('modalReview');
      return;
    }
    body.innerHTML = `<div class="rv-moves">
      ${moves.map((m) => `<div class="rv-mv">
        <span class="rv-mv-n">${m.n}</span>
        <span class="rv-mv-seat ${m.seat}">${m.seat === 'p1' ? 'P1' : 'P2'}</span>
        <span class="rv-mv-piece">${esc(S12.NAME[m.piece] || '')}</span>
        <span class="rv-mv-pos">${m.type === 'drop' ? esc(sqName(m.to)) + '에 놓기' : esc(sqName(m.from)) + ' → ' + esc(sqName(m.to))}</span>
        ${m.capture ? `<span class="rv-mv-cap">${esc(S12.NAME[m.capture] || '')} 포획</span>` : ''}
        ${m.promoted ? '<span class="rv-mv-cap">후로 승격</span>' : ''}
        ${m.try ? '<span class="rv-mv-try">트라이</span>' : ''}
      </div>`).join('')}
    </div>`;
    openModal('modalReview');
  }
  function openReviewGame(record, game) {
    if (!record) return;
    if (game === 's12') { openS12Review(record); return; }
    openReview(arrayRounds(record), {
      me: record.me || 'p1',
      result: record.r === 'w' ? 'win' : record.r === 'l' ? 'lose' : 'draw',
      title: record.r === 'w' ? '승리' : record.r === 'l' ? '패배' : '무승부',
      sub: `${record.m === 'duel' ? '1대1' : 'AI 연습'} · ${record.s} · ${fmtAt(record.at)}`,
    });
  }

  /* ---------------------------------------------------------
     1대1 — 방 목록 · 로비
     --------------------------------------------------------- */
  function renderLobby() {
    const list = (Net.roomList() || []).filter((r) => (r.mode || 'bw') === LOBBY_GAME);
    const title = $('#lobbyTitle');
    if (title) title.textContent = `${gameName(LOBBY_GAME)} · 1대1`;
    const ul = $('#roomList');
    if (!ul) return;
    ul.innerHTML = list.map((r) => {
      const full = (r.players | 0) >= 2;
      const playing = r.state === 'playing';
      return `<li class="roomrow" data-id="${esc(r.id)}">
        <span class="rr-main">
          <b>${esc(r.name || '방')}</b>
          <small>${esc(r.host || '')} · ${r.players | 0}/2명${r.specs ? ' · 관전 ' + (r.specs | 0) : ''}${playing ? ' · 대전 중' : ''}</small>
        </span>
        ${r.locked ? '<span class="rr-tag lock">🔒</span>' : ''}
        <span class="rr-tag ${full ? 'full' : ''}">${playing ? '대전 중' : full ? '가득' : '대기'}</span>
        <span class="rr-btns">
          <button class="join" type="button" data-join="${esc(r.id)}" data-locked="${r.locked ? '1' : ''}" ${full || playing ? 'disabled' : ''}>참가</button>
          <button type="button" data-spec="${esc(r.id)}" data-locked="${r.locked ? '1' : ''}" ${playing ? 'disabled' : ''}>관전</button>
        </span>
      </li>`;
    }).join('');
    $('#rlEmpty').hidden = list.length > 0;
    ul.querySelectorAll('[data-join]').forEach((b) => {
      b.onclick = () => askJoin(b.dataset.join, b.dataset.locked === '1', 'player');
    });
    ul.querySelectorAll('[data-spec]').forEach((b) => {
      b.onclick = () => askJoin(b.dataset.spec, b.dataset.locked === '1', 'spec');
    });
  }

  let pendingJoin = null;
  function askJoin(id, locked, role) {
    const room = (Net.roomList() || []).find((r) => r.id === id);
    if (!room) { toast('방이 이미 닫혔습니다', true); renderLobby(); return; }
    if (!locked) { joinRoom(room, '', role); return; }
    pendingJoin = { room, role };
    $('#pwLead').textContent = `「${room.name || '방'}」 비밀번호를 입력하세요.`;
    $('#pwInput').value = '';
    $('#pwErr').textContent = '';
    openModal('modalPw');
    setTimeout(() => $('#pwInput').focus(), 80);
  }

  /* ---------------------------------------------------------
     1대1 — 상태
     --------------------------------------------------------- */
  /* 1대1 로비에서 고른 게임 — 'bw' 흑과 백 / 's12' 십이장기 */
  let LOBBY_GAME = 'bw';
  function gameName(g) { return g === 's12' ? '십이장기' : '흑과 백'; }
  const MP = {
    role: null, seat: null, room: null, pw: '', status: 'idle', pub: null, game: 'bw',
    myTiles: [], names: {}, chat: [], auth: null, hb: null, deadline: 0,
    myPicks: {}, endExtra: null, recorded: false, joining: false, pendingTile: null,
    presence: [], closed: false, missSince: 0, hostGone: false,
  };

  function resetMP() {
    if (MP.hb) { clearInterval(MP.hb); MP.hb = null; }
    FX.key = '';
    fxClear();
    MP.role = null; MP.seat = null; MP.room = null; MP.pw = ''; MP.status = 'idle';
    MP.pub = null; MP.myTiles = []; MP.names = {}; MP.chat = []; MP.auth = null;
    MP.deadline = 0; MP.myPicks = {}; MP.endExtra = null; MP.recorded = false;
    MP.joining = false; MP.pendingTile = null; MP.closed = false;
    MP.missSince = 0; MP.hostGone = false;
    AIG.on = false;
  }
  const TURN_MS = 45000;

  async function ensureNet() {
    if (!ACC) return false;
    Net.setNick(ACC.nick);
    if (Net.connected) return true;
    try { return await Net.connect(); } catch (e) { return false; }
  }

  function publishRegistry() {
    if (MP.role !== 'host' || !MP.room || !MP.auth) return;
    const a = MP.auth;
    Net.publishRegistry({
      id: MP.room.id, name: MP.room.name, mode: MP.game, host: ACC ? ACC.nick : '',
      players: a.seats.p2 ? 2 : 1, max: 2, locked: !!MP.room.pw, state: a.status,
      specs: a.specs.size, at: Date.now(),
    });
  }

  async function createRoom() {
    if (!ACC) return showAccountScreen();
    const name = ($('#roomName').value || '').trim().slice(0, 16) || (ACC.nick + '의 방');
    const pw = ($('#roomPw').value || '').trim().slice(0, 8);
    const ok = await ensureNet();
    if (!ok) { toast('서버 연결에 실패했습니다. 잠시 후 다시 시도해 주세요.', true); return; }
    leaveRoom(true);
    resetMP();
    MP.game = LOBBY_GAME;
    MP.role = 'host'; MP.seat = 'p1';
    MP.room = { id: Net.rid(6), name, pw };
    MP.auth = {
      game: null, tg: null, status: 'waiting',
      seats: { p1: { sid: Net.SID, nick: ACC.nick }, p2: null },
      ready: { p1: true, p2: false },
      specs: new Map(), rematch: { p1: false, p2: false }, deadline: 0,
    };
    MP.names = { p1: ACC.nick, p2: '' };
    Net.setHostRoom(MP.room.id);
    Net.enterRoom(MP.room.id);
    publishRegistry();
    MP.hb = setInterval(publishRegistry, 8000);
    $('#roomName').value = '';
    $('#roomPw').value = '';
    go('scWait');
    renderWait();
    chatSys('방을 만들었습니다. 친구가 참가하면 시작할 수 있습니다.');
  }

  async function joinRoom(room, pw, role) {
    if (!ACC) return showAccountScreen();
    const ok = await ensureNet();
    if (!ok) { toast('서버 연결에 실패했습니다. 잠시 후 다시 시도해 주세요.', true); return; }
    leaveRoom(true);
    resetMP();
    MP.game = room && room.mode === 's12' ? 's12' : LOBBY_GAME;
    MP.role = role === 'spec' ? 'spec' : 'guest';
    MP.room = { id: room.id, name: room.name, pw: pw || '' };
    MP.joining = true;
    Net.enterRoom(room.id);
    go('scWait');
    renderWait();
    Net.sendRoom({ t: 'join', from: Net.SID, nick: ACC.nick, pw: pw || '', role: MP.role });
    clearTimeout(joinRoom._t);
    joinRoom._t = setTimeout(() => {
      if (MP.joining && !MP.seat && MP.role) {
        notice('방에 들어가지 못했습니다. 방이 닫혔거나 정원이 찼을 수 있습니다.');
        leaveRoom();
      }
    }, 7000);
  }

  function leaveRoom(silent) {
    const role = MP.role;
    const room = MP.room;
    if (room) {
      if (role === 'host') {
        Net.sendRoom({ t: 'closed', reason: 'host-left' });
        Net.clearRegistry(room.id);
      } else if (role === 'guest' || role === 'spec') {
        Net.sendRoom({ t: 'bye', from: Net.SID, role });
      }
      Net.setHostRoom(null);
      Net.leaveRoom();
    }
    if (AIG.on) { AIG.on = false; clearAITimers(); }
    if (TGA.on) { TGA.on = false; if (TGA.timer) { clearTimeout(TGA.timer); TGA.timer = null; } }
    resetMP();
    closeModal('modalResult');
    closeModal('modalTgResult');
    if (!silent) {
      if (role === 'host' || role === 'spec') go('scLobby');
      else if (role === 'guest') go('scLobby');
    }
  }

  /* ---- 호스트: 공개 상태 ---- */
  function hostPub() {
    const a = MP.auth;
    if (!a) return null;
    if (MP.game === 's12') return hostPubTg();
    const g = a.game;
    const st = {
      status: a.status,
      round: g ? g.round : 0,
      leadSeat: g ? g.lead : null,
      phase: !g ? 'wait' : (g.phase === 'leading' ? 'follow' : g.phase === 'over' ? 'over' : 'lead'),
      leadColor: g && g.pending ? g.pending.color : null,
      scores: g ? { p1: g.scores.p1, p2: g.scores.p2 } : { p1: 0, p2: 0 },
      awaiting: g && g.phase !== 'over' ? (g.phase === 'leading' ? BW.other(g.lead) : g.lead) : null,
      remain: a.deadline ? Math.max(0, a.deadline - Date.now()) : 0,
      log: g ? g.log.map((e) => ({
        round: e.round, leadSeat: e.leadSeat, winner: e.winner, leadColor: e.leadColor,
        followColor: e.followColor,
        zt: (e.zeroCatch || e.zeroCaught) ? [e.leadTile, e.followTile] : null,
      })) : [],
      over: g ? g.over : null,
      names: { p1: a.seats.p1 ? a.seats.p1.nick : '', p2: a.seats.p2 ? a.seats.p2.nick : '' },
      sids: { p1: a.seats.p1 ? a.seats.p1.sid : '', p2: a.seats.p2 ? a.seats.p2.sid : '' },
      ready: { p1: !!a.ready.p1, p2: !!a.ready.p2 },
      specs: a.specs.size,
      rematch: { p1: !!a.rematch.p1, p2: !!a.rematch.p2 },
      seatCount: (a.seats.p1 ? 1 : 0) + (a.seats.p2 ? 1 : 0),
    };
    return st;
  }

  function hostSendPriv() {
    const a = MP.auth;
    if (!a || !a.game) return;
    const g = a.game;
    const last = g.log.length ? g.log[g.log.length - 1] : null;
    for (const seat of ['p1', 'p2']) {
      const s = a.seats[seat];
      if (!s) continue;
      const tiles = g.tiles[seat].slice();
      const payload = { t: 'priv', seat, tiles, round: g.round, over: g.over ? { winner: g.over.winner, reason: g.over.reason } : null };
      if (last) payload.last = { round: last.round, tile: seat === last.leadSeat ? last.leadTile : last.followTile };
      if (g.over) {
        let zc = 0, zk = 0;
        g.log.forEach((e) => {
          const myTile = e.leadSeat === seat ? e.leadTile : e.followTile;
          const oppTile = e.leadSeat === seat ? e.followTile : e.leadTile;
          if (myTile === 0 && oppTile === 8) zc++;
          if (myTile === 8 && oppTile === 0) zk++;
        });
        payload.extra = {
          zeroCatch: zc, zeroCaught: zk,
          /* 게임이 끝난 뒤에만 전체 라운드 기록을 함께 보낸다(복기용) */
          review: g.log.map((e) => ({
            round: e.round, leadSeat: e.leadSeat, winner: e.winner,
            leadTile: e.leadTile, followTile: e.followTile,
          })),
        };
      }
      if (s.sid === Net.SID) {
        MP.myTiles = tiles;
        if (payload.last) MP.myPicks[payload.last.round] = payload.last.tile;
        if (payload.extra) MP.endExtra = payload.extra;
      } else {
        Net.sendDirect(s.sid, payload);
      }
    }
  }

  function hostBroadcast() {
    if (MP.role !== 'host') return;
    if (!MP.auth) return;
    MP.pub = hostPub();
    if (MP.auth.deadline) MP.deadline = MP.auth.deadline;
    Net.sendRoom({ t: 'pub', st: MP.pub });
    hostSendPriv();
    renderInRoom();
  }

  function setDeadline() {
    const a = MP.auth;
    if (!a || !a.game) return;
    a.deadline = a.game.phase === 'over' ? 0 : Date.now() + TURN_MS;
  }
  function clearDeadline() { if (MP.auth) MP.auth.deadline = 0; }

  function hostStart() {
    const a = MP.auth;
    if (MP.role !== 'host' || !a) return;
    if (MP.game === 's12') return hostTgStart();
    if (!a.seats.p2) { toast('아직 상대가 없습니다. 친구에게 주소를 보내세요.', true); return; }
    if (!a.ready.p2) { toast('상대가 아직 준비하지 않았습니다.', true); return; }
    clearDeadline();
    a.game = BW.createGame(Math.random() < 0.5 ? 'p1' : 'p2');
    a.status = 'playing';
    a.rematch = { p1: false, p2: false };
    MP.recorded = false; MP.myPicks = {}; MP.endExtra = null;
    FX.key = '';
    fxClear();
    MP.seat = 'p1';
    setDeadline();
    Net.sendRoom({ t: 'begin' });
    hostBroadcast();
    go('scGame');
    renderGame();
    chatSys('게임을 시작합니다. 선공: ' + (a.game.lead === 'p1' ? a.seats.p1.nick : a.seats.p2.nick));
  }

  function hostPick(seat, tile) {
    const a = MP.auth;
    if (!a || !a.game || a.status !== 'playing') return;
    const g = a.game;
    const awaiting = g.phase === 'leading' ? BW.other(g.lead) : g.lead;
    if (awaiting !== seat) return;
    const t = Number(tile);
    if (g.phase === 'over') return;
    const r = g.phase === 'open' ? BW.playLead(g, t) : BW.playFollow(g, t);
    if (r.err) { if (seat === MP.seat) toast(r.err, true); return; }
    if (g.phase === 'over') { a.status = 'over'; a.deadline = 0; }
    else setDeadline();
    hostBroadcast();
    if (r.entry) {
      const winnerName = r.entry.winner ? a.seats[r.entry.winner].nick : null;
      chatSys(`라운드 ${r.entry.round} — ` + (winnerName ? `${winnerName} 승리` : '무승부'));
      if (g.phase === 'over') onGameOverHost();
    }
  }

  function onGameOverHost() {
    const a = MP.auth;
    if (!a || !a.game || !a.game.over) return;
    hostBroadcast();
    // 스스로의 전적
    if (!MP.recorded) { MP.recorded = true; recordMineFromPub(); }
    /* 라운드 색 공개 → 약 1초 → 승패 발표 연출이 끝난 뒤 결과창을 띄운다 */
    afterFx(() => {
      if (!MP.auth || !MP.auth.game || !MP.auth.game.over) return;
      showResult(pubView(), { mode: 'mp' });
    }, 80);
    publishRegistry();
  }

  function pubView() {
    const st = MP.pub || {};
    return {
      mode: 'mp', seat: MP.seat || 'p1',
      round: st.round || 1, leadSeat: st.leadSeat, phase: st.phase || 'lead',
      leadColor: st.phase === 'follow' ? st.leadColor : null,
      scores: st.scores || { p1: 0, p2: 0 },
      over: st.over || null,
      myTiles: MP.myTiles.slice(),
      oppLeft: (st.log ? 9 - st.log.length : 9),
      log: st.log || [],
      names: st.names || {},
      specs: st.specs | 0, remain: st.remain | 0,
      awaiting: st.awaiting, status: st.status,
    };
  }

  function recordMineFromPub() {
    if (!MP.pub || !MP.pub.over || !MP.seat) return;
    const st = MP.pub;
    const me = MP.seat;
    const over = st.over;
    const rounds = reviewRoundsFromMP(me).map((r) => ({
      tile: r.mine, won: r.res === 'w', zeroCatch: r.res === 'w' && r.zc, zeroCaught: r.res === 'l' && r.zc,
      rd: r.rd, lead: r.lead, mine: r.mine, opp: r.opp, res: r.res, zc: r.zc,
    }));
    applyRecord('duel', {
      result: over.winner === me ? 'w' : over.winner === 'draw' ? 'd' : 'l',
      mine: over.scores[me], theirs: over.scores[BW.other(me)], reason: over.reason, rounds,
      zeroCatch: MP.endExtra ? MP.endExtra.zeroCatch : 0,
      zeroCaught: MP.endExtra ? MP.endExtra.zeroCaught : 0,
      seat: me,
    });
  }

  /* ---------------------------------------------------------
     채팅
     --------------------------------------------------------- */
  function chatSys(text) {
    if (!MP.room) return;
    const msg = { id: 'sys-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6), sys: true, text: String(text).slice(0, 120), at: Date.now() };
    pushChat(msg);
    if (MP.role === 'host') Net.sendRoom({ t: 'chat', id: msg.id, sys: true, text: msg.text, at: msg.at });
  }
  function pushChat(msg) {
    if (!msg || !msg.text) return;
    if (MP.chat.some((m) => m.id === msg.id)) return;
    MP.chat.push(msg);
    if (MP.chat.length > 100) MP.chat.shift();
    renderChat();
  }
  function sendChat(raw) {
    const text = String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!text) return false;
    if (!MP.room) { toast('채팅은 방 안에서만 할 수 있습니다', true); return false; }
    if (!ACC) return false;
    const now = Date.now();
    if (now - (sendChat._last || 0) < 400) { toast('너무 빨리 보냈습니다', true); return false; }
    sendChat._last = now;
    const msg = { t: 'chat', id: Net.SID + '@' + now, sid: Net.SID, nick: ACC.nick, text, at: now };
    pushChat(msg);
    Net.sendRoom(msg);
    return true;
  }
  function renderChat() {
    const html = MP.chat.length
      ? MP.chat.map((m) => (m.sys
        ? `<div class="chb-sys">${esc(m.text)}</div>`
        : `<div class="chb-row${m.sid === Net.SID ? ' me' : ''}"><span class="chb-n">${esc(m.nick || '익명')}</span><span class="chb-t">${esc(m.text)}</span></div>`)).join('')
      : '<div class="chb-sys">아직 대화가 없습니다.</div>';
    if (renderChat._sig !== html) {
      renderChat._sig = html;
      for (const id of ['#chatListWait', '#chatListGame', '#chatListTg']) {
        const el = $(id);
        if (el) { el.innerHTML = html; el.scrollTop = el.scrollHeight; }
      }
    }
    const where = MP.room ? (MP.room.name + (MP.role === 'spec' ? ' · 관전' : '')) : '';
    for (const id of ['#chatWaitWhere', '#chatGameWhere', '#chatTgWhere']) {
      const el = $(id);
      if (el) el.textContent = where;
    }
  }

  /* ---------------------------------------------------------
     수신 처리
     --------------------------------------------------------- */
  function onRoomEvent(msg) {
    if (!msg || !MP.room) return;
    if (msg.t === 'chat') {
      if (msg.sys) pushChat(msg);
      else if (msg.sid) pushChat(msg);
      return;
    }
    if (MP.role === 'host') return hostOnRoom(msg);
    return guestOnRoom(msg);
  }

  function hostOnRoom(msg) {
    const a = MP.auth;
    if (!a) return;
    if (msg.t === 'join') {
      const sid = String(msg.from || '');
      if (!sid || sid === Net.SID) return;
      if (msg.role === 'spec') {
        if (a.specs.size >= 10) { Net.sendDirect(sid, { t: 'denied', reason: 'spec-full' }); return; }
        a.specs.set(sid, msg.nick || '관전');
        Net.sendDirect(sid, { t: 'welcome', role: 'spec', room: { id: MP.room.id, name: MP.room.name } });
        hostBroadcast();
        chatSys((msg.nick || '관전자') + '님이 관전으로 들어왔습니다.');
        return;
      }
      if (a.status === 'playing') { Net.sendDirect(sid, { t: 'denied', reason: 'playing' }); return; }
      if ((msg.pw || '') !== (MP.room.pw || '')) { Net.sendDirect(sid, { t: 'denied', reason: 'pw' }); return; }
      if (a.seats.p2) { Net.sendDirect(sid, { t: 'denied', reason: 'full' }); return; }
      a.seats.p2 = { sid, nick: msg.nick || '도전자' };
      a.ready.p2 = false;
      MP.names.p2 = a.seats.p2.nick;
      Net.sendDirect(sid, { t: 'welcome', role: 'player', seat: 'p2', room: { id: MP.room.id, name: MP.room.name } });
      hostBroadcast();
      publishRegistry();
      chatSys(a.seats.p2.nick + '님이 들어왔습니다. 준비를 누르면 시작할 수 있습니다.');
      return;
    }
    if (msg.t === 'hello') {
      const sid = String(msg.from || '');
      if (sid && a.seats.p2 && a.seats.p2.sid === sid) hostBroadcast();
      return;
    }
    if (msg.t === 'ready') {
      if (!a.seats.p2 || (msg.from && a.seats.p2.sid !== String(msg.from))) return;
      a.ready.p2 = !!msg.v;
      hostBroadcast();
      return;
    }
    if (msg.t === 'pick') {
      if (!a.seats.p2 || a.seats.p2.sid !== String(msg.from || '')) return;
      if (a.game && msg.round !== a.game.round) return;
      hostPick('p2', msg.tile);
      return;
    }
    if (msg.t === 'tgm') {
      if (!a.seats.p2 || a.seats.p2.sid !== String(msg.from || '')) return;
      if (MP.game !== 's12' || !a.tg || a.status !== 'playing') return;
      if (a.tg.over || a.tg.turn !== 'p2') return;
      hostTgMove('p2', msg.mv);
      return;
    }
    if (msg.t === 'again') {
      if (!a.seats.p2 || a.seats.p2.sid !== String(msg.from || '')) return;
      a.rematch.p2 = true;
      MP.pub = hostPub();
      Net.sendRoom({ t: 'pub', st: MP.pub });
      updateRematchLine();
      if (a.rematch.p1 && a.rematch.p2) hostStart();
      else toast('상대가 다시 하기를 눌렀습니다.');
      return;
    }
    if (msg.t === 'bye') {
      const sid = String(msg.from || '');
      if (a.seats.p2 && a.seats.p2.sid === sid) {
        chatSys(a.seats.p2.nick + '님이 나갔습니다.');
        a.seats.p2 = null; a.ready.p2 = false;
        if (a.status === 'playing') { a.status = 'over'; a.deadline = 0; }
        hostBroadcast();
        publishRegistry();
        if (a.status === 'over') { closeModal('modalResult'); go('scWait'); renderWait(); }
      } else if (a.specs.has(sid)) {
        a.specs.delete(sid);
        hostBroadcast();
      }
    }
  }

  function guestOnRoom(msg) {
    if (msg.t === 'welcome') {
      MP.joining = false;
      if (msg.role === 'spec') {
        MP.seat = null;
        MP.names = { p1: '방장', p2: '' };
        go('scWait'); renderWait();
        return;
      }
      MP.seat = msg.seat || 'p2';
      MP.room.name = (msg.room && msg.room.name) || MP.room.name;
      MP.names.p2 = ACC ? ACC.nick : '';
      go('scWait'); renderWait();
      return;
    }
    if (msg.t === 'denied') {
      MP.joining = false;
      const why = msg.reason === 'pw' ? '비밀번호가 맞지 않습니다.' : msg.reason === 'full' ? '방이 가득 찼습니다.' : msg.reason === 'playing' ? '이미 대전 중인 방입니다. 관전으로 들어갈 수 있습니다.' : msg.reason === 'spec-full' ? '관전 인원이 가득 찼습니다.' : '방에 들어갈 수 없습니다.';
      notice(why);
      leaveRoom();
      return;
    }
    if (msg.t === 'pub') {
      MP.pub = msg.st || null;
      MP.pendingTile = null;
      onPubUpdate();
      return;
    }
    if (msg.t === 'priv') {
      if (msg.seat && msg.seat !== MP.seat) return;
      if (Array.isArray(msg.tiles)) MP.myTiles = msg.tiles;
      if (msg.last && msg.last.round) MP.myPicks[msg.last.round] = msg.last.tile;
      if (msg.extra) MP.endExtra = msg.extra;
      if (screen === 'scGame') renderGame();
      return;
    }
    if (msg.t === 'begin') {
      MP.recorded = false; MP.myPicks = {}; MP.endExtra = null; MP.myTiles = []; MP.pendingTile = null;
      MP.game = msg.g === 's12' ? 's12' : 'bw';
      TGSEL.from = -1; TGSEL.drop = null;
      FX.key = '';
      fxClear();
      closeModal('modalResult');
      closeModal('modalTgResult');
      go(MP.game === 's12' ? 'scTg' : 'scGame');
      if (MP.game === 's12') renderS12(); else renderGame();
      /* 내 패를 못 받았을 수 있으니 상태를 한 번 더 달라고 한다 */
      setTimeout(() => {
        if (MP.role === 'guest' && MP.room) Net.sendRoom({ t: 'hello', from: Net.SID, nick: ACC ? ACC.nick : '' });
      }, 350);
      return;
    }
    if (msg.t === 'closed') {
      MP.closed = true;
      notice('방장이 방을 닫았습니다.', () => leaveRoom());
      return;
    }
  }

  function onPubUpdate() {
    const st = MP.pub;
    if (!st) return;
    if (st.remain) MP.deadline = Date.now() + (st.remain | 0);
    if (MP.seat === 'p2' && st.names && st.names.p2) MP.names.p2 = st.names.p2;
    if (MP.seat === 'p2' && st.names && st.names.p1) MP.names.p1 = st.names.p1;
    if (MP.seat === 'p1' && st.names) MP.names = { p1: st.names.p1, p2: st.names.p2 };
    MP.status = st.status;
    if (MP.game === 's12') {
      if (st.status === 'playing' && MP.role !== 'host' && screen !== 'scTg') go('scTg');
      if (st.status === 'over' && st.tg && st.tg.over && MP.role !== 'spec' && !MP.recorded) {
        MP.recorded = true;
        recordTg('duel', {
          board: st.tg.board, captured: st.tg.captured, over: st.tg.over,
          log: st.tg.log || [], ply: st.tg.ply || 0,
        }, MP.seat);
      }
      renderInRoom();
      if (st.status === 'over' && st.tg && st.tg.over && MP.role !== 'spec' && $('#modalTgResult').hidden) {
        setTimeout(() => {
          if ($('#modalTgResult').hidden && MP.pub && MP.pub.tg && MP.pub.tg.over) showTgResult(pubTgView());
          else updateTgRematchLine();
        }, 650);
      }
      return;
    }
    if (st.status === 'over' && st.over && MP.role !== 'spec') {
      setTimeout(() => {
        if (MP.recorded) return;
        MP.recorded = true;
        recordMineFromPub();
        afterFx(() => {
          if (MP.recorded && $('#modalResult').hidden) showResult(pubView(), { mode: 'mp' });
          else updateRematchLine();
        }, 80);
      }, 500);
    }
    if (st.status === 'playing' && MP.role === 'guest' && MP.game === 'bw' && !MP.myTiles.length) {
      /* 내 패(비공개 타일)가 비어 있으면 방장에게 상태를 다시 청한다 */
      const now = Date.now();
      if (now - (MP.helloAt || 0) > 2500) {
        MP.helloAt = now;
        Net.sendRoom({ t: 'hello', from: Net.SID, nick: ACC ? ACC.nick : '' });
      }
    }
    if (st.status === 'playing' && MP.role === 'guest' && screen !== 'scGame') { go('scGame'); }
    renderInRoom();
  }

  function directionCountdown() {
    if (!MP.deadline) return 0;
    return Math.max(0, Math.ceil((MP.deadline - Date.now()) / 1000));
  }

  /** 1초마다 바뀌는 것만 갱신 — 타일 격자를 다시 그리지 않는다 */
  function updateCountdown() {
    if (screen !== 'scGame' || AIG.on) return;
    const v = pubView();
    if (!v || v.phase === 'over' || myTurnOf(v)) return;
    const tl = $('#turnLine');
    if (!tl) return;
    const sec = v.remain ? directionCountdown() : 0;
    tl.textContent = (MP.role === 'spec' ? '' : '상대가 고르는 중…') + (sec > 0 ? ` (${sec}초)` : '');
  }

  /* ---------------------------------------------------------
     호스트 자동 진행 (턴 제한 시간)
     --------------------------------------------------------- */
  function hostTick() {
    if (MP.game !== 'bw') return;
    if (MP.role !== 'host' || !MP.auth || MP.auth.status !== 'playing' || !MP.auth.game) return;
    const a = MP.auth;
    const g = a.game;
    if (!a.deadline || Date.now() <= a.deadline) return;
    const seat = g.phase === 'leading' ? BW.other(g.lead) : g.lead;
    const tiles = g.tiles[seat];
    if (!tiles.length) return;
    const t = tiles[Math.floor(Math.random() * tiles.length)];
    hostPick(seat, t);
    const nick = a.seats[seat] ? a.seats[seat].nick : '상대';
    chatSys(`${nick}님 시간 초과 — 타일이 자동으로 나갔습니다.`);
  }

  /* ---------------------------------------------------------
     게임 화면 렌더
     --------------------------------------------------------- */
  function renderInRoom() {
    if (MP.role === 'host') MP.pub = hostPub();
    if (screen === 'scWait') renderWait();
    if (screen === 'scGame') renderGame();
    if (screen === 'scTg') renderS12();
    if (screen === 'scLobby') renderLobby();
  }

  function myTurnOf(view) {
    if (!view || view.phase === 'over') return false;
    return view.awaiting === view.seat;
  }

  function renderWait() {
    if (!MP.room) return;
    const st = MP.pub || (MP.role === 'host' ? hostPub() : null) || {};
    const names = st.names || MP.names || {};
    const ready = st.ready || { p1: MP.role === 'host', p2: false };
    $('#waitName').textContent = MP.room.name || '방';
    const cnt = (st.seatCount != null ? st.seatCount : (names.p1 ? 1 : 0) + (names.p2 ? 1 : 0));
    $('#waitMeta').textContent = `${gameName(MP.game)} · 1대1 · ${cnt}/2${MP.role === 'spec' ? ' · 관전' : ''}`;
    const rules = $('#waitRules');
    if (rules) {
      rules.innerHTML = MP.game === 's12'
        ? `<b>십이장기</b>
          <span>3×4 보드 · 왕 · 장 · 상 · 자 하나씩, 한 칸씩 이동</span>
          <span>자가 상대 끝줄에 닿으면 <b>후</b> · 잡은 말은 <b>포로</b>로 내려놓기</span>
          <span>상대 <b>왕 포획</b> 또는 <b>트라이</b>(끝줄에서 한 턴 버티기)로 승리</span>`
        : `<b>흑과 백</b>
          <span>0~8 타일 9장 · 짝수 흑 5장 / 홀수 백 4장</span>
          <span>선이 비공개로 1장 → 후는 <b>색만</b> 보고 1장 · 숫자는 공개되지 않습니다</span>
          <span>큰 수 승점 +1 · 5승 선점 또는 9라운드 승점 우위</span>`;
    }
    const sids = st.sids || {};
    const seatHtml = (seat, nick, tag) => {
      if (!nick) return `<div class="seat empty ${seat}"><span class="st-av">+</span><span class="st-nm">기다리는 중</span><span class="st-role">${tag}</span></div>`;
      const isMe = (MP.seat === seat) || (MP.role === 'host' && seat === 'p1' && MP.seat === 'p1');
      const r = ready[seat];
      return `<div class="seat ${seat}">
        <span class="st-av">${esc((nick || '?').slice(0, 1))}</span>
        <span class="st-nm">${esc(nick)}${isMe ? ' (나)' : ''}</span>
        <span class="st-role">${tag}</span>
        <span class="st-ready ${r ? '' : 'no'}">${r ? '준비 완료' : '준비 중'}</span>
      </div>`;
    };
    $('#waitSeats').innerHTML = `${seatHtml('p1', names.p1 || (MP.role === 'spec' ? '방장' : ''), 'PLAYER 1')}
      <span class="vs">VS</span>
      ${seatHtml('p2', names.p2, 'PLAYER 2')}`;
    const isHost = MP.role === 'host';
    const btnReady = $('#btnReady');
    const btnStart = $('#btnStart');
    if (MP.role === 'spec') {
      btnReady.hidden = true; btnStart.hidden = true;
      $('#waitTip').textContent = '관전 중입니다 · 관전자는 타일을 볼 수 없고 공개된 결과만 봅니다.';
    } else if (isHost) {
      btnReady.hidden = true;
      btnStart.hidden = false;
      const can = !!(names.p2 && ready.p2);
      btnStart.disabled = !can;
      $('#waitTip').textContent = names.p2
        ? (ready.p2 ? '상대가 준비했습니다. 시작을 누르세요.' : '상대가 준비를 누르면 시작할 수 있습니다.')
        : '친구에게 이 페이지 주소를 보내고, 방 목록에서 같은 방을 고르게 하세요.';
    } else {
      btnReady.hidden = false; btnStart.hidden = true;
      btnReady.classList.toggle('on', !!ready[MP.seat]);
      btnReady.textContent = ready[MP.seat] ? '준비 완료 · 취소' : '준비';
      $('#waitTip').textContent = ready[MP.seat] ? '방장이 시작하기를 기다리는 중입니다.' : '준비를 누르면 방장이 시작할 수 있습니다.';
    }
    if (MP.joining && !MP.seat) $('#waitTip').textContent = '방에 참가하는 중…';
    renderChat();
  }

  /* 관전자 화면 — 타일은 보이지 않고 점수·라운드·이름만 */
  function renderSpecGame(v) {
    maybeFxMP(v, true);
    const names = v.names || {};
    const p1 = names.p1 || '플레이어 1';
    const p2 = names.p2 || '플레이어 2';
    const over = v.over;
    $('#gRoom').textContent = MP.room ? MP.room.name : '흑과 백';
    $('#gMode').textContent = '관전';
    $('#gSpec').hidden = false;
    $('#gSpec').textContent = '👀 ' + (v.specs || 0);
    $('#gRound').textContent = over ? '경기 종료' : `라운드 ${v.round} / 9`;
    $('#plMeName').textContent = p1;
    $('#plOppName').textContent = p2;
    $('#plMeScore').textContent = (v.scores && v.scores.p1) | 0;
    $('#plOppScore').textContent = (v.scores && v.scores.p2) | 0;
    $('#plMeSub').textContent = '플레이어 1';
    $('#plOppSub').textContent = '플레이어 2';
    $('#plMeTag').textContent = '';
    $('#plOppTag').textContent = '';
    const track = [];
    for (let i = 1; i <= 9; i++) {
      const e = (v.log || []).find((x) => x.round === i);
      let cls = '';
      if (e) cls = e.winner === 'p1' ? 'win' : e.winner === 'p2' ? 'lose' : 'draw';
      else if (i === v.round && !over) cls = 'cur';
      track.push(`<i class="${cls}"></i>`);
    }
    $('#rbTrack').innerHTML = track.join('');
    $('#rbRound').textContent = over ? 'FINAL' : 'ROUND ' + v.round;
    const tl = $('#turnLine');
    if (over) {
      tl.textContent = '경기가 끝났습니다';
      tl.className = 'turnline wait';
    } else {
      const who = v.awaiting === 'p1' ? p1 : v.awaiting === 'p2' ? p2 : '';
      tl.textContent = who ? who + '님 차례입니다 · 관전 중' : '관전 중';
      tl.className = 'turnline wait';
    }
    if ($('#rbHint')) $('#rbHint').textContent = over ? '종료' : '관전';
    $('#leadLine').hidden = true;
    const grid = $('#tileGrid');
    grid.innerHTML = `<span style="grid-column:1/-1;text-align:center;font-size:12.5px;color:#95a99c;padding:14px 0">관전자는 타일을 볼 수 없습니다 · 공개된 결과만 보입니다</span>`;
    $('#myTileCount').textContent = 0;
    $('#oppTileCount').textContent = Math.max(0, 9 - (v.log ? v.log.length : 0));
    $('#oppBack').innerHTML = '';
    const lp = $('#roundLog');
    lp.innerHTML = (v.log && v.log.length) ? v.log.slice().reverse().map((e) => {
      const label = e.winner === 'p1' ? p1 + ' 승' : e.winner === 'p2' ? p2 + ' 승' : '무승부';
      const res = e.winner === 'p1' ? 'win' : e.winner === 'p2' ? 'lose' : 'draw';
      return `<div class="lp-row"><span class="lr-r">${e.round}R</span>
        <span class="lr-mid"><span class="lr-chip ${e.leadColor}">${e.leadColor === 'black' ? '흑' : '백'}</span> 선 색</span>
        <span class="lr-res ${res}">${esc(label)}</span></div>`;
    }).join('') : '<div class="lp-empty">아직 진행된 라운드가 없습니다.</div>';
    const rc = $('#resultCard');
    if (over) {
      rc.hidden = false;
      rc.innerHTML = `<div class="rc-box"><span class="rc-badge">경기 종료</span>
        <b class="rc-score">${over.scores.p1} : ${over.scores.p2}</b>
        <span class="rc-sub">${esc(p1)} vs ${esc(p2)} · ${reasonText(over.reason)}</span></div>`;
    } else rc.hidden = true;
    const gw = $('#gameWaiting');
    gw.hidden = true;
    renderChat();
  }

  function renderGame() {
    if (screen !== 'scGame') return;
    if (!AIG.on && MP.role === 'host') MP.pub = hostPub();
    const v = AIG.on ? aiView() : pubView();
    if (!v) return;
    if (!AIG.on && MP.role === 'spec') return renderSpecGame(v);
    if (!AIG.on) maybeFxMP(v, false);
    const names = v.names || {};
    const me = v.seat;
    const opp = BW.other(me);
    const oppName = names[opp] || (AIG.on ? 'AI' : '상대');
    $('#gRoom').textContent = AIG.on ? 'AI 연습' : (MP.room ? MP.room.name : '흑과 백');
    $('#gMode').textContent = AIG.on ? ('AI · ' + LEVEL_NAME[AIG.level]) : '1대1';
    $('#gSpec').hidden = !(v.specs > 0);
    if (v.specs > 0) $('#gSpec').textContent = '👀 ' + v.specs;
    $('#gRound').textContent = v.phase === 'over' ? '경기 종료' : `라운드 ${v.round} / 9`;
    $('#plMeName').textContent = names[me] || '나';
    $('#plOppName').textContent = oppName;
    $('#plMeScore').textContent = v.scores[me] | 0;
    $('#plOppScore').textContent = v.scores[opp] | 0;
    if (FX.busy && FX.phase === 'reveal') {
      if (FX.scoreEl) FX.scoreEl.textContent = String(FX.scoreFrom);
      if (FX.oppEl) FX.oppEl.textContent = String(FX.oppFrom);
    }
    $('#plMeSub').textContent = `남은 타일 ${v.myTiles.length}`;
    $('#plOppSub').textContent = `남은 타일 ${AIG.on ? v.oppLeft : Math.max(0, 9 - (v.log ? v.log.length : 0))}`;
    const meLead = v.leadSeat === me;
    $('#plMeTag').textContent = v.phase === 'over' ? '' : (meLead ? '선' : '후');
    $('#plMeTag').className = 'pl-tag' + (meLead ? '' : ' follower');
    $('#plOppTag').textContent = v.phase === 'over' ? '' : (meLead ? '후' : '선');
    $('#plOppTag').className = 'pl-tag' + (meLead ? ' follower' : '');
    $('#plMe').classList.toggle('me', true);

    /* 라운드 트랙 */
    const track = [];
    for (let i = 1; i <= 9; i++) {
      const e = (v.log || []).find((x) => x.round === i);
      let cls = '';
      if (e) cls = e.winner === me ? 'win' : e.winner ? 'lose' : 'draw';
      else if (i === v.round && v.phase !== 'over') cls = 'cur';
      track.push(`<i class="${cls}"></i>`);
    }
    $('#rbTrack').innerHTML = track.join('');
    $('#rbRound').textContent = v.phase === 'over' ? 'FINAL' : 'ROUND ' + v.round;

    /* 차례 안내 */
    const myTurn = myTurnOf(v);
    const tl = $('#turnLine');
    if (v.phase === 'over') {
      tl.textContent = '경기가 끝났습니다';
      tl.className = 'turnline wait';
    } else if (myTurn) {
      if (v.phase === 'lead') tl.textContent = '선 — 낼 타일을 고르세요';
      else tl.textContent = `후 — 상대가 ${v.leadColor === 'black' ? '흑' : '백'}을 냈습니다. 낼 타일을 고르세요`;
      tl.className = 'turnline';
    } else {
      const sec = v.remain ? directionCountdown() : 0;
      tl.textContent = (AIG.on ? 'AI가 고르는 중…' : '상대가 고르는 중…') + (sec > 0 ? ` (${sec}초)` : '');
      tl.className = 'turnline wait';
    }
    const hint = $('#rbHint');
    if (hint) hint.textContent = v.phase === 'over' ? '종료' : (myTurn ? '내 차례' : '대기');

    const ll = $('#leadLine');
    if (v.phase === 'follow' && v.leadColor) {
      ll.hidden = false;
      ll.innerHTML = `<span class="lc ${v.leadColor}">${v.leadColor === 'black' ? '흑' : '백'}</span>선이 낸 타일의 색은 <b>${v.leadColor === 'black' ? '흑' : '백'}</b>입니다 · 숫자는 숨겨져 있습니다`;
    } else {
      ll.hidden = true;
    }

    /* 내 타일 */
    const grid = $('#tileGrid');
    const canPick = myTurn && !AIG.busy;
    grid.innerHTML = BW.TILES.map((t) => {
      const color = BW.colorOf(t);
      const has = v.myTiles.includes(t);
      const cls = ['tile', color];
      if (!has) cls.push('used');
      if (has && canPick) cls.push('pick');
      return `<button type="button" class="${cls.join(' ')}" data-tile="${t}" ${(!has || !canPick) ? 'disabled' : ''}>
        <span class="t-num">${t}</span><span class="t-col">${color === 'black' ? '흑' : '백'}</span>
      </button>`;
    }).join('');
    $('#myTileCount').textContent = v.myTiles.length;
    grid.querySelectorAll('.tile[data-tile]').forEach((b) => {
      b.onclick = () => playTile(Number(b.dataset.tile));
    });

    /* 상대 타일 (뒷면) */
    const left = AIG.on ? v.oppLeft : Math.max(0, 9 - (v.log ? v.log.length : 0));
    $('#oppTileCount').textContent = left;
    $('#oppBack').innerHTML = Array.from({ length: 9 }, (_, i) => `<i class="${i >= left ? 'used' : ''}"></i>`).join('');

    /* 라운드 기록 */
    const lp = $('#roundLog');
    if (v.log && v.log.length) {
      lp.innerHTML = v.log.slice().reverse().map((e) => {
        const res = e.winner === me ? 'win' : e.winner ? 'lose' : 'draw';
        const label = e.winner === me ? '승리' : e.winner ? '패배' : '무승부';
        const mineLead = e.leadSeat === me;
        const chip = `<span class="lr-chip ${e.leadColor}">${e.leadColor === 'black' ? '흑' : '백'}</span>`;
        return `<div class="lp-row">
          <span class="lr-r">${e.round}R</span>
          <span class="lr-mid">${mineLead ? '내가 선' : '상대가 선'} · 선 색 ${chip}</span>
          <span class="lr-res ${res}">${label}</span>
        </div>`;
      }).join('');
    } else {
      lp.innerHTML = '<div class="lp-empty">아직 진행된 라운드가 없습니다.</div>';
    }

    /* 결과 카드(보드 위) — 모달이 닫혀 있을 때만 */
    const rc = $('#resultCard');
    if (v.phase === 'over' && v.over) {
      rc.hidden = false;
      const iWon = v.over.winner === me;
      const draw = v.over.winner === 'draw';
      rc.innerHTML = `<div class="rc-box">
        <span class="rc-badge">${draw ? '무승부' : iWon ? '승리' : '패배'}</span>
        <b class="rc-score">${v.over.scores[me]} : ${v.over.scores[opp]}</b>
        <span class="rc-sub">${reasonText(v.over.reason)}</span>
      </div>`;
    } else {
      rc.hidden = true;
    }

    /* AI 라운드 결과 플래시 — 연출 중에는 승패를 미리 말하지 않는다 */
    if (AIG.on && AIG.flash && !FX.busy) {
      tl.textContent = `라운드 ${AIG.flash.round} — ${AIG.flash.text}`;
      tl.className = 'turnline ' + (AIG.flash.kind === 'win' ? '' : 'wait');
    }

    const gw = $('#gameWaiting');
    if (!AIG.on && MP.role && v.status === 'wait' ) { gw.hidden = false; $('#gameWaitingText').textContent = '게임을 준비하는 중…'; }
    else gw.hidden = true;

    renderChat();
  }

  /* 타일 선택 */
  function playTile(tile) {
    if (AIG.on) { aiHumanPlay(tile); return; }
    const v = pubView();
    if (!myTurnOf(v)) return;
    if (MP.pendingTile != null) return;
    MP.pendingTile = { round: v.round, tile };
    MP.myPicks[v.round] = tile;
    sfx.place();
    renderGame();
    if (MP.role === 'host') {
      MP.pendingTile = null;
      hostPick('p1', tile);
    } else if (MP.role === 'guest') {
      const hostSid = (MP.pub && MP.pub.sids && MP.pub.sids.p1) || '';
      Net.sendDirect(hostSid, { t: 'pick', from: Net.SID, seat: MP.seat, tile, round: v.round });
      setTimeout(() => { if (MP.pendingTile) { MP.pendingTile = null; renderGame(); } }, 2500);
    }
  }

  /* =========================================================
     십이장기 (十二將棋) — AI 연습 · 1대1
     ========================================================= */
  const S12 = window.S12;
  const TGSEL = { from: -1, drop: null };
  const TGA = { on: false, level: 'normal', game: null, busy: false, recorded: false, ended: false, timer: null };
  let tgShowSeat = 'p1';

  function tgView() {
    if (TGA.on) {
      const g = TGA.game;
      return {
        mode: 'ai', seat: 'p1', board: g.board, turn: g.turn, over: g.over, trySeat: g.trySeat,
        captured: g.captured, ply: g.ply, last: g.log.length ? g.log[g.log.length - 1] : null,
        names: { p1: ACC ? ACC.nick : '나', p2: 'AI · ' + LEVEL_NAME[TGA.level] },
        status: 'playing', specs: 0, log: g.log, remain: 0,
      };
    }
    const st = MP.pub || {};
    const tg = st.tg || {};
    return {
      mode: 'mp', seat: MP.seat || 'p1', board: tg.board || null, turn: tg.turn || 'p1',
      over: tg.over || null, trySeat: tg.trySeat || null, captured: tg.captured || { p1: [], p2: [] },
      ply: tg.ply || 0, last: tg.last || null, log: tg.log || [],
      names: st.names || {}, status: st.status || 'wait', specs: st.specs | 0, remain: st.remain | 0,
    };
  }
  function tgStateFor(v) {
    return {
      board: v.board, turn: v.turn, captured: v.captured || { p1: [], p2: [] },
      over: v.over, trySeat: v.trySeat, ply: v.ply || 0, log: [],
    };
  }
  function sqName(i) {
    if (i == null || i < 0) return '-';
    const col = '가나다'[S12.colOf(i)] || '?';
    return col + (4 - S12.rowOf(i));
  }
  function pubTgView() { return tgView(); }

  /* ---- 튜토리얼 · 게임 방법 ---- */
  const TG_TUTO = [
    {
      h: '3×4 보드, 말 4개',
      body: `<div class="tg-tuto-art"><span class="ttp king">왕</span><span class="ttp jang">장</span><span class="ttp sang">상</span><span class="ttp ja">자</span></div>
        <h3>판은 3×4, 서로 말 4개</h3>
        <p>아래 두 줄이 내 진영, 위 두 줄이 상대 진영입니다. 내 말은 <b>왕 · 장 · 상 · 자</b> 하나씩입니다.<br>
        뒤줄(내 본진)에 <b>상 · 왕 · 장</b>, 그 앞줄 가운데에 <b>자</b>를 놓고 시작합니다.</p>`,
    },
    {
      h: '말마다 가는 길이 다릅니다',
      body: `<div class="tg-tuto-art"><span class="ttp king">왕</span><span class="ttp jang">장</span><span class="ttp sang">상</span><span class="ttp ja">자</span></div>
        <h3>한 칸씩만 움직입니다</h3>
        <p><b>왕</b>은 8방향 1칸, <b>장</b>은 상하좌우 1칸, <b>상</b>은 대각선 1칸, <b>자</b>는 앞으로 1칸입니다.<br>
        자가 상대 본진 맨 끝줄에 도착하면 <b>후</b>로 승격합니다. 후는 뒤 대각선만 빼고 6방향으로 움직입니다.</p>`,
    },
    {
      h: '잡은 말은 포로로 씁니다',
      body: `<div class="tg-tuto-art"><span class="ttp hu">후</span><span class="ttp ja cap">자</span></div>
        <h3>잡은 말은 내 말처럼</h3>
        <p>상대 말을 잡으면 그 말을 <b>포로</b>로 가져옵니다(후는 자로 돌아갑니다).<br>
        내 턴에 말을 옮기는 대신, 포로를 <b>빈 칸에 내려놓을 수</b> 있습니다.<br>
        단, <b>상대 본진 맨 끝줄 3칸에는 바로 내려놓을 수 없습니다.</b></p>`,
    },
    {
      h: '이기는 두 가지 길 · 트라이',
      body: `<div class="tg-tuto-art"><span class="ttp king">왕</span><span class="ttp try">트라이</span></div>
        <h3>왕을 잡거나, 왕으로 버티거나</h3>
        <p>① 상대 <b>왕을 잡으면</b> 바로 승리.<br>
        ② 내 <b>왕이 상대 본진 맨 끝줄</b>에 들어가 <b>상대 응수 한 번</b>을 버티면 <b>트라이 승리</b>입니다.<br>
        끝줄에 올라간 왕을 상대가 잡지 못하면 그 순간 내 승리입니다.</p>`,
    },
  ];
  let tgTutoStep = 0;
  let tgTutoAfter = null;
  function openTgTuto(step, after) {
    tgTutoStep = clamp(step | 0, 0, TG_TUTO.length - 1);
    tgTutoAfter = typeof after === 'function' ? after : null;
    renderTgTuto();
    openModal('modalTgTuto');
  }
  function renderTgTuto() {
    const st = TG_TUTO[tgTutoStep];
    $('#tgTutoBody').innerHTML = st.body;
    $('#tgTutoStep').textContent = (tgTutoStep + 1) + ' / ' + TG_TUTO.length;
    $('#tgTutoDots').innerHTML = TG_TUTO.map((_, i) => `<i class="${i === tgTutoStep ? 'on' : ''}"></i>`).join('');
    $('#tgTutoPrev').disabled = tgTutoStep === 0;
    $('#tgTutoNext').textContent = tgTutoStep === TG_TUTO.length - 1 ? '시작하기' : '다음';
  }
  function endTgTuto() {
    closeModal('modalTgTuto');
    if (PROF && !PROF.tgTutoSeen) { PROF.tgTutoSeen = true; saveProfile(); }
    sfx.tap();
    const cb = tgTutoAfter;
    tgTutoAfter = null;
    if (cb) cb();
  }
  const TG_GUIDE_HTML = `
    <div class="tuto-hero tg-hero"><span class="ttp king">왕</span><span class="ttp jang">장</span><span class="ttp sang">상</span><span class="ttp ja">자</span><span class="ttp hu">후</span></div>
    <h3>십이장기 한눈에</h3>
    <ul class="tuto-list">
      <li><i>1</i><span>판은 <b>3×4</b>(12칸). 아래 두 줄이 내 진영, 위 두 줄이 상대 진영입니다. 말은 <b>왕 · 장 · 상 · 자</b> 하나씩.</span></li>
      <li><i>2</i><span><b>왕</b> 8방향 1칸 · <b>장</b> 상하좌우 1칸 · <b>상</b> 대각선 1칸 · <b>자</b> 앞 1칸. 모두 한 칸씩만 갑니다.</span></li>
      <li><i>3</i><span><b>승격</b> — 자가 상대 본진 맨 끝줄에 도착하면 <b>후</b>가 됩니다. 후는 뒤 대각선 2방향을 뺀 <b>6방향</b> 1칸.</span></li>
      <li><i>4</i><span><b>포로</b> — 잡은 상대 말(후는 자로 환원)은 내 턴에 <b>빈 칸에 내려놓기</b>로 쓸 수 있습니다. 상대 본진 맨 끝줄 <b>3칸에는 놓지 못합니다.</b></span></li>
      <li><i>5</i><span><b>승리 ①</b> 상대 <b>왕 포획</b>.</span></li>
      <li><i>6</i><span><b>승리 ② 트라이</b> — 내 왕이 상대 본진 맨 끝줄에 들어가 <b>상대 응수 한 번</b>을 버티면 승리. 끝줄의 왕을 잡지 못하면 그 순간 내 승리입니다.</span></li>
      <li><i>7</i><span>둘 수 있는 수가 하나도 없으면 패배입니다. 체크(왕이 공격받는 상태)는 금지가 아니라 경고이며, 체크를 걸면 표시됩니다.</span></li>
    </ul>`;
  function openTgGuide() {
    $('#tgGuideBody').innerHTML = TG_GUIDE_HTML;
    openModal('modalTgGuide');
  }

  /* ---- AI 연습 시작 ---- */
  function openTgAI() {
    if (!ACC) return showAccountScreen();
    const cur = PROF.tg.aiLevel || 'normal';
    const info = [
      { k: 'easy', ic: '🌱', t: '쉬움', d: '수를 가끔 흘려둡니다. 규칙 익히기 좋습니다.' },
      { k: 'normal', ic: '🎯', t: '보통', d: '두 수 앞을 보고 왕을 노립니다.' },
      { k: 'hard', ic: '🔥', t: '어려움', d: '네 수 앞까지 읽고 트라이와 포획을 노립니다.' },
    ];
    $('#tgAiBody').innerHTML = `
      <p class="tg-ai-lead">${esc(ACC.nick)}님 · 난이도를 고르면 바로 시작합니다. 선공은 무작위로 정해집니다.</p>
      <div class="ai-levels">
        ${info.map((x) => `<button class="ai-level ${x.k === cur ? 'on' : ''}" data-tgl="${x.k}" type="button">
          <span class="al-ic">${x.ic}</span>
          <span class="al-tx"><b>${x.t}</b><span>${x.d}</span></span>
          <span class="al-check">${x.k === cur ? '✓' : ''}</span>
        </button>`).join('')}
      </div>
      <div class="rowbtns" style="border:0;padding:10px 0 0">
        <button class="btn primary big" id="tgAiStart" type="button">십이장기 시작</button>
      </div>`;
    openModal('modalTgAI');
    $$('#tgAiBody .ai-level').forEach((b) => {
      b.onclick = () => {
        PROF.tg.aiLevel = b.dataset.tgl; saveProfile();
        $$('#tgAiBody .ai-level').forEach((x) => {
          x.classList.toggle('on', x === b);
          x.querySelector('.al-check').textContent = x === b ? '✓' : '';
        });
        sfx.tap();
      };
    });
    $('#tgAiStart').onclick = () => {
      closeModal('modalTgAI');
      startTgAI(PROF.tg.aiLevel);
    };
  }

  function startTgAI(level) {
    if (!ACC) return showAccountScreen();
    leaveRoom(true);
    clearAITimers();
    AIG.on = false;
    TGA.on = true;
    TGA.level = level || PROF.tg.aiLevel || 'normal';
    TGA.game = S12.createGame(Math.random() < 0.5 ? 'p1' : 'p2');
    TGA.busy = false; TGA.recorded = false; TGA.ended = false;
    TGSEL.from = -1; TGSEL.drop = null;
    tgShowSeat = 'p1';
    MP.pub = null;
    go('scTg');
    renderS12();
    if (!PROF.tgTutoSeen) {
      TGA.busy = true;
      openTgTuto(0, () => { TGA.busy = false; tgKick(); });
    } else {
      tgKick();
      if (TGA.game.turn === 'p2') toast('AI가 선공입니다.');
    }
  }
  function tgKick() {
    const g = TGA.game;
    if (!g || TGA.busy) return;
    renderS12();
    if (g.over) return finishTgAI();
    if (g.turn === 'p2') {
      clearTimeout(TGA.timer);
      TGA.timer = setTimeout(tgAIMove, 620);
    }
  }
  function tgAIMove() {
    const g = TGA.game;
    if (!g || g.over || g.turn !== 'p2') return;
    const mv = S12.pickMove(g, TGA.level);
    if (!mv) return;
    const r = S12.applyMove(g, mv);
    if (!r.ok) { renderS12(); return; }
    tgSfx(r.entry);
    renderS12();
    if (g.over) setTimeout(finishTgAI, 760);
    else setTimeout(tgKick, 300);
  }
  function finishTgAI() {
    const g = TGA.game;
    if (!g || !g.over || TGA.ended) return;
    TGA.ended = true;
    renderS12();
    if (!TGA.recorded) { TGA.recorded = true; recordTg('ai', g, 'p1'); }
    sfx.tgWin();
    showTgResult(tgView());
  }
  function tgSfx(e) {
    if (!e) return;
    if (e.capture === 'king') sfx.tgWin();
    else if (e.capture) sfx.tgCapture();
    else if (e.try) sfx.tgTry();
    else if (e.check) sfx.tgCheck();
    else sfx.tgMove();
  }

  /* ---- 전적 ---- */
  function recordTg(mode, g, seat) {
    if (!PROF || !g || !g.over) return;
    const t = PROF.tg;
    const over = g.over;
    const res = over.winner === seat ? 'w' : over.winner === 'draw' ? 'd' : 'l';
    const key = res === 'w' ? 'wins' : res === 'l' ? 'losses' : 'draws';
    const part = mode === 'duel' ? t.vsDuel : t.vsAI;
    t.played += 1; t[key] += 1;
    part.played += 1;
    if (res === 'w') part.wins += 1;
    else if (res === 'l') part.losses += 1;
    else part.draws += 1;
    if (res === 'w' && over.reason === 'try') t.tryWins += 1;
    if (res === 'w' && over.reason === 'king') t.captureWins += 1;
    if (res === 'l' && over.reason === 'try') t.tryLost += 1;
    if (res === 'l' && (over.reason === 'king' || over.reason === 'stuck')) t.captureLost += 1;
    if (res === 'w') { t.streak += 1; t.bestStreak = Math.max(t.bestStreak, t.streak); }
    else if (res === 'l') t.streak = 0;
    t.recent.unshift({
      m: mode, r: res, s: g.log.length + '수', at: Date.now(), why: S12.describeOver(over),
      g: g.log.slice(-80).map((e) => ({
        n: e.n, seat: e.seat, piece: e.piece, type: e.type, from: e.from, to: e.to,
        capture: e.capture || '', try: !!e.try, promoted: !!e.promoted,
      })),
    });
    t.recent = t.recent.slice(0, 20);
    saveProfile();
    if (screen === 'scHome') renderHome();
  }

  /* ---- 결과 ---- */
  function showTgResult(v) {
    const over = v.over;
    if (!over) return;
    const seat = v.seat || 'p1';
    const iWon = over.winner === seat;
    const draw = over.winner === 'draw';
    const badge = $('#tgResBadge');
    if (badge) { badge.textContent = draw ? '무승부' : iWon ? '승리' : '패배'; badge.className = 'rh-badge ' + (iWon ? 'win' : draw ? 'draw' : 'lose'); }
    $('#tgResTitle').textContent = S12.describeOver(over);
    $('#tgResSub').textContent = `${v.ply}수 · ${v.names && v.names[seat] ? v.names[seat] : '나'} vs ${v.names ? v.names[S12.other(seat)] || '상대' : '상대'}`;
    const t = PROF.tg;
    const lines = [
      { lab: '이번 판', val: `${v.ply}수 만에 ${iWon ? '승리' : draw ? '무승부' : '패배'}`, cls: '' },
      { lab: '십이장기 전적', val: `${t.wins}승 ${t.draws}무 ${t.losses}패`, cls: '' },
      { lab: '승률', val: tgRateOf(t) + '%', cls: '' },
      { lab: '트라이 / 왕 포획', val: `${t.tryWins} / ${t.captureWins}`, cls: t.tryWins || t.captureWins ? 'good' : '' },
    ];
    $('#tgResBody').innerHTML = lines.map((l) => `<div class="rb-line ${l.cls}"><span>${l.lab}</span><b>${l.val}</b></div>`).join('')
      + (v.mode === 'mp' && MP.role !== 'spec' ? '<div class="rb-line" id="tgRematchLine"><span>다시 하기</span><b id="tgRematchVal">…</b></div>' : '');
    const rv = $('#tgResReview');
    if (rv) rv.hidden = !(v.log && v.log.length);
    openModal('modalTgResult');
    updateTgRematchLine();
  }
  function updateTgRematchLine() {
    const el = $('#tgRematchVal');
    if (!el || !MP.pub) return;
    const r = MP.pub.rematch || {};
    const me = MP.seat === 'p2' ? 'p2' : 'p1';
    el.textContent = `${r[me] ? '나 ✓' : '나 ·'} / 상대 ${r[S12.other(me)] ? '✓' : '…'}`;
  }

  /* ---- 보드 렌더 ---- */
  function renderS12() {
    if (screen !== 'scTg') return;
    if (!TGA.on && MP.role === 'host') MP.pub = hostPub();
    const v = tgView();
    const seat = TGA.on ? 'p1' : (MP.role === 'spec' ? 'p1' : (MP.seat || 'p1'));
    v.seat = seat;
    const opp = S12.other(seat);
    const names = v.names || {};
    $('#tgRoom').textContent = TGA.on ? 'AI 연습' : (MP.room ? MP.room.name : '십이장기');
    $('#tgMode').textContent = TGA.on ? ('십이장기 · AI ' + LEVEL_NAME[TGA.level]) : '십이장기 · 1대1';
    $('#tgMeName').textContent = names[seat] || '나';
    $('#tgOppName').textContent = names[opp] || (TGA.on ? 'AI' : '상대');
    $('#tgSpec').hidden = !(v.specs > 0);
    if (v.specs > 0) $('#tgSpec').textContent = '👀 ' + v.specs;

    const boardEl = $('#tgBoard');
    if (!v.board) {
      boardEl.innerHTML = '<div class="tg-waitboard">상대를 기다리는 중…</div>';
      return;
    }
    const st = tgStateFor(v);
    const myTurn = !v.over && v.turn === seat && !TGA.busy && !(MP.role === 'spec');
    const allMoves = myTurn ? S12.legalMoves(st, seat) : [];
    /* 선택한 말(또는 포로)의 갈 수 있는 칸만 표시한다 */
    const moves = TGSEL.drop
      ? allMoves.filter((m) => m.type === 'drop' && m.piece === TGSEL.drop)
      : (TGSEL.from >= 0 ? allMoves.filter((m) => m.type === 'move' && m.from === TGSEL.from) : []);
    const cells = [];
    for (let disp = 0; disp < S12.N; disp++) {
      const i = seat === 'p2' ? S12.N - 1 - disp : disp;
      const cell = v.board[i];
      const cls = ['tgcell'];
      if (cell) cls.push(cell.o === seat ? 'mine' : 'foe', 'p-' + cell.p);
      if (S12.rowOf(i) === S12.GOAL_ROW[seat]) cls.push('goal');
      if (TGSEL.from === i) cls.push('sel');
      if (moves.some((m) => m.to === i)) cls.push('can');
      if (moves.some((m) => m.to === i && m.capture)) cls.push('can-cap');
      if (v.last && (v.last.to === i)) cls.push('last');
      cells.push(`<button type="button" class="${cls.join(' ')}" data-cell="${i}" aria-label="${sqName(i)}">
        ${cell ? `<span class="tgp">${esc(S12.NAME[cell.p] || '?')}</span>` : '<span class="tgdot"></span>'}
      </button>`);
    }
    boardEl.innerHTML = cells.join('');
    boardEl.querySelectorAll('[data-cell]').forEach((b) => { b.onclick = () => tgCellClick(Number(b.dataset.cell)); });

    /* 포로 */
    const pool = (v.captured && v.captured[seat]) ? v.captured[seat] : [];
    const tray = $('#tgTray');
    if (tray) {
      tray.innerHTML = `<span class="tray-lab">포로 ${pool.length}</span>` + (pool.length
        ? pool.map((p, k) => `<button type="button" class="traypiece ${p} ${TGSEL.drop === p ? 'on' : ''}" data-drop="${p}" data-k="${k}">${esc(S12.NAME[p] || '?')}</button>`).join('')
        : '<span class="tray-empty">잡은 말이 없습니다</span>');
      tray.querySelectorAll('[data-drop]').forEach((b) => {
        b.onclick = () => {
          if (!myTurn) return;
          TGSEL.drop = TGSEL.drop === b.dataset.drop ? null : b.dataset.drop;
          TGSEL.from = -1;
          sfx.tgSelect();
          renderS12();
        };
      });
    }
    const oppPool = (v.captured && v.captured[opp]) ? v.captured[opp] : [];
    $('#tgOppCap').textContent = oppPool.length ? '포로 ' + oppPool.map((p) => S12.NAME[p] || '?').join('·') : '포로 없음';
    $('#tgMeCap').textContent = pool.length ? '포로 ' + pool.map((p) => S12.NAME[p] || '?').join('·') : '포로 없음';

    /* 차례 · 안내 */
    const tl = $('#tgTurn');
    if (v.over) {
      tl.textContent = '경기 종료 — ' + S12.describeOver(v.over);
      tl.className = 'tgturn over';
    } else if (TGA.on && v.turn === 'p2') {
      tl.textContent = 'AI가 생각 중…';
      tl.className = 'tgturn wait';
    } else if (v.turn === seat) {
      tl.textContent = TGSEL.drop ? `포로 ${S12.NAME[TGSEL.drop]}을 놓을 칸을 고르세요` : '내 차례 — 말을 고르세요';
      tl.className = 'tgturn me';
    } else {
      tl.textContent = '상대 차례';
      tl.className = 'tgturn wait';
    }
    const myKing = S12.findKing(st, seat);
    const inCheck = myKing >= 0 && !v.over && S12.isAttacked(st, myKing, opp);
    const status = $('#tgStatus');
    if (status) {
      if (v.over) status.innerHTML = `<b class="tg-badge">${esc(S12.describeOver(v.over))}</b>`;
      else if (v.trySeat === seat) status.innerHTML = '<b class="tg-badge try">트라이 선언 — 이번 상대 응수를 버티면 승리!</b>';
      else if (v.trySeat === opp) status.innerHTML = '<b class="tg-badge danger">상대 왕이 내 본진에 있습니다 — 이번 턴에 잡지 못하면 패배</b>';
      else if (inCheck) status.innerHTML = '<b class="tg-badge check">체크 — 왕이 공격받고 있습니다</b>';
      else status.innerHTML = `<span class="tg-dim">${v.ply}수 진행 · 왕을 잡거나 상대 본진 끝줄에서 버티면 승리</span>`;
    }

    /* 수 기록 */
    const log = v.log || [];
    const lp = $('#tgLog');
    if (lp) {
      lp.innerHTML = log.length ? log.slice(-24).reverse().map((e) => `<div class="lp-row tg-lp">
        <span class="lr-r">${e.n}</span>
        <span class="lr-mid">${e.seat === 'p1' ? 'P1' : 'P2'} ${esc(S12.NAME[e.piece] || '')} ${e.type === 'drop' ? esc(sqName(e.to)) + '에' : esc(sqName(e.from)) + '→' + esc(sqName(e.to))}
          ${e.capture ? `· <b class="cap">${esc(S12.NAME[e.capture] || '')} 포획</b>` : ''}${e.promoted ? ' · <b class="cap">승격</b>' : ''}</span>
      </div>`).join('') : '<div class="lp-empty">아직 둔 수가 없습니다.</div>';
    }

    /* 보드 위 결과 카드 */
    const rc = $('#tgResult');
    if (rc) {
      if (v.over) {
        rc.hidden = false;
        const iWon = v.over.winner === seat;
        rc.innerHTML = `<div class="rc-box"><span class="rc-badge">${v.over.winner === 'draw' ? '무승부' : iWon ? '승리' : '패배'}</span>
          <b class="rc-score">${esc(S12.describeOver(v.over))}</b>
          <span class="rc-sub">${v.ply}수</span></div>`;
      } else rc.hidden = true;
    }
    renderChat();
  }

  function tgCellClick(i) {
    if (TGA.on ? (TGA.busy || !TGA.game || TGA.game.over || TGA.game.turn !== 'p1') : (MP.role === 'spec' || !MP.pub || (MP.pub.tg && MP.pub.tg.turn !== MP.seat))) return;
    const v = tgView();
    const seat = TGA.on ? 'p1' : MP.seat;
    if (!v.board) return;
    const st = tgStateFor(v);
    const moves = S12.legalMoves(st, seat);
    if (TGSEL.drop) {
      const mv = moves.find((m) => m.type === 'drop' && m.to === i && m.piece === TGSEL.drop);
      if (mv) { submitTgMove(mv); return; }
    }
    if (TGSEL.from >= 0) {
      const mv = moves.find((m) => m.type === 'move' && m.from === TGSEL.from && m.to === i);
      if (mv) { submitTgMove(mv); return; }
    }
    const cell = v.board[i];
    if (cell && cell.o === seat) {
      TGSEL.from = TGSEL.from === i ? -1 : i;
      TGSEL.drop = null;
      sfx.tgSelect();
    } else {
      TGSEL.from = -1;
    }
    renderS12();
  }

  function submitTgMove(mv) {
    TGSEL.from = -1;
    TGSEL.drop = null;
    if (TGA.on) {
      const g = TGA.game;
      if (!g || g.over || g.turn !== 'p1') return;
      const r = S12.applyMove(g, mv);
      if (!r.ok) return;
      tgSfx(r.entry);
      renderS12();
      if (g.over) setTimeout(finishTgAI, 800);
      else setTimeout(tgKick, 240);
      return;
    }
    if (MP.role === 'host') {
      hostTgMove('p1', mv);
      return;
    }
    if (MP.role === 'guest') {
      const hostSid = (MP.pub && MP.pub.sids && MP.pub.sids.p1) || '';
      Net.sendDirect(hostSid, { t: 'tgm', from: Net.SID, mv });
      sfx.tgMove();
    }
  }

  /* ---- 1대1 십이장기 (방장 권위) ---- */
  function hostPubTg() {
    const a = MP.auth;
    if (!a) return null;
    const g = a.tg;
    return {
      status: a.status,
      tg: g ? {
        board: g.board, turn: g.turn, over: g.over, trySeat: g.trySeat, ply: g.ply,
        captured: { p1: g.captured.p1.slice(), p2: g.captured.p2.slice() },
        last: g.log.length ? g.log[g.log.length - 1] : null,
        log: g.log.map((e) => ({
          n: e.n, seat: e.seat, type: e.type, piece: e.piece, from: e.from, to: e.to,
          capture: e.capture || '', promoted: !!e.promoted, try: !!e.try, check: !!e.check,
        })),
      } : null,
      names: { p1: a.seats.p1 ? a.seats.p1.nick : '', p2: a.seats.p2 ? a.seats.p2.nick : '' },
      sids: { p1: a.seats.p1 ? a.seats.p1.sid : '', p2: a.seats.p2 ? a.seats.p2.sid : '' },
      ready: { p1: !!a.ready.p1, p2: !!a.ready.p2 },
      specs: a.specs.size,
      rematch: { p1: !!a.rematch.p1, p2: !!a.rematch.p2 },
      seatCount: (a.seats.p1 ? 1 : 0) + (a.seats.p2 ? 1 : 0),
      remain: 0,
    };
  }
  function hostTgStart() {
    const a = MP.auth;
    if (MP.role !== 'host' || !a) return;
    if (!a.seats.p2) { toast('아직 상대가 없습니다. 친구에게 주소를 보내세요.', true); return; }
    if (!a.ready.p2) { toast('상대가 아직 준비하지 않았습니다.', true); return; }
    a.tg = S12.createGame(Math.random() < 0.5 ? 'p1' : 'p2');
    a.status = 'playing';
    a.rematch = { p1: false, p2: false };
    MP.recorded = false;
    MP.seat = 'p1';
    TGSEL.from = -1; TGSEL.drop = null;
    Net.sendRoom({ t: 'begin', g: 's12' });
    hostBroadcast();
    go('scTg');
    renderS12();
    chatSys('십이장기를 시작합니다. 선공: ' + (a.tg.turn === 'p1' ? a.seats.p1.nick : a.seats.p2.nick));
  }
  function hostTgMove(seat, mv) {
    const a = MP.auth;
    if (!a || !a.tg || a.status !== 'playing') return;
    const g = a.tg;
    if (g.over || g.turn !== seat) return;
    const r = S12.applyMove(g, mv);
    if (!r.ok) { if (seat === MP.seat) toast(r.err, true); return; }
    tgSfx(r.entry);
    if (g.over) { a.status = 'over'; }
    hostBroadcast();
    if (r.entry) {
      chatSys(`${r.entry.seat === 'p1' ? a.seats.p1.nick : a.seats.p2.nick} — ${S12.NAME[r.entry.piece] || ''} ${r.entry.type === 'drop' ? sqName(r.entry.to) + '에 놓기' : sqName(r.entry.from) + '→' + sqName(r.entry.to)}`);
      if (g.over) onTgOverHost();
    }
  }
  function onTgOverHost() {
    const a = MP.auth;
    if (!a || !a.tg || !a.tg.over) return;
    hostBroadcast();
    if (!MP.recorded) { MP.recorded = true; recordTg('duel', a.tg, 'p1'); }
    afterFx(() => {
      if (!MP.auth || !MP.auth.tg || !MP.auth.tg.over) return;
      showTgResult(tgView());
    }, 120);
    publishRegistry();
  }

  /* ---------------------------------------------------------
     부팅 & 바인딩
     --------------------------------------------------------- */
  function bind() {
    $('#acctTabs').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-tab]');
      if (!b) return;
      acctTab = b.dataset.tab;
      $('#acctPw2').value = '';
      renderAccountScreen();
      setTimeout(() => { const f = acctTab === 'create' ? $('#acctNick') : $('#acctNick'); if (f) f.focus(); }, 40);
    });
    $('#acctGo').onclick = submitAccount;
    ['#acctNick', '#acctPw', '#acctPw2'].forEach((id) => {
      $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') submitAccount(); });
    });
    $('#acctRestore').onclick = () => {
      if (!ACC) {
        // 로그인 없이 코드로 계정 복원
        $('#saveOut').value = '';
        $('#saveIn').value = '';
        setSaveMsg('저장 코드를 붙여넣고 불러오기를 누르면 계정이 복원됩니다.');
        openModal('modalSave');
      } else openSaveCode();
    };
    $$('[data-go]').forEach((b) => {
      b.onclick = () => {
        sfx.tap();
        const g = b.dataset.go;
        if (g === 'duel') { go('scDuel'); ensureNet(); }
        else if (g === 'multi') openModal('modalMulti');
        else if (g === 'ai') { if (PROF) { PROF.aiGame = 'bw'; saveProfile(); } openAIModal(); }
        else if (g === 'tgduel') { LOBBY_GAME = 's12'; go('scLobby'); ensureNet(); }
        else if (g === 'tgai') { if (PROF) { PROF.aiGame = 's12'; saveProfile(); } openAIModal(); }
      };
    });
    $('#multiDuel').onclick = () => { closeModal('modalMulti'); go('scDuel'); ensureNet(); };
    $('#duelBack').onclick = () => go('scHome');
    $('#cardBW').onclick = () => { sfx.tap(); LOBBY_GAME = 'bw'; go('scLobby'); };
    if ($('#cardS12')) $('#cardS12').onclick = () => { sfx.tap(); LOBBY_GAME = 's12'; go('scLobby'); };
    /* ---- 십이장기 화면 ---- */
    if ($('#tgLeave')) {
      $('#tgLeave').onclick = () => {
        if (TGA.on) { TGA.on = false; clearTimeout(TGA.timer); closeModal('modalTgResult'); go('scHome'); return; }
        notice('방에서 나가면 이번 경기가 끝납니다.', () => { leaveRoom(); go('scLobby'); });
      };
    }
    if ($('#tgGuide')) $('#tgGuide').onclick = openTgGuide;
    if ($('#tgWaitGuide')) $('#tgWaitGuide').onclick = openTgGuide;
    if ($('#tgSound')) $('#tgSound').onclick = () => { PREF.muted = !PREF.muted; savePref(); updateSoundBtn(); };
    if ($('#tgTutoX')) $('#tgTutoX').onclick = () => endTgTuto();
    if ($('#tgTutoSkip')) $('#tgTutoSkip').onclick = () => endTgTuto();
    if ($('#tgTutoPrev')) $('#tgTutoPrev').onclick = () => { tgTutoStep = Math.max(0, tgTutoStep - 1); renderTgTuto(); };
    if ($('#tgTutoNext')) $('#tgTutoNext').onclick = () => {
      if (tgTutoStep >= TG_TUTO.length - 1) endTgTuto();
      else { tgTutoStep += 1; renderTgTuto(); }
    };
    if ($('#tgResHome')) $('#tgResHome').onclick = () => {
      closeModal('modalTgResult');
      if (TGA.on) { TGA.on = false; clearTimeout(TGA.timer); go('scHome'); return; }
      leaveRoom(); go('scLobby');
    };
    if ($('#tgResAgain')) $('#tgResAgain').onclick = () => {
      closeModal('modalTgResult');
      if (TGA.on) { startTgAI(TGA.level); return; }
      if (MP.role === 'host') {
        MP.auth.rematch.p1 = true;
        const both = MP.auth.rematch.p1 && MP.auth.rematch.p2;
        hostBroadcast();
        if (both) { hostTgStart(); return; }
        toast('상대의 응답을 기다리는 중입니다.');
        go('scWait'); renderWait();
      } else if (MP.role === 'guest') {
        Net.sendRoom({ t: 'again', from: Net.SID });
        toast('다시 하기 신청을 보냈습니다.');
        go('scWait'); renderWait();
      }
    };
    if ($('#tgResReview')) $('#tgResReview').onclick = () => {
      const v = tgView();
      openS12Review({ m: TGA.on ? 'ai' : 'duel', s: (v.ply || 0) + '수', at: Date.now(), why: v.over ? S12.describeOver(v.over) : '', g: (v.log || []).slice(-80) });
    };
    if ($('#resultReview')) $('#resultReview').onclick = () => {
      if (!resultCtx || !resultCtx.rounds) return;
      openReview(resultCtx.rounds, {
        me: resultCtx.me || (AIG.on ? 'p1' : MP.seat),
        result: $('#rhBadge').textContent === '승리' ? 'win' : $('#rhBadge').textContent === '패배' ? 'lose' : 'draw',
        title: $('#rhBadge').textContent,
        sub: $('#resultTitle').textContent + ' · ' + $('#resultSub').textContent,
      });
    };
    $('#lobbyBack').onclick = () => go('scDuel');
    $('#btnCreate').onclick = () => createRoom();
    $('#waitLeave').onclick = () => {
      if (MP.role === 'host' && MP.pub && MP.pub.status === 'playing') {
        notice('아직 경기가 진행 중입니다. 나가면 방이 닫힙니다.', () => { leaveRoom(); go('scLobby'); });
        return;
      }
      leaveRoom(); go('scLobby');
    };
    $('#gLeave').onclick = () => {
      if (AIG.on) { AIG.on = false; clearAITimers(); closeModal('modalResult'); go('scHome'); return; }
      notice('방에서 나가면 이번 경기가 끝납니다.', () => { leaveRoom(); go('scLobby'); });
    };
    $('#btnReady').onclick = () => {
      if (MP.role !== 'guest') return;
      const ready = !!($('#btnReady').classList.contains('on'));
      Net.sendRoom({ t: 'ready', from: Net.SID, v: !ready });
      $('#btnReady').classList.toggle('on', !ready);
      $('#btnReady').textContent = !ready ? '준비 완료 · 취소' : '준비';
      sfx.tap();
    };
    $('#btnStart').onclick = () => hostStart();
    $('#btnStats').onclick = () => openStats();
    $('#btnGuide').onclick = openGuide;
    $('#btnGuide2').onclick = openGuide;
    if ($('#btnTgGuide2')) $('#btnTgGuide2').onclick = openTgGuide;
    $('#btnWaitGuide').onclick = openGuide;
    $('#gGuide').onclick = openGuide;
    $('#btnSaveCode').onclick = openSaveCode;
    $('#btnAccount').onclick = openAccountModal;
    $('#btnSound').onclick = () => { PREF.muted = !PREF.muted; savePref(); updateSoundBtn(); };
    $('#gSound').onclick = () => { PREF.muted = !PREF.muted; savePref(); updateSoundBtn(); };
    $('#saveCopy').onclick = copySaveCode;
    $('#saveLoad').onclick = importSaveCode;
    $('#pwGo').onclick = () => {
      if (!pendingJoin) return;
      const pw = $('#pwInput').value;
      if (!pw) { $('#pwErr').textContent = '비밀번호를 입력해 주세요.'; return; }
      const pj = pendingJoin; pendingJoin = null;
      closeModal('modalPw');
      joinRoom(pj.room, pw, pj.role);
    };
    $('#pwInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#pwGo').click(); });
    $('#resultHome').onclick = () => {
      closeModal('modalResult');
      const wasAI = AIG.on;
      if (wasAI) { AIG.on = false; clearAITimers(); go('scHome'); return; }
      leaveRoom(); go('scLobby');
    };
    $('#resultAgain').onclick = () => {
      closeModal('modalResult');
      if (AIG.on) { startAIGame(AIG.level); return; }
      if (MP.role === 'host') {
        MP.auth.rematch.p1 = true;
        const both = MP.auth.rematch.p1 && MP.auth.rematch.p2;
        hostBroadcast();
        if (both) { hostStart(); return; }
        toast('상대의 응답을 기다리는 중입니다.');
        go('scWait'); renderWait();
      } else if (MP.role === 'guest') {
        Net.sendRoom({ t: 'again', from: Net.SID });
        toast('다시 하기 신청을 보냈습니다.');
        go('scWait'); renderWait();
      }
    };
    $$('#modalTuto .tuto-foot .btn').forEach((b) => {
      b.onclick = () => {
        if (b.id === 'tutoSkip') endTuto(true);
        else if (b.id === 'tutoPrev') { tutoStep = Math.max(0, tutoStep - 1); renderTuto(); }
        else if (b.id === 'tutoNext') {
          if (tutoStep >= TUTO_STEPS.length - 1) endTuto(false);
          else { tutoStep += 1; renderTuto(); }
        }
      };
    });
    $('#tutoX').onclick = () => endTuto(true);
    $$('[data-close]').forEach((b) => { b.onclick = () => closeModal(b.dataset.close); });
    $$('.modal').forEach((m) => {
      m.addEventListener('click', (e) => { if (e.target === m) m.hidden = true; });
    });
    $$('.chb-form').forEach((f) => {
      f.addEventListener('submit', (e) => {
        e.preventDefault();
        const inp = f.querySelector('input');
        if (sendChat(inp.value)) inp.value = '';
      });
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') $$('.modal:not([hidden])').forEach((m) => { m.hidden = true; });
    });
    window.addEventListener('resize', () => { if (screen === 'scGame' || screen === 'scHome') renderGame(); });
  }

  function boot() {
    bind();
    renderNetPills('idle');
    Net.init({
      onStatus: (s) => {
        renderNetPills(s);
        if (s === 'on') {
          if (ACC) Net.setNick(ACC.nick);
          Net.publishPresence(true);
          if (screen === 'scLobby') renderLobby();
          if (MP.role === 'host') publishRegistry();
          if (MP.role === 'guest' && MP.room) Net.sendRoom({ t: 'hello', from: Net.SID, nick: ACC ? ACC.nick : '' });
        }
        if (s === 'fail') setTimeout(() => { if (!Net.connected) Net.connect(); }, 3500);
      },
      onPresence: (list) => {
        MP.presence = list;
        checkOpponentPresence(list);
      },
      onRooms: () => { if (screen === 'scLobby') renderLobby(); },
      onRoomEvent: onRoomEvent,
      onDirect: (msg) => {
        if (!msg) return;
        if (MP.role === 'host') hostOnRoom(Object.assign({}, msg, { from: msg.from || msg.sid || '' }));
        else guestOnRoom(msg);
      },
      onUp: () => {
        if (MP.role === 'host' && MP.room) publishRegistry();
        if (MP.role === 'guest' && MP.room) Net.sendRoom({ t: 'hello', from: Net.SID, nick: ACC ? ACC.nick : '' });
      },
    });
    setInterval(() => {
      hostTick();
      if (screen === 'scGame' && !AIG.on) updateCountdown();
      /* 손님: 내 패나 공개 상태를 못 받아 멈춰 있으면 방장에게 다시 청한다 */
      if (MP.role === 'guest' && MP.game === 'bw' && MP.status === 'playing' && !AIG.on && !MP.myTiles.length) {
        const now = Date.now();
        if (now - (MP.helloAt || 0) > 4000) {
          MP.helloAt = now;
          Net.sendRoom({ t: 'hello', from: Net.SID, nick: ACC ? ACC.nick : '' });
        }
      }
    }, 1000);
    setInterval(() => {
      if (!Net.connected) return;
      if (screen === 'scLobby') renderLobby();
    }, 10000);
    const cur = Store.current();
    if (cur) {
      ACC = cur;
      PROF = loadProfile(cur.id);
      PROF.nick = cur.nick;
      go('scHome');
      ensureNet();
      const mig = Store.migration;
      if (mig && Array.isArray(mig.merged) && mig.merged.length) {
        setTimeout(() => toast('예전 섯다·미니게임 계정을 하나로 합쳤습니다 · 계정 ' + mig.accounts + '개'), 900);
      }
    } else {
      showAccountScreen('login');
    }
    renderNetPills(Net.status);
    updateSoundBtn();
  }

  function checkOpponentPresence(list) {
    if (!MP.room) return;
    if (MP.role === 'guest' && MP.pub && MP.pub.sids) {
      const hostSid = MP.pub.sids.p1;
      if (!hostSid) return;
      const alive = list.some((p) => p.sid === hostSid);
      if (alive) { MP.missSince = 0; return; }
      if (MP.status !== 'playing') return;
      if (!MP.missSince) MP.missSince = Date.now();
      /* 브로커가 잠깐 끊겼다 붙는 경우가 있어 8초 이상 사라졌을 때만 알린다 */
      if (Date.now() - MP.missSince > 8000 && !MP.hostGone) {
        MP.hostGone = true;
        notice('방장과 연결이 끊겨 경기가 중단되었습니다.', () => { leaveRoom(); go('scLobby'); });
      }
    }
  }

  window.addEventListener('pagehide', () => {
    try {
      if (MP.role === 'host' && MP.room) Net.clearRegistry(MP.room.id);
    } catch (e) { /* ignore */ }
  });

  /* 테스트/디버그용 */
  window.MG = {
    get account() { return ACC; },
    get profile() { return PROF; },
    get screen() { return screen; },
    get mp() { return MP; },
    get aig() { return AIG; },
    get tga() { return TGA; },
    get net() { return Net; },
    get lobbyGame() { return LOBBY_GAME; },
    setLobbyGame(g) { LOBBY_GAME = g === 's12' ? 's12' : 'bw'; },
    s12: S12,
    store: Store, migration: Store.migration,
    go, startAIGame, playTile, openStats, openGuide, openTuto,
    startTgAI, tgView, submitTgMove, tgCellClick, openTgTuto, openTgGuide, openTgAI,
    openAIModal, runRoundFx, fxClear, openReview, openS12Review, reviewRoundsFromGame,
    fxTiming: FX_T, get fxBusy() { return FX.busy; },
  };

  boot();
})();
