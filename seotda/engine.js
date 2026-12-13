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
     bank = 그 AI가 들고 들어오는 보유 쩐. 파산하면 위 등급 AI가 새로 들어온다. */
  const AI_POOL = [
    { name: '김사장', face: '🧔', style: '타이트', aggr: 0.32, bluff: 0.10, tight: 0.70, lv: 1, skill: 0.44, bank: 20000 },
    { name: '왕부자', face: '🕶️', style: '블러프', aggr: 0.80, bluff: 0.44, tight: 0.28, lv: 1, skill: 0.48, bank: 20000 },
    { name: '박노인', face: '👴', style: '노련', aggr: 0.55, bluff: 0.20, tight: 0.54, lv: 1, skill: 0.56, bank: 20000 },
    { name: '영수', face: '🧑', style: '호기심', aggr: 0.46, bluff: 0.30, tight: 0.40, lv: 1, skill: 0.40, bank: 20000 },
    { name: '서부장', face: '🕴️', style: '노련', aggr: 0.62, bluff: 0.26, tight: 0.58, lv: 2, skill: 0.68, bank: 60000 },
    { name: '백작', face: '🎩', style: '블러프', aggr: 0.86, bluff: 0.50, tight: 0.30, lv: 2, skill: 0.70, bank: 60000 },
    { name: '진수', face: '🧑‍💼', style: '호기심', aggr: 0.52, bluff: 0.34, tight: 0.44, lv: 2, skill: 0.64, bank: 60000 },
    { name: '대부', face: '👑', style: '냉혹', aggr: 0.74, bluff: 0.34, tight: 0.66, lv: 3, skill: 0.84, bank: 150000 },
    { name: '킬러', face: '😎', style: '냉혹', aggr: 0.88, bluff: 0.40, tight: 0.60, lv: 3, skill: 0.86, bank: 150000 },
    { name: '여사장', face: '💃', style: '노련', aggr: 0.66, bluff: 0.30, tight: 0.62, lv: 3, skill: 0.82, bank: 150000 },
  ];
  /* 풀을 다 쓴 뒤에도 더 센 상대가 필요할 때 쓰는 이름 */
  const AI_EXTRA_NAMES = ['회장', '명인', '타짜', '고수', '보스', '선생'];

  const aiTier = (prof) => Math.max(1, (prof && prof.lv) || 1);
  const aiTierName = (lv) => (lv >= 3 ? '최상위' : lv === 2 ? '상위' : '기본');

  /** 파산한 AI 자리에 들어올 상위 AI — 더 센 실력 + 더 많은 쩐, 이름은 겹치지 않는다 */
  function nextAiFor(prof, usedNames) {
    const lv = aiTier(prof);
    const used = new Set((usedNames || []).map((n) => String(n)));
    const cands = AI_POOL.filter((a) => aiTier(a) > lv && !used.has(a.name));
    if (cands.length) {
      cands.sort((a, b) => aiTier(a) - aiTier(b) || (b.skill || 0) - (a.skill || 0) || b.bank - a.bank);
      return cands[0];
    }
    const top = AI_POOL.reduce((m, a) => Math.max(m, aiTier(a)), 1);
    const from = Math.max(top, lv);
    const tier = from + 1;
    const base = AI_POOL.filter((a) => aiTier(a) === from)[0] || AI_POOL[AI_POOL.length - 1];
    let nm = AI_EXTRA_NAMES.find((n) => !used.has(n));
    if (!nm) nm = '고수' + tier;
    const k = tier - from;
    return {
      name: nm, face: '🐯', style: '냉혹',
      aggr: Math.min(0.95, base.aggr + 0.05 * k),
      bluff: Math.min(0.62, base.bluff + 0.03 * k),
      tight: Math.min(0.82, base.tight + 0.03 * k),
      lv: tier, skill: Math.min(0.97, (base.skill || 0.8) + 0.03 * k),
      bank: Math.round((base.bank * Math.pow(2, k)) / 100) * 100,
      gen: true,
    };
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
   */
  function equityOf(p, mode, opps, samples) {
    const mine = (p && p.cards ? p.cards : []).filter(Boolean);
    if (mine.length < 2) return 0.25;
    const m = mode === 3 ? 3 : 2;
    const deck = makeDeck().filter((c) => !mine.some((x) => x.id === c.id));
    const needSelf = Math.max(0, m - mine.length);
    const nOpp = Math.max(1, Math.min(3, opps || 1));
    const n = Math.max(40, Math.min(400, samples || 240));
    let score = 0;
    for (let s = 0; s < n; s++) {
      const d = shuffle(deck);
      let idx = 0;
      const myCards = mine.slice();
      for (let k = 0; k < needSelf; k++) if (idx < d.length) myCards.push(d[idx++]);
      const myV = bestBase(myCards);
      let other = -1;
      for (let o = 0; o < nOpp; o++) {
        if (idx + m > d.length) break;
        const v = bestBase(d.slice(idx, idx + m));
        idx += m;
        if (v > other) other = v;
      }
      if (myV > other) score += 1;
      else if (myV === other) score += 0.5;
    }
    return score / n;
  }

  /** 상대가 공개한 카드로 읽는 위협도 — 광(광땡·광 조합)과 높은 월(땡)을 본다 */
  function publicThreat(ctx, skill) {
    const pub = (ctx && ctx.oppCards) || [];
    let t = 0;
    for (const c of pub) {
      if (!c) continue;
      if (c.gwang) t += 0.5;
      else if (c.month >= 9) t += 0.22;
      else if (c.month >= 7) t += 0.1;
    }
    return Math.min(1, t * (0.45 + (skill || 0) * 0.55));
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

  /** 대역 안에서 t(0 = 가장 약함 … 1 = 가장 셈) 위치로 실력을 맞춘 프로필 사본 */
  function aiForRating(base, rating, t) {
    const b = bandForRating(rating);
    const k = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0));
    const pick = (arr) => Math.round((arr[0] + (arr[1] - arr[0]) * k) * 1000) / 1000;
    const p = Object.assign({}, base || AI_POOL[0]);
    p.skill = pick(b.skill);
    p.bluff = pick(b.bluff);
    p.aggr = pick(b.aggr);
    p.tight = pick(b.tight);
    p.band = b.key;
    p.bandName = b.name;
    return p;
  }

  /** 화면 표기용 난이도 이름 — 레이팅으로 맞춘 AI는 대역 이름을 쓴다 */
  const aiLevelName = (prof) => (prof && prof.bandName) || aiTierName(aiTier(prof));

  /**
   * 파산한 AI 자리에 들어올 새 AI의 보유 쩐.
   * 생존자(나 포함) 중 꼴등보다 많고 1등보다는 적게 — 상위 AI일수록 1등에 가깝게.
   * 간격이 없으면(생존자 1명·전원 동일) 그 값 자체로 보정해 1등 초과/꼴등 미달을 만들지 않는다.
   */
  function aiEntryChips(prof, chipsList) {
    const list = (chipsList || []).map(Number).filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
    if (!list.length) {
      const bank = (prof && prof.bank) || 20000;
      return Math.max(1000, Math.round(bank / 1000) * 1000);
    }
    const lo = list[0];
    const hi = list[list.length - 1];
    if (hi - lo < 2000) {
      const mid = Math.round((lo + hi) / 2 / 100) * 100;
      return Math.max(lo, Math.min(hi, mid));
    }
    const tier = Math.max(1, Math.min(3, aiTier(prof)));
    const ratio = 0.58 + tier * 0.05;              // 기본 0.63 ~ 상위 0.73
    const raw = Math.round((lo + (hi - lo) * ratio) / 1000) * 1000;
    return Math.max(lo + 1000, Math.min(hi - 1000, raw));
  }

  function pickRaiseKey(acts, s, prof, p, ctx) {
    const keys = ['bing', 'ddadang', 'half', 'max'].filter((k) => acts[k] && acts[k].enabled);
    if (!keys.length) return null;
    const frac = Math.max(0.05, Math.min(0.7, 0.06 + Math.max(0, s - 0.35) * 0.85 * (0.55 + prof.aggr * 0.85)));
    const budget = Math.max(ctx.base, p.chips * frac);
    let pick = keys[0];
    for (const k of keys) if (acts[k].cost <= budget) pick = k;
    if (s > 0.9 && acts.max && acts.max.enabled && Math.random() < 0.45) pick = 'max';
    return pick;
  }

  function aiChoose(p, ctx) {
    ctx = ctx || {};
    const acts = legalActions(p, ctx);
    const prof = p.prof || AI_POOL[0];
    const skill = clamp01(prof.skill == null ? 0.5 : prof.skill);
    const rnd = Math.random;
    const opps = Math.max(1, ctx.liveOthers || 1);
    const mode = ctx.mode === 3 ? 3 : 2;
    const pot = Math.max(1, ctx.pot || 0);
    const base = Math.max(1, ctx.base || 1000);
    const toCall = Math.max(0, (ctx.highestBet || 0) - (p.roundCommitted || 0));
    const potOdds = toCall > 0 ? toCall / (pot + toCall) : 0;

    /* ① 내 패의 실제 승률 — 내 카드 + 아직 안 나온 덱으로만 시뮬레이션 */
    const trueEq = equityOf(p, mode, opps, mode === 3 ? 200 : 300);
    /* ② 실력만큼만 정확히 안다 — 실력이 낮으면 크게 오판한다 */
    let eq = trueEq + (rnd() * 2 - 1) * 0.19 * (1 - skill);
    /* ③ 상대가 공개한 카드(광·높은 월)로 위협을 읽는다 */
    const threat = publicThreat(ctx, skill);
    const pressure = pressureOf(ctx);
    eq = clamp01(eq - threat * (1 - clamp01(eq)) * 0.4);
    /* ④ 특수패는 분위기가 맞을 때만 힘을 준다 */
    eq = clamp01(eq + specialBonus(p, ctx, skill));

    const aggr = prof.aggr == null ? 0.5 : prof.aggr;
    const tight = prof.tight == null ? 0.5 : prof.tight;
    const bluff = prof.bluff == null ? 0.2 : prof.bluff;
    const allinOK = !!(acts.allin && acts.allin.enabled);

    /* ⑤ 콜 금액이 보유 쩐보다 큰 경우 — 무조건 다이하지 않고 승산을 따져 올인한다 */
    if (toCall > 0 && p.chips <= toCall) {
      if (!allinOK) return 'die';
      const risk = p.chips / Math.max(1, pot + p.chips);
      const needEq = Math.max(0.16, Math.min(0.92, risk * (0.8 + tight * 0.45) - pressure * 0.1 * skill));
      if (eq >= Math.max(0.58, needEq)) return 'allin';                       /* 확실한 승산 */
      if (eq >= needEq && rnd() < 0.45 + aggr * 0.35) return 'allin';         /* 팟 오즈가 맞으면 승부 */
      if (p.chips <= pot * 0.22 && eq >= 0.26) return 'allin';                /* 적은 돈으로 큰 판 */
      if (skill >= 0.72 && pressure >= 0.6 && eq >= 0.5 && p.chips <= pot * 0.75) return 'allin'; /* 센 베팅은 블러프로도 읽는다 */
      if (rnd() < bluff * 0.22) return 'allin';
      return 'die';
    }

    const valueBet = eq >= 0.6 + (tight - 0.5) * 0.12;
    const thinValue = eq >= 0.44 && rnd() < 0.2 + aggr * 0.25;

    /* 베팅이 없을 때 */
    if (toCall <= 0) {
      if (allinOK && eq >= 0.9 && rnd() < 0.22 + aggr * 0.3) return 'allin';
      if (valueBet || thinValue) {
        const k = pickRaiseKey(acts, eq, prof, p, ctx);
        if (k) return k;
      }
      if (rnd() < bluff * 0.22 && acts.bing && acts.bing.enabled) return 'bing';
      if (allinOK && eq < 0.2 && rnd() < bluff * 0.12) return 'allin';        /* 가끔 큰 블러프 */
      return 'check';
    }

    /* 콜 금액을 낼 수 있을 때 — 팟 오즈(potOdds)와 승률을 견준다 */
    const required = Math.max(0.02, Math.min(0.92,
      potOdds + 0.03 + (tight - 0.5) * 0.1 + pressure * 0.05 * (1 - skill * 0.5) - skill * 0.02));
    if (eq >= 0.88) {
      if (allinOK && (pressure >= 0.5 || rnd() < aggr * 0.45)) return 'allin';
      const k = pickRaiseKey(acts, eq, prof, p, ctx);
      if (k && rnd() < 0.62 + aggr * 0.3) return k;
      return 'call';
    }
    if (eq >= required + 0.12) {
      const k = pickRaiseKey(acts, eq, prof, p, ctx);
      if (k && rnd() < aggr * 0.55) return k;
      return 'call';
    }
    if (eq >= required) return 'call';
    /* 실력이 낮은 AI는 팟 오즈를 놓치고 무리한 콜을 따라가기도 한다 */
    if (skill < 0.42 && toCall > 0 && rnd() < (0.42 - skill) * 0.9 && toCall <= p.chips * 0.45) return 'call';
    if (toCall <= Math.max(base * 0.45, pot * 0.05) && rnd() < 0.45 + eq * 0.5) return 'call';
    if (rnd() < bluff * 0.4 && toCall <= p.chips * 0.12) {
      const k = pickRaiseKey(acts, 0.5, prof, p, ctx);
      if (k) return k;
    }
    return 'die';
  }

  /** 3장 중 낼 두 장 고르기 — 공개된 상대 카드 분위기만 참고한다 */
  function aiChooseCombo(p, ctx) {
    if (!p.cards || p.cards.length < 3) { p.sel = null; return; }
    ctx = ctx || {};
    const opts = comboOptions(p.cards);
    const prof = p.prof || AI_POOL[0];
    const skill = clamp01(prof.skill == null ? 0.5 : prof.skill);
    let best = opts[0];
    for (const o of opts) if (o.hand.baseValue > best.hand.baseValue) best = o;
    const specials = opts.filter((o) => o.hand.flag === 'amhaeng' || o.hand.flag === 'ttaengjabi');
    if (specials.length) {
      const sp = specials[0];
      const read = publicThreat(ctx, skill) >= 0.18;   /* 상대 공개 카드에 광·높은 월이 있다 */
      if (sp.hand.flag === 'amhaeng' && read && skill >= 0.5) best = sp;
      else if (sp.hand.flag === 'ttaengjabi' && read && skill >= 0.6) best = sp;
      /* 실력이 낮을수록 조건부 특수패를 엉뚱하게 고르기도 한다 */
      else if (Math.random() < (prof.bluff == null ? 0.2 : prof.bluff) * 0.6 * (1 - skill * 0.45)) best = sp;
    }
    p.sel = best.ex;
  }

  window.SD = {
    MAX_RAISES_PER_ROUND, AI_POOL, AI_EXTRA_NAMES, aiTier, aiTierName, nextAiFor, aiEntryChips,
    LADDER, TIER_LABEL, ACTION_LABELS,
    makeDeck, shuffle, evalPair, comboOptions, autoExclude, handFor,
    applyConditionals, gusaTrigger, strengthOf, rankPos, expectedTargets,
    computePots, computePayouts, baseStakeFor, legalActions,
    aiChoose, aiChooseCombo, strengthOfCards, round100,
    bestBase, equityOf, publicThreat, pressureOf, ratingOf, RATING_BASE, RATING_BASE_CHIPS,
    AI_BANDS, bandForRating, bandNameForRating, aiForRating, aiLevelName,
  };
})();
