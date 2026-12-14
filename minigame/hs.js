'use strict';
/* =========================================================
   HIT, STAY (힛, 스테이) — 규칙 엔진 + AI
   · 카드 35장: 7×1 · 6×2 · 5×3 · 4×4 · 3×5 · 2×6 · 1×7 · -1×7
   · 시작 칩 30개 · 10라운드마다 기본 베팅 +1 (1~10R 1칩, 11~20R 2칩 …)
   · 매 라운드 전원 기본 베팅 → 8면체 주사위(5~12)로 이번 라운드 한계 숫자 결정
   · 각자 3장을 비공개로 받고 그중 1장을 골라 전체 공개
   · 1차 베팅: 선부터 콜/레이즈/포기 — 한 사람이 걸 수 있는 최대 칩은
     생존자 중 칩이 가장 적은 사람의 칩 수(cap)를 넘을 수 없다
   · HIT(카드 1장 추가 · 전체 공개) / STAY 를 돌아가며, 모두 STAY 하거나
     추가 카드가 떨어질 때까지 반복
   · HIT 으로 받는 추가 카드는 모두에게 앞면 공개된다 —
     처음 고른 1장 + HIT 카드가 공개, 나머지 2장만 쇼다운까지 가려진다
   · 2차 베팅 → 쇼다운: 합이 한계 숫자를 넘으면 버스트(최하위),
     넘지 않은 사람 중 한계 숫자에 가장 가까운 사람 승리
     · 동률이면 카드 장수가 많은 쪽, 그것도 같으면 무승부(균등 분배,
       남는 칩은 선에 가까운 쪽)
   · 칩 0개 탈락, 최후 1인 우승 (매 라운드 선은 다음 생존자로 이동)
   ========================================================= */
