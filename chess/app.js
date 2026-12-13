import { Chess } from './vendor/chess.js';

/* =========================================================
   데이터
   ========================================================= */
const RAW = window.PUZZLE_DATA;
const THEME_NAMES = RAW.themes;
const PUZZLES = RAW.puzzles.map((r) => ({
  id: r[0],
  fen0: r[1],
  uci: r[2].split(' '),
  side: r[3],
  rating: r[4],
  band: r[5],
  themes: r[6].map((i) => THEME_NAMES[i]),
  from: r[7],
  to: r[8],
  piece: r[9],
  san: r[10],
  master: !!r[11],
  game: r[12],
  opening: r[13],
}));

const THEME_INFO = {
  mateIn1: ['1수 메이트', '한 수로 체크메이트를 만드는 수를 찾으세요.'],
  mateIn2: ['2수 메이트', '상대의 유일한 응수를 계산한 뒤 메이트로 끝내세요.'],
  mateIn3: ['3수 메이트', '상대 응수를 하나씩 지워 가며 메이트로 몰아넣으세요.'],
  mateIn4: ['4수 메이트', '조금 더 긴 메이트 수순입니다.'],
  mateIn5: ['5수 메이트', '긴 메이트 수순 — 첫 수가 결정적입니다.'],
  fork: ['포크', '하나의 기물로 두 개 이상을 동시에 공격하는 수를 찾으세요.'],
  pin: ['핀', '움직이면 뒤의 더 큰 기물이 드러나는 기물을 공격하세요.'],
  skewer: ['스큐어', '큰 기물을 먼저 공격해 비키게 하고 뒤의 기물을 잡으세요.'],
  discoveredAttack: ['디스커버드 어택', '한 기물을 움직여 그 뒤 기물의 공격을 드러내세요.'],
  discoveredCheck: ['디스커버드 체크', '기물을 옮겨 뒤에 있던 기물의 체크를 드러내세요.'],
  doubleCheck: ['더블 체크', '두 기물이 동시에 체크하는 수를 노리세요.'],
  backRankMate: ['백랭크 메이트', '킹이 폰에 갇힌 마지막 랭크를 노리세요.'],
  sacrifice: ['희생', '기물을 내줘도 그보다 큰 것을 얻는 수를 찾으세요.'],
  deflection: ['디플렉션', '수비 기물을 다른 곳으로 유인해 수비를 무너뜨리세요.'],
  attraction: ['어트랙션', '상대 기물을 원하지 않는 칸으로 끌어들이세요.'],
  clearance: ['클리어런스', '내 기물이 지나갈 길을 비우는 수를 찾으세요.'],
  interference: ['인터피어런스', '상대 기물 사이를 막아 연결을 끊으세요.'],
  xRayAttack: ['엑스레이 어택', '기물을 통과해 뒤쪽을 겨냥하는 공격을 활용하세요.'],
  zugzwang: ['추크츠방', '상대가 무엇을 두어도 나빠지는 상황으로 몰아넣으세요.'],
  quietMove: ['조용한 수', '체크도 잡기도 아니지만 결정적인 수를 찾으세요.'],
  defensiveMove: ['수비수', '상대의 위협을 먼저 막는 수를 찾으세요.'],
  hangingPiece: ['매달린 기물', '공짜로 잡을 수 있는 기물을 찾으세요.'],
  trappedPiece: ['갇힌 기물', '도망갈 곳이 없는 기물을 공격하세요.'],
  capturingDefender: ['수비 기물 잡기', '지키고 있는 기물부터 제거하세요.'],
  intermezzo: ['틈새 수', '예상된 응수 대신 강력한 중간 수를 끼워 넣으세요.'],
  advancedPawn: ['전진한 폰', '승격을 노리는 전진 폰을 활용하세요.'],
  promotion: ['프로모션', '폰을 승격시키는 수순을 찾으세요.'],
  underPromotion: ['언더프로모션', '퀸이 아닌 기물로 승격하는 것이 최선입니다.'],
  enPassant: ['앙파상', '앙파상으로 잡는 수를 활용하세요.'],
  castling: ['캐슬링', '캐슬링으로 킹의 안전을 확보하세요.'],
  endgame: ['엔드게임', '기물이 적은 국면의 정확한 수순을 찾으세요.'],
  rookEndgame: ['룩 엔드게임', '룩이 남은 엔드게임의 정확한 수순입니다.'],
  pawnEndgame: ['폰 엔드게임', '폰과 킹만 남은 국면 — 한 수가 승패를 가릅니다.'],
  bishopEndgame: ['비숍 엔드게임', '비숍 엔드게임의 정확한 수순입니다.'],
  knightEndgame: ['나이트 엔드게임', '나이트 엔드게임의 정확한 수순입니다.'],
  queenEndgame: ['퀸 엔드게임', '퀸 엔드게임의 정확한 수순입니다.'],
  queenRookEndgame: ['퀸·룩 엔드게임', '퀸과 룩이 남은 국면의 수순입니다.'],
  opening: ['오프닝 함정', '오프닝에서 자주 나오는 함정 수를 찾으세요.'],
  middlegame: ['중반 전술', '중반전의 전술적 기회를 찾으세요.'],
  kingsideAttack: ['킹사이드 공격', '킹사이드로 몰아치는 공격을 찾으세요.'],
  queensideAttack: ['퀸사이드 공격', '퀸사이드로 몰아치는 공격을 찾으세요.'],
  exposedKing: ['노출된 킹', '킹 주변을 노리는 체크를 찾으세요.'],
  attackingF2F7: ['f2/f7 공격', '가장 약한 f2·f7 칸을 노리세요.'],
  smotheredMate: ['스머더드 메이트', '나이트가 자신의 기물에 갇힌 킹을 메이트합니다.'],
  arabianMate: ['아라비안 메이트', '룩과 나이트가 만드는 메이트 패턴입니다.'],
  anastasiaMate: ['아나스타샤 메이트', '나이트와 룩이 협력하는 메이트 패턴입니다.'],
  bodenMate: ['보덴 메이트', '두 비숍이 만드는 메이트 패턴입니다.'],
  doubleBishopMate: ['더블 비숍 메이트', '두 비숍이 만드는 메이트 패턴입니다.'],
  dovetailMate: ['도브테일 메이트', '퀸이 킹 옆을 지키며 만드는 메이트입니다.'],
  epauletteMate: ['에폴레트 메이트', '킹 양옆 기물이 도망길을 막는 메이트입니다.'],
  operaMate: ['오페라 메이트', '룩과 비숍이 만드는 유명한 메이트 패턴입니다.'],
  hookMate: ['훅 메이트', '룩·나이트·폰이 만드는 메이트 패턴입니다.'],
  cornerMate: ['코너 메이트', '킹을 구석으로 몰아넣고 메이트합니다.'],
  pillsburysMate: ['필스버리 메이트', '두 룩이 랭크를 장악하는 메이트 패턴입니다.'],
  morphysMate: ['모피 메이트', '비숍과 룩이 협력하는 메이트 패턴입니다.'],
  killBoxMate: ['킬박스 메이트', '킹의 도망길을 모두 막고 메이트합니다.'],
  blindSwineMate: ['블라인드 스와인 메이트', '두 룩이 7랭크에서 만드는 메이트입니다.'],
  swallowstailMate: ['스왈로우테일 메이트', '퀸이 킹 뒤에서 만드는 메이트입니다.'],
  triangleMate: ['트라이앵글 메이트', '퀸과 룩이 삼각형을 그리며 메이트합니다.'],
  vukovicMate: ['부코비치 메이트', '룩과 나이트의 협력 메이트입니다.'],
  balestraMate: ['발레스트라 메이트', '퀸과 비숍의 협력 메이트입니다.'],
};

