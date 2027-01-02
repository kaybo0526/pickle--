/* NBA 2K27 Web v3.2.1 — gate.js : 로그인/회원가입 게이트 · 30팀 선택 · 대표 선수 2명 중 1명 선택 온보딩 */
(function (global) {
  'use strict';
  const APP = global.NBA2K_APP; const D = APP.D;
  const { $, $$, esc } = APP;
  const CARD = () => global.NBA2K_CARD;
  const ACCT = () => global.NBA2K_ACCT;

  const G = { tab: 'login', nick: '', pw: '', msg: '', busy: false, step: 'team', conf: 'E', team: null, routeTok: 0 };

  function gateEl() { return $('#gate'); }
  function buildTag() { return (global.NBA2K_UPDATE && global.NBA2K_UPDATE.BUILD) || ''; }
  function openUpdate() { if (global.NBA2K_UPDATE) global.NBA2K_UPDATE.openUpdateModal(); }

  async function route(me) {
    const tok = ++G.routeTok;
    if (APP.isModalOpen()) { try { APP.closeModal(); } catch (e) { } }
    if (!me || !ACCT()) { showAuth('login'); return; }
    let st = null;
    try { st = CARD().setAccount(me.id); }
    catch (e) { console.warn('setAccount', e); G.msg = '계정 데이터를 불러오지 못했습니다: ' + (e && e.message ? e.message : e); showAuth(G.tab); return; }
    if (CARD().isFresh && CARD().isFresh()) {
      // v3.2.1: 이 브라우저에 저장된 진행이 없으면 클라우드 백업에서 복구(다른 브라우저·홈 화면 웹앱에서 이어하기)
      try { const pulled = await CARD().pullCloud(me.id); if (pulled) st = pulled; } catch (e) { }
      if (tok !== G.routeTok) return;
    }
    if (!st.team || !st.onboarded) { G.step = st.team ? 'rep' : 'team'; G.team = st.team || null; showOnboarding(me); return; }
    enterApp();
  }
  function enterApp(view) {
    APP.hideGate();
    APP.renderTop();
    APP.setView(view || 'myteam');
  }
  function logout() {
    if (ACCT()) ACCT().logout();
  }

  // ── auth screen ─────────────────────────────────────────────────────────
  function showAuth(tab) {
    if (tab) G.tab = tab;
    document.body.classList.add('gated');
    const el = gateEl(); if (!el) return;
    const isLogin = G.tab !== 'signup';
    el.innerHTML = `
      <div class="gate-wrap">
        <div class="gate-card">
          <div class="gate-brand"><span class="logo">🏀</span><div><b>NBA 2K27</b><small>v${esc(APP.APP_VERSION || '3.2.1')} · Web Edition 3D</small></div></div>
          <h1>${isLogin ? '로그인' : '회원가입'}</h1>
          <p class="gate-sub">로그인하고 30개 팀 중 하나를 골라<br>나만의 선수 카드 팀을 만들어 보세요.</p>
          <div class="seg gate-tabs">
            <button type="button" data-gtab="login" class="${isLogin ? 'on' : ''}">🔑 로그인</button>
            <button type="button" data-gtab="signup" class="${isLogin ? '' : 'on'}">✨ 회원가입</button>
          </div>
          <div class="field"><label>${isLogin ? '닉네임 (또는 내 아이디)' : '닉네임'}</label><input type="text" id="gateNick" maxlength="30" placeholder="${isLogin ? '닉네임 또는 내 아이디' : '닉네임 (2~12자)'}" value="${esc(G.nick)}" autocomplete="username" autocapitalize="off" autocorrect="off" spellcheck="false"></div>
          <div class="field" style="margin-top:9px"><label>비밀번호</label><input type="password" id="gatePw" maxlength="40" placeholder="${isLogin ? '비밀번호' : '비밀번호 (4자 이상)'}" value="${esc(G.pw)}" autocomplete="${isLogin ? 'current-password' : 'new-password'}"></div>
          ${isLogin ? '' : `<div class="field" style="margin-top:9px"><label>비밀번호 확인</label><input type="password" id="gatePw2" maxlength="40" placeholder="한 번 더 입력" autocomplete="new-password"></div>`}
          <div class="gate-msg ${G.msg ? 'on' : ''}" id="gateMsg">${esc(G.msg)}</div>
          <button class="btn lg blk" id="gateSubmit" type="button" ${G.busy ? 'disabled' : ''}>${G.busy ? '처리 중…' : (isLogin ? '🔑 로그인' : '✨ 회원가입 · 시작하기')}</button>
          <p class="gate-note">섯다·서바이벌과 같은 공용 계정(<code>pickle.accounts.v1</code>)을 사용합니다. 비밀번호는 salt + SHA-256 해시로만 저장됩니다. 다른 브라우저·홈 화면 앱에서 만든 계정도 로그인됩니다.</p>
          <div class="gate-foot">
            <span class="gate-ver">v${esc(APP.APP_VERSION || '3.2.1')}${buildTag() ? ' · build ' + esc(buildTag()) : ''}</span>
            <button type="button" class="btn ghost sm" id="gateUpdBtn">🔄 업데이트</button>
          </div>
        </div>
      </div>`;
    el.classList.add('on');
    $$('#gate [data-gtab]').forEach(b => b.addEventListener('click', () => { G.msg = ''; G.busy = false; G.pw = ''; showAuth(b.dataset.gtab); }));
    const gu = $('#gateUpdBtn'); if (gu) gu.addEventListener('click', openUpdate);
    const inp = $('#gateNick'); if (inp) inp.addEventListener('input', e => { G.nick = e.target.value; });
    const pwInp = $('#gatePw'); if (pwInp) pwInp.addEventListener('input', e => { G.pw = e.target.value; });
    const submit = $('#gateSubmit');
    const run = async () => {
      if (G.busy) return;
      const nick = (($('#gateNick') || {}).value || '').trim(); const pw = ($('#gatePw') || {}).value || '';
      const pw2 = ($('#gatePw2') || {}).value;
      G.nick = nick; G.pw = pw; G.busy = true; G.msg = ''; showAuth(G.tab);
      let r;
      try { r = (G.tab === 'signup') ? await ACCT().signup(nick, pw, pw2) : await ACCT().login(nick, pw); }
      catch (e) { r = { err: '처리 중 오류가 발생했습니다: ' + (e && e.message ? e.message : e) }; }
      G.busy = false;
      if (!r || r.err) { G.msg = (r && r.err) || '로그인에 실패했습니다.'; G.busy = false; showAuth(G.tab); return; }
      G.msg = ''; G.pw = '';
      // authHook (route)가 화면을 이어서 그린다 — 라우팅 중 오류로 게이트가 멈추지 않게 감싼다
      if (global.NBA2K_ACCT && global.NBA2K_ACCT.me && global.NBA2K_ACCT.me()) {
        try { await route(global.NBA2K_ACCT.me()); }
        catch (e) { console.warn('route', e); G.msg = '로그인은 되었지만 화면을 여는 중 문제가 생겼습니다: ' + (e && e.message ? e.message : e) + ' — 새로고침해 주세요.'; G.tab = 'login'; showAuth(G.tab); }
      }
    };
    if (submit) submit.addEventListener('click', run);
    ['gateNick', 'gatePw', 'gatePw2'].forEach(id => { const f = $('#' + id); if (f) f.addEventListener('keydown', e => { if (e.key === 'Enter') run(); }); });
  }

  // ── onboarding: team select → rep player select ─────────────────────────
  function showOnboarding(me) {
    document.body.classList.add('gated');
    const el = gateEl(); if (!el) return;
    const st = CARD().state();
    if (!G.team && st && st.team) G.team = st.team;
    if (G.step === 'rep' && !G.team) G.step = 'team';
    const bodyHtml = G.step === 'rep' ? repStepHtml() : teamStepHtml();
    el.innerHTML = `
      <div class="gate-wrap ob-wrap">
        <div class="ob-top">
          <div class="gate-brand"><span class="logo">🏀</span><div><b>NBA 2K27</b><small>처음 오신 것을 환영합니다, ${esc(me.nick)}님${buildTag() ? ' · v' + esc(APP.APP_VERSION || '3.2.1') : ''}</small></div></div>
          <div class="ob-actions">
            <button class="btn ghost sm" id="obUpdBtn" type="button">🔄 업데이트</button>
            <button class="btn ghost sm" id="obLogout" type="button">로그아웃</button>
          </div>
        </div>
        <div class="ob-steps">
          <div class="ob-step ${G.step === 'team' ? 'on' : 'done'}"><i>1</i><span>30팀 중 내 팀 선택</span></div>
          <div class="ob-line"></div>
          <div class="ob-step ${G.step === 'rep' ? 'on' : ''}"><i>2</i><span>대표 선수 선택</span></div>
        </div>
        ${bodyHtml}
      </div>`;
    el.classList.add('on');
    $('#obLogout').addEventListener('click', logout);
    const obu = $('#obUpdBtn'); if (obu) obu.addEventListener('click', openUpdate);
    if (G.step === 'rep') bindRepStep(el); else bindTeamStep(el);
  }
  function teamStepHtml() {
    const teams = D.TEAMS.filter(t => t.conf === G.conf);
    return `
      <div class="ob-head">
        <div class="kick">STEP 1 · TEAM SELECT</div>
        <h1>30팀 중 나의 팀을 선택하세요</h1>
        <p>고른 팀의 실제 동부/서부 컨퍼런스가 <b>리그 모드</b>에 그대로 반영됩니다. (예: 댈러스 → 서부 컨퍼런스)</p>
      </div>
      <div class="conf-tabs ob-conf">
        <button type="button" data-obconf="E" class="${G.conf === 'E' ? 'on' : ''}">동부 컨퍼런스 (15팀)</button>
        <button type="button" data-obconf="W" class="${G.conf === 'W' ? 'on' : ''}">서부 컨퍼런스 (15팀)</button>
      </div>
      <div class="ob-team-grid">
        ${teams.map(t => `<button type="button" class="ob-team" data-obteam="${t.abbr}" style="--c1:${t.c1};--c2:${t.c2}">
          ${global.NBA2K_CARD.logoHtml(t.abbr, 46)}
          <span class="ob-tn"><b>${esc(t.city)} ${esc(t.name)}</b><small>${esc(t.abbr)} · ${t.conf === 'E' ? '동부' : '서부'}</small></span>
          <i>›</i>
        </button>`).join('')}
      </div>`;
  }
  function bindTeamStep(el) {
    el.querySelectorAll('[data-obconf]').forEach(b => b.addEventListener('click', () => { G.conf = b.dataset.obconf; showOnboarding(global.NBA2K_ACCT.me()); }));
    el.querySelectorAll('[data-obteam]').forEach(b => b.addEventListener('click', () => {
      G.team = b.dataset.obteam; G.step = 'rep'; APP.SFX.good(); showOnboarding(global.NBA2K_ACCT.me());
    }));
  }
  function repStepHtml() {
    const t = D.TEAM_BY_ABBR[G.team]; if (!t) return '';
    const reps = global.NBA2K_CARD.repPlayers(t.abbr);
    return `
      <div class="ob-head">
        <div class="kick">STEP 2 · REPRESENTATIVE PLAYER</div>
        <h1>${esc(t.city)} ${esc(t.name)} — 대표 선수 2명 중 1명을 선택하세요</h1>
        <p>선택한 선수의 <b>일반카드(OVR 60~70)</b>가 <b>우편함</b>으로 지급됩니다. 이어서 무료 선수팩 10장도 함께 도착합니다.</p>
      </div>
      <div class="ob-chosen" style="--c1:${t.c1};--c2:${t.c2}">
        ${global.NBA2K_CARD.logoHtml(t.abbr, 54)}
        <div><b>${esc(t.city)} ${esc(t.name)}</b><span>${t.conf === 'E' ? '동부 컨퍼런스' : '서부 컨퍼런스'} · ${esc(t.abbr)}</span></div>
        <button class="btn ghost sm" id="obBackTeam" type="button">← 팀 다시 선택</button>
      </div>
      <div class="ob-rep-grid">
        ${reps.map((rp, i) => {
          const disp = { name: rp.name, pos: rp.pos, num: rp.num, prof: D.profileFor(rp.name) };
          const target = global.NBA2K_CARD.repTargetOvr(t.abbr, i);
          return `<button type="button" class="ob-rep" data-obrepp="${i}" style="--c1:${t.c1};--c2:${t.c2}">
            <div class="ob-rep-top"><span class="ob-opt">${rp.option}옵션${rp.option === 1 ? ' · 에이스' : ''}</span><span class="ob-ovr">일반카드 <b>OVR ${target}</b></span></div>
            <div class="ob-rep-face">${APP.faceHtml(disp, 'obf', t.c1)}</div>
            <div class="ob-rep-nm">${esc(rp.name)}</div>
            <div class="ob-rep-meta">${esc(rp.pos)} · #${esc(rp.num)}${rp.star ? ' · 주요 선수' : ''}</div>
            <div class="ob-rep-btn">이 선수 선택 →</div>
          </button>`;
        }).join('')}
      </div>
      <p class="small muted ob-tip">💡 어떤 선수를 골라도 카드 OVR은 60~70 범위이며, 우편함에서 받은 무료 팩 10장(PG·SG·SF·PF·C 각 2명, OVR 30~50)으로 5인 선발 라인업을 꾸리게 됩니다.</p>`;
  }
  function bindRepStep(el) {
    el.querySelectorAll('[data-obrepp]').forEach(b => b.addEventListener('click', () => {
      const idx = parseInt(b.dataset.obrepp, 10) || 0;
      const r = global.NBA2K_CARD.completeOnboarding(G.team, idx);
      if (!r) { APP.toastGlobal('팀을 다시 선택해 주세요'); G.step = 'team'; showOnboarding(global.NBA2K_ACCT.me()); return; }
      APP.SFX.good();
      enterApp('mailbox');
      APP.toastGlobal('📬 우편함에 ' + r.card.name + ' 일반카드(OVR ' + r.card.ovr + ')와 무료 선수팩 10장이 도착했습니다!');
    }));
    const bk = el.querySelector('#obBackTeam'); if (bk) bk.addEventListener('click', () => { G.step = 'team'; G.conf = D.TEAM_BY_ABBR[G.team] ? D.TEAM_BY_ABBR[G.team].conf : G.conf; showOnboarding(global.NBA2K_ACCT.me()); });
  }

  global.NBA2K_GATE = { route, showAuth, showOnboarding, enterApp, G };
})(window);
