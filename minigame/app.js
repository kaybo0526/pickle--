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
    /* 양면포커 */
    dpDeal: () => { tone(520, 0.07, 'triangle', 0.03, 420); tone(780, 0.06, 'sine', 0.02, null, 0.07); },
    dpChip: () => { tone(1040, 0.05, 'square', 0.02); tone(1560, 0.04, 'triangle', 0.012, null, 0.04); },
    dpFold: () => { tone(330, 0.14, 'sine', 0.03, 180); },
    dpFlip: () => { tone(300, 0.1, 'square', 0.03, 640); tone(920, 0.08, 'triangle', 0.02, null, 0.09); },
    dpSuspense: () => { tone(180, 0.8, 'sine', 0.022, 340); tone(270, 0.6, 'triangle', 0.012, 520, 0.08); },
    dpDouble: () => { [660, 880, 1100, 1480, 1760].forEach((f, i) => tone(f, 0.22, 'triangle', 0.045, null, i * 0.07)); },
    dpResult: (e, seat) => {
      if (!e) return;
      if (e.draw) { tone(440, 0.2, 'sine', 0.03); return; }
      if (e.winner === seat) { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.2, 'triangle', 0.04, null, i * 0.07)); }
      else { [392, 330, 262].forEach((f, i) => tone(f, 0.2, 'sine', 0.035, null, i * 0.09)); }
    },
  };
  function updateSoundBtn() {
    for (const id of ['#btnSound', '#gSound', '#tgSound', '#dpSound', '#maSound', '#spSound', '#taSound', '#hsSound', '#hwSound']) {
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
      aiGame: 'bw', tgTutoSeen: false, dpTutoSeen: false, maTutoSeen: false, spTutoSeen: false,
      taTutoSeen: false, hsTutoSeen: false,
      maAI: { ai: 3, level: 'normal' }, spAI: { ai: 3, level: 'normal' },
      taAI: { ai: 3, level: 'normal' }, hsAI: { ai: 3, level: 'normal' },
      hwAI: { ai: 3, level: 'normal' },
      ma: {
        played: 0, wins: 0, top3: 0, scoreSum: 0, bestScore: null, longest: 0, chipBest: 0,
        streak: 0, bestStreak: 0, recent: [],
      },
      sp: {
        played: 0, wins: 0, stackSum: 0, bestStack: 0, bestTotal: 0, seedFlip: 0,
        streak: 0, bestStreak: 0, recent: [],
      },
      ta: {
        played: 0, wins: 0, top3: 0, pointSum: 0, bestPoints: 0, bestLeft: 0,
        streak: 0, bestStreak: 0, recent: [],
      },
      hw: {
        played: 0, wins: 0, top3: 0, pointSum: 0, bestPoints: 0, correct: 0, hinted: 0, bestSim: 0,
        streak: 0, bestStreak: 0, recent: [],
      },
      hs: {
        played: 0, wins: 0, top2: 0, chipsSum: 0, bestChips: 0, roundSum: 0,
        closest: null, bust: 0, streak: 0, bestStreak: 0, recent: [],
      },
      dp: {
        played: 0, wins: 0, losses: 0, draws: 0,
        vsAI: { played: 0, wins: 0, losses: 0, draws: 0 },
        vsDuel: { played: 0, wins: 0, losses: 0, draws: 0 },
        doubleTry: 0, doubleWin: 0, bestChips: 0,
        recent: [], streak: 0, bestStreak: 0, aiLevel: 'normal',
      },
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
    p.aiGame = raw.aiGame === 's12' ? 's12' : raw.aiGame === 'dp' ? 'dp' : 'bw';
    p.tgTutoSeen = !!raw.tgTutoSeen;
    p.dpTutoSeen = !!raw.dpTutoSeen;
    p.maTutoSeen = !!raw.maTutoSeen;
    p.spTutoSeen = !!raw.spTutoSeen;
    p.taTutoSeen = !!raw.taTutoSeen;
    p.hsTutoSeen = !!raw.hsTutoSeen;
    p.hwTutoSeen = !!raw.hwTutoSeen;
    const maAI = raw.maAI && typeof raw.maAI === 'object' ? raw.maAI : {};
    p.maAI = { ai: clamp(num(maAI.ai) || 3, 2, 7), level: ['easy', 'normal', 'hard'].includes(maAI.level) ? maAI.level : 'normal' };
    const spAI = raw.spAI && typeof raw.spAI === 'object' ? raw.spAI : {};
    p.spAI = { ai: clamp(num(spAI.ai) || 3, 2, 7), level: ['easy', 'normal', 'hard'].includes(spAI.level) ? spAI.level : 'normal' };
    const taAI = raw.taAI && typeof raw.taAI === 'object' ? raw.taAI : {};
    p.taAI = { ai: clamp(num(taAI.ai) || 3, 2, 7), level: ['easy', 'normal', 'hard'].includes(taAI.level) ? taAI.level : 'normal' };
    const hsAI = raw.hsAI && typeof raw.hsAI === 'object' ? raw.hsAI : {};
    p.hsAI = { ai: clamp(num(hsAI.ai) || 3, 2, 5), level: ['easy', 'normal', 'hard'].includes(hsAI.level) ? hsAI.level : 'normal' };
    const hwAI = raw.hwAI && typeof raw.hwAI === 'object' ? raw.hwAI : {};
    p.hwAI = { ai: clamp(num(hwAI.ai) || 3, 2, 7), level: ['easy', 'normal', 'hard'].includes(hwAI.level) ? hwAI.level : 'normal' };
    /* 시간 경매 전적 */
    const ta = raw.ta && typeof raw.ta === 'object' ? raw.ta : {};
    for (const k of ['played', 'wins', 'top3', 'pointSum', 'bestPoints', 'bestLeft', 'streak', 'bestStreak']) p.ta[k] = num(ta[k]);
    p.ta.recent = Array.isArray(ta.recent) ? ta.recent
      .filter((r) => r && r.rank)
      .slice(0, 10)
      .map((r) => ({
        m: r.m === 'ai' ? 'ai' : 'multi',
        rank: clamp(num(r.rank) || 1, 1, 8),
        pts: num(r.pts), left: num(r.left), at: num(r.at), p: clamp(num(r.p) || 3, 3, 8),
        names: r.names && typeof r.names === 'object' ? Object.keys(r.names).slice(0, 8).reduce((o, k) => { o[k] = String(r.names[k] || '').slice(0, 10); return o; }, {}) : {},
        rows: Array.isArray(r.rows) ? r.rows.slice(0, 8).map((x) => ({
          seat: String((x && x.seat) || 's1').slice(0, 3), nick: String((x && x.nick) || '').slice(0, 10),
          pts: num(x && x.pts), left: num(x && x.left), rank: clamp(num(x && x.rank) || 1, 1, 8),
        })) : [],
        rounds: Array.isArray(r.rounds) ? r.rounds.slice(0, 8).map((x) => ({
          r: num(x && x.r), w: x && x.w ? String(x.w).slice(0, 3) : null, tie: !!(x && x.tie),
          spent: x && x.spent && typeof x.spent === 'object' ? Object.keys(x.spent).slice(0, 8).reduce((o, k) => { o[k] = num(x.spent[k]); return o; }, {}) : {},
          pts: x && x.pts && typeof x.pts === 'object' ? Object.keys(x.pts).slice(0, 8).reduce((o, k) => { o[k] = num(x.pts[k]); return o; }, {}) : {},
        })) : [],
      })) : [];
    /* 히든 워드 전적 */
    const hw = raw.hw && typeof raw.hw === 'object' ? raw.hw : {};
    for (const k of ['played', 'wins', 'top3', 'pointSum', 'bestPoints', 'correct', 'hinted', 'streak', 'bestStreak']) p.hw[k] = num(hw[k]);
    p.hw.bestSim = Number.isFinite(Number(hw.bestSim)) ? Math.round(Number(hw.bestSim) * 10) / 10 : 0;
    p.hw.recent = Array.isArray(hw.recent) ? hw.recent.filter((r) => r && r.rank).slice(0, 10).map((r) => ({
      m: r.m === 'ai' ? 'ai' : 'multi',
      rank: clamp(num(r.rank) || 1, 1, 6),
      pts: num(r.pts), at: num(r.at), p: clamp(num(r.p) || 3, 3, 6), rounds: num(r.rounds),
      names: r.names && typeof r.names === 'object' ? Object.keys(r.names).slice(0, 8).reduce((o, k) => { o[k] = String(r.names[k] || '').slice(0, 10); return o; }, {}) : {},
      rows: Array.isArray(r.rows) ? r.rows.slice(0, 6).map((x) => ({
        seat: String((x && x.seat) || 's1').slice(0, 3), nick: String((x && x.nick) || '').slice(0, 10),
        pts: num(x && x.pts), rank: clamp(num(x && x.rank) || 1, 1, 6),
        words: Array.isArray(x && x.words) ? x.words.slice(0, 8).map((w) => String(w).slice(0, 12)) : [],
      })) : [],
      hints: Array.isArray(r.hints) ? r.hints.slice(0, 60).map((x) => ({ seat: String((x && x.seat) || '').slice(0, 3), w: String((x && x.w) || '').slice(0, 12), s: Number(x && x.s) || 0 })) : [],
      reveals: Array.isArray(r.reveals) ? r.reveals.slice(0, 20).map((x) => ({ seat: String((x && x.seat) || '').slice(0, 3), word: String((x && x.word) || '').slice(0, 12), ok: Array.isArray(x && x.ok) ? x.ok.slice(0, 6).map((y) => String(y).slice(0, 3)) : [] })) : [],
    })) : [];
    /* HIT, STAY 전적 */
    const hs = raw.hs && typeof raw.hs === 'object' ? raw.hs : {};
    for (const k of ['played', 'wins', 'top2', 'chipsSum', 'bestChips', 'roundSum', 'bust', 'streak', 'bestStreak']) p.hs[k] = num(hs[k]);
    p.hs.closest = hs.closest == null ? null : (Number.isFinite(Number(hs.closest)) ? Math.round(Number(hs.closest)) : null);
    p.hs.recent = Array.isArray(hs.recent) ? hs.recent
      .filter((r) => r && r.rank)
      .slice(0, 10)
      .map((r) => ({
        m: r.m === 'ai' ? 'ai' : 'multi',
        rank: clamp(num(r.rank) || 1, 1, 6),
        chips: num(r.chips), at: num(r.at), p: clamp(num(r.p) || 3, 3, 6),
        rounds: num(r.rounds), reason: r.reason === 'last' ? 'last' : 'rounds',
        names: r.names && typeof r.names === 'object' ? Object.keys(r.names).slice(0, 8).reduce((o, k) => { o[k] = String(r.names[k] || '').slice(0, 10); return o; }, {}) : {},
        ranking: Array.isArray(r.ranking) ? r.ranking.slice(0, 8).map((x) => ({ seat: String((x && x.seat) || 's1').slice(0, 3), chips: num(x && x.chips) })) : [],
        log: Array.isArray(r.log) ? r.log.slice(0, 20).map((x) => ({
          r: num(x && x.r), limit: num(x && x.limit), pot: num(x && x.pot),
          win: Array.isArray(x && x.win) ? x.win.slice(0, 6).map((y) => String(y).slice(0, 3)) : [],
          rows: Array.isArray(x && x.rows) ? x.rows.slice(0, 6).map((y) => ({
            seat: String((y && y.seat) || 's1').slice(0, 3),
            cards: Array.isArray(y && y.cards) ? y.cards.slice(0, 12).map(Number) : [],
            sum: Number.isFinite(Number(y && y.sum)) ? Math.round(Number(y.sum)) : 0,
            count: num(y && y.count), bust: !!(y && y.bust),
          })) : [],
        })) : [],
      })) : [];
    /* 마이너스 경매 전적 */
    const ma = raw.ma && typeof raw.ma === 'object' ? raw.ma : {};
    for (const k of ['played', 'wins', 'top3', 'scoreSum', 'longest', 'chipBest', 'streak', 'bestStreak']) p.ma[k] = num(ma[k]);
    p.ma.bestScore = Number.isFinite(Number(ma.bestScore)) ? Math.round(Number(ma.bestScore)) : null;
    p.ma.recent = Array.isArray(ma.recent) ? ma.recent
      .filter((r) => r && r.rank)
      .slice(0, 10)
      .map((r) => ({
        m: r.m === 'ai' ? 'ai' : 'multi',
        rank: clamp(num(r.rank) || 1, 1, 8),
        sc: Number.isFinite(Number(r.sc)) ? Math.round(Number(r.sc)) : 0,
        at: num(r.at), p: clamp(num(r.p) || 3, 3, 8),
        sec: Number.isFinite(Number(r.sec)) ? Math.round(Number(r.sec)) : null,
        rows: Array.isArray(r.rows) ? r.rows.slice(0, 8).map((x) => ({
          seat: String((x && x.seat) || 's1').slice(0, 3),
          nick: String((x && x.nick) || '').slice(0, 10),
          sc: Number.isFinite(Number(x && x.sc)) ? Math.round(Number(x.sc)) : 0,
          cn: Array.isArray(x && x.cn) ? x.cn.slice(0, 33).map(Number) : [],
          cx: Array.isArray(x && x.cx) ? x.cx.slice(0, 33).map(Number) : [],
          ch: num(x && x.ch),
        })) : [],
        log: Array.isArray(r.log) ? r.log.slice(0, 40).map((x) => ({
          r: num(x && x.r), t: Number.isFinite(Number(x && x.t)) ? Math.round(Number(x.t)) : null,
          w: String((x && x.w) || '').slice(0, 3), c: num(x && x.c),
        })) : [],
      })) : [];
    /* 시드 포커 전적 */
    const sp = raw.sp && typeof raw.sp === 'object' ? raw.sp : {};
    for (const k of ['played', 'wins', 'stackSum', 'bestStack', 'bestTotal', 'seedFlip', 'streak', 'bestStreak']) p.sp[k] = num(sp[k]);
    p.sp.recent = Array.isArray(sp.recent) ? sp.recent
      .filter((r) => r && r.rank)
      .slice(0, 10)
      .map((r) => ({
        m: r.m === 'ai' ? 'ai' : 'multi',
        rank: clamp(num(r.rank) || 1, 1, 6),
        st: num(r.st), at: num(r.at), p: clamp(num(r.p) || 3, 3, 6),
        names: r.names && typeof r.names === 'object' ? Object.keys(r.names).slice(0, 8).reduce((o, k) => { o[k] = String(r.names[k] || '').slice(0, 10); return o; }, {}) : {},
        rounds: Array.isArray(r.rounds) ? r.rounds.slice(0, 6).map((x) => ({
          r: num(x && x.r), pot: num(x && x.pot),
          win: Array.isArray(x && x.win) ? x.win.slice(0, 6).map((y) => String(y).slice(0, 3)) : [],
          rows: Array.isArray(x && x.rows) ? x.rows.slice(0, 6).map((y) => ({
            seat: String((y && y.seat) || 's1').slice(0, 3),
            hand: num(y && y.hand),
            seed: Number.isFinite(Number(y && y.seed)) ? Math.round(Number(y.seed)) : null,
            total: num(y && y.total),
          })) : [],
        })) : [],
      })) : [];
    /* 양면포커 전적 */
    const dp = raw.dp && typeof raw.dp === 'object' ? raw.dp : {};
    for (const k of ['played', 'wins', 'losses', 'draws', 'doubleTry', 'doubleWin', 'bestChips', 'streak', 'bestStreak']) {
      p.dp[k] = num(dp[k]);
    }
    for (const k of ['vsAI', 'vsDuel']) {
      const src = dp[k] || {};
      p.dp[k] = { played: num(src.played), wins: num(src.wins), losses: num(src.losses), draws: num(src.draws) };
    }
    p.dp.aiLevel = ['easy', 'normal', 'hard'].includes(dp.aiLevel) ? dp.aiLevel : 'normal';
    p.dp.recent = Array.isArray(dp.recent) ? dp.recent
      .filter((r) => r && ['w', 'l', 'd'].includes(r.r) && ['duel', 'ai'].includes(r.m))
      .slice(0, 10)
      .map((r) => ({
        m: r.m, r: r.r, s: String(r.s || '').slice(0, 12), at: num(r.at),
        why: typeof r.why === 'string' ? r.why.slice(0, 30) : '',
        rev: Array.isArray(r.rev) ? r.rev.slice(0, 10).map((x) => ({
          rd: num(x && x.rd),
          my: x && x.my ? { front: num(x.my.front) % 11, back: num(x.my.back) % 11 } : null,
          opp: x && x.opp ? { front: num(x.opp.front) % 11, back: num(x.opp.back) % 11 } : null,
          mySide: ['front', 'back', 'double'].includes(x && x.mySide) ? x.mySide : null,
          oppSide: ['front', 'back', 'double'].includes(x && x.oppSide) ? x.oppSide : null,
          pot: num(x && x.pot), bonus: num(x && x.bonus),
          res: ['w', 'l', 'd'].includes(x && x.res) ? x.res : 'd',
          dbl: x && x.dbl === 'win' ? 'win' : x && x.dbl === 'lose' ? 'lose' : null,
        })) : [],
      })) : [];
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
  const SCREENS = ['scAccount', 'scHome', 'scDuel', 'scLobby', 'scWait', 'scGame', 'scTg', 'scDp', 'scMulti', 'scMLobby', 'scMWait', 'scMa', 'scSp', 'scTa', 'scHs', 'scHw', 'scTour'];
  let screen = '';
  function go(name) {
    screen = name;
    if (typeof mgRoundBadge === 'function') mgRoundBadge('', false);
    const ct = document.getElementById('mgCardToast');
    if (ct) { ct.classList.remove('show'); ct.hidden = true; }
    /* 종합 서바이벌 도중에 다른 화면으로 나가면 토너먼트를 접는다 */
    if (TOUR.on && name !== 'scTour' && TOUR_GAMES.indexOf(name) < 0) tourAbort();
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
    if (name === 'scDp') renderDp();
    if (name === 'scMulti') { renderNetPills(Net.status); }
    if (name === 'scMLobby') { renderMLobby(); ensureNet(); }
    if (name === 'scMWait') renderMWait();
    if (name === 'scMa') renderMa();
    if (name === 'scSp') renderSp();
    if (name === 'scTa') renderTa();
    if (name === 'scHs') renderHs();
    if (name === 'scHw') renderHw();
    if (name === 'scTour') tourRender();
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
    const label = s === 'on' ? '연결됨' : s === 'connecting' ? '연결 중…' : s === 'retry' ? '재연결 중…' : s === 'fail' ? '연결 실패' : s === 'off' ? '끊김' : '대기';
    el.textContent = label;
    el.className = 'netpill ' + (s === 'on' ? 'on' : s === 'connecting' ? '' : 'off');
  }
  function renderNetPills(s) {
    ['#netPill', '#duelNet', '#lobbyNet', '#waitNet'].forEach((id) => setNetPill($(id), s));
    /* 게임 화면 상단에도 같은 배지 — 실제 상태를 보여 주고 누르면 다시 연결한다 */
    document.querySelectorAll('[data-netpill]').forEach((el) => setNetPill(el, s));
  }
  function installGameNetPills() {
    ['scGame', 'scMa', 'scSp', 'scTa', 'scHs', 'scHw', 'scDp', 'scTg'].forEach((id) => {
      const scr = document.getElementById(id);
      if (!scr) return;
      const right = scr.querySelector('.gbar-right');
      if (!right || right.querySelector('[data-netpill]')) return;
      const el = document.createElement('span');
      el.className = 'netpill gamepill';
      el.setAttribute('data-netpill', '1');
      el.title = '클릭하면 지금 다시 연결합니다';
      el.style.cursor = 'pointer';
      el.onclick = () => {
        if (Net.connected) { toast('실시간 연결됨 · ' + (Net.broker || '')); return; }
        toast('다시 연결하는 중…');
        Net.forceReconnect ? Net.forceReconnect('manual') : Net.connect();
      };
      right.appendChild(el);
    });
    renderNetPills(Net.status);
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
    const rec = [];
    (PROF.recent || []).forEach((r) => rec.push({ at: r.at, r: r.r, mode: r.m === 'duel' ? '1대1' : 'AI', s: r.s }));
    (PROF.tg.recent || []).forEach((r) => rec.push({ at: r.at, r: r.r, mode: '십이', s: r.s }));
    (PROF.dp.recent || []).forEach((r) => rec.push({ at: r.at, r: r.r, mode: '양면', s: r.s }));
    (PROF.ma.recent || []).forEach((r) => rec.push({ at: r.at, r: r.rank === 1 ? 'w' : r.rank <= 3 ? 'd' : 'l', mode: '경매', s: `${r.rank}위 ${r.sc}점` }));
    (PROF.sp.recent || []).forEach((r) => rec.push({ at: r.at, r: r.rank === 1 ? 'w' : 'l', mode: '시드', s: `${r.rank}위 ${r.st}칩` }));
    (PROF.ta.recent || []).forEach((r) => rec.push({ at: r.at, r: r.rank === 1 ? 'w' : r.rank <= 3 ? 'd' : 'l', mode: '시간', s: `${r.rank}위 ${r.pts}점` }));
    (PROF.hs.recent || []).forEach((r) => rec.push({ at: r.at, r: r.rank === 1 ? 'w' : 'l', mode: '힛스', s: `${r.rank}위 ${r.chips}칩` }));
    (PROF.hw.recent || []).forEach((r) => rec.push({ at: r.at, r: r.rank === 1 ? 'w' : r.rank <= 3 ? 'd' : 'l', mode: '히든워드', s: `${r.rank}위 ${r.pts}점` }));
    rec.sort((x, y) => (y.at | 0) - (x.at | 0));
    const box = $('#homeRecent');
    if (box) {
      box.innerHTML = rec.length ? rec.slice(0, 3).map((r) => `<div class="hf-line">
        <span class="hf-res ${r.r}">${r.r === 'w' ? '승' : r.r === 'l' ? '패' : '무'}</span>
        <span class="hf-mode">${esc(r.mode)}</span>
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
      tabs.innerHTML = multiStatTabs(`<button type="button" data-stat="bw" class="${statTab === 'bw' ? 'on' : ''}">흑과 백</button>
        <button type="button" data-stat="s12" class="${statTab === 's12' ? 'on' : ''}">십이장기</button>
        <button type="button" data-stat="dp" class="${statTab === 'dp' ? 'on' : ''}">양면포커</button>`);
      tabs.querySelectorAll('[data-stat]').forEach((b) => {
        b.onclick = () => { statTab = b.dataset.stat; openStats(statTab); };
      });
    }
    $('#statsBody').innerHTML = statTab === 's12' ? statBlocksTG()
      : statTab === 'dp' ? statBlocksDP()
        : statTab === 'ma' ? statBlocksMA()
          : statTab === 'sp' ? statBlocksSP()
            : statTab === 'ta' ? statBlocksTA()
              : statTab === 'hs' ? statBlocksHS()
                : statTab === 'hw' ? statBlocksHw()
                  : statBlocksBW();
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
    body.querySelectorAll('[data-mareview]').forEach((b) => {
      b.onclick = () => {
        const r = (PROF.ma.recent || [])[Number(b.dataset.mareview)];
        if (r) openMaReview(r);
      };
    });
    body.querySelectorAll('[data-tareview]').forEach((b) => {
      b.onclick = () => {
        const r = (PROF.ta.recent || [])[Number(b.dataset.tareview)];
        if (r) openTaReview(r);
      };
    });
    body.querySelectorAll('[data-hsreview]').forEach((b) => {
      b.onclick = () => {
        const r = (PROF.hs.recent || [])[Number(b.dataset.hsreview)];
        if (r) openHsReview(r);
      };
    });
    body.querySelectorAll('[data-spreview]').forEach((b) => {
      b.onclick = () => {
        const r = (PROF.sp.recent || [])[Number(b.dataset.spreview)];
        if (r) openSpReview(r);
      };
    });
    body.querySelectorAll('[data-dpreview]').forEach((b) => {
      b.onclick = () => {
        const r = (PROF.dp.recent || [])[Number(b.dataset.dpreview)];
        if (!r || !Array.isArray(r.rev)) return;
        openDpReview(r.rev, {
          result: r.r === 'w' ? 'win' : r.r === 'l' ? 'lose' : 'draw',
          title: r.r === 'w' ? '승리' : r.r === 'l' ? '패배' : '무승부',
          sub: `${r.m === 'duel' ? '1대1' : 'AI 연습'} · ${r.s}칩 · ${fmtAt(r.at)}`,
        });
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
    let game = ['bw', 's12', 'dp'].includes(PROF.aiGame) ? PROF.aiGame : 'bw';
    const INFO = {
      bw: [
        { k: 'easy', ic: '🌱', t: '쉬움', d: '무작위에 가깝게 둡니다. 처음 익히기 좋습니다.' },
        { k: 'normal', ic: '🎯', t: '보통', d: '상대 패를 추론해 최선의 한 장을 냅니다.' },
        { k: 'hard', ic: '🔥', t: '어려움', d: '추론에 더해 큰 타일을 아끼고 0으로 8 잡기를 노립니다.' },
      ],
      s12: [
        { k: 'easy', ic: '🌱', t: '쉬움', d: '가끔 수를 흘려둡니다. 규칙을 익히기 좋습니다.' },
        { k: 'normal', ic: '🎯', t: '보통', d: '두 수 앞을 보고 왕과 포로를 활용합니다.' },
        { k: 'hard', ic: '🔥', t: '어려움', d: '네 수 앞까지 읽고 트라이·포획을 노립니다.' },
      ],
      dp: [
        { k: 'easy', ic: '🌱', t: '쉬움', d: '면 선택과 베팅이 무작위에 가깝습니다. 규칙 익히기 좋습니다.' },
        { k: 'normal', ic: '🎯', t: '보통', d: '상대 앞면으로 뒷면을 추론해 면과 베팅을 고릅니다.' },
        { k: 'hard', ic: '🔥', t: '어려움', d: '공개된 카드를 세고 블러프·양면베팅 타이밍까지 노립니다.' },
      ],
    };
    const levelOf = (g) => (g === 's12' ? (PROF.tg.aiLevel || 'normal') : g === 'dp' ? (PROF.dp.aiLevel || 'normal') : (PROF.aiLevel || 'normal'));
    const setLevel = (g, v) => { if (g === 's12') PROF.tg.aiLevel = v; else if (g === 'dp') PROF.dp.aiLevel = v; else PROF.aiLevel = v; saveProfile(); };
    const GAMES = [
      { k: 'bw', t: '흑과 백', d: '타일 9장 · 최대 9라운드' },
      { k: 's12', t: '십이장기', d: '3×4 보드 · 왕을 노려라' },
      { k: 'dp', t: '양면포커', d: '칩 50개 · 앞뒤 면 심리전' },
    ];
    const START_LABEL = { bw: '흑과 백 시작', s12: '십이장기 시작', dp: '양면포커 시작' };
    const renderLevels = () => {
      const list = INFO[game];
      const sel = levelOf(game);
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
          ${GAMES.map((g) => `<button type="button" class="aig ${game === g.k ? 'on' : ''}" data-aig="${g.k}"><b>${g.t}</b><span>${g.d}</span></button>`).join('')}
        </div>
        ${renderLevels()}
        <div class="rowbtns" style="border:0;padding:10px 0 0">
          <button class="btn primary big" id="aiStart" type="button">${START_LABEL[game]}</button>
        </div>
        <div class="ai-multi">
          <div class="am-head">다인전 AI 연습 <em>나 + AI 2~7명 (최대 8인)</em></div>
          <div class="ai-games">
            <button type="button" class="aig" data-mgame="ma"><b>마이너스 경매</b><span>3~8인 · 경매와 상쇄</span></button>
            <button type="button" class="aig" data-mgame="sp"><b>시드 포커</b><span>3~8인 · 손패와 시드</span></button>
            <button type="button" class="aig" data-mgame="ta"><b>시간 경매</b><span>3~8인 · 누르고 버티기</span></button>
            <button type="button" class="aig" data-mgame="hs"><b>HIT, STAY</b><span>3~6인 · 한계 숫자</span></button>
            <button type="button" class="aig" data-mgame="hw"><b>히든 워드</b><span>3~8인 · 힌트 유사도</span></button>
          </div>
        </div>`;
      $$('#aiBody [data-aig]').forEach((b) => {
        b.onclick = () => { game = b.dataset.aig; PROF.aiGame = game; saveProfile(); sfx.tap(); paint(); };
      });
      $$('#aiBody [data-mgame]').forEach((b) => {
        b.onclick = () => { sfx.tap(); closeModal('modalAI'); openMultiAI(b.dataset.mgame); };
      });
      $$('#aiBody .ai-level').forEach((b) => {
        b.onclick = () => {
          setLevel(game, b.dataset.level);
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
        else if (game === 'dp') startDpAI(PROF.dp.aiLevel);
        else startAIGame(PROF.aiLevel);
      };
    };
    paint();
    openModal('modalAI');
  }

  function clearAITimers() {
    if (AIG.timer) { clearTimeout(AIG.timer); AIG.timer = null; }
  }
  /* 템포 — 여유 있는 라운드 시작과 상대의 고민 시간 */
  const BW_T = { intro: 660, thinkMin: 900, thinkMax: 1420, settle: 950 };
  let bwIntroTimer = null;
  let bwIntroRound = 0;
  let bwLastRound = 0;
  function bwClearIntro() {
    if (bwIntroTimer) { clearTimeout(bwIntroTimer); bwIntroTimer = null; }
    const el = $('#roundIntro');
    if (el) { el.hidden = true; el.classList.remove('show'); }
  }
  function bwIntro(round, after) {
    bwClearIntro();
    bwIntroRound = round;
    const el = $('#roundIntro');
    if (!el) { if (after) after(); return; }
    el.innerHTML = `<span>ROUND</span><b>${round}</b>`;
    el.hidden = false;
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
    sfx.slide();
    bwIntroTimer = setTimeout(() => {
      bwIntroTimer = null;
      el.hidden = true; el.classList.remove('show');
      if (after) after();
    }, BW_T.intro);
  }
  function bwThinkDelay() { return BW_T.thinkMin + Math.round(Math.random() * (BW_T.thinkMax - BW_T.thinkMin)); }

  function startAIGame(level, opts) {
    if (!ACC) return showAccountScreen();
    const o = opts || {};
    leaveRoom(true);
    clearAITimers();
    AIG.on = true;
    AIG.level = level || PROF.aiLevel || 'normal';
    AIG.seat = 'p1';
    AIG.meName = o.meName || '';
    AIG.oppName = o.oppName || '';
    AIG.tour = !!o.tour;
    AIG.game = BW.createGame(Math.random() < 0.5 ? 'p1' : 'p2');
    AIG.ai = BW.createAI(AIG.level);
    AIG.myTiles = AIG.game.tiles.p1.slice();
    AIG.oppTiles = AIG.game.tiles.p2.slice();
    AIG.busy = false; AIG.recorded = false; AIG.flash = null; AIG.ended = false;
    AIG.paused = false;
    FX.key = '';
    bwClearIntro();
    bwIntroRound = 0; bwLastRound = 0;
    fxClear();
    go('scGame');
    renderGame();
    if (!o.tour && !PROF.tutoSeen) {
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
      names: { p1: AIG.meName || (ACC ? ACC.nick : '나'), p2: AIG.oppName || ('AI · ' + LEVEL_NAME[AIG.level]) },
      specs: 0, remain: 0, awaiting: g.phase === 'over' ? null : (g.phase === 'leading' ? BW.other(g.lead) : g.lead),
      status: g.phase === 'over' ? 'over' : 'playing',
    };
  }

  function kickAI() {
    const g = AIG.game;
    if (!g || AIG.paused) return;
    renderGame();
    if (g.phase === 'over') return finishAI();
    clearAITimers();
    if (g.phase === 'open' && g.lead === 'p2') {
      /* 새 라운드 — 카드가 배분되는 여유를 두고 나서 상대가 고민한다 */
      if (bwIntroRound !== g.round) {
        bwIntro(g.round, () => { if (AIG.on && AIG.game && !AIG.paused) { clearAITimers(); AIG.timer = setTimeout(aiLead, bwThinkDelay()); } });
      } else {
        AIG.timer = setTimeout(aiLead, bwThinkDelay());
      }
    } else if (g.phase === 'leading' && g.lead === 'p1') {
      AIG.timer = setTimeout(aiFollow, bwThinkDelay());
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
      if (AIG.game.phase === 'over') { finishAI(); return; }
      /* 승패 배너 · 칩 정산을 잠시 눈으로 확인한 뒤 다음 라운드로 */
      renderGame();
      AIG.timer = setTimeout(() => { AIG.timer = null; if (AIG.on && !AIG.paused) kickAI(); }, BW_T.settle);
    }, 60);
  }

  function aiHumanPlay(tile) {
    const g = AIG.game;
    if (!g || AIG.busy || AIG.paused) return;
    if (g.phase === 'open' && g.lead === 'p1') {
      const r = BW.playLead(g, tile);
      if (r.err) return;
      AIG.myTiles = g.tiles.p1.slice();
      mgCardNote('bw', 'bw-play-' + g.round + '-' + tile, `🃏 낸 타일: ${tile}`, `${BW.colorOf(tile) === 'black' ? '흑' : '백'} 타일 · 남은 타일 ${g.tiles.p1.length}장`);
      sfx.place();
      renderGame();
      AIG.timer = setTimeout(() => { AIG.timer = null; kickAI(); }, 420);
      return;
    }
    if (g.phase === 'leading' && g.lead === 'p2') {
      const lead = g.pending;
      const r = BW.playFollow(g, tile);
      if (r.err) return;
      AIG.myTiles = g.tiles.p1.slice();
      const e = r.entry;
      mgCardNote('bw', 'bw-play-' + g.round + '-' + tile, `🃏 낸 타일: ${tile}`, `${BW.colorOf(tile) === 'black' ? '흑' : '백'} 타일로 응수`);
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
    if (TOUR.on && TOUR.phase === 'duel') { mgEndSequence('bw', aiView(), 'p1', () => tourDuelDone('bw', aiView())); return; }
    mgEndSequence('bw', aiView(), 'p1', () => showResult(aiView(), { mode: 'ai' }));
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
  /* ---------------------------------------------------------
     모든 게임 공통 마무리 연출
       ① 마지막 액션 · 승리/패배 이펙트 → ② 승패 이유 배너 → ③ 결과창
     --------------------------------------------------------- */
  const MGEND = { at: 0, until: 0, timers: [], open: null, active: false };
  /** 마무리 연출이 도는 동안 — 보드 위 결과 카드로 화면을 가리지 않는다 */
  function mgEndRunning() { return Date.now() < (MGEND.until || 0); }

  /* ---------------------------------------------------------
     공통 연출 도우미 — 차례 알약 · 남은 라운드 배지 · 받은 카드 알림
     --------------------------------------------------------- */
  const MG_LABEL = { bw: '흑과 백', s12: '십이장기', dp: '양면포커', ma: '마이너스 경매', sp: '시드 포커', ta: '시간 경매', hs: 'HIT, STAY', hw: '히든 워드', tour: '종합 서바이벌' };

  /** 상단 바의 「▶ 현재 차례: OOO」 알약 */
  function mgTurnPill(id, text, kind) {
    const el = document.getElementById(id);
    if (!el) return;
    if (!text) { el.hidden = true; return; }
    el.hidden = false;
    el.textContent = text;
    el.className = 'mg-turnpill' + (kind ? ' ' + kind : '');
  }

  const MGRL = { key: '', el: null };
  /** 남은 라운드 배지 — 3라운드 이하부터 눈에 띄게 */
  function mgRoundBadge(text, urgent) {
    let el = MGRL.el || document.getElementById('mgRoundBadge');
    if (!el) {
      el = document.createElement('div');
      el.id = 'mgRoundBadge';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      document.body.appendChild(el);
      MGRL.el = el;
    }
    if (!text) {
      if (!el.hidden) { el.hidden = true; el.className = ''; }
      MGRL.key = '';
      return;
    }
    const key = text + '|' + (urgent ? 'u' : '');
    /* 지금 화면의 헤더 바로 아래에 띄운다 — 모바일에서 헤더가 두 줄로 늘어나도 겹치지 않게 */
    const scr = document.querySelector('.screen:not([hidden])');
    const hd = scr ? scr.querySelector('header.gbar, header.bar') : null;
    if (hd) {
      const r = hd.getBoundingClientRect();
      if (r.height > 0) el.style.top = Math.max(8, Math.round(r.bottom + 8)) + 'px';
    } else el.style.top = '';
    if (MGRL.key === key && !el.hidden) return;
    MGRL.key = key;
    el.hidden = false;
    el.textContent = text;
    el.className = urgent ? 'urgent' : '';
    el.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = '';
  }
  function mgRoundLeft(game, total, round, over) {
    const t = Number(total) | 0, r = Number(round) | 0;
    if (over || t <= 0 || r <= 0) { mgRoundBadge('', false); return; }
    const left = t - r + 1;
    if (left > 3) { mgRoundBadge('', false); return; }
    if (left <= 1) mgRoundBadge(`🔥 마지막 라운드!  (${r} / ${t})`, true);
    else mgRoundBadge(`⏳ ${left}라운드 남음  (${r} / ${t})`, false);
  }

  const MGCARD = {};
  let mgCardToastTimer = null;
  function mgCardToast(text, sub) {
    let el = document.getElementById('mgCardToast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'mgCardToast';
      el.setAttribute('aria-hidden', 'true');
      document.body.appendChild(el);
    }
    el.innerHTML = `<b>${esc(text)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}`;
    el.hidden = false;
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
    clearTimeout(mgCardToastTimer);
    mgCardToastTimer = setTimeout(() => {
      el.classList.remove('show');
      setTimeout(() => { if (!el.classList.contains('show')) el.hidden = true; }, 280);
    }, 2700);
  }
  function mgCardNote(game, key, text, sub, ms) {
    if (!key) return;
    const cur = MGCARD[game];
    if (cur && cur.key === key) return;
    const now = Date.now();
    MGCARD[game] = { key, text, sub: sub || '', until: now + (ms || 2800) + 1400 };
    mgCardToast(text, sub);
    mgCardSync(game, true);
  }
  function mgCardSync(game, force) {
    const el = document.getElementById(game + 'Recv');
    if (!el) return;
    const cur = MGCARD[game];
    if (cur && Date.now() < cur.until) {
      if (force || el.dataset.key !== cur.key) {
        el.dataset.key = cur.key;
        el.innerHTML = `<b>${esc(cur.text)}</b>${cur.sub ? `<small>${esc(cur.sub)}</small>` : ''}`;
      }
      if (el.hidden) el.hidden = false;
    } else if (!el.hidden) { el.hidden = true; el.dataset.key = ''; }
  }

  /* ---------------------------------------------------------
     게임별 플레이어 결과 줄 — 한 명씩 순서대로 보여 준 뒤 우승 배너로
     --------------------------------------------------------- */
  function mgEndRows(game, view, seat) {
    const v = view || {};
    const over = v.over || {};
    const names = v.names || {};
    const nm = (s, fb) => names[s] || fb || s;
    const rows = [];
    let multi = false, summary = '', winnerName = null;
    const tagOf = (isWin, isDraw, rank, mf) => isDraw ? '무승부' : isWin ? (mf ? '1위 · 우승' : '승리') : (mf ? `${rank}위` : '패배');
    if (game === 'bw') {
      const sc = over.scores || { p1: 0, p2: 0 };
      const winner = (!over.winner || over.winner === 'draw') ? null : over.winner;
      const reasonTxt = over.reason === 'early' ? '5승 선점' : over.reason === 'decided' ? '승부 확정' : '9라운드 합계';
      ['p1', 'p2'].forEach((s) => {
        const isWin = winner === s, isDraw = !winner;
        rows.push({ seat: s, name: nm(s, s === 'p1' ? '플레이어 1' : '플레이어 2'), isMe: s === seat,
          tag: tagOf(isWin, isDraw, isWin ? 1 : 2, false), res: isDraw ? 'draw' : isWin ? 'win' : 'lose',
          score: `${sc[s] | 0}점`, detail: `${sc[s] | 0} : ${sc[s === 'p1' ? 'p2' : 'p1'] | 0} · ${reasonTxt}` });
      });
      rows.sort((a, b) => (a.res === 'win' ? 1 : 0) - (b.res === 'win' ? 1 : 0));
      summary = winner ? `${sc.p1 | 0} : ${sc.p2 | 0} · ${reasonTxt}` : `${sc.p1 | 0} : ${sc.p2 | 0} · 무승부`;
      winnerName = winner ? nm(winner, winner === 'p1' ? '플레이어 1' : '플레이어 2') : null;
    } else if (game === 's12') {
      const winner = over.winner && over.winner !== 'draw' ? over.winner : null;
      const desc = (typeof S12 !== 'undefined' && S12 && S12.describeOver) ? S12.describeOver(over) : '경기 종료';
      ['p1', 'p2'].forEach((s) => {
        const isWin = winner === s, isDraw = !winner;
        rows.push({ seat: s, name: nm(s, s === 'p1' ? '플레이어 1' : '플레이어 2'), isMe: s === seat,
          tag: tagOf(isWin, isDraw, isWin ? 1 : 2, false), res: isDraw ? 'draw' : isWin ? 'win' : 'lose',
          score: `${v.ply | 0}수`, detail: desc });
      });
      rows.sort((a, b) => (a.res === 'win' ? 1 : 0) - (b.res === 'win' ? 1 : 0));
      summary = desc;
      winnerName = winner ? nm(winner, winner === 'p1' ? '플레이어 1' : '플레이어 2') : null;
    } else if (game === 'dp') {
      const st = over.stacks || {};
      const winner = over.draw ? null : over.winner;
      const why = over.reason === 'broke' ? '파산승' : ((typeof DPE !== 'undefined' && DPE && DPE.reasonText) ? DPE.reasonText(over) : '경기 종료');
      const vr = v.seat || seat || 'p1';
      const opp = vr === 'p1' ? 'p2' : 'p1';
      ['p1', 'p2'].forEach((s) => {
        const isWin = winner === s, isDraw = !!over.draw;
        rows.push({ seat: s, name: nm(s, s === 'p1' ? '플레이어 1' : '플레이어 2'), isMe: s === seat,
          tag: tagOf(isWin, isDraw, isWin ? 1 : 2, false), res: isDraw ? 'draw' : isWin ? 'win' : 'lose',
          score: `${st[s] | 0}칩`, detail: `최종 칩 ${st[s] | 0} · ${why}` });
      });
      rows.sort((a, b) => (a.res === 'win' ? 1 : 0) - (b.res === 'win' ? 1 : 0));
      summary = `칩 ${st[vr] | 0} : ${st[opp] | 0} · ${why}`;
      winnerName = winner ? nm(winner, winner === 'p1' ? '플레이어 1' : '플레이어 2') : null;
    } else if (game === 'ma' || game === 'sp' || game === 'ta' || game === 'hs' || game === 'hw') {
      multi = true;
      const rk = (over.ranking || []).slice().sort((a, b) => (b.rank || 99) - (a.rank || 99));
      const sds = (v.log || []).filter((e) => e.type === 'showdown');
      const sd = sds.length ? sds[sds.length - 1] : null;
      rk.forEach((r) => {
        let score = '', detail = '';
        if (game === 'ma') {
          score = `${r.score | 0}점`;
          const sum = (r.counted || []).reduce((a, b) => a + (b | 0), 0);
          detail = `반영 ${(r.counted || []).join(' ') || '없음'} (${sum > 0 ? '+' : ''}${sum}) + 칩 ${r.chips | 0}`;
        } else if (game === 'sp') {
          score = `${r.stack | 0}칩`;
          const sdrow = sd ? (sd.rows || []).find((x) => x.seat === r.seat) : null;
          detail = sdrow ? `손패 ${sdrow.hand} + 시드 ${sdrow.seed} = ${sdrow.total}` : `${over.rounds || v.round || ''}라운드 · 최종 ${r.stack | 0}칩`;
        } else if (game === 'ta') {
          score = `${r.points | 0}점`;
          detail = `낙찰 ${r.wins | 0}회 · 남은 ${taFmt(r.left)}초`;
        } else if (game === 'hs') {
          score = `${r.chips | 0}칩`;
          detail = `${over.rounds || v.round || ''}라운드 · ${over.reason === 'last' ? '최후 1인' : '칩 순'}${r.alive === false ? ' · 탈락' : ''}`;
        } else {
          score = `${r.points | 0}점`;
          detail = `${over.rounds || v.round || ''}라운드 · 히든 워드 ${(r.words || []).length}개`;
        }
        rows.push({ seat: r.seat, name: r.nick || nm(r.seat, r.seat), isMe: r.seat === seat,
          tag: r.rank === 1 ? '1위 · 우승' : `${r.rank}위`, res: r.rank === 1 ? 'win' : 'lose',
          rank: r.rank, score, detail });
      });
      const top = (over.ranking || [])[0];
      if (top) {
        winnerName = top.nick || nm(top.seat, top.seat);
        summary = game === 'ma' ? `반영 큐브 합 + 칩 ${top.chips | 0} = ${top.score | 0}점`
          : game === 'sp' ? `최종 ${top.stack | 0}칩`
            : game === 'ta' ? `${over.rounds || v.round || 7}R 합계 ${top.points | 0}점`
              : game === 'hs' ? `${top.chips | 0}칩`
                : `${top.points | 0}점`;
      }
    } else if (game === 'tour') {
      multi = true;
      const rk = (over.ranking || []).slice().sort((a, b) => (b.rank || 99) - (a.rank || 99));
      rk.forEach((r) => {
        rows.push({ seat: r.seat, name: r.nick || r.seat, isMe: r.seat === seat,
          tag: r.rank === 1 ? '우승' : r.alive === false ? `${r.outRound || ''}세트 탈락` : `${r.rank}위 · 생존`,
          res: r.rank === 1 ? 'win' : 'lose', rank: r.rank, score: `${r.score | 0}점`,
          detail: `메인 ${(r.mains || []).length}판 · 데스매치 ${r.duels | 0}승` });
      });
      winnerName = over.champName || (rk.length ? rk[rk.length - 1].nick : null) || null;
      summary = '3세트 · 종합 점수 1위';
    }
    return { rows, winnerName, multi, summary };
  }

  function mgEndInfo(game, view, seat) {
    const v = view || {};
    const over = v.over || {};
    const names = v.names || {};
    let res = 'draw', why = '', title = '';
    const multi = !!(v.order && v.order.length > 2);
    if (game === 'bw') {
      const s = over.scores || { p1: 0, p2: 0 };
      const me = seat === 'p2' ? 'p2' : 'p1';
      const opp = me === 'p1' ? 'p2' : 'p1';
      const mine = s[me] | 0, theirs = s[opp] | 0;
      const zc = (v.log || []).some((e) => (e.leadTile === 0 && e.followTile === 8) || (e.leadTile === 8 && e.followTile === 0));
      res = (!over.winner || over.winner === 'draw') ? 'draw' : over.winner === me ? 'win' : 'lose';
      if (over.reason === 'early') why = `${mine} : ${theirs} — 5승 선점${zc ? ' (0으로 8을 잡은 판 포함)' : ''}!`;
      else if (over.reason === 'decided') why = `${mine} : ${theirs} — 남은 라운드로 뒤집을 수 없어 승부 확정`;
      else why = `${mine} : ${theirs} — 9라운드 합계${res === 'win' ? ' 우세' : res === 'lose' ? ' 열세' : ' 동률'}${zc ? ' · 0으로 8 잡기' : ''}`;
    } else if (game === 's12') {
      const me = seat === 'p2' ? 'p2' : 'p1';
      res = over.winner === me ? 'win' : over.winner ? 'lose' : 'draw';
      why = over.reason === 'king' ? `${over.winner === me ? '내가' : '상대가'} 왕(王)을 포획했습니다`
        : over.reason === 'try' ? '트라이(왕의 길) 성공으로 승부가 났습니다'
          : over.reason === 'stuck' ? '상대가 둘 수 있는 수가 없어 승리'
            : '경기 종료';
    } else if (game === 'dp') {
      res = over.draw ? 'draw' : over.winner === seat ? 'win' : 'lose';
      const st = over.stacks || {};
      const me = seat === 'p2' ? 'p2' : 'p1';
      const opp = me === 'p1' ? 'p2' : 'p1';
      /* 파산승 문구는 이긴 쪽 기준이므로 내 시점으로 다시 쓴다 */
      why = over.reason === 'broke'
        ? ((st[opp] | 0) <= 0 ? '상대 칩 0 — 파산승' : '내 칩 0 — 파산')
        : ((DPE && DPE.reasonText) ? DPE.reasonText(over) : '경기 종료');
      if (st[me] != null || st[opp] != null) why += ` · 칩 ${st[me] | 0} : ${st[opp] | 0}`;
    } else if (game === 'ma') {
      const rows = over.ranking || [];
      const top = rows[0], mine = rows.find((r) => r.seat === seat);
      res = mine ? (mine.rank === 1 ? 'win' : 'lose') : 'lose';
      if (top) {
        const sum = (top.counted || []).reduce((a, b) => a + (b | 0), 0);
        why = `${top.nick} 1위 — 반영 큐브 합 ${sum > 0 ? '+' + sum : sum} + 남은 칩 ${top.chips} = ${top.score}점`;
        if (mine && mine.rank !== 1) why += ` · 내 ${mine.score}점(${mine.rank}위)`;
      }
    } else if (game === 'sp') {
      const rows = over.ranking || [];
      const top = rows[0], mine = rows.find((r) => r.seat === seat);
      res = mine ? (mine.rank === 1 ? 'win' : 'lose') : 'lose';
      const sds = (v.log || []).filter((e) => e.type === 'showdown');
      const sd = sds[sds.length - 1];
      const row = top && sd ? (sd.rows || []).find((r) => r.seat === top.seat) : null;
      if (top) {
        why = row ? `${top.nick} 1위 — 손패 ${row.hand} + 시드 ${row.seed} = ${row.total}, 최고 총합`
          : `${top.nick} 1위 — 최종 ${top.stack}칩`;
        if (mine && mine.rank !== 1) why += ` · 내 ${mine.stack}칩(${mine.rank}위)`;
      }
    } else if (game === 'ta') {
      const rows = over.ranking || [];
      const top = rows[0], mine = rows.find((r) => r.seat === seat);
      res = mine ? (mine.rank === 1 ? 'win' : 'lose') : 'lose';
      if (top) {
        why = `${over.rounds || v.round || 7}R 합계 ${top.points}점 · ${top.wins}회 낙찰로 1위`;
        if (rows[1] && rows[1].points === top.points) why += ` (동점 → 남은 시간 ${taFmt(top.left)}초 우위)`;
        if (mine && mine.rank !== 1) why += ` · 내 ${mine.points}점(${mine.rank}위)`;
      }
    } else if (game === 'hs') {
      const rows = over.ranking || [];
      const top = rows[0], mine = rows.find((r) => r.seat === seat);
      res = mine ? (mine.rank === 1 ? 'win' : 'lose') : 'lose';
      if (top) why = over.reason === 'last' ? `최후 1인 — ${top.nick} ${top.chips}칩`
        : `${over.rounds || v.round}R 종료 — ${top.nick} ${top.chips}칩 1위`;
    } else if (game === 'hw') {
      const rows = over.ranking || [];
      const top = rows[0], mine = rows.find((r) => r.seat === seat);
      res = mine ? (mine.rank === 1 ? 'win' : 'lose') : 'lose';
      if (top) why = `${over.rounds || v.round}R 합계 ${top.points}점 1위`;
    } else if (game === 'tour') {
      const rows = over.ranking || [];
      const top = rows[0], mine = rows.find((r) => r.seat === seat);
      res = mine ? (mine.rank === 1 ? 'win' : 'lose') : 'lose';
      why = top ? `${top.nick} 우승 — 종합 ${top.score | 0}점` : '종합 서바이벌 종료';
    }
    if (!why) why = '경기 종료';
    title = res === 'win' ? (multi ? '우승' : '승리') : res === 'draw' ? '무승부'
      : multi ? `${(v.over && ((v.over.ranking || []).find((r) => r.seat === seat) || {}).rank) || '-'}위` : '패배';
    if (title === '-위') title = '종료';
    return { res, title, why, multi };
  }

  function mgReasonLine(why) {
    return why ? `<div class="res-why"><span>승패 이유</span><b>${esc(why)}</b></div>` : '';
  }

  function mgEndEnsure() {
    let el = document.getElementById('mgEnd');
    if (!el) {
      el = document.createElement('div');
      el.id = 'mgEnd';
      el.className = 'mgend';
      el.setAttribute('aria-hidden', 'true');
      el.innerHTML = '<i class="mge-flash"></i><div class="mge-spark"></div>'
        + '<div class="mge-panel"><span class="mge-pk"></span><div class="mge-rows"></div>'
        + '<div class="mge-banner"><span class="mge-kick"></span><b class="mge-title"></b><p class="mge-why"></p></div></div>';
      document.body.appendChild(el);
    }
    return el;
  }
  function mgEndHide() {
    const el = document.getElementById('mgEnd');
    if (el) { el.hidden = true; el.className = 'mgend'; }
    document.querySelectorAll('.mge-seat-focus').forEach((n) => n.classList.remove('mge-seat-focus'));
  }
  function mgEndSparks(el, n) {
    const box = el.querySelector('.mge-spark');
    if (!box) return;
    box.innerHTML = '';
    for (let i = 0; i < n; i++) {
      const sp = document.createElement('i');
      const a = Math.random() * Math.PI * 2;
      const r = 90 + Math.random() * 200;
      sp.style.setProperty('--tx', (Math.cos(a) * r).toFixed(1) + 'px');
      sp.style.setProperty('--ty', (Math.sin(a) * r).toFixed(1) + 'px');
      sp.style.setProperty('--sz', (3 + Math.random() * 5).toFixed(1) + 'px');
      sp.style.animationDelay = (Math.random() * 0.3).toFixed(2) + 's';
      box.appendChild(sp);
    }
  }
  function mgEndSeatFocus(seat) {
    document.querySelectorAll('.mge-seat-focus').forEach((n) => n.classList.remove('mge-seat-focus'));
    if (!seat) return;
    const el = document.querySelector('.screen:not([hidden]) [data-seat="' + seat + '"]');
    if (el) el.classList.add('mge-seat-focus');
  }

  /** 마무리 연출: ① 플레이어별 결과 순차 공개 → ② 🏆 승리 배너 → ③ 결과창 */
  function mgEndSequence(game, view, seat, open, hold) {
    const now = Date.now();
    if (MGEND.active && now < MGEND.until) {
      /* 같은 판의 중복 호출 — 열 콜백만 최신 것으로 갈아끼운다 */
      if (typeof open === 'function') MGEND.open = open;
      return false;
    }
    MGEND.timers.forEach((t) => clearTimeout(t));
    MGEND.timers = [];
    const data = mgEndRows(game, view, seat);
    const info = mgEndInfo(game, view, seat);
    const rows = data.rows;
    const label = MG_LABEL[game] || '게임';
    const el = mgEndEnsure();
    const cb = typeof open === 'function' ? open : null;

    /* 폴백 — 결과 줄을 만들 수 없는 특수한 경우 */
    if (!rows.length) {
      const wait = hold == null ? 2100 : hold;
      MGEND.active = true; MGEND.at = now; MGEND.until = now + wait + 200; MGEND.open = cb;
      el.hidden = false;
      el.className = 'mgend phase-banner ' + (info.res === 'win' ? 'win' : info.res === 'lose' ? 'lose' : 'draw');
      el.querySelector('.mge-pk').textContent = label + ' · 경기 종료';
      el.querySelector('.mge-rows').innerHTML = '';
      el.querySelector('.mge-kick').textContent = label + ' · 경기 종료';
      el.querySelector('.mge-title').textContent = info.res === 'win' ? '🏆 ' + info.title + '!' : info.title;
      el.querySelector('.mge-why').textContent = info.why;
      mgEndSparks(el, info.res === 'win' ? 22 : 12);
      MGEND.timers.push(setTimeout(() => {
        mgEndHide(); MGEND.active = false;
        const f = MGEND.open; MGEND.open = null; if (f) f();
      }, wait));
      return true;
    }

    const n = rows.length;
    const rowMs = hold != null ? Math.max(260, Math.round(hold * 0.55 / n)) : (n <= 2 ? 1150 : n === 3 ? 850 : n <= 5 ? 680 : 500);
    const lead = 320;
    const bannerWait = hold != null ? hold : (n <= 2 ? 1900 : 2000);
    const total = lead + rowMs * n + bannerWait + 180;
    MGEND.active = true; MGEND.at = now; MGEND.until = now + total + 300; MGEND.open = cb;

    document.querySelectorAll('.resultcard').forEach((r) => { r.hidden = true; });
    el.hidden = false;
    el.className = 'mgend phase-rows';
    el.querySelector('.mge-pk').textContent = `${label} · 결과 발표`;
    el.querySelector('.mge-rows').innerHTML = rows.map((r, i) => `
      <div class="mge-row ${r.res}" data-mge-i="${i}">
        <span class="mge-ava">${r.isMe ? '🙂' : (game === 'bw' || game === 's12' || game === 'dp' ? '🤖' : '🎮')}</span>
        <span class="mge-info"><b class="mge-nm">${esc(r.name)}${r.isMe ? ' (나)' : ''}</b><span class="mge-detail">${esc(r.detail || '')}</span></span>
        <span class="mge-score">${esc(r.score || '')}</span>
        <span class="mge-tag">${esc(r.tag || '')}</span>
      </div>`).join('');
    const rowEls = Array.from(el.querySelectorAll('.mge-row'));
    const bannerTitle = data.winnerName ? `🏆 ${data.winnerName} 승리!` : '🤝 무승부';
    el.querySelector('.mge-kick').textContent = `${label} · 최종 결과`;
    el.querySelector('.mge-title').textContent = bannerTitle;
    el.querySelector('.mge-why').textContent = data.summary || info.why || '';
    void el.offsetWidth;

    rows.forEach((r, i) => {
      MGEND.timers.push(setTimeout(() => {
        rowEls.forEach((re, k) => {
          if (k === i) re.classList.add('show', 'active');
          else re.classList.remove('active');
        });
        mgEndSeatFocus(r.seat);
        tone(520 + i * 50, 0.045, 'triangle', 0.014);
      }, lead + i * rowMs));
    });
    MGEND.timers.push(setTimeout(() => {
      el.classList.remove('phase-rows');
      el.classList.add('phase-banner');
      const hasChamp = !!data.winnerName;
      el.classList.add(hasChamp ? 'win' : 'draw');
      mgEndSeatFocus(null);
      mgEndSparks(el, hasChamp ? 24 : 12);
      if (info.res === 'win') { sfx.win(); tone(150, 0.5, 'sine', 0.03, 96); }
      else if (info.res === 'lose') { sfx.lose(); tone(120, 0.55, 'sine', 0.03, 82); }
      else sfx.draw();
    }, lead + n * rowMs));
    MGEND.timers.push(setTimeout(() => {
      mgEndHide();
      MGEND.active = false;
      const f = MGEND.open; MGEND.open = null;
      if (f) f();
    }, total));
    return true;
  }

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
    $('#resultBody').innerHTML = mgReasonLine(mgEndInfo('bw', view, me).why)
      + lines.map((l) => `<div class="rb-line ${l.cls}"><span>${l.lab}</span><b>${l.val}</b></div>`).join('')
      + (ctx && ctx.mode === 'mp' && MP.role !== 'spec'
        ? `<div class="rb-line" id="rematchLine"><span>다시 하기</span><b id="rematchVal">…</b></div>` : '');
    const rv = $('#resultReview');
    if (rv) {
      const has = (resultCtx.rounds || []).length > 0;
      rv.hidden = !has;
      rv.textContent = '복기 보기';
    }
    $('#resultAgain').textContent = ctx && ctx.mode === 'mp' ? '다시하기' : '다시하기';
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
  const FX_T = { reveal: 1080, result: 980 };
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
  /* 1대1 로비에서 고른 게임 — 'bw' 흑과 백 / 's12' 십이장기 / 'dp' 양면포커 */
  let LOBBY_GAME = 'bw';
  function gameName(g) { return g === 's12' ? '십이장기' : g === 'dp' ? '양면포커' : '흑과 백'; }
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
    MP.dpCard = null; MP.dpPending = 0; MP.dpDeadline = 0; MP.dpRound = 0;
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
    MP.game = room && ['bw', 's12', 'dp'].includes(room.mode) ? room.mode : LOBBY_GAME;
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
    bwClearIntro();
    if (DPA.on) { DPA.on = false; dpClearTimers(); }
    dpFxClear();
    MP.dpCard = null; MP.dpPending = 0; MP.dpDeadline = 0; MP.dpRound = 0;
    if (MP.dpRecTimer) { clearTimeout(MP.dpRecTimer); MP.dpRecTimer = null; }
    if (TGA.on) { TGA.on = false; if (TGA.timer) { clearTimeout(TGA.timer); TGA.timer = null; } }
    resetMP();
    closeModal('modalResult');
    closeModal('modalTgResult');
    closeModal('modalDpResult');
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
    if (MP.game === 'dp') return hostPubDp();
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
    if (!a) return;
    if (MP.game === 'dp') return hostSendDpPriv();
    if (!a.game) return;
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
    if (MP.game === 'dp') return hostDpStart();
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
      mgEndSequence('bw', pubView(), MP.seat, () => showResult(pubView(), { mode: 'mp' }));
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
    if (!MP.room && !MAR.room) return;
    const msg = { id: 'sys-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6), sys: true, text: String(text).slice(0, 120), at: Date.now() };
    pushChat(msg);
    if (MP.role === 'host' || MAR.host) Net.sendRoom({ t: 'chat', id: msg.id, sys: true, text: msg.text, at: msg.at });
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
    if (!MP.room && !MAR.room) { toast('채팅은 방 안에서만 할 수 있습니다', true); return false; }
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
      for (const id of ['#chatListWait', '#chatListGame', '#chatListTg', '#chatListDp', '#chatListMWait', '#chatListMa', '#chatListSp', '#chatListTa', '#chatListHs', '#chatListHw']) {
        const el = $(id);
        if (el) { el.innerHTML = html; el.scrollTop = el.scrollHeight; }
      }
    }
    const roomNow = MP.room || MAR.room;
    const where = roomNow ? (roomNow.name + ((MP.role === 'spec' || MAR.spec) ? ' · 관전' : '')) : '';
    for (const id of ['#chatWaitWhere', '#chatGameWhere', '#chatTgWhere', '#chatDpWhere', '#chatMWaitWhere', '#chatMaWhere', '#chatSpWhere', '#chatTaWhere', '#chatHsWhere', '#chatHwWhere']) {
      const el = $(id);
      if (el) el.textContent = where;
    }
  }

  /* ---------------------------------------------------------
     수신 처리
     --------------------------------------------------------- */
  function onRoomEvent(msg) {
    if (!msg) return;
    if (!MP.room && !MAR.room) return;
    if (msg.t === 'chat') {
      if (msg.sys) pushChat(msg);
      else if (msg.sid) pushChat(msg);
      return;
    }
    if (MAR.room) return mOnRoom(msg);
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
    if (msg.t === 'dpa') {
      if (!a.seats.p2 || a.seats.p2.sid !== String(msg.from || '')) return;
      if (MP.game !== 'dp' || !a.dp || a.status !== 'playing') return;
      hostDpAct('p2', msg.act);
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
        if (a.status === 'over') { closeModal('modalResult'); closeModal('modalTgResult'); closeModal('modalDpResult'); go('scWait'); renderWait(); }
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
      MP.dpCard = null; MP.dpPending = 0;
      MP.game = msg.g === 's12' ? 's12' : msg.g === 'dp' ? 'dp' : 'bw';
      TGSEL.from = -1; TGSEL.drop = null;
      DPSEL.side = null; DPSEL.amount = 1;
      dpFxClear();
      FX.key = '';
      fxClear();
      closeModal('modalResult');
      closeModal('modalTgResult');
      closeModal('modalDpResult');
      go(MP.game === 's12' ? 'scTg' : MP.game === 'dp' ? 'scDp' : 'scGame');
      if (MP.game === 's12') renderS12(); else if (MP.game === 'dp') renderDp(); else renderGame();
      /* 내 패를 못 받았을 수 있으니 상태를 한 번 더 달라고 한다 */
      setTimeout(() => {
        if (MP.role === 'guest' && MP.room) Net.sendRoom({ t: 'hello', from: Net.SID, nick: ACC ? ACC.nick : '' });
      }, 350);
      return;
    }
    if (msg.t === 'dppriv') {
      if (msg.seat && msg.seat !== MP.seat) return;
      MP.dpCard = msg.card ? { front: msg.card.front, back: msg.card.back } : null;
      if (screen === 'scDp') renderDp();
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
    if (MP.game === 'dp') {
      const dp = st.dp || {};
      MP.dpPending = 0;
      if (dp.remain) MP.dpDeadline = Date.now() + (dp.remain | 0);
      if (MP.dpRound !== dp.round) {
        MP.dpRound = dp.round;
        DPSEL.side = null; DPSEL.amount = 1;
        if (dp.phase === 'act' || dp.phase === 'pick') dpFxClear();
      }
      if (st.status === 'playing' && MP.role !== 'host' && screen !== 'scDp') go('scDp');
      renderInRoom();
      if (dp.over && MP.role !== 'spec' && !MP.recorded && !MP.dpRecTimer) {
        MP.dpRecTimer = setTimeout(() => {
          MP.dpRecTimer = null;
          if (MP.recorded || !MP.pub || !MP.pub.dp || !MP.pub.dp.over) return;
          MP.recorded = true;
          recordDp('duel', dpView(), MP.seat);
          mgEndSequence('dp', dpView(), MP.seat, () => showDpResult(dpView()));
        }, 1200);
      }
      return;
    }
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
          if ($('#modalTgResult').hidden && MP.pub && MP.pub.tg && MP.pub.tg.over) mgEndSequence('s12', pubTgView(), MP.seat, () => showTgResult(pubTgView()));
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
          if (MP.recorded && $('#modalResult').hidden) mgEndSequence('bw', pubView(), MP.seat, () => showResult(pubView(), { mode: 'mp' }));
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
    if (MP.game === 'dp') {
      const a = MP.auth;
      const g = a && a.dp;
      if (MP.role !== 'host' || !a || !g || a.status !== 'playing') return;
      if (g.phase === 'act' && g.actUntil && Date.now() > g.actUntil) {
        const seat = g.actor;
        const act = DPE.autoAction(g, seat);
        if (act) {
          const nick = a.seats[seat] ? a.seats[seat].nick : '상대';
          hostDpAct(seat, act);
          chatSys(`${nick}님 시간 초과 — 자동으로 ${act.type === 'fold' ? '포기' : act.type === 'check' ? '체크' : act.type === 'call' ? '콜' : '선택'}했습니다.`);
        }
      } else if (g.phase === 'pick' && g.actUntil && Date.now() > g.actUntil) {
        const seat = !g.pick.p1 ? 'p1' : 'p2';
        const act = DPE.autoAction(g, seat);
        if (act) hostDpAct(seat, act);
      } else if (g.phase === 'showdown' && g.nextAt && Date.now() > g.nextAt) {
        if (DPE.nextRound(g)) {
          DPSEL.side = null; DPSEL.amount = 1;
          dpFxClear();
          hostBroadcast();
        }
      }
      return;
    }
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
    if (screen === 'scDp') renderDp();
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
          <span>3×4 보드 · <b>王 · 將 · 相 · 子</b> 하나씩, 한 칸씩 이동 · 말의 화살표가 가는 길</span>
          <span><b>子</b>가 상대 끝줄에 닿으면 <b>侯</b> · 잡은 말은 <b>포로</b>로 내려놓기</span>
          <span>상대 <b>王 포획</b> 또는 <b>트라이</b>(끝줄에서 한 턴 버티기)로 승리</span>`
        : MP.game === 'dp'
        ? `<b>양면포커</b>
          <span>앞면은 서로 공개 · <b>뒷면은 나만</b> 봄 · 카드 20장</span>
          <span>앤티 1칩 → 면(앞/뒤/양면)을 정해 베팅 · <b>콜하면 공개</b>, 높은 숫자 승리</span>
          <span><b>양면베팅</b>은 2배 · 두 숫자 모두 높아야 성공(+10칩) · 칩 50개, 파산까지</span>`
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
    /* 양면포커 첫 플레이 — 대기실에서 규칙을 한 번 보여 준다 */
    if (MP.game === 'dp' && PROF && !PROF.dpTutoSeen && MP.seat && !MP.joining && $('#modalDpTuto').hidden) {
      setTimeout(() => {
        if (screen === 'scWait' && PROF && !PROF.dpTutoSeen && $('#modalDpTuto').hidden) openDpTuto(0);
      }, 450);
    }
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
    $('#gRoom').textContent = AIG.tour ? '종합 서바이벌' : AIG.on ? 'AI 연습' : (MP.room ? MP.room.name : '흑과 백');
    $('#gMode').textContent = AIG.tour ? '데스매치 · 1대1' : AIG.on ? ('AI · ' + LEVEL_NAME[AIG.level]) : '1대1';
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
    const leadTxt = (on) => v.phase === 'over' ? '' : (on ? '👑 선' : '후');
    $('#plMeTag').textContent = leadTxt(meLead);
    $('#plMeTag').className = 'pl-tag' + (meLead ? ' lead' : ' follower');
    $('#plOppTag').textContent = leadTxt(!meLead);
    $('#plOppTag').className = 'pl-tag' + (!meLead ? ' lead' : ' follower');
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
      tl.innerHTML = (AIG.on ? 'AI가 고르는 중' : '상대가 고르는 중') + ' <span class="thinkdots"><i></i><i></i><i></i></span>' + (sec > 0 ? ` <span style="opacity:.7">(${sec}초)</span>` : '');
      tl.className = 'turnline wait';
      /* 멀티 · 관전에서 라운드가 바뀌면 시작 연출을 겹쳐 보여 준다 */
      if (!AIG.on && bwLastRound && bwLastRound !== v.round && !FX.busy && v.phase !== 'over') {
        bwIntro(v.round);
      }
    }
    const hint = $('#rbHint');
    if (hint) hint.textContent = v.phase === 'over' ? '종료' : (myTurn ? '내 차례' : '대기');
    /* 현재 차례 알약 · 좌석 강조 · 선 배지 */
    const myName = names[me] || '나';
    mgTurnPill('bwTurnPill', v.phase === 'over' ? '경기 종료' : `▶ 현재 차례: ${myTurn ? myName + ' (나)' : oppName}`,
      v.phase === 'over' ? 'over' : myTurn ? 'mine' : 'wait');
    $('#plMe').classList.toggle('turn', myTurn && v.phase !== 'over');
    $('#plOpp').classList.toggle('turn', !myTurn && v.phase !== 'over');
    if ($('#plMeTurn')) $('#plMeTurn').hidden = !(myTurn && v.phase !== 'over');
    if ($('#plOppTurn')) $('#plOppTurn').hidden = !(!myTurn && v.phase !== 'over');
    mgRoundLeft('bw', 9, v.round, v.phase === 'over');
    mgCardSync('bw');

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

    bwLastRound = v.round;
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
    mgCardNote('bw', 'bw-play-' + v.round + '-' + tile, `🃏 낸 타일: ${tile}`, `${BW.colorOf(tile) === 'black' ? '흑' : '백'} 타일 · 남은 타일 ${Math.max(0, v.myTiles.length - 1)}장`);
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
     양면포커 (Double-Sided Poker) — AI 연습 · 1대1
     ========================================================= */
  const DPE = window.DP;
  const DPA = { on: false, level: 'normal', game: null, ai: null, recorded: false, ended: false, timer: null, moveAt: 0 };
  const DPSEL = { side: null, amount: 1 };
  const DPFX = { round: 0, stage: 0, timers: [], active: false };
  const DP_LEVEL_INFO = [
    { k: 'easy', ic: '🌱', t: '쉬움', d: '면 선택과 베팅이 무작위에 가깝습니다. 규칙 익히기 좋습니다.' },
    { k: 'normal', ic: '🎯', t: '보통', d: '상대 앞면으로 뒷면을 추론해 면과 베팅을 고릅니다.' },
    { k: 'hard', ic: '🔥', t: '어려움', d: '공개된 카드를 세고 블러프·양면베팅 타이밍까지 노립니다.' },
  ];

  function dpClearTimers() {
    if (DPA.timer) { clearTimeout(DPA.timer); DPA.timer = null; }
  }
  function dpFxClear() {
    DPFX.timers.forEach((t) => clearTimeout(t));
    DPFX.timers = [];
    DPFX.round = 0; DPFX.stage = 0; DPFX.active = false;
  }
  function dpFxStart(v) {
    if (!v || !v.result || DPFX.round === v.round) return;
    dpFxClear();
    DPFX.round = v.round;
    DPFX.active = true;
    DPFX.stage = 0;
    if (typeof sfx.dpSuspense === 'function') sfx.dpSuspense();
    DPFX.timers.push(setTimeout(() => {
      DPFX.stage = 1;
      if (typeof sfx.dpFlip === 'function') sfx.dpFlip();
      renderDp();
    }, 1080));
    DPFX.timers.push(setTimeout(() => {
      DPFX.stage = 2;
      const r = v.result;
      const seat = v.seat;
      if (typeof sfx.dpResult === 'function') sfx.dpResult(r, seat);
      renderDp();
      /* 팟이 승자 쪽으로 쓸려 가는 액션 */
      dpSweepPot(v);
    }, 2320));
  }

  let dpSeenShuffles = -1;
  function dpCheckShuffle(v) {
    const sh = (v && v.shuffles) | 0;
    if (dpSeenShuffles < 0) { dpSeenShuffles = sh; return; }   /* 처음 본 값은 조용히 기록 */
    if (sh > dpSeenShuffles) {
      dpSeenShuffles = sh;
      toast('덱 20장을 모두 사용했습니다 · 새 덱으로 다시 섞습니다');
    }
  }

  function dpMySeat() {
    if (DPA.on) return 'p1';
    if (MP.role === 'spec' || !MP.seat) return null;
    return MP.seat;
  }

  function dpMyCardFor(seat) {
    if (!seat) return null;
    if (DPA.on) {
      const g = DPA.game;
      return g && g.card.p1 ? { front: g.card.p1.front, back: g.card.p1.back } : null;
    }
    if (seat === 'p1' && MP.role === 'host') {
      const g = MP.auth && MP.auth.dp;
      return g && g.card.p1 ? { front: g.card.p1.front, back: g.card.p1.back } : null;
    }
    return MP.dpCard || null;
  }

  function dpView() {
    if (DPA.on) {
      const g = DPA.game;
      if (!g) return { phase: 'wait', names: {}, cards: {}, stacks: { p1: 30, p2: 30 }, seat: 'p1', myCard: null };
      const v = DPE.viewFor(g, 'p1');
      v.names = { p1: DPA.meName || (ACC ? ACC.nick : '나'), p2: DPA.oppName || ('AI · ' + LEVEL_NAME[DPA.level]) };
      v.status = g.over ? 'over' : 'playing';
      v.specs = 0;
      return v;
    }
    const st = MP.pub || {};
    const p = st.dp || null;
    const seat = dpMySeat();
    const base = p || {
      phase: st.status === 'over' ? 'over' : 'wait', round: 1, lead: 'p1', actor: null,
      level: 0, pot: 0, carry: 0, total: 0, stacks: { p1: 30, p2: 30 }, cards: {},
      decl: { p1: null, p2: null }, stake: { p1: 0, p2: 0 }, checked: {}, picked: {},
      result: null, over: null, log: [], remain: 0,
    };
    const v = Object.assign({}, base);
    v.names = st.names || {};
    v.status = st.status || base.phase;
    v.specs = st.specs | 0;
    v.seat = seat;
    v.myCard = dpMyCardFor(seat);
    return v;
  }

  function dpToCallOf(v, seat) {
    if (!v || !v.level || !seat) return 0;
    const d = v.decl && v.decl[seat];
    const mult = d && d.side === 'double' ? 2 : 1;
    return Math.max(0, v.level * mult - ((v.stake && v.stake[seat]) || 0));
  }
  function dpMaxOf(v, seat, side) {
    if (!v || !seat) return 0;
    const mult = side === 'double' ? 2 : 1;
    const mine = Math.floor((((v.stacks && v.stacks[seat]) || 0) + ((v.stake && v.stake[seat]) || 0)) / mult);
    const opp = (v.stacks && v.stacks[DPE.other(seat)]) || 0;
    return Math.max(0, Math.min(mine, (v.level || 0) + opp));
  }
  function dpNum(v, seat, side) {
    const c = v.cards && v.cards[seat];
    if (!c || !side) return null;
    if (side === 'front') return c.front;
    if (side === 'back') return c.back;
    return null;
  }

  function dpCardHtml(card, opts) {
    const o = opts || {};
    const backKnown = card && card.back != null && o.showBack !== false;
    const my = !!o.mine;
    const f = card ? card.front : null;
    const b = card ? card.back : null;
    return `<div class="dpc ${my ? 'me-card' : 'opp-card'}">
      <div class="half front">
        <span class="dpc-lab">앞면 · 공개</span>
        <span class="dpc-corner tl" aria-hidden="true">${f == null ? '·' : f}</span>
        <b class="dpc-num">${f == null ? '·' : f}</b>
        <span class="dpc-corner br" aria-hidden="true">${f == null ? '·' : f}</span>
      </div>
      <div class="half back ${backKnown ? 'known' : 'hidden'}${o.flip && backKnown ? ' flip' : ''}">
        <span class="dpc-lab">${my ? '뒷면 · 나만 봄' : (backKnown ? '뒷면 · 공개' : '뒷면 · 비공개')}</span>
        <b class="dpc-num">${backKnown ? b : '?'}</b>
      </div>
    </div>`;
  }

  /* ---- 칩 그래픽 · 이동 연출 ---- */
  /* 칩 수만큼 쌓이는 토큰 스택 — 색은 액면(25 금 / 5 적 / 1 상아)을 흉내낸다 */
  function dpChipStackHtml(n) {
    const v = Math.max(0, Math.round(Number(n) || 0));
    if (v <= 0) return '<i class="c-ivory" style="bottom:0;opacity:.28"></i>';
    const count = Math.max(1, Math.min(7, Math.ceil(Math.sqrt(v))));
    const palette = ['c-ivory', 'c-red', 'c-gold'];
    const out = [];
    for (let k = 0; k < count; k++) {
      const cls = v >= 25 ? palette[(k + 2) % 3] : v >= 8 ? palette[(k + 1) % 3] : 'c-ivory';
      out.push(`<i class="${cls}" style="bottom:${k * 2.6}px"></i>`);
    }
    return out.join('');
  }

  const DPFX2 = { prev: null };
  function dpAnchor(sel) { return $(sel); }
  function dpFlyChips(fromEl, toEl, count, kind) {
    const layer = $('#dpFxLayer');
    if (!layer || !fromEl || !toEl) return;
    const a = fromEl.getBoundingClientRect();
    const b = toEl.getBoundingClientRect();
    if (!a.width || !b.width) return;
    const n = Math.max(1, Math.min(6, Math.round(count)));
    const kinds = kind ? [kind] : ['c-gold', 'c-red', 'c-ivory'];
    for (let i = 0; i < n; i++) {
      const el = document.createElement('i');
      el.className = 'flychip ' + kinds[i % kinds.length];
      const sx = a.left + a.width / 2 - 10;
      const sy = a.top + a.height / 2 - 10;
      el.style.left = sx + 'px';
      el.style.top = sy + 'px';
      layer.appendChild(el);
      const dx = (b.left + b.width / 2 - 10) - sx;
      const dy = (b.top + b.height / 2 - 10) - sy;
      const lift = 26 + Math.min(40, Math.abs(dx) * 0.22);
      const anim = el.animate([
        { transform: 'translate(0,0) scale(.86)', opacity: 0.2, offset: 0 },
        { transform: 'translate(0,0) scale(1)', opacity: 1, offset: 0.12 },
        { transform: `translate(${dx * 0.55}px, ${dy * 0.55 - lift}px) scale(1.05)`, opacity: 1, offset: 0.58 },
        { transform: `translate(${dx}px, ${dy}px) scale(.94)`, opacity: 0.95, offset: 1 },
      ], { duration: 460 + i * 30, delay: i * 42, easing: 'cubic-bezier(.3,.75,.3,1)', fill: 'forwards' });
      const drop = () => { el.remove(); };
      anim.onfinish = drop;
      setTimeout(drop, 1400);
    }
  }
  /* 범용 칩 비행 — 어느 게임에서든 자기 fx 레이어로 좌석↔중앙 토큰을 날린다 */
  function mgChips(layerSel, fromEl, toEl, count, kind) {
    const layer = typeof layerSel === 'string' ? $(layerSel) : layerSel;
    if (!layer || !fromEl || !toEl) return;
    const a = fromEl.getBoundingClientRect();
    const b = toEl.getBoundingClientRect();
    if (!a.width || !b.width) return;
    const n = Math.max(1, Math.min(6, Math.round(count || 1)));
    const kinds = kind ? [kind] : ['c-gold', 'c-red', 'c-ivory'];
    for (let i = 0; i < n; i++) {
      const el = document.createElement('i');
      el.className = 'flychip ' + kinds[i % kinds.length];
      const sx = a.left + a.width / 2 - 10;
      const sy = a.top + a.height / 2 - 10;
      el.style.left = sx + 'px';
      el.style.top = sy + 'px';
      layer.appendChild(el);
      const dx = (b.left + b.width / 2 - 10) - sx;
      const dy = (b.top + b.height / 2 - 10) - sy;
      const lift = 24 + Math.min(40, Math.abs(dx) * 0.2);
      const anim = el.animate([
        { transform: 'translate(0,0) scale(.85)', opacity: 0.2, offset: 0 },
        { transform: 'translate(0,0) scale(1)', opacity: 1, offset: 0.14 },
        { transform: `translate(${dx * 0.5}px, ${dy * 0.5 - lift}px) scale(1.06)`, opacity: 1, offset: 0.56 },
        { transform: `translate(${dx}px, ${dy}px) scale(.94)`, opacity: 0.95, offset: 1 },
      ], { duration: 460 + i * 30, delay: i * 40, easing: 'cubic-bezier(.3,.75,.3,1)', fill: 'forwards' });
      anim.onfinish = () => el.remove();
      setTimeout(() => el.remove(), 1500);
    }
    tone(1040, 0.05, 'square', 0.016);
    tone(1560, 0.04, 'triangle', 0.01, null, 0.05);
  }

  /* 3D 카드 — key 별로 처음 뒤집힐 때만 애니메이션을 건다 */
  const FLIP_SEEN = new Set();
  function flip3d(key, front, back, opts) {
    const o = opts || {};
    if (FLIP_SEEN.has(key)) {
      return `<span class="c3d up ${o.cls || ''}" data-c3d="${esc(key)}"><span class="c3d-in"><span class="c3d-b">${back}</span><span class="c3d-f">${front}</span></span></span>`;
    }
    /* 처음 보이는 카드만 뒷면에서 앞면으로 뒤집는다 */
    if (!o.noFlip) {
      FLIP_SEEN.add(key);
      return `<span class="c3d ${o.cls || ''}" data-flip="1" data-c3d="${esc(key)}"><span class="c3d-in"><span class="c3d-b">${back}</span><span class="c3d-f">${front}</span></span></span>`;
    }
    return `<span class="c3d ${o.cls || ''}"><span class="c3d-in"><span class="c3d-b">${back}</span><span class="c3d-f">${front}</span></span></span>`;
  }
  function flipRun(scope) {
    const root = scope || document;
    const nodes = root.querySelectorAll('[data-flip]');
    let i = 0;
    nodes.forEach((el) => {
      el.removeAttribute('data-flip');
      const k = el.getAttribute('data-c3d');
      if (k) FLIP_SEEN.add(k);
      const delay = 40 + i * 110;
      setTimeout(() => { el.classList.add('up'); if (i === 0) sfx.flip(); }, delay);
      i += 1;
    });
  }

  function dpChipFloat(targetEl, text, cls) {
    const layer = $('#dpFxLayer');
    if (!layer || !targetEl || !text) return;
    const r = targetEl.getBoundingClientRect();
    const el = document.createElement('span');
    el.className = 'chipfloat' + (cls ? ' ' + cls : '');
    el.textContent = text;
    el.style.left = (r.left + r.width / 2) + 'px';
    el.style.top = (r.top - 4) + 'px';
    el.style.transform = 'translate(-50%,-100%)';
    layer.appendChild(el);
    const anim = el.animate([
      { transform: 'translate(-50%,-100%)', opacity: 0 },
      { transform: 'translate(-50%,-150%)', opacity: 1, offset: 0.35 },
      { transform: 'translate(-50%,-260%)', opacity: 0 },
    ], { duration: 1200, easing: 'ease-out', fill: 'forwards' });
    anim.onfinish = () => el.remove();
    setTimeout(() => el.remove(), 1600);
  }

  /* 베팅으로 팟에 칩이 날아가는 액션 — 스테이크 증가분을 본다 */
  function dpWatchChips(v) {
    const p = DPFX2.prev;
    const st = (v && v.stake) || {};
    const seat = v && v.seat;
    if (!seat) { DPFX2.prev = null; return; }
    if (p && p.round === v.round && (v.phase === 'act' || v.phase === 'pick')) {
      const mineSel = '#dpSeatMe .dps-chips';
      const oppSel = '#dpSeatOpp .dps-chips';
      [['p1', seat === 'p1' ? mineSel : oppSel], ['p2', seat === 'p2' ? mineSel : oppSel]].forEach(([sid, sel]) => {
        const was = (p.stake && p.stake[sid]) || 0;
        const now = st[sid] || 0;
        if (now > was) dpFlyChips($(sel), $('#dpPotBox'), Math.min(5, Math.max(1, now - was)));
      });
    }
    DPFX2.prev = { round: v.round, stake: { p1: st.p1 || 0, p2: st.p2 || 0 }, phase: v.phase };
  }

  /* 라운드 결산 — 이기면 팟이 내 쪽으로, 지면 상대 쪽으로 쓸려 간다 */
  function dpSweepPot(v) {
    const r = v && v.result;
    if (!r) return;
    const seat = v.seat || 'p1';
    const potBox = $('#dpPotBox');
    const meChips = $('#dpSeatMe .dps-chips') || $('#dpSeatMe');
    const oppChips = $('#dpSeatOpp .dps-chips') || $('#dpSeatOpp');
    if (r.draw) { dpChipFloat(potBox, '이월', ''); return; }
    const iWon = r.winner === seat;
    const target = iWon ? meChips : oppChips;
    dpFlyChips(potBox, target, Math.min(6, Math.max(2, Math.ceil(Math.sqrt((r.pot || 1) + 1)))));
    const won = (r.pot | 0) + (r.carryBefore | 0);
    if (won > 0 && iWon) dpChipFloat(target, '+' + won);
    if (won > 0 && !iWon) dpChipFloat(oppChips, '+' + won);
    if (r.bonus) {
      const loserEl = iWon ? oppChips : meChips;
      setTimeout(() => {
        dpFlyChips(loserEl, target, Math.min(6, Math.max(1, Math.round(r.bonus / 2))));
        dpChipFloat(target, '+' + r.bonus + ' 보너스');
      }, 520);
    }
  }

  function dpDeclText(decl) {
    if (!decl) return '면 선택 전';
    if (decl.side === 'double') return `양면 · ${decl.amount}칩 ×2`;
    return `${DPE.sideName(decl.side)} · ${decl.amount}칩`;
  }
  function dpDeclClass(decl) {
    if (!decl) return 'dpdecl';
    return 'dpdecl on' + (decl.side === 'double' ? ' dbl' : '');
  }

  function dpSfxAction(a, entry) {
    if (entry) {
      if (entry.reason === 'double-win') { if (sfx.dpDouble) sfx.dpDouble(); return; }
      if (entry.reason === 'double-lose') { if (sfx.bad) sfx.bad(); return; }
      if (entry.reason === 'fold') { if (sfx.dpFold) sfx.dpFold(); return; }
    }
    if (!a) return;
    if (a.type === 'bet' || a.type === 'raise' || a.type === 'call' || a.type === 'allin') { if (sfx.dpChip) sfx.dpChip(); }
    else if (sfx.tap) sfx.tap();
  }

  /* ---- 화면 렌더 ---- */
  let dpLastRound = -1;
  function renderDp() {
    if (screen !== 'scDp') return;
    const v = dpView();
    if (v.phase === 'showdown' || v.phase === 'over') dpFxStart(v);
    const seat = v.seat || null;
    const viewSeat = seat || 'p1';
    const oppSeat = DPE.other(viewSeat);
    const names = v.names || {};
    const spec = !seat;
    const revealed = (v.phase === 'showdown' || v.phase === 'over') && (!DPFX.active || DPFX.stage >= 1);

    $('#dpRoom').textContent = DPA.tour ? '종합 서바이벌' : DPA.on ? 'AI 연습' : (MP.room ? MP.room.name : '양면포커');
    $('#dpMode').textContent = DPA.tour ? '양면포커 · 데스매치' : DPA.on ? ('양면포커 · AI ' + LEVEL_NAME[DPA.level]) : (spec ? '양면포커 · 관전' : '양면포커 · 1대1');
    const sp = $('#dpSpec');
    if (sp) { sp.hidden = !(v.specs > 0); if (v.specs > 0) sp.textContent = '👀 ' + v.specs; }
    $('#dpRound').textContent = v.over ? '경기 종료' : `라운드 ${v.round || 1}`;
    const deckEl = $('#dpDeck');
    if (deckEl) {
      const left = v.deckLeft == null ? 20 : v.deckLeft;
      const sh = v.shuffles | 0;
      deckEl.textContent = sh > 0 ? `덱 ${left}장 · 재셔플 ${sh}` : `덱 ${left}장`;
      deckEl.classList.toggle('low', left <= 4);
    }
    if (typeof dpCheckShuffle === 'function') dpCheckShuffle(v);
    $('#dpMeName').textContent = (names[viewSeat] || (DPA.on ? '나' : '플레이어 1')) + (seat ? ' (나)' : '');
    $('#dpOppName').textContent = names[oppSeat] || (DPA.on ? 'AI' : '상대');
    const stacksShow = (DPFX.active && DPFX.stage < 2 && v.result && v.result.stacksBefore) ? v.result.stacksBefore : (v.stacks || {});
    const myStack = stacksShow[viewSeat] | 0;
    const oppStack = stacksShow[oppSeat] | 0;
    $('#dpMeChips').textContent = myStack;
    $('#dpOppChips').textContent = oppStack;
    if ($('#dpMeStack')) $('#dpMeStack').innerHTML = dpChipStackHtml(myStack);
    if ($('#dpOppStack')) $('#dpOppStack').innerHTML = dpChipStackHtml(oppStack);
    const stMe = (v.stake && v.stake[viewSeat]) | 0;
    const stOpp = (v.stake && v.stake[oppSeat]) | 0;
    $('#dpMeStake').innerHTML = stMe ? `이번 판 <b>${stMe}</b>` : '';
    $('#dpOppStake').innerHTML = stOpp ? `이번 판 <b>${stOpp}</b>` : '';
    const potLive = (v.pot | 0) + (v.carry | 0);
    const potShow = (v.phase === 'showdown' || v.phase === 'over') && v.result ? (v.result.pot | 0) : potLive;
    const potEl = $('#dpPotNum');
    if (potEl) {
      const changed = potEl.textContent !== String(potShow);
      potEl.textContent = potShow;
      if (changed) {
        potEl.classList.remove('bump');
        void potEl.offsetWidth;
        potEl.classList.add('bump');
      }
    }
    if ($('#dpPotStack')) $('#dpPotStack').innerHTML = dpChipStackHtml(potShow);
    $('#dpCarry').textContent = (v.carry | 0) ? `이월 ${v.carry} 포함` : (v.phase === 'showdown' && v.result && v.result.carryBefore ? `이월 ${v.result.carryBefore} 포함` : '이월 없음');
    dpWatchChips(v);

    const myCard = v.myCard;
    const oppCard = v.cards ? v.cards[oppSeat] : null;
    const flipNow = DPFX.active && DPFX.stage === 1;
    const dealing = dpLastRound !== (v.round | 0);
    dpLastRound = v.round | 0;
    if (dealing && myCard && !spec && v.phase !== 'over') {
      mgCardNote('dp', 'dp-deal-' + (v.round | 0) + '-' + myCard.front + '-' + myCard.back,
        `🃏 받은 카드: 앞면 ${myCard.front} · 뒷면 ${myCard.back}`, '앞면은 서로 보이고, 뒷면은 나만 봅니다');
    }
    mgCardSync('dp');
    /* 선 · 차례 · 남은 승부 배지 */
    const dLeadMe = v.lead === viewSeat;
    if ($('#dpMeLead')) $('#dpMeLead').hidden = !dLeadMe;
    if ($('#dpOppLead')) $('#dpOppLead').hidden = dLeadMe;
    const pickTurn = !(v.picked && v.picked[viewSeat]) ? viewSeat : oppSeat;
    const dTurnSeat = v.phase === 'over' ? null : v.phase === 'act' ? v.actor : v.phase === 'pick' ? pickTurn : null;
    const dTurnName = dTurnSeat ? (names[dTurnSeat] || (dTurnSeat === viewSeat ? (DPA.on ? '나' : '플레이어 1') : (DPA.on ? 'AI' : '상대'))) : '';
    mgTurnPill('dpTurnPill', v.phase === 'over' ? '경기 종료'
      : v.phase === 'pick' ? `▶ 현재 차례: ${dTurnName} (면 선택)`
        : v.phase === 'act' && dTurnSeat ? `▶ 현재 차례: ${dTurnName}${dTurnSeat === viewSeat && !spec ? ' (나)' : ''}`
          : v.phase === 'showdown' ? '쇼다운 공개' : '카드 배분 중', v.phase === 'over' ? 'over' : (dTurnSeat === viewSeat && !spec ? 'mine' : 'wait'));
    if ($('#dpSeatMe')) $('#dpSeatMe').classList.toggle('turn', dTurnSeat === viewSeat);
    if ($('#dpSeatOpp')) $('#dpSeatOpp').classList.toggle('turn', dTurnSeat === oppSeat);
    if ($('#dpMeTurn')) $('#dpMeTurn').hidden = !(dTurnSeat === viewSeat);
    if ($('#dpOppTurn')) $('#dpOppTurn').hidden = !(dTurnSeat === oppSeat);
    const dStMe = (v.stacks && v.stacks[viewSeat]) | 0, dStOpp = (v.stacks && v.stacks[oppSeat]) | 0;
    const dLowSt = Math.min(dStMe, dStOpp);
    if (v.phase !== 'over' && dLowSt <= 10) {
      const lowWho = dStMe <= dStOpp ? (names[viewSeat] || (DPA.on ? '나' : '플레이어 1')) : (names[oppSeat] || (DPA.on ? 'AI' : '상대'));
      mgRoundBadge(dLowSt <= 5 ? `🔥 마무리 승부! ${lowWho} ${dLowSt}칩` : `⏳ 마무리 승부 · ${lowWho} ${dLowSt}칩`, dLowSt <= 5);
    } else mgRoundBadge('', false);
    $('#dpMyCards').innerHTML = dpCardHtml(myCard, { mine: true, showBack: true }).replace('class="dpc ', 'class="dpc ' + (dealing ? 'dealing ' : ''));
    $('#dpOppCards').innerHTML = dpCardHtml(oppCard, { mine: false, showBack: revealed, flip: flipNow });

    $('#dpMyDecl').textContent = spec ? '관전' : dpDeclText(v.decl && v.decl[viewSeat]);
    $('#dpMyDecl').className = spec ? 'dpdecl' : dpDeclClass(v.decl && v.decl[viewSeat]);
    const oppDecl = v.decl && v.decl[oppSeat];
    $('#dpOppDecl').textContent = oppDecl ? dpDeclText(oppDecl) : '면 선택 전';
    $('#dpOppDecl').className = dpDeclClass(oppDecl);

    /* 차례 안내 */
    const tl = $('#dpTurn');
    const myTurn = !spec && (v.phase === 'act' ? v.actor === viewSeat : v.phase === 'pick' ? !(v.picked && v.picked[viewSeat]) : false);
    if (v.phase === 'over') tl.textContent = '경기 종료';
    else if (v.phase === 'showdown') tl.textContent = DPFX.active && DPFX.stage < 2 ? '쇼다운…' : '라운드 결과';
    else if (v.phase === 'pick') tl.textContent = spec ? '면 선택 중 · 관전' : (v.picked && v.picked[viewSeat] ? '상대 선택 기다리는 중' : '공개할 면을 고르세요');
    else if (!v.cards || !v.cards[viewSeat]) tl.textContent = '카드 배분 중…';
    else if (spec) tl.textContent = (v.actor === 'p1' ? (names.p1 || 'P1') : (names.p2 || 'P2')) + '님 차례 · 관전';
    else if (myTurn) tl.textContent = v.level > 0 ? '내 차례 — 콜 · 레이즈 · 포기' : '내 차례 — 면을 고르고 베팅';
    else tl.innerHTML = '상대가 고르는 중 <span class="thinkdots"><i></i><i></i><i></i></span>';

    /* 배너 */
    const bn = $('#dpBanner');
    if (v.phase === 'showdown' || v.phase === 'over') {
      bn.hidden = false;
      const r = v.result;
      if (DPFX.active && DPFX.stage < 1) {
        bn.className = 'dpbanner';
        bn.innerHTML = '상대의 뒷면을 공개합니다…';
      } else if (DPFX.active && DPFX.stage < 2) {
        bn.className = 'dpbanner';
        if (r && r.reason === 'fold') bn.innerHTML = r.winner === viewSeat ? '상대가 포기했습니다…' : '포기 — 판을 정리합니다…';
        else bn.innerHTML = r && r.dbl ? '양면베팅 — <b>두 숫자 모두</b> 높아야 성공!' : '숫자 공개 — 승패를 가립니다…';
      } else if (r) {
        const res = r.draw ? 'draw' : r.winner === viewSeat ? 'win' : 'lose';
        const label = DPE.describeEntry(r, viewSeat);
        bn.className = 'dpbanner ' + res + (r.dbl ? ' dbl' : '');
        const face = (c) => (c ? (c.back == null ? String(c.front) : c.front + '/' + c.back) : '?');
        const cards = r.cards ? ` · 내 ${face(r.cards[viewSeat])} vs 상대 ${face(r.cards[oppSeat])}` : '';
        bn.innerHTML = `${esc(label)}${r.bonus ? ` · 보너스 <b>+${r.bonus}</b>` : ''} <span class="dim" style="font-weight:700;font-size:11.5px">${esc(cards)}</span>`;
      }
    } else {
      bn.hidden = true;
    }

    /* 액션 */
    const box = $('#dpActions');
    const pending = MP.dpPending && Date.now() - MP.dpPending < 1600;
    if (v.phase !== 'act' && v.phase !== 'pick') {
      if (v.phase === 'over') {
        box.innerHTML = `<div class="dpwait">경기가 끝났습니다 · ${esc(DPE.reasonText(v.over))}</div>`;
      } else if (v.phase === 'showdown') {
        const wait = DPA.on ? '다음 라운드를 준비합니다…' : (MP.role === 'host' ? '다음 라운드를 준비합니다…' : '방장이 다음 라운드를 준비합니다…');
        box.innerHTML = `<div class="dpwait">${DPFX.active && DPFX.stage < 2 ? '결과를 확인하는 중…' : wait}</div>`;
      } else {
        box.innerHTML = '<div class="dpwait">게임을 준비하는 중…</div>';
      }
    } else if (spec) {
      box.innerHTML = '<div class="dpwait">관전 중입니다 · 앞면과 공개된 결과만 보입니다.</div>';
    } else if (v.phase === 'pick') {
      if (v.picked && v.picked[viewSeat]) {
        box.innerHTML = '<div class="dpwait">면을 골랐습니다 · 상대의 선택을 기다리는 중…</div>';
      } else {
        const f = myCard ? myCard.front : '?';
        const b = myCard ? myCard.back : '?';
        const sel = DPSEL.side || (myCard && myCard.front >= myCard.back ? 'front' : 'back');
        box.innerHTML = `<div class="dpa-row"><span class="dpa-lab">공개할 면</span>
          <button class="dpside ${sel === 'front' ? 'on' : ''}" data-dp-pick="front" type="button"><b>앞면 ${f}</b><span>서로 보는 면</span></button>
          <button class="dpside ${sel === 'back' ? 'on' : ''}" data-dp-pick="back" type="button"><b>뒷면 ${b}</b><span>나만 보는 면</span></button>
        </div>
        <div class="dpa-row"><button class="dpact primary" id="dpPickGo" type="button">이 면으로 공개</button></div>`;
        box.querySelectorAll('[data-dp-pick]').forEach((b) => {
          b.onclick = () => { DPSEL.side = b.dataset.dpPick; sfx.tap(); renderDp(); };
        });
        $('#dpPickGo').onclick = () => {
          const side = DPSEL.side || (myCard && myCard.front >= myCard.back ? 'front' : 'back');
          dpSubmit({ type: 'pick', side });
        };
      }
    } else if (v.actor !== viewSeat) {
      box.innerHTML = `<div class="dpwait">${pending ? '보내는 중…' : '상대가 고르는 중…'}</div>`;
    } else if (pending) {
      box.innerHTML = '<div class="dpwait">보내는 중…</div>';
    } else {
      dpRenderActions(v, viewSeat, myCard, box);
    }

    /* 기록 */
    const log = v.log || [];
    const lp = $('#dpLog');
    if (lp) {
      lp.innerHTML = log.length ? log.slice().reverse().map((e) => {
        const mask = DPFX.active && DPFX.stage < 2 && e.round === DPFX.round;
        if (mask) {
          return `<div class="lp-row dp-lp"><span class="lr-r">${e.round}R</span>
            <span class="lr-mid"><span>카드 공개 중…</span></span><span class="lr-res">…</span></div>`;
        }
        const mine = e.cards ? e.cards[viewSeat] : null;
        const foe = e.cards ? e.cards[oppSeat] : null;
        const res = e.draw ? 'draw' : e.winner === viewSeat ? 'win' : 'lose';
        const label = spec ? (e.draw ? '무승부' : (e.winner === 'p1' ? names.p1 || 'P1' : names.p2 || 'P2') + ' 승') : DPE.describeEntry(e, viewSeat);
        const showB = e.rev;
        const chip = (c, cls) => (c ? `<span class="dpl-mini ${cls}">${c.front}${showB && c.back != null ? '/' + c.back : '/?'}</span>` : '');
        const sel = e.decl ? `나 ${e.decl[viewSeat] ? DPE.sideName(e.decl[viewSeat].side) : '-'} · 상대 ${e.decl[oppSeat] ? DPE.sideName(e.decl[oppSeat].side) : '-'}` : '';
        return `<div class="lp-row dp-lp">
          <span class="lr-r">${e.round}R</span>
          <span class="lr-mid"><span class="dpl-cards">${chip(mine, 'front')}${chip(foe, 'back')}</span>
            <span>${esc(sel)}${e.bonus ? ' · 보너스 ' + e.bonus : ''}</span></span>
          <span class="lr-res ${res}">${esc(label)}</span>
        </div>`;
      }).join('') : '<div class="lp-empty">아직 진행된 라운드가 없습니다.</div>';
    }

    /* 보드 위 결과 카드 */
    const rc = $('#dpResult');
    if (rc) {
      if (v.over && (!DPFX.active || DPFX.stage >= 2)) {
        rc.hidden = false;
        const iWon = v.over.winner === viewSeat;
        const draw = v.over.winner === 'draw';
        rc.innerHTML = `<div class="rc-box"><span class="rc-badge">${draw ? '무승부' : spec ? '경기 종료' : iWon ? '승리' : '패배'}</span>
          <b class="rc-score">${(v.over.stacks && v.over.stacks[viewSeat]) | 0} : ${(v.over.stacks && v.over.stacks[oppSeat]) | 0}</b>
          <span class="rc-sub">${esc(DPE.reasonText(v.over))}</span></div>`;
      } else rc.hidden = true;
    }
    renderChat();
  }

  /* 1초마다 상대 차례 남은 시간만 갱신 */
  function tickDpTurn() {
    if (screen !== 'scDp' || DPA.on) return;
    const v = dpView();
    if (!v || v.phase !== 'act' || !v.actor) return;
    if (!v.seat || v.actor === v.seat) return;
    const el = $('#dpTurn');
    if (!el) return;
    const sec = MP.dpDeadline ? Math.max(0, Math.ceil((MP.dpDeadline - Date.now()) / 1000)) : 0;
    el.textContent = '상대가 고르는 중…' + (sec ? ` (${sec}초)` : '');
  }

  function dpRenderActions(v, seat, card, box) {
    const opp = DPE.other(seat);
    const facing = v.level > 0;
    const myDecl = v.decl && v.decl[seat];
    const oppDecl = v.decl && v.decl[opp];
    const oppDouble = !!(oppDecl && oppDecl.side === 'double');
    const maxS = dpMaxOf(v, seat, 'front');
    const maxD = dpMaxOf(v, seat, 'double');
    const call = dpToCallOf(v, seat);
    const canDoubleBet = !oppDouble && maxD >= 1 && !myDecl;
    const lockSide = myDecl ? myDecl.side : null;
    const sideOk = (s) => {
      if (lockSide) return s === lockSide;
      if (s === 'double') return canDoubleBet;
      return true;
    };
    let sel = DPSEL.side;
    if (!sel || !sideOk(sel)) {
      /* 기본값 — 내 카드에서 승률이 높아 보이는 면 */
      sel = lockSide || (card && card.front >= card.back ? 'front' : 'back');
      if (!lockSide && facing && oppDecl && oppDecl.side === 'front' && card) {
        sel = DPE.cardNum(card, 'back') > v.cards[opp].front ? 'back' : 'front';
      }
      DPSEL.side = sel;
    }
    const cap = sel === 'double' ? maxD : maxS;
    let amount = clamp(DPSEL.amount | 0 || 1, 1, Math.max(1, cap));
    if (facing) amount = clamp(amount, Math.min(v.level + 1, Math.max(1, cap)), Math.max(1, cap));
    DPSEL.amount = amount;

    const sideBtn = (s, label, sub, dis) => `<button class="dpside ${sel === s ? 'on' : ''} ${s === 'double' ? 'dbl' : ''}" data-dp-side="${s}" type="button" ${dis ? 'disabled' : ''}><b>${label}</b><span>${sub}</span></button>`;
    const faceTxt = card ? `앞 ${card.front} · 뒤 ${card.back}` : '';
    const oppInfo = oppDecl
      ? (oppDecl.side === 'front'
        ? `상대는 <b>앞면 ${v.cards[opp].front}</b>에 걸었습니다 — 숫자가 공개돼 있습니다`
        : oppDecl.side === 'back'
          ? `상대는 <b>뒷면</b>에 걸었습니다 — 숫자는 아직 모릅니다`
          : `상대가 <b>양면베팅</b>! 내 숫자가 상대 두 숫자 중 하나보다 크거나 같으면 이깁니다`)
      : '';

    let html = '';
    if (facing) html += `<div class="dpa-row"><span class="dpa-lab">${oppInfo}</span></div>`;
    html += `<div class="dpa-row"><span class="dpa-lab">면</span>
      ${sideBtn('front', `앞면 ${card ? card.front : '?'}`, '상대도 아는 숫자', !!lockSide && lockSide !== 'front')}
      ${sideBtn('back', `뒷면 ${card ? card.back : '?'}`, '나만 아는 숫자', !!lockSide && lockSide !== 'back')}
      ${sideBtn('double', '양면 2배', canDoubleBet ? '두 숫자 모두' : lockSide ? '이미 면 선택' : '지금은 불가', !canDoubleBet)}
    </div>`;
    if (oppDecl && oppDecl.side === 'front') {
      html = html.replace('상대도 아는 숫자', '상대도 아는 숫자');
    }
    const quick = [1, 2, 3, 5].filter((n) => n <= Math.max(1, cap));
    html += `<div class="dpa-row"><span class="dpa-lab">칩</span>
      <div class="dpamt"><button type="button" data-dp-amt="-1">−</button><b>${amount}</b><button type="button" data-dp-amt="1">+</button><em>${sel === 'double' ? '×2 = ' + amount * 2 : '칩'}</em></div>
      ${quick.map((n) => `<button class="dpact ghost" data-dp-quick="${n}" type="button" style="min-width:0;padding:8px 10px">${n}</button>`).join('')}
      <button class="dpact ghost" data-dp-max="1" type="button" style="min-width:0;padding:8px 11px">최대</button>
      <span class="dpa-lab">한도 <b>${cap}</b></span>
    </div>`;
    const calls = [];
    if (!facing) {
      calls.push(`<button class="dpact ghost" id="dpCheck" type="button">체크</button>`);
      calls.push(`<button class="dpact ${sel === 'double' ? 'dbl' : 'primary'}" id="dpBet" type="button">${sel === 'double' ? `양면 베팅 ${amount} (${amount * 2}칩)` : `베팅 ${amount}`}</button>`);
      calls.push(`<button class="dpact fold" id="dpFold" type="button">포기</button>`);
    } else {
      const callLbl = call > 0 ? `콜 ${call}` : '콜 (0)';
      calls.push(`<button class="dpact primary" id="dpCall" type="button">${callLbl}</button>`);
      const canRaise = (v.raises | 0) < DPE.MAX_RAISES && cap > v.level;
      calls.push(`<button class="dpact ${sel === 'double' ? 'dbl' : 'ghost'}" id="dpRaise" type="button" ${canRaise ? '' : 'disabled'}>레이즈 ${amount}</button>`);
      calls.push(`<button class="dpact fold" id="dpFold" type="button">포기</button>`);
    }
    html += `<div class="dpa-row">${calls.join('')}</div><div class="dpa-row"><span class="dpa-lab">${esc(faceTxt)} · 레이즈 ${v.raises | 0}/${DPE.MAX_RAISES}</span></div>`;
    box.innerHTML = html;

    box.querySelectorAll('[data-dp-side]').forEach((b) => {
      b.onclick = () => {
        if (b.disabled) return;
        DPSEL.side = b.dataset.dpSide;
        const c2 = DPSEL.side === 'double' ? dpMaxOf(v, seat, 'double') : dpMaxOf(v, seat, 'front');
        DPSEL.amount = clamp(DPSEL.amount, 1, Math.max(1, c2));
        sfx.tap();
        renderDp();
      };
    });
    box.querySelectorAll('[data-dp-amt]').forEach((b) => {
      b.onclick = () => {
        const dir = Number(b.dataset.dpAmt);
        let lo = 1;
        if (facing) lo = Math.min(v.level + 1, Math.max(1, cap));
        DPSEL.amount = clamp(amount + dir, lo, Math.max(1, cap));
        sfx.tap();
        renderDp();
      };
    });
    const mx = box.querySelector('[data-dp-max]');
    if (mx) mx.onclick = () => { DPSEL.amount = Math.max(1, cap); sfx.tap(); renderDp(); };
    box.querySelectorAll('[data-dp-quick]').forEach((b) => {
      b.onclick = () => {
        const n = Number(b.dataset.dpQuick) || 1;
        let lo = 1;
        if (facing) lo = Math.min(v.level + 1, Math.max(1, cap));
        DPSEL.amount = clamp(Math.max(lo, n), lo, Math.max(1, cap));
        sfx.tap();
        renderDp();
      };
    });
    const byId = (id) => box.querySelector(id);
    if (byId('#dpCheck')) byId('#dpCheck').onclick = () => dpSubmit({ type: 'check' });
    if (byId('#dpFold')) byId('#dpFold').onclick = () => {
      if (facing && oppDouble) notice('양면베팅에 포기하면 칩 10개를 더 줍니다. 그래도 포기할까요?', () => dpSubmit({ type: 'fold' }));
      else dpSubmit({ type: 'fold' });
    };
    if (byId('#dpBet')) byId('#dpBet').onclick = () => dpSubmit({ type: 'bet', side: sel, amount });
    if (byId('#dpCall')) byId('#dpCall').onclick = () => dpSubmit({ type: 'call', side: sel === 'double' ? undefined : sel });
    if (byId('#dpRaise')) byId('#dpRaise').onclick = () => dpSubmit({ type: 'raise', side: sel, amount });
  }

  /* ---- 액션 전송 ---- */
  function dpSubmit(act) {
    DPSEL.side = null;
    DPSEL.amount = 1;
    if (DPA.on) {
      const g = DPA.game;
      if (!g) return;
      const r = DPE.act(g, 'p1', act);
      if (r.err) { toast(r.err, true); renderDp(); return; }
      dpSfxAction(act, r.entry);
      renderDp();
      kickDpAI();
      return;
    }
    if (MP.role === 'spec') return;
    if (MP.role === 'host') { hostDpAct('p1', act); return; }
    if (MP.role === 'guest') {
      if (MP.dpPending && Date.now() - MP.dpPending < 1500) return;
      const hostSid = (MP.pub && MP.pub.sids && MP.pub.sids.p1) || '';
      Net.sendDirect(hostSid, { t: 'dpa', from: Net.SID, act });
      MP.dpPending = Date.now();
      sfx.tap();
      renderDp();
    }
  }

  /* ---- AI 연습 ---- */
  function startDpAI(level, opts) {
    dpLastRound = -1;
    if (!ACC) return showAccountScreen();
    const o = opts || {};
    leaveRoom(true);
    dpClearTimers();
    AIG.on = false;
    DPA.on = true;
    DPA.level = level || PROF.dp.aiLevel || 'normal';
    DPA.meName = o.meName || '';
    DPA.oppName = o.oppName || '';
    DPA.tour = !!o.tour;
    DPA.game = DPE.createGame(Math.random() < 0.5 ? 'p1' : 'p2');
    DPA.ai = DPE.createAI(DPA.level);
    DPA.recorded = false; DPA.ended = false;
    dpSeenShuffles = -1;
    DPSEL.side = null; DPSEL.amount = 1;
    dpFxClear();
    MP.pub = null;
    DPE.startRound(DPA.game);
    go('scDp');
    renderDp();
    if (!o.tour && !PROF.dpTutoSeen) {
      openDpTuto(0, () => { PROF.dpTutoSeen = true; saveProfile(); kickDpAI(); });
    } else {
      kickDpAI();
    }
  }

  function kickDpAI() {
    const g = DPA.game;
    if (!g || DPA.ended) return;
    renderDp();
    if (g.over) return finishDpAI();
    if (g.phase === 'showdown') {
      dpClearTimers();
      DPA.timer = setTimeout(() => {
        if (!DPA.on || !DPA.game) return;
        if (DPE.nextRound(DPA.game)) {
          DPSEL.side = null; DPSEL.amount = 1;
          dpFxClear();
          renderDp();
          kickDpAI();
        }
      }, 4000);
      return;
    }
    if (g.phase === 'pick') {
      if (!g.pick.p2) {
        dpClearTimers();
        DPA.timer = setTimeout(() => {
          if (!DPA.on || !DPA.game || DPA.game.phase !== 'pick' || DPA.game.pick.p2) return;
          const a = DPA.ai.act(DPA.game, 'p2');
          const r = DPE.act(DPA.game, 'p2', a);
          if (r.ok) { sfx.dpFlip && sfx.dpFlip(); renderDp(); kickDpAI(); }
        }, 900 + Math.round(Math.random() * 420));
      }
      return;
    }
    if (g.actor === 'p2') {
      dpClearTimers();
      DPA.timer = setTimeout(() => {
        const g2 = DPA.game;
        if (!DPA.on || !g2 || g2.phase !== 'act' || g2.actor !== 'p2') return;
        const a = DPA.ai.act(g2, 'p2');
        const r = DPE.act(g2, 'p2', a);
        if (r.err) {
          const fb = DPE.autoAction(g2, 'p2');
          if (fb) DPE.act(g2, 'p2', fb);
        } else dpSfxAction(a, r.entry);
        renderDp();
        kickDpAI();
      }, 950 + Math.round(Math.random() * 480));
    }
  }

  function finishDpAI() {
    const g = DPA.game;
    if (!g || !g.over || DPA.ended) return;
    DPA.ended = true;
    renderDp();
    if (!DPA.recorded) {
      DPA.recorded = true;
      recordDp('ai', dpView(), 'p1');
    }
    setTimeout(() => {
      if (!(DPA.on && DPA.game && DPA.game.over)) return;
      if (TOUR.on && TOUR.phase === 'duel') { mgEndSequence('dp', dpView(), 'p1', () => tourDuelDone('dp', dpView())); return; }
      mgEndSequence('dp', dpView(), 'p1', () => showDpResult(dpView()));
    }, 900);
  }

  /* ---- 전적 ---- */
  function recordDp(mode, v, seat) {
    if (!PROF || !v || !v.over || !seat) return;
    const t = PROF.dp;
    const opp = DPE.other(seat);
    const res = v.over.winner === seat ? 'w' : v.over.winner === 'draw' ? 'd' : 'l';
    const key = res === 'w' ? 'wins' : res === 'l' ? 'losses' : 'draws';
    t.played += 1; t[key] += 1;
    const part = mode === 'duel' ? t.vsDuel : t.vsAI;
    part.played += 1;
    if (res === 'w') part.wins += 1; else if (res === 'l') part.losses += 1; else part.draws += 1;
    const rows = (v.review || []).map((e) => ({
      rd: e.round,
      my: e.cards[seat], opp: e.cards[opp],
      mySide: e.decl[seat] ? e.decl[seat].side : null,
      oppSide: e.decl[opp] ? e.decl[opp].side : null,
      pot: e.pot, bonus: e.bonus,
      res: e.draw ? 'd' : e.winner === seat ? 'w' : 'l',
      dbl: e.dbl && e.dbl.seat === seat ? (e.dbl.ok ? 'win' : 'lose') : null,
    }));
    rows.forEach((r) => {
      if (r.mySide === 'double') t.doubleTry += 1;
      if (r.dbl === 'win') t.doubleWin += 1;
    });
    const myChips = (v.over.stacks && v.over.stacks[seat]) | 0;
    const oppChips = (v.over.stacks && v.over.stacks[opp]) | 0;
    t.bestChips = Math.max(t.bestChips || 0, myChips, DPE.START_CHIPS);
    if (res === 'w') { t.streak += 1; t.bestStreak = Math.max(t.bestStreak, t.streak); }
    else if (res === 'l') t.streak = 0;
    t.recent.unshift({
      m: mode, r: res, s: `${myChips}-${oppChips}`, at: Date.now(),
      why: DPE.reasonText(v.over), rev: rows.slice(-40),
    });
    t.recent = t.recent.slice(0, 10);
    saveProfile();
    if (screen === 'scHome') renderHome();
  }

  /* ---- 결과 ---- */
  function showDpResult(v) {
    if (!v || !v.over) return;
    if (MP.role === 'spec' && !DPA.on) return;
    const seat = v.seat || 'p1';
    const opp = DPE.other(seat);
    const iWon = v.over.winner === seat;
    const draw = v.over.winner === 'draw';
    const badge = $('#dpResBadge');
    if (badge) {
      badge.textContent = draw ? '무승부' : iWon ? '승리' : '패배';
      badge.className = 'rh-badge ' + (iWon ? 'win' : draw ? 'draw' : 'lose');
    }
    $('#dpResTitle').textContent = `${(v.over.stacks && v.over.stacks[seat]) | 0} : ${(v.over.stacks && v.over.stacks[opp]) | 0}`;
    $('#dpResSub').textContent = v.over.reason === 'broke'
      ? ((v.over.stacks && v.over.stacks[opp]) <= 0 ? '상대 칩 0 — 파산승' : '내 칩 0 — 파산')
      : DPE.reasonText(v.over);
    const t = PROF.dp;
    const rev = v.review || [];
    const myDoubleWin = rev.filter((e) => e.dbl && e.dbl.seat === seat && e.dbl.ok).length;
    const myDoubleTry = rev.filter((e) => e.decl[seat] && e.decl[seat].side === 'double').length;
    const lines = [
      { lab: '최종 칩', val: `${(v.over.stacks && v.over.stacks[seat]) | 0}칩`, cls: iWon ? 'good' : '' },
      { lab: '라운드', val: `${v.over.rounds || rev.length}라운드 · ${v.over.wins ? (v.over.wins[seat] | 0) : rev.filter((e) => !e.draw && e.winner === seat).length}승`, cls: '' },
      { lab: '양면베팅', val: `${myDoubleTry}회 시도 · ${myDoubleWin}회 성공`, cls: myDoubleWin ? 'good' : '' },
      { lab: '양면포커 전적', val: `${t.wins}승 ${t.draws}무 ${t.losses}패`, cls: '' },
      { lab: '승률', val: dpRateOf(t) + '%', cls: '' },
      { lab: '현재 연승', val: t.streak + '연승', cls: t.streak ? 'good' : '' },
    ];
    $('#dpResBody').innerHTML = mgReasonLine(mgEndInfo('dp', v, v.seat || 'p1').why)
      + lines.map((l) => `<div class="rb-line ${l.cls}"><span>${l.lab}</span><b>${l.val}</b></div>`).join('')
      + (!DPA.on && MP.role !== 'spec' ? '<div class="rb-line" id="dpRematchLine"><span>다시 하기</span><b id="dpRematchVal">…</b></div>' : '');
    const rv = $('#dpResReview');
    if (rv) rv.hidden = !rev.length;
    openModal('modalDpResult');
    updateDpRematchLine();
  }
  function updateDpRematchLine() {
    const el = $('#dpRematchVal');
    if (!el || !MP.pub) return;
    const r = MP.pub.rematch || {};
    const me = MP.seat === 'p2' ? 'p2' : 'p1';
    el.textContent = `${r[me] ? '나 ✓' : '나 ·'} / 상대 ${r[DPE.other(me)] ? '✓' : '…'}`;
  }

  /* ---- 1대1 (방장 권위) ---- */
  function hostPubDp() {
    const a = MP.auth;
    if (!a) return null;
    return {
      status: a.status,
      dp: a.dp ? DPE.publicView(a.dp) : null,
      names: { p1: a.seats.p1 ? a.seats.p1.nick : '', p2: a.seats.p2 ? a.seats.p2.nick : '' },
      sids: { p1: a.seats.p1 ? a.seats.p1.sid : '', p2: a.seats.p2 ? a.seats.p2.sid : '' },
      ready: { p1: !!a.ready.p1, p2: !!a.ready.p2 },
      specs: a.specs.size,
      rematch: { p1: !!a.rematch.p1, p2: !!a.rematch.p2 },
      seatCount: (a.seats.p1 ? 1 : 0) + (a.seats.p2 ? 1 : 0),
      remain: 0,
    };
  }
  function hostSendDpPriv() {
    const a = MP.auth;
    if (!a || !a.dp) return;
    for (const seat of ['p1', 'p2']) {
      const s = a.seats[seat];
      if (!s) continue;
      const c = a.dp.card[seat];
      const payload = { t: 'dppriv', seat, round: a.dp.round, card: c ? { front: c.front, back: c.back } : null };
      if (s.sid === Net.SID) {
        /* 방장 자신 — 로컬 상태를 그대로 쓴다 */
      } else {
        Net.sendDirect(s.sid, payload);
      }
    }
  }
  function hostDpStart() {
    dpLastRound = -1;
    const a = MP.auth;
    if (MP.role !== 'host' || !a) return;
    if (!a.seats.p2) { toast('아직 상대가 없습니다. 친구에게 주소를 보내세요.', true); return; }
    if (!a.ready.p2) { toast('상대가 아직 준비하지 않았습니다.', true); return; }
    a.dp = DPE.createGame(Math.random() < 0.5 ? 'p1' : 'p2');
    a.status = 'playing';
    a.rematch = { p1: false, p2: false };
    MP.recorded = false; MP.dpPending = 0; MP.dpCard = null;
    MP.seat = 'p1';
    DPSEL.side = null; DPSEL.amount = 1;
    dpFxClear();
    DPE.startRound(a.dp);
    Net.sendRoom({ t: 'begin', g: 'dp' });
    hostBroadcast();
    go('scDp');
    renderDp();
    chatSys('양면포커를 시작합니다. 선: ' + (a.dp.lead === 'p1' ? a.seats.p1.nick : (a.seats.p2 ? a.seats.p2.nick : 'P2')));
  }
  function hostDpAct(seat, act) {
    const a = MP.auth;
    if (!a || !a.dp || a.status !== 'playing') return;
    if (!DPE.canAct(a.dp, seat)) return;
    const r = DPE.act(a.dp, seat, act);
    if (r.err) { if (seat === MP.seat) toast(r.err, true); return; }
    dpSfxAction(act, r.entry);
    DPSEL.side = null;
    if (a.dp.over) a.status = 'over';
    hostBroadcast();
    if (r.entry) {
      const nick = a.seats[seat] ? a.seats[seat].nick : 'P' + seat.slice(1);
      const result = DPE.describeEntry(r.entry, seat);
      chatSys(`${nick} — ${dpActionLabel(act)} · ${result}`);
    }
    if (a.dp.over) {
      publishRegistry();
      if (!MP.recorded) { MP.recorded = true; recordDp('duel', dpView(), 'p1'); }
      setTimeout(() => {
        if (!MP.auth || !MP.auth.dp || !MP.auth.dp.over) return;
        hostBroadcast();
        mgEndSequence('dp', dpView(), 'p1', () => showDpResult(dpView()));
      }, 1200);
    }
  }
  function dpActionLabel(a) {
    if (!a) return '';
    if (a.type === 'check') return '체크';
    if (a.type === 'fold') return '포기';
    if (a.type === 'call') return '콜';
    if (a.type === 'bet') return `${DPE.sideName(a.side)} 베팅 ${a.amount}`;
    if (a.type === 'raise') return `${DPE.sideName(a.side)} 레이즈 ${a.amount}`;
    if (a.type === 'allin') return '올인';
    if (a.type === 'pick') return '면 선택';
    return a.type;
  }

  /* ---- 튜토리얼 · 게임 방법 ---- */
  const DP_TUTO = [
    {
      h: '양면 카드 한 장',
      body: `<div class="dp-tuto-cards">${dpCardHtml({ front: 4, back: 9 }, { mine: true })}${dpCardHtml({ front: 7, back: null }, { mine: false, showBack: false })}</div>
        <h3>앞면은 모두, 뒷면은 나만</h3>
        <p>카드 앞면은 <b>1~10</b>, 뒷면도 <b>1~10</b>이지만 서로 다른 숫자이고 홀짝도 다릅니다.<br>
        두 사람의 <b>앞면은 서로 공개</b>되고, <b>뒷면은 카드 주인만</b> 봅니다. 상대 뒷면은 숫자를 알 수 없습니다.</p>`,
    },
    {
      h: '앤티 1칩, 그리고 면 선택',
      body: `<div class="dp-tuto-note"><span>칩 <b>50개</b>로 시작</span><span>판마다 앤티 <b>1칩</b></span><span>선은 판마다 번갈아</span></div>
        <h3>어느 면에 걸지 먼저 정합니다</h3>
        <p>판마다 두 사람이 앤티 <b>1칩</b>을 냅니다. <b>선</b>부터 앞면·뒷면·양면 중 어느 면에 걸지 정하고 칩을 벌입니다.<br>
        한번 고른 면은 그 판이 끝날 때까지 바꿀 수 없습니다. 상대는 내가 고른 면을 보고 응수합니다.</p>`,
    },
    {
      h: '콜하면 바로 공개',
      body: `<div class="dp-tuto-note"><span>콜 → <b>즉시 공개</b></span><span>레이즈 → 계속</span><span>포기 → 상대 승</span></div>
        <h3>고른 면의 숫자로 승부</h3>
        <p>상대가 건 칩과 <b>같은 수를 콜</b>하면 그 즉시 두 사람의 고른 면 숫자를 공개해 <b>높은 쪽이 팟</b>을 가져갑니다.<br>
        더 크게 <b>레이즈</b>하면 공개하지 않고 계속하고, <b>포기</b>하면 상대가 팟을 가져갑니다. 같은 숫자면 무승부 — 팟은 다음 판 승자에게 넘어갑니다.</p>`,
    },
    {
      h: '양면베팅은 2배, 두 숫자 모두',
      body: `<div class="dp-tuto-note"><span><b>2배</b>로 베팅</span><span>두 숫자 <b>모두</b> 높아야</span><span>성공 시 <b>+10칩</b></span></div>
        <h3>한 번에 크게, 대신 위험하게</h3>
        <p>내 앞면과 뒷면 <b>모두</b>가 상대가 고른 면의 숫자보다 높다고 자신 있다면 <b>양면베팅</b>을 할 수 있습니다.<br>
        칩을 <b>2배</b>로 걸고, 성공하면 팟에 더해 상대 칩 <b>10개</b>를 가져옵니다. 한 면이라도 같거나 낮으면 <b>패배</b>합니다.
        상대가 양면베팅에 포기해도 <b>10칩</b>을 줘야 합니다.</p>`,
    },
    {
      h: '50칩, 파산까지',
      body: `<div class="dp-tuto-note"><span>칩 <b>0</b> → 파산</span><span>라운드 제한 <b>없음</b></span><span>덱 20장 · 다 쓰면 재셔플</span></div>
        <h3>오래 살아남는 쪽이 이깁니다</h3>
        <p>한쪽 칩이 <b>0</b>이 될 때까지 계속합니다(파산승). <b>라운드 제한은 없습니다.</b><br>
        앞면으로 뒷면을 추리하고, 가끔은 블러프도 섞어 보세요. 끝나면 <b>복기</b>에서 라운드별 카드와 선택을 되짚을 수 있습니다.</p>`,
    },
  ];
  let dpTutoStep = 0;
  let dpTutoAfter = null;
  function openDpTuto(step, after) {
    dpTutoStep = clamp(step | 0, 0, DP_TUTO.length - 1);
    dpTutoAfter = typeof after === 'function' ? after : null;
    renderDpTuto();
    openModal('modalDpTuto');
  }
  function renderDpTuto() {
    const st = DP_TUTO[dpTutoStep];
    $('#dpTutoBody').innerHTML = st.body;
    $('#dpTutoStep').textContent = (dpTutoStep + 1) + ' / ' + DP_TUTO.length;
    $('#dpTutoDots').innerHTML = DP_TUTO.map((_, i) => `<i class="${i === dpTutoStep ? 'on' : ''}"></i>`).join('');
    $('#dpTutoPrev').disabled = dpTutoStep === 0;
    $('#dpTutoNext').textContent = dpTutoStep === DP_TUTO.length - 1 ? '시작하기' : '다음';
  }
  function endDpTuto() {
    closeModal('modalDpTuto');
    if (PROF && !PROF.dpTutoSeen) { PROF.dpTutoSeen = true; saveProfile(); }
    sfx.tap();
    const cb = dpTutoAfter;
    dpTutoAfter = null;
    if (cb) cb();
  }
  const DP_GUIDE_HTML = `
    <div class="dp-tuto-cards">${dpCardHtml({ front: 4, back: 9 }, { mine: true })}${dpCardHtml({ front: 7, back: 2 }, { mine: false, showBack: true })}</div>
    <h3>양면포커 한눈에</h3>
    <ul class="tuto-list">
      <li><i>1</i><span><b>카드 20장</b> — 앞면 1~10이 각 2장, 뒷면 1~10이 각 2장. 한 카드의 앞·뒷면은 숫자도 홀짝도 다릅니다.</span></li>
      <li><i>2</i><span><b>시야</b> — 두 사람의 앞면은 서로 공개, 뒷면은 카드 주인만 봅니다. 상대 뒷면은 <b>콜해서 공개될 때까지</b> 알 수 없습니다.</span></li>
      <li><i>3</i><span><b>칩 50개 · 앤티 1칩</b> — 판마다 앤티를 내고, 선(판마다 번갈아)부터 <b>앞면·뒷면·양면</b> 중 면을 정해 베팅합니다. 고른 면은 그 판 동안 바꿀 수 없습니다.</span></li>
      <li><i>4</i><span><b>콜 = 즉시 공개</b> — 고른 면의 숫자가 높은 쪽이 팟 획득. <b>레이즈</b>는 공개 없이 계속, <b>포기</b>는 상대 승. 같은 숫자면 <b>무승부</b>로 팟이 다음 판 승자에게 이월됩니다.</span></li>
      <li><i>5</i><span><b>양면베팅</b> — 칩을 <b>2배</b>로 걸고 내 앞·뒷면 <b>모두</b>가 상대 면의 숫자보다 높아야 승리(같으면 패). 성공하면 상대 칩 <b>10개</b> 보너스. 상대가 양면베팅에 포기해도 10칩을 줍니다.</span></li>
      <li><i>6</i><span><b>종료</b> — 한쪽 칩이 <b>0</b>이 되면 파산승. <b>라운드 제한은 없습니다.</b> 덱 20장을 다 쓰면 새 덱으로 다시 섞어 이어갑니다. 앤티만 남아 더 걸 수 없으면 각자 <b>큰 면</b>으로 자동 공개합니다.</span></li>
      <li><i>7</i><span><b>복기</b> — 경기 뒤 라운드별 내/상대 카드, 고른 면, 베팅, 승패를 모두 확인할 수 있습니다.</span></li>
    </ul>`;
  function openDpGuide() {
    $('#dpGuideBody').innerHTML = DP_GUIDE_HTML;
    openModal('modalDpGuide');
  }

  /* ---- 복기 ---- */
  function dpReviewRowsFromView(v, seat) {
    const opp = DPE.other(seat);
    return (v.review || []).map((e) => ({
      rd: e.round,
      my: e.cards[seat], opp: e.cards[opp],
      mySide: e.decl[seat] ? e.decl[seat].side : null,
      oppSide: e.decl[opp] ? e.decl[opp].side : null,
      pot: e.pot, bonus: e.bonus,
      res: e.draw ? 'd' : e.winner === seat ? 'w' : 'l',
      dblWin: e.dbl && e.dbl.seat === seat && e.dbl.ok,
    }));
  }
  function dpReviewHtml(rows) {
    if (!rows || !rows.length) return '<div class="st-empty">복기할 라운드가 없습니다.</div>';
    const myChip = (c, side) => (c ? `<span class="dp-rv-card"><u>${c.front}</u><s>${c.back == null ? '?' : c.back}</s></span>` : '-');
    const pick = (s) => (s ? DPE.sideName(s) : '-');
    return `<div class="dp-rv">
      <div class="dp-rv-head"><span>라운드</span><span>내 카드 앞/뒤</span><span>상대 카드 앞/뒤</span><span>선택</span><span>팟</span><span>결과</span></div>
      ${rows.map((r) => `<div class="dp-rv-row">
        <span class="rv-rd">${r.rd}R</span>
        <span class="dp-rv-cards">${myChip(r.my)}</span>
        <span class="dp-rv-cards">${myChip(r.opp)}</span>
        <span class="rv-pick">나 <b>${pick(r.mySide)}</b><br>상대 ${pick(r.oppSide)}</span>
        <span class="rv-pot">${r.pot | 0}${r.bonus ? ` <em style="font-style:normal;color:#c9a8ff">+${r.bonus}</em>` : ''}</span>
        <span class="rv-res ${r.res === 'w' ? 'win' : r.res === 'l' ? 'lose' : 'draw'}">${r.res === 'w' ? '승' : r.res === 'l' ? '패' : '무'}${(r.dblWin || r.dbl === 'win') ? ' · 양면' : ''}</span>
      </div>`).join('')}
    </div>`;
  }
  function openDpReview(rows, meta) {
    $('#reviewTitle').textContent = '양면포커 복기';
    $('#reviewHead').innerHTML = meta ? `<span class="rv-badge ${meta.result}">${esc(meta.title || '')}</span><span class="rv-sub">${esc(meta.sub || '')}</span>` : '';
    $('#reviewBody').innerHTML = dpReviewHtml(rows);
    openModal('modalReview');
  }

  function dpRateOf(part) { return part.played ? Math.round((part.wins / part.played) * 100) : 0; }
  function statBlocksDP() {
    const t = PROF.dp;
    const rate = dpRateOf(t);
    const rows = [];
    rows.push(`<div class="st-hero">
      <div class="st-cell"><span>총 판수</span><b>${t.played}</b></div>
      <div class="st-cell"><span>승리</span><b>${t.wins}</b></div>
      <div class="st-cell"><span>무승부</span><b>${t.draws}</b></div>
      <div class="st-cell"><span>패배</span><b>${t.losses}</b></div>
    </div>`);
    rows.push(`<div class="st-block"><h3>승률 <em>양면포커</em></h3>
      <div class="st-rows">
        <div class="st-row"><span class="sr-lab">전체 승률</span><span class="sr-bar"><i style="width:${rate}%"></i></span><span class="sr-val">${rate}%</span></div>
        <div class="st-row"><span class="sr-lab">1대1 승률</span><span class="sr-bar alt"><i style="width:${dpRateOf(t.vsDuel)}%"></i></span><span class="sr-val">${dpRateOf(t.vsDuel)}% (${t.vsDuel.wins}-${t.vsDuel.losses})</span></div>
        <div class="st-row"><span class="sr-lab">AI 승률</span><span class="sr-bar alt"><i style="width:${dpRateOf(t.vsAI)}%"></i></span><span class="sr-val">${dpRateOf(t.vsAI)}% (${t.vsAI.wins}-${t.vsAI.losses})</span></div>
      </div></div>`);
    rows.push(`<div class="st-block"><h3>양면베팅 · 칩 <em>2배 베팅의 성과</em></h3>
      <div class="st-hero">
        <div class="st-cell"><span>양면베팅 시도</span><b>${t.doubleTry}</b></div>
        <div class="st-cell"><span>양면베팅 성공</span><b>${t.doubleWin}</b></div>
        <div class="st-cell"><span>최대 보유 칩</span><b>${t.bestChips}</b></div>
        <div class="st-cell"><span>성공률</span><b>${t.doubleTry ? Math.round((t.doubleWin / t.doubleTry) * 100) : 0}%</b></div>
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
        <span class="srl-score">${esc(r.s)}칩</span>
        <span class="srl-at">${r.why ? esc(r.why) + ' · ' : ''}${fmtAt(r.at)}</span>
        ${Array.isArray(r.rev) && r.rev.length ? `<button class="srl-rev" type="button" data-dpreview="${i}">복기</button>` : ''}
      </div>`).join('') : '<div class="st-empty">아직 양면포커 기록이 없습니다. 한 판 해 보세요.</div>'}</div></div>`);
    rows.push(`<p class="st-note">양면포커 전적은 다른 게임과 따로 쌓입니다. 홈의 <b>AI 연습 · 1대1</b>에서 양면포커를 고르세요.</p>`);
    return rows.join('');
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
        names: { p1: TGA.meName || (ACC ? ACC.nick : '나'), p2: TGA.oppName || ('AI · ' + LEVEL_NAME[TGA.level]) },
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
      body: `<div class="tg-tuto-art">${tgArt(["king","jang","sang","ja"])}</div>
        <h3>판은 3×4, 서로 말 4개</h3>
        <p>아래 두 줄이 내 진영, 위 두 줄이 상대 진영입니다. 내 말은 <b>王(왕) · 將(장) · 相(상) · 子(자)</b> 하나씩입니다.<br>
        뒤줄(내 본진)에 <b>相 · 王 · 將</b>, 그 앞줄 가운데에 <b>子</b>를 놓고 시작합니다.</p>`,
    },
    {
      h: '말마다 가는 길이 다릅니다',
      body: `<div class="tg-tuto-art">${tgArt(["king","jang","sang","ja"])}</div>
        <h3>한 칸씩, 화살표가 가는 길입니다</h3>
        <p><b>王</b>은 8방향 1칸, <b>將</b>은 상하좌우 1칸, <b>相</b>은 대각선 1칸, <b>子</b>는 앞으로 1칸입니다.<br>
        말 가장자리의 <b>작은 화살표</b>가 그 말이 갈 수 있는 방향을 가리킵니다. 상대 말은 화살표도 상대 쪽을 향합니다.<br>
        子가 상대 본진 맨 끝줄에 도착하면 <b>侯(후)</b>로 승격합니다. 侯는 뒤 대각선만 빼고 6방향입니다.</p>`,
    },
    {
      h: '잡은 말은 포로로 씁니다',
      body: `<div class="tg-tuto-art">${tgArt(["hu","ja"])}</div>
        <h3>잡은 말은 내 말처럼</h3>
        <p>상대 말을 잡으면 그 말을 <b>포로</b>로 가져옵니다(侯는 子로 돌아갑니다).<br>
        판 <b>오른쪽 포로 칸</b>에서 말을 누르면 놓을 수 있는 빈 칸이 표시됩니다.<br>
        단, <b>상대 본진 맨 끝줄 3칸에는 바로 내려놓을 수 없습니다.</b></p>`,
    },
    {
      h: '이기는 두 가지 길 · 트라이',
      body: `<div class="tg-tuto-art"><span class="ttp king">王</span><span class="ttp try">트라이</span></div>
        <h3>왕을 잡거나, 왕으로 버티거나</h3>
        <p>① 상대 <b>王을 잡으면</b> 바로 승리.<br>
        ② 내 <b>王이 상대 본진 맨 끝줄</b>에 들어가 <b>상대 응수 한 번</b>을 버티면 <b>트라이 승리</b>입니다.<br>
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
    <div class="tuto-hero tg-hero">${tgArt(["king","jang","sang","ja","hu"])}</div>
    <h3>십이장기 한눈에</h3>
    <ul class="tuto-list">
      <li><i>1</i><span>판은 <b>3×4</b>(12칸). 아래 두 줄이 내 진영, 위 두 줄이 상대 진영입니다. 말은 <b>王(왕) · 將(장) · 相(상) · 子(자)</b> 하나씩.</span></li>
      <li><i>2</i><span><b>王</b> 8방향 1칸 · <b>將</b> 상하좌우 1칸 · <b>相</b> 대각선 1칸 · <b>子</b> 앞 1칸. 말 가장자리의 <b>화살표</b>가 그 말이 갈 수 있는 방향입니다.</span></li>
      <li><i>3</i><span><b>승격</b> — 子가 상대 본진 맨 끝줄에 도착하면 <b>侯(후)</b>가 됩니다. 侯는 뒤 대각선 2방향을 뺀 <b>6방향</b> 1칸.</span></li>
      <li><i>4</i><span><b>포로</b> — 잡은 상대 말(侯는 子로 환원)은 판 <b>오른쪽 포로 칸</b>에 쌓이고, 내 턴에 <b>빈 칸에 내려놓기</b>로 쓸 수 있습니다. 상대 본진 맨 끝줄 <b>3칸에는 놓지 못합니다.</b></span></li>
      <li><i>5</i><span><b>승리 ①</b> 상대 <b>王 포획</b>.</span></li>
      <li><i>6</i><span><b>승리 ② 트라이</b> — 내 王이 상대 본진 맨 끝줄에 들어가 <b>상대 응수 한 번</b>을 버티면 승리. 끝줄의 왕을 잡지 못하면 그 순간 내 승리입니다.</span></li>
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

  function startTgAI(level, opts) {
    if (!ACC) return showAccountScreen();
    const o = opts || {};
    leaveRoom(true);
    clearAITimers();
    AIG.on = false;
    TGA.on = true;
    TGA.level = level || PROF.tg.aiLevel || 'normal';
    TGA.meName = o.meName || '';
    TGA.oppName = o.oppName || '';
    TGA.tour = !!o.tour;
    TGA.game = S12.createGame(Math.random() < 0.5 ? 'p1' : 'p2');
    TGA.busy = false; TGA.recorded = false; TGA.ended = false;
    TGSEL.from = -1; TGSEL.drop = null;
    tgShowSeat = 'p1';
    MP.pub = null;
    go('scTg');
    renderS12();
    if (!o.tour && !PROF.tgTutoSeen) {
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
      TGA.timer = setTimeout(tgAIMove, 780 + Math.round(Math.random() * 420));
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
    if (g.over) setTimeout(finishTgAI, 820);
    else setTimeout(tgKick, 380);
  }
  function finishTgAI() {
    const g = TGA.game;
    if (!g || !g.over || TGA.ended) return;
    TGA.ended = true;
    renderS12();
    if (!TGA.recorded) { TGA.recorded = true; recordTg('ai', g, 'p1'); }
    sfx.tgWin();
    if (TOUR.on && TOUR.phase === 'duel') { mgEndSequence('s12', tgView(), 'p1', () => tourDuelDone('s12', tgView())); return; }
    mgEndSequence('s12', tgView(), 'p1', () => showTgResult(tgView()));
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
    $('#tgResBody').innerHTML = mgReasonLine(mgEndInfo('s12', v, seat).why)
      + lines.map((l) => `<div class="rb-line ${l.cls}"><span>${l.lab}</span><b>${l.val}</b></div>`).join('')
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
  /* 말의 이동 방향을 8방향 마커 이름으로 — 화면 기준(내 진영이 아래)으로 뒤집는다 */
  /* 튜토리얼용 말 그림 — 이동 방향 화살표까지 */
  function tgArt(pieces) {
    return (pieces || []).map((p) => `<span class="ttp ${p}"><b class="tg-hz">${esc(S12.HANJA[p] || '?')}</b>${tgDirsHtml(p, 'p1', 'p1')}</span>`).join('');
  }
  function tgDirKey(dr, dc) {
    if (dr < 0) return dc === 0 ? 'n' : (dc > 0 ? 'ne' : 'nw');
    if (dr > 0) return dc === 0 ? 's' : (dc > 0 ? 'se' : 'sw');
    return dc > 0 ? 'e' : 'w';
  }
  function tgDirNames(piece, owner, viewer) {
    const flip = viewer === 'p2' ? -1 : 1;
    return S12.dirsFor(piece, owner)
      .map(([dr, dc]) => tgDirKey(flip * dr, flip * dc))
      .filter(Boolean);
  }
  function tgDirsHtml(piece, owner, viewer) {
    const dirs = tgDirNames(piece, owner, viewer);
    return dirs.length
      ? `<span class="tg-dirs" aria-hidden="true">${dirs.map((d) => `<i class="d-${d}"></i>`).join('')}</span>`
      : '';
  }
  /* 포로 패널 — 3열 격자, 빈 칸은 점선 슬롯 */
  function tgPoroHtml(list, owner, viewer, sel, clickable) {
    const n = Math.max(6, Math.ceil(list.length / 3) * 3);
    let out = '';
    for (let k = 0; k < n; k++) {
      const p = list[k];
      if (!p) { out += '<span class="poro-cell" aria-hidden="true"></span>'; continue; }
      const mine = owner === viewer;
      out += `<button type="button" class="poro-cell filled ${mine ? 'mine' : 'foe'}${sel === p ? ' on' : ''}"
        data-drop="${esc(p)}" data-k="${k}" aria-label="포로 ${esc(S12.HANJA[p] || '')}"${clickable ? '' : ' tabindex="-1"'}>
        <b class="tg-hz">${esc(S12.HANJA[p] || '?')}</b>${tgDirsHtml(p, owner, viewer)}</button>`;
    }
    return out;
  }
  let tgAnimPly = -1;
  function renderS12() {
    if (screen !== 'scTg') return;
    if (!TGA.on && MP.role === 'host') MP.pub = hostPub();
    const v = tgView();
    const seat = TGA.on ? 'p1' : (MP.role === 'spec' ? 'p1' : (MP.seat || 'p1'));
    v.seat = seat;
    const opp = S12.other(seat);
    const names = v.names || {};
    $('#tgRoom').textContent = TGA.tour ? '종합 서바이벌' : TGA.on ? 'AI 연습' : (MP.room ? MP.room.name : '십이장기');
    $('#tgMode').textContent = TGA.tour ? '십이장기 · 데스매치' : TGA.on ? ('십이장기 · AI ' + LEVEL_NAME[TGA.level]) : '십이장기 · 1대1';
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
      cls.push(Math.floor(disp / 3) <= 1 ? 'zone-opp' : 'zone-me');
      if (cell) cls.push(cell.o === seat ? 'mine' : 'foe', 'p-' + cell.p);
      if (S12.rowOf(i) === S12.GOAL_ROW[seat]) cls.push('goal');
      if (TGSEL.from === i) cls.push('sel');
      if (moves.some((m) => m.to === i)) cls.push('can');
      if (moves.some((m) => m.to === i && m.capture)) cls.push('can-cap');
      if (v.last && (v.last.to === i)) cls.push('last');
      if (v.last && v.last.to === i && tgAnimPly !== (v.ply | 0)) {
        cls.push('arrive');
        if (v.last.capture) cls.push('arrive-cap');
      }
      cells.push(`<button type="button" class="${cls.join(' ')}" data-cell="${i}" aria-label="${sqName(i)}">
        ${cell
          ? `<span class="tgp"><b class="tg-hz">${esc(S12.HANJA[cell.p] || '?')}</b>${tgDirsHtml(cell.p, cell.o, seat)}</span>`
          : '<span class="tgdot"></span>'}
      </button>`);
    }
    boardEl.innerHTML = cells.join('');
    boardEl.classList.toggle('over', !!v.over);
    boardEl.querySelectorAll('[data-cell]').forEach((b) => { b.onclick = () => tgCellClick(Number(b.dataset.cell)); });

    /* 포로 — 판 오른쪽 큰 패널 */
    const pool = (v.captured && v.captured[seat]) ? v.captured[seat] : [];
    const oppPool = (v.captured && v.captured[opp]) ? v.captured[opp] : [];
    const mineTray = $('#tgTrayMine');
    if (mineTray) {
      mineTray.innerHTML = tgPoroHtml(pool, seat, seat, TGSEL.drop, myTurn);
      mineTray.querySelectorAll('[data-drop]').forEach((b) => {
        b.onclick = () => {
          if (!myTurn) return;
          TGSEL.drop = TGSEL.drop === b.dataset.drop ? null : b.dataset.drop;
          TGSEL.from = -1;
          sfx.tgSelect();
          renderS12();
        };
      });
    }
    const oppTray = $('#tgTrayOpp');
    if (oppTray) oppTray.innerHTML = tgPoroHtml(oppPool, opp, seat, null, false);
    const hanja = (p) => S12.HANJA[p] || '?';
    if ($('#tgOppCapN')) $('#tgOppCapN').textContent = String(oppPool.length);
    if ($('#tgMeCapN')) $('#tgMeCapN').textContent = String(pool.length);
    $('#tgOppCap').textContent = oppPool.length ? '포로 ' + oppPool.map(hanja).join('·') : '포로 없음';
    $('#tgMeCap').textContent = pool.length ? '포로 ' + pool.map(hanja).join('·') : '포로 없음';

    /* 차례 · 안내 */
    const seatOpp = $('#tgSeatOpp');
    const seatMe = $('#tgSeatMe');
    if (seatOpp) seatOpp.classList.toggle('turn', !v.over && v.turn === opp);
    if (seatMe) seatMe.classList.toggle('turn', !v.over && v.turn === seat);
    const tgFirst = (v.log && v.log.length) ? v.log[0].seat : v.turn;
    if ($('#tgMeLead')) $('#tgMeLead').hidden = tgFirst !== seat;
    if ($('#tgOppLead')) $('#tgOppLead').hidden = tgFirst !== opp;
    if ($('#tgMeTurn')) $('#tgMeTurn').hidden = v.over || v.turn !== seat;
    if ($('#tgOppTurn')) $('#tgOppTurn').hidden = v.over || v.turn !== opp;
    const tgNameMe = names[seat] || '나', tgNameOpp = names[opp] || (TGA.on ? 'AI' : '상대');
    mgTurnPill('tgTurnPill', v.over ? '경기 종료' : `▶ 현재 차례: ${v.turn === seat ? tgNameMe + ' (나)' : tgNameOpp}`,
      v.over ? 'over' : v.turn === seat ? 'mine' : 'wait');
    mgRoundBadge('', false);
    const tl = $('#tgTurn');
    if (v.over) {
      tl.textContent = '경기 종료 — ' + S12.describeOver(v.over);
      tl.className = 'tgturn over';
    } else if (TGA.on && v.turn === 'p2') {
      tl.innerHTML = 'AI가 생각 중 <span class="thinkdots"><i></i><i></i><i></i></span>';
      tl.className = 'tgturn wait';
    } else if (v.turn === seat) {
      tl.textContent = TGSEL.drop ? `포로 ${S12.HANJA[TGSEL.drop]} — 놓을 칸을 고르세요` : '내 차례 — 말을 고르세요';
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
        <span class="lr-mid"><span class="tg-mv-p">${esc(S12.HANJA[e.piece] || '')}</span><span class="tg-mv-seat">${e.seat === 'p1' ? 'P1' : 'P2'}</span> ${e.type === 'drop' ? esc(sqName(e.to)) + '에' : esc(sqName(e.from)) + '→' + esc(sqName(e.to))}
          ${e.capture ? `· <b class="cap">${esc(S12.HANJA[e.capture] || '')} 포획</b>` : ''}${e.promoted ? ' · <b class="cap">승격</b>' : ''}</span>
      </div>`).join('') : '<div class="lp-empty">아직 둔 수가 없습니다.</div>';
    }

    /* 보드 위 결과 카드 */
    tgAnimPly = v.ply | 0;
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
      if (g.over) setTimeout(finishTgAI, 860);
      else setTimeout(tgKick, 360);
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
      mgEndSequence('s12', tgView(), 'p1', () => showTgResult(tgView()));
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
        else if (g === 'multi') { go('scMulti'); ensureNet(); }
        else if (g === 'ai') { if (PROF) { PROF.aiGame = 'bw'; saveProfile(); } openAIModal(); }
        else if (g === 'tgduel') { LOBBY_GAME = 's12'; go('scLobby'); ensureNet(); }
        else if (g === 'tgai') { if (PROF) { PROF.aiGame = 's12'; saveProfile(); } openAIModal(); }
        else if (g === 'dpduel') { LOBBY_GAME = 'dp'; go('scLobby'); ensureNet(); }
        else if (g === 'dpai') { if (PROF) { PROF.aiGame = 'dp'; saveProfile(); } openAIModal(); }
        else if (g === 'tour') tourOpen();
      };
    });
    if ($('#tourBack')) $('#tourBack').onclick = () => {
      if (TOUR.on) {
        notice('토너먼트를 나가면 지금까지의 진행이 사라집니다.', () => { tourAbort(); go('scHome'); });
      } else go('scHome');
    };
    if ($('#tourSpecBar')) { /* 관전 배너는 body.tour-spec 클래스로만 보인다 */ }
    $('#duelBack').onclick = () => go('scHome');
    $('#cardBW').onclick = () => { sfx.tap(); LOBBY_GAME = 'bw'; go('scLobby'); };
    if ($('#cardS12')) $('#cardS12').onclick = () => { sfx.tap(); LOBBY_GAME = 's12'; go('scLobby'); };
    if ($('#cardDP')) $('#cardDP').onclick = () => { sfx.tap(); LOBBY_GAME = 'dp'; go('scLobby'); };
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
    /* ---- 양면포커 화면 ---- */
    if ($('#dpLeave')) {
      $('#dpLeave').onclick = () => {
        if (DPA.on) { DPA.on = false; dpClearTimers(); closeModal('modalDpResult'); go('scHome'); return; }
        notice('방에서 나가면 이번 경기가 끝납니다.', () => { leaveRoom(); go('scLobby'); });
      };
    }
    if ($('#dpGuide')) $('#dpGuide').onclick = openDpGuide;
    if ($('#dpSound')) $('#dpSound').onclick = () => { PREF.muted = !PREF.muted; savePref(); updateSoundBtn(); };
    if ($('#dpTutoX')) $('#dpTutoX').onclick = () => endDpTuto();
    if ($('#dpTutoSkip')) $('#dpTutoSkip').onclick = () => endDpTuto();
    if ($('#dpTutoPrev')) $('#dpTutoPrev').onclick = () => { dpTutoStep = Math.max(0, dpTutoStep - 1); renderDpTuto(); };
    if ($('#dpTutoNext')) $('#dpTutoNext').onclick = () => {
      if (dpTutoStep >= DP_TUTO.length - 1) endDpTuto();
      else { dpTutoStep += 1; renderDpTuto(); }
    };
    if ($('#dpResHome')) $('#dpResHome').onclick = () => {
      closeModal('modalDpResult');
      if (DPA.on) { DPA.on = false; dpClearTimers(); go('scHome'); return; }
      leaveRoom(); go('scLobby');
    };
    if ($('#dpResAgain')) $('#dpResAgain').onclick = () => {
      closeModal('modalDpResult');
      if (DPA.on) { DPA.on = false; dpClearTimers(); startDpAI(PROF.dp.aiLevel); return; }
      if (MP.role === 'host') {
        MP.auth.rematch.p1 = true;
        const both = MP.auth.rematch.p1 && MP.auth.rematch.p2;
        hostBroadcast();
        if (both) { hostDpStart(); return; }
        toast('상대의 응답을 기다리는 중입니다.');
        go('scWait'); renderWait();
      } else if (MP.role === 'guest') {
        Net.sendRoom({ t: 'again', from: Net.SID });
        toast('다시 하기 신청을 보냈습니다.');
        go('scWait'); renderWait();
      }
    };
    if ($('#dpResReview')) $('#dpResReview').onclick = () => {
      const v = dpView();
      if (!v || !v.over) return;
      const seat = v.seat || 'p1';
      openDpReview(dpReviewRowsFromView(v, seat), {
        result: v.over.winner === seat ? 'win' : v.over.winner === 'draw' ? 'draw' : 'lose',
        title: v.over.winner === seat ? '승리' : v.over.winner === 'draw' ? '무승부' : '패배',
        sub: `${DPE.reasonText(v.over)} · ${(v.over.stacks && v.over.stacks[seat]) | 0} : ${(v.over.stacks && v.over.stacks[DPE.other(seat)]) | 0}`,
      });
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
    $('#btnWaitGuide').onclick = () => (MP.game === 'dp' ? openDpGuide() : openGuide());
    $('#gGuide').onclick = openGuide;
    $('#btnSaveCode').onclick = openSaveCode;
    if ($('#btnSettings')) $('#btnSettings').onclick = () => openSettings();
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
    window.addEventListener('resize', () => {
      if (screen === 'scMa') renderMa();
      else if (screen === 'scSp') renderSp();
    });
  }

  function boot() {
    bind();
    bindMulti();
    installGameNetPills();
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

      },
      onPresence: (list) => {
        MP.presence = list;
        checkOpponentPresence(list);
      },
      onRooms: () => { if (screen === 'scLobby') renderLobby(); if (screen === 'scMLobby') renderMLobby(); },
      onRoomEvent: onRoomEvent,
      onDirect: (msg) => {
        if (!msg) return;
        if (MAR.room) { mOnRoom(Object.assign({}, msg, { from: msg.from || msg.sid || '' })); return; }
        if (MP.role === 'host') hostOnRoom(Object.assign({}, msg, { from: msg.from || msg.sid || '' }));
        else guestOnRoom(msg);
      },
      onUp: (info) => {
        if (MP.role === 'host' && MP.room) publishRegistry();
        if (MP.role === 'guest' && MP.room) Net.sendRoom({ t: 'hello', from: Net.SID, nick: ACC ? ACC.nick : '' });
        /* 다인전 — 다시 붙으면 방 상태를 즉시 새로 받는다 */
        if (MAR.room) {
          Net.enterRoom(MAR.room.id);
          if (MAR.host) { mBroadcast(); mPublishRegistry(); }
          else Net.sendRoom({ t: 'mhello', from: Net.SID });
        }
        if (info && info.reconnect) toast('다시 연결되었습니다');
      },
      onResume: () => {
        if (!MAR.room) return;
        Net.enterRoom(MAR.room.id);
        if (MAR.host) { mBroadcast(); mPublishRegistry(); }
        else Net.sendRoom({ t: 'mhello', from: Net.SID });
      },
    });
    setInterval(mRealtimeTick, 100);
    setInterval(() => {
      hostTick();
      mHostTick();
      mWatchHost();
      if (screen === 'scGame' && !AIG.on) updateCountdown();
      if (screen === 'scDp' && !DPA.on) tickDpTurn();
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
      if (screen === 'scMLobby') renderMLobby();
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
      const away = Date.now() - MP.missSince;
      /* 브로커가 잠깐 끊겼다 붙는 경우가 있어 바로 끝내지 않는다 — 30초 유예 뒤에 정리한다 */
      if (away > 8000 && !MP.missWarn) {
        MP.missWarn = true;
        toast('방장의 연결이 끊겼습니다 — 잠시 기다리는 중입니다', true);
      }
      if (away > 30000 && !MP.hostGone) {
        MP.hostGone = true;
        notice('방장과 연결이 끊겨 경기가 중단되었습니다.', () => { leaveRoom(); go('scLobby'); });
      }
    }
  }

  /* 다인전 방장 감시 — 잠깐 끊긴 방장은 유예(30초) 동안 기다린다 */
  let mHostGoneAt = 0;
  function mWatchHost() {
    if (!MAR.room || MAR.host || !Net.connected) { mHostGoneAt = 0; return; }
    const st = MAR.pub || {};
    const hostSid = (st.seats && st.seats[0] && st.seats[0].sid) || null;
    const reg = Net.registryOf ? Net.registryOf(MAR.room.id) : null;
    const hb = reg ? (reg._hb || reg._ts || 0) : 0;
    const stale = hb > 0 && Date.now() - hb > 45000;
    const p = hostSid ? Net.presenceOf(hostSid) : null;
    const gone = (p && p.online === false) || (!hostSid && stale);
    if (!gone) {
      if (mHostGoneAt) { mHostGoneAt = 0; mWatchHost.warned = false; toast('방장이 돌아왔습니다'); }
      return;
    }
    if (!mHostGoneAt) mHostGoneAt = Date.now();
    const away = Date.now() - mHostGoneAt;
    if (away > 12000 && !mWatchHost.warned) {
      mWatchHost.warned = true;
      toast('방장의 연결이 끊겼습니다 — 잠시 기다리는 중입니다', true);
    }
    if (away > 90000) {
      mHostGoneAt = 0;
      mWatchHost.warned = false;
      notice('방장이 돌아오지 않아 방에서 나갑니다.', () => { mLeave(); go('scMLobby'); });
    }
  }

  /* 테스트/디버그용 */
  window.MG = {
    get account() { return ACC; },
    get profile() { return PROF; },
    get screen() { return screen; },
    get mp() { return MP; },
    get aig() { return AIG; },
    get tga() { return TGA; },
    get dpa() { return DPA; },
    dp: DPE, dpView, dpSubmit, openDpGuide, openDpTuto, startDpAI, recordDp, showDpResult,
    get net() { return Net; },
    get lobbyGame() { return LOBBY_GAME; },
    setLobbyGame(g) { LOBBY_GAME = g === 's12' ? 's12' : g === 'dp' ? 'dp' : 'bw'; },
    s12: S12,
    store: Store, migration: Store.migration,
    go, startAIGame, playTile, openStats, openGuide, openTuto,
    startTgAI, tgView, submitTgMove, tgCellClick, openTgTuto, openTgGuide, openTgAI,
    openAIModal, runRoundFx, fxClear, openReview, openS12Review, reviewRoundsFromGame,
    fxTiming: FX_T, get fxBusy() { return FX.busy; },
    get multi() { return mDebug(); },
    get mgo() { return MGO; },
    setMgo(g) { MGO = ['sp', 'ta', 'hs', 'hw'].includes(g) ? g : 'ma'; },
    startMaAI, startSpAI, startTaAI, startHsAI, startHwAI, openMultiAI, openMGuide, openMTuto,
    maView, spView, mSubmitAct, renderMa, renderSp,
    taView, hsView, renderTa, renderHs, taSubmit, hsSubmit,
    get taa() { return TAA; }, get hsa() { return HSA; }, get hwa() { return HWA; },
    get maa() { return MAA; }, get spa() { return SPA; }, get mar2() { return MAR; }, hw: window.HW, hwView, renderHw, openSettings,
    get TAE() { return window.TA; }, get HSE() { return window.HS; },
    recordTa, recordHs, showTaResult, showHsResult, openTaReview, openHsReview,
  };

  /* =========================================================
     다인전 (a20) — 〈마이너스 경매〉 · 〈시드 포커〉
     · 방 만들기(마이너스·시드·시간·히든 3~8인 / HIT, STAY 3~6인) · 관전 10명 · 채팅 · 방장 권위 판정
     · AI 다인전 연습(나 + AI 2~7명)
     ========================================================= */
  /* 다인전 AI 연습 좌석 — 종합 서바이벌은 o.seats 로 자기 로스터를 넘긴다 */
  function mgSeats(n) {
    const seats = [{ seat: 's1', nick: ACC ? ACC.nick : '나' }];
    for (let i = 0; i < n; i++) seats.push({ seat: 's' + (i + 2), nick: 'AI ' + (i + 1) });
    return seats;
  }

  const MAE = window.MA;
  const SPE = window.SP;
  const MULTI = {
    hw: { key: 'hw', name: '히든 워드', min: 3, max: 8, screen: 'scHw', tutoSeen: 'hwTutoSeen', aiKey: 'hwAI' },
    ma: { key: 'ma', name: '마이너스 경매', min: 3, max: 8, screen: 'scMa', tutoSeen: 'maTutoSeen', aiKey: 'maAI' },
    sp: { key: 'sp', name: '시드 포커', min: 3, max: 8, screen: 'scSp', tutoSeen: 'spTutoSeen', aiKey: 'spAI' },
    ta: { key: 'ta', name: '시간 경매', min: 3, max: 8, screen: 'scTa', tutoSeen: 'taTutoSeen', aiKey: 'taAI' },
    hs: { key: 'hs', name: 'HIT, STAY', min: 3, max: 6, screen: 'scHs', tutoSeen: 'hsTutoSeen', aiKey: 'hsAI' },
  };
  let MGO = 'ma';                       /* 다인전에서 고른 게임 */
  const MAR = {
    host: false, seat: null, spec: false, room: null, pw: '', game: 'ma',
    auth: null, pub: null, seats: [], ready: {}, specs: new Map(), hb: null,
    status: 'idle', joining: false, recorded: false, myHand: null,
    deadline: 0, count: 4, lastSeatCount: 0,
    /* pending — 진행 중인 경기에는 관전으로 들어가 다음 판 시작 때 자동으로 자리에 앉는다 */
    pending: false, pubRev: 0, revSeen: 0,
  };
  const MAA = { on: false, game: null, level: 'normal', ai: 3, recorded: false, ended: false, timer: null, busy: false };
  const SPA = { on: false, game: null, level: 'normal', ai: 3, recorded: false, ended: false, timer: null, busy: false };
  const TAA = { on: false, game: null, level: 'normal', ai: 3, recorded: false, ended: false, plan: {}, thinkKey: '' };
  const HSA = { on: false, game: null, level: 'normal', ai: 3, recorded: false, ended: false, thinkKey: '', thinkAt: 0 };
  const MPREV = { ma: null, sp: null, ta: null, hs: null, hw: null };

  const mName = (g) => (MULTI[g || MAR.game] || MULTI.ma).name;
  const mMin = (g) => (MULTI[g || MAR.game] || MULTI.ma).min;
  const mMax = (g) => (MULTI[g || MAR.game] || MULTI.ma).max;

  function clearMTimers() {
    if (MAA.timer) { clearTimeout(MAA.timer); MAA.timer = null; }
    if (SPA.timer) { clearTimeout(SPA.timer); SPA.timer = null; }
    if (HWA.timer) { clearTimeout(HWA.timer); HWA.timer = null; }
    if (TAA.plan) TAA.plan = {};
    if (HSA.thinkKey !== undefined) { HSA.thinkKey = ''; HSA.thinkAt = 0; }
  }
  function resetMAR() {
    if (MAR.hb) { clearInterval(MAR.hb); MAR.hb = null; }
    MAR.host = false; MAR.seat = null; MAR.spec = false; MAR.room = null; MAR.pw = '';
    MAR.auth = null; MAR.pub = null; MAR.seats = []; MAR.ready = {}; MAR.specs = new Map();
    MAR.status = 'idle'; MAR.joining = false; MAR.recorded = false; MAR.myHand = null;
    MAR.deadline = 0; MAR.lastSeatCount = 0;
    MAR.myTime = null; MAR.taSkew = 0; MAR.lastTaPub = 0; MAR.lastTaPriv = 0;
    MAR.hcTile = null; MAR.hcSent = false; MAR.myPending = null; MAR.bonus = {};
    MAR.pending = false;
    MAR.pubRev = 0; MAR.revSeen = 0;
    mQueueBar();
    MPREV.ma = null; MPREV.sp = null; MPREV.ta = null; MPREV.hs = null; MPREV.hw = null;
  }
  function mIsOn() { return !!(MAR.room || MAA.on || SPA.on || TAA.on || HSA.on || HWA.on); }

  /* ---------------------------------------------------------
     로비 · 방
     --------------------------------------------------------- */
  function renderMLobby() {
    const meta = MULTI[MGO] || MULTI.ma;
    if ($('#mlobbyTitle')) $('#mlobbyTitle').textContent = `${meta.name} · 다인전`;
    if ($('#mCountHint')) $('#mCountHint').textContent = `(${meta.min}~${meta.max}명)`;
    if ($('#mCountNow')) $('#mCountNow').textContent = String(MAR.count);
    MAR.count = clamp(MAR.count, meta.min, meta.max);
    const btns = $('#mCountBtns');
    if (btns) {
      const opts = [];
      for (let n = meta.min; n <= meta.max; n++) opts.push(n);
      btns.innerHTML = opts.map((n) => `<button type="button" data-count="${n}" class="${n === MAR.count ? 'on' : ''}">${n}인</button>`).join('');
      btns.querySelectorAll('[data-count]').forEach((b) => {
        b.onclick = () => { MAR.count = Number(b.dataset.count); sfx.tap(); renderMLobby(); };
      });
    }
    const list = (Net.roomList() || []).filter((r) => r.mode === MGO);
    const ul = $('#mRoomList');
    if (!ul) return;
    ul.innerHTML = list.map((r) => {
      const playing = r.state === 'playing';
      const full = (r.players | 0) >= (r.max | 0);
      /* 진행 중이어도 빈자리가 있으면 들어가 관전하다 다음 판부터 참가할 수 있다 */
      const canQueue = playing && !full;
      return `<li class="roomrow" data-id="${esc(r.id)}">
        <span class="rr-main">
          <b>${esc(r.name || '방')}</b>
          <small>${esc(r.host || '')} · ${r.players | 0}/${r.max | 0}명${r.specs ? ' · 관전 ' + (r.specs | 0) : ''}${playing ? ' · 진행 중' : ''}</small>
        </span>
        ${r.locked ? '<span class="rr-tag lock">🔒</span>' : ''}
        <span class="rr-tag ${full ? 'full' : ''}">${playing ? (canQueue ? `진행 중 · 빈자리 ${(r.max | 0) - (r.players | 0)}석` : '진행 중') : full ? '가득' : '대기'}</span>
        <span class="rr-btns">
          <button class="join" type="button" data-mjoin="${esc(r.id)}" data-locked="${r.locked ? '1' : ''}" data-play="${playing ? '1' : ''}" ${full ? 'disabled' : ''}>${canQueue ? '다음 판 참가' : '참가'}</button>
          <button type="button" data-mspec="${esc(r.id)}" data-locked="${r.locked ? '1' : ''}">관전</button>
        </span>
      </li>`;
    }).join('');
    if ($('#mRlEmpty')) $('#mRlEmpty').hidden = list.length > 0;
    ul.querySelectorAll('[data-mjoin]').forEach((b) => {
      b.onclick = () => mAskJoin(b.dataset.mjoin, b.dataset.locked === '1', 'player', b.dataset.play === '1');
    });
    ul.querySelectorAll('[data-mspec]').forEach((b) => {
      b.onclick = () => mAskJoin(b.dataset.mspec, b.dataset.locked === '1', 'spec');
    });
  }

  let mPendingJoin = null;
  function mAskJoin(id, locked, role, playing) {
    const room = (Net.roomList() || []).find((r) => r.id === id);
    if (!room) { toast('방이 이미 닫혔습니다', true); renderMLobby(); return; }
    if (!locked) { mJoinRoom(room, '', role, playing); return; }
    mPendingJoin = { room, role, playing };
    $('#pwLead').textContent = `「${room.name || '방'}」 비밀번호를 입력하세요.`;
    $('#pwInput').value = '';
    $('#pwErr').textContent = '';
    openModal('modalPw');
    setTimeout(() => $('#pwInput').focus(), 80);
  }

  function mPublishRegistry() {
    if (!MAR.host || !MAR.room || !MAR.auth) return;
    const a = MAR.auth;
    Net.publishRegistry({
      id: MAR.room.id, name: MAR.room.name, mode: MAR.game, host: ACC ? ACC.nick : '',
      players: a.seats.filter(Boolean).length, max: a.seats.length,
      locked: !!MAR.room.pw, state: a.status, specs: a.specs.size, multi: true,
      queue: (a.queue || []).length, at: Date.now(),
    });
  }

  async function mCreateRoom() {
    if (!ACC) return showAccountScreen();
    const meta = MULTI[MGO];
    const max = clamp(MAR.count, meta.min, meta.max);
    const name = ($('#mRoomName').value || '').trim().slice(0, 16) || (ACC.nick + '의 방');
    const pw = ($('#mRoomPw').value || '').trim().slice(0, 8);
    const ok = await ensureNet();
    if (!ok) { toast('서버 연결에 실패했습니다. 잠시 후 다시 시도해 주세요.', true); return; }
    mLeave(true); resetMAR();
    MAR.host = true; MAR.game = MGO; MAR.seat = 's1'; MAR.count = max;
    MAR.room = { id: Net.rid(6), name, pw };
    const seats = new Array(max).fill(null);
    seats[0] = { seat: 's1', sid: Net.SID, nick: ACC.nick };
    MAR.auth = { game: MGO, status: 'waiting', seats, ready: { s1: true }, specs: new Map(), g: null, deadline: 0, queue: [] };
    MAR.seats = seats; MAR.ready = { s1: true }; MAR.status = 'waiting';
    Net.setHostRoom(MAR.room.id);
    Net.enterRoom(MAR.room.id);
    mPublishRegistry();
    MAR.hb = setInterval(() => { if (MAR.host && MAR.room) mPublishRegistry(); }, 8000);
    $('#mRoomName').value = ''; $('#mRoomPw').value = '';
    go('scMWait');
    renderMWait();
    chatSys('방을 만들었습니다. 친구가 참가하면 시작할 수 있습니다.');
  }

  async function mJoinRoom(room, pw, role, wantPlay) {
    if (!ACC) return showAccountScreen();
    const ok = await ensureNet();
    if (!ok) { toast('서버 연결에 실패했습니다. 잠시 후 다시 시도해 주세요.', true); return; }
    mLeave(true); resetMAR();
    MAR.game = ['ma', 'sp', 'ta', 'hs'].includes(room.mode) ? room.mode : MGO;
    MAR.host = false;
    MAR.spec = role === 'spec';
    MAR.room = { id: room.id, name: room.name, pw: pw || '' };
    MAR.joining = true;
    Net.enterRoom(room.id);
    go('scMWait');
    renderMWait();
    Net.sendRoom({
      t: 'mjoin', from: Net.SID, nick: ACC.nick, pw: pw || '',
      role: role === 'spec' ? 'spec' : 'player', queue: role === 'spec' ? false : !!wantPlay,
    });
    clearTimeout(mJoinRoom._t);
    mJoinRoom._t = setTimeout(() => {
      if (MAR.joining && !MAR.seat && !MAR.spec) {
        notice('방에 들어가지 못했습니다. 방이 닫혔거나 정원이 찼을 수 있습니다.');
        mLeave();
      }
    }, 8000);
  }

  function mLeave(silent) {
    const room = MAR.room;
    const wasHost = MAR.host;
    const wasIn = !!(room || MAA.on || SPA.on);
    if (room) {
      if (wasHost) {
        Net.sendRoom({ t: 'mclosed', reason: 'host-left' });
        Net.clearRegistry(room.id);
      } else {
        Net.sendRoom({ t: 'mbye', from: Net.SID, spec: MAR.spec });
      }
      Net.setHostRoom(null);
      Net.leaveRoom();
    }
    MAA.on = false; SPA.on = false; TAA.on = false; HSA.on = false; HWA.on = false;
    clearMTimers();
    closeModal('modalMaResult');
    closeModal('modalSpResult');
    closeModal('modalMaTuto');
    closeModal('modalSpTuto');
    closeModal('modalTaResult');
    closeModal('modalHsResult');
    closeModal('modalTaTuto');
    closeModal('modalHsTuto');
    resetMAR();
    if (!silent && wasIn) go('scMLobby');
  }

  /* ---------------------------------------------------------
     방장 공개 상태
     --------------------------------------------------------- */
  function mHostPub() {
    const a = MAR.auth;
    if (!a) return null;
    const n = a.seats.filter(Boolean).length;
    const st = {
      rev: ++MAR.pubRev,
      status: a.status, game: a.game,
      seats: a.seats.map((s) => (s ? { seat: s.seat, nick: s.nick, sid: s.sid } : null)),
      ready: Object.assign({}, a.ready),
      specs: a.specs.size, max: a.seats.length, seatCount: n,
      remain: a.deadline ? Math.max(0, a.deadline - Date.now()) : 0,
      ma: null, sp: null, ta: null, hs: null, hw: null,
      bonus: Object.assign({}, (a && a.bonus) || {}),
    };
    if (a.g && a.game === 'ma') st.ma = MAE.publicView(a.g);
    if (a.g && a.game === 'sp') st.sp = SPE.publicView(a.g);
    if (a.g && a.game === 'ta') st.ta = TAE.publicView(a.g, { seat: null });
    if (a.g && a.game === 'hs') st.hs = HSE.publicView(a.g, { seat: null });
    if (a.g && a.game === 'hw') st.hw = HWE.publicView(a.g, { seat: null });
    return st;
  }

  function mBroadcast() {
    if (!MAR.host || !MAR.auth) return;
    MAR.pub = mHostPub();
    Net.sendRoom({ t: 'mpub', st: MAR.pub });
    if (MAR.auth.game === 'sp' && MAR.auth.g) mSendSpHands();
    if (MAR.auth.game === 'hs' && MAR.auth.g) mSendHsHands();
    renderInMulti();
  }
  function mSendSpHands() {
    const a = MAR.auth;
    if (!a || !a.g) return;
    a.seats.forEach((s) => {
      if (!s) return;
      const pend = a.g.pending && a.g.pending.seat === s.seat ? { card: a.g.pending.card, from: a.g.pending.from } : null;
      const payload = { t: 'sppriv', hand: a.g.hands[s.seat], round: a.g.round, phase: a.g.phase, pending: pend };
      if (s.sid === Net.SID) { MAR.myHand = a.g.hands[s.seat]; MAR.myPending = pend; }
      else Net.sendDirect(s.sid, payload);
    });
  }

  /* ---------------------------------------------------------
     수신 — 방장 / 참가자
     --------------------------------------------------------- */
  function mOnRoom(msg) {
    if (!msg) return;
    if (msg.t === 'chat') return;   /* 채팅은 공용 처리 */
    if (MAR.host) return mHostOnRoom(msg);
    return mGuestOnRoom(msg);
  }

  function mFindSeat(a, sid) {
    const i = a.seats.findIndex((s) => s && s.sid === sid);
    return i < 0 ? null : a.seats[i];
  }

  /** 진행 중인 경기에 들어온 중도 참가자 — 관전으로 앉혀 두고 다음 판 시작 때 자리에 앉힌다 */
  function mQueueJoin(msg) {
    const a = MAR.auth;
    if (!a || !MAR.room) return;
    const sid = String(msg.from || '');
    if (!sid || sid === Net.SID) return;
    a.queue = a.queue || [];
    a.queue = a.queue.filter((q) => q.sid !== sid);
    a.queue.push({ sid, nick: msg.nick || '참가자', at: Date.now() });
    if (a.specs.size >= 10 && !a.specs.has(sid)) { Net.sendDirect(sid, { t: 'mdenied', reason: 'spec-full' }); return; }
    a.specs.set(sid, msg.nick || '참가자');
    Net.sendDirect(sid, {
      t: 'mwelcome', role: 'spec', pending: true, seat: null,
      room: { id: MAR.room.id, name: MAR.room.name, game: a.game, max: a.seats.length },
    });
    mBroadcast(); mPublishRegistry();
    chatSys((msg.nick || '참가자') + '님이 중도 참가 — 이번 판을 관전하고 다음 판부터 함께합니다');
  }

  /** 다음 판을 시작하기 직전 — 대기 중인 중도 참가자를 빈자리에 앉힌다 */
  function mPromoteQueue() {
    const a = MAR.auth;
    if (!a) return 0;
    a.queue = (a.queue || []).filter((q) => {
      const p = Net.presenceOf(q.sid);
      return !(p && p.online === false);         /* 아직 안 돌아온 사람은 다음 판에 */
    });
    let n = 0;
    for (const q of a.queue.slice()) {
      const idx = a.seats.findIndex((s) => !s);
      if (idx < 0) break;
      const seat = 's' + (idx + 1);
      a.seats[idx] = { seat, sid: q.sid, nick: q.nick };
      a.ready[seat] = true;                      /* 이미 참가를 눌렀으니 준비 완료로 앉힌다 */
      a.specs.delete(q.sid);
      a.queue = a.queue.filter((x) => x.sid !== q.sid);
      Net.sendDirect(q.sid, {
        t: 'mwelcome', role: 'player', seat, pending: false,
        room: { id: MAR.room.id, name: MAR.room.name, game: a.game, max: a.seats.length },
      });
      chatSys(q.nick + '님이 다음 판부터 함께합니다');
      n++;
    }
    if (n) { mBroadcast(); mPublishRegistry(); }
    return n;
  }

  function mHostOnRoom(msg) {
    const a = MAR.auth;
    if (!a || !MAR.room) return;
    if (msg.t === 'mjoin') {
      const sid = String(msg.from || '');
      if (!sid || sid === Net.SID) return;
      if (msg.role === 'spec') {
        if (a.specs.size >= 10) { Net.sendDirect(sid, { t: 'mdenied', reason: 'spec-full' }); return; }
        a.specs.set(sid, msg.nick || '관전');
        Net.sendDirect(sid, { t: 'mwelcome', role: 'spec', room: { id: MAR.room.id, name: MAR.room.name, game: a.game, max: a.seats.length } });
        mBroadcast(); mPublishRegistry();
        chatSys((msg.nick || '관전자') + '님이 관전으로 들어왔습니다.');
        return;
      }
      if (mFindSeat(a, sid)) { Net.sendDirect(sid, { t: 'mwelcome', role: 'player', seat: mFindSeat(a, sid).seat, room: { id: MAR.room.id, name: MAR.room.name, game: a.game, max: a.seats.length } }); mBroadcast(); return; }
      if ((msg.pw || '') !== (MAR.room.pw || '')) { Net.sendDirect(sid, { t: 'mdenied', reason: 'pw' }); return; }
      const freeIdx = a.seats.findIndex((s) => !s);
      if (a.status === 'playing') {
        /* 진행 중 — 빈자리가 있으면 관전으로 받아 두고 다음 판 시작 때 자리에 앉힌다 */
        if (freeIdx < 0) { Net.sendDirect(sid, { t: 'mdenied', reason: 'full' }); return; }
        if (!msg.queue) { Net.sendDirect(sid, { t: 'mdenied', reason: 'playing' }); return; }
        mQueueJoin(msg);
        return;
      }
      const idx = freeIdx;
      if (idx < 0) { Net.sendDirect(sid, { t: 'mdenied', reason: 'full' }); return; }
      const seat = 's' + (idx + 1);
      a.seats[idx] = { seat, sid, nick: msg.nick || ('플레이어 ' + (idx + 1)) };
      a.ready[seat] = false;
      Net.sendDirect(sid, { t: 'mwelcome', role: 'player', seat, room: { id: MAR.room.id, name: MAR.room.name, game: a.game, max: a.seats.length } });
      mBroadcast(); mPublishRegistry();
      chatSys(a.seats[idx].nick + '님이 들어왔습니다.');
      return;
    }
    if (msg.t === 'mready') {
      const s = mFindSeat(a, String(msg.from || ''));
      if (!s) return;
      a.ready[s.seat] = !!msg.v;
      mBroadcast();
      return;
    }
    if (msg.t === 'mhello') { mBroadcast(); return; }
    if (msg.t === 'mact') {
      const s = mFindSeat(a, String(msg.from || ''));
      if (!s) return;
      mHostAct(s.seat, msg.act);
      return;
    }
    if (msg.t === 'mbye') {
      const sid = String(msg.from || '');
      const i = a.seats.findIndex((s) => s && s.sid === sid);
      if (i >= 0) {
        const nick = a.seats[i].nick;
        a.seats[i] = null;
        a.ready['s' + (i + 1)] = false;
        chatSys(nick + '님이 나갔습니다.');
        if (a.status === 'playing') { mAbort('참가자가 나가 경기를 마무리합니다.'); return; }
        mBroadcast(); mPublishRegistry();
        return;
      }
      if (a.specs.has(sid)) { a.specs.delete(sid); }
      if (a.queue && a.queue.some((q) => q.sid === sid)) {
        a.queue = a.queue.filter((q) => q.sid !== sid);
        mBroadcast(); mPublishRegistry();
        return;
      }
      if (a.specs.has(sid)) { mBroadcast(); }
    }
  }

  function mGuestOnRoom(msg) {
    if (msg.t === 'mwelcome') {
      MAR.joining = false;
      MAR.spec = msg.role === 'spec';
      MAR.seat = msg.seat || null;
      MAR.pending = !!msg.pending;
      if (msg.room) { MAR.room.name = msg.room.name || MAR.room.name; MAR.game = msg.room.game || MAR.game; }
      if (MAR.pending) {
        toast('진행 중인 판을 관전합니다 — 이번 판이 끝나면 다음 판부터 참가합니다');
      } else if (!MAR.spec && msg.seat && MAR.pub && MAR.pub.status === 'playing') {
        toast('자리에 앉았습니다 — 이번 판부터 함께합니다');
      }
      go('scMWait'); renderMWait(); mQueueBar();
      return;
    }
    if (msg.t === 'mdenied') {
      MAR.joining = false;
      const why = msg.reason === 'pw' ? '비밀번호가 맞지 않습니다.'
        : msg.reason === 'full' ? '방이 가득 찼습니다.'
          : msg.reason === 'playing' ? '이미 진행 중인 방입니다. 관전으로 들어갈 수 있습니다.'
            : msg.reason === 'spec-full' ? '관전 인원이 가득 찼습니다.' : '방에 들어갈 수 없습니다.';
      notice(why);
      mLeave();
      return;
    }
    if (msg.t === 'mpub') {
      MAR.pub = msg.st || null;
      if (MAR.pub && MAR.pub.game) MAR.game = MAR.pub.game;
      mOnPub();
      return;
    }
    if (msg.t === 'sppriv') {
      MAR.myHand = msg.hand;
      MAR.myPending = msg.pending || null;
      if (screen === 'scSp') renderSp();
      return;
    }
    if (msg.t === 'taTime') {
      MAR.myTime = msg;
      MAR.taSkew = Date.now() - (msg.at || Date.now());   /* 방장 시계와의 차이 추정 */
      if (screen === 'scTa') renderTa();
      return;
    }
    if (msg.t === 'hsHand') {
      MAR.myHand = msg.hand || [];
      if (screen === 'scHs') renderHs();
      return;
    }
    if (msg.t === 'mbegin') {
      MAR.recorded = false; MAR.myHand = null; MPREV.ma = null; MPREV.sp = null;
      MAR.game = ['sp', 'ta', 'hs', 'hw'].includes(msg.game) ? msg.game : 'ma';
      closeModal('modalMaResult'); closeModal('modalSpResult');
      closeModal('modalTaResult'); closeModal('modalHsResult');
      go(mScreenOf(MAR.game));
      renderMGame();
      setTimeout(() => { if (MAR.room && !MAR.host) Net.sendRoom({ t: 'mhello', from: Net.SID }); }, 400);
      if (PROF && !MAR.spec && !PROF[MULTI[MAR.game].tutoSeen]) setTimeout(() => openMTuto(MAR.game, 0), 600);
      return;
    }
    if (msg.t === 'mclosed') {
      notice('방장이 방을 닫았습니다.', () => mLeave());
    }
  }

  function mOnPub() {
    const st = MAR.pub;
    if (!st) return;
    /* 오래된 공개 상태가 새 상태를 덮지 않게 — 중복·재연결 메시지 방어 */
    if (st.rev) {
      if (st.rev <= (MAR.revSeen | 0)) return;
      MAR.revSeen = st.rev;
    }
    MAR.status = st.status;
    MAR.seats = st.seats || [];
    MAR.ready = st.ready || {};
    MAR.deadline = st.remain ? Date.now() + (st.remain | 0) : 0;
    MAR.bonus = st.bonus || MAR.bonus;
    if (st.status === 'playing' && (!MAR.spec || MAR.pending)) {
      const want = mScreenOf(MAR.game);
      if (screen !== want) go(want);
    }
    const over = MAR.game === 'hw' ? (st.hw && st.hw.over) : MAR.game === 'sp' ? (st.sp && st.sp.over)
      : MAR.game === 'ta' ? (st.ta && st.ta.over)
        : MAR.game === 'hs' ? (st.hs && st.hs.over) : (st.ma && st.ma.over);
    if (over && !MAR.spec && !MAR.recorded) {
      MAR.recorded = true;
      mRecordMine();
      mgEndSequence(MAR.game, mEndViewOf(MAR.game), MAR.seat, mShowResult);
    }
    renderInMulti();
  }

  function renderInMulti() {
    if (MAR.host) MAR.pub = mHostPub();
    mQueueBar();
    if (screen === 'scMWait') renderMWait();
    if (screen === 'scMa') renderMa();
    if (screen === 'scSp') renderSp();
    if (screen === 'scTa') renderTa();
    if (screen === 'scHs') renderHs();
    if (screen === 'scHw') renderHw();
    if (screen === 'scMLobby') renderMLobby();
  }
  function renderMGame() {
    if (screen === 'scMa') renderMa();
    else if (screen === 'scSp') renderSp();
    else if (screen === 'scTa') renderTa();
    else if (screen === 'scHs') renderHs();
    else if (screen === 'scHw') renderHw();
  }

  /* ---------------------------------------------------------
     시작 · 행동 · 진행
     --------------------------------------------------------- */
  function mSeatList(a) { return a.seats.filter(Boolean).map((s) => ({ seat: s.seat, nick: s.nick })); }

  function mHostStart() {
    const a = MAR.auth;
    if (!MAR.host || !a) return;
    /* 기다리던 중도 참가자를 먼저 자리에 앉힌다 — 이번 판부터 함께한다 */
    if (a.queue && a.queue.length) mPromoteQueue();
    const list = mSeatList(a);
    if (list.length < mMin(a.game)) { toast(`${mMin(a.game)}명 이상 모여야 시작할 수 있습니다.`, true); return; }
    if (a.game === 'ma') a.g = MAE.createGame(list);
    else if (a.game === 'sp') a.g = SPE.createGame(list);
    else if (a.game === 'ta') a.g = TAE.createGame(list);
    else if (a.game === 'hw') a.g = HWE.createGame(list);
    else a.g = HSE.createGame(list);
    a.status = 'playing';
    a.deadline = a.g.actUntil || 0;
    MAR.recorded = false; MAR.myHand = null; MAR.myTime = null; MAR.hcTile = null; MAR.hcSent = false;
    MPREV.ma = null; MPREV.sp = null; MPREV.ta = null; MPREV.hs = null;
    Net.sendRoom({ t: 'mbegin', game: a.game });
    mBroadcast();
    go(mScreenOf(a.game));
    renderMGame();
    chatSys(`${mName(a.game)}을 시작합니다 · ${list.length}명`);
    if (a.game === 'sp') mSendSpHands();
    if (a.game === 'hs') mSendHsHands();
    if (a.game === 'ta') mSendTaTimes();
    if (PROF && !PROF[MULTI[a.game].tutoSeen]) setTimeout(() => openMTuto(a.game, 0), 450);
  }

  function mHostAct(seat, act) {
    const a = MAR.auth;
    if (!a || !a.g || a.status !== 'playing') return;
    const g = a.g;
    let r = null;
    if (a.game === 'ta') {
      const now = Date.now();
      let tr = null;
      if (act && act.type === 'hold') tr = TAE.press(g, seat, now);
      else if (act && act.type === 'release') tr = TAE.release(g, seat, now);
      else return;
      if (!tr.ok) { if (seat === MAR.seat && tr.err) toast(tr.err, true); return; }
      mBroadcast();
      mSendTaTimes();
      if (seat === MAR.seat) renderTa();
      return;
    }
    if (a.game === 'hs') {
      let hr = null;
      if (g.phase === 'reveal') hr = HSE.chooseReveal(g, seat, act && act.idx);
      else if (g.phase === 'bet1' || g.phase === 'bet2') hr = HSE.betAct(g, seat, act);
      else if (g.phase === 'hitstay') hr = HSE.hitStayAct(g, seat, act);
      else return;
      if (!hr.ok) { if (seat === MAR.seat && hr.err) toast(hr.err, true); return; }
      hsSfxAct(act);
      mBroadcast();
      if (seat === MAR.seat) renderHs();
      if (g.phase === 'over') mHostFinish();
      return;
    }
    if (a.game === 'hw') {
      let hr = null;
      if (act && act.type === 'word') hr = HWE.setWord(g, seat, act.word);
      else if (act && act.type === 'hint') hr = HWE.hint(g, seat, act.word, act.sim);
      else if (act && act.type === 'guess') hr = HWE.guess(g, seat, act.word);
      else return;
      if (!hr.ok) { if (seat === MAR.seat && hr.err) toast(hr.err, true); return; }
      mBroadcast();
      if (seat === MAR.seat) renderHw();
      return;
    }
    if (a.game === 'ma') {
      if (g.phase !== 'auction' || g.turnSeat !== seat) return;
      r = MAE.act(g, seat, act);
      if (!r.ok) { if (seat === MAR.seat) toast(r.err, true); return; }
      a.deadline = g.actUntil || 0;
      maSfxAction(act);
      const who = (a.seats.find((s) => s && s.seat === seat) || {}).nick || seat;
      if (act.type === 'take') chatSys(`${who} — 가져가기 ${g.result.tile} (칩 ${g.result.chip})`);
      else chatSys(`${who} — 패스 (경매장 ${g.pot})`);
    } else {
      if (g.phase === 'decide') {
        if (g.pending ? g.pending.seat !== seat : g.actor !== seat) return;
        r = SPE.decide(g, seat, act);
      } else if (g.phase === 'bet') {
        r = SPE.betAct(g, seat, act);
      } else return;
      if (!r.ok) { if (seat === MAR.seat) toast(r.err, true); return; }
      a.deadline = g.actUntil || 0;
      spSfxAction(act);
    }
    mAfterHostAction(a);
  }

  function mAfterHostAction(a) {
    const g = a.g;
    if (!g) return;
    if (a.game === 'ma') {
      if (g.phase === 'resolve' && g.nextAt) { a.deadline = 0; }
    } else {
      if (g.phase === 'showdown' && g.nextAt) { a.deadline = 0; }
    }
    mBroadcast();
    if (g.phase === 'over') mHostFinish();
  }

  function mHostFinish() {
    const a = MAR.auth;
    if (!a || !a.g || a.g.phase !== 'over') return;
    a.status = 'over';
    a.deadline = 0;
    mBroadcast();
    mPublishRegistry();
    if (!MAR.recorded) { MAR.recorded = true; mRecordMine(); }
    mgEndSequence(a.game, mEndViewOf(a.game), MAR.seat, mShowResult);
    mPublishRegistry();
  }

  /** 중간에 사람이 빠졌을 때 — 남은 사람끼리 순위를 확정한다 */
  function mAbort(text) {
    const a = MAR.auth;
    if (!a || !a.g) return;
    a.status = 'over'; a.deadline = 0;
    if (a.game === 'ma') MAE.finish(a.g);
    else if (a.game === 'sp') SPE.finish(a.g);
    else if (a.game === 'ta') TAE.finish(a.g);
    else if (a.game === 'hw') HWE.finish(a.g);
    else HSE.finish(a.g);
    mBroadcast();
    chatSys(text);
    if (!MAR.recorded) { MAR.recorded = true; mRecordMine(); }
    mgEndSequence(a.game, mEndViewOf(a.game), MAR.seat, mShowResult);
  }

  function mHostTick() {
    if (!MAR.host || !MAR.auth || MAR.auth.status !== 'playing') return;
    const a = MAR.auth, g = a.g;
    if (!g || g.phase === 'over') return;
    if (a.game === 'ta' || a.game === 'hs' || a.game === 'hw') return;   /* 실시간 틱이 진행한다 */
    if (a.game === 'ma') {
      if (g.phase === 'auction' && g.actUntil && Date.now() > g.actUntil) {
        const seat = MAE.actingSeat(g);
        const act = MAE.autoAction(g, seat);
        if (act) {
          const who = (a.seats.find((s) => s && s.seat === seat) || {}).nick || seat;
          mHostAct(seat, act);
          chatSys(`${who}님 시간 초과 — 자동 ${act.type === 'pass' ? '패스' : '가져가기'}`);
        }
        return;
      }
      if (g.phase === 'resolve' && g.nextAt && Date.now() > g.nextAt) {
        MAE.nextRound(g);
        if (g.phase === 'over') mHostFinish();
        else mBroadcast();
      }
      return;
    }
    if (g.phase === 'showdown' && g.nextAt && Date.now() > g.nextAt) {
      SPE.nextRound(g);
      if (g.phase === 'over') mHostFinish();
      else mBroadcast();
      return;
    }
    if (g.actUntil && Date.now() > g.actUntil) {
      if (g.phase === 'decide') {
        const seat = g.pending ? g.pending.seat : g.actor;
        const who = (a.seats.find((s) => s && s.seat === seat) || {}).nick || seat;
        if (g.pending) {
          mHostAct(seat, { type: 'keepNew' });
          chatSys(`${who}님 시간 초과 — 받은 카드를 남겼습니다.`);
        } else {
          mHostAct(seat, { type: 'draw' });
          chatSys(`${who}님 시간 초과 — 자동으로 카드를 받았습니다.`);
        }
      } else if (g.phase === 'bet') {
        const seat = g.bet.actor;
        const act = SPE.autoBet(g, seat);
        const who = (a.seats.find((s) => s && s.seat === seat) || {}).nick || seat;
        if (act) { mHostAct(seat, act); chatSys(`${who}님 시간 초과 — 자동 ${act.type === 'fold' ? '포기' : '참가'}`); }
      }
    }
  }

  /* 참가자 · AI — 행동 보내기 */
  function mSubmitAct(act) {
    if (MAA.on) { maLocalAct('s1', act); return; }
    if (SPA.on) { spLocalAct('s1', act); return; }
    if (TAA.on) { taLocalAct('s1', act); return; }
    if (HSA.on) { hsLocalAct('s1', act); return; }
    if (HWA.on) { hwLocalAct('s1', act); return; }
    if (MAR.spec || !MAR.seat) return;
    if (MAR.host) { mHostAct(MAR.seat, act); return; }
    Net.sendRoom({ t: 'mact', from: Net.SID, act });
    if (screen === 'scMa' || screen === 'scSp') renderMGame();
  }

  /* ---------------------------------------------------------
     대기실 렌더
     --------------------------------------------------------- */
  /** 중도 참가 대기 안내 — 지금 화면(대기실·경기) 위에 붙여 보여 준다 */
  function mQueueBar() {
    const el = $('#mQueueBar');
    if (!el) return;
    const on = !!MAR.pending && !!MAR.room;
    el.hidden = !on;
    el.classList.toggle('on', on);
    if (!on) return;
    const txt = $('#mQueueTxt');
    if (txt) {
      txt.textContent = (MAR.pub && MAR.pub.status === 'playing')
        ? `${mName(MAR.game)} 진행 중 · 이번 판이 끝나면 다음 판부터 자동 참가됩니다`
        : '다음 판을 기다리는 중 · 방장이 시작하면 자동으로 자리에 앉습니다';
    }
    const scr = document.getElementById(screen);
    if (scr && el.parentNode !== scr) {
      const hdr = scr.querySelector('header');
      if (hdr && hdr.parentNode === scr) hdr.after(el);
      else scr.insertBefore(el, scr.firstChild);
    }
  }

  function renderMWait() {
    if (!MAR.room) return;
    const st = MAR.pub || (MAR.host ? mHostPub() : null) || {};
    const seats = st.seats || MAR.seats || [];
    const ready = st.ready || MAR.ready || {};
    const max = seats.length || (st.max | 0) || mMax();
    const cnt = seats.filter(Boolean).length;
    if ($('#mwaitName')) $('#mwaitName').textContent = MAR.room.name || '방';
    if ($('#mwaitMeta')) {
      $('#mwaitMeta').textContent = `${mName(MAR.game)} · ${cnt}/${max}명`
        + (MAR.spec ? ' · 관전' : '')
        + ((st.specs | 0) ? ` · 관전 ${st.specs}명` : '');
    }
    const box = $('#mSeats');
    if (box) {
      const cells = [];
      for (let i = 0; i < max; i++) {
        const s = seats[i];
        const seat = 's' + (i + 1);
        if (!s) {
          cells.push(`<div class="mseat empty"><span class="ms-av">＋</span><b>${i === 0 ? '방장' : '기다리는 중'}</b></div>`);
          continue;
        }
        const isMe = MAR.seat === seat;
        const r = !!ready[seat];
        cells.push(`<div class="mseat ${isMe ? 'me' : ''}">
          <span class="ms-ready ${r ? '' : 'no'}">${i === 0 ? '방장' : r ? '준비 완료' : '준비 중'}</span>
          <span class="ms-av">${esc((s.nick || '?').slice(0, 1))}</span>
          <span class="ms-nm">${esc(s.nick)}${isMe ? ' (나)' : ''}</span>
          <span class="ms-role">${i === 0 ? 'HOST' : 'PLAYER ' + (i + 1)}</span>
        </div>`);
      }
      box.innerHTML = cells.join('');
    }
    if ($('#mwaitTip')) {
      if (MAR.joining && !MAR.seat) $('#mwaitTip').textContent = '방에 참가하는 중…';
      else if (MAR.pending) $('#mwaitTip').textContent = '중도 참가 대기 — 이번 판을 관전하고 다음 판부터 자동으로 참가합니다.';
      else if (MAR.spec) $('#mwaitTip').textContent = '관전 중입니다 · 경기 화면에서 모든 공개 정보를 볼 수 있습니다.';
      else if (MAR.host) $('#mwaitTip').textContent = cnt < mMin() ? `${mMin()}명 이상 모이면 시작할 수 있습니다 · 지금 ${cnt}명` : (cnt < max ? '지금 인원으로 시작하거나, 더 기다릴 수 있습니다.' : '모두 모였습니다. 시작을 누르세요.');
      else $('#mwaitTip').textContent = ready[MAR.seat] ? '방장이 시작하기를 기다리는 중입니다.' : '준비를 누르면 방장이 시작할 수 있습니다.';
    }
    const rules = $('#mwaitRules');
    if (rules) rules.innerHTML = MAR.game === 'sp' ? SP_RULES_SHORT
      : MAR.game === 'ta' ? TA_RULES_SHORT
        : MAR.game === 'hs' ? HS_RULES_SHORT
          : MAR.game === 'hw' ? HW_RULES_SHORT : MA_RULES_SHORT;
    const isHost = MAR.host;
    if ($('#mBtnReady')) {
      $('#mBtnReady').hidden = isHost || MAR.spec || !MAR.seat;
      $('#mBtnReady').classList.toggle('on', !!ready[MAR.seat]);
      $('#mBtnReady').textContent = ready[MAR.seat] ? '준비 완료 · 취소' : '준비';
    }
    if ($('#mBtnStart')) {
      $('#mBtnStart').hidden = !isHost || MAR.spec;
      const can = cnt >= mMin() && seats.slice(1).filter(Boolean).every((s) => ready[s.seat]);
      $('#mBtnStart').disabled = !can;
    }
    renderChat();
  }

  const MA_RULES_SHORT = `<b>마이너스 경매</b>
    <span>-3 ~ -35 큐브 33장 중 <b>1장은 비공개로 제외</b> · 32장 경매 · 시작 칩 <b>9개</b></span>
    <span>선부터 <b>패스</b>(칩 1개) 또는 <b>가져가기</b>(현재 큐브 + 쌓인 칩 전부) — 칩이 0이면 <b>무조건 가져가기</b></span>
    <span>큐브를 가져간 사람이 <b>다음 선</b> · 연속 숫자는 <b>0에 가장 가까운 한 장만</b> 반영</span>`;

  const SP_RULES_SHORT = `<b>시드 포커</b>
    <span>1~15 카드 · 시작 칩 <b>15개</b> · <b>7라운드</b> · 3~8인</span>
    <span>각자 1장 배분 + <b>첫 시드 카드 오픈</b> → 선부터 <b>카드 받기</b>(1장 남기고 공개) 또는 <b>시드 추가</b>(최대 3장)</span>
    <span>기본 1칩 → 선부터 <b>참가/포기</b> · 먼저 참가한 사람이 칩 수를 정하면 뒤따르는 사람도 같은 수</span>
    <span>쇼다운: 마지막 베팅자부터 공개 · 낮은 손패부터 큰 시드 · <b>손패+시드</b> 최고가 승리</span>`;

  /* ---------------------------------------------------------
     마이너스 경매 — 화면
     --------------------------------------------------------- */
  function maView() {
    if (MAA.on) {
      const v = MAE.publicView(MAA.game);
      if (!v) return null;
      v.seat = 's1'; v.mode = 'ai'; v.spec = false; v.specs = 0;
      return v;
    }
    const st = MAR.pub || (MAR.host ? mHostPub() : null) || {};
    const v = st.ma;
    if (!v) return null;
    const out = Object.assign({}, v, { seat: MAR.seat, mode: 'mp', spec: MAR.spec, specs: st.specs | 0 });
    return out;
  }

  function maHandHtml(h, fresh) {
    if (!h || !h.tiles || !h.tiles.length) return '<span class="ms-hand" style="color:var(--faint);font-size:10.5px">아직 없음</span>';
    return `<span class="ms-hand">${h.tiles.map((t) => {
      const cls = h.canceled.includes(t) ? 'canc' : 'cnt';
      return `<span class="matile ${cls}${fresh && fresh.tiles.includes(t) ? ' fresh' : ''}">${t}</span>`;
    }).join('')}</span>`;
  }

  function maScoreOf(h, chips) { return (h && h.sum ? h.sum : 0) + (chips | 0); }

  function renderMa() {
    if (screen !== 'scMa') return;
    if (!MAA.on && MAR.host) MAR.pub = mHostPub();
    const v = maView();
    if (!v) return;
    const names = v.names || {};
    const seat = v.seat || 's1';
    $('#maRoom').textContent = MAA.on ? 'AI 다인전' : (MAR.room ? MAR.room.name : '마이너스 경매');
    $('#maMode').textContent = MAA.on ? `마이너스 경매 · AI ${LEVEL_NAME[MAA.level]}` : (v.spec ? '관전' : `다인전 · ${v.order.length}명`);
    const sp = $('#maSpec');
    if (sp) { sp.hidden = !((v.specs | 0) > 0); if (v.specs > 0) sp.textContent = '👀 ' + v.specs; }
    $('#maRound').textContent = v.phase === 'over' ? '경매 종료' : `경매 ${v.round} / ${v.total}`;
    const sec = $('#maSecret');
    if (sec) {
      if (v.phase === 'over' && v.over) sec.textContent = '🎴 제외 ' + (v.over.excluded || []).join(' · ');
      else sec.textContent = '🎴 제외 1장 비공개';
      sec.classList.toggle('open', v.phase === 'over');
    }

    /* 좌석 — DOM은 그대로 두고 내용만 (좌석이 움직이지 않게) */
    const box = $('#maSeats');
    const prev = MPREV.ma;
    /* 차례 알약 · 남은 경매 배지 · 방금 공개된 큐브/가져간 큐브 알림 */
    const maTurnName = v.turnSeat ? (names[v.turnSeat] || (v.turnSeat === seat ? '나' : '상대')) : '';
    mgTurnPill('maTurnPill', v.phase === 'over' ? '경매 종료'
      : v.phase === 'resolve' && v.result ? `▶ ${names[v.result.seat] || ''} 가져가기`
        : v.phase === 'auction' && maTurnName ? `▶ 현재 차례: ${maTurnName}${v.turnSeat === seat && !v.spec ? ' (나)' : ''}` : '경매 준비 중',
      v.phase === 'over' ? 'over' : (v.turnSeat === seat && !v.spec && v.phase === 'auction') ? 'mine' : 'wait');
    mgRoundLeft('ma', v.total, v.round, v.phase === 'over');
    if (v.phase === 'auction' && v.tile != null && (!prev || prev.round !== v.round || prev.tile !== v.tile)) {
      mgCardNote('ma', 'ma-reveal-' + v.round + '-' + v.tile, `🎴 공개된 큐브: ${v.tile}`,
        `${v.round}번째 경매 · 선 ${names[v.leadSeat] || ''}`, 2600);
    }
    if (v.phase === 'resolve' && v.result) {
      const mineTake = v.result.seat === seat && !v.spec;
      mgCardNote('ma', 'ma-take-' + v.round + '-' + v.result.tile + '-' + v.result.seat,
        mineTake ? `🃏 가져간 카드: ${v.result.tile}` : `🃏 ${names[v.result.seat] || ''} 가져간 카드: ${v.result.tile}`,
        `쌓인 칩 +${v.result.chip | 0}칩`, 2800);
    }
    mgCardSync('ma');
    if (box) {
      const items = v.order.map((sid) => {
        const h = (v.hands && v.hands[sid]) || null;
        const chips = (v.chips && v.chips[sid]) | 0;
        const isMe = sid === seat && !v.spec;
        const lastRes = v.result && v.result.seat === sid ? v.result : null;
        const fresh = prev && lastRes && prev.round !== v.round ? { tiles: lastRes.hand || [] } : null;
        const cls = ['maseat', sid === seat ? 'me' : '', v.turnSeat === sid ? 'turn' : '', v.leadSeat === sid ? 'lead' : '', lastRes && lastRes.newCancel ? 'cancelFlash' : ''].filter(Boolean).join(' ');
        const html = `
          <div class="ms-top">
            <span class="ms-nm">${esc(names[sid] || sid)}</span>
            ${isMe ? '<span class="ms-me-tag">나</span>' : ''}
            ${v.leadSeat === sid ? '<span class="ms-lead">👑 선</span>' : ''}
            ${v.turnSeat === sid && v.phase !== 'over' ? '<span class="ms-turn">▶ 차례</span>' : ''}
            <span class="ms-chips"><i></i>${chips}</span>
          </div>
          ${maHandHtml(h || { tiles: [], canceled: [] }, fresh)}
          <div class="ms-top">
            <span class="ms-score">점수 <b>${maScoreOf(h, chips)}</b></span>
          </div>`;
        return { seat: sid, cls, html };
      });
      mgSeatsSync(box, items);
    }
    mgRingLayout(document.getElementById('maTable'), box, seat);

    /* 중앙 — 타일 · 경매장 */
    const tileBox = $('#maTileBox');
    const freshRound = prev && prev.round !== v.round;
    if (tileBox) {
      if (v.tile != null) {
        const key = 'ma-tile-' + v.round + '-' + v.tile;
        tileBox.innerHTML = `<div class="matile-big${freshRound ? ' deal' : ''}">${flip3d(key, `<b>${v.tile}</b>`, '<b>?</b>', { fresh: freshRound, cls: 'tile3d' })}<span>MINUS</span></div>
          <span class="matile-cap">${v.round}번째 경매</span>`;
        flipRun(tileBox);
      } else if (v.phase === 'resolve' && v.result) {
        tileBox.innerHTML = `<div class="matile-big taken"><span>가져가기</span><b>${v.result.tile}</b></div>
          <span class="matile-cap">${esc(names[v.result.seat] || '')}이(가) 가져갑니다</span>`;
      } else if (v.phase === 'over') {
        tileBox.innerHTML = `<div class="matile-big" style="opacity:.5"><span>END</span><b>—</b></div><span class="matile-cap">${v.total || 32}경매 종료</span>`;
      } else {
        tileBox.innerHTML = `<div class="matile-big deal"><span>AUCTION</span><b>?</b></div><span class="matile-cap">타일을 준비합니다</span>`;
      }
    }
    const potN = $('#maPotNum');
    if (potN) {
      const before = potN.textContent;
      potN.textContent = String(v.pot | 0);
      const potBox = $('#maPotBox');
      if (before !== String(v.pot | 0) && potBox) { potBox.classList.remove('bump'); void potBox.offsetWidth; potBox.classList.add('bump'); }
    }
    if ($('#maPotStack')) $('#maPotStack').innerHTML = dpChipStackHtml(v.pot | 0);

    /* 차례 안내 */
    const tl = $('#maTurnTx');
    if (tl) {
      if (v.phase === 'over') tl.textContent = '경매가 끝났습니다 — 점수를 확인하세요';
      else if (v.phase === 'resolve') tl.textContent = `${names[v.result.seat] || ''} 가져가기 · ${v.result.tile} (칩 ${v.result.chip})`;
      else if (v.turnSeat === seat && !v.spec) tl.textContent = '▶ 내 차례 — 패스하거나 가져가세요';
      else if (v.spec) tl.textContent = `${names[v.turnSeat] || ''}님 고민 중 · 관전`;
      else tl.innerHTML = `${esc(names[v.turnSeat] || '상대')}님이 고르는 중 <span class="thinkdots"><i></i><i></i><i></i></span>`;
    }

    /* 액션 */
    const act = $('#maActions');
    if (act) {
      if (v.phase === 'over') act.innerHTML = '<div class="mawaitline">경기가 끝났습니다 · 결과를 확인하세요</div>';
      else if (v.phase === 'resolve') act.innerHTML = '<div class="mawaitline">다음 경매를 준비합니다…</div>';
      else if (v.spec) act.innerHTML = '<div class="mawaitline">관전 중입니다</div>';
      else if (!(v.turnSeat === seat)) {
        act.innerHTML = `<div class="mawaitline">${esc(names[v.turnSeat] || '상대')}님 차례 <span class="thinkdots"><i></i><i></i><i></i></span></div>`;
      } else {
        const chips = (v.chips && v.chips[seat]) | 0;
        const takeGain = v.pot;
        act.innerHTML = `
          <button class="maact pass" type="button" id="maPass" ${chips > 0 ? '' : 'disabled'}>
            패스 <small>내 칩 1개</small>
          </button>
          <button class="maact take" type="button" id="maTake">
            가져가기 <b>${v.tile}</b> <small>+${takeGain}칩</small>
          </button>`;
        const pb = $('#maPass');
        if (pb) pb.onclick = () => { sfx.tap(); mSubmitAct({ type: 'pass' }); };
        const tb = $('#maTake');
        if (tb) tb.onclick = () => { sfx.tap(); mSubmitAct({ type: 'take' }); };
        if (chips <= 0) {
          act.insertAdjacentHTML('beforeend', `<div class="mawaitline" style="width:100%;justify-content:center;color:#e6b3a6">칩이 없습니다 — <b>가져가기</b>만 할 수 있습니다</div>`);
        }
      }
    }

    /* 기록 */
    const lp = $('#maLog');
    if (lp) {
      const log = v.log || [];
      lp.innerHTML = log.length ? log.slice().reverse().slice(0, 30).map((e) => `<div class="lp-row">
        <span class="lr-r">${e.round}R</span>
        <span class="lr-mid"><span class="matile">${e.tile}</span> ${esc(names[e.seat] || e.seat)} 가져가기 <span class="dim">· 칩 ${e.chip}</span></span>
      </div>`).join('') : '<div class="lp-empty">아직 낙찰이 없습니다.</div>';
      if ($('#maNote')) $('#maNote').textContent = log.length ? `${log.length} / ${v.total} 경매` : '낙찰자 · 가격';
    }

    /* 보드 위 결과 */
    const rc = $('#maResultCard');
    if (rc) {
      if (v.phase === 'over' && v.over && !mgEndRunning()) {
        const rows = v.over.ranking;
        const mine = rows.find((r) => r.seat === seat);
        rc.hidden = false;
        rc.innerHTML = `<div class="rc-box"><span class="rc-badge">${MAA.on ? (mine ? mine.rank + '위' : '') : (mine && mine.rank === 1 ? '1위' : (mine ? mine.rank + '위' : '종료'))}</span>
          <b class="rc-score">${mine ? mine.score : '—'}점</b>
          <span class="rc-sub">제외된 큐브 ${ (v.over.excluded || []).join(', ') }</span></div>`;
      } else rc.hidden = true;
    }

    /* 칩 · 카드 연출 */
    maFxFrom(v, prev);
    MPREV.ma = { round: v.round, tile: v.tile, pot: v.pot | 0, phase: v.phase, chips: Object.assign({}, v.chips), result: v.result ? { seat: v.result.seat, tile: v.result.tile } : null };
    renderChat();
  }
  function maSeatEl(seat) { return document.querySelector(`#maSeats [data-seat="${seat}"]`); }

  function maFxFrom(v, prev) {
    if (!prev || !v) return;
    /* 패스 — 칩이 좌석에서 경매장으로 (좌석은 가만히, 칩만 이동) */
    if (prev.phase === 'auction' && v.phase === 'auction' && v.pot > prev.pot) {
      const mover = (v.order || []).find((s) => (prev.chips[s] | 0) > (v.chips[s] | 0));
      const from = mover ? maSeatEl(mover) : null;
      if (from) mgChips('#maFxLayer', from, $('#maPotBox'), Math.min(4, v.pot - prev.pot), 'c-gold');
    }
    /* 낙찰 — 큐브가 경매장에서 낙찰자 좌석으로, 칩도 함께 */
    if (v.result && prev.result == null && v.phase === 'resolve') {
      const to = maSeatEl(v.result.seat);
      if (to) setTimeout(() => {
        const tileBox = $('#maTileBox');
        if (tileBox) mgFlyCard('#maFxLayer', tileBox, to, v.result.tile, 'red');
        mgChips('#maFxLayer', $('#maPotBox'), to, Math.min(6, Math.max(2, Math.ceil(Math.sqrt((v.result.chip || 1) + 1)))), 'c-gold');
        const box = $('#maTileBox');
        if (box) box.classList.add('taken');
      }, 220);
    }
  }

  function maSfxAction(act) {
    if (!act) return;
    if (act.type === 'pass') { tone(880, 0.06, 'square', 0.02); tone(1180, 0.05, 'triangle', 0.014, null, 0.05); }
    else { tone(320, 0.16, 'sawtooth', 0.035, 180); tone(940, 0.1, 'triangle', 0.025, null, 0.08); }
  }

  /* ---- AI · 내 행동 ---- */
  function startMaAI(opts) {
    if (!ACC) return showAccountScreen();
    const o = opts || {};
    mLeave(true);
    clearMTimers();
    MAR.room = null;
    const ai = clamp(o.ai || 3, 2, 7);
    MAA.on = true; MAA.ai = ai; MAA.level = o.level || 'normal';
    MAA.recorded = false; MAA.ended = false; MPREV.ma = null;
    const seats = (o.seats && o.seats.length) ? o.seats.slice() : mgSeats(ai);
    MAA.game = MAE.createGame(seats);
    go('scMa');
    renderMa();
    if (!o.tour && PROF && !PROF.maTutoSeen) openMTuto('ma', 0, () => maKickAI());
    else maKickAI();
  }

  function maLocalAct(seat, act) {
    const g = MAA.game;
    if (!g || g.phase === 'over') return;
    if (g.phase !== 'auction' || g.turnSeat !== seat) return;
    const r = MAE.act(g, seat, act);
    if (!r.ok) { toast(r.err, true); return; }
    maSfxAction(act);
    renderMa();
    maKickAI();
  }

  function maKickAI() {
    const g = MAA.game;
    if (!g || MAA.ended || !MAA.on) return;
    renderMa();
    if (g.over) return finishMaAI();
    clearMTimers();
    if (g.phase === 'resolve') {
      const wait = Math.max(500, (g.nextAt || 0) - Date.now());
      MAA.timer = setTimeout(() => {
        if (!MAA.on || !MAA.game) return;
        MAE.nextRound(MAA.game);
        if (MAA.game.phase === 'over') finishMaAI();
        else maKickAI();
      }, wait);
      return;
    }
    if (g.phase === 'auction' && g.turnSeat !== 's1') {
      const seat = g.turnSeat;
      const delay = 380 + Math.round(Math.random() * 320);
      MAA.timer = setTimeout(() => {
        if (!MAA.on || !MAA.game || MAA.game.phase !== 'auction' || MAA.game.turnSeat !== seat) return;
        const a = MAE.aiAct(MAA.game, seat, MAA.level);
        if (!a) return;
        const r = MAE.act(MAA.game, seat, a);
        if (r.ok) maSfxAction(a);
        renderMa();
        maKickAI();
      }, delay);
    }
  }

  function finishMaAI() {
    const g = MAA.game;
    if (!g || !g.over || MAA.ended) return;
    MAA.ended = true;
    renderMa();
    if (!MAA.recorded) { MAA.recorded = true; mRecordMine(); }
    sfx.over();
    if (TOUR.on && TOUR.phase === 'main') { mgEndSequence('ma', maView(), 's1', () => tourMainDone('ma', maView())); return; }
    mgEndSequence('ma', maView(), 's1', mShowResult);
  }

  /* ---------------------------------------------------------
     시드 포커 — 화면
     --------------------------------------------------------- */
  function spView() {
    if (SPA.on) {
      const g = SPA.game;
      const v = SPE.publicView(g);
      if (!v) return null;
      v.seat = 's1'; v.mode = 'ai'; v.spec = false; v.specs = 0;
      v.myHand = g.hands.s1;
      v.myPending = g.pending && g.pending.seat === 's1' ? { card: g.pending.card, from: g.pending.from } : null;
      return v;
    }
    const st = MAR.pub || (MAR.host ? mHostPub() : null) || {};
    const v = st.sp;
    if (!v) return null;
    const mine = MAR.seat;
    const g = MAR.host && MAR.auth ? MAR.auth.g : null;
    const pend = g && g.pending && g.pending.seat === mine ? { card: g.pending.card, from: g.pending.from } : (MAR.myPending || null);
    return Object.assign({}, v, {
      seat: mine, mode: 'mp', spec: MAR.spec, specs: st.specs | 0,
      myHand: MAR.host && g ? g.hands[mine] : MAR.myHand,
      myPending: pend,
    });
  }

  function spCardHtml(value, opts) {
    const o = opts || {};
    if (value == null) return `<span class="spc back${o.cls ? ' ' + o.cls : ''}"><i>?</i></span>`;
    return `<span class="spc up${o.cls ? ' ' + o.cls : ''}"><i>${value}</i></span>`;
  }

  function spSeedHtml(seeds, firstSeed) {
    const out = [];
    for (let i = 0; i < 3; i++) {
      const s = (seeds || [])[i];
      out.push(s == null
        ? '<div class="spseed empty"><b>—</b><span>EMPTY</span></div>'
        : `<div class="spseed deal${i === 0 && s === firstSeed ? ' first' : ''}"><b>${s}</b><span>SEED ${i + 1}</span></div>`);
    }
    return out.join('');
  }

  function renderSp() {
    if (screen !== 'scSp') return;
    if (!SPA.on && MAR.host) MAR.pub = mHostPub();
    const v = spView();
    if (!v) return;
    const names = v.names || {};
    const seat = v.seat || 's1';
    const me = seat && !v.spec ? seat : null;
    const prev = MPREV.sp;
    const bet = v.bet || {};
    const reveal = v.phase === 'showdown' || v.phase === 'over';
    const res = v.results || null;
    const myHand = v.myHand;

    $('#spRoom').textContent = SPA.on ? 'AI 다인전' : (MAR.room ? MAR.room.name : '시드 포커');
    $('#spMode').textContent = SPA.on ? `시드 포커 · AI ${LEVEL_NAME[SPA.level]}` : (v.spec ? '관전' : `다인전 · ${v.order.length}명`);
    const sp = $('#spSpec');
    if (sp) { sp.hidden = !((v.specs | 0) > 0); if (v.specs > 0) sp.textContent = '👀 ' + v.specs; }
    $('#spRound').textContent = v.phase === 'over' ? '경기 종료' : `라운드 ${v.round} / ${v.totalRounds}`;
    if ($('#spDeck')) $('#spDeck').textContent = `덱 ${v.deckLeft == null ? 0 : v.deckLeft}장`;

    /* 차례 알약 · 남은 라운드 배지 */
    const spActorSeat = v.phase === 'decide' ? (v.pendingSeat || v.decideActor) : v.phase === 'bet' ? v.betActor : null;
    const spActorName = spActorSeat ? (names[spActorSeat] || spActorSeat) : '';
    mgTurnPill('spTurnPill', v.phase === 'over' ? '경기 종료'
      : v.phase === 'showdown' ? '쇼다운 공개'
        : v.phase === 'decide' ? (v.pendingSeat ? `▶ 현재 차례: ${spActorName}${v.pendingSeat === seat && !v.spec ? ' (나)' : ''} · 카드 선택` : `▶ 현재 차례: ${spActorName}${spActorSeat === seat && !v.spec ? ' (나)' : ''}`)
          : v.phase === 'bet' ? `▶ 현재 차례: ${spActorName}${spActorSeat === seat && !v.spec ? ' (나)' : ''}` : '카드 나누는 중',
      v.phase === 'over' ? 'over' : (spActorSeat === seat && !v.spec ? 'mine' : 'wait'));
    mgRoundLeft('sp', v.totalRounds, v.round, v.phase === 'over');

    /* 좌석 — DOM은 그대로 두고 내용만 (좌석이 움직이지 않게) */
    const box = $('#spSeats');
    if (box) {
      const items = v.order.map((sid) => {
        const isMe = sid === seat && !v.spec;
        const chips = (v.stacks && v.stacks[sid]) | 0;
        const out = v.sitOut.indexOf(sid) >= 0;
        const joined = !!(bet.joined && bet.joined[sid]);
        const folded = !!(bet.folded && bet.folded[sid]);
        const win = res && res.winner === sid;
        const hand = v.hands[sid];
        const shown = reveal && v.reveal[sid];
        let tag = '';
        if (out) tag = '<span class="ss-tag fold">이번 라운드 제외</span>';
        else if (win) tag = '<span class="ss-tag win">승리</span>';
        else if (folded && v.phase === 'bet') tag = '<span class="ss-tag fold">포기</span>';
        else if (joined) tag = `<span class="ss-tag call">참가 ${bet.paid && bet.paid[sid] ? bet.paid[sid] : ''}칩</span>`;
        else if (v.phase === 'decide' && v.decided && v.decided[sid]) tag = '<span class="ss-tag">결정 완료</span>';
        else if (v.phase === 'decide' && v.pendingSeat === sid) tag = '<span class="ss-tag call">카드 고르는 중</span>';
        /* 내 좌석에는 내 패를 앞면으로 크게 */
        const cardHtml = isMe && myHand != null
          ? `<span class="ss-handcard">${myHand}</span>`
          : (shown ? spCardHtml(hand) : (out ? '<span class="spc none">—</span>' : '<span class="spc back"><i>?</i></span>'));
        const spTurnHere = !v.spec && (v.decideActor === sid || v.betActor === sid || v.pendingSeat === sid) && v.phase !== 'over';
        const cls = ['spseat', isMe ? 'me' : '', spTurnHere ? 'turn' : '', folded ? 'fold' : '', win ? 'win' : '', out ? 'out' : ''].filter(Boolean).join(' ');
        const html = `
            <div class="ss-top"><span class="ss-nm">${esc(names[sid] || sid)}</span>${isMe ? '<span class="ms-me-tag">나</span>' : ''}
              ${v.leadSeat === sid ? '<span class="ms-lead">👑 선</span>' : ''}
              ${spTurnHere ? '<span class="ss-turn">▶ 차례</span>' : ''}
              <span class="ss-stack"><i class="chip-dot"></i>${chips}</span></div>
            <div class="ss-sub">${cardHtml}${tag}</div>`;
        return { seat: sid, cls, html };
      });
      mgSeatsSync(box, items);
    }
    mgRingLayout(document.getElementById('spTable'), box, seat);

    /* 시드 · 오픈 카드 · 팟 */
    if ($('#spSeeds')) {
      const sigSeeds = (v.seeds || []).join(',') + '|' + (v.firstSeed == null ? '' : v.firstSeed);
      if ($('#spSeeds').dataset.sig !== sigSeeds) {
        $('#spSeeds').dataset.sig = sigSeeds;
        $('#spSeeds').innerHTML = spSeedHtml(v.seeds, v.firstSeed);
        $('#spSeeds').classList.add('drop');
      }
    }
    const openBox = $('#spOpen');
    if (openBox) {
      const sigOpen = (v.opened || []).map((x) => x.seat + ':' + x.card).join(',') + '|' + (v.seedToss || []).join(',');
      if (openBox.dataset.sig !== sigOpen) {
        openBox.dataset.sig = sigOpen;
        const opened = (v.opened || []).map((x) => `<span class="spopen-c">${x.card}</span>`).join('');
        const tossed = (v.seedToss || []).map((c) => `<span class="spopen-c toss">${c}</span>`).join('');
        openBox.innerHTML = (opened || tossed)
          ? `<span class="spopen-lab">공개된 카드</span>${opened}${tossed}`
          : '<span class="spopen-lab dim">카드 받기로 버린 카드가 여기에 공개됩니다</span>';
      }
    }
    if ($('#spPotNum')) {
      const before = $('#spPotNum').textContent;
      $('#spPotNum').textContent = String(v.pot | 0);
      if (before !== String(v.pot | 0)) { const b = $('#spPotBox'); b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump'); }
    }
    if ($('#spPotStack')) $('#spPotStack').innerHTML = dpChipStackHtml(v.pot | 0);

    /* 내 패 도크 — 6시 내 좌석 아래 (내 몸 쪽) · 카드 받기 뒤에는 두 장을 나란히 */
    const dock = $('#spDock');
    if (dock) {
      if (!me) { dock.hidden = true; dock.innerHTML = ''; dock.dataset.sig = ''; }
      else {
        dock.hidden = false;
        const chips = (v.stacks && v.stacks[me]) | 0;
        const pend = v.myPending;
        const sig = [pend ? 'p:' + pend.card + '/' + pend.from : 'h:' + (myHand == null ? '-' : myHand), chips].join('|');
        if (dock.dataset.sig !== sig) {
          dock.dataset.sig = sig;
          if (pend) {
            dock.innerHTML = `<div class="spdock-in pick">
              <span class="sd-lab"><b>카드 선택</b><span>남길 카드를 누르세요</span></span>
              <div class="sd-cards">
                <button class="sd-card new" type="button" id="spPickNew" data-keep="new"><b>${pend.card}</b><em>받은 카드</em><span class="sd-pick">이 카드 남기기</span></button>
                <button class="sd-card old" type="button" id="spPickOld" data-keep="old"><b>${pend.from}</b><em>기존 카드</em><span class="sd-pick">이 카드 남기기</span></button>
              </div>
              <div class="sd-side">
                <span class="sd-chips"><i class="chip-dot"></i>${chips}칩</span>
                <span class="sd-note">고르지 않은 카드는 테이블에 공개됩니다</span>
              </div>
            </div>`;
            if ($('#spPickNew')) $('#spPickNew').onclick = () => { sfx.tap(); mSubmitAct({ type: 'keepNew' }); };
            if ($('#spPickOld')) $('#spPickOld').onclick = () => { sfx.tap(); mSubmitAct({ type: 'keepOld' }); };
          } else {
            dock.innerHTML = `<div class="spdock-in">
              <span class="sd-lab"><b>내 패</b><span>나만 보입니다</span></span>
              <div class="sd-cards">
                <span class="sd-card${myHand == null ? ' back' : ''}">${myHand == null ? '<b>?</b><em>WAIT</em>' : `<b>${myHand}</b><em>MY HAND</em>`}</span>
              </div>
              <div class="sd-side">
                <span class="sd-chips"><i class="chip-dot"></i>${chips}칩</span>
                <span class="sd-note">카드 받기로 바꿀 때도 이 패가 남습니다</span>
              </div>
            </div>`;
          }
        }
      }
    }

    /* 차례 안내 */
    const tl = $('#spTurnTx');
    if (tl) {
      let tx = '';
        if (v.phase === 'over') tx = '경기가 끝났습니다';
        else if (v.phase === 'showdown') tx = res && res.void ? '아무도 참가하지 않았습니다 — 팟은 다음 라운드로' : '쇼다운 — 마지막 베팅자부터 카드를 공개합니다';
        else if (v.phase === 'decide') {
          if (v.pendingSeat === seat && !v.spec) tx = '받은 카드와 기존 카드 중 하나를 고르세요 · 나머지는 테이블에 공개됩니다';
          else if (v.decideActor === seat && !v.spec) tx = '내 차례 — 카드를 받거나 시드를 추가하세요';
          else tx = `${esc(names[v.decideActor] || '')}님이 고르는 중`;
        } else if (v.phase === 'bet') {
          if (v.betActor === seat && !v.spec) tx = bet.stake ? `참가하려면 ${bet.stake}칩 · 아니면 포기` : '참가하면 이번 라운드 베팅 칩 수를 정합니다';
          else tx = `${esc(names[v.betActor] || '')}님이 고르는 중`;
        }
        tl.textContent = tx;
    }

    /* 액션 */
    const act = $('#spActions');
    if (act) {
      const inGame = !v.spec && me;
      const folded = !!(bet.folded && bet.folded[me]);
      const key = [v.phase, v.actor, v.decideActor, v.pendingSeat, bet.stake, bet.joinedCount, v.round, v.spec ? 1 : 0].join('|');
      if (act.dataset.sig !== key) {
        act.dataset.sig = key;
        let html = '';
        if (v.phase === 'over') html = '<div class="mawaitline">경기가 끝났습니다</div>';
        else if (v.phase === 'showdown') html = '<div class="mawaitline">시드 매칭 결과를 확인하세요</div>';
        else if (!inGame) html = '<div class="mawaitline">관전 중입니다</div>';
        else if (v.phase === 'decide') {
          if (v.pendingSeat === me) {
            html = `<div class="mawaitline">받은 카드 <b>${v.myPending ? v.myPending.card : '?'}</b> · 기존 카드 <b>${v.myPending ? v.myPending.from : '?'}</b> — <b>내 패</b>에서 남길 카드를 누르세요</div>`;
          } else if (v.decideActor === me) {
            html = `<button class="maact take" type="button" id="spDrawGo">🃏 카드 받기 <small>비교 후 1장 선택</small></button>
              <button class="maact pass" type="button" id="spSeedGo">🌱 시드 추가 <small>최대 3장</small></button>`;
          } else html = `<div class="mawaitline">${esc(names[v.decideActor] || '')}님이 고르는 중 <span class="thinkdots"><i></i><i></i><i></i></span></div>`;
        } else if (v.phase === 'bet') {
          const myChips = (v.stacks && v.stacks[me]) | 0;
          if (folded) html = '<div class="mawaitline">포기했습니다 — 이번 라운드 결과를 기다립니다</div>';
          else if (v.betActor !== me) html = `<div class="mawaitline">${esc(names[v.betActor] || '')}님이 고르는 중 <span class="thinkdots"><i></i><i></i><i></i></span></div>`;
          else if (!bet.stake) {
            html = `<div class="spbetamount"><span>베팅할 칩 수 <i>(보유 ${myChips})</i></span>
                <div class="spbetbtns">${[1, 2, 3, 5].filter((n) => n <= myChips).map((n) => `<button type="button" class="maact" data-amt="${n}">${n}칩</button>`).join('')}</div>
              </div>
              <button class="maact pass" type="button" id="spFold">포기</button>`;
          } else {
            const can = myChips >= bet.stake;
            html = `<button class="maact pass" type="button" id="spFold">포기</button>
              <button class="maact take" type="button" id="spJoin" ${can ? '' : 'disabled'}>참가 <b>${bet.stake}칩</b></button>
              ${can ? '' : '<div class="mawaitline" style="width:100%;justify-content:center;color:#e6b3a6">칩이 모자라 참가할 수 없습니다</div>'}`;
          }
        }
        act.innerHTML = html;
        if ($('#spDrawGo')) $('#spDrawGo').onclick = () => { sfx.tap(); mSubmitAct({ type: 'draw' }); };
        if ($('#spSeedGo')) $('#spSeedGo').onclick = () => { sfx.tap(); mSubmitAct({ type: 'seed' }); };
        if ($('#spKeepNew')) $('#spKeepNew').onclick = () => { sfx.tap(); mSubmitAct({ type: 'keepNew' }); };
        if ($('#spKeepOld')) $('#spKeepOld').onclick = () => { sfx.tap(); mSubmitAct({ type: 'keepOld' }); };
        if ($('#spFold')) $('#spFold').onclick = () => { sfx.tap(); mSubmitAct({ type: 'fold' }); };
        if ($('#spJoin')) $('#spJoin').onclick = () => { sfx.tap(); mSubmitAct({ type: 'join' }); };
        $$('#spActions [data-amt]').forEach((b) => {
          b.onclick = () => { sfx.tap(); mSubmitAct({ type: 'join', amount: Number(b.dataset.amt) }); };
        });
      }
    }

    /* 쇼다운 매칭 표 */
    const center = $('#spSeeds');
    const oldMatch = document.getElementById('spMatch');
    if (res && reveal) {
      const html = spMatchHtml(v);
      if (oldMatch) oldMatch.outerHTML = html;
      else if (center && center.parentNode) center.parentNode.insertAdjacentHTML('beforeend', html);
    } else if (oldMatch) oldMatch.remove();

    /* 결과 카드 */
    const rc = $('#spResultCard');
    if (rc) {
      if (v.phase === 'over' && v.over && !mgEndRunning()) {
        const mine = (v.over.ranking || []).find((r) => r.seat === seat);
        rc.hidden = false;
        rc.innerHTML = `<div class="rc-box"><span class="rc-badge">${mine ? mine.rank + '위' : ''}</span>
          <b class="rc-score">${mine ? mine.stack : '—'}칩</b>
          <span class="rc-sub">${v.round}라운드</span></div>`;
      } else rc.hidden = true;
    }
    /* 기록 */
    const lp = $('#spLog');
    if (lp) {
      const log = (v.log || []).filter((e) => e.type !== 'round').slice().reverse().slice(0, 26);
      const sig = `l${log.length}:${v.phase}`;
      if (lp.dataset.sig !== sig) {
        lp.dataset.sig = sig;
        lp.innerHTML = log.length ? log.map((e) => {
          if (e.type === 'round') return '';
          if (e.type === 'seed') {
            return `<div class="lp-row"><span class="lr-r">${e.round}R</span>
              <span class="lr-mid">${esc(names[e.seat] || e.seat)} 시드 <b>${e.card}</b>${e.placed ? '' : ' <span class="dim">· 버려짐</span>'}${e.tossed != null && e.placed ? ` <span class="dim">· ${e.tossed} 교체</span>` : ''}</span></div>`;
          }
          if (e.type === 'draw') {
            return `<div class="lp-row"><span class="lr-r">${e.round}R</span><span class="lr-mid">${esc(names[e.seat] || e.seat)} 카드 <b>${e.kept}</b> 선택 <span class="dim">· ${e.tossed} 공개</span></span></div>`;
          }
          if (e.type === 'showdown') {
            if (e.void) return `<div class="lp-row"><span class="lr-r">${e.round}R</span><span class="lr-mid">아무도 참가하지 않음 · 팟 이월</span></div>`;
            const w = esc(names[e.winner] || '');
            return `<div class="lp-row"><span class="lr-r">${e.round}R</span><span class="lr-mid"><b>쇼다운</b> · ${w} 팟 ${e.pot}</span><span class="lr-res win">획득</span></div>`;
          }
          if (e.type === 'join') {
            return `<div class="lp-row"><span class="lr-r">${e.round}R</span><span class="lr-mid">${esc(names[e.seat] || e.seat)} 참가 <b>${e.amount}</b>칩</span></div>`;
          }
          if (e.type === 'fold') {
            return `<div class="lp-row"><span class="lr-r">${e.round}R</span><span class="lr-mid">${esc(names[e.seat] || e.seat)} 포기</span></div>`;
          }
          return '';
        }).join('') : '<div class="lp-empty">아직 진행된 라운드가 없습니다.</div>';
        if ($('#spNote')) $('#spNote').textContent = log.length ? `${log.length}개 기록` : '결정 · 베팅 · 결과';
      }
    }
    /* 받은 카드 · 선택 · 시드 알림 */
    const spLogs = v.log || [];
    const lastDraw = spLogs.length ? spLogs.slice().reverse().find((e) => e.type === 'draw') : null;
    const lastSeed = spLogs.length ? spLogs.slice().reverse().find((e) => e.type === 'seed') : null;
    const pendKey = v.myPending ? ('sp-pend-' + v.round + '-' + v.myPending.card + '-' + v.myPending.from) : '';
    const drawKey = lastDraw ? ('sp-draw-' + lastDraw.round + '-' + lastDraw.seat + '-' + lastDraw.kept + '-' + lastDraw.tossed) : '';
    const seedKey = lastSeed ? ('sp-seed-' + lastSeed.round + '-' + lastSeed.seat + '-' + lastSeed.card + '-' + (lastSeed.placed ? 1 : 0)) : '';
    const handKey = (me && myHand != null) ? ('sp-hand-' + v.round + '-' + myHand) : '';
    if (pendKey && (!prev || prev.pendKey !== pendKey)) {
      mgCardNote('sp', pendKey, `🃏 받은 카드: ${v.myPending.card}`, `기존 카드 ${v.myPending.from}와 비교해 하나를 남기세요`);
    } else if (me && handKey && (!prev || prev.round !== v.round || prev.handKey !== handKey)) {
      mgCardNote('sp', handKey, `🃏 받은 카드: ${myHand}`, '내 손패 · 나만 봅니다', 2600);
    } else if (drawKey && (!prev || prev.drawKey !== drawKey)) {
      const who = lastDraw.seat === seat && !v.spec ? '선택한 카드' : `${names[lastDraw.seat] || lastDraw.seat} 선택한 카드`;
      mgCardNote('sp', drawKey, `🃏 ${who}: ${lastDraw.kept}`, `${lastDraw.tossed} 카드는 테이블에 공개`);
    } else if (seedKey && (!prev || prev.seedKey !== seedKey)) {
      const who = lastSeed.seat === seat && !v.spec ? '내 시드 카드' : `${names[lastSeed.seat] || lastSeed.seat} 시드 카드`;
      mgCardNote('sp', seedKey, `🌱 ${who}: ${lastSeed.card}`, lastSeed.placed ? '시드에 추가' : '최소 시드보다 낮아 버려짐');
    }
    mgCardSync('sp');
    spFxFrom(v, prev);
    MPREV.sp = {
      round: v.round, phase: v.phase, pot: v.pot | 0,
      seeds: (v.seeds || []).join(','), opened: (v.opened || []).length,
      pend: !!(v.myPending), pendKey, drawKey, seedKey, handKey,
      chips: Object.assign({}, v.stacks),
    };
    renderChat();
  }

  function spMatchHtml(v) {
    const r = v.results;
    if (!r) return '';
    const names = v.names || {};
    if (r.void) {
      return `<div class="spmatch" id="spMatch">
        <div class="spmatch-head"><span>이번 라운드</span><b>참가자 없음</b></div>
        <div class="spmatch-row"><span class="mr-nm">팟 ${r.pot | 0}칩은 다음 라운드로 이월됩니다</span></div>
      </div>`;
    }
    const rows = (r.rows || []).map((row) => `<div class="spmatch-row ${row.total === r.best ? 'top' : ''}">
      <span class="mr-nm">${esc(names[row.seat] || row.seat)}</span>
      <span class="mr-card">${row.hand}</span>
      <span class="mr-arrow">＋</span>
      <span class="mr-seed ${row.seed == null ? 'none' : ''}">${row.seed == null ? '0' : row.seed}</span>
      <span class="mr-total">${row.total}</span>
    </div>`).join('');
    const order = (r.revealOrder || []).map((s, i) => `${i + 1}. ${esc(names[s] || s)}`).join(' · ');
    return `<div class="spmatch" id="spMatch">
      <div class="spmatch-head"><span>낮은 손패부터 큰 시드</span><b>최고 ${r.best}</b></div>
      ${rows}
      <div class="spmatch-head" style="border-top:1px solid var(--hair);padding-top:6px">
        <span>${r.winner ? '팟 획득' : '무승부'}</span><b>${r.winner ? esc(names[r.winner] || r.winner) + ' · ' + (r.pot | 0) + '칩' : '—'}</b>
      </div>
      <div class="spmatch-open"><span>오픈 순서</span><em>${order}</em></div>
    </div>`;
  }

  function spSfxAction(a) {
    if (!a) return;
    if (a.type === 'fold') tone(320, 0.14, 'sine', 0.03, 190);
    else if (a.type === 'join' || a.type === 'call' || a.type === 'bet') { tone(1040, 0.05, 'square', 0.02); tone(1560, 0.04, 'triangle', 0.012, null, 0.04); }
    else if (a.type === 'seed' || a.type === 'draw' || a.type === 'keepNew' || a.type === 'keepOld') { tone(560, 0.08, 'triangle', 0.03, 700); }
    else sfx.tap();
  }

  function spSeatEl(seat) { return document.querySelector(`#spSeats [data-seat="${seat}"]`); }

  function spFxFrom(v, prev) {
    if (!prev || !v) return;
    /* 카드 받기 — 덱에서 내 패로 카드가 날아온다 */
    if (v.myPending && !prev.pend) {
      const deck = $('#spDeck');
      const dockCard = document.querySelector('#spDock .sd-card.new') || document.querySelector('#spDock .sd-card');
      if (deck && dockCard) mgFlyCard('#spFxLayer', deck, dockCard, v.myPending.card, 'green');
      sfx.flip();
    }
    /* 결정 — 시드가 늘면 카드가 중앙으로 */
    if (prev.seeds !== (v.seeds || []).join(',')) {
      const box = $('#spSeeds');
      if (box) { box.classList.remove('drop'); void box.offsetWidth; box.classList.add('drop'); }
      sfx.flip();
    }
    /* 베팅 칩 — 좌석에서 팟으로 */
    const chipsNow = v.bet && v.bet.paid ? v.bet.paid : {};
    if (prev.chips && v.pot > prev.pot) {
      const mover = (v.order || []).find((s) => (prev.chips[s] | 0) > ((v.stacks[s] | 0)));
      const from = mover ? spSeatEl(mover) : null;
      if (from) mgChips('#spFxLayer', from, $('#spPotBox'), 2, 'c-gold');
    }
    /* 쇼다운 — 팟이 승자에게 */
    if (v.phase === 'showdown' && prev.phase !== 'showdown' && v.results && v.results.winner) {
      const to = spSeatEl(v.results.winner);
      if (to) setTimeout(() => mgChips('#spFxLayer', $('#spPotBox'), to, 4, 'c-gold'), 320);
      sfx.flip();
    }  }

  function startSpAI(opts) {
    if (!ACC) return showAccountScreen();
    const o = opts || {};
    mLeave(true);
    clearMTimers();
    MAR.room = null;
    const ai = clamp(o.ai || 3, 2, 7);
    SPA.on = true; SPA.ai = ai; SPA.level = o.level || 'normal';
    SPA.recorded = false; SPA.ended = false; MPREV.sp = null;
    const seats = (o.seats && o.seats.length) ? o.seats.slice() : mgSeats(ai);
    SPA.game = SPE.createGame(seats);
    go('scSp');
    renderSp();
    if (!o.tour && PROF && !PROF.spTutoSeen) openMTuto('sp', 0, () => spKickAI());
    else spKickAI();
  }

  function spLocalAct(seat, act) {
    const g = SPA.game;
    if (!g) return;
    let r = null;
    if (g.phase === 'decide') {
      if (g.pending ? g.pending.seat !== seat : g.actor !== seat) return;
      r = SPE.decide(g, seat, act);
    } else if (g.phase === 'bet') r = SPE.betAct(g, seat, act);
    if (!r) return;
    if (!r.ok) { toast(r.err, true); return; }
    spSfxAction(act);
    renderSp();
    spKickAI();
  }

  function spKickAI() {
    const g = SPA.game;
    if (!g || SPA.ended || !SPA.on) return;
    renderSp();
    if (g.over) return finishSpAI();
    clearMTimers();
    if (g.phase === 'showdown') {
      const wait = Math.max(700, (g.nextAt || 0) - Date.now());
      SPA.timer = setTimeout(() => {
        if (!SPA.on || !SPA.game) return;
        SPE.nextRound(SPA.game);
        if (SPA.game.phase === 'over') finishSpAI();
        else spKickAI();
      }, wait);
      return;
    }
    if (g.phase === 'decide') {
      const who = g.pending ? g.pending.seat : g.actor;
      if (!who) return;
      /* 내가 고르는 중(pending s1)에는 AI가 대신 누르지 않는다 — 선택 대기 (a35) */
      if (who === 's1') return;
      SPA.timer = setTimeout(() => {
        if (!SPA.on || !SPA.game) return;
        const gg = SPA.game;
        if (gg.phase !== 'decide') return;
        const a = (gg.pending && gg.pending.seat === who) ? SPE.aiKeep(gg, who, SPA.level) : (gg.actor === who ? SPE.aiDecide(gg, who, SPA.level) : null);
        if (a) { const r = SPE.decide(gg, who, a); if (r.ok) spSfxAction(a); else { const fb = SPE.aiKeep(gg, who, SPA.level); if (fb) SPE.decide(gg, who, fb); } }
        renderSp();
        spKickAI();
      }, 560 + Math.round(Math.random() * 420));
      return;
    }
    if (g.phase === 'bet') {
      const seat = g.bet && g.bet.actor;
      if (!seat || seat === 's1') return;
      SPA.timer = setTimeout(() => {
        if (!SPA.on || !SPA.game || SPA.game.phase !== 'bet' || SPA.game.bet.actor !== seat) return;
        const a = SPE.aiBet(SPA.game, seat, SPA.level);
        if (a) {
          const r = SPE.betAct(SPA.game, seat, a);
          if (!r.ok) { const fb = SPE.autoBet(SPA.game, seat); if (fb) SPE.betAct(SPA.game, seat, fb); }
          else spSfxAction(a);
        }
        renderSp();
        spKickAI();
      }, 640 + Math.round(Math.random() * 380));
    }
  }

  function finishSpAI() {
    const g = SPA.game;
    if (!g || !g.over || SPA.ended) return;
    SPA.ended = true;
    renderSp();
    if (!SPA.recorded) { SPA.recorded = true; mRecordMine(); }
    sfx.over();
    if (TOUR.on && TOUR.phase === 'main') { mgEndSequence('sp', spView(), 's1', () => tourMainDone('sp', spView())); return; }
    mgEndSequence('sp', spView(), 's1', mShowResult);
  }

  /* =========================================================
     다인전 (a32) — 〈히든 워드〉
     · 각자 30초 안에 2글자 이상 한글 명사로 히든 워드를 정한다
     · 힌트마다 유사도 %가 공개되고 95% 이상이면 즉시 종료
     ========================================================= */
  const HWE = window.HW;
  const HWA = {
    on: false, game: null, level: 'normal', ai: 3, recorded: false, ended: false,
    timer: null, myWord: '', stageKey: '', hintAt: 0, guessAt: {}, extraOpen: false, sig: '', actSig: '',
  };

  const HW_RULES_SHORT = `<b>히든 워드</b>
    <span>3~8인 · <b>2라운드</b> · 라운드마다 선부터 한 번씩 출제자</span>
    <span>각자 <b>30초</b> 안에 2글자 이상 한글 명사로 히든 워드를 정합니다</span>
    <span>출제자는 <b>95% 이상 힌트 1개</b> 또는 <b>95% 미만 힌트 5개</b>까지 내고, 그제서야 정답 유추</span>
    <span>못 맞히면 <b>출제자 +1점</b> · 같은 출제자가 반복 · 한 차례 3점이면 다음 사람</span>`;

  const HW_TUTO = [
    {
      h: '히든 워드를 직접 정한다',
      body: `<div class="tuto-hero"><span class="sp-handcard big">사과</span><span style="font-size:18px;color:var(--dim)">?</span>
        <span class="rv-tile" style="width:44px;background:rgba(216,182,120,.14);border:1px solid rgba(216,182,120,.3);color:#f4e3c0">30초</span></div>
        <h3>내 단어는 내가 정한다</h3>
        <p>라운드가 시작되면 <b>30초</b> 안에 <b>2글자 이상 한글 명사</b>를 직접 적어 히든 워드로 정합니다.<br>
        '줄', '자' 같은 <b>1글자</b>나 자모·숫자·특수문자는 쓸 수 없습니다. 시간이 지나면 후보 풀에서 자동으로 정해집니다.</p>`,
    },
    {
      h: '힌트와 유사도',
      body: `<div class="tuto-hero"><span class="matile">과일 92.5%</span><span class="matile">빨강 74.0%</span><span class="matile canc">자동차 4.0%</span></div>
        <h3>힌트는 95% 또는 5개까지</h3>
        <p>출제자는 <b>유사도 95% 이상 힌트 1개</b>가 나올 때까지, 또는 <b>95% 미만 힌트 5개</b>를 낼 때까지 계속 힌트를 냅니다.<br>
        힌트마다 히든 워드와의 <b>유사도(%)</b>가 공개됩니다.</p>`,
    },
    {
      h: '정답 유추',
      body: `<div class="tuto-hero"><span class="matile">정답 ?</span><span style="color:var(--dim)">→</span><span class="matile cnt">사과</span></div>
        <h3>95% 힌트나 5개가 차면 그제서야</h3>
        <p>힌트가 열리면 출제자를 뺀 플레이어가 제한시간 안에 정답을 적습니다. 모두 적으면 <b>동시에 공개</b>됩니다.<br>
        </p>`,
    },
    {
      h: '승점 — 맞히면 나, 못 맞히면 출제자',
      body: `<div class="tuto-hero"><span class="matile cnt">정답자 +1</span><span class="matile">출제자 +1</span><span class="matile">3점 교대</span></div>
        <h3>누가 점수를 가져가나</h3>
        <p>맞힌 사람은 <b>각 +1점</b>을 받고 <b>출제자가 다음 사람</b>으로 넘어갑니다.<br>
        아무도 못 맞히면 <b>출제자가 +1점</b>을 받고 <b>같은 출제자가</b> 다시 새 힌트를 냅니다. 한 차례에 <b>3점</b>을 모으면 그때 다음 사람으로 넘어갑니다.</p>`,
    },
    {
      h: '2라운드',
      body: `<div class="tuto-hero"><span class="matile">1R</span><span style="color:var(--dim)">→</span><span class="matile">2R</span><span class="matile cnt">순위</span></div>
        <h3>두 바퀴를 돌면 끝</h3>
        <p>2라운드 동안 라운드마다 선부터 한 번씩 출제자를 맡습니다. 모든 라운드가 끝나면 <b>승점</b>으로 순위를 정합니다.</p>`,
    },
  ];

  const HW_GUIDE_HTML = `
    <div class="tuto-hero"><span class="sp-handcard big">?</span><span class="hw-mini-hint" style="position:static">사과</span>
      <span class="matile cnt" style="width:auto;padding:0 10px">92%</span></div>
    <h3>히든 워드 한눈에</h3>
    <ul class="tuto-list">
      <li><i>1</i><span><b>인원 · 라운드</b> — 3~8인, <b>2라운드</b>. 매 라운드 선부터 한 번씩 <b>출제자</b>가 됩니다(추첨 순서).</span></li>
      <li><i>2</i><span><b>단어 정하기</b> — 라운드 시작 뒤 <b>30초</b> 안에 <b>2글자 이상 완성형 한글 명사</b>를 직접 적습니다. 1글자·자모·숫자·특수문자는 거부되고, 시간이 지나면 후보 풀에서 자동 지정됩니다.</span></li>
      <li><i>3</i><span><b>힌트 제시</b> — 출제자는 <b>95% 이상 힌트 1개</b>가 나올 때까지, 또는 <b>95% 미만 힌트 5개</b>를 낼 때까지 계속 힌트를 냅니다(최대 5개). 힌트마다 <b>유사도 %</b>가 즉시 공개됩니다.</span></li>
      <li><i>4</i><span><b>정답 유추 시작</b> — 95% 힌트가 나오거나 5개가 다 차면 그제서야 정답 유추가 열립니다. 그전에는 아무도 정답을 적을 수 없습니다.</span></li>
      <li><i>5</i><span><b>정답 유추</b> — 출제자를 뺀 모두가 제한시간 안에 정답을 적고 <b>동시 공개</b>.</span></li>
      <li><i>6</i><span><b>승점</b> — 맞힌 사람 <b>각 +1점</b>, 출제자는 다음 사람. 아무도 못 맞히면 <b>출제자 +1점</b>을 받고 <b>같은 출제자</b>가 다시 새 힌트를 냅니다. 한 차례에 <b>3점</b>을 모으면 교대.</span></li>
      <li><i>7</i><span><b>2라운드</b> — 라운드마다 선부터 한 번씩 출제자를 맡고, 2라운드가 끝나면 승점으로 순위 결정.</span></li>
      <li><i>8</i><span><b>유사도 엔진</b> — AI가 의미적 거리 · 문맥적 공생 · 관계 구조를 합쳐 계산합니다. 설정에서 <b>Gemini API 키</b>를 넣으면 더 폭넓은 판단을 씁니다(없어도 내장 엔진으로 동작).</span></li>
    </ul>`;

  function hwView() {
    if (HWA.on) {
      const v = HWE.publicView(HWA.game, { seat: 's1' });
      if (!v) return null;
      v.mode = 'ai'; v.spec = false; v.specs = 0; v.seat = 's1';
      v.myTyped = HWA.myWord;
      return v;
    }
    const st = MAR.pub || (MAR.host ? mHostPub() : null) || {};
    const v = st.hw;
    if (!v) return null;
    const seat = MAR.seat;
    const out = Object.assign({}, v, { mode: 'mp', spec: MAR.spec, specs: st.specs | 0, seat, myTyped: HWA.myWord });
    const g = MAR.host && MAR.auth ? MAR.auth.g : null;
    const t = out.turn;
    const key = t ? `${out.round}:${t.seat}:${t.stage}` : '';
    out.myWord = HWA.myWord || (g && g.words ? (g.words[seat] || null) : null);
    out.canWord = out.phase === 'word' && !!seat && !out.spec && !(g ? g.submitted[seat] : HWA.myWord);
    out.canHint = out.phase === 'hint' && !!t && t.seat === seat && !out.spec;
    out.canGuess = out.phase === 'guess' && !!t && t.seat !== seat && !out.spec && HWA.myGuessKey !== key;
    if (t) out.turn = Object.assign({}, t, { isWriter: t.seat === seat, word: t.word || (t.seat === seat ? out.myWord : null) });
    return out;
  }

  function hwSeatEl(seat) { return document.querySelector(`#hwSeats [data-seat="${seat}"]`); }
  function hwPct(sim) {
    const n = Number(sim) || 0;
    return `<b class="hwpct${n >= 95 ? ' hot' : n >= 85 ? ' warm' : ''}">${n.toFixed(1)}%</b>`;
  }
  function hwHintList(hints, opts) {
    const o = opts || {};
    if (!hints || !hints.length) return '<div class="hw-empty">아직 힌트가 없습니다</div>';
    const best = hints.reduce((m, h) => Math.max(m, h.sim), 0);
    return `<div class="hwhints">${hints.map((h) => `<span class="hwhint${h.sim >= 95 ? ' hot' : ''}${o.markBest && h.sim === best ? ' best' : ''}">
      <span class="hh-w">${esc(h.word)}</span>${hwPct(h.sim)}<i class="hh-stage">${h.stage}차</i>
    </span>`).join('')}</div>`;
  }

  function renderHw() {
    if (screen !== 'scHw') return;
    if (!HWA.on && MAR.host) MAR.pub = mHostPub();
    const v = hwView();
    if (!v) return;
    const names = v.names || {};
    const seat = v.seat || 's1';
    const me = seat && !v.spec ? seat : null;
    const t = v.turn || null;
    const writer = t ? t.seat : null;
    const reveal = v.phase === 'reveal' || v.phase === 'over';
    const iAmWriter = !!(me && writer === me);
    const hwFirst = (v.order && v.order.length) ? v.order[(v.lead || 0) % v.order.length] : null;
    const writerName = writer ? (names[writer] || writer) : '';
    mgTurnPill('hwTurnPill', v.phase === 'over' ? '경기 종료'
      : v.phase === 'word' ? '▶ 전원 단어 정하는 중'
        : writer ? `▶ 현재 차례: ${writerName}${writer === seat && !v.spec ? ' (나)' : ''} · 출제자` : '다음 차례 준비',
      v.phase === 'over' ? 'over' : (writer === seat && !v.spec ? 'mine' : 'wait'));
    mgRoundLeft('hw', v.totalRounds, v.round, v.phase === 'over');

    $('#hwRoom').textContent = HWA.on ? 'AI 다인전' : (MAR.room ? MAR.room.name : '히든 워드');
    $('#hwMode').textContent = HWA.on ? `히든 워드 · AI ${LEVEL_NAME[HWA.level]}` : (v.spec ? '관전' : `다인전 · ${v.order.length}명`);
    const sp = $('#hwSpec');
    if (sp) { sp.hidden = !((v.specs | 0) > 0); if (v.specs > 0) sp.textContent = '👀 ' + v.specs; }
    $('#hwRound').textContent = v.phase === 'over' ? '경기 종료' : `라운드 ${Math.min(v.round, v.totalRounds)} / ${v.totalRounds}`;
    const phaseLab = { word: '단어 정하기', hint: '힌트 제시', guess: '정답 유추', reveal: '결과 공개', over: '경기 종료' }[v.phase] || '';
    $('#hwPhase').textContent = (t && (v.phase === 'hint' || v.phase === 'guess') ? `${t.stage}차 · ` : '') + phaseLab;
    const ms = v.phase === 'word' ? v.wordMs : v.phase === 'hint' ? v.hintMs : v.phase === 'guess' ? v.guessMs : v.phase === 'reveal' ? v.nextMs : 0;
    $('#hwTimer').textContent = v.phase === 'over' ? '—' : (ms / 1000).toFixed(1) + '초';

    /* 좌석 */
    const box = $('#hwSeats');
    if (box) {
      const sig = v.order.map((sid) => `${sid}:${v.points[sid]}:${writer === sid ? 1 : 0}:${v.spec ? 1 : 0}:${(v.submitted | 0)}:${v.phase}`).join('|');
      if (box.dataset.sig !== sig) {
        box.dataset.sig = sig;
        box.innerHTML = v.order.map((sid) => {
          const isMe = sid === seat && !v.spec;
          const isWriter = writer === sid;
          let sub = '';
          if (v.phase === 'word') {
            if (isMe) sub = HWA.myWord ? `내 단어 · ${esc(HWA.myWord)}` : '단어를 적는 중';
            else sub = '단어 정하는 중';
          } else if (reveal) {
            sub = isWriter ? '출제자' : '정답 유추';
          } else {
            sub = isWriter ? '힌트를 내는 중' : '정답을 고민하는 중';
          }
          return `<div class="hwseat ${isMe ? 'me' : ''} ${isWriter ? 'writer turn' : ''}" data-seat="${sid}">
            <div class="hs-top"><span class="hs-nm">${esc(names[sid] || sid)}${isMe ? ' (나)' : ''}</span>${hwFirst === sid ? '<span class="hw-lead">👑 선</span>' : ''}${isWriter && v.phase !== 'over' ? '<span class="hw-turn">▶ 차례</span>' : ''}
              <span class="hs-pts">${v.points[sid] | 0}점</span></div>
            <div class="hs-sub">${isWriter ? '<span class="hw-wtag">출제자</span> ' : ''}${sub}${isWriter && t && t.stint ? ` <i class="hw-stint">방어 ${t.stint}/${t.cap || 3}</i>` : ''}</div>
          </div>`;
        }).join('');
      }
    }

    /* 무대 */
    const stg = $('#hwStage');
    if (stg) {
      const key = [v.phase, v.round, writer || '', t ? t.stage : 0, t ? t.hints.length : 0, reveal ? 1 : 0, v.spec ? 1 : 0].join('|');
      if (stg.dataset.sig !== key) {
        stg.dataset.sig = key;
        let html = '';
        if (v.phase === 'word') {
          html = `<div class="hw-card">
            <span class="hw-kicker">라운드 ${v.round} · 히든 워드 정하기</span>
            <b class="hw-big">내 단어를 정하세요</b>
            <p class="hw-sub">2글자 이상 한글 명사 · ${(v.submitted | 0)} / ${v.order.length}명 완료</p>
            ${me && v.canWord ? '' : HWA.myWord ? `<div class="hw-mine"><span>내 히든 워드</span><b>${esc(HWA.myWord)}</b></div>` : '<p class="hw-sub dim">다른 사람이 단어를 정하는 중입니다…</p>'}
          </div>`;
        } else if (t) {
          if (v.phase === 'hint') {
            const n = (t.hints || []).filter((h) => h.stage === t.stage).length;
            html = `<div class="hw-card">
              <span class="hw-kicker">${esc(names[writer] || '')}님의 히든 워드 · ${t.stage}차 힌트</span>
              ${iAmWriter && !reveal ? `<div class="hw-mine"><span>내 히든 워드</span><b>${esc(t.word || HWA.myWord || '')}</b></div>` : ''}
              ${hwHintList(t.hints, { markBest: true })}
              <p class="hw-sub">힌트 <b>${n} / ${HWE.HINT_MAX}</b> · 95% 이상 1개 또는 5개가 차면 정답 유추</p>
            </div>`;
          } else if (v.phase === 'guess') {
            html = `<div class="hw-card">
              <span class="hw-kicker">정답 유추 · ${esc(names[writer] || '')}님의 히든 워드</span>
              ${hwHintList(t.hints, { markBest: true })}
              <p class="hw-sub">${(t.guessCount | 0)} / ${(t.guessTotal | 0)}명 제출 · 동시 공개</p>
            </div>`;
          } else {
            const word = t.word || '';
            const gs = t.guesses || {};
            const cont = !t.rotate && t.stage < (HWE.STAGES || 3);
            html = `<div class="hw-card reveal">
              <span class="hw-kicker">${esc(names[writer] || '')}님의 히든 워드</span>
              <b class="hw-word">${esc(word)}</b>
              ${hwHintList(t.hints, { markBest: true })}
              <div class="hw-guesses">${v.order.filter((s2) => s2 !== writer).map((s2) => {
                const gg = gs[s2];
                if (!gg) return `<div class="hw-g"><span>${esc(names[s2] || s2)}</span><em class="dim">정답 없음</em></div>`;
                const w = (gg.words || []).map((x) => x.word).join(', ');
                return `<div class="hw-g ${gg.correct ? 'ok' : ''}"><span>${esc(names[s2] || s2)}</span><b>${esc(w || '—')}${gg.extraWord ? ' / ' + esc(gg.extraWord) : ''}</b><em>${gg.correct ? '정답' : '아쉽'}</em></div>`;
              }).join('')}</div>
              <div class="hw-gain">${(t.gained && Object.keys(t.gained).length)
                ? Object.keys(t.gained).map((s2) => `${esc(names[s2] || s2)} <b>+${t.gained[s2]}</b>`).join(' · ')
                : ''}</div>
              <p class="hw-why">${t.solved
                ? `${esc(names[writer] || '')}님의 히든 워드 <b>${esc(word)}</b> — 정답자 <b>+1점</b>, 출제자는 다음 사람으로`
                : cont
                  ? `아무도 못 맞혔습니다 — 출제자 <b>+1점</b>(${t.stint | 0}/${t.cap || 3}) · 같은 출제자가 다시 힌트를 냅니다`
                  : `출제자가 <b>${t.cap || 3}점</b>을 모았습니다 — 다음 사람으로 출제자 교대`}</p>
            </div>`;
          }
        }
        stg.innerHTML = html;
      }
    }

    /* 액션 · 입력 */
    const act = $('#hwActions');
    if (act) {
      const key = [v.phase, writer || '', t ? t.stage : 0, v.spec ? 1 : 0, me || '', v.canWord ? 1 : 0, v.canHint ? 1 : 0, v.canGuess ? 1 : 0].join('|');
      if (act.dataset.sig !== key) {
        act.dataset.sig = key;
        /* 입력 중인 값은 다시 그려도 잃지 않는다 */
        const draft = {};
        ['hwWordIn', 'hwHintIn', 'hwGuessIn'].forEach((id) => {
          const el = document.getElementById(id);
          if (el) draft[id] = { v: el.value, focus: document.activeElement === el };
        });
        let html = '';
        if (v.phase === 'word') {
          if (!me) html = '<div class="mawaitline">관전 중입니다</div>';
          else if (v.canWord) {
            html = `<div class="hwform">
              <input id="hwWordIn" type="text" maxlength="12" placeholder="2글자 이상 한글 명사" autocomplete="off" aria-label="히든 워드">
              <button class="btn primary" id="hwWordGo" type="button">정하기</button>
            </div>
            <div class="hw-err" id="hwErr"></div>`;
          } else html = `<div class="mawaitline">단어를 정했습니다${HWA.myWord ? ` · <b>${esc(HWA.myWord)}</b>` : ''} <span class="thinkdots"><i></i><i></i><i></i></span></div>`;
        } else if (v.phase === 'hint') {
          if (!me) html = '<div class="mawaitline">관전 중입니다</div>';
          else if (v.canHint) {
            html = `<div class="hwform">
              <input id="hwHintIn" type="text" maxlength="12" placeholder="힌트 단어 (한글 명사)" autocomplete="off" aria-label="힌트">
              <button class="btn primary" id="hwHintGo" type="button">힌트 내기</button>
            </div>
            <div class="hw-err" id="hwErr"></div>`;
          } else html = `<div class="mawaitline">${esc(names[writer] || '')}님이 힌트를 내는 중 <span class="thinkdots"><i></i><i></i><i></i></span></div>`;
        } else if (v.phase === 'guess') {
          if (!me) html = '<div class="mawaitline">관전 중입니다</div>';
          else if (v.canGuess) {
            html = `<div class="hwform">
              <input id="hwGuessIn" type="text" maxlength="12" placeholder="정답이라고 생각하는 단어" autocomplete="off" aria-label="정답">
              <button class="btn primary" id="hwGuessGo" type="button">정답 제출</button>
            </div>
            <div class="hw-err" id="hwErr"></div>`;
          } else if (iAmWriter) html = `<div class="mawaitline">정답을 기다리는 중 <span class="thinkdots"><i></i><i></i><i></i></span></div>`;
          else html = `<div class="mawaitline">제출 완료 · 다른 사람을 기다리는 중</div>`;
        } else if (v.phase === 'reveal') {
          html = `<div class="mawaitline">${t && t.solved ? '정답이 나왔습니다' : '아무도 못 맞혔습니다'} · 잠시 뒤 다음 차례</div>`;
        } else if (v.phase === 'over') {
          html = '<div class="mawaitline">경기가 끝났습니다 · 결과를 확인하세요</div>';
        }
        act.innerHTML = html;
        Object.keys(draft).forEach((id) => {
          const el = document.getElementById(id);
          if (el) { el.value = draft[id].v; if (draft[id].focus) el.focus(); }
        });
        if ($('#hwWordGo')) {
          $('#hwWordGo').onclick = () => hwSendWord();
          if ($('#hwWordIn')) $('#hwWordIn').onkeydown = (e) => { if (e.key === 'Enter') hwSendWord(); };
        }
        if ($('#hwHintGo')) {
          $('#hwHintGo').onclick = () => hwSendHint();
          if ($('#hwHintIn')) $('#hwHintIn').onkeydown = (e) => { if (e.key === 'Enter') hwSendHint(); };
        }
        if ($('#hwHintEnd')) $('#hwHintEnd').onclick = () => { sfx.tap(); mSubmitAct({ type: 'endhint' }); };
        if ($('#hwGuessGo')) {
          $('#hwGuessGo').onclick = () => hwSendGuess();
          if ($('#hwGuessIn')) $('#hwGuessIn').onkeydown = (e) => { if (e.key === 'Enter') hwSendGuess(); };
        }
      }
    }

    /* 안내 · 기록 · 결과 카드 */
    const tl = $('#hwTurnTx');
    if (tl) {
      if (v.phase === 'over') tl.textContent = '경기가 끝났습니다 — 승점을 확인하세요';
      else if (v.phase === 'word') tl.textContent = '2글자 이상 한글 명사로 히든 워드를 정하세요';
      else if (v.phase === 'hint') tl.textContent = iAmWriter ? '95% 이상 힌트 1개 또는 5개가 찰 때까지 계속 내세요' : `${esc(names[writer] || '')}님이 힌트를 내는 중 · 95% 이상 또는 5개면 정답 유추`;
      else if (v.phase === 'guess') tl.textContent = iAmWriter ? '정답을 기다리는 중입니다' : '정답을 적어 주세요 · 동시 공개';
      else tl.textContent = '결과 공개';
    }
    const lp = $('#hwLog');
    if (lp) {
      const rows = (v.log || []).filter((e) => e.type === 'hint' || e.type === 'reveal' || e.type === 'turn');
      const sig = `l${rows.length}`;
      if (lp.dataset.sig !== sig) {
        lp.dataset.sig = sig;
        lp.innerHTML = rows.length ? rows.slice().reverse().slice(0, 40).map((e) => {
          if (e.type === 'hint') {
            return `<div class="lp-row"><span class="lr-r">${e.round}R</span>
              <span class="lr-mid"><b>${esc(e.word)}</b> ${esc(names[e.seat] || '')}</span>
              <span class="lr-res">${(Number(e.sim) || 0).toFixed(1)}%</span></div>`;
          }
          if (e.type === 'reveal') {
            const ok = (e.correct || []).length;
            return `<div class="lp-row"><span class="lr-r">${e.round}R</span>
              <span class="lr-mid"><b>${esc(e.word)}</b> · ${ok ? ok + '명 정답' : '출제자 승점'}</span></div>`;
          }
          return `<div class="lp-row"><span class="lr-r">${e.round}R</span><span class="lr-mid">${esc(names[e.seat] || '')}님 차례</span></div>`;
        }).join('') : '<div class="lp-empty">아직 힌트가 없습니다.</div>';
        if ($('#hwNote')) $('#hwNote').textContent = rows.length ? `${rows.length}개 기록` : '힌트 · 유사도';
      }
    }
    const rc = $('#hwResultCard');
    if (rc) {
      if (v.phase === 'over' && v.over && !mgEndRunning()) {
        const mine = (v.over.ranking || []).find((r) => r.seat === seat);
        rc.hidden = false;
        rc.innerHTML = `<div class="rc-box"><span class="rc-badge">${mine ? mine.rank + '위' : '종료'}</span>
          <b class="rc-score">${mine ? mine.points + '점' : '—'}</b>
          <span class="rc-sub">${v.totalRounds}라운드</span></div>`;
      } else rc.hidden = true;
    }
    renderChat();
  }

  /* ---- 입력 · 행동 ---- */
  function hwErr(text) {
    const el = $('#hwErr');
    if (el) { el.textContent = text; }
    else toast(text, true);
  }
  function hwSendWord() {
    const el = $('#hwWordIn');
    if (!el) return;
    const w = el.value.trim();
    const c = HWE.validWord(w);
    if (!c.ok) { hwErr(c.reason); return; }
    HWA.myWord = c.word;
    sfx.tap();
    mSubmitAct({ type: 'word', word: c.word });
    el.value = '';
  }
  async function hwSimAsync(word, target) {
    const local = HWE.similarity(word, target);
    const key = geminiKey();
    if (!key || !target) return local;
    try {
      const url = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=' + encodeURIComponent(key);
      const prompt = '한국어 단어 두 개의 의미적 유사도를 0~100 사이 숫자 하나로만 답하세요. '
        + '의미적 거리, 문맥적 공생(같은 문장에서 함께 쓰이는 정도), 관계 구조를 종합하세요. '
        + '동의어·유의어는 95~99.8, 같은 갈래의 연상 단어는 82~97, 간접 연상은 45~80, 무관하면 2~15입니다. '
        + '숫자만 출력하세요.\n기준 단어: ' + target + '\n비교 단어: ' + word;
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 3500);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0, maxOutputTokens: 16 } }),
        signal: ctl.signal,
      });
      clearTimeout(timer);
      if (!res.ok) return local;
      const j = await res.json();
      const part = (((j.candidates || [])[0] || {}).content || {}).parts || [{}];
      const m = String(part[0].text || '').match(/(\d{1,3}(?:\.\d+)?)/);
      if (!m) return local;
      const v = Math.max(1, Math.min(99.8, parseFloat(m[1])));
      return Math.round(v * 10) / 10;
    } catch (e) { return local; }
  }

  async function hwSendHint() {
    const el = $('#hwHintIn');
    if (!el) return;
    const w = el.value.trim();
    const c = HWE.validWord(w);
    if (!c.ok) { hwErr(c.reason); return; }
    const g = HWA.on ? HWA.game : (MAR.host && MAR.auth ? MAR.auth.g : null);
    const target = g && g.turn ? g.turn.word : '';
    const sim = target ? await hwSimAsync(c.word, target) : undefined;
    mSubmitAct({ type: 'hint', word: c.word, sim });
    el.value = '';
  }
  function hwSendGuess() {
    const el = $('#hwGuessIn');
    if (!el) return;
    const w = el.value.trim();
    const c = HWE.validWord(w);
    if (!c.ok) { hwErr(c.reason); return; }
    const gv = hwView();
    if (gv && gv.turn) HWA.myGuessKey = `${gv.round}:${gv.turn.seat}:${gv.turn.stage}`;
    mSubmitAct({ type: 'guess', word: c.word });
    el.value = '';
  }

  function hwLocalAct(seat, act) {
    const g = HWA.game;
    if (!g) return;
    let r = null;
    if (act.type === 'word') r = HWE.setWord(g, seat, act.word);
    else if (act.type === 'hint') r = HWE.hint(g, seat, act.word, act.sim);
    else if (act.type === 'guess') r = HWE.guess(g, seat, act.word);
    if (r && !r.ok) { toast(r.err, true); return; }
    renderHw();
    hwKickAI();
  }

  /* ---- 진행 ---- */
  function hwTickCore(now) {
    const g = HWA.on ? HWA.game : (MAR.auth && MAR.auth.g);
    if (!g || g.phase === 'over') return false;
    let changed = false;
    if (g.phase === 'word' && g.wordUntil && now >= g.wordUntil) { HWE.autoAssignWords(g); HWE.beginTurns(g); changed = true; }
    else if (g.phase === 'hint' && g.hintUntil && now >= g.hintUntil) { HWE.endHintStage(g); changed = true; }
    else if (g.phase === 'guess' && g.guessUntil && now >= g.guessUntil) { HWE.resolveGuesses(g); changed = true; }
    else if (g.phase === 'reveal' && g.nextAt && now >= g.nextAt) { HWE.next(g); changed = true; }
    return changed;
  }

  function hwKickAI() {
    const g = HWA.game;
    if (!g || HWA.ended || !HWA.on) return;
    if (g.phase === 'word') {
      g.order.forEach((s2) => { if (s2 !== 's1' && !g.submitted[s2]) HWE.setWord(g, s2, HWE.aiWord()); });
    }
    renderHw();
    if (g.phase === 'over') { finishHwAI(); return; }
    /* 사람(나)의 정답 제출이 모두 끝났으면 바로 공개 */
    if (g.phase === 'guess' && g.turn) {
      const all = g.turn.guessSeats.every((s2) => (g.turn.guesses || {})[s2]);
      if (all) { HWE.resolveGuesses(g); renderHw(); }
    }
    if (g.phase === 'reveal') { /* tick이 넘긴다 */ }
  }

  function hwAITick(now) {
    const g = HWA.game;
    if (!g || HWA.ended || !HWA.on) return;
    let acted = false;
    /* AI는 자기 히든 워드를 바로 정한다 — 내가 적으면 곧바로 시작 */
    if (g.phase === 'word') {
      g.order.forEach((s2) => {
        if (s2 !== 's1' && !g.submitted[s2]) { HWE.setWord(g, s2, HWE.aiWord()); acted = true; }
      });
      if (g.phase !== 'word') { renderHw(); return; }
    }
    if (hwTickCore(now)) acted = true;
    if (g.phase === 'hint' && g.turn && g.turn.seat !== 's1') {
      const key = `${g.round}:${g.turn.seat}:${g.turn.stage}`;
      if (HWA.stageKey !== key) { HWA.stageKey = key; HWA.hintAt = now + 700 + Math.random() * 700; }
      if (now >= HWA.hintAt) {
        const a = HWE.aiHint(g, g.turn.seat, HWA.level);
        if (a) { HWE.hint(g, g.turn.seat, a.word); acted = true; }
        HWA.hintAt = now + 1200 + Math.random() * 1500;
      }
    } else if (g.phase === 'guess' && g.turn) {
      const key = `${g.round}:${g.turn.seat}:${g.turn.stage}`;
      g.turn.guessSeats.forEach((s2, i) => {
        if (s2 === 's1' || (g.turn.guesses || {})[s2]) return;
        const at = (HWA.guessAt[key] || (HWA.guessAt[key] = now + 900 + Math.random() * 600)) + i * 780;
        if (now >= at) {
          const a = HWE.aiGuess(g, s2, HWA.level);
          if (a) { HWE.guess(g, s2, a.word, false); acted = true; }
        }
      });
      const all = g.turn.guessSeats.every((s2) => (g.turn.guesses || {})[s2]);
      if (all) { HWE.resolveGuesses(g); acted = true; }
    }
    if (acted) renderHw();
    if (g.phase === 'over') finishHwAI();
  }

  function hwHostTick(now) {
    const a = MAR.auth, g = a && a.g;
    if (!g || g.phase === 'over') return;
    if (hwTickCore(now)) mBroadcast();
  }

  function startHwAI(opts) {
    if (!ACC) return showAccountScreen();
    const o = opts || {};
    mLeave(true);
    MAR.room = null;
    const ai = clamp(o.ai || 3, 2, 7);
    HWA.on = true; HWA.ai = ai; HWA.level = o.level || 'normal';
    HWA.recorded = false; HWA.ended = false; HWA.myWord = ''; HWA.myGuessKey = '';
    HWA.stageKey = ''; HWA.hintAt = 0; HWA.guessAt = {};
    HWA.sig = ''; HWA.actSig = '';
    MPREV.hw = null;
    const seats = (o.seats && o.seats.length) ? o.seats.slice() : mgSeats(ai);
    HWA.game = HWE.createGame(seats);
    go('scHw');
    renderHw();
    if (!o.tour && PROF && !PROF.hwTutoSeen) openMTuto('hw', 0, () => hwAITick(Date.now()));
  }

  function finishHwAI() {
    const g = HWA.game;
    if (!g || !g.over || HWA.ended) return;
    HWA.ended = true;
    renderHw();
    if (!HWA.recorded) { HWA.recorded = true; mRecordMine(); }
    sfx.over();
    if (TOUR.on && TOUR.phase === 'main') { mgEndSequence('hw', hwView(), 's1', () => tourMainDone('hw', hwView())); return; }
    mgEndSequence('hw', hwView(), 's1', mShowResult);
  }

  /* ---- 전적 · 결과 · 복기 · 통계 ---- */
  function recordHw(mode, v, seat) {
    if (!PROF || !v || !v.over) return;
    const t = PROF.hw;
    const rows = v.over.ranking || [];
    const mine = rows.find((r) => r.seat === seat);
    if (!mine) return;
    t.played += 1;
    if (mine.rank === 1) t.wins += 1;
    if (mine.rank <= 3) t.top3 += 1;
    t.pointSum = (t.pointSum | 0) + mine.points;
    if (mine.points > (t.bestPoints | 0)) t.bestPoints = mine.points;
    const log = v.log || [];
    t.hinted = (t.hinted | 0) + log.filter((e) => e.type === 'hint' && e.seat === seat).length;
    t.correct = (t.correct | 0) + log.filter((e) => e.type === 'reveal' && (e.correct || []).indexOf(seat) >= 0).length;
    const bestSim = log.filter((e) => e.type === 'hint').reduce((m, e) => Math.max(m, Number(e.sim) || 0), 0);
    if (bestSim > (t.bestSim | 0)) t.bestSim = Math.round(bestSim * 10) / 10;
    if (mine.rank === 1) { t.streak = (t.streak | 0) + 1; t.bestStreak = Math.max(t.bestStreak | 0, t.streak); }
    else t.streak = 0;
    t.recent.unshift({
      m: mode, rank: mine.rank, pts: mine.points, at: Date.now(), p: v.order.length,
      rounds: v.over.rounds | 0,
      names: Object.assign({}, v.names),
      rows: rows.map((r) => ({ seat: r.seat, nick: r.nick, pts: r.points, rank: r.rank, words: r.words || [] })),
      turns: log.filter((e) => e.type === 'turn').map((e) => ({
        seat: e.seat,
        word: (log.find((x) => x.type === 'reveal' && x.seat === e.seat && x.round === e.round) || {}).word || '',
      })),
      hints: log.filter((e) => e.type === 'hint').map((e) => ({ seat: e.seat, w: e.word, s: e.sim })),
      reveals: log.filter((e) => e.type === 'reveal').map((e) => ({ seat: e.seat, word: e.word, ok: (e.correct || []).slice(), gain: Object.assign({}, e.gained) })),
    });
    t.recent = t.recent.slice(0, 10);
    saveProfile();
    if (screen === 'scHome') renderHome();
  }

  function showHwResult(v, seat) {
    if (!v || !v.over) return;
    const rows = v.over.ranking || [];
    const mine = rows.find((r) => r.seat === seat);
    const hero = $('#hwResHero');
    if (hero) hero.className = 'result-hero hw-res-hero' + (mine && mine.rank === 1 ? ' win' : '');
    $('#hwResBadge').textContent = mine ? (mine.rank === 1 ? '1위 · 우승' : mine.rank + '위') : '종료';
    $('#hwResTitle').textContent = mine ? `${mine.points}점` : '—';
    $('#hwResSub').textContent = `${v.order.length}인 · ${v.over.rounds}라운드`;
    const t = PROF.hw;
    const lines = [
      { lab: '내 히든 워드', val: mine && (mine.words || []).length ? mine.words.join(' · ') : '—' },
      { lab: '정답 적중', val: `${t.correct | 0}회`, cls: '' },
      { lab: '통산 우승', val: `${t.wins} / ${t.played}판`, cls: '' },
    ];
    $('#hwResBody').innerHTML = mgReasonLine(mgEndInfo('hw', v, seat).why)
      + `<div class="ma-ranks">${rows.map((r) => `<div class="ma-rank ${r.seat === seat ? 'me' : ''}">
        <span class="mr1">${r.rank}</span>
        <span class="mr2"><b>${esc(r.nick)}${r.seat === seat ? ' (나)' : ''}</b><span>${(r.words || []).length ? '단어 ' + esc((r.words || []).join(', ')) : ''}</span></span>
        <span class="mr3"></span>
        <span class="mr4">${r.points}점</span>
      </div>`).join('')}</div>
      ${lines.map((l) => `<div class="rb-line ${l.cls || ''}"><span>${l.lab}</span><b>${esc(l.val)}</b></div>`).join('')}`;
    const rv = $('#hwResReview');
    if (rv) rv.hidden = false;
    openModal('modalHwResult');
    sfx.over();
  }

  function openHwReview(rec) {
    if (!rec) return;
    const head = $('#reviewHead');
    const body = $('#reviewBody');
    const names = rec.names || {};
    if (head) head.textContent = `히든 워드 복기 · ${rec.rounds}라운드`;
    const rows = (rec.rows || []).slice().sort((x, y) => (x.rank | 0) - (y.rank | 0));
    const hints = rec.hints || [];
    const reveals = rec.reveals || [];
    if (body) {
      body.innerHTML = `<div class="ma-ranks">${rows.map((r) => `<div class="ma-rank ${r.rank === 1 ? 'top' : ''}">
          <span class="mr1">${r.rank}</span>
          <span class="mr2"><b>${esc(r.nick || '')}</b><span>${esc((r.words || []).join(' · '))}</span></span>
          <span class="mr3"></span><span class="mr4">${r.pts}점</span></div>`).join('')}</div>
        <div class="rv-list">${reveals.map((x, i) => `<div class="rv-row">
          <span class="rv-r">${i + 1}</span>
          <span class="rv-mid"><b>${esc(x.word)}</b> <em class="dim">· ${esc(names[x.seat] || '')}님의 히든 워드</em>
            <span class="rv-hints">${hints.filter((h) => h.seat === x.seat).map((h) => `${esc(h.w)} ${(Number(h.s) || 0).toFixed(1)}%`).join(' · ')}</span></span>
          <span class="rv-res">${(x.ok || []).length ? '정답 ' + (x.ok || []).map((s2) => esc(names[s2] || s2)).join(', ') : '아무도 못 맞힘'}</span>
        </div>`).join('')}</div>`;
    }
    openModal('modalReview');
  }

  function statBlocksHw() {
    const t = PROF.hw;
    const rate = t.played ? Math.round((t.wins / t.played) * 100) : 0;
    const rows = [];
    rows.push(`<div class="st-hero">
      <div class="st-cell"><span>총 판수</span><b>${t.played}</b></div>
      <div class="st-cell"><span>우승</span><b>${t.wins}</b></div>
      <div class="st-cell"><span>승률</span><b>${rate}%</b></div>
      <div class="st-cell"><span>최고 승점</span><b>${t.bestPoints | 0}</b></div>
    </div>`);
    rows.push(`<div class="st-block"><h3>플레이 <em>힌트 · 정답</em></h3>
      <div class="st-hero">
        <div class="st-cell"><span>낸 힌트</span><b>${t.hinted | 0}</b></div>
        <div class="st-cell"><span>정답 적중</span><b>${t.correct | 0}</b></div>
        <div class="st-cell"><span>최고 유사도 힌트</span><b>${t.bestSim ? (t.bestSim | 0) + '%' : '—'}</b></div>
        <div class="st-cell"><span>현재 연승</span><b>${t.streak | 0}</b></div>
      </div></div>`);
    rows.push(`<div class="st-block"><h3>최근 경기</h3>
      <div class="st-recent">${(t.recent || []).length ? t.recent.map((r) => `<div class="st-rec">
        <span class="sr-r ${r.rank === 1 ? 'w' : 'l'}">${r.rank}위</span>
        <span class="sr-m">${r.m === 'ai' ? 'AI' : '다인전'} · ${r.p}인</span>
        <span class="sr-s">${r.pts}점</span>
        <span class="sr-at">${fmtAt(r.at)}</span>
        <button class="sr-rev" type="button" data-hwreview="${t.recent.indexOf(r)}">복기</button>
      </div>`).join('') : '<div class="st-empty">아직 기록이 없습니다.</div>'}</div></div>`);
    setTimeout(() => {
      document.querySelectorAll('[data-hwreview]').forEach((b) => {
        b.onclick = () => { const r = (PROF.hw.recent || [])[Number(b.dataset.hwreview)]; if (r) openHwReview(r); };
      });
    }, 0);
    return rows.join('');
  }

  let hwTutoStep = 0, hwTutoAfter = null;
  function renderHwTuto() {
    const st = HW_TUTO[hwTutoStep];
    $('#hwTutoBody').innerHTML = st.body;
    $('#hwTutoStep').textContent = (hwTutoStep + 1) + ' / ' + HW_TUTO.length;
    $('#hwTutoDots').innerHTML = HW_TUTO.map((_, i) => `<i class="${i === hwTutoStep ? 'on' : ''}"></i>`).join('');
    $('#hwTutoPrev').disabled = hwTutoStep === 0;
    $('#hwTutoNext').textContent = hwTutoStep === HW_TUTO.length - 1 ? '시작하기' : '다음';
  }
  function endHwTuto() {
    closeModal('modalHwTuto');
    if (PROF) { PROF.hwTutoSeen = true; saveProfile(); }
    sfx.tap();
    const cb = hwTutoAfter; hwTutoAfter = null;
    if (cb) cb();
  }

  /* ---------------------------------------------------------
     설정(선택: Gemini API 키)
     --------------------------------------------------------- */
  const HW_KEY_LS = 'minigame.geminiKey';
  function geminiKey() {
    try { return localStorage.getItem(HW_KEY_LS) || ''; } catch (e) { return ''; }
  }
  function openSettings() {
    const body = $('#settingsBody');
    const body2 = null;
    const key = geminiKey();
    const html = `<div class="st-block"><h3>히든 워드 · 유사도 엔진</h3>
      <p class="hintline" style="margin:0 0 10px">기본은 <b>내장 엔진</b>으로 동작합니다. <b>Gemini API 키</b>를 넣으면 더 넓은 문맥 판단을 함께 씁니다(선택). 키는 <b>이 브라우저</b>에만 저장되고 코드에는 들어가지 않습니다.</p>
      <label class="field"><span>Gemini API 키 (선택)</span>
        <input id="gemKeyIn" type="password" maxlength="120" placeholder="AIza…" value="${esc(key)}" autocomplete="off">
      </label>
      <p class="cp-msg" id="gemMsg" role="status"></p>
      <div class="rowbtns" style="border:0;padding:8px 0 0">
        <button class="btn ghost" id="gemClear" type="button">키 지우기</button>
        <button class="btn primary" id="gemSave" type="button">저장</button>
      </div>
</div>`;
    if (body2) {
      body2.innerHTML = html;
      bindGem();
    } else if (body) {
      body.innerHTML = html;
      bindGem();
    }
    function bindGem() {
      if ($('#gemSave')) $('#gemSave').onclick = () => {
        const v = ($('#gemKeyIn').value || '').trim();
        try { if (v) localStorage.setItem(HW_KEY_LS, v); else localStorage.removeItem(HW_KEY_LS); } catch (e) { /* ignore */ }
        if ($('#gemMsg')) $('#gemMsg').textContent = v ? '저장했습니다 — 히든 워드 유사도가 Gemini를 함께 씁니다.' : '키를 비웠습니다 — 내장 엔진만 씁니다.';
        sfx.tap();
      };
      if ($('#gemClear')) $('#gemClear').onclick = () => {
        try { localStorage.removeItem(HW_KEY_LS); } catch (e) { /* ignore */ }
        if ($('#gemKeyIn')) $('#gemKeyIn').value = '';
        if ($('#gemMsg')) $('#gemMsg').textContent = '키를 지웠습니다.';
      };
    }
    openModal('modalSettings');
  }

  /* =========================================================
     다인전 (a27) — 〈시간 경매〉 · 〈HIT, STAY〉
     · 시간 경매는 실시간 홀드 — 방장이 시각을 권위로 판정한다
     ========================================================= */
  const TAE = window.TA;
  const HSE = window.HS;
  const TA_RULES_SHORT = `<b>시간 경매</b>
    <span>각자 <b>100초</b> 보유 · 총 <b>7라운드</b> · 3~8인</span>
    <span>카운트다운 동안 <b>버튼을 잡고 대기</b> → 잡고 넘긴 사람만 그 라운드 입찰 · 떼거나 안 잡았으면 <b>미참여</b></span>
    <span>라운드 <b>제한 시간 없음</b> — 마지막 입찰자가 <b>손을 뗄 때까지</b> 계속 (혼자 남아도 마찬가지)</span>
    <span>라운드가 끝나면 <b>낙찰 시간 + 낙찰자</b> 공개 · <b>남은 시간·참여 여부</b>는 <b>7라운드 뒤</b></span>`;

  const HS_RULES_SHORT = `<b>HIT, STAY</b>
    <span>카드 35장(7~-1) · 시작 <b>30칩</b> · 3~6인 · 기본 베팅 1칩(10라운드마다 +1)</span>
    <span>주사위 <b>한계 숫자 5~12</b> → 3장 받고 1장 공개 → <b>콜·레이즈·포기</b></span>
    <span><b>HIT</b>(한 장 더 · <b>모두에게 공개</b>) / <b>STAY</b> → 2차 베팅 → 한계에 가장 가까운 사람 승리</span>`;

  function mScreenOf(g) {
    return g === 'sp' ? 'scSp' : g === 'ta' ? 'scTa' : g === 'hs' ? 'scHs' : g === 'hw' ? 'scHw' : 'scMa';
  }

  /** 마무리 연출에 넘길 현재 뷰 */
  function mEndViewOf(game) {
    if (game === 'ma') return maView();
    if (game === 'sp') return spView();
    if (game === 'ta') return taView();
    if (game === 'hs') return hsView();
    if (game === 'hw') return hwView();
    return null;
  }

  /* ---------------------------------------------------------
     좌석 DOM 고정 갱신 (a35)
     · innerHTML을 통째로 갈아치우면 좌석이 매 렌더마다 새로 만들어져
       left/top이 50%(가운데)에서 다시 잡히며 원형으로 미끄러진다.
       → 좌석 요소는 그대로 두고 내용만 바꾼다.
     --------------------------------------------------------- */
  function mgSeatsSync(box, items) {
    if (!box || !items) return;
    const kids = box.children;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      let el = kids[i];
      if (!el || el.dataset.seat !== it.seat) {
        let found = null;
        for (let k = i; k < kids.length; k++) {
          if (kids[k].dataset.seat === it.seat) { found = kids[k]; break; }
        }
        if (!found) {
          found = document.createElement('div');
          found.dataset.seat = it.seat;
        }
        box.insertBefore(found, kids[i] || null);
        el = found;
      }
      if (el.__cls !== it.cls) { el.className = it.cls; el.__cls = it.cls; }
      if (el.__html !== it.html) { el.innerHTML = it.html; el.__html = it.html; }
    }
    while (box.children.length > items.length) box.removeChild(box.lastElementChild);
  }

  /* ---------------------------------------------------------
     원형 테이블 배치 — 좌석을 가운데 테이블을 둘러싼 타원에 놓는다
     · 내 좌석이 아래(6시)에 오도록 회전한다
     · 좌석 폭·높이를 재서 겹치지 않는 타원 반지름을 잡는다
     --------------------------------------------------------- */
  function mgRingApply(seats, pos) {
    if (!pos) return;
    for (let i = 0; i < seats.length; i++) {
      const el = seats[i];
      const p = pos[el.dataset.seat];
      if (!p) continue;
      const L = p[0] + 'px', T = p[1] + 'px';
      if (el.style.left !== L) el.style.left = L;
      if (el.style.top !== T) el.style.top = T;
    }
  }

  function mgRingLayout(host, seatsEl, mySeat) {
    if (!host || !seatsEl) return;
    const seats = Array.prototype.slice.call(seatsEl.children);
    if (!seats.length) return;
    const W = host.clientWidth, H = host.clientHeight;
    if (W < 80 || H < 80) return;
    const n = seats.length;
    const narrow = W < 640;
    host.classList.toggle('compact', narrow || n >= 6);
    host.classList.toggle('tight', narrow);
    /* 무대 크기 · 인원 · 내 좌석 · 가운데 박스 크기가 그대로면 다시 재지 않는다 */
    const centerEl = host.querySelector('.macenter, .spcenter');
    const cw = centerEl ? centerEl.offsetWidth : 0;
    const chh0 = centerEl ? centerEl.offsetHeight : 0;
    /* 가운데 무대(시드·매칭표 등) 크기가 조금 변해도 배치를 다시 계산하지 않는다 —
       최초에 잡은 자리를 계속 유지해 좌석이 흔들리지 않게 한다 (a35) */
    const key = [W, H, n, mySeat || ''].join('|');
    if (host.__ringKey === key && host.__ringPos) {
      mgRingApply(seats, host.__ringPos);
      return;
    }
    host.__ringKey = key;
    const denom = narrow ? (n <= 4 ? 3.5 : 4.2) : (n <= 4 ? 4.3 : 5.2);
    const w = Math.round(Math.max(84, Math.min(narrow ? 118 : 198, W / denom)));
    host.style.setProperty('--seat-w', w + 'px');
    let hh = 0;
    seats.forEach((el) => { hh = Math.max(hh, el.offsetHeight || 0); });
    hh = hh || 72;
    const myIdx = Math.max(0, seats.findIndex((el) => el.dataset.seat === mySeat));
    const angles = seats.map((el, i) => (90 + ((i - myIdx) * 360) / n) * Math.PI / 180);
    /* 가운데 테이블과 겹치지 않으려면 대각선 좌석까지 고려해야 한다 */
    const limitRx = Math.max(60, W / 2 - w / 2 + 4);
    const limitRy = Math.max(50, H / 2 - hh / 2 + 4);
    const SCALES = [1, 0.92, 0.84, 0.76, 0.68, 0.6];
    let scale = 1, rx = 0, ry = 0;
    for (let k = 0; k < SCALES.length; k++) {
      scale = SCALES[k];
      const cwS = cw * scale;
      const chh = chh0 * scale;
      let needRx = W / 2 - w / 2 - 6;
      let needRy = H / 2 - hh / 2 - 8;
      angles.forEach((a) => {
        const c = Math.abs(Math.cos(a)), sn = Math.abs(Math.sin(a));
        if (c > 0.02) needRx = Math.max(needRx, (cwS / 2 + w / 2 + 8) / Math.max(c, 0.4));
        if (sn > 0.02) needRy = Math.max(needRy, (chh / 2 + hh / 2 + 8) / Math.max(sn, 0.4));
      });
      rx = Math.min(needRx, limitRx);
      ry = Math.min(needRy, limitRy);
      if (needRx <= limitRx && needRy <= limitRy) break;
    }
    host.style.setProperty('--center-scale', String(Math.round(scale * 100) / 100));
    host.style.setProperty('--rx', Math.round(rx) + 'px');
    host.style.setProperty('--ry', Math.round(ry) + 'px');
    const pos = {};
    seats.forEach((el, i) => {
      pos[el.dataset.seat] = [
        Math.round(W / 2 + rx * Math.cos(angles[i])),
        Math.round(H / 2 + ry * Math.sin(angles[i])),
      ];
    });
    host.__ringPos = pos;
    mgRingApply(seats, pos);
  }

  /** 100ms 실시간 틱 — AI 대전과 방장 권위 판정을 함께 돌린다 */
  function mRealtimeTick() {
    const now = Date.now();
    if (TAA.on) taAITick(now);
    if (HSA.on) hsAITick(now);
    if (HWA.on) hwAITick(now);
    if (MAR.host && MAR.auth && MAR.auth.status === 'playing') {
      if (MAR.auth.game === 'ta') taHostTick(now);
      if (MAR.auth.game === 'hw') hwHostTick(now);
      else if (MAR.auth.game === 'hs') hsHostTick(now);
    }
  }

  /* ---------------------------------------------------------
     시간 경매 — 화면
     --------------------------------------------------------- */
  function taView() {
    if (TAA.on) {
      const v = TAE.publicView(TAA.game, { seat: 's1' });
      if (!v) return null;
      v.mode = 'ai'; v.spec = false; v.specs = 0; v.seat = 's1';
      return v;
    }
    const st = MAR.pub || (MAR.host ? mHostPub() : null) || {};
    const v = st.ta;
    if (!v) return null;
    const out = Object.assign({}, v, { mode: 'mp', spec: MAR.spec, specs: st.specs | 0, seat: MAR.seat });
    /* 진행 중에는 내 시간도 화면에 올리지 않는다 — 남은 시간은 경기 종료 때 공개, 승점은 항상 공개 */
    if (MAR.spec || !MAR.seat) { out.myHolding = false; out.myFrozen = true; out.canPress = false; }
    else if (MAR.host) {
      const g = MAR.auth && MAR.auth.g;
      if (g) {
        out.myHolding = !!g.holding[MAR.seat];
        out.myFrozen = !!g.frozen[MAR.seat];
        out.canPress = (g.phase === 'auction' || g.phase === 'intro') && !g.holding[MAR.seat] && !g.frozen[MAR.seat] && (g.left[MAR.seat] | 0) > 0;
      }
    } else if (MAR.myTime) {
      const t = MAR.myTime;
      out.myHolding = !!t.holding;
      out.myFrozen = !!t.frozen;
      out.canPress = !!t.canPress && !t.holding;
    }
    return out;
  }

  function taFmt(ms) {
    const v = Math.max(0, ms | 0);
    return (v / 1000).toFixed(1);
  }

  function renderTa() {
    if (screen !== 'scTa') return;
    if (!TAA.on && MAR.host) MAR.pub = mHostPub();
    const v = taView();
    if (!v) return;
    const names = v.names || {};
    const seat = v.seat || 's1';
    const me = seat && !v.spec ? seat : null;
    const prev = MPREV.ta;
    const reveal = v.phase === 'reveal' || v.phase === 'over';
    const res = v.result || null;

    $('#taRoom').textContent = TAA.on ? 'AI 다인전' : (MAR.room ? MAR.room.name : '시간 경매');
    $('#taMode').textContent = TAA.on ? `시간 경매 · AI ${LEVEL_NAME[TAA.level]}` : (v.spec ? '관전' : `다인전 · ${v.order.length}명`);
    const sp = $('#taSpec');
    if (sp) { sp.hidden = !((v.specs | 0) > 0); if (v.specs > 0) sp.textContent = '👀 ' + v.specs; }
    $('#taRound').textContent = v.phase === 'over' ? '경기 종료' : `ROUND ${v.round} / ${v.total}`;
    mgTurnPill('taTurnPill', v.phase === 'over' ? '경기 종료'
      : v.phase === 'reveal' && res && res.winner ? `▶ ${names[res.winner] || res.winner} 낙찰`
        : v.phase === 'intro' ? `▶ ROUND ${v.round} 준비`
          : '▶ 전원 동시 입찰', v.phase === 'over' ? 'over' : 'live');
    mgRoundLeft('ta', v.total, v.round, v.phase === 'over');
    if ($('#taMyPill')) {
      $('#taMyPill').textContent = !me ? '관전 중'
        : v.phase === 'over' && v.myLeft != null ? `내 시간 ${taFmt(v.myLeft)}초`
          : '내 시간 비공개';
      $('#taMyPill').classList.toggle('secret', !!me && v.phase !== 'over');
    }

    /* 좌석 — 남의 참여 여부는 보이지 않는다 */
    const box = $('#taSeats');
    if (box) {
      const over = v.phase === 'over';
      const sig = v.order.map((sid) => `${sid}:${v.phase}:${(v.points && v.points[sid]) | 0}:${reveal && res && res.winner === sid ? 1 : 0}`).join('|')
        + `|${me || ''}|${over && res ? res.winner : ''}`
        + `|${v.myHolding ? 1 : 0}${v.myArmed ? 1 : 0}${v.myFrozen ? 1 : 0}${v.myJoined ? 1 : 0}`;
      if (box.dataset.sig !== sig) {
        box.dataset.sig = sig;
        box.innerHTML = v.order.map((sid) => {
          const isMe = sid === seat && !v.spec;
          let tag = '', sub = '', cls = '';
          if (over) {
            const ord = (v.over && v.over.ranking) || [];
            const row = ord.find((r) => r.seat === sid);
            if (res && res.winner === sid) { tag = '낙찰'; sub = `${taFmt((res.spent || {})[sid] | 0)}초`; cls = 'win'; }
            else if (row) { tag = `남은 ${taFmt(row.left)}초`; sub = `사용 ${taFmt((v.startMs || 100000) - row.left)}초`; }
            else { tag = '—'; sub = ''; }
          } else if (reveal) {
            if (res && res.winner === sid) { tag = '낙찰'; sub = `${taFmt(res.best | 0)}초 · +1점`; cls = 'win'; }
            else if (res && res.void) { tag = '—'; sub = '유찰 · 참여 비공개'; }
            else { tag = '—'; sub = isMe ? '낙찰자 · 남은 시간 비공개' : '참여 · 남은 시간 비공개'; }
          } else if (isMe) {
            if (v.myHolding) { tag = v.myArmed ? '잡고 대기' : '버티는 중'; sub = v.myArmed ? '카운트다운이 끝나면 차감 시작' : '손 떼면 확정'; cls = 'live'; }
            else if (v.myFrozen) { tag = v.myJoined ? '마감' : '미참여'; sub = v.myJoined ? '내 입찰 확정' : '카운트다운에 손을 떼 이번 라운드 포기'; cls = 'out'; }
            else if (v.phase === 'auction' && !v.myJoined) { tag = '미참여'; sub = '카운트다운에 잡지 않아 이번 라운드 포기'; cls = 'out'; }
            else { tag = '대기'; sub = '버튼을 누르고 대기'; }
          } else {
            tag = v.phase === 'intro' ? '준비' : '경매 중';
            sub = '참여 비공개';
          }
          return `<div class="taseat ${isMe ? 'me' : ''} ${cls}" data-seat="${sid}">
            <div class="ts-top">
              <span class="ts-nm">${esc(names[sid] || sid)}${isMe ? ' (나)' : ''}</span>
              <span class="ts-pts">${(v.points && v.points[sid]) | 0}점</span>
            </div>
            <div class="ts-state"><i class="ts-dot"></i>${tag}${isMe && v.myHolding && !v.myArmed && !reveal ? ' · 손 떼면 확정' : ''}</div>
            <div class="ts-sub">${sub}</div>
          </div>`;
        }).join('');
      }
    }

    /* 인트로 · 카운트다운 */
    const intro = $('#taIntro');
    if (intro) {
      const on = v.phase === 'intro';
      intro.hidden = !on;
      if (on) {
        const c = Math.max(1, Math.ceil((v.introMs || 0) / 1000));
        if ($('#taIntroRound')) $('#taIntroRound').textContent = `ROUND ${v.round}`;
        if ($('#taIntroCount') && $('#taIntroCount').textContent !== String(c)) {
          $('#taIntroCount').textContent = String(c);
          const el = $('#taIntroCount');
          el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
        }
        if ($('#taIntroSub')) {
          $('#taIntroSub').textContent = v.myHolding ? '잡고 있습니다 · 떼면 이번 라운드 포기'
            : v.myFrozen ? '이번 라운드는 포기했습니다' : '버튼을 누른 채 대기 · 떼면 포기';
        }
        if (prev && prev.round !== v.round) taSfxRound();
      }
    }

    /* 전광판 — 진행 중에는 경과 시간만 크게 보인다 */
    const elapsed = v.phase === 'auction' ? (v.roundMs | 0) : (reveal && res ? (res.best | 0) : 0);
    if ($('#taTimeNum')) {
      $('#taTimeNum').textContent = v.phase === 'intro'
        ? String(Math.max(1, Math.ceil((v.introMs || 0) / 1000)))
        : taFmt(elapsed);
    }
    const clockLab = $('#taTimeLab');
    if (clockLab) clockLab.textContent = v.phase === 'intro' ? '준비' : (reveal ? '낙찰 시간' : '초 · 경과');
    if ($('#taRoundLab')) {
      const lab = v.phase === 'over' ? '경기 종료'
        : v.phase === 'reveal' ? `ROUND ${v.round} 낙찰 시간`
          : v.phase === 'intro' ? `ROUND ${v.round} 준비`
            : `ROUND ${v.round} · ${v.myHolding ? '버티는 중' : v.myFrozen ? '포기' : '입찰'}`;
      $('#taRoundLab').textContent = lab;
      $('#taRoundLab').classList.toggle('win', v.phase === 'over');
      $('#taRoundLab').classList.toggle('void', reveal && !!res && !!res.void);
    }
    if ($('#taRing')) {
      /* 라운드 상한이 없으므로 경과 시간을 100초 눈금에 올려 보여 준다 */
      const pct = v.phase === 'auction'
        ? Math.max(0, Math.min(100, ((v.roundMs | 0) / TAE.START_MS) * 100))
        : (reveal ? 100 : 0);
      $('#taRing').style.setProperty('--p', String(pct));
      const cl = $('#taClock');
      if (cl) { cl.classList.toggle('low', false); cl.classList.toggle('holding', !!(v.myHolding && v.phase === 'auction')); }
    }
    if ($('#taCapFill')) {
      const pct = v.phase === 'auction' ? Math.max(0, Math.min(100, ((v.roundMs | 0) / TAE.START_MS) * 100)) : 0;
      $('#taCapFill').style.width = pct + '%';
      const tx = $('#taCapTx');
      if (tx) tx.textContent = v.phase === 'auction' ? `라운드 ${taFmt(v.roundMs)}초 경과 · 제한 없음`
        : v.phase === 'intro' ? '라운드 준비' : '라운드 종료';
    }
    if ($('#taSpentNow')) {
      $('#taSpentNow').textContent = v.phase === 'intro'
        ? (v.myHolding ? '잡고 대기 — 아직 차감 전' : '아직 차감 전')
        : v.myHolding ? '버티는 중 · 뗀 만큼 확정' : (reveal ? '' : '내 남은 시간 · 승점은 경기 종료 후 공개');
    }
    if (v.myHolding && v.phase === 'auction') {
      const beat = Math.floor((v.roundMs | 0) / 200);
      if (TAA.beat !== beat) { TAA.beat = beat; tone(1460, 0.018, 'square', 0.005); }
    } else TAA.beat = -1;

    /* 라운드 결과 — 낙찰 시간 + 낙찰자(승점) 공개 · 남은 시간·참여 여부는 비공개 */
    const rbox = $('#taRoundRes');
    if (rbox) {
      if (reveal && res) {
        const who = res.winner ? (names[res.winner] || res.winner) : '';
        rbox.hidden = false;
        rbox.classList.toggle('void', !!res.void);
        rbox.innerHTML = `<div class="tr-head"><span>ROUND ${res.round} ${res.void ? '유찰' : '낙찰'}</span>
            <span>${res.void ? '0.1초 동률 — 유찰' : taFmt(res.best | 0) + '초'}</span></div>
          <div class="tr-body">
            ${res.void
              ? '<div class="tr-void">0.1초 단위까지 겹쳤습니다 · 이번 라운드 승리 표식은 <b>유찰</b></div>'
              : `<div class="tr-win"><b>${esc(who)}</b><span>낙찰 시간 ${taFmt(res.best | 0)}초 · 승점 <b>+1</b></span></div>`}
            <div class="tr-me dim">각자의 남은 시간 · 참여 여부는 <b>7라운드가 끝난 뒤</b> 공개됩니다</div>
          </div>`;
      } else {
        rbox.hidden = true;
        rbox.classList.remove('void');
      }
    }

    /* 안내 문구 */
    const tl = $('#taTurnTx');
    if (tl) {
      if (v.phase === 'over') tl.textContent = '경기가 끝났습니다 — 승점과 남은 시간을 확인하세요';
      else if (v.phase === 'intro') tl.textContent = '카운트다운 동안 버튼을 잡고 계세요 · 떼면 이번 라운드 포기';
      else if (v.phase === 'reveal') tl.textContent = res && res.void ? '0.1초 동률 — 유찰입니다'
        : `이번 라운드 낙찰 ${taFmt((res && res.best) | 0)}초 · ${(res && res.winner ? (names[res.winner] || res.winner) : '')} +1점 · 남은 시간은 비공개`;
      else if (v.spec) tl.textContent = '관전 중입니다 · 참여 여부와 남은 시간은 공개되지 않습니다';
      else if (v.myHolding) tl.textContent = '버티는 중 — 뗀 순간 입찰이 확정됩니다';
      else if (v.myFrozen) tl.textContent = '이번 라운드는 포기했습니다';
      else if (v.phase === 'auction' && !v.myJoined) tl.textContent = '카운트다운에 잡지 않았습니다 — 이번 라운드 미참여(포기)';
      else tl.textContent = '버튼을 누르고 버티세요 · 0.1초까지 같으면 유찰';
    }

    /* 버튼 · 상태 */
    const hold = $('#taHold');
    if (hold) {
      const out = v.phase === 'auction' && !v.myHolding && !v.myJoined && !v.myFrozen;
      const done = v.myFrozen && !v.myHolding;
      const can = !!v.canPress && !v.spec;
      const holding = !!v.myHolding;
      hold.disabled = !(can || holding);
      hold.classList.toggle('holding', holding);
      hold.classList.toggle('armed', holding && !!v.myArmed);
      hold.classList.toggle('done', !can && !holding);
      hold.classList.toggle('out', !!out);
      const t = hold.querySelector('.th-t');
      const s = hold.querySelector('.th-s');
      if (t) t.textContent = v.phase === 'intro'
        ? (holding ? '잡고 대기…' : '누르고 대기')
        : holding ? '버티는 중…' : (out ? '미참여' : done ? '마감' : '입찰');
      if (s) s.textContent = v.phase === 'intro'
        ? (holding ? '떼면 이번 라운드 포기' : '카운트다운이 끝나면 차감 시작 · 지금 잡아야 참가')
        : holding ? '손을 떼면 이 시간으로 확정'
          : out ? '카운트다운에 잡지 않아 이번 라운드는 참가할 수 없습니다'
            : (v.myFrozen ? '이번 라운드는 끝났습니다' : '누르고 버티세요 · 뗀 만큼 확정');
    }
    const stx = $('#taStatus');
    if (stx) {
      if (v.phase === 'over') stx.textContent = '경기가 끝났습니다';
      else if (v.spec) stx.textContent = '관전 중';
      else if (v.phase === 'intro') stx.textContent = `ROUND ${v.round} 준비 · 버튼을 잡고 대기`;
      else if (v.phase === 'reveal') stx.textContent = res && res.void ? '유찰 — 아무도 표식을 받지 못했습니다' : '낙찰자 공개 · 남은 시간은 비공개';
      else if (v.myHolding) stx.textContent = v.myArmed ? '차감을 기다리는 중' : '버티는 중';
      else if (v.myFrozen) stx.textContent = '이번 라운드는 포기';
      else if (v.phase === 'auction' && !v.myJoined) stx.textContent = '미참여 — 이번 라운드는 입찰할 수 없습니다';
      else stx.textContent = v.phase === 'intro' ? '버튼을 잡아야 이번 라운드에 참가합니다' : '버튼을 누르면 이번 라운드에 참여합니다';
    }

    /* 결과 카드 */
    const rc = $('#taResultCard');
    if (rc) {
      if (v.phase === 'over' && v.over && !mgEndRunning()) {
        const mine = (v.over.ranking || []).find((r) => r.seat === seat);
        rc.hidden = false;
        rc.innerHTML = `<div class="rc-box"><span class="rc-badge">${mine ? mine.rank + '위' : '종료'}</span>
          <b class="rc-score">${mine ? mine.points + '점' : '—'}</b>
          <span class="rc-sub">남은 ${mine ? taFmt(mine.left) + '초' : '—'}</span></div>`;
      } else rc.hidden = true;
    }

    taFxFrom(v, prev);
    MPREV.ta = { round: v.round, phase: v.phase, points: Object.assign({}, v.points), winner: res ? res.winner : null, void: !!(res && res.void) };
    renderChat();
  }

  function taSeatEl(seat) { return document.querySelector(`#taSeats [data-seat="${seat}"]`); }

  function taFxFrom(v, prev) {
    /* 진행 중·라운드 결과에는 낙찰자를 배지로도 드러내지 않는다 — 최종 결과에서만 */
    if (!prev || !v) return;
    if (v.phase === 'over' && v.result && v.result.winner && prev.phase !== 'over') {
      const to = taSeatEl(v.result.winner);
      const from = $('#taTimeBox');
      if (to && from) mgFlyBadge('#taFxLayer', from, to, '+1', 'pt');
    }
  }

  function taSfxRound() {
    [523, 659, 784].forEach((f, i) => tone(f, 0.16, 'triangle', 0.03, null, i * 0.08));
  }
  function taSfxHold() { tone(760, 0.05, 'square', 0.016); }
  function taSfxRelease(spent) {
    tone(420, 0.12, 'sine', 0.03, 300);
    if (spent > 0) tone(880, 0.06, 'triangle', 0.02, null, 0.05);
  }
  function taSfxWin() { [659, 880, 1047].forEach((f, i) => tone(f, 0.2, 'triangle', 0.04, null, i * 0.07)); }

  /* ---- AI · 내 행동 ---- */
  function startTaAI(opts) {
    if (!ACC) return showAccountScreen();
    const o = opts || {};
    mLeave(true);
    MAR.room = null;
    const ai = clamp(o.ai || 3, 2, 7);
    TAA.on = true; TAA.ai = ai; TAA.level = o.level || 'normal';
    TAA.recorded = false; TAA.ended = false; TAA.plan = {}; TAA.thinkKey = '';
    MPREV.ta = null;
    const seats = (o.seats && o.seats.length) ? o.seats.slice() : mgSeats(ai);
    TAA.game = TAE.createGame(seats);
    go('scTa');
    renderTa();
    if (!o.tour && PROF && !PROF.taTutoSeen) openMTuto('ta', 0);
  }

  function taSubmit(type) {
    if (TAA.on) { taLocalAct('s1', { type }); return; }
    if (MAR.spec || !MAR.seat) return;
    if (MAR.host) { mHostAct(MAR.seat, { type }); return; }
    Net.sendRoom({ t: 'mact', from: Net.SID, act: { type } });
    if (type === 'hold') taSfxHold(); else taSfxRelease(0);
  }

  function taLocalAct(seat, act) {
    const g = TAA.game;
    if (!g) return;
    const now = Date.now();
    if (act.type === 'hold') {
      const r = TAE.press(g, seat, now);
      if (!r.ok) { if (r.err) toast(r.err, true); }
      else if (!r.already) taSfxHold();
    } else if (act.type === 'release') {
      if (g.holding[seat]) { const r = TAE.release(g, seat, now); taSfxRelease(r.spent || 0); if (r.fold) toast('카운트다운에 손을 뗐습니다 · 이번 라운드 포기'); }
    }
    renderTa();
  }

  function taAITick(now) {
    const g = TAA.game;
    if (!g || TAA.ended || !TAA.on) return;
    /* 카운트다운 — AI도 버튼을 잡거나 손을 뗀다 */
    if (g.phase === 'intro') {
      if (TAA.armedRound !== g.round) {
        TAA.armedRound = g.round;
        TAA.plan = {};
        g.order.forEach((s) => {
          if (s === 's1') return;
          if (!TAE.aiJoin(g, s, TAA.level)) { TAA.plan[s] = null; return; }
          TAA.plan[s] = { target: TAE.aiTarget(g, s, TAA.level), releaseAt: 0 };
          TAE.press(g, s, now);
        });
        renderTa();
      }
      if (now >= g.introUntil) {
        TAE.beginAuction(g, now);
        g.order.forEach((s) => {
          const p = TAA.plan[s];
          if (!p) return;
          p.releaseAt = (g.roundAt || now) + p.target;
        });
        taSfxRound();
        renderTa();
      }
    }
    if (g.phase === 'auction') {
      g.order.forEach((s) => {
        const p = TAA.plan[s];
        if (!p || !p.releaseAt) return;
        if (g.holding[s] && now >= p.releaseAt) TAE.release(g, s, p.releaseAt);
      });
      const before = g.phase;
      TAE.tick(g, now);
      if (before === 'auction' && g.phase === 'reveal') {
        if (g.result && g.result.winner === 's1') taSfxWin(); else sfx.tap();
      }
    }
    if (g.phase === 'reveal' && now >= (g.nextAt || 0)) {
      TAE.nextRound(g, now);
      TAA.armedRound = -1;
      if (g.phase === 'over') { finishTaAI(); return; }
    }
    renderTa();
  }

  function finishTaAI() {
    const g = TAA.game;
    if (!g || !g.over || TAA.ended) return;
    TAA.ended = true;
    renderTa();
    if (!TAA.recorded) { TAA.recorded = true; mRecordMine(); }
    sfx.over();
    if (TOUR.on && TOUR.phase === 'main') { mgEndSequence('ta', taView(), 's1', () => tourMainDone('ta', taView())); return; }
    mgEndSequence('ta', taView(), 's1', mShowResult);
  }

  /* ---------------------------------------------------------
     HIT, STAY — 화면
     --------------------------------------------------------- */
  function hsView() {
    if (HSA.on) {
      const v = HSE.publicView(HSA.game, { seat: 's1' });
      if (!v) return null;
      v.mode = 'ai'; v.spec = false; v.specs = 0; v.seat = 's1';
      v.myHand = (HSA.game.hands.s1 || []).slice();
      return v;
    }
    const st = MAR.pub || (MAR.host ? mHostPub() : null) || {};
    const v = st.hs;
    if (!v) return null;
    let mine = [];
    if (MAR.host) {
      const g = MAR.auth && MAR.auth.g;
      mine = g && MAR.seat ? (g.hands[MAR.seat] || []).slice() : [];
    } else mine = (MAR.myHand || []).slice();
    return Object.assign({}, v, { seat: MAR.seat, mode: 'mp', spec: MAR.spec, specs: st.specs | 0, myHand: mine });
  }

  function hsCard(v, cls) {
    const val = Number(v) || 0;
    return `<span class="hscard ${val < 0 ? 'neg' : ''} ${cls || ''}">${val < 0 ? val : val}</span>`;
  }
  function hsCardBack(cls) { return `<span class="hscard back ${cls || ''}">?</span>`; }
  /** 좌석 카드가 많아도 한 줄에 6장까지만 그린다 */
  function seatCardCap(n) { return n > 6 ? 6 : n; }

  function renderHs() {
    if (screen !== 'scHs') return;
    if (!HSA.on && MAR.host) MAR.pub = mHostPub();
    const v = hsView();
    if (!v) return;
    const names = v.names || {};
    const seat = v.seat || 's1';
    const prev = MPREV.hs;
    const shown = v.phase === 'showdown' || v.phase === 'over';
    const actor = v.actor || null;

    $('#hsRoom').textContent = HSA.on ? 'AI 다인전' : (MAR.room ? MAR.room.name : 'HIT, STAY');
    $('#hsMode').textContent = HSA.on ? `HIT, STAY · AI ${LEVEL_NAME[HSA.level]}` : (v.spec ? '관전' : `다인전 · ${v.order.length}명`);
    const sp = $('#hsSpec');
    if (sp) { sp.hidden = !((v.specs | 0) > 0); if (v.specs > 0) sp.textContent = '👀 ' + v.specs; }
    $('#hsRound').textContent = v.phase === 'over' ? '경기 종료' : `라운드 ${v.round} / ${v.totalRounds}`;
    if ($('#hsBase')) $('#hsBase').textContent = `기본 베팅 ${v.baseBet}칩`;
    if ($('#hsLimitPill')) $('#hsLimitPill').textContent = v.limit == null ? '한계 ?' : `한계 ${v.limit}`;
    /* 차례 알약 · 남은 라운드 배지 · 받은 카드 알림 */
    const hsActorName = actor ? (names[actor] || actor) : '';
    const isMyTurnHs = actor === seat && !v.spec;
    mgTurnPill('hsTurnPill', v.phase === 'over' ? '경기 종료'
      : v.phase === 'roll' ? '한계 숫자 굴리는 중'
        : v.phase === 'reveal' ? '공개할 카드 선택'
          : v.phase === 'bet1' || v.phase === 'bet2' ? `▶ 현재 차례: ${hsActorName}${isMyTurnHs ? ' (나)' : ''} · ${v.phase === 'bet1' ? '1차' : '2차'} 베팅`
            : v.phase === 'hitstay' ? `▶ 현재 차례: ${hsActorName}${isMyTurnHs ? ' (나)' : ''} · HIT/STAY`
              : v.phase === 'showdown' ? '쇼다운 공개' : '라운드 준비',
      v.phase === 'over' ? 'over' : (isMyTurnHs ? 'mine' : 'wait'));
    mgRoundLeft('hs', v.totalRounds, v.round, v.phase === 'over');

    /* 좌석 */
    const box = $('#hsSeats');
    if (box) {
      const sig = `r${v.round}|` + v.order.map((sid) => {
        const cards = (v.hands && v.hands[sid]) || null;
        return `${sid}:${v.alive[sid] ? 1 : 0}${(v.bet && v.bet.folded[sid]) ? 1 : 0}${v.stacks[sid]}:${v.revealed[sid] == null ? 'x' : v.revealed[sid]}:${cards ? cards.join(',') : ''}:${(v.open && v.open[sid]) ? v.open[sid].join(',') : ''}:${(v.result && v.result.winners.indexOf(sid) >= 0) ? 1 : 0}:${v.result && v.result.rows && (v.result.rows.find((r) => r.seat === sid) || {}).bust ? 1 : 0}`;
      }).join('|') + `|${v.phase}|${v.limit}|${v.handCounts ? Object.keys(v.handCounts).map((k) => v.handCounts[k]).join('') : ''}`;
      if (box.dataset.sig !== sig) {
        box.dataset.sig = sig;
        box.innerHTML = v.order.map((sid) => {
          const isMe = sid === seat && !v.spec;
          const folded = !!(v.bet && v.bet.folded[sid]);
          const out = !v.alive[sid];
          const win = !!(v.result && (v.result.winners || []).indexOf(sid) >= 0);
          const row = v.result && v.result.rows ? v.result.rows.find((r) => r.seat === sid) : null;
          const cards = shown && !out ? (v.hands[sid] || []) : null;
          const cnt = (v.handCounts && v.handCounts[sid]) | 0;
          const rev = v.revealed[sid];
          const grew = prev && prev.counts && (prev.counts[sid] | 0) < cnt;
          const freshRound = prev && prev.round !== v.round;
          let cardsHtml = '';
          if (out) cardsHtml = `<span class="hss-tag">탈락</span>`;
          else if (cards) {
            const showN = Math.min(cards.length, seatCardCap(cards.length));
            cardsHtml = cards.slice(0, showN).map((c, i) => hsCard(c, (freshRound ? 'deal ' : '') + (grew && i === cards.length - 1 ? 'pop' : ''))).join('');
            if (cards.length > showN) cardsHtml += `<span class="hss-tag">+${cards.length - showN}</span>`;
          }
          else {
            /* 고른 1장 + HIT 으로 받은 카드는 모두 앞면, 나머지만 뒷면 */
            const openCards = (v.open && v.open[sid]) ? v.open[sid] : (rev == null ? [] : [rev]);
            const hiddenN = Math.max(0, cnt - openCards.length);
            const grewOpen = grew && openCards.length > 1;
            openCards.forEach((c, i) => { cardsHtml += hsCard(c, 'up' + (grewOpen && i === openCards.length - 1 ? ' pop' : '')); });
            for (let i = 0; i < Math.min(hiddenN, 4); i++) cardsHtml += hsCardBack();
            if (hiddenN > 4) cardsHtml += `<span class="hss-tag">+${hiddenN - 4}</span>`;
          }
          const stake = (v.bet && v.bet.stakes && v.bet.stakes[sid]) | 0;
          const tags = [];
          if (out) tags.push('<span class="hss-tag">탈락</span>');
          else if (folded) tags.push('<span class="hss-tag fold">포기</span>');
          else if (win) tags.push('<span class="hss-tag win">승리</span>');
          else if (row && row.bust && shown) tags.push('<span class="hss-tag bust">버스트</span>');
          else if (!shown && v.bet && v.bet.allin && v.bet.allin[sid]) tags.push('<span class="hss-tag">올인</span>');
          else if (!shown && stake > 0) tags.push(`<span class="hss-tag">베팅 ${stake}</span>`);
          else if (!shown && v.hs && v.hs.stay && v.hs.stay[sid]) tags.push('<span class="hss-tag">STAY</span>');
          const sum = row ? row.sum : null;
          return `<div class="hsseat ${isMe ? 'me' : ''} ${actor === sid ? 'turn' : ''} ${folded ? 'fold' : ''} ${out ? 'out' : ''} ${win ? 'win' : ''} ${row && row.bust && shown ? 'bust' : ''}" data-seat="${sid}">
            <div class="hss-top"><span class="hss-nm">${esc(names[sid] || sid)}${isMe ? ' (나)' : ''}</span>${actor === sid && v.phase !== 'over' ? '<span class="hss-turn">▶ 차례</span>' : ''}<span class="hss-chips"><i></i>${v.stacks[sid] | 0}</span></div>
            <div class="hss-cards">${cardsHtml}</div>
            <div class="hss-top" style="gap:5px">${tags.join('')}
              ${sum != null ? `<span class="hss-sum ${row.bust ? 'over' : ''}" style="margin-left:auto">합 ${sum}${row.bust ? ' · 초과' : ''}</span>` : (rev != null && !shown ? `<span class="hss-sum" style="margin-left:auto">${((v.open && v.open[sid]) || []).length > 1 ? '공개 ' + ((v.open && v.open[sid]) || []).length + '장' : '공개 ' + rev}</span>` : '')}
            </div>
          </div>`;
        }).join('');
      }
    }

    /* 주사위 */
    const die = $('#hsDieBox');
    if (die) {
      if (v.phase === 'roll') {
        const n = 5 + (Math.floor((v.dieMs || 0) / 90) % 8);
        const changed = die.dataset.roll !== '1';
        die.dataset.roll = '1';
        die.innerHTML = `<div class="hsdie rolling">${n}</div><span class="hsdie-lab">한계 숫자 <b>?</b></span>`;
        if (changed && !die.dataset.sfx) { die.dataset.sfx = '1'; hsSfxRoll(); }
      } else if (v.limit != null) {
        const wasRoll = die.dataset.roll === '1';
        die.dataset.roll = '0'; die.dataset.sfx = '';
        if (die.dataset.limit !== String(v.limit)) {
          die.dataset.limit = String(v.limit);
          die.innerHTML = `<div class="hsdie settled">${v.limit}</div><span class="hsdie-lab">한계 숫자 <b>${v.limit}</b></span>`;
          if (wasRoll) hsSfxSettle();
        }
      } else {
        die.innerHTML = `<div class="hsdie">?</div><span class="hsdie-lab">한계 숫자</span>`;
      }
    }

    /* 팟 */
    if ($('#hsPotNum')) {
      const before = $('#hsPotNum').textContent;
      $('#hsPotNum').textContent = String(v.pot | 0);
      if (before !== String(v.pot | 0)) { const b = $('#hsPotBox'); if (b) { b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump'); } }
    }
    if ($('#hsPotStack')) $('#hsPotStack').innerHTML = dpChipStackHtml(v.pot | 0);
    if ($('#hsPotSub')) $('#hsPotSub').textContent = `베팅 상한 ${v.cap}`;

    /* 내 카드 */
    const meBox = $('#hsMeBox');
    if (meBox) {
      const mine = v.myHand || [];
      const myRev = v.seat ? v.revealedIdx[v.seat] : null;
      const myRow = v.result && v.result.rows ? v.result.rows.find((r) => r.seat === seat) : null;
      if (v.phase === 'reveal' && !v.spec) {
        if (myRev == null) {
          meBox.innerHTML = `<span class="hm-lab">내 카드</span><div class="hm-hand">${mine.slice(0, 9).map((c, i) => `<button class="hscard big pick ${c < 0 ? 'neg' : ''}" type="button" data-rev="${i}" aria-label="${c} 공개">${c}</button>`).join('')}</div>
            <span class="hm-tip">공개할 카드 1장을 고르세요</span>`;
          meBox.querySelectorAll('[data-rev]').forEach((b) => {
            b.onclick = () => { sfx.tap(); hsSubmit({ type: 'reveal', idx: Number(b.dataset.rev) }); };
          });
        } else {
          meBox.innerHTML = `<span class="hm-lab">내 카드</span><div class="hm-hand">${mine.slice(0, 9).map((c, i) => hsCard(c, 'big' + (i === myRev ? ' up' : ''))).join('')}
            ${mine.length > 9 ? `<span class="hscard big more">+${mine.length - 9}</span>` : ''}</div>
            <span class="hm-tip">공개 완료 · 다른 사람을 기다립니다</span>`;
        }
      } else if (mine.length && !v.spec) {
        const sum = mine.reduce((a, b) => a + b, 0);
        meBox.innerHTML = `<span class="hm-lab">내 카드</span><div class="hm-hand">${mine.slice(0, 9).map((c) => hsCard(c, 'big')).join('')}
          ${mine.length > 9 ? `<span class="hscard big more">+${mine.length - 9}</span>` : ''}</div>
          <span class="hm-sum">합 ${sum}${v.limit != null ? ` / 한계 ${v.limit}` : ''}${myRow && myRow.bust ? ' · 초과' : ''}</span>`;
      } else {
        meBox.innerHTML = '';
      }
    }

    /* 차례 안내 */
    const tl = $('#hsTurnTx');
    if (tl) {
      if (v.phase === 'over') tl.textContent = '경기가 끝났습니다';
      else if (v.phase === 'roll') tl.textContent = '한계 숫자를 정하는 중…';
      else if (v.phase === 'reveal') tl.textContent = v.spec ? '참가자가 공개할 카드를 고르는 중' : (v.revealedIdx[seat] == null ? '공개할 카드를 고르세요' : '다른 사람을 기다리는 중');
      else if (v.phase === 'bet1' || v.phase === 'bet2') tl.textContent = actor === seat && !v.spec ? (v.phase === 'bet1' ? '1차 베팅 — 콜 · 레이즈 · 포기' : '2차 베팅 — 콜 · 레이즈 · 포기') : `${names[actor] || ''}님이 베팅 중`;
      else if (v.phase === 'hitstay') tl.textContent = actor === seat && !v.spec ? 'HIT 또는 STAY' : `${names[actor] || ''}님이 고민 중`;
      else tl.textContent = '쇼다운';
    }

    /* 액션 */
    const act = $('#hsActions');
    if (act) {
      const folded = !!(v.bet && v.bet.folded && v.bet.folded[seat]);
      const myTurn = actor === seat && !v.spec;
      if (v.phase === 'over') act.innerHTML = '<div class="mawaitline">경기가 끝났습니다 · 결과를 확인하세요</div>';
      else if (v.phase === 'showdown') act.innerHTML = '<div class="mawaitline">결과를 확인하는 중…</div>';
      else if (v.spec) act.innerHTML = '<div class="mawaitline">관전 중입니다</div>';
      else if (v.phase === 'roll') act.innerHTML = '<div class="mawaitline">주사위를 굴리는 중…</div>';
      else if (v.phase === 'reveal') act.innerHTML = `<div class="mawaitline">${v.revealedIdx[seat] == null ? '위에서 공개할 카드를 고르세요' : '다른 사람을 기다리는 중'} <span class="thinkdots"><i></i><i></i><i></i></span></div>`;
      else if (folded) act.innerHTML = '<div class="mawaitline">이번 라운드는 포기했습니다</div>';
      else if (v.phase === 'bet1' || v.phase === 'bet2') {
        if (!myTurn) act.innerHTML = `<div class="mawaitline">${esc(names[actor] || '')}님 차례 <span class="thinkdots"><i></i><i></i><i></i></span></div>`;
        else {
          const need = Math.max(0, (v.bet.level | 0) - ((v.bet.stakes && v.bet.stakes[seat]) | 0));
          const myStack = v.stacks[seat] | 0;
          const room = Math.max(0, Math.min((v.cap | 0) - (v.bet.level | 0), myStack));
          act.innerHTML = `
            ${need > 0
              ? `<button class="hsact pass" type="button" id="hsFold">포기</button>
                 <button class="hsact" type="button" id="hsCall">콜 <b>${Math.min(need, myStack)}</b></button>`
              : '<button class="hsact" type="button" id="hsCheck">체크</button>'}
            ${room > 0 ? `<button class="hsact" type="button" id="hsRaise1">레이즈 <b>+1</b></button>` : ''}
            ${room > 1 ? `<button class="hsact" type="button" id="hsRaise2">레이즈 <b>+2</b></button>` : ''}
            ${room > 2 ? `<button class="hsact" type="button" id="hsRaiseMax">최대 <b>${(v.bet.level | 0) + room}</b></button>` : ''}`;
          act.insertAdjacentHTML('beforeend', `<div class="mawaitline" style="width:100%;justify-content:center;font-size:10.5px;color:var(--faint)">이번 베팅 상한 ${v.cap}칩 · 지금 판돈 ${v.bet.level}칩</div>`);
          if ($('#hsFold')) $('#hsFold').onclick = () => { sfx.tap(); hsSubmit({ type: 'fold' }); };
          if ($('#hsCheck')) $('#hsCheck').onclick = () => { sfx.tap(); hsSubmit({ type: 'check' }); };
          if ($('#hsCall')) $('#hsCall').onclick = () => { sfx.tap(); hsSubmit({ type: 'call' }); };
          if ($('#hsRaise1')) $('#hsRaise1').onclick = () => { sfx.tap(); hsSubmit({ type: 'raise', amount: 1 }); };
          if ($('#hsRaise2')) $('#hsRaise2').onclick = () => { sfx.tap(); hsSubmit({ type: 'raise', amount: 2 }); };
          if ($('#hsRaiseMax')) $('#hsRaiseMax').onclick = () => { sfx.tap(); hsSubmit({ type: 'raise', amount: room }); };
        }
      } else if (v.phase === 'hitstay') {
        if (!myTurn) act.innerHTML = `<div class="mawaitline">${esc(names[actor] || '')}님이 고민 중 <span class="thinkdots"><i></i><i></i><i></i></span></div>`;
        else {
          const sum = (v.myHand || []).reduce((a, b) => a + b, 0);
          act.innerHTML = `
            <button class="hsact hit" type="button" id="hsHit">HIT <small>한 장 더 · 공개</small></button>
            <button class="hsact stay" type="button" id="hsStay">STAY <small>지키기</small></button>
            <div class="mawaitline" style="width:100%;justify-content:center;font-size:10.5px;color:var(--faint)">내 합 ${sum} · 한계 ${v.limit} · 남은 카드 ${v.deckLeft}</div>`;
          if ($('#hsHit')) $('#hsHit').onclick = () => { sfx.tap(); hsSubmit({ type: 'hit' }); };
          if ($('#hsStay')) $('#hsStay').onclick = () => { sfx.tap(); hsSubmit({ type: 'stay' }); };
        }
      } else act.innerHTML = '';
    }

    /* 쇼다운 표 */
    const show = $('#hsShowBox');
    if (show) {
      if ((v.phase === 'showdown' || v.phase === 'over') && v.result) {
        const r = v.result;
        const rows = (r.rows || []).slice().sort((a, b) => {
          const aw = (r.winners || []).indexOf(a.seat) >= 0 ? 0 : 1;
          const bw = (r.winners || []).indexOf(b.seat) >= 0 ? 0 : 1;
          if (aw !== bw) return aw - bw;
          if (a.bust !== b.bust) return a.bust ? 1 : -1;
          return b.sum - a.sum;
        });
        const sig = `s${v.round}:${(r.winners || []).join(',')}:${rows.map((x) => x.seat + x.sum + x.count).join('')}`;
        if (show.dataset.sig !== sig) {
          show.dataset.sig = sig;
          show.hidden = false;
          show.innerHTML = `<div class="tr-head" style="display:flex;justify-content:space-between;font-size:10px;font-weight:800;letter-spacing:.1em;color:var(--dim)">
              <span>라운드 ${v.round} 쇼다운</span><span>한계 ${r.limit} · 팟 ${r.pot}칩</span></div>
            ${r.foldWin ? `<div class="hsw-row"><span class="hsw-nm">상대 전원 포기</span><span></span><span></span><span class="hsw-tag">기권승</span></div>` : ''}
            ${rows.map((row) => `<div class="hsw-row ${(r.winners || []).indexOf(row.seat) >= 0 ? 'win' : ''} ${row.bust ? 'bust' : ''}">
              <span class="hsw-nm">${esc(names[row.seat] || row.seat)}${row.seat === seat ? ' (나)' : ''}</span>
              <span class="hsw-cards">${(row.cards || []).map((c) => hsCard(c)).join('')}</span>
              <span class="hsw-sum">${row.sum}</span>
              <span class="hsw-tag">${row.bust ? '초과' : (row.count || 0) + '장'}</span>
            </div>`).join('')}
            <div class="tr-head" style="display:flex;justify-content:space-between;border-top:1px solid var(--hair);padding-top:6px;font-size:10.5px;font-weight:700;color:var(--ink-2)">
              <span>${r.reason === 'allbust' ? '전원 초과 — 무승부' : r.reason === 'draw' ? '동률 — 무승부 분배' : '한계에 가장 가까운 사람'}</span>
              <b>${(r.winners || []).map((s) => esc(names[s] || s)).join(', ')} · ${r.pot}칩</b>
            </div>`;
        }
        show.hidden = false;
      } else {
        show.hidden = true; show.dataset.sig = '';
      }
    }

    /* 기록 */
    const lp = $('#hsLog');
    if (lp) {
      const log = (v.log || []).slice().reverse().slice(0, 26);
      const sig = `l${(v.log || []).length}:${v.phase}`;
      if (lp.dataset.sig !== sig) {
        lp.dataset.sig = sig;
        lp.innerHTML = log.length ? log.map((e) => {
          if (e.type === 'hit') return `<div class="lp-row"><span class="lr-r">${e.round}R</span><span class="lr-mid">${esc(names[e.seat] || e.seat)} <b>HIT</b> <span class="dim">· ${e.card > 0 ? '+' : ''}${e.card}</span></span></div>`;
          if (e.type === 'stay') return `<div class="lp-row"><span class="lr-r">${e.round}R</span><span class="lr-mid">${esc(names[e.seat] || e.seat)} <b>STAY</b></span></div>`;
          if (e.type === 'showdown') return `<div class="lp-row"><span class="lr-r">${e.round}R</span><span class="lr-mid"><b>쇼다운</b> · ${(e.winners || []).map((s) => esc(names[s] || s)).join(', ')} · 한계 ${e.limit || ''}</span></div>`;
          if (e.type === 'out') return `<div class="lp-row"><span class="lr-r">${e.round}R</span><span class="lr-mid">${esc(names[e.seat] || e.seat)} <b>탈락</b></span></div>`;
          if (e.type === 'foldwin') return `<div class="lp-row"><span class="lr-r">${e.round}R</span><span class="lr-mid">${esc(names[e.winner] || '')} <b>기권승</b></span></div>`;
          const label = e.type === 'fold' ? '포기' : e.type === 'check' ? '체크' : e.type === 'call' ? '콜' : e.type === 'raise' ? '레이즈' : '베팅';
          return `<div class="lp-row"><span class="lr-r">${e.round}R</span><span class="lr-mid">${esc(names[e.seat] || e.seat)} ${label}${e.amount ? ' <b>' + e.amount + '</b>' : ''}</span></div>`;
        }).join('') : '<div class="lp-empty">아직 진행된 라운드가 없습니다.</div>';
        if ($('#hsNote')) $('#hsNote').textContent = (v.log || []).length ? `${(v.log || []).length}개 기록` : '베팅 · 결과';
      }
    }

    /* 결과 카드 */
    const rc = $('#hsResultCard');
    if (rc) {
      if (v.phase === 'over' && v.over && !mgEndRunning()) {
        const mine = (v.over.ranking || []).find((r) => r.seat === seat);
        rc.hidden = false;
        rc.innerHTML = `<div class="rc-box"><span class="rc-badge">${mine ? mine.rank + '위' : '종료'}</span>
          <b class="rc-score">${mine ? mine.chips + '칩' : '—'}</b>
          <span class="rc-sub">${v.round}라운드</span></div>`;
      } else rc.hidden = true;
    }

    /* 받은 카드 알림 — 초기 3장 · HIT 으로 받은 카드 */
    if (!v.spec && v.myHand && v.myHand.length) {
      const handKey = 'hs-hand-' + v.round + '-' + v.myHand.join(',');
      if (!prev || prev.round !== v.round) mgCardNote('hs', handKey, `🃏 받은 카드: ${v.myHand.join(', ')}`, `라운드 ${v.round} 시작 · 내 손패`, 2800);
    }
    if (prev && prev.round === v.round && v.handCounts) {
      v.order.forEach((sid) => {
        const newN = v.handCounts[sid] | 0, oldN = (prev.counts && prev.counts[sid]) | 0;
        if (newN > oldN) {
          let card = null;
          const openArr = (v.open && v.open[sid]) || [];
          if (openArr.length) card = openArr[openArr.length - 1];
          else if (sid === seat && v.myHand && v.myHand.length) card = v.myHand[v.myHand.length - 1];
          const who = sid === seat && !v.spec ? '받은 카드' : `${names[sid] || sid} 받은 카드`;
          const val = card == null ? `${newN}장째` : card;
          mgCardNote('hs', 'hs-hit-' + v.round + '-' + sid + '-' + val + '-' + newN, `🃏 ${who}: ${val}`, card == null ? 'HIT 한 장 더' : 'HIT 한 장 더 · 모두에게 공개');
        }
      });
    }
    mgCardSync('hs');
    hsFxFrom(v, prev);
    MPREV.hs = {
      round: v.round, phase: v.phase, pot: v.pot | 0, limit: v.limit,
      counts: Object.assign({}, v.handCounts || {}),
      winners: v.result ? (v.result.winners || []).slice() : [],
    };
    renderChat();
  }

  function hsFxFrom(v, prev) {
    if (!prev || !v) return;
    if (v.result && v.result.winners && v.result.winners.length && prev.round !== v.round) {
      (v.result.winners || []).forEach((s) => {
        const to = document.querySelector(`#hsSeats [data-seat="${s}"]`);
        if (to) mgFlyBadge('#hsFxLayer', $('#hsPotBox'), to, '＋', 'chip');
      });
    }
  }

  function hsSfxRoll() { tone(180, 0.5, 'square', 0.02, 260); tone(320, 0.4, 'triangle', 0.012, 190, 0.06); }
  function hsSfxSettle() { tone(140, 0.18, 'sawtooth', 0.045, 90); tone(880, 0.12, 'triangle', 0.03, null, 0.06); }
  function hsSfxCard() { tone(560, 0.07, 'triangle', 0.03, 460); }
  function hsSfxChip() { tone(1040, 0.05, 'square', 0.02); tone(1560, 0.04, 'triangle', 0.012, null, 0.04); }
  function hsSfxHit() { tone(700, 0.1, 'triangle', 0.03, 980); }
  function hsSfxStay() { tone(460, 0.12, 'sine', 0.03, 360); }

  function startHsAI(opts) {
    if (!ACC) return showAccountScreen();
    const o = opts || {};
    mLeave(true);
    MAR.room = null;
    const ai = clamp(o.ai || 3, 2, 5);
    HSA.on = true; HSA.ai = ai; HSA.level = o.level || 'normal';
    HSA.recorded = false; HSA.ended = false; HSA.thinkKey = ''; HSA.thinkAt = 0;
    MPREV.hs = null;
    const seats = (o.seats && o.seats.length) ? o.seats.slice() : mgSeats(ai);
    HSA.game = HSE.createGame(seats);
    go('scHs');
    renderHs();
    if (!o.tour && PROF && !PROF.hsTutoSeen) openMTuto('hs', 0);
  }

  function hsSubmit(act) {
    if (HSA.on) { hsLocalAct('s1', act); return; }
    if (MAR.spec || !MAR.seat) return;
    if (MAR.host) { mHostAct(MAR.seat, act); return; }
    Net.sendRoom({ t: 'mact', from: Net.SID, act });
    renderHs();
  }

  function hsLocalAct(seat, act) {
    const g = HSA.game;
    if (!g) return;
    let r = null;
    if (g.phase === 'reveal') r = HSE.chooseReveal(g, seat, act.idx);
    else if (g.phase === 'bet1' || g.phase === 'bet2') r = HSE.betAct(g, seat, act);
    else if (g.phase === 'hitstay') r = HSE.hitStayAct(g, seat, act);
    if (!r) return;
    if (!r.ok) { toast(r.err, true); return; }
    hsSfxAct(act);
    HSA.thinkKey = '';
    renderHs();
  }

  function hsSfxAct(act) {
    if (!act) return;
    if (act.type === 'fold') hsSfxStay();
    else if (act.type === 'hit') hsSfxHit();
    else if (act.type === 'stay') hsSfxStay();
    else if (act.type === 'reveal') hsSfxCard();
    else hsSfxChip();
  }

  /** 한 단계씩만 생각하게 하는 타이머 */
  function hsThink(now, key, delay) {
    if (HSA.thinkKey !== key) { HSA.thinkKey = key; HSA.thinkAt = now + delay; return false; }
    return now >= HSA.thinkAt;
  }

  function hsAITick(now) {
    const g = HSA.game;
    if (!g || HSA.ended || !HSA.on) return;
    let acted = false;
    if (g.phase === 'roll' && now >= g.dieAt) {
      HSE.beginReveal(g, now);
      HSA.thinkKey = '';
      acted = true;
    }
    if (g.phase === 'reveal') {
      const open = g.order.filter((s) => s !== 's1' && g.revIdx[s] == null);
      if (open.length && hsThink(now, 'reveal' + g.round, 700 + Math.random() * 700)) {
        open.forEach((s) => HSE.chooseReveal(g, s, HSE.aiChooseReveal(g, s, HSA.level)));
        HSA.thinkKey = '';
        acted = true;
      }
      if (g.phase === 'reveal' && g.chooseUntil && now >= g.chooseUntil) { HSE.autoReveal(g); acted = true; }
    }
    if (g.phase === 'bet1' || g.phase === 'bet2') {
      const a = g.bet.actor;
      if (a && a !== 's1') {
        if (hsThink(now, 'bet' + g.round + g.phase + a, 720 + Math.random() * 620)) {
          const act = HSE.aiBet(g, a, HSA.level) || HSE.autoBet(g, a);
          HSE.betAct(g, a, act);
          hsSfxAct(act);
          HSA.thinkKey = '';
          acted = true;
        }
      } else if (a === 's1' && g.actUntil && now >= g.actUntil) {
        const act = HSE.autoBet(g, a);
        if (act) { HSE.betAct(g, a, act); HSA.thinkKey = ''; acted = true; }
      }
    }
    if (g.phase === 'hitstay') {
      const a = g.hs.actor;
      if (a && a !== 's1') {
        if (hsThink(now, 'hs' + g.round + g.hs.cycle + a, 620 + Math.random() * 560)) {
          const act = HSE.aiHitStay(g, a, HSA.level);
          HSE.hitStayAct(g, a, act);
          hsSfxAct(act);
          HSA.thinkKey = '';
          acted = true;
        }
      } else if (a === 's1' && g.actUntil && now >= g.actUntil) {
        HSE.hitStayAct(g, a, { type: 'stay' });
        HSA.thinkKey = '';
        acted = true;
      }
    }
    if (g.phase === 'showdown' && now >= (g.nextAt || 0)) {
      HSE.nextRound(g, now);
      HSA.thinkKey = '';
      acted = true;
      if (g.phase === 'over') { finishHsAI(); return; }
    }
    if (acted) renderHs();
    else if (g.phase === 'roll' || g.phase === 'showdown') renderHs();
  }

  function finishHsAI() {
    const g = HSA.game;
    if (!g || !g.over || HSA.ended) return;
    HSA.ended = true;
    renderHs();
    if (!HSA.recorded) { HSA.recorded = true; mRecordMine(); }
    sfx.over();
    if (TOUR.on && TOUR.phase === 'main') { mgEndSequence('hs', hsView(), 's1', () => tourMainDone('hs', hsView())); return; }
    mgEndSequence('hs', hsView(), 's1', mShowResult);
  }

  /* ---------------------------------------------------------
     공용 연출 — 배지 · 칩이 날아간다
     --------------------------------------------------------- */
  /* 카드(큐브) 비행 — 중앙에서 좌석으로, 좌석에서 중앙으로 (사물 액션 전용) */
  function mgFlyCard(layerSel, fromEl, toEl, text, tone) {
    const layer = document.querySelector(layerSel);
    if (!layer || !fromEl || !toEl) return;
    const a = fromEl.getBoundingClientRect(), b = toEl.getBoundingClientRect();
    if (!a.width || !b.width) return;
    const w = 46, h = 60;
    const el = document.createElement('i');
    el.className = 'flycard';
    el.textContent = text == null ? '' : String(text);
    el.style.width = w + 'px'; el.style.height = h + 'px';
    el.style.fontSize = '19px';
    el.style.color = tone === 'green' ? '#dff2e6' : '#f6d9cf';
    el.style.background = tone === 'green' ? 'linear-gradient(165deg,#1f2f2b,#121a1c)' : 'linear-gradient(165deg,#31262d,#171b21)';
    el.style.border = '1px solid ' + (tone === 'green' ? 'rgba(110,199,155,.5)' : 'rgba(221,123,106,.5)');
    const sx = a.left + a.width / 2 - w / 2, sy = a.top + a.height / 2 - h / 2;
    el.style.left = sx + 'px';
    el.style.top = sy + 'px';
    layer.appendChild(el);
    const dx = (b.left + b.width / 2 - w / 2) - sx;
    const dy = (b.top + b.height / 2 - h / 2) - sy;
    const anim = el.animate([
      { transform: 'translate(0,0) scale(.94) rotate(0deg)', opacity: .95, offset: 0 },
      { transform: `translate(${dx * 0.5}px, ${dy * 0.5 - 34}px) scale(1.12) rotate(-7deg)`, opacity: 1, offset: .55 },
      { transform: `translate(${dx}px, ${dy}px) scale(.9) rotate(5deg)`, opacity: .9 },
    ], { duration: 620, easing: 'cubic-bezier(.3,.75,.3,1)', fill: 'forwards' });
    const drop = () => el.remove();
    anim.onfinish = drop;
    setTimeout(drop, 1600);
  }

  function mgFlyBadge(layerSel, fromEl, toEl, text, kind) {
    const layer = document.querySelector(layerSel);
    if (!layer || !fromEl || !toEl) return;
    const a = fromEl.getBoundingClientRect(), b = toEl.getBoundingClientRect();
    if (!a.width || !b.width) return;
    const el = document.createElement('i');
    el.className = 'flychip ' + (kind === 'chip' ? 'c-gold' : 'c-brass');
    el.textContent = text;
    el.style.left = (a.left + a.width / 2 - 10) + 'px';
    el.style.top = (a.top + a.height / 2 - 10) + 'px';
    el.style.width = 'auto'; el.style.height = 'auto';
    el.style.padding = '4px 9px'; el.style.borderRadius = '99px';
    el.style.fontSize = '11px'; el.style.fontWeight = '800';
    el.style.background = kind === 'chip' ? 'radial-gradient(circle at 35% 30%,#f2d9a3,#b1903f)' : 'linear-gradient(160deg,#edd4a4,#c9a25f)';
    el.style.color = '#221a0c'; el.style.border = '1px solid rgba(0,0,0,.35)';
    layer.appendChild(el);
    const dx = (b.left + b.width / 2 - 10) - (a.left + a.width / 2 - 10);
    const dy = (b.top + b.height / 2 - 10) - (a.top + a.height / 2 - 10);
    const anim = el.animate([
      { transform: 'translate(0,0) scale(.7)', opacity: 0 },
      { transform: 'translate(0,0) scale(1)', opacity: 1, offset: 0.15 },
      { transform: `translate(${dx * 0.5}px, ${dy * 0.5 - 46}px) scale(1.1)`, opacity: 1, offset: 0.6 },
      { transform: `translate(${dx}px, ${dy}px) scale(.9)`, opacity: 0.9 },
    ], { duration: 720, easing: 'cubic-bezier(.3,.75,.3,1)', fill: 'forwards' });
    anim.onfinish = () => el.remove();
  }

  /* ---------------------------------------------------------
     방장 · 참가자 — 실시간 진행
     --------------------------------------------------------- */
  function taHostTick(now) {
    const a = MAR.auth, g = a && a.g;
    if (!g || g.phase === 'over') return;
    if (g.phase === 'intro' && now >= g.introUntil) {
      TAE.beginAuction(g, now);
      mBroadcast();
      return;
    }
    if (g.phase === 'auction') {
      const before = g.phase;
      TAE.tick(g, now);
      if (before === 'auction' && g.phase === 'reveal' && g.result) {
        const who = (a.seats.find((s) => s && s.seat === g.result.winner) || {}).nick || '';
        if (g.result.void) chatSys(`ROUND ${g.result.round} — 유찰 (동일 시간 입찰)`);
        else if (who) chatSys(`ROUND ${g.result.round} — ${who} +1점 (${taFmt((g.result.spent || {})[g.result.winner] | 0)}초)`);
      }
    }
    if (g.phase === 'reveal' && now >= (g.nextAt || 0)) {
      TAE.nextRound(g, now);
      if (g.phase === 'over') { mHostFinish(); return; }
      mBroadcast();
      return;
    }
    if (now - (MAR.lastTaPub || 0) >= 170) {
      MAR.lastTaPub = now;
      mBroadcast();
    }
    /* 내 시간은 참가자별 개인 채널로 — 초당 3회면 게이지가 매끄럽다 */
    if (now - (MAR.lastTaPriv || 0) >= 330) {
      MAR.lastTaPriv = now;
      mSendTaTimes();
    }
  }

  function hsHostTick(now) {
    const a = MAR.auth, g = a && a.g;
    if (!g || g.phase === 'over') return;
    let acted = false;
    if (g.phase === 'roll' && now >= g.dieAt) { HSE.beginReveal(g, now); acted = true; }
    if (g.phase === 'reveal' && g.chooseUntil && now >= g.chooseUntil) { HSE.autoReveal(g); acted = true; }
    if ((g.phase === 'bet1' || g.phase === 'bet2') && g.bet.actor && g.actUntil && now >= g.actUntil) {
      const seat = g.bet.actor;
      const act = HSE.autoBet(g, seat);
      if (act) {
        HSE.betAct(g, seat, act);
        acted = true;
        const who = (a.seats.find((s) => s && s.seat === seat) || {}).nick || seat;
        chatSys(`${who}님 시간 초과 — 자동 ${act.type === 'check' ? '체크' : act.type === 'call' ? '콜' : '포기'}`);
      }
    }
    if (g.phase === 'hitstay' && g.hs.actor && g.actUntil && now >= g.actUntil) {
      const seat = g.hs.actor;
      HSE.hitStayAct(g, seat, { type: 'stay' });
      acted = true;
    }
    if (g.phase === 'showdown' && now >= (g.nextAt || 0)) {
      HSE.nextRound(g, now);
      acted = true;
      if (g.phase === 'over') { mHostFinish(); return; }
    }
    if (acted) mBroadcast();
  }

  function mSendTaTimes() {
    const a = MAR.auth;
    if (!a || !a.g || a.game !== 'ta') return;
    const g = a.g;
    a.seats.forEach((s) => {
      if (!s) return;
      const payload = {
        t: 'taTime', at: Date.now(),
        holding: !!g.holding[s.seat],
        frozen: !!g.frozen[s.seat],
        canPress: (g.phase === 'auction' || g.phase === 'intro') && !g.holding[s.seat] && !g.frozen[s.seat] && (g.left[s.seat] | 0) > 0,
        phase: g.phase,
      };
      if (s.sid === Net.SID) { if (s.seat === MAR.seat) MAR.myTime = payload; }
      else Net.sendDirect(s.sid, payload);
    });
  }

  function mSendHsHands() {
    const a = MAR.auth;
    if (!a || !a.g || a.game !== 'hs') return;
    const g = a.g;
    a.seats.forEach((s) => {
      if (!s) return;
      const payload = { t: 'hsHand', hand: (g.hands[s.seat] || []).slice(), round: g.round, phase: g.phase };
      if (s.sid === Net.SID) { if (s.seat === MAR.seat) MAR.myHand = payload.hand; }
      else Net.sendDirect(s.sid, payload);
    });
  }

  /* ---------------------------------------------------------
     전적 · 결과 · 복기 — 시간 경매 · HIT, STAY
     --------------------------------------------------------- */
  let TA_LAST_REC = null;
  let HS_LAST_REC = null;

  function recordTa(mode, v, seat) {
    if (!PROF || !v || !v.over) return;
    const t = PROF.ta;
    const rows = v.over.ranking || [];
    const mine = rows.find((r) => r.seat === seat);
    if (!mine) return;
    t.played += 1;
    if (mine.rank === 1) t.wins += 1;
    if (mine.rank <= 3) t.top3 += 1;
    t.pointSum = (t.pointSum | 0) + mine.points;
    if (mine.points > (t.bestPoints | 0)) t.bestPoints = mine.points;
    if (mine.left > (t.bestLeft | 0)) t.bestLeft = mine.left;
    if (mine.rank === 1) { t.streak = (t.streak | 0) + 1; t.bestStreak = Math.max(t.bestStreak | 0, t.streak); }
    else t.streak = 0;
    t.recent.unshift({
      m: mode, rank: mine.rank, pts: mine.points, left: mine.left, at: Date.now(), p: v.order.length,
      names: Object.assign({}, v.names),
      rows: rows.map((r) => ({ seat: r.seat, nick: r.nick, pts: r.points, left: r.left, rank: r.rank })),
      rounds: (v.log || []).map((e) => ({
        r: e.round, w: e.winner || null, tie: !!e.tie,
        spent: Object.assign({}, e.spent || {}),
        pts: Object.assign({}, e.points || {}),
        left: Object.assign({}, e.left || {}),
      })),
    });
    t.recent = t.recent.slice(0, 10);
    TA_LAST_REC = t.recent[0];
    saveProfile();
    if (screen === 'scHome') renderHome();
  }

  function recordHs(mode, v, seat) {
    if (!PROF || !v || !v.over) return;
    const t = PROF.hs;
    const rows = v.over.ranking || [];
    const mine = rows.find((r) => r.seat === seat);
    if (!mine) return;
    t.played += 1;
    if (mine.rank === 1) t.wins += 1;
    if (mine.rank <= 2) t.top2 += 1;
    t.chipsSum = (t.chipsSum | 0) + mine.chips;
    if (mine.chips > (t.bestChips | 0)) t.bestChips = mine.chips;
    t.roundSum = (t.roundSum | 0) + (v.over.rounds | 0);
    /* 쇼다운에서 한계에 가장 가까웠던 판 */
    let closest = null;
    (v.log || []).forEach((e) => {
      if (e.type !== 'showdown') return;
      const me = (e.rows || []).find((r) => r.seat === seat);
      if (me && !me.bust && e.limit != null) {
        const gap = (e.limit | 0) - (me.sum | 0);
        if (gap >= 0 && (closest == null || gap < closest)) closest = gap;
      }
      if (me && me.bust) t.bust = (t.bust | 0) + 1;
    });
    if (closest != null && (t.closest == null || closest < t.closest)) t.closest = closest;
    if (mine.rank === 1) { t.streak = (t.streak | 0) + 1; t.bestStreak = Math.max(t.bestStreak | 0, t.streak); }
    else t.streak = 0;
    t.recent.unshift({
      m: mode, rank: mine.rank, chips: mine.chips, at: Date.now(), p: v.order.length,
      rounds: v.over.rounds | 0, reason: v.over.reason || '',
      names: Object.assign({}, v.names),
      ranking: rows.map((r) => ({ seat: r.seat, nick: r.nick, chips: r.chips })),
      log: (v.log || []).filter((e) => e.type === 'showdown' || e.type === 'foldwin').slice(0, 20).map((e) => ({
        r: e.round, limit: e.limit, pot: e.pot,
        win: (e.winners || []).slice(),
        rows: (e.rows || []).map((r) => ({ seat: r.seat, cards: (r.cards || []).slice(0, 12), sum: r.sum, count: r.count, bust: !!r.bust })),
      })),
    });
    t.recent = t.recent.slice(0, 10);
    HS_LAST_REC = t.recent[0];
    saveProfile();
    if (screen === 'scHome') renderHome();
  }

  function showTaResult(v, seat) {
    if (!v || !v.over) return;
    const rows = v.over.ranking || [];
    const mine = rows.find((r) => r.seat === seat);
    const hero = $('#taResHero');
    if (hero) hero.className = 'result-hero ta-res-hero' + (mine && mine.rank === 1 ? ' win' : '');
    $('#taResBadge').textContent = mine ? (mine.rank === 1 ? '1위 · 우승' : mine.rank + '위') : '종료';
    $('#taResTitle').textContent = mine ? `${mine.points}점` : '—';
    $('#taResSub').textContent = `${v.order.length}인 · ${v.round}라운드 · 남은 시간 ${taFmt(mine ? mine.left : 0)}초`;
    const t = PROF.ta;
    const lines = [
      { lab: '쓴 시간 합계', val: mine ? `${taFmt((v.startMs || 100000) - mine.left)}초` : '', cls: '' },
      { lab: '라운드 승리', val: `${t.wins ? '' : ''}${mine ? (v.log || []).filter((e) => e.winner === seat).length : 0}회`, cls: '' },
      { lab: '통산 1위', val: `${t.wins} / ${t.played}판`, cls: '' },
      { lab: '평균 승점', val: `${t.played ? (Math.round(((t.pointSum | 0) / t.played) * 10) / 10) : 0}점`, cls: '' },
    ];
    $('#taResBody').innerHTML = mgReasonLine(mgEndInfo('ta', v, seat).why)
      + `<div class="ma-ranks">${rows.map((r) => `<div class="ma-rank ${r.seat === seat ? 'me' : ''}">
        <span class="mr1">${r.rank}</span>
        <span class="mr2"><b>${esc(r.nick)}${r.seat === seat ? ' (나)' : ''}</b><span>남은 ${taFmt(r.left)}초 · 사용 ${taFmt((v.startMs || 100000) - r.left)}초</span></span>
        <span class="mr3">${r.wins}승</span>
        <span class="mr4">${r.points}점</span>
      </div>`).join('')}</div>
      ${lines.map((l) => `<div class="rb-line ${l.cls}"><span>${l.lab}</span><b>${esc(l.val)}</b></div>`).join('')}`;
    const rv = $('#taResReview');
    if (rv) rv.hidden = false;
    openModal('modalTaResult');
    sfx.over();
  }

  function showHsResult(v, seat) {
    if (!v || !v.over) return;
    const rows = v.over.ranking || [];
    const mine = rows.find((r) => r.seat === seat);
    const hero = $('#hsResHero');
    if (hero) hero.className = 'result-hero hs-res-hero' + (mine && mine.rank === 1 ? ' win' : '');
    $('#hsResBadge').textContent = mine ? (mine.rank === 1 ? (v.over.reason === 'last' ? '최후 1인 · 우승' : '우승') : mine.rank + '위') : '종료';
    $('#hsResTitle').textContent = mine ? `${mine.chips}칩` : '—';
    $('#hsResSub').textContent = `${v.order.length}인 · ${v.over.rounds}라운드${v.over.reason === 'rounds' ? ' (라운드 종료)' : ''}`;
    const t = PROF.hs;
    const lines = [
      { lab: '탈락', val: v.over.out && v.over.out.indexOf(seat) >= 0 ? '탈락' : (mine && mine.alive ? '생존' : '—'), cls: '' },
      { lab: '가장 가까웠던 쇼다운', val: t.closest == null ? '—' : `한계까지 ${t.closest}`, cls: '' },
      { lab: '통산 우승', val: `${t.wins} / ${t.played}판`, cls: '' },
      { lab: '최고 칩', val: `${t.bestChips | 0}칩`, cls: '' },
    ];
    $('#hsResBody').innerHTML = mgReasonLine(mgEndInfo('hs', v, seat).why)
      + `<div class="ma-ranks">${rows.map((r) => `<div class="ma-rank ${r.seat === seat ? 'me' : ''}">
        <span class="mr1">${r.rank}</span>
        <span class="mr2"><b>${esc(r.nick)}${r.seat === seat ? ' (나)' : ''}</b><span>${r.alive ? '생존' : '탈락'}</span></span>
        <span class="mr3"></span>
        <span class="mr4">${r.chips}칩</span>
      </div>`).join('')}</div>
      ${lines.map((l) => `<div class="rb-line ${l.cls}"><span>${l.lab}</span><b>${esc(l.val)}</b></div>`).join('')}`;
    const rv = $('#hsResReview');
    if (rv) rv.hidden = !(t.recent.length);
    openModal('modalHsResult');
    sfx.over();
  }

  function openTaReview(rec) {
    if (!rec) return;
    const head = $('#reviewHead');
    const body = $('#reviewBody');
    const names = rec.names || {};
    const rows = (rec.rows || []).slice().sort((x, y) => (x.rank | 0) - (y.rank | 0));
    const order = rows.map((r) => r.seat);
    if (head) {
      head.innerHTML = `<b class="rv-badge ${rec.rank === 1 ? 'win' : ''}">${rec.rank}위 · ${rec.pts}점</b>
        <span class="rv-sub">${rec.m === 'ai' ? 'AI 다인전' : '다인전'} · ${rec.p}인 · ${fmtAt(rec.at)}</span>`;
    }
    const grid3 = 'display:grid;grid-template-columns:44px minmax(0,1fr) 86px 54px;gap:0 8px;align-items:center;padding:5px 8px;border-radius:7px';
    const gridN = `display:grid;grid-template-columns:44px repeat(${Math.max(1, order.length)}, minmax(0,1fr));gap:0 6px;align-items:center;padding:4px 8px;border-radius:6px`;
    body.innerHTML = `<div class="ma-ranks">${rows.map((r) => `<div class="ma-rank">
        <span class="mr1">${r.rank}</span>
        <span class="mr2"><b>${esc(names[r.seat] || r.seat)}</b><span>남은 ${taFmt(r.left)}초</span></span>
        <span class="mr3"></span>
        <span class="mr4">${r.pts}점</span>
      </div>`).join('')}</div>
      <div style="display:flex;flex-direction:column;gap:2px;margin-top:10px">
        <div style="color:var(--dim);font-size:10px;font-weight:800;letter-spacing:.1em;padding:0 8px 4px">라운드별 결과</div>
        <div style="${grid3};color:var(--faint);font-size:9.5px;font-weight:800;letter-spacing:.06em"><span>R</span><span>승자</span><span>쓴 시간</span><span style="text-align:right">누적</span></div>
        ${(rec.rounds || []).map((e) => `<div style="${grid3};background:rgba(255,255,255,.02);font-size:11px">
          <span style="color:var(--dim);font-weight:800">${e.r}</span>
          <span style="color:#e8ddc7;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${e.w ? esc(names[e.w] || e.w) + (e.tie ? ' (동률)' : '') : '없음'}</span>
          <span style="color:#cdbfa2;font-variant-numeric:tabular-nums">${e.w ? taFmt((e.spent || {})[e.w] | 0) + '초' : '—'}</span>
          <span style="text-align:right;color:var(--dim);font-variant-numeric:tabular-nums">${e.w ? ((e.pts || {})[e.w] | 0) + '점' : '—'}</span>
        </div>`).join('')}
      </div>
      <div style="display:flex;flex-direction:column;gap:2px;margin-top:12px">
        <div style="color:var(--dim);font-size:10px;font-weight:800;letter-spacing:.1em;padding:0 8px 4px">라운드별 각자 쓴 시간</div>
        <div style="${gridN};color:var(--faint);font-size:9.5px;font-weight:800"><span>R</span>${order.map((s) => `<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc((names[s] || s).slice(0, 5))}</span>`).join('')}</div>
        ${(rec.rounds || []).map((e) => `<div style="${gridN};background:rgba(255,255,255,.02);font-size:10.5px;font-variant-numeric:tabular-nums">
          <span style="color:var(--dim);font-weight:800">${e.r}</span>
          ${order.map((s) => `<span style="color:${e.w === s ? '#f6e6c6' : 'var(--ink-2)'};font-weight:${e.w === s ? '800' : '600'}">${taFmt((e.spent || {})[s] | 0)}</span>`).join('')}
        </div>`).join('')}
      </div>`;
    openModal('modalReview');
  }

  function openHsReview(rec) {
    if (!rec) return;
    const head = $('#reviewHead');
    const body = $('#reviewBody');
    const names = rec.names || {};
    if (head) {
      head.innerHTML = `<b class="rv-badge ${rec.rank === 1 ? 'win' : ''}">${rec.rank}위 · ${rec.chips}칩</b>
        <span class="rv-sub">${rec.m === 'ai' ? 'AI 다인전' : '다인전'} · ${rec.p}인 · ${rec.rounds}라운드 · ${fmtAt(rec.at)}</span>`;
    }
    body.innerHTML = `<div class="ma-ranks">${(rec.ranking || []).map((r) => `<div class="ma-rank">
        <span class="mr1">${r.chips}</span>
        <span class="mr2"><b>${esc(names[r.seat] || r.seat)}</b><span>${(rec.log || []).length}라운드</span></span>
        <span class="mr3"></span><span class="mr4">${r.chips}칩</span>
      </div>`).join('')}</div>
      <div class="rv-moves">${(rec.log || []).map((e) => `<div class="rv-mv" style="flex-direction:column;align-items:stretch;gap:4px">
        <div style="display:flex;align-items:center;gap:8px">
          <span class="rv-mv-n">${e.r}</span>
          <span style="font-size:11px;color:var(--dim)">한계 ${e.limit} · 팟 ${e.pot}칩 · ${(e.win || []).map((s) => esc(names[s] || s)).join(', ')}</span>
        </div>
        ${(e.rows || []).map((r) => `<div class="hsshow" style="max-width:none;padding:5px 8px">
          <div class="hsw-row ${(e.win || []).indexOf(r.seat) >= 0 ? 'win' : ''} ${r.bust ? 'bust' : ''}">
            <span class="hsw-nm">${esc(names[r.seat] || r.seat)}</span>
            <span class="hsw-cards">${(r.cards || []).map((c) => hsCard(c)).join('')}</span>
            <span class="hsw-sum">${r.sum}</span>
            <span class="hsw-tag">${r.bust ? '초과' : r.count + '장'}</span>
          </div></div>`).join('')}
      </div>`).join('')}</div>`;
    openModal('modalReview');
  }

  /* ---------------------------------------------------------
     통계 블록
     --------------------------------------------------------- */
  function statBlocksTA() {
    const t = PROF.ta;
    const avg = t.played ? Math.round(((t.pointSum | 0) / t.played) * 10) / 10 : 0;
    const rows = [];
    rows.push(`<div class="st-hero">
      <div class="st-cell"><span>총 판수</span><b>${t.played}</b></div>
      <div class="st-cell"><span>1위</span><b>${t.wins}</b></div>
      <div class="st-cell"><span>평균 승점</span><b>${avg}</b></div>
      <div class="st-cell"><span>최다 승점</span><b>${t.bestPoints | 0}</b></div>
    </div>`);
    rows.push(`<div class="st-block"><h3>시간 운영 <em>시간 경매</em></h3>
      <div class="st-hero">
        <div class="st-cell"><span>1위 비율</span><b>${t.played ? Math.round((t.wins / t.played) * 100) : 0}%</b></div>
        <div class="st-cell"><span>3위 이내</span><b>${t.top3 | 0}</b></div>
        <div class="st-cell"><span>최다 잔여 시간</span><b>${taFmt(t.bestLeft | 0)}초</b></div>
        <div class="st-cell"><span>현재 연속 1위</span><b>${t.streak | 0}</b></div>
      </div></div>`);
    const rec = (t.recent || []).slice(0, 8);
    rows.push(`<div class="st-block"><h3>최근 경기 <em>${rec.length ? '최근 ' + rec.length + '판 · 복기 가능' : ''}</em></h3>
      <div class="st-recent">${rec.length ? rec.map((r, i) => `<div class="sr-line">
        <span class="srl-res ${r.rank === 1 ? 'w' : r.rank <= 3 ? 'd' : 'l'}">${r.rank}위</span>
        <span class="srl-mode">${r.m === 'ai' ? 'AI' : '다인전'}</span>
        <span class="srl-score">${r.pts}점 · ${r.p}인</span>
        <span class="srl-at">${fmtAt(r.at)}</span>
        <button class="srl-rev" type="button" data-tareview="${i}">복기</button>
      </div>`).join('') : '<div class="st-empty">아직 시간 경매 기록이 없습니다. 다인전에서 한 판 해 보세요.</div>'}</div></div>`);
    return rows.join('');
  }

  function statBlocksHS() {
    const t = PROF.hs;
    const avg = t.played ? Math.round((t.chipsSum | 0) / t.played) : 0;
    const rows = [];
    rows.push(`<div class="st-hero">
      <div class="st-cell"><span>총 판수</span><b>${t.played}</b></div>
      <div class="st-cell"><span>우승</span><b>${t.wins}</b></div>
      <div class="st-cell"><span>평균 칩</span><b>${avg}</b></div>
      <div class="st-cell"><span>최고 칩</span><b>${t.bestChips | 0}</b></div>
    </div>`);
    rows.push(`<div class="st-block"><h3>한계 감각 <em>HIT, STAY</em></h3>
      <div class="st-hero">
        <div class="st-cell"><span>승률</span><b>${t.played ? Math.round((t.wins / t.played) * 100) : 0}%</b></div>
        <div class="st-cell"><span>2위 이내</span><b>${t.top2 | 0}</b></div>
        <div class="st-cell"><span>최고 근접</span><b>${t.closest == null ? '—' : t.closest}</b></div>
        <div class="st-cell"><span>버스트</span><b>${t.bust | 0}회</b></div>
      </div></div>`);
    const rec = (t.recent || []).slice(0, 8);
    rows.push(`<div class="st-block"><h3>최근 경기 <em>${rec.length ? '최근 ' + rec.length + '판 · 복기 가능' : ''}</em></h3>
      <div class="st-recent">${rec.length ? rec.map((r, i) => `<div class="sr-line">
        <span class="srl-res ${r.rank === 1 ? 'w' : r.rank <= 2 ? 'd' : 'l'}">${r.rank}위</span>
        <span class="srl-mode">${r.m === 'ai' ? 'AI' : '다인전'}</span>
        <span class="srl-score">${r.chips}칩 · ${r.rounds}R</span>
        <span class="srl-at">${fmtAt(r.at)}</span>
        <button class="srl-rev" type="button" data-hsreview="${i}">복기</button>
      </div>`).join('') : '<div class="st-empty">아직 HIT, STAY 기록이 없습니다. 다인전에서 한 판 해 보세요.</div>'}</div></div>`);
    return rows.join('');
  }

  /* ---------------------------------------------------------
     튜토리얼 · 게임 방법
     --------------------------------------------------------- */
  const TA_TUTO = [
    {
      h: '100초를 들고 7라운드',
      body: `<div class="tuto-hero"><span class="sp-handcard big">100</span><span style="font-size:18px;color:var(--dim)">초</span>
        <span class="rv-tile" style="width:44px;background:rgba(216,182,120,.14);border:1px solid rgba(216,182,120,.3);color:#f4e3c0">+1</span></div>
        <h3>가진 시간이 곧 자본</h3>
        <p>모두 <b>100초</b>로 시작해 <b>7라운드</b>를 겨룹니다. 라운드마다 가장 많이 쓴 사람이 <b>승점 1점</b>.<br>
        시간은 <b>0.1초 단위</b>로 기록되고, 다 쓴 사람은 그 뒤로 입찰할 수 없습니다.</p>`,
    },
    {
      h: '카운트다운 동안 잡고 대기',
      body: `<div class="tuto-hero"><span class="matile">3</span><span class="matile">2</span><span class="matile">1</span>
        <span style="color:var(--dim)">→</span><span class="matile cnt">차감 시작</span></div>
        <h3>잡고 넘겨야 그 라운드에 참가</h3>
        <p>라운드가 시작되면 모두 <b>버튼을 누른 채</b> 카운트다운을 기다립니다. <b>카운트다운이 끝나는 순간 잡고 있는 사람만</b> 그 라운드 경매에 참가합니다.<br>
        <b>카운트다운 안에 손을 떼거나</b> 아예 잡지 않았다면 그 라운드는 <b>미참여(포기)</b>입니다. 경매가 시작된 뒤에 늦게 누르는 것은 <b>막힙니다</b>.</p>`,
    },
    {
      h: '누르고 버티기',
      body: `<div class="tuto-hero"><span class="matile">버티는 중</span><span style="color:var(--dim)">→</span><span class="matile canc">0.1초씩</span></div>
        <h3>버틴 만큼 내 시간이 깎인다</h3>
        <p>버튼을 잡고 있는 동안 내 시간이 <b>0.1초 단위로</b> 줄어듭니다.<br>
        손을 떼면 <b>그 순간의 시간이 내 입찰로 확정</b>되고, 그 라운드에서는 다시 누를 수 없습니다.</p>`,
    },
    {
      h: '혼자 남아도 손을 떼야 낙찰',
      body: `<div class="tuto-hero"><span class="matile">나 혼자 버티는 중</span><span style="color:var(--dim)">→</span><span class="matile cnt">손을 떼면 낙찰</span></div>
        <h3>라운드는 저절로 끝나지 않는다</h3>
        <p>라운드에 <b>제한 시간이 없습니다</b>. 마지막 입찰자가 낙찰될 때까지 전광판 초는 계속 올라갑니다.<br>
        <b>혼자 남았더라도</b> 그 사람이 버튼에서 <b>손을 떼는 순간</b>(또는 잔여 시간을 다 쓰는 순간)에야 낙찰이 확정됩니다.<br>
        누가 포기했는지, 혼자인지도 진행 중에는 보이지 않습니다.</p>`,
    },
    {
      h: '낙찰 시간 + 낙찰자 공개',
      body: `<div class="tuto-hero"><span class="matile">ROUND 3 · 8.4초</span><span class="matile cnt">낙찰자 +1</span><span class="matile canc">남은 시간 ?</span></div>
        <h3>라운드가 끝나면 둘만 보인다</h3>
        <p>라운드가 끝나면 <b>이번 라운드 낙찰 시간(예: 8.4초)</b>과 <b>누가 승점을 얻었는지(낙찰자)</b>가 공개됩니다.<br>
        <b>각자의 남은 시간</b>과 <b>개별 참여·포기 여부</b>는 게임이 완전히 끝날 때까지 비공개입니다.</p>`,
    },
    {
      h: '0.1초까지 같으면 유찰',
      body: `<div class="tuto-hero"><span class="matile">5.0초</span><span class="matile">5.0초</span><span class="matile canc">유찰</span></div>
        <h3>같은 시간은 아무도 못 받는다</h3>
        <p>가장 많이 쓴 시간이 <b>0.1초 단위까지 겹치면</b> 그 라운드의 승리 표식은 <b>유찰</b> — <b>"0.1초 동률 — 유찰"</b>만 표시되고 아무도 받지 못합니다.<br>
        누가 참여했는지도 공개되지 않습니다.</p>`,
    },
    {
      h: '7라운드 뒤 우승',
      body: `<div class="tuto-hero"><span class="matile cnt">5점</span><span class="matile">4점</span><span class="matile">2점</span></div>
        <h3>승점이 가장 높은 사람</h3>
        <p>7라운드가 끝나면 <b>승점</b>으로 순위를 정하고, 승점이 같으면 <b>남은 시간이 많은 쪽</b>이 위입니다.<br>
        매 라운드 얼마를 쓸지가 전부입니다 — 아끼면 지고, 몰아 쓰면 다음 라운드가 없습니다.</p>`,
    },
  ];

  const HS_TUTO = [
    {
      h: '한계 숫자는 주사위',
      body: `<div class="tuto-hero"><span class="sp-mini-seed" style="width:44px;height:44px;font-size:18px">8</span>
        <span class="rv-tile" style="width:44px;height:44px">5</span><span class="rv-tile" style="width:44px;height:44px">12</span></div>
        <h3>5~12, 이번 라운드의 목표</h3>
        <p>매 라운드 기본 베팅을 낸 뒤 딜러가 <b>8면체 주사위</b>를 굴려 <b>한계 숫자(5~12)</b>를 정합니다.<br>
        카드 합이 이 숫자에 <b>가까울수록</b> 좋습니다.</p>`,
    },
    {
      h: '3장 받고 1장 공개',
      body: `<div class="tuto-hero"><span class="hscard big">4</span><span class="hscard big up">6</span><span class="hscard back big">?</span></div>
        <h3>한 장만 보여 준다</h3>
        <p>1~7과 <b>-1</b>로 이루어진 <b>35장</b>에서 3장을 비공개로 받고, 그중 <b>1장을 골라 전체 공개</b>합니다.<br>
        나머지 2장은 쇼다운까지 나만 압니다.</p>`,
    },
    {
      h: '1차 베팅 — 콜 · 레이즈 · 포기',
      body: `<div class="tuto-hero"><span class="matile">콜</span><span class="matile">레이즈</span><span class="matile canc">포기</span></div>
        <h3>판돈을 올려도, 최저 보유자까지만</h3>
        <p>선부터 시계방향으로 베팅합니다. 한 사람이 걸 수 있는 <b>최대 칩</b>은 <b>생존자 중 가장 적은 보유 칩</b>입니다(UI에 표시).<br>
        모두 같은 칩을 내면 1차 베팅이 끝납니다.</p>`,
    },
    {
      h: 'HIT 또는 STAY',
      body: `<div class="tuto-hero"><span class="hscard big pop">-1</span><span style="color:var(--dim)">HIT</span><span class="hscard big">6</span></div>
        <h3>한 장 더, 아니면 지키기</h3>
        <p><b>HIT</b>은 덱에서 1장을 더 받아 <b>전체 공개</b>합니다. <b>-1</b>을 받으면 합이 줄어 한계 아래로 내려올 수 있습니다.<br>
        <b>STAY</b>는 더 받지 않고 지킵니다. 모두 STAY 하거나 카드가 떨어질 때까지 돌아갑니다.</p>
        <p class="dim">공개 범위 — 처음 고른 <b>1장</b>과 <b>HIT으로 받은 모든 카드</b>는 상대·관전자에게도 <b>앞면</b>으로 보입니다. 가려지는 건 처음 받은 나머지 <b>2장</b>뿐입니다.</p>`,
    },
    {
      h: '쇼다운과 탈락',
      body: `<div class="tuto-hero"><span class="matile cnt">한계 9</span><span class="matile">8 · 승</span><span class="matile canc">11 · 초과</span></div>
        <h3>한계를 넘으면 최하위</h3>
        <p>합이 한계를 넘으면 <b>버스트</b>. 넘지 않은 사람 중 <b>한계에 가장 가까운 사람</b>이 승리하고, 같으면 <b>카드 장수가 많은 쪽</b>입니다.<br>
        칩이 <b>0개</b>가 되면 탈락 — 최후의 1인이 우승합니다.</p>`,
    },
  ];

  const TA_GUIDE_HTML = `
    <div class="tuto-hero"><span class="sp-handcard big">100</span><span class="ma-mini-chip" style="position:static"></span>
      <span class="rv-tile" style="width:46px;height:60px;background:rgba(216,182,120,.12);border:1px solid rgba(216,182,120,.28);color:#f2e2bf">+1</span></div>
    <h3>시간 경매 한눈에</h3>
    <ul class="tuto-list">
      <li><i>1</i><span><b>보유 시간</b> — 각자 <b>100초</b>. 이 시간이 곧 자본이고, 0.1초 단위로 기록됩니다. 다 쓰면 그 뒤로는 입찰할 수 없습니다.</span></li>
      <li><i>2</i><span><b>7라운드</b> — 매 라운드 <b>4초 카운트다운</b> 뒤 차감이 시작됩니다. <b>라운드 제한 시간은 없습니다</b> — 마지막 입찰자가 손을 뗄 때까지 계속됩니다.</span></li>
      <li><i>3</i><span><b>카운트다운</b> — 모두 버튼을 <b>누른 채</b> 대기합니다. <b>카운트다운이 끝날 때 잡고 있는 사람만</b> 그 라운드에 참가합니다. 떼거나 안 잡았으면 <b>미참여(포기)</b>이고, 경매 시작 뒤 늦은 참가는 <b>막힙니다</b>.</span></li>
      <li><i>4</i><span><b>확정</b> — 버티다가 손을 떼면 그 순간의 시간으로 입찰 확정. 같은 라운드에서 재입찰은 없습니다.</span></li>
      <li><i>5</i><span><b>마지막 1인도 손을 떼야 낙찰</b> — 혼자 남았더라도 자동으로 끝나지 않습니다. 그 사람이 손을 떼거나 잔여 시간을 모두 써야 전광판이 멈추고 낙찰이 확정됩니다.</span></li>
      <li><i>6</i><span><b>라운드 결과</b> — 라운드가 끝나면 <b>낙찰 시간(예: 8.4초)</b>과 <b>낙찰자(승점 +1)</b>가 공개됩니다. 각자의 <b>남은 시간</b>과 <b>참여 여부</b>는 7라운드가 끝날 때까지 비공개입니다.</span></li>
      <li><i>7</i><span><b>유찰</b> — 가장 많이 쓴 시간이 <b>0.1초 단위까지 겹치면</b> 그 라운드는 유찰. <b>"0.1초 동률 — 유찰"</b>만 표시되고 아무도 승리 표식을 받지 못합니다.</span></li>
      <li><i>8</i><span><b>승점</b> — 라운드 낙찰자 <b>+1점</b>. 7라운드 뒤 승점이 가장 높은 사람이 우승, 같으면 <b>남은 시간이 많은 쪽</b>. 최종 화면에서 전체 승점 · 남은 시간 · 순위가 <b>한꺼번에</b> 공개됩니다.</span></li>
      <li><i>9</i><span><b>멀티</b> — 방장이 <b>시각을 권위로</b> 판정합니다. 라운드 낙찰자는 그 라운드가 끝날 때 공개되고, <b>승점 · 남은 시간</b>은 7라운드가 끝날 때까지 어느 화면에도 표시되지 않습니다.</span></li>
    </ul>`;

  const HS_GUIDE_HTML = `
    <div class="tuto-hero"><span class="sp-mini-seed" style="width:44px;height:44px;font-size:17px">9</span>
      <span class="hscard big">5</span><span class="hscard big neg">-1</span><span class="hscard big">3</span></div>
    <h3>HIT, STAY 한눈에</h3>
    <ul class="tuto-list">
      <li><i>1</i><span><b>덱 35장</b> — 7이 1장, 6이 2장, 5가 3장, 4가 4장, 3이 5장, 2가 6장, 1이 7장, <b>-1</b>이 7장.</span></li>
      <li><i>2</i><span><b>시작 칩 30개</b> — 매 라운드 전원 <b>기본 베팅 1칩</b>(10라운드마다 +1)을 냅니다.</span></li>
      <li><i>3</i><span><b>한계 숫자</b> — 딜러가 <b>8면체 주사위(5~12)</b>를 굴려 이번 라운드의 목표를 정합니다.</span></li>
      <li><i>4</i><span><b>3장 → 1장 공개</b> — 3장을 받고 그중 1장을 골라 전체 공개. 나머지 2장은 쇼다운까지 비공개.</span></li>
      <li><i>5</i><span><b>1차 베팅</b> — 선부터 <b>콜 · 레이즈 · 포기</b>. 최대 베팅은 <b>생존자 중 최저 보유 칩</b>까지. 모두 같아지면 종료(1명만 남으면 기권승).</span></li>
      <li><i>6</i><span><b>HIT / STAY</b> — 선부터 돌아가며 <b>HIT</b>(카드 1장 추가 · <b>모두에게 앞면 공개</b>) 또는 <b>STAY</b>. 모두 STAY 하거나 카드가 떨어질 때까지. 공개되는 건 <b>고른 1장 + HIT 카드 전부</b>이고, 처음 받은 나머지 2장만 가려집니다.</span></li>
      <li><i>7</i><span><b>2차 베팅</b> — 다시 선부터 콜·레이즈·포기.</span></li>
      <li><i>8</i><span><b>쇼다운</b> — 합이 한계를 넘으면 <b>버스트(최하위)</b>, 전원 초과면 무승부. 넘지 않은 사람 중 <b>한계에 가장 가까운 사람</b> 승리. 동률이면 <b>카드 장수가 많은 쪽</b>, 그것도 같으면 <b>무승부 분균</b>(남는 칩은 선에 가까운 쪽).</span></li>
      <li><i>9</i><span><b>탈락</b> — 칩 0개면 탈락, <b>최후 1인</b> 우승. 선은 매 라운드 다음 생존자로 이동합니다. (20라운드까지 최후 1인이 없으면 <b>칩 순위</b>로 마칩니다.)</span></li>
    </ul>`;

  let taTutoStep = 0, hsTutoStep = 0;
  let taTutoAfter = null, hsTutoAfter = null;

  function openMTuto2(game, step, after) {
    if (game === 'hw') {
      hwTutoStep = clamp(step | 0, 0, HW_TUTO.length - 1);
      hwTutoAfter = typeof after === 'function' ? after : null;
      renderHwTuto();
      openModal('modalHwTuto');
      return;
    }
    if (game === 'ta') {
      taTutoStep = clamp(step | 0, 0, TA_TUTO.length - 1);
      taTutoAfter = typeof after === 'function' ? after : null;
      renderTaTuto();
      openModal('modalTaTuto');
    } else if (game === 'hs') {
      hsTutoStep = clamp(step | 0, 0, HS_TUTO.length - 1);
      hsTutoAfter = typeof after === 'function' ? after : null;
      renderHsTuto();
      openModal('modalHsTuto');
    }
  }
  function renderTaTuto() {
    const st = TA_TUTO[taTutoStep];
    $('#taTutoBody').innerHTML = st.body;
    $('#taTutoStep').textContent = (taTutoStep + 1) + ' / ' + TA_TUTO.length;
    $('#taTutoDots').innerHTML = TA_TUTO.map((_, i) => `<i class="${i === taTutoStep ? 'on' : ''}"></i>`).join('');
    $('#taTutoPrev').disabled = taTutoStep === 0;
    $('#taTutoNext').textContent = taTutoStep === TA_TUTO.length - 1 ? '시작하기' : '다음';
  }
  function renderHsTuto() {
    const st = HS_TUTO[hsTutoStep];
    $('#hsTutoBody').innerHTML = st.body;
    $('#hsTutoStep').textContent = (hsTutoStep + 1) + ' / ' + HS_TUTO.length;
    $('#hsTutoDots').innerHTML = HS_TUTO.map((_, i) => `<i class="${i === hsTutoStep ? 'on' : ''}"></i>`).join('');
    $('#hsTutoPrev').disabled = hsTutoStep === 0;
    $('#hsTutoNext').textContent = hsTutoStep === HS_TUTO.length - 1 ? '시작하기' : '다음';
  }
  function endMTuto2(game) {
    closeModal(game === 'ta' ? 'modalTaTuto' : 'modalHsTuto');
    if (PROF) { PROF[game === 'ta' ? 'taTutoSeen' : 'hsTutoSeen'] = true; saveProfile(); }
    sfx.tap();
    const cb = game === 'ta' ? taTutoAfter : hsTutoAfter;
    if (game === 'ta') taTutoAfter = null; else hsTutoAfter = null;
    if (cb) cb();
  }
  function openMGuide2(game) {
    if (game === 'hw') { $('#hwGuideBody').innerHTML = HW_GUIDE_HTML; openModal('modalHwGuide'); return; }
    if (game === 'ta') { $('#taGuideBody').innerHTML = TA_GUIDE_HTML; openModal('modalTaGuide'); }
    else if (game === 'hs') { $('#hsGuideBody').innerHTML = HS_GUIDE_HTML; openModal('modalHsGuide'); }
  }

  /* ---------------------------------------------------------
     전적 · 결과 · 복기
     --------------------------------------------------------- */
  function mMySeat() { return (MAA.on || SPA.on || TAA.on || HSA.on || HWA.on) ? 's1' : MAR.seat; }

  function mRecordMine() {
    if (!PROF) return;
    const seat = mMySeat();
    if (!seat) return;
    const mode = (MAA.on || SPA.on || TAA.on || HSA.on || HWA.on) ? 'ai' : 'multi';
    if (MAA.on) {
      const v = MAE.publicView(MAA.game);
      recordMa(mode, v, seat);
    } else if (SPA.on) {
      const v = SPE.publicView(SPA.game);
      v.myHand = SPA.game.hands[seat];
      recordSp(mode, v, seat);
    } else if (TAA.on) {
      recordTa(mode, TAE.publicView(TAA.game, { seat }), seat);
    } else if (HSA.on) {
      recordHs(mode, HSE.publicView(HSA.game, { seat }), seat);
    } else if (HWA.on) {
      recordHw(mode, HWE.publicView(HWA.game, { seat }), seat);
    } else if (MAR.auth && MAR.auth.g && MAR.auth.g.phase === 'over') {
      const g = MAR.auth.g;
      if (MAR.game === 'ma') recordMa(mode, MAE.publicView(g), seat);
      else if (MAR.game === 'sp') { const v = SPE.publicView(g); recordSp(mode, v, seat); }
      else if (MAR.game === 'ta') recordTa(mode, TAE.publicView(g, { seat }), seat);
      else if (MAR.game === 'hw') recordHw(mode, HWE.publicView(g, { seat }), seat);
      else recordHs(mode, HSE.publicView(g, { seat }), seat);
    } else if (MAR.pub) {
      /* 참가자(손님) — 방장이 보내 준 공개 상태로 내 전적을 남긴다 */
      if (MAR.game === 'ma' && MAR.pub.ma && MAR.pub.ma.over) recordMa(mode, MAR.pub.ma, seat);
      else if (MAR.game === 'sp' && MAR.pub.sp && MAR.pub.sp.over) recordSp(mode, MAR.pub.sp, seat);
      else if (MAR.game === 'ta' && MAR.pub.ta && MAR.pub.ta.over) recordTa(mode, taView(), seat);
      else if (MAR.game === 'hs' && MAR.pub.hs && MAR.pub.hs.over) recordHs(mode, hsView(), seat);
      else if (MAR.game === 'hw' && MAR.pub.hw && MAR.pub.hw.over) recordHw(mode, hwView(), seat);
    }
  }

  function recordMa(mode, v, seat) {
    if (!PROF || !v || !v.over) return;
    const t = PROF.ma;
    const rows = v.over.ranking || [];
    const mine = rows.find((r) => r.seat === seat);
    if (!mine) return;
    t.played += 1;
    if (mine.rank === 1) t.wins += 1;
    if (mine.rank <= 3) t.top3 += 1;
    t.scoreSum = (t.scoreSum | 0) + mine.score;
    if (t.bestScore == null || mine.score > t.bestScore) t.bestScore = mine.score;
    t.longest = Math.max(t.longest | 0, mine.longest | 0);
    t.chipBest = Math.max(t.chipBest | 0, mine.chips | 0);
    if (mine.rank === 1) { t.streak = (t.streak | 0) + 1; t.bestStreak = Math.max(t.bestStreak | 0, t.streak); }
    else t.streak = 0;
    t.recent.unshift({
      m: mode, rank: mine.rank, sc: mine.score, at: Date.now(), p: v.order.length,
      sec: (v.over.excluded || [])[0],
      rows: rows.map((r) => ({ seat: r.seat, nick: String(r.nick || '').slice(0, 10), sc: r.score, cn: r.counted.slice(), cx: r.canceled.slice(), ch: r.chips })),
      log: (v.log || []).map((e) => ({ r: e.round, t: e.tile, w: e.seat, c: e.chip })),
    });
    t.recent = t.recent.slice(0, 10);
    MA_LAST_REC = t.recent[0];
    saveProfile();
    if (screen === 'scHome') renderHome();
  }
  let MA_LAST_REC = null;
  let SP_LAST_REC = null;

  function recordSp(mode, v, seat) {
    if (!PROF || !v || !v.over) return;
    const t = PROF.sp;
    const rows = v.over.ranking || [];
    const mine = rows.find((r) => r.seat === seat);
    if (!mine) return;
    t.played += 1;
    if (mine.rank === 1) t.wins += 1;
    t.stackSum = (t.stackSum | 0) + mine.stack;
    t.bestStack = Math.max(t.bestStack | 0, mine.stack);
    /* 이번 판 손패·시드 기록 */
    const rounds = [];
    (v.log || []).forEach((e) => {
      if (e.type !== 'showdown') return;
      const mineRow = (e.rows || []).find((r) => r.seat === seat);
      if (mineRow) {
        t.bestTotal = Math.max(t.bestTotal | 0, mineRow.total);
        if ((e.winners || []).length === 1 && e.winners[0] === seat) {
          /* 시드 역전승 — 손패는 가장 높지 않았는데 시드 매칭으로 총합 1위가 된 판 */
          const others = (e.rows || []).filter((r) => r.seat !== seat);
          const bestHand = Math.max.apply(null, (e.rows || []).map((r) => r.hand));
          const bestOtherTotal = others.length ? Math.max.apply(null, others.map((r) => r.total)) : -1;
          if (mineRow.hand < bestHand && mineRow.total > bestOtherTotal) t.seedFlip = (t.seedFlip | 0) + 1;
        }
      }
      rounds.push({ r: e.round, pot: e.pot, win: (e.winners || []).slice(), rows: (e.rows || []).map((r) => ({ seat: r.seat, hand: r.hand, seed: r.seed, total: r.total })) });
    });
    if (mine.rank === 1) { t.streak = (t.streak | 0) + 1; t.bestStreak = Math.max(t.bestStreak | 0, t.streak); }
    else t.streak = 0;
    t.recent.unshift({
      m: mode, rank: mine.rank, st: mine.stack, at: Date.now(), p: v.order.length,
      rounds, names: Object.assign({}, v.names),
    });
    t.recent = t.recent.slice(0, 10);
    SP_LAST_REC = t.recent[0];
    saveProfile();
    if (screen === 'scHome') renderHome();
  }

  function mShowResult() {
    if (MAA.on || SPA.on || TAA.on || HSA.on || HWA.on) {
      if (MAA.on) showMaResult(MAE.publicView(MAA.game), 's1');
      else if (SPA.on) showSpResult(SPE.publicView(SPA.game), 's1');
      else if (TAA.on) showTaResult(TAE.publicView(TAA.game, { seat: 's1' }), 's1');
      else if (HWA.on) showHwResult(HWE.publicView(HWA.game, { seat: 's1' }), 's1');
      else showHsResult(HSE.publicView(HSA.game, { seat: 's1' }), 's1');
      return;
    }
    const a = MAR.auth;
    if (MAR.host && a && a.g) {
      if (a.game === 'ma') showMaResult(MAE.publicView(a.g), MAR.seat);
      else if (a.game === 'sp') showSpResult(SPE.publicView(a.g), MAR.seat);
      else if (a.game === 'ta') showTaResult(TAE.publicView(a.g, { seat: MAR.seat }), MAR.seat);
      else if (a.game === 'hw') showHwResult(HWE.publicView(a.g, { seat: MAR.seat }), MAR.seat);
      else showHsResult(HSE.publicView(a.g, { seat: MAR.seat }), MAR.seat);
      return;
    }
    const v = MAR.pub;
    if (!v) return;
    if (MAR.game === 'ma' && v.ma) showMaResult(maView(), MAR.seat);
    else if (MAR.game === 'sp' && v.sp) showSpResult(spView(), MAR.seat);
    else if (MAR.game === 'ta' && v.ta) showTaResult(taView(), MAR.seat);
    else if (MAR.game === 'hs' && v.hs) showHsResult(hsView(), MAR.seat);
    else if (MAR.game === 'hw' && v.hw) showHwResult(hwView(), MAR.seat);
  }

  function showMaResult(v, seat) {
    if (!v || !v.over) return;
    const rows = v.over.ranking || [];
    const mine = rows.find((r) => r.seat === seat);
    const hero = $('#maResHero');
    if (hero) hero.className = 'result-hero ma-res-hero' + (mine && mine.rank === 1 ? ' win' : '');
    $('#maResBadge').textContent = mine ? (mine.rank === 1 ? '1위 · 우승' : mine.rank + '위') : '종료';
    $('#maResTitle').textContent = mine ? `${mine.score}점` : '—';
    $('#maResSub').textContent = `${v.order.length}인 · ${v.round}경매 · 남은 칩 ${mine ? mine.chips : 0}`;
    const lines = [
      { lab: '반영된 큐브', val: mine ? (mine.counted.join(' ') || '없음') : '', cls: '' },
      { lab: '상쇄된 큐브', val: mine ? (mine.canceled.join(' ') || '없음') : '', cls: '' },
      { lab: '최장 연속 상쇄', val: mine ? `${mine.longest}연속` : '', cls: mine && mine.longest >= 3 ? 'good' : '' },
      { lab: '통산 1위 · 평균 점수', val: `${PROF.ma.wins}회 · ${maAvgScore()}점`, cls: '' },
    ];
    const secret = (v.over.excluded || [])[0];
    $('#maResBody').innerHTML = mgReasonLine(mgEndInfo('ma', v, seat).why)
      + `<div class="secret-reveal">
        <div class="sr-card">${secret == null ? '?' : secret}</div>
        <div class="sr-tx"><b>비공개로 제외된 큐브</b><span>경매에 나오지 않은 숫자 · ${secret == null ? '?' : secret}</span></div>
      </div>
      <div class="ma-ranks">${rows.map((r) => `<div class="ma-rank ${r.seat === seat ? 'me' : ''}">
        <span class="mr1">${r.rank}</span>
        <span class="mr2"><b>${esc(r.nick)}${r.seat === seat ? ' (나)' : ''}</b><span>${r.counted.join(' ') || '—'}${r.canceled.length ? ' · 취소 ' + r.canceled.length : ''}</span></span>
        <span class="mr3">${r.chips}칩</span>
        <span class="mr4 ${r.score >= 0 ? 'pos' : ''}">${r.score}점</span>
      </div>`).join('')}</div>
      ${lines.map((l) => `<div class="rb-line ${l.cls}"><span>${l.lab}</span><b>${esc(l.val)}</b></div>`).join('')}`;
    const rv = $('#maResReview');
    if (rv) rv.hidden = false;
    openModal('modalMaResult');
    sfx.over();
  }

  function maAvgScore() {
    const t = PROF.ma;
    if (!t.played) return '0';
    return String(Math.round((t.scoreSum | 0) / t.played));
  }

  function showSpResult(v, seat) {
    if (!v || !v.over) return;
    const rows = v.over.ranking || [];
    const mine = rows.find((r) => r.seat === seat);
    const hero = $('#spResHero');
    if (hero) hero.className = 'result-hero sp-res-hero' + (mine && mine.rank === 1 ? ' win' : '');
    $('#spResBadge').textContent = mine ? (mine.rank === 1 ? '우승' : mine.rank + `위`) : '종료';
    $('#spResTitle').textContent = mine ? `${mine.stack}칩` : '—';
    $('#spResSub').textContent = `${v.order.length}인 · ${v.round}라운드`;
    const t = PROF.sp;
    const lines = [
      { lab: '최고 총합', val: `${t.bestTotal | 0}`, cls: '' },
      { lab: '시드 역전승', val: `${t.seedFlip | 0}회`, cls: (t.seedFlip | 0) ? 'good' : '' },
      { lab: '통산 우승', val: `${t.wins} / ${t.played}판`, cls: '' },
      { lab: '평균 칩', val: `${t.played ? Math.round((t.stackSum | 0) / t.played) : 0}칩`, cls: '' },
    ];
    $('#spResBody').innerHTML = mgReasonLine(mgEndInfo('sp', v, seat).why)
      + `<div class="ma-ranks">${rows.map((r) => `<div class="ma-rank ${r.seat === seat ? 'me' : ''}">
        <span class="mr1">${r.rank}</span>
        <span class="mr2"><b>${esc(r.nick)}${r.seat === seat ? ' (나)' : ''}</b><span>${v.round}라운드</span></span>
        <span class="mr3"></span>
        <span class="mr4">${r.stack}칩</span>
      </div>`).join('')}</div>
      ${lines.map((l) => `<div class="rb-line ${l.cls}"><span>${l.lab}</span><b>${esc(l.val)}</b></div>`).join('')}`;
    const rv = $('#spResReview');
    if (rv) rv.hidden = !(t.recent.length);
    openModal('modalSpResult');
    sfx.over();
  }

  /* 복기 */
  function openMaReview(rec) {
    if (!rec) return;
    const body = $('#reviewBody');
    const head = $('#reviewHead');
    const rows = rec.rows || [];
    if (head) {
      head.innerHTML = `<b class="rv-badge ${rec.rank === 1 ? 'win' : ''}">${rec.rank}위 · ${rec.sc}점</b>
        <span class="rv-sub">${rec.m === 'ai' ? 'AI 다인전' : '다인전'} · ${rec.p}인 · ${fmtAt(rec.at)}</span>`;
    }
    body.innerHTML = `<div class="secret-reveal">
        <div class="sr-card flip">${rec.sec == null ? '?' : rec.sec}</div>
        <div class="sr-tx"><b>비공개로 제외된 큐브</b><span>경매에 나오지 않은 숫자</span></div>
      </div>
      <div class="ma-ranks">${rows.map((r) => `<div class="ma-rank">
        <span class="mr1">${r.sc}</span>
        <span class="mr2"><b>${esc(r.nick)}</b><span>반영 ${r.cn.join(' ') || '—'}${r.cx.length ? ' · 상쇄 ' + r.cx.join(' ') : ''}</span></span>
        <span class="mr3">${r.ch}칩</span>
        <span class="mr4">${r.sc}점</span>
      </div>`).join('')}</div>
      <div class="rv-table">
        <div class="rv-row head"><span>경매</span><span>큐브</span><span>가져간 사람</span><span>쌓인 칩</span><span></span><span></span></div>
        ${(rec.log || []).map((e) => `<div class="rv-row">
          <span class="rv-rd">${e.r}</span>
          <span class="rv-cell"><span class="rv-tile neg">${e.t}</span></span>
          <span class="rv-cell">${esc((rec.rows || []).find((r) => r.seat === e.w) ? rec.rows.find((r) => r.seat === e.w).nick : e.w)}</span>
          <span class="rv-cell">${e.c}칩</span><span></span><span></span>
        </div>`).join('')}
      </div>`;
    openModal('modalReview');
  }

  function openSpReview(rec) {
    if (!rec) return;
    const body = $('#reviewBody');
    const head = $('#reviewHead');
    if (head) {
      head.innerHTML = `<b class="rv-badge ${rec.rank === 1 ? 'win' : ''}">${rec.rank}위 · ${rec.st}칩</b>
        <span class="rv-sub">${rec.m === 'ai' ? 'AI 다인전' : '다인전'} · ${rec.p}인 · ${fmtAt(rec.at)}</span>`;
    }
    const names = rec.names || {};
    body.innerHTML = `<div class="rv-moves">${(rec.rounds || []).map((rd) => `<div class="rv-mv" style="flex-direction:column;align-items:stretch;gap:4px">
      <div style="display:flex;align-items:center;gap:8px">
        <span class="rv-mv-n">${rd.r}</span>
        <span style="font-size:11px;color:var(--dim)">팟 ${rd.pot}칩 · ${(rd.win || []).map((s) => esc(names[s] || s)).join(', ')} 획득</span>
      </div>
      <div class="spmatch" style="max-width:none">
        ${(rd.rows || []).map((r) => `<div class="spmatch-row ${(rd.win || []).includes(r.seat) ? 'top' : ''}">
          <span class="mr-nm">${esc(names[r.seat] || r.seat)}</span>
          <span class="mr-card">${r.hand}</span><span class="mr-arrow">＋</span>
          <span class="mr-seed ${r.seed == null ? 'none' : ''}">${r.seed == null ? '0' : r.seed}</span>
          <span class="mr-total">${r.total}</span>
        </div>`).join('')}
      </div>
    </div>`).join('')}</div>`;
    openModal('modalReview');
  }

  /* ---------------------------------------------------------
     통계 탭
     --------------------------------------------------------- */
  function statBlocksMA() {
    const t = PROF.ma;
    const avg = t.played ? Math.round((t.scoreSum | 0) / t.played) : 0;
    const rows = [];
    rows.push(`<div class="st-hero">
      <div class="st-cell"><span>총 판수</span><b>${t.played}</b></div>
      <div class="st-cell"><span>1위</span><b>${t.wins}</b></div>
      <div class="st-cell"><span>평균 점수</span><b>${avg}</b></div>
      <div class="st-cell"><span>최고 점수</span><b>${t.bestScore == null ? '—' : t.bestScore}</b></div>
    </div>`);
    rows.push(`<div class="st-block"><h3>경매 실력 <em>마이너스 경매</em></h3>
      <div class="st-hero">
        <div class="st-cell"><span>1위 비율</span><b>${t.played ? Math.round((t.wins / t.played) * 100) : 0}%</b></div>
        <div class="st-cell"><span>3위 이내</span><b>${t.top3}</b></div>
        <div class="st-cell"><span>최다 연속 상쇄</span><b>${t.longest || 0}</b></div>
        <div class="st-cell"><span>최다 보유 칩</span><b>${t.chipBest || 0}</b></div>
      </div></div>`);
    const rec = (t.recent || []).slice(0, 8);
    rows.push(`<div class="st-block"><h3>최근 경기 <em>${rec.length ? '최근 ' + rec.length + '판 · 복기 가능' : ''}</em></h3>
      <div class="st-recent">${rec.length ? rec.map((r, i) => `<div class="sr-line">
        <span class="srl-res ${r.rank === 1 ? 'w' : r.rank <= 3 ? 'd' : 'l'}">${r.rank}위</span>
        <span class="srl-mode">${r.m === 'ai' ? 'AI' : '다인전'}</span>
        <span class="srl-score">${r.sc}점 · ${r.p}인</span>
        <span class="srl-at">${fmtAt(r.at)}</span>
        <button class="srl-rev" type="button" data-mareview="${i}">복기</button>
      </div>`).join('') : '<div class="st-empty">아직 마이너스 경매 기록이 없습니다. 다인전에서 한 판 해 보세요.</div>'}</div></div>`);
    return rows.join('');
  }

  function statBlocksSP() {
    const t = PROF.sp;
    const avg = t.played ? Math.round((t.stackSum | 0) / t.played) : 0;
    const rows = [];
    rows.push(`<div class="st-hero">
      <div class="st-cell"><span>총 판수</span><b>${t.played}</b></div>
      <div class="st-cell"><span>우승</span><b>${t.wins}</b></div>
      <div class="st-cell"><span>평균 칩</span><b>${avg}</b></div>
      <div class="st-cell"><span>최고 칩</span><b>${t.bestStack || 0}</b></div>
    </div>`);
    rows.push(`<div class="st-block"><h3>시드 실력 <em>시드 포커</em></h3>
      <div class="st-hero">
        <div class="st-cell"><span>승률</span><b>${t.played ? Math.round((t.wins / t.played) * 100) : 0}%</b></div>
        <div class="st-cell"><span>최고 총합</span><b>${t.bestTotal || 0}</b></div>
        <div class="st-cell"><span>시드 역전승</span><b>${t.seedFlip || 0}</b></div>
        <div class="st-cell"><span>현재 연승</span><b>${t.streak || 0}</b></div>
      </div></div>`);
    const rec = (t.recent || []).slice(0, 8);
    rows.push(`<div class="st-block"><h3>최근 경기 <em>${rec.length ? '최근 ' + rec.length + '판 · 복기 가능' : ''}</em></h3>
      <div class="st-recent">${rec.length ? rec.map((r, i) => `<div class="sr-line">
        <span class="srl-res ${r.rank === 1 ? 'w' : 'l'}">${r.rank}위</span>
        <span class="srl-mode">${r.m === 'ai' ? 'AI' : '다인전'}</span>
        <span class="srl-score">${r.st}칩 · ${r.p}인</span>
        <span class="srl-at">${fmtAt(r.at)}</span>
        <button class="srl-rev" type="button" data-spreview="${i}">복기</button>
      </div>`).join('') : '<div class="st-empty">아직 시드 포커 기록이 없습니다. 다인전에서 한 판 해 보세요.</div>'}</div></div>`);
    return rows.join('');
  }

  /* ---------------------------------------------------------
     튜토리얼 · 게임 방법
     --------------------------------------------------------- */
  const MA_TUTO = [
    {
      h: '33장 중 1장은 비공개 제외',
      body: `<div class="tuto-hero"><span class="rv-tile neg" style="width:46px;height:60px;font-size:18px">-3</span>
        <span class="rv-tile neg" style="width:46px;height:60px;font-size:18px">-14</span>
        <span class="rv-tile neg" style="width:46px;height:60px;font-size:18px">-35</span>
        <span class="rv-tile" style="width:46px;height:60px;font-size:18px;opacity:.5">?</span></div>
        <h3>-3부터 -35까지, 32번의 경매</h3>
        <p>마이너스 숫자 큐브 33장 중 <b>1장은 시작할 때 비공개로 제외</b>됩니다. 남은 32장이 한 장씩 경매에 나옵니다.<br>
        경기가 끝나면 <b>어떤 숫자가 빠졌는지</b> 결과 화면에서 공개됩니다.</p>`,
    },
    {
      h: '패스 또는 가져가기',
      body: `<div class="tuto-hero"><span class="matile">-12</span><span class="ma-mini-chip" style="position:static"></span></div>
        <h3>칩 1개를 걸거나, 전부 가져오거나</h3>
        <p>선부터 시계방향으로 돌아가며 <b>패스</b>(내 칩 1개를 경매장에 올림) 또는 <b>가져가기</b>(현재 큐브 + 경매장에 쌓인 칩 전부)를 고릅니다.<br>
        <b>칩이 0개면 패스할 수 없습니다</b> — 반드시 가져가야 합니다. 큐브를 가져간 사람이 <b>다음 경매의 선</b>이 됩니다.</p>`,
    },
    {
      h: '연속 숫자는 상쇄',
      body: `<div class="tuto-hero"><span class="matile cnt">-12</span><span class="matile canc">-13</span><span class="matile canc">-14</span>
        <span style="font-size:18px;color:var(--dim)">=</span><span class="rv-tile neg" style="width:44px">-12</span></div>
        <h3>-12, -13, -14가 있으면 -12만</h3>
        <p>보유한 큐브 중 <b>연속된 숫자</b>는 <b>0에 가장 가까운(가장 큰) 한 장만</b> 점수에 반영되고 나머지는 회색으로 <b>상쇄</b>됩니다.<br>
        큰 마이너스를 연속으로 모으면 오히려 한 장만 남으니, 상쇄를 노려 보세요.</p>`,
    },
    {
      h: '점수는 큐브 + 칩',
      body: `<div class="tuto-hero"><span class="rv-tile neg" style="width:44px">-12</span><span style="color:var(--dim);font-size:18px">+</span>
        <span class="matile" style="background:rgba(216,182,120,.16);border-color:rgba(216,182,120,.4);color:#f3e3c4">7칩</span></div>
        <h3>남은 칩도 그대로 점수</h3>
        <p>최종 점수 = <b>반영된 마이너스 큐브 합 + 남은 칩 수</b>.<br>
        칩을 아끼면 점수가 되고, 패스하면 경매장이 커져 다른 사람이 가져갈 때 이득이 됩니다.<br>
        <b>가장 높은(0에 가까운) 사람이 우승</b>입니다.</p>`,
    },
    {
      h: '준비 완료',
      body: `<div class="tuto-hero"><span class="matile cnt">-3</span><span class="matile canc">-4</span><span class="matile cnt">-18</span><span class="matile">+9칩</span></div>
        <h3>보준님의 첫 경매를 시작합니다</h3>
        <p>3~8명이 함께할 수 있고, AI와도 다인전 연습을 할 수 있습니다.<br>
        경매는 <b>32번</b>, 그 뒤 제외된 큐브가 공개되며 점수가 확정됩니다.</p>`,
    },
  ];

  const SP_TUTO = [
    {
      h: '1~15 카드 한 장',
      body: `<div class="tuto-hero"><span class="sp-handcard big">8</span><span class="sp-mini-seed">15</span><span class="sp-mini-seed">9</span></div>
        <h3>각자 비공개 손패 1장 + 첫 시드</h3>
        <p>1~15 카드에서 한 장씩 받습니다. 이 손패는 나만 봅니다.<br>
        남은 더미 <b>맨 위 1장</b>은 바로 오픈되어 <b>첫 번째 시드 카드</b>가 됩니다 — 모두 함께 쓰는 카드입니다.</p>`,
    },
    {
      h: '카드 받기 또는 시드 추가',
      body: `<div class="tuto-hero"><span class="sp-mini-seed">15</span><span style="font-size:18px;color:var(--dim)">or</span><span class="sp-handcard big">11</span></div>
        <h3>선부터 한 번씩 고릅니다</h3>
        <p><b>① 카드 받기</b> — 덱에서 1장을 받아 기존 카드와 비교해 <b>1장을 고릅니다</b>. 고르고 남은 카드는 <b>테이블 위에 공개</b>됩니다.<br>
        <b>② 시드 추가</b> — 덱에서 1장을 시드에 더합니다. 시드가 3장을 넘으면 <b>높은 3장만</b> 남고 나머지는 버려집니다.</p>`,
    },
    {
      h: '베팅 — 참가비는 첫 참가자가 정한다',
      body: `<div class="tuto-hero"><span class="matile">1칩</span><span class="matile cnt">3칩</span><span class="matile">3칩</span></div>
        <h3>같은 수를 내야 참가</h3>
        <p>모두 <b>기본 베팅 1칩</b>을 내고, 선부터 <b>승부 참가 / 포기</b>를 정합니다.<br>
        <b>가장 먼저 참가한 사람</b>이 칩 수를 정하면, 뒤따라 참가하는 사람은 <b>같은 수</b>의 칩을 베팅해야 합니다.</p>`,
    },
    {
      h: '쇼다운 — 낮은 손패부터 큰 시드',
      body: `<div class="tuto-hero"><span class="sp-handcard big">3</span><span style="color:var(--dim)">＋</span><span class="sp-mini-seed">15</span>
        <span style="color:var(--dim)">=</span><span class="rv-tile" style="width:44px;background:rgba(216,182,120,.14);border:1px solid rgba(216,182,120,.3);color:#f4e3c0">18</span></div>
        <h3>총합이 가장 높은 사람</h3>
        <p><b>마지막으로 베팅한 사람부터</b> 카드를 한 장씩 공개합니다. 공개된 카드 중 <b>가장 낮은 숫자</b>부터 가장 높은 시드의 지원을 받아요.<br>
        <b>손패 + 시드</b>가 가장 높은 사람이 팟 획득, 동률이면 <b>선 플레이어에 가까운 쪽</b>이 이깁니다. 포기한 사람의 카드는 공개되지 않습니다.</p>`,
    },
    {
      h: '15칩 · 7라운드',
      body: `<div class="tuto-hero"><span class="matile">15칩</span><span class="matile">7R</span></div>
        <h3>칩이 0이 되면</h3>
        <p>각자 <b>15칩</b>으로 시작해 <b>7라운드</b>를 겨룹니다. 칩이 0이 되면 그 라운드부터는 빠지고, 칩을 다시 채울 방법은 없습니다.<br>
        가장 많은 칩을 남긴 사람이 우승입니다.</p>`,
    },
  ];

  const SP_GUIDE_HTML = `
    <div class="tuto-hero"><span class="sp-mini-seed">15</span><span class="sp-mini-seed">9</span><span class="sp-handcard big">7</span></div>
    <h3>시드 포커 한눈에</h3>
    <ul class="tuto-list">
      <li><i>1</i><span><b>인원 · 라운드</b> — 3~8인, <b>7라운드</b>. 라운드마다 선이 한 칸씩 옮겨 갑니다.</span></li>
      <li><i>2</i><span><b>시작</b> — 각자 <b>15칩</b>. 1~15 카드 한 장씩 배분 뒤 남은 더미 맨 위 1장이 <b>첫 시드 카드</b>로 공개됩니다.</span></li>
      <li><i>3</i><span><b>결정</b> — 선부터 <b>카드 받기</b>(1장 남기고 나머지는 테이블에 공개) 또는 <b>시드 추가</b>(최대 3장, 높은 3장만 유지).</span></li>
      <li><i>4</i><span><b>베팅</b> — 전원 기본 <b>1칩</b> → 선부터 참가/포기. 첫 참가자가 칩 수를 정하면 뒤따르는 참가자는 같은 수를 냅니다. 칩이 모자라면 참가할 수 없습니다.</span></li>
      <li><i>5</i><span><b>쇼다운</b> — 마지막 베팅자부터 카드 공개. 공개 카드 중 <b>가장 낮은 숫자</b>부터 가장 높은 시드가 붙습니다. <b>손패+시드</b> 최고가 승리, 동률은 <b>선에 가까운 쪽</b>.</span></li>
      <li><i>6</i><span><b>비공개</b> — 포기한 사람의 카드는 끝까지 공개되지 않습니다.</span></li>
      <li><i>7</i><span><b>칩 0</b> — 칩이 0이 되면 그 라운드부터 빠지며, 칩을 다시 채울 수 없습니다.</span></li>
    </ul>`;

  const MA_GUIDE_HTML = `
    <div class="tuto-hero"><span class="rv-tile neg" style="width:46px;height:60px;font-size:18px">-14</span>
      <span class="rv-tile" style="width:46px;height:60px;font-size:18px;opacity:.45">?</span>
      <span class="matile" style="background:rgba(216,182,120,.16);border-color:rgba(216,182,120,.4);color:#f3e3c4">칩</span></div>
    <h3>마이너스 경매 한눈에</h3>
    <ul class="tuto-list">
      <li><i>1</i><span><b>인원 · 큐브</b> — <b>3~8인</b>. -3부터 -35까지 33장 중 무작위 <b>1장을 비공개로 제외</b>하고 <b>32장</b>으로 경매합니다.</span></li>
      <li><i>2</i><span><b>시작 칩</b> — 모두 <b>9개</b>. 칩은 점수이자 경매의 연료입니다.</span></li>
      <li><i>3</i><span><b>경매</b> — 매 라운드 큐브 1장이 공개되면 선부터 시계방향으로 <b>패스</b>(내 칩 1개를 경매장에) 또는 <b>가져가기</b>(현재 큐브 + 경매장에 쌓인 칩 전부).</span></li>
      <li><i>4</i><span><b>강제</b> — 칩이 0개인 사람은 패스할 수 없습니다. <b>무조건 가져가기</b>만 할 수 있습니다.</span></li>
      <li><i>5</i><span><b>다음 선</b> — 큐브를 가져간 사람이 다음 경매의 <b>선</b>이 됩니다.</span></li>
      <li><i>6</i><span><b>제외된 큐브</b> — 게임이 끝날 때까지 비공개. 결과 화면에서 공개됩니다.</span></li>
      <li><i>7</i><span><b>상쇄</b> — 보유 큐브 중 연속 숫자(-12, -13, -14)는 <b>0에 가장 가까운 한 장</b>만 반영됩니다.</span></li>
      <li><i>8</i><span><b>점수</b> = 반영된 큐브 합 + 남은 칩. <b>가장 높은 사람이 우승</b>합니다.</span></li>
    </ul>`;

  let maTutoStep = 0, maTutoAfter = null, spTutoStep = 0, spTutoAfter = null;

  function openMTuto(game, step, after) {
    if (game === 'ta' || game === 'hs' || game === 'hw') return openMTuto2(game, step, after);
    if (game === 'sp') {
      spTutoStep = clamp(step | 0, 0, SP_TUTO.length - 1);
      spTutoAfter = typeof after === 'function' ? after : null;
      renderSpTuto();
      openModal('modalSpTuto');
    } else {
      maTutoStep = clamp(step | 0, 0, MA_TUTO.length - 1);
      maTutoAfter = typeof after === 'function' ? after : null;
      renderMaTuto();
      openModal('modalMaTuto');
    }
  }
  function renderMaTuto() {
    const st = MA_TUTO[maTutoStep];
    $('#maTutoBody').innerHTML = st.body;
    $('#maTutoStep').textContent = (maTutoStep + 1) + ' / ' + MA_TUTO.length;
    $('#maTutoDots').innerHTML = MA_TUTO.map((_, i) => `<i class="${i === maTutoStep ? 'on' : ''}"></i>`).join('');
    $('#maTutoPrev').disabled = maTutoStep === 0;
    $('#maTutoNext').textContent = maTutoStep === MA_TUTO.length - 1 ? '시작하기' : '다음';
  }
  function renderSpTuto() {
    const st = SP_TUTO[spTutoStep];
    $('#spTutoBody').innerHTML = st.body;
    $('#spTutoStep').textContent = (spTutoStep + 1) + ' / ' + SP_TUTO.length;
    $('#spTutoDots').innerHTML = SP_TUTO.map((_, i) => `<i class="${i === spTutoStep ? 'on' : ''}"></i>`).join('');
    $('#spTutoPrev').disabled = spTutoStep === 0;
    $('#spTutoNext').textContent = spTutoStep === SP_TUTO.length - 1 ? '시작하기' : '다음';
  }
  function endMTuto(game) {
    closeModal(game === 'sp' ? 'modalSpTuto' : 'modalMaTuto');
    if (PROF) { PROF[game === 'sp' ? 'spTutoSeen' : 'maTutoSeen'] = true; saveProfile(); }
    sfx.tap();
    const cb = game === 'sp' ? spTutoAfter : maTutoAfter;
    if (game === 'sp') spTutoAfter = null; else maTutoAfter = null;
    if (cb) cb();
    else if (game === 'sp' && SPA.on) spKickAI();
    else if (game === 'ma' && MAA.on) maKickAI();
  }

  function openMGuide(game) {
    if (game === 'hw') { $('#hwGuideBody').innerHTML = HW_GUIDE_HTML; openModal('modalHwGuide'); return; }
    if (game === 'ta' || game === 'hs') return openMGuide2(game);
    if (game === 'sp') { $('#spGuideBody').innerHTML = SP_GUIDE_HTML; openModal('modalSpGuide'); }
    else { $('#maGuideBody').innerHTML = MA_GUIDE_HTML; openModal('modalMaGuide'); }
  }

  /* ---------------------------------------------------------
     AI 연습 설정 (다인전)
     --------------------------------------------------------- */
  function openMultiAI(game) {
    const meta = MULTI[game];
    const prefs = PROF[meta.aiKey] || {};
    /* HIT, STAY는 3~6인(나 + AI 5명), 나머지 다인전은 3~8인(나 + AI 7명) */
    const aiMax = game === 'hs' ? 5 : 7;
    let ai = clamp(prefs.ai || 3, 2, aiMax);
    let level = prefs.level || 'normal';
    const INFO = [
      { k: 'easy', ic: '🌱', t: '쉬움', d: '결정이 무작위에 가깝습니다. 규칙 익히기 좋습니다.' },
      { k: 'normal', ic: '🎯', t: '보통', d: '손실과 이득을 계산해 패스·낙찰(시드·패)을 고릅니다.' },
      { k: 'hard', ic: '🔥', t: '어려움', d: '칩을 아끼고 판을 뒤집는 타이밍을 노립니다.' },
    ];
    const paint = () => {
      $('#aiBody').innerHTML = `
        <p style="margin:0 0 8px;font-size:12.5px;color:#95a99c">${esc(ACC.nick)}님 · ${meta.name} · 나 + AI ${ai}명 = ${ai + 1}인</p>
        <div class="ai-levels">${INFO.map((x) => `<button class="ai-level ${x.k === level ? 'on' : ''}" data-mlevel="${x.k}" type="button">
          <span class="al-ic">${x.ic}</span><span class="al-tx"><b>${x.t}</b><span>${x.d}</span></span>
          <span class="al-check">${x.k === level ? '✓' : ''}</span></button>`).join('')}</div>
        <div class="mkcount" style="margin-top:14px">
          <span>AI 인원 <b>${ai}</b>명 <i>(AI 2~${aiMax}명 · 나 포함 ${ai + 1}인)</i></span>
          <div class="mkcount-btns">${[2, 3, 4, 5, 6, 7].filter((n) => n <= aiMax).map((n) => `<button type="button" data-mai="${n}" class="${n === ai ? 'on' : ''}">${n}명</button>`).join('')}</div>
        </div>
        <div class="rowbtns" style="border:0;padding:10px 0 0">
          <button class="btn primary big" id="mAiStart" type="button">${meta.name} 시작</button>
        </div>`;
      $$('#aiBody [data-mlevel]').forEach((b) => {
        b.onclick = () => { level = b.dataset.mlevel; saveMultiPref(game, ai, level); sfx.tap(); paint(); };
      });
      $$('#aiBody [data-mai]').forEach((b) => {
        b.onclick = () => { ai = Number(b.dataset.mai); saveMultiPref(game, ai, level); sfx.tap(); paint(); };
      });
      $('#mAiStart').onclick = () => {
        closeModal('modalAI');
        saveMultiPref(game, ai, level);
        if (game === 'sp') startSpAI({ ai, level });
        else if (game === 'ta') startTaAI({ ai, level });
        else if (game === 'hs') startHsAI({ ai, level });
        else if (game === 'hw') startHwAI({ ai, level });
        else startMaAI({ ai, level });
      };
    };
    paint();
    openModal('modalAI');
  }
  function saveMultiPref(game, ai, level) {
    if (!PROF) return;
    PROF[MULTI[game].aiKey] = { ai, level };
    saveProfile();
  }

  /* ---------------------------------------------------------
     바인딩 · 통계 탭 연결
     --------------------------------------------------------- */
  function bindMulti() {
    const openGame = (g) => { MGO = g; go('scMLobby'); ensureNet(); };
    if ($('#cardMA')) $('#cardMA').onclick = () => { sfx.tap(); openGame('ma'); };
    if ($('#cardSP')) $('#cardSP').onclick = () => { sfx.tap(); openGame('sp'); };
    if ($('#cardTA')) $('#cardTA').onclick = () => { sfx.tap(); openGame('ta'); };
    if ($('#cardHS')) $('#cardHS').onclick = () => { sfx.tap(); openGame('hs'); };
    if ($('#cardHW')) $('#cardHW').onclick = () => { sfx.tap(); openGame('hw'); };
    if ($('#multiBack')) $('#multiBack').onclick = () => go('scHome');
    if ($('#mlobbyBack')) $('#mlobbyBack').onclick = () => go('scMulti');
    if ($('#mBtnCreate')) $('#mBtnCreate').onclick = () => mCreateRoom();
    if ($('#mwaitLeave')) $('#mwaitLeave').onclick = () => {
      if (MAR.host && MAR.auth && MAR.auth.status === 'playing') {
        notice('경기가 진행 중입니다. 나가면 방이 닫힙니다.', () => { mLeave(); go('scMulti'); });
        return;
      }
      mLeave(); go('scMulti');
    };
    if ($('#mBtnReady')) $('#mBtnReady').onclick = () => {
      if (MAR.host || !MAR.seat) return;
      const on = $('#mBtnReady').classList.contains('on');
      Net.sendRoom({ t: 'mready', from: Net.SID, v: !on });
      $('#mBtnReady').classList.toggle('on', !on);
      $('#mBtnReady').textContent = !on ? '준비 완료 · 취소' : '준비';
      sfx.tap();
    };
    if ($('#mBtnStart')) $('#mBtnStart').onclick = () => mHostStart();
    if ($('#mQueueCancel')) $('#mQueueCancel').onclick = () => {
      if (!MAR.room) return;
      notice('참가 대기를 취소하고 나갑니다.', () => { mLeave(); go('scMLobby'); });
    };
    if ($('#mBtnGuide')) $('#mBtnGuide').onclick = () => openMGuide(MAR.game || MGO);
    if ($('#maGuide')) $('#maGuide').onclick = () => openMGuide('ma');
    if ($('#spGuide')) $('#spGuide').onclick = () => openMGuide('sp');
    if ($('#taGuide')) $('#taGuide').onclick = () => openMGuide('ta');
    if ($('#hsGuide')) $('#hsGuide').onclick = () => openMGuide('hs');
    if ($('#maSound')) $('#maSound').onclick = () => { PREF.muted = !PREF.muted; savePref(); updateSoundBtn(); };
    if ($('#spSound')) $('#spSound').onclick = () => { PREF.muted = !PREF.muted; savePref(); updateSoundBtn(); };
    if ($('#taSound')) $('#taSound').onclick = () => { PREF.muted = !PREF.muted; savePref(); updateSoundBtn(); };
    if ($('#hsSound')) $('#hsSound').onclick = () => { PREF.muted = !PREF.muted; savePref(); updateSoundBtn(); };
    const leaveNotice = (gameOn) => {
      if (gameOn) { notice('지금 나가면 이번 경기가 끝납니다.', () => { mLeave(); go('scMulti'); }); return; }
      notice('방에서 나가면 이번 경기가 끝납니다.', () => { mLeave(); go('scMulti'); });
    };
    if ($('#maLeave')) $('#maLeave').onclick = () => {
      if (MAA.on) { MAA.on = false; clearMTimers(); closeModal('modalMaResult'); go('scHome'); return; }
      leaveNotice(true);
    };
    if ($('#spLeave')) $('#spLeave').onclick = () => {
      if (SPA.on) { SPA.on = false; clearMTimers(); closeModal('modalSpResult'); go('scHome'); return; }
      leaveNotice(true);
    };
    if ($('#taLeave')) $('#taLeave').onclick = () => {
      if (TAA.on) { TAA.on = false; closeModal('modalTaResult'); go('scHome'); return; }
      leaveNotice(true);
    };
    if ($('#hsLeave')) $('#hsLeave').onclick = () => {
      if (HSA.on) { HSA.on = false; closeModal('modalHsResult'); go('scHome'); return; }
      leaveNotice(true);
    };
    if ($('#hwLeave')) $('#hwLeave').onclick = () => {
      if (HWA.on) { HWA.on = false; closeModal('modalHwResult'); go('scHome'); return; }
      leaveNotice(true);
    };
    if ($('#hwSound')) $('#hwSound').onclick = () => { PREF.muted = !PREF.muted; savePref(); updateSoundBtn(); };
    if ($('#hwGuide')) $('#hwGuide').onclick = () => openMGuide('hw');
    /* 튜토리얼 */
    if ($('#maTutoX')) $('#maTutoX').onclick = () => endMTuto('ma');
    if ($('#maTutoSkip')) $('#maTutoSkip').onclick = () => endMTuto('ma');
    if ($('#maTutoPrev')) $('#maTutoPrev').onclick = () => { maTutoStep = Math.max(0, maTutoStep - 1); renderMaTuto(); };
    if ($('#maTutoNext')) $('#maTutoNext').onclick = () => {
      if (maTutoStep >= MA_TUTO.length - 1) endMTuto('ma');
      else { maTutoStep += 1; renderMaTuto(); }
    };
    if ($('#taTutoX')) $('#taTutoX').onclick = () => endMTuto2('ta');
    if ($('#taTutoSkip')) $('#taTutoSkip').onclick = () => endMTuto2('ta');
    if ($('#taTutoPrev')) $('#taTutoPrev').onclick = () => { taTutoStep = Math.max(0, taTutoStep - 1); renderTaTuto(); };
    if ($('#taTutoNext')) $('#taTutoNext').onclick = () => {
      if (taTutoStep >= TA_TUTO.length - 1) endMTuto2('ta');
      else { taTutoStep += 1; renderTaTuto(); }
    };
    if ($('#hsTutoX')) $('#hsTutoX').onclick = () => endMTuto2('hs');
    if ($('#hsTutoSkip')) $('#hsTutoSkip').onclick = () => endMTuto2('hs');
    if ($('#hsTutoPrev')) $('#hsTutoPrev').onclick = () => { hsTutoStep = Math.max(0, hsTutoStep - 1); renderHsTuto(); };
    if ($('#hsTutoNext')) $('#hsTutoNext').onclick = () => {
      if (hsTutoStep >= HS_TUTO.length - 1) endMTuto2('hs');
      else { hsTutoStep += 1; renderHsTuto(); }
    };
    if ($('#spTutoX')) $('#spTutoX').onclick = () => endMTuto('sp');
    if ($('#spTutoSkip')) $('#spTutoSkip').onclick = () => endMTuto('sp');
    if ($('#spTutoPrev')) $('#spTutoPrev').onclick = () => { spTutoStep = Math.max(0, spTutoStep - 1); renderSpTuto(); };
    if ($('#spTutoNext')) $('#spTutoNext').onclick = () => {
      if (spTutoStep >= SP_TUTO.length - 1) endMTuto('sp');
      else { spTutoStep += 1; renderSpTuto(); }
    };
    if ($('#hwTutoX')) $('#hwTutoX').onclick = () => endHwTuto();
    if ($('#hwTutoSkip')) $('#hwTutoSkip').onclick = () => endHwTuto();
    if ($('#hwTutoPrev')) $('#hwTutoPrev').onclick = () => { hwTutoStep = Math.max(0, hwTutoStep - 1); renderHwTuto(); };
    if ($('#hwTutoNext')) $('#hwTutoNext').onclick = () => {
      if (hwTutoStep >= HW_TUTO.length - 1) endHwTuto();
      else { hwTutoStep += 1; renderHwTuto(); }
    };
    /* 결과 */
    if ($('#maResHome')) $('#maResHome').onclick = () => {
      closeModal('modalMaResult');
      if (MAA.on) { MAA.on = false; clearMTimers(); go('scHome'); return; }
      mLeave(); go('scMulti');
    };
    if ($('#maResAgain')) $('#maResAgain').onclick = () => {
      closeModal('modalMaResult');
      if (MAA.on) { startMaAI({ ai: MAA.ai, level: MAA.level }); return; }
      if (MAR.host) { mHostStart(); return; }
      toast('방장이 다시 시작하기를 기다립니다.');
    };
    if ($('#maResReview')) $('#maResReview').onclick = () => {
      const rec = MA_LAST_REC || PROF.ma.recent[0];
      if (rec) openMaReview(rec);
    };
    if ($('#spResHome')) $('#spResHome').onclick = () => {
      closeModal('modalSpResult');
      if (SPA.on) { SPA.on = false; clearMTimers(); go('scHome'); return; }
      mLeave(); go('scMulti');
    };
    if ($('#spResAgain')) $('#spResAgain').onclick = () => {
      closeModal('modalSpResult');
      if (SPA.on) { startSpAI({ ai: SPA.ai, level: SPA.level }); return; }
      if (MAR.host) { mHostStart(); return; }
      toast('방장이 다시 시작하기를 기다립니다.');
    };
    if ($('#spResReview')) $('#spResReview').onclick = () => {
      const rec = SP_LAST_REC || PROF.sp.recent[0];
      if (rec) openSpReview(rec);
    };
    if ($('#taResHome')) $('#taResHome').onclick = () => {
      closeModal('modalTaResult');
      if (TAA.on) { TAA.on = false; go('scHome'); return; }
      mLeave(); go('scMulti');
    };
    if ($('#taResAgain')) $('#taResAgain').onclick = () => {
      closeModal('modalTaResult');
      if (TAA.on) { startTaAI({ ai: TAA.ai, level: TAA.level }); return; }
      if (MAR.host) { mHostStart(); return; }
      toast('방장이 다시 시작하기를 기다립니다.');
    };
    if ($('#taResReview')) $('#taResReview').onclick = () => {
      const rec = TA_LAST_REC || PROF.ta.recent[0];
      if (rec) openTaReview(rec);
    };
    if ($('#hsResHome')) $('#hsResHome').onclick = () => {
      closeModal('modalHsResult');
      if (HSA.on) { HSA.on = false; go('scHome'); return; }
      mLeave(); go('scMulti');
    };
    if ($('#hsResAgain')) $('#hsResAgain').onclick = () => {
      closeModal('modalHsResult');
      if (HSA.on) { startHsAI({ ai: HSA.ai, level: HSA.level }); return; }
      if (MAR.host) { mHostStart(); return; }
      toast('방장이 다시 시작하기를 기다립니다.');
    };
    if ($('#hsResReview')) $('#hsResReview').onclick = () => {
      const rec = HS_LAST_REC || PROF.hs.recent[0];
      if (rec) openHsReview(rec);
    };
    if ($('#hwResHome')) $('#hwResHome').onclick = () => {
      closeModal('modalHwResult');
      if (HWA.on) { HWA.on = false; go('scHome'); return; }
      mLeave(); go('scMulti');
    };
    if ($('#hwResAgain')) $('#hwResAgain').onclick = () => {
      closeModal('modalHwResult');
      if (HWA.on) { startHwAI({ ai: HWA.ai, level: HWA.level }); return; }
      if (MAR.host) { mHostStart(); return; }
      toast('방장이 다시 시작하기를 기다립니다.');
    };
    if ($('#hwResReview')) $('#hwResReview').onclick = () => {
      const rec = PROF.hw.recent[0];
      if (rec) openHwReview(rec);
    };

    /* 시간 경매 — 누르고 버티기 (마우스 · 터치 · 스페이스) */
    const holdBtn = $('#taHold');
    if (holdBtn) {
      let down = false;
      const press = (e) => {
        if (e && e.cancelable) e.preventDefault();
        if (down) return;
        down = true;
        taSubmit('hold');
      };
      const lift = (e) => {
        if (e && e.cancelable && e.type !== 'pointerleave') e.preventDefault();
        if (!down) return;
        down = false;
        taSubmit('release');
      };
      holdBtn.addEventListener('pointerdown', press);
      holdBtn.addEventListener('pointerup', lift);
      holdBtn.addEventListener('pointercancel', lift);
      holdBtn.addEventListener('pointerleave', (e) => { if (down) lift(e); });
      holdBtn.addEventListener('dragstart', (e) => e.preventDefault());
      holdBtn.addEventListener('contextmenu', (e) => e.preventDefault());
      window.addEventListener('keydown', (e) => {
        if (screen !== 'scTa' || e.repeat) return;
        if (e.code !== 'Space' && e.key !== ' ') return;
        if (document.querySelector('.modal:not([hidden])')) return;
        e.preventDefault(); press(e);
      });
      window.addEventListener('keyup', (e) => {
        if (e.code !== 'Space' && e.key !== ' ') return;
        if (!down) return;
        e.preventDefault(); lift(e);
      });
      window.addEventListener('blur', () => { if (down) lift(); });
    }
    /* 비밀번호 모달 — 다인전 참가 */
    if ($('#pwGo')) {
      const old = $('#pwGo').onclick;
      $('#pwGo').onclick = () => {
        if (mPendingJoin) {
          const pw = $('#pwInput').value;
          if (!pw) { $('#pwErr').textContent = '비밀번호를 입력해 주세요.'; return; }
          const pj = mPendingJoin; mPendingJoin = null;
          closeModal('modalPw');
          mJoinRoom(pj.room, pw, pj.role, pj.playing);
          return;
        }
        if (old) old();
      };
    }
  }

  /* 통계 탭 확장 */
  function multiStatTabs(html) {
    return html + `<button type="button" data-stat="ma" class="${statTab === 'ma' ? 'on' : ''}">마이너스 경매</button>
      <button type="button" data-stat="sp" class="${statTab === 'sp' ? 'on' : ''}">시드 포커</button>
      <button type="button" data-stat="ta" class="${statTab === 'ta' ? 'on' : ''}">시간 경매</button>
      <button type="button" data-stat="hs" class="${statTab === 'hs' ? 'on' : ''}">HIT, STAY</button>
      <button type="button" data-stat="hw" class="${statTab === 'hw' ? 'on' : ''}">히든 워드</button>`;
  }

  /* =========================================================
     🏆 종합 서바이벌 (2026-12-16 · v2.0.0)
     · 4~8인 · 3세트 = [메인매치(다인전 1판) → 꼴등 지목 → 1대1 데스매치]
     · 메인매치 1등 = 생존 면제, 꼴등 = 데스매치 직행(탈락 후보)
     · 꼴등이 1등을 뺀 생존자 1명을 지목, 데스매치 패자는 탈락·추방
     · 매 판 시작 전 대기 화면 + ✅ 준비 버튼
     ========================================================= */
  const TOUR_NAMES = ['루나', '카이', '미르', '하린', '도윤', '세라', '이안', '유진', '태오', '노아', '시온', '하루'];
  const TOUR_MGAMES = ['ma', 'sp', 'ta', 'hs', 'hw'];
  const TOUR_DGAMES = ['bw', 's12', 'dp'];
  const TOUR_LABEL = {
    ma: '마이너스 경매', sp: '시드 포커', ta: '시간 경매', hs: 'HIT, STAY', hw: '히든 워드',
    bw: '흑과 백', s12: '십이장기', dp: '양면포커',
  };
  const TOUR_ICON = { ma: '📉', sp: '🌱', ta: '⏱️', hs: '🎲', hw: '💬', bw: '⚫', s12: '🀄', dp: '🃏' };
  const TOUR_TIP = {
    ma: '칩을 걸고 음수 큐브를 경매합니다 · 반영 큐브 합 + 남은 칩이 점수',
    sp: '카드를 남길지 시드를 깔지 고릅니다 · 손패 + 시드 총합이 높으면 이깁니다',
    ta: '버튼을 잡고 버티는 실시간 입찰 · 7라운드 승점 합계',
    hs: '한계 숫자를 넘기지 않게 베팅 · HIT 로 전체 공개, 최후 1인 우승',
    hw: '30초 안에 단어를 정하고 힌트로 맞히기 · 정답 1점',
    bw: '0~8 타일 9장 · 색만 보고 내는 심리전, 5승 선점',
    s12: '3×4 판에서 왕을 노리는 장기 · 왕 포획 또는 트라이',
    dp: '앞뒤 숫자가 다른 20장 · 칩을 걸고 면을 고르는 심리전',
  };
  const TOUR_GAMES = ['scMa', 'scSp', 'scTa', 'scHs', 'scHw', 'scGame', 'scTg', 'scDp'];
  const TOUR_MAIN_PTS = { 1: 5, 2: 3, 3: 2 };
  const TOUR_DUEL_PTS = 3;

  const TOUR = {
    on: false, phase: 'setup', level: 'normal', count: 4,
    me: 'p1', players: [], round: 1, maxSets: 3,
    mainGame: null, duelGame: null, lastMain: null, pair: null,
    seatMap: {}, ready: {}, parts: [], readyKind: '', readyUntil: 0,
    launching: false, timers: [], cdTimer: null, pickTimer: null, pickBusy: false,
    spec: null, setLog: [], final: null, startedAt: 0, finished: false, duelTries: 0,
  };

  const tourP = (id) => TOUR.players.find((p) => p.id === id) || null;
  const tourAlive = () => TOUR.players.filter((p) => p.alive);
  const tourMe = () => tourP(TOUR.me);
  const tourIsMe = (id) => id === TOUR.me;
  function tourClearTimers() {
    TOUR.timers.forEach((t) => clearTimeout(t));
    TOUR.timers = [];
    if (TOUR.cdTimer) { clearInterval(TOUR.cdTimer); TOUR.cdTimer = null; }
    if (TOUR.pickTimer) { clearTimeout(TOUR.pickTimer); TOUR.pickTimer = null; }
    if (TOUR.spec && TOUR.spec.timer) { clearTimeout(TOUR.spec.timer); TOUR.spec.timer = null; }
  }
  function tourAfter(ms, fn) {
    const t = setTimeout(() => { TOUR.timers = TOUR.timers.filter((x) => x !== t); fn(); }, ms);
    TOUR.timers.push(t);
    return t;
  }
  function tourScoreSort(a, b) {
    return (b.score - a.score) || (b.rank1 - a.rank1) || (a.order - b.order);
  }

  /* ---------------------------------------------------------
     기록 — 종합 서바이벌 전적(프로필)
     --------------------------------------------------------- */
  function tourProfile() {
    if (!PROF) return { played: 0, wins: 0, best: 0, games: 0, recent: [] };
    if (!PROF.tour || typeof PROF.tour !== 'object') PROF.tour = { played: 0, wins: 0, best: 0, games: 0, recent: [] };
    const t = PROF.tour;
    ['played', 'wins', 'best', 'games'].forEach((k) => { if (!Number.isFinite(t[k])) t[k] = 0; });
    if (!Array.isArray(t.recent)) t.recent = [];
    return t;
  }

  /* ---------------------------------------------------------
     시작 · 로비
     --------------------------------------------------------- */
  function tourOpen() {
    if (!ACC) return showAccountScreen();
    tourClearTimers();
    TOUR.on = false; TOUR.phase = 'setup'; TOUR.players = []; TOUR.finished = false;
    TOUR.setLog = []; TOUR.final = null; TOUR.spec = null; TOUR.pair = null;
    TOUR.mainGame = null; TOUR.duelGame = null; TOUR.lastMain = null;
    const pr = tourProfile();
    TOUR.count = pr.recent && pr.recent[0] && pr.recent[0].n ? clamp(pr.recent[0].n, 4, 8) : 4;
    TOUR.level = ['easy', 'normal', 'hard'].includes(PROF && PROF.tourLevel) ? PROF.tourLevel : 'normal';
    go('scTour');
    tourRender();
  }

  function tourMakePlayers(n) {
    const pool = TOUR_NAMES.slice();
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = pool[i]; pool[i] = pool[j]; pool[j] = t;
    }
    const list = [{
      id: 'p1', nick: ACC ? ACC.nick : '나', ai: false, alive: true, immune: false,
      score: 0, rank1: 0, mains: [], duels: 0, outRound: 0, order: 1,
    }];
    for (let i = 1; i < n; i++) {
      list.push({
        id: 'p' + (i + 1), nick: pool[i - 1], ai: true, alive: true, immune: false,
        score: 0, rank1: 0, mains: [], duels: 0, outRound: 0, order: i + 1,
      });
    }
    return list;
  }

  function tourStart() {
    if (!ACC) return showAccountScreen();
    tourClearTimers();
    const n = clamp(TOUR.count | 0, 4, 8);
    TOUR.on = true; TOUR.finished = false; TOUR.round = 1; TOUR.maxSets = 3;
    TOUR.players = tourMakePlayers(n);
    TOUR.setLog = []; TOUR.final = null; TOUR.spec = null; TOUR.pair = null;
    TOUR.lastMain = null; TOUR.mainGame = null; TOUR.duelGame = null; TOUR.me = 'p1';
    TOUR.startedAt = Date.now();
    if (PROF) { PROF.tourLevel = TOUR.level; saveProfile(); }
    go('scTour');
    sfx.tap();
    tourBeginSet();
  }

  function tourAbort() {
    if (!TOUR.on) return;
    tourClearTimers();
    TOUR.on = false; TOUR.phase = 'setup'; TOUR.spec = null; TOUR.pair = null;
    document.body.classList.remove('tour-spec');
    closeModal('modalNotice');
  }

  function tourExitToHome() {
    tourAbort();
    go('scHome');
  }

  /* ---------------------------------------------------------
     세트 진행
     --------------------------------------------------------- */
  function tourBeginSet() {
    if (!TOUR.on) return;
    const alive = tourAlive();
    TOUR.players.forEach((p) => { p.immune = false; });
    if (alive.length <= 1) return tourFinish();
    if (alive.length === 2) {
      /* 남은 두 명 — 파이널 1대1 (승자가 최후 1인) */
      TOUR.pair = { picker: null, target: null, a: alive[0].id, b: alive[1].id, final: true };
      TOUR.duelGame = tourPickDuel(null);
      TOUR.phase = 'ready-duel';
      TOUR.lastMain = null;
      tourReadyOpen('duel');
      return;
    }
    TOUR.mainGame = tourPickMain(alive.length);
    TOUR.phase = 'ready-main';
    tourReadyOpen('main');
  }

  function tourPickMain(n) {
    let pool = TOUR_MGAMES.filter((g) => (g === 'hs' ? n <= 6 : true));
    pool = pool.filter((g) => g !== TOUR.mainGame);
    if (!pool.length) pool = TOUR_MGAMES.slice();
    return pool[Math.floor(Math.random() * pool.length)];
  }
  function tourPickDuel(avoid) {
    const pool = TOUR_DGAMES.filter((g) => g !== avoid);
    const src = pool.length ? pool : TOUR_DGAMES;
    return src[Math.floor(Math.random() * src.length)];
  }

  /* ---------------------------------------------------------
     대기 화면 — 카운트다운 + 준비 버튼
     --------------------------------------------------------- */
  function tourReadyOpen(kind) {
    tourClearTimers();
    TOUR.readyKind = kind;
    TOUR.ready = {}; TOUR.launching = false;
    TOUR.readyUntil = Date.now() + 6000;
    TOUR.parts = kind === 'main' ? tourAlive().map((p) => p.id)
      : (TOUR.pair && TOUR.pair.final ? [TOUR.pair.a, TOUR.pair.b] : [TOUR.pair.picker, TOUR.pair.target]);
    go('scTour');
    tourRender();
    TOUR.parts.forEach((pid, i) => {
      const p = tourP(pid);
      if (!p || !p.ai) return;
      tourAfter(760 + i * 300 + Math.round(Math.random() * 320), () => {
        if (!TOUR.on || TOUR.phase.indexOf('ready') !== 0) return;
        TOUR.ready[pid] = true;
        tourRender();
        tourMaybeStart();
      });
    });
    tourCdStart();
  }

  function tourCdStart() {
    if (TOUR.cdTimer) { clearInterval(TOUR.cdTimer); TOUR.cdTimer = null; }
    TOUR.cdTimer = setInterval(() => {
      const el = $('#trCd');
      if (!el) return;
      const left = Math.max(0, Math.ceil((TOUR.readyUntil - Date.now()) / 1000));
      el.textContent = left > 0 ? String(left) : '—';
      const box = el.closest('.tr-cd');
      if (box) box.classList.toggle('urgent', left > 0 && left <= 3);
      const lab = $('#trCdLab');
      if (lab) lab.textContent = left > 0 ? '대기' : (tourAllReady() ? '곧 시작' : '준비를 누르세요');
      if (left <= 0 && TOUR.cdTimer) { clearInterval(TOUR.cdTimer); TOUR.cdTimer = null; }
    }, 250);
  }

  function tourAllReady() {
    return TOUR.parts.every((pid) => !!TOUR.ready[pid]);
  }

  function tourReadyPress() {
    const me = tourMe();
    if (!me || !TOUR.on) return;
    if (TOUR.parts.indexOf(me.id) < 0) return;
    TOUR.ready[me.id] = true;
    sfx.tap();
    tourRender();
    tourMaybeStart();
  }

  function tourMaybeStart() {
    if (!TOUR.on || TOUR.launching) return;
    if (!tourAllReady()) return;
    TOUR.launching = true;
    tourAfter(520, () => {
      if (!TOUR.on) return;
      TOUR.launching = false;
      if (TOUR.phase === 'ready-main') tourStartMain();
      else if (TOUR.phase === 'ready-duel') tourStartDuel();
    });
  }

  /* ---------------------------------------------------------
     메인 매치 — 다인전 1판
     --------------------------------------------------------- */
  function tourStartMain() {
    const alive = tourAlive();
    const seats = alive.map((p, i) => ({ seat: 's' + (i + 1), nick: p.nick }));
    TOUR.seatMap = {};
    alive.forEach((p, i) => { TOUR.seatMap['s' + (i + 1)] = p.id; });
    TOUR.phase = 'main';
    const opts = { seats, level: TOUR.level, tour: true };
    const g = TOUR.mainGame;
    if (g === 'ma') startMaAI(opts);
    else if (g === 'sp') startSpAI(opts);
    else if (g === 'ta') startTaAI(opts);
    else if (g === 'hs') startHsAI(opts);
    else startHwAI(opts);
  }

  /** 엔진 순위 → 확정 순서 (동점은 최종 점수 → 종합 점수 → 좌석 순) */
  function tourOrderRows(rows) {
    const list = (rows || []).map((r) => Object.assign({}, r, {
      pid: TOUR.seatMap[r.seat] || null,
      metric: Number(r.score != null ? r.score : (r.stack != null ? r.stack : (r.points != null ? r.points : (r.chips || 0)))) || 0,
    })).filter((r) => r.pid);
    list.sort((a, b) => (a.rank - b.rank) || (b.metric - a.metric)
      || ((tourP(b.pid) || {}).score - (tourP(a.pid) || {}).score)
      || ((tourP(a.pid) || {}).order - (tourP(b.pid) || {}).order));
    list.forEach((r, i) => { r.pos = i + 1; });
    return list;
  }

  function tourMainDone(gameKey, view) {
    if (!TOUR.on || TOUR.phase !== 'main') return;
    const over = (view && view.over) || {};
    const rows = tourOrderRows(over.ranking || []);
    if (!rows.length) { toast('경기 결과를 읽지 못했습니다', true); return tourExitToHome(); }
    const first = rows[0], last = rows[rows.length - 1];
    rows.forEach((r) => {
      const p = tourP(r.pid);
      if (!p) return;
      const pts = TOUR_MAIN_PTS[r.pos] || 1;
      p.score += pts;
      p.mains.push(r.pos);
      if (r.pos === 1) p.rank1 += 1;
    });
    const fp = tourP(first.pid), lp = tourP(last.pid);
    if (fp) fp.immune = true;
    TOUR.lastMain = {
      game: gameKey, order: rows.map((r) => ({
        pid: r.pid, nick: (tourP(r.pid) || {}).nick || r.nick, pos: r.pos, metric: r.metric, tag: r.tag || '',
      })), first: first.pid, last: last.pid,
    };
    TOUR.duelGame = tourPickDuel(TOUR.duelGame);
    TOUR.pair = null;
    TOUR.phase = 'pick';
    go('scTour');
    tourRender();
    if (lp && lp.ai) {
      TOUR.pickTimer = setTimeout(() => {
        TOUR.pickTimer = null;
        if (!TOUR.on || TOUR.phase !== 'pick') return;
        tourDoPick(tourAiPick());
      }, 1700);
    }
  }

  function tourPickPool() {
    const alive = tourAlive();
    const first = TOUR.lastMain ? TOUR.lastMain.first : null;
    const last = TOUR.lastMain ? TOUR.lastMain.last : null;
    return alive.filter((p) => p.id !== first && p.id !== last);
  }

  function tourAiPick() {
    const pool = tourPickPool();
    if (!pool.length) return null;
    const sorted = pool.slice().sort((a, b) => b.score - a.score);
    if (Math.random() < 0.6) return sorted[0].id;
    return pool[Math.floor(Math.random() * pool.length)].id;
  }

  function tourDoPick(pid) {
    if (!TOUR.on || TOUR.phase !== 'pick') return;
    const target = tourP(pid);
    if (!target) return;
    if (TOUR.pickTimer) { clearTimeout(TOUR.pickTimer); TOUR.pickTimer = null; }
    TOUR.pair = { picker: TOUR.lastMain.last, target: pid, a: TOUR.lastMain.last, b: pid, final: false };
    TOUR.duelGame = tourPickDuel(TOUR.duelGame);
    TOUR.phase = 'ready-duel';
    sfx.slide();
    tourReadyOpen('duel');
  }

  /* ---------------------------------------------------------
     데스매치 — 1대1 1판
     --------------------------------------------------------- */
  function tourStartDuel() {
    const pair = TOUR.pair;
    if (!pair) return tourExitToHome();
    const inA = pair.a === TOUR.me, inB = pair.b === TOUR.me;
    const meIn = inA || inB;
    TOUR.phase = 'duel';
    TOUR.duelTries = TOUR.duelTries || 0;
    const oppId = meIn ? (inA ? pair.b : pair.a) : null;
    const oppName = oppId ? (tourP(oppId) || {}).nick || '상대' : '';
    const g = TOUR.duelGame;
    if (meIn) {
      const opts = { tour: true, meName: ACC ? ACC.nick : '나', oppName };
      if (g === 'bw') startAIGame(TOUR.level, opts);
      else if (g === 's12') startTgAI(TOUR.level, opts);
      else startDpAI(TOUR.level, opts);
      return;
    }
    /* 둘 다 AI — 관전 */
    TOUR.phase = 'spec';
    tourSpecStart(g);
  }

  function tourDuelDone(gameKey, view) {
    if (!TOUR.on) return;
    const pair = TOUR.pair;
    if (!pair) return tourExitToHome();
    const over = (view && view.over) || {};
    let winnerSeat = over.winner;
    if (gameKey === 'dp' && over.draw) winnerSeat = 'draw';
    if (!winnerSeat || winnerSeat === 'draw') {
      TOUR.duelTries += 1;
      if (TOUR.duelTries < 3) {
        toast('무승부 — 같은 게임으로 한 판 더 합니다');
        TOUR.phase = 'ready-duel';
        tourReadyOpen('duel');
        return;
      }
      /* 세 번 무승부 → 종합 점수 우위 */
      const a = tourP(pair.a) || {}, b = tourP(pair.b) || {};
      winnerSeat = (b.score > a.score) ? 'p2' : 'p1';
      if (pair.final) { /* fallthrough */ }
    }
    const winnerId = winnerSeat === 'p1' ? pair.a : pair.b;
    const loserId = winnerSeat === 'p1' ? pair.b : pair.a;
    tourDuelResolve(winnerId, loserId, gameKey);
  }

  function tourDuelResolve(winnerId, loserId, gameKey) {
    const w = tourP(winnerId), l = tourP(loserId);
    if (!w || !l) return tourExitToHome();
    w.score += TOUR_DUEL_PTS;
    w.duels += 1;
    const wasFinal = !!(TOUR.pair && TOUR.pair.final);
    l.alive = false; l.outRound = TOUR.round;
    l.outBy = 'duel';
    TOUR.setLog.push({
      round: TOUR.round, game: gameKey, final: wasFinal,
      mainFirst: TOUR.lastMain ? TOUR.lastMain.first : null,
      mainLast: TOUR.lastMain ? TOUR.lastMain.last : null,
      picker: TOUR.pair ? TOUR.pair.picker : null,
      target: TOUR.pair ? TOUR.pair.target : null,
      winner: winnerId, loser: loserId,
    });
    TOUR.duelTries = 0;
    if (l.id === TOUR.me) {
      TOUR.phase = 'out';
      TOUR.finished = true;
      tourRecord(true);
      go('scTour');
      tourRender();
      notice('데스매치 패배로 탈락·추방되었습니다.', () => { /* 보드에서 순위와 한 번 더를 고를 수 있다 */ });
      return;
    }
    if (wasFinal) return tourFinish();
    TOUR.phase = 'set-summary';
    go('scTour');
    tourRender();
  }

  function tourNextSet() {
    if (!TOUR.on) return;
    TOUR.round += 1;
    if (TOUR.round > TOUR.maxSets) return tourFinish();
    tourBeginSet();
  }

  /* ---------------------------------------------------------
     최종 결과
     --------------------------------------------------------- */
  function tourChampion() {
    const alive = tourAlive();
    if (alive.length === 1) return alive[0];
    const sorted = alive.slice().sort(tourScoreSort);
    return sorted[0] || null;
  }

  function tourFinish() {
    if (!TOUR.on) return;
    tourClearTimers();
    document.body.classList.remove('tour-spec');
    TOUR.phase = 'final';
    TOUR.finished = true;
    const champ = tourChampion();
    const list = TOUR.players.slice().sort((a, b) => (Number(b.alive) - Number(a.alive)) || (b.score - a.score) || (b.rank1 - a.rank1) || (a.order - b.order));
    const iWon = !!(champ && champ.id === TOUR.me);
    TOUR.final = { champ: champ ? champ.id : null, iWon, list: list.map((p) => ({ id: p.id, nick: p.nick, score: p.score, alive: p.alive, mains: p.mains.slice(), duels: p.duels, outRound: p.outRound })) };
    tourRecord(iWon);
    /* 최종 결과 — 플레이어별 결과 순차 공개 → 🏆 우승 배너 → 최종 화면 */
    const ranking = list.map((p, i) => ({
      seat: p.id, nick: p.nick, rank: i + 1, score: p.score | 0, alive: p.alive,
      outRound: p.outRound | 0, mains: p.mains || [], duels: p.duels | 0,
    }));
    const tv = { over: { ranking, champName: champ ? champ.nick : '', championId: champ ? champ.id : null, rounds: TOUR.round }, order: TOUR.players.map((p) => p.id), names: {}, seat: TOUR.me };
    mgEndSequence('tour', tv, TOUR.me, () => { go('scTour'); tourRender(); }, null);
  }

  function tourRecord(playedOut) {
    const t = tourProfile();
    const champ = TOUR.final && TOUR.final.champ ? tourP(TOUR.final.champ) : null;
    const iWon = !!(champ && champ.id === TOUR.me);
    t.played += 1;
    t.games += TOUR.setLog.reduce((n, x) => n + (x.final ? 1 : 2), 0);
    if (iWon) { t.wins += 1; t.best = Math.max(t.best || 0, (tourMe() || {}).score || 0); }
    const me = tourMe() || {};
    t.recent.unshift({
      at: Date.now(), n: TOUR.players.length, win: iWon,
      alive: !!me.alive, score: me.score | 0,
      out: me.outRound | 0, champ: champ ? champ.nick : '',
    });
    t.recent = t.recent.slice(0, 8);
    saveProfile();
  }

  /* ---------------------------------------------------------
     관전 — 둘 다 AI 인 데스매치 (엔진 시뮬레이션 → 실시간 재생)
     --------------------------------------------------------- */
  function tourSpecStart(gameKey) {
    const pair = TOUR.pair || {};
    const a = tourP(pair.a) || { nick: 'A' }, b = tourP(pair.b) || { nick: 'B' };
    let sim = null;
    try {
      if (gameKey === 'bw') sim = tourSimBw(TOUR.level);
      else if (gameKey === 's12') sim = tourSimS12(TOUR.level);
      else sim = tourSimDp(TOUR.level);
    } catch (e) { sim = null; }
    if (!sim || !sim.events.length) {
      /* 시뮬레이션이 실패하면 점수 우위로 판정 (막히지 않게) */
      const w = ((tourP(pair.a) || {}).score || 0) >= ((tourP(pair.b) || {}).score || 0) ? pair.a : pair.b;
      tourDuelResolve(w, w === pair.a ? pair.b : pair.a, gameKey);
      return;
    }
    TOUR.spec = { game: gameKey, a: a.nick, b: b.nick, events: sim.events, i: 0, timer: null, sim, done: false };
    TOUR.phase = 'spec';
    go('scTour');
    tourRender();
    tourSpecTick();
  }

  function tourSpecTick() {
    const s = TOUR.spec;
    if (!s || !TOUR.on) return;
    if (s.i >= s.events.length) {
      s.done = true;
      tourRender();
      s.timer = setTimeout(() => {
        s.timer = null;
        if (!TOUR.on || TOUR.phase !== 'spec') return;
        const pair = TOUR.pair || {};
        const winnerId = s.sim.winner === 'a' ? pair.a : pair.b;
        const loserId = s.sim.winner === 'a' ? pair.b : pair.a;
        TOUR.spec = null;
        tourDuelResolve(winnerId, loserId, s.game);
      }, 1600);
      return;
    }
    const ev = s.events[s.i];
    s.i += 1;
    tourSpecPaint(ev);
    const wait = ev.wait || 520;
    s.timer = setTimeout(() => { s.timer = null; tourSpecTick(); }, wait);
  }

  function tourSpecPaint(ev) {
    const log = $('#trSpecLog');
    const stat = $('#trSpecStat');
    if (stat && ev.state) stat.innerHTML = ev.state;
    if (!log) return;
    const row = document.createElement('div');
    row.className = 'tr-log-row' + (ev.kind === 'end' ? ' win' : ev.kind === 'cut' ? ' cut' : '');
    row.innerHTML = `<i>${esc(ev.tag || '')}</i><span>${ev.text}</span>`;
    log.appendChild(row);
    while (log.children.length > 40) log.removeChild(log.firstChild);
    log.scrollTop = log.scrollHeight;
  }

  /* ---- 흑과 백 시뮬레이션 ---- */
  function tourSimBw(level) {
    const g = BW.createGame(Math.random() < 0.5 ? 'p1' : 'p2');
    const ai = { p1: BW.createAI(level), p2: BW.createAI(level) };
    const events = [];
    const nm = (s) => (s === 'p1' ? 'A' : 'B');
    let guard = 0;
    while (!g.over && guard++ < 60) {
      if (g.phase === 'open') {
        const seat = g.lead;
        const t = ai[seat].pickLead(g.tiles[seat].slice());
        if (BW.playLead(g, t).err) break;
      } else if (g.phase === 'leading') {
        const seat = g.lead, opp = BW.other(seat);
        const t = ai[opp].pickFollow(g.tiles[opp].slice(), g.pending.color);
        const r = BW.playFollow(g, t);
        if (r.err) break;
        const e = r.entry;
        ai[opp].observe(e.followTile, e.winner === opp ? 'win' : e.winner === seat ? 'lose' : 'draw', e.leadColor);
        const zc = (e.leadTile === 0 && e.followTile === 8) || (e.leadTile === 8 && e.followTile === 0);
        events.push({
          tag: 'R' + e.round,
          text: `${nm(seat)} ${e.leadTile}(${BW.colorName(BW.colorOf(e.leadTile))}) vs ${nm(opp)} ${e.followTile}(${BW.colorName(BW.colorOf(e.followTile))}) → <b>${e.winner ? nm(e.winner) + ' 승' : '무승부'}</b>${zc ? ' · 0으로 8 잡기!' : ''}`,
          state: `<span>A <b>${g.scores.p1}</b></span><span class="dim">:</span><span><b>${g.scores.p2}</b> B</span>`,
          wait: 620,
        });
      } else break;
    }
    const over = g.over || {};
    const winner = over.winner === 'p2' ? 'b' : over.winner === 'p1' ? 'a' : (g.scores.p1 >= g.scores.p2 ? 'a' : 'b');
    events.push({
      tag: 'END',
      kind: 'end',
      text: `최종 <b>${g.scores.p1} : ${g.scores.p2}</b> — ${winner === 'a' ? 'A' : 'B'} 승리`,
      state: `<span>A <b>${g.scores.p1}</b></span><span class="dim">:</span><span><b>${g.scores.p2}</b> B</span>`,
      wait: 300,
    });
    return { events, winner };
  }

  /* ---- 십이장기 시뮬레이션 ---- */
  function tourSimS12(level) {
    const s = S12.createGame(Math.random() < 0.5 ? 'p1' : 'p2');
    const events = [];
    const nm = (x) => (x === 'p1' ? 'A' : 'B');
    const pname = (p) => (S12.HANJA && S12.HANJA[p]) || p;
    const sq = (i) => {
      if (i == null || i < 0) return '?';
      const f = i % S12.W, r = Math.floor(i / S12.W);
      return String.fromCharCode(65 + f) + (r + 1);
    };
    let guard = 0;
    while (!s.over && guard++ < 300) {
      const seat = s.turn;
      const mv = S12.pickMove(s, level);
      if (!mv) break;
      const r = S12.applyMove(s, mv);
      if (!r.ok) break;
      const e = r.entry || {};
      const big = e.capture || e.promoted || e.check || e.try;
      if (big || guard % 6 === 0) {
        let txt = `${nm(seat)} ${pname(e.piece || '')} ${sq(e.from)}→${sq(e.to)}`;
        if (e.capture) txt += ` · <b>${pname(e.capture)} 포획</b>`;
        if (e.promoted) txt += ' · 侯 승격';
        if (e.check) txt += ' · 장군';
        events.push({
          tag: '#' + (e.n || s.ply),
          text: txt,
          state: `<span>A 포로 <b>${s.captured.p1.length}</b></span><span class="dim">·</span><span>B 포로 <b>${s.captured.p2.length}</b></span>`,
          wait: big ? 720 : 380,
        });
      }
    }
    const over = s.over || {};
    const winner = over.winner === 'p2' ? 'b' : over.winner === 'p1' ? 'a' : ((s.captured.p1.length >= s.captured.p2.length) ? 'a' : 'b');
    const why = over.reason === 'king' ? '왕 포획' : over.reason === 'try' ? '트라이 성공' : over.reason === 'stuck' ? '상대가 둘 수 없음' : '경기 종료';
    events.push({
      tag: 'END', kind: 'end',
      text: `<b>${winner === 'a' ? 'A' : 'B'} 승리</b> — ${why}`,
      state: `<span>A 포로 <b>${s.captured.p1.length}</b></span><span class="dim">·</span><span>B 포로 <b>${s.captured.p2.length}</b></span>`,
      wait: 300,
    });
    return { events, winner };
  }

  /* ---- 양면포커 시뮬레이션 ---- */
  function tourSimDp(level) {
    const g = DPE.createGame(Math.random() < 0.5 ? 'p1' : 'p2');
    const ai = { p1: DPE.createAI(level), p2: DPE.createAI(level) };
    const nm = (x) => (x === 'p1' ? 'A' : 'B');
    const events = [];
    let guard = 0;
    let lastRound = 0;
    while (!g.over && guard++ < 4000) {
      if (g.phase === 'wait') { DPE.startRound(g); continue; }
      if (g.phase === 'pick') {
        const who = !g.pick.p1 ? 'p1' : (!g.pick.p2 ? 'p2' : null);
        if (!who) break;
        const a = ai[who].act(g, who);
        const r = DPE.act(g, who, a);
        if (!r.ok) { break; }
        continue;
      }
      if (g.phase === 'act') {
        const who = g.actor;
        if (!who) break;
        const a = ai[who].act(g, who);
        const r = DPE.act(g, who, a);
        if (!r.ok) {
          const fb = DPE.autoAction(g, who);
          if (!fb || !DPE.act(g, who, fb).ok) break;
        }
        continue;
      }
      if (g.phase === 'showdown') {
        const e = g.result || {};
        if (e.round && e.round !== lastRound) {
          lastRound = e.round;
          const cd = (c) => (c && c.front != null ? `앞${c.front}·뒤${c.back}` : '?');
          events.push({
            tag: 'R' + e.round,
            text: `${nm('p1')} ${cd(e.cards && e.cards.p1)} vs ${nm('p2')} ${cd(e.cards && e.cards.p2)} → <b>${e.draw ? '무승부' : nm(e.winner) + ' 승'}</b>${e.dbl ? ' · 양면베팅' : ''} · 팟 ${e.pot | 0}`,
            state: `<span>${nm('p1')} <b>${g.stacks.p1}</b>칩</span><span class="dim">:</span><span><b>${g.stacks.p2}</b>칩 ${nm('p2')}</span>`,
            wait: 640,
          });
        }
        if (!DPE.nextRound(g)) break;
        continue;
      }
      break;
    }
    const over = g.over || {};
    const winner = over.winner === 'p2' ? 'b' : over.winner === 'p1' ? 'a' : (g.stacks.p1 >= g.stacks.p2 ? 'a' : 'b');
    events.push({
      tag: 'END', kind: 'end',
      text: `<b>${winner === 'a' ? 'A' : 'B'} 승리</b> · 칩 ${g.stacks.p1} : ${g.stacks.p2}`,
      state: `<span>${nm('p1')} <b>${g.stacks.p1}</b>칩</span><span class="dim">:</span><span><b>${g.stacks.p2}</b>칩 ${nm('p2')}</span>`,
      wait: 300,
    });
    return { events, winner };
  }

  /* ---------------------------------------------------------
     렌더
     --------------------------------------------------------- */
  const TOUR_LV = { easy: '쉬움', normal: '보통', hard: '어려움' };

  function tourRender() {
    if (screen !== 'scTour') return;
    const sub = $('#tourSub');
    if (sub) {
      sub.textContent = !TOUR.on ? '4~8명 · 3세트 · 6판'
        : TOUR.phase === 'final' ? '최종 결과'
          : TOUR.phase === 'out' ? '탈락'
            : `세트 ${Math.min(TOUR.round, TOUR.maxSets)} / ${TOUR.maxSets} · 생존 ${tourAlive().length}명`;
    }
    const body = $('#tourBody');
    if (!body) return;
    if (!TOUR.on) { body.innerHTML = tourSetupHtml(); tourBindSetup(); mgRoundBadge('', false); return; }
    if (TOUR.phase === 'final' || TOUR.phase === 'out') mgRoundBadge('', false);
    else {
      const setsLeft = Math.max(1, TOUR.maxSets - Math.min(TOUR.round, TOUR.maxSets) + 1);
      if (setsLeft <= 2) mgRoundBadge(setsLeft <= 1 ? '🔥 마지막 세트!' : `⏳ ${setsLeft}세트 남음`, setsLeft <= 1);
      else mgRoundBadge('', false);
    }
    body.innerHTML = tourStageHtml();
    tourBindStage();
  }

  function tourSetupHtml() {
    const pr = tourProfile();
    const counts = [4, 5, 6, 7, 8].map((n) => `<button class="tr-chip ${n === TOUR.count ? 'on' : ''}" type="button" data-tcount="${n}">${n}인</button>`).join('');
    const lvls = ['easy', 'normal', 'hard'].map((k) => `<button class="tr-chip ${k === TOUR.level ? 'on' : ''}" type="button" data-tlevel="${k}">${TOUR_LV[k]}</button>`).join('');
    return `
      <div class="tr-hero">
        <div class="tr-hero-art">🏆</div>
        <div class="tr-hero-copy">
          <h2>종합 서바이벌</h2>
          <p>한 판이 아니라 <b>3세트 · 6판</b>의 생존 게임입니다. 메인매치에서 <b>1등은 생존 면제</b>, <b>꼴등은 1대1 데스매치</b>로 갑니다. 꼴등이 1등을 뺀 생존자 한 명을 지목하고, 데스매치에서 지면 <b>그 자리에서 탈락·추방</b>됩니다.</p>
        </div>
      </div>
      <div class="tr-card">
        <div class="tr-card-head"><b>참가 인원</b><span>4 ~ 8명 · 나머지는 AI</span></div>
        <div class="tr-chips">${counts}</div>
      </div>
      <div class="tr-card">
        <div class="tr-card-head"><b>AI 난이도</b><span>메인매치 · 데스매치 모두 같은 난이도</span></div>
        <div class="tr-chips">${lvls}</div>
      </div>
      <div class="tr-foot">
        <button class="btn primary big" id="tourStartBtn" type="button">🏆 토너먼트 시작 (${TOUR.count}인)</button>
        <button class="btn ghost big" id="tourHomeBtn" type="button">서바이벌 홈으로</button>
        <p class="tr-hint">3세트 끝에 최후 1인이 우승합니다 · 메인매치 · 데스매치 모두 AI 난이도 <b>${TOUR_LV[TOUR.level]}</b></p>
      </div>
      <div class="tr-rules">
        <h3>진행 방식</h3>
        <ol>
          <li><i>1</i><b>메인매치</b> — 다인전 게임 1판. 1등은 면제, 꼴등은 탈락 후보.</li>
          <li><i>2</i><b>지목</b> — 꼴등이 1등을 뺀 생존자 중 한 명을 데스매치 상대로 지목.</li>
          <li><i>3</i><b>데스매치</b> — 1대1 게임 1판. 이기면 생존, 지면 탈락·추방.</li>
          <li><i>4</i>이렇게 <b>3세트</b>. 두 명이 남으면 그 세트는 <b>최종 결승</b> 1대1로 치릅니다.</li>
          <li><i>5</i>3세트 뒤에도 여럿이 살아남으면 <b>종합 점수</b>(1위 5점 · 2위 3점 · 3위 2점 · 데스매치 승 3점) 1위가 우승.</li>
          <li><i>6</i>매 판 시작 전 <b>✅ 준비</b>를 눌러야 경기가 시작됩니다.</li>
          <li><i>7</i>지금은 <b>AI와의 토너먼트</b>입니다. 친구와 함께하는 온라인 방은 다음 업데이트에서 열립니다.</li>
        </ol>
      </div>
      <div class="tr-record">
        <span>종합 서바이벌 전적 <b>${pr.played}회</b></span>
        <span>우승 <b>${pr.wins}회</b></span>
        <span>최고 점수 <b>${pr.best || 0}</b></span>
        ${pr.recent[0] ? `<span>지난 판 <b>${esc(pr.recent[0].champ || '-')}</b> 우승</span>` : ''}
      </div>
`;
  }

  function tourBindSetup() {
    $$('#tourBody [data-tcount]').forEach((b) => {
      b.onclick = () => { TOUR.count = clamp(Number(b.dataset.tcount) || 4, 4, 8); sfx.tap(); tourRender(); };
    });
    $$('#tourBody [data-tlevel]').forEach((b) => {
      b.onclick = () => { TOUR.level = b.dataset.tlevel || 'normal'; sfx.tap(); tourRender(); };
    });
    if ($('#tourStartBtn')) $('#tourStartBtn').onclick = tourStart;
    if ($('#tourHomeBtn')) $('#tourHomeBtn').onclick = () => go('scHome');
  }

  function tourPlayerCard(p) {
    const cls = ['tr-pl'];
    if (p.id === TOUR.me) cls.push('me');
    if (!p.alive) cls.push('out');
    if (p.immune) cls.push('immune');
    if (TOUR.pair && TOUR.pair.picker === p.id) cls.push('cand');
    if (TOUR.pair && TOUR.pair.target === p.id) cls.push('picked');
    let tag = '';
    if (!p.alive) tag = '<span class="trp-tag out">탈락</span>';
    else if (TOUR.pair && TOUR.pair.target === p.id) tag = '<span class="trp-tag cand">지목</span>';
    else if (TOUR.pair && TOUR.pair.picker === p.id) tag = '<span class="trp-tag cand">지목자</span>';
    else if (p.immune) tag = '<span class="trp-tag imm">면제</span>';
    else if (p.id === TOUR.me) tag = '<span class="trp-tag me">나</span>';
    const sub = p.alive ? `${p.score}점 · 메인 ${p.mains.length}판` : `${p.outRound}세트 탈락`;
    return `<div class="${cls.join(' ')}">
      <span class="trp-ava">${p.ai ? '🤖' : '🙂'}</span>
      <span class="trp-info"><b class="trp-name">${esc(p.nick)}${p.id === TOUR.me ? ' (나)' : ''}</b><span class="trp-sub">${sub}</span></span>
      ${tag}
    </div>`;
  }

  function tourStageHtml() {
    if (TOUR.phase === 'final' || TOUR.phase === 'out') {
      return `<div class="tr-stage is-end">${tourPanelHtml()}</div>`;
    }
    const alive = tourAlive();
    let phaseCls = 'main', phaseTxt = '메인매치';
    if (TOUR.phase === 'pick') { phaseCls = 'pick'; phaseTxt = '지목'; }
    else if (TOUR.phase === 'ready-duel' || TOUR.phase === 'duel' || TOUR.phase === 'spec') { phaseCls = 'duel'; phaseTxt = '데스매치'; }
    else if (TOUR.phase === 'set-summary') { phaseCls = 'pick'; phaseTxt = '세트 정리'; }
    else if (TOUR.phase === 'final') { phaseCls = 'pick'; phaseTxt = '최종 결과'; }
    else if (TOUR.phase === 'out') { phaseCls = 'duel'; phaseTxt = '탈락'; }
    const setTxt = TOUR.phase === 'final' ? '종합 서바이벌'
      : (TOUR.pair && TOUR.pair.final ? '최종 결승' : `세트 ${Math.min(TOUR.round, TOUR.maxSets)}`);
    const cd = (TOUR.phase === 'ready-main' || TOUR.phase === 'ready-duel')
      ? `<span class="tr-cd" id="trCdBox"><b id="trCd">6</b><span id="trCdLab">대기</span></span>` : '';
    return `<div class="tr-stage">
      <div class="tr-top">
        <span class="tr-setpill">${esc(setTxt)}<i>· 생존 ${alive.length} / ${TOUR.players.length}</i></span>
        <span class="tr-phasepill ${phaseCls}">${phaseTxt}</span>
        ${cd}
      </div>
      <div class="tr-players">${TOUR.players.map(tourPlayerCard).join('')}</div>
      ${tourPanelHtml()}
    </div>`;
  }

  function tourPanelHtml() {
    if (TOUR.phase === 'ready-main') return tourReadyHtml();
    if (TOUR.phase === 'pick') return tourPickHtml();
    if (TOUR.phase === 'ready-duel') return tourReadyHtml();
    if (TOUR.phase === 'spec') return tourSpecHtml();
    if (TOUR.phase === 'set-summary') return tourSummaryHtml();
    if (TOUR.phase === 'final') return tourFinalHtml();
    if (TOUR.phase === 'out') return tourOutHtml();
    return '<div class="tr-panel"><p>준비 중…</p></div>';
  }

  function tourReadyHtml() {
    const kind = TOUR.readyKind;
    const isMain = kind === 'main';
    const game = isMain ? TOUR.mainGame : TOUR.duelGame;
    const parts = TOUR.parts.map((pid) => {
      const p = tourP(pid) || {};
      return `<span class="tr-rdy ${TOUR.ready[pid] ? 'on' : ''}">${TOUR.ready[pid] ? '✓ ' : ''}${esc(p.nick || '')}</span>`;
    }).join('');
    const meIn = TOUR.parts.indexOf(TOUR.me) >= 0;
    const meReady = !!TOUR.ready[TOUR.me];
    let head = '';
    if (isMain) {
      head = `<div class="tr-main">
          <span class="tr-main-art">${TOUR_ICON[game] || '🎮'}</span>
          <span class="tr-main-copy"><b>${esc(TOUR_LABEL[game] || '')}</b><span>${esc(TOUR_TIP[game] || '')}</span></span>
          <span class="tr-main-tag">메인매치 · ${tourAlive().length}인</span>
        </div>
        <p>1등은 <b>생존 면제</b>, 꼴등은 <b>데스매치행</b>. 모두 준비되면 시작합니다.</p>`;
    } else {
      const pair = TOUR.pair || {};
      const pa = tourP(pair.a) || {}, pb = tourP(pair.b) || {};
      const picker = pair.picker ? tourP(pair.picker) : null;
      const finalTxt = pair.final ? '마지막 두 명의 <b>최종 결승</b>입니다. 이긴 사람이 최후 1인 우승!' : '';
      head = `<div class="tr-vs">
          <div class="tr-vs-card ${!pair.final && pair.picker === pair.a ? 'picker' : ''}"><b>${esc(pa.nick || '')}${pair.a === TOUR.me ? ' (나)' : ''}</b><span>${pair.final ? '결승 진출' : (pair.picker === pair.a ? '꼴등 · 지목자' : '지목됨')}</span></div>
          <span class="tr-vs-x">VS</span>
          <div class="tr-vs-card ${!pair.final && pair.picker === pair.b ? 'picker' : ''}"><b>${esc(pb.nick || '')}${pair.b === TOUR.me ? ' (나)' : ''}</b><span>${pair.final ? '결승 진출' : (pair.picker === pair.b ? '꼴등 · 지목자' : '지목됨')}</span></div>
        </div>
        <p>${finalTxt || (picker ? `<b>${esc(picker.nick)}</b>님이 <b>${esc((pair.target === pa ? pa : pb).nick || '')}</b>님을 지목했습니다. 지면 탈락·추방입니다.` : '')}</p>
        <div class="tr-main">
          <span class="tr-main-art">${TOUR_ICON[game] || '⚔️'}</span>
          <span class="tr-main-copy"><b>${esc(TOUR_LABEL[game] || '')}</b><span>${esc(TOUR_TIP[game] || '')}</span></span>
          <span class="tr-main-tag">데스매치 · 1대1</span>
        </div>`;
    }
    const btn = meIn
      ? `<button class="btn primary big ${meReady ? 'on' : ''}" id="trReadyBtn" type="button" ${meReady ? 'disabled' : ''}>${meReady ? '✅ 준비 완료 — 곧 시작합니다' : '✅ 준비'}</button>`
      : `<p class="tr-hint">${tourAllReady() ? '곧 시작합니다…' : '참가자들이 준비하는 중입니다…'}</p>`;
    return `<div class="tr-panel">
      <div class="tr-panel-head"><h3>${isMain ? '다음 경기' : '데스매치 준비'}</h3><span>대기 시간 뒤 ✅ 준비를 누르면 시작합니다</span></div>
      ${head}
      <div class="tr-ready-people">${parts}</div>
      <div class="tr-act">${btn}</div>
    </div>`;
  }

  function tourPickHtml() {
    const lm = TOUR.lastMain || {};
    const first = tourP(lm.first) || {};
    const last = tourP(lm.last) || {};
    const pool = tourPickPool();
    const mePicking = lm.last === TOUR.me;
    const rows = (lm.order || []).map((r) => `<div class="tr-rank ${r.pos === 1 ? 'top' : ''}">
        <b>${r.pos}</b><span class="trk-name">${esc(r.nick)}${r.pid === TOUR.me ? ' (나)' : ''}</span>
        ${r.pid === lm.first ? '<span class="trk-tag" style="color:#9fe3c1">면제</span>' : r.pid === lm.last ? '<span class="trk-tag">꼴등</span>' : ''}
        <span class="trk-val">${r.metric}</span>
      </div>`).join('');
    const btns = pool.map((p) => `<button class="tr-pickbtn" type="button" data-tpick="${p.id}">
        <span class="trp-ava">${p.ai ? '🤖' : '🙂'}</span>
        <span class="trp-info"><b>${esc(p.nick)}${p.id === TOUR.me ? ' (나)' : ''}</b><small>${p.score}점</small></span>
      </button>`).join('');
    const head = mePicking
      ? `<p><em>내가 꼴등!</em> 1등 <b>${esc(first.nick)}</b>님은 면제입니다. 데스매치 상대로 <b>한 명을 지목</b>하세요. 지목된 사람과 1대1, 지면 탈락입니다.</p>
         <div class="tr-pick-list">${btns}</div>`
      : `<p><b>${esc(last.nick)}</b>님이 꼴등 — 1등 <b>${esc(first.nick)}</b>님을 빼고 한 명을 지목하는 중입니다…</p>
         <div class="tr-pick-list">${btns.replace(/<button/g, '<button disabled').replace(/class="tr-pickbtn"/g, 'class="tr-pickbtn disabled"')}</div>`;
    return `<div class="tr-panel">
      <div class="tr-panel-head"><h3>${esc(TOUR_LABEL[lm.game] || '메인매치')} 결과</h3><span>1등 면제 · 꼴등 지목</span></div>
      <div class="tr-ranks">${rows}</div>
      ${head}
    </div>`;
  }

  function pairRole(side) {
    const pair = TOUR.pair || {};
    if (pair.final || !pair.picker) return 'final';
    if (pair.picker === pair[side]) return 'picker';
    if (pair.target === pair[side]) return 'target';
    return 'other';
  }

  function tourSpecHtml() {
    const s = TOUR.spec || {};
    const done = s.done;
    return `<div class="tr-panel">
      <div class="tr-panel-head"><h3>⚔️ 데스매치 관전</h3><span>${esc(TOUR_LABEL[s.game] || '')} · 둘 다 AI</span></div>
      <div class="tr-vs">
        <div class="tr-vs-card ${pairRole('a') === 'picker' ? 'picker' : ''}"><b>${esc(s.a || 'A')}</b><span>${pairRole('a') === 'picker' ? '꼴등 · 지목자' : pairRole('a') === 'target' ? '지목됨' : '결승 진출'}</span></div>
        <span class="tr-vs-x">VS</span>
        <div class="tr-vs-card ${pairRole('b') === 'picker' ? 'picker' : ''}"><b>${esc(s.b || 'B')}</b><span>${pairRole('b') === 'picker' ? '꼴등 · 지목자' : pairRole('b') === 'target' ? '지목됨' : '결승 진출'}</span></div>
      </div>
      <div class="tr-main" id="trSpecStat"><span class="dim">진행 중…</span></div>
      <div class="tr-log" id="trSpecLog"></div>
      <p class="tr-hint">${done ? '경기가 끝났습니다 — 결과를 정리하는 중…' : '관전 중입니다 · 결과는 자동으로 반영됩니다'}</p>
    </div>`;
  }

  function tourSummaryHtml() {
    const s = TOUR.setLog[TOUR.setLog.length - 1] || {};
    const lm = TOUR.lastMain || {};
    const rows = (lm.order || []).map((r) => `<div class="tr-rank ${r.pos === 1 ? 'top' : ''}">
        <b>${r.pos}</b><span class="trk-name">${esc(r.nick)}${r.pid === TOUR.me ? ' (나)' : ''}</span>
        ${r.pid === lm.first ? '<span class="trk-tag" style="color:#9fe3c1">면제</span>' : r.pid === lm.last ? '<span class="trk-tag">꼴등</span>' : ''}
        <span class="trk-val">${r.metric}</span>
      </div>`).join('');
    const w = tourP(s.winner) || {}, l = tourP(s.loser) || {};
    const fight = TOUR.pair ? `<p><b>${esc(w.nick)}</b> 승리 — <em>${esc(l.nick)}</em> 탈락·추방</p>` : '';
    const nextLabel = TOUR.round >= TOUR.maxSets ? '최종 결과 보기' : '다음 세트 준비';
    return `<div class="tr-panel">
      <div class="tr-panel-head"><h3>세트 ${TOUR.round} 정리</h3><span>${esc(TOUR_LABEL[s.game] || '')} 데스매치</span></div>
      <div class="tr-ranks">${rows}</div>
      ${fight}
      <div class="tr-act"><button class="btn primary big" id="trNextBtn" type="button">${nextLabel} ›</button></div>
    </div>`;
  }

  function tourFinalHtml() {
    const f = TOUR.final || { list: [] };
    const champ = f.champ ? tourP(f.champ) : null;
    const iWon = !!(champ && champ.id === TOUR.me);
    const rows = (f.list || []).map((r, i) => `<div class="tr-rank ${i === 0 ? 'top' : ''}">
        <b>${i + 1}</b><span class="trk-name">${esc(r.nick)}${r.id === TOUR.me ? ' (나)' : ''}</span>
        ${!r.alive ? `<span class="trk-tag">${r.outRound}세트 탈락</span>` : ''}
        <span class="trk-val">${r.score}점</span>
      </div>`).join('');
    return `<div class="tr-champ">
        <span class="tr-champ-art">🏆</span>
        <span class="tr-champ-kick">종합 서바이벌 우승</span>
        <span class="tr-champ-name">${esc(champ ? champ.nick : '-')}${iWon ? ' (나)' : ''}</span>
        <span class="tr-champ-sub">${tourAlive().length > 1 ? `최종 생존 ${tourAlive().length}명 · 종합 점수 1위` : '최후 1인'}</span>
      </div>
      <div class="tr-panel">
        <div class="tr-panel-head"><h3>최종 순위</h3><span>생존자 우선 · 종합 점수 순</span></div>
        <div class="tr-ranks">${rows}</div>
        <div class="tr-act-row">
          <button class="btn primary" id="trAgainBtn" type="button" style="flex:1">한 번 더</button>
          <button class="btn ghost" id="trDoneBtn" type="button" style="flex:1">홈으로</button>
        </div>
      </div>`;
  }

  function tourOutHtml() {
    const me = tourMe() || {};
    return `<div class="tr-panel">
      <div class="tr-panel-head"><h3>탈락 · 추방</h3><span>데스매치 패배</span></div>
      <p>데스매치에서 패해 <b>${TOUR.round}세트</b>에 탈락했습니다. 종합 점수 <b>${me.score | 0}점</b>.</p>
      <div class="tr-act-row">
        <button class="btn primary" id="trAgainBtn" type="button" style="flex:1">한 번 더</button>
        <button class="btn ghost" id="trDoneBtn" type="button" style="flex:1">홈으로</button>
      </div>
    </div>`;
  }

  function tourBindStage() {
    if ($('#trReadyBtn')) $('#trReadyBtn').onclick = tourReadyPress;
    $$('#tourBody [data-tpick]').forEach((b) => {
      b.onclick = () => tourDoPick(b.dataset.tpick);
    });
    if ($('#trNextBtn')) $('#trNextBtn').onclick = tourNextSet;
    if ($('#trAgainBtn')) $('#trAgainBtn').onclick = () => { tourAbort(); tourOpen(); };
    if ($('#trDoneBtn')) $('#trDoneBtn').onclick = () => { tourAbort(); go('scHome'); };
    if ($('#tourBack')) { /* 헤더 버튼은 boot 에서 연결 */ }
  }

  /* ---------------------------------------------------------
     AI 미리보기 · 테스트용 노출
     --------------------------------------------------------- */
  function mDebug() {
    return {
      mar: MAR, maa: MAA, spa: SPA, taa: TAA, hsa: HSA, hwa: HWA, go, MAE, SPE, TAE, HSE, HWE,
      startMa: startMaAI, startSp: startSpAI, startTa: startTaAI, startHs: startHsAI, startHw: startHwAI,
      maView, spView, taView, hsView, hwView, mSubmitAct, mLeave, renderHw, hwSendWord, hwSendHint, hwSendGuess,
      openMTuto, openMGuide, showMaResult, showSpResult,
      maKick: maKickAI, spKick: spKickAI, hsKick: hsAITick, taKick: taAITick, hwKick: hwAITick,
      recordMa, recordSp, openMaReview, openSpReview,
      get mgo() { return MGO; },
    };
  }

  /* 종합 서바이벌 — 테스트 · 디버그용 최소 노출 (mDebug 와 같은 목적) */
  window.__tour = {
    T: TOUR,
    open: tourOpen, start: tourStart, main: tourStartMain, duelNow: tourStartDuel, render: tourRender,
    ready: tourReadyPress, pick: tourDoPick, nextSet: tourNextSet, abort: tourAbort,
    beginSet: tourBeginSet,
    dbg() {
      const v = (g) => (g ? { on: g.on, over: g.over || null, turn: g.turn || null, ply: g.ply | 0, phase: g.phase || null } : null);
      return { TGA: v(TGA.game), AIG: v(AIG.game), DPA: v(DPA.game), MAA: v(MAA.game) };
    },
    setMain(g) { TOUR.mainGame = g; },
    setDuel(g) { TOUR.duelGame = g; },
    state() {
      return JSON.parse(JSON.stringify({
        phase: TOUR.phase, round: TOUR.round, main: TOUR.mainGame, duel: TOUR.duelGame,
        pair: TOUR.pair, ready: TOUR.ready, launching: TOUR.launching,
        players: TOUR.players, last: TOUR.lastMain, seats: TOUR.seatMap,
        spec: TOUR.spec ? { game: TOUR.spec.game, i: TOUR.spec.i, n: TOUR.spec.events.length, done: TOUR.spec.done } : null,
        final: TOUR.final,
      }));
    },
  };

  boot();
})();