const PIECE_KO = { p: '폰', n: '나이트', b: '비숍', r: '룩', q: '퀸', k: '킹' };
const FILES = 'abcdefgh';

/* =========================================================
   저장소
   ========================================================= */
const SAVE_KEY = 'chessPuzzle.v1';
const DEFAULT_STATS = {
  rating: 400, streak: 0, bestStreak: 0, solved: [], attempts: 0, correct: 0,
  hintsUsed: 0, timeMs: 0, themes: {}, history: [], settings: { sound: true },
};
const clone = (o) => JSON.parse(JSON.stringify(o));
let stats = loadStats();
let solvedSet = new Set(stats.solved);

function loadStats() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return clone(DEFAULT_STATS);
    const s = Object.assign(clone(DEFAULT_STATS), JSON.parse(raw));
    if (!Array.isArray(s.solved)) s.solved = [];
    if (!s.settings) s.settings = { sound: true };
    if (typeof s.rating !== 'number' || !isFinite(s.rating)) s.rating = 400;
    return s;
  } catch (e) {
    return clone(DEFAULT_STATS);
  }
}
function saveStats() {
  try {
    stats.solved = [...solvedSet];
    localStorage.setItem(SAVE_KEY, JSON.stringify(stats));
  } catch (e) { /* 저장 실패는 무시 */ }
}

/* =========================================================
   사운드
   ========================================================= */
const Sound = {
  ctx: null, enabled: stats.settings.sound !== false,
  init() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  },
  tone(freq, dur, { type = 'sine', gain = 0.12, at = 0, to = null } = {}) {
    if (!this.enabled) return;
    this.init();
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + at;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (to) osc.frequency.exponentialRampToValueAtTime(to, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(t0); osc.stop(t0 + dur + 0.02);
  },
  move() { this.tone(340, 0.06, { type: 'triangle', gain: 0.09, to: 250 }); },
  capture() { this.tone(180, 0.12, { type: 'sawtooth', gain: 0.09, to: 110 }); },
  check() { this.tone(880, 0.09, { type: 'square', gain: 0.05 }); this.tone(1320, 0.12, { type: 'square', gain: 0.05, at: 0.08 }); },
  correct() { [523, 659, 784].forEach((f, i) => this.tone(f, 0.18, { type: 'sine', gain: 0.1, at: i * 0.075 })); },
  wrong() { this.tone(240, 0.2, { type: 'sawtooth', gain: 0.08, to: 120 }); },
  levelUp() { [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.22, { type: 'triangle', gain: 0.1, at: i * 0.09 })); },
  setEnabled(v) { this.enabled = v; stats.settings.sound = v; saveStats(); },
};

/* =========================================================
   DOM
   ========================================================= */
const $ = (id) => document.getElementById(id);
const boardEl = $('board'), squaresEl = $('squares'), piecesEl = $('pieces'), marksEl = $('marks');
const promoEl = $('promo'), promoOptions = $('promoOptions');
const statusEl = $('status'), hintbox = $('hintbox'), resultEl = $('result'), metaEl = $('meta');

/* =========================================================
   상태
   ========================================================= */
const S = {
  puzzle: null, chess: null, sol: [], step: 0, hints: 0, wrong: 0,
  done: false, startAt: 0, timer: null, nextTimer: null, aid: null,
  practiceBand: null, review: null, flipOverride: null,
  selected: null, legal: [], recent: [],
};

const bandOf = (r) => Math.min(2500, Math.max(400, Math.floor(r / 100) * 100));
const bandLabel = (b) => (b >= 2500 ? '2500+' : `${b}~${b + 99}`);
const isFlipped = () => (S.flipOverride === null ? S.puzzle && S.puzzle.side === 'b' : S.flipOverride);

/* =========================================================
   보드 그리기
   ========================================================= */
