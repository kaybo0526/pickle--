'use strict';
/* =========================================================
   서바이벌 — 업적 · 꾸미기 · 순위 · 친구 · 관리자 콘솔
   · 섯다(seotda)의 a41~a43 업데이트를 서바이벌에 맞게 옮긴 모듈
   · 계정 저장소(pickle.accounts.v1)와 꾸미기(cos/cosOwned)는 섯다와 공용
   · 판 기록은 app.js(PROF)에 쌓이고, 이 파일은 그 위에서 읽고 그린다
   ========================================================= */
(function (global) {
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const VERSION = '1.1.0';
  const VERSION_TEXT = 'v' + VERSION;
  const fmt = (n) => Math.round(Number(n) || 0).toLocaleString('ko-KR');

  /* =========================================================
     꾸미기 — 아바타 · 테두리 · 칭호 · 배경
     · 섯다의 저장값(seotda.v3.<계정>)을 그대로 읽어 서로 맞춘다
     ========================================================= */
  const AVATARS = [
    { id: 'sa0', e: '🙂', name: '새내기', free: true },
    { id: 'sa1', e: '🐯', name: '호랑이', req: 'first_win' },
    { id: 'sa2', e: '🦊', name: '여우', req: 'play10' },
    { id: 'sa3', e: '🎯', name: '과녁', req: 'bw_zero1' },
    { id: 'sa4', e: '🏹', name: '사냥꾼', req: 'tg_try3' },
    { id: 'sa5', e: '🃏', name: '광대', req: 'dp_double5' },
    { id: 'sa6', e: '🕵️', name: '탐정', req: 'hw_sim95' },
    { id: 'sa7', e: '🔥', name: '불꽃', req: 'streak5' },
    { id: 'sa8', e: '💀', name: '해골', req: 'streak7' },
    { id: 'sa9', e: '👑', name: '왕관', req: 'all8' },
    { id: 'sa10', e: '🐺', name: '늑대', ch: 1 },
    { id: 'sa11', e: '🦄', name: '유니콘', ch: 4 },
    { id: 'sa12', e: '🛡️', name: '운영자', admin: true },
    { id: 'sa13', e: '🌌', name: '성운', price: 180 },
  ];
  /* 섯다에서 쓰는 아바타 id → 이모지 (공용 꾸미기 표시용) */
  const SD_AV = {
    a0: '🙂', a1: '🐯', a2: '🦊', a3: '😈', a4: '🐲', a5: '🃏', a6: '🔥', a7: '👑',
    a8: '🦁', a9: '💀', a10: '👽', a11: '🎩', a12: '🐺', a13: '🦄', a20: '🛡️', a21: '👑',
  };
  const FRAMES = [
    { id: 'sf0', name: '기본', free: true, s: 'border-color:rgba(255,255,255,.14)' },
    { id: 'sf1', name: '청동', req: 'play10', s: 'border-color:#c08a5a;box-shadow:0 0 0 1px rgba(192,138,90,.5),0 0 16px rgba(192,138,90,.35)' },
    { id: 'sf2', name: '은빛', req: 'win10', s: 'border-color:#cfd8e3;box-shadow:0 0 0 1px rgba(207,216,227,.55),0 0 18px rgba(207,216,227,.3)' },
    { id: 'sf3', name: '황금', req: 'streak3', s: 'border-color:#e8c477;box-shadow:0 0 0 1px rgba(232,196,119,.6),0 0 20px rgba(232,196,119,.38)' },
    { id: 'sf4', name: '보랏빛', req: 'ma_longest3', s: 'border-color:#b18cf0;box-shadow:0 0 0 1px rgba(177,140,240,.55),0 0 18px rgba(177,140,240,.35)' },
    { id: 'sf5', name: '핏빛', req: 'dp_allin', s: 'border-color:#e0705f;box-shadow:0 0 0 1px rgba(224,112,95,.6),0 0 20px rgba(224,112,95,.35)' },
    { id: 'sf6', name: '무지개', req: 'all8', s: 'border-color:transparent;background:linear-gradient(140deg,#ffd9a0,#ff9fb1,#a6c8ff,#9ff0c8) border-box;box-shadow:0 0 22px rgba(255,190,220,.35)' },
    { id: 'sf10', name: '새싹', ch: 1, s: 'border-color:#8fd99f;box-shadow:0 0 0 1px rgba(143,217,159,.5),0 0 16px rgba(143,217,159,.3)' },
    { id: 'sf11', name: '은하', ch: 2, s: 'border-color:#9db6ff;box-shadow:0 0 0 1px rgba(157,182,255,.55),0 0 20px rgba(157,182,255,.34)' },
    { id: 'sf12', name: '용광로', ch: 3, s: 'border-color:#ffb066;box-shadow:0 0 0 1px rgba(255,176,102,.6),0 0 22px rgba(255,140,60,.4)' },
    { id: 'sf13', name: '전설', ch: 4, s: 'border-color:#ffe6a6;box-shadow:0 0 0 2px rgba(255,230,166,.6),0 0 26px rgba(255,210,120,.5)' },
    { id: 'sfp1', name: '실버 펄', price: 120, s: 'border-color:#e6eef7;box-shadow:0 0 0 1px rgba(230,238,247,.6),0 0 22px rgba(200,225,255,.42)' },
    { id: 'sfp2', name: '크림슨', price: 200, s: 'border-color:#ff7d6b;box-shadow:0 0 0 1px rgba(255,125,107,.65),0 0 24px rgba(255,80,60,.42)' },
    { id: 'sfp3', name: '홀로그램', price: 280, s: 'border-color:#a8f0ff;box-shadow:0 0 0 1px rgba(168,240,255,.6),0 0 26px rgba(140,220,255,.5)' },
    { id: 'sfa', name: '관리자', admin: true, s: 'border-color:#7ef0c0;box-shadow:0 0 0 1px rgba(126,240,192,.7),0 0 26px rgba(90,255,190,.55)' },
  ];
  const SD_FR = {
    f0: 'border-color:rgba(255,255,255,.14)', f1: 'border-color:#c08a5a', f2: 'border-color:#cfd8e3',
    f3: 'border-color:#e8c477', f4: 'border-color:#b18cf0', f5: 'border-color:#e0705f',
    f6: 'border-color:transparent;background:linear-gradient(140deg,#ffd9a0,#ff9fb1,#a6c8ff,#9ff0c8) border-box',
    f7: 'border-color:#8fd0a5', f8: 'border-color:#9aa3ae', f10: 'border-color:#8fd99f',
    f11: 'border-color:#9db6ff', f12: 'border-color:#ffb066', f13: 'border-color:#ffe6a6',
    fp1: 'border-color:#e6eef7', fp2: 'border-color:#ff7d6b', fp3: 'border-color:#a8f0ff',
    fp4: 'border-color:#ffd479', fp5: 'border-color:#c3a6ff', fa: 'border-color:#7ef0c0',
  };
  const TITLES = [
    { id: '', name: '없음', free: true },
    { id: 'st1', name: '첫 승', req: 'first_win' },
    { id: 'st2', name: '0의 사냥꾼', req: 'bw_zero5' },
    { id: 'st3', name: '트라이 장인', req: 'tg_try3' },
    { id: 'st4', name: '판돈 사냥꾼', req: 'dp_double5' },
    { id: 'st5', name: '경매의 신', req: 'ma_zero' },
    { id: 'st6', name: '시드 마스터', req: 'sp_noseed' },
    { id: 'st7', name: '한계의 사나이', req: 'hs_hit5' },
    { id: 'st8', name: '추리의 달인', req: 'hw_sim95' },
    { id: 'st9', name: '연승의 화신', req: 'streak5' },
    { id: 'st15', name: '입문 졸업', ch: 1 },
    { id: 'st16', name: '고수', ch: 3 },
    { id: 'st17', name: '전설', ch: 4 },
    { id: 'stp1', name: '밤의 승부사', price: 90 },
    { id: 'stp2', name: '천하제일', price: 220 },
    { id: 'sta', name: '관리자', admin: true },
  ];
  const SD_TI = {
    t1: '첫 승', t2: '광땡 사냥꾼', t3: '연승의 화신', t4: '구사 명인', t5: '보스 헌터', t6: '정상',
    t7: '살아난 자', t8: '열 번의 승리', t9: '족보 장인', t10: '큰손', t11: '판을 뒤집은 자',
    t12: '멋쟁이', t13: '최종 격파자', t14: '첫 관문', t15: '입문 졸업', t16: '고수', t17: '전설',
    tp1: '타짜의 후예', tp2: '밤의 승부사', tp3: '백억대 자산가', tp4: '천하제일 패왕', tp5: '불멸의 신화',
    ta: '관리자', tb: '총괄 운영자',
  };
  const BACKDROPS = [
    { id: 'sb0', name: '기본 펠트', free: true, s: 'radial-gradient(520px 240px at 50% -10%, rgba(110,199,155,.10), transparent 60%), linear-gradient(180deg,#0e1418,#0a0d11)' },
    { id: 'sb1', name: '미드나잇 오로라', price: 60, s: 'radial-gradient(560px 260px at 20% -10%, rgba(90,220,180,.20), transparent 62%), radial-gradient(420px 220px at 90% 110%, rgba(90,140,255,.16), transparent 60%), linear-gradient(180deg,#07120f,#080c12)' },
    { id: 'sb2', name: '황금 야경', price: 110, s: 'radial-gradient(560px 260px at 80% -10%, rgba(255,205,120,.20), transparent 62%), linear-gradient(180deg,#14100a,#0b0a08)' },
    { id: 'sb3', name: '네온 사이버', price: 160, s: 'radial-gradient(520px 240px at 15% 0%, rgba(255,80,200,.20), transparent 60%), radial-gradient(520px 240px at 90% 100%, rgba(80,230,255,.18), transparent 60%), linear-gradient(180deg,#0d0714,#07090f)' },
    { id: 'sb4', name: '심해 에메랄드', price: 220, s: 'radial-gradient(620px 300px at 50% -20%, rgba(60,220,200,.22), transparent 62%), linear-gradient(180deg,#04100f,#050a0c)' },
    { id: 'sb5', name: '우주 성운', price: 300, s: 'radial-gradient(520px 260px at 30% 0%, rgba(160,120,255,.24), transparent 62%), radial-gradient(460px 240px at 85% 90%, rgba(90,180,255,.18), transparent 60%), linear-gradient(180deg,#080615,#06080f)' },
  ];
  const SD_FR_NAME = {
    f0: '기본', f1: '청동', f2: '은빛', f3: '황금', f4: '보랏빛', f5: '핏빛', f6: '무지개', f7: '용비늘',
    f8: '무쇠', f10: '새싹', f11: '은하', f12: '용광로', f13: '전설', fp1: '실버 펄', fp2: '크림슨 블러드',
    fp3: '홀로그램 프리즘', fp4: '황금 용의 비늘', fp5: '코스믹 아우라', fa: '관리자',
  };
  const SD_BD_NAME = {
    b0: '기본 펠트', bp1: '미드나잇 오로라', bp2: '황금 벚꽃 야경', bp3: '네온 사이버펑크',
    bp4: '심해 에메랄드', bp5: '우주 성운', bp6: '황제의 금빛 전각',
  };
  const SD_BD = {
    b0: 'linear-gradient(180deg,#0e1418,#0a0d11)',
    bp1: 'radial-gradient(560px 260px at 20% -10%, rgba(90,220,180,.20), transparent 62%), linear-gradient(180deg,#07120f,#080c12)',
    bp2: 'radial-gradient(560px 260px at 80% -10%, rgba(255,205,120,.20), transparent 62%), linear-gradient(180deg,#14100a,#0b0a08)',
    bp3: 'radial-gradient(520px 240px at 15% 0%, rgba(255,80,200,.20), transparent 60%), linear-gradient(180deg,#0d0714,#07090f)',
    bp4: 'radial-gradient(620px 300px at 50% -20%, rgba(60,220,200,.22), transparent 62%), linear-gradient(180deg,#04100f,#050a0c)',
    bp5: 'radial-gradient(520px 260px at 30% 0%, rgba(160,120,255,.24), transparent 62%), linear-gradient(180deg,#080615,#06080f)',
    bp6: 'radial-gradient(560px 260px at 50% -10%, rgba(255,215,120,.24), transparent 62%), linear-gradient(180deg,#141007,#0a0906)',
  };

  /* =========================================================
     업적 — 4개 챕터 (입문 · 숙련 · 고수 · 전설)
     챕터를 모두 깨면 피스 + 전용 꾸미기를 한 번 받는다
     ========================================================= */
  const ACH_CH = [
    { n: 1, ic: '🌱', name: '입문', lv: '쉬움', tone: 'c1', pieces: 30, cos: { av: 'sa10', fr: 'sf10', ti: 'st15' }, note: '서바이벌에 처음 발을 들인 사람이 하루 안에 깨는 것들' },
    { n: 2, ic: '⚔️', name: '숙련', lv: '보통 I', tone: 'c2', pieces: 60, cos: { fr: 'sf11' }, note: '여덟 게임의 규칙이 손에 붙는 단계' },
    { n: 3, ic: '🏹', name: '고수', lv: '보통 II', tone: 'c3', pieces: 120, cos: { fr: 'sf12', ti: 'st16' }, note: '게임마다 한 방씩 노려야 하는 단계' },
    { n: 4, ic: '👑', name: '전설', lv: '어려움', tone: 'c4', pieces: 240, cos: { av: 'sa11', fr: 'sf13', ti: 'st17' }, note: '시드·시간·HIT·무실점·올인·포로 — 한 번 나오기 힘든 판을 실제로 잡아야 하는 단계' },
  ];
  /* val(p) → 진행 수치. goal 이상이면 달성 */
  const ACH = [
    /* ── Ch.1 입문 (쉬움) ── */
    { id: 'play1', ch: 1, ic: '🎬', name: '첫 판', desc: '아무 게임이나 한 판을 칩니다', goal: 1, rw: 2, val: (p) => totPlayed(p) },
    { id: 'first_win', ch: 1, ic: '🥇', name: '첫 승리', desc: '한 판을 이깁니다', goal: 1, rw: 3, val: (p) => totWins(p) },
    { id: 'play5', ch: 1, ic: '🎲', name: '5판 플레이', desc: '모든 게임 합쳐 5판', goal: 5, rw: 2, val: (p) => totPlayed(p) },
    { id: 'win3', ch: 1, ic: '🎖️', name: '3승', desc: '누적 3승', goal: 3, rw: 3, val: (p) => totWins(p) },
    { id: 'play10', ch: 1, ic: '🎴', name: '10판 플레이', desc: '모든 게임 합쳐 10판', goal: 10, rw: 3, val: (p) => totPlayed(p) },
    { id: 'bw_round10', ch: 1, ic: '🃏', name: '라운드 10번', desc: '흑과 백에서 10라운드를 치릅니다', goal: 10, rw: 2, val: (p) => p.rounds },
    { id: 'bw_zero1', ch: 1, ic: '0️⃣', name: '0으로 8 잡기', desc: '흑과 백에서 0으로 상대의 8을 잡습니다', goal: 1, rw: 3, val: (p) => p.zeroCatch },
    { id: 'tg_play1', ch: 1, ic: '♟️', name: '십이장기 첫 판', desc: '십이장기를 한 판 둡니다', goal: 1, rw: 2, val: (p) => p.tg.played },
    { id: 'dp_play1', ch: 1, ic: '🂠', name: '양면포커 첫 판', desc: '양면포커를 한 판 합니다', goal: 1, rw: 2, val: (p) => p.dp.played },
    { id: 'multi_play1', ch: 1, ic: '👥', name: '다인전 첫 판', desc: '다인전 5게임 중 하나를 한 판', goal: 1, rw: 2, val: (p) => multiPlayed(p) },

    /* ── Ch.2 숙련 (보통 I) ── */
    { id: 'win10', ch: 2, ic: '✌️', name: '10승', desc: '누적 10승', goal: 10, rw: 4, val: (p) => totWins(p) },
    { id: 'streak3', ch: 2, ic: '⚡', name: '3연승', desc: '3판 연속 승리', goal: 3, rw: 4, val: (p) => totStreak(p) },
    { id: 'play50', ch: 2, ic: '🎯', name: '50판 플레이', desc: '모든 게임 합쳐 50판', goal: 50, rw: 4, val: (p) => totPlayed(p) },
    { id: 'tg_win3', ch: 2, ic: '♚', name: '십이장기 3승', desc: '십이장기에서 3승', goal: 3, rw: 4, val: (p) => p.tg.wins },
    { id: 'dp_win3', ch: 2, ic: '🃏', name: '양면포커 3승', desc: '양면포커에서 3승', goal: 3, rw: 4, val: (p) => p.dp.wins },
    { id: 'ma_top3_3', ch: 2, ic: '📈', name: '경매 3번 입상', desc: '마이너스 경매 2에서 3위 안에 3번', goal: 3, rw: 4, val: (p) => p.ma.top3 },
    { id: 'sp_win2', ch: 2, ic: '🌱', name: '시드 포커 2승', desc: '시드 포커에서 2번 우승', goal: 2, rw: 4, val: (p) => p.sp.wins },
    { id: 'ta_top3_3', ch: 2, ic: '⏱️', name: '시간 경매 3번 입상', desc: '시간 경매에서 3위 안에 3번', goal: 3, rw: 4, val: (p) => p.ta.top3 },
    { id: 'hs_top2_3', ch: 2, ic: '🂡', name: 'HIT, STAY 결승 3번', desc: 'HIT, STAY에서 2위 안에 3번', goal: 3, rw: 4, val: (p) => p.hs.top2 },
    { id: 'hw_correct5', ch: 2, ic: '🔤', name: '히든 워드 정답 5회', desc: '히든 워드에서 정답을 5번 맞힙니다', goal: 5, rw: 4, val: (p) => p.hw.correct },

    /* ── Ch.3 고수 (보통 II) ── */
    { id: 'win30', ch: 3, ic: '🏆', name: '30승', desc: '누적 30승', goal: 30, rw: 6, val: (p) => totWins(p) },
    { id: 'streak5', ch: 3, ic: '🔥', name: '5연승', desc: '5판 연속 승리', goal: 5, rw: 8, val: (p) => totStreak(p) },
    { id: 'play100', ch: 3, ic: '🏅', name: '100판 플레이', desc: '모든 게임 합쳐 100판', goal: 100, rw: 6, val: (p) => totPlayed(p) },
    { id: 'bw_zero5', ch: 3, ic: '🌟', name: '0으로 8 잡기 5회', desc: '흑과 백에서 0으로 8을 5번 잡습니다', goal: 5, rw: 8, val: (p) => p.zeroCatch },
    { id: 'tg_try3', ch: 3, ic: '🚩', name: '트라이 3승', desc: '십이장기 트라이(끝줄 버티기)로 3승', goal: 3, rw: 8, val: (p) => p.tg.tryWins },
    { id: 'dp_double5', ch: 3, ic: '💰', name: '양면베팅 5승', desc: '양면포커 양면베팅 성공 5회', goal: 5, rw: 8, val: (p) => p.dp.doubleWin },
    { id: 'ma_longest3', ch: 3, ic: '🔗', name: '연속 상쇄 3', desc: '마이너스 경매 2에서 연속 상쇄 3회', goal: 3, rw: 8, val: (p) => p.ma.longest },
    { id: 'sp_seedflip3', ch: 3, ic: '🔄', name: '시드 역전 3회', desc: '시드 포커에서 시드로 뒤집어 3번 승리', goal: 3, rw: 8, val: (p) => p.sp.seedFlip },
    { id: 'hs_closest3', ch: 3, ic: '📏', name: '한계 3 이내', desc: 'HIT, STAY에서 한계까지 3 이내로 붙어 봅니다', goal: 1, rw: 8, val: (p) => (p.hs.closest != null && p.hs.closest <= 3 ? 1 : 0) },
    { id: 'hw_correct15', ch: 3, ic: '🧠', name: '정답 15회', desc: '히든 워드 정답 누적 15회', goal: 15, rw: 8, val: (p) => p.hw.correct },

    /* ── Ch.4 전설 (어려움) ── */
    { id: 'streak7', ch: 4, ic: '🚀', name: '7연승', desc: '7판 연속 승리', goal: 7, rw: 12, val: (p) => totStreak(p) },
    /* 보준님 지정 하드코어 6종 — 각 게임의 실제 판정 플래그에 연결 */
    { id: 'tg_nodrop', ch: 4, ic: '🕊️', name: '포로 없는 승리', desc: '십이장기에서 포로를 한 번도 내려놓지 않고 승리', goal: 1, rw: 14, val: (p) => p.tg.noDropWin },
    { id: 'dp_allin', ch: 4, ic: '💥', name: '양면 올인 승리', desc: '양면포커에서 양면 베팅 올인으로 이기고 경기까지 승리', goal: 1, rw: 14, val: (p) => p.dp.allinDblWin },
    { id: 'ma_zero', ch: 4, ic: '0️⃣', name: '무실점 우승', desc: '마이너스 경매 2에서 0점 이하로 1위', goal: 1, rw: 14, val: (p) => p.ma.zeroWin },
    { id: 'sp_noseed', ch: 4, ic: '🌾', name: '시드 없이 우승', desc: '시드 포커에서 아무도 시드를 깔지 않은 판을 1위로 마무리', goal: 1, rw: 14, val: (p) => p.sp.noSeedWin },
    { id: 'hs_hit5', ch: 4, ic: '🎈', name: 'HIT 5번 우승', desc: 'HIT, STAY에서 HIT을 5번 이상 받고 1위', goal: 1, rw: 14, val: (p) => p.hs.hit5Win },
    { id: 'hw_sim95', ch: 4, ic: '🎯', name: '95% 추리', desc: '히든 워드 힌트 유사도 95% 이상', goal: 95, rw: 14, val: (p) => p.hw.bestSim },
    { id: 'ta_left50', ch: 4, ic: '⏳', name: '50초 남기고 우승', desc: '시간 경매에서 남은 시간 50초 이상으로 1위', goal: 1, rw: 12, val: (p) => p.ta.left50Win },
    { id: 'bw_perfect', ch: 4, ic: '🛡️', name: '무실점 승리', desc: '흑과 백에서 상대에게 한 점도 주지 않고 승리', goal: 1, rw: 12, val: (p) => p.perfectWin },
    { id: 'multi_first5', ch: 4, ic: '🥇', name: '다인전 우승 5회', desc: '다인전 5게임에서 합쳐 5번 우승', goal: 5, rw: 12, val: (p) => multiWins(p) },
    { id: 'all8', ch: 4, ic: '🎖️', name: '여덟 게임 정복', desc: '8개 게임 모두에서 1승 이상', goal: 8, rw: 20, val: (p) => gamesWon(p) },
  ];
  function multiPlayed(p) { return (p.ma.played | 0) + (p.sp.played | 0) + (p.ta.played | 0) + (p.hs.played | 0) + (p.hw.played | 0); }
  /* 8개 게임을 합친 전체 전적 — 홈·통계·순위가 같은 숫자를 쓰게 한다 */
  function totPlayed(p) { return (p.played | 0) + (p.tg.played | 0) + (p.dp.played | 0) + multiPlayed(p); }
  function totWins(p) { return (p.wins | 0) + (p.tg.wins | 0) + (p.dp.wins | 0) + multiWins(p); }
  function totDraws(p) { return (p.draws | 0) + (p.tg.draws | 0) + (p.dp.draws | 0); }
  function totStreak(p) {
    return Math.max(p.bestStreak | 0, p.tg.bestStreak | 0, p.dp.bestStreak | 0, p.ma.bestStreak | 0,
      p.sp.bestStreak | 0, p.ta.bestStreak | 0, p.hs.bestStreak | 0, p.hw.bestStreak | 0);
  }
  function totals(p) {
    const w = p || prof();
    if (!w) return { played: 0, wins: 0, losses: 0, draws: 0, rate: 0, streak: 0, bestStreak: 0 };
    const played = totPlayed(w), wins = totWins(w), draws = totDraws(w);
    return {
      played, wins, draws,
      losses: Math.max(0, played - wins - draws),
      rate: played ? Math.round((wins / played) * 100) : 0,
      streak: w.streak | 0, bestStreak: totStreak(w),
    };
  }
  function multiWins(p) { return (p.ma.wins | 0) + (p.sp.wins | 0) + (p.ta.wins | 0) + (p.hs.wins | 0) + (p.hw.wins | 0); }
  function gamesWon(p) {
    let n = 0;
    if (p.wins > 0) n += 1;
    if (p.tg.wins > 0) n += 1;
    if (p.dp.wins > 0) n += 1;
    if (p.ma.wins > 0) n += 1;
    if (p.sp.wins > 0) n += 1;
    if (p.ta.wins > 0) n += 1;
    if (p.hs.wins > 0) n += 1;
    if (p.hw.wins > 0) n += 1;
    return n;
  }

  /* =========================================================
     상태
     ========================================================= */
  let api = null;
  let admin = false;
  let lastAct = Date.now();
  let tickTimer = null;
  let saveAcc = 0;
  let achTab = 1;
  let cosTab = 'av';
  let rankTab = 'pieces';
  let pendingInvite = null;
  let settingsCouponMsg = '';

  function prof() { return api && api.prof ? api.prof() : null; }
  function acc() { return api && api.acc ? api.acc() : null; }
  function save() { if (api && api.save) api.save(); }
  function toast(msg, bad) { if (api && api.toast) api.toast(msg, bad); }
  function screenName() { return api && api.screen ? api.screen() : ''; }
  /* 앱(app.js) 안쪽의 모달 헬퍼를 그대로 쓴다 — 이 파일은 IIFE 밖에서 돈다 */
  function openModal(id) { if (api && api.openModal) api.openModal(id); }
  function closeModal(id) { if (api && api.closeModal) api.closeModal(id); }

  const DAYKEY = () => {
    const d = new Date();
    const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    return key;
  };

  /* ---------------------------------------------------------
     프로필 확장 — 예전 프로필(업적 칸 없음)도 그대로 살린다
     --------------------------------------------------------- */
  function normProfile(p, raw) {
    const r = raw || {};
    p.playSec = Math.max(0, Math.round(Number(r.playSec) || 0));
    p.achAt = stampMap(r.achAt);
    p.achRw = stampMap(r.achRw);
    p.chRw = stampMap(r.chRw);
    p.cosOwned = Array.isArray(r.cosOwned) ? r.cosOwned.filter((x) => typeof x === 'string').slice(0, 200) : [];
    const c = r.cos && typeof r.cos === 'object' ? r.cos : {};
    p.cos = { av: String(c.av || 'sa0'), fr: String(c.fr || 'sf0'), ti: String(c.ti || ''), bd: String(c.bd || 'sb0') };
    p.cosLock = !!r.cosLock;
    p.friends = Array.isArray(r.friends) ? r.friends.filter((f) => f && f.nick).map((f) => ({ nick: String(f.nick).slice(0, 10), id: String(f.id || ''), at: Number(f.at) || 0 })).slice(0, 100) : [];
    p.frIn = Array.isArray(r.frIn) ? r.frIn.filter((f) => f && f.nick).map((f) => ({ nick: String(f.nick).slice(0, 10), id: String(f.id || ''), at: Number(f.at) || 0 })).slice(0, 60) : [];
    p.frOut = Array.isArray(r.frOut) ? r.frOut.filter((f) => f && f.nick).map((f) => ({ nick: String(f.nick).slice(0, 10), id: String(f.id || ''), at: Number(f.at) || 0 })).slice(0, 60) : [];
    const day = r.day && typeof r.day === 'object' ? r.day : {};
    p.day = { d: String(day.d || ''), w: Math.max(0, Math.round(Number(day.w) || 0)), l: Math.max(0, Math.round(Number(day.l) || 0)), dd: Math.max(0, Math.round(Number(day.dd) || 0)) };
    p.hideRank = !!r.hideRank;
    p.sysDone = Array.isArray(r.sysDone) ? r.sysDone.filter((x) => typeof x === 'string').slice(-40) : [];
    p.cpUsed = Array.isArray(r.cpUsed) ? r.cpUsed.filter((x) => typeof x === 'string').slice(-60) : [];
    return p;
  }
  function stampMap(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object') return out;
    Object.keys(raw).slice(0, 300).forEach((k) => {
      const t = Number(raw[k]);
      if (t > 0) out[String(k).slice(0, 24)] = t;
    });
    return out;
  }

  /* ---------------------------------------------------------
     업적 계산
     --------------------------------------------------------- */
  function achList(p) {
    const w = p || prof();
    if (!w) return [];
    return ACH.map((a) => {
      let raw = 0;
      try { raw = Math.max(0, Number(a.val(w)) || 0); } catch (e) { raw = 0; }
      return Object.assign({}, a, { cur: Math.min(a.goal, raw), done: raw >= a.goal, rwNow: Math.max(0, Math.round((a.rw | 0) * achBoost())) });
    });
  }
  function achDone(id, p) {
    const a = ACH.find((x) => x.id === id);
    if (!a) return false;
    const w = p || prof();
    if (!w) return false;
    try { return Math.max(0, Number(a.val(w)) || 0) >= a.goal; } catch (e) { return false; }
  }
  function chapterMeta(n) { return ACH_CH.find((c) => c.n === n) || ACH_CH[0]; }
  function chapRewarded(n) { const p = prof(); return !!(p && p.chRw && p.chRw[n]); }
  function chapterInfo(n) {
    const meta = chapterMeta(n);
    const list = achList().filter((a) => a.ch === meta.n);
    const done = list.filter((a) => a.done).length;
    return Object.assign({}, meta, {
      pieces: Math.max(0, Math.round((meta.pieces | 0) * achBoost())),
      rawPieces: Math.max(0, meta.pieces | 0),
      list, done, total: list.length,
      cleared: list.length > 0 && done === list.length,
      claimed: chapRewarded(meta.n),
    });
  }
  /** 홈 「업적」 칸·챕터 탭의 빨간 숫자 — 달성했지만 아직 안 받은 보상 수 */
  function achUnclaimed() {
    const p = prof();
    if (!p) return 0;
    let n = 0;
    achList(p).forEach((a) => { if (a.done && a.rw > 0 && !(p.achRw || {})[a.id]) n += 1; });
    ACH_CH.forEach((c) => { const info = chapterInfo(c.n); if (info.cleared && !info.claimed) n += 1; });
    return n;
  }
  function achUnclaimedOf(n) {
    const p = prof();
    if (!p) return 0;
    let k = achList(p).filter((a) => a.ch === n && a.done && a.rw > 0 && !(p.achRw || {})[a.id]).length;
    const info = chapterInfo(n);
    if (info.cleared && !info.claimed) k += 1;
    return k;
  }
  function achProgress() {
    const l = achList();
    return { done: l.filter((a) => a.done).length, total: l.length };
  }

  /* ---------------------------------------------------------
     꾸미기 상태 — 섯다 지갑(seotda.v3.<계정>)과 맞춘다
     --------------------------------------------------------- */
  const SD_KEY = (id) => 'seotda.v3.' + id;
  function sdWallet() {
    const a = acc();
    if (!a) return null;
    try {
      const raw = JSON.parse(localStorage.getItem(SD_KEY(a.id)) || 'null');
      return raw && typeof raw === 'object' ? raw : null;
    } catch (e) { return null; }
  }
  /** 섯다에서 쩐으로 산 꾸미기(공용) */
  function sharedOwned() {
    const w = sdWallet();
    return Array.isArray(w && w.cosOwned) ? w.cosOwned : [];
  }
  function cosOwned(id) {
    const p = prof();
    if (!p || !id) return false;
    return (p.cosOwned || []).indexOf(id) >= 0 || sharedOwned().indexOf(id) >= 0;
  }
  function cosItem(list, id) { return list.find((x) => x.id === id) || null; }

  /* ---- 상점 운영 — 관리자 콘솔이 정한 할인·개별 가격·특가·잠금 · 업적 보상 배율 ---- */
  function shopCfg() { return SYS.shop || SYS_DEF.shop; }
  const shopOffPct = () => clamp(Math.round(Number(shopCfg().off) || 0), 0, 95);
  const shopLockedNow = () => !!shopCfg().lock && !admin;
  const achBoost = () => clamp(Math.round((Number(SYS.achMult) || 1) * 10) / 10, 1, 5);
  const listPriceOf = (it) => Math.max(0, Math.round(Number(it && it.price) || 0));
  /** 실제 결제 가격 — 지정가 → 특가 → 전체 할인 */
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
    return p;
  }
  function shopOffOf(it) {
    const base = listPriceOf(it);
    const p = shopPriceOf(it);
    if (!base || p >= base) return 0;
    return Math.max(1, Math.round((1 - p / base) * 100));
  }
  /** 콘솔에서 다루는 상품 목록 */
  function shopCatalog() {
    const out = [];
    [['av', AVATARS], ['fr', FRAMES], ['ti', TITLES], ['bd', BACKDROPS]].forEach(([kind, list]) => {
      list.forEach((it) => { if (listPriceOf(it)) out.push({ kind, id: it.id, name: it.name || it.id, price: listPriceOf(it) }); });
    });
    return out;
  }
  /** 섯다 지갑에 있는 장식(장착·소장)을 이 목록에도 올린다 — 한쪽에서 산 장식을 다른 쪽에서도 */
  function sharedIds() {
    const w = sdWallet();
    const out = { av: [], fr: [], ti: [], bd: [] };
    if (!w) return out;
    const c = w.cos || {};
    if (c.av) out.av.push(String(c.av));
    if (c.fr) out.fr.push(String(c.fr));
    if (c.ti) out.ti.push(String(c.ti));
    if (c.bd) out.bd.push(String(c.bd));
    (Array.isArray(w.cosOwned) ? w.cosOwned : []).forEach((id) => {
      if (SD_AV[id]) out.av.push(id);
      if (SD_FR[id]) out.fr.push(id);
      if (SD_TI[id]) out.ti.push(id);
      if (SD_BD[id]) out.bd.push(id);
    });
    return out;
  }
  function ensureSharedItems() {
    const sh = sharedIds();
    const map = { av: AVATARS, fr: FRAMES, ti: TITLES, bd: BACKDROPS };
    Object.keys(map).forEach((k) => {
      const list = map[k];
      sh[k].forEach((id) => {
        if (!id || list.some((x) => x.id === id)) return;
        const it = { id, sd: true };
        if (k === 'av') { it.e = SD_AV[id] || '🙂'; it.name = '섯다 · ' + (SD_AV[id] ? '아바타' : '기본'); }
        else if (k === 'fr') { it.name = '섯다 · ' + (SD_FR_NAME[id] || '테두리'); it.s = SD_FR[id] || ''; }
        else if (k === 'ti') { it.name = SD_TI[id] || '섯다 칭호'; }
        else { it.name = '섯다 · ' + (SD_BD_NAME[id] || '배경'); it.s = SD_BD[id] || ''; }
        list.push(it);
      });
    });
  }
  function cosUnlocked(it) {
    if (!it) return false;
    if (it.sd) return true;          /* 섯다에서 이미 갖고 있는 장식 — 그쪽이 권위 */
    if (it.admin) return admin;
    if (it.ch) return chapRewarded(it.ch);
    if (it.price) return cosOwned(it.id);
    return !!(it.free || !it.req || achDone(it.req));
  }
  /** 지금 장착한 꾸미기 — 열리지 않은 값은 기본으로 돌린다 */
  function cosOf() {
    ensureSharedItems();
    const p = prof();
    const c = (p && p.cos) || {};
    const w = sdWallet();
    const wc = (w && w.cos) || {};
    const pick = (list, id, def) => {
      const it = cosItem(list, id);
      if (!it) return def;
      if (!cosUnlocked(it)) return def;
      return it.id;
    };
    /* 서바이벌에서 직접 고른 적이 없으면 섯다에서 입고 있던 장식을 그대로 입는다 */
    const choose = (kind, def) => {
      if (p && p.cosLock) return c[kind] || def;
      const mine = c[kind];
      if (mine && mine !== def) return mine;
      return wc[kind] || mine || def;
    };
    return {
      av: pick(AVATARS, choose('av', 'sa0'), 'sa0'),
      fr: pick(FRAMES, choose('fr', 'sf0'), 'sf0'),
      ti: pick(TITLES, choose('ti', ''), ''),
      bd: pick(BACKDROPS, choose('bd', 'sb0'), 'sb0'),
    };
  }
  function avEmoji(id) {
    const a = cosItem(AVATARS, id);
    if (a) return a.e;
    return SD_AV[id] || '🙂';
  }
  function titleName(id) {
    if (!id) return '';
    const t = cosItem(TITLES, id);
    if (t) return t.name;
    return SD_TI[id] || '';
  }
  function frameStyle(id) {
    const f = cosItem(FRAMES, id);
    if (f) return f.s || '';
    return SD_FR[id] || '';
  }
  function backdropStyle(id) {
    const b = cosItem(BACKDROPS, id);
    if (b) return b.s || '';
    return SD_BD[id] || '';
  }
  /** 꾸미기 표시용 정보 — 다른 계정 payload 에서도 같은 함수로 그린다 */
  function cosInfo(o) {
    const c = o || {};
    return {
      av: c.av || 'sa0', fr: c.fr || 'sf0', ti: c.ti || '', bd: c.bd || 'sb0',
      emoji: avEmoji(c.av || 'sa0'),
      title: c.title || titleName(c.ti || ''),
      frame: frameStyle(c.fr || 'sf0'),
      bg: backdropStyle(c.bd || 'sb0'),
      admin: !!c.admin,
    };
  }
  /** 장착 — 내 프로필과 섯다 지갑에 함께 쓴다 */
  function equip(kind, id) {
    const p = prof();
    if (!p) return false;
    const map = { av: [AVATARS, 'sa0'], fr: [FRAMES, 'sf0'], ti: [TITLES, ''], bd: [BACKDROPS, 'sb0'] };
    const m = map[kind];
    if (!m) return false;
    const it = cosItem(m[0], id);
    if (!it) return false;
    if (!cosUnlocked(it)) { toast('아직 열리지 않은 꾸미기입니다', true); return false; }
    p.cos = Object.assign({ av: 'sa0', fr: 'sf0', ti: '', bd: 'sb0' }, p.cos || {}, { [kind]: id });
    p.cosLock = true;
    save();
    writeSharedCos();
    if (kind === 'av' && !achDone('dressup')) { /* 아래 checkAch 에서 처리 */ }
    checkAch();
    renderHome();
    renderCos();
    return true;
  }
  /** 섯다 지갑의 cos/cosOwned 만 골라 쓴다(다른 값은 건드리지 않는다) */
  function writeSharedCos() {
    const a = acc();
    const p = prof();
    if (!a || !p) return;
    try {
      const raw = JSON.parse(localStorage.getItem(SD_KEY(a.id)) || 'null');
      if (!raw || typeof raw !== 'object') return;
      raw.cos = Object.assign({ av: 'a0', fr: 'f0', ti: '', bd: 'b0' }, raw.cos || {});
      /* 섯다 id 를 장착했다면 섯다 쪽 저장값도 같이 맞춘다(서바이벌 전용 id 는 섯다가 모르므로 건드리지 않는다) */
      const c = p.cos || {};
      if (SD_AV[c.av]) raw.cos.av = c.av;
      if (SD_FR[c.fr]) raw.cos.fr = c.fr;
      if (SD_TI[c.ti]) raw.cos.ti = c.ti;
      if (SD_BD[c.bd]) raw.cos.bd = c.bd;
      raw.cosOwned = Array.isArray(raw.cosOwned) ? raw.cosOwned : [];
      (p.cosOwned || []).forEach((id) => { if (raw.cosOwned.indexOf(id) < 0) raw.cosOwned.push(id); });
      localStorage.setItem(SD_KEY(a.id), JSON.stringify(raw));
    } catch (e) { /* ignore */ }
  }

  /* ---------------------------------------------------------
     보상 지급
     --------------------------------------------------------- */
  function grantPieces(n, why) {
    if (api && api.grantPieces) return api.grantPieces(n, why);
    return 0;
  }
  function claimAch(id) {
    const p = prof();
    if (!p) return;
    const a = achList(p).find((x) => x.id === id);
    if (!a) return;
    if (!a.done) { toast('아직 달성하지 못한 업적입니다', true); return; }
    if (!(a.rw > 0)) { toast('보상이 없는 업적입니다', true); return; }
    if (!p.achRw) p.achRw = {};
    if (p.achRw[id]) { toast('이미 받은 보상입니다', true); return; }
    p.achRw[id] = Date.now();
    save();
    grantPieces(Math.max(1, Math.round(a.rw * achBoost())), '업적 보상 · ' + a.name);
    renderAch(); renderHome();
    publishLb(true);
  }
  function claimAchAll(n) {
    const p = prof();
    if (!p) return;
    if (!p.achRw) p.achRw = {};
    const list = achList(p).filter((a) => a.ch === n && a.done && a.rw > 0 && !p.achRw[a.id]);
    if (!list.length) { toast('받을 보상이 없습니다', true); return; }
    let sum = 0;
    const boost = achBoost();
    list.forEach((a) => { p.achRw[a.id] = Date.now(); sum += Math.max(1, Math.round(a.rw * boost)); });
    save();
    grantPieces(sum, `업적 보상 ${list.length}건`);
    renderAch(); renderHome();
    publishLb(true);
  }
  function claimChapter(n) {
    const p = prof();
    if (!p) return;
    const c = chapterInfo(n);
    if (!c.cleared) { toast(`Chapter ${c.n} 업적을 모두 깨야 받을 수 있습니다 (${c.done}/${c.total})`, true); return; }
    if (c.claimed) { toast('이미 받은 챕터 보상입니다', true); return; }
    if (!p.chRw) p.chRw = {};
    p.chRw[n] = Date.now();
    /* 챕터 보상 꾸미기는 소장 목록에 넣어 바로 장착할 수 있게 한다 */
    const cos = c.cos || {};
    const ids = [cos.av, cos.fr, cos.ti].filter(Boolean);
    p.cosOwned = Array.isArray(p.cosOwned) ? p.cosOwned : [];
    ids.forEach((id) => { if (p.cosOwned.indexOf(id) < 0) p.cosOwned.push(id); });
    save();
    const chPieces = Math.max(1, Math.round(c.rawPieces * achBoost()));
    grantPieces(chPieces, `Chapter ${c.n} ${c.name} 올클리어`);
    writeSharedCos();
    const txt = [cos.av ? ('아바타 ' + avEmoji(cos.av)) : '', cos.fr ? '테두리' : '', cos.ti ? ('칭호 「' + titleName(cos.ti) + '」') : ''].filter(Boolean).join(' · ');
    toast(`Chapter ${c.n} ${c.name} 올클리어! · 피스 +${c.pieces}${txt ? ' · ' + txt + ' 해금' : ''}`);
    renderAch(); renderHome(); renderCos();
    publishLb(true);
  }
  /** 새로 달성한 업적 알림 · 해금 시각 기록 */
  function checkAch(quiet) {
    const p = prof();
    if (!p) return [];
    if (!p.achAt) p.achAt = {};
    const fresh = [];
    achList(p).forEach((a) => {
      if (a.done && !p.achAt[a.id]) { p.achAt[a.id] = Date.now(); fresh.push(a); }
    });
    if (!fresh.length) return [];
    save();
    if (!quiet) {
      const money = fresh.filter((a) => a.rw > 0).length;
      toast(fresh.length === 1
        ? `업적 달성 — ${fresh[0].name}${fresh[0].rw > 0 ? ' · 업적에서 보상 받기' : ''}`
        : `업적 ${fresh.length}개 달성${money ? ' · 보상 받을 수 있습니다' : ''}`);
    }
    const clearedNow = ACH_CH.filter((c) => chapterInfo(c.n).cleared && !chapRewarded(c.n));
    if (clearedNow.length && !quiet) {
      const c = clearedNow[clearedNow.length - 1];
      setTimeout(() => toast(`Chapter ${c.n} ${c.name} 올클리어! · 피스 +${c.pieces} 보상`), 900);
    }
    return fresh;
  }

  /* ---------------------------------------------------------
     플레이 시간 — 보이는 동안만, 5분 무입력이면 멈춘다
     --------------------------------------------------------- */
  function markAct() { lastAct = Date.now(); }
  function startTicker() {
    if (tickTimer) return;
    ['pointerdown', 'pointermove', 'keydown', 'touchstart', 'wheel'].forEach((ev) => {
      window.addEventListener(ev, markAct, { passive: true });
    });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) markAct(); });
    tickTimer = setInterval(() => {
      const p = prof();
      if (!p) return;
      if (document.hidden) return;
      const sc = screenName();
      if (!sc || sc === 'scAccount') return;
      if (Date.now() - lastAct > 5 * 60 * 1000) return;
      p.playSec = Math.max(0, Math.round(Number(p.playSec) || 0)) + 5;
      saveAcc += 5;
      if (saveAcc >= 60) { saveAcc = 0; save(); }
    }, 5000);
  }
  function fmtPlay(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    if (s < 60) return s + '초';
    const m = Math.floor(s / 60), h = Math.floor(m / 60);
    if (!h) return m + '분';
    return h + '시간 ' + (m % 60) + '분';
  }

  /* =========================================================
     순위 · 접속자 · 친구 (MQTT)
     ========================================================= */
  function gameStats(p) {
    return {
      bw: { p: p.played | 0, w: p.wins | 0 },
      s12: { p: p.tg.played | 0, w: p.tg.wins | 0 },
      dp: { p: p.dp.played | 0, w: p.dp.wins | 0 },
      ma: { p: p.ma.played | 0, w: p.ma.wins | 0 },
      sp: { p: p.sp.played | 0, w: p.sp.wins | 0 },
      ta: { p: p.ta.played | 0, w: p.ta.wins | 0 },
      hs: { p: p.hs.played | 0, w: p.hs.wins | 0 },
      hw: { p: p.hw.played | 0, w: p.hw.wins | 0 },
    };
  }
  function lbRecord() {
    const p = prof();
    const a = acc();
    if (!p || !a) return null;
    const c = cosOf();
    const day = p.day && p.day.d === DAYKEY() ? p.day : { d: DAYKEY(), w: 0, l: 0, dd: 0 };
    const tt = totals(p);
    return {
      id: a.id, nick: a.nick || p.nick || '',
      pieces: p.pieces | 0, earned: p.pieceEarned | 0,
      played: tt.played, wins: tt.wins, losses: tt.losses, draws: tt.draws,
      rate: tt.rate,
      bestStreak: tt.bestStreak,
      playSec: Math.max(0, Math.round(Number(p.playSec) || 0)),
      today: { w: day.w | 0, l: day.l | 0, d: day.dd | 0 }, dayKey: DAYKEY(),
      ach: achProgress().done,
      av: c.av, fr: c.fr, ti: c.ti, bd: c.bd, title: titleName(c.ti),
      admin: admin || undefined, hidden: p.hideRank ? true : undefined,
      g: gameStats(p),
      lastSeen: Date.now(), at: Date.now(),
    };
  }
  let lbTimer = 0;
  function publishLb(now) {
    if (!api || !api.publishLb) return;
    clearTimeout(lbTimer);
    lbTimer = setTimeout(() => {
      try { api.publishLb(lbRecord()); } catch (e) { /* ignore */ }
      if (screenName() === 'scHome') renderRank();
    }, now ? 0 : 400);
  }
  /** 이 기기에 저장된 다른 계정의 기록 — 접속하지 않아도 순위에 들어간다 */
  function localRecords() {
    const out = [];
    const me = acc();
    let all = {};
    try { all = JSON.parse(localStorage.getItem('minigame.profiles.v1') || '{}') || {}; } catch (e) { all = {}; }
    let accounts = [];
    try { accounts = api && api.accounts ? api.accounts() : []; } catch (e) { accounts = []; }
    accounts.forEach((a) => {
      if (!a || a.id === (me && me.id)) return;
      const raw = all[a.id];
      if (!raw || typeof raw !== 'object') return;
      const p = api && api.normProfileOf ? api.normProfileOf(raw) : null;
      if (!p) return;
      const c = { av: (p.cos && p.cos.av) || 'sa0', fr: (p.cos && p.cos.fr) || 'sf0', ti: (p.cos && p.cos.ti) || '', bd: (p.cos && p.cos.bd) || 'sb0' };
      const day = p.day && p.day.d === DAYKEY() ? p.day : { w: 0, l: 0, dd: 0 };
      const tt = totals(p);
      out.push({
        id: a.id, nick: a.nick || p.nick || '',
        pieces: p.pieces | 0, earned: p.pieceEarned | 0,
        played: tt.played, wins: tt.wins, losses: tt.losses, draws: tt.draws,
        rate: tt.rate,
        bestStreak: tt.bestStreak, playSec: Math.max(0, Math.round(Number(p.playSec) || 0)),
        today: { w: day.w | 0, l: day.l | 0, d: day.dd | 0 }, dayKey: DAYKEY(),
        ach: 0, av: c.av, fr: c.fr, ti: c.ti, bd: c.bd, title: titleName(c.ti),
        admin: !!a.isAdmin, hidden: !!p.hideRank, g: gameStats(p),
        lastSeen: Math.max(Number(p.lastAt) || 0, 0), at: Date.now(), _src: 'local',
      });
    });
    return out;
  }
  function rankRecords() {
    const map = new Map();
    const me = acc();
    const list = api && api.boardList ? api.boardList() : [];
    list.forEach((r) => { if (r && r.id) map.set(String(r.id), Object.assign({}, r, { _src: 'net' })); });
    localRecords().forEach((r) => { if (!map.has(String(r.id))) map.set(String(r.id), r); });
    if (me && prof()) map.set(String(me.id), Object.assign(lbRecord() || {}, { _src: 'me' }));
    const pres = api && api.presenceList ? api.presenceList() : [];
    const online = new Set(pres.map((x) => String(x.nick || '').trim().toLowerCase()));
    const out = [...map.values()].filter((r) => r && r.nick);
    out.forEach((r) => {
      r.mine = r._src === 'me';
      r.online = r.mine ? true : online.has(String(r.nick).trim().toLowerCase());
      r.sameDay = !r.dayKey || r.dayKey === DAYKEY();
      r.hidden = !!r.hidden;
      r.admin = !!r.admin;
    });
    return out;
  }
  function rankRows() {
    const shown = rankRecords().filter((r) => !r.hidden);
    if (rankTab === 'rate') {
      shown.sort((a, b) => (b.rate - a.rate) || (b.played - a.played));
    } else if (rankTab === 'today') {
      shown.sort((a, b) => {
        const aw = a.sameDay ? a.today.w : 0, bw = b.sameDay ? b.today.w : 0;
        return (bw - aw) || (b.pieces - a.pieces);
      });
    } else {
      shown.sort((a, b) => (b.pieces - a.pieces) || (b.rate - a.rate));
    }
    return shown;
  }
  function renderRank() {
    const box = $('#rankList');
    if (!box) return;
    const rows = rankRows().slice(0, 8);
    const sub = $('#rankSub');
    if (sub) sub.textContent = rows.length ? `기록 ${rankRows().length}명` : '집계 중…';
    if (!rows.length) {
      box.innerHTML = '<li class="rk-empty">아직 기록이 없습니다 · 한 판 하면 올라갑니다</li>';
      return;
    }
    box.innerHTML = rows.map((r, i) => {
      const info = cosInfo(r);
      const val = rankTab === 'rate' ? r.rate + '%'
        : rankTab === 'today' ? (r.sameDay ? `+${r.today.w}승` : '—')
          : `🪙 ${r.pieces}`;
      return `<li class="rk-row ${r.mine ? 'me' : ''}" data-rank-user="${esc(r.id || r.nick)}">
        <span class="rk-no">${i + 1}</span>
        <span class="rk-av" style="${esc(info.frame)}">${info.emoji}</span>
        <span class="rk-nm"><b>${esc(r.nick)}</b>${r.mine ? ' <em>나</em>' : ''}${r.admin ? ' <i class="ad-badge sm">관리자</i>' : ''}${r.online ? ' <u class="rk-on">●</u>' : ''}</span>
        <span class="rk-val">${val}</span>
      </li>`;
    }).join('');
    box.querySelectorAll('[data-rank-user]').forEach((li) => {
      li.onclick = () => {
        const key = li.dataset.rankUser;
        const rec = rankRows().find((r) => String(r.id || r.nick) === key);
        if (rec) openUserStats(rec);
      };
    });
  }
  function bindRankTabs() {
    $$('#rankTabs button').forEach((b) => {
      b.onclick = () => { rankTab = b.dataset.rtab || 'pieces'; paintRankTabs(); renderRank(); };
    });
    paintRankTabs();
  }
  function paintRankTabs() {
    $$('#rankTabs button').forEach((b) => b.classList.toggle('on', (b.dataset.rtab || 'pieces') === rankTab));
    const col = $('#rkColVal');
    if (col) col.textContent = rankTab === 'rate' ? '승률' : rankTab === 'today' ? '오늘' : '총 피스';
  }

  /* ---- 실시간 접속자 ---- */
  function presenceNow() {
    const list = api && api.presenceList ? api.presenceList() : [];
    return list.filter((p) => p && p.online !== false);
  }
  function renderLive() {
    const n = presenceNow().length;
    const b = $('#liveCount');
    if (b) b.textContent = String(n);
    const badge = $('#btnLive');
    if (badge) badge.classList.toggle('hot', n > 1);
  }
  function openLive() {
    const list = presenceNow();
    const body = $('#friendBody');
    const title = $('#friendTitle');
    if (!body) return;
    if (title) title.textContent = '실시간 접속자';
    body.dataset.mode = 'live';
    body.innerHTML = `<p class="hintline" style="margin:0 0 12px">지금 서바이벌에 접속해 있는 사람 <b>${list.length}명</b>입니다. 닉네임을 누르면 친구로 맺을 수 있습니다.</p>
      <ul class="fr-list">${list.length ? list.map((p) => `<li class="fr-row">
        <span class="fr-av">${esc(avEmoji((cosOf() || {}).av))}</span>
        <b>${esc(p.nick)}${p.me ? ' (나)' : ''}</b>
        ${p.admin ? '<i class="ad-badge sm">관리자</i>' : ''}
        <span class="fr-on">● 접속 중</span>
        ${p.me ? '' : `<button class="btn ghost xs" type="button" data-fr-add="${esc(p.nick)}">친구 맺기</button>`}
      </li>`).join('') : '<li class="fr-empty">지금은 나 혼자 접속 중입니다.</li>'}</ul>`;
    bindFriendBody();
    openModal('modalFriend');
  }

  /* ---------------------------------------------------------
     친구 — 요청 · 수락 · 초대
     --------------------------------------------------------- */
  function friendNames() { const p = prof(); return p ? (p.friends || []).map((f) => String(f.nick).toLowerCase()) : []; }
  function isFriend(nick) { return friendNames().indexOf(String(nick || '').trim().toLowerCase()) >= 0; }
  function sendFriendMsg(obj) {
    if (!api || !api.publishFriend) return false;
    return api.publishFriend(obj);
  }
  function requireFriend(nick, quiet) {
    const p = prof();
    const n = String(nick || '').trim().slice(0, 10);
    if (!p || !n) return { err: '닉네임을 입력해 주세요' };
    if (n.toLowerCase() === String((acc() && acc().nick) || '').toLowerCase()) return { err: '내 닉네임입니다' };
    if (isFriend(n)) {
      if (!quiet) toast('이미 친구입니다');
      return { err: '이미 친구입니다' };
    }
    if (!p.frOut) p.frOut = [];
    if (!p.frOut.some((f) => String(f.nick).toLowerCase() === n.toLowerCase())) {
      p.frOut.push({ nick: n, id: '', at: Date.now() });
    }
    /* 상대가 이미 나에게 요청을 보냈으면 바로 맺는다 */
    const inc = (p.frIn || []).find((f) => String(f.nick).toLowerCase() === n.toLowerCase());
    if (inc) {
      acceptFriend(inc.nick);
      return { ok: true, mutual: true };
    }
    save();
    sendFriendMsg({ t: 'req', from: (acc() && acc().nick) || '', fromId: (acc() && acc().id) || '', to: n, at: Date.now() });
    if (!quiet) toast(`${n}님에게 친구 요청을 보냈습니다`);
    renderFriendCard(); renderFriends();
    return { ok: true };
  }
  function acceptFriend(nick) {
    const p = prof();
    if (!p) return;
    const n = String(nick || '').trim();
    if (!n) return;
    p.friends = Array.isArray(p.friends) ? p.friends : [];
    if (!p.friends.some((f) => String(f.nick).toLowerCase() === n.toLowerCase())) {
      p.friends.push({ nick: n, id: '', at: Date.now() });
    }
    p.frIn = (p.frIn || []).filter((f) => String(f.nick).toLowerCase() !== n.toLowerCase());
    p.frOut = (p.frOut || []).filter((f) => String(f.nick).toLowerCase() !== n.toLowerCase());
    save();
    sendFriendMsg({ t: 'ack', from: (acc() && acc().nick) || '', fromId: (acc() && acc().id) || '', to: n, at: Date.now() });
    toast(`${n}님과 친구가 되었습니다`);
    checkAch();
    renderFriendCard(); renderFriends(); renderHome();
  }
  function removeFriend(nick) {
    const p = prof();
    if (!p) return;
    p.friends = (p.friends || []).filter((f) => String(f.nick).toLowerCase() !== String(nick).toLowerCase());
    save();
    renderFriendCard(); renderFriends(); renderHome();
    toast(nick + '님을 친구 목록에서 뺐습니다');
  }
  /** 친구에게 방 초대 — 지금 방에 있으면 그 방으로 */
  function inviteFriend(nick) {
    const room = api && api.roomInfo ? api.roomInfo() : null;
    if (!room || !room.id) { toast('먼저 방에 들어가야 초대할 수 있습니다', true); return; }
    const ok = sendFriendMsg({
      t: 'invite', from: (acc() && acc().nick) || '', fromId: (acc() && acc().id) || '',
      to: nick, room: { id: room.id, name: room.name || '방', game: room.game || '' }, at: Date.now(),
    });
    toast(ok ? `${nick}님에게 초대를 보냈습니다` : '초대를 보내지 못했습니다 — 연결을 확인해 주세요', !ok);
  }
  function onFriendMsg(msg) {
    if (!msg || !msg.t) return;
    const p = prof();
    if (!p) return;
    const from = String(msg.from || '').trim().slice(0, 10);
    const to = String(msg.to || '').trim().toLowerCase();
    const myNick = String((acc() && acc().nick) || p.nick || '').trim().toLowerCase();
    if (to && myNick && to !== myNick) return;
    if (!from) return;
    if (msg.t === 'req') {
      if (isFriend(from)) { sendFriendMsg({ t: 'ack', from: (acc() && acc().nick) || '', to: from, at: Date.now() }); return; }
      p.frIn = Array.isArray(p.frIn) ? p.frIn : [];
      if (!p.frIn.some((f) => String(f.nick).toLowerCase() === from.toLowerCase())) {
        p.frIn.push({ nick: from, id: String(msg.fromId || ''), at: Date.now() });
        save();
        toast(`${from}님이 친구 요청을 보냈습니다 · 친구 창에서 수락하세요`);
        renderFriendCard(); renderHome();
        if (screenName() === 'scHome') renderFriends();
      }
      return;
    }
    if (msg.t === 'ack') {
      if (!isFriend(from)) {
        p.friends = Array.isArray(p.friends) ? p.friends : [];
        p.friends.push({ nick: from, id: String(msg.fromId || ''), at: Date.now() });
        p.frOut = (p.frOut || []).filter((f) => String(f.nick).toLowerCase() !== from.toLowerCase());
        save();
        toast(`${from}님과 친구가 되었습니다`);
        checkAch();
        renderFriendCard(); renderFriends(); renderHome();
      }
      return;
    }
    if (msg.t === 'invite') {
      const room = msg.room || {};
      if (!room.id) return;
      pendingInvite = { from, room, at: Date.now() };
      const where = room.name || '친구 방';
      const inGame = api && api.inGame ? api.inGame() : false;
      if (inGame) {
        toast(`${from}님 초대 — 이번 판이 끝나면 ${where}(으)로 이동합니다`);
        return;
      }
      noticeInvite();
      return;
    }
  }
  function noticeInvite() {
    if (!pendingInvite) return;
    const { from, room } = pendingInvite;
    if (api && api.notice) {
      api.notice(`${from}님이 ‘${room.name || '방'}’에 초대했습니다.\n\n지금 들어가면 같은 방에서 함께할 수 있습니다.`, () => joinPending());
      if (api.noticeAcceptLabel) api.noticeAcceptLabel('들어가기');
    }
  }
  function joinPending() {
    if (!pendingInvite) return;
    const room = pendingInvite.room;
    pendingInvite = null;
    if (api && api.joinInvite) api.joinInvite(room);
  }
  function checkInvite() {
    if (!pendingInvite) return;
    if (api && api.inGame && api.inGame()) return;
    if (screenName() === 'scHome') {
      const inv = pendingInvite;
      pendingInvite = null;
      if (api && api.joinInvite) {
        toast(`${inv.from}님 초대 — ‘${inv.room.name || '방'}’(으)로 이동합니다`);
        api.joinInvite(inv.room);
      }
    }
  }
  function renderFriendCard() {
    const p = prof();
    const cnt = $('#friendCount');
    if (cnt) cnt.textContent = String(p ? (p.friends || []).length : 0);
    const dot = $('#friendDot');
    if (dot) dot.hidden = !(p && (p.frIn || []).length);
    const box = $('#friendMini');
    if (!box) return;
    const list = (p && p.friends) || [];
    const inc = (p && p.frIn) || [];
    box.innerHTML = inc.length
      ? `<div class="fr-mini-head">받은 요청 <b>${inc.length}</b></div>${inc.slice(0, 2).map((f) => `<div class="fr-mini-row">
          <b>${esc(f.nick)}</b><button class="btn primary xs" type="button" data-fr-accept="${esc(f.nick)}">수락</button>
        </div>`).join('')}`
      : (list.length
        ? `<div class="fr-mini-head">친구 <b>${list.length}</b>명</div>${list.slice(0, 2).map((f) => `<div class="fr-mini-row">
            <b>${esc(f.nick)}</b><button class="btn ghost xs" type="button" data-fr-invite="${esc(f.nick)}">초대</button>
          </div>`).join('')}`
        : '<div class="fr-mini-empty">친구를 맺으면 방에 초대할 수 있습니다</div>');
    box.querySelectorAll('[data-fr-accept]').forEach((b) => { b.onclick = () => acceptFriend(b.dataset.frAccept); });
    box.querySelectorAll('[data-fr-invite]').forEach((b) => { b.onclick = () => inviteFriend(b.dataset.frInvite); });
  }
  function renderFriends() {
    const body = $('#friendBody');
    if (!body || body.dataset.mode === 'live') return;
    const p = prof();
    if (!p) return;
    const list = p.friends || [];
    const inc = p.frIn || [];
    const out = p.frOut || [];
    body.dataset.mode = 'friends';
    const title = $('#friendTitle');
    if (title) title.textContent = '친구';
    body.innerHTML = `
      <div class="fr-add">
        <input id="frAddIn" type="text" maxlength="10" placeholder="닉네임으로 친구 맺기" aria-label="친구 닉네임">
        <button class="btn primary sm" type="button" id="frAddGo">요청</button>
      </div>
      ${inc.length ? `<div class="st-block"><h3>받은 요청 <em>${inc.length}</em></h3>
        <ul class="fr-list">${inc.map((f) => `<li class="fr-row">
          <span class="fr-av">🙂</span><b>${esc(f.nick)}</b><span class="fr-dim">${esc(fmtAgo(f.at))}</span>
          <button class="btn primary xs" type="button" data-fr-accept="${esc(f.nick)}">수락</button>
          <button class="btn ghost xs" type="button" data-fr-deny="${esc(f.nick)}">거절</button>
        </li>`).join('')}</ul></div>` : ''}
      <div class="st-block"><h3>내 친구 <em>${list.length}명</em></h3>
        ${list.length ? `<ul class="fr-list">${list.map((f) => `<li class="fr-row">
          <span class="fr-av">🙂</span><b>${esc(f.nick)}</b>
          <span class="fr-dim">${esc(fmtAgo(f.at))}부터</span>
          <button class="btn primary xs" type="button" data-fr-invite="${esc(f.nick)}">방 초대</button>
          <button class="btn ghost xs" type="button" data-fr-del="${esc(f.nick)}">삭제</button>
        </li>`).join('')}</ul>` : '<p class="hintline" style="margin:0">아직 친구가 없습니다. 닉네임을 넣어 요청을 보내 보세요.</p>'}
      </div>
      ${out.length ? `<div class="st-block"><h3>보낸 요청 <em>${out.length}</em></h3>
        <ul class="fr-list">${out.map((f) => `<li class="fr-row">
          <span class="fr-av">⏳</span><b>${esc(f.nick)}</b><span class="fr-dim">수락 기다리는 중</span>
          <button class="btn ghost xs" type="button" data-fr-del="${esc(f.nick)}">취소</button>
        </li>`).join('')}</ul></div>` : ''}
      <p class="hintline" style="margin:14px 0 0">친구가 방에 초대하면 <b>이번 판이 끝난 뒤</b> 그 방으로 이동합니다. 서바이벌을 켜 둔 친구에게만 도착합니다.</p>`;
    bindFriendBody();
  }
  function fmtAgo(ts) {
    const t = Number(ts) || 0;
    if (!t) return '—';
    const d = Date.now() - t;
    if (d < 60000) return '방금';
    if (d < 3600000) return Math.round(d / 60000) + '분 전';
    if (d < 86400000) return Math.round(d / 3600000) + '시간 전';
    return Math.round(d / 86400000) + '일 전';
  }
  function bindFriendBody() {
    const body = $('#friendBody');
    if (!body) return;
    const go = body.querySelector('#frAddGo');
    if (go) go.onclick = () => {
      const v = (body.querySelector('#frAddIn') || {}).value || '';
      const r = requireFriend(v);
      if (r.err) toast(r.err, true);
      else { const el = body.querySelector('#frAddIn'); if (el) el.value = ''; renderFriends(); }
    };
    body.querySelectorAll('[data-fr-accept]').forEach((b) => { b.onclick = () => { acceptFriend(b.dataset.frAccept); renderFriends(); }; });
    body.querySelectorAll('[data-fr-deny]').forEach((b) => {
      b.onclick = () => {
        const p = prof();
        if (!p) return;
        p.frIn = (p.frIn || []).filter((f) => String(f.nick).toLowerCase() !== String(b.dataset.frDeny).toLowerCase());
        save(); renderFriends(); renderFriendCard(); toast('요청을 거절했습니다');
      };
    });
    body.querySelectorAll('[data-fr-del]').forEach((b) => { b.onclick = () => { removeFriend(b.dataset.frDel); renderFriends(); }; });
    body.querySelectorAll('[data-fr-invite]').forEach((b) => { b.onclick = () => inviteFriend(b.dataset.frInvite); });
    body.querySelectorAll('[data-fr-add]').forEach((b) => { b.onclick = () => requireFriend(b.dataset.frAdd); });
  }

  /* =========================================================
     관리자 — 비밀코드는 평문으로 두지 않고 SHA-256 해시로만 비교
     ========================================================= */
  const ADMIN_CODE_HASH = 'bbfd54ca05d1d24df0a8de8227a912489f16fc449c23b6f5100d878a435f1d69';
  function normCode(raw) { return String(raw || '').toUpperCase().replace(/[\s\-_]/g, ''); }
  function adminCodeOK(raw) {
    const code = normCode(raw);
    if (!code) return false;
    try { return global.AccountKit.sha256HexJS(code) === ADMIN_CODE_HASH; } catch (e) { return false; }
  }
  function adminActive() { return !!admin; }
  function setAdmin(on, quiet) {
    admin = !!on;
    if (api && api.setAdminFlag) api.setAdminFlag(admin);
    const btn = $('#btnAdminConsole');
    if (btn) btn.hidden = !admin;
    renderHome(); renderCos();
    if (admin && !quiet) toast('관리자 모드 ON — 게임 참가 대신 관전만 합니다');
    if (!admin && !quiet) toast('관리자 모드를 해제했습니다');
  }
  function adminEnable(rawCode) {
    const a = acc();
    if (!a) return { err: '계정으로 로그인해야 관리자 모드를 켤 수 있습니다.' };
    if (!adminCodeOK(rawCode)) return { err: '관리자 코드가 맞지 않습니다.' };
    if (admin) return { ok: true, already: true };
    if (api && api.setAccountAdmin) api.setAccountAdmin(true);
    setAdmin(true);
    return { ok: true };
  }
  function adminDisable(quiet) {
    if (api && api.setAccountAdmin) api.setAccountAdmin(false);
    setAdmin(false, quiet);
    return { ok: true };
  }
  /** 관리자 계정은 AI 연습·일반 참가 금지 — 관전은 허용 */
  function adminBlocked(what) {
    if (!admin) return false;
    const label = what || '게임';
    if (api && api.notice) {
      api.notice(`관리자 계정은 게임에 참가할 수 없습니다.\n\n${label}에는 들어갈 수 없고, 온라인 방은 「관리자 관전」으로만 둘러볼 수 있습니다.\n플레이하려면 꾸미기 창에서 관리자 모드를 해제해 주세요.`);
    } else toast('관리자 계정은 게임에 참가할 수 없습니다', true);
    return true;
  }

  /* ---- 라이브 설정 (서바이벌 전용 sys 토픽) ---- */
  const SYSKEY = 'minigame.sys.v2';
  const SYS_DEF = {
    notice: '', noticeKind: 'info', maint: false, maintMsg: '',
    turnSec: 20, aiLevel: 'normal', startPieces: 2,
    coupons: [],
    /* a44 — 운영 이벤트: 상점 할인·개별 가격·특가·잠금 · 업적 보상 배율 · 상점 배너 */
    shop: { off: 0, lock: false, prices: {}, promo: { id: '', price: 0 } },
    /* a45 — 섯다의 🎁 상자 뽑기 할인율 — 서바이벌은 쓰지 않지만 설정을 잃지 않게 같이 보관한다 */
    gacha: { off: 0 },
    achMult: 1,
    promoMsg: '',
    at: 0, by: '',
  };
  /** 상점 운영 값 — 알 수 없는 값은 기본값으로 */
  function normShopCfg(raw, base) {
    const b = Object.assign({ off: 0, lock: false, prices: {}, promo: { id: '', price: 0 } }, base || {});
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
    if ('promo' in raw) {
      const pr = raw.promo && typeof raw.promo === 'object' ? raw.promo : {};
      b.promo = { id: String(pr.id || '').slice(0, 16), price: Math.max(0, Math.min(1000000000, Math.round(Number(pr.price) || 0))) };
      if (!b.promo.id) b.promo.price = 0;
    }
    return b;
  }
  let SYS = Object.assign({}, SYS_DEF);
  let sysNoticeSeen = false;
  function normSys(raw, base) {
    const s = Object.assign({}, SYS_DEF, base || {});
    if (!raw || typeof raw !== 'object') return s;
    if ('notice' in raw) s.notice = String(raw.notice || '').slice(0, 160);
    if ('noticeKind' in raw) s.noticeKind = raw.noticeKind === 'warn' ? 'warn' : 'info';
    if ('maint' in raw) s.maint = !!raw.maint;
    if ('maintMsg' in raw) s.maintMsg = String(raw.maintMsg || '').slice(0, 160);
    if ('turnSec' in raw) s.turnSec = clamp(Math.round(Number(raw.turnSec) || 20), 8, 60);
    if ('aiLevel' in raw) s.aiLevel = ['easy', 'normal', 'hard'].indexOf(raw.aiLevel) >= 0 ? raw.aiLevel : 'normal';
    if ('startPieces' in raw) s.startPieces = clamp(Math.round(Number(raw.startPieces) || 0), 0, 50);
    if ('coupons' in raw) {
      s.coupons = (Array.isArray(raw.coupons) ? raw.coupons : []).filter((c) => c && c.code).map((c) => ({
        code: normCode(c.code), pieces: Math.max(0, Math.round(Number(c.pieces) || 0)), name: String(c.name || '').slice(0, 40), at: Number(c.at) || 0,
      })).filter((c) => c.code && c.code.length <= 24).slice(0, 40);
    }
    if ('shop' in raw) s.shop = normShopCfg(raw.shop, s.shop);
    if ('gacha' in raw) {
      const g = raw.gacha && typeof raw.gacha === 'object' ? raw.gacha : {};
      s.gacha = { off: clamp(Math.round(Number(g.off) || 0), 0, 95) };
    }
    if ('achMult' in raw) s.achMult = clamp(Math.round((Number(raw.achMult) || 1) * 10) / 10, 1, 5);
    if ('promoMsg' in raw) s.promoMsg = String(raw.promoMsg || '').slice(0, 80);
    if ('at' in raw) s.at = Number(raw.at) || 0;
    if ('by' in raw) s.by = String(raw.by || '').slice(0, 10);
    return s;
  }
  function loadSys() {
    try { SYS = normSys(JSON.parse(localStorage.getItem(SYSKEY) || 'null'), null); } catch (e) { SYS = normSys(null, null); }
    sysNoticeSeen = false;
  }
  function saveSys() { try { localStorage.setItem(SYSKEY, JSON.stringify(SYS)); } catch (e) { /* ignore */ } }
  function applySys(kind, data, opts) {
    const remote = !!(opts && opts.remote);
    if (kind === 'notice') {
      if (data && (data.text || data.maint)) {
        SYS = normSys({ notice: data.text || '', noticeKind: data.kind, maint: !!data.maint, maintMsg: data.maintMsg || '' }, SYS);
      } else {
        SYS = normSys({ notice: '', maint: false, maintMsg: '' }, SYS);
      }
    } else SYS = normSys(data || {}, SYS);
    saveSys();
    renderSys();
    if (remote && admin) renderAdminStatus();
  }
  function renderSys() {
    const bar = $('#sysNotice');
    if (bar) {
      const on = !!SYS.notice && !sysNoticeSeen;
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
      if (SYS.maint) { const t = $('#sysMaintText'); if (t) t.textContent = SYS.maintMsg || '지금은 점검 중입니다 — 새 게임·방 만들기가 잠시 막혀 있습니다.'; }
    }
    const app = document.getElementById('app');
    if (app) {
      const h = (bar && !bar.hidden ? bar.offsetHeight : 0) + (mb && !mb.hidden ? mb.offsetHeight : 0);
      app.style.top = h ? h + 'px' : '';
    }
    const btn = $('#btnAdminConsole');
    if (btn) btn.hidden = !admin;
  }
  /** 점검 중에는 새 게임·방 만들기를 막는다 (관리자는 통과) */
  function sysLocked(what) {
    if (admin || !SYS.maint) return false;
    toast((SYS.maintMsg || (what ? what + '은(는) 지금 점검 중입니다' : '지금은 점검 중입니다')) + ' — 잠시 후 다시 시도해 주세요', true);
    return true;
  }
  function sysTurnMs() { return clamp(Math.round(SYS.turnSec * 1000), 8000, 60000); }
  function onSysMessage(kind, data) {
    if (kind === 'config' || kind === 'notice') { applySys(kind, data, { remote: !(data && data.src === (api && api.sid ? api.sid() : '')) }); return; }
    if (kind === 'cmd') applySysCmd(data);
  }
  function applySysCmd(cmd) {
    const p = prof();
    if (!cmd || !cmd.act || !p) return;
    const cid = String(cmd.cid || '');
    p.sysDone = Array.isArray(p.sysDone) ? p.sysDone : [];
    if (cid && p.sysDone.indexOf(cid) >= 0) return;
    if (cid) { p.sysDone.push(cid); if (p.sysDone.length > 40) p.sysDone = p.sysDone.slice(-40); }
    if (cmd.act === 'pieces') {
      const amt = Math.round(Number(cmd.amt) || 0);
      if (!amt) return;
      if (amt > 0) grantPieces(amt, '관리자 지급');
      else {
        p.pieces = Math.max(0, (p.pieces | 0) + amt);
        save(); if (api && api.updatePieces) api.updatePieces();
        toast(`관리자 차감 · ${fmt(amt)} 피스`, true);
      }
      renderHome(); publishLb(true);
      return;
    }
    if (cmd.act === 'hideRank') {
      p.hideRank = !!cmd.on;
      save(); renderRank(); publishLb(true);
      toast(cmd.on ? '관리자가 순위표에서 내 기록을 숨겼습니다' : '순위표에 다시 올랐습니다');
      return;
    }
    if (cmd.act === 'msg') {
      if (api && api.notice) api.notice(String(cmd.text || '').slice(0, 200) || '관리자 안내');
      return;
    }
  }

  /* =========================================================
     화면 — 업적
     ========================================================= */
  function renderAch() {
    const p = prof();
    if (!p) return;
    const tabs = $('#achTabs');
    if (tabs) {
      tabs.innerHTML = ACH_CH.map((c) => {
        const info = chapterInfo(c.n);
        const n = achUnclaimedOf(c.n);
        return `<button type="button" data-achtab="${c.n}" class="${achTab === c.n ? 'on' : ''}">
          <b>${c.ic} Ch.${c.n}</b><span>${c.name}</span>
          <em>${info.done}/${info.total}</em>
          ${n ? `<i class="reddot">${n}</i>` : ''}
        </button>`;
      }).join('');
      tabs.querySelectorAll('[data-achtab]').forEach((b) => {
        b.onclick = () => { achTab = Number(b.dataset.achtab) || 1; renderAch(); };
      });
    }
    const c = chapterInfo(achTab);
    const body = $('#achBody');
    if (!body) return;
    const pr = achProgress();
    const pending = achUnclaimedOf(c.n);
    body.innerHTML = `
      <div class="ach-hero">
        <span class="ach-hero-ic">${c.ic}</span>
        <div class="ach-hero-tx">
          <b>Chapter ${c.n} · ${c.name} <em>${c.lv}</em></b>
          <span>${esc(c.note)}</span>
        </div>
        <div class="ach-hero-now"><b>${c.done}<i>/${c.total}</i></b><span>전체 ${pr.done}/${pr.total}</span></div>
      </div>
      <div class="ach-bar"><i style="width:${c.total ? Math.round((c.done / c.total) * 100) : 0}%"></i></div>
      ${pending ? `<div class="ach-claimbar"><span>받을 보상 <b>${pending}</b>건</span>
        <button class="btn primary sm" type="button" data-achall="${c.n}">모두 받기</button></div>` : ''}
      <div class="ach-grid">
        ${c.list.map((a) => {
          const rw = a.rw > 0 && !(p.achRw || {})[a.id];
          const got = !!(p.achRw || {})[a.id];
          return `<div class="ach-card ${a.done ? 'done' : ''}">
            <span class="ac-ic">${a.done ? a.ic : '🔒'}</span>
            <div class="ac-tx"><b>${esc(a.name)}</b><span>${esc(a.desc)}</span>
              <div class="ac-bar"><i style="width:${Math.round((a.cur / a.goal) * 100)}%"></i></div>
              <em>${a.cur} / ${a.goal}</em>
            </div>
            <div class="ac-rw">
              <span class="ac-pc">🪙 ${a.rwNow != null ? a.rwNow : a.rw}</span>
              ${a.done ? (got ? '<span class="ac-got">수령 완료</span>' : `<button class="btn primary xs" type="button" data-achclaim="${a.id}">+${a.rwNow != null ? a.rwNow : a.rw} 받기</button>`) : ''}
            </div>
          </div>`;
        }).join('')}
      </div>
      <div class="ach-chap ${c.claimed ? 'got' : c.cleared ? 'ready' : ''}">
        <div class="acp-tx"><b>Chapter ${c.n} 올클리어 보상</b>
          <span>🪙 ${c.pieces} 피스 + ${[c.cos.av ? '아바타 ' + avEmoji(c.cos.av) : '', c.cos.fr ? '테두리 ' + (cosItem(FRAMES, c.cos.fr) || {}).name : '', c.cos.ti ? '칭호 「' + titleName(c.cos.ti) + '」' : ''].filter(Boolean).join(' · ')}</span></div>
        ${c.claimed ? '<span class="ac-got">수령 완료</span>'
          : c.cleared ? `<button class="btn primary sm" type="button" data-achchap="${c.n}">보상 받기</button>`
            : `<span class="ac-dim">${c.total - c.done}개 남음</span>`}
      </div>
      <p class="cos-hint">업적 하나를 깨면 카드의 <b>「+N 받기」</b>로 피스를 받습니다(업적마다 1회, 예전에 이미 깬 업적도 소급 수령). 챕터를 모두 깨면 <b>올클리어 보상</b>으로 많은 피스와 전용 꾸미기를 받습니다.</p>`;
    body.querySelectorAll('[data-achclaim]').forEach((b) => { b.onclick = () => claimAch(b.dataset.achclaim); });
    body.querySelectorAll('[data-achall]').forEach((b) => { b.onclick = () => claimAchAll(Number(b.dataset.achall)); });
    body.querySelectorAll('[data-achchap]').forEach((b) => { b.onclick = () => claimChapter(Number(b.dataset.achchap)); });
  }
  function openAch(tab) {
    if (!prof()) return;
    if (tab) achTab = tab;
    renderAch();
    openModal('modalAch');
  }

  /* =========================================================
     화면 — 꾸미기 (상점 · 장착)
     ========================================================= */
  const COS_TABS = [
    { k: 'av', ic: '🙂', name: '아바타' }, { k: 'fr', ic: '🖼️', name: '테두리' },
    { k: 'ti', ic: '🏷️', name: '칭호' }, { k: 'bd', ic: '🌄', name: '배경' },
  ];
  function cosListOf(kind) {
    return kind === 'av' ? AVATARS : kind === 'fr' ? FRAMES : kind === 'ti' ? TITLES : BACKDROPS;
  }
  function renderCos() {
    const p = prof();
    if (!p) return;
    ensureSharedItems();
    const cur = cosOf();
    const info = cosInfo(Object.assign({}, cur, { admin }));
    const head = $('#cosHead');
    if (head) {
      head.innerHTML = `<span class="cos-av" style="${esc(info.frame)}"><i>${info.emoji}</i></span>
        <div class="cos-who"><b>${esc((acc() && acc().nick) || p.nick || '나')}</b>
          ${info.title ? `<span class="cos-title">🏷️ ${esc(info.title)}</span>` : ''}
          <span class="cos-sub">🪙 ${p.pieces | 0} 피스${admin ? ' · 관리자' : ''}</span></div>`;
    }
    const tabs = $('#cosTabs');
    if (tabs) {
      tabs.innerHTML = COS_TABS.map((t) => `<button type="button" data-costab="${t.k}" class="${cosTab === t.k ? 'on' : ''}">${t.ic} ${t.name}</button>`).join('')
        + `<button type="button" data-costab="admin" class="${cosTab === 'admin' ? 'on' : ''}">🛡️ 관리자 전용</button>`;
      tabs.querySelectorAll('[data-costab]').forEach((b) => { b.onclick = () => { cosTab = b.dataset.costab; renderCos(); }; });
    }
    const body = $('#cosBody');
    if (!body) return;
    if (cosTab === 'admin' && !admin) {
      body.innerHTML = `<div class="adm-code">
        <p class="hintline">관리자 전용 꾸미기는 <b>비밀코드</b>로 인증한 계정만 쓸 수 있습니다.</p>
        <label class="field"><span>관리자 코드</span><input id="admCodeIn" type="password" maxlength="40" placeholder="관리자 코드" autocomplete="off"></label>
        <p class="cp-msg" id="admCodeMsg" role="status"></p>
        <div class="rowbtns" style="border:0;padding:0"><button class="btn primary" id="admCodeGo" type="button">인증</button></div>
      </div>`;
      const go = body.querySelector('#admCodeGo');
      if (go) go.onclick = () => {
        const r = adminEnable((body.querySelector('#admCodeIn') || {}).value || '');
        const msg = body.querySelector('#admCodeMsg');
        if (r.err) { if (msg) msg.textContent = r.err; return; }
        toast('관리자 모드를 켰습니다');
        cosTab = 'admin';
        renderCos(); renderHome();
      };
      return;
    }
    const list = cosListOf(cosTab === 'admin' ? 'av' : cosTab);
    const kinds = cosTab === 'admin' ? ['av', 'fr', 'ti'] : [cosTab];
    let items = [];
    kinds.forEach((k) => {
      cosListOf(k).forEach((it) => { if ((cosTab === 'admin') === !!it.admin) items.push(Object.assign({ kind: k }, it)); });
    });
    const promoMsg = String(SYS.promoMsg || '').trim();
    body.innerHTML = `
      ${promoMsg ? `<div class="cos-promo"><span aria-hidden="true">📣</span><b>${esc(promoMsg)}</b></div>` : ''}
      ${shopLockedNow() ? '<p class="cos-locknote">🔒 지금은 상점이 잠겨 있습니다 — 운영자가 열 때까지 구매할 수 없습니다.</p>' : ''}
      <div class="cos-grid">
        ${items.map((it) => {
          const on = (cur[it.kind] || '') === it.id;
          const open = cosUnlocked(it);
          const owned = it.price ? cosOwned(it.id) : false;
          const kind = it.kind;
          const sPrice = shopPriceOf(it);
          const sOff = shopOffOf(it);
          const face = kind === 'av' ? `<i class="cg-emoji">${it.e}</i>`
            : kind === 'fr' ? `<i class="cg-frame" style="${esc(it.s || '')}"></i>`
              : kind === 'ti' ? `<i class="cg-title">${esc(it.name || '없음')}</i>`
                : `<i class="cg-bd" style="background:${esc(it.s || '')}"></i>`;
          return `<button class="cos-item ${on ? 'on' : ''} ${open ? '' : 'locked'}" type="button"
              data-cos-kind="${kind}" data-cos-id="${esc(it.id)}" ${open ? '' : 'data-locked="1"'}>
            <span class="ci-face">${face}</span>
            <b>${esc(it.name || '없음')}</b>
            <em>${open ? (on ? '장착 중' : '눌러서 장착') : it.price ? `<span class="ci-price">${sOff ? `<s>${listPriceOf(it)}</s>` : ''}💎 ${sPrice} 피스${sOff ? `<i class="cos-off">${sOff}% OFF</i>` : ''}</span>` : it.req ? '업적으로 해금' : it.ch ? `Ch.${it.ch} 보상` : '잠김'}</em>
            ${open ? '' : (owned ? '<span class="ci-owned">소장 중</span>' : '')}
          </button>`;
        }).join('')}
      </div>
      ${cosTab === 'admin' ? '<p class="cos-hint">관리자 전용 장식은 인증한 계정에서만 보입니다. 인증을 풀면 자동으로 기본 장식으로 돌아갑니다.</p>'
        : '<p class="cos-hint">🔒 는 업적·챕터 보상으로 열립니다. <b>💎 가격</b>이 붙은 장식은 피스로 사면 이 계정에 영구히 남습니다.<br>섯다와 꾸미기를 함께 씁니다 — 한쪽에서 산 장식은 다른 쪽에서도 보입니다.</p>'}
      ${admin ? '<div class="rowbtns" style="border:0;padding:0;justify-content:flex-start;margin-top:8px"><button class="btn ghost sm" type="button" id="admOff">관리자 모드 해제</button></div>' : ''}`;
    body.querySelectorAll('[data-cos-kind]').forEach((b) => {
      b.onclick = () => {
        const kind = b.dataset.cosKind;
        const id = b.dataset.cosId;
        const it = cosItem(cosListOf(kind === 'av' ? 'av' : kind), id);
        if (!it) return;
        if (!cosUnlocked(it)) {
          if (it.price && !cosOwned(it.id)) buyCos(kind, it);
          else toast('아직 열리지 않은 장식입니다 — 업적을 깨거나 챕터 보상을 받으세요', true);
          return;
        }
        if (!equip(kind, id)) return;
        toast(`${it.name || '기본'} 장착`);
      };
    });
    const off = body.querySelector('#admOff');
    if (off) off.onclick = () => { adminDisable(); renderCos(); };
  }
  function buyCos(kind, it) {
    const p = prof();
    if (!p) return;
    if (shopLockedNow()) { toast('지금은 상점이 잠겨 있습니다 — 운영자 공지를 확인해 주세요', true); return; }
    const price = shopPriceOf(it);
    const off = shopOffOf(it);
    if ((p.pieces | 0) < price) { toast(`피스가 모자랍니다 — ${price} 필요 · 보유 ${p.pieces | 0}`, true); return; }
    if (!confirm(`‘${it.name}’을(를) ${price} 피스로 살까요?${off ? ` (원가 ${listPriceOf(it)} 피스 · ${off}% 할인)` : ''}`)) return;
    if (!spendPieces(price)) return;
    p.cosOwned = Array.isArray(p.cosOwned) ? p.cosOwned : [];
    if (p.cosOwned.indexOf(it.id) < 0) p.cosOwned.push(it.id);
    save();
    writeSharedCos();
    toast(`‘${it.name}’ 구매 완료 · ${price} 피스`);
    equip(kind, it.id);
    renderCos(); renderHome();
  }
  function spendPieces(n) {
    if (api && api.spendPieces) return api.spendPieces(n);
    return false;
  }

  /* =========================================================
     화면 — 다른 사람 전적 (총 플레이 시간 포함)
     ========================================================= */
  const GAME_LABEL = { bw: '흑과 백', s12: '십이장기', dp: '양면포커', ma: '마이너스 경매 2', sp: '시드 포커', ta: '시간 경매', hs: 'HIT, STAY', hw: '히든 워드' };
  function openUserStats(rec) {
    if (!rec) return;
    const info = cosInfo(rec);
    const body = $('#userBody');
    if (!body) return;
    const rate = rec.played ? Math.round((rec.wins / rec.played) * 100) : 0;
    const g = rec.g || {};
    const rows = Object.keys(GAME_LABEL).map((k) => {
      const s = g[k] || { p: 0, w: 0 };
      const r = s.p ? Math.round((s.w / s.p) * 100) : 0;
      return `<div class="us-row"><span>${GAME_LABEL[k]}</span><b>${s.w}승 ${Math.max(0, s.p - s.w)}패</b><em>${s.p ? r + '%' : '—'}</em></div>`;
    }).join('');
    body.innerHTML = `
      <div class="us-hero">
        <span class="us-av" style="${esc(info.frame)}">${info.emoji}</span>
        <div class="us-who"><b>${esc(rec.nick)}${rec.admin ? ' <i class="ad-badge sm">관리자</i>' : ''}</b>
          ${info.title ? `<span class="us-title">🏷️ ${esc(info.title)}</span>` : ''}
          <span class="us-seen">${rec.online ? '● 온라인 중' : '최근 접속 ' + esc(fmtAgo(rec.lastSeen))}</span></div>
      </div>
      <div class="st-hero">
        <div class="st-cell"><span>총 플레이 시간</span><b>${esc(fmtPlay(rec.playSec))}</b></div>
        <div class="st-cell"><span>총 판수</span><b>${rec.played | 0}</b></div>
        <div class="st-cell"><span>승률</span><b>${rate}%</b></div>
        <div class="st-cell"><span>보유 피스</span><b>🪙 ${rec.pieces | 0}</b></div>
      </div>
      <div class="st-block"><h3>전적 <em>${rec.wins | 0}승 ${rec.draws | 0}무 ${rec.losses | 0}패</em></h3>
        <div class="us-grid">${rows}</div>
      </div>
      <div class="st-block"><h3>업적 · 연승 <em>${rec.ach | 0}개 달성</em></h3>
        <div class="us-row"><span>최고 연승</span><b>${rec.bestStreak | 0}연승</b><em>${rec.ach | 0} / ${ACH.length}</em></div>
      </div>`;
    openModal('modalUser');
  }

  /* =========================================================
     화면 — 관리자 콘솔
     ========================================================= */
  function openAdminConsole() {
    if (!admin) { toast('관리자 모드에서만 열 수 있습니다', true); return; }
    renderAdmin();
    openModal('modalAdmin');
  }
  function renderAdmin() {
    const box = $('#adminBody');
    if (!box) return;
    const pres = presenceNow();
    const rooms = api && api.roomList ? api.roomList() : [];
    box.innerHTML = `
      <p class="adm-lead">관리자 계정은 게임에 <b>참가하지 않고</b> 관전·운영만 합니다. 여기서 바꾼 값은 <b>접속 중인 모든 화면</b>에 즉시 적용되고, 서버(retained)에 남아 새로 들어온 사람에게도 그대로 적용됩니다.</p>
      <div class="adm-live" id="admStatus"></div>
      <section class="adm-card">
        <h3>📢 공지 · 점검</h3>
        <div class="adm-row">
          <input id="admNoticeIn" class="adm-in grow" maxlength="120" placeholder="모든 화면 위에 띄울 공지 (예: 오늘 22시 점검)">
          <button class="btn primary sm" type="button" data-adm="noticeOn">공지 띄우기</button>
          <button class="btn ghost sm" type="button" data-adm="noticeOff">내리기</button>
        </div>
        <div class="adm-row">
          <label class="adm-check"><input type="checkbox" id="admMaintIn" ${SYS.maint ? 'checked' : ''}> 점검 모드</label>
          <input id="admMaintMsg" class="adm-in grow" maxlength="120" placeholder="점검 안내 문구" value="${esc(SYS.maintMsg || '')}">
          <button class="btn ghost sm" type="button" data-adm="maintApply">점검 적용</button>
        </div>
        <div class="adm-row adm-presets">
          <span class="adm-dim">공지 프리셋</span>
          <button class="btn ghost xs" type="button" data-adm="preset" data-msg="🎉 반값 세일 진행중! 꾸미기 상점 50% 할인">🎉 반값 세일</button>
          <button class="btn ghost xs" type="button" data-adm="preset" data-msg="⏱️ 잠시 후 점검합니다 — 진행 중인 판을 마무리해 주세요">⏱️ 점검 예고</button>
          <button class="btn ghost xs" type="button" data-adm="preset" data-msg="🛒 새 꾸미기 입고! 꾸미기에서 확인하세요">🛒 신상 입고</button>
          <button class="btn ghost xs" type="button" data-adm="preset" data-msg="🏆 업적 보상 2배 이벤트 진행중!">🏆 보상 2배</button>
        </div>
        <p class="adm-now" id="admNoticeNow"></p>
      </section>
      <section class="adm-card">
        <h3>⚙️ 라이브 설정 <small>모든 유저에게 즉시 적용</small></h3>
        <div class="adm-grid">
          <label class="adm-f"><span>1대1 턴 제한 <b id="admTurnOut">${SYS.turnSec}초</b></span>
            <input type="range" id="admTurn" min="8" max="60" step="1" value="${SYS.turnSec}"></label>
          <label class="adm-f"><span>새 계정 시작 피스</span>
            <input type="number" id="admStart" min="0" max="50" step="1" value="${SYS.startPieces}"></label>
        </div>
        <div class="adm-row">
          <button class="btn primary sm" type="button" data-adm="cfgApply">적용</button>
          <button class="btn ghost sm" type="button" data-adm="cfgReset">기본값</button>
        </div>
      </section>
      <section class="adm-card" id="admShopCard">
        <h3>🛒 상점 · 이벤트 <small>할인 · 개별 가격 · 보상 배율</small></h3>
        <div class="adm-grid">
          <label class="adm-f"><span>전체 할인율</span>
            <div class="adm-inline">
              <select id="admShopOffSel" class="adm-in">
                <option value="0">할인 없음</option>
                <option value="10">10%</option><option value="20">20%</option><option value="30">30%</option>
                <option value="50">50%</option><option value="70">70%</option><option value="custom">직접 입력</option>
              </select>
              <input id="admShopOff" class="adm-in num" type="number" min="0" max="95" step="1" placeholder="%">
            </div></label>
          <label class="adm-f"><span>업적 보상 배율</span>
            <select id="admAchMult" class="adm-in">
              <option value="1">1배 (기본)</option><option value="1.5">1.5배</option>
              <option value="2">2배</option><option value="3">3배</option>
            </select></label>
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
            <option value="bd">배경</option><option value="fr">테두리</option><option value="ti">칭호</option><option value="av">아바타</option>
          </select>
          <select id="admPriceItem" class="adm-in grow"></select>
          <input id="admPriceVal" class="adm-in num" type="number" min="0" step="10" placeholder="가격">
          <button class="btn primary sm" type="button" data-adm="priceSet">가격 지정</button>
          <button class="btn ghost sm" type="button" data-adm="priceClear">기본가 복원</button>
        </div>
        <div class="adm-row">
          <select id="admPromoItem" class="adm-in grow"></select>
          <input id="admPromoVal" class="adm-in num" type="number" min="0" step="10" placeholder="특가">
          <button class="btn primary sm" type="button" data-adm="promoSet">특가 지정</button>
          <button class="btn ghost sm" type="button" data-adm="promoClear">특가 해제</button>
        </div>
        <p class="adm-hint">지정가 → 특가 → 전체 할인 순서로 계산됩니다. 할인 중에는 상점에 원가 취소선과 <b>N% OFF</b> 배지가 함께 뜨고, 결제되는 피스도 할인가입니다.</p>
      </section>
      <section class="adm-card">
        <h3>🎟️ 즉석 피스 쿠폰</h3>
        <div class="adm-row">
          <input id="admCpCode" class="adm-in code" maxlength="20" placeholder="쿠폰 코드 (예: SURVIVE100)">
          <input id="admCpAmt" class="adm-in num" type="number" min="0" step="1" placeholder="지급 피스">
          <button class="btn primary sm" type="button" data-adm="cpAdd">발급</button>
        </div>
        <ul class="adm-list" id="admCoupons"></ul>
      </section>
      <section class="adm-card">
        <h3>🚪 열린 방 <small>강제 폭파 · 관리자 관전</small></h3>
        <ul class="adm-list" id="admRooms"></ul>
        <div class="adm-row">
          <button class="btn ghost sm" type="button" data-adm="roomRefresh">방 목록 새로고침</button>
          <button class="btn ghost sm" type="button" data-adm="roomPanel">내가 있는 방 관리(강퇴)</button>
        </div>
      </section>
      <section class="adm-card">
        <h3>💰 유저 관리 <small>피스 지급 · 순위표 숨김</small></h3>
        <div class="adm-row">
          <select id="admUserSel" class="adm-in grow"></select>
          <input id="admPieceAmt" class="adm-in num" type="number" min="0" step="1" placeholder="피스">
          <button class="btn primary sm" type="button" data-adm="pieces" data-sign="1">지급</button>
          <button class="btn ghost sm" type="button" data-adm="pieces" data-sign="-1">차감</button>
        </div>
        <ul class="adm-list" id="admUsers"></ul>
      </section>`;
    box.querySelectorAll('[data-adm]').forEach((b) => { b.onclick = () => onAdminClick(b); });
    const turn = box.querySelector('#admTurn');
    if (turn) turn.oninput = () => { const o = box.querySelector('#admTurnOut'); if (o) o.textContent = turn.value + '초'; };
    renderAdminStatus(); renderAdmCoupons(); renderAdmRooms(); renderAdmUsers(); renderAdmShop();
    void pres; void rooms;
  }
  function renderAdminStatus() {
    const el = $('#admStatus');
    if (!el) return;
    const dbg = api && api.netDebug ? api.netDebug() : {};
    const online = presenceNow().length;
    el.innerHTML = `<span class="adm-pill ${dbg.status === 'on' ? 'on' : 'off'}">${dbg.status === 'on' ? '실시간 연결됨' : '연결 중…'}</span>
      <span>브로커 <b>${esc(String(dbg.broker || '—'))}</b></span>
      <span>접속자 <b>${online}</b>명</span>
      <span>설정 갱신 <b>${SYS.at ? new Date(SYS.at).toLocaleTimeString('ko-KR') : '—'}</b>${SYS.by ? ' · ' + esc(SYS.by) : ''}</span>`;
    const now = $('#admNoticeNow');
    if (now) {
      now.innerHTML = [
        SYS.notice ? `공지: “${esc(SYS.notice)}”` : '공지 없음',
        SYS.maint ? `점검 중${SYS.maintMsg ? ' — ' + esc(SYS.maintMsg) : ''}` : '점검 아님',
      ].join(' · ');
    }
    const maint = $('#admMaintIn');
    if (maint) maint.checked = !!SYS.maint;
  }
  /** 콘솔 「상점 · 이벤트」 칸을 현재 설정으로 채운다 */
  function renderAdmShop() {
    const box = $('#admShopCard');
    if (!box) return;
    const cfg = shopCfg();
    const off = shopOffPct();
    const offSel = $('#admShopOffSel');
    const offIn = $('#admShopOff');
    if (offSel) {
      offSel.value = ['0', '10', '20', '30', '50', '70'].indexOf(String(off)) >= 0 ? String(off) : 'custom';
      offSel.onchange = () => { if (offSel.value !== 'custom' && offIn) offIn.value = offSel.value; };
    }
    if (offIn) offIn.value = off;
    const mult = $('#admAchMult');
    if (mult) mult.value = String(achBoost());
    const lock = $('#admShopLock');
    if (lock) lock.checked = !!cfg.lock;
    const msg = $('#admPromoMsg');
    if (msg) msg.value = SYS.promoMsg || '';
    const kindSel = $('#admPriceKind');
    const itemSel = $('#admPriceItem');
    const fillItems = () => {
      if (!itemSel) return;
      const kind = kindSel ? kindSel.value : 'bd';
      const list = shopCatalog().filter((x) => x.kind === kind);
      const want = itemSel.value;
      itemSel.innerHTML = list.map((x) => `<option value="${x.id}">${esc(x.name)} · ${x.price} 피스</option>`).join('');
      if (want && list.some((x) => x.id === want)) itemSel.value = want;
    };
    if (kindSel) { kindSel.onchange = fillItems; fillItems(); }
    const promoItem = $('#admPromoItem');
    if (promoItem) {
      const want = promoItem.value || cfg.promo.id;
      promoItem.innerHTML = '<option value="">특가 없음</option>' + shopCatalog().map((x) => `<option value="${x.id}">[${({ av: '아바타', fr: '테두리', ti: '칭호', bd: '배경' })[x.kind] || x.kind}] ${esc(x.name)} · ${x.price}</option>`).join('');
      if (want) promoItem.value = want;
    }
    const now = $('#admShopNow');
    if (now) {
      const pr = cfg.promo;
      const prIt = pr.id ? shopCatalog().find((x) => x.id === pr.id) : null;
      const ovN = Object.keys(cfg.prices || {}).length;
      now.innerHTML = [
        off ? `<b>전체 ${off}% 할인</b>` : '할인 없음',
        `업적 보상 <b>${achBoost()}배</b>`,
        cfg.lock ? '<b>상점 잠금</b>' : '상점 열림',
        ovN ? `개별 가격 <b>${ovN}</b>개` : '개별 가격 없음',
        prIt ? `특가 <b>${esc(prIt.name)}</b> ${pr.price}` : '특가 없음',
        SYS.promoMsg ? `배너 “${esc(SYS.promoMsg)}”` : '배너 없음',
      ].join(' · ');
    }
  }

  function renderAdmCoupons() {
    const ul = $('#admCoupons');
    if (!ul) return;
    const list = SYS.coupons || [];
    if (!list.length) { ul.innerHTML = '<li class="adm-empty">발급한 쿠폰이 없습니다.</li>'; return; }
    ul.innerHTML = list.map((c) => `<li class="adm-li">
      <code>${esc(c.code)}</code><b>🪙 ${c.pieces}</b>
      <span class="adm-dim">${esc(c.name || '')}</span>
      <button class="btn ghost xs" type="button" data-admcp="${esc(c.code)}">삭제</button>
    </li>`).join('');
    ul.querySelectorAll('[data-admcp]').forEach((b) => {
      b.onclick = () => {
        publishLiveConfig({ coupons: (SYS.coupons || []).filter((c) => c.code !== b.dataset.admcp) });
        renderAdmCoupons();
        toast('쿠폰을 삭제했습니다');
      };
    });
  }
  function renderAdmRooms() {
    const ul = $('#admRooms');
    if (!ul) return;
    const list = (api && api.roomList ? api.roomList() : []) || [];
    if (!list.length) { ul.innerHTML = '<li class="adm-empty">지금 열린 방이 없습니다.</li>'; return; }
    ul.innerHTML = list.map((r) => {
      const live = roomAlive(r);
      if (!live) return '';
      const max = r.max | 0 || 2;
      return `<li class="adm-li">
        <span class="adm-rmode">${max > 2 ? '다인전' : '1대1'}</span>
        <b>${esc(r.name || '이름 없는 방')}</b>
        <span class="adm-dim">방장 ${esc(r.host || '?')} · ${r.players | 0}/${max}명 · 관전 ${r.specs | 0}${r.status === 'playing' ? ' · 게임 중' : ''}${r.locked ? ' · 🔒' : ''}</span>
        <span class="adm-act">
          <button class="btn ghost xs" type="button" data-admroom-spec="${esc(r.id)}" ${r.locked ? 'disabled' : ''}>관리자 관전</button>
          <button class="btn danger xs" type="button" data-admroom-kill="${esc(r.id)}">강제 폭파</button>
        </span>
      </li>`;
    }).join('');
    ul.querySelectorAll('[data-admroom-spec]').forEach((b) => {
      b.onclick = () => {
        const room = (api.roomList() || []).find((r) => r.id === b.dataset.admroomSpec);
        if (!room) { toast('방이 이미 닫혔습니다', true); renderAdmRooms(); return; }
        if (room.locked) { toast('비밀번호 방은 관리자 관전을 바로 할 수 없습니다', true); return; }
        closeModal('modalAdmin');
        if (api.joinInvite) api.joinInvite(room, 'spec');
      };
    });
    ul.querySelectorAll('[data-admroom-kill]').forEach((b) => {
      b.onclick = () => {
        const room = (api.roomList() || []).find((r) => r.id === b.dataset.admroomKill);
        if (!room) { toast('방이 이미 닫혔습니다', true); renderAdmRooms(); return; }
        if (api.killRoom) api.killRoom(room);
        renderAdmRooms();
        toast(`‘${room.name || '방'}’을(를) 폭파했습니다`);
      };
    });
  }
  function roomAlive(r) {
    if (!r) return false;
    const t = Number(r.hb || r.ts || r.at) || 0;
    return !t || Date.now() - t < 10 * 60 * 1000;
  }
  function admTargets() {
    const map = new Map();
    presenceNow().forEach((p) => {
      if (!p || !p.nick) return;
      const k = 'acc:' + String(p.nick).toLowerCase();
      map.set(k, { key: k, nick: p.nick, id: p.id || '', online: true, admin: !!p.admin, me: !!p.me, lastSeen: Date.now(), rec: null });
    });
    rankRecords().forEach((r) => {
      if (!r || !r.nick) return;
      const k = 'acc:' + String((r.id || r.nick)).toLowerCase();
      const ex = [...map.values()].find((t) => String(t.nick).toLowerCase() === String(r.nick).toLowerCase());
      if (ex) { ex.id = r.id; ex.pieces = r.pieces; ex.hidden = !!r.hidden; ex.rec = r; ex.lastSeen = Math.max(ex.lastSeen || 0, r.lastSeen || 0); return; }
      map.set(k, { key: k, nick: r.nick, id: r.id, online: !!r.online, admin: !!r.admin, pieces: r.pieces, hidden: !!r.hidden, lastSeen: Number(r.lastSeen) || 0, rec: r });
    });
    return [...map.values()].sort((a, b) => (Number(b.online) - Number(a.online)) || String(a.nick).localeCompare(String(b.nick), 'ko'));
  }
  function renderAdmUsers() {
    const ul = $('#admUsers');
    const sel = $('#admUserSel');
    if (!ul) return;
    const list = admTargets().filter((t) => !t.me);
    if (sel) {
      const want = sel.value;
      sel.innerHTML = list.map((t) => `<option value="${esc(t.key)}">${esc(t.nick)}${t.online ? ' (접속 중)' : ''}</option>`).join('')
        || '<option value="">대상 없음</option>';
      if (want && list.some((t) => t.key === want)) sel.value = want;
    }
    if (!list.length) { ul.innerHTML = '<li class="adm-empty">접속자·순위 기록이 아직 없습니다.</li>'; return; }
    ul.innerHTML = list.map((t) => {
      const seen = t.online ? '● 온라인 중' : (t.lastSeen ? fmtAgo(t.lastSeen) + ' 접속' : '기록 없음');
      return `<li class="adm-li adm-user">
        <b>${esc(t.nick)}</b>${t.admin ? '<i class="ad-badge sm">관리자</i>' : ''}
        <span class="adm-seen${t.online ? ' on' : ''}">${esc(seen)}</span>
        <span class="adm-dim">${t.pieces != null ? `🪙 ${t.pieces}` : ''}${t.hidden ? ' · 순위표 숨김' : ''}</span>
        <span class="adm-act">
          <button class="btn ghost xs" type="button" data-admuser="${esc(t.key)}" ${t.rec ? '' : 'disabled'}>상세 보기</button>
          <button class="btn ghost xs" type="button" data-admhide="${esc(t.key)}" ${t.id ? '' : 'disabled'}>${t.hidden ? '순위표 올리기' : '순위표 숨김'}</button>
        </span>
      </li>`;
    }).join('');
    ul.querySelectorAll('[data-admuser]').forEach((b) => {
      b.onclick = () => {
        const t = admTargets().find((x) => x.key === b.dataset.admuser);
        if (t && t.rec) openUserStats(t.rec);
      };
    });
    ul.querySelectorAll('[data-admhide]').forEach((b) => {
      b.onclick = () => {
        const t = admTargets().find((x) => x.key === b.dataset.admhide);
        if (!t) return;
        const cid = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        const ok = api.publishSysCmd ? api.publishSysCmd(t.id, { cid, act: 'hideRank', on: !t.hidden }) : false;
        if (!ok) { toast('전송 실패 — 실시간 연결을 확인해 주세요', true); return; }
        t.hidden = !t.hidden;
        renderAdmUsers();
        toast(`${t.nick} — 순위표 ${t.hidden ? '숨김' : '다시 올리기'} 명령 전송`);
      };
    });
  }
  function onAdminClick(b) {
    const act = b.dataset.adm;
    if (act === 'noticeOn') {
      const v = (($('#admNoticeIn') || {}).value || '').trim();
      if (!v) { toast('공지 문구를 입력해 주세요', true); return; }
      publishLiveNotice({ text: v, kind: 'info' });
      toast('공지를 띄웠습니다 — 접속 중인 모든 화면에 표시됩니다');
      return;
    }
    if (act === 'noticeOff') { publishLiveNotice({ text: '' }); toast('공지를 내렸습니다'); return; }
    if (act === 'maintApply') {
      const on = !!($('#admMaintIn') || {}).checked;
      const msg = String((($('#admMaintMsg') || {}).value) || '').trim();
      publishLiveNotice({ maint: on, maintMsg: msg });
      toast(on ? '점검 모드 ON — 새 게임·방 만들기가 막힙니다' : '점검 모드 OFF');
      return;
    }
    if (act === 'cfgApply') {
      const turnSec = clamp(Math.round(Number(($('#admTurn') || {}).value) || 20), 8, 60);
      const startPieces = clamp(Math.round(Number(($('#admStart') || {}).value) || 0), 0, 50);
      publishLiveConfig({ turnSec, startPieces });
      toast(`적용 — 1대1 턴 ${turnSec}초 · 새 계정 시작 피스 ${startPieces}`);
      return;
    }
    if (act === 'cfgReset') {
      publishLiveConfig({ turnSec: SYS_DEF.turnSec, startPieces: SYS_DEF.startPieces });
      renderAdmin();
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
      const multRaw = Number((($('#admAchMult') || {}).value) || 1) || 1;
      const achMult = clamp(Math.round(multRaw * 10) / 10, 1, 5);
      const lock = !!($('#admShopLock') || {}).checked;
      const promoMsg = String((($('#admPromoMsg') || {}).value) || '').trim().slice(0, 60);
      publishLiveConfig({ shop: Object.assign({}, shopCfg(), { off, lock }), achMult, promoMsg });
      renderAdmShop();
      toast(`상점 설정 적용 — 전체 ${off}% 할인 · 보상 ${achMult}배${lock ? ' · 잠금' : ''}`);
      return;
    }
    if (act === 'shopReset') {
      publishLiveConfig({ shop: Object.assign({}, shopCfg(), { off: 0, lock: false, promo: { id: '', price: 0 } }), achMult: 1, promoMsg: '' });
      renderAdmShop();
      toast('할인·잠금·특가·배너를 모두 해제했습니다');
      return;
    }
    if (act === 'priceSet' || act === 'priceClear') {
      const id = ($('#admPriceItem') || {}).value || '';
      if (!id) { toast('상품을 고르지 못했습니다', true); return; }
      const prices = Object.assign({}, shopCfg().prices || {});
      if (act === 'priceSet') {
        const val = Math.round(Number((($('#admPriceVal') || {}).value) || 0));
        if (!(val >= 0)) { toast('가격을 입력해 주세요', true); return; }
        prices[id] = clamp(val, 0, 1000000000);
      } else {
        delete prices[id];
      }
      publishLiveConfig({ shop: Object.assign({}, shopCfg(), { prices }) });
      const it = shopCatalog().find((x) => x.id === id);
      if ($('#admPriceVal')) $('#admPriceVal').value = '';
      renderAdmShop();
      toast(act === 'priceSet' ? `‘${it ? it.name : id}’ 가격을 ${fmt(Number(prices[id] || 0))} 피스로 지정` : '기본 가격으로 돌렸습니다');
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
      toast(`특가 적용 — ${fmt(val)} 피스`);
      return;
    }
    if (act === 'promoClear') {
      publishLiveConfig({ shop: Object.assign({}, shopCfg(), { promo: { id: '', price: 0 } }) });
      renderAdmShop();
      toast('특가를 해제했습니다');
      return;
    }
    if (act === 'cpAdd') {
      const code = normCode((($('#admCpCode') || {}).value) || '');
      const pieces = Math.max(0, Math.round(Number((($('#admCpAmt') || {}).value) || 0)));
      if (!code || code.length < 3) { toast('쿠폰 코드를 3자 이상 입력해 주세요', true); return; }
      if (!pieces) { toast('지급할 피스를 입력해 주세요', true); return; }
      const list = (SYS.coupons || []).filter((c) => c.code !== code);
      list.unshift({ code, pieces, name: '이벤트 쿠폰', at: Date.now() });
      publishLiveConfig({ coupons: list.slice(0, 40) });
      if ($('#admCpCode')) $('#admCpCode').value = '';
      if ($('#admCpAmt')) $('#admCpAmt').value = '';
      renderAdmCoupons();
      toast(`쿠폰 ${code} 발급 — 설정 창의 쿠폰 칸에서 쓸 수 있습니다`);
      return;
    }
    if (act === 'roomPanel') {
      if (api && api.openAdmRoom) api.openAdmRoom();
      return;
    }
    if (act === 'roomRefresh') { renderAdmRooms(); renderAdminStatus(); if (api.refreshRooms) api.refreshRooms(); return; }
    if (act === 'pieces') {
      const key = ($('#admUserSel') || {}).value || '';
      const amt = Math.abs(Math.round(Number((($('#admPieceAmt') || {}).value) || 0)));
      const sign = Number(b.dataset.sign) < 0 ? -1 : 1;
      const t = admTargets().find((x) => x.key === key);
      if (!t) { toast('대상 유저를 고르지 못했습니다', true); return; }
      if (!amt) { toast('피스를 입력해 주세요', true); return; }
      const targetId = t.id || ('nick:' + t.nick);
      const cid = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const ok = api.publishSysCmd ? api.publishSysCmd(targetId, { cid, act: 'pieces', amt: amt * sign }) : false;
      if (!ok) { toast('전송 실패 — 실시간 연결을 확인해 주세요', true); return; }
      if ($('#admPieceAmt')) $('#admPieceAmt').value = '';
      toast(`${t.nick}에게 ${sign > 0 ? '+' : '-'}${fmt(amt)} 피스 전송`);
      return;
    }
  }
  function publishLiveConfig(patch) {
    const next = Object.assign({}, SYS, patch, { by: (acc() && acc().nick) || '' });
    next.at = Date.now();
    delete next.notice; delete next.noticeKind; delete next.maint; delete next.maintMsg;
    const ok = api && api.publishSysConfig ? api.publishSysConfig(next) : false;
    if (!ok) toast('설정을 서버로 보내지 못했습니다 — 실시간 연결을 확인해 주세요', true);
    SYS = normSys(Object.assign({}, SYS, patch, { at: next.at, by: next.by }), SYS);
    saveSys(); renderSys();
    if (admin) renderAdminStatus();
    return ok;
  }
  function publishLiveNotice(patch) {
    const next = { text: SYS.notice, kind: SYS.noticeKind, maint: SYS.maint, maintMsg: SYS.maintMsg, ...patch };
    const payload = { text: String(next.text || '').slice(0, 160), kind: next.kind === 'warn' ? 'warn' : 'info', maint: !!next.maint, maintMsg: String(next.maintMsg || '').slice(0, 160), by: (acc() && acc().nick) || '' };
    const ok = api && api.publishSysNotice ? api.publishSysNotice(payload) : false;
    if (!ok) toast('공지를 서버로 보내지 못했습니다 — 실시간 연결을 확인해 주세요', true);
    SYS = normSys({ notice: payload.text, noticeKind: payload.kind, maint: payload.maint, maintMsg: payload.maintMsg }, SYS);
    sysNoticeSeen = false;
    saveSys(); renderSys(); renderAdminStatus();
    return ok;
  }

  /* =========================================================
     홈 카드
     ========================================================= */
  function renderHome() {
    const p = prof();
    if (!p) return;
    const info = cosInfo(Object.assign({}, cosOf(), { admin }));
    /* 프로필 pill 꾸미기 */
    const pill = $('#btnAccount');
    if (pill) {
      const av = pill.querySelector('i');
      if (av) av.textContent = info.emoji;
      const fr = pill.querySelector('.acct-av');
      if (fr) fr.setAttribute('style', info.frame);
    }
    /* 업적 카드 */
    const achCard = $('#achCard');
    if (achCard) {
      const pr = achProgress();
      const n = achUnclaimed();
      achCard.innerHTML = `<span class="achcard-badge" id="achBadge" ${n ? '' : 'hidden'}>${n}</span>
        <div class="achc-head"><b>🎖️ 업적</b><span>${pr.done} / ${pr.total}</span></div>
        <div class="achc-bar"><i style="width:${pr.total ? Math.round((pr.done / pr.total) * 100) : 0}%"></i></div>
        <div class="achc-chips">${ACH_CH.map((c) => {
          const i = chapterInfo(c.n);
          const k = achUnclaimedOf(c.n);
          return `<span class="achc-chip ${i.cleared ? 'done' : ''}">${c.ic} ${i.done}/${i.total}${k ? `<i class="reddot">${k}</i>` : ''}</span>`;
        }).join('')}</div>
        <div class="achc-foot"><span>${n ? `받을 보상 <b>${n}</b>건` : '보상 수령 완료'}</span><em>열기 ›</em></div>`;
      achCard.classList.toggle('has-reward', n > 0);
    }
    /* 배경 */
    const homeScreen = $('#scHome');
    if (homeScreen) homeScreen.style.backgroundImage = info.bg || '';
    /* 꾸미기 칸 */
    const cosCard = $('#cosCard');
    if (cosCard) {
      cosCard.innerHTML = `<div class="achc-head"><b>🎨 꾸미기</b><span>${titleName(info.ti) ? esc(titleName(info.ti)) : '칭호 없음'}</span></div>
        <div class="cosc-body"><span class="cosc-av" style="${esc(info.frame)}">${info.emoji}</span>
          <div class="cosc-tx"><b>${esc((acc() && acc().nick) || p.nick || '나')}</b>
            <span>🪙 ${p.pieces | 0} 피스</span></div>
          <em>바꾸기 ›</em></div>`;
    }
    renderRank();
    renderLive();
    renderFriendCard();
    const admBtn = $('#btnAdminConsole');
    if (admBtn) admBtn.hidden = !admin;
  }

  /* =========================================================
     설정 모달에 붙는 칸 — 쿠폰 · 관리자 코드
     ========================================================= */
  function settingsHtml() {
    const p = prof();
    const used = (p && p.cpUsed) || [];
    return `<div class="st-block" style="margin-top:14px"><h3>🎟️ 쿠폰</h3>
      <p class="hintline" style="margin:0 0 8px">관리자가 발급한 이벤트 쿠폰으로 피스를 받습니다.${SYS.coupons && SYS.coupons.length ? ` 지금 쓸 수 있는 쿠폰 <b>${SYS.coupons.filter((c) => used.indexOf(c.code) < 0).length}개</b>` : ''}</p>
      <div class="adm-row">
        <input id="cpIn" class="adm-in grow" maxlength="24" placeholder="쿠폰 코드" autocomplete="off">
        <button class="btn primary sm" id="cpGo" type="button">사용</button>
      </div>
      <p class="cp-msg" id="cpMsg" role="status">${esc(settingsCouponMsg)}</p>
    </div>
    <div class="st-block" style="margin-top:14px"><h3>🛡️ 관리자 모드</h3>
      <p class="hintline" style="margin:0 0 8px">${admin ? '관리자 모드가 <b>켜져 있습니다</b> — 게임 참가 없이 관전·운영만 합니다.' : '비밀코드로 인증하면 방 관리·유저 관리 콘솔이 열립니다.'}</p>
      <div class="adm-row">
        ${admin ? '<button class="btn ghost sm" id="admOff2" type="button">관리자 모드 해제</button>'
          : `<input id="admCodeIn" class="adm-in grow" type="password" maxlength="40" placeholder="관리자 코드" autocomplete="off">
             <button class="btn ghost sm" id="admCodeGo" type="button">인증</button>`}
      </div>
      <p class="cp-msg" id="admCodeMsg" role="status"></p>
    </div>`;
  }
  function bindSettings() {
    const go = $('#cpGo');
    if (go) go.onclick = () => {
      const code = normCode(($('#cpIn') || {}).value || '');
      const p = prof();
      const msg = $('#cpMsg');
      if (!p) return;
      if (!code) { if (msg) msg.textContent = '쿠폰 코드를 입력해 주세요.'; return; }
      const c = (SYS.coupons || []).find((x) => x.code === code);
      if (!c) { if (msg) msg.textContent = '그 코드의 쿠폰이 없습니다.'; settingsCouponMsg = '그 코드의 쿠폰이 없습니다.'; return; }
      p.cpUsed = Array.isArray(p.cpUsed) ? p.cpUsed : [];
      if (p.cpUsed.indexOf(code) >= 0) { if (msg) msg.textContent = '이미 사용한 쿠폰입니다.'; settingsCouponMsg = '이미 사용한 쿠폰입니다.'; return; }
      p.cpUsed.push(code);
      if (p.cpUsed.length > 60) p.cpUsed = p.cpUsed.slice(-60);
      save();
      grantPieces(c.pieces, '쿠폰 ' + code);
      settingsCouponMsg = `쿠폰 ${code} 사용 완료 · 피스 +${c.pieces}`;
      if (msg) msg.textContent = settingsCouponMsg;
      renderHome();
    };
    const admGo = $('#admCodeGo');
    if (admGo) admGo.onclick = () => {
      const r = adminEnable(($('#admCodeIn') || {}).value || '');
      const msg = $('#admCodeMsg');
      if (r.err) { if (msg) msg.textContent = r.err; return; }
      toast('관리자 모드를 켰습니다 — 관전·운영만 가능합니다');
      if (msg) msg.textContent = '관리자 모드 ON';
      renderHome();
      closeModal('modalPiece'); openSettingsAgain();
    };
    const off = $('#admOff2');
    if (off) off.onclick = () => { adminDisable(); renderHome(); closeModal('modalPiece'); openSettingsAgain(); };
  }
  function openSettingsAgain() { if (api && api.openSettings) api.openSettings(); }

  /* =========================================================
     초기화
     ========================================================= */
  function mountVersion() {
    let el = document.getElementById('verChip');
    if (!el) {
      el = document.createElement('span');
      el.id = 'verChip';
      el.className = 'verchip floating';
      el.title = '서바이벌 ' + VERSION_TEXT;
      document.body.appendChild(el);
    }
    el.textContent = VERSION_TEXT;
  }
  function mountSysBars() {
    if (!document.getElementById('sysNotice')) {
      const nb = document.createElement('div');
      nb.id = 'sysNotice';
      nb.className = 'sysbar';
      nb.hidden = true;
      nb.innerHTML = '<span id="sysNoticeText"></span><button type="button" id="sysNoticeX">✕</button>';
      document.body.appendChild(nb);
    }
    if (!document.getElementById('sysMaint')) {
      const mb = document.createElement('div');
      mb.id = 'sysMaint';
      mb.className = 'sysbar maint';
      mb.hidden = true;
      mb.innerHTML = '<span id="sysMaintText"></span>';
      document.body.appendChild(mb);
    }
    const x = document.getElementById('sysNoticeX');
    if (x) x.onclick = () => { sysNoticeSeen = true; renderSys(); };
  }
  function bindHomeCards() {
    const ach = $('#achCard');
    if (ach) ach.onclick = () => openAch();
    const cos = $('#cosCard');
    if (cos) cos.onclick = () => { renderCos(); openModal('modalCos'); };
    bindRankTabs();
    const live = $('#btnLive');
    if (live) live.onclick = openLive;
    const openFr = () => {
      const body = $('#friendBody');
      if (body) body.dataset.mode = 'friends';
      renderFriends();
      openModal('modalFriend');
    };
    const fr = $('#btnFriends');
    if (fr) fr.onclick = openFr;
    const frOpen = $('#frOpen');
    if (frOpen) frOpen.onclick = openFr;
    const adm = $('#btnAdminConsole');
    if (adm) adm.onclick = openAdminConsole;
    const achClose = $('#achClose');
    if (achClose) achClose.onclick = () => closeModal('modalAch');
    const cosClose = $('#cosClose');
    if (cosClose) cosClose.onclick = () => closeModal('modalCos');
    const frClose = $('#friendClose');
    if (frClose) frClose.onclick = () => closeModal('modalFriend');
    const admClose2 = $('#adminClose');
    if (admClose2) admClose2.onclick = () => closeModal('modalAdmin');
    const admRoomClose = $('#admRoomClose');
    if (admRoomClose) admRoomClose.onclick = () => closeModal('modalAdmRoom');
    $$('[data-close="modalUser"]').forEach((b) => { b.onclick = () => closeModal('modalUser'); });
  }
  function init(options) {
    api = options || {};
    loadSys();
    mountVersion();
    mountSysBars();
    bindHomeCards();
    startTicker();
    /* 섯다 계정에 관리자로 인증해 둔 경우 그대로 이어받는다 */
    try { if (api.isAccountAdmin && api.isAccountAdmin()) admin = true; } catch (e) { admin = false; }
    if (api.setAdminFlag) api.setAdminFlag(admin);
    renderSys();
    checkAch(true);
    publishLb(true);
    renderHome();
  }
  /** 계정이 바뀌었을 때 — 화면 상태만 새로 그린다 */
  function onAccount() {
    checkAch(true);
    renderHome(); renderRank(); renderLive(); renderFriendCard();
    loadSys(); renderSys();
    publishLb(true);
  }
  /** 판이 끝나 기록된 직후 — 오늘 성과 · 업적 · 순위 */
  function afterRecord(game, res) {
    const p = prof();
    if (!p) return;
    const k = DAYKEY();
    if (!p.day || p.day.d !== k) p.day = { d: k, w: 0, l: 0, dd: 0 };
    if (res === 'w') p.day.w = (p.day.w | 0) + 1;
    else if (res === 'l') p.day.l = (p.day.l | 0) + 1;
    else p.day.dd = (p.day.dd | 0) + 1;
    p.lastAt = Date.now();
    save();
    checkAch();
    if (screenName() === 'scHome') renderHome();
    publishLb(true);
    void game;
    setTimeout(checkInvite, 400);
  }

  const SURV = {
    VERSION, VERSION_TEXT, ACH, ACH_CH, AVATARS, FRAMES, TITLES, BACKDROPS,
    init, onAccount, afterRecord, normProfile, mountVersion,
    adminActive, adminEnable, adminDisable, adminBlocked, adminCodeOK, setAdmin,
    sysLocked, sysTurnMs, onSysMessage, get sys() { return SYS; },
    get aiLevel() { return SYS.aiLevel; },
    get startPieces() { return SYS.startPieces; },
    onFriendMsg, checkInvite,
    achList, achDone, achProgress, achUnclaimed, achUnclaimedOf, chapterInfo, checkAch,
    openAch, renderAch, renderHome, renderRank, renderLive, openLive,
    renderCos, renderFriends, renderFriendCard, openUserStats, openAdminConsole,
    cosOf, cosInfo, cosOwned, cosUnlocked, equip, avEmoji, titleName, frameStyle, backdropStyle,
    settingsHtml, bindSettings,
    totals, totPlayed, totWins, fmtPlay, fmtAgo, lbRecord, publishLb, rankRecords, presenceNow, checkAchQuiet: () => checkAch(true), dayKey: DAYKEY,
    _debug: {
      shops: () => ({ av: AVATARS, fr: FRAMES, ti: TITLES, bd: BACKDROPS }),
      adminTargets: admTargets, sys: () => SYS, pendingInvite: () => pendingInvite,
      setSys: (patch) => { SYS = normSys(Object.assign({}, SYS, patch), SYS); saveSys(); renderSys(); },
      shopPrice: (it) => shopPriceOf(it), shopCatalog, shopState: () => ({
        off: shopOffPct(), lock: shopLockedNow(), achMult: achBoost(),
        promo: Object.assign({}, shopCfg().promo), promoMsg: SYS.promoMsg || '',
        prices: Object.assign({}, shopCfg().prices),
      }),
      publishConfig: (patch) => publishLiveConfig(patch || {}),
      renderAdmShop: () => renderAdmShop(),
    },
  };
  global.SURV = SURV;
})(typeof window !== 'undefined' ? window : globalThis);
