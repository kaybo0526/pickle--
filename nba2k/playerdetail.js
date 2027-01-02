/* NBA 2K27 Web v3.4.0 — playerdetail.js
 * 타 팀 선수 열람: 전체 순위→팀별 로스터 / 개인 순위 / 기록지 박스스코어 / 결과 모달 등 어디서든
 * 선수를 클릭하면 세부 능력치 20개(자유투 포함) + 3D 페이스 온(얼굴·전신 3D 뷰어) 모달을 연다.
 */
(function (global) {
  'use strict';
  const APP = global.NBA2K_APP; if (!APP) return;
  const D = APP.D, SFX = APP.SFX;
  const { $, $$, esc } = APP;
  const CARD = () => global.NBA2K_CARD;

  // 팀·이름으로 그 선수의 카드(세부 능력치) 찾기 — 내 팀 카드 → AI 리그 로스터 카드 → 정식 로스터로 생성
  function cardFor(teamAbbr, name, pos) {
    const st = CARD().state();
    if (st && teamAbbr && st.team === teamAbbr) {
      const mine = st.cards.filter(c => c.name === name).sort((a, b) => b.ovr - a.ovr)[0];
      if (mine) return { card: mine, teamAbbr };
    }
    if (teamAbbr && D.TEAM_BY_ABBR[teamAbbr]) {
      const ai = CARD().aiRoster(teamAbbr).find(c => c.name === name);
      if (ai) return { card: ai, teamAbbr };
    }
    const canon = (D.PLAYER_BY_NAME && D.PLAYER_BY_NAME[name]) || null;
    if (canon) {
      const ab = teamAbbr || canon.team;
      const tgt = D.shopPackCard ? D.shopPackCard(canon, 'detail') : CARD().aiTargetOvr(ab, canon.ovr);
      const card = CARD().makeCard({ name: canon.name, pos: pos || canon.pos, num: canon.number, targetOvr: tgt, seed: CARD().hashStr(ab + '|detail|' + canon.name), kind: 'ai', teamAbbr: ab, uid: 'detail_' + ab + '_' + canon.id });
      return { card, teamAbbr: ab };
    }
    return null;
  }

  function attrHtml(card, synergyBonus) {
    const ea = CARD().effectiveAttrs(card, synergyBonus);
    return CARD().ATTR_GROUPS.map(g => `<div class="attr-group"><h4>${g.icon} ${esc(g.name)}</h4><div class="attr-list">${g.attrs.map(([k, n]) => {
      const v = Math.round(ea[k] || 0);
      const buffed = (CARD().enhOf(card) + (Number(synergyBonus) || 0)) > 0;
      return `<div class="attr-row2 ${buffed ? 'buffed' : ''}" data-attr="${k}"><span class="an">${esc(n)}</span><div class="ab2"><i style="width:${APP.clamp(v, 0, 100)}%"></i></div><b class="av">${v}</b></div>`;
    }).join('')}</div></div>`).join('');
  }

  let viewer = null;
  function disposeViewer() {
    if (viewer) { try { viewer.dispose(); } catch (e) { } viewer = null; }
  }

  // ── v3.2.0: 2026-27 시즌 카드 상세 정보 — NBA2K_SEASON1.find(이름)의 키·몸무게·나이·시즌 기록·장점·약점 ──
  function seasonProfile(name) {
    const S1 = global.NBA2K_SEASON1;
    if (!S1 || typeof S1.find !== 'function' || !name) return null;
    return S1.find(name) || null;
  }
  // ── v3.3.0: 올스타 카드(season: 'allstar') — NBA2K_ALLSTAR.infoHtml(이름) : 출전 연도·MVP·최고의 해·7년 합계 기록·장점·약점 ──
  function allstarProfile(name) {
    const AS = global.NBA2K_ALLSTAR;
    if (!AS || typeof AS.find !== 'function' || !name) return null;
    return AS.find(name) || null;
  }
  function allstarBlockHtml(name) {
    const AS = global.NBA2K_ALLSTAR; if (!AS || typeof AS.infoHtml !== 'function' || !allstarProfile(name)) return '';
    return AS.infoHtml(name);
  }
  // v3.3.0: card.season === 'allstar' 이면 올스타전 기록을 먼저 보여 주고, 시즌1 데이터가 있으면 2026-27 시즌 정보도 이어서 보여 준다
  function seasonBlockHtml(name, card) {
    if (card && card.season === 'allstar' && allstarProfile(name)) return allstarBlockHtml(name) + season1BlockHtml(name);
    return season1BlockHtml(name);
  }
  function season1BlockHtml(name) {
    const p = seasonProfile(name); if (!p) return '';
    const st = p.stats || {};
    const has = v => v !== undefined && v !== null && isFinite(Number(v));
    const av = k => has(st[k]) ? Number(st[k]).toFixed(1) : null;
    const pc = k => has(st[k]) ? Number(st[k]).toFixed(1) + '%' : null;
    const cell = (label, val) => val ? `<div class="s1-st"><span>${label}</span><b>${esc(val)}</b></div>` : '';
    const chips = arr => (arr || []).map(x => `<span class="s1-chip">${esc(x)}</span>`).join('');
    const bio = [];
    if (has(p.h)) bio.push(`<div><span>키</span><b>${esc(p.h)}cm</b></div>`);
    if (has(p.w)) bio.push(`<div><span>몸무게</span><b>${esc(p.w)}kg</b></div>`);
    if (has(p.age)) bio.push(`<div><span>나이</span><b>${esc(p.age)}세</b></div>`);
    const stats = [
      cell('경기', has(st.gp) ? String(st.gp) : null),
      cell('출전시간', has(st.mpg) ? Number(st.mpg).toFixed(1) + '분' : null),
      cell('득점', av('ppg')), cell('리바운드', av('rpg')), cell('어시스트', av('apg')),
      cell('스틸', av('spg')), cell('블록', av('bpg')), cell('턴오버', av('tov')),
      cell('야투%', pc('fg')), cell('3점%', pc('tp')), cell('자유투%', pc('ft'))
    ].join('');
    const good = (p.good && p.good.length) ? `<div class="s1-good"><b>👍 장점</b><div class="s1-chips">${chips(p.good)}</div></div>` : '';
    const weak = (p.weak && p.weak.length) ? `<div class="s1-weak"><b>👎 약점</b><div class="s1-chips">${chips(p.weak)}</div></div>` : '';
    const S1 = global.NBA2K_SEASON1 || {};
    const basis = [p.basis || '', S1.asOf ? S1.asOf + ' 기준' : '', p.team || ''].filter(Boolean).join(' · ');
    return `<div class="s1-info">
      <div class="s1-head"><b>📊 ${esc(p.en || p.name)} · 2026-27 시즌 정보</b><span>${esc(basis)}</span></div>
      ${bio.length ? `<div class="s1-bio">${bio.join('')}</div>` : ''}
      ${stats ? `<div class="s1-stats">${stats}</div>` : ''}
      ${(good || weak) ? `<div class="s1-split">${good}${weak}</div>` : ''}
    </div>`;
  }

  function open(teamAbbr, name, pos, backFn) {
    const found = cardFor(teamAbbr, name, pos);
    if (!found) { APP.toastGlobal('선수 정보를 찾을 수 없습니다'); return; }
    const card = found.card; const ab = found.teamAbbr || teamAbbr;
    const team = D.TEAM_BY_ABBR[ab] || D.TEAMS[0];
    const canon = (D.PLAYER_BY_NAME && D.PLAYER_BY_NAME[card.name]) || null;
    const prof = D.profileFor(card.name) || null;
    const st0 = CARD().state();
    const isMine = !!(st0 && st0.team === ab);
    // v3.4.0: 나의 팀 카드면 강화 + 시너지(선발일 때)를 합산해 보여 준다 (원본 카드 데이터는 그대로)
    let synB = 0;
    if (isMine && st0 && st0.lineup && card.uid && CARD().slotOfCard(st0, card.uid)) {
      const row = CARD().calcTeamSynergy(st0).find(r => r.team === CARD().cardTeam(card));
      if (row) synB = row.bonus;
    }
    const effOvr = CARD().effectiveOvr(card, synB);
    const enh = CARD().enhOf(card);
    const tier = CARD().tierOf(effOvr);
    const ovrCheck = CARD().ovrOf(card.attrs);
    const num = card.num !== undefined ? card.num : (canon ? canon.number : '');

    const body = `
      <div class="pd-wrap" style="--c1:${team.c1};--c2:${team.c2};--rc:${tier.color}">
        <div class="pd-stage">
          <canvas id="pdCanvas" aria-label="3D 선수 뷰어"></canvas>
          <div class="pd-nogl hidden" id="pdNoGl">이 환경에서는 3D 뷰어를 표시할 수 없습니다</div>
          <div class="pd-viewbtns">
            <button type="button" class="btn sm" data-pdview="face">얼굴</button>
            <button type="button" class="btn sm ghost" data-pdview="body">전신</button>
          </div>
          <span class="pd-hint">드래그해서 돌려보기</span>
        </div>
        <div class="pd-info">
          <div class="pd-head">
            <div class="pd-tm">${CARD().logoHtml(team.abbr, 34)}<div><b>${esc(team.city)} ${esc(team.name)}</b><span>${esc(team.abbr)} · ${team.conf === 'E' ? '동부' : '서부'}${isMine ? ' · 나의 팀' : ''}</span></div></div>
            <div class="pd-nm">${esc(card.name)} ${enh ? `<span class="pcm-enh">+${enh}</span>` : ''} <span class="pd-pos">${esc(card.pos)} · #${esc(num)}</span></div>
            <div class="pd-ovr"><b>${effOvr}</b><span>OVR</span><em>${esc(card.archetype || '')} · ${esc(tier.name)}${isMine && (enh || synB) ? ' · 기본 ' + ovrCheck + ' + 강화 ' + enh + ' + 시너지 ' + synB : ''}</em></div>
          </div>
          <div class="c3-ovrnote">세부 능력치 ${CARD().ATTR_KEYS.length}개 평균 반올림 = <b>OVR ${ovrCheck}</b> (100점 만점 · 자유투 포함)</div>
          ${prof && prof.style ? `<div class="pd-style">${esc(prof.style)}${prof.h ? ' · ' + prof.h + 'cm / ' + prof.w + 'kg' : ''}</div>` : ''}
          ${seasonBlockHtml(card.name, card)}
          <div class="c3-attrs pd-attrs">${attrHtml(card, isMine ? synB : 0)}</div>
        </div>
      </div>`;

    APP.modal('🧍 ' + esc(card.name) + ' — OVR ' + effOvr + ' · 3D 페이스 온', body, '<button class="btn ghost" data-close="1" type="button">닫기</button>', () => { disposeViewer(); if (typeof backFn === 'function') backFn(); });
    const root = $('#modalRoot');
    // 3D 뷰어
    const cv = $('#pdCanvas');
    disposeViewer();
    try {
      const R3 = global.NBA2K_R3D;
      if (cv && R3 && R3.hasWebGL && R3.hasWebGL() && R3.Lobby3D) {
        viewer = new R3.Lobby3D(cv);
        if (viewer && viewer.ok) {
          viewer.setPlayer({ name: card.name, number: num, pos: card.pos, prof: prof, attrs: { height: CARD().engineAttrs(card, isMine ? synB : 0).height || 6.7 }, look: null }, team);
          viewer.setView('face');
        } else { viewer = null; }
      }
    } catch (e) { console.warn('pd 3d', e); viewer = null; }
    const noGl = $('#pdNoGl'); if (noGl && !viewer) noGl.classList.remove('hidden');
    if (viewer) { try { viewer.resize(); } catch (e) { } }
    $$('#modalRoot [data-pdview]').forEach(b => b.addEventListener('click', () => {
      SFX.ui();
      $$('#modalRoot [data-pdview]').forEach(x => { x.classList.toggle('on', x === b); x.classList.toggle('ghost', x !== b); });
      if (viewer) { try { viewer.setView(b.dataset.pdview); } catch (e) { } }
    }));
  }

  // 컨테이너 안의 [data-pd-name] 버튼에 클릭 핸들러 연결 (backFn: 상세 모달을 닫으면 돌아올 모달 재열기)
  function bind(root, backFn) {
    $$('[data-pd-name]', root || document).forEach(b => {
      if (b.dataset.pdBound) return; b.dataset.pdBound = '1';
      b.addEventListener('click', ev => {
        ev.preventDefault(); ev.stopPropagation();
        SFX.ui();
        open(b.dataset.pdTeam || '', b.dataset.pdName || '', b.dataset.pdPos || '', backFn);
      });
    });
  }

  global.NBA2K_PLAYER = { open, bind, cardFor, disposeViewer, seasonProfile, allstarProfile, allstarBlockHtml, seasonBlockHtml };
})(window);
