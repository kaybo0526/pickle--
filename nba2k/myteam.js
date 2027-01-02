/* NBA 2K27 Web v3.3.0 — myteam.js : 나의 팀(카드·세부 능력치·선발 라인업) · 우편함 · 가이드 */
(function (global) {
  'use strict';
  const APP = global.NBA2K_APP; const D = APP.D, S = APP.S, SFX = APP.SFX;
  const { $, $$, esc, fmt } = APP;
  const CARD = () => global.NBA2K_CARD;
  const POS_LIST = ['PG', 'SG', 'SF', 'PF', 'C'];

  function cardDisplay(card) { const canon = D.PLAYER_BY_NAME && D.PLAYER_BY_NAME[card.name]; return { id: canon ? canon.id : undefined, name: card.name, pos: card.pos, num: card.num, prof: D.profileFor(card.name) || null }; }
  function cardFace(card, team, cls) { return APP.faceHtml(cardDisplay(card), cls || 'fill', team ? team.c1 : '#2a3a52'); }
  function cardKindLabel(card) { if (card.season === 'allstar') return '올스타 카드'; return card.kind === 'rep' ? '대표 선수 일반카드' : (card.kind === 'ai' ? '리그 로스터' : (card.kind === 'shop' ? '상점 카드팩' : '무료팩 카드')); }
  function dtStr(ts) {
    try { const d = new Date(ts); const p = n => String(n).padStart(2, '0'); return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + p(d.getHours()) + ':' + p(d.getMinutes()); } catch (e) { return ''; }
  }

  // ════════════════════════════ 나의 팀 ════════════════════════════
  function renderMyTeam() {
    const el = $('#view-myteam'); if (!el) return;
    const st = CARD().state(); if (!st || !st.team) return;
    const team = D.TEAM_BY_ABBR[st.team];
    const lineup = CARD().lineupCards(st);
    const starters = lineup.filter(Boolean);
    const teamOvr = starters.length ? Math.round(starters.reduce((s, c) => s + c.ovr, 0) / starters.length) : 0;
    const lg = st.league && st.league.teams ? st.league.teams[st.team] : null;
    const un = CARD().unclaimed(st).length;
    const won = CARD().wonOf(st);

    const slotHtml = POS_LIST.map((pos, i) => {
      const c = lineup[i];
      if (!c) return `<button type="button" class="lu-slot empty" data-slot="${pos}"><span class="ls-pos">${pos}</span><span class="ls-plus">＋</span><span class="ls-hint">카드 배치</span></button>`;
      const tier = CARD().tierOf(c.ovr);
      return `<button type="button" class="lu-slot" data-slot="${pos}" style="--rc:${tier.color}">
        <span class="ls-pos">${pos}</span>
        <span class="ls-face">${cardFace(c, team, 'fill')}</span>
        <b class="ls-ovr">${c.ovr}</b>
        <span class="ls-nm">${esc(c.name)}</span>
        <small>${c.pos}${c.pos !== pos ? ' · 비포지션' : ''}</small>
      </button>`;
    }).join('');

    const inLineup = {}; POS_LIST.forEach((p, i) => { if (lineup[i]) inLineup[lineup[i].uid] = p; });
    const cardsHtml = st.cards.slice().sort((a, b) => b.ovr - a.ovr).map(c => {
      const tier = CARD().tierOf(c.ovr); const slot = inLineup[c.uid];
      return `<button type="button" class="playercard ${slot ? 'is-starter' : ''}" data-card="${esc(c.uid)}" style="${CARD().cardStyle(c, tier.color)}">
        <div class="pc-top"><span class="pc-ovr">${c.ovr}</span><span class="pc-pos">${c.pos}</span>${slot ? `<span class="pc-starter">선발 ${slot}</span>` : ''}</div>
        <div class="pc-face">${cardFace(c, team, 'fill')}</div>
        <div class="pc-bottom">
          <div class="pc-nm">${esc(c.name)}</div>
          <div class="pc-season">${esc(CARD().seasonName(c))}</div>
        </div>
      </button>`;
    }).join('');

    el.innerHTML = `
      <div class="win-head">
        <div><div class="kick">MY TEAM · 나의 카드 팀</div><h1>나의 팀</h1><p>선택한 팀의 <b>대표 선수 카드</b>와 <b>무료 팩</b>으로 꾸린 나의 팀입니다. 카드를 누르면 신체·농구 세부 능력치 전체가 열리고, PG·SG·SF·PF·C 선발 라인업을 바꿀 수 있습니다.</p></div>
        <div class="mt-badge" style="--c1:${team.c1};--c2:${team.c2}">
          ${CARD().logoHtml(team.abbr, 46)}
          <div><b>${esc(team.city)} ${esc(team.name)}</b><span>${team.conf === 'E' ? '동부 컨퍼런스' : '서부 컨퍼런스'} · 팀 OVR <strong>${teamOvr}</strong>${lg ? ' · ' + lg.w + '승 ' + lg.l + '패' : ''} · 보유 <strong>${fmt(won)}원</strong></span></div>
        </div>
      </div>
      <div class="card mt3-lineup">
        <div class="sec-h mt3-lh"><h3>선발 라인업 <small>포지션 슬롯을 누르면 가진 카드로 교체할 수 있습니다</small></h3>
          <div class="mt3-acts"><button class="btn ghost sm" id="mtBest" type="button">⚡ OVR 순 자동 편성</button><button class="btn sm" id="mtGoMail" type="button">📬 우편함${un ? ' (' + un + ')' : ''}</button></div></div>
        <div class="lu-slots">${slotHtml}</div>
      </div>
      <div class="card mt3-tactics">
        <div class="sec-h mt3-lh"><h3>📋 직접 전술 설정 <small>공 없는 AI 선수들의 오프볼 위치·수비 매치업 — 리그·친구 매치에 적용됩니다</small></h3></div>
        ${APP.tacticsPanelHtml ? APP.tacticsPanelHtml() : ''}
      </div>
      <div class="sec">
        <h2>보유 선수 카드 <small>${st.cards.length}장 · 카드를 눌러 세부 능력치 보기</small></h2>
        <div class="cards-grid">${cardsHtml || '<p class="small muted">아직 카드가 없습니다. 우편함에서 카드와 무료 팩을 받아 보세요.</p>'}</div>
      </div>`;
    el.querySelectorAll('.lu-slot').forEach(b => b.addEventListener('click', () => { SFX.ui(); openSlotPicker(b.dataset.slot); }));
    el.querySelectorAll('[data-card]').forEach(b => b.addEventListener('click', () => { SFX.ui(); openCardModal(b.dataset.card); }));
    const best = $('#mtBest'); if (best) best.addEventListener('click', () => {
      CARD().bestLineup(st); SFX.good(); APP.toastGlobal('OVR 순으로 선발 라인업을 편성했습니다'); renderMyTeam();
    });
    const gm = $('#mtGoMail'); if (gm) gm.addEventListener('click', () => { SFX.ui(); APP.setView('mailbox'); });
    if (APP.bindTacticsPanel) APP.bindTacticsPanel(el, () => renderMyTeam());
  }

  function openSlotPicker(pos) {
    const st = CARD().state(); const team = D.TEAM_BY_ABBR[st.team];
    const cur = st.lineup[pos];
    const list = st.cards.slice().sort((a, b) => ((b.pos === pos ? 1 : 0) - (a.pos === pos ? 1 : 0)) || (b.ovr - a.ovr));
    const body = `<p class="small muted" style="margin:0 0 10px"><b>${pos}</b> 슬롯에 배치할 카드를 고르세요. 이미 다른 슬롯에 있는 카드를 고르면 서로 자리를 바꿉니다.</p>
      <div class="pick-list">${list.map(c => {
        const tier = CARD().tierOf(c.ovr); const slot = CARD().slotOfCard(st, c.uid);
        return `<button type="button" class="pick-row ${slot === pos ? 'on' : ''}" data-pick="${esc(c.uid)}" style="--rc:${tier.color}">
          <span class="pr-face">${cardFace(c, team, 'fill')}</span>
          <span class="pr-ovr">${c.ovr}</span><span class="pr-pos">${c.pos}</span>
          <span class="pr-nm">${esc(c.name)}</span>
          <span class="pr-slot">${slot ? (slot === pos ? '현재 ' + pos : '선발 ' + slot) : '벤치'}</span>
        </button>`;
      }).join('')}</div>`;
    const footer = `${cur ? '<button class="btn ghost" id="pickClear" type="button">이 슬롯 비우기</button>' : ''}<button class="btn ghost" data-close="1" type="button">닫기</button>`;
    APP.modal('🃏 ' + pos + ' 선발 라인업 — 카드 선택', body, footer);
    $$('#modalRoot [data-pick]').forEach(b => b.addEventListener('click', () => {
      CARD().assignSlot(st, b.dataset.pick, pos);
      const c = CARD().cardByUid(st, b.dataset.pick);
      APP.closeModal(); SFX.good(); APP.toastGlobal(c.name + ' 선수를 ' + pos + ' 슬롯에 배치했습니다'); renderMyTeam();
    }));
    const cl = $('#pickClear'); if (cl) cl.addEventListener('click', () => { CARD().benchCard(st, cur); APP.closeModal(); SFX.ui(); renderMyTeam(); });
  }

  function attrGroupHtml(card) {
    return CARD().ATTR_GROUPS.map(g => `<div class="attr-group">
      <h4>${g.icon} ${esc(g.name)}</h4>
      <div class="attr-list">${g.attrs.map(([k, n]) => {
        const v = Math.round(card.attrs[k] || 0);
        return `<div class="attr-row2"><span class="an">${esc(n)}</span><div class="ab2"><i style="width:${APP.clamp(v, 0, 100)}%"></i></div><b class="av">${v}</b></div>`;
      }).join('')}</div>
    </div>`).join('');
  }

  function openCardModal(uid) {
    const st = CARD().state(); const card = CARD().cardByUid(st, uid); if (!card) return;
    const team = D.TEAM_BY_ABBR[st.team]; const tier = CARD().tierOf(card.ovr); const slot = CARD().slotOfCard(st, uid);
    const ovrCheck = CARD().ovrOf(card.attrs);
    const s1Html = (global.NBA2K_PLAYER && global.NBA2K_PLAYER.seasonBlockHtml) ? global.NBA2K_PLAYER.seasonBlockHtml(card.name, card) : '';
    const body = `
      <div class="pcm c3" style="--rc:${tier.color}">
        <div class="pcm-head">
          <div class="pcm-portrait" style="--rc:${tier.color}">${cardFace(card, team, 'fill')}</div>
          <div class="pcm-ov">${card.ovr}<span>OVR</span></div>
          <div style="min-width:0">
            <div class="pcm-nm">${esc(card.name)} ${slot ? '<em class="mine">선발 ' + slot + '</em>' : ''}</div>
            <div class="pcm-meta">${card.pos} · #${esc(card.num)} · ${esc(card.archetype)} · ${esc(tier.name)}<br>${esc(CARD().seasonName(card))} · ${esc(cardKindLabel(card))} · ${esc(team.city)} ${esc(team.name)}</div>
          </div>
        </div>
        <div class="c3-ovrnote">세부 능력치 ${CARD().ATTR_KEYS.length}개 평균을 반올림한 정수 = <b>OVR ${ovrCheck}</b> (100점 만점)</div>
        ${s1Html}
        <div class="c3-attrs">${attrGroupHtml(card)}</div>
        <div class="c3-assign"><b>선발 라인업 배치</b><span class="small muted">${slot ? '현재 ' + slot + ' 슬롯' : '현재 벤치'} — 포지션을 누르면 배치됩니다</span></div>
      </div>`;
    const btns = POS_LIST.map(p => `<button class="btn sm ${slot === p ? 'good' : 'ghost'}" data-assign="${p}" type="button">${p}</button>`).join('');
    const footer = `<div class="c3-assign-btns">${btns}${slot ? '<button class="btn sm ghost" data-bench="1" type="button">벤치로</button>' : ''}</div><button class="btn ghost" data-close="1" type="button">닫기</button>`;
    APP.modal('🃏 ' + esc(card.name) + ' — OVR ' + card.ovr, body, footer);
    $$('#modalRoot [data-assign]').forEach(b => b.addEventListener('click', () => {
      CARD().assignSlot(st, uid, b.dataset.assign); APP.closeModal(); SFX.good();
      APP.toastGlobal(card.name + ' → 선발 ' + b.dataset.assign + ' 배치'); renderMyTeam(); APP.updateMailBadge();
    }));
    const bn = $('#modalRoot [data-bench]'); if (bn) bn.addEventListener('click', () => { CARD().benchCard(st, uid); APP.closeModal(); SFX.ui(); APP.toastGlobal(card.name + ' 선수를 벤치로 내렸습니다'); renderMyTeam(); });
  }

  // ════════════════════════════ 우편함 ════════════════════════════
  function revealCardHtml(card, team, extra) {
    const tier = CARD().tierOf(card.ovr);
    return `<div class="reveal-mini" style="--rc:${tier.color}">
      <div class="rm-ovr">${card.ovr}<span>OVR</span></div>
      <div class="rm-face">${cardFace(card, team, 'fill')}</div>
      <div class="rm-pos">${card.pos}</div>
      <div class="rm-nm">${esc(card.name)}</div>
      <div class="rm-meta">#${esc(card.num)} · ${esc(card.archetype)}${extra ? ' · ' + esc(extra) : ''}</div>
    </div>`;
  }
  function renderMailbox() {
    const el = $('#view-mailbox'); if (!el) return;
    const st = CARD().state(); if (!st || !st.team) return;
    const team = D.TEAM_BY_ABBR[st.team];
    const un = CARD().unclaimed(st).slice().sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    const cl = CARD().claimedList(st);
    const unHtml = un.length ? un.map(m => {
      const isPack = m.type === 'pack';
      return `<div class="mail-row ${isPack ? 'pack' : 'card'}" data-mail="${esc(m.id)}">
        <div class="mail-ico">${isPack ? '🎁' : '🎴'}</div>
        <div class="mail-info"><b>${esc(m.title)}</b><span>${esc(m.sub)}${isPack ? ' · ' + esc(m.reward.pos) + ' 포지션' : ''}</span></div>
        <button class="btn sm ${isPack ? '' : 'good'}" data-claim="${esc(m.id)}" type="button">${isPack ? '🎁 팩 열기' : '받기'}</button>
      </div>`;
    }).join('') : '<div class="mail-empty">새 우편이 없습니다. 모든 우편을 받았습니다 ✅</div>';
    const clHtml = cl.length ? cl.map(m => {
      const c = m.resultUid ? CARD().cardByUid(st, m.resultUid) : null;
      return `<div class="mail-row claimed">
        <div class="mail-ico">${m.type === 'pack' ? '📦' : '✅'}</div>
        <div class="mail-info"><b>${esc(m.title)}</b><span>${c ? '획득: ' + esc(c.name) + ' (' + c.pos + ' · OVR ' + c.ovr + ')' : esc(m.sub)}</span></div>
        <div class="mail-time">${esc(dtStr(m.claimedAt))}</div>
      </div>`;
    }).join('') : '<p class="small muted">아직 받은 우편 기록이 없습니다.</p>';

    el.innerHTML = `
      <div class="win-head">
        <div><div class="kick">MAILBOX · 우편함</div><h1>우편함</h1><p>선택한 대표 선수의 <b>일반카드</b>와 <b>무료 선수팩 10장</b>이 도착했습니다. 우편을 받으면 선수가 나의 팀에 추가되고, 빈 선발 슬롯에 자동 배치됩니다.</p></div>
        <div class="mail-stat"><span>미수령 <b>${un.length}</b></span><span>보유 카드 <b>${st.cards.length}</b>장</span></div>
      </div>
      <div class="mail-head-row"><h2>미수령 우편 <small>${un.length}통</small></h2><button class="btn ${un.length ? '' : 'ghost'}" id="mailClaimAll" type="button" ${un.length ? '' : 'disabled'}>📬 모두 받기</button></div>
      <div class="mail-list" id="mailUnList">${unHtml}</div>
      <div class="sec"><h2>받은 우편 기록 <small>${cl.length}통</small></h2><div class="mail-list" id="mailClList">${clHtml}</div></div>`;
    $$('#view-mailbox [data-claim]').forEach(b => b.addEventListener('click', () => claimOne(b.dataset.claim)));
    const all = $('#mailClaimAll'); if (all) all.addEventListener('click', claimAllMails);
  }
  function claimOne(id) {
    const st = CARD().state(); const team = D.TEAM_BY_ABBR[st.team];
    const m = st.mailbox.find(x => x.id === id); if (!m || m.claimed) return;
    const r = CARD().claimMail(id); if (!r) return;
    SFX.good(); APP.updateMailBadge();
    if (m.type === 'pack') { showRevealModal('🎁 ' + m.title + ' 개봉!', [r.card], team, m.title); renderMailbox(); }
    else { APP.toastGlobal(r.card.name + ' 선수 카드가 나의 팀에 추가되었습니다 (OVR ' + r.card.ovr + ')'); renderMailbox(); }
  }
  function claimAllMails() {
    const st = CARD().state(); const team = D.TEAM_BY_ABBR[st.team];
    if (!CARD().unclaimed(st).length) return;
    const r = CARD().claimAll(); SFX.good(); APP.updateMailBadge();
    showRevealModal('📬 우편 ' + r.cards.length + '장 모두 받기 완료!', r.cards, team, '무료 팩 10장');
    renderMailbox();
  }
  function showRevealModal(title, cards, team, subTitle) {
    const body = `<div class="reveal-wrap"><p class="small muted" style="margin:0 0 10px">${esc(subTitle || '')} · 총 ${cards.length}명이 나의 팀에 추가되었습니다. 선발 슬롯은 자동으로 채워집니다.</p>
      <div class="reveal-grid">${cards.map(c => revealCardHtml(c, team, c.kind === 'rep' ? '대표카드' : '팩')).join('')}</div></div>`;
    APP.modal(title, body, '<button class="btn" data-close="1" type="button" id="revealOk">확인</button>', () => { APP.updateMailBadge(); if (S.view === 'mailbox') renderMailbox(); else if (S.view === 'myteam') renderMyTeam(); });
    const ok = $('#revealOk'); if (ok) ok.addEventListener('click', () => { APP.closeModal(); APP.updateMailBadge(); APP.setView(S.view); });
  }

  // ════════════════════════════ 가이드 ════════════════════════════
  const GTABS = [['intro', '입문 순서'], ['buttons', '버튼 대응표'], ['controls', '조작 요약'], ['pnr', '픽앤롤'], ['mistakes', '초보 실수'], ['changes', 'v3.3.0 변경점'], ['rules', 'NBA 룰'], ['proplay', 'ProPLAY'], ['facescan', '페이스 스캔'], ['codex', '30팀 도감']];
  function guidePanelHtml(tab) {
    const G = D.GUIDE;
    if (tab === 'intro') return `<h2>${esc(G.intro.title)}</h2>${G.intro.steps.map(s => `<div class="gstep"><div class="n">${s[0]}</div><div><b>${esc(s[1])}</b><span>${esc(s[2])}</span></div></div>`).join('')}</div>`;
    if (tab === 'buttons') return `<h2>${esc(G.buttons.title)}</h2><div class="table-wrap"><table class="gtable"><thead><tr>${G.buttons.cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${G.buttons.rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    if (tab === 'controls') return `<h2>${esc(G.controls.title)}</h2><h3 class="gh3">🏀 공격</h3><table class="gtable"><tbody>${G.controls.offense.map(r => `<tr><td style="width:130px">${esc(r[0])}</td><td>${esc(r[1])}</td></tr>`).join('')}</tbody></table>
      <h3 class="gh3">🛡️ 수비</h3><table class="gtable"><tbody>${G.controls.defense.map(r => `<tr><td style="width:130px">${esc(r[0])}</td><td>${esc(r[1])}</td></tr>`).join('')}</tbody></table>`;
    if (tab === 'pnr') return `<h2>${esc(G.pnr.title)}</h2>${G.pnr.steps.map(s => `<div class="gstep"><div class="n">${s[0][0]}</div><div><b>${esc(s[0])}</b><span>${esc(s[1])}</span></div></div>`).join('')}`;
    if (tab === 'mistakes') return `<h2>${esc(G.mistakes.title)}</h2><ul class="glist">${G.mistakes.items.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
    if (tab === 'changes') return `<h2>v3.3.0 변경점</h2><ul class="glist">
      <li>🖼️ <b>페이스 온 537명</b> — 2026-27 시즌 카드 537명 전원에게 투명 얼굴·상체 이미지(384×384 WebP, assets/players/s1_*.webp)를 붙였습니다. 카드 가운데와 상세 모달·선발 라인업·목록에서 동그란 틀·배경색 없이 얼굴이 나오고, 등번호 폴백은 사라졌습니다</li>
      <li>⭐ <b>올스타 카드 68명</b> — 2020~2026 올스타전 출전 선수 68명(OVR 65~80) 카드 데이터를 추가했습니다. 올스타 카드는 올스타 배경(allstar.webp) · "올스타" 라벨 · 상세 화면에 올스타전 기록(출전 연도·MVP·최고의 해·7년 합계·장점·약점)을 보여 줍니다. 올스타 전용 얼굴 4명은 as_*.webp, 나머지 64명은 시즌1 페이스 온을 씁니다</li>
      <li>🧍 <b>3D 얼굴·체형 연결</b> — 새로 추가된 437명의 3D 얼굴·체형 데이터(season1_faces.js)로 3D 선수 모델과 페이스 온 뷰어가 537명 전원의 얼굴을 갖습니다</li>
      <li>🙅 <b>페이스 온 없는 선수 뽑기 제외</b> — 새 페이스 온 이미지가 없는 선수는 뽑기 풀에서 뺐습니다. 무료 선수팩 10장은 페이스 온이 있는 2026-27 시즌 선수(OVR 34~55) 중에서 뽑고, 대표 선수 2명도 페이스 온이 있는 선수로만 고릅니다. 시즌 카드팩 537명·올스타 68명은 전원 페이스 온 보유(누락 0명). 이미 가진 카드·계정 데이터는 그대로 유지됩니다</li>
      <li>🛍️ 올스타 카드팩은 아직 상점에 열지 않았습니다 (올스타 카드 데이터·배경·상세·3D 연결만 준비)</li>
    </ul>
    <h2 style="margin-top:14px">v3.2.0 변경점</h2><ul class="glist">
      <li>🃏 <b>카드 배경 3종 · 5:7 카드</b> — 나의 팀 카드와 상점 개봉 카드가 세로 5:7 비율에 배경 이미지를 꽉 채워(cover) 깝니다. 배경은 시즌(기본) · 올스타 · 타이틀홀더 3종이며, 시즌 값이 없는 기존 카드는 모두 '시즌'으로 처리됩니다</li>
      <li>🧍 <b>카드 레이아웃 개편</b> — 왼쪽 위 OVR·포지션, 가운데는 동그란 틀과 배경색을 뺀 투명한 선수 얼굴, 아래는 이름과 시즌 이름</li>
      <li>📊 <b>2026-27 시즌 카드 537명</b> — 상점 일반 시즌 카드팩(100원)·팀 선택 일반 시즌 카드팩(200원)이 시즌 카드 537명(2026-12-31 기준 · OVR 최고 웸반야마 70) 중에서 나옵니다. 카드 상세 화면에 키·몸무게·나이·시즌 기록·장점·약점을 표시합니다</li>
      <li>📏 <b>실제 키 반영</b> — 시즌 카드의 키(cm)를 3D 경기 엔진의 키(피트, cm ÷ 30.48)로 그대로 사용합니다</li>
      <li>🛍️ 올스타·타이틀홀더 카드팩은 아직 상점에 열지 않았습니다 (배경과 카드 처리만 준비)</li>
    </ul>
    <h2 style="margin-top:14px">v3.1.1 변경점</h2><ul class="glist">
      <li>🐛 <b>플레이오프 버그 수정</b> — 플레이오프 원정 경기(G3·G4·G6)에서 상대 팀이 홈·원정 양쪽으로 겹쳐 상대 vs 상대(상대 AI 로스터)로 진행되고 내 팀이 패배로 기록되던 문제를 고쳤습니다. 이제 플레이인·플레이오프 모든 경기가 내 팀 vs 상대 팀으로 열리고, 코트 위에는 내 선발 5명·벤치가 그대로 출전합니다</li>
      <li>💰 <b>자동 진행 일일 1,000원 한도</b> — 경기당 10원 그대로, 하루 최대 1,000원까지 (한국 시간 자정 초기화). 리그·상점에 오늘 자동진행 보상 N / 1,000원 표시</li>
      <li>🏅 <b>업적 탭</b> — 직접 플레이 누적 득점 · 한 선수 득점 · 자동 진행 경기 수 · 리그 우승 · 플레이오프 진출 · 친구와 매치. 단계별 진행 바 + 원 보상 받기/모두 받기 (상단 업적 탭 배지)</li>
      <li>🎁 <b>리그 일일 보상</b> — 하루 리그 10경기(직접+자동)를 채우면 하루 1회 랜덤 코인 (리그 화면에서 받기 · 왼쪽 아래 확률표)</li>
      <li>🏆 <b>리그 레벨</b> — 시즌 우승 시 리그 레벨 +1, 상대 29개 팀 능력치가 레벨당 +3 OVR (최대 +18) 상승. 우승하지 못하면 유지. 레벨이 오를수록 일일 보상에서 희귀·대박 확률 상승</li>
    </ul>
    <h2 style="margin-top:14px">v3.1.0 변경점</h2><ul class="glist">
      <li>📋 리그 기록 정책 분리 — <b>자동 진행</b> 경기만 기록지 상세(박스스코어)·개인 순위에 기록. <b>직접 플레이</b>는 승패(팀 순위·시즌 전적)만 반영하고 기록지에는 “직접플레이(승패만 반영)” 배지로 표시</li>
      <li>🏀 경기 룰·사운드 — 파울·바이얼레이션 <b>위치별 인바운드</b>(사이드라인·홈/원정 베이스라인), 쿼터별 <b>팀파울</b> 카운트 HUD(5번째부터 보너스 자유투), <b>샷클락·쿼터 버저</b> 사운드 추가</li>
      <li>📋 <b>직접 전술 설정</b> — 나의 팀 / 리그 경기 전 / 일시정지 메뉴에서 공격(스페이싱[기본]·인사이드 포스트·하이-로우·코너 집중·픽앤롤 중심)과 수비(맨투맨[기본]·2-3 존·3-2 존·풀코트 프레스)를 설정하고 실제 AI 움직임에 반영</li>
      <li>🎮 <b>터치 조작 개편</b> — 수비: 가운데 수비 버튼 누르고 밀착, 누른 채 왼쪽(스틸)/왼쪽 위(더블팀)/위(블록)로 스와이프. 공격: 가운데 비움, 왼쪽 패스(조이스틱 방향 아군), 왼쪽 위 픽, 위 슛. 조이스틱 조금(걷기)/많이(달리기) + 스태미너 HUD</li>
      <li>🛒 <b>상점 탭 + 원(₩) 재화</b> — 일반 시즌 카드팩 100원(30팀 랜덤), 팀 선택 일반 시즌 카드팩 200원(팀 선택). 리그 자동 경기당 10원 · 리그 직접 쿼터당 100원 · 친구 매치 쿼터당 100원</li>
      <li>⏩ <b>직접플레이 → 자동 진행 전환</b> — 진행한 쿼터는 직접플레이 보상(쿼터당 100원), 남은 쿼터는 점수·승률 기반 자동 마무리 후 리그 화면으로 복귀(승패만 반영)</li>
      <li>👥 <b>친구와 매치 설정</b> — 쿼터 수(1~4쿼터) 선택·선수 교체 ON/OFF, 방 데이터로 게스트 화면에도 동일 적용, 쿼터당 100원</li>
      <li>📊 <b>세부 능력치 20개</b> — 자유투(FT) 추가, 실제 선수 성향(3점 슈터형 ↔ 자유투·돌파·골밑형) 반영. 전체 순위→팀 로스터 · 개인 순위 · 기록지 박스스코어에서 선수를 누르면 <b>세부 능력치 + 3D 페이스 온</b> 모달</li>
      <li>🏟️ 기존 3D 선수·아레나·로그인·온보딩·우편함·친구 대전 기능 유지</li></ul>`;
    if (tab === 'rules') return `<h2>${esc(G.rules.title)}</h2><ul class="glist">${G.rules.items.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
    if (tab === 'proplay') return `<h2>${esc(G.proplay.title)}</h2><ul class="glist">${G.proplay.items.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
    if (tab === 'facescan') return `<h2>${esc(G.facescan.title)}</h2>${G.facescan.steps.map(s => `<div class="gstep"><div class="n">${s[0]}</div><div><b>${esc(s[1])}</b><span>${esc(s[2])}</span></div></div>`).join('')}`;
    if (tab === 'codex') return `<h2>30팀 도감 <small class="muted" style="font-weight:400;font-size:12px">리그 모드 카드 스케일 OVR</small></h2><div class="codex">${D.TEAMS.map(t => `<div class="cc" style="--c1:${t.c1};--c2:${t.c2}"><div class="h"><b>${t.abbr}</b><span>${esc(t.city)} ${esc(t.name)} · ${t.conf === 'E' ? '동부' : '서부'}</span><i>${t.ovr}</i></div><ul>${t.starters.map(p => `<li><em>${p.pos}</em>${esc(p.name)}<b>${p.ovr}</b></li>`).join('')}</ul></div>`).join('')}</div>`;
    return '';
  }
  function openGuide() {
    const draw = () => {
      const tab = S.guideTab || 'intro';
      const body = `<div class="tabs gtabs">${GTABS.map(([k, n]) => `<button type="button" data-gtab="${k}" class="${tab === k ? 'on' : ''}">${n}</button>`).join('')}</div><div class="guide-panel">${guidePanelHtml(tab)}</div>`;
      APP.modal('❓ NBA 2K27 가이드 · 조작법', body, '<button class="btn ghost" data-close="1" type="button">닫기</button>');
      $$('#modalRoot [data-gtab]').forEach(b => b.addEventListener('click', () => { S.guideTab = b.dataset.gtab; SFX.ui(); APP.closeModal(); draw(); }));
    };
    draw();
  }

  APP.modes.myteam = renderMyTeam;
  APP.modes.mailbox = renderMailbox;
  global.NBA2K_GUIDE = { open: openGuide, panel: guidePanelHtml };
  global.NBA2K_MYTEAM = { renderMyTeam, renderMailbox, openCardModal, openSlotPicker };
})(window);