function squareXY(sq, flipped) {
  const f = FILES.indexOf(sq[0]);
  const r = parseInt(sq[1], 10) - 1;
  const col = flipped ? 7 - f : f;
  const row = flipped ? r : 7 - r;
  return { col, row };
}
function pieceImg(color, type) {
  return `pieces/${color}${type.toUpperCase()}.svg`;
}

function buildSquares(flipped) {
  squaresEl.innerHTML = '';
  const rows = flipped ? [1, 2, 3, 4, 5, 6, 7, 8] : [8, 7, 6, 5, 4, 3, 2, 1];
  const cols = flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  const frag = document.createDocumentFragment();
  for (let ri = 0; ri < 8; ri++) {
    for (let ci = 0; ci < 8; ci++) {
      const r = rows[ri], c = cols[ci];
      const sq = FILES[c] + r;
      const d = document.createElement('div');
      d.className = 'square ' + ((c + r) % 2 === 0 ? 'light' : 'dark');
      d.dataset.square = sq;
      if (ri === 7) {
        const f = document.createElement('span');
        f.className = 'coord file'; f.textContent = FILES[c];
        d.appendChild(f);
      }
      if (ci === 0) {
        const f = document.createElement('span');
        f.className = 'coord rank'; f.textContent = r;
        d.appendChild(f);
      }
      frag.appendChild(d);
    }
  }
  squaresEl.appendChild(frag);
}

let pieceEls = {};
function positionPiece(el, sq, flipped) {
  const { col, row } = squareXY(sq, flipped);
  el.style.left = `${col * 12.5}%`;
  el.style.top = `${row * 12.5}%`;
}
function createPiece(sq, color, type) {
  const el = document.createElement('div');
  el.className = 'piece';
  el.dataset.square = sq;
  el.dataset.color = color;
  const img = document.createElement('img');
  img.src = pieceImg(color, type);
  img.alt = '';
  img.draggable = false;
  el.appendChild(img);
  positionPiece(el, sq, isFlipped());
  piecesEl.appendChild(el);
  pieceEls[sq] = el;
}
function rebuildPieces() {
  piecesEl.innerHTML = '';
  pieceEls = {};
  const b = S.chess.board();
  for (const row of b) for (const p of row) if (p) createPiece(p.square, p.color, p.type);
}
function removePiece(sq) {
  const el = pieceEls[sq];
  if (!el) return;
  delete pieceEls[sq];
  el.classList.add('gone');
  setTimeout(() => el.remove(), 200);
}
function syncAfterMove(mv) {
  const flipped = isFlipped();
  if (mv.flags.includes('e')) {
    removePiece(mv.to[0] + mv.from[1]);
  } else if (pieceEls[mv.to]) {
    removePiece(mv.to);
  }
  const el = pieceEls[mv.from];
  if (el) {
    delete pieceEls[mv.from];
    pieceEls[mv.to] = el;
    el.dataset.square = mv.to;
    positionPiece(el, mv.to, flipped);
    if (mv.promotion) el.querySelector('img').src = pieceImg(mv.color, mv.promotion);
    el.classList.add('pop');
    setTimeout(() => el.classList.remove('pop'), 320);
  }
  if (mv.flags.includes('k') || mv.flags.includes('q')) {
    const rank = mv.color === 'w' ? '1' : '8';
    const [rf, rt] = mv.flags.includes('k') ? ['h', 'f'] : ['a', 'd'];
    const rEl = pieceEls[rf + rank];
    if (rEl) {
      delete pieceEls[rf + rank];
      pieceEls[rt + rank] = rEl;
      rEl.dataset.square = rt + rank;
      positionPiece(rEl, rt + rank, flipped);
    }
  }
}

function clearSquareMarks() {
  squaresEl.querySelectorAll('.last,.sel,.check,.hint-from,.hint-to').forEach((s) =>
    s.classList.remove('last', 'sel', 'check', 'hint-from', 'hint-to'));
}
function sqEl(sq) { return squaresEl.querySelector(`.square[data-square="${sq}"]`); }

function markLastMove(from, to) {
  const a = sqEl(from), b = sqEl(to);
  if (a) a.classList.add('last');
  if (b) b.classList.add('last');
}
function markCheck() {
  const turn = S.chess.turn();
  if (!S.chess.inCheck()) return;
  const b = S.chess.board();
  for (const row of b) for (const p of row) if (p && p.type === 'k' && p.color === turn) sqEl(p.square)?.classList.add('check');
}
function clearLegalMarks() { marksEl.innerHTML = ''; }
function showLegalMoves(from) {
  clearLegalMarks();
  const moves = S.chess.moves({ square: from, verbose: true });
  S.legal = moves;
  const flipped = isFlipped();
  for (const m of moves) {
    const { col, row } = squareXY(m.to, flipped);
    const d = document.createElement('div');
    d.className = 'dot' + (m.flags.includes('c') || m.flags.includes('e') ? ' cap' : '');
    d.style.left = `${col * 12.5}%`;
    d.style.top = `${row * 12.5}%`;
    marksEl.appendChild(d);
  }
}
function selectSquare(sq) {
  clearSelection();
  S.selected = sq;
  sqEl(sq)?.classList.add('sel');
  showLegalMoves(sq);
}
function clearSelection() {
  if (S.selected) sqEl(S.selected)?.classList.remove('sel');
  S.selected = null;
  S.legal = [];
  clearLegalMarks();
}

/* =========================================================
   입력 (클릭 + 드래그)
   ========================================================= */
let drag = null;

function squareFromEvent(e) {
  const r = boardEl.getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width;
  const y = (e.clientY - r.top) / r.height;
  if (x < 0 || x >= 1 || y < 0 || y >= 1) return null;
  const c = Math.min(7, Math.max(0, Math.floor(x * 8)));
  const rw = Math.min(7, Math.max(0, Math.floor(y * 8)));
  const flipped = isFlipped();
  const file = flipped ? 7 - c : c;
  const rank = flipped ? rw + 1 : 8 - rw;
  return FILES[file] + rank;
}

