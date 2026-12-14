'use strict';
/* =========================================================
   마이너스 경매 2 (Minus Auction 2) — 규칙 엔진 + AI
   · 숫자 타일 -3 ~ -35 (33장) → 무작위 1장을 비공개로 빼고 32장으로 진행
   · 시작 칩: 3~5인 11개 · 6~8인 9개
   · 매 라운드 타일 1장 공개 → 선부터 시계방향으로
       패스(내 칩 1개를 경매장에 올리고 넘김) 또는
       낙찰(경매장에 쌓인 칩 전부 + 타일을 가져옴)
     · 칩이 0개면 패스할 수 없다 — 반드시 낙찰
   · 보유 타일 중 연속된 숫자(-12, -13, -14)는 0에 가장 가까운
     한 장(-12)만 점수에 반영되고 나머지는 상쇄된다
   · 최종 점수 = (반영된 마이너스 합) + (남은 칩 × 1)
     → 가장 높은(0에 가까운) 사람이 우승
   ========================================================= */
(function (global) {
  const TILE_MIN = -3;          /* 0에 가장 가까운 타일 */
  const TILE_MAX = -35;         /* 가장 큰 마이너스 */
  const EXCLUDE = 1;            /* 비공개로 빼는 타일 수 */
  const CHIPS_BY_P = { 3: 11, 4: 11, 5: 11, 6: 9, 7: 9, 8: 9 };
  const MIN_P = 3, MAX_P = 8;
  const TURN_MS = 25000;        /* 한 사람이 고민할 수 있는 시간 */
  const RESOLVE_MS = 1150;      /* 낙찰 연출 뒤 다음 경매까지 */

  function chipsFor(n) {
    const k = Math.max(MIN_P, Math.min(MAX_P, n | 0));
    return CHIPS_BY_P[k] || 9;
  }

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

  /* 연속 숫자 상쇄 — 0에 가장 가까운 한 장만 남긴다 */
  function settle(hand) {
    const sorted = (Array.isArray(hand) ? hand : []).slice().sort((a, b) => b - a); /* -3 → -35 */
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

  function scoreOf(hand, chips) {
    return settle(hand).sum + (Number(chips) || 0);
  }

  /**
   * 게임 생성
   * seats: [{seat:'s1', nick:'보준'}, ...] 시계방향 순서
   */
  function createGame(seats, opts) {
    const o = opts || {};
    const list = (Array.isArray(seats) ? seats : []).slice(0, MAX_P);
    const P = Math.max(MIN_P, list.length);
    const deck = buildDeck();
    const excluded = [];
    for (let i = 0; i < (o.exclude == null ? EXCLUDE : o.exclude); i++) {
      if (deck.length) excluded.push(deck.pop());
    }
    const chips = {};
    const hands = {};
    list.forEach((s) => { chips[s.seat] = chipsFor(P); hands[s.seat] = []; });
    const g = {
      phase: 'auction',            /* auction | resolve | over */
      round: 0,
      total: deck.length,
      order: list.map((s) => s.seat),
      names: {},
      chips, hands,
      deck, excluded,
      tile: null,
      pot: 0,
      leadSeat: list[0] ? list[0].seat : 's1',
      turnSeat: list[0] ? list[0].seat : 's1',
      actUntil: 0,
      nextAt: 0,
      result: null,                /* 방금 낙찰 결과 */
      log: [],
      over: null,
      passes: 0,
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

  /** 다음 경매 시작 (deck 에서 한 장) */
  function nextRound(g, force) {
    if (!g || g.over) return false;
    if (!force && g.phase === 'resolve' && g.nextAt && Date.now() < g.nextAt) return false;
    if (!g.deck.length) return finish(g);
    g.round += 1;
    g.tile = g.deck.pop();
    g.pot = 0;
    g.passes = 0;
    g.result = null;
    g.phase = 'auction';
    g.turnSeat = g.leadSeat;
    g.actUntil = Date.now() + TURN_MS;
    g.nextAt = 0;
    return true;
  }

  function actingSeat(g) {
    if (!g || g.phase !== 'auction') return null;
    return g.turnSeat;
  }

  function canAct(g, seat) {
    return !!g && g.phase === 'auction' && g.turnSeat === seat;
  }

  /** 패스 — 내 칩 1개를 경매장에 올린다 */
  function pass(g, seat) {
    if (!canAct(g, seat)) return { err: '지금은 내 차례가 아닙니다.' };
    if ((g.chips[seat] | 0) <= 0) return { err: '칩이 없습니다 — 낙찰만 할 수 있습니다.' };
    g.chips[seat] -= 1;
    g.pot += 1;
    g.passes += 1;
    const entry = { round: g.round, seat, act: 'pass', chip: 1, pot: g.pot };
    g.turnSeat = nextSeat(g, seat);
    g.actUntil = Date.now() + TURN_MS;
    return { ok: true, entry };
  }

  /** 낙찰 — 경매장 칩 전부 + 타일 */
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
      canceled: st.canceled.slice(), counted: st.counted.slice(),
      newCancel: 0,
    };
    /* 방금 상쇄가 새로 생겼는지 — 연출용 */
    const before = settle(g.hands[seat].slice(0, -1));
    entry.newCancel = Math.max(0, st.canceled.length - before.canceled.length);
    g.log.push(entry);
    g.pot = 0;
    g.tile = null;
    g.result = entry;
    g.phase = 'resolve';
    g.nextAt = Date.now() + RESOLVE_MS;
    g.actUntil = 0;
    g.leadSeat = nextSeat(g, seat);
    if (!g.deck.length) g.overPending = true;
    return { ok: true, entry };
  }

  function act(g, seat, a) {
    if (!a || !a.type) return { err: '알 수 없는 행동입니다.' };
    if (a.type === 'pass') return pass(g, seat);
    if (a.type === 'take') return take(g, seat);
    return { err: '알 수 없는 행동입니다.' };
  }

  /** 시간 초과 · 자리 비움 — 칩이 있으면 패스, 없으면 낙찰 */
  function autoAction(g, seat) {
    if (!canAct(g, seat)) return null;
    return (g.chips[seat] | 0) > 0 ? { type: 'pass' } : { type: 'take' };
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
    g.over = { ranking: rows, reason: 'rounds', excluded: g.excluded.slice(), rounds: g.round };
    return true;
  }

  /* ---------------------------------------------------------
     AI — 지금 낙찰할지, 패스할지
     --------------------------------------------------------- */
  function marginal(g, seat, tile) {
    const hand = g.hands[seat];
    const before = settle(hand).sum;
    const after = settle(hand.concat([tile])).sum;
    return after - before; /* 0 또는 음수 — 낙찰로 생기는 손실 */
  }

  function aiAct(g, seat, level) {
    const lvl = level || 'normal';
    if (!canAct(g, seat)) return null;
    const chips = g.chips[seat] | 0;
    if (chips <= 0) return { type: 'take' };
    const tile = g.tile;
    const cost = -marginal(g, seat, tile);   /* 이 타일을 가져갈 때 잃는 점수 */
    const gain = g.pot;                      /* 경매장에 쌓인 칩 */
    const value = gain - cost;
    const left = g.deck.length;              /* 남은 경매 수(지금 타일 제외) */
    const myHand = g.hands[seat];
    const near = myHand.some((t) => Math.abs(t - tile) === 1);
    const rnd = Math.random();

    if (lvl === 'easy') {
      if (value > 2 && rnd < 0.7) return { type: 'take' };
      if (value > 0 && rnd < 0.35) return { type: 'take' };
      return { type: 'pass' };
    }
    if (lvl === 'hard') {
      /* 칩을 오래 쥐는 것이 곧 점수 — 경매장이 커지고 손실이 작을 때만 낙찰 */
      const chipThin = chips <= 2;
      if (left <= 3 && value >= -2) return { type: 'take' };
      if (near && cost <= 1 && rnd < 0.75) return { type: 'take' };
      if (value >= 1) return { type: 'take' };
      if (chipThin && value >= -3) return { type: 'take' };
      if (cost >= 12 && rnd < 0.12) return { type: 'take' };
      return { type: 'pass' };
    }
    /* 보통 */
    if (left <= 2 && value >= -3) return { type: 'take' };
    if (near && cost <= 1) return { type: 'take' };
    if (value >= 2) return { type: 'take' };
    if (chips <= 1 && value >= -6) return { type: 'take' };
    if (value >= 0 && rnd < 0.45) return { type: 'take' };
    return { type: 'pass' };
  }

  /* ---------------------------------------------------------
     뷰
     --------------------------------------------------------- */
  function publicView(g, opts) {
    if (!g) return null;
    const o = opts || {};
    const hands = {};
    g.order.forEach((seat) => {
      const st = settle(g.hands[seat]);
      hands[seat] = {
        tiles: st.tiles,
        counted: st.counted,
        canceled: st.canceled,
        sum: st.sum,
        longest: st.longest,
        count: g.hands[seat].length,
      };
    });
    return {
      phase: g.phase, round: g.round, total: g.total,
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
      log: g.log.map((e) => ({ round: e.round, seat: e.seat, act: e.act, chip: e.chip, tile: e.tile })),
      over: g.over,
      excluded: g.phase === 'over' ? g.excluded.slice() : null,
      remainTiles: g.deck.length,
      startedAt: g.startedAt,
    };
  }

  global.MA = {
    TILE_MIN, TILE_MAX, EXCLUDE, CHIPS_BY_P, MIN_P, MAX_P, TURN_MS, RESOLVE_MS,
    chipsFor, buildDeck, settle, scoreOf, createGame, nextRound, actingSeat, canAct,
    pass, take, act, autoAction, finish, aiAct, marginal, publicView, nextSeat,
  };
})(typeof window !== 'undefined' ? window : globalThis);
