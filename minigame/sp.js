'use strict';
/* =========================================================
   시드 포커 (Seed Poker) — 규칙 엔진 + AI  (원작 룰 반영)
   · 1~15 카드 · 시작 칩 15개 · 총 7라운드 · 3~8인
   · 라운드 시작: 각자 1~15 카드 1장씩 비공개 배분
     → 남은 더미 맨 위 1장을 첫 번째 시드 카드로 오픈
   · 결정(선부터 한 번씩)
     ① 카드 받기 — 덱에서 1장 받아 기존 카드와 비교해 1장 선택,
        선택하고 남은 카드는 테이블 위에 오픈(전체 공개)
     ② 시드 카드 추가 — 덱에서 1장을 시드에 추가(최대 3장,
        높은 3장만 남고 나머지는 버려진다)
   · 베팅: 전원 기본 베팅 1칩 → 선부터 승부 참가 / 포기
     · 가장 먼저 참가한 사람이 칩 개수를 정하고,
       뒤따르는 참가자는 같은 수의 칩을 베팅한다
   · 쇼다운: 마지막으로 베팅한 사람부터 카드를 한 장씩 오픈
     · 오픈된 카드 중 가장 낮은 숫자부터 가장 높은 시드의 지원
     · 손패 + 시드가 가장 높은 사람이 팟 획득
     · 동률이면 선 플레이어에 가까운 쪽 승리
     · 포기한 사람의 카드는 비공개 유지
   · 칩이 0이 되면 그 라운드는 빠지고, 피스 1개로 3칩을 충전해
     다음 라운드부터 다시 참가할 수 있다
   ========================================================= */
