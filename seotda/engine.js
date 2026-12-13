'use strict';
/* =========================================================
   섯다 규칙 엔진 — 족보 판정 · 베팅 규칙 · AI
   UI/네트워크와 분리된 순수 로직
   ========================================================= */
(function () {
  const C = window.SeotdaCards;
  const GWANG_MONTHS = C.GWANG_MONTHS;
  const MAX_RAISES_PER_ROUND = 4;

  function makeDeck() {
    const deck = [];
    for (const md of C.MONTHS) {
      const isGwang = GWANG_MONTHS.includes(md.m);
      deck.push({ id: md.m + 'H', month: md.m, type: isGwang ? 'gwang' : 'yeol', name: md.m + (isGwang ? '광' : '열') });
      deck.push({ id: md.m + 'T', month: md.m, type: 'tti', name: md.m + '띠' });
    }
    return deck;
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  const TTAENG_VAL = (m) => (m === 10 ? 1800 : 1700 + m * 10);
  const KKUT_VAL = (k) => 1500 + k * 10;

  function mkHand(kind, name, sub, value, extra) {
    const h = { kind, name, sub, value, baseValue: value, flag: null, month: null, gusaType: null };
    if (extra) Object.assign(h, extra);
    return h;
  }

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
    }
    /* 특수패 — 카드 앞면에 열끗/띠 그림이 따로 없어 '월'로 판정한다
       3월+7월 = 땡잡이 · 4월+7월 = 암행어사 (카드 종류 상관 없이) */
    if (lo === 3 && hi === 7) {
      return mkHand('ttaengjabi', '땡잡이', '3월+7월 · 1~9땡에 강함', 1500, { flag: 'ttaengjabi' });
    }
    if (lo === 4 && hi === 7) {
      return mkHand('amhaeng', '암행어사', '4월+7월 · 광땡에 강함', 1510, { flag: 'amhaeng' });
    }
    if (lo === 4 && hi === 9) {
      const meong = bothPic;
      const k = (m1 + m2) % 10;
      return mkHand('gusa', meong ? '멍텅구리 구사' : '구사',
        meong ? '4열+9열 · 판 뒤집기' : '4+9 · 판 뒤집기',
        KKUT_VAL(k), { flag: 'gusa', gusaType: meong ? 'meong' : 'normal' });
    }
    if (lo === 1 && hi === 2) return mkHand('special', '알리', '1+2', 1660);
    if (lo === 1 && hi === 4) return mkHand('special', '독사', '1+4', 1655);
    if (lo === 1 && hi === 9) return mkHand('special', '구삥', '1+9', 1650);
    if (lo === 1 && hi === 10) return mkHand('special', '장삥', '1+10', 1645);
    if (lo === 4 && hi === 10) return mkHand('special', '장사', '4+10', 1640);
    if (lo === 4 && hi === 6) return mkHand('special', '세륙', '4+6', 1635);

    const k = (m1 + m2) % 10;
    const pairTxt = lo + '+' + hi;
    if (k === 0) return mkHand('kkut', '망통', pairTxt + ' = 0끗', KKUT_VAL(0));
    if (k === 9) return mkHand('kkut', '갑오', pairTxt + ' = 9끗', KKUT_VAL(9));
    return mkHand('kkut', k + '끗', pairTxt + ' = ' + k + '끗', KKUT_VAL(k));
  }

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

  /* ---- 족보 사다리 (비교 패널) ----
     특수카드(땡잡이·암행어사·구사)는 순위 사다리에서 빠지고 별도 '특수카드' 구역에 설명된다 */
  const LADDER = [];
  (function buildLadder() {
    LADDER.push({ n: '38광땡', t: 0 });
    LADDER.push({ n: '18광땡', t: 2 });
    LADDER.push({ n: '13광땡', t: 2 });
    LADDER.push({ n: '장땡', t: 3 });
    for (let m = 9; m >= 1; m--) LADDER.push({ n: m + '땡', t: 5 });
    ['알리', '독사', '구삥', '장삥', '장사', '세륙'].forEach((n) => LADDER.push({ n, t: 6 }));
    LADDER.push({ n: '갑오', t: 7 });
    for (let k = 8; k >= 1; k--) LADDER.push({ n: k + '끗', t: 7 });
    LADDER.push({ n: '망통', t: 7 });
  })();
  const TIER_LABEL = ['최강', '광땡급', '광땡급', '장땡', '특수패', '땡급', '특수패', '끗사리'];

  function rankPos(h) {
    if (!h) return -1;
    /* 특수카드는 족보 순위표 밖(-2) — 별도 구역에서 설명 */
    if (h.flag) return -2;
    const idx = (name) => LADDER.findIndex((e) => e.n === name);
    if (h.name === '갑오') return idx('갑오');
    return idx(h.name);
  }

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

  /* ---- 팟 / 정산 ----
     베팅 누적액(committed)을 금액 단계로 나눈 메인 팟 + 사이드 팟.
     · 한 단계(level)의 팟은 그 금액까지 낸 사람 전원이 낸 몫의 합
     · 그 팟을 받을 자격(eligible)은 '다이하지 않았고 그 금액까지 낸' 사람만
       → 올인한 사람은 본인이 낸 금액 한도(자기 단계)까지의 팟에만 참여하고,
         다른 사람들이 더 낸 초과분(사이드 팟)은 그 초과분을 낸 사람들끼리만 겨룬다 */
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

  function computePayouts(players, list) {
    const pots = computePots(players);
    const payout = new Map();
    const winInfo = [];
    for (const pot of pots) {
      let cont = list.filter((x) => pot.eligible.includes(x.p));
      /* 자격자가 하나도 없는 팟(다이한 사람이 혼자 더 낸 몫)은 살아 있는 패들로 넘긴다.
         쩐이 사라지지 않게 하는 안전장치 */
      if (!cont.length) cont = list.slice();
      if (!cont.length) continue;
      const best = Math.max(...cont.map((x) => x.h.value));
      const ws = cont.filter((x) => x.h.value === best);
      const share = Math.floor(pot.size / ws.length);
      const rem = pot.size - share * ws.length;
      ws.forEach((x, i) => {
        const amt = share + (i === 0 ? rem : 0);
        payout.set(x.p, (payout.get(x.p) || 0) + amt);
        winInfo.push({ pid: x.p.id, h: x.h, amt, tied: ws.length > 1, pot: pot.level, main: pot.level === pots[0].level });
      });
    }
    return { payout, winInfo, pots };
  }

  const round100 = (n) => Math.round(n / 100) * 100;

  /** 금액대별 '깔끔한' 반올림 단위 — 사람이 부른 듯한 숫자를 만든다 */
  function cleanStep(v) {
    const a = Math.abs(Number(v) || 0);
    if (a < 50000) return 100;
    if (a < 200000) return 1000;
    if (a < 1000000) return 5000;
    if (a < 10000000) return 10000;
    if (a < 100000000) return 100000;
    if (a < 1000000000) return 1000000;
    return 10000000;
  }
  function cleanRound(v) {
    const n = Number(v) || 0;
    const s = cleanStep(n);
    return Math.round(n / s) * s;
  }

  function baseStakeFor(chipsList) {
    if (!chipsList.length) return 1000;
    const avg = chipsList.reduce((s, v) => s + v, 0) / chipsList.length;
    return Math.max(100, round100(avg * 0.05));
  }

  /* ---- 합법 액션 ---- */
  function legalActions(p, ctx) {
    const toCall = Math.max(0, ctx.highestBet - p.roundCommitted);
    const chips = p.chips;
    const pot = ctx.pot;
    const base = ctx.base;
    const acts = {};
    const canRaise = ctx.raises < MAX_RAISES_PER_ROUND && chips > toCall;

    if (toCall <= 0) acts.check = { key: 'check', cost: 0, level: ctx.highestBet, enabled: true };
    else if (chips <= toCall) acts.allin = { key: 'allin', cost: chips, level: p.roundCommitted + chips, enabled: chips > 0 };
    else acts.call = { key: 'call', cost: toCall, level: ctx.highestBet, enabled: true };

    const mkRaise = (key, level) => {
      const cost = level - p.roundCommitted;
      const ok = canRaise && level > ctx.highestBet && cost > 0 && cost <= chips;
      let reason = '';
      if (!canRaise) reason = ctx.raises >= MAX_RAISES_PER_ROUND ? '레이즈 한도' : '쩐 부족';
      else if (cost > chips) reason = '쩐 부족';
      return { key, cost: Math.max(0, cost), level, enabled: ok, reason };
    };

    if (ctx.highestBet === 0) acts.bing = mkRaise('bing', base);
    else acts.bing = { key: 'bing', cost: 0, level: ctx.highestBet, enabled: false, reason: '이미 베팅 있음' };
    if (ctx.highestBet > 0) acts.ddadang = mkRaise('ddadang', Math.max(base * 2, ctx.highestBet * 2));
    else acts.ddadang = { key: 'ddadang', cost: 0, level: 0, enabled: false, reason: '삥 먼저' };
    acts.half = mkRaise('half', ctx.highestBet + Math.max(base, round100(pot * 0.5)));
    acts.max = mkRaise('max', ctx.highestBet + Math.max(base, round100(pot)));

    if (!acts.allin) acts.allin = { key: 'allin', cost: chips, level: p.roundCommitted + chips, enabled: chips > 0 };
    acts.die = { key: 'die', cost: 0, level: 0, enabled: true };
    return acts;
  }

  const ACTION_LABELS = {
    check: ['체크', ''], call: ['콜', ''], bing: ['삥', ''], ddadang: ['따당', ''],
    half: ['하프', ''], max: ['맥스', ''], allin: ['올인', ''], die: ['다이', ''],
  };

  /* ---- AI ----
     lv = 실력 등급(1 기본 · 2 상위 · 3 최상위), skill = 0~1 판단 정확도,
     bank = 등급별 기준 자금. 파산하면 다른 이름·다른 성향의 AI가 새로 들어온다.

     성향(style)은 이름표가 아니라 실제 플레이를 바꾼다 —
       대범형 bold  : 좋은 패·기세에서 하프/맥스/올인을 크게, 얇은 가치 베팅, 늦게 다이
       안전형 safe  : 확실한 패만 콜/체크, 불리하면 빠른 다이, 블러프 거의 없음
       블러퍼 bluff : 약한 패에도 큰 베팅, 죽기 직전 엎어보기, 가끔 엉뚱한 3장 조합
       계산형 calc  : 팟 오즈·승률 계산이 정확, 팟 크기에 맞춘 사이즈, 근거 없이 올인 안 함
       눈치형 read  : 공개 카드·상대 베팅 압박을 크게 읽고, 센 패로 트랩 */
  const AI_STYLES = {
    bold: { key: 'bold', name: '대범형', aggr: 0.82, bluff: 0.36, tight: 0.34, bias: 0.035, reqAdj: -0.07, threat: 0.8, eqNoise: 1.15, raiseAdj: 0.14, valueAdj: 0.05 },
    safe: { key: 'safe', name: '안전형', aggr: 0.34, bluff: 0.12, tight: 0.78, bias: -0.035, reqAdj: 0.09, threat: 1.2, eqNoise: 0.9, raiseAdj: -0.14, valueAdj: -0.06 },
    bluff: { key: 'bluff', name: '블러퍼', aggr: 0.68, bluff: 0.54, tight: 0.38, bias: 0, reqAdj: 0.01, threat: 0.9, eqNoise: 1.05, raiseAdj: 0.04, valueAdj: 0 },
    calc: { key: 'calc', name: '계산형', aggr: 0.52, bluff: 0.16, tight: 0.62, bias: 0, reqAdj: 0, threat: 1.1, eqNoise: 0.6, raiseAdj: -0.02, valueAdj: 0 },
    read: { key: 'read', name: '눈치형', aggr: 0.56, bluff: 0.26, tight: 0.6, bias: 0, reqAdj: 0.03, threat: 1.5, eqNoise: 1, raiseAdj: 0, valueAdj: 0 },
  };

  /* 캐릭터 풀 20명 — 이름·얼굴·성향이 겹치지 않게 구성, 테이블 내 중복 금지 */
  const AI_POOL = [
    { name: '김사장', face: '🧔', styleKey: 'safe', aggr: 0.34, bluff: 0.12, tight: 0.78, lv: 1, skill: 0.46, bank: 20000 },
    { name: '영수', face: '🧑', styleKey: 'calc', aggr: 0.50, bluff: 0.14, tight: 0.60, lv: 1, skill: 0.42, bank: 20000 },
    { name: '태산', face: '🐻', styleKey: 'bold', aggr: 0.84, bluff: 0.36, tight: 0.32, lv: 1, skill: 0.40, bank: 20000 },
    { name: '순임', face: '👵', styleKey: 'safe', aggr: 0.30, bluff: 0.10, tight: 0.80, lv: 1, skill: 0.44, bank: 20000 },
    { name: '동네형', face: '🧃', styleKey: 'bluff', aggr: 0.66, bluff: 0.56, tight: 0.40, lv: 1, skill: 0.38, bank: 20000 },
    { name: '만석', face: '🥸', styleKey: 'read', aggr: 0.54, bluff: 0.24, tight: 0.58, lv: 1, skill: 0.48, bank: 20000 },
    { name: '찬호', face: '🏍️', styleKey: 'bold', aggr: 0.80, bluff: 0.34, tight: 0.38, lv: 1, skill: 0.44, bank: 20000 },
    { name: '미스터최', face: '🧥', styleKey: 'calc', aggr: 0.54, bluff: 0.18, tight: 0.64, lv: 1, skill: 0.50, bank: 20000 },
    { name: '왕부자', face: '🕶️', styleKey: 'bluff', aggr: 0.70, bluff: 0.52, tight: 0.36, lv: 2, skill: 0.62, bank: 60000 },
    { name: '서부장', face: '🕴️', styleKey: 'calc', aggr: 0.56, bluff: 0.16, tight: 0.60, lv: 2, skill: 0.68, bank: 60000 },
    { name: '진수', face: '🧑‍💼', styleKey: 'safe', aggr: 0.36, bluff: 0.14, tight: 0.76, lv: 2, skill: 0.64, bank: 60000 },
    { name: '박노인', face: '👴', styleKey: 'read', aggr: 0.58, bluff: 0.22, tight: 0.64, lv: 2, skill: 0.72, bank: 60000 },
    { name: '강두', face: '🧢', styleKey: 'bold', aggr: 0.85, bluff: 0.38, tight: 0.30, lv: 2, skill: 0.64, bank: 60000 },
    { name: '옥자', face: '🌾', styleKey: 'safe', aggr: 0.32, bluff: 0.10, tight: 0.82, lv: 2, skill: 0.70, bank: 60000 },
    { name: '형사', face: '🕵️', styleKey: 'read', aggr: 0.52, bluff: 0.28, tight: 0.56, lv: 2, skill: 0.66, bank: 60000 },
    { name: '대부', face: '👑', styleKey: 'bold', aggr: 0.86, bluff: 0.32, tight: 0.34, lv: 3, skill: 0.84, bank: 150000 },
    { name: '킬러', face: '😎', styleKey: 'bold', aggr: 0.88, bluff: 0.40, tight: 0.30, lv: 3, skill: 0.86, bank: 150000 },
    { name: '여사장', face: '💃', styleKey: 'read', aggr: 0.60, bluff: 0.26, tight: 0.62, lv: 3, skill: 0.82, bank: 150000 },
    { name: '백작', face: '🎩', styleKey: 'bluff', aggr: 0.72, bluff: 0.58, tight: 0.34, lv: 3, skill: 0.84, bank: 150000 },
    { name: '해커', face: '💻', styleKey: 'calc', aggr: 0.50, bluff: 0.20, tight: 0.66, lv: 3, skill: 0.88, bank: 150000 },
  ].map((a) => Object.assign(a, { style: AI_STYLES[a.styleKey].name, styleName: AI_STYLES[a.styleKey].name }));

  /* 큰손 도전자 — 플레이어가 연승/다승 중일 때만 가끔 등장하는 1~2위급 강적 */
  const SHARK_POOL = [
    { name: '황회장', face: '🐯', styleKey: 'calc', aggr: 0.62, bluff: 0.20, tight: 0.66, lv: 4, skill: 0.95, bank: 300000, shark: true },
    { name: '표도사', face: '🐺', styleKey: 'bold', aggr: 0.90, bluff: 0.40, tight: 0.32, lv: 4, skill: 0.94, bank: 300000, shark: true },
    { name: '큰손', face: '🐉', styleKey: 'read', aggr: 0.64, bluff: 0.24, tight: 0.64, lv: 4, skill: 0.96, bank: 300000, shark: true },
    { name: '여걸', face: '🦊', styleKey: 'bluff', aggr: 0.74, bluff: 0.54, tight: 0.36, lv: 4, skill: 0.93, bank: 300000, shark: true },
    { name: '신의손', face: '🃏', styleKey: 'calc', aggr: 0.54, bluff: 0.22, tight: 0.68, lv: 4, skill: 0.97, bank: 300000, shark: true },
  ].map((a) => Object.assign(a, { style: AI_STYLES[a.styleKey].name, styleName: AI_STYLES[a.styleKey].name }));

  /* =========================================================
     희귀 등급 — 아주 가끔(각 6%) 새로 들어오는 보스 · 은둔 고수
     ----------------------------------------------------------------
     보스       : 전용 풀 · 테이블 1위를 넘는 자금(1.25~1.6배) · 실력 0.92~0.98
     은둔 고수 : 전용 풀 · 꼴찌보다 적은 소액 · 실력 0.90~0.97
     ========================================================= */
  const BOSS_POOL = [
    { name: '구룡포 보스', face: '🐲', styleKey: 'bold' },
    { name: '흑룡 회장', face: '🐉', styleKey: 'calc' },
    { name: '남대문 큰형', face: '🦍', styleKey: 'read' },
    { name: '제주 갑부', face: '🐗', styleKey: 'bluff' },
    { name: '철마 갑수', face: '🦅', styleKey: 'bold' },
  ];
  const HERMIT_POOL = [
    { name: '은둔 고수', face: '🧙', styleKey: 'calc' },
    { name: '시골 노인', face: '👴', styleKey: 'read' },
    { name: '백발 승부사', face: '🧓', styleKey: 'safe' },
    { name: '산사의 노인', face: '⛩️', styleKey: 'calc' },
    { name: '무명 달인', face: '🥷', styleKey: 'read' },
  ];
  const GRADE_INFO = {
    boss: { key: 'boss', name: '보스', skill: [0.92, 0.98], chance: 0.06 },
    hermit: { key: 'hermit', name: '은둔 고수', skill: [0.90, 0.97], chance: 0.06 },
  };
  const SPECIAL_CHANCE = { boss: GRADE_INFO.boss.chance, hermit: GRADE_INFO.hermit.chance };
  const gradeNameOf = (prof) => (prof && prof.gradeName) || '';

  /** 보스/은둔 고수 풀에서 이름 고르기 — 테이블 중복 금지, 최근 퇴장 캐릭터 뒤로 */
  function nextSpecialFor(kind, usedNames, recentNames) {
    const pool = kind === 'hermit' ? HERMIT_POOL : BOSS_POOL;
    const used = new Set((usedNames || []).map((n) => String(n)));
    const recent = new Set((recentNames || []).map((n) => String(n)));
    let cands = pool.filter((a) => !used.has(a.name));
    if (!cands.length) cands = pool.slice();
    const fresh = cands.filter((a) => !recent.has(a.name));
    const pick = fresh.length ? fresh : cands;
    return pick[Math.floor(Math.random() * pick.length)];
  }

  /** 희귀 등급 프로필 — 표시 이름·얼굴·배지·최상위 실력을 정한다 */
  function specialAiFor(kind, base, rating) {
    const g = GRADE_INFO[kind === 'hermit' ? 'hermit' : 'boss'];
    const src = base || (kind === 'hermit' ? HERMIT_POOL[0] : BOSS_POOL[0]);
    const st = AI_STYLES[styleKeyOf(src)];
    const b = bandForRating(rating);
    const p = Object.assign({}, src);
    p.styleKey = st.key;
    p.style = st.name;
    p.styleName = st.name;
    p.skill = Math.round((g.skill[0] + Math.random() * (g.skill[1] - g.skill[0])) * 100) / 100;
    p.aggr = clamp01(st.aggr + (kind === 'hermit' ? -0.03 : 0.06));
    p.bluff = clamp01(st.bluff * (kind === 'hermit' ? 0.9 : 1.15));
    p.tight = clamp01(st.tight + (kind === 'hermit' ? 0.05 : -0.03));
    p.lv = kind === 'hermit' ? 3 : 4;
    p.grade = g.key;
    p.gradeName = g.name;
    p.band = b.key;
    p.bandName = b.name;
    p.bank = kind === 'hermit' ? 20000 : 300000;
    return p;
  }

  /* 풀을 다 쓴 뒤에도 상대가 필요할 때 쓰는 이름 */
  const AI_EXTRA_NAMES = ['회장', '명인', '타짜', '고수', '보스', '선생'];

  const aiTier = (prof) => Math.max(1, (prof && prof.lv) || 1);
  const aiTierName = (lv) => (lv >= 3 ? '최상위' : lv === 2 ? '상위' : '기본');

  /* 예전 저장 명단의 한글 성향 이름 → 새 성향 키 */
  const LEGACY_STYLE = { '타이트': 'safe', '블러프': 'bluff', '노련': 'read', '냉혹': 'calc', '냉철': 'calc', '호기심': 'read' };
  const styleKeyOf = (prof) => {
    if (prof && AI_STYLES[prof.styleKey]) return prof.styleKey;
    if (prof && LEGACY_STYLE[prof.style]) return LEGACY_STYLE[prof.style];
    return 'calc';
  };
  const styleNameOf = (prof) => AI_STYLES[styleKeyOf(prof)].name;

  function genAi(prof, usedNames) {
    const used = new Set((usedNames || []).map((n) => String(n)));
    const from = Math.max(3, aiTier(prof));
    const tier = from + 1;
    const base = AI_POOL.filter((a) => aiTier(a) === 3)[0] || AI_POOL[AI_POOL.length - 1];
    let nm = AI_EXTRA_NAMES.find((n) => !used.has(n));
    if (!nm) nm = '고수' + tier;
    const k = tier - from;
    const styleKey = ['bold', 'calc', 'read', 'bluff', 'safe'][Math.floor(Math.random() * 5)];
    const st = AI_STYLES[styleKey];
    return {
      name: nm, face: '🐯', styleKey, style: st.name,
      aggr: Math.min(0.95, st.aggr + 0.03 * k),
      bluff: Math.min(0.62, st.bluff + 0.02 * k),
      tight: Math.max(0.24, st.tight - 0.02 * k),
      lv: tier, skill: Math.min(0.97, (base.skill || 0.84) + 0.03 * k),
      bank: Math.round((base.bank * Math.pow(2, k)) / 100) * 100,
      gen: true,
    };
  }

  /** 파산한 AI 자리에 들어올 새 캐릭터 — 테이블 중복 금지, 최근 퇴장 캐릭터 뒤로, 성향은 돌려가며 */
  function nextAiFor(prof, usedNames, recentNames) {
    const used = new Set((usedNames || []).map((n) => String(n)));
    const recent = new Set((recentNames || []).map((n) => String(n)));
    const pool = AI_POOL.filter((a) => !used.has(a.name));
    if (!pool.length) return genAi(prof, usedNames);
    const fresh = pool.filter((a) => !recent.has(a.name));
    let cands = fresh.length ? fresh : pool;
    const prev = prof ? styleKeyOf(prof) : '';
    /* 방금 나간 캐릭터와 같은 성향이 또 나오면 돌려막기처럼 보인다 — 다른 성향 우선 */
    const diff = cands.filter((a) => a.styleKey !== prev);
    if (diff.length) cands = diff;
    if (prof && Math.random() < 0.35) {
      const lv = aiTier(prof);
      const up = cands.filter((a) => aiTier(a) >= lv);
      if (up.length) cands = up;
    }
    return cands[Math.floor(Math.random() * cands.length)];
  }

  /** 큰손 도전자 — 테이블에 없는 이름 중에서 */
  function nextSharkFor(usedNames) {
    const used = new Set((usedNames || []).map((n) => String(n)));
    const cands = SHARK_POOL.filter((a) => !used.has(a.name));
    const pool = cands.length ? cands : SHARK_POOL;
    return pool[Math.floor(Math.random() * pool.length)];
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

  /* =========================================================
     AI 판단 — 공개 정보만 쓴다
     ------------------------------------------------
     AI가 참고하는 것: 내 카드 · 아직 나오지 않은 덱(확률) ·
       상대가 '공개한' 카드(월·광) · 상대의 보유 쩐 · 이번 판 베팅 액션 · 팟 오즈
     AI가 절대 보지 않는 것: 다른 플레이어의 비공개 카드
       (ctx에 비공개 패가 들어와도 이 함수는 읽지 않는다)
     ========================================================= */
  const clamp01 = (v) => Math.max(0, Math.min(1, v));

  /* 카드 조합의 기본 서열 값 (2장: 한 조합, 3장: 가장 센 두 장) */
  function bestBase(cards) {
    if (!cards || cards.length < 2) return 0;
    if (cards.length === 2) {
      const h = evalPair(cards[0], cards[1]);
      return h ? h.baseValue : 0;
    }
    let best = 0;
    for (const o of comboOptions(cards)) if (o.hand && o.hand.baseValue > best) best = o.hand.baseValue;
    return best;
  }

  /**
   * 내 카드 + 남은 덱만으로 계산한 승률 (상대 수만큼 무작위 패와 견준다).
   * 3장 패방에서 아직 2장이면 세 번째 장 기대값까지 반영한다.
   *
   * opts.known : 상대별로 '공개된' 카드(모르면 null) — 공개된 카드는 덱에서 빼고,
   *              아는 상대는 그 카드를 들고 있는 것으로 조건을 걸어 시뮬레이션한다.
   * opts.trust : 그 공개 정보를 얼마나 믿고 반영할지(0~1). 실력이 낮으면 덜 믿는다.
   * 비공개 패는 이 함수에 들어오지 않는다 — 공개 카드와 남은 덱의 확률만 쓴다.
   */
  function equityOf(p, mode, opps, samples, opts) {
    const mine = (p && p.cards ? p.cards : []).filter(Boolean);
    if (mine.length < 2) return 0.25;
    const o = opts || {};
    const known = (o.known || []).slice(0, 3).map((c) => (c && c.id ? c : null));
    const trust = clamp01(o.trust == null ? 1 : o.trust);
    const hasKnown = known.some(Boolean);
    const m = mode === 3 ? 3 : 2;
    const pubIds = known.filter(Boolean).map((c) => c.id);
    const deck = makeDeck().filter((c) => !mine.some((x) => x.id === c.id) && pubIds.indexOf(c.id) < 0);
    const needSelf = Math.max(0, m - mine.length);
    const nOpp = Math.max(1, Math.min(3, opps || 1));
    const total = Math.max(40, Math.min(400, samples || 240));
    const n = hasKnown && trust > 0 ? Math.max(30, Math.round(total / 2)) : total;

    const run = (useKnown) => {
      let score = 0;
      for (let s = 0; s < n; s++) {
        const d = shuffle(deck);
        let idx = 0;
        const myCards = mine.slice();
        for (let k = 0; k < needSelf; k++) if (idx < d.length) myCards.push(d[idx++]);
        const myV = bestBase(myCards);
        let other = -1;
        for (let oi = 0; oi < nOpp; oi++) {
          const kc = useKnown ? known[oi] : null;
          let hand = null;
          if (kc) {
            hand = [kc];
            for (let k = 1; k < m; k++) if (idx < d.length) hand.push(d[idx++]);
          } else {
            if (idx + m > d.length) break;
            hand = d.slice(idx, idx + m);
            idx += m;
          }
          const v = bestBase(hand);
          if (v > other) other = v;
        }
        if (myV > other) score += 1;
        else if (myV === other) score += 0.5;
      }
      return score / n;
    };

    const eqBlind = run(false);
    if (!hasKnown || trust <= 0) return eqBlind;
    const eqRead = run(true);
    return clamp01(eqBlind + (eqRead - eqBlind) * trust);
  }

  /* =========================================================
     상대 공개 카드 읽기 — '그 카드 하나로 무엇까지 완성될 수 있나'
     ---------------------------------------------------------
     공개패 c 에 붙는 한 장만으로 만들어지는 위협을 센다.
       · 같은 월  → 땡 (10월이면 장땡)
       · 1·3·8광 → 13·18·38광땡
       · 1·2·4·9·10·6·3·7 → 알리·독사·구삥·장삥·장사·세륙·땡잡이·암행어사·구사
     남은 카드 중 그 짝이 상대의 숨은 자리(2장 방 1칸·3장 방 2칸)에 들어올 확률로
     '무서운 패가 완성될 확률'을 구한다. 비공개 패는 쓰지 않는다.
     ========================================================= */
  const GWANG_M = [1, 3, 8];
  /** 공개된 한 장에 붙어 위협이 되는 짝의 월 목록 (위협 가중치와 함께) */
  function partnersOf(month) {
    const out = [];
    const add = (m, w, kind) => out.push({ m, w, kind });
    add(month, month >= 8 ? 0.92 : 0.62, 'ttaeng');          /* 같은 월 = 땡 */
    if (GWANG_M.indexOf(month) >= 0) {
      for (const g of GWANG_M) if (g !== month) add(g, 0.98, 'gwang');   /* 13·18·38광땡 */
    }
    if (month === 1) { add(2, 0.4, 'mid'); add(4, 0.4, 'mid'); add(9, 0.38, 'mid'); add(10, 0.38, 'mid'); }
    else if (month === 2) add(1, 0.4, 'mid');
    else if (month === 4) { add(1, 0.4, 'mid'); add(6, 0.38, 'mid'); add(10, 0.38, 'mid'); add(7, 0.3, 'special'); add(9, 0.22, 'gusa'); }
    else if (month === 6) add(4, 0.38, 'mid');
    else if (month === 9) { add(1, 0.38, 'mid'); add(4, 0.22, 'gusa'); }
    else if (month === 10) { add(1, 0.38, 'mid'); add(4, 0.38, 'mid'); }
    else if (month === 3) add(7, 0.3, 'special');
    else if (month === 7) { add(3, 0.3, 'special'); add(4, 0.3, 'special'); }
    return out;
  }

  /**
   * 공개패 위협 분석 — 위협도(threat)와 함께 땡·광땡·특수패가 완성될 확률을 나눠 준다.
   * 3장 조합 선택(땡잡이·암행어사)에서 어떤 특수패가 값어치 있는지 판단하는 데도 쓴다.
   */
  function publicRead(ctx) {
    const pub = ((ctx && ctx.oppCards) || []).filter((c) => c && c.month);
    const myLen = Math.max(2, (ctx && ctx.myCardCount) || 2);
    const unknown = Math.max(5, 20 - myLen - pub.length);
    const slots = (ctx && ctx.mode === 3) ? 2 : 1;      /* 공개된 한 장 말고 숨은 자리 */
    const seen = new Set(pub.map((c) => c.id).filter(Boolean));
    const mine = new Set(((ctx && ctx.myCardIds) || []));
    const pOf = (k) => clamp01((k * slots) / unknown);
    const res = { threat: 0, ttaeng: 0, gwang: 0, mid: 0, special: 0, gusa: 0, count: pub.length };
    let miss = 1;      /* 어떤 위협도 완성되지 않을 확률 */
    for (const c of pub) {
      const ps = partnersOf(c.month);
      const kinds = {};
      for (const p of ps) {
        /* 광땡은 그 달의 광(1·3·8 = H) 한 장만, 나머지는 월이 같으면 어느 카드든 붙는다.
           이미 공개됐거나 내 손에 있는 카드는 남은 후보에서 뺀다 */
        const cand = p.kind === 'gwang' ? [p.m + 'H'] : [p.m + 'H', p.m + 'T'];
        const ids = cand.filter((id) => !seen.has(id) && !mine.has(id));
        if (!ids.length) continue;
        if (!kinds[p.kind]) kinds[p.kind] = { ids: new Set(), w: p.w };
        ids.forEach((id) => kinds[p.kind].ids.add(id));
        kinds[p.kind].w = Math.max(kinds[p.kind].w, p.w);
      }
      for (const k of Object.keys(kinds)) {
        const g = kinds[k];
        const pr = clamp01(pOf(g.ids.size) * g.w);
        if (pr > (res[k] || 0)) res[k] = pr;
        miss *= 1 - pr;
      }
    }
    res.threat = clamp01(1 - miss);
    return res;
  }

  /** 상대가 공개한 카드로 읽는 위협도 — publicRead 를 실력만큼 반영한 값 */
  function publicThreat(ctx, skill) {
    return clamp01(publicRead(ctx).threat * (0.45 + (skill || 0) * 0.55));
  }

  const ACT_WEIGHT = { check: 0, call: 0.16, bing: 0.32, ddadang: 0.58, half: 0.64, max: 0.84, allin: 1 };
  /** 이번 라운드 상대들의 베팅 액션 강도 (체크 0 ~ 올인 1) */
  function pressureOf(ctx) {
    const acts = (ctx && ctx.oppActs) || [];
    if (!acts.length) return 0;
    let sum = 0;
    for (const k of acts) sum += ACT_WEIGHT[k] != null ? ACT_WEIGHT[k] : 0.2;
    return Math.min(1, sum / acts.length);
  }

  /* =========================================================
     상대 심리·베팅 패턴 읽기
     ---------------------------------------------------------
     ctx.oppStats = 상대별 세션 누적 액션 수 [{ acts, raises, calls, checks,
                    folds, allins, big }]. 비공개 패·금액은 쓰지 않고
     '얼마나 자주 크게 거는지 / 얼마나 자주 접는지'만 본다.
     표본이 적으면 신뢰도를 낮추고, 실력(skill)이 높을수록 더 정확히 읽는다.
     ========================================================= */
  function tendencyOf(ctx, skill) {
    const list = (ctx && ctx.oppStats) || [];
    let acts = 0, raises = 0, calls = 0, checks = 0, folds = 0, allins = 0, big = 0, n = 0;
    for (const s of list) {
      if (!s) continue;
      n++;
      acts += Number(s.acts) || 0;
      raises += Number(s.raises) || 0;
      calls += Number(s.calls) || 0;
      checks += Number(s.checks) || 0;
      folds += Number(s.folds) || 0;
      allins += Number(s.allins) || 0;
      big += Number(s.big) || 0;
    }
    const sk = clamp01(skill == null ? 0.5 : skill);
    const confidence = clamp01(acts / 10) * (0.35 + 0.65 * sk) * (n ? 1 : 0);
    const rate = (v) => (acts > 0 ? v / acts : 0);
    const raiseRate = acts ? rate(raises + allins) : 0.22;
    const foldRate = acts ? rate(folds) : 0.24;
    const aggr = acts ? (raises + allins * 1.35 + calls * 0.35 + checks * 0.05) / acts : 0.32;
    return {
      sample: acts, confidence, raiseRate, foldRate, aggr,
      bigRate: acts ? rate(big) : 0.1,
      loose: acts ? (calls + allins) / Math.max(1, calls + allins + folds) : 0.5,
    };
  }

  /** 특수패 보정 — 공개된 판 분위기(광·높은 월)와 맞을 때만 힘을 준다 */
  function specialBonus(p, ctx, skill) {
    const h = handFor(p);
    if (!h || !h.flag) return 0;
    const pub = (ctx && ctx.oppCards) || [];
    const gwangSeen = pub.filter((c) => c && c.gwang).length;
    const highSeen = pub.filter((c) => c && c.month >= 8).length;
    const k = 0.5 + (skill || 0) * 0.5;
    if (h.flag === 'amhaeng' && gwangSeen > 0) return 0.2 * k;
    if (h.flag === 'ttaengjabi' && (highSeen > 0 || pub.length >= 2)) return 0.1 * k;
    if (h.flag === 'gusa') return 0.04 * k;
    return 0;
  }

  /* ---- 레이팅 — 기본 쩐 20,000 = 1,000점 · 평균 쩐 2배마다 +300 · 내보낸 AI 1명당 +150 ---- */
  const RATING_BASE = 1000;
  const RATING_BASE_CHIPS = 20000;
  function ratingOf(avgChips, sentCount) {
    const avg = Number.isFinite(avgChips) && avgChips > 0 ? avgChips : RATING_BASE_CHIPS;
    const mult = Math.max(0.1, avg / RATING_BASE_CHIPS);
    const avgPart = Math.round((300 * Math.log(mult)) / Math.LN2);
    const sentPart = 150 * Math.max(0, Math.floor(sentCount || 0));
    return Math.max(100, RATING_BASE + avgPart + sentPart);
  }

  /* ---- 레이팅 기반 AI 난이도 매칭 ----
     같은 이름·얼굴이라도 내 레이팅 대역에 따라 실력(skill)·성향이 달라진다.
     낮은 레이팅 = 오판이 크고 무리한 콜이 섞이는 쉬운 상대,
     높은 레이팅 = 공개 카드 위협·팟 오즈·상대 베팅 압박을 정교하게 읽는 상대. */
  const AI_BANDS = [
    { key: 'easy', name: '초보', max: 950, skill: [0.22, 0.42], bluff: [0.20, 0.36], aggr: [0.28, 0.50], tight: [0.38, 0.56] },
    { key: 'normal', name: '보통', max: 1250, skill: [0.46, 0.64], bluff: [0.24, 0.44], aggr: [0.40, 0.66], tight: [0.44, 0.62] },
    { key: 'hard', name: '고수', max: 1800, skill: [0.68, 0.84], bluff: [0.28, 0.50], aggr: [0.52, 0.78], tight: [0.52, 0.70] },
    { key: 'pro', name: '타짜', max: Infinity, skill: [0.86, 0.97], bluff: [0.30, 0.56], aggr: [0.60, 0.88], tight: [0.56, 0.76] },
  ];

  function bandForRating(rating) {
    const r = Number.isFinite(rating) ? rating : RATING_BASE;
    for (const b of AI_BANDS) if (r < b.max) return b;
    return AI_BANDS[AI_BANDS.length - 1];
  }
  const bandNameForRating = (rating) => bandForRating(rating).name;

  /** 대역 안에서 t(0 = 가장 약함 … 1 = 가장 셈) 위치로 실력을 맞춘 프로필 사본.
      실력은 대역이 정하고, 성향(대범형·안전형·블러퍼·계산형·눈치형)은 캐릭터가 유지한다 */
  function aiForRating(base, rating, t) {
    const b = bandForRating(rating);
    const k = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0));
    const pick = (arr) => Math.round((arr[0] + (arr[1] - arr[0]) * k) * 1000) / 1000;
    const src = base || AI_POOL[0];
    const key = styleKeyOf(src);
    const st = AI_STYLES[key];
    const p = Object.assign({}, src);
    /* 보스·은둔 고수는 어느 레이팅 대역에서도 '최상위 실력'을 유지한다 */
    p.skill = src.grade ? src.skill : pick(b.skill);
    p.aggr = clamp01(pick(b.aggr) + ((src.aggr == null ? st.aggr : src.aggr) - st.aggr));
    p.bluff = clamp01(Math.max(0.02, pick(b.bluff) * ((src.bluff == null ? st.bluff : src.bluff) / st.bluff)));
    p.tight = clamp01(pick(b.tight) + ((src.tight == null ? st.tight : src.tight) - st.tight));
    p.band = b.key;
    p.bandName = b.name;
    p.styleKey = key;
    p.styleName = st.name;
    p.style = st.name;
    return p;
  }

  /** 화면 표기용 난이도 이름 — 레이팅으로 맞춘 AI는 대역 이름을 쓴다 */
  const aiLevelName = (prof) => (prof && prof.bandName) || aiTierName(aiTier(prof));

  /**
   * 기준 금액 언저리의 '자연스러운' 금액 — ±6~14% 편차 + 깔끔한 단위 반올림.
   * avoid 안의 금액(다른 참가자의 쩐 등)과 정확히 같은 숫자는 한 칸씩 밀어 피한다.
   * opts: { rnd, min, max, avoid }
   */
  function entryAmountNear(nominal, opts) {
    const o = opts || {};
    const rnd = typeof o.rnd === 'function' ? o.rnd : (typeof o.rnd === 'number' ? () => o.rnd : Math.random);
    const nv = Math.max(0, Number(nominal) || 0);
    if (!nv) return 0;
    const minV = Number.isFinite(o.min) ? o.min : 1;
    const maxV = Number.isFinite(o.max) ? o.max : Infinity;
    const avoid = (o.avoid || []).map(Number).filter((v) => Number.isFinite(v) && v > 0);
    const pct = 0.06 + rnd() * 0.08;                 /* 6~14% */
    const dir = rnd() < 0.5 ? 1 : -1;
    let v = nv * (1 + dir * pct);
    if (v > maxV) v = nv * (1 - pct);                /* 위로 갈 자리가 없으면 아래로 */
    if (v < minV) v = nv * (1 + pct);                /* 아래로 갈 자리가 없으면 위로 */
    v = Math.min(maxV, Math.max(minV, v));
    let out = cleanRound(v);
    if (out > maxV) out = Math.floor(maxV / cleanStep(maxV)) * cleanStep(maxV);
    if (out < minV) out = Math.ceil(minV / cleanStep(minV)) * cleanStep(minV);
    return avoidAmount(out, avoid, minV, maxV);
  }

  /** avoid 안의 금액과 겹치면 같은 단위로 한 칸씩 밀어 겹치지 않게 한다 */
  function avoidAmount(v, avoid, minV, maxV) {
    const step = cleanStep(v);
    const hit = (x) => avoid.some((a) => Math.abs(a - x) < 1);
    if (!hit(v)) return v;
    for (let k = 1; k <= 12; k++) {
      const up = v + step * k;
      if (up <= maxV && !hit(up)) return up;
    }
    for (let k = 1; k <= 12; k++) {
      const dn = v - step * k;
      if (dn >= minV && !hit(dn)) return dn;
    }
    return v;
  }

  /**
   * 파산한 AI 자리에 들어올 새 AI의 보유 쩐.
   * 판돈 인플레이션 방지 — 기본은 지금 테이블 생존자(나 포함) 기준
   *   · 생존자 3명 이상 : 3위와 꼴찌 사이(최하위권)
   *   · 생존자 2명      : 꼴찌(2위)의 6~14% 아래
   *   · 생존자 1명(나)  : 내 쩐의 60~80% 수준
   * 어느 경우에도 1·2위보다 많지 않고, 최소 참가비(1,000쩐)는 유지한다.
   * 기준 금액(3위·꼴찌 등)과 꼭 같은 숫자는 넣지 않는다 — ±6~14% 편차 +
   * 깔끔한 단위(100/1,000/...) 반올림으로 사람이 부른 듯한 금액을 만든다.
   * opts.shark  = true : 1~2위급 자금을 들고 들어오는 큰손 도전자.
   * opts.boss   = true : 테이블 1위를 넘는 압도적 자금(1.25~1.6배)의 보스.
   * opts.hermit = true : 꼴찌보다 적은 소액이지만 최상위 실력인 은둔 고수.
   */
  function aiEntryChips(prof, chipsList, opts) {
    const o = opts || {};
    const rnd = typeof o.rnd === 'number' ? () => o.rnd : Math.random;
    const MIN = 1000;
    const list = (chipsList || []).map(Number).filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => b - a);
    if (!list.length) return MIN;
    const n = list.length;
    const top = list[0];

    /* 보스 — 테이블 1위를 넘는 압도적 자금 */
    if (o.boss) {
      const mult = 1.25 + rnd() * 0.35;                       /* 1.25~1.60배 */
      let v = cleanRound(top * mult);
      if (v <= top) v = top + cleanStep(top);
      return avoidAmount(Math.max(MIN, v), list, MIN, Infinity);
    }
    /* 은둔 고수 — 꼴찌보다 적은 소액(꼴찌의 45~75%) */
    if (o.hermit) {
      const low = n > 1 ? list[n - 1] : Math.round(top * 0.6);
      const mult = 0.45 + rnd() * 0.3;
      let v = cleanRound(Math.max(MIN, low * mult));
      if (v >= low) v = Math.max(MIN, low - cleanStep(low));
      return avoidAmount(Math.max(MIN, v), list, MIN, Math.max(MIN, low - 1));
    }

    if (o.shark) {
      const second = n > 1 ? list[1] : Math.round(top * 0.72);
      const target = second + (top - second) * (0.55 + rnd() * 0.4);
      const v = Math.min(cleanRound(target), cleanRound(top * 1.05));
      return Math.max(MIN, v);
    }
    let hi;   // 넘지 않을 상한
    let lo;   // 밑돌지 않을 하한
    if (n >= 3) {
      hi = list[2];                 // 3위
      lo = list[n - 1];             // 꼴찌
    } else if (n === 2) {
      hi = list[1];                 // 꼴찌 = 2위
      lo = list[1];
    } else {
      hi = Math.max(MIN, Math.round(top * 0.8));
      lo = Math.max(MIN, Math.round(top * 0.6));
    }
    if (hi < lo) { const t = hi; hi = lo; lo = t; }
    const minWanted = Math.max(MIN, Number(o.min) || 0);
    /* 상한과 하한이 사실상 같은 좁은 밴드(2명 남음·3위=꼴찌)에서는
       똑같은 숫자를 피해 6~14% 낮은 금액으로 들어온다 */
    const narrow = (hi - lo) < Math.max(100, cleanStep(hi) * 3);
    let out;
    if (narrow) {
      const pct = 0.06 + rnd() * 0.08;
      out = cleanRound(lo * (1 - pct));
      if (out >= lo) out = Math.max(MIN, lo - cleanStep(lo));
    } else {
      /* 하한~상한 사이 기준점에서 ±6~14% — 상한(3위)은 넘지 않게 방향을 고른다 */
      const nominal = lo + (hi - lo) * rnd();
      const pct = 0.06 + rnd() * 0.08;
      const up = nominal * (1 + pct);
      const dn = nominal * (1 - pct);
      const preferUp = rnd() < 0.55;
      if (preferUp && up <= hi) out = up;
      else if (dn >= lo) out = dn;
      else if (up <= hi) out = up;
      else out = nominal;                        /* 밴드가 좁아 편차를 넣을 자리가 없을 때 */
      out = cleanRound(out);
      out = Math.min(hi, Math.max(lo, out));
      out = avoidAmount(out, list, Math.max(MIN, lo), hi);
    }
    /* 최소 참가비(기준의 두 배)는 챙기되 3위를 넘기지 않는다 */
    if (out < minWanted && hi >= minWanted) {
      out = entryAmountNear(Math.min(minWanted * 1.06, hi), {
        rnd, min: Math.min(minWanted, hi), max: hi, avoid: list.concat([minWanted]),
      });
    }
    out = Math.max(MIN, Math.min(out, hi));
    return avoidAmount(out, list, MIN, hi);
  }

  function pickRaiseKey(acts, s, prof, p, ctx) {
    const keys = ['bing', 'ddadang', 'half', 'max'].filter((k) => acts[k] && acts[k].enabled);
    if (!keys.length) return null;
    const style = styleKeyOf(prof);
    const aggr = prof.aggr == null ? 0.5 : prof.aggr;
    const pot = Math.max(1, ctx.pot || 0);
    const highest = Math.max(0, ctx.highestBet || 0);
    const frac = Math.max(0.05, Math.min(0.7, 0.06 + Math.max(0, s - 0.35) * 0.85 * (0.55 + aggr * 0.85)));
    let budget;
    if (style === 'bold') budget = Math.max(ctx.base * 2, p.chips * Math.min(0.85, frac * 1.9));
    else if (style === 'safe') budget = Math.max(ctx.base, Math.min(p.chips * 0.18, pot * 0.35));
    else if (style === 'calc') budget = Math.max(ctx.base, Math.min(p.chips * 0.6, pot * (0.35 + s * 0.5)));
    else if (style === 'read') budget = Math.max(ctx.base, Math.min(p.chips * 0.45, pot * (0.3 + s * 0.35) * (pressureOf(ctx) >= 0.5 ? 1.2 : 0.85)));
    else budget = Math.max(ctx.base, p.chips * frac);
    let pick = keys[0];
    for (const k of keys) if (acts[k].cost <= budget) pick = k;
    if (style === 'bold') {
      if (acts.max && acts.max.enabled && s > 0.7 && Math.random() < 0.5) pick = 'max';
      else if (acts.half && acts.half.enabled && s > 0.5 && Math.random() < 0.6) pick = 'half';
    } else if (style === 'safe') {
      if (acts.bing && acts.bing.enabled && Math.random() < 0.55) pick = 'bing';
      if (acts.max && acts.max.enabled && Math.random() < 0.06) pick = 'max';
    } else if (style === 'bluff') {
      if (acts.max && acts.max.enabled && Math.random() < 0.32) pick = 'max';
      else if (acts.half && acts.half.enabled && Math.random() < 0.35) pick = 'half';
    } else if (style === 'calc') {
      /* 팟 크기에 맞춘 사이즈 — 가장 가까운 금액 단계 */
      const want = highest + pot * (0.4 + s * 0.45);
      let bestK = keys[0];
      let bestD = Infinity;
      for (const k of keys) {
        const d = Math.abs(acts[k].level - want);
        if (d < bestD) { bestD = d; bestK = k; }
      }
      pick = bestK;
    } else if (s > 0.85 && acts.max && acts.max.enabled && Math.random() < 0.25) {
      pick = 'max';
    }
    return pick;
  }

  function aiChoose(p, ctx) {
    ctx = ctx || {};
    const acts = legalActions(p, ctx);
    const prof = p.prof || AI_POOL[0];
    const skey = styleKeyOf(prof);
    const st = AI_STYLES[skey];
    const skill = clamp01(prof.skill == null ? 0.5 : prof.skill);
    const rnd = Math.random;
    const opps = Math.max(1, ctx.liveOthers || 1);
    const mode = ctx.mode === 3 ? 3 : 2;
    const pot = Math.max(1, ctx.pot || 0);
    const base = Math.max(1, ctx.base || 1000);
    const toCall = Math.max(0, (ctx.highestBet || 0) - (p.roundCommitted || 0));
    const potOdds = toCall > 0 ? toCall / (pot + toCall) : 0;
    const headsUp = opps === 1;                        /* 1:1이면 상대 한 명의 성향에 집중 */
    const spr = p.chips / pot;                         /* 남은 쩐 / 판돈 — 숏스택 판단 */

    /* ① 상대 공개패 읽기 — 그 한 장으로 완성될 수 있는 최고 족보까지 */
    const read = publicRead(ctx);
    /* ② 내 승률 — 공개패를 아는 만큼 그 카드를 들고 있는 상대로 조건을 걸어 시뮬레이션
          (실력이 낮으면 공개 정보를 덜 믿는다 — 사람처럼) */
    const trust = clamp01(skill * (0.45 + 0.55 * skill));
    let eq = equityOf(p, mode, opps, mode === 3 ? 180 : 260, { known: ctx.oppKnown || [], trust });
    eq += (rnd() * 2 - 1) * 0.19 * (1 - skill) * st.eqNoise;   /* 실력만큼만 정확히 안다 */
    /* ③ 공개패를 못 읽은 만큼 남는 막연한 두려움 — 눈치형이 가장 민감 */
    const pressure = clamp01(pressureOf(ctx) * (skey === 'read' ? 1.25 : 1));
    const tend = tendencyOf(ctx, skill);
    const fear = clamp01(read.threat * st.threat) * (1 - trust) * 0.5;
    eq = clamp01(eq - fear * (1 - clamp01(eq)));
    /* ④ 특수패는 분위기가 맞을 때만 힘을 준다 */
    eq = clamp01(eq + specialBonus(p, ctx, skill) * (skey === 'read' ? 1.4 : skey === 'bold' ? 0.9 : 1));
    /* ⑤ 성향 편향 — 대범형은 자기 패를 크게, 안전형은 작게 본다 */
    eq = clamp01(eq + st.bias);

    /* ⑥ 상대 성향 읽기 — 자주 크게 거는 상대는 블러프로 보고, 조용한 상대의 큰 베팅은 믿는다.
          표본이 쌓일수록(confidence↑), 실력이 높을수록 이 읽기를 더 신뢰한다 */
    const overbettor = tend.confidence * clamp01((tend.aggr - 0.32) / 0.68);
    const nit = tend.confidence * clamp01((0.38 - tend.aggr) / 0.38);
    const stealer = tend.confidence * clamp01((tend.foldRate - 0.22) / 0.5);
    const bluffCatch = clamp01(overbettor * (0.5 + skill * 0.5) + (headsUp ? 0.05 : 0));
    const respect = clamp01(nit * (0.4 + skill * 0.6) * (0.35 + pressure * 0.65));

    const aggr = prof.aggr == null ? st.aggr : prof.aggr;
    const tight = prof.tight == null ? st.tight : prof.tight;
    const bluff = prof.bluff == null ? st.bluff : prof.bluff;
    const allinOK = !!(acts.allin && acts.allin.enabled);
    /* 성향별 블러프 빈도 */
    const bluffBet = bluff * (skey === 'bluff' ? 0.6 : skey === 'safe' ? 0.06 : 0.22);

    /* ⑦ 콜 금액이 보유 쩐보다 큰 경우 — 무조건 다이하지 않고 승산을 따져 올인한다 */
    if (toCall > 0 && p.chips <= toCall) {
      if (!allinOK) return 'die';
      const risk = p.chips / Math.max(1, pot + p.chips);
      const needEq = Math.max(0.16, Math.min(0.92,
        risk * (0.8 + tight * 0.45) - pressure * 0.1 * skill - bluffCatch * 0.05));
      const brave = skey === 'bold' ? 0.52 : skey === 'safe' ? 0.66 : 0.58;
      if (eq >= Math.max(brave, needEq)) return 'allin';                       /* 확실한 승산 */
      const yn = (skey === 'bold' ? 0.72 : 0.45 + aggr * 0.35) * (skey === 'safe' ? 0.55 : 1) * (1 + bluffCatch * 0.4);
      if (eq >= needEq && rnd() < yn) return 'allin';                          /* 팟 오즈가 맞으면 승부 */
      if (p.chips <= pot * 0.22 && eq >= (skey === 'safe' ? 0.34 : 0.26)) return 'allin'; /* 적은 돈으로 큰 판 */
      if (skill >= 0.72 && pressure >= 0.6 && eq >= 0.5 && p.chips <= pot * 0.75) return 'allin'; /* 센 베팅은 블러프로도 읽는다 */
      if (bluffCatch >= 0.3 && eq >= 0.3 && rnd() < 0.25 + bluffCatch * 0.45) return 'allin';
      if (rnd() < bluffBet * 0.7) return 'allin';
      return 'die';
    }

    /* 성향별 가치 베팅 기준 — 대범형은 얇게도 걸고, 안전형은 확실할 때만.
       1:1에서는 같은 패로도 조금 더 얇게 건다(상대가 따라올 확률이 높다) */
    const valueBet = eq >= 0.6 + (tight - 0.5) * 0.12 - st.valueAdj - (headsUp ? 0.02 : 0);
    const thinValue = eq >= 0.44 && rnd() < (0.2 + aggr * 0.25) * (skey === 'safe' ? 0.4 : 1) * (headsUp ? 1.15 : 1);

    /* 베팅이 없을 때 */
    if (toCall <= 0) {
      /* 유도 체크 — 자주 크게 거는 상대에게 센 패로 한 번 흘려보낸다(실력·표본만큼) */
      const induce = 0.14 + (headsUp ? 0.08 : 0) + overbettor * 0.26 * skill;
      if ((skey === 'read' || skey === 'calc' || skey === 'bold') && eq >= 0.85 && rnd() < induce) return 'check';
      if (allinOK && eq >= 0.9 && rnd() < (0.22 + aggr * 0.3 + (headsUp ? 0.08 : 0)) * (spr <= 1.6 ? 1.2 : 1)) return 'allin';
      if (valueBet || thinValue) {
        const k = pickRaiseKey(acts, eq, prof, p, ctx);
        if (k) return k;
      }
      /* 스틸 — 상대가 자주 접는 성향이면 약한 패로도 삥을 띄운다 (1:1에서 더) */
      const stealBet = bluffBet * (1 + stealer * 1.6) * (headsUp ? 1.25 : 0.9);
      if (acts.bing && acts.bing.enabled && rnd() < stealBet) return 'bing';
      if (allinOK && eq < 0.2 && rnd() < stealBet * 0.5) return 'allin';     /* 가끔 큰 블러프 */
      return 'check';
    }

    /* 콜 금액을 낼 수 있을 때 — 팟 오즈(potOdds)와 승률을 견준다 */
    let required = Math.max(0.02, Math.min(0.92,
      potOdds + 0.03 + (tight - 0.5) * 0.1 + pressure * 0.05 * (1 - skill * 0.5) - skill * 0.02 + st.reqAdj));
    required = Math.max(0.02, Math.min(0.94, required - bluffCatch * 0.07 + respect * 0.06));
    if (eq >= 0.88) {
      if (allinOK && (pressure >= 0.5 || spr <= 1.2 || rnd() < aggr * 0.45)) return 'allin';
      const k = pickRaiseKey(acts, eq, prof, p, ctx);
      if (k && rnd() < 0.62 + aggr * 0.3) return k;
      return 'call';
    }
    const raiseFreq = Math.max(0.05, Math.min(0.95, aggr * 0.55 + st.raiseAdj + (headsUp ? 0.05 : 0)));
    if (eq >= required + 0.12) {
      const k = pickRaiseKey(acts, eq, prof, p, ctx);
      if (k && rnd() < raiseFreq) return k;
      return 'call';
    }
    if (eq >= required) return 'call';
    /* 블러프 캐치 — 자주 크게 거는 상대이고 콜이 싸면, 승률이 조금 모자라도 받아 본다 */
    if (bluffCatch >= 0.25 && eq >= 0.24 && toCall <= p.chips * (0.1 + 0.12 * bluffCatch)
      && toCall <= pot * 0.6 && rnd() < 0.22 + bluffCatch * 0.55) return 'call';
    /* 숏스택 — 남은 쩐이 판돈에 비해 적으면 애매한 콜 대신 올인/다이로 결판 */
    if (spr <= 0.6) return (allinOK && eq >= 0.46 - aggr * 0.06) ? 'allin' : 'die';
    /* 대범형은 조금 모자라도 따라가고, 안전형은 애매하면 빨리 빠진다 */
    if (skey === 'bold' && eq >= required - 0.05 && rnd() < 0.45) return 'call';
    /* 실력이 낮은 AI는 팟 오즈를 놓치고 무리한 콜을 따라가기도 한다 */
    if (skill < 0.42 && toCall > 0 && rnd() < (0.42 - skill) * 0.9 * (skey === 'safe' ? 0.4 : 1) && toCall <= p.chips * 0.45) return 'call';
    if (toCall <= Math.max(base * 0.45, pot * 0.05) && rnd() < 0.45 + eq * 0.5) return 'call';
    if (rnd() < bluffBet * 1.8 && toCall <= p.chips * 0.12) {
      const k = pickRaiseKey(acts, skey === 'bluff' ? 0.62 : 0.5, prof, p, ctx);
      if (k) return k;
    }
    return 'die';
  }

  /** 3장 중 낼 두 장 고르기 — 공개된 상대 카드 분위기만 참고하고, 성향에 따라 고르는 법이 다르다 */
  /**
   * 3장 중 낼 두 장 고르기
   * ---------------------------------------------------------
   * 상대 공개패를 반영해 '조합마다 실제 승률'을 작게 시뮬레이션해서 고른다.
   * 땡잡이(1~9땡)·암행어사(13·18광땡)·구사(판 뒤집기)의 조건까지 계산에 들어간다.
   * 실력이 높을수록 시뮬레이션을 더 많이 돌리고 잡음이 적다.
   * 안전형은 계산 그대로, 블러퍼·대범형은 가끔 다른 조합을 섞는다.
   */
  function aiChooseCombo(p, ctx) {
    if (!p.cards || p.cards.length < 3) { p.sel = null; return; }
    ctx = ctx || {};
    const opts = comboOptions(p.cards);
    const prof = p.prof || AI_POOL[0];
    const skey = styleKeyOf(prof);
    const skill = clamp01(prof.skill == null ? 0.5 : prof.skill);
    const n = 36 + Math.round(skill * 44);
    const rated = opts.map((o) => {
      const r = comboWinRate(p, o, ctx, n);
      /* 실력이 낮으면 조합 판단에 흔들림이 있다 */
      return { o, r: r + (Math.random() * 2 - 1) * (1 - skill) * 0.14 };
    }).sort((a, b) => b.r - a.r);
    let best = rated[0].o;
    if (skey === 'bluff' && opts.length > 1 && Math.random() < 0.16) {
      best = opts[Math.floor(Math.random() * opts.length)];
    } else if (skey === 'bold' && rated.length > 1 && Math.random() < 0.1) {
      /* 대범형은 조합 선택에도 자신감 — 가끔 두 번째로 좋은 조합을 민다 */
      best = rated[1].o;
    }
    p.sel = best.ex;
  }

  /** 패 묶음에서 가장 센 두 장 조합 (상대 패 추정용) */
  function bestHandOfCards(cards) {
    if (!cards || cards.length < 2) return null;
    if (cards.length === 2) return evalPair(cards[0], cards[1]);
    let best = null;
    for (const o of comboOptions(cards)) if (!best || o.hand.baseValue > best.baseValue) best = o.hand;
    return best;
  }

  /**
   * 두 패의 승부 — 1 이김 · 0.5 동점 · 0 짐 · -1 구사 재경기
   * 쇼다운의 조건부 판정(암행어사·땡잡이·구사)을 그대로 따른다.
   */
  function duelOutcome(my, opp) {
    if (!my || !opp) return 0;
    if (my.flag === 'gusa') {
      const lim = my.gusaType === 'meong' ? 1790 : 1660;
      return opp.baseValue <= lim ? -1 : 0;
    }
    let mv = my.value;
    if (my.flag === 'amhaeng' && opp.kind === 'gwangttaeng' && opp.value < 2000) mv = 1920;
    if (my.flag === 'ttaengjabi' && opp.kind === 'ttaeng' && opp.month >= 1 && opp.month <= 9) mv = 1795;
    return mv > opp.value ? 1 : mv === opp.value ? 0.5 : 0;
  }

  /**
   * 3장 조합 하나의 승률 — 상대의 '공개된' 카드는 반영하고 나머지는 남은 덱에서 뽑는다.
   * 구사(판 뒤집기)는 무승부에 가깝게 평가한다.
   */
  function comboWinRate(p, opt, ctx, samples) {
    const mine = (p.cards || []).filter(Boolean);
    const pair = mine.filter((_, i) => i !== opt.ex);
    const myHand = pair.length >= 2 ? evalPair(pair[0], pair[1]) : null;
    if (!myHand) return 0;
    const known = ((ctx && ctx.oppKnown) || []).map((c) => (c && c.id ? c : null));
    const pubIds = known.filter(Boolean).map((c) => c.id);
    const deck = makeDeck().filter((c) => !mine.some((x) => x.id === c.id) && pubIds.indexOf(c.id) < 0);
    const m = ctx && ctx.mode === 3 ? 3 : 2;
    const n = Math.max(16, samples || 48);
    let score = 0;
    for (let s = 0; s < n; s++) {
      const d = shuffle(deck);
      let idx = 0;
      const kc = known[0] || null;
      let hand;
      if (kc) {
        hand = [kc];
        for (let k = 1; k < m; k++) if (idx < d.length) hand.push(d[idx++]);
      } else {
        if (idx + m > d.length) continue;
        hand = d.slice(idx, idx + m);
        idx += m;
      }
      const opp = bestHandOfCards(hand);
      const out = duelOutcome(myHand, opp);
      score += out < 0 ? 0.5 : out;
    }
    return score / n;
  }

  window.SD = {
    MAX_RAISES_PER_ROUND, AI_POOL, SHARK_POOL, AI_STYLES, AI_EXTRA_NAMES, aiTier, aiTierName,
    nextAiFor, nextSharkFor, aiEntryChips, styleKeyOf, styleNameOf,
    entryAmountNear, cleanRound, cleanStep, avoidAmount,
    BOSS_POOL, HERMIT_POOL, GRADE_INFO, SPECIAL_CHANCE, nextSpecialFor, specialAiFor, gradeNameOf,
    LADDER, TIER_LABEL, ACTION_LABELS,
    makeDeck, shuffle, evalPair, comboOptions, autoExclude, handFor,
    applyConditionals, gusaTrigger, strengthOf, rankPos, expectedTargets,
    computePots, computePayouts, baseStakeFor, legalActions,
    aiChoose, aiChooseCombo, strengthOfCards, round100,
    bestHandOfCards, duelOutcome, comboWinRate,
    bestBase, equityOf, publicThreat, publicRead, pressureOf, tendencyOf, ratingOf, RATING_BASE, RATING_BASE_CHIPS,
    AI_BANDS, bandForRating, bandNameForRating, aiForRating, aiLevelName,
  };
})();
