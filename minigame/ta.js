'use strict';
/* =========================================================
   시간 경매 (Time Auction) — 규칙 엔진 + AI
   · 각자 100초를 들고 시작, 총 7라운드
   · 라운드가 시작할 때 4초 카운트다운 → 그동안 버튼을 잡고 있어야 그 라운드에 참가
     · 카운트다운 중에 떼거나 잡지 않았으면 그 라운드는 참가 불가(미참여)
     · 경매가 시작된 뒤 늦게 누르는 것은 막힌다
   · 카운트다운이 끝나면 보유 시간이 0.1초 단위로 차감되기 시작
   · 라운드에 제한 시간은 없다 — 마지막 입찰자가 손을 뗄 때까지 계속 간다
     · 혼자 남아도 그 사람이 손을 떼기 전에는 낙찰되지 않는다
     · 버티다가 손을 떼면 그 순간 내 입찰이 확정 — 이번 라운드 재입찰 불가
   · 내 남은 시간은 진행 중에 보이지 않는다 (전광판에 경과 시간만)
   · 라운드가 끝나면 '낙찰 시간(XX.X초)'과 '누가 승점을 얻었는지(낙찰자)'만 공개
     · 승점은 진행 중에도 공개(좌석에 표시) — 각자의 남은 시간, 개별 참여/포기 여부만
       게임 종료까지 비공개
     · 유찰이면 '0.1초 동률 — 유찰'만 보인다
   · 가장 많이 쓴 시간이 0.1초 단위로 겹치면 그 라운드는 유찰 (아무도 못 받음)
   · 7라운드 전체가 끝난 최종 화면에서만 승점 · 낙찰 기록 · 남은 시간 · 순위를 공개
   · 7라운드 뒤 승점이 가장 높은 사람 우승 (동률이면 남은 시간이 많은 쪽)
   ========================================================= */
