/* NBA 2K27 Web v3.5.0 — league.js
 * 리그 모드: 정규시즌 82경기 → 플레이인(7~10위) → 플레이오프(1라운드·컨퍼런스 준결승·결승·NBA 파이널, 7전 4선승)
 * NBA 컵 없음 · 실제 동부/서부 컨퍼런스 반영 · 경기(직접/자동) · 전체 순위 · 개인 순위 · 기록지
 * v3.1.1: 플레이오프/플레이인 매치업을 항상 내 팀(lg.my) 기준으로 고정·검증, 자동진행 원 일일 1,000원 한도,
 *         리그 일일 보상(하루 10경기) · 리그 레벨/상대 팀 능력치 보너스 · 업적 카운터 연동
 * v3.5.0: 어워드 — 정규시즌 MVP(30팀 개인 기록 종합 스코어) · 플레이오프 라운드별 시리즈 MVP(1R/CSF/CF/FIN) · 파이널 MVP(파엠)
 *         lg.awards(현재 시즌) · st.awardHistory(과거 시즌 영구 기록) · 수상 탭 · 업적 연동
 */
(function (global) {
  'use strict';
  const APP = global.NBA2K_APP; const D = APP.D, S = APP.S, SFX = APP.SFX;
  const { $, $$, esc, clamp } = APP;
  const CARD = () => global.NBA2K_CARD;
  const POS_LIST = ['PG', 'SG', 'SF', 'PF', 'C'];
  const ROUND_NAME = { 1: '1라운드', 2: '컨퍼런스 준결승', 3: '컨퍼런스 결승', 4: 'NBA 파이널' };
  const ROUND_SHORT = { 1: '1R', 2: 'CSF', 3: 'CF', 4: 'FIN' };
  const HOME_PATTERN = ['hi', 'hi', 'lo', 'lo', 'hi', 'lo', 'hi'];
  const LG = { tab: 'match', standConf: 'E', sortKey: 'ppg', auto: null, autoLog: [], TOTAL_MS: 5000 };
  const P = () => global.NBA2K_PROGRESS;
  const AI_BONUS_PER_LEVEL = 3, AI_BONUS_MAX = 18;
  function aiBonusNow(st) { const lv = Math.max(1, Math.round(Number((st || stNow()) && (st || stNow()).leagueLevel) || 1)); return Math.min(AI_BONUS_MAX, (lv - 1) * AI_BONUS_PER_LEVEL); }

  function stNow() { return CARD().state(); }
  function teamName(abbr) { const t = D.TEAM_BY_ABBR[abbr]; return t ? t.city + ' ' + t.name : abbr; }
  function myConfOf(lg) { const t = D.TEAM_BY_ABBR[lg.my]; return t ? t.conf : 'W'; }
  function rngNow() { return Math.random; }

  // ────────────────────────── v3.5.0: 어워드 (정규시즌 MVP · 라운드 MVP · 파이널 MVP / 파엠) ──────────────────────────
  // 정규시즌 MVP: 82경기 종료 시 전체 30팀 개인 기록(lg.stats)의 경기 평균 종합 스코어 + 팀 승률 보너스가 가장 높은 선수.
  // 라운드 MVP: 플레이오프 각 시리즈가 끝날 때마다 승리 팀 선수 중 그 시리즈 누적 기록(내부 버퍼 series.pool) 최우수 선수 1명.
  //   - 직접플레이 경기(res.box)도 개인 순위(lg.stats)에는 넣지 않고 시리즈 MVP 산정용 버퍼에만 합산한다.
  //   - 버퍼가 비어 있으면(직접플레이→자동 전환만으로 끝난 시리즈·구버전 세이브) 승리 팀 최고 OVR 선수로 폴백.
  // 파이널 MVP(파엠): NBA 파이널(FIN) 시리즈 MVP와 동일한 선수를 finalsMvp 트로피로 강조 저장.
  const AWARD_MIN_GP_RATIO = 0.3, AWARD_MIN_GP_CAP = 20, SEASON_MVP_WIN_BONUS = 8;
  function blankAwards() { return { seasonMvp: null, roundMvps: [], finalsMvp: null, notices: [] }; }
  function ensureAwardsShape(lg) {
    if (!lg) return null;
    if (!lg.awards || typeof lg.awards !== 'object') lg.awards = blankAwards();
    const a = lg.awards;
    if (!('seasonMvp' in a)) a.seasonMvp = null;
    if (!Array.isArray(a.roundMvps)) a.roundMvps = [];
    if (!('finalsMvp' in a)) a.finalsMvp = null;
    if (!Array.isArray(a.notices)) a.notices = [];
    return a;
  }
  function cloneJson(o) { try { return JSON.parse(JSON.stringify(o)); } catch (e) { return o; } }
  function r1(v) { return Math.round((Number(v) || 0) * 10) / 10; }
  function f1(v) { return (Math.round((Number(v) || 0) * 10) / 10).toFixed(1); }
  function mvpPerfScore(p) { return (p.pts || 0) * 1.0 + (p.reb || 0) * 0.7 + (p.ast || 0) * 0.8 + (p.stl || 0) * 1.0 + (p.blk || 0) * 1.0; }
  function teamWinPct(lg, abbr) { const t = lg && lg.teams ? lg.teams[abbr] : null; const gp = t ? ((t.w || 0) + (t.l || 0)) : 0; return gp ? (t.w || 0) / gp : 0; }
  function playerMetaOf(name) {
    let pid = null, faceId = null, pos = '';
    try {
      const S1 = global.NBA2K_SEASON1; const s1 = S1 && S1.find ? S1.find(name) : null;
      if (s1) { pid = s1.id || null; faceId = s1.id || null; if (s1.pos) pos = s1.pos; }
      const AS = global.NBA2K_ALLSTAR; const as = AS && AS.find ? AS.find(name) : null;
      if (as) { if (!faceId && as.id) faceId = as.id; if (!pos && as.pos) pos = as.pos; }
      const pd = D.PLAYER_BY_NAME && D.PLAYER_BY_NAME[name];
      if (pd) { if (!pid && pd.id) pid = pd.id; if (!pos && pd.pos) pos = pd.pos; }
    } catch (e) { }
    return { pid, faceId, pos };
  }
  function pushNotice(lg, kind, text, ref) {
    const a = ensureAwardsShape(lg); if (!a) return;
    a.notices.push({ id: kind + '_' + Date.now().toString(36) + Math.floor(Math.random() * 46636).toString(36), kind, text, ref: ref || null, ts: Date.now() });
    if (a.notices.length > 8) a.notices = a.notices.slice(a.notices.length - 8);
  }
  function mvpStatLine(m) {
    if (!m) return '';
    if (m.fallback) return '시리즈 기록 없음';
    return f1(m.pts) + '점 ' + f1(m.reb) + '리바 ' + f1(m.ast) + '어시';
  }
  function computeSeasonMvp(lg) {
    if (!lg) return null;
    const stats = lg.stats || {};
    const rows = Object.keys(stats).map(k => stats[k]).filter(s => s && s.name && s.team && (s.gp || 0) > 0);
    if (!rows.length) {
      // 기록이 전혀 없는 비정상 세이브 — 승률 1위 팀의 최고 OVR 선수로 안전 폴백
      const ts = sortedStandings(lg, null); const t = ts[0]; if (!t) return null;
      const roster = (rosterFor(lg, t.abbr) || []).slice().sort((a, b) => (b.ovr || 0) - (a.ovr || 0));
      const p = roster[0]; if (!p) return null;
      const meta = playerMetaOf(p.name); const wp = teamWinPct(lg, t.abbr);
      return { name: p.name, team: t.abbr, pos: p.pos || meta.pos || '', pid: meta.pid, faceId: meta.faceId, gp: 0, pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, winPct: Math.round(wp * 1000) / 1000, score: r1(wp * SEASON_MVP_WIN_BONUS), isMyTeam: t.abbr === lg.my, season: lg.season || 1, fallback: true };
    }
    const maxGp = rows.reduce((m, s) => Math.max(m, s.gp || 0), 0);
    // 1경기만 뛴 선수가 왜곡 없이 MVP가 되지 않도록 최소 경기 수 기준 (최다 경기의 30%, 최대 20경기)
    const minGp = Math.max(1, Math.min(AWARD_MIN_GP_CAP, Math.round(maxGp * AWARD_MIN_GP_RATIO)));
    let pool = rows.filter(s => (s.gp || 0) >= minGp); if (!pool.length) pool = rows;
    let best = null;
    pool.forEach(s => {
      const gp = s.gp || 1;
      const avg = { pts: (s.pts || 0) / gp, reb: (s.reb || 0) / gp, ast: (s.ast || 0) / gp, stl: (s.stl || 0) / gp, blk: (s.blk || 0) / gp };
      const winPct = teamWinPct(lg, s.team);
      const score = mvpPerfScore(avg) + winPct * SEASON_MVP_WIN_BONUS;
      const cand = { name: s.name, team: s.team, pos: s.pos || '', gp, pts: avg.pts, reb: avg.reb, ast: avg.ast, stl: avg.stl, blk: avg.blk, winPct, score };
      if (!best || score > best.score || (score === best.score && gp > best.gp)) best = cand;
    });
    if (!best) return null;
    const meta = playerMetaOf(best.name);
    return { name: best.name, team: best.team, pos: best.pos || meta.pos || '', pid: meta.pid, faceId: meta.faceId, gp: best.gp,
      pts: r1(best.pts), reb: r1(best.reb), ast: r1(best.ast), stl: r1(best.stl), blk: r1(best.blk),
      winPct: Math.round(best.winPct * 1000) / 1000, score: r1(best.score), isMyTeam: best.team === lg.my, season: lg.season || 1 };
  }
  // 시리즈 누적 버퍼 (팀 → 선수명 → 누적 스탯). 개인 순위(lg.stats)와 완전히 분리된 MVP 산정 전용.
  function addSeriesPool(series, abbr, box) {
    if (!series || !abbr || !Array.isArray(box) || !box.length) return;
    if (!series.pool || typeof series.pool !== 'object') series.pool = {};
    const team = series.pool[abbr] || (series.pool[abbr] = {});
    box.forEach(p => {
      if (!p || !p.name) return;
      const clampN = v => Math.max(0, Math.round(Number(v) || 0));
      let e = team[p.name];
      if (!e) e = team[p.name] = { name: p.name, pos: p.pos || '', team: abbr, gp: 0, pts: 0, reb: 0, ast: 0, stl: 0, blk: 0 };
      e.gp++; e.pts += clampN(p.pts); e.reb += clampN(p.reb); e.ast += clampN(p.ast); e.stl += clampN(p.stl); e.blk += clampN(p.blk);
      if (!e.pos && p.pos) e.pos = p.pos;
    });
  }
  function pickSeriesMvp(lg, series) {
    const winner = series.winner; const pool = (series.pool && series.pool[winner]) || {};
    let best = null;
    Object.keys(pool).forEach(k => {
      const t = pool[k]; if (!t || !t.gp) return;
      const avg = { pts: (t.pts || 0) / t.gp, reb: (t.reb || 0) / t.gp, ast: (t.ast || 0) / t.gp, stl: (t.stl || 0) / t.gp, blk: (t.blk || 0) / t.gp };
      const score = mvpPerfScore(avg);
      if (!best || score > best.score || (score === best.score && t.gp > best.gp)) best = { name: t.name, pos: t.pos || '', gp: t.gp, pts: avg.pts, reb: avg.reb, ast: avg.ast, stl: avg.stl, blk: avg.blk, score };
    });
    if (best) {
      const meta = playerMetaOf(best.name);
      return { name: best.name, team: winner, pos: best.pos || meta.pos || '', pid: meta.pid, faceId: meta.faceId, gp: best.gp, pts: r1(best.pts), reb: r1(best.reb), ast: r1(best.ast), stl: r1(best.stl), blk: r1(best.blk), score: r1(best.score), isMyTeam: winner === lg.my, season: lg.season || 1, round: series.round, fallback: false };
    }
    // 폴백: 시리즈 기록이 비어 있을 때 승리 팀 최고 OVR(+득점·패스 기여) 선수로 안정 선정
    const roster = (rosterFor(lg, winner) || []).slice().sort((x, y) => ((y.ovr || 0) - (x.ovr || 0)) || (((y.attrs && ((y.attrs.three || 0) + (y.attrs.pass || 0))) || 0) - ((x.attrs && ((x.attrs.three || 0) + (x.attrs.pass || 0))) || 0)));
    const p = roster[0] || null;
    const meta = p ? playerMetaOf(p.name) : {};
    return { name: p ? p.name : '—', team: winner, pos: p ? (p.pos || meta.pos || '') : (meta.pos || ''), pid: meta.pid, faceId: meta.faceId, gp: 0, pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, score: 0, isMyTeam: winner === lg.my, season: lg.season || 1, round: series.round, fallback: true };
  }
  function finalizeSeriesMvp(lg, series) {
    if (!series || !series.winner || !validAbbr(series.winner)) return null;
    const a = ensureAwardsShape(lg);
    const sid = series.id || ('r' + series.round + '_' + series.hi + '_' + series.lo);
    const existing = a.roundMvps.find(x => x && x.sid === sid);
    if (existing) return existing;
    const winner = series.winner, loser = winner === series.hi ? series.lo : series.hi;
    const wins = winner === series.hi ? (series.winsHi || 0) : (series.winsLo || 0);
    const losses = winner === series.hi ? (series.winsLo || 0) : (series.winsHi || 0);
    const mvp = pickSeriesMvp(lg, series);
    const entry = { sid, round: series.round, label: ROUND_NAME[series.round] || ('라운드 ' + series.round), short: ROUND_SHORT[series.round] || '', conf: series.conf || '', winner, loser, score: wins + '-' + losses, games: (series.games || []).length, mvp, season: lg.season || 1, counted: false, at: Date.now() };
    a.roundMvps.push(entry);
    if (series.round === 4) {
      a.finalsMvp = Object.assign(cloneJson(mvp), { sid, round: 4, label: 'NBA 파이널', winner, loser, seriesScore: entry.score });
    }
    const mine = winner === lg.my || loser === lg.my;
    if (mine || series.round === 4) {
      const tag = series.round === 4 ? '👑 파이널 MVP' : ('🏅 ' + (ROUND_NAME[series.round] || '라운드') + ' MVP');
      pushNotice(lg, series.round === 4 ? 'finalsMvp' : 'roundMvp', tag + ': ' + mvp.name + ' (' + mvp.team + ') — ' + mvpStatLine(mvp) + (mvp.isMyTeam ? ' · 내 팀' : ''), sid);
    }
    // MVP 확정 후 시리즈 버퍼는 정리(세이브 용량 절약). awards.roundMvps 에 영구 보관된다.
    try { delete series.pool; } catch (e) { }
    return entry;
  }
  // 세이브 마이그레이션·누락 보정: 정규시즌 MVP/각 시리즈 MVP/파엠이 빠진 세이브도 자동으로 채운다 (기존 데이터 삭제 없음)
  function ensureAwards(lg) {
    if (!lg) return false;
    const a = ensureAwardsShape(lg); let changed = false;
    const regDone = (lg.day || 0) >= 82 || !!lg.regSeeds || !!lg.playoffs || lg.phase === 'playin' || lg.phase === 'done';
    if (regDone && !a.seasonMvp) {
      const mvp = computeSeasonMvp(lg);
      if (mvp) {
        a.seasonMvp = mvp; changed = true;
        pushNotice(lg, 'seasonMvp', '🏆 정규시즌 MVP: ' + mvp.name + ' (' + mvp.team + ') — ' + f1(mvp.pts) + '점 ' + f1(mvp.reb) + '리바 ' + f1(mvp.ast) + '어시' + (mvp.isMyTeam ? ' · 내 팀' : ''), 'seasonMvp');
      }
    }
    if (lg.playoffs && Array.isArray(lg.playoffs.series)) {
      lg.playoffs.series.forEach(s => {
        if (!s || !s.winner || !validAbbr(s.winner)) return;
        if (a.roundMvps.some(x => x && x.sid === s.id)) return;
        if (finalizeSeriesMvp(lg, s)) changed = true;
      });
      const fin = lg.playoffs.series.find(s => s && s.round === 4 && s.winner);
      if (fin && !a.finalsMvp) {
        const ent = a.roundMvps.find(x => x && x.sid === fin.id);
        if (ent) { a.finalsMvp = Object.assign(cloneJson(ent.mvp), { sid: ent.sid, round: 4, label: 'NBA 파이널', winner: ent.winner, loser: ent.loser, seriesScore: ent.score }); changed = true; }
      }
      if (a.finalsMvp && lg.champion && a.finalsMvp.champion !== lg.champion) { a.finalsMvp.champion = lg.champion; changed = true; }
    }
    if (changed && (a.seasonMvp || a.roundMvps.length || a.finalsMvp)) recordAwardHistory(lg);
    return changed;
  }
  // 과거 시즌 수상 이력(st.awardHistory, 최근 시즌 위). 시즌마다 한 건을 upsert 하고 다음 시즌 시작에도 보존된다. 클라우드 백업에도 자동 포함.
  function recordAwardHistory(lg) {
    const st = stNow(); if (!st || !lg) return;
    const a = ensureAwardsShape(lg);
    if (!a.seasonMvp && !(a.roundMvps && a.roundMvps.length) && !a.finalsMvp) return;
    if (!Array.isArray(st.awardHistory)) st.awardHistory = [];
    const rec = {
      season: lg.season || 1, leagueLevel: Math.max(1, Math.round(Number(st.leagueLevel) || 1)),
      champion: lg.champion || (lg.playoffs && lg.playoffs.champion) || null,
      seasonMvp: a.seasonMvp ? cloneJson(a.seasonMvp) : null,
      roundMvps: cloneJson(a.roundMvps || []),
      finalsMvp: a.finalsMvp ? cloneJson(a.finalsMvp) : null,
      updatedAt: Date.now()
    };
    const i = st.awardHistory.findIndex(x => x && x.season === rec.season);
    if (i >= 0) st.awardHistory[i] = rec; else st.awardHistory.push(rec);
    st.awardHistory.sort((x, y) => (Number(y && y.season) || 0) - (Number(x && x.season) || 0));
    if (st.awardHistory.length > 30) st.awardHistory.length = 30;
  }

  // ────────────────────────── schedule / league creation ──────────────────────────
  function buildSchedule(my, rng) {
    const others = D.TEAMS.filter(t => t.abbr !== my);
    let games = [];
    others.forEach(t => { games.push({ opp: t.abbr, home: true }); games.push({ opp: t.abbr, home: false }); });
    const myConf = D.TEAM_BY_ABBR[my].conf;
    const sameConf = others.filter(t => t.conf === myConf).sort((a, b) => D.TEAMS.indexOf(a) - D.TEAMS.indexOf(b));
    sameConf.slice(0, 12).forEach(t => { games.push({ opp: t.abbr, home: true }); games.push({ opp: t.abbr, home: false }); });
    for (let i = games.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const tv = games[i]; games[i] = games[j]; games[j] = tv; }
    // avoid more than 3 consecutive home/away
    for (let i = 3; i < games.length; i++) {
      if (games[i].home === games[i - 1].home && games[i].home === games[i - 2].home && games[i].home === games[i - 3].home) {
        const j = games.findIndex((g, k) => k > i && g.home !== games[i].home);
        if (j > i) { const tv = games[i]; games[i] = games[j]; games[j] = tv; }
      }
    }
    return games;
  }
  function createLeague(st, seasonNo) {
    const my = st.team; const rng = D.mulberry32((CARD().hashStr('league|' + my + '|' + (seasonNo || 1) + '|' + (Date.now() % 100000))) >>> 0);
    const teams = {};
    D.TEAMS.forEach(t => { teams[t.abbr] = { abbr: t.abbr, conf: t.conf, w: 0, l: 0, pf: 0, pa: 0, streak: 0, st: '' }; });
    return { v: 1, my, season: seasonNo || 1, lvStart: Math.max(1, Math.round(Number(st && st.leagueLevel) || 1)), phase: 'regular', day: 0, schedule: buildSchedule(my, rng), teams, log: [], stats: {}, playin: null, playoffs: null, poSeeds: null, champion: null, awards: blankAwards(), created: Date.now() };
  }
  function ensureLeague() {
    const st = stNow(); if (!st || !st.team) return null;
    if (!st.league || st.league.v !== 1 || st.league.my !== st.team) { st.league = createLeague(st, 1); CARD().save(); }
    const lg = st.league;
    // v3.5.0: 어워드 저장소 안전 마이그레이션 (기존 v3.4.1 이하 세이브에 awards 가 없어도 삭제 없이 빈 값으로 초기화)
    ensureAwardsShape(lg);
    if (!lg.stats) lg.stats = {}; if (!Array.isArray(lg.log)) lg.log = [];
    if (typeof lg.lvStart !== 'number') lg.lvStart = Math.max(1, Math.round(Number(st.leagueLevel) || 1));
    sanitizeLeague(lg);
    if (lg.phase === 'regular' && lg.day >= 82) { finishRegular(lg); CARD().save(); }
    if (ensureAwards(lg)) CARD().save();
    if (P()) P().checkLeague(lg);
    return lg;
  }

  // ────────────────────────── v3.1.1: 매치업 무결성 (내 팀 앵커) ──────────────────────────
  // 플레이인/플레이오프의 모든 경기·매치업은 반드시 lg.my를 포함해야 한다. 손상된 저장 상태(내 팀이 빠진 시리즈,
  // 같은 팀끼리 맞붙은 시리즈, 유령 시리즈)를 불러올 때 정리하고, 진행 전 라운드는 내 팀을 다시 끼워 재구성한다.
  function validAbbr(a) { return typeof a === 'string' && !!D.TEAM_BY_ABBR[a]; }
  function validSeries(s) { return !!(s && validAbbr(s.hi) && validAbbr(s.lo) && s.hi !== s.lo); }
  function roundOf(po, r) { return po.series.filter(s => s.round === r); }
  function sanitizeLeague(lg) {
    const po = lg.playoffs; if (!po || !Array.isArray(po.series)) return false;
    let changed = false;
    // 1) 유령 시리즈 제거 (팀 누락 · 같은 팀끼리)
    const clean = po.series.filter(s => { if (validSeries(s)) return true; changed = true; return false; });
    if (changed) po.series = clean;
    // 1-b) v3.1.1 이전 저장 데이터 복구: 원정 경기의 away가 상대 팀으로 잘못 저장된 경기(home === away)를 바로잡는다
    po.series.forEach(s => {
      (s.games || []).forEach(g => {
        if (g && g.home === g.away) { g.away = g.home === s.hi ? s.lo : s.hi; g.repaired = true; changed = true; }
      });
    });
    // 2) 같은 라운드에 내 팀이 두 시리즈 이상 들어가 있으면 첫 번째만 남긴다
    [1, 2, 3, 4].forEach(r => {
      const mine = po.series.filter(s => s.round === r && (s.hi === lg.my || s.lo === lg.my));
      if (mine.length > 1) {
        const keep = mine.find(s => !s.winner) || mine[0];
        po.series = po.series.filter(s => !(s.round === r && s !== keep && (s.hi === lg.my || s.lo === lg.my)));
        changed = true;
      }
    });
    // 3) 현재 라운드에 내 팀 시리즈가 없는데 내 팀이 아직 탈락하지 않았다면 → 내 팀이 빠진 것이다. 라운드를 재구성한다.
    if (!po.done && po.round >= 1 && po.round <= 4) {
      const cur = roundOf(po, po.round);
      const hasMe = cur.some(s => s.hi === lg.my || s.lo === lg.my);
      if (!cur.length || !hasMe) {
        const myAlive = myStillAlive(lg, po.round);
        // 다른 시리즈가 모두 끝났거나(정상 흐름: AI 시리즈는 바로 종료) 아직 시작 전이면 내 시리즈는 치른 경기가 없는 상태다
        const untouched = cur.every(s => !!s.winner || !(s.games && s.games.length));
        if (myAlive && untouched) {
          rebuildRound(lg, po.round, true); changed = true;
          if (lg.phase === 'playoffs') advancePlayoffs(lg);
        }
      }
    }
    return changed;
  }
  // 내 팀이 아직 플레이오프에서 살아 있는가 (이전 라운드에서 내 팀 시리즈가 있었고 패배하지 않았는가)
  function myStillAlive(lg, round) {
    const po = lg.playoffs; if (!po) return false;
    if (round === 1) { const tm = D.TEAM_BY_ABBR[lg.my]; const sd = lg.poSeeds && tm ? lg.poSeeds[tm.conf] : null; return !!(sd && sd.indexOf(lg.my) >= 0); }
    const prev = roundOf(po, round - 1);
    const mine = prev.find(s => s.hi === lg.my || s.lo === lg.my);
    return !!(mine && mine.winner === lg.my);
  }
  // 라운드 재구성 (내 팀이 빠져 있으면 같은 컨퍼런스 최저 시드 자리를 내 팀으로 교체)
  function rebuildRound(lg, round, forceMy) {
    const po = lg.playoffs; const keep = po.series.filter(s => s.round !== round);
    const out = [];
    const pairConf = (conf, list) => {
      const pairs = [[0, 7], [3, 4], [1, 6], [2, 5]];
      pairs.forEach((pr, i) => { if (list.length >= 8) out.push(mkSeries(lg, 1, conf, list[pr[0]], list[pr[1]], i)); });
      if (list.length < 8) for (let i = 0; i + 1 < list.length; i += 2) out.push(mkSeries(lg, 1, conf, list[i], list[i + 1], i / 2));
    };
    const myConf = myConfOf(lg);
    if (round === 1) {
      ['E', 'W'].forEach(conf => {
        const sd = (lg.poSeeds && lg.poSeeds[conf] ? lg.poSeeds[conf] : []).slice(0, 8).filter(validAbbr);
        ensureMyInList(lg, conf, myConf, sd, forceMy);
        pairConf(conf, sd);
      });
    } else if (round === 2 || round === 3) {
      ['E', 'W'].forEach(conf => {
        const winners = roundOf(po, round - 1).filter(s => s.conf === conf && s.winner).map(s => s.winner);
        ensureMyInList(lg, conf, myConf, winners, forceMy);
        if (round === 2) { out.push(mkSeries(lg, 2, conf, winners[0], winners[1], 0)); out.push(mkSeries(lg, 2, conf, winners[2], winners[3], 1)); }
        else out.push(mkSeries(lg, 3, conf, winners[0], winners[1], 0));
      });
    } else if (round === 4) {
      const winners = roundOf(po, 3).map(s => s.winner);
      out.push(mkSeries(lg, 4, 'F', winners[0], winners[1], 0));
    }
    po.series = keep.concat(out.filter(validSeries));
    return po.series;
  }
  function ensureMyInList(lg, conf, myConf, list, forceMy) {
    if (!forceMy || conf !== myConf) return list;
    if (list.indexOf(lg.my) >= 0) return list;
    if (!list.length) { list.push(lg.my); return list; }
    // 같은 컨퍼런스에서 시드가 가장 낮은(=리스트 끝에 가까운) 팀 자리를 내 팀으로 교체
    let worst = 0; for (let i = 1; i < list.length; i++) if (seedOf(lg, list[i]) > seedOf(lg, list[worst])) worst = i;
    list[worst] = lg.my;
    return list;
  }

  // ────────────────────────── rosters / power ──────────────────────────
  // v3.4.0: 내 팀 로스터(리그 시뮬용) — 선발 5명은 강화(+N) + 같은 팀 시너지(+B), 벤치는 강화만 반영된 사본으로 돌려준다 (원본 카드 데이터는 그대로)
  function myRosterCards(st) {
    const used = {}; const out = [];
    const synMap = CARD().synergyMapOf(st);
    const effCopy = (c, b, pos) => Object.assign({}, c, { pos: pos || c.pos, baseOvr: c.ovr, ovr: CARD().effectiveOvr(c, b), attrs: CARD().effectiveAttrs(c, b), synergy: b });
    POS_LIST.forEach(pos => { const c = CARD().cardByUid(st, st.lineup[pos]); if (c) { used[c.uid] = 1; out.push(effCopy(c, synMap[CARD().cardTeam(c)] || 0, pos)); } });
    const rest = st.cards.filter(c => !used[c.uid]).sort((a, b) => CARD().effectiveOvr(b, 0) - CARD().effectiveOvr(a, 0));
    rest.forEach(c => { if (out.length < 5) { used[c.uid] = 1; out.push(effCopy(c, 0)); } });
    let benchN = 0;
    rest.forEach(c => { if (!used[c.uid] && benchN < 5) { used[c.uid] = 1; benchN++; out.push(effCopy(c, 0)); } });
    return out;
  }
  function rosterFor(lg, abbr) { const st = stNow(); return abbr === lg.my ? myRosterCards(st) : aiRosterBoosted(st, abbr); }
  // v3.1.1: 리그 레벨 보너스 — 상대 29개 팀(플레이어 팀 제외)의 OVR을 레벨당 +3 (최대 +18) 올린 사본을 시뮬레이션에 쓴다
  function aiRosterBoosted(st, abbr) {
    const base = CARD().aiRoster(abbr); const b = aiBonusNow(st && st.team ? st : stNow());
    if (!b) return base;
    return base.map(c => Object.assign({}, c, { ovr: Math.min(99, (c.ovr || 0) + b), boosted: b }));
  }
  function powerOf(roster) { const top = roster.slice(0, 5); if (!top.length) return 30; return top.reduce((s, c) => s + c.ovr, 0) / top.length; }

  // ────────────────────────── simulation helpers ──────────────────────────
  function distribute(total, weights) {
    const n = weights.length; if (!n) return [];
    const sum = weights.reduce((a, b) => a + b, 0) || 1;
    const raw = weights.map(w => total * w / sum);
    const out = raw.map(Math.floor); let rem = total - out.reduce((a, b) => a + b, 0);
    const order = raw.map((v, i) => ({ i, f: v - Math.floor(v) })).sort((a, b) => b.f - a.f);
    for (let k = 0; k < rem; k++) out[order[k % n].i]++;
    return out;
  }
  function splitQuarters(total, rng) {
    const w = [0.84 + rng() * 0.32, 0.84 + rng() * 0.32, 0.84 + rng() * 0.32, 0.84 + rng() * 0.32];
    return distribute(total, w);
  }
  function simBox(roster, teamScore, rng) {
    const n = roster.length; if (!n) return [];
    if (n < 5) { while (roster.length < 5) roster.push(roster[roster.length % n]); }
    const weights = roster.map((p, i) => (i < 5 ? 1 : 0.5) * Math.pow(Math.max(18, p.ovr) - 12, 1.45) * (0.85 + rng() * 0.35));
    const ptsArr = distribute(teamScore, weights);
    const posW = (p, map) => (map[p.pos] || 1) * (0.8 + rng() * 0.4) * ((roster.indexOf(p) < 5) ? 1 : 0.62);
    const rebW = roster.map(p => posW(p, { PG: 0.55, SG: 0.72, SF: 1.1, PF: 1.75, C: 2.25 }) * (0.7 + ((p.attrs && p.attrs.rebound) || 40) / 85));
    const astW = roster.map(p => posW(p, { PG: 2.3, SG: 1.2, SF: 1.0, PF: 0.62, C: 0.5 }) * (0.7 + ((p.attrs && p.attrs.pass) || 40) / 85));
    const stlW = roster.map(p => posW(p, { PG: 1.3, SG: 1.2, SF: 1.0, PF: 0.7, C: 0.5 }) * (0.6 + ((p.attrs && p.attrs.steal) || 40) / 100));
    const blkW = roster.map(p => posW(p, { PG: 0.22, SG: 0.32, SF: 0.8, PF: 2.0, C: 3.0 }) * (0.6 + ((p.attrs && p.attrs.block) || 40) / 90));
    const tovW = roster.map(p => posW(p, { PG: 1.4, SG: 1.2, SF: 1.0, PF: 0.8, C: 0.8 }));
    const pfW = roster.map(p => posW(p, { PG: 0.8, SG: 0.9, SF: 1.1, PF: 1.35, C: 1.4 }));
    const teamReb = 38 + Math.floor(rng() * 13), teamAst = 20 + Math.floor(rng() * 11), teamStl = 5 + Math.floor(rng() * 5), teamBlk = 3 + Math.floor(rng() * 4), teamTov = 10 + Math.floor(rng() * 6), teamPf = 15 + Math.floor(rng() * 7);
    const rebArr = distribute(teamReb, rebW), astArr = distribute(teamAst, astW), stlArr = distribute(teamStl, stlW), blkArr = distribute(teamBlk, blkW), tovArr = distribute(teamTov, tovW), pfArr = distribute(teamPf, pfW);
    return roster.map((p, i) => {
      const P = ptsArr[i] || 0; const a = p.attrs || {};
      const tf = clamp(((a.three || 40) - 15) / 75, 0.04, 0.68) * (0.55 + rng() * 0.9);
      let tpm = clamp(Math.round(P / 3 * tf), 0, Math.floor(P / 3));
      let rem = P - 3 * tpm;
      let ftm = clamp(Math.round(rng() * (i < 5 ? 3.6 : 2.2) * (rng() < 0.75 ? 1 : 0.25)), 0, rem);
      if (((rem - ftm) % 2) !== 0) { if (ftm < rem) ftm++; else if (tpm > 0) { tpm--; rem += 3; ftm++; } }
      const fg2 = Math.max(0, (rem - ftm) / 2);
      const fgm = fg2 + tpm;
      const fga = Math.max(fgm, fgm + Math.round(fgm * (0.45 + rng() * 0.55) + rng() * 1.6));
      const tpa = Math.max(tpm, tpm + Math.round(tpm * (0.55 + rng() * 0.85) + (rng() < 0.45 ? 1 : 0)));
      const fta = Math.max(ftm, ftm + Math.round(ftm * (0.2 + rng() * 0.4) + (rng() < (ftm > 0 ? 0.7 : 0.35) ? 1 : 0)));
      return { name: p.name, pos: p.pos, num: p.num, pts: 2 * fg2 + 3 * tpm + ftm, reb: rebArr[i] || 0, ast: astArr[i] || 0, stl: stlArr[i] || 0, blk: blkArr[i] || 0, fgm, fga, tpm, tpa, ftm, fta, tov: tovArr[i] || 0, pf: pfArr[i] || 0 };
    });
  }
  function totalsOf(box) {
    const t = { pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0, tov: 0, pf: 0 };
    (box || []).forEach(p => { for (const k in t) t[k] += (p[k] || 0); }); return t;
  }
  function simGame(lg, homeAbbr, awayAbbr, rng) {
    rng = rng || Math.random;
    if (homeAbbr === awayAbbr) console.warn('simGame: 같은 팀끼리 경기가 요청됨', homeAbbr);
    const hr = rosterFor(lg, homeAbbr), ar = rosterFor(lg, awayAbbr);
    const hp = powerOf(hr), ap = powerOf(ar);
    const total = 220 + (rng() - 0.5) * 24 + ((hp + ap) - 92) * 1.25;
    const margin = (hp - ap) * 1.3 + 2.8 + (rng() - 0.5) * 26;
    let hs = clamp(Math.round(total / 2 + margin / 2), 72, 148), as = clamp(Math.round(total / 2 - margin / 2), 72, 148);
    if (hs === as) hs += (rng() < 0.5 ? 3 : -3);
    const boxHome = simBox(hr.slice(), hs, rng), boxAway = simBox(ar.slice(), as, rng);
    return { homeAbbr, awayAbbr, homeScore: hs, awayScore: as, quarters: { home: splitQuarters(hs, rng), away: splitQuarters(as, rng) }, box: { home: boxHome, away: boxAway } };
  }
  function addStats(lg, abbr, box) {
    (box || []).forEach(p => {
      const key = abbr + '|' + p.name;
      let s = lg.stats[key];
      if (!s) s = lg.stats[key] = { name: p.name, team: abbr, pos: p.pos, gp: 0, pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0 };
      s.gp++; s.pts += p.pts || 0; s.reb += p.reb || 0; s.ast += p.ast || 0; s.stl += p.stl || 0; s.blk += p.blk || 0;
      s.fgm += p.fgm || 0; s.fga += p.fga || 0; s.tpm += p.tpm || 0; s.tpa += p.tpa || 0; s.ftm += p.ftm || 0; s.fta += p.fta || 0;
      if (p.pos) s.pos = p.pos;
    });
  }
  function applyStanding(lg, abbr, pf, pa) {
    const t = lg.teams[abbr]; if (!t) return;
    if (pf > pa) { t.w++; t.streak = t.st === 'W' ? t.streak + 1 : 1; t.st = 'W'; }
    else { t.l++; t.streak = t.st === 'L' ? t.streak + 1 : 1; t.st = 'L'; }
    t.pf += pf; t.pa += pa;
  }
  // 그날 내 팀·상대를 제외한 28개 팀을 라운드 로빈으로 짝지어 AI 경기를 시뮬레이션한다 (하루에 모든 팀이 1경기씩)
  function roundRobinPairs(arr, round) {
    const n = arr.length; if (n < 2) return [];
    const a = arr.slice(); const rounds = n - 1;
    const r = ((round % rounds) + rounds) % rounds;
    for (let t = 0; t < r; t++) { const last = a.pop(); a.splice(1, 0, last); }
    const pairs = [];
    for (let i = 0; i < n / 2; i++) pairs.push([a[i], a[n - 1 - i]]);
    return pairs;
  }
  function simOtherGamesForDay(lg, dayIndex, myOpp) {
    const others = D.TEAMS.filter(t => t.abbr !== lg.my && t.abbr !== myOpp).map(t => t.abbr);
    const n = others.length; if (n < 2) return;
    const pairs = roundRobinPairs(others, dayIndex);
    pairs.forEach((pr, i) => {
      const a = pr[0], b = pr[1]; if (a === b) return;
      const aHome = (dayIndex + i) % 2 === 0;
      const home = aHome ? a : b, away = aHome ? b : a;
      const sim = simGame(lg, home, away, Math.random);
      applyStanding(lg, home, sim.homeScore, sim.awayScore); applyStanding(lg, away, sim.awayScore, sim.homeScore);
      addStats(lg, home, sim.box.home); addStats(lg, away, sim.box.away);
    });
  }
  function addLogEntry(lg, o) {
    const direct = !!o.direct;
    const e = { id: 'g' + lg.season + '_' + Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36), ts: Date.now(), phase: o.phase, label: o.label, opp: o.opp, oppName: teamName(o.opp), home: !!o.home, myScore: o.myScore, oppScore: o.oppScore, win: o.myScore > o.oppScore, direct, mixed: !!o.mixed,
      quarters: { my: o.qMy || [], opp: o.qOpp || [] },
      box: direct ? { my: [], opp: [] } : { my: o.boxMy || [], opp: o.boxOpp || [] },
      totals: direct ? { my: totalsOf([]), opp: totalsOf([]) } : { my: totalsOf(o.boxMy), opp: totalsOf(o.boxOpp) } };
    lg.log.push(e); return e;
  }

  // ────────────────────────── regular season finish / play-in ──────────────────────────
  function sortedStandings(lg, conf) {
    const arr = D.TEAMS.filter(t => !conf || t.conf === conf).map(t => lg.teams[t.abbr]).slice();
    const idx = a => D.TEAMS.findIndex(t => t.abbr === a);
    arr.sort((a, b) => {
      const pa = (a.w + a.l) ? a.w / (a.w + a.l) : 0, pb = (b.w + b.l) ? b.w / (b.w + b.l) : 0;
      if (pb !== pa) return pb - pa;
      const da = a.pf - a.pa, db = b.pf - b.pa; if (db !== da) return db - da;
      if (b.w !== a.w) return b.w - a.w;
      return idx(a.abbr) - idx(b.abbr);
    });
    return arr;
  }
  function finishRegular(lg) {
    // v3.5.0: 정규시즌(82경기) 종료 — 전체 30팀 개인 기록으로 정규시즌 MVP 자동 선정
    ensureAwardsShape(lg);
    if (!lg.awards.seasonMvp) {
      const smvp = computeSeasonMvp(lg);
      if (smvp) {
        lg.awards.seasonMvp = smvp;
        pushNotice(lg, 'seasonMvp', '🏆 정규시즌 MVP: ' + smvp.name + ' (' + smvp.team + ') — ' + f1(smvp.pts) + '점 ' + f1(smvp.reb) + '리바 ' + f1(smvp.ast) + '어시' + (smvp.isMyTeam ? ' · 내 팀' : ''), 'seasonMvp');
        recordAwardHistory(lg);
      }
    }
    const seeds = { E: sortedStandings(lg, 'E').map(t => t.abbr), W: sortedStandings(lg, 'W').map(t => t.abbr) };
    lg.regSeeds = seeds;
    const mkConf = (conf) => ({
      conf, done: false, seeds: { 7: null, 8: null },
      slots: [
        { id: 'a', name: '7-8위전', hi: seeds[conf][6], lo: seeds[conf][7], winner: null, loser: null, game: null },
        { id: 'b', name: '9-10위전', hi: seeds[conf][8], lo: seeds[conf][9], winner: null, loser: null, game: null },
        { id: 'c', name: '8번 시드 결정전', hi: null, lo: null, winner: null, loser: null, game: null }
      ]
    });
    lg.playin = { E: mkConf('E'), W: mkConf('W'), done: false };
    lg.phase = 'playin';
    advancePlayin(lg);
  }
  function resolvePlayinSlot(lg, conf, slot, hs, as) {
    slot.game = { home: slot.hi, away: slot.lo, hs, as, winner: hs > as ? slot.hi : slot.lo };
    slot.winner = hs > as ? slot.hi : slot.lo; slot.loser = hs > as ? slot.lo : slot.hi;
    const pc = lg.playin[conf];
    if (slot.id === 'a') { pc.seeds[7] = slot.winner; }
    if (slot.id === 'c') { pc.seeds[8] = slot.winner; }
  }
  function confPlayinComplete(pc) { return pc.slots.every(s => !!s.winner); }
  function advancePlayin(lg) {
    const pi = lg.playin; if (!pi || pi.done) return;
    const myConf = myConfOf(lg);
    ['E', 'W'].forEach(conf => {
      const pc = pi[conf]; if (pc.done) return;
      const involvesMe = conf === myConf;
      for (const slot of pc.slots) {
        if (slot.winner) continue;
        if (slot.id === 'c') {
          const a = pc.slots[0], b = pc.slots[1];
          if (!a.winner || !b.winner) break;
          if (!slot.hi) { slot.hi = a.loser; slot.lo = b.winner; }
        }
        if (involvesMe && (slot.hi === lg.my || slot.lo === lg.my)) break; // 사용자 경기 대기
        const sim = simGame(lg, slot.hi, slot.lo, Math.random);
        addStats(lg, slot.hi, sim.box.home); addStats(lg, slot.lo, sim.box.away);
        resolvePlayinSlot(lg, conf, slot, sim.homeScore, sim.awayScore);
      }
      if (confPlayinComplete(pc)) pc.done = true;
    });
    if (pi.E.done && pi.W.done) { pi.done = true; buildPlayoffs(lg); }
    else { lg.phase = 'playin'; }
  }
  function pendingPlayinSlot(lg) {
    const pi = lg.playin; if (!pi || pi.done) return null;
    const conf = myConfOf(lg); const pc = pi[conf]; if (!pc || pc.done) return null;
    for (const slot of pc.slots) {
      if (slot.winner) continue;
      if (slot.id === 'c') {
        const a = pc.slots[0], b = pc.slots[1]; if (!a.winner || !b.winner) return null;
        if (!slot.hi) { slot.hi = a.loser; slot.lo = b.winner; }
      }
      if (slot.hi === lg.my || slot.lo === lg.my) return { conf, pc, slot };
      return null;
    }
    return null;
  }

  // ────────────────────────── playoffs ──────────────────────────
  function buildPlayoffs(lg) {
    const seeds = {};
    ['E', 'W'].forEach(conf => {
      const top6 = (lg.regSeeds[conf] || sortedStandings(lg, conf).map(t => t.abbr)).slice(0, 6);
      seeds[conf] = top6.concat([lg.playin[conf].seeds[7], lg.playin[conf].seeds[8]]);
    });
    lg.poSeeds = seeds;
    const po = { round: 1, series: [], done: false, champion: null };
    ['E', 'W'].forEach(conf => {
      const sd = seeds[conf]; const pairs = [[0, 7], [3, 4], [1, 6], [2, 5]];
      pairs.forEach((pr, i) => { po.series.push({ id: 'r1_' + conf + '_' + i, round: 1, conf, hi: sd[pr[0]], lo: sd[pr[1]], winsHi: 0, winsLo: 0, games: [], winner: null }); });
    });
    lg.playoffs = po; lg.phase = 'playoffs';
    advancePlayoffs(lg);
  }
  function seedOf(lg, abbr) {
    if (!lg.poSeeds) return 99;
    const conf = D.TEAM_BY_ABBR[abbr].conf; const i = lg.poSeeds[conf].indexOf(abbr); return i < 0 ? 99 : i + 1;
  }
  function mkSeries(lg, round, conf, a, b, idx) {
    if (!validAbbr(a) || !validAbbr(b) || a === b) return null;
    const sa = seedOf(lg, a), sb = seedOf(lg, b);
    const hi = sa <= sb ? a : b, lo = sa <= sb ? b : a;
    return { id: 'r' + round + '_' + conf + '_' + idx, round, conf, hi, lo, winsHi: 0, winsLo: 0, games: [], winner: null };
  }
  function buildNextRound(lg, round) {
    const po = lg.playoffs; const prev = po.series.filter(s => s.round === round - 1);
    const out = [];
    if (round === 2) {
      ['E', 'W'].forEach(conf => {
        const list = prev.filter(s => s.conf === conf);
        out.push(mkSeries(lg, 2, conf, list[0].winner, list[1].winner, 0));
        out.push(mkSeries(lg, 2, conf, list[2].winner, list[3].winner, 1));
      });
    } else if (round === 3) {
      ['E', 'W'].forEach(conf => { const list = prev.filter(s => s.conf === conf); out.push(mkSeries(lg, 3, conf, list[0].winner, list[1].winner, 0)); });
    } else if (round === 4) {
      out.push(mkSeries(lg, 4, 'F', prev[0].winner, prev[1].winner, 0));
    }
    po.series = po.series.concat(out.filter(validSeries)); po.round = round;
  }
  function simSeriesGame(lg, series) {
    const g = series.games.length; if (series.winner || g >= 7) return null;
    const hiHome = HOME_PATTERN[g] === 'hi';
    const home = hiHome ? series.hi : series.lo, away = hiHome ? series.lo : series.hi;
    const sim = simGame(lg, home, away, Math.random);
    const winner = sim.homeScore > sim.awayScore ? home : away;
    series.games.push({ home, away, hs: sim.homeScore, as: sim.awayScore, winner });
    if (winner === series.hi) series.winsHi++; else series.winsLo++;
    if (series.winsHi >= 4) series.winner = series.hi; else if (series.winsLo >= 4) series.winner = series.lo;
    addStats(lg, home, sim.box.home); addStats(lg, away, sim.box.away);
    addSeriesPool(series, home, sim.box.home); addSeriesPool(series, away, sim.box.away);
    if (series.winner) finalizeSeriesMvp(lg, series);
    return sim;
  }
  function simSeriesToEnd(lg, series) { let guard = 0; while (!series.winner && series.games.length < 7 && guard++ < 10) simSeriesGame(lg, series); }
  function activeMySeries(lg) {
    const po = lg.playoffs; if (!po || po.done) return null;
    const mine = po.series.filter(s => s.round === po.round && validSeries(s) && (s.hi === lg.my || s.lo === lg.my));
    return mine.find(s => !s.winner) || null;
  }
  // 대진표 정리 후 항상 내 팀(lg.my)을 기준으로 진행 — 내 팀이 포함된 시리즈는 절대 AI로 시뮬레이션하지 않는다.
  function advancePlayoffs(lg) {
    const po = lg.playoffs; if (!po || po.done) return;
    sanitizeLeague(lg);
    const my = lg.my; const round = po.round;
    const mineAll = po.series.filter(s => s.round === round && (s.hi === my || s.lo === my));
    const mySeries = mineAll.find(s => !s.winner) || mineAll[0] || null;
    // 내 팀이 없는(또는 이미 끝난) 다른 시리즈만 끝까지 진행
    po.series.filter(s => s.round === round && s !== mySeries && s.hi !== my && s.lo !== my && !s.winner).forEach(s => simSeriesToEnd(lg, s));
    if (mySeries && !mySeries.winner) { lg.phase = 'playoffs'; return; }
    const all = po.series.filter(s => s.round === round);
    if (!all.length || !all.every(s => !!s.winner)) return;
    if (round >= 4) {
      po.done = true; po.champion = all[0].winner; lg.champion = po.champion; lg.phase = 'done';
      // v3.5.0: 파이널 MVP(파엠) 확정 + 수상 이력 최종 기록(우승 팀 포함)
      const fin = po.series.find(s => s && s.round === 4 && s.winner);
      if (fin) finalizeSeriesMvp(lg, fin);
      ensureAwards(lg); recordAwardHistory(lg);
      return;
    }
    buildNextRound(lg, round + 1);
    advancePlayoffs(lg);
  }
  // v3.1.1 FIX: 플레이오프 홈/원정 — 시리즈의 hi/lo와 내 팀(lg.my)을 기준으로 양 팀을 정확히 계산한다.
  //  이전에는 "원정" 경기에서 상대 팀을 어웨이 팀으로도 써 버려, 상대 vs 상대(상대 AI 로스터)로 시뮬레이션되고
  //  내 팀이 무조건 패배로 기록되는 버그가 있었다.
  function seriesPendingGame(lg) {
    const s = activeMySeries(lg); if (!s) return null;
    if (!validSeries(s)) return null;
    const g = s.games.length; const hiHome = HOME_PATTERN[g] === 'hi';
    const nomHome = hiHome ? s.hi : s.lo, nomAway = hiHome ? s.lo : s.hi;
    const opp = s.hi === lg.my ? s.lo : s.hi;
    if (!opp || opp === lg.my) return null;
    const myHome = nomHome === lg.my;
    if ((myHome ? nomAway : nomHome) !== opp) return null;   // 양 팀 중 한 쪽은 반드시 내 팀, 다른 쪽은 상대 팀
    return { series: s, gameNo: g + 1, opp, home: myHome, nominalHome: nomHome, nominalAway: nomAway, isHi: nomHome === s.hi };
  }

  // ────────────────────────── next game info / auto bounds ──────────────────────────
  function nextGameInfo(lg) {
    if (!lg) return null;
    if (lg.phase === 'regular') {
      if (lg.day >= 82) return null;
      const g = lg.schedule[lg.day];
      return { type: 'regular', opp: g.opp, home: g.home, label: '정규시즌 ' + (lg.day + 1) + '경기 / 82' };
    }
    if (lg.phase === 'playin') {
      const p = pendingPlayinSlot(lg); if (!p) return null;
      const slot = p.slot; if (!validAbbr(slot.hi) || !validAbbr(slot.lo) || slot.hi === slot.lo) return null;
      const home = slot.hi === lg.my;
      const opp = home ? slot.lo : slot.hi;
      if (opp === lg.my || !opp) return null;
      return { type: 'playin', opp, home, label: '플레이인 ' + slot.name + ' · ' + (home ? '홈' : '원정'), slot: p.slot, conf: p.conf };
    }
    if (lg.phase === 'playoffs') {
      const p = seriesPendingGame(lg); if (!p) return null;
      const s = p.series;
      return { type: 'playoffs', opp: p.opp, home: p.home, label: ROUND_NAME[s.round] + ' G' + p.gameNo + ' · ' + (s.hi === lg.my ? lg.my + ' ' + s.winsHi + ' - ' + s.winsLo + ' ' + s.lo : s.lo + ' ' + s.winsLo + ' - ' + s.winsHi + ' ' + s.hi), series: s, gameNo: p.gameNo };
    }
    return null;
  }
  function maxAutoCount(lg) {
    const info = nextGameInfo(lg); if (!info) return 0;
    if (info.type === 'regular') return Math.max(1, 82 - lg.day);
    if (info.type === 'playin') return info.slot.id === 'a' ? 1 : 1;
    if (info.type === 'playoffs') return Math.max(1, 7 - info.series.games.length);
    return 0;
  }
  function ctxKey(lg) {
    const info = nextGameInfo(lg); if (!info) return 'done|' + lg.phase;
    if (info.type === 'regular') return 'reg|' + lg.season;
    if (info.type === 'playin') return 'pi|' + info.conf + '|' + info.slot.id;
    if (info.type === 'playoffs') return 'po|' + info.series.id;
    return 'x';
  }
  function seriesScoreText(lg, s) { return s.hi === lg.my ? (lg.my + ' ' + s.winsHi + ' - ' + s.winsLo + ' ' + s.lo) : (s.hi + ' ' + s.winsHi + ' - ' + s.winsLo + ' ' + lg.my); }

  // ────────────────────────── advance season with my result ──────────────────────────
  // v3.1.0 기록 정책: 자동 진행 경기만 기록지 상세(박스스코어)·개인 순위 스탯에 집계. 직접플레이는 승패(팀 순위/전적)만 반영.
  // v3.1.1: 결과 반영 → 일일 리그 경기 수 + 업적/레벨 마일스톤까지 한 곳에서 처리
  function advanceWithMyResult(lg, ctx, o) {
    const r = applyMyResult(lg, ctx, o);
    if (r) { ensureAwards(lg); if (P()) { P().onLeagueGame(); P().checkLeague(lg); } }
    return r;
  }
  function applyMyResult(lg, ctx, o) {
    // o: { myScore, oppScore, boxMy, boxOpp, qMy, qOpp, label, direct, mixed }
    const my = lg.my; const direct = !!o.direct;
    if (ctx.type === 'regular') {
      const g = lg.schedule[lg.day]; const opp = g.opp;
      applyStanding(lg, my, o.myScore, o.oppScore); applyStanding(lg, opp, o.oppScore, o.myScore);
      if (!direct) { addStats(lg, my, o.boxMy); addStats(lg, opp, o.boxOpp); }
      addLogEntry(lg, { phase: 'regular', label: g.label || ('정규시즌 ' + (lg.day + 1) + '경기 / 82'), opp, home: g.home, myScore: o.myScore, oppScore: o.oppScore, boxMy: o.boxMy, boxOpp: o.boxOpp, qMy: o.qMy, qOpp: o.qOpp, direct, mixed: o.mixed });
      simOtherGamesForDay(lg, lg.day, opp);
      lg.day++;
      if (lg.day >= 82) finishRegular(lg);
      return { label: '정규시즌 ' + lg.day + '경기', myScore: o.myScore, oppScore: o.oppScore, win: o.myScore > o.oppScore, opp, direct };
    }
    if (ctx.type === 'playin' && lg.playin) {
      const conf = myConfOf(lg); const pc = lg.playin[conf];
      const slot = pc.slots.find(s => !s.winner && (s.hi === my || s.lo === my));
      if (!slot) return null;
      const myIsHi = slot.hi === my;
      const hs = myIsHi ? o.myScore : o.oppScore, as = myIsHi ? o.oppScore : o.myScore;
      if (!direct) { addStats(lg, my, o.boxMy); addStats(lg, slot.hi === my ? slot.lo : slot.hi, o.boxOpp); }
      addLogEntry(lg, { phase: 'playin', label: '플레이인 ' + slot.name, opp: myIsHi ? slot.lo : slot.hi, home: myIsHi, myScore: o.myScore, oppScore: o.oppScore, boxMy: o.boxMy, boxOpp: o.boxOpp, qMy: o.qMy, qOpp: o.qOpp, direct, mixed: o.mixed });
      resolvePlayinSlot(lg, conf, slot, hs, as);
      advancePlayin(lg);
      return { label: '플레이인 ' + slot.name, myScore: o.myScore, oppScore: o.oppScore, win: o.myScore > o.oppScore, opp: myIsHi ? slot.lo : slot.hi, direct };
    }
    if (ctx.type === 'playoffs' && lg.playoffs) {
      const p = seriesPendingGame(lg); if (!p) return null;
      const s = p.series; const nomHome = p.nominalHome, nomAway = p.nominalAway; const other = p.opp;
      const hs = nomHome === my ? o.myScore : o.oppScore, as = nomHome === my ? o.oppScore : o.myScore;
      const winner = hs > as ? nomHome : nomAway;
      s.games.push({ home: nomHome, away: nomAway, hs, as, winner });
      if (winner === s.hi) s.winsHi++; else if (winner === s.lo) s.winsLo++;
      if (s.winsHi >= 4) s.winner = s.hi; else if (s.winsLo >= 4) s.winner = s.lo;
      if (!direct) { addStats(lg, my, o.boxMy); addStats(lg, other, o.boxOpp); }
      // v3.5.0: 직접플레이 경기(res.box)도 개인 순위에는 넣지 않고 시리즈 MVP 산정용 내부 버퍼에만 합산한다
      addSeriesPool(s, my, o.boxMy); addSeriesPool(s, other, o.boxOpp);
      addLogEntry(lg, { phase: 'playoffs', label: ROUND_NAME[s.round] + ' G' + p.gameNo, opp: other, home: nomHome === my, myScore: o.myScore, oppScore: o.oppScore, boxMy: o.boxMy, boxOpp: o.boxOpp, qMy: o.qMy, qOpp: o.qOpp, direct, mixed: o.mixed });
      if (s.winner) finalizeSeriesMvp(lg, s);
      advancePlayoffs(lg);
      return { label: ROUND_NAME[s.round] + ' G' + p.gameNo, myScore: o.myScore, oppScore: o.oppScore, win: o.myScore > o.oppScore, opp: other, direct };
    }
    return null;
  }

  // v3.1.1: 자동 진행 보상 — 경기당 10원, 한국 시간 하루 최대 1,000원까지만 지급 (초과 시 클램프·안내)
  function grantAutoReward(r) {
    const g = P() ? P().grantAutoWon() : { give: 10, total: 10, cap: 1000 };
    if (global.NBA2K_CARD && !P()) global.NBA2K_CARD.addWon(10);
    r.won = g.give; r.wonCap = g.cap; r.wonTotal = g.total;
    return P() ? P().autoWonText(g) : ' · +10원';
  }

  // auto-sim my next game (skipSave: autoTick batches saves once per tick)
  function autoStep(skipSave) {
    const st = stNow(); const lg = ensureLeague(); if (!lg) return null;
    const info = nextGameInfo(lg); if (!info) return null;
    const my = lg.my;
    if (info.type === 'regular') {
      const g = lg.schedule[lg.day]; const myHome = g.home;
      const sim = simGame(lg, myHome ? my : g.opp, myHome ? g.opp : my, Math.random);
      const ms = myHome ? sim.homeScore : sim.awayScore, os = myHome ? sim.awayScore : sim.homeScore;
      const boxMy = myHome ? sim.box.home : sim.box.away, boxOpp = myHome ? sim.box.away : sim.box.home;
      const qMy = myHome ? sim.quarters.home : sim.quarters.away, qOpp = myHome ? sim.quarters.away : sim.quarters.home;
      const r = advanceWithMyResult(lg, { type: 'regular' }, { myScore: ms, oppScore: os, boxMy, boxOpp, qMy, qOpp });
      let wonTxt = '';
      if (r) { wonTxt = grantAutoReward(r); if (P()) P().onAutoGame(); }
      if (!skipSave) CARD().save();
      return Object.assign(r, { text: info.label + ' · ' + teamName(my) + ' ' + ms + ' : ' + os + ' ' + teamName(g.opp) + ' — ' + (ms > os ? '승리' : '패배') + wonTxt });
    }
    if (info.type === 'playin') {
      const slot = info.slot; const myIsHi = slot.hi === my;
      const sim = simGame(lg, slot.hi, slot.lo, Math.random);
      const ms = myIsHi ? sim.homeScore : sim.awayScore, os = myIsHi ? sim.awayScore : sim.homeScore;
      const boxMy = myIsHi ? sim.box.home : sim.box.away, boxOpp = myIsHi ? sim.box.away : sim.box.home;
      const qMy = myIsHi ? sim.quarters.home : sim.quarters.away, qOpp = myIsHi ? sim.quarters.away : sim.quarters.home;
      const r = advanceWithMyResult(lg, { type: 'playin' }, { myScore: ms, oppScore: os, boxMy, boxOpp, qMy, qOpp });
      let wonTxt = '';
      if (r) { wonTxt = grantAutoReward(r); if (P()) P().onAutoGame(); }
      if (!skipSave) CARD().save();
      return Object.assign(r, { text: r.label + ' · ' + ms + ' : ' + os + ' — ' + (ms > os ? '승리' : '패배') + wonTxt });
    }
    if (info.type === 'playoffs') {
      const p = seriesPendingGame(lg); if (!p) return null;
      const s = p.series; const nomHome = p.nominalHome, nomAway = p.nominalAway; const other = p.opp;
      const sim = simGame(lg, nomHome, nomAway, Math.random);
      const myIsHome = nomHome === my;
      const ms = myIsHome ? sim.homeScore : sim.awayScore, os = myIsHome ? sim.awayScore : sim.homeScore;
      const boxMy = myIsHome ? sim.box.home : sim.box.away, boxOpp = myIsHome ? sim.box.away : sim.box.home;
      const qMy = myIsHome ? sim.quarters.home : sim.quarters.away, qOpp = myIsHome ? sim.quarters.away : sim.quarters.home;
      const r = advanceWithMyResult(lg, { type: 'playoffs' }, { myScore: ms, oppScore: os, boxMy, boxOpp, qMy, qOpp });
      let wonTxt = '';
      if (r) { wonTxt = grantAutoReward(r); if (P()) P().onAutoGame(); }
      if (!skipSave) CARD().save();
      return Object.assign(r, { text: info.label + ' · ' + ms + ' : ' + os + ' — ' + (ms > os ? '승리' : '패배') + wonTxt });
    }
    return null;
  }

  // direct game from 3D engine (my team always engine home) — v3.1.0: 직접플레이는 승패만 반영 (개인 스탯·박스스코어 미집계)
  // v3.1.1: 직접 플레이는 업적 카운터(누적 득점 · 한 선수 최다 득점)에만 집계한다
  function onDirectEnd(res, cfg) {
    const lg = ensureLeague(); if (!lg || !cfg || !cfg.leagueCtx) return;
    const ctx = cfg.leagueCtx;
    const myScore = res.score.home, oppScore = res.score.away;
    const qs = res.quarterScores || { home: [], away: [] };
    // v3.5.0: res.box.home(내 팀) · res.box.away(상대)는 시리즈 MVP 버퍼에만 넘긴다 (리그 개인 순위엔 미집계)
    const o = { myScore, oppScore, qMy: qs.home || [], qOpp: qs.away || [], label: ctx.label, direct: true,
      boxMy: (res.box && res.box.home) || null, boxOpp: (res.box && res.box.away) || null };
    const info = nextGameInfo(lg);
    if (!info || info.type !== ctx.type) { console.warn('league ctx mismatch', info, ctx); }
    advanceWithMyResult(lg, { type: ctx.type }, o);
    try { if (P() && res.box && res.box.home) P().recordManualGame(myScore, res.box.home); } catch (e) { console.warn('ach direct', e); }
    CARD().save();
  }
  // v3.1.0: 직접플레이 도중 자동 진행으로 전환 — 남은 쿼터는 시뮬레이션 결과(승패)만 반영, 직접플레이 정책 유지
  function finishDirectAsAuto(sim, cfg, playedQ) {
    const lg = ensureLeague(); if (!lg || !cfg || !cfg.leagueCtx) return;
    const ctx = cfg.leagueCtx;
    const o = { myScore: sim.score.home, oppScore: sim.score.away, qMy: [], qOpp: [], label: ctx.label, direct: true, mixed: true,
      boxMy: (sim.box && sim.box.home) || null, boxOpp: (sim.box && sim.box.away) || null };
    advanceWithMyResult(lg, { type: ctx.type }, o);
    CARD().save();
  }

  // ────────────────────────── auto runner (v3.0.1: 경기 수와 무관하게 총 5초) ──────────────────────────
  function autoCountdown(a) { return Math.max(0, Math.round((LG.TOTAL_MS - a.elapsed) / 1000)); }
  function updateAutoDom() {
    const a = LG.auto; if (!a) return;
    const pct = clamp(a.elapsed / LG.TOTAL_MS, 0, 1) * 100;
    const bar = $('#lgAutoBar'); if (bar) bar.style.width = pct.toFixed(1) + '%';
    const cd = $('#lgAutoCd'); if (cd) cd.textContent = a.paused ? '일시정지' : autoCountdown(a) + '초';
    const pr = $('#lgAutoProg'); if (pr) pr.textContent = '진행 ' + a.done + ' / ' + a.total + '경기';
  }
  function stopAuto(quiet) {
    const a = LG.auto; if (!a) return;
    if (a.timer) clearInterval(a.timer);
    LG.autoLog = a.log || [];
    LG.auto = null;
    if (a.done > 0) CARD().save();
    if (!quiet && a.done > 0) APP.toastGlobal('자동 진행을 중단했습니다 — ' + a.done + '경기는 반영되었습니다');
    if (S.view === 'league') renderLeague(); else APP.renderTop();
  }
  function finishAuto(msg) {
    const a = LG.auto; if (!a) return;
    if (a.timer) clearInterval(a.timer);
    LG.autoLog = a.log || [];
    LG.auto = null;
    if (a.done > 0) CARD().save();
    APP.toastGlobal(msg || ('자동 진행 완료 — ' + a.done + '경기 반영 (5초)'));
    if (S.view === 'league') renderLeague(); else APP.renderTop();
  }
  function autoTick() {
    const a = LG.auto; if (!a || !a.running) return;
    const now = Date.now(); const dt = now - (a.lastTick || now); a.lastTick = now;
    if (a.paused) return;
    a.elapsed += Math.min(500, Math.max(0, dt));
    // 5초 전체를 a.total 경기에 균등 배분 — 경기 수와 상관없이 5초 안에 모두 반영
    const perGame = LG.TOTAL_MS / a.total;
    const target = Math.min(a.total, Math.floor(a.elapsed / perGame + 1e-6));
    let changed = false;
    while (a.done < target) {
      let r = null;
      try { r = autoStep(true); } catch (e) { console.warn('autoStep', e); }
      if (!r) { finishAuto(); return; }
      a.done++; a.log.unshift(r); changed = true;
      APP.toastGlobal('🏀 ' + a.done + '/' + a.total + ' · ' + r.text);
      const st = stNow(); const lg = st && st.league;
      if (ctxKey(lg) !== a.ctx0) { finishAuto(); return; }
    }
    if (a.done >= a.total) { finishAuto(); return; }
    if (changed) {
      if (!a.lastSave || now - a.lastSave >= 400) { CARD().save(); a.lastSave = now; }
      if (S.view === 'league') renderLeague(); else { APP.renderTop(); updateAutoDom(); }
      APP.renderTop();
    } else updateAutoDom();
  }
  function startAuto(n) {
    const lg = ensureLeague(); if (!lg) return;
    const max = maxAutoCount(lg); n = clamp(Math.round(Number(n) || 1), 1, Math.max(1, max));
    if (LG.auto) stopAuto(true);
    LG.autoLog = [];
    LG.auto = { running: true, paused: false, total: n, done: 0, elapsed: 0, ctx0: ctxKey(lg), log: [], timer: null, lastTick: Date.now(), lastSave: 0 };
    LG.auto.timer = setInterval(autoTick, 100);
    APP.toastGlobal('⏱ 자동 진행 시작 — ' + n + '경기 (총 5초)');
    if (S.view === 'league') renderLeague();
  }

  // ────────────────────────── direct game start ──────────────────────────
  // v3.1.1: 내 보유 카드/선발 라인업(MYTEAM)으로만 내 팀을 구성한다 (AI 기본 로스터로 스폰되는 것 방지)
  // v3.4.0: 선발 5명에게 강화 + 같은 팀 시너지를 합산한 엔진 능력치로 내 팀을 구성한다
  function buildMyTeamFromLineup(st, starters) {
    const t = D.TEAM_BY_ABBR[st.team]; if (!t) return null;
    const synMap = CARD().synergyMapOf(st);
    const used = {}; starters.forEach(c => { used[c.uid] = 1; });
    const bench = st.cards.filter(c => !used[c.uid]).sort((a, b) => CARD().effectiveOvr(b, 0) - CARD().effectiveOvr(a, 0)).slice(0, 5);
    const players = starters.map((c, i) => CARD().enginePlayer(c, POS_LIST[i], i, synMap[CARD().cardTeam(c)] || 0)).concat(bench.map((c, i) => CARD().enginePlayer(c, c.pos, 5 + i, 0)));
    const ovr = Math.round(players.slice(0, 5).reduce((s, p) => s + (p.ovr || 0), 0) / 5);
    return { abbr: t.abbr, name: t.city + ' ' + t.name, colors: { c1: t.c1, c2: t.c2 }, ovr, players };
  }
  function startDirectGame() {
    const st = stNow(); const lg = ensureLeague(); const info = nextGameInfo(lg); if (!info) return;
    const myStarters = CARD().starters(st);
    if (myStarters.length < 5) { APP.toastGlobal('선발 라인업 5명을 먼저 채워 주세요'); APP.setView('myteam'); return; }
    // 내 팀이 상대 팀으로 잡히는 등의 비정상 매치업은 시작하지 않고 대진표를 다시 정리한다
    if (!info.opp || info.opp === lg.my || !D.TEAM_BY_ABBR[info.opp]) {
      console.warn('league match invalid — repairing bracket', info);
      sanitizeLeague(lg); CARD().save(); renderLeague();
      APP.toastGlobal('플레이오프 매치업을 다시 정리했습니다 — 경기를 다시 시작해 주세요');
      return;
    }
    let myTeam = APP.myGameTeam(); let oppTeam = APP.leagueEngineTeam(info.opp);
    const want = myStarters.map(c => c.name).sort().join('|');
    const got = myTeam && myTeam.abbr === st.team && myTeam.players && myTeam.players.length >= 5 ? myTeam.players.slice(0, 5).map(p => p.name).sort().join('|') : '';
    if (!myTeam || got !== want) {   // 내 선발 5명이 내 카드가 아니면 라인업에서 직접 재구성
      console.warn('my team roster mismatch — rebuilt from lineup', { got, want });
      myTeam = buildMyTeamFromLineup(st, myStarters);
    }
    if (!myTeam) { APP.toastGlobal('나의 팀을 불러올 수 없습니다'); return; }
    if (!oppTeam || oppTeam.abbr === myTeam.abbr) {
      console.warn('opponent team invalid — repairing bracket', info);
      sanitizeLeague(lg); CARD().save(); renderLeague();
      APP.toastGlobal('상대 팀을 바로잡았습니다 — 경기를 다시 시작해 주세요');
      return;
    }
    // 엔진은 항상 홈 팀을 사람이 조작하므로 내 팀을 엔진 홈으로 둔다 (홈/원정 표기는 리그 기록에 반영)
    const cfg = { mode: 'league', returnView: 'league', home: myTeam, away: oppTeam, court: 'today', quarterMinutes: 2, difficulty: 'pro', label: '리그 · ' + info.label, leagueCtx: { type: info.type, opp: info.opp, label: info.label, homeFlag: info.home, myEngineHome: true, myTeam: myTeam.abbr, oppTeam: oppTeam.abbr } };
    APP.startGame(cfg);
  }
  function openStartModal() {
    const st = stNow(); const lg = ensureLeague(); const info = nextGameInfo(lg); if (!info) return;
    const max = maxAutoCount(lg); const my = lg.my;
    const tac = global.NBA2K_CARD ? global.NBA2K_CARD.tacticsOf(stNow()) : { off: 'spacing', def: 'man' };
    const tacLabel = (global.NBA2K_TACTICS ? ('공격 ' + global.NBA2K_TACTICS.label(global.NBA2K_TACTICS.OFF_TACTICS, tac.off) + ' · 수비 ' + global.NBA2K_TACTICS.label(global.NBA2K_TACTICS.DEF_TACTICS, tac.def)) : '');
    const pr = P(); const dl = pr ? pr.daily(st) : null; const lvM = pr ? pr.level(st) : 1; const bnM = pr ? pr.aiBonus(st) : 0;
    const autoLine = dl ? `경기 수와 상관없이 <strong>총 5초</strong> · 경기당 <strong>10원</strong> · 오늘 자동진행 보상 <strong>${APP.fmt(dl.autoWon)} / 1,000원</strong>${dl.autoWon >= pr.AUTO_DAILY_CAP ? ' <em class="sm-cap">(오늘 한도 도달 — 추가 지급 없음)</em>' : ' (남은 한도 ' + APP.fmt(pr.AUTO_DAILY_CAP - dl.autoWon) + '원)'}` : '경기 수와 상관없이 <strong>총 5초</strong> · 경기당 <strong>10원</strong>';
    const body = `
      <div class="start-modal">
        <div class="sm-match"><b>${esc(teamName(my))}</b> <span>vs</span> <b>${esc(teamName(info.opp))}</b><div class="small muted">${esc(info.label)} · ${info.home ? '홈 경기' : '원정 경기'}</div></div>
        <div class="sm-daily"><span>🏆 리그 Lv.${lvM} · 상대 29개 팀 능력치 <b>+${bnM}</b></span><span>🎁 오늘 일일 보상 <b>${dl ? Math.min(pr.DAILY_GOAL, dl.lgGames) : 0} / 10경기</b>${dl && dl.claim ? ' (수령 완료)' : ''}</span><span>⏩ 오늘 자동진행 보상 <b>${dl ? APP.fmt(dl.autoWon) : 0} / 1,000원</b></span></div>
        <div class="start-opt">
          <div class="so-ico">📋</div>
          <div class="so-info"><b>전술 설정</b><span id="lgTacLabel">${esc(tacLabel)}</span></div>
          <button class="btn sm ghost" id="lgTacticsBtn" type="button">전술 설정</button>
        </div>
        <div class="start-opt">
          <div class="so-ico">🎮</div>
          <div class="so-info"><b>직접 플레이</b><span>쿼터당 <strong>2분 × 4쿼터</strong> · 3D 엔진 직접 조작 · <strong>쿼터당 100원</strong>(4쿼터 완주 시 400원) · 종료 시 <strong>승패만</strong> 리그 순위에 반영 (개인 스탯·기록지 박스스코어는 미집계) · 도중에 자동 진행으로 전환 가능</span></div>
          <button class="btn" id="lgPlayDirect" type="button">직접 플레이</button>
        </div>
        <div class="start-opt">
          <div class="so-ico">⏩</div>
          <div class="so-info"><b>자동 진행</b><span>${autoLine} · 결과가 기록지(박스스코어)·개인 순위 스탯에 집계 · 중간에 일시정지·중단 가능</span>
            <label class="auto-range-lbl" for="lgAutoRange">진행할 경기 수 <b id="lgAutoVal">1</b>경기 <span class="small muted">(최대 ${max}경기)</span></label>
            <input type="range" id="lgAutoRange" min="1" max="${max}" value="1" step="1" aria-label="자동 진행 경기 수">
          </div>
          <button class="btn good" id="lgAutoStart" type="button">자동 진행</button>
        </div>
      </div>`;
    APP.modal('🏀 경기 시작 — ' + my + ' vs ' + info.opp, body, '<button class="btn ghost" data-close="1" type="button">취소</button>');
    const rg = $('#lgAutoRange'); const vv = $('#lgAutoVal');
    if (rg) rg.addEventListener('input', () => { if (vv) vv.textContent = rg.value; });
    const d = $('#lgPlayDirect'); if (d) d.addEventListener('click', () => { APP.closeModal(); SFX.init(); SFX.good(); startDirectGame(); });
    const a = $('#lgAutoStart'); if (a) a.addEventListener('click', () => { const n = rg ? parseInt(rg.value, 10) : 1; APP.closeModal(); SFX.init(); SFX.good(); startAuto(n); });
    const tb = $('#lgTacticsBtn'); if (tb) tb.addEventListener('click', () => { SFX.ui(); if (global.NBA2K_TACTICS) global.NBA2K_TACTICS.open(() => {
      const t2 = global.NBA2K_CARD.tacticsOf(stNow()); const el = $('#lgTacLabel');
      if (el) el.textContent = '공격 ' + global.NBA2K_TACTICS.label(global.NBA2K_TACTICS.OFF_TACTICS, t2.off) + ' · 수비 ' + global.NBA2K_TACTICS.label(global.NBA2K_TACTICS.DEF_TACTICS, t2.def);
    }); });
  }

  // ────────────────────────── UI: render ──────────────────────────
  const TABS = [['match', '🏀 경기'], ['stand', '📊 전체 순위'], ['leaders', '👑 개인 순위'], ['log', '📋 기록지'], ['awards', '🏆 수상']];
  function renderLeague() {
    const el = $('#view-league'); if (!el) return;
    const st = stNow(); if (!st || !st.team) return;
    const lg = ensureLeague(); if (!lg) return;
    if (['match', 'stand', 'leaders', 'log', 'awards'].indexOf(LG.tab) < 0) LG.tab = 'match';
    const t = D.TEAM_BY_ABBR[st.team]; const rec = lg.teams[st.team];
    const lvNow = P() ? P().level(st) : 1; const bonusNow = P() ? P().aiBonus(st) : aiBonusNow(st);
    const isReg = lg.phase === 'regular';
    const phaseLabel = lg.phase === 'regular' ? '정규시즌 진행 중' : (lg.phase === 'playin' ? '플레이인' : (lg.phase === 'playoffs' ? '플레이오프' : '시즌 종료'));
    let body = '';
    if (LG.tab === 'match') body = matchHtml(lg, st);
    else if (LG.tab === 'stand') body = standHtml(lg, st);
    else if (LG.tab === 'leaders') body = leadersHtml(lg, st);
    else if (LG.tab === 'log') body = logHtml(lg, st);
    else body = awardsHtml(lg, st);
    el.innerHTML = `
      <div class="win-head">
        <div><div class="kick">LEAGUE MODE · ${lg.season}시즌</div><h1>리그 모드</h1><p>${esc(t.city)} ${esc(t.name)}의 실제 <b>${t.conf === 'E' ? '동부' : '서부'} 컨퍼런스</b> 소속으로 치르는 <b>정규시즌 82경기 → 플레이인(7~10위) → 플레이오프(7전 4승)</b> 시즌입니다. (NBA 컵 없음)</p></div>
        <div class="mt-badge" style="--c1:${t.c1};--c2:${t.c2}">
          ${CARD().logoHtml(t.abbr, 46)}
          <div><b>${esc(t.city)} ${esc(t.name)}</b><span>${t.conf === 'E' ? '동부' : '서부'} · ${rec.w}승 ${rec.l}패${lg.phase === 'regular' ? ' · 정규시즌 ' + lg.day + '/82' : ' · ' + phaseLabel}${lg.champion ? (lg.champion === st.team ? ' · 🏆 우승' : ' · 우승 ' + lg.champion) : ''} · 리그 Lv.${lvNow} (상대 팀 +${bonusNow})</span></div>
        </div>
      </div>
      <div class="lg-tabs seg">${TABS.map(([k, n]) => `<button type="button" data-lgtab="${k}" class="${LG.tab === k ? 'on' : ''}">${n}</button>`).join('')}</div>
      <div id="lgBody">${body}</div>`;
    $$('#view-league [data-lgtab]').forEach(b => b.addEventListener('click', () => { SFX.ui(); LG.tab = b.dataset.lgtab; renderLeague(); }));
    if (LG.tab === 'match') bindMatch(lg, st);
    else if (LG.tab === 'stand') bindStand(lg);
    else if (LG.tab === 'leaders') bindLeaders();
    else if (LG.tab === 'log') bindLog(lg, st);
    else bindAwards(lg, st);
    updateAutoDom();
    if (APP.syncBgm) APP.syncBgm();
  }

  // ── 경기 탭 ──
  function autoPanelHtml() {
    const a = LG.auto; if (!a) return '';
    const pct = clamp(a.elapsed / LG.TOTAL_MS, 0, 1) * 100;
    return `<div class="card auto-panel" id="lgAutoPanel">
      <div class="ap-head"><h3>⏱ 자동 진행 중</h3><span class="badge o" id="lgAutoProg">진행 ${a.done} / ${a.total}경기</span></div>
      <div class="auto-row"><div class="auto-bar"><i id="lgAutoBar" style="width:${pct.toFixed(1)}%"></i></div><b class="auto-cd" id="lgAutoCd">${a.paused ? '일시정지' : autoCountdown(a) + '초'}</b></div>
      <div class="small muted">총 5초 · 경기 수와 상관없이 5초 안에 모든 경기가 반영됩니다</div>
      <div class="auto-btns"><button class="btn sm ghost" id="lgAutoPause" type="button">${a.paused ? '▶ 계속하기' : '⏸ 일시정지'}</button><button class="btn sm danger" id="lgAutoStop" type="button">■ 중단</button></div>
      <div class="auto-log">${(a.log || []).slice(0, 6).map(x => `<div class="al-row ${x.win ? 'w' : 'l'}"><i>${x.win ? '승' : '패'}</i><span>${esc(x.text)}</span></div>`).join('')}</div>
    </div>`;
  }
  function matchHtml(lg, st) {
    const my = st.team; const t = D.TEAM_BY_ABBR[my]; const myRec = lg.teams[my];
    const info = nextGameInfo(lg);
    // v3.1.1: 리그 진행 카드(일일 보상 10경기 · 오늘 자동진행 보상 N/1,000원 · 리그 레벨/상대 팀 보너스 · 확률표)
    let html = autoPanelHtml() + noticesHtml(lg) + (P() ? P().leagueProgressHtml(lg, st) : '');
    if (info) {
      const opp = D.TEAM_BY_ABBR[info.opp]; const oRec = lg.teams[info.opp];
      let seedTxt = '';
      if (lg.phase === 'regular') { const confList = sortedStandings(lg, t.conf); seedTxt = (confList.findIndex(x => x.abbr === my) + 1) + '번 시드'; }
      else if (lg.phase === 'playoffs' && info.series) {
        seedTxt = '시리즈 ' + seriesScoreText(lg, info.series);
      } else if (lg.phase === 'playin') seedTxt = '플레이인';
      html += `
        <div class="vs-hero" style="--lc:${t.c1};--rc:${opp.c1};--lc2:${t.c2};--rc2:${opp.c2}">
          <div class="vs-side left">
            <div class="vs-logo">${CARD().logoHtml(t.abbr, 104)}</div>
            <div class="vs-team"><b>${esc(t.city)} ${esc(t.name)}</b><span>${t.abbr} · ${myRec.w}승 ${myRec.l}패 · ${t.conf === 'E' ? '동부' : '서부'} ${esc(seedTxt)}</span></div>
          </div>
          <div class="vs-center"><div class="vs-badge">VS</div><div class="vs-label">${esc(info.label)}</div><div class="vs-sub">${info.home ? '🏠 홈 경기' : '✈️ 원정 경기'} · 2분 × 4쿼터</div></div>
          <div class="vs-side right">
            <div class="vs-logo">${CARD().logoHtml(opp.abbr, 104)}</div>
            <div class="vs-team"><b>${esc(opp.city)} ${esc(opp.name)}</b><span>${opp.abbr} · ${oRec.w}승 ${oRec.l}패 · ${opp.conf === 'E' ? '동부' : '서부'}</span></div>
          </div>
        </div>
        <div class="lg-start-row">
          <button class="btn start-big" id="lgStart" type="button">🏀 경기 시작</button>
          <div class="start-info"><b>${t.abbr}</b> vs <b>${opp.abbr}</b><span>버튼을 누르면 <b>직접 플레이</b> 또는 <b>자동 진행</b>을 선택합니다${lg.phase === 'playoffs' && info.series ? ' · 현재 시리즈 ' + info.series.winsHi + '-' + info.series.winsLo : ''}</span></div>
        </div>`;
      if (lg.phase === 'playoffs' && info.series) html += seriesDetailHtml(lg, info.series);
    } else {
      const champ = lg.champion; const ct = champ ? D.TEAM_BY_ABBR[champ] : null;
      const myRecT = lg.teams[my];
      const lvNowC = P() ? P().level(st) : 1; const bonusNowC = P() ? P().aiBonus(st) : aiBonusNow(st);
      const lvStartC = Math.max(1, Math.round(Number(lg.lvStart) || 1));
      const lvLine = champ === my
        ? `<div class="ch-lv up">🏆 우승 보상 — 리그 레벨 <b>Lv.${lvStartC} → Lv.${lvNowC}</b> · 다음 시즌 상대 29개 팀 능력치 <b>+${bonusNowC}</b> (시뮬·3D 경기 모두 반영)</div>`
        : `<div class="ch-lv">리그 레벨 <b>Lv.${lvNowC}</b> · 상대 팀 능력치 <b>+${bonusNowC}</b> 유지 — 시즌 우승을 해야 레벨이 +1 오릅니다</div>`;
      html += `<div class="card lg-champ">
        <div class="ch-ico">🏆</div>
        <h2>${champ === my ? 'NBA 우승 달성!' : '시즌 종료'}</h2>
        <div class="ch-line">${ct ? CARD().logoHtml(champ, 54) + '<div><b>' + esc(ct.city) + ' ' + esc(ct.name) + '</b><span>' + lg.season + '시즌 NBA 챔피언</span></div>' : '<div><b>시즌이 끝났습니다</b></div>'}</div>
        <p class="small muted">${esc(t.city)} ${esc(t.name)} 최종 성적: 정규시즌 ${myRecT.w}승 ${myRecT.l}패${lg.playoffs ? (lg.champion === my ? ' · 🏆 우승' : ' · 플레이오프 진출') : ''}</p>
        ${champAwardsHtml(lg)}
        ${lvLine}
        <button class="btn" id="lgNewSeason" type="button">🔄 ${lg.season + 1}시즌 시작</button>
      </div>`;
    }
    // last auto log
    if (!LG.auto && LG.autoLog && LG.autoLog.length) {
      html += `<div class="card lg-autolog"><h3>최근 자동 진행 로그 <small class="muted">${LG.autoLog.length}경기</small></h3><div class="auto-log">${LG.autoLog.slice(0, 10).map(x => `<div class="al-row ${x.win ? 'w' : 'l'}"><i>${x.win ? '승' : '패'}</i><span>${esc(x.text)}</span></div>`).join('')}</div></div>`;
    }
    if (lg.playin || lg.playoffs) html += bracketHtml(lg);
    return html;
  }
  function seriesDetailHtml(lg, s) {
    const a = lg.awards || {};
    const ent = (a.roundMvps || []).find(x => x && x.sid === s.id);
    const m = ent && ent.mvp;
    const mvpLine = m ? `<div class="ser-mvp"><span>${s.round === 4 ? '👑' : '🏅'} 시리즈 MVP <b>${esc(m.name)}</b>${m.isMyTeam ? ' <em class="aw-mine">내 팀</em>' : ''}</span><small>${esc(teamName(m.team))} · ${m.fallback ? '시리즈 기록 없음 (OVR 기준)' : (f1(m.pts) + '점 ' + f1(m.reb) + '리바 ' + f1(m.ast) + '어시 · ' + (m.gp || 0) + '경기')}</small></div>` : '';
    return `<div class="card series-box"><h3>${esc(ROUND_NAME[s.round])} · ${s.hi} vs ${s.lo} <span class="badge ${s.hi === lg.my ? 'o' : ''}">${s.winsHi} - ${s.winsLo}</span></h3>
      <div class="series-games">${s.games.map((g, i) => `<div class="sg-row"><span>G${i + 1}</span><b>${g.away} ${g.as} : ${g.hs} ${g.home}</b><em class="${g.winner === lg.my ? 'w' : 'l'}">${g.winner === lg.my ? '승' : '패'}</em></div>`).join('') || '<span class="small muted">아직 치른 경기가 없습니다</span>'}</div>${mvpLine}</div>`;
  }
  function bindMatch(lg, st) {
    const start = $('#lgStart'); if (start) start.addEventListener('click', () => { SFX.init(); SFX.ui(); openStartModal(); });
    if (P()) P().bindLeagueProgress(() => renderLeague());
    $$('#view-league [data-awnotice]').forEach(b => b.addEventListener('click', () => {
      const a = ensureAwardsShape(lg); if (!a) return;
      const i = a.notices.findIndex(n => n && n.id === b.dataset.awnotice);
      if (i >= 0) { a.notices.splice(i, 1); SFX.ui(); CARD().save(); renderLeague(); }
    }));
    const ns = $('#lgNewSeason'); if (ns) ns.addEventListener('click', () => {
      const st2 = stNow(); st2.league = createLeague(st2, (st2.league ? st2.league.season : 1) + 1); CARD().save();
      SFX.good(); const lv = P() ? P().level(st2) : 1; const bn = P() ? P().aiBonus(st2) : aiBonusNow(st2);
      APP.toastGlobal(st2.league.season + '시즌을 시작합니다! · 리그 Lv.' + lv + ' · 상대 29개 팀 능력치 +' + bn); LG.autoLog = []; renderLeague();
    });
    const pz = $('#lgAutoPause'); if (pz) pz.addEventListener('click', () => { const a = LG.auto; if (!a) return; a.paused = !a.paused; a.lastTick = Date.now(); SFX.ui(); renderLeague(); });
    const stp = $('#lgAutoStop'); if (stp) stp.addEventListener('click', () => { SFX.ui(); stopAuto(false); });
  }

  // ── 전체 순위 ──
  function standHtml(lg, st) {
    const conf = LG.standConf; const list = conf === 'A' ? sortedStandings(lg, null) : sortedStandings(lg, conf);
    const leader = list[0];
    const rows = list.map((t, i) => {
      const tm = D.TEAM_BY_ABBR[t.abbr]; const gp = t.w + t.l; const pct = gp ? t.w / gp : 0;
      const gb = ((leader.w - t.w) + (t.l - leader.l)) / 2; const diff = t.pf - t.pa;
      return `<tr class="${t.abbr === st.team ? 'me' : ''}">
        <td class="num">${i + 1}</td>
        <td><button type="button" class="st-team st-link" data-roster="${t.abbr}" title="팀 로스터 · 선수 세부 능력치 보기">${CARD().logoHtml(t.abbr, 26)}<b>${t.abbr}</b><span class="st-city">${esc(tm.city)} ${esc(tm.name)}</span><i class="st-go">›</i></button></td>
        <td class="num"><b>${t.w}</b></td><td class="num">${t.l}</td>
        <td class="num">${gp ? pct.toFixed(3).replace(/^0/, '') : '.000'}</td>
        <td class="num">${gb === 0 ? '—' : gb.toFixed(1)}</td>
        <td class="num">${t.st ? (t.st === 'W' ? 'W' : 'L') + t.streak : '—'}</td>
        <td class="num ${diff > 0 ? 'pos' : (diff < 0 ? 'neg' : '')}">${gp ? (diff > 0 ? '+' + diff : diff) : '0'}</td>
        <td class="num small muted st-pfpa">${t.pf}:${t.pa}</td>
      </tr>`;
    }).join('');
    return `<div class="card">
      <div class="stand-bar"><div class="seg" id="lgStandConf"><button type="button" data-sc="E" class="${conf === 'E' ? 'on' : ''}">동부</button><button type="button" data-sc="W" class="${conf === 'W' ? 'on' : ''}">서부</button><button type="button" data-sc="A" class="${conf === 'A' ? 'on' : ''}">전체</button></div><span class="small muted">정규시즌 ${lg.day}경기 진행 · 승률 → 득실차 순</span></div>
      <div class="table-wrap"><table class="tbl stand-tbl"><thead><tr><th class="num">#</th><th>팀</th><th class="num">승</th><th class="num">패</th><th class="num">승률</th><th class="num">GB</th><th class="num">연속</th><th class="num">득실</th><th class="num st-pfpa">득점:실점</th></tr></thead><tbody>${rows}</tbody></table></div>
    </div>`;
  }
  function bindStand(lg) {
    $$('#lgStandConf [data-sc]').forEach(b => b.addEventListener('click', () => { SFX.ui(); LG.standConf = b.dataset.sc; renderLeague(); }));
    $$('#view-league [data-roster]').forEach(b => b.addEventListener('click', () => { SFX.ui(); openTeamRoster(lg, b.dataset.roster); }));
  }
  // v3.1.0: 팀별 로스터 모달 — 선수를 누르면 세부 능력치 + 3D 페이스 온
  function openTeamRoster(lg, abbr) {
    const t = D.TEAM_BY_ABBR[abbr]; if (!t) return;
    const cards = rosterFor(lg, abbr).slice().sort((a, b) => (b.ovr - a.ovr));
    const rec = lg.teams[abbr] || { w: 0, l: 0 };
    const rows = cards.map(c => {
      const tier = CARD().tierOf(c.ovr);
      const disp = { name: c.name, pos: c.pos, num: c.num, prof: D.profileFor(c.name) };
      return `<button type="button" class="roster-row" data-pd-team="${esc(abbr)}" data-pd-name="${esc(c.name)}" data-pd-pos="${esc(c.pos)}" style="--rc:${tier.color}">
        <span class="rr-face">${APP.faceHtml(disp, 'fill', t.c1)}</span>
        <span class="rr-ovr">${c.ovr}</span>
        <span class="rr-pos">${esc(c.pos)}</span>
        <span class="rr-nm"><b>${esc(c.name)}</b><small>#${esc(c.num)} · ${esc(c.archetype || (c.kind === 'ai' ? '리그 로스터' : '내 카드'))}${CARD().enhOf(c) ? ' · 강화 +' + CARD().enhOf(c) : ''}${c.synergy ? ' · 시너지 +' + c.synergy : ''}</small></span>
        <span class="rr-go">능력치 · 3D ›</span>
      </button>`;
    }).join('') || '<p class="small muted">로스터 정보가 없습니다.</p>';
    const body = `<div class="roster-head" style="--c1:${t.c1};--c2:${t.c2}">
        ${CARD().logoHtml(abbr, 46)}
        <div><b>${esc(t.city)} ${esc(t.name)}</b><span>${t.conf === 'E' ? '동부' : '서부'} 컨퍼런스 · ${rec.w}승 ${rec.l}패 · 팀 OVR ${t.ovr}${abbr === lg.my ? ' · 나의 팀' : ''}</span></div>
      </div>
      <p class="small muted" style="margin:0 0 8px">선수를 누르면 세부 능력치 20개(자유투 포함)와 3D 페이스 온이 열립니다.</p>
      <div class="roster-list">${rows}</div>`;
    APP.modal('🧍 ' + esc(t.city) + ' ' + esc(t.name) + ' — 팀 로스터', body, '<button class="btn ghost" data-close="1" type="button">닫기</button>');
    if (global.NBA2K_PLAYER) global.NBA2K_PLAYER.bind($('#modalRoot'), () => openTeamRoster(lg, abbr));
  }

  // ── 개인 순위 ──
  const LCOLS = [['ppg', '득점 PPG'], ['rpg', '리바운드 RPG'], ['apg', '어시스트 APG'], ['spg', '스틸 SPG'], ['bpg', '블록 BPG'], ['fgp', 'FG%']];
  function leaderRows(lg) {
    const rows = Object.keys(lg.stats).map(k => {
      const s = lg.stats[k]; const gp = s.gp || 0;
      return { key: k, name: s.name, team: s.team, pos: s.pos || '', gp, ppg: gp ? s.pts / gp : 0, rpg: gp ? s.reb / gp : 0, apg: gp ? s.ast / gp : 0, spg: gp ? s.stl / gp : 0, bpg: gp ? s.blk / gp : 0, fgp: s.fga ? s.fgm / s.fga * 100 : 0, tpg: gp ? s.tpm / gp : 0 };
    });
    rows.sort((a, b) => (b[LG.sortKey] - a[LG.sortKey]) || (b.ppg - a.ppg));
    return rows;
  }
  function leadersHtml(lg, st) {
    const rows = leaderRows(lg).slice(0, 25);
    const myPrefix = st.team + '|';
    const head = LCOLS.map(([k, n]) => `<th class="num sortable ${LG.sortKey === k ? 'on' : ''}" data-lgsort="${k}">${n}${LG.sortKey === k ? ' ▾' : ''}</th>`).join('');
    return `<div class="card">
      <div class="stand-bar"><span class="small muted">전체 선수(내 팀 카드 + 30팀 AI 선수) 시즌 누적 평균 · 정렬 기준을 누르면 바뀝니다</span></div>
      <div class="table-wrap"><table class="tbl leaders-tbl"><thead><tr><th class="num">#</th><th>선수</th><th>팀</th><th class="num">경기</th>${head}</tr></thead>
      <tbody>${rows.map((r, i) => `<tr class="${r.key.indexOf(myPrefix) === 0 ? 'me' : ''}">
        <td class="num">${i + 1}</td>
        <td><button type="button" class="pl-link" data-pd-team="${esc(r.team)}" data-pd-name="${esc(r.name)}" data-pd-pos="${esc(r.pos)}"><b>${esc(r.name)}</b></button> <small class="muted">${esc(r.pos)}</small></td>
        <td><span class="lt-team">${CARD().logoHtml(r.team, 22)}<b>${r.team}</b></span></td>
        <td class="num">${r.gp}</td>
        <td class="num"><b>${r.ppg.toFixed(1)}</b></td><td class="num">${r.rpg.toFixed(1)}</td><td class="num">${r.apg.toFixed(1)}</td><td class="num">${r.spg.toFixed(1)}</td><td class="num">${r.bpg.toFixed(1)}</td><td class="num">${r.fgp ? r.fgp.toFixed(1) + '%' : '—'}</td>
      </tr>`).join('') || '<tr><td colspan="10" class="muted" style="padding:16px;text-align:center">경기가 진행되면 개인 기록이 집계됩니다</td></tr>'}</tbody></table></div>
      <p class="small muted" style="margin:8px 0 0">※ 직접 플레이한 경기는 개인 순위(스탯 누적)에 포함되지 않습니다 — 자동 진행 경기만 집계. 선수를 누르면 세부 능력치와 3D 페이스 온을 볼 수 있습니다.</p>
    </div>`;
  }
  function bindLeaders() {
    $$('#view-league [data-lgsort]').forEach(b => b.addEventListener('click', () => { SFX.ui(); LG.sortKey = b.dataset.lgsort; renderLeague(); }));
    if (global.NBA2K_PLAYER) global.NBA2K_PLAYER.bind($('#view-league'));
  }

  // ── 기록지 ──
  function logHtml(lg, st) {
    const list = lg.log.slice().reverse();
    if (!list.length) return '<div class="card"><p class="small muted" style="margin:0">아직 완료된 경기가 없습니다. <b>경기</b> 탭에서 첫 경기를 시작해 보세요.</p></div>';
    return `<div class="card lg-loglist"><div class="stand-bar"><span class="small muted">완료된 내 팀 경기 ${lg.log.length}경기 — 자동 진행 경기만 개인 스탯·박스스코어 집계 · 직접 플레이는 승패만 반영</span></div>
      <div class="log-rows">${list.map(e => {
        const opp = D.TEAM_BY_ABBR[e.opp];
        return `<button type="button" class="log-row ${e.win ? 'w' : 'l'}" data-log="${esc(e.id)}">
          <span class="lr-res">${e.win ? '승' : '패'}</span>
          ${CARD().logoHtml(e.opp, 30)}
          <span class="lr-info"><b>${esc(e.label)}</b><small>${e.home ? '홈' : '원정'} vs ${esc(opp ? opp.city + ' ' + opp.name : e.opp)}${e.direct ? ` <em class="lr-badge">${e.mixed ? '직접플레이→자동 (승패만 반영)' : '직접플레이(승패만 반영)'}</em>` : ' <em class="lr-badge auto">자동 진행</em>'}</small></span>
          <span class="lr-sc"><b>${e.myScore}</b> : ${e.oppScore}</span>
          <span class="lr-go">${e.direct ? '요약 ›' : '박스스코어 ›'}</span>
        </button>`;
      }).join('')}</div></div>`;
  }
  function bindLog(lg, st) {
    $$('#view-league [data-log]').forEach(b => b.addEventListener('click', () => {
      const e = lg.log.find(x => x.id === b.dataset.log); if (!e) return; SFX.ui(); openBoxModal(lg, e);
    }));
  }
  function boxTable(lg, title, abbr, box, tot) {
    const t = D.TEAM_BY_ABBR[abbr];
    const cell = p => (global.NBA2K_PLAYER && abbr) ? `<button type="button" class="pl-link" data-pd-team="${esc(abbr)}" data-pd-name="${esc(p.name)}" data-pd-pos="${esc(p.pos || '')}">${esc(p.name)}</button> <small class="muted">${esc(p.pos || '')}</small>` : `${esc(p.name)} <small class="muted">${esc(p.pos || '')}</small>`;
    return `<div class="bs-team"><div class="h"><span class="bar" style="background:${t.c1}"></span><b>${esc(title)}</b><span class="badge">${tot.fgm}/${tot.fga} FG (${tot.fga ? Math.round(tot.fgm / tot.fga * 100) : 0}%) · ${tot.tpm}/${tot.tpa} 3P · ${tot.ftm}/${tot.fta} FT</span><span class="ts">${tot.pts}</span></div>
      <div class="table-wrap"><table class="tbl"><thead><tr><th>선수</th><th class="num">PTS</th><th class="num">REB</th><th class="num">AST</th><th class="num">STL</th><th class="num">BLK</th><th class="num">FG</th><th class="num">3P</th><th class="num">FT</th><th class="num">TO</th><th class="num">PF</th></tr></thead><tbody>
      ${box.map(p => `<tr><td>${cell(p)}</td><td class="num"><b>${p.pts}</b></td><td class="num">${p.reb}</td><td class="num">${p.ast}</td><td class="num">${p.stl}</td><td class="num">${p.blk}</td><td class="num">${p.fgm}/${p.fga}</td><td class="num">${p.tpm}/${p.tpa}</td><td class="num">${p.ftm}/${p.fta}</td><td class="num">${p.tov}</td><td class="num">${p.pf}</td></tr>`).join('')}
      </tbody></table></div></div>`;
  }
  function openBoxModal(lg, e) {
    const mine = e.win; const opp = D.TEAM_BY_ABBR[e.opp];
    const qMy = e.quarters.my || [], qOpp = e.quarters.opp || []; const nq = Math.max(qMy.length, qOpp.length, e.direct ? 0 : 4);
    const qh = []; for (let i = 0; i < nq; i++) qh.push(i < 4 ? (i + 1) + 'Q' : 'OT' + (i > 4 ? i - 3 : ''));
    const qrow = (name, abbr, arr, total) => `<tr><td><span class="lt-team">${CARD().logoHtml(abbr, 22)}<b>${esc(name)}</b></span></td>${qh.map((_, i) => `<td class="num">${arr[i] === undefined ? '-' : arr[i]}</td>`).join('')}<td class="num"><b>${total}</b></td></tr>`;
    const myT = D.TEAM_BY_ABBR[lg.my], oppT = opp;
    let body = `<div class="lg-box-head"><span class="badge ${e.win ? 'g' : 'b'}">${e.win ? '승리' : '패배'}</span> <b>${esc(e.label)}</b> <span class="small muted">${e.home ? '홈' : '원정'}</span>${e.direct ? ' <span class="badge o">' + (e.mixed ? '직접플레이→자동 · 승패만 반영' : '직접플레이 · 승패만 반영') + '</span>' : ''}</div>`;
    if (qh.length) body += `<div class="table-wrap"><table class="tbl q-tbl"><thead><tr><th>팀</th>${qh.map(q => `<th class="num">${q}</th>`).join('')}<th class="num">T</th></tr></thead><tbody>
      ${qrow(myT.city + ' ' + myT.name, myT.abbr, qMy, e.myScore)}${qrow(oppT ? oppT.city + ' ' + oppT.name : e.opp, e.opp, qOpp, e.oppScore)}
      </tbody></table></div>`;
    if (e.direct) {
      body += `<div class="direct-note"><b>직접 플레이 경기로 기록되었습니다.</b><span>리그 팀 순위·시즌 전적에는 승패가 반영되지만, 개인 순위(스탯 누적)와 기록지 박스스코어에는 기록되지 않습니다. (기록지는 자동 진행 경기만 집계)</span></div>`;
    } else {
      body += boxTable(lg, myT.city + ' ' + myT.name, myT.abbr, e.box.my, e.totals.my)
        + boxTable(lg, oppT ? oppT.city + ' ' + oppT.name : e.opp, e.opp, e.box.opp, e.totals.opp);
    }
    APP.modal('📋 ' + esc(e.label) + ' — ' + (e.direct ? '경기 요약' : '박스스코어'), body, '<button class="btn ghost" data-close="1" type="button">닫기</button>');
    if (global.NBA2K_PLAYER) global.NBA2K_PLAYER.bind($('#modalRoot'), () => openBoxModal(lg, e));
  }

  // ────────────────────────── v3.5.0: 수상(어워드) UI ──────────────────────────
  function noticesHtml(lg) {
    const a = ensureAwardsShape(lg); if (!a || !a.notices.length) return '';
    return `<div class="aw-notices">${a.notices.map(n => `<div class="card aw-notice ${esc(n.kind || '')}"><span class="aw-n-ico">${n.kind === 'seasonMvp' ? '🏆' : (n.kind === 'finalsMvp' ? '👑' : '🏅')}</span><span class="aw-n-tx">${esc(n.text)}</span><button type="button" class="btn sm ghost aw-n-x" data-awnotice="${esc(n.id)}">확인</button></div>`).join('')}</div>`;
  }
  function champAwardsHtml(lg) {
    const a = ensureAwardsShape(lg); if (!a) return '';
    const sm = a.seasonMvp, fm = a.finalsMvp; if (!sm && !fm) return '';
    return `<div class="ch-awards">
      ${sm ? `<span>🏆 정규시즌 MVP <b>${esc(sm.name)}</b> (${esc(sm.team)})${sm.isMyTeam ? ' <em class="aw-mine">내 팀</em>' : ''}</span>` : ''}
      ${fm ? `<span>👑 파이널 MVP (파엠) <b>${esc(fm.name)}</b> (${esc(fm.team)})${fm.isMyTeam ? ' <em class="aw-mine">내 팀</em>' : ''}</span>` : ''}
    </div>`;
  }
  function mvpFaceHtml(mvp, sizeCls) {
    if (!mvp) return '';
    const t = D.TEAM_BY_ABBR[mvp.team];
    const disp = { name: mvp.name, pos: mvp.pos, prof: D.profileFor ? D.profileFor(mvp.name) : null };
    return `<span class="aw-face ${sizeCls || ''}" style="--tc:${t ? t.c1 : '#2a3a52'}">${APP.faceHtml(disp, 'fill', t ? t.c1 : '#2a3a52')}</span>`;
  }
  function awStatsHtml(mvp) {
    if (!mvp) return '';
    if (mvp.fallback) return '<span class="aw-stat muted">시리즈 기록 없음 · OVR 기준 선정</span>';
    return `<span class="aw-stat"><i>PTS</i><b>${f1(mvp.pts)}</b><i>REB</i><b>${f1(mvp.reb)}</b><i>AST</i><b>${f1(mvp.ast)}</b><i>STL</i><b>${f1(mvp.stl)}</b><i>BLK</i><b>${f1(mvp.blk)}</b></span>`;
  }
  function awTileHtml(lg, kind, mvp, placeholder) {
    const info = kind === 'seasonMvp' ? { ico: '🏆', label: '정규시즌 MVP' } : { ico: '👑', label: '파이널 MVP (파엠)' };
    if (!mvp) return `<div class="aw-tile empty ${kind}"><div class="aw-ico">${info.ico}</div><div class="aw-info"><span class="aw-label">${info.label}</span><b class="aw-ph">${esc(placeholder)}</b></div></div>`;
    const t = D.TEAM_BY_ABBR[mvp.team];
    const sub = kind === 'seasonMvp'
      ? ('팀 승률 ' + (Number(mvp.winPct || 0) * 100).toFixed(1) + '% · MVP 스코어 ' + f1(mvp.score) + ' · 시즌 ' + (mvp.season || lg.season))
      : ('파이널 ' + (mvp.seriesScore || '') + (mvp.winner ? ' · ' + mvp.winner + ' 우승' : '') + ' · 시리즈 스코어 ' + f1(mvp.score) + ' · 시즌 ' + (mvp.season || lg.season));
    return `<div class="aw-tile ${mvp.isMyTeam ? 'mine' : ''} ${kind}">
      <div class="aw-ico">${info.ico}</div>
      <div class="aw-face-wrap">${mvpFaceHtml(mvp)}</div>
      <div class="aw-info">
        <span class="aw-label">${info.label}${mvp.isMyTeam ? ' <em class="aw-mine">내 팀</em>' : ''}</span>
        <b class="aw-nm">${esc(mvp.name)}</b>
        <span class="aw-tm">${CARD().logoHtml(mvp.team, 20)}<span>${esc(t ? t.city + ' ' + t.name : mvp.team)} · ${esc(mvp.pos || '')}${mvp.gp ? ' · ' + mvp.gp + '경기' : ''}</span></span>
        ${awStatsHtml(mvp)}
        <span class="aw-sub">${esc(sub)}</span>
      </div></div>`;
  }
  function awRowHtml(lg, r, opts) {
    const mvp = (r && r.mvp) || {}; const t = D.TEAM_BY_ABBR[mvp.team];
    const o = opts || {};
    return `<div class="aw-row ${mvp.isMyTeam ? 'mine' : ''}">
      <span class="aw-rk">${esc(r.short || ROUND_SHORT[r.round] || '')}</span>
      ${mvpFaceHtml(mvp, 'sm')}
      <span class="aw-rmain">
        <b>${esc(mvp.name || '—')}${mvp.isMyTeam ? ' <em class="aw-mine">내 팀</em>' : ''}</b>
        <small>${esc(r.label || ROUND_NAME[r.round] || '')} · ${esc(t ? t.abbr : (mvp.team || ''))} ${esc(r.winner || '')} ${esc(r.score || '')} ${esc(r.loser || '')}</small>
        <small class="aw-rst">${mvp.fallback ? '시리즈 기록 없음 · OVR 기준' : (f1(mvp.pts) + '점 ' + f1(mvp.reb) + '리바 ' + f1(mvp.ast) + '어시 · ' + (mvp.gp || 0) + '경기')}</small>
      </span>
      ${o.showSeason ? `<span class="awh-sea">${esc(r.season || '')}시즌</span>` : ''}
    </div>`;
  }
  function histSeasonHtml(h) {
    const champ = h.champion ? D.TEAM_BY_ABBR[h.champion] : null;
    const lines = [];
    if (h.seasonMvp) lines.push({ k: '🏆 정규시즌 MVP', mvp: h.seasonMvp, extra: (f1(h.seasonMvp.pts) + '점 ' + f1(h.seasonMvp.reb) + '리바 ' + f1(h.seasonMvp.ast) + '어시') });
    (h.roundMvps || []).forEach(r => { if (r && r.mvp && r.round !== 4) lines.push({ k: '🏅 ' + (r.label || '라운드 MVP'), mvp: r.mvp, extra: (r.winner + ' ' + r.score + ' ' + r.loser + ' · ' + (r.mvp.fallback ? '시리즈 기록 없음' : (f1(r.mvp.pts) + '점 ' + f1(r.mvp.reb) + '리바 ' + f1(r.mvp.ast) + '어시'))) }); });
    if (h.finalsMvp) lines.push({ k: '👑 파이널 MVP (파엠)', mvp: h.finalsMvp, extra: ((h.finalsMvp.winner ? h.finalsMvp.winner + ' ' + (h.finalsMvp.seriesScore || '') + ' ' + h.finalsMvp.loser + ' · ' : '') + (h.finalsMvp.fallback ? '시리즈 기록 없음' : (f1(h.finalsMvp.pts) + '점 ' + f1(h.finalsMvp.reb) + '리바 ' + f1(h.finalsMvp.ast) + '어시'))) });
    else { const fin = (h.roundMvps || []).find(r => r && r.round === 4 && r.mvp); if (fin) lines.push({ k: '👑 파이널 MVP (파엠)', mvp: fin.mvp, extra: (f1(fin.mvp.pts) + '점 ' + f1(fin.mvp.reb) + '리바 ' + f1(fin.mvp.ast) + '어시') }); }
    return `<details class="aw-hist-item"><summary><span class="aw-hs"><b>${esc(h.season)}시즌</b> <span>${champ ? ('🏆 ' + esc(teamName(h.champion))) : '우승 팀 없음'} · 리그 Lv.${esc(h.leagueLevel || 1)}</span></span><span class="small muted">${h.finalsMvp ? ('파엠 ' + esc(h.finalsMvp.name)) : (lines.length + '개 수상')}</span></summary>
      <div class="aw-hb">${lines.map(x => `<div class="aw-hist-line ${x.mvp.isMyTeam ? 'mine' : ''}"><em class="k">${x.k}</em><b>${esc(x.mvp.name)}</b><span class="small muted">${esc(x.mvp.team || '')}${x.mvp.isMyTeam ? ' · 내 팀' : ''} · ${esc(x.extra)}</span></div>`).join('') || '<p class="aw-empty">수상 기록이 없습니다.</p>'}</div>
    </details>`;
  }
  function awardsHtml(lg, st) {
    const a = ensureAwardsShape(lg);
    const rounds = a.roundMvps || [];
    const myRounds = rounds.filter(r => r && (r.winner === lg.my || r.loser === lg.my)).sort((x, y) => (y.round - x.round));
    const allRounds = rounds.slice().sort((x, y) => (x.round - y.round) || String(x.sid).localeCompare(String(y.sid)));
    const hist = (st && Array.isArray(st.awardHistory) ? st.awardHistory : []).filter(h => h && h.season !== lg.season).sort((x, y) => (Number(y.season) || 0) - (Number(x.season) || 0));
    const champ = lg.champion ? D.TEAM_BY_ABBR[lg.champion] : null;
    const smPh = lg.phase === 'regular' ? ('정규시즌 ' + (lg.day || 0) + ' / 82경기 — 82경기를 마치면 전체 30팀 개인 기록으로 자동 선정됩니다') : '아직 선정되지 않았습니다';
    const fmPh = lg.playoffs ? '플레이오프 진행 중 — NBA 파이널이 끝나면 선정됩니다' : (lg.phase === 'playin' ? '플레이인 진행 중 — NBA 파이널이 끝나면 선정됩니다' : (lg.phase === 'done' ? '아직 선정되지 않았습니다' : '정규시즌 진행 중 — NBA 파이널이 끝나면 선정됩니다'));
    const phaseTxt = lg.phase === 'regular' ? ('정규시즌 ' + (lg.day || 0) + '/82') : (lg.phase === 'playin' ? '플레이인' : (lg.phase === 'playoffs' ? '플레이오프' : '시즌 종료'));
    return `<div class="aw-wrap">
      <div class="card aw-hero">
        <div class="aw-hero-head">
          <div><div class="kick">AWARDS · ${esc(lg.season)}시즌 수상</div><h2>🏆 시즌 어워드</h2></div>
          <div class="aw-champ"><span>${esc(phaseTxt)}</span>${champ ? `<span>·</span>${CARD().logoHtml(champ.abbr, 22)}<b>${esc(teamName(champ.abbr))}</b><span>우승</span>` : ''}</div>
        </div>
        <div class="aw-grid">
          ${awTileHtml(lg, 'seasonMvp', a.seasonMvp, smPh)}
          ${awTileHtml(lg, 'finalsMvp', a.finalsMvp, fmPh)}
        </div>
      </div>
      <div class="card aw-rounds">
        <h3>🏅 플레이오프 라운드별 MVP <small class="muted">1R · 컨퍼런스 준결승 · 컨퍼런스 결승 · NBA 파이널 — 시리즈가 끝날 때마다 승리 팀 최우수 선수 선정</small></h3>
        ${myRounds.length ? `<div class="aw-list">${myRounds.map(r => awRowHtml(lg, r)).join('')}</div>` : '<p class="aw-empty">아직 내 팀이 치른 플레이오프 시리즈가 없습니다. 정규시즌 상위 6위(또는 플레이인 통과)로 플레이오프에 올라가면 각 라운드 MVP가 여기에 표시됩니다.</p>'}
        ${allRounds.length ? `<details class="aw-det" ${myRounds.length ? '' : 'open'}><summary>전체 시리즈 MVP <span>${allRounds.length}개 시리즈</span></summary><div class="aw-list">${allRounds.map(r => awRowHtml(lg, r)).join('')}</div></details>` : ''}
      </div>
      <div class="card aw-history">
        <h3>📜 지난 시즌 수상 기록 <small class="muted">과거 시즌 영구 보존 · 최근 시즌 위</small></h3>
        ${hist.length ? hist.map(histSeasonHtml).join('') : '<p class="aw-empty">아직 지난 시즌 수상 기록이 없습니다. 시즌이 끝난 뒤 <b>다음 시즌 시작</b>을 누르면 이번 시즌 수상 내역이 여기에 영구 보존됩니다.</p>'}
      </div>
    </div>`;
  }
  function bindAwards(lg, st) { /* details/summary 네이티브 토글만 사용 — 별도 바인딩 없음 */ }

  // ── bracket ──
  function seriesCardHtml(lg, s) {
    const isMe = s.hi === lg.my || s.lo === lg.my;
    const side = (abbr, wins, win) => `<div class="br-team ${win ? 'win' : ''}">${CARD().logoHtml(abbr, 22)}<b>${abbr}</b><span>${wins}</span></div>`;
    return `<div class="br-series ${isMe ? 'me' : ''} ${s.winner ? 'done' : ''}">${side(s.hi, s.winsHi, s.winner === s.hi)}${side(s.lo, s.winsLo, s.winner === s.lo)}</div>`;
  }
  function bracketHtml(lg) {
    let html = `<div class="sec"><h2>🏆 플레이인 · 플레이오프 브래킷 <small>7전 4선승 · NBA 컵 없음</small></h2>`;
    if (lg.playin) {
      const confBox = conf => {
        const pc = lg.playin[conf];
        const slotRow = s => {
          const hi = s.hi ? `<b>${s.hi}</b>` : '<b>—</b>', lo = s.lo ? `<b>${s.lo}</b>` : '<b>—</b>';
          const sc = s.game ? `${s.game.hs} : ${s.game.as}` : (s.winner ? '완료' : '대기');
          if (!s.hi) return `<div class="pi-slot"><span class="pi-nm">${esc(s.name)}</span><span class="pi-teams">${hi} vs ${lo}</span><em>${sc}</em></div>`;
          return `<div class="pi-slot ${s.winner ? 'done' : ''} ${(s.hi === lg.my || s.lo === lg.my) ? 'me' : ''}"><span class="pi-nm">${esc(s.name)}</span><span class="pi-teams">${hi} vs ${lo}</span><em>${s.winner ? (s.winner === s.hi ? s.hi : s.lo) + ' 승' + (s.game ? ' ' + s.game.hs + ':' + s.game.as : '') : '대기'}</em></div>`;
        };
        return `<div class="br-col"><h4>${conf === 'E' ? '동부' : '서부'} 플레이인 <small>${pc.done ? '7시드 ' + pc.seeds[7] + ' · 8시드 ' + pc.seeds[8] : '진행 중'}</small></h4>${pc.slots.map(slotRow).join('')}</div>`;
      };
      html += `<div class="playin-grid">${confBox('E')}${confBox('W')}</div>`;
    }
    if (lg.playoffs) {
      const po = lg.playoffs; const rounds = [];
      for (let r = 1; r <= 4; r++) {
        const list = po.series.filter(s => s.round === r);
        if (!list.length) continue;
        rounds.push(`<div class="br-col"><h4>${esc(ROUND_NAME[r])}</h4>${list.map(s => seriesCardHtml(lg, s)).join('')}</div>`);
      }
      html += `<div class="br-rounds">${rounds.join('')}</div>`;
      if (po.champion) html += `<div class="br-champ">🏆 ${lg.season}시즌 NBA 챔피언: ${CARD().logoHtml(po.champion, 30)} <b>${esc(teamName(po.champion))}</b></div>`;
    }
    html += '</div>';
    return html;
  }

  APP.modes.league = renderLeague;
  global.NBA2K_LEAGUE = { LG, ensureLeague, nextGameInfo, maxAutoCount, autoStep, startAuto, stopAuto, startDirectGame, onDirectEnd, finishDirectAsAuto, renderLeague, openStartModal, openBoxModal, openTeamRoster, advancePlayin, createLeague, finishRegular, simOtherGamesForDay, sanitizeLeague, rosterFor, aiRosterBoosted, buildMyTeamFromLineup, seriesPendingGame,
    blankAwards, computeSeasonMvp, pickSeriesMvp, finalizeSeriesMvp, ensureAwards, recordAwardHistory, awardsHtml };
})(window);
