/* NBA 2K27 Web v3.0.0 — friendlog.js
 * 친구와 매치 기록: 최근 10경기 · 24시간 하이라이트 · 최대 5경기 영구 저장 · 선수별 평균/최다 득점 집계
 */
(function (global) {
  'use strict';
  const APP = global.NBA2K_APP; const D = APP.D;
  const { $, $$, esc } = APP;
  const CARD = () => global.NBA2K_CARD;
  const DAY_MS = 24 * 3600 * 1000;

  function stF() { const st = CARD().state(); if (!st) return null; if (!st.friend) st.friend = { recent: [], saved: [] }; if (!Array.isArray(st.friend.recent)) st.friend.recent = []; if (!Array.isArray(st.friend.saved)) st.friend.saved = []; return st.friend; }
  function isSaved(fr, id) { return fr.saved.some(s => s.id === id); }
  function dtStr(ts) { try { const d = new Date(ts); const p = n => String(n).padStart(2, '0'); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()); } catch (e) { return ''; } }

  function cleanup(fr) {
    fr = fr || stF(); if (!fr) return;
    const now = Date.now(); let ch = false;
    fr.recent.forEach(r => {
      if (!r.savedFlag && !isSaved(fr, r.id) && r.ts && (now - r.ts > DAY_MS)) {
        if ((r.highlights && r.highlights.length) || !r.hlExpired) { r.highlights = []; r.hlExpired = true; ch = true; }
      }
    });
    if (ch) CARD().save();
  }

  function buildHighlights(role, hlRaw, myBox, oppBox) {
    if (!hlRaw || !hlRaw.length) return [];
    const myNames = {}; (myBox || []).forEach(p => { myNames[p.name] = 1; });
    const oppNames = {}; (oppBox || []).forEach(p => { oppNames[p.name] = 1; });
    const out = [];
    for (const e of hlRaw) {
      if (!e || (e.k !== 'made' && e.k !== 'block')) continue;
      let side = null;
      if (e.side === 'home') side = role === 'host' ? 'my' : 'opp';
      else if (e.side === 'away') side = role === 'host' ? 'opp' : 'my';
      else side = myNames[e.name] ? 'my' : (oppNames[e.name] ? 'opp' : 'opp');
      const sc = e.sc || { home: 0, away: 0 };
      const ms = role === 'host' ? sc.home : sc.away; const os = role === 'host' ? sc.away : sc.home;
      const q = e.q || 1, c = Math.max(0, Math.round(e.c || 0));
      const clutch = q >= 4 && c <= 60 && Math.abs(ms - os) <= 5;
      out.push({ q, c, k: e.k, side, name: e.name || '', pts: e.pts || 0, st: e.st || '', green: !!e.green, foul: !!e.foul, ms, os, clutch });
    }
    return out.slice(-260);
  }

  function addFromResult(role, res, cfg, hlRaw) {
    const st = CARD().state(); if (!st || !res || !res.score) return null;
    const fr = stF();
    const mySide = role === 'host' ? 'home' : 'away'; const oppSide = mySide === 'home' ? 'away' : 'home';
    const myScore = res.score[mySide] || 0, oppScore = res.score[oppSide] || 0;
    const boxMy = (res.box && res.box[mySide]) || []; const boxOpp = (res.box && res.box[oppSide]) || [];
    const pickP = p => ({ name: p.name, pos: p.pos || '', pts: p.pts || 0, reb: p.reb || 0, ast: p.ast || 0, stl: p.stl || 0, blk: p.blk || 0, fgm: p.fgm || 0, fga: p.fga || 0, tpm: p.tpm || 0, tpa: p.tpa || 0, ftm: p.ftm || 0, fta: p.fta || 0, tov: p.tov || 0, pf: p.pf || 0 });
    const qs = res.quarterScores || { home: [], away: [] };
    const fi = (cfg && cfg.friendInfo) || {};
    const homeObj = res.home || (cfg && cfg.home) || {}; const awayObj = res.away || (cfg && cfg.away) || {};
    const myTeamObj = mySide === 'home' ? homeObj : awayObj; const oppTeamObj = oppSide === 'home' ? homeObj : awayObj;
    const rec = {
      id: 'f' + Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36),
      ts: Date.now(),
      myNick: fi.myNick || '', oppNick: fi.oppNick || '친구',
      myTeam: myTeamObj.name || '', myAbbr: myTeamObj.abbr || '', oppTeam: oppTeamObj.name || '', oppAbbr: oppTeamObj.abbr || '',
      myScore, oppScore, win: myScore > oppScore,
      quarters: { my: (qs[mySide] || []).slice(), opp: (qs[oppSide] || []).slice() },
      players: boxMy.map(pickP), oppPlayers: boxOpp.map(pickP),
      highlights: buildHighlights(role, hlRaw, boxMy, boxOpp), hlExpired: false, savedFlag: false
    };
    fr.recent.unshift(rec);
    fr.recent = fr.recent.slice(0, 10);
    cleanup(fr);
    CARD().save();
    return rec;
  }

  function saveGame(id) {
    const fr = stF(); if (!fr) return { err: 'no state' };
    const r = fr.recent.find(x => x.id === id); if (!r) return { err: '기록을 찾을 수 없습니다' };
    if (isSaved(fr, id)) return { err: '이미 저장된 경기입니다' };
    if (fr.saved.length >= 5) return { full: true };
    fr.saved.unshift(Object.assign({}, r, { savedFlag: true, savedAt: Date.now(), highlights: (r.highlights || []).slice() }));
    CARD().save();
    return { ok: true, count: fr.saved.length };
  }
  function replaceSaved(oldId, newId) {
    const fr = stF(); if (!fr) return { err: 'no state' };
    const r = fr.recent.find(x => x.id === newId); if (!r) return { err: '기록을 찾을 수 없습니다' };
    const i = fr.saved.findIndex(s => s.id === oldId); if (i < 0) return { err: '교체할 저장 경기를 찾을 수 없습니다' };
    fr.saved[i] = Object.assign({}, r, { savedFlag: true, savedAt: Date.now(), highlights: (r.highlights || []).slice() });
    CARD().save();
    return { ok: true };
  }
  function deleteSaved(id) {
    const fr = stF(); if (!fr) return;
    fr.saved = fr.saved.filter(s => s.id !== id);
    CARD().save();
  }

  // ── 집계 ──
  function aggregates() {
    const fr = stF(); if (!fr) return null;
    const map = {};
    fr.recent.forEach(r => { map[r.id] = r; });
    fr.saved.forEach(s => { map[s.id] = s; });
    const list = Object.values(map).sort((a, b) => b.ts - a.ts);
    const agg = { gp: list.length, wins: 0, losses: 0, avgFor: 0, avgAgainst: 0, players: [], topGame: null };
    if (!list.length) return agg;
    let tf = 0, ta = 0; const pm = {};
    list.forEach(r => {
      if (r.win) agg.wins++; else agg.losses++;
      tf += r.myScore; ta += r.oppScore;
      (r.players || []).forEach(p => {
        let s = pm[p.name]; if (!s) s = pm[p.name] = { name: p.name, gp: 0, pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, hi: 0 };
        s.gp++; s.pts += p.pts; s.reb += p.reb; s.ast += p.ast; s.stl += p.stl; s.blk += p.blk; s.fgm += p.fgm; s.fga += p.fga; s.tpm += p.tpm; s.tpa += p.tpa;
        if (p.pts > s.hi) s.hi = p.pts;
        if (!agg.topGame || p.pts > agg.topGame.pts) agg.topGame = { name: p.name, pts: p.pts, oppNick: r.oppNick || '친구', ts: r.ts, win: r.win };
      });
    });
    agg.avgFor = tf / list.length; agg.avgAgainst = ta / list.length;
    agg.players = Object.values(pm).map(s => Object.assign(s, {
      ppg: s.gp ? s.pts / s.gp : 0, rpg: s.gp ? s.reb / s.gp : 0, apg: s.gp ? s.ast / s.gp : 0, spg: s.gp ? s.stl / s.gp : 0, bpg: s.gp ? s.blk / s.gp : 0,
      fgp: s.fga ? s.fgm / s.fga * 100 : 0
    })).sort((a, b) => (b.ppg - a.ppg) || (b.gp - a.gp));
    return agg;
  }

  // ── 하이라이트 모달 ──
  function hlDesc(h) {
    if (h.k === 'block') return '🚫 블록!';
    const what = h.st === 'dunk' ? '덩크' : h.st === 'three' ? '3점슛' : h.st === 'layup' ? '레이업' : h.st === 'floater' ? '플로터' : '점프슛';
    return (h.clutch ? '🔥 클러치 ' : '') + '+' + h.pts + ' ' + what + (h.foul ? ' · 앤드원!' : '') + (h.green ? ' · GREEN' : '');
  }
  function qStr(q, c) { const m = Math.floor(c / 60), s = Math.floor(c % 60); return (q <= 4 ? q + 'Q' : 'OT' + (q - 4)) + ' ' + m + ':' + String(s).padStart(2, '0'); }
  function openHighlightModal(rec) {
    const saved = isSaved(stF(), rec.id) || rec.savedFlag;
    const older = rec.ts && (Date.now() - rec.ts > DAY_MS);
    let hls = rec.highlights || [];
    let expired = rec.hlExpired || (!hls.length && older && !saved);
    let body = `<div class="hl-head">
        <div class="hl-sc ${rec.win ? 'w' : 'l'}"><span>${rec.win ? '승리' : '패배'}</span><b>${rec.myScore} : ${rec.oppScore}</b></div>
        <div class="hl-meta"><b>${esc(rec.myNick || '나')} (${esc(rec.myAbbr || '')}) vs ${esc(rec.oppNick || '친구')} (${esc(rec.oppAbbr || '')})</b><span>${esc(dtStr(rec.ts))}${saved ? ' · ⭐ 저장된 경기 (하이라이트 영구 보존)' : (older ? ' · 24시간 경과' : ' · 24시간 이내')}</span></div>
      </div>`;
    if (hls.length) {
      body += `<div class="hl-list">${hls.map(h => `<div class="hl-row ${h.side} ${h.clutch ? 'clutch' : ''}"><span class="hl-time">${qStr(h.q, h.c)}</span><span class="hl-ico">${h.side === 'my' ? '🟠' : '⚪'}</span><span class="hl-txt"><b>${esc(h.name)}</b> ${esc(hlDesc(h))}</span><span class="hl-sc2">${h.ms}-${h.os}</span></div>`).join('')}</div>`;
    } else {
      body += `<div class="hl-expired"><b>${expired ? '⏳ 하이라이트가 만료되었습니다' : '하이라이트 기록이 없습니다'}</b><span>${expired ? '하이라이트는 경기 후 24시간 동안만 보관됩니다. 저장한 경기는 하이라이트가 영구 보존됩니다.' : '이 경기에서는 하이라이트 이벤트가 기록되지 않았습니다.'}</span></div>`;
    }
    // 선수 박스
    if (rec.players && rec.players.length) {
      body += `<div class="sec-h" style="margin-top:12px"><h3>내 선수 기록</h3></div><div class="table-wrap"><table class="tbl"><thead><tr><th>선수</th><th class="num">PTS</th><th class="num">REB</th><th class="num">AST</th><th class="num">STL</th><th class="num">BLK</th><th class="num">FG</th><th class="num">3P</th></tr></thead><tbody>${rec.players.map(p => `<tr><td>${esc(p.name)} <small class="muted">${esc(p.pos || '')}</small></td><td class="num"><b>${p.pts}</b></td><td class="num">${p.reb}</td><td class="num">${p.ast}</td><td class="num">${p.stl}</td><td class="num">${p.blk}</td><td class="num">${p.fgm}/${p.fga}</td><td class="num">${p.tpm}/${p.tpa}</td></tr>`).join('')}</tbody></table></div>`;
    }
    APP.modal('🎬 경기 하이라이트 — ' + esc(dtStr(rec.ts)), body, '<button class="btn ghost" data-close="1" type="button">닫기</button>');
  }

  // ── 로비 섹션 HTML ──
  function recRowHtml(rec, savedView) {
    const saved = isSaved(stF(), rec.id) || rec.savedFlag;
    const hls = rec.highlights || [];
    const older = rec.ts && (Date.now() - rec.ts > DAY_MS);
    const hlBadge = hls.length ? `<span class="badge o">🎬 하이라이트 ${hls.length}</span>` : (older && !saved ? '<span class="badge">하이라이트 만료</span>' : '<span class="badge">하이라이트 없음</span>');
    return `<div class="frec-row ${rec.win ? 'w' : 'l'}" data-frec="${esc(rec.id)}">
      <span class="fr-res">${rec.win ? '승' : '패'}</span>
      ${CARD().logoHtml(rec.oppAbbr || '', 30)}
      <span class="fr-info"><b>vs ${esc(rec.oppNick || '친구')}</b><small>${esc(rec.oppTeam || '')} · ${esc(dtStr(rec.ts))}</small></span>
      <span class="fr-score"><b>${rec.myScore}</b> : ${rec.oppScore}</span>
      <span class="fr-hl">${hlBadge}</span>
      <span class="fr-btns"><button class="btn sm ghost" data-fhl="${esc(rec.id)}" type="button">하이라이트</button>${savedView ? `<button class="btn sm danger" data-fdel-saved="${esc(rec.id)}" type="button">삭제</button>` : (saved ? '<span class="badge g">⭐ 저장됨</span>' : `<button class="btn sm" data-fsave="${esc(rec.id)}" type="button">저장</button>`)}</span>
    </div>`;
  }
  function lobbySectionsHtml() {
    const fr = stF(); if (!fr) return '';
    cleanup(fr);
    const agg = aggregates();
    const recentHtml = fr.recent.length ? fr.recent.map(r => recRowHtml(r, false)).join('') : '<p class="small muted" style="margin:0">아직 친구와의 경기가 없습니다. 방을 만들고 친구를 초대해 첫 경기를 치러 보세요.</p>';
    const savedHtml = fr.saved.length ? fr.saved.map(r => recRowHtml(r, true)).join('') : '<p class="small muted" style="margin:0">저장된 경기가 없습니다. 최근 경기에서 <b>저장</b>을 누르면 하이라이트까지 영구 보관됩니다 (최대 5경기).</p>';
    let aggHtml = '';
    if (agg.gp) {
      const pRows = agg.players.slice(0, 10).map(p => `<tr><td><b>${esc(p.name)}</b></td><td class="num">${p.gp}</td><td class="num"><b>${p.ppg.toFixed(1)}</b></td><td class="num">${p.rpg.toFixed(1)}</td><td class="num">${p.apg.toFixed(1)}</td><td class="num">${p.spg.toFixed(1)}</td><td class="num">${p.bpg.toFixed(1)}</td><td class="num">${p.fgp ? p.fgp.toFixed(1) + '%' : '—'}</td></tr>`).join('');
      aggHtml = `<div class="frec-agg">
        <div class="agg-card"><span>최근·저장 경기 전적</span><b>${agg.wins}승 ${agg.losses}패</b><small>총 ${agg.gp}경기 · 평균 ${agg.avgFor.toFixed(1)}득점 / ${agg.avgAgainst.toFixed(1)}실점</small></div>
        <div class="agg-card hl"><span>👑 최다 득점</span><b>${agg.topGame ? agg.topGame.pts + '점' : '—'}</b><small>${agg.topGame ? esc(agg.topGame.name) + ' · vs ' + esc(agg.topGame.oppNick) + ' (' + dtStr(agg.topGame.ts) + ')' : ''}</small></div>
        <div class="agg-card"><span>선수별 평균 스탯</span><div class="table-wrap" style="margin-top:6px"><table class="tbl"><thead><tr><th>선수</th><th class="num">경기</th><th class="num">PPG</th><th class="num">RPG</th><th class="num">APG</th><th class="num">SPG</th><th class="num">BPG</th><th class="num">FG%</th></tr></thead><tbody>${pRows}</tbody></table></div></div>
      </div>`;
    } else {
      aggHtml = '<p class="small muted" style="margin:0">친구와 경기를 치르면 선수별 평균 스탯과 최다 득점 기록이 여기에 집계됩니다.</p>';
    }
    return `
      <div class="card frec-card" id="frecRecent">
        <h3>🕘 최근 10경기 <small class="muted" style="font-weight:400;font-size:11.5px">24시간 이내 경기는 하이라이트 보관 · 1일이 지나면 하이라이트만 만료</small></h3>
        <div class="frec-list">${recentHtml}</div>
      </div>
      <div class="card frec-card" id="frecSaved">
        <h3>⭐ 저장된 경기 <small class="muted" style="font-weight:400;font-size:11.5px">최대 5경기 영구 저장 (하이라이트 포함) · ${fr.saved.length}/5</small></h3>
        <div class="frec-list">${savedHtml}</div>
      </div>
      <div class="card frec-card" id="frecAgg">
        <h3>📊 친구 대전 기록 집계 <small class="muted" style="font-weight:400;font-size:11.5px">최근 10경기 + 저장 경기 기준</small></h3>
        ${aggHtml}
      </div>`;
  }

  function openReplaceModal(newId, rerender) {
    const fr = stF();
    const body = `<p class="small muted" style="margin:0 0 10px"><b>저장된 경기가 이미 5경기</b>입니다. 최대 5경기까지 저장할 수 있어요. 교체할 경기를 고르거나, 저장된 경기를 삭제한 뒤 다시 저장해 주세요.</p>
      <div class="frec-list">${fr.saved.map(s => `<div class="frec-row ${s.win ? 'w' : 'l'}"><span class="fr-res">${s.win ? '승' : '패'}</span>${CARD().logoHtml(s.oppAbbr || '', 30)}<span class="fr-info"><b>vs ${esc(s.oppNick || '친구')}</b><small>${esc(dtStr(s.ts))} · ${s.myScore}:${s.oppScore}</small></span><span class="fr-btns"><button class="btn sm" data-frep="${esc(s.id)}" type="button">이 경기와 교체</button><button class="btn sm danger" data-fdel-saved="${esc(s.id)}" type="button">삭제</button></span></div>`).join('')}</div>`;
    APP.modal('⭐ 저장 공간이 가득 찼습니다 (5/5)', body, '<button class="btn ghost" data-close="1" type="button">취소</button>');
    $$('#modalRoot [data-frep]').forEach(b => b.addEventListener('click', () => {
      const r = replaceSaved(b.dataset.frep, newId); APP.closeModal();
      if (r && r.ok) { APP.SFX.good(); APP.toastGlobal('저장 경기를 교체했습니다 (5/5)'); } else APP.toastGlobal((r && r.err) || '교체하지 못했습니다');
      cleanup(); if (rerender) rerender();
    }));
    $$('#modalRoot [data-fdel-saved]').forEach(b => b.addEventListener('click', () => {
      deleteSaved(b.dataset.fdel_saved || b.dataset.fdelSaved); cleanup(); APP.closeModal(); APP.toastGlobal('저장된 경기를 삭제했습니다'); if (rerender) rerender();
    }));
  }

  function bindLobby(root, rerender) {
    const fr = stF(); if (!fr) return;
    const allRec = id => fr.recent.find(r => r.id === id) || fr.saved.find(r => r.id === id);
    $$('[data-fhl]', root).forEach(b => b.addEventListener('click', () => { const r = allRec(b.dataset.fhl); if (r) { APP.SFX.ui(); openHighlightModal(r); } }));
    $$('[data-fsave]', root).forEach(b => b.addEventListener('click', () => {
      const id = b.dataset.fsave; const r = saveGame(id);
      if (r && r.full) { openReplaceModal(id, rerender); return; }
      if (r && r.err) { APP.toastGlobal(r.err); return; }
      APP.SFX.good(); APP.toastGlobal('⭐ 경기를 저장했습니다 (' + r.count + '/5) — 하이라이트가 영구 보존됩니다'); cleanup(); if (rerender) rerender();
    }));
    $$('[data-fdel-saved]', root).forEach(b => b.addEventListener('click', () => {
      const id = b.dataset.fdelSaved || b.getAttribute('data-fdel-saved'); deleteSaved(id); cleanup(); APP.SFX.ui(); APP.toastGlobal('저장된 경기를 삭제했습니다'); if (rerender) rerender();
    }));
  }

  global.NBA2K_FREC = { addFromResult, cleanup, saveGame, replaceSaved, deleteSaved, aggregates, lobbySectionsHtml, bindLobby, openHighlightModal, openReplaceModal, hlDesc, qStr, stF, DAY_MS };
})(window);
