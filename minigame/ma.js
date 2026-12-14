'use strict';
/* =========================================================
   마이너스 경매 2 (Minus Auction 2) — 규칙 엔진 + AI
   · 숫자 큐브 -3 ~ -35 (33장)
     게임 시작 전 무작위 2장을 히든 큐브로 빼둔다 → 31장 경매
   · 시작 칩: 각자 9개
   · 매 경매 큐브 1장 공개 → 선부터 시계방향
       패스(내 칩 1개를 경매장에 올리고 넘김) 또는
       낙찰(경매장 칩 전부 + 큐브를 가져옴)
     · 칩이 0개면 패스할 수 없다 — 피스 1개를 쓰면 낙찰을 거부할 수 있다
   · 연속된 숫자(-12, -13, -14)는 0에 가장 가까운 한 장만 점수에 반영
     최종 점수 = (반영된 마이너스 합) + (남은 칩 × 1)
   · 15번째 낙찰 뒤 두 번째 히든 큐브 경매(피스 입찰)
     → 최고가 1명만 숫자를 확인하고 경매에 포함/제외를 결정
   · 첫 히든 큐브는 끝까지 비공개 (결과에서 공개)
   ========================================================= */
(function (global) {
  const TILE_MIN = -3;
  const TILE_MAX = -35;
  const HIDDEN = 2;             /* 히든 큐브 2장 */
  const START_CHIPS = 9;
  const MIN_P = 3, MAX_P = 8;
  const TURN_MS = 25000;
  const RESOLVE_MS = 1150;
  const HC_AT = 15;             /* 15번째 낙찰 뒤 히든 큐브 경매 */
  const HC_BID_MS = 25000;
  const HC_DECIDE_MS = 25000;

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

  /** 연속 숫자 상쇄 — 0에 가장 가까운 한 장만 남긴다 */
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
    for (let i = 0; i < HIDDEN; i++) { if (deck.length) hidden.push(deck.pop()); }
    const chips = {};
    const hands = {};
    list.forEach((s) => { chips[s.seat] = START_CHIPS; hands[s.seat] = []; });
    const g = {
      phase: 'auction',            /* auction | resolve | hcbid | hcdecide | over */
      round: 0,
      total: deck.length,
      taken: 0,
      order: list.map((s) => s.seat),
      names: {},
      chips, hands,
      deck,
      hidden,                      /* [첫 히든, 두 번째 히든] */
      excluded: [],                /* 경매에서 빠진 큐브 (결과에서 공개) */
      tile: null,
      pot: 0,
      leadSeat: list[0] ? list[0].seat : 's1',
      turnSeat: list[0] ? list[0].seat : 's1',
      actUntil: 0,
      nextAt: 0,
      result: null,
      log: [],
      over: null,
      piece: {},                   /* 피스 사용 기록 */
      hc: { state: 'idle', bids: {}, submitted: {}, winner: null, tile: hidden[1] == null ? null : hidden[1], include: null, until: 0, amount: 0 },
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
  function distFromLead(g, seat) {
    const li = g.order.indexOf(g.leadSeat);
    const si = g.order.indexOf(seat);
    if (li < 0 || si < 0) return 99;
    return (si - li + g.order.length) % g.order.length;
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

  function pass(g, seat, usePiece) {
    if (!canAct(g, seat)) return { err: '지금은 내 차례가 아닙니다.' };
    const chips = g.chips[seat] | 0;
    if (chips <= 0) {
      if (!usePiece) return { err: '칩이 없습니다 — 낙찰만 할 수 있습니다. (피스 1개로 거부 가능)' };
      g.piece[seat] = (g.piece[seat] | 0) + 1;
      g.pot += 0;
      const entry = { round: g.round, seat, act: 'passPiece', chip: 0, pot: g.pot, piece: 1 };
      g.log.push(entry);
      g.turnSeat = nextSeat(g, seat);
      g.actUntil = Date.now() + TURN_MS;
      return { ok: true, entry };
    }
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
    g.leadSeat = nextSeat(g, seat);
    /* 15번째 낙찰 뒤 — 두 번째 히든 큐브 경매 */
    if (g.taken === HC_AT && g.hc.state === 'idle' && g.hc.tile != null) {
      g.hc.state = 'bid';
      g.hc.bids = {};
      g.hc.submitted = {};
      g.hc.until = Date.now() + HC_BID_MS;
      g.phase = 'hcbid';
      g.actUntil = g.hc.until;
      g.nextAt = 0;
      return { ok: true, entry, hc: true };
    }
    g.phase = 'resolve';
    g.nextAt = Date.now() + RESOLVE_MS;
    g.actUntil = 0;
    if (!g.deck.length) g.overPending = true;
    return { ok: true, entry };
  }

  /* ---------- 히든 큐브(피스) 경매 ---------- */
  function hcBid(g, seat, amount) {
    if (!g || g.phase !== 'hcbid') return { err: '지금은 히든 큐브 경매 시간이 아닙니다.' };
    if (g.order.indexOf(seat) < 0) return { err: '참가자가 아닙니다.' };
    if (g.hc.submitted[seat]) return { err: '이미 입찰했습니다.' };
    if (Date.now() > g.hc.until) return { err: '입찰 시간이 끝났습니다.' };
    const amt = Math.max(0, Math.min(99, Math.round(Number(amount) || 0)));
    g.hc.bids[seat] = amt;
    g.hc.submitted[seat] = true;
    const all = g.order.every((s) => g.hc.submitted[s]);
    if (all) closeHcBids(g);
    return { ok: true, amount: amt, all };
  }

  function closeHcBids(g) {
    if (!g || g.hc.state !== 'bid') return null;
    const bids = g.hc.bids;
    let best = 0;
    g.order.forEach((s) => { best = Math.max(best, bids[s] | 0); });
    if (best <= 0) {
      g.hc.state = 'done';
      g.hc.winner = null;
      g.hc.include = false;
      g.excluded.push(g.hc.tile);
      g.log.push({ round: g.round, type: 'hc', winner: null, bids: Object.assign({}, bids), include: false, tile: g.hc.tile });
      g.phase = 'resolve';
      g.nextAt = Date.now() + RESOLVE_MS;
      g.actUntil = 0;
      if (!g.deck.length) g.overPending = true;
      return { winner: null, bids };
    }
    const tops = g.order.filter((s) => (bids[s] | 0) === best)
      .sort((a, b) => distFromLead(g, a) - distFromLead(g, b));
    const winner = tops[0];
    g.hc.winner = winner;
    g.hc.amount = best;
    g.piece[winner] = (g.piece[winner] | 0) + best;
    g.hc.state = 'decide';
    g.phase = 'hcdecide';
    g.actUntil = Date.now() + HC_DECIDE_MS;
    g.nextAt = 0;
    g.log.push({ round: g.round, type: 'hcwin', winner, bids: Object.assign({}, bids), amount: best });
    return { winner, bids, amount: best };
  }

  function hcDecide(g, seat, include) {
    if (!g || g.phase !== 'hcdecide') return { err: '지금은 결정할 단계가 아닙니다.' };
    if (g.hc.winner !== seat) return { err: '낙찰자만 결정할 수 있습니다.' };
    const inc = include === true || include === 'include';
    g.hc.include = inc;
    g.hc.state = 'done';
    let at = -1;
    if (inc) {
      at = Math.floor(Math.random() * (g.deck.length + 1));
      g.deck.splice(at, 0, g.hc.tile);
      g.total = g.deck.length;
    } else {
      g.excluded.push(g.hc.tile);
    }
    g.log.push({ round: g.round, type: 'hc', winner: seat, include: inc, tile: g.hc.tile, at });
    g.phase = 'resolve';
    g.nextAt = Date.now() + RESOLVE_MS + 400;
    g.actUntil = 0;
    if (!g.deck.length) g.overPending = true;
    return { ok: true, include: inc, tile: g.hc.tile };
  }

  function act(g, seat, a) {
    if (!a || !a.type) return { err: '알 수 없는 행동입니다.' };
    if (g.phase === 'hcbid') {
      if (a.type === 'hcbid') return hcBid(g, seat, a.amount);
      return { err: '히든 큐브 입찰에 참여하세요.' };
    }
    if (g.phase === 'hcdecide') {
      if (a.type === 'hcdecide') return hcDecide(g, seat, a.include);
      return { err: '히든 큐브 포함 여부를 정해 주세요.' };
    }
    if (a.type === 'pass') return pass(g, seat, false);
    if (a.type === 'passPiece') return pass(g, seat, true);
    if (a.type === 'take') return take(g, seat);
    return { err: '알 수 없는 행동입니다.' };
  }

  function autoAction(g, seat) {
    if (!g) return null;
    if (g.phase === 'hcbid') return { type: 'hcbid', amount: 0 };
    if (g.phase === 'hcdecide') return { type: 'hcdecide', include: false };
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
        piece: g.piece[seat] | 0,
        score: st.sum + (g.chips[seat] | 0),
      };
    });
    rows.sort((a, b) => b.score - a.score);
    let rank = 0, prev = null;
    rows.forEach((r, i) => {
      if (prev == null || r.score !== prev) { rank = i + 1; prev = r.score; }
      r.rank = rank;
    });
    const excluded = g.excluded.slice();
    if (g.hc.tile != null && g.hc.state !== 'done') excluded.push(g.hc.tile);
    g.excludedReveal = excluded;
    g.over = { ranking: rows, reason: 'rounds', excluded, hidden: g.hidden.slice(), rounds: g.round };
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
    if (g.phase === 'hcbid') {
      const chips = g.chips[seat] | 0;
      if (lvl === 'easy') return { type: 'hcbid', amount: Math.random() < 0.4 ? 1 : 0 };
      const near = g.hc.tile != null && g.hc.tile >= -12;
      const want = near ? (lvl === 'hard' ? 2 : 1) : (lvl === 'hard' ? 3 : 2);
      const amt = Math.random() < (lvl === 'hard' ? 0.75 : 0.5) ? Math.min(want, 4) : 0;
      return { type: 'hcbid', amount: amt };
    }
    if (g.phase === 'hcdecide') {
      if (g.hc.winner !== seat) return null;
      const t = g.hc.tile;
      /* 아주 나쁜 큐브는 경매에 넣어 남에게 떠넘기고, 무난한 큐브는 빼둔다 */
      const include = t != null && t <= -14;
      return { type: 'hcdecide', include: lvl === 'easy' ? Math.random() < 0.5 : include };
    }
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
    const seat = o.seat || null;
    const hands = {};
    g.order.forEach((s) => {
      const st = settle(g.hands[s]);
      hands[s] = {
        tiles: st.tiles, counted: st.counted, canceled: st.canceled,
        sum: st.sum, longest: st.longest, count: g.hands[s].length,
      };
    });
    const hc = g.hc || {};
    const hcView = {
      state: hc.state, winner: hc.winner || null, until: hc.until || 0,
      remain: hc.until ? Math.max(0, hc.until - Date.now()) : 0,
      myBid: seat && hc.submitted && hc.submitted[seat] ? (hc.bids[seat] | 0) : null,
      submitted: Object.keys(hc.submitted || {}).length,
      votes: g.order.filter((s) => (hc.submitted || {})[s]).length,
      amount: hc.amount | 0,
      include: hc.include,
      bids: g.phase === 'over' || hc.state === 'done' || hc.state === 'decide' ? Object.assign({}, hc.bids || {}) : null,
      tile: seat && hc.winner === seat && (hc.state === 'decide') ? hc.tile : null,
      tileKnown: hc.state === 'done' ? hc.tile : null,
    };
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
      hiddenCount: HIDDEN,
      hc: hcView,
      piece: Object.assign({}, g.piece),
      remainTiles: g.deck.length,
      startedAt: g.startedAt,
    };
  }

  global.MA = {
    TILE_MIN, TILE_MAX, HIDDEN, START_CHIPS, MIN_P, MAX_P, TURN_MS, RESOLVE_MS, HC_AT,
    chipsFor, buildDeck, settle, scoreOf, createGame, nextRound, actingSeat, canAct,
    pass, take, act, autoAction, finish, aiAct, marginal, publicView, nextSeat,
    hcBid, hcDecide, closeHcBids,
  };
})(typeof window !== 'undefined' ? window : globalThis);
