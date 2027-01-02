/* NBA 2K27 Web — data.js
 * 30 teams · rosters (2026-12 late), attribute model, guide content.
 * Pure data + pure helpers. No DOM access.
 */
(function (global) {
  'use strict';

  const VERSION = '4.1.0';

  // ── Team definitions. stars: [name, ovr, pos] as provided by the user ──
  const TEAM_DEFS = [
    // ── Eastern Conference ──
    { abbr: 'ATL', city: '애틀랜타', name: '호크스', conf: 'E', ovr: 81, c1: '#E03A3E', c2: '#FDB927', stars: [['제일런 존슨', 86, 'SF'], ['알렉산더-워커', 84, 'SG'], ['다이슨 대니얼스', 84, 'PG'], ['맥컬럼', 82, 'SG']] },
    { abbr: 'BOS', city: '보스턴', name: '셀틱스', conf: 'E', ovr: 82, c1: '#007A33', c2: '#BA9653', stars: [['테이텀', 95, 'SF'], ['폴 조지', 84, 'SG'], ['데릭 화이트', 83, 'PG']] },
    { abbr: 'BKN', city: '브루클린', name: '네츠', conf: 'E', ovr: 79, c1: '#2b2d33', c2: '#d9dde3', stars: [['랜들', 84, 'PF'], ['트레이 머피', 82, 'SF']] },
    { abbr: 'CHA', city: '샬럿', name: '호네츠', conf: 'E', ovr: 80, c1: '#1D1160', c2: '#00788C', stars: [['크니플', 84, 'SF'], ['브랜든 밀러', 82, 'SG'], ['코비 화이트', 82, 'PG'], ['나즈 리드', 81, 'C']] },
    { abbr: 'CHI', city: '시카고', name: '불스', conf: 'E', ovr: 81, c1: '#CE1141', c2: '#111111', stars: [['기디', 83, 'PG'], ['노먼 파월', 83, 'SG'], ['부젤리스', 82, 'PF'], ['케일럽 윌슨', 82, 'SF']] },
    { abbr: 'CLE', city: '클리블랜드', name: '캐벌리어스', conf: 'E', ovr: 82, c1: '#860038', c2: '#FDBB30', stars: [['도노반 미첼', 91, 'PG'], ['모블리', 86, 'C'], ['재럿 앨런', 84, 'PF'], ['하든', 83, 'SG']] },
    { abbr: 'DET', city: '디트로이트', name: '피스턴스', conf: 'E', ovr: 83, c1: '#1D42BA', c2: '#C8102E', stars: [['커닝햄', 95, 'PG'], ['아사르 톰슨', 86, 'PF'], ['듀런', 85, 'C']] },
    { abbr: 'IND', city: '인디애나', name: '페어서스', conf: 'E', ovr: 82, c1: '#002D62', c2: '#FDBB30', stars: [['할리버튼', 91, 'PG'], ['시아캄', 88, 'PF'], ['주바치', 84, 'C']] },
    { abbr: 'MIA', city: '마이애미', name: '히트', conf: 'E', ovr: 82, c1: '#98002E', c2: '#F9A01B', stars: [['아데토쿤보', 97, 'PF'], ['아데바요', 88, 'C'], ['데이비온 미첼', 83, 'SG']] },
    { abbr: 'MIL', city: '밀워키', name: '벅스', conf: 'E', ovr: 79, c1: '#00471B', c2: '#EEE1C6', stars: [['히로', 84, 'SG']] },
    { abbr: 'NYK', city: '뉴욕', name: '닉스', conf: 'E', ovr: 83, c1: '#006BB6', c2: '#F58426', stars: [['브런슨', 93, 'PG'], ['타운스', 93, 'C'], ['아누노비', 87, 'SF']] },
    { abbr: 'ORL', city: '올랜도', name: '매직', conf: 'E', ovr: 82, c1: '#0077C0', c2: '#C4CED4', stars: [['프란츠 바그너', 89, 'PF'], ['반케로', 87, 'PG'], ['베인', 84, 'SG']] },
    { abbr: 'PHI', city: '필라델피아', name: '76ers', conf: 'E', ovr: 85, c1: '#006BB6', c2: '#ED174C', stars: [['맥시', 92, 'PG'], ['제일런 브라운', 91, 'SG'], ['르브론', 90, 'SF'], ['엠비드', 90, 'C'], ['에지컴', 83, 'PF']] },
    { abbr: 'TOR', city: '토론토', name: '랩터스', conf: 'E', ovr: 83, c1: '#CE1141', c2: '#1a1a1a', stars: [['카와이 레너드', 93, 'SF'], ['스카티 반즈', 92, 'PF'], ['배럿', 82, 'SG'], ['퀴클리', 82, 'PG']] },
    { abbr: 'WAS', city: '워싱턴', name: '위저즈', conf: 'E', ovr: 80, c1: '#002B5C', c2: '#E31837', stars: [['트레이 영', 86, 'PG'], ['디반차', 82, 'PF'], ['키숀 조지', 82, 'SG']] },
    // ── Western Conference ──
    { abbr: 'DAL', city: '댈러스', name: '매버릭스', conf: 'W', ovr: 82, c1: '#002B5E', c2: '#B8A46F', stars: [['쿠퍼 플래그', 92, 'SF'], ['어빙', 86, 'PG']] },
    { abbr: 'DEN', city: '덴버', name: '너기츠', conf: 'W', ovr: 82, c1: '#0E2240', c2: '#FEC524', stars: [['요키치', 95, 'C'], ['머레이', 91, 'PG']] },
    { abbr: 'GSW', city: '골든스테이트', name: '워리어스', conf: 'W', ovr: 84, c1: '#1D428A', c2: '#FFC72C', stars: [['커리', 96, 'PG'], ['앤서니 데이비스', 92, 'PF'], ['버틀러', 85, 'SF'], ['렌데보그', 84, 'SG'], ['포지엠스키', 82, 'C']] },
    { abbr: 'HOU', city: '휴스턴', name: '로키츠', conf: 'W', ovr: 83, c1: '#CE1141', c2: '#151515', stars: [['듀란트', 92, 'SF'], ['센군', 91, 'C'], ['아멘 톰슨', 88, 'SG'], ['자바리 스미스', 82, 'PF']] },
    { abbr: 'LAC', city: 'LA', name: '클리퍼스', conf: 'W', ovr: 79, c1: '#C8102E', c2: '#1D428A', stars: [['잉그램', 84, 'SF'], ['갈랜드', 84, 'PG']] },
    { abbr: 'LAL', city: 'LA', name: '레이커스', conf: 'W', ovr: 82, c1: '#552583', c2: '#FDB927', stars: [['돈치치', 97, 'PG'], ['리브스', 89, 'SG'], ['케슬러', 85, 'C']] },
    { abbr: 'MEM', city: '멤피스', name: '그리즐리스', conf: 'W', ovr: 82, c1: '#5D76A9', c2: '#12173F', stars: [['카워드', 86, 'SF'], ['타이 제롬', 86, 'PG'], ['부저', 84, 'PF'], ['캠 스펜서', 83, 'SG']] },
    { abbr: 'MIN', city: '미네소타', name: '팀버울브스', conf: 'W', ovr: 85, c1: '#0C2340', c2: '#78BE20', stars: [['에드워즈', 95, 'SG'], ['라멜로 볼', 86, 'PG'], ['맥대니얼스', 86, 'SF'], ['도순무', 85, 'PF'], ['고베어', 83, 'C']] },
    { abbr: 'NOP', city: '뉴올리언스', name: '펠리컨스', conf: 'W', ovr: 80, c1: '#0C2340', c2: '#C8102E', stars: [['자이언', 88, 'PF'], ['마이클 포터 주니어', 84, 'SF']] },
    { abbr: 'OKC', city: '오클라호마시티', name: '썬더', conf: 'W', ovr: 84, c1: '#007AC1', c2: '#EF3B24', stars: [['길저스-알렉산더', 96, 'PG'], ['홈그렌', 86, 'C'], ['제일런 윌리엄스', 85, 'SF'], ['에이제이 미첼', 83, 'SG'], ['하텐슈타인', 82, 'PF']] },
    { abbr: 'PHX', city: '피닉스', name: '선즈', conf: 'W', ovr: 81, c1: '#1D1160', c2: '#E56020', stars: [['부커', 92, 'SG'], ['딜런 브룩스', 83, 'SF']] },
    { abbr: 'POR', city: '포틀랜드', name: '트레일 블레이저스', conf: 'W', ovr: 83, c1: '#E03A3E', c2: '#111111', stars: [['아브디야', 89, 'PF'], ['릴라드', 87, 'PG'], ['클링언', 85, 'C'], ['모란트', 84, 'SF'], ['할러데이', 82, 'SG']] },
    { abbr: 'SAC', city: '새크라멘토', name: '킹스', conf: 'W', ovr: 80, c1: '#5A2D81', c2: '#63727A', stars: [['애커프', 86, 'PF'], ['사보니스', 84, 'C'], ['라빈', 83, 'SG']] },
    { abbr: 'SAS', city: '샌안토니오', name: '스퍼스', conf: 'W', ovr: 84, c1: '#a9adb3', c2: '#1a1a1a', stars: [['웸반야마', 98, 'C'], ['캐슬', 88, 'PG'], ['딜런 하퍼', 87, 'SG'], ['바셀', 82, 'SF']] },
    { abbr: 'UTA', city: '유타', name: '재즈', conf: 'W', ovr: 82, c1: '#002B5C', c2: '#F9A01B', stars: [['재런 잭슨 주니어', 86, 'PF'], ['키온테 조지', 85, 'SG'], ['마카넨', 83, 'SF']] }
  ];

  const POS_LIST = ['PG', 'SG', 'SF', 'PF', 'C'];
  // v2.1.0 FIX: 로스터/특성의 키 표기는 피트+인치(6'10" = 6.10)였음 → 십진 피트로 정확히 변환 (6 + inch/12)
  const ftin = (ft, inch) => Math.round((ft + (inch || 0) / 12) * 10000) / 10000;

  // Positional attribute offsets (relative to OVR)
  const POS_MOD = {
    PG: { three: 2, mid: 1, layup: 3, dunk: -9, pass: 9, handle: 8, def: -2, reb: -11, block: -13, steal: 3, speed: 5, ft: 3, height: 6.1667 },
    SG: { three: 4, mid: 2, layup: 3, dunk: -2, pass: 1, handle: 4, def: 0, reb: -7, block: -9, steal: 2, speed: 3, ft: 3, height: 6.4167 },
    SF: { three: 1, mid: 1, layup: 2, dunk: 2, pass: 0, handle: -1, def: 2, reb: -2, block: -4, steal: 1, speed: 1, ft: 1, height: 6.6667 },
    PF: { three: -5, mid: -1, layup: 2, dunk: 5, pass: -4, handle: -9, def: 2, reb: 5, block: 3, steal: -2, speed: -3, ft: -1, height: 6.8333 },
    C: { three: -13, mid: -4, layup: 2, dunk: 6, pass: -6, handle: -13, def: 3, reb: 8, block: 7, steal: -3, speed: -6, ft: -3, height: 7 }
  };

  // ── v3.1.0: 실제 선수 성향(3점 슈터형 ↔ 자유투·돌파·골밑형) — 주요 100명 [3점, 자유투] (0~99) ──
  //  출처: 프로필 strengths/weaknesses(3점·자유투·돌파·골밑) + 실제 슈팅 성향. 주요 100명 외 선수는 위치·기본 능력치 + 시드 분산으로 일관 적용.
  const TEND = { '제일런 존슨': [68, 76], '알렉산더-워커': [88, 80], '다이슨 대니얼스': [66, 70], '맥컬럼': [91, 85], '테이텀': [94, 86], '폴 조지': [91, 87], '데릭 화이트': [91, 85], '랜들': [72, 78], '트레이 머피': [88, 82], '크니플': [91, 86], '브랜든 밀러': [90, 87], '코비 화이트': [86, 82], '나즈 리드': [84, 80], '기디': [74, 84], '노먼 파월': [86, 84], '부젤리스': [70, 72], '케일럽 윌슨': [68, 74], '도노반 미첼': [92, 86], '모블리': [66, 72], '재럿 앨런': [56, 74], '하든': [93, 88], '커닝햄': [76, 82], '아사르 톰슨': [60, 66], '듀런': [54, 68], '할리버튼': [92, 86], '시아캄': [72, 78], '주바치': [66, 76], '아데토쿤보': [62, 67], '아데바요': [60, 74], '데이비온 미첼': [82, 85], '히로': [93, 87], '브런슨': [90, 85], '타운스': [90, 84], '아누노비': [92, 82], '프란츠 바그너': [78, 84], '반케로': [76, 84], '베인': [92, 86], '맥시': [92, 88], '제일런 브라운': [76, 79], '르브론': [88, 76], '엠비드': [66, 86], '에지컴': [80, 83], '카와이 레너드': [92, 79], '스카티 반즈': [74, 76], '배럿': [78, 83], '퀴클리': [90, 84], '트레이 영': [95, 92], '디반차': [72, 84], '키숀 조지': [90, 84], '쿠퍼 플래그': [76, 83], '어빙': [91, 90], '요키치': [86, 82], '머레이': [92, 87], '커리': [99, 93], '앤서니 데이비스': [54, 72], '버틀러': [74, 82], '렌데보그': [74, 72], '포지엠스키': [90, 85], '듀란트': [95, 89], '센군': [62, 70], '아멘 톰슨': [62, 64], '자바리 스미스': [85, 80], '잉그램': [84, 83], '갈랜드': [90, 87], '돈치치': [92, 78], '리브스': [90, 83], '케슬러': [50, 72], '카워드': [90, 78], '타이 제롬': [92, 80], '부저': [66, 74], '캠 스펜서': [90, 82], '에드워즈': [93, 84], '라멜로 볼': [89, 85], '맥대니얼스': [87, 78], '도순무': [64, 68], '고베어': [46, 62], '자이언': [56, 68], '마이클 포터 주니어': [92, 82], '길저스-알렉산더': [88, 89], '홈그렌': [88, 75], '제일런 윌리엄스': [66, 78], '에이제이 미첼': [72, 78], '하텐슈타인': [56, 74], '부커': [94, 89], '딜런 브룩스': [88, 84], '아브디야': [80, 82], '릴라드': [98, 94], '클링언': [50, 65], '모란트': [72, 83], '할러데이': [88, 79], '애커프': [88, 82], '사보니스': [68, 76], '라빈': [92, 85], '웸반야마': [86, 82], '캐슬': [68, 76], '딜런 하퍼': [72, 82], '바셀': [86, 80], '재런 잭슨 주니어': [85, 75], '키온테 조지': [92, 86], '마카넨': [92, 88] };
  function hashName(s) { let h = 2166136261; s = String(s || ''); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

  // Signature traits by name fragment: overrides / boosts so stars feel like themselves.
  const TRAITS = {
    '커리': { three: 99, handle: 97, speed: 90, mid: 95, pass: 88 },
    '웸반야마': { block: 99, reb: 93, mid: 88, three: 86, layup: 92, def: 96, height: 7.3333 },
    '돈치치': { pass: 98, handle: 96, three: 92, mid: 95, speed: 86, reb: 84 },
    '아데토쿤보': { dunk: 99, layup: 96, speed: 91, def: 93, block: 90, reb: 92, handle: 82 },
    '요키치': { pass: 99, reb: 96, mid: 92, three: 86, layup: 94, height: 6.9167 },
    '테이텀': { three: 94, mid: 94, dunk: 88, handle: 88, height: 6.6667 },
    '르브론': { pass: 94, dunk: 94, speed: 88, three: 88, height: 6.75 },
    '듀란트': { three: 95, mid: 97, height: 6.9167, speed: 84 },
    '길저스-알렉산더': { mid: 98, three: 88, steal: 95, def: 93, handle: 94, ft: 94 },
    '하든': { pass: 97, three: 93, handle: 92, ft: 92 },
    '할리버튼': { pass: 97, three: 92, handle: 91 },
    '에드워즈': { dunk: 98, three: 93, speed: 93, mid: 90 },
    '부커': { mid: 98, three: 94, handle: 90 },
    '어빙': { handle: 99, layup: 99, three: 91, mid: 95 },
    '트레이 영': { pass: 97, three: 95, ft: 94 },
    '모란트': { dunk: 98, speed: 97, layup: 94, handle: 90 },
    '자이언': { dunk: 99, speed: 92, layup: 95, reb: 90 },
    '브런슨': { handle: 94, mid: 95, three: 90, layup: 93 },
    '타운스': { three: 90, reb: 94, mid: 92 },
    '엠비드': { mid: 93, dunk: 95, block: 93, reb: 94, def: 93 },
    '맥시': { speed: 96, handle: 94, three: 92, layup: 94 },
    '커닝햄': { pass: 95, handle: 95, mid: 94, speed: 92 },
    '머레이': { three: 92, mid: 93, pass: 90 },
    '릴라드': { three: 98, ft: 95, pass: 88 },
    '히로': { three: 93, mid: 92, handle: 88 },
    '센군': { pass: 94, reb: 95, layup: 94, dunk: 92, height: 6.9167 },
    '홈그렌': { block: 96, three: 88, height: 7.0833 },
    '고베어': { block: 97, reb: 95, height: 7.0833 },
    '클링언': { block: 94, reb: 94, height: 7.1667 },
    '아누노비': { three: 92, def: 94, steal: 90, height: 6.5833 },
    '폴 조지': { three: 91, def: 88, steal: 88 },
    '카와이 레너드': { mid: 97, three: 92, def: 95, steal: 94 },
    '스카티 반즈': { dunk: 93, pass: 90, def: 90 },
    '버틀러': { mid: 92, def: 92, steal: 90 },
    '앤서니 데이비스': { reb: 96, block: 96, mid: 90, dunk: 94, height: 6.8333 },
    '아데바요': { def: 95, block: 90, reb: 90 },
    '모블리': { block: 97, def: 95, reb: 90, height: 7 },
    '재럿 앨런': { reb: 92, block: 90, dunk: 93, height: 6.9167 },
    '포지엠스키': { three: 90, pass: 86 },
    '아브디야': { three: 90, pass: 88, reb: 88 },
    '마카넨': { three: 92, mid: 90, height: 7 },
    '베인': { three: 92, mid: 90 },
    '프란츠 바그너': { three: 88, mid: 90, dunk: 90 },
    '반케로': { pass: 92, handle: 90 },
    '쿠퍼 플래그': { three: 90, mid: 92, def: 90 },
    '캐슬': { def: 94, pass: 90, dunk: 90 },
    '딜런 하퍼': { three: 90, handle: 90 },
    '바셀': { def: 92, three: 86 },
    '아사르 톰슨': { def: 92, three: 88 },
    '듀런': { block: 93, reb: 93, dunk: 94, height: 6.9167 },
    '제일런 존슨': { dunk: 95, def: 90 },
    '알렉산더-워커': { three: 90, def: 90 },
    '다이슨 대니얼스': { steal: 95, def: 93, pass: 90 },
    '맥컬럼': { mid: 93, three: 91 },
    '랜들': { reb: 92, dunk: 93 },
    '크니플': { three: 91, mid: 90 },
    '브랜든 밀러': { three: 90, mid: 90 },
    '코비 화이트': { three: 91, handle: 88 },
    '나즈 리드': { reb: 92, block: 90 },
    '기디': { pass: 95, reb: 88 },
    '노먼 파월': { three: 90, mid: 90 },
    '부젤리스': { three: 88, mid: 90 },
    '케일럽 윌슨': { def: 90, three: 88 },
    '도노반 미첼': { three: 92, dunk: 94, speed: 93 },
    '시아캄': { mid: 92, def: 90, reb: 90 },
    '주바치': { reb: 94, dunk: 93, height: 7 },
    '데이비온 미첼': { speed: 95, def: 92, steal: 93 },
    '디반차': { def: 90, three: 88 },
    '키숀 조지': { three: 90, def: 88 },
    '배럿': { three: 90, dunk: 90 },
    '퀴클리': { three: 90, speed: 92 },
    '갈랜드': { three: 90, handle: 90 },
    '잉그램': { mid: 93, three: 88, height: 6.6667 },
    '리브스': { mid: 92, three: 90, pass: 88 },
    '케슬러': { block: 92, reb: 92, height: 7 },
    '카워드': { three: 90, def: 90 },
    '타이 제롬': { mid: 92, pass: 88 },
    '부저': { reb: 91, dunk: 92 },
    '캠 스펜서': { three: 90, def: 90 },
    '라멜로 볼': { pass: 95, handle: 92, three: 89 },
    '맥대니얼스': { def: 92, block: 90, three: 87 },
    '도순무': { def: 92, steal: 91 },
    '마이클 포터 주니어': { three: 92, reb: 90 },
    '제일런 윌리엄스': { def: 92, mid: 90 },
    '에이제이 미첼': { def: 90, three: 89 },
    '하텐슈타인': { reb: 93, block: 92, height: 7 },
    '딜런 브룩스': { def: 92, three: 88 },
    '할러데이': { def: 93, steal: 92, three: 88 },
    '애커프': { three: 88, dunk: 92, def: 90 },
    '사보니스': { reb: 96, pass: 90, height: 6.9167 },
    '라빈': { three: 92, dunk: 93 },
    '재런 잭슨 주니어': { block: 96, def: 92, height: 6.8333 },
    '키온테 조지': { three: 92, mid: 90 },
    '데릭 화이트': { three: 91, def: 90, steal: 90 }
  };

  // ── 11 superstar profiles (보준님 제공 2026-12-31 프로필 · 키/몸무게/윙스팬/스타일/장단점/성격/외형) ──
  // app: 3D 모델링용 외형(appearance) 파라미터, fx: 시그니처 이펙트 색/문구
  const PROFILES = [
    {
      id: 'wembanyama', match: '웸반야마', team: 'SAS', teamName: '샌안토니오 스퍼스', pos: 'C/PF', ovr: 98,
      h: 224, w: 106, ws: 244,
      style: '골밑을 지키면서 외곽슛도 던지는 센터',
      strengths: ['블록', '긴 팔', '키에 비해 좋은 드리블'], weaknesses: ['마른 체형이라 힘센 센터와의 몸싸움'],
      personality: '차분하고 탐구적, 승부욕이 강함',
      app: { skin: '#956546', hair: '#14100d', hairStyle: 'curlsFade', beard: 'chin', accessory: '' },
      face: 'assets/faces/wembanyama.webp', portrait: 'assets/portraits/wembanyama.jpg', faceShape: '갸름하고 긴 얼굴', hairDesc: '짧은 곱슬머리', beardDesc: '옅은 턱수염(고티)',
      fx: { color: '#8be9ff', label: 'ALIEN' }
    },
    {
      id: 'doncic', match: '돈치치', team: 'LAL', teamName: 'LA 레이커스', pos: 'PG/SG', ovr: 97,
      h: 203, w: 104, ws: 206,
      style: '느린 템포로 수비를 흔드는 공격 사령관',
      strengths: ['스텝백 3점', '패스', '픽앤롤'], weaknesses: ['수비와 스피드', '잦은 판정 항의'],
      personality: '장난기 많고 감정 표현이 솔직함',
      app: { skin: '#d9a889', hair: '#5f4126', hairStyle: 'short', beard: 'chin', accessory: '' },
      face: 'assets/faces/doncic.webp', portrait: 'assets/portraits/doncic.jpg', faceShape: '둥근 편인 얼굴', hairDesc: '짧은 갈색 머리', beardDesc: '짧은 턱수염',
      fx: { color: '#f2c94c', label: 'LUKA MAGIC' }
    },
    {
      id: 'giannis', match: '아데토쿤보', team: 'MIA', teamName: '마이애미 히트', pos: 'PF/C', ovr: 97,
      h: 211, w: 113, ws: 221,
      style: '긴 보폭으로 골대까지 밀고 가는 돌파형',
      strengths: ['덩크', '속공', '힘', '여러 포지션 수비'], weaknesses: ['3점슛과 자유투'],
      personality: '성실하고 유머가 많음',
      app: { skin: '#6a4530', hair: '#120e0b', hairStyle: 'fade', beard: 'full', accessory: '', shoulderAdj: 0.14 },
      face: 'assets/faces/giannis.webp', portrait: 'assets/portraits/giannis.jpg', faceShape: '긴 얼굴, 뚜렷한 턱선', hairDesc: '짧은 검은 곱슬머리', beardDesc: '짧은 콧수염과 턱수염',
      fx: { color: '#ff4b3e', label: 'GREEK FREAK' }
    },
    {
      id: 'curry', match: '커리', team: 'GSW', teamName: '골든스테이트 워리어스', pos: 'PG/SG', ovr: 96,
      h: 188, w: 92, ws: 193,
      style: '공 없이도 계속 움직이는 3점 슈터',
      strengths: ['역대 최고로 꼽히는 3점', '빠른 슛', '드리블'], weaknesses: ['작은 체격', '큰 선수 상대 수비'],
      personality: '밝고 겸손, 코트에선 자신감이 넘침',
      app: { skin: '#b98a62', hair: '#1a120c', hairStyle: 'fade', beard: 'chin', accessory: '' },
      face: 'assets/faces/curry.webp', portrait: 'assets/portraits/curry.jpg', faceShape: '갸름한 얼굴, 밝은 눈동자', hairDesc: '짧은 페이드 머리', beardDesc: '옅은 턱수염',
      fx: { color: '#ffd166', label: 'SPLASH' }
    },
    {
      id: 'sga', match: '길저스-알렉산더', team: 'OKC', teamName: '오클라호마시티 썬더', pos: 'PG/SG', ovr: 96,
      h: 198, w: 88, ws: 213,
      style: '속도 변화로 파고들어 중거리슛을 쏘는 득점형 가드',
      strengths: ['돌파', '중거리슛', '자유투 얻기', '스틸'], weaknesses: ['3점이 주무기는 아니고 체중이 가벼움'],
      personality: '침착하고 조용함, 패션 감각으로 유명',
      app: { skin: '#7f5438', hair: '#0f0c0a', hairStyle: 'braids', beard: 'chin', accessory: '' },
      face: 'assets/faces/sga.webp', portrait: 'assets/portraits/sga.jpg', faceShape: '갸름한 얼굴, 도드라진 광대', hairDesc: '길게 땋은 콘로우/브레이드 머리', beardDesc: '얇은 콧수염과 턱수염',
      fx: { color: '#4ea1ff', label: 'COOL HAND' }
    },
    {
      id: 'jokic', match: '요키치', team: 'DEN', teamName: '덴버 너기츠', pos: 'C', ovr: 95,
      h: 211, w: 128, ws: 221,
      style: '센터 자리에서 경기를 조율하는 패서',
      strengths: ['패스', '포스트 기술', '리바운드', '농구 지능'], weaknesses: ['점프력과 스피드', '골밑 블록'],
      personality: '무덤덤하고 소탈함, 경마를 좋아함',
      app: { skin: '#e3b795', hair: '#5a3a1e', hairStyle: 'short', beard: 'full', accessory: '' },
      face: 'assets/faces/jokic.webp', portrait: 'assets/portraits/jokic.jpg', faceShape: '넓고 둥근 얼굴', hairDesc: '짧은 갈색 버즈컷', beardDesc: '짧게 기른 수염',
      fx: { color: '#d9b36c', label: 'JOKER' }
    },
    {
      id: 'edwards', match: '에드워즈', team: 'MIN', teamName: '미네소타 팀버울브스', pos: 'SG/SF', ovr: 95,
      h: 193, w: 101, ws: 206,
      style: '폭발적인 돌파와 3점을 섞는 득점원',
      strengths: ['운동 능력', '덩크', '1대1 득점과 수비'], weaknesses: ['경기 운영과 슛 선택의 기복'],
      personality: '자신감 넘치고 입담이 좋음',
      app: { skin: '#5d3c28', hair: '#14100c', hairStyle: 'afro', beard: 'chin', accessory: '', shoulderAdj: 0.08 },
      face: 'assets/faces/edwards.webp', portrait: 'assets/portraits/edwards.jpg', faceShape: '각진 얼굴', hairDesc: '풍성한 곱슬 아프로', beardDesc: '옅은 콧수염과 턱수염',
      fx: { color: '#ff6b3d', label: 'ANT-MAN' }
    },
    {
      id: 'tatum', match: '테이텀', team: 'BOS', teamName: '보스턴 셀틱스', pos: 'PF/SF', ovr: 95,
      h: 203, w: 103, ws: 211,
      style: '내외곽을 모두 공략하는 만능 포워드',
      strengths: ['3점', '리바운드', '수비', '꾸준함'], weaknesses: ['어려운 점프슛에 의존할 때가 있음'],
      personality: '차분하고 가정적인 이미지',
      app: { skin: '#8f6244', hair: '#100c09', hairStyle: 'curlsFade', beard: 'full', accessory: '' },
      face: 'assets/faces/tatum.webp', portrait: 'assets/portraits/tatum.jpg', faceShape: '타원형 얼굴', hairDesc: '짧은 곱슬 페이드 머리', beardDesc: '정돈된 짙은 턱수염',
      fx: { color: '#3ecf7a', label: 'DEUCE' }
    },
    {
      id: 'cunningham', match: '커닝햄', team: 'DET', teamName: '디트로이트 피스턴스', pos: 'PG/SG', ovr: 95,
      h: 198, w: 99, ws: 213,
      style: '큰 체격으로 경기를 이끄는 장신 가드',
      strengths: ['패스', '중거리슛', '픽앤롤'], weaknesses: ['턴오버', '3점 기복'],
      personality: '침착한 리더형',
      app: { skin: '#9c6e4d', hair: '#120e0b', hairStyle: 'afro', beard: 'chin', accessory: '' },
      face: 'assets/faces/cunningham.webp', portrait: 'assets/portraits/cunningham.jpg', faceShape: '타원형 얼굴', hairDesc: '풍성한 곱슬 아프로', beardDesc: '짧은 턱수염',
      fx: { color: '#ff5a6e', label: 'MOTOR CADE' }
    },
    {
      id: 'durant', match: '듀란트', team: 'HOU', teamName: '휴스턴 로키츠', pos: 'SF/SG', ovr: 92,
      h: 211, w: 105, ws: 226,
      style: '수비 위로 쏘는 점프슛 득점 기계',
      strengths: ['막기 힘든 타점', '중거리슛과 3점'], weaknesses: ['힘센 수비와의 몸싸움', '나이에 따른 체력'],
      personality: '농구에 몰두하며 직설적임',
      app: { skin: '#70482b', hair: '#100c09', hairStyle: 'short', beard: 'chin', accessory: '' },
      face: 'assets/faces/durant.webp', portrait: 'assets/portraits/durant.jpg', faceShape: '갸름하고 긴 얼굴', hairDesc: '짧은 머리', beardDesc: '콧수염과 턱수염',
      fx: { color: '#9b6bff', label: 'SLIM REAPER' }
    },
    {
      id: 'lebron', match: '르브론', team: 'PHI', teamName: '필라델피아 76ers', pos: 'PF/PG', ovr: 90,
      h: 206, w: 113, ws: 213,
      style: '돌파와 패스로 공격을 이끄는 포인트 포워드',
      strengths: ['농구 지능', '패스', '속공 마무리'], weaknesses: ['나이에 따른 체력과 수비 활동량'],
      personality: '말로 팀을 이끄는 리더, 자기 관리가 철저함',
      app: { skin: '#7c4e31', hair: '#120e0b', hairStyle: 'fade', beard: 'full', accessory: 'headband', headbandOpt: true, shoulderAdj: 0.12 },
      face: 'assets/faces/lebron.webp', portrait: 'assets/portraits/lebron.jpg', faceShape: '넓은 이마, 각진 턱', hairDesc: '아주 짧은 머리', beardDesc: '풍성한 턱수염',
      fx: { color: '#f5b041', label: 'KING' }
    }
  ];
  // ── v2.2.0: profiles.js adds all 100 registered stars (body, number, real position, 3D look). The 11 original
  //    profiles keep their text; everything else comes from the new list. ──
  const EXT = global.NBA2K_PROFILES || null;
  const LEGACY = {}; PROFILES.forEach(p => { LEGACY[p.match] = 1; });
  if (EXT) EXT.LIST.forEach(e => {
    const old = PROFILES.find(p => p.match === e.match); const tm = TEAM_DEFS.find(t => t.abbr === e.team); const star = tm && tm.stars.find(s => s[0] === e.match);
    if (old) { ['en', 'num', 'look', 'back', 'faceShape', 'hairDesc', 'beardDesc'].forEach(k => { old[k] = e[k]; }); old.posReal = e.pos; old.wsApprox = false; }
    else PROFILES.push(Object.assign({}, e, { posReal: e.pos, teamName: tm ? tm.city + ' ' + tm.name : e.team, ovr: star ? star[1] : 80, fx: { color: tm ? tm.c2 : '#ffd166', label: e.back } }));
  });
  const PROF_BY = {}; PROFILES.forEach(p => { PROF_BY[p.match] = p; }); const PROF_KEYS = Object.keys(PROF_BY).sort((a, b) => b.length - a.length);
  function profileFor(name) {
    if (!name) return null;
    const s = String(name); if (PROF_BY[s]) return PROF_BY[s];
    for (const k of PROF_KEYS) if (s.indexOf(k) >= 0) return PROF_BY[k];
    return null;
  }

  // ── Player packs (revived MyTEAM pack opening) ──
  const PACKS = [
    { key: 'bronze', name: '브론즈 팩', cost: 1000, color: '#c98b4a', glow: 'rgba(201,139,74,.55)', desc: '에메랄드 ~ 루비', odds: { emerald: 70, sapphire: 26, ruby: 4 }, dupVc: 200 },
    { key: 'silver', name: '실버 팩', cost: 2500, color: '#c7d2e2', glow: 'rgba(199,210,226,.55)', desc: '사파이어 ~ 자수정', odds: { sapphire: 55, ruby: 33, amethyst: 12 }, dupVc: 400 },
    { key: 'gold', name: '골드 팩', cost: 6000, color: '#ffc84a', glow: 'rgba(255,200,74,.6)', desc: '루비 ~ 갤럭시 오팔', odds: { ruby: 35, amethyst: 35, diamond: 24, opal: 6 }, dupVc: 800 },
    { key: 'superstar', name: '슈퍼스타 팩', cost: 15000, color: '#ff7ad9', glow: 'rgba(255,122,217,.6)', desc: '자수정 ~ 갤럭시 오팔 (오팔 35%)', odds: { amethyst: 22, diamond: 43, opal: 35 }, dupVc: 1500 }
  ];
  function packByKey(k) { return PACKS.find(p => p.key === k) || PACKS[0]; }
  function drawPackCard(packKey, rng) {
    rng = rng || Math.random;
    const pack = packByKey(packKey);
    const keys = Object.keys(pack.odds); let tot = 0; keys.forEach(k => tot += pack.odds[k]);
    let r = rng() * tot, rk = keys[0];
    for (const k of keys) { r -= pack.odds[k]; if (r <= 0) { rk = k; break; } }
    let pool = PLAYERS.filter(p => rarityOf(p.ovr).key === rk);
    if (!pool.length) {
      // nearest rarity tier fallback
      const order = RARITIES.map(x => x.key); let idx = order.indexOf(rk);
      for (let d = 1; d < order.length && !pool.length; d++) {
        pool = PLAYERS.filter(p => rarityOf(p.ovr).key === order[Math.min(order.length - 1, idx + d)]);
        if (!pool.length) pool = PLAYERS.filter(p => rarityOf(p.ovr).key === order[Math.max(0, idx - d)]);
      }
    }
    // stars are weighted more heavily inside a tier — far more so in pricier packs
    const sw = packKey === 'superstar' ? 14 : packKey === 'gold' ? 6 : packKey === 'silver' ? 3 : 1.5;
    let wsum = 0; const ws = pool.map(p => (p.star ? sw : 1)); ws.forEach(x => wsum += x);
    let rr = rng() * wsum, pick = pool[0];
    for (let i = 0; i < pool.length; i++) { rr -= ws[i]; if (rr <= 0) { pick = pool[i]; break; } }
    return { rarity: rarityOf(pick.ovr), player: pick };
  }

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const FIRST = ['제이든', '마커스', '타일러', '데빈', '카메론', '이사이아', '조던', '코너', '브라이스', '트레이스', '노아', '리암', '에반', '카일', '데이먼', '저스틴', '오마리', '잭슨', '테런스', '드와이트', '앤서니', '마일스', '로건', '테오', '라일리', '케빈', '안드레', '데스몬드', '도리안', '크리스천', '아마리', '자렌'];
  const LAST = ['카터', '브룩스', '헤이스', '콜먼', '월리스', '반스', '그레이엄', '체임버스', '리드', '워커', '스콧', '그린', '터너', '벨', '포스터', '레이놀즈', '오스틴', '웨스트', '파커', '홀', '킹', '라이트', '보이드', '돈', '하딩', '스톤', '모스', '네빌', '프라이스', '록하트'];

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

  function makeAttrs(ovr, pos, seed, name) {
    const rng = mulberry32(seed);
    const m = POS_MOD[pos] || POS_MOD.SF;
    const jitter = () => (rng() - 0.5) * 7;
    const a = {};
    ['three', 'mid', 'layup', 'dunk', 'pass', 'handle', 'def', 'reb', 'block', 'steal', 'speed', 'ft'].forEach(k => {
      const mod = m[k];
      // stronger spread on weaknesses so a 97 guard still has guard-sized rebounding/blocking
      const v = ovr + (mod >= 0 ? mod * 0.9 : mod * 1.9) + jitter();
      a[k] = Math.round(clamp(v, 30, 99));
    });
    a.height = m.height;
    const trait = name ? TRAITS[name] : null;
    if (trait) {
      for (const k in trait) {
        if (k === 'height') a.height = trait.height;
        else a[k] = trait[k];
      }
    }
    // v3.1.0: 실제 선수 성향(3점·자유투) — 주요 100명은 TEND 값, 그 외 선수는 위치 기본값 + 시드 분산
    if (name) {
      const tend = TEND[name];
      if (tend) {
        a.three = Math.round(clamp(tend[0] + (rng() - 0.5) * 3, 30, 99));
        a.ft = Math.round(clamp(tend[1] + (rng() - 0.5) * 3, 30, 99));
      } else {
        const h = hashName(name);
        a.ft = clamp(a.ft + ((h % 17) - 8), 35, 99);
        if (((h >> 4) % 5) === 0) a.three = clamp(a.three + 6, 30, 99);
        if (((h >> 7) % 6) === 0) a.three = clamp(a.three - 6, 30, 99);
      }
    }
    const prof = name ? profileFor(name) : null;
    if (prof) a.height = Math.round((prof.h / 30.48) * 100) / 100;
    if (prof && LEGACY[prof.match]) {
      // 프로필 스타일 보정: 장점은 소폭 상승, 단점은 소폭 하락 (능력치 느낌 살리기)
      const boost = { '블록': 'block', '3점': 'three', '패스': 'pass', '드리블': 'handle', '덩크': 'dunk', '속공': 'speed', '스틸': 'steal', '리바운드': 'reb', '중거리슛': 'mid', '자유투': 'ft', '수비': 'def', '포스트 기술': 'layup' };
      const low = { '3점슛과 자유투': ['three', 'ft'], '수비와 스피드': ['def', 'speed'], '작은 체격': ['reb', 'block'], '점프력과 스피드': ['speed', 'dunk'], '골밑 블록': ['block'], '마른 체형이라 힘센 센터와의 몸싸움': ['reb'], '체중이 가벼움': ['reb'], '3점이 주무기는 아니고 체중이 가벼움': ['three'] };
      prof.strengths.forEach(s => { const k = boost[s]; if (k) a[k] = clamp(a[k] + 2, 30, 99); });
      prof.weaknesses.forEach(s => { const ks = low[s]; if (ks) ks.forEach(k => { a[k] = clamp(a[k] - 3, 30, 99); }); else { const k = boost[s]; if (k) a[k] = clamp(a[k] - 2, 30, 99); } });
    }
    return a;
  }

  function ovrFromAttrs(a) {
    return Math.round((a.three * 0.14 + a.mid * 0.08 + a.layup * 0.1 + a.dunk * 0.08 + a.pass * 0.1 + a.handle * 0.09 + a.def * 0.12 + a.reb * 0.09 + a.block * 0.06 + a.steal * 0.06 + a.speed * 0.08));
  }

  // Build all players: 10 per team = 5 positional starters (best star at each position, filler when missing) + 5 bench (leftover stars + generated).
  const TEAMS = [];
  const PLAYERS = [];
  TEAM_DEFS.forEach((def, ti) => {
    const stars = def.stars.map(([name, ovr, pos], si) => ({
      team: def.abbr, name, ovr, pos, star: true, prof: profileFor(name),
      attrs: makeAttrs(ovr, pos, 1000 + ti * 97 + si * 13, name)
    }));
    const used = new Set();
    const pool = (ti * 7 + 3) % 32;
    let fi = 0;
    const genName = () => {
      const f = FIRST[(pool + fi * 3) % FIRST.length];
      const l = LAST[(pool * 2 + fi * 5 + ti) % LAST.length];
      fi++;
      return f + ' ' + l;
    };
    const genPlayer = (pos, ovr, seed) => ({ team: def.abbr, name: genName(), ovr: clamp(Math.round(ovr), 56, 88), pos, star: false, attrs: makeAttrs(clamp(Math.round(ovr), 56, 88), pos, seed) });
    const starters = [];
    POS_LIST.forEach((pos, pi) => {
      const cands = stars.filter(s => s.pos === pos && !used.has(s));
      if (cands.length) { cands.sort((a, b) => b.ovr - a.ovr); used.add(cands[0]); starters.push(cands[0]); }
      else {
        const ovr = clamp(def.ovr - 5 - Math.round(mulberry32(ti * 31 + pi * 7 + 5)() * 3), 62, 88);
        starters.push(genPlayer(pos, ovr, 5000 + ti * 71 + pi * 17));
      }
    });
    const bench = stars.filter(s => !used.has(s)).sort((a, b) => b.ovr - a.ovr);
    let bi = 0;
    while (bench.length < 5) {
      const ovr = def.ovr - 9 - bi - Math.floor(mulberry32(ti * 53 + bi)() * 4);
      bench.push(genPlayer(POS_LIST[bi % 5], ovr, 9000 + ti * 61 + bi * 23));
      bi++;
    }
    const roster = starters.concat(bench.slice(0, 5)).map((p, i) => Object.assign({ id: def.abbr + '-' + i }, p));
    // v2.2.0: ids stay exactly as before (saved line-ups, cards), but every star now plays his real position and wears his real number
    if (EXT) {
      const nums = {}; roster.forEach(p => { if (p.prof && p.prof.num !== undefined) { p.number = p.prof.num; nums[p.number] = 1; if (p.prof.posReal) p.pos = p.prof.posReal; } });
      roster.forEach((p, i) => { if (p.number !== undefined) return; const r = mulberry32(ti * 131 + i * 17 + 3); let n; do { n = Math.floor(r() * 55) + 1; } while (nums[n]); nums[n] = 1; p.number = n; });
      const five = []; const left = roster.slice(); POS_LIST.forEach(pos => { const c = left.filter(p => p.star && p.pos === pos).sort((a, b) => b.ovr - a.ovr)[0]; if (c) { five.push([pos, c]); left.splice(left.indexOf(c), 1); } });
      POS_LIST.forEach((pos, pi) => { if (five.some(f => f[0] === pos)) return; let c = left.filter(p => !p.star && p.pos === pos).sort((a, b) => b.ovr - a.ovr)[0]; if (!c) { c = left.filter(p => !p.star).sort((a, b) => b.ovr - a.ovr)[0]; if (c) { c.pos = pos; c.attrs = makeAttrs(c.ovr, pos, 7000 + ti * 71 + pi * 17); } } if (c) { five.push([pos, c]); left.splice(left.indexOf(c), 1); } });
      five.sort((a, b) => POS_LIST.indexOf(a[0]) - POS_LIST.indexOf(b[0])); left.sort((a, b) => b.ovr - a.ovr); roster.length = 0; five.forEach(f => roster.push(f[1])); left.forEach(p => roster.push(p));
      roster.forEach(p => { if (!p.star) { const q = mulberry32(parseInt(p.id.split('-')[1], 10) * 97 + ti * 7 + 1); p.attrs.height = Math.round((POS_MOD[p.pos].height + (q() - 0.5) * 0.28) * 100) / 100; } });
    }
    const team = {
      abbr: def.abbr, city: def.city, name: def.name, conf: def.conf, ovr: def.ovr,
      c1: def.c1, c2: def.c2, roster,
      starters: roster.slice(0, 5), bench: roster.slice(5, 10)
    };
    TEAMS.push(team);
    roster.forEach(p => PLAYERS.push(p));
  });

  const TEAM_BY_ABBR = {};
  TEAMS.forEach(t => TEAM_BY_ABBR[t.abbr] = t);

  // Rarity tiers for MyTEAM
  const RARITIES = [
    { key: 'emerald', name: '에메랄드', min: 0, max: 82, color: '#2ea36b' },
    { key: 'sapphire', name: '사파이어', min: 83, max: 85, color: '#2a7de1' },
    { key: 'ruby', name: '루비', min: 86, max: 88, color: '#d6304a' },
    { key: 'amethyst', name: '자수정', min: 89, max: 91, color: '#9b4de0' },
    { key: 'diamond', name: '다이아몬드', min: 92, max: 94, color: '#27b6d6' },
    { key: 'opal', name: '갤럭시 오팔', min: 95, max: 99, color: '#ff7ad9' }
  ];
  function rarityOf(ovr) {
    for (let i = RARITIES.length - 1; i >= 0; i--) if (ovr >= RARITIES[i].min) return RARITIES[i];
    return RARITIES[0];
  }

  // Courts / presets
  const COURTS = [
    { key: 'today', name: 'NBA Today', desc: '표준 아레나 하드우드', floor: '#c89660', floor2: '#b98550', line: '#f4efe6', keyCol: '#b06a3a', apron: '#0f141d', accent: '#e8e2d6' },
    { key: 'eras_1984', name: 'Eras · 1984', desc: '빈티지 파켓 우드 · 따뜻한 세피아 필터', floor: '#c99a5e', floor2: '#b58445', line: '#fff4dc', keyCol: '#9c5a2c', apron: '#1f3a2c', accent: '#f4d58d', era: '1984' },
    { key: 'eras_1991', name: 'Eras · 1991', desc: '90년대 초반 · 클래식 레드/네이비', floor: '#d0a267', floor2: '#bc8c50', line: '#fff8ec', keyCol: '#8f2f3a', apron: '#1b2a4a', accent: '#f0e2c0', era: '1991' },
    { key: 'eras_2003', name: 'Eras · 2003', desc: '2000년대 초 · 하이글로스 우드', floor: '#d4a56c', floor2: '#c08f56', line: '#ffffff', keyCol: '#2b4b7a', apron: '#101826', accent: '#bcd3f0', era: '2003' },
    { key: 'eras_2010', name: 'Eras · 2010', desc: '2010년대 · 모던 하드우드', floor: '#d2a46a', floor2: '#bf9156', line: '#ffffff', keyCol: '#8a2a3c', apron: '#0b1220', accent: '#e8eef7', era: '2010' },
    { key: 'eras_2015', name: 'Eras · 2015', desc: '2015년대 · 클리어코트', floor: '#d6ab72', floor2: '#c69a5e', line: '#ffffff', keyCol: '#243f6a', apron: '#0e1522', accent: '#dfe8f5', era: '2015' },
    { key: 'rucker', name: 'Rucker Park', desc: '야외 아스팔트 스트리트 코트', floor: '#6a665f', floor2: '#59554e', line: '#f1ead8', keyCol: '#4a4038', apron: '#171a20', accent: '#f2c14e', street: true }
  ];

  const DIFFICULTIES = [
    { key: 'rookie', name: '루키', aiShot: -0.09, aiReact: 0.72, aiSpeed: -0.05 },
    { key: 'pro', name: '프로', aiShot: 0.0, aiReact: 1.0, aiSpeed: 0.0 },
    { key: 'allstar', name: '올스타', aiShot: 0.05, aiReact: 1.2, aiSpeed: 0.03 },
    { key: 'hof', name: '명예의 전당', aiShot: 0.1, aiReact: 1.45, aiSpeed: 0.06 }
  ];

  // ───────────────────────── Guide content ─────────────────────────
  const GUIDE = {
    intro: {
      title: '추천 입문 순서',
      steps: [
        ['1', 'Play Now (빠른 대전)', '좋아하는 팀으로 1분 쿼터부터 시작해 리듬 슈팅 미터와 기본 조작에 익숙해지세요. 난이도는 루키 → 프로 순서로.'],
        ['2', 'MyCAREER (내 선수 육성)', '내 선수를 만들어 VC로 8개 능력치를 골고루 올리며 2K의 성장 재미를 느껴 보세요. 포지션에 맞는 아키타입을 고르는 게 핵심입니다.'],
        ['3', 'Casual Corner (가볍게 한 판)', 'MyTEAM 팩으로 카드를 모으고 5인 라인업으로 짧게 경기해 보세요. 컬렉션과 덱 편성 감각을 익히기 좋습니다.'],
        ['4', '온라인 · MyNBA', '조작과 규칙이 몸에 익으면 온라인 대전과 MyNBA 구단 운영으로 넘어가세요. MyNBA는 시즌·트레이드·드래프트·플레이오프까지 단장 체험을 제공합니다.']
      ]
    },
    buttons: {
      title: '버튼 대응표 (PS5 ↔ Xbox ↔ PC ↔ 모바일)',
      cols: ['동작', 'PS5', 'Xbox', 'PC 키보드', '모바일 터치'],
      rows: [
        ['이동', '왼쪽 스틱', '왼쪽 스틱', 'WASD / 방향키', '왼쪽 조이스틱 (조금=걷기 · 많이=달리기)'],
        ['달리기(스프린트)', 'R2', 'RT', 'Shift', '조이스틱 많이 당기기 (스태미너 소모)'],
        ['슛 · 레이업 · 덩크', '□ (길게 누르고 떼기)', 'X (길게 누르고 떼기)', 'Space', '위 버튼(길게)'],
        ['패스', '×', 'A', 'K / X', '왼쪽 버튼 (조이스틱 방향의 아군)'],
        ['바운드 패스 · 앨리웁', '○', 'B', 'L / O', '로브 버튼'],
        ['지정 패스', 'R1 + × / 아이콘', 'RB + A', '1~5', '아이콘 패스'],
        ['픽앤롤 · 픽앤팝 부르기', 'L1', 'LB', 'Q (3점 70+ 빅맨은 팝 자동 · 다시 눌러 롤↔팝)', '왼쪽 위 버튼(픽)'],
        ['포스트업 · 등지기', 'L2', 'LT', 'E', '포스트 버튼'],
        ['매치업 밀착 수비', 'L2 (누르기)', 'LT (누르기)', 'F (누르기)', '가운데 수비 버튼 누르고 있기 — 공 핸들러의 매치업 수비수가 밀착 (누른 채 왼쪽=스틸 · 왼쪽 위=더블팀 · 위=블록 스와이프)'],
        ['수비 선수 교체', '× (수비 시)', 'A (수비 시)', 'K / X', '교체 버튼'],
        ['블록 · 리바운드 점프', '△', 'Y', 'Space / I', '위 버튼 (수비 시)'],
        ['스틸', '□', 'X', 'J', '왼쪽 버튼 (수비 시)'],
        ['더블팀 (트랩)', 'R1 + □', 'RB + X', 'G (누르는 동안 유지)', '왼쪽 위 버튼(더블) 누르는 동안 유지 · 가운데 수비에서 왼쪽 위 스와이프'],
        ['핸즈업 견제', '오른쪽 스틱 ↑', '오른쪽 스틱 ↑', 'U (누르기)', '견제 버튼'],
        ['크로스오버 / 스텝백 / 스핀', '오른쪽 스틱', '오른쪽 스틱', 'C / V / B', '드리블 버튼'],
        ['타임아웃', '크루시펙스 위 (터치패드)', 'View', 'T', '타임아웃'],
        ['일시정지', 'Options', 'Menu', 'P', '일시정지']
      ]
    },
    controls: {
      title: '공격 / 수비 조작 요약',
      offense: [
        ['이동', 'WASD / 방향키 — 모바일 조이스틱은 조금 당기면 걷기, 많이 당기면 달리기(스프린트)'],
        ['스프린트', 'Shift(또는 조이스틱 크게) — 스태미너를 빠르게 소모합니다. 걷기·정지 시 회복. 슛 전 한 박자 정지'],
        ['리듬 슈팅', 'Space(또는 위 버튼)를 누르고 있다가 미터가 초록 안정 존에 들어올 때 떼기 — Green Release! 안정 존(그린) 폭은 그 선수의 슛 능력치(강화+시너지 반영)에 비례해 능력치가 높을수록 넓고 낮을수록 좁습니다 (미터에 안정 % 표시)'],
        ['레이업 · 덩크', '골대 쪽으로 돌파하며 슛 버튼 — 림 근처에서 속도·스태미나·능력치에 따라 덩크/유로스텝/플로터가 자동 선택됩니다. 레이업·골밑슛은 타이밍이 어느 정도만 맞아도 잘 들어갑니다'],
        ['패스', 'K(또는 왼쪽 버튼) — 조이스틱 방향에 있는 아군에게 패스. 중립이면 가장 가까운/유리한 아군. 숫자 1~5로 지정 패스'],
        ['앨리웁', 'L(또는 O) — 골대 근처로 뛰어드는 동료에게 로브 패스'],
        ['픽앤롤 · 픽앤팝', 'Q(또는 왼쪽 위 픽 버튼)를 누르면 빅맨(C/PF)이 볼 핸들러의 수비수 옆으로 달려가 실제 몸 스크린을 섭니다(수비수가 부딪히면 걸림). 스크린 후 3점 70 이상인 스트레치 빅맨·포워드는 3점 라인 외곽으로 빠지는 팝, 그렇지 않으면 골밑으로 컷하는 롤로 자동 분기합니다. 머리 위 "스크린! → 롤!/팝!" 배지가 뜰 때 패스를 누르면 그 선수에게 우선 연결되고, 픽을 한 번 더 누르면 롤↔팝을 직접 바꿉니다'],
        ['드리블 무브', 'C 크로스오버 · V 스텝백 · B 스핀 · Z 헤지테이션'],
        ['포스트업', 'E(또는 L2)를 눌러 등지고 골대 쪽으로 밀고 들어가기']
      ],
      defense: [
        ['매치업 밀착 수비', 'F(또는 모바일 가운데 수비 버튼)를 누르면 현재 공 핸들러의 매치업 수비수가 공 핸들러에게 바짝 붙어 밀착 수비합니다. 상대 패스로 핸들러가 바뀌면 새 핸들러의 매치업 수비수로 자동 전환됩니다'],
        ['자동 수비 추적', '수비 중 조이스틱·수비 입력이 없어도 제자리에 멈추지 않고 자기 매치업(공 핸들러면 핸들러)을 자동으로 따라가며 수비 자세를 유지합니다. 조이스틱을 움직이면 즉시 수동 조작이 우선합니다'],
        ['스틸 · 더블팀 · 블록', 'J 스틸 · G 더블팀(누르고 있으면 유지, 떼면 해제 · 짧게 누르면 1.8초) · Space/I 블록. 더블팀을 누르면 볼 핸들러의 1차 매치업 수비수 + 가장 가까운 헬프 수비수 1명이 양옆에서 실제로 트랩해 핸들러가 느려지고 슛·드리블이 흔들리며 스틸·턴오버 확률이 올라갑니다. 대신 비워진 헬프 수비수의 매치업이 오픈됩니다. 모바일은 수비 버튼을 누른 채 왼쪽(스틸) / 왼쪽 위(더블) / 위(블록)로 쓸어도 발동합니다'],
        ['선수 교체', 'K(또는 X)로 가장 가까운 수비수로 전환'],
        ['블록 · 리바운드', 'Space(또는 △/위 버튼)로 점프 — 슛 릴리스 순간에 맞춰야 블록이 됩니다'],
        ['핸즈업 견제', 'U(또는 오른쪽 스틱 ↑)를 누르고 있으면 슛을 견제합니다. 배지 색으로 강도를 표시 — 녹색(약함) · 노랑(보통) · 빨강(강함)'],
        ['리바운드', '공이 림을 맞고 튀는 순간 Space — 높이와 리바운드 능력치가 지배합니다']
      ]
    },
    pnr: {
      title: '픽앤롤 4단계',
      steps: [
        ['1단계 · 스크린', 'Q(픽)를 누르면 빅맨(C/PF)이 최우선으로 불려 와 볼 핸들러의 수비수 옆에 몸으로 스크린을 섭니다. 수비수가 스크린에 부딪히면 잠깐 걸려 속도가 떨어집니다.'],
        ['2단계 · 어택', '스크린을 이용해 수비가 붙으면 반대쪽으로 한 번 더 몰고 들어갑니다. 수비가 스크린 아래로 빠지면 림으로 직행!'],
        ['3단계 · 롤 or 팝', '스크린이 서면 스크리너의 3점 능력치에 따라 자동으로 나뉩니다 — 3점 70 이상인 스트레치 빅맨/포워드는 3점 라인 외곽으로 빠지는 팝(킥아웃 3점), 그렇지 않은 인사이더/센터는 골밑으로 컷하는 롤(앨리웁/레이업). 머리 위 "스크린! → 롤!/팝!" 배지를 보고 패스를 누르면 그 선수에게 우선 연결됩니다. Q를 다시 누르면 롤↔팝을 직접 바꿉니다.'],
        ['4단계 · 읽기', '헬프 수비가 들어오면 코너 3점 슈터에게, 따라붙으면 롤맨에게 — 2대2의 핵심은 수비 반응을 읽는 것입니다.']
      ]
    },
    mistakes: {
      title: '초보자가 자주 하는 실수',
      items: [
        '스프린트를 계속 누른 채 슛 — 스태미나가 바닥이면 슛 확률이 크게 떨어집니다. 슛 전에 한 박자 멈추세요.',
        '리듬 미터를 초록 존을 지나서까지 누르고 있기 — 늦은 릴리스는 최악의 결과를 만듭니다.',
        '드리블만 하다 24초 샷클락 소진 — 8초 안에 하프라인을 넘고, 10초 남았을 때 슛을 준비하세요.',
        '스틸 버튼 남발 — 헛스윙 후 돌파 허용과 파울 위험이 급증합니다. 상대가 등을 보일 때만 노리세요.',
        '수비에서 계속 달리기만 하기 — E(밀착)와 U(핸즈업)로 슛을 견제해야 확률이 내려갑니다.',
        '페인트존에 오래 서 있기 — 공격 중 3초를 넘기면 3초 바이얼레이션입니다.',
        '팀 파울 관리 소홀 — 쿼터 4개를 넘기면(보너스) 모든 파울이 자유투 2개가 됩니다.'
      ]
    },
    changes: {
      title: 'NBA 2K27 변경점 요약',
      items: [
        'ProPLAY 모션캡처 확장 — 실제 NBA 경기 영상을 모션 데이터로 변환해 드리블·슈팅·수비 스텝이 한층 자연스러워졌습니다.',
        '리듬 슈팅 미터 개선 — 슈터의 슈팅 능력치에 따라 초록 존 크기와 릴리스 타이밍이 달라집니다.',
        '테이크오버 5종 — 슈팅·피니싱·플레이메이킹·수비·리바운드 게이지가 행동에 따라 각각 차오르고, 100%에서 자동 발동합니다.',
        'MyTEAM 카드 등급 확장 — 에메랄드부터 갤럭시 오팔까지, 카드 XP로 레벨업하며 OVR이 성장합니다.',
        'MyNBA Eras — 1984·1991·2003·2010·2015 시대로 떠나는 빈티지 코트와 필터.',
        'MyCAREER 페이스 스캔(2K HQ) — 앱으로 스캔한 얼굴을 내 선수에 그대로 적용합니다.',
        '코트 프리셋 — NBA Today · Eras · Rucker Park(야외 스트리트 코트) 선택 가능.',
        '볼 핸들링·충돌 물리 개선 — 몸싸움과 스크린 저항이 리얼해졌습니다.'
      ]
    },
    rules: {
      title: 'NBA 기본 룰',
      items: [
        '경기 시간: 4쿼터, 각 12분(이 게임은 1·2·3·12분 선택). 동점이면 연장전.',
        '득점: 3점 라인 밖에서 넣으면 3점, 안쪽은 2점, 자유투는 1점.',
        '샷클락 24초: 공격은 24초 안에 슛을 해야 하고, 림을 맞아야 리셋됩니다. 공격 리바운드 후에는 14초로 리셋.',
        '백코트 8초: 공을 잡은 팀은 8초 안에 하프라인을 넘어야 합니다.',
        '페인트존 3초: 공격 선수가 상대 페인트존에 3초를 넘겨 머물면 바이얼레이션.',
        '인바운드 5초: 공을 넘겨주는 데 5초가 넘으면 상대 공이 됩니다.',
        '개인 파울 6개면 퇴장. 팀파울은 쿼터마다 새로 세며, 쿼터 5번째 팀파울부터 보너스 — 이후 파울은 자유투 2개.',
        '파울·바이얼레이션 위치에 따라 사이드라인 또는 해당 베이스라인에서 인바운드합니다.',
        '슈팅 파울은 자유투 2개(3점 시도는 3개), 앤드원은 버저비터 포함 득점 + 자유투 1개.',
        '더블 드리블(드리블 후 다시 잡기)·골텐딩·트래블링은 상대 공으로 넘어갑니다.'
      ]
    },
    proplay: {
      title: 'ProPLAY · 모션캡처',
      items: [
        'ProPLAY는 실제 NBA 경기 중계 영상에서 선수 움직임을 추출해 게임 애니메이션으로 변환하는 2K의 기술입니다.',
        '드리블, 스텝백, 포스트 무브, 수비 슬라이드처럼 몸 전체가 쓰이는 동작에 적용되어 한층 리얼한 무브를 보여 줍니다.',
        '선수 고유 시그니처 동작(커리의 원핸드 드리블, 유로스텝 등)도 실제 경기 데이터에서 가져옵니다.',
        '모션캡처 데이터는 매 시즌 갱신되며, 이 웹게임에서는 선수별 능력치·특성(트레이트)으로 그 느낌을 살렸습니다.'
      ]
    },
    facescan: {
      title: '2K HQ 페이스 스캔 순서',
      steps: [
        ['1', '2K HQ 앱 설치', '스마트폰에 2K HQ 앱을 설치하고 2K 계정으로 로그인합니다.'],
        ['2', '앱에서 Face Scan 선택', 'NBA 2K HQ 앱 홈 화면의 Face Scan을 누릅니다. 게임과 같은 계정으로 로그인되어 있어야 스캔이 내 선수에 연결됩니다.'],
        ['3', '밝은 조명 · 단색 배경', '정면을 비추는 밝은 조명(창문 앞 권장)과 단색 배경에서 머리카락을 뒤로 넘겨 이마를 드러냅니다.'],
        ['4', '얼굴 순서대로 촬영', '정면 → 왼쪽 45° → 오른쪽 45° → 입·턱을 카메라 가이드에 맞춰 촬영합니다. 안경·모자는 벗습니다.'],
        ['5', '업로드 · 확인', '앱이 스캔을 업로드하면 게임에서 "스캔한 얼굴 다운로드"를 눌러 적용합니다. 이 웹게임의 간단 커스터마이저(피부톤·헤어·유니폼 번호·악세서리)로 미리 또는 대신 꾸밀 수 있습니다.']
      ]
    }
  };

  // ── v3.1.0: 상점 시즌 그룹 (향후 시즌 팩을 seasons 배열에 쉽게 추가) ──
  const SHOP = {
    seasons: [
      {
        id: 'season1', name: '일반 시즌 1', tag: 'S1', badge: '2026-27 정규시즌', desc: '30개 팀 실제 로스터 선수 카드가 들어 있습니다.',
        packs: [
          { id: 's1_standard', name: '일반 시즌 카드팩', cost: 100, type: 'random', icon: '🎴', color: '#4ea1ff', desc: '30팀 전체에서 무작위 선수 1명', odds: '30팀 랜덤 선수 카드' },
          { id: 's1_team', name: '팀 선택 일반 시즌 카드팩', cost: 200, type: 'team', icon: '🎽', color: '#ffb648', desc: '원하는 팀을 선택하면 그 팀 소속 선수 1명', odds: '선택한 팀 소속 선수 카드' }
        ]
      },
      // ── v3.4.1: 올스타 카드팩 오픈 (타이틀홀더 카드팩은 아직 열지 않음) ──
      {
        id: 'allstar', name: '올스타', tag: 'AS', badge: '2020~2026 올스타전', desc: '올스타전에 출전한 68명의 올스타 카드가 들어 있습니다.',
        packs: [
          { id: 'allstar_pack', name: '올스타 카드팩', cost: 500, type: 'allstar', icon: '⭐', color: '#ffd76a', desc: '올스타 68명 중 무작위 선수 1명 (OVR 65~80)', odds: '올스타 카드 · 최고 등급 시네마틱 개봉' }
        ]
      }
    ]
  };
  function shopPackById(id) { for (const s of SHOP.seasons) for (const p of s.packs) if (p.id === id) return { season: s, pack: p }; return null; }
  function shopPackCard(player, packId) { // 상점 카드 target OVR (실제 OVR 기반 34~68)
    return clamp(Math.round(38 + (player.ovr - 60) * 0.7), 34, 68);
  }
  // 선수 이름 → 실제 로스터 항목(최초 일치) — 카드 성향 보정의 기준 데이터
  const PLAYER_BY_NAME = {}; PLAYERS.forEach(p => { if (!PLAYER_BY_NAME[p.name]) PLAYER_BY_NAME[p.name] = p; });

  global.NBA2K_DATA = {
    VERSION, TEAMS, TEAM_BY_ABBR, PLAYERS, PLAYER_BY_NAME, RARITIES, rarityOf, COURTS, DIFFICULTIES, GUIDE, POS_LIST,
    PROFILES, profileFor, PACKS, packByKey, drawPackCard, TEND, SHOP, shopPackById, shopPackCard,
    makeAttrs, ovrFromAttrs, mulberry32, clamp, ftin
  };
})(typeof window !== 'undefined' ? window : globalThis);
