'use strict';
/* =========================================================
   섯다 · 멀티 대전 — 화면 · 연습모드 · 방장(host) · 참가자(guest)
   ========================================================= */
(function () {
  const C = window.SeotdaCards;
  const SD = window.SD;
  const Net = window.SDNet;

  const $ = (s) => document.querySelector(s);
  const fmt = (n) => Math.round(n).toLocaleString('ko-KR');
  /* 통장 잔액 — 예전에는 (W.bank | 0)로 32비트에 맞춰 21억을 넘으면 음수로 보였다.
     10억 쿠폰 이후 큰 금액도 그대로 다뤄야 해서 정수·0 이상으로만 정리한다 */
  const bankVal = () => Math.max(0, Math.round(Number(W.bank) || 0));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  /* =========================================================
     v2.13.0 — 💳 신용 · 대출 기본값 (W 를 읽기 전에 있어야 한다)
     · 대출은 10만 쩐 단위 · 이자 50% · 기한 24시간
     v2.14.0 — 등급별 우대(대출 이자 · 통장 이자) · 💰 통장 일 이자
     v2.20.2 — 💰 통장 기본 이율은 보스전 최고 클리어 단계가 정한다
     v2.25.1 — 통장 이자율 밸런스 하향
                (0단계 2% · 1단계 2.5% · 2단계 3% · 3단계 3.5% · 4단계 4% · 5단계 5% · 6단계 올클리어 6%)
                신용 1·2등급 우대는 그 위에 %p 로 더한다(1등급 +1%p · 2등급 +0.5%p · 6등급은 이자 정지 · 최대 7%)
     ========================================================= */
  const CREDIT_UNIT = 100000;
  const LOAN_RATE = 0.5;
  const LOAN_TERM_MS = 24 * 60 * 60 * 1000;
  /* 💰 통장 예금 이자 — 24시간(하루)마다 잔액의 일정 비율
     BANK_INT_BASE[보스전 최고 클리어 단계] 가 기본 이율이다 */
  const BANK_INT_BASE = [0.02, 0.025, 0.03, 0.035, 0.04, 0.05, 0.06];
  const BANK_INT_MS = 24 * 60 * 60 * 1000;
  const BANK_INT_CAP = 1e15;
  /* 등급별 실제 혜택 — rate = 대출 이자율, bankBonus = 통장 이자 가산(%p) */
  const CREDIT_GRADES = [
    { g: 1, name: '최우량', min: 800, limit: 1000000, desc: '신용 최상위', rate: 0.30, bankBonus: 0.01 },
    { g: 2, name: '우량', min: 700, limit: 800000, desc: '우량 신용', rate: 0.40, bankBonus: 0.005 },
    { g: 3, name: '양호', min: 600, limit: 600000, desc: '양호한 신용', rate: 0.50, bankBonus: 0 },
    { g: 4, name: '보통', min: 480, limit: 400000, desc: '보통 신용', rate: 0.50, bankBonus: 0 },
    { g: 5, name: '주의', min: 360, limit: 200000, desc: '주의 단계', rate: 0.60, bankBonus: 0 },
    { g: 6, name: '신용불량', min: -1, limit: 0, desc: '신용불량 · 연체', rate: 0, bankBonus: 0 },
  ];
  /** 등급 정보 — 번호로 찾기 */
  function gradeMetaOf(g) {
    const n = Math.max(1, Math.min(6, Math.round(Number(g) || 4)));
    return CREDIT_GRADES.find((x) => x.g === n) || CREDIT_GRADES[3];
  }
  /** 그 등급의 대출 이자율 */
  function loanRateOfGrade(g) { const m = gradeMetaOf(g); return Number(m.rate) || 0; }
  /** 보스전 최고 클리어 단계(0~6) — 통장 기본 이율의 기준 */
  function bankBossStage() {
    let best = 0;
    try { const b = bossCleared(); if (b.length) best = Math.max(...b.map((n) => Number(n) || 0)); } catch (e) { best = 0; }
    return Math.max(0, Math.min(BANK_INT_BASE.length - 1, Math.round(best)));
  }
  /** 그 단계의 통장 기본 이율 */
  function bankBaseRateOf(stage) {
    const st = Math.max(0, Math.min(BANK_INT_BASE.length - 1, Math.round(Number(stage) || 0)));
    return BANK_INT_BASE[st];
  }
  /** 그 등급의 통장 이자 우대(%p) — 1등급 +1%p · 2등급 +0.5%p · 나머지 0 */
  function bankBonusOfGrade(g) {
    const m = gradeMetaOf(g);
    const b = Number(m.bankBonus);
    return Number.isFinite(b) && b > 0 ? b : 0;
  }
  /** 등급·보스 단계로 정해지는 실제 통장 일 이율 — 6등급(신용불량·연체)은 이자 정지(0) */
  function bankRateOf(g, stage) {
    if (gradeMetaOf(g).g >= 6) return 0;
    const st = stage == null ? bankBossStage() : stage;
    return Math.round((bankBaseRateOf(st) + bankBonusOfGrade(g)) * 1000) / 1000;
  }
  /** 지금 내 통장 일 이율 — 지금 신용 등급 + 지금 보스전 최고 단계 */
  function bankRateNow() { return bankRateOf(myCreditGrade(), bankBossStage()); }
  /** 보스전 다음 단계 이율 안내 — { stage, max, next, nextBase, base, cleared, nextLabel } */
  function bankBossGuide() {
    const stage = bankBossStage();
    const max = BANK_INT_BASE.length - 1;
    const next = stage < max ? stage + 1 : 0;
    let nextLabel = '';
    if (next) {
      const st = BOSS_STAGES.find((s) => s.lv === next);
      nextLabel = st ? `${next}단계(${fmtShort(st.fee)} 쩐) ` : `${next}단계 `;
    }
    return { stage, max, next, base: bankBaseRateOf(stage), nextBase: next ? bankBaseRateOf(next) : 0, cleared: stage >= max, nextLabel };
  }
  /** 이자율 표기 — 0.1 → 10% */
  const fmtRate = (r) => (Math.round(Number(r) * 1000) / 10) + '%';
  /** 저장된 대출을 안전한 모양으로 정리 — 없으면 null */
  function normLoan(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const principal = Math.max(0, Math.round(Number(raw.principal) || 0));
    if (!principal) return null;
    const repay = Math.max(principal, Math.round(Number(raw.repay) || Math.round(principal * (1 + LOAN_RATE))));
    const paid = Math.max(0, Math.min(repay, Math.round(Number(raw.paid) || 0)));
    const at = Math.max(0, Math.round(Number(raw.at) || 0)) || Date.now();
    const due = Math.max(0, Math.round(Number(raw.due) || 0)) || (at + LOAN_TERM_MS);
    return {
      principal, repay, paid, at, due,
      penalized: !!raw.penalized,
      overdueAt: Math.max(0, Math.round(Number(raw.overdueAt) || 0)),
    };
  }
  /** 통장 이자 계열 숫자 정리 — 저장값이 깨져 있어도 안전하게 */
  const num0 = (v) => Math.max(0, Math.round(Number(v) || 0));

  /** 아직 갚지 않은 원리금(빚) — 대출이 없으면 0 */
  function loanDebtOf(w) {
    const ln = w && w.loan;
    if (!ln || typeof ln !== 'object') return 0;
    const repay = Math.max(0, Math.round(Number(ln.repay) || 0));
    const paid = Math.max(0, Math.round(Number(ln.paid) || 0));
    return Math.max(0, repay - paid);
  }
  /** 기한(24시간)이 지났는가 */
  function loanIsOverdue(w, now) {
    const ln = w && w.loan;
    if (!ln || typeof ln !== 'object') return false;
    const due = Math.max(0, Math.round(Number(ln.due) || 0));
    return due > 0 && (now || Date.now()) > due;
  }

  const errors = [];
  window.__seotdaErrors = errors;
  window.addEventListener('error', (e) => {
    errors.push(String(e.message || e.error));
  });

  /* ---------------------------------------------------------
     저장
     --------------------------------------------------------- */
  const WKEY_LEGACY = 'seotda.v3';
  const MIG_KEY = 'seotda.migrated.v1';
  /* 미니게임(/minigame/)과 같은 계정 저장소 — 한쪽에서 로그인하면 다른 쪽도 자동 로그인 */
  const Store = window.AccountKit.openShared({ minPw: 4 });
  let ACC = null;
  let WKEY = WKEY_LEGACY;
  /* 보스전 단계 수 — normProg 가 BOSS_STAGES 보다 먼저 돌기 때문에 숫자만 먼저 둔다 */
  const BOSS_MAX_LV = 6;
  const DEF = { nick: '', chips: 20000, bank: 0, cap0: 20000, wins: 0, losses: 0, draws: 0, muted: false, mode: 2, aiCount: 2, usedCoupons: [], aiRoster: [], aiSent: 0, aiRating: 1000, aiHist: [], recentAi: [], stats: null, tutoSeen: false, chatOpen: null,
    cos: { av: 'a0', fr: 'f0', ti: '', bd: 'b0', nt: 'nt0', cs: 'cs0' }, achAt: {}, prog: { boss: [], rescue: false, rescueAt: 0, ver: 2 },
    /* a42 — 누적 플레이 시간(초) · 업적 보상 수령 기록 · 챕터 보상 수령 기록 */
    playSec: 0, achRw: {}, chRw: {},
    /* a45 — 💎 보석(꾸미기 전용 재화) · 보석 보상 수령 기록(업적/챕터) */
    gems: 0, gemRw: {}, chGemRw: {}, gachaAt: {},
    /* a43 — 쩐으로 산 유료 꾸미기(영구 소장) · 마지막 활동 시각 */
    cosOwned: [], lastSeen: 0,
    /* v2.20.0 — 관리자 지급·전체 뿌리기로 받은 아이템(되팔기 불가) */
    granted: [],
    /* a48 — 📅 7일 출석(한국 시간 1일 1회) · ⚡ 오늘의 특가 · 🎁 무료 상자 수령 시각 */
    att: { day: 0, last: '', cyc: 1 }, bx: {}, deal: null,
    /* a44 — 비밀 코드로 해금한 이모티콘(해금 전에는 어디에도 드러나지 않는다) */
    secretEmotes: [],
    /* a48b — ⭐ 즐겨찾는 이모티콘 · 새로 얻은 꾸미기(NEW 배지) */
    favEmotes: [], newCos: [],
    day: { d: '', a: 0, s: 0 }, friends: [], frIn: [], frOut: [], hideRank: false, sysDone: [],
    /* v2.13.0 — 💳 신용 · 대출: 대출 1건(원금·원리금·상환액·기한) · 누적 연체 · 정상 상환 · 상점 소비 누계 */
    loan: null, creditPenalty: 0, repaidCount: 0, spentMoney: 0,
    /* v2.14.0 — 💰 통장 예금 이자: 마지막 정산 시각 · 누적 이자 수익 · 이자 받은 횟수 */
    bankInterestAt: 0, bankInterestTotal: 0, bankInterestCount: 0,
    /* v2.14.0 — 신용·업적용 누적 기록: 대출 실행 횟수 · 최고 신용 등급 · 누적 출석 · 7일 완주 · 보석 선물 · 고액 무연체 완납 */
    loanTakenCount: 0, creditBest: 0, attendTotal: 0, attendCycles: 0, giftSentTotal: 0, bigLoanClean: 0,
    /* a212 — 친구끼리 무료 💎1 보석 선물: 보낸 날(sent) · 받은 기록(got) · 받음 확인(ack) */
    friendGiftSent: {}, friendGiftGot: {}, friendGiftAck: {}, frRejected: {},
    /* a47 — 관리자 정지 명령으로 이 기기에 남은 정지 상태(서버 정지 목록과 함께 본다) */
    suspLocal: null,
    /* v2.25.0 — 최다 연속 재경기(구사·무승부로 이어진 한 판 안의 재경기 횟수) — 전설 「삼연재경」 판정 */
    rematchBest: 0,
    /* v2.16.0 — 업적 판정용 누적 기록(신용불량·회복 · 벼랑 끝 부활 · 큰손 입금 · 보석 나눔 · 일일 백만장자) */
    creditBadEver: false, creditRecoveredLoan: false, creditRecovered: false,
    cliffLowAt: 0, cliffRevives: 0, bigDeposits: 0,
    gemSantaDays: 0, gemSantaDay: '', dailyMillionDone: false,
    /* a210 — 🎁 상자 무료 뽑기권(상자 id → 장수) · 🎉 이벤트 진행도 · 도전 횟수(하루) · 받은 전체 뿌리기 · 시크릿 감사 이벤트 수령 */
    tickets: {}, evProg: {}, evTries: {}, claimedBroadcasts: [], secretBoxFreeUsed: false, xmasBoxFreeUsed: false };
  /* a211 — 최근 10경기 기록 상수 (W 초기화보다 먼저 있어야 한다) */
  const RECENT_MAX = 10;
  const RECENT_KIND = ['win', 'lose', 'die', 'draw'];
  let W = loadWallet();
  /* 전적의 기준은 stats — 예전 승·패 카운터는 통계와 같은 숫자로 맞춰 둔다 */
  function applyWalletState() {
    if (!W.stats) W.stats = normStats(null, W);
    W.wins = W.stats.wins; W.losses = W.stats.losses; W.draws = W.stats.draws;
    /* v2.13.0 — 신용·대출 기록은 항상 올바른 모양으로 */
    W.loan = normLoan(W.loan);
    W.creditPenalty = Math.max(0, Math.round(Number(W.creditPenalty) || 0));
    W.repaidCount = Math.max(0, Math.round(Number(W.repaidCount) || 0));
    W.spentMoney = Math.max(0, Math.round(Number(W.spentMoney) || 0));
    /* v2.14.0 — 💰 통장 이자 · 신용 누적 기록 */
    W.bankInterestAt = num0(W.bankInterestAt);
    W.bankInterestTotal = num0(W.bankInterestTotal);
    W.bankInterestCount = num0(W.bankInterestCount);
    W.loanTakenCount = num0(W.loanTakenCount);
    W.creditBest = Math.max(0, Math.min(6, Math.round(Number(W.creditBest) || 0)));
    W.attendTotal = num0(W.attendTotal);
    W.attendCycles = num0(W.attendCycles);
    W.giftSentTotal = num0(W.giftSentTotal);
    W.bigLoanClean = num0(W.bigLoanClean);
    /* v2.16.0 — 업적 판정용 누적 기록 */
    W.creditBadEver = !!W.creditBadEver;
    W.creditRecoveredLoan = !!W.creditRecoveredLoan;
    W.creditRecovered = !!W.creditRecovered;
    W.cliffLowAt = num0(W.cliffLowAt);
    W.cliffRevives = num0(W.cliffRevives);
    W.bigDeposits = num0(W.bigDeposits);
    W.gemSantaDays = num0(W.gemSantaDays);
    W.gemSantaDay = typeof W.gemSantaDay === 'string' ? W.gemSantaDay.slice(0, 10) : '';
    W.dailyMillionDone = !!W.dailyMillionDone;
    /* v2.25.0 — 최다 연속 재경기 */
    W.rematchBest = Math.max(0, Math.round(Number(W.rematchBest) || 0));
    /* a45 — 보석은 항상 0 이상의 정수 — 예전 지갑에는 없는 값이다 */
    W.gems = Math.max(0, Math.round(Number(W.gems) || 0));
    /* a48 — 출석·무료 상자·특가는 항상 쓸 수 있는 모양으로 맞춰 둔다 */
    if (!W.att || typeof W.att !== 'object') W.att = { day: 0, last: '', cyc: 1 };
    if (!W.bx || typeof W.bx !== 'object') W.bx = {};
    if (!W.cos || typeof W.cos !== 'object') W.cos = normCos(null);
    if (!Array.isArray(W.favEmotes)) W.favEmotes = [];
    if (!Array.isArray(W.newCos)) W.newCos = [];
    if (!Array.isArray(W.granted)) W.granted = [];
    if (!W.gemRw || typeof W.gemRw !== 'object') W.gemRw = {};
    if (!W.chGemRw || typeof W.chGemRw !== 'object') W.chGemRw = {};
    /* a210 — 무료 뽑기권 · 이벤트 진행도 · 전체 뿌리기 기록은 항상 쓸 수 있는 모양으로 */
    W.tickets = normTicketMap(W.tickets);
    W.evProg = normEvProg(W.evProg);
    W.evTries = normEvTries(W.evTries);
    if (!Array.isArray(W.claimedBroadcasts)) W.claimedBroadcasts = [];
    /* v2.23.0 — 🎄 연말 카드스킨 상자권 수령 기록 */
    W.xmasBoxFreeUsed = !!W.xmasBoxFreeUsed;
    /* a212 — 친구 선물 기록은 항상 쓸 수 있는 모양으로 */
    if (!W.friendGiftSent || typeof W.friendGiftSent !== 'object') W.friendGiftSent = {};
    if (!W.friendGiftGot || typeof W.friendGiftGot !== 'object') W.friendGiftGot = {};
    if (!W.friendGiftAck || typeof W.friendGiftAck !== 'object') W.friendGiftAck = {};
    if (!W.frRejected || typeof W.frRejected !== 'object') W.frRejected = {};
    /* 역대 최고 자금 — 처음 보는 지갑은 지금 자산(손+통장)에서 출발한다 */
    if (!Number(W.stats.maxTotal || 0)) {
      /* 순자산 기준 — 대출 부채는 빼고 센다 */
      W.stats.maxTotal = Math.max(0, Math.max(0, Math.round(W.chips)) + bankVal() - loanDebtOf(W));
    }
    /* 기준 자본이 없는 지갑(예전 버전·새 계정) — 지금 가진 자산에서 출발한다.
       금액을 순위표에 쓰지 않고 배율만 쓰기 위한 분모다. */
    if (!Number.isFinite(Number(W.cap0)) || Number(W.cap0) <= 0) {
      W.cap0 = Math.max(20000, Math.max(0, Math.round(W.chips)) + Math.max(0, Math.round(Number(W.bank) || 0)));
      try { saveWallet(); } catch (e) { /* ignore */ }
    }
  }
  applyWalletState();

  /* ---------------------------------------------------------
     a42 — 누적 플레이 시간(초, W.playSec)
     · 탭이 보이는 동안 1초씩 센다. 탭을 숨기면 세지 않고,
       5분 넘게 손대지 않으면 유휴로 보고 멈춘다(집계 왜곡 방지).
     · 10초마다, 탭을 숨기거나 닫을 때 지갑에 적는다.
     --------------------------------------------------------- */
  const PLAY = { sec: 0, lastInput: Date.now(), timer: 0 };
  const PLAY_IDLE_MS = 5 * 60 * 1000;
  /** 1시간 24분 · 12분 35초 · 35초 */
  function fmtPlay(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
    if (h > 0) return `${h}시간 ${m}분`;
    if (m > 0) return `${m}분 ${ss}초`;
    return `${ss}초`;
  }
  /** 세는 중인가 — 탭이 보이고 최근 5분 안에 손댔다면 */
  function playAwake() {
    if (typeof document !== 'undefined' && document.hidden) return false;
    return Date.now() - PLAY.lastInput < PLAY_IDLE_MS;
  }
  /** 모아 둔 초를 지갑에 적는다 */
  function flushPlay() {
    if (!PLAY.sec) return 0;
    const add = PLAY.sec;
    PLAY.sec = 0;
    W.playSec = Math.max(0, Math.round(Number(W.playSec) || 0)) + add;
    try { saveWallet(); } catch (e) { /* ignore */ }
    return add;
  }
  function tickPlay() {
    if (!playAwake()) return;
    PLAY.sec += 1;
    if (PLAY.sec >= 10) flushPlay();
  }
  function watchPlay() {
    const bump = () => { PLAY.lastInput = Date.now(); };
    ['pointerdown', 'touchstart', 'keydown', 'wheel'].forEach((ev) => {
      window.addEventListener(ev, bump, { passive: true, capture: true });
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden) flushPlay(); });
    window.addEventListener('pagehide', flushPlay);
    window.addEventListener('beforeunload', flushPlay);
    if (!PLAY.timer) PLAY.timer = setInterval(tickPlay, 1000);
  }
  watchPlay();

  function emptyStats() {
    return {
      played: 0, wins: 0, losses: 0, draws: 0, byFoldWins: 0,
      profit: 0, streak: 0, bestStreak: 0,
      maxWin: 0, maxLoss: 0, maxPot: 0, maxTotal: 0,
      byName: {},
      special: { jabi: 0, jabiWin: 0, amhaeng: 0, amhaengWin: 0, gusa: 0, gusaWin: 0, gusaLose: 0, gusaMeong: 0, gusaMeongWin: 0 },
      /* a42 — 업적 판정용 연속·횟수 카운터 */
      streak38: 0, bestStreak38: 0, jabiStreak: 0, bestJabiStreak: 0,
      jabiHit: 0, amhaengHit: 0,
      /* a48 — 족보별 연속 승리(땡·광땡·알리) 현재/최고 */
      hstreak: { ttaeng: 0, gwang: 0, ali: 0 }, hbest: { ttaeng: 0, gwang: 0, ali: 0 },
      kill0: 0, allInWins: 0, maxAllInWin: 0, fiveWins: 0, bigPotWins: 0, bankIn: 0,
      /* v2.16.0 — 새 업적 카운터 */
      bluffWins: 0, emoteWinCount: 0, allinStreak: 0, bestAllinStreak: 0,
      bossSpecialWins: 0, aggroPotWins: 0, callAllinWins: 0, noLossStreak: 0, bestNoLoss: 0, clutch10Wins: 0,
      boss: { played: 0, wins: 0 },
      carried: 0, since: 0, lastAt: 0,
    };
  }

  /** 저장된 통계 정리 — 처음 쓰는 기기는 기존 승/패/무 기록을 이어받는다 */
  function normStats(raw, legacy) {
    const s = emptyStats();
    if (!raw || typeof raw !== 'object') {
      const w = legacy || {};
      const wins = w.wins | 0, losses = w.losses | 0, draws = w.draws | 0;
      s.wins = wins; s.losses = losses; s.draws = draws;
      s.played = wins + losses + draws;
      /* 이전 버전에서 치른 판 — 판수·승패만 이월되고 세부 기록은 없다.
         통계 모달이 이 사실을 안내한다 */
      s.carried = s.played;
      s.bestStreak = 0;
      s.since = Date.now();
      return s;
    }
    const num = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : 0);
    s.played = Math.max(0, num(raw.played));
    s.wins = Math.max(0, num(raw.wins));
    s.losses = Math.max(0, num(raw.losses));
    s.draws = Math.max(0, num(raw.draws));
    s.byFoldWins = Math.max(0, num(raw.byFoldWins));
    s.profit = num(raw.profit);
    s.streak = Math.max(0, num(raw.streak));
    s.bestStreak = Math.max(0, num(raw.bestStreak));
    s.maxWin = Math.max(0, num(raw.maxWin));
    s.maxLoss = Math.min(0, num(raw.maxLoss));
    s.maxPot = Math.max(0, num(raw.maxPot));
    /* 역대 최고 보유 자금(손 쩐 + 통장) — 없으면 지금 자산에서 출발한다 */
    s.maxTotal = Math.max(0, num(raw.maxTotal));
    if (raw.byName && typeof raw.byName === 'object') {
      Object.keys(raw.byName).forEach((k) => { const v = num(raw.byName[k]); if (v > 0) s.byName[k] = v; });
    }
    const sp = raw.special && typeof raw.special === 'object' ? raw.special : {};
    Object.keys(s.special).forEach((k) => { s.special[k] = Math.max(0, num(sp[k])); });
    /* a42 — 연속·횟수 카운터 */
    s.streak38 = Math.max(0, num(raw.streak38));
    s.bestStreak38 = Math.max(s.streak38, num(raw.bestStreak38));
    s.jabiStreak = Math.max(0, num(raw.jabiStreak));
    s.bestJabiStreak = Math.max(s.jabiStreak, num(raw.bestJabiStreak));
    s.jabiHit = Math.max(0, num(raw.jabiHit));
    s.amhaengHit = Math.max(0, num(raw.amhaengHit));
    s.kill0 = Math.max(0, num(raw.kill0));
    s.allInWins = Math.max(0, num(raw.allInWins));
    s.maxAllInWin = Math.max(0, num(raw.maxAllInWin));
    s.fiveWins = Math.max(0, num(raw.fiveWins));
    s.bigPotWins = Math.max(0, num(raw.bigPotWins));
    s.bankIn = Math.max(0, num(raw.bankIn));
    /* v2.16.0 — 새 업적 카운터 */
    s.bluffWins = Math.max(0, num(raw.bluffWins));
    s.emoteWinCount = Math.max(0, num(raw.emoteWinCount));
    s.allinStreak = Math.max(0, num(raw.allinStreak));
    s.bestAllinStreak = Math.max(s.allinStreak, num(raw.bestAllinStreak));
    s.bossSpecialWins = Math.max(0, num(raw.bossSpecialWins));
    s.aggroPotWins = Math.max(0, num(raw.aggroPotWins));
    s.callAllinWins = Math.max(0, num(raw.callAllinWins));
    s.noLossStreak = Math.max(0, num(raw.noLossStreak));
    s.bestNoLoss = Math.max(s.noLossStreak, num(raw.bestNoLoss));
    s.clutch10Wins = Math.max(0, num(raw.clutch10Wins));
    const bs = raw.boss && typeof raw.boss === 'object' ? raw.boss : {};
    s.boss.played = Math.max(0, num(bs.played));
    s.boss.wins = Math.min(s.boss.played, Math.max(0, num(bs.wins)));
    /* a48 — 족보별 연속 승리(땡·광땡·알리) */
    ['ttaeng', 'gwang', 'ali'].forEach((k) => {
      const hs = raw.hstreak && typeof raw.hstreak === 'object' ? raw.hstreak : {};
      s.hstreak[k] = Math.max(0, num(hs[k]));
      const hb = raw.hbest && typeof raw.hbest === 'object' ? raw.hbest : {};
      s.hbest[k] = Math.max(s.hstreak[k], num(hb[k]));
    });
    s.carried = Math.max(0, num(raw.carried));
    s.since = num(raw.since) || Date.now();
    s.lastAt = num(raw.lastAt);
    return s;
  }

  /** 계정 목록(친구·요청) 정리 — {id, nick, at} 만 남긴다 */
  function normFrList(raw) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    const seen = new Set();
    raw.forEach((r) => {
      if (!r || typeof r !== 'object') return;
      const nick = String(r.nick || '').slice(0, 10).trim();
      const id = String(r.id || '').slice(0, 40);
      if (!nick || !id || seen.has(id)) return;
      seen.add(id);
      out.push({ id, nick, at: Number(r.at) || 0 });
    });
    return out.slice(0, 80);
  }
  function normCos(raw) {
    const c = raw && typeof raw === 'object' ? raw : {};
    return {
      av: typeof c.av === 'string' ? c.av.slice(0, 8) : 'a0',
      fr: typeof c.fr === 'string' ? c.fr.slice(0, 8) : 'f0',
      ti: typeof c.ti === 'string' ? c.ti.slice(0, 8) : '',
      bd: typeof c.bd === 'string' ? c.bd.slice(0, 8) : 'b0',
      /* a48 — 🏷️ 이름표 */
      nt: typeof c.nt === 'string' ? c.nt.slice(0, 10) : 'nt0',
      /* v2.17.0 — 🃏 카드 스킨 */
      cs: typeof c.cs === 'string' ? c.cs.slice(0, 8) : 'cs0',
      /* v2.22.0 — 🎴 게임 판 스킨 */
      tb: typeof c.tb === 'string' ? c.tb.slice(0, 8) : 'tb0',
    };
  }
  /** a48 — 📅 출석 상태 정리 — { 마친 일차(0~7), 마지막 수령일(KST), 사이클 번호 } */
  function normAtt(raw) {
    const a = raw && typeof raw === 'object' ? raw : {};
    const day = clamp(Math.round(Number(a.day) || 0), 0, 7);
    return {
      day,
      last: typeof a.last === 'string' ? a.last.slice(0, 10) : '',
      cyc: Math.max(1, Math.round(Number(a.cyc) || 1)),
    };
  }
  /** a48 — ⚡ 오늘의 특가 — { 날짜, [{ kind, id, off }] } */
  function normDeal(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const items = (Array.isArray(raw.items) ? raw.items : [])
      .filter((x) => x && x.id && x.kind)
      .map((x) => ({ kind: String(x.kind).slice(0, 4), id: String(x.id).slice(0, 10), off: clamp(Math.round(Number(x.off) || 0), 0, 90) }))
      .filter((x) => x.off > 0)
      .slice(0, 3);
    if (!items.length) return null;
    return { d: typeof raw.d === 'string' ? raw.d.slice(0, 10) : '', items };
  }
  /** 보유한 유료 꾸미기 — 문자열 id 만, 중복 없이 */
  function normCosOwned(raw) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    raw.forEach((v) => {
      if (typeof v !== 'string' || !v || v.length > 8) return;
      if (out.indexOf(v) < 0) out.push(v);
    });
    return out.slice(0, 200);
  }
  function normProg(raw) {
    const p = raw && typeof raw === 'object' ? raw : {};
    /* 예전 단계표(a38)는 5단계가 곧 100만 쩐 최종 보스였다.
       새 단계표는 4단계 40만 · 5단계 70만 · 6단계 100만이므로
       단계표를 모르는 예전 저장(ver 없음)의 5 는 6 으로 옮겨 기록을 보존한다 */
    const legacy = !p.ver;
    let levels = Array.isArray(p.boss) ? p.boss.map((n) => Number(n)) : [];
    levels = levels.filter((n) => n >= 1 && n <= BOSS_MAX_LV + (legacy ? 1 : 0));
    if (legacy) levels = levels.map((n) => (n === 5 ? 6 : n));
    const boss = [...new Set(levels.filter((n) => n >= 1 && n <= BOSS_MAX_LV))].sort((a, b) => a - b);
    return { boss, rescue: !!p.rescue, rescueAt: Number(p.rescueAt) || 0, ver: 2 };
  }
  function normDay(raw) {
    const d = raw && typeof raw === 'object' ? raw : {};
    return {
      d: typeof d.d === 'string' ? d.d : '',
      a: Math.max(0, Math.round(Number(d.a) || 0)),
      /* 오늘 꾸미기 상점에 쓴 손 쩐 — 순위 손익에서 소비를 빼기 위한 값 */
      s: Math.max(0, Math.round(Number(d.s) || 0)),
    };
  }
  /** 보상 수령 기록 — { 업적/챕터 id: 받은 시각 } 만 남긴다 */
  function normStampMap(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object') return out;
    Object.keys(raw).forEach((k) => {
      if (!k || k.length > 16) return;
      const v = Math.round(Number(raw[k]) || 0);
      if (v > 0) out[k] = v;
    });
    return out;
  }

  /* a210 — 🎁 무료 뽑기권 · 🎉 이벤트 진행도 · 도전 횟수 */
  function normTicketMap(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object') return out;
    Object.keys(raw).slice(0, 20).forEach((k) => {
      if (!k || k.length > 16) return;
      const v = Math.max(0, Math.round(Number(raw[k]) || 0));
      if (v > 0) out[k] = Math.min(99, v);
    });
    return out;
  }
  function normEvProg(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object') return out;
    Object.keys(raw).slice(0, 40).forEach((k) => {
      if (!k || k.length > 40) return;
      const v = raw[k] && typeof raw[k] === 'object' ? raw[k] : {};
      out[k] = {
        n: Math.max(0, Math.round(Number(v.n) || 0)),
        claimed: v.claimed ? 1 : 0,
        played: Math.max(0, Math.round(Number(v.played) || 0)),
        at: Number(v.at) || 0,
      };
    });
    return out;
  }
  function normEvTries(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object') return out;
    Object.keys(raw).slice(0, 40).forEach((k) => {
      if (!k || k.length > 40) return;
      const v = raw[k] && typeof raw[k] === 'object' ? raw[k] : {};
      out[k] = { d: typeof v.d === 'string' ? v.d.slice(0, 10) : '', n: Math.max(0, Math.round(Number(v.n) || 0)) };
    });
    return out;
  }

  /* ---------------------------------------------------------
     a211 — 최근 10경기 기록 (공개 정보)
     결과(승리 / 패배 / 다이 / 무승부) · 내 패(족보·카드) · 손익 쩐을 남긴다.
     순위표·친구 프로필(lbRecord)과 저장 코드에도 함께 실린다.
     --------------------------------------------------------- */
  function normRecentOne(x) {
    if (!x || typeof x !== 'object') return null;
    const r = RECENT_KIND.indexOf(x.r) >= 0 ? x.r : 'lose';
    const hand = String(x.hand != null ? x.hand : (x.h || '')).slice(0, 12);
    const src = Array.isArray(x.cards) ? x.cards : (Array.isArray(x.c) ? x.c : []);
    const cards = src.filter((c) => typeof c === 'string' && c).slice(0, 2).map((c) => c.slice(0, 4));
    const d = Math.max(-1e15, Math.min(1e15, Math.round(Number(x.d) || 0)));
    const at = Math.max(0, Math.round(Number(x.at) || 0));
    const pot = Math.max(0, Math.round(Number(x.pot) || 0));
    return { r, hand, cards, d, at, pot };
  }
  function recentHands() {
    if (!Array.isArray(W.recentHands)) W.recentHands = [];
    return W.recentHands;
  }
  function addRecentHand(e) {
    const one = normRecentOne(Object.assign({ at: Date.now() }, e || {}));
    if (!one) return null;
    const list = recentHands().map(normRecentOne).filter(Boolean);
    list.unshift(one);
    W.recentHands = list.slice(0, RECENT_MAX);
    return one;
  }
  /** 남에게 보이는 최근 기록 — 필요한 것만(공개 정보) */
  function recentPub(src) {
    const list = Array.isArray(src) ? src : recentHands();
    return list.map(normRecentOne).filter(Boolean)
      .map((x) => ({ r: x.r, h: x.hand, c: x.cards, d: x.d, at: x.at }))
      .slice(0, RECENT_MAX);
  }

  function loadWallet() {
    let s = null;
    try { s = JSON.parse(localStorage.getItem(WKEY) || 'null'); } catch (e) { s = null; }
    if (!s || typeof s !== 'object') return Object.assign({}, DEF, { usedCoupons: [], aiRoster: [] });
    return {
      nick: typeof s.nick === 'string' ? s.nick : '',
      chips: Number.isFinite(s.chips) ? s.chips : DEF.chips,
      bank: Number.isFinite(s.bank) ? Math.max(0, Math.round(s.bank)) : 0,
      /* 계정 기준 자본 — 전체 순위 배율의 분모. 없으면(예전 저장) 지금 자산으로 잡는다 */
      cap0: Number.isFinite(s.cap0) && s.cap0 > 0 ? Math.round(s.cap0) : null,
      wins: s.wins | 0, losses: s.losses | 0, draws: s.draws | 0,
      muted: !!s.muted,
      mode: s.mode === 3 ? 3 : 2,
      aiCount: [1, 2, 3, 4].includes(s.aiCount) ? s.aiCount : 2,
      usedCoupons: Array.isArray(s.usedCoupons) ? s.usedCoupons.filter((c) => typeof c === 'string') : [],
      aiRoster: Array.isArray(s.aiRoster) ? s.aiRoster.filter((r) => r && r.prof && typeof r.prof.name === 'string') : [],
      aiSent: Number.isFinite(s.aiSent) ? Math.max(0, Math.floor(s.aiSent)) : 0,
      aiRating: Number.isFinite(s.aiRating) ? Math.round(s.aiRating) : 1000,
      aiHist: Array.isArray(s.aiHist) ? s.aiHist.filter((x) => x === 'w' || x === 'l' || x === 'd').slice(-10) : [],
      recentAi: Array.isArray(s.recentAi) ? s.recentAi.filter((x) => typeof x === 'string').slice(-8) : [],
      stats: normStats(s.stats, s),
      tutoSeen: !!s.tutoSeen,
      chatOpen: (s.chatOpen === true || s.chatOpen === false) ? s.chatOpen : null,
      cos: normCos(s.cos),
      cosOwned: normCosOwned(s.cosOwned),
      granted: normCosOwned(s.granted),
      att: normAtt(s.att),
      bx: normStampMap(s.bx),
      deal: normDeal(s.deal),
      secretEmotes: Array.isArray(s.secretEmotes) ? s.secretEmotes.filter((x) => typeof x === 'string').slice(0, 60) : [],
      favEmotes: Array.isArray(s.favEmotes) ? s.favEmotes.filter((x) => typeof x === 'string' && x.length <= 10).slice(0, 40) : [],
      newCos: Array.isArray(s.newCos) ? s.newCos.filter((x) => typeof x === 'string' && x.length <= 10).slice(0, 200) : [],
      lastSeen: Math.max(0, Math.round(Number(s.lastSeen) || 0)),
      achAt: (s.achAt && typeof s.achAt === 'object') ? s.achAt : {},
      playSec: Math.max(0, Math.round(Number(s.playSec) || 0)),
      achRw: normStampMap(s.achRw),
      chRw: normStampMap(s.chRw),
      gems: Math.max(0, Math.round(Number(s.gems) || 0)),
      gemRw: normStampMap(s.gemRw),
      chGemRw: normStampMap(s.chGemRw),
      gachaAt: normStampMap(s.gachaAt),
      prog: normProg(s.prog),
      day: normDay(s.day),
      friends: normFrList(s.friends),
      frIn: normFrList(s.frIn),
      frOut: normFrList(s.frOut),
      friendGiftSent: normStampMap(s.friendGiftSent),
      friendGiftGot: normStampMap(s.friendGiftGot),
      friendGiftAck: normStampMap(s.friendGiftAck),
      frRejected: normStampMap(s.frRejected),
      /* 관리자 콘솔 — 순위표 숨김 상태와 이미 적용한 명령 id(재적용 방지) */
      hideRank: !!s.hideRank,
      suspLocal: (s.suspLocal && typeof s.suspLocal === 'object' && s.suspLocal.on)
        ? { on: true, reason: String(s.suspLocal.reason || '').slice(0, 80), at: Number(s.suspLocal.at) || 0 }
        : null,
      sysDone: Array.isArray(s.sysDone) ? s.sysDone.filter((x) => typeof x === 'string').slice(-120) : [],
      /* v2.18.1 — 보낸 사람(관리자 세션)별 마지막 적용 시각 — 예전 명령이 다시 배달되면 건너뛴다 */
      sysAt: (s.sysAt && typeof s.sysAt === 'object') ? s.sysAt : {},
      /* a210 — 무료 뽑기권 · 이벤트 진행도 · 전체 뿌리기 수령 기록 */
      tickets: normTicketMap(s.tickets),
      evProg: normEvProg(s.evProg),
      evTries: normEvTries(s.evTries),
      claimedBroadcasts: Array.isArray(s.claimedBroadcasts) ? s.claimedBroadcasts.filter((x) => typeof x === 'string' && x.length <= 40).slice(-60) : [],
      secretBoxFreeUsed: !!s.secretBoxFreeUsed,
      xmasBoxFreeUsed: !!s.xmasBoxFreeUsed,
      /* a211 — 최근 10경기 기록 */
      recentHands: Array.isArray(s.recentHands) ? s.recentHands.map(normRecentOne).filter(Boolean).slice(0, RECENT_MAX) : [],
      /* v2.13.0 — 💳 신용 · 대출 */
      loan: normLoan(s.loan),
      creditPenalty: Math.max(0, Math.round(Number(s.creditPenalty) || 0)),
      repaidCount: Math.max(0, Math.round(Number(s.repaidCount) || 0)),
      spentMoney: Math.max(0, Math.round(Number(s.spentMoney) || 0)),
      /* v2.16.0 — 업적 판정용 누적 기록 */
      bankInterestAt: Math.max(0, Math.round(Number(s.bankInterestAt) || 0)),
      bankInterestTotal: Math.max(0, Math.round(Number(s.bankInterestTotal) || 0)),
      bankInterestCount: Math.max(0, Math.round(Number(s.bankInterestCount) || 0)),
      loanTakenCount: Math.max(0, Math.round(Number(s.loanTakenCount) || 0)),
      creditBest: Math.max(0, Math.min(6, Math.round(Number(s.creditBest) || 0))),
      attendTotal: Math.max(0, Math.round(Number(s.attendTotal) || 0)),
      attendCycles: Math.max(0, Math.round(Number(s.attendCycles) || 0)),
      giftSentTotal: Math.max(0, Math.round(Number(s.giftSentTotal) || 0)),
      bigLoanClean: Math.max(0, Math.round(Number(s.bigLoanClean) || 0)),
      creditBadEver: !!s.creditBadEver, creditRecoveredLoan: !!s.creditRecoveredLoan, creditRecovered: !!s.creditRecovered,
      cliffLowAt: Math.max(0, Math.round(Number(s.cliffLowAt) || 0)), cliffRevives: Math.max(0, Math.round(Number(s.cliffRevives) || 0)),
      bigDeposits: Math.max(0, Math.round(Number(s.bigDeposits) || 0)),
      gemSantaDays: Math.max(0, Math.round(Number(s.gemSantaDays) || 0)),
      gemSantaDay: typeof s.gemSantaDay === 'string' ? s.gemSantaDay.slice(0, 10) : '',
      dailyMillionDone: !!s.dailyMillionDone,
    };
  }
  function saveWallet() {
    try {
      /* 마지막 활동 시각 — 관리자 콘솔의 「N분 전」 표시에 쓴다 */
      if (W) W.lastSeen = Date.now();
      /* 역대 최고 자금 — 손 쩐 + 통장 합계의 최대치를 지갑을 쓸 때마다 갱신한다 */
      if (W && W.stats) {
        /* 역대 최고 자금 — 대출 부채를 뺀 순자산으로 센다(빌린 돈으로 최고 자금이 부풀지 않게) */
        const total = Math.max(0, Math.max(0, Math.round(Number(W.chips) || 0)) + Math.max(0, Math.round(Number(W.bank) || 0)) - loanDebtOf(W));
        const prev = Math.max(0, Math.round(Number(W.stats.maxTotal) || 0));
        if (total > prev) W.stats.maxTotal = total;
      }
      localStorage.setItem(WKEY, JSON.stringify(W));
    } catch (e) { /* ignore */ }
  }

  /* ---------------------------------------------------------
     관리자 모드 — 비밀코드는 평문으로 두지 않고 SHA-256 해시로만 비교한다
     · 인증하면 계정(pickle.accounts.v1)에 isAdmin 이 남아 새로고침·재로그인에도 유지된다
     · 관리자 계정은 오늘·전체 순위에서 빠지고, 닉네임 옆에 「관리자」 배지가 붙는다
     --------------------------------------------------------- */
  const ADMIN_CODE_HASH = 'bbfd54ca05d1d24df0a8de8227a912489f16fc449c23b6f5100d878a435f1d69';
  let ADMIN = false;
  function adminActive() { return !!ADMIN; }
  /** 입력한 코드가 관리자 비밀코드인가 — 공백·대소문자·- _ 는 구분하지 않는다 */
  function adminCodeOK(raw) {
    const code = normCode(raw);
    if (!code) return false;
    try { return window.AccountKit.sha256HexJS(code) === ADMIN_CODE_HASH; } catch (e) { return false; }
  }
  function adminBadgeHTML(isAdm, cls) {
    return isAdm ? `<span class="ad-badge${cls ? ' ' + cls : ''}">관리자</span>` : '';
  }
  /** 닉네임으로 관리자 여부 — 접속자·리더보드·이 기기 계정 순으로 본다 */
  function adminOfNick(nick) {
    const n = String(nick || '').trim().toLowerCase();
    if (!n) return false;
    if (W.nick && n === String(W.nick).trim().toLowerCase()) return adminActive();
    if ((presenceCache || []).some((p) => p && p.admin && String(p.nick || '').trim().toLowerCase() === n)) return true;
    const board = Net.boardList ? Net.boardList() : [];
    if (board.some((r) => r && r.admin && String(r.nick || '').trim().toLowerCase() === n)) return true;
    return Store.list().some((a) => a && a.isAdmin && String(a.nick || '').trim().toLowerCase() === n);
  }
  /** 관리자 모드를 켜고 끈 뒤 공통 처리 — 배지·꾸미기·순위표·접속자·방 정보를 모두 맞춘다 */
  function adminAfterChange() {
    try { Net.setAdmin(adminActive()); } catch (e) { /* ignore */ }
    saveWallet();
    renderHome();
    if ($('#modalCos') && !$('#modalCos').hidden) renderCos();
    if ($('#modalAccount') && !$('#modalAccount').hidden) openAccountModal();
    if ($('#modalAch') && !$('#modalAch').hidden) renderAch();
    if ($('#modalStats') && !$('#modalStats').hidden) renderStats();
    publishLb(true);
    /* 방에 앉아 있으면 좌석·방 정보에도 바로 반영한다 */
    const me = ROOM.players.find((p) => p.id === VIEW.myId);
    if (me) me.isAdmin = adminActive();
    const mys = ROOM.specs.find((s) => s.id === VIEW.myId);
    if (mys) mys.isAdmin = adminActive();
    if (isHost()) syncRoom();
    if (T && screen === 'scGame') renderSeats();
  }
  /** 관리자 인증 — 코드가 맞으면 계정에 isAdmin 을 남기고 전용 꾸미기를 달아 준다 */
  function adminEnable(rawCode) {
    if (!ACC) return { err: '계정으로 로그인해야 관리자 모드를 켤 수 있습니다.' };
    if (!adminCodeOK(rawCode)) return { err: '관리자 코드가 맞지 않습니다.' };
    if (adminActive()) return { ok: true, already: true };
    const r = Store.setAdmin(ACC.id, true);
    if (r.err) return r;
    ACC = Store.get(ACC.id) || ACC;
    ADMIN = true;
    /* 인증 직후 바로 보이게 — 관리자 전용 테두리·칭호를 달고, 아바타는 기본일 때만 바꾼다 */
    const c = cosOf();
    c.fr = 'fa'; c.ti = 'ta';
    if (!c.av || c.av === 'a0') c.av = 'a20';
    W.cos = c;
    adminAfterChange();
    return { ok: true };
  }
  /** 관리자 모드 해제 — 계정에서 isAdmin 을 지우고 전용 꾸미기도 함께 내린다 */
  function adminDisable(quiet) {
    if (!ACC) return { err: '계정으로 로그인해야 합니다.' };
    const r = Store.setAdmin(ACC.id, false);
    if (r.err) return r;
    ACC = Store.get(ACC.id) || ACC;
    ADMIN = false;
    const c = Object.assign({}, W.cos || {});
    if (c.av === 'a20' || c.av === 'a21') c.av = 'a0';
    if (c.fr === 'fa') c.fr = 'f0';
    if (c.ti === 'ta' || c.ti === 'tb') c.ti = '';
    W.cos = c;
    adminAfterChange();
    if (!quiet) toast('관리자 모드를 해제했습니다 — 다시 순위표에 오릅니다');
    return { ok: true };
  }

  /* ---------------------------------------------------------
     실시간 서버 설정 — 관리자 콘솔 ↔ MQTT retained
     · 콘솔에서 바꾸면 접속 중인 모든 화면에 즉시 적용된다
     · 브로커의 retained 로 남아 새로 접속해도 같은 설정이 걸린다
     · 공지·점검은 sys/notice, 게임 설정·쿠폰은 sys/config 로 나뉠다
     --------------------------------------------------------- */
  const SYSKEY = 'seotda.sys';
  const SYS_DEF = {
    notice: '', noticeKind: 'info', noticeAt: 0,
    maint: false, maintMsg: '',
    turnSec: 10, anteMult: 1, freeCharge: 20000,
    aiLevel: 'auto', bossOpen: true,
    coupons: [],
    /* a44 — 운영 이벤트: 상점 할인·개별 가격·특가·잠금 · 업적 보상 배율 · 상점 배너 문구 */
    shop: { off: 0, lock: false, prices: {}, gemPrices: {}, promo: { id: '', price: 0 } },
    /* a45 — 🎁 상자 뽑기 할인율 */
    gacha: { off: 0 },
    achMult: 1,
    promoMsg: '',
    /* a47 — 관리자 계정 관리: 정지 목록 · 강제 닉네임 변경 목록 */
    susp: [], renames: {},
    at: 0, by: '',
  };
  const SYS_AI_LEVELS = ['auto', 'easy', 'normal', 'hard', 'pro'];
  let SYS = normSys(null, null);
  let sysNoticeSeen = '';

  /** 상점 운영 값 — 알 수 없는 값은 기본값으로 돌린다 */
  function normShopCfg(raw, base) {
    const b = Object.assign({ off: 0, lock: false, prices: {}, gemPrices: {}, promo: { id: '', price: 0 } }, base || {});
    if (!raw || typeof raw !== 'object') return b;
    if ('off' in raw) b.off = clamp(Math.round(Number(raw.off) || 0), 0, 95);
    if ('lock' in raw) b.lock = !!raw.lock;
    if ('prices' in raw) {
      const out = {};
      const src = raw.prices && typeof raw.prices === 'object' ? raw.prices : {};
      Object.keys(src).slice(0, 200).forEach((k) => {
        if (!k || k.length > 16) return;
        const v = Math.round(Number(src[k]));
        if (Number.isFinite(v) && v >= 0) out[k] = Math.min(1000000000, v);
      });
      b.prices = out;
    }
    if ('gemPrices' in raw) {
      const out = {};
      const src = raw.gemPrices && typeof raw.gemPrices === 'object' ? raw.gemPrices : {};
      Object.keys(src).slice(0, 200).forEach((k) => {
        if (!k || k.length > 16) return;
        const v = Math.round(Number(src[k]));
        if (Number.isFinite(v) && v > 0) out[k] = Math.min(1000000, v);
      });
      b.gemPrices = out;
    }
    if ('promo' in raw) {
      const p = raw.promo && typeof raw.promo === 'object' ? raw.promo : {};
      b.promo = { id: String(p.id || '').slice(0, 16), price: Math.max(0, Math.min(1000000000, Math.round(Number(p.price) || 0))) };
      if (!b.promo.id) b.promo.price = 0;
    }
    return b;
  }

  /** 🎁 상자 운영 값 — 할인율만 둔다 */
  function normGachaCfg(raw, base) {
    const b = Object.assign({ off: 0 }, base || {});
    if (!raw || typeof raw !== 'object') return b;
    if ('off' in raw) b.off = clamp(Math.round(Number(raw.off) || 0), 0, 95);
    return b;
  }

  function normSys(raw, base) {
    const s = Object.assign({}, SYS_DEF, base || {});
    if (!raw || typeof raw !== 'object') return s;
    if ('notice' in raw) s.notice = String(raw.notice || '').slice(0, 160);
    if ('noticeKind' in raw) s.noticeKind = raw.noticeKind === 'warn' ? 'warn' : 'info';
    if ('noticeAt' in raw) s.noticeAt = Number(raw.noticeAt) || 0;
    if ('maint' in raw) s.maint = !!raw.maint;
    if ('maintMsg' in raw) s.maintMsg = String(raw.maintMsg || '').slice(0, 160);
    if ('turnSec' in raw) s.turnSec = clamp(Math.round(Number(raw.turnSec) || 10), 8, 30);
    if ('anteMult' in raw) s.anteMult = clamp(Math.round((Number(raw.anteMult) || 1) * 10) / 10, 0.5, 3);
    if ('freeCharge' in raw) s.freeCharge = clamp(Math.round(Number(raw.freeCharge) || 0), 0, 1000000000);
    if ('aiLevel' in raw) s.aiLevel = SYS_AI_LEVELS.indexOf(raw.aiLevel) >= 0 ? raw.aiLevel : 'auto';
    if ('bossOpen' in raw) s.bossOpen = raw.bossOpen !== false;
    if ('coupons' in raw) {
      s.coupons = (Array.isArray(raw.coupons) ? raw.coupons : [])
        .filter((c) => c && c.code)
        .map((c) => ({
          code: normCode(c.code), chips: Math.max(0, Math.round(Number(c.chips) || 0)),
          name: String(c.name || '').slice(0, 40), at: Number(c.at) || 0,
        }))
        .filter((c) => c.code && c.code.length <= 24)
        .slice(0, 40);
    }
    if ('shop' in raw) s.shop = normShopCfg(raw.shop, s.shop);
    if ('gacha' in raw) s.gacha = normGachaCfg(raw.gacha, s.gacha);
    if ('achMult' in raw) s.achMult = clamp(Math.round((Number(raw.achMult) || 1) * 10) / 10, 1, 5);
    if ('promoMsg' in raw) s.promoMsg = String(raw.promoMsg || '').slice(0, 80);
    /* a47 — 정지된 계정 목록(계정 id·닉네임·사유)과 강제 닉네임 변경 목록(계정 id → 새 닉네임) */
    if ('susp' in raw) {
      s.susp = (Array.isArray(raw.susp) ? raw.susp : [])
        .filter((x) => x && (x.id || x.nick))
        .map((x) => ({
          id: String(x.id || '').slice(0, 40), nick: String(x.nick || '').slice(0, 10),
          reason: String(x.reason || '').slice(0, 80), at: Number(x.at) || 0, by: String(x.by || '').slice(0, 10),
        }))
        .slice(0, 200);
    }
    if ('renames' in raw) {
      const out = {};
      const src = raw.renames && typeof raw.renames === 'object' ? raw.renames : {};
      Object.keys(src).slice(0, 200).forEach((k) => {
        if (!k || k.length > 40) return;
        const v = src[k];
        const to = String(v && typeof v === 'object' ? v.to : v || '').trim().slice(0, 10);
        if (!to) return;
        out[k] = { to, at: Number(v && v.at) || 0, by: String((v && v.by) || '').slice(0, 10) };
      });
      s.renames = out;
    }
    if ('at' in raw) s.at = Number(raw.at) || 0;
    if ('by' in raw) s.by = String(raw.by || '').slice(0, 10);
    return s;
  }

  function loadSys() {
    try {
      const raw = JSON.parse(localStorage.getItem(SYSKEY) || 'null');
      SYS = normSys(raw, null);
      sysNoticeSeen = '';      /* 앱을 새로 열면 떠 있는 공지는 다시 한 번 보여 준다 */
    } catch (e) { SYS = normSys(null, null); }
  }
  function saveSys() {
    try { localStorage.setItem(SYSKEY, JSON.stringify(SYS)); } catch (e) { /* ignore */ }
  }
  /** 설정을 적용하고 화면에 바로 반영한다 — remote 면 다른 기기에서 온 변경 */
  function applySys(kind, data, opts) {
    const remote = !!(opts && opts.remote);
    if (kind === 'notice') {
      if (data && (data.text || data.maint)) {
        SYS = normSys({ notice: data.text || '', noticeKind: data.kind, noticeAt: data.at || Date.now(), maint: !!data.maint, maintMsg: data.maintMsg || '' }, SYS);
      } else {
        SYS = normSys({ notice: '', noticeAt: 0, maint: false, maintMsg: '' }, SYS);
      }
    } else {
      /* 설정이 비워진 retained(빈 설정)라면 마지막으로 알던 값을 그대로 둔다 */
      SYS = normSys(data || {}, SYS);
    }
    saveSys();
    renderSysBars();
    renderCouponState();
    if (screen === 'scHome') { renderBossCard(); }
    if (remote) {
      /* a47 — 서버가 정한 강제 닉네임·정지 상태를 이 계정에 바로 반영 */
      try { applyForcedRename(); } catch (e) { /* ignore */ }
      const s = iAmSuspended();
      if (s) { renderSuspBar(); toast(`정지된 계정입니다${s.reason ? ' — ' + s.reason : ''}`, true); }
      else renderSuspBar();
    }
    if (remote && adminActive()) refreshAdminRemote(kind);
  }
  /** 다른 기기에서 설정이 바뀌었을 때 콘솔이 열려 있으면 안내만 갱신한다 (입력 중인 값을 덮지 않는다) */
  function refreshAdminRemote(kind) {
    const box = $('#adminBody');
    const host = $('#homeAdmin');
    if (!box || !host || host.hidden) return;
    const st = $('#admRemote');
    if (st) {
      st.textContent = (kind === 'notice' ? '서버 공지·점검' : '서버 설정') + '이(가) 다른 곳에서 갱신되었습니다 (' + new Date().toLocaleTimeString('ko-KR') + ')';
      st.hidden = false;
    }
    renderAdmStatus();
    renderAdmUsers();
    renderAdmRooms();
  }

  /** 화면 위 고정 띠 — 공지 · 점검 안내 (모든 화면 공통) */
  function renderSysBars() {
    const bar = $('#sysNotice');
    if (bar) {
      const on = !!SYS.notice && SYS.notice !== sysNoticeSeen;
      bar.hidden = !on;
      if (on) {
        bar.className = 'sysbar' + (SYS.noticeKind === 'warn' ? ' warn' : '');
        const t = $('#sysNoticeText');
        if (t) t.textContent = SYS.notice;
      }
    }
    const mb = $('#sysMaint');
    if (mb) {
      mb.hidden = !SYS.maint;
      if (SYS.maint) {
        const t = $('#sysMaintText');
        if (t) t.textContent = SYS.maintMsg || '지금은 점검 시간입니다 — 새 게임·방 만들기가 잠시 막혀 있습니다.';
      }
      /* 공지 띠와 점검 띠가 겹치지 않게 */
      mb.style.top = (bar && !bar.hidden) ? (bar.offsetHeight + 'px') : '0';
    }
    /* 띠가 떠 있는 동안 화면을 그만큼 내려 머리말을 가리지 않는다 */
    renderSuspBar(bar, mb);
    const sb = $('#sysSusp');
    const shell = document.getElementById('app');
    if (shell) {
      const h = (bar && !bar.hidden ? bar.offsetHeight : 0) + (mb && !mb.hidden ? mb.offsetHeight : 0)
        + (sb && !sb.hidden ? sb.offsetHeight : 0);
      shell.style.top = h ? h + 'px' : '';
    }
    const admBtn = $('#btnAdminConsole');
    if (admBtn) admBtn.hidden = !adminActive();
  }
  /** 정지된 계정 안내 띠 — 공지·점검 띠 아래에 쌓인다 */
  function renderSuspBar(bar, mb) {
    const sb = $('#sysSusp');
    if (!sb) return;
    const s = iAmSuspended();
    sb.hidden = !s;
    if (!s) return;
    const n = bar === undefined ? $('#sysNotice') : bar;
    const m = mb === undefined ? $('#sysMaint') : mb;
    const t = $('#sysSuspText');
    if (t) t.textContent = `정지된 계정입니다${s.reason ? ' — ' + s.reason : ''} · 게임·방 입장이 제한됩니다`;
    sb.style.top = ((n && !n.hidden ? n.offsetHeight : 0) + (m && !m.hidden ? m.offsetHeight : 0)) + 'px';
  }

  /** 점검·설정 때문에 지금 시작할 수 없는가 — 관리자는 통과(점검 중에도 콘솔 조작) */
  function sysLocked(what) {
    if (adminActive() || !SYS.maint) return false;
    const lead = SYS.maintMsg || (what ? what + '은(는) 지금 점검 중입니다' : '지금은 점검 중입니다');
    toast(lead + ' — 잠시 후 다시 시도해 주세요', true);
    return true;
  }
  /** 관리자 계정은 게임에 참가할 수 없다 — 관전·관리만 */
  function adminPlayBlocked(what) {
    if (!adminActive()) return false;
    const label = what || '게임';
    notice(`관리자 계정은 게임에 참가할 수 없습니다.\n\n${label}에는 들어갈 수 없고, 온라인 방은 「관리자 관전」으로만 둘러볼 수 있습니다.\n플레이하려면 🛒 상점 창 아래 「관리자 코드」에서 관리자 모드를 해제해 주세요.`);
    return true;
  }
  const sysTurnMs = () => clamp(Math.round(SYS.turnSec * 1000), 8000, 30000);
  const sysFreeCharge = () => Math.max(0, Math.round(Number(SYS.freeCharge) || 0));

  /* ---- a47 — 관리자 계정 관리: 정지 · 강제 닉네임 ---- */
  const suspList = () => (Array.isArray(SYS.susp) ? SYS.susp : []);
  /** 이 계정(또는 닉네임)의 정지 기록 — 계정 id 우선, 없으면 닉네임으로 찾는다 */
  function suspEntryOf(id, nick) {
    const nk = String(nick || '').trim().toLowerCase();
    return suspList().find((x) => (id && x.id && String(x.id) === String(id))
      || (nk && x.nick && String(x.nick).trim().toLowerCase() === nk)) || null;
  }
  /** 내가 정지된 계정인가 — 관리자 계정은 제한하지 않는다 */
  function iAmSuspended() {
    if (adminActive()) return null;
    if (W.suspLocal && W.suspLocal.on) return W.suspLocal;
    return suspEntryOf(ACC && ACC.id, W.nick || (ACC && ACC.nick));
  }
  /** 정지된 계정의 게임·방 입장을 막고 안내한다 */
  function suspBlock(what) {
    const s = iAmSuspended();
    if (!s) return false;
    notice(`정지된 계정입니다.\n\n${what ? what + '을(를) 할 수 없습니다.' : '지금은 게임을 할 수 없습니다.'}${s.reason ? `\n사유: ${s.reason}` : ''}\n\n문의는 운영자에게 해 주세요.`);
    return true;
  }
  /** 콘솔에서 정한 강제 닉네임을 내 로컬 계정에 적용한다(한 번만) */
  function applyForcedRename() {
    if (!ACC || !ACC.id) return false;
    const r = (SYS.renames || {})[ACC.id];
    if (!r || !r.to) return false;
    const to = String(r.to).trim();
    if (!to || to === String(ACC.nick || '').trim()) return false;
    const res = Store.rename(ACC.id, to);
    if (res.err) { toast('관리자 닉네임 변경을 적용하지 못했습니다: ' + res.err, true); return false; }
    ACC.nick = res.nick;
    W.nick = res.nick;
    saveWallet();
    try { Net.setNick(res.nick); } catch (e) { /* ignore */ }
    renderHome();
    publishLb(true);
    toast(`관리자가 닉네임을 변경했습니다 — ${res.nick}`);
    return true;
  }

  /* ---- 관리자 콘솔 · 개인 명령 처리 ---- */
  function onSysMessage(kind, data) {
    if (kind === 'config' || kind === 'notice') {
      /* 내가 보낸 것이 그대로 되돌아온 경우에도 상태는 맞춘다 */
      applySys(kind, data, { remote: !(data && data.src && data.src === Net.SID) });
      return;
    }
    if (kind === 'gift') {
      applyGift(data);
      return;
    }
    if (kind === 'events') {
      applyEvents(data);
      return;
    }
    if (kind === 'cmd') {
      applySysCmd(data);
    }
  }

  /* v2.20.0 — 관리자 지급·전체 뿌리기로 받은 아이템 목록(되팔기 불가) */
  function grantedList() { if (!Array.isArray(W.granted)) W.granted = []; return W.granted; }
  function isGrantedItem(id) { return !!id && grantedList().indexOf(id) >= 0; }
  function markGrantedItem(id) {
    if (!id) return;
    const list = grantedList();
    if (list.indexOf(id) < 0) {
      list.push(id);
      if (list.length > 200) W.granted = list.slice(-200);
    }
  }

  /* a210 — 꾸미기 한 종류를 지갑에 넣는다(관리자 지급 · 이벤트 보상 · 전체 뿌리기 공통)
     v2.20.0 — opts.granted 면 「지급템」으로 표시해 상점에서 되팔 수 없게 한다 */
  function grantCosItem(kind, id, opts) {
    const k = String(kind || '').slice(0, 4);
    const iid = String(id || '').slice(0, 16);
    if (!k || !iid) return { err: '상품을 고르지 못했습니다' };
    const it = cosItemOf(k, iid);
    if (!it) return { err: '없는 상품입니다' };
    if (!Array.isArray(W.cosOwned)) W.cosOwned = [];
    /* 비밀 임티는 코드를 몰라도 쓸 수 있게 같이 드러낸다 */
    if (it.tier === 'secret' && !Array.isArray(W.secretEmotes)) W.secretEmotes = [];
    if (it.tier === 'secret' && W.secretEmotes.indexOf(it.id) < 0) W.secretEmotes.push(it.id);
    const dup = W.cosOwned.indexOf(it.id) >= 0;
    if (!dup) W.cosOwned.push(it.id);
    /* 관리자 지급 · 전체 뿌리기로 받은 것은 되팔기 불가로 기록 */
    if (opts && opts.granted) markGrantedItem(it.id);
    markNewCos([it.id]);
    saveWallet();
    return { ok: true, dup, granted: isGrantedItem(it.id), name: it.name || it.text || it.id, kind: k, id: it.id };
  }
  /** 무료 뽑기권 지급 · 사용 */
  function ticketCount(boxId) { return Math.max(0, Math.round(Number((W.tickets || {})[boxId]) || 0)); }
  function addTicket(boxId, n) {
    const id = String(boxId || '').slice(0, 16);
    if (!id) return 0;
    if (!W.tickets || typeof W.tickets !== 'object') W.tickets = {};
    W.tickets[id] = clamp(ticketCount(id) + Math.max(1, Math.round(Number(n) || 1)), 0, 99);
    saveWallet();
    return W.tickets[id];
  }
  function useTicket(boxId) {
    const id = String(boxId || '').slice(0, 16);
    const have = ticketCount(id);
    if (have <= 0) return { err: '무료 뽑기권이 없습니다' };
    W.tickets[id] = have - 1;
    saveWallet();
    return { ok: true, left: W.tickets[id] };
  }

  /* ---------------------------------------------------------
     v2.18.1 — 관리자 재화 명령을 「지금 앉아 있는 자리」까지 반영한다
     · 게임 좌석(T.players[].chips)과 지갑(W.chips)은 따로 움직이고,
       판이 끝나면 W.chips = 좌석 쩐 으로 덮어쓴다(정산·방 복귀·방장 state 수신 모두).
       그래서 지갑만 고치면 홈에서는 잠깐 보였다가 다음 판에 그대로 되돌아갔다(제보된 버그).
       → 지갑을 고칠 때 좌석·방 명단도 같이 맞춰 어느 쪽이 덮어써도 결과가 같게 한다.
     --------------------------------------------------------- */
  function admSeatChipsNow() {
    /* 보스전은 입장료만 탁에 올리고 나머지는 탁 밖(T.boss.outside)에 둔다 — 좌석은 그만큼 뺀다 */
    const outside = T && T.boss ? Math.max(0, Math.round(Number(T.boss.outside) || 0)) : 0;
    return Math.max(0, Math.round(Number(W.chips) || 0) - outside);
  }
  function admSyncSeatMoney() {
    const seat = admSeatChipsNow();
    let touched = false;
    const me = T && Array.isArray(T.players) ? T.players.find((p) => p.id === VIEW.myId) : null;
    if (me) {
      me.chips = seat;
      /* 좌석이 0 이 되면 엔진 규칙과 같게 올인으로 둔다(턴이 돌아와 빈 쩐으로 베팅하는 일 방지) */
      if (seat <= 0) me.allIn = true;
      else if (me.allIn && !me.folded) me.allIn = false;
      touched = true;
    }
    const rp = ROOM.players.find((p) => p.id === VIEW.myId);
    if (rp) { rp.chips = seat; touched = true; }
    if (!touched) return false;
    if (VIEW.role === 'solo') {
      try { renderMe(); } catch (e) { /* ignore */ }
      return true;
    }
    if (VIEW.role === 'host') {
      /* 방장이 정답 — 좌석 상태(state)와 방 명단(room)을 함께 다시 보낸다 */
      try { if (T) sync(); } catch (e) { /* ignore */ }
      try { syncRoom(); } catch (e) { /* ignore */ }
      return true;
    }
    if (VIEW.role === 'guest') {
      /* 참가자는 방장에게 알린다 — 좌석 쩐의 주인은 방장이고, 방장 state 가 내 지갑을 덮어쓴다 */
      Net.sendRoom({ t: 'chips', from: Net.SID, chips: seat });
      try { if (screen === 'scGame') renderMe(); else renderWait(); } catch (e) { /* ignore */ }
      return true;
    }
    return true;
  }

  function applySysCmd(cmd) {
    if (!cmd || !cmd.act) return;
    const cid = String(cmd.cid || '');
    if (!Array.isArray(W.sysDone)) W.sysDone = [];
    if (cid && W.sysDone.indexOf(cid) >= 0) return;          /* 같은 명령 두 번 적용 금지 */
    /* 예전 명령이 다시 배달된 경우(모바일 복귀·재접속 때 retained 재수신) — 보낸 사람별 마지막 적용 시각보다
       오래된 명령은 이미 지난 일이므로 건너뛴다. cid 목록이 넘쳐도 두 번 지급·차감되지 않는다. */
    const src = String(cmd.src || '');
    const at = Math.round(Number(cmd.at) || 0);
    if (!W.sysAt || typeof W.sysAt !== 'object') W.sysAt = {};
    const lastAt = Math.round(Number(W.sysAt[src]) || 0);
    if (src && at && lastAt && at < lastAt) return;
    if (cid) { W.sysDone.push(cid); if (W.sysDone.length > 120) W.sysDone = W.sysDone.slice(-120); }
    if (src && at) W.sysAt[src] = Math.max(lastAt, at);
    if (cmd.act === 'chips') {
      const amt = Math.round(Number(cmd.amt) || 0);
      if (!amt) return;
      W.chips = Math.max(0, Math.round((W.chips || 0) + amt));
      saveWallet();
      admSyncSeatMoney();
      renderHome();
      if (T && screen === 'scGame') renderMe();
      toast(amt > 0 ? `관리자 지급 · +${fmt(amt)}쩐` : `관리자 차감 · ${fmt(amt)}쩐`);
      publishLb(true);
      return;
    }
    if (cmd.act === 'gems') {
      const amt = Math.round(Number(cmd.amt) || 0);
      if (!amt) return;
      W.gems = Math.max(0, gemsVal() + amt);
      saveWallet();
      renderGemBits();
      renderHome();
      if ($('#modalGacha') && !$('#modalGacha').hidden) renderGacha();
      if ($('#modalCos') && !$('#modalCos').hidden) renderCos();
      toast(amt > 0 ? `관리자 지급 · 💎+${fmt(amt)} 보석` : `관리자 차감 · 💎${fmt(amt)} 보석`);
      return;
    }
    if (cmd.act === 'hideRank') {
      W.hideRank = !!cmd.on;
      saveWallet();
      renderRankBoard();
      publishLb(true);
      toast(cmd.on ? '관리자가 순위표에서 내 기록을 숨겼습니다' : '순위표에 다시 올랐습니다');
      return;
    }
    /* a47 — 관리자 계정 관리: 정지 · 강제 닉네임 · 재화 직접 설정 · 강제 로그아웃 */
    if (cmd.act === 'suspend') {
      const on = cmd.on !== false;
      W.suspLocal = on ? { on: true, reason: String(cmd.reason || '').slice(0, 80), at: Date.now() } : null;
      saveWallet();
      renderSysBars();
      renderHome();
      toast(on ? `관리자가 계정을 정지했습니다${cmd.reason ? ' — ' + cmd.reason : ''}` : '계정 정지가 해제되었습니다', on);
      if (on && ROOM.id) {
        try {
          if (VIEW.role === 'solo') autoLeaveNow('정지된 계정입니다');
          else leaveRoom();
        } catch (e) { /* ignore */ }
      }
      return;
    }
    if (cmd.act === 'rename') {
      const to = String(cmd.to || '').trim().slice(0, 10);
      if (!to || !ACC) return;
      if (!SYS.renames || typeof SYS.renames !== 'object') SYS.renames = {};
      SYS.renames[ACC.id] = { to, at: Date.now(), by: String(cmd.src || '') };
      saveSys();
      applyForcedRename();
      return;
    }
    if (cmd.act === 'chipsSet') {
      const v = Math.max(0, Math.round(Number(cmd.val) || 0));
      W.chips = v;
      saveWallet();
      admSyncSeatMoney();
      renderHome();
      if (T && screen === 'scGame') renderMe();
      toast(`관리자가 손 쩐을 ${fmt(v)}쩐으로 맞췄습니다`);
      publishLb(true);
      return;
    }
    if (cmd.act === 'gemsSet') {
      const v = Math.max(0, Math.round(Number(cmd.val) || 0));
      W.gems = v;
      saveWallet();
      renderGemBits();
      renderHome();
      toast(`관리자가 보석을 💎${fmt(v)}으로 맞췄습니다`);
      return;
    }
    if (cmd.act === 'logout') {
      try { goOffline(); } catch (e) { /* ignore */ }
      try { Store.logout(); } catch (e) { /* ignore */ }
      ACC = null;
      dropReserve();
      /* 예약된 순위 기록 발행이 로그아웃 뒤에 살아나지 않게 멈춘다 */
      try { clearTimeout(lbTimer); } catch (e) { /* ignore */ }
      try { Net.clearLb(); } catch (e) { /* ignore */ }
      try { Net.setAccount(''); } catch (e) { /* ignore */ }
      toast(`관리자가 로그아웃시켰습니다${cmd.reason ? ' — ' + cmd.reason : ''}`, true);
      goNick();
      return;
    }
    if (cmd.act === 'msg') {
      notice(String(cmd.text || '').slice(0, 200) || '관리자 안내');
      return;
    }
    /* a210 — 관리자 · 이벤트가 특정 계정에 꾸미기 한 종류를 직접 지급 */
    if (cmd.act === 'giveItem') {
      const r = grantCosItem(cmd.kind, cmd.id, { granted: true });
      if (r.err) { toast(r.err, true); return; }
      renderHome();
      renderHomeCos();
      if ($('#modalCos') && !$('#modalCos').hidden) renderCos();
      if ($('#modalShop') && !$('#modalShop').hidden) renderShop();
      if ($('#modalGacha') && !$('#modalGacha').hidden) renderGacha();
      toast(r.dup
        ? `관리자 지급 · ‘${r.name}’ — 이미 가지고 있습니다(중복)`
        : `관리자 지급 · ‘${r.name}’ 획득!${cmd.note ? ' · ' + String(cmd.note).slice(0, 60) : ''}`);
      return;
    }
    /* a210 — 무료 뽑기권 지급 */
    if (cmd.act === 'ticket') {
      const id = String(cmd.box || 'secretbox').slice(0, 16);
      const n = Math.max(1, Math.min(5, Math.round(Number(cmd.n) || 1)));
      addTicket(id, n);
      renderHome();
      if ($('#modalGacha') && !$('#modalGacha').hidden) renderGacha();
      if ($('#modalEvent') && !$('#modalEvent').hidden) renderEvent();
      toast(`🎁 무료 뽑기권 ${n}장 도착 — 🛒 상점 › 🎁 상자에서 바로 열 수 있습니다`);
      return;
    }
  }

  /* ---- 동적 쿠폰 — 관리자가 콘솔에서 발급한 쿠폰도 쿠폰함에서 쓴다 ---- */
  function dynCoupons() {
    const out = {};
    (SYS.coupons || []).forEach((c) => { if (c && c.code) out[normCode(c.code)] = { chips: Math.max(0, Math.round(Number(c.chips) || 0)), name: c.name || (fmt(c.chips) + '쩐 이벤트 쿠폰'), event: true }; });
    return out;
  }
  function couponOf(code) {
    const key = normCode(code);
    if (!key) return null;
    if (COUPONS[key]) return COUPONS[key];
    return dynCoupons()[key] || null;
  }
  function allCouponCodes() {
    return Object.keys(COUPONS).concat(Object.keys(dynCoupons())).filter((c, i, a) => a.indexOf(c) === i);
  }

  /* ---------------------------------------------------------
     🛠️ 관리자 콘솔 — 코드 수정 없이 바로 서버를 돌린다
     --------------------------------------------------------- */
  /* a46 — 관리자는 게임을 못 뛰므로 관리 탭(콘솔)을 홈 메인으로 끌어냈다.
     콘솔은 모달이 아니라 홈 본문(#homeAdmin) 안에 바로 펼쳐지고,
     헤더의 「🛠️ 관리」는 그 칸으로 내려가며 새로 고치는 역할만 한다. */
  function openAdminConsole() {
    if (!adminActive()) { toast('관리자 모드에서만 열 수 있습니다', true); return; }
    if (screen !== 'scHome') { try { go('scHome'); } catch (e) { /* ignore */ } }
    const host = $('#homeAdmin');
    if (host) host.hidden = false;
    renderAdminConsole();
    if (!Net.connected) Net.connect();
    renderAdmRooms();
    renderAdmUsers();
    syncAdminHome();
    if (host) { try { host.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (e) { /* ignore */ } }
  }

  /** 관리자 모드일 때 홈 메인을 콘솔 화면으로 — 일반 유저에게는 아무 흔적도 없다 */
  function syncAdminHome() {
    const adm = adminActive();
    const host = $('#homeAdmin');
    const sc = $('#scHome');
    const modes = $('#homeModes');
    if (sc) sc.classList.toggle('admhome', adm);
    if (modes) modes.classList.toggle('admmodes', adm);
    if (host) host.hidden = !adm;
    const body = $('#adminBody');
    if (adm) {
      if (body && !body.querySelector('.adm-card')) renderAdminConsole();
    } else if (body && body.innerHTML) {
      body.innerHTML = '';
    }
  }

  function renderAdminConsole() {
    const box = $('#adminBody');
    if (!box) return;
    box.innerHTML = `
      <p class="adm-lead">관리자 계정은 게임에 <b>참가하지 않고</b> 관전·운영만 합니다. 여기서 바꾼 값은 <b>접속 중인 모든 화면</b>에 즉시 적용되고, 서버(retained)에 남아 새로 들어온 사람에게도 그대로 적용됩니다.</p>
      <div class="adm-live" id="admStatus"></div>
      <p class="adm-remote" id="admRemote" hidden></p>
      <nav class="adm-nav" id="admNav" aria-label="관리자 콘솔 바로가기">
        <button type="button" data-adm="sec" data-sec="admCardNotice">📢 공지·점검</button>
        <button type="button" data-adm="sec" data-sec="admCardLive">⚙️ 라이브 설정</button>
        <button type="button" data-adm="sec" data-sec="admCardEvent">🎉 이벤트</button>
        <button type="button" data-adm="sec" data-sec="admShopCard">🛒 상점·이벤트</button>
        <button type="button" data-adm="sec" data-sec="admCardCoupon">🎟️ 쿠폰</button>
        <button type="button" data-adm="sec" data-sec="admCardRooms">🚪 열린 방</button>
        <button type="button" data-adm="sec" data-sec="admCardUsers">👥 유저 관리</button>
        <button type="button" data-adm="sec" data-sec="admCardGift">🎁 전체 뿌리기</button>
      </nav>

      <section class="adm-card" id="admCardNotice">
        <h3>📢 공지 · 점검</h3>
        <div class="adm-row">
          <input id="admNoticeIn" class="adm-in grow" maxlength="120" placeholder="모든 화면 위에 띄울 공지 (예: 오늘 21시 점검)">
          <button class="btn primary sm" type="button" data-adm="noticeOn">공지 띄우기</button>
          <button class="btn ghost sm" type="button" data-adm="noticeOff">공지 내리기</button>
        </div>
        <div class="adm-row">
          <label class="adm-check"><input type="checkbox" id="admMaintIn"> 점검 모드</label>
          <input id="admMaintMsg" class="adm-in grow" maxlength="120" placeholder="점검 안내 문구 (예: 잠시 후 다시 열립니다)">
          <button class="btn ghost sm" type="button" data-adm="maintApply">점검 적용</button>
        </div>
        <div class="adm-row adm-presets">
          <span class="adm-dim">공지 프리셋</span>
          <button class="btn ghost xs" type="button" data-adm="preset" data-msg="🎉 반값 세일 진행중! 🛒 상점 50% 할인">🎉 반값 세일</button>
          <button class="btn ghost xs" type="button" data-adm="preset" data-msg="⏱️ 잠시 후 점검합니다 — 진행 중인 판을 마무리해 주세요">⏱️ 점검 예고</button>
          <button class="btn ghost xs" type="button" data-adm="preset" data-msg="🛒 새 이모티콘 입고! 상점 › 이모티콘에서 확인하세요">🛒 신상 입고</button>
          <button class="btn ghost xs" type="button" data-adm="preset" data-msg="🏆 업적 보상 2배 이벤트 진행중!">🏆 보상 2배</button>
        </div>
        <p class="adm-now" id="admNoticeNow"></p>
      </section>

      <section class="adm-card" id="admCardLive">
        <h3>⚙️ 라이브 설정 <small>모든 유저에게 즉시 적용</small></h3>
        <div class="adm-grid">
          <label class="adm-f"><span>턴 제한 시간 <b id="admTurnOut">10초</b></span>
            <input type="range" id="admTurn" min="8" max="30" step="1"></label>
          <label class="adm-f"><span>기본 판돈 배율 <b id="admAnteOut">1.0x</b></span>
            <input type="range" id="admAnte" min="0.5" max="3" step="0.1"></label>
          <label class="adm-f"><span>0원 무료 충전</span>
            <input type="number" id="admFree" min="0" max="100000000" step="1000"></label>
          <label class="adm-f"><span>AI 난이도</span>
            <select id="admAi">
              <option value="auto">자동 (레이팅)</option>
              <option value="easy">초보</option>
              <option value="normal">보통</option>
              <option value="hard">고수</option>
              <option value="pro">타짜</option>
            </select></label>
          <label class="adm-check wide"><input type="checkbox" id="admBoss"> 보스전 입장 허용</label>
        </div>
        <div class="adm-row">
          <button class="btn primary sm" type="button" data-adm="cfgApply">적용</button>
          <button class="btn ghost sm" type="button" data-adm="cfgReset">기본값 복원</button>
        </div>
      </section>

      <section class="adm-card" id="admCardEvent">
        <h3>🎉 이벤트 <small>미션 · 미니게임 만들기</small></h3>
        <div class="adm-ev-grid">
          <label class="adm-f wide"><span>이벤트 제목</span>
            <input id="admEvTitle" class="adm-in grow" maxlength="40" placeholder="예: 10판 플레이하고 5만쩐 받기"></label>
          <label class="adm-f"><span>종류</span>
            <select id="admEvKind" class="adm-in">
              <option value="mission">🎯 섯다 미션</option>
              <option value="timer">⏱️ 10초 정확히 맞추기</option>
              <option value="rps">✊ 가위바위보 연승</option>
              <option value="lucky">🎲 행운 숫자 뽑기</option>
            </select></label>
          <label class="adm-f"><span>미션 (섯다 미션일 때)</span>
            <select id="admEvMission" class="adm-in">
              <option value="play">🎴 판수 플레이</option>
              <option value="win">🏆 승리</option>
              <option value="streak">🔥 연승 달성</option>
              <option value="ttaeng">🃏 땡 승리</option>
              <option value="gwang">💡 광땡 승리</option>
              <option value="allin">💥 올인 승리</option>
            </select></label>
          <label class="adm-f"><span>목표 (판·승·연승·횟수)</span>
            <input id="admEvGoal" class="adm-in num" type="number" min="1" max="999" step="1" value="10"></label>
          <label class="adm-f"><span>⏱️ 목표 시간(초)</span>
            <input id="admEvTarget" class="adm-in num" type="number" min="1" max="60" step="0.01" value="10"></label>
          <label class="adm-f"><span>⏱️ 허용 오차</span>
            <select id="admEvTol" class="adm-in">
              <option value="0.1">±0.10초</option>
              <option value="0.25" selected>±0.25초</option>
              <option value="0.5">±0.50초</option>
              <option value="1">±1.00초</option>
            </select></label>
          <label class="adm-f"><span>하루 도전 횟수 (0=무제한)</span>
            <input id="admEvTries" class="adm-in num" type="number" min="0" max="50" step="1" value="0"></label>
          <label class="adm-f"><span>기간</span>
            <select id="admEvDays" class="adm-in">
              <option value="0">무기한</option>
              <option value="1">1일</option>
              <option value="3">3일</option>
              <option value="7" selected>7일</option>
              <option value="30">30일</option>
            </select></label>
          <label class="adm-f"><span>보상 쩐</span>
            <input id="admEvChips" class="adm-in num" type="number" min="0" step="10000" placeholder="0"></label>
          <label class="adm-f"><span>보상 💎 보석</span>
            <input id="admEvGems" class="adm-in num" type="number" min="0" step="1" placeholder="0"></label>
          <label class="adm-f"><span>보상 꾸미기</span>
            <select id="admEvCosKind" class="adm-in">${admKindOptions('')}</select></label>
          <label class="adm-f"><span>꾸미기 상품</span>
            <select id="admEvCosItem" class="adm-in grow"><option value="">없음</option></select></label>
          <label class="adm-check wide"><input type="checkbox" id="admEvTicket"> 보상으로 🤫 비밀 임티 상자 무료권 1장 주기</label>
        </div>
        <div class="adm-row">
          <button class="btn primary sm" type="button" data-adm="evAdd">🎉 이벤트 등록</button>
          <button class="btn ghost sm" type="button" data-adm="evClear">모든 이벤트 내리기</button>
        </div>
        <p class="adm-hint">등록한 이벤트는 <b>접속 중인 모든 화면</b>의 「🎉 이벤트」 탭에 뜨고, 기간이 지나면 자동으로 사라집니다. 목표를 채우면 유저가 <b>보상 받기</b>를 누려 수령합니다.</p>
        <ul class="adm-list" id="admEvents"></ul>
      </section>

      <section class="adm-card" id="admShopCard">
        <h3>🛒 상점 · 이벤트 <small>할인 · 개별 가격 · 보상 배율</small></h3>
        <div class="adm-grid">
          <label class="adm-f"><span>전체 할인율</span>
            <div class="adm-inline">
              <select id="admShopOffSel" class="adm-in">
                <option value="0">할인 없음</option>
                <option value="10">10%</option>
                <option value="20">20%</option>
                <option value="30">30%</option>
                <option value="50">50%</option>
                <option value="70">70%</option>
                <option value="custom">직접 입력</option>
              </select>
              <input id="admShopOff" class="adm-in num" type="number" min="0" max="95" step="1" placeholder="%">
            </div></label>
          <label class="adm-f"><span>업적 보상 배율</span>
            <select id="admAchMult" class="adm-in">
              <option value="1">1배 (기본)</option>
              <option value="1.5">1.5배</option>
              <option value="2">2배</option>
              <option value="3">3배</option>
            </select></label>
          <label class="adm-f"><span>🎁 상자 할인율</span>
            <div class="adm-inline">
              <select id="admGachaOffSel" class="adm-in">
                <option value="0">할인 없음</option>
                <option value="10">10%</option>
                <option value="20">20%</option>
                <option value="30">30%</option>
                <option value="50">50%</option>
                <option value="custom">직접 입력</option>
              </select>
              <input id="admGachaOff" class="adm-in num" type="number" min="0" max="95" step="1" placeholder="%">
            </div></label>
          <label class="adm-check wide"><input type="checkbox" id="admShopLock"> 상점 잠금 — 구매 막기</label>
          <label class="adm-f wide"><span>상점 배너 문구</span>
            <input id="admPromoMsg" class="adm-in grow" maxlength="60" placeholder="예: 🎉 반값 세일 진행중!"></label>
        </div>
        <div class="adm-row">
          <button class="btn primary sm" type="button" data-adm="shopApply">할인·배율·배너 적용</button>
          <button class="btn ghost sm" type="button" data-adm="shopReset">할인·잠금 해제</button>
        </div>
        <p class="adm-now" id="admShopNow"></p>
        <div class="adm-row">
          <select id="admPriceKind" class="adm-in">
            <option value="bd">배경</option><option value="fr">테두리</option><option value="ti">칭호</option><option value="nt">이름표</option><option value="av">아바타</option><option value="cs">카드 스킨</option><option value="tb">🎴 게임 판</option><option value="em">이모티콘</option>
          </select>
          <select id="admPriceItem" class="adm-in grow"></select>
          <select id="admPriceCur" class="adm-in" title="가격을 매길 재화">
            <option value="chips">🪙 쩐</option><option value="gem">💎 보석</option>
          </select>
          <input id="admPriceVal" class="adm-in num" type="number" min="0" step="1000" placeholder="가격">
          <button class="btn primary sm" type="button" data-adm="priceSet">가격 지정</button>
          <button class="btn ghost sm" type="button" data-adm="priceClear">기본가 복원</button>
        </div>
        <div class="adm-row">
          <select id="admPromoItem" class="adm-in grow"></select>
          <input id="admPromoVal" class="adm-in num" type="number" min="0" step="1000" placeholder="특가">
          <button class="btn primary sm" type="button" data-adm="promoSet">특가 지정</button>
          <button class="btn ghost sm" type="button" data-adm="promoClear">특가 해제</button>
        </div>
        <p class="adm-hint">지정가 → 특가 → 전체 할인 순서로 계산됩니다. 할인 중에는 상점에 원가 취소선과 <b>N% OFF</b> 배지가 함께 뜨고, 결제되는 금액도 할인가입니다.</p>
        <p class="adm-hint">🔒 비밀 사진 임티(<b>es1~es19</b>)도 이 목록에서 가격을 조종합니다 — 이모티콘을 고르고 <b>🪙 쩐</b> 또는 <b>💎 보석</b>으로 값을 넣으면 상점에 바로 반영됩니다. 보석 값을 매기면 그 상품은 보석으로 결제됩니다.</p>
      </section>

      <section class="adm-card" id="admCardCoupon">
        <h3>🎟️ 즉석 이벤트 쿠폰</h3>
        <div class="adm-row">
          <input id="admCpCode" class="adm-in code" maxlength="20" placeholder="쿠폰 코드 (예: EVENT50K)">
          <input id="admCpAmt" class="adm-in num" type="number" min="0" step="1000" placeholder="지급 쩐">
          <button class="btn primary sm" type="button" data-adm="cpAdd">발급</button>
        </div>
        <ul class="adm-list" id="admCoupons"></ul>
      </section>

      <section class="adm-card" id="admCardRooms">
        <h3>🚪 열린 방 <small>강제 폭파 · 관리자 관전</small></h3>
        <ul class="adm-list" id="admRooms"></ul>
        <div class="adm-row"><button class="btn ghost sm" type="button" data-adm="roomRefresh">방 목록 새로고침</button></div>
      </section>

      <section class="adm-card" id="admCardUsers">
        <h3>👥 유저 관리 <small>정지 · 닉네임 · 재화 · 순위표</small></h3>
        <div class="adm-row">
          <select id="admUserSel" class="adm-in grow"></select>
        </div>
        <div class="adm-row u2">
          <input id="admSuspReason" class="adm-in grow" maxlength="60" placeholder="정지 사유 (비우면 사유 없음)">
          <button class="btn danger sm" type="button" data-adm="suspend" data-on="1">정지</button>
          <button class="btn primary sm" type="button" data-adm="suspend" data-on="0">해제</button>
        </div>
        <div class="adm-row u1">
          <input id="admRenameTo" class="adm-in grow" maxlength="10" placeholder="새 닉네임 (2~10자)">
          <button class="btn primary sm" type="button" data-adm="rename">닉네임 변경</button>
        </div>
        <div class="adm-row u3">
          <input id="admChipAmt" class="adm-in num" type="number" min="0" step="1000" placeholder="쩐">
          <button class="btn primary sm" type="button" data-adm="chips" data-sign="1">지급</button>
          <button class="btn ghost sm" type="button" data-adm="chips" data-sign="-1">차감</button>
          <button class="btn ghost sm" type="button" data-adm="chipsSet">설정</button>
        </div>
        <div class="adm-row u3">
          <input id="admGemAmt" class="adm-in num" type="number" min="0" step="10" placeholder="💎 보석">
          <button class="btn primary sm" type="button" data-adm="gems" data-sign="1">지급</button>
          <button class="btn ghost sm" type="button" data-adm="gems" data-sign="-1">차감</button>
          <button class="btn ghost sm" type="button" data-adm="gemsSet">설정</button>
        </div>
        <div class="adm-row u3">
          <select id="admItemKind" class="adm-in">${admKindOptions('')}</select>
          <select id="admItemId" class="adm-in grow"></select>
          <button class="btn primary sm" type="button" data-adm="giveItem">꾸미기 지급</button>
          <button class="btn ghost sm" type="button" data-adm="giveTicket">🎁 상자 무료권</button>
        </div>
        <div class="adm-row u1b">
          <button class="btn ghost sm" type="button" data-adm="hideRankSel">순위표 숨김/해제</button>
          <button class="btn danger sm" type="button" data-adm="purge">기록 삭제 · 내보내기</button>
        </div>
        <p class="adm-now" id="admUserNow"></p>
        <ul class="adm-list" id="admUsers"></ul>
      </section>

      <section class="adm-card" id="admCardGift">
        <h3>🎁 전체 뿌리기 <small>접속 중인 모두 + 나중에 오는 사람도 1회</small></h3>
        <div class="adm-row">
          <input id="admGiftTitle" class="adm-in grow" maxlength="40" placeholder="제목 (예: 주말 보너스! 모두 5만쩐)">
        </div>
        <div class="adm-row">
          <input id="admGiftChips" class="adm-in num" type="number" min="0" step="10000" placeholder="쩐">
          <input id="admGiftGems" class="adm-in num" type="number" min="0" step="1" placeholder="💎 보석">
        </div>
        <div class="adm-row">
          <select id="admGiftKind" class="adm-in">${admKindOptions('')}</select>
          <select id="admGiftItem" class="adm-in grow"><option value="">없음</option></select>
        </div>
        <div class="adm-row">
          <label class="adm-check"><input type="checkbox" id="admGiftTicket"> 🤫 비밀 임티 상자 무료권 1장</label>
        </div>
        <div class="adm-row">
          <button class="btn primary sm" type="button" data-adm="giftAll">🎁 뿌리기</button>
          <button class="btn ghost sm" type="button" data-adm="giftClear">뿌리기 내리기</button>
        </div>
        <p class="adm-hint">뿌린 선물은 서버(retained)에 남아 <b>지금 접속한 사람은 즉시</b>, <b>나중에 접속한 사람도 1회</b> 받습니다. 이미 받은 사람은 다시 받지 않습니다(계정별 수령 기록).</p>
        <p class="adm-now" id="admGiftNow"></p>
      </section>`;
    renderAdmStatus();
    renderAdmNoticeNow();
    syncAdmInputs();
    renderAdmShop();
    renderAdmCoupons();
    renderAdmRooms();
    renderAdmUsers();
    renderAdmEvent();
    renderAdmGift();
  }

  /** 현재 설정값을 콘솔 입력칸에 채운다 (콘솔을 열 때만 — 입력 중 덮지 않게) */
  function syncAdmInputs() {
    const set = (sel, v) => { const el = $(sel); if (el) el.value = v; };
    set('#admTurn', SYS.turnSec);
    set('#admAnte', SYS.anteMult);
    set('#admFree', SYS.freeCharge);
    set('#admAi', SYS.aiLevel);
    const b = $('#admBoss'); if (b) b.checked = !!SYS.bossOpen;
    const m = $('#admMaintIn'); if (m) m.checked = !!SYS.maint;
    set('#admMaintMsg', SYS.maintMsg || '');
    set('#admNoticeIn', SYS.notice || '');
    const to = $('#admTurnOut'); if (to) to.textContent = SYS.turnSec + '초';
    const ao = $('#admAnteOut'); if (ao) ao.textContent = Number(SYS.anteMult).toFixed(1) + 'x';
  }

  /** 콘솔에서 가격을 다루는 상품 목록 — 유료 꾸미기와 상점 이모티콘 */
  function shopCatalog() {
    const out = [];
    ['bd', 'fr', 'ti', 'nt', 'av', 'cs', 'tb'].forEach((k) => {
      (COS_LISTS[k] || []).forEach((it) => {
        if (listPriceOf(it)) out.push({ kind: k, id: it.id, name: it.name, price: listPriceOf(it) });
      });
    });
    EMOTES.filter((e) => e.tier === 'paid').forEach((it) => {
      out.push({ kind: 'em', id: it.id, name: it.text, price: listPriceOf(it) });
    });
    /* a46 — 🔒 비밀 임티도 관리자가 가격을 조종한다 (코드 전에도 목록에 보인다) */
    EMOTES.filter((e) => e.tier === 'secret').forEach((it) => {
      out.push({ kind: 'em', id: it.id, name: `🔒 ${it.text}`, price: listPriceOf(it), secret: true });
    });
    return out;
  }
  /** 콘솔 「상점 · 이벤트」 칸을 현재 설정으로 채운다 */
  function renderAdmShop() {
    const box = $('#admShopCard');
    if (!box) return;
    const cfg = shopCfg();
    const offSel = $('#admShopOffSel');
    const offIn = $('#admShopOff');
    const off = shopOffPct();
    if (offSel) {
      const preset = ['0', '10', '20', '30', '50', '70'];
      offSel.value = preset.indexOf(String(off)) >= 0 ? String(off) : 'custom';
      offSel.onchange = () => {
        if (offSel.value !== 'custom' && offIn) offIn.value = offSel.value;
      };
    }
    if (offIn) offIn.value = off;
    const mult = $('#admAchMult');
    if (mult) mult.value = String(achBoost());
    /* 🎁 상자 할인율 */
    const gzSel = $('#admGachaOffSel');
    const gzIn = $('#admGachaOff');
    const gzOff = gachaOffPct();
    if (gzSel) {
      const preset = ['0', '10', '20', '30', '50'];
      gzSel.value = preset.indexOf(String(gzOff)) >= 0 ? String(gzOff) : 'custom';
      gzSel.onchange = () => { if (gzSel.value !== 'custom' && gzIn) gzIn.value = gzSel.value; };
    }
    if (gzIn) gzIn.value = gzOff;
    const lock = $('#admShopLock');
    if (lock) lock.checked = !!cfg.lock;
    const msg = $('#admPromoMsg');
    if (msg) msg.value = SYS.promoMsg || '';
    /* 상품 목록 — 종류를 바꾸면 그 종류의 상품만 보인다 */
    const fillItems = (sel, kindSel) => {
      if (!sel) return;
      const kind = kindSel && kindSel.value ? kindSel.value : 'bd';
      const list = shopCatalog().filter((x) => x.kind === kind);
      const want = sel.value;
      sel.innerHTML = list.map((x) => `<option value="${x.id}">${escapeHTML(x.name)} · ${fmt(x.price)}쩐</option>`).join('');
      if (want && list.some((x) => x.id === want)) sel.value = want;
    };
    const kindSel = $('#admPriceKind');
    const itemSel = $('#admPriceItem');
    if (kindSel) {
      kindSel.onchange = () => fillItems(itemSel, kindSel);
      fillItems(itemSel, kindSel);
    }
    const promoItem = $('#admPromoItem');
    if (promoItem) {
      const want = promoItem.value || cfg.promo.id;
      promoItem.innerHTML = '<option value="">특가 없음</option>' + shopCatalog().map((x) => `<option value="${x.id}">[${COS_KIND_LABEL[x.kind] || x.kind}] ${escapeHTML(x.name)} · ${fmt(x.price)}쩐</option>`).join('');
      if (want) promoItem.value = want;
    }
    const now = $('#admShopNow');
    if (now) {
      const pr = cfg.promo;
      const prIt = pr.id ? shopCatalog().find((x) => x.id === pr.id) : null;
      const ovN = Object.keys(cfg.prices || {}).length;
      const gOvN = Object.keys(cfg.gemPrices || {}).length;
      now.innerHTML = [
        off ? `<b>전체 ${off}% 할인</b>` : '할인 없음',
        `업적 보상 <b>${achBoost()}배</b>`,
        gzOff ? `상자 <b>${gzOff}% 할인</b>` : '상자 할인 없음',
        cfg.lock ? '<b>상점 잠금</b>' : '상점 열림',
        ovN ? `개별 가격 <b>${ovN}</b>개` : '개별 가격 없음',
        gOvN ? `💎 지정가 <b>${gOvN}</b>개` : '💎 지정가 없음',
        prIt ? `특가 <b>${escapeHTML(prIt.name)}</b> ${fmt(pr.price)}쩐` : '특가 없음',
        SYS.promoMsg ? `배너 “${escapeHTML(SYS.promoMsg)}”` : '배너 없음',
      ].join(' · ');
    }
  }

  function renderAdmStatus() {
    const el = $('#admStatus');
    if (!el) return;
    const br = Net.debug || {};
    el.innerHTML = `
      <span class="adm-pill ${Net.connected ? 'on' : 'off'}">${Net.connected ? '실시간 연결됨' : '연결 중…'}</span>
      <span>서버 <b>${escapeHTML(String(br.broker || '—'))}</b></span>
      <span>설정 갱신 <b>${SYS.at ? new Date(SYS.at).toLocaleTimeString('ko-KR') : '—'}</b>${SYS.by ? ' · ' + escapeHTML(SYS.by) : ''}</span>`;
  }

  function renderAdmNoticeNow() {
    const el = $('#admNoticeNow');
    if (!el) return;
    const bits = [];
    bits.push(SYS.notice ? `공지: “${escapeHTML(SYS.notice)}”` : '공지 없음');
    bits.push(SYS.maint ? `점검 중${SYS.maintMsg ? ` — ${escapeHTML(SYS.maintMsg)}` : ''}` : '점검 아님');
    el.innerHTML = bits.join(' · ');
    const m = $('#admMaintIn');
    if (m) m.checked = !!SYS.maint;
  }

  function renderAdmCoupons() {
    const ul = $('#admCoupons');
    if (!ul) return;
    const list = SYS.coupons || [];
    if (!list.length) { ul.innerHTML = '<li class="adm-empty">발급한 이벤트 쿠폰이 없습니다.</li>'; return; }
    ul.innerHTML = list.map((c) => `
      <li class="adm-li">
        <code>${escapeHTML(c.code)}</code>
        <b>${fmt(c.chips)}쩐</b>
        <span class="adm-dim">${escapeHTML(c.name || '')}</span>
        <button class="btn ghost xs" type="button" data-adm="cpDel" data-code="${escapeHTML(c.code)}">삭제</button>
      </li>`).join('');
  }

  /* a210 — 관리자 콘솔의 꾸미기 선택칸(종류 → 상품) — 배경·테두리·칭호·이름표·아바타·이모티콘·비밀 임티 */
  const ADM_COS_KINDS = [['bd', '🌌 배경'], ['fr', '🖼️ 테두리'], ['ti', '🏷️ 칭호'], ['nt', '🔖 이름표'], ['av', '🙂 아바타'], ['cs', '🃏 카드 스킨'], ['tb', '🎴 게임 판'], ['em', '😀 이모티콘'], ['se', '🤫 비밀 임티']];
  function admKindOptions(sel) {
    return ADM_COS_KINDS.map(([k, n]) => `<option value="${k}"${k === sel ? ' selected' : ''}>${n}</option>`).join('');
  }
  /** 관리자 선택칸의 종류(se = 비밀 임티) → 실제 꾸미기 종류 */
  function admRealKind(k) { return k === 'se' ? 'em' : k; }
  function admCosList(kind) {
    if (kind === 'em') return EMOTES.filter((e) => e.tier === 'paid' && !e.secret).map((e) => ({ id: e.id, name: e.text || e.id }));
    if (kind === 'se') return EMOTES.filter((e) => e.tier === 'secret').map((e) => ({ id: e.id, name: `🤫 ${e.text || e.id}` }));
    return (COS_LISTS[kind] || []).map((it) => ({ id: it.id, name: it.name || it.id }));
  }
  function admCosOptions(kind, sel) {
    return admCosList(kind).map((x) => `<option value="${escapeHTML(x.id)}"${x.id === sel ? ' selected' : ''}>${escapeHTML(x.name)}</option>`).join('');
  }
  /** 세 칸(유저 관리 · 이벤트 · 뿌리기)의 종류/상품 선택을 맞춘다 */
  function syncAdmItemSelects() {
    [['#admItemKind', '#admItemId'], ['#admEvCosKind', '#admEvCosItem'], ['#admGiftKind', '#admGiftItem']].forEach(([ks, is]) => {
      const kEl = $(ks);
      const iEl = $(is);
      if (!kEl || !iEl) return;
      const fill = () => {
        const want = iEl.value;
        const list = admCosList(kEl.value);
        iEl.innerHTML = (iEl.id === 'admItemId' ? '' : '<option value="">없음</option>')
          + list.map((x) => `<option value="${escapeHTML(x.id)}">${escapeHTML(x.name)}</option>`).join('');
        if (want && list.some((x) => x.id === want)) iEl.value = want;
      };
      kEl.onchange = fill;
      if (!iEl.dataset.filled || kEl.value !== iEl.dataset.kind) { fill(); iEl.dataset.filled = '1'; iEl.dataset.kind = kEl.value; }
    });
  }

  /** 콘솔 「🎉 이벤트」 — 등록된 이벤트 목록 */
  function renderAdmEvent() {
    syncAdmItemSelects();
    const ul = $('#admEvents');
    if (!ul) return;
    const list = EVS.list || [];
    if (!list.length) { ul.innerHTML = '<li class="adm-empty">등록된 이벤트가 없습니다 — 유저의 🎉 이벤트 탭에 「진행 중인 이벤트가 없습니다.」가 뜨는 상태입니다.</li>'; return; }
    ul.innerHTML = list.map((ev) => {
      const k = evKindOf(ev.kind);
      const live = evLive(ev);
      const rw = evRewardBits(ev.reward);
      return `<li class="adm-li adm-ev-row">
        <span class="ev-kind">${k.ic} ${escapeHTML(k.name)}</span>
        <b>${escapeHTML(ev.title)}</b>
        <span class="adm-dim">${escapeHTML(evMissionLine(ev))}${ev.to ? ` · ${new Date(ev.to).toLocaleDateString('ko-KR')}까지` : ' · 무기한'}${live ? '' : ' · 종료/꺼짐'}</span>
        <span class="adm-dim">보상 ${rw.length ? escapeHTML(rw.join(' · ')) : '없음'}</span>
        <span class="adm-act">
          <button class="btn ghost xs" type="button" data-adm="evToggle" data-id="${escapeHTML(ev.id)}">${ev.on ? '끄기' : '켜기'}</button>
          <button class="btn danger xs" type="button" data-adm="evDel" data-id="${escapeHTML(ev.id)}">삭제</button>
        </span>
      </li>`;
    }).join('');
  }

  /** 콘솔 「🎁 전체 뿌리기」 — 마지막으로 뿌린 내용 */
  function renderAdmGift() {
    syncAdmItemSelects();
    const el = $('#admGiftNow');
    if (!el) return;
    const g = GIFT.last;
    if (!g || !g.broadcastId) { el.innerHTML = '아직 뿌린 선물이 없습니다.'; return; }
    const bits = [];
    if (Number(g.chips) > 0) bits.push(`${fmt(Number(g.chips))}쩐`);
    if (Number(g.gems) > 0) bits.push(`💎${fmt(Number(g.gems))}`);
    if (g.cosKind && g.cosId) { const it = cosItemOf(g.cosKind, g.cosId); bits.push(`‘${it ? (it.name || it.text || it.id) : g.cosId}’`); }
    if (Number(g.ticket) > 0) bits.push(`🎁 무료권 ${Number(g.ticket)}장`);
    el.innerHTML = `마지막 뿌리기 — <b>${escapeHTML(String(g.title || ''))}</b>${bits.length ? ' · ' + escapeHTML(bits.join(' · ')) : ''}${g.at ? ' · ' + new Date(g.at).toLocaleTimeString('ko-KR') : ''}`;
  }

  function renderAdmRooms() {
    const ul = $('#admRooms');
    if (!ul) return;
    const list = (Net.roomList ? Net.roomList() : []).filter(roomAlive);
    if (!list.length) { ul.innerHTML = '<li class="adm-empty">지금 열린 방이 없습니다.</li>'; return; }
    ul.innerHTML = list.map((r) => `
      <li class="adm-li">
        <span class="adm-rmode">${Number(r.mode) === 3 ? '3장' : '2장'}</span>
        <b>${escapeHTML(r.name || '이름 없는 방')}</b>
        <span class="adm-dim">방장 ${escapeHTML(r.host || '?')} · ${r.count || 0}/${r.max || 4}명 · 관전 ${r.spec || 0}${r.status === 'playing' ? ' · 게임 중' : ''}${r.locked ? ' · 🔒' : ''}</span>
        <span class="adm-act">
          <button class="btn ghost xs" type="button" data-adm="roomSpec" data-id="${escapeHTML(r.id)}" ${r.locked ? 'disabled' : ''}>관리자 관전</button>
          <button class="btn danger xs" type="button" data-adm="roomKill" data-id="${escapeHTML(r.id)}">강제 폭파</button>
        </span>
      </li>`).join('');
  }

  /** 콘솔 유저 목록 — 접속자(presence)와 순위 기록(계정 id)을 합친다 */
  function admTargets() {
    const map = new Map();
    (presenceCache || []).forEach((p) => {
      if (!p || !p.nick) return;
      /* a212 — 계정 id 가 있으면 계정 단위로 한 줄. 같은 사람이 여러 탭으로 붙어도 두 줄이 되지 않는다 */
      const k = p.accId ? 'acc:' + p.accId : 'sid:' + p.sid;
      const prev = map.get(k);
      if (prev && Number(prev.lastSeen) >= Number(p.lastSeen || 0)) { prev.me = prev.me || !!p.me; return; }
      map.set(k, {
        key: k, sid: p.sid, accId: String(p.accId || ''), nick: p.nick, online: true, admin: !!p.admin, me: !!p.me,
        lastSeen: Number(p.lastSeen) || Date.now(), rec: (prev && prev.rec) || null,
      });
    });
    rankRecords().forEach((r) => {
      if (!r || !r.nick) return;
      if (String(r.nick).toLowerCase() === String(W.nick).toLowerCase()) return;
      const byAcc = r.id ? 'acc:' + r.id : '';
      if (byAcc && map.has(byAcc)) {
        const t0 = map.get(byAcc);
        t0.accId = String(r.id || ''); t0.total = r.total; t0.chips = r.chips; t0.hidden = !!r.hidden; t0.rec = r;
        t0.lastSeen = Math.max(Number(t0.lastSeen) || 0, Number(r.lastSeen) || 0);
        return;
      }
      const ex = [...map.values()].find((t) => frNickEq(t.nick, r.nick));
      if (ex) {
        ex.accId = r.id || ''; ex.total = r.total; ex.chips = r.chips; ex.hidden = !!r.hidden;
        ex.rec = r;
        ex.lastSeen = Math.max(Number(ex.lastSeen) || 0, Number(r.lastSeen) || 0);
        return;
      }
      map.set('acc:' + (r.id || r.nick), {
        key: 'acc:' + (r.id || r.nick), sid: '', accId: r.id || '', nick: r.nick,
        online: seenOf(r).online, admin: !!r.admin, total: r.total, chips: r.chips, hidden: !!r.hidden,
        lastSeen: Number(r.lastSeen) || 0, rec: r,
      });
    });
    return [...map.values()].sort((a, b) => (Number(b.online) - Number(a.online)) || String(a.nick).localeCompare(String(b.nick), 'ko'));
  }
  /** 콘솔 「상세 보기」 — 그 계정의 모든 전적·업적·최근 접속 */
  function openAdminUserDetail(key) {
    if (!adminActive()) { toast('관리자 모드에서만 볼 수 있습니다', true); return; }
    const t = admTargets().find((x) => x.key === key);
    if (!t) { toast('그 계정을 찾지 못했습니다', true); return; }
    const byNick = (x) => String(x && x.nick || '').toLowerCase() === String(t.nick).toLowerCase();
    const found = (Net.boardList ? Net.boardList() : []).find((r) => (t.accId && String(r.id) === String(t.accId)) || byNick(r))
      || localRecords().find((r) => (t.accId && String(r.id) === String(t.accId)) || byNick(r))
      || null;
    const full = Object.assign({}, found || {}, t.rec || {}, {
      nick: t.nick, id: t.accId || (found && found.id) || '',
      online: !!t.online,
      lastSeen: Math.max(Number(t.lastSeen) || 0, Number(found && found.lastSeen) || 0),
      admin: !!t.admin,
    });
    openUserStats(full);
  }

  function renderAdmUsers() {
    const ul = $('#admUsers');
    const sel = $('#admUserSel');
    if (!ul) return;
    const list = admTargets().filter((t) => !t.me);
    if (sel) {
      const want = sel.value;
      sel.innerHTML = list.map((t) => `<option value="${t.key}">${escapeHTML(t.nick)}${t.online ? ' (접속 중)' : ''}${t.accId ? '' : ' · 세션만'}</option>`).join('');
      if (want && list.some((t) => t.key === want)) sel.value = want;
    }
    if (!list.length) { ul.innerHTML = '<li class="adm-empty">접속자·순위 기록이 아직 없습니다.</li>'; return; }
    ul.innerHTML = list.map((t) => {
      const seen = fmtSeen(t.lastSeen, t.online);
      const sp = suspEntryOf(t.accId, t.nick);
      return `
      <li class="adm-li adm-user">
        <b>${escapeHTML(t.nick)}</b>${adminBadgeHTML(t.admin, 'sm')}${sp ? '<span class="adm-susp">⛔ 정지</span>' : ''}
        <span class="adm-seen${t.online ? ' on' : ''}">${escapeHTML(seen)}</span>
        <span class="adm-dim">${t.chips != null ? `보유 ${fmt(t.chips)}쩐` : '보유 쩐 기록 없음'}${t.accId ? '' : ' · 세션만(순위표 숨김 불가)'}${t.hidden ? ' · 순위표 숨김' : ''}${sp && sp.reason ? ` · 사유 ${escapeHTML(sp.reason)}` : ''}</span>
        <span class="adm-act">
          <button class="btn ghost xs" type="button" data-adm="userDetail" data-key="${t.key}" ${t.accId || t.rec ? '' : 'disabled'}>상세 보기</button>
          <button class="btn ghost xs" type="button" data-adm="hideRank" data-key="${t.key}" ${t.accId ? '' : 'disabled'}>${t.hidden ? '순위표 다시 올리기' : '순위표 숨김'}</button>
          <button class="btn ${sp ? 'primary' : 'danger'} xs" type="button" data-adm="suspend" data-key="${t.key}" data-on="${sp ? '0' : '1'}">${sp ? '정지 해제' : '정지'}</button>
        </span>
      </li>`;
    }).join('');
    const now = $('#admUserNow');
    if (now) {
      const n = suspList().length;
      const r = Object.keys(SYS.renames || {}).length;
      now.innerHTML = `${n ? `⛔ 정지 <b>${n}</b>명` : '정지 없음'} · ${r ? `닉네임 변경 <b>${r}</b>건` : '닉네임 변경 없음'} · 쩐·보석 변경은 <b>게임 중 좌석·방 명단까지 즉시</b> 반영됩니다`;
    }
  }

  /** 콘솔에서 보낸 명령의 대상 id — 계정 id 가 있으면 계정 우선 */
  function admTargetId(key) {
    const t = admTargets().find((x) => x.key === key);
    if (!t) return '';
    return t.accId || t.sid || '';
  }

  function sendSysCmd(targetId, obj) {
    if (!targetId) { toast('대상을 고르지 못했습니다', true); return false; }
    const cid = 'c' + Date.now().toString(36) + Net.rid(4);
    const ok = Net.publishSysCmd(targetId, Object.assign({ cid }, obj));
    if (!ok) { toast('전송 실패 — 실시간 연결을 확인해 주세요', true); return false; }
    return cid;
  }

  /** 라이브 설정 발행 — 공지·쿠폰 등 나머지 항목은 그대로 유지 */
  function publishLiveConfig(patch) {
    const next = Object.assign({}, SYS, patch, { by: W.nick || '' });
    next.at = Date.now();
    delete next.notice; delete next.noticeKind; delete next.noticeAt; delete next.maint; delete next.maintMsg;
    const ok = Net.publishSysConfig(next);
    if (!ok) toast('설정을 서버로 보내지 못했습니다 — 실시간 연결을 확인해 주세요', true);
    SYS = normSys(Object.assign({}, SYS, patch, { at: next.at, by: next.by }), SYS);
    saveSys();
    renderSysBars();
    renderCouponState();
    renderBossCard();
    renderAdmStatus();
    return ok;
  }

  function publishLiveNotice(patch) {
    const next = Object.assign({ text: SYS.notice, kind: SYS.noticeKind, maint: SYS.maint, maintMsg: SYS.maintMsg }, patch);
    const payload = { text: String(next.text || '').slice(0, 160), kind: next.kind === 'warn' ? 'warn' : 'info', maint: !!next.maint, maintMsg: String(next.maintMsg || '').slice(0, 160), by: W.nick || '' };
    const ok = Net.publishSysNotice(payload);
    if (!ok) toast('공지를 서버로 보내지 못했습니다 — 실시간 연결을 확인해 주세요', true);
    SYS = normSys({ notice: payload.text, noticeKind: payload.kind, noticeAt: Date.now(), maint: payload.maint, maintMsg: payload.maintMsg }, SYS);
    sysNoticeSeen = '';
    saveSys();
    renderSysBars();
    renderAdmNoticeNow();
    return ok;
  }

  /* a47 — 「기록 삭제 · 내보내기」 두 번 누르기 확인용(6초 안) */
  let PURGE_ARM = null;
  function onAdminConsoleClick(e) {
    const b = e.target.closest('[data-adm]');    if (!b || b.disabled) return;
    const act = b.dataset.adm;
    if (act === 'sec') {
      /* 콘솔이 홈 메인에 길게 펼쳐지므로 바로가기 탭은 그 칸으로 스크롤한다 */
      const target = document.getElementById(b.dataset.sec || '');
      if (target) { try { target.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (e) { target.scrollIntoView(); } }
      $$('#admNav button').forEach((x) => x.classList.toggle('on', x === b));
      return;
    }
    if (act === 'noticeOn') {
      const v = ($('#admNoticeIn') || {}).value || '';
      if (!String(v).trim()) { toast('공지 문구를 입력해 주세요', true); return; }
      publishLiveNotice({ text: String(v).trim(), kind: 'info' });
      toast('공지를 띄웠습니다 — 접속 중인 모든 화면에 표시됩니다');
      return;
    }
    if (act === 'noticeOff') {
      publishLiveNotice({ text: '' });
      toast('공지를 내렸습니다');
      return;
    }
    if (act === 'maintApply') {
      const on = !!($('#admMaintIn') || {}).checked;
      const msg = String((($('#admMaintMsg') || {}).value) || '').trim();
      publishLiveNotice({ maint: on, maintMsg: msg });
      toast(on ? '점검 모드 ON — 새 게임·방 만들기가 막힙니다' : '점검 모드 OFF — 다시 게임할 수 있습니다');
      return;
    }
    if (act === 'cfgApply') {
      const turnSec = clamp(Math.round(Number(($('#admTurn') || {}).value) || 10), 8, 30);
      const anteMult = clamp(Math.round((Number(($('#admAnte') || {}).value) || 1) * 10) / 10, 0.5, 3);
      const freeCharge = clamp(Math.round(Number(($('#admFree') || {}).value) || 0), 0, 1000000000);
      const aiLevel = ($('#admAi') || {}).value || 'auto';
      const bossOpen = !!($('#admBoss') || {}).checked;
      publishLiveConfig({ turnSec, anteMult, freeCharge, aiLevel, bossOpen });
      syncAdmInputs();
      toast(`적용 — 턴 ${turnSec}초 · 판돈 ${anteMult.toFixed(1)}x · 무료 충전 ${fmt(freeCharge)}쩐`);
      return;
    }
    if (act === 'cfgReset') {
      publishLiveConfig({
        turnSec: SYS_DEF.turnSec, anteMult: SYS_DEF.anteMult, freeCharge: SYS_DEF.freeCharge,
        aiLevel: SYS_DEF.aiLevel, bossOpen: SYS_DEF.bossOpen,
      });
      syncAdmInputs();
      toast('기본값으로 되돌렸습니다');
      return;
    }
    if (act === 'preset') {
      const msg = String(b.dataset.msg || '').trim();
      if (!msg) return;
      const inp = $('#admNoticeIn');
      if (inp) inp.value = msg;
      publishLiveNotice({ text: msg, kind: 'info' });
      toast('프리셋 공지를 띄웠습니다');
      return;
    }
    if (act === 'shopApply') {
      const offSel = $('#admShopOffSel');
      const offIn = $('#admShopOff');
      let off = Math.round(Number((offIn || {}).value) || 0);
      if (offSel && offSel.value !== 'custom') off = Math.round(Number(offSel.value) || 0);
      off = clamp(off, 0, 95);
      const lock = !!($('#admShopLock') || {}).checked;
      const multRaw = Number((($('#admAchMult') || {}).value) || 1) || 1;
      const achMult = clamp(Math.round(multRaw * 10) / 10, 1, 5);
      const promoMsg = String((($('#admPromoMsg') || {}).value) || '').trim().slice(0, 60);
      /* 🎁 상자 할인율 */
      const gzSel = $('#admGachaOffSel');
      const gzIn = $('#admGachaOff');
      let gzOff = Math.round(Number((gzIn || {}).value) || 0);
      if (gzSel && gzSel.value !== 'custom') gzOff = Math.round(Number(gzSel.value) || 0);
      gzOff = clamp(gzOff, 0, 95);
      publishLiveConfig({
        shop: Object.assign({}, shopCfg(), { off, lock }),
        gacha: { off: gzOff },
        achMult, promoMsg,
      });
      renderAdmShop();
      toast(`상점 설정 적용 — 전체 ${off}% 할인 · 보상 ${achMult}배 · 상자 ${gzOff}% 할인${lock ? ' · 잠금' : ''}`);
      return;
    }
    if (act === 'shopReset') {
      publishLiveConfig({
        shop: Object.assign({}, shopCfg(), { off: 0, lock: false, promo: { id: '', price: 0 } }),
        gacha: { off: 0 },
        achMult: 1, promoMsg: '',
      });
      renderAdmShop();
      toast('할인·잠금·특가·배너를 모두 해제했습니다');
      return;
    }
    if (act === 'priceSet') {
      const id = ($('#admPriceItem') || {}).value || '';
      const cur = ($('#admPriceCur') || {}).value === 'gem' ? 'gem' : 'chips';
      const val = Math.round(Number((($('#admPriceVal') || {}).value) || 0));
      if (!id) { toast('상품을 고르지 못했습니다', true); return; }
      if (!(val >= 0)) { toast('가격을 입력해 주세요', true); return; }
      const it = shopCatalog().find((x) => x.id === id);
      /* a46 — 💎 보석 지정가는 따로 둔다(상품에 보석 값이 없으면 새로 매긴다) */
      if (cur === 'gem') {
        const gemPrices = Object.assign({}, shopCfg().gemPrices || {});
        if (val > 0) gemPrices[id] = clamp(val, 1, 1000000);
        else delete gemPrices[id];
        publishLiveConfig({ shop: Object.assign({}, shopCfg(), { gemPrices }) });
        if ($('#admPriceVal')) $('#admPriceVal').value = '';
        renderAdmShop();
        toast(val > 0 ? `‘${it ? it.name : id}’ 💎 가격을 ${fmt(val)}으로 지정했습니다` : `‘${it ? it.name : id}’ 💎 지정가를 지웠습니다`);
        return;
      }
      const prices = Object.assign({}, shopCfg().prices || {});
      prices[id] = clamp(val, 0, 1000000000);
      publishLiveConfig({ shop: Object.assign({}, shopCfg(), { prices }) });
      if ($('#admPriceVal')) $('#admPriceVal').value = '';
      renderAdmShop();
      toast(`‘${it ? it.name : id}’ 가격을 ${fmt(val)}쩐으로 지정했습니다`);
      return;
    }
    if (act === 'priceClear') {
      const id = ($('#admPriceItem') || {}).value || '';
      if (!id) { toast('상품을 고르지 못했습니다', true); return; }
      const prices = Object.assign({}, shopCfg().prices || {});
      delete prices[id];
      const gemPrices = Object.assign({}, shopCfg().gemPrices || {});
      delete gemPrices[id];
      publishLiveConfig({ shop: Object.assign({}, shopCfg(), { prices, gemPrices }) });
      renderAdmShop();
      toast('기본 가격으로 돌렸습니다');
      return;
    }
    if (act === 'promoSet') {
      const id = ($('#admPromoItem') || {}).value || '';
      const val = Math.round(Number((($('#admPromoVal') || {}).value) || 0));
      if (!id) { toast('특가 상품을 고르지 못했습니다', true); return; }
      if (!(val > 0)) { toast('특가 가격을 입력해 주세요', true); return; }
      publishLiveConfig({ shop: Object.assign({}, shopCfg(), { promo: { id, price: clamp(val, 1, 1000000000) } }) });
      if ($('#admPromoVal')) $('#admPromoVal').value = '';
      renderAdmShop();
      toast(`특가 적용 — ${fmt(val)}쩐`);
      return;
    }
    if (act === 'promoClear') {
      publishLiveConfig({ shop: Object.assign({}, shopCfg(), { promo: { id: '', price: 0 } }) });
      renderAdmShop();
      toast('특가를 해제했습니다');
      return;
    }
    if (act === 'cpAdd') {
      const code = normCode(($('#admCpCode') || {}).value || '');
      const chips = Math.max(0, Math.round(Number(($('#admCpAmt') || {}).value) || 0));
      if (!code || code.length < 3) { toast('쿠폰 코드를 3자 이상 입력해 주세요', true); return; }
      if (!chips) { toast('지급할 쩐을 입력해 주세요', true); return; }
      if (COUPONS[code]) { toast('기본 쿠폰과 같은 코드입니다 — 다른 코드를 써 주세요', true); return; }
      const list = (SYS.coupons || []).filter((c) => c.code !== code);
      list.unshift({ code, chips, name: '이벤트 쿠폰', at: Date.now() });
      publishLiveConfig({ coupons: list.slice(0, 40) });
      const ci = $('#admCpCode'); if (ci) ci.value = '';
      const ca = $('#admCpAmt'); if (ca) ca.value = '';
      renderAdmCoupons();
      toast(`쿠폰 ${code} 발급 — 모든 유저가 쿠폰함에서 쓸 수 있습니다`);
      return;
    }
    if (act === 'cpDel') {
      const code = normCode(b.dataset.code || '');
      const list = (SYS.coupons || []).filter((c) => c.code !== code);
      publishLiveConfig({ coupons: list });
      renderAdmCoupons();
      toast(`쿠폰 ${code} 삭제`);
      return;
    }
    if (act === 'roomRefresh') { renderAdmRooms(); renderAdmStatus(); return; }
    if (act === 'roomSpec') {
      const id = b.dataset.id;
      const room = (Net.roomList() || []).find((r) => r.id === id) || (allRooms || []).find((r) => r.id === id);
      if (!room) { toast('방이 이미 닫혔습니다', true); renderAdmRooms(); return; }
      if (room.locked) { toast('비밀번호 방은 관리자 관전을 바로 할 수 없습니다', true); return; }
      requestSpec(room, '');
      return;
    }
    if (act === 'roomKill') {
      const id = b.dataset.id;
      const room = (Net.roomList() || []).find((r) => r.id === id);
      if (!room) { toast('방이 이미 닫혔습니다', true); renderAdmRooms(); return; }
      Net.publishToRoom(id, { t: 'adminClose', from: Net.SID, reason: 'admin', by: W.nick });
      Net.clearRegistry(id);
      Net.forgetRoom(id);
      renderAdmRooms();
      toast(`‘${room.name || '방'}’을(를) 폭파했습니다`);
      return;
    }
    if (act === 'chips') {
      const key = ($('#admUserSel') || {}).value || '';
      const amt = Math.abs(Math.round(Number(($('#admChipAmt') || {}).value) || 0));
      const sign = Number(b.dataset.sign) < 0 ? -1 : 1;
      if (!key) { toast('대상 유저를 고르지 못했습니다', true); return; }
      if (!amt) { toast('금액을 입력해 주세요', true); return; }
      const targetId = admTargetId(key);
      const t = admTargets().find((x) => x.key === key);
      const cid = sendSysCmd(targetId, { act: 'chips', amt: amt * sign });
      if (cid) {
        const ci = $('#admChipAmt'); if (ci) ci.value = '';
        toast(`${t ? t.nick : '유저'}에게 ${sign > 0 ? '+' : '-'}${fmt(amt)}쩐 전송`);
      }
      return;
    }
    if (act === 'gems') {
      const key = ($('#admUserSel') || {}).value || '';
      const amt = Math.abs(Math.round(Number(($('#admGemAmt') || {}).value) || 0));
      const sign = Number(b.dataset.sign) < 0 ? -1 : 1;
      if (!key) { toast('대상 유저를 고르지 못했습니다', true); return; }
      if (!amt) { toast('보석 수량을 입력해 주세요', true); return; }
      const targetId = admTargetId(key);
      const t = admTargets().find((x) => x.key === key);
      const cid = sendSysCmd(targetId, { act: 'gems', amt: amt * sign });
      if (cid) {
        const gi = $('#admGemAmt'); if (gi) gi.value = '';
        toast(`${t ? t.nick : '유저'}에게 💎${sign > 0 ? '+' : '-'}${fmt(amt)} 전송`);
      }
      return;
    }
    if (act === 'userDetail') {
      openAdminUserDetail(b.dataset.key || '');
      return;
    }
    /* a47 — 계정 정지/해제 · 닉네임 강제 변경 · 재화 직접 설정 · 기록 삭제 */
    if (act === 'suspend') {
      const key = b.dataset.key || ($('#admUserSel') || {}).value || '';
      const t = admTargets().find((x) => x.key === key);
      if (!t) { toast('대상 유저를 고르지 못했습니다', true); return; }
      const on = b.dataset.on === '1';
      const reason = String((($('#admSuspReason') || {}).value) || '').trim().slice(0, 60);
      const nk = String(t.nick || '').trim().toLowerCase();
      const list = suspList().filter((x) => !((t.accId && x.id && String(x.id) === String(t.accId))
        || (nk && x.nick && String(x.nick).trim().toLowerCase() === nk)));
      if (on) list.push({ id: t.accId || t.sid || '', nick: t.nick, reason, at: Date.now(), by: W.nick || '' });
      publishLiveConfig({ susp: list });
      const targetId = t.accId || t.sid || '';
      if (targetId) sendSysCmd(targetId, { act: 'suspend', on, reason });
      if (on && $('#admSuspReason')) $('#admSuspReason').value = '';
      renderAdmUsers();
      toast(on ? `${t.nick} 계정 정지 — 게임·방 입장이 막힙니다` : `${t.nick} 정지 해제`);
      return;
    }
    if (act === 'rename') {
      const key = ($('#admUserSel') || {}).value || '';
      const t = admTargets().find((x) => x.key === key);
      if (!t) { toast('대상 유저를 고르지 못했습니다', true); return; }
      if (!t.accId) { toast('계정 기록이 있는 유저만 닉네임을 바꿀 수 있습니다', true); return; }
      const to = String((($('#admRenameTo') || {}).value) || '').trim();
      const v = Store.validateNick(to);
      if (v.err) { toast(v.err, true); return; }
      const renames = Object.assign({}, SYS.renames || {});
      renames[t.accId] = { to: v.nick, at: Date.now(), by: W.nick || '' };
      publishLiveConfig({ renames });
      sendSysCmd(t.accId, { act: 'rename', to: v.nick });
      const ri = $('#admRenameTo'); if (ri) ri.value = '';
      renderAdmUsers();
      toast(`${t.nick} → ${v.nick} 닉네임 강제 변경 (상대 화면에 바로 적용)`);
      return;
    }
    if (act === 'chipsSet' || act === 'gemsSet') {
      const key = ($('#admUserSel') || {}).value || '';
      const t = admTargets().find((x) => x.key === key);
      if (!t) { toast('대상 유저를 고르지 못했습니다', true); return; }
      const isGem = act === 'gemsSet';
      const el = isGem ? $('#admGemAmt') : $('#admChipAmt');
      const raw = Number(el ? el.value : NaN);
      if (!Number.isFinite(raw) || raw < 0) { toast(isGem ? '보석 수량을 입력해 주세요' : '쩐 금액을 입력해 주세요', true); return; }
      const val = Math.round(raw);
      const targetId = t.accId || t.sid || '';
      const cid = sendSysCmd(targetId, isGem ? { act: 'gemsSet', val } : { act: 'chipsSet', val });
      if (cid) {
        if (el) el.value = '';
        toast(`${t.nick} — ${isGem ? `💎${fmt(val)}` : `${fmt(val)}쩐`}으로 직접 설정`);
      }
      return;
    }
    if (act === 'hideRankSel') {
      const key = ($('#admUserSel') || {}).value || '';
      const t = admTargets().find((x) => x.key === key);
      if (!t || !t.accId) { toast('계정 기록이 있는 유저를 골라 주세요', true); return; }
      const on = !t.hidden;
      const cid = sendSysCmd(t.accId, { act: 'hideRank', on });
      if (cid) { t.hidden = on; renderAdmUsers(); toast(`${t.nick} — 순위표 ${on ? '숨김' : '다시 올리기'} 명령 전송`); }
      return;
    }
    if (act === 'purge') {
      const key = ($('#admUserSel') || {}).value || '';
      const t = admTargets().find((x) => x.key === key);
      if (!t) { toast('대상 유저를 고르지 못했습니다', true); return; }
      if (!t.accId) { toast('계정 기록이 있는 유저만 기록을 지울 수 있습니다', true); return; }
      const now = Date.now();
      if (!(PURGE_ARM && PURGE_ARM.key === key && now - PURGE_ARM.at < 6000)) {
        PURGE_ARM = { key, at: now };
        toast(`${t.nick} — 6초 안에 한 번 더 누르면 순위표 기록을 지우고 로그아웃시킵니다`, true);
        return;
      }
      PURGE_ARM = null;
      sendSysCmd(t.accId, { act: 'hideRank', on: true });
      sendSysCmd(t.accId, { act: 'logout', reason: '관리자 기록 삭제' });
      try { Net.clearBoardOf(t.accId); } catch (e) { /* ignore */ }
      renderAdmUsers();
      renderRankBoard();
      toast(`${t.nick} — 순위표 기록을 지우고 내보냈습니다`);
      return;
    }
    if (act === 'hideRank') {
      const key = b.dataset.key || '';
      const t = admTargets().find((x) => x.key === key);
      if (!t || !t.accId) { toast('이 유저는 계정 기록이 없어 순위표 조정을 할 수 없습니다', true); return; }
      const on = !t.hidden;
      const cid = sendSysCmd(t.accId, { act: 'hideRank', on });
      if (cid) { t.hidden = on; renderAdmUsers(); toast(`${t.nick} — 순위표 ${on ? '숨김' : '다시 올리기'} 명령 전송`); }
      return;
    }
    /* a210 — 특정 유저에게 꾸미기 아이템/무료권 지급 */
    if (act === 'giveItem') {
      const key = ($('#admUserSel') || {}).value || '';
      const t = admTargets().find((x) => x.key === key);
      if (!t) { toast('대상 유저를 고르지 못했습니다', true); return; }
      const kindSel = ($('#admItemKind') || {}).value || 'bd';
      const kind = admRealKind(kindSel);
      const id = ($('#admItemId') || {}).value || '';
      if (!id) { toast('지급할 꾸미기를 고르지 못했습니다', true); return; }
      const it = cosItemOf(kind, id);
      if (!it) { toast('없는 상품입니다', true); return; }
      const targetId = t.accId || t.sid || '';
      const cid = sendSysCmd(targetId, { act: 'giveItem', kind, id });
      if (cid) toast(`${t.nick}에게 ‘${it.name || it.text || it.id}’ 지급${t.online ? ' — 상대 화면에 바로 들어갑니다' : ' — 다음 접속할 때 들어갑니다'}`);
      return;
    }
    if (act === 'giveTicket') {
      const key = ($('#admUserSel') || {}).value || '';
      const t = admTargets().find((x) => x.key === key);
      if (!t) { toast('대상 유저를 고르지 못했습니다', true); return; }
      const targetId = t.accId || t.sid || '';
      const cid = sendSysCmd(targetId, { act: 'ticket', box: 'secretbox', n: 1 });
      if (cid) toast(`${t.nick}에게 🤫 비밀 임티 상자 무료권 1장 지급`);
      return;
    }
    /* a210 — 🎉 이벤트 만들기 · 삭제 */
    if (act === 'evAdd') {
      const title = String((($('#admEvTitle') || {}).value) || '').trim();
      if (!title) { toast('이벤트 제목을 입력해 주세요', true); return; }
      const kind = ($('#admEvKind') || {}).value || 'mission';
      const goal = clamp(Math.round(Number((($('#admEvGoal') || {}).value) || 1)), 1, 999);
      const target = clamp(Math.round((Number((($('#admEvTarget') || {}).value) || 10) * 100)) / 100, 1, 60);
      const tol = clamp(Math.round((Number((($('#admEvTol') || {}).value) || 0.25) * 100)) / 100, 0.05, 5);
      const tries = clamp(Math.round(Number((($('#admEvTries') || {}).value) || 0)), 0, 50);
      const days = Math.round(Number((($('#admEvDays') || {}).value) || 0));
      const chips = Math.max(0, Math.round(Number((($('#admEvChips') || {}).value) || 0)));
      const gems = Math.max(0, Math.round(Number((($('#admEvGems') || {}).value) || 0)));
      const cosKindSel = ($('#admEvCosKind') || {}).value || '';
      const cosId = ($('#admEvCosItem') || {}).value || '';
      const ticket = !!($('#admEvTicket') || {}).checked;
      if (!chips && !gems && !cosId && !ticket) { toast('보상을 하나 이상 정해 주세요 (쩐 · 보석 · 꾸미기 · 무료권)', true); return; }
      const ev = normEvent({
        id: 'e' + Date.now().toString(36) + Net.rid(2), on: true, kind,
        mission: (($('#admEvMission') || {}).value) || 'play',
        title, goal, target, tol, tries,
        reward: { chips, gems, cosKind: cosId ? admRealKind(cosKindSel) : '', cosId, ticket: ticket ? 1 : 0 },
        from: Date.now(), to: days > 0 ? Date.now() + days * 86400000 : 0,
        at: Date.now(), by: W.nick || '',
      });
      if (!ev) { toast('이벤트를 만들지 못했습니다', true); return; }
      const ok = publishEvents([ev].concat(EVS.list).slice(0, EV_MAX));
      if (!ok) return;
      const ti = $('#admEvTitle'); if (ti) ti.value = '';
      const ci = $('#admEvChips'); if (ci) ci.value = '';
      const gi = $('#admEvGems'); if (gi) gi.value = '';
      const tk = $('#admEvTicket'); if (tk) tk.checked = false;
      renderAdmEvent();
      toast(`🎉 이벤트 등록 — ${title} · 유저 화면의 🎉 이벤트 탭에 바로 뜽니다`);
      return;
    }
    if (act === 'evDel' || act === 'evToggle') {
      const id = b.dataset.id || '';
      const list = (EVS.list || []).slice();
      const i = list.findIndex((x) => x.id === id);
      if (i < 0) return;
      if (act === 'evDel') list.splice(i, 1);
      else list[i] = Object.assign({}, list[i], { on: !list[i].on });
      publishEvents(list);
      renderAdmEvent();
      toast(act === 'evDel' ? '이벤트를 삭제했습니다' : `이벤트 ${list[i] && list[i].on ? '다시 열었습니다' : '잠시 꼽습니다'}`);
      return;
    }
    if (act === 'evClear') {
      publishEvents([]);
      renderAdmEvent();
      toast('모든 이벤트를 내렸습니다 — 유저 화면에는 「진행 중인 이벤트가 없습니다.」가 뜽니다');
      return;
    }
    /* a210 — 🎁 전체 뿌리기 */
    if (act === 'giftAll') {
      const title = String((($('#admGiftTitle') || {}).value) || '').trim().slice(0, 40) || '전체 선물';
      const chips = Math.max(0, Math.round(Number((($('#admGiftChips') || {}).value) || 0)));
      const gems = Math.max(0, Math.round(Number((($('#admGiftGems') || {}).value) || 0)));
      const kindSel = ($('#admGiftKind') || {}).value || 'bd';
      const cosId = ($('#admGiftItem') || {}).value || '';
      const ticket = !!($('#admGiftTicket') || {}).checked;
      if (!chips && !gems && !cosId && !ticket) { toast('뿌릴 내용을 하나 이상 정해 주세요 (쩐 · 보석 · 꾸미기 · 무료권)', true); return; }
      const payload = {
        broadcastId: 'b' + Date.now().toString(36) + Net.rid(3), title, chips, gems,
        cosKind: cosId ? admRealKind(kindSel) : '', cosId,
        ticket: ticket ? 1 : 0, ticketBox: 'secretbox', by: W.nick || '',
      };
      if (!Net.publishSysGift(payload)) { toast('뿌리기를 보내지 못했습니다 — 실시간 연결을 확인해 주세요', true); return; }
      GIFT.last = Object.assign({ at: Date.now() }, payload);
      renderAdmGift();
      const ti = $('#admGiftTitle'); if (ti) ti.value = '';
      const ci = $('#admGiftChips'); if (ci) ci.value = '';
      const gi = $('#admGiftGems'); if (gi) gi.value = '';
      const tk = $('#admGiftTicket'); if (tk) tk.checked = false;
      toast(`🎁 전체 뿌리기 — ${title} · 접속 중인 모두에게 지금, 새로 오는 사람에게도 1회`);
      return;
    }
    if (act === 'giftClear') {
      if (!Net.clearSysGift()) { toast('실시간 연결을 확인해 주세요', true); return; }
      GIFT.last = null;
      renderAdmGift();
      toast('뿌리기를 내렸습니다 — 새로 접속하는 사람에게는 더 이상 지급되지 않습니다');
      return;
    }
  }

  /** 콘솔 입력칸(슬라이더) 값 표시 갱신 */
  function onAdminConsoleInput(e) {
    const id = e.target && e.target.id;
    if (id === 'admTurn') { const o = $('#admTurnOut'); if (o) o.textContent = (e.target.value || 10) + '초'; }
    if (id === 'admAnte') { const o = $('#admAnteOut'); if (o) o.textContent = Number(e.target.value || 1).toFixed(1) + 'x'; }
  }

  /* ---------------------------------------------------------
     🛠️ 방 안 관리자 패널 — 관전 중인 관리자가 방을 바로 손본다
     --------------------------------------------------------- */
  function openAdmRoomPanel() {
    if (!adminActive()) return;
    const box = $('#admRoomBody');
    if (!box) return;
    const rows = (T && T.players ? T.players : []).map((p) => `
      <li class="adm-li">
        <b>${escapeHTML(p.nick)}</b>${p.isBot ? '<span class="adm-dim">AI</span>' : ''}${p.folded ? '<span class="adm-dim">다이</span>' : ''}
        <span class="adm-dim">${fmt(p.chips)}쩐</span>
        <span class="adm-act">${p.id === ROOM.hostId ? '<span class="adm-dim">방장</span>' : `<button class="btn danger xs" type="button" data-admkick="${escapeHTML(p.id)}">강제 퇴장</button>`}</span>
      </li>`).join('') || '<li class="adm-empty">앉은 사람이 없습니다.</li>';
    box.innerHTML = `
      <p class="adm-lead">‘${escapeHTML(ROOM.name || '방')}’ · ${ROOM.mode}장 · ${ROOM.players.length}/${ROOM.max}명 · 관전 ${ROOM.specs.length}명</p>
      <ul class="adm-list">${rows}</ul>
      <div class="adm-row">
        <button class="btn danger sm" type="button" data-admroom="kill">방 강제 폭파</button>
        <button class="btn ghost sm" type="button" data-admroom="kickSpecs">관전자 모두 내보내기</button>
      </div>`;
    openModal('modalAdmRoom');
  }

  function onAdmRoomClick(e) {
    const kick = e.target.closest('[data-admkick]');
    if (kick) {
      const pid = kick.dataset.admkick;
      const p = ROOM.players.find((q) => q.id === pid);
      if (!p) return;
      Net.sendRoom({ t: 'adminKick', from: Net.SID, to: pid, nick: p.nick });
      toast(`${p.nick} 강제 퇴장 명령 전송`);
      return;
    }
    const b = e.target.closest('[data-admroom]');
    if (!b) return;
    if (b.dataset.admroom === 'kill') {
      Net.sendRoom({ t: 'adminClose', from: Net.SID, reason: 'admin', by: W.nick });
      if (ROOM.id) Net.clearRegistry(ROOM.id);
      closeModal('modalAdmRoom');
      toast('방 폭파 명령을 보냈습니다');
      return;
    }
    if (b.dataset.admroom === 'kickSpecs') {
      Net.sendRoom({ t: 'adminKickSpecs', from: Net.SID });
      toast('관전자 정리 명령 전송');
    }
  }

  /* ---------------------------------------------------------
     사운드
     --------------------------------------------------------- */
  let actx = null, master = null, comp = null;
  const SFX_MASTER = 1.0;
  function ac() {
    if (!actx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      actx = new AC();
      /* 마스터 → 컴프레서 → 출력. 효과음이 여러 겹 겹쳐도 찌그러지지 않게 리미팅한다.
         문턱을 -7dB로 두어 보통 효과음은 그대로, 가장 센 타격만 부드럽게 눌러 준다. */
      comp = actx.createDynamicsCompressor();
      comp.threshold.value = -7;
      comp.knee.value = 6;
      comp.ratio.value = 4;
      comp.attack.value = 0.003;
      comp.release.value = 0.22;
      master = actx.createGain();
      master.gain.value = W.muted ? 0 : SFX_MASTER;
      master.connect(comp);
      comp.connect(actx.destination);
    }
    if (actx.state === 'suspended') { try { const p = actx.resume(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* ignore */ } }
    return actx;
  }

  /* iOS Safari — 첫 제스처 안에서 AudioContext를 깨워야 소리가 열린다 */
  let audioReady = false;
  function unlockAudio() {
    const a = ac();
    if (!a) return;
    if (a.state === 'suspended') { try { const p = a.resume(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* ignore */ } }
    if (!audioReady && a.state === 'running') {
      audioReady = true;
      try {
        const b = a.createBuffer(1, 1, a.sampleRate || 22050);
        const s = a.createBufferSource();
        s.buffer = b; s.connect(a.destination); s.start(0);
      } catch (e) { /* ignore */ }
    }
  }
  ['pointerdown', 'touchstart', 'mousedown', 'touchend', 'keydown', 'click'].forEach((ev) => {
    try { document.addEventListener(ev, unlockAudio, { passive: true, capture: true }); } catch (e) {
      try { document.addEventListener(ev, unlockAudio, true); } catch (e2) { /* ignore */ }
    }
  });
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && actx && actx.state === 'suspended') {
        try { const p = actx.resume(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* ignore */ }
      }
    });
  }

  /* 음소거 토글 — 새로 만드는 소리뿐 아니라 이미 울리는 잔향까지 즉시 끊는다 */
  function applyMuteLevel() {
    if (!master || !actx) return;
    const v = W.muted ? 0 : SFX_MASTER;
    try {
      const t = actx.currentTime;
      master.gain.cancelScheduledValues(t);
      if (W.muted) {
        /* 짧게 줄인 뒤 정확히 0으로 — 잔향까지 완전히 끊는다 */
        master.gain.setTargetAtTime(0, t, 0.01);
        master.gain.setValueAtTime(0, t + 0.06);
      } else {
        master.gain.setTargetAtTime(v, t, 0.02);
      }
    } catch (e) { master.gain.value = v; }
  }

  /* ---------------------------------------------------------------
     합성 기본기 — 오실레이터 한 겹 / 잡음 한 덩어리 / FM 벨 / 징
     --------------------------------------------------------------- */
  /** 오실레이터 한 겹 (어택·감쇠 · 피치 슬라이드 · 로우패스 · 디튠) */
  function voice(o) {
    if (W.muted) return;
    const a = ac(); if (!a) return;
    const op = o || {};
    const t0 = a.currentTime + (op.delay || 0);
    const dur = Math.max(0.02, op.dur == null ? 0.3 : op.dur);
    const f0 = Math.max(20, op.f == null ? 440 : op.f);
    try {
      const osc = a.createOscillator();
      osc.type = op.type || 'sine';
      osc.frequency.setValueAtTime(f0, t0);
      if (op.to) {
        try { osc.frequency.exponentialRampToValueAtTime(Math.max(20, op.to), t0 + dur * (op.span == null ? 1 : op.span)); } catch (e) { /* ignore */ }
      }
      if (op.detune) { try { osc.detune.setValueAtTime(op.detune, t0); } catch (e) { /* ignore */ } }
      const g = a.createGain();
      const peak = Math.max(0.0003, op.vol == null ? 0.05 : op.vol);
      const atk = Math.max(0.003, op.attack == null ? 0.01 : op.attack);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(peak, t0 + Math.min(atk, dur * 0.5));
      if (op.hold) { try { g.gain.setValueAtTime(peak, t0 + Math.min(atk + op.hold, dur * 0.8)); } catch (e) { /* ignore */ } }
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      let head = osc;
      if (op.lp) {
        const flt = a.createBiquadFilter();
        flt.type = 'lowpass';
        flt.Q.value = op.q == null ? 0.9 : op.q;
        flt.frequency.setValueAtTime(Math.max(80, op.lp), t0);
        if (op.lpTo) { try { flt.frequency.exponentialRampToValueAtTime(Math.max(80, op.lpTo), t0 + dur * 0.85); } catch (e) { /* ignore */ } }
        osc.connect(flt);
        head = flt;
      }
      head.connect(g);
      g.connect(op.dest || master);
      osc.start(t0);
      osc.stop(t0 + dur + 0.06);
    } catch (e) { /* ignore */ }
  }

  /** 잡음 한 덩어리 (밴드/하이패스 · 주파수 스윕 · 감쇠 곡선) */
  function noiseFx(o) {
    if (W.muted) return;
    const a = ac(); if (!a) return;
    const op = o || {};
    const dur = Math.max(0.012, op.dur == null ? 0.15 : op.dur);
    const t0 = a.currentTime + (op.delay || 0);
    try {
      const len = Math.max(1, Math.floor(a.sampleRate * dur));
      const buf = a.createBuffer(1, len, a.sampleRate);
      const d = buf.getChannelData(0);
      const curve = op.curve == null ? 2.2 : op.curve;
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, curve);
      const src = a.createBufferSource();
      src.buffer = buf;
      const flt = a.createBiquadFilter();
      flt.type = op.type || 'bandpass';
      const f0 = Math.max(40, op.f == null ? 2000 : op.f);
      flt.frequency.setValueAtTime(f0, t0);
      if (op.to) {
        try { flt.frequency.exponentialRampToValueAtTime(Math.max(40, op.to), t0 + dur * (op.span == null ? 1 : op.span)); } catch (e) { /* ignore */ }
      }
      flt.Q.value = op.q == null ? 0.9 : op.q;
      const g = a.createGain();
      const peak = Math.max(0.0003, op.vol == null ? 0.1 : op.vol);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(peak, t0 + Math.min(op.attack == null ? 0.006 : op.attack, dur * 0.4));
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(flt); flt.connect(g); g.connect(op.dest || master);
      src.start(t0);
    } catch (e) { /* ignore */ }
  }

  /** FM 벨 — 맑고 영롱한 차임 (반짝임의 주재료) */
  function bell(f, dur, vol, delay, ratio, index) {
    if (W.muted) return;
    const a = ac(); if (!a) return;
    const t0 = a.currentTime + (delay || 0);
    const d2 = Math.max(0.05, dur == null ? 0.4 : dur);
    try {
      const car = a.createOscillator(); car.type = 'sine'; car.frequency.setValueAtTime(f, t0);
      const mod = a.createOscillator(); mod.type = 'sine'; mod.frequency.setValueAtTime(f * (ratio || 2.01), t0);
      const mg = a.createGain();
      mg.gain.setValueAtTime(f * (index == null ? 1.6 : index), t0);
      mg.gain.exponentialRampToValueAtTime(Math.max(1, f * 0.02), t0 + d2 * 0.6);
      mod.connect(mg); mg.connect(car.frequency);
      const g = a.createGain();
      const peak = Math.max(0.0003, vol == null ? 0.05 : vol);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(peak, t0 + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + d2);
      car.connect(g); g.connect(master);
      mod.start(t0); car.start(t0);
      mod.stop(t0 + d2 + 0.03); car.stop(t0 + d2 + 0.03);
    } catch (e) { /* ignore */ }
  }

  /** 징 · 공명 타악 — 불협화 배음이 길게 남는다 */
  function gong(f, dur, vol, delay) {
    if (W.muted) return;
    const base = f || 110;
    const D = dur == null ? 1.8 : dur;
    const V = vol == null ? 0.07 : vol;
    const d0 = delay || 0;
    const parts = [[1, 1], [1.47, 0.5], [2.09, 0.36], [2.64, 0.26], [3.18, 0.18], [4.02, 0.12]];
    parts.forEach((pt, i) => {
      voice({ f: base * pt[0], dur: D * (1 - i * 0.07), vol: V * pt[1], delay: d0 + i * 0.007, attack: i ? 0.007 : 0.004, type: 'sine' });
    });
    noiseFx({ dur: D * 0.16, vol: V * 0.8, f: 2400, q: 0.9, delay: d0 + 0.008 });
  }

  /** 저음 럼블 — 판이 커질 때 깔리는 바닥 */
  function rumble(dur, vol, f0, f1, delay) {
    const D = dur == null ? 0.9 : dur;
    const V = vol == null ? 0.08 : vol;
    voice({ f: f0 || 46, to: f1 || 30, dur: D, type: 'sawtooth', vol: V, lp: 320, lpTo: 90, q: 1.2, delay: delay || 0, attack: 0.06 });
    voice({ f: (f0 || 46) * 0.5, dur: D * 1.08, type: 'sine', vol: V * 0.8, delay: (delay || 0) + 0.012, attack: 0.05 });
  }

  /** 코인 · 칩이 흩어지는 소리 */
  function coinCascade(count, vol, delay, spread, f0, f1) {
    if (W.muted) return;
    const n = Math.max(1, count || 8);
    const sp = spread == null ? 0.5 : Math.max(0, spread);
    const lo = f0 || 1600, hi = f1 || 3800;
    for (let i = 0; i < n; i++) {
      const d = (delay || 0) + (n === 1 ? 0 : (i / (n - 1)) * sp) + Math.random() * 0.02;
      const f = lo + Math.random() * (hi - lo);
      const v = (vol || 0.03) * (0.7 + Math.random() * 0.6);
      voice({ f, dur: 0.08 + Math.random() * 0.07, type: 'triangle', vol: v, delay: d, attack: 0.003 });
      if (i % 3 === 0) bell(f * 2, 0.15, v * 0.45, d + 0.006, 2.02, 0.8);
    }
  }

  /** 불꽃놀이 한 발 — 발사 휘슬 → 터짐 → 잔불 크래클 */
  function fireworkBurst(delay, vol) {
    if (W.muted) return;
    const V = vol == null ? 0.05 : vol;
    const d = delay || 0;
    noiseFx({ dur: 0.2, vol: V * 0.45, f: 700, to: 3200, q: 1.5, delay: d });
    voice({ f: 82, to: 40, dur: 0.42, type: 'sine', vol: V * 2.2, delay: d + 0.18, attack: 0.004 });
    noiseFx({ dur: 0.3, vol: V, f: 1400, q: 0.6, delay: d + 0.18 });
    noiseFx({ dur: 0.5, vol: V * 0.5, f: 4800, q: 0.9, delay: d + 0.22, type: 'highpass' });
    for (let i = 0; i < 5; i++) {
      noiseFx({ dur: 0.045, vol: V * 0.28, f: 2800 + Math.random() * 3200, q: 2.2, delay: d + 0.34 + Math.random() * 0.36, curve: 3 });
    }
  }

  /* 기존 시그니처 호환 래퍼 */
  function tone(freq, dur, type, vol, slideTo, delay) {
    voice({ f: freq, dur, type, vol, to: slideTo || null, delay: delay || 0 });
  }
  function noiseBurst(dur, vol, freq, q) {
    noiseFx({ dur, vol, f: freq, q });
  }

  /* ---------------------------------------------------------------
     효과음 — 이펙트마다 전용 사운드
     --------------------------------------------------------------- */
  const sfx = {
    /* ---- 카드 · 기본 손맛 ---- */
    deal: () => { noiseFx({ dur: 0.05, vol: 0.085, f: 3000, q: 1.1 }); voice({ f: 520, dur: 0.06, type: 'triangle', vol: 0.024 }); },
    snap: () => { noiseFx({ dur: 0.045, vol: 0.13, f: 3400, q: 1.2 }); voice({ f: 1500, dur: 0.04, type: 'square', vol: 0.016, attack: 0.003 }); },
    flip: () => { noiseFx({ dur: 0.05, vol: 0.11, f: 2800, q: 1.15 }); voice({ f: 720, dur: 0.08, type: 'triangle', vol: 0.026 }); },
    chip: () => { bell(1150 + Math.random() * 260, 0.1, 0.034, 0, 2.02, 0.9); },
    chips: () => { coinCascade(4, 0.026, 0, 0.16, 1400, 2600); },
    peel: (k) => { voice({ f: 360 + (k || 0) * 720, dur: 0.05, type: 'triangle', vol: 0.011, attack: 0.003 }); },
    thick: () => { voice({ f: 140, to: 90, dur: 0.22, type: 'sine', vol: 0.11 }); noiseFx({ dur: 0.12, vol: 0.055, f: 900, q: 0.8 }); },
    fold: () => { voice({ f: 230, to: 150, dur: 0.2, type: 'sine', vol: 0.026 }); noiseFx({ dur: 0.1, vol: 0.045, f: 1400, q: 0.9 }); },
    tick: () => { voice({ f: 880, dur: 0.05, type: 'triangle', vol: 0.018, attack: 0.003 }); },
    whoosh: () => { noiseFx({ dur: 0.16, vol: 0.06, f: 700, to: 2400, q: 0.5 }); },
    drum: () => { voice({ f: 92, to: 62, dur: 0.4, type: 'sine', vol: 0.16 }); noiseFx({ dur: 0.14, vol: 0.06, f: 400, q: 0.6 }); },
    sigh: () => { [392, 330, 262].forEach((f, i) => voice({ f, dur: 0.24, type: 'sine', vol: 0.034, delay: i * 0.08 })); },
    lose: () => {
      [392, 330, 262, 196].forEach((f, i) => voice({ f, dur: 0.3, type: 'sine', vol: 0.038, delay: i * 0.11 }));
      noiseFx({ dur: 0.5, vol: 0.026, f: 500, q: 0.5, delay: 0.1 });
    },
    boom: () => { voice({ f: 58, to: 34, dur: 0.52, type: 'sine', vol: 0.2 }); noiseFx({ dur: 0.3, vol: 0.14, f: 520, q: 0.6 }); },
    /* 불꽃이 타오르는 소리 — 판 연출·불꽃놀이 보조 */
    fire: () => {
      if (W.muted) return;
      noiseFx({ dur: 0.45, vol: 0.05, f: 880, to: 1600, q: 0.45, curve: 1.4 });
      voice({ f: 132, to: 82, dur: 0.45, type: 'sawtooth', vol: 0.013, lp: 700, lpTo: 300, attack: 0.03 });
      for (let i = 0; i < 4; i++) noiseFx({ dur: 0.05, vol: 0.02, f: 2200 + Math.random() * 2400, q: 2.2, delay: 0.1 + Math.random() * 0.3, curve: 3 });
    },
    ding: () => { bell(1320, 0.18, 0.026, 0, 2.01, 1.2); bell(1760, 0.3, 0.018, 0.05, 2.01, 1.1); },
    spark: () => { noiseFx({ dur: 0.12, vol: 0.045, f: 4200, q: 1.6 }); bell(2400, 0.1, 0.012, 0, 3.01, 1.2); },
    big: () => {
      voice({ f: 78, to: 48, dur: 0.34, type: 'sine', vol: 0.17 });
      noiseFx({ dur: 0.18, vol: 0.1, f: 700, q: 0.7 });
      voice({ f: 320, dur: 0.12, type: 'square', vol: 0.02, attack: 0.004 });
    },
    cheer: () => {
      [523, 659, 784, 1047].forEach((f, i) => bell(f, 0.28, 0.042, i * 0.055, 2.01, 1.1));
      noiseFx({ dur: 0.32, vol: 0.04, f: 2600, q: 0.7 });
      coinCascade(3, 0.018, 0.1, 0.2, 1800, 3400);
    },
    /* 이모티콘 — 짧은 풍선 터지는 소리, 비밀은 한 음 더 */
    emote: (secret) => {
      if (W.muted) return;
      voice({ f: secret ? 980 : 760, to: secret ? 1480 : 1120, dur: 0.11, type: 'triangle', vol: 0.03, attack: 0.004 });
      bell(secret ? 1560 : 1240, 0.14, 0.016, 0.02, 2.01, 1.1);
      if (secret) bell(2093, 0.2, 0.012, 0.09, 3.01, 1.2);
    },
    /* 일반 승리 — 담백한 5음 상승 + 코인 몇 닢 */
    win: () => {
      [523, 659, 784, 1047, 1319].forEach((f, i) => bell(f, 0.3, 0.04, i * 0.09, 2.01, 1.0));
      coinCascade(4, 0.02, 0.26, 0.35, 1600, 3200);
    },

    /* ---- ① 반짝 — 중간 족보(알리·독사·구삥·장삥·장사·세륙) ---- */
    shine: () => {
      if (W.muted) return;
      /* 맑은 상승 아르페지오 차임 */
      const notes = [1046.5, 1318.51, 1567.98, 2093.0, 2637.02];
      notes.forEach((f, i) => bell(f, 0.56 - i * 0.05, 0.05 - i * 0.004, i * 0.045, 2.01, 1.5));
      /* 위로 흩어지는 글리터 */
      [3135.96, 3520.0, 4186.01, 4698.63].forEach((f, i) => bell(f, 0.22, 0.015, 0.2 + i * 0.048, 3.01, 1.0));
      /* 부드러운 하이 패드 */
      voice({ f: 523.25, dur: 0.6, type: 'triangle', vol: 0.015, attack: 0.05, lp: 3000 });
      /* 반짝이는 잡음 */
      noiseFx({ dur: 0.44, vol: 0.016, f: 6000, to: 9000, q: 1.2, type: 'highpass' });
    },

    /* ---- ② 「섯다!」 — 땡 이상 (묵직한 징 타격 + 강렬한 화음) ---- */
    seotda: () => {
      if (W.muted) return;
      /* 서브 타격 */
      voice({ f: 62, to: 36, dur: 0.55, type: 'sine', vol: 0.19 });
      voice({ f: 44, to: 28, dur: 0.7, type: 'sine', vol: 0.12, delay: 0.01 });
      /* 징 공명 */
      gong(110, 2.0, 0.072, 0.008);
      /* 타악 임팩트 */
      noiseFx({ dur: 0.26, vol: 0.13, f: 900, q: 0.6 });
      noiseFx({ dur: 0.05, vol: 0.085, f: 5200, q: 1.4, type: 'highpass' });
      /* 강렬한 화음 (Dm add9) — 톱니 + 삼각 이중 */
      [293.66, 349.23, 440.0, 587.33, 880.0].forEach((f, i) => {
        voice({ f, dur: 0.95, type: 'sawtooth', vol: 0.03, delay: 0.015 + i * 0.01, lp: 2600, lpTo: 900, q: 1.1, attack: 0.008 });
        voice({ f: f * 1.004, dur: 0.9, type: 'triangle', vol: 0.024, delay: 0.02 + i * 0.01, attack: 0.01 });
      });
      /* 짧은 상승 샤잉 */
      voice({ f: 1400, to: 2800, dur: 0.22, type: 'triangle', vol: 0.028, attack: 0.01 });
      /* 고음 반짝 */
      [2093.0, 2637.02].forEach((f, i) => bell(f, 0.6, 0.018, 0.13 + i * 0.06, 2.01, 1.2));
    },

    /* ---- ③ 특수패 적중 — 땡잡이 · 암행어사 · 구사 ---- */
    specialHit: () => {
      if (W.muted) return;
      /* 조여 오는 긴장 라이저 */
      noiseFx({ dur: 0.3, vol: 0.042, f: 400, to: 5200, q: 1.8 });
      voice({ f: 220, to: 880, dur: 0.26, type: 'sawtooth', vol: 0.024, lp: 1800, lpTo: 4200, attack: 0.02 });
      /* 역전 슬래시 */
      noiseFx({ dur: 0.24, vol: 0.12, f: 6400, to: 700, q: 1.3, delay: 0.21, curve: 1.4 });
      /* 임팩트 */
      voice({ f: 72, to: 40, dur: 0.38, type: 'sine', vol: 0.16, delay: 0.21 });
      noiseFx({ dur: 0.07, vol: 0.09, f: 3400, q: 1.5, delay: 0.22 });
      /* 짜릿한 전기 확정음 */
      [1, 2, 3].forEach((k) => voice({ f: 1800 / k, to: 240 / k, dur: 0.13, type: 'square', vol: 0.01, delay: 0.3 + k * 0.02, attack: 0.002 }));
      /* 확정 화음 (E 장 3화음) */
      [659.25, 830.61, 987.77, 1318.51].forEach((f, i) => bell(f, 0.5, 0.028, 0.33 + i * 0.04, 2.01, 1.3));
      noiseFx({ dur: 0.5, vol: 0.022, f: 7000, q: 0.9, delay: 0.35, type: 'highpass' });
    },

    /* ---- ④ 판이 커질 때 — 저음 럼블 + 불꽃 점화 + 칩 쏟아짐 ---- */
    bigPot: (lvl) => {
      if (W.muted) return;
      const L = Math.max(1, Math.min(3, lvl | 0 || 1));
      /* 저음 럼블 */
      rumble(0.7 + L * 0.25, 0.065 + L * 0.02, 48, 30, 0);
      /* 불꽃 점화 — 위로 타오르는 소리 */
      noiseFx({ dur: 0.45 + L * 0.1, vol: 0.032 + L * 0.012, f: 260, to: 2200 + L * 500, q: 0.6, curve: 1.5 });
      voice({ f: 90, to: 240, dur: 0.5 + L * 0.1, type: 'sawtooth', vol: 0.018 + L * 0.006, lp: 900, lpTo: 2600, attack: 0.08 });
      /* 점화 크랙클 */
      for (let i = 0; i < 3 + L * 2; i++) {
        noiseFx({ dur: 0.04, vol: 0.026, f: 1800 + Math.random() * 2600, q: 2.2, delay: 0.14 + Math.random() * 0.42, curve: 3 });
      }
      /* 칩이 쏟아지는 소리 */
      coinCascade(6 + L * 5, 0.022, 0.3, 0.35 + L * 0.12, 1500, 3600);
      if (L >= 2) {
        voice({ f: 55, to: 34, dur: 0.6, type: 'sine', vol: 0.1, delay: 0.28 });
        gong(146.83, 1.2, 0.028, 0.3);
      }
      if (L >= 3) {
        /* 역대급 — 대형 타격 + 황금 잔향 */
        voice({ f: 44, to: 28, dur: 0.9, type: 'sine', vol: 0.15, delay: 0.25 });
        noiseFx({ dur: 0.3, vol: 0.09, f: 700, q: 0.6, delay: 0.26 });
        [1567.98, 2093.0, 2637.02, 3135.96].forEach((f, i) => bell(f, 0.7, 0.02, 0.45 + i * 0.07, 2.01, 1.4));
      }
    },

    /* ---- ④-2 역대급 올인 — 럼블·징·불꽃이 한꺼번에 ---- */
    megaAllIn: () => {
      if (W.muted) return;
      sfx.bigPot(3);
      gong(98, 2.4, 0.055, 0);
      noiseFx({ dur: 0.9, vol: 0.045, f: 300, to: 3000, q: 0.5, delay: 0.05, curve: 1.6 });
      [1318.51, 1760.0, 2093.0].forEach((f, i) => bell(f, 0.9, 0.018, 0.5 + i * 0.09, 2.01, 1.3));
    },

    /* ---- ⑤ 큰 판 승리 — 경쾌한 팡파레 + 코인 샤라랑 ---- */
    winBig: () => {
      if (W.muted) return;
      /* 팡파레 (C 장조 4음 상승) */
      [[523.25, 0], [659.25, 0.09], [783.99, 0.18], [1046.5, 0.27]].forEach((nt) => {
        voice({ f: nt[0], dur: 0.26, type: 'triangle', vol: 0.058, delay: nt[1], attack: 0.008 });
        voice({ f: nt[0], dur: 0.24, type: 'square', vol: 0.014, delay: nt[1], lp: 3200, attack: 0.008 });
      });
      voice({ f: 65.41, dur: 0.5, type: 'sine', vol: 0.1, attack: 0.02 });
      /* 마무리 화음 */
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
        voice({ f, dur: 0.55, type: 'triangle', vol: 0.038, delay: 0.36 + i * 0.012, attack: 0.02 });
      });
      /* 코인 샤라랑 */
      coinCascade(12, 0.028, 0.24, 0.9, 1800, 4200);
      noiseFx({ dur: 0.45, vol: 0.02, f: 5200, q: 0.8, delay: 0.3, type: 'highpass' });
    },

    /* ---- ⑥ 초특급 승리 — 다층 브라스 팡파레 + 불꽃놀이 + 황금 칩 폭포 ---- */
    winEpic: () => {
      if (W.muted) return;
      /* 저음 브라스 베드 (C2·G2·C3) */
      [65.41, 98.0, 130.81].forEach((f, i) => {
        voice({ f, dur: 1.6, type: 'sawtooth', vol: 0.082 - i * 0.016, delay: i * 0.02, lp: 380, lpTo: 2400, q: 1.1, attack: 0.09 });
      });
      /* 브라스 팡파레 (2단 상승) */
      [[523.25, 0], [659.25, 0.1], [783.99, 0.2], [1046.5, 0.3], [1318.51, 0.42], [1567.98, 0.54]].forEach((nt) => {
        const f = nt[0], d = nt[1];
        voice({ f, dur: 0.34, type: 'sawtooth', vol: 0.046, delay: d, lp: 2600, lpTo: 4200, attack: 0.01 });
        voice({ f: f * 1.005, dur: 0.32, type: 'sawtooth', vol: 0.032, delay: d + 0.006, lp: 2200, lpTo: 3600, attack: 0.012 });
        bell(f * 2, 0.4, 0.014, d + 0.01, 2.01, 1.0);
      });
      /* 대형 마무리 화음 (C · E · G · C · E · G · C) */
      [261.63, 329.63, 392.0, 523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
        voice({ f, dur: 1.7, type: 'sawtooth', vol: 0.038, delay: 0.6 + i * 0.015, lp: 2800, lpTo: 1200, attack: 0.02 });
        voice({ f: f * 2, dur: 1.4, type: 'triangle', vol: 0.014, delay: 0.62 + i * 0.015, attack: 0.03 });
        bell(f, 1.5, 0.013, 0.62 + i * 0.015, 2.01, 0.9);
      });
      /* 불꽃놀이 */
      [0.35, 0.85, 1.35, 1.85].forEach((d, i) => fireworkBurst(d, i === 0 ? 0.07 : 0.055));
      /* 황금 칩 폭포 */
      coinCascade(28, 0.02, 0.55, 2.0, 1600, 4200);
      /* 황금 잔향 */
      [1567.98, 1975.53, 2349.32, 3135.96, 3951.07].forEach((f, i) => bell(f, 1.1, 0.014, 0.9 + i * 0.12, 2.01, 1.3));
      noiseFx({ dur: 1.4, vol: 0.018, f: 6200, q: 0.7, delay: 0.6, type: 'highpass' });
      voice({ f: 43.65, dur: 1.2, type: 'sine', vol: 0.12, delay: 0.6, attack: 0.03 });
    },
    /* 예전 이름 유지 — 등장·단두대 승리 연출은 초특급 승리음으로 */
    epic: () => { sfx.winEpic(); },

    /* v2.23.0 — 🎄 연말 카드 스킨 전용 효과음 (cs20 제야의 종 · cs21 자정 불꽃놀이) */
    /* 제야의 종 — 낮게 깔리는 범종 타종 + 금빛 잔향 */
    xmasBell: () => {
      if (W.muted) return;
      voice({ f: 55, to: 41, dur: 0.5, type: 'sine', vol: 0.16 });
      gong(73.42, 2.6, 0.062, 0);
      gong(110, 2.2, 0.03, 0.02);
      noiseFx({ dur: 0.16, vol: 0.075, f: 700, q: 0.6 });
      bell(293.66, 2.4, 0.028, 0.02, 2.01, 1.6);
      bell(440, 2.2, 0.02, 0.05, 2.01, 1.5);
      bell(587.33, 1.9, 0.014, 0.09, 2.01, 1.4);
      [1567.98, 1975.53, 2349.32].forEach((f, i) => bell(f, 1.6, 0.011, 0.24 + i * 0.1, 2.01, 1.3));
      voice({ f: 146.83, dur: 1.8, type: 'triangle', vol: 0.014, delay: 0.1, attack: 0.02, lp: 1200 });
    },
    /* 자정 불꽃놀이 — 축포 연속 + 금빛 파편 */
    xmasFire: () => {
      if (W.muted) return;
      voice({ f: 62, to: 38, dur: 0.5, type: 'sine', vol: 0.15 });
      fireworkBurst(0, 0.06);
      [0.22, 0.44, 0.7, 0.95, 1.24].forEach((d, i) => fireworkBurst(d, i % 2 ? 0.045 : 0.055));
      coinCascade(18, 0.018, 0.18, 1.4, 1600, 4200);
      [1046.5, 1318.51, 1567.98, 2093.0].forEach((f, i) => bell(f, 0.7, 0.016, 0.2 + i * 0.12, 2.01, 1.2));
      noiseFx({ dur: 1.1, vol: 0.018, f: 6200, q: 0.8, delay: 0.2, type: 'highpass' });
    },

    /* =========================================================
       v2.24.0 — 👁️ 크로마 「우치하 사륜안」 전용 효과음
       · sharinganWin : 승리·섯다 순간 — 북·저음 오라·금속 잔향
       · sharinganOpen: 카운터 컷인 — 조여 오는 긴장 → 눈을 뜨는 칼날 + 충격
       ========================================================= */
    /* 승리 — 묵직한 북 한 방 + 불길한 저음 오라 + 붉은 금속울림 + 까마귀 날개 소리 */
    sharinganWin: (kind) => {
      if (W.muted) return;
      const seotda = kind === 'seotda';
      /* ① 북 — 배를 치는 묵직한 타격 */
      voice({ f: 76, to: 42, dur: 0.55, type: 'sine', vol: 0.2 });
      voice({ f: 52, to: 30, dur: 0.8, type: 'sine', vol: 0.13, delay: 0.012 });
      noiseFx({ dur: 0.2, vol: 0.1, f: 620, q: 0.6 });
      /* ② 저음 오라 — 낮게 깔리는 불협화 드론 */
      [98.0, 103.8, 146.8].forEach((f, i) => voice({ f, dur: 1.5, type: 'sawtooth', vol: 0.02 + i * 0.004, lp: 420, lpTo: 180, attack: 0.06, delay: 0.02 + i * 0.015 }));
      /* ③ 붉은 금속울림 — 징의 배음을 크림슨 쪽으로 */
      gong(146.83, 2.0, 0.062, 0.01);
      gong(196.0, 1.6, 0.03, 0.03);
      /* ④ 까마귀 날개 — 좌우로 스치는 잡음 */
      noiseFx({ dur: 0.42, vol: 0.05, f: 520, to: 2600, q: 0.7, curve: 1.5, delay: 0.04 });
      noiseFx({ dur: 0.34, vol: 0.035, f: 2800, to: 700, q: 0.9, curve: 1.6, delay: 0.12 });
      /* ⑤ 사륜안 고음 — 금속이 회전하는 듯한 비대칭 차임 */
      [1046.5, 1244.5, 1568.0].forEach((f, i) => bell(f, 0.9, 0.016, 0.07 + i * 0.05, 1.41, 1.5));
      /* ⑥ 타오르는 불꽃 */
      for (let i = 0; i < 5; i++) noiseFx({ dur: 0.05, vol: 0.022, f: 2400 + Math.random() * 3200, q: 2.4, delay: 0.12 + Math.random() * 0.5, curve: 3 });
      if (seotda) {
        /* 「섯다!」 판 — 한 겹 더 강하게 */
        voice({ f: 44, to: 28, dur: 0.9, type: 'sine', vol: 0.12, delay: 0.06 });
        [1568.0, 1864.7, 2093.0].forEach((f, i) => bell(f, 1.1, 0.017, 0.16 + i * 0.08, 2.01, 1.4));
        coinCascade(10, 0.018, 0.22, 0.7, 1500, 3600);
      }
    },
    /* 카운터 컷인 — 조여 오는 라이저 → 눈을 뜨는 칼날 → 대형 충격 → 불길한 두 음 */
    sharinganOpen: () => {
      if (W.muted) return;
      /* ① 긴장 라이저 (눈을 뜨기 전 2초 동안 깔린다) */
      noiseFx({ dur: 1.9, vol: 0.038, f: 220, to: 5200, q: 2.2, curve: 1.3 });
      voice({ f: 60, to: 180, dur: 1.9, type: 'sawtooth', vol: 0.02, lp: 500, lpTo: 2600, attack: 0.4 });
      rumble(1.9, 0.05, 44, 38, 0);
      /* ② 심장 박동 — 점점 빨라지는 두 번의 북 */
      [0, 0.42, 0.78, 1.06, 1.28, 1.44].forEach((d, i) => {
        voice({ f: 64 - i * 2, to: 40, dur: 0.16, type: 'sine', vol: 0.09 + i * 0.012, delay: d });
        noiseFx({ dur: 0.07, vol: 0.03, f: 480, q: 0.7, delay: d });
      });
      /* ③ 눈을 뜨는 순간 — 칼날이 스치는 소리 + 유리 갈라지는 고음 */
      const t = SHARINGAN_OPEN_MS / 1000;
      noiseFx({ dur: 0.16, vol: 0.13, f: 7200, to: 900, q: 1.4, delay: t - 0.02, curve: 1.2 });
      voice({ f: 2600, to: 320, dur: 0.18, type: 'square', vol: 0.014, delay: t - 0.01, attack: 0.002 });
      /* ④ 대형 충격 — 눈이 열리는 자리의 낮은 폭음 */
      voice({ f: 52, to: 26, dur: 0.75, type: 'sine', vol: 0.22, delay: t + 0.03 });
      noiseFx({ dur: 0.34, vol: 0.14, f: 900, q: 0.5, delay: t + 0.03 });
      gong(73.42, 2.4, 0.07, t + 0.04);
      /* ⑤ 사륜안의 두 음 — 단조 불협화(라·도♯·미)로 불길하게 */
      [220, 277.2, 329.6].forEach((f, i) => {
        voice({ f, dur: 1.5, type: 'sawtooth', vol: 0.024, lp: 1600, lpTo: 600, delay: t + 0.06 + i * 0.02, attack: 0.02 });
        bell(f * 4, 1.3, 0.012, t + 0.08 + i * 0.05, 1.41, 1.3);
      });
      /* ⑥ 까마귀 떼 — 화면을 가로지르는 날갯짓 */
      for (let i = 0; i < 7; i++) {
        noiseFx({ dur: 0.1, vol: 0.03, f: 1200 + Math.random() * 2600, q: 1.1, delay: t + 0.12 + Math.random() * 0.9, curve: 2.4 });
      }
      /* ⑦ 여운 — 낮게 사라지는 붉은 잔향 */
      bell(146.83, 2.2, 0.02, t + 0.3, 2.01, 1.2);
      noiseFx({ dur: 1.2, vol: 0.014, f: 6800, q: 0.8, delay: t + 0.3, type: 'highpass' });
    },


    /* 특수패 등장 · 구사 이월 등에 쓰는 짧은 상승 라이저 */
    special: () => {
      if (W.muted) return;
      voice({ f: 210, to: 900, dur: 0.5, type: 'sawtooth', vol: 0.045, lp: 2200, lpTo: 5200, attack: 0.02 });
      voice({ f: 900, to: 1760, dur: 0.5, type: 'triangle', vol: 0.045, delay: 0.14 });
      noiseFx({ dur: 0.55, vol: 0.075, f: 1800, q: 0.6 });
      bell(1760, 0.45, 0.016, 0.3, 2.01, 1.2);
    },

    /* =========================================================
       a45 — 💎 보석 · 🎁 상자 뽑기 전용 효과음
       ========================================================= */
    /* 보석 획득 — 영롱한 세 음 차임 */
    gem: () => {
      if (W.muted) return;
      [1567.98, 2093.0, 2637.02].forEach((f, i) => bell(f, 0.34 - i * 0.04, 0.032, i * 0.05, 2.01, 1.2));
      noiseFx({ dur: 0.22, vol: 0.016, f: 7000, q: 1.3, type: 'highpass' });
    },
    /* 상자 열기 전 — 저음 럼블 + 조여 오는 라이저 */
    gachaOpen: () => {
      if (W.muted) return;
      rumble(0.9, 0.07, 52, 34, 0);
      noiseFx({ dur: 0.85, vol: 0.05, f: 420, to: 5200, q: 1.6, curve: 1.5 });
      voice({ f: 160, to: 1200, dur: 0.85, type: 'sawtooth', vol: 0.03, lp: 1600, lpTo: 4200, attack: 0.08 });
      for (let i = 0; i < 6; i++) noiseFx({ dur: 0.05, vol: 0.02, f: 1800 + Math.random() * 2600, q: 2.4, delay: 0.1 + i * 0.12, curve: 3 });
    },
    /* 일반 — 짧은 카드 플립 + 반짝 */
    gachaCommon: () => { if (W.muted) return; sfx.flip(); setTimeout(() => { try { sfx.spark(); } catch (e) { /* ignore */ } }, 60); },
    /* 고급 — 에메랄드 섬광 + 링 파동 */
    gachaAdvanced: () => {
      if (W.muted) return;
      sfx.shine();
      voice({ f: 660, to: 990, dur: 0.3, type: 'triangle', vol: 0.03, attack: 0.01 });
      noiseFx({ dur: 0.34, vol: 0.03, f: 2600, to: 6800, q: 1.1, type: 'highpass' });
    },
    /* 희귀 — 퍼플·골드 폭축 + 낮은 타격 */
    gachaRare: () => {
      if (W.muted) return;
      voice({ f: 70, to: 42, dur: 0.4, type: 'sine', vol: 0.15 });
      noiseFx({ dur: 0.24, vol: 0.1, f: 900, q: 0.6 });
      gong(146.83, 1.3, 0.045, 0.02);
      [1046.5, 1318.51, 1567.98, 2093.0].forEach((f, i) => bell(f, 0.55, 0.03, 0.06 + i * 0.05, 2.01, 1.2));
      fireworkBurst(0.16, 0.05);
      coinCascade(8, 0.02, 0.2, 0.6, 1800, 4200);
    },
    /* 전설 · 초대박 — 웅장한 팡파레 + 다중 불꽃 + 황금 잔향 */
    gachaLegend: () => {
      if (W.muted) return;
      sfx.winEpic();
      gong(98, 2.4, 0.05, 0.05);
      [0.3, 0.75, 1.2].forEach((d, i) => fireworkBurst(d, i === 0 ? 0.06 : 0.045));
      [2093.0, 2637.02, 3135.96, 3951.07, 4698.63].forEach((f, i) => bell(f, 1.0, 0.016, 0.55 + i * 0.1, 2.01, 1.3));
      noiseFx({ dur: 0.9, vol: 0.02, f: 6800, q: 0.7, delay: 0.3, type: 'highpass' });
    },
  };
  /* 검증용 — 이번 세션에서 어떤 효과음이 울렸는지 순서대로 남긴다(최근 80개) */
  const SFX_SEEN = [];
  Object.keys(sfx).forEach((k) => {
    const fn = sfx[k];
    sfx[k] = function () {
      if (SFX_SEEN.length > 200) SFX_SEEN.splice(0, 100);
      SFX_SEEN.push(k);
      return fn.apply(null, arguments);
    };
  });

  /* ---------------------------------------------------------
     화면
     --------------------------------------------------------- */
  const SCREENS = ['scNick', 'scHome', 'scLobby', 'scWait', 'scGame'];
  let screen = '';
  let nickEditing = false;
  function go(name) {
    screen = name;
    /* 게임 화면에 새로 들어갈 때 이전 탁의 전적 중복 방지 표시를 초기화 */
    if (name === 'scGame') statHandDone = -1;
    else { try { closeEmotePal(); } catch (e) { /* ignore */ } }
    if (name === 'scWait' || name === 'scGame') chatEnterRoom();
    placeChatDock();    for (const id of SCREENS) {
      const el = document.getElementById(id);
      if (!el) continue;
      const on = id === name;
      el.classList.toggle('on', on);
      el.hidden = !on;
    }
    document.body.dataset.screen = name;
    if (name === 'scGame' && isSpec()) applySpecUi(); else clearSpecUi();
    renderReserve();
    renderSysBars();
  }

  function toast(msg, bad) {
    const el = $('#toast');
    el.textContent = msg;
    el.className = 'toast show' + (bad ? ' bad' : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { el.className = 'toast'; }, 2400);
  }
  function notice(text, cb) {
    $('#noticeText').textContent = text;
    $('#modalNotice').hidden = false;
    $('#noticeOk').onclick = () => { $('#modalNotice').hidden = true; if (cb) cb(); };
  }
  function openModal(id) { const m = document.getElementById(id); if (m) m.hidden = false; }
  function closeModal(id) {
    const m = document.getElementById(id);
    if (m) m.hidden = true;
    /* a48b — 꾸미기를 닫을 때 그 탭을 본 것으로 치고 NEW 를 지운다 */
    if (id === 'modalCos' && typeof clearNewKind === 'function') {
      try { if (clearNewKind(COS_TAB)) { renderHomeCos(); renderHome(); } } catch (e) { /* ignore */ }
    }
  }

  /* ---------------------------------------------------------
     닉네임 / 홈
     --------------------------------------------------------- */
  /* ---------------------------------------------------------
     계정 — 로컬 계정(자동 로그인 · 전환 · 로그아웃)
     --------------------------------------------------------- */
  let acctTab = 'login';
  const WKEY_OF = (id) => 'seotda.v3.' + id;

  function readRaw(key) {
    try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { return null; }
  }
  function legacyWallet() { const w = readRaw(WKEY_LEGACY); return w && typeof w === 'object' ? w : null; }
  function legacyHasData() {
    const w = legacyWallet();
    if (!w) return false;
    return !!(w.nick || (w.stats && w.stats.played) || Number(w.bank) > 0
      || (Number.isFinite(Number(w.chips)) && Number(w.chips) !== DEF.chips)
      || (Array.isArray(w.usedCoupons) && w.usedCoupons.length));
  }
  function migrationDone() {
    try { return !!localStorage.getItem(MIG_KEY); } catch (e) { return true; }
  }

  /** 계정 지갑을 W 로 올린다 */
  function openAccountWallet(acc) {
    ACC = acc;
    ADMIN = !!(acc && acc.isAdmin);
    WKEY = WKEY_OF(acc.id);
    W = loadWallet();
    applyWalletState();
    if (!W.nick) W.nick = acc.nick;
    Net.setNick(W.nick);
    Net.setAccount(acc.id);
    try { Net.setAdmin(ADMIN); } catch (e) { /* ignore */ }
    return W;
  }

  /** 첫 계정에 기존(닉네임 시절) 쩐·통장·전적을 그대로 옮긴다 */
  function migrateLegacyTo(acc) {
    if (migrationDone()) return false;
    if (Store.list().length > 1) return false;
    const w = legacyWallet();
    if (!w || !legacyHasData()) return false;
    try {
      localStorage.setItem(WKEY_OF(acc.id), JSON.stringify(w));
      localStorage.setItem(MIG_KEY, acc.id);
    } catch (e) { return false; }
    return true;
  }

  function goNick() {
    const list = Store.list();
    let wanted = null;
    try { wanted = sessionStorage.getItem('seotda.acctTab'); } catch (e) { wanted = null; }
    if (wanted === 'create' || wanted === 'login') {
      acctTab = wanted;
      try { sessionStorage.removeItem('seotda.acctTab'); } catch (e) { /* ignore */ }
    } else if (!list.length) {
      acctTab = 'create';
    } else {
      acctTab = 'login';
    }
    go('scNick');
    renderAccountScreen();
    const inp = $('#nickInput');
    const legacy = legacyWallet();
    if (inp) inp.value = (ACC && ACC.nick) || (legacy && legacy.nick) || inp.value || '';
    const pw = $('#acctPw'); if (pw) pw.value = '';
    setNickErr('');
    /* 저장소를 쓸 수 없는 브라우저(시크릿 모드 · 쿠키 차단)면 처음부터 알려 준다 */
    if (window.AccountKit && window.AccountKit.storageAvailable && !window.AccountKit.storageAvailable()) {
      setNickErr(window.AccountKit.STORAGE_ERR || '브라우저 저장 공간에 쓸 수 없습니다 — 시크릿(비공개) 모드이거나 저장 공간이 가득 찼는지 확인해 주세요.');
    }
    setTimeout(() => {
      const f = (acctTab === 'login' && inp && inp.value) ? pw : inp;
      if (f) f.focus();
    }, 70);
  }

  function renderAccountScreen() {
    const list = Store.list();
    $$('#acctTabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === acctTab));
    $('#nickGo').textContent = acctTab === 'create' ? '계정 만들기' : '로그인';
    $('#acctLead').textContent = acctTab === 'create'
      ? '닉네임과 비밀번호만 정하면 바로 시작합니다. 다른 기기에서 하던 계정이 있으면 「저장 코드로 계정 복원」을 쓰세요.'
      : '계정으로 로그인하면 쩐·통장·전적이 계정에 쌓입니다.';
    $('#acctPw').setAttribute('autocomplete', acctTab === 'create' ? 'new-password' : 'current-password');
    /* a211 — 복구 힌트 입력칸은 계정 만들기에서만 */
    const rec = $('#acctRec');
    if (rec) rec.hidden = acctTab !== 'create';
    if (acctTab !== 'create') {
      const q = $('#recQ');
      if (q) q.value = '';
      const a = $('#recA');
      if (a) a.value = '';
      syncRecRow();
    }
    const others = $('#acctOthers');
    const box = $('#acctList');
    if (list.length) {
      others.hidden = false;
      box.innerHTML = list.map((a) => `<button type="button" data-id="${escapeHTML(a.id)}" data-nick="${escapeHTML(a.nick)}">${escapeHTML(a.nick)}${a.current ? ' · 사용 중' : ''}</button>`).join('');
      [...box.querySelectorAll('button')].forEach((b) => {
        b.onclick = () => {
          acctTab = 'login';
          renderAccountScreen();
          $('#nickInput').value = b.dataset.nick;
          $('#acctPw').value = '';
          setNickErr('');
          $('#acctPw').focus();
        };
      });
    } else {
      others.hidden = true;
      box.innerHTML = '';
    }
    const note = $('#acctMigrateNote');
    if (note) note.hidden = !(Store.list().length === 0 && legacyHasData() && !migrationDone());
    setNickErr('');
  }

  function setNickErr(text, ok) {
    const el = $('#nickErr');
    if (!el) return;
    el.textContent = text || '';
    el.classList.toggle('ok', !!ok);
  }

  async function submitNick() {
    const nick = $('#nickInput').value;
    const pw = $('#acctPw').value;
    const btn = $('#nickGo');
    if (btn) btn.disabled = true;
    try {
      if (acctTab === 'create') {
        /* a211 — 복구 힌트(선택). 정했으면 답도 함께 적어야 한다 */
        const qEl = $('#recQ');
        const aEl = $('#recA');
        const rq = qEl ? String(qEl.value || '').trim() : '';
        const ra = aEl ? String(aEl.value || '').trim() : '';
        if (rq && ra.replace(/\s+/g, '').length < 2) {
          setNickErr('복구 힌트의 답을 2자 이상 적어 주세요.');
          return;
        }
        const r = await Store.create(nick, pw);
        if (r.err) { setNickErr(r.err); return; }
        if (rq) {
          try { await Store.setHint(r.account.id, rq, ra); } catch (e) { /* 힌트는 실패해도 가입은 진행 */ }
        }
        const migrated = migrateLegacyTo(r.account);
        try { sessionStorage.setItem('seotda.justCreated', migrated ? 'migrated' : 'created'); } catch (e) { /* ignore */ }
        location.reload();
        return;
      }
      const r = await Store.login(nick, pw);
      if (r.err) { setNickErr(r.err); return; }
      location.reload();
    } catch (e) {
      setNickErr('계정 처리 중 문제가 생겼습니다: ' + (e && e.message ? e.message : e));
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  /* =========================================================
     a211 — 계정(아이디) 찾기 · 비밀번호 재설정
     · 아이디 찾기: 이 기기에 저장된 계정(pickle.accounts.v1)을 닉네임 조각·복구 키워드로 찾고,
       저장 코드(SD1-...)를 넣으면 그 코드의 닉네임·아이디를 바로 확인해 준다.
     · 비밀번호 재설정: 보안 질문(복구 힌트) 답 → 저장 코드 → 이 기기 최근 로그인 기록 순으로
       본인 확인을 마치고 새 비밀번호(1칸)를 정하면 바로 로그인할 수 있다.
     ========================================================= */
  let findTab = 'id';
  const FIND = { step: 'nick', nick: '', accId: '', code: null, how: '' };

  function syncRecRow() {
    const q = $('#recQ');
    const row = $('#recARow');
    const lab = $('#recALab');
    if (!q || !row) return;
    const v = String(q.value || '');
    row.hidden = !v;
    if (lab) lab.textContent = v === '전화번호 뒷자리 4자리' ? '전화번호 뒷자리' : '힌트 답';
  }

  function openFind(tab) {
    findTab = tab === 'pw' ? 'pw' : 'id';
    FIND.step = 'nick';
    FIND.nick = '';
    FIND.accId = '';
    FIND.code = null;
    FIND.how = '';
    renderFind();
    openModal('modalFind');
  }

  function findMsg(text, kind) {
    const el = $('#findMsg');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'cp-msg' + (kind === 'ok' ? ' ok' : kind === 'bad' ? ' bad' : '');
  }

  function renderFind() {
    const tabs = $('#findTabs');
    if (tabs) $$('#findTabs button').forEach((b) => b.classList.toggle('on', b.dataset.find === findTab));
    const body = $('#findBody');
    if (!body) return;
    /* 단계가 바뀌면 스크롤을 맨 위로 — 탭·입력칸이 잘려 보이지 않게 */
    const scroller = body.closest ? body.closest('.sheet-body') : null;
    if (scroller) scroller.scrollTop = 0;
    const qs = [
      '정하지 않음', '전화번호 뒷자리 4자리', '내가 태어난 동네', '첫 반려동물 이름', '가장 좋아하는 영화', '나만 아는 별명 · 힌트',
    ];
    if (findTab === 'id') {
      body.innerHTML = `
        <p class="find-lede">이 기기에 저장된 계정에서 찾습니다. 기억나는 닉네임 조각과<br>복구 키워드(가입할 때 정한 힌트 답이나 전화번호 뒷자리) 중 <b>하나는 꼭</b> 넣어 주세요.</p>
        <p class="cp-msg" id="findMsg" role="status"></p>
        <label class="field"><span>닉네임 조각 <i>(선택)</i></span>
          <input id="findNickQ" type="text" maxlength="10" placeholder="예: 보준" autocomplete="off">
        </label>
        <label class="field"><span>복구 키워드 <i>(선택)</i></span>
          <input id="findKeyQ" type="text" maxlength="40" placeholder="힌트 답 · 전화번호 뒷자리" autocomplete="off">
        </label>
        <div class="rowbtns"><button class="btn primary" id="findGoId" type="button">내 계정 찾기</button></div>
        <div class="find-out" id="findOut" hidden></div>
        <div class="save-hr"></div>
        <p class="find-lede"><b>저장 코드(SD1-...)</b>가 있으면 그것만으로 닉네임·아이디를 바로 확인할 수 있습니다.</p>
        <label class="field"><span>저장 코드</span>
          <textarea id="findCodeIn" rows="2" placeholder="SD1-..." spellcheck="false"></textarea>
        </label>
        <div class="rowbtns"><button class="btn ghost" id="findCodeGo" type="button">코드로 확인</button></div>
        <div class="find-out" id="findCodeOut" hidden></div>
      `;
      const go = $('#findGoId');
      if (go) go.onclick = findByIds;
      const cg = $('#findCodeGo');
      if (cg) cg.onclick = findFromCode;
      ['#findNickQ', '#findKeyQ'].forEach((id) => {
        const el = $(id);
        if (el) el.addEventListener('keydown', (e) => { if (e.key === 'Enter') findByIds(); });
      });
      return;
    }
    /* ---- 비밀번호 재설정 ---- */
    if (FIND.step === 'nick') {
      body.innerHTML = `
        <p class="find-lede">아이디(닉네임)를 넣으면 본인 확인 방법을 알려 드립니다.</p>
        <label class="field"><span>아이디(닉네임)</span>
          <input id="findPwNick" type="text" maxlength="10" placeholder="닉네임" autocomplete="username">
        </label>
        <p class="cp-msg" id="findMsg" role="status"></p>
        <div class="rowbtns"><button class="btn primary" id="findPwGo" type="button">다음</button></div>
        <p class="find-note">아이디가 기억나지 않으면 위 「아이디 찾기」에서 먼저 찾아 주세요.</p>`;
      const inp = $('#findPwNick');
      if (inp && FIND.nick) inp.value = FIND.nick;
      const go = $('#findPwGo');
      if (go) go.onclick = findPwStart;
      if (inp) inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') findPwStart(); });
      return;
    }
    if (FIND.step === 'question' || FIND.step === 'code' || FIND.step === 'device') {
      const acc = Store.get(FIND.accId) || {};
      const head = `<div class="find-who"><b>${escapeHTML(acc.nick || FIND.nick)}</b><span>${FIND.step === 'question' ? '보안 질문으로 확인' : FIND.step === 'code' ? '저장 코드로 확인' : '이 기기 기록으로 확인'}</span></div>`;
      let inner = '';
      if (FIND.step === 'question') {
        inner = `
          <label class="field"><span>${escapeHTML(acc.rq || '보안 질문')}</span>
            <input id="findAns" type="text" maxlength="40" placeholder="답" autocomplete="off">
          </label>
          <p class="cp-msg" id="findMsg" role="status"></p>
          <div class="rowbtns"><button class="btn primary" id="findAnsGo" type="button">확인</button></div>`;
      } else if (FIND.step === 'code') {
        inner = `
          <p class="find-lede">로그인했을 때 보관한 <b>저장 코드(SD1-...)</b>를 붙여넣으면 본인 확인이 됩니다.</p>
          <label class="field"><span>저장 코드</span>
            <textarea id="findCodePw" rows="2" placeholder="SD1-..." spellcheck="false"></textarea>
          </label>
          <p class="cp-msg" id="findMsg" role="status"></p>
          <div class="rowbtns"><button class="btn primary" id="findCodePwGo" type="button">확인</button></div>`;
      } else {
        inner = `
          <p class="find-lede">이 기기에서 <b>최근에 로그인한 기록</b>이 있는 계정입니다. 아래를 눌러 확인하면 새 비밀번호를 정할 수 있습니다.</p>
          <p class="find-note">최근 로그인 ${escapeHTML(fmtAtShort(Number(acc.seen) || 0))} · 이 기기에 저장됨</p>
          <p class="cp-msg" id="findMsg" role="status"></p>
          <div class="rowbtns"><button class="btn primary" id="findDeviceGo" type="button">이 기기 계정으로 확인</button></div>`;
      }
      const alts = [];
      if (FIND.step !== 'question' && acc.rq) alts.push('<button class="btn ghost" data-alt="question" type="button">보안 질문으로 확인</button>');
      if (FIND.step !== 'code') alts.push('<button class="btn ghost" data-alt="code" type="button">저장 코드로 확인</button>');
      if (FIND.step !== 'device' && Store.deviceTrust(FIND.accId).ok) alts.push('<button class="btn ghost" data-alt="device" type="button">이 기기 기록으로 확인</button>');
      body.innerHTML = head + inner + (alts.length ? `<div class="find-alts">${alts.join('')}</div>` : '')
        + '<div class="rowbtns"><button class="btn ghost" id="findBack" type="button">← 아이디 다시 넣기</button></div>';
      const back = $('#findBack');
      if (back) back.onclick = () => { FIND.step = 'nick'; renderFind(); };
      [...body.querySelectorAll('[data-alt]')].forEach((b) => {
        b.onclick = () => { FIND.step = b.dataset.alt === 'question' ? 'question' : b.dataset.alt === 'code' ? 'code' : 'device'; renderFind(); };
      });
      const g1 = $('#findAnsGo');
      if (g1) g1.onclick = () => findCheckAnswer($('#findAns') ? $('#findAns').value : '');
      const ai = $('#findAns');
      if (ai) ai.addEventListener('keydown', (e) => { if (e.key === 'Enter') findCheckAnswer(ai.value); });
      const g2 = $('#findCodePwGo');
      if (g2) g2.onclick = () => findCheckCode($('#findCodePw') ? $('#findCodePw').value : '');
      const g3 = $('#findDeviceGo');
      if (g3) g3.onclick = () => { FIND.how = 'device'; goFindNewPw(); };
      if (FIND.step === 'question' && $('#findAns')) $('#findAns').focus();
      return;
    }
    /* 새 비밀번호 */
    const acc = Store.get(FIND.accId) || {};
    const canHint = !acc.rq;
    body.innerHTML = `
      <div class="find-who"><b>${escapeHTML(acc.nick || FIND.nick)}</b><span>확인 완료 · 새 비밀번호 정하기</span></div>
      <label class="field"><span>새 비밀번호</span>
        <input id="findNewPw" type="password" maxlength="40" placeholder="비밀번호 (4자 이상)" autocomplete="new-password">
      </label>
      <label class="field"><span>새 비밀번호 한 번 더</span>
        <input id="findNewPw2" type="password" maxlength="40" placeholder="같은 비밀번호" autocomplete="new-password">
      </label>
      ${canHint ? `
      <div class="acct-rec">
        <label class="field"><span>복구 힌트도 함께 등록 <i>(선택)</i></span>
          <select id="findRecQ" aria-label="복구 힌트 질문">
            ${qs.map((q, i) => `<option value="${i === 0 ? '' : escapeHTML(q)}">${escapeHTML(q)}</option>`).join('')}
          </select>
        </label>
        <label class="field" id="findRecARow" hidden><span>힌트 답</span>
          <input id="findRecA" type="text" maxlength="40" placeholder="나만 아는 답" autocomplete="off">
        </label>
      </div>` : ''}
      <p class="cp-msg" id="findMsg" role="status"></p>
      <div class="rowbtns"><button class="btn primary" id="findNewGo" type="button">새 비밀번호로 저장하고 로그인</button></div>
      <p class="find-note">새 비밀번호로 바꾸면 예전 비밀번호는 더 이상 통하지 않습니다.</p>`;
    const q2 = $('#findRecQ');
    if (q2) q2.onchange = () => { const r = $('#findRecARow'); if (r) r.hidden = !q2.value; };
    const g = $('#findNewGo');
    if (g) g.onclick = goFindSavePw;
    const p1 = $('#findNewPw');
    if (p1) p1.addEventListener('keydown', (e) => { if (e.key === 'Enter') goFindSavePw(); });
    const p2 = $('#findNewPw2');
    if (p2) p2.addEventListener('keydown', (e) => { if (e.key === 'Enter') goFindSavePw(); });
    if (p1) p1.focus();
  }

  async function findByIds() {
    const nick = $('#findNickQ') ? $('#findNickQ').value.trim() : '';
    const key = $('#findKeyQ') ? $('#findKeyQ').value.trim() : '';
    if (!nick && !key) { findMsg('닉네임 조각이나 복구 키워드 중 하나는 넣어 주세요.', 'bad'); return; }
    const rows = await Store.search({ nick, key });
    const out = $('#findOut');
    if (!out) return;
    if (!rows.length) {
      out.hidden = false;
      out.innerHTML = '<p class="find-empty">맞는 계정을 찾지 못했습니다. 키워드가 다르면 저장 코드(SD1-...)로도 찾을 수 있습니다.</p>';
      findMsg('', '');
      return;
    }
    out.hidden = false;
    out.innerHTML = `<div class="ao-head">찾은 계정 ${rows.length}개</div>` + rows.map((r) => `
      <div class="find-row">
        <b>${escapeHTML(r.nick)}</b>
        <span class="fr-meta">${r.current ? '사용 중 · ' : ''}${r.hasHint ? '힌트 ' + escapeHTML(r.hint) : '힌트 없음'}${r.seen ? ' · 최근 ' + escapeHTML(fmtAtShort(r.seen)) : ''}</span>
        <button class="fr-btn" type="button" data-nick="${escapeHTML(r.nick)}">비밀번호 재설정</button>
      </div>`).join('');
    [...out.querySelectorAll('[data-nick]')].forEach((b) => {
      b.onclick = () => {
        findTab = 'pw';
        FIND.step = 'nick';
        FIND.nick = b.dataset.nick;
        renderFind();
        const i = $('#findPwNick');
        if (i) { i.value = b.dataset.nick; findPwStart(); }
      };
    });
    findMsg('아이디를 찾았습니다. 「비밀번호 재설정」으로 바로 이어 갈 수 있습니다.', 'ok');
  }

  function findFromCode() {
    const raw = $('#findCodeIn') ? $('#findCodeIn').value : '';
    const txt = cleanSaveInput(raw);
    const isMg = /^MG1-/.test(txt);
    const r = isMg ? unpackForeignSave(txt) : unpackSave(txt);
    const out = $('#findCodeOut');
    if (r.err) { findMsg(r.err, 'bad'); return; }
    const d = r.data;
    const acc = Store.findNick(d.nick);
    FIND.code = d;
    const hasCred = !!(d.salt && d.hash);
    const money = isMg ? '서바이벌 계정 코드' : (hasCred ? '쩐 ' + fmt(d.chips) : '예전 코드 — 계정 정보 없음');
    if (out) {
      out.hidden = false;
      out.innerHTML = `
        <div class="ao-head">저장 코드로 확인한 계정</div>
        <div class="find-row"><b>${escapeHTML(d.nick)}</b>
          <span class="fr-meta">${acc ? '이 기기에 이미 있음' : '이 기기에 없음 — 복원할 수 있습니다'} · ${money}</span>
          <button class="fr-btn" id="findAdopt" type="button">${acc ? '이 계정으로 가기' : '이 기기에 복원'}</button>
        </div>`;
      const ad = $('#findAdopt');
      if (ad) ad.onclick = () => {
        let res;
        if (hasCred) res = Store.adopt({ n: d.nick, s: d.salt, h: d.hash, c: Date.now() });
        else res = Store.adoptOpen(d.nick);
        if (res.err) { findMsg(res.err, 'bad'); return; }
        findMsg('계정을 확인했습니다 — 새로고침하면 로그인됩니다.', 'ok');
        setTimeout(() => location.reload(), 500);
      };
    }
    findMsg('코드가 맞습니다. 닉네임(아이디)은 「' + d.nick + '」입니다.', 'ok');
  }

  function findPwStart() {
    const nick = $('#findPwNick') ? $('#findPwNick').value.trim() : '';
    if (!nick) { findMsg('아이디(닉네임)를 넣어 주세요.', 'bad'); return; }
    const acc = Store.findNick(nick);
    if (!acc) { findMsg('그 닉네임의 계정이 이 기기에 없습니다. 「아이디 찾기」에서 먼저 찾아 주세요.', 'bad'); return; }
    FIND.nick = acc.nick;
    FIND.accId = acc.id;
    FIND.step = acc.rq ? 'question' : (Store.deviceTrust(acc.id).ok ? 'device' : 'code');
    renderFind();
  }

  async function findCheckAnswer(ans) {
    if (!String(ans || '').trim()) { findMsg('힌트 답을 넣어 주세요.', 'bad'); return; }
    const ok = await Store.checkHint(FIND.accId, ans);
    if (!ok) { findMsg('힌트 답이 맞지 않습니다.', 'bad'); return; }
    FIND.how = 'question';
    goFindNewPw();
  }

  function findCheckCode(raw) {
    const r = unpackSave(raw);
    if (r.err) { findMsg(r.err, 'bad'); return; }
    const acc = Store.get(FIND.accId);
    if (!acc) { findMsg('계정을 찾을 수 없습니다.', 'bad'); return; }
    if (r.data.nick !== acc.nick) { findMsg('이 계정의 저장 코드가 아닙니다.', 'bad'); return; }
    const mine = (r.data.salt && r.data.hash && r.data.salt === acc.salt && r.data.hash === acc.hash);
    const alt = (Array.isArray(acc.alts) ? acc.alts : []).some((x) => x && x.s === r.data.salt && x.h === r.data.hash);
    if (!mine && !alt) { findMsg('저장 코드가 지금 비밀번호와 맞지 않습니다. 최신 저장 코드를 넣어 주세요.', 'bad'); return; }
    FIND.how = 'code';
    goFindNewPw();
  }

  function goFindNewPw() {
    FIND.step = 'new';
    renderFind();
  }

  async function goFindSavePw() {
    const p1 = $('#findNewPw');
    const p2 = $('#findNewPw2');
    const pw = p1 ? p1.value : '';
    const pw2 = p2 ? p2.value : '';
    if (pw.length < 4) { findMsg('비밀번호는 4자 이상으로 해 주세요.', 'bad'); return; }
    if (pw !== pw2) { findMsg('두 비밀번호가 서로 다릅니다.', 'bad'); return; }
    const r = await Store.setPw(FIND.accId, pw);
    if (r.err) { findMsg(r.err, 'bad'); return; }
    const q = $('#findRecQ');
    const a = $('#findRecA');
    if (q && q.value && a && a.value.trim().length >= 2) {
      try { await Store.setHint(FIND.accId, q.value, a.value); } catch (e) { /* ignore */ }
    }
    const lg = await Store.login(FIND.nick, pw);
    if (lg.err) { findMsg('비밀번호는 바뀌었습니다. 로그인 화면에서 새 비밀번호로 로그인해 주세요.', 'ok'); return; }
    findMsg('새 비밀번호로 바뀌었습니다 — 로그인합니다.', 'ok');
    try { sessionStorage.removeItem('seotda.acctTab'); } catch (e) { /* ignore */ }
    setTimeout(() => location.reload(), 450);
  }

  function openAccountModal() {
    if (!ACC) { goNick(); return; }
    const list = Store.list();
    const body = $('#accountBody');
    const st = statsOf();
    const hint = Store.hintQuizOf(ACC.id);
    const curQ = hint ? String(hint.q) : '';
    body.innerHTML = `
      <div class="acc-me">
        <span class="am-av">👤</span>
        <span class="am-info"><b class="am-nm">${escapeHTML(ACC.nick)}${adminBadgeHTML(adminActive())}</b>
          <span class="am-sub">손에 든 쩐 ${fmt(W.chips)} · 통장 ${fmt(bankVal())} · ${st.played}판</span></span>
      </div>
      <label class="field"><span>닉네임 변경</span>
        <div class="rename-row">
          <input id="accRename" type="text" maxlength="10" value="${escapeHTML(W.nick || ACC.nick)}" aria-label="새 닉네임">
          <button class="btn ghost" id="accRenameGo" type="button">저장</button>
        </div>
      </label>
      <div class="acc-list">
        <div class="ao-head">이 기기의 계정 ${list.length}개</div>
        ${list.map((a) => `<div class="acc-row">
          <b>${escapeHTML(a.nick)}</b>
          ${a.current ? '<span class="acc-cur">사용 중</span>' : `<button type="button" data-switch="${escapeHTML(a.id)}">전환</button>`}
          <span class="dim">${fmtAtShort(a.seen)}</span>
        </div>`).join('')}
      </div>
      <div class="acc-sec">
        ${!ACC.hash ? `
        <div class="as-head">🔑 비밀번호 정하기</div>
        <p class="cp-msg">예전 저장 코드로 복원한 계정이라 아직 비밀번호가 없습니다. 지금 정해 두면 다음부터 로그인 화면에서도 이 비밀번호로 들어올 수 있습니다.</p>
        <label class="field"><span>새 비밀번호</span>
          <input id="accSetPw" type="password" maxlength="40" placeholder="비밀번호 (4자 이상)" autocomplete="new-password">
        </label>
        <div class="rowbtns"><button class="btn primary" id="accSetPwGo" type="button">비밀번호 정하기</button></div>
        ` : `
        <div class="as-head">🔑 비밀번호 · 복구 힌트</div>
        <label class="field"><span>지금 비밀번호</span>
          <input id="accOldPw" type="password" maxlength="40" placeholder="지금 비밀번호" autocomplete="current-password">
        </label>
        <label class="field"><span>새 비밀번호</span>
          <input id="accNewPw" type="password" maxlength="40" placeholder="새 비밀번호 (4자 이상)" autocomplete="new-password">
        </label>
        <div class="rowbtns"><button class="btn ghost" id="accPwGo" type="button">비밀번호 바꾸기</button></div>
        `}
        <label class="field"><span>복구 힌트 <i>${curQ ? '(등록됨)' : '(선택)'}</i></span>
          <select id="accRecQ" aria-label="복구 힌트 질문">
            ${['', '전화번호 뒷자리 4자리', '내가 태어난 동네', '첫 반려동물 이름', '가장 좋아하는 영화', '나만 아는 별명 · 힌트']
              .map((q) => `<option value="${escapeHTML(q)}"${q === curQ ? ' selected' : ''}>${escapeHTML(q || '정하지 않음')}</option>`).join('')}
            ${curQ && ['', '전화번호 뒷자리 4자리', '내가 태어난 동네', '첫 반려동물 이름', '가장 좋아하는 영화', '나만 아는 별명 · 힌트'].indexOf(curQ) < 0 ? `<option value="${escapeHTML(curQ)}" selected>${escapeHTML(curQ)}</option>` : ''}
          </select>
        </label>
        <label class="field" id="accRecARow"${curQ ? '' : ' hidden'}><span>힌트 답</span>
          <input id="accRecA" type="text" maxlength="40" placeholder="나만 아는 답 (바꿀 때만)" autocomplete="off">
        </label>
        <div class="rowbtns"><button class="btn ghost" id="accRecGo" type="button">복구 힌트 저장</button></div>
        <p class="cp-msg" id="accPwMsg" role="status"></p>
      </div>
      <div class="acc-actions">
        <button class="btn ghost" id="accSave" type="button">저장 코드 내보내기 / 불러오기</button>
        <button class="btn ghost" id="accNew" type="button">새 계정 만들기</button>
        <button class="btn ghost" id="accLogout" type="button">로그아웃</button>
      </div>
      <label class="field"><span>관리자 코드 <i>${adminActive() ? '(관리자 모드 켜짐)' : '(선택)'}</i></span>
        <div class="rename-row">
          <input id="accAdminCode" type="text" maxlength="24" placeholder="관리자 코드" autocomplete="off" spellcheck="false" aria-label="관리자 코드">
          <button class="btn ghost" id="accAdminGo" type="button">${adminActive() ? '관리자 해제' : '인증'}</button>
        </div>
      </label>
      <p class="cp-msg" id="accAdminMsg" role="status"></p>
      <p class="cos-hint">관리자 코드로 인증하면 이 계정은 <b>오늘·전체 순위에서 빠지고</b> 닉네임 옆에 「관리자」 배지가 붙습니다. 설정은 계정에 저장되어 새로고침·재로그인에도 유지됩니다.</p>`;
    openModal('modalAccount');
    const renameGo = $('#accRenameGo');
    if (renameGo) renameGo.onclick = () => {
      const r = Store.rename(ACC.id, $('#accRename').value);
      if (r.err) { toast(r.err, true); return; }
      ACC = Store.get(ACC.id);
      W.nick = ACC.nick;
      saveWallet();
      Net.setNick(W.nick);
      renderHome();
      openAccountModal();
      toast('닉네임을 바꿨습니다: ' + ACC.nick);
    };
    [...body.querySelectorAll('[data-switch]')].forEach((b) => {
      b.onclick = () => {
        const a = Store.get(b.dataset.switch);
        if (!a) return;
        saveWallet();
        goOffline();                      /* 이전 계정 접속 표시를 바로 내린다 */
        Store.touch(a);
        location.reload();
      };
    });
    const saveBtn = $('#accSave');
    if (saveBtn) saveBtn.onclick = () => { closeModal('modalAccount'); openSaveCode(); };
    const logoutBtn = $('#accLogout');
    if (logoutBtn) logoutBtn.onclick = () => {
      saveWallet();
      goOffline();
      Store.logout();
      location.reload();
    };
    const newBtn = $('#accNew');
    if (newBtn) newBtn.onclick = () => {
      saveWallet();
      goOffline();
      Store.logout();
      try { sessionStorage.setItem('seotda.acctTab', 'create'); } catch (e) { /* ignore */ }
      location.reload();
    };
    const admGo = $('#accAdminGo');
    const admIn = $('#accAdminCode');
    const admMsg = $('#accAdminMsg');
    if (admGo) admGo.onclick = () => {
      if (adminActive()) { adminDisable(); openAccountModal(); return; }
      const r = adminEnable(admIn ? admIn.value : '');
      if (r.err) {
        if (admMsg) { admMsg.textContent = r.err; admMsg.className = 'cp-msg bad'; }
        toast(r.err, true);
        return;
      }
      toast('관리자 모드 ON — 홈 메인에 관리자 콘솔이 바로 펼쳐집니다');
      openAccountModal();
    };
    if (admIn) admIn.addEventListener('keydown', (e) => { if (e.key === 'Enter' && admGo) admGo.click(); });
    /* a211 — 비밀번호 바꾸기 · 복구 힌트 저장 */
    const pwMsg = $('#accPwMsg');
    const say = (text, bad) => {
      if (!pwMsg) return;
      pwMsg.textContent = text || '';
      pwMsg.className = 'cp-msg' + (bad ? ' bad' : ' ok');
    };
    const setPwGo = $('#accSetPwGo');
    if (setPwGo) setPwGo.onclick = async () => {
      const np = $('#accSetPw') ? $('#accSetPw').value : '';
      if (np.length < 4) { say('새 비밀번호는 4자 이상으로 해 주세요.', true); return; }
      const r = await Store.setPw(ACC.id, np);
      if (r.err) { say(r.err, true); return; }
      ACC = Store.get(ACC.id) || ACC;
      toast('비밀번호를 정했습니다 — 이제 로그인 화면에서도 이 비밀번호로 들어올 수 있어요');
      openAccountModal();
    };
    const pwGo = $('#accPwGo');
    if (pwGo) pwGo.onclick = async () => {
      const oldPw = $('#accOldPw') ? $('#accOldPw').value : '';
      const newPw = $('#accNewPw') ? $('#accNewPw').value : '';
      if (!oldPw) { say('지금 비밀번호를 넣어 주세요.', true); return; }
      if (newPw.length < 4) { say('새 비밀번호는 4자 이상으로 해 주세요.', true); return; }
      const r = await Store.changePw(ACC.id, oldPw, newPw);
      if (r.err) { say(r.err, true); return; }
      const o = $('#accOldPw');
      const n = $('#accNewPw');
      if (o) o.value = '';
      if (n) n.value = '';
      say('비밀번호를 바꿨습니다. 다음 로그인부터 새 비밀번호를 쓰세요.');
    };
    const recSel2 = $('#accRecQ');
    const recRow2 = $('#accRecARow');
    if (recSel2) recSel2.onchange = () => { if (recRow2) recRow2.hidden = !recSel2.value; };
    const recGo = $('#accRecGo');
    if (recGo) recGo.onclick = async () => {
      const q = recSel2 ? recSel2.value : '';
      const a = $('#accRecA') ? $('#accRecA').value : '';
      const r = await Store.setHint(ACC.id, q, a);
      if (r.err) { say(r.err, true); return; }
      const ia = $('#accRecA');
      if (ia) ia.value = '';
      say(r.cleared ? '복구 힌트를 지웠습니다.' : '복구 힌트를 저장했습니다 — 비밀번호를 잊으면 이 답으로 찾을 수 있습니다.');
    };
  }

  function fmtAtShort(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  function goHome() {
    hideChoice();
    dropReserve();
    go('scHome');
    renderHome();
    if (W.nick) Net.setNick(W.nick);
    if (!Net.connected) Net.connect();
    publishLb(true);
  }

  /* 금액이 길어도(10억 = 1,000,000,000 등) 카드 폭을 넘지 않게 폰트를 줄여 맞춘다.
     a210 — 오른쪽에 붙는 💎 보석 배지(Math.max)까지 자리를 비워 두고 계산한다. */
  function fitChips(el) {
    if (!el) return;
    el.style.fontSize = '';
    const box = el.parentElement;
    if (!box) return;
    let used = 0;
    [...box.children].forEach((c) => {
      if (c === el) return;
      const r = c.getBoundingClientRect();
      if (r.width > 0) used += r.width + 6;
    });
    const avail = box.clientWidth - used;
    const natural = el.getBoundingClientRect().width;
    if (avail > 0 && natural > avail) {
      const base = parseFloat(getComputedStyle(el).fontSize) || 30;
      el.style.fontSize = Math.max(15, Math.floor(base * avail / natural * 0.97)) + 'px';
    }
  }

  function renderHome() {
    /* 연체가 시작됐거나 연체 중 보유 쩐이 10만을 넘으면 먼저 정리(신용 하락·자동 추심) */
    try { syncLoanState(); } catch (e) { /* ignore */ }
    $('#homeNick').textContent = W.nick || '—';
    $('#homeChips').textContent = fmt(W.chips);
    fitChips($('#homeChips'));
    const parts = [];
    const st = statsOf();
    if (st.wins) parts.push(st.wins + '승');
    if (st.losses) parts.push(st.losses + '패');
    if (st.draws) parts.push(st.draws + '무');
    $('#homeRecord').textContent = parts.length ? parts.join(' ') : '0승 0패';
    const rateEl = $('#homeStatRate');
    if (rateEl) rateEl.textContent = statWinRate() + '%';
    /* 무료 충전은 손에 든 쩐과 통장을 합쳐 정말 0원일 때만 — 통장에 돈이 있으면 출금 안내 */
    const bankNow = bankVal();
    const broke = W.chips <= 0;
    $('#btnCharge').hidden = !(broke && bankNow <= 0);
    const cb = $('#btnCharge');
    if (cb) cb.textContent = '+ ' + fmt(sysFreeCharge()) + '쩐 충전';
    const bo = $('#btnBankOut');
    if (bo) bo.hidden = !(broke && bankNow > 0);
    $('#btnSound').textContent = W.muted ? '🔇' : '🔊';
    $('#btnSound').classList.toggle('off', W.muted);
    renderBankBits();
    renderCreditBits();
    renderCouponState();
    renderOnline();
    renderGemBits();
    renderHomeCos();
    renderAttBadge();
    renderEventBadge();
    renderDeal();
    renderFreeBoxBadges();
    renderRankBits();
    renderBossCard();
    renderAchCard();
    renderSysBars();
    /* 관리자면 홈 메인 자체가 관리자 콘솔로 바뀐다 (일반 유저는 그대로) */
    syncAdminHome();
  }

  /* ---- 쿠폰 코드 — 1회용, 대소문자·공백 구분 없이 입력 가능. 홈 상단 '쿠폰함' 모달에서 넣는다 ---- */
  const COUPONS = {
    SEOTDA100K: { chips: 100000, name: '섯다 100K 쿠폰' },
    SEOTDA10M: { chips: 10000000, name: '섯다 1,000만 쩐 쿠폰' },
    DUNEPART3: { chips: 100000, name: '듄 파티3 기념 쿠폰' },
  };
  const normCode = (raw) => String(raw || '').toUpperCase().replace(/[\s\-_]/g, '');

  function couponMessage() {
    const used = (W.usedCoupons || []).length;
    const all = allCouponCodes().length;
    return used >= all ? `사용한 쿠폰 ${used}/${all} · 모든 쿠폰을 사용했습니다` : `사용한 쿠폰 ${used}/${all}`;
  }

  function renderCouponState() {
    const msg = $('#couponMsg');
    const dot = $('#cpDot');
    const left = allCouponCodes().length - (W.usedCoupons || []).length;
    if (dot) dot.hidden = left <= 0;
    const btn = $('#btnCouponBox');
    if (btn) btn.title = left > 0 ? `쿠폰 ${left}장 남음` : '쿠폰을 모두 사용했습니다';
    if (!msg) return;
    msg.className = 'cp-msg' + (left <= 0 ? ' done' : '');
    if (!msg.textContent || msg.dataset.auto !== '0') {
      msg.textContent = couponMessage();
      msg.dataset.auto = '1';
    }
  }

  function openCouponBox() {
    const msg = $('#couponMsg');
    if (msg) { msg.textContent = couponMessage(); msg.dataset.auto = '1'; msg.className = 'cp-msg' + ((W.usedCoupons || []).length >= Object.keys(COUPONS).length ? ' done' : ''); }
    const inp = $('#couponInput');
    if (inp) inp.value = '';
    openModal('modalCoupon');
    if (inp) setTimeout(() => inp.focus(), 80);
  }

  function couponFlash() {
    const w = $('.wallet');
    if (w) {
      w.classList.remove('cpflash');
      void w.offsetWidth;
      w.classList.add('cpflash');
      setTimeout(() => w.classList.remove('cpflash'), 1600);
    }
  }

  function redeemCoupon() {
    const inp = $('#couponInput');
    const msg = $('#couponMsg');
    const code = normCode(inp ? inp.value : '');
    const show = (text, bad) => {
      if (msg) { msg.textContent = text; msg.className = 'cp-msg' + (bad ? ' bad' : ' ok'); msg.dataset.auto = '0'; }
    };
    if (!code) { show('쿠폰 코드를 입력해 주세요.', true); toast('쿠폰 코드를 입력해 주세요', true); return; }
    /* 관리자 비밀코드 — 돈 쿠폰이 아니라 관리자 인증으로 동작한다 */
    if (adminCodeOK(code)) {
      const r = adminEnable(code);
      if (r.err) { show(r.err, true); toast(r.err, true); return; }
      if (inp) inp.value = '';
      show(r.already ? '이미 관리자 모드입니다' : '관리자 인증 완료 · 관리자 모드가 켜졌습니다', false);
      toast(r.already ? '이미 관리자 모드입니다' : '관리자 모드 ON · 홈 메인에 관리자 콘솔이 펼쳐집니다');
      couponFlash();
      if (!W.muted && !r.already) sfx.win();
      return;
    }
    const c = couponOf(code);
    if (!c) {
      /* 비밀 이모티콘 코드 — 맞으면 이 계정에만 이모티콘이 드러난다 (해금 전에는 안내도 없음) */
      const em = unlockSecretEmotes(code);
      if (em && em.ok) {
        if (inp) inp.value = '';
        const fresh = em.fresh || 0;
        show(fresh ? `코드 확인 · 비밀 임티가 열렸습니다 · 🤫 비밀 임티 전용 상자 뽑기 또는 관리자 지급으로 획득` : '이미 열린 코드입니다 · 🛒 상점 › 이모티콘에서 확인하세요', false);
        toast(fresh ? `🔒 비밀 임티 ${fresh}종 공개 — 전용 상자 뽑기로 획득하세요` : '이미 해금된 코드입니다');
        couponFlash();
        if (!W.muted && fresh) sfx.win();
        return;
      }
    }
    if (!c) { show('사용할 수 없는 쿠폰 코드입니다.', true); toast('쿠폰 코드가 맞지 않습니다', true); return; }
    if (!Array.isArray(W.usedCoupons)) W.usedCoupons = [];
    if (W.usedCoupons.includes(code)) {
      show('이미 사용한 쿠폰입니다 · 쿠폰은 한 번만 쓸 수 있습니다.', true);
      toast('이미 사용한 쿠폰입니다', true);
      return;
    }
    W.usedCoupons.push(code);
    W.chips += c.chips;
    /* 쿠폰으로 늘어난 몫은 플레이 성과가 아니다 — 기준 자본에 넣어 배율이 부풀지 않게 한다 */
    if (c.chips > 0) W.cap0 = Math.max(1, Math.round(Number(W.cap0) || 0)) + c.chips;
    saveWallet();
    if (inp) inp.value = '';
    renderHome();
    show(`쿠폰 적용 완료 · +${fmt(c.chips)}쩐`, false);
    toast(`쿠폰 적용 · +${fmt(c.chips)}쩐`);
    couponFlash();
    if (!W.muted) { sfx.win(); setTimeout(() => sfx.chips(), 180); }
  }

  /* ---- 통장 — 손에 든 쩐과 분리해 둔 예치금 ----
     경기에 내는 돈은 오직 손에 든 쩐(W.chips). 통장(W.bank)은 판돈·베팅·파산 정산에서
     건드리지 않고 localStorage(WKEY)에 그대로 남는다. 입출금은 홈에서만. */
  const BANK = { mode: 'in' };

  function bankAmount() {
    const inp = $('#bankAmt');
    return Math.floor(Number(String(inp ? inp.value : '').replace(/[^0-9]/g, '')) || 0);
  }
  /** 지금 모드에서 넣거나 꺼낼 수 있는 최대 금액 */
  function bankMax() {
    return BANK.mode === 'in' ? Math.max(0, Math.floor(W.chips)) : bankVal();
  }
  /** 단축 버튼이 만든 금액을 입력창에 반영 */
  function setBankAmount(v) {
    const inp = $('#bankAmt');
    if (!inp) return;
    inp.value = v > 0 ? fmt(v) : '';
  }
  function setBankMsg(text, kind) {
    const el = $('#bankMsg');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'cp-msg' + (kind ? ' ' + kind : '');
  }
  function renderBankBits() {
    const a = $('#homeBankTop'), b = $('#homeBankWallet');
    if (a) a.textContent = fmt(bankVal());
    if (b) b.textContent = fmt(bankVal());
  }
  function renderBank() {
    renderBankBits();
    const home = screen === 'scHome';
    const c = $('#bankChips'), v = $('#bankValue');
    if (c) c.textContent = fmt(W.chips) + '쩐';
    if (v) v.textContent = fmt(bankVal()) + '쩐';
    $$('#bankMode button').forEach((x) => x.classList.toggle('on', x.dataset.m === BANK.mode));
    const lede = $('#bankLede');
    if (lede) {
      lede.innerHTML = BANK.mode === 'in'
        ? '손에 든 쩐을 통장에 넣어 둡니다. 넣어 둔 쩐은 경기에 쓰이지 않습니다.'
        : '통장에서 손에 든 쩐으로 꺼냅니다. 꺼낸 쩐으로만 경기에 나갈 수 있습니다.';
    }
    const go = $('#bankGo');
    if (go) { go.textContent = BANK.mode === 'in' ? '입금하기' : '출금하기'; go.disabled = !home; }
    $$('#bankQuick button').forEach((b) => { b.disabled = !home; });
    const inp = $('#bankAmt');
    if (inp) inp.disabled = !home;
    renderBankInterest();
    renderBankTabs();
    if (CREDIT.tab === 'credit') renderCredit();
  }
  function openBank(mode, tab) {
    try { settleBankInterest(); } catch (e) { /* ignore */ }
    try { syncLoanState(); } catch (e) { /* ignore */ }
    BANK.mode = mode === 'out' ? 'out' : 'in';
    CREDIT.tab = tab === 'credit' ? 'credit' : 'bank';
    const inp = $('#bankAmt');
    if (inp) inp.value = '';
    openModal('modalBank');
    renderBank();
    const max = bankMax();
    setBankMsg(max
      ? `최대 ${fmt(max)}쩐 · 버튼을 누를 때마다 금액이 더해집니다`
      : (BANK.mode === 'in' ? '손에 든 쩐이 없습니다.' : '통장 잔액이 없습니다.'), max ? '' : 'bad');
  }
  function bankTransfer() {
    if (screen !== 'scHome') { setBankMsg('입금·출금은 홈 화면 통장에서 할 수 있습니다.', 'bad'); return; }
    const amt = bankAmount();
    if (!amt) { setBankMsg('금액을 입력해 주세요.', 'bad'); return; }
    if (BANK.mode === 'in') {
      if (amt > W.chips) { setBankMsg(`손에 든 쩐이 ${fmt(W.chips)}쩐뿐입니다.`, 'bad'); return; }
      W.chips -= amt;
      W.bank = bankVal() + amt;
      const stB = statsOf();
      stB.bankIn = (stB.bankIn || 0) + 1;
      /* v2.16.0 — 큰손 입금: 한 번에 50만 쩐 이상 입금 */
      if (amt >= 500000) W.bigDeposits = Math.max(0, Math.round(Number(W.bigDeposits) || 0)) + 1;
      saveWallet();
      renderBank(); renderHome();
      setBankMsg(`통장에 ${fmt(amt)}쩐을 넣었습니다.`, 'ok');
      toast(`입금 ${fmt(amt)}쩐 · 통장 ${fmt(bankVal())}쩐`);
      try { tickEconomyAchievements(); } catch (e) { /* ignore */ }
      try { announceAchievements(); } catch (e) { /* ignore */ }
    } else {
      if (amt > bankVal()) { setBankMsg(`통장 잔액이 ${fmt(bankVal())}쩐뿐입니다.`, 'bad'); return; }
      W.bank = bankVal() - amt;
      W.chips += amt;
      saveWallet();
      renderBank(); renderHome();
      setBankMsg(`손에 ${fmt(amt)}쩐을 챙겼습니다.`, 'ok');
      toast(`출금 ${fmt(amt)}쩐 · 손에 든 쩐 ${fmt(W.chips)}쩐`);
    }
    const inp = $('#bankAmt');
    if (inp) inp.value = '';
    if (!W.muted) sfx.chips();
  }

  /* =========================================================
     v2.14.0 — 💰 통장 예금 이자 (하루 24시간마다 잔액의 일정 비율 · 등급 우대)
     v2.25.1 — 기본 이율은 보스전 최고 클리어 단계(2%~6%), 신용 우대는 1등급 +1%p · 2등급 +0.5%p
     · W.bankInterestAt 에 마지막 정산 시각을 두고, 하루가 지날 때마다
       그 시점의 통장 잔액으로 이자를 계산해 통장에 더한다(복리)
     · 연체 중에는 이자가 멈춘다(기산점만 현재로 옮긴다) — 자동 추심과 충돌 없음
     · 이자로 늘어난 돈은 플레이 성과가 아니므로 오늘 기준금(day.a)과
       계정 기준 자본(cap0)도 함께 올려 순위 배율이 부풀지 않게 한다
     ========================================================= */
  /** 지금 내 신용 등급(1~6) — 통장·대출 이자 우대에 쓰인다 */
  function myCreditGrade() {
    const sc = creditScoreOf(W, achProgress().done, ACH.length);
    return sc.overdue ? 6 : gradeMetaOf((CREDIT_GRADES.find((g) => sc.score >= g.min) || CREDIT_GRADES[4]).g).g;
  }
  /** 통장 이자 화면·계산에 쓰는 값 모음 */
  function bankInterestInfo() {
    const now = Date.now();
    const last = Math.max(0, Math.round(Number(W.bankInterestAt) || 0));
    const grade = myCreditGrade();
    const guide = bankBossGuide();
    const rate = bankRateOf(grade, guide.stage);
    const baseRate = bankBaseRateOf(guide.stage);
    const bonus = bankBonusOfGrade(grade);
    const bal = bankVal();
    const base = last || now;
    const nextAt = base + BANK_INT_MS;
    const left = Math.max(0, nextAt - now);
    const elapsed = clamp(now - base, 0, BANK_INT_MS);
    return {
      rate, grade, bankRate: rate, baseRate, bonus, guide, stage: guide.stage,
      bal, last, nextAt, left, pct: Math.round((elapsed / BANK_INT_MS) * 100),
      expect: Math.floor(bal * rate),
      total: Math.max(0, Math.round(Number(W.bankInterestTotal) || 0)),
      count: Math.max(0, Math.round(Number(W.bankInterestCount) || 0)),
      overdue: loanIsOverdue(W),
      frozen: loanIsOverdue(W),
    };
  }
  /** 통장 이자 정산 — 하루(24시간)마다 적용 이율만큼, 여러 날이 지났으면 그만큼 */
  function settleBankInterest(opts) {
    const silent = !!(opts && opts.silent);
    const now = Date.now();
    let last = Math.round(Number(W.bankInterestAt) || 0);
    /* 처음 보는 지갑 — 지금부터 기산한다(과거 시간은 이자 없다) */
    if (!last) { W.bankInterestAt = now; try { saveWallet(); } catch (e) { /* ignore */ } return { days: 0, paid: 0 }; }
    if (last > now) { W.bankInterestAt = now; return { days: 0, paid: 0 }; }
    let days = Math.floor((now - last) / BANK_INT_MS);
    if (days <= 0) return { days: 0, paid: 0 };
    /* 시계가 크게 틀어진 경우까지 하루 3,650일을 넘기지 않는다 */
    days = Math.min(3650, days);
    /* 연체 중 — 이자 정지. 기산점만 옮겨 나중에 몰아 받지 않는다 */
    if (loanIsOverdue(W)) {
      W.bankInterestAt = now;
      try { saveWallet(); } catch (e) { /* ignore */ }
      if (!silent) toast('⚠️ 연체 중 — 통장 이자가 멈춰 있습니다(대출을 갚으면 다시 시작)', true);
      return { days: 0, paid: 0, paused: true };
    }
    const rate = bankRateNow();
    let bal = bankVal();
    let paid = 0;
    let done = 0;
    for (let i = 0; i < days; i++) {
      if (bal <= 0) break;
      const add = Math.floor(bal * rate);
      if (add <= 0) break;
      bal = Math.min(BANK_INT_CAP, bal + add);
      paid += add;
      done++;
    }
    W.bankInterestAt = last + days * BANK_INT_MS;
    if (W.bankInterestAt > now) W.bankInterestAt = now;
    if (paid > 0) {
      W.bank = bal;
      W.bankInterestTotal = Math.max(0, Math.round(Number(W.bankInterestTotal) || 0)) + paid;
      W.bankInterestCount = Math.max(0, Math.round(Number(W.bankInterestCount) || 0)) + done;
      /* 이자로 늘어난 몫은 플레이 성과가 아니다 — 오늘 기준금·기준 자본도 함께 올린다 */
      try {
        const d = dayBase();
        d.a = Math.max(0, Math.round(Number(d.a) || 0)) + paid;
      } catch (e) { /* ignore */ }
      W.cap0 = Math.max(1, Math.round(Number(W.cap0) || 20000)) + paid;
    }
    try { saveWallet(); } catch (e) { /* ignore */ }
    if (paid > 0 && !silent) {
      toast(`💰 통장 이자 ${fmt(paid)}쩐 (${done}일치 · 통장 ${fmt(bankVal())}쩐)`);
      if (!W.muted) { try { sfx.chips(); } catch (e) { /* ignore */ } }
    }
    if (paid > 0) {
      try { announceAchievements(); } catch (e) { /* ignore */ }
      try { publishLb(true); } catch (e) { /* ignore */ }
      try { renderHome(); } catch (e) { /* ignore */ }
      try { if ($('#modalBank') && !$('#modalBank').hidden) renderBank(); } catch (e) { /* ignore */ }
    }
    return { days: done, paid, paused: false, rate, bank: bankVal() };
  }
  /** 통장 화면의 이자 카드 — 남은 시간·예상 이자·누적 수익 */
  function renderBankInterest() {
    const el = $('#bankInt');
    if (!el) return;
    const bi = bankInterestInfo();
    const set = (id, txt) => { const n = $(id); if (n) n.textContent = txt; };
    set('#bankIntRate', fmtRate(bi.rate));
    set('#bankIntNext', bi.frozen ? '연체 중 · 지급 정지' : fmtLeftMs(bi.left));
    set('#bankIntExpect', bi.bal > 0 ? '+' + fmt(bi.expect) + '쩐' : '0쩐');
    set('#bankIntTotal', fmt(bi.total) + '쩐');
    set('#bankIntCount', fmt(bi.count) + '회');
    /* v2.20.2 — 현재 적용 이자율의 구성: 보스전 기본 X% + 신용 우대 Y%p (6등급은 정지) */
    set('#bankIntBreak', bi.grade >= 6
      ? `기본 ${fmtRate(bi.baseRate)} (보스전 ${bi.stage}단계) · 6등급 이자 정지 0%`
      : `기본 ${fmtRate(bi.baseRate)} (보스전 ${bi.stage}단계)`
        + ` + 신용 우대 ${bi.bonus > 0 ? '+' + fmtRate(bi.bonus) + 'p' : '0%p'}`);
    const bossEl = $('#bankIntBoss');
    if (bossEl) {
      if (bi.frozen) bossEl.innerHTML = '🏦 보스전 단계와 상관없이 <b>연체 중에는 이자가 멈춥니다.</b>';
      else if (bi.guide.cleared) bossEl.innerHTML = `🏆 보스전 <b>${bi.guide.max}단계 올클리어</b> — 기본 이율이 최고치 <b>${fmtRate(bi.guide.base)}</b>입니다.`;
      else bossEl.innerHTML = `🏆 보스전 <b>${bi.guide.nextLabel}</b>를 깨면 기본 이율이 <b>${fmtRate(bi.guide.nextBase)}</b>로 오릅니다(지금 ${fmtRate(bi.guide.base)}).`;
    }
    const fill = $('#bankIntFill');
    if (fill) fill.style.width = Math.max(0, Math.min(100, bi.frozen ? 0 : bi.pct)) + '%';
    el.classList.toggle('frozen', !!bi.frozen);
    const perk = $('#bankIntPerk');
    if (perk) {
      if (bi.bonus > 0) { perk.textContent = `${bi.grade}등급 우대 +${Math.round(bi.bonus * 1000) / 10}%p`; perk.hidden = false; }
      else if (bi.grade >= 6) { perk.textContent = '6등급 · 이자 정지'; perk.hidden = false; }
      else { perk.hidden = true; }
    }
    const note = $('#bankIntNote');
    if (note) {
      note.innerHTML = bi.frozen
        ? '⚠️ <b>연체 중에는 이자가 멈춥니다.</b> 대출을 갚으면 그때부터 다시 24시간마다 이자가 쌓입니다.'
        : `통장에 넣어 둔 쩐에 <b>24시간마다 통장 잔액의 ${fmtRate(bi.rate)}</b>가 이자로 더해집니다(복리). 이율은 <b>보스전 최고 클리어 단계</b>가 정하는 기본 이율(${fmtRate(bi.baseRate)})에 신용 1·2등급 우대(${bi.bonus > 0 ? '+' + fmtRate(bi.bonus) + 'p' : '없음'})를 더해 정해집니다. 여러 날 만에 들어와도 지난 날수만큼 한 번에 정산되고, 손에 든 쩐·판돈과는 따로 움직입니다.`;
    }
  }

  /* =========================================================
     v2.13.0 — 💳 신용 평가 · 10만 쩐 단위 대출 (이자 50% · 24시간)
     ========================================================= */
  const CREDIT = { tab: 'bank', pick: CREDIT_UNIT };
  /* v2.14.0 — 「무슨형」 성향 태그 19종(+예전 이름 1종)
     · 위쪽에 있을수록 특색 있는 조건 — 먼저 맞는 하나를 고른다 */
  const STYLE_TAG_CLASS = {
    '연체주의': 't-overdue', '신용불량': 't-bad', '금융왕': 't-banker', '사채단골': 't-loan',
    '재벌형': 't-tycoon', '큰손소비형': 't-spend', '소확행소비형': 't-small',
    '땡장인': 't-ttaeng', '광땡헌터': 't-gwang', '올인광': 't-allin', '올인형': 't-allin',
    '타짜형': 't-shark', '끈기형': 't-grind', '개근왕': 't-attend', '인싸형': 't-social',
    '수집가형': 't-coll', '소비형': 't-spend', '공격형': 't-aggro', '신중형': 't-safe', '새싹형': 't-rookie',
  };
  /* 태그 설명 — 닉네임 배지 설명·도움말에 쓴다 */
  const STYLE_TAG_DESC = {
    '연체주의': '대출 기한을 넘겼거나 연체가 2회 이상',
    '신용불량': '연체 기록이 있어 신용이 망가진 상태',
    '금융왕': '1등급 신용 + 정상 상환 2회 이상',
    '사채단골': '대출을 3번 이상 빌린 단골',
    '재벌형': '역대 최고 자금 1,000만 쩐 이상',
    '큰손소비형': '상점에 30만 쩐 이상 크게 지름',
    '소확행소비형': '상점에 5만 쩐 이상 소소하게 지름',
    '땡장인': '땡으로 3판 이상 승리',
    '광땡헌터': '광땡으로 2판 이상 승리',
    '올인광': '올인 승리 3회 이상',
    '올인형': '올인 승리 1회 이상',
    '타짜형': '10판 이상 · 승률 55% 이상',
    '끈기형': '100판 이상 꾸준히 플레이',
    '개근왕': '누적 출석 7일 이상',
    '인싸형': '친구 3명 이상 또는 보석 선물 5회 이상',
    '수집가형': '업적 10개 이상 달성',
    '소비형': '예전 이름 — 상점 소비가 많은 유형',
    '공격형': '승률 50% 이상이거나 수익이 손실보다 큰 배팅',
    '신중형': '아직 특색이 드러나지 않은 안정형',
    '새싹형': '3판 미만 — 이제 막 시작한 입문',
  };
  const STYLE_TAGS = Object.keys(STYLE_TAG_CLASS);
  const loanDebt = () => loanDebtOf(W);
  const loanOverdueNow = () => loanIsOverdue(W);

  /** 신용 점수 산정 — 승률·최고/최저 손익·역대 최고 자금·업적·소비·정상 상환·연체
      v2.14.0 — 통장 이자·통장 잔액·출석·성실 플레이·친구 활동 추가 */
  function creditScoreOf(w, achDone, achTotal) {
    const st = (w && w.stats) || {};
    const wins = Math.max(0, Math.round(Number(st.wins) || 0));
    const losses = Math.max(0, Math.round(Number(st.losses) || 0));
    const decided = wins + losses;
    const wr = decided ? wins / decided : 0;
    const wrAdj = decided ? Math.round(clamp((wr - 0.45) * 400, -150, 180)) : 0;
    const maxWin = Math.max(0, Math.round(Number(st.maxWin) || 0));
    const winAdj = Math.min(110, Math.round(Math.log10(1 + maxWin) * 18));
    const lossAbs = Math.abs(Math.min(0, Math.round(Number(st.maxLoss) || 0)));
    const lossAdj = -Math.min(90, Math.round(Math.log10(1 + lossAbs) * 14));
    const mt = Math.max(0, Math.round(Number(st.maxTotal) || 0));
    const mtAdj = mt >= 100000000 ? 110 : mt >= 10000000 ? 95 : mt >= 1000000 ? 75 : mt >= 300000 ? 55 : mt >= 100000 ? 38 : mt >= 50000 ? 24 : mt >= 30000 ? 14 : 8;
    const totalAch = Math.max(0, Math.round(Number(achTotal) || 0));
    const doneAch = Math.max(0, Math.round(Number(achDone) || 0));
    const achAdj = totalAch ? Math.round(60 * clamp(doneAch / totalAch, 0, 1)) : 0;
    const spent = Math.max(0, Math.round(Number(w && w.spentMoney) || 0));
    const spendAdj = Math.min(70, Math.round(Math.log10(1 + spent) * 14));
    const repaid = Math.max(0, Math.round(Number(w && w.repaidCount) || 0));
    const bigClean = Math.max(0, Math.round(Number(w && w.bigLoanClean) || 0));
    /* 무연체 상환 보너스 — 1회 30점, 50만 쩐 이상 무연체 완납은 한 번에 30점 더 */
    const repayAdj = Math.min(190, repaid * 30 + bigClean * 30);
    const pen = Math.max(0, Math.round(Number(w && w.creditPenalty) || 0));
    const penAdj = -Math.min(400, pen * 110);
    const od = loanIsOverdue(w);
    const odAdj = od ? -120 : 0;
    /* v2.14.0 — 통장 이자 · 통장 잔액 · 출석 · 성실 플레이 · 친구 활동 */
    const intCount = Math.max(0, Math.round(Number(w && w.bankInterestCount) || 0));
    const intTotal = Math.max(0, Math.round(Number(w && w.bankInterestTotal) || 0));
    const intAdj = Math.min(70, intCount * 8) + Math.min(30, Math.round(Math.log10(1 + intTotal) * 8));
    const bankBal = Math.max(0, Math.round(Number(w && w.bank) || 0));
    const bankAdj = bankBal >= 1000000 ? 60 : bankBal >= 300000 ? 45 : bankBal >= 100000 ? 30 : bankBal >= 30000 ? 18 : bankBal >= 10000 ? 10 : 0;
    const att = Math.max(0, Math.round(Number(w && w.attendTotal) || 0));
    const attAdj = Math.min(70, att * 7);
    const played = Math.max(0, Math.round(Number(st.played) || 0));
    const playAdj = Math.min(70, Math.round(played * 1.2));
    const friends = Array.isArray(w && w.friends) ? w.friends.length : 0;
    const gifts = Math.max(0, Math.round(Number(w && w.giftSentTotal) || 0));
    const socialAdj = Math.min(50, friends * 8 + gifts * 5);
    const score = clamp(Math.round(500 + wrAdj + winAdj + lossAdj + mtAdj + achAdj + spendAdj + repayAdj + intAdj + bankAdj + attAdj + playAdj + socialAdj + penAdj + odAdj), 0, 1000);
    const parts = [
      { k: '승률', v: decided ? `${Math.round(wr * 100)}% (${fmt(wins)}승 ${fmt(losses)}패)` : '기록 없음', d: wrAdj },
      { k: '최고 수익', v: maxWin ? '+' + fmt(maxWin) + '쩐' : '기록 없음', d: winAdj },
      { k: '최저 손실', v: lossAbs ? '-' + fmt(lossAbs) + '쩐' : '기록 없음', d: lossAdj },
      { k: '역대 최고 자금', v: mt ? fmt(mt) + '쩐' : '기록 없음', d: mtAdj },
      { k: '업적 달성', v: totalAch ? `${fmt(doneAch)}/${fmt(totalAch)}개 · 남은 ${fmt(Math.max(0, totalAch - doneAch))}개` : '기록 없음', d: achAdj },
      { k: '소비 누계', v: spent ? fmt(spent) + '쩐 (잃은 돈 제외)' : '0쩐', d: spendAdj },
      { k: '정상 상환', v: `${fmt(repaid)}회${bigClean ? ` · 고액 무연체 ${fmt(bigClean)}회` : ''}`, d: repayAdj },
      { k: '통장 이자', v: intCount ? `${fmt(intCount)}회 · +${fmt(intTotal)}쩐` : '아직 없음', d: intAdj },
      { k: '통장 잔액', v: bankBal ? fmt(bankBal) + '쩐' : '0쩐', d: bankAdj },
      { k: '출석', v: att ? `${fmt(att)}일` : '기록 없음', d: attAdj },
      { k: '성실 플레이', v: played ? `${fmt(played)}판` : '기록 없음', d: playAdj },
      { k: '친구 활동', v: `친구 ${fmt(friends)}명 · 선물 ${fmt(gifts)}회`, d: socialAdj },
      { k: '연체 횟수', v: `${fmt(pen)}회${od ? ' · 지금 연체 중' : ''}`, d: penAdj + odAdj },
    ];
    /* 올리는 방법 체크리스트 — 지금 내 기여도가 붙는다 */
    const earn = [
      { k: '정상 상환', d: repayAdj, max: 190, hint: '대출을 기한 안에 갚기 · 1회 +30 (50만 쩐 이상 무연체 완납 +30 더)' },
      { k: '승률', d: wrAdj, max: 180, hint: '이긴 판을 늘려 승률을 45% 위로 올리기' },
      { k: '역대 최고 자금', d: mtAdj, max: 110, hint: '손+통장 합계로 최고 자금을 키우기' },
      { k: '최고 수익', d: winAdj, max: 110, hint: '한 판 최고 수익을 키우기' },
      { k: '통장 이자', d: intAdj, max: 100, hint: `통장에 예치해 이자를 받기 · 1회 +8 (24시간마다)` },
      { k: '업적 달성', d: achAdj, max: 60, hint: '업적을 깨면 깰수록 비례해서 오름' },
      { k: '출석', d: attAdj, max: 70, hint: '매일 출석 · 1일 +7 (7일 완주하면 업적도)' },
      { k: '성실 플레이', d: playAdj, max: 70, hint: '판을 꾸준히 · 1판 +1 (100판이면 만점)' },
      { k: '소비 누계', d: spendAdj, max: 70, hint: '상점·상자에서 산 금액 (잃은 돈은 제외)' },
      { k: '통장 잔액', d: bankAdj, max: 60, hint: '통장 잔액 유지 · 10만/30만/100만 쩐에서 올라감' },
      { k: '친구 활동', d: socialAdj, max: 50, hint: '친구 맺기 +8 · 보석 선물 +5' },
    ];
    return { score, parts, earn, overdue: od, penalty: pen };
  }

  function creditInfo() {
    const sc = creditScoreOf(W, achProgress().done, ACH.length);
    const gd = sc.overdue ? CREDIT_GRADES[5] : (CREDIT_GRADES.find((g) => sc.score >= g.min) || CREDIT_GRADES[4]);
    const ln = W.loan ? normLoan(W.loan) : null;
    /* v2.16.0 — 6등급(신용불량) 도달 기록 — ‘신용불량자 되기’ 업적 판정 */
    if (gd.g >= 6 && !W.creditBadEver) { W.creditBadEver = true; try { saveWallet(); } catch (e) { /* ignore */ } }
    /* 지금까지 닿은 가장 좋은 등급 — 업적(1·2·3등급) 판정에 쓴다 */
    if (gd.g < 6) {
      const best = Math.max(0, Math.min(6, Math.round(Number(W.creditBest) || 0)));
      if (!best || gd.g < best) { W.creditBest = gd.g; try { saveWallet(); } catch (e) { /* ignore */ } }
    }
    const meta = gradeMetaOf(gd.g);
    return {
      score: sc.score, grade: gd.g, gradeName: gd.name, gradeDesc: gd.desc, limit: gd.limit,
      rate: loanRateOfGrade(gd.g), bankRate: bankRateOf(gd.g), bankBase: bankBaseRateOf(bankBossStage()),
      bankBonus: bankBonusOfGrade(gd.g), bossStage: bankBossStage(), best: Math.max(0, Math.round(Number(W.creditBest) || 0)),
      overdue: sc.overdue, loan: ln, debt: loanDebt(), paidTotal: ln ? ln.paid : 0,
      creditPenalty: W.creditPenalty | 0, repaidCount: W.repaidCount | 0, spentMoney: W.spentMoney | 0,
      loanTakenCount: W.loanTakenCount | 0, bigLoanClean: W.bigLoanClean | 0,
      parts: sc.parts, earn: sc.earn,
      meta,
    };
  }

  /** 플레이 성향 「무슨형」 — 통계에서 한 가지를 고른다 (v2.14.0 · 19종) */
  function playStyleTagOf(w, achDone, achTotal) {
    const ww = w || W;
    const st = ww.stats || {};
    const pen = Math.max(0, Math.round(Number(ww.creditPenalty) || 0));
    /* 신용 상태가 가장 먼저 드러난다 */
    if (loanIsOverdue(ww) || pen >= 2) return '연체주의';
    if (pen >= 1) return '신용불량';
    const played = Math.max(0, Math.round(Number(st.played) || 0));
    const wins = Math.max(0, Math.round(Number(st.wins) || 0));
    const losses = Math.max(0, Math.round(Number(st.losses) || 0));
    const decided = wins + losses;
    const wr = decided ? wins / decided : 0;
    const maxWin = Math.max(0, Math.round(Number(st.maxWin) || 0));
    const lossAbs = Math.abs(Math.min(0, Math.round(Number(st.maxLoss) || 0)));
    const maxTotal = Math.max(0, Math.round(Number(st.maxTotal) || 0));
    const spent = Math.max(0, Math.round(Number(ww.spentMoney) || 0));
    const allInWins = Math.max(0, Math.round(Number(st.allInWins) || 0));
    const bn = st.byName || {};
    const ttaengWins = TTAENG_NAMES.reduce((s, n) => s + (bn[n] || 0), 0);
    const gwangWins = GWANG_NAMES.reduce((s, n) => s + (bn[n] || 0), 0);
    const totalAch = Math.max(0, Math.round(Number(achTotal) || 0));
    const doneAch = Math.max(0, Math.round(Number(achDone) || 0));
    const repaid = Math.max(0, Math.round(Number(ww.repaidCount) || 0));
    const best = Math.max(0, Math.min(6, Math.round(Number(ww.creditBest) || 0)));
    const loans = Math.max(0, Math.round(Number(ww.loanTakenCount) || 0));
    const att = Math.max(0, Math.round(Number(ww.attendTotal) || 0));
    const gifts = Math.max(0, Math.round(Number(ww.giftSentTotal) || 0));
    const friends = Array.isArray(ww.friends) ? ww.friends.length : 0;
    if (best === 1 && repaid >= 2) return '금융왕';
    if (loans >= 3) return '사채단골';
    if (maxTotal >= 10000000) return '재벌형';
    if (spent >= 300000 && spent >= Math.max(300000, maxTotal * 0.5)) return '큰손소비형';
    if (ttaengWins >= 3) return '땡장인';
    if (gwangWins >= 2) return '광땡헌터';
    if (allInWins >= 3) return '올인광';
    if (played >= 100) return '끈기형';
    if (played >= 10 && decided >= 5 && wr >= 0.55) return '타짜형';
    if (att >= 7) return '개근왕';
    if (friends >= 3 || gifts >= 5) return '인싸형';
    if (doneAch >= 10 || (totalAch > 0 && doneAch >= 6 && doneAch / totalAch >= 0.2)) return '수집가형';
    if (spent >= 50000) return '소확행소비형';
    if (allInWins >= 1 && maxWin >= 100000) return '올인형';
    if (played >= 3 && (wr >= 0.5 || (maxWin > 0 && maxWin >= lossAbs * 1.5))) return '공격형';
    if (played < 3) return '새싹형';
    return '신중형';
  }
  const myStyleTag = () => playStyleTagOf(W, achProgress().done, ACH.length);
  function styleTagClass(tag) { return STYLE_TAG_CLASS[tag] || ''; }
  function styleTagHTML(tag, cls) {
    const t = String(tag || '');
    if (STYLE_TAGS.indexOf(t) < 0) return '';
    return `<span class="style-tag ${styleTagClass(t)}${cls ? ' ' + cls : ''}">${escapeHTML(t)}</span>`;
  }
  /* v2.22.0 — AI 캐릭터 성향(대범형·안전형·블러퍼·계산형·눈치형)은 사람 성향 태그와 다른 이름이라
     따로 같은 모양의 배지로 그린다 — 좌석에서 닉네임 밑 「유형」 줄에 나란히 선다 */
  const AI_STYLE_CLASS = { '대범형': 'ai-bold', '안전형': 'ai-safe', '블러퍼': 'ai-bluff', '계산형': 'ai-calc', '눈치형': 'ai-read' };
  function aiStyleTagHTML(name, cls) {
    const t = String(name || '');
    const k = AI_STYLE_CLASS[t];
    if (!k) return '';
    return `<span class="style-tag ${k}${cls ? ' ' + cls : ''}">${escapeHTML(t)}</span>`;
  }
  function tagOfRecord(r) {
    if (!r) return '';
    if (STYLE_TAGS.indexOf(String(r.tag || '')) >= 0) return String(r.tag);
    const st = { played: r.played, wins: r.wins, losses: r.losses, maxWin: r.maxWin, maxLoss: r.maxLoss, maxTotal: r.maxTotal, allInWins: r.allInWins, byName: r.hands || {} };
    const ww = { stats: st, spentMoney: r.spentMoney || 0, creditPenalty: r.creditPenalty || 0, repaidCount: r.repaidCount || 0, loan: r.loan || null,
      loanTakenCount: r.loanTakenCount || 0, creditBest: r.creditBest || 0, attendTotal: r.attendTotal || 0, giftSentTotal: r.giftSentTotal || 0 };
    return playStyleTagOf(ww, Array.isArray(r.ach) ? r.ach.length : 0, ACH.length);
  }

  /* ---- 연체 판정 · 자동 추심 ---- */
  let loanSyncing = false;
  function markLoanOverdueOnce() {
    if (!W.loan || W.loan.penalized || !loanIsOverdue(W)) return false;
    W.loan.penalized = true;
    W.loan.overdueAt = Date.now();
    W.creditPenalty = Math.max(0, Math.round(Number(W.creditPenalty) || 0)) + 1;
    /* v2.16.0 — 연체 = 신용불량 6등급 도달 */
    W.creditBadEver = true;
    return true;
  }
  /** 연체 중 자동 추심 — 10만 쩐 단위로 회수해 10만 쩐 미만만 남긴다(0원 돈 복사 방지) */
  function autoCollectLoan() {
    if (!W.loan || !loanIsOverdue(W)) return { taken: 0, cleared: false };
    const debt = loanDebtOf(W);
    const hand = Math.max(0, Math.round(Number(W.chips) || 0));
    const bank = bankVal();
    const money = hand + bank;
    if (debt <= 0 || money < CREDIT_UNIT) return { taken: 0, cleared: false };
    let take = 0;
    const units = Math.min(Math.floor(debt / CREDIT_UNIT), Math.floor(money / CREDIT_UNIT));
    if (units > 0) take += units * CREDIT_UNIT;
    /* 10만 미만 빚이 남았을 때 — 합계가 10만 이상이면 그 빚까지 정산해 완납 */
    const afterDebt = debt - take;
    const afterMoney = money - take;
    if (afterDebt > 0 && afterDebt < CREDIT_UNIT && afterMoney >= CREDIT_UNIT && afterMoney >= afterDebt) take += afterDebt;
    take = Math.min(take, debt, money);
    if (take <= 0) return { taken: 0, cleared: false };
    const fromHand = Math.min(hand, take);
    const fromBank = take - fromHand;
    W.chips = hand - fromHand;
    if (fromBank > 0) W.bank = Math.max(0, bank - fromBank);
    W.loan.paid = Math.min(W.loan.repay, Math.max(0, Math.round(Number(W.loan.paid) || 0)) + take);
    const cleared = W.loan.paid >= W.loan.repay;
    if (cleared) W.loan = null;
    return { taken: take, cleared, fromHand, fromBank };
  }
  /** 만기 지났으면 연체 표시(+신용 하락 1회) 후 자동 추심 */
  function syncLoanState(opts) {
    if (loanSyncing || !W.loan) return null;
    loanSyncing = true;
    try {
      const res = { marked: false, taken: 0, cleared: false };
      if (markLoanOverdueOnce()) {
        res.marked = true;
        saveWallet();
        if (!(opts && opts.silent)) toast('⚠️ 대출 연체 — 신용 등급이 하락하고 상점 이용이 잠깁니다', true);
      }
      if (W.loan && loanIsOverdue(W)) {
        const col = autoCollectLoan();
        if (col.taken > 0) {
          res.taken = col.taken; res.cleared = col.cleared;
          if (col.cleared && W.creditBadEver) W.creditRecoveredLoan = true;
          saveWallet();
          if (!(opts && opts.silent)) {
            toast(`💳 자동 추심 — 연체 대출 상환으로 ${fmt(col.taken)}쩐을 회수했습니다${col.cleared ? ' · 대출 완납' : ` (남은 빚 ${fmt(loanDebt())}쩐)`}`, !col.cleared);
          }
        }
      }
      if (res.marked || res.taken) {
        try { tickEconomyAchievements(); } catch (e) { /* ignore */ }
        try { publishLb(true); } catch (e) { /* ignore */ }
        try { if (res.taken && res.cleared) announceAchievements(); } catch (e) { /* ignore */ }
      }
      return res;
    } finally { loanSyncing = false; }
  }

  function fmtDateTime(ts) {
    const d = new Date(Number(ts) || Date.now());
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getMonth() + 1}월 ${d.getDate()}일 ${p(d.getHours())}:${p(d.getMinutes())}`;
  }
  function fmtLeftMs(ms) {
    const s = Math.max(0, Math.ceil(Math.abs(Number(ms) || 0) / 1000));
    const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
    if (d > 0) return `${d}일 ${h}시간`;
    if (h > 0) return `${h}시간 ${m}분`;
    if (m > 0) return `${m}분 ${ss}초`;
    return `${ss}초`;
  }
  function fmtLoanDue(due) {
    const left = Number(due) - Date.now();
    return left >= 0 ? `마감까지 ${fmtLeftMs(left)}` : `연체 ${fmtLeftMs(-left)}`;
  }

  function takeLoan(amount) {
    try { syncLoanState({ silent: true }); } catch (e) { /* ignore */ }
    const amt = Math.round(Number(amount) || 0);
    if (W.loan) return { err: '이미 갚지 않은 대출이 있습니다 — 먼저 갚아 주세요.' };
    if (amt < CREDIT_UNIT || amt % CREDIT_UNIT !== 0) return { err: '대출은 10만 쩐 단위로만 빌릴 수 있습니다.' };
    const ci = creditInfo();
    if (ci.overdue || ci.grade >= 6 || ci.limit < CREDIT_UNIT) return { err: '신용등급이 낮아 지금은 대출할 수 없습니다.' };
    if (amt > ci.limit) return { err: `신용 한도(${fmt(ci.limit)}쩐)를 넘습니다.` };
    const now = Date.now();
    /* v2.14.0 — 이자율은 등급 우대(1등급 30% · 2등급 40% · 3~4등급 50% · 5등급 60%) */
    const rate = loanRateOfGrade(ci.grade);
    const repay = Math.round(amt * (1 + rate));
    W.chips = Math.max(0, Math.round(Number(W.chips) || 0)) + amt;
    W.loan = { principal: amt, repay, paid: 0, at: now, due: now + LOAN_TERM_MS, penalized: false, overdueAt: 0 };
    W.loanTakenCount = Math.max(0, Math.round(Number(W.loanTakenCount) || 0)) + 1;
    saveWallet();
    toast(`💳 ${fmt(amt)}쩐 대출 실행 — 24시간 안에 ${fmt(repay)}쩐 상환 (이자 ${fmtRate(rate)})`);
    if (!W.muted) { try { sfx.chips(); } catch (e) { /* ignore */ } }
    renderHome();
    if ($('#modalBank') && !$('#modalBank').hidden) { renderBank(); renderCredit(); }
    try { publishLb(true); } catch (e) { /* ignore */ }
    return { ok: true, loan: Object.assign({}, W.loan), chips: W.chips, bank: bankVal() };
  }

  function repayLoan(mode) {
    const hadLoan = !!W.loan;
    /* 기한이 지났고 보유 쩐이 10만 이상이면 먼저 자동 추심으로 정리된다 */
    try { syncLoanState(); } catch (e) { /* ignore */ }
    if (!W.loan) {
      if (hadLoan) {
        renderHome();
        if ($('#modalBank') && !$('#modalBank').hidden) { renderBank(); renderCredit(); }
        return { ok: true, paid: 0, cleared: true, auto: true, remaining: 0, chips: W.chips, bank: bankVal(), repaidCount: W.repaidCount };
      }
      return { err: '갚을 대출이 없습니다.' };
    }
    const remaining = loanDebtOf(W);
    const hand = Math.max(0, Math.round(Number(W.chips) || 0));
    const bank = bankVal();
    const money = hand + bank;
    let pay = remaining;
    if (mode === 'unit') pay = Math.min(remaining, CREDIT_UNIT);
    if (pay <= 0) return { err: '갚을 금액이 없습니다.' };
    if (money < pay) return { err: `쩐이 모자랍니다 — 필요 ${fmt(pay)}쩐 · 손 ${fmt(hand)} + 통장 ${fmt(bank)} (${fmt(pay - money)}쩐 부족)` };
    const fromHand = Math.min(hand, pay);
    const fromBank = pay - fromHand;
    W.chips = hand - fromHand;
    if (fromBank > 0) W.bank = Math.max(0, bank - fromBank);
    const wasOverdue = loanIsOverdue(W);
    const principal = Math.max(0, Math.round(Number(W.loan.principal) || 0));
    W.loan.paid = Math.min(W.loan.repay, Math.max(0, Math.round(Number(W.loan.paid) || 0)) + pay);
    const cleared = W.loan.paid >= W.loan.repay;
    if (cleared) {
      if (!wasOverdue) {
        W.repaidCount = Math.max(0, Math.round(Number(W.repaidCount) || 0)) + 1;
        /* 50만 쩐 이상 고액 대출을 연체 없이 완납 */
        if (principal >= 500000) W.bigLoanClean = Math.max(0, Math.round(Number(W.bigLoanClean) || 0)) + 1;
      }
      W.loan = null;
    }
    /* v2.16.0 — 신용불량을 겪은 뒤 대출을 완납했는지 기록 (신용 회복 업적 조건) */
    if (cleared && W.creditBadEver) W.creditRecoveredLoan = true;
    saveWallet();
    try { tickEconomyAchievements(); } catch (e) { /* ignore */ }
    try { if (cleared) announceAchievements(); } catch (e) { /* ignore */ }
    const left = loanDebtOf(W);
    if (cleared && !wasOverdue) toast(`✅ 대출 완납 — 신용을 지켰습니다 · 정상 상환 ${fmt(W.repaidCount)}회`);
    else if (cleared) toast('대출을 모두 갚았습니다 — 연체 기록은 남아 신용 회복이 필요합니다', true);
    else toast(`${fmt(pay)}쩐 상환 — 남은 빚 ${fmt(left)}쩐`);
    if (!W.muted) { try { sfx.chips(); } catch (e) { /* ignore */ } }
    renderHome();
    if ($('#modalBank') && !$('#modalBank').hidden) { renderBank(); renderCredit(); }
    try { publishLb(true); } catch (e) { /* ignore */ }
    return { ok: true, paid: pay, cleared, remaining: left, chips: W.chips, bank: bankVal(), repaidCount: W.repaidCount };
  }

  function loanPickOptions(limit) {
    const out = [];
    const lim = Math.max(0, Math.round(Number(limit) || 0));
    for (let a = CREDIT_UNIT; a <= lim; a += CREDIT_UNIT) out.push(a);
    return out;
  }

  /** 📖 신용 등급 안내 — 1~6등급 이점·단점 (실제 우대와 연결) */
  function creditGradeGuide() {
    const won = (n) => fmt(n) + '쩐';
    /* v2.20.2 — 통장 이자는 보스전 기본 + 등급 우대(%p)로 적는다(지금 내 보스전 단계 기준) */
    const bBase = bankBaseRateOf(bankBossStage());
    const bankTxt = (bonus) => (bonus > 0
      ? `통장 이자 +${fmtRate(bonus)}p 우대 (보스전 기본 ${fmtRate(bBase)} → ${fmtRate(Math.round((bBase + bonus) * 1000) / 1000)})`
      : `통장 이자 우대 없음 (보스전 기본 ${fmtRate(bBase)} 그대로)`);
    return [
      { g: 1, min: 800, pros: ['대출 한도 100만 쩐', '대출 이자 30% (기본 50%에서 40% 우대)', bankTxt(bankBonusOfGrade(1))], cons: ['점수 800 이상을 계속 유지해야 함 — 한 번 연체하면 바로 6등급'] },
      { g: 2, min: 700, pros: ['대출 한도 80만 쩐', '대출 이자 40% (20% 우대)', bankTxt(bankBonusOfGrade(2))], cons: ['최고 우대(1등급)는 못 받음 — 한도·이자가 한 단계 아래'] },
      { g: 3, min: 600, pros: ['대출 한도 60만 쩐', '대출 이자 50% (표준)', bankTxt(0)], cons: ['대출 이자·한도 우대 없음 — 신용을 더 쌓으면 2등급'] },
      { g: 4, min: 480, pros: ['대출 한도 40만 쩐', '10만 쩐 단위로 대출 가능'], cons: ['한도 40만 쩐 · 표준 이자 50%', '연체하면 바로 6등급으로 떨어짐'] },
      { g: 5, min: 360, pros: ['대출 한도 20만 쩐 (10만 단위만)'], cons: ['대출 이자 60% (표준보다 불리)', '한도 20만 쩐 — 한 번만 연체해도 6등급'] },
      { g: 6, min: 0, pros: ['이점 없음 — 연체를 갚으면 신용 회복이 시작됩니다'], cons: ['상점·이벤트 이용 정지', '신규 대출 불가 · 한도 0', '통장 이자 정지 (보스전 단계와 상관없이 0%)', '보유 쩐(손+통장)이 10만 쩐을 넘을 때마다 10만 쩐 단위 자동 추심', '플레이 성향 태그에 「연체주의 · 신용불량」 표시'] },
    ].map((r) => Object.assign({}, gradeMetaOf(r.g), { min: r.min, pros: r.pros, cons: r.cons, won,
      bankRate: bankRateOf(r.g), bankBonus: bankBonusOfGrade(r.g), bankBase: bBase }));
  }

  function renderCredit() {
    const pane = $('#creditPane');
    if (!pane) return;
    const ci = creditInfo();
    const ln = ci.loan;
    const pickOpts = loanPickOptions(ci.limit);
    if (pickOpts.length && pickOpts.indexOf(CREDIT.pick) < 0) CREDIT.pick = pickOpts[0];
    const money = Math.max(0, Math.round(Number(W.chips) || 0)) + bankVal();
    const rateTxt = fmtRate(ci.rate);
    const partsHTML = ci.parts.map((p) => `<div class="cr-part"><span>${escapeHTML(p.k)}</span><b>${escapeHTML(p.v)}</b><i class="${p.d > 0 ? 'plus' : p.d < 0 ? 'minus' : ''}">${p.d > 0 ? '+' : ''}${p.d === 0 ? '0' : fmt(p.d)}</i></div>`).join('');
    /* 📈 신용 올리는 방법 체크리스트 — 지금 내 기여도까지 */
    const checkHTML = ci.earn.map((e) => {
      const pct = e.max > 0 ? clamp(Math.round((Math.max(0, e.d) / e.max) * 100), 0, 100) : 0;
      return `<div class="cr-check">
        <span class="cc-top"><b>${escapeHTML(e.k)}</b><i>${e.d > 0 ? '+' + fmt(e.d) : '0'} / ${fmt(e.max)}</i></span>
        <span class="cc-hint">${escapeHTML(e.hint)}</span>
        <span class="cc-bar"><i style="width:${pct}%"></i></span>
      </div>`;
    }).join('');
    /* 📖 등급 안내 — 1~6등급 이점·단점 */
    const guideHTML = creditGradeGuide().map((r) => `<div class="cg-row cg-${r.g}${r.g === ci.grade ? ' now' : ''}">
        <div class="cg-top">
          <b><em>${r.g}</em>${escapeHTML(r.name)}</b>
          <span>${r.min}점+ · 한도 ${r.limit >= CREDIT_UNIT ? fmt(r.limit) + '쩐' : '0쩐(불가)'} · 이자 ${r.rate > 0 ? fmtRate(r.rate) : '불가'}</span>
          ${r.g === ci.grade ? '<i class="cg-now">지금</i>' : ''}
        </div>
        <ul class="cg-plus">${r.pros.map((t) => `<li>${escapeHTML(t)}</li>`).join('')}</ul>
        <ul class="cg-minus">${r.cons.map((t) => `<li>${escapeHTML(t)}</li>`).join('')}</ul>
      </div>`).join('');
    let loanHTML = '';
    if (ln) {
      const remaining = Math.max(0, ln.repay - ln.paid);
      const od = ci.overdue;
      const canFull = money >= remaining;
      const canUnit = remaining > CREDIT_UNIT && money >= CREDIT_UNIT;
      const dueTxt = od ? `연체 ${fmtLeftMs(Date.now() - ln.due)} 경과` : `남은 시간 ${fmtLeftMs(ln.due - Date.now())}`;
      const loanRate = Math.max(0, Math.round((ln.repay / Math.max(1, ln.principal) - 1) * 1000) / 1000);
      loanHTML = `
        <div class="cr-card" id="creditLoanCard">
          <h3>진행 중인 대출${od ? ' · ⚠️ 연체' : ''}</h3>
          <div class="cr-loan-grid">
            <span>빌린 원금<b class="gold">${fmt(ln.principal)}쩐</b></span>
            <span>상환할 원리금 (이자 ${fmtRate(loanRate)})<b class="gold">${fmt(ln.repay)}쩐</b></span>
            <span>지금까지 갚은 돈<b>${fmt(ln.paid)}쩐</b></span>
            <span>남은 빚<b class="${od ? 'warn' : ''}">${fmt(remaining)}쩐</b></span>
          </div>
          <p class="cr-preview">만기 <b>${fmtDateTime(ln.due)}</b> · <b class="${od ? 'warn' : ''}">${dueTxt}</b><br>보유 쩐 손 ${fmt(W.chips)} + 통장 ${fmt(bankVal())} = <b>${fmt(money)}쩐</b></p>
          <div class="cr-btnrow">
            ${remaining > CREDIT_UNIT ? `<button class="btn ghost sm" type="button" data-loanpay="unit" ${canUnit ? '' : 'disabled'}>10만 쩐 상환</button>` : ''}
            <button class="btn primary sm" type="button" data-loanpay="full" ${canFull ? '' : 'disabled'}>전액 상환 · ${fmt(remaining)}쩐</button>
          </div>
          ${od ? '<p class="cr-note bad">연체 중입니다 — 빚을 모두 갚기 전까지 상점·이벤트 이용과 신규 대출이 막히고, 보유 쩐(손+통장)이 10만 쩐을 넘을 때마다 10만 쩐 단위로 자동 추심됩니다.</p>' : '<p class="cr-note">기한 안에 모두 갚으면 신용을 지키고 정상 상환 횟수가 +1 됩니다. 10만 쩐 단위 또는 전액 상환할 수 있습니다.</p>'}
        </div>`;
    } else if (pickOpts.length) {
      const amt = CREDIT.pick;
      const repay = Math.round(amt * (1 + ci.rate));
      loanHTML = `
        <div class="cr-card" id="creditApplyCard">
          <h3>대출 신청 · 10만 쩐 단위 · 이자 ${rateTxt} · 기한 24시간</h3>
          <div class="cr-picks">
            ${pickOpts.map((a) => `<button type="button" class="cr-pick${a === amt ? ' on' : ''}" data-loanpick="${a}">${fmt(a / 10000)}만</button>`).join('')}
          </div>
          <p class="cr-preview">빌리는 돈 <b>${fmt(amt)}쩐</b> · 이자 ${rateTxt} <b>+${fmt(repay - amt)}쩐</b><br>24시간 뒤 갚을 원리금 <b>${fmt(repay)}쩐</b>${ci.rate < LOAN_RATE ? ` · <b class="gold">${ci.grade}등급 우대 적용</b>` : ''}</p>
          <div class="cr-btnrow"><button class="btn primary" id="loanGo" type="button">💳 ${fmt(amt)}쩐 빌리기</button></div>
          <p class="cr-note">기한 내 완납하면 정상 상환 +1 · 신용 점수 +30 (50만 쩐 이상 무연체 완납은 +30 더). 못 갚으면 신용 등급이 떨어지고 상점·이벤트 이용이 잠기며, 보유 쩐(손+통장)이 10만 쩐을 넘을 때마다 10만 쩐 단위로 은행이 자동 추심해 10만 쩐 미만만 남깁니다.</p>
        </div>`;
    } else {
      loanHTML = `<div class="cr-card" id="creditApplyCard"><h3>대출 불가</h3><p class="cr-note bad">지금 신용등급은 ${ci.grade}등급(${escapeHTML(ci.gradeName)})입니다. 연체를 갚고 판을 이어 가며 신용을 회복하면 다시 대출할 수 있습니다.</p></div>`;
    }
    pane.innerHTML = `
      <div class="credit-hero cg-${ci.grade}${ci.overdue ? ' od' : ''}">
        <span class="cr-badge"><b>${ci.grade}</b><i>등급</i></span>
        <span class="cr-main">
          <b class="cr-grade">${ci.grade}등급 · ${escapeHTML(ci.gradeName)}</b>
          <span class="cr-score">신용 점수 <b>${fmt(ci.score)}</b> / 1000</span>
          <span class="cr-limit">대출 한도 <b>${ci.limit >= CREDIT_UNIT ? fmt(ci.limit) + '쩐' : '대출 불가'}</b> · 이자 <b>${ci.rate > 0 ? fmtRate(ci.rate) : '—'}</b></span>
          <span class="cr-limit">통장 이자 <b>${ci.bankRate > 0 ? fmtRate(ci.bankRate) : '정지'}</b>${ci.bankBonus > 0 ? ` <i class="gold">기본 ${fmtRate(ci.bankBase)} +${fmtRate(ci.bankBonus)}p</i>` : `<i>기본 ${fmtRate(ci.bankBase)}</i>`}</span>
        </span>
      </div>
      <div class="cr-bar"><i style="width:${clamp(ci.score / 10, 0, 100)}%"></i></div>
      ${ci.overdue ? `<p class="cr-warn">⚠️ 연체 중! 연체 중인 대출을 갚아야 상점·이벤트를 이용할 수 있습니다. (누적 연체 ${fmt(ci.creditPenalty)}회)</p>` : ''}
      ${loanHTML}
      <div class="cr-card" id="creditCheckCard"><h3>📈 신용 등급 올리는 방법</h3><div class="cr-checks">${checkHTML}</div>
        <p class="cr-note">위 항목이 실제 점수에 그대로 들어갑니다 — 초록 숫자가 지금 내가 받고 있는 점수입니다. 연체 1회는 <b class="warn">-110점</b>, 연체 중이면 <b class="warn">-120점</b>이 더 빠집니다.</p></div>
      <div class="cr-card" id="creditGuideCard"><h3>📖 신용 등급 안내 — 이점과 단점</h3><div class="cg-list">${guideHTML}</div>
        <p class="cr-note">등급은 신용 점수로 정해지고, 이자·한도는 <b>지금 등급 그대로</b> 적용됩니다. 통장 이자는 <b>보스전 최고 클리어 단계가 정하는 기본 이율</b>에 1·2등급 우대(+${fmtRate(bankBonusOfGrade(1))}p · +${fmtRate(bankBonusOfGrade(2))}p)를 더해 정해지고, 6등급(연체·신용불량)은 상점과 이벤트까지 모두 잠기며 통장 이자도 멈춥니다. 기한을 꼭 지켜 주세요.</p></div>
      <div class="cr-card"><h3>신용 산정 내역</h3><div class="cr-parts">${partsHTML}</div></div>
      <p class="cr-note">신용 점수는 승률 · 최고/최저 손익 · 역대 최고 자금 · 업적 달성 수 vs 남은 업적 · 상점 소비 누계(잃은 돈 제외) · 정상 상환 · 통장 이자 · 통장 잔액 · 출석 · 성실 플레이 · 친구 활동 · 연체 횟수를 합쳐 500점에서 가감합니다. 대출금은 순자산·순위에서 부채로 빼므로 빌린 돈으로 순위가 부풀지 않습니다.</p>`;
    pane.querySelectorAll('[data-loanpick]').forEach((b) => {
      b.onclick = () => { CREDIT.pick = Number(b.dataset.loanpick) || CREDIT_UNIT; renderCredit(); };
    });
    pane.querySelectorAll('[data-loanpay]').forEach((b) => {
      b.onclick = () => { const r = repayLoan(b.dataset.loanpay); if (r && r.err) toast(r.err, true); };
    });
    const go = $('#loanGo');
    if (go) go.onclick = () => { const r = takeLoan(CREDIT.pick); if (r && r.err) toast(r.err, true); };
  }

  function renderBankTabs() {
    $$('#bankTabs button').forEach((b) => b.classList.toggle('on', b.dataset.banktab === CREDIT.tab));
    const bp = $('#bankPane'), cp = $('#creditPane');
    if (bp) bp.hidden = CREDIT.tab !== 'bank';
    if (cp) cp.hidden = CREDIT.tab !== 'credit';
  }
  function setBankTab(tab) {
    CREDIT.tab = tab === 'credit' ? 'credit' : 'bank';
    renderBankTabs();
    if (CREDIT.tab === 'credit') renderCredit();
    return CREDIT.tab;
  }

  /** 홈 지갑의 신용 줄 · 닉네임 옆 성향 배지 · 상점 잠금 표시 */
  function renderCreditBits() {
    const ci = creditInfo();
    const g = $('#homeCreditGrade'), s = $('#homeCreditSub'), btn = $('#btnCredit');
    if (g) g.textContent = `신용 ${ci.grade}등급 · ${ci.gradeName}`;
    if (s) {
      if (ci.overdue) s.textContent = `⚠️ 연체 중 · 빚 ${fmt(ci.debt)}쩐 · 상점·이벤트 잠금`;
      else if (ci.loan) s.textContent = `빚 ${fmt(ci.debt)}쩐 · ${fmtLoanDue(ci.loan.due)}`;
      else s.textContent = ci.limit >= CREDIT_UNIT ? `대출 한도 ${fmt(ci.limit)}쩐 · 가능` : '대출 불가 · 신용 회복 필요';
    }
    if (btn) {
      btn.classList.toggle('od', ci.overdue);
      btn.classList.toggle('hasloan', !!ci.loan);
      btn.title = ci.overdue ? '연체 중인 대출을 갚아야 상점을 이용할 수 있습니다' : '신용 점수와 대출';
    }
    const tag = $('#homeTag');
    if (tag) {
      const tg = myStyleTag();
      if (tg) { tag.textContent = tg; tag.hidden = false; tag.className = 'style-tag ' + styleTagClass(tg); tag.title = STYLE_TAG_DESC[tg] || ''; }
      else tag.hidden = true;
    }
    const shBtn = $('#btnShop');
    if (shBtn) {
      const locked = shopLockedNow();
      shBtn.classList.toggle('locked', locked);
      shBtn.title = locked ? (shopLockReason() || '') : '';
    }
    /* v2.14.0 — 신용불량·연체면 이벤트 버튼도 잠금 표시(잠금 계산은 여기서 한 곳만) */
  }

  let presenceCache = [];
  /* 실시간 접속자는 아래쪽 작은 숫자 배지로만 — 누르면 큰 모달에서 닉네임 목록 */
  function renderOnline() {
    const list = presenceCache;
    const c = $('#onlineCount');
    if (c) c.textContent = list.length;
    const b = $('#btnLive');
    if (b) b.title = list.length ? `${list.length}명 접속 중 — 눌러서 목록 보기` : '지금 접속한 사람이 없습니다';
    if (screen === 'scHome' && $('#modalLive') && !$('#modalLive').hidden) renderLiveModal();
  }
  function escapeHTML(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function setNetPill(el, status) {
    if (!el) return;
    if (status === 'on') { el.textContent = '실시간 연결됨'; el.className = 'netpill on'; }
    else if (status === 'connecting') { el.textContent = '연결 중…'; el.className = 'netpill'; }
    else if (status === 'retry') { el.textContent = '재연결 중…'; el.className = 'netpill off'; }
    else if (status === 'fail') { el.textContent = '연결 실패'; el.className = 'netpill off'; }
    else if (status === 'off') { el.textContent = '오프라인'; el.className = 'netpill off'; }
    else { el.textContent = '오프라인'; el.className = 'netpill off'; }
  }

  /* ---------------------------------------------------------
     게임 상태
     --------------------------------------------------------- */
  let T = null;              // 테이블
  let MY = { cards: [], handNo: -1, sel: null, open: null, announced: null };
  let VIEW = { role: null, myId: null, room: null };
  let ACT = null;            // 현재 내 액션 대기
  let G = { stop: false, nextTimer: null, nextLeft: 0 };
  const JJ = { on: false, idx: -1, p: 0, hand: null, above: false, raf: 0, auto: null, iv: null, done: null, handNo: -1, owner: null, shown: false, waiting: false };
  const TIMER = { kind: null, id: null, ms: 0, at: 0, total: 0 };
  /* 나가기 예약 — 판 진행 중에 켜면 결과 화면이 뜬 뒤 1초(1000ms) 후 다음 판 전에 스스로 나간다 */
  const RESERVE = { on: false, timer: null, token: 0 };
  const RESERVE_LEAVE_MS = 1000;

  const myPlayer = () => (T && T.players ? T.players.find((p) => p.id === VIEW.myId) : null);
  const byId = (id) => (T && T.players ? T.players.find((p) => p.id === id) : null);
  const liveList = () => (T && T.players ? T.players.filter((p) => !p.folded) : []);
  const potTotal = () => (T && T.players ? T.players.reduce((s, p) => s + p.committed, 0) : 0);

  /** 다른 자리가 '공개한' 카드만 — AI·화면 모두 비공개 패는 보지 않는다 */
  function publicCardsOf(q) {
    if (!q || q.folded || !q.cards) return [];
    if (T && (T.revealAll || q.revealed)) return q.cards.filter(Boolean);
    const out = [];
    if (q.open != null && q.cards[q.open]) out.push(q.cards[q.open]);
    return out;
  }

  function ctxOf(p) {
    const others = T.players.filter((q) => q.id !== p.id && !q.folded);
    const oppCards = [];
    const oppKnown = [];
    const oppActs = [];
    const oppStats = [];
    for (const q of others) {
      const pub = publicCardsOf(q);
      for (const c of pub) oppCards.push({ id: c.id, month: c.month, type: c.type, gwang: c.type === 'gwang' });
      const k = pub.find((c) => c && c.id) || null;
      oppKnown.push(k ? { id: k.id, month: k.month, type: k.type } : null);
      for (const a of (q.roundActs || [])) oppActs.push(a);
      /* 성향 읽기용 — 액션 횟수만 넘긴다. 비공개 패·베팅 금액은 넘기지 않는다 */
      const h = q.hist || {};
      oppStats.push({
        acts: h.acts | 0, raises: h.raises | 0, calls: h.calls | 0, checks: h.checks | 0,
        folds: h.folds | 0, allins: h.allins | 0, big: h.big | 0,
      });
    }
    const mine = (p.cards || []).filter(Boolean);
    return {
      highestBet: T.highestBet, base: T.base, raises: T.raises, pot: potTotal(),
      liveOthers: others.length,
      gwangOut: oppCards.some((c) => c.gwang),
      mode: T.mode,
      round: T.round,
      oppCards,
      oppKnown,
      oppActs,
      oppStats,
      myCardCount: mine.length,
      myCardIds: mine.map((c) => c.id),
      oppStacks: others.map((q) => q.chips),
    };
  }

  function newPlayer(o) {
    return Object.assign({
      id: 'p', nick: '?', chips: 20000, cards: [], committed: 0, roundCommitted: 0,
      folded: false, allIn: false, acted: false, sel: null, ready: false,
      connected: true, revealed: false, winner: false, showHand: '', isBot: false, prof: null,
      open: null, pick: null, locked: false,
      sitOut: false, revN: 0, finalMode: false, final: null, profit: null,
      roundActs: [], hw: 0, hd: 0, hist: null, cardSkin: '',
    }, o);
  }

  function newTable(players, mode, base) {
    /* 기본 판돈(앤티)은 관리자 콘솔의 배율을 그대로 따른다 — 모든 탁에 즉시 적용 */
    const rawBase = Math.max(100, Math.round(Number(base) || 1000));
    const mult = Math.max(0.5, Math.min(3, Number(SYS.anteMult) || 1));
    const tableBase = mult === 1 ? rawBase : Math.max(100, Math.round((rawBase * mult) / 100) * 100);
    T = {
      mode, players, deck: [], dealer: -1, base: tableBase,
      highestBet: 0, raises: 0, round: 0, turnId: null, phase: 'idle',
      handNo: 0, revealAll: false, result: null, log: [], carry: false, carryNo: 0,
      concealWin: false, boss: null,
    };
    MY = { cards: [], handNo: -1, sel: null, open: null };
    statHandDone = -1;
  }

  /* ---------------------------------------------------------
     카드 렌더 헬퍼
     --------------------------------------------------------- */
  function syncCards(el, cards, size, ups, openIdx, skin) {
    if (!el) return;
    const sk = cardSkinClass(skin);
    const skCls = sk ? ' ' + sk : '';
    const ids = cards.map((c) => (c && c.id) || 'x').join(',');
    const key = ids + '|' + size + '|' + sk;
    if (el.dataset.key !== key) {
      el.dataset.key = key;
      el.innerHTML = cards.map((c, i) => {
        const up = !!(ups[i] && c);
        return `<div class="card ${size}${up ? ' up' : ''}${c && c.type === 'gwang' ? ' gw' : ''}${skCls}">
          <div class="card-inner">
            <div class="face front">${up ? C.faceHTML(c) : ''}</div>
            <div class="face back">${C.backHTML()}</div>
          </div></div>`;
      }).join('');
    }
    const kids = [...el.children];
    kids.forEach((node, i) => {
      const c = cards[i];
      const up = !!(ups[i] && c);
      const isUp = node.classList.contains('up');
      node.classList.toggle('opened', !!up && i === openIdx);
      if (up && !isUp) {
        node.querySelector('.face.front').innerHTML = C.faceHTML(c);
        node.classList.add('up');
        if (c.type === 'gwang') node.classList.add('gw');
      } else if (!up && isUp) {
        node.classList.remove('up');
        setTimeout(() => {
          if (!node.classList.contains('up')) node.querySelector('.face.front').innerHTML = '';
        }, 470);
      }
    });
  }

  /*
     화면에 보이는 카드 배열.
     - 쇼다운에서는 최종 조합 2장만, 한 장씩(p.revN) 공개
     - 다이한 사람의 패는 다른 사람에게 절대 보이지 않음
     - 쪼기 중인 내 카드는 다 깔 때까지 뒷면
  */
  function visibleCards(p) {
    if (!p) return [];
    /* 모두 다이(기권승)로 끝난 판 — 남은 승자 패도 뒷면 그대로 둔다 */
    if (T && T.concealWin) return p.cards.map(() => null);
    if (p.finalMode && p.final) {
      // 쇼다운: 최종 조합 2장만 — 까졌는지는 upMask로 따로 판단한다
      return [p.final[0], p.final[1]];
    }
    if (p.id === VIEW.myId) {
      const cards = p.cards.slice();
      if (JJ.on && JJ.idx >= 0 && JJ.idx < cards.length) cards[JJ.idx] = null;
      return cards;
    }
    if (p.folded) return p.cards.map(() => null);
    if (T && (T.revealAll || p.revealed)) return p.cards;
    return p.cards.map((c, i) => (p.open === i ? c : null));
  }

  /* 각 자리의 카드가 앞면인지 (쇼다운 한 장씩 공개) */
  function upMask(p) {
    if (p.finalMode && p.final) {
      // 쇼다운: 내 카드도 뒷면('섯')에서 시작해 한 장씩 뒤집힌다
      return [p.revN >= 1, p.revN >= 2];
    }
    return visibleCards(p).map((c) => !!c);
  }

  /* 방에 뿌리는 카드(공개된 것만) */
  function stateCardsOf(p) {
    if (T && T.concealWin) return p.cards.map(() => null);
    if (p.finalMode && p.final) {
      return [p.revN >= 1 ? p.final[0] : null, p.revN >= 2 ? p.final[1] : null];
    }
    if (T.revealAll || p.revealed) return p.cards;
    return p.cards.map((c, i) => (p.open === i && !p.folded ? c : null));
  }

  /* ---------------------------------------------------------
     게임 화면 렌더
     --------------------------------------------------------- */
  function seatPositions(n) {
    if (n <= 0) return [];
    const f = $('#felt');
    const narrow = !!f && f.clientWidth > 0 && f.clientWidth < 470;   // 휴대폰 세로
    const tall = narrow && !!f && f.clientHeight >= 520;               // 세로로 길게 잡은 판
    if (n === 1) return [{ x: 50, y: tall ? 12 : 14 }];
    if (narrow) {
      /* 휴대폰 — 자리가 늘면 두 줄로 나눠 겹치지 않게 (좌석 카드는 CSS .crowded 로 좁힌다) */
      if (n === 2) return [{ x: 26, y: tall ? 12 : 18 }, { x: 74, y: tall ? 12 : 18 }];
      /* v2.22.0 — 좌석 머리가 세 줄이 되어 조금 더 아래로 — 가운데 자리 카드와 겹치지 않게 */
      if (n === 3) return [{ x: 17, y: tall ? 20 : 28 }, { x: 50, y: 4 }, { x: 83, y: tall ? 20 : 28 }];
      if (n === 4) return [{ x: 26, y: 4 }, { x: 74, y: 4 }, { x: 19, y: 33 }, { x: 81, y: 33 }];
      return [{ x: 20, y: 3 }, { x: 50, y: 3 }, { x: 80, y: 3 }, { x: 30, y: 30 }, { x: 70, y: 30 }].slice(0, n);
    }
    if (n === 2) return [{ x: 20, y: 20 }, { x: 80, y: 20 }];
    if (n === 3) return [{ x: 13, y: 27 }, { x: 50, y: 9 }, { x: 87, y: 27 }];
    if (n === 4) return [{ x: 12, y: 27 }, { x: 34, y: 7 }, { x: 66, y: 7 }, { x: 88, y: 27 }];
    /* 5명(=관전자 화면) */
    return [{ x: 8, y: 27 }, { x: 28, y: 6 }, { x: 50, y: 4 }, { x: 72, y: 6 }, { x: 92, y: 27 }].slice(0, n);
  }

  let seatMap = new Map();

  /* a47 — 좌석 연승 불꽃 배지
     내 자리는 계정 전적(현재 연승), 남의 자리는 접속 표시(presence)에 실린 연승을 먼저 보고,
     없으면 방장이 방 상태에 실어 보낸 테이블 연승을 쓴다. 2연승부터 띄운다. */
  function streakOfSeat(p) {
    if (!p) return 0;
    if (p.id === VIEW.myId) return Math.max(0, Math.round(Number(statsOf().streak) || 0));
    if (!p.isBot) {
      const pr = Net.presenceOf ? Net.presenceOf(p.id) : null;
      if (pr && pr.online !== false && Number(pr.streak) > 0) return Math.round(Number(pr.streak));
      const nk = String(p.nick || '').trim().toLowerCase();
      const byNick = nk ? (presenceCache || []).find((x) => String(x.nick || '').trim().toLowerCase() === nk) : null;
      if (byNick && Number(byNick.streak) > 0) return Math.round(Number(byNick.streak));
    }
    return Math.max(0, Math.round(Number(p.streak) || 0));
  }
  /** 좌석·접속자 닉네임 옆 성향 태그 — 내 자리는 내 기록, 남은 접속 표시(presence)·순위 기록에서 */
  function tagOfSeat(p) {
    if (!p) return '';
    if (p.id === VIEW.myId) return myStyleTag();
    if (p.isBot) return '';
    const pr = Net.presenceOf ? Net.presenceOf(p.id) : null;
    if (pr && STYLE_TAGS.indexOf(String(pr.tag || '')) >= 0) return String(pr.tag);
    return liveTagOf({ nick: p.nick, tag: p.tag, accId: p.accId });
  }
  function liveTagOf(p) {
    if (!p) return '';
    if (STYLE_TAGS.indexOf(String(p.tag || '')) >= 0) return String(p.tag);
    const nk = String(p.nick || '').trim().toLowerCase();
    const pres = nk ? (presenceCache || []).find((x) => String(x.nick || '').trim().toLowerCase() === nk) : null;
    if (pres && STYLE_TAGS.indexOf(String(pres.tag || '')) >= 0) return String(pres.tag);
    const rec = (Net.boardList ? Net.boardList() : []).find((r) => r && r.nick && String(r.nick).trim().toLowerCase() === nk);
    return rec ? tagOfRecord(rec) : '';
  }
  function streakBadgeHTML(n, cls) {
    const v = Math.max(0, Math.round(Number(n) || 0));
    if (v < 2) return '';
    return `<span class="streak-badge${cls ? ' ' + cls : ''}" title="${v}연승 중" aria-label="${v}연승 중">🔥 ${v}연승</span>`;
  }

  function renderSeats() {
    const host = $('#seats');
    const opps = T.players.filter((p) => p.id !== VIEW.myId);
    const sig = opps.map((p) => p.id).join(',');
    if (host.dataset.sig !== sig) {
      host.dataset.sig = sig;
      host.innerHTML = opps.map((p) => `
        <div class="seat" data-id="${p.id}">
          <div class="seat-top">
            <div class="seat-av">${p.isBot ? (p.prof ? p.prof.face : '🤖') : '🙂'}</div>
            <div class="seat-id">
              <div class="nm"><b class="nm-name">${escapeHTML(p.nick)}</b><span class="seat-dealer" hidden>선</span></div>
              <div class="seat-tags"></div>
              <div class="seat-bot"><span class="ch">${fmt(p.chips)}쩐</span><i class="seat-ti" hidden></i></div>
            </div>
          </div>
          <span class="seat-grade" hidden></span>
          <div class="seat-cards"></div>
          <div class="seat-foot"><span class="hn"></span><span class="bet"></span></div>
          <div class="seat-timer"><i></i></div>
        </div>`).join('');
      seatMap.clear();
      [...host.children].forEach((el) => seatMap.set(el.dataset.id, el));
    }
    const pos = seatPositions(opps.length);
    host.classList.toggle('crowded', opps.length >= 4);
    host.classList.toggle('crowded5', opps.length >= 5);
    const feltH = $('#felt') ? $('#felt').clientHeight : 600;
    const short = feltH > 0 && feltH < 360;
    opps.forEach((p, i) => {
      const el = seatMap.get(p.id);
      if (!el) return;
      const pt = pos[i] || { x: 50, y: 20 };
      el.style.left = pt.x + '%';
      el.style.top = Math.max(1, pt.y - (short ? 15 : 0)) + '%';
      el.querySelector('.ch').textContent = fmt(p.chips) + '쩐';
      const ci = p.isBot ? null : cosOfNick(p.nick);
      /* v2.22.0 — 닉네임 줄 · 유형/배지 줄 · 칩/칭호 줄을 한 줄씩 또렷하게 나눈다
         (전에는 연승 배지가 좌석 위로 절대배치되어 이름·유형과 어긋났다) */
      const nmEl = el.querySelector('.nm');
      let nameEl = nmEl.querySelector('.nm-name');
      if (!nameEl) { nmEl.insertAdjacentHTML('afterbegin', '<b class="nm-name"></b>'); nameEl = nmEl.querySelector('.nm-name'); }
      const plateCls = ci && ci.plateCls ? ' ' + ci.plateCls : '';
      if (nameEl.textContent !== p.nick) nameEl.textContent = p.nick;
      if (nameEl.className !== 'nm-name' + plateCls) nameEl.className = 'nm-name' + plateCls;
      const sitOut = p.folded && p.sitOut;   // 재경기 관전(동점 무승부 제외자 포함)
      const st = sitOut ? '관전' : p.folded ? '다이' : p.allIn ? '올인' : '';
      const tagsEl = el.querySelector('.seat-tags');
      if (tagsEl) {
        const styleName = p.isBot && p.prof ? SD.styleNameOf(p.prof) : tagOfSeat(p);
        /* 칭호가 있으면 유형 다음에 칭호를, 연승은 칭호가 없을 때만 — 한 줄에 셋이 넘치지 않게 */
        const titleHTML = ci && ci.title
          ? `<i class="seat-ti ${ci.tiCls || ''}" title="${escapeHTML(ci.title)}">${escapeHTML(ci.title)}</i>` : '';
        const room = !titleHTML && !st;
        tagsEl.innerHTML = (p.isBot ? aiStyleTagHTML(styleName, 'sm') : styleTagHTML(styleName, 'sm'))
          + titleHTML
          + (room ? streakBadgeHTML(streakOfSeat(p), 'sm') : '')
          + (room ? adminBadgeHTML(!p.isBot && (!!p.isAdmin || adminOfNick(p.nick)), 'sm') : '')
          + `<span class="seat-badge${!p.folded && p.allIn ? ' allin' : ''}${sitOut ? ' sitout' : ''}"${st ? '' : ' hidden'}>${st}</span>`;
      }
      /* v2.16.0 — 좌석 칭호는 유형 줄에 함께 — 아래 줄은 쩐만 두어 모든 좌석이 같은 높이로 맞는다 */
      const tiEl = el.querySelector('.seat-bot .seat-ti');
      if (tiEl) { tiEl.textContent = ''; tiEl.className = 'seat-ti'; tiEl.hidden = true; }
      const avEl = el.querySelector('.seat-av');
      if (avEl) {
        if (p.isBot) {
          avEl.textContent = (p.prof && p.prof.face) || '🤖';
          avEl.className = 'seat-av';
        } else {
          avEl.textContent = ci.emoji;
          avEl.className = 'seat-av ' + ci.frameCls;
        }
      }
      /* 희귀 등급(보스·은둔 고수) 배지 */
      const gEl = el.querySelector('.seat-grade');
      if (gEl) {
        const gName = p.isBot && p.prof ? SD.gradeNameOf(p.prof) : '';
        gEl.textContent = gName;
        gEl.hidden = !gName;
        gEl.className = 'seat-grade' + (gName && p.prof.grade ? ' ' + p.prof.grade : '');
      }
      /* 프로필 툴팁 — 성향과 난이도 */
      if (p.isBot && p.prof) el.title = `${p.nick} · ${aiTag(p.prof)} · ${fmt(p.chips)}쩐`;
      else el.title = p.nick;
      const dEl = el.querySelector('.seat-dealer');
      if (dEl) dEl.hidden = !(T.dealer >= 0 && T.players.indexOf(p) === firstPlayerIdx());
      const vc = visibleCards(p);
      const ups = upMask(p);
      const narrow = $('#felt') && $('#felt').clientWidth > 0 && $('#felt').clientWidth < 470;
      const sz = p.cards.length >= 3 ? 'xs' : (narrow ? 'xs' : short ? 'sm' : 'md');
      syncCards(el.querySelector('.seat-cards'), vc, sz, ups, p.finalMode ? -1 : p.open, cardSkinOfPlayer(p));
      const badgeEl = el.querySelector('.seat-badge');
      if (badgeEl) {
        badgeEl.textContent = st;
        badgeEl.hidden = !st;
        badgeEl.classList.toggle('allin', !p.folded && p.allIn);
        badgeEl.classList.toggle('sitout', !!sitOut);
      }
      el.querySelector('.hn').textContent = p.showHand || '';
      const showBet = p.roundCommitted > 0 && !p.folded && T.phase === 'betting';
      el.querySelector('.bet').textContent = showBet ? '+' + fmt(p.roundCommitted) : '';
      el.classList.toggle('turn', T.phase === 'betting' && T.turnId === p.id);
      el.classList.toggle('boss', !!(p.isBot && p.prof && p.prof.grade === 'boss'));
      el.classList.toggle('hermit', !!(p.isBot && p.prof && p.prof.grade === 'hermit'));
      el.classList.toggle('folded', p.folded);
      el.classList.toggle('winner', !!p.winner);
      el.classList.toggle('openmark', p.open != null && !p.folded && !p.finalMode);
      el.querySelector('.seat-timer i').style.width = (TIMER.id === p.id ? timerPct() : 100) + '%';
    });
  }

  function timerPct() {
    /* a211 — 남은 시간이 0이 되면 TIMER.ms 가 0이 되는데, 그걸 "시간 없음"으로 보고
       100%를 돌려주면 마지막 순간에 바가 꽉 차 버렸다. 총 시간(TIMER.total)로 계산한다. */
    if (!TIMER.kind) return 100;
    const total = Number(TIMER.total) || 0;
    if (!total) return 100;
    const left = Math.max(0, TIMER.ms - (performance.now() - TIMER.at));
    return clamp((left / total) * 100, 0, 100);
  }
  function timerLeftSec() {
    if (!TIMER.kind || !TIMER.ms) return 0;
    return Math.max(0, TIMER.ms - (performance.now() - TIMER.at)) / 1000;
  }

  function renderMe() {
    const me = myPlayer();
    if (!me) {
      /* 관전자 — 내 자리가 없다. 테이블만 지켜본다 */
      if (T && isSpec()) {
        applySpecUi();
        const nm = $('#meNick');
        if (nm) nm.textContent = '👀 관전 중';
      }
      return;
    }
    clearSpecUi();
    const iAmFirst = T.dealer >= 0 && T.players.indexOf(me) === firstPlayerIdx();
    const ci = cosOfNick(me.nick);
    $('#meNick').innerHTML = `<span class="me-nick${ci.plateCls ? ' ' + ci.plateCls : ''}">${escapeHTML(me.nick)}</span>`
      + styleTagHTML(myStyleTag(), 'sm')
      + streakBadgeHTML(streakOfSeat(me))
      + adminBadgeHTML(!!me.isAdmin || adminActive(), 'sm')
      + (ci.title ? `<i class="me-ti ${ci.tiCls}">${escapeHTML(ci.title)}</i>` : '')
      + (iAmFirst ? '<span class="seat-dealer me-dealer">선</span>' : '')
      + (VIEW.role === 'host' ? '<span class="me-role">방장</span>' : '');
    const myAv = $('#meAv');
    if (myAv) {
      myAv.textContent = ci.emoji;
      myAv.className = 'me-av ' + ci.frameCls;
    }
    $('#meChips').textContent = fmt(me.chips) + '쩐';
    $('#gMyChips').textContent = fmt(me.chips);
    const bet = me.allIn
      ? '올인 · ' + (me.roundCommitted > 0 ? `이번 라운드 +${fmt(me.roundCommitted)}` : `누적 ${fmt(me.committed)}`)
      : (me.roundCommitted > 0 ? `이번 라운드 +${fmt(me.roundCommitted)}` : (me.committed > 0 ? `누적 ${fmt(me.committed)}` : ''));
    $('#meBet').textContent = bet;
    const cards = visibleCards(me);
    const ups = upMask(me);
    syncCards($('#meCards'), cards, 'lg', ups, me.finalMode ? -1 : me.open, myCardSkin());

    // 내 패 이름
    const sealed = cards.some((c) => !c);
    const h = sealed ? null : SD.handFor(me);
    if (T.concealWin) {
      $('#meHandName').innerHTML = '<span class="dim">모두 다이 — 패는 공개하지 않습니다</span>';
    } else if (me.finalMode && !me.showHand) {
      $('#meHandName').innerHTML = '<span class="dim">쇼다운 · 패를 뒤집는 중…</span>';
    } else if (!me.cards.length) {
      $('#meHandName').innerHTML = me.folded
        ? '<span class="dim">다이 — 남은 승부를 지켜봅니다</span>'
        : '<span class="dim">패를 기다리는 중…</span>';
    } else if (me.cards.length === 1 && me.cards[0]) {
      const c0 = me.cards[0];
      $('#meHandName').innerHTML = `<b>${c0.month}월 ${c0.type === 'gwang' ? '광' : c0.type === 'tti' ? '띠' : '열끗'}</b> <span class="dim">· 한 장 더 받습니다</span>`;
    } else if (sealed || !h) {
      $('#meHandName').innerHTML = `<span class="dim">${me.cards.length}장 · 확인 중</span>`;
    } else {
      const extra = h.flag === 'gusa' ? ' <span class="dim">· 판 뒤집기</span>' : '';
      $('#meHandName').innerHTML = `<b>${h.name}</b> <span class="dim">· ${h.sub}</span>${extra}`;
    }

    // 3장 조합
    const row = $('#comboRow');
    row.innerHTML = '';
    if (T.mode === 3 && me.cards.length === 3 && me.cards.every(Boolean) && !JJ.on && !me.finalMode) {
      const opts = SD.comboOptions(me.cards);
      const auto = SD.autoExclude(me.cards);
      const cur = me.sel == null ? auto : me.sel;
      row.innerHTML = opts.map((o) => `
        <button type="button" class="combo-chip ${o.ex === cur ? 'on' : ''}" data-ex="${o.ex}">
          ${o.ex === auto ? '<span class="star">★</span>' : ''}${o.hand.name}
        </button>`).join('');
    }

    const zone = $('#meZone');
    /* a43 — 내가 고른 배경을 방 안 내 자리에도 은은하게 */
    setBackdrop(zone, ci.bd);
    zone.classList.toggle('turn', T.phase === 'betting' && T.turnId === me.id);
    zone.classList.toggle('folded', me.folded);
    zone.classList.toggle('winner', !!me.winner);
  }

  function potChipsHTML(total) {
    const unit = Math.max(1, T.base);
    const n = clamp(Math.round(total / Math.max(1, unit)), 0, 12);
    let s = '';
    for (let i = 0; i < n; i++) s += `<i class="${i % 3 === 0 ? 'red' : ''}"></i>`;
    return s;
  }

  /* ---- 판돈 단계 — 큰 판(빨간) / 매우 큰 판(파란) / 초특급(손익 1·2위 올인) ---- */
  const FIRE_LABEL = ['', '큰 판', '매우 큰 판', '초특급'];
  function potRatio() {
    if (!T) return 0;
    return potTotal() / Math.max(1, (T.base || 1000) * Math.max(2, T.players.length));
  }
  function fireLevel() {
    if (!T) return 0;
    const r = potRatio();
    if (r >= 3.0) return 2;
    if (r >= 1.5) return 1;
    return 0;
  }
  let lastFireLvl = 0;

  function renderCenter() {
    const total = potTotal();
    $('#potValue').textContent = fmt(total);
    $('#potChips').innerHTML = potChipsHTML(total);
    const megaOn = !!(T.mega && T.mega.handNo === T.handNo);
    const lvl = megaOn ? 3 : fireLevel();
    const pot = $('#potBox');
    if (pot) {
      pot.classList.toggle('fire1', lvl === 1);
      pot.classList.toggle('fire2', lvl === 2);
      pot.classList.toggle('fire3', lvl === 3);
      pot.classList.toggle('bigpot', lvl >= 1);
      pot.classList.toggle('bluepot', lvl === 2);
      pot.classList.toggle('megapot', lvl === 3);
    }
    const st = $('#potStage');
    if (st) {
      st.textContent = lvl === 3 ? '초특급 · 최강 혈전' : (FIRE_LABEL[lvl] || '');
      st.className = 'pot-stage' + (lvl ? ' on l' + lvl : '');
    }
    if (lvl > lastFireLvl && screen === 'scGame') {
      /* 판이 커지는 순간 — 단계마다 다른 불꽃 점화음 (역대급은 올인 연출이 직접 울린다) */
      if (!(lvl === 3 && megaOn)) sfx.bigPot(lvl);
      const f = $('#felt');
      if (f) {
        f.classList.remove('heat1', 'heat2', 'heat3');
        void f.offsetWidth;
        f.classList.add('heat' + lvl);
        setTimeout(() => f.classList.remove('heat' + lvl), 900);
      }
    }
    if (lvl > lastFireLvl && lvl < 3) bigBannerSafe(FIRE_LABEL[lvl] + '!', '판돈 ' + fmt(total) + '쩐');
    lastFireLvl = lvl;
    const map = {
      idle: '준비', deal: '패 나누는 중', check: '패 확인', open: '공개 카드 선택',
      betting: `${T.round}라운드 베팅`, combo: '조합 선택', jjogi: '쪼기', showdown: '패 공개', result: '결과',
    };
    let txt = map[T.phase] || '준비';
    if (T.carry) txt = '재경기 · ' + txt;
    else if (T.phase === 'betting') txt += ` · 기준 ${fmt(T.base)}쩐`;
    $('#roundPill').textContent = txt;
    $('#roundPill').classList.toggle('live', T.phase === 'betting');
    $('#roundPill').classList.toggle('hot', T.phase === 'showdown' || (lvl >= 2 && T.phase !== 'result'));
    $('#potBox').classList.toggle('hotpot', T.phase === 'showdown');
    $('#gHand').textContent = T.handNo ? T.handNo + '판' : '';
    $('#gMode').textContent = T.mode + '장';
    $('#gStake').textContent = '기준 ' + fmt(T.base) + '쩐';
  }

  function bigBannerSafe(title, sub) {
    if (T && T.phase !== 'result') bigBanner(title, sub);
  }

  function renderActions() {
    const box = $('#acts');
    const hint = $('#actHint');
    box.innerHTML = '';
    if (!T) return;
    const me = myPlayer();
    const myTurn = !!me && T.phase === 'betting' && T.turnId === me.id && !me.folded && !me.allIn && me.chips > 0;
    if (!me && isSpec()) {
      const meter = $('#turnMeter');
      if (meter) meter.hidden = true;
      hint.textContent = T.phase === 'result' ? '관전 중 — 정산이 끝나면 다음 판이 시작됩니다'
        : '관전 중 — 베팅에 참여하지 않습니다';
      return;
    }
    const meter = $('#turnMeter');
    const isActor = T.turnId && (T.phase === 'betting');
    meter.hidden = !isActor;
    /* 턴이 끝나면 가득·기본 색으로 되돌려 둔다 — 다음 턴은 100%에서 줄어든다 */
    if (!isActor) {
      meter.classList.remove('hot');
      const fill = $('#turnFill');
      if (fill) fill.style.width = '100%';
    }
    if (isActor) {
      const fill = $('#turnFill');
      if (fill) {
        /* 새 차례는 100%에서 바로 시작 — 이전 턴의 짧은 막대에서 늘어나는 애니메이션이 보이지 않게 */
        fill.style.transition = 'none';
        fill.style.width = timerPct().toFixed(2) + '%';
        requestAnimationFrame(() => { try { fill.style.transition = ''; } catch (e) { /* ignore */ } });
      }
      $('#turnNum').textContent = Math.ceil(timerLeftSec()) || 0;
      meter.classList.toggle('hot', timerPct() <= 25);
    }
    if (!myTurn) {
      if (T.phase === 'betting' && T.turnId) {
        const cur = byId(T.turnId);
        hint.innerHTML = cur ? `<span class="thinking">${escapeHTML(cur.nick)}</span> 베팅 중…` : '진행 중…';
      } else if (T.phase === 'check') hint.textContent = '패를 확인하세요…';
      else if (T.phase === 'jjogi') hint.textContent = '카드를 쪼는 중…';
      else if (T.phase === 'deal') hint.textContent = '패를 나누는 중…';
      else if (T.phase === 'showdown') hint.textContent = '패를 까는 중…';
      else if (T.phase === 'result') hint.textContent = '';
      else if (me && me.allIn && !me.folded) hint.textContent = '올인 — 추가 베팅이 와도 쇼다운까지 그대로 겨웁니다';
      else if (me && me.folded) hint.textContent = '다이했습니다 — 남은 승부를 지켜보세요';
      else hint.textContent = '';
      return;
    }
    const legal = SD.legalActions(me, ctxOf(me));
    const order = ['check', 'call', 'bing', 'ddadang', 'half', 'max', 'allin', 'die'];
    for (const k of order) {
      const a = legal[k];
      if (!a) continue;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn-act ' + k + (k === 'call' && a.cost > 0 ? ' hot' : '');
      btn.disabled = !a.enabled;
      const [label] = SD.ACTION_LABELS[k];
      const sub = (k !== 'check' && k !== 'die' && a.cost > 0) ? '+' + fmt(a.cost) : '';
      btn.innerHTML = `${label}${sub ? `<small>${sub}</small>` : ''}`;
      if (a.reason) btn.title = a.reason;
      btn.onclick = () => localAct(k);
      box.appendChild(btn);
    }
    hint.textContent = '';
  }

  function renderLog() {
    const el = $('#logList');
    if (!el || !T) return;
    const rows = T.log.slice(-40);
    el.innerHTML = rows.map((r) => {
      if (r.sys) return `<div class="logrow sys">${escapeHTML(r.sys)}</div>`;
      return `<div class="logrow ${r.cls || ''}">
        <span class="who">${escapeHTML(r.who)}</span>
        <span class="what">${escapeHTML(r.what)}</span>
        ${r.amt ? `<span class="amt">${escapeHTML(r.amt)}</span>` : ''}
      </div>`;
    }).join('');
    el.scrollTop = el.scrollHeight;
  }

  /* ---- 누적 손익 계산 (순위표·연출 공통 기준) ---- */
  function profitOf(p) {
    if (!p) return 0;
    if (VIEW.role === 'guest' && p.profit != null) return p.profit;
    const base = (T && T._session && T._session[p.id] != null) ? T._session[p.id] : p.chips - (p.profit || 0);
    return p.chips - base;
  }

  /* ---- 승리 순위 — 승수 ↓ → 승률 ↓ → 딴 돈 ↓ ---- */
  function winRankRows() {
    return T.players.map((p) => {
      const w = Math.max(0, p.hw | 0);
      const h = Math.max(0, p.hd | 0);
      return { p, w, h, rate: h ? w / h : 0, d: profitOf(p) };
    }).sort((a, b) => b.w - a.w || b.rate - a.rate || b.d - a.d
      || String(a.p.nick).localeCompare(String(b.p.nick)));
  }

  function renderRank() {
    const el = $('#rankList');
    if (!el || !T) return;
    const rows = winRankRows();
    const sig = rows.map((r) => r.p.id + ':' + r.w + ':' + r.h + ':' + r.d).join(',') + '|' + VIEW.myId;
    if (el.dataset.sig === sig) return;
    el.dataset.sig = sig;
    el.innerHTML = rows.map((r, i) => {
      const me = r.p.id === VIEW.myId;
      const cls = r.d > 0 ? 'plus' : r.d < 0 ? 'minus' : 'even';
      const pct = r.h ? Math.round(r.rate * 100) : 0;
      return `<div class="rp-row ${cls}${me ? ' me' : ''}">
        <span class="rp-rk r${i + 1}">${i + 1}</span>
        <span class="rp-nm">${escapeHTML(r.p.nick)}${me ? ' <i>나</i>' : ''}</span>
        <span class="rp-d">${r.d > 0 ? '+' : ''}${fmt(r.d)}</span>
        <span class="rp-wins"><b>${fmt(r.w)}승</b><em>(${fmt(r.h)}판 · ${pct}%)</em></span>
      </div>`;
    }).join('');
  }

  /* ---- 보스전 단두대 진행 바 — 입장금에서 2배까지 얼마나 왔는지 ---- */
  function renderBossBar() {
    const el = $('#bossBar');
    if (!el) return;
    const on = !!(T && T.boss);
    el.hidden = !on;
    if (!on) return;
    /* a211 — 바는 '보스 자금이 얼마나 남았나'를 보여 준다. 0이 되면 파산 = 클리어 */
    const boss = bossOpponent();
    const bossStart = Math.max(1, (T.boss.bossChips | 0) || bossChipsOf(bossStage(T.boss.stage)));
    const left = boss ? Math.max(0, Math.round(Number(boss.chips) || 0)) : bossStart;
    const pct = clamp(((bossStart - left) / bossStart) * 100, 0, 100);
    const nm = $('#bbName');
    if (nm) nm.textContent = T.boss.name;
    const fill = $('#bbFill');
    if (fill) fill.style.width = Math.max(2, Math.round(pct)) + '%';
    const val = $('#bbVal');
    if (val) val.textContent = `${fmt(left)} / ${fmt(bossStart)}쩐`;
    el.classList.toggle('dead', left <= 0);
  }

  /* 세로 화면 — 판은 화면에 꼭 차게, 정보는 아래로 스크롤. 단계가 바뀌면 판이 보이도록 위로 올린다 */
  function scrollBoardTop() {
    const sc = $('.gmain');
    if (sc && sc.scrollTop > 0) {
      try { sc.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) { sc.scrollTop = 0; }
    }
  }

  function renderGame() {
    if (!T) return;
    applyTableSkin();
    renderCenter();
    renderSeats();
    renderMe();
    renderActions();
    renderRank();
    renderHandPanel();
    renderChoice();
    renderJjogi();
    renderHud();
    renderBossBar();
    renderReserve();
    $('#gRoom').textContent = VIEW.room ? VIEW.room.name : (VIEW.role === 'solo' ? '연습모드' : '섯다');
    const gs = $('#gSpec');
    if (gs) {
      const n = ROOM.specs.length;
      gs.hidden = !n;
      gs.textContent = `👀 ${n}/${SPEC_MAX}`;
      gs.title = `관전자 ${n}명 / 최대 ${SPEC_MAX}명`;
    }
    const gh = $('#gHost');
    if (gh) gh.hidden = !isHost();
    const gi = $('#gInvite');
    if (gi) gi.hidden = !inRoomNow();
    placeChatDock();
    $('#gSound').textContent = W.muted ? '🔇' : '🔊';
    setNetPill($('#gNet'), Net.status);
    renderQueueBar();
    const me = myPlayer();
    if (me) updateWallet(me.chips);
  }

  /* ---- AI 대전 HUD — 내보낸 AI 수 · 레이팅 ---- */
  /** 탁 참가자(나 포함)의 평균 보유 쩐 — 판돈에 들어간 몫까지 포함해 판중에도 흔들리지 않게 한다 */
  function tableAvgChips() {
    if (!T || !T.players || !T.players.length) return SD.RATING_BASE_CHIPS;
    const sum = T.players.reduce((s, p) => s + Math.max(0, p.chips || 0) + Math.max(0, p.committed || 0), 0);
    return sum / T.players.length;
  }

  function currentRating() {
    return SD.ratingOf(tableAvgChips(), W.aiSent | 0);
  }

  /** 지금 레이팅 대역에 맞춰 탁의 AI 실력을 다시 맞춘다 — 판 시작·새 AI 입장 때 부른다 */
  function applyAiDifficulty(rating) {
    if (!T) return null;
    /* 관리자 콘솔에서 난이도를 지정했으면 레이팅 대신 그 대역으로 맞춘다 */
    const FORCE = { easy: 900, normal: 1100, hard: 1500, pro: 2200 };
    const forced = SYS.aiLevel && SYS.aiLevel !== 'auto' ? FORCE[SYS.aiLevel] : null;
    const r = Number.isFinite(forced) ? forced : (Number.isFinite(rating) ? rating : currentRating());
    const bots = T.players.filter((p) => p.isBot);
    const n = Math.max(1, bots.length);
    bots.forEach((b, i) => {
      const t = i / Math.max(1, n - 1);   /* 같은 탁에서도 첫 AI가 약하고 마지막이 세다 */
      b.prof = SD.aiForRating(b.prof, r, t);
    });
    T.aiBand = SD.bandForRating(r);
    T.aiRating = Math.round(r);
    W.aiRating = T.aiRating;
    return T.aiBand;
  }

  /** 연습 시작 전 예상 레이팅 — startSolo와 같은 명단·초기화 규칙으로 계산한다 */
  function projectedRating() {
    const saved = (Array.isArray(W.aiRoster) ? W.aiRoster : []).filter((r) => r && r.prof && r.prof.name);
    const kept = rosterEntries(W.aiCount);
    const aiMin = kept.length ? Math.min(...kept.map((r) => r.chips)) : 0;
    const lastPlace = !saved.length || !kept.length || W.chips <= 0 || W.chips <= aiMin;
    const use = lastPlace ? freshRoster(W.aiCount, W.chips) : kept;
    const sum = use.reduce((s, r) => s + Math.max(1000, r.chips), W.chips);
    const avg = sum / (use.length + 1);
    return { rating: Math.round(SD.ratingOf(avg, lastPlace ? 0 : (W.aiSent | 0))), reset: !!lastPlace };
  }

  function renderHud() {
    const el = $('#aiHud');
    if (!el) return;
    const on = VIEW.role === 'solo' && !!T;
    el.hidden = !on;
    if (!on) return;
    const avg = tableAvgChips();
    const rating = currentRating();
    if (!T.boss) W.aiRating = rating;
    const band = (T && T.aiBand) || SD.bandForRating(rating);
    $('#ahSent').textContent = fmt(W.aiSent | 0) + '명';
    $('#ahRating').textContent = fmt(rating);
    $('#ahAvg').textContent = fmt(avg);
    const df = $('#ahDiff');
    if (df) df.textContent = T && T.boss ? '보스' : band.name;
    el.title = (T && T.boss)
      ? `보스전 · ${T.boss.name} — 실력 1.00(보스) · 보스 자금 ${fmt((T.boss.bossChips | 0) || bossChipsOf(bossStage(T.boss.stage)))}쩐을 전부 잃게 만들면(파산) 클리어`
      : `레이팅 ${fmt(rating)} → AI 난이도 ${band.name} (실력 ${band.skill[0].toFixed(2)}~${band.skill[1].toFixed(2)}) · 레이팅 = 기본 1,000 + 평균 쩐(기준 20,000의 2배마다 +300) + 내보낸 AI 1명당 +150 · 지금 평균 ${fmt(avg)}쩐`;
    scheduleHudPlace();
  }

  let hudRaf = 0;
  function scheduleHudPlace() {
    if (hudRaf) return;
    hudRaf = requestAnimationFrame(() => { hudRaf = 0; placeHud(); });
  }

  /* HUD 위치 — 좌석·내 자리·중앙 판돈과 겹치지 않는 빈 모서리를 골라 놓는다 */
  let hudPlaceKey = '';
  function placeHud() {
    const el = $('#aiHud');
    const felt = $('#felt');
    if (!el || !felt || el.hidden) return;
    const fr = felt.getBoundingClientRect();
    if (fr.width < 10 || fr.height < 10) return;
    const key = [Math.round(fr.width), Math.round(fr.height), el.offsetWidth, el.offsetHeight,
      T ? T.players.length : 0, Math.round(innerWidth), Math.round(innerHeight)].join('|');
    if (key === hudPlaceKey) return;
    hudPlaceKey = key;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const blockers = [];
    const push = (node) => {
      if (!node) return;
      const b = node.getBoundingClientRect();
      if (b.width > 0 && b.height > 0) blockers.push(b);
    };
    push($('#meZone'));
    push($('#roundPill'));
    push($('#potBox'));
    [...document.querySelectorAll('#seats .seat')].forEach(push);
    const gap = 8;
    const maxX = fr.width - w - gap;
    const maxY = fr.height - h - gap;
    if (maxX < gap || maxY < gap) return;
    const overlapAt = (x, y) => {
      const l = fr.left + x, t = fr.top + y, r = l + w, b = t + h;
      let ov = 0;
      for (const q of blockers) {
        const ix = Math.min(r, q.right) - Math.max(l, q.left);
        const iy = Math.min(b, q.bottom) - Math.max(t, q.top);
        if (ix > 0 && iy > 0) ov += ix * iy;
      }
      return ov;
    };
    /* ① 16px 격자로 빈 자리를 찾는다 (위쪽 → 왼쪽 우선) */
    let best = null;
    for (let y = gap; y <= maxY; y += 16) {
      for (let x = gap; x <= maxX; x += 16) {
        if (overlapAt(x, y) === 0) { best = { x, y }; break; }
      }
      if (best) break;
    }
    /* ② 빈 자리가 없으면 가장 덜 가리는 자리 */
    if (!best) {
      let bestOv = Infinity;
      for (let y = gap; y <= maxY; y += 8) {
        for (let x = gap; x <= maxX; x += 8) {
          const ov = overlapAt(x, y);
          if (ov < bestOv - 0.5) { bestOv = ov; best = { x, y }; }
        }
      }
    }
    if (!best) return;
    el.style.left = Math.round(best.x) + 'px';
    el.style.top = Math.round(best.y) + 'px';
    el.style.right = 'auto';
    el.style.bottom = 'auto';
  }

  function updateWallet(chips) {
    if (typeof chips !== 'number') return;
    /* 보스전은 입장료만 탁에 올려 두고, 탁 밖에 남긴 쩐(T.boss.outside)은 그대로 더해 보여준다 */
    const outside = T && T.boss ? Math.max(0, Math.round(Number(T.boss.outside) || 0)) : 0;
    const next = Math.max(0, Math.round(chips)) + outside;
    if (next !== W.chips) {
      W.chips = next;
      saveWallet();
    }
  }

  /* =========================================================
     내 전적 통계 — localStorage(W.stats)에 영구 저장
     ---------------------------------------------------------
     홈·게임 상단의 '전적' 버튼으로 언제든 연다.
     기록 시점: 판이 끝나 정산된 직후(finishHand / 게스트 결과 수신)
     ========================================================= */
  const STAT_GROUPS = [
    { key: 'gwang', title: '광땡', rows: ['38광땡', '18광땡', '13광땡'] },
    { key: 'ttaeng', title: '땡', rows: ['장땡', '9땡', '8땡', '7땡', '6땡', '5땡', '4땡', '3땡', '2땡', '1땡'] },
    { key: 'mid', title: '특수 족보', rows: ['알리', '독사', '구삥', '장삥', '장사', '세륙'] },
    { key: 'kkut', title: '끗', rows: ['갑오', '8끗', '7끗', '6끗', '5끗', '4끗', '3끗', '2끗', '1끗', '망통'] },
  ];
  const SPECIAL_NAMES = ['땡잡이', '암행어사', '구사', '멍텅구리 구사'];
  const statsOf = () => (W.stats || (W.stats = emptyStats()));

  /* 특수패 적중 대기 — 전원 공개 뒤 판정되므로 판이 끝날 때 한꺼번에 기록한다 */
  const SP_PEND = { jabi: 0, amhaeng: 0, gusa: 0, gusaMeong: false };
  function clearSpecialPending() { SP_PEND.jabi = 0; SP_PEND.amhaeng = 0; SP_PEND.gusa = 0; SP_PEND.gusaMeong = false; }
  function noteSpecialHit(type, meong) {
    if (type === 'ttaengjabi') SP_PEND.jabi++;
    else if (type === 'amhaeng') SP_PEND.amhaeng++;
    else if (type === 'gusa') { SP_PEND.gusa++; if (meong) SP_PEND.gusaMeong = true; }
  }

  /* 족보 묶음 — 연속 승리 업적이 보는 단위(광땡 · 땡 · 알리) */
  function handGroupOf(name) {
    const n = String(name || '').trim();
    if (!n) return '';
    if (n === '38광땡' || n === '18광땡' || n === '13광땡') return 'gwang';
    if (n === '알리') return 'ali';
    if (/^(장|[1-9])땡$/.test(n)) return 'ttaeng';
    return '';
  }

  /** 족보별 집계에 넣을 이름 — 특수패(땡잡이·암행어사·구사)는 특수패 칸에서 따로 센다 */
  function statHandKey(name) {
    const n = String(name || '').trim();
    if (!n || SPECIAL_NAMES.includes(n)) return '';
    return n;
  }

  /** a210 — 떠 있는 말풍선들의 자리를 다시 계산(안내 상자가 닫힌 뒤 등) */
  function reflowEmotes() {
    const layer = $('#emoteLayer');
    if (!layer) return;
    [...layer.querySelectorAll('.em-bubble')].forEach((el) => {
      if (el.__place) { try { el.__place(); } catch (e) { /* ignore */ } }
    });
  }

  /* ---------------------------------------------------------
     연승 판정 — a211
     그 판에서 순수익(들어온 쩐 − 나간 쩐)이 가장 큰 단 한 명만 연승 +1.
     돈을 조금 땄어도 1위가 아니면(2위 이하) · 패자 · 다이 전원은 연승 0으로 리셋.
     완전 동률 1위(쩐이 똑같이 늘어난 공동 1위)는 무승부로 보아 아무도 +1을 받지 않고
     그 동률자들의 연승은 그대로 둔다(무승부는 연승을 끊지 않는다).
     --------------------------------------------------------- */
  /** 그 판 참가자별 순수익 — 시작 쩐 → 지금 쩐. 볼 수 없을 때만 획득 금액으로 대신한다 */
  function handProfitMap(res) {
    const out = {};
    if (res && res.deltas && typeof res.deltas === 'object') {
      for (const k of Object.keys(res.deltas)) out[k] = Math.round(Number(res.deltas[k]) || 0);
      return out;
    }
    const starts = (res && res.startChips && typeof res.startChips === 'object') ? res.startChips : {};
    if (T && Array.isArray(T.players) && T.players.length) {
      T.players.forEach((p) => {
        if (!p || !Object.prototype.hasOwnProperty.call(starts, p.id)) return;
        const s0 = Number(starts[p.id]);
        if (!Number.isFinite(s0) || !Number.isFinite(Number(p.chips))) return;
        out[p.id] = Math.round(Number(p.chips) - s0);
      });
      if (Object.keys(out).length) return out;
    }
    /* 폴백 — 쩐을 볼 수 없을 때는 받은 금액(winInfo)만으로 순위를 매긴다 */
    ((res && res.winInfo) || []).forEach((w) => {
      if (!w || !w.pid) return;
      const amt = Math.round(Number(w.amt) || 0);
      if (amt > 0) out[w.pid] = (out[w.pid] || 0) + amt;
    });
    return out;
  }

  /** 연승을 받을 단 한 명 — { top, tops, tied, best, map }. top 은 동률이면 null */
  function streakTopOf(res) {
    const map = handProfitMap(res);
    const ids = Object.keys(map);
    let best = 0;
    ids.forEach((id) => { if (map[id] > best) best = map[id]; });
    const tops = best > 0 ? ids.filter((id) => map[id] === best) : [];
    return { top: tops.length === 1 ? tops[0] : null, tops, tied: tops.length > 1, best, map };
  }

  /**
   * 한 판 기록 — res: 정산 결과 · ctx: { start, chips, mode, boss, handNo }
   *  · 승/패/기권승·연승, 누적 손익, 최대 수익/손실, 최대 판돈, 족보별 승리, 특수패 적중
   * 2장·3장·보스전·재경기·기권승·올인·나가기 예약 등 모든 종료 경로가
   * finishHand / 게스트 결과 수신을 거쳐 이 함수로 들어온다.
   */
  let statHandDone = -1;
  function recordHandStats(res, ctx) {
    if (!res || res.voidHand) return false;
    const start = Number(ctx && ctx.start);
    const end = Number(ctx && ctx.chips);
    if (!Number.isFinite(start) || !Number.isFinite(end)) return false;
    /* 그 판에 참여하지 않은 사람(관전·중도 입장)의 판을 내 전적에 넣지 않는다 */
    const ids = res.startChips && typeof res.startChips === 'object' ? Object.keys(res.startChips) : null;
    if (ids && ids.length && ids.indexOf(VIEW.myId) < 0) return false;
    /* 같은 판을 두 번 세지 않는다 */
    const hno = ctx && Number.isFinite(Number(ctx.handNo)) ? Number(ctx.handNo) : null;
    if (hno != null && statHandDone === hno) return false;

    const st = statsOf();
    const delta = Math.round(end - start);
    const myWin = (res.winInfo || []).find((w) => w.pid === VIEW.myId && (w.amt || 0) > 0) || null;
    const tied = !!(myWin && myWin.tied);
    const foldWin = !!(myWin && (res.byFold || res.conceal));

    st.played += 1;
    st.profit += delta;
    if (delta > st.maxWin) st.maxWin = delta;
    if (delta < st.maxLoss) st.maxLoss = delta;
    const pot = Math.round(Number(res.pot) || 0);
    if (pot > st.maxPot) st.maxPot = pot;
    if (ctx && ctx.boss) {
      st.boss.played += 1;
      if (myWin && !tied) st.boss.wins += 1;
    }

    if (myWin && tied) {
      st.draws += 1;
    } else if (myWin) {
      st.wins += 1;
      if (foldWin) st.byFoldWins += 1;
      const key = statHandKey(myWin.hand);
      if (key) st.byName[key] = (st.byName[key] || 0) + 1;
    } else {
      st.losses += 1;
    }
    /* a211 — 연승은 그 판 순이익 1위 단 한 명만. 2위 이하·패자·다이는 0으로 리셋,
       완전 동률 1위는 무승부로 보아 연승을 그대로 둔다 */
    const stTop = streakTopOf(res);
    const topTiedMine = stTop.tied && stTop.tops.indexOf(VIEW.myId) >= 0;
    if (stTop.top === VIEW.myId) {
      st.streak += 1;
      if (st.streak > st.bestStreak) st.bestStreak = st.streak;
    } else if (!topTiedMine) {
      st.streak = 0;
    }
    /* a47 — 현재 연승을 접속 표시(presence)에 실어 다른 화면의 좌석 불꽃 배지와 맞춘다 */
    try { Net.setStreak(st.streak); } catch (e) { /* ignore */ }

    const won = !!(myWin && !tied);
    if (SP_PEND.jabi) { st.special.jabi += SP_PEND.jabi; if (won) st.special.jabiWin += 1; }
    if (SP_PEND.amhaeng) { st.special.amhaeng += SP_PEND.amhaeng; if (won) st.special.amhaengWin += 1; }
    if (SP_PEND.gusa) {
      st.special.gusa += SP_PEND.gusa;
      if (SP_PEND.gusaMeong) st.special.gusaMeong = (st.special.gusaMeong || 0) + 1;
      if (won) {
        st.special.gusaWin += 1;
        if (SP_PEND.gusaMeong) st.special.gusaMeongWin = (st.special.gusaMeongWin || 0) + 1;
      } else st.special.gusaLose += 1;
    }
    clearSpecialPending();

    /* ---- a42 — 새 업적용 카운터 ----
       공개된 패(res.showHands)로만 판정한다. 기권승·무효판·동점은 새 카운터에서 뺀다. */
    const reveal = Array.isArray(res.showHands) ? res.showHands : [];
    const mineR = reveal.find((x) => x && x.pid === VIEW.myId) || null;
    const oppR = reveal.filter((x) => x && x.pid !== VIEW.myId);
    const wonIt = won && !foldWin;
    const myName = mineR ? String(mineR.name || '') : (wonIt && myWin ? String(myWin.hand || '') : '');
    /* 3·8광땡 연속 — 38광땡으로 이긴 판이 이어지는가 */
    const is38 = wonIt && (myName === '38광땡' || (mineR && Number(mineR.value) >= 2000));
    st.streak38 = is38 ? (Math.max(0, Math.round(Number(st.streak38) || 0)) + 1) : 0;
    if (st.streak38 > (st.bestStreak38 || 0)) st.bestStreak38 = st.streak38;
    /* 연속 땡잡이 적중 — 땡잡이로 잡아 이긴 판이 이어지는가 */
    const jabiHit = wonIt && !!mineR && mineR.flag === 'ttaengjabi';
    if (jabiHit) st.jabiHit = (st.jabiHit || 0) + 1;
    st.jabiStreak = jabiHit ? (Math.max(0, Math.round(Number(st.jabiStreak) || 0)) + 1) : 0;
    if (st.jabiStreak > (st.bestJabiStreak || 0)) st.bestJabiStreak = st.jabiStreak;
    /* 암행어사로 광땡을 잡고 이긴 판 */
    if (wonIt && mineR && mineR.flag === 'amhaeng' && Number(mineR.value) >= 1920) {
      st.amhaengHit = (st.amhaengHit || 0) + 1;
    }
    /* 1끗으로 0끗(망통) 이기기 */
    if (wonIt && myName === '1끗' && oppR.some((x) => String(x.name || '') === '망통')) {
      st.kill0 = (st.kill0 || 0) + 1;
    }
    /* 올인 승리 — 올인한 판에서 이겨 얼마를 따는가 */
    if (wonIt && ctx && ctx.allIn) {
      st.allInWins = (st.allInWins || 0) + 1;
      const gain = Math.max(0, delta);
      if (gain > (st.maxAllInWin || 0)) st.maxAllInWin = gain;
    }
    /* 5인전 승리 · 큰 판 승리 */
    const seats = ids && ids.length ? ids.length : (reveal.length || 0);
    if (wonIt && seats >= 5) st.fiveWins = (st.fiveWins || 0) + 1;
    if (wonIt && pot >= 300000) st.bigPotWins = (st.bigPotWins || 0) + 1;
    /* ---- v2.16.0 — 숙련·고수 새 업적용 카운터 ----
       ctx: acts(내가 이 판에서 한 베팅) · emoteN(이모티콘 횟수) · handName/handValue · oppAllIn */
    {
      const acts = Array.isArray(ctx && ctx.acts) ? ctx.acts : [];
      const AGGR = ['bing', 'ddadang', 'half', 'max', 'allin'];
      /* 블러핑의 달인 — 망통·1끗 약한 패로 모두 다이시켜 승리 */
      const hv = Number(ctx && ctx.handValue) || 0;
      const hnm = String((ctx && ctx.handName) || '');
      const weak = (hv > 0 && hv <= 1510) || hnm === '망통' || hnm === '1끗';
      if (foldWin && weak) st.bluffWins = Math.max(0, Math.round(Number(st.bluffWins) || 0)) + 1;
      /* 임티 심리전 — 한 판에서 이모티콘 3회 이상 사용 후 승리 */
      if (won && Number(ctx && ctx.emoteN) >= 3) st.emoteWinCount = Math.max(0, Math.round(Number(st.emoteWinCount) || 0)) + 1;
      /* 3연속 올인 승리 */
      const allinWin = wonIt && !!(ctx && ctx.allIn);
      st.allinStreak = allinWin ? (Math.max(0, Math.round(Number(st.allinStreak) || 0)) + 1) : 0;
      if (st.allinStreak > (Number(st.bestAllinStreak) || 0)) st.bestAllinStreak = st.allinStreak;
      /* 특수패 보스 사냥 — 보스전에서 암행어사·땡잡이 적중 승리 */
      if (ctx && ctx.boss && wonIt && mineR && (mineR.flag === 'amhaeng' || mineR.flag === 'ttaengjabi')) {
        st.bossSpecialWins = Math.max(0, Math.round(Number(st.bossSpecialWins) || 0)) + 1;
      }
      /* 하프·따당의 미학 — 체크·콜 없이 공격 베팅만으로 20만+ 팟 승리 */
      if (wonIt && pot >= 200000 && acts.length && acts.every((k) => AGGR.indexOf(k) >= 0)) {
        st.aggroPotWins = Math.max(0, Math.round(Number(st.aggroPotWins) || 0)) + 1;
      }
      /* 올인 받아치기 — 상대가 올인한 판을 쇼다운으로 이기기 */
      if (wonIt && !!(ctx && ctx.oppAllIn)) st.callAllinWins = Math.max(0, Math.round(Number(st.callAllinWins) || 0)) + 1;
    }
    /* 무패 행진 — 지지 않고(승리·무승부) 10판 연속 */
    if (myWin) {
      st.noLossStreak = Math.max(0, Math.round(Number(st.noLossStreak) || 0)) + 1;
      if (st.noLossStreak > (Number(st.bestNoLoss) || 0)) st.bestNoLoss = st.noLossStreak;
    } else {
      st.noLossStreak = 0;
    }
    /* a48 — 족보별 연속 승리 — 같은 묶음(땡·광땡·알리)으로 이기면 이어지고, 다른 족보로 이기거나 지면 끊긴다 */
    const grp = wonIt ? handGroupOf(myName) : '';
    if (!st.hstreak || typeof st.hstreak !== 'object') st.hstreak = { ttaeng: 0, gwang: 0, ali: 0 };
    if (!st.hbest || typeof st.hbest !== 'object') st.hbest = { ttaeng: 0, gwang: 0, ali: 0 };
    ['ttaeng', 'gwang', 'ali'].forEach((k) => {
      const cur = Math.max(0, Math.round(Number(st.hstreak[k]) || 0));
      st.hstreak[k] = k === grp ? cur + 1 : 0;
      if (st.hstreak[k] > (Number(st.hbest[k]) || 0)) st.hbest[k] = st.hstreak[k];
    });
    /* a211 — 최근 10경기 기록 (결과 · 내 패 · 손익) */
    try {
      const meRH = myPlayer();
      /* 재경기에서 관전으로 빠진 사람은 그 판을 치른 게 아니라 남기지 않는다 */
      if (!(meRH && meRH.sitOut)) {
        const foldedMe = !!(meRH && meRH.folded);
        const kind = foldedMe ? 'die' : (myWin && tied) ? 'draw' : myWin ? 'win' : 'lose';
        const srcCards = (meRH && Array.isArray(meRH.final) && meRH.final.length >= 2)
          ? meRH.final : ((meRH && Array.isArray(meRH.cards)) ? meRH.cards : []);
        const cards = srcCards.slice(0, 2)
          .map((c) => (c ? String(c.month) + (c.type === 'gwang' ? '광' : '') : ''));
        /* 다이한 판은 쇼다운 공개가 없으니 내 패로 직접 족보 이름을 구한다 */
        let handName = String(myName || '');
        if (!handName) {
          try { const hf = SD.handFor(meRH); if (hf && hf.name) handName = String(hf.name); } catch (e) { /* ignore */ }
        }
        addRecentHand({ r: kind, hand: handName, cards, d: delta, pot });
      }
    } catch (e) { /* ignore */ }
    st.lastAt = Date.now();
    if (hno != null) statHandDone = hno;
    syncHomeRecord();
    saveWallet();
    /* a210 — 🎉 이벤트 미션 진행도(판수·승리·연승·땡·광땡·올인) */
    try {
      const nm = String(myName || '');
      evOnHand({
        won: wonIt, allin: !!(ctx && ctx.allIn), streak: st.streak,
        ttaeng: wonIt && /땡$/.test(nm) && nm !== '38광땡' && nm !== '18광땡' && nm !== '13광땡',
        gwang: wonIt && (nm === '38광땡' || nm === '18광땡' || nm === '13광땡'),
      });
    } catch (e) { /* ignore */ }
    /* v2.13.0 — 판이 끝났을 때 연체 대출이 있으면 신용 하락 표시 + 자동 추심 */
    try { syncLoanState(); } catch (e) { /* ignore */ }
    return true;
  }

  /** 홈 승·패 기록은 통계(stats)를 기준으로 맞춘다 — 어느 모드에서 치렀든 같은 숫자가 보인다 */
  function syncHomeRecord() {
    const st = statsOf();
    W.wins = st.wins;
    W.losses = st.losses;
    W.draws = st.draws;
  }

  function statWinRate() {
    const st = statsOf();
    const d = st.wins + st.losses;
    return d ? Math.round((st.wins / d) * 100) : 0;
  }

  function statDate(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  function statMoney(v) {
    const n = Math.round(v || 0);
    return (n > 0 ? '+' : n < 0 ? '-' : '') + fmt(Math.abs(n));
  }

  function statCell(label, value, sub, cls) {
    return `<div class="st-cell${cls ? ' ' + cls : ''}"><span>${escapeHTML(label)}</span><b>${value}</b>${sub ? `<i>${sub}</i>` : ''}</div>`;
  }

  /** 이전 버전에서 이월된 판수 — 판수·승패만 있고 세부 기록이 없는 판 */
  function legacyCarried(st) {
    if (!st) return 0;
    if (st.carried > 0) return Math.min(st.played, st.carried);
    const detail = Object.keys(st.byName || {}).reduce((s, k) => s + (st.byName[k] || 0), 0);
    if (st.played > 0 && detail === 0 && st.maxPot === 0 && st.maxWin === 0 && st.maxLoss === 0) return st.played;
    return 0;
  }

  /**
   * a211 — 최근 10경기 목록 HTML (내 전적·다른 사람 프로필 공용)
   * 행: 결과 배지 · 내 패(족보 + 카드) · 손익 쩐
   */
  function recentHandsHTML(src, opts) {
    const list = (Array.isArray(src) ? src : []).map(normRecentOne).filter(Boolean);
    const LBL = { win: '승리', lose: '패배', die: '다이', draw: '무승부' };
    if (!list.length) {
      return '<div class="st-empty">아직 기록이 없습니다 — 한 판만 치르면 여기에 차곡차곡 쌓입니다.</div>';
    }
    const pad = (n) => String(n).padStart(2, '0');
    const when = (ts) => {
      if (!ts) return '';
      const dt = new Date(ts);
      return `${pad(dt.getMonth() + 1)}/${pad(dt.getDate())} ${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
    };
    return `<div class="sr-list">${list.map((x, i) => {
      const k = LBL[x.r] || '패배';
      const money = Math.round(Number(x.d) || 0);
      const cards = x.cards || [];
      const hand = x.hand || '';
      const handTxt = hand ? escapeHTML(hand) : '<i>족보 미공개</i>';
      const cardTxt = cards.length ? `<em>${cards.map((c) => escapeHTML(c)).join(' · ')}</em>` : '';
      return `<div class="sr-row ${x.r}${i === 0 ? ' newest' : ''}">
        <span class="sr-badge">${k}</span>
        <span class="sr-hand">${handTxt}${cardTxt}</span>
        <b class="sr-d ${money > 0 ? 'plus' : money < 0 ? 'minus' : ''}">${money > 0 ? '+' : ''}${fmt(money)}</b>
        <span class="sr-at">${when(x.at)}</span>
      </div>`;
    }).join('')}</div>`;
  }

  function statsHTML() {
    const st = statsOf();
    const rate = statWinRate();
    const handSum = STAT_GROUPS.reduce((s, g) => s + g.rows.reduce((a, n) => a + (st.byName[n] || 0), 0), 0);
    const sp = st.special;
    const profitCls = st.profit > 0 ? 'plus' : st.profit < 0 ? 'minus' : '';
    const since = statDate(st.since);
    const carried = legacyCarried(st);
    const boss = st.boss || { played: 0, wins: 0 };
    const handGroups = STAT_GROUPS.map((g) => `
      <div class="st-hgroup">
        <div class="st-hlabel">${g.title}</div>
        <div class="st-hands">
          ${g.rows.map((n) => `<span class="st-hrow${(st.byName[n] || 0) ? ' has' : ''}"><em>${n}</em><b>${st.byName[n] || 0}</b></span>`).join('')}
        </div>
      </div>`).join('');

    return `
      <div class="st-hero ${profitCls}">
        <div class="st-hero-lab">누적 순손익</div>
        <div class="st-hero-val"><b>${statMoney(st.profit)}</b><span>쩐</span></div>
        <div class="st-hero-sub">총 <b>${fmt(st.played)}</b>판${since ? ` · ${since}부터` : ''}</div>
      </div>

      ${skinPairHTML(myCardSkin(), myTableSkin(), { cls: 'psk-stats' })}

      ${adminActive() ? '<p class="ad-note"><b>관리자 계정</b><span>오늘 순위·전체 순위 경쟁에서 제외됩니다. 전적·업적은 그대로 쌓입니다.</span></p>' : ''}

      ${st.played ? '' : '<div class="st-empty">아직 기록이 없습니다 — 한 판만 치르면 여기에 차곡차곡 쌓입니다.</div>'}
      ${carried ? `<div class="st-legacy"><b>이전 버전 기록 ${fmt(carried)}판</b><span>그 판들은 <b>판수·승패만</b> 이월됐습니다. 세부 족보·최대 손익·특수패 기록은 이번 업데이트 이후 치른 판부터 쌓입니다.</span></div>` : ''}

      <div class="st-grid">
        ${statCell('총 판수', fmt(st.played))}
        ${statCell('승', fmt(st.wins), `기권승 ${fmt(st.byFoldWins)}`)}
        ${statCell('패', fmt(st.losses))}
        ${statCell('승률', rate + '%', `${fmt(st.wins)}승 ${fmt(st.losses)}패`)}
        ${statCell('무', fmt(st.draws), '판돈 나눔')}
        ${statCell('현재 연승', fmt(st.streak) + (st.streak ? '연승' : ''), st.streak ? '달리는 중' : '—', st.streak >= 3 ? 'hot' : '')}
        ${statCell('최다 연승', fmt(st.bestStreak) + '연승', st.bestStreak >= 3 ? '최고 기록' : '')}
        ${boss.played ? statCell('보스전', fmt(boss.wins) + '승 ' + fmt(Math.max(0, boss.played - boss.wins)) + '패', `${fmt(boss.played)}판 · 단두대`, 'boss') : ''}
      </div>

      <div class="st-play">
        <span>총 플레이 시간</span>
        <b>${fmtPlay(Math.max(0, Math.round(Number(W.playSec) || 0)) + PLAY.sec)}</b>
        <i>이 계정으로 섯다를 켜 둔 시간</i>
      </div>

      <div class="st-sec-title">한 판 기록</div>
      <div class="st-grid three">
        ${statCell('역대 최고 자금', fmt(Math.round(st.maxTotal || 0)), '손 쩐 + 통장 최대치', (st.maxTotal || 0) ? 'plus' : '')}
        ${statCell('최대 단일 수익', st.maxWin ? statMoney(st.maxWin) : '0', '한 판에 가장 많이 딴 금액', st.maxWin ? 'plus' : '')}
        ${statCell('최대 단일 손실', st.maxLoss ? statMoney(st.maxLoss) : '0', '한 판에 가장 많이 잃은 금액', st.maxLoss ? 'minus' : '')}
        ${statCell('최대 판돈', fmt(st.maxPot), '참여한 가장 큰 판', '')}
      </div>

      <div class="st-sec-title">족보별 승리 <small>${fmt(handSum)}승 집계 · 특수패·기권승 제외</small></div>
      <div class="st-hgroups">${handGroups}</div>

      <div class="st-sec-title">최근 10경기 <small>가장 최근 순 · 결과 · 내 패 · 손익</small></div>
      ${recentHandsHTML(recentHands(), { mine: true })}

      <div class="st-sec-title">특수패</div>
      <div class="st-specials">
        <div class="st-sp">
          <span class="sp-nm">땡잡이로 땡 잡기</span>
          <b>${fmt(sp.jabiWin)}<em>승</em></b>
          <i>적중 ${fmt(sp.jabi)}회</i>
        </div>
        <div class="st-sp">
          <span class="sp-nm">암행어사로 광땡 잡기</span>
          <b>${fmt(sp.amhaengWin)}<em>승</em></b>
          <i>적중 ${fmt(sp.amhaeng)}회</i>
        </div>
        <div class="st-sp wide">
          <span class="sp-nm">구사 · 멍텅구리 구사 재경기</span>
          <b>${fmt(sp.gusa)}<em>회 성사</em></b>
          <i>재경기 ${fmt(sp.gusaWin)}승 ${fmt(sp.gusaLose)}패</i>
        </div>
      </div>

      <div class="st-foot">
        <button class="btn ghost st-reset" id="statReset" type="button">전적 초기화</button>
        <div class="st-confirm" id="statResetConf" hidden>
          <span>모든 전적을 지울까요? 홈 승·패 기록도 함께 초기화됩니다.</span>
          <div class="st-confirm-btns">
            <button class="btn ghost" id="statResetNo" type="button">취소</button>
            <button class="btn danger" id="statResetYes" type="button">지우기</button>
          </div>
        </div>
      </div>`;
  }

  function renderStats() {
    const body = $('#statsBody');
    if (!body) return;
    const nick = $('#statsNick');
    if (nick) nick.textContent = W.nick ? W.nick + '님' : '';
    body.innerHTML = statsHTML();
    const b = $('#statReset');
    const conf = $('#statResetConf');
    if (b) b.onclick = () => { b.hidden = true; if (conf) conf.hidden = false; };
    const no = $('#statResetNo');
    if (no) no.onclick = () => { if (conf) conf.hidden = true; if (b) b.hidden = false; };
    const yes = $('#statResetYes');
    if (yes) yes.onclick = () => { resetStats(); };
    body.scrollTop = 0;
  }

  function openStats() {
    renderStats();
    openModal('modalStats');
  }

  function resetStats() {
    W.stats = emptyStats();
    W.stats.since = Date.now();
    W.wins = 0; W.losses = 0; W.draws = 0;
    saveWallet();
    renderStats();
    if (screen === 'scHome') renderHome();
    toast('전적을 초기화했습니다');
  }

  /* =========================================================
     a38 — 오늘 기준 자산 · 랭킹 · 꾸미기 · 업적 · 친구
     a39 — 업적 30종 · 보스 6단계(40만 1.5배 / 70만·100만 2배) · 방 친구 초대
           · 순위는 금액 대신 배율(오늘 = 손 쩐 / 오늘 첫 손 쩐, 전체 = 손+통장 / 계정 기준 자본)
     ========================================================= */

  /* ---- 오늘 기준 자산 (그날 첫 기록) ---- */
  function dayKey(ts) {
    const d = new Date(ts || Date.now());
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }
  function myAssets() { return Math.max(0, Math.round(W.chips) + bankVal() - loanDebt()); }
  /** 오늘 기준금 — 오늘 첫 기록 때 '손에 들고 있던 쩐'. 오늘 순위는 이 금액 대비 배율/상승률 */
  function dayBase() {
    const k = dayKey();
    if (!W.day || W.day.d !== k) {
      W.day = { d: k, a: Math.max(0, Math.round(W.chips)), s: 0 };
      saveWallet();
    }
    return W.day;
  }
  /** 오늘 상점에 쓴 손 쩐 — 오늘 손익은 이 소비를 빼고 계산한다 */
  function spentToday() {
    const d = dayBase();
    return Math.max(0, Math.round(Number(d.s) || 0));
  }
  function todayProfit() {
    const d = dayBase();
    const spent = Math.max(0, Math.round(Number(d.s) || 0));
    /* 꾸미기 구매는 소비이므로 손익에서 빼고 본다 — 사면 순위가 폭락하거나 부풀지 않는다.
       대출 부채는 빼서 빌린 돈이 오늘 손익을 부풀리지 않게 한다 */
    const total = Math.max(0, Math.round(W.chips)) + spent - loanDebt();
    const base = Math.max(0, Math.round(Number(d.a) || 0));
    return { pct: base > 0 ? ((total - base) / base) * 100 : null, total, base, spent, mult: base > 0 ? total / base : null };
  }
  function fmtPct(pct) {
    if (pct == null || !Number.isFinite(pct)) return '—';
    const s = pct > 0 ? '+' : pct < 0 ? '-' : '';
    return s + Math.abs(pct).toFixed(1) + '%';
  }
  function fmtMult(total, base) {
    if (!base || !Number.isFinite(base)) return '';
    return (total / base).toFixed(2) + '배';
  }

  /* ---- 보스 단계 진행 ----
     mult = 보스가 들고 나오는 자금 배율. 입장료의 1배 / 1.5배 / 2배. */
  /* v2.16.0 — 보스 클리어 보상: 단계를 클리어(보스 파산)할 때마다 업적 보상과 별도로 즉시 지급 */
  const BOSS_STAGES = [
    { lv: 1, fee: 20000, mult: 1, label: '첫 관문', skill: 0.86, note: '기본기를 갖춘 문지기', clear: { chips: 30000, gems: 2 } },
    { lv: 2, fee: 50000, mult: 1, label: '중간 문턱', skill: 0.92, note: '베팅 심리가 들어온 상대', clear: { chips: 80000, gems: 4 } },
    { lv: 3, fee: 150000, mult: 1, label: '고수', skill: 0.96, note: '공개패 위협을 읽는 고수', clear: { chips: 220000, gems: 8 } },
    { lv: 4, fee: 400000, mult: 1.5, label: '타짜', skill: 0.99, note: '거의 최고 실력의 타짜', clear: { chips: 600000, gems: 15 } },
    { lv: 5, fee: 700000, mult: 2, label: '괴수', skill: 1, note: '단두대의 괴수', clear: { chips: 1100000, gems: 25 } },
    { lv: 6, fee: 1000000, mult: 2, label: '최종 보스', skill: 1, note: '최종 보스 · 여기까지 오면 끝', clear: { chips: 1800000, gems: 40 } },
  ];
  /** 단계별 클리어 보상(쩐 + 💎) — 없으면 0 */
  function bossClearRewardOf(stage) {
    const c = (stage && stage.clear) || {};
    return { chips: Math.max(0, Math.round(Number(c.chips) || 0)), gems: Math.max(0, Math.round(Number(c.gems) || 0)) };
  }
  /** 보스가 들고 앉는 쩐 — 입장료 × 배율 */
  function bossChipsOf(stage) {
    const fee = Math.max(0, Math.round(Number(stage && stage.fee) || 0));
    const mult = Math.max(1, Number(stage && stage.mult) || 1);
    return Math.round((fee * mult) / 100) * 100;
  }
  /** 배율 배지 글자 — 1배는 표시하지 않는다 */
  function bossMultTag(mult) {
    const m = Number(mult) || 1;
    if (m <= 1) return '';
    return (Number.isInteger(m) ? String(m) : m.toFixed(1)) + '배';
  }
  /** 카드용 짧은 금액 — 20,000 → 2만 · 1,400,000 → 140만 */
  function fmtShort(n) {
    const v = Math.max(0, Math.round(Number(n) || 0));
    if (v >= 100000000) return String(Math.round(v / 100000000)) + '억';
    if (v >= 10000) {
      const man = v / 10000;
      return (Number.isInteger(man) ? String(man) : man.toFixed(1)) + '만';
    }
    return fmt(v);
  }
  function progOf() { if (!W.prog) W.prog = normProg(null); return W.prog; }
  function bossCleared() { return progOf().boss; }
  function bossBestStage() { const b = bossCleared(); return b.length ? Math.max(...b) : 0; }
  function bossUnlocked(lv) { return lv <= 1 || bossCleared().indexOf(lv - 1) >= 0; }
  function bossStage(lv) { return BOSS_STAGES.find((s) => s.lv === lv) || BOSS_STAGES[0]; }

  /* ---- 꾸미기 목록 (free = 처음부터 열림 · req = 필요한 업적) ---- */
  const AVATARS = [
    { id: 'a0', e: '🙂', name: '새내기', free: true },
    { id: 'a1', e: '🐯', name: '호랑이', free: true, req: 'win1' },
    { id: 'a2', e: '🦊', name: '여우', req: 'play10' },
    { id: 'a3', e: '😈', name: '악마', req: 'streak3' },
    { id: 'a4', e: '🐲', name: '용', req: 'boss2' },
    { id: 'a5', e: '🃏', name: '광대', req: 'gwang38' },
    { id: 'a6', e: '🔥', name: '불꽃', req: 'streak5' },
    { id: 'a7', e: '👑', name: '왕관', req: 'bossAll' },
    { id: 'a8', e: '🦁', name: '사자', req: 'win30' },
    { id: 'a9', e: '💀', name: '해골', req: 'streak7' },
    { id: 'a10', e: '👽', name: '외계인', req: 'play100' },
    { id: 'a11', e: '🎩', name: '신사', req: 'rich10m' },
    /* 챕터 올클리어 보상 — 보상을 받은 챕터만 열린다 */
    { id: 'a12', e: '🐺', name: '늑대', ch: 2 },
    { id: 'a13', e: '🦄', name: '유니콘', ch: 4 },
    /* 관리자 전용 — 비밀코드로 인증한 계정만 열린다 */
    { id: 'a20', e: '🛡️', name: '운영자', admin: true },
    { id: 'a21', e: '👑', name: 'GM', admin: true },
  ];
  const FRAMES = [
    { id: 'f0', name: '기본', free: true },
    { id: 'f1', name: '청동', free: true, req: 'play10' },
    { id: 'f2', name: '은빛', req: 'ttaeng' },
    { id: 'f3', name: '황금', req: 'streak3' },
    { id: 'f4', name: '보랏빛', req: 'gusa' },
    { id: 'f5', name: '핏빛', req: 'boss4' },
    { id: 'f6', name: '무지개', req: 'bossAll' },
    { id: 'f7', name: '용비늘', req: 'boss5' },
    { id: 'f8', name: '무쇠', req: 'play50' },
    /* 챕터 올클리어 보상 테두리 */
    { id: 'f10', name: '새싹', ch: 1 },
    { id: 'f11', name: '은하', ch: 2 },
    { id: 'f12', name: '용광로', ch: 3 },
    { id: 'f13', name: '전설', ch: 4 },
    /* a43 — 쩐으로 사는 프리미엄 테두리(영구 소장) */
    { id: 'fp1', name: '실버 펄', price: 300000 },
    { id: 'fp2', name: '크림슨 블러드', price: 1000000 },
    { id: 'fp3', name: '홀로그램 프리즘', price: 3000000 },
    { id: 'fp4', name: '황금 용의 비늘', price: 10000000 },
    { id: 'fp5', name: '코스믹 아우라', price: 25000000 },
    /* a45 — 💎 보석으로 사는 테두리(꾸미기 전용 재화) */
    /* v2.18.0 — 💎 가치 대폭 상향 (3~5배) */
    { id: 'fg1', name: '로즈 쿼츠', gem: 240 },
    { id: 'fg2', name: '사파이어 크리스탈', gem: 520 },
    /* a45 — 🎁 상자 뽑기 한정 테두리(상자에서만 나온다) */
    { id: 'bf1', name: '수정 테두리', gacha: true, rarity: 'common' },
    { id: 'bf2', name: '구리 날개', gacha: true, rarity: 'common' },
    { id: 'bf3', name: '에메랄드 웨이브', gacha: true, rarity: 'advanced' },
    { id: 'bf4', name: '보랏빛 유성', gacha: true, rarity: 'rare' },
    { id: 'bf5', name: '무지개 보석 왕관', gacha: true, rarity: 'legend' },
    /* 관리자 전용 테두리 — 네온 그라데이션 */
    { id: 'fa', name: '관리자', admin: true },
  ];
  const TITLES = [
    { id: '', name: '없음', free: true },
    { id: 't1', name: '첫 승', free: true, req: 'win1' },
    { id: 't2', name: '광땡 사냥꾼', req: 'gwang38' },
    { id: 't3', name: '연승의 화신', req: 'streak5' },
    { id: 't4', name: '구사 명인', req: 'gusa' },
    { id: 't5', name: '보스 헌터', req: 'boss3' },
    { id: 't6', name: '정상', req: 'bossAll' },
    { id: 't7', name: '살아난 자', req: 'rescue' },
    { id: 't8', name: '열 번의 승리', req: 'win10' },
    { id: 't9', name: '족보 장인', req: 'mid10' },
    { id: 't10', name: '큰손', req: 'bigwin' },
    { id: 't11', name: '판을 뒤집은 자', req: 'gusawin' },
    { id: 't12', name: '멋쟁이', req: 'dressup' },
    { id: 't13', name: '최종 격파자', req: 'boss6' },
    { id: 't14', name: '첫 관문', req: 'boss1' },
    /* 챕터 올클리어 보상 칭호 */
    { id: 't15', name: '입문 졸업', ch: 1 },
    { id: 't16', name: '고수', ch: 3 },
    { id: 't17', name: '전설', ch: 4 },
    /* a48 — 땡 5연속 승리 업적 보상 칭호 */
    { id: 't18', name: '땡의 지배자', req: 'ttaengStreak5' },
    /* v2.14.0 — 💰 통장 이자 · 신용 · 출석 업적 보상 칭호 */
    { id: 't19', name: '예금주', req: 'intFirst' },
    { id: 't20', name: '신용의 시작', req: 'loanClean1' },
    { id: 't21', name: '신용 우수자', req: 'loanClean3' },
    { id: 't22', name: '개근왕', req: 'attend7' },
    { id: 't23', name: '이자의 지배자', req: 'int10m' },
    { id: 't24', name: '최우량 신용', req: 'credit1' },
    /* v2.16.0 — 전설 최고 희귀 업적 보상: 반짝이는 전용 칭호 */
    { id: 'tx1', name: '✨ 10배 역전의 신', req: 'clutch10x', shine: true },
    /* v2.21.0 — 📜 누적 체인 최종 단계 보상 칭호 (계열의 그 단계 목표를 넘기면 열린다) */
    { id: 'tc1', name: '천판의 주인', chain: 'clPlay', st: 6 },
    { id: 'tc2', name: '누적의 지배자', chain: 'clWin', st: 6 },
    { id: 'tc3', name: '대승부사', chain: 'clGain', st: 6 },
    { id: 'tc4', name: '올인의 화신', chain: 'clAllin', st: 5 },
    { id: 'tc5', name: '연대기', chain: 'clTime', st: 5 },
    /* v2.25.0 — 누적 「상점 소비」 최종 단계 보상 칭호 */
    { id: 'tc6', name: '소비의 제왕', chain: 'clSpend', st: 5 },
    /* v2.25.0 — 전설 「삼연재경」 보상 칭호 */
    { id: 't25', name: '재경기의 신', req: 'rematch3' },
    /* a43 — 쩐으로 사는 프리미엄 칭호(영구 소장) */
    { id: 'tp1', name: '타짜의 후예', price: 200000 },
    { id: 'tp2', name: '밤의 승부사', price: 800000 },
    { id: 'tp3', name: '백억대 자산가', price: 3000000 },
    { id: 'tp4', name: '천하제일 패왕', price: 10000000 },
    { id: 'tp5', name: '불멸의 신화', price: 30000000 },
    /* a45 — 💎 보석으로 사는 칭호 */
    { id: 'tg1', name: '보석 수집가', gem: 160 },
    { id: 'tg2', name: '상자의 지배자', gem: 360 },
    /* a45 — 🎁 상자 뽑기 한정 칭호 */
    { id: 'bt1', name: '행운아', gacha: true, rarity: 'common' },
    { id: 'bt2', name: '상자지기', gacha: true, rarity: 'common' },
    { id: 'bt3', name: '초록 손맛', gacha: true, rarity: 'advanced' },
    { id: 'bt4', name: '별을 뽑는 자', gacha: true, rarity: 'rare' },
    { id: 'bt5', name: '전설의 뽑기왕', gacha: true, rarity: 'legend' },
    /* 관리자 전용 칭호 */
    { id: 'ta', name: '관리자', admin: true },
    { id: 'tb', name: '총괄 운영자', admin: true },
  ];
  /* a43 — 배경(테마). free 기본 1종 + 쩐으로 사는 프리미엄 6종.
     홈 전체 배경 + 프로필 카드 + 방 안 내 자리에 함께 적용된다. */
  const BACKDROPS = [
    { id: 'b0', name: '기본 펠트', free: true, note: '섯다의 기본 초록 펠트' },
    { id: 'bp1', name: '미드나잇 오로라', price: 500000, note: '심야의 초록빛 오로라' },
    { id: 'bp2', name: '황금 벚꽃 야경', price: 1500000, note: '금빛 꽃이 내리는 밤' },
    { id: 'bp3', name: '네온 사이버펑크', price: 3000000, note: '마젠타·시안 네온 격자' },
    { id: 'bp4', name: '심해 에메랄드', price: 5000000, note: '빛이 드는 깊은 바다' },
    { id: 'bp5', name: '우주 성운', price: 10000000, note: '별과 성운이 흐르는 우주' },
    { id: 'bp6', name: '황제의 금빛 전각', price: 30000000, note: '금빛 전각과 흑금 문양' },
    /* a45 — 💎 보석으로 사는 배경 */
    { id: 'bg1', name: '여명의 수정', gem: 320, note: '보랏빛 수정이 빛나는 새벽' },
    { id: 'bg2', name: '취광의 보석 정원', gem: 720, note: '보석이 꽃으로 피어난 정원' },
    /* a45 — 🎁 상자 뽑기 한정 배경 */
    { id: 'bb1', name: '별빛 펠트', gacha: true, rarity: 'common', note: '별가루가 내리는 초록 펠트' },
    { id: 'bb2', name: '에메랄드 동굴', gacha: true, rarity: 'advanced', note: '초록 빛이 고이는 동굴' },
    { id: 'bb3', name: '보랏빛 성운 정원', gacha: true, rarity: 'rare', note: '성운이 흐르는 보랏빛 정원' },
    { id: 'bb4', name: '황금 신전의 보물창고', gacha: true, rarity: 'legend', note: '황금빛 신전에 쌓인 보물' },
  ];

  /* a48 — 🏷️ 이름표(닉네임 명패) — 닉네임 글자·배경·테두리·글로우가 실제로 바뀐다
     · nt0 은 기본(아무 장식 없음)
     · price = 쩐 · gem = 💎 보석 · ch = 챕터 올클리어 · attend = 7일 출석 한정(팔지 않는다) */
  const NAMEPLATES = [
    { id: 'nt0', name: '기본', free: true, note: '아무 장식 없는 기본 닉네임' },
    { id: 'ntp1', name: '골드 그라데이션', price: 400000, note: '금빛이 흐르는 명패' },
    { id: 'ntp2', name: '네온 사이버', gem: 280, note: '시안·마젠타 네온' },
    { id: 'ntp3', name: '블러드 루비', price: 1500000, note: '핏빛 루비와 붉은 글로우' },
    { id: 'ntp4', name: '에메랄드 배지', gem: 480, note: '초록 보석 배지' },
    { id: 'ntp5', name: '로열 다크 명패', price: 5000000, note: '흑금 테두리의 왕실 명패' },
    { id: 'ntp6', name: '오로라 홀로그램', price: 12000000, note: '각도마다 색이 흐르는 홀로그램' },
    /* 챕터 올클리어 보상 */
    { id: 'nt-ch2', name: '숙련의 명패', ch: 2, note: 'Chapter 2 올클리어' },
    { id: 'nt-ch4', name: '전설의 명패', ch: 4, note: 'Chapter 4 올클리어' },
    /* 📅 7일 출석 한정 — 팔지 않는다 */
    { id: 'nt-attend', name: '출석왕 이름표', attend: true, note: '7일 출석 완주 기념' },
  ];

  /* v2.17.0 — 🃏 카드 스킨 — 게임 테이블에서 내 카드 앞·뒷면에만 적용되는 플레잉 카드 표면
     등급: 일반 4 · 고급 3 · 희귀 2 · 전설 2 (+ 기본 클래식 1)
     · price = 쩐 · gem = 💎 보석 · rarity = 상점 등급 표시 */
  const CARD_SKINS = [
    { id: 'cs0', name: '기본 클래식', free: true, grade: 'basic', note: '섯다 기본 화투패' },
    /* 일반 — 깔끔한 단색·그라데이션 톤 */
    { id: 'cs1', name: '에메랄드 펠트', price: 200000, rarity: 'common', note: '깊은 초록 펠트 결' },
    { id: 'cs2', name: '로열 네이비', price: 350000, rarity: 'common', note: '금실 핀스트라이프 네이비' },
    { id: 'cs3', name: '버건디 벨벳', price: 600000, rarity: 'common', note: '벨벳 광택의 와인빛' },
    { id: 'cs4', name: '모던 슬레이트', price: 1000000, rarity: 'common', note: '차분한 그래파이트 기하' },
    /* 고급 — 문양·테두리·레트로 디테일 */
    { id: 'cs5', name: '전통 레트로 화투', price: 2000000, rarity: 'advanced', note: '한지 질감 · 붉은 뒷면 · 먹 테두리' },
    { id: 'cs6', name: '자개 청자 문양', gem: 320, rarity: 'advanced', note: '청자빛 유약과 자개 꽃문양' },
    { id: 'cs7', name: '금박 로열 문양', price: 6000000, rarity: 'advanced', note: '흑자 칠에 금박 다마스크' },
    /* 희귀 — 특수 광택·홀로그램 */
    /* v2.18.0 — 희귀 이상(cs8~cs11)은 섯다·승리 시 스킨 테마 전용 이펙트 포함 */
    { id: 'cs8', name: '크롬 실버 메탈', gem: 560, rarity: 'rare', winFx: true, note: '흐르는 액체 금속 크롬 광택' },
    { id: 'cs9', name: '프리즘 오로라', price: 18000000, rarity: 'rare', winFx: true, note: '은은한 무지갯빛 홀로그램' },
    /* 전설 — 움직이는 화려한 비주얼·오라 */
    { id: 'cs10', name: '무지개 천상 스펙트럼', gem: 1040, rarity: 'legend', winFx: true, note: '흐르는 무지개와 빛 스파클' },
    { id: 'cs11', name: '암흑 에너지 보이드', price: 40000000, rarity: 'legend', winFx: true, note: '맥동하는 다크 퍼플 보이드 코어' },
    /* ===== v2.23.0 — 🎄 연말 한정 10종 (Asia/Seoul 2026-12-31 23:59:59 까지만 판매) =====
       · 눈 · 초불 · 종소리 — 한 해의 끝을 담은 10종 · 내 카드 앞·뒷면에만 적용
       · xmas: true → 상점 카드 스킨 탭 맨 위 「🎄 연말 한정!!」 묶음 · 기한이 지나면 판매 종료(보유 스킨은 계속 사용) */
    { id: 'cs12', name: '첫눈 스노우', price: 200000, rarity: 'common', xmas: true, note: '소복이 쌓인 첫눈의 설렘' },
    { id: 'cs13', name: '홀리 타탄', price: 350000, rarity: 'common', xmas: true, note: '호랑가시나무와 체크 담요' },
    { id: 'cs14', name: '캔디케인', price: 600000, rarity: 'common', xmas: true, note: '새빨간 지팡이 사탕 줄무늬' },
    { id: 'cs15', name: '진저브레드', price: 2000000, rarity: 'advanced', xmas: true, note: '아이싱으로 구민 쿠키 한 장' },
    { id: 'cs16', name: '노르딕 니트', price: 4000000, rarity: 'advanced', xmas: true, note: '벽난로 앞 털스웨터 무늬' },
    { id: 'cs17', name: '송년 색동', price: 7000000, rarity: 'advanced', xmas: true, note: '한 해를 보내는 오방 색동' },
    { id: 'cs18', name: '샴페인 카운트다운', gem: 560, rarity: 'rare', winFx: true, xmas: true, note: '자정을 기다리는 금빛 기포' },
    { id: 'cs19', name: '오로라 설원', price: 18000000, rarity: 'rare', winFx: true, xmas: true, note: '설원 위 일렁이는 극광' },
    { id: 'cs20', name: '제야의 종', gem: 1040, rarity: 'legend', winFx: true, xmas: true, note: '자정에 울리는 금빛 타종' },
    { id: 'cs21', name: '자정 불꽃놀이', price: 40000000, rarity: 'legend', winFx: true, xmas: true, note: '새해를 여는 축포의 밤' },
    /* ===== v2.24.0 — 🌈 크로마(CHROMA) — 전설 위 최상위 등급 =====
       · 앞면: 다크 오닉스/크림슨 + 사륜안 토모에(곡옥) 링 · 뒷면: 우치하 부채 문양(assets/skins/uchiha_fan.png)
       · 크로마 홀로그램 테두리 · 전용 승리 이펙트 + 역전(카운터) 컷인 이펙트
       · counter: true → 설명 문구가 「승리 & 카운터 이펙트 포함」이 된다 */
    { id: 'cs22', name: '우치하 사륜안', price: 80000000, rarity: 'chroma', winFx: true, counter: true,
      note: '우치하 부채 문양 · 사륜안 토모에 · 크로마 홀로그램' },
  ];
  const CARD_SKIN_GRADE = { basic: '기본', common: '일반', advanced: '고급', rare: '희귀', legend: '전설', chroma: '크로마' };

  /* v2.22.0 — 🎴 게임 판(테이블 매트) 스킨 — 카드가 놓이는 중앙 판의 펠트를 통째로 바꾼다
     등급: 일반 4 · 고급 3 · 희귀 2 · 전설 2 (+ 기본 클래식 1)
     · price = 쩐 · gem = 💎 보석 · rarity = 상점 등급
     · tb1~tb4 는 카드 스킨(cs1~cs4)과 같은 결이라 깔맞춤이 된다 */
  const TABLE_SKINS = [
    { id: 'tb0', name: '클래식 딥그린', free: true, grade: 'basic', note: '섯다 기본 초록 펠트' },
    /* 일반 — 카드 스킨과 깔맞춤하는 단색·결 */
    { id: 'tb1', name: '에메랄드 펠트', price: 250000, rarity: 'common', note: '짜임 결이 살아있는 초록 펠트 · 카드 스킨 「에메랄드 펠트」와 깔맞춤' },
    { id: 'tb2', name: '로열 네이비', price: 400000, rarity: 'common', note: '금실 핀스트라이프 네이비 · 카드 스킨 「로열 네이비」와 깔맞춤' },
    { id: 'tb3', name: '버건디 벨벳', price: 650000, rarity: 'common', note: '벨벳 광택의 와인빛 판 · 카드 스킨 「버건디 벨벳」과 깔맞춤' },
    { id: 'tb4', name: '모던 슬레이트', price: 1100000, rarity: 'common', note: '그래파이트 기하 격자 · 카드 스킨 「모던 슬레이트」와 깔맞춤' },
    /* 고급 — 문양·질감 */
    { id: 'tb5', name: '레트로 화투 담요', price: 2500000, rarity: 'advanced', note: '한지 담요 위에 붉은 화투 무늬를 수놓은 판' },
    { id: 'tb6', name: '자개 옻칠', gem: 360, rarity: 'advanced', note: '나전 자개가 흩뿌려진 흑칠 판' },
    { id: 'tb7', name: '금박 로열 다마스크', price: 7000000, rarity: 'advanced', note: '흑자 칠 위에 금박 다마스크를 입힌 판' },
    /* 희귀 — 광택·홀로그램 */
    { id: 'tb8', name: '미드나잇 벨벳', gem: 620, rarity: 'rare', note: '한밤빛 벨벳에 별가루가 흐르는 판' },
    { id: 'tb9', name: '프리즘 샤인 매트', price: 19000000, rarity: 'rare', note: '각도 따라 무지갯빛이 흐르는 홀로그램 판' },
    /* 전설 — 움직이는 비주얼 */
    { id: 'tb10', name: '천상 무지개 성운', gem: 1150, rarity: 'legend', note: '무지개 성운이 천천히 흐르는 천상의 판' },
    { id: 'tb11', name: '암흑 보이드 진영', price: 42000000, rarity: 'legend', note: '맥동하는 보랏빛 보이드가 깔린 판' },
  ];

  /* a45 — 🎁 상자 등급별 정보 — 등급 이름 · 색 · 중복 환급 보석 */
  const RARITY = {
    common: { name: '일반', ic: '⚪', tone: 'common', refund: 15 },
    advanced: { name: '고급', ic: '🟢', tone: 'advanced', refund: 40 },
    rare: { name: '희귀', ic: '🟣', tone: 'rare', refund: 100 },
    legend: { name: '전설', ic: '🟡', tone: 'legend', refund: 250 },
    /* v2.24.0 — 🌈 크로마(CHROMA) — 전설 위 최상위 등급 (오색 무지개/크림슨 홀로그램) */
    chroma: { name: '크로마', ic: '🌈', tone: 'chroma', refund: 600 },
  };
  const RARITY_ORDER = ['common', 'advanced', 'rare', 'legend', 'chroma'];

  /* 중간 특수 족보 — 알리·독사·구붥·장붥·장사·세륙 */
  const MID_HANDS = ['알리', '독사', '구붥', '장붥', '장사', '세륙'];

  /* ---- 업적 ---- */
  function achVal(id) {
    const st = statsOf();
    const sp = st.special || {};
    const bn = st.byName || {};
    switch (id) {
      case 'play1': case 'play5': case 'play10': case 'play50': case 'play100': return st.played;
      case 'win1': case 'win3': case 'win10': case 'win30': return st.wins;
      case 'streak3': case 'streak5': case 'streak7': return st.bestStreak;
      case 'ttaengAny': return TTAENG_NAMES.reduce((s, n) => s + (bn[n] || 0), 0);
      case 'gwangAny': return GWANG_NAMES.reduce((s, n) => s + (bn[n] || 0), 0);
      case 'bankIn': return st.bankIn || 0;
      /* v2.14.0 — 통장 이자 · 신용 · 출석 · 보석 선물 */
      case 'intFirst':
      case 'int100k':
      case 'int1m':
      case 'int10m': return Math.max(0, Math.round(Number(W.bankInterestTotal) || 0));
      case 'loanClean1':
      case 'loanClean3': return Math.max(0, Math.round(Number(W.repaidCount) || 0));
      case 'bigClean': return Math.max(0, Math.round(Number(W.bigLoanClean) || 0));
      /* creditBest: 6등급 1 · 5등급 2 · 4등급 3 · 3등급 4 · 2등급 5 · 1등급 6 (아직 없으면 0) */
      case 'credit3':
      case 'credit2':
      case 'credit1': {
        const best = Math.max(0, Math.min(6, Math.round(Number(W.creditBest) || 0)));
        return best ? 7 - best : 0;
      }
      case 'attend1': return Math.max(0, Math.round(Number(W.attendTotal) || 0));
      case 'attend7': return Math.max(0, Math.round(Number(W.attendCycles) || 0));
      case 'gift1':
      case 'gift10': return Math.max(0, Math.round(Number(W.giftSentTotal) || 0));
      case 'friend1': return (W.friends || []).length;
      case 'mult2': return Math.round(capMult(myAssets()) * 100) / 100;
      case 'allin1': return st.allInWins || 0;
      case 'allinBig': return st.maxAllInWin || 0;
      case 'fiveWin': return st.fiveWins || 0;
      case 'bigpot': return st.bigPotWins || 0;
      case 'gwang38x2': return st.bestStreak38 || 0;
      case 'aliStreak2': return (st.hbest || {}).ali || 0;
      case 'ttaengStreak2': case 'ttaengStreak3': case 'ttaengStreak5': return (st.hbest || {}).ttaeng || 0;
      case 'gwangStreak2': return (st.hbest || {}).gwang || 0;
      case 'gwang38x3': return bn['38광땡'] || 0;
      case 'jabiStreak2': return st.bestJabiStreak || 0;
      case 'kill0': return st.kill0 || 0;
      case 'meongWin': return sp.gusaMeongWin || 0;
      /* v2.25.0 — 최다 연속 재경기(구사·무승부로 이어진 재경기 횟수) */
      case 'rematch3': return Math.max(0, Math.round(Number(W.rematchBest) || 0));
      case 'gwang38': return bn['38광땡'] || 0;
      case 'gwang18': return (bn['13광땡'] || 0) + (bn['18광땡'] || 0);
      case 'ttaeng': return bn['장땡'] || 0;
      case 'mid10': return MID_HANDS.reduce((s, n) => s + (bn[n] || 0), 0);
      case 'jabi': return Math.max(sp.jabiWin || 0, st.jabiHit || 0);
      case 'amhaeng': return Math.max(sp.amhaengWin || 0, st.amhaengHit || 0);
      case 'gusa': return sp.gusa || 0;
      case 'gusawin': return sp.gusaWin || 0;
      case 'foldwin': return st.byFoldWins || 0;
      case 'bigwin': return st.maxWin || 0;
      case 'rich1m': return myAssets() >= 1000000 ? 1 : 0;
      case 'rich10m': return myAssets() >= 10000000 ? 1 : 0;
      case 'rich100m': return myAssets() >= 100000000 ? 1 : 0;
      case 'dressup': return dressupDone() ? 1 : 0;
      case 'boss1': case 'boss2': case 'boss3': case 'boss4': case 'boss5': case 'boss6':
        return bossCleared().indexOf(Number(id.slice(4))) >= 0 ? 1 : 0;
      case 'bossAll': return bossCleared().length >= BOSS_STAGES.length ? 1 : 0;
      case 'rescue': return progOf().rescue ? 1 : 0;
      /* v2.16.0 — 숙련(Ch.2) · 고수(Ch.3) · 전설(Ch.4) 신규 업적 판정 */
      case 'credit6': return W.creditBadEver ? 1 : 0;
      case 'creditRecover': return W.creditRecovered ? 1 : 0;
      case 'bluffWin': return st.bluffWins || 0;
      case 'emoteWin3': return st.emoteWinCount || 0;
      case 'cliffRevive': return Math.max(0, Math.round(Number(W.cliffRevives) || 0));
      case 'bigDeposit': return Math.max(0, Math.round(Number(W.bigDeposits) || 0));
      case 'gemSanta': return Math.max(0, Math.round(Number(W.gemSantaDays) || 0));
      case 'allinStreak3': return st.bestAllinStreak || 0;
      case 'bossSpecial': return st.bossSpecialWins || 0;
      case 'aggroPot': return st.aggroPotWins || 0;
      case 'callAllinWin': return st.callAllinWins || 0;
      case 'secretEmote3': return secretOwnedCount();
      case 'dailyMillion': return W.dailyMillionDone ? 1 : 0;
      case 'noLoss10': return st.bestNoLoss || 0;
      case 'clutch10x': return st.clutch10Wins || 0;
      default: return 0;
    }
  }
  /* 땡·광땡 이름 — '첫 땡 · 첫 광땡' 업적의 합계를 낸다 */
  const TTAENG_NAMES = ['장땡', '9땡', '8땡', '7땡', '6땡', '5땡', '4땡', '3땡', '2땡', '1땡'];
  const GWANG_NAMES = ['38광땡', '18광땡', '13광땡'];
  /* 업적으로 연 장식(자유 해금이 아닌 것) 또는 챕터 보상 장식을 장착했는가 */
  function dressupDone() {
    const c = cosOf();
    const items = [
      AVATARS.find((a) => a.id === c.av),
      FRAMES.find((a) => a.id === c.fr),
      TITLES.find((t) => t.id === c.ti),
    ];
    return items.some((it) => !!(it && ((it.req && !it.free) || it.ch || it.chain)));
  }
  /* ---- 업적 챕터 (a42) ----
     Chapter 1 입문(쉬움) · 2 숙련(보통 I) · 3 고수(보통 II) · 4 전설(어려움)
     챕터를 모두 깨면 챕터 보상(많은 쩐 + 전용 희귀 꾸미기)을 한 번 받는다. */
  const ACH_CH = [
    { n: 1, ic: '🌱', name: '입문', lv: '쉬움', tone: 'easy', chips: 50000, gm: 20, cos: { fr: 'f10', ti: 't15' }, note: '처음 섯다를 잡는 사람이 하루 안에 깨는 것들' },
    { n: 2, ic: '⚔️', name: '숙련', lv: '보통 I', tone: 'mid1', chips: 150000, gm: 35, cos: { av: 'a12', fr: 'f11' }, note: '베팅과 족보가 손에 붙는 단계' },
    { n: 3, ic: '🏹', name: '고수', lv: '보통 II', tone: 'mid2', chips: 300000, gm: 60, cos: { ti: 't16', fr: 'f12' }, note: '족보·보스·다인전을 넘나드는 단계' },
    { n: 4, ic: '👑', name: '전설', lv: '어려움', tone: 'hard', chips: 500000, gm: 100, cos: { av: 'a13', fr: 'f13', ti: 't17' }, note: '한 번 나오기 힘든 판을 실제로 잡아야 하는 단계' },
    /* v2.21.0 — Chapter 5 누적: 계열별 체인 업적 전용 탭 (챕터 올클리어 보상 없음 · 진행도만 따로 센다) */
    { n: 5, ic: '📜', name: '누적', lv: '체인', tone: 'chain', chips: 0, gm: 0, cos: {}, chain: true, note: '한 칸이 한 계열 — 단계를 받으면 다음 단계가 바로 열립니다' },
  ];
  const ACH = [
    /* ── Chapter 1 · 입문 (쉬움) ── */
    { id: 'play1', ch: 1, ic: '🎬', name: '첫 판', desc: '아무 모드에서나 한 판을 치릅니다', goal: 1, chips: 5000, gm: 2 },
    { id: 'win1', ch: 1, ic: '🥇', name: '첫 승리', desc: '한 판을 이깁니다', goal: 1, chips: 8000, gm: 3, reward: '칭호 「첫 승」 · 아바타 호랑이' },
    { id: 'play5', ch: 1, ic: '🃏', name: '5판 플레이', desc: '모든 모드 합쳐 5판', goal: 5, chips: 5000, gm: 2 },
    { id: 'win3', ch: 1, ic: '🎖️', name: '3승', desc: '누적 3승', goal: 3, chips: 8000, gm: 3 },
    { id: 'play10', ch: 1, ic: '🎴', name: '10판 플레이', desc: '모든 모드 합쳐 10판', goal: 10, chips: 10000, gm: 3, reward: '테두리 청동 · 아바타 여우' },
    { id: 'ttaengAny', ch: 1, ic: '💠', name: '첫 땡', desc: '땡(같은 월 두 장)으로 한 판 승리', goal: 1, chips: 8000, gm: 3 },
    { id: 'gwangAny', ch: 1, ic: '✨', name: '첫 광땡', desc: '13·18·38광땡 중 하나로 한 판 승리', goal: 1, chips: 10000, gm: 3 },
    { id: 'bankIn', ch: 1, ic: '🏦', name: '통장 입금', desc: '홈 통장에 쩐을 한 번 넣어 봅니다', goal: 1, chips: 5000, gm: 2 },
    /* v2.14.0 — 새 시스템 연계 업적 (통장 이자 · 출석 · 보석 선물 · 신용) */
    { id: 'intFirst', ch: 1, ic: '💰', name: '첫 예금 이자', desc: '통장에 넣어 둔 쩐으로 이자를 한 번 받습니다', goal: 1, chips: 8000, gm: 3, reward: '칭호 「예금주」' },
    { id: 'attend1', ch: 1, ic: '📅', name: '첫 출석', desc: '7일 출석표에서 하루를 출석합니다', goal: 1, chips: 5000, gm: 2 },
    { id: 'gift1', ch: 1, ic: '🎁', name: '첫 보석 선물', desc: '친구에게 💎 보석을 한 번 선물합니다', goal: 1, chips: 5000, gm: 2 },
    { id: 'friend1', ch: 1, ic: '👥', name: '친구 추가', desc: '친구를 한 명 맺습니다', goal: 1, chips: 5000, gm: 2 },
    { id: 'dressup', ch: 1, ic: '🎩', name: '꾸미기 장착', desc: '업적으로 연 아바타·테두리·칭호를 장착', goal: 1, chips: 5000, gm: 3, reward: '칭호 「멋쟁이」' },

    /* ── Chapter 2 · 숙련 (보통 I) ── */
    { id: 'win10', ch: 2, ic: '✌️', name: '10승', desc: '누적 10승', goal: 10, chips: 20000, gm: 6, reward: '칭호 「열 번의 승리」' },
    { id: 'streak3', ch: 2, ic: '⚡', name: '3연승', desc: '3판 연속 승리', goal: 3, chips: 20000, gm: 7, reward: '테두리 황금 · 아바타 악마' },
    { id: 'play50', ch: 2, ic: '🎯', name: '50판 플레이', desc: '모든 모드 합쳐 50판', goal: 50, chips: 20000, gm: 6, reward: '테두리 무쇠' },
    { id: 'boss1', ch: 2, ic: '①', name: '1단계 보스 클리어', desc: '입장료 20,000쩐 · 첫 관문', goal: 1, chips: 25000, gm: 7, reward: '칭호 「첫 관문」' },
    { id: 'boss2', ch: 2, ic: '②', name: '2단계 보스 클리어', desc: '입장료 50,000쩐', goal: 1, chips: 30000, gm: 8, reward: '아바타 용' },
    { id: 'gusa', ch: 2, ic: '🔄', name: '구사 뒤집기', desc: '구사로 판을 재경기로 넘깁니다', goal: 1, chips: 25000, gm: 7, reward: '테두리 보랏빛 · 칭호 「구사 명인」' },
    { id: 'mult2', ch: 2, ic: '📈', name: '자본 2배', desc: '손+통장이 계정 기준 자본의 2배가 됩니다', goal: 2, chips: 25000, gm: 6 },
    { id: 'allin1', ch: 2, ic: '💣', name: '올인 승리', desc: '올인한 판에서 이깁니다', goal: 1, chips: 25000, gm: 7 },
    { id: 'ttaeng', ch: 2, ic: '💎', name: '장땡 승리', desc: '장땡으로 한 판 승리', goal: 1, chips: 30000, gm: 8, reward: '테두리 은빛' },
    { id: 'ttaengStreak2', ch: 2, ic: '💠', name: '땡 2연속 승리', desc: '땡(같은 월 두 장)으로 2판 연속 승리', goal: 2, chips: 30000, gm: 8 },
    { id: 'foldwin', ch: 2, ic: '🤝', name: '기권승 5회', desc: '모두 다이해서 이기는 판 5번', goal: 5, chips: 20000, gm: 6 },
    /* v2.14.0 — 금융 업적 */
    { id: 'int100k', ch: 2, ic: '💵', name: '이자 10만 쩐', desc: '통장 이자로 누적 10만 쩐을 법니다', goal: 100000, chips: 25000, gm: 6 },
    { id: 'loanClean1', ch: 2, ic: '✅', name: '첫 정상 상환', desc: '대출을 기한 안에 모두 갚습니다', goal: 1, chips: 25000, gm: 7, reward: '칭호 「신용의 시작」' },
    { id: 'credit3', ch: 2, ic: '💳', name: '신용 3등급', desc: '신용 점수를 올려 3등급(양호)에 닿습니다', goal: 4, chips: 30000, gm: 8 },
    /* v2.16.0 — 숙련(Ch.2) 신규 업적 7종: 상황·경험 기반 */
    { id: 'credit6', ch: 2, ic: '📉', name: '신용불량자 되기', desc: '신용등급이 6등급(신용불량)까지 떨어집니다', goal: 1, chips: 25000, gm: 6 },
    { id: 'creditRecover', ch: 2, ic: '🩹', name: '신용 회복', desc: '신용불량을 겪은 뒤 대출을 완납하고 4등급 이상으로 복귀합니다', goal: 1, chips: 35000, gm: 10 },
    { id: 'bluffWin', ch: 2, ic: '🎭', name: '블러핑의 달인', desc: '망통·1끗 약한 패로 모두를 다이시켜 승리합니다', goal: 1, chips: 30000, gm: 8 },
    { id: 'emoteWin3', ch: 2, ic: '😎', name: '임티 심리전', desc: '한 판에서 이모티콘을 3번 이상 보내고 승리합니다', goal: 1, chips: 25000, gm: 7 },
    { id: 'cliffRevive', ch: 2, ic: '🧗', name: '벼랑 끝 부활', desc: '보유 자산이 5,000쩐 이하로 떨어졌다가 10만 쩐 이상 복구합니다', goal: 1, chips: 40000, gm: 10 },
    { id: 'bigDeposit', ch: 2, ic: '🏦', name: '큰손 입금', desc: '통장에 한 번에 50만 쩐 이상 입금합니다', goal: 1, chips: 30000, gm: 8 },
    { id: 'gemSanta', ch: 2, ic: '😇', name: '보석 나눔 천사', desc: '하루에 친구 3명에게 💎 보석을 선물합니다', goal: 1, chips: 30000, gm: 10 },

    /* ── Chapter 3 · 고수 (보통 II) ── */
    { id: 'win30', ch: 3, ic: '🏆', name: '30승', desc: '누적 30승', goal: 30, chips: 45000, gm: 12, reward: '아바타 사자' },
    { id: 'streak5', ch: 3, ic: '🔥', name: '5연승', desc: '5판 연속 승리', goal: 5, chips: 50000, gm: 15, reward: '칭호 「연승의 화신」 · 아바타 불꽃' },
    { id: 'play100', ch: 3, ic: '🏅', name: '100판 플레이', desc: '모든 모드 합쳐 100판', goal: 100, chips: 40000, gm: 10, reward: '아바타 외계인' },
    { id: 'boss3', ch: 3, ic: '③', name: '3단계 보스 클리어', desc: '입장료 150,000쩐', goal: 1, chips: 45000, gm: 14, reward: '칭호 「보스 헌터」' },
    { id: 'boss4', ch: 3, ic: '④', name: '4단계 보스 클리어', desc: '입장료 400,000쩐 · 보스 자금 1.5배', goal: 1, chips: 55000, gm: 16, reward: '테두리 핏빛' },
    { id: 'gwang38', ch: 3, ic: '🌟', name: '38광땡 승리', desc: '38광땡으로 한 판 승리', goal: 1, chips: 50000, gm: 18, reward: '아바타 광대 · 칭호 「광땡 사냥꾼」' },
    { id: 'gwang18', ch: 3, ic: '💫', name: '1·3 · 1·8 광땡 승리', desc: '13광땡이나 18광땡으로 한 판 승리', goal: 1, chips: 50000, gm: 15 },
    { id: 'mid10', ch: 3, ic: '🃏', name: '특수 족보 10승', desc: '알리·독사·구붥·장붥·장사·세륙으로 10승', goal: 10, chips: 50000, gm: 14, reward: '칭호 「족보 장인」' },
    { id: 'jabi', ch: 3, ic: '🪝', name: '땡잡이 적중', desc: '땡잡이로 땡을 잡아 이깁니다', goal: 1, chips: 50000, gm: 16 },
    { id: 'gusawin', ch: 3, ic: '♻️', name: '재경기 승리', desc: '구사·멍텅구리 구사로 엎은 판을 이깁니다', goal: 1, chips: 45000, gm: 13, reward: '칭호 「판을 뒤집은 자」' },
    { id: 'fiveWin', ch: 3, ic: '🖐️', name: '5인전 승리', desc: '5명이 앉은 판에서 승리', goal: 1, chips: 55000, gm: 14 },
    { id: 'bigpot', ch: 3, ic: '🪙', name: '큰 판 승리', desc: '판돈 300,000쩐 이상인 판에서 승리', goal: 1, chips: 50000, gm: 13 },
    { id: 'aliStreak2', ch: 3, ic: '🅰️', name: '알리 2연속 승리', desc: '알리(1+2)로 2판 연속 승리', goal: 2, chips: 50000, gm: 15 },
    { id: 'ttaengStreak3', ch: 3, ic: '🌀', name: '땡 3연속 승리', desc: '땡으로 3판 연속 승리', goal: 3, chips: 60000, gm: 16 },
    { id: 'gwangStreak2', ch: 3, ic: '🌈', name: '광땡 2연속 승리', desc: '13·18·38광땡으로 2판 연속 승리', goal: 2, chips: 60000, gm: 18 },
    /* v2.14.0 — 금융·출석·친구 업적 */
    { id: 'int1m', ch: 3, ic: '💴', name: '이자 100만 쩐', desc: '통장 이자로 누적 100만 쩐을 법니다', goal: 1000000, chips: 60000, gm: 14 },
    { id: 'loanClean3', ch: 3, ic: '🔁', name: '정상 상환 3회', desc: '대출을 기한 안에 모두 갚기를 3번', goal: 3, chips: 60000, gm: 14, reward: '칭호 「신용 우수자」' },
    { id: 'credit2', ch: 3, ic: '🏅', name: '신용 2등급', desc: '신용 점수를 올려 2등급(우량)에 닿습니다', goal: 5, chips: 70000, gm: 16 },
    { id: 'attend7', ch: 3, ic: '🗓️', name: '7일 출석 완주', desc: '7일 출석을 한 바퀴 다 채웁니다', goal: 1, chips: 70000, gm: 16, reward: '칭호 「개근왕」' },
    { id: 'gift10', ch: 3, ic: '💞', name: '보석 선물 10번', desc: '친구에게 💎 보석을 10번 선물합니다', goal: 10, chips: 80000, gm: 18 },
    /* v2.16.0 — 고수(Ch.3) 신규 업적 7종: 상황·경험 기반 */
    { id: 'allinStreak3', ch: 3, ic: '♠️', name: '3연속 올인 승리', desc: '올인 베팅으로 3판 연속 승리합니다', goal: 3, chips: 80000, gm: 18 },
    { id: 'bossSpecial', ch: 3, ic: '🗡️', name: '특수패 보스 사냥', desc: '보스전에서 암행어사·땡잡이 적중으로 승리합니다', goal: 1, chips: 70000, gm: 16 },
    { id: 'aggroPot', ch: 3, ic: '🔥', name: '하프·따당의 미학', desc: '체크·콜 없이 공격 베팅만으로 20만 쩐 이상 판을 승리합니다', goal: 1, chips: 80000, gm: 16 },
    { id: 'callAllinWin', ch: 3, ic: '🥊', name: '올인 받아치기', desc: '상대의 올인에 맞서 쇼다운으로 승리합니다', goal: 1, chips: 70000, gm: 15 },
    { id: 'secretEmote3', ch: 3, ic: '🤫', name: '비밀 수집가', desc: '비밀 이모티콘을 3종 이상 보유합니다', goal: 3, chips: 90000, gm: 20 },
    { id: 'dailyMillion', ch: 3, ic: '📈', name: '일일 백만장자', desc: '오늘 순자산을 100만 쩐 이상 늘립니다', goal: 1, chips: 80000, gm: 16 },
    { id: 'noLoss10', ch: 3, ic: '🛡️', name: '무패 행진 10판', desc: '10판 연속으로 지지 않고 버팁니다 (무승부 포함)', goal: 10, chips: 70000, gm: 14 },

    /* ── Chapter 4 · 전설 (어려움) ── */
    { id: 'gwang38x2', ch: 4, ic: '🌠', name: '연속 3·8광땡', desc: '38광땡으로 2판 연속 승리', goal: 2, chips: 200000, gm: 28 },
    { id: 'ttaengStreak5', ch: 4, ic: '👑', name: '땡으로 5연속 승리', desc: '땡으로 5판을 내리 이깁니다', goal: 5, chips: 250000, gm: 40, reward: '칭호 「땡의 지배자」' },
    { id: 'amhaeng', ch: 4, ic: '🕵️', name: '암행어사 적중', desc: '암행어사로 상대 광땡을 잡아 이깁니다', goal: 1, chips: 120000, gm: 30 },
    { id: 'jabiStreak2', ch: 4, ic: '🪝', name: '연속 땡잡이 적중', desc: '땡잡이 적중으로 2판 연속 승리', goal: 2, chips: 150000, gm: 28 },
    { id: 'kill0', ch: 4, ic: '🩹', name: '1끗으로 0끗 이기기', desc: '내 1끗으로 상대 망통(0끗)을 꺾고 승리', goal: 1, chips: 130000, gm: 25 },
    { id: 'boss5', ch: 4, ic: '⑤', name: '5단계 보스 클리어', desc: '입장료 700,000쩐 · 보스 자금 2배', goal: 1, chips: 150000, gm: 26, reward: '테두리 용비늘' },
    { id: 'boss6', ch: 4, ic: '⑥', name: '6단계 최종 보스 클리어', desc: '입장료 1,000,000쩐 · 보스 자금 2배', goal: 1, chips: 200000, gm: 30, reward: '칭호 「최종 격파자」' },
    { id: 'bossAll', ch: 4, ic: '🏆', name: '보스 올클리어', desc: '1~6단계 보스를 모두 격파', goal: 1, chips: 200000, gm: 34, reward: '아바타 왕관 · 테두리 무지개 · 칭호 「정상」' },
    { id: 'streak7', ch: 4, ic: '🚀', name: '7연승', desc: '7판 연속 승리', goal: 7, chips: 120000, gm: 24, reward: '아바타 해골' },
    { id: 'gwang38x3', ch: 4, ic: '🌟', name: '38광땡 3회 승리', desc: '38광땡으로 3판 승리', goal: 3, chips: 150000, gm: 26 },
    { id: 'allinBig', ch: 4, ic: '☄️', name: '초특급 올인 승리', desc: '올인 승리로 한 판에 500,000쩐 이상 법니다', goal: 500000, chips: 150000, gm: 25 },
    { id: 'meongWin', ch: 4, ic: '🌀', name: '멍텅구리 구사 역전승', desc: '멍텅구리 구사로 판을 엎고 그 재경기를 이깁니다', goal: 1, chips: 150000, gm: 26 },
    /* v2.25.0 — 👑 전설: 한 판 안에서 구사·멍텅구리 구사·무승부로 재경기가 3번 연속 이어짐 */
    { id: 'rematch3', ch: 4, ic: '♻️', name: '삼연재경', desc: '한 판에서 구사·멍텅구리 구사나 무승부로 재경기가 3번 연속 이어집니다 (1차 → 2차 → 3차 재경기)', goal: 3, chips: 250000, gm: 30, reward: '칭호 「재경기의 신」' },
    { id: 'bigwin', ch: 4, ic: '💥', name: '한 판 대박', desc: '한 판에 500,000쩐 넘게 땁니다', goal: 500000, chips: 120000, gm: 22, reward: '칭호 「큰손」' },
    { id: 'rich10m', ch: 4, ic: '🏦', name: '1,000만 쩐', desc: '손+통장 합쳐 1,000만 쩐', goal: 1, chips: 120000, gm: 22, reward: '아바타 신사' },
    { id: 'rich100m', ch: 4, ic: '💰', name: '1억 쩐', desc: '손+통장 합쳐 1억 쩐', goal: 1, chips: 200000, gm: 30 },
    { id: 'rescue', ch: 4, ic: '🪂', name: '최종 문턱 구제', desc: '6단계 보스에게 한 번 넘어지면 열립니다', goal: 1, chips: 0, gm: 22, reward: '칭호 「살아난 자」 · 구제금 100만 쩐은 보스전에서 지급' },
    /* v2.14.0 — 금융 최상위 업적 */
    { id: 'int10m', ch: 4, ic: '🏦', name: '이자 1,000만 쩐', desc: '통장 이자로 누적 1,000만 쩐을 법니다', goal: 10000000, chips: 150000, gm: 26, reward: '칭호 「이자의 지배자」' },
    { id: 'credit1', ch: 4, ic: '👑', name: '신용 1등급', desc: '신용 점수를 올려 1등급(최우량)에 닿습니다', goal: 6, chips: 180000, gm: 30, reward: '칭호 「최우량 신용」' },
    { id: 'bigClean', ch: 4, ic: '💎', name: '고액 무연체 완납', desc: '50만 쩐 이상 고액 대출을 연체 없이 완납합니다', goal: 1, chips: 150000, gm: 26 },
    /* v2.16.0 — 전설(Ch.4) 최고 희귀 업적: 보스전 10배 자금 차이 역전 승리 */
    { id: 'clutch10x', ch: 4, ic: '🔱', name: '10배 역전의 신', desc: '보스전에서 보스 자금이 내 자금의 10배 이상이던 순간을 넘어 보스 파산 승리', goal: 1, chips: 1500000, gm: 60, reward: '반짝이는 칭호 「✨ 10배 역전의 신」' },
  ];

  /* =========================================================
     v2.21.0 — 🔗 누적 체인 업적 (Chapter 5 · 누적)
     · 한 칸(카드)이 한 계열이다. 단계를 달성해 보상을 받으면 그 자리에서
       바로 다음 단계 목표가 열리고, 이미 조건을 넘겨 두었으면 수령 즉시
       다음 단계도 이어서 받을 수 있다(연달아 수령).
     · 칸을 단계 수만큼 늘리지 않으므로 업적 목록은 그대로 짧다.
     · 수령 기록은 기존 기록(W.achRw · W.gemRw)을 그대로 쓰되 열쇠를
       「계열id#단계」로 둔다 — 기존 단발 업적 기록과 섞이지 않는다.
     · 누적 값은 이미 쌓여 있는 통계(stats · W.attendTotal 등)에서 읽으므로
       예전부터 쌓아 둔 계정도 그대로 소급 반영된다.
     · 챕터 올클리어 조건은 기존 1~4챕터(단발 업적)만 본다 — 누적 계열은
       별도 탭이라 챕터 보상이 막히거나 왜곡되지 않는다.
     ========================================================= */
  const ACH_CHAIN_TAB = 5;
  const ACH_CHAIN = [
    {
      id: 'clPlay', ic: '🎴', name: '총 플레이', desc: '모든 모드 합쳐 누적 판 수', unit: '판',
      val: () => statsOf().played,
      stages: [
        { g: 10, chips: 6000, gm: 2 },
        { g: 50, chips: 12000, gm: 3 },
        { g: 150, chips: 25000, gm: 5 },
        { g: 400, chips: 60000, gm: 8 },
        { g: 700, chips: 150000, gm: 12 },
        { g: 1000, chips: 500000, gm: 25, reward: '칭호 「천판의 주인」' },
      ],
    },
    {
      id: 'clWin', ic: '🥇', name: '총 승리', desc: '누적 승리 횟수', unit: '승',
      val: () => statsOf().wins,
      stages: [
        { g: 5, chips: 8000, gm: 3 },
        { g: 25, chips: 20000, gm: 5 },
        { g: 80, chips: 50000, gm: 8 },
        { g: 200, chips: 120000, gm: 12 },
        { g: 400, chips: 300000, gm: 20 },
        { g: 600, chips: 700000, gm: 40, reward: '칭호 「누적의 지배자」' },
      ],
    },
    {
      id: 'clGain', ic: '💰', name: '누적 획득 쩐', desc: '판에서 딴 돈을 모두 합친 순이익', unit: '쩐',
      val: () => Math.max(0, statsOf().profit),
      stages: [
        { g: 100000, chips: 10000, gm: 3 },
        { g: 1000000, chips: 25000, gm: 5 },
        { g: 5000000, chips: 60000, gm: 8 },
        { g: 20000000, chips: 180000, gm: 12 },
        { g: 100000000, chips: 400000, gm: 20 },
        { g: 500000000, chips: 1000000, gm: 50, reward: '칭호 「대승부사」' },
      ],
    },
    {
      id: 'clAllin', ic: '💣', name: '올인 승리', desc: '올인한 판에서 이긴 횟수', unit: '회',
      val: () => statsOf().allInWins,
      stages: [
        { g: 3, chips: 10000, gm: 3 },
        { g: 15, chips: 30000, gm: 5 },
        { g: 50, chips: 80000, gm: 8 },
        { g: 150, chips: 200000, gm: 14 },
        { g: 300, chips: 450000, gm: 24, reward: '칭호 「올인의 화신」' },
      ],
    },
    {
      id: 'clTtaeng', ic: '💠', name: '땡 이상 족보', desc: '땡(같은 월 두 장) 이상으로 이긴 판', unit: '승',
      val: () => chainHandSum(TTAENG_NAMES),
      stages: [
        { g: 3, chips: 8000, gm: 3 },
        { g: 15, chips: 25000, gm: 5 },
        { g: 50, chips: 70000, gm: 8 },
        { g: 150, chips: 180000, gm: 12 },
        { g: 300, chips: 400000, gm: 22 },
      ],
    },
    {
      id: 'clSpecial', ic: '🕵️', name: '특수패 발동', desc: '암행어사 · 땡잡이 · 구사를 쓴 횟수', unit: '회',
      val: () => chainSpecialSum(),
      stages: [
        { g: 1, chips: 10000, gm: 3 },
        { g: 5, chips: 25000, gm: 5 },
        { g: 15, chips: 70000, gm: 8 },
        { g: 40, chips: 180000, gm: 12 },
        { g: 100, chips: 420000, gm: 22 },
      ],
    },
    {
      id: 'clGwang', ic: '🌟', name: '광땡 승리', desc: '13 · 18 · 38광땡으로 이긴 판', unit: '승',
      val: () => chainHandSum(GWANG_NAMES),
      stages: [
        { g: 1, chips: 12000, gm: 4 },
        { g: 5, chips: 30000, gm: 6 },
        { g: 20, chips: 90000, gm: 10 },
        { g: 50, chips: 220000, gm: 16 },
        { g: 120, chips: 500000, gm: 28 },
      ],
    },
    {
      id: 'clBoss', ic: '🗡️', name: '보스전 격파', desc: '보스전에서 이긴 판', unit: '승',
      val: () => (statsOf().boss || {}).wins,
      stages: [
        { g: 1, chips: 15000, gm: 4 },
        { g: 5, chips: 40000, gm: 6 },
        { g: 15, chips: 100000, gm: 10 },
        { g: 40, chips: 250000, gm: 16 },
        { g: 100, chips: 600000, gm: 30 },
      ],
    },
    {
      id: 'clAttend', ic: '📅', name: '누적 출석', desc: '7일 출석표에서 채운 날 수', unit: '일',
      val: () => W.attendTotal,
      stages: [
        { g: 1, chips: 5000, gm: 2 },
        { g: 3, chips: 12000, gm: 3 },
        { g: 7, chips: 30000, gm: 5 },
        { g: 15, chips: 70000, gm: 8 },
        { g: 30, chips: 180000, gm: 14 },
      ],
    },
    {
      id: 'clGift', ic: '💎', name: '보석 선물', desc: '친구에게 보낸 💎 보석 수', unit: '회',
      val: () => W.giftSentTotal,
      stages: [
        { g: 1, chips: 6000, gm: 2 },
        { g: 5, chips: 15000, gm: 3 },
        { g: 10, chips: 35000, gm: 5 },
        { g: 30, chips: 90000, gm: 9 },
        { g: 60, chips: 220000, gm: 16 },
      ],
    },
    {
      id: 'clBank', ic: '🏦', name: '통장 이자', desc: '통장에 넣어 둔 쩐으로 번 이자 누계', unit: '쩐',
      val: () => W.bankInterestTotal,
      stages: [
        { g: 10000, chips: 6000, gm: 2 },
        { g: 100000, chips: 18000, gm: 4 },
        { g: 1000000, chips: 50000, gm: 7 },
        { g: 5000000, chips: 150000, gm: 11 },
        { g: 20000000, chips: 380000, gm: 18 },
      ],
    },
    {
      id: 'clSpend', ic: '🛒', name: '상점 소비', desc: '상점·상자에서 쓴 쩐의 누계 (되판 돈은 빼지 않는다)', unit: '쩐',
      /* v2.25.0 — W.spentMoney 는 구매할 때마다 쌓이는 실제 소비 누계다.
         예전부터 산 기록도 그대로 소급 반영된다(이미 쌓여 있는 값). */
      val: () => W.spentMoney,
      stages: [
        { g: 100000, chips: 8000, gm: 3 },
        { g: 1000000, chips: 25000, gm: 5 },
        { g: 10000000, chips: 70000, gm: 8 },
        { g: 50000000, chips: 200000, gm: 14 },
        { g: 100000000, chips: 500000, gm: 24, reward: '칭호 「소비의 제왕」' },
      ],
    },
    {
      id: 'clTime', ic: '⏱️', name: '플레이 시간', desc: '앱을 켜 두고 섯다를 한 시간', unit: '',
      val: () => Math.max(0, Math.round(Number(W.playSec) || 0) + (PLAY.sec || 0)),
      show: (v) => fmtPlay(v),
      stages: [
        { g: 3600, chips: 8000, gm: 3 },
        { g: 18000, chips: 25000, gm: 5 },
        { g: 54000, chips: 60000, gm: 8 },
        { g: 144000, chips: 150000, gm: 12 },
        { g: 360000, chips: 350000, gm: 20, reward: '칭호 「연대기」' },
      ],
    },
  ];
  /** 족보 이름 묶음의 승리 합계 — 누적 땡·광땡 계열이 본다 */
  function chainHandSum(names) {
    const bn = statsOf().byName || {};
    return (names || []).reduce((s, n) => s + (Math.max(0, Number(bn[n]) || 0)), 0);
  }
  /** 특수패(암행어사·땡잡이·구사) 발동 합계 — 멍텅구리 구사는 구사에 포함되므로 따로 더하지 않는다 */
  function chainSpecialSum() {
    const sp = statsOf().special || {};
    return Math.max(0, Math.round(Number(sp.jabi) || 0))
      + Math.max(0, Math.round(Number(sp.amhaeng) || 0))
      + Math.max(0, Math.round(Number(sp.gusa) || 0));
  }
  /** 단계 열쇠 — 기존 수령 기록(W.achRw · W.gemRw)에 그대로 담는다 */
  function chainKey(c, i) { return `${c.id}#${Number(i) + 1}`; }
  function chainStageClaimed(c, i) {
    const k = chainKey(c, i);
    return !!(((W.achRw || {})[k]) || ((W.gemRw || {})[k]));
  }
  /** 계열의 지금 누적 값 */
  function chainStat(c) {
    try { return Math.max(0, Math.round(Number(c.val()) || 0)); } catch (e) { return 0; }
  }
  /** 누적 값 표시 — 시간 계열은 「1시간 20분」처럼 */
  function chainValText(c, v) {
    const n = Math.max(0, Math.round(Number(v) || 0));
    if (typeof c.show === 'function') { try { return c.show(n); } catch (e) { /* ignore */ } }
    return fmt(n) + (c.unit || '');
  }
  /** 카드 안 좁은 자리에 쓰는 짧은 표시 — 100만 이상은 「320만쩐」 */
  function chainValShort(c, v) {
    const n = Math.max(0, Math.round(Number(v) || 0));
    if (typeof c.show === 'function') return chainValText(c, n);
    return (n >= 1000000 ? fmtShort(n) : fmt(n)) + (c.unit || '');
  }
  /** 계열 하나의 지금 상태 — 지금 단계 · 받은 단계 수 · 다음 단계 */
  function chainRow(c) {
    const n = c.stages.length;
    let idx = 0;
    while (idx < n && chainStageClaimed(c, idx)) idx++;
    const cur = chainStat(c);
    const allClaimed = idx >= n;
    const si = allClaimed ? n - 1 : idx;
    const st = c.stages[si] || { g: 1, chips: 0, gm: 0 };
    const goal = Math.max(1, Math.round(Number(st.g) || 1));
    const reached = cur >= goal;
    const next = allClaimed ? null : (c.stages[si + 1] || null);
    return {
      c, id: c.id, ic: c.ic, name: c.name, desc: c.desc, unit: c.unit || '', stages: n,
      idx: si, stageNo: si + 1, claimed: idx, allClaimed, cur, goal, reached, next,
      chips: Math.round((Number(st.chips) || 0) * achBoost()), gm: Math.max(0, Math.round(Number(st.gm) || 0)),
      reward: st.reward || '',
      can: !allClaimed && reached,
      pct: Math.max(0, Math.min(100, Math.round((cur / goal) * 100))),
      nextGoal: next ? Math.max(1, Math.round(Number(next.g) || 1)) : 0,
      nextReward: next ? { chips: Math.round((Number(next.chips) || 0) * achBoost()), gm: Math.max(0, Math.round(Number(next.gm) || 0)), reward: next.reward || '' } : null,
    };
  }
  /** 누적 탭 전체 진행도 — 계열 수 · 받은 단계 · 완주 계열 */
  function chainTotals() {
    let total = 0, claimed = 0, doneChains = 0, open = 0;
    ACH_CHAIN.forEach((c) => {
      const r = chainRow(c);
      total += c.stages.length;
      claimed += r.claimed;
      if (r.allClaimed) doneChains++;
      if (r.can) open++;
    });
    return { total, claimed, doneChains, open, chains: ACH_CHAIN.length };
  }
  /** 지금 받을 수 있는 누적 보상 단계 수 — 빨간 배지와 「모두 받기」가 함께 본다
     (계열 수가 아니라 「받을 수 있는 단계」 수 — 한 번에 받는 건수와 정확히 같은 숫자) */
  function chainClaimableN() {
    let n = 0;
    ACH_CHAIN.forEach((c) => {
      const cur = chainStat(c);
      let i = 0;
      while (i < c.stages.length && chainStageClaimed(c, i)) i++;
      for (; i < c.stages.length; i += 1) {
        if (cur >= Math.max(1, Math.round(Number(c.stages[i].g) || 1))) n += 1;
        else break;
      }
    });
    return n;
  }
  /** 꾸미기 해금 판정 — 계열의 n단계 목표를 넘겼는가(수령 여부와 무관) */
  function chainStageDone(id, st) {
    const c = ACH_CHAIN.find((x) => x.id === id);
    if (!c) return false;
    const i = Math.max(0, Math.min(c.stages.length - 1, (Math.round(Number(st) || 1) - 1)));
    return chainStat(c) >= Math.max(1, Math.round(Number(c.stages[i].g) || 1));
  }
  /** 보상 문구에 적힌 꾸미기 개수 — 「칭호 「천판의 주인」」 → { ti: 1 } */
  function cosCountOfText(txt) {
    const t = String(txt || '');
    const cnt = (re) => (t.match(re) || []).length;
    return { ti: cnt(/칭호/g), av: cnt(/아바타/g), fr: cnt(/테두리/g), bd: cnt(/배경/g), nt: cnt(/이름표/g) };
  }
  /** 누적 단계 하나 수령 — 그 자리에서 다음 단계가 열린다 */
  function chainClaimStage(c, row) {
    const r = row || chainRow(c);
    if (r.allClaimed) return { err: '이미 모든 단계를 받았습니다', already: true };
    if (!r.reached) return { err: `아직 조건을 못 채웠습니다 — ${chainValText(c, r.cur)} / ${chainValText(c, r.goal)}` };
    const st = c.stages[r.idx];
    if (!W.achRw || typeof W.achRw !== 'object') W.achRw = {};
    if (!W.gemRw || typeof W.gemRw !== 'object') W.gemRw = {};
    const key = chainKey(c, r.idx);
    let chips = 0, gems = 0;
    W.achRw[key] = Date.now();
    chips = payRewardChips(Math.round((Number(st.chips) || 0) * achBoost()));
    if (Math.max(0, Math.round(Number(st.gm) || 0)) > 0) {
      W.gemRw[key] = Date.now();
      gems = payGems(Math.max(0, Math.round(Number(st.gm) || 0)));
    }
    /* 이 단계로 열린 칭호 같은 장식도 NEW */
    try {
      const unlocked = [];
      ['ti', 'av', 'fr', 'bd', 'nt'].forEach((k) => {
        (COS_LISTS[k] || []).forEach((it) => { if (it.chain === c.id && Math.round(Number(it.st) || 0) === r.idx + 1) unlocked.push(it.id); });
      });
      if (unlocked.length) markNewCos(unlocked);
    } catch (e) { /* ignore */ }
    return {
      ok: true, chips, gems, stage: r.idx + 1, stages: c.stages.length,
      name: c.name, reward: st.reward || '', cos: cosCountOfText(st.reward),
    };
  }
  /** 카드의 「+보상」 — 한 계열의 지금 단계만 받는다 */
  function chainClaim(id) {
    const c = ACH_CHAIN.find((x) => x.id === id);
    if (!c) return { err: '없는 누적 업적입니다' };
    const got = chainClaimStage(c, chainRow(c));
    if (got.err) return got;
    if (!W.muted) { sfx.chips(); if (got.gems) setTimeout(() => { try { sfx.gem(); } catch (e) { /* ignore */ } }, 140); }
    toast(`누적 ${c.name} ${got.stage}/${got.stages}단계 · +${rewardText(got.chips, got.gems)}${got.reward ? ' · ' + got.reward : ''}`);
    try { renderAch(); } catch (e) { /* ignore */ }
    renderHome();
    publishLb(true);
    return got;
  }
  /* v2.21.0 — 「모두 받기」 요약 — 받은 것을 종류별로 모아 한 줄 배너로 띄운다 */
  let ACH_SUM = null, ACH_SUM_T = 0;
  function newClaimSum() { return { count: 0, chips: 0, gems: 0, ti: 0, av: 0, fr: 0, bd: 0, nt: 0, chapters: [] }; }
  function addClaimSum(sum, got) {
    if (!got) return;
    sum.count += 1;
    sum.chips += Math.max(0, Math.round(Number(got.chips) || 0));
    sum.gems += Math.max(0, Math.round(Number(got.gems) || 0));
    const cc = got.cos || {};
    ['ti', 'av', 'fr', 'bd', 'nt'].forEach((k) => { sum[k] += Math.max(0, Math.round(Number(cc[k]) || 0)); });
    if (got.chapter && sum.chapters.indexOf(got.chapter) < 0) sum.chapters.push(got.chapter);
  }
  function claimSumCosText(s) {
    const bits = [];
    if (s.ti) bits.push(`칭호 ${s.ti}개`);
    if (s.av) bits.push(`아바타 ${s.av}개`);
    if (s.fr) bits.push(`테두리 ${s.fr}개`);
    if (s.bd) bits.push(`배경 ${s.bd}개`);
    if (s.nt) bits.push(`이름표 ${s.nt}개`);
    return bits.join(' · ');
  }
  function claimsBannerHTML(s) {
    if (!s || !s.count) return '';
    const money = [];
    if (s.chips > 0) money.push(`<i class="as-money">+${fmt(s.chips)}쩐</i>`);
    if (s.gems > 0) money.push(`<i class="as-gem">💎 ${fmt(s.gems)}</i>`);
    const cos = claimSumCosText(s);
    const chap = s.chapters.length ? `Chapter ${s.chapters.join(' · ')} 올클리어 보상 포함` : '';
    return `
      <div class="ach-sum" role="status" aria-live="polite">
        <span class="as-ic" aria-hidden="true">🎉</span>
        <span class="as-tx">
          <b>업적 <em>${fmt(s.count)}</em>건 수령!</b>
          <span class="as-row">${money.join('')}${cos ? `<i class="as-item">${escapeHTML(cos)}</i>` : ''}</span>
          ${chap ? `<span class="as-sub">${escapeHTML(chap)}</span>` : ''}
        </span>
        <button class="as-x" type="button" data-csum="x" aria-label="요약 닫기">✕</button>
      </div>`;
  }
  function showClaimSummary(s) {
    ACH_SUM = s;
    clearTimeout(ACH_SUM_T);
    /* 20초 뒤 스스로 사라진다 — 다음 수령·화면 이동에서도 정리된다 */
    ACH_SUM_T = setTimeout(() => { ACH_SUM = null; try { renderAch(); } catch (e) { /* ignore */ } }, 20000);
    return s;
  }
  function clearClaimSummary() { ACH_SUM = null; clearTimeout(ACH_SUM_T); }

  function achList() {
    return ACH.map((a) => {
      const raw = Math.max(0, Number(achVal(a.id)) || 0);
      /* 보상 표시는 이벤트 배율 반영 — 지급은 rawChips 로 한 번만 곱한다 */
      const chips = Math.round((Number(a.chips) || 0) * achBoost());
      return Object.assign({}, a, { chips, rawChips: Math.max(0, Number(a.chips) || 0), gm: Math.max(0, Number(a.gm) || 0), cur: Math.min(a.goal, raw), done: raw >= a.goal });
    });
  }
  /* a45 — 💎 보석 지갑 · 보상 수령 기록
     · 보석은 꾸미기 전용 재화다 — 순위표는 쩐만 보기 때문에 보석으로는 순위가 움직이지 않는다
     · 업적·챕터 보상의 쩐과 보석은 수령 기록을 따로 둔다(gemRw · chGemRw).
       이미 쩐 보상을 받은 예전 유저도 보석은 따로 받을 수 있게 하기 위해서다. */
  const gemsVal = () => Math.max(0, Math.round(Number(W.gems) || 0));
  /** 보석 더하기 — 순위·기준금은 건드리지 않는다(쩐이 아니다) */
  function payGems(amount) {
    const n = Math.max(0, Math.round(Number(amount) || 0));
    if (!n) return 0;
    W.gems = gemsVal() + n;
    saveWallet();
    return n;
  }
  /** 보석 쓰기 — 모자라면 아무것도 건드리지 않는다 */
  function payGemsOut(amount) {
    const n = Math.max(0, Math.round(Number(amount) || 0));
    const have = gemsVal();
    if (!n) return { err: '가격이 없는 상품입니다' };
    if (have < n) return { err: `보석이 모자랍니다 — 필요 💎${n} · 보유 💎${have} (${n - have}개 부족)`, short: n - have };
    W.gems = have - n;
    saveWallet();
    return { ok: true, paid: n, gems: W.gems };
  }
  function renderGemBits() {
    const v = gemsVal();
    const home = $('#homeGemsVal');
    if (home) home.textContent = v > 99999 ? fmtShort(v) : fmt(v);
    document.querySelectorAll('[data-gemval]').forEach((el) => { el.textContent = fmt(v); });
  }
  function achGemOf(a) { return Math.max(0, Math.round(Number(a && a.gm) || 0)); }
  function achChipPending(a) { return !!a && Number(a.chips) > 0 && !(W.achRw || {})[a.id]; }
  function achGemPending(a) { return !!a && achGemOf(a) > 0 && !(W.gemRw || {})[a.id]; }
  function achClaimPending(a) { return achChipPending(a) || achGemPending(a); }
  function chapGemRewarded(n) { return !!(W.chGemRw && W.chGemRw[n]); }
  /** 보상 문구 — 「8,000쩐 + 3💎」 */
  function rewardText(chips, gems) {
    const bits = [];
    if (Number(chips) > 0) bits.push(`${fmt(chips)}쩐`);
    if (Number(gems) > 0) bits.push(`${fmt(gems)}💎`);
    return bits.join(' + ') || '보상 없음';
  }
  /** 업적 보상 한 줄 요약 — 버튼·카드용 짧은 글 */
  function rewardShort(chips, gems) {
    const c = Number(chips) > 0 ? fmtShort(chips) + '쩐' : '';
    const g = Number(gems) > 0 ? gems + '💎' : '';
    return [c, g].filter(Boolean).join('+') || '완료';
  }

  function achDone(id) {
    const a = ACH.find((x) => x.id === id);
    if (!a) return true;
    return (Number(achVal(id)) || 0) >= a.goal;
  }
  function achProgress() {
    const l = achList();
    return { done: l.filter((x) => x.done).length, total: l.length };
  }
  /* a43 — 홈 「업적」 칸·챕터 탭 빨간 배지
     숫자 = 달성했지만 아직 안 받은 업적 보상 + 안 받은 챕터 올클리어 보상 */
  function achUnclaimed() {
    let n = chainClaimableN();
    achList().forEach((a) => { if (a.done && achClaimPending(a)) n++; });
    ACH_CH.forEach((m) => { if (m.chain) return; const info = chapterInfo(m.n); if (info.cleared && !info.claimed) n++; });
    ACH_CH.forEach((m) => { if (m.chain) return; const info = chapterInfo(m.n); if (info.cleared && info.claimed && !info.gemClaimed && info.gm > 0) n++; });
    return n;
  }
  /** 챕터 하나의 미수령 보상 개수 — 업적 보상 + (다 깼는데 아직 안 받은 챕터 보상) */
  function achUnclaimedOf(n) {
    const num = Number(n) || 1;
    if (num === ACH_CHAIN_TAB) return chainClaimableN();
    let k = achList().filter((a) => a.ch === num && a.done && achClaimPending(a)).length;
    const info = chapterInfo(num);
    if (info.cleared && !info.claimed) k++;
    else if (info.cleared && !info.gemClaimed && info.gm > 0) k++;
    return k;
  }

  /* =========================================================
     a42 — 챕터 진행 · 업적 보상 · 챕터 올클리어 보상
     · 업적 보상은 업적 카드의 「보상 받기」로 한 번만 받는다
       (예전 버전에서 이미 깨 둔 업적도 소급 수령 가능)
     · 챕터를 다 깨면 많은 쩐 + 전용 희귀 꾸미기를 한 번 지급
     · 지급한 쩐은 오늘 기준금(day.a)과 계정 기준 자본(cap0)도
       같이 올려 순위 배율이 부풀지 않게 한다
     ========================================================= */
  function chapterMeta(n) { return ACH_CH.find((c) => c.n === n) || ACH_CH[0]; }
  /** 챕터 보상(쩐 + 꾸미기)까지 받은 챕터인가 — 챕터 장식 해금 조건 */
  function chapRewarded(n) { return !!(W.chRw && W.chRw[n]); }
  function chapterInfo(n) {
    const meta = chapterMeta(n);
    const list = achList().filter((a) => a.ch === meta.n);
    const done = list.filter((a) => a.done).length;
    const claimed = chapRewarded(meta.n);
    return Object.assign({}, meta, {
      chips: Math.round((Number(meta.chips) || 0) * achBoost()),
      rawChips: Math.max(0, Number(meta.chips) || 0),
      gm: Math.max(0, Math.round(Number(meta.gm) || 0)),
      list, done, total: list.length,
      /* v2.25.0 — 전설 챕터에 업적이 하나 늘어도, 이미 올클리어 보상을 받은 계정은
         그대로 「올클리어」로 본다(예전에 받은 챕터 보상이 취소되지 않게). */
      cleared: (list.length > 0 && done === list.length) || chapRewarded(meta.n),
      claimed,
      gemClaimed: chapGemRewarded(meta.n),
    });
  }
  /** 챕터 보상 꾸미기 이름 — 카드·힌트에 쓴다 */
  function chapCosText(meta) {
    const c = (meta && meta.cos) || {};
    const nm = (list, id) => {
      const it = list.find((x) => x.id === id);
      return it ? it.name : '';
    };
    const out = [];
    if (c.av) out.push(`아바타 ${avEmoji(c.av)} ${nm(AVATARS, c.av)}`);
    if (c.fr) out.push(`테두리 ${nm(FRAMES, c.fr)}`);
    if (c.ti) out.push(`칭호 「${nm(TITLES, c.ti)}」`);
    return out.join(' · ');
  }
  function avEmoji(id) { const a = AVATARS.find((x) => x.id === id); return a ? a.e : ''; }
  /** 보상 쩐 지급 — 순위 왜곡 방지를 위해 기준금도 함께 올린다 */
  function payRewardChips(amount) {
    const amt = Math.max(0, Math.round(Number(amount) || 0));
    if (!amt) return 0;
    const d = dayBase();                                   /* 오늘 기준금이 먼저 있어야 한다 */
    W.chips = Math.max(0, Math.round(Number(W.chips) || 0)) + amt;
    d.a = Math.max(0, Math.round(Number(d.a) || 0)) + amt;  /* 오늘 손익은 그대로 */
    W.cap0 = Math.max(1, Math.round(Number(W.cap0) || 20000)) + amt;  /* 전체 배율 분모 */
    if (!W.stats) W.stats = emptyStats();
    saveWallet();
    return amt;
  }
  /** 업적 하나의 보상(쩐 + 💎) 수령 — 종류별로 1회 */
  function achClaim(id) {
    const a = achList().find((x) => x.id === id);
    if (!a) return { err: '없는 업적입니다' };
    if (!a.done) return { err: '아직 달성하지 못한 업적입니다' };
    if (!achClaimPending(a)) return { err: '이미 받은 보상입니다', already: true };
    if (!W.achRw || typeof W.achRw !== 'object') W.achRw = {};
    if (!W.gemRw || typeof W.gemRw !== 'object') W.gemRw = {};
    let paid = 0, gems = 0;
    if (achChipPending(a)) {
      W.achRw[id] = Date.now();
      paid = payRewardChips(Math.round((a.rawChips != null ? a.rawChips : a.chips) * achBoost()));
    }
    if (achGemPending(a)) {
      W.gemRw[id] = Date.now();
      gems = payGems(achGemOf(a));
    }
    if (!W.muted) { sfx.chips(); if (gems) setTimeout(() => { try { sfx.gem(); } catch (e) { /* ignore */ } }, 140); }
    toast(`업적 보상 +${rewardText(paid, gems)} — ${a.name}`);
    try { renderAch(); } catch (e) { /* ignore */ }
    renderHome();
    publishLb(true);
    return { ok: true, paid, gems, chips: W.chips, totalGems: gemsVal() };
  }
  /** 한 번에 받기 — 챕터(1~4) 또는 누적 탭(5)의 안 받은 보상을 모두 받고, 받은 것을 한 줄 요약으로 띄운다 */
  function achClaimAll(n) {
    const num = Number(n) || 1;
    const sum = newClaimSum();
    let chipsTotal = 0, gemsTotal = 0;
    if (num === ACH_CHAIN_TAB) {
      /* 누적 탭 — 계열마다 지금 단계부터, 이미 조건을 넘긴 다음 단계까지 연달아 받는다 */
      ACH_CHAIN.forEach((c) => {
        for (let guard = 0; guard < 24; guard += 1) {
          const r = chainRow(c);
          if (r.allClaimed || !r.reached) break;
          const got = chainClaimStage(c, r);
          if (got.err) break;
          addClaimSum(sum, got);
          chipsTotal += got.chips; gemsTotal += got.gems;
        }
      });
    } else {
      const list = achList().filter((a) => a.ch === num && a.done && achClaimPending(a));
      if (!W.achRw || typeof W.achRw !== 'object') W.achRw = {};
      if (!W.gemRw || typeof W.gemRw !== 'object') W.gemRw = {};
      list.forEach((a) => {
        let chips = 0, gems = 0;
        if (achChipPending(a)) { W.achRw[a.id] = Date.now(); chips = payRewardChips(Math.round((a.rawChips != null ? a.rawChips : a.chips) * achBoost())); }
        if (achGemPending(a)) { W.gemRw[a.id] = Date.now(); gems = payGems(achGemOf(a)); }
        addClaimSum(sum, { chips, gems, name: a.name, reward: a.reward || '', cos: cosCountOfText(a.reward) });
        chipsTotal += chips; gemsTotal += gems;
      });
      /* 챕터를 다 깼으면 올클리어 보상도 같은 요약에 함께 담아 받는다 */
      const info = chapterInfo(num);
      if (!info.chain && info.cleared && (!info.claimed || (info.gm > 0 && !info.gemClaimed))) {
        const ch = chapterClaimRaw(num);
        if (ch.ok) {
          addClaimSum(sum, { chips: ch.paid, gems: ch.gems, cos: ch.cosKinds, chapter: info.n });
          chipsTotal += ch.paid; gemsTotal += ch.gems;
        }
      }
    }
    if (!sum.count) return { err: '받을 보상이 없습니다' };
    if (!W.muted) { sfx.chips(); if (gemsTotal) setTimeout(() => { try { sfx.gem(); } catch (e) { /* ignore */ } }, 140); }
    /* 받은 보상 요약 — 토스트 대신 읽기 쉬운 미니 배너로 */
    showClaimSummary(sum);
    try { renderAch(true); } catch (e) { /* ignore */ }
    renderHome();
    publishLb(true);
    return { ok: true, paid: chipsTotal, gems: gemsTotal, count: sum.count, sum: Object.assign({}, sum), totalGems: gemsVal() };
  }
  /** 챕터 올클리어 보상 지급만 — 화면·알림은 부르는 쪽이 책임진다 */
  function chapterClaimRaw(n) {
    const c = chapterInfo(n);
    if (c.chain) return { err: '누적 탭에는 챕터 보상이 없습니다' };
    if (!c.cleared) return { err: `Chapter ${c.n} 업적을 모두 깨야 받을 수 있습니다 (${c.done}/${c.total})` };
    const chipDue = !c.claimed;
    const gemDue = c.gm > 0 && !c.gemClaimed;
    if (!chipDue && !gemDue) return { err: '이미 받은 챕터 보상입니다', already: true };
    if (!W.chRw || typeof W.chRw !== 'object') W.chRw = {};
    if (!W.chGemRw || typeof W.chGemRw !== 'object') W.chGemRw = {};
    let paid = 0, gems = 0;
    if (chipDue) { W.chRw[c.n] = Date.now(); paid = payRewardChips(c.chips); }
    if (gemDue) { W.chGemRw[c.n] = Date.now(); gems = payGems(c.gm); }
    /* a48b — 챕터 보상으로 열린 꾸미기도 NEW */
    try { const cc = c.cos || {}; markNewCos(Object.keys(cc).map((k) => cc[k])); } catch (e) { /* ignore */ }
    const cosKinds = {};
    if (chipDue) Object.keys(c.cos || {}).forEach((k) => { cosKinds[k] = 1; });
    return { ok: true, paid, gems, chipDue, gemDue, cos: c.cos, cosKinds, meta: c };
  }
  /** 챕터 올클리어 보상 — 많은 쩐 + 💎 + 전용 희귀 꾸미기 해금 (종류별 1회) */
  function achClaimChapter(n) {
    const c = chapterInfo(n);
    const got = chapterClaimRaw(n);
    if (got.err) return got;
    const paid = got.paid, gems = got.gems, chipDue = got.chipDue;
    if (!W.muted) { sfx.chips(); setTimeout(() => { try { sfx.cheer(); } catch (e) { /* ignore */ } }, 160); if (gems) setTimeout(() => { try { sfx.gem(); } catch (e) { /* ignore */ } }, 300); }
    toast(`Chapter ${c.n} ${c.name} 올클리어 · +${rewardText(paid, gems)}${chipDue ? ` · ${chapCosText(c)} 해금!` : ''}`);
    try { renderAch(); } catch (e) { /* ignore */ }
    renderHome();
    publishLb(true);
    return { ok: true, paid, gems, chips: W.chips, totalGems: gemsVal(), cos: c.cos };
  }
  /* v2.16.0 — 신규 업적(신용불량·회복 · 벼랑 끝 부활 · 큰손 입금 · 보석 나눔 · 일일 백만장자) 판정용 상태 점검
     · creditInfo·대출 정산·통장·선물·업적 알림에서 호출된다 */
  function creditGradeNow() {
    const sc = creditScoreOf(W, achProgress().done, ACH.length);
    return sc.overdue ? 6 : ((CREDIT_GRADES.find((g) => sc.score >= g.min) || CREDIT_GRADES[4]).g);
  }
  function tickEconomyAchievements() {
    let changed = false;
    /* 신용등급 6등급(신용불량) 도달 */
    let g = 6;
    try { g = creditGradeNow(); } catch (e) { g = 6; }
    if (g >= 6 && !W.creditBadEver) { W.creditBadEver = true; changed = true; }
    /* 신용 회복: 신용불량을 겪은 뒤 대출을 완납하고 4등급 이상(숫자 ≤4)으로 복귀 */
    if (!W.creditRecovered && W.creditBadEver && W.creditRecoveredLoan && g <= 4) {
      W.creditRecovered = true; changed = true;
    }
    /* 벼랑 끝 부활: 보유 자산 5,000쩐 이하 → 10만 쩐 이상 복구 */
    let assets = 20000;
    try { assets = myAssets(); } catch (e) { assets = Math.max(0, Math.round(Number(W.chips) || 0)); }
    if (assets <= 5000) {
      if (!W.cliffLowAt) { W.cliffLowAt = Date.now(); changed = true; }
    } else if (W.cliffLowAt && assets >= 100000) {
      W.cliffRevives = Math.max(0, Math.round(Number(W.cliffRevives) || 0)) + 1;
      W.cliffLowAt = 0;
      changed = true;
    }
    /* 보석 나눔 천사: 하루(KST)에 친구 3명에게 보석 선물 */
    try {
      const day = giftDay();
      if (W.gemSantaDay !== day) {
        const sent = W.friendGiftSent && typeof W.friendGiftSent === 'object' ? W.friendGiftSent : {};
        const ids = {};
        Object.keys(sent).forEach((k) => {
          if (String(k).slice(-11) === ':' + day) ids[String(k).slice(0, -11)] = 1;
        });
        if (Object.keys(ids).length >= 3) {
          W.gemSantaDays = Math.max(0, Math.round(Number(W.gemSantaDays) || 0)) + 1;
          W.gemSantaDay = day;
          changed = true;
        }
      }
    } catch (e) { /* ignore */ }
    /* 일일 백만장자: 오늘 순자산 +100만 쩐 이상 순증 */
    if (!W.dailyMillionDone) {
      try {
        const tp = todayProfit();
        if (tp && Number.isFinite(Number(tp.total)) && Number.isFinite(Number(tp.base)) && (tp.total - tp.base) >= 1000000) {
          W.dailyMillionDone = true; changed = true;
        }
      } catch (e) { /* ignore */ }
    }
    if (changed) { try { saveWallet(); } catch (e) { /* ignore */ } }
    return changed;
  }
  /** 새로 달성한 업적을 알리고 해금 시각을 남긴다 */
  function announceAchievements() {
    try { tickEconomyAchievements(); } catch (e) { /* ignore */ }
    if (!W.achAt || typeof W.achAt !== 'object') W.achAt = {};
    const fresh = [];
    achList().forEach((a) => {
      if (a.done && !W.achAt[a.id]) { W.achAt[a.id] = Date.now(); fresh.push(a); }
    });
    /* v2.21.0 — 누적 체인: 지금 단계를 넘겨 보상을 받을 수 있게 되면 한 번만 알린다 */
    const chainFresh = [];
    ACH_CHAIN.forEach((c) => {
      const r = chainRow(c);
      if (r.allClaimed || !r.can) return;
      const k = 'c:' + chainKey(c, r.idx);
      if (!W.achAt[k]) { W.achAt[k] = Date.now(); chainFresh.push(r); }
    });
    if (!fresh.length && !chainFresh.length) return [];
    /* a48b — 업적으로 열린 꾸미기(아바타·테두리·칭호·이름표)도 NEW */
    try {
      const unlockedNow = [];
      ['av', 'fr', 'ti', 'nt'].forEach((k) => {
        (COS_LISTS[k] || []).forEach((it) => {
          if (it.req && fresh.some((a) => a.id === it.req)) unlockedNow.push(it.id);
          if (it.chain && chainFresh.some((r) => r.id === it.chain && Math.round(Number(it.st) || 0) === r.stageNo)) unlockedNow.push(it.id);
        });
      });
      if (unlockedNow.length) markNewCos(unlockedNow);
    } catch (e) { /* ignore */ }
    saveWallet();
    if (!W.muted) { sfx.ding(); setTimeout(() => sfx.cheer(), 160); }
    const money = fresh.filter((a) => achClaimPending(a)).length + chainFresh.length;
    const total = fresh.length + chainFresh.length;
    if (total === 1 && fresh.length) {
      toast(`업적 달성 — ${fresh[0].name}${achClaimPending(fresh[0]) ? ' · 업적에서 보상 받기' : ''}`);
    } else if (total === 1) {
      const r = chainFresh[0];
      toast(`누적 업적 — ${r.name} ${r.stageNo}/${r.stages}단계 · 보상 받기`);
    } else {
      toast(`업적 ${total}개 달성${money ? ' · 보상 받을 수 있습니다' : ''}`);
    }
    /* 방금 다 깬 챕터가 있으면 한 번 더 알린다 */
    const clearedNow = ACH_CH.filter((c) => !c.chain && chapterInfo(c.n).cleared && !chapRewarded(c.n));
    if (clearedNow.length) {
      const c = clearedNow[clearedNow.length - 1];
      const cinfo = chapterInfo(c.n);
      setTimeout(() => toast(`Chapter ${c.n} ${c.name} 올클리어! · +${rewardText(cinfo.chips, cinfo.gm)} + ${chapCosText(c)}`), 900);
    }
    if (screen === 'scHome') { renderHome(); }
    if ($('#modalAch') && !$('#modalAch').hidden) renderAch();
    return fresh;
  }

  /* ---------------------------------------------------------
     v2.25.0 — ♻️ 전설 「삼연재경」
     · 한 판(핸드 체인) 안에서 구사·멍텅구리 구사나 무승부로 재경기가
       이어지면 runHand 가 T.carryNo 를 1, 2, 3 … 으로 올린다.
     · 그 3차 재경기가 실제로 성사되는 순간(n >= 3)에 최다 기록을 남긴다.
       판이 새로 시작되거나 승부가 나면 T.carryNo 가 0 이 되므로 따로 지울 것이 없다.
     · AI전·보스전은 방장 엔진(runHand)이, 온라인 참가자는 방장이 보낸 상태의
       carryNo 가 applyState 에서 이 함수를 부른다.
     --------------------------------------------------------- */
  function noteRematchStreak(n) {
    const v = Math.max(0, Math.round(Number(n) || 0));
    if (v < 1) return false;
    const best = Math.max(0, Math.round(Number(W.rematchBest) || 0));
    if (v <= best) return false;
    W.rematchBest = v;
    saveWallet();
    if (v < 3) return true;
    /* 해금 알림 — 다음 판 도중에 겹치지 않게 이 자리에서 한 번만 띄운다 */
    try {
      if (!W.achAt || typeof W.achAt !== 'object') W.achAt = {};
      if (!W.achAt.rematch3) {
        W.achAt.rematch3 = Date.now();
        try { markNewCos(['t25']); } catch (e) { /* ignore */ }
        if (screen === 'scHome') { try { renderHome(); } catch (e) { /* ignore */ } }
        if (!W.muted) { try { sfx.ding(); setTimeout(() => { try { sfx.cheer(); } catch (e) { /* ignore */ } }, 160); } catch (e) { /* ignore */ } }
        toast('전설 업적 달성 — 삼연재경! 재경기 3연속 · 업적에서 보상 받기');
      }
    } catch (e) { /* ignore */ }
    return true;
  }

  /* ---- 장착 꾸미기 ---- */
  /** 쩐으로 산 유료 꾸미기를 가지고 있는가 */
  function cosOwned(id) {
    return !!id && Array.isArray(W.cosOwned) && W.cosOwned.indexOf(id) >= 0;
  }
  function cosUnlocked(it) {
    if (!it) return false;
    if (it.admin) return adminActive();      /* 관리자 전용 — 인증한 계정만 */
    if (it.ch) return chapRewarded(it.ch);   /* 챕터 올클리어 보상 — 보상을 받은 챕터만 */
    if (it.chain) return chainStageDone(it.chain, it.st);  /* v2.21.0 — 누적 계열 단계 도달 */
    if (it.attend) return cosOwned(it.id);   /* 출석 한정 — 7일 출석으로 받은 계정만 */
    if (it.gacha) return cosOwned(it.id);    /* 상자 한정 — 상자에서 나온 계정만 */
    if (it.gem) return cosOwned(it.id);      /* 💎 보석 상품 — 산 계정만 */
    if (it.price) return cosOwned(it.id);    /* 유료 — 상점에서 산 계정만 */
    return !!(it.free || !it.req || achDone(it.req));
  }
  function cosOf() {
    const c = W.cos || {};
    /* 관리자 전용은 인증한 계정만, 유료·보석·상자 한정은 가진 계정만 — 저장값이 남아 있어도 조건이 없으면 기본으로 돌린다 */
    const ok = (list, id) => list.some((x) => x.id === id
      && (!x.admin || adminActive())
      && (!x.price || cosOwned(x.id))
      && (!x.gem || cosOwned(x.id))
      && (!x.gacha || cosOwned(x.id))
      && (!x.attend || cosOwned(x.id)));
    const av = ok(AVATARS, c.av) ? c.av : 'a0';
    const fr = ok(FRAMES, c.fr) ? c.fr : 'f0';
    const ti = ok(TITLES, c.ti) ? c.ti : '';
    const bd = ok(BACKDROPS, c.bd) ? c.bd : 'b0';
    const nt = ok(NAMEPLATES, c.nt) ? c.nt : 'nt0';
    /* v2.17.0 — 🃏 카드 스킨 (기본 cs0 · 유료는 보유한 계정만) */
    const cs = ok(CARD_SKINS, c.cs) ? c.cs : 'cs0';
    /* v2.22.0 — 🎴 게임 판 스킨 (기본 tb0 · 유료는 보유한 계정만) */
    const tb = ok(TABLE_SKINS, c.tb) ? c.tb : 'tb0';
    return { av, fr, ti, bd, nt, cs, tb };
  }
  /** 장식 정보 — c.admin 이 있으면 그 계정의 관리자 여부, 없으면 내 상태를 쓴다 */
  function cosInfo(c) {
    const adm = !!(c && typeof c.admin === 'boolean' ? c.admin : adminActive());
    const pick = (list, id, def) => {
      const it = list.find((x) => x.id === id);
      if (!it || (it.admin && !adm)) return def;
      return it;
    };
    const av = pick(AVATARS, c && c.av, AVATARS[0]);
    const fr = pick(FRAMES, c && c.fr, FRAMES[0]);
    const ti = pick(TITLES, c && c.ti, TITLES[0]);
    const bd = pick(BACKDROPS, c && c.bd, BACKDROPS[0]);
    const nt = pick(NAMEPLATES, c && c.nt, NAMEPLATES[0]);
    const cs = pick(CARD_SKINS, c && c.cs, CARD_SKINS[0]);
    /* v2.22.0 — 🎴 게임 판 스킨 */
    const tb = pick(TABLE_SKINS, c && c.tb, TABLE_SKINS[0]);
    return {
      av: av.id, fr: fr.id, ti: ti.id, bd: bd.id, bdName: bd.name, nt: nt.id, cs: cs.id, tb: tb.id,
      tbName: tb.name,
      emoji: av.e, frameCls: fr.id, title: ti.id ? ti.name : '',
      /* v2.16.0 — 반짝이는 칭호 클래스 */
      tiCls: ti.id ? 'ti-' + ti.id : '', shine: !!ti.shine,
      plateCls: nt.id && nt.id !== 'nt0' ? 'nm-plate nt-' + nt.id : '',
    };
  }
  /** 닉네임 명패 클래스 — 장식이 없으면 빈 문자열 */
  function plateClsOf(id) {
    const it = NAMEPLATES.find((x) => x.id === id);
    return it && it.id !== 'nt0' ? 'nm-plate nt-' + it.id : '';
  }
  function titleName(id) { const t = TITLES.find((x) => x.id === id); return t ? (t.id ? t.name : '') : ''; }
  /** 다른 사람 꾸미기 — 리더보드에 실린 값(없으면 기본값) */
  function cosOfNick(nick) {
    const n = String(nick || '').trim().toLowerCase();
    if (!n) return cosInfo({ admin: false });
    if (W.nick && n === String(W.nick).trim().toLowerCase()) return cosInfo(Object.assign(cosOf(), { admin: adminActive() }));
    const board = Net.boardList ? Net.boardList() : [];
    const rec = board.find((r) => r && String(r.nick || '').trim().toLowerCase() === n);
    if (rec) return cosInfo({ av: rec.av, fr: rec.fr, ti: rec.ti, bd: rec.bd, nt: rec.nt, cs: rec.cs, tb: rec.tb, admin: !!rec.admin });
    /* 이 기기의 다른 계정이면 그 계정 지갑의 꾸미기를 그대로 보여 준다 */
    const loc = Store.list().find((a) => a && String(a.nick || '').trim().toLowerCase() === n);
    if (loc) {
      const w = readRaw(WKEY_OF(loc.id));
      const c = w && w.cos && typeof w.cos === 'object' ? w.cos : {};
      return cosInfo({ av: c.av, fr: c.fr, ti: c.ti, bd: c.bd, nt: c.nt, cs: c.cs, tb: c.tb, admin: !!loc.isAdmin });
    }
    return cosInfo({ admin: adminOfNick(n) });
  }

  /* ---- v2.17.0 — 🃏 카드 스킨 도우미 ---- */
  /** 카드 스킨 id — 모르는 값이면 기본 cs0 */
  function normCardSkin(id) {
    const s = String(id || '');
    return CARD_SKINS.some((x) => x.id === s) ? s : 'cs0';
  }
  /** 내가 지금 장착한 카드 스킨 id */
  function myCardSkin() {
    try { return normCardSkin(cosOf().cs); } catch (e) { return 'cs0'; }
  }
  /** 자리(플레이어)의 카드 스킨 id — 내 자리는 내 장착, 남의 자리는 상대가 실어 보낸 값 → 없으면 순위/접속 기록 */
  function cardSkinOfPlayer(p) {
    if (!p) return 'cs0';
    if (p.id === VIEW.myId) return myCardSkin();
    if (p.isBot) return 'cs0';
    if (p.cardSkin) return normCardSkin(p.cardSkin);
    try { const ci = cosOfNick(p.nick); if (ci && ci.cs) return normCardSkin(ci.cs); } catch (e) { /* ignore */ }
    return 'cs0';
  }
  /** 스킨 루트에 붙일 클래스 — 기본은 빈 문자열 */
  function cardSkinClass(id) {
    const s = normCardSkin(id);
    return s === 'cs0' ? '' : 'cskin-' + s;
  }
  /* v2.18.0 — 희귀 이상(cs8~cs11) 카드 스킨 전용 섯다·승리 이펙트
     v2.23.0 — 연말 한정 희귀·전설(cs18~cs21) 4종 전용 이펙트
     v2.24.0 — 크로마 「우치하 사륜안」(cs22) 사륜안 전용 이펙트 + 역전(카운터) 컷인 */
  const CARD_SKIN_FX = {
    cs8: 'chrome', cs9: 'aurora', cs10: 'rainbow', cs11: 'void',
    cs18: 'champagne', cs19: 'snowaurora', cs20: 'bell', cs21: 'fireworks',
    cs22: 'sharingan',
  };
  /* v2.24.0 — 👁️ 크로마 「우치하 사륜안」 — 카드 스킨 id 와 컷인 타이밍 */
  const SHARINGAN_SKIN = 'cs22';
  /* 각성 GIF 는 39프레임 — 38프레임×100ms(3.8초) + 마지막 검은 프레임 600ms = 4.4초
     마지막 프레임이 길게 물린 뒤에 컷인을 걷어, 움짤이 처음으로 돌아가는 느낌 없이 끝난다 */
  const SHARINGAN_CUT_MS = 4000;
  /* 움짤이 눈을 뜨는 프레임(20번째)의 시점 — 타이포·충격음이 여기서 터진다 */
  const SHARINGAN_OPEN_MS = 2050;

  function cardSkinFxKind(id) { return CARD_SKIN_FX[normCardSkin(id)] || ''; }
  function cardSkinHasWinFx(it) { return !!(it && (it.winFx || CARD_SKIN_FX[it.id])); }
  /** v2.24.0 — 역전(카운터) 컷인 이펙트를 가진 스킨인가 */
  function cardSkinHasCounter(it) { return !!(it && (it.counter || normCardSkin(it.id) === SHARINGAN_SKIN)); }
  /** 카드 스킨 설명 — 희귀 이상은 「- 승리 이펙트 포함」 문구를 붙인다 */
  function cardSkinDescOf(it) {
    if (!it) return '';
    const base = String(it.note || '');
    if (!cardSkinHasWinFx(it)) return base;
    return (base ? base + ' ' : '') + (cardSkinHasCounter(it) ? '- 승리 & 카운터 이펙트 포함' : '- 승리 이펙트 포함');
  }
  function cardSkinWinNoteHTML(it) {
    if (!cardSkinHasWinFx(it)) return '';
    return `<span class="cs-win">- 승리 ${cardSkinHasCounter(it) ? '& 카운터 ' : ''}이펙트 포함</span>`;
  }

  /* ---- v2.23.0 — 🎄 연말 한정 (판매 기한 · 배지) ----
     · Asia/Seoul 기준 2026-12-31 23:59:59 까지 판매 · 2027-01-01 00:00:00 부터 판매 종료
     · KST 는 UTC+9 고정 — 기기 시간대와 무관하게 같은 순간에 닫힌다 */
  const XMAS_END_MS = Date.UTC(2026, 11, 31, 15, 0, 0);      /* 2026-12-31 23:59:59 KST 의 다음 순간 = 2027-01-01 00:00:00 KST */
  const XMAS_END_TEXT = '12월 31일 23:59';
  /** 연말 한정 판매가 끝났는가 */
  function xmasOver() { return Date.now() >= XMAS_END_MS; }
  function xmasItem(it) { return !!(it && it.xmas); }
  function xmasSkins() { return CARD_SKINS.filter(xmasItem); }
  /** 연말 한정 배지 — 기한이 지나면 「판매 종료」 */
  function xmasBadgeHTML(it) {
    if (!xmasItem(it)) return '';
    const owned = cosOwned(it.id);
    if (xmasOver()) return `<i class="cs-xmas over" title="연말 한정 판매가 끝났습니다 (${XMAS_END_TEXT}까지)">⏳ ${owned ? '연말 한정 · 보유' : '판매 종료'}</i>`;
    return '<i class="cs-xmas">🎄 연말 한정!!</i>';
  }

  /* ---- v2.22.0 — 🎴 게임 판 스킨 도우미 ---- */
  /** 게임 판 스킨 id — 모르는 값이면 기본 tb0 */
  function normTableSkin(id) {
    const s = String(id || '');
    return TABLE_SKINS.some((x) => x.id === s) ? s : 'tb0';
  }
  /** 내가 지금 장착한 게임 판 스킨 id */
  function myTableSkin() {
    try { return normTableSkin(cosOf().tb); } catch (e) { return 'tb0'; }
  }
  /** 스킨 루트(#felt · 미리보기)에 붙일 클래스 — 기본은 빈 문자열 */
  function tableSkinClass(id) {
    const s = normTableSkin(id);
    return s === 'tb0' ? '' : 'tskin-' + s;
  }
  function tableSkinGradeOf(it) {
    const g = it && (it.grade || it.rarity) ? (it.grade || it.rarity) : 'basic';
    return CARD_SKIN_GRADE[g] ? g : 'basic';
  }
  /** 게임 판 스킨 설명 */
  function tableSkinDescOf(it) { return it ? String(it.note || '') : ''; }
  function tableSkinWinNoteHTML() { return ''; }
  /** 장착한 게임 판 스킨을 실제 게임 판(#felt)에 바로 입힌다 */
  let TB_APPLIED = null;
  function applyTableSkin() {
    const el = $('#felt');
    if (!el) return '';
    const id = myTableSkin();
    if (TB_APPLIED !== id) {
      TABLE_SKINS.forEach((s) => { if (s.id !== 'tb0') el.classList.remove('tskin-' + s.id); });
      const cls = tableSkinClass(id);
      if (cls) el.classList.add(cls);
      TB_APPLIED = id;
    }
    el.dataset.tskin = id;
    return id;
  }

  /* ---- 리더보드(랭킹) ----
     전체 순위 하나만 둔다 — 기준은 배율이 아니라 총 보유 자본(손 쩐 + 통장) 내림차순. */
  const rkTab = 'all';
  /** 계정 기준 자본 — 처음 만든 자본(20,000) + 플레이 밖에서 늘어난 몫(쿠폰·충전·구제) */
  function capBase() {
    const v = Math.round(Number(Wcap()) || 0);
    return v > 0 ? v : 20000;
  }
  const Wcap = () => (W ? W.cap0 : 0);
  /** 자본 배율 — 손+통장 ÷ 기준 자본 */
  function capMult(total) {
    const base = capBase();
    const t = Math.max(0, Math.round(Number(total) || 0));
    return base > 0 ? t / base : 0;
  }
  /** 배율 표기 — 1.85배 · 250배 · 2,400배 */
  function fmtMultBadge(mult) {
    const m = Number(mult);
    if (!Number.isFinite(m) || m <= 0) return '—';
    if (m >= 100) return fmt(Math.round(m)) + '배';
    return (Math.abs(m - Math.round(m)) < 0.005 && m < 10 ? String(Math.round(m)) : m.toFixed(2)) + '배';
  }
  /** 상승률 표기 — 큰 수는 천%·만% 로 줄여 칸을 넘지 않게 */
  function fmtPctShort(pct) {
    const p = Number(pct);
    if (!Number.isFinite(p)) return '—';
    const a = Math.abs(p);
    const s = p > 0 ? '+' : p < 0 ? '-' : '';
    if (a >= 100000) return s + fmt(Math.round(a / 10000)) + '만%';
    if (a >= 10000) return s + fmt(Math.round(a / 1000)) + '천%';
    return s + a.toFixed(1) + '%';
  }

  function recFromWallet(id, nick, w, adm) {
    const st = w && w.stats && typeof w.stats === 'object' ? w.stats : {};
    const bn = st.byName && typeof st.byName === 'object' ? st.byName : {};
    const sp = st.special && typeof st.special === 'object' ? st.special : {};
    const prog = w && w.prog && typeof w.prog === 'object' ? w.prog : {};
    const bossArr = Array.isArray(prog.boss) ? prog.boss.filter((n) => Number(n) >= 1 && Number(n) <= BOSS_MAX_LV) : [];
    const day = w && w.day && typeof w.day === 'object' ? w.day : {};
    const cos = w && w.cos && typeof w.cos === 'object' ? w.cos : {};
    const chips = Math.max(0, Math.round(Number(w && w.chips) || 0));
    const bank = Math.max(0, Math.round(Number(w && w.bank) || 0));
    const debt = loanDebtOf(w);
    const cap0 = Math.max(1, Math.round(Number(w && w.cap0) || 20000));
    const netTotal = Math.max(0, chips + bank - debt);
    const total = netTotal;
    const base = Math.max(0, Math.round(Number(day.a) || 0));
    const spent = Math.max(0, Math.round(Number(day.s) || 0));
    const sameDay = !day.d || day.d === dayKey();
    const achIds = achIdsOfWallet(w);
    const spendTotal = Math.max(0, Math.round(Number(w && w.spentMoney) || 0));
    const creditPen = Math.max(0, Math.round(Number(w && w.creditPenalty) || 0));
    const repaidCnt = Math.max(0, Math.round(Number(w && w.repaidCount) || 0));
    const styleW = {
      stats: { played: st.played, wins: st.wins, losses: st.losses, maxWin: st.maxWin, maxLoss: st.maxLoss, maxTotal: st.maxTotal, allInWins: st.allInWins, byName: bn },
      spentMoney: spendTotal, creditPenalty: creditPen, repaidCount: repaidCnt, loan: normLoan(w && w.loan),
      /* v2.14.0 — 새 성향 태그 조건(대출·신용·출석·친구·이자)도 같은 지관으로 */
      loanTakenCount: Math.max(0, Math.round(Number(w && w.loanTakenCount) || 0)),
      creditBest: Math.max(0, Math.min(6, Math.round(Number(w && w.creditBest) || 0))),
      attendTotal: Math.max(0, Math.round(Number(w && w.attendTotal) || 0)),
      giftSentTotal: Math.max(0, Math.round(Number(w && w.giftSentTotal) || 0)),
      friends: Array.isArray(w && w.friends) ? w.friends : [],
    };
    return {
      id, nick, chips, bank, total, debt,
      base, spent, day: String(day.d || ''),
      cap0, mult: total / cap0,
      /* 오늘 순위 — 오늘 첫 기록 때 손에 들고 있던 쩐 대비(꾸미기 소비는 빼고, 대출 부채 차감) */
      dpct: base > 0 && sameDay ? (((chips + spent - debt) - base) / base) * 100 : null,
      dmult: base > 0 && sameDay ? (chips + spent - debt) / base : null,
      av: cos.av || 'a0', fr: cos.fr || 'f0', ti: cos.ti || '', nt: cos.nt || 'nt0', cs: cos.cs || 'cs0',
      tb: cos.tb || 'tb0',
      title: titleName(cos.ti || ''),
      gems: Math.max(0, Math.round(Number(w && w.gems) || 0)),
      admin: !!adm,
      hidden: !!(w && w.hideRank),
      /* a211 — 최근 10경기(공개 정보) */
      recent: recentPub(w && w.recentHands),
      maxTotal: Math.max(0, Math.round(Number(st.maxTotal) || 0)),
      played: Math.max(0, Math.round(Number(st.played) || 0)),
      playSec: Math.max(0, Math.round(Number(w && w.playSec) || 0)),
      wins: Math.max(0, Math.round(Number(st.wins) || 0)),
      losses: Math.max(0, Math.round(Number(st.losses) || 0)),
      draws: Math.max(0, Math.round(Number(st.draws) || 0)),
      bestStreak: Math.max(0, Math.round(Number(st.bestStreak) || 0)),
      maxWin: Math.round(Number(st.maxWin) || 0),
      gwang38: Math.round(Number(bn['38광땡']) || 0),
      ttaeng: Math.round(Number(bn['장땡']) || 0),
      jabi: Math.round(Number(sp.jabiWin) || 0),
      amhaeng: Math.round(Number(sp.amhaengWin) || 0),
      gusa: Math.round(Number(sp.gusa) || 0),
      bossBest: bossArr.length ? Math.max(...bossArr.map(Number)) : 0,
      bossCleared: bossArr.length,
      /* a43 — 관리자용 상세 전적 · 업적 · 최근 접속 */
      bd: cos.bd || 'b0',
      lastSeen: Math.max(0, Math.round(Number(w && w.lastSeen) || 0)),
      maxLoss: Math.min(0, Math.round(Number(st.maxLoss) || 0)),
      maxPot: Math.max(0, Math.round(Number(st.maxPot) || 0)),
      byFoldWins: Math.max(0, Math.round(Number(st.byFoldWins) || 0)),
      hands: cleanCounts(bn),
      spec: {
        jabi: Math.round(Number(sp.jabi) || 0), jabiWin: Math.round(Number(sp.jabiWin) || 0),
        amhaeng: Math.round(Number(sp.amhaeng) || 0), amhaengWin: Math.round(Number(sp.amhaengWin) || 0),
        gusa: Math.round(Number(sp.gusa) || 0), gusaWin: Math.round(Number(sp.gusaWin) || 0),
        gusaMeong: Math.round(Number(sp.gusaMeong) || 0), gusaMeongWin: Math.round(Number(sp.gusaMeongWin) || 0),
      },
      ach: achIds,
      /* v2.13.0 — 성향 태그 · 신용 기록 */
      tag: playStyleTagOf(styleW, achIds.length, ACH.length),
      spentMoney: spendTotal, creditPenalty: creditPen, repaidCount: repaidCnt,
    };
  }
  /** 족보별 승리 — 0 이 아닌 항목만(순위 payload 를 가볍게) */
  function cleanCounts(obj) {
    const out = {};
    if (!obj || typeof obj !== 'object') return out;
    Object.keys(obj).forEach((k) => {
      const v = Math.max(0, Math.round(Number(obj[k]) || 0));
      if (v > 0) out[k] = v;
    });
    return out;
  }
  /** 다른 계정 지갑으로 업적 달성 목록을 계산 — 계산하는 동안에만 W 를 그 지갑으로 바꿔 끼운다 */
  function achIdsOfWallet(w) {
    const old = W;
    try {
      W = w && typeof w === 'object' ? w : {};
      if (!W.stats) W.stats = normStats(null, W);
      if (!W.cos) W.cos = { av: 'a0', fr: 'f0', ti: '', bd: 'b0' };
      if (!W.prog) W.prog = normProg(null);
      return achList().filter((a) => a.done).map((a) => a.id);
    } catch (e) { return []; } finally { W = old; }
  }
  /* =========================================================
     v2.24.1 — 🚫 테스트 계정은 순위표(lb)에 절대 올리지 않는다
     · 테스트 신호: ?test=1 · window.__SEOTDA_TEST__ · localStorage 'seotda_test' · navigator.webdriver(자동화)
     · 닉네임 패턴: 테스트·테스터·test/tester·dummy·더미·qa·asdf·검증·섯다…·연말…처럼
       지난 버전 검증에 쓴 계정 이름도 함께 막는다
     · 서버에 이미 올라가 있던 내 테스트 기록은 접속할 때 스스로 지운다.
     ========================================================= */
  const TEST_NICK_RE = /테스트|테스터|검증|더미|dummy|tester|(?:^|[^a-z])test(?:[^a-z]|$)|test[0-9]/i;
  const TEST_NICK_PREFIX_RE = /^(?:asdf|ㅁㄴㅇ|qa[0-9_-]*$|test[0-9_-]*$|연말첫챕|연말스킨|연말한정|연말상자|연말이벤트|연말테스트|이자테스트)/i;
  let TEST_ENV = null;
  function testEnvOn() {
    if (TEST_ENV != null) return TEST_ENV;
    let on = false;
    try {
      const q = new URLSearchParams(location.search || '');
      if (q.has('test')) {
        const v = String(q.get('test') || '').toLowerCase();
        if (v === '' || v === '1' || v === 'true' || v === 'yes') on = true;
      }
    } catch (e) { /* ignore */ }
    try { if (window.__SEOTDA_TEST__) on = true; } catch (e) { /* ignore */ }
    try { if (localStorage.getItem('seotda_test')) on = true; } catch (e) { /* ignore */ }
    try { if (navigator.webdriver) on = true; } catch (e) { /* ignore */ }
    TEST_ENV = on;
    return on;
  }
  function isTestNick(nick) {
    const n = String(nick || '').trim();
    if (!n) return false;
    if (TEST_NICK_RE.test(n)) return true;          /* 이름에 테스트·검증·더미 등이 들어감 */
    return TEST_NICK_PREFIX_RE.test(n);
  }
  /** 지금 이 화면의 계정이 테스트 계정인가 — 순위표에 쓰면 안 되는 계정 */
  function isTestAccount() {
    if (testEnvOn()) return true;
    try { if (isTestNick(W && W.nick)) return true; } catch (e) { /* ignore */ }
    try { if (isTestNick(ACC && ACC.nick)) return true; } catch (e) { /* ignore */ }
    return false;
  }
  /** 순위표에서 빼야 하는 레코드인가 — 테스트 플래그(isTest) · 테스트 닉네임 · 서버에서 지워진 계정 */
  function isTestRecord(r) {
    if (!r) return false;
    if (r.isTest) return true;
    if (isTestNick(r.nick)) return true;
    /* 내 기록은 지워짐 표시와 무관하게 보인다(로그아웃 → 다시 접속 흐름) */
    if (r._src !== 'me') { try { if (r.id && lbGoneHas(r.id)) return true; } catch (e) { /* ignore */ } }
    return false;
  }

  /* 서버에서 지워진 계정 id — 이번 접속에서 본 삭제를 저장해, 다음에 열어도 로컬 지갑으로 되살아나지 않게 한다 */
  const LBGONE_KEY = 'seotda.lbgone.v1';
  let lbGoneSet = null;
  function lbGoneLoad() {
    if (lbGoneSet) return lbGoneSet;
    lbGoneSet = new Set();
    try {
      const arr = JSON.parse(localStorage.getItem(LBGONE_KEY) || '[]');
      if (Array.isArray(arr)) arr.forEach((x) => { if (x) lbGoneSet.add(String(x)); });
    } catch (e) { /* ignore */ }
    return lbGoneSet;
  }
  function lbGoneHas(id) { return !!id && lbGoneLoad().has(String(id)); }
  /** 순위표에 다시 올라온 계정은 「지워짐」 표시를 푼다(로그아웃 뒤 다시 접속한 내 계정 등) */
  function lbGoneDel(id) {
    const v = String(id || '');
    if (!v) return false;
    const set = lbGoneLoad();
    if (!set.delete(v)) return false;
    try { localStorage.setItem(LBGONE_KEY, JSON.stringify([...set].slice(-300))); } catch (e) { /* ignore */ }
    return true;
  }
  function lbGoneAdd(id) {
    const v = String(id || '');
    if (!v) return false;
    const set = lbGoneLoad();
    if (set.has(v)) return false;
    set.add(v);
    try {
      const arr = [...set].slice(-300);
      localStorage.setItem(LBGONE_KEY, JSON.stringify(arr));
    } catch (e) { /* ignore */ }
    return true;
  }
  /** 서버에서 내 순위 기록이 지워졌다면 스스로도 지운다(테스트 계정 정리) */
  let TEST_LB_CLEARED = false;
  function clearMyLbIfTest() {
    if (TEST_LB_CLEARED || !ACC || !isTestAccount()) return;
    TEST_LB_CLEARED = true;
    try { if (Net.boardOf && Net.boardOf(ACC.id)) Net.clearLb(); } catch (e) { /* ignore */ }
  }

  function lbRecord() {
    const st = statsOf();
    const c = cosOf();
    const d = dayBase();
    const total = myAssets();
    const base = Math.max(0, Math.round(d.a || 0));
    const spent = Math.max(0, Math.round(Number(d.s) || 0));
    const hand = Math.max(0, Math.round(W.chips));
    const debt = loanDebt();
    /* 순위표·통계 모달에 보유 자금을 그대로 싣는다(관리자 계정은 순위에서 제외) — 대출 부채는 차감한 순자산 */
    return {
      nick: W.nick || '',
      chips: hand,
      bank: bankVal(),
      total: Math.max(0, Math.round(total)),
      debt,
      base, spent,
      maxTotal: Math.max(0, Math.round(Number(st.maxTotal) || 0)),
      admin: adminActive() || undefined,
      /* 관리자가 순위표에서 숨긴 계정 — 본인 화면·다른 사람 순위표 모두에서 빠진다 */
      hidden: W.hideRank ? true : undefined,
      /* a47 — 관리자 유저 상세에서 보유 보석을 보여 준다 */
      gems: gemsVal(),
      mult: Math.round(capMult(total) * 100) / 100,
      dpct: base > 0 ? Math.round((((hand + spent - debt) - base) / base) * 1000) / 10 : null,
      dmult: base > 0 ? Math.round(((hand + spent - debt) / base) * 100) / 100 : null,
      day: d.d,
      tag: myStyleTag(),
      creditPenalty: W.creditPenalty | 0, repaidCount: W.repaidCount | 0, spentMoney: W.spentMoney | 0,
      /* v2.14.0 — 성향 태그·신용 계산에 쓰는 누적 기록도 함께 공개 */
      creditBest: W.creditBest | 0, loanTakenCount: W.loanTakenCount | 0, attendTotal: W.attendTotal | 0,
      giftSentTotal: W.giftSentTotal | 0, bigLoanClean: W.bigLoanClean | 0,
      bankInterestTotal: W.bankInterestTotal | 0, bankInterestCount: W.bankInterestCount | 0,
      av: c.av, fr: c.fr, ti: c.ti, bd: c.bd, nt: c.nt, cs: c.cs, tb: c.tb, title: titleName(c.ti),
      played: st.played, wins: st.wins, losses: st.losses, draws: st.draws,
      playSec: Math.max(0, Math.round(Number(W.playSec) || 0)),
      bestStreak: st.bestStreak, maxWin: st.maxWin,
      gwang38: st.byName['38광땡'] || 0, ttaeng: st.byName['장땡'] || 0,
      jabi: st.special.jabiWin || 0, amhaeng: st.special.amhaengWin || 0, gusa: st.special.gusa || 0,
      bossBest: bossBestStage(), bossCleared: bossCleared().length,
      /* a43 — 관리자 콘솔/유저 상세용 상세 전적 · 업적 · 최근 접속 */
      lastSeen: Date.now(),
      maxLoss: Math.min(0, Math.round(Number(st.maxLoss) || 0)),
      maxPot: Math.max(0, Math.round(Number(st.maxPot) || 0)),
      byFoldWins: Math.max(0, Math.round(Number(st.byFoldWins) || 0)),
      hands: cleanCounts(st.byName),
      spec: {
        jabi: Math.round(Number(st.special.jabi) || 0), jabiWin: Math.round(Number(st.special.jabiWin) || 0),
        amhaeng: Math.round(Number(st.special.amhaeng) || 0), amhaengWin: Math.round(Number(st.special.amhaengWin) || 0),
        gusa: Math.round(Number(st.special.gusa) || 0), gusaWin: Math.round(Number(st.special.gusaWin) || 0),
        gusaMeong: Math.round(Number(st.special.gusaMeong) || 0), gusaMeongWin: Math.round(Number(st.special.gusaMeongWin) || 0),
      },
      ach: achList().filter((a) => a.done).map((a) => a.id),
      /* a211 — 최근 10경기(공개 정보) */
      recent: recentPub(),
      room: ROOM.id ? { id: ROOM.id, name: ROOM.name, mode: ROOM.mode } : null,
    };
  }
  let lbTimer = 0;
  function publishLb(now) {
    if (!ACC) return;
    /* v2.24.1 — 테스트 계정은 Firebase lb 에 한 건도 쓰지 않는다(이미 있던 내 기록은 지운다) */
    if (isTestAccount()) { clearMyLbIfTest(); return; }
    clearTimeout(lbTimer);
    lbTimer = setTimeout(() => {
      try { if (Net.setTag) Net.setTag(myStyleTag()); } catch (e) { /* ignore */ }
      let ok = false;
      try { ok = Net.publishLb(lbRecord()); } catch (e) { /* ignore */ }
      /* v2.24.1 — 발행에 성공한 적이 있는 계정은 지갑에 시각을 남긴다(서버에서 지워졌는지 판단하는 근거) */
      if (ok && W && ACC) { try { W.lbAt = Date.now(); saveWallet(); } catch (e) { /* ignore */ } }
      /* a211 — 최근 10경기(공개)를 접속 표시에도 싣는다 */
      try { if (Net.setRecent) Net.setRecent(recentPub()); } catch (e) { /* ignore */ }
      if (screen === 'scHome') renderRankBoard();
    }, now ? 0 : 500);
  }
  /** 이 기기에 저장된 다른 계정 — 접속하지 않아도 순위에 들어간다
      v2.24.1 — 테스트 계정과 서버에서 지워진 계정은 여기서도 빼서 서버 lb 와 1:1로 맞춘다. */
  function localRecords() {
    const out = [];
    const me = ACC ? ACC.id : '';
    const board = (Net.boardList ? Net.boardList() : []) || [];
    const boardIds = new Set(board.map((r) => String((r && r.id) || '')));
    /* 순위 구독이 열린 뒤 스냅샷이 다 도착했을 때만 「서버에 없음 = 지워짐」으로 본다 */
    const syncAt = (Net.boardSyncAt ? Net.boardSyncAt() : 0) || 0;
    /* 접속이 살아 있을 때만 「서버에 없음 = 지워짐」으로 본다(오프라인에서 로컬 기록이 몽땅 사라지지 않게) */
    const synced = !!Net.connected && syncAt > 0 && (Date.now() - syncAt) > 2500;
    Store.list().forEach((a) => {
      if (!a || !a.id || a.id === me) return;
      if (isTestNick(a.nick)) return;               /* 테스트 계정 이름 — 순위표에 올리지 않는다 */
      if (lbGoneHas(a.id)) return;                  /* 이 기기에서 서버 삭제를 본 계정 */
      if (Net.boardGone && Net.boardGone(a.id)) { lbGoneAdd(a.id); return; }
      const w = readRaw(WKEY_OF(a.id));
      if (!w || typeof w !== 'object') return;
      /* 서버 순위 스냅샷에 없다 → 지워진 계정(관리자 삭제·테스트 정리). 지갑 데이터는 그대로 둔다.
         (서버 기록이 없는 계정은 순위표에 올리지 않는다 — 순위표는 서버 lb 와 1:1) */
      if (synced && !boardIds.has(String(a.id))) { lbGoneAdd(a.id); return; }
      out.push(recFromWallet(a.id, a.nick, w, a.isAdmin));
    });
    return out;
  }
  /** 순위표 원자료 — 관리자·숨김 계정도 포함한다(콘솔의 유저 관리가 이걸 쓴다) */
  function rankRecords() {
    const map = new Map();
    const put = (rec) => {
      if (!rec || !rec.nick) return;
      /* v2.24.1 — 테스트 계정·서버에서 지워진 계정은 순위표 원자료에도 넣지 않는다 */
      if (isTestRecord(rec)) return;
      const key = String(rec.id || ('n:' + String(rec.nick).toLowerCase()));
      const prev = map.get(key);
      if (!prev || prev._src === 'local' || rec._src === 'me') map.set(key, rec);
    };
    (Net.boardList ? Net.boardList() : []).forEach((r) => put(Object.assign({}, r, { _src: 'net' })));
    localRecords().forEach((r) => put(Object.assign({}, r, { _src: 'local' })));
    if (ACC && W.nick) put(Object.assign(lbRecord(), { id: ACC.id, _src: 'me' }));
    const list = [...map.values()];
    /* a212 — 접속 판정은 계정 id 로 한다. 닉네임만 대조하면 이름이 같은 다른 계정이 함께 온라인으로 보인다 */
    const onlineIds = new Set((presenceCache || []).filter((p) => p && p.accId).map((p) => String(p.accId)));
    const onlineNicks = new Set((presenceCache || []).map((p) => frNickKey(p && p.nick)));
    /* 접속자 presence 의 시각 — 순위 기록의 lastSeen 보다 최신이면 그쪽을 쓴다 */
    const seenMap = new Map();
    (presenceCache || []).forEach((p) => {
      if (!p || !p.nick) return;
      const key = frNickKey(p.nick);
      const t = Number(p.lastSeen) || 0;
      if (!seenMap.has(key) || seenMap.get(key) < t) seenMap.set(key, t);
    });
    const k = dayKey();
    list.forEach((r) => {
      const rid = String(r.id || '');
      r.online = r._src === 'me'
        ? true
        : (!!rid && onlineIds.has(rid)) || (!rid && onlineNicks.has(frNickKey(r.nick)));
      r.lastSeen = Math.max(
        r._src === 'me' ? Date.now() : 0,
        Number(r.lastSeen) || 0,
        Number(r.at) || 0,
        seenMap.get(frNickKey(r.nick)) || 0,
      );
      r.mine = r._src === 'me';
      r.sameDay = !r.day || r.day === k;
      r.admin = !!(r.admin || (r._src === 'me' && adminActive()));
      r.hidden = !!(r.hidden || (r._src === 'me' && W.hideRank));
      const base = Number(r.base) || 0;
      const total = Number(r.total) || 0;
      if (r._src === 'me' || r._src === 'local') {
        /* 내 기기 기록 — 금액을 알고 있으니 배율·퍼센트를 직접 계산한다 */
        r.total = Math.max(0, Math.round(Number(r.total) || 0));
        r.chips = Math.max(0, Math.round(Number(r.chips) || 0));
        r.mult = capMult(r.total);
        const spent = Math.max(0, Math.round(Number(r.spent) || 0));
        const dbt = Math.max(0, Math.round(Number(r.debt) || 0));
        r.dmult = base > 0 ? (r.chips + spent - dbt) / base : null;
        r.pct = base > 0 && r.sameDay ? (((r.chips + spent - dbt) - base) / base) * 100 : null;
        r.abs = r.chips - base;
      } else {
        /* 남의 기록 — 서버가 올린 금액·배율을 그대로 쓴다 */
        r.total = Math.max(0, Math.round(total));
        r.chips = Math.max(0, Math.round(Number(r.chips) || 0));
        const m = Number(r.mult);
        r.mult = Number.isFinite(m) && m > 0 ? m : null;
        const dm = Number(r.dmult);
        r.dmult = r.sameDay && Number.isFinite(dm) && r.dmult != null ? dm : null;
        const dp = Number(r.dpct);
        r.pct = r.sameDay && Number.isFinite(dp) && r.dpct != null ? dp : null;
        r.abs = r.chips - base;
      }
    });
    return list;
  }
  function rankRows() {
    const list = rankRecords();
    /* 관리자 계정과 관리자가 숨긴 계정·테스트 계정은 순위표에 올리지 않는다 */
    const shown = list.filter((r) => !r.admin && !r.hidden && !isTestRecord(r));
    /* a47 — 전체 순위 단일 리스트 · 기준은 배율이 아니라 총 보유 자본(손 쩐 + 통장) 내림차순 */
    shown.sort((a, b) => {
      const d = (Number(b.total) || 0) - (Number(a.total) || 0);
      if (d) return d;
      return String(a.nick).localeCompare(String(b.nick), 'ko');
    });
    return shown;
  }
  function renderRankBoard() {
    const ul = $('#rkList');
    if (!ul) return;
    const rows = rankRows();
    const colEl = $('#rkColVal');
    if (colEl) colEl.textContent = '보유 자본';
    const sub = $('#rkSub');
    if (sub) sub.textContent = rows.length ? `${rows.length}명 · 손 쩐 + 통장 순` : '집계 중…';
    ul.innerHTML = rows.slice(0, 40).map((r, i) => {
      const info = cosInfo({ av: r.av, fr: r.fr, ti: r.ti, nt: r.nt, admin: !!r.admin });
      const seen = seenOf(r);
      const total = Math.max(0, Math.round(Number(r.total) || 0));
      const hand = Math.max(0, Math.round(Number(r.chips) || 0));
      const debt = Math.max(0, Math.round(Number(r.debt) || 0));
      const bank = Number.isFinite(Number(r.bank)) ? Math.max(0, Math.round(Number(r.bank))) : Math.max(0, total + debt - hand);
      const tag = tagOfRecord(r);
      return `<li class="rk-row${r.mine ? ' me' : ''}" data-id="${escapeHTML(String(r.id || ''))}" data-nick="${escapeHTML(r.nick)}" tabindex="0" role="button">
        <span class="rk-no">${i + 1}위</span>
        <span class="rk-who">
          <span class="rk-av ${info.frameCls}">${info.emoji}</span>
          <span class="rk-nm"><span class="rk-nrow"><b class="${info.plateCls}">${escapeHTML(r.nick)}</b>${seen.online ? '<i class="rk-dot" title="지금 접속 중" aria-label="온라인"></i>' : ''}${styleTagHTML(tag, 'sm')}${adminBadgeHTML(r.admin, 'sm')}</span>${info.title ? `<i class="rk-ti ${info.tiCls}">${escapeHTML(info.title)}</i>` : ''}</span>
          ${(!r.mine && r.id && ACC && !isFriend(r.id, r.nick)) ? `<button class="rk-addfr" type="button" data-addfr="${escapeHTML(String(r.id))}" data-nick="${escapeHTML(r.nick)}" title="${escapeHTML(r.nick)}님 친구 추가" aria-label="${escapeHTML(r.nick)}님 친구 추가">＋</button>` : ''}
        </span>
        <span class="rk-val"><b class="rk-money">${fmt(total)}쩐</b><small>손 ${fmt(hand)} · 통장 ${fmt(bank)}${debt ? ` · 💳 부채 ${fmt(debt)}` : ''}</small></span>
      </li>`;
    }).join('');
    const empty = $('#rkEmpty');
    if (empty) {
      empty.hidden = rows.length > 0;
      empty.textContent = adminActive()
        ? '관리자 계정은 순위표에 오르지 않습니다.'
        : '기록을 모으는 중…';
    }
    /* 관리자 계정이면 순위표 위에 안내를 붙인다 */
    const head = $('.rankboard');
    if (head) {
      let note = $('#rkAdminNote');
      if (adminActive()) {
        if (!note) {
          note = document.createElement('p');
          note.id = 'rkAdminNote';
          note.className = 'rk-admin-note';
          head.insertBefore(note, head.firstChild);
        }
        note.textContent = '관리자 모드 — 내 기록은 순위표에서 제외됩니다';
        note.hidden = false;
      } else if (note) {
        note.hidden = true;
      }
    }
  }
  function openRankUser(id, nick) {
    const rec = rankRows().find((r) => (id && String(r.id) === String(id)) || (!id && r.nick === nick));
    openUserStats(rec || { nick, id });
  }

  /** v2.19.2 — 접속 상태 칩: 접속 중이면 「● 온라인」, 아니면 「○ 오프라인 · N분 전」
     (순위표·친구창·친구찾기에서 오프라인 전 접속자도 누가 언제 왔는지 보이게) */
  function liveChipHTML(seen, cls) {
    const s = seen || { online: false, text: '' };
    if (s.online) return `<span class="live-chip on ${cls || ''}" title="지금 접속 중"><b>●</b> 온라인</span>`;
    const when = s.text && s.text !== '접속 기록 없음' ? s.text : '';
    return `<span class="live-chip off ${cls || ''}" title="${when ? '마지막 접속 ' + escapeHTML(when) : '접속 기록 없음'}"><b>○</b> 오프라인${when ? ' · ' + escapeHTML(when) : ''}</span>`;
  }
  /** 친구·계정 하나의 접속 상태 — 순위 기록(lb) + 접속 표시를 함께 본다 */
  function seenOfPerson(rec) {
    if (!rec) return { online: false, ms: 0, text: '접속 기록 없음' };
    const id = String(rec.id || '');
    const nk = String(rec.nick || '').trim().toLowerCase();
    const r = (Net.boardList ? Net.boardList() : []).find((x) => (id && String(x.id) === id) || (!id && x.nick && String(x.nick).trim().toLowerCase() === nk))
      || (id ? null : localRecords().find((x) => String(x.nick || '').trim().toLowerCase() === nk));
    const base = Object.assign({}, r || {}, { id: id || (r && r.id) || '', nick: rec.nick || (r && r.nick) || '' });
    return seenOf(base);
  }

  /* ---- 남의(또는 내) 계정 통계 ---- */
  /* a43 — 최근 접속 표시: 접속 중이면 「● 온라인 중」, 아니면 「방금 전 / N분 전 / N시간 전 / N일 전」 */
  function fmtSeen(ms, online) {
    if (online) return '● 온라인 중';
    const t = Math.max(0, Number(ms) || 0);
    if (!t) return '접속 기록 없음';
    const diff = Math.max(0, Date.now() - t);
    if (diff < 60000) return '방금 전';
    if (diff < 3600000) return Math.floor(diff / 60000) + '분 전';
    if (diff < 86400000) return Math.floor(diff / 3600000) + '시간 전';
    const days = Math.floor(diff / 86400000);
    if (days < 30) return days + '일 전';
    if (days < 365) return Math.floor(days / 30) + '개월 전';
    return Math.floor(days / 365) + '년 전';
  }
  /** 기록 하나의 접속 상태 — a212: online 표시만 믿지 않고, 최근 하트비트(55초 이내)일 때만 온라인 */
  function onlineTTL() { return Math.max(15000, Number(Net.presenceTTL) || 60000); }
  function seenOf(r) {
    const ms = Math.max(0, Number(r && r.lastSeen) || 0, Number(r && r.at) || 0);
    /* v2.19.2 — 순위 기록(lb)의 online 표시는 앱을 그냥 닫으면 true 로 남는다.
       그래서 「기록이 최근이면 온라인」으로 보면 이미 나간 사람이 1분씩 온라인으로 보였다.
       이제 접속 중인지는 접속 표시(presence)로만 정하고, 없으면 오프라인 + 마지막 접속 시각으로 보여 준다. */
    const id = String((r && r.id) || '');
    const nk = frNickKey(r && r.nick);
    const live = (presenceCache || []).some((p) => p && p.nick
      && ((id && String(p.accId || '') === id) || (nk && frNickKey(p.nick) === nk)));
    const me = !!(r && r.mine) || !!(ACC && id && String(ACC.id) === id);
    const online = live || me;
    return { online, ms: live ? Date.now() : ms, text: fmtSeen(live ? Date.now() : ms, online) };
  }
  function seenStamp(ms) {
    const t = Number(ms) || 0;
    if (!t) return '';
    const d = new Date(t);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }
  function dayBaseOf(r) { return Math.max(0, Math.round(Number(r && r.base) || 0)); }
  function dayPctOf(r) {
    if (r && r.pct != null && Number.isFinite(Number(r.pct))) return Number(r.pct);
    if (r && r.dpct != null && Number.isFinite(Number(r.dpct))) return Number(r.dpct);
    const base = dayBaseOf(r);
    const hand = Math.max(0, Math.round(Number(r && r.chips) || 0));
    return base > 0 ? ((hand - base) / base) * 100 : null;
  }
  /** 관리자 전용 — 한 계정의 모든 전적과 업적 달성 현황 */
  function adminDetailHTML(r, mine) {
    const seen = seenOf(r);
    const hands = r.hands && typeof r.hands === 'object' ? r.hands : null;
    const spec = r.spec && typeof r.spec === 'object' ? r.spec : {};
    const achIds = Array.isArray(r.ach) ? r.ach : null;
    const winRate = (Number(r.wins) || 0) + (Number(r.losses) || 0)
      ? Math.round(((Number(r.wins) || 0) / ((Number(r.wins) || 0) + (Number(r.losses) || 0))) * 100) : 0;
    const hand = Math.max(0, Math.round(Number(r.chips) || 0));
    const bank = Math.max(0, Math.round(Number(r.bank) || 0));
    const total = Math.max(0, Math.round(Number(r.total) || (hand + bank)));
    const cell = (label, value, sub, cls) => `<div class="ucell"><span>${escapeHTML(label)}</span><b class="${cls || ''}">${value}</b>${sub ? `<i>${escapeHTML(sub)}</i>` : ''}</div>`;
    const handNames = hands ? Object.keys(hands).sort((a, b) => hands[b] - hands[a]) : [];
    const handSum = handNames.reduce((s, n) => s + (Number(hands[n]) || 0), 0);
    const handHTML = handNames.length
      ? handNames.map((n) => `<span class="ad-hand${hands[n] ? ' has' : ''}"><em>${escapeHTML(n)}</em><b>${fmt(hands[n])}</b></span>`).join('')
      : '<p class="ad-empty">족보별 승리 기록이 없습니다.</p>';
    const achKnown = achIds ? achIds.filter((id) => ACH.some((a) => a.id === id)) : null;
    const achTotal = achKnown ? achKnown.length : 0;
    const chHTML = ACH_CH.filter((m) => !m.chain).map((m) => {
      const list = ACH.filter((a) => a.ch === m.n);
      const got = achKnown ? list.filter((a) => achKnown.indexOf(a.id) >= 0) : [];
      const full = list.length > 0 && got.length === list.length;
      return `<div class="ad-ach-ch${full ? ' full' : ''}">
        <span class="ac-ic">${m.ic}</span>
        <span class="ac-tx"><b>Chapter ${m.n} · ${escapeHTML(m.name)}</b>
          <i>${achKnown ? (got.length ? got.map((a) => escapeHTML(a.name)).join(' · ') : '달성한 업적 없음') : '업적 기록이 서버에 없습니다'}</i></span>
        <span class="ac-n"><b>${achKnown ? got.length : '—'}</b>/${list.length}</span>
      </div>`;
    }).join('');
    return `
      <div class="ad-seen${seen.online ? ' on' : ''}">
        <b>${seen.online ? '● 온라인 중' : '최근 접속 ' + escapeHTML(seen.text)}</b>
        ${seen.ms ? `<span>${escapeHTML(seenStamp(seen.ms))}${seen.online ? ' · 지금 접속 중' : ''}</span>` : '<span>아직 접속 기록이 없습니다</span>'}
      </div>
      <div class="st-sec-title">전체 전적 <small>관리자 전용 보기</small></div>
      <div class="ugrid">
        ${cell('총 판수', fmt(Number(r.played) || 0) + '판')}
        ${cell('승 / 패 / 무', `${fmt(Number(r.wins) || 0)} / ${fmt(Number(r.losses) || 0)} / ${fmt(Number(r.draws) || 0)}`, `기권승 ${fmt(Number(r.byFoldWins) || 0)}`)}
        ${cell('승률', winRate + '%', '승÷(승+패)')}
        ${cell('총 플레이 시간', fmtPlay(r.playSec), '이 계정이 켜 둔 시간')}
        ${cell('보유 쩐', fmt(total) + '쩐', `손 ${fmt(hand)} · 통장 ${fmt(bank)}`)}
        ${cell('보유 보석', '💎 ' + fmt(Math.max(0, Number(r.gems) || 0)), '꾸미기 전용 재화')}
        ${cell('계정 ID', `<code class="ad-id">${escapeHTML(String(r.id || '기록 없음'))}</code>`, '관리자 콘솔에서 이 계정으로 조종')}
        ${cell('역대 최고 자금', fmt(Math.max(0, Number(r.maxTotal) || 0)) + '쩐', '손+통장 최대치')}
        ${cell('최대 단일 수익', fmt(Math.max(0, Number(r.maxWin) || 0)) + '쩐', '한 판 최고', Number(r.maxWin) > 0 ? 'up' : '')}
        ${cell('최대 단일 손실', fmt(Math.abs(Math.min(0, Number(r.maxLoss) || 0))) + '쩐', '한 판 최대 손실', Number(r.maxLoss) < 0 ? 'down' : '')}
        ${cell('최대 판돈', fmt(Math.max(0, Number(r.maxPot) || 0)) + '쩐', '참여한 가장 큰 판')}
        ${cell('최다 연승', fmt(Number(r.bestStreak) || 0) + '연승')}
        ${cell('보스전', (Number(r.bossCleared) || 0) >= BOSS_STAGES.length ? '올클리어' : `${Number(r.bossCleared) || 0}/${BOSS_STAGES.length}`, r.bossBest ? `최고 ${r.bossBest}단계` : '기록 없음')}
        ${cell('자본 배율', fmtMultBadge(Number(r.mult) || 0), '계정 기준 자본 대비')}
        ${cell('오늘 손익', fmtPct(dayPctOf(r)), dayBaseOf(r) ? `기준 ${fmt(dayBaseOf(r))}쩐` : '오늘 첫 손 쩐 대비', dayPctOf(r) > 0 ? 'up' : dayPctOf(r) < 0 ? 'down' : '')}
      </div>
      <div class="st-sec-title">최근 10경기 <small>공개 정보 · 결과 · 내 패 · 손익</small></div>
      ${recentHandsHTML(r.recent, { mine })}
      <div class="st-sec-title">족보별 승리 <small>${hands ? fmt(handSum) + '승 집계' : '기록 없음'}</small></div>
      <div class="ad-hands">${handHTML}</div>
      <div class="st-sec-title">특수패 적중</div>
      <div class="ad-specs">
        <span class="ad-sp"><em>땡잡이</em><b>${fmt(Number(spec.jabi) || 0)}회</b><i>${fmt(Number(spec.jabiWin) || 0)}승</i></span>
        <span class="ad-sp"><em>암행어사</em><b>${fmt(Number(spec.amhaeng) || 0)}회</b><i>${fmt(Number(spec.amhaengWin) || 0)}승</i></span>
        <span class="ad-sp"><em>구사</em><b>${fmt(Number(spec.gusa) || 0)}회</b><i>재경기 ${fmt(Number(spec.gusaWin) || 0)}승</i></span>
        <span class="ad-sp"><em>멍텅구리</em><b>${fmt(Number(spec.gusaMeong) || 0)}회</b><i>${fmt(Number(spec.gusaMeongWin) || 0)}승</i></span>
      </div>
      <div class="st-sec-title">업적 달성 현황 <small>${achKnown ? `${achTotal}/${ACH.length}` : '기록 없음'}</small></div>
      <div class="ad-achs">${chHTML}</div>
      ${mine ? '<p class="cos-hint">이 화면은 관리자 모드에서만 보입니다.</p>' : ''}`;
  }
  function userStatsHTML(r, mine) {
    const info = cosInfo({ av: r.av, fr: r.fr, ti: r.ti, bd: r.bd, nt: r.nt, cs: r.cs, admin: !!(r.admin || (mine && adminActive())) });
    const played = Number(r.played) || 0;
    const wins = Number(r.wins) || 0;
    const losses = Number(r.losses) || 0;
    const rate = wins + losses ? Math.round((wins / (wins + losses)) * 100) : 0;
    const total = Number(r.total) || 0;
    const base = Number(r.base) || 0;
    const mult = Number(r.mult) || (mine ? capMult(total) : 0);
    const hand = Number.isFinite(Number(r.chips)) ? Math.max(0, Math.round(Number(r.chips))) : total;
    const pct = r.pct != null ? r.pct
      : (base > 0 ? ((hand - base) / base) * 100 : (r.dpct != null ? Number(r.dpct) : null));
    const bossN = Number(r.bossCleared) || 0;
    const bossTxt = bossN >= BOSS_STAGES.length ? '올클리어' : `${bossN}/${BOSS_STAGES.length}`;
    const isAdm = !!(r.admin || (mine && adminActive()));
    /* a43 — 관리자 모드에서는 최근 접속을 정확히 보여 준다 */
    const viewerAdm = adminActive();
    const seen = seenOf(r);
    /* v2.19.2 — 관리자가 아니어도 오프라인 계정의 마지막 접속을 보여 준다 */
    const seenText = viewerAdm
      ? (seen.online ? '● 온라인 중' : (seen.ms ? '최근 접속 ' + seen.text : '○ 접속 기록 없음'))
      : (seen.online
        ? '● 온라인'
        : (seen.ms ? '○ 오프라인 · ' + seen.text : '○ 오프라인'));
    const maxTotal = Math.max(0, Math.round(Number(r.maxTotal) || 0));
    const cell = (label, value, sub, cls) => `<div class="ucell"><span>${escapeHTML(label)}</span><b class="${cls || ''}">${value}</b>${sub ? `<i>${escapeHTML(sub)}</i>` : ''}</div>`;
    /* 자금은 이제 순위표·통계 모두에서 금액 그대로 보여 준다(관리자 계정은 순위에서만 제외) */
    const debtN = Math.max(0, Math.round(Number(r.debt) || 0));
    const moneyCell = cell(mine ? '내 자산' : '총 자금', fmt(total) + '쩐', debtN > 0 ? `손+통장 − 💳 부채 ${fmt(debtN)}` : '손+통장');
    const standard = `
      <div class="ugrid">
        ${cell('총 판수', fmt(played) + '판')}
        ${cell('총 플레이 시간', fmtPlay(r.playSec), '이 계정이 섯다를 즐긴 시간')}
        ${cell('승률', rate + '%', `${fmt(wins)}승 ${fmt(losses)}패`)}
        ${moneyCell}
        ${cell('자본 배율', fmtMultBadge(mult), '계정 기준 자본 대비')}
        ${cell('역대 최고 자금', fmt(maxTotal) + '쩐', '손+통장 최대치')}
        ${cell('오늘 손익', fmtPct(pct), base ? `기준 ${fmt(base)}쩐` : '오늘 첫 손 쩐 대비', pct > 0 ? 'up' : pct < 0 ? 'down' : '')}
        ${cell('최대 단일 수익', fmt(Math.max(0, Number(r.maxWin) || 0)), '한 판 최고')}
        ${cell('최다 연승', fmt(Number(r.bestStreak) || 0) + '연승')}
      </div>
      <div class="st-sec-title">주요 족보 <small>승리 기준</small></div>
      <div class="ugrid">
        ${cell('38광땡', fmt(Number(r.gwang38) || 0) + '승')}
        ${cell('장땡', fmt(Number(r.ttaeng) || 0) + '승')}
        ${cell('땡잡이 적중', fmt(Number(r.jabi) || 0) + '회')}
        ${cell('암행어사 적중', fmt(Number(r.amhaeng) || 0) + '회')}
        ${cell('구사 뒤집기', fmt(Number(r.gusa) || 0) + '회')}
        ${cell('보스전 클리어', bossTxt)}
      </div>
      <div class="st-sec-title">최근 10경기 <small>공개 정보 · 결과 · 내 패 · 손익</small></div>
      ${recentHandsHTML(r.recent, { mine })}
      <p class="unote">통계는 그 계정이 자기 기기에서 만든 기록을 서버에 남긴 값입니다. 접속하지 않은 계정도 마지막으로 남긴 기록으로 순위에 오릅니다. 보유 자금(손+통장)과 역대 최고 자금도 함께 표시합니다.</p>`;
    /* 관리자 모드에서는 간단한 통계 대신 「전체 전적 + 업적 현황」을 보여 준다 */
    /* 남의 상세에도 그 사람이 고른 배경을 은은하게 깔아 준다 */
    const heroBd = BACKDROPS.some((b) => b.id === r.bd) && r.bd !== 'b0' ? ` bd-surface bd-${r.bd}` : '';
    return `
      <div class="uhero${heroBd}">
        <span class="rk-av ${info.frameCls}">${info.emoji}</span>
        <span class="uhero-txt">
          <b>${escapeHTML(r.nick || '?')}${adminBadgeHTML(isAdm)}</b>
          ${info.title ? `<i class="rk-ti ${info.tiCls}">${escapeHTML(info.title)}</i>` : ''}
          <span>${seenText} · ${r.bossBest ? `최고 ${r.bossBest}단계` : '보스전 기록 없음'}</span>
        </span>
      </div>
      ${skinPairHTML(r.cs || (mine ? myCardSkin() : 'cs0'), r.tb || (mine ? myTableSkin() : 'tb0'), { cls: 'psk-user' })}
      ${isAdm ? '<p class="ad-note"><b>관리자 계정</b><span>오늘 순위·전체 순위 경쟁에서 제외됩니다.</span></p>' : ''}
      ${viewerAdm ? adminDetailHTML(r, mine) : standard}`;
  }
  function openUserStats(rec) {
    if (!rec) return;
    const nick = rec.nick || '? ';
    const mine = !!(W.nick && String(rec.nick).trim().toLowerCase() === String(W.nick).trim().toLowerCase());
    /* 순위표에서 빠진 관리자 계정도 통계는 볼 수 있게, 서버 기록·이 기기 기록에서 직접 찾는다 */
    const same = (r) => (rec.id && String(r.id) === String(rec.id))
      || String(r.nick || '').trim().toLowerCase() === String(rec.nick || '').trim().toLowerCase();
    const found = mine ? null
      : (Net.boardList ? Net.boardList() : []).find(same) || localRecords().find(same) || null;
    const full = mine
      ? Object.assign(recFromWallet(ACC ? ACC.id : 'me', W.nick, W, adminActive()), rec)
      : Object.assign({}, found || {}, rec, found ? {} : { admin: adminOfNick(rec.nick) });
    /* a211 — 순위 기록에 없으면 접속 표시(presence)에 실린 최근 10경기를 쓴다 */
    if (!mine && (!Array.isArray(full.recent) || !full.recent.length)) {
      const key = frNickKey(rec.nick);
      const pr = (presenceCache || []).find((x) => rec.id && String(x.accId || '') === String(rec.id))
        || (presenceCache || []).find((x) => frNickKey(x.nick) === key);
      if (pr && Array.isArray(pr.recent) && pr.recent.length) full.recent = pr.recent;
    }
    $('#userBody').innerHTML = userStatsHTML(full, mine) +
      `<div class="rowbtns">
        ${mine ? '<button class="btn primary" id="userMyStats" type="button">내 전적 자세히</button>' : `<button class="btn primary" id="userAddFr" type="button">친구 추가</button>`}
        <button class="btn ghost" data-close="modalUser" type="button">닫기</button>
      </div>`;
    $('#userTitle').textContent = mine ? '내 계정' : '계정 정보';
    $('#userSub').textContent = mine ? '내 기록' : '남의 기록 보기';
    openModal('modalUser');
    const add = $('#userAddFr');
    if (add) add.onclick = () => {
      if (!full.id) { toast('이 계정은 친구로 추가할 수 없습니다', true); return; }
      friendRequest(full);
    };
    const my = $('#userMyStats');
    if (my) my.onclick = () => { closeModal('modalUser'); openStats(); };
  }

  /* ---- 친구 ---- */
  function frListOf(kind) {
    if (!Array.isArray(W[kind])) W[kind] = [];
    return W[kind];
  }
  function isFriend(id, nick) {
    return frListOf('friends').some((f) => (id && String(f.id) === String(id)) || (nick && frNickEq(f.nick, nick)));
  }
  /** 닉네임 비교 — 대소문자·공백은 구분하지 않는다 */
  function frNickKey(s) { return String(s == null ? '' : s).replace(/\s+/g, '').toLowerCase(); }
  function frNickEq(a, b) { const k = frNickKey(a); return !!k && k === frNickKey(b); }
  /** 접속 중인가 — 계정 id 우선(한 사람이 여러 탭·이름이 같아도 정확하게), 없으면 닉네임 */
  function frOnlineOf(rec) {
    if (!rec) return false;
    const list = presenceCache || [];
    const id = String(rec.id || '');
    if (id && list.some((p) => String(p.accId || '') === id)) return true;
    return !!(rec.nick && list.some((p) => frNickEq(p.nick, rec.nick)));
  }
  function saveFr() { saveWallet(); }
  function friendRequest(rec) {
    if (!rec || !rec.id) { toast('그 계정에는 친구 요청을 보낼 수 없습니다', true); return; }
    if (!ACC) { toast('계정으로 로그인해야 친구를 추가할 수 있습니다', true); return; }
    const rid = String(rec.id);
    if (rid === String(ACC.id) || (W.nick && frNickEq(rec.nick, W.nick))) { toast('나 자신입니다', true); return; }
    if (isFriend(rid, rec.nick)) { toast('이미 친구입니다'); return; }
    /* 상대가 먼저 요청해 둔 상태면 요청을 또 보내지 않고 바로 수락한다 */
    const inb = frListOf('frIn');
    const have = inb.find((f) => String(f.id) === rid);
    if (have) { friendAccept(have); return; }
    const out = frListOf('frOut');
    if (!out.some((f) => String(f.id) === rid)) {
      out.push({ id: rid, nick: rec.nick, at: Date.now() });
      saveFr();
    }
    const ok = Net.sendFriend(rid, { t: 'req', from: { id: ACC.id, nick: W.nick }, to: rid, nick: W.nick });
    toast(ok ? `${rec.nick}님에게 친구 요청을 보냈습니다` : '실시간 연결이 필요합니다 — 잠시 뒤 다시 시도해 주세요', !ok);
    renderFriends();
  }
  function friendAccept(rec, quiet) {
    if (!rec || !rec.id) return { err: '그 계정은 친구로 추가할 수 없습니다' };
    const rid = String(rec.id);
    const fr = frListOf('friends');
    const had = fr.some((f) => String(f.id) === rid);
    if (!had) fr.push({ id: rid, nick: rec.nick, at: Date.now() });
    W.frIn = frListOf('frIn').filter((f) => String(f.id) !== rid);
    W.frOut = frListOf('frOut').filter((f) => String(f.id) !== rid);
    saveFr();
    /* 수락은 상대 메일박스에 보관되므로, 상대가 지금 오프라인이어도 나중에 접속할 때 받는다 */
    if (ACC) Net.sendFriend(rid, { t: 'acc', from: { id: ACC.id, nick: W.nick }, to: rid, nick: W.nick });
    Net.clearFriendReq(rid);
    if (!quiet && !had) toast(`${rec.nick}님과 친구가 되었습니다`);
    renderFriends();
    renderHome();
    return { ok: true, id: rid, nick: rec.nick };
  }
  function friendReject(rec) {
    if (!rec) return;
    const rid = String(rec.id);
    W.frIn = frListOf('frIn').filter((f) => String(f.id) !== rid);
    W.frOut = frListOf('frOut').filter((f) => String(f.id) !== rid);
    /* 거절한 요청이 나중에 다시 배달되어도 또 뜨지 않게 시각을 적어 둔다 */
    if (!W.frRejected || typeof W.frRejected !== 'object') W.frRejected = {};
    W.frRejected[rid] = Math.max(Date.now(), Number(rec.at) || 0);
    saveFr();
    if (ACC && rid) Net.sendFriend(rid, { t: 'rej', from: { id: ACC.id, nick: W.nick }, to: rid, nick: W.nick });
    Net.clearFriendReq(rid);
    renderFriends();
    renderHome();
  }
  function friendRemove(rec) {
    if (!rec) return;
    W.friends = frListOf('friends').filter((f) => String(f.id) !== String(rec.id));
    saveFr();
    renderFriends();
    renderHome();
    toast('친구에서 뺐습니다');
  }

  /* ---------------------------------------------------------
     a212 — 친구끼리 무료 💎1 보석 선물 (하루 1회 · 한국 시간 날짜 기준)
     · 보내는 사람의 보석은 줄지 않는다(무료)
     · 보낸 선물은 브로커 retained 에 남아 상대가 나중에 접속해도 한 번은 받는다
     · 받는 순간 자동으로 +1💎 지급, 받았음을 보낸 친구에게 알린다(중복 수령 금지)
     --------------------------------------------------------- */
  const giftDay = () => dayKeyKST();
  const giftSentKey = (id) => `${String(id)}:${giftDay()}`;
  function gemGiftSentToday(rec) {
    if (!rec || !rec.id || !W.friendGiftSent) return false;
    return !!W.friendGiftSent[giftSentKey(rec.id)];
  }
  function gemGiftAckToday(rec) {
    if (!rec || !rec.id || !W.friendGiftAck) return false;
    return W.friendGiftAck[String(rec.id)] === giftDay();
  }
  /** 친구 한 명에게 무료 💎1 보석 — 하루에 한 번만 */
  function sendGemGift(rec, quiet) {
    if (!rec || !rec.id) return { err: '그 친구에게는 보낼 수 없습니다' };
    if (!ACC) return { err: '계정으로 로그인해야 선물할 수 있습니다' };
    const rid = String(rec.id);
    if (rid === String(ACC.id)) return { err: '나 자신에게는 보낼 수 없습니다' };
    if (!isFriend(rid, rec.nick)) return { err: '친구에게만 보낼 수 있습니다' };
    const key = giftSentKey(rid);
    if (!W.friendGiftSent || typeof W.friendGiftSent !== 'object') W.friendGiftSent = {};
    if (W.friendGiftSent[key]) return { err: '오늘은 이미 보냈습니다 — 내일 다시 보낼 수 있습니다', already: true };
    const ok = Net.sendGift(rid, { t: 'gem', gems: 1, day: giftDay(), nick: W.nick, from: { id: ACC.id, nick: W.nick } });
    if (!ok) return { err: '실시간 연결이 필요합니다 — 잠시 뒤 다시 시도해 주세요' };
    W.friendGiftSent[key] = Date.now();
    const keys = Object.keys(W.friendGiftSent);
    if (keys.length > 60) keys.slice(0, keys.length - 60).forEach((k) => { delete W.friendGiftSent[k]; });
    /* v2.14.0 — 누적 선물 횟수(업적·신용·성향 태그) */
    W.giftSentTotal = Math.max(0, Math.round(Number(W.giftSentTotal) || 0)) + 1;
    saveFr();
    if (!quiet) toast(`💎1 보석을 ${rec.nick}님에게 보냈습니다`);
    if (!W.muted && !quiet) { try { sfx.gem(); } catch (e) { /* ignore */ } }
    renderFriends();
    try { announceAchievements(); } catch (e) { /* ignore */ }
    return { ok: true, id: rid, day: giftDay() };
  }
  /** 「💎 모든 친구에게 다 보내기」 — 오늘 아직 안 보낸 친구 전원에게 한 번에 */
  function sendGemsToAll() {
    if (!ACC) { toast('계정으로 로그인해야 선물할 수 있습니다', true); return { err: 'no-account' }; }
    const friends = frListOf('friends').slice();
    if (!friends.length) { toast('아직 친구가 없습니다', true); return { err: 'no-friends' }; }
    if (!Net.connected) { toast('실시간 연결이 필요합니다 — 잠시 뒤 다시 시도해 주세요', true); return { err: 'offline' }; }
    const left = friends.filter((f) => !gemGiftSentToday(f));
    if (!left.length) { toast('오늘은 모든 친구에게 이미 보냈습니다 — 내일 다시 보낼 수 있습니다'); return { ok: true, sent: 0, total: friends.length }; }
    let n = 0;
    left.forEach((f) => { const r = sendGemGift(f, true); if (r && r.ok) n++; });
    if (n) toast(`💎1 보석을 친구 ${n}명에게 보냈습니다${friends.length > n ? ` (이미 보낸 ${friends.length - n}명 제외)` : ''}`);
    else toast('보내지 못했습니다 — 실시간 연결을 확인해 주세요', true);
    if (n && !W.muted) { try { sfx.gem(); } catch (e) { /* ignore */ } }
    renderFriends();
    if (n) { try { announceAchievements(); } catch (e) { /* ignore */ } }
    return { ok: n > 0, sent: n, total: friends.length };
  }
  /** 친구에게서 온 보석 선물 수령 — 같은 선물은 두 번 받지 않는다 */
  function onGemGift(msg) {
    if (!msg || !ACC) return;
    const fromId = String(msg.fromId || (msg.from && msg.from.id) || '');
    const fromNick = String(msg.nick || (msg.from && msg.from.nick) || '').slice(0, 10) || '친구';
    if (!fromId || fromId === String(ACC.id)) return;
    if (msg.to && String(msg.to) !== String(ACC.id)) return;
    if (!W.friendGiftGot || typeof W.friendGiftGot !== 'object') W.friendGiftGot = {};
    const day = String(msg.day || giftDay()).slice(0, 10);
    const key = `${fromId}:${day}`;
    if (W.friendGiftGot[key]) { Net.clearGift(fromId); Net.sendGiftAck(fromId, { day }); return; }
    const n = Math.max(1, Math.round(Number(msg.gems) || 1));
    W.friendGiftGot[key] = Date.now();
    const keys = Object.keys(W.friendGiftGot);
    if (keys.length > 60) keys.slice(0, keys.length - 60).forEach((k) => { delete W.friendGiftGot[k]; });
    saveFr();
    payGems(n);
    renderGemBits();
    renderHome();
    Net.clearGift(fromId);
    Net.sendGiftAck(fromId, { day });
    toast(`🎁 ${fromNick}님에게서 💎${n} 보석을 받았습니다`);
    if (!W.muted) { try { sfx.gem(); } catch (e) { /* ignore */ } }
    if ($('#modalFriends') && !$('#modalFriends').hidden) renderFriends();
  }
  /** 보낸 선물을 친구가 받았다는 확인 */
  function onGemGiftAck(msg) {
    if (!msg) return;
    const fromId = String(msg.fromId || (msg.from && msg.from.id) || '');
    if (!fromId) return;
    if (!W.friendGiftAck || typeof W.friendGiftAck !== 'object') W.friendGiftAck = {};
    if (!W.frRejected || typeof W.frRejected !== 'object') W.frRejected = {};
    const day = String(msg.day || giftDay()).slice(0, 10);
    const before = W.friendGiftAck[fromId];
    W.friendGiftAck[fromId] = day;
    saveFr();
    Net.clearGiftAck(fromId);
    if (before !== day && $('#modalFriends') && !$('#modalFriends').hidden) renderFriends();
  }
  /** 접속할 때마다 아직 수락되지 않은 내 요청을 다시 보관한다 — 요청이 유실되지 않게 */
  function retryPendingFriendReqs() {
    if (!ACC || !ACC.id || !Net.connected) return 0;
    const out = frListOf('frOut').filter((f) => f && f.id && !isFriend(f.id, f.nick));
    out.forEach((f) => {
      Net.sendFriend(String(f.id), { t: 'req', from: { id: ACC.id, nick: W.nick }, to: String(f.id), nick: W.nick });
    });
    return out.length;
  }
  /** 로그아웃·계정 전환 전에 내 접속 표시를 즉시 내린다 — 이전 계정이 온라인으로 남지 않게 */
  function goOffline() {
    try { Net.markOffline(); } catch (e) { /* ignore */ }
    presenceCache = (presenceCache || []).filter((p) => !p.me);
  }
  /** 친구 요청·수락·초대 수신 — 보관된 메일박스(frq/fra)와 실시간 초대(fr) 둘 다 들어온다 */
  function onFriendMsg(msg, kind) {
    if (!msg || !msg.t || !ACC) return;
    const from = { id: String(msg.fromId || (msg.from && msg.from.id) || ''), nick: String(msg.nick || (msg.from && msg.from.nick) || '').slice(0, 10) };
    if (!from.id || !from.nick) return;
    if (msg.to && String(msg.to) !== String(ACC.id)) return;
    if (from.id === String(ACC.id)) return;
    /* 방 초대 — 친구 요청과 같은 주소(fr 토픽)로 온다 */
    if (msg.t === 'inv') { receiveInvite(Object.assign({}, msg, { nick: from.nick, fromId: from.id })); return; }
    if (msg.t === 'req') {
      /* 거절한 요청이 보관에서 다시 배달되면 조용히 지운다 */
      const rejAt = Number((W.frRejected || {})[from.id]) || 0;
      if (rejAt && Number(msg.at || 0) <= rejAt) { Net.clearFriendReq(from.id); return; }
      /* 이미 친구면 수락 답장만 다시 보내고 받은 요청은 지운다(요청이 보관되어 다시 와도 중복되지 않게) */
      if (isFriend(from.id, from.nick)) {
        if (ACC) Net.sendFriend(from.id, { t: 'acc', from: { id: ACC.id, nick: W.nick }, to: from.id, nick: W.nick });
        Net.clearFriendReq(from.id);
        return;
      }
      const inb = frListOf('frIn');
      const already = inb.some((f) => String(f.id) === from.id);
      if (!already) {
        const out = frListOf('frOut');
        /* 내가 먼저 요청한 상대라면 서로 요청한 것이므로 바로 친구가 된다 */
        if (out.some((f) => String(f.id) === from.id)) { friendAccept({ id: from.id, nick: from.nick }); return; }
        inb.push({ id: from.id, nick: from.nick, at: Number(msg.at) || Date.now() });
      } else {
        const row = inb.find((f) => String(f.id) === from.id);
        if (row) { row.nick = from.nick || row.nick; row.at = Number(msg.at) || row.at || Date.now(); }
      }
      saveFr();
      if (!already) {
        toast(`${from.nick}님이 친구를 요청했습니다`);
        if (!W.muted) sfx.ding();
      }
      renderHome();
      if ($('#modalFriends') && !$('#modalFriends').hidden) renderFriends();
      return;
    }
    if (msg.t === 'acc') {
      Net.clearFriendAns(from.id);
      const fr = frListOf('friends');
      const had = fr.some((f) => String(f.id) === from.id);
      if (!had) fr.push({ id: from.id, nick: from.nick, at: Date.now() });
      W.frIn = frListOf('frIn').filter((f) => String(f.id) !== from.id);
      W.frOut = frListOf('frOut').filter((f) => String(f.id) !== from.id);
      saveFr();
      if (!had) toast(`${from.nick}님이 친구 요청을 수락했습니다`);
      renderHome();
      if ($('#modalFriends') && !$('#modalFriends').hidden) renderFriends();
      return;
    }
    if (msg.t === 'rej') {
      Net.clearFriendAns(from.id);
      W.frOut = frListOf('frOut').filter((f) => String(f.id) !== from.id);
      saveFr();
      toast(`${from.nick}님이 친구 요청을 거절했습니다`, true);
      renderHome();
      if ($('#modalFriends') && !$('#modalFriends').hidden) renderFriends();
    }
  }
  /** 닉네임으로 계정 찾기 — 리더보드 + 이 기기 계정 (대소문자·공백 무시) */
  function findPeople(q) {
    const key = frNickKey(q);
    if (key.length < 1) return [];
    const out = [];
    const seen = new Set();
    const push = (r) => {
      if (!r || !r.nick) return;
      const k = String(r.id || r.nick).toLowerCase();
      if (seen.has(k)) return;
      if (ACC && String(r.id) === String(ACC.id)) return;
      seen.add(k);
      out.push(r);
    };
    (Net.boardList ? Net.boardList() : []).forEach((r) => { if (frNickKey(r.nick).indexOf(key) >= 0) push(r); });
    localRecords().forEach((r) => { if (frNickKey(r.nick).indexOf(key) >= 0) push(r); });
    return out.slice(0, 12);
  }
  function frRowHTML(rec, kind) {
    const info = cosOfNick(rec.nick);
    const online = frOnlineOf(rec);
    const sent = kind === 'friend' ? gemGiftSentToday(rec) : false;
    const acked = kind === 'friend' ? gemGiftAckToday(rec) : false;
    let btns = '';
    if (kind === 'in') btns = `<button class="primary" data-fr="acc" data-id="${escapeHTML(rec.id)}" data-nick="${escapeHTML(rec.nick)}">수락</button><button data-fr="rej" data-id="${escapeHTML(rec.id)}" data-nick="${escapeHTML(rec.nick)}">거절</button>`;
    else if (kind === 'out') btns = `<button data-fr="cancel" data-id="${escapeHTML(rec.id)}" data-nick="${escapeHTML(rec.nick)}">요청 취소</button>`;
    else if (kind === 'find') btns = `<button class="primary" data-fr="add" data-id="${escapeHTML(rec.id)}" data-nick="${escapeHTML(rec.nick)}">친구 추가</button>`;
    else {
      btns = `<button class="primary${sent ? ' done' : ''}" data-fr="gift" data-id="${escapeHTML(rec.id)}" data-nick="${escapeHTML(rec.nick)}"${sent ? ' disabled aria-disabled="true"' : ''} title="${sent ? '오늘은 이미 보냈습니다' : '무료 💎1 보석 보내기'}">${sent ? '💎 보냄' : '💎 선물'}</button>
        <button data-fr="stats" data-id="${escapeHTML(rec.id)}" data-nick="${escapeHTML(rec.nick)}" title="전적 통계">통계</button>
        <button data-fr="room" data-id="${escapeHTML(rec.id)}" data-nick="${escapeHTML(rec.nick)}" title="같은 방으로">같은 방</button>
        <button data-fr="remove" data-id="${escapeHTML(rec.id)}" data-nick="${escapeHTML(rec.nick)}" title="친구에서 빼기">삭제</button>`;
    }
    /* v2.19.2 — 오프라인 친구도 「○ 오프라인 · N분 전」처럼 마지막 접속을 함께 보여 준다 */
    const status = kind === 'in' ? '친구 요청'
      : kind === 'out' ? '요청 보냄'
        : kind === 'find' ? liveChipHTML(seenOfPerson(rec), 'fr')
          : liveChipHTML(seenOfPerson(rec), 'fr') + (sent ? (acked ? ' · 💎 받음 ✓' : ' \u00b7 \ud83d\udc8e \ubcf4\ub0c8') : '');
    return `<div class="fr-row">
      <span class="rk-av ${info.frameCls}">${info.emoji}</span>
      <span class="fr-who"><b>${escapeHTML(rec.nick)}</b><i class="${online ? 'on' : ''}">${status}</i></span>
      <span class="fr-btns">${btns}</span>
    </div>`;
  }
  function renderFriends() {
    const body = $('#friendsBody');
    if (!body) return;
    const friends = frListOf('friends');
    const inn = frListOf('frIn');
    const out = frListOf('frOut');
    const found = renderFriends._found || [];
    const onlineN = friends.filter((f) => frOnlineOf(f)).length;
    const giftN = friends.filter((f) => gemGiftSentToday(f)).length;
    const ackN = friends.filter((f) => gemGiftAckToday(f)).length;
    const sub = $('#frSub');
    if (sub) sub.textContent = `친구 ${friends.length}명 · 접속 ${onlineN}명`;
    const giftBar = `<div class="fr-giftbar">
        <span class="fr-gift-sum">오늘 💎 선물 <b>${giftN}</b>/${friends.length}명${ackN ? ` · 받음 <b>${ackN}</b>` : ''}</span>
        <button class="btn primary sm fr-giftall" type="button" data-frg="all"${friends.length && giftN < friends.length ? '' : ' disabled aria-disabled="true"'}>💎 모든 친구에게 다 보내기</button>
      </div>`;
    body.innerHTML = `
      <div class="fr-add">
        <input id="frSearch" type="text" maxlength="10" placeholder="닉네임으로 친구 찾기" autocomplete="off" aria-label="친구 닉네임">
        <button class="btn primary" id="frSearchGo" type="button">찾기</button>
      </div>
      <p class="fr-empty" id="frFoundNote" ${found.length ? 'hidden' : ''}>닉네임을 넣고 「찾기」를 누르면 접속하지 않은 계정도 찾습니다. 랭킹표·실시간 접속자·게임 좌석에서 이름을 눌러도 친구로 추가할 수 있어요.</p>
      ${found.length ? `<div class="fr-sec-title">검색 결과 <b>${found.length}</b></div>${found.map((r) => frRowHTML(r, 'find')).join('')}` : ''}
      ${giftBar}
      <p class="fr-gift-note">친구끼리 하루 한 번, 내 보석은 줄지 않고 상대가 <b>💎1 보석</b>을 받습니다. 상대가 오프라인이어도 다음 접속 때 받습니다.</p>
      <div class="fr-sec-title">받은 요청 ${inn.length ? `<b>${inn.length}</b>` : ''}</div>
      ${inn.length ? inn.map((r) => frRowHTML(r, 'in')).join('') : '<p class="fr-empty">받은 친구 요청이 없습니다.</p>'}
      <div class="fr-sec-title">보낸 요청 ${out.length ? `<b>${out.length}</b>` : ''}</div>
      ${out.length ? out.map((r) => frRowHTML(r, 'out')).join('') : '<p class="fr-empty">보낸 요청이 없습니다.</p>'}
      <div class="fr-sec-title">친구 ${friends.length ? `<b>${friends.length}</b>` : ''}</div>
      ${friends.length ? friends.map((r) => frRowHTML(r, 'friend')).join('') : '<p class="fr-empty">아직 친구가 없습니다 — 위에서 닉네임으로 찾아 추가해 보세요.</p>'}
    `;
    const go = $('#frSearchGo');
    if (go) go.onclick = () => {
      const q = ($('#frSearch') && $('#frSearch').value || '').trim();
      if (!q) { toast('닉네임을 입력해 주세요', true); return; }
      renderFriends._found = findPeople(q);
      renderFriends();
      if (!renderFriends._found.length) toast('그 닉네임의 계정을 찾지 못했습니다', true);
    };
    const inp = $('#frSearch');
    if (inp) inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && go) go.click(); });
  }
  function openFriends() {
    renderFriends._found = [];
    renderFriends();
    openModal('modalFriends');
  }
  function friendJoinRoom(rec) {
    const board = (Net.boardList ? Net.boardList() : []).find((r) => String(r.id) === String(rec.id));
    const roomRef = board && board.room;
    const list = Net.roomList ? Net.roomList() : [];
    const room = roomRef ? list.find((r) => r.id === roomRef.id) : null;
    if (!room) { toast('그 친구가 지금 방에 없습니다', true); return; }
    if (room.locked) { askPassword(room, 'join'); return; }
    requestJoin(room, '');
  }

  /* ---------------------------------------------------------
     방 초대 — 방 안에서 친구를 부르고, 게임 중이면 이번 판이 끝난 뒤 이동
     · 초대는 친구 계정 주소(fr 토픽)로 한 번만 간다(보관하지 않음)
     · 비번방은 초대권 토큰을 방장이 한 번만 받아 두어, 수락하면 비번을 다시 묻지 않는다
     --------------------------------------------------------- */
  const INVITE_TTL = 15 * 60 * 1000;   /* 초대권 수명 */
  const INVITE = {
    in: null,        /* 지금 받은 초대 — 배너로 수락/거절 */
    accepted: null,  /* 수락했지만 아직 옮겨 가지 못한 초대(게임 중) */
    sent: {},        /* 보낸 초대 { 계정id: 시각 } */
    waiting: null,   /* 방장이 초대권을 등록하기를 기다리는 중 */
  };
  const inRoomNow = () => !!(ROOM.id && (VIEW.role === 'host' || VIEW.role === 'guest' || isSpec()));
  /** 지금 판이 돌아가는 중인가 — 끝나야 방을 떠날 수 있다 */
  function inviteBusy() {
    if (!T || G.stop) return false;
    if (screen !== 'scGame') return false;
    return !!(T.phase && T.phase !== 'result' && T.phase !== 'idle');
  }
  function inviteOnline(nick) {
    const n = String(nick || '').toLowerCase();
    return !!n && presenceCache.some((p) => String(p.nick || '').toLowerCase() === n);
  }

  /* ---- 초대 배너 ---- */
  function renderInviteBar() {
    const bar = $('#inviteBar');
    if (!bar) return;
    const acc = INVITE.accepted;
    const inv = INVITE.in;
    const show = !!(acc || inv);
    bar.hidden = !show;
    bar.classList.toggle('done', !!acc);
    document.body.classList.toggle('has-invite', show);
    if (!show) return;
    const t = $('#ivTitle'), s = $('#ivSub');
    const goBtn = $('#ivAccept'), noBtn = $('#ivReject'), cnBtn = $('#ivCancel');
    if (acc) {
      if (t) t.textContent = '초대 수락됨 · 이번 판이 끝나면 이동';
      if (s) s.textContent = `'${acc.roomName}' · ${acc.mode}장 · 이번 판을 마치면 자동으로 옮겨 갑니다`;
      if (goBtn) goBtn.hidden = true;
      if (noBtn) noBtn.hidden = true;
      if (cnBtn) cnBtn.hidden = false;
      return;
    }
    const live = inv.status === 'playing';
    if (t) t.textContent = `${inv.fromNick}님의 초대`;
    if (s) {
      s.textContent = `'${inv.roomName}' · ${inv.mode}장 · ${inv.count}/${inv.max}명`
        + (inv.locked ? ' · 비번 자동 통과' : '')
        + (live ? ' · 진행 중(다음 판 합류)' : '');
    }
    if (goBtn) goBtn.hidden = false;
    if (noBtn) noBtn.hidden = false;
    if (cnBtn) cnBtn.hidden = true;
  }

  /** 초대 수신 — 메인·로비·게임 어디서든 배너로 띄운다 */
  function receiveInvite(msg) {
    const roomId = String(msg.roomId || '');
    if (!roomId) return;
    const fromId = String(msg.fromId || '');
    if (ACC && fromId === ACC.id) return;
    const inv = {
      token: String(msg.inv || ''), roomId,
      roomName: String(msg.roomName || '').slice(0, 16) || '친구의 방',
      host: String(msg.host || '').slice(0, 10), hostId: String(msg.hostId || ''),
      mode: Number(msg.mode) === 3 ? 3 : 2,
      locked: !!msg.locked, max: clamp(Number(msg.max) || 4, 2, 5),
      count: Math.max(0, Number(msg.count) || 0),
      status: msg.status === 'playing' ? 'playing' : 'waiting',
      fromId, fromNick: String(msg.nick || '').slice(0, 10) || '친구',
      at: Number(msg.at) || Date.now(),
    };
    if (ROOM.id === inv.roomId) { toast('이미 그 방에 있습니다'); return; }
    if (INVITE.accepted && INVITE.accepted.roomId === inv.roomId) return;
    if (INVITE.in && INVITE.in.roomId === inv.roomId && Date.now() - INVITE.in.at < 4000) return;
    INVITE.in = inv;
    renderInviteBar();
    toast(`${inv.fromNick}님의 초대 — '${inv.roomName}'`);
    if (!W.muted) sfx.ding();
  }

  function rejectInvite() {
    if (!INVITE.in) return;
    INVITE.in = null;
    renderInviteBar();
    toast('초대를 거절했습니다');
  }

  function acceptInvite() {
    const inv = INVITE.in;
    if (!inv) return;
    INVITE.in = null;
    if (!ACC) { renderInviteBar(); toast('계정으로 로그인해야 초대를 받을 수 있습니다', true); return; }
    /* 게임 중 — 지금 판을 끝내고 옮겨 간다 */
    if (inviteBusy()) {
      INVITE.accepted = inv;
      dropReserve();
      renderReserve();
      renderInviteBar();
      toast('초대 수락됨 · 이번 판이 끝나면 해당 방으로 이동합니다');
      if (!W.muted) sfx.ding();
      return;
    }
    renderInviteBar();
    goToInvite(inv);
  }

  function cancelAcceptedInvite() {
    if (!INVITE.accepted) return;
    INVITE.accepted = null;
    renderInviteBar();
    toast('초대 예약을 취소했습니다 — 이 방에 그대로 있습니다');
  }

  /** 지금 자리를 정리하고 초대받은 방으로 옮긴다 */
  function goToInvite(inv) {
    if (!inv || !inv.roomId) return;
    INVITE.accepted = null;
    INVITE.in = null;
    renderInviteBar();
    if (VIEW.role === 'solo') {
      persistAiRoster();
      G.stop = true;
      if (G.nextTimer) clearTimeout(G.nextTimer);
      if (G.nextIv) clearInterval(G.nextIv);
      clearTimer();
      hideResultCard();
      const me = myPlayer();
      if (me) W.chips = Math.max(0, Math.round(me.chips));
      T = null; VIEW.role = null; VIEW.room = null;
      saveWallet();
    } else if (ROOM.id) {
      leaveRoomForInvite();
    }
    openLobby(inv.mode);
    setTimeout(() => joinInvitedRoom(inv), 80);
  }

  /** 초대 때문에 방을 떠난다 — 방장이면 남은 사람에게 넘기고, 혼자면 방을 지운다 */
  function leaveRoomForInvite() {
    if (isHost()) {
      const id = ROOM.id;
      const others = ROOM.players.filter((p) => p.id !== ROOM.hostId);
      if (id && others.length) {
        const next = others[0];
        const oldId2 = ROOM.hostId;
        const payload = roomPayload();
        payload.hostId = next.id;
        payload.host = next.nick;
        payload.status = 'waiting';
        /* v2.25.2 — 나가는 방장을 새 방장의 명단에서 뺀다 */
        payload.players = payload.players.filter((p) => p.id !== oldId2)
          .map((p) => Object.assign({}, p, { ready: p.id === next.id }));
        ROOM.status = 'waiting';
        ROOM.players = ROOM.players.filter((p) => p.id !== oldId2);
        ROOM.players.forEach((p) => { p.ready = p.id === next.id; });
        Net.sendRoom({ t: 'host', to: next.id, room: payload });
        Net.sendRoom({ t: 'notice', msg: `${next.nick}님이 새 방장이 되었습니다` });
        Net.sendRoom({ t: 'toWait', reason: 'host-left' });
        chatSys(`${next.nick}님이 새 방장이 되었습니다`, true);
      } else if (id) {
        Net.sendRoom({ t: 'closed', reason: 'host-left', roomId: id, by: ROOM.host });
        Net.clearRegistry(id);
      }
      Net.leaveRoom();
      resetRoomState();
      return;
    }
    if (isSpec()) {
      if (ROOM.id) Net.sendRoom({ t: 'leaveSpec', from: Net.SID });
      Net.leaveRoom();
      resetRoomState();
      return;
    }
    if (VIEW.role === 'guest') {
      const me = T && T.players.find((p) => p.id === VIEW.myId);
      if (me) { W.chips = Math.max(0, Math.round(me.chips)); saveWallet(); }
      Net.sendRoom({ t: 'leave', from: Net.SID });
      Net.leaveRoom();
      resetRoomState();
    }
  }

  /** 초대받은 방으로 참가 — 초대권(inv)을 함께 보내 비번방도 한 번에 통과 */
  function joinInvitedRoom(inv) {
    if (!inv || !inv.roomId) return;
    if (!Net.connected) {
      Net.connect();
      toast('실시간 연결을 기다리는 중입니다 — 잠시 뒤 초대를 다시 수락해 주세요', true);
      return;
    }
    const room = {
      id: inv.roomId, name: inv.roomName, mode: inv.mode, locked: inv.locked,
      max: inv.max, count: inv.count, host: inv.host, hostId: inv.hostId,
      status: inv.status, specAllow: true,
    };
    requestJoin(room, '', inv.token);
    toast(inv.status === 'playing'
      ? `${inv.roomName} 방 — 이번 판을 관전하고 다음 판부터 참가합니다…`
      : `${inv.roomName} 방으로 들어가는 중…`);
  }

  /* ---- 초대 보내기 ---- */
  function roomInvitePayload(token) {
    return {
      t: 'inv', inv: token,
      roomId: ROOM.id, roomName: ROOM.name, host: ROOM.host, hostId: ROOM.hostId,
      mode: ROOM.mode, locked: !!ROOM.locked, max: ROOM.max,
      count: ROOM.players.length, status: ROOM.status === 'playing' ? 'playing' : 'waiting',
    };
  }
  /** 방장이 초대권을 받아 두면 비번방도 초대만으로 들어올 수 있다 */
  function flushInvite() {
    const w = INVITE.waiting;
    if (!w) return;
    INVITE.waiting = null;
    if (!w.rec || !w.rec.id) return;
    const ok = Net.sendFriend(w.rec.id, Object.assign(roomInvitePayload(w.token), { nick: W.nick, at: Date.now() }));
    if (!ok) toast('초대를 보내지 못했습니다 — 실시간 연결을 확인해 주세요', true);
  }
  function sendInviteTo(rec) {
    if (!rec || !rec.id) return;
    if (!ACC) { toast('계정으로 로그인해야 친구를 초대할 수 있습니다', true); return; }
    if (!inRoomNow()) { toast('방에 들어가야 친구를 초대할 수 있습니다', true); return; }
    if (!Net.connected) { toast('실시간 연결을 기다리는 중입니다', true); Net.connect(); return; }
    if (ROOM.players.some((p) => p.id === rec.id) || ROOM.specs.some((s) => s.id === rec.id)) {
      toast(`${rec.nick}님은 이미 이 방에 있습니다`);
      return;
    }
    const token = 'iv' + Net.rid(8);
    /* 방장(방 주인)이 초대권을 먼저 받아 두게 한 뒤 친구에게 보낸다 */
    Net.sendRoom({ t: 'invAsk', from: Net.SID, token, nick: W.nick, at: Date.now() });
    /* 방장 자신이면 바로 등록하고 보낸다(브로커가 자기 메시지를 안 돌려주는 경우 대비) */
    if (isHost()) registerInviteToken(token);
    INVITE.sent[rec.id] = Date.now();
    INVITE.waiting = { token, rec, at: Date.now() };
    /* 방장 자신이면 바로, 아니면 방장 확인(invReady)을 0.6초까지 기다린다 */
    if (isHost()) flushInvite();
    else setTimeout(flushInvite, 600);
    toast(`${rec.nick}님에게 초대를 보냈습니다`);
    if (!W.muted) sfx.ding();
    if ($('#modalInvite') && !$('#modalInvite').hidden) renderInviteSheet();
  }

  /** 방장이 받아 둔 초대권 — 비번방도 초대만으로 들어올 수 있게 (한 번 쓰면 사라진다) */
  function registerInviteToken(token) {
    if (!token) return;
    if (!Array.isArray(ROOM.invTokens)) ROOM.invTokens = [];
    ROOM.invTokens = ROOM.invTokens.filter((t) => t && Date.now() - t.at < INVITE_TTL);
    if (!ROOM.invTokens.some((t) => t.token === token)) {
      ROOM.invTokens.push({ token, at: Date.now() });
    }
    if (ROOM.invTokens.length > 24) ROOM.invTokens = ROOM.invTokens.slice(-24);
  }
  function inviteTokenOk(token) {
    const t = String(token || '');
    if (!t || !Array.isArray(ROOM.invTokens)) return false;
    return ROOM.invTokens.some((x) => x && x.token === t && Date.now() - x.at < INVITE_TTL);
  }
  function consumeInviteToken(token) {
    const t = String(token || '');
    if (!t || !Array.isArray(ROOM.invTokens)) return;
    ROOM.invTokens = ROOM.invTokens.filter((x) => x && x.token !== t);
  }

  /* ---- 초대 화면(친구 고르기) ---- */
  function renderInviteSheet() {
    const body = $('#inviteBody');
    if (!body) return;
    const sub = $('#invSub');
    if (sub) sub.textContent = inRoomNow() ? `${ROOM.name || '방'} · ${ROOM.mode}장 · ${ROOM.players.length}/${ROOM.max}명` : '방으로 부르기';
    if (!inRoomNow()) {
      body.innerHTML = '<p class="host-note">방에 들어가야 친구를 초대할 수 있습니다. 온라인에서 방을 만들거나 참가해 주세요.</p>';
      return;
    }
    if (!ACC) {
      body.innerHTML = '<p class="host-note">계정으로 로그인해야 친구를 초대할 수 있습니다.</p>';
      return;
    }
    const friends = frListOf('friends');
    const inHere = (id) => ROOM.players.some((p) => p.id === id) || ROOM.specs.some((s) => s.id === id);
    const rows = friends.map((f) => {
      const info = cosOfNick(f.nick);
      const on = inviteOnline(f.nick);
      const here = inHere(f.id);
      const sentAt = INVITE.sent[f.id] || 0;
      const sent = sentAt && Date.now() - sentAt < 15000;
      const label = here ? '같은 방' : sent ? '다시 초대' : '초대';
      return `<div class="inv-row">
        <span class="rk-av ${info.frameCls}">${info.emoji}</span>
        <span class="inv-who"><b>${escapeHTML(f.nick)}</b><i class="${on ? 'on' : ''}">${on ? '● 접속 중' : '○ 오프라인 — 접속하면 받습니다'}</i></span>
        <button class="inv-send${sent && !here ? ' sent' : ''}" type="button" data-inv="${escapeHTML(f.id)}" data-nick="${escapeHTML(f.nick)}" ${here ? 'disabled' : ''}>${label}</button>
      </div>`;
    }).join('');
    body.innerHTML = `
      <div class="inv-room">
        <span class="ir-ico">📨</span>
        <span class="ir-txt"><b>${escapeHTML(ROOM.name || '방')}</b>
          <span>${ROOM.mode}장 · ${ROOM.players.length}/${ROOM.max}명${ROOM.locked ? ' · 비밀번호 방' : ''} · 지금 ${ROOM.status === 'playing' ? '게임 중' : '대기 중'}</span></span>
      </div>
      <p class="cos-hint">친구가 <b>수락</b>하면 이 방으로 들어옵니다. 비밀번호 방은 다시 묻지 않고 들어옵니다.<br>
        친구가 게임 중이면 <b>이번 판이 끝난 뒤</b> 자동으로 이 방으로 옮겨 옵니다.</p>
      ${friends.length ? rows : '<p class="fr-empty">아직 친구가 없습니다 — 홈의 「친구」에서 닉네임으로 먼저 추가해 주세요.</p>'}
      <div class="rowbtns"><button class="btn ghost" data-close="modalInvite" type="button">닫기</button></div>`;
  }
  function openInviteSheet() {
    renderInviteSheet();
    openModal('modalInvite');
  }

  /* ---- 실시간 접속자 ---- */
  function renderLiveModal() {
    const body = $('#liveBody');
    if (!body) return;
    const list = presenceCache;
    const sub = $('#liveSub');
    if (sub) sub.textContent = list.length ? `지금 ${list.length}명 접속 중` : '아직 아무도 없습니다';
    body.innerHTML = list.length
      ? list.map((p) => {
        const info = cosOfNick(p.nick);
        const canAdd = !p.me && ACC && p.accId && !isFriend(p.accId, p.nick);
        return `<div class="live-row${p.me ? ' me' : ''}" data-nick="${escapeHTML(p.nick)}" data-acc="${escapeHTML(String(p.accId || ''))}" tabindex="0" role="button">
          <span class="rk-av ${info.frameCls}">${info.emoji}</span>
          <span class="live-nm"><span class="${info.plateCls}">${escapeHTML(p.nick)}</span>${styleTagHTML(liveTagOf(p), 'sm')}${adminBadgeHTML(!!p.admin || adminOfNick(p.nick), 'sm')}${p.me ? ' <span class="dim">(나)</span>' : ''}</span>
          ${canAdd ? `<button class="fr-mini" type="button" data-addfr="${escapeHTML(p.accId)}" data-nick="${escapeHTML(p.nick)}" title="${escapeHTML(p.nick)}님 친구 추가" aria-label="${escapeHTML(p.nick)}님 친구 추가">＋친구</button>` : ''}
          <span class="live-tag on">● 접속 중</span>
        </div>`;
      }).join('')
      : '<p class="fr-empty">지금 접속한 사람이 없습니다. 친구에게 주소를 보내 함께해 보세요.</p>';
  }
  function openLive() {
    renderLiveModal();
    openModal('modalLive');
  }

  /* ---- 업적 화면 ---- */
  /* ---- 업적 화면 — 4개 챕터 탭 + 📜 누적 탭 + 진행도·보상 수령 ---- */
  let achTab = 1;
  /** 누적 계열 카드 한 장 — [n/m단계] 배지 · 지금 값 · 지금 목표 · 다음 목표 */
  function chainCardHTML(r) {
    const c = r.c;
    const stepTxt = r.allClaimed ? `완주 ${r.stages}/${r.stages}` : `${r.stageNo}/${r.stages}단계`;
    const foot = r.allClaimed
      ? '<span class="ach-pct done">✓ 완주</span><span class="ach-rew">모든 단계 보상 수령 완료</span>'
      : r.can
        ? `<span class="ach-pct">${r.pct}%</span><button class="ach-claim" type="button" data-achchain="${r.id}">+${rewardShort(r.chips, r.gm)} 받기</button>`
        : `<span class="ach-pct">${r.pct}%</span><span class="ach-rew">보상 · ${rewardText(r.chips, r.gm)}${r.reward ? ' · ' + escapeHTML(r.reward) : ''}</span>`;
    const goalLine = r.allClaimed
      ? `<span class="ach-chain-goal">누적 <b>${chainValShort(c, r.cur)}</b> · 모든 단계 완주</span>`
      : r.reached
        ? `<span class="ach-chain-goal">지금 <b>${chainValShort(c, r.cur)}</b> · ${r.stageNo}단계 목표 <b>${chainValShort(c, r.goal)}</b> 달성</span>`
        : `<span class="ach-chain-goal">지금 <b>${chainValShort(c, r.cur)}</b> · 목표 <b>${chainValShort(c, r.goal)}</b></span>`;
    const nextLine = r.allClaimed || !r.next
      ? ''
      : `<span class="ach-chain-next">다음 ${r.stageNo + 1}단계 · ${chainValShort(c, r.nextGoal)} · ${rewardShort(r.nextReward.chips, r.nextReward.gm)}</span>`;
    const barW = r.allClaimed ? 100 : r.pct;
    return `
      <div class="ach-card chain${r.can ? ' on' : ''}${r.allClaimed ? ' full' : ''}">
        <span class="ach-ic">${c.ic}</span>
        <span class="ach-txt">
          <b>${escapeHTML(c.name)} <em class="ach-step">${stepTxt}</em></b>
          <span class="ach-chain-desc">${escapeHTML(c.desc)}</span>
          <span class="ach-mini"><i style="width:${barW}%"></i></span>
          ${goalLine}
          ${nextLine}
          <span class="ach-chain-foot">${foot}</span>
        </span>
      </div>`;
  }
  /** 📜 누적 탭 — 계열별 체인 카드 (챕터 올클리어 보상 없음 · 단계 진행도만 센다) */
  function chainSectionHTML() {
    const t = chainTotals();
    const pct = t.total ? Math.round((t.claimed / t.total) * 100) : 0;
    const rows = ACH_CHAIN.map(chainRow);
    return `
      <section class="ach-ch chain">
        <div class="ach-chhead">
          <span class="ach-chic">📜</span>
          <span class="ach-chtxt">
            <b>Chapter ${ACH_CHAIN_TAB} · 누적 <em>체인</em></b>
            <span>한 칸이 한 계열입니다 — 단계를 받으면 바로 다음 단계 목표가 열립니다. 계열 ${t.chains}개 · ${t.doneChains}개 완주.</span>
          </span>
          <span class="ach-chpct"><b>${t.claimed}</b>/${t.total}</span>
        </div>
        <div class="ach-bar wide"><i style="width:${pct}%"></i></div>
        <div class="ach-chainnote">누적 값은 지금까지 쌓인 전적·기록에서 그대로 읽습니다 — 예전에 쌓아 둔 기록도 소급 반영됩니다. 챕터 올클리어 보상은 1~4챕터의 단발 업적만으로 판정합니다.</div>
        <div class="ach-grid">${rows.map(chainCardHTML).join('')}</div>
      </section>`;
  }
  function renderAch(reset) {
    const body = $('#achBody');
    if (!body) return;
    const keepScroll = reset ? 0 : body.scrollTop;
    const p = achProgress();
    const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
    const sub = $('#achSub');
    if (sub) sub.textContent = `${p.done}/${p.total} 달성`;
    if (!ACH_CH.some((c) => c.n === achTab)) achTab = 1;
    const c = chapterInfo(achTab);
    const chainT = chainTotals();
    const cpct = c.total ? Math.round((c.done / c.total) * 100) : 0;
    const rw = W.achRw || {};
    const grw = W.gemRw || {};
    /* 「모두 받기」 숫자 — 탭 배지와 같은 기준(안 받은 업적 보상 + 안 받은 챕터/누적 보상) */
    const claimableN = achUnclaimedOf(c.n);
    const tabs = ACH_CH.map((m) => {
      const info = chapterInfo(m.n);
      const waiting = achUnclaimedOf(m.n);
      const num = m.chain ? `${chainT.claimed}/${chainT.total}` : `${info.done}/${info.total}`;
      const cleared = m.chain ? (chainT.chains > 0 && chainT.doneChains === chainT.chains) : info.cleared;
      return `<button type="button" data-achtab="${m.n}" class="${m.n === c.n ? 'on' : ''} ${cleared ? 'clear' : ''}${waiting ? ' has-claim' : ''}" title="Chapter ${m.n} · ${m.name}${waiting ? ` · 받을 보상 ${waiting}개` : ''}">
        <i>${m.ic}</i><b>${m.name}</b><span>${num}</span>${waiting ? `<em class="ach-tab-badge">${waiting > 99 ? '99+' : waiting}</em>` : ''}
      </button>`;
    }).join('');
    const cards = c.list.map((a) => {
      const got = !!rw[a.id];
      const gemGot = !!grw[a.id];
      const can = a.done && (achChipPending(a) || achGemPending(a));
      const dueChips = can && achChipPending(a) ? a.chips : 0;
      const dueGems = can && achGemPending(a) ? achGemOf(a) : 0;
      const right = can
        ? `<button class="ach-claim" type="button" data-achclaim="${a.id}">+${rewardShort(dueChips, dueGems)}</button>`
        : a.done
          ? `<span class="ach-pct done">${(Number(a.chips) > 0 || achGemOf(a) > 0) ? (got || gemGot ? '수령 완료' : '완료') : '달성'}</span>`
          : `<span class="ach-pct">${Math.round(a.cur * 10) / 10}/${Math.round(a.goal * 10) / 10}</span>`;
      return `
        <div class="ach-card${a.done ? ' on' : ''}">
          <span class="ach-ic">${a.ic}</span>
          <span class="ach-txt">
            <b>${escapeHTML(a.name)}${a.done ? '<em>달성</em>' : ''}</b>
            <span>${escapeHTML(a.desc)}</span>
            <span class="ach-mini"><i style="width:${Math.max(0, Math.min(100, Math.round((a.cur / a.goal) * 100)))}%"></i></span>
            <span class="ach-rew">보상 · ${rewardText(a.chips, achGemOf(a))}${a.reward ? ' · ' + escapeHTML(a.reward) : ''}</span>
          </span>
          ${right}
        </div>`;
    }).join('');
    /* a48c — 「모두 받기」는 스크롤 아래가 아니라 모달 맨 위(요약 바로 아래)에 둔다 */
    const claimAll = claimableN > 0
      ? `<div class="ach-claimtop"><button class="btn primary ach-claimbtn" id="achClaimAll" type="button">🎁 안 받은 보상 ${claimableN}건 모두 받기</button></div>`
      : '';
    const gemLeft = c.gm > 0 && !c.gemClaimed;
    const chBtn = (c.claimed && !gemLeft)
      ? '<span class="ach-chdone">✔ 올클리어 보상 수령 완료</span>'
      : c.cleared
        ? `<button class="btn primary sm" id="achClaimCh" type="button" data-chclaim="${c.n}">올클리어 보상 받기 · +${rewardShort(c.claimed ? 0 : c.chips, gemLeft ? c.gm : 0)}</button>`
        : `<button class="btn ghost sm" id="achClaimCh" type="button" data-chclaim="${c.n}" disabled>${c.total - c.done}개 더 깨면 올클리어</button>`;
    body.innerHTML = `
      <div class="ach-hero">
        <b>${pct}%</b>
        <span>${p.done} / ${p.total} 업적 달성</span>
        <div class="ach-bar"><i style="width:${pct}%"></i></div>
      </div>
      ${claimsBannerHTML(ACH_SUM)}
      ${claimAll}
      ${adminActive() ? '<p class="ad-note"><b>관리자 계정</b><span>업적은 그대로 쌓이지만 오늘·전체 순위 경쟁에서는 제외됩니다. 관리자 전용 장식은 꾸미기의 「관리자 전용」 칸에 따로 있습니다.</span></p>' : ''}
      <div class="ach-tabs">${tabs}</div>
      ${c.chain ? chainSectionHTML() : `
      <section class="ach-ch ${c.tone}">
        <div class="ach-chhead">
          <span class="ach-chic">${c.ic}</span>
          <span class="ach-chtxt">
            <b>Chapter ${c.n} · ${c.name} <em>${c.lv}</em></b>
            <span>${escapeHTML(c.note)}</span>
          </span>
          <span class="ach-chpct"><b>${c.done}</b>/${c.total}</span>
        </div>
        <div class="ach-bar wide"><i style="width:${cpct}%"></i></div>
        <div class="ach-chrw">
          <span class="ach-rwtop">챕터 올클리어 보상</span>
          <span class="ach-rwmoney">${rewardText(c.chips, c.gm)}</span>
          <span class="ach-rwcos">+ ${escapeHTML(chapCosText(c))}</span>
          ${chBtn}
        </div>
        <div class="ach-grid">${cards}</div>
      </section>`}
      <p class="cos-hint">업적 하나를 깨면 그 카드의 <b>「+보상」</b>으로 <b>쩐 + 💎 보석</b>을 받습니다(업적마다 1회, 예전에 이미 깬 업적도 소급 수령). 📜 <b>누적</b> 탭은 한 칸이 한 계열로, 지금 단계를 받으면 바로 다음 단계가 열리고 이미 넘겨 둔 기록은 이어서 받습니다. 챕터를 모두 깨면 위의 <b>올클리어 보상</b>(많은 쩐 + 💎 + 전용 희귀 꾸미기)을 받습니다 — 올클리어 판정은 1~4챕터의 단발 업적만 봅니다. <b>「모두 받기」</b>를 누르면 받은 보상(건수·쩐·💎·꾸미기)을 한 줄 요약으로 띄웁니다. 보상 쩐은 오늘·전체 순위 기준금에도 함께 반영되어 배율이 부풀지 않고, 보석은 순위에 쓰이지 않는 꾸미기 전용 재화입니다.</p>
      <div class="rowbtns">
        <button class="btn primary" id="achToCos" type="button">🎨 꾸미기</button>
        <button class="btn primary" id="achToShop" type="button">🛒 상점</button>
      </div>`;
    /* 탭 */
    body.querySelectorAll('[data-achtab]').forEach((b) => {
      b.onclick = () => { achTab = Number(b.dataset.achtab) || 1; renderAch(true); };
    });
    /* 개별 업적 보상 */
    body.querySelectorAll('[data-achclaim]').forEach((b) => {
      b.onclick = () => {
        const r = achClaim(b.dataset.achclaim);
        if (r.err) toast(r.err, true);
      };
    });
    /* v2.21.0 — 누적 계열 단계 보상 */
    body.querySelectorAll('[data-achchain]').forEach((b) => {
      b.onclick = () => {
        const r = chainClaim(b.dataset.achchain);
        if (r.err) toast(r.err, true);
      };
    });
    /* 요약 배너 닫기 */
    body.querySelectorAll('[data-csum]').forEach((b) => {
      b.onclick = () => { clearClaimSummary(); renderAch(); };
    });
    const all = $('#achClaimAll');
    if (all) all.onclick = () => { const r = achClaimAll(c.n); if (r.err) toast(r.err, true); };
    const chb = $('#achClaimCh');
    if (chb) chb.onclick = () => {
      const r = achClaimChapter(c.n);
      if (r.err) toast(r.err, true);
    };
    const go = $('#achToCos');
    if (go) go.onclick = () => { closeModal('modalAch'); openCos(); };
    const goShop = $('#achToShop');
    if (goShop) goShop.onclick = () => { closeModal('modalAch'); openShop(); };
    body.scrollTop = keepScroll;
  }
  function openAch() { renderAch(true); openModal('modalAch'); }

  /* ---- 꾸미기 화면 ---- */
  /* a43 — 유료 꾸미기 상점
     · 쩐으로 사면 영구 소장(W.cosOwned) + 바로 장착
     · 손에 든 쩐을 먼저 쓰고, 모자라면 통장에서 꺼내 결제한다
     · 지출은 소비이므로 오늘 순위 기준금(day.a)도 함께 낮춰
       쇼핑이 「오늘 손익 폭락」으로 보이지 않게 한다(전체 배율은 실제 자산 감소만큼 내려간다) */
  const COS_LISTS = { av: AVATARS, fr: FRAMES, ti: TITLES, bd: BACKDROPS, nt: NAMEPLATES, cs: CARD_SKINS, tb: TABLE_SKINS };
  const COS_KIND_LABEL = { av: '아바타', fr: '테두리', ti: '칭호', bd: '배경', em: '이모티콘', nt: '이름표', cs: '카드 스킨', tb: '게임 판' };
  let COS_BUY = null;                    /* 구매 확인 중인 상품 { kind, id } */
  function cosItemOf(kind, id) {
    if (kind === 'em') return EMOTE_BY_ID[id] || null;
    const list = COS_LISTS[kind] || [];
    return list.find((x) => x.id === id) || null;
  }
  function cosPriceOf(it) { return Math.max(0, Math.round(Number(it && it.price) || 0)); }

  /* a48b — 새로 얻은 꾸미기 NEW 배지 — W.newCos 에 id 로 남기고, 보거나 장착하면 지운다 */
  function newCosList() { if (!Array.isArray(W.newCos)) W.newCos = []; return W.newCos; }
  function kindOfCos(id) {
    if (!id) return '';
    const kinds = ['bd', 'fr', 'ti', 'nt', 'av', 'em', 'cs', 'tb'];
    for (let i = 0; i < kinds.length; i++) { if (cosItemOf(kinds[i], id)) return kinds[i]; }
    return '';
  }
  function markNewCos(ids) {
    const list = newCosList();
    const arr = Array.isArray(ids) ? ids : [ids];
    let changed = false;
    arr.forEach((id) => {
      if (!id || typeof id !== 'string' || !kindOfCos(id)) return;
      if (list.indexOf(id) < 0) { list.push(id); changed = true; }
    });
    if (list.length > 200) W.newCos = list.slice(-200);
    if (changed) saveWallet();
  }
  function isNewCos(id) { return !!id && newCosList().indexOf(id) >= 0; }
  function clearNewCos(id) {
    const list = newCosList();
    const next = list.filter((x) => x !== id);
    if (next.length === list.length) return false;
    W.newCos = next;
    saveWallet();
    return true;
  }
  /** 그 종류의 새 꾸미기 id — 실제로 쓸 수 있는 것만 */
  function newCosOfKind(kind) {
    return newCosList().filter((id) => { const k = kindOfCos(id); return k === kind && cosUnlocked(cosItemOf(k, id)); });
  }
  function clearNewKind(kind) {
    const list = newCosList();
    const next = list.filter((id) => kindOfCos(id) !== kind);
    if (next.length === list.length) return false;
    W.newCos = next;
    saveWallet();
    return true;
  }
  function newCosCount() {
    return newCosList().filter((id) => { const k = kindOfCos(id); return k && cosUnlocked(cosItemOf(k, id)); }).length;
  }
  function hasNewCos() { return newCosCount() > 0; }
  /** 손 쩐 → 통장 순서로 결제 — 부족하면 아무것도 건드리지 않는다 */
  function payCosPrice(price) {
    const need = Math.max(0, Math.round(Number(price) || 0));
    const hand = Math.max(0, Math.round(Number(W.chips) || 0));
    const bank = bankVal();
    if (!need) return { err: '가격이 없는 상품입니다' };
    if (hand + bank < need) {
      return { err: `쩐이 모자랍니다 — 필요 ${fmt(need)}쩐 · 손 ${fmt(hand)} + 통장 ${fmt(bank)} (${fmt(need - hand - bank)}쩐 부족)` };
    }
    const fromHand = Math.min(hand, need);
    const fromBank = need - fromHand;
    const d = dayBase();
    W.chips = hand - fromHand;
    if (fromBank > 0) W.bank = bank - fromBank;
    /* 오늘 쓴 손 쩐을 따로 적어 둔다 — 오늘 순위 기준금은 그대로 두고 소비만 손익에서 뺀다
       (기준금을 낮추면 오히려 손익 퍼센트가 부풀 수 있어 이렇게 처리한다) */
    if (fromHand > 0) d.s = Math.max(0, Math.round(Number(d.s) || 0) + fromHand);
    /* v2.13.0 — 상점·상자 소비 누계(잃은 돈 제외) — 신용 평가에 반영 */
    W.spentMoney = Math.max(0, Math.round(Number(W.spentMoney) || 0)) + need;
    saveWallet();
    return { ok: true, total: need, fromHand, fromBank };
  }
  /** 유료 꾸미기 구매 — 확인 없이 호출되지 않는다(화면의 구매 확인을 거친다)
     a45 — 💎 가격이 붙은 상품은 보석으로 산다(보석은 쩐이 아니라 오늘 손익·순위에 영향이 없다) */
  function buyCos(kind, id) {
    const it = cosItemOf(kind, id);
    if (!it) return { err: '없는 상품입니다' };
    /* v2.23.0 — 🎄 연말 한정은 12월 31일 23:59(KST)까지만 판매 — 이미 산 스킨은 계속 장착·사용 */
    if (xmasItem(it) && xmasOver()) return { err: `🎄 연말 한정 카드 스킨은 ${XMAS_END_TEXT}까지만 살 수 있습니다 — 판매가 끝났습니다${cosOwned(it.id) ? ' (이미 보유한 스킨은 계속 쓸 수 있습니다)' : ''}` };
    /* v2.20.0 — 비밀 임티는 개별 구매 불가: 상자 뽑기 또는 관리자 지급으로만 */
    if (it.tier === 'secret' || it.secret) return { err: '비밀 임티는 상자 뽑기 또는 관리자 지급으로만 획득할 수 있습니다' };
    if (cosOwned(it.id)) return { err: '이미 보유한 상품입니다', already: true };
    if (shopLockedNow()) return { err: shopLockReason() || '지금은 상점을 이용할 수 없습니다' };
    const chipP = shopPriceOf(it);
    const gemP = shopGemPriceOf(it);
    if (!chipP && !gemP) {
      return { err: it.gacha ? '상자에서만 나오는 꾸미기입니다 — 🎁 상자 뽑기에서 도전해 보세요' : '구매할 수 없는 항목입니다' };
    }
    let paidChips = 0, paidGems = 0, fromHand = 0, fromBank = 0;
    if (gemP > 0) {
      const gp = payGemsOut(gemP);
      if (gp.err) return gp;
      paidGems = gp.paid;
    } else {
      const pay = payCosPrice(chipP);
      if (pay.err) return pay;
      paidChips = pay.total; fromHand = pay.fromHand; fromBank = pay.fromBank;
    }
    if (!Array.isArray(W.cosOwned)) W.cosOwned = [];
    W.cosOwned.push(it.id);
    /* a48b — 새로 산 꾸미기는 NEW 배지 */
    try { markNewCos(it.id); } catch (e) { /* ignore */ }
    /* 산 즉시 입어 본다 — 마음에 안 들면 다른 항목을 누르면 된다 (이모티콘은 장착 개념이 없다) */
    if (kind !== 'em') {
      const c = cosOf();
      c[kind] = it.id;
      W.cos = c;
    }
    saveWallet();
    if (!W.muted) { sfx.chips(); setTimeout(() => { try { (paidGems ? sfx.gem : sfx.cheer)(); } catch (e) { /* ignore */ } }, 150); }
    toast(`${it.name || it.text} 구매 완료 · -${paidGems ? `💎${fmt(paidGems)}` : `${fmt(paidChips)}쩐`}${fromBank > 0 ? ` (통장 ${fmt(fromBank)}쩐)` : ''}`);
    COS_BUY = null;
    renderCos();
    if ($('#modalShop') && !$('#modalShop').hidden) renderShop();
    renderHome();
    publishLb(true);
    try { announceAchievements(); } catch (e) { /* ignore */ }
    return { ok: true, paid: paidChips, paidGems, listPrice: listPriceOf(it), gemPrice: gemPriceOf(it), fromHand, fromBank, chips: W.chips, bank: bankVal(), gems: gemsVal(), equipped: kind === 'em' ? null : it.id };
  }
  /** 상점 카드 — 유료(쩐/💎)는 가격·보유 표시, 업적·챕터·상자 한정은 잠금 */
  function shopItemHTML(kind, it, curId, inner, info) {
    const list = listPriceOf(it);
    const price = shopPriceOf(it);
    const off = shopOffOf(it);
    const gemList = gemPriceOf(it);
    const gemP = shopGemPriceOf(it);
    const gemOff = gemList && gemP < gemList ? Math.max(1, Math.round((1 - gemP / gemList) * 100)) : 0;
    const owned = buyable(it) && cosOwned(it.id);
    const unlocked = cosUnlocked(it);
    const on = curId === it.id;
    const gachaOnly = !!it.gacha;
    /* v2.23.0 — 🎄 연말 한정 판매 기한이 지난 상품은 살 수 없다 (보유한 것은 그대로) */
    const xmasClosed = xmasItem(it) && xmasOver() && !owned;
    /* 부를 수 있는 것: 쩐·💎 가격 / 이미 보유한 상자 한정. 나머지는 잠금 */
    const locked = xmasClosed || (!owned && !price && !gemP);
    const cls = `cos-item${kind === 'cs' ? ' cs-item cs-rar-' + cardSkinGradeOf(it) : ''}${price || gemP ? ' shop' : ''}${gemP ? ' gemshop' : ''}${gachaOnly ? ' gacha-only rar-' + (it.rarity || 'common') : ''}${on ? ' on' : ''}${locked ? ' lock' : ''}${owned ? ' owned' : ''}${off && !xmasClosed ? ' on-sale' : ''}${xmasItem(it) ? ' xmas-item' : ''}`;
    let tail;
    if (owned) tail = `<span class="cos-price mine">${on ? '장착 중' : '보유'}</span>`;
    else if (xmasClosed) tail = `<span class="cos-lock xmas-closed">⏳ 판매 종료</span>`;
    else if (gemP) tail = `<span class="cos-price gem">${gemOff ? `<s>${gemList}</s>` : ''}💎 ${fmtShort(gemP)}${gemOff ? `<em class="cos-off">${gemOff}% OFF</em>` : ''}</span>`;
    else if (price) tail = `<span class="cos-price">${off ? `<s>${fmtShort(list)}</s>` : ''}🪙 ${fmtShort(price)}쩐${off ? `<em class="cos-off">${off}% OFF</em>` : ''}</span>`;
    else if (gachaOnly) tail = `<span class="cos-lock gz-lock">🎁 ${RARITY[it.rarity] ? RARITY[it.rarity].name : '상자'} 한정</span>`;
    else if (!unlocked) tail = `<span class="cos-lock">🔒 ${escapeHTML(cosLockText(it))}</span>`;
    else tail = '';
    const nmTxt = it.name || it.text || '';
    const skinDesc = cardSkinDescOf(it);
    const tip = escapeHTML(nmTxt) + (price ? ` · ${fmt(price)}쩐` : gemP ? ` · 💎${gemP}` : gachaOnly ? ' · 🎁 상자 한정' : '')
      + (off ? ` (원가 ${fmt(list)}쩐)` : '') + (skinDesc ? ` — ${escapeHTML(skinDesc)}` : '');
    return `<button type="button" class="${cls}" data-cos="${kind}" data-id="${it.id}" ${locked ? 'disabled' : ''} title="${tip}">
      ${inner}
      ${xmasBadgeHTML(it)}
      <span class="cos-nm">${escapeHTML(nmTxt)}</span>
      ${tail}
    </button>`;
  }
  /** 이모티콘 탭 — 사는 임티(쩐·💎) + 상자 한정 임티 + (해금한 계정에만) 비밀 임티
     v2.20.0 — 비밀 임티는 개별 구매를 없앴다: 상자 뽑기 또는 관리자 지급으로만 획득, 어떤 경로로 얻었든 되팔기 불가 */
  function emoteShopCellHTML(it, owned) {
    if (it.tier === 'secret' || it.secret) {
      const tail = owned
        ? '<span class="cos-price mine">보유</span>'
        : '<span class="cos-lock gz-lock">🎁 상자 뽑기 전용</span>';
      const cls = `cos-item em-item tone-${it.tone || 'gold'} secret${owned ? ' owned' : ' lock gacha-only'}`;
      const card = `<button type="button" class="${cls}" data-cos="em" data-id="${it.id}" data-secret="1" ${owned ? '' : 'disabled '}title="${escapeHTML(it.text || '')} — 상자 뽑기 또는 관리자 지급으로만 획득">
        ${emoteFaceHTML(it, 'shop')}
        <span class="cos-nm">${escapeHTML(it.text || '')}</span>
        ${tail}
      </button>`;
      return `<div class="cos-cell">${card}<span class="sellchip off">${owned ? (isGrantedItem(it.id) ? '지급템 (되팔기 불가)' : '비밀 임티 (되팔기 불가)') : '상자 뽑기 · 관리자 지급'}</span></div>`;
    }
    const list = listPriceOf(it);
    const price = shopPriceOf(it);
    const off = shopOffOf(it);
    const gemList = gemPriceOf(it);
    const gemP = shopGemPriceOf(it);
    const gemOff = gemList && gemP < gemList ? Math.max(1, Math.round((1 - gemP / gemList) * 100)) : 0;
    const boxOnly = !!it.box;
    const on = COS_BUY && COS_BUY.kind === 'em' && COS_BUY.id === it.id;
    let tail;
    if (owned) tail = '<span class="cos-price mine">보유</span>';
    else if (gemP) tail = `<span class="cos-price gem">${gemOff ? `<s>${gemList}</s>` : ''}💎 ${fmtShort(gemP)}</span>`;
    else if (price) tail = `<span class="cos-price">${off ? `<s>${fmtShort(list)}</s>` : ''}🪙 ${fmtShort(price)}쩐${off ? `<em class="cos-off">${off}% OFF</em>` : ''}</span>`;
    else if (boxOnly) tail = `<span class="cos-lock gz-lock">🎁 ${RARITY[it.rarity] ? RARITY[it.rarity].name : '상자'} 한정</span>`;
    else tail = '';
    const cls = `cos-item em-item tone-${it.tone || 'gold'}${owned ? ' owned' : (boxOnly ? ' lock gacha-only rar-' + (it.rarity || 'common') : (gemP ? ' gemshop' : ' shop'))}${off ? ' on-sale' : ''}${on ? ' on' : ''}`;
    const card = `<button type="button" class="${cls}" data-cos="em" data-id="${it.id}" title="${escapeHTML(it.text || '')}${owned ? '' : gemP ? ` · 💎${gemP}` : price ? ` · ${fmt(price)}쩐` : ' · 🎁 상자 한정'}">
      ${emoteFaceHTML(it, 'shop')}
      <span class="cos-nm">${escapeHTML(it.text || '')}</span>
      ${tail}
    </button>`;
    if (!owned) return `<div class="cos-cell">${card}${shopQuickChipHTML('em', it)}</div>`;
    const sellable = sellableItem(it);
    const v = sellValueOf(it);
    return `<div class="cos-cell">${card}${sellable
      ? `<button class="sellchip" type="button" data-sell="em:${it.id}">♻️ 되팔기 ${v.gems ? '💎' + fmt(v.gems) : fmtShort(v.chips) + '쩐'}</button>`
      : `<span class="sellchip off">${sellBlockText(it)}</span>`}</div>`;
  }
  function emoteShopHTML() {
    const paid = EMOTES.filter((e) => e.tier === 'paid' && !e.box && e.price);
    const gemPaid = EMOTES.filter((e) => e.tier === 'paid' && !e.box && e.gem);
    const boxList = EMOTES.filter((e) => e.tier === 'paid' && e.box);
    const secret = EMOTES.filter((e) => e.tier === 'secret' && secretUnlocked(e.id));
    const ownedPaid = paid.filter((e) => cosOwned(e.id)).length;
    const ownedGem = gemPaid.filter((e) => cosOwned(e.id)).length;
    const ownedBox = boxList.filter((e) => cosOwned(e.id)).length;
    const ownedSecret = secret.filter((e) => cosOwned(e.id)).length;
    const secretLeft = secret.length - ownedSecret;
    const sale = shopOffPct() ? `<em class="cos-sale">전체 ${shopOffPct()}% 할인</em>` : '';
    return `
      <div class="cos-sec" id="cosSecEm">
        <h3>이모티콘 <span>게임 중 😀 버튼으로 내 자리 위에 띄웁니다</span>${sale}</h3>
        <div class="em-preview">${EMOTES.filter((e) => e.tier === 'basic').map((e) => `<span class="em-mini tone-${e.tone}">${emoteFaceHTML(e)}<b>${escapeHTML(e.text)}</b></span>`).join('')}</div>
        <p class="cos-hint">🙂 <b>기본 6종</b>은 누구나 바로 쓸 수 있습니다. 아래 상점 이모티콘은 쩐이나 <b>💎 보석</b>으로 사면 이 계정에 영구히 남고, 방 안 플레이어·관전자 모두에게 함께 보입니다.</p>
        <div class="cos-grid em-grid">${paid.map((it) => emoteShopCellHTML(it, cosOwned(it.id))).join('')}</div>
        <p class="cos-hint">상점 이모티콘 <b>${ownedPaid}</b>/${paid.length} 보유</p>
      </div>
      <div class="cos-sec" id="cosSecEmGem">
        <h3>💎 보석 이모티콘 <span>업적·상자로 모은 보석으로 삽니다</span></h3>
        <div class="cos-grid em-grid">${gemPaid.map((it) => emoteShopCellHTML(it, cosOwned(it.id))).join('')}</div>
        <p class="cos-hint">보석 이모티콘 <b>${ownedGem}</b>/${gemPaid.length} 보유</p>
      </div>
      <div class="cos-sec" id="cosSecEmBox">
        <h3>🎁 상자 한정 이모티콘 <span>상자에서만 나옵니다 — 팔지 않습니다</span></h3>
        <div class="cos-grid em-grid">${boxList.map((it) => emoteShopCellHTML(it, cosOwned(it.id))).join('')}</div>
        <p class="cos-hint">상자 한정 <b>${ownedBox}</b>/${boxList.length} 모음 · <b>🎁 상자 뽑기</b>에서 낮은 확률로 나옵니다</p>
      </div>
      ${secret.length ? `<div class="cos-sec secret-sec" id="cosSecEmSecret">
        <h3>🔒 비밀 임티 <span>코드로만 열리는 ${secret.length}종 · 판매하지 않습니다</span></h3>
        <div class="cos-grid em-grid">${secret.map((it) => emoteShopCellHTML(it, cosOwned(it.id))).join('')}</div>
        <p class="cos-hint">비밀 임티는 <b>개별 구매가 없습니다</b> — 🤫 <b>비밀 임티 전용 상자 뽑기</b> 또는 <b>관리자 지급</b>으로만 획득할 수 있습니다 · 보유 <b>${ownedSecret}</b>/${secret.length}${secretLeft ? ` · 남은 ${secretLeft}종` : ' · 전종 수집!'}</p>
        <p class="cos-hint">비밀 임티는 어떤 경로로 얻었든 <b>되팔기 불가</b>입니다.</p>
        <div class="rowbtns narrow"><button class="btn primary sm" id="secretToBox" type="button">🤫 비밀 임티 전용 상자 뽑기</button></div>
      </div>` : ''}`;
  }

  /* =========================================================
     a47 — 「🎨 꾸미기」 ↔ 「🛒 상점」 분리
     ---------------------------------------------------------
     · 꾸미기(modalCos): 이미 가진 것만 — 기본 · 구매 · 업적 해금 · 상자 · 비밀 구매 · 관리자
                        장착/해제만 한다. 가격표·구매 버튼은 없다.
     · 상점(modalShop): 모든 유료 상품(쩐·💎) + 🔒 비밀 상점 + 🎁 상자 뽑기 탭
                      사기(구매)와 되팔기(기준가의 50% 환급, 장착 중이면 자동 해제)를 함께.
     ========================================================= */
  const COS_EQUIP_TABS = [
    { k: 'bd', ic: '🖼️', name: '배경' },
    { k: 'fr', ic: '💫', name: '테두리' },
    { k: 'ti', ic: '🏷️', name: '칭호' },
    { k: 'nt', ic: '🏷️', name: '이름표' },
    { k: 'av', ic: '🙂', name: '아바타' },
    { k: 'cs', ic: '🃏', name: '카드 스킨' },
    { k: 'tb', ic: '🎴', name: '게임 판' },
    { k: 'em', ic: '😀', name: '이모티콘' },
  ];
  const COS_DEFAULT = { bd: 'b0', fr: 'f0', ti: '', av: 'a0', nt: 'nt0', cs: 'cs0', tb: 'tb0' };
  let COS_TAB = 'bd';                    /* 꾸미기 탭 — bd | fr | ti | nt | av | cs | tb | em */
  let SHOP_TAB = 'deal';                 /* 상점 탭 — deal | bd | fr | ti | nt | av | em | gacha | cs */
  let SHOP_SELL = null;                  /* 되팔기 확인 중인 상품 { kind, id } */
  const SHOP_TABS = [
    { k: 'deal', ic: '⚡', name: '특가' },
    { k: 'bd', ic: '🖼️', name: '배경' },
    { k: 'fr', ic: '💫', name: '테두리' },
    { k: 'ti', ic: '🏷️', name: '칭호' },
    { k: 'nt', ic: '🏷️', name: '이름표' },
    { k: 'av', ic: '🙂', name: '아바타' },
    { k: 'cs', ic: '🃏', name: '카드 스킨' },
    { k: 'tb', ic: '🎴', name: '게임 판' },
    { k: 'em', ic: '😀', name: '이모티콘' },
    { k: 'gacha', ic: '🎁', name: '상자' },
  ];
  /** 상점에서 파는 상품인가 — 쩐·💎 가격이 있거나 상자 한정 (비밀 임티는 개별 판매하지 않는다) */
  function shopSells(it) {
    if (!it || it.tier === 'secret' || it.secret) return false;
    return listPriceOf(it) > 0 || gemPriceOf(it) > 0 || shopGemPriceOf(it) > 0 || !!it.gacha;
  }
  /** 꾸미기 목록 — 내가 실제로 쓸 수 있는 것만 (관리자 전용은 관리자만) */
  function cosEquipList(kind) {
    const list = COS_LISTS[kind] || [];
    return list.filter((it) => {
      if (!it || !it.id) return false;
      if (it.admin) return adminActive();
      return cosUnlocked(it);
    });
  }
  /** 되팔기 환급액 — 기준가(지금 상점가)의 50%. 상자 한정은 팔지 않는다 */
  function sellValueOf(it) {
    if (!it) return { chips: 0, gems: 0 };
    const gemBase = gemPriceOf(it);
    if (gemBase > 0) return { chips: 0, gems: Math.max(1, Math.round(gemBase / 2)) };
    const base = Math.min(listPriceOf(it), shopPriceOf(it) || listPriceOf(it));
    if (base > 0) return { chips: Math.max(1, Math.round(base / 2)), gems: 0 };
    return { chips: 0, gems: 0 };
  }
  function sellableItem(it) {
    if (!it || !cosOwned(it.id)) return false;
    if (it.gacha) return false;
    /* v2.20.0 — 비밀 임티는 어떤 경로로 얻었든 되팔기 불가 */
    if (it.tier === 'secret' || it.secret) return false;
    /* v2.20.0 — 관리자 지급·전체 뿌리기 아이템은 되팔기 불가 */
    if (isGrantedItem(it.id)) return false;
    const v = sellValueOf(it);
    return !!(v.chips || v.gems);
  }
  /** 되팔기 불가 사유 (버튼 대신 보여 줄 문구) — 팔 수 있으면 '' */
  function sellBlockText(it) {
    if (!it) return '되팔기 불가';
    if (it.tier === 'secret' || it.secret) return '비밀 임티 (되팔기 불가)';
    if (isGrantedItem(it.id)) return '지급템 (되팔기 불가)';
    if (it.gacha) return '상자 한정 · 되팔기 불가';
    return '되팔기 불가';
  }
  function setCosTab(t) {
    const next = COS_EQUIP_TABS.some((x) => x.k === t) ? t : 'bd';
    if (next === COS_TAB) return COS_TAB;
    COS_TAB = next;
    COS_BUY = null;
    renderCos();
    return COS_TAB;
  }
  function setShopTab(t) {
    const next = SHOP_TABS.some((x) => x.k === t) ? t : 'bd';
    SHOP_TAB = next;
    COS_BUY = null;
    SHOP_SELL = null;
    renderShop();
    return SHOP_TAB;
  }
  /** 꾸미기 카드 — 보유/해금한 장식 하나 (가격표 없음) */
  /* v2.17.0 — 🃏 카드 스킨 미리보기(앞·뒤 한 쌍) — 꾸미기·상점·특가 공통 */
  function cardSkinGradeOf(it) {
    const g = it && (it.grade || it.rarity) ? (it.grade || it.rarity) : 'basic';
    return CARD_SKIN_GRADE[g] ? g : 'basic';
  }
  /* v2.22.0 — 🎴 게임 판 스킨 미리보기 — 꾸미기·상점·특가·프로필 공통 */
  function tableSkinPreviewHTML(skinId, opts) {
    const o = opts || {};
    const id = normTableSkin(skinId);
    const cls = tableSkinClass(id);
    return `<span class="tb-prev${o.cls ? ' ' + o.cls : ''}${cls ? ' ' + cls : ''}" aria-hidden="true">
      <i class="tb-prev-in"></i><i class="tb-prev-pot"></i>
    </span>`;
  }
  function cardSkinPreviewHTML(skinId, opts) {
    const o = opts || {};
    const sk = cardSkinClass(skinId);
    /* 샘플 카드는 8월 광 — 광 테두리와 월 색이 스킨 위에서도 살아나는지 함께 보인다 */
    const sample = o.sample || { id: 'pv8', month: 8, type: 'gwang' };
    return `<span class="cs-prev${o.cls ? ' ' + o.cls : ''}${sk ? ' ' + sk : ''}" aria-hidden="true">
      <span class="card up"><span class="card-inner"><span class="face front">${C.faceHTML(sample)}</span><span class="face back">${C.backHTML()}</span></span></span>
      <span class="card"><span class="card-inner"><span class="face front"></span><span class="face back">${C.backHTML()}</span></span></span>
    </span>`;
  }
  /** v2.18.0 — 프로필(내 전적·계정 정보)에 장착 중인 카드 스킨 표시 */
  function cardSkinLabelHTML(skinId, opts) {
    const o = opts || {};
    const id = normCardSkin(skinId);
    const it = CARD_SKINS.find((x) => x.id === id) || CARD_SKINS[0];
    const g = cardSkinGradeOf(it);
    const isDef = id === 'cs0';
    return `<div class="psk${o.cls ? ' ' + o.cls : ''}" data-skin="${id}">
      ${cardSkinPreviewHTML(id, { cls: 'psk-prev' })}
      <span class="psk-tx">
        <span class="psk-lab">🃏 장착 중인 카드 스킨</span>
        <b class="psk-nm">${escapeHTML(it.name)}</b>
        <span class="psk-meta"><span class="cs-grade g-${g}">${CARD_SKIN_GRADE[g] || ''}</span>${isDef ? '<span class="psk-def">기본 스킨</span>' : (cardSkinHasWinFx(it) ? `<span class="psk-win">- 승리 ${cardSkinHasCounter(it) ? '& 카운터 ' : ''}이펙트 포함</span>` : '')}</span>
      </span>
    </div>`;
  }
  /** v2.22.0 — 프로필에 장착 중인 게임 판 스킨 표시 */
  function tableSkinLabelHTML(skinId, opts) {
    const o = opts || {};
    const id = normTableSkin(skinId);
    const it = TABLE_SKINS.find((x) => x.id === id) || TABLE_SKINS[0];
    const g = tableSkinGradeOf(it);
    const isDef = id === 'tb0';
    return `<div class="psk psk-tb${o.cls ? ' ' + o.cls : ''}" data-tskin="${id}">
      ${tableSkinPreviewHTML(id, { cls: 'psk-tprev' })}
      <span class="psk-tx">
        <span class="psk-lab">🎴 장착 중인 게임 판</span>
        <b class="psk-nm">${escapeHTML(it.name)}</b>
        <span class="psk-meta"><span class="cs-grade g-${g}">${CARD_SKIN_GRADE[g] || ''}</span>${isDef ? '<span class="psk-def">기본 판</span>' : ''}</span>
      </span>
    </div>`;
  }
  /** 카드 스킨 + 게임 판 — 프로필에서 나란히(좁은 화면은 위아래) */
  function skinPairHTML(csId, tbId, opts) {
    const o = opts || {};
    return `<div class="psk-pair${o.cls ? ' ' + o.cls : ''}">${cardSkinLabelHTML(csId, { cls: 'psk-half' })}${tableSkinLabelHTML(tbId, { cls: 'psk-half' })}</div>`;
  }

  function cosEquipCellHTML(kind, it, cur, info) {
    const on = cur[kind] === it.id;
    let inner;
    if (kind === 'tb') {
      /* v2.22.0 — 🎴 게임 판 스킨 */
      const g = tableSkinGradeOf(it);
      return `<button type="button" class="cos-item tb-item tb-rar-${g} owned${on ? ' on' : ''}${isNewCos(it.id) ? ' has-new' : ''}" data-cos="${kind}" data-id="${it.id}" title="${escapeHTML(it.name)}${tableSkinDescOf(it) ? ' — ' + escapeHTML(tableSkinDescOf(it)) : ''}">
        ${tableSkinPreviewHTML(it.id)}
        ${isNewCos(it.id) ? '<em class="cos-new">NEW</em>' : ''}
        <span class="cos-nm">${escapeHTML(it.name)}</span>
        <span class="cs-grade g-${g}">${CARD_SKIN_GRADE[g] || ''}</span>
        ${isGrantedItem(it.id) ? '<span class="cos-granted">지급템 (되팔기 불가)</span>' : ''}
      </button>`;
    }
    if (kind === 'cs') {
      const g = cardSkinGradeOf(it);
      return `<button type="button" class="cos-item cs-item cs-rar-${g} owned${on ? ' on' : ''}${isNewCos(it.id) ? ' has-new' : ''}${xmasItem(it) ? ' xmas-item' : ''}" data-cos="${kind}" data-id="${it.id}" title="${escapeHTML(it.name)}${cardSkinDescOf(it) ? ' — ' + escapeHTML(cardSkinDescOf(it)) : ''}">
        ${cardSkinPreviewHTML(it.id)}
        ${isNewCos(it.id) ? '<em class="cos-new">NEW</em>' : ''}
        <span class="cos-nm">${escapeHTML(it.name)}</span>
        ${xmasBadgeHTML(it)}
        <span class="cs-grade g-${g}">${CARD_SKIN_GRADE[g] || ''}</span>
        ${cardSkinWinNoteHTML(it)}
        ${isGrantedItem(it.id) ? '<span class="cos-granted">지급템 (되팔기 불가)</span>' : ''}
      </button>`;
    }
    if (kind === 'av') inner = `<span class="cos-av ${on ? info.frameCls : ''}">${it.e}</span>`;
    else if (kind === 'fr') inner = `<span class="cos-av ${it.id}">${info.emoji}</span>`;
    else if (kind === 'ti') inner = `<span class="cos-av">${it.admin ? '👑' : '🏷️'}</span>`;
    else if (kind === 'nt') inner = `<span class="cos-av nt-prev"><b class="${it.id === 'nt0' ? '' : 'nm-plate nt-' + it.id}">닉네임</b></span>`;
    else inner = `<span class="cos-bd-prev bd-surface ${it.id === 'b0' ? 'b0' : 'bd-' + it.id}"></span>`;
    return `<button type="button" class="cos-item owned${on ? ' on' : ''}${isNewCos(it.id) ? ' has-new' : ''}" data-cos="${kind}" data-id="${it.id}" title="${escapeHTML(it.name)}">
      ${inner}
      ${isNewCos(it.id) ? '<em class="cos-new">NEW</em>' : ''}
      <span class="cos-nm">${escapeHTML(it.name)}</span>
      ${isGrantedItem(it.id) ? '<span class="cos-granted">지급템 (되팔기 불가)</span>' : ''}
    </button>`;
  }

  /* =========================================================
     v2.25.0 — 🔍 상품 상세보기 · 미리보기 (꾸미기 · 상점 공통)
     ---------------------------------------------------------
     · 카드(상품)를 누르면 실제로 적용된 모습을 크게 보여 주는 창이 열린다
       (카드 스킨은 앞·뒷면 두 장, 게임 판은 중앙 펠트, 아바타·테두리·칭호·
        이름표·배경·이모티콘은 실제 표시 그대로)
     · 희귀 이상 카드 스킨은 「✨ 이펙트 미리보기」로 실제 승리 이펙트를,
       우치하 사륜안(cs22)은 「🩸 카운터 컷인」까지 그 자리에서 재생한다
       — 게임과 같은 skinWinFx · counterCutPlay 를 그대로 쓰되, 재생 무대만
         이 창의 미리보기 판으로 바꿔 끼운다.
     · 상세 창 안에서 장착/해제·구매·되팔기가 모두 되고,
       꾸미기 카드 아래 「⚡ 바로 장착」 칩과 상점 카드 아래 「구매」 칩으로
       예전처럼 한 번에 처리하는 길도 남겨 둔다.
     ========================================================= */
  let COS_VIEW = null;                 /* { kind, id, from:'cos'|'shop', sellAsk } */
  function cosViewItem() { return COS_VIEW ? cosItemOf(COS_VIEW.kind, COS_VIEW.id) : null; }
  function openCosView(kind, id, from) {
    const it = cosItemOf(kind, id);
    if (!it) return false;
    clearNewCos(it.id);
    COS_VIEW = { kind, id: it.id, from: from === 'shop' ? 'shop' : 'cos', sellAsk: false };
    renderCosView();
    openModal('modalCosView');
    return true;
  }
  function closeCosView() {
    COS_VIEW = null;
    try { counterCutClear(); } catch (e) { /* ignore */ }
    closeModal('modalCosView');
  }
  /** 미리보기 무대 — 상품 종류별로 실제 모습 그대로 */
  function cosViewStageHTML(kind, it) {
    const cur = cosOf();
    const info = cosInfo(Object.assign({}, cur, { admin: adminActive() }));
    const nick = escapeHTML(W.nick || '나');
    if (kind === 'cs') {
      return `<div class="cv-stage cv-stage-cs">
        <span class="cv-cs">${cardSkinPreviewHTML(it.id, { cls: 'cv-big' })}</span>
        <span class="cv-stage-lab">내 카드 앞 · 뒷면</span>
        <i class="cv-fxanchor" id="cvFxAnchor" aria-hidden="true"></i>
      </div>`;
    }
    if (kind === 'tb') {
      const cls = tableSkinClass(it.id);
      return `<div class="cv-stage cv-stage-tb">
        <span class="tb-prev cv-tb${cls ? ' ' + cls : ''}"><i class="tb-prev-in"></i><i class="tb-prev-pot"></i></span>
        <span class="cv-stage-lab">중앙 테이블 펠트</span>
      </div>`;
    }
    if (kind === 'av') {
      return `<div class="cv-stage cv-stage-one">
        <span class="cv-av ${info.frameCls}">${it.e || info.emoji}</span>
        <span class="cv-stage-lab">지금 테두리 · ${escapeHTML(info.fr)}</span>
      </div>`;
    }
    if (kind === 'fr') {
      return `<div class="cv-stage cv-stage-one">
        <span class="cv-av ${it.id}">${info.emoji}</span>
        <span class="cv-stage-lab">지금 아바타에 두른 모습</span>
      </div>`;
    }
    if (kind === 'ti') {
      const cls = `${it.id ? 'ti-' + it.id : ''}${it.shine ? ' shine' : ''}`.trim();
      return `<div class="cv-stage cv-stage-one">
        <b class="cv-title ${cls}">${escapeHTML(it.name)}</b>
        <span class="cv-stage-lab">이름 아래에 이렇게 붙습니다</span>
      </div>`;
    }
    if (kind === 'nt') {
      const cls = it.id && it.id !== 'nt0' ? 'nm-plate nt-' + it.id : '';
      return `<div class="cv-stage cv-stage-one">
        <b class="cv-plate ${cls}">${nick}</b>
        <span class="cv-stage-lab">순위표 · 좌석 · 내 통계에 이 모습으로</span>
      </div>`;
    }
    if (kind === 'bd') {
      const cls = it.id === 'b0' ? '' : ' bd-' + it.id;
      return `<div class="cv-stage cv-stage-bd">
        <span class="cv-bd bd-surface${cls}">
          <b class="cv-bd-me">${nick}</b>
          <i class="cv-bd-cap">배경 · ${escapeHTML(it.name)}</i>
        </span>
        <span class="cv-stage-lab">홈·프로필·방 안 내 자리에 깔립니다</span>
      </div>`;
    }
    /* em — 게임 중 내 자리 위에 뜨는 말풍선 모양 */
    return `<div class="cv-stage cv-stage-one">
      <span class="cv-em tone-${it.tone || 'gold'}">${emoteFaceHTML(it, 'big')}<b>${escapeHTML(it.text || '')}</b></span>
      <span class="cv-stage-lab">게임 중 내 자리 위에 뜹니다</span>
    </div>`;
  }
  /** 상세 창의 가격 · 보유 상태 줄 */
  function cosViewPriceHTML(kind, it) {
    const owned = cosOwned(it.id);
    if (owned) {
      const v = sellableItem(it) ? sellValueOf(it) : null;
      return `<p class="cv-price own">✔ 보유 중${v ? ` · 되팔면 ${v.gems ? '💎' + fmt(v.gems) : fmt(v.chips) + '쩐'} (기준가 50%)` : ''}</p>`;
    }
    /* v2.25.0 — 무료·업적으로 열리는 장식은 가격 대신 열림 조건을 보여 준다 */
    if (it.free) return '<p class="cv-price own">무료 · 기본 제공</p>';
    if (it.req || it.ch || it.chain || it.attend) {
      return `<p class="cv-price">🔒 ${escapeHTML(cosLockText(it))}${it.attend ? ' 완주' : ''} 시 열리는 장식입니다</p>`;
    }
    if (kind === 'em' && (it.tier === 'secret' || it.secret)) return '<p class="cv-price">🤫 비밀 임티 · 상자 뽑기 또는 관리자 지급으로만</p>';
    if (!shopSells(it) || !buyable(it)) {
      return `<p class="cv-price">${it.gacha || it.box ? '🎁 상자 뽑기에서만 나오는 꾸미기입니다' : '판매하지 않는 장식입니다'}</p>`;
    }
    const off = shopOffOf(it);
    const list = listPriceOf(it);
    const gemP = shopGemPriceOf(it);
    const gemList = gemPriceOf(it);
    if (gemP > 0) {
      const have = gemsVal();
      return `<p class="cv-price">${gemList > gemP ? `<s>💎${fmt(gemList)}</s> → ` : ''}<b>💎 ${fmt(gemP)}</b> · 보유 💎${fmt(have)}${have < gemP ? ` <em class="cv-short">${fmt(gemP - have)}개 부족</em>` : ''}</p>`;
    }
    const price = shopPriceOf(it);
    const hand = Math.max(0, Math.round(Number(W.chips) || 0));
    const bank = bankVal();
    const enough = hand + bank >= price;
    return `<p class="cv-price">${off ? `<s>${fmt(list)}쩐</s> → ` : ''}<b>${fmt(price)}쩐</b>${off ? ` <em class="cv-off">${off}% OFF</em>` : ''}
      <i class="cv-mix">${enough ? `손 ${fmt(Math.min(hand, price))}${price > hand ? ` + 통장 ${fmt(price - hand)}` : ''}로 결제` : `쩐이 모자랍니다 · ${fmt(price - hand - bank)}쩐 부족`}</i></p>`;
  }
  /** 상세 창 버튼 — 장착/해제 · 구매 · 되팔기 · 이펙트 미리보기 */
  function cosViewActionsHTML(kind, it) {
    const cur = cosOf();
    const owned = kind === 'em' ? emoteOwned(it) : cosOwned(it.id);
    /* 무료·업적 해금 장식은 「보유」는 아니어도 바로 장착할 수 있다 */
    const usable = kind === 'em' ? owned : cosUnlocked(it);
    const on = kind !== 'em' && cur[kind] === it.id;
    const out = [];
    if (usable) {
      if (kind !== 'em') {
        out.push(on
          ? '<button class="btn ghost sm" type="button" data-cvdone="unequip">장착 해제</button>'
          : '<button class="btn primary sm" type="button" data-cvdone="equip">장착하기</button>');
      }
      if (sellableItem(it)) out.push('<button class="btn ghost sm" type="button" data-cvdone="sellask">♻️ 되팔기</button>');
    } else if (shopSells(it) && buyable(it) && !shopLockedNow()) {
      const gemP = shopGemPriceOf(it);
      out.push(`<button class="btn primary sm" type="button" data-cvdone="buy">${gemP ? `💎 ${fmt(gemP)} 보석으로 구매` : `${fmt(shopPriceOf(it))}쩐에 구매`}</button>`);
    } else if (shopLockedNow()) {
      out.push(`<span class="cv-owned">🔒 ${escapeHTML(shopLockReason() || '지금은 상점을 이용할 수 없습니다')}</span>`);
    }
    if (kind === 'cs' && cardSkinHasWinFx(it)) {
      out.push('<button class="btn fx sm" type="button" data-cvdone="fx">✨ 이펙트 미리보기</button>');
    }
    if (kind === 'tb') {
      out.push('<button class="btn fx sm" type="button" data-cvdone="tbfx">✨ 판 연출 미리보기</button>');
    }
    if (kind === 'cs' && cardSkinHasCounter(it)) {
      out.push('<button class="btn fx counter sm" type="button" data-cvdone="counter">🩸 카운터 컷인</button>');
    }
    return out.join('');
  }
  function cosViewHintHTML(kind, it) {
    if (kind === 'cs') {
      const fx = cardSkinHasWinFx(it);
      return `🃏 게임 테이블에서 <b>내 카드 앞·뒷면에만</b> 적용됩니다 · 상대 화면에서도 내 자리 카드만 이 스킨으로 보입니다.
        ${fx ? '<br>✨ <b>이펙트 미리보기</b>는 실제 승리 순간과 같은 연출을 이 창 위에서 그대로 재생합니다(소리 포함 · 음소거 중이면 소리만 꺼집니다).' : ''}
        ${cardSkinHasCounter(it) ? '<br>🩸 <b>카운터 컷인</b>은 암행어사·땡잡이·구사·무승부·끗으로 역전했을 때 나오는 각성 연출입니다.' : ''}`;
    }
    if (kind === 'tb') return '🎴 카드가 놓이는 <b>중앙 테이블 펠트</b>입니다 — 사면 AI·보스·온라인 모든 화면에 바로 깔립니다.';
    if (kind === 'nt') return '🏷️ 순위표·좌석·내 통계의 닉네임 명패가 이 디자인으로 바뀝니다.';
    if (kind === 'ti') return '🏷️ 업적·챕터·상점으로 여는 칭호입니다 — 장착하면 닉네임 아래에 표시됩니다.';
    if (kind === 'bd') return '🖼️ 홈 배경·프로필 카드·방 안 내 자리에 함께 적용됩니다.';
    if (kind === 'fr') return '💫 아바타 둘레에 두르는 테두리입니다 — 순위표·좌석·내 통계에 함께 보입니다.';
    if (kind === 'av') return '🙂 순위표·좌석·내 통계에 보이는 내 얼굴입니다.';
    return '😀 게임 중 😀 버튼(팔레트)에서 골라 내 자리 위에 띄웁니다.';
  }
  function renderCosView() {
    const body = $('#cosViewBody');
    if (!body || !COS_VIEW) return;
    const kind = COS_VIEW.kind;
    const it = cosViewItem();
    if (!it) { closeCosView(); return; }
    const cur = cosOf();
    const owned = kind === 'em' ? emoteOwned(it) : cosOwned(it.id);
    const on = kind !== 'em' && cur[kind] === it.id;
    const grade = kind === 'cs' ? cardSkinGradeOf(it) : (kind === 'tb' ? tableSkinGradeOf(it) : '');
    const desc = kind === 'cs' ? (it.note || '') : (kind === 'tb' ? tableSkinDescOf(it) : (it.note || ''));
    const title = $('#cosViewTitle');
    if (title) title.textContent = `🔍 ${COS_KIND_LABEL[kind] || '상품'} 상세보기`;
    const sellAsk = COS_VIEW.sellAsk && sellableItem(it) ? (() => {
      const v = sellValueOf(it);
      const onNow = kind !== 'em' && cur[kind] === it.id;
      return `<div class="cv-sellask">
        <b>♻️ ${escapeHTML(it.name || it.text || '')} 되팔기</b>
        <span>${v.gems ? `💎 ${fmt(v.gems)} 보석으로 환급` : `${fmt(v.chips)}쩐 환급`} · 기준가의 50%${onNow ? ' · 장착이 해제됩니다' : ''}</span>
        <span class="cv-sellbtns">
          <button class="btn danger sm" type="button" data-cvdone="sellok">되팔기</button>
          <button class="btn ghost sm" type="button" data-cvdone="sellno">취소</button>
        </span>
      </div>`;
    })() : '';
    body.innerHTML = `
      <div class="cv-wrap">
        <div class="cv-top">
          ${cosViewStageHTML(kind, it)}
          <div class="cv-info">
            <div class="cv-badges">
              ${grade ? `<span class="cs-grade g-${grade}">${CARD_SKIN_GRADE[grade] || ''}</span>` : ''}
              ${xmasBadgeHTML(it)}
              ${on ? '<span class="cv-on">장착 중</span>' : owned ? '<span class="cv-own">보유</span>' : ''}
              ${kind === 'cs' && cardSkinHasWinFx(it) ? `<span class="cv-fxnote">✨ 승리${cardSkinHasCounter(it) ? ' & 카운터 ' : ' '}이펙트</span>` : ''}
            </div>
            <h3 class="cv-nm">${escapeHTML(it.name || it.text || '')}</h3>
            ${desc ? `<p class="cv-desc">${escapeHTML(desc)}</p>` : ''}
            ${cosViewPriceHTML(kind, it)}
          </div>
        </div>
        ${sellAsk}
        <div class="cv-btns">${cosViewActionsHTML(kind, it)}</div>
        <p class="cos-hint cv-hint">${cosViewHintHTML(kind, it)}</p>
        <div class="rowbtns"><button class="btn ghost" type="button" data-cvdone="close">닫기</button></div>
      </div>`;
    body.querySelectorAll('[data-cvdone]').forEach((b) => {
      b.onclick = () => cosViewAct(b.dataset.cvdone);
    });
    const xb = document.querySelector('#modalCosView .xbtn');
    if (xb) xb.onclick = () => closeCosView();
  }
  /** 이펙트 재생 — 게임과 같은 함수를 미리보기 무대로 돌린다 */
  function cosViewPlayFx(which) {
    if (!COS_VIEW) return false;
    const it = cosViewItem();
    if (!it) return false;
    try { unlockAudio(); } catch (e) { /* ignore */ }
    /* v2.25.0 — 게임 판: 실제 판 위를 빛이 훑고 지나가는 연출(펠트 애니메이션과 함께) */
    if (which === 'tbfx') {
      if (COS_VIEW.kind !== 'tb') return false;
      const el = document.querySelector('#cosViewBody .cv-tb');
      if (!el) return false;
      el.classList.remove('cv-tb-fx');
      void el.offsetWidth;
      el.classList.add('cv-tb-fx');
      if (!W.muted) { try { sfx.shine(); } catch (e) { /* ignore */ } }
      setTimeout(() => { try { el.classList.remove('cv-tb-fx'); } catch (e) { /* ignore */ } }, 1150);
      return true;
    }
    if (COS_VIEW.kind !== 'cs') return false;
    if (which === 'counter') {
      if (!cardSkinHasCounter(it)) return false;
      try { sharinganPreload(); } catch (e) { /* ignore */ }
      const meta = COUNTER_KIND.amhaeng;
      return counterCutPlay({
        pid: '', nick: W.nick || '나', type: 'amhaeng', hand: '',
        label: meta.tag, sub: meta.sub, line: meta.tag,
        ms: 3200, at: Date.now(),
      }, 3200);
    }
    if (!cardSkinHasWinFx(it)) return false;
    const layer = $('#cvStage') || document.querySelector('#cosViewBody .cv-stage');
    const anchor = $('#cvFxAnchor');
    return skinWinFx('win', { skin: it.id, layer, anchor });
  }
  function cosViewAct(what) {
    if (!COS_VIEW) return;
    const kind = COS_VIEW.kind;
    const it = cosViewItem();
    if (!it) { closeCosView(); return; }
    if (what === 'close') { closeCosView(); return; }
    if (what === 'fx') { cosViewPlayFx('win'); return; }
    if (what === 'counter') { cosViewPlayFx('counter'); return; }
    if (what === 'tbfx') { cosViewPlayFx('tbfx'); return; }
    if (what === 'sellask') { COS_VIEW.sellAsk = true; renderCosView(); return; }
    if (what === 'sellno') { COS_VIEW.sellAsk = false; renderCosView(); return; }
    if (what === 'sellok') {
      const r = sellCos(kind, it.id);
      if (r && r.err) { toast(r.err, true); return; }
      COS_VIEW.sellAsk = false;
      renderCosView();
      return;
    }
    if (what === 'equip') {
      equipCos(kind, it.id);
      clearNewCos(it.id);
      renderCosView();
      return;
    }
    if (what === 'unequip') {
      equipCos(kind, COS_DEFAULT[kind]);
      renderCosView();
      return;
    }
    if (what === 'buy') {
      const r = buyCos(kind, it.id);
      if (r && r.err) { toast(r.err, true); return; }
      if (r && r.ok) {
        /* 구매하면 바로 장착된다 — 상세 창도 장착 상태로 새로 그린다 */
        renderCosView();
        if ($('#modalShop') && !$('#modalShop').hidden) renderShop();
        if ($('#modalCos') && !$('#modalCos').hidden) renderCos();
      }
    }
  }

  /** v2.22.0 — 꾸미기 › 😀 이모티콘 — 가진 임티 카드에서 ⭐ 즐겨찾기를 바로 켜고 끈다
     (게임 중 팔레트와 같은 저장값 W.favEmotes 를 그대로 쓴다) */
  function emoteFavGridHTML() {
    const all = myEmotes().slice();
    const favs = favEmoteIds();
    const base = all.map((e) => e.id);
    all.sort((a, b) => {
      const ia = favs.indexOf(a.id);
      const ib = favs.indexOf(b.id);
      const ka = ia < 0 ? 900 + base.indexOf(a.id) : ia;
      const kb = ib < 0 ? 900 + base.indexOf(b.id) : ib;
      return ka - kb;
    });
    const favN = favEmotes().length;
    const news = newCosOfKind('em');
    return `
      <div class="em-fav-bar">
        <span class="em-fav-count">⭐ 즐겨찾기 <b>${favN}</b>개</span>
        <span class="em-fav-note">카드를 누르면 바로 담기고 빠집니다 · 게임 중 😀 팔레트의 <b>⭐ 탭</b>에 이 순서로 먼저 뜨니다</span>
      </div>
      <div class="cos-grid em-fav-grid">${all.map((e) => {
        const on = isFavEmote(e.id);
        return `<button type="button" class="cos-item em-fav-item tone-${e.tone || 'gold'}${on ? ' on fav' : ''}${e.tier === 'secret' ? ' secret' : ''}" data-favem="${e.id}" aria-pressed="${on ? 'true' : 'false'}" title="${escapeHTML(e.text || '')} — ${on ? '즐겨찾기 해제' : '즐겨찾기 추가'}">
          <span class="em-fav-star" aria-hidden="true">${on ? '★' : '☆'}</span>
          ${news.indexOf(e.id) >= 0 ? '<em class="cos-new">NEW</em>' : ''}
          ${emoteFaceHTML(e)}
          <b class="em-fav-nm">${escapeHTML(e.text || '')}</b>
          <span class="em-fav-tier">${e.tier === 'basic' ? '기본' : e.tier === 'secret' ? '비밀' : '상점'}</span>
        </button>`;
      }).join('')}</div>`;
  }

  /** v2.25.0 — 꾸미기 카드 아래 「⚡ 바로 장착」 칩 — 카드를 누르면 상세보기가 열리므로,
     예전처럼 한 번에 장착하던 길을 칩으로 남긴다(장착 중이면 누를 것 없이 표시만) */
  function cosQuickChipHTML(kind, it, cur) {
    if (!it || kind === 'em') return '';
    if (!cosUnlocked(it)) return '<span class="sellchip off">🔒 잠김</span>';
    if ((cur || cosOf())[kind] === it.id) return '<span class="equipchip on">✔ 장착 중</span>';
    return `<button class="equipchip" type="button" data-quick="${kind}:${it.id}">⚡ 바로 장착</button>`;
  }

  function renderCos() {
    const body = $('#cosBody');
    if (!body) return;
    const keepScroll = body.scrollTop;
    const cur = cosOf();
    const info = cosInfo(Object.assign({}, cur, { admin: adminActive() }));
    const sub = $('#cosSub');
    if (sub) sub.textContent = `가진 것만 · 장착/해제`;
    const hand = Math.max(0, Math.round(Number(W.chips) || 0));
    const bank = bankVal();
    const ownedN = Array.isArray(W.cosOwned) ? W.cosOwned.length : 0;
    const tab = COS_TAB;
    const isEm = tab === 'em';
    const kindName = (COS_EQUIP_TABS.find((x) => x.k === tab) || {}).name || '배경';
    const list = isEm ? [] : cosEquipList(tab);
    const cells = isEm ? emoteFavGridHTML() : list.map((it) => `<div class="cos-cell">${cosEquipCellHTML(tab, it, cur, info)}${cosQuickChipHTML(tab, it, cur)}</div>`).join('');
    const equippedId = isEm ? '' : cur[tab];
    const canUnequip = !isEm && tab !== 'av' && !!equippedId && equippedId !== COS_DEFAULT[tab];
    const emoteN = myEmotes().length;
    const emFavN = favEmotes().length;

    body.innerHTML = `
      <div class="cos-tabs equip" id="cosTabs">
        ${COS_EQUIP_TABS.map((t) => {
          const nn = newCosOfKind(t.k).length;
          return `<button type="button" data-costab="${t.k}" class="${COS_TAB === t.k ? 'on' : ''}${nn ? ' has-new' : ''}">${t.ic} ${t.name}${nn ? `<em class="cos-tab-new">${nn}</em>` : ''}</button>`;
        }).join('')}
      </div>
      <div class="cos-hero bd-surface ${cur.bd === 'b0' ? '' : 'bd-' + cur.bd}">
        <span class="rk-av ${info.frameCls}">${info.emoji}</span>
        <span class="cos-hero-txt">
          <b><span class="${info.plateCls}">${escapeHTML(W.nick || '—')}</span>${adminBadgeHTML(adminActive())}</b>
          <i class="${cur.ti ? 'ti-' + cur.ti : ''}">${info.title ? escapeHTML(info.title) : '칭호 없음'}</i>
          <span class="dim">배경 · ${escapeHTML(info.bdName)}</span>
          <span class="dim">🃏 카드 스킨 · ${escapeHTML((CARD_SKINS.find((x) => x.id === cur.cs) || CARD_SKINS[0]).name)}</span>
          <span class="dim">🎴 게임 판 · ${escapeHTML((TABLE_SKINS.find((x) => x.id === cur.tb) || TABLE_SKINS[0]).name)}</span>
          <span class="dim">랭킹표 · 좌석 · 남의 통계에 이 모습으로 보입니다</span>
        </span>
      </div>
      <div class="cos-wallet">
        <span>손에 든 쩐 <b>${fmt(hand)}</b></span>
        <span>통장 <b>${fmt(bank)}</b></span>
        <span class="cw-gem">💎 보석 <b data-gemval>${fmt(gemsVal())}</b></span>
        <span class="cw-owned">산 꾸미기 <b>${ownedN}</b>개</span>
      </div>
      <div class="cos-sec" id="cosSecEquip">
        <h3>${isEm ? '😀' : ((COS_EQUIP_TABS.find((x) => x.k === tab) || {}).ic || '')} ${kindName} <span>${isEm ? `${emoteN}종 보유` : `${list.length}종 보유 · 눌러서 미리보기`}</span></h3>
        ${canUnequip ? '<div class="rowbtns narrow"><button class="btn ghost sm" id="cosUnequip" type="button">장착 해제</button></div>' : ''}
        ${isEm
        ? cells
        : (cells ? `<div class="cos-grid ${tab === 'cs' ? 'cs-grid' : tab === 'tb' ? 'tb-grid' : 'bd-grid'}">${cells}</div>` : '<p class="cos-hint">아직 이 종류로 가진 것이 없습니다 — 🛒 상점에서 사거나 업적을 깨면 열립니다.</p>')}
        <p class="cos-hint">${isEm
          ? '⭐ 는 게임 중 이모티콘 팔레트와 <b>같은 저장값</b>입니다 — 여기서 담으면 게임에서도 바로 ⭐ 탭 맨 앞에 뜨고, 24개까지 담깁니다.'
          : tab === 'cs'
          ? '🃏 카드 스킨은 게임 테이블에서 <b>내 카드 앞·뒷면에만</b> 적용됩니다. 온라인 대전에서는 상대 화면에서도 <b>내 자리 카드만</b> 이 스킨으로 보입니다.'
          : tab === 'tb'
            ? '🎴 게임 판은 카드가 놓이는 <b>중앙 테이블 펠트</b>입니다 — 고른 판이 AI·보스·온라인 모든 게임 화면에 바로 깔립니다. 카드 스킨(tb1~4)과 같은 결로 맞추면 한 세트처럼 보입니다.'
            : '🔒 업적·챕터 보상으로 열리는 장식도 여기에 함께 나옵니다. 안 산 유료 상품은 <b>🛒 상점</b>에 있습니다.'}</p>
      </div>
      <div class="cos-sec">
        <h3>😀 내 이모티콘 <span>게임 중 😀 버튼에서 사용</span>${newCosOfKind('em').length ? `<em class="cos-tab-new inline">새 임티 ${newCosOfKind('em').length}</em>` : ''}</h3>
        <p class="cos-hint">지금 쓸 수 있는 이모티콘 <b>${emoteN}</b>종(기본 포함) · ⭐ 즐겨찾기 <b>${emFavN}</b>개 · 더 사려면 <b>🛒 상점 › 이모티콘</b>.</p>
        <div class="rowbtns narrow"><button class="btn ghost sm" id="cosToEmFav" type="button">⭐ 이모티콘 즐겨찾기 설정</button></div>
      </div>
      <div class="rowbtns">
        <button class="btn primary" id="cosToShop" type="button">🛒 상점에서 더 사기</button>
      </div>
      <div class="rowbtns">
        <button class="btn ghost" id="cosToAch" type="button">업적 보기</button>
        <button class="btn ghost" data-close="modalCos" type="button">완료</button>
      </div>`;

    body.querySelectorAll('[data-costab]').forEach((b) => {
      b.onclick = () => setCosTab(b.dataset.costab);
    });
    /* v2.22.0 — 꾸미기 › 😀 이모티콘 ⭐ 토글 (게임 팔레트와 같은 저장값) */
    body.querySelectorAll('[data-favem]').forEach((b) => {
      b.onclick = () => {
        const r = toggleFavEmote(b.dataset.favem);
        if (r.err) { toast(r.err, true); return; }
        renderCos();
        try { renderHomeCos(); } catch (e) { /* ignore */ }
      };
    });
    const emGo = $('#cosToEmFav');
    if (emGo) emGo.onclick = () => setCosTab('em');
    body.querySelectorAll('[data-cos]').forEach((b) => {
      b.onclick = () => {
        const kind = b.dataset.cos;
        const id = b.dataset.id;
        const it = cosItemOf(kind, id);
        if (!it) return;
        if (!cosUnlocked(it)) { toast('아직 열리지 않은 장식입니다 — 상점에서 사거나 업적을 깨 주세요', true); return; }
        /* v2.25.0 — 카드를 누르면 상세보기(크게 미리보기) */
        openCosView(kind, id, 'cos');
      };
    });
    /* v2.25.0 — 카드 아래 「⚡ 바로 장착」 칩 — 예전처럼 한 번에 장착 */
    body.querySelectorAll('[data-quick]').forEach((b) => {
      b.onclick = (ev) => {
        ev.stopPropagation();
        const [kind, id] = String(b.dataset.quick || '').split(':');
        const it = cosItemOf(kind, id);
        if (!it) return;
        if (!cosUnlocked(it)) { toast('아직 열리지 않은 장식입니다 — 상점에서 사거나 업적을 깨 주세요', true); return; }
        clearNewCos(it.id);
        equipCos(kind, id);
      };
    });
    const un = $('#cosUnequip');
    if (un) un.onclick = () => { equipCos(tab, COS_DEFAULT[tab]); toast('장착을 해제했습니다'); };
    const toShop = $('#cosToShop');
    if (toShop) toShop.onclick = () => { closeModal('modalCos'); openShop(); };
    const toAch = $('#cosToAch');
    if (toAch) toAch.onclick = () => { closeModal('modalCos'); openAch(); };
    body.scrollTop = keepScroll;
  }

  /* ---------------- 🛒 상점 ---------------- */
  /** 구매 확인 줄 — 쩐(손→통장) 또는 💎 보석 */
  function shopBuyConfirmHTML() {
    const buyIt = COS_BUY ? cosItemOf(COS_BUY.kind, COS_BUY.id) : null;
    if (!buyIt || !shopSells(buyIt) || cosOwned(buyIt.id) || !buyable(buyIt)) return '';
    const hand = Math.max(0, Math.round(Number(W.chips) || 0));
    const bank = bankVal();
    const gemP = shopGemPriceOf(buyIt);
    if (gemP > 0) {
      const gems = gemsVal();
      const enough = gems >= gemP;
      return `
        <div class="cos-buy gem" id="cosBuy" role="dialog" aria-label="구매 확인">
          <span class="cb-ico">💎</span>
          <span class="cb-tx">
            <b>${escapeHTML(buyIt.name || buyIt.text || '')} <em>${COS_KIND_LABEL[COS_BUY.kind] || ''}</em></b>
            <span>💎 ${fmt(gemP)} 보석 · 영구 소장${COS_BUY.kind === 'em' ? ' · 게임 중 내 자리 위에 뜸' : ' · 구매하면 바로 장착됩니다'}</span>
            <span class="cb-mix">${enough ? `보유 💎${fmt(gems)} → 결제 후 💎${fmt(gems - gemP)}` : `보석이 모자랍니다 · 💎${gemP - gems}개 부족 (보유 💎${fmt(gems)})`}</span>
          </span>
          <span class="cb-btns">
            <button class="btn primary sm" type="button" data-cosbuy="ok" ${enough ? '' : 'disabled'}>구매</button>
            <button class="btn ghost sm" type="button" data-cosbuy="no">취소</button>
          </span>
        </div>
      `;
    }
    const price = shopPriceOf(buyIt);
    const list = listPriceOf(buyIt);
    const off = shopOffOf(buyIt);
    const fromHand = Math.min(hand, price);
    const fromBank = Math.max(0, price - fromHand);
    const enough = hand + bank >= price;
    const nm = buyIt.name || buyIt.text || '';
    return `
      <div class="cos-buy" id="cosBuy" role="dialog" aria-label="구매 확인">
        <span class="cb-ico">🪙</span>
        <span class="cb-tx">
          <b>${escapeHTML(nm)} <em>${COS_KIND_LABEL[COS_BUY.kind] || ''}</em>${off ? ` <i class="cos-off">${off}% OFF</i>` : ''}</b>
          <span>${off ? `<s>${fmt(list)}쩐</s> → ` : ''}${fmt(price)}쩐 · 영구 소장${COS_BUY.kind === 'em' ? ' · 게임 중 내 자리 위에 뜸' : ' · 구매하면 바로 장착됩니다'}</span>
          <span class="cb-mix">${enough
            ? `손 ${fmt(fromHand)}쩐${fromBank > 0 ? ` + 통장 ${fmt(fromBank)}쩐` : ''} 로 결제`
            : `쩐이 모자랍니다 · ${fmt(price - hand - bank)}쩐 부족 (손 ${fmt(hand)} + 통장 ${fmt(bank)})`}</span>
        </span>
        <span class="cb-btns">
          <button class="btn primary sm" type="button" data-cosbuy="ok" ${enough ? '' : 'disabled'}>구매</button>
          <button class="btn ghost sm" type="button" data-cosbuy="no">취소</button>
        </span>
      </div>`;
  }
  /** 되팔기 확인 줄 */
  function shopSellConfirmHTML() {
    const it = SHOP_SELL ? cosItemOf(SHOP_SELL.kind, SHOP_SELL.id) : null;
    if (!it || !sellableItem(it)) return '';
    const v = sellValueOf(it);
    const cur = cosOf();
    const on = SHOP_SELL.kind !== 'em' && cur[SHOP_SELL.kind] === it.id;
    return `
      <div class="cos-buy sell" id="cosSell" role="dialog" aria-label="되팔기 확인">
        <span class="cb-ico">♻️</span>
        <span class="cb-tx">
          <b>${escapeHTML(it.name || it.text || '')} <em>되팔기</em></b>
          <span>${v.gems ? `💎 ${fmt(v.gems)} 보석으로 환급` : `${fmt(v.chips)}쩐 환급`} · 기준가의 50%</span>
          <span class="cb-mix">${on ? '지금 장착 중 — 되팔면 자동으로 기본으로 돌아갑니다' : '되판 뒤에는 다시 사야 합니다'}</span>
        </span>
        <span class="cb-btns">
          <button class="btn danger sm" type="button" data-cossell="ok">되팔기</button>
          <button class="btn ghost sm" type="button" data-cossell="no">취소</button>
        </span>
      </div>`;
  }
  /** 상점 카드 — 살 수 있는 것(구매) / 이미 산 것(되팔기) */
  function shopCellHTML(kind, it, inner) {
    const owned = cosOwned(it.id);
    const on = kind !== 'em' && cosOf()[kind] === it.id;
    if (owned) {
      const sellable = sellableItem(it);
      const v = sellValueOf(it);
      return `<div class="cos-cell">
        <div class="cos-item${kind === 'cs' ? ' cs-item cs-rar-' + cardSkinGradeOf(it) : kind === 'tb' ? ' tb-item tb-rar-' + tableSkinGradeOf(it) : ''} shop owned${on ? ' on' : ''}${xmasItem(it) ? ' xmas-item' : ''}">
          ${inner}
          ${xmasBadgeHTML(it)}
          <span class="cos-nm">${escapeHTML(it.name || it.text || '')}</span>
          <span class="cos-price mine">${on ? '장착 중' : '보유'}</span>
        </div>
        ${sellable ? `<button class="sellchip" type="button" data-sell="${kind}:${it.id}">♻️ 되팔기 ${v.gems ? '💎' + fmt(v.gems) : fmtShort(v.chips) + '쩐'}</button>`
          : `<span class="sellchip off">${sellBlockText(it)}</span>`}
      </div>`;
    }
    return `<div class="cos-cell">${shopItemHTML(kind, it, on ? it.id : '', inner, cosInfo(Object.assign({}, cosOf(), { admin: adminActive() })))}${shopQuickChipHTML(kind, it)}</div>`;
  }
  /** v2.25.0 — 상점 카드 아래 「구매」 칩 — 예전처럼 결제 확인줄을 바로 연다 */
  function shopQuickChipHTML(kind, it) {
    if (!it || cosOwned(it.id)) return '';
    if (!shopSells(it) || !buyable(it) || (xmasItem(it) && xmasOver()) || shopLockedNow()) return '';
    const gemP = shopGemPriceOf(it);
    /* 칸이 좁아도 잘리지 않게 — 가격은 카드 안에 이미 있으니 칩은 결제 방식만 */
    const label = gemP ? '💎 구매' : '🪙 구매';
    return `<button class="buyquick" type="button" data-buyquick="${kind}:${it.id}">${label}</button>`;
  }
  function renderShop() {
    const body = $('#shopBody');
    if (!body) return;
    const sub = $('#shopSub');
    if (sub) sub.textContent = `사고팔기 · 되팔면 기준가 50% 환급`;
    const tab = SHOP_TAB;
    const cur = cosOf();
    const info = cosInfo(Object.assign({}, cur, { admin: adminActive() }));
    const hand = Math.max(0, Math.round(Number(W.chips) || 0));
    const bank = bankVal();
    const ownedN = Array.isArray(W.cosOwned) ? W.cosOwned.length : 0;
    const promoBanner = String(SYS.promoMsg || '').trim()
      ? `<div class="cos-promo"><span aria-hidden="true">📣</span><b>${escapeHTML(SYS.promoMsg)}</b></div>` : '';
    const lockNote = shopLockedNow()
      ? `<p class="cos-locknote">🔒 ${escapeHTML(shopLockReason())}</p>` : '';
    const sale = shopOffPct() ? `<em class="cos-sale">전체 ${shopOffPct()}% 할인</em>` : '';
    const adm = adminActive();

    let content = '';
    if (tab === 'deal') {
      content = dealShopHTML();
    } else if (tab === 'em') {
      content = emoteShopHTML();
    } else if (tab === 'gacha') {
      const boxes = visibleGachas().map((b) => {
        const gemPay = Math.max(0, Math.round(Number(b.gems) || 0));
        const priceTxt = gemPay ? `💎 ${fmt(gemPay)}` : `${fmt(gachaPrice(b))}${gachaOffPct() ? ` <s>${fmt(b.price)}</s>` : ''}`;
        const isXmas = !!b.xmas;
        return `<button class="shop-gzcard${ticketCount(b.id) > 0 ? ' has-tk' : ''}${gemPay ? ' chipbox' : ''}${isXmas ? ' xmas' : ''}" type="button" data-gz="${b.id}">
          <span class="gzc-ic">${b.ic || '🎁'}</span>
          <b>${escapeHTML(b.name)}</b>
          <small>${isXmas ? (boxClosedNow(b) ? '⏳ 판매·오픈 종료' : (b.ticketOnly ? '🎟️ 상자권 전용' : `1회 ${priceTxt}`)) : `1회 ${priceTxt}`}</small>
          ${ticketCount(b.id) > 0 ? `<em class="gzc-tk">🎁 무료권 ${ticketCount(b.id)}장</em>` : ''}
        </button>`;
      }).join('');
      const catBoxes = visibleGachas().filter((b) => b.cat);
      /* v2.23.0 — 🎄 연말 카드스킨 상자 — 상자권이 있으면 이 버튼이 맨 위 */
      const xmBox = GACHAS.find((b) => b.id === 'xmasbox');
      const xmTk = xmBox ? ticketCount(xmBox.id) : 0;
      const xmClosed = xmBox ? boxClosedNow(xmBox) : false;
      const xmasBoxSec = xmBox ? `<div class="cos-sec cs-xmas-sec shop-xmas-box${xmClosed ? ' closed' : ''}" id="shopSecXmasBox">
        <h3>🎄 연말 카드스킨 상자 <span>${xmClosed ? '판매·오픈 종료 — 이미 받은 스킨은 계속 사용' : '상자권으로만 열립니다 · 12월 31일 23:59까지'}</span></h3>
        <div class="sxb-row">
          <span class="sxb-ic">🎄</span>
          <span class="sxb-tx"><b>연말 카드스킨 상자</b><i>연말 한정 10종 중 1종 확정 · 일반 55% / 고급 30% / 희귀 12% / 전설 3%</i></span>
          ${xmClosed
          ? '<span class="sxb-tip closed">⏳ 판매 종료</span>'
          : xmTk > 0
            ? `<button class="btn primary sm sxb-go" type="button" data-gzxmasbox="open">🎟️ 무료 상자권으로 열기 (${xmTk}개 보유)</button>`
            : '<button class="btn ghost sm sxb-go" type="button" data-gzxmasbox="go">🎟️ 상자권 받으러 가기</button>'}
        </div>
        <p class="cos-hint">🎟️ 상자권은 🎉 이벤트 탭 「🎄 연말 카드스킨 상자권」에서 계정당 1장 받을 수 있습니다${xmTk > 0 ? ` · 보유 ${xmTk}장` : ''}.</p>
      </div>` : '';
      content = `${xmasBoxSec}<div class="cos-sec" id="shopSecGacha">
        <h3>🎁 상자 뽑기 <span>일반·고급·전설 + 종류별 전용 상자 + 💎 🪙 쩐 상자</span></h3>
        <div class="shop-gzgrid">${boxes}</div>
        <p class="cos-hint">🪙 <b>쩐 상자</b>는 💎 보석으로 사서 3,000쩐~잭팟 쩐을 뽑습니다(잭팟 70만 · 고급 150만) · 1회/5연차.<br>
          🎯 <b>전용 상자</b> — ${catBoxes.filter((b) => !b.secret).map((b) => escapeHTML(b.name)).join(' · ') || '준비 중'}은 그 종류 1종이 확정으로 나옵니다.
          ${catBoxes.some((b) => b.secret) ? '🤫 <b>비밀 임티 전용 상자</b>는 시크릿 코드를 넣은 계정에만 보입니다.' : ''}</p>
        <p class="cos-hint">상자에서만 나오는 꾸미기는 <b>되팔 수 없습니다</b>. 같은 꾸미기를 또 뽑으면 등급에 따라 💎 보석으로 자동 환급됩니다.</p>
        <div class="rowbtns narrow"><button class="btn primary" id="shopToGacha" type="button">🎁 상자 뽑기 열기</button></div>
      </div>`;
    } else {
      const list = (COS_LISTS[tab] || []).filter((it) => it.id && !it.admin && shopSells(it) && !(tab === 'cs' && xmasItem(it)));
      const skinInner = (it) => `${cardSkinPreviewHTML(it.id)}<span class="cs-grade g-${cardSkinGradeOf(it)}">${CARD_SKIN_GRADE[cardSkinGradeOf(it)] || ''}</span>${cardSkinWinNoteHTML(it)}`;
      const cells = list.map((it) => {
        let inner;
        if (tab === 'av') inner = `<span class="cos-av ${it.id === cur.av ? info.frameCls : ''}">${it.e}</span>`;
        else if (tab === 'fr') inner = `<span class="cos-av ${it.id}">${info.emoji}</span>`;
        else if (tab === 'ti') inner = `<span class="cos-av">🏷️</span>`;
        else if (tab === 'nt') inner = `<span class="cos-av nt-prev"><b class="nm-plate nt-${it.id}">닉네임</b></span>`;
        else if (tab === 'cs') inner = skinInner(it);
        else if (tab === 'tb') inner = `${tableSkinPreviewHTML(it.id)}<span class="cs-grade g-${tableSkinGradeOf(it)}">${CARD_SKIN_GRADE[tableSkinGradeOf(it)] || ''}</span>`;
        else inner = `<span class="cos-bd-prev bd-surface ${it.id === 'b0' ? 'b0' : 'bd-' + it.id}"></span>`;
        return shopCellHTML(tab, it, inner);
      }).join('');
      /* v2.23.0 — 🎄 연말 한정 묶음 (카드 스킨 탭 맨 위) */
      const xmasCells = tab === 'cs' ? xmasSkins().map((it) => shopCellHTML('cs', it, skinInner(it))).join('') : '';
      const xmasOwnedN = tab === 'cs' ? xmasSkins().filter((it) => cosOwned(it.id)).length : 0;
      const xmasSec = tab === 'cs' ? `<div class="cos-sec cs-xmas-sec${xmasOver() ? ' closed' : ''}" id="shopSecXmas">
        <h3>🎄 연말 한정!! <span>${xmasOver() ? '판매 종료 — 보유한 스킨은 계속 장착·사용됩니다' : `${XMAS_END_TEXT}까지 · 눈·불빛·종소리, 한 해의 끝을 담은 10종`}</span>${xmasOver() ? '<em class="cos-sale over">판매 종료</em>' : '<em class="cos-sale xmas">한정 10종</em>'}</h3>
        <p class="cos-hint">🎄 <b>일반 3종</b> · <b>고급 3종</b> · <b>희귀 2종</b> · <b>전설 2종</b> — 내 카드 앞·뒷면에만 적용되고, 희귀·전설 4종은 섯다·승리 때 <b>전용 이펙트</b>가 터집니다. <b>보유 ${xmasOwnedN}/10</b></p>
        <div class="cos-grid cs-grid xmas-grid">${xmasCells}</div>
      </div>` : '';
      const kindName = (SHOP_TABS.find((x) => x.k === tab) || {}).name || '';
      content = `${xmasSec}<div class="cos-sec" id="shopSecKind">
        <h3>${(SHOP_TABS.find((x) => x.k === tab) || {}).ic || ''} ${kindName} <span>${tab === 'cs' ? '내 카드 앞·뒷면에만 적용 · 상대 화면에도 내 카드만' : tab === 'tb' ? '내 게임 화면 중앙 판에 바로 적용' : '쩐·💎으로 사고, 안 쓰는 건 되팔기'}</span>${sale}</h3>
        <div class="cos-grid ${tab === 'cs' ? 'cs-grid' : tab === 'tb' ? 'tb-grid' : 'bd-grid'}">${cells}</div>
        <p class="cos-hint">${tab === 'cs'
          ? '🃏 카드 스킨은 게임 테이블에서 <b>내 카드 앞·뒷면에만</b> 적용됩니다 — 상대와 AI 카드는 그대로입니다. 온라인 대전에서는 상대 화면에서도 <b>내 자리 카드만</b> 이 스킨으로 보입니다. 되팔면 기준가의 50%가 돌아옵니다.'
          : tab === 'tb'
            ? '🎴 게임 판은 카드가 놓이는 <b>중앙 테이블 펠트</b>입니다 — 사면 바로 장착되어 AI·보스·온라인 모든 게임 화면에 깔립니다. tb1~4는 카드 스킨과 같은 결이라 깔맞춤이 됩니다. 되팔면 기준가의 50%가 돌아옵니다.'
            : '🎁 상자 한정은 상자에서만 나오고 팔지 않습니다. 되팔면 <b>기준가의 50%</b>가 돌아오고, 장착 중이었다면 자동으로 기본으로 돌아갑니다.'}</p>
      </div>`;
    }

    body.innerHTML = `
      <div class="cos-tabs shop" id="shopTabs">
        ${SHOP_TABS.map((t) => `<button type="button" data-shoptab="${t.k}" class="${SHOP_TAB === t.k ? 'on' : ''}">${t.ic} ${t.name}</button>`).join('')}
      </div>
      ${promoBanner}
      ${lockNote}
      <div class="cos-wallet">
        <span>손에 든 쩐 <b>${fmt(hand)}</b></span>
        <span>통장 <b>${fmt(bank)}</b></span>
        <span class="cw-gem">💎 보석 <b data-gemval>${fmt(gemsVal())}</b></span>
        <span class="cw-owned">산 꾸미기 <b>${ownedN}</b>개</span>
      </div>
      ${shopBuyConfirmHTML()}
      ${shopSellConfirmHTML()}
      ${content}
      <div class="cos-sec adm-sec">
        <h3>관리자 코드 <span>${adm ? '관리자 모드 켜짐' : '비밀코드 인증'}</span></h3>
        <p class="cos-hint">코드를 넣으면 이 계정이 관리자 계정이 되고, 순위표에서 빠집니다. 설정은 계정에 저장되어 새로고침·재로그인에도 유지됩니다.</p>
        ${adm
        ? '<div class="rowbtns narrow"><button class="btn ghost" id="admOff" type="button">관리자 모드 해제</button></div>'
        : `<div class="cp-row">
          <input id="admCodeInput" type="text" maxlength="24" placeholder="관리자 코드" autocomplete="off" spellcheck="false" aria-label="관리자 코드">
          <button class="btn primary" id="admCodeGo" type="button">인증</button>
        </div>
        <p class="cp-msg" id="admCodeMsg" role="status"></p>`}
      </div>
      <div class="rowbtns">
        <button class="btn primary" data-close="modalShop" type="button">완료</button>
      </div>
      <div class="rowbtns">
        <button class="btn ghost" id="shopToCos" type="button">🎨 꾸미기</button>
        <button class="btn ghost" id="shopToAch" type="button">업적 보기</button>
      </div>`;

    body.querySelectorAll('[data-shoptab]').forEach((b) => {
      b.onclick = () => setShopTab(b.dataset.shoptab);
    });
    /* 사기 — 카드를 누르면 상세보기(미리보기)가 열린다. v2.25.0 */
    body.querySelectorAll('[data-cos]').forEach((b) => {
      b.onclick = () => {
        const kind = b.dataset.cos;
        const id = b.dataset.id;
        const it = cosItemOf(kind, id);
        if (!it) return;
        if (it.tier === 'secret' || it.secret) {
          toast(cosOwned(it.id)
            ? '이미 보유한 비밀 임티입니다 — 😀 이모티콘에서 바로 씁니다'
            : '비밀 임티는 🤫 비밀 임티 전용 상자 뽑기 또는 관리자 지급으로만 획득할 수 있습니다', true);
          return;
        }
        openCosView(kind, id, 'shop');
      };
    });
    /* v2.25.0 — 카드 아래 「구매」 칩 — 예전처럼 결제 확인줄을 바로 */
    body.querySelectorAll('[data-buyquick]').forEach((b) => {
      b.onclick = (ev) => {
        ev.stopPropagation();
        const [kind, id] = String(b.dataset.buyquick || '').split(':');
        const it = cosItemOf(kind, id);
        if (!it || cosOwned(it.id)) return;
        if (!shopSells(it) || !buyable(it)) { toast('상자에서만 나오는 꾸미기입니다 — 🎁 상자 뽑기에서 도전해 보세요', true); return; }
        if (shopLockedNow()) { toast(shopLockReason() || '지금은 상점을 이용할 수 없습니다', true); return; }
        COS_BUY = { kind, id: it.id };
        SHOP_SELL = null;
        renderShop();
        const buyEl = $('#cosBuy');
        if (buyEl) { try { buyEl.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { /* ignore */ } }
      };
    });
    /* 되팔기 — 확인 줄을 연다 */
    body.querySelectorAll('[data-sell]').forEach((b) => {
      b.onclick = (ev) => {
        ev.stopPropagation();
        const [kind, id] = String(b.dataset.sell || '').split(':');
        const it = cosItemOf(kind, id);
        if (!it || !sellableItem(it)) { toast('되팔 수 없는 상품입니다', true); return; }
        const same = SHOP_SELL && SHOP_SELL.kind === kind && SHOP_SELL.id === id;
        SHOP_SELL = same ? null : { kind, id };
        COS_BUY = null;
        renderShop();
        const el = $('#cosSell');
        if (el && !same) { try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { /* ignore */ } }
      };
    });
    const buyOk = body.querySelector('[data-cosbuy="ok"]');
    if (buyOk) buyOk.onclick = () => {
      if (!COS_BUY) return;
      const r = buyCos(COS_BUY.kind, COS_BUY.id);
      if (r && r.err) toast(r.err, true);
    };
    const buyNo = body.querySelector('[data-cosbuy="no"]');
    if (buyNo) buyNo.onclick = () => { COS_BUY = null; renderShop(); };
    const sellOk = body.querySelector('[data-cossell="ok"]');
    if (sellOk) sellOk.onclick = () => {
      if (!SHOP_SELL) return;
      const r = sellCos(SHOP_SELL.kind, SHOP_SELL.id);
      if (r && r.err) toast(r.err, true);
    };
    const sellNo = body.querySelector('[data-cossell="no"]');
    if (sellNo) sellNo.onclick = () => { SHOP_SELL = null; renderShop(); };
    const sbox = $('#secretToBox');
    if (sbox) sbox.onclick = () => { closeModal('modalShop'); openGacha(); setTimeout(() => { try { const b = document.querySelector('#gachaBody [data-box="secretbox"]'); const card = b && b.closest('.gzcard'); if (card && card.scrollIntoView) card.scrollIntoView({ block: 'center' }); } catch (e) { /* ignore */ } }, 120); };
    const gz = $('#shopToGacha');
    if (gz) gz.onclick = () => { closeModal('modalShop'); openGacha(); };
    body.querySelectorAll('[data-gz]').forEach((b) => {
      b.onclick = () => { closeModal('modalShop'); openGacha(); };
    });
    /* v2.23.0 — 🎄 연말 상자 — 상자권 있으면 바로 상자 화면에서 열어 준다 */
    body.querySelectorAll('[data-gzxmasbox]').forEach((b) => {
      b.onclick = () => {
        if (b.dataset.gzxmasbox === 'go') { closeModal('modalShop'); openEvent(); return; }
        closeModal('modalShop'); openGacha();
      };
    });
    const toCos = $('#shopToCos');
    if (toCos) toCos.onclick = () => { closeModal('modalShop'); openCos(); };
    const toAch = $('#shopToAch');
    if (toAch) toAch.onclick = () => { closeModal('modalShop'); openAch(); };

    /* 관리자 코드 */
    const go = $('#admCodeGo');
    const cin = $('#admCodeInput');
    const cmsg = $('#admCodeMsg');
    const tryCode = () => {
      const r = adminEnable(cin ? cin.value : '');
      if (r.err) {
        if (cmsg) { cmsg.textContent = r.err; cmsg.className = 'cp-msg bad'; }
        toast(r.err, true);
        return;
      }
      toast('관리자 모드 ON — 홈 메인에 관리자 콘솔이 펼쳐집니다');
      renderShop();
    };
    if (go) go.onclick = tryCode;
    if (cin) cin.addEventListener('keydown', (e) => { if (e.key === 'Enter') tryCode(); });
    const off = $('#admOff');
    if (off) off.onclick = () => { adminDisable(); renderShop(); };
    /* v2.13.0 — 연체 중이면 상점 구매·상자·특가 버튼을 잠근다 */
    if (shopLockedNow()) {
      body.querySelectorAll('button[data-cos], button[data-sell], #shopToGacha, button[data-gz], #cosBuy [data-cosbuy="ok"]').forEach((b) => { b.disabled = true; });
    }
  }
  function openShop() {
    try { syncLoanState(); } catch (e) { /* ignore */ }
    renderShop();
    openModal('modalShop');
  }
  /** 되팔기 — 기준가의 50% 환급, 장착 중이면 기본으로 되돌리고 소장 목록에서 뺀다 */
  function sellCos(kind, id) {
    const it = cosItemOf(kind, id);
    if (!it) return { err: '없는 상품입니다' };
    if (!cosOwned(it.id)) return { err: '보유하지 않은 상품입니다' };
    if (it.tier === 'secret' || it.secret) return { err: '비밀 임티는 되팔 수 없습니다' };
    if (isGrantedItem(it.id)) return { err: '관리자 지급 아이템은 되팔 수 없습니다' };
    if (!sellableItem(it)) return { err: '이 상품은 되팔 수 없습니다' };
    const v = sellValueOf(it);
    if (!Array.isArray(W.cosOwned)) W.cosOwned = [];
    W.cosOwned = W.cosOwned.filter((x) => x !== it.id);
    let unequipped = false;
    if (kind !== 'em') {
      const c = cosOf();
      if (c[kind] === it.id) { c[kind] = COS_DEFAULT[kind]; W.cos = c; unequipped = true; }
    }
    if (v.chips) {
      W.chips = Math.max(0, Math.round((Number(W.chips) || 0) + v.chips));
      /* 환급은 산 돈의 일부를 돌려받는 것 — 오늘 손익이 이득으로 보이지 않게 오늘 지출에서 덜어 낸다 */
      const d = dayBase();
      d.s = Math.max(0, Math.round((Number(d.s) || 0) - v.chips));
    }
    if (v.gems) W.gems = Math.max(0, gemsVal() + v.gems);
    saveWallet();
    /* v2.22.0 — 판 스킨을 팔아 장착이 풀렸으면 게임 판도 기본으로 */
    TB_APPLIED = null;
    try { applyTableSkin(); } catch (e) { /* ignore */ }
    SHOP_SELL = null;
    if (!W.muted) { try { sfx.chips(); } catch (e) { /* ignore */ } }
    toast(`${it.name || it.text} 되팔기 완료 · ${v.gems ? `+💎${fmt(v.gems)}` : `+${fmt(v.chips)}쩐`}${unequipped ? ' · 장착 해제' : ''}`);
    renderShop();
    renderHome();
    if ($('#modalCos') && !$('#modalCos').hidden) renderCos();
    publishLb(true);
    return { ok: true, refundChips: v.chips, refundGems: v.gems, unequipped, chips: W.chips, gems: gemsVal() };
  }
  function achName(id) {
    const a = ACH.find((x) => x.id === id);
    return a ? a.name : '';
  }
  /** 잠긴 장식의 열림 조건 문구 — 업적 이름 또는 챕터 올클리어 */
  function cosLockText(it) {
    if (!it) return '';
    if (it.ch) return `Ch.${it.ch} 올클리어`;
    /* v2.21.0 — 누적 계열 단계로 열리는 장식 */
    if (it.chain) {
      const c = ACH_CHAIN.find((x) => x.id === it.chain);
      if (c) return `누적 ${c.name} ${Math.round(Number(it.st) || 1)}단계`;
    }
    return achName(it.req);
  }

  /* =========================================================
     이모티콘 — 기본(무료) · 사는 임티(쩐) · 비밀 임티(코드)
     ---------------------------------------------------------
     · 기본: 처음부터 누구나
     · 사는 임티: 🛒 상점 「이모티콘」에서 쩐으로 사면 영구 소장(W.cosOwned)
     · 비밀 임티: 쿠폰함에 은밀한 코드(SHA-256 검증)를 넣으면 「🔒 비밀 상점」이 열린다
       — 열리기 전에는 상점·팔레트·개수 어디에도 잠금 표시조차 없다(완전 비노출)
       — 열린 뒤에도 공짜가 아니라 아주 비싼 값에 팔린다(관리자가 가격·할인을 조종)
     ========================================================= */
  const EMOTES = [
    /* ── 기본 (무료 · 6종) ── */
    { id: 'eb1', tier: 'basic', e: '😎', text: '가즈아!', tone: 'gold' },
    { id: 'eb2', tier: 'basic', e: '🤣', text: 'ㅋㅋㅋㅋ', tone: 'mint' },
    { id: 'eb3', tier: 'basic', e: '😰', text: '식은땀', tone: 'blue' },
    { id: 'eb4', tier: 'basic', e: '🔥', text: '풀액셀', tone: 'red' },
    { id: 'eb5', tier: 'basic', e: '👏', text: '인정', tone: 'gold' },
    { id: 'eb6', tier: 'basic', e: '🙏', text: '살려줘', tone: 'violet' },
    /* ── 사는 임티 (🛒 상점 · 쩐) ── */
    { id: 'ep1', tier: 'paid', price: 500000, e: '💎', text: '오늘은 내 판', tone: 'neon' },
    { id: 'ep2', tier: 'paid', price: 800000, e: '👑', text: '황제 등장', tone: 'gold' },
    { id: 'ep3', tier: 'paid', price: 1200000, e: '🌊', text: '밀물 온다', tone: 'blue' },
    { id: 'ep4', tier: 'paid', price: 2000000, e: '⚡', text: '번개 손패', tone: 'violet' },
    { id: 'ep5', tier: 'paid', price: 3500000, e: '🐉', text: '용의 한 수', tone: 'red' },
    { id: 'ep6', tier: 'paid', price: 5000000, e: '🌌', text: '우주 지배', tone: 'cosmic' },
    { id: 'ep7', tier: 'paid', price: 10000000, e: '🎆', text: '전설의 판', tone: 'legend' },
    /* ── 💎 보석으로 사는 임티 (a45) ── */
    { id: 'eg1', tier: 'paid', gem: 100, e: '💎', text: '보석이다!', tone: 'neon' },
    { id: 'eg2', tier: 'paid', gem: 180, e: '🍀', text: '한 방 남았다', tone: 'mint' },
    /* ── 🎁 상자 한정 임티 (a45) — 상자에서만 나온다 ── */
    { id: 'be1', tier: 'paid', box: true, rarity: 'common', e: '🎲', text: '한 번 더', tone: 'gold' },
    { id: 'be2', tier: 'paid', box: true, rarity: 'advanced', e: '💚', text: '초록불', tone: 'mint' },
    { id: 'be3', tier: 'paid', box: true, rarity: 'rare', e: '🔮', text: '대박 예감', tone: 'violet' },
    { id: 'be4', tier: 'paid', box: true, rarity: 'legend', e: '👑', text: '전설 등장', tone: 'legend' },
    /* ── 비밀 임티 19종 (a46 · a47에서 9종 추가)
       · 코드를 넣기 전에는 상점·팔레트·개수 어디에도 흔적이 없다(완전 비노출)
       · 코드로 드러나면 「🔒 비밀 상점」에 아주 비싼 값으로 등장하고, 사야 내가 쓸 수 있다
       · 가격은 관리자 콘솔의 개별 지정가·특가·전체 할인·💎 지정가로 조종한다 */
    { id: 'es1', tier: 'secret', secret: true, img: 'assets/emotes/es1.jpg', e: '🤔', text: '고민되네', tone: 'secret', price: 30000000 },
    { id: 'es2', tier: 'secret', secret: true, img: 'assets/emotes/es2.jpg', e: '🙅', text: '안해', tone: 'secret', price: 35000000 },
    { id: 'es3', tier: 'secret', secret: true, img: 'assets/emotes/es3.jpg', e: '😏', text: '나이쨔', tone: 'secret', price: 40000000 },
    { id: 'es4', tier: 'secret', secret: true, img: 'assets/emotes/es4.jpg', e: '😒', text: '(언짢)', tone: 'secret', price: 45000000 },
    { id: 'es5', tier: 'secret', secret: true, img: 'assets/emotes/es5.jpg', e: '😋', text: '우마이', tone: 'secret', price: 50000000 },
    { id: 'es6', tier: 'secret', secret: true, img: 'assets/emotes/es6.jpg', e: '👌', text: '이거지', tone: 'secret', price: 55000000 },
    { id: 'es7', tier: 'secret', secret: true, img: 'assets/emotes/es7.jpg', e: '😤', text: '(화남)', tone: 'secret', price: 60000000 },
    { id: 'es8', tier: 'secret', secret: true, img: 'assets/emotes/es8.jpg', e: '🥁', text: '(두두등장)', tone: 'secret', price: 70000000 },
    { id: 'es9', tier: 'secret', secret: true, img: 'assets/emotes/es9.jpg', e: '👀', text: '(불구경)', tone: 'secret', price: 85000000 },
    { id: 'es10', tier: 'secret', secret: true, img: 'assets/emotes/es10.jpg', e: '🧠', text: '(기억삭제)', tone: 'secret', price: 100000000 },
    /* a47 — 새로 붙은 비밀 임티 9종 */
    { id: 'es11', tier: 'secret', secret: true, img: 'assets/emotes/es11.jpg', e: '🎲', text: '묻고 더블로 가!', tone: 'secret', price: 120000000 },
    { id: 'es12', tier: 'secret', secret: true, img: 'assets/emotes/es12.jpg', e: '😗', text: '우우~', tone: 'secret', price: 140000000 },
    { id: 'es13', tier: 'secret', secret: true, img: 'assets/emotes/es13.jpg', e: '🤨', text: '(의심)', tone: 'secret', price: 160000000 },
    { id: 'es14', tier: 'secret', secret: true, img: 'assets/emotes/es14.jpg', e: '😳', text: '(동공지진)', tone: 'secret', price: 180000000 },
    { id: 'es15', tier: 'secret', secret: true, img: 'assets/emotes/es15.jpg', e: '🫡', text: '콜', tone: 'secret', price: 200000000 },
    { id: 'es16', tier: 'secret', secret: true, img: 'assets/emotes/es16.jpg', e: '😵', text: '(멘붕)', tone: 'secret', price: 240000000 },
    { id: 'es17', tier: 'secret', secret: true, img: 'assets/emotes/es17.jpg', e: '😬', text: '(표정관리)', tone: 'secret', price: 280000000 },
    { id: 'es18', tier: 'secret', secret: true, img: 'assets/emotes/es18.jpg', e: '🃏', text: '다이', tone: 'secret', price: 320000000 },
    { id: 'es19', tier: 'secret', secret: true, img: 'assets/emotes/es19.jpg', e: '🧐', text: '(쪼는 중)', tone: 'secret', price: 400000000 },
  ];
  const EMOTE_BY_ID = EMOTES.reduce((o, e) => { o[e.id] = e; return o; }, {});
  /* a46 — 예전에 비밀 코드를 넣어 둔 계정은 새로 늘어난 비밀 임티까지 그대로 드러나게 이어 준다 */
  (function migrateSecretEmotes() {
    if (!Array.isArray(W.secretEmotes) || !W.secretEmotes.length) return;
    const fresh = EMOTES.filter((e) => e.tier === 'secret' && W.secretEmotes.indexOf(e.id) < 0);
    if (!fresh.length) return;
    fresh.forEach((e) => W.secretEmotes.push(e.id));
    try { saveWallet(); } catch (e) { /* ignore */ }
  })();
  /* 비밀 코드는 평문으로 두지 않는다 — SHA-256 해시로만 비교한다.
     코드를 바꾸려면 아래 배열의 해시를 새 코드의 SHA-256(대문자·공백/ - _ 제거 후)으로 갈아 넣으면 된다. */
  const SECRET_EMOTE_HASHES = [
    '03dace2b1f644112ad70b9144193cf15055f50a844ede29b49b884f7b9938a9f',
  ];
  const EMOTE_MS = 2800;
  const EMOTE_TIERS = [
    { k: 'basic', ic: '🙂', name: '기본' },
    { k: 'paid', ic: '💎', name: '상점' },
    { k: 'secret', ic: '🕯️', name: '비밀' },
  ];
  let emoteTab = 'basic';

  /* ---- 상점 가격 — 관리자가 콘솔에서 할인·개별 가격·특가를 정한다 ---- */
  function shopCfg() { return SYS.shop || SYS_DEF.shop; }
  const shopOffPct = () => clamp(Math.round(Number(shopCfg().off) || 0), 0, 95);
  const shopLockReason = () => {
    if (loanOverdueNow() && !adminActive()) return '연체 중인 대출을 갚아야 상점을 이용할 수 있습니다';
    if (!!shopCfg().lock && !adminActive()) return '지금은 상점이 잠겨 있습니다 — 운영자 공지를 확인해 주세요';
    return '';
  };
  const shopLockedNow = () => !!shopLockReason();
  /* v2.14.0 — 신용불량·연체(6등급 또는 연체 중)면 이벤트도 함께 잠긴다 */
  const eventLockReason = () => {
    if (adminActive()) return '';
    if (loanOverdueNow()) return '신용불량·연체 상태에서는 이벤트를 이용할 수 없습니다. 대출을 갚아 신용을 회복하세요';
    let g = 0;
    try { g = creditInfo().grade; } catch (e) { g = 0; }
    if (g >= 6) return '신용불량·연체 상태에서는 이벤트를 이용할 수 없습니다. 대출을 갚아 신용을 회복하세요';
    return '';
  };
  const eventLockedNow = () => !!eventLockReason();
  const achBoost = () => clamp(Math.round((Number(SYS.achMult) || 1) * 10) / 10, 1, 5);
  /** 상품의 원가(카탈로그 가격) */
  function listPriceOf(it) { return Math.max(0, Math.round(Number(it && it.price) || 0)); }
  /** 상품의 💎 원가(카탈로그 가격) — 상자 한정 상품은 살 수 없다 */
  function gemPriceOf(it) { return Math.max(0, Math.round(Number(it && it.gem) || 0)); }
  /** 지금 결제되는 보석 가격 — 개별 💎 지정가가 있으면 그것, 없으면 카탈로그 값에 전체 할인 */
  function shopGemPriceOf(it) {
    if (!it) return 0;
    const cfg = shopCfg();
    const ov = cfg.gemPrices ? cfg.gemPrices[it.id] : null;
    const base = ov != null && Number(ov) > 0 ? Math.round(Number(ov)) : gemPriceOf(it);
    if (!base) return 0;
    const off = shopOffPct();
    let p = off > 0 ? Math.max(1, Math.round((base * (100 - off)) / 100)) : base;
    /* a48 — 오늘의 특가는 💎 상품에도 한 번 더 얹힌다 */
    const dOff = dealOffOf(it);
    if (dOff > 0) p = Math.max(1, Math.min(p, Math.round((base * (100 - dOff)) / 100)));
    return p;
  }
  /** 상점에서 살 수 있는 상품인가 — 쩐이나 보석 중 하나라도 값이 있으면 (비밀 임티는 판매하지 않는다) */
  function buyable(it) { return !!it && it.tier !== 'secret' && !it.secret && (listPriceOf(it) > 0 || gemPriceOf(it) > 0 || shopGemPriceOf(it) > 0); }
  /** 지금 실제로 결제되는 가격 — 개별 지정가 → 특가 → 전체 할인 순서 */
  function shopPriceOf(it) {
    const base = listPriceOf(it);
    if (!base) return 0;
    const cfg = shopCfg();
    let p = base;
    const ov = cfg.prices ? cfg.prices[it.id] : null;
    if (ov != null && Number(ov) >= 0) p = Math.max(0, Math.round(Number(ov)));
    const pr = cfg.promo || {};
    if (pr.id && pr.id === it.id && Number(pr.price) > 0) p = Math.max(0, Math.round(Number(pr.price)));
    const off = shopOffPct();
    if (off > 0) p = Math.max(0, Math.round((p * (100 - off)) / 100));
    /* a48 — 오늘의 특가 상품이면 그 할인율까지 반영한다(어느 탭에서 사도 같은 값) */
    const dOff = dealOffOf(it);
    if (dOff > 0) p = Math.max(0, Math.min(p, Math.round((base * (100 - dOff)) / 100)));
    return p;
  }
  /** 원가 대비 얼마나 깎였는가 (%) — 0이면 할인 없음 */
  function shopOffOf(it) {
    const base = listPriceOf(it);
    const p = shopPriceOf(it);
    if (!base || p >= base) return 0;
    return Math.max(1, Math.round((1 - p / base) * 100));
  }

  /* ---- 보유 ---- */
  function secretUnlocked(id) {
    return Array.isArray(W.secretEmotes) && W.secretEmotes.indexOf(id) >= 0;
  }
  function emoteOwned(it) {
    if (!it) return false;
    if (it.tier === 'basic') return true;
    if (it.tier === 'paid') return cosOwned(it.id);
    /* 비밀 임티도 코드로 드러난 뒤 상점에서 사야 내 것이 된다 */
    if (it.tier === 'secret') return secretUnlocked(it.id) && cosOwned(it.id);
    return false;
  }
  /** 내가 지금 쓸 수 있는 이모티콘 — 비밀은 해금 전이면 목록에 존재조차 하지 않는다 */
  function myEmotes() { return EMOTES.filter(emoteOwned); }
  /** 코드로 드러난(상점에 보이는) 비밀 이모티콘 수 — 해금 전에는 0이라 어디에도 흔적이 없다 */
  function secretUnlockedCount() { return EMOTES.filter((e) => e.tier === 'secret' && secretUnlocked(e.id)).length; }
  /** 산 비밀 이모티콘 수 — 팔레트 「비밀」 탭은 하나라도 사야 생긴다 */
  function secretOwnedCount() { return EMOTES.filter((e) => e.tier === 'secret' && emoteOwned(e)).length; }
  /** 팔레트에 보여 줄 탭 — 즐겨찾기가 있으면 ⭐ 탭이 먼저, 비밀을 하나도 안 샀으면 그 탭은 없다 */
  function emoteTabList() {
    const base = EMOTE_TIERS.filter((t) => t.k !== 'secret' || secretOwnedCount() > 0);
    const favN = favEmotes().length;
    return favN ? [{ k: 'fav', ic: '⭐', name: `즐겨찾기 ${favN}` }].concat(base) : base;
  }

  /* a48b — ⭐ 이모티콘 즐겨찾기 — 자주 쓰는 임티를 위에 모아 두고 한 번에 보낸다 */
  function favEmoteIds() { if (!Array.isArray(W.favEmotes)) W.favEmotes = []; return W.favEmotes; }
  function favEmotes() { return favEmoteIds().map((id) => EMOTE_BY_ID[id]).filter((e) => e && emoteOwned(e)); }
  function isFavEmote(id) { return favEmoteIds().indexOf(id) >= 0; }
  function toggleFavEmote(id) {
    const it = EMOTE_BY_ID[id];
    if (!it) return { err: '없는 이모티콘입니다' };
    if (!emoteOwned(it)) return { err: '아직 쓸 수 없는 이모티콘입니다' };
    const list = favEmoteIds();
    const i = list.indexOf(id);
    if (i >= 0) list.splice(i, 1);
    else { list.unshift(id); if (list.length > 24) W.favEmotes = list.slice(0, 24); }
    saveWallet();
    if (!W.muted) { try { sfx.tick(); } catch (e) { /* ignore */ } }
    return { ok: true, on: i < 0, count: favEmotes().length, ids: favEmotes() };
  }

  /** 비밀 코드 검증 — 맞으면 지금까지 안 열린 비밀 이모티콘을 모두 연다 */
  function unlockSecretEmotes(rawCode) {
    const code = normCode(rawCode);
    if (!code) return { err: '코드를 입력해 주세요' };
    let hit = false;
    try { hit = SECRET_EMOTE_HASHES.indexOf(window.AccountKit.sha256HexJS(code)) >= 0; } catch (e) { hit = false; }
    if (!hit) return { err: '코드가 맞지 않습니다' };
    if (!Array.isArray(W.secretEmotes)) W.secretEmotes = [];
    const fresh = EMOTES.filter((e) => e.tier === 'secret' && W.secretEmotes.indexOf(e.id) < 0);
    fresh.forEach((e) => W.secretEmotes.push(e.id));
    if (fresh.length) {
      saveWallet();
      try { sfx.ding(); setTimeout(() => { try { sfx.cheer(); } catch (e) { /* ignore */ } }, 160); } catch (e) { /* ignore */ }
    }
    return { ok: true, fresh: fresh.length, total: secretUnlockedCount() };
  }

  /* ---- 화면 표시 ---- */
  /** 이모티콘 한 칸의 그림 — 이미지가 있으면 이미지, 없으면 이모지 배지 */
  function emoteFaceHTML(it, cls) {
    if (!it) return '';
    const c = cls || '';
    if (it.img) {
      /* 사진 임티는 사진이 주인공 — 칸을 넓히고(photo) 말풍선에서는 바로 띄운다(eager) */
      const lazy = c.indexOf('bub') >= 0 ? 'eager' : 'lazy';
      return `<span class="em-face photo ${c}"><img src="${escapeHTML(it.img)}" alt="" loading="${lazy}" decoding="async" onerror="this.parentNode.classList.add('noimg');this.remove()"><i>${escapeHTML(it.e || '🕯️')}</i></span>`;
    }
    return `<span class="em-face ${c}"><i>${escapeHTML(it.e || '🙏')}</i></span>`;
  }
  /** 이모티콘 전용 레이어 — 표 위에 따로 떠서 카드·칩·닉네임을 가리지 않는다 */
  function emoteLayer() {
    const felt = $('#felt');
    if (!felt) return null;
    let el = $('#emoteLayer');
    if (!el) {
      el = document.createElement('div');
      el.id = 'emoteLayer';
      el.className = 'em-layer';
      felt.appendChild(el);
    }
    return el;
  }
  /** 표 안에서 가리면 안 되는 것들 — 상대 좌석(카드·칩·닉네임·연승배지) · 내 자리 · 판돈
     w(가중치): 1 = 절대 가리면 안 되는 핵심 정보, 0.25 = 잠깐 떠 있는 안내 상자(공간이 없을 때만 양보) */
  function emoteBlockRects(felt) {
    const fr = felt.getBoundingClientRect();
    const out = [];
    const push = (el, pad, weight) => {
      if (!el || el.hidden) return;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      out.push({ l: r.left - fr.left - pad, t: r.top - fr.top - pad, r: r.right - fr.left + pad, b: r.bottom - fr.top + pad, w: weight == null ? 1 : weight });
    };
    document.querySelectorAll('#seats .seat').forEach((s) => push(s, 6, 1));
    push($('#meZone'), 6, 1);
    push($('#potBox'), 8, 1);
    push($('#roundPill'), 4, 0.25);
    push($('#aiHud'), 6, 0.25);
    /* 가운데 뜨는 안내 상자(카드 선택·결과 카드·쪼기)도 되도록 피한다 */
    push($('#choiceBox'), 8, 0.25);
    push($('#resultCard'), 8, 0.25);
    push($('.jjogibox'), 8, 0.25);
    return out;
  }
  function rectOverlap(a, b) {
    const w = Math.min(a.r, b.r) - Math.max(a.l, b.l);
    const h = Math.min(a.b, b.b) - Math.max(a.t, b.t);
    return w > 0 && h > 0 ? w * h : 0;
  }
  /**
   * a211 — 말풍선 자리: 좌석마다 미리 정해 둔 '고정 스팟' 한 곳.
   * 예전에는 보낼 때마다 겹침이 적은 자리를 새로 찾아서, 같은 자리에서 같은 임티를 보내도
   * 말풍선이 매번 다른 곳에 떴다. 이제는 좌석 기준으로 한 번 계산한 자리에만 뜨고,
   * 화면 밖으로 잘리지 않게만 안쪽으로 잘라 낸다(390×844 · 1440 모두).
   *  · 내 자리  — 내 아바타(닉네임 줄) 바로 위 왼쪽
   *  · 상대 좌석 — 그 좌석 바로 위(위가 좁으면 바로 아래), 좌석 가운데에 맞춤
   */
  function emoteFixedSlot(felt, target, w, h) {
    const W0 = felt.clientWidth || felt.offsetWidth || 0;
    const H0 = felt.clientHeight || felt.offsetHeight || 0;
    const pad = 6;
    const halfW = Math.max(1, w / 2);
    const halfH = Math.max(1, h / 2);
    const fitX = (x) => Math.min(Math.max(x, pad + halfW), Math.max(pad + halfW, W0 - pad - halfW));
    const fitY = (y) => Math.min(Math.max(y, pad + halfH), Math.max(pad + halfH, H0 - pad - halfH));
    const tr = target ? target.getBoundingClientRect() : null;
    if (!tr || !tr.width || !tr.height || !W0 || !H0) {
      const cx = W0 / 2 || 0;
      return { x: cx, y: H0 / 2 || 0, ax: cx, ay: 0, tailUp: false };
    }
    const fr = felt.getBoundingClientRect();
    const l = tr.left - fr.left;
    const t = tr.top - fr.top;
    const r = l + tr.width;
    const b = t + tr.height;
    const cx = l + tr.width / 2;
    /* 내 자리 — 아바타 위 왼쪽 고정 */
    if (target && target.id === 'meZone') {
      const ax = l + Math.min(Math.max(22, tr.width * 0.16), 60);
      const bx = l + Math.min(Math.max(50, tr.width * 0.21), 90);
      return { x: fitX(bx), y: fitY(t - 10 - halfH), ax, ay: t, tailUp: false };
    }
    /* 상대 좌석 — 좌석 위/아래 어느 한 곳(위가 넓으면 늘 위).
       아래에 놓을 때는 좌석 바깥쪽으로 붙여서 표 가운데(판돈)를 가리지 않게 한다 — 좌석마다 늘 같은 쪽 */
    const gap = 8;
    const aboveTop = t - gap - h;
    const belowTop = b + gap;
    const roomAbove = aboveTop >= pad;
    const roomBelow = belowTop + h <= H0 - pad;
    const up = roomAbove || !roomBelow;
    let bx = cx;
    if (!up) {
      const mid = W0 / 2;
      /* 좌석 바로 바깥 옆으로 — 좌석 카드도, 가운데 판돈도 가리지 않고 좌석마다 늘 같은 쪽 */
      if (cx <= mid + 12) bx = l - 6 - halfW;
      else bx = r + 6 + halfW;
    }
    return {
      x: fitX(bx),
      y: fitY(up ? aboveTop + halfH : belowTop + halfH),
      ax: cx, ay: up ? t : b, tailUp: !up,
    };
  }
  /** 말풍선 한 개 띄우기 — 좌석마다 정해진 고정 자리에(나·상대 모두), 2.8초 */
  function showEmoteBubble(target, it, mine) {
    if (!it) return;
    const felt = $('#felt');
    const layer = felt ? emoteLayer() : null;
    const host = layer || target;
    if (!host) return;
    /* 자리에 뜬 이전 말풍선은 걸어내고 새로 띄운다 */
    [...host.querySelectorAll(':scope > .em-bubble')].forEach((old) => { if (old.parentNode) old.parentNode.removeChild(old); });
    /* 사진 임티는 크게 뜨는 만큼 조금 더 오래 보여 준다 */
    const life = it.img ? 3600 : EMOTE_MS;
    const el = document.createElement('div');
    el.className = 'em-bubble' + (layer ? ' slot' : '') + (mine ? ' mine' : '') + ' tone-' + (it.tone || 'gold') + (it.tier === 'secret' ? ' secret' : '') + (it.img ? ' photo' : '');
    /* 사진 임티는 사진 안에 문구가 이미 들어 있어 글자를 겹쳐 쓰지 않는다 */
    /* 보낸 사람 이름 — 내가 보낸 것이면 내 닉네임, 남이 보낸 것이면 그 사람 닉네임 */
    const sender = (mine ? (W.nick || '나') : ((target && target.dataset.nick) || '')).toString().slice(0, 10) || '나';
    el.innerHTML = `<span class="em-nm">${escapeHTML(sender)}</span>${emoteFaceHTML(it, 'bub')}${it.img ? '' : `<b>${escapeHTML(it.text || '')}</b>`}`;
    host.appendChild(el);
    if (layer) {
      /* a210 — 자리 계산을 두 번 한다. 말풍선이 표·좌석 배치가 끝나기 전에 뜨면
         엉뚱한 자리에 걸리기 때문에, 한 프레임 뒤에 한 번 더 잡아 준다. */
      const place = () => {
        if (!el.parentNode) return;
        const w = el.offsetWidth || 96;
        const h = el.offsetHeight || 60;
        const slot = emoteFixedSlot(felt, target, w, h);
        el.style.setProperty('--ex', Math.round(slot.x) + 'px');
        el.style.setProperty('--ey', Math.round(slot.y) + 'px');
        /* 꼬리는 보낸 사람 자리 쪽을 가리킨다 */
        const dx = clamp(slot.ax - slot.x, -(w / 2 - 16), w / 2 - 16);
        el.style.setProperty('--emax', Math.round(dx) + 'px');
        el.classList.toggle('tail-up', !!slot.tailUp);
        el.classList.toggle('tail-down', !slot.tailUp);
      };
      place();
      el.__place = place;
      setTimeout(place, 240);
    } else if (felt) {
      /* 옛 방식(레이어가 없을 때) — 위/아래 중 넓은 쪽 */
      const sr = target.getBoundingClientRect();
      const fr = felt.getBoundingClientRect();
      const need = (el.offsetHeight || 90) + 14;
      const above = sr.top - fr.top;
      const belowRoom = fr.bottom - sr.bottom;
      el.classList.toggle('below', above < need && belowRoom > above);
    }
    setTimeout(() => { try { el.classList.add('out'); } catch (e) { /* ignore */ } }, life - 340);
    setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, life + 60);
    return el;
  }
  /** 좌석 찾기 — 내 자리(.mezone) · 상대 좌석(.seat) · 관전자(화면 아래) */
  function emoteTargetOf(sid) {
    const myKeys = [VIEW.myId, Net.SID].filter(Boolean);
    if (sid && myKeys.indexOf(sid) >= 0) {
      const me = $('#meZone');
      if (me && myPlayer()) return me;
    }
    const seats = [...document.querySelectorAll('#seats .seat')];
    const found = seats.find((s) => s.dataset.id === sid) || null;
    if (found) return found;
    /* 관전자는 좌석이 없어 내 표시(관전 배지) 위에 띄운다 */
    if (sid && myKeys.indexOf(sid) >= 0) {
      const sb = $('#specBadge');
      if (sb && !sb.hidden) return sb;
      const mz = $('#meZone');
      if (mz) return mz;
    }
    return null;
  }
  /** 좌석이 없는 사람(관전자)의 이모티콘을 띄울 자리 — 표 아래쪽 가운데 */
  function emoteAnchorFallback() {
    const felt = $('#felt');
    if (!felt) return null;
    let el = $('#specEmoteAnchor');
    if (!el) {
      el = document.createElement('div');
      el.id = 'specEmoteAnchor';
      el.className = 'em-anchor';
      felt.appendChild(el);
    }
    return el;
  }

  /** 내 이모티콘 발송 — 화면에 바로 + 방에서는 모두에게 */
  function sendEmote(id) {
    const it = EMOTE_BY_ID[id];
    if (!it) return { err: '없는 이모티콘입니다' };
    if (!emoteOwned(it)) return { err: it.tier === 'secret' ? '🔒 비밀 임티는 상자 뽑기 또는 관리자 지급으로만 얻을 수 있습니다' : it.tier === 'paid' ? '먼저 🛒 상점 › 이모티콘에서 사야 합니다' : '아직 열리지 않은 이모티콘입니다' };
    const now = Date.now();
    if (now - (sendEmote.last || 0) < 900) return { err: '조금 천천히 보내 주세요' };
    sendEmote.last = now;
    const nick = W.nick || '나';
    const me = emoteTargetOf(Net.SID) || emoteTargetOf(VIEW.myId);
    if (me) me.dataset.nick = nick;
    /* v2.16.0 — 임티 심리전 업적: 이 판에서 보낸 내 이모티콘 횟수 */
    try {
      const myPl = myPlayer();
      if (myPl && myPl.id === VIEW.myId) myPl.emoteN = (Math.max(0, Math.round(Number(myPl.emoteN) || 0))) + 1;
    } catch (e) { /* ignore */ }
    showEmoteBubble(me, it, true);
    if (!W.muted) { try { sfx.emote(it.tier === 'secret'); } catch (e) { /* ignore */ } }
    if (chatInRoom()) {
      Net.sendRoom({ t: 'emote', id: it.id, sid: Net.SID, nick, at: now });
    }
    closeEmotePal();
    return { ok: true, id: it.id };
  }
  /** 방에서 온 이모티콘 — 아는 사람만, 다른 기기에서 두 번 그리지 않게 */
  function acceptEmote(msg) {
    if (!msg || !msg.id) return;
    const it = EMOTE_BY_ID[msg.id];
    if (!it) return;
    const sid = String(msg.sid || '');
    if (!sid) return;
    if (sid === Net.SID) return;
    const known = sid === VIEW.myId
      || ROOM.players.some((p) => p.id === sid) || ROOM.specs.some((s) => s.id === sid);
    if (!known) return;
    const target = emoteTargetOf(sid) || emoteAnchorFallback();
    if (!target) return;
    if (msg.nick) target.dataset.nick = String(msg.nick).slice(0, 10);
    showEmoteBubble(target, it, false);
    if (!W.muted) { try { sfx.emote(it.tier === 'secret'); } catch (e) { /* ignore */ } }
  }

  /* ---- 팔레트 ---- */
  function renderEmotePal() {
    const grid = $('#epGrid');
    if (!grid) return;
    const tabs = emoteTabList();
    if (tabs.every((t) => t.k !== emoteTab)) emoteTab = tabs.some((t) => t.k === 'fav') ? 'fav' : 'basic';
    const tabBox = $('#epTabs');
    if (tabBox) {
      const multi = tabs.length > 1;
      tabBox.hidden = !multi;
      tabBox.innerHTML = multi ? tabs.map((t) => `<button type="button" data-emtab="${t.k}" class="${emoteTab === t.k ? 'on' : ''}">${t.ic} ${t.name}</button>`).join('') : '';
      tabBox.querySelectorAll('[data-emtab]').forEach((b) => { b.onclick = () => { emoteTab = b.dataset.emtab; renderEmotePal(); }; });
    }
    const list = emoteTab === 'fav'
      ? favEmotes()
      : myEmotes().filter((e) => e.tier === emoteTab);
    grid.innerHTML = list.length ? list.map((e) => `<button type="button" class="ep-item${isFavEmote(e.id) ? ' fav' : ''} tone-${e.tone || 'gold'}${e.tier === 'secret' ? ' secret' : ''}" data-emote="${e.id}">
        <span class="ep-fav" data-fav="${e.id}" role="button" tabindex="0" aria-label="${isFavEmote(e.id) ? '즐겨찾기 해제' : '즐겨찾기 추가'}">${isFavEmote(e.id) ? '★' : '☆'}</span>
        ${newCosOfKind('em').indexOf(e.id) >= 0 ? '<em class="cos-new">NEW</em>' : ''}
        ${emoteFaceHTML(e)}
        <b>${escapeHTML(e.text || '')}</b>
      </button>`).join('')
      : (emoteTab === 'fav'
        ? '<p class="ep-empty">아직 즐겨찾기가 없습니다 — 이모티콘 오른쪽 위 ☆ 를 누르면 여기에 모입니다</p>'
        : '<p class="ep-empty">쓸 수 있는 이모티콘이 없습니다</p>');
    /* 별은 즐겨찾기 토글, 칸 본체는 발송 */
    grid.onclick = (ev2) => {
      const star = ev2.target.closest('[data-fav]');
      if (star) {
        ev2.preventDefault();
        ev2.stopPropagation();
        const r = toggleFavEmote(star.dataset.fav);
        if (r.err) toast(r.err, true);
        renderEmotePal();
        return;
      }
      const cell = ev2.target.closest('[data-emote]');
      if (!cell) return;
      const r = sendEmote(cell.dataset.emote);
      if (r.err) toast(r.err, true);
    };
    const foot = $('#epFoot');
    if (foot) {
      const paidN = EMOTES.filter((e) => e.tier === 'paid').length;
      const ownedN = EMOTES.filter((e) => e.tier === 'paid' && cosOwned(e.id)).length;
      foot.innerHTML = `<span class="ep-tip">${emoteTab === 'fav'
        ? `⭐ 즐겨찾기 <b>${favEmotes().length}</b>개 · ☆ 를 누르면 바로 담기고, 여기서 한 번에 보냅니다`
        : emoteTab === 'paid'
        ? `상점 이모티콘 <b>${ownedN}</b>/${paidN} 보유 · <b>🛒 상점 › 이모티콘</b>에서 쩐으로 삽니다`
        : emoteTab === 'secret'
          ? `비밀 사진 임티 <b>${secretOwnedCount()}</b>/${secretUnlockedCount()} 보유 · 상자 뽑기·관리자 지급으로만 얻고 되팔기 불가 · 내 자리 위에 <b>크게</b> 떠서 방 안 모두에게 보입니다`
          : '내 자리 위에 2.8초 떠서 방 안 모두에게 함께 보입니다'}</span>
        <button class="btn ghost xs" type="button" id="epShop">상점</button>`;
      const go = foot.querySelector('#epShop');
      if (go) go.onclick = () => { closeEmotePal(); openShop(); setTimeout(() => setShopTab('em'), 60); };
    }
  }
  function openEmotePal() {
    const box = $('#emotePal');
    if (!box) return;
    /* a48b — 새로 얻은 이모티콘은 팔레트를 열면 본 것으로 친다 */
    try { if (clearNewKind('em')) renderHomeCos(); } catch (e) { /* ignore */ }
    emoteTab = favEmotes().length ? 'fav' : 'basic';
    renderEmotePal();
    box.hidden = false;
    box.classList.add('on');
  }
  function closeEmotePal() {
    const box = $('#emotePal');
    const btn = $('#gEmote');
    if (btn) btn.classList.remove('on');
    if (!box || box.hidden) return;
    box.classList.remove('on');
    box.hidden = true;
  }
  const emotePalOpen = () => { const b = $('#emotePal'); return !!b && !b.hidden; };

  function equipCos(kind, id) {
    const c = cosOf();
    if (kind === 'av') {
      const it = AVATARS.find((a) => a.id === id);
      if (!it || !cosUnlocked(it)) return;
      c.av = id;
    } else if (kind === 'fr') {
      const it = FRAMES.find((a) => a.id === id);
      if (!it || !cosUnlocked(it)) return;
      c.fr = id;
    } else if (kind === 'ti') {
      const it = TITLES.find((a) => a.id === id);
      if (!it || !cosUnlocked(it)) return;
      c.ti = id;
    } else if (kind === 'bd') {
      const it = BACKDROPS.find((a) => a.id === id);
      if (!it || !cosUnlocked(it)) return;
      c.bd = id;
    } else if (kind === 'nt') {
      const it = NAMEPLATES.find((a) => a.id === id);
      if (!it || !cosUnlocked(it)) return;
      c.nt = id;
    } else if (kind === 'cs') {
      /* v2.17.0 — 🃏 카드 스킨 */
      const it = CARD_SKINS.find((a) => a.id === id);
      if (!it || !cosUnlocked(it)) return;
      c.cs = id;
    } else if (kind === 'tb') {
      /* v2.22.0 — 🎴 게임 판 스킨 */
      const it = TABLE_SKINS.find((a) => a.id === id);
      if (!it || !cosUnlocked(it)) return;
      c.tb = id;
    }
    W.cos = c;
    saveWallet();
    if (!W.muted) sfx.tick();
    renderCos();
    renderHome();
    /* 홈 모드 카드 · 게임 테이블 · 쪼기 카드에 바로 반영 */
    try { fillModeCards(); } catch (e) { /* ignore */ }
    /* v2.22.0 — 🎴 게임 판 스킨도 바로 입힌다 */
    TB_APPLIED = null;
    try { applyTableSkin(); } catch (e) { /* ignore */ }
    if (screen === 'scGame' && T) { try { renderGame(); } catch (e) { /* ignore */ } }
    publishLb(true);
    /* 꾸미기 장착 업적은 장착한 순간 바로 알린다 */
    try { announceAchievements(); } catch (e) { /* ignore */ }
  }
  function openCos() {
    renderCos();
    openModal('modalCos');
  }

  /* =========================================================
     a45 — 🎁 3티어 상자 뽑기(가챠) + 💎 보석
     ---------------------------------------------------------
     · 일반(🥉 5만) · 고급(🥈 30만) · 전설(🥇 150만) 세 상자, 1회 / 5연차
     · 쩐이 먼저 나가고 결과가 바로 지갑에 들어간다(결과 카드만 연출)
     · 쩐 차감은 꾸미기 상점과 같은 payCosPrice — 오늘 손익(day.s)으로 빠져
       순위 퍼센트가 왜곡되지 않는다. 보석은 순위에 쓰이지 않는다.
     · 같은 꾸미기가 또 나오면 등급별로 💎 보석 자동 환급
     ========================================================= */
  const GACHAS = [
    {
      id: 'bronze', ic: '🥉', name: '일반 상자', lv: '싼 거', tone: 'bronze', price: 50000,
      head: '소량 보석이 주로 · 낮은 확률로 보석 대박',
      drops: [
        { gems: [1, 5], w: 56, label: '💎 보석 1~5개' },
        { gems: [6, 10], w: 20, label: '💎 보석 6~10개' },
        { gems: [15, 25], w: 3.4, jack: true, rarity: 'rare', label: '💥 보석 대박 15~25개' },
        { item: 'common', w: 13, label: '🎨 일반 꾸미기' },
        { item: 'advanced', w: 6, label: '🎨 고급 꾸미기' },
        { item: 'rare', w: 1.6, label: '🌟 희귀 꾸미기' },
      ],
    },
    {
      id: 'silver', ic: '🥈', name: '고급 상자', lv: '적당한 거', tone: 'silver', price: 300000,
      head: '중간 보석 + 고급~희귀 꾸미기',
      drops: [
        { gems: [8, 20], w: 52, label: '💎 보석 8~20개' },
        { gems: [25, 40], w: 17, label: '💎 보석 25~40개' },
        { gems: [50, 80], w: 2.4, jack: true, rarity: 'rare', label: '💥 보석 대박 50~80개' },
        { item: 'common', w: 10, label: '🎨 일반 꾸미기' },
        { item: 'advanced', w: 12, label: '🎨 고급 꾸미기' },
        { item: 'rare', w: 6, label: '🌟 희귀 꾸미기' },
        { item: 'legend', w: 0.6, label: '👑 전설 꾸미기' },
      ],
    },
    {
      id: 'legend', ic: '🥇', name: '전설 상자', lv: '비싼 거', tone: 'gold', price: 1500000,
      head: '많은 보석 + 희귀·전설·뽑기 한정 꾸미기',
      drops: [
        { gems: [35, 70], w: 46, label: '💎 보석 35~70개' },
        { gems: [80, 120], w: 20, label: '💎 보석 80~120개' },
        { gems: [150, 300], w: 3, jack: true, rarity: 'legend', label: '🌌 초대박 150~300개' },
        { item: 'advanced', w: 13, label: '🎨 고급 꾸미기' },
        { item: 'rare', w: 12, label: '🌟 희귀 꾸미기' },
        { item: 'legend', w: 6, label: '👑 전설 꾸미기' },
      ],
    },
    /* v2.16.0 — 🪙 쩐 상자: 💎 보석으로 사서 쩐을 뽑는다 (1회/5연차)
       v2.16.1 — 너무 혜자라 생태계가 무너진다 → 확률·구간 금액 전면 하향
         · 쩐 상자 기대값 79,650 → 11,855 쩐 (5💎)
         · 고급 쩐 상자 기대값 434,100 → 38,925 쩐 (15💎)
       v2.16.2 — 한 번 더 하향 (일반 구간 비중↑·잭팟 금액↓)
         · 쩐 상자 기대값 11,855 → 4,395 쩐 (5💎)
         · 고급 쩐 상자 기대값 38,925 → 14,240 쩐 (15💎)
       v2.18.0 — 💎 보석 가치 대폭 상향
         · 쩐 상자 5💎 → 25💎 · 고급 쩐 상자 15💎 → 80💎 */
    {
      id: 'chipsmall', ic: '🪙', name: '쩐 상자', lv: '보석으로 사는 쩐 상자', tone: 'gold', gems: 25,
      head: '3,000 ~ 700,000 쩐 잭팟!',
      drops: [
        { chips: [3000, 8000], w: 82, rarity: 'common', label: '🪙 일반 3,000~8,000 쩐' },
        { chips: [15000, 28000], w: 13, rarity: 'advanced', label: '💵 고급 15,000~28,000 쩐' },
        { chips: [40000, 80000], w: 4, rarity: 'rare', label: '💰 희귀 40,000~80,000 쩐' },
        { chips: [150000, 250000], w: 0.9, rarity: 'legend', label: '🌟 초희귀 150,000~250,000 쩐' },
        { chips: [700000, 700000], w: 0.1, jack: true, rarity: 'legend', label: '👑 잭팟 700,000 쩐!' },
      ],
    },
    {
      id: 'chipbig', ic: '💰', name: '고급 쩐 상자', lv: '더 큰 쩐 상자', tone: 'gold', gems: 80,
      head: '10,000 ~ 1,500,000 쩐 잭팟!',
      drops: [
        { chips: [10000, 20000], w: 80, rarity: 'common', label: '🪙 일반 10,000~20,000 쩐' },
        { chips: [30000, 65000], w: 14, rarity: 'advanced', label: '💵 고급 30,000~65,000 쩐' },
        { chips: [90000, 170000], w: 4.9, rarity: 'rare', label: '💰 희귀 90,000~170,000 쩐' },
        { chips: [300000, 500000], w: 1.0, rarity: 'legend', label: '🌟 초희귀 300,000~500,000 쩐' },
        { chips: [1500000, 1500000], w: 0.1, jack: true, rarity: 'legend', label: '👑 잭팟 1,500,000 쩐!' },
      ],
    },
    /* a48b — 카테고리 전용 상자 — 그 종류 1종 확정(등급 추첨) · 중복은 보석 환급 */
    {
      id: 'framebox', ic: '🖼️', name: '테두리 전용 상자', lv: '테두리 확정', tone: 'silver', price: 800000, cat: 'fr',
      head: '🖼️ 테두리 1종 확정 · 등급별 추첨',
      drops: [
        { rarity: 'common', w: 48, label: '⚪ 일반 테두리 1종' },
        { rarity: 'advanced', w: 30, label: '🟢 고급 테두리 1종' },
        { rarity: 'rare', w: 16, label: '🟣 희귀 테두리 1종' },
        { rarity: 'legend', w: 6, label: '🟡 전설 테두리 1종' },
      ],
    },
    {
      id: 'emotebox', ic: '😀', name: '이모티콘 전용 상자', lv: '임티 확정', tone: 'bronze', price: 600000, cat: 'em',
      head: '😀 상점 이모티콘 1종 확정 · 등급별 추첨',
      drops: [
        { rarity: 'common', w: 44, label: '⚪ 일반 이모티콘 1종' },
        { rarity: 'advanced', w: 32, label: '🟢 고급 이모티콘 1종' },
        { rarity: 'rare', w: 18, label: '🟣 희귀 이모티콘 1종' },
        { rarity: 'legend', w: 6, label: '🟡 전설 이모티콘 1종' },
      ],
    },
    {
      id: 'platebox', ic: '🏷️', name: '이름표 전용 상자', lv: '이름표 확정', tone: 'bronze', price: 500000, cat: 'nt',
      head: '🏷️ 이름표 1종 확정 · 등급별 추첨',
      drops: [
        { rarity: 'common', w: 46, label: '⚪ 일반 이름표 1종' },
        { rarity: 'advanced', w: 32, label: '🟢 고급 이름표 1종' },
        { rarity: 'rare', w: 16, label: '🟣 희귀 이름표 1종' },
        { rarity: 'legend', w: 6, label: '🟡 전설 이름표 1종' },
      ],
    },
    {
      id: 'backbox', ic: '🌌', name: '배경 전용 상자', lv: '배경 확정', tone: 'silver', price: 1000000, cat: 'bd',
      head: '🌌 테이블 배경 1종 확정 · 등급별 추첨',
      drops: [
        { rarity: 'common', w: 46, label: '⚪ 일반 배경 1종' },
        { rarity: 'advanced', w: 30, label: '🟢 고급 배경 1종' },
        { rarity: 'rare', w: 18, label: '🟣 희귀 배경 1종' },
        { rarity: 'legend', w: 6, label: '🟡 전설 배경 1종' },
      ],
    },
    /* 🤫 비밀 임티 전용 상자 — 시크릿 코드를 넣은 계정에만 보인다 */
    {
      id: 'secretbox', ic: '🤫', name: '비밀 임티 전용 상자', lv: '비밀 임티 확정', tone: 'gold', price: 30000000, cat: 'em', secret: true,
      head: '🤫 비밀 사진 이모티콘 1종 확정 · 미보유 우선',
      drops: [
        { rarity: 'common', w: 40, label: '⚪ 비밀 임티 1종' },
        { rarity: 'advanced', w: 30, label: '🟢 비밀 임티 1종(상위)' },
        { rarity: 'rare', w: 20, label: '🟣 비밀 임티 1종(희귀)' },
        { rarity: 'legend', w: 10, label: '🟡 비밀 임티 1종(최고가)' },
      ],
    },
    /* ===== v2.23.0 — 🎄 연말 카드스킨 상자 =====
       · 이벤트 탭에서 받는 「🎄 연말 카드스킨 상자권」으로만 연다 (ticketOnly · 판매하지 않는다)
       · 등급 순 확률: 일반 3종 합 55% · 고급 3종 합 30% · 희귀 2종 합 12% · 전설 2종 합 3%
       · 같은 스킨이 또 나오면 기존 상자처럼 보석 환급 · 판매는 12월 31일 23:59(KST)까지 */
    {
      id: 'xmasbox', ic: '🎄', name: '연말 카드스킨 상자', lv: '연말 한정 10종', tone: 'gold', ticketOnly: true, xmas: true, onTip: '📅 12월 31일 23:59까지',
      head: '🎄 연말 카드 스킨 10종 중 1종 · 등급 순 확률',
      drops: [
        { itemId: 'cs12', w: 55 / 3, rarity: 'common', label: '⚪ 일반 · 첫눈 스노우' },
        { itemId: 'cs13', w: 55 / 3, rarity: 'common', label: '⚪ 일반 · 홀리 타탄' },
        { itemId: 'cs14', w: 55 / 3, rarity: 'common', label: '⚪ 일반 · 캔디케인' },
        { itemId: 'cs15', w: 10, rarity: 'advanced', label: '🟢 고급 · 진저브레드' },
        { itemId: 'cs16', w: 10, rarity: 'advanced', label: '🟢 고급 · 노르딕 니트' },
        { itemId: 'cs17', w: 10, rarity: 'advanced', label: '🟢 고급 · 송년 색동' },
        { itemId: 'cs18', w: 6, rarity: 'rare', label: '🟣 희귀 · 샴페인 카운트다운' },
        { itemId: 'cs19', w: 6, rarity: 'rare', label: '🟣 희귀 · 오로라 설원' },
        { itemId: 'cs20', w: 1.5, rarity: 'legend', label: '🟡 전설 · 제야의 종' },
        { itemId: 'cs21', w: 1.5, rarity: 'legend', label: '🟡 전설 · 자정 불꽃놀이' },
      ],
    },
  ];
  /** v2.23.0 — 상자 풀 표시용 — 아이템 id 를 직접 지정한 상자(연말)는 그 목록만 보여 준다 */
  function boxPoolItems(box) {
    if (!box) return [];
    if (Array.isArray(box.drops) && box.drops.some((d) => d.itemId)) {
      return box.drops.filter((d) => d.itemId).map((d) => {
        const it = CARD_SKINS.find((x) => x.id === d.itemId) || {};
        return { kind: 'cs', id: d.itemId, name: it.name || d.itemId, e: '', rarity: d.rarity || it.rarity || 'common' };
      });
    }
    return catPool(box);
  }
  /** 지금 열 수 있는 상자인가 — 연말 상자는 기한이 지나면 닫힌다 */
  function boxClosedNow(box) { return !!(box && box.xmas && xmasOver()); }
  /** 지금 보이는 상자 — 🤫 비밀 상자는 시크릿 코드로 해금한 계정에만 */
  function visibleGachas() {
    const list = GACHAS.filter((b) => !b.secret || secretUnlockedCount() > 0);
    /* v2.23.0 — 🎄 연말 한정 상자를 맨 위에 */
    return list.slice().sort((a, b) => (b.xmas ? 1 : 0) - (a.xmas ? 1 : 0));
  }
  /** 카테고리 상자 풀 — 그 종류의 살 수 있는 꾸미기(챕터·출석·기본·관리자 제외) */
  function catItemRarity(it) {
    if (!it) return 'common';
    if (it.rarity) return it.rarity;
    /* v2.18.0 — 💎 가격 4배 상향에 맞춰 보석 상품의 등급 환산 계수도 10000 → 2500 (기존 등급 유지) */
    const v = Math.max(Number(it.price) || 0, (Number(it.gem) || 0) * 2500);
    if (v >= 10000000) return 'legend';
    if (v >= 3000000) return 'rare';
    if (v >= 500000) return 'advanced';
    return 'common';
  }
  function secretRarityOf(it) {
    const v = Number(it && it.price) || 0;
    if (v >= 300000000) return 'legend';
    if (v >= 200000000) return 'rare';
    if (v >= 100000000) return 'advanced';
    return 'common';
  }
  function catPool(box) {
    if (!box || !box.cat) return BOX_ITEM_POOL;
    const shell = (kind, list, rar) => list
      .filter((it) => it && it.id && !it.admin && !it.ch && !it.attend && !it.free && (it.price || it.gem || it.gacha))
      .map((it) => ({ kind, id: it.id, name: it.name || it.text || it.id, e: it.e || '', rarity: rar ? rar(it) : (it.rarity || catItemRarity(it)) }));
    if (box.id === 'secretbox') return shell('em', EMOTES.filter((e) => e.tier === 'secret'), secretRarityOf);
    if (box.cat === 'fr') return shell('fr', FRAMES);
    if (box.cat === 'nt') return shell('nt', NAMEPLATES);
    if (box.cat === 'bd') return shell('bd', BACKDROPS);
    if (box.cat === 'em') return shell('em', EMOTES.filter((e) => e.tier === 'paid' && !e.secret && !e.box));
    return BOX_ITEM_POOL;
  }
  /** 상자에서 나오는 꾸미기 — 네 종류(테두리·칭호·배경·이모티콘)의 상자 한정 상품 */
  const BOX_ITEM_POOL = (() => {
    const out = [];
    const add = (kind, list) => list.filter((it) => it.gacha).forEach((it) => out.push({
      kind, id: it.id, name: it.name || it.text || it.id, e: it.e || '',
      rarity: it.rarity || 'common',
    }));
    add('fr', FRAMES); add('ti', TITLES); add('bd', BACKDROPS); add('em', EMOTES);
    return out;
  })();
  const KIND_ICON = { fr: '🖼️', ti: '🏷️', bd: '🌌', em: '😀', av: '🙂' };
  const GZ_ORDER = RARITY_ORDER;
  let GZ_ODDS = {};                          /* 확률·구성 보기를 펼친 상자 */
  let GZ = { on: false, timers: [], box: null, rolls: [], best: 'common', done: false, last: null };

  const randInt = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
  const gzReduced = () => { try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } };
  function gzCfg() { return SYS.gacha || SYS_DEF.gacha; }
  const gachaOffPct = () => clamp(Math.round(Number(gzCfg().off) || 0), 0, 95);
  /** 지금 상자 가격 — 관리자 콘솔의 «상자 할인율»이 적용된다 */
  function gachaPrice(box) {
    const base = Math.max(0, Math.round(Number(box && box.price) || 0));
    const off = gachaOffPct();
    return off > 0 ? Math.max(1000, Math.round((base * (100 - off)) / 100)) : base;
  }
  /** 보석 개수로 보는 등급 — 연출 세기와 카드 색 */
  function gemRarityOf(n) {
    const v = Math.max(0, Math.round(Number(n) || 0));
    if (v >= 100) return 'legend';
    if (v >= 25) return 'rare';
    if (v >= 6) return 'advanced';
    return 'common';
  }
  function rarityIdx(r) { return Math.max(0, GZ_ORDER.indexOf(r)); }
  function bestRarityOf(list) {
    return (list || []).reduce((best, r) => (rarityIdx(r.rarity) > rarityIdx(best) ? r.rarity : best), 'common');
  }

  /** 상자 하나 열기 — 확률표대로 결과 하나를 고른다(지갑은 건드리지 않는다) */
  function rollBox(box) {
    const total = box.drops.reduce((s, d) => s + d.w, 0);
    let r = Math.random() * total;
    let pick = box.drops[box.drops.length - 1];
    for (const d of box.drops) { if (r < d.w) { pick = d; break; } r -= d.w; }
    /* v2.23.0 — 🎄 연말 카드스킨 상자: 스킨 id 를 직접 지정한 결과 — 중복이면 보석 환급 */
    if (pick.itemId) {
      const it = CARD_SKINS.find((x) => x.id === pick.itemId);
      if (!it) return { kind: 'gems', gems: 30, gainGems: 0, rarity: 'advanced', jack: false, box: box.id };
      const rar = it.rarity || pick.rarity || 'common';
      const dupC = cosOwned(it.id);
      return {
        kind: 'item',
        item: { kind: 'cs', id: it.id, name: it.name, rarity: rar },
        rarity: rar, dup: dupC,
        refund: dupC ? ((RARITY[rar] || RARITY.common).refund) : 0,
        gainGems: 0, box: box.id,
      };
    }
    /* a48b — 카테고리 전용 상자: 그 등급의 그 종류 꾸미기 1종 확정 */
    if (box.cat) {
      const pool = catPool(box);
      const same = pool.filter((it) => it.rarity === pick.rarity);
      const unownedSame = same.filter((it) => !cosOwned(it.id));
      const unownedAll = pool.filter((it) => !cosOwned(it.id));
      /* 뽑힌 등급에 아직 없는 것이 없으면 → 다른 등급의 미보유 → 그래도 없으면 그 등급 그대로 */
      let list = unownedSame.length ? unownedSame : (unownedAll.length ? unownedAll : same);
      if (!list.length) list = pool;
      if (!list.length) {
        const n = randInt(20, 60);
        return { kind: 'gems', gems: n, gainGems: 0, rarity: 'advanced', jack: false, box: box.id };
      }
      const pickIt = list[Math.floor(Math.random() * list.length)];
      const dupC = cosOwned(pickIt.id);
      return { kind: 'item', item: pickIt, rarity: pickIt.rarity, dup: dupC, refund: dupC ? ((RARITY[pickIt.rarity] || RARITY.common).refund) : 0, gainGems: 0, box: box.id };
    }
    if (pick.gems) {
      const n = randInt(pick.gems[0], pick.gems[1]);
      return { kind: 'gems', gems: n, gainGems: 0, rarity: pick.jack ? (pick.rarity || gemRarityOf(n)) : gemRarityOf(n), jack: !!pick.jack, box: box.id };
    }
    /* v2.16.0 — 🪙 쩐 상자: 쩐 지급 */
    if (pick.chips) {
      const n = randInt(pick.chips[0], pick.chips[1]);
      const rar = pick.rarity || (n >= 100000 ? 'legend' : n >= 30000 ? 'rare' : n >= 10000 ? 'advanced' : 'common');
      return { kind: 'chips', chips: n, gainChips: 0, gainGems: 0, rarity: pick.jack ? (pick.rarity || 'legend') : rar, jack: !!pick.jack, box: box.id };
    }
    const pool = BOX_ITEM_POOL.filter((it) => it.rarity === pick.item);
    const it = pool.length ? pool[Math.floor(Math.random() * pool.length)] : BOX_ITEM_POOL[0];
    const dup = cosOwned(it.id);
    const refund = dup ? ((RARITY[it.rarity] || RARITY.common).refund) : 0;
    return { kind: 'item', item: it, rarity: it.rarity, dup, refund, gainGems: 0, box: box.id };
  }
  /** 결과를 지갑에 반영 — 보석·쩐은 바로, 꾸미기는 cosOwned 에, 중복은 환급 */
  function applyRoll(res) {
    if (res.kind === 'gems') { res.gainGems = payGems(res.gems); return res; }
    /* v2.16.0 — 🪙 쩐 상자: payRewardChips 로 넣어 오늘 기준금·기준 자본도 함께 올린다(순위 왜곡 방지) */
    if (res.kind === 'chips') { res.gainChips = payRewardChips(res.chips); return res; }
    if (res.dup) { res.gainGems = payGems(res.refund); return res; }
    if (!Array.isArray(W.cosOwned)) W.cosOwned = [];
    W.cosOwned.push(res.item.id);
    /* v2.20.0 — 상자에서 나온 비밀 임티도 바로 드러나 쓸 수 있게 */
    if (res.item.secret || res.item.tier === 'secret') {
      if (!Array.isArray(W.secretEmotes)) W.secretEmotes = [];
      if (W.secretEmotes.indexOf(res.item.id) < 0) W.secretEmotes.push(res.item.id);
    }
    try { markNewCos(res.item.id); } catch (e) { /* ignore */ }
    return res;
  }
  /** 뽑기 실행 — 쩐을 내고 결과를 지갑에 넣은 뒤 연출을 띄운다
     a48 — opts.free 면 무료 쿨타임을 쓰고 쩐을 받지 않는다 */
  function runGacha(boxId, count, opts) {
    const box = GACHAS.find((b) => b.id === boxId);
    if (!box) return { err: '없는 상자입니다' };
    if (box.secret && secretUnlockedCount() <= 0) return { err: '없는 상자입니다' };
    /* v2.23.0 — 🎄 연말 카드스킨 상자는 12월 31일 23:59(KST)까지만 열 수 있다 */
    if (boxClosedNow(box)) return { err: `🎄 연말 카드스킨 상자는 ${XMAS_END_TEXT}까지만 열 수 있습니다 — 판매와 상자 오픈이 모두 끝났습니다`, closed: true };
    if (shopLockedNow()) return { err: shopLockReason() || '지금은 상점을 이용할 수 없습니다' };
    /* v2.23.0 — 상자권 전용 상자(연말) — 무료권으로만 1회 */
    if (box.ticketOnly && !(opts && opts.ticket)) return { err: '🎟️ 이 상자는 이벤트에서 받는 「연말 카드스킨 상자권」으로만 열 수 있습니다' };
    const free = !!(opts && opts.free) && !!BOX_FREE[box.id];
    /* a210 — 관리자·이벤트로 받은 무료 뽑기권 — 어떤 상자든 1회 무료 */
    const byTicket = !!(opts && opts.ticket) && ticketCount(box.id) > 0;
    let n = Number(count) === 5 ? 5 : 1;
    let total = 0;
    let pay = { total: 0, fromHand: 0, fromBank: 0 };
    const gemPay = Math.max(0, Math.round(Number(box.gems) || 0));
    let paidGems = 0;
    if (byTicket) {
      const use = useTicket(box.id);
      if (use.err) return use;
      n = 1;
    } else if (box.ticketOnly) {
      return { err: '🎟️ 무료 상자권이 없습니다 — 🎉 이벤트 탭에서 받은 「🎄 연말 카드스킨 상자권」으로만 열 수 있습니다' };
    } else if (free) {
      if (!boxFreeReady(box)) return { err: `아직 무료 시간이 아닙니다 — ${fmtCoolLeft(boxFreeLeft(box))} 후에 무료로 열 수 있습니다` };
      n = 1;
      if (!W.bx || typeof W.bx !== 'object') W.bx = {};
      W.bx[box.id] = Date.now();
    } else if (gemPay > 0) {
      /* v2.16.0 — 💎 보석으로 사는 상자 */
      const gres = payGemsOut(gemPay * n);
      if (gres.err) return gres;
      paidGems = gres.paid;
      total = 0;
    } else {
      const unit = gachaPrice(box);
      total = unit * n;
      pay = payCosPrice(total);
      if (pay.err) return pay;
    }
    const rolls = [];
    for (let i = 0; i < n; i++) rolls.push(applyRoll(rollBox(box)));
    if (!W.gachaAt || typeof W.gachaAt !== 'object') W.gachaAt = {};
    W.gachaAt[box.id] = Date.now();
    saveWallet();
    const gained = rolls.reduce((s, r) => s + (r.gainGems || 0), 0);
    const gotChips = rolls.reduce((s, r) => s + (r.kind === 'chips' ? (r.chips || 0) : 0), 0);
    const items = rolls.filter((r) => r.kind === 'item' && !r.dup).length;
    const best = bestRarityOf(rolls);
    GZ.last = {
      box: box.id, boxName: box.name, count: n, at: Date.now(), best,
      gained, chipsGained: gotChips, paidGems, items, paid: total, free: free || byTicket, ticket: byTicket,
      rolls: rolls.map((r) => ({
        kind: r.kind, rarity: r.rarity, gems: r.gems || 0, gainGems: r.gainGems || 0,
        chips: r.kind === 'chips' ? (r.chips || 0) : 0, gainChips: r.gainChips || 0,
        dup: !!r.dup, refund: r.refund || 0,
        name: r.kind === 'item' ? r.item.name : r.kind === 'chips' ? `쩐 ${fmt(r.chips || 0)}` : `보석 ${r.gems}개`,
        kindOf: r.kind === 'item' ? r.item.kind : '',
      })),
    };
    renderGemBits();
    renderHome();
    if ($('#modalGacha') && !$('#modalGacha').hidden) renderGacha();
    publishLb(true);
    try { tickEconomyAchievements(); } catch (e) { /* ignore */ }
    openGachaFx(box, rolls, { paid: total, fromHand: pay.fromHand, fromBank: pay.fromBank, free: free || byTicket, ticket: byTicket });
    return { ok: true, box: box.id, count: n, paid: total, paidGems, free: free || byTicket, ticket: byTicket, ticketsLeft: ticketCount(box.id), gems: gemsVal(), chips: W.chips, best, rolls: rolls.map((r) => ({ kind: r.kind, rarity: r.rarity, gems: r.gems || 0, gainGems: r.gainGems || 0, chips: r.kind === 'chips' ? (r.chips || 0) : 0, dup: !!r.dup, name: r.kind === 'item' ? r.item.name : r.kind === 'chips' ? `쩐 ${fmt(r.chips || 0)}` : `보석 ${r.gems}개` })) };
  }

  /* ---- 오픈 연출 ---- */
  function gzClearTimers() {
    (GZ.timers || []).forEach((t) => clearTimeout(t));
    GZ.timers = [];
  }
  function gzFx(root, rarity, instant) {
    if (!root) return;
    root.classList.remove('fx-common', 'fx-advanced', 'fx-rare', 'fx-legend', 'flash');
    root.classList.add('fx-' + rarity);
    if (instant) return;
    void root.offsetWidth;
    root.classList.add('flash');
    if (rarity === 'rare' || rarity === 'legend') {
      root.classList.remove('shake');
      void root.offsetWidth;
      root.classList.add('shake');
      GZ.timers.push(setTimeout(() => root.classList.remove('shake'), 620));
    }
  }
  /** 폭죽·파티클 — 등급이 높을수록 더 많이, 더 멀리 */
  function gzBurst(root, rarity) {
    const box = $('#gfxBurst');
    if (!box) return;
    const n = rarity === 'legend' ? 42 : rarity === 'rare' ? 26 : rarity === 'advanced' ? 16 : 9;
    const parts = [];
    for (let i = 0; i < n; i++) {
      const ang = (Math.PI * 2 * i) / n + Math.random() * 0.5;
      const dist = (rarity === 'legend' ? 210 : rarity === 'rare' ? 165 : 110) * (0.55 + Math.random() * 0.6);
      const x = Math.cos(ang) * dist;
      const y = Math.sin(ang) * dist - 40;
      const delay = Math.random() * (rarity === 'legend' ? 0.9 : 0.45);
      const size = 4 + Math.random() * (rarity === 'legend' ? 7 : 4);
      const hue = rarity === 'legend'
        ? Math.floor(Math.random() * 360)
        : rarity === 'rare' ? 265 + Math.random() * 60
          : rarity === 'advanced' ? 150 + Math.random() * 40 : 45 + Math.random() * 15;
      parts.push(`<i style="--x:${x.toFixed(1)}px;--y:${y.toFixed(1)}px;--d:${delay.toFixed(2)}s;--s:${size.toFixed(1)}px;--h:${Math.round(hue)}"></i>`);
    }
    box.innerHTML = parts.join('');
  }
  function gzCardHTML(r, i) {
    const rar = RARITY[r.rarity] || RARITY.common;
    const isGem = r.kind === 'gems';
    const isChips = r.kind === 'chips';
    const nm = isChips ? `쩐 ${fmt(r.chips || 0)}` : isGem ? `보석 ${r.gems}개` : r.item.name;
    const ic = isChips ? '🪙' : isGem ? '💎' : (r.item.e || KIND_ICON[r.item.kind] || '🎁');
    const sub = isChips ? `+${fmt(r.chips || 0)} 쩐` : isGem ? `+${r.gems} 💎` : (r.dup ? `중복 · 💎${r.refund} 환급` : '새 꾸미기 획득!');
    const kindTxt = isGem || isChips ? '' : ({ fr: '테두리', ti: '칭호', bd: '배경', em: '이모티콘' }[r.item.kind] || '꾸미기');
    return `<div class="gfx-card rar-${r.rarity}" style="--i:${i}">
      <span class="gfx-card-rar">${rar.ic} ${rar.name}</span>
      <span class="gfx-card-ic">${ic}</span>
      <span class="gfx-card-nm">${escapeHTML(nm)}</span>
      <span class="gfx-card-sub">${escapeHTML(sub)}</span>
      ${kindTxt ? `<span class="gfx-card-kind">${escapeHTML(kindTxt)}</span>` : ''}
    </div>`;
  }
  /** 결과 카드 공개 — 스킵을 누르면 한 번에 */
  function revealGacha(instant) {
    const root = $('#gachaFx');
    if (!root || !GZ.on || GZ.done) return;
    GZ.done = true;
    gzClearTimers();
    const cards = $('#gfxCards');
    const best = GZ.best;
    const boxEl = $('#gfxBox');
    if (boxEl) boxEl.classList.add('opened');
    root.classList.add('revealed');
    gzFx(root, best, instant);
    gzBurst(root, best);
    if (!W.muted) {
      const s = best === 'legend' ? 'gachaLegend' : best === 'rare' ? 'gachaRare' : best === 'advanced' ? 'gachaAdvanced' : 'gachaCommon';
      try { sfx[s](); } catch (e) { /* ignore */ }
    }
    if (cards) {
      cards.innerHTML = GZ.rolls.map((r, i) => gzCardHTML(r, i)).join('');
      const els = [...cards.children];
      els.forEach((el, i) => {
        if (instant || gzReduced()) { el.classList.add('on'); return; }
        GZ.timers.push(setTimeout(() => el.classList.add('on'), 90 + i * 150));
      });
    }
    const sum = $('#gfxSum');
    if (sum) {
      const gained = GZ.rolls.reduce((s, r) => s + (r.gainGems || 0), 0);
      const gotChips = GZ.rolls.reduce((s, r) => s + (r.kind === 'chips' ? (r.chips || 0) : 0), 0);
      const items = GZ.rolls.filter((r) => r.kind === 'item' && !r.dup).length;
      const bits = [];
      if (gotChips) bits.push(`🪙 +${fmt(gotChips)}쩐`);
      if (gained) bits.push(`💎 +${fmt(gained)}`);
      if (items) bits.push(`꾸미기 ${items}개`);
      sum.innerHTML = `${GZ.box.name} ${GZ.rolls.length > 1 ? GZ.rolls.length + '연차' : '1회'}${GZ.free ? ' · 🎁 무료!' : ''} · ${bits.join(' · ') || '보상 없음'}<em>보유 💎 <b data-gemval>${fmt(gemsVal())}</b></em>`;
      sum.hidden = false;
    }
    const skip = $('#gfxSkip');
    if (skip) skip.hidden = true;
    const tap = $('#gfxTap');
    if (tap) tap.hidden = false;
  }
  function openGachaFx(box, rolls, payInfo) {
    const root = $('#gachaFx');
    if (!root) return;
    gzClearTimers();
    GZ = {
      on: true, timers: [], box, rolls, best: bestRarityOf(rolls), done: false,
      last: GZ.last, free: !!(payInfo && payInfo.free),
    };
    root.hidden = false;
    root.className = 'gfx open gz-' + box.tone + ' fx-common';
    const boxEl = $('#gfxBox');
    if (boxEl) { boxEl.classList.remove('opened'); }
    const cards = $('#gfxCards');
    if (cards) cards.innerHTML = '';
    const sum = $('#gfxSum');
    if (sum) { sum.hidden = true; sum.innerHTML = ''; }
    const tap = $('#gfxTap');
    if (tap) tap.hidden = true;
    const skip = $('#gfxSkip');
    if (skip) skip.hidden = false;
    const burst = $('#gfxBurst');
    if (burst) burst.innerHTML = '';
    if (!W.muted) { try { sfx.gachaOpen(); } catch (e) { /* ignore */ } }
    const wait = gzReduced() ? 90 : 1000;
    GZ.timers.push(setTimeout(() => revealGacha(false), wait));
    return { ok: true, wait, best: GZ.best };
  }
  function closeGachaFx() {
    const root = $('#gachaFx');
    if (!root || !GZ.on) return false;
    gzClearTimers();
    root.hidden = true;
    root.className = 'gfx';
    GZ.on = false;
    renderHome();
    if ($('#modalGacha') && !$('#modalGacha').hidden) renderGacha();
    return true;
  }

  /* ---- 뽑기 화면 ---- */
  function gachaOddsHTML(box) {
    const total = box.drops.reduce((s, d) => s + d.w, 0);
    const rows = box.drops.map((d) => {
      const pct = (d.w / total) * 100;
      /* 18.33% 처럼 소수 둘째 자리까지 — 정수는 그대로 */
      const txt = String(Math.round(pct * 100) / 100);
      return `<li class="${d.jack ? 'jack' : ''}"><span>${d.label}</span><b>${txt}%</b></li>`;
    }).join('');
    /* v2.23.0 — 등급 합계 안내 (연말 상자처럼 등급 순 확률을 쓰는 상자) */
    const gradeSum = RARITY_ORDER.map((r) => {
      const s = box.drops.filter((d) => d.rarity === r).reduce((a, d) => a + d.w, 0);
      if (!s) return '';
      return `<i class="gzo-sum rar-${r}">${RARITY[r].ic} ${RARITY[r].name} ${String(Math.round((s / total) * 10000) / 100)}%</i>`;
    }).join('');
    const hasGrade = box.drops.every((d) => d.rarity) && RARITY_ORDER.filter((r) => box.drops.some((d) => d.rarity === r)).length > 1;
    const srcPool = boxPoolItems(box);
    const pool = RARITY_ORDER.map((r) => {
      const items = srcPool.filter((it) => it.rarity === r);
      if (!items.length) return '';
      return `<p class="gzo-rar rar-${r}"><em>${RARITY[r].ic} ${RARITY[r].name}</em><span>${items.map((it) => escapeHTML(it.name)).join(' · ')}</span><i>중복 💎${RARITY[r].refund}</i></p>`;
    }).join('');
    const hasPool = !!(box.cat || box.drops.some((d) => d.item || d.itemId));
    return `<div class="gzo">
      <ul class="gzo-rows">${rows}</ul>
      ${hasGrade ? `<div class="gzo-sums"><span>등급 합계</span>${gradeSum}</div>` : ''}
      ${hasPool ? `<p class="gzo-head">나오는 꾸미기 <span>같은 것이 또 나오면 보석으로 환급</span></p>${pool}`
        : '<p class="gzo-note">이 상자에서는 꾸미기가 나오지 않고 <b>쩐</b>만 나옵니다. 지급된 쩐은 오늘·전체 순위 기준금에도 함께 반영됩니다.</p>'}
      <p class="gzo-note">${box.ticketOnly ? '확률은 고정입니다. 🎟️ 상자권은 🎉 이벤트 탭에서 계정당 1장 받습니다.' : '확률은 상자마다 고정입니다. 5연차는 같은 확률로 5번 뽑습니다.'}</p>
    </div>`;
  }
  function gachaBoxHTML(box) {
    const gemPay = Math.max(0, Math.round(Number(box.gems) || 0));
    const unit = gemPay || gachaPrice(box);
    const five = unit * 5;
    const off = gemPay ? 0 : gachaOffPct();
    const hand = Math.max(0, Math.round(Number(W.chips) || 0));
    const have = hand + bankVal();
    const myGems = gemsVal();
    const can1 = gemPay ? myGems >= unit : have >= unit;
    const can5 = gemPay ? myGems >= five : have >= five;
    const open = !!GZ_ODDS[box.id];
    const freeLeft = boxFreeLeft(box);
    const freeOn = !gemPay && !!BOX_FREE[box.id] && freeLeft <= 0;
    const freeBlock = (gemPay || !BOX_FREE[box.id]) ? '' : freeOn
      ? `<div class="gz-free on">
          <button class="btn primary sm gz-freebtn" type="button" data-gzfree="${box.id}">🎁 무료 열기!</button>
          <span class="gz-freetxt">${BOX_FREE_LABEL[box.id] || ''} 1회 무료 · 쩐을 받지 않습니다</span>
        </div>`
      : `<div class="gz-free">
          <span class="gz-freetxt" data-freebox="${box.id}">${fmtCoolLeft(freeLeft)} 후 무료</span>
          <span class="gz-freecool">⏳ ${BOX_FREE_LABEL[box.id] || ''} 1회 무료</span>
        </div>`;
    /* a210 — 이벤트·관리자로 받은 무료 뽑기권 — v2.23.0 연말 상자는 이 버튼이 맨 위 */
    const tk = ticketCount(box.id);
    const closed = boxClosedNow(box);
    const ticketBlock = tk > 0 && !closed
      ? `<div class="gz-free on gz-ticket${box.xmas ? ' gz-xmas-tk' : ''}">
          <button class="btn primary sm gz-freebtn" type="button" data-gzticket="${box.id}">${box.xmas ? `🎟️ 무료 상자권으로 열기 (${tk}개 보유)` : '🎁 무료 뽑기권 1회 사용!'}</button>
          <span class="gz-freetxt">${box.xmas ? `🎄 연말 카드스킨 상자 · 보유 ${tk}장 · 쩐을 받지 않고 1회 오픈` : `보유 ${tk}장 · 쩐을 받지 않고 바로 1회 오픈`}</span>
        </div>` : '';
    const ticketOnlyNote = box.ticketOnly
      ? `<div class="gz-tkonly${closed ? ' closed' : ''}">
          <b>${closed ? '⏳ 판매·오픈 종료' : '🎟️ 상자권 전용 상자'}</b>
          <span>${closed ? `연말 한정은 ${XMAS_END_TEXT}까지만 열 수 있습니다 · 이미 받은 스킨은 계속 사용` : '🎉 이벤트 탭에서 받는 「🎄 연말 카드스킨 상자권」으로만 열 수 있습니다 (계정당 1장)'}</span>
        </div>` : '';
    const priceBlock = box.ticketOnly
      ? ''
      : gemPay
      ? `<div class="gz-price gem">
          <b>💎 ${fmt(unit)}</b><span>보석</span>
          <i>5연차 💎 ${fmt(five)}</i>
          <i class="gz-have${can1 ? '' : ' short'}">${can1 ? `보유 💎${fmt(myGems)}` : `보석 부족 · 💎${fmt(unit - myGems)} 더 필요 (보유 💎${fmt(myGems)})`}</i>
        </div>`
      : `<div class="gz-price">
        <b>🪙 ${fmt(unit)}</b><span>쩐</span>
        ${off ? `<s>${fmt(box.price)}</s><em class="cos-off">${off}% OFF</em>` : ''}
        <i>5연차 ${fmt(five)}쩐</i>
      </div>`;
    const btns = box.ticketOnly
      ? ''
      : `<div class="gz-btns">
        <button class="btn primary sm" type="button" data-gz="1" data-box="${box.id}" ${can1 && !closed ? '' : 'disabled'}>1회 뽑기</button>
        <button class="btn ghost sm" type="button" data-gz="5" data-box="${box.id}" ${can5 && !closed ? '' : 'disabled'}>5연차</button>
      </div>`;
    return `<section class="gzcard ${box.tone}${gemPay ? ' gem' : ''}${box.xmas ? ' xmas' : ''}${closed ? ' closed' : ''}">
      <div class="gz-top">
        <span class="gz-ic">${box.ic}</span>
        <span class="gz-nm"><b>${box.name}${box.onTip && !closed ? ` <i class="gz-ontip">${box.onTip}</i>` : ''}</b><i>${box.lv}</i><em>${box.head}</em></span>
      </div>
      ${ticketBlock}
      ${ticketOnlyNote}
      ${closed && !box.ticketOnly ? `<p class="cos-locknote">⏳ ${XMAS_END_TEXT}까지 판매했습니다 — 상자 오픈이 끝났습니다</p>` : ''}
      ${priceBlock}
      ${freeBlock}
      ${btns}
      <div class="gz-btns">
        <button class="btn ghost xs gz-oddsbtn" type="button" data-gzodds="${box.id}" aria-expanded="${open ? 'true' : 'false'}">${open ? '확률 접기' : '확률·구성 보기'}</button>
      </div>
      ${open ? gachaOddsHTML(box) : ''}
    </section>`;
  }
  function gachaLastHTML() {
    const L = GZ.last;
    if (!L) return '';
    const when = new Date(L.at);
    const hhmm = `${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}`;
    return `<div class="gz-last">
      <span class="gzl-head">최근 결과 <i>${escapeHTML(L.boxName)} · ${L.count > 1 ? L.count + '연차' : '1회'} · ${hhmm}</i></span>
      <div class="gzl-cards">${L.rolls.map((r) => `<span class="gzl-card rar-${r.rarity}">${r.kind === 'chips' ? '🪙' : r.kind === 'gems' ? '💎' : '🎁'} ${escapeHTML(r.name)}${r.dup ? ` <i>+💎${r.refund}</i>` : ''}</span>`).join('')}</div>
    </div>`;
  }
  function renderGacha() {
    const body = $('#gachaBody');
    if (!body) return;
    const sub = $('#gzSub');
    if (sub) sub.textContent = `💎 ${fmt(gemsVal())} 보유`;
    const hand = Math.max(0, Math.round(Number(W.chips) || 0));
    body.innerHTML = `
      <div class="gz-wallet">
        <span class="gz-gem">💎 보석 <b data-gemval>${fmt(gemsVal())}</b></span>
        <span>손에 든 쩐 <b>${fmt(hand)}</b></span>
        <span>통장 <b>${fmt(bankVal())}</b></span>
      </div>
      ${shopLockedNow() ? `<p class="cos-locknote">🔒 ${escapeHTML(shopLockReason())}</p>` : ''}
      <p class="gz-lead">상자를 열면 <b>💎 보석</b>과 <b>🎁 상자 한정 꾸미기</b>가 나옵니다. 같은 꾸미기가 또 나오면 등급에 따라 <b>💎 보석으로 환급</b>됩니다.<br>🪙 <b>쩐 상자</b> — 💎 보석으로 사서 <b>쩐</b>을 뽑는 상자! 3,000 쩐부터 <b>잭팟 70만·150만 쩐</b>까지.</p>
      <p class="gz-free-lead">🎁 <b>무료 열기</b> — 일반 상자 3시간 · 고급 상자 하루 · 전설 상자 5일마다 쩐 없이 1회!<br>
        🎄 <b>연말 카드스킨 상자</b> — 🎉 이벤트 탭에서 받은 <b>무료 상자권</b>으로만 열 수 있고, 12월 31일 23:59까지만 엽니다.<br>
        🎯 <b>전용 상자</b> — 테두리 · 이모티콘 · 이름표 · 배경은 그 종류 1종이 확정으로 나옵니다.${ticketCount('secretbox') > 0 ? '<br>🤫 <b>비밀 임티 무료권</b> — 이벤트에서 받은 무료권으로 비밀 임티 상자를 쩐 없이 1회 열 수 있습니다.' : ''}</p>
      ${visibleGachas().map(gachaBoxHTML).join('')}
      ${gachaLastHTML()}
      <p class="cos-hint">상자 값은 손에 든 쩐 → 통장 순서로 빠져나갑니다. 뽑기 지출은 <b>오늘 손익</b>에서 소비로 따로 빼서 순위 퍼센트가 왜곡되지 않습니다. 보석은 🛒 상점에서 씁니다.</p>
      <div class="rowbtns">
        <button class="btn ghost" id="gzToCos" type="button">🛒 상점</button>
        <button class="btn primary" data-close="modalGacha" type="button">닫기</button>
      </div>`;
    body.querySelectorAll('[data-gz]').forEach((b) => {
      b.onclick = () => {
        const r = runGacha(b.dataset.box, Number(b.dataset.gz));
        if (r.err) toast(r.err, true);
      };
    });
    body.querySelectorAll('[data-gzfree]').forEach((b) => {
      b.onclick = () => {
        const r = runGacha(b.dataset.gzfree, 1, { free: true });
        if (r.err) toast(r.err, true);
      };
    });
    body.querySelectorAll('[data-gzticket]').forEach((b) => {
      b.onclick = () => {
        const r = runGacha(b.dataset.gzticket, 1, { ticket: true });
        if (r.err) toast(r.err, true);
      };
    });
    body.querySelectorAll('[data-gzodds]').forEach((b) => {
      b.onclick = () => {
        const id = b.dataset.gzodds;
        GZ_ODDS[id] = !GZ_ODDS[id];
        renderGacha();
      };
    });
    const toCos = $('#gzToCos');
    if (toCos) toCos.onclick = () => { closeModal('modalGacha'); openShop(); setTimeout(() => setShopTab('gacha'), 60); };
    if (shopLockedNow()) {
      body.querySelectorAll('[data-gz], [data-gzfree], [data-gzticket]').forEach((b) => { b.disabled = true; });
    }
  }
  function openGacha() {
    try { syncLoanState(); } catch (e) { /* ignore */ }
    renderGacha();
    openModal('modalGacha');
    if (!W.muted) { try { sfx.tick(); } catch (e) { /* ignore */ } }
  }

  /* =========================================================
     a48 — 📅 7일 출석 · ⚡ 오늘의 특가 · 🎁 무료 상자 쿨타임
     ---------------------------------------------------------
     · 출석은 한국 시간(Asia/Seoul) 날짜 기준 1일 1회 — 7일을 다 채우면 다음 날 1일차로 돌아간다
     · 7일째 보상은 출석 한정 「출석왕 이름표」(이미 있으면 💎 보석으로 대신 준다)
     · 특가는 보유하지 않은 상점 상품 중에서 날짜로 정해지고, 그날은 어디서 사도 특가로 결제된다
     · 무료 상자는 일반 3시간 · 고급 24시간 · 전설 5일마다 1회 — 쩐을 받지 않는다
     ========================================================= */
  /** 한국 시간 오늘 날짜 — 'YYYY-MM-DD' */
  function dayKeyKST() {
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    } catch (e) { return dayKey(); }
  }

  /* ---- 📅 출석 ---- */
  const ATT_DAYS = [
    { chips: 50000, gems: 3 },
    { chips: 70000, gems: 5 },
    { chips: 100000, gems: 7 },
    { chips: 150000, gems: 9 },
    { chips: 220000, gems: 12 },
    { chips: 300000, gems: 15 },
    { chips: 1000000, gems: 60, cos: 'nt-attend' },
  ];
  function attInfo() {
    const a = normAtt(W.att);
    const today = dayKeyKST();
    const claimedToday = a.last === today;
    const nextDay = a.day >= 7 ? 1 : a.day + 1;
    return { day: a.day, last: a.last, cyc: a.cyc, today, claimedToday, nextDay, can: !claimedToday };
  }
  function attClaim() {
    const info = attInfo();
    if (info.claimedToday) return { err: '오늘은 이미 받았습니다 — 내일 다시 출석할 수 있습니다', already: true, day: info.nextDay };
    const d = info.nextDay;
    const rew = ATT_DAYS[clamp(d, 1, ATT_DAYS.length) - 1];
    const a = normAtt(W.att);
    if (a.day >= 7) { a.day = 0; a.cyc = Math.max(1, a.cyc) + 1; }
    const chips = payRewardChips(rew.chips);
    const gems = payGems(rew.gems);
    let cosGiven = '';
    let gemSub = 0;
    if (rew.cos) {
      const it = NAMEPLATES.find((x) => x.id === rew.cos);
      if (it && !cosOwned(it.id)) {
        if (!Array.isArray(W.cosOwned)) W.cosOwned = [];
        W.cosOwned.push(it.id);
        cosGiven = it.name;
        try { markNewCos(it.id); } catch (e) { /* ignore */ }
      } else if (it) {
        gemSub = 50;
        payGems(gemSub);
      }
    }
    a.day = d;
    a.last = info.today;
    W.att = a;
    /* v2.14.0 — 누적 출석·바퀴 완주 기록(업적·신용·성향 태그) */
    W.attendTotal = Math.max(0, Math.round(Number(W.attendTotal) || 0)) + 1;
    if (d === 7) W.attendCycles = Math.max(0, Math.round(Number(W.attendCycles) || 0)) + 1;
    saveWallet();
    if (!W.muted) { try { sfx.chips(); setTimeout(() => { try { sfx.gem(); } catch (e) { /* ignore */ } }, 150); if (d === 7) setTimeout(() => { try { sfx.cheer(); } catch (e) { /* ignore */ } }, 320); } catch (e) { /* ignore */ } }
    toast(`${d}일차 출석 · +${rewardText(chips, gems + gemSub)}${cosGiven ? ` · 🏷️ ${cosGiven} 획득!` : ''}`);
    renderAttend();
    renderHome();
    publishLb(true);
    try { announceAchievements(); } catch (e) { /* ignore */ }
    return { ok: true, day: d, chips, gems: gems + gemSub, cos: cosGiven, att: attInfo() };
  }
  function attendHTML() {
    const info = attInfo();
    const cells = ATT_DAYS.map((r, i) => {
      const d = i + 1;
      const done = info.day >= d;
      const now = !info.claimedToday && d === info.nextDay;
      const cosIt = r.cos ? NAMEPLATES.find((x) => x.id === r.cos) : null;
      const own = cosIt ? cosOwned(cosIt.id) : false;
      return `<div class="att-day${done ? ' done' : ''}${now ? ' now' : ''}${d === 7 ? ' final' : ''}" data-day="${d}">
        <span class="ad-top"><b>${d}일</b>${done ? '<i class="ad-check">✔</i>' : now ? '<i class="ad-now">오늘</i>' : ''}</span>
        <span class="ad-rew"><em>🪙</em>${fmtShort(r.chips)}<i>쩐</i></span>
        <span class="ad-rew gem"><em>💎</em>${r.gems}</span>
        ${cosIt ? `<span class="ad-cos"><b class="${own ? 'nm-plate nt-' + cosIt.id : ''}">${escapeHTML(cosIt.name)}</b><i>${own ? '보유' : '출석 한정'}</i></span>` : ''}
      </div>`;
    }).join('');
    const nextRew = ATT_DAYS[info.nextDay - 1] || ATT_DAYS[0];
    return `
      <div class="att-hero">
        <b>${info.day >= 7 ? '한 바퀴 완주' : info.day <= 0 ? '아직 0일 — 지금 시작!' : `${info.day}일 / 7일`}</b>
        <span>${info.claimedToday ? '오늘 출석 완료 — 내일 다시 오세요' : `${info.nextDay}일차 보상이 준비되었습니다`}</span>
        <div class="att-bar"><i style="width:${Math.round((info.day / 7) * 100)}%"></i></div>
      </div>
      <div class="att-grid">${cells}</div>
      <p class="cos-hint">한국 시간 <b>${info.today}</b> 기준 · 하루에 한 번, 7일을 다 채우면 <b>다음 날 다시 1일차</b>로 돌아갑니다.
        7일째에는 큰 쩐·보석과 함께 <b>출석왕 이름표</b>를 받습니다(이미 있으면 💎 50개로 대신 지급).
        하루를 놓쳐도 진행은 이어집니다.</p>
      <div class="att-claimrow">
        <button class="btn primary big att-claimbtn" type="button" id="attClaimBtn" ${info.claimedToday ? 'disabled' : ''}>${info.claimedToday ? '오늘 출석 완료 · 내일 다시' : `${info.nextDay}일차 출석하기 · +${rewardText(nextRew.chips, nextRew.gems)}`}</button>
      </div>
      <p class="cos-hint">출석 보상 쩐은 오늘·전체 순위 기준금에도 함께 반영되고, 보석은 꾸미기 전용 재화입니다.</p>`;
  }
  function renderAttend() {
    const body = $('#attendBody');
    if (!body) return;
    const sub = $('#attSub');
    const info = attInfo();
    if (sub) sub.textContent = info.claimedToday ? '오늘 완료' : `${info.nextDay}일차 도전`;
    body.innerHTML = attendHTML();
    const b = $('#attClaimBtn');
    if (b) b.onclick = () => { const r = attClaim(); if (r.err) toast(r.err, true); };
  }
  function openAttend() { renderAttend(); openModal('modalAttend'); }
  function renderAttBadge() {
    const dot = $('#attDot');
    const info = attInfo();
    if (dot) dot.hidden = info.claimedToday;
    const btn = $('#btnAttend');
    if (btn) {
      btn.classList.toggle('has-claim', !info.claimedToday);
      btn.title = info.claimedToday ? '오늘 출석 완료 — 내일 다시' : `${info.nextDay}일차 출석 보상이 준비되었습니다`;
    }
  }

  /* ---- ⚡ 오늘의 특가 ---- */
  function hashNum(s) {
    let h = 2166136261;
    const t = String(s || '');
    for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function mulberry(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  /** 특가 후보 — 보유하지 않은 상점 상품(쩐·💎 모두) */
  function dealPool() {
    const out = [];
    ['bd', 'fr', 'ti', 'nt', 'av', 'cs', 'tb'].forEach((k) => {
      (COS_LISTS[k] || []).forEach((it) => {
        if (!it || !it.id || it.admin || it.gacha || it.attend || it.ch) return;
        if (cosOwned(it.id)) return;
        /* v2.23.0 — 🎄 판매 기한이 지난 연말 한정은 특가에도 올리지 않는다 */
        if (xmasItem(it) && xmasOver()) return;
        const chip = listPriceOf(it);
        const gem = gemPriceOf(it);
        if (!chip && !gem) return;
        out.push({ kind: k, id: it.id, name: it.name || it.id, chip, gem });
      });
    });
    EMOTES.filter((e) => e.tier === 'paid' && !e.box && !e.secret).forEach((it) => {
      if (cosOwned(it.id) || it.secret) return;
      const chip = listPriceOf(it);
      const gem = gemPriceOf(it);
      if (!chip && !gem) return;
      out.push({ kind: 'em', id: it.id, name: it.text || it.id, chip, gem });
    });
    return out.sort((a, b) => (a.kind + ':' + a.id).localeCompare(b.kind + ':' + b.id));
  }
  /** 오늘의 특가 3종 — 같은 날에는 새로고침해도 같은 상품·같은 할인율 */
  function buildDeals(key) {
    const pool = dealPool();
    const rnd = mulberry(hashNum('deal:' + key));
    /* 값대별로 하나씩 — 싼 상품·중간·프리미엄이 고루 섞이게 */
    const val = (x) => Math.max(Number(x.chip) || 0, (Number(x.gem) || 0) * 2500);
    const tiers = [
      pool.filter((x) => val(x) <= 300000),
      pool.filter((x) => val(x) > 300000 && val(x) <= 3000000),
      pool.filter((x) => val(x) > 3000000),
    ];
    const items = [];
    const offOne = () => clamp(15 + 5 * Math.floor(rnd() * 9), 15, 55);
    tiers.forEach((t) => {
      if (!t.length || items.length >= 3) return;
      const pick = t[Math.floor(rnd() * t.length)];
      items.push({ kind: pick.kind, id: pick.id, off: offOne() });
    });
    if (items.length < 3) {
      const rest = pool.filter((x) => !items.some((i) => i.kind === x.kind && i.id === x.id));
      while (items.length < 3 && rest.length) {
        const pick = rest.splice(Math.floor(rnd() * rest.length), 1)[0];
        items.push({ kind: pick.kind, id: pick.id, off: offOne() });
      }
    }
    W.deal = { d: key, items };
    return items;
  }
  function todayDeals() {
    const key = dayKeyKST();
    if (!W.deal || W.deal.d !== key || !Array.isArray(W.deal.items) || !W.deal.items.length) {
      buildDeals(key);
      try { saveWallet(); } catch (e) { /* ignore */ }
    }
    return (W.deal.items || []).filter((x) => x && cosItemOf(x.kind, x.id) && !cosOwned(x.id));
  }
  /** 이 상품의 오늘 특가 할인율(%) — 특가가 아니면 0 */
  function dealOffOf(it) {
    if (!it || !it.id) return 0;
    const mine = todayDeals().find((x) => x.id === it.id);
    return mine ? mine.off : 0;
  }
  /** 오늘의 특가 상품 하나 — { kind, id, off, item, price, list, gemNow, gemList } */
  function dealEntry(kind, id, off) {
    const it = cosItemOf(kind, id);
    if (!it) return null;
    const list = listPriceOf(it);
    const gemList = gemPriceOf(it);
    return {
      kind, id, off, item: it, name: it.name || it.text || id, list, gemList,
      price: shopPriceOf(it), gemNow: shopGemPriceOf(it),
    };
  }
  let dealIdx = 0;
  function renderDeal() {
    const btn = $('#homeDeal');
    if (!btn) return;
    const list = todayDeals();
    if (!list.length) { btn.hidden = true; return; }
    dealIdx = dealIdx % list.length;
    const cur = list[dealIdx];
    const e = dealEntry(cur.kind, cur.id, cur.off);
    if (!e) { btn.hidden = true; return; }
    const nameEl = $('#dealName');
    const priceEl = $('#dealPrice');
    const offEl = $('#dealOff');
    const kindTxt = COS_KIND_LABEL[cur.kind] || '꾸미기';
    if (nameEl) nameEl.textContent = `${e.name}`;
    if (offEl) offEl.textContent = `${cur.off}% OFF`;
    if (priceEl) {
      priceEl.innerHTML = e.gemNow > 0
        ? `원가 💎${fmtShort(e.gemList)} → 💎${fmtShort(e.gemNow)} · ${kindTxt}`
        : `원가 ${fmtShort(e.list)}쩐 → ${fmtShort(e.price)}쩐 · ${kindTxt}`;
    }
    btn.hidden = false;
    btn.dataset.deal = `${cur.kind}:${cur.id}`;
  }
  function openShopDeal() {
    SHOP_TAB = 'deal';
    SHOP_SELL = null;
    COS_BUY = null;
    renderShop();
    openModal('modalShop');
    const body = $('#shopBody');
    const el = body ? body.querySelector('#shopSecDeal') : null;
    if (el) { try { el.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (e) { /* ignore */ } }
  }
  /** 상점 「⚡ 특가」 탭 내용 */
  function dealShopHTML() {
    const list = todayDeals();
    if (!list.length) {
      return `<div class="cos-sec" id="shopSecDeal">
        <h3>⚡ 오늘의 특가 <span>${dayKeyKST()}</span></h3>
        <p class="cos-hint">지금은 특가로 풀 상품이 없습니다 — 이미 다 가지고 있거나, 오늘 특가가 준비 중입니다. 내일 다시 확인해 주세요.</p>
      </div>`;
    }
    const cells = list.map((d) => {
      const e = dealEntry(d.kind, d.id, d.off);
      if (!e) return '';
      return shopCellHTML(d.kind, e.item, shopInnerHTML(d.kind, e.item), e);
    }).join('');
    const ends = '오늘 24:00(한국 시간)까지';
    return `<div class="cos-sec deal-sec" id="shopSecDeal">
      <h3>⚡ 오늘의 특가 <span>${dayKeyKST()} · ${ends}</span><em class="cos-sale">최대 55% OFF</em></h3>
      <div class="deal-strip">${list.map((d) => { const dd = dealEntry(d.kind, d.id, d.off); return `<span class="deal-pill">⚡ ${escapeHTML(dd ? dd.name : '')}<b>${d.off}%</b></span>`; }).join('')}</div>
      <div class="cos-grid bd-grid">${cells}</div>
      <p class="cos-hint">특가는 <b>오늘 하루만</b> 이 가격입니다. 상품을 사면 그 특가는 목록에서 빠지고, 다음 상품이 올라옵니다.
        관리자 할인·개별 지정가가 걸려 있으면 <b>더 싼 쪽</b>으로 계산됩니다. 특가는 다른 탭에서 사도 똑같이 적용됩니다.</p>
    </div>`;
  }
  /** 상품 그림 — 상점·특가 카드 공통 */
  function shopInnerHTML(kind, it) {
    const cur = cosOf();
    const info = cosInfo(Object.assign({}, cur, { admin: adminActive() }));
    if (kind === 'av') return `<span class="cos-av ${it.id === cur.av ? info.frameCls : ''}">${it.e}</span>`;
    if (kind === 'fr') return `<span class="cos-av ${it.id}">${info.emoji}</span>`;
    if (kind === 'ti') return `<span class="cos-av">🏷️</span>`;
    if (kind === 'nt') return `<span class="cos-av nt-prev"><b class="nm-plate nt-${it.id}">닉네임</b></span>`;
    if (kind === 'em') return emoteFaceHTML(it, 'shop');
    if (kind === 'cs') return `${cardSkinPreviewHTML(it.id)}<span class="cs-grade g-${cardSkinGradeOf(it)}">${CARD_SKIN_GRADE[cardSkinGradeOf(it)] || ''}</span>${cardSkinWinNoteHTML(it)}`;
    if (kind === 'tb') return `${tableSkinPreviewHTML(it.id)}<span class="cs-grade g-${tableSkinGradeOf(it)}">${CARD_SKIN_GRADE[tableSkinGradeOf(it)] || ''}</span>`;
    return `<span class="cos-bd-prev bd-surface ${it.id === 'b0' ? 'b0' : 'bd-' + it.id}"></span>`;
  }

  /* ---- 🎁 무료 상자 쿨타임 ---- */
  const BOX_FREE = { bronze: 3 * 3600 * 1000, silver: 24 * 3600 * 1000, legend: 5 * 24 * 3600 * 1000 };
  const BOX_FREE_LABEL = { bronze: '3시간마다', silver: '하루마다', legend: '5일마다' };
  function boxIdOf(box) { return typeof box === 'string' ? box : (box && box.id) || ''; }
  function boxFreeAt(box) { return Math.max(0, Math.round(Number((W.bx || {})[boxIdOf(box)]) || 0)); }
  function boxFreeLeft(box) {
    const id = boxIdOf(box);
    const cool = BOX_FREE[id] || 0;
    const at = boxFreeAt(id);
    if (!at) return 0;
    return Math.max(0, at + cool - Date.now());
  }
  function boxFreeReady(box) { return boxFreeLeft(box) <= 0; }
  function fmtCoolLeft(ms) {
    const s = Math.max(0, Math.ceil(ms / 1000));
    const d = Math.floor(s / 86400);
    const h = Math.floor((s % 86400) / 3600);
    const m = Math.floor((s % 3600) / 60);
    if (d > 0) return `${d}일 ${h}시간`;
    if (h > 0) return `${h}시간 ${m}분`;
    return `${Math.max(1, m)}분`;
  }
  function anyFreeBoxReady() { return GACHAS.some((b) => BOX_FREE[b.id] && boxFreeReady(b)); }
  function renderFreeBoxBadges() {
    const ready = anyFreeBoxReady();
    const badge = $('#shopFreeBadge');
    if (badge) badge.hidden = !ready;
    const card = $('#btnShop');
    if (card) card.classList.toggle('has-free', ready);
  }
  /** 1초마다 남은 시간을 다시 적는다 — 0이 되면 버튼이 「무료 열기」로 바뀐다 */
  function tickFreeBoxes() {
    const gachaOpen = !!($('#modalGacha') && !$('#modalGacha').hidden);
    let flipped = false;
    document.querySelectorAll('[data-freebox]').forEach((el) => {
      const id = el.dataset.freebox;
      const left = boxFreeLeft(id);
      if (left <= 0) { flipped = true; return; }
      el.textContent = `${fmtCoolLeft(left)} 후 무료`;
    });
    if (flipped && gachaOpen) { renderGacha(); return; }
    if (flipped) renderFreeBoxBadges();
  }

  /* ---- 홈에 꾸미기·랭킹·실시간·보스·업적 반영 ---- */
  /** 배경 테마를 요소에 입힌다 — b0(기본)이면 클래스를 모두 뗌다 */
  function setBackdrop(el, id) {
    if (!el) return;
    BACKDROPS.forEach((b) => { if (b.id !== 'b0') el.classList.remove('bd-' + b.id); });
    const on = !!id && id !== 'b0';
    el.classList.toggle('bd-surface', on);
    if (on) el.classList.add('bd-' + id);
    el.dataset.bd = id || 'b0';
  }
  function renderHomeCos() {
    const info = cosInfo(Object.assign(cosOf(), { admin: adminActive() }));
    const av = $('#homeAv');
    if (av) { av.className = 'pm-av ' + info.frameCls; av.textContent = info.emoji; }
    const nk = $('#homeNick');
    if (nk) nk.className = info.plateCls || '';
    const ti = $('#homeTitle');
    if (ti) {
      ti.textContent = info.title || '';
      ti.hidden = !info.title;
      /* 프리미엄 칭호는 글자에도 금빛·홀로그램 색을 입힌다 */
      Array.from(ti.classList).filter((c) => c.indexOf('ti-') === 0).forEach((c) => ti.classList.remove(c));
      if (info.ti) ti.classList.add('ti-' + info.ti);
    }
    const bd = $('#homeAdminBadge');
    if (bd) bd.hidden = !adminActive();
    /* a48b — 새로 얻은 꾸미기가 있으면 프로필(꾸미기) 버튼에 빨간 NEW */
    const pn = $('#profileNew');
    if (pn) {
      const n = newCosCount();
      pn.hidden = n <= 0;
      pn.textContent = n > 1 ? `NEW ${n}` : 'NEW';
    }
    const me = $('#btnProfile');
    if (me) me.classList.toggle('is-admin', adminActive());
    /* a43 — 고른 배경을 홈 전체와 프로필 카드에 입힌다 */
    setBackdrop(document.getElementById('scHome'), info.bd);
    setBackdrop(me, info.bd);
  }
  function renderRankBits() {
    renderRankBoard();
    const t = todayProfit();
    const el = $('#homeToday');
    if (el) {
      el.innerHTML = `오늘 <b class="${t.pct > 0 ? 'up' : t.pct < 0 ? 'down' : ''}">${fmtPct(t.pct)}</b>`
        + (t.base ? ` <span class="dim">기준 ${fmt(t.base)}쩐</span>` : '');
    }
  }
  function renderBossCard() {
    const el = $('#homeBossProg');
    if (!el) return;
    const n = bossCleared().length;
    el.innerHTML = n >= BOSS_STAGES.length ? '올클리어 🏆' : `${Math.min(BOSS_STAGES.length, n + 1)}단계 도전 가능`;
    const rc = $('#homeRoomCount');
    if (rc) {
      const alive = (Net.roomList ? Net.roomList() : []).filter((r) => r && r.id !== ROOM.id);
      rc.textContent = String(alive.length);
    }
  }
  function renderAchCard() {
    const el = $('#homeAchPct');
    if (!el) return;
    const p = achProgress();
    el.textContent = (p.total ? Math.round((p.done / p.total) * 100) : 0) + '%';
    /* a43 — 아직 안 받은 업적·챕터 보상을 빨간 숫자 배지로 알린다 */
    const badge = $('#achBadge');
    if (badge) {
      const n = achUnclaimed();
      badge.textContent = n > 99 ? '99+' : String(n);
      badge.hidden = n <= 0;
      badge.setAttribute('aria-label', n > 0 ? `받을 업적 보상 ${n}개` : '받을 업적 보상 없음');
    }
    const achCard = $('#btnAch');
    if (achCard) achCard.classList.toggle('has-claim', achUnclaimed() > 0);
    const f = $('#frCount');
    if (f) f.textContent = frListOf('friends').length ? String(frListOf('friends').length) : '';
    const dot = $('#frDot');
    if (dot) dot.hidden = frListOf('frIn').length <= 0;
  }

  /* ---- 내 패 vs 족보 (전체 족보 스크롤 + 특수패 설명) ---- */
  function specialExplain(h) {
    if (!h || !h.flag) return '';
    if (h.flag === 'ttaengjabi') {
      return `<div class="hp-special">
        <div class="hps-head"><b>특수카드 · 땡잡이</b><span>3월 + 7월</span></div>
        <p><em>이기는 패</em> 상대 패에 <b>1~9땡</b>이 있으면 9땡급으로 올라서 이깁니다.</p>
        <p><em>지는 패</em> <b>장땡·광땡</b>, 그리고 세륙~9끗에는 집니다.</p>
        <p><em>끗 처리</em> 상대에게 땡이 없으면 <b>망통(0끗)</b>으로 처리됩니다.</p>
      </div>`;
    }
    if (h.flag === 'amhaeng') {
      return `<div class="hp-special">
        <div class="hps-head"><b>특수카드 · 암행어사</b><span>4월 + 7월</span></div>
        <p><em>이기는 패</em> 상대에게 <b>13·18광땡</b>이 있으면 18광땡급으로 올라서 이깁니다.</p>
        <p><em>지는 패</em> <b>38광땡</b>과 다른 모든 족보에는 집니다.</p>
        <p><em>끗 처리</em> 조건이 맞지 않으면 <b>1끗</b>으로 처리됩니다.</p>
      </div>`;
    }
    if (h.flag === 'gusa') {
      const meong = h.gusaType === 'meong';
      return `<div class="hp-special">
        <div class="hps-head"><b>특수카드 · ${meong ? '멍텅구리 구사' : '구사'}</b><span>${meong ? '4월 + 9월 · 둘 다 열끗' : '4월 + 9월'}</span></div>
        <p><em>이기는 패</em> 가장 높은 패가 <b>${meong ? '9땡' : '알리'}</b> 이하이면 판을 다시 엎어(재경기) 버립니다.</p>
        <p><em>지는 패</em> 그보다 높은 패(장땡·광땡 등)에는 집니다.</p>
        <p><em>끗 처리</em> 끗으로 계산하면 4+9=13 → <b>3끗</b>입니다. 조건이 맞지 않으면 3끗짜리 패입니다.</p>
      </div>`;
    }
    return '';
  }

  /* 특수카드 설명 — 족보 순위와 별도로 '조건이 맞으면' 판을 뒤집는다 */
  const SPECIAL_INFO = [
    {
      key: 'ttaengjabi', name: '땡잡이', cards: '3월 + 7월',
      beats: '상대에게 1~9땡이 있으면 9땡급으로 올라서 이깁니다',
      loses: '장땡·광땡, 그리고 세륙~9끗에는 집니다',
      plain: '상대에게 땡이 없으면 망통(0끗)으로 처리됩니다',
    },
    {
      key: 'amhaeng', name: '암행어사', cards: '4월 + 7월',
      beats: '상대에게 13광땡·18광땡이 있으면 18광땡급으로 올라서 이깁니다',
      loses: '38광땡과 그 밖의 모든 족보에는 집니다',
      plain: '조건이 맞지 않으면 1끗으로 처리됩니다',
    },
    {
      key: 'gusa', name: '구사', cards: '4월 + 9월',
      beats: '가장 높은 패가 알리 이하면 판돈을 그대로 재경기로 넘깁니다(판 뒤집기)',
      loses: '그보다 높은 패(세륙~장땡·광땡)에는 집니다',
      plain: '끗으로 계산하면 4+9=3끗 · 조건이 맞지 않으면 3끗짜리 패입니다',
    },
    {
      key: 'gusaMeong', name: '멍텅구리 구사', cards: '4월 + 9월 (둘 다 열끗)',
      beats: '가장 높은 패가 9땡 이하면 재경기로 넘깁니다 — 구사보다 강합니다',
      loses: '장땡·광땡에는 집니다',
      plain: '4월·9월이 둘 다 열끗일 때만 멩텅구리로 계산됩니다',
    },
  ];

  function specialMineIdx(h) {
    if (!h || !h.flag) return -1;
    if (h.flag === 'ttaengjabi') return 0;
    if (h.flag === 'amhaeng') return 1;
    if (h.flag === 'gusa') return h.gusaType === 'meong' ? 3 : 2;
    return -1;
  }

  /** 족보 사다리 맨 밑에 붙는 특수카드 구역 */
  function specialSectionHTML(mineIdx) {
    return `<div class="hp-spec" id="hpSpec">
      <div class="hp-spec-head"><b>특수카드</b><span>족보 순위와 별도 · 조건이 맞으면 판을 뒤집습니다</span></div>
      ${SPECIAL_INFO.map((sp, i) => `
        <div class="hp-spec-row${mineIdx === i ? ' mine' : ''}" data-spec="${i}">
          <div class="hs-top">
            <b>${sp.name}</b><span class="hs-cards">${sp.cards}</span>
            ${mineIdx === i ? '<span class="hs-me">내 패</span>' : ''}
          </div>
          <p class="hs-beat"><em>이기는</em>${sp.beats}</p>
          <p class="hs-lose"><em>지는</em>${sp.loses}</p>
          <p class="hs-plain"><em>기본</em>${sp.plain}</p>
        </div>`).join('')}
    </div>`;
  }

  function renderHandPanel() {
    const body = $('#hpBody');
    const tier = $('#hpTier');
    const me = myPlayer();
    if (T && T.concealWin) {
      body.dataset.sig = 'conceal';
      tier.className = 'hp-tier';
      tier.textContent = '비공개';
      body.innerHTML = '<div class="hp-empty">모두 다이로 끝나 패를 공개하지 않습니다 · 판돈만 정산했습니다</div>';
      return;
    }
    if (!me || !me.cards.length) {
      body.dataset.sig = '';
      tier.textContent = '—';
      tier.className = 'hp-tier';
      body.innerHTML = isSpec()
        ? '<div class="hp-empty">관전자는 플레이어의 패를 볼 수 없습니다 · 공개된 카드만 테이블에 보입니다</div>'
        : '<div class="hp-empty">패가 오면 여기서 바로 비교됩니다</div>';
      return;
    }
    if (me.finalMode && !me.showHand) {
      body.dataset.sig = 'final';
      tier.className = 'hp-tier';
      tier.textContent = '쇼다운';
      body.innerHTML = '<div class="hp-empty">쇼다운 — 한 장씩 패를 뒤집는 중입니다…</div>';
      return;
    }
    const seen = visibleCards(me).map((c) => !!c);
    if (JJ.on) { renderPeekPreview(me); return; }
    if (seen.filter(Boolean).length < 2) { renderExpected(me); return; }
    const h = SD.handFor(me);
    if (!h) { body.innerHTML = '<div class="hp-empty">계산 중…</div>'; return; }
    const sig = h.name + '|' + h.value + '|' + (me.sel == null ? 'a' : me.sel) + '|' + me.cards.map((c) => (c ? c.id : 'x')).join(',');
    if (body.dataset.sig === sig) return;
    body.dataset.sig = sig;
    const pos = SD.rankPos(h);
    const total = SD.LADDER.length;
    const isSp = !!h.flag;
    const mineIdx = specialMineIdx(h);
    tier.className = 'hp-tier';
    tier.textContent = isSp ? '특수카드' : (SD.TIER_LABEL[(SD.LADDER[pos] && SD.LADDER[pos].t) || 7] || '');

    const pct = isSp ? 0 : Math.round((pos / (total - 1)) * 100);
    /* 일반 족보 순위 — 위아래로 스크롤해서 다 볼 수 있다 (특수카드는 아래 별도 구역) */
    let rows = '';
    for (let i = 0; i < total; i++) {
      const e = SD.LADDER[i];
      const isCur = !isSp && i === pos;
      rows += `<div class="hp-row ${isCur ? 'cur' : (isSp ? '' : (i < pos ? 'above' : 'below'))}" data-pos="${i}">
        <span class="rk">${i + 1}</span><span class="nm">${e.n}</span>
        ${e.cond ? '<span class="cd">조건</span>' : ''}
        ${isCur ? '<span class="mebadge">내 패</span>' : ''}
      </div>`;
    }
    rows += specialSectionHTML(mineIdx);

    if (isSp) {
      body.innerHTML = `
        <div class="hp-now special">
          <b>${h.name}</b><span class="hp-sub">${h.sub}</span>
          <span class="hp-pos sp">특수</span>
        </div>
        <p class="hp-note">특수카드 — 족보 사다리 밖의 패입니다. 조건이 맞으면 순위를 뛰어넘습니다.</p>
        <div class="hp-ladder-head"><span class="up">족보 순위 ${total}개</span><span class="dn">▼ 맨 밑에 특수카드</span></div>
        <div class="hp-ladder" id="hpLadder">${rows}</div>
        <div class="hp-count">족보 ${total}개 · 아래 '특수카드' 구역에 조건 설명</div>`;
      const lad = $('#hpLadder');
      const spEl = body.querySelector('#hpSpec');
      if (lad && spEl) lad.scrollTop = Math.max(0, spEl.offsetTop - 6);
      return;
    }

    body.innerHTML = `
      <div class="hp-now">
        <b>${h.name}</b><span class="hp-sub">${h.sub}</span>
        <span class="hp-pos">${pos + 1}<i>/${total}위</i></span>
      </div>
      <div class="hp-meter"><i style="width:${clamp(100 - pct, 3, 100)}%"></i></div>
      <div class="hp-meter-lab"><span>최강</span><span>${total}개 중 ${pos + 1}번째</span><span>최약</span></div>
      <div class="hp-ladder-head"><span class="up">▲ 나를 이기는 패 <b>${pos}</b></span><span class="dn">▼ 내가 이기는 패 <b>${total - pos - 1}</b></span></div>
      <div class="hp-ladder" id="hpLadder">${rows}</div>
      <div class="hp-count">족보 ${total}개 · 맨 아래 '특수카드' 구역 별도</div>
      ${T.mode === 3 && me.cards.length === 3 ? '<div class="hp-note">3장 중 고른 두 장으로 비교 중 — 아래에서 조합을 바꿀 수 있습니다.</div>' : ''}`;
    const lad = $('#hpLadder');
    const cur = body.querySelector('.hp-row.cur');
    if (lad && cur) lad.scrollTop = Math.max(0, cur.offsetTop - lad.clientHeight / 2 + cur.offsetHeight / 2);
  }

  /* 쪼기 중: 아직 안 깐 카드는 계산에서 뺀다(패가 미리 새지 않게) */
  function renderPeekPreview(p) {
    const body = $('#hpBody');
    const tier = $('#hpTier');
    const known = visibleCards(p).filter(Boolean);
    const sig = 'jj|' + known.map((c) => c.id).join(',');
    if (body.dataset.sig === sig) return;
    body.dataset.sig = sig;
    tier.className = 'hp-tier';
    tier.textContent = '쪼는 중';
    let now = '';
    if (known.length >= 2) {
      const h = SD.evalPair(known[0], known[1]);
      now = `<div class="hp-now expect">
        <div class="hp-mini">${known.map((c) => C.miniHTML(c, myCardSkin())).join('')}
          <div class="hp-expect-txt"><span class="hp-lab">보이는 두 장</span><b>${h ? h.name : '—'}</b>
          <span class="hp-sub">${h ? h.sub : ''}</span></div></div></div>`;
    }
    body.innerHTML = `${now}
      <div class="hp-empty">카드를 쪼는 중… 다 까면 전체 족보와 비교가 나옵니다.</div>`;
  }

  function renderExpected(p) {
    const body = $('#hpBody');
    const first = visibleCards(p)[0];
    if (!first) {
      body.dataset.sig = '';
      body.innerHTML = '<div class="hp-empty">패를 기다리는 중…</div>';
      $('#hpTier').className = 'hp-tier';
      $('#hpTier').textContent = '—';
      return;
    }
    const md = C.monthOf(first);
    const targets = SD.expectedTargets(first).slice(0, 5);
    const tier = $('#hpTier');
    const sig = 'exp|' + first.id;
    if (body.dataset.sig === sig) return;
    body.dataset.sig = sig;
    tier.className = 'hp-tier expect';
    tier.textContent = first.month + '월 ' + md.name;
    body.innerHTML = `
      <div class="hp-now expect">
        <div class="hp-mini">${C.miniHTML(first, myCardSkin())}
          <div class="hp-expect-txt"><span class="hp-lab">현재 1장</span><b>${first.name}</b>
          <span class="hp-sub">${md.name}${first.type === 'gwang' ? ' · 광' : first.type === 'tti' ? ' · 띠' : ' · 열끗'}</span></div>
        </div>
      </div>
      <div class="hp-sec">다음 장으로 노릴 수 있는 패</div>
      <div class="hp-targets">
        ${targets.map((t) => {
          const pct = Math.round((t.count / 19) * 100);
          return `<div class="hp-target"><span class="tn">${t.h.name}</span><span class="tc">${t.h.sub}</span>
            <span class="tp"><i style="width:${clamp(pct * 2, 5, 100)}%"></i></span><em class="tpc">${pct}%</em></div>`;
        }).join('')}
      </div>
      <div class="hp-count">남은 19장 기준</div>`;
  }

  /* ---- 카운트다운 / 결과 ---- */
  function showCheck() {
    const f = $('#felt');
    if (f) f.classList.add('checking');
    $('#checkOverlay').hidden = false;
  }
  function hideCheck() {
    const f = $('#felt');
    if (f) f.classList.remove('checking');
    $('#checkOverlay').hidden = true;
    /* 안내 상자가 걷히면 말풍선 자리를 다시 잡는다 */
    setTimeout(reflowEmotes, 60);
  }

  /* ---------------------------------------------------------
     선택 오버레이 — 공개 카드 고르기 / 3장 조합 고르기
     --------------------------------------------------------- */
  const CHOICE = { kind: null, chosen: null, locked: {}, finish: null };

  function cardTileHTML(c, up, extraCls, skin) {
    const sk = cardSkinClass(skin);
    return `<div class="card lg up${c && c.type === 'gwang' ? ' gw' : ''}${sk ? ' ' + sk : ''}">
      <div class="card-inner"><div class="face front">${c ? C.faceHTML(c) : ''}</div>
      <div class="face back">${C.backHTML()}</div></div>${extraCls || ''}</div>`;
  }

  function renderChoice() {
    const el = $('#choiceOverlay');
    if (!el) return;
    const kind = T ? (T.phase === 'open' ? 'open' : T.phase === 'combo' ? 'combo' : null) : null;
    const me = myPlayer();
    if (!kind || !me || me.folded) { el.hidden = true; return; }
    if (el.hidden) scrollBoardTop();   /* 선택 창이 열리면 판이 보이게 위로 */
    el.hidden = false;
    const isOpen = kind === 'open';
    const local = CHOICE.kind === kind && CHOICE.chosen != null;
    const chosen = local ? CHOICE.chosen : (isOpen ? me.open : me.sel);
    $('#choiceTitle').textContent = isOpen ? '공개할 카드를 고르세요' : '낼 조합을 고르세요';
    const lockedNow = !!CHOICE.locked[me.id];
    const waiters = lockedNow ? choiceWaiters() : [];
    let hintTxt = isOpen
      ? '상대에게 보일 카드 1장 — 시간 안에 고르지 않으면 첫 장이 공개됩니다'
      : '3장 중 2장으로 승부 — 고르지 않으면 최고 조합으로 자동 선택';
    if (lockedNow) {
      hintTxt = waiters.length
        ? (VIEW.role === 'host' ? `${waiters.join(', ')} 님 선택 대기 중…` : '다른 참가자 선택 대기 중…')
        : '모두 확정 — 다음 단계로 넘어갑니다';
    }
    $('#choiceHint').textContent = hintTxt;
    const ok = $('#choiceOk');
    ok.hidden = false;
    const locked = lockedNow;
    ok.textContent = locked ? '확정됨 ✓' : '확정';
    ok.classList.toggle('done', locked);
    const body = $('#choiceBody');
    if (isOpen) {
      body.className = 'ch-body open';
      body.innerHTML = me.cards.map((c, i) => `
        <button type="button" class="pickcard${chosen === i ? ' on' : ''}" data-pick="${i}">
          ${cardTileHTML(c, true, '', myCardSkin())}
          <span class="picktag">${chosen === i ? '이 카드 공개' : '공개하기'}</span>
        </button>`).join('');
    } else {
      body.className = 'ch-body combo';
      const opts = SD.comboOptions(me.cards);
      const auto = SD.autoExclude(me.cards);
      body.innerHTML = opts.map((o) => {
        const pair = me.cards.filter((_, k) => k !== o.ex);
        const isOn = (chosen == null ? auto : chosen) === o.ex;
        return `<button type="button" class="pickcombo${isOn ? ' on' : ''}" data-pick="${o.ex}">
          <span class="pcc-cards">${pair.map((c) => C.miniHTML(c, myCardSkin())).join('')}</span>
          <b>${o.hand.name}</b>
          <span class="pcc-sub">${o.hand.sub}</span>
          ${o.ex === auto ? '<span class="pcc-best">★ 최고</span>' : ''}
        </button>`;
      }).join('');
    }
  }
  function hideChoice() {
    const el = $('#choiceOverlay');
    if (el) el.hidden = true;
    /* a210 — 카드 선택 상자가 걷히면 떠 있던 말풍선을 빈 자리로 다시 옮긴다 */
    setTimeout(reflowEmotes, 60);
  }

  /* ---------------------------------------------------------
     쪼기 — 카드를 밀어서 까는 긴장 연출 (내 화면 전용)
     - 재경기 2번째 장, 3장 패방 3번째 장을 받을 때
     - 결과가 끗보다 높으면 내 화면에만 테두리 조명 + “섯다!”
     - 끗 이하면 김빠지는 연출
     --------------------------------------------------------- */
  const JJOGI_SEC = 5;

  function bestHandOf(p) {
    if (!p || !p.cards || p.cards.length < 2) return null;
    if (p.cards.length === 2) return SD.handFor(p);
    let best = null;
    for (const o of SD.comboOptions(p.cards)) {
      if (!best || o.hand.baseValue > best.baseValue) best = o.hand;
    }
    return best;
  }

  /* ---- 패 등급 — 섯다(땡 이상) / 특수패 / 반짝임(중간 족보) / 끗 ---- */
  const MIDDLE_HANDS = ['알리', '독사', '구삥', '장삥', '장사', '세륙'];

  function handGrade(h) {
    if (!h) return 'none';
    if (h.kind === 'gwangttaeng' || h.kind === 'ttaeng') return 'ttaeng';
    if (h.flag) return 'special';                 // 땡잡이 · 암행어사 · 구사
    if (h.kind === 'special' || MIDDLE_HANDS.includes(h.name)) return 'middle';
    return 'kkut';
  }

  function glowZone(el, cls, ms) {
    if (!el) return;
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
    setTimeout(() => el.classList.remove(cls), ms || 4600);
  }

  function shineSweep(el) {
    if (!el) return;
    const s = document.createElement('i');
    s.className = 'shinefx';
    el.appendChild(s);
    setTimeout(() => s.remove(), 1500);
  }

  /* 쪼기 판정 · 2장 즉시 판정 공용 — 섯다/특수/반짝임/끗 */
  function peekVerdict(p, h, opt) {
    const o = opt || {};
    const el = zoneOf(p) || $('#meZone');
    const felt = $('#felt');
    const grade = handGrade(h);
    const prior = o.prior || null;
    const better = !(prior && h && h.value <= prior.value);
    /* 첫 두 장에서 이미 같은(또는 더 센) 패가 완성됐다면 섯다·반짝임을 다시 띄우지 않는다 */
    if (!better && (grade === 'ttaeng' || grade === 'middle' || grade === 'special')) {
      if (o.dull) sfx.tick();
      return;
    }
    if (grade === 'ttaeng') {
      bigBanner('섯다!', h.name + ' · ' + h.sub, 'ttaeng');
      if (p && p.id === VIEW.myId) skinWinFx('seotda');
      flashBoard('gold');
      sfx.seotda();
      shakeFelt(h.kind === 'gwangttaeng' ? 'strong' : 'soft');
      glowZone(el, 'jjogi-glow', 4800);
      if (felt) glowZone(felt, 'glow', 4800);
      for (let i = 0; i < 14; i++) sparkAt(el, i);
    } else if (grade === 'special') {
      bigBanner('특수패!', h.name + ' · ' + h.sub, 'special');
      flashBoard('violet');
      sfx.specialHit();
      shakeFelt('soft');
      glowZone(el, 'jjogi-special', 4800);
      for (let i = 0; i < 12; i++) sparkAt(el, i);
    } else if (grade === 'middle') {
      bigBanner(h.name, h.sub + ' · 반짝', 'shine');
      shineSweep(el);
      flashBoard('shine');
      sfx.shine();
      for (let i = 0; i < 7; i++) sparkAt(el, i);
    } else if (o.dull) {
      bigBanner('끗…', h ? h.name + ' · ' + h.sub : '', 'dull');
      sfx.sigh();
      sfx.thick();
      if (el) {
        el.classList.remove('jjogi-glow', 'jjogi-special');
        el.classList.add('jjogi-drop');
        setTimeout(() => el.classList.remove('jjogi-drop'), 3600);
      }
    }
  }

  /* 두 장을 받은 직후(내 화면) — 3장째 쪼기 때 같은 섯다를 반복하지 않도록 기록 */
  async function peekDealAnnounce(p) {
    const me = p || myPlayer();
    MY.announced = null;
    if (!T || !me || !me.cards || me.cards.length < 2) return;
    const h = SD.evalPair(me.cards[0], me.cards[1]);
    const grade = handGrade(h);
    if (grade === 'kkut' || grade === 'none') return;
    MY.announced = { handNo: T.handNo, value: h.value, name: h.name };
    peekVerdict(me, h, {});
    await sleep(grade === 'ttaeng' ? 1500 : 1000);
  }

  /* 쇼다운 공개 — 땡 이상은 섯다, 중간 족보는 반짝임 (상대 좌석에도) */
  function sdShowFx(p, h) {
    const el = zoneOf(p);
    const who = p.id === VIEW.myId ? '내 패' : p.nick;
    bigBanner('섯다!', `${who} · ${h.name} · ${h.sub}`, 'ttaeng');
    if (p && p.id === VIEW.myId) skinWinFx('seotda');
    flashBoard('gold');
    sfx.seotda();
    shakeFelt(h.kind === 'gwangttaeng' ? 'strong' : 'soft');
    if (el) {
      glowZone(el, 'sdflash', 1800);
      for (let i = 0; i < 14; i++) sparkAt(el, i);
    }
  }

  function shineShowFx(p, h) {
    const el = zoneOf(p);
    const who = p.id === VIEW.myId ? '내 패' : p.nick;
    bigBanner(h.name, `${who} · ${h.sub}`, 'shine');
    flashBoard('shine');
    shineSweep(el);
    sfx.shine();
    if (el) for (let i = 0; i < 6; i++) sparkAt(el, i);
  }

  function jjogiSet(p) {
    const prev = JJ.p;
    JJ.p = clamp(p, 0, 100);
    const card = $('#jgCard');
    if (card) {
      card.style.setProperty('--p', JJ.p.toFixed(1) + '%');
      card.classList.toggle('peel', JJ.p > 1);
    }
    const fill = $('#jgFill');
    if (fill) fill.style.width = JJ.p.toFixed(1) + '%';
    const box = $('.jjogibox');
    if (box) box.classList.toggle('hot', JJ.p >= 60);
    const pct = $('#jgPct');
    if (pct) pct.textContent = Math.round(JJ.p) + '%';
    if (JJ.p > prev + 8) sfx.peel(JJ.p / 100);
  }

  function jjogiShow(card, title, sub) {
    const el = $('#jjogiOverlay');
    if (!el || !card) return false;
    el.hidden = false;
    const felt = $('#felt');
    if (felt) felt.classList.add('jjmode');
    const w = $('#jgWait');
    if (w) { w.hidden = true; w.textContent = ''; }
    const t = $('#jgTitle'); if (t) t.textContent = title || '쪼기!';
    const s = $('#jgSub'); if (s) s.textContent = sub || '';
    const f = $('#jgFace'); if (f) f.innerHTML = C.faceHTML(card);
    const b = $('#jgBack'); if (b) b.innerHTML = C.backHTML();
    /* v2.17.0 — 쪼기 카드에도 내 카드 스킨 */
    const jg = $('#jgCard');
    if (jg) {
      [...jg.classList].filter((c) => c.indexOf('cskin-') === 0).forEach((c) => jg.classList.remove(c));
      const sk = cardSkinClass(myCardSkin());
      if (sk) jg.classList.add(sk);
    }
    jjogiSet(0);
    return true;
  }

  function jjogiClose() {
    clearTimeout(JJ.auto);
    clearInterval(JJ.iv);
    if (JJ.raf) cancelAnimationFrame(JJ.raf);
    JJ.raf = 0; JJ.auto = null; JJ.iv = null; JJ.done = null;
    JJ.on = false; JJ.idx = -1; JJ.owner = null; JJ.shown = false; JJ.waiting = false;
    const el = $('#jjogiOverlay');
    if (el) el.hidden = true;
    const felt = $('#felt');
    if (felt) felt.classList.remove('jjmode');
    const w = $('#jgWait'); if (w) { w.hidden = true; w.textContent = ''; }
    if (BBQ.items.length) {
      const b = BBQ.items.pop();
      BBQ.items.length = 0;
      setTimeout(() => bigBanner(b.title, b.sub, b.cls), 60);
    }
  }

  function jjogiVerdict(h, opt) {
    peekVerdict(myPlayer(), h, Object.assign({ dull: true }, opt || {}));
  }

  /* ---------------------------------------------------------
     멀티 쪼기 동기화 — 살아있는 모든 사람이 쪼기를 끝내야 다음 단계로
     --------------------------------------------------------- */
  const JJOGI = { active: false, handNo: -1, need: null, done: null, resolve: null, iv: null, deadline: null, early: new Map() };

  function jjogiWaitNote() {
    const el = $('#jgWait');
    if (!el) return;
    if (!JJOGI.active || !JJOGI.done || !JJOGI.done.has(VIEW.myId)) { el.hidden = true; return; }
    const left = [...JJOGI.need].filter((id) => !JJOGI.done.has(id)).length;
    el.hidden = false;
    el.textContent = left <= 0 ? '모두 쪼기 완료 — 다음 단계로' : `다른 참가자 쪼기 대기 중… (${left}명 남음)`;
  }

  function jjogiMarkDone(id) {
    if (!JJOGI.active || !id || !JJOGI.done) return;
    JJOGI.done.add(id);
    if ([...JJOGI.need].every((x) => JJOGI.done.has(x))) jjogiFinishAll();
    else jjogiWaitNote();
  }

  function jjogiFinishAll() {
    if (!JJOGI.active) return;
    JJOGI.active = false;
    clearInterval(JJOGI.iv); clearTimeout(JJOGI.deadline);
    JJOGI.iv = null; JJOGI.deadline = null;
    clearTimer('jjogi');
    const res = JJOGI.resolve;
    JJOGI.resolve = null; JJOGI.need = null; JJOGI.done = null;
    const w = $('#jgWait'); if (w) w.hidden = true;
    jjogiClose();
    sync();
    if (res) res();
  }

  /* 방장·연습모드: 쪼기 단계 — 내 연출 + 참가자 전원의 완료를 기다린다 */
  function jjogiPhase(opt) {
    return new Promise((resolve) => {
      if (!T) { resolve(); return; }
      const o = opt || {};
      const me = myPlayer();
      const sec = o.sec || JJOGI_SEC;
      T.phase = 'jjogi';
      /* 다이한 사람은 쪼기 없음 — 살아있는 사람(봇 제외)만 기다린다 */
      const need = T.players.filter((p) => !p.folded && !p.isBot).map((p) => p.id);
      JJOGI.active = true;
      JJOGI.handNo = T.handNo;
      JJOGI.need = new Set(need);
      JJOGI.done = new Set();
      JJOGI.resolve = resolve;
      for (const [id, h] of JJOGI.early) if (h === T.handNo && JJOGI.need.has(id)) JJOGI.done.add(id);
      JJOGI.early.clear();
      const ms = sec * 1000;
      setTimer('jjogi', null, ms, ms);
      const end = performance.now() + ms;
      let jjSent = -1;
      JJOGI.iv = setInterval(() => {
        const left = Math.max(0, end - performance.now());
        setTimer('jjogi', null, left, ms);
        /* v2.18.1 — 1초에 한 번만 알린다(받는 쪽이 스스로 보간한다) */
        const sec9 = Math.ceil(left / 1000);
        if (VIEW.role === 'host' && sec9 !== jjSent) {
          jjSent = sec9;
          Net.sendRoom({ t: 'timer', kind: 'jjogi', ms: Math.round(left), total: ms });
        }
      }, 250);
      /* 제한 시간 + 여유가 지나면 남은 사람을 더 기다리지 않는다 */
      JJOGI.deadline = setTimeout(() => { if (JJOGI.active) jjogiFinishAll(); }, ms + 3500);
      sync();

      if (!me || me.folded || !me.cards || me.cards.length < 2) {
        /* 다이한 사람·관전자 — 쪼기 연출 없이 지켜본다 */
        if ([...JJOGI.need].every((x) => JJOGI.done.has(x))) jjogiFinishAll();
        return;
      }
      JJ.owner = 'host';
      JJ.on = true;
      JJ.idx = me.cards.length - 1;
      JJ.hand = bestHandOf(me);
      JJ.prior = (MY.announced && MY.announced.handNo === T.handNo) ? { value: MY.announced.value } : null;
      JJ.handNo = T.handNo;
      const myId = me.id;
      if (!jjogiShow(me.cards[JJ.idx], o.title || '쪼기!', o.sub || '')) {
        JJ.on = false; JJ.idx = -1; JJ.owner = null;
        jjogiMarkDone(myId);
        return;
      }
      JJ.shown = true;
      sync();
      let done = false;
      const finishMine = () => {
        if (done) return;
        done = true;
        clearTimeout(JJ.auto);
        clearInterval(JJ.iv);
        if (JJ.raf) cancelAnimationFrame(JJ.raf);
        JJ.raf = 0; JJ.auto = null; JJ.iv = null; JJ.done = null;
        const h = JJ.hand;
        const prior = JJ.prior;
        jjogiSet(100);
        JJ.on = false; JJ.idx = -1;
        renderMe(); renderHandPanel();
        jjogiVerdict(h, { prior });
        jjogiMarkDone(myId);
      };
      JJ.done = finishMine;
      JJ.iv = null;
      JJ.auto = setTimeout(() => {
        const t0 = performance.now();
        const from = JJ.p;
        const step = () => {
          const k = Math.min(1, (performance.now() - t0) / 650);
          jjogiSet(from + (100 - from) * k);
          if (k < 1) JJ.raf = requestAnimationFrame(step);
          else finishMine();
        };
        step();
      }, Math.max(500, ms - 850));
    });
  }

  /* 게스트: 방장이 연 쪼기 단계를 내 화면에서도 재현 */
  function jjogiSyncReport() {
    if (VIEW.role !== 'guest' || !T) return;
    Net.sendRoom({ t: 'jjogiDone', from: Net.SID, handNo: T.handNo });
  }

  function startGuestJjogi() {
    const mine = myPlayer();
    if (!mine || !T) return;
    if (mine.folded) return;                       /* 다이한 사람은 쪼기 없음 */
    const n = (MY.cards && MY.cards.length) ? MY.cards.length : mine.cards.length;
    if (!MY.cards || MY.cards.length < n || n < 2) {
      setTimeout(() => { if (T && T.phase === 'jjogi' && !JJ.on && JJ.owner !== 'guest') startGuestJjogi(); }, 220);
      return;
    }
    const full = Object.assign({}, mine, { cards: MY.cards.slice() });
    const h = bestHandOf(full);
    JJ.owner = 'guest';
    JJ.on = true;
    JJ.waiting = false;
    JJ.idx = n - 1;
    JJ.handNo = T.handNo;
    JJ.shown = true;
    if (!jjogiShow(MY.cards[n - 1], '쪼기!', '')) { JJ.on = false; JJ.idx = -1; return; }
    let done = false;
    JJ.done = () => {
      if (done) return;
      done = true;
      JJ.on = false; JJ.idx = -1; JJ.done = null; JJ.waiting = true;
      clearTimeout(JJ.auto);
      jjogiSet(100);
      renderMe(); renderHandPanel();
      jjogiVerdict(h, { prior: (MY.announced && MY.announced.handNo === T.handNo) ? { value: MY.announced.value } : null });
      const w = $('#jgWait');
      if (w) { w.hidden = false; w.textContent = '다른 참가자 쪼기 대기 중…'; }
      jjogiSyncReport();
    };
    JJ.auto = setTimeout(() => {
      if (JJ.on && JJ.owner === 'guest') {
        jjogiSet(100);
        if (JJ.done) JJ.done();
      }
    }, 3200);
  }

  function renderJjogi() {
    const el = $('#jjogiOverlay');
    if (!el || !T) return;
    if (T.phase !== 'jjogi') {
      if (JJ.owner === 'guest' && (JJ.on || JJ.waiting)) {
        if (JJ.on && !JJ.shown) { JJ.on = false; JJ.idx = -1; JJ.owner = null; }
        else jjogiClose();
      }
      return;
    }
    if (VIEW.role !== 'guest') return;
    if (JJ.shown) return;
    const mine = myPlayer();
    if (!mine || mine.folded) return;             /* 다이한 사람은 쪼기 단계 없음 */
    startGuestJjogi();
  }

  function bindJjogi() {
    const card = $('#jgCard');
    if (!card) return;
    let drag = null;
    card.addEventListener('pointerdown', (e) => {
      if (!JJ.on) return;
      drag = { x: e.clientX, p: JJ.p };
      try { card.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      card.classList.add('grabbing');
      e.preventDefault();
    });
    card.addEventListener('pointermove', (e) => {
      if (!drag || !JJ.on) return;
      const w = card.getBoundingClientRect().width || 120;
      const nx = drag.p + ((e.clientX - drag.x) / (w * 0.7)) * 100;
      jjogiSet(Math.max(nx, JJ.p));
      if (JJ.p >= 100 && JJ.done) JJ.done();
    });
    const release = () => { if (drag) { drag = null; card.classList.remove('grabbing'); } };
    card.addEventListener('pointerup', release);
    card.addEventListener('pointercancel', release);
    card.addEventListener('click', () => {
      if (!JJ.on || JJ.p >= 100) return;
      jjogiSet(JJ.p + 34);
      if (JJ.p >= 100 && JJ.done) JJ.done();
    });
    const skip = $('#jgSkip');
    if (skip) skip.onclick = () => { if (JJ.on && JJ.done) { jjogiSet(100); JJ.done(); } };
  }

  function allHumansLocked() {
    const humans = T.players.filter((p) => !p.isBot && !p.folded);
    return humans.length > 0 && humans.every((p) => (p.id === VIEW.myId ? !!CHOICE.locked[VIEW.myId] : !!p.locked));
  }

  /* 아직 확정하지 않은 사람들 — 방장 화면에서 이름으로 보여준다 */
  function choiceWaiters() {
    if (!T) return [];
    return T.players.filter((p) => !p.isBot && !p.folded)
      .filter((p) => !(p.id === VIEW.myId ? !!CHOICE.locked[p.id] : !!p.locked))
      .map((p) => p.nick);
  }

  function localPick(v) {
    const me = myPlayer();
    if (!me || !T) return;
    const kind = T.phase === 'open' ? 'open' : T.phase === 'combo' ? 'combo' : null;
    if (!kind) return;
    CHOICE.kind = kind;
    CHOICE.chosen = v;
    if (!CHOICE.locked) CHOICE.locked = {};
    sfx.snap();
    if (VIEW.role === 'guest') {
      Net.sendRoom({ t: 'pick', from: Net.SID, kind, v });
    } else {
      me.pick = v;
      renderChoice();
    }
  }

  function localLock() {
    const kind = T ? (T.phase === 'open' ? 'open' : T.phase === 'combo' ? 'combo' : null) : null;
    if (!kind) return;
    const me = myPlayer();
    if (CHOICE.kind !== kind) { CHOICE.kind = kind; CHOICE.chosen = null; }
    if (!CHOICE.locked) CHOICE.locked = {};
    if (me) CHOICE.locked[me.id] = true;
    if (VIEW.role === 'guest') Net.sendRoom({ t: 'lock', from: Net.SID, kind });
    else {
      if (me) me.locked = true;
      if (CHOICE.finish && allHumansLocked()) CHOICE.finish();
    }
    renderChoice();
  }

  function botOpenIndex(p) {
    if (!p.cards || p.cards.length < 2) return 0;
    if (Math.random() < 0.22) return Math.random() < 0.5 ? 0 : 1;
    const score = (c) => SD.expectedTargets(c).reduce((s, t) => s + t.h.value * t.count, 0);
    return score(p.cards[0]) <= score(p.cards[1]) ? 0 : 1;
  }

  function applyChoices(kind) {
    if (!T || !T.players) return;
    T.players.forEach((p) => {
      if (p.folded) return;
      const v = p.pick;
      if (kind === 'open') {
        if (p.cards.length >= 2) p.open = (v == null ? (p.open != null ? p.open : 0) : v);
      } else if (p.cards.length === 3) {
        p.sel = (v == null ? (p.sel != null ? p.sel : SD.autoExclude(p.cards)) : v);
      }
      p.pick = null;
      p.locked = false;
    });
    CHOICE.locked = {};
    T.phase = 'deal';
    pushHands();
    sync();
    /* 동시 공개 — 모두의 카드가 같은 순간에 뒤집힌다 */
    if (kind === 'open') {
      sfx.snap();
      sfx.flip();
      flashBoard('open');
      T.players.forEach((p) => { if (!p.folded && p.open != null) sparkAt(zoneOf(p), 0); });
    }
  }

  /** 공개 카드 / 조합 선택 5초 단계 (solo · host 진행) */
  function choicePhase(kind, sec) {
    return new Promise((resolve) => {
      if (!T || !T.players) { resolve(); return; }
      T.players.forEach((p) => { p.pick = null; p.locked = false; });
      CHOICE.kind = kind;
      CHOICE.chosen = null;
      CHOICE.locked = {};
      /* 선택 단계에서는 아무도 공개하지 않는다 — 끝난 뒤 한꺼번에 뒤집는다 */
      if (kind === 'open') {
        T.players.forEach((p) => {
          p.open = null;
          if (p.isBot && p.cards.length >= 2) { p.pick = botOpenIndex(p); p.locked = true; }
        });
      } else {
        T.players.forEach((p) => {
          if (p.isBot && p.cards.length === 3) {
            SD.aiChooseCombo(p, ctxOf(p));
            p.pick = p.sel;
            p.sel = null;
            p.locked = true;
          }
        });
      }
      T.phase = kind;
      pushHands();
      sync();
      const ms = sec * 1000;
      const end = performance.now() + ms;
      setTimer('choice', null, ms, ms);
      $('#choiceNum').textContent = sec;
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearInterval(iv);
        clearTimeout(to);
        clearTimer('choice');
        CHOICE.finish = null;
        hideChoice();
        if (G.stop || !T) { resolve(); return; }
        applyChoices(kind);
        resolve();
      };
      CHOICE.finish = finish;
      let choiceSent = -1;
      const iv = setInterval(() => {
        const left = Math.max(0, end - performance.now());
        setTimer('choice', null, left, ms);
        const n = $('#choiceNum');
        if (n) n.textContent = Math.ceil(left / 1000) || 0;
        /* v2.18.1 — 남은 시간은 받는 쪽이 스스로 흘려보낸다(TIMER.at 보간).
           네트워크로는 1초에 한 번만 보내 드리프트만 잡는다(예전 250ms = 초당 4패킷) */
        const sec9 = Math.ceil(left / 1000);
        if (VIEW.role === 'host' && sec9 !== choiceSent) {
          choiceSent = sec9;
          Net.sendRoom({ t: 'timer', kind: 'choice', ms: Math.round(left), total: ms });
        }
      }, 250);
      const to = setTimeout(finish, ms);
    });
  }

  /* ---------------------------------------------------------
     결과를 '내 기준'으로 읽는다
     · 관전자(제3자) / 내 승리 / 무승부 / 패배 / 무효 판을 한 곳에서 판정해
       배너·결과 카드·효과음이 모두 같은 기준을 쓴다.
     --------------------------------------------------------- */
  function selfResultOf(res) {
    const winInfo = (res && res.winInfo) || [];
    const myId = VIEW.myId;
    const inTable = !!(T && T.players && T.players.some((p) => p.id === myId));
    const spec = VIEW.role === 'spec' || !inTable;
    const me = myPlayer();
    const winners = winInfo.filter((w) => (w.amt || 0) > 0);
    const mine = winners.find((w) => w.pid === myId) || null;
    const tied = !!((mine && mine.tied) || winners.some((w) => w.tied));
    let kind;
    if (res && res.voidHand) kind = 'void';
    else if (spec) kind = winners.length ? (tied ? 'draw' : 'spec') : 'void';
    else if (mine) kind = tied ? 'draw' : 'win';
    else kind = 'lose';
    const win = winners[0] || null;
    const winP = win ? byId(win.pid) : null;
    const winNick = (winP && winP.nick) || (res && res.winnerNick) || '';
    /* a211 — 다이(폴드)로 접은 판인지 — 결과 문구가 '죽었습니다.'로 바뀐다.
       재경기에서 관전으로 빠진 사람(sitOut)은 다이한 것이 아니므로 제외한다. */
    const folded = !!((res && res.myFold) || (me && me.folded && !me.sitOut));
    return { kind, spec, me, mine, tied, winners, win, winNick, myWin: !!mine, folded };
  }

  /** 결과 제목·부제 — 이겼을 때만 승리, 남이 이기면 반드시 패배(승자 안내) */
  function resultTitleOf(res, r) {
    const winHand = r.win && r.win.hand ? r.win.hand : '';
    const potLine = `판돈 ${fmt((res && res.pot) || 0)}쩐`;
    if (r.kind === 'void') return { title: '무효 판', cls: 'draw', sub: '판돈을 돌려받았습니다' };
    if (r.kind === 'spec') {
      return {
        title: (r.winNick || '승자') + '님 승리!',
        cls: 'spec',
        sub: (winHand ? `족보 ${winHand} · ` : '') + potLine,
      };
    }
    if (r.kind === 'draw') return { title: '무승부', cls: 'draw', sub: `같은 족보 — ${potLine}을 나눕니다` };
    if (r.kind === 'win') {
      const parts = [];
      if (res && res.byFold) parts.push('모두 다이 · 기권승');
      else if (winHand) parts.push('족보 ' + winHand);
      parts.push(potLine);
      return { title: '승리했습니다!', cls: 'win', sub: parts.join(' · ') };
    }
    /* 패배 — 누가 이겼는지·무슨 족보인지 부제로 알린다.
       a211 — 다이(폴드)해서 끝난 판은 '죽었습니다.', 족보로 끝까지 겨루고 진 판만 '패배했습니다' */
    const folded = !!r.folded;
    const who = r.winNick ? r.winNick + '님' : '상대';
    const sub = (folded ? '다이했습니다 · ' : '') + `승자는 ${who}`
      + (winHand ? ` · 족보 ${winHand}` : '') + ` · ${potLine}`;
    return { title: folded ? '죽었습니다.' : '패배했습니다', cls: 'lose', sub };
  }

  function showResultCard(res, canNext) {
    const el = $('#resultCard');
    const fel = $('#felt');
    scrollBoardTop();
    if (fel) fel.querySelectorAll('.bigbanner').forEach((n) => n.remove());
    el.hidden = false;
    const self = selfResultOf(res);
    const tt = resultTitleOf(res, self);

    const order = [];
    res.winInfo.forEach((w) => { if (!order.includes(w.pid)) order.push(w.pid); });
    T.players.forEach((p) => { if (!order.includes(p.id)) order.push(p.id); });

    el.innerHTML = `
      <div class="rc-title ${tt.cls}">${tt.title}</div>
      <div class="rc-sub">${tt.sub}</div>
      <div class="rc-list">
        ${order.map((pid) => {
          const p = byId(pid);
          if (!p) return '';
          const w = res.winInfo.find((x) => x.pid === pid);
          const d = (p.chips - (res.startChips[pid] || 0));
          return `<div class="rc-row ${w ? 'win' : ''}${p.id === VIEW.myId ? ' me' : ''}">
            <span class="rn">${escapeHTML(p.nick)}${p.id === VIEW.myId ? ' (나)' : ''}</span>
            <span class="rh">${p.folded ? '다이' : (res.conceal ? '비공개' : (p.showHand || (w ? (w.hand || '') : '—')))}</span>
            <span class="rd ${d < 0 ? 'minus' : ''}">${d > 0 ? '+' : ''}${fmt(d)}</span>
          </div>`;
        }).join('')}
      </div>
      <div class="rc-foot">
        ${canNext ? '<button class="btn primary" id="btnNextHand" type="button">다음 판</button>' : ''}
        <span class="rc-count" id="rcCount"></span>
      </div>`;
    if (canNext) {
      const b = $('#btnNextHand');
      if (b) b.onclick = () => { if (VIEW.role === 'host' || VIEW.role === 'solo') nextHandNow(); };
    }
  }
  function hideResultCard() {
    const el = $('#resultCard');
    el.hidden = true;
    el.innerHTML = '';
  }

  /* ---------------------------------------------------------
     로그
     --------------------------------------------------------- */
  function logRow(who, what, amt, cls) {
    if (!T) return;
    T.log.push({ who, what, amt: amt || '', cls: cls || '' });
    if (T.log.length > 80) T.log.shift();
  }
  function logSys(text) {
    if (!T) return;
    T.log.push({ sys: text });
    if (T.log.length > 80) T.log.shift();
  }

  /* ---------------------------------------------------------
     연출
     --------------------------------------------------------- */
  function callout(p, key, extra, power) {
    const el = p.id === VIEW.myId ? $('#meZone') : seatMap.get(p.id);
    if (!el) return;
    const labels = {
      check: '체크', call: '콜', bing: '삥', ddadang: '따당', half: '하프',
      max: '맥스', allin: '올인', die: '다이',
    };
    const d = document.createElement('div');
    const huge = key === 'max' || key === 'allin';
    const big = key !== 'die' && (huge || key === 'ddadang' || key === 'half' || power >= 2);
    d.className = 'callout' + (key === 'die' ? ' die' : '') + (big ? ' big' : '') + (huge ? ' huge' : '') + (power >= 1 && key !== 'die' ? ' p' + Math.min(power, 3) : '');
    d.innerHTML = `<b>${labels[key] || key}</b>${extra ? `<small>${extra}</small>` : ''}`;
    el.appendChild(d);
    setTimeout(() => d.remove(), 1400);
  }

  function potImpact(tier) {
    const felt = $('#felt');
    const potEl = felt && felt.querySelector('.pot');
    if (!felt || !potEl) return;
    const r = potEl.getBoundingClientRect();
    const fr = felt.getBoundingClientRect();
    const d = document.createElement('i');
    d.className = 'potimpact t' + tier;
    d.style.left = (r.left + r.width / 2 - fr.left) + 'px';
    d.style.top = (r.top + r.height / 2 - fr.top) + 'px';
    felt.appendChild(d);
    setTimeout(() => d.remove(), 760);
    for (let i = 0; i < (tier >= 3 ? 20 : tier === 2 ? 12 : 6); i++) sparkAt(potEl, i);
  }

  function flyChips(p, amount, power) {
    const felt = $('#felt');
    if (!felt) return;
    const from = p.id === VIEW.myId ? $('#meZone') : seatMap.get(p.id);
    const potEl = felt.querySelector('.pot');
    if (!from || !potEl) return;
    const fr = felt.getBoundingClientRect();
    const a = from.getBoundingClientRect();
    const b = potEl.getBoundingClientRect();
    const sx = a.left + a.width / 2 - fr.left;
    const sy = a.top + a.height / 2 - fr.top;
    const tx = b.left + b.width / 2 - fr.left;
    const ty = b.top + b.height / 2 - fr.top;
    const ratio = amount / Math.max(1, (T && T.base) || 1000);
    const tier = power >= 4 ? 3 : power >= 2 ? 2 : power >= 1 ? Math.max(1, ratio >= 2.2 ? 2 : 1) : (ratio >= 2.2 ? 2 : ratio >= 1.05 ? 1 : 0);
    const n = tier === 3 ? 20 + Math.round(Math.random() * 4) : tier === 2 ? 12 + Math.round(Math.random() * 4) : tier === 1 ? 7 : 4;
    const size = tier === 3 ? 25 : tier === 2 ? 21 : tier === 1 ? 17 : 14;
    for (let i = 0; i < n; i++) {
      const d = document.createElement('i');
      d.className = 'flychip' + (tier === 3 ? ' rainbow' : tier === 2 ? ' big' : '') + (tier === 3 ? '' : i % 3 === 0 ? ' red' : i % 3 === 1 ? '' : ' ivory');
      d.style.width = size + 'px';
      d.style.height = size + 'px';
      d.style.left = sx + 'px';
      d.style.top = sy + 'px';
      d.style.setProperty('--tx', `calc(-50% + ${(tx - sx) * (0.72 + Math.random() * 0.34)}px)`);
      d.style.setProperty('--ty', `calc(-50% + ${(ty - sy) * (0.72 + Math.random() * 0.34)}px)`);
      d.style.animationDelay = (i * 34) + 'ms';
      felt.appendChild(d);
      setTimeout(() => d.remove(), 1100 + i * 40);
    }
    if (tier >= 1) potImpact(tier);
    const box = $('#potBox');
    if (box) {
      box.classList.remove('pop');
      void box.offsetWidth;
      box.classList.add('pop');
      setTimeout(() => box.classList.remove('pop'), 520);
    }
    if (tier === 2) shakeFelt('soft');
    if (tier === 3) shakeFelt('strong');
  }

  /* 쪼기 오버레이가 떠 있는 동안 나오는 배너는 잠시 보류했다가 오버레이가 닫힐 때 띄운다 */
  const BBQ = { items: [] };

  function bigBanner(title, sub, cls) {
    const felt = $('#felt');
    if (!felt) return;
    if (felt.classList.contains('jjmode')) {
      BBQ.items = [{ title, sub, cls }];
      return;
    }
    const old = felt.querySelector('.bigbanner');
    if (old) old.remove();
    const d = document.createElement('div');
    d.className = 'bigbanner' + (cls ? ' ' + cls : '');
    d.innerHTML = `<b>${title}</b>${sub ? `<small>${sub}</small>` : ''}`;
    felt.appendChild(d);
    setTimeout(() => d.classList.add('out'), 1500);
    setTimeout(() => d.remove(), 2000);
  }

  function flashBoard(kind) {
    const felt = $('#felt');
    if (!felt) return;
    const f = document.createElement('div');
    f.className = 'flashfx ' + kind;
    felt.appendChild(f);
    setTimeout(() => f.remove(), 720);
  }

  /* ---------------------------------------------------------
     v2.18.0 — 🃏 희귀·전설 카드 스킨 전용 이펙트
     · cs8 크롬 실버 메탈 — 은빛 금속 플래시 · 메탈 스파크
     · cs9 프리즘 오로라 — 오로라 빛 파동
     · cs10 무지개 천상 스펙트럼 — 무지개 천상 버스트
     · cs11 암흑 에너지 보이드 — 어둠의 충격파 · 보이드 오라
     내 카드 스킨이 cs8~cs11 일 때 「섯다!」·승리 순간 내 자리 중심으로 1회 재생.
     --------------------------------------------------------- */
  const SKINFXL = { last: null, seq: 0 };
  /* v2.25.0 — opts 로 재생 무대를 바꿔 끼울 수 있다(상품 상세보기의 이펙트 미리보기)
     opts = { skin: 카드 스킨 id, layer: 이펙트를 그릴 컨테이너, anchor: 중심을 잡을 요소 } */
  function skinWinFx(kind, opts) {
    try {
      const o = opts || {};
      const skin = normCardSkin(o.skin || myCardSkin());
      const theme = cardSkinFxKind(skin);
      if (!theme) return false;
      const felt = o.layer || $('#felt');
      if (!felt) return false;
      const k = kind === 'seotda' ? 'seotda' : 'win';
      /* v2.23.0 — 화면 전체로 번지는 연출(오로라·불꽃놀이)은 화면 단위 레이어를 따로 띄운다 */
      const full = (theme === 'snowaurora' || theme === 'fireworks');
      const host = o.anchor || (o.layer ? null : $('#meZone'));
      const fr = felt.getBoundingClientRect();
      let cx = fr.width / 2;
      let cy = fr.height * 0.6;
      if (host) {
        const r = host.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && fr.width > 0) {
          cx = r.left + r.width / 2 - fr.left;
          cy = r.top + r.height / 2 - fr.top;
        }
      }
      if (!fr.width) { cx = 160; cy = 280; }
      cx = Math.max(24, Math.min(Math.max(24, fr.width - 24), cx));
      cy = Math.max(24, Math.min(Math.max(24, fr.height - 24), cy));
      /* 같은 순간에 겹쳐 부른 이전 이펙트는 정리하고 새로 재생 */
      felt.querySelectorAll('.skinfx').forEach((n) => n.remove());
      document.querySelectorAll('.xmasfx').forEach((n) => n.remove());
      const el = document.createElement('div');
      el.className = 'skinfx sk-' + theme + ' kind-' + k;
      el.dataset.skin = skin;
      el.dataset.kind = k;
      el.dataset.theme = theme;
      el.style.setProperty('--sx', Math.round(cx) + 'px');
      el.style.setProperty('--sy', Math.round(cy) + 'px');
      const parts = [
        '<i class="sk-flash"></i>',
        '<i class="sk-ring a"></i>',
        '<i class="sk-ring b"></i>',
        '<i class="sk-rays"></i>',
        '<i class="sk-wave a"></i>',
        '<i class="sk-wave b"></i>',
        '<i class="sk-core"></i>',
      ];
      const N = k === 'win' ? 20 : 16;
      for (let i = 0; i < N; i++) {
        const ang = Math.round((360 / N) * i + (i % 2 ? 7 : 0));
        const dist = 64 + (i % 5) * 20 + ((i * 7) % 19);
        const dl = (i * 24) % 280;
        parts.push(`<i class="sk-p${i % 3 === 0 ? ' star' : ''}" style="--ang:${ang}deg;--dist:${dist}px;--dl:${dl}ms"></i>`);
      }
      /* v2.23.0 — 테마 전용 조각 */
      if (theme === 'champagne') {
        /* 코르크가 터지면서 금빛 기포가 솟아오름 */
        parts.push('<i class="sk-cork"></i>');
        for (let i = 0; i < 18; i++) {
          parts.push(`<i class="sk-bub" style="--bx:${Math.round((i * 37) % 100)};--bd:${(i * 71) % 900}ms;--bs:${(i % 4) + 1}"></i>`);
        }
        parts.push('<i class="sk-pops"></i>');
      } else if (theme === 'snowaurora') {
        /* 화면 위로 오로라 물결이 번짐 */
        parts.push('<i class="sk-veil a"></i><i class="sk-veil b"></i><i class="sk-veil c"></i>');
      } else if (theme === 'bell') {
        /* 종이 울리며 금빛 파동이 퍼짐 */
        parts.push('<i class="sk-bell"></i><i class="sk-ring c"></i><i class="sk-ring d"></i><i class="sk-swing"></i>');
      } else if (theme === 'fireworks') {
        /* 화면 전체에 축포가 터짐 (조각은 화면 레이어에서 그린다) */
        parts.push('<i class="sk-boom"></i>');
      } else if (theme === 'sharingan') {
        /* v2.24.0 — 사륜안: 크로마 프리즘 위로 회전하는 토모에 링 + 다크크림슨 파동 + 까마귀 깃털/불꽃 */
        parts.push('<i class="sk-prism"></i>');
        parts.push('<i class="sk-crimson a"></i><i class="sk-crimson b"></i>');
        parts.push('<i class="sk-eye b"></i><i class="sk-eye a"></i><i class="sk-eye c"></i>');
        const FN = k === 'win' ? 15 : 11;
        for (let i = 0; i < FN; i++) {
          const ang2 = Math.round((360 / FN) * i + (i % 3) * 11);
          parts.push(`<i class="sk-feather${i % 4 === 0 ? ' ember' : ''}" style="--fax:${ang2}deg;--fdist:${88 + (i % 5) * 26}px;--frot:${(i * 47) % 360}deg;--fdl:${(i * 63) % 520}ms;--fsc:${(0.7 + (i % 4) * 0.16).toFixed(2)}"></i>`);
        }
      }
      el.innerHTML = parts.join('');
      felt.appendChild(el);
      /* 화면 단위 연출 — 오로라 · 불꽃놀이 */
      if (full) {
        const fx = document.createElement('div');
        fx.className = 'xmasfx xf-' + theme + ' kind-' + k;
        fx.dataset.theme = theme;
        fx.dataset.kind = k;
        fx.innerHTML = theme === 'snowaurora'
          ? '<i class="xf-aur a"></i><i class="xf-aur b"></i><i class="xf-aur c"></i><i class="xf-snow"></i>'
          : Array.from({ length: 9 }, (_, i) => `<i class="xf-fw" style="--fx:${8 + (i * 37) % 84}%;--fy:${10 + (i * 29) % 55}%;--fd:${i * 105}ms;--fc:${i % 3}"></i>`).join('');
        document.body.appendChild(fx);
        setTimeout(() => { if (fx.parentNode) fx.parentNode.removeChild(fx); }, 2600);
      }
      /* 전용 효과음 — 제야의 종 · 자정 불꽃놀이 */
      if (!W.muted) {
        try {
          if (theme === 'bell') sfx.xmasBell();
          else if (theme === 'fireworks') sfx.xmasFire();
          else if (theme === 'sharingan') sfx.sharinganWin(k);
        } catch (e) { /* ignore */ }
      }
      SKINFXL.last = { skin, theme, kind: k, at: Date.now(), seq: ++SKINFXL.seq };
      const life = theme === 'sharingan' ? (k === 'win' ? 2900 : 2350) : (k === 'win' ? 2100 : 1700);
      setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, life);
      return true;
    } catch (e) { return false; }
  }

  /* ---------------------------------------------------------
     v2.24.0 — 👁️ 크로마 「우치하 사륜안」(cs22) 역전(카운터) 컷인
     · 이 스킨을 장착한 사람이 아래 다섯 조건 중 하나로 쇼다운 승리하면 발동
       ① 암행어사 역전  ② 땡잡이 역전  ③ 구사 재경기 역전
       ④ 무승부(재경기) 판 역전  ⑤ 끗(끗사리)으로 승리
     · 사륜안 각성 움짤을 16:9 와이드 프레임에 띄우고, 눈을 뜨는 순간
       COUNTER! · 역전 개안 타이포와 충격음이 터진다
     · 이 연출이 도는 동안은 결과창·다음 판 타이머를 잡아 둔다(강제 구경)
       — 방장·참가자 모두 같은 시점에 끝나도록 T.result.cut 에 절대 시각을 실어 보낸다
     --------------------------------------------------------- */
  const COUNTER_KIND = {
    amhaeng: { ko: '암행어사', tag: '암행어사 역전', sub: '상대 광땡을 뒤집었다' },
    ttaengjabi: { ko: '땡잡이', tag: '땡잡이 역전', sub: '상대 땡을 뒤집었다' },
    gusa: { ko: '구사', tag: '구사 역전', sub: '엎은 판을 그대로 가져왔다' },
    tie: { ko: '무승부', tag: '무승부 판 역전', sub: '이월된 판돈을 통째로 가져왔다' },
    kkut: { ko: '끗', tag: '끗 역전', sub: '한 끗으로 판을 뒤집었다' },
  };
  /** 이 판의 패가 어느 카운터 조건인가 — 아니면 '' */
  function counterTypeOf(h, info) {
    if (!h) return '';
    const v = Number(h.value) || 0;
    if (h.flag === 'amhaeng' && v >= 1920) return 'amhaeng';
    if (h.flag === 'ttaengjabi' && v >= 1795) return 'ttaengjabi';
    if (h.flag === 'gusa') return 'gusa';
    const carry = info && info.carryKind;
    if (carry === 'gusa') return 'gusa';
    if (carry === 'tie') return 'tie';
    if (h.kind === 'kkut') return 'kkut';
    return '';
  }
  /** 이 판에서 사륜안 카운터가 발동하는가 → { pid, nick, type, hand, ms, at, label, sub } */
  function counterCutOf(res) {
    try {
      if (!res || res.voidHand || res.byFold || res.conceal) return null;
      const wins = (res.winInfo || []).filter((w) => (w.amt || 0) > 0 && !w.tied);
      if (!wins.length) return null;
      for (const w of wins) {
        const p = byId(w.pid);
        if (!p || p.isBot) continue;
        if (cardSkinOfPlayer(p) !== SHARINGAN_SKIN) continue;
        const h = (res.showHands || []).find((x) => x.pid === w.pid) || null;
        const type = counterTypeOf(h, { carryKind: T && T.carryKind, carryNo: T && T.carryNo });
        if (!type) continue;
        const meta = COUNTER_KIND[type] || COUNTER_KIND.kkut;
        const hand = (h && h.name) || '';
        const line = meta.tag + (hand && hand !== meta.ko ? ' · ' + hand : '');
        return {
          pid: w.pid, nick: p.nick || '', type, hand,
          label: meta.tag, sub: meta.sub, line,
          ms: SHARINGAN_CUT_MS, at: Date.now(), mine: w.pid === VIEW.myId,
        };
      }
    } catch (e) { /* ignore */ }
    return null;
  }
  /** 남은 구경 시간 — 참가자 화면은 방장이 실어 보낸 절대 시각(at)으로 같은 순간에 끝난다 */
  function counterCutRemain(cut) {
    if (!cut) return 0;
    const ms = Math.max(0, Math.round(Number(cut.ms) || SHARINGAN_CUT_MS));
    const at = Math.max(0, Number(cut.at) || 0);
    if (!at) return ms;
    return Math.max(0, Math.min(ms, at + ms - Date.now()));
  }
  const CUTIN = { on: false, till: 0, timers: [], last: null, seq: 0 };
  /* 각성 움짤 — 매번 첫 프레임부터. 같은 URL 의 <img> 를 새로 만들어도 브라우저가
     재생 위치를 이어 가기 때문에, 한 번만 받아 둔 Blob 으로 매번 새 objectURL 을 만든다
     (네트워크 재다운로드 없이 처음 프레임부터 재생된다)
     v2.24.1 — 렉 최적화:
      ① 움짤 자체를 2.4MB → 약 670KB(460px · 24색 · 35프레임)로 경량 리마스터했다.
      ② 2.4MB 를 통째로 받아 두던 것을 그대로 쓰지 않고, 사륜안이 실제로 판에 앉아 있을 때만
         한 번 받아 둔다(디코드는 재생할 때뿐). 실패하거나 아직 없으면 원래 URL 로 그대로 재생한다. */
  const SHAR_GIF_URL = 'assets/skins/sharingan.gif?v=2241';
  let SHAR_BLOB = null;
  let SHAR_BLOB_TRIED = false;
  function sharinganPreload() {
    if (SHAR_BLOB || SHAR_BLOB_TRIED) return;
    SHAR_BLOB_TRIED = true;
    try {
      fetch(SHAR_GIF_URL, { cache: 'force-cache' })
        .then((r) => (r && r.ok ? r.blob() : null))
        .then((b) => { if (b && b.size) SHAR_BLOB = b; })
        .catch(() => { /* 실패하면 그냥 URL 로 재생 */ });
    } catch (e) { /* ignore */ }
  }
  function sharinganSrc() {
    if (SHAR_BLOB) {
      try { return URL.createObjectURL(SHAR_BLOB); } catch (e) { /* ignore */ }
    }
    return SHAR_GIF_URL;
  }
  function counterCutClear() {
    CUTIN.timers.forEach((t) => clearTimeout(t));
    CUTIN.timers = [];
    document.querySelectorAll('.cutin .ct-gif').forEach((img) => {
      const s = String(img.getAttribute('src') || '');
      if (s.indexOf('blob:') === 0) { try { URL.revokeObjectURL(s); } catch (e) { /* ignore */ } }
    });
    document.querySelectorAll('.cutin').forEach((n) => n.remove());
    try { document.body.classList.remove('cutin-on'); } catch (e) { /* ignore */ }
    CUTIN.on = false;
  }
  function counterCutPlay(cut, remainMs) {
    try {
      const c = cut || {};
      const ms = Math.max(600, Math.round(Number(remainMs) || Number(c.ms) || SHARINGAN_CUT_MS));
      counterCutClear();
      const el = document.createElement('div');
      el.className = 'cutin cut-sharingan';
      el.dataset.kind = c.type || 'kkut';
      el.dataset.pid = c.pid || '';
      el.setAttribute('role', 'dialog');
      el.setAttribute('aria-label', '역전 개안 — 카운터');
      const feathers = [];
      for (let i = 0; i < 12; i++) {
        feathers.push(`<i class="ct-feather" style="--cx:${Math.round(6 + (i * 37) % 88)}%;--cd:${(i * 97) % 900}ms;--cr:${(i * 53) % 240 - 120}deg;--cs:${(0.6 + (i % 5) * 0.14).toFixed(2)}"></i>`);
      }
      el.innerHTML = `
        <i class="ct-veil"></i>
        <i class="ct-bar t"></i><i class="ct-bar b"></i>
        <div class="ct-stage">
          <div class="ct-frame">
            <img class="ct-gif" src="${sharinganSrc()}" alt="사륜안 각성" draggable="false" decoding="async">
            <i class="ct-speed l"></i><i class="ct-speed r"></i>
            <i class="ct-vig"></i>
            <i class="ct-shock a"></i><i class="ct-shock b"></i>
            <i class="ct-ring"></i>
            <span class="ct-name">${escapeHTML(c.nick || '')}</span>
            <span class="ct-typo">
              <b>COUNTER!</b>
              <em>역전 개안</em>
              <small>${escapeHTML(c.line || (COUNTER_KIND[c.type] || COUNTER_KIND.kkut).tag)}</small>
            </span>
          </div>
        </div>
        ${feathers.join('')}
      `;
      document.body.appendChild(el);
      /* v2.24.1 — 컷인이 떠 있는 동안 뒤 카드 장식은 잠시 멈춘다(움짤 디코딩과 겹치면 가장 버벅인다) */
      try { document.body.classList.add('cutin-on'); } catch (e) { /* ignore */ }
      CUTIN.on = true;
      CUTIN.till = Date.now() + ms;
      CUTIN.last = Object.assign({}, c, { remainMs: ms, seq: ++CUTIN.seq });
      const openAt = Math.round(SHARINGAN_OPEN_MS * (ms / SHARINGAN_CUT_MS));
      CUTIN.timers.push(setTimeout(() => {
        el.classList.add('open');
        try { if (!W.muted) sfx.sharinganOpen(); } catch (e) { /* ignore */ }
      }, openAt));
      /* 결과창이 올라오기 전에 어두운 막부터 걷는다 (움짤이 한 바퀴 돌기 전에 끝난다) */
      CUTIN.timers.push(setTimeout(() => el.classList.add('out'), Math.max(0, ms - 300)));
      CUTIN.timers.push(setTimeout(() => {
        if (el.parentNode) el.parentNode.removeChild(el);
        const im = el.querySelector('.ct-gif');
        const src = im ? String(im.getAttribute('src') || '') : '';
        if (src.indexOf('blob:') === 0) { try { URL.revokeObjectURL(src); } catch (e) { /* ignore */ } }
        try { document.body.classList.remove('cutin-on'); } catch (e2) { /* ignore */ }
        CUTIN.on = false;
      }, ms + 80));
      return true;
    } catch (e) { return false; }
  }

  /* ---------------------------------------------------------
     초특급 승리 연출 — 매우 큰 판 이상 또는 광땡 이상으로 '쇼다운' 승리
     (기권승·다이 승리는 절대 발동하지 않는다)
     --------------------------------------------------------- */
  /** 지금 판의 판돈 등급 — 0 없음 · 1 큰 판 · 2 매우 큰 판 · 3 역대급 올인 */
  function potTierNow() {
    const megaOn = !!(T && T.mega && T.mega.handNo === T.handNo);
    return megaOn ? 3 : fireLevel();
  }

  /**
   * 승리 연출 등급 — 쇼다운으로 실제 승부해 이겼을 때만 (기권승·다이 승리 제외)
   *  2(초특급) : 장땡 이상(장땡·13·18·38광땡)으로 승리  또는  매우 큰 판 이상 + 명승부 대결
   *              (땡vs땡, 땡vs땡잡이, 광땡vs암행어사)
   *  1(큰 판 승리) : 매우 큰 판 이상을 장땡 미만·명승부 아닌 일반 패로 승리
   *  0 : 연출 없음
   */
  function epicWinCheck(res) {
    if (!T || !res) return null;
    if (res.byFold || res.conceal || res.voidHand) return null;      // 기권승·다이 승리·무효판 제외
    const wins = (res.winInfo || []).filter((w) => (w.amt || 0) > 0 && w.pid === VIEW.myId);
    if (!wins.length) return null;
    const hands = res.showHands || [];
    const myHand = hands.find((h) => h.pid === VIEW.myId) || null;
    const handName = wins[0].hand || (myHand && myHand.name) || '';
    const tier = potTierNow();
    const bigPot = tier >= 2;

    const isJangTtaeng = handName === '장땡';
    const isGwangTtaeng = /광땡/.test(handName) || !!(myHand && myHand.kind === 'gwangttaeng');
    const topHand = isJangTtaeng || isGwangTtaeng;                    // 장땡 이상

    const ttaengFight = hands.filter((h) => h.kind === 'ttaeng' || h.kind === 'gwangttaeng').length >= 2;
    const jabiFight = hands.some((h) => h.flag === 'ttaengjabi' && h.value >= 1795)
      && hands.some((h) => h.kind === 'ttaeng');
    const amhaengFight = hands.some((h) => h.flag === 'amhaeng' && h.value >= 1920)
      && hands.some((h) => h.kind === 'gwangttaeng' && h.value < 2000);
    const myeongbattle = ttaengFight || jabiFight || amhaengFight;

    const level = topHand ? 2 : (bigPot && myeongbattle) ? 2 : bigPot ? 1 : 0;
    if (!level) return null;
    return {
      level, tier, bigPot, hand: handName, pot: res.pot || potTotal(),
      topHand, myeongbattle,
      fights: { ttaengFight, jabiFight, amhaengFight },
    };
  }

  function screenFlash() {
    const f = document.createElement('div');
    f.className = 'screenflash';
    document.body.appendChild(f);
    setTimeout(() => f.remove(), 780);
  }

  function epicFirework(felt, k, count, silent) {
    const cx = 16 + Math.random() * 68;
    const cy = 18 + Math.random() * 32;
    const n = count || 24;
    for (let i = 0; i < n; i++) {
      const s = document.createElement('i');
      s.className = 'ewpark' + (k % 2 ? ' b' : '');
      s.style.left = cx + '%';
      s.style.top = cy + '%';
      const ang = (Math.PI * 2 * i) / n + Math.random() * 0.35;
      const dist = 55 + Math.random() * 135;
      s.style.setProperty('--dx', (Math.cos(ang) * dist).toFixed(0) + 'px');
      s.style.setProperty('--dy', (Math.sin(ang) * dist).toFixed(0) + 'px');
      s.style.animationDelay = (Math.random() * 90).toFixed(0) + 'ms';
      s.style.filter = 'hue-rotate(' + Math.floor(Math.random() * 70) + 'deg)';
      felt.appendChild(s);
      setTimeout(() => s.remove(), 1600);
    }
    if (!W.muted && !silent) { if (k === 0) sfx.boom(); else sfx.fire(); }
  }

  let epicLastHand = -1;
  function epicWinFx(info) {
    const felt = $('#felt');
    if (!felt || !info) return;
    if (T && T.handNo === epicLastHand) return;
    if (T) epicLastHand = T.handNo;
    const big = info.level >= 2;
    const tags = [];
    if (info.tier >= 3) tags.push('역대급 올인 판');
    else if (info.bigPot) tags.push('매우 큰 판');
    if (info.topHand) tags.push(info.hand || '장땡 이상');
    if (info.myeongbattle) tags.push(info.fights.amhaengFight ? '광땡 vs 암행어사' : info.fights.jabiFight ? '땡 vs 땡잡이' : '땡 vs 땡');
    tags.push('판돈 ' + fmt(info.pot) + '쩐');
    const el = document.createElement('div');
    el.className = (big ? 'epicwin' : 'winfx') + (info.tier >= 3 ? ' mega' : '');
    el.innerHTML = `<b>${big ? '초특급 승리!' : '큰 판 승리!'}</b><small>${escapeHTML(tags.join(' · '))}</small>`;
    felt.appendChild(el);
    const bursts = big ? 4 : 1;
    for (let i = 0; i < bursts; i++) {
      setTimeout(() => { if (felt.isConnected) epicFirework(felt, i, big ? 24 : 12, big); }, i * 250);
    }
    if (big) {
      screenFlash();
      setTimeout(() => flashBoard('gold'), 40);
      setTimeout(() => flashBoard('red'), 260);
      setTimeout(() => flashBoard('gold'), 520);
      shakeFelt('strong');
      if (!W.muted) sfx.winEpic();
      try { if (navigator.vibrate) navigator.vibrate([0, 70, 50, 110, 60, 170]); } catch (e) { /* ignore */ }
    } else {
      flashBoard('gold');
      shakeFelt('soft');
      if (!W.muted) sfx.winBig();
      try { if (navigator.vibrate) navigator.vibrate(80); } catch (e) { /* ignore */ }
    }
    setTimeout(() => el.classList.add('out'), big ? 2400 : 1800);
    setTimeout(() => el.remove(), big ? 2950 : 2300);
  }

  /* ---------------------------------------------------------
     타이머 표시 루프
     --------------------------------------------------------- */
  function tickLoop() {
    if (TIMER.kind) {
      const pct = timerPct();
      const sec = Math.ceil(timerLeftSec());
      if (TIMER.kind === 'check') {
        const n = $('#checkNum');
        if (n) n.textContent = sec;
      } else if (TIMER.kind === 'choice') {
        const n = $('#choiceNum');
        if (n) n.textContent = sec;
      } else if (TIMER.kind === 'next') {
        const c = $('#rcCount');
        if (c) c.textContent = sec > 0 ? `${sec}초 뒤 다음 판` : '';
      } else {
        const f = $('#turnFill');
        const meter = $('#turnMeter');
        if (f && meter && !meter.hidden) {
          f.style.width = pct.toFixed(2) + '%';
          const num = $('#turnNum');
          if (num) num.textContent = sec;
          /* 마지막 몇 초 — 주황·빨강으로 강조 */
          meter.classList.toggle('hot', pct <= 25 || sec <= 3);
        }
        const el = TIMER.id ? (TIMER.id === VIEW.myId ? null : seatMap.get(TIMER.id)) : null;
        if (el && el.querySelector('.seat-timer i')) el.querySelector('.seat-timer i').style.width = pct + '%';
      }
    }
    requestAnimationFrame(tickLoop);
  }

  function setTimer(kind, id, ms, total) {
    TIMER.kind = kind;
    TIMER.id = id;
    TIMER.ms = ms;
    TIMER.total = total || TIMER.total || 10000;
    TIMER.at = performance.now();
    if (kind !== 'check' && kind !== 'next') TIMER.total = Math.max(TIMER.total, ms);
  }
  function clearTimer(kind) {
    if (kind && TIMER.kind !== kind) return;
    TIMER.kind = null; TIMER.id = null; TIMER.ms = 0;
  }

  /* ---------------------------------------------------------
     엔진 진행 (연습모드 = solo, 방장 = host)
     --------------------------------------------------------- */
  const CHECK_SEC = 5;
  const OPEN_SEC = 5;
  const COMBO_SEC = 5;
  const MAX_CARRY = 30;

  function pushHands() {
    if (VIEW.role !== 'host') return;
    for (const p of T.players) {
      if (p.isBot) continue;
      if (p.id === VIEW.myId) continue;
      Net.sendDirect(p.id, { t: 'hand', handNo: T.handNo, cards: p.cards, sel: p.sel, open: p.open });
    }
  }

  let stateRev = 0;
  let stateRevRoom = '';
  let stateRevSeen = 0;
  /* v2.18.1 — 상태 패킷 경량화
     ① 매 턴 통째로 보내던 스냅샷에서 기본값(0·false·null) 필드를 뺐다(받는 쪽 newPlayer 가 같은 기본값을 깐다)
     ② 90ms 안에 여러 번 부르면 마지막 한 번만 — 연출이 이어지는 구간에서 같은 상태를 네댓 번 보내지 않는다
     ③ 기록 로그는 화면에 보이는 만큼(12줄)만 싣는다 */
  let pubStateTimer = 0;
  let pubStateAt = 0;
  const PUB_STATE_GAP = 90;
  const PUB_LOG_KEEP = 12;
  function publishState(now) {
    if (VIEW.role !== 'host') return;
    const wait = now ? 0 : Math.max(0, PUB_STATE_GAP - (Date.now() - pubStateAt));
    if (pubStateTimer) clearTimeout(pubStateTimer);
    if (!wait) { flushState(); return; }
    pubStateTimer = setTimeout(() => { pubStateTimer = 0; flushState(); }, wait);
  }
  function flushState() {
    if (VIEW.role !== 'host' || !T) return;
    pubStateAt = Date.now();
    const snap = {
      t: 'state', rev: ++stateRev,
      handNo: T.handNo, mode: T.mode, phase: T.phase, base: T.base, round: T.round,
      highestBet: T.highestBet, raises: T.raises, turnId: T.turnId,
      revealAll: T.revealAll || undefined, result: T.result || undefined,
      log: T.log.slice(-PUB_LOG_KEEP),
      carry: !!T.carry || undefined, carryNo: T.carryNo || undefined, concealWin: !!T.concealWin || undefined,
      dealer: T.dealer, winnerId: T.lastWinnerId || undefined,
      mega: T.mega ? Object.assign({}, T.mega) : undefined,
      hits: (T.hits && T.hits.handNo === T.handNo) ? { handNo: T.hits.handNo, list: T.hits.list } : undefined,
      players: T.players.map((p) => statePlayerOf(p)),
    };
    Net.sendRoom(snap);
  }
  /** 상태 스냅샷에 실을 자리 하나 — 기본값은 빼고 바뀐 값만 */
  function statePlayerOf(p) {
    const o = {
      id: p.id, nick: p.nick, chips: p.chips, committed: p.committed, roundCommitted: p.roundCommitted,
      /* v2.19.1 — 카드 수(n)를 따로 싣는다.
         Firebase RTDB 는 배열 끝의 null 을 지워 저장하므로(예: [카드, null] → [카드]),
         덮인 카드를 null 로 가린 배열만 보내면 받는 쪽 카드 수가 줄어 내 패가 사라진다. */
      n: p.cards.length || undefined,
      cards: stateCardsOf(p),
    };
    if (p.folded) o.folded = true;
    if (p.allIn) o.allIn = true;
    if (p.acted) o.acted = true;
    /* v2.20.0 — 이번 판에 한 액션 횟수·마지막 액션 — 참가자 화면의 온라인 액션 연출 감지용 */
    const haN = Array.isArray(p.handActs) ? p.handActs.length : 0;
    if (haN) { o.ha = haN; o.hk = p.handActs[haN - 1]; }
    if (p.sel != null) o.sel = p.sel;
    if (p.winner) o.winner = true;
    if (p.showHand) o.showHand = p.showHand;
    if (p.sitOut) o.sitOut = true;
    o.profit = profitOf(p);
    if (p.isAdmin) o.isAdmin = true;
    const st = Math.max(0, Math.round(Number(p.streak) || 0));
    if (st) o.streak = st;
    const skin = cardSkinOfPlayer(p);
    if (skin && skin !== 'cs0') o.cardSkin = skin;      /* 기본 스킨(cs0)은 빼고 보낸다 */
    if (p.hw) o.hw = p.hw | 0;
    if (p.hd) o.hd = p.hd | 0;
    if (p.revealed) o.revealed = true;
    if (p.open != null) o.open = p.open;
    if (p.finalMode) o.finalMode = true;
    if (p.revN) o.revN = p.revN || 0;
    /* 관전자·참가자 모두 깨어난 카드만 — 쇼다운 카드도 뒤집힌 만큼만 보낸다 */
    if (p.finalMode && p.final && !T.concealWin) {
      o.final = [(p.revN >= 1 ? p.final[0] : null), (p.revN >= 2 ? p.final[1] : null)];
      o.fn = 2;      /* v2.19.1 — 쇼다운 최종 패도 항상 2장으로 복원한다(끝 null 이 지워져도) */
    }
    return o;
  }

  function sync() {
    renderGame();
    if (VIEW.role === 'host' && T) publishState();
  }

  async function checkPhase(sec, label) {
    T.phase = 'check';
    sync();
    const ms = sec * 1000;
    setTimer('check', null, ms, ms);
    if (label !== false) showCheck();
    const end = performance.now() + ms;
    const iv = setInterval(() => { setTimer('check', null, Math.max(0, end - performance.now()), ms); }, 200);
    await sleep(ms);
    clearInterval(iv);
    hideCheck();
    clearTimer('check');
  }

  /* ---- 선(첫 베팅·첫 공개) 정하기 ----
     첫 판은 랜덤, 그 뒤엔 직전 판에서 이긴 사람이 선.
     그 사람이 자리에 없으면 선 다음 생존자가 선을 맡는다. 재경기는 기존 선 유지. */
  function nextDealerIndex() {
    const n = T.players.length;
    if (!n) return -1;
    const wrap = (i) => ((i % n) + n) % n;
    if (T.dealer == null || T.dealer < 0) {
      const first = Math.floor(Math.random() * n);   /* 첫 판 — 선 랜덤 */
      return wrap(first - 1);
    }
    if (T.lastWinnerId) {
      const w = T.players.findIndex((p) => p.id === T.lastWinnerId);
      if (w >= 0) return wrap(w - 1);              /* 직전 판 승자가 선 */
    }
    /* 승자가 나갔거나 파산 — 선 다음 생존자(진행 방향 유지) */
    for (let k = 2; k <= n + 1; k++) {
      const i = wrap(T.dealer + k);
      const p = T.players[i];
      if (p && !p.sitOut) return wrap(i - 1);
    }
    return T.dealer;
  }

  function firstPlayerIdx() {
    if (!T || !T.players.length || T.dealer == null || T.dealer < 0) return -1;
    return ((T.dealer + 1) % T.players.length + T.players.length) % T.players.length;
  }

  function nextActorIdx(from) {
    if (!T || !T.players) return -1;
    const n = T.players.length;
    for (let k = 1; k <= n; k++) {
      const i = (from + k) % n;
      const p = T.players[i];
      /* 올인(쩐 0)인 사람에게는 턴이 돌아가지 않는다 */
      if (p && !p.folded && !p.allIn && p.chips > 0) return i;
    }
    return -1;
  }

  function roundDone() {
    const inHand = T.players.filter((p) => !p.folded);
    if (inHand.length <= 1) return true;
    const actors = inHand.filter((p) => !p.allIn && p.chips > 0);
    if (!actors.length) return true;
    return actors.every((p) => p.acted && p.roundCommitted >= T.highestBet);
  }

  /* ---- 누적 손익 순위 (순위표와 같은 기준: profitOf) ---- */
  function profitRankOf(p) {
    if (!T || !p) return 99;
    const rows = T.players.map((q) => ({ id: q.id, d: profitOf(q), nick: q.nick }))
      .sort((a, b) => b.d - a.d || String(a.nick).localeCompare(String(b.nick)));
    const i = rows.findIndex((r) => r.id === p.id);
    return i < 0 ? 99 : i + 1;
  }

  /* v2.20.0 — 역대급 올인 연출을 방장·참가자 공용으로 분리 */
  function megaAllInFx(p, info) {
    const o = info || {};
    const nick = o.nick || (p && p.nick) || '';
    const rank = Number(o.rank) || 1;
    const amt = Number(o.amt) || 0;
    bigBanner('역대급 올인!', `${nick} · 손익 ${rank}위 · ${fmt(amt)}쩐 전부`, 'mega');
    flashBoard('rainbow');
    sfx.megaAllIn();
    shakeFelt('strong');
    const potEl = $('#potBox');
    if (potEl) {
      potEl.classList.remove('megaburst');
      void potEl.offsetWidth;
      potEl.classList.add('megaburst');
      setTimeout(() => potEl.classList.remove('megaburst'), 1100);
      for (let i = 0; i < 18; i++) sparkAt(potEl, i);
    }
  }
  /* ---- 손익 1·2위의 올인 — '매우 큰 판'보다 한 단계 더 큰 초특급 연출 ---- */
  function megaAllIn(p, rank, amt) {
    T.mega = { handNo: T.handNo, pid: p.id, nick: p.nick, amt, rank, at: Date.now() };
    megaAllInFx(p, T.mega);
    logSys(`${p.nick} 올인 — 손익 ${rank}위 · 초특급 판`);
  }

  /** 상대 성향 기록 — 판단에 쓰는 건 액션 횟수뿐이다 */
  function noteTell(p, key) {
    if (!p) return;
    if (!p.hist) p.hist = { acts: 0, raises: 0, calls: 0, checks: 0, folds: 0, allins: 0, big: 0 };
    const h = p.hist;
    h.acts++;
    if (key === 'die') h.folds++;
    else if (key === 'check') h.checks++;
    else if (key === 'call') h.calls++;
    else {
      h.raises++;
      if (key === 'allin') h.allins++;
      if (key === 'max' || key === 'allin' || key === 'half' || key === 'ddadang') h.big++;
    }
  }

  function applyAction(p, key) {
    const legal = SD.legalActions(p, ctxOf(p));
    const a = legal[key];
    if (!a || !a.enabled) return false;
    const who = p.nick;
    if (key === 'die' && (p.allIn || p.chips <= 0)) {
      /* 올인한 사람은 다이로 사라지지 않는다 — 더 큰 추가 베팅이 와도 쇼다운까지 남는다.
         (다이 요청은 '체크'와 같게 처리해 판이 막히지 않게 한다) */
      if (!Array.isArray(p.roundActs)) p.roundActs = [];
      p.roundActs.push('check');
      p.acted = true;
      noteTell(p, 'check');
      logSys(`${p.nick} 올인 — 쇼다운까지 남습니다`);
      return true;
    }
    /* AI가 읽는 상대 성향 — 베팅 액션만 기록(비공개 패·금액은 저장하지 않는다) */
    noteTell(p, key);
    if (key === 'die') {
      p.folded = true;
      logRow(who, '다이', '', p.id === VIEW.myId ? 'me' : '');
      callout(p, 'die');
      sfx.fold();
    } else if (key === 'check') {
      logRow(who, '체크', '', p.id === VIEW.myId ? 'me' : '');
      callout(p, 'check', '', 0);
      sfx.chip();
    } else {
      const pay = Math.min(a.cost, p.chips);
      const willAllIn = p.chips - pay <= 0 || key === 'allin';
      const rankNow = profitRankOf(p);
      const bigEnough = key === 'allin' || key === 'max' || pay >= Math.max(1, T.base) * 2;
      const mega = willAllIn && bigEnough && rankNow >= 1 && rankNow <= 2;
      p.chips -= pay;
      p.committed += pay;
      p.roundCommitted += pay;
      const allin = p.chips <= 0;
      if (allin) p.allIn = true;
      const label = SD.ACTION_LABELS[key][0];
      logRow(who, label + (allin && key !== 'allin' ? ' 올인' : ''), '+' + fmt(pay), p.id === VIEW.myId ? 'me' : '');
      const ratio = pay / Math.max(1, T.base);
      /* 베팅 이름 그대로 — 금액이 클수록 더 화려하게 */
      const power = (key === 'allin') ? 3
        : key === 'max' ? 3
          : key === 'ddadang' ? 2
            : key === 'half' ? 2
              : allin ? 3
                : ratio >= 3 ? 2 : ratio >= 1.4 ? 1 : 0;
      callout(p, allin && key !== 'allin' ? 'allin' : key, '+' + fmt(pay), power);
      flyChips(p, pay, mega ? 4 : power);
      if (mega) megaAllIn(p, rankNow, pay);
      else if (power >= 3) { sfx.big(); sfx.boom(); shakeFelt('soft'); }
      else if (power === 2) { sfx.big(); }
      else if (power === 1) sfx.chips();
      else sfx.chip();
    }
    if (a.level > T.highestBet) {
      T.highestBet = a.level;
      T.raises++;
      T.players.forEach((q) => { if (q !== p) q.acted = false; });
    }
    if (!Array.isArray(p.roundActs)) p.roundActs = [];
    p.roundActs.push(key);
    if (!Array.isArray(p.handActs)) p.handActs = [];
    p.handActs.push(key);
    p.acted = true;
    return true;
  }
  function doAct(p, ms, legal, autoKey) {
    if (VIEW.role === 'solo' && p.isBot) {
      setTimer('turn', p.id, ms, ms);
      const end = performance.now() + ms;
      const iv = setInterval(() => setTimer('turn', p.id, Math.max(0, end - performance.now()), ms), 300);
      return sleep(1500 + Math.random() * 1300).then(() => {
        clearInterval(iv);
        return SD.aiChoose(p, ctxOf(p));
      });
    }
    return new Promise((resolve) => {
      let done = false;
      const finish = (key) => {
        if (done) return;
        done = true;
        clearInterval(iv);
        clearTimeout(to);
        ACT = null;
        setTimer('turn', p.id, ms, ms);
        resolve(key);
      };
      const end = performance.now() + ms;
      setTimer('turn', p.id, ms, ms);
      let turnSent = -1;
      const iv = setInterval(() => {
        const left = Math.max(0, end - performance.now());
        setTimer('turn', p.id, left, ms);
        /* v2.18.1 — 400ms 마다 쏘던 남은 시간을 1초 단위로 (받는 쪽이 스스로 보간) */
        const sec9 = Math.ceil(left / 1000);
        if (VIEW.role === 'host' && sec9 !== turnSent) {
          turnSent = sec9;
          Net.sendRoom({ t: 'timer', kind: 'turn', id: p.id, ms: Math.round(left), total: ms });
        }
      }, 400);
      const to = setTimeout(() => finish(autoKey), ms);
      ACT = { pid: p.id, finish, auto: autoKey };
      if (p.id === VIEW.myId) renderGame();
    });
  }

  async function bettingRound(n) {
    if (G.stop || !T) return;
    const tbl = T;
    const dead = () => G.stop || !T || T !== tbl;
    T.phase = 'betting';
    T.round = n;
    T.highestBet = 0;
    T.raises = 0;
    T.players.forEach((p) => { p.roundCommitted = 0; p.acted = false; p.roundActs = []; if (p.chips <= 0) { p.allIn = true; } });
    logSys(`${n}라운드 베팅`);
    sync();
    await sleep(650);
    if (dead()) return;
    if (liveList().length <= 1) return;

    let idx = nextActorIdx(T.dealer);
    if (idx < 0) return;
    T.turnId = T.players[idx].id;
    let guard = 0;
    while (guard++ < 200) {
      if (dead()) return;
      if (liveList().length <= 1) break;
      if (roundDone()) break;
      idx = T.players.findIndex((p) => p.id === T.turnId);
      if (idx < 0) break;
      const p = T.players[idx];
      if (p && p.chips <= 0 && !p.allIn) p.allIn = true;   /* 쩐이 0이면 언제나 올인 취급 */
      if (!p || p.folded || p.allIn || p.chips <= 0) {
        const nx = nextActorIdx(idx);
        if (nx < 0) break;
        T.turnId = T.players[nx].id;
        sync();
        continue;
      }
      if (p.acted && p.roundCommitted >= T.highestBet) {
        const nx = nextActorIdx(idx);
        if (nx < 0) break;
        T.turnId = T.players[nx].id;
        sync();
        continue;
      }
      const legal = SD.legalActions(p, ctxOf(p));
      const autoKey = (p.allIn || p.chips <= 0) ? 'check' : (legal.check ? 'check' : 'die');
      sync();
      const key = await doAct(p, sysTurnMs(), legal, autoKey);
      if (dead()) return;
      const ok = applyAction(p, key && legal[key] && legal[key].enabled ? key : autoKey);
      if (!ok) applyAction(p, autoKey);
      if (!p.acted && (p.allIn || p.chips <= 0)) p.acted = true;   /* 올인은 턴을 잡지 않는다 — 판이 막히지 않게 */
      T.turnId = null;
      sync();
      await sleep(520);
      if (dead()) return;
      const nx = nextActorIdx(idx);
      if (nx < 0) break;
      T.turnId = T.players[nx].id;
    }
    T.turnId = null;
    clearTimer('turn');
    sync();
    await sleep(300);
  }

  function dealCardsToAll(n) {
    for (let k = 0; k < (n || 1); k++) {
      T.players.forEach((p) => {
        if (p.folded) return;          // 다이·관전자에게는 패를 주지 않는다
        if (!T.deck.length) return;
        p.cards.push(T.deck.pop());
      });
    }
    pushHands();
  }

  /* ---- 연출 헬퍼: 반응 · 스파크 · 진동 ---- */
  function zoneOf(p) {
    if (!p) return null;
    return p.id === VIEW.myId ? $('#meZone') : seatMap.get(p.id);
  }

  function shakeFelt(kind) {
    const f = $('#felt');
    if (!f) return;
    const cls = kind === 'strong' ? 'quake' : 'shake';
    f.classList.remove('shake', 'quake');
    void f.offsetWidth;
    f.classList.add(cls);
    setTimeout(() => f.classList.remove(cls), kind === 'strong' ? 620 : 420);
  }

  function sparkAt(el, i) {
    const felt = $('#felt');
    if (!felt || !el) return;
    const r = el.getBoundingClientRect();
    const fr = felt.getBoundingClientRect();
    const cx = r.left + r.width / 2 - fr.left;
    const cy = r.top + r.height / 2 - fr.top;
    const s = document.createElement('i');
    s.className = 'spark';
    const ang = Math.random() * Math.PI * 2;
    const dist = 34 + Math.random() * 96;
    s.style.left = cx + 'px';
    s.style.top = cy + 'px';
    s.style.setProperty('--dx', (Math.cos(ang) * dist).toFixed(1) + 'px');
    s.style.setProperty('--dy', (Math.sin(ang) * dist).toFixed(1) + 'px');
    s.style.animationDelay = (i * 22) + 'ms';
    felt.appendChild(s);
    setTimeout(() => s.remove(), 900);
  }

  const REACT = {
    cheer: { e: ['🎉', '🔥', '😆', '👏', '💥'], t: '기세 좋다!' },
    big: { e: ['🎊', '🔥', '😱', '💥', '🏆', '✨'], t: '터졌다!' },
    sigh: { e: ['😩', '💧', '😞', '🙄', '😮‍💨'], t: '아쉽다…' },
    special: { e: ['⚡', '👑', '🎯', '💫', '🌀'], t: '특수패 적중!' },
  };

  function react(p, kind) {
    const el = zoneOf(p);
    if (!el) return;
    const cfg = REACT[kind] || REACT.cheer;
    el.querySelectorAll('.reactb').forEach((n) => n.remove());
    const d = document.createElement('div');
    d.className = 'reactb ' + kind;
    d.innerHTML = `<span class="re-emoji">${cfg.e[Math.floor(Math.random() * cfg.e.length)]}</span>`
      + `<span class="re-txt">${cfg.t}</span>`;
    el.appendChild(d);
    el.classList.remove('hit');
    void el.offsetWidth;
    el.classList.add('hit');
    setTimeout(() => el.classList.remove('hit'), 640);
    setTimeout(() => d.remove(), 1900);
    const n = kind === 'special' ? 10 : kind === 'big' ? 9 : 6;
    for (let i = 0; i < n; i++) sparkAt(el, i);
  }

  function specialFx(p, info) {
    const label = info.type === 'gusa'
      ? (info.meong ? '멍텅구리 구사 적중!' : '구사 적중!')
      : info.type === 'amhaeng' ? '암행어사 — 광땡을 잡았다!' : '땡잡이 — 땡을 잡았다!';
    bigBanner(label, info.sub || '', 'special');
    const felt = $('#felt');
    if (felt) {
      const b = document.createElement('div');
      b.className = 'specialburst';
      felt.appendChild(b);
      setTimeout(() => b.remove(), 1600);
    }
    flashBoard('violet');
    setTimeout(() => flashBoard('gold'), 130);
    sfx.specialHit();
    shakeFelt('strong');
    react(p, 'special');
    const zel = zoneOf(p);
    if (zel) {
      glowZone(zel, 'specialflash', 2200);
      for (let i = 0; i < 18; i++) sparkAt(zel, i);
    }
    if (info.captive) {
      react(info.captive, 'sigh');
      const ce = zoneOf(info.captive);
      if (ce) for (let i = 0; i < 8; i++) sparkAt(ce, i);
    }
    logSys(`${p.nick} · ${label}`);
  }

  /* ---- 쇼다운: 선부터 한 명씩 공개 ---- */
  function revealOrder() {
    const n = T.players.length;
    const start = (((T.dealer == null ? 0 : T.dealer) + 1) % n + n) % n;
    const order = [];
    for (let k = 0; k < n; k++) {
      const p = T.players[(start + k) % n];
      if (p && !p.folded) order.push(p);
    }
    return order;
  }

  async function showdown() {
    if (G.stop || !T) return 'stop';
    const tbl = T;
    const dead = () => G.stop || !T || T !== tbl;
    scrollBoardTop();
    T.phase = 'showdown';
    T.turnId = null;
    T.hits = null;      /* 특수패 최종 판정 — 전원 공개 뒤에만 채운다 */
    clearTimer();
    T.players.forEach((p) => {
      p.showHand = '';
      p.revealed = false;
      p.revN = 0;
      p.finalMode = false;
      p.final = null;
    });
    T.players.forEach((p) => {
      if (!p.folded && p.cards.length === 3 && p.sel == null) p.sel = SD.autoExclude(p.cards);
    });
    // 공개할 최종 조합 2장만 골라둔다(3장째·버린 장은 영원히 비공개)
    T.players.forEach((p) => {
      if (p.folded || p.cards.length < 2) { p.final = null; p.finalMode = false; return; }
      const pair = p.cards.length === 3
        ? p.cards.filter((_, i) => i !== (p.sel == null ? SD.autoExclude(p.cards) : p.sel))
        : p.cards.slice(0, 2);
      p.final = [pair[0], pair[1]];
      p.finalMode = true;
      p.revN = 0;
    });
    sync();
    if (!W.muted) sfx.drum();
    bigBanner('패 공개', T.carry ? '재경기 — 이월된 판돈 ' + fmt(potTotal()) + '쩐' : '선부터 한 장씩 공개합니다');
    await sleep(820);

    const live = T.players.filter((p) => !p.folded);
    const full = live.map((p) => ({ p, h: SD.handFor(p) })).filter((x) => x.h);
    SD.applyConditionals(full);
    const gusaHand = SD.gusaTrigger(full);
    const gusaPlayer = gusaHand ? ((full.find((x) => x.h === gusaHand) || {}).p || null) : null;
    const order = revealOrder();
    let bestShownBase = -1;   // 이미 공개된 앞 사람들의 최고 기본 패 값 (끗 비교용)

    /* 순차 공개 — 이 단계에서는 카드와 그 사람의 족보명만 보여준다.
       땡잡이·암행어사·구사 같은 특수패의 '적중' 여부는 아직 안 깐 뒷사람의 패를
       추측하게 만들므로, 전원 공개가 끝난 뒤에 한꺼번에 판정한다. */
    for (const p of order) {
      if (dead()) return 'stop';
      // ① 두 장을 거두고 ② 첫 장 뒤집기 ③ 두번째 장 뒤집기 ④ 족보명
      p.finalMode = true;
      p.revN = 0;
      sync();
      await sleep(320);
      p.revN = 1;
      sync();
      sfx.flip();
      await sleep(620);
      p.revN = 2;
      sync();
      sfx.flip();
      await sleep(520);
      pushHands();
      sync();
      const mine = SD.handFor(p);
      if (mine) p.showHand = mine.name;
      sync();
      await sleep(150);

      const grade = handGrade(mine);

      // ② 패가 뒤집히는 순간 — 이 사람의 카드는 이미 다 까졌으니 섯다/반짝임은 그대로
      if (grade === 'ttaeng') {
        sdShowFx(p, mine);
        await sleep(640);
      } else if (grade === 'middle') {
        shineShowFx(p, mine);
        await sleep(400);
      } else if (!(mine && mine.flag)) {
        // ③ 끗 패 — 이미 공개된 사람들과만 비교한 가벼운 반응 (뒷사람 패는 보지 않는다)
        if ((mine ? mine.baseValue : -1) >= bestShownBase) { react(p, 'cheer'); sfx.cheer(); }
        else { react(p, 'sigh'); sfx.sigh(); }
        await sleep(200);
      }
      /* 특수패(땡잡이·암행어사·구사)는 여기서 아무 판정도 하지 않는다 — 카드·족보명만 */
      if (mine && !mine.flag && mine.baseValue > bestShownBase) bestShownBase = mine.baseValue;
      await sleep(320);
    }

    sync();
    await sleep(240);

    /* ---- 전원 공개 완료 — 이제 최종 판정 ----
       땡/광땡을 잡았는지, 구사 재경기가 성립하는지는 모든 패가 까진 뒤에만 계산·연출한다 */
    const hits = [];
    for (const p of order) {
      const x = full.find((y) => y.p === p);
      if (!x) continue;
      const h = x.h;
      if (h.flag === 'amhaeng' && h.value >= 1920) {
        const cap = full.find((y) => y.p !== x.p && y.h.kind === 'gwangttaeng' && y.h.value < 2000);
        hits.push({ pid: x.p.id, type: 'amhaeng', sub: '상대 광땡을 잡았습니다', captive: cap ? cap.p.id : null });
      } else if (h.flag === 'ttaengjabi' && h.value >= 1795) {
        const cap = full.find((y) => y.p !== x.p && y.h.kind === 'ttaeng');
        hits.push({ pid: x.p.id, type: 'ttaengjabi', sub: '상대 땡을 잡았습니다', captive: cap ? cap.p.id : null });
      } else if (h.flag === 'gusa' && gusaHand && gusaPlayer && x.p === gusaPlayer) {
        hits.push({ pid: x.p.id, type: 'gusa', meong: h.gusaType === 'meong', sub: '판을 다시 엎습니다', captive: null });
      }
    }
    if (hits.length) {
      /* 같은 판정을 게스트 화면도 같은 순간에 재생하도록 상태에 실어 보낸다 */
      T.hits = { handNo: T.handNo, list: hits };
      sync();
      for (const hit of hits) {
        if (dead()) return 'stop';
        const xp = byId(hit.pid);
        if (!xp) continue;
        if (hit.pid === VIEW.myId) noteSpecialHit(hit.type, hit.meong);
        const capP = hit.captive ? byId(hit.captive) : null;
        specialFx(xp, { type: hit.type, meong: !!hit.meong, sub: hit.sub, captive: capP });
        await sleep(820);
      }
    }

    if (gusaHand) {
      if (T.carryNo < MAX_CARRY) {
        bigBanner(gusaHand.gusaType === 'meong' ? '멍텅구리 구사!' : '구사!', '판돈 ' + fmt(potTotal()) + '쩐을 그대로 재경기로 이월');
        flashBoard('gold');
        sfx.special();
        sfx.boom();
        logSys(`구사 발생 (${gusaHand.name}) — 판돈 ${fmt(potTotal())}쩐 이월`);
        await sleep(2100);
        /* v2.24.0 — 사륜안 카운터 판정용: 이 재경기가 구사로 엎인 판인지 */
        T.carryKind = 'gusa';
        return 'gusa';
      }
      logSys('재경기 한도 도달 — 판돈을 돌려줍니다');
      T.players.forEach((p) => { p.chips += p.committed; p.committed = 0; });
      pushHands();
      sync();
      await sleep(1200);
      finishHand({ list: [], payout: new Map(), startChips: {}, pot: 0, winInfo: [], byFold: true, voidHand: true });
      return 'done';
    }

    const startChips = {};
    T.players.forEach((p) => { startChips[p.id] = (T._startChips && T._startChips[p.id]) || 0; });
    const res = SD.computePayouts(T.players, full);
    const tieWin = res.winInfo.filter((w) => w.tied);
    if (tieWin.length && T.carryNo < MAX_CARRY) {
      const tiedIds = [...new Set(tieWin.map((w) => w.pid))];
      const names = tiedIds.map((id) => (byId(id) ? byId(id).nick : '?')).join(', ');
      /* 같은 패(동점)를 낸 사람들끼리만 재경기 — 그보다 낮은 패는 다이처럼 관전 */
      const out = T.players.filter((p) => !p.folded && !tiedIds.includes(p.id));
      out.forEach((p) => { p.folded = true; p.sitOut = true; logSys(`${p.nick} 관전 — 같은 패 동점자만 재경기`); });
      const pot = fmt(potTotal());
      bigBanner('무승부!', `${names} 같은 족보 — 판돈 ${pot}쩐 이월` + (out.length ? ' · 나머지 관전' : ''), 'draw');
      flashBoard('red');
      sfx.boom();
      sfx.sigh();
      shakeFelt('strong');
      logSys(`같은 족보 무승부 (${names}) — 판돈 ${pot}쩐 이월 · 재경기 ${names}`);
      /* v2.24.0 — 사륜안 카운터 판정용: 이 재경기가 무승부로 이월된 판인지 */
      T.carryKind = 'tie';
      sync();
      await sleep(2100);
      return 'tie';
    }
    if (tieWin.length) logSys('재경기 한도 도달 — 판돈을 나눕니다');

    const { payout } = res;
    T.players.forEach((p) => {
      const amt = payout.get(p) || 0;
      if (amt > 0) { p.chips += amt; p.winner = true; }
    });
    pushHands();
    sync();

    const best = full.reduce((a, b) => (b.h.value > (a ? a.h.value : -1) ? b : a), null);
    /* 최고 패 연출은 '내가 이긴 판'에서만 — 관전자는 제3자 시점으로 본다.
       진 판에서는 승리 연출(플래시·팡파레·배너)을 내지 않고 결과 카드에서 승자를 알린다. */
    const selfNow = selfResultOf(res);
    if (best) {
      const h = best.h;
      const kind = h.kind === 'gwangttaeng' ? 'gold' : (h.kind === 'ttaeng' || h.kind === 'special') ? 'red' : '';
      if (kind && (selfNow.kind === 'win' || selfNow.kind === 'spec' || selfNow.kind === 'draw')) {
        flashBoard(kind);
        if (selfNow.kind === 'win' || selfNow.kind === 'spec') sfx.big();
        bigBanner(h.name + '!', h.sub);
        await sleep(1100);
      }
    }

    finishHand({
      list: full, payout, startChips, pot: potTotal(),
      showHands: full.map((x) => ({ pid: x.p.id, name: x.h.name, kind: x.h.kind, flag: x.h.flag || null, value: x.h.value })),
      winInfo: full.filter((x) => (payout.get(x.p) || 0) > 0).map((x) => ({
        pid: x.p.id, hand: x.h.name, amt: payout.get(x.p) || 0,
        tied: full.filter((y) => (payout.get(y.p) || 0) > 0 && y.h.value === x.h.value).length > 1,
      })),
      byFold: false,
    });
    return 'done';
  }

  async function settleByFold() {
    if (!T || !T.players) return;
    const alive = T.players.filter((p) => !p.folded);
    const startChips = {};
    T.players.forEach((p) => { startChips[p.id] = (T._startChips && T._startChips[p.id]) || 0; });
    if (alive.length !== 1) {
      T.players.forEach((p) => { p.chips += p.committed; p.committed = 0; });
      logSys('모두 다이 — 판돈을 돌려받습니다');
      finishHand({ list: [], payout: new Map(), startChips, pot: 0, winInfo: [], byFold: true, voidHand: true });
      return;
    }
    const w = alive[0];
    const amount = potTotal();
    w.chips += amount;
    w.winner = true;
    /* 기권승 — 남은 승자의 패도 절대 공개하지 않는다. 뒷면 그대로 두고 판돈만 정산. */
    T.concealWin = true;
    T.phase = 'showdown';
    T.players.forEach((p) => {
      p.showHand = '';
      p.final = null;
      p.finalMode = false;
      p.revN = 0;
    });
    pushHands();
    sync();
    if (!W.muted) sfx.drum();
    bigBanner('모두 다이', w.nick + ' 기권승 · 패는 비공개', 'draw');
    await sleep(900);
    logSys(`${w.nick} — 모두 다이, 판돈 ${fmt(amount)}쩐 획득 (패 비공개)`);
    /* 기권승도 내 기준으로 — 내가 가져갔으면 승리, 남이 가져갔으면 패배, 관전자는 제3자 시점 */
    const specNow = VIEW.role === 'spec' || !(T && T.players && T.players.some((p) => p.id === VIEW.myId));
    if (w.id === VIEW.myId) {sfx.win(); bigBanner('승리했습니다!', `기권승 · 판돈 ${fmt(amount)}쩐 · 패 비공개`); }
    else if (specNow) { bigBanner(`${w.nick}님 승리!`, '모두 다이 · 패 비공개'); }
    else {
      /* a211 — 내가 다이해서 남이 기권승을 가져간 판: '죽었습니다.' (관전으로 빠진 사람은 패배 문구) */
      const meNow = myPlayer();
      const foldedOut = !!(meNow && meNow.folded && !meNow.sitOut);
      sfx.lose(); bigBanner(foldedOut ? '죽었습니다.' : '패배했습니다', `승자는 ${w.nick}님 · 모두 다이 · 패 비공개`);
    }
    await sleep(400);
    finishHand({
      list: alive.map((p) => ({ p, h: null })),
      payout: new Map([[w, amount]]),
      startChips, pot: amount,
      winInfo: [{ pid: w.id, hand: '', amt: amount, tied: false }],
      byFold: true, winnerNick: w.nick, conceal: true,
    });
  }

  function finishHand(res) {
    if (!T) return;
    T.phase = 'result';
    T.turnId = null;
    clearTimer();
    if (res.startChips && T._startChips) res.startChips = T._startChips;
    /* a211 — 내가 이 판을 다이로 접었는지 결과에 실어 둔다(결과 창 '죽었습니다.' 판정) */
    const meFold = myPlayer();
    if (res.myFold == null) res.myFold = !!(meFold && meFold.folded && !meFold.sitOut);
    const winners = (res.winInfo || []).filter((w) => (w.amt || 0) > 0);
    T.lastWinnerId = winners.length ? winners[0].pid : null;
    /* a47 — 테이블 안의 연승(모든 플레이어·AI) — 좌석 불꽃 배지가 이 값을 쓴다.
       a211 — 그 판 순이익 1위 단 한 명만 +1, 나머지(2위 이하·패자·다이)는 0으로 리셋.
       동률 1위는 무승부로 보아 연승을 그대로 둔다. 방장이 판정해 방 상태로 모두에게 보낸다. */
    if (!res.voidHand) {
      if (!res.deltas) res.deltas = handProfitMap(res);
      const top = streakTopOf(res);
      T.players.forEach((p) => {
        if (!p) return;
        if (!Object.prototype.hasOwnProperty.call(res.deltas, p.id)) return;   /* 이번 판에 안 앉았던 사람 */
        const cur = Math.max(0, Math.round(Number(p.streak) || 0));
        if (top.top === p.id) p.streak = cur + 1;
        else if (top.tied && top.tops.indexOf(p.id) >= 0) p.streak = cur;
        else p.streak = 0;
      });
    }
    T.result = {
      winInfo: res.winInfo, pot: res.pot, byFold: !!res.byFold, voidHand: !!res.voidHand,
      startChips: res.startChips, winnerNick: res.winnerNick || '', conceal: !!res.conceal,
      showHands: res.showHands || [], deltas: res.deltas || null,
      /* v2.24.0 — 사륜안 카운터 컷인 — 참가자 화면도 같은 순간에 끝나도록 절대 시각(at)을 실어 보낸다 */
      cut: null,
    };
    const me = myPlayer();
    const myWin = res.winInfo.some((w) => w.pid === VIEW.myId);
    /* v2.24.0 — 👁️ 크로마 「우치하 사륜안」 역전 컷인 — 이 스킨 장착자가 카운터 조건으로 이긴 판 */
    const cut = counterCutOf(res);
    if (cut) {
      T.result.cut = { type: cut.type, pid: cut.pid, nick: cut.nick, hand: cut.hand, line: cut.line, label: cut.label, sub: cut.sub, ms: cut.ms, at: cut.at };
      counterCutPlay(cut);
    }
    /* 매우 큰 판 이상·광땡 이상을 쇼다운으로 이겼을 때만 초특급 승리 연출 (기권승 제외) */
    let epicFx = null;
    if (myWin) {
      epicFx = epicWinCheck(res);
      /* 컷인이 도는 동안은 승리 연출을 미뤄 둔다 — 컷인이 끝난 뒤 승리 연출로 이어진다 */
      if (epicFx && !cut) setTimeout(() => epicWinFx(epicFx), 80);
      /* v2.18.0 — 희귀·전설 카드 스킨 승리 이펙트 (무효·무승부 제외) */
      const myTied = (res.winInfo || []).some((w) => w.pid === VIEW.myId && w.tied);
      if (!res.voidHand && !myTied && !cut) setTimeout(() => skinWinFx('win'), 120);
    }
    if (!res.voidHand) {
      const tiedMine = res.winInfo.some((w) => w.pid === VIEW.myId && w.tied);
      /* 승리 순위 — 이번 판을 치른 사람 모두 판수+1, 이긴 사람(무승부 제외) 승수+1 */
      bumpRankCounters(res);
      /* AI 대전 승률 기록 — 최근에 자주 이기면 큰손이 도전해 온다 */
      if (VIEW.role === 'solo') {
        pushAiResult(myWin ? (tiedMine ? 'd' : 'w') : 'l');
      }
      /* 내 전적 — 솔로·보스전·방장 모두 이 한 곳에서 기록한다(참가자는 결과 수신 때).
         승·패·기권승·연승·손익·족보·특수패를 한 판 단위로 누적 */
      if (VIEW.role !== 'guest') {
        const meNow = myPlayer();
        let myH = null;
        try { myH = meNow ? SD.handFor(meNow) : null; } catch (e) { myH = null; }
        recordHandStats(res, {
          start: (res.startChips || {})[VIEW.myId],
          chips: meNow ? meNow.chips : NaN,
          mode: T.mode,
          boss: !!T.boss,
          handNo: T.handNo,
          allIn: !!(meNow && meNow.allIn),
          acts: meNow && Array.isArray(meNow.handActs) ? meNow.handActs.slice() : [],
          emoteN: meNow ? Number(meNow.emoteN) || 0 : 0,
          handName: myH ? myH.name : '',
          handValue: myH ? myH.value : 0,
          oppAllIn: !!(T.players || []).some((p) => p && p.id !== VIEW.myId && p.allIn),
        });
      }
      saveWallet();
      /* 판이 끝날 때마다 업적 확인 + 내 기록을 서버에 올린다(오프라인 순위용) */
      try { announceAchievements(); } catch (e) { /* ignore */ }
      publishLb();
    }
    sync();
    /* 효과음도 내 기준 — 관전자는 승패 효과음을 울리지 않는다 */
    const specMe = VIEW.role === 'spec' || !(T && T.players && T.players.some((p) => p.id === VIEW.myId));
    /* v2.24.0 — 컷인(강제 구경) 뒤로 미루는 마무리 — 결과창·다음 판 타이머·승리 효과음 */
    const tail = () => {
      if (!T) return;
      const showNow = () => {
        if (!T) return;
        if (myWin) { if (!epicFx) sfx.win(); } else if (!res.voidHand && !specMe) sfx.lose();
        /* 보스전 단두대 — 보스 쩐이 0(파산)이 되면 축하 후 홈으로, 내 쩐이 0원이면 패배 후 홈으로.
           연출이 결과 카드에 가리지 않도록 결과 카드는 띄우지 않는다 */
        if (!res.voidHand && T && T.boss) {
          const duel = bossDuelState();
          if (duel) { hideResultCard(); bossDuelFinish(duel, res); return; }
        }
        showResultCard(res, VIEW.role !== 'guest');
        afterHand(res);
      };
      if (cut && myWin) {
        /* 컷인 직후 — 사륜안 링·깃털이 펼쳐지는 걸 잠깐 보여 준 뒤 결과창 */
        if (epicFx) epicWinFx(epicFx); else skinWinFx('win');
        setTimeout(showNow, 640);
        return;
      }
      showNow();
    };
    if (cut) setTimeout(tail, Math.max(0, counterCutRemain(cut)));
    else tail();
  }

  /** 승리 순위 집계 — 판에 들어온 사람 전원 판수+1, 이긴 사람(무승부는 제외) 승수+1 */
  function bumpRankCounters(res) {
    if (!T || !T.players) return;
    const startIds = res && res.startChips && typeof res.startChips === 'object' ? Object.keys(res.startChips) : null;
    const winners = new Set((res && res.winInfo ? res.winInfo : [])
      .filter((w) => (w.amt || 0) > 0 && !w.tied).map((w) => w.pid));
    T.players.forEach((p) => {
      if (startIds && startIds.length && startIds.indexOf(p.id) < 0) return;
      p.hd = (p.hd | 0) + 1;
      if (winners.has(p.id)) p.hw = (p.hw | 0) + 1;
    });
  }

  /* ---------------------------------------------------------
     AI 대전 승률 추적 — 자주 이기면 가끔 1~2위급 큰손이 들어온다
     --------------------------------------------------------- */
  const SHARK_CHANCE = 0.3;
  /* 희귀 등급 등장 — 새 AI가 들어올 때마다 각 6% (테스트에서 강제 지정 가능) */
  let ENTER_FORCE = null;
  function specialRoll() {
    const b = SD.SPECIAL_CHANCE.boss;
    const h = SD.SPECIAL_CHANCE.hermit;
    const r = Math.random();
    if (r < b) return 'boss';
    if (r < b + h) return 'hermit';
    return null;
  }

  function pushAiResult(kind) {
    if (!Array.isArray(W.aiHist)) W.aiHist = [];
    W.aiHist.push(kind);
    if (W.aiHist.length > 10) W.aiHist = W.aiHist.slice(-10);
    saveWallet();
  }

  /** 최근 5판 승수 · 연승 — '자주 이기는 중'인지 판단 */
  function aiHotStreak() {
    const hist = Array.isArray(W.aiHist) ? W.aiHist : [];
    const recent = hist.slice(-5);
    const wins = recent.filter((x) => x === 'w').length;
    let streak = 0;
    for (let i = hist.length - 1; i >= 0; i--) {
      if (hist[i] === 'w') streak++;
      else break;
    }
    return {
      wins, played: recent.length, streak,
      hot: (recent.length >= 3 && wins >= 3) || streak >= 2,
    };
  }

  /** 새 상대 안내·툴팁에 쓰는 짧은 표기 — (등급) + 성향 + 난이도 */
  function aiTag(prof) {
    const st = SD.styleNameOf(prof) || '';
    const lv = SD.aiLevelName(prof) || '';
    const g = SD.gradeNameOf(prof);
    const nm = String((prof && prof.name) || '');
    /* 이름에 이미 등급이 들어 있으면(구룡포 보스·은둔 고수) 또 쓰지 않는다 */
    const showG = g && nm.indexOf(g) < 0;
    return (showG ? g + ' · ' : '') + st + (lv ? ' · ' + lv : '');
  }

  /** 파산한 AI 자리에 새 캐릭터를 앉힌다.
      보유 쩐은 기본적으로 테이블 3위~꼴찌 수준(판돈 인플레 방지).
      플레이어가 최근 자주 이기는 중이면 가끔 1~2위급 큰손 도전자가 들어온다. */
  function replaceBrokeAi(broke) {
    const entered = [];
    /* 새로 들어올 AI도 지금 내 레이팅 대역을 따른다 — 생존자 평균 쩐 + 내보낸 AI 수 */
    const alive = T.players.filter((q) => q.chips > 0);
    const rating = alive.length
      ? SD.ratingOf(alive.reduce((s, q) => s + q.chips, 0) / alive.length, W.aiSent | 0)
      : currentRating();
    const bots = T.players.filter((q) => q.isBot);
    const bn = Math.max(1, bots.length);
    const hot = aiHotStreak();
    const forced = ENTER_FORCE;
    ENTER_FORCE = null;
    let sharkUsed = false;
    let specialUsed = false;
    for (const p of broke || []) {
      const used = T.players.filter((q) => q.id !== p.id).map((q) => q.nick);
      const aliveChips = T.players
        .filter((q) => q.id !== p.id && q.chips > 0)
        .map((q) => q.chips);
      const oldName = p.nick;
      const oldProf = p.prof || SD.AI_POOL[0];
      let prof;
      let money;
      let shark = false;
      let grade = null;
      /* 희귀 등급 판정 — 큰손보다 먼저, 한 번의 입장 처리에 한 명까지 */
      let kind = null;
      if (!specialUsed && !sharkUsed) {
        if (forced === 'boss' || forced === 'hermit') kind = forced;
        else if (!forced) kind = specialRoll();
      }
      if (kind) {
        /* 보스 = 테이블 1위를 넘는 자금 · 은둔 고수 = 꼴찌 이하 소액, 둘 다 최상위 실력 */
        const pick = SD.nextSpecialFor(kind, used, W.recentAi || []);
        prof = SD.specialAiFor(kind, pick, rating);
        money = SD.aiEntryChips(prof, aliveChips, kind === 'boss' ? { boss: true } : { hermit: true });
        prof.bank = money;
        grade = kind;
        specialUsed = true;
      } else if (!sharkUsed && (forced === 'shark' || (hot.hot && Math.random() < SHARK_CHANCE))) {
        /* 큰손 도전자 — 테이블 1~2위급 자금의 강적 */
        const base = SD.nextSharkFor(used.concat(W.recentAi || []));
        prof = SD.aiForRating(base, rating + 250, 1);
        money = SD.aiEntryChips(prof, aliveChips, { shark: true });
        shark = true;
        sharkUsed = true;
      } else {
        const slot = Math.max(0, bots.indexOf(p));
        const t = Math.min(1, (slot + 1) / bn);   /* 자리보다 한 칸 더 센 쪽으로 */
        const base = SD.nextAiFor(oldProf, used, W.recentAi || []);
        prof = SD.aiForRating(base, rating, t);
        money = SD.aiEntryChips(prof, aliveChips, { min: Math.max(1000, (T.base || 1000) * 2) });
      }
      p.nick = prof.name;
      p.prof = prof;
      p.chips = Math.max(1, Math.round(money));
      p.profit = 0;
      p.isBot = true;
      p.showHand = '';
      p.winner = false;
      p.folded = false;
      p.allIn = false;
      p.roundCommitted = 0;
      p.roundActs = [];
      p.shark = shark;
      p.grade = grade;
      T._session[p.id] = p.chips;
      if (oldName) {
        if (!Array.isArray(W.recentAi)) W.recentAi = [];
        W.recentAi.push(oldName);
        if (W.recentAi.length > 8) W.recentAi = W.recentAi.slice(-8);
      }
      logSys(`${oldName} 파산 — ${prof.name}(${aiTag(prof)}) ${fmt(p.chips)}쩐 들고 입장${grade ? (grade === 'boss' ? ' · 보스' : ' · 은둔 고수') : shark ? ' · 큰손' : ''}`);
      entered.push(p);
    }
    saveWallet();
    T.aiBand = SD.bandForRating(rating);
    T.aiRating = Math.round(rating);
    return entered;
  }

  async function afterHand(res) {
    if (G.stop || !T) return;
    // 파산 정리
    const broke = T.players.filter((p) => p.chips <= 0);
    if (VIEW.role === 'solo') {
      if (!T || !T.players) return;
      if (broke.some((p) => p.id === VIEW.myId)) {
        await sleep(1200);
        persistAiRoster();
        W.chips = 0; saveWallet();
        G.stop = true;
        T = null; VIEW.role = null; VIEW.room = null;
        dropReserve();
        goHome();
        notice(bankVal() > 0
          ? '손에 든 쩐을 모두 잃었습니다. 통장에 ' + fmt(bankVal()) + '쩐이 있으니 홈 통장에서 출금해 다시 시작하세요.'
          : '쩐을 모두 잃었습니다. 홈에서 충전하고 다시 시작하세요.');
        return;
      }
      if (broke.length && !RESERVE.on && !T.boss) {
        /* 파산한 AI는 빠지고, 다른 이름의 더 강한 상위 AI가 새로 들어온다.
           새 AI의 보유 쩐은 지금 탁의 생존자(나 포함) 최저~최고 사이에서 정한다. */
        const entered = replaceBrokeAi(broke);
        W.aiSent = (W.aiSent | 0) + broke.length;
        sync();
        if (entered.length) {
          const special = entered.find((q) => q.prof && q.prof.grade);
          const shark = entered.find((q) => q.shark);
          const last = entered[entered.length - 1];
          if (special) {
            /* 아주 가끔 나타나는 보스·은둔 고수 — 전용 배너와 함께 등장 */
            const g = special.prof.grade === 'boss' ? 'boss' : 'hermit';
            G.entryBanner = {
              title: g === 'boss' ? '보스 등장!' : '은둔 고수 등장!',
              sub: `${special.nick} · ${aiTag(special.prof)} · ${fmt(special.chips)}쩐`,
              cls: g,
            };
            toast(`${special.nick} 등장 — ${g === 'boss' ? '보스' : '은둔 고수'} · ${fmt(special.chips)}쩐`);
            sfx.boom();
            setTimeout(() => sfx.special(), 90);
            if (g === 'boss') setTimeout(() => { if (!W.muted) sfx.epic(); }, 200);
          } else if (shark) {
            /* 플레이어가 자주 이기는 중 — 큰손 도전자 등장.
               배너는 결과 카드에 가리지 않게 다음 판 시작 때 띄우고, 지금은 토스트로 알린다 */
            G.entryBanner = { title: '큰손 등장!', sub: `${shark.nick} · ${aiTag(shark.prof)} · ${fmt(shark.chips)}쩐`, cls: 'mega' };
            toast(`큰손 ${shark.nick} 등장 — ${fmt(shark.chips)}쩐`);
            sfx.boom();
            setTimeout(() => sfx.special(), 90);
          } else {
            G.entryBanner = { title: '새 상대 입장', sub: `${last.nick} · ${aiTag(last.prof)} · ${fmt(last.chips)}쩐`, cls: 'special' };
            toast(`${last.nick} 입장 — ${aiTag(last.prof)} · ${fmt(last.chips)}쩐`);
          }
        }
      }
      persistAiRoster();
    } else if (VIEW.role === 'host') {
      for (const p of broke) {
        if (p.id === VIEW.myId) {
          // 방장 파산 → 방 닫기
          await sleep(900);
          closeRoomAsHost();
          return;
        }
        kickFromRoom(p.id, 'bankrupt');
      }
      // 방장 쩐이 0이면 위에서 처리됨
      T.players = T.players.filter((p) => p.id === VIEW.myId || ROOM.players.some((r) => r.id === p.id));
      const remain = T.players.length;
      /* v2.25.2 — 나가기 예약이 켜져 있으면 대기실로 돌아가지 않고 예약 퇴장으로 넘긴다 */
      if (remain < 2 && !RESERVE.on) {
        await sleep(900);
        backToWaiting('상대가 모두 파산했습니다. 새 참가자를 기다립니다.');
        return;
      }
      if (remain >= 2) {
        syncPlayersToRoom();
        syncRoom();
      }
    }
    /* 초대 수락 — 이번 판이 끝난 직후 초대받은 방으로 옮겨 간다 (나가기 예약보다 먼저) */
    if (INVITE.accepted && !G.stop && T) {
      if (G.nextTimer) clearTimeout(G.nextTimer);
      if (G.nextIv) clearInterval(G.nextIv);
      clearTimer('next');
      await sleep(1400);
      if (INVITE.accepted) goToInvite(INVITE.accepted);
      return;
    }
    /* 나가기 예약 — 결과 화면이 뜬 뒤 1초(1000ms) 후, 다음 판이 시작되기 전에 퇴장한다 */
    if (RESERVE.on && !G.stop && T) {
      if (G.nextTimer) clearTimeout(G.nextTimer);
      if (G.nextIv) clearInterval(G.nextIv);
      clearTimer('next');
      const myT = T, myHand = T.handNo, token = RESERVE.token;
      await sleep(RESERVE_LEAVE_MS);
      if (token === RESERVE.token && RESERVE.on && T === myT && T.handNo === myHand && !G.stop && T.phase === 'result') autoLeaveNow();
      return;
    }
    if (VIEW.role === 'guest') {
      setTimer('next', null, 12000, 12000);
      const end = performance.now() + 12000;
      const iv = setInterval(() => setTimer('next', null, Math.max(0, end - performance.now()), 12000), 250);
      setTimeout(() => { clearInterval(iv); clearTimer('next'); }, 12200);
      return;
    }
    // solo / host: 카운트다운 후 자동 다음 판
    G.nextLeft = 12;
    setTimer('next', null, 12000, 12000);
    let nextSent = -1;
    const end = performance.now() + 12000;
    const iv = setInterval(() => {
      setTimer('next', null, Math.max(0, end - performance.now()), 12000);
      const sec9 = Math.ceil(Math.max(0, end - performance.now()) / 1000);
      if (sec9 !== nextSent) { nextSent = sec9; Net.sendRoom({ t: 'timer', kind: 'next', ms: Math.round(Math.max(0, end - performance.now())), total: 12000 }); }
    }, 400);
    clearInterval(G.nextTimer);
    G.nextTimer = setTimeout(() => {
      clearInterval(iv);
      clearTimer('next');
      if (!G.stop) startNextHand();
    }, 12100);
    G.nextIv = iv;
  }

  function nextHandNow() {
    if (G.nextTimer) clearTimeout(G.nextTimer);
    if (G.nextIv) clearInterval(G.nextIv);
    clearTimer('next');
    /* 초대를 수락해 둔 상태면 다음 판 대신 초대받은 방으로 간다 */
    if (INVITE.accepted) { goToInvite(INVITE.accepted); return; }
    /* '다음 판'을 직접 누르면 나가기 예약은 취소된다 */
    if (RESERVE.on) { dropReserve(); renderReserve(); }
    startNextHand();
  }

  async function startNextHand() {
    if (G.stop) return;
    hideResultCard();
    if (VIEW.role === 'host' && ROOM.status !== 'playing') return;
    /* 기다리던 중도 참가자를 새 판에 앉힌다 — 딜링 전에 자리·쩐이 정해진다 */
    if (VIEW.role === 'host') promoteQueue();
    await runHand(false);
  }

  async function runHand(carry) {
    if (G.stop || !T) return;
    /* v2.24.0 — 사륜안 스킨이 앉아 있으면 각성 움짤을 미리 받아 둔다(카운터 컷인 대비) */
    try { if ((T.players || []).some((p) => cardSkinOfPlayer(p) === SHARINGAN_SKIN)) sharinganPreload(); } catch (e) { /* ignore */ }
    const tbl = T;
    const dead = () => G.stop || !T || T !== tbl;
    if (!carry) {
      const startChips = {};
      T.players.forEach((p) => { startChips[p.id] = p.chips; });
      T._startChips = startChips;
      T.carry = false;
      T.carryNo = 0;
    } else {
      T.carry = true;
      T.carryNo++;
      /* v2.25.0 — 3차 재경기가 성사된 순간에 전설 「삼연재경」 (내가 그 재경기에 남아 있을 때만)
         1·2차도 최다 기록에 남겨 업적 진행도(2/3)가 보인다 */
      if (T.carryNo >= 1) {
        const mp = myPlayer();
        if (mp && !mp.folded) noteRematchStreak(T.carryNo);
      }
    }
    T.handNo++;
    T.result = null;
    T.revealAll = false;
    T.concealWin = false;
    hideResultCard();
    hideChoice();
    scrollBoardTop();
    if (G.entryBanner) {
      const eb = G.entryBanner;
      G.entryBanner = null;
      setTimeout(() => { if (T) bigBanner(eb.title, eb.sub, eb.cls); }, 650);
    }
    if (JJ.on) jjogiClose();
    clearTimer();
    MY.announced = null;
    if (!carry) clearSpecialPending();
    T.mega = null;
    T.hits = null;
    T.players.forEach((p) => {
      const sit = !!carry && p.folded;   // 재경기에서 다이한 사람은 관전(패·베팅 제외)
      p.cards = [];
      p.folded = sit;
      p.sitOut = sit;
      p.allIn = false;
      p.acted = false;
      p.roundCommitted = 0;
      p.roundActs = [];
      p.handActs = [];
      p.emoteN = 0;
      p.sel = null;
      p.open = null;
      p.pick = null;
      p.locked = false;
      p.revealed = false;
      p.revN = 0;
      p.final = null;
      p.finalMode = false;
      p.winner = false;
      p.showHand = '';
      p.shark = false;
    });
    T.log = [];
    T.phase = 'deal';
    const sitNames = T.players.filter((p) => p.sitOut).map((p) => p.nick);

    if (!carry) {
      T.base = SD.baseStakeFor(T.players.map((p) => p.chips));
      T.dealer = nextDealerIndex();
      /* v2.24.0 — 새 판: 재경기 원인이 된 카운터(구사·무승부) 기록도 지운다 */
      T.carryKind = '';
      logSys(`── ${T.handNo}판 · ${T.mode}장 패방 · 기준 ${fmt(T.base)}쩐 ──`);
      T.players.forEach((p) => {
        p.committed = 0;
        const ante = Math.min(T.base, p.chips);
        p.chips -= ante;
        p.committed += ante;
        if (p.chips <= 0) p.allIn = true;
      });
    } else {
      logSys(`── 재경기 ${T.carryNo} · 이월 판돈 ${fmt(potTotal())}쩐 ──`);
      if (sitNames.length) logSys(`${sitNames.join(', ')} 관전 — 생존자만 재경기`);
    }
    T.deck = SD.shuffle(SD.makeDeck());
    T.highestBet = 0;
    T.raises = 0;
    T.round = 0;
    lastFireLvl = fireLevel();

    // ① 처음 2장을 한 번에 (관전자는 제외)
    if (carry) {
      const me0 = myPlayer();
      if (me0 && !me0.folded) { JJ.on = true; JJ.idx = 1; JJ.owner = 'host'; }
    }
    dealCardsToAll(2);
    sync();
    sfx.deal();
    setTimeout(() => sfx.deal(), 120);
    await sleep(720);
    if (!carry) await peekDealAnnounce();
    if (dead()) return;

    if (carry) {
      // 재경기: 생존자만 2장을 새로 받고, 2번째 장은 쪼기로 깐다
      if (T.players.filter((p) => !p.folded).length > 1) {
        T.phase = 'check';
        sync();
        const meC = myPlayer();
        if (meC && !meC.folded) { showCheck(); setTimer('check', null, 1500, 1500); }
        await sleep(1500);
        hideCheck();
        clearTimer('check');
        await jjogiPhase({ sec: JJOGI_SEC, title: '쪼기! 재경기', sub: '두 번째 장 — 밀어서 까보세요' });
        if (dead()) return;
      }
      await bettingRound(1);
      if (dead()) return;
      if (liveList().length <= 1) { await settleByFold(); return; }
      const rc = await showdown();
      await afterShowdown(rc);
      return;
    }

    // ② 5초간 확인 + 공개할 카드 1장 선택
    await choicePhase('open', OPEN_SEC);
    if (dead()) return;
    if (liveList().length <= 1) { await settleByFold(); return; }

    // ③ 1장 공개된 상태에서 베팅
    await bettingRound(1);
    if (dead()) return;
    if (liveList().length <= 1) { await settleByFold(); return; }

    // ④ 3장 패방: 마지막 한 장을 쪼아서 받고 마지막 베팅
    if (T.mode === 3) {
      T.phase = 'deal';
      const me0 = myPlayer();
      if (me0 && !me0.folded) { JJ.on = true; JJ.idx = me0.cards.length; JJ.owner = 'host'; }
      dealCardsToAll(1);
      sync();
      sfx.deal();
      await sleep(760);
      await jjogiPhase({ sec: JJOGI_SEC, title: '쪼기!', sub: '세 번째 장 — 밀어서 까보세요' });
      if (dead()) return;
      await bettingRound(2);
      if (dead()) return;
      if (liveList().length <= 1) { await settleByFold(); return; }
      // 5장 ⑤ 5초간 낼 조합(2장) 선택
      await choicePhase('combo', COMBO_SEC);
      if (dead()) return;
      if (liveList().length <= 1) { await settleByFold(); return; }
    }

    const r = await showdown();
    await afterShowdown(r);
  }

  async function afterShowdown(r) {
    if (r !== 'gusa' && r !== 'tie') return;
    if (G.stop || !T) return;
    await sleep(260);
    await runHand(true);
  }

  /* ---------------------------------------------------------
     참가자(guest) 상태 적용
     --------------------------------------------------------- */
  /** v2.19.1 — 받은 카드 배열을 원래 장수만큼 null 로 채운다.
     Firebase 는 배열 끝(과 앞)의 null 을 저장하지 않아 2장이 1장·0장으로 줄어든다.
     방장이 함께 보낸 장수(n)를 믿고 그 길이까지 채워, 내 패·상대 패 뒷면이 사라지지 않게 한다. */
  function padCards(arr, n, min) {
    const want = Math.max(0, Math.round(Number(min) || 0), Math.round(Number(n) || 0));
    let list = [];
    if (Array.isArray(arr)) list = arr.slice();
    else if (arr && typeof arr === 'object') {
      /* 혹시 숫자 키 객체로 왔으면 키 순서대로 되살린다 */
      const keys = Object.keys(arr).filter((k) => /^\d+$/.test(k)).sort((a, b) => Number(a) - Number(b));
      keys.forEach((k) => { const i = Number(k); while (list.length < i) list.push(null); list.push(arr[k]); });
    }
    for (let i = list.length; i < want; i++) list.push(null);
    return want ? list.slice(0, want) : list;
  }
  let lastStateAt = 0;
  let lastResultHand = -1;
  let lastPeekHand = -1;
  const SHOWFX = { handNo: -1, ids: new Set(), hitsNo: -1 };
  let showBest = -1;

  /* ---------------------------------------------------------
     v2.20.0 — 온라인(참가자·관전자) 액션 연출·효과음
     방장은 엔진을 직접 돌리므로 applyAction·runHand 가 칩 비행·액션 배지·효과음을 부른다.
     참가자는 applyState 로 스냅샷만 받으므로, 직전 스냅샷과 비교해
     새로 붙은 로그(누가 얼마를 냈는지)·카드 장수·뒤집기·메가 올인을 찾아
     방장 화면과 같은 연출을 재생한다.
     --------------------------------------------------------- */
  const OLN = { megaKey: '' };

  function logRowKey(r) {
    if (!r || typeof r !== 'object') return '';
    if (r.sys) return 's:' + String(r.sys);
    return 'a:' + String(r.who || '') + '|' + String(r.what || '') + '|' + String(r.amt || '') + '|' + String(r.cls || '');
  }
  /** 직전 로그 꼬리와 새 로그의 겹치는 부분을 찾아, 새로 붙은 줄만 돌려준다 */
  function newLogRows(prevLog, nextLog) {
    const a = Array.isArray(prevLog) ? prevLog : [];
    const b = Array.isArray(nextLog) ? nextLog : [];
    if (!b.length || !a.length) return [];
    const ak = a.map(logRowKey), bk = b.map(logRowKey);
    let overlap = Math.min(ak.length, bk.length);
    while (overlap > 0) {
      let ok = true;
      for (let i = 0; i < overlap; i++) if (ak[ak.length - overlap + i] !== bk[i]) { ok = false; break; }
      if (ok) break;
      overlap--;
    }
    if (overlap <= 0) return [];
    return b.slice(overlap);
  }
  /** 로그 한 줄(누가 · 무엇을 · 얼마)을 액션으로 읽는다 — 클래스가 me 인 내 액션도 포함 */
  function actFromLogRow(r) {
    if (!r || r.sys || !r.who) return null;
    const what = String(r.what || '').trim();
    const table = [['체크', 'check'], ['콜', 'call'], ['삥', 'bing'], ['따당', 'ddadang'], ['하프', 'half'], ['맥스', 'max'], ['올인', 'allin'], ['다이', 'die']];
    let key = '';
    for (const pair of table) { if (what.indexOf(pair[0]) === 0) { key = pair[1]; break; } }
    if (!key) return null;
    /* '콜 올인' · '하프 올인' 처럼 올인으로 끝난 베팅은 방장 화면처럼 「올인」으로 표시 */
    if (what.indexOf('올인') >= 0 && key !== 'allin') key = 'allin';
    const pay = Number(String(r.amt || '').replace(/[^\d]/g, '')) || 0;
    return { who: String(r.who || ''), key, pay };
  }
  function actPowerOf(key, pay) {
    if (key === 'allin' || key === 'max') return 3;
    if (key === 'ddadang' || key === 'half') return 2;
    const ratio = pay / Math.max(1, (T && T.base) || 1000);
    return ratio >= 3 ? 2 : ratio >= 1.4 ? 1 : 0;
  }
  /** 직전 스냅샷의 비교용 요약 */
  function onlineSnapshotMeta(t) {
    if (!t || !Array.isArray(t.players)) return null;
    return {
      handNo: t.handNo, phase: t.phase, round: t.round,
      log: Array.isArray(t.log) ? t.log.map((r) => Object.assign({}, r)) : [],
      mega: t.mega ? Object.assign({}, t.mega) : null,
      players: t.players.map((p) => ({
        id: p.id, nick: p.nick, committed: Number(p.committed) || 0, roundCommitted: Number(p.roundCommitted) || 0,
        folded: !!p.folded, sitOut: !!p.sitOut, allIn: !!p.allIn, acted: !!p.acted,
        n: Array.isArray(p.cards) ? p.cards.length : 0,
        revN: Number(p.revN) || 0, finalMode: !!p.finalMode,
        ha: Number(p.ha) || 0, hk: String(p.hk || ''),
      })),
    };
  }
  /** 방장 applyAction 연출과 같은 한 줄기 — 액션 배지 · 칩 비행 · 효과음 */
  function onlineActFx(p, key, pay, opts) {
    if (!T || !p) return;
    const o = opts || {};
    const power = actPowerOf(key, pay);
    const mega = !!o.mega;
    if (key === 'die') {
      callout(p, 'die');
      sfx.fold();
    } else if (key === 'check') {
      callout(p, 'check', '', 0);
      sfx.chip();
    } else {
      callout(p, key, '+' + fmt(pay), power);
      flyChips(p, pay, mega ? 4 : power);
      if (mega) {
        const mKey = T.handNo + '|' + p.id + '|' + (o.megaAt || '');
        if (OLN.megaKey !== mKey) {
          OLN.megaKey = mKey;
          megaAllInFx(p, o.mega || T.mega || {});
        }
      } else if (power >= 3) { sfx.big(); sfx.boom(); shakeFelt('soft'); }
      else if (power === 2) sfx.big();
      else if (power === 1) sfx.chips();
      else sfx.chip();
    }
  }
  /** 참가자 스냅샷을 직전 것과 비교해 새 연출을 재생한다 */
  function onlineStateFx(prev, s) {
    if (!prev || !T) return;
    const prevP = new Map(prev.players.map((x) => [x.id, x]));

    /* 새 판(또는 재경기) — 방장 runHand 의 첫 카드 배분 효과음 */
    if (prev.handNo !== s.handNo) {
      if (T.phase === 'deal' || T.players.some((p) => (p.cards || []).length >= 2)) {
        sfx.deal();
        setTimeout(() => sfx.deal(), 120);
      }
      return;
    }

    /* ① 카드 배분 — 카드 장수가 늘어난 사람이 있으면 딜 효과음 (3장째 쪼기 등) */
    let dealt = 0;
    T.players.forEach((p) => {
      const pp = prevP.get(p.id);
      if (!pp) return;
      if (p.cards.length > pp.n) dealt = Math.max(dealt, p.cards.length - pp.n);
    });
    if (dealt > 0) sfx.deal();

    /* ② 쇼다운 카드 뒤집기 — 한 장씩 까질 때마다 뒤집는 소리 */
    T.players.forEach((p) => {
      const pp = prevP.get(p.id);
      if (!pp || !p.finalMode) return;
      const rv = Number(p.revN) || 0;
      const pv = pp.finalMode ? pp.revN : 0;
      if (rv > pv) sfx.flip();
    });

    /* ③ 베팅 액션 — 새로 붙은 로그에서 액션을 읽고, 상태 변화로 빠진 것을 채운다 */
    const rows = newLogRows(prev.log, T.log);
    const actions = [];
    const seenWho = new Set();
    rows.forEach((r) => {
      const a = actFromLogRow(r);
      if (!a) return;
      const p = T.players.find((q) => q.nick === a.who);
      if (!p) return;
      actions.push({ p, key: a.key, pay: a.pay });
      seenWho.add(p.id);
    });
    const sameRound = prev.round === T.round;
    T.players.forEach((p) => {
      if (seenWho.has(p.id)) return;
      const pp = prevP.get(p.id);
      if (!pp) return;
      const dRound = sameRound ? ((Number(p.roundCommitted) || 0) - pp.roundCommitted) : 0;
      const foldedNow = !pp.folded && !!p.folded && !p.sitOut;
      const haNow = Number(p.ha) || 0;
      const haGrew = haNow > pp.ha;
      const hk = String(p.hk || '');
      const knownKey = ['check', 'call', 'bing', 'ddadang', 'half', 'max', 'allin', 'die'].indexOf(hk) >= 0 ? hk : '';
      if (foldedNow) {
        actions.push({ p, key: 'die', pay: 0 });
      } else if (dRound > 0) {
        let key = (haGrew && knownKey && knownKey !== 'die' && knownKey !== 'check') ? knownKey : 'call';
        if (key === 'call' && !haGrew) {
          const ratio = dRound / Math.max(1, T.base);
          const high = T.highestBet || 0;
          /* 로그가 안 왔을 때의 보조 추정 — 직전 최고액과 비교해 이름을 고른다 */
          if (p.allIn && p.chips <= 0) key = 'allin';
          else if (high > 0 && dRound > high - pp.roundCommitted && ratio >= 2.5) key = 'max';
          else if (high > 0 && dRound > high - pp.roundCommitted && ratio >= 1.2) key = 'half';
        }
        actions.push({ p, key, pay: dRound });
      } else if (haGrew && knownKey) {
        actions.push({ p, key: (knownKey === 'die' ? 'check' : knownKey), pay: 0 });
      } else if (sameRound && p.acted && !pp.acted && !p.allIn && dRound === 0) {
        actions.push({ p, key: 'check', pay: 0 });
      }
    });
    actions.forEach((a) => {
      const mg = T.mega && T.mega.handNo === T.handNo ? T.mega : null;
      const isMega = a.key === 'allin' && !!mg && mg.pid === a.p.id && (!prev.mega || prev.mega.at !== mg.at);
      onlineActFx(a.p, a.key, a.pay, { mega: isMega ? mg : null, megaAt: mg ? mg.at : '' });
    });

    /* ④ 판 공개 시작 — 방장의 「패 공개」 배너·드럼 */
    if (T.phase === 'showdown' && prev.phase !== 'showdown' && !T.concealWin) {
      if (!W.muted) sfx.drum();
      bigBanner('패 공개', T.carry ? '재경기 — 이월된 판돈 ' + fmt(potTotal()) + '쩐' : '선부터 한 장씩 공개합니다');
    }
  }
  function applyState(s) {
    if (!s || !Array.isArray(s.players)) return;
    /* 오래된 스냅샷이 새 상태를 덮지 않게 — 재연결·중복 수신 방어 */
    const sKey = (ROOM.id || '') + '|' + (ROOM.hostId || '');
    const roomChanged = stateRevRoom !== sKey;
    if (roomChanged) { stateRevRoom = sKey; stateRevSeen = 0; }
    if (s.rev) {
      if (s.rev <= stateRevSeen) return;
      stateRevSeen = s.rev;
    }
    lastStateAt = Date.now();
    const prev = T;
    /* v2.20.0 — 직전 스냅샷과 비교해 새 액션·카드 배분을 찾을 재료 (다른 방으로 바뀌면 비교하지 않는다) */
    const prevMeta = roomChanged ? null : onlineSnapshotMeta(prev);
    T = {
      mode: s.mode, phase: s.phase, handNo: s.handNo, base: s.base, round: s.round,
      highestBet: s.highestBet, raises: s.raises, turnId: s.turnId,
      revealAll: !!s.revealAll, result: s.result || null, log: s.log || [],
      dealer: (s.dealer == null ? (prev && prev.dealer >= 0 ? prev.dealer : 0) : s.dealer),
      lastWinnerId: s.winnerId || '',
      deck: [], players: [],
      carry: !!s.carry, carryNo: s.carryNo || 0, mega: s.mega || null,
      concealWin: !!s.concealWin,
      hits: s.hits || null,
    };
    T.players = s.players.map((p) => newPlayer(Object.assign({}, p, {
      cards: padCards(p.cards, p.n),
      final: padCards(p.final, p.fn, 2),
      cardSkin: p.cardSkin ? normCardSkin(p.cardSkin) : '',
    })));
    if (s.phase === 'deal' && !s.carry) clearSpecialPending();
    const mine = T.players.find((p) => p.id === VIEW.myId);
    /* v2.25.0 — 온라인 참가자도 재경기 3연속을 자기 기록으로 남긴다(방장이 보낸 carryNo) */
    try {
      if (s.carry && Number(s.carryNo) >= 1 && (VIEW.role === 'guest' || VIEW.role === 'host') && mine && !mine.folded) {
        noteRematchStreak(s.carryNo);
      }
    } catch (e) { /* ignore */ }
    if (mine && !mine.finalMode) {
      const want = mine.cards.length;
      if (want && MY.handNo === s.handNo && MY.cards.length === want) {
        mine.cards = MY.cards.slice();
        if (MY.sel != null) mine.sel = MY.sel;
        if (MY.open != null) mine.open = MY.open;
      } else if (want && (MY.handNo !== s.handNo || MY.cards.length !== want)) {
        /* v2.19.1 — 내 패 쪽지(DM)가 늦거나 사라졌으면 방장에게 다시 청한다.
           예전에는 이 경우 내 패가 영영 안 보였다. */
        askHand(s.handNo);
      }
    }
    renderGame();
    /* v2.20.0 — 방장 화면처럼 참가자·관전자도 액션 배지·칩 비행·효과음을 똑같이 본다 */
    try { onlineStateFx(prevMeta, s); } catch (e) { errors.push('onlinefx: ' + (e && e.message)); }
    /* 게스트도 내 두 장이 처음 온 순간 섯다/반짝임 연출을 본다 */
    if (VIEW.role === 'guest' && s.phase === 'open' && mine && mine.cards.length >= 2 && lastPeekHand !== s.handNo) {
      lastPeekHand = s.handNo;
      const h0 = SD.evalPair(mine.cards[0], mine.cards[1]);
      const g0 = handGrade(h0);
      if (g0 !== 'kkut' && g0 !== 'none') {
        MY.announced = { handNo: s.handNo, value: h0.value, name: h0.name };
        setTimeout(() => peekVerdict(mine, h0, {}), 400);
      }
    }
    /* 게스트·관전자도 공개 순간의 연출(섯다·반짝임·리액션)을 똑같이 본다.
       단, 특수패 적중 연출은 전원 공개 뒤 방장이 내린 판정(s.hits)으로만 재생한다 — 스포일러 금지 */
    if (VIEW.role === 'guest' || VIEW.role === 'spec') {
      if (s.phase !== 'showdown') { SHOWFX.handNo = -1; SHOWFX.ids = new Set(); SHOWFX.hitsNo = -1; showBest = -1; }
      else {
        if (SHOWFX.handNo !== s.handNo) { SHOWFX.handNo = s.handNo; SHOWFX.ids = new Set(); SHOWFX.hitsNo = -1; showBest = -1; }
        const rev = T.players.filter((q) => q.finalMode && q.final && q.showHand);
        for (const q of rev) {
          if (SHOWFX.ids.has(q.id)) continue;
          if (!q.final[0] || !q.final[1]) continue;
          SHOWFX.ids.add(q.id);
          const h = SD.evalPair(q.final[0], q.final[1]);
          if (!h) continue;
          const grade = handGrade(h);
          const prevBest = showBest;
          if (grade === 'ttaeng') sdShowFx(q, h);
          else if (grade === 'middle') shineShowFx(q, h);
          else if (!h.flag) {
            if (h.baseValue >= prevBest) react(q, 'cheer');
            else react(q, 'sigh');
          }
          if (!h.flag && h.baseValue > showBest) showBest = h.baseValue;
        }
        if (s.hits && s.hits.list && s.hits.list.length && SHOWFX.hitsNo !== s.handNo) {
          SHOWFX.hitsNo = s.handNo;
          const hitsAt = s.handNo;
          s.hits.list.forEach((hit, i) => {
            if (hit.pid === VIEW.myId) noteSpecialHit(hit.type, hit.meong);
            setTimeout(() => {
              if (!T || T.handNo !== hitsAt) return;
              const xp = T.players.find((q) => q.id === hit.pid);
              if (!xp) return;
              const capP = hit.captive ? T.players.find((q) => q.id === hit.captive) : null;
              specialFx(xp, { type: hit.type, meong: !!hit.meong, sub: hit.sub || '', captive: capP });
            }, 60 + i * 830);
          });
        }
      }
    }
    if (s.phase === 'result' && s.result) {
      if (lastResultHand !== s.handNo) {
        lastResultHand = s.handNo;
        const guestRes = {
          winInfo: s.result.winInfo || [], pot: s.result.pot || 0, byFold: s.result.byFold,
          voidHand: !!s.result.voidHand,
          startChips: s.result.startChips || {}, winnerNick: s.result.winnerNick || '',
          conceal: !!s.result.conceal, showHands: s.result.showHands || [],
          deltas: s.result.deltas || null,
          list: T.players.map((p) => ({ p })),
        };
        const epic = epicWinCheck(guestRes);
        const myWinRes = (guestRes.winInfo || []).some((w) => w.pid === VIEW.myId);
        const specResMe = VIEW.role === 'spec' || !T.players.some((p) => p.id === VIEW.myId);
        /* v2.24.0 — 👁️ 사륜안 카운터 컷인 — 방장과 같은 시각에 같은 연출을 보고, 끝난 뒤 결과창 */
        const gcut = s.result.cut || null;
        const gcutMs = gcut ? counterCutRemain(gcut) : 0;
        if (gcut && gcutMs > 0) counterCutPlay(gcut, gcutMs);
        const resTail = () => {
          if (!T || T.handNo !== s.handNo) return;
          const showNow = () => {
            if (!T || T.handNo !== s.handNo) return;
            if (myWinRes) { if (!epic) sfx.win(); } else if (!guestRes.voidHand && !specResMe) sfx.lose();
            showResultCard(guestRes, false);
            /* v2.25.2 — 결과 화면이 실제로 뜬 뒤 1초 후 자동 퇴장 (컷인이 있어도 결과창 기준) */
            if (RESERVE.on) scheduleGuestReserveLeave(s.handNo);
          };
          if (gcutMs > 0) {
            /* 컷인 직후 — 방장과 같은 호흡으로 0.64초 뒤 결과창 (내가 이겼으면 그 사이 사륜안 승리 연출) */
            if (myWinRes) {
              if (epic) epicWinFx(epic);
              else if (!guestRes.voidHand && (guestRes.winInfo || []).some((w) => w.pid === VIEW.myId && !w.tied && (w.amt || 0) > 0)) skinWinFx('win');
            }
            setTimeout(showNow, 640);
            return;
          }
          if (epic) epicWinFx(epic);
          /* v2.20.0 — 방장 finishHand 와 같은 승패 효과음 (초특급 승리는 자체 음을 내므로 건너뛴다) */
          if (myWinRes) { if (!epic) sfx.win(); } else if (!guestRes.voidHand && !specResMe) sfx.lose();
          if (!guestRes.voidHand && (guestRes.winInfo || []).some((w) => w.pid === VIEW.myId && !w.tied && (w.amt || 0) > 0)) {
            skinWinFx('win');
          }
          showResultCard(guestRes, false);
        };
        if (gcutMs > 0) {
          setTimeout(resTail, gcutMs + 40);
        } else {
          if (epic) setTimeout(() => epicWinFx(epic), 80);
          if (myWinRes) { if (!epic) sfx.win(); } else if (!guestRes.voidHand && !specResMe) sfx.lose();
          if (!guestRes.voidHand && (guestRes.winInfo || []).some((w) => w.pid === VIEW.myId && !w.tied && (w.amt || 0) > 0)) {
            setTimeout(() => skinWinFx('win'), 120);
          }
          showResultCard(guestRes, false);
          /* v2.25.2 — 결과 화면이 뜬 뒤 1초 후 자동 퇴장 */
          if (RESERVE.on) scheduleGuestReserveLeave(s.handNo);
        }
        /* 게스트만 내 전적을 남긴다 — 방장이 보낸 정산 결과로 계산 (관전자는 전적 없음) */
        if (VIEW.role === 'guest') {
          const mineP = T.players.find((q) => q.id === VIEW.myId);
          recordHandStats(guestRes, {
            start: (guestRes.startChips || {})[VIEW.myId],
            chips: mineP ? mineP.chips : NaN,
            mode: s.mode,
            handNo: s.handNo,
            allIn: !!(mineP && mineP.allIn),
          });
          if (INVITE.accepted) scheduleGuestInviteMove();
        }
      }
    } else {
      hideResultCard();
      lastResultHand = -1;
    }
    if (s.phase === 'check') showCheck(); else hideCheck();
  }

  /* ---------------------------------------------------------
     방(room) — 공용
     --------------------------------------------------------- */
  const SPEC_MAX = 10;          /* 방 하나에 들어올 수 있는 관전자 수 */
  const ROOM_TTL_MS = 75000;    /* 방장 하트비트가 이보다 오래되면 죽은 방 */
  const ROOM_HB_MS = 15000;     /* 방장 하트비트 주기 (v2.18.1 — 10초→15초: 방 목록 retained 를 덜 뿌린다) */
  const HOST_GONE_MS = 30000;   /* 방장 연결이 끊긴 걸 확인한 뒤 기다리는 유예(끊겨도 자리·칩·패가 살아있다) */
  const HOST_DEAD_MS = 90000;   /* 이만큼 지나도 방장이 안 돌아오면 남은 참가자에게 방장을 넘긴다 */

  const ROOM = {
    id: null, name: '', mode: 2, max: 5, locked: false, pwHash: '',
    hostId: null, host: '', status: 'waiting', players: [],
    /* queue — 진행 중인 방에 들어온 중도 참가자. 이번 판이 끝나면 자동으로 자리에 앉는다 */
    queue: [], pending: false,
    specs: [], specAllow: true, banned: [], at: 0,
    /* invTokens — 방장이 받아 둔 초대권. 비번방도 초대만으로 들어오게 한다 */
    invTokens: [],
  };
  const isHost = () => VIEW.role === 'host';
  const isSpec = () => VIEW.role === 'spec';

  function hashPw(pw) {
    let h = 2166136261;
    const s = 'sd:' + String(pw || '');
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36);
  }

  function registryPayload() {
    return {
      id: ROOM.id, name: ROOM.name, mode: ROOM.mode, max: ROOM.max,
      locked: ROOM.locked, status: ROOM.status, count: ROOM.players.length,
      spec: ROOM.specs.length, specMax: SPEC_MAX, specAllow: !!ROOM.specAllow,
      host: ROOM.host, hostId: ROOM.hostId, pwHash: ROOM.pwHash,
      admin: adminActive(),
      queue: ROOM.queue.length,
      /* 방장이 사라졌을 때 남은 참가자가 방을 이어받을 수 있게 명단·쩐을 함께 남긴다
         (v2.18.1 — 카드 스킨·관리자 표시는 승계에 필요 없어 뺐다: 10초마다 모든 접속자에게 가는 패킷) */
      roster: ROOM.players.map((p) => ({ id: p.id, nick: p.nick, chips: p.chips })),
      at: ROOM.at || (ROOM.at = Date.now()), hb: Date.now(),
    };
  }
  function syncRoom() {
    if (!isHost()) return;
    Net.publishRegistry(registryPayload());
    broadcastRoom();
  }
  function broadcastRoom() {
    if (!isHost()) return;
    Net.sendRoom({ t: 'room', room: roomPayload() });
    renderWait();
    if ($('#modalHost') && !$('#modalHost').hidden) renderHostPanel();
  }
  function roomPayload() {
    return {
      id: ROOM.id, name: ROOM.name, mode: ROOM.mode, max: ROOM.max,
      locked: ROOM.locked, status: ROOM.status, hostId: ROOM.hostId, host: ROOM.host,
      specAllow: !!ROOM.specAllow, specMax: SPEC_MAX, banned: ROOM.banned.slice(0, 40),
      queue: ROOM.queue.map((q) => ({ id: q.id, nick: q.nick })),
      players: ROOM.players.map((p) => ({
        id: p.id, nick: p.nick, chips: p.chips, ready: !!p.ready, connected: p.connected !== false,
        isAdmin: !!p.isAdmin, cardSkin: normCardSkin(p.cardSkin),
      })),
      specs: ROOM.specs.map((s) => ({ id: s.id, nick: s.nick, connected: s.connected !== false, pending: !!s.pending, isAdmin: !!s.isAdmin })),
      rev: ++roomRev,
    };
  }
  let roomRev = 0;
  let roomRevSeen = 0;
  function applyRoomPayload(r) {
    if (!r) return;
    /* 오래된 방 상태가 새 상태를 덮지 않게 — 같은 방 안에서 rev 가 뒤로 가면 버린다 */
    if (r.id && r.id === ROOM.id && r.hostId === ROOM.hostId && r.rev && roomRevSeen && r.rev < roomRevSeen) return;
    if (r.rev) roomRevSeen = r.rev;
    ROOM.id = r.id; ROOM.name = r.name; ROOM.mode = r.mode; ROOM.max = r.max;
    ROOM.locked = r.locked; ROOM.status = r.status; ROOM.hostId = r.hostId; ROOM.host = r.host;
    ROOM.specAllow = r.specAllow !== false;
    if (Array.isArray(r.banned)) ROOM.banned = r.banned.slice(0, 40);
    ROOM.players = (r.players || []).map((p) => ({
      id: p.id, nick: p.nick, chips: p.chips, ready: !!p.ready, connected: p.connected !== false,
      isAdmin: !!p.isAdmin, cardSkin: normCardSkin(p.cardSkin),
    }));
    ROOM.specs = (r.specs || []).map((s) => ({ id: s.id, nick: s.nick, connected: s.connected !== false, pending: !!s.pending, isAdmin: !!s.isAdmin }));
    if (Array.isArray(r.queue)) {
      ROOM.queue = r.queue.map((q) => ({ id: q.id, nick: q.nick }));
    }
    {
      const meS = ROOM.specs.find((s) => s.id === VIEW.myId);
      ROOM.pending = !!(meS && meS.pending);
    }
    /* 다른 사람이 방장을 이어받았다 — 나는 참가자로 내려간다 */
    if (VIEW.role === 'host' && ROOM.hostId && ROOM.hostId !== Net.SID) {
      VIEW.role = 'guest';
      stopRoomHeartbeat();
      toast('다른 참가자가 방장을 이어받았습니다');
    }
    VIEW.room = { id: ROOM.id, name: ROOM.name, mode: ROOM.mode };
    /* 내가 명단에 없는데 방 상태가 왔다 = 내보내짐·자리에서 빼짐 — 스스로 나간다.
       v2.19.1 — 아직 입장 답장(joined)을 받기 전에는 명단에 없는 게 당연하다.
       예전에는 방장이 보낸 옛 방 상태가 먼저 도착하면 곧 입장할 사람을 「내보내짐」으로 보고 방에서 빼버렸다
       (방에 들어가지 못하는 문제). 입장 대기 중이면 이 판단을 건너뛴다. */
    if (VIEW.role !== 'host' && ROOM.id) {
      const waitingJoin = !!(pendingJoin && pendingJoin.id === ROOM.id);
      const waitingSpec = !!(pendingSpec && pendingSpec.id === ROOM.id);
      if (waitingJoin || waitingSpec) { renderWait(); return; }
      const inP = ROOM.players.some((p) => p.id === VIEW.myId);
      const inS = ROOM.specs.some((s) => s.id === VIEW.myId);
      if (!inP && !inS) {
        handleKicked({ kind: isSpec() ? 'spec' : 'player', reason: 'removed', roomId: ROOM.id });
        return;
      }
    }
    renderWait();
    if ($('#modalHost') && !$('#modalHost').hidden) renderHostPanel();
  }

  /** 중도 참가 — 진행 중인 판에서는 관전만, 다음 판이 시작될 때 자동으로 자리에 앉는다 */
  function queueJoin(from, msg, why) {
    if (!isHost() || !from) return;
    if (ROOM.banned.indexOf(from) >= 0) {
      Net.sendRoom({ t: 'reject', to: from, reason: 'kicked', roomId: ROOM.id });
      return;
    }
    if (ROOM.players.some((p) => p.id === from)) return;
    const nick = String(msg.nick || '익명').slice(0, 10);
    const chips = Math.max(100, Number(msg.chips) || 20000);
    ROOM.queue = ROOM.queue.filter((q) => q.id !== from);
    ROOM.queue.push({ id: from, nick, chips, at: Date.now(), isAdmin: !!msg.isAdmin, cardSkin: normCardSkin(msg.cardSkin) });
    ROOM.specs = ROOM.specs.filter((s) => s.id !== from);
    ROOM.specs.push({ id: from, nick, connected: true, lostAt: 0, at: Date.now(), pending: true, isAdmin: !!msg.isAdmin, cardSkin: normCardSkin(msg.cardSkin) });
    syncRoom();
    Net.sendRoom({ t: 'joined', to: from, as: 'spec', pending: true, roomId: ROOM.id, room: roomPayload() });
    logSys(`${nick} 중도 참가 대기 — 다음 판부터`);
    chatSys(`${nick}님 중도 참가 — 이번 판을 관전하고 다음 판부터 함께합니다`, true);
    if (T) sync();
    renderWait();
  }

  /** 판이 끝나 다음 판을 시작할 때 — 대기 중인 중도 참가자를 빈자리에 앉힌다 */
  function promoteQueue() {
    if (!isHost() || !ROOM.queue.length) return 0;
    const seated = [];
    const keep = [];
    for (const q of ROOM.queue) {
      if (ROOM.players.length + seated.length >= ROOM.max) { keep.push(q); continue; }
      const p = Net.presenceOf(q.id);
      if (p && p.online === false) { keep.push(q); continue; }   /* 아직 안 돌아온 사람은 다음 판에 */
      seated.push(q);
    }
    ROOM.queue = keep;
    for (const q of seated) {
      const nick = q.nick || '참가자';
      const chips = Math.max(100, Number(q.chips) || 20000);
      ROOM.players.push({ id: q.id, nick, chips, ready: false, connected: true, isAdmin: !!q.isAdmin, cardSkin: normCardSkin(q.cardSkin) });
      ROOM.specs = ROOM.specs.filter((s) => s.id !== q.id);
      if (T) T.players.push(newPlayer({ id: q.id, nick, chips, cardSkin: normCardSkin(q.cardSkin) }));
      Net.sendRoom({ t: 'joined', to: q.id, as: 'player', roomId: ROOM.id, room: roomPayload() });
      chatSys(`${nick}님 다음 판부터 참가합니다`, true);
      logSys(`${nick} 합류 — ${fmt(chips)}쩐`);
    }
    if (seated.length) { syncRoom(); if (T) sync(); renderWait(); }
    return seated.length;
  }

  /* ---- 방장 하트비트 / 죽은 방 정리 / 방장 연결 감시 ---- */
  let roomHbTimer = null;
  function startRoomHeartbeat() {
    stopRoomHeartbeat();
    Net.setHostRoom(isHost() ? ROOM.id : null);
    roomHbTimer = setInterval(() => {
      if (isHost() && ROOM.id) {
        Net.publishRegistry(registryPayload());
        pruneSpecs();
      }
    }, ROOM_HB_MS);
    /* v2.20.1 — 유령 플레이어는 하트비트(15초)보다 자주 본다 */
    if (isHost() && ROOM.id) startGhostWatch();
  }
  function stopRoomHeartbeat() {
    if (roomHbTimer) { clearInterval(roomHbTimer); roomHbTimer = null; }
    stopGhostWatch();
    Net.setHostRoom(null);
  }

  /** 관전 정원/목록 정리 — 오래 사라진 관전자는 자리를 비운다 */
  function pruneSpecs() {
    if (!isHost() || !ROOM.specs.length) return;
    const now = Date.now();
    const before = ROOM.specs.length;
    ROOM.specs = ROOM.specs.filter((s) => s.connected !== false || !s.lostAt || now - s.lostAt < SPEC_GRACE_MS);
    if (ROOM.specs.length !== before) syncRoom();
  }

  /** 방이 아직 살아있는가 — 방장 presence 와 하트비트로 판단 */
  function roomAlive(r) {
    if (!r || r.closed) return false;
    const p = Net.presenceOf ? Net.presenceOf(r.hostId) : null;
    if (p && p.online === false) return false;
    const hb = r._hb || r._ts || 0;
    return Date.now() - hb < ROOM_TTL_MS;
  }

  /** 브로커에 남은 유령 방 retained 정리 — 방장이 확실히 사라진 방만 */
  let gcBusy = false;
  function gcGhostRooms(list) {
    if (!Net.connected || gcBusy) return;
    const now = Date.now();
    gcBusy = true;
    try {
      for (const r of list) {
        if (!r || !r.id) continue;
        const hb = r._hb || r._ts || 0;
        if (now - hb < 120000) continue;                 /* 하트비트가 최근이면 건드리지 않는다 */
        const p = Net.presenceOf ? Net.presenceOf(r.hostId) : null;
        if (p && p.online !== false) continue;          /* 방장이 접속 중이면 살아있는 방 */
        Net.clearRegistry(r.id);
        Net.forgetRoom(r.id);
      }
    } finally { gcBusy = false; }
  }

  /* ---------------------------------------------------------
     로비
     --------------------------------------------------------- */
  let lobbyMode = 2;
  let lobbyFilter = 'all';
  let allRooms = [];

  /* 2장·3장을 한 공간으로 — 「온라인」 하나에서 모든 방을 본다 */
  function openLobby(mode) {
    if (mode === 2 || mode === 3) lobbyMode = mode;
    const t = $('#lobbyTitle');
    if (t) t.textContent = '온라인';
    const sub = $('#lobbySub');
    if (sub) sub.textContent = '2장 · 3장 방을 한 번에 — 만들거나 참가하세요';
    $('#createHint').textContent = '';
    allRooms = Net.roomList();
    go('scLobby');
    setNetPill($('#lobbyNet'), Net.status);
    renderRoomList();
    if (!Net.connected) Net.connect();
  }

  function renderRoomList() {
    const list = allRooms
      .filter((r) => r.id !== ROOM.id)
      .filter(roomAlive)
      .filter((r) => lobbyFilter === 'all' || Number(r.mode) === Number(lobbyFilter));
    gcGhostRooms(allRooms);
    const ul = $('#roomList');
    ul.innerHTML = list.map((r) => {
      const count = r.count || 0;
      const max = r.max || 4;
      const full = count >= max;
      const playing = r.status === 'playing';
      const freeSeat = Math.max(0, max - count);
      const specN = r.spec || 0;
      const specFull = specN >= SPEC_MAX;
      const specOff = r.specAllow === false;
      const banned = isBanned(r.id);
      const admNow = adminActive();
      /* 진행 중이어도 빈자리가 있으면 들어가서 관전하다 다음 판부터 참가할 수 있다 */
      const canQueue = playing && !full && !banned;
      return `<li class="roomrow" data-id="${r.id}">
        <div class="rname">
          ${r.locked ? '<span class="lock">🔒</span>' : ''}
          <span class="rmode ${Number(r.mode) === 3 ? 'm3' : 'm2'}">${Number(r.mode) === 3 ? '3장' : '2장'}</span>
          <b>${escapeHTML(r.name || '이름 없는 방')}</b>
          <span class="rh">방장 ${escapeHTML(r.host || '?')}${adminBadgeHTML(!!r.admin || adminOfNick(r.host), 'sm')}</span>
        </div>
        <span class="rc">${count}/${max}</span>
        <span class="rsp">관전 ${specN}/${SPEC_MAX}</span>
        <span class="rs ${playing ? 'playing' : 'waiting'}">${playing ? (freeSeat ? `진행 중 · 빈자리 ${freeSeat}석` : '게임 중') : '대기'}</span>
        <div class="rbtns">
          <button type="button" data-act="join" ${(full || banned || admNow) ? 'disabled' : ''} class="${canQueue ? 'queue' : ''}">${admNow ? '게임 참가 불가' : banned ? '입장 불가' : full ? '가득' : canQueue ? '다음 판 참가' : '참가'}</button>
          <button type="button" class="spec${admNow ? ' adm' : ''}" data-act="spec" ${(specFull || (specOff && !admNow) || banned) ? 'disabled' : ''}>${admNow ? '관리자 관전' : specOff ? '관전 안함' : specFull ? '관전 가득' : '관전'}</button>
        </div>
      </li>`;
    }).join('');
    $('#rlEmpty').hidden = list.length > 0;
  }

  /* ---- 추방된 방 기억 ----
     v2.20.1 — 방장이 내보냈거나 스스로 나간 방에도 **다시 들어올 수 있다**.
     예전에는 추방당한 방을 sessionStorage 에 적어 두고 재입장을 막았는데,
     그 때문에 한 번 내보내진 사람이 방이 살아 있어도 영영 못 들어왔다. 이제 막지 않는다. */
  function banList() { return []; }
  function isBanned() { return false; }
  function banRoom(roomId) {
    /* 남아 있던 옛 차단 기록만 지운다 — 새로 막지 않는다 */
    try { sessionStorage.removeItem('seotda.banned'); } catch (e) { /* ignore */ }
  }
  try { sessionStorage.removeItem('seotda.banned'); } catch (e) { /* ignore */ }

  $('#roomList').addEventListener('click', (e) => {
    const row = e.target.closest('.roomrow');
    if (!row) return;
    const btn = e.target.closest('button');
    if (!btn || btn.disabled) return;
    const room = allRooms.find((r) => r.id === row.dataset.id);
    if (!room) return;
    if (isBanned(room.id)) { toast('방장이 내보낸 방입니다', true); return; }
    if (btn.dataset.act === 'spec') {
      if (room.specAllow === false && !adminActive()) { toast('이 방은 관전을 받지 않습니다', true); return; }
      if ((room.spec || 0) >= SPEC_MAX) { toast(`관전은 최대 ${SPEC_MAX}명까지입니다`, true); return; }
      if (room.locked) { askPassword(room, 'spec'); return; }
      requestSpec(room, '');
      return;
    }
    if ((room.count || 0) >= (room.max || 5)) { toast('방이 가득 찼습니다 · 관전으로는 들어갈 수 있습니다', true); return; }
    if (room.locked) {
      askPassword(room, 'join');
      return;
    }
    requestJoin(room, '');
  });

  let pendingRoom = null;
  let pendingKind = 'join';
  function askPassword(room, kind) {
    pendingRoom = room;
    pendingKind = kind === 'spec' ? 'spec' : 'join';
    $('#pwLead').textContent = `‘${room.name}’ 방 비밀번호를 입력하세요.`;
    $('#pwInput').value = '';
    $('#pwErr').textContent = '';
    openModal('modalPw');
    setTimeout(() => $('#pwInput').focus(), 50);
  }
  $('#pwGo').onclick = () => {
    if (!pendingRoom) return;
    const pw = $('#pwInput').value.trim();
    if (!pw) { $('#pwErr').textContent = '비밀번호를 입력하세요.'; return; }
    const room = pendingRoom;
    const kind = pendingKind;
    closeModal('modalPw');
    pendingRoom = null;
    if (kind === 'spec') requestSpec(room, pw);
    else requestJoin(room, pw);
  };

  function requestJoin(room, pw, inv) {
    if (suspBlock('온라인 대전 참가')) return;
    /* 관리자는 플레이어로 들어가지 못한다 — 관전으로만 */
    if (adminActive()) {
      notice('관리자 계정은 게임에 참가할 수 없습니다.\n\n방 왼쪽의 「관전」 버튼으로 「관리자 관전」하면 방을 돌려보면서 관리할 수 있습니다.\n플레이하려면 🛒 상점 창 아래 「관리자 코드」에서 관리자 모드를 해제해 주세요.');
      return;
    }
    if (sysLocked()) return;
    if (!Net.connected) { toast('실시간 연결을 기다리는 중입니다', true); Net.connect(); return; }
    if (isBanned(room.id)) { toast('방장이 내보낸 방입니다', true); renderRoomList(); return; }
    VIEW.role = 'guest';
    VIEW.myId = Net.SID;
    Net.enterRoom(room.id);
    pendingJoin = { id: room.id, at: Date.now() };
    /* 진행 중인 방이면 방장이 '다음 판 대기'로 받아 준다 — 이번 판은 관전, 다음 판부터 참가 */
    const joinMsg = { t: 'join', from: Net.SID, nick: W.nick, chips: W.chips, pw: pw || '', inv: inv || '', queue: true, isAdmin: adminActive(), cardSkin: myCardSkin() };
    Net.sendRoom(joinMsg);
    /* v2.20.1 — 방에서 막 나왔거나 추방당한 직후에는 방 구독이 갓 붙은 순간이라
       방장의 「joined」 답이 유실될 수 있다. 대기실에 들어올 때까지 몇 번 다시 청한다
       (방장은 중복 참가 요청을 같은 자리 갱신으로 처리하므로 안전하다) */
    let tries = 1;
    const joinRetry = setInterval(() => {
      if (!pendingJoin || pendingJoin.id !== room.id) { clearInterval(joinRetry); return; }
      if (screen === 'scWait' || screen === 'scGame') { clearInterval(joinRetry); return; }
      if (tries >= 5) { clearInterval(joinRetry); return; }
      tries += 1;
      Net.sendRoom(joinMsg);
    }, 1200);
    toast(room.status === 'playing' ? '진행 중인 방 — 이번 판을 관전하고 다음 판부터 참가합니다…' : '방에 참가하는 중…');
    setTimeout(() => {
      if (pendingJoin && pendingJoin.id === room.id && screen !== 'scWait') {
        pendingJoin = null;
        Net.leaveRoom();
        VIEW.role = null;
        toast('방에 참가하지 못했습니다. 방이 닫혔을 수 있습니다.', true);
        renderRoomList();
      }
    }, 6000);
  }
  let pendingJoin = null;

  /** 관전 입장 — 게임 중인 방에도 들어갈 수 있다 */
  function requestSpec(room, pw) {
    if (suspBlock('관전 입장')) return;
    if (!Net.connected) { toast('실시간 연결을 기다리는 중입니다', true); Net.connect(); return; }
    if (isBanned(room.id)) { toast('방장이 내보낸 방입니다', true); renderRoomList(); return; }
    VIEW.role = 'spec';
    VIEW.myId = Net.SID;
    Net.enterRoom(room.id);
    pendingSpec = { id: room.id, at: Date.now() };
    Net.sendRoom({ t: 'joinSpec', from: Net.SID, nick: W.nick, pw: pw || '', isAdmin: adminActive() });
    toast('관전 입장 중…');
    setTimeout(() => {
      if (pendingSpec && pendingSpec.id === room.id && screen !== 'scWait' && screen !== 'scGame') {
        pendingSpec = null;
        Net.leaveRoom();
        VIEW.role = null;
        toast('관전 입장에 실패했습니다.', true);
        renderRoomList();
      }
    }, 6000);
  }
  let pendingSpec = null;

  /* ---------------------------------------------------------
     방 만들기 / 대기실
     --------------------------------------------------------- */
  function createRoom() {
    if (suspBlock('방 만들기')) return;
    if (adminPlayBlocked('온라인 대전')) return;
    if (sysLocked()) return;
    if (!Net.connected) { toast('실시간 연결을 기다리는 중입니다', true); Net.connect(); return; }
    const name = $('#roomName').value.trim() || (W.nick + '의 방');
    const pw = $('#roomPw').value.trim();
    const max = Number($('#maxSeg .on') ? $('#maxSeg .on').dataset.max : 4);
    const modeSel = $('#modeSeg .on');
    lobbyMode = modeSel && Number(modeSel.dataset.mode) === 3 ? 3 : 2;
    VIEW.role = 'host';
    VIEW.myId = Net.SID;
    ROOM.id = 'r' + Net.rid(8);
    ROOM.name = name.slice(0, 16);
    ROOM.mode = lobbyMode;
    ROOM.max = clamp(max, 2, 5);
    ROOM.locked = !!pw;
    ROOM.pwHash = pw ? hashPw(pw) : '';
    ROOM.hostId = Net.SID;
    ROOM.host = W.nick;
    ROOM.status = 'waiting';
    ROOM.specs = [];
    ROOM.specAllow = true;
    ROOM.banned = [];
    ROOM.at = Date.now();
    ROOM.players = [{ id: Net.SID, nick: W.nick, chips: W.chips, ready: true, connected: true, isAdmin: adminActive(), cardSkin: myCardSkin() }];
    Net.enterRoom(ROOM.id);
    VIEW.room = { id: ROOM.id, name: ROOM.name, mode: ROOM.mode };
    startRoomHeartbeat();
    syncRoom();
    go('scWait');
    renderWait();
  }

  function renderWait() {
    if (screen !== 'scWait') return;
    $('#waitName').textContent = ROOM.name || '방';
    $('#waitMeta').textContent = `${ROOM.mode}장 패방 · ${ROOM.players.length}/${ROOM.max}명 · 관전 ${ROOM.specs.length}/${SPEC_MAX}`;
    setNetPill($('#waitNet'), Net.status);
    const hostView = isHost();
    const cards = [];
    ROOM.players.forEach((p) => {
      const isMe = p.id === VIEW.myId;
      const isRoomHost = p.id === ROOM.hostId;
      const pAdm = !!p.isAdmin || adminOfNick(p.nick);
      cards.push(`<div class="waitseat ${isRoomHost ? 'host' : ''}${isMe ? ' me' : ''}" data-pid="${p.id}">
        <div class="ws-top">
          <span class="ws-nm"><span class="${plateClsOf((cosOfNick(p.nick) || {}).nt)}">${escapeHTML(p.nick)}</span>${styleTagHTML(p.id === VIEW.myId ? myStyleTag() : tagOfSeat(p), 'sm')}${streakBadgeHTML(streakOfSeat(p), 'sm')}${adminBadgeHTML(pAdm, 'sm')}${isMe ? ' (나)' : ''}</span>
          ${isRoomHost ? '<span class="ws-tag">방장</span>' : ''}
          ${hostView && !isRoomHost ? `<button class="ws-kick" type="button" data-kick="${p.id}" title="내보내기" aria-label="${escapeHTML(p.nick)} 내보내기">✕</button>` : ''}
        </div>
        <span class="ws-ch">${fmt(p.chips)}쩐${p.connected === false ? ' · 연결 끊김' : ''}</span>
        <span class="ws-ready ${isRoomHost ? 'on' : p.ready ? 'on' : 'off'}">${isRoomHost ? '방장' : p.ready ? '준비 완료' : '대기 중'}</span>
      </div>`);
    });
    for (let i = ROOM.players.length; i < ROOM.max; i++) {
      cards.push('<div class="waitseat empty"><div class="ws-top"><span class="ws-nm">빈 자리</span></div><span class="ws-ch">참가자를 기다리는 중</span></div>');
    }
    $('#waitSeats').innerHTML = cards.join('');

    /* 관전자 목록 */
    const specWrap = $('#waitSpecs');
    if (specWrap) {
      specWrap.hidden = !ROOM.specs.length && !ROOM.specAllow;
      $('#waitSpecCount').textContent = `${ROOM.specs.length}/${SPEC_MAX}`;
      $('#waitSpecList').innerHTML = ROOM.specs.length
        ? ROOM.specs.map((s) => `<span class="wsp-chip${s.connected === false ? ' off' : ''}${s.id === VIEW.myId ? ' me' : ''}">
            👀 ${escapeHTML(s.nick)}${adminBadgeHTML(!!s.isAdmin || adminOfNick(s.nick), 'sm')}${hostView ? `<button type="button" data-kickspec="${s.id}" title="관전 내보내기" aria-label="${escapeHTML(s.nick)} 관전 내보내기">✕</button>` : ''}
          </span>`).join('')
        : '<span class="wsp-empty">아직 관전자가 없습니다</span>';
    }

    renderQueueBar();
    const me = ROOM.players.find((p) => p.id === VIEW.myId);
    const guests = ROOM.players.filter((p) => p.id !== ROOM.hostId);
    const allReady = guests.length > 0 && guests.every((p) => p.ready);
    const canStart = isHost() && ROOM.players.length >= 2 && allReady;

    const btnReady = $('#btnReady');
    const btnStart = $('#btnStart');
    const btnHost = $('#btnHostPanel');
    if (btnHost) btnHost.hidden = !isHost();
    if (isHost()) {
      btnReady.hidden = true;
      btnStart.hidden = false;
      btnStart.disabled = !canStart;
      btnStart.textContent = ROOM.players.length < 2 ? '시작 (2명 이상)' : (!allReady ? '시작 (모두 준비 대기)' : '시작');
      $('#waitTip').textContent = ROOM.players.length < 2
        ? '참가자가 들어오면 시작할 수 있습니다. (관전자는 언제든 들어올 수 있습니다)'
        : (allReady ? '모두 준비했습니다. 시작을 누르세요.' : '참가자가 모두 준비하면 시작할 수 있습니다.');
    } else if (isSpec()) {
      btnReady.hidden = true;
      btnStart.hidden = true;
      $('#waitTip').textContent = ROOM.status === 'playing'
        ? '관전 중 — 테이블로 이동합니다…'
        : '관전 중입니다. 방장이 시작하면 테이블이 열리고, 공개된 카드만 보입니다.';
    } else {
      btnReady.hidden = false;
      btnStart.hidden = true;
      btnReady.classList.toggle('on', !!(me && me.ready));
      btnReady.textContent = me && me.ready ? '준비 완료' : '준비';
      $('#waitTip').textContent = '모두 준비하면 방장이 시작합니다.';
    }
    /* v2.20.1 — 발판 높이가 바뀌면 채팅·임티 단추를 그 위로 다시 앉힌다(버튼을 덮지 않게) */
    placeChatDock();
  }

  /* 대기실 카드의 추방 버튼 / 관전자 칩의 추방 버튼 */
  $('#waitSeats').addEventListener('click', (e) => {
    const b = e.target.closest('[data-kick]');
    if (!b) return;
    if (!isHost()) return;
    kickPlayer(b.dataset.kick, 'host');
  });
  $('#waitSpecList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-kickspec]');
    if (!b) return;
    if (!isHost()) return;
    kickSpec(b.dataset.kickspec);
  });
  $('#btnHostPanel').onclick = () => { renderHostPanel(); openModal('modalHost'); };
  $('#gHost').onclick = () => { if (!isHost()) return; renderHostPanel(); openModal('modalHost'); };

  ['#queueCancel', '#queueCancelWait'].forEach((sel) => {
    const b = $(sel);
    if (b) b.onclick = () => cancelQueue();
  });
  /* 연결 배지 — 눌러서 바로 다시 연결 */
  [['#netPill', 'label'], ['#lobbyNet', 'label'], ['#waitNet', 'label'], ['#gNet', 'game']].forEach(([sel]) => {
    const el = $(sel);
    if (!el) return;
    el.style.cursor = 'pointer';
    el.title = '클릭하면 지금 다시 연결합니다';
    el.onclick = () => {
      if (Net.connected) { toast('실시간 연결됨 · ' + (Net.broker || '')); return; }
      toast('다시 연결하는 중…');
      Net.forceReconnect ? Net.forceReconnect('manual') : Net.connect();
    };
  });
  $('#btnReady').onclick = () => {
    const me = ROOM.players.find((p) => p.id === VIEW.myId);
    if (!me) return;
    me.ready = !me.ready;
    Net.sendRoom({ t: 'ready', from: Net.SID, v: me.ready });
    renderWait();
  };
  $('#btnStart').onclick = () => {
    if (!isHost()) return;
    startMultiplayerGame();
  };

  function startMultiplayerGame() {
    /* 점검 중에는 새 판을 시작하지 않는다(관리자는 예외) */
    if (adminPlayBlocked('온라인 대전')) return;
    if (sysLocked()) return;
    const players = ROOM.players.map((p) => newPlayer({
      id: p.id, nick: p.nick, chips: Math.max(100, p.chips), ready: true, sel: null,
      isAdmin: !!p.isAdmin || (String(p.nick).toLowerCase() === String(W.nick).toLowerCase() && adminActive()),
      cardSkin: normCardSkin(p.cardSkin),
    }));
    newTable(players, ROOM.mode, SD.baseStakeFor(players.map((p) => p.chips)));
    T._session = {};
    players.forEach((p) => { T._session[p.id] = p.chips; });
    T.dealer = -1;
    ROOM.status = 'playing';
    Net.sendRoom({ t: 'start', mode: ROOM.mode, roomId: ROOM.id });
    chatSys('게임 시작!', true);
    syncRoom();
    startRoomHeartbeat();
    go('scGame');
    T.log = [];
    G.stop = false;
    hideResultCard();
    runHand(false);
  }

  function backToWaiting(tip) {
    ROOM.status = 'waiting';
    if (T) T.phase = 'idle';
    /* 판이 멈추면 기다리던 참가자를 바로 대기석에 앉힌다 */
    promoteQueue();
    ROOM.players.forEach((p) => { p.ready = p.id === ROOM.hostId; });
    // 게임 플레이어 → 방 플레이어 쩐 동기화
    syncPlayersToRoom();
    syncRoom();
    startRoomHeartbeat();
    go('scWait');
    renderWait();
    if (tip) toast(tip);
  }

  function syncPlayersToRoom() {
    if (!isHost() || !T) return;
    for (const p of ROOM.players) {
      const tp = T.players.find((q) => q.id === p.id);
      if (tp) p.chips = tp.chips;
    }
  }

  /* =========================================================
     방장 권한 — 추방 · 방 관리 · 위임 · 방 파괴
     ========================================================= */

  /** 참가자 내보내기 — 대기실·게임 중 모두. 게임 중이면 다이 처리하고 판은 계속된다.
      v2.20.1 — 방장 추방(host)과 유령 정리(ghost)가 같은 길을 쓴다. */
  function kickPlayer(pid, reason) {
    return evictPlayer(pid, reason || 'host');
  }

  function evictPlayer(pid, reason) {
    if (!isHost() || !pid) return;
    const p = ROOM.players.find((q) => q.id === pid);
    if (!p || pid === ROOM.hostId) return;
    const ghost = reason === 'ghost';
    /* v2.20.1 — 추방해도 같은 방에 다시 들어올 수 있게 차단 목록에 넣지 않는다 */
    const why = reason === 'bankrupt' ? '파산 — 방에서 나감' : ghost ? '연결 끊김 — 자리 비움' : '방장이 내보냄';
    if (!ghost) {
      Net.sendDirect(pid, {
        t: 'kick', kind: 'player', reason: reason || 'host',
        roomId: ROOM.id, by: ROOM.host,
      });
    }
    ROOM.players = ROOM.players.filter((q) => q.id !== pid);
    chatSys(ghost ? `${p.nick}님 연결이 끊겨 자리를 비웠습니다`
      : reason === 'bankrupt' ? `${p.nick}님 파산 — 나감` : `${p.nick}님을 내보냈습니다`, true);
    const live = !!(T && T.phase !== 'result' && T.phase !== 'idle');
    if (T) {
      const tp = T.players.find((q) => q.id === pid);
      if (tp) {
        if (live) {
          /* 판이 도는 중 — 인덱스·턴 순서를 깨지 않게 이번 판은 다이로 남긴다 */
          tp.folded = true;
          tp.sitOut = true;
          tp.kicked = true;
          tp.cards = [];
          tp.final = null;
          tp.finalMode = false;
          tp.showHand = '';
          logSys(`${p.nick} ${why} — 이번 판 다이 처리`);
        } else {
          T.players = T.players.filter((q) => q.id !== pid);
          logSys(`${p.nick} ${why}`);
        }
      }
      /* 그 사람 차례였다면 기다리지 않고 바로 넘긴다 — 판이 멈추지 않게 */
      if (ACT && ACT.pid === pid) { try { ACT.finish(ACT.auto || 'die'); } catch (e) { /* ignore */ } }
      if (T.turnId === pid) T.turnId = null;
      if (JJOGI.active && JJOGI.need && JJOGI.need.has(pid)) jjogiMarkDone(pid);
    }
    syncRoom();
    if (T) sync();
    renderWait();
    if (ROOM.players.length <= 1 && ROOM.status === 'playing' && T) {
      G.stop = true;
      backToWaiting('남은 참가자가 없습니다. 새 참가자를 기다립니다.');
    }
  }

  /** 관전자 추방 */
  function kickSpec(sid) {
    if (!isHost() || !sid) return;
    const s = ROOM.specs.find((q) => q.id === sid);
    if (!s) return;
    /* v2.20.1 — 관전에서 내보내도 다시 들어올 수 있다 */
    Net.sendDirect(sid, { t: 'kick', kind: 'spec', reason: 'host', roomId: ROOM.id, by: ROOM.host });
    ROOM.specs = ROOM.specs.filter((q) => q.id !== sid);
    logSys(`${s.nick} 관전 내보냄`);
    chatSys(`관전 ${s.nick}님을 내보냈습니다`, true);
    syncRoom();
    renderWait();
  }

  /** 방장 넘기기 — 대기실에서만(진행 중인 판은 넘길 수 없다) */
  function giveHost(pid) {
    if (!isHost()) return false;
    if (pid === ROOM.hostId) return false;
    const p = ROOM.players.find((q) => q.id === pid);
    if (!p) return false;
    if (ROOM.status === 'playing' || handLive()) {
      toast('게임 중에는 방장을 넘길 수 없습니다', true);
      return false;
    }
    const payload = roomPayload();
    payload.hostId = pid;
    payload.host = p.nick;
    Net.sendRoom({ t: 'host', to: pid, room: payload });
    Net.sendRoom({ t: 'notice', msg: `${p.nick}님이 새 방장이 되었습니다` });
    chatSys(`${p.nick}님이 새 방장이 되었습니다`, true);
    ROOM.hostId = pid;
    ROOM.host = p.nick;
    VIEW.role = 'guest';
    stopRoomHeartbeat();
    applyRoomPayload(payload);
    renderWait();
    toast(`${p.nick}님에게 방장을 넘겼습니다`);
    return true;
  }

  /* ---- 방 관리 모달 ---- */
  function renderHostPanel() {
    const body = $('#hostBody');
    if (!body) return;
    if (!isHost()) {
      body.innerHTML = '<p class="host-note">방장만 쓸 수 있는 화면입니다.</p>';
      return;
    }
    const nameVal = $('#hName') ? $('#hName').value : ROOM.name;
    const others = ROOM.players.filter((p) => p.id !== ROOM.hostId);
    body.innerHTML = `
      <div class="host-sec">
        <div class="hs-title">방 설정 <span>바꾸면 바로 참가자 화면에 적용됩니다</span></div>
        <label class="field"><span>방 이름</span><input id="hName" type="text" maxlength="16" value="${escapeHTML(nameVal || '')}"></label>
        <label class="field"><span>비밀번호 <i>${ROOM.locked ? '(설정됨 · 바꿀 때만 입력)' : '(없음 · 입력하면 잠금)'}</i></span><input id="hPw" type="text" maxlength="8" autocomplete="off" placeholder="${ROOM.locked ? '새 비밀번호' : '비워두면 공개방'}"></label>
        <div class="field"><span>최대 인원</span>
          <div class="seg" id="hMaxSeg">
            ${[2, 3, 4].map((n) => `<button type="button" data-max="${n}" class="${ROOM.max === n ? 'on' : ''}">${n}명</button>`).join('')}
          </div>
        </div>
        <div class="switchrow"><span>관전 허용 <b>${ROOM.specAllow ? '허용' : '받지 않음'}</b> · 최대 ${SPEC_MAX}명</span>
          <button class="btn ghost" type="button" data-hact="spec">${ROOM.specAllow ? '관전 끄기' : '관전 켜기'}</button>
        </div>
        <div class="rowbtns"><button class="btn primary" type="button" data-hact="save">설정 저장</button></div>
      </div>
      <div class="host-sec">
        <div class="hs-title">참가자 <span>${ROOM.players.length}/${ROOM.max}명</span></div>
        <ul class="host-list">
          ${ROOM.players.map((p) => `<li>
            <b>${escapeHTML(p.nick)}</b>${p.id === ROOM.hostId ? '<i class="hs-host">방장</i>' : ''}
            <span>${fmt(p.chips)}쩐${p.connected === false ? ' · 연결 끊김' : ''}</span>
            ${p.id !== ROOM.hostId ? `<div class="hs-btns">
              <button type="button" class="hs-kick" data-hact="kickp" data-pid="${p.id}">추방</button>
              <button type="button" class="hs-give" data-hact="give" data-pid="${p.id}">방장 넘기기</button>
            </div>` : ''}
          </li>`).join('')}
        </ul>
      </div>
      <div class="host-sec">
        <div class="hs-title">관전자 <span>${ROOM.specs.length}/${SPEC_MAX}명</span></div>
        <ul class="host-list">
          ${ROOM.specs.length ? ROOM.specs.map((s) => `<li>
            <b>👀 ${escapeHTML(s.nick)}</b><span>${s.connected === false ? '연결 끊김' : '관전 중'}</span>
            <div class="hs-btns"><button type="button" class="hs-kick" data-hact="kicks" data-sid="${s.id}">추방</button></div>
          </li>`).join('') : '<li class="hs-empty">아직 관전자가 없습니다</li>'}
        </ul>
      </div>
      <div class="host-sec">
        <div class="hs-title">친구 초대 <span>친구를 이 방으로 부름니다</span></div>
        <p class="host-note">친구가 수락하면 바로 들어오고, 비밀번호 방은 다시 묻지 않습니다. 친구가 게임 중이면 그 판이 끝난 뒤 옴니다.</p>
        <div class="rowbtns"><button class="btn primary" type="button" data-hact="invite">친구 초대</button></div>
      </div>
      <div class="host-sec">
        <div class="hs-title">방 파괴</div>
        <p class="host-note">방을 지우면 참가자·관전자 모두 로비로 돌아가고, 방 목록에서도 즉시 사라집니다.</p>
        <div class="rowbtns"><button class="btn ghost danger" type="button" data-hact="destroy">방 파괴</button></div>
      </div>`;
  }

  function applyHostSettings() {
    if (!isHost()) return;
    const name = ($('#hName') ? $('#hName').value : '').trim();
    const pw = ($('#hPw') ? $('#hPw').value : '').trim();
    if (name) ROOM.name = name.slice(0, 16);
    if (pw) { ROOM.pwHash = hashPw(pw); ROOM.locked = true; }
    const seg = $('#hMaxSeg .on');
    if (seg) ROOM.max = clamp(Number(seg.dataset.max) || ROOM.max, Math.max(2, ROOM.players.length), 4);
    ROOM.at = ROOM.at || Date.now();
    syncRoom();
    renderWait();
    renderHostPanel();
    toast('방 설정을 저장했습니다');
  }

  $('#hostBody').addEventListener('click', (e) => {
    if (e.target.closest('#hMaxSeg button')) {
      const b = e.target.closest('#hMaxSeg button');
      [...$('#hMaxSeg').children].forEach((x) => x.classList.toggle('on', x === b));
      return;
    }
    const b = e.target.closest('[data-hact]');
    if (!b || !isHost()) return;
    const act = b.dataset.hact;
    if (act === 'save') { applyHostSettings(); return; }
    if (act === 'invite') { closeModal('modalHost'); openInviteSheet(); return; }
    if (act === 'spec') {
      ROOM.specAllow = !ROOM.specAllow;
      syncRoom();
      renderWait();
      renderHostPanel();
      toast(ROOM.specAllow ? '관전을 허용합니다' : '관전을 받지 않습니다');
      return;
    }
    if (act === 'kickp') { kickPlayer(b.dataset.pid, 'host'); renderHostPanel(); return; }
    if (act === 'kicks') { kickSpec(b.dataset.sid); renderHostPanel(); return; }
    if (act === 'give') { giveHost(b.dataset.pid); closeModal('modalHost'); return; }
    if (act === 'destroy') {
      closeModal('modalHost');
      destroyRoom('host-closed', 'lobby');
      notice('방을 파괴했습니다. 참가자·관전자는 로비로 돌아갑니다.');
    }
  });

  /* ---- 방 정리 공통 ---- */
  function resetRoomState() {
    G.stop = true;
    if (G.nextTimer) { clearTimeout(G.nextTimer); G.nextTimer = null; }
    if (G.nextIv) { clearInterval(G.nextIv); G.nextIv = null; }
    clearTimer();
    hideResultCard();
    hideChoice();
    dropReserve();
    stopRoomHeartbeat();
    ROOM.id = null; ROOM.name = ''; ROOM.status = 'waiting';
    ROOM.players = []; ROOM.specs = []; ROOM.banned = []; ROOM.queue = [];
    ROOM.invTokens = [];
    ROOM.pending = false; roomRevSeen = 0;
    ROOM.hostId = null; ROOM.host = ''; ROOM.at = 0;
    ROOM.locked = false; ROOM.pwHash = '';
    pendingJoin = null; pendingSpec = null; pendingRoom = null;
    T = null; VIEW.role = null; VIEW.room = null;
    /* 방을 떠나면 채팅도 비운다 — 메모리에 쌓인 남의 방 대화를 남기지 않는다 */
    CHAT.msgs = []; CHAT.unread = 0; CHAT.sig = '';
    renderChat();
    renderChatFab();
  }

  /** 방 파괴 — 모두에게 알리고 retained 까지 지운 뒤 이동 */
  function destroyRoom(reason, dest) {
    const mode = ROOM.mode || lobbyMode || 2;
    const id = ROOM.id;
    if (id) {
      Net.sendRoom({ t: 'closed', reason: reason || 'host-left', roomId: id, by: ROOM.host });
      Net.clearRegistry(id);
      Net.leaveRoom();
    }
    resetRoomState();
    if (dest === 'home') goHome();
    else openLobby(mode);
  }

  /** 방장이 나가기 버튼을 눌렀을 때 — 파괴/위임 선택 */
  function hostLeaveRequest() {
    const others = ROOM.players.filter((p) => p.id !== ROOM.hostId);
    if (!ROOM.id || !others.length) {
      destroyRoom('host-left', 'home');
      return;
    }
    const canGive = ROOM.status !== 'playing' && !handLive();
    const next = others[0];
    $('#lvText').textContent = canGive
      ? `방장이 나가면 ‘${ROOM.name}’ 방을 지웁니다. 방장을 ${next.nick}님에게 넘기고 나갈 수도 있습니다. (참가자·관전자에게 바로 알립니다)`
      : `게임이 진행 중이라 방장을 넘길 수 없습니다. 나가면 ‘${ROOM.name}’ 방이 파괴되고 모두 로비로 돌아갑니다.`;
    const give = $('#lvGive');
    give.hidden = !canGive;
    give.textContent = canGive ? `방장 넘기고 나가기 (${next.nick})` : '방장 넘기고 나가기';
    $('#lvDestroy').onclick = () => {
      closeModal('modalLeave');
      destroyRoom('host-left', 'home');
      toast('방을 파괴했습니다');
    };
    give.onclick = () => {
      if (!canGive) return;
      closeModal('modalLeave');
      if (giveHost(next.id)) leaveRoom();
    };
    openModal('modalLeave');
  }

  function kickFromRoom(pid, reason) {
    kickPlayer(pid, reason || 'bankrupt');
  }

  function closeRoomAsHost() {
    destroyRoom('host-bankrupt', 'home');
  }

  function leaveRoom() {
    dropReserve();
    G.stop = true;
    if (isHost()) {
      hostLeaveRequest();
      return;
    }
    if (isSpec()) {
      if (ROOM.id) Net.sendRoom({ t: 'leaveSpec', from: Net.SID });
      Net.leaveRoom();
      resetRoomState();
      openLobby(lobbyMode);
      return;
    }
    if (VIEW.role === 'guest') {
      const me = T && T.players.find((p) => p.id === VIEW.myId);
      if (me) { W.chips = Math.max(0, me.chips); saveWallet(); }
      Net.sendRoom({ t: 'leave', from: Net.SID });
      Net.leaveRoom();
      resetRoomState();
      goHome();
    }
  }

  /* =========================================================
     채팅 — 방 채널(대기실·게임)로 참가자·관전자 모두에게
     ========================================================= */
  const CHAT = { msgs: [], open: false, unread: 0, lastAt: 0, sig: '', ready: false };
  const CHAT_MAX = 60;
  const CHAT_ROLE = { host: '방장', guest: '참가', spec: '관전', solo: '연습' };

  const chatInRoom = () => !!ROOM.id && (VIEW.role === 'host' || VIEW.role === 'guest' || isSpec());

  function myChatRole() {
    if (VIEW.role === 'host') return 'host';
    if (isSpec()) return 'spec';
    if (VIEW.role === 'guest') return 'guest';
    return 'solo';
  }

  function chatTime(ts) {
    const d = new Date(ts || Date.now());
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  /** 화면에 한 줄 붙인다 (중복 id 는 무시) */
  function pushChat(m) {
    if (!m) return;
    const text = String(m.text == null ? '' : m.text).replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!text) return;
    const at = Number(m.at) || Date.now();
    const id = String(m.id || ((m.sid || 'x') + '@' + at + ':' + text.slice(0, 6)));
    if (CHAT.msgs.some((x) => x.id === id)) return;
    CHAT.msgs.push({
      id, sid: String(m.sid || ''), nick: String(m.nick || '익명').slice(0, 10),
      role: (m.role === 'host' || m.role === 'spec' || m.role === 'solo') ? m.role : 'guest',
      sys: !!m.sys, text, at,
    });
    if (CHAT.msgs.length > CHAT_MAX) CHAT.msgs = CHAT.msgs.slice(-CHAT_MAX);
    CHAT.sig = '';
    renderChat();
    if (CHAT.open) scrollChat();
    else { CHAT.unread++; renderChatFab(); }
  }

  /** 시스템 한 줄 — 멀티에서는 방장만 방에 뿌려 중복을 막는다 */
  function chatSys(text, publish) {
    const at = Date.now();
    const msg = {
      t: 'chat', id: 'sys-' + at + '-' + Math.random().toString(36).slice(2, 6),
      sid: '', nick: '', role: 'guest', sys: true, text: String(text).slice(0, 120), at,
    };
    pushChat(msg);
    if (publish && isHost() && ROOM.id) Net.sendRoom(msg);
  }

  /** 방에서 오는 채팅 — 아는 사람(참가자·관전자·방장)만 받는다 */
  function acceptChat(msg) {
    if (!msg || !msg.text) return;
    if (msg.sys) { pushChat(msg); return; }
    const sid = String(msg.sid || '');
    if (!sid) return;
    const known = sid === VIEW.myId || sid === Net.SID
      || ROOM.players.some((p) => p.id === sid) || ROOM.specs.some((s) => s.id === sid);
    if (!known) return;
    pushChat(msg);
  }

  function sendChat(raw) {
    const text = String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!text) return false;
    const now = Date.now();
    if (now - CHAT.lastAt < 450) { toast('너무 빨리 보냈습니다', true); return false; }
    CHAT.lastAt = now;
    const msg = { t: 'chat', id: Net.SID + '@' + now, sid: Net.SID, nick: W.nick || '익명', role: myChatRole(), text, at: now };
    pushChat(msg);
    if (chatInRoom()) Net.sendRoom(msg);
    return true;
  }

  function renderChatFab() {
    const b = $('#chatUnread');
    if (b) {
      b.hidden = !CHAT.unread;
      b.textContent = CHAT.unread > 99 ? '99+' : String(CHAT.unread);
    }
    const fold = $('#chatFold');
    if (fold && !CHAT.open) fold.textContent = CHAT.unread ? `펴기 ▴ · ${CHAT.unread}` : '펴기 ▴';
  }

  function scrollChat() {
    const list = $('#chatList');
    if (list) list.scrollTop = list.scrollHeight;
  }

  function renderChat() {
    const list = $('#chatList');
    if (!list) return;
    const where = $('#chatWhere');
    if (where) {
      where.textContent = chatInRoom()
        ? (ROOM.name || '방') + (isSpec() ? ' · 관전' : '')
        : (VIEW.role === 'solo' ? '연습모드 · 나만 보임' : '대기');
    }
    const sig = CHAT.msgs.map((m) => m.id).join('|') + '|' + VIEW.myId;
    if (CHAT.sig === sig) return;
    CHAT.sig = sig;
    list.innerHTML = CHAT.msgs.length ? CHAT.msgs.map((m) => (m.sys
      ? `<div class="ch-sys">${escapeHTML(m.text)}</div>`
      : `<div class="ch-row${m.sid === Net.SID ? ' me' : ''}">
          <span class="ch-n">${escapeHTML(m.nick)}</span>
          <span class="ch-r ${m.role}">${CHAT_ROLE[m.role] || '참가'}</span>
          <span class="ch-t">${escapeHTML(m.text)}</span>
          <span class="ch-at">${chatTime(m.at)}</span>
        </div>`)).join('')
      : '<div class="ch-sys">아직 대화가 없습니다. 먼저 인사해 보세요.</div>';
  }

  function setChatOpen(on, focus) {
    CHAT.open = !!on;
    if (W.chatOpen !== CHAT.open) { W.chatOpen = CHAT.open; saveWallet(); }
    const dock = $('#chatDock');
    if (dock) dock.dataset.open = CHAT.open ? '1' : '0';
    const panel = $('#chatPanel');
    if (panel) panel.classList.toggle('folded', !CHAT.open);
    const fold = $('#chatFold');
    if (fold) fold.textContent = CHAT.open ? '접기 ▾' : '펴기 ▴';
    if (CHAT.open) {
      CHAT.unread = 0;
      renderChatFab();
      CHAT.sig = '';
      renderChat();
      scrollChat();
      if (focus && innerWidth >= 900) {
        setTimeout(() => { const i = $('#chatInput'); if (i) i.focus(); }, 130);
      }
    }
  }

  /** 데스크톱은 오른쪽·대기실에 붙박이로(판을 가리지 않게), 휴대폰은 떠 있는 접이식으로 */
  function mountChat() {
    const panel = $('#chatPanel');
    const dock = $('#chatDock');
    if (!panel || !dock) return;
    const wide = innerWidth >= 900;
    const slot = !wide ? null
      : (screen === 'scGame' ? $('#chatSlotGame') : screen === 'scWait' ? $('#chatSlotWait') : null);
    if (slot) {
      if (panel.parentElement !== slot) slot.appendChild(panel);
      panel.classList.add('inline');
    } else {
      if (panel.parentElement !== dock) dock.appendChild(panel);
      panel.classList.remove('inline');
    }
    panel.classList.toggle('folded', !CHAT.open);
    dock.classList.toggle('inline-mode', !!slot);
  }

  /** 채팅창 기본 상태 — 데스크톱은 펼침, 휴대폰은 접어서 판을 가리지 않는다 */
  function chatDefault() {
    if (W.chatOpen === true || W.chatOpen === false) return W.chatOpen;
    return innerWidth >= 900;
  }
  function chatEnterRoom() {
    if (!CHAT.ready) { CHAT.ready = true; setChatOpen(chatDefault(), false); }
    mountChat();
    renderChat();
  }

  /** 채팅 도크를 아래 버튼 줄(베팅 버튼·대기실 발판) 바로 위에 앉힌다 */
  function placeChatDock() {
    let h = 0;
    if (screen === 'scGame') {
      const bar = $('#actionBar');
      if (bar) h += Math.round(bar.getBoundingClientRect().height);
      const lb = $('#leaveBar');
      if (lb && !lb.hidden) h += Math.round(lb.getBoundingClientRect().height);
    } else if (screen === 'scWait') {
      const foot = document.querySelector('.wait-foot');
      if (foot) h += Math.round(foot.getBoundingClientRect().height);
    }
    document.documentElement.style.setProperty('--chatgap', (h + 10) + 'px');
  }

  $('#chatFab').onclick = () => setChatOpen(true, true);
  $('#chatFold').onclick = () => setChatOpen(!CHAT.open);
  $('#chatForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const inp = $('#chatInput');
    if (!inp) return;
    if (sendChat(inp.value)) inp.value = '';
  });

  /* =========================================================
     섯다 룰 튜토리얼 — 처음 온 사람만 자동으로, 홈에서 언제든
     ========================================================= */
  const TUTO = [
    {
      title: '한 판은 이렇게 흘러갑니다',
      html: `
        <div class="tuto-b">
          <p class="tuto-lead">2~5명이 한 탁에 앉아 <b>족보</b>로 겨룹니다. 2장 패방과 3장 패방이 있습니다.</p>
          <div class="tuto-flow">
            <div class="tf"><i>2장 패방</i><b>패 2장 → 공개 카드 1장 선택(5초) → 베팅 1회 → 쇼다운</b></div>
            <div class="tf"><i>3장 패방</i><b>패 2장 → 공개 카드 1장 선택 → 1차 베팅 → 세 번째 장 쪼기 → 2차 베팅 → 3장 중 쓸 2장 선택(5초) → 쇼다운</b></div>
          </div>
          <ul class="tuto-list">
            <li><b>공개 카드</b> — 두 장 중 한 장만 먼저 보여 줍니다. 상대도 내 공개 카드를 봅니다.</li>
            <li><b>쪼기</b> — 세 번째 장을 밀어서 까는 연출. 시간이 지나면 자동으로 까집니다.</li>
            <li><b>선</b> — 첫 판은 무작위, 그 다음부터는 직전 판을 이긴 사람이 먼저 겁니다.</li>
            <li><b>판돈</b> — 시작할 때 모두 같은 기준액을 내고 쌓입니다. 다이하면 그 판에서 빠지고, 한 명만 남으면 판돈을 가져갑니다(이때 패는 공개하지 않습니다).</li>
          </ul>
        </div>`,
    },
    {
      title: '족보 — 강한 순서',
      html: `
        <div class="tuto-b">
          <p class="tuto-lead">위로 갈수록 셉니다. 같은 끗이면 숫자가 큰 쪽이 이깁니다.</p>
          <div class="tuto-ladder">
            <div class="tl tl-top"><i>최강</i><b>광땡</b><span>38광땡 &gt; 18광땡 = 13광땡 (3·8광 / 1·8광 / 1·3광)</span></div>
            <div class="tl"><i>땡</i><b>같은 월 두 장</b><span>장땡(10월) &gt; 9땡 &gt; … &gt; 1땡</span></div>
            <div class="tl"><i>특수</i><b>알리 ~ 세륙</b><span>알리(1+2) · 독사(1+4) · 구삥(1+9) · 장삥(1+10) · 장사(4+10) · 세륙(4+6)</span></div>
            <div class="tl"><i>끗</i><b>두 장 합의 끝자리</b><span>갑오(9끗) &gt; 8끗 &gt; … &gt; 1끗</span></div>
            <div class="tl tl-bot"><i>약함</i><b>망통</b><span>합이 0 또는 10의 배수 — 가장 약합니다</span></div>
          </div>
          <p class="tuto-note">전체 순위표는 홈·게임 화면의 <b>족보표</b> 버튼에서 언제든 볼 수 있습니다.</p>
        </div>`,
    },
    {
      title: '특수패 — 조건이 맞으면 순위를 뛰어넘습니다',
      html: `
        <div class="tuto-b">
          <div class="tuto-sp">
            <div class="ts"><b>땡잡이</b><span class="ts-c">3월 + 7월</span><p>상대가 <b>1~9땡</b>이면 그 땡을 잡습니다. 상대가 땡이 아니면 낮은 패로 계산됩니다.</p></div>
            <div class="ts"><b>암행어사</b><span class="ts-c">4월 + 7월</span><p>상대가 <b>광땡</b>이면 그 광땡을 잡습니다. 조건이 맞지 않으면 낮은 패로 계산됩니다.</p></div>
            <div class="ts"><b>구사</b><span class="ts-c">4 + 9</span><p>내 패가 약할 때 판을 뒤집고 <b>판돈을 그대로 다음 판으로</b> 넘깁니다(재경기).</p></div>
            <div class="ts"><b>멍텅구리 구사</b><span class="ts-c">4월 열끗 + 9월 열끗</span><p>구사의 강한 형태 — 뒤집을 수 있는 상대 패의 범위가 더 넓습니다.</p></div>
          </div>
          <p class="tuto-note">특수패는 카드 종류가 아니라 <b>월(숫자)</b>로 판정합니다.</p>
        </div>`,
    },
    {
      title: '베팅 용어',
      html: `
        <div class="tuto-b">
          <ul class="tuto-list tight">
            <li><b>체크</b> — 돈을 내지 않고 차례를 넘깁니다(앞사람도 안 냈을 때).</li>
            <li><b>콜</b> — 앞사람이 낸 만큼 따라 냅니다.</li>
            <li><b>삥</b> — 기준액만큼 올립니다.</li>
            <li><b>따당</b> — 앞 베팅의 2배로 올립니다.</li>
            <li><b>하프</b> — 판돈의 절반을 겁니다.</li>
            <li><b>맥스</b> — 낼 수 있는 만큼 가장 크게 겁니다(남은 쩐 한도).</li>
            <li><b>올인</b> — 가진 쩐을 전부 걸고, 쇼다운까지 남습니다.</li>
            <li><b>다이</b> — 이번 판을 포기하고 빠집니다. 패는 공개되지 않습니다.</li>
          </ul>
          <p class="tuto-note">베팅은 10초 안에 정합니다. 시간이 지나면 자동으로 체크(또는 다이)됩니다.</p>
        </div>`,
    },
  ];
  let tutoStep = 0;

  function openTuto(step) {
    tutoStep = Math.max(0, Math.min(TUTO.length - 1, Number(step) || 0));
    renderTuto();
    openModal('modalTuto');
    if (!W.tutoSeen) { W.tutoSeen = true; saveWallet(); }
  }

  function renderTuto() {
    const body = $('#tutoBody');
    if (!body) return;
    const t = TUTO[tutoStep];
    body.innerHTML = `<div class="tuto-head"><span class="tuto-step">${tutoStep + 1} / ${TUTO.length}</span><h3>${t.title}</h3></div>${t.html}`;
    body.scrollTop = 0;
    const dots = $('#tutoDots');
    if (dots) dots.innerHTML = TUTO.map((_, i) => `<i class="${i === tutoStep ? 'on' : ''}"></i>`).join('');
    const prev = $('#tutoPrev');
    if (prev) prev.disabled = tutoStep === 0;
    const next = $('#tutoNext');
    if (next) next.textContent = tutoStep === TUTO.length - 1 ? '닫기' : '다음';
  }
  $('#tutoPrev').onclick = () => { if (tutoStep > 0) { tutoStep--; renderTuto(); } };
  $('#tutoNext').onclick = () => {
    if (tutoStep >= TUTO.length - 1) { closeModal('modalTuto'); return; }
    tutoStep++;
    renderTuto();
  };
  $('#tutoSkip').onclick = () => closeModal('modalTuto');
  $('#tutoX').onclick = () => closeModal('modalTuto');

  /* =========================================================
     내 정보 저장 코드 — 닉네임·쩐·통장·쿠폰·전적을 한 줄로
     ========================================================= */
  function fnv1a(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return (h >>> 0).toString(36);
  }
  function b64enc(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function b64dec(s) {
    const t = String(s).replace(/-/g, '+').replace(/_/g, '/');
    const pad = t + '='.repeat((4 - (t.length % 4)) % 4);
    const bin = atob(pad);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function packSave() {
    const obj = {
      v: 1, t: Date.now(),
      n: (ACC && ACC.nick) || W.nick || '', c: Math.round(W.chips), b: Math.round(bankVal()),
      w: W.wins | 0, l: W.losses | 0, d: W.draws | 0,
      uc: W.usedCoupons || [], st: statsOf(),
      /* 누적 플레이 시간과 업적·챕터 보상 수령 기록도 함께 옮긴다 */
      ps: Math.max(0, Math.round(Number(W.playSec) || 0)),
      arw: normStampMap(W.achRw), crw: normStampMap(W.chRw),
      /* a45 — 💎 보석과 보석 보상 수령 기록 */
      gm: Math.max(0, Math.round(Number(W.gems) || 0)),
      grw: normStampMap(W.gemRw), cgrw: normStampMap(W.chGemRw),
      /* a43 — 산 유료 꾸미기와 고른 배경·테두리·칭호 */
      co: Array.isArray(W.cosOwned) ? W.cosOwned.slice(0, 200) : [], cs: cosOf(),
      /* v2.20.0 — 관리자 지급·전체 뿌리기 아이템(되팔기 불가)도 저장 코드에 함께 옮긴다 */
      gd: Array.isArray(W.granted) ? W.granted.slice(0, 200) : [],
      /* a48 — 📅 출석 진행 · 🎁 무료 상자 수령 시각 · ⚡ 오늘의 특가 */
      at: normAtt(W.att), bx: normStampMap(W.bx), dl: normDeal(W.deal),
      se: Array.isArray(W.secretEmotes) ? W.secretEmotes.slice(0, 60) : [],
      fe: Array.isArray(W.favEmotes) ? W.favEmotes.slice(0, 40) : [],
      nc: Array.isArray(W.newCos) ? W.newCos.slice(0, 200) : [],
      as: W.aiSent | 0, ar: W.aiRating | 0, ah: W.aiHist || [], ra: W.recentAi || [], ro: W.aiRoster || [],
      mo: W.mode, ac: W.aiCount,
      /* a211 — 최근 10경기 기록 */
      rh: recentPub(),
      /* v2.13.0 — 💳 신용 · 대출 · 소비 누계 */
      ln: normLoan(W.loan),
      cp: Math.max(0, Math.round(Number(W.creditPenalty) || 0)),
      rc: Math.max(0, Math.round(Number(W.repaidCount) || 0)),
      sm: Math.max(0, Math.round(Number(W.spentMoney) || 0)),
      /* v2.14.0 — 💰 통장 이자(기산점·누적·횟수) · 신용·출석·선물 누적 */
      bia: Math.max(0, Math.round(Number(W.bankInterestAt) || 0)),
      bit: Math.max(0, Math.round(Number(W.bankInterestTotal) || 0)),
      bic: Math.max(0, Math.round(Number(W.bankInterestCount) || 0)),
      ltc: Math.max(0, Math.round(Number(W.loanTakenCount) || 0)),
      cb: Math.max(0, Math.min(6, Math.round(Number(W.creditBest) || 0))),
      atn: Math.max(0, Math.round(Number(W.attendTotal) || 0)),
      atc: Math.max(0, Math.round(Number(W.attendCycles) || 0)),
      gst: Math.max(0, Math.round(Number(W.giftSentTotal) || 0)),
      blc: Math.max(0, Math.round(Number(W.bigLoanClean) || 0)),
      /* v2.16.0 — 새 업적 판정용 누적 기록 */
      cbe: W.creditBadEver ? 1 : 0, crl: W.creditRecoveredLoan ? 1 : 0, cre: W.creditRecovered ? 1 : 0,
      cla: Math.max(0, Math.round(Number(W.cliffLowAt) || 0)), clr: Math.max(0, Math.round(Number(W.cliffRevives) || 0)),
      bdp: Math.max(0, Math.round(Number(W.bigDeposits) || 0)), gsd: Math.max(0, Math.round(Number(W.gemSantaDays) || 0)), gsk: W.gemSantaDay || '',
      dmd: W.dailyMillionDone ? 1 : 0,
      /* 계정 정보 — 다른 기기에서 같은 계정으로 이어서 로그인할 수 있게 */
      s: ACC ? ACC.salt : '', h: ACC ? ACC.hash : '',
    };
    const bodyTxt = b64enc(JSON.stringify(obj));
    return 'SD1-' + bodyTxt + '-' + fnv1a(bodyTxt);
  }

  /** 코드 검증 — 형식·체크섬·값 범위를 모두 통과해야 데이터를 돌려준다 */
  function unpackSave(raw) {
    const txt = cleanSaveInput(raw);
    if (!txt) return { err: '저장 코드를 붙여넣어 주세요.' };
    const m = txt.match(/^SD1-([A-Za-z0-9_-]+)-([0-9a-z]{1,10})$/);
    if (!m) return { err: '저장 코드 형식이 아닙니다. 코드를 빠뜨리지 말고 그대로 붙여넣어 주세요.' };
    if (fnv1a(m[1]) !== m[2]) return { err: '코드가 손상되었습니다. 복사한 코드를 다시 확인해 주세요.' };
    let obj = null;
    try { obj = JSON.parse(b64dec(m[1])); } catch (e) { obj = null; }
    if (!obj || typeof obj !== 'object') return { err: '코드를 읽을 수 없습니다.' };
    if (obj.v !== 1) return { err: '이 버전에서는 읽을 수 없는 코드입니다.' };
    const num = (v, def) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : (def || 0));
    const nick = typeof obj.n === 'string' ? obj.n.trim().replace(/\s+/g, ' ') : '';
    if (nick.length < 2) return { err: '닉네임이 담기지 않은 코드입니다.' };
    const chips = Math.max(0, num(obj.c, DEF.chips));
    const bank = Math.max(0, num(obj.b, 0));
    if (chips > 1e15 || bank > 1e15) return { err: '금액이 비정상인 코드입니다.' };
    return {
      data: {
        nick: nick.slice(0, 10),
        salt: typeof obj.s === 'string' ? obj.s : '',
        hash: typeof obj.h === 'string' ? obj.h : '',
        chips, bank,
        wins: Math.max(0, num(obj.w, 0)), losses: Math.max(0, num(obj.l, 0)), draws: Math.max(0, num(obj.d, 0)),
        usedCoupons: Array.isArray(obj.uc) ? obj.uc.filter((c) => typeof c === 'string').slice(0, 50) : [],
        stats: normStats(obj.st, { wins: num(obj.w, 0), losses: num(obj.l, 0), draws: num(obj.d, 0) }),
        playSec: Math.min(1e9, Math.max(0, num(obj.ps, 0))),
        achRw: normStampMap(obj.arw), chRw: normStampMap(obj.crw),
        gems: Math.min(1e9, Math.max(0, num(obj.gm, 0))),
        gemRw: normStampMap(obj.grw), chGemRw: normStampMap(obj.cgrw),
        cosOwned: normCosOwned(obj.co), granted: normCosOwned(obj.gd), cos: normCos(obj.cs),
        att: normAtt(obj.at), bx: normStampMap(obj.bx), deal: normDeal(obj.dl),
        secretEmotes: Array.isArray(obj.se) ? obj.se.filter((x) => typeof x === 'string').slice(0, 60) : [],
        favEmotes: Array.isArray(obj.fe) ? obj.fe.filter((x) => typeof x === 'string' && x.length <= 10).slice(0, 40) : [],
        newCos: Array.isArray(obj.nc) ? obj.nc.filter((x) => typeof x === 'string' && x.length <= 10).slice(0, 200) : [],
        aiSent: Math.max(0, num(obj.as, 0)),
        aiRating: Math.max(0, num(obj.ar, 1000)),
        aiHist: Array.isArray(obj.ah) ? obj.ah.filter((x) => x === 'w' || x === 'l' || x === 'd').slice(-10) : [],
        recentAi: Array.isArray(obj.ra) ? obj.ra.filter((x) => typeof x === 'string').slice(-8) : [],
        aiRoster: Array.isArray(obj.ro) ? obj.ro.filter((r) => r && r.prof && typeof r.prof.name === 'string').slice(0, 8) : [],
        mode: obj.mo === 3 ? 3 : 2,
        aiCount: [1, 2, 3, 4].includes(obj.ac) ? obj.ac : 2,
        recentHands: Array.isArray(obj.rh) ? obj.rh.map(normRecentOne).filter(Boolean).slice(0, RECENT_MAX) : [],
        /* v2.13.0 — 💳 신용 · 대출 */
        loan: normLoan(obj.ln),
        creditPenalty: Math.max(0, Math.min(9999, num(obj.cp, 0))),
        repaidCount: Math.max(0, Math.min(999999, num(obj.rc, 0))),
        spentMoney: Math.max(0, Math.min(1e15, num(obj.sm, 0))),
        /* v2.14.0 — 💰 통장 이자 · 신용·출석·선물 누적 */
        bankInterestAt: Math.max(0, num(obj.bia, 0)),
        bankInterestTotal: Math.max(0, Math.min(1e15, num(obj.bit, 0))),
        bankInterestCount: Math.max(0, Math.min(9999999, num(obj.bic, 0))),
        loanTakenCount: Math.max(0, Math.min(9999999, num(obj.ltc, 0))),
        creditBest: Math.max(0, Math.min(6, num(obj.cb, 0))),
        attendTotal: Math.max(0, Math.min(9999999, num(obj.atn, 0))),
        attendCycles: Math.max(0, Math.min(9999999, num(obj.atc, 0))),
        giftSentTotal: Math.max(0, Math.min(9999999, num(obj.gst, 0))),
        bigLoanClean: Math.max(0, Math.min(9999999, num(obj.blc, 0))),
        /* v2.16.0 — 새 업적 판정용 누적 기록 */
        creditBadEver: !!num(obj.cbe, 0), creditRecoveredLoan: !!num(obj.crl, 0), creditRecovered: !!num(obj.cre, 0),
        cliffLowAt: Math.max(0, num(obj.cla, 0)), cliffRevives: Math.max(0, Math.min(9999999, num(obj.clr, 0))),
        bigDeposits: Math.max(0, Math.min(9999999, num(obj.bdp, 0))), gemSantaDays: Math.max(0, Math.min(9999999, num(obj.gsd, 0))),
        gemSantaDay: typeof obj.gsk === 'string' ? obj.gsk.slice(0, 10) : '', dailyMillionDone: !!num(obj.dmd, 0),
      },
    };
  }

  function setSaveMsg(text, bad) {
    const el = $('#saveMsg');
    if (!el) return;
    el.textContent = text || '';
    el.classList.toggle('bad', !!bad);
  }

  function openSaveCode() {
    const out = $('#saveOut');
    const hasAcct = !!ACC;
    if (out) {
      out.value = hasAcct ? packSave() : '';
      out.disabled = !hasAcct;
      out.placeholder = hasAcct ? '' : '로그인하면 내 저장 코드가 표시됩니다.';
    }
    const copyBtn = $('#saveCopy');
    if (copyBtn) copyBtn.disabled = !hasAcct;
    const inp = $('#saveIn');
    if (inp) inp.value = '';
    setSaveMsg(hasAcct ? '' : '로그인 없이도, 아래에 저장 코드를 붙여넣고 불러오면 계정을 되살릴 수 있습니다. (서바이벌 MG1- 저장 코드도 계정 복원에 쓸 수 있습니다)');
    openModal('modalSave');
  }

  async function copySaveCode() {
    const out = $('#saveOut');
    if (!out || !ACC) { setSaveMsg('먼저 로그인해 주세요.', true); return; }
    const code = out.value || packSave();
    out.value = code;
    try {
      await navigator.clipboard.writeText(code);
      setSaveMsg('저장 코드를 복사했습니다. 카톡·메모 등 안전한 곳에 보관하세요.');
    } catch (e) {
      out.focus();
      out.select();
      setSaveMsg('복사가 막혀 있습니다 — 코드가 선택되었으니 직접 복사(Ctrl+C)해 주세요.', true);
    }
  }

  /** 코드에 담긴 지갑 정보를 W 모양으로 만든다 */
  function walletFromSave(d) {
    return Object.assign({}, DEF, {
      chips: d.chips, bank: d.bank,
      wins: d.wins, losses: d.losses, draws: d.draws,
      usedCoupons: d.usedCoupons, stats: d.stats,
      playSec: d.playSec || 0, achRw: d.achRw || {}, chRw: d.chRw || {},
      gems: d.gems || 0, gemRw: d.gemRw || {}, chGemRw: d.chGemRw || {},
      cosOwned: d.cosOwned || [], granted: d.granted || [], cos: normCos(d.cos), secretEmotes: d.secretEmotes || [],
      favEmotes: d.favEmotes || [], newCos: d.newCos || [],
      att: normAtt(d.att), bx: d.bx || {}, deal: normDeal(d.deal),
      aiSent: d.aiSent, aiRating: d.aiRating,
      aiHist: d.aiHist, recentAi: d.recentAi, aiRoster: d.aiRoster,
      mode: d.mode, aiCount: d.aiCount,
      recentHands: Array.isArray(d.recentHands) ? d.recentHands.map(normRecentOne).filter(Boolean).slice(0, RECENT_MAX) : [],
      loan: normLoan(d.loan), creditPenalty: d.creditPenalty || 0, repaidCount: d.repaidCount || 0, spentMoney: d.spentMoney || 0,
      bankInterestAt: d.bankInterestAt || 0, bankInterestTotal: d.bankInterestTotal || 0, bankInterestCount: d.bankInterestCount || 0,
      loanTakenCount: d.loanTakenCount || 0, creditBest: d.creditBest || 0,
      attendTotal: d.attendTotal || 0, attendCycles: d.attendCycles || 0,
      giftSentTotal: d.giftSentTotal || 0, bigLoanClean: d.bigLoanClean || 0,
      creditBadEver: !!d.creditBadEver, creditRecoveredLoan: !!d.creditRecoveredLoan, creditRecovered: !!d.creditRecovered,
      cliffLowAt: d.cliffLowAt || 0, cliffRevives: d.cliffRevives || 0, bigDeposits: d.bigDeposits || 0,
      gemSantaDays: d.gemSantaDays || 0, gemSantaDay: d.gemSantaDay || '', dailyMillionDone: !!d.dailyMillionDone,
    });
  }

  /** 저장 코드 입력값 정리 — 줄바꿈·공백·스마트 대시를 걷어내고 접두사를 대문자로 */
  function cleanSaveInput(raw) {
    return String(raw || '')
      .replace(/[\u2013\u2014\u2212]/g, '-')
      .replace(/\s+/g, '')
      .replace(/^(sd1|mg1)-/i, (s) => s.toUpperCase());
  }

  /** 서바이벌(MG1) 저장 코드 읽기 — 서바이벌·섯다는 같은 공용 계정이라 섯다에서도 계정을 이어 받는다 */
  function unpackForeignSave(raw) {
    const txt = cleanSaveInput(raw);
    if (!txt) return { err: '저장 코드를 붙여넣어 주세요.' };
    const m = txt.match(/^MG1-([A-Za-z0-9_-]+)-([0-9a-z]{1,10})$/);
    if (!m) return { err: 'SD1- 또는 MG1- 로 시작하는 저장 코드 형식이 아닙니다.' };
    if (fnv1a(m[1]) !== m[2]) return { err: '코드가 손상되었습니다. 복사한 코드를 다시 확인해 주세요.' };
    let obj = null;
    try { obj = JSON.parse(b64dec(m[1])); } catch (e) { obj = null; }
    if (!obj || typeof obj !== 'object') return { err: '코드를 읽을 수 없습니다.' };
    if (obj.v !== 1) return { err: '이 버전에서는 읽을 수 없는 코드입니다.' };
    const nick = typeof obj.n === 'string' ? obj.n.trim().replace(/\s+/g, ' ') : '';
    if (nick.length < 2) return { err: '닉네임이 담기지 않은 코드입니다.' };
    if (!obj.s || !obj.h) return { err: '계정 정보가 담기지 않은 코드입니다.' };
    return { data: { nick: nick.slice(0, 10), salt: String(obj.s), hash: String(obj.h) } };
  }

  /** 저장 코드를 계정 지갑에 적용하고 새로고침 — 지갑은 코드 내용으로 덮어쓴다 */
  function applySaveToAccount(acc, d, legacy) {
    const w = Object.assign(walletFromSave(d), { nick: acc.nick });
    const txt = JSON.stringify(w);
    try {
      localStorage.setItem(WKEY_OF(acc.id), txt);
      localStorage.setItem(MIG_KEY, acc.id);
      if (localStorage.getItem(WKEY_OF(acc.id)) !== txt) throw new Error('write failed');
    } catch (e) {
      setSaveMsg('브라우저 저장 공간에 지갑을 저장하지 못했습니다 — 시크릿 모드이거나 저장 공간이 가득 찼는지 확인해 주세요.', true);
      return;
    }
    try { sessionStorage.setItem('seotda.justRestored', JSON.stringify({ nick: acc.nick, chips: d.chips, bank: d.bank, legacy: !!legacy })); } catch (e) { /* ignore */ }
    location.reload();
  }

  function importSaveCode() {
    const inp = $('#saveIn');
    const txt = cleanSaveInput(inp ? inp.value : '');
    if (!txt) { setSaveMsg('저장 코드를 붙여넣어 주세요.', true); return; }
    /* 서바이벌 저장 코드(MG1-...) — 같은 공용 계정이므로 섯다에서도 계정을 이어 받는다 */
    if (/^MG1-/.test(txt)) {
      const fr = unpackForeignSave(txt);
      if (fr.err) { setSaveMsg(fr.err, true); return; }
      const fd = fr.data;
      const ad = Store.adopt({ n: fd.nick, s: fd.salt, h: fd.hash });
      if (ad.err) { setSaveMsg(ad.err, true); return; }
      try { sessionStorage.setItem('seotda.justRestored', JSON.stringify({ nick: ad.account.nick, kind: 'MG1' })); } catch (e) { /* ignore */ }
      location.reload();
      return;
    }
    const r = unpackSave(txt);
    if (r.err) { setSaveMsg(r.err, true); return; }
    const d = r.data;
    /* 계정 정보가 없는 예전 코드(v4.1 이하) */
    if (!d.salt || !d.hash) {
      if (!ACC) {
        /* 로그인 전이면 코드의 닉네임으로 이 기기 계정을 만들고 지갑을 복원한다 (비밀번호는 나중에 정한다) */
        const ao = Store.adoptOpen(d.nick);
        if (ao.err) { setSaveMsg(ao.err, true); return; }
        applySaveToAccount(ao.account, d, true);
        return;
      }
      W = Object.assign({}, DEF, walletFromSave(d), { nick: ACC.nick });
      applyWalletState();
      saveWallet();
      Net.setNick(W.nick);
      closeModal('modalSave');
      goHome();
      renderHome();
      toast(`저장 코드를 불러왔습니다 — 손에 든 쩐 ${fmt(W.chips)} · 통장 ${fmt(W.bank)}`);
      return;
    }
    /* 계정 정보가 있는 코드 — 이 기기에 같은 닉네임 계정이 있으면 그 계정 정보(비밀번호 해시 포함)를
       코드에 맞추고, 없으면 새로 만든다. 어느 쪽이든 그 계정으로 로그인된 상태가 된다. */
    const ad = Store.adopt({ n: d.nick, s: d.salt, h: d.hash });
    if (ad.err) { setSaveMsg(ad.err, true); return; }
    applySaveToAccount(ad.account, d, false);
  }
  $('#saveCopy').onclick = copySaveCode;
  $('#saveLoad').onclick = importSaveCode;

  /* ---------------------------------------------------------
     나가기 예약 — 판이 끝난 뒤 자동 퇴장
     --------------------------------------------------------- */
  /** 판이 돌아가는 중인가 (정산 화면·대기 상태가 아님) */
  function handLive() {
    if (isSpec()) return false;
    return screen === 'scGame' && !!T && T.phase !== 'result' && T.phase !== 'idle';
  }

  function renderReserve() {
    const live = handLive();
    const b = $('#gLeave');
    if (b) {
      b.classList.toggle('reserve', live);
      b.classList.toggle('on', live && RESERVE.on);
      b.textContent = isSpec() ? '관전 나가기' : !live ? '나가기' : (RESERVE.on ? '예약됨 ✕' : '나가기 예약');
      b.title = !live ? '' : (RESERVE.on ? '누르면 나가기 예약을 취소합니다' : '이번 판이 끝나고 1초 뒤 자동으로 나갑니다');
      b.setAttribute('aria-pressed', live && RESERVE.on ? 'true' : 'false');
    }
    const bar = $('#leaveBar');
    if (bar) bar.hidden = !(live && RESERVE.on);
  }

  /** 예약 타이머 정리 — 퇴장·취소·새 판에서 늦게 울리는 타이머를 끊고 세대를 올린다 */
  function clearReserveTimer() {
    RESERVE.token = (RESERVE.token | 0) + 1;
    if (RESERVE.timer) { clearTimeout(RESERVE.timer); RESERVE.timer = null; }
  }
  /** 나가기 예약을 내린다(타이머까지 함께 정리) */
  function dropReserve() {
    RESERVE.on = false;
    clearReserveTimer();
  }

  function toggleLeaveReserve() {
    if (!handLive()) return false;
    RESERVE.on = !RESERVE.on;
    if (!RESERVE.on) clearReserveTimer();
    renderReserve();
    if (RESERVE.on) {
      toast('나가기 예약 — 이번 판이 끝나고 1초 뒤 자동으로 나갑니다');
      if (!W.muted) sfx.ding();
    } else {
      toast('나가기 예약을 취소했습니다');
      if (!W.muted) sfx.fold();
    }
    return RESERVE.on;
  }

  /** 예약한 퇴장 실행 — 솔로는 홈으로, 멀티는 방에서 정상 퇴장(참가자에게도 알림) */
  function autoLeaveNow(reason) {
    dropReserve();
    if (!T) { renderReserve(); return; }
    if (VIEW.role === 'solo') {
      persistAiRoster();
      G.stop = true;
      if (G.nextTimer) clearTimeout(G.nextTimer);
      if (G.nextIv) clearInterval(G.nextIv);
      clearTimer();
      hideResultCard();
      T = null; VIEW.role = null; VIEW.room = null;
      renderReserve();
      goHome();
      toast(reason || '예약대로 이번 판을 마치고 나갔습니다');
      return;
    }
    if (VIEW.role === 'host') {
      autoHostLeave();
      toast(reason || '예약대로 이번 판을 마치고 나갔습니다');
      return;
    }
    leaveRoom();
    toast(reason || '예약대로 이번 판을 마치고 나갔습니다');
  }

  /** 방장 예약 퇴장 — 남은 플레이어가 있으면 방장을 넘겨 방을 유지하고, 혼자면 방을 파괴한다.
      (초대 이동 leaveRoomForInvite 와 같은 위임 규칙 · 방 상태는 대기 중으로 내려 다음 판을 이어 가게 한다) */
  function autoHostLeave() {
    const id = ROOM.id;
    const others = ROOM.players.filter((p) => p.id !== ROOM.hostId);
    if (!id || !others.length) {
      destroyRoom('host-left', 'home');
      return;
    }
    const next = others[0];
    const oldId = ROOM.hostId;
    const payload = roomPayload();
    payload.hostId = next.id;
    payload.host = next.nick;
    payload.status = 'waiting';
    /* v2.25.2 — 나가는 방장을 명단에서 빼야 새 방장이 유령 자리를 들고 시작하지 않는다 */
    payload.players = payload.players.filter((p) => p.id !== oldId)
      .map((p) => Object.assign({}, p, { ready: p.id === next.id }));
    ROOM.status = 'waiting';
    ROOM.players = ROOM.players.filter((p) => p.id !== oldId);
    ROOM.players.forEach((p) => { p.ready = p.id === next.id; });
    Net.sendRoom({ t: 'host', to: next.id, room: payload });
    Net.sendRoom({ t: 'notice', msg: `${next.nick}님이 새 방장이 되었습니다` });
    Net.sendRoom({ t: 'toWait', reason: 'host-left' });
    chatSys(`${next.nick}님이 새 방장이 되었습니다`, true);
    Net.leaveRoom();
    resetRoomState();
    goHome();
  }

  /* 참가자는 판 결과를 방장에게서 받으므로, 결과 화면이 뜬 뒤 RESERVE_LEAVE_MS 만에 스스로 나간다.
     타이머는 하나만 유지하고(중복 예약·중복 퇴장 방지) 판 번호·세대가 바뀌면 무시한다. */
  function scheduleGuestReserveLeave(handNo) {
    if (!RESERVE.on) return;
    clearReserveTimer();
    const myT = T;
    const token = RESERVE.token;
    RESERVE.timer = setTimeout(() => {
      RESERVE.timer = null;
      if (token !== RESERVE.token) return;
      if (!RESERVE.on || !T || T !== myT || T.phase !== 'result') return;
      if (handNo != null && T.handNo !== handNo) return;
      if (VIEW.role !== 'guest' && VIEW.role !== 'host') return;
      if (INVITE.accepted) return;          /* 초대 이동이 나가기 예약보다 먼저 */
      autoLeaveNow();
    }, RESERVE_LEAVE_MS);
  }

  /* 참가자: 초대를 수락했으면 정산이 도착한 뒤 초대받은 방으로 옮긴다 */
  let guestInvitePending = false;
  function scheduleGuestInviteMove() {
    if (guestInvitePending) return;
    guestInvitePending = true;
    setTimeout(() => {
      guestInvitePending = false;
      if (!INVITE.accepted) return;
      if (!T || VIEW.role !== 'guest' || T.phase !== 'result') return;
      goToInvite(INVITE.accepted);
    }, 1800);
  }

  /* ---------------------------------------------------------
     네트워크 이벤트
     --------------------------------------------------------- */
  function onRoomEvent(msg) {
    try {
      handleRoomEvent(msg);
    } catch (e) {
      errors.push('room: ' + (e && e.message));
    }
  }

  function handleRoomEvent(msg) {
    if (!msg || !msg.t) return;
    const amIHost = VIEW.role === 'host';

    if (msg.t === 'state') { if (!amIHost) applyState(msg); return; }
    if (msg.t === 'room') { if (!amIHost) applyRoomPayload(msg.room); return; }
    /* v2.18.1 — 관리자 재화 명령을 받은 참가자가 자기 좌석 쩐을 방장에게 알린다.
       방장만 반영한다(좌석 쩐의 주인은 방장). 방장이 state·room 을 다시 뿌리면 전원이 같은 값을 본다. */
    if (msg.t === 'chips') {
      const pid = String(msg.from || '');
      const v = Math.max(0, Math.round(Number(msg.chips) || 0));
      if (!pid || !amIHost) return;
      const rp = ROOM.players.find((p) => p.id === pid);
      if (rp) rp.chips = v;
      const tp = T && Array.isArray(T.players) ? T.players.find((p) => p.id === pid) : null;
      if (tp) {
        tp.chips = v;
        if (tp.chips <= 0) tp.allIn = true;
        else if (tp.allIn && !tp.folded) tp.allIn = false;
      }
      try { if (T && ROOM.status === 'playing') sync(); else syncRoom(); } catch (e) { /* ignore */ }
      if (screen === 'scWait') { try { renderWait(); } catch (e) { /* ignore */ } }
      return;
    }
    if (msg.t === 'timer') {
      if (!amIHost) {
        setTimer(msg.kind, msg.id, msg.ms, msg.total || 10000);
      }
      return;
    }
    if (msg.t === 'notice') { if (!msg.to || msg.to === Net.SID) toast(msg.msg); return; }
    if (msg.t === 'hosted') {
      if (msg.hostId === Net.SID) return;              /* 내가 새 방장 — 이미 처리했다 */
      if (msg.room) applyRoomPayload(msg.room);
      if (VIEW.role === 'host') { VIEW.role = 'guest'; stopRoomHeartbeat(); }
      else if (VIEW.role === 'guest') { /* 그대로 참가자 */ }
      toast(`${msg.host || '새 방장'}님이 방장을 이어받았습니다`);
      return;
    }
    if (msg.t === 'toWait') {
      if (amIHost) return;
      if (msg.reason === 'host-takeover' || msg.reason === 'host-left') {
        T = null; G.stop = true;
        hideResultCard();
        go('scWait');
        renderWait();
        toast(msg.reason === 'host-left'
          ? '방장이 나가 새 방장이 방을 이어받았습니다 — 새 판을 기다립니다'
          : '방장이 끊겨 새 방장이 방을 이어받았습니다 — 새 판을 기다립니다');
      }
      return;
    }
    if (msg.t === 'chat') { acceptChat(msg); return; }
    if (msg.t === 'emote') { acceptEmote(msg); return; }
    if (msg.t === 'invReady') {
      /* 방장이 내 초대권을 받아 두었다 — 이제 친구에게 초대를 보낸다 */
      if (msg.to && msg.to !== Net.SID) return;
      if (INVITE.waiting && INVITE.waiting.token === msg.token) flushInvite();
      return;
    }
    if (msg.t === 'closed') {
      if (!amIHost) roomClosedByHost(msg);
      return;
    }
    if (msg.t === 'joined') {
      if (msg.to !== Net.SID) return;
      const asSpec = msg.as === 'spec';
      const same = ROOM.id && msg.roomId === ROOM.id;
      pendingJoin = null;
      pendingSpec = null;
      /* 중도 참가자가 드디어 자리에 앉았다 — 관전에서 플레이어로 */
      if (!asSpec && VIEW.role === 'spec') {
        VIEW.role = 'guest';
        ROOM.pending = false;
        applyRoomPayload(msg.room);
        renderQueueBar();
        if (ROOM.status === 'playing') {
          hideResultCard();
          go('scGame');
          toast('다음 판부터 참가합니다 — 자리에 앉았습니다');
        } else {
          go('scWait');
          toast('자리에 앉았습니다 — 준비를 눌러 주세요');
        }
        renderWait();
        return;
      }
      if (same && (screen === 'scWait' || screen === 'scGame')) {
        applyRoomPayload(msg.room);
        ROOM.pending = !!msg.pending;
        if (msg.pending && ROOM.status === 'playing') { hideResultCard(); go('scGame'); }
        renderQueueBar();
        return;
      }
      Net.leaveRoom();
      VIEW.role = asSpec ? 'spec' : 'guest';
      VIEW.myId = Net.SID;
      Net.enterRoom(msg.roomId);
      applyRoomPayload(msg.room);
      ROOM.pending = !!msg.pending;
      if (asSpec && ROOM.status === 'playing') {
        hideResultCard();
        go('scGame');
        toast(msg.pending
          ? `${ROOM.host}님의 방 — 이번 판을 관전하고 다음 판부터 참가합니다`
          : `${ROOM.host}님의 방을 관전합니다`);
      } else {
        go('scWait');
      }
      renderWait();
      renderQueueBar();
      return;
    }
    if (msg.t === 'reject') {
      if (msg.to !== Net.SID) return;
      const wasSpec = VIEW.role === 'spec';
      pendingJoin = null;
      pendingSpec = null;
      Net.leaveRoom();
      VIEW.role = null;
      const why = msg.reason === 'full' ? '방이 가득 찼습니다.'
        : msg.reason === 'playing' ? '이미 게임이 시작된 방입니다.'
          : msg.reason === 'pw' ? '비밀번호가 맞지 않습니다.'
            : msg.reason === 'specfull' ? `관전은 최대 ${SPEC_MAX}명까지입니다.`
              : msg.reason === 'nospec' ? '이 방은 관전을 받지 않습니다.'
                : msg.reason === 'expired' ? '초대가 만료되었습니다 — 방장에게 다시 초대를 부탁해 주세요.'
                  : msg.reason === 'kicked' ? '방장이 내보낸 방입니다. 다시 들어오세요.'
                  : (wasSpec ? '관전할 수 없습니다.' : '참가할 수 없습니다.');
      if (msg.reason === 'kicked') banRoom(msg.roomId || ROOM.id);
      toast(why, true);      if (screen === 'scLobby') renderRoomList();
      return;
    }
    if (msg.t === 'start') {
      if (!amIHost) {
        hideResultCard();
        G.stop = false;
        dropReserve();
        go('scGame');
        toast(isSpec() ? '게임이 시작됩니다 — 관전' : '게임이 시작됩니다');
      }
      return;
    }
    if (msg.t === 'kick' || msg.t === 'kicked') {
      if (msg.to !== Net.SID) return;
      handleKicked(msg);
      return;
    }
    if (msg.t === 'host') {
      if (msg.to !== Net.SID) return;
      applyRoomPayload(msg.room);
      VIEW.role = 'host';
      VIEW.myId = Net.SID;
      startRoomHeartbeat();
      syncRoom();
      /* v2.25.2 — 방장을 넘겨받으면 이전 판 결과 화면에 머물지 않고 대기실로 정리한다.
         단 내 나가기 예약이 아직 살아 있는 결과 화면이면 그 타이머가 곧 방장을 다시 넘기고 나간다 */
      if (ROOM.status !== 'playing' && !(RESERVE.on && T && T.phase === 'result')) {
        T = null; G.stop = true;
        hideResultCard();
        if (screen !== 'scWait') go('scWait');
      } else if (screen !== 'scWait' && screen !== 'scGame') go('scWait');
      renderWait();
      toast('방장이 되었습니다 — 방을 관리할 수 있습니다');
      return;
    }

    if (!amIHost) return;

    /* --- 관리자 조치 — 방 안의 관리자(관전 포함)가 보낸 명령이다. 방장이 대신 실행한다 --- */
    if (msg.t === 'adminClose' || msg.t === 'adminKick' || msg.t === 'adminKickSpecs') {
      const sp = ROOM.specs.find((q) => q.id === msg.from);
      const pl = ROOM.players.find((q) => q.id === msg.from);
      const admOk = !!((sp && sp.isAdmin) || (pl && pl.isAdmin) || adminOfNick((sp && sp.nick) || (pl && pl.nick) || msg.by));
      if (!admOk) return;
      if (msg.t === 'adminClose') {
        chatSys(`${(msg.by || '관리자')}님이 방을 폭파했습니다`, true);
        destroyRoom('admin', 'home');
        notice('관리자가 방을 폭파했습니다.');
        return;
      }
      if (msg.t === 'adminKick') {
        const target = msg.to;
        const p = ROOM.players.find((q) => q.id === target);
        if (p) {
          chatSys(`관리자가 ${p.nick}님을 내보냈습니다`, true);
          kickPlayer(target, 'removed');
        }
        return;
      }
      if (msg.t === 'adminKickSpecs') {
        const ids = ROOM.specs.map((q) => q.id).filter((id) => id !== msg.from);
        ids.forEach((id) => kickSpec(id));
        chatSys('관리자가 관전자를 정리했습니다', true);
        return;
      }
    }

    /* --- 방장 처리 --- */
    if (msg.t === 'invAsk') {
      /* 방 안의 누구나 친구를 부를 수 있게, 방장이 초대권을 받아 둔다 (비번방 대비) */
      const token = String(msg.token || '');
      if (!token) return;
      registerInviteToken(token);
      Net.sendRoom({ t: 'invReady', token, to: msg.from });
      return;
    }
    if (msg.t === 'hello' || msg.t === 'helloSpec') {
      Net.sendRoom({ t: 'room', room: roomPayload() });
      if (T && ROOM.status === 'playing') {
        publishState(true);
        const tp = T.players.find((p) => p.id === msg.from);
        if (tp) Net.sendDirect(msg.from, { t: 'hand', handNo: T.handNo, cards: tp.cards, sel: tp.sel, open: tp.open });
      }
      const sp = ROOM.specs.find((q) => q.id === msg.from);
      if (sp) { sp.connected = true; sp.lostAt = 0; syncRoom(); }
      return;
    }
    /* v2.19.1 — 참가자가 자기 패를 다시 청한다(쪽지 유실·순서 꼬임 대비). 방장이 그 자리 패를 다시 보낸다 */
    if (msg.t === 'handAsk') {
      if (!T) return;
      const tp = T.players.find((p) => p.id === msg.from);
      if (tp) Net.sendDirect(msg.from, { t: 'hand', handNo: T.handNo, cards: tp.cards, sel: tp.sel, open: tp.open });
      return;
    }
    if (msg.t === 'join') {
      const from = msg.from;
      if (!from) return;
      const already = ROOM.players.find((p) => p.id === from);
      if (!already && ROOM.banned.indexOf(from) >= 0) {
        Net.sendRoom({ t: 'reject', to: from, reason: 'kicked', roomId: ROOM.id });
        return;
      }
      /* 초대받아 들어오면 비번을 다시 묻지 않는다 */
      const invOk = inviteTokenOk(msg.inv);
      if (ROOM.pwHash && !invOk && hashPw(msg.pw) !== ROOM.pwHash) {
        Net.sendRoom({ t: 'reject', to: from, reason: msg.inv ? 'expired' : 'pw', roomId: ROOM.id });
        return;
      }
      /* v2.20.1 — 끊긴 채로 남아 있는 같은 닉네임 자리는 새 접속이 그대로 넘겨받는다.
         (예전에는 그 유령 자리 때문에 「방이 가득 찼습니다」로 재입장이 막혔다) */
      const nick = String(msg.nick || '익명').slice(0, 10);
      const ghostSeat = already ? null : ROOM.players.find((p) => p.id !== ROOM.hostId
        && p.connected === false && p.nick === nick);
      if (!already && !ghostSeat && ROOM.players.length >= ROOM.max) {
        Net.sendRoom({ t: 'reject', to: from, reason: 'full', roomId: ROOM.id });
        return;
      }
      if (!already && !ghostSeat && ROOM.status === 'playing') {
        /* 진행 중 — 빈자리가 있으면 '다음 판 대기'로 받아 관전시킨다 */
        if (!msg.queue) {
          Net.sendRoom({ t: 'reject', to: from, reason: 'playing', roomId: ROOM.id });
          return;
        }
        queueJoin(from, msg, 'playing');
        return;
      }
      if (!already && ROOM.queue.some((q) => q.id === from)) {
        /* 대기 중이던 사람이 다음 판을 기다리지 않고 바로 들어왔다 */
        ROOM.queue = ROOM.queue.filter((q) => q.id !== from);
        ROOM.specs = ROOM.specs.filter((s) => s.id !== from);
      }
      if (already) {
        already.connected = true;
        already.lostAt = 0;
        already.nick = nick;
        already.isAdmin = !!msg.isAdmin;
        if (msg.cardSkin) already.cardSkin = normCardSkin(msg.cardSkin);
      } else if (ghostSeat) {
        /* 유령 자리 회수 — 좌석을 새 접속의 것으로 바꾼다 */
        ghostSeat.id = from;
        ghostSeat.connected = true;
        ghostSeat.lostAt = 0;
        ghostSeat.nick = nick;
        ghostSeat.ready = false;
        ghostSeat.isAdmin = !!msg.isAdmin;
        ghostSeat.cardSkin = normCardSkin(msg.cardSkin);
        if (T) logSys(nick + ' 재입장');
      } else {
        ROOM.players.push({
          id: from, nick, chips: Math.max(100, Number(msg.chips) || 20000),
          ready: false, connected: true, isAdmin: !!msg.isAdmin, cardSkin: normCardSkin(msg.cardSkin),
        });
        if (T) logSys(nick + ' 입장');
      }
      syncRoom();
      if (invOk) consumeInviteToken(msg.inv);
      Net.sendRoom({ t: 'joined', to: from, roomId: ROOM.id, room: roomPayload() });
      chatSys(`${nick}님 입장`, true);
      if (T && ROOM.status === 'playing') {
        const tp = T.players.find((p) => p.id === from);
        if (tp) Net.sendDirect(from, { t: 'hand', handNo: T.handNo, cards: tp.cards, sel: tp.sel, open: tp.open });
      }
      return;
    }
    if (msg.t === 'joinSpec') {
      const from = msg.from;
      if (!from) return;
      if (ROOM.banned.indexOf(from) >= 0) {
        Net.sendRoom({ t: 'reject', to: from, reason: 'kicked', roomId: ROOM.id });
        return;
      }
      if (ROOM.pwHash && hashPw(msg.pw) !== ROOM.pwHash) {
        Net.sendRoom({ t: 'reject', to: from, reason: 'pw', roomId: ROOM.id });
        return;
      }
      if (!ROOM.specAllow) {
        /* 관리자 관전은 방 설정과 상관없이 받는다 — 운영·관리 목적 */
        if (!(msg.isAdmin || adminOfNick(msg.nick))) {
          Net.sendRoom({ t: 'reject', to: from, reason: 'nospec', roomId: ROOM.id });
          return;
        }
      }
      const already = ROOM.specs.some((s) => s.id === from);
      if (!already && ROOM.specs.length >= SPEC_MAX) {
        Net.sendRoom({ t: 'reject', to: from, reason: 'specfull', roomId: ROOM.id });
        return;
      }
      const nick = String(msg.nick || '익명').slice(0, 10);
      ROOM.specs = ROOM.specs.filter((s) => s.id !== from);
      ROOM.specs.push({ id: from, nick, connected: true, lostAt: 0, at: Date.now(), isAdmin: !!msg.isAdmin });
      /* 플레이어로 앉아 있던 사람이 관전으로 들어오면 자리를 뺀다 */
      ROOM.players = ROOM.players.filter((p) => p.id !== from || p.id === ROOM.hostId);
      syncRoom();
      logSys(`${nick} 관전 입장 (${ROOM.specs.length}/${SPEC_MAX})`);
      chatSys(`${nick}님 관전 입장 (관전 ${ROOM.specs.length}/${SPEC_MAX})`, true);
      Net.sendRoom({ t: 'joined', to: from, as: 'spec', roomId: ROOM.id, room: roomPayload() });
      /* 진행 중인 판이면 지금 테이블 상태를 바로 보낸다 — 늦게 들어온 관전자도 판을 본다 */
      if (T) sync();
      renderWait();
      return;
    }
    if (msg.t === 'queueJoin') {
      queueJoin(msg.from, msg, 'again');
      return;
    }
    if (msg.t === 'leaveSpec') {
      const s = ROOM.specs.find((q) => q.id === msg.from);
      if (s || ROOM.queue.some((q) => q.id === msg.from)) {
        ROOM.specs = ROOM.specs.filter((q) => q.id !== msg.from);
        ROOM.queue = ROOM.queue.filter((q) => q.id !== msg.from);
        logSys(`${s.nick} 관전 나감`);
        chatSys(`${s.nick}님 관전 나감`, true);
        syncRoom();
        renderWait();
      }
      return;
    }
    if (msg.t === 'leave') {
      const p = ROOM.players.find((q) => q.id === msg.from);
      if (p) {
        ROOM.players = ROOM.players.filter((q) => q.id !== msg.from);
        chatSys(`${p.nick}님 나감`, true);
        if (T && T.phase !== 'result' && T.phase !== 'idle') {
          const tp = T.players.find((q) => q.id === msg.from);
          if (tp) { tp.folded = true; logSys(p.nick + '님이 나갔습니다 (다이 처리)'); }
        } else if (T) {
          T.players = T.players.filter((q) => q.id !== msg.from);
        }
        /* 그 사람 턴이었다면 바로 넘긴다 */
        if (ACT && ACT.pid === msg.from) { try { ACT.finish(ACT.auto || 'die'); } catch (e) { /* ignore */ } }
        if (T && T.turnId === msg.from) T.turnId = null;
        if (JJOGI.active && JJOGI.need && JJOGI.need.has(msg.from)) jjogiMarkDone(msg.from);
        syncRoom();
        if (T) sync();
        if (ROOM.players.length < 2 && ROOM.status === 'playing') {
          G.stop = true;
          backToWaiting(p.nick + '님이 나갔습니다. 새 참가자를 기다립니다.');
        }
      }
      return;
    }
    if (msg.t === 'ready') {
      const p = ROOM.players.find((q) => q.id === msg.from);
      if (p) { p.ready = !!msg.v; broadcastRoom(); }
      return;
    }
    if (msg.t === 'act') {
      if (ACT && ACT.pid === msg.from) {
        const p = byId(msg.from);
        if (!p) return;
        const legal = SD.legalActions(p, ctxOf(p));
        if (legal[msg.key] && legal[msg.key].enabled) ACT.finish(msg.key);
      }
      return;
    }
    if (msg.t === 'sel') {
      const p = byId(msg.from);
      if (p && p.cards.length === 3) {
        p.sel = Number(msg.ex);
        pushHands();
        sync();
      }
      return;
    }
    if (msg.t === 'pick') {
      if (T.phase !== 'open' && T.phase !== 'combo') return;
      if (msg.kind && msg.kind !== T.phase) return;
      const p = byId(msg.from);
      if (p) p.pick = Number(msg.v);
      return;
    }
    if (msg.t === 'lock') {
      const p = byId(msg.from);
      if (p) {
        p.locked = true;
        if (CHOICE.finish && allHumansLocked()) CHOICE.finish();
        else renderChoice();
      }
      return;
    }
    if (msg.t === 'jjogiDone') {
      const id = msg.from;
      if (!id) return;
      if (JJOGI.active) {
        if (!T || JJOGI.handNo === T.handNo) jjogiMarkDone(id);
      } else {
        JJOGI.early.set(id, Number(msg.handNo) || 0);
        if (JJOGI.early.size > 12) JJOGI.early.clear();
      }
      return;
    }
  }

  /** 방장이 방을 닫음 — 참가자·관전자 모두 로비로, 유령 방 retained 도 정리 */
  function roomClosedByHost(msg) {
    const wasSpec = isSpec();
    const mode = ROOM.mode || lobbyMode || 2;
    const id = ROOM.id;
    const reason = (msg && msg.reason) || 'host-left';
    if (!wasSpec && VIEW.role === 'guest' && T) {
      const me = T.players.find((p) => p.id === VIEW.myId);
      if (me && !me.folded) { W.chips = Math.max(0, Math.round(me.chips)); saveWallet(); }
    }
    if (id) {
      Net.leaveRoom();
      /* 방장이 retained 를 지우기 전에 탭이 죽었을 수 있다 — 한 번 더 지운다 */
      Net.clearRegistry(id);
    }
    resetRoomState();
    openLobby(mode);
    notice(reason === 'host-bankrupt' ? '방장이 파산하여 방이 닫혔습니다.'
      : reason === 'host-closed' ? '방장이 방을 파괴했습니다.'
        : reason === 'admin' ? '관리자가 방을 폭파했습니다.'
          : '방장이 방을 닫았습니다.');
  }

  /** 추방당한 쪽 처리 */
  function handleKicked(msg) {
    if (!ROOM.id) return;
    const id = ROOM.id;
    const mode = ROOM.mode || lobbyMode || 2;
    const kind = msg.kind === 'spec' ? 'spec' : 'player';
    const reason = msg.reason || 'host';
    if (reason !== 'removed') banRoom(id);
    if (kind === 'player' && reason !== 'bankrupt' && T) {
      const me = T.players.find((p) => p.id === VIEW.myId);
      if (me) { W.chips = Math.max(0, Math.round(me.chips)); saveWallet(); }
    }
    Net.leaveRoom();
    resetRoomState();
    openLobby(mode);
    notice(reason === 'bankrupt' ? '파산하여 방에서 추방되었습니다.'
      : kind === 'spec' ? '방장이 관전에서 내보냈습니다. 같은 방에 다시 들어올 수 있습니다.'
        : reason === 'removed' ? '방에서 나가게 되었습니다.'
          : '방장이 방에서 내보냈습니다. 같은 방에 다시 들어올 수 있습니다.');
  }

  /* ---- 관전 모드 화면 표시 ---- */
  /** 중도 참가 대기 안내 — 관전 중이면 '다음 판부터 참가' 배너를 띄운다 */
  function renderQueueBar() {
    const on = isSpec() && !!ROOM.pending;
    const txt = on && ROOM.status === 'playing'
      ? `진행 중인 판 관전 중 · 이번 판이 끝나면 다음 판부터 자동 참가됩니다`
      : `자리를 기다리는 중 · 방장이 다음 판을 시작하면 함께합니다`;
    ['#queueBar', '#queueBarWait'].forEach((sel) => {
      const el = $(sel);
      if (el) el.hidden = !on;
    });
    ['#queueTxt', '#queueTxtWait'].forEach((sel) => {
      const el = $(sel);
      if (el) el.textContent = txt;
    });
  }
  function cancelQueue() {
    if (!ROOM.id) return;
    const mode = ROOM.mode || lobbyMode || 2;
    Net.sendRoom({ t: 'leaveSpec', from: Net.SID });
    Net.leaveRoom();
    resetRoomState();
    openLobby(mode);
    notice('참가 대기를 취소했습니다.');
  }

  function applySpecUi() {
    const zone = $('#meZone');
    if (!zone) return;
    zone.classList.add('specmode');
    const badge = $('#specBadge');
    if (badge) badge.hidden = false;
    const nm = $('#meNick');
    if (nm) nm.textContent = '관전 중';
    const ch = $('#meChips');
    if (ch) ch.textContent = `${ROOM.specs.length || 1}명 관전`;
    const bet = $('#meBet');
    if (bet) bet.textContent = '';
    const gm = $('#gMyChips');
    if (gm) gm.textContent = '—';
    const gl = $('#gLeave');
    if (gl) { gl.textContent = '관전 나가기'; gl.classList.remove('reserve', 'on'); gl.title = ''; }
    const gr = $('#gRoom');
    if (gr) gr.textContent = (ROOM.name || '섯다') + ' · 관전';
    const box = $('#acts');
    if (box) box.innerHTML = '';
    const hint = $('#actHint');
    if (hint) hint.textContent = adminActive() ? '관리자 관전 중 — 게임에는 참가하지 않고 방을 관리합니다' : '관전 중 — 베팅에 참여하지 않습니다';
    const adm = $('#gAdmRoom');
    if (adm) adm.hidden = !adminActive();
  }
  function clearSpecUi() {
    const zone = $('#meZone');
    if (zone) zone.classList.remove('specmode');
    const badge = $('#specBadge');
    if (badge) badge.hidden = true;
    const gl = $('#gLeave');
    if (gl) gl.textContent = '나가기';
    const adm = $('#gAdmRoom');
    if (adm) adm.hidden = true;
  }

  function onDirect(msg) {
    if (!msg || !msg.t) return;
    if (msg.t === 'hand') {
      MY.cards = (msg.cards || []).slice();
      MY.handNo = msg.handNo;
      MY.sel = (msg.sel == null ? null : msg.sel);
      MY.open = (msg.open == null ? null : msg.open);
      if (VIEW.role === 'guest' && T) {
        const n = MY.cards.length;
        // 곧 쪼기로 까질 카드는 미리 가려둔다(재경기 2번째 장 / 3장 패방 3번째 장)
        if (T.phase === 'deal' && ((T.carry && n === 2) || (T.mode === 3 && n === 3))) {
          JJ.on = true; JJ.idx = n - 1; JJ.owner = 'guest'; JJ.shown = false;
        }
      }
      if (VIEW.role === 'guest' && T) {
        const mine = T.players.find((p) => p.id === VIEW.myId);
        if (mine && MY.cards.length === mine.cards.length) {
          mine.cards = MY.cards.slice();
          mine.sel = MY.sel;
          mine.open = MY.open;
          renderGame();
        }
      }
      return;
    }
    if (msg.t === 'kick' || msg.t === 'kicked') {
      handleKicked(msg);
      return;
    }
  }

  /* v2.19.1 — 내 패 쪽지가 오지 않았을 때 방장에게 다시 청한다(같은 판은 1.2초에 한 번만) */
  let handAskAt = 0;
  let handAskNo = -1;
  function askHand(handNo) {
    if (VIEW.role !== 'guest' || !Net.connected) return;
    const no = Number(handNo) || 0;
    const now = Date.now();
    if (handAskNo === no && now - handAskAt < 1200) return;
    handAskNo = no;
    handAskAt = now;
    Net.sendRoom({ t: 'handAsk', from: Net.SID, handNo: no });
  }

  /* ---------------------------------------------------------
     내 액션 / 조합 선택
     --------------------------------------------------------- */
  function localAct(key) {
    const me = myPlayer();
    if (!me || !T || T.phase !== 'betting' || T.turnId !== me.id) return;
    const legal = SD.legalActions(me, ctxOf(me));
    /* 올인한 사람은 다이할 수 없다 — 요청이 와도 무시하고 그대로 둔다 */
    if (key === 'die' && (me.allIn || me.chips <= 0)) return;
    if (!legal[key] || !legal[key].enabled) { toast((legal[key] && legal[key].reason) || '지금은 할 수 없습니다', true); return; }
    if (VIEW.role === 'guest') {
      Net.sendRoom({ t: 'act', from: Net.SID, key });
    } else if (ACT && ACT.pid === me.id) {
      ACT.finish(key);
    }
  }

  $('#comboRow').addEventListener('click', (e) => {
    const btn = e.target.closest('.combo-chip');
    if (!btn) return;
    const me = myPlayer();
    if (!me || me.cards.length < 3) return;
    if (T && T.phase === 'combo') { localPick(Number(btn.dataset.ex)); return; }
    if (T && T.phase !== 'betting') { toast('조합은 이미 확정되었습니다'); return; }
    const ex = Number(btn.dataset.ex);
    me.sel = ex;
    sfx.snap();
    if (VIEW.role === 'guest') Net.sendRoom({ t: 'sel', from: Net.SID, ex });
    else if (VIEW.role === 'host') { pushHands(); sync(); }
    else renderGame();
  });

  $('#choiceBody').addEventListener('click', (e) => {
    const b = e.target.closest('[data-pick]');
    if (!b) return;
    localPick(Number(b.dataset.pick));
  });
  $('#choiceOk').onclick = () => localLock();

  /* ---------------------------------------------------------
     연습모드
     --------------------------------------------------------- */
  function openSolo() {
    renderSoloSheet();
    openModal('modalSolo');
  }
  function renderSoloSheet() {
    const pr = projectedRating();
    const band = SD.bandForRating(pr.rating);
    $('#soloBody').innerHTML = `
      <div class="setrow">
        <label>패방</label>
        <div class="seg" id="segMode">
          <button type="button" data-mode="2" class="${W.mode === 2 ? 'on' : ''}">2장 패방</button>
          <button type="button" data-mode="3" class="${W.mode === 3 ? 'on' : ''}">3장 패방</button>
        </div>
        <div class="setnote">2장은 베팅 1회, 3장은 베팅 2회 · 5초 공개카드/조합 선택</div>
      </div>
      <div class="setrow">
        <label>AI 상대</label>
        <div class="seg" id="segAi">
          ${[1, 2, 3, 4].map((n) => `<button type="button" data-ai="${n}" class="${W.aiCount === n ? 'on' : ''}">${n}명</button>`).join('')}
        </div>
        <div class="setnote">나 포함 ${W.aiCount + 1}명이 한 탁에서 겨룹니다 · 캐릭터마다 성향(대범형·안전형·블러퍼·계산형·눈치형)이 달라 베팅이 다릅니다.</div>
      </div>
      <div class="setrow">
        <label>내 쩐</label>
        <div class="switchrow"><span>손에 든 <b>${fmt(W.chips)}쩐</b>으로 시작합니다</span></div>
        <div class="setnote">통장 ${fmt(bankVal())}쩐은 보관 · 판돈·베팅은 손에 든 쩐으로만 합니다.</div>
      </div>
      <div class="setrow">
        <label>AI 난이도</label>
        <div class="switchrow"><span>레이팅 ${fmt(pr.rating)} → <b>${band.name}</b> AI</span></div>
        <div class="setnote">레이팅이 오르면 더 센 AI가 입장합니다 · 실력 ${band.skill[0].toFixed(2)}~${band.skill[1].toFixed(2)}</div>
      </div>
      <div class="rowbtns">
        <button class="btn ghost" data-close="modalSolo" type="button">취소</button>
        <button class="btn primary" id="soloStart" type="button">연습 시작</button>
      </div>`;
    $('#soloBody').querySelectorAll('#segMode button').forEach((b) => {
      b.onclick = () => {
        W.mode = Number(b.dataset.mode); saveWallet();
        $('#soloBody').querySelectorAll('#segMode button').forEach((x) => x.classList.toggle('on', x === b));
      };
    });
    $('#soloBody').querySelectorAll('#segAi button').forEach((b) => {
      b.onclick = () => {
        W.aiCount = Number(b.dataset.ai); saveWallet();
        $('#soloBody').querySelectorAll('#segAi button').forEach((x) => x.classList.toggle('on', x === b));
      };
    });
    $('#soloStart').onclick = () => { closeModal('modalSolo'); startSolo(); };
  }

  /* ---------------------------------------------------------
     AI 대전 명단 — 전판 AI를 기억하고, 파산하면 상위 AI가 들어온다
     --------------------------------------------------------- */
  const SOLOINFO = { lastPlace: false, aiMin: 0, savedCount: 0, at: 0 };

  /** localStorage 명단에서 n명을 채운다. 모자라면 기본 풀에서 채움 */
  function rosterEntries(n) {
    const saved = (Array.isArray(W.aiRoster) ? W.aiRoster : []).filter((r) => r && r.prof && r.prof.name);
    const out = [];
    const used = new Set();
    for (const r of saved) {
      if (out.length >= n) break;
      if (used.has(r.prof.name)) continue;
      used.add(r.prof.name);
      const chips = Number(r.chips);
      out.push({
        prof: r.prof,
        chips: Number.isFinite(chips) && chips > 0 ? Math.round(chips) : (r.prof.bank || 20000),
        profit: Number(r.profit) || 0,
      });
    }
    const recent = new Set(W.recentAi || []);
    const rest = SD.shuffle(SD.AI_POOL.filter((a) => !used.has(a.name)))
      .sort((a, b) => (recent.has(a.name) ? 1 : 0) - (recent.has(b.name) ? 1 : 0));
    for (const a of rest) {
      if (out.length >= n) break;
      if (used.has(a.name)) continue;
      used.add(a.name);
      out.push({ prof: a, chips: a.bank || 20000, profit: 0 });
    }
    return out;
  }

  /** 새 AI 판 명단 — 이름·성향이 겹치지 않게 풀에서 무작위로, 최근 나간 캐릭터는 최대한 빼고.
      보유 쩐은 내 쩐을 기준으로 맞춘다(내 72~105%) — 새 탁에서 자금 격차가 벌어지지 않게. */
  function freshRoster(n, myChips) {
    const want = Math.max(0, Math.min(n, SD.AI_POOL.length));
    const recent = new Set(W.recentAi || []);
    const fresh = SD.shuffle(SD.AI_POOL.filter((a) => !recent.has(a.name)));
    const rest = SD.shuffle(SD.AI_POOL.filter((a) => recent.has(a.name)));
    const pick = fresh.concat(rest);
    /* 성향이 한 가지로 몰리지 않게 — 앞자리부터 서로 다른 성향을 우선해서 */
    const out = [];
    const styles = new Set();
    for (const a of pick) {
      if (out.length >= want) break;
      if (styles.has(a.styleKey)) continue;
      styles.add(a.styleKey);
      out.push(a);
    }
    for (const a of pick) {
      if (out.length >= want) break;
      if (!out.includes(a)) out.push(a);
    }
    const base = Math.max(1000, Math.round(Number(myChips) || 20000));
    const used = [base];
    const rows = out.map((a) => {
      const f = 0.72 + Math.random() * 0.33;
      /* 기준(내 쩐)과 똑같은 숫자는 피한다 — ±6~14% 편차 + 깔끔한 단위 반올림 */
      const v = SD.entryAmountNear(base * f, {
        min: Math.max(1000, Math.round((base * 0.68) / 100) * 100),
        max: Math.round((base * 1.08) / 100) * 100,
        avoid: used.slice(),
      });
      const chips = Math.max(1000, Math.round(v));
      used.push(chips);
      return { prof: a, chips, profit: 0 };
    });
    /* 아주 가끔 새 탁에 희귀 등급이 앉아 있다 */
    const kind = specialRoll();
    if (kind && rows.length) {
      const idx = Math.floor(Math.random() * rows.length);
      const pick = SD.nextSpecialFor(kind, out.map((a) => a.name), W.recentAi || []);
      const prof = SD.specialAiFor(kind, pick, W.aiRating || SD.RATING_BASE);
      const chips = SD.aiEntryChips(prof, [base], kind === 'boss' ? { boss: true } : { hermit: true });
      prof.bank = chips;
      rows[idx] = { prof, chips, profit: 0 };
    }
    return rows;
  }

  /** 지금 탁의 AI(이름·실력 등급·보유 쩐·누적 손익)를 기기에 저장 */
  function persistAiRoster() {
    if (VIEW.role !== 'solo' || !T || T.boss) return;
    W.aiRoster = T.players.filter((p) => p.isBot).map((p) => ({
      prof: Object.assign({}, p.prof),
      chips: Math.max(0, Math.round(p.chips)),
      profit: Math.round(profitOf(p)),
    }));
    W.aiRating = currentRating();
    saveWallet();
  }

  function startSolo() {
    if (suspBlock('AI 연습')) return;
    /* 관리자 계정은 플레이 금지 — 관전·운영 전용 */
    if (adminPlayBlocked('AI 연습')) return;
    if (sysLocked()) return;
    if (W.chips <= 0) {
      if (bankVal() > 0) {
        toast('손에 든 쩐이 없습니다 — 통장에서 출금해 주세요', true);
        openBank('out');
      } else {
        toast('쩐을 충전한 뒤 시작하세요', true);
      }
      return;
    }
    VIEW.role = 'solo';
    VIEW.myId = 'me';
    VIEW.room = null;
    const saved = (Array.isArray(W.aiRoster) ? W.aiRoster : []).filter((r) => r && r.prof && r.prof.name);
    CHAT.msgs = []; CHAT.unread = 0; CHAT.sig = '';
    renderChatFab();
    const kept = rosterEntries(W.aiCount);
    const aiMin = kept.length ? Math.min(...kept.map((r) => r.chips)) : 0;
    /* 내 쩐이 참여 AI보다 적거나 0원(최하위)이면 AI 명단을 초기화하고 새 판으로 */
    const lastPlace = !saved.length || !kept.length || W.chips <= 0 || W.chips <= aiMin;
    const use = lastPlace ? freshRoster(W.aiCount, W.chips) : kept;
    SOLOINFO.lastPlace = !!lastPlace;
    SOLOINFO.aiMin = aiMin;
    SOLOINFO.savedCount = saved.length;
    SOLOINFO.at = Date.now();
    const me = newPlayer({ id: 'me', nick: W.nick || '나', chips: W.chips, ready: true });
    if (lastPlace) {
      /* AI 초기화 — 레이팅과 내보낸 AI 수도 함께 초기화 */
      W.aiSent = 0;
      W.aiRating = SD.RATING_BASE;
    }
    const bots = use.map((r, i) => newPlayer({
      id: 'ai' + i, nick: r.prof.name, chips: Math.max(1000, r.chips), isBot: true, prof: r.prof, ready: true,
    }));
    newTable([me, ...bots], W.mode, SD.baseStakeFor([me].concat(bots).map((p) => p.chips)));
    /* 레이팅 대역에 맞춰 AI 실력을 맞춘다 — 레이팅이 낮으면 쉬운 AI, 높으면 타짜급 */
    const band = applyAiDifficulty();
    T._session = {};
    T._session[me.id] = me.chips;
    bots.forEach((b, i) => { T._session[b.id] = b.chips - (use[i].profit || 0); });
    T.dealer = -1;
    go('scGame');
    G.stop = false;
    toast(lastPlace
      ? `새 AI 판 — 난이도 ${band.name}`
      : `전판 AI 명단 그대로 · 난이도 ${band.name}`);
    persistAiRoster();
    runHand(false);
    logSys(!saved.length
      ? `AI 판 시작 — 기본 상대 ${bots.length}명`
      : lastPlace
        ? `AI 판 초기화 — 내 쩐 ${fmt(W.chips)}쩐이 최하위(${fmt(aiMin)}쩐)라 ${bots.length}명 새로 구성`
        : `AI 판 유지 — 전판 ${bots.map((b) => b.nick).join(', ')}`);
    logSys(`AI 난이도 — ${band.name}(레이팅 ${fmt(T.aiRating)} · 실력 ${band.skill[0].toFixed(2)}~${band.skill[1].toFixed(2)})`);
  }

  /* ---------------------------------------------------------
     보스전 — 1:1 · 3장패 단두대
     ---------------------------------------------------------
     · 상대: 최고 실력 보스 1명 (skill 1.00)
     · 3장 패방 규칙 그대로 (1장 공개 → 베팅 → 쪼기 → 5초 조합 → 쇼다운)
     · 보스 자금 = 내가 들고 들어간 쩐과 같은 금액
     · 보스의 쩐이 0이 되면(완전 파산) 즉시 승리, 내 쩐이 0원이면 패배 — 어느 쪽이든 홈으로 복귀
     · 덱은 SD.shuffle 로 100% 무작위로 섞기만 한다 (패 몰아주기·조작 없음)
     --------------------------------------------------------- */
  const BOSS = { next: null };

  /** 받는 조사 고르기 — 앞말의 받침에 따라 을/를, 이/가 등 */
  function josa(word, withJong, noJong) {
    const s = String(word || '').trim();
    if (!s) return noJong;
    const code = s.charCodeAt(s.length - 1);
    if (code < 0xac00 || code > 0xd7a3) return noJong;
    return ((code - 0xac00) % 28) ? withJong : noJong;
  }

  /** 보스 프로필 — 실력 1.00, 보스 전용 이름·얼굴 */
  function makeBossProfile() {
    const pick = SD.nextSpecialFor('boss', [], W.recentAi || []);
    const prof = SD.specialAiFor('boss', pick, SD.RATING_BASE);
    prof.skill = 1;
    prof.grade = 'boss';
    prof.gradeName = '보스';
    prof.band = 'pro';
    prof.bandName = '보스';
    prof.lv = 4;
    return prof;
  }

  function openBoss() {
    BOSS.next = null;
    renderBossSheet();
    openModal('modalBoss');
  }

  /** 단계별 보스 — 입장료를 내고 1:1 단두대. 지면 그 입장료를 잃는다.
      보스는 입장료의 배율(1배·1.5배·2배)만큼 쩐을 들고 나온다 — 뒤로 갈수록 단단해진다 */
  function renderBossSheet() {
    const chips = Math.max(0, Math.round(W.chips));
    const bank = bankVal();
    const cleared = bossCleared();
    const all = cleared.length >= BOSS_STAGES.length;
    const rows = BOSS_STAGES.map((s) => {
      const done = cleared.indexOf(s.lv) >= 0;
      const open = bossUnlocked(s.lv);
      const afford = chips >= s.fee;
      const bChips = bossChipsOf(s);
      const tag = bossMultTag(s.mult);
      const crw = bossClearRewardOf(s);
      const crwTxt = crw.chips || crw.gems
        ? `🎁 클리어 보상: +${fmtShort(crw.chips)} 쩐${crw.gems ? ` · 💎 ${fmt(crw.gems)}` : ''}` : '';
      return `<div class="bstage ${done ? 'done' : open ? 'open' : 'lock'}" data-lv="${s.lv}">
        <span class="bs-no">${done ? '✓' : s.lv}</span>
        <span class="bs-txt">
          <b>${s.lv}단계 · ${escapeHTML(s.label)}${done ? ' <span class="bs-done">클리어</span>' : ''}</b>
          <span>${escapeHTML(s.note)} · 실력 ${s.skill.toFixed(2)}${tag ? ` <em class="bs-mult">보스 자금 ${tag}</em>` : ''}</span>
          ${crwTxt ? `<em class="bs-clear">${crwTxt}</em>` : ''}
        </span>
        <span class="bs-fee" title="${fmt(s.fee)}쩐">${fmtShort(s.fee)}<small>입장료</small></span>
        <span class="bs-money" title="${fmt(bChips)}쩐">${fmtShort(bChips)}<small>보스 자금${tag ? ` · ${tag}` : ''}</small></span>
        <button class="bs-go" type="button" data-lv="${s.lv}" ${(open && afford) ? '' : 'disabled'}>${done ? '재도전' : open ? '입장' : '잠김'}</button>
      </div>`;
    }).join('');
    const need = BOSS_STAGES.find((s) => bossUnlocked(s.lv) && chips < s.fee);
    const feeLine = BOSS_STAGES.map((s) => `${s.lv}단계 ${fmt(s.fee)}`).join(' · ');
    $('#bossBody').innerHTML = `
      <p class="pwlead">단계가 올라갈수록 입장료가 커지고 상대도 강해집니다. <b>보스의 쩐을 0으로 만들어야(완전 파산) 클리어</b>이고, 지면 입장료를 잃습니다. 40만 쩐부터는 보스가 <b>1.5배</b>, 70만 쩐부터는 <b>2배</b>의 자금을 들고 나와도 똑같이 <b>파산</b>시켜야 이깁니다.</p>
      ${rows}
      ${all ? '<div class="boss-rescue"><b>올클리어 달성!</b> 1~6단계 보스를 모두 격파했습니다. 어느 단계든 다시 도전할 수 있습니다.</div>' : ''}
      ${need ? `<div class="boss-rescue">${need.lv}단계 입장료는 <b>${fmt(need.fee)}쩐</b>입니다. 지금 손에 든 쩐은 <b>${fmt(chips)}쩐</b>${bank ? ` · 통장에 ${fmt(bank)}쩐` : ''}.<br>통장에서 출금하면 바로 도전할 수 있습니다.</div>` : ''}
      <p class="boss-note">
        · 입장료 ${feeLine}쩐<br>
        · 보스 자금 — 1~3단계 1배 · 4단계 1.5배 · 5~6단계 2배<br>
        · 이전 단계를 클리어하면 다음 단계가 열리고, 클리어할 때마다 보스전 업적이 달성됩니다.<br>
        · 각 단계를 클리어(보스 파산)할 때마다 업적 보상과 별도로 <b>클리어 보상(쩐 + 💎)</b>을 즉시 지급합니다 — 재도전 클리어도 포함!<br>
        · 여섯 단계를 모두 깨면 <b>올클리어 업적</b>과 특별 장식(아바타 왕관 · 테두리 무지개 · 칭호 「정상」)이 열립니다.<br>
        · 6단계(최종 보스)에서 한 번 넘어지면 <b>구제 업적</b>이 열리며 <b>100만 쩐</b>을 한 번만 지급합니다.
        ${progOf().rescue ? '<br>· 구제 보상은 이미 받았습니다.' : ''}
      </p>
      ${chips < BOSS_STAGES[0].fee ? `<div class="rowbtns"><button class="btn ghost" id="bossBank" type="button">통장에서 출금하기</button><button class="btn primary" data-close="modalBoss" type="button">닫기</button></div>` : '<div class="rowbtns"><button class="btn ghost" data-close="modalBoss" type="button">닫기</button></div>'}`;
    $$('#bossBody .bs-go').forEach((b) => {
      b.onclick = () => {
        const lv = Number(b.dataset.lv) || 1;
        closeModal('modalBoss');
        startBoss(lv);
      };
    });
    const bb = $('#bossBank');
    if (bb) bb.onclick = () => { closeModal('modalBoss'); openBank('out'); };
  }

  function startBoss(lv) {
    if (suspBlock('보스전')) return;
    if (adminPlayBlocked('보스전')) return;
    if (sysLocked()) return;    if (!SYS.bossOpen && !adminActive()) { toast('지금은 보스전이 열려 있지 않습니다 — 잠시 후 다시 확인해 주세요', true); return; }
    const stage = bossStage(lv);
    if (!bossUnlocked(stage.lv)) { toast(`${stage.lv - 1}단계를 먼저 클리어해야 합니다`, true); return; }
    if (W.chips < stage.fee) {
      toast(`입장료 ${fmt(stage.fee)}쩐이 필요합니다`, true);
      if (bankVal() > 0) openBank('out');
      return;
    }
    /* 입장료는 탁에 올린다 — 지면 잃고, 이기면 2배로 돌아온다.
       보스는 단계 배율만큼 더 많은 쩐을 들고 앉는다 */
    const outside = Math.max(0, Math.round(W.chips) - stage.fee);
    const bossChips = bossChipsOf(stage);
    W.chips = stage.fee;
    saveWallet();
    const start = stage.fee;
    const prof = makeBossProfile();
    prof.skill = stage.skill;
    prof.bank = bossChips;
    BOSS.next = null;
    VIEW.role = 'solo';
    VIEW.myId = 'me';
    VIEW.room = null;
    dropReserve();
    CHAT.msgs = []; CHAT.unread = 0; CHAT.sig = '';
    renderChatFab();
    const me = newPlayer({ id: 'me', nick: W.nick || '나', chips: start, ready: true });
    const boss = newPlayer({ id: 'ai0', nick: prof.name, chips: bossChips, isBot: true, prof, ready: true });
    newTable([me, boss], 3, SD.baseStakeFor([start, bossChips]));
    T.boss = {
      stage: stage.lv, fee: stage.fee, mult: stage.mult, outside, startChips: start, target: start * 2,
      bossChips, name: prof.name, grade: 'boss', at: Date.now(),
      /* v2.16.0 — 10배 역전 업적 판정: 어느 순간이든 보스 자금 ≥ 내 자금 × 10 이었는가 */
      clutch10: bossChips >= start * 10, maxGap: bossChips >= start * 10 ? (bossChips / Math.max(1, start)) : 0,
    };
    T._session = {};
    T._session[me.id] = start;
    T._session[boss.id] = bossChips;
    T.aiBand = SD.bandForRating(SD.RATING_BASE);
    T.aiRating = SD.RATING_BASE;
    T.dealer = -1;
    hideResultCard();
    go('scGame');
    G.stop = false;
    renderGame();
    toast(`${stage.lv}단계 보스 — ${prof.name} · 입장료 ${fmt(stage.fee)}쩐`);
    runHand(false);
    logSys(`── ${stage.lv}단계 보스전 · ${prof.name} · 1대1 3장패 단두대 ──`);
    logSys(`입장료 ${fmt(stage.fee)}쩐 · 보스 자금 ${fmt(bossChips)}쩐${stage.mult > 1 ? ` (입장료의 ${bossMultTag(stage.mult)})` : ''}`);
    logSys(`보스의 ${fmt(bossChips)}쩐을 전부 잃게 만들면(파산) 클리어 · 내 쩐이 0이 되면 패배`);
    publishLb(true);
  }

  /*
     a211 — 보스전 클리어 조건을 하나로 고정: **보스의 보유 쩐이 0(완전 파산)이 되어야 클리어**.
     보스가 내 자금보다 많이 들고 있어도(40만 1.5배 · 70만·100만 2배) 마찬가지다.
     내 쩐이 늘어난 것만으로는(옛 "입장금 2배 달성" 규칙) 이길 수 없다.
  */
  function bossOpponent() {
    if (!T || !T.boss) return null;
    return T.players.find((p) => p.isBot) || null;
  }
  /** 단두대 판정 — 'win'(보스 파산) | 'lose'(내 파산) | null */
  function bossDuelState() {
    if (!T || !T.boss) return null;
    const me = myPlayer();
    if (!me) return null;
    const boss = bossOpponent();
    /* v2.16.0 — 보스 자금이 내 자금의 10배 이상이던 순간을 기록해 둔다(10배 역전 업적) */
    const bcNow = boss ? Math.max(0, Math.round(Number(boss.chips) || 0)) : 0;
    const mcNow = Math.max(0, Math.round(Number(me.chips) || 0));
    if (mcNow > 0 && bcNow >= mcNow * 10) {
      T.boss.clutch10 = true;
      T.boss.maxGap = Math.max(Number(T.boss.maxGap) || 0, bcNow / Math.max(1, mcNow));
    }
    /* 보스 자금 0 = 파산 = 클리어 (보스가 더 많이 들고 있었어도 같다) */
    if (boss && Math.round(Number(boss.chips) || 0) <= 0) return 'win';
    if (Math.round(Number(me.chips) || 0) <= 0) return 'lose';
    return null;
  }

  /** 단두대 종료 — 축하(또는 패배) 연출 후 홈으로 복귀 */
  function bossDuelFinish(out, res) {
    if (!T || !T.boss || G.stop) return;
    const me = myPlayer();
    const start = Math.max(0, T.boss.startChips | 0);
    const chips = me ? Math.max(0, Math.round(me.chips)) : 0;
    const bossName = T.boss.name;
    const stageLv = Math.max(1, Number(T.boss.stage) || 1);
    const outside = Math.max(0, Math.round(Number(T.boss.outside) || 0));
    const win = out === 'win';
    T.boss.done = out;
    W.chips = outside + chips;
    const prog = progOf();
    let rescued = false;
    /* v2.16.0 — 보스 클리어 보상(쩐 + 💎): 단계를 클리어할 때마다 업적과 별도로 즉시 지급
       쩐 보상은 payRewardChips 로 넣어 오늘 기준금(day.a)·기준 자본(cap0)도 함께 올린다 */
    let clearRw = null;
    if (win) {
      const crw = bossClearRewardOf(bossStage(stageLv));
      if (crw.chips || crw.gems) {
        const paid = crw.chips ? payRewardChips(crw.chips) : 0;
        const gotGems = crw.gems ? payGems(crw.gems) : 0;
        clearRw = { chips: paid, gems: gotGems };
        T.boss.clearRw = clearRw;
        /* 탁 밖에 두는 몫에도 더해야 이후 renderGame(updateWallet)이 지급분을 덮지 않는다 */
        if (paid > 0) T.boss.outside = outside + paid;
      }
      /* v2.16.0 — 10배 역전 업적: 보스 자금이 내 자금의 10배 이상이던 순간을 넘고 보스 파산 승리 */
      if (T.boss.clutch10) {
        const st = statsOf();
        st.clutch10Wins = Math.max(0, Math.round(Number(st.clutch10Wins) || 0)) + 1;
      }
    }
    /* 단계 클리어 — 업적·다음 단계 해금 */
    if (win && prog.boss.indexOf(stageLv) < 0) {
      prog.boss = prog.boss.concat([stageLv]).sort((a, b) => a - b);
    }
    /* 최종(6단계) 문턱에서 한 번 넘어지면 구제 — 1회 한정 100만 쩐 */
    if (!win && stageLv === BOSS_STAGES.length && !prog.rescue) {
      prog.rescue = true;
      prog.rescueAt = Date.now();
      W.chips += 1000000;
      /* 탁 밖에 두는 몫에 더해야 이후 renderGame(updateWallet)이 지급분을 덮지 않는다 */
      T.boss.outside = outside + 1000000;
      rescued = true;
    }
    saveWallet();
    G.stop = true;
    if (G.nextTimer) clearTimeout(G.nextTimer);
    if (G.nextIv) clearInterval(G.nextIv);
    clearTimer();
    hideChoice();
    dropReserve();
    if (!W.muted) { if (win) sfx.winEpic(); else sfx.lose(); }
    try { if (navigator.vibrate) navigator.vibrate(win ? [0, 80, 60, 120, 60, 200] : 120); } catch (e) { /* ignore */ }
    const felt = $('#felt');
    if (win) {
      const last = stageLv >= BOSS_STAGES.length;
      const rwTxt = clearRw ? ` · 클리어 보상 +${rewardText(clearRw.chips, clearRw.gems)}` : '';
      bigBanner(last ? '최종 보스 격파!' : `${stageLv}단계 클리어!`,
        `${bossName} 파산 · ${fmt(chips)}쩐 회수 (입장 ${fmt(start)}쩐)${clearRw ? ` · 보너스 +${rewardShort(clearRw.chips, clearRw.gems)}` : ''}`, 'mega');
      flashBoard('rainbow');
      screenFlash();
      if (felt) for (let i = 0; i < 5; i++) setTimeout(() => { if (felt.isConnected) epicFirework(felt, i, 26, true); }, i * 230);
      logSys(`${stageLv}단계 보스 클리어 — ${bossName} 파산 · ${fmt(chips)}쩐 (입장 ${fmt(start)}쩐)`);
      if (clearRw) {
        logSys(`🎁 보스 클리어 보상 +${rewardText(clearRw.chips, clearRw.gems)} (업적 보상과 별도)`);
        if (!W.muted && clearRw.gems) setTimeout(() => { try { sfx.gem(); } catch (e) { /* ignore */ } }, 220);
        setTimeout(() => toast(`🎁 ${stageLv}단계 보스 클리어 보상 +${rewardText(clearRw.chips, clearRw.gems)}`), 500);
      }
    } else {
      bigBanner(rescued ? '최종 문턱 · 구제!' : '단두대 패배',
        rescued ? '넘어졌지만 100만 쩐을 지원받았습니다' : `${bossName}에게 입장료 ${fmt(start)}쩐을 잃었습니다`, rescued ? 'mega' : 'lose');
      flashBoard(rescued ? 'rainbow' : 'red');
      shakeFelt(rescued ? '' : 'strong');
      logSys(`단두대 패배 — ${bossName}에게 입장료 ${fmt(start)}쩐을 잃었습니다`);
      if (rescued) logSys('구제 업적 달성 — 1,000,000쩐 지급 (1회 한정)');
    }
    renderBossBar();
    sync();
    let fresh = [];
    try { fresh = announceAchievements(); } catch (e) { fresh = []; }
    publishLb(true);
    setTimeout(() => {
      if (!T || !T.boss || VIEW.role !== 'solo') return;
      const inv = INVITE.accepted;
      hideResultCard();
      T = null;
      VIEW.role = null;
      VIEW.room = null;
      G.stop = false;
      /* 보스전을 마친 직후 초대받은 방이 예약되어 있으면 그리로 옮긴다 */
      if (inv) { goToInvite(inv); return; }
      goHome();
      renderHome();
      if (rescued) {
        notice(`최종 문턱에서 넘어졌습니다 — 구제 업적으로 1,000,000쩐을 지급했습니다(1회 한정). 지금 손에 든 쩐 ${fmt(W.chips)}쩐. 다시 6단계에 도전해 보세요!`);
        return;
      }
      const nextLv = win ? stageLv + 1 : stageLv;
      const nextOpen = win && nextLv <= BOSS_STAGES.length;
      notice(win
        ? `${stageLv}단계 보스 클리어! ${bossName}${josa(bossName, '을', '를')} 파산시키고 ${fmt(chips)}쩐을 들고 나왔습니다. (입장 ${fmt(start)}쩐 → ${fmt(chips)}쩐)`
          + (clearRw ? ` · 🎁 보스 클리어 보상 +${rewardText(clearRw.chips, clearRw.gems)}` : '')
          + ' ' + (nextOpen ? `${nextLv}단계가 열렸습니다 — 입장료 ${fmt(bossStage(nextLv).fee)}쩐.` : '모든 단계를 깼습니다 — 보스 올클리어! 🏆')
        : `${stageLv}단계 패배 — ${bossName}에게 입장료 ${fmt(start)}쩐을 잃었습니다.`
          + (bankVal() > 0 ? ` 통장에 ${fmt(bankVal())}쩐이 있으니 홈 통장에서 출금해 다시 도전하세요.` : ' 같은 단계에 다시 도전할 수 있습니다.'));
    }, win ? 3400 : 2600);
  }

  /* ---------------------------------------------------------
     족보표
     --------------------------------------------------------- */
  function rulesHTML() {
    const groups = [
      { title: '광땡 — 최강', items: [['38광땡', '3광 + 8광', '최강'], ['18광땡', '1광 + 8광', ''], ['13광땡', '1광 + 3광', '']] },
      {
        title: '땡 — 같은 월 두 장', items: [
          ['장땡', '10월 두 장', '10땡'], ['9땡', '9월 두 장', ''], ['8땡', '8월 두 장', ''], ['7땡', '7월 두 장', ''],
          ['6땡', '6월 두 장', ''], ['5땡', '5월 두 장', ''], ['4땡', '4월 두 장', ''], ['3땡', '3월 두 장', ''],
          ['2땡', '2월 두 장', ''], ['1땡', '1월 두 장', ''],
        ],
      },
      {
        title: '특수 조합 — 9끗보다 강함', items: [
          ['알리', '1 + 2', ''], ['독사', '1 + 4', ''], ['구삥', '1 + 9', ''],
          ['장삥', '1 + 10', ''], ['장사', '4 + 10', ''], ['세륙', '4 + 6', ''],
        ],
      },
      {
        title: '끗 — 두 수의 합 끝자리', items: [
          ['갑오', '2+7, 4+5 …', '9끗'], ['8끗', '1+7, 2+6 …', ''], ['7끗', '1+6, 3+4 …', ''], ['6끗', '1+5, 2+4 …', ''],
          ['5끗', '2+3, 6+9 …', ''], ['4끗', '1+3, 6+8 …', ''], ['3끗', '6+7, 8+5 …', ''], ['2끗', '4+8, 5+7 …', ''],
          ['1끗', '2+9, 5+6 …', ''], ['망통', '2+8, 3+7 …', '0끗'],
        ],
      },
    ];
    let rank = 1;
    let html = '<p class="rules-intro">높은 순서입니다. 같은 족보면 판돈을 나눕니다.</p>';
    for (const g of groups) {
      html += `<div class="rank-group"><div class="rank-title">${g.title}</div>`;
      for (const it of g.items) {
        html += `<div class="rank-row"><span class="rk">${rank++}</span><span class="nm">${it[0]}</span><span class="de">${it[1]}</span>${it[2] ? `<span class="tagnote">${it[2]}</span>` : ''}</div>`;
      }
      html += '</div>';
    }
    html += `
      <div class="special-box">
        <h4>특수카드 — 조건이 맞으면 판을 뒤집습니다</h4>
        <p class="rules-intro">카드에 열끗·띠 그림이 따로 없어 <b>월(숫자)로 판정</b>합니다. 특수카드는 일반 족보 순위표와 별도이며, 오른쪽 족보의 맨 아래 <b>'특수카드' 구역</b>에 설명이 있습니다.</p>
        <p><b>암행어사</b> (4월 + 7월) — 상대에게 13광땡·18광땡이 있으면 18광땡급으로 이깁니다. 38광땡은 못 이깁니다.</p>
        <p><b>땡잡이</b> (3월 + 7월) — 상대에게 1~9땡이 있으면 9땡급으로 이깁니다. 장땡은 못 이깁니다.</p>
        <p><b>구사</b> (4월 + 9월) — 가장 높은 패가 알리 이하면 판을 다시 엎습니다(판돈 유지).</p>
        <p><b>멍텅구리 구사</b> (4월 + 9월, 둘 다 열끗) — 가장 높은 패가 9땡 이하면 판을 다시 엎습니다.</p>
      </div>
      <div class="special-box">
        <h4>베팅</h4>
        <dl class="bet-grid">
          <dt>기준</dt><dd>참가자 평균 쩐의 5% (100쩐 단위)</dd>
          <dt>삥</dt><dd>이번 라운드 첫 베팅, 기준만큼</dd>
          <dt>콜</dt><dd>앞사람 금액에 맞춤</dd>
          <dt>따당</dt><dd>앞 베팅의 2배</dd>
          <dt>하프</dt><dd>판돈의 절반을 더 걺</dd>
          <dt>맥스</dt><dd>판돈 전부를 더 걺</dd>
          <dt>체크</dt><dd>베팅 없이 넘김</dd>
          <dt>다이</dt><dd>포기</dd>
        </dl>
      </div>
      <div class="special-box">
        <h4>진행 — 2장 패방</h4>
        <p>처음에 <b>두 장을 한 번에</b> 받고, 첫 두 장이 <b>땡 이상</b>이면 바로 “섯다!” 연출이 뜹니다. <b>5초</b> 안에 둘 중 <b>공개할 카드 1장</b>을 고르고(고르지 않으면 첫 장 자동 공개), <b>모두의 선택이 끝나면 동시에</b> 한 장씩 뒤집힌 뒤 <b>베팅 1회</b> · 쇼다운합니다.</p>
      </div>
      <div class="special-box">
        <h4>진행 — 3장 패방</h4>
        <p>두 장을 받고 <b>5초</b> 안에 공개할 카드 1장을 고른 뒤 <b>1차 베팅</b>. 이어서 마지막 <b>세 번째 카드</b>를 <b>쪼아서</b> 받고 <b>마지막 베팅</b>을 한 뒤, <b>5초</b> 안에 세 장 중 <b>낼 두 장 조합</b>을 고릅니다(고르지 않으면 최고 조합 자동).</p>
        <p>조합마다 족보 이름이 함께 보입니다. 상대가 더 높은 땡 같으면 땡잡이 조합을 직접 고를 수 있습니다.</p>
      </div>
      <div class="special-box">
        <h4>쪼기 — 카드를 밀어서 까기</h4>
        <p><b>재경기의 두 번째 장</b>과 <b>3장 패방의 세 번째 장</b>은 바로 보이지 않고, 카드를 <b>누루거나 오른쪽으로 밀어</b> 쪼아야 까집니다(가만히 있으면 자동으로 까집니다).</p>
        <p><b>이미 다이한 사람</b>은 세 번째 카드를 받지 않고 쪼기도 하지 않습니다 — 그대로 <b>관전</b>합니다.</p>
        <p>멀티에서는 내 쪼기를 끝내도 <b>살아있는 참가자가 모두 쪼기를 마칠 때까지</b> 기다린 뒤 다음 베팅으로 넘어갑니다(제한 시간까지).</p>
        <p><b>땡 이상(1땡~장땡·13·18·38광땡)</b>이면 “섯다!” 연출과 함께 <b>내 화면에만 황금 테두리 조명</b>이 커집니다 — 상대에게는 보이지 않습니다.</p>
        <p><b>중간 족보(알리·독사·구삥·장삥·장사·세륙)</b>는 섯다보다 잔잔한 <b>반짝이는 연출</b>이 나옵니다. <b>땡잡이·암행어사·구사</b>는 보랏빛 <b>특수 연출</b>입니다.</p>
        <p>3장 패방에서 <b>처음 두 장이 이미 땡 이상</b>이면 그때 “섯다!”가 뜨고, 세 번째 장을 쪄서 <b>더 센 땡·광땡이 완성된 때에만</b> 다시 섯다 연출이 나옵니다. 끗 이하(0~9끗·망통)라면 김 빠지는 연출입니다.</p>
      </div>
      <div class="special-box">
        <h4>재경기 — 판돈 이월</h4>
        <p><b>구사</b>·<b>멍텅구리 구사</b>가 성공하거나 <b>같은 족보로 무승부</b>가 나면 판돈을 나누지 않고 그대로 <b>재경기 판</b>으로 넘깁니다.</p>
        <p>재경기에서는 <b>다이한 사람은 빠지고(관전)</b>, 끝까지 살아남은 사람만 <b>두 장을 비공개로 새로 받아</b> 바로 <b>베팅 1회</b>를 하고, <b>그 두 장 그대로</b> 쇼다운합니다. (2장·3장 패방 공통)</p>
        <p><b>같은 패(동점) 무승부</b>일 때는 그보다 낮은 패를 낸 사람도 다이처럼 <b>관전</b>으로 빠지고, <b>동점자끼리만</b> 판돈을 이월해 재경기합니다. (구사는 기존처럼 생존자 전체)</p>
      </div>
      <div class="special-box">
        <h4>진행 규칙</h4>
        <p>베팅은 <b>한 사람당 10초</b>이고, 시간이 지나면 자동으로 체크(베팅이 있으면 다이)됩니다.</p>
        <p>쇼다운은 <b>모두의 카드가 뒷면(‘섯’)으로 돌아간 뒤 선부터</b> <b>한 장 → 두 장 → 족보명</b> 순서로 한 사람씩 공개합니다(내 카드도 똑같이). <b>다이한 사람의 패는 절대 공개하지 않습니다.</b></p>
        <p><b>모두 다이(기권승)</b>로 끝나면 남은 승자의 패도 <b>뒷면 그대로</b> 두고 판돈만 정산합니다 — 누구의 패도 까지지 않습니다.</p>
        <p>공개되는 순간 <b>앞서 공개된 사람보다 높으면 기세 좋은 반응</b>, 낮을 때만 아쉬운 반응이 나옵니다 — 아직 안 깐 사람의 패는 보지 않습니다. 상대 패가 <b>땡 이상</b>이면 공개와 동시에 <b>섯다 연출</b>이 터집니다.</p>
        <p>베팅은 <b>삥·콜·따당·하프·맥스·올인</b> 이름 그대로 나오고, <b>금액이 클수록</b> 칩과 액션이 더 화려해집니다.</p>
        <p>판돈이 커지면 중앙 판돈에 불꽃이 붙습니다 — <b>큰 판은 빨간 불꽃</b>, <b>매우 큰 판은 파란 불꽃</b>입니다.</p>
        <p><b>누적 손익 1·2위</b>가 올인하면 그보다 한 단계 큰 <b>초특급 판</b>이 열립니다 — 무지개 네온 불꽃과 <b>“역대급 올인!”</b> 연출.</p>
        <p>쩐이 0이 되면 방에서 추방됩니다.</p>
      </div>
      <div class="special-box">
        <h4>AI 연습모드 — 상대 교체와 이어하기</h4>
        <p>AI가 <b>파산</b>하면 그 자리에서 빠지고, <b>다른 이름</b>의 <b>더 강한 상위 AI</b>가 새로 들어옵니다(기본 → 상위 → 최상위). 새 AI의 보유 쩐은 고정값이 아니라 <b>지금 탁에 남은 사람 중 꼴등보다 많고 1등보다는 적게</b> 정해집니다.</p>
        <p>AI 대전을 나갔다 다시 들어오면 <b>전판 AI 명단(이름·실력·보유 쩐·누적 손익)이 그대로 유지</b>됩니다. 단, 다시 들어올 때 <b>내 쩐이 참여 AI보다 적거나 0원(최하위)</b>이면 AI를 <b>초기화</b>하고 새 판으로 시작합니다(레이팅·내보낸 AI 수도 함께 초기화).</p>
        <p>경기 화면 왼쪽 위 HUD에 <b>내보낸 AI 수</b>와 <b>레이팅</b>이 나옵니다. 레이팅은 <b>기본 1,000</b>에서 시작해 참가자 <b>평균 쩐이 기준(20,000)의 2배가 될 때마다 +300</b>, <b>AI를 내보낼 때마다 +150</b>씩 올라갑니다.</p>
      </div>
      <div class="special-box">
        <h4>보스전 — 1대1 · 3장패 단두대</h4>
        <p>홈의 <b>보스전</b> 카드로 들어갑니다. 상대는 <b>최고 실력 보스</b>(실력 1.00) 한 명이고, <b>3장 패방</b>으로 진행합니다 — 두 장 중 1장 공개 → 1차 베팅 → 세 번째 장 쪼기 → 마지막 베팅 → 5초 조합 선택 → 쇼다운.</p>
        <p><b>보스 자금은 내가 들고 들어간 쩐과 같은 금액</b>입니다. 보스는 상대 공개패 위협, 베팅 심리(블러프·접는 빈도), 팟 오즈와 남은 쩐, 3장 조합을 가장 정교하게 판단합니다. 그래도 <b>덱은 100% 무작위로 섞습니다</b> — 패를 몰아주거나 조작하지 않습니다.</p>
        <p><b>단두대</b>: 판이 끝나 <b>보스의 쩐이 0(완전 파산)</b>이 되면 즉시 <b>승리 축하 연출</b> 후 홈으로 돌아옵니다. 보스 자금이 내 자금보다 많아도(1.5배·2배) <b>파산시켜야만</b> 클리어입니다. 내 쩐이 <b>0원</b>이 되면 패배하고 홈으로 돌아옵니다. 보스전 결과도 전적에 그대로 쌓입니다.</p>
      </div>
      <div class="special-box">
        <h4>쿠폰함</h4>
        <p>홈 화면 위쪽 <b>쿠폰함</b> 버튼을 열어 <b>쿠폰 코드</b>를 넣으면 코드에 정해진 <b>쩐</b>이 바로 들어옵니다(코드마다 금액이 다릅니다). 대소문자·공백은 구분하지 않으며, 한 코드는 <b>한 번만</b> 쓸 수 있습니다.</p>
      </div>`;
    return html;
  }

  /* ---------------------------------------------------------
     이벤트 바인딩
     --------------------------------------------------------- */
  function bind() {
    $('#nickGo').onclick = submitNick;
    ['#nickInput', '#acctPw'].forEach((id) => {
      const el = $(id);
      if (el) el.addEventListener('keydown', (e) => { if (e.key === 'Enter') submitNick(); });
    });
    const acctTabs = $('#acctTabs');
    if (acctTabs) acctTabs.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-tab]');
      if (!b) return;
      acctTab = b.dataset.tab;
      renderAccountScreen();
      const f = acctTab === 'create' ? $('#nickInput') : ($('#nickInput').value ? $('#acctPw') : $('#nickInput'));
      if (f) f.focus();
    });
    $('#btnChangeNick').onclick = openAccountModal;
    const restoreBtn = $('#acctRestore');
    if (restoreBtn) restoreBtn.onclick = () => openSaveCode();
    /* a211 — 계정 / 비밀번호 찾기 */
    const findBtn = $('#acctFind');
    if (findBtn) findBtn.onclick = () => openFind('id');
    const findTabs = $('#findTabs');
    if (findTabs) findTabs.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-find]');
      if (!b) return;
      findTab = b.dataset.find === 'pw' ? 'pw' : 'id';
      FIND.step = 'nick';
      FIND.code = null;
      renderFind();
    });
    const recSel = $('#recQ');
    if (recSel) recSel.onchange = syncRecRow;
    const recInp = $('#recA');
    if (recInp) recInp.addEventListener('keydown', (e) => { if (e.key === 'Enter') submitNick(); });
    $('#btnCopyUrl').onclick = async () => {
      const url = 'https://kaybo0526.github.io/pickle--/seotda/';
      try {
        await navigator.clipboard.writeText(url);
        toast('주소를 복사했습니다');
      } catch (e) {
        toast('주소를 직접 복사해 주세요: ' + url);
      }
    };
    $('#btnCharge').onclick = () => {
      /* 손에 든 쩐과 통장을 합쳐 0원일 때만 파산 구제 충전 (통장 돈은 먼저 출금해야 한다) */
      if (W.chips > 0) return;
      if (bankVal() > 0) {
        toast(`통장에 ${fmt(bankVal())}쩐이 있습니다 — 통장에서 출금해 주세요`, true);
        openBank('out');
        renderHome();
        return;
      }
      const charge = sysFreeCharge();
      if (!charge) { toast('지금은 무료 충전이 잠겨 있습니다 — 운영자에게 문의해 주세요', true); return; }
      W.chips = charge; saveWallet(); renderHome(); toast(`${fmt(W.chips)}쩐을 충전했습니다`);    };
    $('#btnBankOut').onclick = () => {
      if (bankVal() <= 0) return;
      toast('통장에서 쩐을 꺼내 다시 시작하세요');
      openBank('out');
    };
    $('#btnCoupon').onclick = redeemCoupon;
    $('#btnCouponBox').onclick = openCouponBox;
    $('#couponInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') redeemCoupon(); });
    $('#btnSound').onclick = () => { W.muted = !W.muted; saveWallet(); applyMuteLevel(); renderHome(); };
    $('#gSound').onclick = () => { W.muted = !W.muted; saveWallet(); applyMuteLevel(); renderGame(); };
    $('#btnRules').onclick = showRules;
    /* 이모티콘 팔레트 — 게임 화면 하단의 큰 😀 버튼 */
    const emBtn = $('#gEmote');
    if (emBtn) emBtn.onclick = () => {
      if (emotePalOpen()) { closeEmotePal(); emBtn.classList.remove('on'); return; }
      openEmotePal();
      emBtn.classList.add('on');
    };
    const epClose = $('#epClose');
    if (epClose) epClose.onclick = () => closeEmotePal();
    const epBack = $('#epBack');
    if (epBack) epBack.onclick = () => closeEmotePal();
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && emotePalOpen()) closeEmotePal(); });
    $('#btnTuto').onclick = () => openTuto(0);
    $('#btnSaveCode').onclick = openSaveCode;
    $('#gRules').onclick = showRules;
    $('#btnStats').onclick = openStats;
    $('#gStats').onclick = openStats;
    $('#btnOnline').onclick = () => openLobby();
    $('#btnSolo').onclick = openSolo;
    $('#btnBoss').onclick = openBoss;
    $('#btnAch').onclick = openAch;
    /* a48 — 📅 출석 · ⚡ 오늘의 특가 배너 */
    const attBtn = $('#btnAttend');
    if (attBtn) attBtn.onclick = () => openAttend();
    /* a210 — 🎉 이벤트 탭 */
    const evBtn = $('#btnEvent');
    if (evBtn) evBtn.onclick = () => openEvent();
    const dealBtn = $('#homeDeal');
    if (dealBtn) dealBtn.onclick = () => openShopDeal();
    const btnShop = $('#btnShop');
    if (btnShop) btnShop.onclick = openShop;
    /* 🎁 상자 뽑기 — 상점 「🎁 상자」 탭에서 연다(홈 지갑의 전용 버튼은 a48 에서 없어졌다) */
    /* 상자 오픈 연출 — 스킵 · 화면을 눌러 닫기 */
    const gfxSkip = $('#gfxSkip');
    if (gfxSkip) gfxSkip.onclick = (e) => { e.stopPropagation(); revealGacha(true); };
    const gfxRoot = $('#gachaFx');
    if (gfxRoot) gfxRoot.onclick = () => { if (GZ.done) closeGachaFx(); };
    /* 관리자 콘솔 · 방 안 관리자 패널 · 공지 닫기 */
    const admBtn = $('#btnAdminConsole');
    if (admBtn) admBtn.onclick = openAdminConsole;
    /* 관리자 홈 머리말 — 업적·접속자는 콘솔 위에서 바로 */
    const haAch = $('#haAch');
    if (haAch) haAch.onclick = () => openAch();
    const haShop = $('#haShop');
    if (haShop) haShop.onclick = () => openShop();
    const haLive = $('#haLive');
    if (haLive) haLive.onclick = () => openLive();
    const admBody = $('#adminBody');
    if (admBody) {
      admBody.addEventListener('click', onAdminConsoleClick);
      admBody.addEventListener('input', onAdminConsoleInput);
      admBody.addEventListener('change', onAdminConsoleInput);
    }
    const admRoomBody = $('#admRoomBody');
    if (admRoomBody) admRoomBody.addEventListener('click', onAdmRoomClick);
    const gAdmRoom = $('#gAdmRoom');
    if (gAdmRoom) gAdmRoom.onclick = openAdmRoomPanel;
    const sysX = $('#sysNoticeX');
    if (sysX) sysX.onclick = () => { sysNoticeSeen = SYS.notice; renderSysBars(); };
    $('#btnProfile').onclick = openCos;
    $('#btnFriends').onclick = openFriends;
    $('#btnInvite').onclick = openInviteSheet;
    $('#gInvite').onclick = openInviteSheet;
    $('#inviteBody').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-inv]');
      if (!b || b.disabled) return;
      sendInviteTo({ id: b.dataset.inv, nick: b.dataset.nick });
    });
    $('#ivAccept').onclick = acceptInvite;
    $('#ivReject').onclick = rejectInvite;
    $('#ivCancel').onclick = cancelAcceptedInvite;
    $('#btnLive').onclick = openLive;
    /* 방 안(게임 좌석)에서 사람 이름을 누르면 그 사람 통계 */
    $('#seats').addEventListener('click', (e) => {
      const seat = e.target.closest('.seat');
      if (!seat || !T) return;
      const p = T.players.find((q) => q.id === seat.dataset.id);
      if (!p || p.isBot) return;
      const rec = rankRows().find((r) => String(r.nick).toLowerCase() === String(p.nick).toLowerCase());
      openUserStats(rec || { nick: p.nick });
    });
    /* 대기실 좌석에서도 같은 방식으로 */
    $('#waitSeats').addEventListener('click', (e) => {
      const seat = e.target.closest('.waitseat[data-pid]');
      if (!seat || e.target.closest('button')) return;
      const p = ROOM.players.find((q) => q.id === seat.dataset.pid);
      if (!p) return;
      const rec = rankRows().find((r) => String(r.nick).toLowerCase() === String(p.nick).toLowerCase());
      openUserStats(rec || { nick: p.nick });
    });
    /* 랭킹표는 전체 순위 하나뿐 — 탭이 없어도 오류가 나지 않게 */
    /* 랭킹표 계정 클릭 → 그 사람 통계 */
    $('#rkList').addEventListener('click', (e) => {
      const add = e.target.closest('[data-addfr]');
      if (add) { friendRequest({ id: add.dataset.addfr, nick: add.dataset.nick }); return; }
      const row = e.target.closest('.rk-row');
      if (row) openRankUser(row.dataset.id, row.dataset.nick);
    });
    $('#rkList').addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const row = e.target.closest('.rk-row');
      if (!row) return;
      e.preventDefault();
      openRankUser(row.dataset.id, row.dataset.nick);
    });
    /* 실시간 접속자 목록 → 통계 */
    $('#liveBody').addEventListener('click', (e) => {
      const add = e.target.closest('[data-addfr]');
      if (add) { friendRequest({ id: add.dataset.addfr, nick: add.dataset.nick }); return; }
      const row = e.target.closest('.live-row');
      if (!row) return;
      const nick = row.dataset.nick;
      const rec = rankRows().find((r) => frNickEq(r.nick, nick));
      openUserStats(rec || { nick });
    });
    /* 친구 모달 버튼 */
    $('#friendsBody').addEventListener('click', (e) => {
      const all = e.target.closest('button[data-frg="all"]');
      if (all) { if (!all.disabled) sendGemsToAll(); return; }
      const b = e.target.closest('button[data-fr]');
      if (!b) return;
      const rec = { id: b.dataset.id, nick: b.dataset.nick };
      const act = b.dataset.fr;
      if (act === 'acc') friendAccept(rec);
      else if (act === 'rej') friendReject(rec);
      else if (act === 'cancel') friendReject(rec);
      else if (act === 'remove') friendRemove(rec);
      else if (act === 'add') friendRequest(rec);
      else if (act === 'gift') { if (!b.disabled) sendGemGift(rec); }
      else if (act === 'stats') {
        const found = rankRows().find((r) => String(r.id) === String(rec.id)) || rec;
        openUserStats(found);
      } else if (act === 'room') friendJoinRoom(rec);
    });
    /* 꾸미기 선택 */
    $('#cosBody').addEventListener('click', (e) => {
      const b = e.target.closest('.cos-item');
      if (!b || b.disabled) return;
      /* v2.17.0 — renderCos 가 카드마다 onclick(같은 항목 토글 해제 · NEW 배지 해제 포함)을 달았다.
         여기서 또 equipCos 를 부르면 방금 해제한 항목이 다시 장착되므로 카드 자체 핸들러에 맡긴다 */
      if (typeof b.onclick === 'function') return;
      equipCos(b.dataset.cos, b.dataset.id);
    });
    $('#lobbyBack').onclick = () => { goHome(); };
    $('#waitLeave').onclick = () => { leaveRoom(); };
    $('#gLeave').onclick = () => {
      if (handLive()) { toggleLeaveReserve(); return; }
      if (isSpec()) { leaveRoom(); return; }
      if (VIEW.role === 'guest' || VIEW.role === 'host') {
        leaveRoom();
      } else {
        persistAiRoster();
        G.stop = true; T = null; VIEW.role = null; goHome();
      }
    };
    $('#btnCancelReserve').onclick = () => { if (RESERVE.on) toggleLeaveReserve(); };
    $('#btnBankWallet').onclick = () => openBank('in');
    const btnCreditHome = $('#btnCredit');
    if (btnCreditHome) btnCreditHome.onclick = () => openBank('in', 'credit');
    const bankTabsEl = $('#bankTabs');
    if (bankTabsEl) bankTabsEl.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-banktab]');
      if (!b) return;
      setBankTab(b.dataset.banktab);
    });
    /* 방 만들기 — 패 종류 2장/3장 */
    $('#modeSeg').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-mode]');
      if (!b) return;
      [...$('#modeSeg').children].forEach((x) => x.classList.toggle('on', x === b));
    });
    /* 방 목록 필터 */
    $('#rlFilter').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-f]');
      if (!b) return;
      lobbyFilter = b.dataset.f;
      [...$('#rlFilter').children].forEach((x) => x.classList.toggle('on', x === b));
      renderRoomList();
    });
    $('#bankMode').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-m]');
      if (!b) return;
      BANK.mode = b.dataset.m === 'out' ? 'out' : 'in';
      renderBank();
      /* 모드를 바꾸면 지금 입력된 금액을 새 최대치에 맞춘다 */
      const max = bankMax();
      const cur = bankAmount();
      if (cur > max) setBankAmount(max);
      setBankMsg(max ? `최대 ${fmt(max)}쩐 · 버튼을 누를 때마다 금액이 더해집니다` : (BANK.mode === 'in' ? '손에 든 쩐이 없습니다.' : '통장 잔액이 없습니다.'), max ? '' : 'bad');
      const inp = $('#bankAmt');
      if (inp && !inp.disabled) inp.focus();
    });
    /* 단축 버튼 — 누를 때마다 현재 금액에 더해진다 (최대 금액 초과 금지) */
    $('#bankQuick').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-amt]');
      if (!b || b.disabled) return;
      const max = bankMax();
      const cur = bankAmount();
      const kind = b.dataset.amt;
      if (kind === 'clear') {
        setBankAmount(0);
        setBankMsg(max ? `금액을 비웠습니다 · 최대 ${fmt(max)}쩐` : '', max ? '' : 'bad');
        return;
      }
      if (kind === 'all') {
        setBankAmount(max);
        setBankMsg(max ? `전액 ${fmt(max)}쩐` : (BANK.mode === 'in' ? '손에 든 쩐이 없습니다.' : '통장 잔액이 없습니다.'), max ? '' : 'bad');
        if (max && !W.muted) sfx.tick();
        return;
      }
      const add = Math.max(0, Number(kind) || 0);
      if (!max) {
        setBankMsg(BANK.mode === 'in' ? '손에 든 쩐이 없습니다.' : '통장 잔액이 없습니다.', 'bad');
        return;
      }
      const next = Math.min(max, cur + add);
      setBankAmount(next);
      if (cur + add > max) setBankMsg(`최대 ${fmt(max)}쩐까지만 가능합니다 · 지금 ${fmt(next)}쩐`, 'bad');
      else setBankMsg(`+${fmt(add)} → ${fmt(next)}쩐 · 최대 ${fmt(max)}쩐`, '');
      if (!W.muted) sfx.tick();
    });
    $('#bankGo').onclick = bankTransfer;
    $('#bankAmt').addEventListener('keydown', (e) => { if (e.key === 'Enter') bankTransfer(); });
    $('#maxSeg').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-max]');
      if (!b) return;
      [...$('#maxSeg').children].forEach((x) => x.classList.toggle('on', x === b));
    });
    $('#btnCreate').onclick = () => {
      if (!W.nick) { goNick(true); return; }
      createRoom();
    };
    $$('[data-close]').forEach((b) => { b.onclick = () => closeModal(b.dataset.close); });
    /* 나중에 그려 넣는 모달(남의 통계 · 꾸미기 등)의 닫기 버튼도 같은 방식으로 동작하게 */
    document.addEventListener('click', (e) => {
      const b = e.target.closest('[data-close]');
      if (b && b.dataset.close) closeModal(b.dataset.close);
    });
    $$('.modal').forEach((m) => {
      m.addEventListener('click', (e) => { if (e.target === m) m.hidden = true; });
    });
    $('#rotateHint').onclick = () => { $('#rotateHint').style.display = 'none'; };
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (GZ.on) { if (GZ.done) closeGachaFx(); else revealGacha(true); return; }
        $$('.modal:not([hidden])').forEach((m) => { m.hidden = true; });
      }
    });
    window.addEventListener('resize', () => { if (T) { hudPlaceKey = ''; renderGame(); } if (screen === 'scHome') fitChips($('#homeChips')); placeChatDock(); mountChat(); });
    bindJjogi();
  }

  function $$(sel) { return [...document.querySelectorAll(sel)]; }

  function fillModeCards() {
    const mk = (m) => ({ month: m, type: (m === 1 || m === 3 || m === 8) ? 'gwang' : 'yeol', id: m + 'H', name: m + '열' });
    /* 온라인 · AI · 보스전 · 업적 순서 */
    const sets = [[mk(3), mk(8)], [mk(2), mk(7)], [mk(1), mk(3)], []];
    document.querySelectorAll('.modecard .mc-cards').forEach((el, i) => {
      if (el.classList.contains('acharts')) {
        el.innerHTML = ['🏆', '🥇', '🎖️'].map((e) => `<span>${e}</span>`).join('');
        return;
      }
      el.innerHTML = (sets[i] || []).map((c) => C.miniHTML(c, myCardSkin())).join('');
    });
  }

  function showRules() {
    $('#rulesBody').innerHTML = rulesHTML();
    openModal('modalRules');
  }

  /* ---------------------------------------------------------
     부팅 & 네트워크 연결
     --------------------------------------------------------- */
  function boot() {
    loadSys();
    loadEvents();
    bind();
    fillModeCards();
    Net.init({
      onSys: onSysMessage,
      onStatus: (s) => {
        setNetPill($('#netPill'), s);
        setNetPill($('#gNet'), s);
        if (screen === 'scLobby') setNetPill($('#lobbyNet'), s);
        if (screen === 'scWait') setNetPill($('#waitNet'), s);
        if (s === 'on') {
          Net.setNick(W.nick);
          try { Net.setAdmin(adminActive()); } catch (e) { /* ignore */ }
          Net.publishPresence(true);
          /* 방금 붙었을 때 첫 기록이 소켓 준비 전에 나가 버리지 않게 한 번 더 올린다 */
          if (ACC) publishLb(true);
          /* v2.24.1 — 서버 순위 스냅샷이 다 도착한 뒤 한 번 더 그린다(지워진 계정이 있으면 이때 사라진다) */
          setTimeout(() => { if (screen === 'scHome') { try { renderRankBoard(); } catch (e) { /* ignore */ } } }, 3000);
        }
      },
      onPresence: (list) => {
        presenceCache = list;
        if (screen === 'scHome') { renderOnline(); renderRankBoard(); }
        /* a47 — 다른 사람의 연승이 바뀌면 좌석 불꽃 배지도 바로 갱신 */
        if (T && screen === 'scGame') { try { renderSeats(); } catch (e) { /* ignore */ } }
        handlePresenceForRoom(list);
      },
      onBoard: () => {
        /* 서버 순위에 다시 올라온 계정은 「지워짐」 표시를 푼다 */
        try { ((Net.boardList && Net.boardList()) || []).forEach((r) => { if (r && r.id) lbGoneDel(r.id); }); } catch (e) { /* ignore */ }
        if (screen === 'scHome') renderRankBoard();
        /* 콘솔을 열어 둔 채 지급·차감하면 그 줄의 보유 쩐도 바로 맞춘다 */
        if (adminActive() && $('#admUsers')) { try { renderAdmUsers(); } catch (e) { /* ignore */ } }
        if (T && screen === 'scGame') renderSeats();
        if ($('#modalFriends') && !$('#modalFriends').hidden) renderFriends();
      },
      /* v2.24.1 — 서버에서 순위 기록이 지워졌다: 로컬 지갑으로 되살아나지 않게 기억하고 바로 다시 그린다 */
      onBoardRemoved: (id) => {
        if (id) lbGoneAdd(id);
        if (screen === 'scHome') renderRankBoard();
        if (adminActive() && $('#admUsers')) { try { renderAdmUsers(); } catch (e) { /* ignore */ } }
      },
      onFriend: onFriendMsg,
      onFriendGift: onGemGift,
      onFriendGiftAck: onGemGiftAck,
      onRooms: (list) => {
        allRooms = list;
        if (screen === 'scLobby') renderRoomList();
        if (screen === 'scHome') renderBossCard();
      },
      onRoomEvent,
      onDirect,
      onUp: (info) => {
        /* a212 — 아직 수락되지 않은 친구 요청을 다시 올린다.
           브로커가 바뀌었거나 보관이 지워졌어도 요청이 사라지지 않게(수락된 상대는 그냥 지나간다). */
        try { retryPendingFriendReqs(); } catch (e) { /* ignore */ }
        // 재접속: 방에 있으면 hello — 방장은 최신 방 상태·테이블 스냅샷을 다시 뿌린다
        if ((VIEW.role === 'host' || VIEW.role === 'guest' || isSpec()) && ROOM.id) {
          Net.enterRoom(ROOM.id);
          Net.sendRoom({ t: isSpec() ? 'helloSpec' : 'hello', from: Net.SID });
          if (isHost()) { Net.publishRegistry(registryPayload()); syncRoom(); if (T) sync(); }
        }
        if (info && info.reconnect) toast('다시 연결되었습니다');
      },
      onResume: () => {
        /* 백그라운드에서 돌아옴 — 방 상태를 즉시 다시 맞춘다 */
        if (!ROOM.id) return;
        Net.enterRoom(ROOM.id);
        Net.sendRoom({ t: isSpec() ? 'helloSpec' : 'hello', from: Net.SID });
        if (isHost()) { Net.publishRegistry(registryPayload()); syncRoom(); if (T) sync(); }
        if (screen === 'scGame' && T) renderGame();
      },
    });

    const cur = Store.current();
    if (cur) {
      openAccountWallet(cur);
      /* a47 — 내 현재 연승을 접속 표시에 실어 둔다(좌석 불꽃 배지) */
      try { Net.setStreak(statsOf().streak); } catch (e) { /* ignore */ }
      let just = null;
      try { just = sessionStorage.getItem('seotda.justCreated'); } catch (e) { just = null; }
      if (just) {
        try { sessionStorage.removeItem('seotda.justCreated'); } catch (e) { /* ignore */ }
        setTimeout(() => {
          if (just === 'migrated') toast('계정을 만들었습니다 — 기존 쩐·통장·전적을 그대로 이어받았습니다');
          else toast(ACC.nick + ' 계정을 만들었습니다. 즐기세요!');
        }, 500);
      }
      let justR = null;
      try { justR = sessionStorage.getItem('seotda.justRestored'); } catch (e) { justR = null; }
      if (justR) {
        try { sessionStorage.removeItem('seotda.justRestored'); } catch (e) { /* ignore */ }
        let info = null;
        try { info = JSON.parse(justR); } catch (e) { info = null; }
        setTimeout(() => {
          if (info && info.kind === 'MG1') toast(`${info.nick} 계정을 서바이벌 저장 코드로 확인했습니다 — 즐기세요!`);
          else if (info && info.legacy) toast('예전 저장 코드를 복원했습니다 — 「계정」에서 비밀번호를 새로 정할 수 있어요');
          else if (info) toast(`저장 코드를 불러왔습니다 — ${info.nick} · 손에 든 쩐 ${fmt(info.chips)} · 통장 ${fmt(info.bank)}`);
          else toast('저장 코드를 불러왔습니다');
        }, 500);
      }
      goHome();
      Net.connect();
      /* 오늘의 기준 자산을 처음 한 번 잡고, 기록을 서버에 올린다 */
      dayBase();
      /* v2.14.0 — 접속하면 통장 이자를 먼저 정산한다(여러 날 만에 들어와도 한 번에) */
      try { settleBankInterest(); } catch (e) { /* ignore */ }
      announceAchievements();
      publishLb(true);
      setInterval(() => {
        /* 플레이 시간은 1분마다 지갑에 적고, 홈이면 오늘 기준 자산과 순위도 맞춘다 */
        flushPlay();
        if (screen === 'scHome') { dayBase(); publishLb(true); }
      }, 60000);
    } else {
      goNick();
    }
    requestAnimationFrame(tickLoop);
    setInterval(emberLoop, 270);
    setInterval(() => {
      if (!Net.connected) return;
      if (screen === 'scHome') { presenceCache = Net.presenceList(); renderOnline(); }
      if (screen === 'scLobby') { allRooms = Net.roomList(); renderRoomList(); }
    }, 12000);
    /* 방장·관전자 연결 감시 — 방장이 사라지면 방을 정리하고 로비로 */
    setInterval(watchRoomHost, 3000);
    /* 화면을 잠깐 벗어나거나 앱을 전환해도 방을 없애지 않는다 — 유예 안에 돌아오면 그대로 이어진다.
       정말로 나갈 때는 '나가기' 버튼이 방을 닫는다. */
  }

  /* 참가자·관전자: 방장이 죽었는지 감시 — 끊겨도 유예(30초) 동안은 자리·칩·패가 그대로 살아 있다.
     유예가 지나도 안 돌아오면 살아 있는 참가자 중 첫 번째가 방장을 이어받고,
     그마저 안 되면(혼자 남았거나 모두 끊김) 방을 정리한다. */
  let hostGoneAt = 0;
  function watchRoomHost() {
    if (!ROOM.id || (VIEW.role !== 'guest' && !isSpec()) || !Net.connected) { hostGoneAt = 0; return; }
    const p = Net.presenceOf ? Net.presenceOf(ROOM.hostId) : null;
    const reg = Net.registryOf ? Net.registryOf(ROOM.id) : null;
    const hb = reg ? (reg._hb || reg._ts || 0) : 0;
    const stale = hb > 0 && Date.now() - hb > ROOM_TTL_MS;
    const gone = (p && p.online === false) || stale;
    if (!gone) {
      if (hostGoneAt) { hostGoneAt = 0; toast('방장이 돌아왔습니다'); }
      return;
    }
    if (!hostGoneAt) hostGoneAt = Date.now();
    const away = Date.now() - hostGoneAt;
    if (away < HOST_GONE_MS) return;
    /* 30초 유예가 지났다 — 살아 있는 참가자에게 방장을 넘긴다 */
    if (tryTakeoverHost(reg)) return;
    if (away < HOST_DEAD_MS) {
      if (!watchRoomHost._warned) {
        watchRoomHost._warned = true;
        toast('방장의 연결이 끊겼습니다 — 잠시 기다리는 중입니다', true);
      }
      return;
    }
    hostGoneAt = 0;
    watchRoomHost._warned = false;
    const mode = ROOM.mode || lobbyMode || 2;
    const id = ROOM.id;
    const wasSpec = isSpec();
    if (!wasSpec && VIEW.role === 'guest' && T) {
      const me = T.players.find((q) => q.id === VIEW.myId);
      if (me && !me.folded) { W.chips = Math.max(0, Math.round(me.chips)); saveWallet(); }
    }
    Net.clearRegistry(id);
    Net.leaveRoom();
    resetRoomState();
    openLobby(mode);
    notice('방장이 돌아오지 않아 방이 닫혔습니다.');
  }

  /** 방장 승계 — 남은 참가자 중 입장 순서가 가장 앞선 사람이 방을 이어받는다 */
  function tryTakeoverHost(reg) {
    if (isHost() || !ROOM.id) return false;
    const roster = (reg && Array.isArray(reg.roster) && reg.roster.length)
      ? reg.roster
      : ROOM.players.map((p) => ({ id: p.id, nick: p.nick, chips: p.chips }));
    const online = (id) => {
      if (id === Net.SID) return true;
      const pr = Net.presenceOf(id);
      return !!(pr && pr.online !== false);
    };
    const alive = roster.filter((q) => q && q.id && q.id !== ROOM.hostId && online(q.id));
    if (alive.length < 2) return false;             /* 혼자 남았으면 방을 살릴 이유가 없다 */
    const cand = alive[0];
    if (!cand || cand.id !== VIEW.myId) return false;
    const keep = alive.map((q) => ({
      id: q.id, nick: q.nick || '참가자', chips: Math.max(100, Number(q.chips) || 20000),
      ready: q.id === VIEW.myId, connected: true, cardSkin: normCardSkin(q.cardSkin),
    }));
    ROOM.hostId = VIEW.myId;
    ROOM.host = W.nick;
    ROOM.status = 'waiting';
    ROOM.players = keep;
    ROOM.specs = ROOM.specs.filter((sp) => sp.id !== VIEW.myId && online(sp.id));
    ROOM.queue = ROOM.queue.filter((q) => online(q.id));
    VIEW.role = 'host';
    T = null;
    hostGoneAt = 0;
    watchRoomHost._warned = false;
    const myChips = (keep.find((k) => k.id === VIEW.myId) || {}).chips;
    if (myChips) { W.chips = myChips; updateWallet(W.chips); }
    startRoomHeartbeat();
    syncRoom();
    go('scWait');
    renderWait();
    Net.sendRoom({ t: 'hosted', hostId: Net.SID, host: W.nick, room: roomPayload() });
    Net.sendRoom({ t: 'toWait', reason: 'host-takeover' });
    chatSys('방장이 끊겨 내가 방장을 이어받았습니다', true);
    toast('방장을 이어받았습니다 — 남은 참가자와 계속합니다');
    return true;
  }

  function emberLoop() {
    if (screen !== 'scGame' || !T) return;
    const megaOn = !!(T.mega && T.mega.handNo === T.handNo);
    const lvl = megaOn ? 3 : fireLevel();
    if (lvl < 2) return;
    const felt = $('#felt');
    const potEl = felt && felt.querySelector('.pot');
    if (!felt || !potEl) return;
    const r = potEl.getBoundingClientRect();
    const fr = felt.getBoundingClientRect();
    const cx = r.left + r.width / 2 - fr.left;
    const cy = r.top - fr.top + 6;
    const n = lvl >= 2 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      const e = document.createElement('i');
      e.className = 'ember' + (lvl === 2 ? ' blue' : '') + (lvl >= 3 ? ' rainbow' : '');
      if (lvl >= 3) e.style.filter = 'hue-rotate(' + Math.floor(Math.random() * 360) + 'deg)';
      e.style.left = (cx + (Math.random() * 70 - 35)) + 'px';
      e.style.top = cy + 'px';
      e.style.setProperty('--edx', (Math.random() * 34 - 17).toFixed(0) + 'px');
      felt.appendChild(e);
      setTimeout(() => e.remove(), 1350);
    }
  }

  function handlePresenceForRoom(list) {
    if (!isHost() || !ROOM.id) return;
    const ids = new Set(list.map((p) => p.sid));
    let changed = false;
    for (const p of ROOM.players) {
      if (p.id === VIEW.myId) continue;
      const on = ids.has(p.id);
      if (p.connected !== on) {
        p.connected = on;
        p.lostAt = on ? 0 : Date.now();     /* 끊긴 시각 — 유령 정리 기준 */
        changed = true;
      }
    }
    for (const s of ROOM.specs) {
      const on = ids.has(s.id);
      if (s.connected !== on) {
        s.connected = on;
        s.lostAt = on ? 0 : Date.now();
        changed = true;
      }
    }
    if (changed) {
      broadcastRoom();
      if (T && ROOM.status === 'playing') sync();
      renderWait();
    }
    /* v2.20.1 — 끊긴 사람은 유예가 지나면 좌석에서 내린다 */
    if (pruneGhosts()) return;
  }

  /* =========================================================
     v2.20.1 — 👻 유령 플레이어 정리
     ---------------------------------------------------------
     브라우저를 닫거나 연결이 끊긴 사람이 방 명단에 그대로 남아
     자리만 차지하고 「준비」를 막는 문제를 잡는다.
     방장이 presence 로 확인해 유예(GHOST_GRACE_MS)가 지나면 좌석에서 내린다.
     게임 중이면 그 판은 다이·관전 처리해 판이 멈추지 않게 한 뒤 명단에서 뺀다.
     ========================================================= */
  const GHOST_GRACE_MS = 9000;      /* 연결이 끊긴 참가자를 기다려 주는 시간 */
  const SPEC_GRACE_MS = 20000;      /* 관전자는 조금 더 여유 */
  function pruneGhosts() {
    if (!isHost() || !ROOM.id) return false;
    const now = Date.now();
    let changed = false;
    const gone = ROOM.players.filter((p) => p.id !== ROOM.hostId && p.id !== VIEW.myId
      && p.connected === false && p.lostAt && now - p.lostAt > GHOST_GRACE_MS);
    for (const p of gone) {
      evictPlayer(p.id, 'ghost');
      changed = true;
    }
    const before = ROOM.specs.length;
    ROOM.specs = ROOM.specs.filter((s) => s.id === VIEW.myId || s.connected !== false
      || !s.lostAt || now - s.lostAt < SPEC_GRACE_MS);
    if (ROOM.specs.length !== before) {
      changed = true;
      syncRoom();
      renderWait();
    }
    return changed;
  }

  /** 유령 정리 타이머 — 방장만, 방이 열려 있는 동안 4초마다 */
  let ghostTimer = null;
  function startGhostWatch() {
    stopGhostWatch();
    ghostTimer = setInterval(() => {
      if (!isHost() || !ROOM.id) { stopGhostWatch(); return; }
      try { pruneGhosts(); } catch (e) { /* ignore */ }
    }, 4000);
  }
  function stopGhostWatch() {
    if (ghostTimer) { clearInterval(ghostTimer); ghostTimer = null; }
  }

  /* =========================================================
     a210 — 🎉 이벤트 · 🎁 전체 뿌리기 · 무료 뽑기권
     ---------------------------------------------------------
     · 관리자가 콘솔에서 이벤트를 만든다 — 섯다 미션(판수·승리·연승·땡·광땡·올인) 또는
       이벤트 탭 안에서 바로 노는 미니게임(⏱️ 10초 맞추기 · ✊ 가위바위보 연승 · 🎲 행운 숫자)
     · 이벤트 목록은 sys/events retained 로 모두에게 내려간다(진행도는 각자 지갑에 쌓인다)
     · 시크릿 코드(PICKLESECRET)를 넣은 계정에는 「🤫 시크릿 코드 감사 이벤트」가 보이고,
       이벤트 탭에서 카드를 눌러야 비밀 임티 전용 상자 1회 무료 뽑기권을 받는다
     · 🎁 전체 뿌리기는 sys/broadcast retained — 접속 중인 모두가 즉시, 나중에 온 사람도 1회
     ========================================================= */
  const EVKEY = 'seotda.events';
  const EV_MISSIONS = [
    { k: 'play', name: '판수 플레이', unit: '판', ic: '🎴' },
    { k: 'win', name: '승리', unit: '승', ic: '🏆' },
    { k: 'streak', name: '연승 달성', unit: '연승', ic: '🔥' },
    { k: 'ttaeng', name: '땡 승리', unit: '회', ic: '🃏' },
    { k: 'gwang', name: '광땡 승리', unit: '회', ic: '💡' },
    { k: 'allin', name: '올인 승리', unit: '회', ic: '💥' },
  ];
  const EV_KINDS = [
    { k: 'mission', name: '섯다 미션', ic: '🎯', tone: 'mission' },
    { k: 'timer', name: '10초 정확히 맞추기', ic: '⏱️', tone: 'timer' },
    { k: 'rps', name: '가위바위보 연승', ic: '✊', tone: 'rps' },
    { k: 'lucky', name: '행운 숫자 뽑기', ic: '🎲', tone: 'lucky' },
  ];
  const SECRET_EV_ID = 'secret-free';
  /* v2.23.0 — 🎄 연말 기념 무료 카드스킨 상자권 이벤트 (계정당 1회 · 12/31 까지) */
  const XMAS_EV_ID = 'xmas-free';
  const EV_MAX = 12;
  let EVS = { list: [], at: 0 };
  let GIFT = { last: null };

  function evKindOf(k) { return EV_KINDS.find((x) => x.k === k) || EV_KINDS[0]; }
  function evMissionOf(k) { return EV_MISSIONS.find((x) => x.k === k) || EV_MISSIONS[0]; }

  /** 이벤트 한 건을 안전한 모양으로 — 모르는 값은 기본값으로 */
  function normEvent(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const kind = EV_KINDS.some((x) => x.k === raw.kind) ? raw.kind : 'mission';
    const title = String(raw.title || '').trim().slice(0, 40);
    if (!title) return null;
    const mission = EV_MISSIONS.some((x) => x.k === raw.mission) ? raw.mission : 'play';
    const rw = raw.reward && typeof raw.reward === 'object' ? raw.reward : {};
    const kindOk = ['bd', 'fr', 'ti', 'nt', 'av', 'cs', 'em'].indexOf(String(rw.cosKind || '')) >= 0;
    const cosId = kindOk ? String(rw.cosId || '').slice(0, 16) : '';
    return {
      id: String(raw.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || ('e' + Date.now().toString(36)),
      on: raw.on !== false,
      kind,
      mission,
      title,
      desc: String(raw.desc || '').slice(0, 80),
      goal: clamp(Math.round(Number(raw.goal) || 1), 1, 999),
      target: clamp(Math.round((Number(raw.target) || 10) * 100) / 100, 1, 60),
      tol: clamp(Math.round((Number(raw.tol) || 0.25) * 100) / 100, 0.05, 5),
      tries: clamp(Math.round(Number(raw.tries) || 0), 0, 50),
      reward: {
        chips: clamp(Math.round(Number(rw.chips) || 0), 0, 1000000000),
        gems: clamp(Math.round(Number(rw.gems) || 0), 0, 100000),
        cosKind: cosId ? String(rw.cosKind) : '',
        cosId,
        ticket: Math.max(0, Math.min(5, Math.round(Number(rw.ticket) || 0))),
      },
      from: Math.max(0, Math.round(Number(raw.from) || 0)),
      to: Math.max(0, Math.round(Number(raw.to) || 0)),
      at: Math.max(0, Math.round(Number(raw.at) || 0)),
      by: String(raw.by || '').slice(0, 10),
    };
  }
  function normEventsPayload(raw) {
    const list = raw && Array.isArray(raw.list) ? raw.list : [];
    return {
      list: list.map(normEvent).filter(Boolean).slice(0, EV_MAX),
      at: Math.max(0, Math.round(Number(raw && raw.at) || 0)),
    };
  }
  function loadEvents() {
    try { EVS = normEventsPayload(JSON.parse(localStorage.getItem(EVKEY) || 'null')); }
    catch (e) { EVS = { list: [], at: 0 }; }
  }
  function saveEvents() { try { localStorage.setItem(EVKEY, JSON.stringify(EVS)); } catch (e) { /* ignore */ } }
  /** 다른 기기·다른 유저에게도 같은 이벤트가 내려가게 retained 로 발행 */
  function publishEvents(list) {
    EVS = normEventsPayload({ list, at: Date.now() });
    saveEvents();
    const ok = Net.publishSysEvents({ list: EVS.list });
    if (!ok) toast('이벤트를 서버로 보내지 못했습니다 — 실시간 연결을 확인해 주세요', true);
    renderAdmEvent();
    renderEventBadge();
    if ($('#modalEvent') && !$('#modalEvent').hidden) renderEvent();
    return ok;
  }
  function applyEvents(data) {
    if (!data || typeof data !== 'object') return;
    const at = Math.max(0, Math.round(Number(data.at) || 0));
    /* 이미 더 새로운 목록을 받았으면 늦게 도착한 옛 소식은 버린다 */
    if (at && EVS.at && at < EVS.at) return;
    EVS = normEventsPayload(data);
    saveEvents();
    renderEventBadge();
    if ($('#modalEvent') && !$('#modalEvent').hidden) renderEvent();
    if (adminActive()) renderAdmEvent();
  }

  /* ---- 이벤트 상태 ---- */
  function evNow() { return Date.now(); }
  function evLive(ev) {
    if (!ev || !ev.on) return false;
    const now = evNow();
    if (ev.from && now < ev.from) return false;
    if (ev.to && now > ev.to) return false;
    return true;
  }
  function evProgOf(id) {
    if (!W.evProg || typeof W.evProg !== 'object') W.evProg = {};
    if (!W.evProg[id] || typeof W.evProg[id] !== 'object') W.evProg[id] = { n: 0, claimed: 0, played: 0, at: 0 };
    return W.evProg[id];
  }
  /** 목표 달성인가 — 미션·연승형은 n >= goal, 한 번 성공형(⏱·🎲)은 n >= 1 */
  function evReached(ev) {
    if (!ev) return false;
    const n = Math.max(0, Math.round(Number(evProgOf(ev.id).n) || 0));
    if (ev.kind === 'timer' || ev.kind === 'lucky') return n >= 1;
    return n >= ev.goal;
  }
  function evClaimed(ev) { return !!evProgOf(ev.id).claimed; }
  function evClaimable(ev) { return evLive(ev) && evReached(ev) && !evClaimed(ev); }
  function evTriesToday(ev) {
    const t = (W.evTries || {})[ev.id];
    const today = dayKeyKST();
    if (!t || t.d !== today) return 0;
    return Math.max(0, Math.round(Number(t.n) || 0));
  }
  function evTriesLeft(ev) {
    if (!ev || !ev.tries) return Infinity;
    return Math.max(0, ev.tries - evTriesToday(ev));
  }
  function evCountTry(ev) {
    if (!W.evTries || typeof W.evTries !== 'object') W.evTries = {};
    const today = dayKeyKST();
    const cur = evTriesToday(ev);
    W.evTries[ev.id] = { d: today, n: cur + 1 };
    saveWallet();
  }
  function evRewardBits(rw) {
    const out = [];
    if (!rw) return out;
    if (rw.chips > 0) out.push(`${fmt(rw.chips)}쩐`);
    if (rw.gems > 0) out.push(`💎${fmt(rw.gems)}`);
    if (rw.cosKind && rw.cosId) {
      const it = cosItemOf(rw.cosKind, rw.cosId);
      if (it) out.push(`${COS_KIND_LABEL[rw.cosKind] || '꾸미기'} ‘${it.name || it.text || it.id}’`);
    }
    if (rw.ticket > 0) out.push(`🤫 비밀 임티 상자 무료권 ${rw.ticket}장`);
    return out;
  }

  /** 이벤트 목록에 보이는 카드 — 시크릿 코드 감사 이벤트와 🎄 연말 이벤트가 맨 앞 */
  function evCards() {
    const out = [];
    if (secretUnlockedCount() > 0) out.push({ builtin: 'secret', id: SECRET_EV_ID });
    /* v2.23.0 — 연말 카드스킨 상자권 — 이벤트 기간(12/31 23:59 KST)까지만 보인다 */
    if (!xmasOver()) out.push({ builtin: 'xmas', id: XMAS_EV_ID });
    EVS.list.filter(evLive).forEach((ev) => out.push(ev));
    return out;
  }
  function evHasClaim() {
    if (secretUnlockedCount() > 0 && !W.secretBoxFreeUsed) return true;
    if (!xmasOver() && !W.xmasBoxFreeUsed) return true;
    return EVS.list.some(evClaimable);
  }
  function renderEventBadge() {
    const dot = $('#evDot');
    const btn = $('#btnEvent');
    /* v2.14.0 — 신용불량·연체면 이벤트 잠금 표시(받을 보상 점도 감춘다) */
    let lock = '';
    try { lock = eventLockReason(); } catch (e) { lock = ''; }
    const on = !lock && evHasClaim();
    if (dot) dot.hidden = !on;
    if (btn) {
      btn.classList.toggle('has-claim', on);
      btn.classList.toggle('locked', !!lock);
      btn.title = lock || '🎉 진행 중인 이벤트';
    }
  }

  /* ---- 섯다 미션 진행 — 한 판이 끝날 때마다 ---- */
  function evOnHand(info) {
    if (!info) return;
    const list = EVS.list.filter(evLive);
    if (!list.length) return;
    let changed = false;
    const inc = (ev, amount, replace) => {
      const p = evProgOf(ev.id);
      const next = replace != null ? Math.max(0, Math.round(replace)) : p.n + Math.max(0, Math.round(amount));
      if (next !== p.n) { p.n = next; p.at = Date.now(); changed = true; }
    };
    list.forEach((ev) => {
      if (ev.kind !== 'mission') return;
      if (ev.mission === 'play') inc(ev, 1);
      else if (ev.mission === 'win') { if (info.won) inc(ev, 1); }
      else if (ev.mission === 'streak') inc(ev, 0, Math.max(evProgOf(ev.id).n, Number(info.streak) || 0));
      else if (ev.mission === 'ttaeng') { if (info.ttaeng) inc(ev, 1); }
      else if (ev.mission === 'gwang') { if (info.gwang) inc(ev, 1); }
      else if (ev.mission === 'allin') { if (info.allin) inc(ev, 1); }
    });
    if (changed) {
      saveWallet();
      renderEventBadge();
      if ($('#modalEvent') && !$('#modalEvent').hidden) renderEvent();
    }
  }

  /** 이벤트 보상 수령 */
  function evClaim(id) {
    if (eventLockedNow()) return { err: eventLockReason(), locked: true };
    if (id === SECRET_EV_ID) return evSecretClaim();
    if (id === XMAS_EV_ID) return evXmasClaim();
    const ev = EVS.list.find((x) => x.id === id);
    if (!ev) return { err: '없는 이벤트입니다' };
    if (!evLive(ev)) return { err: '지금은 진행 중인 이벤트가 아닙니다' };
    if (!evReached(ev)) return { err: '아직 목표를 채우지 못했습니다' };
    if (evClaimed(ev)) return { err: '이미 보상을 받았습니다' };
    const p = evProgOf(ev.id);
    p.claimed = 1; p.at = Date.now();
    const got = applyEventReward(ev.reward);
    saveWallet();
    renderHome();
    renderGemBits();
    renderEventBadge();
    if ($('#modalEvent') && !$('#modalEvent').hidden) renderEvent();
    if ($('#modalCos') && !$('#modalCos').hidden) renderCos();
    toast(`🎉 이벤트 보상 수령 — ${ev.title}${got.length ? ' · ' + got.join(' · ') : ''}`);
    if (!W.muted) { try { sfx.win(); } catch (e) { /* ignore */ } }
    return { ok: true, id: ev.id, reward: got };
  }
  /** 보상 지급 — 쩐은 payRewardChips(오늘 손익·배율 보정), 보석은 payGems */
  function applyEventReward(rw) {
    const got = [];
    if (!rw) return got;
    if (rw.chips > 0) { const n = payRewardChips(rw.chips); if (n) got.push(`+${fmt(n)}쩐`); }
    if (rw.gems > 0) { const n = payGems(rw.gems); if (n) got.push(`+💎${fmt(n)}`); }
    if (rw.cosKind && rw.cosId) { const r = grantCosItem(rw.cosKind, rw.cosId); if (r.ok) got.push(`‘${r.name}’`); }
    if (rw.ticket > 0) { addTicket('secretbox', rw.ticket); got.push(`🎁 비밀 임티 상자 무료권 ${rw.ticket}장`); }
    return got;
  }

  /* ---- 🤫 시크릿 코드 감사 이벤트 — 코드를 넣은 계정만 보인다 ---- */
  function evSecretClaim() {
    if (eventLockedNow()) return { err: eventLockReason(), locked: true };
    if (secretUnlockedCount() <= 0) return { err: '지금은 진행 중인 이벤트가 없습니다' };
    if (W.secretBoxFreeUsed) return { err: '이미 무료 뽑기권을 받았습니다' };
    W.secretBoxFreeUsed = true;
    addTicket('secretbox', 1);
    saveWallet();
    renderHome();
    renderEventBadge();
    if ($('#modalEvent') && !$('#modalEvent').hidden) renderEvent();
    if ($('#modalGacha') && !$('#modalGacha').hidden) renderGacha();
    toast('🤫 비밀 임티 전용 상자 1회 무료 뽑기권을 받았습니다 — 🛒 상점 › 🎁 상자에서 무료로 열어 보세요');
    if (!W.muted) { try { sfx.win(); } catch (e) { /* ignore */ } }
    return { ok: true, ticket: ticketCount('secretbox'), secretBoxFreeUsed: true };
  }

  /* ---- ⏱️ 10초 정확히 맞추기 ---- */
  const EVT = { id: '', on: false, t0: 0, raf: 0, hide: false, last: null };
  /* v2.14.0 — 이벤트 화면의 잠금 안내(신용불량·연체). renderEvent 가 채운다 */
  let EV_UI_LOCK = '';
  function evTimerReset() {
    if (EVT.raf) { try { cancelAnimationFrame(EVT.raf); } catch (e) { /* ignore */ } }
    EVT.id = ''; EVT.on = false; EVT.t0 = 0; EVT.raf = 0; EVT.hide = false; EVT.last = null;
  }
  function evTimerStart(ev) {
    if (!ev) return { err: '없는 이벤트입니다' };
    if (eventLockedNow()) return { err: eventLockReason(), locked: true };
    if (!evLive(ev)) return { err: '지금은 진행 중인 이벤트가 아닙니다' };
    if (evReached(ev)) return { err: '이미 성공했습니다 — 보상을 받아 주세요' };
    if (evTriesLeft(ev) <= 0) return { err: `오늘 도전 횟수를 다 썼습니다 — 내일 다시 도전할 수 있습니다` };
    evCountTry(ev);
    evTimerReset();
    EVT.id = ev.id;
    EVT.on = true;
    EVT.t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    const tick = () => {
      if (!EVT.on) return;
      const el = $('#evClock');
      const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      const el2 = (now - EVT.t0) / 1000;
      if (el2 >= 3) EVT.hide = true;           /* 3초가 지나면 숫자를 가린다 — 감으로 맞춰야 한다 */
      if (el) {
        if (EVT.hide) { el.classList.add('hidden'); el.innerHTML = '??.<small>??</small>'; }
        else { el.classList.remove('hidden'); el.innerHTML = `${el2.toFixed(2)}<small>초</small>`; }
      }
      if (el2 > 30) { evTimerStop(ev); return; }
      EVT.raf = requestAnimationFrame(tick);
    };
    EVT.raf = requestAnimationFrame(tick);
    renderEvent();
    return { ok: true, target: ev.target, tol: ev.tol, triesLeft: evTriesLeft(ev) };
  }
  function evTimerStop(ev) {
    const e = ev || EVS.list.find((x) => x.id === EVT.id);
    if (!e || !EVT.on) return { err: '진행 중인 도전이 없습니다' };
    const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    const took = Math.max(0, (now - EVT.t0) / 1000);
    if (EVT.raf) { try { cancelAnimationFrame(EVT.raf); } catch (err) { /* ignore */ } }
    EVT.on = false; EVT.raf = 0; EVT.hide = false;
    const diff = Math.abs(took - e.target);
    const ok = diff <= e.tol + 1e-9;
    EVT.last = { took: Math.round(took * 1000) / 1000, diff: Math.round(diff * 1000) / 1000, ok };
    if (ok) {
      const p = evProgOf(e.id);
      p.n = 1; p.at = Date.now();
      saveWallet();
      if (!W.muted) { try { sfx.win(); } catch (err) { /* ignore */ } }
    } else if (!W.muted) { try { sfx.tick(); } catch (err) { /* ignore */ } }
    renderEventBadge();
    renderEvent();
    return { ok, took: EVT.last.took, target: e.target, tol: e.tol, diff: EVT.last.diff };
  }

  /* ---- ✊ 가위바위보 연승 ---- */
  const RPS = ['✊', '✌️', '✋'];
  function evRpsPlay(ev, pick) {
    if (!ev) return { err: '없는 이벤트입니다' };
    if (eventLockedNow()) return { err: eventLockReason(), locked: true };
    if (!evLive(ev)) return { err: '지금은 진행 중인 이벤트가 아닙니다' };
    if (evReached(ev)) return { err: '이미 성공했습니다 — 보상을 받아 주세요' };
    if (evTriesLeft(ev) <= 0) return { err: '오늘 도전 횟수를 다 썼습니다 — 내일 다시 도전할 수 있습니다' };
    evCountTry(ev);
    const me = clamp(Math.round(Number(pick) || 0), 0, 2);
    const foe = Math.floor(Math.random() * 3);
    const win = (me - foe + 3) % 3 === 1;      /* ✊>✌️>✋>✊ */
    const draw = me === foe;
    const p = evProgOf(ev.id);
    p.played = (p.played || 0) + 1;
    if (win) p.n = Math.max(0, Math.round(p.n || 0)) + 1;
    else if (!draw) p.n = 0;                    /* 비기면 유지, 지면 연승 끊김 */
    p.at = Date.now();
    saveWallet();
    if (win && !W.muted) { try { sfx.ding(); } catch (e) { /* ignore */ } }
    renderEventBadge();
    renderEvent();
    return { ok: true, me: RPS[me], foe: RPS[foe], win, draw, streak: p.n, goal: ev.goal, done: evReached(ev) };
  }

  /* ---- 🎲 행운 숫자 뽑기 ---- */
  function evLuckyPlay(ev, pick) {
    if (!ev) return { err: '없는 이벤트입니다' };
    if (eventLockedNow()) return { err: eventLockReason(), locked: true };
    if (!evLive(ev)) return { err: '지금은 진행 중인 이벤트가 아닙니다' };
    if (evReached(ev)) return { err: '이미 성공했습니다 — 보상을 받아 주세요' };
    if (evTriesLeft(ev) <= 0) return { err: '오늘 도전 횟수를 다 썼습니다 — 내일 다시 도전할 수 있습니다' };
    evCountTry(ev);
    const me = clamp(Math.round(Number(pick) || 0), 1, 10);
    const roll = 1 + Math.floor(Math.random() * 10);
    const hit = me === roll;
    const p = evProgOf(ev.id);
    p.played = (p.played || 0) + 1;
    if (hit) p.n = 1;
    p.at = Date.now();
    saveWallet();
    if (hit && !W.muted) { try { sfx.win(); } catch (e) { /* ignore */ } }
    renderEventBadge();
    renderEvent();
    return { ok: true, pick: me, roll, hit, done: evReached(ev) };
  }

  /* ---- 이벤트 화면 ---- */
  function evDday(ev) {
    if (!ev || !ev.to) return '';
    const left = ev.to - Date.now();
    if (left <= 0) return '종료';
    const d = Math.ceil(left / 86400000);
    return d >= 1 ? `D-${d}` : '오늘 종료';
  }
  function evMissionLine(ev) {
    if (ev.kind === 'mission') {
      const m = evMissionOf(ev.mission);
      return `${m.ic} ${m.name} ${fmt(ev.goal)}${m.unit} 달성`;
    }
    if (ev.kind === 'timer') return `⏱️ ${ev.target.toFixed(2)}초에 정확히 멈추기 · ±${ev.tol.toFixed(2)}초`;
    if (ev.kind === 'rps') return `✊ ${fmt(ev.goal)}연승 하기 · 지면 연승이 끊깁니다`;
    if (ev.kind === 'lucky') return `🎲 1~10 중 한 숫자를 골라 맞히기`;
    return '';
  }
  function evCardHTML(ev) {
    if (ev && ev.builtin === 'secret') return evSecretCardHTML();
    if (ev && ev.builtin === 'xmas') return evXmasCardHTML();
    const lock = EV_UI_LOCK;
    const k = evKindOf(ev.kind);
    const p = evProgOf(ev.id);
    const done = evReached(ev);
    const claimed = evClaimed(ev);
    const cls = `ev-card ${k.tone}${done && !claimed ? ' done' : ''}${claimed ? ' claimed' : ''}`;
    const rw = evRewardBits(ev.reward);
    const goal = ev.goal;
    const cur = Math.min(goal, Math.max(0, Math.round(Number(p.n) || 0)));
    const pct = ev.kind === 'timer' || ev.kind === 'lucky' ? (done ? 100 : 0) : Math.round((cur / goal) * 100);
    const dday = evDday(ev);
    let inner = '';
    if (ev.kind === 'timer') {
      const running = EVT.on && EVT.id === ev.id;
      inner = `<div class="ev-stage">
        <div class="ev-clock${running && EVT.hide ? ' hidden' : ''}" id="evClock">${running ? (EVT.hide ? '??.<small>??</small>' : '0.00<small>초</small>') : ev.target.toFixed(2) + '<small>초</small>'}</div>
        <span class="ev-sub">${running ? '숫자가 가려졌습니다 — 감으로 멈춰 보세요!' : `시작하고 ${ev.target.toFixed(2)}초에 정확히 멈추면 성공 · 오차 ±${ev.tol.toFixed(2)}초`}</span>
        <div class="ev-foot">
          ${running
            ? '<button class="ev-btn" type="button" data-evstop="1">⏹ 지금 멈추기</button>'
            : `<button class="ev-btn" type="button" data-evstart="${ev.id}" ${done || lock ? 'disabled' : ''}>▶ 도전 시작</button>`}
        </div></div>`;
    } else if (ev.kind === 'rps') {
      inner = `<div class="ev-rps">
        ${RPS.map((s, i) => `<button type="button" data-evrps="${ev.id}" data-pick="${i}" ${lock ? 'disabled' : ''}>${s}<small>${['바위', '보', '가위'][i]}</small></button>`).join('')}
      </div>`;
    } else if (ev.kind === 'lucky') {
      inner = `<div class="ev-pick">${Array.from({ length: 10 }, (_, i) => i + 1).map((n) => `<button type="button" data-evlucky="${ev.id}" data-num="${n}" ${lock ? 'disabled' : ''}>${n}</button>`).join('')}</div>`;
    }
    const triesLeft = evTriesLeft(ev);
    return `<section class="${cls}" data-evcard="${ev.id}">
      <div class="ev-head">
        <span class="ev-ic">${k.ic}</span>
        <span class="ev-tt"><b>${escapeHTML(ev.title)}</b><i>${escapeHTML(evMissionLine(ev))}</i></span>
        ${claimed ? '<span class="ev-tag gray">수령 완료</span>' : done ? '<span class="ev-tag">보상 준비!</span>' : (dday ? `<span class="ev-tag gray">${dday}</span>` : '')}
        ${lock ? '<span class="ev-tag lock">🔒 잠김</span>' : ''}
      </div>
      ${ev.desc ? `<p class="ev-body">${escapeHTML(ev.desc)}</p>` : ''}
      ${ev.kind === 'mission' || ev.kind === 'rps' ? `<div class="ev-prog"><div class="ev-bar"><i style="width:${clamp(pct, 0, 100)}%"></i></div><b>${fmt(cur)} / ${fmt(goal)}</b></div>` : ''}
      ${rw.length ? `<div class="ev-reward">${rw.map((t) => `<span>${escapeHTML(t)}</span>`).join('')}</div>` : ''}
      ${inner}
      <div class="ev-foot">
        ${done && !claimed
          ? `<button class="ev-btn" type="button" data-evclaim="${ev.id}" ${lock ? 'disabled' : ''}>🎁 보상 받기</button>`
          : claimed ? '<span class="ev-hint">보상을 받았습니다 · 다음 이벤트를 기다려 주세요</span>' : ''}
        ${!claimed && !done && ev.kind !== 'mission' ? `<span class="ev-hint">${ev.tries ? `오늘 남은 도전 ${triesLeft === Infinity ? '∞' : fmt(triesLeft)}회` : '도전 횟수 제한 없음'}</span>` : ''}
        ${!claimed && !done && ev.kind === 'mission' ? '<span class="ev-hint">게임을 하면 진행도가 저절로 쌓입니다</span>' : ''}
      </div>
    </section>`;
  }
  function evSecretCardHTML() {
    const claimed = !!W.secretBoxFreeUsed;
    const tickets = ticketCount('secretbox');
    return `<section class="ev-card secret${claimed ? ' claimed' : ' done'}" data-evcard="${SECRET_EV_ID}">
      <div class="ev-head">
        <span class="ev-ic">🤫</span>
        <span class="ev-tt"><b>🤫 시크릿 코드 감사 이벤트</b><i>비밀 임티 전용 상자 1회 무료 뽑기권</i></span>
        ${claimed ? '<span class="ev-tag gray">수령 완료</span>' : '<span class="ev-tag">받을 수 있어요</span>'}
      </div>
      <p class="ev-body">시크릿 코드를 넣어 <b>🔒 비밀 임티</b>를 연 계정에게 드리는 감사 선물입니다.<br>
        아래 버튼을 누르면 <b>🤫 비밀 임티 전용 상자 1회 무료 뽑기권</b>을 받습니다. 상자 값(3,000만 쩐) 없이 바로 1회 열 수 있습니다.</p>
      <div class="ev-reward"><span>🤫 비밀 임티 1종 확정</span><span>3,000만 쩐 없이 무료</span></div>
      <div class="ev-foot">
        ${claimed
          ? `<button class="ev-btn" type="button" data-evsecret="go">🎁 상점 › 상자에서 열기${tickets ? ` (보유 ${tickets}장)` : ''}</button><span class="ev-hint">무료권은 한 번만 드립니다</span>`
          : `<button class="ev-btn" type="button" data-evsecret="claim" ${EV_UI_LOCK ? 'disabled' : ''}>🎁 무료 뽑기권 받기</button><span class="ev-hint">${EV_UI_LOCK ? '🔒 지금은 이벤트를 이용할 수 없습니다' : '이 카드를 눌러야 지급됩니다'}</span>`}
      </div>
    </section>`;
  }
  /** v2.23.0 — 🎄 연말 카드스킨 상자권 이벤트 카드 — 계정당 1장, 12월 31일까지 */
  function evXmasCardHTML() {
    const claimed = !!W.xmasBoxFreeUsed;
    const tickets = ticketCount('xmasbox');
    const ownedN = xmasSkins().filter((it) => cosOwned(it.id)).length;
    return `<section class="ev-card xmas${claimed ? ' claimed' : ' done'}" data-evcard="${XMAS_EV_ID}">
      <div class="ev-head">
        <span class="ev-ic">🎄</span>
        <span class="ev-tt"><b>🎄 연말 카드스킨 상자권</b><i>연말 한정 카드 스킨 10종 중 1종 · 계정당 1장</i></span>
        ${claimed ? '<span class="ev-tag gray">수령 완료</span>' : '<span class="ev-tag">받을 수 있어요</span>'}
        <span class="ev-tag gray">~12/31</span>
      </div>
      <p class="ev-body">한 해의 끝을 담은 <b>🎄 연말 한정 카드 스킨 10종</b>을 모으는 이벤트입니다.<br>
        아래 버튼을 누르면 <b>🎄 연말 카드스킨 상자권 1장</b>을 받습니다 — 🛒 상점 › 🎁 상자에서 이 상자권으로 <b>연말 카드스킨 상자 1회</b>를 무료로 열 수 있고, 나온 스킨은 바로 내 카드에 장착됩니다.</p>
      <div class="ev-reward"><span>🎟️ 상자권 1장 · 계정당 1회</span><span>🃏 연말 스킨 1종 확정</span><span>📅 ${XMAS_END_TEXT}까지</span></div>
      <div class="ev-xmas-odds"><b>등급 순 확률</b>
        <i class="rar-common">⚪ 일반 3종 합 55% (각 18.33%)</i>
        <i class="rar-advanced">🟢 고급 3종 합 30% (각 10%)</i>
        <i class="rar-rare">🟣 희귀 2종 합 12% (각 6%)</i>
        <i class="rar-legend">🟡 전설 2종 합 3% (각 1.5%)</i>
      </div>
      <div class="ev-foot">
        ${claimed
          ? `<button class="ev-btn" type="button" data-evxmas="go">🎄 상자 뽑기에서 열기${tickets ? ` (상자권 ${tickets}장 보유)` : ''}</button><span class="ev-hint">상자권은 한 번만 드립니다 · 보유 ${ownedN}/10종</span>`
          : `<button class="ev-btn" type="button" data-evxmas="claim" ${EV_UI_LOCK ? 'disabled' : ''}>🎟️ 연말 카드스킨 상자권 받기</button><span class="ev-hint">${EV_UI_LOCK ? '🔒 지금은 이벤트를 이용할 수 없습니다' : `${XMAS_END_TEXT}까지 받을 수 있습니다`}</span>`}
      </div>
    </section>`;
  }
  /** 🎄 연말 카드스킨 상자권 수령 — 계정당 1회, 기한이 지나면 받을 수 없다 */
  function evXmasClaim() {
    if (eventLockedNow()) return { err: eventLockReason(), locked: true };
    if (xmasOver()) return { err: `🎄 연말 이벤트가 끝났습니다 — ${XMAS_END_TEXT}까지만 받을 수 있습니다` };
    if (W.xmasBoxFreeUsed) return { err: '이미 연말 카드스킨 상자권을 받았습니다' };
    W.xmasBoxFreeUsed = true;
    addTicket('xmasbox', 1);
    saveWallet();
    renderHome();
    renderGemBits();
    renderEventBadge();
    if ($('#modalEvent') && !$('#modalEvent').hidden) renderEvent();
    if ($('#modalGacha') && !$('#modalGacha').hidden) renderGacha();
    toast('🎄 연말 카드스킨 상자권 1장을 받았습니다 — 🛒 상점 › 🎁 상자에서 「🎟️ 무료 상자권으로 열기」를 누르면 1회 무료로 열립니다');
    if (!W.muted) { try { sfx.win(); } catch (e) { /* ignore */ } }
    return { ok: true, ticket: ticketCount('xmasbox'), xmasBoxFreeUsed: true };
  }
  /** 이벤트 탭 안내(튜토리얼) — 처음 연 사람에게 무엇을 하는 곳인지 알려 준다 */
  function evTutorialHTML() {
    return `<p class="ev-lead">🎉 <b>이벤트</b>는 운영자가 여는 미션·미니게임입니다.<br>
      · <b>섯다 미션</b>은 게임을 하면 진행도가 저절로 쌓이고, 목표를 채우면 <b>보상 받기</b>를 누르면 됩니다.<br>
      · <b>미니게임</b>(⏱️ 10초 맞추기 · ✊ 가위바위보 연승 · 🎲 행운 숫자)은 이 화면에서 바로 도전합니다.<br>
      · 보상은 <b>쩐 · 💎 보석 · 꾸미기 아이템</b> 중 운영자가 정한 것입니다.</p>`;
  }
  function renderEvent() {
    const body = $('#eventBody');
    if (!body) return;
    EV_UI_LOCK = eventLockReason();
    const cards = evCards();
    const sub = $('#evSub');
    if (sub) sub.textContent = cards.length ? `진행 중 ${cards.length}개` : '진행 중인 이벤트 없음';
    const giftLine = GIFT.last && GIFT.last.title && !adminActive()
      ? `<p class="ev-lead">🎁 최근 전체 지급 — <b>${escapeHTML(String(GIFT.last.title).slice(0, 40))}</b>${GIFT.last.at ? ' · ' + new Date(GIFT.last.at).toLocaleTimeString('ko-KR') : ''}</p>`
      : '';
    const list = cards.length
      ? `<div class="ev-list">${cards.map(evCardHTML).join('')}</div>`
      : `<div class="ev-empty"><b>진행 중인 이벤트가 없습니다.</b>새 이벤트가 열리면 이 화면에 카드가 뜨고, 받을 보상이 있으면 🎉 버튼에 빨간 점이 붙습니다.</div>`;
    body.innerHTML = `${evTutorialHTML()}${EV_UI_LOCK ? `<p class="ev-locknote">🔒 ${escapeHTML(EV_UI_LOCK)}</p>` : ''}${giftLine}${list}
      <div class="rowbtns">
        <button class="btn ghost" id="evToShop" type="button">🛒 상점</button>
        <button class="btn primary" data-close="modalEvent" type="button">닫기</button>
      </div>`;
    const toShop = $('#evToShop');
    if (toShop) toShop.onclick = () => { closeModal('modalEvent'); openShop(); setTimeout(() => setShopTab('gacha'), 60); };
    body.querySelectorAll('[data-evclaim]').forEach((b) => {
      b.onclick = () => { const r = evClaim(b.dataset.evclaim); if (r.err) toast(r.err, true); };
    });
    body.querySelectorAll('[data-evstart]').forEach((b) => {
      b.onclick = () => {
        const ev = EVS.list.find((x) => x.id === b.dataset.evstart);
        const r = evTimerStart(ev);
        if (r.err) toast(r.err, true);
      };
    });
    body.querySelectorAll('[data-evstop]').forEach((b) => {
      b.onclick = () => {
        const ev = EVS.list.find((x) => x.id === EVT.id) || EVS.list.find((x) => x.kind === 'timer');
        const r = evTimerStop(ev);
        if (r.err) { toast(r.err, true); return; }
        if (r.ok) toast(`⏱️ 성공! ${r.took.toFixed(2)}초 (목표 ${r.target.toFixed(2)}초 · 오차 ${r.diff.toFixed(2)}초)`);
        else toast(`⏱️ ${r.took.toFixed(2)}초 — 목표에서 ${r.diff.toFixed(2)}초 벗어났습니다`, true);
      };
    });
    body.querySelectorAll('[data-evrps]').forEach((b) => {
      b.onclick = () => {
        const ev = EVS.list.find((x) => x.id === b.dataset.evrps);
        const r = evRpsPlay(ev, Number(b.dataset.pick));
        if (r.err) { toast(r.err, true); return; }
        toast(r.draw ? `✊ 비겼습니다 (${r.me} vs ${r.foe}) — 연승은 그대로` : r.win ? `✊ 이겼습니다! (${r.me} vs ${r.foe}) · ${r.streak}연승` : `✊ 졌습니다 (${r.me} vs ${r.foe}) — 연승이 끊겼습니다`, !r.win && !r.draw);
      };
    });
    body.querySelectorAll('[data-evlucky]').forEach((b) => {
      b.onclick = () => {
        const ev = EVS.list.find((x) => x.id === b.dataset.evlucky);
        const r = evLuckyPlay(ev, Number(b.dataset.num));
        if (r.err) { toast(r.err, true); return; }
        toast(r.hit ? `🎲 ${r.roll}! 정답입니다 — 보상을 받아 가세요` : `🎲 나온 숫자는 ${r.roll} — 아쉽습니다`, !r.hit);
      };
    });
    body.querySelectorAll('[data-evsecret]').forEach((b) => {
      b.onclick = () => {
        if (b.dataset.evsecret === 'go') { closeModal('modalEvent'); openShop(); setTimeout(() => setShopTab('gacha'), 60); return; }
        const r = evSecretClaim();
        if (r.err) { toast(r.err, true); return; }
        closeModal('modalEvent');
        openShop();
        setTimeout(() => setShopTab('gacha'), 60);
      };
    });
    /* v2.23.0 — 🎄 연말 카드스킨 상자권 — 받고 바로 상자 화면으로 */
    body.querySelectorAll('[data-evxmas]').forEach((b) => {
      b.onclick = () => {
        if (b.dataset.evxmas === 'go') { closeModal('modalEvent'); openGacha(); return; }
        const r = evXmasClaim();
        if (r.err) { toast(r.err, true); return; }
        closeModal('modalEvent');
        openGacha();
      };
    });
    /* ⏱ 진행 중이면 숫자를 계속 갱신한다 */
    if (EVT.on) {
      const el = $('#evClock');
      if (el) {
        const t = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
        const sec = Math.max(0, (t - EVT.t0) / 1000);
        el.classList.toggle('hidden', sec >= 3);
        el.innerHTML = sec >= 3 ? '??.<small>??</small>' : `${sec.toFixed(2)}<small>초</small>`;
      }
    }
  }
  function openEvent() {
    renderEvent();
    openModal('modalEvent');
    if (!W.muted) { try { sfx.tick(); } catch (e) { /* ignore */ } }
  }

  /* ---- 🎁 전체 뿌리기 — retained 로 모두에게 1회씩 ---- */
  function applyGift(b) {
    if (!b || !b.broadcastId) return;
    GIFT.last = b;
    /* 운영자 계정은 대상이 아니다 */
    if (adminActive()) { if ($('#modalEvent') && !$('#modalEvent').hidden) renderEvent(); return; }
    const id = String(b.broadcastId).slice(0, 40);
    if (!Array.isArray(W.claimedBroadcasts)) W.claimedBroadcasts = [];
    if (W.claimedBroadcasts.indexOf(id) >= 0) return;          /* 이미 받은 뿌리기 — 두 번 주지 않는다 */
    W.claimedBroadcasts.push(id);
    if (W.claimedBroadcasts.length > 60) W.claimedBroadcasts = W.claimedBroadcasts.slice(-60);
    const got = [];
    if (Number(b.chips) > 0) { const n = payRewardChips(Number(b.chips)); if (n) got.push(`+${fmt(n)}쩐`); }
    if (Number(b.gems) > 0) { const n = payGems(Number(b.gems)); if (n) got.push(`+💎${fmt(n)}`); }
    if (b.cosKind && b.cosId) { const r = grantCosItem(b.cosKind, b.cosId, { granted: true }); if (r.ok) got.push(`‘${r.name}’`); }
    if (Number(b.ticket) > 0) { addTicket(String(b.ticketBox || 'secretbox'), Number(b.ticket)); got.push(`🎁 무료권 ${Number(b.ticket)}장`); }
    saveWallet();
    renderHome();
    renderGemBits();
    if ($('#modalShop') && !$('#modalShop').hidden) renderShop();
    if ($('#modalGacha') && !$('#modalGacha').hidden) renderGacha();
    if ($('#modalEvent') && !$('#modalEvent').hidden) renderEvent();
    toast(`🎁 ${String(b.title || '전체 지급').slice(0, 40)}${got.length ? ' · ' + got.join(' · ') : ''}`);
    if (!W.muted) { try { sfx.win(); } catch (e) { /* ignore */ } }
  }

  /* ---------------------------------------------------------
     테스트 훅
     --------------------------------------------------------- */
  window.__seotda = {
    get T() { return T; },
    get W() { return W; },
    get ROOM() { return ROOM; },
    get VIEW() { return VIEW; },
    get errors() { return errors; },
    get screen() { return screen; },
    Net, SD,
    act: (key) => localAct(key),
    pick: (ex) => localPick(ex),
    lock: () => localLock(),
    get choice() { return CHOICE; },
    get jjogi() { return JJ; },
    jjogiSet: (p) => jjogiSet(p),
    jjogiFinish: () => { if (JJ.on && JJ.done) { jjogiSet(100); JJ.done(); } },
    sel: (ex) => {
      const me = myPlayer();
      if (!me) return;
      me.sel = ex;
      if (VIEW.role === 'guest') Net.sendRoom({ t: 'sel', from: Net.SID, ex });
      else if (VIEW.role === 'host') { pushHands(); sync(); }
      else renderGame();
    },
    next: () => nextHandNow(),
    get reserve() { return RESERVE.on; },
    toggleReserve: () => toggleLeaveReserve(),
    leaveNow: (why) => autoLeaveNow(why),
    get bankMode() { return BANK.mode; },
    bank: () => ({ chips: W.chips, bank: bankVal() }),
    openBank, bankTransfer, renderBank,
    /* v2.13.0 — 💳 신용·대출 · 성향 태그 검증 훅 */
    openCredit: () => openBank('in', 'credit'),
    setBankTab, renderCredit,
    credit: () => creditInfo(),
    creditScore: (w, achDone, achTotal) => creditScoreOf(w || W, achDone == null ? achProgress().done : achDone, achTotal == null ? ACH.length : achTotal),
    /* v2.14.0 — 💰 통장 이자 · 신용 등급 안내 · 성향 태그 검증 훅 */
    bankInterest: () => bankInterestInfo(),
    bankSettle: (days) => {
      const d = Math.max(1, Math.round(Number(days) || 1));
      W.bankInterestAt = Date.now() - d * BANK_INT_MS - 2000;
      saveWallet();
      return settleBankInterest({ silent: true });
    },
    bankAdvance: (ms) => {
      W.bankInterestAt = Math.max(0, (Math.round(Number(W.bankInterestAt) || Date.now())) - Math.max(0, Math.round(Number(ms) || 0)));
      saveWallet();
      return settleBankInterest({ silent: true });
    },
    bankSet: (n) => { W.bank = Math.max(0, Math.round(Number(n) || 0)); saveWallet(); renderBank(); return bankVal(); },
    bankRateFor: (g, stage) => bankRateOf(g, stage),
    /* v2.20.2 — 보스전 단계 연동 통장 이자 검증 훅 */
    bankRateTable: () => BANK_INT_BASE.slice(),
    bankRateNow: () => bankRateNow(),
    bankBaseRate: (stage) => bankBaseRateOf(stage == null ? bankBossStage() : stage),
    bankBonus: (g) => bankBonusOfGrade(g == null ? myCreditGrade() : g),
    bankBossStage: () => bankBossStage(),
    bankBossGuide: () => bankBossGuide(),
    progSetBoss: (arr) => {
      const p = progOf();
      const list = (Array.isArray(arr) ? arr : []).map((n) => Math.round(Number(n))).filter((n) => n >= 1 && n <= BOSS_MAX_LV);
      p.boss = [...new Set(list)].sort((a, b) => a - b);
      try { saveWallet(); } catch (e) { /* ignore */ }
      try { renderBank(); } catch (e) { /* ignore */ }
      return p.boss.slice();
    },
    loanRateFor: (g) => loanRateOfGrade(g),
    creditGuide: () => creditGradeGuide().map((r) => ({ g: r.g, name: r.name, min: r.min, limit: r.limit, rate: r.rate, bankRate: r.bankRate, pros: r.pros, cons: r.cons })),
    creditCheck: () => creditInfo().earn.map((e) => ({ k: e.k, d: e.d, max: e.max, hint: e.hint })),
    styleTags: () => STYLE_TAGS.map((t) => ({ tag: t, cls: STYLE_TAG_CLASS[t], desc: STYLE_TAG_DESC[t] || '' })),
    eventLock: () => ({ locked: eventLockedNow(), reason: eventLockReason() }),
    evSecretClaim: () => evSecretClaim(),
    loanTake: (amt) => takeLoan(amt),
    loanRepay: (mode) => repayLoan(mode || 'full'),
    loanSync: () => syncLoanState(),
    loanSetDue: (ts) => { if (W.loan) { W.loan.due = Math.max(0, Math.round(Number(ts) || (Date.now() - 1000))); saveWallet(); } return W.loan ? Object.assign({}, W.loan) : null; },
    styleTag: () => myStyleTag(),
    styleTagOf: (w, ach) => playStyleTagOf(w || W, ach == null ? achProgress().done : ach, ACH.length),
    tagOfRecord,
    band: () => { const r = currentRating(); const b = (T && T.aiBand) || SD.bandForRating(r); return { rating: Math.round(r), key: b.key, name: b.name, skill: b.skill.slice() }; },
    aiSkills: () => (T ? T.players.filter((p) => p.isBot).map((p) => ({ n: p.nick, lv: p.prof.lv, skill: p.prof.skill, band: p.prof.band, bluff: p.prof.bluff, chips: p.chips })) : []),
    startSolo, openLobby, createRoom, requestJoin, requestSpec,
    /* a38 — 랭킹·꾸미기·업적·친구·단계별 보스 검증 훅 */
    openAch, openCos, openFriends, openLive, openUserStats, openAccountModal, openStats,
    lbRows: () => rankRows(), achList: () => achList(), prog: () => progOf(),
    /* v2.24.1 — 테스트 계정 순위표 차단 검증 훅 */
    isTestAccount: () => isTestAccount(),
    isTestNick: (n) => isTestNick(n),
    isTestRecord: (r) => isTestRecord(r || {}),
    lbGone: () => [...lbGoneLoad()],
    lbGoneAdd: (id) => lbGoneAdd(id),
    publishLbNow: () => { publishLb(true); return true; },
    netLbCount: () => (Net.boardList ? Net.boardList().length : -1),
    /* a42 — 4챕터 업적 · 보상 · 플레이 시간 검증 훅 */
    achChapters: () => ACH_CH.map((c) => chapterInfo(c.n)).map((c) => ({
      n: c.n, name: c.name, lv: c.lv, chips: c.chips, gm: c.gm, cos: c.cos, chain: !!c.chain,
      done: c.done, total: c.total, cleared: c.cleared, claimed: c.claimed, gemClaimed: c.gemClaimed,
    })),
    /* v2.21.0 — 📜 누적 체인 업적 검증 훅 */
    achChainTab: ACH_CHAIN_TAB,
    achChains: () => ACH_CHAIN.map((c) => {
      const r = chainRow(c);
      return {
        id: c.id, name: c.name, stages: r.stages, stageNo: r.stageNo, claimed: r.claimed,
        cur: r.cur, goal: r.goal, reached: r.reached, can: r.can, allClaimed: r.allClaimed,
        chips: r.chips, gm: r.gm, nextGoal: r.nextGoal, reward: r.reward,
        steps: c.stages.map((s, i) => ({ g: s.g, chips: s.chips, gm: s.gm || 0, claimed: chainStageClaimed(c, i) })),
      };
    }),
    achChainTotals: () => chainTotals(),
    achChainClaim: (id) => chainClaim(id),
    achChainClaimAll: () => achClaimAll(ACH_CHAIN_TAB),
    achSum: () => (ACH_SUM ? Object.assign({}, ACH_SUM, { chapters: ACH_SUM.chapters.slice() }) : null),
    achSumClose: () => { clearClaimSummary(); renderAch(); return true; },
    achTab: (n) => { achTab = Number(n) || 1; renderAch(); return achTab; },
    achRewards: () => achList().map((a) => ({
      id: a.id, ch: a.ch, chips: a.chips, gm: achGemOf(a), done: a.done, cur: a.cur, goal: a.goal,
      claimed: !!(W.achRw || {})[a.id], gemClaimed: !!(W.gemRw || {})[a.id],
    })),
    achClaim: (id) => achClaim(id),
    achClaimAll: (n) => achClaimAll(n),
    achClaimChapter: (n) => achClaimChapter(n),
    playSec: () => Math.max(0, Math.round(Number(W.playSec) || 0)) + PLAY.sec,
    playTick: (n) => {
      PLAY.lastInput = Date.now();
      PLAY.sec += Math.max(1, Math.round(Number(n) || 1));
      flushPlay();
      return Math.max(0, Math.round(Number(W.playSec) || 0));
    },
    fmtPlay,
    myPlaySec: () => lbRecord().playSec,
    capBase: () => capBase(),
    recordHand: (res, ctx) => ({ ok: recordHandStats(res, ctx || {}), stats: JSON.parse(JSON.stringify(statsOf())) }),
    clearSpecialPending: () => clearSpecialPending(),
    noteSpecialHit: (t, m) => noteSpecialHit(t, m),
    specialPending: () => Object.assign({}, SP_PEND),
    grantReward: (n) => payRewardChips(n),
    achVal: (id) => achVal(id),
    equipCos, friendRequest, friendAccept, publishLb, renderRankBoard,
    /* a43 — 유료 꾸미기 상점 · 업적 빨간 배지 · 관리자 유저 상세 검증 훅 */
    backdrops: () => BACKDROPS.map((b) => ({ id: b.id, name: b.name, price: b.price || 0, free: !!b.free })),
    shop: () => ['bd', 'fr', 'ti'].map((kind) => ({
      kind,
      items: (COS_LISTS[kind] || []).filter((it) => !it.admin).map((it) => ({
        id: it.id, name: it.name, price: cosPriceOf(it), owned: cosOwned(it.id),
        unlocked: cosUnlocked(it), equipped: (kind === 'bd' ? cosOf().bd : kind === 'fr' ? cosOf().fr : cosOf().ti) === it.id,
      })),
    })),
    buyCos: (kind, id) => buyCos(kind, id),
    cosOwned: () => (Array.isArray(W.cosOwned) ? W.cosOwned.slice() : []),
    cosBuying: (kind, id) => { COS_BUY = kind ? { kind, id } : null; renderCos(); if ($('#modalShop') && !$('#modalShop').hidden) renderShop(); return COS_BUY; },
    achUnclaimed: () => achUnclaimed(),
    achUnclaimedOf: (n) => achUnclaimedOf(Number(n) || 1),
    achBadge: () => {
      const el = $('#achBadge');
      return {
        exists: !!el, hidden: !!(el && el.hidden),
        text: el ? String(el.textContent || '') : '',
        homeBadgeVisible: !!(el && !el.hidden && el.offsetParent !== null),
        tabBadges: [...document.querySelectorAll('#achBody .ach-tab-badge')].map((b) => ({ ch: Number(b.closest('button') && b.closest('button').dataset.achtab) || 0, n: String(b.textContent || '') })),
      };
    },
    fmtSeen: (ms, online) => fmtSeen(ms, !!online),
    seenOf: (r) => seenOf(r || {}),
    admUsers: () => admTargets().filter((t) => !t.me).map((t) => ({
      key: t.key, nick: t.nick, online: !!t.online, lastSeen: Number(t.lastSeen) || 0,
      seen: fmtSeen(t.lastSeen, t.online), accId: t.accId || '', ach: Array.isArray(t.rec && t.rec.ach) ? t.rec.ach.length : 0,
    })),
    openAdminUserDetail: (key) => openAdminUserDetail(key),
    adminDetail: () => { const b = $('#userBody'); return b ? b.innerHTML : ''; },
    /* a40 — 관리자 모드 · 자금 공개 · 역대 최고 자금 검증 훅 */
    admin: () => ({
      on: adminActive(), account: !!(ACC && ACC.isAdmin), nick: W.nick,
      codeOK: (c) => adminCodeOK(c),
      badge: !!$('#homeAdminBadge') && !$('#homeAdminBadge').hidden,
      of: (nick) => adminOfNick(nick),
    }),
    adminEnable: (code) => adminEnable(code),
    adminDisable: () => adminDisable(true),
    adminItems: () => ({
      av: AVATARS.filter((a) => a.admin).map((a) => a.id),
      fr: FRAMES.filter((f) => f.admin).map((f) => f.id),
      ti: TITLES.filter((t) => t.admin).map((t) => t.id),
    }),
    cos: () => Object.assign({}, cosOf(), { info: cosInfo(Object.assign(cosOf(), { admin: adminActive() })) }),
    myRecord: () => lbRecord(),
    coupons: () => Object.keys(COUPONS),
    maxTotal: () => Math.max(0, Math.round(Number(W.stats && W.stats.maxTotal) || 0)),
    myAssets: () => myAssets(),
    bossFinish: (out) => bossDuelFinish(out),
    /* a211 — 보스전 클리어 조건(보스 완전 파산) 검증 훅 */
    bossClear: () => bossDuelState(),
    bossInfo: () => {
      if (!T || !T.boss) return null;
      const me = myPlayer();
      const boss = bossOpponent();
      const val = $('#bbVal');
      return {
        stage: T.boss.stage, fee: T.boss.fee, mult: T.boss.mult,
        bossStartChips: T.boss.bossChips | 0, bossChips: boss ? Math.round(Number(boss.chips) || 0) : null,
        myChips: me ? Math.round(Number(me.chips) || 0) : null,
        targeted: T.boss.target | 0, bar: val ? String(val.textContent) : '',
        clutch10: !!T.boss.clutch10, maxGap: Number(T.boss.maxGap) || 0,
        clearReward: bossClearRewardOf(bossStage(T.boss.stage)), clearPaid: T.boss.clearRw ? Object.assign({}, T.boss.clearRw) : null,
      };
    },
    /* v2.16.0 — 보스전 검증용: 자금 강제 세팅 후 단두대 판정(10배 역전 순간 기록 포함) */
    bossSetChips: (mine, boss) => {
      if (!T || !T.boss) return null;
      const me = myPlayer(); const bb = bossOpponent();
      if (me && mine != null) me.chips = Math.max(0, Math.round(Number(mine) || 0));
      if (bb && boss != null) bb.chips = Math.max(0, Math.round(Number(boss) || 0));
      return bossDuelState();
    },
    /* v2.16.0 — 새 업적 상태 점검·검증 훅 */
    achTick: () => {
      tickEconomyAchievements();
      let announced = [];
      try { announced = announceAchievements().map((a) => a.id); } catch (e) { announced = []; }
      return {
        creditBadEver: !!W.creditBadEver, creditRecoveredLoan: !!W.creditRecoveredLoan, creditRecovered: !!W.creditRecovered,
        cliffLowAt: W.cliffLowAt | 0, cliffRevives: W.cliffRevives | 0, bigDeposits: W.bigDeposits | 0,
        gemSantaDays: W.gemSantaDays | 0, gemSantaDay: W.gemSantaDay || '', dailyMillionDone: !!W.dailyMillionDone,
        announced,
      };
    },
    /* 검증용 — 방장이 보내는 상태 메시지를 그대로 먹여 참가자 화면을 재현 */
    guestState: (s, myId) => { VIEW.role = 'guest'; VIEW.myId = myId || 'g1'; applyState(s); },
    openBoss, startBoss, renderBossSheet,
    renderHome, renderGame, openAdminConsole, openAdmRoomPanel,
    sysState: () => JSON.parse(JSON.stringify(SYS)),
    /* 결과 문구 검증 — 승패를 내 기준으로 읽는 규칙 그대로 */
    resTitle: (res) => {
      const s = selfResultOf(res);
      return Object.assign({ kind: s.kind }, resultTitleOf(res, s));
    },
    bossStages: () => BOSS_STAGES.map((s) => ({ lv: s.lv, fee: s.fee, mult: s.mult, bossChips: bossChipsOf(s), label: s.label, clear: Object.assign({}, s.clear || {}) })),
    /* 방 초대 — 친구 부르기 · 수락 · 거절 */
    inviteState: () => ({
      in: INVITE.in ? Object.assign({}, INVITE.in) : null,
      accepted: INVITE.accepted ? Object.assign({}, INVITE.accepted) : null,
      tokens: (ROOM.invTokens || []).map((t) => t.token),
    }),
    inviteFriend: (rec) => sendInviteTo(rec || {}),
    inviteAccept: () => acceptInvite(),
    inviteReject: () => rejectInvite(),
    inviteCancel: () => cancelAcceptedInvite(),
    inviteSheet: () => { openInviteSheet(); return true; },
    friendList: () => frListOf('friends').map((f) => ({ id: f.id, nick: f.nick })),
    /* a212 — 친구 메일박스 · 무료 💎1 선물 · 접속 표시 검증 훅 */
    friendState: () => ({
      me: ACC ? { id: ACC.id, nick: ACC.nick } : null,
      friends: frListOf('friends').map((f) => ({ id: f.id, nick: f.nick })),
      frIn: frListOf('frIn').map((f) => ({ id: f.id, nick: f.nick, at: f.at })),
      frOut: frListOf('frOut').map((f) => ({ id: f.id, nick: f.nick, at: f.at })),
      giftDay: giftDay(),
      giftSent: JSON.parse(JSON.stringify(W.friendGiftSent || {})),
      giftGot: JSON.parse(JSON.stringify(W.friendGiftGot || {})),
      giftAck: JSON.parse(JSON.stringify(W.friendGiftAck || {})),
      gems: gemsVal(),
      connected: !!Net.connected,
      presence: (Net.presenceList ? Net.presenceList() : []).map((p) => ({ sid: p.sid, accId: p.accId || '', nick: p.nick, me: !!p.me, lastSeen: p.lastSeen })),
      rankOnline: rankRows().map((r) => ({ id: r.id || '', nick: r.nick, online: !!r.online, lastSeen: r.lastSeen || 0 })),
      liveCount: presenceCache.length,
    }),
    friendSendGift: (id, nick) => sendGemGift({ id, nick }),
    friendGiftAll: () => sendGemsToAll(),
    friendGiftSentToday: (id, nick) => gemGiftSentToday({ id, nick }),
    friendOnline: (id, nick) => frOnlineOf({ id, nick }),
    friendAcceptId: (id, nick) => friendAccept({ id, nick }),
    friendRejectId: (id, nick) => friendReject({ id, nick }),
    friendRemoveId: (id, nick) => friendRemove({ id, nick }),
    friendRetry: () => retryPendingFriendReqs(),
    friendGiftIn: (msg) => { onGemGift(msg); return gemsVal(); },
    goOffline: () => { goOffline(); return true; },
    room: () => ({
      id: ROOM.id, name: ROOM.name, mode: ROOM.mode, status: ROOM.status,
      role: VIEW.role, locked: !!ROOM.locked,
      players: ROOM.players.map((p) => ({ id: p.id, nick: p.nick, chips: p.chips, cardSkin: normCardSkin(p.cardSkin) })),
      specs: ROOM.specs.map((s) => ({ id: s.id, nick: s.nick })),
      tokens: (ROOM.invTokens || []).length,
    }),
    screen: () => screen,
    table: () => (T ? T.players.map((p) => ({
      id: p.id, nick: p.nick, chips: p.chips, committed: p.committed || 0, bot: !!p.isBot,
      cardSkin: cardSkinOfPlayer(p), ownSkin: p.cardSkin || '',
    })) : []),
    handPhase: () => (T ? T.phase : null),
    get boss() { return T && T.boss ? Object.assign({}, T.boss) : null; },
    rank: () => (T ? winRankRows().map((r) => ({ id: r.p.id, nick: r.p.nick, wins: r.w, hands: r.h, rate: Math.round(r.rate * 100), net: r.d })) : []),
    get soloInfo() { return Object.assign({}, SOLOINFO); },
    aiRoster: () => (W.aiRoster || []).map((r) => ({ name: r.prof.name, lv: r.prof.lv || 1, chips: r.chips, profit: r.profit })),
    redeem: (code) => {
      const i = $('#couponInput');
      if (i) i.value = code;
      redeemCoupon();
      return { chips: W.chips, used: (W.usedCoupons || []).slice(), msg: ($('#couponMsg') || {}).textContent };
    },
    /* a44 — 이모티콘 · 상점 이벤트 검증 훅 */
    emotes: () => ({
      catalog: EMOTES.map((e) => ({ id: e.id, tier: e.tier, text: e.text, price: listPriceOf(e), guide: shopPriceOf(e), gem: gemPriceOf(e), gemNow: shopGemPriceOf(e), off: shopOffOf(e), owned: emoteOwned(e), img: e.img || '', revealed: e.tier === 'secret' ? secretUnlocked(e.id) : undefined, secret: !!e.secret })),
      mine: myEmotes().map((e) => e.id),
      tabs: emoteTabList().map((t) => t.k),
      secretRevealed: secretUnlockedCount(),
      secretOwned: secretOwnedCount(),
      paletteItems: [...document.querySelectorAll('#epGrid [data-emote]')].map((b) => b.dataset.emote),
      shopHasSecret: (() => { const b = $('#shopBody') || $('#cosBody'); return !!(b && b.querySelector('.secret-sec')); })(),
      shopSecretCards: document.querySelectorAll('#shopBody .secret-sec .em-item, #cosBody .secret-sec .em-item').length,
      ownCountText: ($('.cw-owned') || {}).textContent || '',
    }),
    emoteSend: (id) => sendEmote(id),
    /* a48 — 상대 자리에서 뜨는 말풍선·겹침 검증 훅 */
    emoteShowAt: (sid, id) => {
      const it = EMOTE_BY_ID[id] || EMOTES[0];
      const t = emoteTargetOf(sid) || emoteAnchorFallback();
      if (!t) return false;
      const p = (T && T.players.find((q) => q.id === sid)) || ROOM.players.find((q) => q.id === sid) || null;
      if (p && p.nick) t.dataset.nick = p.nick;
      return !!showEmoteBubble(t, it, false);
    },
    seatIds: () => (T ? T.players.filter((p) => p.id !== VIEW.myId).map((p) => p.id) : []),
    emoteIds: () => EMOTES.map((e) => e.id),
    bubbleGeo: () => {
      const felt = $('#felt');
      const out = { felt: null, bubbles: [], blocks: [], overlap: 0, inside: true };
      if (!felt) return out;
      const fr = felt.getBoundingClientRect();
      out.felt = { w: Math.round(fr.width), h: Math.round(fr.height) };
      const blocks = emoteBlockRects(felt);
      out.blocks = blocks.filter((b) => (b.w || 1) >= 1).map((b) => ({ l: Math.round(b.l), t: Math.round(b.t), r: Math.round(b.r), b: Math.round(b.b) }));
      document.querySelectorAll('#emoteLayer .em-bubble').forEach((el) => {
        const r = el.getBoundingClientRect();
        const box = { l: r.left - fr.left, t: r.top - fr.top, r: r.right - fr.left, b: r.bottom - fr.top };
        let ov = 0;
        let soft = 0;
        blocks.forEach((b) => {
          const a = rectOverlap(box, b);
          if ((b.w || 1) >= 1) ov += a; else soft += a;
        });
        out.overlap = Math.round(ov);
        out.inside = out.inside && box.l >= -1 && box.t >= -1 && box.r <= fr.width + 1 && box.b <= fr.height + 1;
        out.bubbles.push({ x: Math.round(box.l), y: Math.round(box.t), w: Math.round(r.width), h: Math.round(r.height), cover: Math.round(ov), soft: Math.round(soft), cls: String(el.className) });
      });
      return out;
    },
    emoteFab: () => {
      const b = $('#gEmote');
      if (!b) return null;
      const r = b.getBoundingClientRect();
      return {
        w: Math.round(r.width), h: Math.round(r.height), bottomGap: Math.round(window.innerHeight - r.bottom),
        rightGap: Math.round(window.innerWidth - r.right), visible: !!(b.offsetParent !== null && r.width > 0),
        inBar: !!b.closest('.gbar'),
      };
    },
    emoteBubbles: () => [...document.querySelectorAll('.em-bubble')].map((b) => {
      const img = b.querySelector('.em-face img');
      const nm = b.querySelector('.em-nm');
      const nmr = nm ? nm.getBoundingClientRect() : null;
      return {
        text: String(b.querySelector('b') ? b.querySelector('b').textContent : ''),
        nick: nm ? String(nm.textContent || '') : '',
        nickSize: nm ? parseFloat(getComputedStyle(nm).fontSize) || 0 : 0,
        nickW: nmr ? Math.round(nmr.width) : 0,
        nickH: nmr ? Math.round(nmr.height) : 0,
        nickOrder: nm ? getComputedStyle(nm).order : '',
        mine: b.classList.contains('mine'),
        photo: b.classList.contains('photo'),
        secret: b.classList.contains('secret'),
        img: img ? img.getAttribute('src') : '',
        imgW: img ? img.naturalWidth : 0,
        w: Math.round(b.getBoundingClientRect().width), h: Math.round(b.getBoundingClientRect().height),
        faceW: img ? Math.round(img.getBoundingClientRect().width) : 0,
        parent: b.parentElement ? (b.parentElement.id || b.parentElement.className) : '',
      };
    }),
    openEmotePal, closeEmotePal,
    emotePalOpen: () => emotePalOpen(),
    /* a48 — 📅 출석 · ⚡ 특가 · 🎁 무료 상자 · 🏷️ 이름표 검증 훅 */
    a48State: () => ({
      att: attInfo(),
      attendDays: ATT_DAYS.map((r) => ({ chips: r.chips, gems: r.gems, cos: r.cos || '' })),
      deals: todayDeals().map((d) => {
        const e = dealEntry(d.kind, d.id, d.off) || {};
        return { kind: d.kind, id: d.id, name: e.name || '', off: d.off, list: e.list || 0, price: e.price || 0, gemList: e.gemList || 0, gemNow: e.gemNow || 0 };
      }),
      dealPoolN: dealPool().length,
      dealKey: dayKeyKST(),
      freebox: GACHAS.map((b) => ({ id: b.id, cool: BOX_FREE[b.id], left: boxFreeLeft(b), free: boxFreeReady(b), label: BOX_FREE_LABEL[b.id] })),
      nameplates: NAMEPLATES.map((n) => ({ id: n.id, name: n.name, price: listPriceOf(n), gem: gemPriceOf(n), ch: n.ch || 0, attend: !!n.attend, owned: cosOwned(n.id), unlocked: cosUnlocked(n) })),
      cos: cosOf(),
      plateCls: cosInfo(Object.assign(cosOf(), { admin: adminActive() })).plateCls,
      shopTab: SHOP_TAB,
    }),
    attClaim: () => attClaim(),
    openAttend: () => openAttend(),
    openShopDeal: () => openShopDeal(),
    dealOff: (kind, id) => dealOffOf(cosItemOf(kind, id)),
    dealForce: (items) => { W.deal = { d: dayKeyKST(), items: items || [] }; saveWallet(); renderDeal(); renderHome(); return todayDeals(); },
    freeBox: (id) => boxFreeReady(id),
    boxLeft: (id) => boxFreeLeft(id),
    gachaFree: (id) => runGacha(id, 1, { free: true }),
    setBoxAt: (id, ts) => { if (!W.bx || typeof W.bx !== 'object') W.bx = {}; W.bx[id] = Math.max(0, Math.round(Number(ts) || 0)); saveWallet(); if ($('#modalGacha') && !$('#modalGacha').hidden) renderGacha(); renderHome(); return boxFreeLeft(id); },
    equip: (kind, id) => { equipCos(kind, id); return cosOf(); },
    /* v2.17.0 — 🃏 카드 스킨 검증 훅 */
    cardSkins: () => CARD_SKINS.map((x) => ({
      id: x.id, name: x.name, grade: cardSkinGradeOf(x), price: x.price || 0, gem: x.gem || 0,
      owned: x.free ? true : cosOwned(x.id), unlocked: cosUnlocked(x), note: x.note || '',
      winFx: cardSkinHasWinFx(x), winNote: cardSkinHasWinFx(x) ? (cardSkinHasCounter(x) ? '- 승리 & 카운터 이펙트 포함' : '- 승리 이펙트 포함') : '',
      desc: cardSkinDescOf(x), fxTheme: cardSkinFxKind(x.id),
      equipped: cosOf().cs === x.id,
    })),
    cardSkin: () => myCardSkin(),
    /* v2.22.0 — 순위 기록(lb)에 실리는 꾸미기 — 남의 프로필·좌석이 읽는 값 */
    lb: () => lbRecord(),
    cardSkinOf: (pid) => { const p = T ? T.players.find((x) => x.id === pid) : null; return p ? cardSkinOfPlayer(p) : ''; },
    /* v2.18.0 — 희귀·전설 스킨 이펙트 검증 훅 */
    skinFx: (kind) => skinWinFx(kind || 'win'),
    skinFxLast: () => (SKINFXL.last ? Object.assign({}, SKINFXL.last) : null),
    skinFxDom: () => [...document.querySelectorAll('#felt .skinfx')].map((el) => ({
      skin: el.dataset.skin || '', kind: el.dataset.kind || '', theme: el.dataset.theme || '',
      cls: String(el.className), parts: el.children.length,
      anim: [...el.querySelectorAll('i')].filter((x) => { const s = getComputedStyle(x); return s.animationName && s.animationName !== 'none'; }).length,
    })),
    cardSkinLabel: (skinId) => cardSkinLabelHTML(skinId == null ? myCardSkin() : skinId),
    /* v2.24.0 — 👁️ 크로마 「우치하 사륜안」·역전 컷인 검증 훅 */
    chromaState: () => ({
      rarity: Object.assign({}, RARITY),
      order: RARITY_ORDER.slice(),
      skin: CARD_SKINS.filter((x) => x.rarity === 'chroma').map((x) => ({
        id: x.id, name: x.name, price: x.price || 0, gem: x.gem || 0, rarity: x.rarity,
        grade: cardSkinGradeOf(x), gradeName: CARD_SKIN_GRADE[cardSkinGradeOf(x)] || '',
        counter: cardSkinHasCounter(x), winFx: cardSkinHasWinFx(x), desc: cardSkinDescOf(x),
        fxTheme: cardSkinFxKind(x.id), note: x.note || '', equipped: cosOf().cs === x.id, owned: cosOwned(x.id),
        inShopCatalog: shopCatalog().some((c) => c.id === x.id),
        inAdminGive: admCosList('cs').some((c) => c.id === x.id),
        inDealPool: dealPool().some((d) => d.id === x.id),
      })),
      skinCls: C.skinCls('cs22'),
      cut: CUTIN.on ? Object.assign({}, CUTIN.last) : null,
      consts: { cutMs: SHARINGAN_CUT_MS, openMs: SHARINGAN_OPEN_MS },
    }),
    counterCheck: (res) => counterCutOf(res),
    counterType: (h, carryKind) => counterTypeOf(h, { carryKind }),
    counterPlay: (cut) => counterCutPlay(cut || { type: 'kkut', nick: '테스트', ms: SHARINGAN_CUT_MS, at: Date.now() }),
    counterClear: () => { counterCutClear(); return true; },
    counterState: () => ({
      on: CUTIN.on, till: CUTIN.till, remain: Math.max(0, CUTIN.till - Date.now()),
      last: CUTIN.last ? Object.assign({}, CUTIN.last) : null,
      dom: [...document.querySelectorAll('.cutin')].map((el) => ({
        kind: el.dataset.kind || '', cls: String(el.className), open: el.classList.contains('open'), out: el.classList.contains('out'),
        typo: (el.querySelector('.ct-typo b') || {}).textContent || '',
        sub: (el.querySelector('.ct-typo em') || {}).textContent || '',
        line: (el.querySelector('.ct-typo small') || {}).textContent || '',
        name: (el.querySelector('.ct-name') || {}).textContent || '',
        feathers: el.querySelectorAll('.ct-feather').length,
        gif: (() => { const img = el.querySelector('.ct-gif'); return img ? { src: img.getAttribute('src'), w: img.naturalWidth, h: img.naturalHeight, loaded: img.complete } : null; })(),
        rect: (() => { const f = el.querySelector('.ct-frame'); if (!f) return null; const r = f.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; })(),
      })),
      zIndex: (() => { const el = document.querySelector('.cutin'); return el ? getComputedStyle(el).zIndex : ''; })(),
    }),
    resultState: () => {
      const el = $('#resultCard');
      return {
        hidden: !!(el && el.hidden), title: el ? String((el.querySelector('.rc-title') || {}).textContent || '') : '',
        nextBtn: !!(el && el.querySelector('#btnNextHand')), countdown: el ? String((el.querySelector('#rcCount') || {}).textContent || '') : '',
        phase: T ? T.phase : '',
        timer: (() => { const t = $('#tTimer'); return t ? String(t.textContent || '') : ''; })(),
      };
    },
    /* 테스트용 — 실제 finishHand 경로로 카운터 판을 만들어 컷인·결과창 지연을 잰다(로컬 전용) */
    tableStop: (v) => { G.stop = !!v; return !!G.stop; },
    finishProbe: (opts) => {
      const o = opts || {};
      if (!T) return null;
      const me = myPlayer();
      if (!me) return null;
      const others = T.players.filter((p) => p !== me);
      const amt = Math.max(1, Math.round(Number(o.amt) || 10000));
      const res = {
        list: [], pot: amt * 2, payout: new Map([[me, amt]]),
        winInfo: [{ pid: me.id, hand: o.name || '5끗', amt, tied: false }],
        showHands: [{ pid: me.id, name: o.name || '5끗', kind: o.kind || 'kkut', flag: o.flag || null, value: Number(o.value) || 1550 }]
          .concat(others.map((p, i) => ({ pid: p.id, name: '3끗', kind: 'kkut', flag: null, value: 1530 + i }))),
        byFold: false, voidHand: false, startChips: T._startChips || null,
      };
      me.chips += amt;
      if (o.carryKind) T.carryKind = o.carryKind;
      else T.carryKind = '';
      if (o.skin) equipCos('cs', o.skin);
      finishHand(res);
      return { cut: T.result && T.result.cut ? Object.assign({}, T.result.cut) : null, result: T.result };
    },
    /* v2.23.0 — 🎄 연말 한정 검증 훅 */
    xmasState: () => ({
      over: xmasOver(), endMs: XMAS_END_MS, nowMs: Date.now(), endText: XMAS_END_TEXT,
      claimed: !!W.xmasBoxFreeUsed, tickets: ticketCount('xmasbox'),
      owned: xmasSkins().filter((it) => cosOwned(it.id)).map((it) => it.id),
      shopSec: !!document.querySelector('#shopBody #shopSecXmas'),
      shopSecTitle: (document.querySelector('#shopBody #shopSecXmas h3') || {}).textContent || '',
      shopCards: [...document.querySelectorAll('#shopBody #shopSecXmas .cos-item')].map((b) => ({
        id: b.dataset.id, name: (b.querySelector('.cos-nm') || {}).textContent || '',
        price: (b.querySelector('.cos-price') || {}).textContent || '',
        badge: (b.querySelector('.cs-xmas') || {}).textContent || '',
        disabled: !!b.disabled, cls: String(b.className),
      })),
      secNote: (document.querySelector('#shopBody #shopSecXmas .cos-hint') || {}).textContent || '',
      evCards: evCards().map((e) => (e && e.builtin) || (e && e.id) || ''),
      evCardDom: [...document.querySelectorAll('#eventBody .ev-card.xmas')].map((c) => ({
        title: (c.querySelector('.ev-tt b') || {}).textContent || '',
        odds: [...c.querySelectorAll('.ev-xmas-odds i')].map((i) => String(i.textContent || '').trim()),
        btn: (c.querySelector('[data-evxmas]') || {}).textContent || '',
        claimed: c.classList.contains('claimed'),
      })),
      boxCards: [...document.querySelectorAll('#gachaBody .gzcard.xmas')].map((c) => ({
        name: (c.querySelector('.gz-nm b') || {}).textContent || '',
        ticketBtn: (c.querySelector('[data-gzticket], [data-gz]') || {}).textContent || '',
        tkOnly: (c.querySelector('.gz-tkonly') || {}).textContent || '',
        oddsBtn: !!c.querySelector('[data-gzodds]'),
        closed: c.classList.contains('closed'),
        firstBtnIsTicket: (() => { const t = c.querySelector('.gz-ticket'); const p = c.querySelector('.gz-price'); return !!t && (!p || !!(t.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING)); })(),
      })),
      boxOdds: (() => {
        const b = GACHAS.find((x) => x.id === 'xmasbox');
        if (!b) return null;
        const total = b.drops.reduce((s, d) => s + d.w, 0);
        return b.drops.map((d) => ({ id: d.itemId, rarity: d.rarity, pct: Math.round((d.w / total) * 10000) / 100 }));
      })(),
      xmasFxDom: [...document.querySelectorAll('.xmasfx')].map((el) => ({ theme: el.dataset.theme || '', parts: el.children.length, cls: String(el.className) })),
    }),
    xmasBadges: () => [...document.querySelectorAll('#shopBody #shopSecXmas .cs-xmas')].map((b) => String(b.textContent || '')),
    xmasBuy: (id) => buyCos('cs', id || 'cs12'),
    xmasClaim: () => evXmasClaim(),
    /* v2.22.0 — 🎴 게임 판 스킨 검증 훅 */
    tableSkins: () => TABLE_SKINS.map((x) => ({
      id: x.id, name: x.name, grade: tableSkinGradeOf(x), price: x.price || 0, gem: x.gem || 0,
      owned: x.free ? true : cosOwned(x.id), unlocked: cosUnlocked(x), note: x.note || '',
      desc: tableSkinDescOf(x), equipped: cosOf().tb === x.id,
    })),
    tableSkin: () => myTableSkin(),
    tableSkinLabel: (id) => tableSkinLabelHTML(id == null ? myTableSkin() : id),
    feltSkin: () => {
      const f = $('#felt');
      if (!f) return null;
      return { id: f.dataset.tskin || '', cls: String(f.className), bg: String(getComputedStyle(f).backgroundImage).slice(0, 220), pot: f.querySelectorAll('.seat').length };
    },
    feltBox: () => {
      const f = $('#felt');
      if (!f) return null;
      const r = f.getBoundingClientRect();
      return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
    },
    plate: () => cosInfo(Object.assign(cosOf(), { admin: adminActive() })).plateCls,
    plateEl: (sel) => { const el = document.querySelector(sel); return el ? { cls: String(el.className), text: el.textContent.trim() } : null; },
    /* a48b — ⭐ 즐겨찾기 · NEW 배지 · 전용 상자 검증 훅 */
    favToggle: (id) => { const r = toggleFavEmote(id); renderEmotePal(); return r; },
    favs: () => favEmoteIds().slice(),
    sys: 'sys',
    newCos: () => ({ list: newCosList().slice(), count: newCosCount(), kinds: ['bd', 'fr', 'ti', 'nt', 'av', 'em', 'cs', 'tb'].map((k) => ({ kind: k, n: newCosOfKind(k).length })) }),
    newCosMark: (ids) => { markNewCos(ids); renderHomeCos(); if ($('#modalCos') && !$('#modalCos').hidden) renderCos(); return newCosList().slice(); },
    newCosClear: (id) => { const r = clearNewCos(id); renderHomeCos(); if ($('#modalCos') && !$('#modalCos').hidden) renderCos(); return r; },
    profileNew: () => { const el = $('#profileNew'); return el ? { hidden: el.hidden, text: el.textContent } : null; },
    catPool: (id) => { const b = GACHAS.find((x) => x.id === id); return b ? catPool(b).map((it) => ({ id: it.id, name: it.name, rarity: it.rarity, kind: it.kind })) : null; },
    visibleBoxes: () => visibleGachas().map((b) => ({ id: b.id, name: b.name, cat: b.cat || '', secret: !!b.secret, price: gachaPrice(b), base: b.price })),
    /* v2.20.1 — 🪙 쩐 상자 보상 테이블 검증 훅 */
    chipBoxes: () => GACHAS.filter((b) => b.id === 'chipsmall' || b.id === 'chipbig').map((b) => ({
      id: b.id, name: b.name, gem: b.gems || gachaPrice(b), head: b.head,
      drops: b.drops.map((d) => ({ w: d.w, jack: !!d.jack, min: d.chips[0], max: d.chips[1], label: d.label })),
      weightSum: b.drops.reduce((n, d) => n + d.w, 0),
    })),
    boxDom: () => [...document.querySelectorAll('#gachaBody .gzcard')].map((c) => ({ name: (c.querySelector('.gz-nm b') || {}).textContent || '', free: !!c.querySelector('[data-gzfree]'), left: (c.querySelector('[data-freebox]') || {}).textContent || '' })),
    walletPatch: (patch) => { Object.assign(W, patch || {}); saveWallet(); try { renderHome(); } catch (e) { /* ignore */ } return true; },
    walletBits: () => JSON.parse(JSON.stringify({ att: W.att, bx: W.bx, deal: W.deal, fav: W.favEmotes, newCos: W.newCos, gems: W.gems })),
    handStreaks: () => JSON.parse(JSON.stringify(statsOf().hstreak || {})),
    handBests: () => JSON.parse(JSON.stringify(statsOf().hbest || {})),
    achFind: (id) => { const a = achList().find((x) => x.id === id); return a ? { id: a.id, ch: a.ch, name: a.name, goal: a.goal, cur: a.cur, done: a.done } : null; },
    unlockSecret: (code) => unlockSecretEmotes(code),
    emoteTab: (k) => { emoteTab = k; renderEmotePal(); return emoteTab; },
    cosTab: (k) => setCosTab(k),
    /* a47 — 꾸미기(보유 장착) ↔ 상점(사고팔기) 분리 검증 훅 */
    shopTab: (k) => setShopTab(k),
    openShop, renderShop, openCos, renderCos,
    cosEquipIds: (kind) => cosEquipList(kind || COS_TAB).map((it) => it.id),
    /* v2.25.0 — 🔍 상품 상세보기·미리보기 · ♻️ 삼연재경 · 📜 상점 소비 검증 훅 */
    cosViewOpen: (kind, id, from) => openCosView(kind, id, from),
    cosViewClose: () => { closeCosView(); return true; },
    cosViewAct: (what) => { cosViewAct(what); return true; },
    cosViewFx: (which) => cosViewPlayFx(which || 'win'),
    cosViewState: () => {
      const st = COS_VIEW;
      const stage = document.querySelector('#cosViewBody .cv-stage');
      const b = $('#cosViewBody');
      return {
        open: !!($('#modalCosView') && !$('#modalCosView').hidden),
        kind: st ? st.kind : '', id: st ? st.id : '', from: st ? st.from : '',
        title: (($('#cosViewTitle') || {}).textContent || '').trim(),
        name: (document.querySelector('#cosViewBody .cv-nm') || {}).textContent || '',
        desc: (document.querySelector('#cosViewBody .cv-desc') || {}).textContent || '',
        price: (document.querySelector('#cosViewBody .cv-price') || {}).textContent || '',
        stageCls: stage ? String(stage.className) : '',
        stageBox: stage ? (() => { const r = stage.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; })() : null,
        cards: b ? b.querySelectorAll('.cv-stage .card').length : 0,
        cardW: (() => { const c = b && b.querySelector('.cv-stage .card'); return c ? Math.round(c.getBoundingClientRect().width) : 0; })(),
        winNote: (document.querySelector('#cosViewBody .cv-fxnote') || {}).textContent || '',
        btns: b ? [...b.querySelectorAll('[data-cvdone]')].map((x) => x.dataset.cvdone) : [],
        btnText: b ? [...b.querySelectorAll('[data-cvdone]')].map((x) => String(x.textContent || '').trim()) : [],
        equipped: st ? (st.kind !== 'em' && cosOf()[st.kind] === st.id) : false,
        owned: st ? (st.kind === 'em' ? emoteOwned(cosItemOf(st.kind, st.id)) : cosOwned(st.id)) : false,
        sellAsk: !!(b && b.querySelector('.cv-sellask')),
        fxDom: document.querySelectorAll('#cosViewBody .skinfx').length,
        fxTheme: (() => { const el = document.querySelector('#cosViewBody .skinfx'); return el ? el.dataset.theme || '' : ''; })(),
        fxParts: (() => { const el = document.querySelector('#cosViewBody .skinfx'); return el ? el.children.length : 0; })(),
        tbFx: !!document.querySelector('#cosViewBody .cv-tb-fx'),
        bodyOverflow: b ? Math.max(0, b.scrollWidth - b.clientWidth) : 0,
        docOverflow: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
        cut: CUTIN.on ? Object.assign({}, CUTIN.last) : null,
      };
    },
    rematchBest: () => Math.max(0, Math.round(Number(W.rematchBest) || 0)),
    rematchNote: (n) => noteRematchStreak(n),
    spent: () => Math.max(0, Math.round(Number(W.spentMoney) || 0)),
    /* 순위표 가독성 — 오프라인 시간 칩이 없고 닉네임이 잘리지 않는지 */
    rankDom: () => [...document.querySelectorAll('#rkList .rk-row')].map((li) => {
      const nm = li.querySelector('.rk-nm b');
      const ti = li.querySelector('.rk-ti');
      const val = li.querySelector('.rk-val b');
      return {
        nick: nm ? String(nm.textContent || '') : '',
        nickW: nm ? Math.round(nm.getBoundingClientRect().width) : 0,
        nickClipped: nm ? (nm.scrollWidth > nm.clientWidth + 1) : false,
        title: ti ? String(ti.textContent || '') : '',
        titleClipped: ti ? (ti.scrollWidth > ti.clientWidth + 1) : false,
        val: val ? String(val.textContent || '') : '',
        dot: !!li.querySelector('.rk-dot'),
        chip: !!li.querySelector('.live-chip'),
        text: String(li.textContent || '').replace(/\s+/g, ' ').trim(),
        rowOverflow: Math.max(0, li.scrollWidth - li.clientWidth),
      };
    }),
    sellCos: (kind, id) => sellCos(kind, id),
    sellable: (kind, id) => sellableItem(cosItemOf(kind, id)),
    sellValue: (kind, id) => sellValueOf(cosItemOf(kind, id)),
    shopSells: (kind, id) => shopSells(cosItemOf(kind, id)),
    cosModalState: () => {
      const b = $('#cosBody');
      return {
        open: !!($('#modalCos') && !$('#modalCos').hidden),
        buyButtons: b ? b.querySelectorAll('[data-cosbuy]').length : 0,
        priceTags: b ? b.querySelectorAll('.cos-price:not(.mine)').length : 0,
        items: b ? b.querySelectorAll('.cos-item').length : 0,
        tab: COS_TAB,
      };
    },
    shopModalState: () => {
      const b = $('#shopBody');
      return {
        open: !!($('#modalShop') && !$('#modalShop').hidden),
        tab: SHOP_TAB,
        items: b ? b.querySelectorAll('.cos-item').length : 0,
        sellButtons: b ? b.querySelectorAll('[data-sell]').length : 0,
        buyConfirm: !!$('#cosBuy'), sellConfirm: !!$('#cosSell'),
      };
    },
    suspState: () => ({ me: iAmSuspended(), list: suspList(), renames: Object.assign({}, SYS.renames || {}) }),
    applyCmd: (cmd) => { applySysCmd(cmd); return true; },
    /* a210 — 🎉 이벤트 · 🎁 전체 뿌리기 · 🎁 무료 뽑기권 검증 훅 */
    openEvent: () => { openEvent(); return true; },
    eventState: () => ({
      open: !!($('#modalEvent') && !$('#modalEvent').hidden),
      cards: evCards().map((e) => (e && e.builtin === 'secret' ? SECRET_EV_ID : (e && e.id) || '')),
      cardTitles: [...document.querySelectorAll('#eventBody .ev-card .ev-tt b')].map((b) => String(b.textContent || '').trim()),
      empty: !!document.querySelector('#eventBody .ev-empty'),
      emptyText: document.querySelector('#eventBody .ev-empty') ? String(document.querySelector('#eventBody .ev-empty').textContent || '').trim() : '',
      badge: { dot: !!($('#evDot') && !$('#evDot').hidden), cls: $('#btnEvent') ? String($('#btnEvent').className) : '' },
      secret: { revealed: secretUnlockedCount(), used: !!W.secretBoxFreeUsed, card: !!document.querySelector('#eventBody .ev-card.secret') },
      list: (EVS.list || []).map((e) => ({ id: e.id, kind: e.kind, title: e.title, goal: e.goal, target: e.target, tol: e.tol, on: e.on, live: evLive(e), reached: evReached(e), claimed: evClaimed(e), tries: e.tries, reward: Object.assign({}, e.reward) })),
      prog: JSON.parse(JSON.stringify(W.evProg || {})),
      triesToday: JSON.parse(JSON.stringify(W.evTries || {})),
      claimButtons: [...document.querySelectorAll('#eventBody [data-evclaim]')].map((b) => b.dataset.evclaim),
    }),
    evPublish: (list) => { publishEvents(list || []); return EVS.list.map((e) => e.id); },
    evMake: (raw) => { const ev = normEvent(Object.assign({ id: 'e' + Date.now().toString(36), at: Date.now() }, raw || {})); return ev; },
    evAdd: (raw) => {
      const ev = normEvent(Object.assign({ id: 'e' + Date.now().toString(36), at: Date.now() }, raw || {}));
      if (!ev) return null;
      publishEvents([ev].concat(EVS.list).slice(0, EV_MAX));
      return ev;
    },
    evClear: () => { publishEvents([]); return true; },
    evClaim: (id) => evClaim(id),
    evHand: (info) => { evOnHand(info || {}); return JSON.parse(JSON.stringify(W.evProg || {})); },
    evTimerStart: (id) => evTimerStart(EVS.list.find((x) => x.id === id)),
    evTimerStop: (id) => evTimerStop(EVS.list.find((x) => x.id === id)),
    evTimerState: () => ({ on: EVT.on, id: EVT.id, hide: EVT.hide, last: EVT.last ? Object.assign({}, EVT.last) : null }),
    evRps: (id, pick) => evRpsPlay(EVS.list.find((x) => x.id === id), pick),
    evLucky: (id, n) => evLuckyPlay(EVS.list.find((x) => x.id === id), n),
    tickets: () => Object.assign({}, W.tickets || {}),
    ticketGive: (box, n) => addTicket(box || 'secretbox', n || 1),
    ticketOpen: (box) => runGacha(box || 'secretbox', 1, { ticket: true }),
    giftSend: (payload) => {
      const body = Object.assign({ broadcastId: 'b' + Date.now().toString(36) + Net.rid(3), title: '테스트 선물', at: Date.now() }, payload || {});
      GIFT.last = body;
      return { ok: Net.publishSysGift(body), body };
    },
    giftClear: () => Net.clearSysGift(),
    giftState: () => ({ claimed: (W.claimedBroadcasts || []).slice(), last: GIFT.last ? Object.assign({}, GIFT.last) : null }),
    giveItemCmd: (kind, id) => { applySysCmd({ act: 'giveItem', kind, id, cid: 't' + Date.now().toString(36) }); return { owned: (W.cosOwned || []).slice(), newCos: (W.newCos || []).slice() }; },
    admEventRender: () => { renderAdmEvent(); return true; },
    admGiftRender: () => { renderAdmGift(); return true; },
    suspBlock: (what) => suspBlock(what),
    streakOf: (pid) => { const p = T ? T.players.find((x) => x.id === pid) : null; return p ? streakOfSeat(p) : null; },
    shopPrices: () => shopCatalog().map((x) => {
      const it = x.kind === 'em' ? EMOTE_BY_ID[x.id] : cosItemOf(x.kind, x.id);
      return { kind: x.kind, id: x.id, name: x.name, list: listPriceOf(it), price: shopPriceOf(it), off: shopOffOf(it), owned: cosOwned(x.id) };
    }),
    shopState: () => ({ off: shopOffPct(), lock: shopLockedNow(), lockReason: shopLockReason(), achMult: achBoost(), promo: Object.assign({}, shopCfg().promo), promoMsg: SYS.promoMsg || '', prices: Object.assign({}, shopCfg().prices), gemPrices: Object.assign({}, shopCfg().gemPrices || {}), gachaOff: gachaOffPct() }),
    /* a45 — 💎 보석 · 🎁 상자 뽑기 검증 훅 */
    gems: () => gemsVal(),
    gemSet: (n) => { W.gems = Math.max(0, Math.round(Number(n) || 0)); saveWallet(); renderGemBits(); renderHome(); return gemsVal(); },
    gemRewarded: () => Object.keys(W.gemRw || {}),
    chGemRewarded: () => Object.keys(W.chGemRw || {}),
    openGacha, renderGacha,
    gachaBoxes: () => visibleGachas().map((b) => ({
      id: b.id, name: b.name, price: gachaPrice(b), base: b.price, gemPrice: Math.max(0, Math.round(Number(b.gems) || 0)), lv: b.lv, cat: b.cat || '', secret: !!b.secret,
      drops: b.drops.map((d) => ({ label: d.label, w: d.w, gems: d.gems || null, chips: d.chips || null, item: d.item || '', rarity: d.rarity || '', jack: !!d.jack })),
      pool: (b.cat ? catPool(b) : BOX_ITEM_POOL.filter((it) => b.drops.some((d) => d.item === it.rarity))).map((it) => ({ id: it.id, name: it.name, rarity: it.rarity, kind: it.kind })),
    })),
    gachaRun: (id, n) => runGacha(id, n),
    gachaOdds: (id) => { GZ_ODDS[id] = !GZ_ODDS[id]; renderGacha(); return !!GZ_ODDS[id]; },
    gachaFx: () => {
      const root = $('#gachaFx');
      return {
        on: GZ.on, done: GZ.done, best: GZ.best, hidden: !!(root && root.hidden),
        cls: root ? root.className : '',
        shake: !!(root && root.classList.contains('shake')),
        cards: [...document.querySelectorAll('#gfxCards .gfx-card')].map((c) => ({
          cls: c.className, name: (c.querySelector('.gfx-card-nm') || {}).textContent || '',
          shown: c.classList.contains('on'),
        })),
        skipHidden: !!($('#gfxSkip') && $('#gfxSkip').hidden),
        sum: ($('#gfxSum') || {}).textContent || '',
        burst: document.querySelectorAll('#gfxBurst i').length,
      };
    },
    gachaSkip: () => { revealGacha(true); return true; },
    gachaClose: () => closeGachaFx(),
    gachaLast: () => (GZ.last ? JSON.parse(JSON.stringify(GZ.last)) : null),
    gachaPrices: () => visibleGachas().map((b) => ({ id: b.id, price: gachaPrice(b), base: b.price, gemPrice: Math.max(0, Math.round(Number(b.gems) || 0)) })),
    boxPool: () => BOX_ITEM_POOL.map((it) => ({ kind: it.kind, id: it.id, name: it.name, rarity: it.rarity })),
    rarityRefund: () => JSON.parse(JSON.stringify(RARITY)),
    gemShop: () => ['bd', 'fr', 'ti'].map((kind) => ({
      kind,
      items: (COS_LISTS[kind] || []).filter((it) => it.gem || it.gacha).map((it) => ({
        id: it.id, name: it.name, gem: gemPriceOf(it), gemNow: shopGemPriceOf(it),
        gacha: !!it.gacha, rarity: it.rarity || '', owned: cosOwned(it.id), unlocked: cosUnlocked(it),
      })),
    })),
    buyGem: (kind, id) => buyCos(kind, id),
    shopBuy: (kind, id) => buyCos(kind, id),
    saveCode: () => packSave(),
    unpackCode: (code) => unpackSave(code),
    /* 예전 유저 시뮬레이션 — 쩐 보상만 이미 받은 상태로 만든다(보석은 미수령) */
    achLegacyChips: (id) => {
      if (!W.achRw || typeof W.achRw !== 'object') W.achRw = {};
      W.achRw[id] = Date.now();
      if (W.gemRw) delete W.gemRw[id];
      saveWallet();
      return { chips: !!W.achRw[id], gem: !!(W.gemRw || {})[id] };
    },
    chLegacyChips: (n) => {
      if (!W.chRw || typeof W.chRw !== 'object') W.chRw = {};
      W.chRw[Number(n) || 1] = Date.now();
      if (W.chGemRw) delete W.chGemRw[Number(n) || 1];
      saveWallet();
      return { chips: !!W.chRw[Number(n) || 1], gem: !!(W.chGemRw || {})[Number(n) || 1] };
    },
    publishConfig: (patch) => publishLiveConfig(patch || {}),
    admConsoleRender: () => { renderAdminConsole(); return true; },
    admShopRender: () => { renderAdmShop(); return true; },
    applyConfigRemote: (patch) => { applySys('config', patch || {}, { remote: true }); return true; },
    openCoupon: () => openCouponBox(),
    epicCheck: (res) => epicWinCheck(res),
    epicOn: () => !!document.querySelector('.epicwin'),
    ctx: (pid) => {
      const p = pid ? byId(pid) : myPlayer();
      return p ? ctxOf(p) : null;
    },
    hud: () => ({
      on: !!($('#aiHud') && !$('#aiHud').hidden),
      sent: W.aiSent | 0,
      rating: W.aiRating | 0,
      avg: Math.round(tableAvgChips()),
      domSent: $('#ahSent') ? $('#ahSent').textContent : '',
      domRating: $('#ahRating') ? $('#ahRating').textContent : '',
    }),
    bustAi: (pid, force) => {
      const p = byId(pid);
      if (!p || !p.isBot) return null;
      const before = T.players.filter((q) => q.id !== p.id && q.chips > 0).map((q) => q.chips);
      p.chips = 0;
      if (force) ENTER_FORCE = force;
      const out = replaceBrokeAi([p]);
      W.aiSent = (W.aiSent | 0) + 1;
      sync();
      return {
        before, newChips: p.chips, name: p.nick,
        lo: before.length ? Math.min(...before) : 0,
        hi: before.length ? Math.max(...before) : 0,
        entered: out.length,
        grade: p.prof ? p.prof.grade || null : null,
        gradeName: p.prof ? SD.gradeNameOf(p.prof) : '',
        skill: p.prof ? p.prof.skill : null,
        style: p.prof ? SD.styleNameOf(p.prof) : '',
        top: before.length ? Math.max(...before) : 0,
      };
    },
    /* a211 — 연승(순이익 1위만) · 계정 찾기 검증 훅 */
    streaks: () => (T && T.players ? T.players.map((p) => ({
      id: p.id, nick: p.nick, streak: Math.max(0, Math.round(Number(p.streak) || 0)), chips: p.chips, folded: !!p.folded,
    })) : []),
    streakTop: (res) => {
      const t = streakTopOf(res || (T && T.result) || {});
      return { top: t.top, tops: t.tops, tied: t.tied, best: t.best, map: t.map };
    },
    acct: () => ({
      id: ACC && ACC.id, nick: ACC && ACC.nick,
      hint: ACC ? Store.hintQuizOf(ACC.id) : null,
      list: Store.list(),
      accounts: (() => { try { return JSON.parse(localStorage.getItem('pickle.accounts.v1') || '{}'); } catch (e) { return null; } })(),
    }),
    acctSearch: (q) => Store.search(q || {}),
    openFind: (tab) => { openFind(tab || 'id'); return true; },
    findState: () => ({ tab: findTab, step: FIND.step, nick: FIND.nick, accId: FIND.accId, how: FIND.how, open: !!(($('#modalFind') || {}).hidden === false) }),
    stats: () => JSON.parse(JSON.stringify(statsOf())),
    /* a211 — 최근 10경기 검증 훅 */
    recent: () => recentPub(),
    presenceList: () => (Net.presenceList ? Net.presenceList() : []),
    recentAdd: (e) => { const r = addRecentHand(e || {}); saveWallet(); return r; },
    openStats: () => openStats(),
    resetStats: () => { resetStats(); return JSON.parse(JSON.stringify(statsOf())); },
    specialRoll: () => specialRoll(),
    forceNext: (kind) => { ENTER_FORCE = kind || null; },
    get entryBanner() { return G.entryBanner || null; },
    setNick: (n) => { W.nick = n; saveWallet(); Net.setNick(n); renderHome(); },
    goHome, goNick,
    /* 사운드 검증 — 이펙트별 효과음을 직접 울려 보고 상태를 확인 */
    audio: () => ({
      ctx: !!actx, state: actx ? actx.state : 'none', ready: audioReady, muted: !!W.muted,
      master: master ? Number(master.gain.value.toFixed(3)) : null,
      comp: comp ? Number(comp.threshold.value) : null,
    }),
    sfxList: () => Object.keys(sfx),
    sfxLog: () => SFX_SEEN.slice(-60),
    playSfx: (name, arg) => {
      const f = sfx[name];
      if (typeof f !== 'function') return false;
      f(arg);
      return true;
    },
    setMuted: (v) => { W.muted = !!v; saveWallet(); applyMuteLevel(); return W.muted; },
    unlockAudio: () => { unlockAudio(); return actx ? actx.state : 'none'; },
  };

  boot();

  /* v2.24.0 — 내가 사륜안 스킨을 쓰고 있으면 각성 움짤을 미리 받아 둔다 */
  setTimeout(() => { try { if (myCardSkin() === SHARINGAN_SKIN) sharinganPreload(); } catch (e) { /* ignore */ } }, 2200);

  /* a48 — 홈 특가 배너는 7초마다 다른 특가로 돌아간다 · 무료 상자 남은 시간은 1초마다 */
  setInterval(() => {
    if (screen !== 'scHome') return;
    const list = todayDeals();
    if (list.length > 1) { dealIdx = (dealIdx + 1) % list.length; renderDeal(); }
  }, 7000);
  setInterval(() => { try { tickFreeBoxes(); } catch (e) { /* ignore */ } }, 1000);
  /* v2.13.0 — 기한이 지난 대출은 앱을 켜 둔 동안에도 연체 표시·자동 추심 */
  setInterval(() => {
    if (!W.loan || !loanIsOverdue(W)) return;
    /* 판이 진행 중일 때는 자동 추심을 미룬다 — 판이 끝날 때(recordHandStats) 정산한다 */
    if (screen === 'scGame' && T && T.phase !== 'result' && T.phase !== 'idle') return;
    const r = syncLoanState();
    if (r && (r.marked || r.taken)) {
      if (screen === 'scHome') { try { renderHome(); } catch (e) { /* ignore */ } }
      if ($('#modalBank') && !$('#modalBank').hidden) { try { renderBank(); renderCredit(); } catch (e) { /* ignore */ } }
      if ($('#modalShop') && !$('#modalShop').hidden) { try { renderShop(); } catch (e) { /* ignore */ } }
      if ($('#modalGacha') && !$('#modalGacha').hidden) { try { renderGacha(); } catch (e) { /* ignore */ } }
    }
  }, 15000);
  /* v2.14.0 — 💰 통장 이자 정산: 하루가 지나면 앱을 켜 둔 동안에도 자동 지급
     판이 돌아가는 중에는 알림 없이(silent) 통장에만 더한다 */
  setInterval(() => {
    try {
      const playing = screen === 'scGame' && T && T.phase !== 'result' && T.phase !== 'idle';
      settleBankInterest({ silent: playing });
    } catch (e) { /* ignore */ }
  }, 20000);
  /* 통장 화면의 다음 이자 카운트다운 — 창이 열려 있을 때만 1초마다 */
  setInterval(() => {
    if (!$('#modalBank') || $('#modalBank').hidden) return;
    if (CREDIT.tab !== 'bank') return;
    try { renderBankInterest(); } catch (e) { /* ignore */ }
  }, 1000);
})();
