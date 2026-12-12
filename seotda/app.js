'use strict';
/* =========================================================
   섯다 · AI 대전  —  2장 패방 / 3장 패방
   ========================================================= */
(function () {

  /* ---------------- 1. 기본 상수 ---------------- */
  const MONTH_DATA = [
    { m: 1,  name: '송학',     accent: '#b5342b', ribbon: '#b5342b' },
    { m: 2,  name: '매조',     accent: '#a8245e', ribbon: '#a8245e' },
    { m: 3,  name: '벚꽃',     accent: '#d2557f', ribbon: '#d2557f' },
    { m: 4,  name: '흑싸리',   accent: '#4a3a86', ribbon: '#4a3a86' },
    { m: 5,  name: '난초',     accent: '#2f6b3a', ribbon: '#2f6b3a' },
    { m: 6,  name: '모란',     accent: '#a51f47', ribbon: '#a51f47' },
    { m: 7,  name: '홍싸리',   accent: '#c0392b', ribbon: '#c0392b' },
    { m: 8,  name: '공산명월', accent: '#2f4858', ribbon: '#2f4858' },
    { m: 9,  name: '국화',     accent: '#c48b12', ribbon: '#c48b12' },
    { m: 10, name: '오동',     accent: '#6b4a3a', ribbon: '#6b4a3a' },
  ];
  const GWANG_MONTHS = [1, 3, 8];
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

    // 땡 (같은 월 두 장)
    if (m1 === m2) {
      return mkHand('ttaeng', m1 === 10 ? '장땡' : m1 + '땡', m1 === 10 ? '10월 두 장' : m1 + '월 두 장',
        TTAENG_VAL(m1), { month: m1 });
    }
    // 광땡
    if (bothPic) {
      if (lo === 3 && hi === 8) return mkHand('gwangttaeng', '38광땡', '3광+8광', 2000);
      if (lo === 1 && hi === 8) return mkHand('gwangttaeng', '18광땡', '1광+8광', 1900);
      if (lo === 1 && hi === 3) return mkHand('gwangttaeng', '13광땡', '1광+3광', 1900);
      if (lo === 4 && hi === 7) return mkHand('amhaeng', '암행어사', '4열+7열 · 광땡에 강함', 1510, { flag: 'amhaeng' });
      if (lo === 3 && hi === 7) return mkHand('ttaengjabi', '땡잡이', '3광+7열 · 1~9땡에 강함', 1500, { flag: 'ttaengjabi' });
    }
    // 구사
    if (lo === 4 && hi === 9) {
      const meong = bothPic;
      const k = (m1 + m2) % 10;
      return mkHand('gusa', meong ? '멍텅구리 구사' : '구사',
        meong ? '4열+9열 · 판 뒤집기' : '4+9 · 판 뒤집기',
        KKUT_VAL(k), { flag: 'gusa', gusaType: meong ? 'meong' : 'normal' });
    }
    // 특수 조합
    const k = (m1 + m2) % 10;
    if (lo === 1 && hi === 2) return mkHand('special', '알리', '1+2', 1660);
    if (lo === 1 && hi === 4) return mkHand('special', '독사', '1+4', 1655);
    if (lo === 1 && hi === 9) return mkHand('special', '구삐', '1+9', 1650);
    if (lo === 1 && hi === 10) return mkHand('special', '장삐', '1+10', 1645);
    if (lo === 4 && hi === 10) return mkHand('special', '장사', '4+10', 1640);
    if (lo === 4 && hi === 6) return mkHand('special', '세륙', '4+6', 1635);

    // 끗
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

  /** 자동 최고 조합 (제외할 카드 index) */
  function autoExclude(cards) {
    const opts = comboOptions(cards);
    if (!opts.length) return null;
    let best = opts[0];
    for (const o of opts) {
      if (o.hand.value > best.hand.value) best = o;
      else if (o.hand.value === best.hand.value) {
        // 특수패가 있으면 우선 노출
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

  /** 암행어사 / 땡잡이 조건부 승격 */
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

  /** 구사로 판을 뒤집는지 */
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
    stage: 'idle', // idle | betting | showdown | result
    busy: false,
    awaiting: null,
    revealAll: false,
    handNo: 0,
    startChips: [],
    nextTimer: null,
    lastGusa: null,
  };

  function loadSave() {
    let s = null;
    try {
      s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    } catch (e) { s = null; }
    const base = { chips: START_CHIPS, wins: 0, losses: 0, draws: 0, mode: 2, aiCount: 2, muted: false, autoNext: true };
    if (!s || typeof s !== 'object') return base;
    return {
      chips: Number.isFinite(s.chips) ? s.chips : START_CHIPS,
      wins: s.wins | 0, losses: s.losses | 0, draws: s.draws | 0,
      mode: s.mode === 3 ? 3 : 2,
      aiCount: [1, 2, 3].includes(s.aiCount) ? s.aiCount : 2,
      muted: !!s.muted,
      autoNext: s.autoNext !== false,
    };
  }
  function persist() {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({
        chips: Math.round(me().chips), wins: S.wins, losses: S.losses, draws: S.draws,
        mode: S.mode, aiCount: S.aiCount, muted: S.muted, autoNext: S.autoNext,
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
        // 받을 사람이 없는 상위 구간(정상 흐름에선 없음)은 아래 판에 합칩니다 — 쩐이 사라지지 않게
        if (!eligible.length && pots.length) {
          pots[pots.length - 1].size += size;
        } else {
          pots.push({ size, level: lvl, eligible });
        }
      }
      prev = lvl;
    }
    return pots;
  }

  /** 판돈 분배 (사이드 팟·동점 포함) */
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
      let rem = pot.size - share * ws.length;
      ws.forEach((x, i) => {
        const amt = share + (i === 0 ? rem : 0);
        payout.set(x.p, (payout.get(x.p) || 0) + amt);
        winInfo.push({ p: x.p, h: x.h, amt, tied: ws.length > 1 });
      });
    }
    return { payout, winInfo, pots };
  }

  /* ---------------- 6. 사운드 ---------------- */
  let actx = null;
  function tone(freq, dur, type, vol) {
    if (S.muted) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const o = actx.createOscillator();
      const g = actx.createGain();
      o.type = type || 'sine';
      o.frequency.value = freq;
      g.gain.value = 0;
      o.connect(g); g.connect(actx.destination);
      const t = actx.currentTime;
      g.gain.linearRampToValueAtTime(vol || 0.05, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.start(t); o.stop(t + dur + 0.02);
    } catch (e) { /* ignore */ }
  }
  const sfx = {
    card: () => tone(520 + rand() * 120, 0.07, 'triangle', 0.035),
    chip: () => tone(880 + rand() * 100, 0.09, 'square', 0.028),
    deal: () => { tone(420, 0.06, 'triangle', 0.03); setTimeout(() => tone(600, 0.06, 'triangle', 0.025), 70); },
    win: () => { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, 0.22, 'sine', 0.05), i * 90)); },
    lose: () => { [392, 330, 262].forEach((f, i) => setTimeout(() => tone(f, 0.24, 'sine', 0.045), i * 110)); },
    fold: () => tone(220, 0.14, 'sine', 0.03),
  };

  /* ---------------- 7. 카드 SVG ---------------- */
  const F = '"Apple SD Gothic Neo","Malgun Gothic","Noto Sans KR",serif';

  function blossom(cx, cy, r, color) {
    let s = '';
    for (let i = 0; i < 5; i++) {
      const a = (Math.PI * 2 / 5) * i - Math.PI / 2;
      s += `<circle cx="${(cx + Math.cos(a) * r * 0.62).toFixed(1)}" cy="${(cy + Math.sin(a) * r * 0.62).toFixed(1)}" r="${(r * 0.46).toFixed(1)}" fill="${color}"/>`;
    }
    s += `<circle cx="${cx}" cy="${cy}" r="${(r * 0.24).toFixed(1)}" fill="#f7e6ab"/>`;
    return s;
  }
  function sprigDots(pts, color) {
    return pts.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r || 2.4}" fill="${color}" opacity=".92"/>`).join('');
  }

  function motif(m) {
    switch (m) {
      case 1: // 송학 — 소나무 + 해
        return `<circle cx="68" cy="46" r="12.5" fill="#c0392b" opacity=".9"/>
          <path d="M30 94 L33 44" stroke="#5b3a1a" stroke-width="3.6" stroke-linecap="round"/>
          <path d="M33 56 L14 47 M33 62 L53 50 M33 71 L12 61 M33 77 L55 64 M33 86 L16 75" stroke="#1f5d3a" stroke-width="3.4" stroke-linecap="round"/>
          <path d="M33 44 q4 -7 9 -4" stroke="#1f5d3a" stroke-width="2.4" fill="none" stroke-linecap="round"/>`;
      case 2: // 매조 — 매화
        return `<path d="M16 92 Q42 68 78 38" stroke="#6b4326" stroke-width="3" fill="none" stroke-linecap="round"/>
          <path d="M44 66 Q58 74 72 70" stroke="#6b4326" stroke-width="2.2" fill="none" stroke-linecap="round"/>
          ${blossom(74, 36, 13, '#a8245e')}${blossom(45, 65, 11, '#c0467a')}${blossom(30, 44, 8.5, '#c9537e')}`;
      case 3: // 벚꽃
        return `<path d="M18 90 Q46 62 78 44" stroke="#6b4326" stroke-width="2.6" fill="none" stroke-linecap="round"/>
          ${blossom(26, 84, 12, '#e07aa0')}${blossom(54, 60, 12.5, '#e58aab')}${blossom(78, 42, 9, '#f0a2bd')}
          <circle cx="40" cy="40" r="2" fill="#f3b7c9"/><circle cx="66" cy="72" r="1.8" fill="#f3b7c9"/>`;
      case 4: // 흑싸리
        return `<path d="M30 30 Q24 58 33 88" stroke="#4a3a86" stroke-width="2.4" fill="none"/>
          <path d="M50 28 Q48 60 56 90" stroke="#4a3a86" stroke-width="2.4" fill="none"/>
          <path d="M70 32 Q68 60 77 86" stroke="#4a3a86" stroke-width="2.2" fill="none"/>
          ${sprigDots([[27, 42], [31, 52], [26, 62], [32, 72], [47, 40], [52, 50], [48, 62], [55, 72], [67, 44], [73, 54], [68, 66], [76, 76]], '#4a3a86')}`;
      case 5: // 난초
        return `<path d="M28 92 Q12 62 30 32" stroke="#2f6b3a" stroke-width="3" fill="none" stroke-linecap="round"/>
          <path d="M42 92 Q50 62 44 34" stroke="#3d8048" stroke-width="2.8" fill="none" stroke-linecap="round"/>
          <path d="M56 92 Q74 66 66 40" stroke="#2f6b3a" stroke-width="3" fill="none" stroke-linecap="round"/>
          ${blossom(70, 56, 8, '#8e44ad')}
          <path d="M52 40 q8 -6 14 0" stroke="#8e44ad" stroke-width="1.6" fill="none"/>`;
      case 6: // 모란
        return `<ellipse cx="34" cy="80" rx="12" ry="6" fill="#2f6b3a" transform="rotate(-18 34 80)"/>
          <ellipse cx="66" cy="80" rx="12" ry="6" fill="#2f6b3a" transform="rotate(18 66 80)"/>
          <circle cx="50" cy="58" r="21" fill="#a51f47"/>
          <circle cx="50" cy="58" r="14" fill="#c93a63"/>
          <circle cx="50" cy="58" r="7" fill="#f0c2d0"/>
          <path d="M50 37 v42 M29 58 h42" stroke="#8e1a3c" stroke-width="1" opacity=".5"/>`;
      case 7: // 홍싸리
        return `<path d="M30 30 Q24 58 33 88" stroke="#a3231f" stroke-width="2.4" fill="none"/>
          <path d="M50 28 Q48 60 56 90" stroke="#a3231f" stroke-width="2.4" fill="none"/>
          <path d="M70 32 Q68 60 77 86" stroke="#a3231f" stroke-width="2.2" fill="none"/>
          ${sprigDots([[27, 42], [31, 52], [26, 62], [32, 72], [47, 40], [52, 50], [48, 62], [55, 72], [67, 44], [73, 54], [68, 66], [76, 76]], '#c0392b')}`;
      case 8: // 공산명월
        return `<circle cx="64" cy="42" r="15.5" fill="#f6e3ac"/>
          <circle cx="64" cy="42" r="15.5" fill="none" stroke="#e0c684" stroke-width="1"/>
          <path d="M8 90 L30 54 L44 76 L60 44 L92 90 Z" fill="#2f4858"/>
          <path d="M30 54 L44 76 L36 90 L20 90 Z" fill="#243946" opacity=".8"/>`;
      case 9: // 국화
        let p = '';
        for (let i = 0; i < 12; i++) {
          const a = (Math.PI * 2 / 12) * i;
          p += `<ellipse cx="${(50 + Math.cos(a) * 13).toFixed(1)}" cy="${(56 + Math.sin(a) * 13).toFixed(1)}" rx="7.5" ry="4" fill="#e2a51c" transform="rotate(${(a * 180 / Math.PI).toFixed(0)} ${(50 + Math.cos(a) * 13).toFixed(1)} ${(56 + Math.sin(a) * 13).toFixed(1)})"/>`;
        }
        return `<path d="M50 74 L50 92" stroke="#2f6b3a" stroke-width="2.6"/>
          <ellipse cx="60" cy="84" rx="9" ry="4.5" fill="#2f6b3a" transform="rotate(-20 60 84)"/>
          ${p}<circle cx="50" cy="56" r="6" fill="#c48b12"/>`;
      default: // 10 오동
        return `<path d="M50 36 C22 42 14 70 50 84 C86 70 78 42 50 36 Z" fill="#6b4a3a"/>
          <path d="M50 38 L50 82 M50 52 L34 46 M50 52 L66 46 M50 64 L32 58 M50 64 L68 58" stroke="#4a3226" stroke-width="1.4" fill="none"/>
          <circle cx="26" cy="38" r="3" fill="#8e5f9b"/><circle cx="74" cy="34" r="2.6" fill="#8e5f9b"/><circle cx="66" cy="26" r="2.2" fill="#a473ae"/>`;
    }
  }

  function ribbon(md) {
    return `<path d="M6 84 Q50 70 94 84 L94 102 Q50 88 6 102 Z" fill="${md.ribbon}"/>
      <path d="M6 84 Q50 70 94 84" stroke="rgba(255,255,255,.35)" stroke-width="1.2" fill="none"/>`;
  }

  function faceSVG(card) {
    const md = MONTH_DATA[card.month - 1];
    const isPic = card.type !== 'tti';
    const badge = card.type === 'gwang'
      ? { t: '광', bg: '#c9a227', fg: '#2a1c03', w: 26 }
      : card.type === 'yeol'
        ? { t: '열끗', bg: '#a3231f', fg: '#fff4e2', w: 34 }
        : { t: '띠', bg: '#1c5f63', fg: '#e8fbf6', w: 26 };
    const numSize = card.month === 10 ? 8.2 : 10.6;
    const art = isPic
      ? motif(card.month)
      : `<g transform="translate(50,56) scale(.66) translate(-50,-56)">${motif(card.month)}</g>${ribbon(md)}`;
    return `<svg viewBox="0 0 100 150" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
      <rect x="2.5" y="2.5" width="95" height="145" rx="9" fill="#f8f2e2" stroke="#a8271f" stroke-width="3"/>
      <rect x="7.5" y="7.5" width="85" height="135" rx="6" fill="none" stroke="#d9c69c" stroke-width="1.1"/>
      ${art}
      <circle cx="15.5" cy="15.5" r="9.6" fill="#1a1a1a"/>
      <text x="15.5" y="19.4" font-size="${numSize}" font-weight="700" fill="#f8f2e2" text-anchor="middle" font-family="${F}">${card.month}</text>
      <g>
        <rect x="${86 - badge.w}" y="116" width="${badge.w}" height="14.5" rx="7.2" fill="${badge.bg}"/>
        <text x="${86 - badge.w / 2}" y="126.3" font-size="8.6" font-weight="800" fill="${badge.fg}" text-anchor="middle" font-family="${F}">${badge.t}</text>
      </g>
      <text x="9" y="127" font-size="8.4" font-weight="700" fill="#8a7550" font-family="${F}">${card.name}</text>
    </svg>`;
  }

  function cardHTML(card, cls) {
    return `<div class="card ${cls || ''}" data-cid="${card.id}" data-name="${card.name}" role="img" aria-label="뒷면">
      <div class="card-inner">
        <div class="face front">${faceSVG(card)}</div>
        <div class="face back"></div>
      </div>
    </div>`;
  }

  function setCardA11y(node, up) {
    if (!node) return;
    node.setAttribute('aria-label', up ? (node.dataset.name || '패') : '뒷면');
    const front = node.querySelector('.face.front');
    if (front) front.setAttribute('aria-hidden', up ? 'false' : 'true');
  }

  /** 카드 DOM을 유지하며 앞/뒤만 갱신 (뒤집기 애니메이션 유지) */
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
      // 이미 깔려 있던 카드는 애니메이션 없이 앞면 유지, 새 카드만 뒤집기
      kids.forEach((node, i) => {
        if (i < prevCount) {
          node.classList.add('no-anim');
          node.classList.toggle('up', !!upList[i]);
          setCardA11y(node, !!upList[i]);
        }
      });
      requestAnimationFrame(() => {
        kids.forEach((node, i) => {
          node.classList.remove('no-anim');
          if (i >= prevCount) {
            node.classList.toggle('up', !!upList[i]);
            setCardA11y(node, !!upList[i]);
          }
        });
      });
    } else {
      [...el.children].forEach((node, i) => {
        node.classList.toggle('up', !!upList[i]);
        setCardA11y(node, !!upList[i]);
        if (opt.picked) node.classList.toggle('picked', opt.picked.includes(i));
        if (opt.dim) node.classList.toggle('dimmed', opt.dim.includes(i));
        if (opt.win) node.classList.toggle('win', !!opt.win);
      });
    }
  }

  /* ---------------- 8. 렌더 ---------------- */
  const ui = {
    hudChips: $('#hudChips'), hudRecord: $('#hudRecord'), hudStake: $('#hudStake'),
    opponents: $('#opponents'), potValue: $('#potValue'), potChips: $('#potChips'),
    roundPill: $('#roundPill'), myHand: $('#myHand'), myHandName: $('#myHandName'),
    mySeatChips: $('#mySeatChips'), myBet: $('#myBet'), comboRow: $('#comboRow'),
    actions: $('#actions'), logList: $('#logList'), logFoot: $('#logFoot'),
    board: $('#board'), logPanel: $('#logPanel'),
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
  }

  function renderOpponents() {
    const opps = G.players.filter((p) => !p.isHuman);
    if (ui.opponents.dataset.sig !== opps.map((p) => p.id).join(',')) {
      ui.opponents.dataset.sig = opps.map((p) => p.id).join(',');
      ui.opponents.innerHTML = opps.map((p) => `
        <div class="seat" data-pid="${p.id}">
          <div class="seat-cards"></div>
          <div class="seat-name"><span class="nm">${p.emoji} ${p.name}</span><span class="tag">${p.style}</span></div>
          <div class="seat-chips">—</div>
          <div class="seat-bet"></div>
          <div class="seat-hand"></div>
        </div>`).join('');
      seatEls.clear();
      [...ui.opponents.children].forEach((el) => seatEls.set(el.dataset.pid, el));
    }
    for (const p of opps) {
      const el = seatEls.get(p.id);
      if (!el) continue;
      const dots = el.querySelector('.seat-cards');
      const up = p.cards.map((c, i) => (i === 0 || G.revealAll || p.revealed) && !p.folded);
      syncCards(dots, p.cards, up, { size: p.cards.length >= 3 ? 'tiny' : 'small', win: p.winner, dim: p.folded ? p.cards.map((_, i) => i) : null });
      el.querySelector('.seat-chips').innerHTML = `<b>${fmt(p.chips)}</b>쩐`;
      const bEl = el.querySelector('.seat-bet');
      if (bEl) {
        const show = G.stage === 'betting' && p.roundCommitted > 0 && !p.folded;
        bEl.textContent = show ? '베팅 +' + fmt(p.roundCommitted) : '';
      }
      const hEl = el.querySelector('.seat-hand');
      hEl.textContent = p.showHand || '';
      // 상태 배지
      let badge = el.querySelector('.badgestate');
      if (!badge) {
        badge = document.createElement('div');
        badge.className = 'badgestate';
        el.appendChild(badge);
      }
      const st = p.folded ? '다이' : p.allIn ? '올인' : '';
      badge.textContent = st;
      badge.style.display = st ? '' : 'none';
      // 말풍선
      let b = el.querySelector('.bubble');
      if (p.bubble) {
        if (!b) { b = document.createElement('div'); b.className = 'bubble'; el.appendChild(b); }
        b.textContent = p.bubble.text;
        b.className = 'bubble ' + (p.bubble.cls || '');
      } else if (b) b.remove();
      el.classList.toggle('turn', G.turn >= 0 && G.players[G.turn] === p && G.stage === 'betting');
      el.classList.toggle('folded', p.folded);
      el.classList.toggle('winner', !!p.winner);
    }
  }

  function renderMe() {
    const p = me();
    if (!p) return;
    ui.mySeatChips.textContent = fmt(p.chips) + '쩐';
    const h = handFor(p);
    if (!p.cards.length) ui.myHandName.innerHTML = '<span class="dim">패를 기다리는 중…</span>';
    else if (p.cards.length === 1) ui.myHandName.innerHTML = '<span class="dim">첫 장 공개 · 한 장 더</span>';
    else if (h) {
      const tag = h.flag === 'gusa' ? ' <span class="dim">· 판 뒤집기</span>' : '';
      ui.myHandName.innerHTML = `${h.name} <span class="dim">· ${h.sub}</span>${tag}`;
    }
    // 3장 조합 선택
    ui.comboRow.innerHTML = '';
    if (G.mode === 3 && p.cards.length === 3) {
      const opts = comboOptions(p.cards);
      const auto = autoExclude(p.cards);
      const cur = p.sel == null ? auto : p.sel;
      ui.comboRow.innerHTML = opts.map((o) => `
        <button type="button" class="combo-chip ${o.ex === cur ? 'on' : ''}" data-ex="${o.ex}">
          ${o.ex === auto ? '<span class="star">★</span>' : ''}${o.hand.name}
        </button>`).join('');
    }
    const up = p.cards.map(() => true);
    syncCards(ui.myHand, p.cards, up, {
      picked: p.sel != null ? [0, 1, 2].filter((i) => i !== p.sel) : null,
      dim: p.sel != null ? [p.sel] : null,
      win: p.winner,
    });
    ui.myBet.textContent = p.roundCommitted > 0 ? `이번 라운드 베팅 ${fmt(p.roundCommitted)}쩐` : (p.committed > 0 ? `누적 ${fmt(p.committed)}쩐` : '');
    ui.myHand.classList.toggle('folded', false);
  }

  function renderPot() {
    ui.potValue.textContent = fmt(potTotal());
    const n = Math.min(10, Math.max(0, Math.round(potTotal() / Math.max(1, G.baseStake))));
    let s = '';
    for (let i = 0; i < n; i++) s += '<i></i>';
    ui.potChips.innerHTML = s;
    const p = me();
    let txt = '';
    if (G.stage === 'idle') txt = '준비';
    else if (G.stage === 'betting') txt = `${G.bettingRound}라운드 베팅 · 기준 ${fmt(G.baseStake)}쩐`;
    else if (G.stage === 'showdown') txt = '패 공개';
    else if (G.stage === 'result') txt = '결과';
    if (p && p.folded && G.stage !== 'result') txt += ' · 다이';
    ui.roundPill.textContent = txt;
    ui.roundPill.classList.toggle('live', G.stage === 'betting');
  }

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
      b.innerHTML = `다음 판 <small>${fmt(G.baseStake)}쩐 판돈</small>`;
      b.onclick = () => { clearNext(); startHand(false); };
      box.appendChild(b);
      return;
    }
    if (G.stage !== 'betting' || !p) {
      const h = document.createElement('div');
      h.className = 'hint';
      h.textContent = G.stage === 'showdown' ? '패를 까는 중…' : (p && p.folded ? '다이했습니다 — 남은 플레이어의 승부를 지켜보세요' : '잠시만 기다려 주세요…');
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
        box.appendChild(btn);
      }
    } else {
      const h = document.createElement('div');
      h.className = 'hint';
      const cur = G.players[G.turn];
      h.textContent = cur ? `${cur.emoji ? cur.emoji + ' ' : ''}${cur.name} 베팅 중…` : '기다리는 중…';
      box.appendChild(h);
    }
  }

  function renderFoot() {
    const p = me();
    ui.logFoot.innerHTML = `
      <div>내 쩐 <b style="color:#ffe3a3">${fmt(p ? p.chips : 0)}</b> · 판돈 기준 <b style="color:#ffe3a3">${fmt(G.baseStake)}</b>쩐</div>
      <div style="margin-top:3px;color:#7f9788">${G.mode}장 패방 · AI ${G.aiCount}명 · ${G.handNo}판째</div>`;
  }

  function render() {
    renderHud();
    renderOpponents();
    renderMe();
    renderPot();
    renderActions();
    renderFoot();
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

    if (toCall <= 0) {
      acts.check = { key: 'check', cost: 0, level: G.highestBet, enabled: true };
    } else if (chips <= toCall) {
      acts.allin = { key: 'allin', cost: chips, level: p.roundCommitted + chips, enabled: chips > 0 };
    } else {
      acts.call = { key: 'call', cost: toCall, level: G.highestBet, enabled: true };
    }

    const mkRaise = (key, level) => {
      const cost = level - p.roundCommitted;
      const ok = canRaise && level > G.highestBet && cost > 0 && cost <= chips;
      let reason = '';
      if (!canRaise) reason = G.raises >= MAX_RAISES_PER_ROUND ? '레이즈 한도' : '쩐 부족';
      else if (cost > chips) reason = '쩐 부족';
      return { key, cost: Math.max(0, cost), level, enabled: ok, reason };
    };

    if (G.highestBet === 0) {
      acts.bing = mkRaise('bing', base);
    } else {
      acts.bing = { key: 'bing', cost: 0, level: G.highestBet, enabled: false, reason: '이미 베팅 있음' };
    }
    if (G.highestBet > 0) {
      acts.ddadang = mkRaise('ddadang', Math.max(base * 2, G.highestBet * 2));
    } else {
      acts.ddadang = { key: 'ddadang', cost: 0, level: 0, enabled: false, reason: '삥 먼저' };
    }
    acts.half = mkRaise('half', G.highestBet + Math.max(base, round100(pot * 0.5)));
    acts.max = mkRaise('max', G.highestBet + Math.max(base, round100(pot)));

    if (!acts.allin) acts.allin = { key: 'allin', cost: chips, level: p.roundCommitted + chips, enabled: chips > 0 };
    acts.die = { key: 'die', cost: 0, level: 0, enabled: true };
    return acts;
  }

  function applyAction(p, key) {
    const a = availableActions(p)[key];
    if (!a || !a.enabled) return false;

    if (key === 'die') {
      p.folded = true;
      logRow(p.isHuman ? '나' : p.name, '다이', '', p.isHuman ? 'me' : '');
      sfx.fold();
    } else if (key === 'check') {
      p.bubble = { text: '체크', cls: '' };
      logRow(p.isHuman ? '나' : p.name, '체크', '', p.isHuman ? 'me' : '');
    } else {
      const pay = Math.min(a.cost, p.chips);
      p.chips -= pay;
      p.committed += pay;
      p.roundCommitted += pay;
      const isAllIn = p.chips <= 0;
      if (isAllIn) p.allIn = true;
      const label = key === 'allin' ? '올인' : key === 'call' ? '콜' : key === 'bing' ? '삥' : key === 'ddadang' ? '따당' : key === 'half' ? '하프' : key === 'max' ? '맥스' : '베팅';
      p.bubble = { text: label + (isAllIn ? ' 올인' : ''), cls: (key === 'allin' || isAllIn) ? 'allin' : '' };
      logRow(p.isHuman ? '나' : p.name, label, '+' + fmt(pay), p.isHuman ? 'me' : '');
      sfx.chip();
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
      // 첫 장만 있을 때는 그 패의 급으로 판단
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

    // 상대의 공개된 첫 패가 광이면 경계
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
    // 약한 패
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
    };
    const ais = AI_POOL.slice(0, S.aiCount).map((a, i) => ({
      id: 'ai' + i, name: a.name, emoji: a.emoji, style: a.style, isHuman: false,
      chips: START_CHIPS, cards: [], folded: false, allIn: false, committed: 0,
      roundCommitted: 0, acted: false, sel: null, bubble: null, prof: a, showHand: '', winner: false,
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
    await sleep(520);
    if (G.players.every((p) => p.cards[0])) sfx.card();
    render();

    await runBettingRound(1);
    if (liveCount() <= 1) return settleByFold();

    // 2장
    G.players.forEach((p) => { p.cards.push(G.deck.pop()); });
    if (G.mode === 3) G.players.filter((p) => !p.isHuman).forEach((p) => aiChooseCombo(p));
    else G.players.forEach((p) => { p.sel = null; });
    render();
    sfx.deal();
    await sleep(520);
    await runBettingRound(2);
    if (liveCount() <= 1) return settleByFold();

    if (G.mode === 3) {
      G.players.forEach((p) => { p.cards.push(G.deck.pop()); });
      G.players.filter((p) => !p.isHuman).forEach((p) => aiChooseCombo(p));
      render();
      sfx.deal();
      await sleep(560);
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
    G.players.forEach((p) => { p.roundCommitted = 0; p.acted = false; p.bubble = null; if (p.chips <= 0) p.allIn = true; });
    logSys(`${n}라운드 베팅 시작`);
    render();
    await sleep(260);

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
        await sleep(380 + rand() * 420);
        const key = aiChoose(p);
        let ok = applyAction(p, key);
        if (!ok) ok = applyAction(p, 'die');
        render();
        await sleep(240);
      }
      G.turn = nextActorIndex(idx);
    }
    G.awaiting = null;
    // 라운드 정산 표시
    G.players.forEach((p) => { p.bubble = null; });
    render();
    await sleep(160);
  }

  /* ---------------- 13. 쇼다운 ---------------- */
  function handValueText(h) {
    if (!h) return '';
    return h.name;
  }

  async function showdown() {
    G.stage = 'showdown';
    G.awaiting = null;
    G.turn = -1;
    G.revealAll = true;
    G.players.forEach((p) => {
      if (!p.folded) {
        const h = handFor(p);
        p.showHand = h ? h.name : '';
      }
    });
    render();
    sfx.deal();
    await sleep(700);

    const live = G.players.filter((p) => !p.folded);
    const list = live.map((p) => ({ p, h: handFor(p) })).filter((x) => x.h);
    applyConditionals(list);

    const gusa = gusaTrigger(list);
    if (gusa) {
      G.lastGusa = gusa;
      showBanner('구사!', gusa.gusaType === 'meong' ? '멍텅구리 구사 — 판을 다시 엎습니다' : '구사 — 판을 다시 엎습니다');
      logSys(`구사 발생 (${gusa.name}) — 판돈 ${fmt(potTotal())}쩐 그대로 다시 엎습니다`);
      sfx.win();
      await sleep(2000);
      G.busy = false;
      return startHand(true);
    }

    // 승자 결정
    const { payout, winInfo } = computePayouts(list);

    G.players.forEach((p) => {
      const amt = payout.get(p) || 0;
      if (amt > 0) { p.chips += amt; p.winner = true; }
      if (!p.folded) { const hh = handFor(p); p.showHand = hh ? hh.name : p.showHand; }
    });
    render();

    const human = me();
    const humanWon = (payout.get(human) || 0) > 0;
    const tied = winInfo.filter((w) => w.p === human).some((w) => w.tied);
    if (humanWon) { if (tied) S.draws++; else S.wins++; }
    else S.losses++;
    persist();

    const delta = human.chips - G.startChips[0];
    logSys(`결과 — ${winInfo.map((w) => `${w.p.isHuman ? '나' : w.p.name} ${w.h.name}`).slice(0, 4).join(', ')}`);
    if (humanWon) {
      sfx.win();
    } else {
      sfx.lose();
    }

    G.stage = 'result';
    render();
    showResult({ winInfo, list, human, humanWon, tied, delta });
    G.busy = false;
    scheduleNext();
  }

  async function settleByFold() {
    const alive = G.players.filter((p) => !p.folded);
    if (alive.length !== 1) {
      // 모두 다이 등 예외 — 판돈 환불
      G.players.forEach((p) => { p.chips += p.committed; p.committed = 0; });
      render();
      G.busy = false;
      showBanner('판 무효', '모두 다이했습니다 — 판돈을 돌려받습니다');
      await sleep(1500);
      startHand(false);
      return;
    }
    const w = alive[0];
    const amount = potTotal();
    w.chips += amount;
    w.winner = true;
    const human = me();
    const humanWon = w === human;
    if (humanWon) S.wins++; else S.losses++;
    persist();
    logSys(`${w.isHuman ? '나' : w.name} — 모두 다이, 판돈 ${fmt(amount)}쩐 획득`);
    render();
    if (humanWon) sfx.win(); else sfx.lose();
    G.stage = 'result';
    render();
    showResult({
      winInfo: [{ p: w, h: handFor(w), amt: amount, tied: false }],
      list: G.players.filter((p) => !p.folded).map((p) => ({ p, h: handFor(p) })),
      human, humanWon, tied: false, delta: human.chips - G.startChips[0], byFold: true,
    });
    G.busy = false;
    scheduleNext();
  }

  /* ---------------- 14. 결과/배너 ---------------- */
  function showBanner(title, sub) {
    const old = document.querySelector('.banner');
    if (old) old.remove();
    const d = document.createElement('div');
    d.className = 'banner';
    d.innerHTML = `${title}${sub ? `<small>${sub}</small>` : ''}`;
    ui.board.appendChild(d);
    setTimeout(() => { if (d.parentNode) d.remove(); }, 2200);
  }

  function showResult(res) {
    const body = $('#resultBody');
    const meP = res.human;
    let title, cls;    if (res.byFold) {
      title = res.humanWon ? '모두 다이 — 내가 가져갑니다' : '모두 다이';
      cls = res.humanWon ? 'win' : 'lose';
    } else if (res.humanWon) {
      title = res.tied ? '무승부 — 판돈 나눔' : '이겼습니다!';
      cls = res.tied ? 'draw' : 'win';
    } else {
      title = meP.folded ? '다이 — 다음 판에' : '아쉽습니다';
      cls = 'lose';
    }
    const rows = res.winInfo.map((w) => ({
      p: w.p, h: w.h, amt: w.amt,
    }));
    // 표시 순서: 승자 → 나머지 (모두 표시)
    const order = [];
    res.winInfo.forEach((w) => { if (!order.includes(w.p)) order.push(w.p); });
    G.players.forEach((p) => { if (!order.includes(p)) order.push(p); });

    body.innerHTML = `
      <div class="result-hero">
        <div class="big ${cls}">${title}</div>
        <div class="sub">${res.winInfo.length ? `족보 <b style="color:#ffdfa0">${res.winInfo[0].h ? res.winInfo[0].h.name : ''}</b> · 판돈 ${fmt(potTotal())}쩐` : ''}</div>
      </div>
      <div class="result-list">
        ${order.map((p) => {
          const h = (res.list.find((x) => x.p === p) || {}).h;
          const amt = res.winInfo.filter((w) => w.p === p).reduce((s, w) => s + w.amt, 0);
          const d = (p.chips - G.startChips[G.players.indexOf(p)]);
          return `<div class="result-item ${p.winner ? 'iswin' : ''}">
            <span class="nm">${p.isHuman ? '나' : p.emoji + ' ' + p.name}</span>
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
    $('#btnResultRules').onclick = () => { clearNext(); showRules(); };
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
    if (!body.dataset.built) {
      body.innerHTML = rulesHTML();
      body.dataset.built = '1';
    }
    showModal('modalRules');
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
    let html = `<p style="color:#b8cdbf;margin:0 0 4px">높은 순서대로. 같은 족보면 판돈을 나눕니다.</p>`;
    for (const g of groups) {
      html += `<div class="rank-group"><div class="rank-title">${g.title}</div>`;
      for (const it of g.items) {
        html += `<div class="rank-row"><span class="rk">${rank++}</span><span class="nm">${it[0]}</span><span class="de">${it[1]}</span>${it[2] ? `<span class="tagnote">${it[2]}</span>` : ''}</div>`;
      }
      html += `</div>`;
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
        <div class="set-note">나 포함 ${S.aiCount + 1}명이 한 탁에서 겨룹니다.</div>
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
        applySetupChange();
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
    resume();
  }

  ui.comboRow.addEventListener('click', (e) => {
    const btn = e.target.closest('.combo-chip');
    if (!btn) return;
    const p = me();
    if (!p || p.cards.length < 3 || G.stage === 'result') return;
    p.sel = Number(btn.dataset.ex);
    sfx.card();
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
      console.error('[seotda]', e.message);
      if (G.busy) {
        G.busy = false;
        G.awaiting = null;
        G.stage = 'result';
        render();
      }
    } catch (err) { /* ignore */ }
  });

  function bindUI() {
    $('#btnRules').onclick = showRules;
    $('#btnSettings').onclick = showSetup;
    $('#logToggle').onclick = () => ui.logPanel.classList.add('open');
    $('#logClose').onclick = () => ui.logPanel.classList.remove('open');
    document.querySelectorAll('[data-close]').forEach((b) => {
      b.onclick = () => hideModal(b.dataset.close);
    });
    document.querySelectorAll('.modal').forEach((m) => {
      m.addEventListener('click', (e) => {
        if (e.target === m) {
          if (m.id === 'modalResult') { clearNext(); hideResult(); if (G.stage === 'result') startHand(false); }
          else hideModal(m.id);
        }
      });
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        document.querySelectorAll('.modal:not([hidden])').forEach((m) => {
          if (m.id === 'modalResult') { clearNext(); hideResult(); if (G.stage === 'result') startHand(false); }
          else hideModal(m.id);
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
    setTimeout(() => startHand(false), 650);
  }

  /* ---------------- 19. 디버그/테스트 훅 ---------------- */
  window.__seotda = {
    G, S, evalPair, handFor, comboOptions, autoExclude, applyConditionals, gusaTrigger,
    computePots, computePayouts, availableActions, strengthOf, makeDeck, computeBase, startHand, render,
    MONTH_DATA, aiChoose, potTotal,
  };

  boot();
})();
