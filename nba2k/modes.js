/* NBA 2K27 Web — modes.js : MyCAREER, MyTEAM, MyNBA, Guide hub */
(function (global) {
  'use strict';
  const APP = global.NBA2K_APP; const D = APP.D, S = APP.S, SFX = APP.SFX, K = APP.K;
  const { $, esc, fmt, rnd, pick, load, save } = APP;
  const POS_ORDER = { PG: 0, SG: 1, SF: 2, PF: 3, C: 4 };
  const POS_H = { PG: 6.2, SG: 6.5, SF: 6.8, PF: 6.10, C: 7.0 };

  // ════════════════════════════ MyCAREER ════════════════════════════
  const ARCH = {
    shooter: { name: '슈팅 스페셜리스트', desc: '3점과 미드레인지가 주무기. 오픈만 나면 리듬 슈팅으로 터뜨린다.', a: { three: 86, layup: 70, dunk: 55, pass: 68, handle: 74, def: 60, reb: 50, speed: 76 } },
    slasher: { name: '슬래셔', desc: '폭발적인 스피드로 돌파해 레이업·덩크. 림 근처에서 진가를 발휘.', a: { three: 62, layup: 85, dunk: 86, pass: 64, handle: 78, def: 62, reb: 58, speed: 84 } },
    playmaker: { name: '플레이메이커', desc: '패스와 드리블로 수비를 찢고 동료를 살린다.', a: { three: 70, layup: 74, dunk: 55, pass: 88, handle: 88, def: 60, reb: 52, speed: 82 } },
    lock: { name: '3&D 윙', desc: '코너 3점 + 끈질긴 외곽 수비. 팀에 꼭 필요한 존재.', a: { three: 80, layup: 68, dunk: 60, pass: 64, handle: 68, def: 85, reb: 62, speed: 76 } },
    post: { name: '포스트 몬스터', desc: '리바운드와 림 파괴. 페인트존의 지배자.', a: { three: 58, layup: 82, dunk: 88, pass: 58, handle: 55, def: 74, reb: 88, speed: 62 } },
    allround: { name: '올라운드', desc: '치우침 없는 만능형. 어디서든 한 가지는 해낸다.', a: { three: 72, layup: 76, dunk: 70, pass: 74, handle: 74, def: 72, reb: 68, speed: 76 } }
  };
  const ATTRS = [['three', '3점'], ['layup', '레이업'], ['dunk', '덩크'], ['pass', '패스'], ['handle', '드리블'], ['def', '수비'], ['reb', '리바운드'], ['speed', '스피드']];
  const W_OVR = { three: .16, layup: .13, dunk: .11, pass: .13, handle: .13, def: .14, reb: .10, speed: .10 };
  const SKINS = ['#f1c9a5', '#e0ac7e', '#c68a5a', '#9b6a3f', '#6f4a2c', '#4a2f1c'];
  const HAIRS = ['#15110e', '#3a2414', '#6b4423', '#c9a15a', '#e8e2d6', '#2b3a67'];
  const ACCESS = [['', '없음'], ['headband', '머리띠'], ['armband', '암밴드']];
  const ERAS = ['1984', '1991', '2003', '2010', '2015'];

  function ovrOf(a) { let s = 0; for (const k in W_OVR) s += a[k] * W_OVR[k]; return Math.round(s); }
  function fullAttrs(c) {
    const a = c.attrs;
    const mid = Math.round((a.three + a.layup) / 2);
    return {
      three: a.three, mid, layup: a.layup, dunk: a.dunk, pass: a.pass, handle: a.handle, def: a.def, reb: a.reb,
      block: Math.round((a.def + a.reb) / 2 - 3), steal: Math.round(a.def + 1), speed: a.speed,
      ft: Math.round((a.three + mid) / 2 + 8), height: POS_H[c.pos] || 6.6
    };
  }
  function attrCost(v) { return 80 + Math.max(0, v - 60) * 14; }
  function avatarHtml(skin, hair, number, accessory, color) {
    return `<div class="avatar"><div class="hd" style="background:${skin}"></div>${hair ? `<div class="hr" style="background:${hair}"></div>` : ''}${accessory === 'headband' ? '<div class="hb"></div>' : ''}<div class="bd" style="background:${color}"></div><div class="nb">${esc(number)}</div></div>`;
  }

  function renderCareer() {
    if (!S.career) renderCareerCreate(); else renderCareerHub();
  }

  function renderCareerCreate() {
    const f = S.careerForm || (S.careerForm = { name: '보준', pos: 'SG', arch: 'shooter', era: '2015', team: 'GSW', skin: '#c68a5a', hair: '#15110e', number: 7, accessory: '' });
    const el = $('#view-career');
    const arch = ARCH[f.arch];
    const base = arch.a;
    const team = D.TEAM_BY_ABBR[f.team];
    el.innerHTML = `
      <div class="page-head"><button class="back-btn" data-back="1" type="button">← 홈</button><h1>🧑‍🎤 MyCAREER · 내 선수 만들기</h1><p>이름·포지션·아키타입·시대·소속 팀을 정하고 외형을 꾸미세요. 생성 후 경기를 뛰어 VC와 XP를 모으면 8개 능력치를 직접 강화할 수 있습니다.</p></div>
      <div class="grid g2">
        <div class="card">
          <h3>선수 정보</h3>
          <div class="opt-grid" style="margin-top:10px">
            <div class="field"><label>이름</label><input type="text" id="crName" maxlength="12" value="${esc(f.name)}"></div>
            <div class="field"><label>포지션</label><select id="crPos">${D.POS_LIST.map(p => `<option ${f.pos === p ? 'selected' : ''}>${p}</option>`).join('')}</select></div>
            <div class="field"><label>아키타입</label><select id="crArch">${Object.keys(ARCH).map(k => `<option value="${k}" ${f.arch === k ? 'selected' : ''}>${ARCH[k].name}</option>`).join('')}</select></div>
            <div class="field"><label>시대 (코트 테마)</label><select id="crEra">${ERAS.map(e => `<option value="${e}" ${f.era === e ? 'selected' : ''}>${e}${e === '1984' ? ' · 빈티지 파켓' : (e === '1991' ? ' · 레드/네이비' : (e === '2003' ? ' · 하이글로스' : (e === '2010' ? ' · 모던' : ' · 클리어코트')))}</option>`).join('')}</select></div>
            <div class="field" style="grid-column:1/-1"><label>소속 팀</label><select id="crTeam">${D.TEAMS.map(t => `<option value="${t.abbr}" ${f.team === t.abbr ? 'selected' : ''}>[${t.conf}] ${t.abbr} ${t.city} ${t.name} (OVR ${t.ovr})</option>`).join('')}</select></div>
          </div>
          <p class="small muted" style="margin-top:10px">아키타입: <b style="color:var(--acc2)">${esc(arch.name)}</b> — ${esc(arch.desc)}</p>
        </div>
        <div class="card">
          <h3>외형 커스터마이저</h3>
          <div class="look-row" style="margin-top:10px;align-items:center">
            <span id="crAvatar">${avatarHtml(f.skin, f.hair, f.number, f.accessory, team.c1)}</span>
            <div style="flex:1;min-width:180px">
              <div class="small muted">피부톤</div>
              <div class="look-row" style="margin:4px 0 8px">${SKINS.map(c => `<button type="button" class="sw ${f.skin === c ? 'on' : ''}" data-skin="${c}" style="background:${c}" aria-label="피부톤"></button>`).join('')}</div>
              <div class="small muted">헤어</div>
              <div class="look-row" style="margin:4px 0 8px">${HAIRS.map(c => `<button type="button" class="sw ${f.hair === c ? 'on' : ''}" data-hair="${c}" style="background:${c}" aria-label="헤어"></button>`).join('')}</div>
            </div>
          </div>
          <div class="opt-grid" style="margin-top:8px">
            <div class="field"><label>유니폼 번호 (0~99)</label><input type="number" id="crNum" min="0" max="99" value="${Number(f.number) || 0}"></div>
            <div class="field"><label>악세서리</label><div class="seg" id="crAcc">${ACCESS.map(([k, n]) => `<button type="button" data-acc="${k}" class="${f.accessory === k ? 'on' : ''}">${n}</button>`).join('')}</div></div>
          </div>
          <details style="margin-top:12px">
            <summary style="cursor:pointer;font-size:13px;color:var(--acc2);font-weight:700">📷 2K HQ 페이스 스캔 가이드</summary>
            <ol class="glist" style="margin-top:8px;font-size:12.5px">
              ${D.GUIDE.facescan.steps.map(s => `<li><b>${esc(s[1])}</b> — ${esc(s[2])}</li>`).join('')}
            </ol>
          </details>
        </div>
      </div>
      <div class="card" style="margin-top:12px">
        <h3>시작 능력치 미리보기 · OVR <span style="color:var(--acc2)">${ovrOf(base)}</span></h3>
        <div style="margin-top:8px">${ATTRS.map(([k, n]) => `<div class="attr-row"><span class="nm">${n}</span><div class="bar"><i style="width:${base[k]}%"></i></div><span class="v">${base[k]}</span><span class="muted small">기본값</span></div>`).join('')}</div>
      </div>
      <div style="margin-top:16px;display:flex;gap:10px;flex-wrap:wrap;align-items:center">
        <button class="btn lg" id="crCreate" type="button">✅ 선수 생성</button>
        <button class="btn ghost" data-back="1" type="button">← 홈으로</button>
        <span class="small muted">보유 VC ${fmt(S.vc)} · 능력치 강화는 생성 후</span>
      </div>`;
    el.querySelectorAll('[data-back]').forEach(b => b.addEventListener('click', () => APP.setView('home')));
    $('#crName').addEventListener('input', e => { f.name = e.target.value; });
    $('#crPos').addEventListener('change', e => { f.pos = e.target.value; });
    $('#crArch').addEventListener('change', e => { f.arch = e.target.value; renderCareer(); });
    $('#crEra').addEventListener('change', e => { f.era = e.target.value; });
    $('#crTeam').addEventListener('change', e => { f.team = e.target.value; renderCareer(); });
    $('#crNum').addEventListener('input', e => { f.number = Math.max(0, Math.min(99, parseInt(e.target.value || '0', 10) || 0)); const a = $('#crAvatar'); const t = D.TEAM_BY_ABBR[f.team]; a.innerHTML = avatarHtml(f.skin, f.hair, f.number, f.accessory, t.c1); });
    el.querySelectorAll('[data-skin]').forEach(b => b.addEventListener('click', () => { f.skin = b.dataset.skin; renderCareer(); }));
    el.querySelectorAll('[data-hair]').forEach(b => b.addEventListener('click', () => { f.hair = b.dataset.hair; renderCareer(); }));
    el.querySelectorAll('[data-acc]').forEach(b => b.addEventListener('click', () => { f.accessory = b.dataset.acc; renderCareer(); }));
    $('#crCreate').addEventListener('click', () => {
      const name = (f.name || '').trim() || '내 선수';
      S.career = {
        name, pos: f.pos, arch: f.arch, era: f.era, team: f.team,
        look: { skin: f.skin, hair: f.hair, accessory: f.accessory }, number: f.number,
        attrs: Object.assign({}, ARCH[f.arch].a), level: 1, xp: 0, games: 0, totals: { pts: 0, reb: 0, ast: 0, stl: 0, blk: 0 }
      };
      save(K.career, S.career);
      SFX.good(); APP.toastGlobal('선수 생성 완료! 이제 경기를 뛰어 VC를 모으세요.');
      renderCareerHub();
    });
  }

  function renderCareerHub() {
    const c = S.career; const el = $('#view-career');
    const team = D.TEAM_BY_ABBR[c.team] || D.TEAMS[0];
    const ovr = ovrOf(c.attrs);
    const g = c.games || 0, t = c.totals || { pts: 0, reb: 0, ast: 0, stl: 0, blk: 0 };
    const avg = v => g ? (v / g).toFixed(1) : '0.0';
    const need = c.level * 400;
    el.innerHTML = `
      <div class="page-head"><button class="back-btn" data-back="1" type="button">← 홈</button><h1>🧑‍🎤 MyCAREER</h1><p>경기를 뛰어 VC·XP를 획득하고 8개 능력치를 강화하세요. 능력치는 +1마다 VC가 필요하며 최대 99입니다.</p></div>
      <div class="card">
        <div class="pc-head">
          ${avatarHtml(c.look.skin, c.look.hair, c.number, c.look.accessory, team.c1)}
          <div style="flex:1;min-width:170px">
            <div style="font-size:11px;color:var(--mut);letter-spacing:1px">${team.abbr} · ${esc(team.city)} ${esc(team.name)} · ${esc((ARCH[c.arch] || {}).name || '')}</div>
            <div style="font-size:24px;font-weight:900;line-height:1.15">${esc(c.name)} <span style="color:var(--mut);font-size:14px">#${c.number} · ${c.pos}</span></div>
            <div class="small muted">시대 ${c.era} · Era 코트 · Lv.${c.level} (${fmt(c.xp)} / ${fmt(need)} XP)</div>
            <div class="bar blue" style="margin-top:6px;max-width:280px"><i style="width:${Math.min(100, Math.round(c.xp / need * 100))}%"></i></div>
          </div>
          <div class="pc-ovr"><b>${ovr}</b><span>OVR</span></div>
        </div>
        <div class="stat-strip">
          <div><b>${g}</b><span>경기</span></div>
          <div><b>${avg(t.pts)}</b><span>득점</span></div>
          <div><b>${avg(t.reb)}</b><span>리바운드</span></div>
          <div><b>${avg(t.ast)}</b><span>어시스트</span></div>
          <div><b>${fmt(t.pts)}</b><span>통산 득점</span></div>
          <div><b>${fmt(S.vc)}</b><span>보유 VC</span></div>
        </div>
        <div style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn lg" id="crPlay" type="button">🏀 경기 플레이</button>
          <button class="btn ghost" id="crLook" type="button">외형 수정</button>
          <button class="btn danger sm" id="crReset" type="button">선수 삭제</button>
        </div>
      </div>
      <div class="sec"><h2>능력치 강화 <small>강화 비용 = 80 + (능력치−60)×14 VC · 현재 OVR ${ovr}</small></h2>
        <div class="card">
          ${ATTRS.map(([k, n]) => {
      const v = c.attrs[k], cost = attrCost(v), can = v < 99 && S.vc >= cost;
      return `<div class="attr-row"><span class="nm">${n}</span><div class="bar"><i style="width:${v}%"></i></div><span class="v">${v}</span>${v >= 99 ? '<span class="badge o">MAX</span>' : `<button class="btn sm ${can ? '' : 'ghost'}" data-up="${k}" type="button" ${can ? '' : 'disabled'}>+1 · ${fmt(cost)}</button>`}</div>`;
    }).join('')}
        </div>
      </div>`;
    el.querySelectorAll('[data-back]').forEach(b => b.addEventListener('click', () => APP.setView('home')));
    $('#crPlay').addEventListener('click', () => { SFX.init(); SFX.good(); this_startCareerGame(); });
    $('#crLook').addEventListener('click', openLookModal);
    $('#crReset').addEventListener('click', () => {
      APP.modal('선수 삭제', '<p class="muted">정말 이 선수를 삭제할까요? 능력치와 기록이 모두 사라집니다.</p>', '<button class="btn ghost" data-close="1" type="button">취소</button><button class="btn danger" id="crDelYes" type="button">삭제</button>');
      $('#crDelYes').addEventListener('click', () => { S.career = null; try { localStorage.removeItem(K.career); } catch (e) { } APP.closeModal(); renderCareer(); });
    });
    el.querySelectorAll('[data-up]').forEach(b => b.addEventListener('click', () => {
      const k = b.dataset.up, v = c.attrs[k], cost = attrCost(v);
      if (v >= 99) return;
      if (!APP.spendVC(cost)) { APP.toastGlobal('VC가 부족합니다'); return; }
      c.attrs[k] = v + 1; save(K.career, c); SFX.good(); renderCareerHub();
    }));
  }

  function openLookModal() {
    const c = S.career; const lf = { skin: c.look.skin, hair: c.look.hair, accessory: c.look.accessory, number: c.number };
    const team = D.TEAM_BY_ABBR[c.team] || D.TEAMS[0];
    const draw = () => {
      const body = `
        <div class="look-row" style="align-items:center;margin-bottom:12px">
          <span id="lkAv">${avatarHtml(lf.skin, lf.hair, lf.number, lf.accessory, team.c1)}</span>
          <div style="flex:1;min-width:180px">
            <div class="small muted">피부톤</div>
            <div class="look-row" style="margin:4px 0 8px">${SKINS.map(x => `<button type="button" class="sw ${lf.skin === x ? 'on' : ''}" data-lskin="${x}" style="background:${x}"></button>`).join('')}</div>
            <div class="small muted">헤어</div>
            <div class="look-row" style="margin:4px 0 8px">${HAIRS.map(x => `<button type="button" class="sw ${lf.hair === x ? 'on' : ''}" data-lhair="${x}" style="background:${x}"></button>`).join('')}</div>
          </div>
        </div>
        <div class="opt-grid">
          <div class="field"><label>유니폼 번호</label><input type="number" id="lkNum" min="0" max="99" value="${lf.number}"></div>
          <div class="field"><label>악세서리</label><div class="seg">${ACCESS.map(([k, n]) => `<button type="button" data-lacc="${k}" class="${lf.accessory === k ? 'on' : ''}">${n}</button>`).join('')}</div></div>
        </div>`;
      APP.modal('외형 수정', body, '<button class="btn ghost" data-close="1" type="button">취소</button><button class="btn" id="lkSave" type="button">저장</button>', () => { });
      const root = $('#modalRoot');
      root.querySelectorAll('[data-lskin]').forEach(b => b.addEventListener('click', () => { lf.skin = b.dataset.lskin; APP.closeModal(); draw(); }));
      root.querySelectorAll('[data-lhair]').forEach(b => b.addEventListener('click', () => { lf.hair = b.dataset.lhair; APP.closeModal(); draw(); }));
      root.querySelectorAll('[data-lacc]').forEach(b => b.addEventListener('click', () => { lf.accessory = b.dataset.lacc; APP.closeModal(); draw(); }));
      $('#lkNum').addEventListener('input', e => { lf.number = Math.max(0, Math.min(99, parseInt(e.target.value || '0', 10) || 0)); });
      $('#lkSave').addEventListener('click', () => {
        c.look = { skin: lf.skin, hair: lf.hair, accessory: lf.accessory }; c.number = lf.number; save(K.career, c);
        APP.closeModal(); renderCareerHub(); APP.toastGlobal('외형을 저장했습니다');
      });
    };
    draw();
  }

  function buildCareerCfg() {
    const c = S.career; const t = D.TEAM_BY_ABBR[c.team];
    const players = t.roster.map(p => ({ name: p.name, ovr: p.ovr, pos: p.pos, attrs: p.attrs, number: p.number }));
    const mine = { name: c.name, ovr: ovrOf(c.attrs), pos: c.pos, attrs: fullAttrs(c), number: c.number, look: { skin: c.look.skin, hair: c.look.hair, accessory: c.look.accessory }, isMine: true };
    let idx = 4; for (let i = 0; i < 5; i++) if (players[i].pos === c.pos) { idx = i; break; }
    players[idx] = mine;
    const inEngineOrder = players.slice(0, 5).map((p, i) => ({ p, i })).sort((a, b) => (POS_ORDER[a.p.pos] - POS_ORDER[b.p.pos]) || (b.p.ovr - a.p.ovr));
    const lockSlot = inEngineOrder.findIndex(o => o.p.isMine);
    const opp = pick(D.TEAMS.filter(x => x.abbr !== c.team));
    const home = { abbr: t.abbr, name: t.city + ' ' + t.name, colors: { c1: t.c1, c2: t.c2 }, ovr: t.ovr, players };
    return {
      mode: 'career', returnView: 'career', home, away: APP.toGameTeam(opp), court: 'eras_' + c.era, quarterMinutes: 2, difficulty: 'pro',
      lockSlot, label: 'MyCAREER · ' + c.name + ' vs ' + opp.abbr
    };
  }
  function this_startCareerGame() {
    const cfg = buildCareerCfg();
    cfg.rebuild = () => buildCareerCfg();
    APP.startGame(cfg);
  }

  // ════════════════════════════ MyTEAM ════════════════════════════
  const PACKS = [
    { key: 'basic', name: '기본 팩', price: 500, count: 1, ico: '🎁', desc: '카드 1장 · 에메랄드 중심', w: { emerald: 50, sapphire: 29, ruby: 14, amethyst: 5, diamond: 1.6, opal: 0.4 }, color: 'rgba(62,207,122,.22)' },
    { key: 'premium', name: '프리미엄 팩', price: 1200, count: 3, ico: '📦', desc: '카드 3장 · 루비 이상 확률 UP', w: { emerald: 34, sapphire: 33, ruby: 20, amethyst: 9, diamond: 3.2, opal: 0.8 }, color: 'rgba(78,161,255,.22)' },
    { key: 'galaxy', name: '갤럭시 팩', price: 2500, count: 3, ico: '✨', desc: '카드 3장 · 자수정 이상 1장 보장', w: { emerald: 0, sapphire: 20, ruby: 38, amethyst: 26, diamond: 12, opal: 4 }, color: 'rgba(255,122,217,.22)', guarantee: 'amethyst' }
  ];
  const RAR_ORDER = ['emerald', 'sapphire', 'ruby', 'amethyst', 'diamond', 'opal'];
  function rarObj(k) { return D.RARITIES.find(r => r.key === k) || D.RARITIES[0]; }
  function cardsOfRarity(k) { const r = rarObj(k); return D.PLAYERS.filter(p => p.ovr >= r.min && p.ovr <= r.max); }
  function pickWeighted(w) {
    let tot = 0; for (const k in w) tot += w[k];
    let r = Math.random() * tot;
    for (const k in w) { r -= w[k]; if (r <= 0) return k; }
    return Object.keys(w)[0];
  }
  function newCid() { return 'c' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36); }
  function initMyTeam() {
    if (S.myteam) return;
    const pool = D.PLAYERS.filter(p => p.ovr >= 79 && p.ovr <= 82);
    const chosen = []; const used = new Set();
    while (chosen.length < 5 && pool.length) { const p = pick(pool); if (used.has(p.id)) continue; used.add(p.id); chosen.push(p); }
    S.myteam = { cards: chosen.map(p => ({ cid: newCid(), pid: p.id, lvl: 0, xp: 0 })), lineup: [], packs: 0, games: 0, wins: 0 };
    S.myteam.lineup = S.myteam.cards.map(c => c.cid);
    save(K.team, S.myteam);
  }
  function cardPlayer(card) { return APP.playerById(card.pid); }
  function cardOvr(card) { const p = cardPlayer(card); return Math.min(99, (p ? p.ovr : 75) + card.lvl); }
  function cardByCid(cid) { return S.myteam.cards.find(c => c.cid === cid) || null; }
  function cardHtml(card, extra) {
    const p = cardPlayer(card); if (!p) return '';
    const ov = cardOvr(card); const r = D.rarityOf(ov); const t = D.TEAM_BY_ABBR[p.team];
    return `<div class="pcard ${extra && extra.slot !== undefined ? 'inslot' : ''}" style="--rc:${r.color}" ${extra && extra.attrs ? extra.attrs : ''}>
      <div class="top"><span class="ov">${ov}</span><span class="ps">${p.pos}</span></div>
      <div class="nm">${esc(p.name)}</div>
      <div class="tm"><span>${t ? t.abbr : ''}${p.star ? ' ★' : ''}</span><span class="lvl">Lv.${card.lvl}</span></div>
      <div class="rar">${r.name}</div>
      ${extra && extra.slot !== undefined ? `<span class="slotbadge">${extra.slot + 1}번</span>` : ''}
    </div>`;
  }

  function renderMyTeam() {
    initMyTeam();
    const mt = S.myteam; const el = $('#view-myteam');
    const tab = S.mtTab || 'packs';
    if (S.mtSlot === undefined) S.mtSlot = 0;
    if (!S.mtOpp) S.mtOpp = pick(D.TEAMS.filter(t => t.abbr !== 'GSW')).abbr;
    if (!S.mtDiff) S.mtDiff = 'pro';
    el.innerHTML = `
      <div class="page-head"><button class="back-btn" data-back="1" type="button">← 홈</button><h1>🃏 MyTEAM · 카드 수집</h1><p>VC로 팩을 열어 선수 카드를 모으고, 5인 스타팅 라인업으로 경기를 뛰면 카드가 XP를 얻어 레벨업(OVR 상승)합니다.</p></div>
      <div class="card" style="display:flex;gap:16px;flex-wrap:wrap;align-items:center">
        <div><div class="small muted">보유 VC</div><b style="font-size:20px;color:var(--acc2)">${fmt(S.vc)}</b></div>
        <div><div class="small muted">컬렉션</div><b style="font-size:20px">${mt.cards.length}장</b></div>
        <div><div class="small muted">전적</div><b style="font-size:20px">${mt.wins || 0}승 ${(mt.games || 0) - (mt.wins || 0)}패</b></div>
        <div><div class="small muted">연 팩</div><b style="font-size:20px">${mt.packs || 0}개</b></div>
        <div style="margin-left:auto" class="seg"><button type="button" data-mttab="packs" class="${tab === 'packs' ? 'on' : ''}">팩 오픈</button><button type="button" data-mttab="lineup" class="${tab === 'lineup' ? 'on' : ''}">라인업 · 컬렉션</button></div>
      </div>
      ${tab === 'packs' ? mtPacksHtml() : mtLineupHtml()}`;
    el.querySelectorAll('[data-back]').forEach(b => b.addEventListener('click', () => APP.setView('home')));
    el.querySelectorAll('[data-mttab]').forEach(b => b.addEventListener('click', () => { S.mtTab = b.dataset.mttab; renderMyTeam(); SFX.ui(); }));
    if (tab === 'packs') {
      el.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => openPack(b.dataset.open)));
    } else {
      el.querySelectorAll('[data-slot]').forEach(b => b.addEventListener('click', () => { S.mtSlot = parseInt(b.dataset.slot, 10); renderMyTeam(); }));
      el.querySelectorAll('[data-cid]').forEach(b => b.addEventListener('click', () => {
        const cid = b.dataset.cid;
        const mt2 = S.myteam;
        if (mt2.lineup.includes(cid)) { APP.toastGlobal('이미 라인업에 있는 카드입니다'); return; }
        mt2.lineup[S.mtSlot] = cid;
        for (let i = 1; i <= 5; i++) { const s = (S.mtSlot + i) % 5; if (!mt2.lineup[s]) { S.mtSlot = s; break; } }
        save(K.team, mt2); SFX.ui(); renderMyTeam();
      }));
      const auto = $('#mtAuto'); if (auto) auto.addEventListener('click', () => {
        const best = S.myteam.cards.slice().sort((a, b) => cardOvr(b) - cardOvr(a)).slice(0, 5).map(c => c.cid);
        while (best.length < 5) best.push(null);
        S.myteam.lineup = best; save(K.team, S.myteam); S.mtSlot = 0; renderMyTeam(); APP.toastGlobal('최고 OVR 5장으로 자동 편성');
      });
      const clr = $('#mtClear'); if (clr) clr.addEventListener('click', () => { S.myteam.lineup[S.mtSlot] = null; save(K.team, S.myteam); renderMyTeam(); });
      const opp = $('#mtOpp'); if (opp) opp.addEventListener('change', e => { S.mtOpp = e.target.value; });
      const df = $('#mtDiff'); if (df) df.addEventListener('change', e => { S.mtDiff = e.target.value; });
      const st = $('#mtStart'); if (st) st.addEventListener('click', () => { SFX.init(); SFX.good(); startMyTeamGame(); });
    }
  }
  function mtPacksHtml() {
    return `<div class="sec"><h2>팩 상점 <small>등급: 에메랄드 → 사파이어 → 루비 → 자수정 → 다이아몬드 → 갤럭시 오팔</small></h2>
      <div class="packs">${PACKS.map(p => `<div class="pack" style="--pc:${p.color}">
        <div class="pico">${p.ico}</div><h3>${esc(p.name)}</h3><div class="pdesc">${esc(p.desc)}</div>
        <button class="btn blk pbtn" data-open="${p.key}" type="button" ${S.vc < p.price ? 'disabled' : ''}>${fmt(p.price)} VC로 열기</button>
        <div class="odds">에메랄드 ${p.w.emerald}% · 사파이어 ${p.w.sapphire}% · 루비 ${p.w.ruby}%<br>자수정 ${p.w.amethyst}% · 다이아몬드 ${p.w.diamond}% · 오팔 ${p.w.opal}%${p.guarantee ? '<br><b style="color:var(--acc2)">자수정 이상 1장 보장</b>' : ''}</div>
      </div>`).join('')}</div>
      <p class="small muted" style="margin-top:10px">VC가 부족하면 Play Now·MyCAREER·MyTEAM 경기로 VC를 버세요. 카드 XP는 경기 후 자동 지급되며, 레벨이 오를 때마다 OVR이 +1 됩니다(최대 99).</p>
      </div>`;
  }
  function mtLineupHtml() {
    const mt = S.myteam;
    const cardLine = mt.lineup.map((cid, i) => { const c = cid ? cardByCid(cid) : null; const p = c ? cardPlayer(c) : null; return `<button class="slot ${S.mtSlot === i ? 'on' : ''}" data-slot="${i}" type="button"><small>스타팅 ${i + 1}</small>${p ? `<b>${esc(p.name)}</b><span>${p.pos} · OVR ${cardOvr(c)}</span>` : '<b class="muted">비어 있음</b><span class="muted">카드를 선택</span>'}</button>`; }).join('');
    const full = mt.lineup.length === 5 && mt.lineup.every(Boolean);
    const sorted = mt.cards.slice().sort((a, b) => cardOvr(b) - cardOvr(a));
    return `<div class="sec"><h2>스타팅 라인업 <small>슬롯을 누른 뒤 아래 카드를 눌러 배정 · 현재 ${mt.lineup.filter(Boolean).length}/5</small></h2>
      <div class="lineup">${cardLine}</div>
      <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <button class="btn ghost sm" id="mtAuto" type="button">⚡ 자동 편성</button>
        <button class="btn ghost sm" id="mtClear" type="button">선택 슬롯 비우기</button>
        <div class="field" style="min-width:180px"><label>상대 팀</label><select id="mtOpp">${D.TEAMS.map(t => `<option value="${t.abbr}" ${S.mtOpp === t.abbr ? 'selected' : ''}>${t.abbr} ${t.city} ${t.name} (${t.ovr})</option>`).join('')}</select></div>
        <div class="field" style="min-width:130px"><label>난이도</label><select id="mtDiff">${D.DIFFICULTIES.map(d => `<option value="${d.key}" ${S.mtDiff === d.key ? 'selected' : ''}>${d.name}</option>`).join('')}</select></div>
        <button class="btn lg" id="mtStart" type="button" ${full ? '' : 'disabled'}>🏀 라인업으로 경기 시작</button>
      </div>
      ${full ? '' : '<p class="small muted" style="margin-top:8px">5개 슬롯을 모두 채워야 경기를 시작할 수 있습니다.</p>'}
      </div>
      <div class="sec"><h2>컬렉션 <small>${mt.cards.length}장 · 클릭해서 선택한 슬롯(${S.mtSlot + 1}번)에 배정</small></h2>
      <div class="cards">${sorted.map(c => cardHtml(c, { attrs: `data-cid="${c.cid}"`, slot: mt.lineup.indexOf(c.cid) >= 0 ? mt.lineup.indexOf(c.cid) : undefined })).join('')}</div>
      </div>`;
  }
  function openPack(key) {
    const pack = PACKS.find(p => p.key === key); if (!pack) return;
    if (!APP.spendVC(pack.price)) { APP.toastGlobal('VC가 부족합니다'); SFX.bad(); return; }
    const draws = [];
    for (let i = 0; i < pack.count; i++) {
      let rk = pickWeighted(pack.w);
      if (i === 0 && pack.guarantee) {
        const gi = RAR_ORDER.indexOf(pack.guarantee);
        if (RAR_ORDER.indexOf(rk) < gi) {
          // re-roll among amethyst+ by their weights
          const w2 = {}; for (const k of RAR_ORDER.slice(gi)) w2[k] = pack.w[k] || 0.5;
          rk = pickWeighted(w2);
        }
      }
      let pool = cardsOfRarity(rk); if (!pool.length) pool = D.PLAYERS;
      draws.push(pick(pool));
    }
    SFX.good();
    const reveal = draws.map(p => { const r = D.rarityOf(p.ovr); return `<div class="reveal" style="--rc:${r.color}"><div class="ov">${p.ovr}</div><div class="rr">${r.name}</div><div class="nm">${esc(p.name)}</div><div class="small muted">${p.pos} · ${p.team}</div></div>`; }).join('');
    APP.modal('✨ ' + esc(pack.name) + ' 개봉!', `<div class="pack-modal"><div class="reveal-row">${reveal}</div></div>`,
      '<button class="btn" id="pkDone" type="button">컬렉션에 추가</button>', null, { noDismiss: true });
    $('#pkDone').addEventListener('click', () => {
      draws.forEach(p => S.myteam.cards.push({ cid: newCid(), pid: p.id, lvl: 0, xp: 0 }));
      S.myteam.packs = (S.myteam.packs || 0) + 1;
      const empty = S.myteam.lineup.indexOf(null);
      if (empty >= 0 && S.myteam.lineup.filter(Boolean).length < 5) S.myteam.lineup[empty] = S.myteam.cards[S.myteam.cards.length - 1].cid;
      save(K.team, S.myteam);
      APP.closeModal(); renderMyTeam(); SFX.ui();
    });
  }
  function buildMyTeamCfg() {
    const mt = S.myteam;
    const entries = mt.lineup.map((cid, i) => { const c = cardByCid(cid); const p = cardPlayer(c); const ov = cardOvr(c); return { i, cid, c, p, ov, pos: p.pos }; });
    const sorted = entries.slice().sort((a, b) => (POS_ORDER[a.pos] - POS_ORDER[b.pos]) || (b.ov - a.ov));
    const players = sorted.map(e => ({ name: e.p.name, ovr: e.ov, pos: e.p.pos, attrs: D.makeAttrs(e.ov, e.p.pos, 4242 + e.p.id.length * 7 + e.ov, e.p.name), number: undefined }));
    const fillerPos = ['PG', 'SG', 'SF', 'PF', 'C'];
    for (let i = 0; i < 5; i++) players.push({ name: '벤치 ' + (i + 1), ovr: 68, pos: fillerPos[i], attrs: D.makeAttrs(68, fillerPos[i], 888 + i) });
    const home = { abbr: 'MYT', name: '마이 팀', colors: { c1: '#c9a227', c2: '#f3e3a3' }, ovr: Math.round(sorted.reduce((s, e) => s + e.ov, 0) / 5), players };
    const opp = D.TEAM_BY_ABBR[S.mtOpp] || D.TEAMS[0];
    return {
      mode: 'myteam', returnView: 'myteam', home, away: APP.toGameTeam(opp), court: 'today', quarterMinutes: 2, difficulty: S.mtDiff || 'pro',
      meta: { lineupCids: sorted.map(e => e.cid) }, label: 'MyTEAM vs ' + opp.abbr
    };
  }
  function startMyTeamGame() { const cfg = buildMyTeamCfg(); cfg.rebuild = () => buildMyTeamCfg(); APP.startGame(cfg); }

  // ════════════════════════════ MyNBA ════════════════════════════
  function teamStr(abbr) {
    const m = S.mynba;
    if (m && abbr === m.team && m.roster && m.roster.length) {
      const top = m.roster.slice().sort((a, b) => b.ovr - a.ovr).slice(0, 5);
      return top.reduce((s, p) => s + p.ovr, 0) / top.length;
    }
    return (D.TEAM_BY_ABBR[abbr] || { ovr: 80 }).ovr;
  }
  function simScore(a, b, homeAdv) {
    const pa = 0.5 + (a - b) * 0.022 + (homeAdv ? 0.035 : 0);
    const aw = Math.random() < pa;
    const base = Math.round(102 + rnd(0, 12) + (a + b - 166) * 0.3);
    let sa = base + (aw ? Math.round(rnd(1, 9)) : Math.round(rnd(-7, 3)));
    let sb = base + (aw ? Math.round(rnd(-7, 3)) : Math.round(rnd(1, 9)));
    if (sa === sb) sa += aw ? 2 : -2;
    return { a: sa, b: sb, aw };
  }
  function genSchedule(me) {
    const others = D.TEAMS.filter(t => t.abbr !== me).map(t => t.abbr);
    const sch = [];
    others.forEach(o => { sch.push({ opp: o, home: true }, { opp: o, home: false }); });
    while (sch.length < 82) sch.push({ opp: pick(others), home: Math.random() < 0.5 });
    for (let i = sch.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = sch[i]; sch[i] = sch[j]; sch[j] = t; }
    return sch.slice(0, 82);
  }
  function nbaInit(abbr) {
    const t = D.TEAM_BY_ABBR[abbr];
    const roster = t.roster.slice(0, 10).map(p => ({ pid: p.id, name: p.name, ovr: p.ovr, pos: p.pos }));
    const standings = {}; D.TEAMS.forEach(x => standings[x.abbr] = { w: 0, l: 0 });
    S.mynba = { team: abbr, season: 1, day: 0, wins: 0, losses: 0, standings, schedule: genSchedule(abbr), results: [], phase: 'regular', roster, offers: [], prospects: null, playoffs: null, champion: null, log: [] };
    save(K.nba, S.mynba);
  }
  function pct(rec) { const g = rec.w + rec.l; return g ? rec.w / g : 0; }
  function confTeams(conf) { return D.TEAMS.filter(t => t.conf === conf).map(t => t.abbr).sort((a, b) => pct(S.mynba.standings[b]) - pct(S.mynba.standings[a]) || teamStr(b) - teamStr(a)); }
  function startPlayoffs() {
    const m = S.mynba;
    const mk = arr => [[arr[0], arr[7]], [arr[3], arr[4]], [arr[2], arr[5]], [arr[1], arr[6]]].map(([a, b]) => ({ a, b, wa: 0, wb: 0, winner: null }));
    const east = confTeams('E'), west = confTeams('W');
    m.playoffs = { rounds: [[...mk(east), ...mk(west)]], champion: null };
    m.phase = 'playoffs'; m.day = 82; save(K.nba, m);
  }
  function simSeries(s) {
    while (!s.winner) {
      const p = 0.5 + (teamStr(s.a) - teamStr(s.b)) * 0.02;
      if (Math.random() < p) { s.wa++; if (s.wa >= 4) s.winner = s.a; } else { s.wb++; if (s.wb >= 4) s.winner = s.b; }
    }
  }
  function simPlayoffRound() {
    const m = S.mynba; if (!m || !m.playoffs) return;
    const rounds = m.playoffs.rounds; const cur = rounds[rounds.length - 1];
    cur.forEach(s => { if (!s.winner) simSeries(s); });
    if (cur.every(s => s.winner)) {
      if (cur.length === 1) { m.playoffs.champion = cur[0].winner; m.champion = cur[0].winner; m.phase = 'draft'; m.prospects = genProspects(); save(K.nba, m); SFX.good(); return; }
      const next = [];
      for (let i = 0; i < cur.length; i += 2) next.push({ a: cur[i].winner, b: cur[i + 1].winner, wa: 0, wb: 0, winner: null });
      rounds.push(next);
    }
    save(K.nba, m);
  }
  function genProspects() {
    const F = ['제이든', '마커스', '타일러', '데빈', '카메론', '조던', '코너', '브라이스', '리암', '에반', '데이먼', '오마리', '잭슨', '앤서니', '로건'];
    const L = ['카터', '브룩스', '헤이스', '콜먼', '월리스', '그레이엄', '리드', '그린', '터너', '포스터', '레이놀즈', '파커', '웨스트', '보이드', '스톤'];
    const arr = [];
    for (let i = 0; i < 8; i++) {
      const ovr = Math.round(rnd(72, 84)); const pos = pick(D.POS_LIST);
      arr.push({ id: 'd' + S.mynba.season + '-' + i, name: pick(F) + ' ' + pick(L), pos, ovr, pot: ovr >= 82 ? 'A+' : ovr >= 79 ? 'A' : ovr >= 76 ? 'B+' : 'B' });
    }
    arr.sort((a, b) => b.ovr - a.ovr);
    return arr;
  }
  function simUserGame() {
    const m = S.mynba; if (m.phase !== 'regular' || m.day >= m.schedule.length) return;
    const g = m.schedule[m.day];
    const userHome = !g.home; // g.home = opponent is home
    const r = simScore(teamStr(m.team), teamStr(g.opp), g.home);
    const w = r.aw;
    m.wins += w ? 1 : 0; m.losses += w ? 0 : 1;
    m.standings[m.team].w += w ? 1 : 0; m.standings[m.team].l += w ? 0 : 1;
    m.standings[g.opp].w += w ? 0 : 1; m.standings[g.opp].l += w ? 1 : 0;
    m.results.unshift({ opp: g.opp, w, me: r.a, them: r.b, home: userHome, day: m.day + 1 });
    if (m.results.length > 12) m.results.length = 12;
    // other games
    const rest = D.TEAMS.map(t => t.abbr).filter(a => a !== m.team && a !== g.opp);
    for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = rest[i]; rest[i] = rest[j]; rest[j] = t; }
    for (let i = 0; i + 1 < rest.length; i += 2) {
      const a = rest[i], b = rest[i + 1];
      const rr = simScore(teamStr(a), teamStr(b), true);
      m.standings[a].w += rr.aw ? 1 : 0; m.standings[a].l += rr.aw ? 0 : 1;
      m.standings[b].w += rr.aw ? 0 : 1; m.standings[b].l += rr.aw ? 1 : 0;
    }
    m.day++;
    if (m.day >= 82) startPlayoffs(); else save(K.nba, m);
  }
  function genOffers() {
    const m = S.mynba;
    const offers = [];
    const minePool = m.roster.slice(2, 10);
    const others = D.TEAMS.filter(t => t.abbr !== m.team);
    let tries = 0;
    while (offers.length < 3 && tries++ < 60) {
      const other = pick(others);
      const give = pick(other.roster.slice(2, 9));
      // plausible value: user player within ±5 OVR, not already in another offer
      const cands = minePool.filter(p => Math.abs(p.ovr - give.ovr) <= 5 && !offers.some(o => o.take.pid === p.pid));
      if (!cands.length) continue;
      const take = pick(cands);
      offers.push({ id: 'o' + Date.now().toString(36) + offers.length, from: other.abbr, give: { pid: give.id, name: give.name, ovr: give.ovr, pos: give.pos }, take: { pid: take.pid, name: take.name, ovr: take.ovr, pos: take.pos }, diff: give.ovr - take.ovr });
    }
    m.offers = offers; save(K.nba, m);
  }
  function acceptOffer(id) {
    const m = S.mynba; const o = m.offers.find(x => x.id === id); if (!o) return;
    const idx = m.roster.findIndex(p => p.pid === o.take.pid); if (idx < 0) return;
    const before = m.roster[idx].ovr;
    m.roster[idx] = { pid: o.give.pid, name: o.give.name, ovr: o.give.ovr, pos: o.give.pos };
    m.offers = m.offers.filter(x => x.id !== id);
    save(K.nba, m); SFX.good();
    APP.toastGlobal('트레이드 성사: ' + o.take.name + ' → ' + o.give.name + ' (' + (o.give.ovr - before >= 0 ? '+' : '') + (o.give.ovr - before) + ' OVR)');
  }
  function draftPick(i) {
    const m = S.mynba; const pr = m.prospects && m.prospects[i]; if (!pr) return;
    m.roster.push({ pid: pr.id, name: pr.name, ovr: pr.ovr, pos: pr.pos });
    m.roster.sort((a, b) => b.ovr - a.ovr); m.roster = m.roster.slice(0, 10);
    m.log.unshift('S' + m.season + ' 드래프트: ' + pr.name + ' (' + pr.pos + ', OVR ' + pr.ovr + ', POT ' + pr.pot + ') 지명');
    // next season
    m.season++; m.day = 0; m.wins = 0; m.losses = 0; m.results = [];
    D.TEAMS.forEach(x => m.standings[x.abbr] = { w: 0, l: 0 });
    m.schedule = genSchedule(m.team); m.phase = 'regular'; m.prospects = null; m.playoffs = null; m.offers = [];
    save(K.nba, m); SFX.good(); APP.toastGlobal('새 시즌 시작 — ' + pr.name + ' 입단!');
  }

  function renderMyNBA() {
    const el = $('#view-myteam'); // not used
    const root = $('#view-mynba');
    if (!S.mynba) {
      root.innerHTML = `<div class="page-head"><button class="back-btn" data-back="1" type="button">← 홈</button><h1>📋 MyNBA · 구단 운영</h1><p>30개 팀 중 단장(GM)으로 운영할 팀을 고르세요. 정규시즌 82경기 시뮬레이션 · 순위표 · 트레이드 · 드래프트 · 플레이오프 토너먼트를 진행합니다.</p></div>
        <div class="conf-tabs"><button type="button" data-mconf="E" class="${(S.nbaConf || 'E') === 'E' ? 'on' : ''}">동부</button><button type="button" data-mconf="W" class="${S.nbaConf === 'W' ? 'on' : ''}">서부</button></div>
        <div class="team-grid">${D.TEAMS.filter(t => t.conf === (S.nbaConf || 'E')).map(t => `<button class="tchip" data-gm="${t.abbr}" style="--c1:${t.c1}" type="button"><b>${t.abbr}</b><span>${esc(t.city)} ${esc(t.name)}</span><i>${t.ovr}</i></button>`).join('')}</div>`;
      root.querySelectorAll('[data-back]').forEach(b => b.addEventListener('click', () => APP.setView('home')));
      root.querySelectorAll('[data-mconf]').forEach(b => b.addEventListener('click', () => { S.nbaConf = b.dataset.mconf; renderMyNBA(); }));
      root.querySelectorAll('[data-gm]').forEach(b => b.addEventListener('click', () => {
        nbaInit(b.dataset.gm); SFX.good(); APP.toastGlobal(D.TEAM_BY_ABBR[b.dataset.gm].city + ' ' + D.TEAM_BY_ABBR[b.dataset.gm].name + ' 단장 취임!'); renderMyNBA();
      }));
      return;
    }
    const m = S.mynba; const t = D.TEAM_BY_ABBR[m.team];
    const phaseName = { regular: '정규시즌', playoffs: '플레이오프', draft: '드래프트' }[m.phase] || m.phase;
    const next = m.phase === 'regular' && m.schedule[m.day] ? m.schedule[m.day] : null;
    const sortedResults = m.results;
    const standHtml = conf => {
      const arr = confTeams(conf);
      return `<div class="table-wrap"><table class="tbl"><thead><tr><th>#</th><th>팀</th><th class="num">승</th><th class="num">패</th><th class="num">승률</th><th class="num">OVR</th></tr></thead><tbody>${arr.map((ab, i) => {
        const rec = m.standings[ab], tt = D.TEAM_BY_ABBR[ab];
        return `<tr class="${ab === m.team ? 'me' : ''} ${i >= 8 ? 'cut' : ''}"><td>${i + 1}</td><td>${ab} ${esc(tt.name)}</td><td class="num">${rec.w}</td><td class="num">${rec.l}</td><td class="num">${pct(rec).toFixed(3).slice(1)}</td><td class="num">${Math.round(teamStr(ab))}</td></tr>`;
      }).join('')}</tbody></table></div>`;
    };
    let bracketHtml = '';
    if (m.playoffs) {
      const rn = ['1라운드', '컨퍼런스 세미파이널', '컨퍼런스 파이널', 'NBA 파이널'];
      bracketHtml = `<div class="sec"><h2>플레이오프 토너먼트 <small>${m.playoffs.champion ? '🏆 우승: ' + m.playoffs.champion : '7전 4선승제'}</small></h2>
        <div class="bracket">${m.playoffs.rounds.map((rd, ri) => `<div class="brd-col"><h4>${rn[ri] || ('라운드 ' + (ri + 1))}</h4><div class="brd-grid ${rd.length >= 4 ? 'two' : ''}">${rd.map(s => `<div class="series ${s.a === m.team || s.b === m.team ? 'me' : ''}"><div class="${s.winner === s.a ? 'w' : 'l'}">${s.a} <span>${s.wa}</span></div><div class="${s.winner === s.b ? 'w' : 'l'}">${s.b} <span>${s.wb}</span></div></div>`).join('')}</div></div>`).join('')}</div></div>`;
    }
    let draftHtml = '';
    if (m.phase === 'draft' && m.prospects) {
      draftHtml = `<div class="sec"><h2>드래프트 유망주 픽 <small>한 명을 지명하면 다음 시즌 로스터에 합류합니다</small></h2>
        <div class="grid g2">${m.prospects.map((p, i) => `<div class="offer"><div class="side"><b>${esc(p.name)}</b><span class="badge">${p.pos}</span><span class="badge o">OVR ${p.ovr}</span><span class="badge g">POT ${p.pot}</span></div><button class="btn sm" data-draft="${i}" type="button">지명</button></div>`).join('')}</div></div>`;
    }
    root.innerHTML = `
      <div class="page-head"><button class="back-btn" data-back="1" type="button">← 홈</button><h1>📋 MyNBA · ${esc(t.city)} ${esc(t.name)}</h1><p>단장 모드 — 시즌 시뮬레이션, 순위표, 트레이드, 드래프트, 플레이오프를 직접 운영하세요.</p></div>
      <div class="card">
        <div style="display:flex;gap:18px;flex-wrap:wrap;align-items:center">
          <div style="width:56px;height:56px;border-radius:14px;display:grid;place-items:center;font-weight:900;font-size:17px;background:linear-gradient(145deg, ${t.c1}, ${t.c2});color:#fff;text-shadow:0 1px 3px rgba(0,0,0,.6)">${t.abbr}</div>
          <div><div class="small muted">시즌 ${m.season} · ${phaseName}</div><b style="font-size:22px">${m.wins}승 ${m.losses}패</b> <span class="small muted">(팀 OVR ${Math.round(teamStr(m.team))})</span></div>
          ${next ? `<div><div class="small muted">다음 경기</div><b style="font-size:15px">${next.home ? '@ ' : 'vs '}${next.opp} ${esc(D.TEAM_BY_ABBR[next.opp].name)}</b> <span class="small muted">(${m.day + 1}/82)</span></div>` : ''}
          ${m.champion ? `<div><div class="small muted">지난 시즌 우승</div><b style="font-size:15px">🏆 ${m.champion}</b></div>` : ''}
        </div>
        <div style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap">
          ${m.phase === 'regular' ? `<button class="btn" id="nbNext" type="button">▶ 다음 경기</button><button class="btn ghost" id="nbTen" type="button">⏩ 10경기</button><button class="btn ghost" id="nbAll" type="button">⏭ 정규시즌 끝까지</button><button class="btn ghost" id="nbOffers" type="button">🔁 트레이드 제안 받기</button>` : ''}
          ${m.phase === 'playoffs' ? `<button class="btn" id="nbRound" type="button">▶ 다음 라운드 진행</button><button class="btn ghost" id="nbToEnd" type="button">⏭ 결승까지</button>` : ''}
          <button class="btn danger sm" id="nbReset" type="button">새로 시작</button>
        </div>
      </div>
      ${m.offers && m.offers.length ? `<div class="sec"><h2>트레이드 제안 <small>수락하면 즉시 로스터가 바뀝니다</small></h2><div class="grid" style="gap:8px">${m.offers.map(o => `<div class="offer"><div class="side"><span class="badge">${o.from} 제안</span><b>${esc(o.give.name)}</b><span class="badge o">OVR ${o.give.ovr} · ${o.give.pos}</span><span class="muted">↔</span><b>${esc(o.take.name)}</b><span class="badge">OVR ${o.take.ovr} · ${o.take.pos}</span></div><div style="display:flex;gap:6px"><button class="btn sm good" data-accept="${o.id}" type="button">수락</button><button class="btn sm ghost" data-decline="${o.id}" type="button">거절</button></div></div>`).join('')}</div></div>` : ''}
      ${draftHtml}
      ${bracketHtml}
      ${sortedResults.length ? `<div class="sec"><h2>최근 경기</h2><div class="grid" style="gap:6px">${sortedResults.slice(0, 5).map(r => `<div class="offer" style="padding:8px 12px"><div class="side"><span class="badge ${r.w ? 'g' : 'r'}">${r.w ? '승' : '패'}</span><b>${r.home ? 'vs' : '@'} ${r.opp}</b><span class="muted">${esc(D.TEAM_BY_ABBR[r.opp].name)}</span></div><b>${r.me} : ${r.them}</b></div>`).join('')}</div></div>` : ''}
      <div class="sec"><h2>순위표</h2><div class="grid g2"><div><h3 style="font-size:13px;margin:0 0 6px;color:var(--mut)">동부 컨퍼런스</h3>${standHtml('E')}</div><div><h3 style="font-size:13px;margin:0 0 6px;color:var(--mut)">서부 컨퍼런스</h3>${standHtml('W')}</div></div></div>
      <div class="sec"><h2>로스터 <small>${m.roster.length}명</small></h2><div class="table-wrap"><table class="tbl"><thead><tr><th>선수</th><th>포지션</th><th class="num">OVR</th></tr></thead><tbody>${m.roster.slice().sort((a, b) => b.ovr - a.ovr).map(p => `<tr><td>${esc(p.name)}</td><td>${p.pos}</td><td class="num"><b>${p.ovr}</b></td></tr>`).join('')}</tbody></table></div></div>`;
    root.querySelectorAll('[data-back]').forEach(b => b.addEventListener('click', () => APP.setView('home')));
    const on = (id, fn) => { const e = $(id); if (e) e.addEventListener('click', fn); };
    on('#nbNext', () => { simUserGame(); renderMyNBA(); });
    on('#nbTen', () => { for (let i = 0; i < 10 && S.mynba.phase === 'regular'; i++) simUserGame(); renderMyNBA(); });
    on('#nbAll', () => { let guard = 0; while (S.mynba.phase === 'regular' && guard++ < 200) simUserGame(); renderMyNBA(); });
    on('#nbOffers', () => { genOffers(); renderMyNBA(); });
    on('#nbRound', () => { simPlayoffRound(); renderMyNBA(); });
    on('#nbToEnd', () => { let guard = 0; while (S.mynba.phase === 'playoffs' && guard++ < 20) simPlayoffRound(); renderMyNBA(); });
    on('#nbReset', () => { S.mynba = null; try { localStorage.removeItem(K.nba); } catch (e) { } renderMyNBA(); });
    root.querySelectorAll('[data-accept]').forEach(b => b.addEventListener('click', () => { acceptOffer(b.dataset.accept); renderMyNBA(); }));
    root.querySelectorAll('[data-decline]').forEach(b => b.addEventListener('click', () => { S.mynba.offers = S.mynba.offers.filter(x => x.id !== b.dataset.decline); save(K.nba, S.mynba); renderMyNBA(); }));
    root.querySelectorAll('[data-draft]').forEach(b => b.addEventListener('click', () => { draftPick(parseInt(b.dataset.draft, 10)); renderMyNBA(); }));
  }

  // ════════════════════════════ GUIDE ════════════════════════════
  const TABS = [['intro', '입문 순서'], ['buttons', '버튼 대응표'], ['controls', '조작 요약'], ['pnr', '픽앤롤 4단계'], ['mistakes', '초보 실수'], ['changes', '2K27 변경점'], ['rules', 'NBA 룰'], ['proplay', 'ProPLAY'], ['facescan', '페이스 스캔'], ['codex', '30팀 도감']];
  function renderGuide() {
    const el = $('#view-guide'); const tab = S.guideTab || 'intro';
    el.innerHTML = `<div class="page-head"><button class="back-btn" data-back="1" type="button">← 홈</button><h1>📖 2K27 가이드 &amp; 정보 허브</h1><p>처음 시작하는 분들을 위한 입문 순서부터 조작·전술·규칙·도감까지 한곳에 정리했습니다.</p></div>
      <div class="tabs">${TABS.map(([k, n]) => `<button type="button" data-gtab="${k}" class="${tab === k ? 'on' : ''}">${n}</button>`).join('')}</div>
      <div class="guide-panel" id="guidePanel">${guidePanelHtml(tab)}</div>`;
    el.querySelectorAll('[data-back]').forEach(b => b.addEventListener('click', () => APP.setView('home')));
    el.querySelectorAll('[data-gtab]').forEach(b => b.addEventListener('click', () => { S.guideTab = b.dataset.gtab; renderGuide(); SFX.ui(); }));
  }
  function guidePanelHtml(tab) {
    const G = D.GUIDE;
    if (tab === 'intro') {
      return `<h2>${esc(G.intro.title)}</h2>${G.intro.steps.map(s => `<div class="gstep"><div class="n">${s[0]}</div><div><b>${esc(s[1])}</b><span>${esc(s[2])}</span></div></div>`).join('')}`;
    }
    if (tab === 'buttons') {
      return `<h2>${esc(G.buttons.title)}</h2><div class="table-wrap"><table class="gtable"><thead><tr>${G.buttons.cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${G.buttons.rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    }
    if (tab === 'controls') {
      return `<h2>${esc(G.controls.title)}</h2><h3 style="font-size:14px;color:var(--acc2);margin:6px 0 6px">🏀 공격</h3><table class="gtable"><tbody>${G.controls.offense.map(r => `<tr><td style="width:120px">${esc(r[0])}</td><td>${esc(r[1])}</td></tr>`).join('')}</tbody></table>
        <h3 style="font-size:14px;color:var(--acc2);margin:16px 0 6px">🛡️ 수비</h3><table class="gtable"><tbody>${G.controls.defense.map(r => `<tr><td style="width:120px">${esc(r[0])}</td><td>${esc(r[1])}</td></tr>`).join('')}</tbody></table>`;
    }
    if (tab === 'pnr') {
      return `<h2>${esc(G.pnr.title)}</h2>${G.pnr.steps.map(s => `<div class="gstep"><div class="n">${s[0][0]}</div><div><b>${esc(s[0])}</b><span>${esc(s[1])}</span></div></div>`).join('')}`;
    }
    if (tab === 'mistakes') return `<h2>${esc(G.mistakes.title)}</h2><ul class="glist">${G.mistakes.items.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
    if (tab === 'changes') return `<h2>${esc(G.changes.title)}</h2><ul class="glist">${G.changes.items.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
    if (tab === 'rules') return `<h2>${esc(G.rules.title)}</h2><ul class="glist">${G.rules.items.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
    if (tab === 'proplay') return `<h2>${esc(G.proplay.title)}</h2><ul class="glist">${G.proplay.items.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
    if (tab === 'facescan') return `<h2>${esc(G.facescan.title)}</h2>${G.facescan.steps.map(s => `<div class="gstep"><div class="n">${s[0]}</div><div><b>${esc(s[1])}</b><span>${esc(s[2])}</span></div></div>`).join('')}`;
    if (tab === 'codex') {
      return `<h2>30팀 능력치 도감 <small style="font-weight:400;font-size:12px;color:var(--mut)">2026년 12월 말 로스터 · 주요 선수 능력치</small></h2><div class="codex">${D.TEAMS.map(t => `<div class="cc" style="--c1:${t.c1};--c2:${t.c2}"><div class="h"><b>${t.abbr}</b><span>${esc(t.city)} ${esc(t.name)} · ${t.conf === 'E' ? '동부' : '서부'}</span><i>${t.ovr}</i></div><ul>${t.starters.map(p => `<li><em>${p.pos}</em>${esc(p.name)}<b>${p.ovr}</b></li>`).join('')}</ul></div>`).join('')}</div>`;
    }
    return '';
  }

  APP.modes = { career: renderCareer, myteam: renderMyTeam, mynba: renderMyNBA, guide: renderGuide };
})(window);
