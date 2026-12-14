'use strict';
/* =========================================================
   흑과 백 (Black & White) — 규칙 엔진 + AI
   · 타일 0~8 (짝수 = 흑 5장 / 홀수 = 백 4장)
   · 선(先)이 비공개로 1장 → 후(後)는 선의 타일 색만 보고 1장 선택
   · 숫자는 공개하지 않고 승/패/무만 공개 · 큰 숫자 승점 +1
   · 특수룰: 0은 8을 이긴다 ("0으로 8 잡기")
   · 5승 선점 조기 승리, 9라운드 종료 시 승점 우위
   ========================================================= */
(function (global) {
  const TILES = [0, 1, 2, 3, 4, 5, 6, 7, 8];
  const WIN_TARGET = 5;
  const MAX_ROUND = 9;

  const colorOf = (t) => (Number(t) % 2 === 0 ? 'black' : 'white');
  const colorName = (c) => (c === 'black' ? '흑' : '백');
  const other = (s) => (s === 'p1' ? 'p2' : 'p1');

  /** a와 b 중 누가 이기는가. 'a' | 'b' | 'draw' */
  function beats(a, b) {
    if (a === b) return 'draw';
    if (a === 0 && b === 8) return 'a';
    if (b === 0 && a === 8) return 'b';
    return a > b ? 'a' : 'b';
  }

  function createGame(firstLead) {
    const lead = firstLead === 'p2' ? 'p2' : 'p1';
    return {
      lead,
      round: 1,
      scores: { p1: 0, p2: 0 },
      tiles: { p1: TILES.slice(), p2: TILES.slice() },
      log: [],
      pending: null,
      phase: 'open',   // open | leading | over
      over: null,
    };
  }

  function playLead(g, tile) {
    if (g.phase !== 'open') return { err: '지금은 타일을 낼 수 없습니다.' };
    const t = Number(tile);
    if (!g.tiles[g.lead].includes(t)) return { err: '가지고 있지 않은 타일입니다.' };
    g.tiles[g.lead] = g.tiles[g.lead].filter((x) => x !== t);
    g.pending = { tile: t, color: colorOf(t), seat: g.lead };
    g.phase = 'leading';
    return { ok: true, color: colorOf(t) };
  }

  function playFollow(g, tile) {
    if (g.phase !== 'leading' || !g.pending) return { err: '아직 선이 타일을 내지 않았습니다.' };
    const follower = other(g.lead);
    const t = Number(tile);
    if (!g.tiles[follower].includes(t)) return { err: '가지고 있지 않은 타일입니다.' };
    g.tiles[follower] = g.tiles[follower].filter((x) => x !== t);
    const leadT = g.pending.tile;
    const r = beats(leadT, t);
    let winner = null;
    if (r === 'a') winner = g.lead;
    else if (r === 'b') winner = follower;
    if (winner) g.scores[winner] += 1;
    const entry = {
      round: g.round,
      leadSeat: g.lead,
      leadTile: leadT,
      followTile: t,
      leadColor: g.pending.color,
      followColor: colorOf(t),
      winner,                       // null = 무승부
      nextLead: winner || g.lead,   // 무승부면 선 유지
      zeroCatch: leadT === 0 && t === 8,     // 선의 0이 후의 8을 잡음
      zeroCaught: leadT === 8 && t === 0,    // 선의 8이 후의 0에 잡힘
      at: Date.now(),
    };
    g.log.push(entry);
    g.pending = null;
    if (!resolveEnd(g)) {
      g.lead = entry.nextLead;
      g.round += 1;
      g.phase = 'open';
    }
    return { ok: true, entry, over: g.over };
  }

  function resolveEnd(g) {
    const s = g.scores;
    if (s.p1 >= WIN_TARGET || s.p2 >= WIN_TARGET) {
      g.phase = 'over';
      g.over = { winner: s.p1 > s.p2 ? 'p1' : 'p2', reason: 'early', scores: { p1: s.p1, p2: s.p2 } };
      return true;
    }
    if (g.round >= MAX_ROUND) {
      g.phase = 'over';
      g.over = {
        winner: s.p1 === s.p2 ? 'draw' : (s.p1 > s.p2 ? 'p1' : 'p2'),
        reason: 'rounds',
        scores: { p1: s.p1, p2: s.p2 },
      };
      return true;
    }
    const left = MAX_ROUND - g.round;
    if (Math.abs(s.p1 - s.p2) > left) {
      g.phase = 'over';
      g.over = { winner: s.p1 > s.p2 ? 'p1' : 'p2', reason: 'decided', scores: { p1: s.p1, p2: s.p2 } };
      return true;
    }
    return false;
  }

  /** 결과 한 줄 설명 (공개 정보만 사용) */
  function describe(g, entry, mySeat) {
    const mine = entry.winner === mySeat;
    if (!entry.winner) return '무승부';
    return mine ? '승리' : '패배';
  }

  /* =========================================================
     AI — 상대의 남은 타일과 이전 라운드 승패를 추론해 수를 고른다
     ========================================================= */
  function createAI(level) {
    const lvl = ['easy', 'normal', 'hard'].includes(level) ? level : 'normal';
    /* 상대가 아직 들고 있을 확률(기대 장수) — 9장에서 시작해 관측마다 1장씩 줄어든다 */
    let w = TILES.map(() => 1);

    function pickRandom(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

    function possible(t, myTile, rel) {
      if (rel === 'draw') return t === myTile;
      if (rel === 'win') return t < myTile || (myTile === 0 && t === 8);
      return t > myTile || (myTile === 8 && t === 0);
    }

    /**
     * 관측 반영
     * @param myTile 상대가 낸 것과 맞붙은 내 타일
     * @param rel    'win' | 'lose' | 'draw' — 내 기준 라운드 결과
     * @param color  상대가 낸 타일의 색(후로서 봤을 때만) 또는 null
     */
    function observe(myTile, rel, color) {
      let cands = TILES.filter((t) => w[t] > 1e-9 && possible(t, myTile, rel) && (!color || colorOf(t) === color));
      if (!cands.length) cands = TILES.filter((t) => w[t] > 1e-9 && possible(t, myTile, rel));
      if (!cands.length) cands = TILES.filter((t) => w[t] > 1e-9);
      if (!cands.length) return;
      const total = cands.reduce((a, t) => a + w[t], 0) || 1;
      for (const t of cands) w[t] = Math.max(0, w[t] - w[t] / total);
      /* 합이 음수 오차로 흔들리지 않게 */
      w = w.map((v) => Math.max(0, v));
    }

    function remainingWeight() { return w.reduce((a, b) => a + b, 0); }

    /** 상대가 색 c의 타일을 냈다고 볼 때, 그 타일 숫자의 분포 */
    function colorPool(color) {
      const pool = TILES.filter((t) => colorOf(t) === color && w[t] > 1e-9);
      const total = pool.reduce((a, t) => a + w[t], 0);
      if (!total) return TILES.filter((t) => colorOf(t) === color).map((t) => ({ t, p: 1 / (color === 'black' ? 5 : 4) }));
      return pool.map((t) => ({ t, p: w[t] / total }));
    }

    function oppTiles() {
      const list = TILES.filter((t) => w[t] > 1e-9);
      const total = list.reduce((a, t) => a + w[t], 0) || 1;
      return list.map((t) => ({ t, p: w[t] / total }));
    }

    /** 후(後)로서 고르기 — 선의 색만 보고 최선의 한 장 */
    function pickFollow(myTiles, leadColor) {
      if (!myTiles.length) return null;
      if (lvl === 'easy') return pickRandom(myTiles);
      const pool = colorPool(leadColor);
      let best = null;
      for (const t of myTiles) {
        let win = 0, draw = 0, lose = 0;
        for (const { t: o, p } of pool) {
          const r = beats(t, o);
          if (r === 'draw') draw += p;
          else if (r === 'a') win += p;
          else lose += p;
        }
        let ev = win - lose + 0.06 * draw;
        if (lvl === 'hard') ev -= 0.008 * t;   /* 큰 수는 뒤로 아낀다 */
        if (lvl === 'normal') ev += (Math.random() - 0.5) * 0.04;
        if (!best || ev > best.ev + 1e-9) best = { t, ev };
      }
      return best ? best.t : pickRandom(myTiles);
    }

    /** 선(先)으로서 고르기 — 상대가 색을 보고 최선으로 응수한다고 보고 계산 */
    function pickLead(myTiles) {
      if (!myTiles.length) return null;
      if (lvl === 'easy') return pickRandom(myTiles);
      let best = null;
      for (const t of myTiles) {
        const c = colorOf(t);
        const mineOfColor = myTiles.filter((x) => colorOf(x) === c);
        /* 상대는 내 색 c만 알고, 그 색 중 어느 숫자인지는 모른다 */
        let oppBest = null;
        for (const { t: o } of oppTiles()) {
          let gain = 0;
          for (const i of mineOfColor) {
            const r = beats(o, i);
            gain += r === 'a' ? 1 : (r === 'draw' ? 0 : -1);
          }
          gain /= mineOfColor.length;
          if (!oppBest || gain > oppBest.gain + 1e-9) oppBest = { o, gain };
        }
        const o = oppBest ? oppBest.o : 4;
        const r = beats(t, o);
        let ev = r === 'a' ? 1 : (r === 'draw' ? 0 : -1);
        ev -= 0.02 * t;                 /* 큰 수를 아끼는 편이 낫다 */
        if (lvl === 'normal') ev += (Math.random() - 0.5) * 0.03;
        if (lvl === 'hard') ev += 0.15 * (remainingWeight() / 9);  /* 남은 판에서는 확실한 승리 선호 */
        if (!best || ev > best.ev + 1e-9) best = { t, ev };
      }
      return best ? best.t : pickRandom(myTiles);
    }

    return { level: lvl, observe, pickLead, pickFollow, weights: () => w.slice() };
  }

  global.BW = {
    TILES, WIN_TARGET, MAX_ROUND, colorOf, colorName, other, beats,
    createGame, playLead, playFollow, resolveEnd, describe, createAI,
  };
})(typeof window !== 'undefined' ? window : globalThis);