function canPlay() {
  return S.puzzle && !S.done && S.review === null && S.chess.turn() === S.puzzle.side;
}

boardEl.addEventListener('pointerdown', (e) => {
  if (!canPlay()) return;
  if (!promoEl.hidden) return;
  const sq = squareFromEvent(e);
  if (!sq) return;
  Sound.init();
  const piece = S.chess.get(sq);
  if (S.selected && S.legal.some((m) => m.to === sq)) {
    attemptMove(S.selected, sq);
    return;
  }
  if (piece && piece.color === S.puzzle.side) {
    selectSquare(sq);
    const el = pieceEls[sq];
    if (el) drag = { from: sq, el, x0: e.clientX, y0: e.clientY, moved: false };
    e.preventDefault();
  } else {
    clearSelection();
  }
});

window.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
  if (!drag.moved && Math.hypot(dx, dy) > 5) {
    drag.moved = true;
    drag.el.classList.add('drag');
  }
  if (drag.moved) {
    drag.el.style.transform = `translate(${dx}px, ${dy}px)`;
    const over = squareFromEvent(e);
    squaresEl.querySelectorAll('.hover').forEach((s) => s.classList.remove('hover'));
    if (over) sqEl(over)?.classList.add('hover');
  }
}, { passive: true });

window.addEventListener('pointerup', (e) => {
  if (!drag) return;
  const d = drag; drag = null;
  d.el.classList.remove('drag');
  d.el.style.transform = '';
  squaresEl.querySelectorAll('.hover').forEach((s) => s.classList.remove('hover'));
  if (d.moved) {
    const to = squareFromEvent(e);
    if (to && to !== d.from) attemptMove(d.from, to);
    else clearSelection();
  }
});

window.addEventListener('pointercancel', () => {
  if (!drag) return;
  drag.el.classList.remove('drag');
  drag.el.style.transform = '';
  drag = null;
  clearSelection();
});

/* =========================================================
   수 두기
   ========================================================= */
function attemptMove(from, to) {
  if (!canPlay()) return;
  const cands = S.chess.moves({ square: from, verbose: true }).filter((m) => m.to === to);
  if (!cands.length) { clearSelection(); return; }
  if (cands.some((m) => m.promotion)) { openPromo(from, to); return; }
  clearSelection();
  playMove(from, to, null);
}
function openPromo(from, to) {
  clearLegalMarks();
  promoEl.onclick = (e) => { if (e.target === promoEl) promoEl.hidden = true; };
  promoOptions.innerHTML = '';
  for (const t of ['q', 'r', 'b', 'n']) {
    const b = document.createElement('button');
    b.className = 'promo-opt';
    b.innerHTML = `<img src="${pieceImg(S.puzzle.side, t)}" alt="${PIECE_KO[t]}">`;
    b.onclick = () => { promoEl.hidden = true; playMove(from, to, t); };
    promoOptions.appendChild(b);
  }
  promoEl.hidden = false;
}

function playMove(from, to, promotion) {
  let mv;
  try {
    mv = S.chess.move({ from, to, promotion: promotion || undefined });
  } catch (err) { return false; }
  if (!mv) return false;
  S.moves.push({ from: mv.from, to: mv.to });
  syncAfterMove(mv);
  clearSquareMarks();
  markLastMove(mv.from, mv.to);
  markCheck();
  if (mv.san.includes('#')) Sound.correct();
  else if (mv.san.includes('+')) Sound.check();
  else if (mv.flags.includes('c') || mv.flags.includes('e')) Sound.capture();
  else Sound.move();

  const played = from + to + (promotion || '');
  const expected = S.sol[S.step];

  if (played === expected || mv.san.includes('#')) {
    // 대체 해법: 즉시 체크메이트라면 정답 인정
    onCorrect();
  } else {
    onWrong(mv, from, to, promotion);
  }
  return true;
}

function onCorrect() {
  S.step += 1;
  S.wrongShown = false;
  if (S.step >= S.sol.length) { finish(true); return; }
  updateStatus();
  S.aid = setTimeout(() => {
    if (!S.puzzle || S.done) return;
    const u = S.sol[S.step];
    let mv;
    try { mv = S.chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || undefined }); } catch (e) { mv = null; }
    if (!mv) { finish(true); return; }
    S.moves.push({ from: mv.from, to: mv.to });
    syncAfterMove(mv);
    markLastMove(mv.from, mv.to);
    markCheck();
    if (mv.san.includes('+')) Sound.check();
    else if (mv.flags.includes('c') || mv.flags.includes('e')) Sound.capture();
    else Sound.move();
    S.step += 1;
    if (S.step >= S.sol.length) { finish(true); return; }
    updateStatus();
  }, 380);
}

function onWrong(mv, from, to, promotion) {
  S.wrong += 1;
  S.wrongShown = true;
  boardEl.classList.add('shake');
  setTimeout(() => boardEl.classList.remove('shake'), 420);
  Sound.wrong();
  updateStatus();
  if (S.hints === 0) showHint(1, true);
  S.aid = setTimeout(() => {
    if (!S.puzzle) return;
    try {
      S.chess.undo();
    } catch (e) { /* noop */ }
    rebuildPieces();
    clearSquareMarks();
    if (S.moves && S.moves.length > 1) S.moves.pop();
    if (S.moves && S.moves.length) {
      const last = S.moves[S.moves.length - 1];
      markLastMove(last.from, last.to);
    }
    markCheck();
    applyHintMarks();
    updateStatus();
  }, 720);
}

/* =========================================================
   퍼즐 로딩
   ========================================================= */
function clearTimers() {
  if (S.timer) { clearInterval(S.timer); S.timer = null; }
  if (S.nextTimer) { clearTimeout(S.nextTimer); S.nextTimer = null; }
  if (S.aid) { clearTimeout(S.aid); S.aid = null; }
}

