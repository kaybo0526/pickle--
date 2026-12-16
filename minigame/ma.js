'use strict';
/* =========================================================
   마이너스 경매 (Minus Auction) — 《더 지니어스》 시즌 1 규칙 엔진 + AI
   · 숫자 큐브 -3 ~ -35 (33장) 중 무작위 1장을 비공개로 제외하고 32장으로 시작
   · 시작 칩: 각자 9개
   · 매 경매 큐브 1장 공개 → 선부터 시계방향
       패스(내 칩 1개를 경매장에 올리고 넘김) 또는
       가져가기(현재 큐브 + 경매장에 쌓인 칩을 모두 가져옴)
     · 칩이 0개면 패스할 수 없다 — 무조건 가져가기
     · 큐브를 가져간 사람이 다음 경매의 선이 된다
   · 연속된 숫자(-12, -13, -14)는 0에 가장 가까운 한 장만 점수에 반영
     최종 점수 = (반영된 마이너스 합) + (남은 칩 × 1)
   · 제외된 큐브 1장은 끝까지 비공개 (결과에서 공개)
   ========================================================= */
(function (global) {
  const TILE_MIN = -3;
  const TILE_MAX = -35;
  const EXCLUDED = 1;           /* 시작할 때 비공개로 제외하는 큐브 1장 */
  const START_CHIPS = 9;
  const MIN_P = 3, MAX_P = 8;
  const TURN_MS = 25000;
  const RESOLVE_MS = 1150;

  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function buildDeck() {
    const out = [];
    for (let v = TILE_MIN; v >= TILE_MAX; v--) out.push(v);
    return shuffle(out);
  }

  /** 연속 숫자 상쇄 — 0에 가장 가까운(가장 큰) 한 장만 남긴다 */
  function settle(hand) {
    const sorted = (Array.isArray(hand) ? hand : []).slice().sort((a, b) => b - a);
    const counted = [];
    const canceled = [];
    let longest = 0;
    let i = 0;
    while (i < sorted.length) {
      let j = i;
      while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] - 1) j++;
      const run = j - i + 1;
      if (run > longest) longest = run;
      counted.push(sorted[i]);
      for (let k = i + 1; k <= j; k++) canceled.push(sorted[k]);
      i = j + 1;
    }
    const sum = counted.reduce((a, b) => a + b, 0);
    return { counted, canceled, sum, longest, tiles: sorted.slice() };
  }

  function scoreOf(hand, chips) { return settle(hand).sum + (Number(chips) || 0); }

  function chipsFor() { return START_CHIPS; }

  function createGame(seats, opts) {
    const o = opts || {};
    const list = (Array.isArray(seats) ? seats : []).slice(0, MAX_P);
    const deck = buildDeck();
    const hidden = [];
    for (let i = 0; i < EXCLUDED; i++) { if (deck.length) hidden.push(deck.pop()); }
    const chips = {};
    const hands = {};
    list.forEach((s) => { chips[s.seat] = START_CHIPS; hands[s.seat] = []; });
    const g = {
      phase: 'auction',            /* auction | resolve | over */
      round: 0,
      total: deck.length,
      taken: 0,
      order: list.map((s) => s.seat),
      names: {},
      chips, hands,
      deck,
      hidden,                      /* 시작할 때 비공개로 제외한 큐브 1장 */
      excluded: hidden.slice(),    /* 경매에서 빠진 큐브 (결과에서 공개) */
      tile: null,
      pot: 0,
      leadSeat: list[0] ? list[0].seat : 's1',
      turnSeat: list[0] ? list[0].seat : 's1',
      actUntil: 0,
      nextAt: 0,
      result: null,
      log: [],
      over: null,
      startedAt: Date.now(),
    };
    list.forEach((s) => { g.names[s.seat] = s.nick || s.seat; });
    nextRound(g, true);
    return g;
  }

  function seatIndex(g, seat) { return g.order.indexOf(seat); }
  function nextSeat(g, seat) {
    const i = seatIndex(g, seat);
    if (i < 0) return g.order[0];
    return g.order[(i + 1) % g.order.length];
  }

  function nextRound(g, force) {
    if (!g || g.over) return false;
    if (!force && g.phase === 'resolve' && g.nextAt && Date.now() < g.nextAt) return false;
    if (!g.deck.length) return finish(g);
    g.round += 1;
    g.tile = g.deck.pop();
    g.pot = 0;
    g.result = null;
    g.phase = 'auction';
    g.turnSeat = g.leadSeat;
    g.actUntil = Date.now() + TURN_MS;
    g.nextAt = 0;
    return true;
  }

  function actingSeat(g) {
    if (!g) return null;
    if (g.phase !== 'auction') return null;
    return g.turnSeat;
  }
  function canAct(g, seat) {
    return !!g && g.phase === 'auction' && g.turnSeat === seat;
  }

  function pass(g, seat) {
    if (!canAct(g, seat)) return { err: '지금은 내 차례가 아닙니다.' };
    const chips = g.chips[seat] | 0;
    if (chips <= 0) return { err: '칩이 없습니다 — 가져가기만 할 수 있습니다.' };
    g.chips[seat] = chips - 1;
    g.pot += 1;
    const entry = { round: g.round, seat, act: 'pass', chip: 1, pot: g.pot };
    g.log.push(entry);
    g.turnSeat = nextSeat(g, seat);
    g.actUntil = Date.now() + TURN_MS;
    return { ok: true, entry };
  }

  function take(g, seat) {
    if (!canAct(g, seat)) return { err: '지금은 내 차례가 아닙니다.' };
    const price = g.pot;
    const tile = g.tile;
    g.chips[seat] += price;
    g.hands[seat].push(tile);
    const st = settle(g.hands[seat]);
    const entry = {
      round: g.round, seat, act: 'take', chip: price, tile,
      hand: g.hands[seat].slice(),
      canceled: st.canceled.slice(), counted: st.counted.slice(), newCancel: 0,
    };
    const before = settle(g.hands[seat].slice(0, -1));
    entry.newCancel = Math.max(0, st.canceled.length - before.canceled.length);
    g.log.push(entry);
    g.pot = 0;
    g.tile = null;
    g.result = entry;
    g.taken += 1;
    /* 큐브를 가져간 사람이 다음 경매의 선이 된다 */
    g.leadSeat = seat;
    g.phase = 'resolve';
    g.nextAt = Date.now() + RESOLVE_MS;
    g.actUntil = 0;
    if (!g.deck.length) g.overPending = true;
    return { ok: true, entry };
  }

  function act(g, seat, a) {
    if (!a || !a.type) return { err: '알 수 없는 행동입니다.' };
    if (a.type === 'pass') return pass(g, seat);
    if (a.type === 'take') return take(g, seat);
    return { err: '알 수 없는 행동입니다.' };
  }

  function autoAction(g, seat) {
    if (!g) return null;
    if (!canAct(g, seat)) return null;
    if ((g.chips[seat] | 0) > 0) return { type: 'pass' };
    return { type: 'take' };
  }

  function finish(g) {
    if (!g || g.over) return false;
    g.phase = 'over';
    g.actUntil = 0;
    g.nextAt = 0;
    const rows = g.order.map((seat) => {
      const st = settle(g.hands[seat]);
      return {
        seat, nick: g.names[seat] || seat,
        chips: g.chips[seat] | 0,
        hand: g.hands[seat].slice(),
        counted: st.counted.slice(), canceled: st.canceled.slice(),
        sum: st.sum, tiles: st.tiles.length, longest: st.longest,
        score: st.sum + (g.chips[seat] | 0),
      };
    });
    rows.sort((a, b) => b.score - a.score);
    let rank = 0, prev = null;
    rows.forEach((r, i) => {
      if (prev == null || r.score !== prev) { rank = i + 1; prev = r.score; }
      r.rank = rank;
    });
    const excluded = (g.excluded || []).slice();
    g.excludedReveal = excluded;
    g.over = { ranking: rows, reason: 'rounds', excluded, hidden: (g.hidden || []).slice(), rounds: g.round };
    return true;
  }

  /* ---------------------------------------------------------
     AI
     --------------------------------------------------------- */
  function marginal(g, seat, tile) {
    const hand = g.hands[seat];
    const before = settle(hand).sum;
    const after = settle(hand.concat([tile])).sum;
    return after - before;
  }

  function aiAct(g, seat, level) {
    const lvl = level || 'normal';
    if (!canAct(g, seat)) return null;
    const chips = g.chips[seat] | 0;
    if (chips <= 0) return { type: 'take' };
    const tile = g.tile;
    const cost = -marginal(g, seat, tile);
    const gain = g.pot;
    const diff = cost - gain;
    const left = g.deck.length;
    const near = g.hands[seat].some((t) => Math.abs(t - tile) === 1);
    const rnd = Math.random();

    if (lvl === 'easy') {
      if (diff <= 2) return { type: 'take' };
      if (diff <= 9 && rnd < 0.32) return { type: 'take' };
      return { type: 'pass' };
    }
    if (lvl === 'hard') {
      if (left <= 2) return diff <= 5 ? { type: 'take' } : { type: 'pass' };
      if (near && diff <= 2) return { type: 'take' };
      if (diff <= 2) return { type: 'take' };
      if (chips <= 1 && diff <= 8) return { type: 'take' };
      if (diff <= 4 && rnd < 0.5) return { type: 'take' };
      return { type: 'pass' };
    }
    if (left <= 2 && diff <= 6) return { type: 'take' };
    if (near && diff <= 3) return { type: 'take' };
    if (diff <= 4) return { type: 'take' };
    if (chips <= 1 && diff <= 10) return { type: 'take' };
    if (diff <= 7 && rnd < 0.3) return { type: 'take' };
    return { type: 'pass' };
  }

  function publicView(g, opts) {
    if (!g) return null;
    const o = opts || {};
    const hands = {};
    g.order.forEach((s) => {
      const st = settle(g.hands[s]);
      hands[s] = {
        tiles: st.tiles, counted: st.counted, canceled: st.canceled,
        sum: st.sum, longest: st.longest, count: g.hands[s].length,
      };
    });
    return {
      phase: g.phase, round: g.round, total: g.total, taken: g.taken,
      tile: g.tile, pot: g.pot,
      chips: Object.assign({}, g.chips),
      hands,
      order: g.order.slice(),
      names: Object.assign({}, g.names),
      turnSeat: g.phase === 'auction' ? g.turnSeat : null,
      leadSeat: g.leadSeat,
      remain: g.actUntil ? Math.max(0, g.actUntil - Date.now()) : 0,
      nextIn: g.nextAt ? Math.max(0, g.nextAt - Date.now()) : 0,
      result: g.result ? {
        seat: g.result.seat, tile: g.result.tile, chip: g.result.chip,
        canceled: g.result.canceled, counted: g.result.counted, newCancel: g.result.newCancel,
      } : null,
      log: g.log.map((e) => ({ round: e.round, seat: e.seat, act: e.act, chip: e.chip, tile: e.tile, type: e.type, winner: e.winner, include: e.include, amount: e.amount })),
      over: g.over,
      excluded: g.phase === 'over' ? (g.over.excluded || []).slice() : null,
      remainTiles: g.deck.length,
      startedAt: g.startedAt,
    };
  }

  global.MA = {
    TILE_MIN, TILE_MAX, EXCLUDED, START_CHIPS, MIN_P, MAX_P, TURN_MS, RESOLVE_MS,
    chipsFor, buildDeck, settle, scoreOf, createGame, nextRound, actingSeat, canAct,
    pass, take, act, autoAction, finish, aiAct, marginal, publicView, nextSeat,
  };
})(typeof window !== 'undefined' ? window : globalThis);
