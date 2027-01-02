/* NBA 2K27 Web v4.0.0 — home.js : 홈 화면(4카드) · 경기 서브메뉴(리그모드/친구와 매치/콘테스트) · 7일 출석 체크 · 이벤트 탭
 *  출석: 한국 시간(Asia/Seoul) YYYY-MM-DD 기준 하루 1회 · 1~7일차 코인 + 7일차 올스타 카드팩(올스타 1장) · 계정별 영구 저장(st.attendance)
 *  이벤트: 진행 중 이벤트 카드 + 조건 달성 시 원클릭 보상 수령(st.events.claimed) · 미수령 배지
 */
(function (global) {
  'use strict';
  const APP = global.NBA2K_APP; if (!APP) return;
  const D = APP.D, S = APP.S, SFX = APP.SFX;
  const { $, $$, esc, fmt } = APP;
  const CARD = () => global.NBA2K_CARD;

  // ── 7일 출석 보상 ──
  const ATT_REWARDS = [
    { day: 1, coin: 100 },
    { day: 2, coin: 150 },
    { day: 3, coin: 200 },
    { day: 4, coin: 300 },
    { day: 5, coin: 400 },
    { day: 6, coin: 500 },
    { day: 7, pack: 'allstar' }
  ];
  function rewardLabel(r) { return r.pack === 'allstar' ? '올스타 카드팩 (★★★ 1장)' : (fmt(r.coin) + '원'); }

  // ── 진행 중 이벤트 ──
  const EVENTS = [
    { id: 'v400_launch', icon: '🎉', title: 'v4.0.0 대규모 업데이트 기념', desc: '성급 · 개인기 · 홈 개편 출시! 누구나 한 번만 받는 업데이트 기념 보너스', coin: 300, cond: () => true, condText: '참여만 하면 지급' },
    { id: 'season1_open', icon: '🏀', title: '시즌 1 오픈 기념 보너스', desc: '2026-27 시즌 카드 537명 공개 기념 — 한 번만 받을 수 있는 오픈 보너스', coin: 500, cond: () => true, condText: '참여만 하면 지급' },
    { id: 'playoffs_challenge', icon: '🏆', title: '플레이오프 도전 이벤트', desc: '리그 모드에서 플레이오프(플레이인 포함)에 진출하면 보상을 드립니다', coin: 1000,
      cond: st => !!((st && st.ach && st.ach.playoffs >= 1) || (st && st.league && (st.league.playoffs || st.league.phase === 'playoffs' || st.league.phase === 'done'))), condText: '플레이오프 진출' },
    { id: 'allstar_pack', icon: '⭐', title: '올스타 팩 출시 이벤트', desc: '올스타 카드(★★★)를 1장 이상 보유하면 보너스 지급', coin: 500,
      cond: st => !!(st && (st.cards || []).some(c => c && c.season === 'allstar')), condText: '올스타 카드 1장 보유' }
  ];

  // ── 시간 (한국 시간 UTC+9 고정 — DST 없음) ──
  let NOW_FN = null;
  function now() { return NOW_FN ? NOW_FN() : Date.now(); }
  function kstKey(ts) { const d = new Date((ts === undefined ? now() : ts) + 9 * 3600 * 1000); return d.toISOString().slice(0, 10); }
  function prevKey(key) { const d = new Date(key + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); }

  function attOf(st) {
    st = st || CARD().state(); if (!st) return null;
    if (!st.attendance || typeof st.attendance !== 'object') st.attendance = { last: '', day: 0, total: 0, history: [] };
    return st.attendance;
  }
  function attState(st) {
    st = st || CARD().state(); if (!st) return null;
    const a = attOf(st); const today = kstKey();
    const claimedToday = a.last === today;
    const cont = !!(a.last && prevKey(today) === a.last);
    const nextDay = claimedToday ? a.day : (cont ? ((a.day % 7) + 1) : 1);
    return { last: a.last, day: a.day || 0, total: a.total || 0, history: a.history || [], today, claimedToday, nextDay, canClaim: !claimedToday, reward: ATT_REWARDS[nextDay - 1] };
  }
  function rollAllstarCard(st) {
    const AS = global.NBA2K_ALLSTAR; if (!AS) return null;
    let a = AS.roll();
    const hasFace = name => !!(CARD().hasFaceOn && CARD().hasFaceOn(name));
    if (a && !hasFace(a.name)) { const pool = AS.players.filter(x => hasFace(x.name)); if (pool.length) a = pool[Math.floor(Math.random() * pool.length)]; }
    if (!a) return null;
    const card = AS.toCard(a, { kind: 'pack' });
    card.season = 'allstar';
    return card;
  }
  function claimAttendance() {
    const st = CARD().state(); if (!st) return null;
    const s = attState(st); if (!s || s.claimedToday) return null;
    const day = s.nextDay, rw = ATT_REWARDS[day - 1];
    const a = attOf(st);
    a.last = s.today; a.day = day; a.total = (a.total || 0) + 1;
    if (!Array.isArray(a.history)) a.history = [];
    a.history.push(s.today); if (a.history.length > 90) a.history = a.history.slice(-90);
    let card = null, coin = 0;
    if (rw.pack === 'allstar') { card = rollAllstarCard(st); if (card) CARD().addCardToState(card); }
    else { coin = rw.coin || 0; if (coin) CARD().addWon(coin); }
    CARD().save();
    return { day, reward: rw, coin, card, won: CARD().wonOf(st), cycleReset: day === 7 };
  }

  function eventsOf(st) {
    st = st || CARD().state(); if (!st) return [];
    if (!st.events || typeof st.events !== 'object') st.events = { claimed: {} };
    if (!st.events.claimed || typeof st.events.claimed !== 'object') st.events.claimed = {};
    const cl = st.events.claimed;
    return EVENTS.map(ev => {
      const ok = !!ev.cond(st); const done = !!cl[ev.id];
      return { id: ev.id, icon: ev.icon, title: ev.title, desc: ev.desc, coin: ev.coin, condText: ev.condText, done, claimedAt: cl[ev.id] || 0, eligible: ok, claimable: ok && !done };
    });
  }
  function claimEvent(id) {
    const st = CARD().state(); if (!st) return null;
    const list = eventsOf(st); const ev = list.find(x => x.id === id); if (!ev || !ev.claimable) return null;
    st.events.claimed[id] = now();
    const won = CARD().addWon(ev.coin);
    CARD().save();
    return { id, title: ev.title, coin: ev.coin, won };
  }
  function attendanceBadge(st) { const s = attState(st); return s && s.canClaim ? 1 : 0; }
  function eventBadge(st) { return eventsOf(st).filter(e => e.claimable).length; }
  function claimableCount(st) { return attendanceBadge(st) + eventBadge(st); }

  // ════════════════════════════ 홈 화면 ════════════════════════════
  function attBodyHtml(st) {
    const s = attState(st);
    const cells = ATT_REWARDS.map((r, i) => {
      const d = i + 1;
      const done = d <= s.day;
      const isNext = d === s.nextDay;
      const cls = done ? 'done' : (isNext ? 'next' : 'lock');
      return `<div class="att-day ${cls}" data-attday="${d}">
        <span class="ad-n">${d}일차</span>
        <i class="ad-ico">${r.pack === 'allstar' ? '⭐' : '🪙'}</i>
        <b>${esc(r.pack === 'allstar' ? '올스타 팩' : fmt(r.coin) + '원')}</b>
        <em>${done ? '받음 ✓' : (isNext ? (s.claimedToday ? '' : '오늘!') : '')}</em>
      </div>`;
    }).join('');
    const rw = s.reward;
    const btn = s.claimedToday
      ? `<em class="att-done">오늘 출석 완료 — ${esc(rewardLabel(rw))} 수령 ✓ · 내일 다시!</em>`
      : `<button class="btn good att-claim-btn" id="attClaimBtn" type="button">📅 오늘 출석 체크 · ${s.nextDay}일차 (${esc(rewardLabel(rw))})</button>`;
    return `<div class="att-wrap">
      <div class="att-head"><b>📅 7일 출석 체크</b><span class="small muted">한국 시간 날짜 기준 하루 1회 · 7일차에 올스타 카드팩! (7일마다 새 사이클)</span></div>
      <div class="att-grid">${cells}</div>
      <div class="att-foot">${btn}<span class="small muted">연속 출석 ${s.total}일 누적 · 계정별 영구 저장 · 오늘 ${esc(s.today)}</span></div>
    </div>`;
  }
  function eventBodyHtml(st) {
    const list = eventsOf(st);
    return `<div class="ev-list">${list.map(ev => `<div class="ev-row ${ev.done ? 'done' : (ev.claimable ? 'can' : 'lock')}" data-event="${esc(ev.id)}">
        <div class="ev-ico">${ev.icon}</div>
        <div class="ev-info"><b>${esc(ev.title)} ${ev.done ? '' : (ev.claimable ? '<i class="ev-now">진행 중</i>' : '<i class="ev-wait">조건 필요</i>')}</b>
          <span>${esc(ev.desc)}</span><small>${esc(ev.condText)} · 보상 <b>+${fmt(ev.coin)}원</b></small></div>
        ${ev.done ? '<span class="ev-done">받음 ✓</span>' : (ev.claimable ? `<button class="btn sm good ev-claim" type="button" data-evclaim="${esc(ev.id)}">🎁 받기</button>` : `<button class="btn sm ghost" type="button" disabled>${esc(ev.condText)}</button>`)}
      </div>`).join('')}</div>`;
  }
  function dealsHtml(st) {
    const tab = S.homeTab === 'event' ? 'event' : 'attend';
    const ab = attendanceBadge(st), eb = eventBadge(st);
    return `<div class="card home-deals" id="homeDeals">
      <div class="home-deal-tabs">
        <button type="button" data-htab="attend" class="${tab === 'attend' ? 'on' : ''}">📅 출석 체크${ab ? ' <i class="lp-dot">' + ab + '</i>' : ''}</button>
        <button type="button" data-htab="event" class="${tab === 'event' ? 'on' : ''}">🎉 이벤트${eb ? ' <i class="lp-dot">' + eb + '</i>' : ''}</button>
      </div>
      <div id="homeDealBody">${tab === 'attend' ? attBodyHtml(st) : eventBodyHtml(st)}</div>
    </div>`;
  }
  function bindDeals(st) {
    $$('#view-home [data-htab]').forEach(b => b.addEventListener('click', () => { SFX.ui(); S.homeTab = b.dataset.htab; renderHome(); }));
    const ac = $('#attClaimBtn');
    if (ac) ac.addEventListener('click', () => {
      const r = claimAttendance(); if (!r) { APP.toastGlobal('오늘 출석 체크는 이미 완료했습니다 — 내일 다시 오세요!'); return; }
      SFX.good(); APP.renderTop();
      let title, body;
      if (r.card) {
        const team = D.TEAM_BY_ABBR[st.team] || D.TEAM_BY_ABBR[Object.keys(D.TEAM_BY_ABBR)[0]];
        const ovr = r.card.ovr;
        title = '🎉 7일 출석 완료 — 올스타 카드팩!';
        body = `<div class="att-rew-card">
          <div class="arc-glow"></div>
          <div class="arc-card" style="${CARD().cardStyle(r.card, CARD().tierOf(ovr).color)}">
            <div class="arc-top"><span class="arc-ovr">${ovr}</span><span class="arc-pos">${esc(r.card.pos)}</span></div>
            <div class="arc-face">${APP.faceHtml({ name: r.card.name, pos: r.card.pos, num: r.card.num, prof: D.profileFor(r.card.name) }, 'fill', team.c1)}</div>
            <div class="arc-nm">${esc(r.card.name)}</div>
            <div class="arc-stars">${CARD().starsHtml(r.card)} <small>올스타 카드</small></div>
          </div>
          <p class="small muted">7일 연속 출석 보상으로 올스타 카드 1장이 나의 팀 카드에 추가되었습니다! (★★★ · 개인기 6종 전부 해금)</p>
        </div>`;
      } else {
        title = '📅 ' + r.day + '일차 출석 체크 완료!';
        body = `<div class="att-rew-coin"><div class="arc-glow"></div><div class="arc-ico">🪙</div><div class="arc-k">${r.day}일차 출석 보상</div><div class="arc-amt">+<b>${fmt(r.coin)}</b>원</div><p class="small muted">보유 금액 <b>${fmt(r.won)}원</b>${r.day === 7 ? ' · 7일 사이클 완료! 내일부터 새 사이클이 시작됩니다' : ' · 내일 ' + (r.day + 1) + '일차 보상이 기다립니다'}</p></div>`;
      }
      APP.modal(title, body, '<button class="btn good" data-close="1" type="button">확인</button>', () => { if (S.view === 'home') renderHome(); });
      renderHome();
    });
    $$('#view-home [data-evclaim]').forEach(b => b.addEventListener('click', () => {
      const r = claimEvent(b.dataset.evclaim); if (!r) { APP.toastGlobal('아직 조건을 달성하지 않았거나 이미 받은 이벤트입니다'); return; }
      SFX.good(); APP.renderTop();
      APP.toastGlobal('🎁 ' + r.title + ' 보상 +' + fmt(r.coin) + '원 수령! (보유 ' + fmt(r.won) + '원)');
      renderHome();
    }));
  }

  function renderHome() {
    const el = $('#view-home'); if (!el) return;
    const st = CARD().state(); if (!st || !st.team) return;
    const team = D.TEAM_BY_ABBR[st.team];
    const won = CARD().wonOf(st);
    const ovr = (function () { try { return CARD().teamOvrOfCards ? 0 : 0; } catch (e) { return 0; } })();
    const cards = st.cards.length;
    const stand = (CARD().starters(st) || []).map(c => CARD().effectiveOvr(c, 0));
    const teamOvr = stand.length ? Math.round(stand.reduce((a, b) => a + b, 0) / stand.length) : 0;
    const achN = global.NBA2K_PROGRESS ? global.NBA2K_PROGRESS.claimableCount(st) : 0;
    const un = CARD().unclaimed(st).length;
    const dealsBadge = claimableCount(st);
    const lg = st.league; const lgLine = lg ? (lg.phase === 'regular' ? '정규시즌 ' + (lg.day || 0) + '/82 진행 중' : (lg.phase === 'playin' ? '플레이인' : (lg.phase === 'playoffs' ? '🔥 플레이오프 진행 중' : '시즌 종료'))) : '새 시즌 시작 전';
    const HOME_CARDS = [
      { go: 'myteam', ico: '🃏', title: '나의 팀', desc: '선발 라인업 · 카드 강화 · 같은 팀 시너지', meta: '팀 OVR ' + teamOvr + ' · 카드 ' + cards + '장', badge: un ? '우편 ' + un : '' },
      { go: 'play', ico: '🏆', title: '경기', desc: '리그모드 · 친구와 매치 · 콘테스트', meta: lgLine, badge: '' },
      { go: 'achievements', ico: '🏅', title: '업적', desc: '도전 과제 달성하고 원(₩) 보상 받기', meta: achN ? '받을 보상 ' + achN + '개' : '진행 중', badge: achN ? String(achN) : '' },
      { go: 'shop', ico: '🛒', title: '상점', desc: '카드팩 구매 · 보유 원으로 선수 영입', meta: fmt(won) + '원 보유', badge: '' }
    ];
    el.innerHTML = `
      <div class="home-hero" style="--c1:${team.c1};--c2:${team.c2}">
        <div class="hh-team">${CARD().logoHtml(team.abbr, 52)}<div><b>${esc(team.city)} ${esc(team.name)}</b><span>${team.conf === 'E' ? '동부' : '서부'} · 팀 OVR <strong>${teamOvr}</strong> · 보유 <strong>${fmt(won)}원</strong></span></div></div>
        <div class="hh-chips">
          <button class="hh-chip" id="homeAttChip" type="button">📅 출석${attendanceBadge(st) ? ' <i class="lp-dot">' + attendanceBadge(st) + '</i>' : ''}</button>
          <button class="hh-chip" id="homeEvChip" type="button">🎉 이벤트${eventBadge(st) ? ' <i class="lp-dot">' + eventBadge(st) + '</i>' : ''}</button>
          <button class="hh-chip" id="homeMailChip" type="button">📬 우편함${un ? ' <i class="lp-dot">' + un + '</i>' : ''}</button>
        </div>
      </div>
      <div class="home-cards" id="homeCards">
        ${HOME_CARDS.map(c => `<button type="button" class="home-big" data-home-go="${c.go}">
          <span class="hb-ico">${c.ico}</span>
          <span class="hb-t"><b>${esc(c.title)}</b><span>${esc(c.desc)}</span></span>
          <em class="hb-meta">${esc(c.meta)}</em>
          ${c.badge ? `<i class="hb-badge">${esc(c.badge)}</i>` : ''}
          <span class="hb-go">→</span>
        </button>`).join('')}
      </div>
      ${dealsHtml(st)}
      <div class="home-foot">
        <button class="btn ghost sm" id="homeGuideBtn" type="button">❓ 가이드 · 조작법</button>
        <button class="btn ghost sm" id="homeInfoBtn" type="button">ℹ️ 패치 노트</button>
        <span class="small muted">NBA 2K27 v${esc(APP.APP_VERSION)}${dealsBadge ? ' · 받을 보상 ' + dealsBadge + '개' : ''}</span>
      </div>`;
    $$('#view-home [data-home-go]').forEach(b => b.addEventListener('click', () => {
      SFX.init(); SFX.ui();
      const go = b.dataset.homeGo;
      if (go === 'myteam') APP.setView('myteam');
      else if (go === 'play') { S.playBack = 'home'; APP.setView('play'); }
      else if (go === 'achievements') APP.setView('achievements');
      else if (go === 'shop') APP.setView('shop');
    }));
    const attC = $('#homeAttChip'); if (attC) attC.addEventListener('click', () => { SFX.ui(); S.homeTab = 'attend'; renderHome(); const d = $('#homeDeals'); if (d) d.scrollIntoView({ behavior: 'smooth', block: 'center' }); });
    const evC = $('#homeEvChip'); if (evC) evC.addEventListener('click', () => { SFX.ui(); S.homeTab = 'event'; renderHome(); const d = $('#homeDeals'); if (d) d.scrollIntoView({ behavior: 'smooth', block: 'center' }); });
    const mailC = $('#homeMailChip'); if (mailC) mailC.addEventListener('click', () => { SFX.ui(); APP.setView('mailbox'); });
    const gb = $('#homeGuideBtn'); if (gb) gb.addEventListener('click', () => { SFX.ui(); if (global.NBA2K_GUIDE) global.NBA2K_GUIDE.open(); });
    const ib = $('#homeInfoBtn'); if (ib) ib.addEventListener('click', () => { SFX.ui(); if (global.NBA2K_UPDATE) global.NBA2K_UPDATE.openPatchNotes(); });
    bindDeals(st);
  }

  // ════════════════════════════ 경기 서브메뉴 ════════════════════════════
  function renderPlay() {
    const el = $('#view-play'); if (!el) return;
    const st = CARD().state(); if (!st || !st.team) return;
    const lg = st.league;
    const PLAY = [
      { go: 'league', ico: '🏆', title: '리그 모드', desc: '정규시즌 82경기 → 플레이인 → 플레이오프 → 파이널. 직접 플레이와 자동 진행으로 시즌을 치릅니다.', meta: lg ? (lg.season || 1) + '시즌 · ' + (lg.phase === 'regular' ? '정규시즌 ' + (lg.day || 0) + '/82' : (lg.phase === 'playoffs' ? '🔥 플레이오프' : (lg.phase === 'playin' ? '플레이인' : '시즌 종료'))) : '새 리그 시작', cls: 'league' },
      { go: 'friend', ico: '👥', title: '친구와 매치', desc: '친구와 실시간 대전! 나의 팀 선발 라인업 그대로 1~4쿼터 매치를 치릅니다.', meta: '실시간 방 코드 대전', cls: 'friend' },
      { go: 'contest', ico: '🎮', title: '콘테스트', desc: '새로운 콘테스트를 준비하고 있습니다. 곧 이곳에서 만나요!', meta: 'COMING SOON', cls: 'contest' }
    ];
    el.innerHTML = `
      <div class="win-head">
        <div><div class="kick">PLAY · 경기</div><h1>경기</h1><p>어떤 방식으로 경기를 치를지 고르세요.</p></div>
        <button class="btn ghost sm" id="playBackHome" type="button">← 홈으로</button>
      </div>
      <div class="play-cards" id="playCards">
        ${PLAY.map(p => `<button type="button" class="play-big ${p.cls}" data-play-go="${p.go}">
          <span class="pb-ico">${p.ico}</span>
          <span class="pb-t"><b>${esc(p.title)}</b><span>${esc(p.desc)}</span></span>
          <em class="pb-meta">${esc(p.meta)}</em>
          <span class="pb-go">→</span>
        </button>`).join('')}
      </div>`;
    $$('#view-play [data-play-go]').forEach(b => b.addEventListener('click', () => {
      SFX.init(); SFX.ui();
      const go = b.dataset.playGo;
      APP.setView(go === 'contest' ? 'contest' : go);
    }));
    const bh = $('#playBackHome'); if (bh) bh.addEventListener('click', () => { SFX.ui(); APP.setView('home'); });
  }

  APP.modes.home = renderHome;
  APP.modes.play = renderPlay;
  global.NBA2K_HOME = {
    ATT_REWARDS, EVENTS, kstKey, attState, claimAttendance, eventsOf, claimEvent,
    attendanceBadge, eventBadge, claimableCount, renderHome, renderPlay, rewardLabel,
    _nowFn: fn => { NOW_FN = fn || null; }
  };
})(window);
