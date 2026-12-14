'use strict';
/* =========================================================
   시간 경매 (Time Auction) — 규칙 엔진 + AI
   · 각자 120초(2분)를 들고 시작, 총 8라운드
   · 매 라운드 "ROUND N" 3초 카운트다운 뒤 경매 시작
   · "입찰" 버튼을 누르고 버티는 동안 내 시간이 실시간으로 깎인다
   · 손을 떼면 그 순간 내 입찰이 확정 — 이번 라운드 재입찰 불가
   · 남은 시간이 0이 되면 자동 종료
   · 다른 사람은 '입찰 중 / 포기' 상태만 보이고, 남은 시간·입찰 시간은 비공개
   · 모두가 손을 떼면(또는 라운드 제한 시간 종료) 이번 라운드에서
     가장 많은 시간을 쓴 사람이 승점 1점 (같으면 먼저 그 시간에 도달한 사람)
   · 8라운드 뒤 승점이 가장 높은 사람 우승 (동률이면 남은 시간이 많은 쪽)
   ========================================================= */
(function (global) {
  const MIN_P = 3, MAX_P = 8;
  const START_MS = 120000;      /* 보유 시간 120초 */
  const ROUNDS = 8;             /* 총 라운드 */
  const INTRO_MS = 3000;        /* ROUND 인트로 · 3초 카운트다운 */
  const ROUND_CAP_MS = 18000;   /* 한 라운드 최대 길이 — 넘으면 자동 마감 */
  const REVEAL_MS = 2600;       /* 라운드 결과 확인 여유 */
  const AI_REACT_MS = 520;      /* AI가 버튼을 누르기까지 */

  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function createGame(seats, opts) {
    const o = opts || {};
    const list = (Array.isArray(seats) ? seats : []).slice(0, MAX_P);
    const now = Date.now();
    const names = {}, left = {}, points = {};
    list.forEach((s) => { names[s.seat] = s.nick || s.seat; left[s.seat] = START_MS; points[s.seat] = 0; });
    const g = {
      phase: 'intro',              /* intro | auction | reveal | over */
      round: 0,
      total: o.rounds || ROUNDS,
      order: list.map((s) => s.seat),
      names, left, points,
      spent: {},                   /* 이번 라운드에 쓴 시간 */
      holding: {},
      holdStart: {},
      frozen: {},
      markAt: {},                  /* 손을 뗀 시각 — 동률 판정용 */
      acted: 0,                    /* 이번 라운드에 한 번이라도 누른 사람 수 */
      introUntil: now + INTRO_MS,
      actUntil: 0,
      nextAt: 0,
      roundAt: 0,
      result: null,
      log: [],
      over: null,
      startedAt: now,
    };
    startRound(g, true);
    return g;
  }

  function startRound(g, first) {
    if (!g || g.over) return false;
    if (!first) {
      if (g.round >= g.total) return finish(g);
      const alive = g.order.filter((s) => (g.left[s] | 0) > 0);
      if (!alive.length) return finish(g);
    }
    g.round += 1;
    g.order.forEach((s) => {
      g.spent[s] = 0; g.holding[s] = false; g.holdStart[s] = 0;
      g.frozen[s] = (g.left[s] | 0) <= 0;   /* 시간이 없는 사람은 처음부터 포기 */
      g.markAt[s] = 0;
    });
    g.acted = 0;
    g.result = null;
    g.phase = 'intro';
    g.introUntil = Date.now() + INTRO_MS;
    g.actUntil = 0;
    g.nextAt = 0;
    g.roundAt = 0;
    return true;
  }

  function beginAuction(g, now) {
    if (!g || g.phase !== 'intro') return false;
    const t = now || Date.now();
    g.phase = 'auction';
    g.introUntil = 0;
    g.roundAt = t;
    g.actUntil = t + ROUND_CAP_MS;
    return true;
  }

  function holders(g) { return g.order.filter((s) => g.holding[s]); }

  function liveSpent(g, seat, now) {
    if (g.holding[seat]) {
      const t = now || Date.now();
      const cap = g.left[seat] | 0;
      return Math.min(cap, Math.max(0, t - (g.holdStart[seat] || 0)));
    }
    return Math.max(0, (g.spent[seat] | 0));
  }

  function press(g, seat, now) {
    if (!g || g.phase !== 'auction') return { err: '지금은 입찰 시간이 아닙니다.' };
    if (g.order.indexOf(seat) < 0) return { err: '참가자가 아닙니다.' };
    const t = now || Date.now();
    if (t >= g.actUntil) return { err: '이번 라운드 입찰이 끝났습니다.' };
    if ((g.left[seat] | 0) <= 0) return { err: '남은 시간이 없습니다.' };
    if (g.frozen[seat]) return { err: '이번 라운드는 이미 손을 뗐습니다.' };
    if (g.holding[seat]) return { ok: true, already: true };
    g.holding[seat] = true;
    g.holdStart[seat] = t;
    g.acted += 1;
    return { ok: true, seat, at: t };
  }

  function release(g, seat, now, hard) {
    if (!g || !g.holding[seat]) return { err: '입찰 중이 아닙니다.' };
    const t = now || Date.now();
    const left = g.left[seat] | 0;
    let spent = Math.max(0, t - (g.holdStart[seat] || 0));
    if (spent > left) spent = left;
    g.spent[seat] = spent;
    g.left[seat] = Math.max(0, left - spent);
    g.holding[seat] = false;
    g.frozen[seat] = true;
    g.markAt[seat] = g.holdStart[seat] + spent;   /* 그 시간에 도달한 시각 */
    return { ok: true, seat, spent, left: g.left[seat], hard: !!hard };
  }

  /** 라운드 종료 판정 — 모두 손을 뗐거나, 제한 시간이 지났거나, 전원 시간 소진 */
  function shouldEnd(g, now) {
    if (!g || g.phase !== 'auction') return false;
    const t = now || Date.now();
    if (holders(g).length > 0) return t >= g.actUntil;
    if (g.acted > 0) return true;
    return t >= g.actUntil;
  }

  /** 실시간 진행 — 손을 뗀 사람 · 시간이 다한 사람을 정리하고 라운드를 닫는다 */
  function tick(g, now) {
    if (!g || g.phase !== 'auction') return null;
    const t = now || Date.now();
    let changed = false;
    g.order.forEach((s) => {
      if (!g.holding[s]) return;
      if (t - (g.holdStart[s] || 0) >= (g.left[s] | 0)) {
        release(g, s, (g.holdStart[s] || 0) + (g.left[s] | 0), true);
        changed = true;
      }
    });
    if (shouldEnd(g, t)) {
      /* 제한 시간이 지났는데 아직 버티는 사람이 있으면 그 시점에서 전원 마감 */
      holders(g).forEach((s) => { release(g, s, g.actUntil, true); changed = true; });
      resolve(g, t);
      return { ended: true, changed };
    }
    return changed ? { changed: true } : null;
  }

  function resolve(g, now) {
    const t = now || Date.now();
    const cand = g.order.filter((s) => (g.spent[s] | 0) > 0);
    let result = { round: g.round, winner: null, spent: {}, points: {}, tie: false, at: t };
    g.order.forEach((s) => { result.spent[s] = g.spent[s] | 0; });
    if (cand.length) {
      cand.sort((a, b) => (g.spent[b] - g.spent[a])
        || ((g.markAt[a] || 0) - (g.markAt[b] || 0))
        || (g.order.indexOf(a) - g.order.indexOf(b)));
      const best = g.spent[cand[0]] | 0;
      const winners = cand.filter((s) => (g.spent[s] | 0) === best);
      result.winner = cand[0];
      result.tie = winners.length > 1;
      result.tied = winners;
      g.points[cand[0]] = (g.points[cand[0]] | 0) + 1;
    }
    g.order.forEach((s) => { result.points[s] = g.points[s] | 0; });
    g.result = result;
    const lefts = {};
    g.order.forEach((s) => { lefts[s] = g.left[s] | 0; });
    g.log.push({
      round: g.round, winner: result.winner, tie: result.tie,
      spent: Object.assign({}, result.spent), points: Object.assign({}, result.points),
      left: lefts,
    });
    g.phase = 'reveal';
    g.actUntil = 0;
    g.nextAt = t + REVEAL_MS;
    return result;
  }

  function nextRound(g, now) {
    if (!g || g.phase !== 'reveal') return false;
    const t = now || Date.now();
    if (g.nextAt && t < g.nextAt) return false;
    if (g.round >= g.total) return finish(g);
    if (!g.order.some((s) => (g.left[s] | 0) > 0)) return finish(g);
    return startRound(g, false);
  }

  function finish(g) {
    if (!g || g.over) return false;
    g.phase = 'over';
    g.actUntil = 0;
    g.nextAt = 0;
    const rows = g.order.map((seat) => ({
      seat, nick: g.names[seat] || seat,
      points: g.points[seat] | 0,
      left: g.left[seat] | 0,
      used: START_MS - (g.left[seat] | 0),
      wins: g.log.filter((e) => e.winner === seat).length,
    }));
    rows.sort((a, b) => (b.points - a.points) || (b.left - a.left)
      || (g.order.indexOf(a.seat) - g.order.indexOf(b.seat)));
    let rank = 0, prev = null;
    rows.forEach((r, i) => {
      const key = r.points + ':' + r.left;
      if (prev == null || key !== prev) { rank = i + 1; prev = key; }
      r.rank = rank;
    });
    g.over = { ranking: rows, rounds: g.round, reason: 'rounds', total: g.total };
    return true;
  }

  /* ---------------------------------------------------------
     AI — 이번 라운드에 얼마를 쓸지, 언제 손을 뗄지
     --------------------------------------------------------- */
  function aiTarget(g, seat, level) {
    const lvl = level || 'normal';
    const left = g.left[seat] | 0;
    if (left <= 0) return 0;
    const roundsLeft = Math.max(1, g.total - g.round + 1);
    const per = left / roundsLeft;
    const myPts = g.points[seat] | 0;
    const best = Math.max.apply(null, g.order.map((s) => g.points[s] | 0));
    const gap = best - myPts;
    const rnd = Math.random();
    const ceil = Math.max(1200, Math.min(left, ROUND_CAP_MS - 600));

    /* 남은 라운드가 적고 점수가 뒤져 있으면 크게 건다 */
    const urgent = roundsLeft <= 2 && gap > 0;
    if (lvl === 'easy') {
      if (rnd < 0.2) return Math.round(Math.min(ceil, 500 + Math.random() * 1200));
      return Math.round(Math.min(ceil, per * (0.5 + rnd * 1.0)));
    }
    /* 아주 짧게 눌렀다 떼는 블러프 — 그래도 0은 아니다 */
    if (!urgent && rnd < (lvl === 'hard' ? 0.1 : 0.14)) {
      return Math.round(Math.min(ceil, 400 + Math.random() * 900));
    }
    /* 이번 라운드를 노릴지 — 지더라도 최소한의 응찰은 한다 */
    const goChance = urgent ? 0.95 : (lvl === 'hard' ? 0.78 : 0.7);
    if (Math.random() > goChance) {
      return Math.round(Math.min(ceil, Math.max(600, per * (0.15 + Math.random() * 0.2))));
    }
    const base = per * (lvl === 'hard' ? 1.05 : 0.95);
    const swing = per * (lvl === 'hard' ? 0.35 : 0.5);
    let target = base + (Math.random() * 2 - 1) * swing;
    if (lvl === 'easy') target *= 0.85;
    /* 마지막 한 라운드는 남은 시간을 최대한 활용 */
    if (roundsLeft === 1) target = Math.max(target, left * 0.6);
    if (urgent) target *= 1.25;
    return Math.round(Math.max(600, Math.min(ceil, target)));
  }

  /** AI 반응 지연 — 누르기까지의 시간 */
  function aiReact(level) {
    const lvl = level || 'normal';
    const base = lvl === 'hard' ? 260 : lvl === 'easy' ? 700 : 460;
    return Math.round(base + Math.random() * 420);
  }

  /* ---------------------------------------------------------
     뷰 — 남의 시간은 숨긴다
     --------------------------------------------------------- */
  function publicView(g, opts) {
    if (!g) return null;
    const o = opts || {};
    const now = o.now || Date.now();
    const seat = o.seat || null;
    const reveal = g.phase === 'reveal' || g.phase === 'over';
    const holding = {}, frozen = {}, spent = {}, lefts = {};
    g.order.forEach((s) => {
      holding[s] = !!g.holding[s];
      frozen[s] = !!g.frozen[s];
      if (reveal) { spent[s] = g.spent[s] | 0; lefts[s] = g.left[s] | 0; }
    });
    return {
      phase: g.phase, round: g.round, total: g.total,
      order: g.order.slice(), names: Object.assign({}, g.names),
      points: Object.assign({}, g.points),
      holding, frozen,
      spent: reveal ? spent : null,
      lefts: reveal ? lefts : null,
      mySeat: seat,
      myLeft: seat ? Math.max(0, (g.left[seat] | 0) - (g.holding[seat] ? liveSpent(g, seat, now) : 0)) : null,
      mySpent: seat ? liveSpent(g, seat, now) : null,
      myHolding: seat ? !!g.holding[seat] : false,
      myFrozen: seat ? !!g.frozen[seat] : false,
      canPress: !!(seat && g.phase === 'auction' && !g.holding[seat] && !g.frozen[seat] && (g.left[seat] | 0) > 0),
      introMs: g.introUntil ? Math.max(0, g.introUntil - now) : 0,
      capMs: g.actUntil ? Math.max(0, g.actUntil - now) : 0,
      nextMs: g.nextAt ? Math.max(0, g.nextAt - now) : 0,
      roundMs: g.roundAt ? Math.max(0, now - g.roundAt) : 0,
      result: g.result ? {
        round: g.result.round, winner: g.result.winner, tie: !!g.result.tie,
        tied: (g.result.tied || []).slice(),
        spent: Object.assign({}, g.result.spent),
        points: Object.assign({}, g.result.points),
      } : null,
      log: g.log.map((e) => ({
        round: e.round, winner: e.winner, tie: !!e.tie,
        spent: Object.assign({}, e.spent),
        points: Object.assign({}, e.points || {}),
        left: Object.assign({}, e.left || {}),
      })),
      over: g.over,
      startMs: START_MS,
      now,
      startedAt: g.startedAt,
    };
  }

  global.TA = {
    MIN_P, MAX_P, START_MS, ROUNDS, INTRO_MS, ROUND_CAP_MS, REVEAL_MS, AI_REACT_MS,
    createGame, startRound, beginAuction, press, release, liveSpent, holders,
    shouldEnd, tick, resolve, nextRound, finish, aiTarget, aiReact, publicView, shuffle,
  };
})(typeof window !== 'undefined' ? window : globalThis);