(function (global) {
  const MIN_P = 3, MAX_P = 6;
  const START_CHIPS = 30;
  const LIMIT_MIN = 5, LIMIT_MAX = 12;
  const DECK_SPEC = [[7, 1], [6, 2], [5, 3], [4, 4], [3, 5], [2, 6], [1, 7], [-1, 7]];
  const DECK_SIZE = 35;
  const ROUNDS_MAX = 20;        /* 안전장치 — 여기까지 가면 칩이 많은 사람 우승 */
  const DIE_MS = 1750;          /* 주사위 굴림 연출 */
  const CHOOSE_MS = 20000;      /* 공개할 카드 고르는 시간 */
  const TURN_MS = 22000;        /* 베팅 · HIT/STAY 고민 시간 */
  const SHOW_MS = 4200;         /* 쇼다운 확인 */

  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function buildDeck() {
    const out = [];
    DECK_SPEC.forEach(([v, n]) => { for (let i = 0; i < n; i++) out.push(v); });
    return shuffle(out);
  }

  function baseBetFor(round) { return 1 + Math.floor(Math.max(0, round - 1) / 10); }

  function rollLimit() { return LIMIT_MIN + Math.floor(Math.random() * (LIMIT_MAX - LIMIT_MIN + 1)); }

  function createGame(seats, opts) {
    const o = opts || {};
    const list = (Array.isArray(seats) ? seats : []).slice(0, MAX_P);
    const names = {}, stacks = {}, alive = {};
    const bonus = o.bonus || {};
    list.forEach((s) => { names[s.seat] = s.nick || s.seat; stacks[s.seat] = START_CHIPS + Math.max(0, bonus[s.seat] | 0); alive[s.seat] = true; });
    const g = {
      phase: 'roll',               /* roll | reveal | bet1 | hitstay | bet2 | showdown | over */
      round: 0,
      totalRounds: o.rounds || ROUNDS_MAX,
      order: list.map((s) => s.seat),
      names, stacks, alive,
      first: list[0] ? list[0].seat : 's1',
      baseBet: 1,
      limit: null,
      deck: [],
      hands: {},                   /* seat → [카드] */
      open: {},                    /* seat → [모두에게 공개된 카드] (고른 1장 + HIT 카드) */
      revIdx: {},                  /* 아직 공개 전 선택 */
      revealed: {},                /* seat → 공개한 카드 값 */
      stayed: {},
      pot: 0,
      cap: 0,
      bet: null,
      hs: null,
      result: null,
      out: [],                     /* 탈락 순서 */
      log: [],
      over: null,
      dieAt: 0,
      chooseUntil: 0,
      actUntil: 0,
      nextAt: 0,
      startedAt: Date.now(),
    };
    startRound(g, true);
    return g;
  }

  function aliveList(g) { return g.order.filter((s) => g.alive[s]); }
  function nextAlive(g, seat) {
    const i = g.order.indexOf(seat);
    if (i < 0) return g.order[0];
    for (let k = 1; k <= g.order.length; k++) {
      const s = g.order[(i + k) % g.order.length];
      if (g.alive[s]) return s;
    }
    return seat;
  }
  function survivors(g) {
    const folded = g.bet ? g.bet.folded : null;
    return aliveList(g).filter((s) => !(folded && folded[s]));
  }

  function draw(g) { return g.deck.length ? g.deck.pop() : null; }

  function startRound(g, first) {
    if (!g || g.over) return false;
    if (!first) {
      if (g.round >= g.totalRounds) return finish(g);
      if (aliveList(g).length <= 1) return finish(g);
    }
    g.round += 1;
    g.baseBet = baseBetFor(g.round);
    g.deck = buildDeck();
    g.hands = {};
    g.open = {};
    g.revIdx = {};
    g.revealed = {};
    g.stayed = {};
    g.bet = null;
    g.hs = null;
    g.result = null;
    g.limit = null;
    g.pot = 0;
    g.paid = {};
    /* 기본 베팅 */
    aliveList(g).forEach((s) => {
      const pay = Math.min(g.baseBet, Math.max(0, g.stacks[s] | 0));
      g.stacks[s] = (g.stacks[s] | 0) - pay;
      g.pot += pay;
      g.paid[s] = pay;
    });
    /* 이번 라운드 베팅 상한 — 생존자 중 가장 적은 칩 */
    const al = aliveList(g);
    g.cap = Math.max(g.baseBet, Math.min.apply(null, al.map((s) => (g.stacks[s] | 0) + (g.paid[s] | 0))));
    /* 3장씩 비공개로 나눠 준다 */
    al.forEach((s) => { g.hands[s] = [draw(g), draw(g), draw(g)]; });
    g.phase = 'roll';
    g.dieAt = Date.now() + DIE_MS;
    g.chooseUntil = 0;
    g.actUntil = 0;
    g.nextAt = 0;
    return true;
  }

  /** 주사위 → 한계 숫자, 그 뒤 공개 카드 선택 단계 */
  function beginReveal(g, now) {
    if (!g || g.phase !== 'roll') return false;
    const t = now || Date.now();
    g.limit = rollLimit();
    g.phase = 'reveal';
    g.dieAt = 0;
    g.chooseUntil = t + CHOOSE_MS;
    g.actUntil = g.chooseUntil;
    return true;
  }

  function openCards(g, seat) { return g.revIdx[seat] == null ? [] : [g.revIdx[seat]]; }

  function chooseReveal(g, seat, idx) {
    if (!g || g.phase !== 'reveal') return { err: '지금은 카드를 고를 때가 아닙니다.' };
    if (!g.alive[seat]) return { err: '참가자가 아닙니다.' };
    if (g.revIdx[seat] != null) return { err: '이미 공개할 카드를 골랐습니다.' };
    const hand = g.hands[seat] || [];
    const i = Math.max(0, Math.min(hand.length - 1, Number(idx) | 0));
    g.revIdx[seat] = i;
    g.revealed[seat] = hand[i];
    g.open[seat] = [hand[i]];      /* 고른 1장은 모두에게 공개 */
    const al = aliveList(g);
    if (al.every((s) => g.revIdx[s] != null)) startBet(g, 1);
    return { ok: true, seat, card: hand[i] };
  }

  /** 고르지 않은 사람은 마지막 카드를 자동 공개 */
  function autoReveal(g) {
    if (!g || g.phase !== 'reveal') return false;
    let any = false;
    aliveList(g).forEach((s) => {
      if (g.revIdx[s] == null) {
        const hand = g.hands[s] || [];
        g.revIdx[s] = Math.max(0, hand.length - 1);
        g.revealed[s] = hand[g.revIdx[s]];
        g.open[s] = [hand[g.revIdx[s]]];
        any = true;
      }
    });
    if (any) startBet(g, 1);
    return any;
  }

  /* ---------------------------------------------------------
     베팅 (1차 · 2차 공통)
     --------------------------------------------------------- */
  function startBet(g, which) {
    const surv = survivors(g);
    const level = which === 1 ? g.baseBet : 0;
    /* 이번 베팅에서 한 사람이 걸 수 있는 최대 칩 — 지금 생존자 중 가장 적은 보유 칩 */
    if (surv.length) {
      g.cap = Math.max(1, Math.min.apply(null, surv.map((s) => (g.stacks[s] | 0) + (which === 1 ? ((g.paid && g.paid[s]) | 0) : 0))));
    }
    g.bet = {
      which,
      level,
      stakes: {},
      folded: {},
      allin: {},
      acted: {},
      raises: 0,
      actor: null,
      done: false,
    };
    g.order.forEach((s) => {
      g.bet.stakes[s] = 0; g.bet.folded[s] = false; g.bet.allin[s] = false; g.bet.acted[s] = false;
    });
    surv.forEach((s) => {
      if (which === 1) {
        const paid = (g.paid && g.paid[s]) | 0;
        g.bet.stakes[s] = paid;
        g.bet.acted[s] = true;     /* 기본 베팅으로 이미 한 번 냈다 */
      }
      if ((g.stacks[s] | 0) <= 0) g.bet.allin[s] = true;
    });
    g.phase = which === 1 ? 'bet1' : 'bet2';
    g.bet.actor = firstBettor(g);
    g.actUntil = Date.now() + TURN_MS;
    if (!g.bet.actor) { endBet(g); return; }
    if (survivors(g).length <= 1) { winByFold(g); return; }
  }

  function firstBettor(g) {
    const surv = survivors(g);
    if (!surv.length) return null;
    for (let i = 0; i < g.order.length; i++) {
      const s = g.order[(g.order.indexOf(g.first) + i) % g.order.length];
      if (surv.includes(s) && !g.bet.allin[s]) return s;
    }
    return surv[0];
  }

  function betNeeded(g, seat) {
    return Math.max(0, (g.bet.level | 0) - (g.bet.stakes[seat] | 0));
  }
  function canBet(g, seat) {
    if (!g || !g.bet || (g.phase !== 'bet1' && g.phase !== 'bet2')) return false;
    if (!g.alive[seat] || g.bet.folded[seat] || g.bet.allin[seat]) return false;
    return g.bet.actor === seat;
  }

  function payTo(g, seat, amount) {
    const pay = Math.max(0, Math.min(amount, g.stacks[seat] | 0));
    g.stacks[seat] = (g.stacks[seat] | 0) - pay;
    g.bet.stakes[seat] = (g.bet.stakes[seat] | 0) + pay;
    g.pot += pay;
    if ((g.stacks[seat] | 0) <= 0) g.bet.allin[seat] = true;
    return pay;
  }

  function afterBet(g, seat) {
    g.bet.acted[seat] = true;
    const surv = survivors(g);
    if (surv.length <= 1) { winByFold(g); return; }
    const pending = surv.filter((s) => !g.bet.allin[s]
      && (!g.bet.acted[s] || (g.bet.stakes[s] | 0) !== (g.bet.level | 0)));
    if (!pending.length) { endBet(g); return; }
    let nx = nextAlive(g, seat), guard = 0;
    while (guard++ < g.order.length && !pending.includes(nx)) nx = nextAlive(g, nx);
    g.bet.actor = nx;
    g.actUntil = Date.now() + TURN_MS;
  }

  function endBet(g) {
    const which = g.bet.which;
    g.bet.done = true;
    g.bet.actor = null;
    g.actUntil = 0;
    const surv = survivors(g);
    if (surv.length <= 1) { winByFold(g); return; }
    if (which === 1) startHitStay(g);
    else showdown(g);
  }

  function winByFold(g) {
    const surv = survivors(g);
    const winner = surv[0] || null;
    g.bet.actor = null;
    g.actUntil = 0;
    const pot = g.pot | 0;
    const rows = aliveList(g).map((s) => ({
      seat: s, cards: (g.hands[s] || []).slice(), sum: sumCards(g.hands[s]),
      count: (g.hands[s] || []).length, bust: sumCards(g.hands[s]) > (g.limit || 99),
      folded: !surv.includes(s),
    }));
    if (winner) g.stacks[winner] = (g.stacks[winner] | 0) + pot;
    g.result = {
      foldWin: true, winners: winner ? [winner] : [], pot, rows,
      limit: g.limit, at: Date.now(),
    };
    g.pot = 0;
    g.phase = 'showdown';
    g.nextAt = Date.now() + SHOW_MS;
    g.log.push({ round: g.round, type: 'foldwin', winner, pot, limit: g.limit });
    return g.result;
  }

  function betAct(g, seat, a) {
    if (!canBet(g, seat)) return { err: '지금은 내 차례가 아닙니다.' };
    const act = a && a.type;
    if (act === 'fold') {
      g.bet.folded[seat] = true;
      g.log.push({ round: g.round, type: 'fold', seat });
      afterBet(g, seat);
      return { ok: true };
    }
    if (act === 'check') {
      if (betNeeded(g, seat) > 0) return { err: '베팅이 있습니다 — 콜·레이즈·포기 중에 고르세요.' };
      g.log.push({ round: g.round, type: 'check', seat });
      afterBet(g, seat);
      return { ok: true };
    }
    if (act === 'call') {
      const need = betNeeded(g, seat);
      const pay = payTo(g, seat, need);
      g.log.push({ round: g.round, type: 'call', seat, amount: pay, level: g.bet.level, short: pay < need });
      afterBet(g, seat);
      return { ok: true, amount: pay };
    }
    if (act === 'raise' || act === 'bet') {
      const step = Math.max(1, Math.min(2, Math.round(Number(a && a.amount) || 1)));
      const target = Math.min(g.cap, (g.bet.level | 0) + step);
      if (target <= (g.bet.level | 0)) return { err: `최대 ${g.cap}칩까지만 걸 수 있습니다.` };
      const add = Math.max(0, target - (g.bet.stakes[seat] | 0));
      const pay = payTo(g, seat, add);
      if (pay < add) g.bet.stakes[seat] = g.bet.level;   /* 칩이 모자라면 올인 처리 */
      g.bet.level = target;
      g.bet.raises += 1;
      g.order.forEach((s) => { if (s !== seat) g.bet.acted[s] = false; });
      g.log.push({ round: g.round, type: 'raise', seat, amount: pay, level: g.bet.level });
      afterBet(g, seat);
      return { ok: true };
    }
    return { err: '알 수 없는 행동입니다.' };
  }

  function autoBet(g, seat) {
    if (!canBet(g, seat)) return null;
    const need = betNeeded(g, seat);
    if (need === 0) return { type: 'check' };
    if (need <= (g.stacks[seat] | 0)) return { type: 'call' };
    return { type: 'fold' };
  }

  /* ---------------------------------------------------------
     HIT / STAY
     --------------------------------------------------------- */
  function startHitStay(g) {
    const surv = survivors(g);
    g.phase = 'hitstay';
    g.hs = {
      actor: null,
      stay: {},
      turns: 0,
      done: false,
      cycle: 0,
      order: surv.slice(),
      hits: {},
    };
    surv.forEach((s) => { g.hs.stay[s] = false; g.hs.hits[s] = 0; });
    g.hs.actor = surv[0] || null;
    g.actUntil = Date.now() + TURN_MS;
    if (!surv.length) { showdown(g); return; }
  }

  function canHit(g, seat) {
    return !!g && g.phase === 'hitstay' && g.hs && g.hs.actor === seat && !g.hs.stay[seat];
  }

  function hitStayAct(g, seat, a) {
    if (!canHit(g, seat)) return { err: '지금은 내 차례가 아닙니다.' };
    const act = a && a.type;
    if (act === 'hit') {
      const card = draw(g);
      if (card == null) {
        g.hs.stay[seat] = true;
        g.log.push({ round: g.round, type: 'nocard', seat });
        advanceAdd(g, seat);
        return { ok: true, exhausted: true };
      }
      g.hands[seat].push(card);
      g.hs.hits[seat] = (g.hs.hits[seat] | 0) + 1;
      /* HIT 으로 받은 카드도 모두에게 앞면 공개 */
      if (!g.open[seat]) g.open[seat] = g.revealed[seat] != null ? [g.revealed[seat]] : [];
      g.open[seat].push(card);
      g.log.push({ round: g.round, type: 'hit', seat, card });
      advanceAdd(g, seat);
      return { ok: true, card };
    }
    if (act === 'stay') {
      g.hs.stay[seat] = true;
      g.log.push({ round: g.round, type: 'stay', seat });
      advanceAdd(g, seat);
      return { ok: true };
    }
    return { err: '알 수 없는 행동입니다.' };
  }

  function advanceAdd(g, seat) {
    const surv = survivors(g);
    const open = surv.filter((s) => !g.hs.stay[s]);
    if (!open.length || !g.deck.length) {
      /* 모두 STAY 했거나 추가 카드가 떨어졌다 → 2차 베팅 */
      const left = surv.filter((s) => !g.hs.stay[s]);
      left.forEach((s) => { g.hs.stay[s] = true; });
      g.hs.done = true;
      g.hs.actor = null;
      startBet(g, 2);
      return;
    }
    let nx = nextAlive(g, seat), guard = 0;
    while (guard++ < g.order.length && !open.includes(nx)) nx = nextAlive(g, nx);
    g.hs.actor = nx;
    g.actUntil = Date.now() + TURN_MS;
  }

  /* ---------------------------------------------------------
     쇼다운
     --------------------------------------------------------- */
  function sumCards(cards) {
    return (Array.isArray(cards) ? cards : []).reduce((a, b) => a + (Number(b) || 0), 0);
  }

  function showdown(g) {
    if (!g || g.phase === 'showdown' || g.phase === 'over') return null;
    const surv = survivors(g);
    const rows = surv.map((s) => {
      const cards = (g.hands[s] || []).slice();
      const sum = sumCards(cards);
      return { seat: s, cards, sum, count: cards.length, bust: sum > g.limit };
    });
    const safe = rows.filter((r) => !r.bust);
    let winners = [], reason = '';
    if (!safe.length) {
      winners = rows.map((r) => r.seat);
      reason = 'allbust';
    } else {
      const best = Math.max.apply(null, safe.map((r) => r.sum));
      let pool = safe.filter((r) => r.sum === best);
      if (pool.length > 1) {
        const most = Math.max.apply(null, pool.map((r) => r.count));
        pool = pool.filter((r) => r.count === most);
      }
      winners = pool.map((r) => r.seat);
      reason = winners.length > 1 ? 'draw' : 'closest';
    }
    const pot = g.pot;
    const share = winners.length ? Math.floor(pot / winners.length) : 0;
    let rest = winners.length ? pot - share * winners.length : pot;
    winners.forEach((s) => { g.stacks[s] = (g.stacks[s] | 0) + share; });
    /* 남는 칩은 선에 가까운 순서로 */
    if (rest > 0 && winners.length) {
      const ordered = g.order.filter((s) => winners.includes(s));
      for (let i = 0; i < ordered.length && rest > 0; i++) {
        g.stacks[ordered[i]] = (g.stacks[ordered[i]] | 0) + 1;
        rest -= 1;
      }
    }
    g.result = {
      foldWin: false, winners, pot, share, reason,
      rows: rows.slice(), limit: g.limit, at: Date.now(),
      folded: aliveList(g).filter((s) => !surv.includes(s)),
    };
    g.pot = 0;
    g.phase = 'showdown';
    g.actUntil = 0;
    g.nextAt = Date.now() + SHOW_MS;
    g.log.push({
      round: g.round, type: 'showdown', winners: winners.slice(), pot, reason, limit: g.limit,
      rows: rows.map((r) => ({ seat: r.seat, cards: r.cards.slice(), sum: r.sum, count: r.count, bust: r.bust })),
    });
    return g.result;
  }

  function nextRound(g, now) {
    if (!g || g.phase !== 'showdown') return false;
    const t = now || Date.now();
    if (g.nextAt && t < g.nextAt) return false;
    /* 칩 0 탈락 */
    g.order.forEach((s) => {
      if (g.alive[s] && (g.stacks[s] | 0) <= 0) {
        g.alive[s] = false;
        g.out.push(s);
        g.log.push({ round: g.round, type: 'out', seat: s });
      }
    });
    if (aliveList(g).length <= 1) return finish(g);
    g.first = nextAlive(g, g.first);
    return startRound(g, false);
  }

  function finish(g) {
    if (!g || g.over) return false;
    g.phase = 'over';
    g.actUntil = 0;
    g.nextAt = 0;
    const alive = aliveList(g);
    const rows = g.order.map((seat) => ({
      seat, nick: g.names[seat] || seat,
      chips: g.stacks[seat] | 0,
      alive: !!g.alive[seat],
    }));
    rows.sort((a, b) => (b.chips - a.chips) || (g.order.indexOf(a.seat) - g.order.indexOf(b.seat)));
    let rank = 0, prev = null;
    rows.forEach((r, i) => {
      if (prev == null || r.chips !== prev) { rank = i + 1; prev = r.chips; }
      r.rank = rank;
    });
    g.over = {
      ranking: rows, rounds: g.round,
      reason: alive.length <= 1 ? 'last' : 'rounds',
      winner: alive.length === 1 ? alive[0] : (rows[0] ? rows[0].seat : null),
      out: g.out.slice(),
    };
    return true;
  }

  /* ---------------------------------------------------------
     AI
     --------------------------------------------------------- */
  function aiChooseReveal(g, seat, level) {
    const hand = g.hands[seat] || [];
    if (!hand.length) return 0;
    const lvl = level || 'normal';
    if (lvl === 'easy') return Math.floor(Math.random() * hand.length);
    const sum = sumCards(hand);
    const idx = (v) => hand.indexOf(v);
    if (g.limit && sum > g.limit) {
      /* 버스트 — 가장 낮은 카드를 내 보여 부담을 줄인다 */
      return idx(Math.min.apply(null, hand));
    }
    if (lvl === 'hard') {
      /* -1이 있으면 가끔 보여 주며 '더 받을 사람'처럼 보이게 */
      if (hand.includes(-1) && Math.random() < 0.45) return idx(-1);
      return idx(Math.min.apply(null, hand));
    }
    /* 보통 — 낮은 카드 두 장 중 하나, 가끔 -1 */
    if (hand.includes(-1) && Math.random() < 0.3) return idx(-1);
    const sorted = hand.slice().sort((a, b) => a - b);
    const pick = Math.random() < 0.7 ? sorted[0] : (sorted[1] == null ? sorted[0] : sorted[1]);
    return hand.indexOf(pick);
  }

  function handStrength(g, seat) {
    const cards = g.hands[seat] || [];
    const sum = sumCards(cards);
    if (!g.limit) return 0;
    if (sum > g.limit) return -1;
    return g.limit - sum;   /* 한계까지 남은 여유 */
  }

  function aiBet(g, seat, level) {
    if (!canBet(g, seat)) return null;
    const lvl = level || 'normal';
    const need = betNeeded(g, seat);
    const stack = g.stacks[seat] | 0;
    const room = Math.max(0, Math.min(g.cap - (g.bet.level | 0), (g.stacks[seat] | 0)));
    const s = handStrength(g, seat);
    const rnd = Math.random();
    if (lvl === 'easy') {
      if (need > 0 && rnd < 0.22) return { type: 'fold' };
      if (need === 0 && rnd < 0.32 && room > 0) return { type: 'raise', amount: 1 };
      return need > 0 ? { type: 'call' } : { type: 'check' };
    }
    const strong = s >= 0 && s <= 2;          /* 한계에 가깝다 */
    const mid = s >= 0 && s <= 5;
    const weak = s < 0 || s > 6;
    if (need > 0) {
      if (weak && rnd < (lvl === 'hard' ? 0.45 : 0.28)) return { type: 'fold' };
      if (strong && room > 0 && g.bet.raises < 4 && rnd < (lvl === 'hard' ? 0.72 : 0.52)) {
        return { type: 'raise', amount: Math.min(room, rnd < 0.4 ? 3 : 2) };
      }
      if (mid && room > 1 && g.bet.raises < 2 && rnd < 0.18) return { type: 'raise', amount: 1 };
      return { type: 'call' };
    }
    if (strong && room > 0) return { type: 'raise', amount: Math.min(room, rnd < 0.3 ? 3 : 2) };
    if (mid && room > 0 && rnd < 0.42) return { type: 'raise', amount: 1 };
    if (s < 0 && room > 0 && lvl !== 'easy' && rnd < 0.2) return { type: 'raise', amount: Math.min(room, 2) };  /* 블러프 */
    return { type: 'check' };
  }

  function aiHitStay(g, seat, level) {
    if (!canHit(g, seat)) return null;
    const lvl = level || 'normal';
    const cards = g.hands[seat] || [];
    const sum = sumCards(cards);
    const limit = g.limit || 10;
    const room = limit - sum;
    const rnd = Math.random();
    const hits = (g.hs && g.hs.hits[seat]) | 0;
    if (lvl === 'easy') return rnd < 0.4 ? { type: 'hit' } : { type: 'stay' };
    if (room < 0) {
      /* 버스트 — -1만이 살 길. 남은 카드에 -1이 있을 확률로 시도 */
      const tries = lvl === 'hard' ? 0.55 : 0.35;
      if (hits < 3 && rnd < tries) return { type: 'hit' };
      return { type: 'stay' };
    }
    if (room === 0) return { type: 'stay' };          /* 딱 맞았다 */
    if (room === 1) return rnd < 0.08 ? { type: 'hit' } : { type: 'stay' };
    if (room >= 4) return rnd < 0.8 ? { type: 'hit' } : { type: 'stay' };
    /* 여유 2~3 — 카드 장수 우위를 노려 한 장 더 */
    return rnd < (lvl === 'hard' ? 0.55 : 0.38) ? { type: 'hit' } : { type: 'stay' };
  }

  /* ---------------------------------------------------------
     뷰
     --------------------------------------------------------- */
  function publicView(g, opts) {
    if (!g) return null;
    const o = opts || {};
    const now = o.now || Date.now();
    const shown = g.phase === 'showdown' || g.phase === 'over';
    const hands = {}, counts = {}, open = {};
    g.order.forEach((s) => {
      const cards = g.hands[s] || [];
      counts[s] = cards.length;
      hands[s] = shown ? cards.slice() : null;
      open[s] = shown ? cards.slice() : (g.open[s] || []).slice();
    });
    const rows = g.result && g.result.rows ? g.result.rows : null;
    return {
      phase: g.phase, round: g.round, totalRounds: g.totalRounds,
      order: g.order.slice(), names: Object.assign({}, g.names),
      alive: Object.assign({}, g.alive),
      stacks: Object.assign({}, g.stacks),
      pot: g.pot | 0, baseBet: g.baseBet | 0, cap: g.cap | 0,
      limit: g.limit,
      first: g.first,
      deckLeft: g.deck.length,
      revealed: Object.assign({}, g.revealed),
      revealedIdx: Object.assign({}, g.revIdx),
      open,
      openCount: Object.keys(open).reduce((a, k) => { a[k] = open[k].length; return a; }, {}),
      hands, handCounts: counts,
      bet: g.bet ? {
        which: g.bet.which, level: g.bet.level,
        stakes: Object.assign({}, g.bet.stakes),
        folded: Object.assign({}, g.bet.folded),
        allin: Object.assign({}, g.bet.allin),
        raises: g.bet.raises,
        actor: g.bet.actor,
      } : null,
      hs: g.hs ? {
        actor: g.hs.actor,
        stay: Object.assign({}, g.hs.stay),
        hits: Object.assign({}, g.hs.hits),
        done: !!g.hs.done,
      } : null,
      actor: g.phase === 'bet1' || g.phase === 'bet2' ? (g.bet ? g.bet.actor : null)
        : g.phase === 'hitstay' ? (g.hs ? g.hs.actor : null) : null,
      chooseUntilMs: g.chooseUntil ? Math.max(0, g.chooseUntil - now) : 0,
      dieMs: g.dieAt ? Math.max(0, g.dieAt - now) : 0,
      turnMs: g.actUntil ? Math.max(0, g.actUntil - now) : 0,
      nextMs: g.nextAt ? Math.max(0, g.nextAt - now) : 0,
      result: rows ? {
        foldWin: !!g.result.foldWin, winners: (g.result.winners || []).slice(),
        pot: g.result.pot | 0, share: g.result.share | 0, reason: g.result.reason || '',
        rows: rows.map((r) => ({ seat: r.seat, cards: (r.cards || []).slice(), sum: r.sum, count: r.count, bust: !!r.bust })),
        limit: g.result.limit,
      } : null,
      log: g.log.map((e) => (e.type === 'showdown'
        ? { round: e.round, type: 'showdown', winners: (e.winners || []).slice(), pot: e.pot, limit: e.limit, reason: e.reason, rows: (e.rows || []).map((r) => ({ seat: r.seat, cards: (r.cards || []).slice(), sum: r.sum, count: r.count, bust: !!r.bust })) }
        : e.type === 'hit' ? { round: e.round, type: 'hit', seat: e.seat, card: e.card }
          : e.type === 'out' ? { round: e.round, type: 'out', seat: e.seat }
            : { round: e.round, type: e.type, seat: e.seat, winner: e.winner, amount: e.amount, level: e.level, card: e.card, limit: e.limit })),
      over: g.over,
      mySeat: o.seat || null,
      shown,
      startedAt: g.startedAt,
    };
  }

  global.HS = {
    MIN_P, MAX_P, START_CHIPS, LIMIT_MIN, LIMIT_MAX, DECK_SIZE, DECK_SPEC, ROUNDS_MAX,
    DIE_MS, CHOOSE_MS, TURN_MS, SHOW_MS,
    buildDeck, baseBetFor, rollLimit, createGame, startRound, beginReveal, chooseReveal,
    autoReveal, startBet, betAct, canBet, autoBet, betNeeded, startHitStay, hitStayAct, canHit,
    showdown, sumCards, nextRound, finish, aiChooseReveal, aiBet, aiHitStay, publicView,
    aliveList, survivors, nextAlive, handStrength,
  };
})(typeof window !== 'undefined' ? window : globalThis);
