/* NBA 2K27 Web v2.2.0 — modes.js : 나의 팀(MY TEAM) window shell (4 sub-tabs), AI 대전(AI MATCH) window, guide modal */
(function (global) {
  'use strict';
  const APP = global.NBA2K_APP; const D = APP.D, S = APP.S, SFX = APP.SFX, K = APP.K;
  const { $, $$, esc, fmt, load, save, clamp } = APP;
  const POS_ORDER = APP.POS_ORDER;

  // ════════════════════════════ MY TEAM ════════════════════════════
  const TABS = [
    ['lineup', '팀 · 라인업', '🃏'],
    ['packs', '선수팩 뽑기', '🎁'],
    ['career', '선수 키우기', '📈'],
    ['mynba', '감독 모드', '🧠']
  ];

  function renderMyTeam() {
    const el = $('#view-myteam'); if (!el) return;
    const mt = APP.ensureMyTeam();
    const team = D.TEAM_BY_ABBR[mt.team];
    const tab = S.mtTab || 'lineup';
    if (!APP.MT || !APP.MT[tab]) S.mtTab = tab === 'lineup' ? 'lineup' : 'lineup';
    const ovr = APP.myTeamOvr();
    const starters = APP.myStarters().slice().sort((a, b) => POS_ORDER[a.pos] - POS_ORDER[b.pos]);
    let ace = starters.slice().sort((a, b) => b.ovr - a.ovr)[0] || team.roster[0];
    if (ace && (ace.number === undefined || ace.number === null)) { const ai2 = Math.max(0, team.roster.findIndex(x => x.id === ace.id)); ace = Object.assign({}, ace, { number: 4 + ai2 }); }
    // career tab: the 3D preview shows my own player while I edit him
    const bodyHtml = APP.MT[tab].html(); let showP = ace; if (tab === 'career') { if (mt.career) showP = APP.playerPoly('MYP') || APP.careerAsPlayer() || ace; else if (S.careerForm) { const f = S.careerForm; showP = { id: 'MYP', name: f.name || '내 선수', number: f.number, pos: f.pos, ovr: 0, attrs: { height: (f.h || 193) / 30.48 }, look: { h: f.h, w: f.w, skin: f.skin, hair: f.hair, hairStyle: f.hairStyle, beard: f.beard, accessory: f.accessory }, prof: null, faceUrl: S.faces.MYP || null }; } }
    const tix = Object.values(mt.tickets || {}).reduce((a, b) => a + b, 0);
    el.innerHTML = `
      <div class="win-head">
        <div><div class="kick">WINDOW 01 · MY TEAM</div><h1>나의 팀</h1><p>30개 팀 중 내 팀을 고르고 5인 라인업을 꾸립니다. <b>선수팩 뽑기</b>로 카드를 모으고, <b>선수 키우기(MyCAREER)</b>와 <b>감독 모드(MyNBA)</b>까지 한 창 안에서 이어서 즐기세요.</p></div>
        <div class="mt-badge" style="--c1:${team.c1};--c2:${team.c2}">
          <div class="ab">${esc(team.abbr)}</div>
          <div><b>${esc(team.city)} ${esc(team.name)}</b><span>팀 OVR <strong>${ovr}</strong> · ${esc(team.conf === 'E' ? '동부' : '서부')}</span></div>
        </div>
      </div>
      <div class="mt-hero">
        <div class="lobby-card" style="--c1:${team.c1};--c2:${team.c2}">
          <canvas id="lobbyCanvas" aria-label="팀 로비 3D 프리뷰"></canvas>
          <div class="v3-seg" id="lobbyView"><button type="button" data-lv="body" class="${S.lobbyView === 'face' ? '' : 'on'}">전신</button><button type="button" data-lv="face" class="${S.lobbyView === 'face' ? 'on' : ''}">얼굴</button></div>
          <div class="lobby-cap"><span>${showP === ace ? 'ACE' : '내 선수'}</span><b>#${esc(showP.number)} ${esc(showP.name)}</b><small>${esc(showP.pos)}${showP.ovr ? ' · OVR ' + showP.ovr : ''}${showP.prof ? ' · ' + showP.prof.h + 'cm · ' + showP.prof.w + 'kg' : ''}</small></div>
        </div>
        <div class="mt-main">
          <div class="mt-bar">
            <div class="seg mt-tabs">${TABS.map(([k, n, em]) => `<button type="button" data-mttab="${k}" class="${tab === k ? 'on' : ''}">${em} ${n}${k === 'packs' && tix > 0 ? ' <i class="tixdot">' + tix + '</i>' : ''}</button>`).join('')}</div>
            <button class="btn ghost sm" id="mtChangeTeam" type="button">🔄 팀 변경 (30팀)</button>
            <button class="btn ghost sm" id="mtDex" type="button">📖 선수 도감 (3D)</button>
          </div>
          <div id="mtBody">${bodyHtml}</div>
        </div>
      </div>`;
    el.querySelectorAll('[data-mttab]').forEach(b => b.addEventListener('click', () => { S.mtTab = b.dataset.mttab; S.mtSel = null; SFX.ui(); renderMyTeam(); }));
    const ct = $('#mtChangeTeam'); if (ct) ct.addEventListener('click', openTeamModal);
    const dx = $('#mtDex'); if (dx) dx.addEventListener('click', () => { SFX.ui(); APP.MT.openDex(); });
    el.querySelectorAll('[data-lv]').forEach(b => b.addEventListener('click', () => { S.lobbyView = b.dataset.lv; SFX.ui(); el.querySelectorAll('[data-lv]').forEach(q => q.classList.toggle('on', q === b)); if (S.lobby3d) S.lobby3d.setView(S.lobbyView); }));
    bindLobby(showP, team);
    if (APP.MT[tab] && APP.MT[tab].bind) APP.MT[tab].bind();
  }

  function bindLobby(ace, team) {
    if (S.lobby3d) { try { S.lobby3d.dispose(); } catch (e) { } S.lobby3d = null; }
    const cv = $('#lobbyCanvas'); if (!cv || !global.NBA2K_R3D || !global.NBA2K_R3D.hasWebGL()) return;
    setTimeout(() => {
      if (!document.body.contains(cv)) return;
      try {
        const lb = new global.NBA2K_R3D.Lobby3D(cv);
        if (!lb.ok) return;
        lb.setPlayer({ name: ace.name, number: ace.number, look: ace.look, attrs: ace.attrs, prof: ace.prof || null, faceUrl: ace.faceUrl || null }, { c1: team.c1, c2: team.c2, abbr: team.abbr });
        lb.setView(S.lobbyView || 'body'); lb.resize();
        S.lobby3d = lb;
      } catch (e) { console.warn('lobby3d', e); }
    }, 30);
  }

  function openTeamModal() {
    let conf = S.mtConf || 'W';
    const draw = () => {
      const mt = APP.ensureMyTeam();
      const body = `
        <div class="conf-tabs" style="margin-bottom:10px">
          <button type="button" data-tconf="E" class="${conf === 'E' ? 'on' : ''}">동부 컨퍼런스 (15)</button>
          <button type="button" data-tconf="W" class="${conf === 'W' ? 'on' : ''}">서부 컨퍼런스 (15)</button>
        </div>
        <div class="team-grid">${D.TEAMS.filter(t => t.conf === conf).map(t => `<button type="button" class="tchip ${mt.team === t.abbr ? 'sel' : ''}" data-tteam="${t.abbr}" style="--c1:${t.c1}"><b>${t.abbr}</b><span>${esc(t.city)} ${esc(t.name)}</span><i>${t.ovr}</i></button>`).join('')}</div>`;
      APP.modal('🔄 나의 팀 선택 — 30개 팀', body, '<button class="btn ghost" data-close="1" type="button">닫기</button>', null, {});
      const root = $('#modalRoot');
      root.querySelectorAll('[data-tconf]').forEach(b => b.addEventListener('click', () => { conf = b.dataset.tconf; S.mtConf = conf; SFX.ui(); APP.closeModal(); draw(); }));
      root.querySelectorAll('[data-tteam]').forEach(b => b.addEventListener('click', () => {
        const mt = APP.ensureMyTeam(); const ab = b.dataset.tteam;
        if (mt.team !== ab) {
          mt.team = ab; const t = D.TEAM_BY_ABBR[ab];
          const ids = t.roster.map(p => p.id).concat((mt.cards || []).map(c => c.id));
          if (mt.career && mt.career.added) ids.push('MYP');
          mt.order = ids;
          save(K.team, mt); SFX.good(); APP.toastGlobal(t.city + ' ' + t.name + ' — 나의 팀으로 선택!');
        }
        APP.closeModal(); renderMyTeam();
      }));
    };
    draw();
  }

  // ════════════════════════════ AI MATCH ════════════════════════════
  function renderAi() {
    const el = $('#view-ai'); if (!el) return;
    const mt = APP.ensureMyTeam(); const my = D.TEAM_BY_ABBR[mt.team]; const opp = D.TEAM_BY_ABBR[S.ai.opp] || D.TEAM_BY_ABBR['LAL'];
    const myOvr = APP.myTeamOvr();
    const starters = APP.myStarters().slice().sort((a, b) => POS_ORDER[a.pos] - POS_ORDER[b.pos]);
    const qs = [[1, '1분'], [2, '2분'], [3, '3분'], [12, '12분']];
    const courtOpts = () => {
      const era = D.COURTS.filter(c => c.era); const today = D.COURTS.filter(c => c.key === 'today'); const street = D.COURTS.filter(c => c.street);
      const opt = c => `<option value="${c.key}" ${S.ai.court === c.key ? 'selected' : ''}>${esc(c.name)} — ${esc(c.desc)}</option>`;
      return `<optgroup label="NBA Today">${today.map(opt).join('')}</optgroup><optgroup label="Eras 빈티지">${era.map(opt).join('')}</optgroup><optgroup label="Rucker Park 야외 아스팔트">${street.map(opt).join('')}</optgroup>`;
    };
    el.innerHTML = `
      <div class="win-head">
        <div><div class="kick">WINDOW 02 · AI MATCH</div><h1>AI 대전</h1><p>나의 팀으로 상대 팀·코트·쿼터 길이·난이도를 고르고 바로 5대5 경기를 시작합니다. 경기 후 <b>VC</b>와 내 선수 <b>XP</b>를 받습니다.</p></div>
        <button class="btn ghost sm" id="aiEditTeam" type="button">🃏 나의 팀 편집 →</button>
      </div>
      <div class="matchup">
        <div class="tcard my" style="--c1:${my.c1};--c2:${my.c2}">
          <div class="tc-top"><div class="ab">${esc(my.abbr)}</div><div><div class="nm">나의 팀 (홈 · 직접 조작)</div><b>${esc(my.city)} ${esc(my.name)}</b></div><div class="ovr">${myOvr}</div></div>
          <ul>${starters.map(p => `<li><span class="p">${p.pos}</span>${APP.faceHtml(p, 'xs', (D.TEAM_BY_ABBR[p.team] || my).c1)}${esc(p.name)}${p.isMine ? ' <em class="mine">내 선수</em>' : ''}${p.viaCard ? ' <em class="mine cardm">카드</em>' : ''}<span class="o">${p.ovr}</span></li>`).join('')}</ul>
        </div>
        <div class="vs">VS</div>
        <div class="tcard opp" style="--c1:${opp.c1};--c2:${opp.c2}">
          <div class="tc-top"><div class="ab">${esc(opp.abbr)}</div><div><div class="nm">상대 팀 (AI)</div><b>${esc(opp.city)} ${esc(opp.name)}</b></div><div class="ovr">${opp.ovr}</div></div>
          <ul>${opp.starters.map(p => `<li><span class="p">${p.pos}</span>${APP.faceHtml(p, 'xs', opp.c1)}${esc(p.name)}${p.star ? '' : ' <small class="muted">(롤)</small>'}<span class="o">${p.ovr}</span></li>`).join('')}</ul>
        </div>
      </div>
      <div class="sec">
        <h2>상대 팀 선택 <small>동부 15 · 서부 15</small></h2>
        <div class="conf-tabs"><button type="button" data-aiconf="E" class="${S.ai.oppConf === 'E' ? 'on' : ''}">동부 컨퍼런스 (15)</button><button type="button" data-aiconf="W" class="${S.ai.oppConf === 'W' ? 'on' : ''}">서부 컨퍼런스 (15)</button></div>
        <div class="team-grid" id="aiTeamGrid">${D.TEAMS.filter(t => t.conf === S.ai.oppConf).map(t => `<button type="button" class="tchip ${S.ai.opp === t.abbr ? 'sel' : ''} ${t.abbr === my.abbr ? 'dis' : ''}" data-opp="${t.abbr}" style="--c1:${t.c1}"><b>${t.abbr}</b><span>${esc(t.city)} ${esc(t.name)}</span><i>${t.ovr}</i></button>`).join('')}</div>
      </div>
      <div class="sec">
        <h2>경기 설정</h2>
        <div class="opt-grid">
          <div class="field"><label>코트 프리셋 (홈팀 로고·컬러 자동 적용)</label><select id="aiCourt">${courtOpts()}</select></div>
          <div class="field"><label>쿼터 길이</label><div class="seg qseg" id="aiQ">${qs.map(([v, n]) => `<button type="button" data-q="${v}" class="${S.ai.q === v ? 'on' : ''}">${n}</button>`).join('')}</div></div>
          <div class="field"><label>난이도</label><div class="seg qseg" id="aiDiff">${D.DIFFICULTIES.map(d => `<button type="button" data-diff="${d.key}" class="${S.ai.diff === d.key ? 'on' : ''}">${esc(d.name)}</button>`).join('')}</div></div>
        </div>
        <div class="start-row">
          <button class="btn start-big" id="aiStart" type="button">🏀 경기 시작</button>
          <div class="start-info"><b>${esc(my.abbr)}</b> vs <b>${esc(opp.abbr)}</b><span>${esc((D.COURTS.find(c => c.key === S.ai.court) || {}).name || '')} · ${S.ai.q}분 쿼터 · ${esc((D.DIFFICULTIES.find(d => d.key === S.ai.diff) || {}).name || '')} · 승리 시 VC 보너스</span></div>
        </div>
      </div>`;
    const edit = $('#aiEditTeam'); if (edit) edit.addEventListener('click', () => { SFX.ui(); APP.setView('myteam'); });
    $$('#view-ai [data-aiconf]').forEach(b => b.addEventListener('click', () => { S.ai.oppConf = b.dataset.aiconf; SFX.ui(); renderAi(); }));
    $$('#view-ai [data-opp]').forEach(b => b.addEventListener('click', () => {
      if (b.classList.contains('dis')) { APP.toastGlobal('나의 팀은 상대로 고를 수 없습니다'); return; }
      S.ai.opp = b.dataset.opp; save(K.ai, S.ai); SFX.ui(); renderAi();
    }));
    const crt = $('#aiCourt'); if (crt) crt.addEventListener('change', e => { S.ai.court = e.target.value; save(K.ai, S.ai); renderAi(); });
    $$('#view-ai [data-q]').forEach(b => b.addEventListener('click', () => { S.ai.q = parseInt(b.dataset.q, 10); save(K.ai, S.ai); SFX.ui(); renderAi(); }));
    $$('#view-ai [data-diff]').forEach(b => b.addEventListener('click', () => { S.ai.diff = b.dataset.diff; save(K.ai, S.ai); SFX.ui(); renderAi(); }));
    const st = $('#aiStart'); if (st) st.addEventListener('click', () => {
      SFX.init(); SFX.good();
      const cfg = buildAiCfg();
      cfg.rebuild = () => buildAiCfg();
      APP.startGame(cfg);
    });
  }
  function buildAiCfg() {
    const mt = APP.ensureMyTeam(); const opp = D.TEAM_BY_ABBR[S.ai.opp] || D.TEAM_BY_ABBR['LAL'];
    const home = APP.myGameTeam();
    return {
      mode: 'ai', returnView: 'ai', home, away: APP.toGameTeam(opp), court: S.ai.court, quarterMinutes: S.ai.q, difficulty: S.ai.diff,
      label: 'AI 대전 · ' + home.abbr + ' vs ' + opp.abbr
    };
  }

  // ════════════════════════════ GUIDE MODAL ════════════════════════════
  const GTABS = [['intro', '입문 순서'], ['buttons', '버튼 대응표'], ['controls', '조작 요약'], ['pnr', '픽앤롤'], ['mistakes', '초보 실수'], ['changes', '2K27 변경점'], ['rules', 'NBA 룰'], ['proplay', 'ProPLAY'], ['facescan', '페이스 스캔'], ['codex', '30팀 도감']];
  function guidePanelHtml(tab) {
    const G = D.GUIDE;
    if (tab === 'intro') return `<h2>${esc(G.intro.title)}</h2>${G.intro.steps.map(s => `<div class="gstep"><div class="n">${s[0]}</div><div><b>${esc(s[1])}</b><span>${esc(s[2])}</span></div></div>`).join('')}`;
    if (tab === 'buttons') return `<h2>${esc(G.buttons.title)}</h2><div class="table-wrap"><table class="gtable"><thead><tr>${G.buttons.cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${G.buttons.rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    if (tab === 'controls') return `<h2>${esc(G.controls.title)}</h2><h3 class="gh3">🏀 공격</h3><table class="gtable"><tbody>${G.controls.offense.map(r => `<tr><td style="width:130px">${esc(r[0])}</td><td>${esc(r[1])}</td></tr>`).join('')}</tbody></table>
      <h3 class="gh3">🛡️ 수비</h3><table class="gtable"><tbody>${G.controls.defense.map(r => `<tr><td style="width:130px">${esc(r[0])}</td><td>${esc(r[1])}</td></tr>`).join('')}</tbody></table>
      <h3 class="gh3">📱 모바일</h3><table class="gtable"><tbody>
        <tr><td style="width:130px">좌하단 조이스틱</td><td>이동 — <b>화면 기준</b>으로 밀면 화면 위/아래/왼쪽/오른쪽으로 그대로 이동합니다 (2K 캠 공격·수비·방송 캠 모두 동일)</td></tr>
        <tr><td>슛 / 블록</td><td>공격: 길게 눌러 리듬 미터 초록 존에서 떼기 · 수비: 블록 점프</td></tr>
        <tr><td>패스 / 교체</td><td>공격: 패스 · 수비: 수비수 교체 · 인바운드: 패스</td></tr>
        <tr><td>돌파 / 스프린트</td><td>길게 누르면 스프린트, 톡 누르면 크로스오버</td></tr>
        <tr><td>스크린 / 스틸</td><td>공격: 픽앤롤 스크린 · 수비: 스틸</td></tr>
      </tbody></table>
      <h3 class="gh3">🖥️ 데스크톱 키보드</h3><p class="small muted">WASD / 방향키도 화면 기준으로 이동합니다. 🎥 버튼으로 2K 캠 → 방송 캠 → 액션 캠을 바꿔도 이동 방향은 항상 화면 기준입니다.</p>`;
    if (tab === 'pnr') return `<h2>${esc(G.pnr.title)}</h2>${G.pnr.steps.map(s => `<div class="gstep"><div class="n">${s[0][0]}</div><div><b>${esc(s[0])}</b><span>${esc(s[1])}</span></div></div>`).join('')}`;
    if (tab === 'mistakes') return `<h2>${esc(G.mistakes.title)}</h2><ul class="glist">${G.mistakes.items.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
    if (tab === 'changes') return `<h2>${esc(G.changes.title)}</h2><ul class="glist">${G.changes.items.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
      <h2 style="margin-top:14px">v2.2.0 변경점</h2><ul class="glist"><li>등록 선수 100명 전원: 실제 키·몸무게·등번호·포지션, 3D로 만든 얼굴과 머리·수염, 플레이 스타일·장단점 프로필</li><li>몸 전체가 이어지는 새 동작: 드리블, 크로스오버, 점프슛, 레이업, 덩크, 수비 스텝, 블록, 리바운드, 세리머니</li><li>새 아레나: 실제 규격 코트 라인, 바닥 반사, 관중, 전광판, 골대와 그물, 득점 클로즈업 카메라</li><li>그래픽 품질 자동 조절 (일시정지 화면에서 직접 선택 가능)</li></ul>`;
    if (tab === 'rules') return `<h2>${esc(G.rules.title)}</h2><ul class="glist">${G.rules.items.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
    if (tab === 'proplay') return `<h2>${esc(G.proplay.title)}</h2><ul class="glist">${G.proplay.items.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
    if (tab === 'facescan') return `<h2>${esc(G.facescan.title)}</h2>${G.facescan.steps.map(s => `<div class="gstep"><div class="n">${s[0]}</div><div><b>${esc(s[1])}</b><span>${esc(s[2])}</span></div></div>`).join('')}`;
    if (tab === 'codex') return `<h2>30팀 능력치 도감 <small class="muted" style="font-weight:400;font-size:12px">2026년 12월 말 로스터 · 주요 선수 능력치</small></h2><div class="codex">${D.TEAMS.map(t => `<div class="cc" style="--c1:${t.c1};--c2:${t.c2}"><div class="h"><b>${t.abbr}</b><span>${esc(t.city)} ${esc(t.name)} · ${t.conf === 'E' ? '동부' : '서부'}</span><i>${t.ovr}</i></div><ul>${t.starters.map(p => `<li><em>${p.pos}</em>${esc(p.name)}<b>${p.ovr}</b></li>`).join('')}</ul></div>`).join('')}</div>`;
    return '';
  }
  function openGuideModal() {
    const draw = () => {
      const tab = S.guideTab || 'intro';
      const body = `<div class="tabs gtabs">${GTABS.map(([k, n]) => `<button type="button" data-gtab="${k}" class="${tab === k ? 'on' : ''}">${n}</button>`).join('')}</div><div class="guide-panel">${guidePanelHtml(tab)}</div>`;
      APP.modal('❓ NBA 2K27 가이드 · 조작법', body, '<button class="btn ghost" data-close="1" type="button">닫기</button>');
      $$('#modalRoot [data-gtab]').forEach(b => b.addEventListener('click', () => { S.guideTab = b.dataset.gtab; SFX.ui(); APP.closeModal(); draw(); }));
    };
    draw();
  }

  APP.modes = { myteam: renderMyTeam, ai: renderAi, guideModal: openGuideModal, guidePanelHtml, renderMyTeam };
})(window);