(function (global) {
  const DECK_MIN = 1, DECK_MAX = 15;
  const START_CHIPS = 15, ANTE = 1;
  const ROUNDS = 7, SEED_MAX = 3;
  const MIN_P = 3, MAX_P = 8;
  const TURN_MS = 22000;
  const RESOLVE_MS = 3200;
  const PIECE_CHIPS = 3;

  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function buildDeck() {
    const out = [];
    for (let v = DECK_MIN; v <= DECK_MAX; v++) out.push(v);
    return shuffle(out);
  }
  /** 지금 판에 깔려 있는 카드 — 덱이 떨어졌을 때 남은 카드만 다시 섞는다 */
  function cardsInPlay(g) {
    const used = [];
    Object.keys(g.hands || {}).forEach((s) => { if (g.hands[s] != null) used.push(g.hands[s]); });
    (g.seeds || []).forEach((c) => used.push(c));
    (g.opened || []).forEach((o) => used.push(o.card));
    (g.seedToss || []).forEach((c) => used.push(c));
    if (g.pending) { used.push(g.pending.card); used.push(g.pending.from); }
    return used;
  }
  function draw(g) {
    if (!g.deck.length) {
      /* 8인처럼 카드가 빨리 떨어질 때 — 다른 사람 손패·시드·버린 카드와 겹치지 않게 */
      const used = cardsInPlay(g);
      const rest = [];
      for (let v = DECK_MIN; v <= DECK_MAX; v++) if (used.indexOf(v) < 0) rest.push(v);
      g.deck = rest.length ? shuffle(rest) : buildDeck();
      g.shuffles = (g.shuffles | 0) + 1;
    }
    return g.deck.pop();
  }
  function nextSeat(g, seat) {
    const i = g.order.indexOf(seat);
    if (i < 0) return g.order[0];
    for (let k = 1; k <= g.order.length; k++) {
      const s = g.order[(i + k) % g.order.length];
      if ((g.stacks[s] | 0) > 0) return s;
    }
    return g.order[(i + 1) % g.order.length];
  }
  function eligible(g) { return g.order.filter((s) => (g.stacks[s] | 0) > 0); }
  /** 선 플레이어로부터의 거리 — 동률 판정에 쓴다 */
  function distFromLead(g, seat) {
    const li = g.order.indexOf(g.leadSeat);
    const si = g.order.indexOf(seat);
    if (li < 0 || si < 0) return 99;
    return (si - li + g.order.length) % g.order.length;
  }

  function createGame(seats, opts) {
    const o = opts || {};
    const list = (Array.isArray(seats) ? seats : []).slice(0, MAX_P);
    const stacks = {}, hands = {}, names = {};
    list.forEach((s) => { stacks[s.seat] = START_CHIPS; hands[s.seat] = null; names[s.seat] = s.nick || s.seat; });
    const g = {
      phase: 'decide',            /* decide | bet | showdown | over */
      round: 0,
      totalRounds: o.rounds || ROUNDS,
      order: list.map((s) => s.seat),
      names, stacks, hands,
      deck: [], shuffles: 0,
      seeds: [],                  /* 내림차순 */
      seedToss: [],               /* 시드 경쟁에서 버려진 카드 */
      opened: [],                 /* 카드 받기에서 테이블에 오픈된 카드 */
      decided: {},
      pending: null,              /* {seat, card, from} — 새 카드/기존 카드 선택 대기 */
      choices: {},                /* 좌석별 결정 기록 */
      leadSeat: list[0] ? list[0].seat : 's1',
      actor: null,
      actUntil: 0,
      bet: null,
      results: null,
      pot: 0,
      carry: 0,
      piece: {},                  /* 피스로 충전한 횟수 */
      sitOut: {},                 /* 칩 0으로 이번 라운드에 빠진 좌석 */
      log: [],
      over: null,
      startedAt: Date.now(),
    };
    startRound(g, true);
    return g;
  }

  function startRound(g, first) {
    if (!g || g.over) return false;
    if (!first) {
      if (g.round >= g.totalRounds) return finish(g);
      if (eligible(g).length <= 1) return finish(g);
    }
    g.round += 1;
    g.deck = buildDeck();
    g.seeds = [];
    g.seedToss = [];
    g.opened = [];
    g.decided = {};
    g.choices = {};
    g.pending = null;
    g.results = null;
    g.bet = null;
    g.sitOut = {};
    g.pot = g.carry | 0;
    g.carry = 0;
    /* 선 — 라운드마다 한 칸씩 이동, 칩이 없는 좌석은 건너뛴다 */
    let lead = g.order[(g.round - 1) % g.order.length];
    if ((g.stacks[lead] | 0) <= 0) lead = nextSeat(g, lead);
    g.leadSeat = lead;
    /* 각자 1장 배분 → 남은 더미 맨 위 1장을 첫 시드로 오픈 */
    g.order.forEach((seat) => {
      if ((g.stacks[seat] | 0) <= 0) { g.hands[seat] = null; g.sitOut[seat] = true; return; }
      g.hands[seat] = draw(g);
    });
    g.firstSeed = draw(g);
    g.seeds = [g.firstSeed];
    g.phase = 'decide';
    g.actor = lead;
    g.actUntil = Date.now() + TURN_MS;
    g.startedAt = Date.now();
    g.log.push({ round: g.round, type: 'round', lead, seed: g.firstSeed, seats: eligible(g).slice() });
    return true;
  }

  function canDecide(g, seat) {
    return !!g && g.phase === 'decide' && !g.pending && g.actor === seat && !g.decided[seat] && !g.sitOut[seat];
  }

  function addSeed(g, card) {
    if (g.seeds.length < SEED_MAX) {
      g.seeds.push(card);
      g.seeds.sort((a, b) => b - a);
      return { placed: true, tossed: null };
    }
    const min = g.seeds[g.seeds.length - 1];
    if (card > min) {
      const tossed = g.seeds.pop();
      g.seedToss.push(tossed);
      g.seeds.push(card);
      g.seeds.sort((a, b) => b - a);
      return { placed: true, tossed };
    }
    g.seedToss.push(card);
    return { placed: false, tossed: card };
  }

  function advanceDecide(g, seat) {
    g.decided[seat] = true;
    const left = g.order.filter((s) => !g.sitOut[s] && !g.decided[s]);
    if (!left.length) { startBet(g); return; }
    let nx = nextSeat(g, seat), guard = 0;
    while (guard++ < g.order.length && (g.decided[nx] || g.sitOut[nx])) nx = nextSeat(g, nx);
    g.actor = nx;
    g.actUntil = Date.now() + TURN_MS;
  }

  /** 결정 — ① 카드 받기 ② 시드 카드 추가 + 카드 선택(keep) */
  function decide(g, seat, d) {
    if (!g) return { err: '진행 중인 게임이 없습니다.' };
    if (g.phase !== 'decide') return { err: '지금은 카드를 결정하는 단계가 아닙니다.' };
    if (g.pending) {
      if (g.pending.seat !== seat) return { err: '다른 사람이 카드를 고르는 중입니다.' };
      const pick = d && (d.type === 'keep' || d.type === 'keepNew' || d.type === 'keepOld')
        ? d.type : (d && d.keep === 'old' ? 'keepOld' : d && d.keep === 'new' ? 'keepNew' : null);
      if (!pick) return { err: '남길 카드를 골라 주세요.' };
      const pend = g.pending;
      const keepNew = pick !== 'keepOld';
      const kept = keepNew ? pend.card : pend.from;
      const tossed = keepNew ? pend.from : pend.card;
      g.hands[seat] = kept;
      g.opened.push({ seat, card: tossed, round: g.round });
      g.choices[seat] = { type: 'draw', kept, tossed, round: g.round };
      g.log.push({ round: g.round, type: 'draw', seat, kept, tossed });
      g.pending = null;
      advanceDecide(g, seat);
      return { ok: true, kept, tossed };
    }
    if (!canDecide(g, seat)) return { err: '지금은 내 차례가 아닙니다.' };
    const type = d && d.type;
    if (type === 'seed') {
      const card = draw(g);
      const r = addSeed(g, card);
      g.choices[seat] = { type: 'seed', card, round: g.round };
      g.log.push({ round: g.round, type: 'seed', seat, card, placed: r.placed, tossed: r.tossed });
      advanceDecide(g, seat);
      return { ok: true, card, placed: r.placed, tossed: r.tossed, seeds: g.seeds.slice() };
    }
    if (type === 'draw') {
      const card = draw(g);
      g.pending = { seat, card, from: g.hands[seat] };
      return { ok: true, pending: true, card };
    }
    return { err: '알 수 없는 선택입니다.' };
  }

  /* ---------------------------------------------------------
     베팅 — 기본 1칩, 첫 참가자가 칩 수를 정한다
     --------------------------------------------------------- */
  function startBet(g) {
    g.phase = 'bet';
    g.pending = null;
    const bet = { stake: 0, joined: {}, folded: {}, acted: {}, paid: {}, setter: null, order: [] };
    g.order.forEach((s) => {
      bet.joined[s] = false; bet.folded[s] = false; bet.acted[s] = false; bet.paid[s] = 0;
      if (g.sitOut[s]) { bet.folded[s] = true; bet.acted[s] = true; return; }
      const pay = Math.min(ANTE, Math.max(0, g.stacks[s] | 0));
      g.stacks[s] = (g.stacks[s] | 0) - pay;
      bet.paid[s] = pay;
      g.pot += pay;
    });
    bet.order = g.order.filter((s) => !g.sitOut[s]);
    g.bet = bet;
    const first = bet.order.indexOf(g.leadSeat) >= 0 ? g.leadSeat : (bet.order[0] || null);
    bet.actor = first;
    g.actor = first;
    g.actUntil = first ? Date.now() + TURN_MS : 0;
    if (!first) { resolveBet(g); return; }
    /* 칩이 바닥나 참가할 수 없는 사람은 자동 포기 */
    bet.order.forEach((s) => {
      if ((g.stacks[s] | 0) < 1) { bet.folded[s] = true; }
    });
    if (bet.order.every((s) => bet.folded[s])) { g.phase = 'showdown'; showdown(g); }
  }

  function canBet(g, seat) {
    return !!g && g.phase === 'bet' && g.bet && g.actor === seat && !g.bet.folded[seat] && !g.bet.acted[seat];
  }

  function nextBettor(g, seat) {
    const list = g.bet.order;
    const i = list.indexOf(seat);
    for (let k = 1; k <= list.length; k++) {
      const s = list[(i + k) % list.length];
      if (!g.bet.acted[s] && !g.bet.folded[s]) return s;
    }
    return null;
  }

  function betAct(g, seat, a) {
    if (!canBet(g, seat)) return { err: '지금은 내 차례가 아닙니다.' };
    const b = g.bet;
    const type = a && a.type;
    const stack = g.stacks[seat] | 0;
    if (type === 'fold') {
      b.folded[seat] = true;
      b.acted[seat] = true;
      g.log.push({ round: g.round, type: 'fold', seat });
      afterBet(g, seat);
      return { ok: true };
    }
    if (type === 'join' || type === 'call' || type === 'bet') {
      if (b.stake === 0) {
        const want = Math.max(1, Math.round(Number(a && a.amount) || 1));
        if (want > stack) return { err: '칩이 모자랍니다.' };
        b.stake = want;
        b.setter = seat;
      }
      if (stack < b.stake) return { err: `칩이 모자랍니다 — ${b.stake}칩이 필요합니다.` };
      g.stacks[seat] = stack - b.stake;
      b.paid[seat] = (b.paid[seat] | 0) + b.stake;
      b.joined[seat] = true;
      b.acted[seat] = true;
      g.pot += b.stake;
      g.log.push({ round: g.round, type: 'join', seat, amount: b.stake, stake: b.stake });
      afterBet(g, seat);
      return { ok: true };
    }
    return { err: '알 수 없는 행동입니다.' };
  }

  function afterBet(g, seat) {
    const b = g.bet;
    const joined = b.order.filter((s) => b.joined[s]);
    const pending = b.order.filter((s) => !b.acted[s] && !b.folded[s]);
    if (joined.length === 0 && !pending.length) { resolveBet(g); return; }
    if (joined.length === 1 && !pending.length) { resolveBet(g); return; }
    if (!pending.length) { resolveBet(g); return; }
    const nx = nextBettor(g, seat);
    b.actor = nx;
    g.actor = nx;
    g.actUntil = nx ? Date.now() + TURN_MS : 0;
    if (!nx) resolveBet(g);
  }

  function autoBet(g, seat) {
    if (!canBet(g, seat)) return null;
    const b = g.bet;
    const stack = g.stacks[seat] | 0;
    if (b.stake === 0) {
      const amt = Math.max(1, Math.min(stack, Math.max(1, Math.min(3, Math.floor(stack / 4) || 1))));
      if (stack < 1) return { type: 'fold' };
      return { type: 'join', amount: amt };
    }
    if (stack >= b.stake) return { type: 'join' };
    return { type: 'fold' };
  }

  function resolveBet(g) {
    const b = g.bet;
    const joined = b.order.filter((s) => b.joined[s]);
    if (!joined.length) {
      /* 아무도 참가하지 않음 — 팟은 다음 라운드로 이월 */
      g.carry = (g.carry | 0) + g.pot;
      g.pot = 0;
      g.results = { round: g.round, rows: [], winner: null, pot: 0, void: true, seeds: g.seeds.slice(), opened: g.opened.slice(), revealOrder: [] };
      g.phase = 'showdown';
      g.actUntil = 0;
      g.nextAt = Date.now() + RESOLVE_MS;
      g.log.push({ round: g.round, type: 'showdown', winner: null, pot: 0, void: true, rows: [] });
      return g.results;
    }
    return showdown(g);
  }

  /* ---------------------------------------------------------
     쇼다운 — 마지막 베팅자부터 오픈, 낮은 손패부터 큰 시드
     --------------------------------------------------------- */
  function showdown(g) {
    if (!g || g.phase === 'showdown' || g.phase === 'over') return null;
    const b = g.bet || { joined: {}, order: g.order, folded: {} };
    const joined = (b.order || g.order).filter((s) => (b.joined ? b.joined[s] : true));
    /* 오픈 순서: 마지막으로 베팅한 사람부터 거꾸로 */
    const bettors = (b.order || g.order).filter((s) => b.joined && b.joined[s]);
    const revealOrder = bettors.slice().reverse();
    const seeds = g.seeds.slice().sort((a, b2) => b2 - a);
    const rows = joined.map((seat) => ({ seat, hand: g.hands[seat], seed: null, total: g.hands[seat] }));
    /* 시드 지원: 손패가 낮은 사람부터, 동률이면 선에 가까운 쪽 */
    rows.sort((x, y) => (x.hand - y.hand) || (distFromLead(g, x.seat) - distFromLead(g, y.seat)));
    rows.forEach((r, i) => {
      if (i < seeds.length) { r.seed = seeds[i]; r.total = r.hand + r.seed; }
    });
    let best = -Infinity;
    let winners = [];
    rows.forEach((r) => {
      if (r.total > best) { best = r.total; winners = [r.seat]; }
      else if (r.total === best) winners.push(r.seat);
    });
    /* 동률 → 선 플레이어에 가까운 쪽 */
    if (winners.length > 1) {
      winners.sort((a, b2) => distFromLead(g, a) - distFromLead(g, b2));
      winners = [winners[0]];
    }
    const pot = g.pot | 0;
    winners.forEach((s) => { g.stacks[s] = (g.stacks[s] | 0) + pot; });
    const folded = g.order.filter((s) => !joined.includes(s) && !g.sitOut[s]);
    g.results = {
      round: g.round, rows, winner: winners[0] || null, winners: winners.slice(),
      best, pot, seeds: seeds.slice(), void: false,
      opened: g.opened.slice(), revealOrder,
      folded, sitOut: Object.keys(g.sitOut).filter((s) => g.sitOut[s]),
      at: Date.now(),
    };
    g.phase = 'showdown';
    g.actUntil = 0;
    g.nextAt = Date.now() + RESOLVE_MS;
    g.log.push({
      round: g.round, type: 'showdown', winner: winners[0] || null, winners: winners.slice(), pot,
      rows: rows.map((r) => ({ seat: r.seat, hand: r.hand, seed: r.seed, total: r.total })),
    });
    return g.results;
  }

  function nextRound(g) {
    if (!g || g.phase !== 'showdown') return false;
    if (g.nextAt && Date.now() < g.nextAt) return false;
    if (g.round >= g.totalRounds) return finish(g);
    if (eligible(g).length <= 1) return finish(g);
    return startRound(g, false);
  }

  function finish(g) {
    if (!g || g.over) return false;
    g.phase = 'over';
    g.actUntil = 0;
    g.nextAt = 0;
    const rows = g.order.map((seat) => ({ seat, nick: g.names[seat], stack: g.stacks[seat] | 0, pieceUsed: g.piece[seat] | 0 }));
    rows.sort((a, b) => (b.stack - a.stack) || (g.order.indexOf(a.seat) - g.order.indexOf(b.seat)));
    let rank = 0, prev = null;
    rows.forEach((r, i) => {
      if (prev == null || r.stack !== prev) { rank = i + 1; prev = r.stack; }
      r.rank = rank;
    });
    g.over = { ranking: rows, rounds: g.round, reason: 'rounds' };
    return true;
  }

  /** 피스 1개 → 3칩 충전 (칩이 0일 때) */
  function pieceUp(g, seat) {
    if (!g || g.phase === 'over') return { err: '끝난 게임입니다.' };
    if (g.order.indexOf(seat) < 0) return { err: '참가자가 아닙니다.' };
    if ((g.stacks[seat] | 0) > 0) return { err: '칩이 남아 있어 필요하지 않습니다.' };
    g.stacks[seat] = (g.stacks[seat] | 0) + PIECE_CHIPS;
    g.piece[seat] = (g.piece[seat] | 0) + 1;
    g.log.push({ round: g.round, type: 'piece', seat, chips: PIECE_CHIPS });
    return { ok: true, chips: PIECE_CHIPS };
  }

  /* ---------------------------------------------------------
     AI
     --------------------------------------------------------- */
  /** 시드 매칭을 흉내 내 예상 총합을 구한다 */
  function estTotal(g, seat, hand) {
    const seeds = g.seeds.slice().sort((a, b) => b - a);
    const others = g.order.filter((s) => s !== seat && !g.sitOut[s]).map((s) => g.hands[s]).filter((v) => v != null);
    let lower = 0;
    others.forEach((h) => { if (h < hand) lower += 1; });
    const idx = Math.min(lower, seeds.length - 1);
    return hand + (idx >= 0 && lower < seeds.length ? seeds[idx] : 0);
  }

  function aiDecide(g, seat, level) {
    if (!canDecide(g, seat)) return null;
    const lvl = level || 'normal';
    const hand = g.hands[seat];
    const rnd = Math.random();
    if (lvl === 'easy') return rnd < 0.5 ? { type: 'seed' } : { type: 'draw' };
    /* 시드가 적으면 시드를 채우고, 손패가 낮으면 그대로 가는 편 */
    if (g.seeds.length < SEED_MAX) {
      if (lvl === 'hard') return hand <= 7 || rnd < 0.7 ? { type: 'seed' } : { type: 'draw' };
      return rnd < 0.6 ? { type: 'seed' } : { type: 'draw' };
    }
    if (hand >= 11) return { type: 'draw' };
    if (hand <= 4) return { type: 'seed' };
    return rnd < (lvl === 'hard' ? 0.55 : 0.5) ? { type: 'seed' } : { type: 'draw' };
  }

  function aiKeep(g, seat, level) {
    const p = g.pending;
    if (!p || p.seat !== seat) return null;
    const lvl = level || 'normal';
    const low = Math.min(p.card, p.from);
    if (lvl === 'easy') return Math.random() < 0.65 ? { type: 'keepNew' } : { type: 'keepOld' };
    /* 낮은 손패일수록 큰 시드를 받는다 — 대체로 낮은 쪽을 남긴다 */
    return low === p.card ? { type: 'keepNew' } : { type: 'keepOld' };
  }

  function aiBet(g, seat, level) {
    if (!canBet(g, seat)) return null;
    const lvl = level || 'normal';
    const b = g.bet;
    const stack = g.stacks[seat] | 0;
    const hand = g.hands[seat];
    const total = estTotal(g, seat, hand);
    const need = b.stake;
    if (lvl === 'easy') {
      if (need > 0 && stack < need) return { type: 'fold' };
      if (need === 0) return Math.random() < 0.75 ? { type: 'join', amount: 1 + Math.floor(Math.random() * 2) } : { type: 'fold' };
      return Math.random() < 0.75 ? { type: 'join' } : { type: 'fold' };
    }
    const strong = total >= 14, mid = total >= 10;
    if (need === 0) {
      if (!mid) return Math.random() < (lvl === 'hard' ? 0.25 : 0.4) ? { type: 'fold' } : { type: 'join', amount: 1 };
      const amt = Math.min(stack, strong ? (lvl === 'hard' ? 3 : 2) : 1);
      return { type: 'join', amount: Math.max(1, amt) };
    }
    if (stack < need) return { type: 'fold' };
    if (!mid && Math.random() < (lvl === 'hard' ? 0.65 : 0.45)) return { type: 'fold' };
    return { type: 'join' };
  }

  function aiAct(g, seat, level) {
    if (g.pending && g.pending.seat === seat) return aiKeep(g, seat, level);
    if (g.phase === 'decide') return aiDecide(g, seat, level);
    if (g.phase === 'bet') return aiBet(g, seat, level);
    return null;
  }

  /* ---------------------------------------------------------
     뷰
     --------------------------------------------------------- */
  function publicView(g) {
    if (!g) return null;
    const shown = g.phase === 'showdown' || g.phase === 'over';
    const hands = {};
    const reveal = {};
    g.order.forEach((seat) => {
      const row = g.results && (g.results.rows || []).find((r) => r.seat === seat);
      const isJoined = row != null;
      hands[seat] = shown && isJoined ? g.hands[seat] : null;
      reveal[seat] = !!(shown && isJoined);
    });
    return {
      phase: g.phase, round: g.round, totalRounds: g.totalRounds,
      seeds: g.seeds.slice(), seedToss: g.seedToss.slice(), opened: g.opened.slice(),
      firstSeed: g.firstSeed == null ? null : g.firstSeed,
      pot: g.pot | 0, carry: g.carry | 0,
      stacks: Object.assign({}, g.stacks),
      hands, reveal,
      order: g.order.slice(), names: Object.assign({}, g.names),
      leadSeat: g.leadSeat,
      sitOut: Object.keys(g.sitOut).filter((s) => g.sitOut[s]),
      piece: Object.assign({}, g.piece),
      actor: g.phase === 'decide' ? g.actor : (g.phase === 'bet' ? g.actor : null),
      decideActor: g.phase === 'decide' ? g.actor : null,
      betActor: g.phase === 'bet' ? g.actor : null,
      pendingSeat: g.pending ? g.pending.seat : null,
      decided: Object.assign({}, g.decided),
      choices: Object.assign({}, g.choices),
      bet: g.bet ? {
        stake: g.bet.stake, joined: Object.assign({}, g.bet.joined),
        folded: Object.assign({}, g.bet.folded), acted: Object.assign({}, g.bet.acted),
        paid: Object.assign({}, g.bet.paid), setter: g.bet.setter,
        order: (g.bet.order || []).slice(),
        joinedCount: (g.bet.order || []).filter((s) => g.bet.joined[s]).length,
      } : null,
      results: g.results ? {
        round: g.results.round, rows: (g.results.rows || []).map((r) => ({ seat: r.seat, hand: r.hand, seed: r.seed, total: r.total })),
        winner: g.results.winner, winners: (g.results.winners || []).slice(),
        best: g.results.best, pot: g.results.pot, void: !!g.results.void,
        seeds: (g.results.seeds || []).slice(), revealOrder: (g.results.revealOrder || []).slice(),
        opened: (g.results.opened || []).slice(), folded: (g.results.folded || []).slice(),
      } : null,
      log: g.log.map((e) => Object.assign({}, e)),
      over: g.over,
      deckLeft: g.deck.length,
      remain: g.actUntil ? Math.max(0, g.actUntil - Date.now()) : 0,
      nextIn: g.nextAt ? Math.max(0, g.nextAt - Date.now()) : 0,
      startedAt: g.startedAt,
    };
  }

  global.SP = {
    DECK_MIN, DECK_MAX, START_CHIPS, ANTE, ROUNDS, SEED_MAX, MIN_P, MAX_P, TURN_MS, RESOLVE_MS, PIECE_CHIPS,
    buildDeck, createGame, startRound, decide, canDecide, startBet, betAct, canBet, autoBet,
    showdown, nextRound, finish, pieceUp, aiAct, aiDecide, aiKeep, aiBet, publicView, nextSeat, estTotal,
  };
})(typeof window !== 'undefined' ? window : globalThis);
