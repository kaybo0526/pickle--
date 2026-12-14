'use strict';
/* =========================================================
   시드 포커 (Seed Poker) — 규칙 엔진 + AI
   · 1~15 카드 덱. 각자 비공개 손패 1장으로 시작
   · 선부터 한 번씩 ① 시드 깔기 ② 패 받기(손패 교체) 중 하나
     - 시드는 공유 슬롯 최대 3장, 항상 높은 순(내림차순) 정렬
     - 3장이 찬 뒤 새 카드가 최소 시드보다 크면 최소 시드가 버려지고
       새 카드가 들어가고, 최소 시드보다 낮거나 같으면 그대로 버려진다
   · 전원 결정 뒤 베팅(체크/베팅/콜/레이즈/올인/폴드)
   · 쇼다운: 남은 사람을 손패 오름차순(낮은 사람부터)으로 세우고
     시드를 내림차순(큰 시드부터)으로 한 장씩 매칭
     → 손패 + 시드 총합이 가장 높은 사람이 팟 획득
   · 시작 칩 30 · 매 라운드 앤티 1 · 5라운드(파산 시 조기 종료)
   ========================================================= */
(function (global) {
  const DECK_MIN = 1, DECK_MAX = 15;
  const START_CHIPS = 30, ANTE = 1;
  const ROUNDS = 5, SEED_SLOTS = 3, MAX_RAISES = 2;
  const MIN_P = 3, MAX_P = 6;
  const TURN_MS = 25000;
  const RESOLVE_MS = 1600;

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
  function drawFrom(g) {
    if (!g.deck.length) { g.deck = buildDeck(); g.shuffles = (g.shuffles | 0) + 1; }
    return g.deck.pop();
  }
  function otherAll(g, seat) { return g.order.filter((s) => s !== seat); }
  function nextSeat(g, seat) {
    const i = g.order.indexOf(seat);
    if (i < 0) return g.order[0];
    return g.order[(i + 1) % g.order.length];
  }

  function createGame(seats, opts) {
    const o = opts || {};
    const list = (Array.isArray(seats) ? seats : []).slice(0, MAX_P);
    const stacks = {}, hands = {}, names = {};
    list.forEach((s) => { stacks[s.seat] = START_CHIPS; hands[s.seat] = null; names[s.seat] = s.nick || s.seat; });
    const g = {
      phase: 'wait',              /* wait | decide | bet | showdown | over */
      round: 0,
      totalRounds: o.rounds || ROUNDS,
      order: list.map((s) => s.seat),
      names, stacks, hands,
      deck: [], shuffles: 0,
      seeds: [],                  /* 내림차순 */
      discarded: [],              /* 버려진 시드 */
      decided: {},
      discards: {},               /* 각자 버린 손패 */
      pot: 0, carry: 0,
      leadSeat: list[0] ? list[0].seat : 's1',
      actor: null,
      actUntil: 0,
      bet: null,
      results: null,              /* 쇼다운 결과 */
      lastDecisions: {},
      log: [],
      over: null,
      startedAt: Date.now(),
    };
    startRound(g, true);
    return g;
  }

  function active(g) { return g.order.filter((s) => (g.stacks[s] | 0) > 0); }

  function startRound(g, first) {
    if (!g || g.over) return false;
    if (!first) {
      /* 라운드 사이 — 파산자가 나오면 종료 */
      if (active(g).length <= 1 || g.round >= g.totalRounds) return finish(g);
    }
    g.round += 1;
    g.deck = buildDeck();
    g.seeds = [];
    g.discarded = [];
    g.decided = {};
    g.discards = {};
    g.results = null;
    g.lastDecisions = {};
    g.bet = null;
    g.phase = 'decide';
    g.carry = g.carry | 0;
    g.pot = g.carry;
    g.carry = 0;
    g.order.forEach((seat) => {
      const pay = Math.min(ANTE, Math.max(0, g.stacks[seat] | 0));
      g.stacks[seat] -= pay;
      g.pot += pay;
      g.hands[seat] = drawFrom(g);
      g.stacks[seat] = g.stacks[seat] | 0;
    });
    g.actor = g.leadSeat;
    g.actUntil = Date.now() + TURN_MS;
    g.startedAt = Date.now();
    return true;
  }

  function canDecide(g, seat) {
    return !!g && g.phase === 'decide' && g.actor === seat && !g.decided[seat];
  }

  /** 시드 깔기 / 패 받기 */
  function decide(g, seat, d) {
    if (!canDecide(g, seat)) return { err: '지금은 결정할 차례가 아닙니다.' };
    if (!d || !d.type) return { err: '알 수 없는 선택입니다.' };
    const card = drawFrom(g);
    const entry = { round: g.round, seat, type: d.type, card, at: Date.now() };
    if (d.type === 'seed') {
      let placed = false, threwMin = null, discarded = false;
      if (g.seeds.length < SEED_SLOTS) {
        g.seeds.push(card);
        g.seeds.sort((a, b) => b - a);
        placed = true;
      } else {
        const min = g.seeds[g.seeds.length - 1];
        if (card > min) {
          threwMin = g.seeds.pop();
          g.discarded.push(threwMin);
          g.seeds.push(card);
          g.seeds.sort((a, b) => b - a);
          placed = true;
        } else {
          discarded = true;
          g.discarded.push(card);
        }
      }
      entry.placed = placed;
      entry.threwMin = threwMin;
      entry.discarded = discarded;
      entry.seeds = g.seeds.slice();
      g.lastDecisions[seat] = entry;
    } else if (d.type === 'draw') {
      const old = g.hands[seat];
      g.hands[seat] = card;
      g.discards[seat] = (g.discards[seat] || []).concat([old]);
      entry.from = old;
      entry.card = card;
      g.lastDecisions[seat] = entry;
    } else {
      return { err: '알 수 없는 선택입니다.' };
    }
    g.decided[seat] = true;
    g.log.push(entry);
    /* 다음 결정자 */
    let nx = nextSeat(g, seat), guard = 0;
    while (g.decided[nx] && guard++ < g.order.length) nx = nextSeat(g, nx);
    if (Object.keys(g.decided).length >= g.order.length) startBet(g);
    else { g.actor = nx; g.actUntil = Date.now() + TURN_MS; }
    return { ok: true, entry };
  }

  /* ---------------------------------------------------------
     베팅
     --------------------------------------------------------- */
  function startBet(g) {
    g.phase = 'bet';
    g.bet = {
      level: 0, stakes: {}, acted: {}, folded: {}, allin: {},
      raises: 0, queue: [], actor: g.leadSeat, done: false,
    };
    g.order.forEach((s) => {
      g.bet.stakes[s] = 0; g.bet.acted[s] = false; g.bet.folded[s] = false; g.bet.allin[s] = false;
      /* 칩이 바닥난 사람은 이번 라운드 베팅에서 빠진다 */
      if ((g.stacks[s] | 0) <= 0) g.bet.folded[s] = true;
    });
    g.bet.queue = g.order.slice();
    let first = g.leadSeat;
    for (let i = 0; i < g.order.length; i++) {
      const s = g.order[(g.order.indexOf(g.leadSeat) + i) % g.order.length];
      if (!g.bet.folded[s]) { first = s; break; }
    }
    g.bet.actor = first;
    g.actor = first;
    g.actUntil = Date.now() + TURN_MS;
    /* 남은 사람이 한 명뿐이면 바로 쇼다운 */
    if (g.order.filter((s) => !g.bet.folded[s]).length <= 1) showdown(g);
  }

  function aliveBettors(g) {
    return g.order.filter((s) => !g.bet.folded[s] && !g.bet.allin[s]);
  }
  function matched(g) {
    return g.order.filter((s) => !g.bet.folded[s] && !g.bet.allin[s])
      .every((s) => g.bet.stakes[s] === g.bet.level);
  }
  function canBet(g, seat) {
    return !!g && g.phase === 'bet' && g.actor === seat && !g.bet.folded[seat] && !g.bet.allin[seat];
  }
  function payTo(g, seat, amount) {
    const pay = Math.max(0, Math.min(amount, g.stacks[seat] | 0));
    g.stacks[seat] -= pay;
    g.bet.stakes[seat] = (g.bet.stakes[seat] | 0) + pay;
    g.pot += pay;
    return pay;
  }
  function afterAction(g, seat) {
    g.bet.acted[seat] = true;
    const actives = g.order.filter((s) => !g.bet.folded[s]);
    if (actives.length <= 1) { showdown(g); return; }
    /* 아직 레벨을 맞추지 못한 사람이 있거나, 아직 한 번도 행동하지 않은 사람이 있으면 계속 */
    const pending = g.order.filter((s) => !g.bet.folded[s] && !g.bet.allin[s]
      && (!g.bet.acted[s] || g.bet.stakes[s] !== g.bet.level));
    if (!pending.length) { showdown(g); return; }
    let nx = nextSeat(g, seat), guard = 0;
    while (guard++ < g.order.length && !pending.includes(nx)) nx = nextSeat(g, nx);
    g.bet.actor = nx;
    g.actor = nx;
    g.actUntil = Date.now() + TURN_MS;
  }
  function betAct(g, seat, a) {
    if (!canBet(g, seat)) return { err: '지금은 내 차례가 아닙니다.' };
    const b = g.bet;
    const stack = g.stacks[seat] | 0;
    const need = Math.max(0, b.level - (b.stakes[seat] | 0));
    const act = a && a.type;
    if (act === 'fold') {
      b.folded[seat] = true;
      g.log.push({ round: g.round, seat, type: 'fold' });
      afterAction(g, seat);
      return { ok: true };
    }
    if (act === 'check') {
      if (b.level > 0) return { err: '베팅이 있습니다 — 콜·레이즈·폴드 중에 고르세요.' };
      g.log.push({ round: g.round, seat, type: 'check' });
      afterAction(g, seat);
      return { ok: true };
    }
    if (act === 'call') {
      payTo(g, seat, need);
      if ((g.stacks[seat] | 0) === 0) b.allin[seat] = true;
      g.log.push({ round: g.round, seat, type: 'call', amount: need });
      afterAction(g, seat);
      return { ok: true };
    }
    if (act === 'bet' || act === 'raise') {
      const want = Math.max(1, Math.round(Number(a.amount) || 0));
      const room = (b.raises < MAX_RAISES) && (act === 'raise' ? true : b.level === 0);
      if (!room) return { err: act === 'raise' ? '레이즈는 두 번까지입니다.' : '이미 베팅이 있습니다 — 콜·레이즈로 응수하세요.' };
      const target = act === 'raise' ? b.level + want : want;
      const pay = payTo(g, seat, Math.max(0, target - (b.stakes[seat] | 0)));
      if (!pay) return { err: '칩이 부족합니다.' };
      if (b.stakes[seat] > b.level) b.level = b.stakes[seat];
      if ((g.stacks[seat] | 0) === 0) b.allin[seat] = true;
      b.raises += 1;
      /* 새 베팅 — 다른 사람은 다시 응수해야 한다 */
      g.order.forEach((s) => { if (s !== seat && !b.folded[s] && !b.allin[s]) b.acted[s] = false; });
      g.log.push({ round: g.round, seat, type: act === 'raise' ? 'raise' : 'bet', amount: pay, level: b.level });
      afterAction(g, seat);
      return { ok: true };
    }
    if (act === 'allin') {
      if (!stack) return { err: '남은 칩이 없습니다.' };
      const pay = payTo(g, seat, stack);
      b.allin[seat] = true;
      if (b.stakes[seat] > b.level) b.level = b.stakes[seat];
      g.order.forEach((s) => { if (s !== seat && !b.folded[s] && !b.allin[s]) b.acted[s] = false; });
      g.log.push({ round: g.round, seat, type: 'allin', amount: pay, level: b.level });
      afterAction(g, seat);
      return { ok: true };
    }
    return { err: '알 수 없는 행동입니다.' };
  }

  function autoBet(g, seat) {
    if (!canBet(g, seat)) return null;
    const need = Math.max(0, g.bet.level - (g.bet.stakes[seat] | 0));
    if (need === 0) return { type: 'check' };
    if (need <= (g.stacks[seat] | 0) && need <= 3) return { type: 'call' };
    return { type: 'fold' };
  }

  /* ---------------------------------------------------------
     쇼다운 — 손패 오름차순 × 시드 내림차순 매칭
     --------------------------------------------------------- */
  function showdown(g) {
    if (!g || g.phase === 'showdown' || g.phase === 'over') return null;
    const survivors = g.order.filter((s) => !g.bet || !g.bet.folded[s]);
    const rows = survivors.map((seat) => ({ seat, hand: g.hands[seat], seed: null, total: g.hands[seat] }));
    rows.sort((a, b) => (a.hand - b.hand) || (g.order.indexOf(a.seat) - g.order.indexOf(b.seat)));
    const seeds = g.seeds.slice().sort((a, b) => b - a);
    rows.forEach((r, i) => {
      if (i < seeds.length) { r.seed = seeds[i]; r.total = r.hand + r.seed; }
    });
    const best = Math.max.apply(null, rows.map((r) => r.total));
    const winners = rows.filter((r) => r.total === best).map((r) => r.seat);
    const pot = g.pot;
    const share = Math.floor(pot / winners.length);
    let rest = pot - share * winners.length;
    winners.forEach((s) => {
      let add = share;
      if (rest > 0) { add += 1; rest -= 1; }
      g.stacks[s] = (g.stacks[s] | 0) + add;
    });
    const folded = g.order.filter((s) => !survivors.includes(s));
    g.results = {
      rows, winners, pot, share, folded, seeds: seeds.slice(),
      best, split: winners.length > 1,
      at: Date.now(),
    };
    g.phase = 'showdown';
    g.actUntil = 0;
    g.nextAt = Date.now() + RESOLVE_MS;
    g.log.push({ round: g.round, type: 'showdown', winners, pot, rows: rows.map((r) => ({ seat: r.seat, hand: r.hand, seed: r.seed, total: r.total })) });
    g.lastLead = winners[0];
    return g.results;
  }

  function nextRound(g) {
    if (!g || g.phase !== 'showdown') return false;
    if (g.nextAt && Date.now() < g.nextAt) return false;
    g.leadSeat = g.lastLead ? nextSeat(g, g.lastLead) : g.leadSeat;
    if (g.round >= g.totalRounds) return finish(g);
    if (active(g).length <= 1) return finish(g);
    return startRound(g, false);
  }

  function finish(g) {
    if (!g || g.over) return false;
    g.phase = 'over';
    g.actUntil = 0;
    g.nextAt = 0;
    const rows = g.order.map((seat) => ({ seat, nick: g.names[seat], stack: g.stacks[seat] | 0 }));
    rows.sort((a, b) => b.stack - a.stack);
    let rank = 0, prev = null;
    rows.forEach((r, i) => {
      if (prev == null || r.stack !== prev) { rank = i + 1; prev = r.stack; }
      r.rank = rank;
    });
    g.over = { ranking: rows, rounds: g.round, reason: 'rounds' };
    return true;
  }

  /* ---------------------------------------------------------
     AI
     --------------------------------------------------------- */
  function aiDecide(g, seat, level) {
    if (!canDecide(g, seat)) return null;
    const lvl = level || 'normal';
    const hand = g.hands[seat];
    const rnd = Math.random();
    if (lvl === 'easy') {
      if (rnd < 0.5) return { type: 'seed' };
      return { type: 'draw' };
    }
    /* 낮은 손패일수록 시드를 까는 게 이득(시드는 낮은 손패부터 매칭) */
    const low = 5, high = 9;
    if (lvl === 'hard') {
      if (g.seeds.length < SEED_SLOTS) {
        if (hand <= 6) return { type: 'seed' };
        if (hand >= 9) return { type: 'draw' };
        return rnd < 0.6 ? { type: 'seed' } : { type: 'draw' };
      }
      if (hand <= 4) return { type: 'seed' };
      if (hand >= 11) return { type: 'draw' };
      return rnd < 0.45 ? { type: 'seed' } : { type: 'draw' };
    }
    if (hand <= low) return { type: 'seed' };
    if (hand >= high) return { type: 'draw' };
    return rnd < 0.55 ? { type: 'seed' } : { type: 'draw' };
  }

  /** 예상 총합 — 손패 순위를 가정해 시드 매칭을 흉내낸다 */
  function estimateTotal(g, seat, level) {
    const hand = g.hands[seat];
    const seeds = g.seeds.slice().sort((a, b) => b - a);
    const others = otherAll(g, seat).filter((s) => !(g.bet && g.bet.folded[s]));
    /* 다른 손패는 1~15 균등이라 가정 */
    const lower = others.filter(() => Math.random() * 15 < hand - 1).length;
    const idx = Math.min(lower, seeds.length - 1);
    return hand + (idx >= 0 && lower < seeds.length ? seeds[idx] : 0);
  }

  function aiBet(g, seat, level) {
    if (!canBet(g, seat)) return null;
    const lvl = level || 'normal';
    const need = Math.max(0, g.bet.level - (g.bet.stakes[seat] | 0));
    const stack = g.stacks[seat] | 0;
    if (lvl === 'easy') {
      if (need > 0 && Math.random() < 0.25) return { type: 'fold' };
      if (need === 0 && Math.random() < 0.35 && stack > 2) return { type: 'bet', amount: 1 + Math.floor(Math.random() * 2) };
      return need > 0 ? { type: 'call' } : { type: 'check' };
    }
    const total = estimateTotal(g, seat);
    const strong = total >= 14;
    const mid = total >= 9;
    if (need > 0) {
      if (!mid && Math.random() < (lvl === 'hard' ? 0.7 : 0.45)) return { type: 'fold' };
      if (strong && g.bet.raises < MAX_RAISES && need <= 3 && Math.random() < 0.4) {
        return { type: 'raise', amount: 1 + (total >= 17 ? 1 : 0) };
      }
      return { type: 'call' };
    }
    if (strong && stack > 3) return { type: 'bet', amount: total >= 18 ? 3 : 2 };
    if (mid && Math.random() < 0.3 && stack > 2) return { type: 'bet', amount: 1 };
    return { type: 'check' };
  }

  function publicView(g) {
    if (!g) return null;
    const hands = {};
    g.order.forEach((seat) => {
      const revealed = g.phase === 'showdown' || g.phase === 'over';
      hands[seat] = revealed ? g.hands[seat] : null;
    });
    return {
      phase: g.phase, round: g.round, totalRounds: g.totalRounds,
      seeds: g.seeds.slice(), discarded: g.discarded.slice(),
      pot: g.pot, carry: g.carry | 0,
      stacks: Object.assign({}, g.stacks),
      hands,
      handCounts: g.order.reduce((o, s) => { o[s] = g.hands[s] == null ? 0 : 1; return o; }, {}),
      order: g.order.slice(), names: Object.assign({}, g.names),
      actor: g.phase === 'decide' ? g.actor : (g.phase === 'bet' ? g.bet.actor : null),
      decideActor: g.phase === 'decide' ? g.actor : null,
      betActor: g.phase === 'bet' && g.bet ? g.bet.actor : null,
      decided: Object.assign({}, g.decided),
      bet: g.bet ? {
        level: g.bet.level, stakes: Object.assign({}, g.bet.stakes),
        folded: Object.assign({}, g.bet.folded), allin: Object.assign({}, g.bet.allin),
        raises: g.bet.raises,
      } : null,
      lastDecisions: g.lastDecisions,
      log: g.log.map((e) => (e.type === 'seed'
        ? { round: e.round, type: 'seed', seat: e.seat, card: e.card, placed: !!e.placed, threwMin: e.threwMin, discarded: !!e.discarded }
        : e.type === 'draw' ? { round: e.round, type: 'draw', seat: e.seat }
          : e.type === 'showdown' ? { round: e.round, type: 'showdown', winners: (e.winners || []).slice(), pot: e.pot, rows: (e.rows || []).map((r) => ({ seat: r.seat, hand: r.hand, seed: r.seed, total: r.total })) }
            : { round: e.round, type: e.type, seat: e.seat, amount: e.amount, level: e.level })),
      results: g.results,
      over: g.over,
      deckLeft: g.deck.length,
      remain: g.actUntil ? Math.max(0, g.actUntil - Date.now()) : 0,
      nextIn: g.nextAt ? Math.max(0, g.nextAt - Date.now()) : 0,
      startedAt: g.startedAt,
    };
  }

  global.SP = {
    DECK_MIN, DECK_MAX, START_CHIPS, ANTE, ROUNDS, SEED_SLOTS, MAX_RAISES, MIN_P, MAX_P, TURN_MS, RESOLVE_MS,
    buildDeck, createGame, startRound, decide, canDecide, startBet, betAct, canBet, autoBet,
    showdown, nextRound, finish, aiDecide, aiBet, publicView, nextSeat, otherAll,
  };
})(typeof window !== 'undefined' ? window : globalThis);
