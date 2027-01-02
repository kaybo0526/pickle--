/* NBA 2K27 Web v3.5.0 — myteam.js : 나의 팀(카드·세부 능력치·선발 라인업·카드 강화·같은 팀 시너지) · 우편함 · 가이드 */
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
  // v3.4.0: 같은 팀 시너지 바 — 발동 중인 팀(로고 + 팀명 N명 · +B + 다음 단계), 없으면 안내
  function synergyBarHtml(syn) {
    const rules = '2명 +1 · 3명 +2 · 4명 +3 · 5명 +5';
    const active = syn.filter(r => r.bonus > 0);
    const head = `<div class="syn-head"><span class="syn-ico">🔗</span><b>같은 팀 시너지</b><span class="syn-rules">${rules}</span></div>`;
    if (!syn.length) return `<div class="card syn-bar none" id="synBar">${head}<div class="syn-hint">같은 팀 2명 이상 선발 시 시너지 발동 — 선발 5명을 채우면 자동으로 계산됩니다</div></div>`;
    if (!active.length) {
      return `<div class="card syn-bar none" id="synBar">${head}<div class="syn-hint">같은 팀 2명 이상 선발 시 시너지 발동 — ${syn.map(r => `<span class="syn-mini">${esc(r.team)} ${r.count}명${r.nextCount ? ' <em>' + (r.nextCount - r.count) + '명 더 → +' + r.nextBonus + '</em>' : ''}</span>`).join('')}</div></div>`;
    }
    const rows = active.map(r => {
      const t = D.TEAM_BY_ABBR[r.team];
      const nm = t ? (t.city + ' ' + t.name) : r.team;
      const logo = t ? CARD().logoHtml(r.team, 32) : `<span class="syn-ab">${esc(r.team)}</span>`;
      const next = r.count >= 5 ? '🔥 풀 케미 달성!' : ((r.nextCount - r.count) + '명 더 → +' + r.nextBonus);
      return `<div class="syn-row" style="--c1:${t ? t.c1 : '#445'};--c2:${t ? t.c2 : '#778'}">${logo}
        <div class="syn-info"><b>${esc(nm)} <span class="syn-cnt">${r.count}명</span></b><small>${esc(next)}</small></div>
        <span class="syn-badge">+${r.bonus}</span></div>`;
    }).join('');
    return `<div class="card syn-bar on" id="synBar">${head}<div class="syn-rows">${rows}</div></div>`;
  }

  function renderMyTeam() {
    const el = $('#view-myteam'); if (!el) return;
    const st = CARD().state(); if (!st || !st.team) return;
    const team = D.TEAM_BY_ABBR[st.team];
    const lineup = CARD().lineupCards(st);
    const starters = lineup.filter(Boolean);
    const syn = CARD().calcTeamSynergy(st);
    const synMap = {}; syn.forEach(r => { synMap[r.team] = r.bonus; });
    const synFor = c => (c ? (synMap[CARD().cardTeam(c)] || 0) : 0);
    const effOf = c => CARD().effectiveOvr(c, synFor(c));
    const teamOvr = starters.length ? Math.round(starters.reduce((s, c) => s + effOf(c), 0) / starters.length) : 0;
    const lg = st.league && st.league.teams ? st.league.teams[st.team] : null;
    const un = CARD().unclaimed(st).length;
    const won = CARD().wonOf(st);

    const slotHtml = POS_LIST.map((pos, i) => {
      const c = lineup[i];
      if (!c) return `<button type="button" class="lu-slot empty" data-slot="${pos}"><span class="ls-pos">${pos}</span><span class="ls-plus">＋</span><span class="ls-hint">카드 배치</span></button>`;
      const enh = CARD().enhOf(c), synB = synFor(c), eff = CARD().effectiveOvr(c, synB);
      const tier = CARD().tierOf(eff);
      return `<button type="button" class="lu-slot" data-slot="${pos}" style="--rc:${tier.color}">
        <span class="ls-pos">${pos}</span>
        <span class="ls-face">${cardFace(c, team, 'fill')}</span>
        <b class="ls-ovr">${eff}</b>
        ${(enh || synB) ? `<span class="ls-tags">${enh ? `<i class="ls-enh">+${enh}</i>` : ''}${synB ? `<i class="ls-syn">▲+${synB}</i>` : ''}</span>` : ''}
        <span class="ls-nm">${esc(c.name)}</span>
        <small>${c.pos}${c.pos !== pos ? ' · 비포지션' : ''}</small>
      </button>`;
    }).join('');

    const inLineup = {}; POS_LIST.forEach((p, i) => { if (lineup[i]) inLineup[lineup[i].uid] = p; });
    const cardsHtml = st.cards.slice().sort((a, b) => CARD().effectiveOvr(b, 0) - CARD().effectiveOvr(a, 0)).map(c => {
      const slot = inLineup[c.uid]; const enh = CARD().enhOf(c); const synB = slot ? synFor(c) : 0; const eff = CARD().effectiveOvr(c, synB);
      const tier = CARD().tierOf(eff);
      // v3.5.0: 카드 우상단 '선발' 텍스트 배지 제거 → 선수 소속 팀 로고 배지 (강화 +N 은 로고 바로 아래에 세로 정렬)
      const cTeam = CARD().cardTeam(c); const cLogo = cTeam ? CARD().logoHtml(cTeam, 26) : '';
      const trHtml = (cLogo || enh) ? `<span class="pc-tr">${cLogo ? `<span class="pc-logo" title="${esc(cTeam)} 소속 팀">${cLogo}</span>` : ''}${enh ? `<span class="pc-enh" title="카드 강화 +${enh}">+${enh}</span>` : ''}</span>` : '';
      return `<button type="button" class="playercard ${slot ? 'is-starter' : ''}" data-card="${esc(c.uid)}" style="${CARD().cardStyle(c, tier.color)}">
        <div class="pc-top"><span class="pc-ovr">${eff}</span><span class="pc-pos">${c.pos}</span>${synB ? `<span class="pc-syn" title="같은 팀 시너지 +${synB}">▲+${synB}</span>` : ''}${trHtml}</div>
        <div class="pc-face">${cardFace(c, team, 'fill')}</div>
        <div class="pc-bottom">
          <div class="pc-nm">${esc(c.name)}</div>
          <div class="pc-season">${esc(CARD().seasonName(c))} ${CARD().starsHtml(c, 'pc-stars')}</div>
        </div>
      </button>`;
    }).join('');

    el.innerHTML = `
      <div class="win-head">
        <div><div class="kick">MY TEAM · 나의 카드 팀</div><h1>나의 팀</h1><p>선택한 팀의 <b>대표 선수 카드</b>와 <b>무료 팩</b>으로 꾸린 나의 팀입니다. 카드를 누르면 신체·농구 세부 능력치 전체가 열리고 <b>카드 강화</b>와 <b>같은 팀 시너지</b>를 확인할 수 있습니다.</p></div>
        <div class="mt-badge" style="--c1:${team.c1};--c2:${team.c2}">
          ${CARD().logoHtml(team.abbr, 46)}
          <div><b>${esc(team.city)} ${esc(team.name)}</b><span>${team.conf === 'E' ? '동부 컨퍼런스' : '서부 컨퍼런스'} · 팀 OVR <strong>${teamOvr}</strong>${lg ? ' · ' + lg.w + '승 ' + lg.l + '패' : ''} · 보유 <strong>${fmt(won)}원</strong></span></div>
        </div>
      </div>
      ${synergyBarHtml(syn)}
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
    const eff = c => CARD().effectiveOvr(c, 0);
    const list = st.cards.slice().sort((a, b) => ((b.pos === pos ? 1 : 0) - (a.pos === pos ? 1 : 0)) || (eff(b) - eff(a)));
    const body = `<p class="small muted" style="margin:0 0 10px"><b>${pos}</b> 슬롯에 배치할 카드를 고르세요. 이미 다른 슬롯에 있는 카드를 고르면 서로 자리를 바꿉니다.</p>
      <div class="pick-list">${list.map(c => {
        const enh = CARD().enhOf(c); const ov = eff(c);
        const tier = CARD().tierOf(ov); const slot = CARD().slotOfCard(st, c.uid);
        return `<button type="button" class="pick-row ${slot === pos ? 'on' : ''}" data-pick="${esc(c.uid)}" style="--rc:${tier.color}">
          <span class="pr-face">${cardFace(c, team, 'fill')}</span>
          <span class="pr-ovr">${ov}${enh ? `<small>+${enh}</small>` : ''}</span><span class="pr-pos">${c.pos}</span>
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

  function attrGroupHtml(card, synergyBonus) {
    const ea = CARD().effectiveAttrs(card, synergyBonus);
    const add = CARD().enhOf(card) + (Number(synergyBonus) || 0);
    return CARD().ATTR_GROUPS.map(g => `<div class="attr-group">
      <h4>${g.icon} ${esc(g.name)}${add ? ` <small class="attr-add">강화 +${CARD().enhOf(card)}${synergyBonus ? ' · 시너지 +' + synergyBonus : ''}</small>` : ''}</h4>
      <div class="attr-list">${g.attrs.map(([k, n]) => {
        const v = Math.round(ea[k] || 0);
        return `<div class="attr-row2 ${add ? 'buffed' : ''}" data-attr="${k}"><span class="an">${esc(n)}</span><div class="ab2"><i style="width:${APP.clamp(v, 0, 100)}%"></i></div><b class="av">${v}</b></div>`;
      }).join('')}</div>
    </div>`).join('');
  }

  // ── v3.4.0: 카드 강화 UI 상태 (모달 안에서만 유지) ──
  let enhUI = { uid: null, mat: null, confirm: false, last: null, busy: false };

  function cardCalc(st, card) {
    const enh = CARD().enhOf(card);
    const slot = CARD().slotOfCard(st, card.uid);
    const t = CARD().cardTeam(card);
    const row = CARD().calcTeamSynergy(st).find(r => r.team === t);
    const synB = slot && row ? row.bonus : 0;
    const baseOvr = (typeof card.ovr === 'number' && isFinite(card.ovr)) ? Math.round(card.ovr) : CARD().ovrOf(card.attrs || {});
    return { enh, slot, synB, baseOvr, effOvr: CARD().effectiveOvr(card, synB) };
  }
  function formulaHtml(c) {
    return `기본 OVR <b>${c.baseOvr}</b> + 강화 <b>+${c.enh}</b> + 시너지 <b>+${c.synB}</b> = 최종 OVR <b class="eff-ovr">${c.effOvr}</b>${!c.slot ? ' <small>(벤치 — 시너지 미적용)</small>' : ''}`;
  }

  // ── v4.0.0: 카드 강화 UI — 코인 + 같은 포지션 재료 카드(선발 제외) · 재료 OVR 기준/보너스 · 중복 +25% · 확인 체크 ──
  function enhBoxHtml(st, card, synB) {
    const enh = CARD().enhOf(card), step = CARD().enhStep(card), won = CARD().wonOf(st);
    const last = (enhUI.last && enhUI.last.uid === card.uid) ? enhUI.last : null;
    const resHtml = last ? `<div class="enh-result ${last.success ? 'ok' : 'fail'}">${last.success ? '🎉 강화 성공! +' + last.before + ' → +' + last.after + ' (모든 세부 능력치·OVR +' + last.after + ')' : '💥 강화 실패 — 카드는 그대로 유지됩니다 (강화 수치 하락 없음)'} · 재료 카드 ${esc(last.materialName || '')}(OVR ${last.matOvr}) 소모 · -${fmt(last.cost)}원${last.chance !== undefined ? ' · 성공률 ' + last.chance + '%' : ''}</div>` : '';
    const head = `<div class="enh-head"><b>⚡ 카드 강화</b><span class="enh-lv">현재 <em>+${enh}</em>${step ? ' → 다음 <em>+' + step.level + '</em>' : ''}</span><span class="enh-safe">🛡️ 안전 강화 · 실패해도 카드 유지</span></div>`;
    if (!step) {
      const cls = last ? (last.success ? ' just-ok' : ' just-fail') : '';
      return `<div class="enh-box max${cls}">${head}${resHtml}<div class="enh-max">🔥 최대 강화 (+${CARD().ENH_MAX}) 달성 — 모든 세부 능력치와 OVR 에 +${CARD().ENH_MAX} 반영 중</div></div>`;
    }
    const cands = CARD().materialCandidates ? CARD().materialCandidates(st, card) : [];
    let mat = enhUI.mat ? cands.find(c => c.uid === enhUI.mat) : null;
    if (enhUI.mat && !mat) { enhUI.mat = null; enhUI.confirm = false; }
    const pv = mat ? CARD().enhPreview(card, mat) : null;
    const chance = pv ? pv.chance : 0;
    const canAfford = won >= step.cost;
    const needConfirm = !!mat && !enhUI.confirm;
    const reqLine = `같은 포지션 <b>${esc(card.pos)}</b> 카드 1장 · <b>기준 OVR ${step.reqOvr} 이상</b> · 선발 라인업 제외`;
    const matRows = cands.map(c => {
      const ov = CARD().effectiveOvr(c, 0);
      const tier = CARD().tierOf(ov);
      const on = enhUI.mat === c.uid;
      const cpv = CARD().enhPreview(card, c);
      const ovTag = cpv.diff >= 0 ? `<em class="er-ovr up">기준 +${cpv.diff} · +${cpv.ovrBonus}%p</em>` : `<em class="er-ovr down">기준 ${cpv.diff} · ${cpv.ovrBonus}%p</em>`;
      return `<button type="button" class="enh-mat-row ${on ? 'on' : ''} ${cpv.below ? 'below' : ''}" data-enhmat="${esc(c.uid)}" style="--rc:${tier.color}">
        <span class="edr-face">${cardFace(c, D.TEAM_BY_ABBR[st.team], 'fill')}</span>
        <span class="edr-ovr">${ov}</span>
        <span class="edr-nm">${esc(c.name)} <small>${esc(c.pos)} · ${esc(CARD().seasonName(c))}${CARD().enhOf(c) ? ' · +' + CARD().enhOf(c) : ''}${cpv.isDup ? ' · <b class="er-dup">같은 선수 중복 +' + CARD().ENH_DUP_BONUS + '%p</b>' : ''}</small> ${ovTag}</span>
        <span class="edr-slot">벤치</span>
        <span class="edr-on">${on ? '✓ 재료' : '선택'}</span>
      </button>`;
    }).join('');
    const matHtml = cands.length
      ? `<div class="enh-mat-head"><b>🧩 재료 카드 선택</b><small>같은 포지션(${esc(card.pos)}) · 선발 제외 · 자기 자신 제외 · 재료는 성공·실패와 관계없이 소모됩니다</small></div>
         <div class="enh-mat-list">${matRows}</div>`
      : `<div class="enh-mat-none">🧩 <b>같은 포지션(${esc(card.pos)})의 벤치 카드가 없습니다</b> — 선발 라인업에 없는 같은 포지션 카드 1장이 재료로 필요합니다. 상점·우편함에서 카드를 모아 보세요!</div>`;
    const confirmHtml = mat ? `<label class="enh-confirm ${enhUI.confirm ? 'on' : ''}"><input type="checkbox" id="enhMatConfirm" ${enhUI.confirm ? 'checked' : ''}> <span>재료 카드 <b>${esc(mat.name)}</b>(OVR ${CARD().effectiveOvr(mat, 0)} · ${esc(mat.pos)})가 <b>성공·실패와 관계없이 소모</b>되고, 코인 <b>${fmt(step.cost)}원</b>이 차감됨을 확인합니다</span></label>` : '';
    const sum = mat && pv
      ? `<div class="enh-sum"><span>합산 성공률</span><b class="enh-chance ${pv.chance >= 100 ? 'max' : ''}">${chance}%</b><small>기본 ${pv.baseRate}% · 재료 OVR ${pv.matOvr} vs 기준 ${pv.reqOvr} → ${pv.ovrBonus >= 0 ? '+' : ''}${pv.ovrBonus}%p${pv.isDup ? ' · 같은 선수 중복 +' + pv.dupBonus + '%p' : ''}${pv.below ? ' · ⚠ 기준 미만 재료라 확률이 낮아집니다' : ''} · 실패해도 대상 카드는 파괴·하락 없이 유지</small></div>`
      : `<div class="enh-sum dim"><span>합산 성공률</span><b class="enh-chance">—</b><small>재료 카드를 고르면 성공률이 계산됩니다 · 기본 ${step.rate}%</small></div>`;
    const info = `<div class="enh-info"><span>상승치 <b>+${step.gain}</b> <small>(현재 +${enh} → +${step.level} · 모든 능력치·OVR)</small></span><span>비용 <b>${fmt(step.cost)}원</b></span><span>기본 성공률 <b>${step.rate}%</b></span><span>보유 <b>${fmt(won)}원</b></span></div>
      <div class="enh-req">📌 필요 조건 — ${reqLine}</div>`;
    const btnTxt = !canAfford ? ('원 부족 · 필요 ' + fmt(step.cost) + '원') : (!mat ? '재료 카드를 선택하세요' : (needConfirm ? '재료 소모 확인 후 강화 가능' : '⚡ 강화하기 · ' + fmt(step.cost) + '원'));
    const btn = `<button type="button" class="btn good blk enh-go" id="enhGo" ${(!canAfford || needConfirm || !mat) ? 'disabled' : ''}>${btnTxt}</button>`;
    const cls = last ? (last.success ? ' just-ok' : ' just-fail') : '';
    return `<div class="enh-box${cls}">${head}${resHtml}${info}${matHtml}${confirmHtml}${sum}${btn}</div>`;
  }

  // ── v4.0.0: 카드를 누르면 보이는 개인기 해금 안내 (성급별 사용 가능 기술) ──
  function dribbleInfoHtml(card) {
    const DD = global.NBA2K_DRIBBLE; if (!DD) return '';
    const n = CARD().cardStars(card);
    const rows = DD.SKILLS.map(s => {
      const ok = n >= s.minStars;
      return `<span class="dm-skill ${ok ? 'on' : 'lock'}" data-skill="${esc(s.key)}"><i>${s.icon}</i><b>${esc(s.name)}</b><small>${ok ? '사용 가능' : '🔒 ' + '★'.repeat(s.minStars) + (s.minStars >= 3 ? ' 카드' : ' 이상')}</small></span>`;
    }).join('');
    return `<div class="card drib-info" id="dribInfo">
      <div class="di-head"><b>🏀 개인기 해금 — ${CARD().starsHtml(card)} <small>${n}성 카드</small></b><span class="small muted">공격 가운데 <b>개인기</b> 버튼을 누른 채 8방향으로 드래그했다 떼면 발동 · 성급이 높을수록 많은 기술 사용 · ⚙ 로 방향별 배치 변경</span></div>
      <div class="di-grid">${rows}</div>
    </div>`;
  }

  function drawCardModal(uid) {
    const st = CARD().state(); const card = CARD().cardByUid(st, uid); if (!card) return;
    const team = D.TEAM_BY_ABBR[st.team]; const c = cardCalc(st, card);
    const tier = CARD().tierOf(c.effOvr);
    const ovrCheck = CARD().ovrOf(card.attrs);
    const s1Html = (global.NBA2K_PLAYER && global.NBA2K_PLAYER.seasonBlockHtml) ? global.NBA2K_PLAYER.seasonBlockHtml(card.name, card) : '';
    const body = `
      <div class="pcm c3" style="--rc:${tier.color}">
        <div class="pcm-head">
          <div class="pcm-portrait" style="--rc:${tier.color}">${cardFace(card, team, 'fill')}</div>
          <div class="pcm-ov">${c.effOvr}<span>OVR</span></div>
          <div style="min-width:0">
            <div class="pcm-nm">${esc(card.name)} ${CARD().starsHtml(card, 'pcm-stars')} ${c.enh ? `<span class="pcm-enh">+${c.enh}</span>` : ''} ${c.slot ? '<em class="mine">선발 ' + c.slot + '</em>' : ''}</div>
            <div class="pcm-meta">${card.pos} · #${esc(card.num)} · ${esc(card.archetype)} · ${esc(CARD().tierOf(c.baseOvr).name)} · ${CARD().cardStars(card)}성 카드<br>${esc(CARD().seasonName(card))} · ${esc(cardKindLabel(card))} · ${esc(team.city)} ${esc(team.name)} · 강화 +${c.enh}</div>
          </div>
        </div>
        <div class="c3-ovrnote">세부 능력치 ${CARD().ATTR_KEYS.length}개 평균을 반올림한 정수 = 기본 OVR ${ovrCheck} (100점 만점)<div class="c3-formula">${formulaHtml(c)}</div></div>
        ${enhBoxHtml(st, card, c.synB)}
        ${dribbleInfoHtml(card)}
        ${s1Html}
        <div class="c3-attrs">${attrGroupHtml(card, c.synB)}</div>
        <div class="c3-assign"><b>선발 라인업 배치</b><span class="small muted">${c.slot ? '현재 ' + c.slot + ' 슬롯' : '현재 벤치'} — 포지션을 누르면 배치됩니다</span></div>
      </div>`;
    const btns = POS_LIST.map(p => `<button class="btn sm ${c.slot === p ? 'good' : 'ghost'}" data-assign="${p}" type="button">${p}</button>`).join('');
    const footer = `<div class="c3-assign-btns">${btns}${c.slot ? '<button class="btn sm ghost" data-bench="1" type="button">벤치로</button>' : ''}</div><button class="btn ghost" data-close="1" type="button">닫기</button>`;
    APP.modal('🃏 ' + esc(card.name) + ' ' + CARD().starStr(card) + ' — OVR ' + c.effOvr, body, footer);
    $$('#modalRoot [data-assign]').forEach(b => b.addEventListener('click', () => {
      CARD().assignSlot(st, uid, b.dataset.assign); APP.closeModal(); SFX.good();
      APP.toastGlobal(card.name + ' → 선발 ' + b.dataset.assign + ' 배치'); renderMyTeam(); APP.updateMailBadge();
    }));
    const bn = $('#modalRoot [data-bench]'); if (bn) bn.addEventListener('click', () => { CARD().benchCard(st, uid); APP.closeModal(); SFX.ui(); APP.toastGlobal(card.name + ' 선수를 벤치로 내렸습니다'); renderMyTeam(); });
    bindEnh();
  }

  function bindEnh() {
    const st = CARD().state(); const card = enhUI.uid ? CARD().cardByUid(st, enhUI.uid) : null; if (!st || !card) return;
    const redraw = () => { const host = $('#modalRoot .enh-box'); if (!host) return; const c = cardCalc(st, card); const tmp = document.createElement('div'); tmp.innerHTML = enhBoxHtml(st, card, c.synB); const fresh = tmp.firstElementChild; if (enhUI.last && enhUI.last.uid === card.uid) fresh.classList.add(enhUI.last.success ? 'just-ok' : 'just-fail'); host.replaceWith(fresh); bindEnh(); };
    $$('#modalRoot [data-enhmat]').forEach(b => b.addEventListener('click', () => {
      SFX.ui(); const u = b.dataset.enhmat;
      enhUI.mat = (enhUI.mat === u) ? null : u; enhUI.confirm = false; redraw();
    }));
    const cb = $('#enhMatConfirm');
    if (cb) cb.addEventListener('change', () => {
      enhUI.confirm = !!cb.checked; SFX.ui();
      const label = cb.closest('.enh-confirm'); if (label) label.classList.toggle('on', enhUI.confirm);
      const go = $('#enhGo'); if (go) {
        const step = CARD().enhStep(card); const afford = step && CARD().wonOf(st) >= step.cost;
        const mat = enhUI.mat ? CARD().cardByUid(st, enhUI.mat) : null;
        go.disabled = !afford || !enhUI.confirm || !mat;
        go.textContent = !step ? '' : (!afford ? ('원 부족 · 필요 ' + fmt(step.cost) + '원') : (!mat ? '재료 카드를 선택하세요' : (!enhUI.confirm ? '재료 소모 확인 후 강화 가능' : '⚡ 강화하기 · ' + fmt(step.cost) + '원')));
      }
    });
    const go = $('#enhGo');
    if (go) go.addEventListener('click', () => {
      if (go.disabled || enhUI.busy) return;
      enhUI.busy = true;
      const beforeCalc = cardCalc(st, card);
      const oldEff = beforeCalc.effOvr;
      go.disabled = true; go.textContent = '⚡ 강화 중…';
      startEnhChargeFx();
      try { if (SFX.enhCharge) SFX.enhCharge(); } catch (e) { }
      const chargeMs = reducedMotion() ? 140 : 750;
      setTimeout(() => {
        enhUI.busy = false;
        const res = CARD().enhanceCard(card.uid, enhUI.mat || null);
        clearEnhChargeFx();
        if (!res.ok) {
          SFX.bad();
          APP.toastGlobal(res.err === 'no_won' ? ('원이 부족합니다 (필요 ' + fmt(res.cost) + '원 · 보유 ' + fmt(res.won) + '원)') : (res.err === 'max' ? '이미 최대 강화입니다' : (res.err === 'need_material' ? '같은 포지션 재료 카드를 선택해야 합니다' : (res.err === 'bad_position' ? '같은 포지션 카드만 재료로 쓸 수 있습니다' : (res.err === 'material_in_lineup' ? '선발 라인업에 있는 카드는 재료로 쓸 수 없습니다' : '강화할 수 없습니다')))));
          redraw(); return;
        }
        enhUI.last = res; enhUI.mat = null; enhUI.confirm = false;
        if (res.success) { SFX.good(); APP.toastGlobal('⚡ 강화 성공! ' + res.name + ' +' + res.before + ' → +' + res.after + ' · 재료 ' + res.materialName + ' 소모 · -' + fmt(res.cost) + '원 (성공률 ' + res.chance + '%)'); }
        else { SFX.bad(); APP.toastGlobal('💥 강화 실패 — ' + res.name + ' 카드는 그대로 유지됩니다 (재료 카드 ' + res.materialName + ' 소모) · -' + fmt(res.cost) + '원 (성공률 ' + res.chance + '%)'); }
        refreshCardModal(card.uid);
        renderMyTeam();
        const st2 = CARD().state(); const card2 = CARD().cardByUid(st2, card.uid);
        const newEff = card2 ? cardCalc(st2, card2).effOvr : oldEff;
        runEnhResultFx(res, oldEff, newEff);
      }, chargeMs);
    });
  }

  // ── v3.4.0: 강화 연출 — 충전(빛이 모이는 링) → 성공 등급별 버스트 / 실패 수축 링·안전 배지 ──
  function reducedMotion() { try { return !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; } }
  function enhFxLayer() {
    const root = $('#modalRoot'); if (!root) return null;
    let fx = root.querySelector('#enhFx'); if (fx) return fx;
    fx = document.createElement('div'); fx.id = 'enhFx'; fx.className = 'fx-layer'; fx.setAttribute('aria-hidden', 'true');
    root.appendChild(fx); return fx;
  }
  function startEnhChargeFx() {
    const fx = enhFxLayer(); if (!fx) return;
    fx.className = 'fx-layer charging';
    fx.innerHTML = '<div class="fx-charge"><i></i><i></i><i></i><b>⚡</b></div>';
    const pcm = $('#modalRoot .pcm.c3'); if (pcm) pcm.classList.add('enh-charging');
  }
  function clearEnhChargeFx() {
    const pcm = $('#modalRoot .pcm.c3'); if (pcm) pcm.classList.remove('enh-charging');
    const fx = $('#modalRoot #enhFx'); if (fx) { fx.className = 'fx-layer'; fx.innerHTML = ''; }
  }
  function countUpEl(el, from, to, ms) {
    if (!el || !el.firstChild || from === to || reducedMotion()) return;
    const start = performance.now();
    const tick = now => {
      const p = Math.min(1, (now - start) / ms); const e = 1 - Math.pow(1 - p, 3);
      if (el.firstChild) el.firstChild.nodeValue = String(Math.round(from + (to - from) * e));
      if (p < 1) requestAnimationFrame(tick); else if (el.firstChild) el.firstChild.nodeValue = String(to);
    };
    if (el.firstChild) el.firstChild.nodeValue = String(from);
    requestAnimationFrame(tick);
  }
  function runEnhResultFx(res, oldEff, newEff) {
    const fx = enhFxLayer(); if (!fx) return;
    const rm = reducedMotion();
    const tier = !res.success ? 0 : (res.after >= 5 ? 3 : (res.after >= 3 ? 2 : 1));
    const cls = !res.success ? 'fail' : ('t' + tier);
    const colors = !res.success ? ['#9fb2c8', '#e6a15c', '#7b8aa0'] : (tier === 1 ? ['#ffffff', '#bfe6ff', '#6fc3ff'] : tier === 2 ? ['#c79bff', '#5fe0a8', '#8fd8ff', '#ffe08a'] : ['#ffe08a', '#ffffff', '#c79bff', '#5fe0a8', '#8fd8ff']);
    let html = '';
    if (!res.success) {
      html += `<div class="fx-ring contract"></div><div class="fx-safe">🛡️ 카드 안전하게 유지 · 강화 수치 그대로 +${res.after}</div><div class="fx-sparks soft">${APP.revealSparksHtml(8, colors)}</div>`;
    } else {
      html += `<div class="fx-flash"></div><div class="fx-ring r1"></div>` + (tier >= 2 ? '<div class="fx-ring r2"></div>' : '') + (tier >= 3 ? '<div class="fx-ring r3"></div><div class="fx-rays"></div><div class="fx-rays slow"></div>' : (tier === 2 ? '<div class="fx-rays"></div>' : '')) + `<div class="fx-sparks">${APP.revealSparksHtml(tier === 3 ? 30 : (tier === 2 ? 20 : 12), colors)}</div>` + (tier >= 3 ? `<div class="fx-badge">+${res.after} MAX</div>` : '');
    }
    fx.className = 'fx-layer show fx-' + cls + (rm ? ' rm' : '');
    fx.innerHTML = html;
    const pcm = $('#modalRoot .pcm.c3'); const head = $('#modalRoot .pcm-head'); const modal = $('#modalRoot .modal');
    if (res.success) {
      try { if (SFX.enhSuccess) SFX.enhSuccess(tier); } catch (e) { }
      if (pcm) { pcm.classList.remove('fx-pop', 'fx-fail-shake'); void pcm.offsetWidth; pcm.classList.add('fx-pop'); }
      if (head) { head.classList.remove('fx-shine'); void head.offsetWidth; head.classList.add('fx-shine'); }
      if (tier >= 2 && modal) { modal.classList.remove('fx-shake'); void modal.offsetWidth; modal.classList.add('fx-shake'); }
      const ov = $('#modalRoot .pcm-ov'); if (ov) countUpEl(ov, oldEff, typeof newEff === 'number' ? newEff : oldEff, rm ? 0 : 520);
    } else {
      try { if (SFX.enhFail) SFX.enhFail(); } catch (e) { }
      if (pcm) { pcm.classList.remove('fx-pop', 'fx-fail-shake'); void pcm.offsetWidth; pcm.classList.add('fx-fail-shake'); }
    }
    const dur = rm ? 500 : (!res.success ? 1600 : (tier >= 3 ? 2900 : 1950));
    clearTimeout(runEnhResultFx._t);
    runEnhResultFx._t = setTimeout(() => {
      const f = $('#modalRoot #enhFx'); if (f) f.remove();
      ['fx-pop', 'fx-shake', 'fx-fail-shake'].forEach(c => { const el = $('#modalRoot .' + c); if (el) el.classList.remove(c); });
      const h = $('#modalRoot .fx-shine'); if (h) h.classList.remove('fx-shine');
    }, dur);
  }

  function refreshCardModal(uid) {
    const st = CARD().state(); const card = CARD().cardByUid(st, uid); if (!card) return;
    const team = D.TEAM_BY_ABBR[st.team]; const c = cardCalc(st, card); const tier = CARD().tierOf(c.effOvr);
    const root = $('#modalRoot'); if (!root) return;
    const h3 = root.querySelector('.modal header h3'); if (h3) h3.textContent = '🃏 ' + card.name + ' ' + CARD().starStr(card) + ' — OVR ' + c.effOvr;
    const pcm = root.querySelector('.pcm.c3'); if (pcm) pcm.style.setProperty('--rc', tier.color);
    const ov = root.querySelector('.pcm-ov'); if (ov) ov.innerHTML = c.effOvr + '<span>OVR</span>';
    const nm = root.querySelector('.pcm-nm'); if (nm) nm.innerHTML = `${esc(card.name)} ${CARD().starsHtml(card, 'pcm-stars')} ${c.enh ? `<span class="pcm-enh">+${c.enh}</span>` : ''} ${c.slot ? '<em class="mine">선발 ' + c.slot + '</em>' : ''}`;
    const meta = root.querySelector('.pcm-meta'); if (meta) meta.innerHTML = `${card.pos} · #${esc(card.num)} · ${esc(card.archetype)} · ${esc(CARD().tierOf(c.baseOvr).name)} · ${CARD().cardStars(card)}성 카드<br>${esc(CARD().seasonName(card))} · ${esc(cardKindLabel(card))} · ${esc(team.city)} ${esc(team.name)} · 강화 +${c.enh}`;
    const note = root.querySelector('.c3-ovrnote'); if (note) note.innerHTML = `세부 능력치 ${CARD().ATTR_KEYS.length}개 평균을 반올림한 정수 = 기본 OVR ${CARD().ovrOf(card.attrs)} (100점 만점)<div class="c3-formula">${formulaHtml(c)}</div>`;
    const attrs = root.querySelector('.c3-attrs'); if (attrs) attrs.innerHTML = attrGroupHtml(card, c.synB);
    const di = root.querySelector('#dribInfo'); if (di) di.outerHTML = dribbleInfoHtml(card);
    const host = root.querySelector('.enh-box');
    if (host) {
      const tmp = document.createElement('div'); tmp.innerHTML = enhBoxHtml(st, card, c.synB);
      const fresh = tmp.firstElementChild; if (enhUI.last && enhUI.last.uid === uid) fresh.classList.add(enhUI.last.success ? 'just-ok' : 'just-fail');
      host.replaceWith(fresh);
    }
    bindEnh();
  }

  function openCardModal(uid) {
    enhUI = { uid, mat: null, confirm: false, last: null, busy: false };
    drawCardModal(uid);
  }

  // ════════════════════════════ 우편함 ════════════════════════════
  // v3.4.0: 카드 등급별 개봉 연출 — rv-t0 일반 · rv-t1 레어 · rv-t2 엘리트 · rv-t3 슈퍼스타/올스타 (3D 플립 + 스태거)
  function revealCardHtml(card, team, extra, idx, peak) {
    const tier = CARD().tierOf(card.ovr);
    const rvT = APP.revealTierOf ? APP.revealTierOf(card) : 0;
    const tCol = (APP.REVEAL_TIER_COLOR || [])[rvT] || tier.color;
    return `<div class="reveal-mini rv-t${rvT} ${peak ? 'rm-peak' : ''}" data-rv-tier="${rvT}" style="--rc:${tier.color};--tc:${tCol};--i:${idx || 0}">
      <div class="rm-flash" aria-hidden="true"></div>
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
    const tOf = c => (APP.revealTierOf ? APP.revealTierOf(c) : 0);
    const maxT = cards.reduce((m, c) => Math.max(m, tOf(c)), 0);
    let peakIdx = -1; for (let i = 0; i < cards.length; i++) if (tOf(cards[i]) === maxT) { peakIdx = i; break; }
    const cols = maxT === 3 ? ['#ffe08a', '#ffffff', '#c79bff', '#5fe0a8', '#8fd8ff'] : maxT === 2 ? ['#c79bff', '#ffd76a', '#ffffff', '#8fd8ff'] : maxT === 1 ? ['#5fe0c2', '#8fd8ff', '#ffffff'] : ['#ffffff', '#bcd8ff', '#8fb8e8'];
    const sparks = APP.revealSparksHtml ? APP.revealSparksHtml(maxT === 3 ? 30 : maxT === 2 ? 20 : maxT === 1 ? 14 : 8, cols) : '';
    const fxLayers = (maxT >= 3 ? '<div class="rv-ring r1"></div><div class="rv-ring r2"></div><div class="rv-rays"></div><div class="rv-rays slow"></div>' : maxT === 2 ? '<div class="rv-ring r1"></div><div class="rv-rays"></div>' : maxT === 1 ? '<div class="rv-ring r1"></div><div class="rv-rays soft"></div>' : '') + `<div class="rv-sparks">${sparks}</div>`;
    const body = `<div class="reveal-wrap rv-multi m${maxT}" data-rv-tier="${maxT}"><div class="rv-multi-fx" aria-hidden="true">${fxLayers}</div><p class="small muted" style="margin:0 0 10px">${esc(subTitle || '')} · 총 ${cards.length}명이 나의 팀에 추가되었습니다. 선발 슬롯은 자동으로 채워집니다.</p>
      <div class="reveal-grid">${cards.map((c, i) => revealCardHtml(c, team, c.kind === 'rep' ? '대표카드' : '팩', i, maxT >= 2 && i === peakIdx)).join('')}</div>
      <div class="rv-skip">화면을 탭하면 바로 볼 수 있어요</div></div>`;
    APP.modal(title, body, '<button class="btn" data-close="1" type="button" id="revealOk">확인</button>', () => { APP.updateMailBadge(); if (S.view === 'mailbox') renderMailbox(); else if (S.view === 'myteam') renderMyTeam(); });
    const ok = $('#revealOk'); if (ok) ok.addEventListener('click', () => { APP.closeModal(); APP.updateMailBadge(); APP.setView(S.view); });
    const wrap = $('#modalRoot .reveal-wrap');
    if (wrap) {
      setTimeout(() => { try { if (SFX.packReveal) SFX.packReveal(maxT); } catch (e) { } }, 120);
      wrap.addEventListener('click', ev => { if (ev.target.closest('[data-close]')) return; wrap.classList.add('rv-fast'); try { if (SFX.packReveal) SFX.packReveal(maxT); } catch (e) { } });
    }
  }

  // ════════════════════════════ 가이드 ════════════════════════════
  const GTABS = [['intro', '입문 순서'], ['buttons', '버튼 대응표'], ['controls', '조작 요약'], ['pnr', '픽앤롤'], ['mistakes', '초보 실수'], ['changes', 'v4.1.0 변경점'], ['rules', 'NBA 룰'], ['proplay', 'ProPLAY'], ['facescan', '페이스 스캔'], ['codex', '30팀 도감']];
  function guidePanelHtml(tab) {
    const G = D.GUIDE;
    if (tab === 'intro') return `<h2>${esc(G.intro.title)}</h2>${G.intro.steps.map(s => `<div class="gstep"><div class="n">${s[0]}</div><div><b>${esc(s[1])}</b><span>${esc(s[2])}</span></div></div>`).join('')}</div>`;
    if (tab === 'buttons') return `<h2>${esc(G.buttons.title)}</h2><div class="table-wrap"><table class="gtable"><thead><tr>${G.buttons.cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${G.buttons.rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    if (tab === 'controls') return `<h2>${esc(G.controls.title)}</h2><h3 class="gh3">🏀 공격</h3><table class="gtable"><tbody>${G.controls.offense.map(r => `<tr><td style="width:130px">${esc(r[0])}</td><td>${esc(r[1])}</td></tr>`).join('')}
      <tr><td style="width:130px">🏀 개인기 (v4.0.0)</td><td><b>공격 가운데 개인기 버튼</b>을 누른 채 8방향으로 드래그 → 하이라이트된 기술에서 떼면 발동. 방향별 기술은 ⚙ 버튼/일시정지의 개인기 설정에서 자유롭게 배치(계정별 저장). <b>★</b> 크로스오버 · <b>★★</b> 스텝백·인앤아웃 · <b>★★★</b> 비하인드 백·턴어라운드·더블 클러치 해금 — 카드 성급이 낮으면 잠깁니다. 민첩성·밸런스·속력·가속력이 높을수록 더 빠르고 멀리, 수비수를 더 잘 제칩니다. (키보드 C/V/B/Z도 그대로 동작)</td></tr>
      </tbody></table>
      <h3 class="gh3">🛡️ 수비</h3><table class="gtable"><tbody>${G.controls.defense.map(r => `<tr><td style="width:130px">${esc(r[0])}</td><td>${esc(r[1])}</td></tr>`).join('')}</tbody></table>
      <h3 class="gh3">📱 모바일</h3><table class="gtable"><tbody>
        <tr><td style="width:130px">공격 가운데 버튼</td><td><b>개인기</b> — 누른 채 8방향 드래그 후 떼면 발동 · 옆의 ⚙ 로 8방향 기술 배치 변경</td></tr>
        <tr><td>수비 가운데 버튼</td><td>누르면 공 핸들러 매치업 수비수 밀착 · 누른 채 왼쪽(스틸) / 왼쪽 위(더블팀) / 위(블록) 스와이프</td></tr>
        <tr><td>슛 버튼 (위)</td><td>그냥 누르면 <b>점프슛</b>(거리에 따라 미드/3점) · 누른 채 <b>위로 드래그=플로터 · 오른쪽=덩크 · 왼쪽=훅슛 · 아래=레이업</b> — 드래그 중 버튼 주위 5방향 배지가 선택된 슛을 하이라이트</td></tr>
        <tr><td>왼쪽 / 왼쪽 위</td><td>공격: 패스(조이스틱 방향) · 픽 · 수비: 스틸 · 더블팀 · 블록</td></tr>
        <tr><td>좌하단 조이스틱</td><td>화면 기준 이동 — 조금 밀면 걷기, 많이 밀면 달리기(스태미너 소모)</td></tr>
      </tbody></table>`;
    if (tab === 'pnr') return `<h2>${esc(G.pnr.title)}</h2>${G.pnr.steps.map(s => `<div class="gstep"><div class="n">${s[0][0]}</div><div><b>${esc(s[0])}</b><span>${esc(s[1])}</span></div></div>`).join('')}`;
    if (tab === 'mistakes') return `<h2>${esc(G.mistakes.title)}</h2><ul class="glist">${G.mistakes.items.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
    if (tab === 'changes') return `<h2>v4.1.0 변경점</h2><ul class="glist">
      <li>🎵 <b>배경음 1(bgm1) · 3곡 순환</b> — 배경음 1의 3조각을 순서대로 이어 붙인 bgm1.mp3(약 158초)가 추가되어 메뉴 BGM이 <b>bgm1 → bgm2 → bgm3</b> 순서로, 각 곡 종료 후 10초 정적 대기 후 순환합니다. 리그 플레이오프 대기 화면은 playoffs.mp3 단독 반복 그대로입니다</li>
      <li>🏀 <b>경기 중 2쿼터 후반 / 클러치 공수 음악</b> — 경기 중 평소에는 배경음이 완전히 정지합니다. 2쿼터 후반(2분 쿼터 기준 45초 이하) 또는 클러치(4쿼터 이후 60초 이하 · 점수차 8점 이내 90초 이하 · 연장 포함)에 내 팀 공격이면 offense, 수비면 defense1 ↔ defense2를 교대 재생하고 공수 전환·상황 종료 시 0.8~1.2초 페이드아웃으로 자연스럽게 전환합니다</li>
      <li>🛡️ <b>진짜 더블팀</b> — 수비에서 더블 버튼(홀드 또는 스와이프)을 누르면 볼 핸들러의 1차 매치업 수비수 + 가장 가까운 헬프 수비수 1명이 양옆에서 실제로 트랩합니다. 버튼을 떼거나 패스·공수 전환이 되면 헬프 수비수가 자기 매치업으로 즉시 복귀하며, 트랩에 갇힌 핸들러는 느려지고 슛이 떨어지는 대신 비워진 매치업이 열립니다. 트랩 배지·링으로 표시됩니다</li>
      <li>🏀 <b>진짜 픽앤롤 / 픽앤팝</b> — 공격에서 픽 버튼을 누르면 빅맨(C/PF)이 스크린 위치로 달려가 실제 몸 스크린을 서고(수비수 충돌 시 걸림), 3점 70 이상이면 3점 라인 외곽으로 <b>팝</b>, 아니면 골밑으로 <b>롤</b>로 자동 분기합니다. "스크린! → 롤!/팝!" 배지가 표시되고 그때 패스하면 롤/팝 선수에게 우선 연결됩니다</li>
      <li>🐛 버전 v4.1.0 · 캐시 버스트 ?v=410 (build 20270103b)</li>
    </ul>
    <h2 style="margin-top:14px">v4.0.0 변경점</h2><ul class="glist">
      <li>⭐ <b>카드 성급(1~3성)</b> — 시즌 카드는 OVR 55 미만 ★(1성)·55 이상 ★★(2성), 올스타 카드와 타이틀홀더 카드는 ★★★(3성). 카드(.playercard·.sr-card)·상세 모달·개인기 안내에 별로 표시되며 원본 능력치 데이터는 그대로입니다</li>
      <li>🏀 <b>공격 가운데 버튼 = 개인기 (8방향 드래그 휠)</b> — 버튼을 누른 채 8방향으로 드래그해 하이라이트된 기술에서 떼면 발동. 12시부터 시계방향 기본 배치: 크로스오버 · 스텝백 · 인앤아웃 · 비하인드 백 · 턴어라운드 · 더블 클러치. ⚙ 개인기 설정에서 8방향 슬롯을 자유롭게 바꿔 계정별로 저장합니다</li>
      <li>🔓 <b>성급별 해금</b> — ★ 크로스오버 / ★★ 이상 스텝백·인앤아웃 / ★★★ 비하인드 백·턴어라운드·더블 클러치. 현재 볼 핸들러 카드의 성급보다 높은 기술은 휠에 🔒 로 표시되고 발동되지 않습니다</li>
      <li>💨 <b>개인기 물리 엔진</b> — 민첩성·밸런스·속력·가속력(강화+시너지 반영값)이 직접 영향을 줍니다. 낮으면 둔하고 느리게(짧은 이동·긴 동작·긴 쿨다운), 높으면 빠르고 민첩하게 수비수를 슥 지나가고 앵클 브레이커(수비수 제침) 확률도 올라갑니다. 3D에서도 기술별 동작이 다르게 표현됩니다</li>
      <li>🏀 <b>슛 버튼 4방향 드래그</b> — 드래그 없이 누르면 점프슛(거리에 따라 미드/3점), 위로 드래그하면 플로터 · 오른쪽 덩크 · 왼쪽 훅슛 · 아래 레이업. 버튼 주위 5방향 배지에서 선택한 슛이 하이라이트되고 떼는 순간 발동합니다. 슛 미터 안정 존·성공률이 슛별 실제 능력치(floater·dunk·close/layup·mid/three)를 사용하고 3D 동작도 구분됩니다</li>
      <li>🏷️ <b>선수 이름 표시 개선</b> — 경기 중 모든 선수 이름이 바닥에 붙지 않고 머리 위로 충분히 띄운 반투명 다크 배지 + 팀 컬러 테두리로 표시됩니다(조작 선수는 골드 강조)</li>
      <li>🛡️ <b>수비 밸런스</b> — 블록 판정 범위(리치·타이밍 보너스)를 상향해 타이밍이 맞으면 블록이 잘 먹히고, 스틸은 깔끔한 범위(2.3ft 이내)에서 성공률↑·파울 위험↓, 먼 리치는 파울 위험↑로 조정했습니다</li>
      <li>⚡ <b>강화 시스템 개편</b> — 코인(원)과 함께 <b>같은 포지션·선발 제외 재료 카드 1장</b>이 필요합니다. 단계별 필요 코인·기준 OVR을 표시하고, 재료 OVR이 기준 이상이면 초과 1당 +1%p(최대 +20%p), 미만이면 1당 -4%p, 같은 선수 중복이면 추가 +25%p. 안전 강화 유지 — 확인 체크 후 재료 카드·코인이 차감됩니다</li>
      <li>🏠 <b>홈 화면 & 네비게이션 개편</b> — 홈에 나의 팀 · 경기(리그모드/친구와 매치/콘테스트) · 업적 · 상점 4개의 큰 카드. 상단바에 우편함 버튼 고정(미수령 배지) + 음소거/BGM 토글 + 🔄 업데이트</li>
      <li>📅 <b>7일 출석 체크 & 이벤트 탭</b> — 한국 시간 날짜 기준 하루 1회 출석(1~6일차 코인, 7일차 올스타 카드팩 ★★★ 1장), 중복 수령 방지·계정별 영구 저장. 이벤트 탭에서 진행 중 이벤트 보상을 원클릭으로 받고 미수령 배지를 표시합니다</li>
      <li>🎵 <b>배경음악(BGM)</b> — 기본 BGM(bgm2 → bgm3)을 각 곡 종료 후 10초 정적 대기 뒤 순환하고, 리그 플레이오프 대기 화면에서는 playoffs.mp3를 10초 대기 반복으로 재생합니다. bgm1은 파일 추가 시 목록에 바로 넣을 수 있으며, 첫 터치 시 안전 재생·상단 음소거와 연동됩니다</li>
      <li>🐛 버전 v4.0.0 · 캐시 버스트 ?v=400 (build 20270103a)</li>
    </ul>
    <h2 style="margin-top:14px">v3.4.1 변경점</h2><ul class="glist">
      <li>⭐ <b>올스타 카드팩 500원 오픈</b> — 상점에 올스타 카드팩(500원)이 추가되었습니다. 2020~2026 올스타전에 출전한 올스타 68명(OVR 65~80) 중 무작위 선수 1명이 나오며, 올스타 배경(allstar.webp) · "올스타" 라벨 · 페이스 온(68명 누락 0) · 상세 화면의 올스타전 기록(출전 연도·MVP·최고의 해·합계 기록·장점·약점)이 그대로 적용됩니다</li>
      <li>🎬 <b>최고 등급 시네마틱 개봉</b> — 올스타 카드는 모두 최고 등급(슈퍼스타/올스타)으로 열려 카드 뒷면 떨림 → 3D Y축 플립 → 이중 충격파 · 다중 빛줄기 · 풀 파티클 · 지속 광택 림과 등급별 화음이 터집니다</li>
      <li>🔗 <b>기존 시스템 그대로 호환</b> — 올스타 카드도 나의 팀 자동 배치 · 카드 강화(+0~+5) · 같은 팀 시너지 · 리그 · 3D 직접플레이 · 친구 매치 · 클라우드 백업에 그대로 쓰입니다. 기존 계정·카드·세이브는 변경 없이 유지됩니다</li>
      <li>🃏 <b>상점 구성</b> — 일반 시즌 1 그룹(일반 시즌 카드팩 100원 · 팀 선택 일반 시즌 카드팩 200원) 아래에 올스타 그룹(올스타 카드팩 500원)이 추가되었습니다. 타이틀홀더 카드팩은 아직 열지 않았습니다</li>
      <li>🐛 버전 v3.4.1 · 캐시 버스트 ?v=341 (build 20270102m)</li>
    </ul>
    <h2 style="margin-top:14px">v3.4.0 변경점</h2><ul class="glist">
      <li>⚡ <b>카드 강화 (+0 → +5)</b> — 카드를 누르면 나오는 상세 화면에 강화 섹션을 추가했습니다. +1은 능력치 +1 · 100원 · 성공률 100%, +2는 +2 · 200원 · 80%, +3은 +3 · 350원 · 60%, +4는 +4 · 550원 · 45%, +5는 +5 · 800원 · 30%이며, <b>+N이 되면 모든 세부 능력치 20개와 OVR에 +N</b>이 실제로 더해집니다 (원본 능력치 데이터는 그대로). <b>안전 강화</b>라서 실패해도 대상 카드는 파괴되거나 강화 수치가 떨어지지 않고 그대로 유지됩니다</li>
      <li>🧩 <b>중복 카드 재료</b> — 같은 선수의 보유 중인 다른 중복 카드(선발에 안 들어간 카드 우선, 자기 자신 제외)를 재료로 고르면 <b>성공률 +25%</b>(최대 100%). 재료 카드는 성공·실패와 관계없이 소모되므로 확인 체크 후 강화할 수 있습니다. 코인만으로도 강화할 수 있습니다</li>
      <li>🔗 <b>같은 팀 시너지</b> — 선발 라인업 5명 중 같은 팀 선수가 2명 +1 · 3명 +2 · 4명 +3 · 5명 전원 +5. 그 팀 소속 선발 선수 전원의 세부 능력치와 OVR에 추가됩니다. 나의 팀 상단의 시너지 바(팀 로고 · N명 · +B · 다음 단계 안내), 발동 중인 선발 카드의 ▲+B 표시, 카드 상세의 “기본 OVR + 강화 +N + 시너지 +B = 최종 OVR” 계산식으로 한눈에 보입니다</li>
      <li>🏀 <b>실제 경기 반영</b> — 강화 + 시너지가 합산된 능력치·OVR이 리그 시뮬레이션 · 3D 직접플레이 · 친구 매치 스냅샷에 모두 반영됩니다. 카드 우상단에는 +N 배지가 표시됩니다</li>
      <li>✨ <b>강화 시네마틱 이펙트</b> — 강화하기를 누르면 약 0.75초 충전(빛의 링이 모이며 카드가 살짝 들림) → 성공 시 충격파 링 · 카드 pop & 대각선 광택 스위프 · 방사형 스파크 · OVR 카운트업. +1~2 블루/화이트, +3~4 퍼플/에메랄드 버스트 + 미세 진동, +5 MAX는 삼중 충격파 + 회전 빛줄기 + 풀 파티클 + “+5 MAX” 배지 슬램. 실패는 차분한 수축 링 + 미세 흔들림 + “카드 안전하게 유지” 배지</li>
      <li>🎴 <b>카드 뽑기 시네마틱</b> — 상점·우편함 팩 모두 카드 뒷면 떨림 → 3D Y축 플립 → 등급별 버스트(일반 화이트/블루 · 레어 55~64 에메랄드/시안 · 엘리트 65~74 퍼플/골드 선버스트 · 슈퍼스타/올스타 75+ 또는 allstar 이중 충격파+다중 빛줄기+지속 광택 림). 멀티 개봉은 최고 등급 카드 피크 연출 + 탭 스킵</li>
      <li>🔊 <b>부드러운 사운드</b> — 강화 충전/성공/실패, 카드 플립/개봉 등급별 화음을 따뜻한 lowpass(고음 배음 없음)로 추가 — 음소거 설정 연동 · GPU 가속(transform·opacity)만 사용 · prefers-reduced-motion 존중</li>
      <li>🐛 기존 카드(enh 없는 저장 데이터)는 enh 0으로 안전 유지 · 클라우드 백업/복구에도 강화 수치 보존 · 버전 v3.4.0 · 캐시 버스트 ?v=340 (build 20270102l)</li>
    </ul>
    <h2 style="margin-top:14px">v3.3.0 변경점</h2><ul class="glist">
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
