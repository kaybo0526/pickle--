/* NBA 2K27 Web v2.0.0 — modes.js : 나의 팀(MY TEAM) window, AI 대전(AI MATCH) window, guide modal */
(function (global) {
  'use strict';
  const APP = global.NBA2K_APP; const D = APP.D, S = APP.S, SFX = APP.SFX, K = APP.K;
  const { $, $$, esc, fmt, load, save, clamp } = APP;
  const POS_ORDER = APP.POS_ORDER;

  // ════════════════════════════ MY TEAM ════════════════════════════
  const ATTR_LIST = [['three', '3점'], ['mid', '미드레인지'], ['layup', '레이업'], ['dunk', '덩크'], ['pass', '패스'], ['handle', '드리블'], ['def', '수비'], ['reb', '리바운드'], ['block', '블록'], ['steal', '스틸'], ['speed', '스피드'], ['ft', '자유투']];
  const TABS = [['lineup', '팀 · 라인업'], ['growth', '선수 성장'], ['career', '내 선수']];
  const ACCESS = [['', '없음'], ['headband', '머리띠'], ['armband', '암밴드']];

  function avatarHtml(skin, hair, number, accessory, color) {
    return `<div class="avatar"><div class="hd" style="background:${skin}"></div><div class="hr" style="background:${hair}"></div>${accessory === 'headband' ? '<div class="hb"></div>' : ''}<div class="bd" style="background:${color}"></div><div class="nb">${esc(number)}</div></div>`;
  }

  function renderMyTeam() {
    const el = $('#view-myteam'); if (!el) return;
    const mt = APP.ensureMyTeam();
    const team = D.TEAM_BY_ABBR[mt.team];
    const tab = S.mtTab || 'lineup';
    const ovr = APP.myTeamOvr();
    const starters = APP.myStarters().slice().sort((a, b) => POS_ORDER[a.pos] - POS_ORDER[b.pos]);
    let ace = starters.slice().sort((a, b) => b.ovr - a.ovr)[0] || team.roster[0];
    if (ace.number === undefined || ace.number === null) { const ai2 = Math.max(0, team.roster.findIndex(x => x.id === ace.id)); ace = Object.assign({}, ace, { number: 4 + ai2 }); }
    el.innerHTML = `
      <div class="win-head">
        <div><div class="kick">WINDOW 01 · MY TEAM</div><h1>나의 팀</h1><p>30개 팀 중 내 팀을 고르고, 5인 선발 라인업과 벤치를 꾸립니다. 선수 카드를 열어 VC로 능력치를 강화하고, <b>내 선수(MyCAREER)</b>를 만들어 로스터에 넣을 수 있습니다.</p></div>
        <div class="mt-badge" style="--c1:${team.c1};--c2:${team.c2}">
          <div class="ab">${esc(team.abbr)}</div>
          <div><b>${esc(team.city)} ${esc(team.name)}</b><span>팀 OVR <strong>${ovr}</strong> · ${esc(team.conf === 'E' ? '동부' : '서부')}</span></div>
        </div>
      </div>
      <div class="mt-hero">
        <div class="lobby-card" style="--c1:${team.c1};--c2:${team.c2}">
          <canvas id="lobbyCanvas" aria-label="팀 로비 3D 프리뷰"></canvas>
          <div class="lobby-cap"><span>ACE</span><b>#${esc(ace.number)} ${esc(ace.name)}</b><small>${esc(ace.pos)} · OVR ${ace.ovr}</small></div>
        </div>
        <div class="mt-main">
          <div class="mt-bar">
            <div class="seg mt-tabs">${TABS.map(([k, n]) => `<button type="button" data-mttab="${k}" class="${tab === k ? 'on' : ''}">${n}</button>`).join('')}</div>
            <button class="btn ghost sm" id="mtChangeTeam" type="button">🔄 팀 변경 (30팀)</button>
          </div>
          <div id="mtBody">${tab === 'lineup' ? lineupHtml() : (tab === 'growth' ? growthHtml() : careerHtml())}</div>
        </div>
      </div>`;
    el.querySelectorAll('[data-mttab]').forEach(b => b.addEventListener('click', () => { S.mtTab = b.dataset.mttab; S.mtSel = null; SFX.ui(); renderMyTeam(); }));
    const ct = $('#mtChangeTeam'); if (ct) ct.addEventListener('click', openTeamModal);
    bindLobby(ace, team);
    if (tab === 'lineup') bindLineup(); else if (tab === 'growth') bindGrowth(); else bindCareer();
  }

  function bindLobby(ace, team) {
    if (S.lobby3d) { try { S.lobby3d.dispose(); } catch (e) { } S.lobby3d = null; }
    const cv = $('#lobbyCanvas'); if (!cv || !global.NBA2K_R3D || !global.NBA2K_R3D.hasWebGL()) return;
    // small delay so layout settles
    setTimeout(() => {
      if (!document.body.contains(cv)) return;
      try {
        const lb = new global.NBA2K_R3D.Lobby3D(cv);
        if (!lb.ok) return;
        lb.setPlayer({ name: ace.name, number: ace.number, look: ace.look, attrs: ace.attrs }, { c1: team.c1, c2: team.c2 });
        lb.resize();
        S.lobby3d = lb;
      } catch (e) { console.warn('lobby3d', e); }
    }, 30);
  }

  function rowHtml(p, isStarter, sel, idx) {
    const r = D.rarityOf(p.ovr);
    return `<button type="button" class="prow ${isStarter ? 'st' : 'bn'} ${sel ? 'sel' : ''}" data-pid="${p.id}" style="--rc:${r.color}">
      <span class="pos">${p.pos}</span>
      <span class="nm">${esc(p.name)}${p.isMine ? ' <em class="mine">내 선수</em>' : ''}${p.star ? ' ★' : ''}</span>
      <span class="num">#${esc(p.number)}</span>
      <span class="lvl">${p.boostLvl ? '강화 +' + p.boostLvl : ''}</span>
      <span class="ovr">${p.ovr}</span>
      <span class="cardbtn" data-card="${p.id}">카드</span>
    </button>`;
  }
  function lineupHtml() {
    const starters = APP.myStarters().slice().sort((a, b) => POS_ORDER[a.pos] - POS_ORDER[b.pos]);
    const bench = APP.myBench();
    const selP = S.mtSel ? APP.playerPoly(S.mtSel) : null;
    return `
      <div class="lineup-grid">
        <div class="lu-col">
          <h3>5인 선발 라인업 <small>${starters.length}/5</small></h3>
          <div class="plist">${starters.map(p => rowHtml(p, true, S.mtSel === p.id)).join('')}</div>
        </div>
        <div class="lu-col">
          <h3>벤치 <small>${bench.length}명</small></h3>
          <div class="plist">${bench.map(p => rowHtml(p, false, S.mtSel === p.id)).join('')}</div>
        </div>
      </div>
      <div class="lu-tip">
        ${selP ? `<span class="selhint on">“${esc(selP.name)}” 선택됨 — 교체할 다른 선수를 누르면 <b>포지션 스왑 / 벤치 교체</b>가 됩니다.</span>` : '<span class="selhint">선수를 누르면 선택됩니다. 선발↔선발은 포지션 스왑, 선발↔벤치는 선수 교체.</span>'}
      </div>
      <div class="lu-actions">
        <button class="btn ghost sm" id="mtAuto" type="button">⚡ OVR 순 자동 편성</button>
        <button class="btn ghost sm" id="mtReset" type="button">↺ 원래 로스터로 되돌리기</button>
        <button class="btn lg" id="mtGoAi" type="button">🏀 이 팀으로 AI 대전 →</button>
      </div>`;
  }
  function bindLineup() {
    $$('#mtBody .prow').forEach(row => row.addEventListener('click', ev => {
      if (ev.target.closest('[data-card]')) return;
      const pid = row.dataset.pid; SFX.ui();
      if (!S.mtSel) { S.mtSel = pid; renderMyTeam(); return; }
      if (S.mtSel === pid) { S.mtSel = null; renderMyTeam(); return; }
      const mt = APP.ensureMyTeam();
      const i = mt.order.indexOf(S.mtSel), j = mt.order.indexOf(pid);
      if (i < 0 || j < 0) { S.mtSel = null; renderMyTeam(); return; }
      const a = mt.order[i], b = mt.order[j];
      mt.order[i] = b; mt.order[j] = a;
      save(K.team, mt);
      const pa = APP.playerPoly(a), pb = APP.playerPoly(b);
      const cross = (i < 5) !== (j < 5);
      APP.toastGlobal(cross ? ('교체 완료: ' + pa.name + ' ↔ ' + pb.name) : ('포지션 스왑: ' + pa.name + ' ↔ ' + pb.name));
      SFX.good();
      S.mtSel = null; renderMyTeam();
    }));
    $$('#mtBody [data-card]').forEach(b => b.addEventListener('click', ev => { ev.stopPropagation(); openPlayerModal(b.dataset.card); }));
    const auto = $('#mtAuto'); if (auto) auto.addEventListener('click', () => {
      const mt = APP.ensureMyTeam();
      const all = APP.myRoster().map(p => APP.playerPoly(p.id));
      const used = {}; const st = [];
      ['PG', 'SG', 'SF', 'PF', 'C'].forEach(pos => {
        const c = all.filter(p => p.pos === pos && !used[p.id]).sort((a, b) => b.ovr - a.ovr)[0];
        if (c) { used[c.id] = 1; st.push(c); }
      });
      all.slice().sort((a, b) => b.ovr - a.ovr).forEach(p => { if (st.length < 5 && !used[p.id]) { used[p.id] = 1; st.push(p); } });
      const bn = all.filter(p => !used[p.id]).sort((a, b) => (POS_ORDER[a.pos] - POS_ORDER[b.pos]) || (b.ovr - a.ovr));
      mt.order = st.concat(bn).map(p => p.id);
      save(K.team, mt); S.mtSel = null; SFX.good(); APP.toastGlobal('OVR 순으로 자동 편성했습니다'); renderMyTeam();
    });
    const rst = $('#mtReset'); if (rst) rst.addEventListener('click', () => {
      const mt = APP.ensureMyTeam(); const t = D.TEAM_BY_ABBR[mt.team];
      mt.order = t.roster.map(p => p.id); if (mt.career && mt.career.added) mt.order.push('MYP');
      save(K.team, mt); S.mtSel = null; SFX.ui(); renderMyTeam();
    });
    const go = $('#mtGoAi'); if (go) go.addEventListener('click', () => { SFX.good(); APP.setView('ai'); });
  }

  function growthHtml() {
    const mt = APP.ensureMyTeam();
    const list = APP.myRoster().map(p => APP.playerPoly(p.id)).sort((a, b) => b.ovr - a.ovr);
    return `
      <div class="sec-h"><h3>선수 카드 · 성장 <small>보유 VC ${fmt(S.vc)} · 강화 1회 = OVR +1 (모든 능력치 상승, 최대 +${APP.MAX_BOOST})</small></h3></div>
      <div class="gcards">${list.map(p => {
        const lvl = p.boostLvl; const cost = APP.boostCost(lvl); const maxed = lvl >= APP.MAX_BOOST || p.ovr >= 99;
        const r = D.rarityOf(p.ovr);
        return `<div class="gcard" style="--rc:${r.color}">
          <div class="gc-top"><span class="ov">${p.ovr}</span><span class="ps">${p.pos}</span><span class="rar">${r.name}</span></div>
          <div class="gc-nm">${esc(p.name)}${p.isMine ? ' <em class="mine">내 선수</em>' : ''}</div>
          <div class="gc-meta">#${esc(p.number)} · 강화 ${lvl >= APP.MAX_BOOST ? 'MAX' : '+' + lvl}${p.star ? ' · ★' : ''}</div>
          <div class="gc-lv"><i style="width:${Math.round(lvl / APP.MAX_BOOST * 100)}%"></i></div>
          <div class="gc-btns">
            <button class="btn ghost sm" data-card="${p.id}" type="button">카드</button>
            <button class="btn sm ${maxed || S.vc < cost ? 'ghost' : ''}" data-boost="${p.id}" type="button" ${maxed || S.vc < cost ? 'disabled' : ''}>${maxed ? 'MAX' : '+1 · ' + fmt(cost) + ' VC'}</button>
          </div>
        </div>`;
      }).join('')}</div>`;
  }
  function bindGrowth() {
    $$('#mtBody [data-boost]').forEach(b => b.addEventListener('click', () => doBoost(b.dataset.boost)));
    $$('#mtBody [data-card]').forEach(b => b.addEventListener('click', () => openPlayerModal(b.dataset.card)));
  }
  function doBoost(pid) {
    const mt = APP.ensureMyTeam();
    const p = APP.playerPoly(pid); if (!p) return;
    const lvl = mt.boosts[pid] || 0;
    if (lvl >= APP.MAX_BOOST || p.ovr >= 99) { APP.toastGlobal('이미 최대 강화입니다'); return; }
    const cost = APP.boostCost(lvl);
    if (!APP.spendVC(cost)) { APP.toastGlobal('VC가 부족합니다'); SFX.bad(); return; }
    mt.boosts[pid] = lvl + 1; save(K.team, mt); SFX.good();
    APP.toastGlobal(p.name + ' 강화 완료! OVR ' + p.ovr + ' → ' + Math.min(99, p.ovr + 1));
    if (S.mtTab === 'growth') renderMyTeam(); else openPlayerModal(pid);
  }

  function openPlayerModal(pid) {
    const mt = APP.ensureMyTeam(); const p = APP.playerPoly(pid); if (!p) return;
    const r = D.rarityOf(p.ovr); const lvl = p.boostLvl; const cost = APP.boostCost(lvl);
    const maxed = lvl >= APP.MAX_BOOST || p.ovr >= 99;
    const team = D.TEAM_BY_ABBR[mt.team];
    const body = `
      <div class="pcm" style="--rc:${r.color}">
        <div class="pcm-head">
          <div class="pcm-ov">${p.ovr}<span>OVR</span></div>
          <div><div class="pcm-nm">${esc(p.name)}${p.isMine ? ' <em class="mine">내 선수</em>' : ''}</div>
            <div class="pcm-meta">${p.pos} · #${esc(p.number)} · ${esc(team.abbr)} · ${r.name} · 강화 ${lvl >= APP.MAX_BOOST ? 'MAX' : '+' + lvl}</div></div>
        </div>
        <div class="pcm-attrs">${ATTR_LIST.filter(([k]) => p.attrs[k] !== undefined).map(([k, n]) => `<div class="attr-row"><span class="nm">${n}</span><div class="bar"><i style="width:${clamp(p.attrs[k], 0, 99)}%"></i></div><span class="v">${Math.round(p.attrs[k])}</span></div>`).join('')}</div>
        <div class="pcm-foot"><span class="small muted">강화 1회 = OVR +1 (모든 능력치 +1) · 보유 VC ${fmt(S.vc)}</span></div>
      </div>`;
    const footer = `<button class="btn ghost" data-close="1" type="button">닫기</button><button class="btn" id="pmBoost" type="button" ${maxed || S.vc < cost ? 'disabled' : ''}>${maxed ? '최대 강화 (MAX)' : '능력치 강화 +1 · ' + fmt(cost) + ' VC'}</button>`;
    APP.modal('🃏 선수 카드 — ' + esc(p.name), body, footer);
    const bb = $('#pmBoost'); if (bb) bb.addEventListener('click', () => { doBoost(pid); if (APP.isModalOpen()) { APP.closeModal(); openPlayerModal(pid); } });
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
          mt.team = ab; const t = D.TEAM_BY_ABBR[ab]; mt.order = t.roster.map(p => p.id);
          if (mt.career && mt.career.added) mt.order.push('MYP');
          save(K.team, mt); SFX.good(); APP.toastGlobal(t.city + ' ' + t.name + ' — 나의 팀으로 선택!');
        }
        APP.closeModal(); renderMyTeam();
      }));
    };
    draw();
  }

  // ── MyCAREER inside MY TEAM ──
  function careerHtml() {
    const mt = APP.ensureMyTeam(); const c = mt.career;
    if (!c) return careerFormHtml();
    const team = D.TEAM_BY_ABBR[mt.team];
    const p = APP.playerPoly('MYP');
    return `
      <div class="card cr-card">
        <div class="pc-head">
          ${avatarHtml(c.look.skin, c.look.hair, c.number, c.look.accessory, team.c1)}
          <div style="flex:1;min-width:160px">
            <div class="small muted">${esc(team.abbr)} · ${esc((APP.CAREER_ARCH[c.arch] || {}).name || '')} · ${esc(c.pos)}</div>
            <div style="font-size:22px;font-weight:900;line-height:1.15">${esc(c.name)} <span class="muted" style="font-size:13px">#${esc(c.number)}</span></div>
            <div class="small muted">${c.added ? '나의 팀 로스터에 포함됨 — 라인업 탭에서 선발로 올릴 수 있습니다.' : '아직 로스터에 추가되지 않았습니다.'}</div>
          </div>
          <div class="pc-ovr"><b>${p ? p.ovr : APP.ovrOf(c.attrs)}</b><span>OVR</span></div>
        </div>
        <div class="cr-actions">
          <button class="btn" id="crBoost" type="button">📈 능력치 강화 (선수 성장)</button>
          <button class="btn ghost" id="crEdit" type="button">외형 수정</button>
          <button class="btn danger sm" id="crDel" type="button">선수 삭제</button>
        </div>
      </div>
      <div class="card" style="margin-top:12px">
        <h3>내 선수 능력치</h3>
        <div class="pcm-attrs" style="margin-top:8px">${ATTR_LIST.map(([k, n]) => { const a = p ? p.attrs : APP.careerFullAttrs(c); return `<div class="attr-row"><span class="nm">${n}</span><div class="bar"><i style="width:${clamp(a[k] || 0, 0, 99)}%"></i></div><span class="v">${Math.round(a[k] || 0)}</span></div>`; }).join('')}</div>
      </div>`;
  }
  function careerFormHtml() {
    const f = S.careerForm || (S.careerForm = { name: '보준', pos: 'SG', arch: 'shooter', number: 7, skin: '#c68a5a', hair: '#15110e', accessory: '' });
    const team = D.TEAM_BY_ABBR[APP.ensureMyTeam().team];
    const arch = APP.CAREER_ARCH[f.arch];
    const base = arch.a;
    return `
      <div class="card">
        <h3>🧑‍🎤 내 선수 만들기 <small>— 나의 팀(${esc(team.abbr)}) 로스터에 추가됩니다</small></h3>
        <div class="grid g2" style="margin-top:10px">
          <div>
            <div class="opt-grid">
              <div class="field"><label>이름</label><input type="text" id="crName" maxlength="12" value="${esc(f.name)}"></div>
              <div class="field"><label>포지션</label><select id="crPos">${D.POS_LIST.map(p => `<option ${f.pos === p ? 'selected' : ''}>${p}</option>`).join('')}</select></div>
              <div class="field"><label>아키타입</label><select id="crArch">${Object.keys(APP.CAREER_ARCH).map(k => `<option value="${k}" ${f.arch === k ? 'selected' : ''}>${APP.CAREER_ARCH[k].name}</option>`).join('')}</select></div>
              <div class="field"><label>유니폼 번호 (0~99)</label><input type="number" id="crNum" min="0" max="99" value="${Number(f.number) || 0}"></div>
            </div>
            <p class="small muted" style="margin-top:8px">아키타입: <b style="color:var(--acc2)">${esc(arch.name)}</b> — ${esc(arch.desc)}</p>
          </div>
          <div>
            <div class="look-row" style="align-items:center">
              <span id="crAvatar">${avatarHtml(f.skin, f.hair, f.number, f.accessory, team.c1)}</span>
              <div style="flex:1;min-width:150px">
                <div class="small muted">피부톤</div>
                <div class="look-row" style="margin:4px 0 8px">${APP.SKINS.map(c => `<button type="button" class="sw ${f.skin === c ? 'on' : ''}" data-skin="${c}" style="background:${c}"></button>`).join('')}</div>
                <div class="small muted">헤어</div>
                <div class="look-row" style="margin:4px 0 8px">${APP.HAIRS.map(c => `<button type="button" class="sw ${f.hair === c ? 'on' : ''}" data-hair="${c}" style="background:${c}"></button>`).join('')}</div>
                <div class="seg">${ACCESS.map(([k, n]) => `<button type="button" data-acc="${k}" class="${f.accessory === k ? 'on' : ''}">${n}</button>`).join('')}</div>
              </div>
            </div>
          </div>
        </div>
        <div style="margin-top:10px">${[['three', '3점'], ['layup', '레이업'], ['dunk', '덩크'], ['pass', '패스'], ['handle', '드리블'], ['def', '수비'], ['reb', '리바운드'], ['speed', '스피드']].map(([k, n]) => `<div class="attr-row"><span class="nm">${n}</span><div class="bar"><i style="width:${base[k]}%"></i></div><span class="v">${base[k]}</span></div>`).join('')}</div>
      </div>
      <div class="lu-actions">
        <button class="btn lg" id="crCreate" type="button">✅ 내 선수 생성 · 나의 팀에 추가</button>
        <span class="small muted">OVR 예상 <b style="color:var(--acc2)">${APP.ovrOf(base)}</b></span>
      </div>`;
  }
  function bindCareer() {
    const mt = APP.ensureMyTeam(); const c = mt.career;
    if (!c) {
      const f = S.careerForm;
      const rerender = () => renderMyTeam();
      const nm = $('#crName'); if (nm) nm.addEventListener('input', e => { f.name = e.target.value; });
      const pos = $('#crPos'); if (pos) pos.addEventListener('change', e => { f.pos = e.target.value; });
      const arch = $('#crArch'); if (arch) arch.addEventListener('change', e => { f.arch = e.target.value; rerender(); });
      const num = $('#crNum'); if (num) num.addEventListener('input', e => { f.number = clamp(parseInt(e.target.value || '0', 10) || 0, 0, 99); const a = $('#crAvatar'); if (a) a.innerHTML = avatarHtml(f.skin, f.hair, f.number, f.accessory, D.TEAM_BY_ABBR[mt.team].c1); });
      $$('#mtBody [data-skin]').forEach(b => b.addEventListener('click', () => { f.skin = b.dataset.skin; rerender(); }));
      $$('#mtBody [data-hair]').forEach(b => b.addEventListener('click', () => { f.hair = b.dataset.hair; rerender(); }));
      $$('#mtBody [data-acc]').forEach(b => b.addEventListener('click', () => { f.accessory = b.dataset.acc; rerender(); }));
      const go = $('#crCreate'); if (go) go.addEventListener('click', () => {
        const name = (f.name || '').trim() || '내 선수';
        mt.career = {
          name, pos: f.pos, arch: f.arch, number: f.number, look: { skin: f.skin, hair: f.hair, accessory: f.accessory },
          attrs: Object.assign({}, APP.CAREER_ARCH[f.arch].a), added: true
        };
        if (mt.order.indexOf('MYP') < 0) mt.order.push('MYP');
        if (!mt.boosts['MYP']) mt.boosts['MYP'] = 0;
        save(K.team, mt); SFX.good(); APP.toastGlobal('내 선수 생성 완료 — 나의 팀 로스터에 추가되었습니다!');
        renderMyTeam();
      });
      return;
    }
    const b1 = $('#crBoost'); if (b1) b1.addEventListener('click', () => { S.mtTab = 'growth'; SFX.ui(); renderMyTeam(); });
    const b2 = $('#crEdit'); if (b2) b2.addEventListener('click', () => {
      const body = `
        <div class="look-row" style="align-items:center;margin-bottom:10px">
          <span id="edAv">${avatarHtml(c.look.skin, c.look.hair, c.number, c.look.accessory, D.TEAM_BY_ABBR[mt.team].c1)}</span>
          <div style="flex:1;min-width:160px">
            <div class="small muted">피부톤</div><div class="look-row" style="margin:4px 0 8px">${APP.SKINS.map(x => `<button type="button" class="sw ${c.look.skin === x ? 'on' : ''}" data-edskin="${x}" style="background:${x}"></button>`).join('')}</div>
            <div class="small muted">헤어</div><div class="look-row" style="margin:4px 0 8px">${APP.HAIRS.map(x => `<button type="button" class="sw ${c.look.hair === x ? 'on' : ''}" data-edhair="${x}" style="background:${x}"></button>`).join('')}</div>
            <div class="seg">${ACCESS.map(([k, n]) => `<button type="button" data-edacc="${k}" class="${c.look.accessory === k ? 'on' : ''}">${n}</button>`).join('')}</div>
          </div>
        </div>
        <div class="field"><label>유니폼 번호</label><input type="number" id="edNum" min="0" max="99" value="${Number(c.number) || 0}"></div>`;
      APP.modal('외형 수정', body, '<button class="btn ghost" data-close="1" type="button">취소</button><button class="btn" id="edSave" type="button">저장</button>');
      const root = $('#modalRoot');
      root.querySelectorAll('[data-edskin]').forEach(b => b.addEventListener('click', () => { c.look.skin = b.dataset.edskin; save(K.team, mt); APP.closeModal(); $('#crEdit').click(); }));
      root.querySelectorAll('[data-edhair]').forEach(b => b.addEventListener('click', () => { c.look.hair = b.dataset.edhair; save(K.team, mt); APP.closeModal(); $('#crEdit').click(); }));
      root.querySelectorAll('[data-edacc]').forEach(b => b.addEventListener('click', () => { c.look.accessory = b.dataset.edacc; save(K.team, mt); APP.closeModal(); $('#crEdit').click(); }));
      const sv = $('#edSave'); if (sv) sv.addEventListener('click', () => { c.number = clamp(parseInt($('#edNum').value || '0', 10) || 0, 0, 99); save(K.team, mt); APP.closeModal(); APP.toastGlobal('외형을 저장했습니다'); renderMyTeam(); });
    });
    const b3 = $('#crDel'); if (b3) b3.addEventListener('click', () => {
      APP.modal('선수 삭제', '<p class="muted">정말 내 선수를 삭제할까요? 강화 기록도 사라집니다.</p>', '<button class="btn ghost" data-close="1" type="button">취소</button><button class="btn danger" id="crDelYes" type="button">삭제</button>');
      $('#crDelYes').addEventListener('click', () => {
        mt.career = null; mt.order = mt.order.filter(id => id !== 'MYP'); delete mt.boosts['MYP'];
        save(K.team, mt); APP.closeModal(); SFX.ui(); renderMyTeam();
      });
    });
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
        <div><div class="kick">WINDOW 02 · AI MATCH</div><h1>AI 대전</h1><p>나의 팀으로 상대 팀·코트·쿼터 길이·난이도를 고르고 바로 5대5 경기를 시작합니다.</p></div>
        <button class="btn ghost sm" id="aiEditTeam" type="button">🃏 나의 팀 편집 →</button>
      </div>
      <div class="matchup">
        <div class="tcard my" style="--c1:${my.c1};--c2:${my.c2}">
          <div class="tc-top"><div class="ab">${esc(my.abbr)}</div><div><div class="nm">나의 팀 (홈 · 직접 조작)</div><b>${esc(my.city)} ${esc(my.name)}</b></div><div class="ovr">${myOvr}</div></div>
          <ul>${starters.map(p => `<li><span class="p">${p.pos}</span>${esc(p.name)}${p.isMine ? ' <em class="mine">내 선수</em>' : ''}<span class="o">${p.ovr}</span></li>`).join('')}</ul>
        </div>
        <div class="vs">VS</div>
        <div class="tcard opp" style="--c1:${opp.c1};--c2:${opp.c2}">
          <div class="tc-top"><div class="ab">${esc(opp.abbr)}</div><div><div class="nm">상대 팀 (AI)</div><b>${esc(opp.city)} ${esc(opp.name)}</b></div><div class="ovr">${opp.ovr}</div></div>
          <ul>${opp.starters.map(p => `<li><span class="p">${p.pos}</span>${esc(p.name)}${p.star ? '' : ' <small class="muted">(롤)</small>'}<span class="o">${p.ovr}</span></li>`).join('')}</ul>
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
          <div class="field"><label>코트 프리셋</label><select id="aiCourt">${courtOpts()}</select></div>
          <div class="field"><label>쿼터 길이</label><div class="seg qseg" id="aiQ">${qs.map(([v, n]) => `<button type="button" data-q="${v}" class="${S.ai.q === v ? 'on' : ''}">${n}</button>`).join('')}</div></div>
          <div class="field"><label>난이도</label><div class="seg qseg" id="aiDiff">${D.DIFFICULTIES.map(d => `<button type="button" data-diff="${d.key}" class="${S.ai.diff === d.key ? 'on' : ''}">${esc(d.name)}</button>`).join('')}</div></div>
        </div>
        <div class="start-row">
          <button class="btn start-big" id="aiStart" type="button">🏀 경기 시작</button>
          <div class="start-info"><b>${esc(my.abbr)}</b> vs <b>${esc(opp.abbr)}</b><span>${esc((D.COURTS.find(c => c.key === S.ai.court) || {}).name || '')} · ${S.ai.q}분 쿼터 · ${esc((D.DIFFICULTIES.find(d => d.key === S.ai.diff) || {}).name || '')}</span></div>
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
      <h3 class="gh3">📱 모바일 (v2.0.0)</h3><table class="gtable"><tbody>
        <tr><td style="width:130px">좌하단 조이스틱</td><td>이동 — 밀어서 방향 조절</td></tr>
        <tr><td>슛 / 블록</td><td>공격: 길게 눌러 리듬 미터 초록 존에서 떼기 · 수비: 블록 점프</td></tr>
        <tr><td>패스 / 교체</td><td>공격: 패스 · 수비: 수비수 교체 · 인바운드: 패스</td></tr>
        <tr><td>돌파 / 스프린트</td><td>길게 누르면 스프린트, 톡 누르면 크로스오버</td></tr>
        <tr><td>스크린 / 스틸</td><td>공격: 픽앤롤 스크린 · 수비: 스틸</td></tr>
      </tbody></table>`;
    if (tab === 'pnr') return `<h2>${esc(G.pnr.title)}</h2>${G.pnr.steps.map(s => `<div class="gstep"><div class="n">${s[0][0]}</div><div><b>${esc(s[0])}</b><span>${esc(s[1])}</span></div></div>`).join('')}`;
    if (tab === 'mistakes') return `<h2>${esc(G.mistakes.title)}</h2><ul class="glist">${G.mistakes.items.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
    if (tab === 'changes') return `<h2>${esc(G.changes.title)}</h2><ul class="glist">${G.changes.items.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
      <h2 style="margin-top:14px">v2.0.0 변경점</h2><ul class="glist"><li>진짜 3D 코트·골대·선수(Three.js WebGL)와 2K 다이내믹 카메라(2K 캠 ↔ 방송 캠)</li><li>메인 창을 나의 팀 / AI 대전 / 친구 대전 3개로 정리</li><li>친구 대전: 방 코드로 실시간 1:1 대전(호스트 권한 동기화)</li><li>슈팅 리듬 미터가 3D 선수 머리 위에 표시, 드리블·덩크·블록 동작 강화, 모바일 4버튼</li></ul>`;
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

  APP.modes = { myteam: renderMyTeam, ai: renderAi, guideModal: openGuideModal, guidePanelHtml };
})(window);
