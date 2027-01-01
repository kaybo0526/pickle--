/* NBA 2K27 Web — data.js
 * 30 teams · rosters (2026-12 late), attribute model, guide content.
 * Pure data + pure helpers. No DOM access.
 */
(function (global) {
  'use strict';

  const VERSION = '1.0.0';

  // ── Team definitions. stars: [name, ovr, pos] as provided by the user ──
  const TEAM_DEFS = [
    // ── Eastern Conference ──
    { abbr: 'ATL', city: '애틀랜타', name: '호크스', conf: 'E', ovr: 81, c1: '#E03A3E', c2: '#FDB927', stars: [['제일런 존슨', 86, 'SF'], ['알렉산더-워커', 84, 'SG'], ['다이슨 대니얼스', 84, 'PG'], ['맥컬럼', 82, 'SG']] },
    { abbr: 'BOS', city: '보스턴', name: '셀틱스', conf: 'E', ovr: 82, c1: '#007A33', c2: '#BA9653', stars: [['테이텀', 95, 'SF'], ['폴 조지', 84, 'SG'], ['데릭 화이트', 83, 'PG']] },
    { abbr: 'BKN', city: '브루클린', name: '네츠', conf: 'E', ovr: 79, c1: '#2b2d33', c2: '#d9dde3', stars: [['랜들', 84, 'PF'], ['트레이 머피', 82, 'SF']] },
    { abbr: 'CHA', city: '샬럿', name: '호네츠', conf: 'E', ovr: 80, c1: '#1D1160', c2: '#00788C', stars: [['크니플', 84, 'SF'], ['브랜든 밀러', 82, 'SG'], ['코비 화이트', 82, 'PG'], ['나즈 리드', 81, 'C']] },
    { abbr: 'CHI', city: '시카고', name: '불스', conf: 'E', ovr: 81, c1: '#CE1141', c2: '#111111', stars: [['기디', 83, 'PG'], ['노먼 파월', 83, 'SG'], ['부젤리스', 82, 'PF'], ['케일럽 윌슨', 82, 'SF']] },
    { abbr: 'CLE', city: '클리블랜드', name: '캐벌리어스', conf: 'E', ovr: 82, c1: '#860038', c2: '#FDBB30', stars: [['도노반 미첼', 91, 'PG'], ['모블리', 86, 'C'], ['재럿 앨런', 84, 'PF'], ['하든', 83, 'SG']] },
    { abbr: 'DET', city: '디트로이트', name: '피스턴스', conf: 'E', ovr: 83, c1: '#C8102E', c2: '#1D42BA', stars: [['커닝햄', 95, 'PG'], ['아사르 톰슨', 86, 'PF'], ['듀런', 85, 'C']] },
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

  // Positional attribute offsets (relative to OVR)
  const POS_MOD = {
    PG: { three: 2, mid: 1, layup: 3, dunk: -9, pass: 9, handle: 8, def: -2, reb: -11, block: -13, steal: 3, speed: 5, ft: 3, height: 6.2 },
    SG: { three: 4, mid: 2, layup: 3, dunk: -2, pass: 1, handle: 4, def: 0, reb: -7, block: -9, steal: 2, speed: 3, ft: 3, height: 6.5 },
    SF: { three: 1, mid: 1, layup: 2, dunk: 2, pass: 0, handle: -1, def: 2, reb: -2, block: -4, steal: 1, speed: 1, ft: 1, height: 6.8 },
    PF: { three: -5, mid: -1, layup: 2, dunk: 5, pass: -4, handle: -9, def: 2, reb: 5, block: 3, steal: -2, speed: -3, ft: -1, height: 6.10 },
    C: { three: -13, mid: -4, layup: 2, dunk: 6, pass: -6, handle: -13, def: 3, reb: 8, block: 7, steal: -3, speed: -6, ft: -3, height: 7.0 }
  };

  // Signature traits by name fragment: overrides / boosts so stars feel like themselves.
  const TRAITS = {
    '커리': { three: 99, handle: 97, speed: 90, mid: 95, pass: 88 },
    '웸반야마': { block: 99, reb: 93, mid: 88, three: 86, layup: 92, def: 96, height: 7.4 },
    '돈치치': { pass: 98, handle: 96, three: 92, mid: 95, speed: 86, reb: 84 },
    '아데토쿤보': { dunk: 99, layup: 96, speed: 91, def: 93, block: 90, reb: 92, handle: 82 },
    '요키치': { pass: 99, reb: 96, mid: 92, three: 86, layup: 94, height: 6.11 },
    '테이텀': { three: 94, mid: 94, dunk: 88, handle: 88, height: 6.8 },
    '르브론': { pass: 94, dunk: 94, speed: 88, three: 88, height: 6.9 },
    '듀란트': { three: 95, mid: 97, height: 6.11, speed: 84 },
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
    '센군': { pass: 94, reb: 95, layup: 94, dunk: 92, height: 6.11 },
    '홈그렌': { block: 96, three: 88, height: 7.1 },
    '고베어': { block: 97, reb: 95, height: 7.1 },
    '클링언': { block: 94, reb: 94, height: 7.2 },
    '아누노비': { three: 92, def: 94, steal: 90, height: 6.7 },
    '폴 조지': { three: 91, def: 88, steal: 88 },
    '카와이 레너드': { mid: 97, three: 92, def: 95, steal: 94 },
    '스카티 반즈': { dunk: 93, pass: 90, def: 90 },
    '버틀러': { mid: 92, def: 92, steal: 90 },
    '앤서니 데이비스': { reb: 96, block: 96, mid: 90, dunk: 94, height: 6.10 },
    '아데바요': { def: 95, block: 90, reb: 90 },
    '모블리': { block: 97, def: 95, reb: 90, height: 7.0 },
    '재럿 앨런': { reb: 92, block: 90, dunk: 93, height: 6.11 },
    '포지엠스키': { three: 90, pass: 86 },
    '아브디야': { three: 90, pass: 88, reb: 88 },
    '마카넨': { three: 92, mid: 90, height: 7.0 },
    '베인': { three: 92, mid: 90 },
    '프란츠 바그너': { three: 88, mid: 90, dunk: 90 },
    '반케로': { pass: 92, handle: 90 },
    '쿠퍼 플래그': { three: 90, mid: 92, def: 90 },
    '캐슬': { def: 94, pass: 90, dunk: 90 },
    '딜런 하퍼': { three: 90, handle: 90 },
    '바셀': { def: 92, three: 86 },
    '아사르 톰슨': { def: 92, three: 88 },
    '듀런': { block: 93, reb: 93, dunk: 94, height: 6.11 },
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
    '주바치': { reb: 94, dunk: 93, height: 7.0 },
    '데이비온 미첼': { speed: 95, def: 92, steal: 93 },
    '디반차': { def: 90, three: 88 },
    '키숀 조지': { three: 90, def: 88 },
    '배럿': { three: 90, dunk: 90 },
    '퀴클리': { three: 90, speed: 92 },
    '갈랜드': { three: 90, handle: 90 },
    '잉그램': { mid: 93, three: 88, height: 6.8 },
    '리브스': { mid: 92, three: 90, pass: 88 },
    '케슬러': { block: 92, reb: 92, height: 7.0 },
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
    '하텐슈타인': { reb: 93, block: 92, height: 7.0 },
    '딜런 브룩스': { def: 92, three: 88 },
    '할러데이': { def: 93, steal: 92, three: 88 },
    '애커프': { three: 88, dunk: 92, def: 90 },
    '사보니스': { reb: 96, pass: 90, height: 6.11 },
    '라빈': { three: 92, dunk: 93 },
    '재런 잭슨 주니어': { block: 96, def: 92, height: 6.10 },
    '키온테 조지': { three: 92, mid: 90 },
    '데릭 화이트': { three: 91, def: 90, steal: 90 }
  };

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
      team: def.abbr, name, ovr, pos, star: true,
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
        ['이동', '왼쪽 스틱', '왼쪽 스틱', 'WASD / 방향키', '왼쪽 조이스틱'],
        ['달리기(스프린트)', 'R2', 'RT', 'Shift', '스프린트 버튼'],
        ['슛 · 레이업 · 덩크', '□ (길게 누르고 떼기)', 'X (길게 누르고 떼기)', 'Space / J', '슛 버튼(길게)'],
        ['패스', '×', 'A', 'K / X', '패스 버튼'],
        ['바운드 패스 · 앨리웁', '○', 'B', 'L / O', '로브 버튼'],
        ['지정 패스', 'R1 + × / 아이콘', 'RB + A', '1~5', '아이콘 패스'],
        ['픽앤롤 부르기', 'L1', 'LB', 'Q (다시 눌러 롤/페이드)', 'P&R 버튼'],
        ['포스트업 · 등지기', 'L2', 'LT', 'E', '포스트 버튼'],
        ['밀착 수비', 'L2', 'LT', 'E', '수비 버튼'],
        ['수비 선수 교체', '× (수비 시)', 'A (수비 시)', 'K / X', '교체 버튼'],
        ['블록 · 리바운드 점프', '△', 'Y', 'Space / I', '점프 버튼'],
        ['스틸', '□', 'X', 'J', '스틸 버튼'],
        ['핸즈업 견제', '오른쪽 스틱 ↑', '오른쪽 스틱 ↑', 'U (누르기)', '견제 버튼'],
        ['크로스오버 / 스텝백 / 스핀', '오른쪽 스틱', '오른쪽 스틱', 'C / V / B', '드리블 버튼'],
        ['타임아웃', '크루시펙스 위 (터치패드)', 'View', 'T', '타임아웃'],
        ['일시정지', 'Options', 'Menu', 'P', '일시정지']
      ]
    },
    controls: {
      title: '공격 / 수비 조작 요약',
      offense: [
        ['이동', 'WASD / 방향키 — 짧게 끊어 dribble, 길게 누르면 가속'],
        ['스프린트', 'Shift — 스태미나를 소모해 순간 속도를 올립니다. 가속 후 감속 시 슈팅 정확도가 떨어지니 슛 전 한 박자 정지'],
        ['리듬 슈팅', 'Space(또는 J)를 누르고 있다가 미터가 초록 존에 들어올 때 떼기 — Green Release!'],
        ['레이업 · 덩크', '골대 쪽으로 돌파하며 슛 버튼 — 림 근처에서 속도·스태미나·능력치에 따라 덩크/유로스텝/플로터가 자동 선택됩니다'],
        ['패스', 'K(또는 X) — 가장 가까운 빈 동료에게. 숫자 1~5로 원하는 선수에게 지정 패스'],
        ['앨리웁', 'L(또는 O) — 골대 근처로 뛰어드는 동료에게 로브 패스'],
        ['픽앤롤', 'Q(또는 L1)로 스크린을 부르고, 다시 누르면 롤 ↔ 페이드 전환'],
        ['드리블 무브', 'C 크로스오버 · V 스텝백 · B 스핀 · Z 헤지테이션'],
        ['포스트업', 'E(또는 L2)를 눌러 등지고 골대 쪽으로 밀고 들어가기']
      ],
      defense: [
        ['밀착 수비', 'E(또는 L2)를 누르면 상대에게 바짝 붙습니다'],
        ['선수 교체', 'K(또는 X)로 가장 가까운 수비수로 전환'],
        ['블록 · 리바운드', 'Space(또는 △)로 점프 — 슛 릴리스 순간에 맞춰야 블록이 됩니다'],
        ['스틸', 'J(또는 □)로 손을 뻗습니다. 남발하면 파울·돌파 허용 위험이 커집니다'],
        ['핸즈업 견제', 'U(또는 오른쪽 스틱 ↑)를 누르고 있으면 슛을 견제합니다. 배지 색으로 강도를 표시 — 녹색(약함) · 노랑(보통) · 빨강(강함)'],
        ['리바운드', '공이 림을 맞고 튀는 순간 Space — 높이와 리바운드 능력치가 지배합니다']
      ]
    },
    pnr: {
      title: '픽앤롤 4단계',
      steps: [
        ['1단계 · 스크린', 'Q(L1)로 빅맨을 불러 볼 핸들러의 수비수 옆에 스크린을 세웁니다.'],
        ['2단계 · 어택', '스크린을 이용해 수비가 붙으면 반대쪽으로 한 번 더 몰고 들어갑니다. 수비가 스크린 아래로 빠지면 림으로 직행!'],
        ['3단계 · 롤 or 페이드', '스크리너가 골대 쪽으로 굴러 들어가면(롤) 앨리웁/레이업, 3점 라인으로 빠지면(페이드) 킥아웃 3점. Q를 다시 눌러 전환하세요.'],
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
        '개인 파울 6개면 퇴장. 쿼터 팀 파울 4개를 초과하면 보너스 — 이후 파울은 자유투 2개.',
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
        ['2', 'Play Now / MyCAREER 진입', '게임에서 MyCAREER → MyPLAYER → 외모 편집 → 페이스 스캔 → 2K HQ 스캔을 선택해 QR 코드를 표시합니다.'],
        ['3', '밝은 조명 · 단색 배경', '정면을 비추는 밝은 조명(창문 앞 권장)과 단색 배경에서 머리카락을 뒤로 넘겨 이마를 드러냅니다.'],
        ['4', '얼굴 순서대로 촬영', '정면 → 왼쪽 45° → 오른쪽 45° → 입·턱을 카메라 가이드에 맞춰 촬영합니다. 안경·모자는 벗습니다.'],
        ['5', '업로드 · 확인', '앱이 스캔을 업로드하면 게임에서 "스캔한 얼굴 다운로드"를 눌러 적용합니다. 이 웹게임의 간단 커스터마이저(피부톤·헤어·유니폼 번호·악세서리)로 미리 또는 대신 꾸밀 수 있습니다.']
      ]
    }
  };

  global.NBA2K_DATA = {
    VERSION, TEAMS, TEAM_BY_ABBR, PLAYERS, RARITIES, rarityOf, COURTS, DIFFICULTIES, GUIDE, POS_LIST,
    makeAttrs, ovrFromAttrs, mulberry32, clamp
  };
})(typeof window !== 'undefined' ? window : globalThis);
