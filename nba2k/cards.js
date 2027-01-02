/* NBA 2K27 Web v3.4.0 — cards.js
 * 세부 능력치(100점 만점, 20개: 신체 7 + 농구 13 — 자유투 포함) · OVR = 세부 능력치 평균 반올림 정수
 * 카드 생성(대표 선수 60~70 / 무료 팩 30~50, PG·SG·SF·PF·C 분포) · 실제 선수 성향(3점/자유투/돌파·골밑) 반영 ·
 * 계정별 상태 저장(잔액 원 · 전술 설정) · 우편함 · 팀 엠블럼 · 3D 엔진 능력치 변환
 * v3.4.0: 카드 강화(+0~+5, 안전 강화 · 중복 카드 재료 +25%) · 같은 팀 시너지(선발 5명 2명 +1 / 3명 +2 / 4명 +3 / 5명 +5)
 *         원본 attrs 는 그대로 두고 effectiveAttrs(card, synergyBonus) / effectiveOvr(card, synergyBonus) 로 합산 계산
 */
(function (global) {
  'use strict';
  const APP = global.NBA2K_APP; const D = APP.D;
  const { clamp, esc } = APP;

  // ── 세부 능력치 정의 (신체 7 + 농구 13 = 20개, 100점 만점 — v3.1.0: 자유투(FT) 추가) ──
  const ATTR_GROUPS = [
    { key: 'phys', name: '신체 능력치', icon: '💪', attrs: [
      ['speed', '속력'], ['acceleration', '가속력'], ['agility', '민첩성'], ['balance', '밸런스'], ['stamina', '스테미너'], ['strength', '힘'], ['vertical', '점프력']
    ] },
    { key: 'ball', name: '농구 능력치', icon: '🏀', attrs: [
      ['closeShot', '골 밑 슛'], ['layup', '레이업'], ['floater', '플로터'], ['midRange', '미드레인지'], ['three', '3점 슛'], ['deepThree', '딥쓰리'], ['freeThrow', '자유투'],
      ['pass', '패스'], ['ballHandle', '드리블'], ['steal', '스틸'], ['block', '블록'], ['defense', '수비'], ['rebound', '리바운드']
    ] }
  ];
  const ATTR_KEYS = [].concat(...ATTR_GROUPS.map(g => g.attrs.map(a => a[0])));
  const ATTR_NAME = {}; ATTR_GROUPS.forEach(g => g.attrs.forEach(([k, n]) => { ATTR_NAME[k] = n; }));
  const POS_LIST = ['PG', 'SG', 'SF', 'PF', 'C'];
  const POS_KR = { PG: '포인트가드', SG: '슈팅가드', SF: '스몰포워드', PF: '파워포워드', C: '센터' };

  // ── v3.2.0: 카드 시즌(배경) — season(기본) / allstar / title. 값이 없거나 모르는 값은 모두 'season'으로 처리 ──
  const SEASONS = {
    season: { key: 'season', name: '시즌', bg: 'assets/cards/season.webp' },
    allstar: { key: 'allstar', name: '올스타', bg: 'assets/cards/allstar.webp' },
    title: { key: 'title', name: '타이틀홀더', bg: 'assets/cards/title.webp' }
  };
  const SEASON_BG_VER = '320';
  function seasonKey(card) { const k = card && card.season; return (typeof k === 'string' && SEASONS[k]) ? k : 'season'; }
  function seasonOf(card) { return SEASONS[seasonKey(card)]; }
  function seasonName(card) { return seasonOf(card).name; }
  function seasonBgUrl(card) { return seasonOf(card).bg + '?v=' + SEASON_BG_VER; }
  function cardStyle(card, tierColor) { return '--rc:' + (tierColor || '#ffb648') + ';background-image:url(\'' + seasonBgUrl(card) + '\')'; }

  // ── v4.0.0: 카드 성급(cardStars) — 1~3성 ──
  //  시즌 카드: OVR 55 미만 = 1성, 55 이상 = 2성 · 올스타 카드 = 3성 · 타이틀홀더 카드 = 3성
  //  카드의 원본 attrs/ovr 는 건드리지 않고 season 과 기본 OVR 로 안전하게 계산한다.
  function cardStars(card) {
    if (!card) return 1;
    const k = seasonKey(card);
    if (k === 'allstar' || k === 'title') return 3;
    const ovr = (typeof card.ovr === 'number' && isFinite(card.ovr)) ? Math.round(card.ovr) : ovrOf(card.attrs || {});
    return ovr >= 55 ? 2 : 1;
  }
  function starStr(card) { const n = typeof card === 'number' ? card : cardStars(card); return n >= 3 ? '★★★' : (n === 2 ? '★★' : '★'); }
  function starsHtml(card, cls) { const n = cardStars(card); return '<span class="cstars s' + n + (cls ? ' ' + cls : '') + '" aria-label="' + n + '성 카드" title="' + n + '성 카드">' + '★'.repeat(n) + '</span>'; }
  // ── v3.3.0: 페이스 온(얼굴+상체) 이미지 보유 여부 — assets/players/<id>.webp 가 있는 선수만 뽑기 풀에 넣는다 ──
  function hasFaceOn(name) { return !!(name && APP.faceOnUrl && APP.faceOnUrl({ name })); }

  const POS_MOD = {
    PG: { speed: 8, acceleration: 9, agility: 9, balance: 1, stamina: 4, strength: -11, vertical: -3, closeShot: -10, layup: 3, floater: 6, midRange: 2, three: 4, deepThree: 5, freeThrow: 5, pass: 10, ballHandle: 10, steal: 4, block: -14, defense: -1, rebound: -13 },
    SG: { speed: 5, acceleration: 6, agility: 6, balance: 2, stamina: 3, strength: -5, vertical: 2, closeShot: -4, layup: 4, floater: 5, midRange: 5, three: 6, deepThree: 5, freeThrow: 5, pass: 0, ballHandle: 5, steal: 3, block: -9, defense: 0, rebound: -8 },
    SF: { speed: 1, acceleration: 1, agility: 1, balance: 1, stamina: 2, strength: 2, vertical: 2, closeShot: 2, layup: 2, floater: 2, midRange: 2, three: 2, deepThree: 1, freeThrow: 1, pass: 0, ballHandle: 0, steal: 1, block: -3, defense: 3, rebound: -2 },
    PF: { speed: -4, acceleration: -4, agility: -5, balance: 3, stamina: 1, strength: 7, vertical: 4, closeShot: 7, layup: 2, floater: -2, midRange: 1, three: -4, deepThree: -6, freeThrow: -3, pass: -3, ballHandle: -7, steal: -2, block: 5, defense: 3, rebound: 7 },
    C: { speed: -8, acceleration: -8, agility: -9, balance: 5, stamina: 1, strength: 11, vertical: 5, closeShot: 10, layup: 2, floater: -3, midRange: -2, three: -10, deepThree: -13, freeThrow: -7, pass: -4, ballHandle: -12, steal: -4, block: 9, defense: 4, rebound: 11 }
  };
  const ARCHETYPES = [
    { key: 'shooter', name: '슈터', mod: { three: 10, deepThree: 12, freeThrow: 8, midRange: 8, closeShot: -6, layup: -3, strength: -4, rebound: -4, block: -4 } },
    { key: 'slasher', name: '슬래셔', mod: { speed: 8, acceleration: 9, vertical: 8, layup: 8, closeShot: 6, three: -6, deepThree: -8, freeThrow: -2 } },
    { key: 'playmaker', name: '플레이메이커', mod: { pass: 11, ballHandle: 11, agility: 6, three: 2, freeThrow: 4, rebound: -4, block: -4, strength: -4 } },
    { key: 'lockdown', name: '수비수', mod: { defense: 10, steal: 10, block: 5, agility: 6, stamina: 5, three: -3, closeShot: -3 } },
    { key: 'post', name: '포스트', mod: { strength: 10, rebound: 10, block: 8, closeShot: 9, vertical: 4, speed: -5, three: -8, deepThree: -9, freeThrow: -5 } },
    { key: 'allround', name: '올라운드', mod: { speed: 2, acceleration: 2, layup: 2, midRange: 2, three: 2, freeThrow: 2, pass: 2, ballHandle: 2, defense: 2, rebound: 2 } }
  ];

  function rngOf(seed) { return D.mulberry32((seed >>> 0) || 1); }
  function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

  // ── OVR = 모든 세부 능력치의 평균을 반올림한 정수 ──
  function ovrMean(attrs) { let s = 0; for (const k of ATTR_KEYS) s += Number(attrs[k] || 0); return s / ATTR_KEYS.length; }
  function ovrOf(attrs) { return Math.round(ovrMean(attrs)); }

  function genAttrs(targetOvr, pos, seed, archKey) {
    const rng = rngOf(seed);
    const pm = POS_MOD[pos] || POS_MOD.SF;
    let arch = ARCHETYPES.find(a => a.key === archKey);
    if (!arch) arch = ARCHETYPES[Math.floor(rng() * ARCHETYPES.length)];
    const raw = {};
    for (const k of ATTR_KEYS) {
      const base = targetOvr + (pm[k] || 0) * 0.55 + ((arch.mod && arch.mod[k]) || 0) * 0.5;
      raw[k] = clamp(base + (rng() - 0.5) * 11, 5, 99);
    }
    let mean = 0; for (const k of ATTR_KEYS) mean += raw[k]; mean /= ATTR_KEYS.length;
    const delta = targetOvr - mean;
    for (const k of ATTR_KEYS) raw[k] = clamp(raw[k] + delta, 5, 99);
    const attrs = {};
    for (const k of ATTR_KEYS) attrs[k] = Math.round(clamp(raw[k], 1, 99));
    let guard = 0;
    while (ovrOf(attrs) !== targetOvr && guard++ < 800) {
      const dir = (targetOvr - ovrMean(attrs)) > 0 ? 1 : -1;
      for (let t = 0; t < 30; t++) {
        const k = ATTR_KEYS[Math.floor(rng() * ATTR_KEYS.length)];
        const nv = attrs[k] + dir;
        if (nv >= 1 && nv <= 99) { attrs[k] = nv; break; }
      }
    }
    return { attrs, arch };
  }

  let _uidTmp = 0;
  // ── v3.1.0: 실제 선수 성향 반영 — 카드 세부 능력치의 3점/자유투/돌파·골밑을 실제 성향으로 뚜렷하게 나눈다 ──
  function canonOf(name) { return (D.PLAYER_BY_NAME && D.PLAYER_BY_NAME[name]) || null; }
  function canonMean(p) { let s = 0; const a = p.attrs; const ks = ['three', 'mid', 'layup', 'dunk', 'pass', 'handle', 'def', 'reb', 'block', 'steal', 'speed', 'ft']; for (const k of ks) s += Number(a[k] || 0); return s / ks.length; }
  function rebalanceAttrs(attrs, target, lock, rng) {
    const n = ATTR_KEYS.length, free = ATTR_KEYS.filter(k => !lock[k]);
    for (let iter = 0; iter < 3000; iter++) {
      let sum = 0; for (const k of ATTR_KEYS) sum += attrs[k];
      if (Math.round(sum / n) === target) return;
      const dir = (target * n - sum) > 0 ? 1 : -1;
      let moved = false;
      for (let t = 0; t < 24; t++) {
        const k = free[Math.floor(rng() * free.length)]; const nv = attrs[k] + dir;
        if (nv >= 5 && nv <= 99) { attrs[k] = nv; moved = true; break; }
      }
      if (moved) continue;
      // 자유 능력치가 한계에 몰리면 잠금 능력치 중 편차가 큰 것부터 미세 조정
      const order = ATTR_KEYS.slice().sort((a, b) => Math.abs(attrs[b] - target) - Math.abs(attrs[a] - target));
      let done = false;
      for (const k of order) { const nv = attrs[k] + dir; if (nv >= 5 && nv <= 99) { attrs[k] = nv; done = true; break; } }
      if (!done) return;
    }
  }
  function applyTendency(attrs, target, name, rng) {
    const p = canonOf(name); if (!p) return;
    const ca = p.attrs;
    // 절대 기준(75~78)으로 카드 스케일(OVR 30~70)에 투영 — 슈터형과 비슷슈터·빅맨형이 뚜렷하게 나뉜다
    attrs.three = Math.round(clamp(target + (Number(ca.three || 0) - 74) * 1.05 + 2, 10, 99));
    attrs.deepThree = Math.round(clamp(attrs.three + (attrs.three >= 80 ? 3 : -7), 8, 99));
    attrs.freeThrow = Math.round(clamp(target + (Number(ca.ft || 0) - 78) * 1.15, 10, 99));
    const inZ = (Number(ca.dunk || 0) + Number(ca.layup || 0)) / 2 - 76;
    attrs.closeShot = Math.round(clamp(attrs.closeShot + inZ * 0.9, 8, 99));
    attrs.layup = Math.round(clamp(attrs.layup + inZ * 0.9, 8, 99));
    attrs.floater = Math.round(clamp(attrs.floater + inZ * 0.5, 8, 99));
    attrs.vertical = Math.round(clamp(attrs.vertical + inZ * 0.45, 8, 99));
    attrs.midRange = Math.round(clamp(attrs.midRange + (Number(ca.mid || 0) - 76) * 0.8, 8, 99));
    const lock = { three: 1, deepThree: 1, freeThrow: 1, closeShot: 1, layup: 1, floater: 1, midRange: 1, vertical: 1 };
    rebalanceAttrs(attrs, target, lock, rng);
  }
  function archFromCanon(name) {
    const p = canonOf(name); if (!p) return null;
    const a = p.attrs, m = canonMean(p);
    const t3 = a.three - m, inZ = (a.dunk + a.layup) / 2 - m, pl = a.pass + a.handle - 2 * m, df = a.def + a.steal + a.block - 3 * m, rb = a.reb + a.block - 2 * m;
    if (t3 >= 4 && t3 >= inZ * 0.8) return 'shooter';
    if (inZ >= 4 && rb >= 3) return 'post';
    if (inZ >= 2) return 'slasher';
    if (pl >= 5) return 'playmaker';
    if (df >= 5) return 'lockdown';
    return 'allround';
  }
  function makeCard(opts) {
    const pos = POS_LIST.indexOf(opts.pos) >= 0 ? opts.pos : 'SF';
    const target = clamp(Math.round(opts.targetOvr), 30, 70);
    const seed = (opts.seed || hashStr(String(opts.name) + '|' + pos + '|' + target)) >>> 0;
    const arch = opts.arch || archFromCanon(opts.name) || undefined;
    const g = genAttrs(target, pos, seed, arch);
    applyTendency(g.attrs, target, opts.name, rngOf(seed ^ 0x9e3779b1));
    return {
      uid: opts.uid || ('c' + (+new Date()).toString(36) + (++_uidTmp).toString(36)),
      name: String(opts.name || '선수'), pos, num: opts.num === undefined || opts.num === null ? 7 : opts.num,
      season: seasonKey({ season: opts.season }),
      ovr: ovrOf(g.attrs), attrs: g.attrs, archetype: g.arch.name, kind: opts.kind || 'pack', teamAbbr: opts.teamAbbr || null, seed, enh: 0
    };
  }
  // AI 리그 팀 로스터용 카드 (저장하지 않고 결정적으로 재생성)
  const _aiCache = {};
  function aiTargetOvr(teamAbbr, realOvr) {
    const t = D.TEAM_BY_ABBR[teamAbbr];
    return clamp(Math.round(42 + (realOvr - 80) * 0.45 + ((t.ovr - 82) * 0.8)), 30, 68);
  }
  function aiRoster(teamAbbr) {
    if (_aiCache[teamAbbr]) return _aiCache[teamAbbr];
    const t = D.TEAM_BY_ABBR[teamAbbr]; if (!t) return [];
    const list = t.roster.map((p, i) => {
      const target = aiTargetOvr(teamAbbr, p.ovr);
      const seed = hashStr(teamAbbr + '|ai|' + i + '|' + p.name);
      const c = makeCard({ name: p.name, pos: p.pos, num: p.number, targetOvr: target, seed, kind: 'ai', teamAbbr, uid: 'ai_' + teamAbbr + '_' + i });
      c.realOvr = p.ovr; c.startIdx = i;
      return c;
    });
    _aiCache[teamAbbr] = list;
    return list;
  }

  // ── 카드 등급 색 (표시용) ──
  function tierOf(ovr) {
    if (ovr >= 60) return { key: 'elite', name: '엘리트', color: '#ffc84a' };
    if (ovr >= 50) return { key: 'gold', name: '골드', color: '#e0a33a' };
    if (ovr >= 40) return { key: 'silver', name: '실버', color: '#c7d2e2' };
    return { key: 'bronze', name: '브론즈', color: '#c98b4a' };
  }

  // ── 팀 엠블럼 (v3.0.1: 실제 팀 로고 이미지 + 흰 배지 / 로고 없는 팀·로드 실패 시 약어 컬러 배지) ──
  const LOGO_VER = '301';
  const LOGO_TEAMS = { BOS: 1, BKN: 1, NYK: 1, PHI: 1, TOR: 1, CHI: 1, CLE: 1, DET: 1, IND: 1, MIL: 1, ATL: 1, CHA: 1, MIA: 1, ORL: 1, WAS: 1, DEN: 1, MIN: 1, OKC: 1, POR: 1, UTA: 1, GSW: 1, LAC: 1, LAL: 1, PHX: 1, SAC: 1, DAL: 1, HOU: 1, MEM: 1, NOP: 1, SAS: 1 };
  function hasLogo(abbr) { return !!LOGO_TEAMS[abbr]; }
  function logoHtml(abbr, size, cls) {
    const t = D.TEAM_BY_ABBR[abbr]; if (!t) return '';
    const s = size || 44;
    const label = esc(t.city + ' ' + t.name);
    const baseStyle = '--c1:' + t.c1 + ';--c2:' + t.c2 + ';width:' + s + 'px;height:' + s + 'px;font-size:' + Math.round(s * 0.31) + 'px';
    if (hasLogo(t.abbr)) {
      return `<span class="tlogo has-img ${cls || ''}" style="${baseStyle}" role="img" aria-label="${label}"><img src="assets/logos/${t.abbr}.webp?v=${LOGO_VER}" alt="" draggable="false" decoding="async" onerror="this.parentNode.classList.remove('has-img');this.remove()"><b>${esc(t.abbr)}</b></span>`;
    }
    return '<span class="tlogo ' + (cls || '') + '" style="' + baseStyle + '" role="img" aria-label="' + label + '"><i class="tl-glow"></i><i class="tl-seam"></i><b>' + esc(t.abbr) + '</b></span>';
  }

  // ── 대표 선수 2명 (1옵션 · 2옵션) ──
  function repPlayers(teamAbbr) {
    const t = D.TEAM_BY_ABBR[teamAbbr]; if (!t) return [];
    // v3.3.0: 페이스 온 이미지가 있는 선수만 대표 선수 후보로 (없는 선수는 제외, 부족하면 그 팀 시즌1 로스터에서 페이스 온 보유자로 보충)
    const list = t.roster.filter(p => hasFaceOn(p.name));
    if (list.length < 2) {
      const S1 = global.NBA2K_SEASON1;
      const extra = S1 && S1.byTeam ? S1.byTeam(teamAbbr).filter(p => hasFaceOn(p.name) && !list.some(x => x.name === p.name)).sort((a, b) => b.ovr - a.ovr) : [];
      for (const p of extra) { if (list.length >= 2) break; list.push({ name: p.name, pos: p.pos, number: p.num, ovr: p.ovr, star: false, fromS1: true }); }
    }
    return list.sort((a, b) => ((b.star ? 1 : 0) - (a.star ? 1 : 0)) || (b.ovr - a.ovr)).slice(0, 2).map((p, i) => ({
      option: i + 1, name: p.name, pos: p.pos, num: p.number, realOvr: p.ovr, star: !!p.star
    }));
  }
  function repTargetOvr(teamAbbr, idx) {
    const h = hashStr(teamAbbr + '|rep|' + idx);
    return idx === 0 ? (66 + (h % 5)) : (60 + (h % 5)); // 1옵션 66~70 · 2옵션 60~64 (둘 다 60~70)
  }

  // ── 무료 팩 10장: PG·SG·SF·PF·C 각 2명, OVR 30~50 ──
  function genPackRewards(teamAbbr, seedBase) {
    const rng = rngOf(seedBase || hashStr(String(teamAbbr) + '|freepacks'));
    const posSeq = ['PG', 'PG', 'SG', 'SG', 'SF', 'SF', 'PF', 'PF', 'C', 'C'];
    for (let i = posSeq.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const tv = posSeq[i]; posSeq[i] = posSeq[j]; posSeq[j] = tv; }
    // v3.3.0: 무료 팩 10장도 페이스 온(얼굴+상체) 이미지가 있는 선수만 — 2026-27 시즌1 로스터(OVR 34~55 · 435명)에서 뽑는다.
    // (기존 data.js 롤플레이어 200명 중 새 페이스 온이 있는 2명을 뺀 198명은 풀에서 제외. 부족할 때만 페이스 온 보유자로 폴백)
    const S1 = global.NBA2K_SEASON1;
    let rolePool = S1 && Array.isArray(S1.players) ? S1.players.filter(p => p.active && p.ovr <= 55 && hasFaceOn(p.name)) : [];
    if (rolePool.length < 10) rolePool = D.PLAYERS.filter(p => !p.star && hasFaceOn(p.name));
    const usedNames = {};
    const out = [];
    for (let i = 0; i < posSeq.length; i++) {
      const pos = posSeq[i];
      let pool = rolePool.filter(p => p.pos === pos && !usedNames[p.name]);
      if (!pool.length) pool = rolePool.filter(p => !usedNames[p.name]);
      const pick = pool[Math.floor(rng() * pool.length)] || { name: '신인 ' + (i + 1), number: i + 1 };
      usedNames[pick.name] = 1;
      const targetOvr = 30 + Math.floor(rng() * 21); // 30~50
      const seed = Math.floor(rng() * 0xffffffff) >>> 0;
      out.push({ name: pick.name, pos, num: pick.num !== undefined ? pick.num : (pick.number !== undefined ? pick.number : (1 + Math.floor(rng() * 55))), targetOvr, seed });
    }
    return out;
  }

  // ── 계정별 상태 저장소 (localStorage) ──
  const KEY_PREFIX = 'nba2k3_state_v1_';
  let CUR = null; // { accId, state }
  function newState(accId) {
    return {
      v: 3, accId, team: null, onboarded: false, onboardedAt: 0,
      cards: [], lineup: { PG: null, SG: null, SF: null, PF: null, C: null }, mailbox: [], seq: 1,
      league: null, friend: { recent: [], saved: [] }, won: 0, tactics: { off: 'spacing', def: 'man' }, createdAt: Date.now(),
      leagueLevel: 1, ach: newAch(), daily: newDaily(), awardHistory: [],
      attendance: { last: '', day: 0, total: 0, history: [] }, events: { claimed: {} }
    };
  }
  // v3.1.1: 업적 카운터 · 일일 기록(한국 시간 YYYY-MM-DD) · 리그 레벨
  // v3.5.0: 어워드 업적 카운터(seasonMvps 정규시즌 MVP · roundMvps 플레이오프 라운드 MVP · finalsMvps 파이널 MVP/파엠)
  function newAch() { return { directPoints: 0, bestPlayerPts: 0, autoGames: 0, championships: 0, playoffs: 0, friendGames: 0, seasonMvps: 0, roundMvps: 0, finalsMvps: 0, claimed: {} }; }
  function newDaily() { return { date: '', lgGames: 0, autoWon: 0, claim: false, claimAmt: 0, claimGrade: '', claimKey: '', claimedAt: 0 }; }
  function cardByUid(state, uid) { if (!state || !uid) return null; return state.cards.find(c => c.uid === uid) || null; }
  function normalizeState(st, accId) {
    if (!st || typeof st !== 'object' || st.v !== 3) st = newState(accId);
    if (!Array.isArray(st.cards)) st.cards = [];
    if (!Array.isArray(st.mailbox)) st.mailbox = [];
    if (!st.lineup || typeof st.lineup !== 'object') st.lineup = {};
    POS_LIST.forEach(p => { if (st.lineup[p] === undefined) st.lineup[p] = null; });
    if (typeof st.seq !== 'number') st.seq = st.cards.length + st.mailbox.length + 1;
    // 카드/라인업 정합성
    // v3.2.0: 시즌 값이 없는 기존 카드는 'season'으로 처리(카드·계정 데이터는 그대로 보존)
    st.cards = st.cards.filter(c => c && typeof c === 'object');
    // v3.4.0: 강화 수치(enh 0~5) 안전 마이그레이션 — 값이 없거나 잘못된 기존 카드는 0으로 두고 카드 자체는 절대 삭제하지 않는다
    st.cards.forEach(c => { if (!c.season || !SEASONS[c.season]) c.season = 'season'; c.enh = enhOf(c); });
    st.mailbox.forEach(m => { if (m && m.card) { if (!m.card.season || !SEASONS[m.card.season]) m.card.season = 'season'; m.card.enh = enhOf(m.card); } });
    const valid = {}; st.cards.forEach(c => { valid[c.uid] = 1; if (c.attrs) c.ovr = ovrOf(c.attrs); });
    const used = {};
    POS_LIST.forEach(p => { const u = st.lineup[p]; if (u && (!valid[u] || used[u])) st.lineup[p] = null; else if (u) used[u] = 1; });
    if (!st.friend || typeof st.friend !== 'object') st.friend = { recent: [], saved: [] };
    if (!Array.isArray(st.friend.recent)) st.friend.recent = [];
    if (!Array.isArray(st.friend.saved)) st.friend.saved = [];
    if (typeof st.won !== 'number' || !isFinite(st.won) || st.won < 0) st.won = 0;
    if (!st.tactics || typeof st.tactics !== 'object') st.tactics = {};
    if (['spacing', 'inside', 'highlow', 'corner', 'pnr'].indexOf(st.tactics.off) < 0) st.tactics.off = 'spacing';
    if (['man', 'zone23', 'zone32', 'press'].indexOf(st.tactics.def) < 0) st.tactics.def = 'man';
    // v3.1.1: 리그 레벨 · 업적 · 일일 기록 정합성
    if (typeof st.leagueLevel !== 'number' || !isFinite(st.leagueLevel) || st.leagueLevel < 1) st.leagueLevel = 1;
    st.leagueLevel = Math.min(50, Math.round(st.leagueLevel));
    if (!st.ach || typeof st.ach !== 'object') st.ach = newAch();
    ['directPoints', 'bestPlayerPts', 'autoGames', 'championships', 'playoffs', 'friendGames', 'seasonMvps', 'roundMvps', 'finalsMvps'].forEach(k => { if (typeof st.ach[k] !== 'number' || !isFinite(st.ach[k]) || st.ach[k] < 0) st.ach[k] = 0; });
    if (!st.ach.claimed || typeof st.ach.claimed !== 'object') st.ach.claimed = {};
    // v3.5.0: 과거 시즌 수상 이력 — v3.4.1 이하 세이브에는 없으므로 빈 배열로 안전 마이그레이션 (기존 데이터는 그대로)
    if (!Array.isArray(st.awardHistory)) st.awardHistory = [];
    st.awardHistory = st.awardHistory.filter(x => x && typeof x === 'object');
    if (!st.daily || typeof st.daily !== 'object') st.daily = newDaily();
    if (typeof st.daily.date !== 'string') st.daily.date = '';
    if (typeof st.daily.lgGames !== 'number' || !isFinite(st.daily.lgGames) || st.daily.lgGames < 0) st.daily.lgGames = 0;
    if (typeof st.daily.autoWon !== 'number' || !isFinite(st.daily.autoWon) || st.daily.autoWon < 0) st.daily.autoWon = 0;
    st.daily.autoWon = Math.min(1000, Math.round(st.daily.autoWon));
    st.daily.claim = !!st.daily.claim;
    if (typeof st.daily.claimAmt !== 'number' || !isFinite(st.daily.claimAmt) || st.daily.claimAmt < 0) st.daily.claimAmt = 0;
    if (typeof st.daily.claimGrade !== 'string') st.daily.claimGrade = '';
    // v4.0.0: 7일 출석 체크 · 이벤트 수령 기록 — 기존 세이브에는 빈 값으로 안전 마이그레이션(카드·계정 데이터 보존)
    if (!st.attendance || typeof st.attendance !== 'object') st.attendance = { last: '', day: 0, total: 0, history: [] };
    if (typeof st.attendance.last !== 'string') st.attendance.last = '';
    if (typeof st.attendance.day !== 'number' || !isFinite(st.attendance.day) || st.attendance.day < 0 || st.attendance.day > 7) st.attendance.day = 0;
    if (typeof st.attendance.total !== 'number' || !isFinite(st.attendance.total) || st.attendance.total < 0) st.attendance.total = 0;
    if (!Array.isArray(st.attendance.history)) st.attendance.history = [];
    if (!st.events || typeof st.events !== 'object') st.events = { claimed: {} };
    if (!st.events.claimed || typeof st.events.claimed !== 'object') st.events.claimed = {};
    return st;
  }
  function setAccount(accId) {
    if (!accId) { CUR = null; return null; }
    let raw = null;
    try { raw = localStorage.getItem(KEY_PREFIX + accId); } catch (e) { raw = null; }
    let st = null;
    try { st = raw ? JSON.parse(raw) : null; } catch (e) { st = null; }
    const hadLocal = !!(st && typeof st === 'object' && st.v === 3);
    st = normalizeState(st, accId);
    CUR = { accId, state: st, fresh: !hadLocal };
    cloudLastFp = '';
    save();
    return st;
  }
  function isFresh() { return !!(CUR && CUR.fresh); }
  function state() { return CUR ? CUR.state : null; }
  function accId() { return CUR ? CUR.accId : null; }
  function save(skipCloud) {
    if (!CUR) return;
    try { localStorage.setItem(KEY_PREFIX + CUR.accId, JSON.stringify(CUR.state)); } catch (e) { console.warn('state save failed', e); }
    if (!skipCloud && !CUR.fresh) scheduleCloudPush();
  }
  // ── v3.2.1: 계정 진행(카드·리그·원) 클라우드 백업/복구 ──
  // 이 브라우저에 진행이 없으면(다른 브라우저·iOS 홈 화면 웹앱 등 저장소가 분리된 곳) 클라우드 백업에서 되살린다.
  // 로컬에 이미 진행이 있으면 절대 덮어쓰지 않는다(로컬 우선). 업로드 내용은 state JSON 문자열 하나(raw)로 보관해 null/빈배열 손실을 막는다.
  const CLOUD_SAVE_BASE = 'https://seotda-3458e-default-rtdb.asia-southeast1.firebasedatabase.app/nba2k/saves/';
  let cloudTimer = 0, cloudLastFp = '';
  function stateFingerprint(s) { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return s.length + ':' + h.toString(36); }
  function cloudUrl(id) { return CLOUD_SAVE_BASE + encodeURIComponent(id) + '.json'; }
  function scheduleCloudPush() {
    if (!CUR) return;
    const id = CUR.accId;
    clearTimeout(cloudTimer);
    cloudTimer = setTimeout(() => { cloudPushNow(id); }, 1600);
  }
  function cloudPushNow(id) {
    try {
      if (!CUR || CUR.accId !== id || CUR.fresh) return;
      const raw = JSON.stringify(CUR.state);
      if (raw.length > 3 * 1024 * 1024) return;
      const fp = stateFingerprint(raw);
      if (fp === cloudLastFp) return;
      cloudLastFp = fp;
      fetch(cloudUrl(id), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ v: 1, at: Date.now(), raw }) }).catch(() => { });
    } catch (e) { }
  }
  async function pullCloud(id) {
    if (!id) return null;
    try {
      if (CUR && CUR.accId === id) CUR.fresh = false;
      const res = await Promise.race([
        fetch(cloudUrl(id) + '?ts=' + Date.now(), { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null),
        new Promise(r => setTimeout(() => r('__t__'), 4500))
      ]);
      if (!res || res === '__t__' || typeof res.raw !== 'string') return null;
      if (!CUR || CUR.accId !== id) return null;
      let st = JSON.parse(res.raw);
      if (!st || typeof st !== 'object' || st.v !== 3) return null;
      st.accId = id;
      st = normalizeState(st, id);
      CUR = { accId: id, state: st, fresh: false };
      cloudLastFp = stateFingerprint(JSON.stringify(st));
      save(true);
      return st;
    } catch (e) { return null; }
  }
  function nextUid(st, prefix) { st.seq = (st.seq || 1) + 1; return (prefix || 'c') + (st.seq).toString(36) + Math.floor(Math.random() * 1296).toString(36).padStart(2, '0'); }

  // ══════════════════════════ v4.0.0: 카드 강화(+0~+5, 코인 + 같은 포지션 재료 카드) & 같은 팀 시너지 ══════════════════════════
  // 강화 단계 표 — +N 이 되면 모든 세부 능력치와 OVR 에 +N (안전 강화: 실패해도 대상 카드는 그대로 유지)
  //  v4.0.0: 코인(원) + "같은 포지션 · 선발 제외 · 자기 자신 제외" 재료 카드 1장이 반드시 필요.
  //          재료 카드의 OVR(effectiveOvr, 강화 반영)이 단계별 기준 OVR 이상이면 기본 성공률 + 초과 1당 +1%p(최대 +20%p),
  //          기준 미만이면 1당 -4%p(최소 5%) · 같은 선수 중복 카드면 추가 +25%p
  const ENH_MAX = 5;
  const ENH_STEPS = [
    null,
    { level: 1, gain: 1, cost: 100, rate: 90, reqOvr: 40 },
    { level: 2, gain: 2, cost: 200, rate: 75, reqOvr: 48 },
    { level: 3, gain: 3, cost: 350, rate: 60, reqOvr: 55 },
    { level: 4, gain: 4, cost: 550, rate: 45, reqOvr: 62 },
    { level: 5, gain: 5, cost: 800, rate: 30, reqOvr: 68 }
  ];
  const ENH_DUP_BONUS = 25;        // 같은 선수 중복 카드를 재료로 쓰면 성공률 +25%p (최대 100%)
  const ENH_OVR_BONUS_MAX = 20;    // 재료 OVR 이 기준을 넘으면 초과 1당 +1%p, 최대 +20%p
  const ENH_BELOW_PENALTY = 4;     // 재료 OVR 이 기준 미만이면 1당 -4%p
  const ENH_MIN_CHANCE = 5;
  // 같은 팀 시너지 — 선발 5명 중 같은 팀 인원수에 따라 그 팀 선발 전원에게 추가 능력치
  const SYNERGY_BONUS = [0, 0, 1, 2, 3, 5]; // 0명 0 · 1명 0 · 2명 +1 · 3명 +2 · 4명 +3 · 5명 +5

  function enhOf(card) { const n = card && Number(card.enh); return (isFinite(n) && n > 0) ? Math.min(ENH_MAX, Math.floor(n)) : 0; }
  function enhStep(card) { const e = enhOf(card); return e >= ENH_MAX ? null : ENH_STEPS[e + 1]; }
  function synBonusOfCount(n) { n = Math.max(0, Math.min(5, Math.round(Number(n) || 0))); return SYNERGY_BONUS[n] || 0; }
  // 팀 약어 정규화(공백/대소문자 무시). 값이 없는 기존 카드는 정식 선수 로스터의 소속 팀으로 대신한다
  function normTeam(t) { const s = String(t === undefined || t === null ? '' : t).replace(/\s+/g, '').toUpperCase(); return s; }
  function cardTeam(card) {
    if (!card) return '';
    let t = normTeam(card.teamAbbr);
    if (!t) { const p = D.PLAYER_BY_NAME && D.PLAYER_BY_NAME[card.name]; if (p) t = normTeam(p.team); }
    return t;
  }
  function rosterTeamAbbr(t) { t = normTeam(t); return t || null; }
  // 선발 라인업 5명 기준 팀별 인원수 · 발동 보너스 · 다음 단계 안내
  function calcTeamSynergy(state) {
    const st = state || (CUR && CUR.state);
    if (!st || !st.lineup || typeof st.lineup !== 'object') return [];
    const counts = {}, order = [];
    POS_LIST.forEach(pos => {
      const c = cardByUid(st, st.lineup[pos]); if (!c) return;
      const t = cardTeam(c); if (!t) return;
      if (counts[t] === undefined) { counts[t] = 0; order.push(t); }
      counts[t]++;
    });
    const out = order.map(team => {
      const count = counts[team];
      const bonus = count >= 2 ? synBonusOfCount(count) : 0;
      const nextCount = count < 5 ? count + 1 : null;
      const nextBonus = nextCount ? synBonusOfCount(nextCount) : 0;
      return { team, count, bonus, nextCount, nextBonus };
    });
    out.sort((a, b) => (b.bonus - a.bonus) || (b.count - a.count) || String(a.team).localeCompare(String(b.team)));
    return out;
  }
  function synergyMapOf(state) { const m = {}; calcTeamSynergy(state).forEach(r => { m[r.team] = r.bonus; }); return m; }
  // 원본 card.attrs 는 절대 바꾸지 않는다 — 강화(+N) + 시너지(+B) 를 더한 사본을 돌려준다 (각 능력치 0~99 클램프)
  function effectiveAttrs(card, synergyBonus) {
    const base = (card && card.attrs) || {};
    const add = enhOf(card) + Math.max(0, Math.round(Number(synergyBonus) || 0));
    const out = {};
    for (const k of ATTR_KEYS) out[k] = clamp(Math.round(Number(base[k]) || 0) + add, 0, 99);
    return out;
  }
  function effectiveOvr(card, synergyBonus) {
    if (!card) return 0;
    const base = (typeof card.ovr === 'number' && isFinite(card.ovr)) ? Math.round(card.ovr) : ovrOf(card.attrs || {});
    return clamp(base + enhOf(card) + Math.max(0, Math.round(Number(synergyBonus) || 0)), 0, 99);
  }
  function playerKeyOf(card) {
    if (!card) return '';
    if (card.pid) return 'p:' + String(card.pid);
    const canon = (D.PLAYER_BY_NAME && D.PLAYER_BY_NAME[card.name]) || null;
    if (canon && canon.id) return 'p:' + String(canon.id);
    return 'n:' + String(card.name || '').replace(/\s+/g, ' ').trim().toLowerCase();
  }
  function samePlayerCard(a, b) {
    if (!a || !b) return false;
    if (a.uid && b.uid && a.uid === b.uid) return false;
    if (String(a.name || '').trim() === String(b.name || '').trim()) return true;
    if (a.pid && b.pid && String(a.pid) === String(b.pid)) return true;
    const ca = (D.PLAYER_BY_NAME && D.PLAYER_BY_NAME[a.name]) || null;
    const cb = (D.PLAYER_BY_NAME && D.PLAYER_BY_NAME[b.name]) || null;
    if (ca && cb && ca.id && ca.id === cb.id) return true;
    return playerKeyOf(a) === playerKeyOf(b);
  }
  // 강화 재료 후보 (v4.0.0): 같은 포지션 · 자기 자신 제외 · 선발 라인업에 없는 카드
  function materialCandidates(st, card) {
    st = st || (CUR && CUR.state); if (!st || !card) return [];
    const pos = card.pos;
    return st.cards.filter(c => c && c.uid !== card.uid && c.pos === pos && !slotOfCard(st, c.uid))
      .sort((a, b) => (effectiveOvr(b, 0) - effectiveOvr(a, 0)) || String(a.name || '').localeCompare(String(b.name || '')));
  }
  // 같은 선수 중복 카드(벤치) — 참고용
  function dupCandidates(st, card) {
    return materialCandidates(st, card).filter(c => samePlayerCard(c, card));
  }
  // 강화 성공률 미리보기 — 재료 카드 OVR(기준 대비)·같은 선수 중복 보너스를 모두 계산
  function enhPreview(card, materialCard) {
    const step = enhStep(card);
    if (!step) return { level: null, chance: 0, baseRate: 0, ovrBonus: 0, dupBonus: 0, reqOvr: 0, matOvr: 0, diff: 0, isDup: false, below: false, max: true };
    if (!materialCard) return { level: step.level, chance: 0, baseRate: step.rate, ovrBonus: 0, dupBonus: 0, reqOvr: step.reqOvr, matOvr: 0, diff: 0, isDup: false, below: false, max: false, noMaterial: true };
    const matOvr = effectiveOvr(materialCard, 0);
    const diff = matOvr - step.reqOvr;
    const ovrBonus = diff >= 0 ? Math.min(ENH_OVR_BONUS_MAX, diff) : Math.max(-(step.rate - ENH_MIN_CHANCE), diff * ENH_BELOW_PENALTY);
    const isDup = samePlayerCard(materialCard, card);
    const dupBonus = isDup ? ENH_DUP_BONUS : 0;
    const chance = clamp(step.rate + ovrBonus + dupBonus, ENH_MIN_CHANCE, 100);
    return { level: step.level, chance, baseRate: step.rate, ovrBonus, dupBonus, reqOvr: step.reqOvr, matOvr, diff, isDup, below: diff < 0, max: false };
  }
  function enhChance(card, materialCard) { return enhPreview(card, materialCard).chance; }
  let enhRollFn = null; // 테스트용 주입(없으면 Math.random)
  function setEnhRoll(fn) { enhRollFn = (typeof fn === 'function') ? fn : null; }
  // 강화 실행: 조건 검증 → 코인 차감 → 재료 카드 소모 → 성공 시 +1, 실패해도 대상 카드는 그대로(안전 강화)
  function enhanceCard(uid, materialUid) {
    const st = state(); if (!st) return { ok: false, err: 'no_state' };
    const card = cardByUid(st, uid); if (!card) return { ok: false, err: 'no_card' };
    const step = enhStep(card); if (!step) return { ok: false, err: 'max' };
    if (!materialUid) return { ok: false, err: 'need_material', needPos: card.pos, reqOvr: step.reqOvr };
    const mat = cardByUid(st, materialUid);
    if (!mat || mat.uid === card.uid) return { ok: false, err: 'bad_material' };
    if (mat.pos !== card.pos) return { ok: false, err: 'bad_position', needPos: card.pos };
    if (slotOfCard(st, mat.uid)) return { ok: false, err: 'material_in_lineup' };
    const cost = step.cost, before = enhOf(card);
    if ((Number(st.won) || 0) < cost) return { ok: false, err: 'no_won', cost, won: Number(st.won) || 0 };
    const pv = enhPreview(card, mat);
    let r = (typeof enhRollFn === 'function') ? Number(enhRollFn()) : Math.random();
    if (!isFinite(r)) r = 0;
    const success = r < 1 && (r * 100) < pv.chance;
    st.won = (Number(st.won) || 0) - cost;
    const matSlot = slotOfCard(st, mat.uid), matName = mat.name, matOvr = pv.matOvr;
    st.cards = st.cards.filter(c => c.uid !== mat.uid);
    if (matSlot) st.lineup[matSlot] = null;
    if (success) card.enh = before + 1;
    save();
    return {
      ok: true, success, before, after: enhOf(card), gain: enhOf(card) - before, baseRate: step.rate, ovrBonus: pv.ovrBonus, dupBonus: pv.dupBonus,
      bonus: pv.ovrBonus + pv.dupBonus, chance: pv.chance, reqOvr: pv.reqOvr, matOvr, diff: pv.diff, below: pv.below,
      dupUsed: pv.isDup, materialUid: mat.uid, materialName: matName, materialPos: mat.pos, materialSlot: matSlot,
      cost, won: st.won, uid: card.uid, name: card.name, nextLevel: step.level
    };
  }

  // ── v3.1.0: 계정 잔액(원) · 전술 설정 · 카드 추가 ──
  function wonOf(st) { st = st || state(); return st ? Math.max(0, Math.round(Number(st.won) || 0)) : 0; }
  function addWon(n) { const st = state(); if (!st) return 0; st.won = Math.max(0, Math.round((Number(st.won) || 0) + Number(n || 0))); save(); return st.won; }
  function spendWon(n) { const st = state(); if (!st) return false; n = Math.round(Number(n) || 0); if ((Number(st.won) || 0) < n) return false; st.won = (Number(st.won) || 0) - n; save(); return true; }
  function addCardToState(card) { const st = state(); if (!st || !card) return null; st.cards.push(card); autoFillLineup(st); save(); return card; }
  function tacticsOf(st) { st = st || state(); return (st && st.tactics) || { off: 'spacing', def: 'man' }; }
  function setTactics(off, def) {
    const st = state(); if (!st) return null; if (!st.tactics) st.tactics = { off: 'spacing', def: 'man' };
    if (off && ['spacing', 'inside', 'highlow', 'corner', 'pnr'].indexOf(off) >= 0) st.tactics.off = off;
    if (def && ['man', 'zone23', 'zone32', 'press'].indexOf(def) >= 0) st.tactics.def = def;
    save(); return st.tactics;
  }

  // ── 온보딩: 대표 선수 카드 1장 + 무료 팩 10장을 우편함으로 ──
  function completeOnboarding(teamAbbr, repIdx) {
    const st = state(); if (!st) return null;
    const t = D.TEAM_BY_ABBR[teamAbbr]; if (!t) return null;
    const reps = repPlayers(teamAbbr); const rp = reps[repIdx] || reps[0]; if (!rp) return null;
    const idx = rp.option - 1;
    st.team = teamAbbr; st.onboarded = true; st.onboardedAt = Date.now();
    st.mailbox = []; st.cards = []; st.lineup = { PG: null, SG: null, SF: null, PF: null, C: null };
    const now = Date.now();
    const card = makeCard({ name: rp.name, pos: rp.pos, num: rp.num, targetOvr: repTargetOvr(teamAbbr, idx), seed: hashStr(teamAbbr + '|rep|' + idx), kind: 'rep', teamAbbr, uid: nextUid(st, 'c') });
    st.mailbox.push({ id: nextUid(st, 'm'), type: 'card', title: '대표 선수 일반카드', sub: rp.option + '옵션 ' + rp.name + ' · ' + rp.pos, card, claimed: false, createdAt: now });
    const packs = genPackRewards(teamAbbr, hashStr(teamAbbr + '|freepacks|v3'));
    packs.forEach((rw, i) => {
      st.mailbox.push({ id: nextUid(st, 'm'), type: 'pack', title: '무료 선수팩 ' + (i + 1) + ' / 10', sub: 'OVR 30~50 선수 1명', reward: rw, claimed: false, createdAt: now + i + 1 });
    });
    save();
    return { team: teamAbbr, rep: rp, card };
  }

  // ── 라인업 ──
  function slotOfCard(st, uid) { for (const p of POS_LIST) if (st.lineup[p] === uid) return p; return null; }
  function lineupCards(st) { return POS_LIST.map(p => cardByUid(st, st.lineup[p])); }
  function starters(st) { return lineupCards(st).filter(Boolean); }
  function autoFillLineup(st) {
    const valid = {}; st.cards.forEach(c => { valid[c.uid] = 1; });
    const used = {};
    // 1) 자연 포지션이 맞는 기존 슬롯은 그대로 유지
    POS_LIST.forEach(p => {
      const u = st.lineup[p];
      if (!u || !valid[u] || used[u]) { st.lineup[p] = null; return; }
      const c = cardByUid(st, u);
      if (c && c.pos === p) used[u] = 1; else st.lineup[p] = null; // 비포지션 배치는 다시 빈 슬롯으로 두고 재배치
    });
    // 2) 빈 슬롯을 같은 포지션 카드 → 없으면 남은 카드 중 최고 OVR로 채운다
    POS_LIST.forEach(pos => {
      if (st.lineup[pos]) return;
      const avail = st.cards.filter(c => !used[c.uid]);
      if (!avail.length) return;
      const same = avail.filter(c => c.pos === pos).sort((a, b) => b.ovr - a.ovr)[0];
      const pick = same || avail.slice().sort((a, b) => b.ovr - a.ovr)[0];
      st.lineup[pos] = pick.uid; used[pick.uid] = 1;
    });
    save();
  }
  function bestLineup(st) {
    const used = {}; const out = { PG: null, SG: null, SF: null, PF: null, C: null };
    POS_LIST.forEach(pos => {
      const c = st.cards.filter(x => x.pos === pos && !used[x.uid]).sort((a, b) => b.ovr - a.ovr)[0];
      if (c) { used[c.uid] = 1; out[pos] = c.uid; }
    });
    st.cards.slice().sort((a, b) => b.ovr - a.ovr).forEach(c => {
      if (used[c.uid]) return;
      const empty = POS_LIST.find(p => !out[p]); if (!empty) return;
      used[c.uid] = 1; out[empty] = c.uid;
    });
    st.lineup = out; save(); return out;
  }
  function assignSlot(st, uid, pos) {
    if (!cardByUid(st, uid) || POS_LIST.indexOf(pos) < 0) return false;
    const oldPos = slotOfCard(st, uid);
    if (oldPos === pos) return true;
    const prev = st.lineup[pos];
    st.lineup[pos] = uid;
    if (oldPos) st.lineup[oldPos] = prev || null;
    save(); return true;
  }
  function benchCard(st, uid) { const p = slotOfCard(st, uid); if (!p) return false; st.lineup[p] = null; save(); return true; }

  // ── 우편함 ──
  function unclaimed(st) { return (st.mailbox || []).filter(m => !m.claimed); }
  function claimedList(st) { return (st.mailbox || []).filter(m => m.claimed).slice().sort((a, b) => (b.claimedAt || 0) - (a.claimedAt || 0)); }
  function claimMail(mailId) {
    const st = state(); if (!st) return null;
    const m = st.mailbox.find(x => x.id === mailId); if (!m || m.claimed) return null;
    let card = null;
    if (m.type === 'card') {
      card = Object.assign({}, m.card, { uid: nextUid(st, 'c') });
      delete card.claimed;
    } else {
      const rw = m.reward || {};
      card = makeCard({ name: rw.name, pos: rw.pos, num: rw.num, targetOvr: rw.targetOvr, seed: rw.seed, kind: 'pack', teamAbbr: st.team, uid: nextUid(st, 'c') });
    }
    card.season = seasonKey(card); // v3.2.0: 시즌 값 없는 우편 카드도 'season'으로
    st.cards.push(card);
    m.claimed = true; m.claimedAt = Date.now(); m.resultUid = card.uid;
    autoFillLineup(st);
    save();
    return { mail: m, card };
  }
  function claimAll() {
    const st = state(); if (!st) return { cards: [], mails: [] };
    const res = { cards: [], mails: [] };
    unclaimed(st).slice().sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)).forEach(m => {
      const r = claimMail(m.id); if (r) { res.cards.push(r.card); res.mails.push(r.mail); }
    });
    return res;
  }

  // ── 3D 엔진 능력치 변환 (카드 세부 능력치 → 엔진이 쓰는 0~99 스케일) ──
  const ENG_POS_H = { PG: 6.1667, SG: 6.4167, SF: 6.6667, PF: 6.8333, C: 7 };
  function engineAttrs(card, synergyBonus) {
    const a = effectiveAttrs(card, synergyBonus); // v3.4.0: 강화 + 시너지가 더해진 사본
    const sc = v => Math.round(clamp(40 + (Number(v) || 0) * 0.75, 40, 99));
    const pos = card.pos || 'SF';
    const hBase = ENG_POS_H[pos] || 6.6667;
    const hJit = ((hashStr(card.name || 'x') % 21) - 10) / 100; // ±0.10ft
    return {
      three: sc(a.three * 0.7 + a.deepThree * 0.3),
      mid: sc(a.midRange),
      layup: sc(a.layup * 0.65 + a.closeShot * 0.35),
      dunk: sc(a.closeShot * 0.55 + a.vertical * 0.45),
      pass: sc(a.pass),
      handle: sc(a.ballHandle),
      def: sc(a.defense),
      reb: sc(a.rebound),
      block: sc(a.block),
      steal: sc(a.steal),
      speed: sc(a.speed * 0.55 + a.acceleration * 0.45),
      // v4.0.0: 개인기 물리용 원시 능력치 — 속력·가속력·민첩성·밸런스(강화+시너지 반영 effectiveAttrs)
      spd: sc(a.speed), acc: sc(a.acceleration), agi: sc(a.agility), bal: sc(a.balance),
      // v4.0.0: 드래그 슛 선택용 — 플로터(floater) · 골밑/훅(close) 능력치
      floater: sc(a.floater * 0.7 + a.closeShot * 0.3), close: sc(a.closeShot),
      ft: sc(a.freeThrow !== undefined ? a.freeThrow : ((a.midRange + a.three) / 2)),
      // v3.2.0: 시즌 카드에 실제 키(cm, card.h)가 있으면 피트로 환산해 그대로 쓴다 (1ft = 30.48cm)
      height: (card.h !== undefined && card.h !== null && isFinite(Number(card.h)) && Number(card.h) > 0)
        ? Number(card.h) / 30.48
        : Math.round((hBase + hJit) * 10000) / 10000
    };
  }
  function enginePlayer(card, slotPos, idx, synergyBonus) {
    const syn = Math.max(0, Math.round(Number(synergyBonus) || 0));
    return {
      name: card.name, ovr: effectiveOvr(card, syn), pos: slotPos || card.pos, attrs: engineAttrs(card, syn), number: card.num,
      enh: enhOf(card), synergy: syn, stars: cardStars(card),
      look: null, prof: D.profileFor(card.name) || null, faceUrl: null
    };
  }
  function myTeamEngine(st) {
    st = st || state(); if (!st || !st.team) return null;
    const t = D.TEAM_BY_ABBR[st.team]; if (!t) return null;
    const synMap = synergyMapOf(st);
    const startersArr = []; const used = {};
    POS_LIST.forEach(pos => { const c = cardByUid(st, st.lineup[pos]); if (c) { used[c.uid] = 1; startersArr.push(enginePlayer(c, pos, undefined, synMap[cardTeam(c)] || 0)); } });
    const bench = st.cards.filter(c => !used[c.uid]).sort((a, b) => effectiveOvr(b) - effectiveOvr(a)).slice(0, 5).map((c, i) => enginePlayer(c, c.pos, 5 + i, 0));
    const ovr = startersArr.length ? Math.round(startersArr.reduce((s, p) => s + p.ovr, 0) / startersArr.length) : 0;
    return { abbr: t.abbr, name: t.city + ' ' + t.name, colors: { c1: t.c1, c2: t.c2 }, ovr, players: startersArr.concat(bench) };
  }
  function teamOvrOfCards(cards) { if (!cards || !cards.length) return 0; return Math.round(cards.reduce((s, c) => s + c.ovr, 0) / cards.length); }
  function netSnapshot(st) {
    const tm = myTeamEngine(st); if (!tm) return null;
    return { abbr: tm.abbr, name: tm.name, colors: tm.colors, ovr: tm.ovr, players: tm.players };
  }

  global.NBA2K_CARD = {
    ATTR_GROUPS, ATTR_KEYS, ATTR_NAME, POS_LIST, POS_KR, ARCHETYPES,
    SEASONS, seasonKey, seasonOf, seasonName, seasonBgUrl, cardStyle, cardStars, starStr, starsHtml,
    ovrOf, ovrMean, genAttrs, makeCard, aiRoster, aiTargetOvr, tierOf, logoHtml,
    repPlayers, repTargetOvr, genPackRewards, hasFaceOn,
    state, setAccount, accId, save, isFresh, pullCloud, cloudPushNow, nextUid, cardByUid, lineupCards, starters, slotOfCard,
    completeOnboarding, autoFillLineup, bestLineup, assignSlot, benchCard,
    unclaimed, claimedList, claimMail, claimAll,
    wonOf, addWon, spendWon, addCardToState, tacticsOf, setTactics,
    engineAttrs, enginePlayer, myTeamEngine, teamOvrOfCards, netSnapshot, hashStr,
    ENH_MAX, ENH_STEPS, ENH_DUP_BONUS, ENH_OVR_BONUS_MAX, ENH_BELOW_PENALTY, ENH_MIN_CHANCE, SYNERGY_BONUS, enhOf, enhStep, enhChance, enhPreview, enhanceCard, setEnhRoll, materialCandidates, dupCandidates, samePlayerCard, playerKeyOf,
    effectiveAttrs, effectiveOvr, calcTeamSynergy, synergyMapOf, cardTeam, normTeam, rosterTeamAbbr, synBonusOfCount
  };
})(window);