function loadPuzzle(p) {
  clearTimers();
  S.puzzle = p;
  S.chess = new Chess(p.fen0);
  S.sol = p.uci.slice(1);
  S.step = 0; S.hints = 0; S.wrong = 0; S.done = false; S.review = null;
  S.solvedAlt = false; S.wrongShown = false;
  S.startAt = Date.now();

  const u = p.uci[0];
  S.moves = [{ from: u.slice(0, 2), to: u.slice(2, 4) }];
  let mv = null;
  try { mv = S.chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || undefined }); } catch (e) { }

  buildSquares(isFlipped());
  rebuildPieces();
  clearSquareMarks();
  if (mv) markLastMove(mv.from, mv.to);
  markCheck();
  clearSelection();

  promoEl.hidden = true;
  const rb0 = $('reviewBtn');
  if (rb0) rb0.hidden = false;
  resultEl.hidden = true;
  hintbox.hidden = true;
  $('nextBtn').disabled = true;
  $('nextBtn').textContent = '다음 퍼즐 →';
  $('giveUpBtn').disabled = false;
  $('hintBtn').disabled = false;
  $('hintCount').textContent = '0/2';

  updateMeta();
  updateStatus();
  updateHeader();
  startTimer();
}

function startTimer() {
  if (S.timer) clearInterval(S.timer);
  S.timer = setInterval(() => {
    if (S.done) return;
    $('timerValue').textContent = fmtTime(Date.now() - S.startAt);
  }, 250);
  $('timerValue').textContent = '0:00';
}
function fmtTime(ms) {
  const t = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

/* =========================================================
   퍼즐 선택
   ========================================================= */
const byBand = {};
for (const p of PUZZLES) (byBand[p.band] ||= []).push(p);
for (const b in byBand) byBand[b].sort((a, c) => a.rating - c.rating);

function bandPoolTotal(b) { return (byBand[b] || []).length; }

function pickPuzzle() {
  const band = S.practiceBand || bandOf(stats.rating);
  let pool = (byBand[band] || []).slice();
  if (!pool.length) pool = PUZZLES.slice();

  let cands = pool.filter((p) => !solvedSet.has(p.id) && !S.recent.includes(p.id));
  if (!cands.length) cands = pool.filter((p) => !S.recent.includes(p.id));
  if (!cands.length) cands = pool;

  let target = stats.rating;
  if (S.practiceBand) target = S.practiceBand + 50;
  if (!S.practiceBand && stats.streak >= 3) target += 45;
  cands.sort((a, c) => Math.abs(a.rating - target) - Math.abs(c.rating - target));
  const short = cands.slice(0, Math.min(8, cands.length));
  const p = short[Math.floor(Math.random() * short.length)];
  S.recent.push(p.id);
  if (S.recent.length > 24) S.recent.shift();
  return p;
}

function nextPuzzle() {
  cancelNext();
  loadPuzzle(pickPuzzle());
}

/* =========================================================
   레이팅
   ========================================================= */
function expectedScore(P, R) { return 1 / (1 + Math.pow(10, (P - R) / 400)); }
function parTime(p) {
  const moves = Math.ceil((p.uci.length - 1) / 2);
  return (14 + moves * 10) * 1000;
}

function computeResult(correct) {
  const p = S.puzzle;
  const ms = Date.now() - S.startAt;
  const R = stats.rating;
  const E = expectedScore(p.rating, R);
  const K = stats.attempts < 12 ? 38 : 28;
  let score = 0;
  if (correct) {
    score = 1;
    if (S.hints >= 2) score = 0.5;
    else if (S.hints === 1) score = 0.72;
    if (S.wrong > 0) score = Math.min(score, 0.55);
  }
  let delta = K * (score - E);
  if (correct) {
    const par = parTime(p);
    const speed = Math.max(0, Math.min(1, (par - ms) / par));
    if (S.hints === 0 && S.wrong === 0) delta *= 1 + 0.22 * speed;
    if (S.hints === 0 && S.wrong === 0) delta += Math.min(stats.streak, 6);
  }
  delta = Math.round(delta);
  if (delta > 40) delta = 40;
  if (delta < -14) delta = -14;
  if (S.practiceBand) delta = 0;
  return { delta, ms, E, score };
}

function finish(correct) {
  if (S.done) return;
  S.done = true;
  clearTimers();
  const p = S.puzzle;
  const res = computeResult(correct);
  const before = stats.rating;
  const after = Math.min(3000, Math.max(400, before + res.delta));
  stats.rating = after;

  stats.attempts += 1;
  if (correct) stats.correct += 1;
  stats.hintsUsed += S.hints;
  stats.timeMs += res.ms;
  if (correct && S.hints === 0 && S.wrong === 0) stats.streak += 1;
  else stats.streak = 0;
  stats.bestStreak = Math.max(stats.bestStreak, stats.streak);
  for (const t of p.themes) {
    const k = (stats.themes[t] ||= { n: 0, ok: 0 });
    k.n += 1;
    if (correct) k.ok += 1;
  }
  if (correct) { solvedSet.add(p.id); }
  stats.history.unshift({
    t: Date.now(), id: p.id, band: p.band, rating: p.rating, delta: res.delta,
    ok: correct, ms: res.ms, hints: S.hints, band2: bandOf(after),
  });
  if (stats.history.length > 60) stats.history.length = 60;
  saveStats();

  const oldBand = bandOf(before);
  const bandAfter = bandOf(after);
  if (!S.practiceBand && bandAfter > oldBand && res.delta > 0) {
    setTimeout(() => { Sound.levelUp(); showToast(`구간 상승! ${bandLabel(bandAfter)}`); }, 260);
  } else if (!S.practiceBand && bandAfter < oldBand) {
    setTimeout(() => showToast(`구간 조정 ${bandLabel(bandAfter)}`), 260);
  }
  if (correct) Sound.correct();
  $('timerValue').textContent = fmtTime(res.ms);

  hintbox.hidden = true;
  renderResult(correct, res, before, after);
  updateHeader();
  $('nextBtn').disabled = false;
  $('hintBtn').disabled = true;
  $('giveUpBtn').disabled = true;
  updateStatus();

  if (correct) scheduleNext(2600);
}

function scheduleNext(ms) {
  cancelNext();
  let left = Math.ceil(ms / 1000);
  const btn = $('nextBtn');
  btn.textContent = `다음 퍼즐 (${left})`;
  S.nextTimer = setInterval(() => {
    left -= 1;
    if (left <= 0) { cancelNext(); nextPuzzle(); return; }
    btn.textContent = `다음 퍼즐 (${left})`;
  }, 1000);
}
function cancelNext() {
  if (S.nextTimer) { clearInterval(S.nextTimer); S.nextTimer = null; }
  const btn = $('nextBtn');
  if (btn && !btn.disabled) btn.textContent = '다음 퍼즐 →';
}

/* =========================================================
   UI 갱신
   ========================================================= */
function updateHeader() {
  const b = bandOf(stats.rating);
  $('ratingValue').textContent = Math.round(stats.rating);
  $('bandValue').textContent = bandLabel(b);
  $('streakValue').textContent = stats.streak;
  const total = bandPoolTotal(b);
  const solved = byBand[b] ? byBand[b].filter((p) => solvedSet.has(p.id)).length : 0;
  $('bandProgress').style.width = `${total ? (solved / total) * 100 : 0}%`;
  $('bandProgressLabel').textContent = `${bandLabel(b)} 구간 · ${solved}/${total}`;
  $('soundBtn').classList.toggle('off', !Sound.enabled);
  $('soundBtn').textContent = Sound.enabled ? '🔊' : '🔇';
  $('modeLabel').textContent = S.practiceBand
    ? `연습 모드 · ${bandLabel(S.practiceBand)}`
    : '도전 모드 · 가장 쉬운 구간부터';
  $('modeToggle').hidden = !S.practiceBand;
}

function updateMeta() {
  const p = S.puzzle;
  if (!p) return;
  const prim = p.themes[0];
  const info = THEME_INFO[prim] || [prim, ''];
  const sideTxt = p.side === 'w' ? '백 차례' : '흑 차례';
  metaEl.innerHTML = '';
  const add = (cls, txt) => {
    const s = document.createElement('span');
    s.className = 'badge ' + cls;
    s.textContent = txt;
    metaEl.appendChild(s);
  };
  add('rating', `체스닷컴 ${p.rating}`);
  add('band', bandLabel(p.band));
  add('theme', info[0]);
  add('side', sideTxt);
  if (p.master) add('master', '마스터 대국');
}

function updateStatus() {
  if (!S.puzzle) return;
  statusEl.classList.remove('ok', 'bad');
  const sideTxt = S.puzzle.side === 'w' ? '백' : '흑';
  const main = document.createElement('span');
  main.className = 'status-main';
  const sub = document.createElement('span');
  sub.className = 'status-sub';

  if (S.review !== null) {
    main.textContent = '수순 다시 보기';
    sub.textContent = '◀ ▶ 버튼으로 정답 수순을 확인하세요.';
  } else if (S.done) {
    main.textContent = S.lastCorrect ? '정답입니다!' : '정답을 확인했습니다';
    statusEl.classList.add(S.lastCorrect ? 'ok' : 'bad');
    sub.textContent = S.lastCorrect ? '다음 퍼즐로 이어집니다.' : '수순과 해설을 확인해 보세요.';
  } else if (S.wrongShown) {
    main.textContent = '아쉬워요, 다시 시도해 보세요';
    statusEl.classList.add('bad');
    sub.textContent = S.hints ? '힌트를 참고해 다시 찾아보세요.' : '';
  } else {
    main.textContent = `${sideTxt} 차례 — 최선의 수를 찾으세요`;
    const hit = Math.ceil(S.step / 2);
    sub.textContent = hit > 0 ? `${hit}수 맞힘 · 이어서 최선의 수를 찾으세요` : '정답은 여러 수일 수 있어요.';
  }
  statusEl.innerHTML = '';
  statusEl.appendChild(main);
  if (sub.textContent) statusEl.appendChild(sub);
}

function applyHintMarks() {
  if (!S.puzzle || !S.hints) return;
  const u = S.sol[S.step] || S.sol[0];
  if (!u) return;
  if (S.hints >= 1) sqEl(u.slice(0, 2))?.classList.add('hint-from');
  if (S.hints >= 2) sqEl(u.slice(2, 4))?.classList.add('hint-to');
}

function showHint(level, auto) {
  const p = S.puzzle;
  if (!p || S.done || S.review !== null) return;
  if (S.chess.turn() !== p.side && !auto) return;
  const u = S.sol[S.step] || S.sol[0];
  const from = u.slice(0, 2), to = u.slice(2, 4);
  const piece = S.chess.get(from);
  const prim = p.themes[0];
  const info = THEME_INFO[prim] || ['전술', ''];
  hintbox.hidden = false;

  if (level === 1) {
    if (S.hints < 1) S.hints = 1;
    clearSquareMarks();
    if (S.moves.length) {
      const l = S.moves[S.moves.length - 1];
      marksLastOnly(l);
    }
    sqEl(from)?.classList.add('hint-from');
    markCheck();
    hintbox.innerHTML = `<span class="hint-step">힌트 1단계</span>
      <b>${piece ? PIECE_KO[piece.type] : ''}</b>에 주목하세요. ${info[1]}`;
    $('hintCount').textContent = `${S.hints}/2`;
  } else {
    S.hints = 2;
    sqEl(from)?.classList.add('hint-from');
    sqEl(to)?.classList.add('hint-to');
    const san = sanOf(S.chess.fen(), u);
    hintbox.innerHTML = `<span class="hint-step">힌트 2단계</span>
      <b>${from} → ${to}</b> 칸으로 움직이세요. <span style="opacity:.75">(${san})</span>`;
    $('hintCount').textContent = '2/2';
  }
  if (auto) Sound.tone(660, 0.1, { type: 'triangle', gain: 0.06 });
}
function marksLastOnly(l) {
  const a = sqEl(l.from), b = sqEl(l.to);
  a?.classList.add('last'); b?.classList.add('last');
}
function sanOf(fen, uci) {
  try {
    const c = new Chess(fen);
    const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined });
    return m ? m.san : '';
  } catch (e) { return ''; }
}

