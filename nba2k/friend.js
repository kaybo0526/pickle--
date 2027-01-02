/* NBA 2K27 Web v2.0.0 — friend.js : 친구 대전 (FRIEND MATCH) window
 * Firebase RTDB (nba2k/room/*) 기반 실시간 1:1 대전 + 같은 브라우저 두 창용 로컬(BroadcastChannel) 테스트 모드.
 * 호스트 권한(authoritative): 게스트는 입력(inp)을 보내고, 호스트가 시뮬레이션해 스냅샷(st)을 약 18Hz로 브로드캐스트,
 * 게스트는 스냅샷을 보간해 렌더링한다.
 */
(function (global) {
  'use strict';
  const APP = global.NBA2K_APP; const D = APP.D, S = APP.S, SFX = APP.SFX;
  const { $, $$, esc, save, load, clamp } = APP;
  const DB_URL = 'https://seotda-3458e-default-rtdb.asia-southeast1.firebasedatabase.app/';
  const ROOT = 'nba2k/room';
  const SNAP_MS = 55;   // ~18Hz
  const INP_MS = 80;    // ~12.5Hz + 즉시 전송

  const F = {
    phase: 'lobby',           // lobby | room
    transport: 'firebase',    // firebase | local
    room: null, role: null,   // host | guest
    nick: load(APP.K.nick, '') || '',
    team: null, ready: false,
    cfg: Object.assign({ quarters: 4, subs: true }, load('nba2k27_friend_cfg_v1', {}) || {}),
    meta: { host: null, guest: null, state: null, cfg: null },
    server: { state: 'checking', msg: '' },
    err: '',
    copyMsg: '',
    joinCode: '',
    // runtime
    fbDb: null, fbApp: null, fbListeners: [], fbDiscon: [],
    lc: null, lcStore: {}, lcListeners: {}, lcOwn: {},
    lcMeta: null,
    snapTimer: 0, inpTimer: 0,
    evq: [], frame: 0, lastInpSeq: 0, inpSeq: 0, inActs: [], joy: { x: 0, y: 0 }, lastInpSent: 0,
    snaps: [], lastSnapF: 0, chan: null
  };

  // ───────────────────────── helpers ─────────────────────────
  function myNick() { return (F.nick || '').trim() || '플레이어'; }
  function teamOf(abbr) { return D.TEAM_BY_ABBR[abbr] || D.TEAMS[0]; }
  function randomGuestTeam(avoid) {
    const pool = D.TEAMS.filter(t => t.abbr !== avoid); return pool[Math.floor(Math.random() * pool.length)].abbr;
  }
  function genCode() { return String(1000 + Math.floor(Math.random() * 9000)); }
  // v3.0.0: 나의 카드 팀(선발 라인업·카드 능력치)을 메타에 실어 친구와 대전한다
  function myMetaInfo() {
    const tm = APP.myGameTeam();
    return { nick: myNick(), team: (tm && tm.abbr) || APP.myTeamAbbr() || 'LAL', teamName: tm ? tm.name : '', teamOvr: tm ? tm.ovr : 0, roster: tm ? tm.players : [], tactics: global.NBA2K_CARD ? global.NBA2K_CARD.tacticsOf() : null, ready: false, present: true, ts: Date.now() };
  }
  function teamFromMeta(meta) {
    if (meta && meta.roster && meta.roster.length) {
      const t = teamOf(meta.team);
      return { abbr: t.abbr, name: meta.teamName || (t.city + ' ' + t.name), colors: { c1: t.c1, c2: t.c2 }, ovr: meta.teamOvr || 0, players: meta.roster.slice() };
    }
    return APP.toGameTeam(teamOf(meta && meta.team));
  }
  function setErr(msg) { F.err = msg || ''; updateRoomUI(); }
  function errHtml() {
    if (!F.err) return '';
    return `<div class="ft-err on"><b>⚠ ${esc(F.err.split('\n')[0])}</b>${F.err.indexOf('\n') >= 0 ? '<div class="small" style="margin-top:4px;white-space:pre-line">' + esc(F.err.split('\n').slice(1).join('\n')) + '</div>' : ''}</div>`;
  }
  const PERM_MSG = 'Firebase 실시간 서버(RTDB)의 `nba2k/` 경로 쓰기 권한이 없습니다 (Permission denied).\n' +
    '읽기는 되지만 쓰기가 막혀 있어 방을 만들 수 없습니다. 현재 보안 규칙이 seotda/* · survival/* 만 쓰기를 허용하고 있기 때문입니다. Firebase 콘솔 → Realtime Database → 규칙에서 기존 규칙을 유지한 채\n"nba2k": { ".read": true, ".write": true } 를 추가해 게시하면 친구와 실제 대전이 됩니다.\n지금은 연결 방식을 "같은 기기 로컬(테스트)"로 바꿔 브라우저 두 창에서 대전 흐름을 확인할 수 있습니다.';

  // ───────────────────────── server probe ─────────────────────────
  async function probeServer() {
    if (F.probing) return;
    F.probing = true;
    if (F.server.state !== 'denied') F.server = { state: 'checking', msg: '' };
    try {
      const res = await fetch(DB_URL + 'nba2k/ping.json?ts=' + Date.now(), { cache: 'no-store', method: 'GET' });
      const txt = await res.text();
      if (txt.indexOf('Permission denied') >= 0 || res.status === 401 || res.status === 403) {
        F.server = { state: 'denied', msg: 'Firebase RTDB `nba2k/` 읽기 권한 없음 (Permission denied)' };
      } else if (!res.ok) {
        F.server = { state: 'error', msg: '서버 응답 오류 HTTP ' + res.status };
      } else {
        // read is allowed → probe write permission on a tiny key, then remove it
        let wres = null;
        try {
          wres = await fetch(DB_URL + 'nba2k/ping.json', { method: 'PUT', body: JSON.stringify({ t: Date.now() }), cache: 'no-store' });
        } catch (e) { wres = null; }
        const wtxt = wres ? await wres.text() : '';
        if (!wres || wtxt.indexOf('Permission denied') >= 0 || wres.status === 401 || wres.status === 403) {
          F.server = { state: 'denied', msg: 'Firebase RTDB `nba2k/` 쓰기 권한 없음 (Permission denied)' };
        } else {
          try { await fetch(DB_URL + 'nba2k/ping.json', { method: 'DELETE', cache: 'no-store' }); } catch (e) { }
          F.server = { state: 'ok', msg: '실시간 서버 연결 가능 (읽기·쓰기 OK)' };
        }
      }
    } catch (e) { F.server = { state: 'offline', msg: '서버에 연결할 수 없습니다 (오프라인)' }; }
    F.probing = false;
    updateRoomUI();
  }

  // ───────────────────────── transports ─────────────────────────
  function fbInit() {
    try {
      const fb = global.firebase; if (!fb || !fb.database) return false;
      if (!F.fbApp) F.fbApp = (fb.apps && fb.apps.length) ? fb.apps[0] : fb.initializeApp({ databaseURL: DB_URL });
      F.fbDb = fb.database(F.fbApp);
      return true;
    } catch (e) { return false; }
  }
  function localChan() {
    if (F.lc) return F.lc;
    try {
      F.chan = new BroadcastChannel('nba2k-room-local');
      F.lc = { store: {} };
      F.chan.onmessage = e => {
        const m = e.data || {};
        if (m.sender === F.tabId) return;
        if (m.type === 'hello') { // late joiner: reply with a snapshot of what we have
          if (F.phase === 'room' && F.role) { /* only host persists */ }
          if (F.role === 'host' && F.phase === 'room') {
            const send = {};
            for (const k in F.lcOwn) { if (k.indexOf('meta/') === 0) send[k] = F.lcOwn[k]; }
            F.chan.postMessage({ type: 'store', sender: F.tabId, val: send });
          }
        } else if (m.type === 'store') {
          const v = m.val || {};
          for (const k in v) localDeliver(k, v[k]);
        } else if (m.type === 'set') {
          localDeliver(m.path, m.val);
        } else if (m.type === 'rm') {
          localDeliver(m.path, null);
        } else if (m.type === 'rmroom') {
          localDeliver('meta/host', null); localDeliver('meta/guest', null); localDeliver('meta/state', null);
        }
      };
    } catch (e) { F.chan = null; }
    F.lc = F.lc || { store: {} };
    return F.lc;
  }
  F.tabId = 't' + Math.random().toString(36).slice(2, 9);
  function localDeliver(path, val) {
    if (!F.chan) return;
    if (path === '') { localDeliver('meta/host', null); localDeliver('meta/guest', null); localDeliver('meta/state', null); return; }
    if (F.lcStore[path] === val) return;
    if (val === null || val === undefined) delete F.lcStore[path]; else F.lcStore[path] = val;
    const cbs = F.lcListeners[path];
    if (cbs) cbs.forEach(cb => { try { cb(val === undefined ? null : val); } catch (e) { console.warn(e); } });
  }

  function fullPath(path) { return ROOT + '/' + F.room + (path ? '/' + path : ''); }
  const T = {
    set(path, val) {
      if (F.transport === 'local') { localChan(); F.lcOwn[path] = val; if (F.chan) F.chan.postMessage({ type: 'set', sender: F.tabId, path, val }); localDeliver(path, val); return Promise.resolve(); }
      try {
        const ref = F.fbDb.ref(fullPath(path));
        return ref.set(val).catch(e => { onDbErr(e); throw e; });
      } catch (e) { onDbErr(e); return Promise.reject(e); }
    },
    get(path) {
      if (F.transport === 'local'){ localChan(); if (F.chan) F.chan.postMessage({ type: 'hello', sender: F.tabId }); return new Promise(r => setTimeout(() => r(F.lcStore[path] === undefined ? null : F.lcStore[path]), 140)); }
      try {
        const ref = F.fbDb.ref(fullPath(path));
        return ref.once('value').then(s => s.val()).catch(e => { onDbErr(e); return null; });
      } catch (e) { onDbErr(e); return Promise.resolve(null); }
    },
    on(path, cb) {
      if (F.transport === 'local') {
        localChan();
        (F.lcListeners[path] = F.lcListeners[path] || []).push(cb);
        if (F.lcStore[path] !== undefined) setTimeout(() => cb(F.lcStore[path]), 0);
        return;
      }
      try {
        const ref = F.fbDb.ref(fullPath(path));
        const h = ref.on('value', s => cb(s.val()), e => onDbErr(e));
        F.fbListeners.push({ ref, h, event: 'value' });
      } catch (e) { onDbErr(e); }
    },
    onDisconnectRemove(path) {
      if (F.transport === 'local') { F.lcOwn[path] = undefined; if (F.chan) F.chan.postMessage({ type: 'rm', sender: F.tabId, path }); return; }
      try { const ref = F.fbDb.ref(fullPath(path)); const p = ref.onDisconnect().remove(); if (p && p.catch) p.catch(() => { }); F.fbDiscon.push(ref); } catch (e) { }
    },
    removeRoom() {
      if (F.transport === 'local') { if (F.chan) F.chan.postMessage({ type: 'rmroom', sender: F.tabId }); return Promise.resolve(); }
      try { return F.fbDb.ref(fullPath('')).remove().catch(() => { }); } catch (e) { return Promise.resolve(); }
    },
    cleanup() {
      if (F.snapTimer) { clearInterval(F.snapTimer); F.snapTimer = 0; }
      if (F.inpTimer) { clearInterval(F.inpTimer); F.inpTimer = 0; }
      F.fbListeners.forEach(l => { try { l.ref.off(l.event, l.h); } catch (e) { } });
      F.fbListeners = [];
      F.fbDiscon.forEach(r => { try { r.onDisconnect().cancel(); } catch (e) { } });
      F.fbDiscon = [];
      F.lcListeners = {};
      if (F.lc) F.lcOwn = {};
    }
  };
  function onDbErr(e) {
    const msg = String((e && (e.message || e.code)) || e || '');
    if (/permission/i.test(msg)) { F.err = PERM_MSG; F.server = { state: 'denied', msg: 'Permission denied' }; }
    else F.err = '서버 오류: ' + msg;
    updateRoomUI();
  }

  // ───────────────────────── window render ─────────────────────────
  function renderWindow() {
    const el = $('#view-friend'); if (!el) return;
    if (!F.nick && global.NBA2K_ACCT && global.NBA2K_ACCT.me && global.NBA2K_ACCT.me()) { F.nick = global.NBA2K_ACCT.me().nick; try { save(APP.K.nick, F.nick); } catch (e) { } }
    const tab = F.phase === 'room' ? roomHtml() : lobbyHtml();
    el.innerHTML = `
      <div class="win-head">
        <div><div class="kick">FRIEND MATCH · 친구와 매치</div><h1>친구와 매치</h1><p>4자리 방 코드로 친구와 1:1 실시간 대전. <b>나의 팀</b>(선발 라인업·카드 능력치)으로 호스트가 방을 만들고, 친구가 코드로 참가해 양쪽 모두 <b>준비</b>를 누른 뒤 호스트가 경기를 시작합니다.</p></div>
        <div class="ft-status ${F.server.state === 'denied' ? 'bad' : (F.server.state === 'ok' ? 'good' : '')}" id="ftStatus">${esc(F.server.msg || '서버 상태 확인 중…')}</div>
      </div>
      ${tab}`;
    bindWindow();
    if (global.NBA2K_ACCT) { const box = $('#acctCardBody'); if (box) global.NBA2K_ACCT.bindSocial(box); }
    if (F.phase === 'lobby' && global.NBA2K_FREC) { try { global.NBA2K_FREC.bindLobby(el, () => { if (S.view === 'friend' && F.phase === 'lobby') renderWindow(); }); } catch (e) { console.warn('frec', e); } }
    updateRoomUI();
    if (F.phase === 'lobby') probeServer();
  }

  function noticeHtml() {
    const st = F.server;
    if (st.state === 'denied') return `<div class="ft-err on"><b>⚠ 실시간 서버(Firebase RTDB)의 nba2k/ 경로 쓰기 권한이 없습니다 (Permission denied)</b>
          <div class="small" style="margin-top:6px;white-space:pre-line">읽기는 되지만 쓰기가 막혀 있어 방을 만들 수 없습니다. 현재 보안 규칙은 seotda/* · survival/* 만 쓰기를 허용하고 있습니다.
Firebase 콘솔 → Realtime Database → 규칙에 기존 규칙을 유지한 채 "nba2k": { ".read": true, ".write": true } 를 추가해 게시하면 친구와 실제 대전이 됩니다.
지금은 연결 방식을 "같은 기기 로컬(테스트)"로 바꿔 브라우저 두 창에서 대전 흐름을 확인할 수 있습니다.</div></div>`;
    if (st.state === 'offline') return `<div class="ft-err on"><b>⚠ 서버에 연결할 수 없습니다 (오프라인)</b><div class="small" style="margin-top:4px">네트워크를 확인하거나 "같은 기기 로컬(테스트)"로 두 창에서 확인하세요.</div></div>`;
    return '';
  }
  function lobbyHtml() {
    return `
      <div id="ftNotice">${noticeHtml()}</div>
      <div class="ft-grid">
        <div class="card">
          <h3>1 · 닉네임</h3>
          <div class="field"><input type="text" id="ftNick" maxlength="12" placeholder="닉네임 (최대 12자)" value="${esc(F.nick)}"></div>
          <h3 style="margin-top:16px">2 · 연결 방식</h3>
          <div class="seg" id="ftTrans">
            <button type="button" data-tr="firebase" class="${F.transport === 'firebase' ? 'on' : ''}">🌐 실시간 서버 (Firebase)</button>
            <button type="button" data-tr="local" class="${F.transport === 'local' ? 'on' : ''}">🧪 같은 기기 로컬 (테스트)</button>
          </div>
          <p class="small muted" style="margin-top:8px">${F.transport === 'firebase'
        ? 'Firebase Realtime Database(seotda-3458e · asia-southeast1)의 <code>nba2k/room/*</code> 경로만 사용합니다. seotda·survival 데이터는 건드리지 않습니다.'
        : '같은 브라우저에서 두 창(탭)을 띄워 방 만들기 / 코드로 참가를 양쪽에서 진행하는 로컬 테스트 모드입니다. 실제 인터넷 대전은 아닙니다.'}</p>
        </div>
        <div class="card">
          <h3>3-A · 방 만들기 (호스트)</h3>
          <p class="small muted">4자리 방 코드가 발급됩니다. 친구에게 코드를 알려주세요.</p>
          <button class="btn lg blk" id="ftCreate" type="button">🏠 방 만들기</button>
        </div>
        <div class="card">
          <h3>3-B · 코드로 참가 (게스트)</h3>
          <p class="small muted">호스트에게 받은 4~6자리 방 코드를 입력하세요.</p>
          <div class="field"><input type="text" id="ftCode" inputmode="numeric" maxlength="6" placeholder="예: 4821" value="${esc(F.joinCode)}"></div>
          <button class="btn lg blk" id="ftJoin" type="button">➡️ 참가하기</button>
        </div>
      </div>
      <div id="ftErrWrap">${errHtml()}</div>
      <div class="card ft-acct">
        <h3>👤 계정 · 친구 <small class="muted" style="font-weight:400;font-size:11.5px">로그인 후 친구에게 방을 초대하거나 친구 방에 바로 참가</small></h3>
        <div id="acctCardBody">${global.NBA2K_ACCT ? global.NBA2K_ACCT.friendListHtml() : ''}</div>
      </div>
      <div id="frecWrap">${global.NBA2K_FREC ? global.NBA2K_FREC.lobbySectionsHtml() : ''}</div>
      <div class="card ft-help">
        <h3>친구 대전 진행 순서</h3>
        <div class="ft-steps">
          <div><b>1</b><span>호스트가 <b>방 만들기</b> → 4자리 코드 발급</span></div>
          <div><b>2</b><span>게스트가 코드 입력 후 <b>참가하기</b></span></div>
          <div><b>3</b><span>대기실에서 양쪽이 <b>나의 팀</b>으로 <b>준비</b></span></div>
          <div><b>4</b><span>호스트가 <b>경기 시작</b> → 실시간 1:1 대전</span></div>
        </div>
        <p class="small muted" style="margin-top:8px">조작: 게스트도 호스트와 동일한 키(또는 모바일 4버튼·조이스틱)로 내 팀을 조작합니다. 호스트가 시뮬레이션을 담당하고 게스트 화면은 약 18Hz 스냅샷을 부드럽게 보간해 그립니다.</p>
      </div>`;
  }

  function teamOptionsHtml(sel, disableAbbr) {
    return D.TEAMS.map(t => `<option value="${t.abbr}" ${sel === t.abbr ? 'selected' : ''} ${disableAbbr === t.abbr ? 'disabled' : ''}>[${t.conf}] ${t.abbr} ${esc(t.city)} ${esc(t.name)} (${t.ovr})</option>`).join('');
  }
  function cfgView() {
    if (F.role === 'guest' && F.meta.cfg) return Object.assign({ quarters: 4, subs: true }, F.meta.cfg);
    return F.cfg;
  }
  function pushCfg() {
    if (F.role !== 'host' || !F.room) return;
    const base = Object.assign({}, F.meta.cfg || {}, { court: 'today', quarterMinutes: 2, difficulty: 'pro', quarters: F.cfg.quarters, subs: !!F.cfg.subs });
    if (!base.homeAbbr && F.meta.host) base.homeAbbr = F.meta.host.team;
    if (!base.awayAbbr && F.meta.guest) base.awayAbbr = F.meta.guest.team;
    F.meta.cfg = base;
    try { T.set('meta/cfg', base); } catch (e) { }
  }
  function roomHtml() {
    const cv = cfgView();
    const isHost = F.role === 'host';
    return `
      <div class="ft-room">
        <div class="room-code card">
          <div>
            <div class="small muted">방 코드</div>
            <div class="code-big" id="ftRoomCode">${esc(F.room || '----')}</div>
          </div>
          <button class="btn sm" id="ftCopy" type="button">📋 코드 복사</button>
          <span id="ftCopyMsg" class="small">${esc(F.copyMsg)}</span>
        </div>
        <div class="ft-slots">
          <div class="card slot" id="ftSlotHost" style="--c1:${D.TEAM_BY_ABBR[(F.meta.host && F.meta.host.team) || (F.team || 'LAL')].c1}"></div>
          <div class="vs">VS</div>
          <div class="card slot" id="ftSlotGuest"></div>
        </div>
        <div class="card ft-settings">
          <h3>⚙️ 경기 설정 <small class="muted" style="font-weight:400;font-size:11.5px">${isHost ? '호스트가 정하면 게스트 화면에도 동일하게 적용됩니다' : '호스트가 설정한 값을 그대로 적용합니다'}</small></h3>
          <div class="ft-set-row"><span>쿼터 수</span><div class="seg" id="ftQuarters">${[1, 2, 3, 4].map(n => `<button type="button" data-fq="${n}" class="${Number(cv.quarters) === n ? 'on' : ''}" ${isHost ? '' : 'disabled'}>${n}쿼터</button>`).join('')}</div></div>
          <div class="ft-set-row"><span>선수 교체</span><div class="seg" id="ftSubs"><button type="button" data-fs="1" class="${cv.subs !== false ? 'on' : ''}" ${isHost ? '' : 'disabled'}>ON</button><button type="button" data-fs="0" class="${cv.subs === false ? 'on' : ''}" ${isHost ? '' : 'disabled'}>OFF</button></div></div>
          <p class="small muted" style="margin:6px 0 0">쿼터당 <b>100원</b> 보상 (경기 종료 시 진행한 쿼터만큼 지급)${cv.subs === false ? ' · 선수 교체 OFF: 쿼터 사이 자동 교체 없음(6반칙 퇴장 때만 교체)' : ' · 선수 교체 ON: 쿼터 사이 지친 선수를 벤치 선수로 자동 교체'}</p>
        </div>
        <div class="ft-room-actions">
          <button class="btn lg ${F.ready ? 'good' : ''}" id="ftReady" type="button">${F.ready ? '✅ 준비 완료 (취소)' : '준비'}</button>
          <button class="btn lg good" id="ftStart" type="button" disabled>🏀 경기 시작</button>
          <button class="btn ghost" id="ftLeave" type="button">방 나가기</button>
        </div>
        <p class="small muted" id="ftWaitMsg"></p>
        <div id="ftErrWrap">${errHtml()}</div>
      </div>`;
  }

  function slotHtml(who, meta) {
    const isMe = F.role === who;
    const label = who === 'host' ? '호스트 (HOST)' : '게스트 (GUEST)';
    if (!meta) {
      return `<div class="sl-head"><span class="badge">${label}</span>${isMe ? '' : '<span class="badge g">나</span>'}</div>
        <div class="sl-wait">${who === 'guest' ? '친구가 코드로 참가하길 기다리는 중…' : '호스트를 기다리는 중…'}</div>`;
    }
    const t = teamOf(meta.team);
    const nameList = (meta.roster || []).slice(0, 5).map(p => esc(p.name) + ' ' + p.ovr).join(' · ');
    return `<div class="sl-head"><span class="badge">${label}</span>${isMe ? '<span class="badge g">나</span>' : ''}<span class="badge ${meta.ready ? 'g' : ''}">${meta.ready ? '준비 완료' : '대기 중'}</span></div>
      <div class="sl-team" style="--c1:${t.c1};--c2:${t.c2}">${global.NBA2K_CARD ? global.NBA2K_CARD.logoHtml(t.abbr, 46) : `<div class="ab">${esc(t.abbr)}</div>`}<div><b>${esc(meta.nick || '플레이어')}</b><span>${esc(meta.teamName || (t.city + ' ' + t.name))} · 카드 팀 OVR ${meta.teamOvr || t.ovr}</span></div></div>
      <div class="small muted sl-roster">${nameList ? '선발: ' + nameList : '나의 팀 선발 라인업으로 출전'}</div>`;
  }

  function updateRoomUI() {
    if (S.view !== 'friend') return;
    const stat0 = $('#ftStatus');
    if (stat0) { stat0.textContent = F.server.msg || '서버 상태 확인 중…'; stat0.className = 'ft-status ' + (F.server.state === 'denied' ? 'bad' : (F.server.state === 'ok' ? 'good' : '')); }
    const nt = $('#ftNotice'); if (nt) nt.innerHTML = noticeHtml();
    const ew0 = $('#ftErrWrap'); if (ew0 && F.phase !== 'room') ew0.innerHTML = errHtml();
    if (F.phase !== 'room') return;
    const sh = $('#ftSlotHost'), sg = $('#ftSlotGuest'); if (!sh || !sg) return;
    const hostView = F.meta.host || (F.role === 'host' ? { nick: myNick(), team: F.team, ready: F.ready } : null);
    const guestView = F.meta.guest || (F.role === 'guest' ? { nick: myNick(), team: F.team, ready: F.ready } : null);
    sh.innerHTML = slotHtml('host', hostView);
    sg.innerHTML = slotHtml('guest', guestView);
    const mm = hostView ? hostView.team : null, gm = guestView ? guestView.team : null;
    sh.style.setProperty('--c1', (mm ? teamOf(mm).c1 : '#2c3442'));
    sg.style.setProperty('--c1', (gm ? teamOf(gm).c1 : '#2c3442'));
    const rb = $('#ftReady'); if (rb) { rb.textContent = F.ready ? '✅ 준비 완료 (취소)' : '준비'; rb.classList.toggle('good', F.ready); }
    const stb = $('#ftStart');
    if (stb) {
      const other = F.role === 'host' ? guestView : hostView;
      const mine = F.role === 'host' ? hostView : guestView;
      const canStart = F.role === 'host' && !!other && !!mine && !!other.ready && !!mine.ready;
      stb.style.display = F.role === 'host' ? '' : 'none';
      stb.disabled = !canStart;
      const wm = $('#ftWaitMsg');
      if (wm) {
        if (F.role === 'host') {
          wm.textContent = !other ? '게스트가 참가하길 기다리는 중…' : (!other.ready || !mine.ready ? '양쪽 모두 준비를 누르면 경기를 시작할 수 있습니다.' : '준비 완료! 경기 시작을 누르세요.');
        } else {
          wm.textContent = F.ready ? '준비 완료 — 호스트가 경기를 시작하길 기다리는 중…' : '준비를 누르면 호스트가 경기를 시작할 수 있습니다.';
        }
      }
    }
    const ew = $('#ftErrWrap'); if (ew) ew.innerHTML = errHtml();
    const stat = $('#ftStatus');
    if (stat) { stat.textContent = F.server.msg || ''; stat.className = 'ft-status ' + (F.server.state === 'denied' ? 'bad' : (F.server.state === 'ok' ? 'good' : '')); }
    const cm = $('#ftCopyMsg'); if (cm) cm.textContent = F.copyMsg;
  }

  function bindWindow() {
    const nick = $('#ftNick');
    if (nick) nick.addEventListener('input', e => { F.nick = e.target.value.slice(0, 12); save(APP.K.nick, F.nick); });
    $$('#ftTrans [data-tr]').forEach(b => b.addEventListener('click', () => { F.transport = b.dataset.tr; F.err = ''; SFX.ui(); renderWindow(); }));
    const cr = $('#ftCreate'); if (cr) cr.addEventListener('click', () => { SFX.init(); SFX.good(); createRoom(); });
    const jn = $('#ftJoin'); if (jn) jn.addEventListener('click', () => { SFX.init(); SFX.ui(); F.joinCode = ($('#ftCode').value || '').trim(); joinRoom(); });
    const codeIn = $('#ftCode'); if (codeIn) codeIn.addEventListener('input', e => { F.joinCode = e.target.value.replace(/[^0-9]/g, '').slice(0, 6); e.target.value = F.joinCode; });
    const cp = $('#ftCopy'); if (cp) cp.addEventListener('click', copyCode);
    const rd = $('#ftReady'); if (rd) rd.addEventListener('click', toggleReady);
    const stt = $('#ftStart'); if (stt) stt.addEventListener('click', hostStartGame);
    const lv = $('#ftLeave'); if (lv) lv.addEventListener('click', leaveRoom);
    $$('#ftQuarters [data-fq]').forEach(b => b.addEventListener('click', () => {
      if (F.role !== 'host') return; SFX.ui(); F.cfg.quarters = Number(b.dataset.fq) || 4; save('nba2k27_friend_cfg_v1', F.cfg); pushCfg(); renderWindow();
    }));
    $$('#ftSubs [data-fs]').forEach(b => b.addEventListener('click', () => {
      if (F.role !== 'host') return; SFX.ui(); F.cfg.subs = b.dataset.fs === '1'; save('nba2k27_friend_cfg_v1', F.cfg); pushCfg(); renderWindow();
    }));
  }

  function copyCode() {
    const code = String(F.room || '');
    const done = () => { F.copyMsg = '복사됨!'; updateRoomUI(); setTimeout(() => { F.copyMsg = ''; updateRoomUI(); }, 1800); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(code).then(done).catch(() => fallbackCopy(code, done));
    } else fallbackCopy(code, done);
  }
  function fallbackCopy(txt, done) {
    try {
      const ta = document.createElement('textarea'); ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); document.execCommand('copy'); document.body.removeChild(ta); done();
    } catch (e) { F.copyMsg = '복사 실패 — 코드: ' + txt; updateRoomUI(); }
  }

  // ───────────────────────── room lifecycle ─────────────────────────
  async function createRoom() {
    F.err = ''; F.copyMsg = '';
    const nick = myNick();
    if (F.transport === 'firebase') { if (!fbInit()) { setErr('Firebase SDK를 불러오지 못했습니다 (vendor 파일 확인)'); return; } }
    T.cleanup();
    let code = genCode();
    if (F.transport === 'firebase') {
      for (let i = 0; i < 5; i++) {
        try { const s = await F.fbDb.ref(ROOT + '/' + code + '/meta').once('value'); const v = s.val(); if (!v || !v.host || (Date.now() - (v.host.ts || 0) > 6 * 3600 * 1000)) break; } catch (e) { break; }
        code = genCode();
      }
    }
    F.room = code; F.role = 'host'; F.ready = false;
    F.team = APP.myTeamAbbr();
    const hostMeta = Object.assign(myMetaInfo(), { nick, ready: false });
    F.meta = { host: hostMeta, guest: null, state: 'lobby', cfg: null };
    F.phase = 'room';
    // pre-bind listeners BEFORE source render
    T.onDisconnectRemove('');  // 호스트가 창을 닫으면 방 전체 정리
    T.on('meta/guest', v => { onGuestMeta(v); });
    try {
      await T.set('meta/host', F.meta.host);
      await T.set('meta/state', 'lobby');
      F.err = '';
    } catch (e) { F.phase = 'lobby'; F.role = null; F.room = null; updateRoomUI(); if (!F.err) setErr(PERM_MSG); return; }
    pushCfg();
    SFX.good(); renderWindow();
    if (global.NBA2K_ACCT) { try { global.NBA2K_ACCT.publishRoom(F.room); } catch (e) { } }
  }
  function joinByCode(code) {
    F.joinCode = String(code || '');
    if (F.phase === 'room') leaveRoom(true);
    joinRoom();
  }

  async function joinRoom() {
    F.err = ''; F.copyMsg = '';
    const code = (F.joinCode || '').trim();
    if (!/^\d{4,6}$/.test(code)) { setErr('4~6자리 숫자 방 코드를 입력하세요.'); return; }
    if (F.transport === 'firebase') { if (!fbInit()) { setErr('Firebase SDK를 불러오지 못했습니다'); return; } }
    T.cleanup();
    F.room = code; F.role = 'guest'; F.ready = false; F.meta = { host: null, guest: null, state: null, cfg: null };
    const hostMeta = await T.get('meta/host');
    if (!hostMeta) { F.room = null; F.role = null; setErr('방을 찾을 수 없습니다 — 코드(' + code + ')를 확인하세요.'); return; }
    const stt = await T.get('meta/state');
    if (stt === 'playing') { F.room = null; F.role = null; setErr('이미 경기가 시작된 방입니다. 새 방 코드를 받으세요.'); return; }
    F.meta.host = hostMeta;
    F.team = APP.myTeamAbbr();
    const guestMeta = Object.assign(myMetaInfo(), { nick: myNick(), ready: false });
    F.meta.guest = guestMeta;
    F.phase = 'room';
    T.onDisconnectRemove('meta/guest');
    T.on('meta/host', v => { onHostMeta(v); });
    T.on('meta/state', v => { F.meta.state = v; onStateChange(v); });
    T.on('meta/cfg', v => { F.meta.cfg = v; if (F.phase === 'room' && !S.game) renderWindow(); });
    T.on('st', v => onSnap(v));
    T.on('res', v => onRes(v));
    try { await T.set('meta/guest', guestMeta); }
    catch (e) { F.phase = 'lobby'; F.role = null; F.room = null; updateRoomUI(); if (!F.err) setErr(PERM_MSG); return; }
    SFX.good(); renderWindow();
  }

  function onGuestMeta(v) {
    F.meta.guest = v && v.present !== false ? v : null;
    if (!F.meta.guest && S.friendRole === 'host' && S.game && S.game.remote) {
      S.game.disableRemote();
      APP.toastGlobal('상대 연결이 끊겼습니다 — AI가 대신 조작합니다');
    }
    updateRoomUI();
  }
  function onHostMeta(v) {
    F.meta.host = v && v.present !== false ? v : null;
    if (!F.meta.host && F.phase === 'room') {
      APP.toastGlobal('호스트가 방을 나갔습니다');
      if (S.friendRole === 'guest') { cleanupToLobby('호스트가 나갔습니다'); return; }
      leaveRoom(true);
      return;
    }
    updateRoomUI();
  }
  function onStateChange(v) {
    if (F.role === 'guest' && v === 'playing' && F.phase === 'room' && !S.game) guestStartGame();
    if (F.role === 'guest' && v === 'ended' && S.game && S.friendRole === 'guest') {
      // host ended; result usually arrives via res
    }
    updateRoomUI();
  }

  function toggleReady() {
    if (!F.role) return;
    F.ready = !F.ready; SFX.ui();
    const my = Object.assign(myMetaInfo(), { nick: myNick(), ready: F.ready });
    F.meta[F.role] = my;
    T.set('meta/' + F.role, my);
    updateRoomUI();
  }

  function leaveRoom(silent) {
    if (S.game && S.friendRole) { try { leaveFromGame(); } catch (e) { } }
    if (F.role === 'guest' && F.room) { try { T.set('meta/guest', null); } catch (e) { } }
    if (F.role === 'host' && F.room) { try { T.removeRoom(); } catch (e) { } }
    T.cleanup();
    if (F.room && global.NBA2K_ACCT) { try { global.NBA2K_ACCT.publishRoom(null); } catch (e) { } }
    F.phase = 'lobby'; F.role = null; F.room = null; F.ready = false; F.meta = { host: null, guest: null, state: null, cfg: null };
    F.snaps = []; F.lastSnapF = 0; F.evq = [];
    S.friendRole = null;
    if (!silent) SFX.ui();
    if (S.view === 'friend') renderWindow();
  }
  function cleanupToLobby(msg) {
    T.cleanup(); F.phase = 'lobby'; F.role = null; F.room = null; F.ready = false;
    F.meta = { host: null, guest: null, state: null, cfg: null }; F.snaps = []; S.friendRole = null;
    if (S.game) { APP.quitGame(); }
    if (msg) APP.toastGlobal(msg);
  }

  // ───────────────────────── host: start & simulate ─────────────────────────
  function hostStartGame() {
    if (F.role !== 'host' || !F.meta.guest || !F.meta.host) return;
    if (!F.meta.guest.ready || !F.meta.host.ready) return;
    F.err = '';
    const hostAbbr = F.meta.host.team, guestAbbr = F.meta.guest.team;
    const cfg = { homeAbbr: hostAbbr, awayAbbr: guestAbbr, court: 'today', quarterMinutes: 2, difficulty: 'pro', quarters: Number(F.cfg.quarters) || 4, subs: F.cfg.subs !== false, hostNick: F.meta.host.nick, guestNick: F.meta.guest.nick };
    SFX.good();
    const home = teamFromMeta(F.meta.host);
    const away = teamFromMeta(F.meta.guest);
    const finfo = { myNick: F.meta.host.nick, oppNick: F.meta.guest.nick };
    const gcfg = {
      mode: 'friend', friend: true, remote: true, returnView: 'friend', home, away, court: cfg.court, quarterMinutes: cfg.quarterMinutes, difficulty: cfg.difficulty,
      quarters: cfg.quarters, subs: cfg.subs,
      tactics: global.NBA2K_CARD ? global.NBA2K_CARD.tacticsOf() : null,
      tacticsAway: (F.meta.guest && F.meta.guest.tactics) || null,
      label: '친구 대전 · ' + (cfg.hostNick || '호스트') + ' vs ' + (cfg.guestNick || '게스트') + ' · ' + cfg.quarters + '쿼터' + (cfg.subs ? ' · 교체 ON' : ' · 교체 OFF'),
      friendInfo: finfo, onStart: hostSetupNet
    };
    S.friendRole = 'host';
    APP.startGame(gcfg);
    // cfg 를 먼저 쓰고 state 를 켠다 (게스트가 cfg 를 읽을 수 있도록)
    Promise.resolve(T.set('meta/cfg', cfg)).then(() => T.set('meta/state', 'playing')).catch(() => { });
  }

  function flagsOf(p) {
    let f = 0;
    if (p.hasBall) f |= 1; if (p.handsUp) f |= 2; if (p.tight) f |= 4; if (p.sprinting) f |= 8;
    if (p.charge) f |= 16; if (p.jumpT > 0) f |= 32; if (p.stun > 0.15) f |= 64; if (p.postUp) f |= 128;
    // v2.2.0: motion details for the guest's 3D players
    if (p.stealT > 0) f |= 256; if (p.gathered) f |= 512; if (p.spinT > 0) f |= 1024; if (p.stepbackT > 0.1) f |= 2048; if (p.moveT > 0 && p.moveKind === 'cross') f |= 4096; if (p.catchT > 0) f |= 8192; if (p.followT > 0.05) f |= 16384;
    return f;
  }
  const STYPES = ['three', 'mid', 'layup', 'dunk', 'floater', 'ft'], FTPH = ['setup', 'ready', 'flight', 'result']; let evId = 0;
  const pid = (g, p) => (p.side === 'home' ? 0 : 5) + p.slot; const r2 = v => Math.round(v * 100) / 100;
  function actionSnap(g) { // shot / pass / free throw / inbound in progress → lets the guest play the same animation
    const b = g.ball, o = {}; if (b.shot) { const s = b.shot; s._id = s._id || ++evId; o.sh = [s._id, pid(g, s.p), STYPES.indexOf(s.type), s.make ? 1 : 0, r2(s.t), r2(s.dur), r2(s.sx), r2(s.sy), s.oop ? 1 : 0]; }
    if (b.state === 'pass' && b.pass) { const q = b.pass; q._id = q._id || ++evId; o.ps = [q._id, pid(g, q.from), pid(g, q.to), q.lob ? 1 : 0, r2(q.t), r2(q.dur), q.lob ? r2(q.tx) : 0, q.lob ? r2(q.ty) : 0]; }
    if (g.state === 'ft' && g.ft) { const f = g.ft; o.ft = [pid(g, f.shooter), FTPH.indexOf(f.phase), r2(f.t), f.made ? 1 : 0, f.left, f.total, f.charge ? r2(f.charge.m) : -1, f.lastMade ? 1 : 0]; }
    if (g.state === 'inbound' && g.inbounder) o.ib = [pid(g, g.inbounder), g.inbReady ? 1 : 0]; o.cu = g.cutN || 0; return o;
  }
  function buildSnap(g) {
    const pl = [];
    const push = p => pl.push([Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10, Math.round((p.z || 0) * 10) / 10, Math.round((p.fx || 1) * 100) / 100, Math.round((p.fy || 0) * 100) / 100, flagsOf(p)]);
    for (const p of g.home) push(p);
    for (const p of g.away) push(p);
    let chg = null;
    const cp = g.ctrlP;
    if (cp && cp.charge && !cp.charge.ai) chg = [0, cp.slot, Math.round(cp.charge.m * 100) / 100, Math.round(cp.charge.g * 100) / 100, Math.round(cp.charge.win * 1000) / 1000];
    else if (g.remote && g.remote.ctrlP && g.remote.ctrlP.charge && !g.remote.ctrlP.charge.ai) {
      const rp = g.remote.ctrlP; chg = [1, rp.slot, Math.round(rp.charge.m * 100) / 100, Math.round(rp.charge.g * 100) / 100, Math.round(rp.charge.win * 1000) / 1000];
    }
    return {
      f: ++F.frame, ts: Date.now(), q: g.quarter, c: Math.round(Math.max(0, g.clock) * 10) / 10, sc: Math.round(Math.max(0, g.shotClock) * 10) / 10,
      s: [g.score.home, g.score.away], st: g.state, p: g.poss === 'home' ? 0 : 1, tf: [g.teamFouls.home, g.teamFouls.away],
      pl, b: [Math.round(g.ball.x * 100) / 100, Math.round(g.ball.y * 100) / 100, Math.round(g.ball.z * 100) / 100],
      rc: g.remote ? g.remote.slot : 0, chg,
      to: [Math.round(g.takeover.shoot), Math.round(g.takeover.finish), Math.round(g.takeover.play), Math.round(g.takeover.def), Math.round(g.takeover.reb)],
      ta: Math.round(g.takeoverActive * 10) / 10, tk: g.takeoverKind,
      toA: [Math.round(g.takeoverAway.shoot), Math.round(g.takeoverAway.finish), Math.round(g.takeoverAway.play), Math.round(g.takeoverAway.def), Math.round(g.takeoverAway.reb)],
      taA: Math.round(g.takeoverActiveAway * 10) / 10, tkA: g.takeoverKindAway, ev: F.evq.splice(0, 8), ax: actionSnap(g)
    };
  }
  function hostSetupNet(g) {
    F.frame = 0; F.evq = []; F.lastInpSeq = 0;
    // capture events for guest
    const origEmit = g.emit.bind(g);
    g.emit = function (ev) { if (ev && ev.type !== 'end' && ev.type !== 'pause') { if (F.evq.length < 40) F.evq.push(ev); } return origEmit(ev); };
    T.on('inp', v => {
      if (!v || !g.remote) return;
      if (v.seq <= F.lastInpSeq) return;
      F.lastInpSeq = v.seq;
      g.remoteSetJoy(v.jx || 0, v.jy || 0);
      if (v.b) g.remoteSetBasis(v.b);
      if (v.acts && v.acts.length) v.acts.forEach(a => g.remotePress(a[0], a[1]));
    });
    if (F.snapTimer) clearInterval(F.snapTimer);
    F.snapTimer = setInterval(() => {
      if (!S.game || S.game.state === 'over') return;
      try { T.set('st', buildSnap(S.game)); } catch (e) { }
    }, SNAP_MS);
  }
  function hostGameEnded(res) {
    if (F.snapTimer) { clearInterval(F.snapTimer); F.snapTimer = 0; }
    try { T.set('st', buildSnap(S.game)); } catch (e) { }
    try { T.set('res', res); } catch (e) { }
    try { T.set('meta/state', 'ended'); } catch (e) { }
  }

  // ───────────────────────── guest: input + replay ─────────────────────────
  async function guestStartGame() {
    let cfg = F.meta.cfg;
    if (!cfg) { try { cfg = await T.get('meta/cfg'); } catch (e) { } }
    if (cfg) F.meta.cfg = cfg;
    cfg = cfg || {};
    const hostAbbr = cfg.homeAbbr || (F.meta.host && F.meta.host.team) || 'LAL';
    const guestAbbr = cfg.awayAbbr || (F.meta.guest && F.meta.guest.team) || F.team;
    F.snaps = []; F.lastSnapF = 0; F.inpSeq = 0; F.inActs = []; F.joy = { x: 0, y: 0 }; F.lastInpSent = 0;
    const gcfg = {
      mode: 'friend', friend: true, replay: true, returnView: 'friend',
      home: teamFromMeta(F.meta.guest), away: teamFromMeta(F.meta.host),
      court: cfg.court || 'today', quarterMinutes: cfg.quarterMinutes || 2, difficulty: cfg.difficulty || 'pro',
      quarters: Number(cfg.quarters) || 4, subs: cfg.subs !== false,
      label: '친구 대전 · ' + ((F.meta.guest && F.meta.guest.nick) || '나') + ' vs ' + ((F.meta.host && F.meta.host.nick) || '호스트') + ' · ' + (Number(cfg.quarters) || 4) + '쿼터',
      friendInfo: { myNick: (F.meta.guest && F.meta.guest.nick) || myNick(), oppNick: (F.meta.host && F.meta.host.nick) || '호스트' },
      onStart: guestSetupNet
    };
    S.friendRole = 'guest';
    APP.startGame(gcfg);
  }
  function guestSetupNet(g) {
    g.replayHook = () => guestReplayFrame(g);
    if (F.inpTimer) clearInterval(F.inpTimer);
    F.inpTimer = setInterval(flushInput, INP_MS);
  }
  function guestPress(act, down) {
    F.inActs.push([act, down ? 1 : 0]);
    flushInput(true);
  }
  function guestJoy(x, y) { F.joy.x = x; F.joy.y = y; }
  function flushInput(force) {
    if (S.friendRole !== 'guest' || !F.room) return;
    const now = performance.now();
    const moving = Math.abs(F.joy.x) > 0.02 || Math.abs(F.joy.y) > 0.02;
    if (!force && !F.inActs.length && !moving && now - F.lastInpSent < 400) return;
    F.lastInpSent = now;
    const b = (S.game && S.game.camBasis) ? [S.game.camBasis.rx, S.game.camBasis.ry, S.game.camBasis.fx, S.game.camBasis.fy].map(x => Math.round(x * 1000) / 1000) : null;
    const pkt = { seq: ++F.inpSeq, jx: Math.round(F.joy.x * 100) / 100, jy: Math.round(F.joy.y * 100) / 100, b, acts: F.inActs.splice(0, 12) };
    try { T.set('inp', pkt); } catch (e) { }
  }
  function onSnap(st) {
    if (S.friendRole !== 'guest' || !S.game) return;
    if (!st || typeof st.f !== 'number' || st.f <= F.lastSnapF) return;
    F.lastSnapF = st.f;
    F.snaps.push(st); while (F.snaps.length > 16) F.snaps.shift();
    if (st.ev && st.ev.length) { const g = S.game; for (const ev of st.ev) { try { g.emit(ev); } catch (e) { } } }
  }
  function onRes(res) {
    if (S.friendRole !== 'guest' || !S.game || F.gotRes) return;
    F.gotRes = true;
    const g = S.game; g.state = 'over';
    // final visual state
    const last = F.snaps[F.snaps.length - 1];
    if (last) { g.score.home = last.s[1]; g.score.away = last.s[0]; g.quarter = last.q; g.clock = last.c; }
    try { if (global.NBA2K_FREC && S.gameCfg) global.NBA2K_FREC.addFromResult('guest', res, S.gameCfg, S.liveHl); } catch (e) { console.warn('frec guest', e); }
    // 결과 모달은 게스트 시점(내 팀 = home)으로 뒤집어서 보여 준다
    const gv = { score: { home: res.score.away, away: res.score.home }, winner: res.winner === 'home' ? 'away' : (res.winner === 'away' ? 'home' : 'tie'),
      quarter: res.quarter || (S.gameCfg && S.gameCfg.quarters) || 4,
      quarterScores: res.quarterScores ? { home: res.quarterScores.away, away: res.quarterScores.home } : null,
      box: { home: res.box.away, away: res.box.home, homeTot: res.box.awayTot, awayTot: res.box.homeTot },
      home: res.away, away: res.home };
    const rw = APP.computeReward(gv, S.gameCfg);
    try { APP.awardReward(rw); } catch (e) { }
    APP.showResultModal(gv, S.gameCfg, rw);
  }
  function applyPlayerPose(p, a, b, f) {
    p.x = a[0] + (b[0] - a[0]) * f; p.y = a[1] + (b[1] - a[1]) * f; p.z = a[2] + (b[2] - a[2]) * f;
    let fx = a[3] + (b[3] - a[3]) * f, fy = a[4] + (b[4] - a[4]) * f; const l = Math.hypot(fx, fy) || 1; p.fx = fx / l; p.fy = fy / l;
    const fl = b[5];
    p.hasBall = !!(fl & 1); p.handsUp = !!(fl & 2); p.tight = !!(fl & 4); p.sprinting = !!(fl & 8);
    p.jumpT = (fl & 32) ? 0.3 : 0; p.stun = (fl & 64) ? 0.25 : 0; p.postUp = !!(fl & 128);
    p.stealT = (fl & 256) ? Math.max(0.05, (p.stealT || 0.38) - F.dt) : 0; p.gathered = !!(fl & 512); p.spinT = (fl & 1024) ? 0.3 : 0; p.stepbackT = (fl & 2048) ? 0.4 : 0; if (fl & 4096) { p.moveKind = 'cross'; p.moveT = Math.max(0.03, (p.moveT || 0.44) - F.dt); } else p.moveT = 0; p.catchT = (fl & 8192) ? 0.3 : 0; if (fl & 16384) p.followT = p.followT > 0.06 ? p.followT - F.dt : 0.68; else p.followT = 0;
    if (fl & 16) { p._cm = Math.min(1.25, (p._cm || 0) + F.dt / 0.62); p._ch = { m: p._cm, g: 0.72, win: 0.05, ai: true, t: 0, dur: 1 }; } else { p._cm = 0; p._ch = null; }
    // velocity estimate for run animation (snap interval ~ 55ms)
    p.vx = (b[0] - a[0]) * 14; p.vy = (b[1] - a[1]) * 14;
  }
  function guestReplayFrame(g) {
    const snaps = F.snaps; if (!snaps.length) return;
    const now = Date.now(); F.dt = Math.min(0.1, Math.max(0.001, (now - (F.lastRep || now)) / 1000)); F.lastRep = now;
    const renderT = now - 95;
    let a = snaps[0], b = snaps[snaps.length - 1];
    for (let i = snaps.length - 1; i > 0; i--) { if (snaps[i - 1].ts <= renderT) { a = snaps[i - 1]; b = snaps[i]; break; } }
    let f = (b.ts > a.ts) ? (renderT - a.ts) / (b.ts - a.ts) : 1; f = clamp(f, 0, 1);
    // host home(0..4) → guest local away(0..4) ; host away(5..9) → guest local home(0..4)
    for (let i = 0; i < 5; i++) {
      if (g.away[i]) applyPlayerPose(g.away[i], a.pl[i], b.pl[i], f);
      if (g.home[i]) applyPlayerPose(g.home[i], a.pl[5 + i], b.pl[5 + i], f);
    }
    g.ball.x = a.b[0] + (b.b[0] - a.b[0]) * f; g.ball.y = a.b[1] + (b.b[1] - a.b[1]) * f; g.ball.z = a.b[2] + (b.b[2] - a.b[2]) * f;
    g.ball.vx = (b.b[0] - a.b[0]) * 14; g.ball.vy = (b.b[1] - a.b[1]) * 14; g.ball.vz = (b.b[2] - a.b[2]) * 14;
    g.ball.state = b.st === 'shot' ? 'shot' : (b.st === 'pass' ? 'pass' : 'held');
    const lb = snaps[snaps.length - 1]; // latest discrete state
    g.quarter = lb.q; g.clock = lb.c; g.shotClock = lb.sc;
    g.score.home = lb.s[1]; g.score.away = lb.s[0];
    g.state = lb.st === 'over' ? 'live' : lb.st;
    g.poss = lb.p === 0 ? 'away' : 'home';
    g.teamFouls.home = lb.tf[1]; g.teamFouls.away = lb.tf[0];
    // host's away team = guest's own team (local home) → show OUR takeover gauge from host's away takeover
    const myTo = lb.toA || [0, 0, 0, 0, 0], theirTo = lb.to || [0, 0, 0, 0, 0];
    g.takeover.shoot = myTo[0]; g.takeover.finish = myTo[1]; g.takeover.play = myTo[2]; g.takeover.def = myTo[3]; g.takeover.reb = myTo[4];
    g.takeoverActive = lb.taA || 0; g.takeoverKind = lb.tkA || null;
    g.takeoverAway.shoot = theirTo[0]; g.takeoverAway.finish = theirTo[1]; g.takeoverAway.play = theirTo[2]; g.takeoverAway.def = theirTo[3]; g.takeoverAway.reb = theirTo[4];
    g.takeoverActiveAway = lb.ta || 0; g.takeoverKindAway = lb.tk || null;
    // controlled player (guest) = local home[lb.rc]
    for (const p of g.all()) p.charge = p._ch || null;
    const cp = g.home[clamp(lb.rc | 0, 0, 4)] || g.home[0];
    g.ctrl = cp.slot; g.ctrlP = cp;
    if (lb.chg) {
      const side = lb.chg[0]; const p = side === 1 ? g.home[clamp(lb.chg[1] | 0, 0, 4)] : g.away[clamp(lb.chg[1] | 0, 0, 4)];
      if (p) p.charge = { m: lb.chg[2], g: lb.chg[3], win: lb.chg[4], ai: side === 0, t: 0, dur: 1 };
    }
    // v2.2.0: rebuild the running action so shots, passes and free throws are animated exactly like on the host
    const ax = lb.ax; if (!ax) return; const who = i => i < 5 ? g.away[i] : g.home[i - 5], late = Math.min(0.25, Math.max(0, (now - lb.ts) / 1000 - 0.095)); const B = g.ball; g.cutN = ax.cu;
    if (ax.sh) { const q = ax.sh; if (!F.gSh || F.gSh._id !== q[0]) { const p = who(q[1]); const hx = q[1] < 5 ? 88.75 : 5.25; p.lastShotType = STYPES[q[2]]; F.gSh = { _id: q[0], p, type: STYPES[q[2]], make: !!q[3], dur: q[5], sx: q[6], sy: q[7], hoop: { x: hx, y: 25 }, oop: !!q[8], t: 0 }; } F.gSh.t = Math.min(F.gSh.dur, q[4] + late); B.shot = F.gSh; B.state = 'shot'; B.carrier = null; } else { B.shot = null; F.gSh = null; }
    if (ax.ps) { const q = ax.ps; if (!F.gPs || F.gPs._id !== q[0]) F.gPs = { _id: q[0], from: who(q[1]), to: who(q[2]), lob: !!q[3], dur: q[5], tx: q[6], ty: q[7], t: 0 }; F.gPs.t = Math.min(F.gPs.dur, q[4] + late); B.pass = F.gPs; B.state = 'pass'; } else { B.pass = null; F.gPs = null; }
    if (ax.ft) { const q = ax.ft; const f = g.ft && g.ft._g ? g.ft : (g.ft = { _g: 1, results: [], autoT: 1 }); f.shooter = who(q[0]); f.phase = FTPH[q[1]]; f.t = q[2] + late; f.made = !!q[3]; f.left = q[4]; f.total = q[5]; f.charge = q[6] >= 0 ? { m: q[6] } : null; f.lastMade = !!q[7]; } else g.ft = null;
    if (ax.ib) { g.inbounder = who(ax.ib[0]); g.inbReady = !!ax.ib[1]; }
    if (!ax.sh && !ax.ps && (lb.st === 'loose' || lb.st === 'made' || lb.st === 'dead')) B.state = lb.st === 'loose' ? 'loose' : 'dead';
  }

  // ───────────────────────── leaving from game screen ─────────────────────────
  function leaveFromGame() {
    F.gotRes = false;
    if (F.snapTimer) { clearInterval(F.snapTimer); F.snapTimer = 0; }
    if (F.inpTimer) { clearInterval(F.inpTimer); F.inpTimer = 0; }
    if (F.role === 'host') {
      try { T.set('meta/state', 'ended'); } catch (e) { }
      try { T.set('meta/host', null); } catch (e) { }
      try { T.removeRoom(); } catch (e) { }
    } else if (F.role === 'guest') {
      try { T.set('meta/guest', null); } catch (e) { }
    }
    T.cleanup();
    if (global.NBA2K_ACCT) { try { global.NBA2K_ACCT.publishRoom(null); } catch (e) { } }
    F.phase = 'lobby'; F.role = null; F.room = null; F.ready = false; F.meta = { host: null, guest: null, state: null, cfg: null };
    F.snaps = []; F.lastSnapF = 0; F.evq = []; F.gotRes = false;
    S.friendRole = null;
    return null;
  }

  // unload: clean owned paths
  function onUnload() {
    try {
      if (F.transport !== 'local' || !F.chan) return;
      if (F.role === 'host' && F.room) F.chan.postMessage({ type: 'rmroom', sender: F.tabId });
      else if (F.role === 'guest' && F.room) F.chan.postMessage({ type: 'rm', sender: F.tabId, path: 'meta/guest' });
    } catch (e) { }
  }
  global.addEventListener('beforeunload', onUnload);
  global.addEventListener('pagehide', onUnload);

  APP.modes.friend = renderWindow;
  global.NBA2K_FRIEND = { renderWindow, guestPress, guestJoy, leaveFromGame, hostGameEnded, state: F, probeServer, joinByCode, render: renderWindow };
})(window);
