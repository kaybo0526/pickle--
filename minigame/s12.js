'use strict';
/* =========================================================
   십이장기 (十二將棋) — 《더 지니어스》 정식 규칙 엔진 + AI
   · 3×4 보드 (위 = 상대 진영, 아래 = 내 진영)
   · 말 4종: 왕(8방향 1칸) · 장(상하좌우 1칸) · 상(대각선 1칸) · 자(앞 1칸 → 끝줄에서 후로 승격)
   · 후(侯): 뒤 대각선 2방향만 빼고 6방향 1칸
   · 포로 재사용: 잡은 말(후는 자로 환원)을 내 턴에 빈 칸에 내려놓기 (상대 본진 3칸은 불가)
   · 승리: ① 상대 왕 포획 ② 내 왕이 상대 본진 끝줄에서 한 턴(상대 응수) 살아남으면 트라이 승리
   ========================================================= */
(function (global) {
  const W = 3, H = 4, N = 12;
  const rowOf = (i) => Math.floor(i / W);
  const colOf = (i) => i % W;
  const idx = (r, c) => r * W + c;
  const inBoard = (r, c) => r >= 0 && r < H && c >= 0 && c < W;
  const other = (s) => (s === 'p1' ? 'p2' : 'p1');

  /* p1 = 아래(내 진영 2·3행) / p2 = 위(상대 진영 0·1행) */
  const HOME_ROW = { p1: 3, p2: 0 };
  const GOAL_ROW = { p1: 0, p2: 3 };   /* 상대 진영 끝줄 = 트라이·승격 줄 */
  /* 화면에는 한자를 쓴다 — 王 · 將 · 相 · 子 · 侯 */
  const HANJA = { king: '王', jang: '將', sang: '相', ja: '子', hu: '侯' };
  const KR = { king: '왕', jang: '장', sang: '상', ja: '자', hu: '후' };
  const NAME = HANJA;   /* 기존 호출부 호환 — 표기는 한자 */
  const ORDER = ['king', 'hu', 'jang', 'sang', 'ja'];
  const VALUE = { king: 1200, hu: 62, jang: 45, sang: 38, ja: 22 };

  const ORTH = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const DIAG = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  const ALL8 = ORTH.concat(DIAG);

  function dirsFor(piece, seat) {
    if (piece === 'king') return ALL8;
    if (piece === 'jang') return ORTH;
    if (piece === 'sang') return DIAG;
    if (piece === 'ja') return seat === 'p1' ? [[-1, 0]] : [[1, 0]];
    if (piece === 'hu') {
      const back = seat === 'p1' ? [[1, -1], [1, 1]] : [[-1, -1], [-1, 1]];
      return ALL8.filter((d) => !back.some((b) => b[0] === d[0] && b[1] === d[1]));
    }
    return [];
  }

  function createGame(firstSeat) {
    const board = new Array(N).fill(null);
    board[idx(3, 0)] = { o: 'p1', p: 'sang' };
    board[idx(3, 1)] = { o: 'p1', p: 'king' };
    board[idx(3, 2)] = { o: 'p1', p: 'jang' };
    board[idx(2, 1)] = { o: 'p1', p: 'ja' };
    board[idx(0, 0)] = { o: 'p2', p: 'jang' };
    board[idx(0, 1)] = { o: 'p2', p: 'king' };
    board[idx(0, 2)] = { o: 'p2', p: 'sang' };
    board[idx(1, 1)] = { o: 'p2', p: 'ja' };
    return {
      board,
      turn: firstSeat === 'p2' ? 'p2' : 'p1',
      captured: { p1: [], p2: [] },
      over: null,
      trySeat: null,        /* 지금 끝줄에 올라가 한 턴을 버티면 이기는 쪽 */
      ply: 0,
      log: [],
    };
  }

  function cloneState(s) {
    return {
      board: s.board.map((c) => (c ? { o: c.o, p: c.p } : null)),
      turn: s.turn,
      captured: {
        p1: (s.captured && Array.isArray(s.captured.p1)) ? s.captured.p1.slice() : [],
        p2: (s.captured && Array.isArray(s.captured.p2)) ? s.captured.p2.slice() : [],
      },
      over: s.over ? { winner: s.over.winner, reason: s.over.reason } : null,
      trySeat: s.trySeat || null,
      ply: s.ply,
      /* 탐색용 복제본은 수 기록을 따로 갖는다 — 원본 기록을 건드리지 않는다 */
      log: [],
    };
  }

  function findKing(s, seat) {
    for (let i = 0; i < N; i++) {
      const c = s.board[i];
      if (c && c.o === seat && c.p === 'king') return i;
    }
    return -1;
  }

  /** 말 하나가 갈 수 있는 칸 목록 */
  function movesOfPiece(s, from) {
    const cell = s.board[from];
    if (!cell) return [];
    const out = [];
    for (const [dr, dc] of dirsFor(cell.p, cell.o)) {
      const r = rowOf(from) + dr, c = colOf(from) + dc;
      if (!inBoard(r, c)) continue;
      const to = idx(r, c);
      const t = s.board[to];
      if (t && t.o === cell.o) continue;
      out.push({ type: 'move', from, to, piece: cell.p, capture: t ? t.p : null });
    }
    return out;
  }

  /** 내 턴에 둘 수 있는 모든 수 — 이동 + 포로 내려놓기 */
  function legalMoves(s, seat) {
    const who = seat || s.turn;
    if (s.over) return [];
    const out = [];
    for (let i = 0; i < N; i++) {
      const cell = s.board[i];
      if (!cell || cell.o !== who) continue;
      out.push(...movesOfPiece(s, i));
    }
    const goal = GOAL_ROW[who];
    /* v2.3.1 — Firebase 는 빈 배열을 저장하지 않아 상대 화면에서 captured 가 비어 올 수 있다 */
    const pool = (s.captured && Array.isArray(s.captured[who])) ? s.captured[who] : [];
    for (const p of pool) {
      for (let to = 0; to < N; to++) {
        if (s.board[to]) continue;
        if (rowOf(to) === goal) continue;         /* 상대 본진 3칸에는 바로 못 놓는다 */
        out.push({ type: 'drop', to, piece: p, from: -1, capture: null });
      }
    }
    return out;
  }

  /** 그 칸이 bySeat 의 공격을 받는가 */
  function isAttacked(s, target, bySeat) {
    if (target < 0) return false;
    for (let i = 0; i < N; i++) {
      const cell = s.board[i];
      if (!cell || cell.o !== bySeat) continue;
      if (movesOfPiece(s, i).some((m) => m.to === target)) return true;
    }
    return false;
  }

  function inGoalRow(seat, at) { return rowOf(at) === GOAL_ROW[seat]; }

  /**
   * 수를 둔다 (state 를 직접 바꾼다).
   * @returns {{ok:true, entry:object, over:object|null}|{err:string}}
   */
  function applyMove(s, mv) {
    if (s.over) return { err: '경기가 끝났습니다.' };
    if (!mv || typeof mv !== 'object') return { err: '수를 읽을 수 없습니다.' };
    const seat = s.turn;
    const legal = legalMoves(s, seat).some((m) => m.type === mv.type && m.to === mv.to
      && (m.type === 'drop' ? m.piece === mv.piece : m.from === mv.from));
    if (!legal) return { err: '둘 수 없는 수입니다.' };
    let piece, captured = null, promoted = false;
    if (mv.type === 'move') {
      const from = mv.from, to = mv.to;
      piece = s.board[from].p;
      const target = s.board[to];
      if (target) {
        captured = target.p;
        if (target.p === 'king') {
          s.board[from] = null;
          s.board[to] = { o: seat, p: piece };
          s.ply += 1;
          s.over = { winner: seat, reason: 'king' };
          const entry = { n: s.ply, seat, type: 'move', from, to, piece, capture: 'king', promoted: false, check: false, try: false, at: Date.now() };
          s.log.push(entry);
          return { ok: true, entry, over: s.over };
        }
        s.captured[seat].push(target.p === 'hu' ? 'ja' : target.p);   /* 후는 자로 환원 */
      }
      s.board[from] = null;
      if (piece === 'ja' && inGoalRow(seat, to)) { piece = 'hu'; promoted = true; }
      s.board[to] = { o: seat, p: piece };
      mv.to = to;
    } else {
      const i = s.captured[seat].indexOf(mv.piece);
      if (i < 0) return { err: '가지고 있지 않은 말입니다.' };
      s.captured[seat].splice(i, 1);
      piece = mv.piece;
      s.board[mv.to] = { o: seat, p: piece };
    }
    s.ply += 1;

    const opp = other(seat);
    const myKing = findKing(s, seat);
    const oppKing = findKing(s, opp);
    let tryWin = false;
    let tryLose = false;

    /* 트라이 판정 — 직전에 끝줄에 올라간 왕이 상대 응수 뒤에도 살아 있으면 승리 */
    if (s.trySeat && s.trySeat === opp) {
      const k = findKing(s, opp);
      if (k >= 0 && inGoalRow(opp, k)) tryLose = true;
      else s.trySeat = null;
    }
    /* 이번 수로 내 왕이 상대 본진 끝줄에 들어가면 트라이 선언 */
    if (myKing >= 0 && inGoalRow(seat, myKing) && s.trySeat !== seat) s.trySeat = seat;
    /* 이미 올라가 있던 왕이 이번 수에 다른 곳으로 피했으면 트라이 해제 */
    if (s.trySeat === seat && !(myKing >= 0 && inGoalRow(seat, myKing))) s.trySeat = null;

    const check = oppKing >= 0 && isAttacked(s, oppKing, seat);

    const entry = {
      n: s.ply, seat, type: mv.type, from: mv.from == null ? -1 : mv.from, to: mv.to,
      piece, capture: captured, promoted, check, try: s.trySeat === seat, at: Date.now(),
    };
    s.log.push(entry);

    if (tryLose) {
      s.over = { winner: opp, reason: 'try' };
      return { ok: true, entry, over: s.over };
    }
    if (s.trySeat === seat && myKing >= 0 && inGoalRow(seat, myKing)) {
      /* 왕이 끝줄에 도착 — 상대가 이번 턴에 잡지 못하면 다음 수에서 트라이 성공 */
      s.turn = opp;
      const replies = legalMoves(s, opp);
      if (!replies.length) {
        s.over = { winner: seat, reason: 'try' };
        return { ok: true, entry, over: s.over };
      }
      return { ok: true, entry, over: null };
    }

    s.turn = opp;
    const nextMoves = legalMoves(s, opp);
    if (!nextMoves.length) {
      s.over = { winner: seat, reason: 'stuck' };
      return { ok: true, entry, over: s.over };
    }
    return { ok: true, entry, over: null };
  }

  function describeOver(over) {
    if (!over) return '경기 진행 중';
    if (over.reason === 'king') return '왕 포획';
    if (over.reason === 'try') return '트라이 성공';
    if (over.reason === 'stuck') return '상대 둘 수 없음';
    return '경기 종료';
  }

  /* =========================================================
     AI — 알파베타 미니맥스 (난이도별 깊이)
     ========================================================= */
  function materialOf(s, me) {
    let sc = 0;
    for (let i = 0; i < N; i++) {
      const c = s.board[i];
      if (!c) continue;
      sc += (c.o === me ? 1 : -1) * VALUE[c.p];
    }
    const capMe = (s.captured && Array.isArray(s.captured[me])) ? s.captured[me] : [];
    const capOpp = (s.captured && Array.isArray(s.captured[other(me)])) ? s.captured[other(me)] : [];
    for (const p of capMe) sc += VALUE[p] * 0.55;
    for (const p of capOpp) sc -= VALUE[p] * 0.55;
    return sc;
  }

  function evaluate(s, me) {
    if (s.over) return s.over.winner === me ? 99999 : s.over.winner === 'draw' ? 0 : -99999;
    const opp = other(me);
    let sc = materialOf(s, me);
    const myK = findKing(s, me), opK = findKing(s, opp);
    /* 왕이 상대 본진 끝줄에 가까울수록 좋다 */
    if (myK >= 0) {
      const dist = rowOf(myK);
      sc += (3 - dist) * 5;
      if (inGoalRow(me, myK)) sc += 40;
      if (isAttacked(s, myK, opp)) sc -= 55;
    }
    if (opK >= 0) {
      const dist = 3 - rowOf(opK);
      sc -= (3 - dist) * 5;
      if (inGoalRow(opp, opK)) sc -= 40;
      if (isAttacked(s, opK, me)) sc += 30;
    }
    sc += (legalMoves(s, me).length - legalMoves(s, opp).length) * 0.9;
    return sc;
  }

  function orderMoves(s, moves) {
    return moves.map((m) => {
      const cell = m.type === 'move' ? s.board[m.to] : null;
      let v = 0;
      if (cell) v += VALUE[cell.p] * 10 - (m.piece === 'king' ? 0 : VALUE[m.piece]);
      if (m.piece === 'king' && m.type === 'move' && inGoalRow(s.turn, m.to)) v += 80;
      return { m, v };
    }).sort((a, b) => b.v - a.v).map((x) => x.m);
  }

  function search(s, depth, alpha, beta, me, deadline) {
    if (s.over || depth <= 0) return evaluate(s, me);
    if (Date.now() > deadline) return evaluate(s, me);
    const moves = orderMoves(s, legalMoves(s, s.turn));
    if (!moves.length) return evaluate(s, me);
    const maxing = s.turn === me;
    let best = maxing ? -1e9 : 1e9;
    for (const m of moves) {
      const next = cloneState(s);
      applyMove(next, m);
      const v = search(next, depth - 1, alpha, beta, me, deadline);
      if (maxing) {
        if (v > best) best = v;
        if (best > alpha) alpha = best;
      } else {
        if (v < best) best = v;
        if (best < beta) beta = best;
      }
      if (beta <= alpha) break;
    }
    return best;
  }

  function pickMove(s, level) {
    const lvl = ['easy', 'normal', 'hard'].includes(level) ? level : 'normal';
    const seat = s.turn;
    const moves = legalMoves(s, seat);
    if (!moves.length) return null;
    if (lvl === 'easy' && Math.random() < 0.6) {
      const safe = moves.filter((m) => {
        if (m.type !== 'move') return true;
        const cell = m.type === 'move' ? s.board[m.from] : null;
        if (!cell || cell.p !== 'king') return true;
        const next = cloneState(s);
        applyMove(next, m);
        const k = findKing(next, seat);
        return !isAttacked(next, k, other(seat));
      });
      const pool = safe.length ? safe : moves;
      return pool[Math.floor(Math.random() * pool.length)];
    }
    const depth = lvl === 'hard' ? 4 : lvl === 'normal' ? 2 : 1;
    const deadline = Date.now() + (lvl === 'hard' ? 1400 : 700);
    let best = null, bestV = -1e9;
    const ordered = orderMoves(s, moves);
    for (const m of ordered) {
      const next = cloneState(s);
      applyMove(next, m);
      const v = search(next, depth - 1, -1e9, 1e9, seat, deadline) + (Math.random() - 0.5) * 1.2;
      if (v > bestV) { bestV = v; best = m; }
    }
    return best || ordered[0];
  }

  global.S12 = {
    W, H, N, rowOf, colOf, idx, inBoard, other, HOME_ROW, GOAL_ROW, NAME, HANJA, KR, ORDER, VALUE,
    dirsFor, createGame, cloneState, findKing, movesOfPiece, legalMoves, isAttacked, inGoalRow,
    applyMove, describeOver, evaluate, pickMove,
  };
})(typeof window !== 'undefined' ? window : globalThis);
