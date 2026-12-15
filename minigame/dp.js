'use strict';
/* =========================================================
   양면포커 (Double-Sided Poker) — 규칙 엔진 + AI
   《더 지니어스》 양면포커 규칙을 1대1 웹게임으로 옮긴 것.
   · 카드 20장: 앞면 1~10 각 2장 / 뒷면 1~10 각 2장
     한 카드의 앞면과 뒷면은 홀짝이 다르고 숫자도 다르다.
   · 앞면은 서로 보고, 뒷면은 카드 주인만 본다.
   · 판마다 앤티 1칩 → 선부터 면(앞/뒤/양면)을 정해 베팅
   · 콜하면 즉시 공개, 고른 면의 숫자가 높은 쪽이 팟 획득
   · 양면베팅: 2배로 걸고 내 두 숫자가 모두 상대 면의 숫자보다
     커야 승리(같으면 패배). 성공하면 상대 칩 10개 보너스.
   · 같은 숫자면 무승부 — 팟은 다음 판 승자에게 이월
   · 칩 50개씩(총 100칩) 시작, 라운드 제한 없이 한쪽이 0칩(파산)이 될 때까지
   · 덱 20장을 다 쓰면 새 덱으로 다시 섞어 이어서 진행
   ========================================================= */
(function (global) {
  const START_CHIPS = 50;
  const ANTE = 1;
  const MAX_RAISES = 3;
  const DOUBLE_BONUS = 10;
  const TURN_MS = 35000;
  const SIDES = ['front', 'back'];

  const other = (s) => (s === 'p1' ? 'p2' : 'p1');
  const sideName = (s) => (s === 'front' ? '앞면' : s === 'back' ? '뒷면' : '양면');
  const sideShort = (s) => (s === 'front' ? '앞' : s === 'back' ? '뒤' : '양');
  const backsFor = (front) => (Number(front) % 2 === 0 ? [1, 3, 5, 7, 9] : [2, 4, 6, 8, 10]);
  const cardNum = (card, side) => (side === 'front' ? card.front : card.back);

  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  /** 20장 덱 — 앞면 1~10 두 장씩, 뒷면 1~10 두 장씩, 앞/뒤 홀짝 다름 */
  function buildDeck() {
    const evenFronts = [], oddFronts = [];
    for (let f = 1; f <= 10; f++) (f % 2 === 0 ? evenFronts : oddFronts).push(f, f);
    const oddBacks = [1, 3, 5, 7, 9, 1, 3, 5, 7, 9];
    const evenBacks = [2, 4, 6, 8, 10, 2, 4, 6, 8, 10];
    shuffle(oddBacks); shuffle(evenBacks); shuffle(evenFronts); shuffle(oddFronts);
    const cards = [];
    evenFronts.forEach((f, i) => cards.push({ id: 'c' + cards.length, front: f, back: oddBacks[i] }));
    oddFronts.forEach((f, i) => cards.push({ id: 'c' + cards.length, front: f, back: evenBacks[i] }));
    return shuffle(cards);
  }

  function createGame(firstLead, opts) {
    const o = opts || {};
    return {
      phase: 'wait',           // wait | act | pick | showdown | over
      round: 1,
      lead: firstLead === 'p2' ? 'p2' : 'p1',
      stacks: { p1: START_CHIPS + Math.max(0, (o.bonus || {}).p1 | 0), p2: START_CHIPS + Math.max(0, (o.bonus || {}).p2 | 0) },
      pot: 0,
      carry: 0,
      deck: buildDeck(),
      shuffles: 0,
      card: { p1: null, p2: null },
      decl: { p1: null, p2: null },
      pick: { p1: null, p2: null },
      level: 0,
      stake: { p1: 0, p2: 0 },
      raises: 0,
      checked: { p1: false, p2: false },
      firstBet: null,
      actor: null,
      actUntil: 0,
      nextAt: 0,
      result: null,
      log: [],
      over: null,
      reveal: { p1: false, p2: false },
      /* 이번 판에 양면 베팅 올인을 한 좌석 — 업적 판정용 */
      allinDbl: { p1: false, p2: false },
    };
  }

  /* ---------------------------------------------------------
     라운드 시작 — 카드 배분 · 앤티
     --------------------------------------------------------- */
  function payAnte(g, seat) {
    const pay = Math.min(ANTE, g.stacks[seat]);
    g.stacks[seat] -= pay;
    return pay;
  }

  function resetRound(g) {
    g.card = { p1: null, p2: null };
    g.decl = { p1: null, p2: null };
    g.pick = { p1: null, p2: null };
    g.level = 0;
    g.stake = { p1: 0, p2: 0 };
    g.raises = 0;
    g.checked = { p1: false, p2: false };
    g.firstBet = null;
    g.result = null;
    g.reveal = { p1: false, p2: false };
    g.allinDbl = { p1: false, p2: false };
    g.nextAt = 0;
  }

  function startRound(g) {
    if (!g || g.over) return;
    /* 20장 덱을 다 쓰면 새 덱으로 다시 섞는다 — 라운드는 파산까지 계속된다 */
    if (g.deck.length < 2) { g.deck = buildDeck(); g.shuffles = (g.shuffles | 0) + 1; }
    resetRound(g);
    g.card = { p1: g.deck.pop(), p2: g.deck.pop() };
    g.pot += payAnte(g, 'p1') + payAnte(g, 'p2');
    g.phase = 'act';
    g.actor = g.lead;
    g.actUntil = Date.now() + TURN_MS;
    /* 앤티로 칩이 바닥나면 더 걸 수 없다 — 각자 큰 면으로 자동 공개 */
    if (g.stacks.p1 <= 0 || g.stacks.p2 <= 0) return autoShowdown(g);
  }

  function autoShowdown(g) {
    const big = (c) => (c.front >= c.back ? 'front' : 'back');
    g.decl = { p1: { side: big(g.card.p1), amount: 0 }, p2: { side: big(g.card.p2), amount: 0 } };
    g.phase = 'showdown';
    resolve(g, 'auto');
  }

  /* ---------------------------------------------------------
     베팅 한도
     --------------------------------------------------------- */
  function potTotal(g) { return g.pot + g.carry; }

  function maxUnit(g, seat, side) {
    const mult = side === 'double' ? 2 : 1;
    const mine = Math.floor((g.stacks[seat] + g.stake[seat]) / mult);
    const opp = g.stacks[other(seat)];
    return Math.max(0, Math.min(mine, g.level + opp));
  }

  function toCall(g, seat) {
    if (!g.level) return 0;
    const cur = g.decl[seat];
    const mult = cur && cur.side === 'double' ? 2 : 1;
    return Math.max(0, g.level * mult - g.stake[seat]);
  }

  function canAct(g, seat) {
    if (!g) return false;
    if (g.phase === 'pick') return !g.pick[seat];
    return g.phase === 'act' && g.actor === seat;
  }

  /* ---------------------------------------------------------
     액션
     --------------------------------------------------------- */
  function act(g, seat, a) {
    if (!g || (g.phase !== 'act' && g.phase !== 'pick')) return { err: '지금은 둘 수 없습니다.' };
    if (!a || !a.type) return { err: '잘못된 요청입니다.' };

    if (g.phase === 'pick') {
      if (a.type !== 'pick') return { err: '공개할 면을 고르세요.' };
      if (!SIDES.includes(a.side)) return { err: '면을 고르세요.' };
      g.pick[seat] = a.side;
      const res = { ok: true };
      if (g.pick.p1 && g.pick.p2) {
        g.decl = {
          p1: { side: g.pick.p1, amount: 0 },
          p2: { side: g.pick.p2, amount: 0 },
        };
        g.phase = 'showdown';
        res.entry = resolve(g, 'show');
      }
      return res;
    }

    if (g.actor !== seat) return { err: '상대 차례입니다.' };

    if (a.type === 'check') {
      if (g.firstBet) return { err: '베팅이 걸려 있습니다. 콜 · 레이즈 · 포기 중에 고르세요.' };
      g.checked[seat] = true;
      if (g.checked[other(seat)]) {
        g.phase = 'pick';
        g.actor = null;
        g.actUntil = Date.now() + TURN_MS;
      } else {
        g.actor = other(seat);
        g.actUntil = Date.now() + TURN_MS;
      }
      return { ok: true };
    }

    if (a.type === 'fold') {
      return finishFold(g, seat);
    }

    if (a.type === 'bet' || a.type === 'raise' || a.type === 'allin' || a.type === 'call') {
      if (a.type === 'call') return doCall(g, seat, a.side);
      return doBet(g, seat, a);
    }
    return { err: '알 수 없는 동작입니다.' };
  }

  function doBet(g, seat, a) {
    let side = a.side === 'double' ? 'double' : (SIDES.includes(a.side) ? a.side : null);
    if (!side) return { err: '어느 면에 걸지 고르세요.' };
    if (side === 'double' && g.decl[other(seat)] && g.decl[other(seat)].side === 'double') {
      return { err: '상대가 이미 양면베팅했습니다. 앞면이나 뒷면으로만 맞설 수 있습니다.' };
    }
    const isFirst = !g.firstBet;
    if (!isFirst) {
      /* 레이즈 — 이미 선언한 면은 바꿀 수 없다 */
      const cur = g.decl[seat];
      if (cur) side = cur.side;
      if (g.raises >= MAX_RAISES) return { err: '이번 판 레이즈는 여기까지입니다.' };
    }
    const mult = side === 'double' ? 2 : 1;
    let amount;
    if (a.type === 'allin') amount = maxUnit(g, seat, side);
    /* 양면 베팅으로 올인 — 업적 「양면 올인 승리」 판정용 */
    if (a.type === 'allin' && side === 'double') g.allinDbl[seat] = true;
    else amount = Math.max(0, Math.floor(Number(a.amount) || 0));
    if (amount < 1) return { err: '1칩부터 걸 수 있습니다.' };
    if (!isFirst && amount <= g.level) return { err: '지금 베팅보다 높게 올려야 합니다.' };
    const cap = maxUnit(g, seat, side);
    if (amount > cap) return { err: '칩이 부족합니다.' };
    const target = amount * mult;
    const pay = Math.max(0, target - g.stake[seat]);
    if (pay > g.stacks[seat]) return { err: '칩이 부족합니다.' };
    g.stacks[seat] -= pay;
    g.stake[seat] += pay;
    g.pot += pay;
    g.decl[seat] = { side, amount };
    g.level = amount;
    if (isFirst) g.firstBet = seat;
    else g.raises += 1;
    g.actor = other(seat);
    g.actUntil = Date.now() + TURN_MS;
    return { ok: true, action: { type: isFirst ? 'bet' : 'raise', side, amount, pay } };
  }

  function doCall(g, seat, side) {
    if (!g.firstBet) return { err: '아직 베팅이 없습니다.' };
    const cur = g.decl[seat];
    if (cur && cur.side === 'double') {
      /* 양면으로 건 쪽이 레이즈를 받으면 양면 그대로 맞춘다 */
      const pay = Math.max(0, g.level * 2 - g.stake[seat]);
      if (pay > g.stacks[seat]) return { err: '칩이 부족합니다.' };
      g.stacks[seat] -= pay;
      g.stake[seat] += pay;
      g.pot += pay;
      g.decl[seat] = { side: 'double', amount: g.level };
    } else {
      /* 한 번 고른 면은 판이 끝날 때까지 바꿀 수 없다 */
      const s = cur && SIDES.includes(cur.side) ? cur.side : (SIDES.includes(side) ? side : null);
      if (!s) return { err: '어느 면으로 받을지 고르세요.' };
      const pay = Math.max(0, g.level - g.stake[seat]);
      if (pay > g.stacks[seat]) return { err: '칩이 부족합니다.' };
      g.stacks[seat] -= pay;
      g.stake[seat] += pay;
      g.pot += pay;
      g.decl[seat] = { side: s, amount: g.level };
    }
    g.phase = 'showdown';
    g.actor = null;
    g.actUntil = 0;
    const entry = resolve(g, 'show');
    return { ok: true, entry };
  }

  function finishFold(g, folder) {
    const winner = other(folder);
    const decl = g.decl[winner];
    let bonus = 0;
    /* 양면베팅에 포기하면 보너스 10칩을 따로 준다 */
    if (decl && decl.side === 'double') bonus = Math.min(DOUBLE_BONUS, g.stacks[folder]);
    const entry = settle(g, {
      winner, draw: false, reason: 'fold', folder,
      dbl: decl && decl.side === 'double' ? { seat: winner, ok: true, folded: true, target: null } : null,
      bonus,
    });
    return { ok: true, entry };
  }

  /* ---------------------------------------------------------
     승부 · 정산
     --------------------------------------------------------- */
  function resolve(g, reason) {
    g.reveal = { p1: true, p2: true };
    const d1 = g.decl.p1, d2 = g.decl.p2;
    if (!d1 || !d2) return null;
    const c1 = g.card.p1, c2 = g.card.p2;
    if (d1.side === 'double' || d2.side === 'double') {
      const ds = d1.side === 'double' ? 'p1' : 'p2';
      const os = other(ds);
      const v = cardNum(g.card[os], g.decl[os].side);
      const ok = c1 && c2 ? (g.card[ds].front > v && g.card[ds].back > v) : false;
      return settle(g, {
        winner: ok ? ds : os,
        draw: false,
        reason: ok ? 'double-win' : 'double-lose',
        dbl: { seat: ds, ok, target: v, targetSide: g.decl[os].side },
        bonus: ok ? Math.min(DOUBLE_BONUS, g.stacks[os]) : 0,
      });
    }
    const v1 = cardNum(c1, d1.side), v2 = cardNum(c2, d2.side);
    if (v1 === v2) return settle(g, { winner: null, draw: true, reason: 'draw' });
    return settle(g, { winner: v1 > v2 ? 'p1' : 'p2', draw: false, reason: 'show' });
  }

  function settle(g, info) {
    const pot = g.pot;
    const carryBefore = g.carry;
    const stacksBefore = { p1: g.stacks.p1, p2: g.stacks.p2 };
    const bonus = info.bonus || 0;
    let paidBonus = 0;
    if (info.winner) {
      g.stacks[info.winner] += pot + g.carry;
      if (bonus > 0) {
        const loser = other(info.winner);
        paidBonus = Math.min(bonus, Math.max(0, g.stacks[loser]));
        g.stacks[loser] -= paidBonus;
        g.stacks[info.winner] += paidBonus;
      }
      g.carry = 0;
    } else {
      g.carry += pot;
    }
    const entry = {
      round: g.round,
      lead: g.lead,
      cards: { p1: { front: g.card.p1.front, back: g.card.p1.back }, p2: { front: g.card.p2.front, back: g.card.p2.back } },
      decl: { p1: g.decl.p1 ? { side: g.decl.p1.side, amount: g.decl.p1.amount } : null,
              p2: g.decl.p2 ? { side: g.decl.p2.side, amount: g.decl.p2.amount } : null },
      stake: { p1: g.stake.p1, p2: g.stake.p2 },
      pot,
      carryBefore,
      winner: info.winner || null,
      draw: !!info.draw,
      reason: info.reason,
      folder: info.folder || null,
      dbl: info.dbl || null,
      bonus: paidBonus,
      stacks: { p1: g.stacks.p1, p2: g.stacks.p2 },
      stacksBefore,
      rev: !!info.winner || !!info.draw ? true : !!info.folder,   // 폴드 판도 카드는 공개(복기용)
      allinDbl: { p1: !!g.allinDbl.p1, p2: !!g.allinDbl.p2 },
      at: Date.now(),
    };
    /* 폴드로 끝난 판은 실제로 카드를 뒤집지 않았다 — 공개 정보로는 감춘다 */
    entry.pubRev = info.reason !== 'fold';
    g.log.push(entry);
    g.result = entry;
    g.phase = 'showdown';
    g.actor = null;
    g.actUntil = 0;
    g.nextAt = Date.now() + 3800;
    g.pot = 0;
    /* 종료 판정 */
    if (g.stacks.p1 <= 0 || g.stacks.p2 <= 0) {
      g.phase = 'over';
      /* 라운드 제한이 없으니 몇 라운드·몇 승으로 끝났는지 함께 남긴다 */
      const wins = { p1: 0, p2: 0 };
      g.log.forEach((e) => { if (!e.draw && e.winner) wins[e.winner] = (wins[e.winner] || 0) + 1; });
      g.over = {
        winner: g.stacks.p1 <= 0 && g.stacks.p2 <= 0 ? 'draw' : (g.stacks.p1 <= 0 ? 'p2' : 'p1'),
        reason: 'broke', stacks: { p1: g.stacks.p1, p2: g.stacks.p2 },
        rounds: g.round, wins,
      };
    }
    return entry;
  }

  function nextRound(g) {
    if (!g || g.over) return false;
    if (g.phase !== 'showdown') return false;
    g.round += 1;
    g.lead = other(g.lead);
    startRound(g);
    return true;
  }

  /* ---------------------------------------------------------
     시간 초과 자동 행동
     --------------------------------------------------------- */
  function autoAction(g, seat) {
    if (!g) return null;
    if (g.phase === 'pick') {
      const c = g.card[seat];
      return { type: 'pick', side: c.front >= c.back ? 'front' : 'back' };
    }
    if (g.phase !== 'act' || g.actor !== seat) return null;
    if (!g.firstBet) return { type: 'check' };
    if (g.raises === 0 && toCall(g, seat) <= 1) {
      const c = g.card[seat], oppF = g.card[other(seat)].front;
      const best = c.front >= c.back ? 'front' : 'back';
      if (cardNum(c, best) > oppF) return { type: 'call', side: best };
    }
    return { type: 'fold' };
  }

  /* ---------------------------------------------------------
     공개 뷰 — 상대 뒷면은 절대 담지 않는다
     --------------------------------------------------------- */
  function pubCard(g, seat) {
    const c = g.card[seat];
    if (!c) return null;
    /* 폴드로 끝난 판은 뒤집지 않았다 — 공개 뷰에는 앞면만 */
    return { front: c.front, back: g.reveal[seat] ? c.back : null };
  }

  function pubEntry(e) {
    if (!e) return null;
    const cards = e.pubRev
      ? { p1: { front: e.cards.p1.front, back: e.cards.p1.back }, p2: { front: e.cards.p2.front, back: e.cards.p2.back } }
      : { p1: { front: e.cards.p1.front, back: null }, p2: { front: e.cards.p2.front, back: null } };
    return {
      round: e.round, lead: e.lead, cards, decl: e.decl, stake: e.stake, pot: e.pot,
      carryBefore: e.carryBefore | 0,
      winner: e.winner, draw: e.draw, reason: e.reason, dbl: e.dbl, bonus: e.bonus,
      stacks: e.stacks, stacksBefore: e.stacksBefore, rev: e.pubRev, at: e.at,
      allinDbl: e.allinDbl || null,
    };
  }

  function publicView(g) {
    if (!g) return null;
    return {
      phase: g.phase, round: g.round, lead: g.lead, actor: g.actor,
      level: g.level, raises: g.raises, maxRaises: MAX_RAISES,
      pot: g.pot, carry: g.carry, total: potTotal(g),
      stacks: { p1: g.stacks.p1, p2: g.stacks.p2 },
      stake: { p1: g.stake.p1, p2: g.stake.p2 },
      cards: { p1: pubCard(g, 'p1'), p2: pubCard(g, 'p2') },
      decl: { p1: g.decl.p1, p2: g.decl.p2 },
      checked: g.checked,
      picked: { p1: !!g.pick.p1, p2: !!g.pick.p2 },
      result: pubEntry(g.result),
      over: g.over,
      /* 화면에는 최근 40판만 — 파산까지 길게 이어지는 판에서 기록이 무한정 커지지 않게 */
      log: g.log.slice(-40).map(pubEntry),
      /* 경기가 끝난 뒤에만 전체 카드를 담는다(복기용) */
      review: g.over ? g.log.slice(-40).map((e) => ({
        round: e.round, lead: e.lead, cards: e.cards, decl: e.decl, stake: e.stake,
        pot: e.pot, bonus: e.bonus, winner: e.winner, draw: e.draw, reason: e.reason, dbl: e.dbl,
        stacks: e.stacks, allinDbl: e.allinDbl || null,
      })) : null,
      deckLeft: g.deck.length,
      shuffles: g.shuffles | 0,
      remain: g.actUntil ? Math.max(0, g.actUntil - Date.now()) : 0,
      nextIn: g.nextAt ? Math.max(0, g.nextAt - Date.now()) : 0,
    };
  }

  function viewFor(g, seat) {
    const v = publicView(g);
    if (!v) return null;
    return Object.assign(v, {
      seat,
      myCard: g.card[seat] ? { front: g.card[seat].front, back: g.card[seat].back } : null,
      myStake: g.stake[seat],
      toCall: toCall(g, seat),
      maxBet: Math.max(1, maxUnit(g, seat, 'front')),
      maxDouble: Math.max(1, maxUnit(g, seat, 'double')),
    });
  }

  /* ---------------------------------------------------------
     결과 문구
     --------------------------------------------------------- */
  function describeEntry(e, seat) {
    if (!e) return '';
    if (e.draw) return '무승부 · 팟 이월';
    const mine = e.winner === seat;
    if (e.reason === 'fold') return mine ? '상대 포기 — 승리' : '포기 — 패배';
    if (e.reason === 'double-win') {
      const dsMe = e.dbl && e.dbl.seat === seat;
      return dsMe ? '양면베팅 성공!' : '상대 양면베팅 성공';
    }
    if (e.reason === 'double-lose') {
      const dsMe = e.dbl && e.dbl.seat === seat;
      return dsMe ? '양면베팅 실패 — 패배' : '상대 양면베팅 실패 — 승리';
    }
    return mine ? '승리' : '패배';
  }

  function reasonText(over) {
    if (!over) return '경기 종료';
    if (over.reason === 'broke') return '상대 칩 0 — 파산승';
    return '경기 종료';
  }

  /* ---------------------------------------------------------
     AI — 내 카드 양면 + 상대 앞면 + 공개된 과거 카드만 사용
     --------------------------------------------------------- */
  function seenBacks(g) {
    const cnt = {};
    const add = (b) => { if (b != null) cnt[b] = (cnt[b] || 0) + 1; };
    g.log.forEach((e) => { if (e.pubRev) { add(e.cards.p1.back); add(e.cards.p2.back); } });
    return cnt;
  }

  function createAI(level) {
    const lvl = ['easy', 'normal', 'hard'].includes(level) ? level : 'normal';

    function dist(g, oppF, oppDecl) {
      const seen = lvl === 'hard' ? seenBacks(g) : {};
      let vals = backsFor(oppF).slice();
      const weight = (v) => Math.max(0.15, 2 - (seen[v] || 0));
      if (oppDecl && oppDecl.side === 'back') {
        /* 뒷면을 골랐다면 보통 앞면보다 큰 쪽을 골랐다고 본다 (가끔 블러프) */
        const strong = vals.filter((v) => v > oppF);
        if (strong.length && Math.random() > (lvl === 'easy' ? 0.45 : 0.2)) vals = strong;
      }
      if (oppDecl && oppDecl.side === 'front') return [{ v: oppF, p: 1 }];
      const tot = vals.reduce((a, v) => a + weight(v), 0) || 1;
      return vals.map((v) => ({ v, p: weight(v) / tot }));
    }

    function pSingle(myVal, d) {
      return d.reduce((a, x) => a + (myVal > x.v ? x.p : 0), 0);
    }
    function pDouble(myLow, d) {
      return d.reduce((a, x) => a + (myLow > x.v ? x.p : 0), 0);
    }

    function act(g, seat) {
      const me = g.card[seat];
      const opp = other(seat);
      const oppF = g.card[opp].front;
      const oppDecl = g.decl[opp];
      const oppDouble = !!(oppDecl && oppDecl.side === 'double');
      const myBest = me.front >= me.back ? 'front' : 'back';
      const bestVal = Math.max(me.front, me.back);
      const lowVal = Math.min(me.front, me.back);
      const d = dist(g, oppF, oppDecl);
      const pBack = (val) => d.reduce((a, x) => a + (val > x.v ? x.p : 0), 0);

      /* 내가 이 숫자로 이길 확률 */
      const pVs = (val) => {
        if (oppDouble) return d.reduce((a, x) => a + ((oppF <= val || x.v <= val) ? x.p : 0), 0);
        if (oppDecl) return pSingle(val, d);
        return val > oppF ? pBack(val) : 0;
      };
      /* 내 낮은 숫자까지 이겨야 하는 양면베팅 성공 확률 */
      const pDbl = (low) => {
        if (oppDouble || !low) return 0;
        if (!oppDecl) return low > oppF ? pBack(low) : 0;
        return pSingle(low, d);
      };

      if (g.phase === 'pick') {
        if (lvl === 'easy') return { type: 'pick', side: Math.random() < 0.5 ? 'front' : 'back' };
        return { type: 'pick', side: pVs(me.front) >= pVs(me.back) ? 'front' : 'back' };
      }

      const facing = g.level > 0;
      const call = toCall(g, seat);

      /* 고를 면 — 상대가 양면이면 큰 면, 아니면 승률이 높은 면 */
      let side = myBest;
      if (lvl !== 'easy') {
        const pf = pVs(me.front), pb = pVs(me.back);
        side = pf >= pb ? 'front' : 'back';
        if (pf === pb) side = myBest;
      } else if (Math.random() < 0.35) {
        side = Math.random() < 0.5 ? 'front' : 'back';
      }

      if (!facing) {
        /* 선 — 포기 / 체크 / 베팅 */
        const p = pVs(cardNum(me, side));
        const capS = maxUnit(g, seat, side);
        if (lvl === 'easy') {
          if (Math.random() < 0.1) return { type: 'fold' };
          if (Math.random() < 0.4 || capS < 1) return { type: 'check' };
          return { type: 'bet', side, amount: Math.min(capS, 1 + Math.floor(Math.random() * 2)) };
        }
        if (bestVal < oppF && Math.random() < (lvl === 'hard' ? 0.55 : 0.25)) return { type: 'fold' };
        if (p < 0.3 || capS < 1) return { type: 'check' };
        let amount = p > 0.78 ? 3 : p > 0.62 ? 2 : 1;
        if (lvl === 'hard' && p > 0.86 && capS >= 4 && Math.random() < 0.35) amount = 4;
        amount = Math.min(amount, capS);
        if (amount < 1) return { type: 'check' };
        /* 양면베팅 — 두 숫자가 모두 강할 때만 */
        const pd = pDbl(lowVal);
        const capD = maxUnit(g, seat, 'double');
        if (lowVal >= 6 && pd > (lvl === 'hard' ? 0.52 : 0.64) && capD >= 1 && Math.random() < (lvl === 'hard' ? 0.55 : 0.28)) {
          return { type: 'bet', side: 'double', amount: Math.min(amount, capD) };
        }
        return { type: 'bet', side, amount };
      }

      /* 베팅에 응수 */
      const p = pVs(cardNum(me, side));
      const potOdds = call / Math.max(1, potTotal(g) + call);
      if (lvl === 'easy') {
        if (Math.random() < 0.2 && call > 0) return { type: 'fold' };
        if (p > 0.45 && Math.random() < 0.3 && g.raises < MAX_RAISES && !oppDouble) {
          const up = Math.min(g.level + 1, maxUnit(g, seat, side));
          if (up > g.level) return { type: 'raise', side, amount: up };
        }
        return { type: 'call', side };
      }
      if (p < Math.min(0.5, potOdds + 0.06)) return { type: 'fold' };
      const canRaise = g.raises < MAX_RAISES && !oppDouble && maxUnit(g, seat, side) > g.level;
      if (canRaise && p > 0.72 && Math.random() < (lvl === 'hard' ? 0.62 : 0.4)) {
        const up = Math.min(g.level + (p > 0.85 ? 2 : 1), maxUnit(g, seat, side));
        if (up > g.level) return { type: 'raise', side, amount: up };
      }
      const pd = pDbl(lowVal);
      const capD = maxUnit(g, seat, 'double');
      if (lowVal >= 7 && pd > 0.6 && g.raises < MAX_RAISES && capD > g.level && Math.random() < 0.25) {
        return { type: 'raise', side: 'double', amount: Math.min(g.level + 1, capD) };
      }
      return { type: 'call', side };
    }

    return { level: lvl, act };
  }

  /* ---------------------------------------------------------
     복기
     --------------------------------------------------------- */
  function reviewOf(g, seat) {
    return (g.log || []).map((e) => ({
      round: e.round,
      my: e.cards[seat],
      opp: e.cards[other(seat)],
      myDecl: e.decl[seat],
      oppDecl: e.decl[other(seat)],
      winner: e.winner,
      draw: e.draw,
      reason: e.reason,
      pot: e.pot,
      bonus: e.bonus,
      dbl: e.dbl,
      result: e.draw ? 'd' : e.winner === seat ? 'w' : 'l',
    }));
  }

  global.DP = {
    START_CHIPS, ANTE, MAX_RAISES, DOUBLE_BONUS, TURN_MS, SIDES,
    other, sideName, sideShort, backsFor, cardNum, buildDeck,
    createGame, startRound, nextRound, act, autoAction, resolve, maxUnit, toCall, canAct, potTotal,
    publicView, viewFor, describeEntry, reasonText, createAI, reviewOf,
  };
})(typeof window !== 'undefined' ? window : globalThis);