/* =========================================================
   결과 / 해설
   ========================================================= */
function fullSanList() {
  const p = S.puzzle;
  const c = new Chess(p.fen0);
  const out = [];
  for (const u of p.uci) {
    try {
      const m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || undefined });
      if (!m) break;
      out.push({ san: m.san, color: m.color });
    } catch (e) { break; }
  }
  return out;
}

function renderResult(correct, res, before, after) {
  S.lastCorrect = correct;
  resultEl.hidden = false;
  const d = $('resultDelta');
  d.textContent = (res.delta > 0 ? '+' : '') + res.delta;
  d.classList.toggle('neg', res.delta < 0);
  $('resultTitle').textContent = correct
    ? (S.hints ? '정답 (힌트 사용)' : S.wrong ? '정답 (재시도)' : '완벽한 정답!')
    : '정답 수순';
  let line = S.practiceBand
    ? `연습 모드 · 레이팅 변동 없음`
    : `레이팅 ${Math.round(before)} → ${Math.round(after)}`;
  line += ` · ${fmtTime(res.ms)} · 힌트 ${S.hints}회`;
  $('resultLine').textContent = line;

  const list = fullSanList();
  const parts = [];
  for (let i = 0; i < list.length; i += 2) {
    const n = i / 2 + 1;
    const w = list[i] ? list[i].san : '';
    const b = list[i + 1] ? list[i + 1].san : '';
    parts.push(`<span class="num">${n}.</span>${w} ${b}`);
  }
  $('solveLine').innerHTML = parts.join(' &nbsp; ');

  const prim = S.puzzle.themes[0];
  const info = THEME_INFO[prim] || ['전술', ''];
  const themes = S.puzzle.themes.map((t) => (THEME_INFO[t] || [t])[0]).join(' · ');
  let exp = `<b>${info[0]}</b> — ${info[1]}`;
  if (themes) exp += `<br>테마: ${themes}`;
  if (S.puzzle.opening) exp += `<br>오프닝: ${S.puzzle.opening.replace(/_/g, ' ')}`;
  if (S.puzzle.master && S.puzzle.game) {
    exp += `<br><a href="https://lichess.org/${S.puzzle.game}" target="_blank" rel="noopener">실제 마스터 대국 보기 ↗</a>`;
  }
  $('explain').innerHTML = exp;
  $('reviewBar').hidden = true;
  S.review = null;
}

