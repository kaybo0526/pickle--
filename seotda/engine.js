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
    if (lo === 1 && hi === 2) return mkHand('special', '알리', '1+2', 1660);
    if (lo === 1 && hi === 4) return mkHand('special', '독사', '1+4', 1655);
    if (lo === 1 && hi === 9) return mkHand('special', '구삐', '1+9', 1650);
    if (lo === 1 && hi === 10) return mkHand('special', '장삐', '1+10', 1645);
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

  /* ---- 족보 사다리 (비교 패널) ---- */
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

  /* ---- 팟 / 정산 ---- */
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
      const cont = list.filter((x) => pot.eligible.includes(x.p));
      if (!cont.length) continue;
      const best = Math.max(...cont.map((x) => x.h.value));
      const ws = cont.filter((x) => x.h.value === best);
      const share = Math.floor(pot.size / ws.length);
      const rem = pot.size - share * ws.length;
      ws.forEach((x, i) => {
        const amt = share + (i === 0 ? rem : 0);
        payout.set(x.p, (payout.get(x.p) || 0) + amt);
        winInfo.push({ pid: x.p.id, h: x.h, amt, tied: ws.length > 1 });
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

  /* ---- AI ---- */
  const AI_POOL = [
    { name: '김사장', face: '🧔', style: '타이트', aggr: 0.32, bluff: 0.10, tight: 0.70 },
    { name: '왕부자', face: '🕶️', style: '블러프', aggr: 0.80, bluff: 0.44, tight: 0.28 },
    { name: '박노인', face: '👴', style: '노련', aggr: 0.55, bluff: 0.20, tight: 0.54 },
    { name: '영수', face: '🧑', style: '호기심', aggr: 0.46, bluff: 0.30, tight: 0.40 },
  ];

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
    const acts = legalActions(p, ctx);
    const s = strengthOfCards(p);
    const prof = p.prof || AI_POOL[0];
    const opps = ctx.liveOthers;
    const pot = ctx.pot;
    const toCall = Math.max(0, ctx.highestBet - p.roundCommitted);
    const potOdds = toCall > 0 ? toCall / (pot + toCall) : 0;
    const need = 0.13 + potOdds * 0.85 + Math.max(0, opps - 1) * 0.085 + (prof.tight - 0.5) * 0.22;
    const adj = s * (ctx.gwangOut ? 0.94 : 1);
    const rnd = Math.random;

    if (toCall <= 0) {
      if (adj >= 0.52 && rnd() < 0.3 + prof.aggr * 0.6) {
        const k = pickRaiseKey(acts, adj, prof, p, ctx);
        if (k) return k;
      }
      if (rnd() < prof.bluff * 0.3) {
        const k = pickRaiseKey(acts, 0.5, prof, p, ctx);
        if (k) return k;
      }
      return 'check';
    }
    if (adj >= 0.84) {
      if (rnd() > 0.22) {
        const k = pickRaiseKey(acts, adj, prof, p, ctx);
        if (k && rnd() < 0.65 + prof.aggr * 0.3) return k;
      }
      return 'call';
    }
    if (adj >= need) {
      if (adj > need + 0.10 && rnd() < prof.aggr * 0.5) {
        const k = pickRaiseKey(acts, adj, prof, p, ctx);
        if (k) return k;
      }
      return 'call';
    }
    if (toCall <= Math.max(ctx.base * 0.5, pot * 0.04) && rnd() < 0.55 + adj * 0.4) return 'call';
    if (rnd() < prof.bluff * 0.55 && toCall <= p.chips * 0.1) {
      const k = pickRaiseKey(acts, 0.45, prof, p, ctx);
      if (k) return k;
    }
    return 'die';
  }

  function aiChooseCombo(p, gwangOut) {
    if (p.cards.length < 3) { p.sel = null; return; }
    const opts = comboOptions(p.cards);
    let best = opts[0];
    for (const o of opts) if (o.hand.baseValue > best.hand.baseValue) best = o;
    const specials = opts.filter((o) => o.hand.flag === 'amhaeng' || o.hand.flag === 'ttaengjabi');
    if (specials.length) {
      const sp = specials[0];
      if (sp.hand.flag === 'amhaeng' && gwangOut) best = sp;
      else if (Math.random() < (p.prof ? p.prof.bluff : 0.2) * 0.6) best = sp;
    }
    p.sel = best.ex;
  }

  window.SD = {
    MAX_RAISES_PER_ROUND, AI_POOL, LADDER, TIER_LABEL, ACTION_LABELS,
    makeDeck, shuffle, evalPair, comboOptions, autoExclude, handFor,
    applyConditionals, gusaTrigger, strengthOf, rankPos, expectedTargets,
    computePots, computePayouts, baseStakeFor, legalActions,
    aiChoose, aiChooseCombo, strengthOfCards, round100,
  };
})();
