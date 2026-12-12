'use strict';
/* =========================================================
   섯다 · AI 대전  —  2장 패방 / 3장 패방
   한게임 스타일 · 고화질 화투 · 쪼기 · 베팅 액션 · 족보 비교
   ========================================================= */
(function () {

  const HW = window.HWATU;
  const MONTH_DATA = HW.MONTH_DATA;
  const GWANG_MONTHS = HW.GWANG_MONTHS;
  const faceSVG = HW.faceSVG;

  const MAX_RAISES_PER_ROUND = 4;
  const START_CHIPS = 20000;
  const SAVE_KEY = 'seotda.v1';

  const AI_POOL = [
    { name: '김사장', emoji: '🧔', style: '타이트', aggr: 0.32, bluff: 0.10, tight: 0.70 },
    { name: '왕부자', emoji: '🕶️', style: '블러프', aggr: 0.80, bluff: 0.44, tight: 0.28 },
    { name: '박노인', emoji: '👴', style: '노련',   aggr: 0.55, bluff: 0.20, tight: 0.54 },
    { name: '영수',   emoji: '🧑', style: '호기심', aggr: 0.46, bluff: 0.30, tight: 0.40 },
  ];

  /* ---------------- 2. 유틸 ---------------- */
  const $ = (s) => document.querySelector(s);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const fmt = (n) => Math.round(n).toLocaleString('ko-KR');
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const round100 = (n) => Math.round(n / 100) * 100;
  const rand = Math.random;

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  /* ---------------- 3. 패와 족보 ---------------- */
  function makeDeck() {
    const deck = [];
    for (const md of MONTH_DATA) {
      const isGwang = GWANG_MONTHS.includes(md.m);
      deck.push({ id: md.m + 'H', month: md.m, type: isGwang ? 'gwang' : 'yeol', name: md.m + (isGwang ? '광' : '열') });
      deck.push({ id: md.m + 'T', month: md.m, type: 'tti', name: md.m + '띠' });
    }
    return deck;
  }

  const TTAENG_VAL = (m) => (m === 10 ? 1800 : 1700 + m * 10);
  const KKUT_VAL = (k) => 1500 + k * 10;

  function mkHand(kind, name, sub, value, extra) {
    const h = { kind, name, sub, value, baseValue: value, flag: null, month: null, gusaType: null };
    if (extra) Object.assign(h, extra);
    return h;
  }

  /** 두 장의 조합을 족보로 판정 */
  function evalPair(a, b) {
    if (!a || !b) return null;
    const m1 = a.month, m2 = b.month;
    const lo = Math.min(m1, m2), hi = Math.max(m1, m2);
    const bothPic = a.type !== 'tti' && b.type !== 'tti';

    if (m1 === m2) {
      return mkHand('ttaeng', m1 === 10 ? '장땡' : m1 + '땡', m1 === 10 ? '10월 두 장' : m1 + '월 두 장',
        TTAENG_VAL(m1), { month: m1 });
    }
    if (bothPic) {
      if (lo === 3 && hi === 8) return mkHand('gwangttaeng', '38광땡', '3광+8광', 2000);
      if (lo === 1 && hi === 8) return mkHand('gwangttaeng', '18광땡', '1광+8광', 1900);
      if (lo === 1 && hi === 3) return mkHand('gwangttaeng', '13광땡', '1광+3광', 1900);
      if (lo === 4 && hi === 7) return mkHand('amhaeng', '암행어사', '4열+7열 · 광땡에 강함', 1510, { flag: 'amhaeng' });
      if (lo === 3 && hi === 7) return mkHand('ttaengjabi', '땡잡이', '3광+7열 · 1~9땡에 강함', 1500, { flag: 'ttaengjabi' });
    }
    if (lo === 4 && hi === 9) {
      const meong = bothPic;
      const k = (m1 + m2) % 10;
      return mkHand('gusa', meong ? '멍텅구리 구사' : '구사',
        meong ? '4열+9열 · 판 뒤집기' : '4+9 · 판 뒤집기',
        KKUT_VAL(k), { flag: 'gusa', gusaType: meong ? 'meong' : 'normal' });
    }
    const k = (m1 + m2) % 10;
    if (lo === 1 && hi === 2) return mkHand('special', '알리', '1+2', 1660);
    if (lo === 1 && hi === 4) return mkHand('special', '독사', '1+4', 1655);
    if (lo === 1 && hi === 9) return mkHand('special', '구삐', '1+9', 1650);
    if (lo === 1 && hi === 10) return mkHand('special', '장삐', '1+10', 1645);
    if (lo === 4 && hi === 10) return mkHand('special', '장사', '4+10', 1640);
    if (lo === 4 && hi === 6) return mkHand('special', '세륙', '4+6', 1635);

    const pairTxt = lo + '+' + hi;
    if (k === 0) return mkHand('kkut', '망통', pairTxt + ' = 0끗', KKUT_VAL(0));
    if (k === 9) return mkHand('kkut', '갑오', pairTxt + ' = 9끗', KKUT_VAL(9));
    return mkHand('kkut', k + '끗', pairTxt + ' = ' + k + '끗', KKUT_VAL(k));
  }

  /** 3장에서 세 가지 2장 조합 */
  function comboOptions(cards) {
    if (!cards || cards.length < 3) return [];
    const pairs = [[0, 1], [0, 2], [1, 2]];
    return pairs.map(([i, j]) => {
      const ex = [0, 1, 2].find((k) => k !== i && k !== j);
      return { ex, hand: evalPair(cards[i], cards[j]) };
    });
  }

  function autoExclude(cards) {
    const opts = comboOptions(cards);
    if (!opts.length) return null;
    let best = opts[0];
    for (const o of opts) {
      if (o.hand.value > best.hand.value) best = o;
      else if (o.hand.value === best.hand.value) {
        const rank = (h) => (h.flag === 'ttaengjabi' ? 2 : h.flag === 'amhaeng' ? 2 : h.flag === 'gusa' ? 1 : 0);
        if (rank(o.hand) > rank(best.hand)) best = o;
      }
    }
    return best.ex;
  }

  function handFor(p) {
    if (!p || !p.cards || p.cards.length < 2) return null;
    if (p.cards.length === 2) return evalPair(p.cards[0], p.cards[1]);
    const ex = p.sel == null ? autoExclude(p.cards) : p.sel;
    const pair = p.cards.filter((_, i) => i !== ex);
    return evalPair(pair[0], pair[1]);
  }

  function applyConditionals(list) {
    const base = list.map((x) => x.h);
    const hasGwangttaeng = base.some((h) => h.kind === 'gwangttaeng' && h.value < 2000);
    const hasTtaeng19 = base.some((h) => h.kind === 'ttaeng' && h.month >= 1 && h.month <= 9);
    for (const { h } of list) {
      if (h.flag === 'amhaeng' && hasGwangttaeng) h.value = 1920;
      if (h.flag === 'ttaengjabi' && hasTtaeng19) h.value = 1795;
    }
    return list;
  }

  function gusaTrigger(list) {
    const gusas = list.filter((x) => x.h.flag === 'gusa');
    if (!gusas.length) return null;
    const others = list.filter((x) => x.h.flag !== 'gusa');
    const maxOther = others.length ? Math.max(...others.map((x) => x.h.baseValue)) : -1;
    for (const g of gusas) {
      const limit = g.h.gusaType === 'meong' ? 1790 : 1660;
      if (maxOther <= limit) return g.h;
    }
    return null;
  }

  function strengthOf(h) {
    if (!h) return 0;
    const v = h.baseValue;
    if (v >= 1990) return 1.0;
    if (v >= 1900) return 0.94;
    if (h.flag === 'amhaeng') return 0.50;
    if (h.flag === 'ttaengjabi') return 0.40;
    if (h.flag === 'gusa') return 0.22;
    if (v >= 1800) return 0.90;
    if (v >= 1710) return 0.62 + ((v - 1710) / 80) * 0.24;
    if (v >= 1635) return 0.52 + ((v - 1635) / 25) * 0.06;
    if (v >= 1500) return 0.14 + ((v - 1500) / 90) * 0.34;
    return 0.1;
  }

  /* ---------------- 3b. 족보 사다리 (비교 패널용) ---------------- */
  const LADDER = [];
  (function buildLadder() {
    LADDER.push({ n: '38광땡', t: 0 });
    LADDER.push({ n: '암행어사', t: 1, cond: true });
    LADDER.push({ n: '18광땡', t: 2 });
    LADDER.push({ n: '13광땡', t: 2 });
    LADDER.push({ n: '장땡', t: 3 });
    LADDER.push({ n: '땡잡이', t: 4, cond: true });
    for (let m = 9; m >= 1; m--) LADDER.push({ n: m + '땡', t: 5 });
    ['알리', '독사', '구삐', '장삐', '장사', '세륙'].forEach((n) => LADDER.push({ n, t: 6 }));
    LADDER.push({ n: '갑오', t: 7 });
    for (let k = 8; k >= 1; k--) LADDER.push({ n: k + '끗', t: 7 });
    LADDER.push({ n: '망통', t: 7 });
  })();
  const TIER_LABEL = ['최강', '광땡급', '광땡급', '장땡', '땡급', '특수패', '끗사리', '끗사리'];

  function rankPos(h) {
    if (!h) return -1;
    const idx = (name) => LADDER.findIndex((e) => e.n === name);
    if (h.flag === 'amhaeng') return h.value >= 1920 ? idx('암행어사') : idx('1끗');
    if (h.flag === 'ttaengjabi') return h.value >= 1795 ? idx('땡잡이') : idx('망통');
    if (h.flag === 'gusa') return -2;
    if (h.name === '갑오') return idx('갑오');
    return idx(h.name);
  }

  /** 1장으로 노릴 수 있는 패 (남은 19장 기준) */
  function expectedTargets(card) {
    if (!card) return [];
    const others = makeDeck().filter((c) => c.id !== card.id);
    const map = new Map();
    for (const o of others) {
      const h = evalPair(card, o);
      if (!map.has(h.name)) map.set(h.name, { h, count: 0 });
      map.get(h.name).count++;
    }
    return [...map.values()].sort((a, b) => b.h.value - a.h.value);
  }

  /* ---------------- 4. 상태 ---------------- */
  const S = loadSave();

  const G = {
    mode: S.mode,
    aiCount: S.aiCount,
    players: [],
    deck: [],
    dealer: 0,
    baseStake: 1000,
    highestBet: 0,
    raises: 0,
    bettingRound: 0,
    turn: -1,
    stage: 'idle', // idle | deal | peek | betting | showdown | result
    busy: false,
    awaiting: null,
    revealAll: false,
    handNo: 0,
    startChips: [],
    nextTimer: null,
    lastGusa: null,
    peek: null,
    potDisplay: 0,
    potTarget: 0,
    potRaf: 0,
  };

  function loadSave() {
    let s = null;
    try {
      s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    } catch (e) { s = null; }
    const base = { chips: START_CHIPS, wins: 0, losses: 0, draws: 0, mode: 2, aiCount: 2, muted: false, autoNext: true, peekMode: 'peek' };
    if (!s || typeof s !== 'object') return base;
    return {
      chips: Number.isFinite(s.chips) ? s.chips : START_CHIPS,
      wins: s.wins | 0, losses: s.losses | 0, draws: s.draws | 0,
      mode: s.mode === 3 ? 3 : 2,
      aiCount: [1, 2, 3].includes(s.aiCount) ? s.aiCount : 2,
      muted: !!s.muted,
      autoNext: s.autoNext !== false,
      peekMode: s.peekMode === 'instant' ? 'instant' : 'peek',
    };
  }
  function persist() {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({
        chips: Math.round(me().chips), wins: S.wins, losses: S.losses, draws: S.draws,
        mode: S.mode, aiCount: S.aiCount, muted: S.muted, autoNext: S.autoNext, peekMode: S.peekMode,
      }));
    } catch (e) { /* ignore */ }
  }

  const me = () => G.players.find((p) => p.isHuman);
  const potTotal = () => G.players.reduce((s, p) => s + p.committed, 0);
  const liveCount = () => G.players.filter((p) => !p.folded).length;

  function computeBase() {
    if (!G.players.length) return 1000;
    const avg = G.players.reduce((s, p) => s + p.chips, 0) / G.players.length;
    return Math.max(100, round100(avg * 0.05));
  }

  /* ---------------- 5. 사이드 팟 ---------------- */
  function computePots(players) {
    const levels = [...new Set(players.map((p) => p.committed).filter((a) => a > 0))].sort((a, b) => a - b);
    const pots = [];
    let prev = 0;
    for (const lvl of levels) {
      let size = 0;
      for (const p of players) size += Math.max(0, Math.min(p.committed, lvl) - prev);
      const eligible = players.filter((p) => !p.folded && p.committed >= lvl);
      if (size > 0) {
        if (!eligible.length && pots.length) pots[pots.length - 1].size += size;
        else pots.push({ size, level: lvl, eligible });
      }
      prev = lvl;
    }
    return pots;
  }

  function computePayouts(list) {
    const pots = computePots(G.players);
    const payout = new Map();
    const winInfo = [];
    for (const pot of pots) {
      const cont = list.filter((x) => pot.eligible.includes(x.p));
      if (!cont.length) continue;
      const best = Math.max(...cont.map((x) => x.h.value));
      const ws = cont.filter((x) => x.h.value === best);
      const share = Math.floor(pot.size / ws.length);
      const rem = pot.size - share * ws.length;
      ws.forEach((x, i) => {
        const amt = share + (i === 0 ? rem : 0);
        payout.set(x.p, (payout.get(x.p) || 0) + amt);
        winInfo.push({ p: x.p, h: x.h, amt, tied: ws.length > 1 });
      });
    }
    return { payout, winInfo, pots };
  }

  /* ---------------- 6. 사운드 (Web Audio 합성) ---------------- */
  let actx = null, master = null;
  function ac() {
    if (!actx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      actx = new AC();
      master = actx.createGain();
      master.gain.value = 0.9;
      master.connect(actx.destination);
    }
    if (actx.state === 'suspended') { try { actx.resume(); } catch (e) { /* ignore */ } }
    return actx;
  }
  function tone(freq, dur, type, vol, slideTo, delay) {
    if (S.muted) return;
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
  function noiseBurst(dur, vol, freq, q, delay) {
    if (S.muted) return;
    const a = ac(); if (!a) return;
    try {
      const t0 = a.currentTime + (delay || 0);
      const len = Math.max(1, Math.floor(a.sampleRate * dur));
      const buf = a.createBuffer(1, len, a.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.4);
      const src = a.createBufferSource(); src.buffer = buf;
      const flt = a.createBiquadFilter();
      flt.type = 'bandpass'; flt.frequency.value = freq || 2000; flt.Q.value = q || 0.9;
      const g = a.createGain();
      g.gain.setValueAtTime(vol || 0.12, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(flt); flt.connect(g); g.connect(master);
      src.start(t0);
    } catch (e) { /* ignore */ }
  }

  const sfx = {
    deal: () => { noiseBurst(0.05, 0.10, 3000, 1.1); tone(520, 0.06, 'triangle', 0.03); },
    snap: () => { noiseBurst(0.045, 0.16, 3400, 1.2); tone(1500, 0.04, 'square', 0.02); },
    chip: () => { tone(1150 + rand() * 260, 0.07, 'triangle', 0.045); tone(2300, 0.03, 'square', 0.018); },
    chips: () => { [0, 60, 120].forEach((d, i) => tone(1050 + i * 140 + rand() * 80, 0.08, 'triangle', 0.035, null, d / 1000)); },
    call: () => { tone(170, 0.16, 'sine', 0.10, 120); noiseBurst(0.1, 0.10, 900, 0.8); },
    big: () => { tone(78, 0.36, 'sine', 0.22, 48); noiseBurst(0.2, 0.14, 700, 0.7); tone(320, 0.12, 'square', 0.03); },
    ding: () => { tone(1320, 0.1, 'sine', 0.03); tone(1760, 0.16, 'sine', 0.022, null, 0.05); },
    fold: () => { tone(230, 0.2, 'sine', 0.03, 150); noiseBurst(0.12, 0.06, 1400, 0.8); },
    drum: () => { tone(92, 0.42, 'sine', 0.2, 62); noiseBurst(0.16, 0.08, 400, 0.6); tone(70, 0.5, 'sine', 0.14, 50, 0.14); },
    heartbeat: () => { tone(60, 0.16, 'sine', 0.16, 44); tone(58, 0.14, 'sine', 0.11, 42, 0.2); },
    peekStart: () => { tone(420, 0.18, 'sine', 0.03, 900); noiseBurst(0.18, 0.05, 2200, 1.4); },
    peekTick: (n) => { tone(760 + n * 220, 0.05, 'triangle', 0.028); },
    sparkle: () => { [1568, 2093, 2637].forEach((f, i) => tone(f, 0.16, 'sine', 0.028, null, i * 0.055)); },
    handPop: (h) => {
      if (h && (h.kind === 'gwangttaeng' || h.kind === 'ttaeng')) { tone(880, 0.12, 'square', 0.035); tone(1320, 0.16, 'triangle', 0.03, null, 0.08); }
      else tone(620, 0.08, 'triangle', 0.025);
    },
    boom: () => { tone(64, 0.6, 'sine', 0.28, 40); noiseBurst(0.3, 0.18, 500, 0.6); [0, 0.1, 0.2].forEach((d) => tone(110, 0.2, 'sine', 0.09, 60, d)); },
    win: () => { [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.26, 'triangle', 0.05, null, i * 0.09)); },
    lose: () => { [392, 330, 262].forEach((f, i) => tone(f, 0.28, 'sine', 0.045, null, i * 0.11)); },
    gusa: () => { tone(300, 0.5, 'sawtooth', 0.05, 900); noiseBurst(0.4, 0.12, 1200, 0.6); },
  };

  /* ---------------- 7. 카드 DOM ---------------- */
  function cardHTML(card, cls) {
    return `<div class="card ${cls || ''}" data-cid="${card.id}" data-name="${card.name}" role="img" aria-label="뒷면">
      <div class="card-inner">
        <div class="face front"></div>
        <div class="face back"><span class="peekmark">쪼기</span></div>
      </div>
    </div>`;
  }

  /** 앞면은 공개된 카드에만 그립니다 (숨은 패가 DOM에 남지 않게) */
  function fillFace(node, card) {
    if (!node || !card) return;
    const f = node.querySelector('.face.front');
    if (f && !f.firstChild) f.innerHTML = faceSVG(card);
  }

  function setCardA11y(node, up) {
    if (!node) return;
    node.setAttribute('aria-label', up ? (node.dataset.name || '패') : '뒷면');
    const front = node.querySelector('.face.front');
    if (front) front.setAttribute('aria-hidden', up ? 'false' : 'true');
  }

  function syncCards(el, cards, upList, opt) {
    opt = opt || {};
    if (!el) return;
    const sig = (cards || []).map((c) => c.id).join('|');
    if (el.dataset.sig !== sig) {
      const prevCount = Number(el.dataset.count || 0);
      el.dataset.sig = sig;
      el.dataset.count = String((cards || []).length);
      el.innerHTML = (cards || []).map((c) => cardHTML(c, opt.size || '')).join('');
      const kids = [...el.children];
      kids.forEach((node, i) => {
        if (i < prevCount) {
          node.classList.add('no-anim');
          if (upList[i]) fillFace(node, cards[i]);
          node.classList.toggle('up', !!upList[i]);
          setCardA11y(node, !!upList[i]);
        }
      });
      requestAnimationFrame(() => {
        kids.forEach((node, i) => {
          node.classList.remove('no-anim');
          if (i >= prevCount) {
            if (upList[i]) fillFace(node, cards[i]);
            node.classList.toggle('up', !!upList[i]);
            setCardA11y(node, !!upList[i]);
          }
        });
      });
    }
    [...el.children].forEach((node, i) => {
      if (upList[i]) fillFace(node, cards[i]);
      node.classList.toggle('up', !!upList[i]);
      setCardA11y(node, !!upList[i]);
      if (opt.picked) node.classList.toggle('picked', opt.picked.includes(i));
      if (opt.dim) node.classList.toggle('dimmed', opt.dim.includes(i));
      if (opt.win) node.classList.toggle('win', !!opt.win);
      if (opt.spot) node.classList.toggle('spot', !!opt.spot);
      if (opt.peek) node.classList.toggle('await-peek', !!opt.peek.includes(i));
    });
  }

  /* ---------------- 8. 렌더 ---------------- */
  const ui = {
    hudChips: $('#hudChips'), hudRecord: $('#hudRecord'), hudStake: $('#hudStake'),
    btnSound: $('#btnSound'), opponents: $('#opponents'), potValue: $('#potValue'),
    potChips: $('#potChips'), roundPill: $('#roundPill'), myHand: $('#myHand'),
    myHandName: $('#myHandName'), mySeatChips: $('#mySeatChips'), myBet: $('#myBet'),
    comboRow: $('#comboRow'), actions: $('#actions'), logList: $('#logList'),
    logFoot: $('#logFoot'), board: $('#board'), logPanel: $('#logPanel'),
    mySide: $('#mySide'), handPanel: $('#handPanel'), hpBody: $('#hpBody'), hpTier: $('#hpTier'),
  };
  const seatEls = new Map();

  function recordText() {
    const parts = [];
    if (S.wins) parts.push(S.wins + '승');
    if (S.losses) parts.push(S.losses + '패');
    if (S.draws) parts.push(S.draws + '무');
    return parts.length ? parts.join(' ') : '0승 0패';
  }

  function renderHud() {
    const p = me();
    ui.hudChips.textContent = fmt(p ? p.chips : S.chips);
    ui.hudRecord.textContent = recordText();
    ui.hudStake.textContent = fmt(G.baseStake);
    if (ui.btnSound) {
      ui.btnSound.textContent = S.muted ? '🔇' : '🔊';
      ui.btnSound.classList.toggle('off', S.muted);
      ui.btnSound.setAttribute('aria-label', S.muted ? '효과음 켜기' : '효과음 끄기');
    }
  }

  function opponentUp(p, i) {
    return i === 0 || !!p.revealed || G.revealAll;
  }

  function renderOpponents() {
    const opps = G.players.filter((p) => !p.isHuman);
    const sig = opps.map((p) => p.id).join(',');
    if (ui.opponents.dataset.sig !== sig) {
      ui.opponents.dataset.sig = sig;
      ui.opponents.innerHTML = opps.map((p) => `
        <div class="seat" data-pid="${p.id}">
          <div class="seat-head">
            <div class="avatar"><span>${p.emoji}</span></div>
            <div class="seat-meta">
              <div class="seat-name"><span class="nm">${p.name}</span><span class="tag">${p.style}</span></div>
              <div class="seat-chips"><b class="chipnum">—</b>쩐</div>
            </div>
            <div class="badgestate"></div>
          </div>
          <div class="seat-cards"></div>
          <div class="seat-hand"></div>
          <div class="seat-bet"></div>
        </div>`).join('');
      seatEls.clear();
      [...ui.opponents.children].forEach((el) => seatEls.set(el.dataset.pid, el));
    }
    for (const p of opps) {
      const el = seatEls.get(p.id);
      if (!el) continue;
      const up = p.cards.map((c, i) => opponentUp(p, i));
      syncCards(el.querySelector('.seat-cards'), p.cards, up, {
        size: p.cards.length >= 3 ? 'tiny' : 'small',
        win: p.winner, spot: p.spot,
      });
      el.querySelector('.chipnum').textContent = fmt(p.chips);
      const bEl = el.querySelector('.seat-bet');
      const showBet = G.stage === 'betting' && p.roundCommitted > 0 && !p.folded;
      bEl.textContent = showBet ? '+' + fmt(p.roundCommitted) : '';
      el.querySelector('.seat-hand').textContent = p.folded ? '' : (p.showHand || '');
      const badge = el.querySelector('.badgestate');
      const st = p.folded ? '다이' : p.allIn ? '올인' : '';
      badge.textContent = st;
      badge.style.display = st ? '' : 'none';
      el.classList.toggle('turn', G.turn >= 0 && G.players[G.turn] === p && G.stage === 'betting');
      el.classList.toggle('folded', p.folded);
      el.classList.toggle('winner', !!p.winner);
      el.classList.toggle('spot', !!p.spot);
      el.classList.toggle('mucked', p.folded);
    }
  }

  function myUp(p, i) {
    return i === 0 || !!p.peeked[i] || G.revealAll;
  }

  function renderMe() {
    const p = me();
    if (!p) return;
    ui.mySeatChips.textContent = fmt(p.chips) + '쩐';
    const up = p.cards.map((c, i) => myUp(p, i));
    const allSeen = p.cards.length > 0 && up.every(Boolean);
    const h = handFor(p);
    if (!p.cards.length) ui.myHandName.innerHTML = '<span class="dim">패를 기다리는 중…</span>';
    else if (!allSeen) ui.myHandName.innerHTML = `<span class="dim">${p.cards.length}장 · 쪼기 전</span>`;
    else if (p.cards.length === 1) ui.myHandName.innerHTML = '<span class="dim">첫 장 공개 · 한 장 더</span>';
    else if (h) {
      const tag = h.flag === 'gusa' ? ' <span class="dim">· 판 뒤집기</span>' : '';
      ui.myHandName.innerHTML = `<b>${h.name}</b> <span class="dim">· ${h.sub}</span>${tag}`;
    }
    // 3장 조합 선택
    ui.comboRow.innerHTML = '';
    if (G.mode === 3 && p.cards.length === 3 && allSeen) {
      const opts = comboOptions(p.cards);
      const auto = autoExclude(p.cards);
      const cur = p.sel == null ? auto : p.sel;
      ui.comboRow.innerHTML = opts.map((o) => `
        <button type="button" class="combo-chip ${o.ex === cur ? 'on' : ''}" data-ex="${o.ex}">
          ${o.ex === auto ? '<span class="star">★</span>' : ''}${o.hand.name}
        </button>`).join('');
    }
    const peekIdx = p.cards.map((c, i) => (!up[i] && i > 0 ? i : -1)).filter((i) => i >= 0);
    syncCards(ui.myHand, p.cards, up, {
      picked: p.sel != null && allSeen ? [0, 1, 2].filter((i) => i !== p.sel) : null,
      dim: p.sel != null && allSeen ? [p.sel] : null,
      win: p.winner, spot: p.spot, peek: peekIdx.length ? peekIdx : null,
    });
    ui.myBet.textContent = p.roundCommitted > 0 ? `이번 라운드 +${fmt(p.roundCommitted)}쩐` : (p.committed > 0 ? `누적 ${fmt(p.committed)}쩐` : '');
    ui.mySide.classList.toggle('turn', G.turn >= 0 && G.players[G.turn] === p && G.stage === 'betting');
    ui.mySide.classList.toggle('folded', p.folded);
    ui.mySide.classList.toggle('winner', !!p.winner);
    ui.mySide.classList.toggle('spot', !!p.spot);
  }

  /* ---- 팟 ---- */
  function potChipsSVG(total) {
    const unit = Math.max(1, G.baseStake);
    const n = clamp(Math.round(total / unit), 0, 22);
    const per = 7;
    const px = [28, 64, 100, 136];
    let s = '<svg viewBox="0 0 164 52" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">';
    let rest = n;
    for (let c = 0; c < 4 && rest > 0; c++) {
      const cnt = Math.min(per, rest);
      rest -= cnt;
      for (let j = 0; j < cnt; j++) {
        const y = 46 - j * 5.2;
        const gold = (c + j) % 2 === 0;
        s += `<ellipse cx="${px[c]}" cy="${y}" rx="18" ry="7.2" fill="${gold ? '#e9c877' : '#b3342a'}" stroke="${gold ? '#8a651d' : '#6d1414'}" stroke-width="1.1"/>`;
        s += `<ellipse cx="${px[c]}" cy="${y - 1.9}" rx="13.5" ry="4.8" fill="${gold ? '#f7e3af' : '#c8524a'}" opacity=".6"/>`;
        s += `<rect x="${px[c] - 2.2}" y="${y - 1.3}" width="4.4" height="2.2" rx="1" fill="#3a2604" opacity=".25"/>`;
      }
      s += `<ellipse cx="${px[c]}" cy="${46 - cnt * 5.2 + 1.4}" rx="19" ry="2.6" fill="#000" opacity=".22"/>`;
    }
    s += '</svg>';
    return s;
  }

  function potDelta(delta) {
    const center = document.querySelector('.center');
    if (!center) return;
    const d = document.createElement('span');
    d.className = 'potdelta';
    d.textContent = '+' + fmt(delta);
    center.appendChild(d);
    setTimeout(() => d.remove(), 900);
  }

  function animatePotTo(to) {
    G.potTarget = to;
    cancelAnimationFrame(G.potRaf);
    const from = G.potDisplay;
    const delta = to - from;
    if (Math.abs(delta) < 1) { G.potDisplay = to; return; }
    if (delta > 0) { potDelta(delta); sfx.ding(); }
    const t0 = performance.now();
    const dur = clamp(240 + Math.abs(delta) / 30, 260, 720);
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      G.potDisplay = from + delta * e;
      ui.potValue.textContent = fmt(G.potDisplay);
      if (k < 1) G.potRaf = requestAnimationFrame(step);
      else { G.potDisplay = to; ui.potValue.textContent = fmt(to); }
    };
    G.potRaf = requestAnimationFrame(step);
  }

  function renderPot() {
    const target = potTotal();
    if (Math.abs(G.potTarget - target) > 0.5) animatePotTo(target);
    ui.potValue.textContent = fmt(G.potDisplay);
    ui.potChips.innerHTML = potChipsSVG(target);
    let txt = '';
    if (G.stage === 'idle') txt = '준비';
    else if (G.stage === 'deal') txt = '패 나누는 중';
    else if (G.stage === 'peek') txt = '쪼는 중';
    else if (G.stage === 'betting') txt = `${G.bettingRound}라운드 베팅 · 기준 ${fmt(G.baseStake)}쩐`;
    else if (G.stage === 'showdown') txt = '패 공개';
    else if (G.stage === 'result') txt = '결과';
    const p = me();
    if (p && p.folded && G.stage !== 'result') txt += ' · 다이';
    ui.roundPill.textContent = txt;
    ui.roundPill.classList.toggle('live', G.stage === 'betting');
    ui.roundPill.classList.toggle('hot', G.stage === 'showdown');
  }

  /* ---- 내 패 vs 족보 ---- */
  function renderHandPanel() {
    if (!ui.hpBody) return;
    const p = me();
    if (!p || !p.cards.length) {
      ui.hpTier.textContent = '—';
      ui.hpTier.className = 'hp-tier';
      ui.hpBody.innerHTML = '<div class="hp-empty">패를 기다리는 중…<span>패가 오면 여기서 바로 비교됩니다</span></div>';
      return;
    }
    const seen = p.cards.map((c, i) => myUp(p, i));
    const seenCount = seen.filter(Boolean).length;
    if (seenCount < 2) {
      renderExpected(p);
      return;
    }
    const h = handFor(p);
    if (!h) { ui.hpBody.innerHTML = '<div class="hp-empty">패를 계산하는 중…</div>'; return; }
    const pos = rankPos(h);
    const total = LADDER.length;
    ui.hpTier.className = 'hp-tier';
    ui.hpTier.textContent = h.flag === 'gusa' ? '판 뒤집기' : (h.flag ? '특수패' : TIER_LABEL[(LADDER[pos] && LADDER[pos].t) || 7] || '');

    if (pos === -2) {
      ui.hpBody.innerHTML = `
        <div class="hp-now special">
          <b>${h.name}</b>
          <span class="hp-sub">${h.sub}</span>
        </div>
        <p class="hp-note">가장 높은 패가 낮으면 판을 다시 엎습니다. 족보 순위 밖의 패입니다.</p>`;
      return;
    }

    const winPct = Math.round((pos / (total - 1)) * 100);
    let rows = '';
    let shownAbove = false, shownBelow = false;
    for (let i = Math.max(0, pos - 2); i <= Math.min(total - 1, pos + 2); i++) {
      const e = LADDER[i];
      if (i < pos && !shownAbove) {
        rows += `<div class="hp-group above">▲ 나를 이기는 패</div>`;
        shownAbove = true;
      }
      if (i > pos && !shownBelow) {
        rows += `<div class="hp-group below">▼ 내가 이기는 패</div>`;
        shownBelow = true;
      }
      rows += `<div class="hp-row ${i === pos ? 'cur' : (i < pos ? 'above' : 'below')}">
        <span class="rk">${i + 1}</span>
        <span class="nm">${e.n}</span>
        ${e.cond ? '<span class="cd">조건</span>' : ''}
        ${i === pos ? '<span class="mebadge">현재 내 패</span>' : ''}
      </div>`;
    }
    const condNote = h.flag === 'amhaeng'
      ? '<div class="hp-cond">상대에게 13·18광땡이 있으면 <b>18광땡급</b>으로 올라섭니다 (38광땡은 못 이김)</div>'
      : h.flag === 'ttaengjabi'
        ? '<div class="hp-cond">상대에게 1~9땡이 있으면 <b>9땡급</b>으로 올라섭니다 (장땡은 못 이김)</div>'
        : '';
    ui.hpBody.innerHTML = `
      <div class="hp-now">
        <b>${h.name}</b>
        <span class="hp-sub">${h.sub}</span>
        <span class="hp-pos">${pos + 1}<i>/${total}위</i></span>
      </div>
      <div class="hp-meter"><i style="width:${clamp(100 - winPct, 3, 100)}%"></i></div>
      <div class="hp-meter-lab"><span>최강</span><span>${total}개 중 ${pos + 1}번째</span><span>최약</span></div>
      <div class="hp-ladder">${rows}</div>
      <div class="hp-count">위로 <b>${pos}</b>개 · 아래로 <b>${total - pos - 1}</b>개</div>
      ${condNote}
      ${G.mode === 3 && p.cards.length === 3 ? '<div class="hp-note">3장 중 최고 조합으로 비교 중 — 보드에서 조합을 바꿀 수 있습니다.</div>' : ''}
    `;
  }

  function renderExpected(p) {
    const card = p.cards[0];
    const md = MONTH_DATA[card.month - 1];
    const targets = expectedTargets(card).slice(0, 6);
    const title = p.cards.length > 1 && !myUp(p, 1) ? '2번째 장을 쪼기 전' : '2번째 장으로 노릴 수 있는 패';
    ui.hpTier.className = 'hp-tier expect';
    ui.hpTier.textContent = card.month + '월 ' + md.name;
    ui.hpBody.innerHTML = `
      <div class="hp-now expect">
        <div class="hp-mini">${faceSVG(card)}</div>
        <div class="hp-expect-txt">
          <span class="hp-lab">현재 1장</span>
          <b>${card.name}</b>
          <span class="hp-sub">${md.name}${card.type === 'gwang' ? ' · 광' : card.type === 'tti' ? ' · 띠' : ' · 열끗'}</span>
        </div>
      </div>
      <div class="hp-sec">${title}</div>
      <div class="hp-targets">
        ${targets.map((t) => {
          const pct = Math.round((t.count / 19) * 100);
          return `<div class="hp-target ${t.h.kind}">
            <span class="tn">${t.h.name}</span>
            <span class="tc">${t.h.sub}</span>
            <span class="tp"><i style="width:${clamp(pct * 2, 5, 100)}%"></i></span><em class="tpc">${pct}%</em>
          </div>`;
        }).join('')}
      </div>
      <div class="hp-count">남은 19장 기준 · 최고 기대 <b>${targets[0] ? targets[0].h.name : '—'}</b></div>
    `;
  }

  /* ---- 액션바 ---- */
  const ACT_LABELS = {
    check: ['체크', '베팅 없음'],
    call: ['콜', ''],
    bing: ['삥', ''],
    ddadang: ['따당', ''],
    half: ['하프', ''],
    max: ['맥스', ''],
    allin: ['올인', '남은 전부'],
    die: ['다이', '포기'],
  };

  function renderActions() {
    const p = me();
    const box = ui.actions;
    box.innerHTML = '';
    if (G.stage === 'result') {
      const b = document.createElement('button');
      b.className = 'btn-act wide';
      b.type = 'button';
      b.innerHTML = `다음 판 <small>새 패 받기</small>`;
      b.onclick = () => { clearNext(); startHand(false); };
      box.appendChild(b);
      return;
    }
    if (G.stage !== 'betting' || !p) {
      const h = document.createElement('div');
      h.className = 'hint';
      h.textContent = G.stage === 'showdown' ? '패를 까는 중…'
        : G.stage === 'peek' ? '패를 쪼는 중…'
          : G.stage === 'deal' ? '패를 나누는 중…'
            : (p && p.folded ? '다이했습니다 — 남은 플레이어의 승부를 지켜보세요' : '잠시만 기다려 주세요…');
      box.appendChild(h);
      return;
    }
    if (G.turn >= 0 && G.players[G.turn] === p && G.awaiting) {
      const acts = availableActions(p);
      const order = ['check', 'call', 'bing', 'ddadang', 'half', 'max', 'allin', 'die'];
      for (const k of order) {
        const a = acts[k];
        if (!a) continue;
        const [label, sub] = ACT_LABELS[k];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn-act ' + k;
        btn.disabled = !a.enabled;
        let subTxt = sub;
        if ((k === 'call' || k === 'bing' || k === 'ddadang' || k === 'half' || k === 'max') && a.cost > 0) subTxt = '+' + fmt(a.cost);
        if (k === 'allin' && a.cost > 0) subTxt = '+' + fmt(a.cost);
        btn.innerHTML = `${label}${subTxt ? `<small>${subTxt}</small>` : ''}`;
        if (a.reason) btn.title = a.reason;
        btn.onclick = () => humanAct(k);
        if (k === 'call' && a.cost > 0) btn.classList.add('hot');
        if (k === 'max' || k === 'allin') btn.classList.add('danger');
        box.appendChild(btn);
      }
    } else {
      const h = document.createElement('div');
      h.className = 'hint';
      const cur = G.players[G.turn];
      h.innerHTML = cur ? `<span class="thinking">${cur.emoji ? cur.emoji + ' ' : ''}${cur.name}</span> 베팅 중…` : '기다리는 중…';
      box.appendChild(h);
    }
  }

  function renderFoot() {
    const p = me();
    ui.logFoot.innerHTML = `
      <div>내 쩐 <b>${fmt(p ? p.chips : 0)}</b> · 판돈 기준 <b>${fmt(G.baseStake)}</b>쩐</div>
      <div class="footsub">${G.mode}장 패방 · AI ${G.aiCount}명 · ${G.handNo}판째</div>`;
  }

  function render() {
    renderHud();
    renderOpponents();
    renderMe();
    renderPot();
    renderActions();
    renderHandPanel();
    renderFoot();
    renderPeek();
  }

  /* ---------------- 9. 로그 ---------------- */
  function logRow(who, what, amt, cls) {
    const d = document.createElement('div');
    d.className = 'logrow ' + (cls || '');
    d.innerHTML = `<span class="who">${who}</span><span class="what">${what}</span>${amt ? `<span class="amt">${amt}</span>` : ''}`;
    ui.logList.appendChild(d);
    ui.logList.scrollTop = ui.logList.scrollHeight;
  }
  function logSys(text) {
    const d = document.createElement('div');
    d.className = 'logrow sys';
    d.textContent = text;
    ui.logList.appendChild(d);
    ui.logList.scrollTop = ui.logList.scrollHeight;
  }
  function clearLog() { ui.logList.innerHTML = ''; }

  /* ---------------- 10. 베팅 규칙 ---------------- */
  function availableActions(p) {
    const toCall = Math.max(0, G.highestBet - p.roundCommitted);
    const chips = p.chips;
    const pot = potTotal();
    const base = G.baseStake;
    const acts = {};
    const canRaise = G.raises < MAX_RAISES_PER_ROUND && chips > toCall;

    if (toCall <= 0) acts.check = { key: 'check', cost: 0, level: G.highestBet, enabled: true };
    else if (chips <= toCall) acts.allin = { key: 'allin', cost: chips, level: p.roundCommitted + chips, enabled: chips > 0 };
    else acts.call = { key: 'call', cost: toCall, level: G.highestBet, enabled: true };

    const mkRaise = (key, level) => {
      const cost = level - p.roundCommitted;
      const ok = canRaise && level > G.highestBet && cost > 0 && cost <= chips;
      let reason = '';
      if (!canRaise) reason = G.raises >= MAX_RAISES_PER_ROUND ? '레이즈 한도' : '쩐 부족';
      else if (cost > chips) reason = '쩐 부족';
      return { key, cost: Math.max(0, cost), level, enabled: ok, reason };
    }

    if (G.highestBet === 0) acts.bing = mkRaise('bing', base);
    else acts.bing = { key: 'bing', cost: 0, level: G.highestBet, enabled: false, reason: '이미 베팅 있음' };
    if (G.highestBet > 0) acts.ddadang = mkRaise('ddadang', Math.max(base * 2, G.highestBet * 2));
    else acts.ddadang = { key: 'ddadang', cost: 0, level: 0, enabled: false, reason: '삥 먼저' };
    acts.half = mkRaise('half', G.highestBet + Math.max(base, round100(pot * 0.5)));
    acts.max = mkRaise('max', G.highestBet + Math.max(base, round100(pot)));

    if (!acts.allin) acts.allin = { key: 'allin', cost: chips, level: p.roundCommitted + chips, enabled: chips > 0 };
    acts.die = { key: 'die', cost: 0, level: 0, enabled: true };
    return acts;
  }

  /* ---- 연출 ---- */
  const CALLOUTS = {
    check: { t: '체크', c: 'chk' },
    call: { t: '콜', c: 'call' },
    bing: { t: '삥!', c: 'bing' },
    ddadang: { t: '따당!!', c: 'ddadang' },
    half: { t: '하프!!', c: 'half' },
    max: { t: '맥스!!', c: 'max' },
    allin: { t: '올인!!', c: 'allin' },
    die: { t: '다이…', c: 'die' },
  };

  function seatElFor(p) {
    return p.isHuman ? ui.mySide : (seatEls.get(p.id) || null);
  }

  function callout(p, key, extra) {
    const host = seatElFor(p);
    if (!host) return;
    const info = CALLOUTS[key] || { t: key, c: '' };
    const d = document.createElement('div');
    d.className = 'callout ' + info.c;
    d.innerHTML = `<b>${info.t}</b>${extra ? `<small>${extra}</small>` : ''}`;
    host.appendChild(d);
    setTimeout(() => d.classList.add('out'), 1100);
    setTimeout(() => d.remove(), 1500);
  }

  function flyChips(fromEl, amount, big) {
    if (!fromEl) return;
    const boardRect = ui.board.getBoundingClientRect();
    const potEl = document.querySelector('.potbox');
    if (!potEl) return;
    const a = fromEl.getBoundingClientRect();
    const pt = potEl.getBoundingClientRect();
    const sx = a.left + a.width / 2 - boardRect.left;
    const sy = a.top + a.height * 0.55 - boardRect.top;
    const tx = pt.left + pt.width / 2 - boardRect.left;
    const ty = pt.top + pt.height / 2 - boardRect.top;
    const n = big ? 9 : clamp(Math.round(amount / Math.max(200, G.baseStake)) + 2, 3, 8);
    for (let i = 0; i < n; i++) {
      const d = document.createElement('i');
      d.className = 'flychip' + (i % 3 === 0 ? ' gold' : i % 3 === 1 ? ' red' : ' ivory');
      d.style.left = sx + 'px';
      d.style.top = sy + 'px';
      const mx = (tx - sx) * (0.35 + rand() * 0.3);
      const my = (ty - sy) * (0.35 + rand() * 0.3);
      const anim = d.animate([
        { transform: 'translate(-50%,-50%) scale(.4) rotate(0deg)', opacity: 0 },
        { transform: 'translate(-50%,-50%) scale(1) rotate(0deg)', opacity: 1, offset: 0.18 },
        { transform: `translate(calc(-50% + ${mx}px), calc(-50% + ${my - 34}px)) scale(1.04) rotate(${rand() * 200 - 100}deg)`, offset: 0.62 },
        { transform: `translate(calc(-50% + ${tx - sx}px), calc(-50% + ${ty - sy}px)) scale(.82) rotate(${rand() * 120 - 60}deg)`, opacity: 0.9 },
      ], { duration: 520 + rand() * 190, delay: i * 42, easing: 'cubic-bezier(.25,.7,.35,1)', fill: 'forwards' });
      anim.onfinish = () => d.remove();
      ui.board.appendChild(d);
    }
  }

  function shakeTable(strong) {
    ui.board.classList.remove('shake');
    void ui.board.offsetWidth;
    ui.board.classList.add('shake');
    if (strong) ui.board.classList.add('shake-strong');
    setTimeout(() => ui.board.classList.remove('shake', 'shake-strong'), 460);
  }

  function applyAction(p, key) {
    const a = availableActions(p)[key];
    if (!a || !a.enabled) return false;
    const who = p.isHuman ? '나' : p.name;
    if (key === 'die') {
      p.folded = true;
      logRow(who, '다이', '', p.isHuman ? 'me' : '');
      callout(p, 'die');
      sfx.fold();
    } else if (key === 'check') {
      logRow(who, '체크', '', p.isHuman ? 'me' : '');
      callout(p, 'check');
      sfx.chip();
    } else {
      const pay = Math.min(a.cost, p.chips);
      p.chips -= pay;
      p.committed += pay;
      p.roundCommitted += pay;
      const isAllIn = p.chips <= 0;
      if (isAllIn) p.allIn = true;
      const label = key === 'allin' ? '올인' : key === 'call' ? '콜' : key === 'bing' ? '삥' : key === 'ddadang' ? '따당' : key === 'half' ? '하프' : key === 'max' ? '맥스' : '베팅';
      logRow(who, label + (isAllIn && key !== 'allin' ? ' 올인' : ''), '+' + fmt(pay), p.isHuman ? 'me' : '');
      callout(p, isAllIn && key !== 'allin' ? 'allin' : key, '+' + fmt(pay));
      const big = key === 'half' || key === 'max' || key === 'allin' || key === 'ddadang' || isAllIn;
      flyChips(seatElFor(p), pay, big);
      if (big) { sfx.big(); shakeTable(key !== 'ddadang'); }
      else sfx.chips();
    }
    if (a.level > G.highestBet) {
      G.highestBet = a.level;
      G.raises++;
      G.players.forEach((q) => { if (q !== p) q.acted = false; });
    }
    p.acted = true;
    return true;
  }

  function roundComplete() {
    const inHand = G.players.filter((p) => !p.folded);
    if (inHand.length <= 1) return true;
    const actors = inHand.filter((p) => !p.allIn);
    if (!actors.length) return true;
    return actors.every((p) => p.acted && p.roundCommitted >= G.highestBet);
  }

  function nextActorIndex(from) {
    const n = G.players.length;
    for (let i = 1; i <= n; i++) {
      const idx = (from + i) % n;
      const p = G.players[idx];
      if (p && !p.folded && !p.allIn) return idx;
    }
    return -1;
  }

  /* ---------------- 11. AI ---------------- */
  function pickRaiseKey(acts, s, prof, p) {
    const keys = ['bing', 'ddadang', 'half', 'max'].filter((k) => acts[k] && acts[k].enabled);
    if (!keys.length) return null;
    const frac = clamp(0.06 + Math.max(0, s - 0.35) * 0.85 * (0.55 + prof.aggr * 0.85), 0.05, 0.7);
    const budget = Math.max(G.baseStake, p.chips * frac);
    let pick = keys[0];
    for (const k of keys) if (acts[k].cost <= budget) pick = k;
    if (s > 0.9 && acts.max && acts.max.enabled && rand() < 0.45) pick = 'max';
    return pick;
  }

  function strengthOfCards(p) {
    const h = handFor(p);
    if (h) return strengthOf(h);
    if (p.cards.length === 1) {
      const t = p.cards[0].type;
      if (t === 'gwang') return 0.58;
      if (t === 'yeol') return 0.46;
      return 0.30;
    }
    return 0.2;
  }

  function aiChoose(p) {
    const acts = availableActions(p);
    const s = strengthOfCards(p);
    const prof = p.prof;
    const opps = G.players.filter((q) => q !== p && !q.folded).length;
    const pot = potTotal();
    const toCall = Math.max(0, G.highestBet - p.roundCommitted);
    const potOdds = toCall > 0 ? toCall / (pot + toCall) : 0;
    const need = 0.13 + potOdds * 0.85 + Math.max(0, opps - 1) * 0.085 + (prof.tight - 0.5) * 0.22;

    const gwangOut = G.players.some((q) => q !== p && !q.folded && q.cards[0] && q.cards[0].type === 'gwang');
    const adj = s * (gwangOut ? 0.94 : 1);

    if (toCall <= 0) {
      if (adj >= 0.52 && rand() < 0.3 + prof.aggr * 0.6) {
        const k = pickRaiseKey(acts, adj, prof, p);
        if (k) return k;
      }
      if (rand() < prof.bluff * 0.3) {
        const k = pickRaiseKey(acts, 0.5, prof, p);
        if (k) return k;
      }
      return 'check';
    }

    if (adj >= 0.84) {
      const bluffSlow = rand() < 0.22;
      if (!bluffSlow) {
        const k = pickRaiseKey(acts, adj, prof, p);
        if (k && rand() < 0.65 + prof.aggr * 0.3) return k;
      }
      return 'call';
    }
    if (adj >= need) {
      if (adj > need + 0.10 && rand() < prof.aggr * 0.5) {
        const k = pickRaiseKey(acts, adj, prof, p);
        if (k) return k;
      }
      return 'call';
    }
    if (toCall <= Math.max(G.baseStake * 0.5, pot * 0.04) && rand() < 0.55 + adj * 0.4) return 'call';
    if (rand() < prof.bluff * 0.55 && toCall <= p.chips * 0.1) {
      const k = pickRaiseKey(acts, 0.45, prof, p);
      if (k) return k;
    }
    return 'die';
  }

  function aiChooseCombo(p) {
    if (p.cards.length < 3) { p.sel = null; return; }
    const opts = comboOptions(p.cards);
    let best = opts[0];
    for (const o of opts) if (o.hand.baseValue > best.hand.baseValue) best = o;
    const specials = opts.filter((o) => o.hand.flag === 'amhaeng' || o.hand.flag === 'ttaengjabi');
    if (specials.length) {
      const gwangOut = G.players.some((q) => q !== p && !q.folded && q.cards[0] && q.cards[0].type === 'gwang');
      const sp = specials[0];
      if (sp.hand.flag === 'amhaeng' && gwangOut) best = sp;
      else if (rand() < p.prof.bluff * 0.6) best = sp;
    }
    p.sel = best.ex;
  }

  /* ---------------- 12. 게임 진행 ---------------- */
  function buildPlayers() {
    const human = {
      id: 'me', name: '나', isHuman: true, emoji: '', style: '',
      chips: Math.max(0, Math.round(S.chips)),
      cards: [], folded: false, allIn: false, committed: 0, roundCommitted: 0,
      acted: false, sel: null, bubble: null, prof: null, showHand: '', winner: false,
      player: true, revealed: false, peeked: [], spot: false,
    };
    const ais = AI_POOL.slice(0, S.aiCount).map((a, i) => ({
      id: 'ai' + i, name: a.name, emoji: a.emoji, style: a.style, isHuman: false,
      chips: START_CHIPS, cards: [], folded: false, allIn: false, committed: 0,
      roundCommitted: 0, acted: false, sel: null, bubble: null, prof: a, showHand: '', winner: false,
      revealed: false, peeked: [], spot: false,
    }));
    G.players = [human, ...ais];
    G.dealer = 0;
    seatEls.clear();
    ui.opponents.dataset.sig = '';
    ui.myHand.dataset.sig = '';
    G.handNo = 0;
  }

  function resetHandState(carry) {
    G.players.forEach((p) => {
      p.cards = [];
      p.folded = false;
      p.allIn = false;
      p.acted = false;
      p.roundCommitted = 0;
      p.bubble = null;
      p.sel = null;
      p.showHand = '';
      p.winner = false;
      p.revealed = false;
      p.peeked = [];
      p.spot = false;
      if (!carry) p.committed = 0;
    });
    G.revealAll = false;
    G.highestBet = 0;
    G.raises = 0;
    G.turn = -1;
  }

  function refill(p) {
    if (p.isHuman) {
      p.chips = START_CHIPS;
      toast('쩐이 부족해 ' + fmt(START_CHIPS) + '쩐으로 다시 시작합니다');
      logSys('쩐 부족 — ' + fmt(START_CHIPS) + '쩐 충전');
    } else {
      p.chips = START_CHIPS;
      logSys(p.name + ' 쩐 충전');
    }
  }

  function rebuildKeepingChips() {
    const hc = me() ? me().chips : S.chips;
    const hn = G.handNo;
    const dl = G.dealer;
    buildPlayers();
    me().chips = hc;
    G.handNo = hn;
    G.dealer = dl;
  }

  async function startHand(carry) {
    if (G.busy) return;
    G.busy = true;
    clearNext();
    hideResult();
    if (!carry && G.players.length - 1 !== S.aiCount) rebuildKeepingChips();
    G.mode = S.mode;
    G.aiCount = S.aiCount;
    G.stage = 'deal';
    G.lastGusa = null;
    resetHandState(carry);
    G.handNo++;
    if (!carry) clearLog();
    G.potDisplay = 0;
    G.potTarget = 0;

    if (!carry) {
      G.baseStake = computeBase();
      if (G.players.some((p) => p.chips < G.baseStake)) {
        G.players.forEach((p) => { if (p.chips < G.baseStake) refill(p); });
        G.baseStake = computeBase();
      }
      G.startChips = G.players.map((p) => p.chips);
      G.players.forEach((p) => {
        const pay = Math.min(G.baseStake, p.chips);
        p.chips -= pay;
        p.committed += pay;
        p.allIn = p.chips <= 0;
      });
    } else {
      G.startChips = G.players.map((p) => p.chips);
      G.players.forEach((p) => { p.allIn = p.chips <= 0; });
    }

    G.dealer = (G.dealer + 1) % G.players.length;
    G.deck = shuffle(makeDeck());

    logSys(`── ${G.handNo}판 · ${G.mode}장 패방 · 판돈 ${fmt(G.baseStake)}쩐 ──`);
    if (!carry) {
      G.players.forEach((p) => {
        logRow(p.isHuman ? '나' : p.name, '판돈', '+' + fmt(G.baseStake), p.isHuman ? 'me' : '');
      });
    }

    // 1장 공개
    G.players.forEach((p) => { p.cards = [G.deck.pop()]; });
    render();
    sfx.deal();
    await sleep(560);
    sfx.snap();
    render();

    await runBettingRound(1);
    if (liveCount() <= 1) return settleByFold();

    // 2장
    G.stage = 'deal';
    G.players.forEach((p) => { p.cards.push(G.deck.pop()); });
    if (G.mode === 3) G.players.filter((p) => !p.isHuman).forEach((p) => aiChooseCombo(p));
    else G.players.forEach((p) => { p.sel = null; });
    render();
    sfx.deal();
    await sleep(560);
    if (!me().folded && S.peekMode === 'peek') await peekCard(me(), 1);
    else if (me()) me().peeked[1] = true;
    render();
    await runBettingRound(2);
    if (liveCount() <= 1) return settleByFold();

    if (G.mode === 3) {
      G.stage = 'deal';
      G.players.forEach((p) => { p.cards.push(G.deck.pop()); });
      G.players.filter((p) => !p.isHuman).forEach((p) => aiChooseCombo(p));
      render();
      sfx.deal();
      await sleep(600);
      if (!me().folded && S.peekMode === 'peek') await peekCard(me(), 2);
      else if (me()) me().peeked[2] = true;
      render();
      await runBettingRound(3);
      if (liveCount() <= 1) return settleByFold();
    }

    await showdown();
  }

  function waitHuman() {
    return new Promise((res) => { G.awaiting = res; render(); });
  }

  async function runBettingRound(n) {
    G.stage = 'betting';
    G.bettingRound = n;
    G.highestBet = 0;
    G.raises = 0;
    G.players.forEach((p) => { p.roundCommitted = 0; p.acted = false; if (p.chips <= 0) p.allIn = true; });
    logSys(`${n}라운드 베팅 시작`);
    render();
    await sleep(280);

    if (liveCount() <= 1) return;

    G.turn = nextActorIndex(G.dealer);
    let guard = 0;
    while (guard++ < 120) {
      if (liveCount() <= 1) break;
      if (roundComplete()) break;
      const idx = G.turn;
      if (idx < 0) break;
      const p = G.players[idx];
      if (!p || p.folded || p.allIn) { G.turn = nextActorIndex(idx); continue; }
      if (p.acted && p.roundCommitted >= G.highestBet) { G.turn = nextActorIndex(idx); continue; }
      render();
      if (p.isHuman) {
        await waitHuman();
      } else {
        await sleep(420 + rand() * 420);
        const key = aiChoose(p);
        let ok = applyAction(p, key);
        if (!ok) ok = applyAction(p, 'die');
        render();
        await sleep(460);
      }
      G.turn = nextActorIndex(idx);
    }
    G.awaiting = null;
    G.players.forEach((p) => { p.bubble = null; });
    render();
    await sleep(180);
  }

  /* ---------------- 12b. 쪼기 ---------------- */
  let peekUI = null;

  function peekCard(p, idx) {
    return new Promise((resolve) => {
      G.stage = 'peek';
      G.peek = { p, idx, progress: 0, resolve, done: false, t1: false, t2: false };
      render();
      sfx.heartbeat();
    });
  }

  function completePeek(instant) {
    if (!G.peek || G.peek.done) return;
    G.peek.done = true;
    if (peekUI) {
      peekUI.done = true;
      peekUI.cardEl.classList.add('revealed');
      peekUI.bar.style.width = '100%';
      peekUI.pct.textContent = '100%';
      peekUI.back.style.transform = 'translateX(130%) rotate(16deg)';
      peekUI.back.style.opacity = '0';
      peekUI.root.classList.add('done');
    }
    sfx.snap();
    sfx.sparkle();
    setTimeout(() => finishPeek(), instant ? 130 : 430);
  }

  function finishPeek() {
    const pk = G.peek;
    if (!pk) return;
    pk.p.peeked[pk.idx] = true;
    G.peek = null;
    G.stage = 'deal';
    const uiRef = peekUI;
    peekUI = null;
    if (uiRef) {
      uiRef.root.classList.add('closing');
      setTimeout(() => uiRef.root.remove(), 280);
    }
    if (pk.resolve) pk.resolve();
    render();
  }

  function renderPeek() {
    if (!G.peek) {
      if (peekUI) { peekUI.root.remove(); peekUI = null; }
      return;
    }
    if (peekUI) return;
    const p = G.peek.p, idx = G.peek.idx;
    const card = p.cards[idx];
    if (!card) return;
    const root = document.createElement('div');
    root.className = 'peekwrap';
    root.innerHTML = `
      <div class="peekbox">
        <div class="peektop">
          <span class="peektag">쪼기</span>
          <span class="peeksub">${idx + 1}번째 장 · ${card.month}월</span>
          <span class="peektip">긴장의 순간</span>
        </div>
        <div class="peekstage">
          <div class="peekglow"></div>
          <div class="peekcard" id="peekCard" role="button" tabindex="0" aria-label="카드를 쪼개서 확인">
            <div class="peek-face">${faceSVG(card)}</div>
            <div class="peek-back"><span class="pk-mark">手</span><span class="pk-hint">눌러서 쪼기</span></div>
            <div class="peek-sheen"></div>
          </div>
        </div>
        <div class="peekmeter"><i id="peekBar"></i><span id="peekPct">0%</span></div>
        <div class="peekhelp">패를 누르고 있으면 조금씩 벌어집니다 · 문지르면 더 빨리</div>
        <div class="peekbtns">
          <button type="button" class="pk-instant" id="peekInstant">한 번에 까기</button>
          <button type="button" class="pk-always" id="peekAlways">앞으로는 바로 까기</button>
        </div>
      </div>`;
    ui.board.appendChild(root);

    const cardEl = root.querySelector('#peekCard');
    const bar = root.querySelector('#peekBar');
    const pct = root.querySelector('#peekPct');
    const back = root.querySelector('.peek-back');
    const sheen = root.querySelector('.peek-sheen');
    peekUI = { root, cardEl, bar, pct, back, sheen, hold: false, raf: 0, last: 0, done: false, tapT: 0, lastX: null };

    const setP = (v) => {
      if (!G.peek || G.peek.done) return;
      const q = clamp(v, 0, 1);
      G.peek.progress = q;
      back.style.transform = `translateX(${(q * 104).toFixed(1)}%) rotate(${(q * 12).toFixed(1)}deg)`;
      back.style.opacity = q > 0.94 ? '0' : '1';
      sheen.style.transform = `translateX(${(-110 + q * 250).toFixed(1)}%) skewX(-16deg)`;
      bar.style.width = (q * 100).toFixed(1) + '%';
      pct.textContent = Math.round(q * 100) + '%';
      cardEl.classList.toggle('half', q > 0.5);
      if (q > 0.28 && !G.peek.t1) { G.peek.t1 = true; sfx.peekTick(1); }
      if (q > 0.66 && !G.peek.t2) { G.peek.t2 = true; sfx.peekTick(2); sfx.heartbeat(); }
      if (q >= 1) completePeek(false);
    };

    const startHold = (e) => {
      if (!G.peek || G.peek.done) return;
      e.preventDefault();
      peekUI.hold = true;
      peekUI.last = performance.now();
      peekUI.tapT = performance.now();
      cancelAnimationFrame(peekUI.raf);
      const tick = (t) => {
        if (!peekUI || !peekUI.hold) return;
        const dt = Math.min(64, t - peekUI.last);
        peekUI.last = t;
        if (!G.peek) return;
        setP(G.peek.progress + dt / 1250);
        if (G.peek && G.peek.progress < 1) peekUI.raf = requestAnimationFrame(tick);
      };
      peekUI.raf = requestAnimationFrame(tick);
      sfx.peekStart();
    };
    const endHold = () => {
      if (!peekUI) return;
      const tap = performance.now() - peekUI.tapT < 150;
      peekUI.hold = false;
      cancelAnimationFrame(peekUI.raf);
      if (tap && G.peek && !G.peek.done) setP(G.peek.progress + 0.24);
    };
    const move = (e) => {
      if (!peekUI || !peekUI.hold || !G.peek) return;
      if (peekUI.lastX != null) {
        const dx = Math.abs(e.clientX - peekUI.lastX);
        if (dx > 2) setP(G.peek.progress + dx / 900);
      }
      peekUI.lastX = e.clientX;
    };
    cardEl.addEventListener('pointerdown', startHold);
    cardEl.addEventListener('pointerup', endHold);
    cardEl.addEventListener('pointercancel', endHold);
    cardEl.addEventListener('pointerleave', () => { if (peekUI) peekUI.hold = false; });
    cardEl.addEventListener('pointermove', move);
    cardEl.addEventListener('keydown', (e) => {
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (G.peek) setP(G.peek.progress + 0.3); }
    });
    root.querySelector('#peekInstant').onclick = () => completePeek(true);
    root.querySelector('#peekAlways').onclick = () => {
      S.peekMode = 'instant';
      persist();
      toast('앞으로 카드를 바로 깝니다');
      completePeek(true);
    };
    requestAnimationFrame(() => root.classList.add('on'));
  }

  /* ---------------- 13. 쇼다운 ---------------- */
  function showBigBanner(title, sub, kind) {
    const old = document.querySelector('.bigbanner');
    if (old) old.remove();
    const d = document.createElement('div');
    d.className = 'bigbanner ' + (kind || '');
    d.innerHTML = `<b>${title}</b>${sub ? `<small>${sub}</small>` : ''}`;
    ui.board.appendChild(d);
    setTimeout(() => { d.classList.add('out'); }, 1700);
    setTimeout(() => d.remove(), 2200);
  }

  function flashBoard(kind) {
    const f = document.createElement('div');
    f.className = 'flashfx ' + (kind || '');
    ui.board.appendChild(f);
    setTimeout(() => f.remove(), 700);
  }

  async function showdown() {
    G.stage = 'showdown';
    G.awaiting = null;
    G.turn = -1;
    G.players.forEach((p) => { p.showHand = ''; });
    render();
    showBigBanner('패 공개', G.mode === 3 ? '세 장 중 최고 조합으로 승부' : '두 장 승부', 'reveal');
    sfx.drum();
    ui.board.classList.add('showdown-dim');
    await sleep(900);
    sfx.heartbeat();
    await sleep(420);

    const live = G.players.filter((p) => !p.folded);
    const order = live.slice().sort((a, b) => (a.isHuman ? 1 : 0) - (b.isHuman ? 1 : 0));
    for (const p of order) {
      p.revealed = true;
      render();
      sfx.snap();
      await sleep(460);
      const h = handFor(p);
      if (h) {
        p.showHand = h.name;
        render();
        sfx.handPop(h);
        await sleep(420);
      }
    }
    G.revealAll = true;
    render();
    await sleep(220);

    const list = live.map((p) => ({ p, h: handFor(p) })).filter((x) => x.h);
    applyConditionals(list);

    const gusa = gusaTrigger(list);
    if (gusa) {
      G.lastGusa = gusa;
      showBigBanner('구사!', gusa.gusaType === 'meong' ? '멍텅구리 구사 — 판을 다시 엎습니다' : '구사 — 판을 다시 엎습니다', 'gusa');
      flashBoard('gusa');
      sfx.gusa();
      logSys(`구사 발생 (${gusa.name}) — 판돈 ${fmt(potTotal())}쩐 그대로 다시 엎습니다`);
      ui.board.classList.remove('showdown-dim');
      await sleep(2100);
      G.busy = false;
      return startHand(true);
    }

    const { payout, winInfo } = computePayouts(list);

    G.players.forEach((p) => {
      const amt = payout.get(p) || 0;
      if (amt > 0) { p.chips += amt; p.winner = true; }
    });
    render();

    // 특수패 연출
    const best = list.reduce((a, b) => (b.h.value > (a ? a.h.value : -1) ? b : a), null);
    let kind = '';
    if (best) {
      const h = best.h;
      if (h.kind === 'gwangttaeng') kind = 'gwang';
      else if (h.kind === 'ttaeng') kind = 'ttaeng';
      else if (h.kind === 'special') kind = 'special';
      else if (h.flag === 'amhaeng' || h.flag === 'ttaengjabi') kind = 'special';
    }
    const winners = G.players.filter((p) => (payout.get(p) || 0) > 0);
    winners.forEach((p) => { p.spot = true; });
    render();

    if (kind) {
      flashBoard(kind);
      shakeTable(true);
      sfx.boom();
      const label = best.h.name + (kind === 'gwang' ? '!' : kind === 'ttaeng' ? '!' : '');
      showBigBanner(label, kind === 'gwang' ? '광땡 — 판을 지배합니다'
        : kind === 'ttaeng' ? '땡 — 같은 월 두 장' : '특수패 적중', kind);
      await sleep(1000);
    }
    sfx.handPop(best ? best.h : null);
    await sleep(1100);

    const human = me();
    const humanWon = (payout.get(human) || 0) > 0;
    const tied = winInfo.filter((w) => w.p === human).some((w) => w.tied);
    if (humanWon) { if (tied) S.draws++; else S.wins++; }
    else S.losses++;
    persist();

    const delta = human.chips - G.startChips[0];
    logSys(`결과 — ${winInfo.map((w) => `${w.p.isHuman ? '나' : w.p.name} ${w.h.name}`).slice(0, 4).join(', ')}`);
    if (humanWon) sfx.win(); else sfx.lose();

    ui.board.classList.remove('showdown-dim');
    G.stage = 'result';
    render();
    showResult({ winInfo, list, human, humanWon, tied, delta });
    G.busy = false;
    scheduleNext();
  }

  async function settleByFold() {
    const alive = G.players.filter((p) => !p.folded);
    ui.board.classList.remove('showdown-dim');
    if (alive.length !== 1) {
      G.players.forEach((p) => { p.chips += p.committed; p.committed = 0; });
      render();
      G.busy = false;
      showBigBanner('판 무효', '모두 다이했습니다 — 판돈을 돌려받습니다');
      await sleep(1600);
      startHand(false);
      return;
    }
    const w = alive[0];
    const amount = potTotal();
    w.chips += amount;
    w.winner = true;
    w.spot = true;
    w.revealed = true;
    const h = handFor(w);
    if (h) w.showHand = h.name;
    const human = me();
    const humanWon = w === human;
    if (humanWon) S.wins++; else S.losses++;
    persist();
    logSys(`${w.isHuman ? '나' : w.name} — 모두 다이, 판돈 ${fmt(amount)}쩐 획득`);
    render();
    if (humanWon) { sfx.win(); showBigBanner('내가 가져갑니다', `판돈 ${fmt(amount)}쩐`); }
    else { sfx.lose(); showBigBanner(`${w.name} 승리`, '모두 다이'); }
    await sleep(700);
    G.stage = 'result';
    render();
    showResult({
      winInfo: [{ p: w, h, amt: amount, tied: false }],
      list: G.players.filter((p) => !p.folded).map((p) => ({ p, h: handFor(p) })),
      human, humanWon, tied: false, delta: human.chips - G.startChips[0], byFold: true,
    });
    G.busy = false;
    scheduleNext();
  }

  /* ---------------- 14. 결과/배너 ---------------- */
  function showBanner(title, sub) { showBigBanner(title, sub); }

  function showResult(res) {
    const body = $('#resultBody');
    const meP = res.human;
    let title, cls;
    if (res.byFold) {
      const winner = res.winInfo[0] && res.winInfo[0].p;
      title = res.humanWon ? '모두 다이 — 내가 가져갑니다'
        : (winner ? `${winner.name} 승리` : '모두 다이');
      cls = res.humanWon ? 'win' : 'lose';
    } else if (res.humanWon) {
      title = res.tied ? '무승부 — 판돈 나눔' : '이겼습니다!';
      cls = res.tied ? 'draw' : 'win';
    } else {
      title = meP.folded ? '다이 — 다음 판에' : '아쉽습니다';
      cls = 'lose';
    }
    const order = [];
    res.winInfo.forEach((w) => { if (!order.includes(w.p)) order.push(w.p); });
    G.players.forEach((p) => { if (!order.includes(p)) order.push(p); });

    body.innerHTML = `
      <div class="result-hero">
        <div class="big ${cls}">${title}</div>
        <div class="sub">${res.winInfo.length && res.winInfo[0].h ? `족보 <b>${res.winInfo[0].h.name}</b> · 판돈 ${fmt(potTotal())}쩐`
          : `모두 다이 · 판돈 ${fmt(potTotal())}쩐`}</div>
      </div>
      <div class="result-list">
        ${order.map((p) => {
          const h = (res.list.find((x) => x.p === p) || {}).h;
          const amt = res.winInfo.filter((w) => w.p === p).reduce((s, w) => s + w.amt, 0);
          const d = (p.chips - G.startChips[G.players.indexOf(p)]);
          return `<div class="result-item ${p.winner ? 'iswin' : ''}">
            <span class="nm">${p.isHuman ? '나' : (p.emoji + ' ' + p.name)}</span>
            <span class="hd">${p.folded ? '다이' : (h ? h.name : '—')}</span>
            <span class="dl ${d < 0 ? 'minus' : ''}">${d > 0 ? '+' : ''}${fmt(d)}</span>
          </div>`;
        }).join('')}
      </div>
      <div class="nextwrap">
        <button class="primary" id="btnNextHand" type="button">다음 판</button>
        <button class="secondary" id="btnResultRules" type="button">족보표</button>
      </div>
      <div class="countdown" id="countdown"></div>
    `;
    showModal('modalResult');
    $('#btnNextHand').onclick = () => { clearNext(); hideResult(); startHand(false); };
    $('#btnResultRules').onclick = () => { clearNext(); hideResult(); showRules(); };
  }

  function hideResult() { hideModal('modalResult'); }
  function clearNext() {
    if (G.nextTimer) { clearInterval(G.nextTimer); G.nextTimer = null; }
    const cd = document.getElementById('countdown');
    if (cd) cd.textContent = '';
  }
  function scheduleNext() {
    clearNext();
    if (!S.autoNext) return;
    let left = 6;
    const cd = document.getElementById('countdown');
    const tick = () => {
      if (cd) cd.textContent = `${left}초 뒤 새 판이 시작됩니다`;
      if (left <= 0) {
        clearNext();
        hideResult();
        startHand(false);
        return;
      }
      left--;
    };
    tick();
    G.nextTimer = setInterval(tick, 1000);
  }

  /* ---------------- 15. 모달 ---------------- */
  function showModal(id) { const m = document.getElementById(id); if (m) m.hidden = false; }
  function hideModal(id) { const m = document.getElementById(id); if (m) m.hidden = true; }

  function showRules() {
    const body = $('#rulesBody');
    body.innerHTML = rulesHTML();
    showModal('modalRules');
    markRulesCurrent(true);
  }

  function rulesHTML() {
    const groups = [
      { title: '광땡 — 최강', items: [['38광땡', '3광 + 8광', '최강'], ['18광땡', '1광 + 8광', '13광땡과 동급'], ['13광땡', '1광 + 3광', '18광땡과 동급']] },
      { title: '땡 — 같은 월 두 장', items: [
        ['장땡', '10월 두 장', '10땡'], ['9땡', '9월 두 장', ''], ['8땡', '8월 두 장', ''], ['7땡', '7월 두 장', ''],
        ['6땡', '6월 두 장', ''], ['5땡', '5월 두 장', ''], ['4땡', '4월 두 장', ''], ['3땡', '3월 두 장', ''],
        ['2땡', '2월 두 장', ''], ['1땡', '1월 두 장', '삥땡'],
      ] },
      { title: '특수 조합 — 9끗보다 강함', items: [
        ['알리', '1 + 2', ''], ['독사', '1 + 4', ''], ['구삐', '1 + 9', ''],
        ['장삐', '1 + 10', ''], ['장사', '4 + 10', ''], ['세륙', '4 + 6', ''],
      ] },
      { title: '끗 — 두 수의 합 끝자리', items: [
        ['갑오', '2+7, 4+5 …', '9끗'], ['8끗', '1+7, 2+6 …', ''], ['7끗', '1+6, 3+4 …', ''], ['6끗', '1+5, 2+4 …', ''],
        ['5끗', '2+3, 6+9 …', ''], ['4끗', '1+3, 6+8 …', ''], ['3끗', '6+7, 8+5 …', ''], ['2끗', '4+8, 5+7 …', ''], ['1끗', '2+9, 5+6 …', ''], ['망통', '2+8, 3+7 …', '0끗'],
      ] },
    ];
    let rank = 1;
    let html = `<p class="rules-intro">높은 순서대로. 같은 족보면 판돈을 나눕니다. <span class="rules-hint">내 패는 금색으로 표시됩니다.</span></p>`;
    for (const g of groups) {
      html += `<div class="rank-group"><div class="rank-title">${g.title}</div>`;
      for (const it of g.items) {
        html += `<div class="rank-row" data-rname="${it[0]}"><span class="rk">${rank++}</span><span class="nm">${it[0]}</span><span class="de">${it[1]}</span>${it[2] ? `<span class="tagnote">${it[2]}</span>` : ''}<span class="curbadge" hidden>현재 내 패</span></div>`;
      }
      html += '</div>';
    }
    html += `
      <div class="special-box">
        <h4>특수패 — 조건이 맞으면 판을 뒤집습니다</h4>
        <p><b>암행어사</b> (4열 + 7열) — 상대에게 <b>13광땡·18광땡</b>이 있으면 이깁니다. 38광땡은 못 이깁니다. 조건이 안 맞으면 1끗.</p>
        <p><b>땡잡이</b> (3광 + 7열) — 상대에게 <b>1땡~9땡</b>이 있으면 이깁니다. 장땡(10땡)은 못 이깁니다. 조건이 안 맞으면 망통.</p>
        <p><b>구사</b> (4 + 9) — 가장 높은 패가 <b>알리 이하</b>면 판을 다시 엎습니다(판돈 유지).</p>
        <p><b>멍텅구리 구사</b> (4열 + 9열) — 가장 높은 패가 <b>9땡 이하</b>면 판을 다시 엎습니다.</p>
      </div>
      <div class="special-box">
        <h4>베팅</h4>
        <dl class="bet-grid">
          <dt>판돈 기준</dt><dd>참여자 평균 쩐의 5% (100쩐 단위, 최소 100쩐) — 매 판 자동 계산</dd>
          <dt>삥</dt><dd>이번 라운드 첫 베팅, 기준만큼</dd>
          <dt>콜</dt><dd>앞사람이 건 금액에 맞춤</dd>
          <dt>따당</dt><dd>앞 베팅의 2배</dd>
          <dt>하프</dt><dd>판돈의 절반을 더 걺</dd>
          <dt>맥스</dt><dd>판돈 전부를 더 걺</dd>
          <dt>체크</dt><dd>베팅 없이 차례를 넘김</dd>
          <dt>다이</dt><dd>포기 (판돈은 남음)</dd>
          <dt>올인</dt><dd>가진 쩐 전부</dd>
        </dl>
      </div>
      <div class="special-box">
        <h4>${G.mode}장 패방 규칙</h4>
        <p>${G.mode === 3
          ? '세 장을 받고 <b>2장 조합 3가지</b> 중 최고를 씁니다. 최고 조합은 ★로 표시되고, 직접 눌러 바꿀 수 있습니다. 1장 공개 → 베팅 → 2장 → 베팅 → 3장 → 베팅 → 패 공개.'
          : '두 장으로 승부합니다. 1장 공개 → 베팅 → 2장 → 베팅 → 패 공개. 내 패는 나만 볼 수 있습니다.'}</p>
      </div>`;
    return html;
  }

  function markRulesCurrent(scroll) {
    const rows = document.querySelectorAll('#rulesBody .rank-row');
    rows.forEach((r) => {
      r.classList.remove('cur');
      const b = r.querySelector('.curbadge');
      if (b) b.hidden = true;
    });
    const p = me();
    if (!p) return;
    const h = handFor(p);
    if (!h || p.cards.length < 2) return;
    let key = h.name;
    if (h.flag === 'amhaeng') key = '1끗';
    if (h.flag === 'ttaengjabi') key = '망통';
    if (h.flag === 'gusa') key = null;
    if (!key) return;
    let hit = null;
    rows.forEach((r) => {
      if (r.dataset.rname === key) {
        r.classList.add('cur');
        const b = r.querySelector('.curbadge');
        if (b) b.hidden = false;
        hit = r;
      }
    });
    if (hit && scroll) setTimeout(() => { try { hit.scrollIntoView({ block: 'center' }); } catch (e) { /* ignore */ } }, 120);
  }

  function setupHTML() {
    return `
      <div class="set-row">
        <label>패방</label>
        <div class="seg" id="segMode">
          <button type="button" data-mode="2" class="${S.mode === 2 ? 'on' : ''}">2장 패방</button>
          <button type="button" data-mode="3" class="${S.mode === 3 ? 'on' : ''}">3장 패방</button>
        </div>
        <div class="set-note">2장은 빠르게, 3장은 세 장 중 최고 조합으로 한 라운드 더.</div>
      </div>
      <div class="set-row">
        <label>AI 상대</label>
        <div class="seg" id="segAi">
          ${[1, 2, 3].map((n) => `<button type="button" data-ai="${n}" class="${S.aiCount === n ? 'on' : ''}">${n}명</button>`).join('')}
        </div>
        <div class="set-note" id="aiNote">나 포함 ${S.aiCount + 1}명이 한 탁에서 겨룹니다.</div>
      </div>
      <div class="set-row">
        <label>카드 쪼기</label>
        <div class="seg" id="segPeek">
          <button type="button" data-peek="peek" class="${S.peekMode === 'peek' ? 'on' : ''}">쪼기</button>
          <button type="button" data-peek="instant" class="${S.peekMode === 'instant' ? 'on' : ''}">한 번에 까기</button>
        </div>
        <div class="set-note">쪼기: 두 번째·세 번째 장을 눌러 조금씩 확인합니다.</div>
      </div>
      <div class="set-row">
        <label>진행</label>
        <div class="toggle-row"><span>자동으로 다음 판 시작</span><button type="button" class="switch ${S.autoNext ? 'on' : ''}" id="swAuto" aria-label="자동 진행"></button></div>
        <div class="toggle-row"><span>효과음</span><button type="button" class="switch ${S.muted ? '' : 'on'}" id="swSound" aria-label="효과음"></button></div>
      </div>
      <div class="set-row">
        <label>내 쩐</label>
        <div style="display:flex;align-items:center;gap:10px">
          <b style="font-size:18px;color:#ffe3a3">${fmt(me().chips)}쩐</b>
          <button type="button" class="ghost" id="btnTopup" style="margin-left:auto">+ 10,000쩐 충전</button>
        </div>
      </div>
      <div class="set-actions">
        <button class="set-danger" id="btnReset" type="button">전적·쩐 초기화</button>
        <button class="primary" id="btnSetupDone" type="button">닫기</button>
      </div>`;
  }

  function showSetup() {
    const body = $('#setupBody');
    body.innerHTML = setupHTML();
    showModal('modalSetup');
    body.querySelectorAll('#segMode button').forEach((b) => {
      b.onclick = () => {
        S.mode = Number(b.dataset.mode);
        persist();
        body.querySelectorAll('#segMode button').forEach((x) => x.classList.toggle('on', x === b));
        applySetupChange();
      };
    });
    body.querySelectorAll('#segAi button').forEach((b) => {
      b.onclick = () => {
        S.aiCount = Number(b.dataset.ai);
        persist();
        body.querySelectorAll('#segAi button').forEach((x) => x.classList.toggle('on', x === b));
        const note = document.getElementById('aiNote');
        if (note) note.textContent = '나 포함 ' + (S.aiCount + 1) + '명이 한 탁에서 겨룹니다.';
        applySetupChange();
      };
    });
    body.querySelectorAll('#segPeek button').forEach((b) => {
      b.onclick = () => {
        S.peekMode = b.dataset.peek === 'instant' ? 'instant' : 'peek';
        persist();
        body.querySelectorAll('#segPeek button').forEach((x) => x.classList.toggle('on', x === b));
        toast(S.peekMode === 'instant' ? '카드를 바로 깝니다' : '카드를 쪼아서 봅니다');
      };
    });
    $('#swAuto').onclick = (e) => {
      S.autoNext = !S.autoNext; persist();
      e.currentTarget.classList.toggle('on', S.autoNext);
      if (!S.autoNext) clearNext();
    };
    $('#swSound').onclick = (e) => {
      S.muted = !S.muted; persist();
      e.currentTarget.classList.toggle('on', !S.muted);
      if (!S.muted) sfx.chip();
      render();
    };
    $('#btnTopup').onclick = () => {
      me().chips += 10000;
      persist(); render();
      toast('10,000쩐 충전');
      showSetup();
    };
    $('#btnReset').onclick = () => {
      S.chips = START_CHIPS; S.wins = 0; S.losses = 0; S.draws = 0;
      persist();
      buildPlayers();
      render();
      showSetup();
      toast('전적과 쩐을 초기화했습니다');
    };
    $('#btnSetupDone').onclick = () => hideModal('modalSetup');
  }

  function applySetupChange() {
    if (G.busy) { toast('이번 판이 끝나면 새 설정으로 시작합니다'); return; }
    if (G.stage === 'idle') { startHand(false); return; }
    toast('다음 판부터 적용됩니다');
    render();
  }

  /* ---------------- 16. 사용자 조작 ---------------- */
  function humanAct(key) {
    if (!G.awaiting) return;
    const p = me();
    const acts = availableActions(p);
    const a = acts[key];
    if (!a || !a.enabled) { toast(a && a.reason ? a.reason : '지금은 할 수 없습니다', true); return; }
    const resume = G.awaiting;
    G.awaiting = null;
    applyAction(p, key);
    render();
    resume();
  }

  ui.comboRow.addEventListener('click', (e) => {
    const btn = e.target.closest('.combo-chip');
    if (!btn) return;
    const p = me();
    if (!p || p.cards.length < 3 || G.stage === 'result') return;
    p.sel = Number(btn.dataset.ex);
    sfx.snap();
    render();
  });

  /* ---------------- 17. 토스트 ---------------- */
  let toastTimer = null;
  function toast(msg, bad) {
    let el = document.querySelector('.toast');
    if (!el) { el = document.createElement('div'); el.className = 'toast'; document.body.appendChild(el); }
    el.textContent = msg;
    el.className = 'toast show' + (bad ? ' bad' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.className = 'toast'; }, 1900);
  }

  /* ---------------- 18. 부팅 ---------------- */
  window.addEventListener('error', (e) => {
    try {
      window.__seotdaErrors = (window.__seotdaErrors || 0) + 1;
      console.error('[seotda]', e.message);
      if (G.busy) {
        G.busy = false;
        G.awaiting = null;
        G.peek = null;
        G.stage = 'result';
        render();
      }
    } catch (err) { /* ignore */ }
  });

  function bindUI() {
    $('#btnRules').onclick = showRules;
    $('#btnSettings').onclick = showSetup;
    $('#btnSound').onclick = () => {
      S.muted = !S.muted;
      persist();
      render();
      if (!S.muted) sfx.chip();
      toast(S.muted ? '효과음을 껐습니다' : '효과음을 켰습니다');
    };
    $('#logToggle').onclick = () => ui.logPanel.classList.add('open');
    $('#logClose').onclick = () => ui.logPanel.classList.remove('open');
    const hpToggle = $('#hpToggle');
    if (hpToggle) hpToggle.onclick = () => {
      const open = ui.handPanel.classList.toggle('open');
      document.body.classList.toggle('hp-open', open);
    };
    const hpCollapse = $('#hpCollapse');
    const isPhone = () => window.matchMedia('(max-width: 900px)').matches;
    const syncHpBtn = () => {
      if (!hpCollapse) return;
      hpCollapse.textContent = isPhone() ? '✕' : (ui.handPanel.classList.contains('collapsed') ? '+' : '−');
      hpCollapse.setAttribute('aria-label', isPhone() ? '패 비교 닫기' : '접기');
    };
    if (hpCollapse) hpCollapse.onclick = () => {
      if (isPhone()) {
        ui.handPanel.classList.remove('open');
        document.body.classList.remove('hp-open');
        return;
      }
      ui.handPanel.classList.toggle('collapsed');
      syncHpBtn();
    };
    syncHpBtn();
    window.addEventListener('resize', () => { syncHpBtn(); if (!isPhone()) document.body.classList.remove('hp-open'); });
    document.querySelectorAll('[data-close]').forEach((b) => {
      b.onclick = () => hideModal(b.dataset.close);
    });
    document.querySelectorAll('.modal').forEach((m) => {
      m.addEventListener('click', (e) => {
        if (e.target === m) {
          clearNext();
          hideModal(m.id);
        }
      });
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        document.querySelectorAll('.modal:not([hidden])').forEach((m) => {
          clearNext();
          hideModal(m.id);
        });
      }
      if (e.key === 'Enter' && G.stage === 'result' && !document.getElementById('modalResult').hidden) {
        clearNext(); hideResult(); startHand(false);
      }
    });
    window.addEventListener('resize', () => render());
    persist();
  }

  function boot() {
    G.mode = S.mode;
    G.aiCount = S.aiCount;
    buildPlayers();
    G.baseStake = computeBase();
    bindUI();
    render();
    setTimeout(() => startHand(false), 700);
  }

  /* ---------------- 19. 디버그/테스트 훅 ---------------- */
  window.__seotda = {
    G, S, evalPair, handFor, comboOptions, autoExclude, applyConditionals, gusaTrigger,
    computePots, computePayouts, availableActions, strengthOf, makeDeck, computeBase,
    startHand, render, MONTH_DATA, aiChoose, potTotal, LADDER, rankPos, expectedTargets,
    faceSVG, peekCard, completePeek, finishPeek, showRules, showResult,
  };

  boot();
})();