function enterReview() {
  cancelNext();
  S.review = 1;
  $('reviewBar').hidden = false;
  const rb = $('reviewBtn');
  if (rb) rb.hidden = true;
  renderReview();
}
function renderReview() {
  const p = S.puzzle;
  const total = p.uci.length;
  const k = Math.max(1, Math.min(total, S.review));
  const c = new Chess(p.fen0);
  let last = null;
  for (let i = 0; i < k; i++) {
    const u = p.uci[i];
    try { last = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || undefined }); } catch (e) { break; }
  }
  const keep = S.chess, keepMove = null;
  S.chess = c;
  buildSquares(isFlipped());
  rebuildPieces();
  clearSquareMarks();
  if (last) markLastMove(last.from, last.to);
  markCheck();
  S.chess = keep;

  const list = fullSanList();
  const idx = k - 1;
  $('reviewLabel').textContent = `${k} / ${total}`;
  const hl = list.map((m, i) => (i === idx ? `<b style="color:#8fd14f">${m.san}</b>` : m.san));
  const parts = [];
  for (let i = 0; i < hl.length; i += 2) {
    parts.push(`<span class="num">${i / 2 + 1}.</span>${hl[i]} ${hl[i + 1] || ''}`);
  }
  $('solveLine').innerHTML = parts.join(' &nbsp; ');
  updateStatus();
}

/* =========================================================
   토스트
   ========================================================= */
function showToast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  t.style.animation = 'none';
  void t.offsetWidth;
  t.style.animation = '';
  setTimeout(() => { t.hidden = true; }, 2100);
}

/* =========================================================
   모달
   ========================================================= */
function openModal(id) { $(id).hidden = false; }
function closeModal(id) { $(id).hidden = true; }

function buildBandGrid() {
  const grid = $('bandGrid');
  grid.innerHTML = '';
  const cur = bandOf(stats.rating);
  for (const b of RAW.bands) {
    const pool = byBand[b] || [];
    const solved = pool.filter((p) => solvedSet.has(p.id)).length;
    const cell = document.createElement('button');
    cell.className = 'band-cell' + (b === cur && !S.practiceBand ? ' current' : '');
    cell.innerHTML = `<span class="b-label">${bandLabel(b)}</span>
      <span class="b-count">${solved}/${pool.length} · ${Math.round((solved / Math.max(1, pool.length)) * 100)}%</span>
      <span class="b-bar"><i style="width:${(solved / Math.max(1, pool.length)) * 100}%"></i></span>`;
    cell.onclick = () => {
      S.practiceBand = b;
      closeModal('bandModal');
      updateHeader();
      loadPuzzle(pickPuzzle());
    };
    grid.appendChild(cell);
  }
}

