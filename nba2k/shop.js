/* NBA 2K27 Web v3.4.1 — shop.js
 * 상점 탭(시즌 그룹 구조) · 계정 재화(원) · 카드팩 구매/개봉 연출 · 전술 설정 UI(나의 팀 / 리그 경기 전 / 일시정지)
 */
(function (global) {
  'use strict';
  const APP = global.NBA2K_APP; if (!APP) return;
  const D = APP.D, SFX = APP.SFX;
  const { $, $$, esc } = APP;
  const CARD = () => global.NBA2K_CARD;

  // ════════════════════════════ 전술 설정 ════════════════════════════
  const OFF_TACTICS = [
    ['spacing', '스페이싱 (전체 분포)', '기본값 · 5명이 탑·윙·코너·덩커 스팟에 고르게 분포'],
    ['inside', '인사이드 포스트', '빅맨 둘이 양쪽 로우 포스트에 자리 잡고 골밑을 공략'],
    ['highlow', '하이-로우', '한 빅맨은 엘보우(하이 포스트), 한 빅맨은 로우 포스트'],
    ['corner', '코너 집중', '양 코너에 슈터를 고정 배치하고 탑·윙에서 공격'],
    ['pnr', '픽앤롤 중심', '빅맨이 탑 외곽까지 올라와 스크린 · 픽앤롤을 자주 호출']
  ];
  const DEF_TACTICS = [
    ['man', '맨투맨', '기본값 · 자기 매치업을 따라가는 대인 방어'],
    ['zone23', '2-3 존', '가드 2명이 탑, 앞선 3명이 백라인을 지키는 존 디펜스'],
    ['zone32', '3-2 존', '가드 3명이 외곽, 빅맨 2명이 골밑을 지키는 존 디펜스'],
    ['press', '풀코트 프레스', '인바운드부터 전 코트에서 압박 · 스틸 시도 증가']
  ];
  function tLabel(list, key) { const f = list.find(x => x[0] === key); return f ? f[1] : key; }
  function tacticsPanelHtml() {
    const t = CARD().tacticsOf();
    const row = (list, cur, attr) => list.map(([k, n, d]) => `<button type="button" class="tac-opt ${cur === k ? 'on' : ''}" data-tactic="${attr}" data-val="${k}"><b>${esc(n)}${cur === k ? ' <em>사용 중</em>' : ''}</b><span>${esc(d)}</span></button>`).join('');
    return `<div class="tac-grid">
      <div class="tac-col"><h4>🏀 공격 전술 <small>공 없는 AI 선수들의 오프볼 위치·움직임</small></h4><div class="tac-opts">${row(OFF_TACTICS, t.off, 'off')}</div></div>
      <div class="tac-col"><h4>🛡️ 수비 전술 <small>수비 매치업·존·압박 방식</small></h4><div class="tac-opts">${row(DEF_TACTICS, t.def, 'def')}</div></div>
    </div>`;
  }
  function bindTacticsPanel(root, onChanged) {
    $$('[data-tactic]', root || document).forEach(b => b.addEventListener('click', () => {
      const t = CARD().setTactics(b.dataset.tactic === 'off' ? b.dataset.val : null, b.dataset.tactic === 'def' ? b.dataset.val : null);
      SFX.ui(); APP.toastGlobal('전술 저장 — 공격 ' + tLabel(OFF_TACTICS, t.off) + ' · 수비 ' + tLabel(DEF_TACTICS, t.def));
      if (typeof onChanged === 'function') onChanged(t);
    }));
  }
  function openTacticsModal(onChanged) {
    const body = `<p class="small muted" style="margin:0 0 10px">나의 팀(엔진 홈)이 공격·수비할 때 실제 AI 선수들의 움직임에 적용됩니다. 변경 즉시 계정에 저장됩니다.</p>${tacticsPanelHtml()}`;
    APP.modal('📋 직접 전술 설정', body, '<button class="btn ghost" data-close="1" type="button">닫기</button>');
    const redraw = () => {
      const host = $('#modalRoot .tac-grid'); if (!host) return;
      host.outerHTML = tacticsPanelHtml();
      bindTacticsPanel($('#modalRoot'), t => { redraw(); if (typeof onChanged === 'function') onChanged(t); });
    };
    bindTacticsPanel($('#modalRoot'), t => { redraw(); if (typeof onChanged === 'function') onChanged(t); });
  }

  // ════════════════════════════ 상점 ════════════════════════════
  function wonFmt(n) { return Number(n || 0).toLocaleString('ko-KR'); }
  function renderShop() {
    const el = $('#view-shop'); if (!el) return;
    const st = CARD().state(); if (!st || !st.team) return;
    const won = CARD().wonOf(st);
    const myTeam = D.TEAM_BY_ABBR[st.team];
    const PR = global.NBA2K_PROGRESS; const dl = PR ? PR.daily(st) : null; const lv = PR ? PR.level(st) : 1; const bn = PR ? PR.aiBonus(st) : 0;
    const seasons = (D.SHOP && D.SHOP.seasons) || [];
    const packCard = (season, pack) => `
      <div class="pack-card" style="--pc:${pack.color}">
        <div class="pack-glow"></div>
        <div class="pack-ico">${pack.icon}</div>
        <div class="pack-season">${esc(season.tag)} · ${esc(season.badge || '')}</div>
        <h3>${esc(pack.name)}</h3>
        <p>${esc(pack.desc)}</p>
        <div class="pack-meta"><span>${esc(pack.odds || '')}</span></div>
        <div class="pack-buy">
          <div class="pack-cost">🪙 <b>${wonFmt(pack.cost)}</b>원</div>
          <button class="btn ${won >= pack.cost ? 'good' : 'ghost'} pack-buy-btn" type="button" data-buy="${esc(pack.id)}" ${won >= pack.cost ? '' : 'disabled'}>${won >= pack.cost ? '구매 · 개봉' : '원 부족'}</button>
        </div>
      </div>`;
    el.innerHTML = `
      <div class="win-head">
        <div><div class="kick">SHOP · 상점</div><h1>상점</h1><p>경기로 모은 <b>원(₩)</b>으로 선수 카드팩을 구매하세요. 시즌 그룹 단위로 구성되어 다음 시즌 팩도 그대로 이어집니다.</p></div>
        <div class="shop-bal"><span>보유 금액</span><b id="shopWon">${wonFmt(won)}</b><em>원</em></div>
      </div>
      <div class="card shop-today" id="shopToday">
        <div class="st-cell"><span>⏩ 오늘 자동진행 보상</span><b id="shopAutoToday">${dl ? wonFmt(dl.autoWon) : 0} / 1,000원</b><div class="st-bar auto"><i style="width:${dl ? (dl.autoWon / 1000 * 100).toFixed(1) : 0}%"></i></div><small>${dl && dl.autoWon >= 1000 ? '오늘 한도 도달 — 자정에 초기화' : '경기당 10원 · 하루 최대 1,000원'}</small></div>
        <div class="st-cell"><span>🎁 오늘 리그 일일 보상</span><b id="shopDailyToday">${dl ? Math.min(10, dl.lgGames) : 0} / 10경기</b><div class="st-bar dly"><i style="width:${dl ? Math.min(10, dl.lgGames) / 10 * 100 : 0}%"></i></div><small>${dl && dl.claim ? '오늘 수령 완료 · ' + esc(dl.claimGrade) + ' +' + wonFmt(dl.claimAmt) + '원' : '리그 10경기 달성 시 랜덤 코인 (하루 1회)'}</small></div>
        <div class="st-cell"><span>🏆 리그 레벨</span><b>Lv.${lv}</b><div class="st-bar lv"><i style="width:${Math.min(100, bn / 18 * 100).toFixed(1)}%"></i></div><small>상대 29개 팀 능력치 +${bn} · 우승 시 +1 레벨</small></div>
      </div>
      <div class="card shop-rules">
        <h3>💰 원(₩) 보상 지급 규칙</h3>
        <div class="reward-rules">
          <div><b>리그 자동 진행</b><span>경기당 <strong>10원</strong> · 하루 최대 <strong>1,000원</strong> (한국 시간 자정 초기화)</span></div>
          <div><b>리그 직접 플레이</b><span>쿼터당 <strong>100원</strong> (4쿼터 완주 시 400원) — 자동진행 한도와 별도</span></div>
          <div><b>친구와 매치</b><span>쿼터당 <strong>100원</strong> — 자동진행 한도와 별도</span></div>
          <div><b>리그 일일 보상</b><span>하루 리그 10경기 달성 시 <strong>랜덤 코인</strong> (하루 1회 · 리그 레벨이 높을수록 좋은 등급 확률 상승)</span></div>
          <div><b>업적 보상</b><span>업적 화면에서 달성한 업적의 <strong>원</strong> 보상 받기 (자동진행 한도와 별도)</span></div>
        </div>
        <p class="small muted" style="margin:8px 0 0">계정별로 저장됩니다. 현재 내 팀: ${esc(myTeam.city)} ${esc(myTeam.name)} · 보유 카드 ${st.cards.length}장</p>
      </div>
      ${seasons.map(season => `
        <div class="shop-season">
          <div class="shop-season-head"><span class="ss-tag">${esc(season.tag)}</span><div><h2>${esc(season.name)}</h2><p>${esc(season.desc || '')}</p></div></div>
          <div class="pack-grid">${season.packs.map(p => packCard(season, p)).join('')}</div>
        </div>`).join('')}
    `;
    $$('#view-shop [data-buy]').forEach(b => b.addEventListener('click', () => {
      SFX.ui();
      const found = D.shopPackById(b.dataset.buy); if (!found) return;
      if (found.pack.type === 'team') openTeamPick(found.season, found.pack);
      else openBuyConfirm(found.season, found.pack, null);
    }));
    APP.renderTop();
  }

  function openTeamPick(season, pack) {
    const body = `<p class="small muted" style="margin:0 0 10px"><b>${esc(pack.name)}</b> (${wonFmt(pack.cost)}원) — 선수를 받을 팀을 선택하세요. 선택한 팀의 2026-27 시즌 로스터에서 1명이 나옵니다.</p>
      <div class="tp-grid">${D.TEAMS.map(t => `<button type="button" class="tp-team" data-tpteam="${t.abbr}" style="--c1:${t.c1};--c2:${t.c2}">${CARD().logoHtml(t.abbr, 34)}<span><b>${esc(t.city)} ${esc(t.name)}</b><small>${t.abbr} · ${t.conf === 'E' ? '동부' : '서부'}</small></span></button>`).join('')}</div>`;
    APP.modal('🎽 팀 선택 — ' + esc(pack.name), body, '<button class="btn ghost" data-close="1" type="button">취소</button>');
    $$('#modalRoot [data-tpteam]').forEach(b => b.addEventListener('click', () => {
      SFX.ui(); APP.closeModal();
      openBuyConfirm(season, pack, b.dataset.tpteam);
    }));
  }

  function openBuyConfirm(season, pack, teamAbbr) {
    const st = CARD().state(); const won = CARD().wonOf(st);
    if (won < pack.cost) { APP.toastGlobal('원이 부족합니다 (보유 ' + wonFmt(won) + '원 · 필요 ' + wonFmt(pack.cost) + '원)'); SFX.bad(); return; }
    const t = teamAbbr ? D.TEAM_BY_ABBR[teamAbbr] : null;
    const body = `<div class="buy-confirm">
      <div class="bc-ico" style="--pc:${pack.color}">${pack.icon}</div>
      <div class="bc-info">
        <div class="bc-season">${esc(season.tag)} · ${esc(season.name)}</div>
        <h3>${esc(pack.name)}</h3>
        <p>${esc(pack.desc)}${t ? ' — <b>' + esc(t.city) + ' ' + esc(t.name) + '</b>' : ''}</p>
        <div class="bc-cost"><span>가격 <b>${wonFmt(pack.cost)}원</b></span><span>보유 ${wonFmt(won)}원 → <b>${wonFmt(won - pack.cost)}원</b></span></div>
      </div>
    </div>`;
    APP.modal('🛒 구매 확인 — ' + esc(pack.name), body, '<button class="btn ghost" data-close="1" type="button">취소</button><button class="btn good" id="bcBuy" type="button">구매하고 개봉하기</button>');
    const go = $('#bcBuy'); if (go) go.addEventListener('click', () => { SFX.init(); buyPack(season, pack, teamAbbr); });
  }

  function rollShopCard(pack, teamAbbr) {
    const S1 = global.NBA2K_SEASON1;
    // v3.3.0: 페이스 온(얼굴+상체) 이미지가 없는 선수는 뽑기 풀에서 제외 — 시즌1 537명 전원 보유, 안전장치로 한 번 더 거른다
    const hasFace = name => !!(CARD().hasFaceOn && CARD().hasFaceOn(name));
    // v3.4.1: 올스타 카드팩 — allstar_cards.js 의 NBA2K_ALLSTAR(68명, OVR 65~80)에서 뽑아 season:'allstar' 카드로 만든다
    if (pack.type === 'allstar') {
      const AS = global.NBA2K_ALLSTAR;
      if (AS) {
        let a = AS.roll();
        if (a && !hasFace(a.name)) {
          const pool = AS.players.filter(x => hasFace(x.name));
          if (pool.length) a = pool[Math.floor(Math.random() * pool.length)];
        }
        if (a) return AS.toCard(a, { kind: 'shop' });
      }
    }
    let p = S1.roll(pack.type === 'team' ? teamAbbr : null);
    if (p && !hasFace(p.name)) {
      const pool = (pack.type === 'team' ? S1.byTeam(teamAbbr) : S1.players.filter(x => x.active)).filter(x => hasFace(x.name));
      if (pool.length) p = pool[Math.floor(Math.random() * pool.length)];
    }
    return S1.toCard(p, { kind: 'shop' });
  }

  function buyPack(season, pack, teamAbbr) {
    const st = CARD().state(); if (!st) return;
    if (!CARD().spendWon(pack.cost)) { SFX.bad(); APP.toastGlobal('원이 부족합니다'); return; }
    const card = rollShopCard(pack, teamAbbr);
    card.teamAbbr = teamAbbr || card.teamAbbr;
    CARD().addCardToState(card);
    SFX.good();
    showReveal(season, pack, card, teamAbbr);
    if (APP.S.view === 'shop') renderShop(); else APP.renderTop();
  }

  function showReveal(season, pack, card, teamAbbr) {
    const team = D.TEAM_BY_ABBR[teamAbbr || card.teamAbbr] || D.TEAM_BY_ABBR[CARD().state().team];
    const tier = CARD().tierOf(card.ovr);
    const st = CARD().state(); const won = CARD().wonOf(st);
    const slot = CARD().slotOfCard(st, card.uid);
    const sInfo = CARD().seasonOf(card);
    const pl = D.PLAYER_BY_NAME && D.PLAYER_BY_NAME[card.name];
    // v3.4.0: 등급별 개봉 연출 — 일반(0) · 레어(1) · 엘리트(2) · 슈퍼스타/올스타(3)
    const rvT = APP.revealTierOf ? APP.revealTierOf(card) : 0;
    const tName = (APP.REVEAL_TIER_NAME || [])[rvT] || ''; const tCol = (APP.REVEAL_TIER_COLOR || [])[rvT] || tier.color;
    const rimCol = rvT >= 2 ? tCol : tier.color;
    const sparkCols = rvT === 3 ? ['#ffe08a', '#ffffff', '#c79bff', '#5fe0a8', '#8fd8ff'] : rvT === 2 ? ['#c79bff', '#ffd76a', '#ffffff', '#8fd8ff'] : rvT === 1 ? ['#5fe0c2', '#8fd8ff', '#ffffff'] : ['#ffffff', '#bcd8ff', '#8fb8e8'];
    const sparkN = rvT === 3 ? 34 : rvT === 2 ? 24 : rvT === 1 ? 16 : 8;
    const sparks = APP.revealSparksHtml ? APP.revealSparksHtml(sparkN, sparkCols) : '';
    const rvLayers = rvT === 3 ? '<div class="rv-ring r1"></div><div class="rv-ring r2"></div><div class="rv-ring r3"></div><div class="rv-rays"></div><div class="rv-rays slow"></div>' : rvT === 2 ? '<div class="rv-ring r1"></div><div class="rv-ring r2"></div><div class="rv-rays"></div>' : rvT === 1 ? '<div class="rv-ring r1"></div><div class="rv-rays soft"></div>' : '<div class="rv-ring r1"></div>';
    const body = `<div class="shop-reveal rv-t${rvT}" data-rv-tier="${rvT}" style="--rc:${rimCol};--pc:${pack.color};--tc:${tCol}">
        <div class="sr-burst"></div>
        <div class="rv-layer" aria-hidden="true"><div class="rv-flash"></div>${rvLayers}<div class="rv-sparks">${sparks}</div></div>
        <div class="sr-kicker">${esc(pack.icon)} ${esc(pack.name)} 개봉! <span class="rv-tierlbl">${esc(tName)}</span></div>
        <div class="sr-stage">
          <div class="sr-flip">
            <div class="sr-cardback rv-back"><i class="bk-shine"></i><div class="bk-ico">🏀</div><b>NBA 2K27</b><span>${esc(pack.name)}</span></div>
            <div class="sr-card rv-front ${rvT >= 3 ? 't3-glow' : ''}" style="${CARD().cardStyle(card, rimCol)}">
              <div class="sr-top"><span class="sr-ovr">${card.ovr}<small>OVR</small></span><span class="sr-pos">${esc(card.pos)}</span><span class="sr-tier">${esc(tier.name)}</span></div>
              <div class="sr-face">${APP.faceHtml({ id: pl ? pl.id : undefined, name: card.name, pos: card.pos, num: card.num, prof: D.profileFor(card.name) }, 'fill', team.c1)}</div>
              <div class="sr-bottom">
                <div class="sr-nm">${esc(card.name)}</div>
                <div class="sr-season">${esc(sInfo.name)} ${CARD().starsHtml(card, 'sr-stars')}</div>
                <div class="sr-meta">#${esc(card.num)} · ${esc(card.archetype)} · ${esc(team.city)} ${esc(team.name)}</div>
              </div>
              <i class="rv-shine" aria-hidden="true"></i>
            </div>
          </div>
        </div>
        <div class="sr-new">${slot ? '선발 ' + slot + ' 자동 배치' : '나의 팀 카드에 추가'}${card.attrs && card.attrs.freeThrow !== undefined ? ' · 자유투 ' + card.attrs.freeThrow : ''}</div>
        <div class="sr-bal">남은 금액 <b>${wonFmt(won)}원</b></div>
        <div class="rv-skip">화면을 탭하면 바로 볼 수 있어요</div>
      </div>`;
    const canAgain = won >= pack.cost && pack.type !== 'team';
    const footer = `<button class="btn ghost" data-close="1" type="button">확인</button>${canAgain ? `<button class="btn good" id="srAgain" type="button">한 번 더 (${wonFmt(pack.cost)}원)</button>` : ''}`;
    APP.modal('🎁 카드 개봉 결과', body, footer, () => { if (APP.S.view === 'shop') renderShop(); else APP.renderTop(); });
    const again = $('#srAgain');
    if (again) again.addEventListener('click', () => { APP.closeModal(); SFX.ui(); openBuyConfirm(season, pack, teamAbbr); });
    // ── 플립 타임라인: 뒷면 떨림 → 3D Y축 플립 → 등급별 버스트. 탭하면 즉시 스킵 ──
    const rv = $('#modalRoot .shop-reveal'); if (!rv) return;
    const flipEl = rv.querySelector('.sr-flip'); const modalEl = rv.closest('.modal');
    const waitMs = [420, 480, 560, 700][rvT]; const flipMs = [520, 620, 760, 980][rvT];
    let done = false, t1 = 0, t2 = 0;
    const fire = () => {
      if (done) return; done = true; clearTimeout(t1); clearTimeout(t2);
      rv.classList.add('rv-flipped', 'rv-revealed');
      if (flipEl) flipEl.classList.add('flipped');
      if (rvT >= 2 && modalEl && !(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches)) { modalEl.classList.remove('rv-shake'); void modalEl.offsetWidth; modalEl.classList.add('rv-shake'); }
      try { if (SFX.packReveal) SFX.packReveal(rvT); } catch (e) { }
    };
    const reduced = !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (reduced) { fire(); }
    else {
      t1 = setTimeout(() => {
        rv.classList.add('rv-flipping'); if (flipEl) flipEl.classList.add('flipped');
        try { if (SFX.packFlip) SFX.packFlip(); } catch (e) { }
        t2 = setTimeout(fire, flipMs);
      }, waitMs);
    }
    rv.addEventListener('click', ev => {
      if (ev.target.closest('#srAgain') || ev.target.closest('[data-close]')) return;
      if (!rv.classList.contains('rv-revealed')) { ev.preventDefault(); fire(); }
    });
  }

  APP.modes.shop = renderShop;
  APP.tacticsPanelHtml = tacticsPanelHtml;
  APP.bindTacticsPanel = bindTacticsPanel;
  global.NBA2K_TACTICS = { open: openTacticsModal, OFF_TACTICS, DEF_TACTICS, label: tLabel, panelHtml: tacticsPanelHtml, bindPanel: bindTacticsPanel };
  global.NBA2K_SHOP = { render: renderShop, buyPack, openBuyConfirm, openTeamPick, OFF_TACTICS, DEF_TACTICS };
})(window);