(function (global) {
  const MIN_P = 3, MAX_P = 8;
  const START_MS = 100000;      /* 보유 시간 100초 */
  const ROUNDS = 7;             /* 총 라운드 */
  const INTRO_MS = 4000;        /* 준비 · 4초 카운트다운 */
  /* 라운드 상한 없음 — 마지막 입찰자가 손을 뗄 때까지 계속된다 */
  const ROUND_CAP_MS = 0;       /* (하위 호환용 · 0 = 상한 없음) */
  const LATE_GRACE_MS = 3000;   /* 아무도 잡지 않았을 때 라운드를 닫는 여유 */
  const REVEAL_MS = 3200;       /* 라운드 결과 확인 여유 */
  const TIE_MS = 100;           /* 동일 시간 판정 단위 — 0.1초 */
  const AI_REACT_MS = 520;

  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function q100(ms) { return Math.round(Math.max(0, ms | 0) / TIE_MS) * TIE_MS; }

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
      spent: {},                   /* 이번 라운드에 쓴 시간 (확정값) */
      holding: {},
      armed: {},                   /* 카운트다운 동안 버튼을 잡고 있는 상태 */
      joined: {},                  /* 카운트다운이 끝날 때 잡고 있었는가 — 이번 라운드 참가 자격 */
      holdStart: {},
      frozen: {},
      markAt: {},
      acted: 0,
      introUntil: now + INTRO_MS,
      actUntil: 0,
      graceUntil: 0,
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
      g.spent[s] = 0; g.holding[s] = false; g.armed[s] = false; g.holdStart[s] = 0;
      g.joined[s] = false;
      g.frozen[s] = (g.left[s] | 0) <= 0;   /* 시간이 없는 사람은 이번 라운드 포기 */
      g.markAt[s] = 0;
    });
    g.acted = 0;
    g.result = null;
    g.phase = 'intro';
    g.introUntil = Date.now() + INTRO_MS;
    g.actUntil = 0;
    g.graceUntil = 0;
    g.nextAt = 0;
    g.roundAt = 0;
    return true;
  }

  /** 카운트다운 종료 → 차감 시작. 잡고 있던 사람만 이번 라운드에 참가한다 */
  function beginAuction(g, now) {
    if (!g || g.phase !== 'intro') return false;
    const t = now || Date.now();
    g.phase = 'auction';
    g.introUntil = 0;
    g.roundAt = t;
    g.actUntil = 0;              /* 제한 시간 없음 */
    g.graceUntil = t + LATE_GRACE_MS;
    g.order.forEach((s) => {
      if (g.armed[s]) {
        g.armed[s] = false;
        g.holding[s] = true;
        g.joined[s] = true;      /* 카운트다운을 잡고 넘겼다 → 입찰 자격 */
        g.holdStart[s] = t;      /* 차감은 경매 시작 시각부터 */
        g.acted += 1;
      } else {
        /* 잡지 않았거나 카운트다운 중에 뗀 사람은 이번 라운드 참가 불가 */
        g.joined[s] = false;
      }
    });
    return true;
  }

  function holders(g) { return g.order.filter((s) => g.holding[s]); }
  function liveAll(g) { return g.order.filter((s) => (g.left[s] | 0) > 0); }

  function liveSpent(g, seat, now) {
    if (g.holding[seat]) {
      const t = now || Date.now();
      const cap = g.left[seat] | 0;
      return Math.min(cap, Math.max(0, t - (g.holdStart[seat] || 0)));
    }
    return Math.max(0, (g.spent[seat] | 0));
  }

  /** 버튼을 누른다 — 카운트다운(intro)에서는 대기, 경매 중에는 붙잡기 */
  function press(g, seat, now) {
    if (!g || (g.phase !== 'auction' && g.phase !== 'intro')) return { err: '지금은 입찰 시간이 아닙니다.' };
    if (g.order.indexOf(seat) < 0) return { err: '참가자가 아닙니다.' };
    const t = now || Date.now();
    if ((g.left[seat] | 0) <= 0) return { err: '남은 시간이 없습니다.' };
    if (g.frozen[seat]) return { err: '이번 라운드는 이미 포기했습니다.' };
    if (g.holding[seat]) return { ok: true, already: true };
    if (g.phase === 'intro') {
      g.holding[seat] = true;
      g.armed[seat] = true;
      g.holdStart[seat] = g.introUntil || t;   /* 카운트다운이 끝난 시각부터 차감 */
      return { ok: true, seat, at: t, armed: true };
    }
    /* 경매가 시작된 뒤에는 카운트다운을 잡고 넘긴 사람만 입찰할 수 있다 */
    if (!g.joined[seat]) return { err: '카운트다운에 버튼을 잡고 있지 않아 이번 라운드에는 입찰할 수 없습니다.' };
    g.holding[seat] = true;
    g.armed[seat] = false;
    g.holdStart[seat] = t;
    g.acted += 1;
    return { ok: true, seat, at: t };
  }

  /** 손을 뗀다 — 카운트다운 안이면 포기, 경매 중이면 그 시간으로 확정 */
  function release(g, seat, now, hard) {
    if (!g) return { err: '지금은 입찰 시간이 아닙니다.' };
    if (!g.holding[seat]) return { err: '입찰 중이 아닙니다.' };
    const t = now || Date.now();
    if (g.phase === 'intro' && !hard) {
      /* 카운트다운 안에 손을 떼면 포기 */
      g.holding[seat] = false;
      g.armed[seat] = false;
      g.frozen[seat] = true;
      g.spent[seat] = 0;
      g.markAt[seat] = 0;
      return { ok: true, seat, spent: 0, left: g.left[seat] | 0, fold: true };
    }
    const left = g.left[seat] | 0;
    let spent = Math.max(0, t - (g.holdStart[seat] || 0));
    if (spent > left) spent = left;
    spent = q100(spent);
    g.spent[seat] = spent;
    g.left[seat] = Math.max(0, left - spent);
    g.holding[seat] = false;
    g.armed[seat] = false;
    g.frozen[seat] = true;
    g.markAt[seat] = g.holdStart[seat] + spent;
    return { ok: true, seat, spent, left: g.left[seat], hard: !!hard };
  }

  /** 라운드 종료 판정 */
  function shouldEnd(g, now) {
    if (!g || g.phase !== 'auction') return false;
    const t = now || Date.now();
    const live = liveAll(g);
    if (!live.length) return true;
    /* 살아 있는 모두가 결정했거나, 카운트다운에 참가하지 않아 입찰할 수 없는 상태 */
    if (live.every((s) => g.frozen[s] || !g.joined[s])) return true;
    if (!holders(g).length && t >= (g.graceUntil || 0)) return true;
    return false;
  }

  /** 실시간 진행 — 버티다 시간이 다한 사람을 정리하고 라운드를 닫는다 */
  function tick(g, now) {
    if (!g || g.phase !== 'auction') return null;
    const t = now || Date.now();
    let changed = false;
    g.order.forEach((s) => {
      if (!g.holding[s] || g.armed[s]) return;
      if (t - (g.holdStart[s] || 0) >= (g.left[s] | 0)) {
        release(g, s, (g.holdStart[s] || 0) + (g.left[s] | 0), true);
        changed = true;
      }
    });
    if (shouldEnd(g, t)) {
      holders(g).forEach((s) => {
        if (g.armed[s]) return;
        release(g, s, t, true);
        changed = true;
      });
      resolve(g, t);
      return { ended: true, changed };
    }
    return changed ? { changed: true } : null;
  }

  function resolve(g, now) {
    const t = now || Date.now();
    const cand = g.order.filter((s) => (g.spent[s] | 0) > 0);
    const result = {
      round: g.round, winner: null, spent: {}, points: {}, tie: false, tied: [],
      void: false, at: t,
    };
    g.order.forEach((s) => { result.spent[s] = g.spent[s] | 0; });
    if (cand.length) {
      const bestQ = Math.max.apply(null, cand.map((s) => q100(g.spent[s])));
      const tops = cand.filter((s) => q100(g.spent[s]) === bestQ);
      if (tops.length > 1) {
        /* 0.1초 단위까지 동일 → 유찰. 아무도 승리 표식을 받지 않는다 */
        result.tie = true;
        result.tied = tops.slice();
        result.void = true;
        result.best = bestQ;
      } else {
        result.winner = tops[0];
        result.best = bestQ;
        g.points[tops[0]] = (g.points[tops[0]] | 0) + 1;
      }
    }
    g.order.forEach((s) => { result.points[s] = g.points[s] | 0; });
    g.result = result;
    const lefts = {};
    g.order.forEach((s) => { lefts[s] = g.left[s] | 0; });
    g.log.push({
      round: g.round, winner: result.winner, tie: result.tie, void: result.void,
      tied: result.tied.slice(), best: result.best | 0,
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
      voids: g.log.filter((e) => e.void).length,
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
     AI — 카운트다운에 참여할지, 얼마나 버틸지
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
    /* 라운드 상한이 없으므로 AI 목표는 자기 몫 안에서만 — 판이 늘어지지 않게 한다 */
    const ceil = Math.max(1500, Math.min(left, Math.round(per * 2.2) + 1200));

    const urgent = roundsLeft <= 2 && gap > 0;
    if (lvl === 'easy') {
      if (rnd < 0.2) return Math.round(Math.min(ceil, 500 + Math.random() * 1200));
      return Math.round(Math.min(ceil, per * (0.5 + rnd * 1.0)));
    }
    if (!urgent && rnd < (lvl === 'hard' ? 0.1 : 0.14)) {
      return Math.round(Math.min(ceil, 400 + Math.random() * 900));
    }
    const goChance = urgent ? 0.95 : (lvl === 'hard' ? 0.78 : 0.7);
    if (Math.random() > goChance) return Math.round(Math.min(ceil, Math.max(600, per * (0.15 + Math.random() * 0.2))));
    const base = per * (lvl === 'hard' ? 1.05 : 0.95);
    const swing = per * (lvl === 'hard' ? 0.35 : 0.5);
    let target = base + (Math.random() * 2 - 1) * swing;
    if (lvl === 'easy') target *= 0.85;
    if (roundsLeft === 1) target = Math.max(target, left * 0.6);
    if (urgent) target *= 1.25;
    /* 0.1초 겹침을 피하려고 살짝 어긋난 값으로 — 원작의 '동일 시간 유찰' 대응 */
    target += 30 + Math.round(Math.random() * 70);
    return Math.round(Math.max(600, Math.min(ceil, target)));
  }

  /** 카운트다운에 참여할지 — 가끔 손을 떼고 포기한다 */
  function aiJoin(g, seat, level) {
    const lvl = level || 'normal';
    if ((g.left[seat] | 0) <= 0) return false;
    const roundsLeft = Math.max(1, g.total - g.round + 1);
    const per = (g.left[seat] | 0) / roundsLeft;
    const rnd = Math.random();
    if (lvl === 'easy') return rnd < 0.88;
    if (lvl === 'hard') return per > 900 ? rnd < 0.97 : rnd < 0.8;
    return rnd < 0.93;
  }

  function aiReact(level) {
    const lvl = level || 'normal';
    const base = lvl === 'hard' ? 260 : lvl === 'easy' ? 700 : 460;
    return Math.round(base + Math.random() * 420);
  }

  /* ---------------------------------------------------------
     뷰 — 남은 시간·참여 여부·개별 사용 시간은 끝까지 숨긴다
     · 승점(points)은 진행 중에도 공개한다 (a35)
     · 라운드 종료 직후에는 낙찰 시간과 낙찰자만 추가로 공개
     · 7라운드가 모두 끝난 최종 화면에서 남은 시간·전부 공개된다
     --------------------------------------------------------- */
  function publicView(g, opts) {
    if (!g) return null;
    const o = opts || {};
    const now = o.now || Date.now();
    const seat = o.seat || null;
    const mine = seat && g.order.indexOf(seat) >= 0 ? seat : null;
    const finished = g.phase === 'over';
    const reveal = g.phase === 'reveal' || finished;
    const holding = {}, frozen = {};
    g.order.forEach((s) => {
      if (s === mine) { holding[s] = !!g.holding[s]; frozen[s] = !!g.frozen[s]; }
      else { holding[s] = false; frozen[s] = false; }
    });
    const spent = {}, lefts = {};
    if (finished) {
      g.order.forEach((s) => {
        lefts[s] = g.left[s] | 0;
        spent[s] = Math.max(0, START_MS - (g.left[s] | 0));
      });
    }
    return {
      phase: g.phase, round: g.round, total: g.total,
      order: g.order.slice(), names: Object.assign({}, g.names),
      points: Object.assign({}, g.points),
      holding, frozen,
      spent: finished ? spent : null,
      lefts: finished ? lefts : null,
      mySeat: mine,
      myLeft: finished && mine ? (g.left[mine] | 0) : null,
      mySpent: finished && mine ? Math.max(0, START_MS - (g.left[mine] | 0)) : null,
      myHolding: mine ? !!g.holding[mine] : false,
      myJoined: mine ? !!g.joined[mine] : false,
      noCap: true,               /* 라운드 제한 시간 없음 */
      myArmed: mine ? !!g.armed[mine] : false,
      myFrozen: mine ? !!g.frozen[mine] : false,
      canPress: !!(mine && (g.phase === 'auction' || g.phase === 'intro')
        && !g.holding[mine] && !g.frozen[mine] && (g.left[mine] | 0) > 0
        && (g.phase === 'intro' || g.joined[mine])),
      introMs: g.introUntil ? Math.max(0, g.introUntil - now) : 0,
      capMs: 0,
      nextMs: g.nextAt ? Math.max(0, g.nextAt - now) : 0,
      roundMs: g.phase === 'auction' ? Math.max(0, now - (g.roundAt || now)) : (reveal && g.result ? (g.result.best | 0) : 0),
      result: g.result ? {
        round: g.result.round,
        /* 공개: 이번 라운드 낙찰 시간과 낙찰자(승점을 얻은 사람) — 남은 시간은 비공개 */
        best: g.result.best | 0,
        tie: !!g.result.tie, void: !!g.result.void,
        winner: reveal ? g.result.winner : null,
        spent: finished ? Object.assign({}, g.result.spent) : {},
        points: finished ? Object.assign({}, g.result.points) : {},
        tied: finished ? (g.result.tied || []).slice() : [],
      } : null,
      log: g.log.map((e) => (finished
        ? {
          round: e.round, winner: e.winner, tie: !!e.tie, void: !!e.void,
          tied: (e.tied || []).slice(), best: e.best | 0,
          spent: Object.assign({}, e.spent),
          points: Object.assign({}, e.points || {}),
          left: Object.assign({}, e.left || {}),
        }
        : {
          round: e.round, void: !!e.void, tie: !!e.tie, best: e.best | 0,
          winner: e.winner || null, tied: [], spent: {}, points: {}, left: {},
        })),
      over: g.over,
      startMs: START_MS,
      now,
      startedAt: g.startedAt,
    };
  }

  global.TA = {
    MIN_P, MAX_P, START_MS, ROUNDS, INTRO_MS, ROUND_CAP_MS, REVEAL_MS, AI_REACT_MS,
    TIE_MS, LATE_GRACE_MS,
    createGame, startRound, beginAuction, press, release, liveSpent, holders, liveAll,
    shouldEnd, tick, resolve, nextRound, finish, aiTarget, aiJoin, aiReact, publicView, shuffle, q100,
  };
})(typeof window !== 'undefined' ? window : globalThis);