function buildStats() {
  const acc = stats.attempts ? Math.round((stats.correct / stats.attempts) * 100) : 0;
  const avg = stats.correct ? Math.round(stats.timeMs / stats.correct / 1000) : 0;
  const boxes = [
    ['레이팅', Math.round(stats.rating)],
    ['푼 퍼즐', `${solvedSet.size} / ${PUZZLES.length}`],
    ['정답률', `${acc}%`],
    ['최고 연속', stats.bestStreak],
    ['평균 풀이', `${avg}초`],
    ['힌트 사용', stats.hintsUsed],
  ];
  $('statGrid').innerHTML = boxes.map(([k, v]) =>
    `<div class="stat-box"><div class="k">${k}</div><div class="v">${v}</div></div>`).join('');

  const rows = Object.entries(stats.themes)
    .filter(([, v]) => v.n >= 2)
    .sort((a, b) => b[1].n - a[1].n)
    .slice(0, 12);
  $('themeTable').innerHTML = rows.length ? rows.map(([t, v]) => {
    const pct = Math.round((v.ok / v.n) * 100);
    const name = (THEME_INFO[t] || [t])[0];
    return `<div class="theme-row"><span>${name}</span>
      <span class="t-bar"><i style="width:${pct}%"></i></span>
      <span class="t-val">${pct}% (${v.ok}/${v.n})</span></div>`;
  }).join('') : '<div class="empty">아직 테마별 기록이 없습니다.</div>';

  $('historyList').innerHTML = stats.history.length ? stats.history.slice(0, 12).map((h) => {
    const d = new Date(h.t);
    const time = `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    return `<div class="history-row"><span>${bandLabel(h.band)} · ${h.rating}${h.hints ? ' · 힌트' : ''}</span>
      <span class="h-r ${h.delta >= 0 ? 'pos' : 'neg'}">${h.delta > 0 ? '+' : ''}${h.delta}</span></div>`;
  }).join('') : '<div class="empty">아직 기록이 없습니다.</div>';
}

/* =========================================================
   이벤트 연결
   ========================================================= */
$('hintBtn').onclick = () => { if (!S.done) showHint(S.hints >= 1 ? 2 : 1, false); };
$('giveUpBtn').onclick = () => {
  if (S.done) return;
  finish(false);
  setTimeout(() => { if (S.done && S.review === null) enterReview(); }, 350);
};
$('nextBtn').onclick = () => { cancelNext(); nextPuzzle(); };
$('flipBtn').onclick = () => {
  S.flipOverride = !isFlipped();
  buildSquares(isFlipped());
  rebuildPieces();
  clearSquareMarks();
  if (S.moves.length) { const l = S.moves[S.moves.length - 1]; markLastMove(l.from, l.to); }
  markCheck();
};
$('soundBtn').onclick = () => { Sound.setEnabled(!Sound.enabled); updateHeader(); Sound.move(); };
$('statsBtn').onclick = () => { buildStats(); openModal('statsModal'); };
$('bandBtn').onclick = () => { buildBandGrid(); openModal('bandModal'); };
$('modeToggle').onclick = () => { S.practiceBand = null; updateHeader(); nextPuzzle(); };
$('reviewPrev').onclick = () => { S.review = Math.max(1, S.review - 1); renderReview(); };
$('reviewNext').onclick = () => { S.review = Math.min(S.puzzle.uci.length, S.review + 1); renderReview(); };
$('reviewExit').onclick = () => {
  S.review = null;
  $('reviewBar').hidden = true;
  const rb = $('reviewBtn');
  if (rb) rb.hidden = false;
  buildSquares(isFlipped());
  rebuildPieces();
  clearSquareMarks();
  if (S.moves.length) { const l = S.moves[S.moves.length - 1]; markLastMove(l.from, l.to); }
  markCheck();
  updateStatus();
};
$('resetBtn').onclick = () => {
  if (!confirm('레이팅·기록을 모두 지우고 400 구간부터 다시 시작할까요?')) return;
  stats = clone(DEFAULT_STATS);
  solvedSet = new Set();
  saveStats();
  closeModal('bandModal');
  updateHeader();
  nextPuzzle();
};
document.querySelectorAll('[data-close]').forEach((b) => {
  b.onclick = () => closeModal(b.dataset.close);
});
document.querySelectorAll('.modal').forEach((m) => {
  m.addEventListener('click', (e) => { if (e.target === m) m.hidden = true; });
});
// 결과 카드의 '수순 보기' 진입
resultEl.addEventListener('click', (e) => {
  const t = e.target.closest('[data-review]');
  if (t) { enterReview(); }
});
// 결과 카드에 수순 보기 버튼 주입
const reviewBtn = document.createElement('button');
reviewBtn.id = 'reviewBtn';
reviewBtn.className = 'mini-btn wide';
reviewBtn.dataset.review = '1';
reviewBtn.textContent = '수순 보기';
$('reviewBar').after(reviewBtn);

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') document.querySelectorAll('.modal').forEach((m) => (m.hidden = true));
  if (!S.puzzle) return;
  if (e.key === 'h' && !S.done) showHint(S.hints >= 1 ? 2 : 1, false);
  if (e.key === 'n' && !$('nextBtn').disabled) nextPuzzle();
});

/* =========================================================
   시작
   ========================================================= */
(function boot() {
  if (S.practiceBand === null && stats.attempts === 0) {
    // 처음 시작: 가장 쉬운 구간부터
  }
  updateHeader();
  loadPuzzle(pickPuzzle());
  if (!stats.attempts) showToast('400 구간부터 시작합니다');
})();

// 디버그/테스트용 훅
window.__chess = { S, stats: () => stats, PUZZLES, loadPuzzle, pickPuzzle, finish, showHint, attemptMove, nextPuzzle, bandOf, solvedSet: () => solvedSet, playUci: (u) => playMove(u.slice(0, 2), u.slice(2, 4), u[4] || null) };
