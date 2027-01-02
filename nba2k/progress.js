/* NBA 2K27 Web v3.5.0 — progress.js
 * 계정별 진행도: 리그 일일 보상(한국 시간 하루 10경기 → 랜덤 코인 · 리그 레벨별 확률표) ·
 * 자동 진행 일일 1,000원 한도 · 업적(직접플레이 누적 득점·한 선수 최다 득점·자동진행 경기 수·리그 우승·
 * 정규시즌 MVP·플레이오프 라운드 MVP·파이널 MVP(파엠) 등) + 원(₩) 보상 수령 ·
 * 리그 레벨(우승 시 +1) / 상대 29개 팀 능력치 보너스 · 내 팀 누적 어워드 기록
 */
(function (global) {
  'use strict';
  const APP = global.NBA2K_APP; if (!APP) return;
  const D = APP.D, SFX = APP.SFX;
  const { $, $$, esc, fmt, clamp } = APP;
  const CARD = () => global.NBA2K_CARD;

  const AUTO_DAILY_CAP = 1000;     // 자동 진행으로 얻을 수 있는 원 — 하루 최대 1,000원
  const AUTO_PER_GAME = 10;        // 자동 진행 경기당 10원 (기존 규칙 유지)
  const DAILY_GOAL = 10;           // 리그 일일 보상: 하루 10경기
  const AI_BONUS_PER_LEVEL = 3;    // 리그 레벨 1오를 때마다 상대 29개 팀 OVR +3
  const AI_BONUS_MAX = 18;         // 상한 (+18)
  const LEVEL_MAX = 50;

  // ── 리그 레벨별 일일 보상 확률표 (등급 확률 합계 100%) ──
  //  레벨이 오를수록 최소/최대 코인과 희귀·대박 확률이 상향된다.
  const DAILY_TABLE = {
    1: [{ key: 'common', name: '일반', min: 100, max: 200, pct: 60 }, { key: 'rare', name: '고급', min: 250, max: 400, pct: 30 }, { key: 'epic', name: '희귀', min: 500, max: 800, pct: 10 }],
    2: [{ key: 'common', name: '일반', min: 150, max: 250, pct: 45 }, { key: 'rare', name: '고급', min: 300, max: 500, pct: 38 }, { key: 'epic', name: '희귀', min: 600, max: 1000, pct: 15 }, { key: 'jackpot', name: '대박', min: 1200, max: 1800, pct: 2 }],
    3: [{ key: 'common', name: '일반', min: 180, max: 280, pct: 38 }, { key: 'rare', name: '고급', min: 330, max: 560, pct: 40 }, { key: 'epic', name: '희귀', min: 650, max: 1100, pct: 18 }, { key: 'jackpot', name: '대박', min: 1300, max: 2000, pct: 4 }],
    4: [{ key: 'common', name: '일반', min: 200, max: 300, pct: 32 }, { key: 'rare', name: '고급', min: 360, max: 620, pct: 40 }, { key: 'epic', name: '희귀', min: 700, max: 1200, pct: 21 }, { key: 'jackpot', name: '대박', min: 1400, max: 2200, pct: 7 }],
    5: [{ key: 'common', name: '일반', min: 220, max: 330, pct: 27 }, { key: 'rare', name: '고급', min: 400, max: 680, pct: 40 }, { key: 'epic', name: '희귀', min: 750, max: 1300, pct: 23 }, { key: 'jackpot', name: '대박', min: 1500, max: 2400, pct: 10 }],
    6: [{ key: 'common', name: '일반', min: 240, max: 360, pct: 22 }, { key: 'rare', name: '고급', min: 430, max: 740, pct: 40 }, { key: 'epic', name: '희귀', min: 800, max: 1400, pct: 25 }, { key: 'jackpot', name: '대박', min: 1600, max: 2600, pct: 13 }],
    7: [{ key: 'common', name: '일반', min: 260, max: 400, pct: 18 }, { key: 'rare', name: '고급', min: 460, max: 800, pct: 40 }, { key: 'epic', name: '희귀', min: 850, max: 1500, pct: 27 }, { key: 'jackpot', name: '대박', min: 1700, max: 2800, pct: 15 }],
    8: [{ key: 'common', name: '일반', min: 280, max: 440, pct: 15 }, { key: 'rare', name: '고급', min: 500, max: 860, pct: 40 }, { key: 'epic', name: '희귀', min: 900, max: 1600, pct: 28 }, { key: 'jackpot', name: '대박', min: 1800, max: 3000, pct: 17 }],
    9: [{ key: 'common', name: '일반', min: 300, max: 480, pct: 12 }, { key: 'rare', name: '고급', min: 540, max: 920, pct: 40 }, { key: 'epic', name: '희귀', min: 950, max: 1700, pct: 29 }, { key: 'jackpot', name: '대박', min: 1900, max: 3200, pct: 19 }],
    10: [{ key: 'common', name: '일반', min: 320, max: 520, pct: 10 }, { key: 'rare', name: '고급', min: 580, max: 980, pct: 40 }, { key: 'epic', name: '희귀', min: 1000, max: 1800, pct: 30 }, { key: 'jackpot', name: '대박', min: 2000, max: 3400, pct: 20 }]
  };
  const GRADE_COLOR = { common: '#8fa3bd', rare: '#4ea1ff', epic: '#b07cff', jackpot: '#ffc84a' };

  // ── 시간 (한국 시간 Asia/Seoul — DST 없음, UTC+9 고정) ──
  let NOW_FN = null;
  function now() { return NOW_FN ? NOW_FN() : Date.now(); }
  function todayKey(ts) { const d = new Date((ts === undefined ? now() : ts) + 9 * 3600 * 1000); return d.toISOString().slice(0, 10); }
  function dateLabel(key) { const p = String(key || '').split('-'); return p.length === 3 ? (p[0] + '.' + p[1] + '.' + p[2]) : key; }

  // ── 계정 상태 확보 ──
  function daily(st) {
    st = st || CARD().state(); if (!st) return { date: '', lgGames: 0, autoWon: 0, claim: false, claimAmt: 0, claimGrade: '', claimKey: '' };
    if (!st.daily || typeof st.daily !== 'object') st.daily = {};
    const d = st.daily; const t = todayKey();
    if (d.date !== t) { d.date = t; d.lgGames = 0; d.autoWon = 0; d.claim = false; d.claimAmt = 0; d.claimGrade = ''; d.claimKey = ''; d.claimedAt = 0; }
    d.lgGames = Math.max(0, Math.round(Number(d.lgGames) || 0));
    d.autoWon = Math.max(0, Math.min(AUTO_DAILY_CAP, Math.round(Number(d.autoWon) || 0)));
    d.claim = !!d.claim; d.claimAmt = Math.max(0, Math.round(Number(d.claimAmt) || 0)); d.claimGrade = d.claimGrade || '';
    return d;
  }
  const ACH_KEYS = ['directPoints', 'bestPlayerPts', 'autoGames', 'championships', 'playoffs', 'friendGames', 'seasonMvps', 'roundMvps', 'finalsMvps'];
  function ach(st) {
    st = st || CARD().state(); if (!st) return null;
    if (!st.ach || typeof st.ach !== 'object') st.ach = {};
    const a = st.ach;
    ACH_KEYS.forEach(k => { if (typeof a[k] !== 'number' || !isFinite(a[k]) || a[k] < 0) a[k] = 0; });
    if (!a.claimed || typeof a.claimed !== 'object') a.claimed = {};
    return a;
  }
  function level(st) { st = st || CARD().state(); const l = Math.round(Number(st && st.leagueLevel) || 1); return Math.max(1, Math.min(LEVEL_MAX, l)); }
  function aiBonus(st) { return Math.min(AI_BONUS_MAX, (level(st) - 1) * AI_BONUS_PER_LEVEL); }
  function levelOfTable(lv) { return Math.max(1, Math.min(10, Math.round(Number(lv) || 1))); }

  // ── 자동 진행 일일 한도 (경기당 10원, 하루 최대 1,000원) ──
  function autoWonRemain(st) { return Math.max(0, AUTO_DAILY_CAP - daily(st).autoWon); }
  function grantAutoWon() {
    const st = CARD().state(); if (!st) return { give: 0, total: 0, cap: AUTO_DAILY_CAP };
    const d = daily(st);
    const give = Math.max(0, Math.min(AUTO_PER_GAME, AUTO_DAILY_CAP - d.autoWon));
    if (give > 0) { d.autoWon = Math.min(AUTO_DAILY_CAP, d.autoWon + give); CARD().addWon(give); }
    return { give, total: d.autoWon, cap: AUTO_DAILY_CAP };
  }
  function autoWonText(g) {
    if (!g) return '';
    if (g.give >= AUTO_PER_GAME) return ' · +' + AUTO_PER_GAME + '원';
    if (g.give > 0) return ' · +' + g.give + '원 (일일 자동진행 보상 한도 — 오늘 ' + fmt(g.total) + ' / ' + fmt(g.cap) + '원)';
    return ' · 오늘 자동진행 보상 ' + fmt(g.cap) + '원 한도 도달 (추가 지급 없음)';
  }

  // ── 경기 기록 훅 ──
  function onLeagueGame() {          // 리그 경기 1경기 완료 (직접·자동·전환 모두)
    const st = CARD().state(); if (!st) return null;
    const d = daily(st); d.lgGames = Math.min(9999, d.lgGames + 1); return d;
  }
  function onAutoGame() {            // 자동 진행으로 마친 리그 경기 (업적: 자동 진행 경기 수)
    const st = CARD().state(); if (!st) return null;
    const a = ach(st); a.autoGames++; return a;
  }
  function recordManualGame(myScore, boxHome) {   // 직접 플레이 1경기 종료 (리그 직접 / 친구 매치 호스트)
    const st = CARD().state(); if (!st) return null;
    const a = ach(st);
    const pts = Math.max(0, Math.round(Number(myScore) || 0));
    a.directPoints += pts;
    let best = 0; (boxHome || []).forEach(p => { const v = Math.max(0, Math.round(Number(p && p.pts) || 0)); if (v > best) best = v; });
    const newBest = best > a.bestPlayerPts; if (newBest) a.bestPlayerPts = best;
    CARD().save();
    return { points: pts, best, newBest };
  }
  function addDirectPoints(pts) {    // 직접 플레이 도중 자동 전환 — 이미 손으로 넣은 점수만 직접플레이 득점에 합산
    const st = CARD().state(); if (!st) return 0;
    const p = Math.max(0, Math.round(Number(pts) || 0)); if (p > 0) { ach(st).directPoints += p; CARD().save(); }
    return p;
  }
  function onFriendGame() {
    const st = CARD().state(); if (!st) return null;
    const a = ach(st); a.friendGames++; return a;
  }
  // 시즌 마일스톤: 플레이오프 진출 / 우승(리그 레벨 +1) / v3.5.0 어워드(정규시즌 MVP · 라운드 MVP · 파엠) 업적 카운트
  function checkLeague(lg) {
    const st = CARD().state(); const out = { newPlayoffs: false, newChamp: false, level: level(st), newAwards: 0, newSeasonMvp: false, newRoundMvp: false, newFinalsMvp: false };
    if (!st || !lg) return out;
    const a = ach(st);
    if (lg.playoffs && lg.poSeeds) {
      const tm = D.TEAM_BY_ABBR[lg.my]; const arr = tm && lg.poSeeds[tm.conf];
      if (arr && arr.indexOf(lg.my) >= 0 && !lg.poAwarded) { lg.poAwarded = true; a.playoffs++; out.newPlayoffs = true; }
    }
    if (lg.phase === 'done' && lg.champion && lg.champion === lg.my && !lg.champAwarded) {
      lg.champAwarded = true; a.championships++;
      const before = level(st); st.leagueLevel = Math.min(LEVEL_MAX, before + 1);
      lg.lvAfterWin = st.leagueLevel; out.newChamp = true; out.level = st.leagueLevel; out.before = before;
    }
    // v3.5.0: 어워드 업적 — 내 팀(isMyTeam) 선수가 받은 수상만 한 번씩 카운트한다 (중복 방지는 각 수상의 counted 플래그)
    const aw = lg.awards && typeof lg.awards === 'object' ? lg.awards : null;
    if (aw) {
      if (aw.seasonMvp && aw.seasonMvp.isMyTeam && !aw.seasonMvpCounted) { aw.seasonMvpCounted = true; a.seasonMvps++; out.newSeasonMvp = true; out.newAwards++; }
      if (Array.isArray(aw.roundMvps)) aw.roundMvps.forEach(r => {
        if (r && r.mvp && r.mvp.isMyTeam && !r.counted) { r.counted = true; a.roundMvps++; out.newRoundMvp = true; out.newAwards++; }
      });
      if (aw.finalsMvp && aw.finalsMvp.isMyTeam && !aw.finalsMvpCounted) { aw.finalsMvpCounted = true; a.finalsMvps++; out.newFinalsMvp = true; out.newAwards++; }
    }
    if (out.newPlayoffs || out.newChamp || out.newAwards) CARD().save();
    return out;
  }

  // ── 리그 일일 보상 (하루 10경기 → 랜덤 코인) ──
  function dailyTable(lv) { return DAILY_TABLE[levelOfTable(lv === undefined ? level() : lv)]; }
  function tableText(lv) { return dailyTable(lv).map(g => g.name + ' ' + fmt(g.min) + '~' + fmt(g.max) + '원 ' + g.pct + '%').join(' · '); }
  function tableExpect(lv) { return dailyTable(lv).reduce((s, g) => s + g.pct / 100 * ((g.min + g.max) / 2), 0); }
  function rollDaily(lv, rnd) {
    rnd = rnd || Math.random; const table = dailyTable(lv);
    const r = rnd() * 100; let acc = 0; let pick = table[table.length - 1];
    for (const g of table) { acc += g.pct; if (r < acc) { pick = g; break; } }
    const amount = clamp(pick.min + Math.floor(rnd() * (pick.max - pick.min + 1)), pick.min, pick.max);
    return { key: pick.key, name: pick.name, min: pick.min, max: pick.max, pct: pick.pct, color: GRADE_COLOR[pick.key] || '#8fa3bd', amount };
  }
  function canClaimDaily(st) { const d = daily(st); return !d.claim && d.lgGames >= DAILY_GOAL; }
  function claimDaily() {
    const st = CARD().state(); if (!st) return null;
    const d = daily(st); if (d.claim || d.lgGames < DAILY_GOAL) return null;
    const r = rollDaily(level(st));
    d.claim = true; d.claimAmt = r.amount; d.claimGrade = r.name; d.claimKey = r.key; d.claimedAt = now();
    CARD().addWon(r.amount);
    return r;
  }

  // ── 업적 정의 (핵심 4종이 맨 위) ──
  const ACH_GROUPS = [
    { key: 'direct', icon: '🏀', title: '직접 플레이 누적 득점', desc: '리그 직접 플레이와 친구 매치에서 내 팀이 넣은 점수를 모두 합산합니다.', unit: '점', get: a => a.directPoints,
      tiers: [{ t: 20, r: 100 }, { t: 100, r: 200 }, { t: 300, r: 400 }, { t: 500, r: 700 }, { t: 1000, r: 1200 }] },
    { key: 'star', icon: '⭐', title: '한 선수 득점', desc: '한 경기에서 내 팀 선수 한 명이 넣은 최다 득점입니다.', unit: '점', get: a => a.bestPlayerPts,
      tiers: [{ t: 15, r: 100 }, { t: 25, r: 250 }, { t: 35, r: 500 }, { t: 50, r: 1200 }] },
    { key: 'auto', icon: '⏩', title: '자동 진행 경기 수', desc: '리그에서 자동 진행으로 마친 경기 수입니다.', unit: '경기', get: a => a.autoGames,
      tiers: [{ t: 10, r: 100 }, { t: 50, r: 300 }, { t: 100, r: 500 }, { t: 250, r: 1000 }, { t: 500, r: 2000 }] },
    { key: 'champ', icon: '🏆', title: '리그 우승', desc: '플레이오프를 뚫고 NBA 파이널 챔피언에 오른 횟수입니다.', unit: '회', get: a => a.championships,
      tiers: [{ t: 1, r: 500 }, { t: 2, r: 1000 }, { t: 3, r: 2000 }, { t: 5, r: 3000 }] },
    { key: 'seasonMvp', icon: '🏆', title: '정규시즌 MVP', desc: '내 팀 선수가 정규시즌 MVP에 선정된 횟수입니다. (정규시즌 82경기 전체 30팀 개인 기록 종합 스코어 기준)', unit: '회', get: a => a.seasonMvps,
      tiers: [{ t: 1, r: 400 }, { t: 2, r: 800 }, { t: 3, r: 1500 }, { t: 5, r: 2500 }] },
    { key: 'roundMvp', icon: '🏅', title: '플레이오프 라운드 MVP', desc: '내 팀 선수가 플레이오프 각 라운드(1R·준결승·컨결·파이널) 시리즈 MVP에 선정된 횟수입니다.', unit: '회', get: a => a.roundMvps,
      tiers: [{ t: 1, r: 200 }, { t: 4, r: 500 }, { t: 8, r: 1000 }, { t: 12, r: 2000 }] },
    { key: 'finalsMvp', icon: '👑', title: '파이널 MVP (파엠)', desc: '내 팀 선수가 NBA 파이널 MVP(파엠)에 선정된 횟수입니다.', unit: '회', get: a => a.finalsMvps,
      tiers: [{ t: 1, r: 600 }, { t: 2, r: 1200 }, { t: 3, r: 2000 }, { t: 5, r: 3500 }] },
    { key: 'playoff', icon: '📈', title: '플레이오프 진출', desc: '정규시즌을 마치고 플레이오프(플레이인 포함)에 진출합니다.', unit: '회', get: a => a.playoffs,
      tiers: [{ t: 1, r: 300 }] },
    { key: 'friend', icon: '👥', title: '친구와 매치', desc: '친구와 실시간 매치를 1경기 치릅니다.', unit: '경기', get: a => a.friendGames,
      tiers: [{ t: 1, r: 200 }] }
  ];
  function tierId(g, t) { return g.key + '_' + t; }
  function achState(st) {
    st = st || CARD().state(); const a = ach(st);
    return ACH_GROUPS.map(g => {
      const cur = a ? Number(g.get(a) || 0) : 0;
      const tiers = g.tiers.map(t => {
        const id = tierId(g, t.t); const claimed = !!(a && a.claimed[id]);
        return { id, t: t.t, r: t.r, cur, claimed, done: cur >= t.t, claimable: cur >= t.t && !claimed, pct: clamp(t.t ? cur / t.t * 100 : 0, 0, 100) };
      });
      const next = tiers.find(x => !x.claimed) || null;
      return { key: g.key, icon: g.icon, title: g.title, desc: g.desc, unit: g.unit, cur, max: g.tiers[g.tiers.length - 1].t, tiers, next };
    });
  }
  function claimableList(st) {
    const out = []; achState(st).forEach(g => g.tiers.forEach(x => { if (x.claimable) out.push(x); })); return out;
  }
  function claimableCount(st) { return claimableList(st).length; }
  function claimableTotal(st) { return claimableList(st).reduce((s, x) => s + x.r, 0); }
  function claimAch(id) {
    const st = CARD().state(); if (!st) return null;
    let hit = null;
    achState(st).forEach(g => g.tiers.forEach(x => { if (x.id === id && x.claimable) hit = x; }));
    if (!hit) return null;
    const a = ach(st); a.claimed[id] = now(); CARD().addWon(hit.r);
    return { id, reward: hit.r };
  }
  function claimAllAch() {
    const st = CARD().state(); if (!st) return { count: 0, total: 0 };
    const list = claimableList(st); if (!list.length) return { count: 0, total: 0 };
    const a = ach(st); let total = 0; const ids = [];
    list.forEach(x => { a.claimed[x.id] = now(); total += x.r; ids.push(x.id); });
    CARD().addWon(total);
    return { count: list.length, total, ids };
  }

  // ────────────────────────── UI: 업적 화면 ──────────────────────────
  function achCardHtml(g) {
    const next = g.next;
    const head = next ? ('다음 목표 ' + fmt(next.t) + g.unit + ' · 보상 +' + fmt(next.r) + '원') : '모든 단계 달성 🎉';
    return `<div class="card ach-cat ${g.tiers.some(x => x.claimable) ? 'has-claim' : ''}" data-achcat="${g.key}">
      <div class="ach-ch">
        <div class="ach-ico">${g.icon}</div>
        <div class="ach-ct"><b>${esc(g.title)}</b><span>${esc(g.desc)}</span></div>
        <div class="ach-cur"><b>${fmt(g.cur)}</b><small>${esc(g.unit)}</small><em>${esc(head)}</em></div>
      </div>
      <div class="ach-tiers">${g.tiers.map(x => `<div class="ach-tier ${x.claimable ? 'can' : (x.claimed ? 'done' : (x.done ? 'ready' : 'lock'))}">
          <div class="at-goal"><b>${fmt(x.t)}${esc(g.unit)}</b><span>+${fmt(x.r)}원</span></div>
          <div class="at-mid"><div class="at-bar"><i style="width:${x.pct.toFixed(1)}%"></i></div><small>${fmt(Math.min(x.cur, x.t))} / ${fmt(x.t)}</small></div>
          ${x.claimed ? '<span class="at-state">받음 ✓</span>' : (x.done ? `<button class="btn sm good at-claim" type="button" data-claim="${x.id}">받기</button>` : `<span class="at-state wait">진행 중</span>`)}
        </div>`).join('')}</div>
    </div>`;
  }
  // ── v3.5.0: 업적 화면 — 내 팀이 받은 누적 어워드 기록 (정규시즌 MVP · 라운드 MVP · 파엠) ──
  function f1p(v) { return (Math.round((Number(v) || 0) * 10) / 10).toFixed(1); }
  function awardHistoryHtml(st) {
    st = st || CARD().state(); if (!st) return '';
    const a = ach(st);
    const hist = Array.isArray(st.awardHistory) ? st.awardHistory : [];
    const rows = [];
    hist.forEach(h => {
      if (!h) return;
      const sea = h.season;
      const line = m => (m.fallback ? '시리즈 기록 없음' : (f1p(m.pts) + '점 ' + f1p(m.reb) + '리바 ' + f1p(m.ast) + '어시'));
      if (h.seasonMvp && h.seasonMvp.isMyTeam) rows.push({ sea, kind: '🏆 정규시즌 MVP', mvp: h.seasonMvp, det: line(h.seasonMvp) });
      (h.roundMvps || []).forEach(r => { if (r && r.mvp && r.mvp.isMyTeam && r.round !== 4) rows.push({ sea, kind: '🏅 ' + (r.label || '라운드 MVP'), mvp: r.mvp, det: line(r.mvp) }); });
      if (h.finalsMvp && h.finalsMvp.isMyTeam) rows.push({ sea, kind: '👑 파이널 MVP (파엠)', mvp: h.finalsMvp, det: line(h.finalsMvp) });
      else { const fin = (h.roundMvps || []).find(r => r && r.round === 4 && r.mvp && r.mvp.isMyTeam); if (fin) rows.push({ sea, kind: '👑 파이널 MVP (파엠)', mvp: fin.mvp, det: line(fin.mvp) }); }
    });
    rows.sort((x, y) => (Number(y.sea) || 0) - (Number(x.sea) || 0));
    const shown = rows.slice(0, 12);
    return `<div class="card awh-card">
      <div class="ach-ch"><div class="ach-ico">🏆</div><div class="ach-ct"><b>내 팀 어워드 기록</b><span>내 팀 선수가 받은 정규시즌 MVP · 플레이오프 라운드 MVP · 파이널 MVP(파엠) 누적 기록입니다. 최근 12건 표시</span></div></div>
      <div class="awh-sum">
        <span class="awh-pill">🏆 정규시즌 MVP <b>${fmt(a.seasonMvps)}회</b></span>
        <span class="awh-pill">🏅 라운드 MVP <b>${fmt(a.roundMvps)}회</b></span>
        <span class="awh-pill">👑 파엠 <b>${fmt(a.finalsMvps)}회</b></span>
      </div>
      ${shown.length ? `<div class="aw-list">${shown.map(x => `<div class="awh-row"><span class="awh-sea">${esc(x.sea)}시즌</span><span class="awh-k">${x.kind}</span><b>${esc(x.mvp.name)}</b><small>${esc(x.mvp.team || '')} · ${esc(x.det)}</small></div>`).join('')}</div>` : '<p class="aw-empty">아직 내 팀 선수가 받은 어워드가 없습니다. 정규시즌 MVP · 플레이오프 라운드 MVP · 파엠을 받으면 여기에 기록됩니다.</p>'}
    </div>`;
  }
  function renderAchievements() {
    const el = $('#view-achievements'); if (!el) return;
    const st = CARD().state(); if (!st || !st.team) return;
    const list = achState(st); const canN = claimableCount(st); const canT = claimableTotal(st);
    const lv = level(st); const bonus = aiBonus(st);
    el.innerHTML = `
      <div class="win-head">
        <div><div class="kick">ACHIEVEMENTS · 업적</div><h1>🏆 업적</h1>
          <p>직접 플레이 누적 득점 · 한 선수 최다 득점 · 자동 진행 경기 수 · 리그 우승 · 정규시즌 MVP · 플레이오프 라운드 MVP · 파이널 MVP(파엠)로 목표를 달성하면 <b>원(₩) 보상</b>을 받을 수 있습니다. 직접 플레이는 개인 순위·박스스코어에는 들어가지 않지만, 업적 기록에는 그대로 집계됩니다.</p></div>
        <div class="mt-badge ach-sum" style="--c1:#ffc84a;--c2:#e0a33a">
          <div class="ach-sum-ico">${canN ? '🎁' : '✅'}</div>
          <div><b>받을 보상 ${canN}개</b><span>합계 <strong>${fmt(canT)}원</strong> · 리그 Lv.${lv} · 상대 팀 OVR +${bonus}</span></div>
        </div>
      </div>
      <div class="ach-bar2">
        <span class="small muted">달성한 업적을 받으면 바로 보유 원에 더해집니다. (일일 자동진행 1,000원 한도와 무관)</span>
        <button class="btn ${canN ? 'good' : 'ghost'} ach-all" id="achClaimAll" type="button" ${canN ? '' : 'disabled'}>🎁 모두 받기${canN ? ' (+' + fmt(canT) + '원)' : ''}</button>
      </div>
      ${awardHistoryHtml(st)}
      <div class="ach-list">${list.map(achCardHtml).join('')}</div>`;
    $$('#view-achievements [data-claim]').forEach(b => b.addEventListener('click', () => {
      const r = claimAch(b.dataset.claim); if (!r) return;
      SFX.good(); APP.toastGlobal('업적 보상 +' + fmt(r.reward) + '원을 받았습니다!');
      renderAchievements(); APP.renderTop(); APP.updateAchBadge && APP.updateAchBadge();
    }));
    const all = $('#achClaimAll'); if (all) all.addEventListener('click', () => {
      const r = claimAllAch(); if (!r.count) return;
      SFX.good(); APP.toastGlobal('업적 보상 ' + r.count + '개 · +' + fmt(r.total) + '원을 받았습니다!');
      renderAchievements(); APP.renderTop(); APP.updateAchBadge && APP.updateAchBadge();
    });
  }

  // ────────────────────────── UI: 리그 진행 카드 (일일 보상 · 자동진행 한도 · 레벨) ──────────────────────────
  function oddsChipsHtml(lv) {
    return dailyTable(lv).map(g => `<span class="dly-chip" style="--dc:${GRADE_COLOR[g.key] || '#8fa3bd'}"><b>${esc(g.name)}</b> ${fmt(g.min)}~${fmt(g.max)}원 <em>${g.pct}%</em></span>`).join('');
  }
  function leagueProgressHtml(lg, st) {
    st = st || CARD().state(); if (!st) return '';
    const d = daily(st); const lv = level(st); const bonus = aiBonus(st);
    const games = Math.min(DAILY_GOAL, d.lgGames); const gp = games / DAILY_GOAL * 100;
    const ap = d.autoWon / AUTO_DAILY_CAP * 100;
    const canN = claimableCount(st);
    let btn;
    if (d.claim) btn = `<em class="lp-done">오늘 수령 완료 · ${esc(d.claimGrade)} +${fmt(d.claimAmt)}원</em>`;
    else if (d.lgGames >= DAILY_GOAL) btn = `<button class="btn sm good lp-claim" id="lgDailyClaim" type="button">🎁 오늘 일일 보상 받기</button>`;
    else btn = `<button class="btn sm ghost" id="lgDailyClaim" type="button" disabled>10경기까지 ${DAILY_GOAL - d.lgGames}경기 남음</button>`;
    return `<div class="card lg-prog" id="lgProg">
      <div class="lp-top">
        <div class="lp-lv"><span class="lp-k">리그 레벨</span><b>Lv.${lv}</b><em>상대 29개 팀 능력치 +${bonus}</em></div>
        <div class="lp-lv-rule small muted">시즌 우승 시 리그 레벨 +1 · 상대 팀 능력치 +${AI_BONUS_PER_LEVEL} (최대 +${AI_BONUS_MAX}) · 우승하지 못하면 유지</div>
        <button class="btn sm ghost lp-ach" id="lgGoAch" type="button">🏆 업적${canN ? ' <i class="lp-dot">' + canN + '</i>' : ''}</button>
      </div>
      <div class="lp-rows">
        <div class="lp-row">
          <div class="lp-rh"><b>🎁 오늘 일일 보상</b><span>오늘 리그 10경기(직접+자동) 달성 시 랜덤 코인 · 하루 1회 · 자동진행 1,000원 한도와 별도</span></div>
          <div class="lp-bar dly"><i style="width:${gp.toFixed(1)}%"></i></div>
          <div class="lp-rf"><span>오늘 일일 보상: <b>${games} / ${DAILY_GOAL}경기</b> <small class="muted">(${dateLabel(d.date)} ${d.lgGames}경기 완료)</small></span>${btn}</div>
        </div>
        <div class="lp-row">
          <div class="lp-rh"><b>⏩ 오늘 자동진행 보상</b><span>자동 진행 경기당 10원 · 하루 최대 ${fmt(AUTO_DAILY_CAP)}원 (한국 시간 자정 초기화)</span></div>
          <div class="lp-bar auto"><i style="width:${ap.toFixed(1)}%"></i></div>
          <div class="lp-rf"><span>오늘 자동진행 보상: <b>${fmt(d.autoWon)} / ${fmt(AUTO_DAILY_CAP)}원</b></span>${d.autoWon >= AUTO_DAILY_CAP ? '<em class="lp-done">오늘 한도 도달</em>' : '<span class="lp-remain small muted">남은 한도 ' + fmt(AUTO_DAILY_CAP - d.autoWon) + '원</span>'}</div>
        </div>
      </div>
      <div class="lp-odds"><span class="lp-ok">Lv.${levelOfTable(lv)} 일일 보상 확률</span>${oddsChipsHtml(lv)}</div>
    </div>`;
  }
  function bindLeagueProgress(redraw) {
    const b = $('#lgDailyClaim'); if (b) b.addEventListener('click', () => {
      if (b.disabled) return;
      const r = claimDaily(); if (!r) { APP.toastGlobal('아직 오늘 리그 10경기를 채우지 못했습니다'); return; }
      SFX.good(); APP.renderTop(); APP.updateAchBadge && APP.updateAchBadge();
      openDailyResult(r);
      if (typeof redraw === 'function') redraw();
    });
    const g = $('#lgGoAch'); if (g) g.addEventListener('click', () => { SFX.ui(); APP.setView('achievements'); });
  }
  function openDailyResult(r) {
    const st = CARD().state(); const lv = level(st);
    const body = `<div class="dly-result" style="--dc:${r.color}">
        <div class="dr-glow"></div>
        <div class="dr-kicker">오늘의 리그 일일 보상 · 하루 ${DAILY_GOAL}경기 달성</div>
        <div class="dr-grade">${esc(r.name)}</div>
        <div class="dr-amt">+<b>${fmt(r.amount)}</b>원</div>
        <div class="dr-meta">${esc(r.name)} 등급 (${fmt(r.min)}~${fmt(r.max)}원 · 확률 ${r.pct}%) · 리그 Lv.${lv}</div>
        <div class="dr-bal">보유 금액 <b>${fmt(CARD().wonOf(st))}원</b></div>
        <div class="dr-note">내일 다시 리그 ${DAILY_GOAL}경기를 채우면 새 보상을 받을 수 있습니다. 리그 레벨이 오를수록 더 좋은 등급이 나올 확률이 올라갑니다.</div>
      </div>`;
    APP.modal('🎁 리그 일일 보상', body, '<button class="btn good" data-close="1" type="button">확인</button>', () => {
      if (APP.S.view === 'league' && global.NBA2K_LEAGUE) global.NBA2K_LEAGUE.renderLeague();
      else if (APP.S.view === 'achievements') renderAchievements();
    });
  }

  APP.modes.achievements = renderAchievements;
  global.NBA2K_PROGRESS = {
    AUTO_DAILY_CAP, AUTO_PER_GAME, DAILY_GOAL, AI_BONUS_PER_LEVEL, AI_BONUS_MAX, LEVEL_MAX, DAILY_TABLE, ACH_GROUPS,
    todayKey, dateLabel, daily, ach, level, aiBonus, autoWonRemain, grantAutoWon, autoWonText,
    onLeagueGame, onAutoGame, recordManualGame, addDirectPoints, onFriendGame, checkLeague,
    dailyTable, tableText, tableExpect, rollDaily, canClaimDaily, claimDaily,
    achState, claimableList, claimableCount, claimableTotal, claimAch, claimAllAch,
    renderAchievements, leagueProgressHtml, bindLeagueProgress, openDailyResult, oddsChipsHtml, awardHistoryHtml,
    _nowFn: fn => { NOW_FN = fn || null; }
  };
})(window);
