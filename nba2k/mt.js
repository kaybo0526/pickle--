/* NBA 2K27 Web v2.1.0 — mt.js : MY TEAM sub-tabs — 라인업/프로필, 선수팩 뽑기, 선수 키우기(MyCAREER), 감독 모드(MyNBA) */
(function (global) {
  'use strict';
  const APP = global.NBA2K_APP; const D = APP.D, S = APP.S, SFX = APP.SFX, K = APP.K;
  const { $, $$, esc, fmt, save, clamp } = APP;
  const POS_ORDER = APP.POS_ORDER;
  const ATTR_LIST = [['three', '3점'], ['mid', '미드레인지'], ['layup', '레이업'], ['dunk', '덩크'], ['pass', '패스'], ['handle', '드리블'], ['def', '수비'], ['reb', '리바운드'], ['block', '블록'], ['steal', '스틸'], ['speed', '스피드'], ['ft', '자유투']];
  const STAR_NUM = { wembanyama: 1, doncic: 77, giannis: 34, curry: 30, sga: 2, jokic: 15, edwards: 5, tatum: 0, cunningham: 2, durant: 35, lebron: 23 };
  const FACE_ATTRS = ['three', 'layup', 'dunk', 'pass', 'handle', 'def', 'reb', 'speed'];
  const HAIR_STYLES = [['short', '짧은 머리'], ['fade', '페이드'], ['curls', '곱슬'], ['curlsFade', '곱슬 페이드'], ['afro', '아프로'], ['braids', '브레이드']];
  const BEARDS = [['none', '없음'], ['chin', '턱수염'], ['full', '풀비어드']];
  const ACCESS = [['', '없음'], ['headband', '머리띠'], ['armband', '암밴드']];
  const ERAS = [['현대', '현대 (3점 중심)'], ['2000년대', '2000년대 (중거리·수비)'], ['90년대', '90년대 (몸싸움·미드레인지)'], ['80년대', '80년대 (포스트·패스)']];
  const ERA_MOD = { '현대': {}, '2000년대': { three: -3, mid: 2, def: 2 }, '90년대': { three: -7, mid: 3, def: 3, layup: 1 }, '80년대': { three: -10, mid: 3, handle: -3, layup: 2, pass: 2 } };

  // ───────────────────────── shared UI helpers ─────────────────────────
  function faceSrc(pid, prof) {
    if (S.faces[pid]) return S.faces[pid];
    if (prof && prof.portrait) return prof.portrait;
    return null;
  }
  function avatarHtml(skin, hair, number, accessory, color) {
    return `<div class="avatar"><div class="hd" style="background:${skin}"></div><div class="hr" style="background:${hair}"></div>${accessory === 'headband' ? '<div class="hb"></div>' : ''}<div class="bd" style="background:${color}"></div><div class="nb">${esc(number)}</div></div>`;
  }
  function playerThumb(p, team, size) {
    const prof = p.prof || (p.name ? D.profileFor(p.name) : null);
    const src = faceSrc(p.id, prof);
    const st = size ? `width:${size}px;height:${size}px;` : '';
    if (src) return `<span class="pt" style="${st}"><img src="${esc(src)}" alt="${esc(p.name)}"></span>`;
    const teamC = team ? team.c1 : '#2a3a52';
    const skin = (p.look && p.look.skin) || ((prof && prof.app && prof.app.skin) || '#c99262');
    const hair = (p.look && p.look.hair) || ((prof && prof.app && prof.app.hair) || '#15110e');
    return `<span class="pt" style="${st}background:${skin}"><b style="color:${hair}">${esc(p.number === undefined ? '' : p.number)}</b></span>`;
  }
  function readImageFile(file, cb) {
    const fr = new FileReader();
    fr.onload = () => {
      const img = new Image();
      img.onload = () => {
        try {
          const cv = document.createElement('canvas'); cv.width = 256; cv.height = 256;
          const c = cv.getContext('2d');
          const s = Math.min(img.width, img.height);
          c.drawImage(img, (img.width - s) / 2, Math.max(0, (img.height - s) * 0.25), s, s, 0, 0, 256, 256);
          cb(cv.toDataURL('image/jpeg', 0.84));
        } catch (e) { cb(null); }
      };
      img.onerror = () => cb(null);
      img.src = fr.result;
    };
    fr.onerror = () => cb(null);
    fr.readAsDataURL(file);
  }

  // ═══════════════════════════════════════════════════════════════════
  // 1) 라인업 & 로스터 + 선수 프로필 모달 (신체 수치·스타일·장단점·성격·얼굴 사진 슬롯)
  // ═══════════════════════════════════════════════════════════════════
  function rowHtml(p, isStarter, sel) {
    const r = D.rarityOf(p.ovr);
    return `<button type="button" class="prow ${isStarter ? 'st' : 'bn'} ${sel ? 'sel' : ''}" data-pid="${p.id}" style="--rc:${r.color}">
      <span class="pos">${p.pos}</span>
      <span class="nm">${esc(p.name)}${p.isMine ? ' <em class="mine">내 선수</em>' : ''}${p.viaCard ? ' <em class="mine cardm">카드</em>' : ''}${p.star ? ' ★' : ''}</span>
      <span class="num">#${esc(p.number)}</span>
      <span class="lvl">${p.boostLvl ? '강화 +' + p.boostLvl : ''}</span>
      <span class="ovr">${p.ovr}</span>
      <span class="cardbtn" data-card="${p.id}">프로필</span>
    </button>`;
  }
  function lineupHtml() {
    const starters = APP.myStarters().slice().sort((a, b) => POS_ORDER[a.pos] - POS_ORDER[b.pos]);
    const bench = APP.myBench();
    const selP = S.mtSel ? APP.playerPoly(S.mtSel) : null;
    const mt = APP.ensureMyTeam();
    return `
      <div class="lineup-grid">
        <div class="lu-col">
          <h3>5인 선발 라인업 <small>${starters.length}/5</small></h3>
          <div class="plist">${starters.map(p => rowHtml(p, true, S.mtSel === p.id)).join('')}</div>
        </div>
        <div class="lu-col">
          <h3>벤치 <small>${bench.length}명${(mt.cards || []).length ? ' · 팩 카드 ' + mt.cards.length + '장' : ''}</small></h3>
          <div class="plist">${bench.map(p => rowHtml(p, false, S.mtSel === p.id)).join('')}</div>
        </div>
      </div>
      <div class="lu-tip">
        ${selP ? `<span class="selhint on">“${esc(selP.name)}” 선택됨 — 교체할 다른 선수를 누르면 <b>포지션 스왑 / 벤치 교체</b>가 됩니다.</span>` : '<span class="selhint">선수를 누르면 선택됩니다. <b>프로필</b> 버튼을 누르면 신체 수치·스타일·장단점·얼굴 사진 슬롯이 열립니다.</span>'}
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
      if (!S.mtSel) { S.mtSel = pid; APP.modes.renderMyTeam(); return; }
      if (S.mtSel === pid) { S.mtSel = null; APP.modes.renderMyTeam(); return; }
      const mt = APP.ensureMyTeam();
      const i = mt.order.indexOf(S.mtSel), j = mt.order.indexOf(pid);
      if (i < 0 || j < 0) { S.mtSel = null; APP.modes.renderMyTeam(); return; }
      const a = mt.order[i], b = mt.order[j];
      mt.order[i] = b; mt.order[j] = a;
      save(K.team, mt);
      const pa = APP.playerPoly(a), pb = APP.playerPoly(b);
      const cross = (i < 5) !== (j < 5);
      APP.toastGlobal(cross ? ('교체 완료: ' + pa.name + ' ↔ ' + pb.name) : ('포지션 스왑: ' + pa.name + ' ↔ ' + pb.name));
      SFX.good();
      S.mtSel = null; APP.modes.renderMyTeam();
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
      save(K.team, mt); S.mtSel = null; SFX.good(); APP.toastGlobal('OVR 순으로 자동 편성했습니다'); APP.modes.renderMyTeam();
    });
    const rst = $('#mtReset'); if (rst) rst.addEventListener('click', () => {
      const mt = APP.ensureMyTeam(); const t = D.TEAM_BY_ABBR[mt.team];
      mt.order = t.roster.map(p => p.id).concat((mt.cards || []).map(c => c.id));
      if (mt.career && mt.career.added) mt.order.push('MYP');
      save(K.team, mt); S.mtSel = null; SFX.ui(); APP.modes.renderMyTeam();
    });
    const go = $('#mtGoAi'); if (go) go.addEventListener('click', () => { SFX.good(); APP.setView('ai'); });
  }

  function profHtml(p, prof) {
    if (!prof) {
      const h = p.attrs && p.attrs.height ? Math.round(p.attrs.height * 30.48) : null;
      return `<div class="prof-card"><div class="prof-line"><b>신체</b><span>${h ? '키 약 ' + h + 'cm' : '표준 체격'}</span></div><p class="small muted">이 선수는 일반 로스터 선수입니다. 11명 슈퍼스타 프로필(신체 수치·스타일·장단점·성격·실제 얼굴 사진)은 스타 카드에서 확인할 수 있습니다.</p></div>`;
    }
    return `<div class="prof-card">
      <div class="prof-chips">
        <span><em>키</em><b>${prof.h}cm</b></span><span><em>몸무게</em><b>${prof.w}kg</b></span><span><em>윙스팬</em><b>${prof.ws}cm</b></span><span><em>포지션</em><b>${esc(prof.pos)}</b></span><span><em>팀</em><b>${esc(prof.team)}</b></span>
      </div>
      <div class="prof-line"><b>스타일</b><span>${esc(prof.style)}</span></div>
      <div class="prof-line"><b>장점</b><span class="good-t">${prof.strengths.map(esc).join(' · ')}</span></div>
      <div class="prof-line"><b>단점</b><span class="bad-t">${prof.weaknesses.map(esc).join(' · ')}</span></div>
      <div class="prof-line"><b>성격</b><span>${esc(prof.personality)}</span></div>
      <div class="prof-line"><b>얼굴·헤어</b><span>${esc(prof.faceShape || '')}${prof.faceShape ? ' · ' : ''}${esc(prof.hairDesc || '')}${prof.beardDesc ? ' · ' + esc(prof.beardDesc) : ''}</span></div>
    </div>`;
  }

  function openPlayerModal(pid) {
    const mt = APP.ensureMyTeam(); const p = APP.playerPoly(pid); if (!p) return;
    const r = D.rarityOf(p.ovr); const lvl = p.boostLvl; const cost = APP.boostCost(lvl);
    const maxed = lvl >= APP.MAX_BOOST || p.ovr >= 99;
    const team = D.TEAM_BY_ABBR[mt.team];
    const prof = p.prof || D.profileFor(p.name);
    const src = faceSrc(pid, prof);
    const hasCustomFace = !!S.faces[pid];
    const accCur = (p.look && p.look.accessory !== undefined) ? p.look.accessory : (prof && prof.app ? prof.app.accessory : '');
    const body = `
      <div class="pcm" style="--rc:${r.color}">
        <div class="pcm-head">
          <div class="pcm-portrait" style="--rc:${r.color}">${src ? `<img src="${esc(src)}" alt="${esc(p.name)}">` : avatarHtml((p.look && p.look.skin) || '#c68a5a', (p.look && p.look.hair) || '#15110e', p.number, accCur, team.c1)}</div>
          <div class="pcm-ov">${p.ovr}<span>OVR</span></div>
          <div style="min-width:0">
            <div class="pcm-nm">${esc(p.name)}${p.isMine ? ' <em class="mine">내 선수</em>' : ''}${p.viaCard ? ' <em class="mine cardm">팩 카드</em>' : ''}</div>
            <div class="pcm-meta">${p.pos} · #${esc(p.number)} · ${esc(prof ? prof.teamName || prof.team : team.abbr)} · ${r.name} · 강화 ${lvl >= APP.MAX_BOOST ? 'MAX' : '+' + lvl}</div>
          </div>
        </div>
        ${profHtml(p, prof)}
        <div class="face-slot">
          <div class="face-slot-t"><b>📷 얼굴 텍스처 슬롯</b><span class="small muted">${hasCustomFace ? '내가 올린 사진 적용 중' : (prof && prof.face ? '기본 제공 얼굴 사진 적용 중 (assets/faces/' + prof.id + '.webp)' : '사진 없음 — 피부톤·헤어로 3D 모델링')}</span></div>
          <div class="face-slot-btns">
            <label class="btn ghost sm" for="pmFace">얼굴 사진 업로드<input type="file" id="pmFace" accept="image/*" hidden></label>
            ${hasCustomFace ? '<button class="btn ghost sm" id="pmFaceReset" type="button">기본 얼굴로 되돌리기</button>' : ''}
            ${prof && prof.app && prof.app.headbandOpt ? `<button class="btn ghost sm" id="pmHeadband" type="button">${accCur === 'headband' ? '머리띠 제거' : '머리띠 착용'}</button>` : ''}
          </div>
          <p class="small muted" style="margin:6px 0 0">정면 얼굴 사진을 올리면 3D 머리 메쉬와 프로필 초상화에 바로 적용됩니다 (이 브라우저에 저장).</p>
        </div>
        <div class="pcm-attrs">${ATTR_LIST.filter(([k]) => p.attrs[k] !== undefined).map(([k, n]) => `<div class="attr-row"><span class="nm">${n}</span><div class="bar"><i style="width:${clamp(p.attrs[k], 0, 99)}%"></i></div><span class="v">${Math.round(p.attrs[k])}</span></div>`).join('')}</div>
        <div class="pcm-foot"><span class="small muted">강화 1회 = OVR +1 (모든 능력치 +1) · 보유 VC ${fmt(S.vc)} · 능력치 조각 ${mt.shards || 0}</span></div>
      </div>`;
    const footer = `<button class="btn ghost" data-close="1" type="button">닫기</button><button class="btn" id="pmBoost" type="button" ${maxed || S.vc < cost ? 'disabled' : ''}>${maxed ? '최대 강화 (MAX)' : '능력치 강화 +1 · ' + fmt(cost) + ' VC'}</button>`;
    APP.modal('🃏 선수 프로필 — ' + esc(p.name), body, footer);
    const bb = $('#pmBoost'); if (bb) bb.addEventListener('click', () => { doBoost(pid); if (APP.isModalOpen()) { APP.closeModal(); openPlayerModal(pid); } });
    const fi = $('#pmFace'); if (fi) fi.addEventListener('change', e => {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      readImageFile(f, url => {
        if (!url) { APP.toastGlobal('사진을 읽지 못했습니다'); return; }
        S.faces[pid] = url; save(K.faces, S.faces); SFX.good(); APP.toastGlobal(p.name + ' 얼굴 사진 적용!'); APP.closeModal(); openPlayerModal(pid);
      });
    });
    const fr = $('#pmFaceReset'); if (fr) fr.addEventListener('click', () => { delete S.faces[pid]; save(K.faces, S.faces); SFX.ui(); APP.closeModal(); openPlayerModal(pid); });
    const hb = $('#pmHeadband'); if (hb) hb.addEventListener('click', () => {
      const cur = (S.looks[pid] && S.looks[pid].accessory !== undefined) ? S.looks[pid].accessory : (prof && prof.app ? prof.app.accessory : '');
      S.looks[pid] = Object.assign({}, S.looks[pid] || {}, { accessory: cur === 'headband' ? '' : 'headband' });
      save(K.looks, S.looks); SFX.ui(); APP.closeModal(); openPlayerModal(pid);
    });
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
    APP.modes.renderMyTeam();
  }

  // ═══════════════════════════════════════════════════════════════════
  // 2) 선수팩 뽑기 (부활)
  // ═══════════════════════════════════════════════════════════════════
  function packsHtml() {
    const mt = APP.ensureMyTeam();
    const tix = mt.tickets || {};
    const cards = (mt.cards || []).map(c => ({ c, p: D.PLAYERS.find(x => x.id === c.id) })).filter(o => o.p);
    const rar = D.RARITIES;
    return `
      <div class="pack-stats">
        <div class="pstat"><span>보유 VC</span><b>${fmt(S.vc)}</b></div>
        <div class="pstat"><span>능력치 조각</span><b>${mt.shards || 0}</b></div>
        <div class="pstat"><span>무료 팩 티켓</span><b>${Object.values(tix).reduce((a, b) => a + b, 0)}장</b></div>
        <div class="pstat"><span>획득 카드</span><b>${cards.length}장</b></div>
      </div>
      <p class="small muted" style="margin:0 0 10px">경기 보상 VC와 감독 모드 보상으로 팩을 열어 선수 카드를 획득하세요. 등급은 에메랄드 ~ 갤럭시 오팔. 중복 카드는 <b>능력치 조각 +1</b>과 VC 환급으로 바뀌며, 새 카드는 <b>바로 내 로스터(벤치)</b>에 투입됩니다.</p>
      <div class="pack-grid">${D.PACKS.map(pk => {
        const tk = tix[pk.key] || 0; const canVc = S.vc >= pk.cost;
        return `<div class="pack-card" style="--pc:${pk.color};--pg:${pk.glow}">
          <div class="pk-rays"></div>
          <div class="pk-top"><b>${esc(pk.name)}</b><span>${esc(pk.desc)}</span></div>
          <div class="pk-odds">${Object.keys(pk.odds).map(k => { const r = rar.find(x => x.key === k); return `<span style="color:${r ? r.color : '#fff'}">${r ? r.name : k} ${pk.odds[k]}%</span>`; }).join('')}</div>
          <div class="pk-btns">
            ${tk > 0 ? `<button class="btn sm good" data-open="${pk.key}" data-ticket="1" type="button">🎁 무료 티켓으로 열기 (${tk}장)</button>` : ''}
            <button class="btn sm ${canVc ? '' : 'ghost'}" data-open="${pk.key}" data-ticket="0" type="button" ${(!canVc && tk === 0) ? 'disabled' : ''}>🎁 열기 · ${fmt(pk.cost)} VC</button>
          </div>
        </div>`;
      }).join('')}</div>
      <div class="sec-h" style="margin-top:14px"><h3>획득한 카드 <small>내 로스터에 포함됨 — 카드/프로필을 눌러 강화·얼굴 사진 설정</small></h3></div>
      ${cards.length ? `<div class="gcards">${cards.map(({ c, p }) => {
        const r = D.rarityOf(p.ovr);
        return `<div class="gcard" style="--rc:${r.color}">
          <div class="gc-top"><span class="ov">${p.ovr}</span><span class="ps">${p.pos}</span><span class="rar">${r.name}</span></div>
          <div class="gc-nm">${esc(p.name)}${p.star ? ' ★' : ''}</div>
          <div class="gc-meta">#${esc(c.num)} · ${esc(p.team)}${p.prof ? ' · ' + p.prof.h + 'cm / ' + p.prof.w + 'kg' : ''}</div>
          <div class="gc-btns"><button class="btn ghost sm" data-card="${p.id}" type="button">프로필</button></div>
        </div>`;
      }).join('')}</div>` : '<p class="small muted">아직 뽑은 카드가 없습니다. 첫 팩을 열어 보세요!</p>'}`;
  }
  function bindPacks() {
    $$('#mtBody [data-open]').forEach(b => b.addEventListener('click', () => openPack(b.dataset.open, b.dataset.ticket === '1')));
    $$('#mtBody [data-card]').forEach(b => b.addEventListener('click', () => openPlayerModal(b.dataset.card)));
  }
  function openPack(key, useTicket) {
    const mt = APP.ensureMyTeam(); const pack = D.packByKey(key); SFX.init();
    let viaTicket = false;
    if (useTicket && (mt.tickets[key] || 0) > 0) { mt.tickets[key]--; viaTicket = true; }
    else {
      if (!useTicket && (mt.tickets[key] || 0) > 0) { mt.tickets[key]--; viaTicket = true; }
      else if (!APP.spendVC(pack.cost)) {
        if ((mt.tickets[key] || 0) > 0) { mt.tickets[key]--; viaTicket = true; }
        else { APP.toastGlobal('VC가 부족합니다 — 경기나 감독 모드로 VC를 모으세요'); SFX.bad(); return; }
      }
    }
    const res = D.drawPackCard(key); const pl = res.player; const r = res.rarity;
    const ownedIds = D.TEAM_BY_ABBR[mt.team].roster.map(x => x.id);
    const isDup = ownedIds.indexOf(pl.id) >= 0 || (mt.cards || []).some(c => c.id === pl.id);
    let refVc = 0, msg = '';
    let num = 0;
    if (isDup) {
      mt.shards = (mt.shards || 0) + 1; refVc = pack.dupVc; APP.addVC(refVc);
      msg = '중복 카드! 능력치 조각 +1 · VC +' + fmt(refVc) + ' 환급';
    } else {
      const prof = pl.prof || null;
      num = (prof && STAR_NUM[prof.id] !== undefined) ? STAR_NUM[prof.id] : 4 + (parseInt(String(pl.id).split('-')[1], 10) || 0);
      mt.cards.push({ id: pl.id, num });
      mt.order.push(pl.id);
      msg = '🎉 새 카드 획득! 내 로스터(벤치)에 추가되었습니다';
    }
    save(K.team, mt); SFX.good();
    S.lastPack = { playerId: pl.id, pack, rarity: r, isDup, refVc, viaTicket, num, msg };
    showPackModal();
  }
  function showPackModal() {
    const lp = S.lastPack; if (!lp) return;
    const mt = APP.ensureMyTeam();
    const pl = D.PLAYERS.find(x => x.id === lp.playerId) || {};
    const prof = pl.prof || D.profileFor(pl.name);
    const pShow = { id: pl.id, name: pl.name, number: lp.num || 7, prof, look: null };
    const src = faceSrc(pl.id, prof);
    const team = D.TEAM_BY_ABBR[mt.team];
    const r = lp.rarity;
    const body = `
      <div class="pack-stage" style="--rc:${r.color};--pc:${lp.pack.color}">
        <div class="pk-burst"></div>
        <div class="pk-rain">${Array.from({ length: 14 }).map((_, i) => `<i style="--i:${i};background:${i % 2 ? r.color : lp.pack.color}"></i>`).join('')}</div>
        <div class="reveal-card">
          <div class="rc-aura" style="background:radial-gradient(circle,${r.color}88,transparent 70%)"></div>
          <div class="rc-top"><span class="rc-ov">${pl.ovr}</span><span class="rc-pos">${esc(pl.pos)}</span><span class="rc-rar" style="color:${r.color}">${r.name}</span></div>
          <div class="rc-img">${src ? `<img src="${esc(src)}" alt="${esc(pl.name)}">` : `<span class="rc-num">${esc(lp.num || 7)}</span>`}</div>
          <div class="rc-nm">${esc(pl.name)}${pl.star ? ' ★' : ''}</div>
          <div class="rc-meta">#${esc(lp.num || 7)} · ${esc(prof ? prof.teamName || prof.team : pl.team)}${prof ? ' · ' + prof.h + 'cm / ' + prof.w + 'kg / 윙스팬 ' + prof.ws + 'cm' : ''}</div>
          <div class="rc-msg ${lp.isDup ? 'dup' : 'new'}">${esc(lp.msg)}</div>
        </div>
        ${lp.viaTicket ? '<div class="pk-note">무료 티켓으로 개봉</div>' : ''}
      </div>`;
    const canAgain = S.vc >= lp.pack.cost || (mt.tickets[lp.pack.key] || 0) > 0;
    const footer = `<button class="btn ghost" data-close="1" type="button">확인</button>${canAgain ? `<button class="btn" id="pkAgain" type="button">🎁 ${esc(lp.pack.name)} 한 번 더 열기</button>` : ''}`;
    APP.modal('🎁 ' + esc(lp.pack.name) + ' 개봉!', body, footer);
    const ag = $('#pkAgain'); if (ag) ag.addEventListener('click', () => {
      APP.closeModal();
      if ((mt.tickets[lp.pack.key] || 0) > 0) openPack(lp.pack.key, true);
      else if (S.vc >= lp.pack.cost) openPack(lp.pack.key, false);
      else { APP.toastGlobal('VC가 부족합니다'); APP.modes.renderMyTeam(); }
    });
    const root = $('#modalRoot');
    const obs = root.querySelectorAll('[data-close]');
    obs.forEach(b => b.addEventListener('click', () => { APP.modes.renderMyTeam(); }));
  }

  // ═══════════════════════════════════════════════════════════════════
  // 3) 선수 키우기 (MyCAREER 부활)
  // ═══════════════════════════════════════════════════════════════════
  const DEF_H = { PG: 188, SG: 193, SF: 198, PF: 203, C: 208 };
  const DEF_W = { PG: 84, SG: 90, SF: 98, PF: 105, C: 112 };
  function careerForm() {
    const f = S.careerForm || (S.careerForm = { name: '보준', pos: 'SG', arch: 'shooter', era: '현대', number: 7, h: 193, w: 90, skin: '#c68a5a', hair: '#15110e', hairStyle: 'fade', beard: 'none', accessory: '' });
    const team = D.TEAM_BY_ABBR[APP.ensureMyTeam().team];
    const arch = APP.CAREER_ARCH[f.arch]; const base = Object.assign({}, arch.a); const em = ERA_MOD[f.era] || {};
    FACE_ATTRS.forEach(k => { base[k] = clamp((base[k] || 0) + (em[k] || 0), 30, 99); });
    return `
      <div class="card">
        <h3>🧑‍🎤 내 선수 만들기 <small>— 나의 팀(${esc(team.abbr)}) 로스터에 추가되어 3D 코트를 직접 뛥니다</small></h3>
        <div class="grid g2" style="margin-top:10px">
          <div>
            <div class="opt-grid">
              <div class="field"><label>이름</label><input type="text" id="crName" maxlength="12" value="${esc(f.name)}"></div>
              <div class="field"><label>포지션</label><select id="crPos">${D.POS_LIST.map(p => `<option ${f.pos === p ? 'selected' : ''}>${p}</option>`).join('')}</select></div>
              <div class="field"><label>아키타입</label><select id="crArch">${Object.keys(APP.CAREER_ARCH).map(k => `<option value="${k}" ${f.arch === k ? 'selected' : ''}>${APP.CAREER_ARCH[k].name}</option>`).join('')}</select></div>
              <div class="field"><label>시대</label><select id="crEra">${ERAS.map(([k, n]) => `<option value="${k}" ${f.era === k ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
              <div class="field"><label>키 (cm)</label><input type="number" id="crH" min="165" max="230" value="${f.h}"></div>
              <div class="field"><label>몸무게 (kg)</label><input type="number" id="crW" min="60" max="145" value="${f.w}"></div>
              <div class="field"><label>유니폼 번호 (0~99)</label><input type="number" id="crNum" min="0" max="99" value="${Number(f.number) || 0}"></div>
            </div>
            <p class="small muted" style="margin-top:8px">아키타입: <b style="color:var(--acc2)">${esc(arch.name)}</b> — ${esc(arch.desc)} · 시대 보정: ${esc(f.era)}</p>
          </div>
          <div>
            <div class="look-row" style="align-items:center">
              <span id="crAvatar">${avatarHtml(f.skin, f.hair, f.number, f.accessory, team.c1)}</span>
              <div style="flex:1;min-width:150px">
                <div class="small muted">피부톤</div>
                <div class="look-row" style="margin:4px 0 8px">${APP.SKINS.map(c => `<button type="button" class="sw ${f.skin === c ? 'on' : ''}" data-skin="${c}" style="background:${c}"></button>`).join('')}</div>
                <div class="small muted">헤어 색</div>
                <div class="look-row" style="margin:4px 0 8px">${APP.HAIRS.map(c => `<button type="button" class="sw ${f.hair === c ? 'on' : ''}" data-hair="${c}" style="background:${c}"></button>`).join('')}</div>
                <div class="small muted">헤어 스타일</div>
                <div class="seg" style="margin:4px 0 8px">${HAIR_STYLES.map(([k, n]) => `<button type="button" data-hs="${k}" class="${f.hairStyle === k ? 'on' : ''}">${n}</button>`).join('')}</div>
                <div class="small muted">수염</div>
                <div class="seg" style="margin:4px 0 8px">${BEARDS.map(([k, n]) => `<button type="button" data-bd="${k}" class="${f.beard === k ? 'on' : ''}">${n}</button>`).join('')}</div>
                <div class="small muted">액세서리</div>
                <div class="seg">${ACCESS.map(([k, n]) => `<button type="button" data-acc="${k}" class="${f.accessory === k ? 'on' : ''}">${n}</button>`).join('')}</div>
              </div>
            </div>
          </div>
        </div>
        <div style="margin-top:10px">${FACE_ATTRS.map((k) => { const n = ATTR_LIST.find(x => x[0] === k)[1]; return `<div class="attr-row"><span class="nm">${n}</span><div class="bar"><i style="width:${base[k]}%"></i></div><span class="v">${base[k]}</span></div>`; }).join('')}</div>
      </div>
      <div class="lu-actions">
        <button class="btn lg" id="crCreate" type="button">✅ 내 선수 생성 · 나의 팀에 추가</button>
        <span class="small muted">OVR 예상 <b style="color:var(--acc2)">${APP.ovrOf(base)}</b></span>
      </div>`;
  }
  function careerHtml() {
    const mt = APP.ensureMyTeam(); const c = mt.career;
    if (!c) return careerForm();
    const team = D.TEAM_BY_ABBR[mt.team];
    const p = APP.playerPoly('MYP');
    const attrs = p ? p.attrs : APP.careerFullAttrs(c);
    const lvl = c.level || 1, xp = c.xp || 0, need = APP.careerNeed(lvl);
    const profLike = { portrait: null };
    const src = faceSrc('MYP', null);
    return `
      <div class="card cr-card">
        <div class="pc-head">
          <div class="pcm-portrait" style="--rc:var(--acc2)">${src ? `<img src="${esc(src)}" alt="내 선수">` : avatarHtml(c.look.skin, c.look.hair, c.number, c.look.accessory, team.c1)}</div>
          <div style="flex:1;min-width:160px">
            <div class="small muted">${esc(team.abbr)} · ${esc((APP.CAREER_ARCH[c.arch] || {}).name || '')} · ${esc(c.pos)} · ${esc(c.era || '현대')} · ${c.h || Math.round((APP.POS_H[c.pos] || 6.6667) * 30.48)}cm / ${c.w || '—'}kg</div>
            <div style="font-size:22px;font-weight:900;line-height:1.15">${esc(c.name)} <span class="muted" style="font-size:13px">#${esc(c.number)}</span> <span class="cr-lv">Lv.${lvl}</span></div>
            <div class="xp-bar"><i style="width:${Math.round(clamp(xp / need, 0, 1) * 100)}%"></i></div>
            <div class="small muted">XP ${xp} / ${need} · 스킬 포인트 <b style="color:var(--acc2)">${c.sp || 0}</b> · 능력치 조각 ${mt.shards || 0} ${c.added ? '· 로스터 포함' : '· 로스터 미포함'}</div>
          </div>
          <div class="pc-ovr"><b>${p ? p.ovr : APP.ovrOf(c.attrs)}</b><span>OVR</span></div>
        </div>
        <div class="cr-actions">
          <button class="btn" id="crPlay" type="button">🏀 내 선수로 AI 대전 뛰기</button>
          <label class="btn ghost sm" for="crFace">📷 얼굴 사진 업로드<input type="file" id="crFace" accept="image/*" hidden></label>
          ${src ? '<button class="btn ghost sm" id="crFaceReset" type="button">얼굴 사진 제거</button>' : ''}
          <button class="btn ghost sm" id="crEdit" type="button">외형 수정</button>
          <button class="btn danger sm" id="crDel" type="button">선수 삭제</button>
        </div>
        <p class="small muted" style="margin:8px 0 0">경기(AI 대전 · 친구 대전)를 마치면 <b>XP</b>를 받아 레벨업하고, 레벨업마다 <b>스킬 포인트 +2</b>를 얻습니다. 스킬 포인트 또는 능력치 조각 3개로 능력치를 올리세요.</p>
      </div>
      <div class="card" style="margin-top:12px">
        <h3>내 선수 능력치 <small>${(c.sp || 0) > 0 ? '스킬 포인트 ' + c.sp + '개 보유 — + 버튼으로 성장' : '경기 후 XP로 스킬 포인트 획득'}</small></h3>
        <div class="pcm-attrs" style="margin-top:8px">${ATTR_LIST.map(([k, n]) => {
          const v = Math.round(attrs[k] || 0);
          const canSp = (c.sp || 0) > 0 && v < 99 && k !== 'block' && k !== 'steal' && k !== 'ft' && k !== 'mid';
          const canSh = (mt.shards || 0) >= 3 && v < 99 && k !== 'mid';
          return `<div class="attr-row grow-row"><span class="nm">${n}</span><div class="bar"><i style="width:${clamp(v, 0, 99)}%"></i></div><span class="v">${v}</span><span class="grow-b"><button type="button" class="btn sm ${canSp ? '' : 'ghost'}" data-sp="${k}" ${canSp ? '' : 'disabled'} title="스킬 포인트 1">+</button><button type="button" class="shbtn" data-sh="${k}" ${canSh ? '' : 'disabled'} title="능력치 조각 3">🧩</button></span></div>`;
        }).join('')}</div>
      </div>`;
  }
  function bindCareer() {
    const mt = APP.ensureMyTeam(); const c = mt.career;
    if (!c) {
      const f = S.careerForm; const rerender = () => APP.modes.renderMyTeam();
      const nm = $('#crName'); if (nm) nm.addEventListener('input', e => { f.name = e.target.value; });
      const pos = $('#crPos'); if (pos) pos.addEventListener('change', e => { f.pos = e.target.value; f.h = DEF_H[f.pos] || 193; f.w = DEF_W[f.pos] || 90; rerender(); });
      const arch = $('#crArch'); if (arch) arch.addEventListener('change', e => { f.arch = e.target.value; rerender(); });
      const era = $('#crEra'); if (era) era.addEventListener('change', e => { f.era = e.target.value; rerender(); });
      const hh = $('#crH'); if (hh) hh.addEventListener('input', e => { f.h = clamp(parseInt(e.target.value || '190', 10) || 190, 165, 230); });
      const ww = $('#crW'); if (ww) ww.addEventListener('input', e => { f.w = clamp(parseInt(e.target.value || '90', 10) || 90, 60, 145); });
      const num = $('#crNum'); if (num) num.addEventListener('input', e => { f.number = clamp(parseInt(e.target.value || '0', 10) || 0, 0, 99); const a = $('#crAvatar'); if (a) a.innerHTML = avatarHtml(f.skin, f.hair, f.number, f.accessory, D.TEAM_BY_ABBR[mt.team].c1); });
      $$('#mtBody [data-skin]').forEach(b => b.addEventListener('click', () => { f.skin = b.dataset.skin; rerender(); }));
      $$('#mtBody [data-hair]').forEach(b => b.addEventListener('click', () => { f.hair = b.dataset.hair; rerender(); }));
      $$('#mtBody [data-hs]').forEach(b => b.addEventListener('click', () => { f.hairStyle = b.dataset.hs; rerender(); }));
      $$('#mtBody [data-bd]').forEach(b => b.addEventListener('click', () => { f.beard = b.dataset.bd; rerender(); }));
      $$('#mtBody [data-acc]').forEach(b => b.addEventListener('click', () => { f.accessory = b.dataset.acc; rerender(); }));
      const go = $('#crCreate'); if (go) go.addEventListener('click', () => {
        const name = (f.name || '').trim() || '내 선수';
        const base = Object.assign({}, APP.CAREER_ARCH[f.arch].a); const em = ERA_MOD[f.era] || {};
        FACE_ATTRS.forEach(k => { base[k] = clamp((base[k] || 0) + (em[k] || 0), 30, 99); });
        mt.career = {
          name, pos: f.pos, arch: f.arch, number: f.number, era: f.era, h: f.h, w: f.w,
          look: { skin: f.skin, hair: f.hair, accessory: f.accessory, hairStyle: f.hairStyle, beard: f.beard, h: f.h, w: f.w, era: f.era },
          attrs: base, xp: 0, level: 1, sp: 0, added: true
        };
        if (mt.order.indexOf('MYP') < 0) mt.order.push('MYP');
        save(K.team, mt); SFX.good(); APP.toastGlobal('내 선수 생성 완료 — 나의 팀 로스터에 추가되었습니다!');
        APP.modes.renderMyTeam();
      });
      return;
    }
    const p1 = $('#crPlay'); if (p1) p1.addEventListener('click', () => { SFX.good(); APP.setView('ai'); APP.toastGlobal('AI 대전에서 내 선수를 선발로 올려 뛰게 해 보세요'); });
    const cf = $('#crFace'); if (cf) cf.addEventListener('change', e => {
      const fl = e.target.files && e.target.files[0]; if (!fl) return;
      readImageFile(fl, url => { if (!url) { APP.toastGlobal('사진을 읽지 못했습니다'); return; } S.faces['MYP'] = url; save(K.faces, S.faces); SFX.good(); APP.toastGlobal('내 선수 얼굴 사진 적용!'); APP.modes.renderMyTeam(); });
    });
    const cfr = $('#crFaceReset'); if (cfr) cfr.addEventListener('click', () => { delete S.faces['MYP']; save(K.faces, S.faces); SFX.ui(); APP.modes.renderMyTeam(); });
    $$('#mtBody [data-sp]').forEach(b => b.addEventListener('click', () => {
      const k = b.dataset.sp; const cc = mt.career;
      if ((cc.sp || 0) <= 0) return;
      if ((cc.attrs[k] || 0) >= 99) return;
      cc.attrs[k] = Math.min(99, (cc.attrs[k] || 0) + 1); cc.sp--; save(K.team, mt); SFX.good();
      APP.toastGlobal(ATTR_LIST.find(x => x[0] === k)[1] + ' +1 → ' + cc.attrs[k]); APP.modes.renderMyTeam();
    }));
    $$('#mtBody [data-sh]').forEach(b => b.addEventListener('click', () => {
      const k = b.dataset.sh; const cc = mt.career;
      if ((mt.shards || 0) < 3) { APP.toastGlobal('능력치 조각이 3개 필요합니다'); return; }
      const cur = k === 'block' ? cc.attrs.def : k === 'steal' ? cc.attrs.def : k === 'ft' ? cc.attrs.three : cc.attrs[k];
      if ((cur || 0) >= 99) return;
      if (cc.attrs[k] !== undefined) cc.attrs[k] = Math.min(99, (cc.attrs[k] || 0) + 1);
      else if (k === 'block') cc.attrs.def = Math.min(99, cc.attrs.def + 1);
      else if (k === 'steal') cc.attrs.def = Math.min(99, cc.attrs.def + 1);
      else if (k === 'ft') cc.attrs.three = Math.min(99, cc.attrs.three + 1);
      mt.shards -= 3; save(K.team, mt); SFX.good();
      APP.toastGlobal('조각 3개 사용 — ' + ATTR_LIST.find(x => x[0] === k)[1] + ' 강화!'); APP.modes.renderMyTeam();
    }));
    const b2 = $('#crEdit'); if (b2) b2.addEventListener('click', () => {
      const body = `
        <div class="look-row" style="align-items:center;margin-bottom:10px">
          <span id="edAv">${avatarHtml(c.look.skin, c.look.hair, c.number, c.look.accessory, D.TEAM_BY_ABBR[mt.team].c1)}</span>
          <div style="flex:1;min-width:160px">
            <div class="small muted">피부톤</div><div class="look-row" style="margin:4px 0 8px">${APP.SKINS.map(x => `<button type="button" class="sw ${c.look.skin === x ? 'on' : ''}" data-edskin="${x}" style="background:${x}"></button>`).join('')}</div>
            <div class="small muted">헤어</div><div class="look-row" style="margin:4px 0 8px">${APP.HAIRS.map(x => `<button type="button" class="sw ${c.look.hair === x ? 'on' : ''}" data-edhair="${x}" style="background:${x}"></button>`).join('')}</div>
            <div class="small muted">헤어 스타일</div><div class="seg" style="margin:4px 0 8px">${HAIR_STYLES.map(([k, n]) => `<button type="button" data-edhs="${k}" class="${(c.look.hairStyle || 'short') === k ? 'on' : ''}">${n}</button>`).join('')}</div>
            <div class="small muted">수염</div><div class="seg" style="margin:4px 0 8px">${BEARDS.map(([k, n]) => `<button type="button" data-edbd="${k}" class="${(c.look.beard || 'none') === k ? 'on' : ''}">${n}</button>`).join('')}</div>
            <div class="small muted">액세서리</div><div class="seg">${ACCESS.map(([k, n]) => `<button type="button" data-edacc="${k}" class="${c.look.accessory === k ? 'on' : ''}">${n}</button>`).join('')}</div>
          </div>
        </div>
        <div class="grid g2">
          <div class="field"><label>유니폼 번호</label><input type="number" id="edNum" min="0" max="99" value="${Number(c.number) || 0}"></div>
          <div class="field"><label>키 (cm)</label><input type="number" id="edH" min="165" max="230" value="${c.h || 193}"></div>
          <div class="field"><label>몸무게 (kg)</label><input type="number" id="edW" min="60" max="145" value="${c.w || 90}"></div>
        </div>`;
      APP.modal('외형 수정', body, '<button class="btn ghost" data-close="1" type="button">취소</button><button class="btn" id="edSave" type="button">저장</button>');
      const root = $('#modalRoot');
      const strip = () => { const e = $('#edAv'); if (e) e.innerHTML = avatarHtml(c.look.skin, c.look.hair, Number($('#edNum').value) || 0, c.look.accessory, D.TEAM_BY_ABBR[mt.team].c1); };
      root.querySelectorAll('[data-edskin]').forEach(b => b.addEventListener('click', () => { c.look.skin = b.dataset.edskin; strip(); root.querySelectorAll('[data-edskin]').forEach(x => x.classList.toggle('on', x === b)); }));
      root.querySelectorAll('[data-edhair]').forEach(b => b.addEventListener('click', () => { c.look.hair = b.dataset.edhair; strip(); root.querySelectorAll('[data-edhair]').forEach(x => x.classList.toggle('on', x === b)); }));
      root.querySelectorAll('[data-edhs]').forEach(b => b.addEventListener('click', () => { c.look.hairStyle = b.dataset.edhs; root.querySelectorAll('[data-edhs]').forEach(x => x.classList.toggle('on', x === b)); }));
      root.querySelectorAll('[data-edbd]').forEach(b => b.addEventListener('click', () => { c.look.beard = b.dataset.edbd; root.querySelectorAll('[data-edbd]').forEach(x => x.classList.toggle('on', x === b)); }));
      root.querySelectorAll('[data-edacc]').forEach(b => b.addEventListener('click', () => { c.look.accessory = b.dataset.edacc; strip(); root.querySelectorAll('[data-edacc]').forEach(x => x.classList.toggle('on', x === b)); }));
      const sv = $('#edSave'); if (sv) sv.addEventListener('click', () => {
        c.number = clamp(parseInt($('#edNum').value || '0', 10) || 0, 0, 99);
        c.h = clamp(parseInt($('#edH').value || '193', 10) || 193, 165, 230); c.w = clamp(parseInt($('#edW').value || '90', 10) || 90, 60, 145);
        c.look.h = c.h; c.look.w = c.w; save(K.team, mt); APP.closeModal(); APP.toastGlobal('외형을 저장했습니다'); APP.modes.renderMyTeam();
      });
    });
    const b3 = $('#crDel'); if (b3) b3.addEventListener('click', () => {
      APP.modal('선수 삭제', '<p class="muted">정말 내 선수를 삭제할까요? 레벨·강화 기록도 사라집니다.</p>', '<button class="btn ghost" data-close="1" type="button">취소</button><button class="btn danger" id="crDelYes" type="button">삭제</button>');
      $('#crDelYes').addEventListener('click', () => {
        mt.career = null; mt.order = mt.order.filter(id => id !== 'MYP'); delete mt.boosts['MYP'];
        save(K.team, mt); APP.closeModal(); SFX.ui(); APP.modes.renderMyTeam();
      });
    });
  }

  // ═══════════════════════════════════════════════════════════════════
  // 4) 감독 모드 (MyNBA 부활)
  // ═══════════════════════════════════════════════════════════════════
  const MN_ROUNDS = 82;
  function mnSave() { save(K.mynba, S.mynba); }
  function mnStrength(M, abbr) {
    const rs = M.rosters[abbr] || [];
    const top = rs.slice().sort((a, b) => b.ovr - a.ovr).slice(0, 5);
    const base = top.length ? top.reduce((s, p) => s + p.ovr, 0) / top.length : 78;
    return base + (top.length >= 5 ? 0 : -3);
  }
  function mnStart(abbr) {
    const rosters = {};
    D.TEAMS.forEach(t => { rosters[t.abbr] = t.roster.map((p, i) => ({ id: p.id, name: p.name, pos: p.pos, ovr: p.ovr, num: 4 + i })); });
    const wins = {}, loss = {}; D.TEAMS.forEach(t => { wins[t.abbr] = 0; loss[t.abbr] = 0; });
    S.mynba = { team: abbr, season: 1, round: 0, wins, loss, rosters, results: [], myResults: [], trades: [], draft: null, playoffs: null, champion: null, claimed: {}, rewardLog: [] };
    mnGenTrades(); mnSave();
    SFX.good(); APP.toastGlobal(D.TEAM_BY_ABBR[abbr].city + ' ' + D.TEAM_BY_ABBR[abbr].name + ' GM 취임! 시즌이 시작됩니다');
  }
  function mnRoundGames(r) {
    const teams = D.TEAMS.map(t => t.abbr); const n = teams.length;
    const per = n - 1; const cycle = Math.floor(r / per), k = r % per;
    const rot = teams.slice(1); const m = rot.length; const sh = k % m;
    const arr = [teams[0]].concat(rot.slice(m - sh), rot.slice(0, m - sh));
    const games = [];
    for (let i = 0; i < n / 2; i++) { let h = arr[i], a = arr[n - 1 - i]; if (cycle % 2 === 1) { const t = h; h = a; a = t; } games.push([h, a]); }
    return games;
  }
  function mnSimGame(M, h, a) {
    const sa = mnStrength(M, h) + 1.7 + (Math.random() - 0.5) * 6.5;
    const sb = mnStrength(M, a) + (Math.random() - 0.5) * 6.5;
    const diff = sa - sb;
    let hs = Math.round(104 + diff * 1.15 + (Math.random() - 0.5) * 9);
    let as = Math.round(104 - diff * 1.15 + (Math.random() - 0.5) * 9);
    if (hs === as) hs += 1;
    return { h, a, hs, as };
  }
  function mnGrant(key, vc, ticketKey, n, label) {
    const M = S.mynba; if (!M || M.claimed[key]) return false;
    M.claimed[key] = true; APP.addVC(vc);
    const mt = APP.ensureMyTeam();
    if (ticketKey) { mt.tickets[ticketKey] = (mt.tickets[ticketKey] || 0) + (n || 1); save(K.team, mt); }
    const pk = ticketKey ? D.packByKey(ticketKey) : null;
    const txt = '🏆 ' + label + ' — ' + fmt(vc) + ' VC' + (pk ? ' + ' + pk.name + ' ' + (n || 1) + '장' : '');
    M.rewardLog.unshift({ txt, t: Date.now() }); M.rewardLog = M.rewardLog.slice(0, 6);
    SFX.good(); APP.toastGlobal(txt);
    return true;
  }
  function mnCheckMilestones() {
    const M = S.mynba; if (!M) return;
    const w = M.wins[M.team] || 0; const pre = 's' + M.season + ':';
    if (w >= 10) mnGrant(pre + 'w10', 1500, 'bronze', 1, M.season + '시즌 10승');
    if (w >= 30) mnGrant(pre + 'w30', 3000, 'silver', 1, M.season + '시즌 30승');
    if (w >= 50) mnGrant(pre + 'w50', 5000, 'gold', 1, M.season + '시즌 50승');
  }
  function mnAdvance(rounds) {
    const M = S.mynba; if (!M) return;
    let done = 0;
    while (done < rounds && M.round < MN_ROUNDS) {
      const games = mnRoundGames(M.round);
      const my = M.team;
      for (const [h, a] of games) {
        const r = mnSimGame(M, h, a);
        if (r.hs > r.as) { M.wins[h]++; M.loss[a]++; } else { M.wins[a]++; M.loss[h]++; }
        if (h === my || a === my) {
          const win = (h === my) ? r.hs > r.as : r.as > r.hs;
          const opp = h === my ? a : h;
          M.myResults.unshift({ r: M.round + 1, opp, home: h === my, my: h === my ? r.hs : r.as, their: h === my ? r.as : r.hs, win });
          M.myResults = M.myResults.slice(0, 8);
        }
        if (M.results.length < 12) M.results.unshift({ r: M.round + 1, h, a, hs: r.hs, as: r.as });
      }
      M.results = M.results.slice(0, 10);
      M.round++; done++;
      mnCheckMilestones();
    }
    if (M.round >= MN_ROUNDS) {
      if (!M.draft) mnGenDraft();
      if (!M.claimed['s' + M.season + ':po']) {
        const top8 = mnConfSeeds(M).E.concat(mnConfSeeds(M).W);
        if (top8.indexOf(M.team) >= 0) mnGrant('s' + M.season + ':po', 2000, 'silver', 1, '플레이오프 진출');
      }
    }
    mnSave();
    if (rounds === 1) { const last = M.myResults[0]; if (last) SFX.good(); }
  }
  function mnConfSeeds(M) {
    const res = {};
    ['E', 'W'].forEach(c => {
      const list = D.TEAMS.filter(t => t.conf === c).map(t => t.abbr);
      list.sort((a, b) => (M.wins[b] - M.loss[b]) - (M.wins[a] - M.loss[a]) || M.wins[b] - M.wins[a] || mnStrength(M, b) - mnStrength(M, a));
      res[c] = list;
    });
    return res;
  }
  function mnGenDraft() {
    const M = S.mynba;
    const FIRST = ['제이든', '마커스', '타일러', '데빈', '카메론', '조던', '코너', '브라이스', '리암', '에반', '앤서니', '마일스'];
    const LAST = ['카터', '브룩스', '헤이스', '콜먼', '월리스', '그레이엄', '리드', '워커', '그린', '터너', '베일', '스콧'];
    const props = [];
    for (let i = 0; i < 3; i++) {
      const pos = D.POS_LIST[(Math.floor(Math.random() * 5) + i) % 5];
      const ovr = 72 + Math.floor(Math.random() * 10);
      props.push({ id: 'DRF-' + M.season + '-' + i, name: FIRST[Math.floor(Math.random() * FIRST.length)] + ' ' + LAST[Math.floor(Math.random() * LAST.length)], pos, ovr, num: 20 + i });
    }
    M.draft = { prospects: props, done: false };
  }
  function mnDraftPick(id) {
    const M = S.mynba; if (!M || !M.draft || M.draft.done) return;
    const pr = M.draft.prospects.find(p => p.id === id); if (!pr) return;
    M.rosters[M.team].push({ id: pr.id, name: pr.name, pos: pr.pos, ovr: pr.ovr, num: pr.num });
    M.draft.done = true;
    mnGrant('s' + M.season + ':draft', 500, null, 0, '드래프트 지명 (' + pr.name + ')');
    mnSave(); SFX.good(); APP.toastGlobal(pr.name + ' 지명 완료! 감독 로스터에 합류'); APP.modes.renderMyTeam();
  }
  function mnGenTrades() {
    const M = S.mynba; if (!M) return;
    const my = M.team; const others = Object.keys(M.rosters).filter(a => a !== my);
    const list = [];
    const usedGive = {};
    for (let i = 0; i < 3; i++) {
      const myR = M.rosters[my];
      let give = myR[Math.floor(Math.random() * myR.length)];
      let tries = 0;
      while (usedGive[give.id] && tries++ < 8) give = myR[Math.floor(Math.random() * myR.length)];
      usedGive[give.id] = 1;
      const oa = others[Math.floor(Math.random() * others.length)];
      let cands = M.rosters[oa].filter(p => Math.abs(p.ovr - give.ovr) <= 4 && !usedGive[p.id]);
      if (!cands.length) cands = M.rosters[oa];
      const get = cands[Math.floor(Math.random() * cands.length)];
      usedGive[get.id] = 1;
      list.push({ give: { id: give.id, name: give.name, pos: give.pos, ovr: give.ovr, team: my }, get: { id: get.id, name: get.name, pos: get.pos, ovr: get.ovr, team: oa } });
    }
    M.trades = list; mnSave();
  }
  function mnAcceptTrade(idx) {
    const M = S.mynba; const tr = M.trades[idx]; if (!tr) return;
    const a = M.rosters[tr.give.team], b = M.rosters[tr.get.team];
    const ia = a.findIndex(p => p.id === tr.give.id), ib = b.findIndex(p => p.id === tr.get.id);
    if (ia < 0 || ib < 0) { M.trades.splice(idx, 1); mnSave(); APP.modes.renderMyTeam(); return; }
    const pa = a[ia], pb = b[ib];
    a[ia] = Object.assign({}, pb, { id: pb.id }); b[ib] = Object.assign({}, pa, { id: pa.id });
    M.trades.splice(idx, 1); mnSave(); SFX.good();
    APP.toastGlobal('트레이드 성사! ' + pa.name + ' ↔ ' + pb.name); APP.modes.renderMyTeam();
  }
  function mnSimSeries(hi, lo) {
    const M = S.mynba; let hw = 0, lw = 0, g = 0;
    const pat = [0, 0, 1, 1, 0, 1, 0]; // home court for better seed: games 1,2,5,7
    while (hw < 4 && lw < 4) {
      const homeIsHi = pat[g] === 0;
      const sHi = mnStrength(M, hi) + (homeIsHi ? 1.7 : 0) + (Math.random() - 0.5) * 7.5;
      const sLo = mnStrength(M, lo) + (homeIsHi ? 0 : 1.7) + (Math.random() - 0.5) * 7.5;
      const pHi = 1 / (1 + Math.exp(-(sHi - sLo) * 0.42));
      if (Math.random() < pHi) hw++; else lw++;
      g++;
    }
    return { hi, lo, hiW: hw, loW: lw, winner: hw > lw ? hi : lo };
  }
  function mnStartPlayoffs() {
    const M = S.mynba; if (!M || M.round < MN_ROUNDS || M.playoffs) return;
    const seeds = mnConfSeeds(M);
    const mk = (hi, lo, conf) => ({ conf, hi, lo, hiW: 0, loW: 0, winner: null });
    const series = [];
    ['E', 'W'].forEach(c => {
      const s = seeds[c];
      series.push(mk(s[0], s[7], c), mk(s[3], s[4], c), mk(s[1], s[6], c), mk(s[2], s[5], c));
    });
    M.playoffs = { round: 0, series, history: [], champion: null };
    mnSave(); SFX.ui(); APP.modes.renderMyTeam();
  }
  function mnPlayoffRound() {
    const M = S.mynba; const P = M.playoffs; if (!P || P.champion) return;
    const played = P.series.map(s => { const r = mnSimSeries(s.hi, s.lo); return Object.assign({ conf: s.conf }, r); });
    P.history.push(played);
    if (played.length === 1) {
      P.champion = played[0].winner;
      M.champion = P.champion;
      if (P.champion === M.team) mnGrant('s' + M.season + ':champ', 12000, 'superstar', 1, M.season + '시즌 우승!');
      else mnGrant('s' + M.season + ':finals', 2500, 'gold', 1, '파이널 진출');
    } else if (played.length === 8) {
      // R1 → R2
      const w = played.map(s => s.winner);
      P.series = [0, 1, 2, 3].map(i => ({ conf: played[i * 2].conf, hi: w[i * 2], lo: w[i * 2 + 1], hiW: 0, loW: 0, winner: null }));
    } else if (played.length === 4) {
      const w = played.map(s => s.winner);
      P.series = [{ conf: 'E', hi: w[0], lo: w[1], hiW: 0, loW: 0, winner: null }, { conf: 'W', hi: w[2], lo: w[3], hiW: 0, loW: 0, winner: null }];
    } else if (played.length === 2) {
      const w = played.map(s => s.winner);
      P.series = [{ conf: 'F', hi: w[0], lo: w[1], hiW: 0, loW: 0, winner: null }];
    }
    P.round++;
    mnSave(); SFX.good(); APP.modes.renderMyTeam();
  }
  function mnNewSeason() {
    const M = S.mynba; if (!M) return;
    M.season++; M.round = 0; M.playoffs = null; M.champion = null; M.draft = null; M.results = []; M.myResults = [];
    D.TEAMS.forEach(t => { M.wins[t.abbr] = 0; M.loss[t.abbr] = 0; });
    M.claimed = {}; mnGenTrades(); mnSave();
    SFX.good(); APP.toastGlobal(M.season + '시즌 시작!'); APP.modes.renderMyTeam();
  }

  function mnStandingsTable(M, conf) {
    const seeds = mnConfSeeds(M)[conf];
    const my = M.team;
    return `<div class="table-wrap"><table class="tbl mn-tbl"><thead><tr><th>#</th><th>팀</th><th class="num">승</th><th class="num">패</th><th class="num">승률</th><th class="num">전력</th></tr></thead><tbody>${seeds.map((a, i) => {
      const t = D.TEAM_BY_ABBR[a]; const w = M.wins[a], l = M.loss[a]; const pct = (w + l) ? (w / (w + l)).toFixed(3).replace(/^0/, '') : '-';
      return `<tr class="${a === my ? 'my' : ''} ${i < 8 ? 'po' : ''}"><td>${i + 1}</td><td><b>${a}</b> <small class="muted">${esc(t.name)}</small></td><td class="num">${w}</td><td class="num">${l}</td><td class="num">${pct}</td><td class="num">${Math.round(mnStrength(M, a))}</td></tr>`;
    }).join('')}</tbody></table></div>`;
  }
  function mnHtml() {
    const M = S.mynba;
    if (!M) {
      const myAbbr = APP.ensureMyTeam().team;
      return `
        <div class="card mn-intro">
          <h3>🧠 감독 모드 (MyNBA) — 30개 팀 중 1팀 GM 선택</h3>
          <p>정규시즌 82경기를 시뮬레이션하고 순위표·트레이드·드래프트·플레이오프를 직접 운영합니다. 10·30·50승 마일스톤, 플레이오프 진출, 우승 시 <b>VC + 무료 선수팩</b>을 지급합니다.</p>
        </div>
        <div class="sec-h" style="margin-top:12px"><h3>GM으로 시작할 팀 선택 <small>나의 팀(${esc(myAbbr)}) 추천</small></h3></div>
        <div class="team-grid">${D.TEAMS.map(t => `<button type="button" class="tchip ${t.abbr === myAbbr ? 'sel' : ''}" data-mnstart="${t.abbr}" style="--c1:${t.c1}"><b>${t.abbr}</b><span>${esc(t.city)} ${esc(t.name)}</span><i>${t.ovr}</i></button>`).join('')}</div>`;
    }
    const team = D.TEAM_BY_ABBR[M.team]; const seeds = mnConfSeeds(M);
    const mySeed = seeds[team.conf].indexOf(M.team) + 1;
    const w = M.wins[M.team], l = M.loss[M.team];
    const P = M.playoffs;
    const canPlayoffs = M.round >= MN_ROUNDS && !P;
    const tix = Object.values(APP.ensureMyTeam().tickets || {}).reduce((a, b) => a + b, 0);
    const rngR = mnRoundGames(Math.max(0, M.round));
    const nextOpp = M.round < MN_ROUNDS ? (() => { const g = mnRoundGames(M.round).find(x => x[0] === M.team || x[1] === M.team); return g ? (g[0] === M.team ? g[1] : g[0]) : null; })() : null;
    return `
      <div class="mn-head">
        <div class="mn-team" style="--c1:${team.c1};--c2:${team.c2}">
          <div class="ab">${team.abbr}</div>
          <div><b>${esc(team.city)} ${esc(team.name)}</b><span>${M.season}시즌 · ${M.round}/82경기 · ${team.conf === 'E' ? '동부' : '서부'} ${mySeed}번 시드</span></div>
          <div class="mn-rec"><b>${w}승 ${l}패</b><span>승률 ${(w + l) ? (w / (w + l)).toFixed(3).replace(/^0/, '') : '-'}</span></div>
        </div>
        <div class="mn-actions">
          ${M.round < MN_ROUNDS ? `<button class="btn" id="mnNext" type="button">▶ 다음 경기${nextOpp ? ' (vs ' + nextOpp + ')' : ''}</button><button class="btn ghost" id="mnTen" type="button">⏩ 10경기</button><button class="btn ghost" id="mnAll" type="button">⏭ 시즌 완료</button>` : ''}
          ${canPlayoffs ? '<button class="btn good" id="mnPoStart" type="button">🏆 플레이오프 시작</button>' : ''}
          ${P && !P.champion ? `<button class="btn good" id="mnPoNext" type="button">🏆 플레이오프 ${['1라운드', '2라운드', '컨퍼런스 파이널', 'NBA 파이널'][Math.min(3, P.round)]} 시뮬레이션</button>` : ''}
          ${P && P.champion ? `<button class="btn" id="mnNewSeason" type="button">🔄 ${M.season + 1}시즌 시작</button>` : ''}
          <button class="btn ghost sm" id="mnReset" type="button">감독 모드 초기화</button>
        </div>
      </div>
      ${P && P.champion ? `<div class="mn-champ">🏆 ${M.season}시즌 우승 — <b>${P.champion}</b>${P.champion === M.team ? ' 🎉 내 팀이 챔피언! (12,000 VC + 슈퍼스타 팩)' : ''}</div>` : ''}
      <div class="grid g2" style="margin-top:12px">
        <div class="card">
          <h3>내 팀 최근 경기</h3>
          ${M.myResults.length ? `<div class="res-list">${M.myResults.slice(0, 6).map(r => `<div class="res ${r.win ? 'w' : 'l'}"><span class="rd">R${r.r}</span><b>${r.home ? 'vs' : '@'} ${r.opp}</b><span class="sc">${r.my} : ${r.their}</span><em>${r.win ? '승' : '패'}</em></div>`).join('')}</div>` : '<p class="small muted">아직 치른 경기가 없습니다 — “다음 경기”를 눌러 시즌을 시작하세요.</p>'}
          ${M.rewardLog.length ? `<div class="mn-rewards"><b>보상 기록</b>${M.rewardLog.map(x => `<div>${esc(x.txt)}</div>`).join('')}<div class="small muted">보유 팩 티켓 ${tix}장 (선수팩 탭에서 사용)</div></div>` : ''}
        </div>
        <div class="card">
          <h3>트레이드 제안 <small>${M.trades.length ? M.trades.length + '건 대기' : ''}</small></h3>
          ${M.trades.length ? M.trades.map((tr, i) => `<div class="trade">
            <div class="tr-side out"><span class="small muted">내보냄 (${tr.give.team})</span><b>${esc(tr.give.name)}</b><i>${tr.give.pos} · ${tr.give.ovr}</i></div>
            <div class="tr-arrow">⇄</div>
            <div class="tr-side in"><span class="small muted">영입 (${tr.get.team})</span><b>${esc(tr.get.name)}</b><i>${tr.get.pos} · ${tr.get.ovr}</i></div>
            <div class="tr-btns"><button class="btn sm good" data-mntrade-ok="${i}" type="button">수락</button><button class="btn sm ghost" data-mntrade-no="${i}" type="button">거절</button></div>
          </div>`).join('') : '<p class="small muted">대기 중인 제안이 없습니다.</p>'}
          <button class="btn ghost sm" id="mnNewTrades" type="button" style="margin-top:8px">📨 새 제안 받기</button>
        </div>
      </div>
      ${M.draft && !M.draft.done ? `<div class="card mn-draft">
        <h3>🎓 드래프트 — 유망주 1명 지명</h3>
        <div class="grid g3" style="margin-top:8px">${M.draft.prospects.map(p => `<div class="draft-p"><div class="dp-top"><b>${p.ovr}</b><span>${p.pos}</span></div><div class="dp-nm">${esc(p.name)}</div><div class="dp-meta">신인 · 잠재력 ${p.ovr}~${Math.min(92, p.ovr + 8)}</div><button class="btn sm" data-draft="${p.id}" type="button">지명하기</button></div>`).join('')}</div>
      </div>` : ''}
      ${P ? `<div class="card mn-bracket"><h3>🏆 플레이오프 브래킷 <small>${['1라운드', '2라운드', '컨퍼런스 파이널', 'NBA 파이널'][Math.min(3, P.round)]} 진행 중</small></h3>
        <div class="br-rounds">${P.history.map((rd, ri) => `<div class="br-round"><h4>${['1라운드', '2라운드', '컨퍼런스 파이널', 'NBA 파이널'][ri]}</h4>${rd.map(s => `<div class="br-series ${s.winner === M.team ? 'mine' : ''}"><span class="cn">${s.conf}</span><span>${s.hi} <b>${s.hiW}</b> - <b>${s.loW}</b> ${s.lo}</span><em>${s.winner}</em></div>`).join('')}</div>`).join('')}</div>
        ${!P.champion ? `<div class="small muted" style="margin-top:6px">다음 라운드 대진: ${P.series.map(s => s.hi + ' vs ' + s.lo).join(' · ')}</div>` : ''}
      </div>` : ''}
      <div class="sec-h" style="margin-top:14px"><h3>순위표 <small>상위 8팀(초록) 플레이오프 진출</small></h3></div>
      <div class="grid g2">
        <div><h4 class="mn-conf">동부 컨퍼런스</h4>${mnStandingsTable(M, 'E')}</div>
        <div><h4 class="mn-conf">서부 컨퍼런스</h4>${mnStandingsTable(M, 'W')}</div>
      </div>
      <div class="sec-h" style="margin-top:14px"><h3>내 감독 로스터 <small>${esc(team.abbr)} · 12명</small></h3></div>
      <div class="mn-roster">${M.rosters[M.team].slice().sort((a, b) => b.ovr - a.ovr).map(p => `<span class="mr ${p.id.indexOf('DRF') === 0 ? 'rookie' : ''}"><i>${p.pos}</i>${esc(p.name)} <b>${p.ovr}</b></span>`).join('')}</div>`;
  }
  function bindMynba() {
    $$('#mtBody [data-mnstart]').forEach(b => b.addEventListener('click', () => { mnStart(b.dataset.mnstart); APP.modes.renderMyTeam(); }));
    const M = S.mynba; if (!M) return;
    const nx = $('#mnNext'); if (nx) nx.addEventListener('click', () => { mnAdvance(1); SFX.ui(); APP.modes.renderMyTeam(); });
    const ten = $('#mnTen'); if (ten) ten.addEventListener('click', () => { mnAdvance(10); SFX.good(); APP.modes.renderMyTeam(); });
    const all = $('#mnAll'); if (all) all.addEventListener('click', () => { mnAdvance(MN_ROUNDS); SFX.good(); APP.toastGlobal('정규시즌 종료!'); APP.modes.renderMyTeam(); });
    const pos = $('#mnPoStart'); if (pos) pos.addEventListener('click', () => mnStartPlayoffs());
    const pon = $('#mnPoNext'); if (pon) pon.addEventListener('click', () => mnPlayoffRound());
    const ns = $('#mnNewSeason'); if (ns) ns.addEventListener('click', () => mnNewSeason());
    const rs = $('#mnReset'); if (rs) rs.addEventListener('click', () => {
      APP.modal('감독 모드 초기화', '<p class="muted">현재 감독 모드 커리어(시즌·순위·로스터 변경)를 지우고 처음부터 다시 시작할까요?</p>', '<button class="btn ghost" data-close="1" type="button">취소</button><button class="btn danger" id="mnResetYes" type="button">초기화</button>');
      const y = $('#mnResetYes'); if (y) y.addEventListener('click', () => { S.mynba = null; save(K.mynba, null); APP.closeModal(); SFX.ui(); APP.modes.renderMyTeam(); });
    });
    const nt = $('#mnNewTrades'); if (nt) nt.addEventListener('click', () => { mnGenTrades(); SFX.ui(); APP.modes.renderMyTeam(); });
    $$('#mtBody [data-mntrade-ok]').forEach(b => b.addEventListener('click', () => mnAcceptTrade(parseInt(b.dataset.mntradeOk, 10))));
    $$('#mtBody [data-mntrade-no]').forEach(b => b.addEventListener('click', () => { S.mynba.trades.splice(parseInt(b.dataset.mntradeNo, 10), 1); mnSave(); SFX.ui(); APP.modes.renderMyTeam(); }));
    $$('#mtBody [data-draft]').forEach(b => b.addEventListener('click', () => mnDraftPick(b.dataset.draft)));
  }

  APP.MT = {
    lineup: { html: lineupHtml, bind: bindLineup },
    packs: { html: packsHtml, bind: bindPacks },
    career: { html: careerHtml, bind: bindCareer },
    mynba: { html: mnHtml, bind: bindMynba },
    openPlayerModal, doBoost, openPack,
    _mn: { start: mnStart, advance: mnAdvance, startPlayoffs: mnStartPlayoffs, playoffRound: mnPlayoffRound, newSeason: mnNewSeason, genTrades: mnGenTrades },
    _getCareerForm: () => S.careerForm
  };
})(window);
