/* NBA 2K27 Web v2.2.0 — account.js
 * 회원가입 · 로그인 · 로그아웃 · 친구추가(검색/요청/수락/거절/목록) · 친구 대전 방 초대
 *  - 섯다/서바이벌과 같은 공용 계정 저장소(pickle.accounts.v1 · pickle.session.v1)를 그대로 사용한다.
 *    (기존 계정 데이터는 절대 덮어쓰지 않고, 새 계정만 같은 스키마로 추가한다 — 비밀번호는 salt + SHA-256 해시)
 *  - Firebase RTDB: nba2k/users/*, nba2k/frq/*, nba2k/friends/*, nba2k/inv/*  (권한이 막히면 같은 브라우저 로컬 폴백)
 */
(function (global) {
  'use strict';
  const APP = global.NBA2K_APP;
  const DB_URL = 'https://seotda-3458e-default-rtdb.asia-southeast1.firebasedatabase.app/';
  const KEY_ACC = 'pickle.accounts.v1', KEY_SES = 'pickle.session.v1';
  const KEY_SOCIAL = 'nba2k.social_local_v1';
  const KEY_SENT = 'nba2k.friend_sent_v1';
  const { $, $$, esc } = APP;

  // ── SHA-256 (WebCrypto 우선, 없으면 순수 JS) ──
  const K256 = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
  function utf8Bytes(str) { const out = []; for (const ch of String(str)) { const cp = ch.codePointAt(0); if (cp < 0x80) out.push(cp); else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 63)); else if (cp < 0x10000) out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63)); else out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63)); } return out; }
  function sha256HexJS(input) {
    const bytes = utf8Bytes(input), len = bytes.length, w1 = bytes.concat([0x80]);
    while (w1.length % 64 !== 56) w1.push(0);
    const bits = len * 8, hi = Math.floor(bits / 0x100000000), lo = bits >>> 0;
    w1.push((hi >>> 24) & 255, (hi >>> 16) & 255, (hi >>> 8) & 255, hi & 255, (lo >>> 24) & 255, (lo >>> 16) & 255, (lo >>> 8) & 255, lo & 255);
    const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19], w = new Array(64);
    const rotr = (x, n) => ((x >>> n) | (x << (32 - n))) >>> 0;
    for (let i = 0; i < w1.length; i += 64) {
      for (let j = 0; j < 16; j++) w[j] = ((w1[i + j * 4] << 24) | (w1[i + j * 4 + 1] << 16) | (w1[i + j * 4 + 2] << 8) | w1[i + j * 4 + 3]) >>> 0;
      for (let j = 16; j < 64; j++) { const s0 = (rotr(w[j - 15], 7) ^ rotr(w[j - 15], 18) ^ (w[j - 15] >>> 3)) >>> 0, s1 = (rotr(w[j - 2], 17) ^ rotr(w[j - 2], 19) ^ (w[j - 2] >>> 10)) >>> 0; w[j] = (w[j - 16] + s0 + w[j - 7] + s1) >>> 0; }
      let [a, b, c, d, e, f, g, h] = H;
      for (let j = 0; j < 64; j++) { const S1 = (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) >>> 0, ch = ((e & f) ^ (~e & g)) >>> 0, t1 = (h + S1 + ch + K256[j] + w[j]) >>> 0, S0 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) >>> 0, maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0, t2 = (S0 + maj) >>> 0; h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0; }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0; H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    return H.map(x => x.toString(16).padStart(8, '0')).join('');
  }
  async function sha256Hex(str) {
    const st = global.crypto && global.crypto.subtle;
    if (st && global.TextEncoder) { try { const buf = await st.digest('SHA-256', new TextEncoder().encode(String(str))); return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join(''); } catch (e) { } }
    return sha256HexJS(str);
  }
  function rid(n) { const abc = 'abcdefghijkmnpqrstuvwxyz23456789'; let s = ''; const a = new Uint8Array(n || 8); if (global.crypto && global.crypto.getRandomValues) global.crypto.getRandomValues(a); else for (let i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 256); for (const v of a) s += abc[v % abc.length]; return s; }
  function normNick(raw) { return String(raw == null ? '' : raw).trim().replace(/\s+/g, ' '); }
  function nickKey(s) { return normNick(s).toLowerCase(); }
  async function hashPw(pw, salt) { return sha256Hex(String(salt) + ':' + String(pw)); }

  // ── 공용 계정 저장소 (pickle.accounts.v1 / pickle.session.v1) ──
  function readStore() {
    try {
      const d = JSON.parse(localStorage.getItem(KEY_ACC) || 'null');
      if (d && typeof d === 'object' && d.accounts && typeof d.accounts === 'object') {
        if (typeof d.ver !== 'number') d.ver = 1;
        if (typeof d.current !== 'string') d.current = d.current || null;
        return d;
      }
    } catch (e) { }
    return { ver: 1, current: null, accounts: {} };
  }
  function writeStore(d) { try { localStorage.setItem(KEY_ACC, JSON.stringify(d)); return localStorage.getItem(KEY_ACC) !== null; } catch (e) { return false; } }
  function readSession() { try { return localStorage.getItem(KEY_SES) || null; } catch (e) { return null; } }
  function writeSession(id) { try { if (id) localStorage.setItem(KEY_SES, id); else localStorage.removeItem(KEY_SES); } catch (e) { } }
  function findAccount(id) { if (!id) return null; const d = readStore(); return d.accounts[id] || null; }

  // ── RTDB REST (권한 거부/오프라인 시 같은 브라우저 로컬 폴백) ──
  const S = { fbDenied: false, local: false };
  function lsRead() { try { return JSON.parse(localStorage.getItem(KEY_SOCIAL) || '{}') || {}; } catch (e) { return {}; } }
  function lsWrite(o) { try { localStorage.setItem(KEY_SOCIAL, JSON.stringify(o)); } catch (e) { } }
  function lsGet(path) { const o = lsRead(); return Object.prototype.hasOwnProperty.call(o, path) ? o[path] : null; }
  function lsSet(path, val) { const o = lsRead(); if (val === null || val === undefined) delete o[path]; else o[path] = val; lsWrite(o); }
  async function rdbGet(path) {
    if (!S.fbDenied && !S.local) {
      try {
        const r = await fetch(DB_URL + path + '.json?ts=' + Date.now(), { cache: 'no-store' });
        const t = await r.text();
        if (/Permission denied/.test(t) || r.status === 401 || r.status === 403) { S.fbDenied = true; return lsGet(path); }
        if (r.ok) { try { return JSON.parse(t); } catch (e) { return null; } }
      } catch (e) { }
      return lsGet(path);
    }
    return lsGet(path);
  }
  async function rdbSet(path, val) {
    if (!S.fbDenied && !S.local) {
      try {
        const r = await fetch(DB_URL + path + '.json', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(val) });
        const t = await r.text();
        if (/Permission denied/.test(t) || r.status === 401 || r.status === 403) S.fbDenied = true;
        else if (r.ok) return true;
      } catch (e) { }
    }
    lsSet(path, val); return true;
  }
  async function rdbDel(path) {
    if (!S.fbDenied && !S.local) {
      try {
        const r = await fetch(DB_URL + path + '.json', { method: 'DELETE' });
        const t = await r.text();
        if (/Permission denied/.test(t) || r.status === 401 || r.status === 403) S.fbDenied = true;
        else if (r.ok) return true;
      } catch (e) { }
    }
    lsSet(path, null); return true;
  }

  // ── state ──
  const A = {
    me: null, friends: {}, incoming: {}, invites: {}, rooms: {}, sent: {}, searchResults: [],
    tab: 'login', msg: '', busy: false, poll: 0, onChange: null, open: false, authHook: null
  };
  function notifyAuth() { if (typeof A.authHook === 'function') { try { A.authHook(A.me); } catch (e) { console.warn('authHook', e); } } }
  function loadSent() { try { return JSON.parse(localStorage.getItem(KEY_SENT + (A.me ? '.' + A.me.id : '')) || '{}') || {}; } catch (e) { return {}; } }
  function saveSent(o) { try { localStorage.setItem(KEY_SENT + (A.me ? '.' + A.me.id : ''), JSON.stringify(o)); } catch (e) { } }

  async function publishProfile() {
    if (!A.me) return;
    await rdbSet('nba2k/users/' + A.me.id, { id: A.me.id, nick: A.me.nick, game: 'nba2k', ts: Date.now() });
  }
  async function refreshSocial() {
    if (!A.me || A.busy) return;
    const id = A.me.id;
    try {
      const [frq, fr, inv] = await Promise.all([rdbGet('nba2k/frq/' + id), rdbGet('nba2k/friends/' + id), rdbGet('nba2k/inv/' + id)]);
      A.incoming = (frq && typeof frq === 'object') ? frq : {};
      A.friends = (fr && typeof fr === 'object') ? fr : {};
      A.invites = (inv && typeof inv === 'object') ? inv : {};
      const rooms = {};
      await Promise.all(Object.keys(A.friends).map(async fid => {
        try {
          const u = await rdbGet('nba2k/users/' + fid);
          if (u && u.room) rooms[fid] = u.room;
        } catch (e) { }
      }));
      A.rooms = rooms;
      const sent = loadSent(); let changedSent = false;
      for (const tid of Object.keys(sent)) { if (A.friends[tid]) { delete sent[tid]; changedSent = true; } }
      if (changedSent) saveSent(sent);
      A.sent = sent;
      if (A.onChange) A.onChange();
    } catch (e) { }
  }
  function startPolling() {
    if (A.poll) clearInterval(A.poll);
    A.poll = setInterval(() => { if (A.me && !document.hidden && !A.busy) refreshSocial(); }, 5000);
  }

  // ── auth API ──
  async function signup(nickRaw, pw, pw2) {
    const nick = normNick(nickRaw);
    if (nick.length < 2 || nick.length > 12) return { err: '닉네임은 2~12자로 정해 주세요.' };
    if (!pw || String(pw).length < 4) return { err: '비밀번호는 4자 이상으로 해 주세요.' };
    if (pw2 !== undefined && String(pw) !== String(pw2)) return { err: '비밀번호 확인이 일치하지 않습니다.' };
    const d = readStore();
    for (const a of Object.values(d.accounts)) if (a && nickKey(a.nick) === nickKey(nick)) return { err: '이미 같은 닉네임의 계정이 있습니다 — 로그인해 주세요.' };
    const id = 'a' + Date.now().toString(36) + rid(4);
    const salt = rid(16);
    const hash = await hashPw(pw, salt);
    const acc = { id, nick, salt, hash, created: Date.now(), seen: Date.now(), nba: { joined: Date.now() } };
    d.accounts[id] = acc; d.current = id;
    if (!writeStore(d)) return { err: '브라우저 저장 공간에 쓸 수 없습니다(시크릿 모드 확인).' };
    writeSession(id);
    A.me = acc; A.sent = loadSent();
    refreshChip(); refreshCardDom();
    await publishProfile(); startPolling(); refreshSocial();
    notifyAuth();
    return { ok: true, account: acc };
  }
  async function login(nickRaw, pw) {
    const nick = normNick(nickRaw);
    if (!nick) return { err: '닉네임을 입력해 주세요.' };
    const d = readStore();
    let acc = null;
    for (const a of Object.values(d.accounts)) if (a && nickKey(a.nick) === nickKey(nick)) { acc = a; break; }
    if (!acc) return { err: '이 기기에 그 닉네임의 계정이 없습니다 — 처음이면 「회원가입」을 눌러 주세요.' };
    if (!acc.salt || !acc.hash) return { err: '이 계정에는 비밀번호가 없습니다 — 섯다/서바이벌에서 비밀번호를 설정하거나 새 계정을 만들어 주세요.' };
    let ok = (await hashPw(pw, acc.salt)) === acc.hash;
    if (!ok && Array.isArray(acc.alts)) for (const alt of acc.alts) { if (alt && alt.s && alt.h && (await hashPw(pw, alt.s)) === alt.h) { ok = true; break; } }
    if (!ok) return { err: '비밀번호가 맞지 않습니다.' };
    acc.seen = Date.now(); d.current = acc.id;
    if (!writeStore(d)) return { err: '브라우저 저장 공간에 쓸 수 없습니다.' };
    writeSession(acc.id);
    A.me = acc; A.sent = loadSent();
    refreshChip(); refreshCardDom();
    await publishProfile(); startPolling(); refreshSocial();
    notifyAuth();
    return { ok: true, account: acc };
  }
  function logout() {
    const d = readStore(); d.current = null; writeStore(d); writeSession(null);
    if (A.me) rdbDel('nba2k/users/' + A.me.id + '/room');
    A.me = null; A.friends = {}; A.incoming = {}; A.invites = {}; A.rooms = {}; A.sent = {}; A.searchResults = [];
    refreshChip(); refreshCardDom();
    if (A.onChange) A.onChange();
    notifyAuth();
  }
  function restore() {
    const sid = readSession();
    if (sid) { const acc = findAccount(sid); if (acc) A.me = acc; }
    if (A.me) { A.sent = loadSent(); publishProfile(); startPolling(); refreshSocial(); }
  }

  // ── social API ──
  async function searchUsers(q) {
    const k = normNick(q).toLowerCase();
    if (!k) { A.searchResults = []; return []; }
    const all = await rdbGet('nba2k/users');
    const out = [];
    if (all && typeof all === 'object') {
      for (const id in all) {
        const u = all[id]; if (!u || !u.id) continue;
        if (A.me && id === A.me.id) continue;
        if (String(u.nick || '').toLowerCase().indexOf(k) >= 0 || String(id).toLowerCase().indexOf(k) >= 0) out.push({ id, nick: u.nick || id });
      }
    }
    out.sort((a, b) => a.nick.localeCompare(b.nick));
    A.searchResults = out.slice(0, 12);
    return A.searchResults;
  }
  async function sendRequest(toId) {
    if (!A.me) return { err: '로그인이 필요합니다.' };
    if (toId === A.me.id) return { err: '자기 자신에게는 보낼 수 없습니다.' };
    if (A.friends[toId]) return { err: '이미 친구입니다.' };
    await rdbSet('nba2k/frq/' + toId + '/' + A.me.id, { id: A.me.id, nick: A.me.nick, ts: Date.now() });
    const sent = loadSent(); sent[toId] = Date.now(); saveSent(sent); A.sent = sent;
    return { ok: true };
  }
  async function acceptRequest(fromId) {
    if (!A.me) return;
    const req = A.incoming[fromId] || {};
    const fid = fromId, fnick = req.nick || fid;
    await rdbSet('nba2k/friends/' + A.me.id + '/' + fid, { id: fid, nick: fnick, ts: Date.now() });
    await rdbSet('nba2k/friends/' + fid + '/' + A.me.id, { id: A.me.id, nick: A.me.nick, ts: Date.now() });
    await rdbDel('nba2k/frq/' + A.me.id + '/' + fid);
    await refreshSocial();
  }
  async function rejectRequest(fromId) { if (!A.me) return; await rdbDel('nba2k/frq/' + A.me.id + '/' + fromId); await refreshSocial(); }
  async function removeFriend(fid) { if (!A.me) return; await rdbDel('nba2k/friends/' + A.me.id + '/' + fid); await rdbDel('nba2k/friends/' + fid + '/' + A.me.id); await refreshSocial(); }
  async function publishRoom(code) { if (!A.me) return; await rdbSet('nba2k/users/' + A.me.id + '/room', code || null); }
  async function inviteFriend(fid, code) {
    if (!A.me || !code) return { err: '방 코드가 없습니다.' };
    await rdbSet('nba2k/inv/' + fid + '/' + A.me.id, { code: String(code), nick: A.me.nick, ts: Date.now() });
    return { ok: true };
  }
  async function clearInvite(fromId) { if (!A.me) return; await rdbDel('nba2k/inv/' + A.me.id + '/' + fromId); await refreshSocial(); }

  // ── UI: top bar chip ──
  function refreshChip() {
    const b = $('#acctBtn'); if (!b) return;
    if (A.me) { b.textContent = '👤 ' + A.me.nick; b.classList.add('on'); }
    else { b.textContent = '👤 로그인'; b.classList.remove('on'); }
  }

  // ── UI: account modal (로그인 / 회원가입 / 내 정보) ──
  function openModal(tab) {
    if (tab) A.tab = tab;
    A.msg = ''; A.open = true; drawModal();
  }
  function closeModal() { A.open = false; APP.closeModal(); }
  function drawModal() {
    const body = A.me ? modalProfileHtml() : modalAuthHtml();
    APP.modal('👤 계정 · 친구', body, '<button class="btn ghost" data-close="1" type="button">닫기</button>');
    const root = $('#modalRoot');
    root.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => { A.open = false; }));
    bindModal(root);
  }
  function modalAuthHtml() {
    const tab = A.tab === 'signup' ? 'signup' : 'login';
    return `
      <div class="acct-tabs seg" style="margin-bottom:12px">
        <button type="button" data-atab="login" class="${tab === 'login' ? 'on' : ''}">🔑 로그인</button>
        <button type="button" data-atab="signup" class="${tab === 'signup' ? 'on' : ''}">✨ 회원가입</button>
      </div>
      ${tab === 'login' ? `
        <div class="field"><label>닉네임</label><input type="text" id="acNick" maxlength="12" placeholder="닉네임" value="${esc((A.me && A.me.nick) || APP.S.nick || '')}"></div>
        <div class="field" style="margin-top:8px"><label>비밀번호</label><input type="password" id="acPw" maxlength="40" placeholder="비밀번호"></div>
        <button class="btn blk" id="acLogin" type="button" style="margin-top:12px">🔑 로그인</button>
        <p class="small muted" style="margin-top:10px">섯다·서바이벌과 같은 공용 계정(<code>pickle.accounts.v1</code>)을 사용합니다. 그곳에서 만든 계정이 이 기기에 있으면 같은 닉네임·비밀번호로 로그인되고, 여기서 만든 계정도 그대로 이어집니다. 비밀번호는 salt + SHA-256 해시로만 저장됩니다.</p>
      ` : `
        <div class="field"><label>닉네임 (2~12자)</label><input type="text" id="acNick" maxlength="12" placeholder="친구들에게 보일 닉네임"></div>
        <div class="grid g2" style="margin-top:8px">
          <div class="field"><label>비밀번호 (4자 이상)</label><input type="password" id="acPw" maxlength="40" placeholder="비밀번호"></div>
          <div class="field"><label>비밀번호 확인</label><input type="password" id="acPw2" maxlength="40" placeholder="한 번 더"></div>
        </div>
        <button class="btn blk good" id="acSignup" type="button" style="margin-top:12px">✨ 회원가입 · 로그인</button>
        <p class="small muted" style="margin-top:10px">계정은 이 기기의 공용 계정 저장소에 추가됩니다(기존 계정 유지). 닉네임은 Firebase <code>nba2k/users</code>에 공개되어 다른 사람이 닉네임/아이디로 친구 요청을 보낼 수 있습니다. 아이디(태그)는 가입 후 내 정보에서 확인하세요.</p>
      `}
      ${A.msg ? `<div class="acct-msg">${esc(A.msg)}</div>` : ''}`;
  }
  function modalProfileHtml() {
    const m = A.me;
    return `
      <div class="acct-me">
        <div class="acct-av">${esc(m.nick.slice(0, 1))}</div>
        <div style="flex:1;min-width:0">
          <b>${esc(m.nick)}</b>
          <div class="small muted">내 아이디: <code>${esc(m.id)}</code> <button class="btn ghost sm" id="acCopyId" type="button" style="padding:2px 8px;font-size:11px">복사</button></div>
          <div class="small muted">친구 ${Object.keys(A.friends).length}명 · 받은 요청 ${Object.keys(A.incoming).length}건</div>
        </div>
        <button class="btn ghost sm" id="acLogout" type="button">로그아웃</button>
      </div>
      <div class="acct-friends-box">${friendListHtml()}</div>
      ${A.msg ? `<div class="acct-msg">${esc(A.msg)}</div>` : ''}`;
  }

  // ── UI: friends panel (modal + friend window card) ──
  function friendListHtml() {
    if (!A.me) return '<p class="small muted">로그인하면 닉네임/아이디로 친구를 찾아 추가하고, 친구 대전 방으로 바로 초대할 수 있습니다.</p>';
    const inc = Object.keys(A.incoming);
    const frs = Object.keys(A.friends);
    const invs = Object.keys(A.invites);
    const res = A.searchResults;
    return `
      <div class="fr-search">
        <input type="text" id="frQ" maxlength="20" placeholder="닉네임 또는 아이디 검색" value="${esc(A._q || '')}">
        <button class="btn sm" id="frSearchBtn" type="button">🔍 검색</button>
      </div>
      ${res.length ? `<div class="fr-list">${res.map(u => {
        const already = !!A.friends[u.id], asked = !!A.sent[u.id];
        return `<div class="fr-row"><span class="fr-av">${esc((u.nick || '?').slice(0, 1))}</span><div class="fr-info"><b>${esc(u.nick)}</b><small>${esc(u.id)}</small></div>
          ${already ? '<span class="badge g">친구</span>' : asked ? '<span class="badge o">요청 보냄</span>' : `<button class="btn sm" data-freq="${esc(u.id)}" type="button">친구 요청</button>`}</div>`;
      }).join('')}</div>` : (A._q ? '<p class="small muted">검색 결과가 없습니다.</p>' : '')}
      ${inc.length ? `<h4 class="fr-h">받은 친구 요청</h4><div class="fr-list">${inc.map(fid => { const r = A.incoming[fid] || {}; return `<div class="fr-row"><span class="fr-av">${esc((r.nick || '?').slice(0, 1))}</span><div class="fr-info"><b>${esc(r.nick || fid)}</b><small>${esc(fid)}</small></div><button class="btn sm good" data-facc="${esc(fid)}" type="button">수락</button><button class="btn sm ghost" data-frej="${esc(fid)}" type="button">거절</button></div>`; }).join('')}</div>` : ''}
      ${invs.length ? `<h4 class="fr-h">친구 대전 초대</h4><div class="fr-list">${invs.map(fid => { const iv = A.invites[fid] || {}; return `<div class="fr-row"><span class="fr-av">🏀</span><div class="fr-info"><b>${esc(iv.nick || fid)}</b><small>방 코드 ${esc(iv.code)}</small></div><button class="btn sm" data-fjoin="${esc(iv.code)}" type="button">참가</button><button class="btn sm ghost" data-fclear="${esc(fid)}" type="button">무시</button></div>`; }).join('')}</div>` : ''}
      <h4 class="fr-h">내 친구 (${frs.length})</h4>
      ${frs.length ? `<div class="fr-list">${frs.map(fid => { const f = A.friends[fid] || {}; const room = A.rooms[fid]; return `<div class="fr-row"><span class="fr-av">${esc((f.nick || '?').slice(0, 1))}</span><div class="fr-info"><b>${esc(f.nick || fid)}</b><small>${esc(fid)}${room ? ' · 🟢 방 열림 (' + esc(room) + ')' : ' · 오프라인'}</small></div>
        ${room ? `<button class="btn sm good" data-fjoin="${esc(room)}" type="button">친구 방 참가</button>` : ''}
        <button class="btn sm ghost" data-finv="${esc(fid)}" type="button">초대</button>
        <button class="btn sm ghost" data-fdel="${esc(fid)}" type="button">삭제</button></div>`; }).join('')}</div>` : '<p class="small muted">아직 친구가 없습니다. 위에서 닉네임/아이디로 검색해 친구 요청을 보내 보세요.</p>'}
      <div class="small muted" style="margin-top:8px">${S.fbDenied ? '⚠ 실시간 서버(nba2k/) 권한이 없어 같은 브라우저 로컬 모드로 동작합니다.' : '실시간 서버(Firebase nba2k/users · frq · friends · inv)와 동기화됩니다.'}</div>`;
  }
  function bindSocial(root) {
    const q = root.querySelector('#frQ'); if (q) q.addEventListener('input', e => { A._q = e.target.value; });
    const sb = root.querySelector('#frSearchBtn');
    if (sb) sb.addEventListener('click', async () => {
      const inp = root.querySelector('#frQ'); const v = inp ? inp.value : '';
      A._q = v; A.msg = '검색 중…'; redraw();
      try { await searchUsers(v); } catch (e) { }
      A.msg = ''; redraw();
    });
    const qe = root.querySelector('#frQ'); if (qe) qe.addEventListener('keydown', e => { if (e.key === 'Enter') { const btn = root.querySelector('#frSearchBtn'); if (btn) btn.click(); } });
    root.querySelectorAll('[data-freq]').forEach(b => b.addEventListener('click', async () => {
      A.busy = true; const r = await sendRequest(b.dataset.freq); A.busy = false;
      A.msg = r.err ? r.err : '친구 요청을 보냈습니다.'; if (!r.err) { APP.SFX.good(); APP.toastGlobal('친구 요청을 보냈습니다'); }
      redraw();
    }));
    root.querySelectorAll('[data-facc]').forEach(b => b.addEventListener('click', async () => { A.busy = true; await acceptRequest(b.dataset.facc); A.busy = false; A.msg = '친구가 되었습니다!'; APP.SFX.good(); APP.toastGlobal('친구 추가 완료!'); redraw(); }));
    root.querySelectorAll('[data-frej]').forEach(b => b.addEventListener('click', async () => { A.busy = true; await rejectRequest(b.dataset.frej); A.busy = false; A.msg = '요청을 거절했습니다.'; redraw(); }));
    root.querySelectorAll('[data-fdel]').forEach(b => b.addEventListener('click', async () => { A.busy = true; await removeFriend(b.dataset.fdel); A.busy = false; A.msg = '친구를 삭제했습니다.'; redraw(); }));
    root.querySelectorAll('[data-fclear]').forEach(b => b.addEventListener('click', async () => { A.busy = true; await clearInvite(b.dataset.fclear); A.busy = false; redraw(); }));
    root.querySelectorAll('[data-finv]').forEach(b => b.addEventListener('click', async () => {
      const code = (global.NBA2K_FRIEND && global.NBA2K_FRIEND.state.room) || '';
      if (!code) { A.msg = '먼저 친구 대전에서 방을 만들어 주세요 — 방 코드로 친구를 초대할 수 있습니다.'; redraw(); return; }
      const r = await inviteFriend(b.dataset.finv, code);
      A.msg = r.err ? r.err : '방 코드(' + code + ')를 친구에게 보냈습니다.'; APP.toastGlobal(A.msg); redraw();
    }));
    root.querySelectorAll('[data-fjoin]').forEach(b => b.addEventListener('click', () => {
      const code = b.dataset.fjoin;
      if (A.open) { A.open = false; APP.closeModal(); }
      if (global.NBA2K_FRIEND && global.NBA2K_FRIEND.joinByCode) { APP.setView('friend'); global.NBA2K_FRIEND.joinByCode(code); APP.toastGlobal('친구 방 ' + code + '(으)로 참가합니다'); }
    }));
  }
  function redraw() {
    if (A.open && APP.isModalOpen()) drawModal();
    refreshCardDom();
    refreshChip();
  }
  function bindModal(root) {
    root.querySelectorAll('[data-atab]').forEach(b => b.addEventListener('click', () => { A.tab = b.dataset.atab; A.msg = ''; drawModal(); }));
    const li = root.querySelector('#acLogin');
    if (li) li.addEventListener('click', async () => {
      const nick = (root.querySelector('#acNick') || {}).value || '', pw = (root.querySelector('#acPw') || {}).value || '';
      A.msg = '로그인 중…'; drawModal();
      const r = await login(nick, pw);
      if (r.err) { A.msg = r.err; APP.SFX.bad(); drawModal(); return; }
      APP.SFX.good(); APP.toastGlobal(r.account.nick + '님 환영합니다!'); A.msg = ''; drawModal();
    });
    const su = root.querySelector('#acSignup');
    if (su) su.addEventListener('click', async () => {
      const nick = (root.querySelector('#acNick') || {}).value || '', pw = (root.querySelector('#acPw') || {}).value || '', pw2 = (root.querySelector('#acPw2') || {}).value || '';
      A.msg = '가입 중…'; drawModal();
      const r = await signup(nick, pw, pw2);
      if (r.err) { A.msg = r.err; APP.SFX.bad(); drawModal(); return; }
      APP.SFX.good(); APP.toastGlobal('회원가입 완료 — ' + r.account.nick + '님 환영합니다!'); A.msg = ''; drawModal();
    });
    const lo = root.querySelector('#acLogout');
    if (lo) lo.addEventListener('click', () => { logout(); APP.toastGlobal('로그아웃했습니다'); A.msg = ''; drawModal(); refreshCardDom(); });
    const cp = root.querySelector('#acCopyId');
    if (cp) cp.addEventListener('click', () => { try { navigator.clipboard.writeText(A.me.id); APP.toastGlobal('아이디를 복사했습니다'); } catch (e) { } });
    bindSocial(root);
  }

  // ── UI: friend window card ──
  function refreshCardDom() {
    const box = $('#acctCardBody'); if (!box) return;
    box.innerHTML = friendListHtml();
    bindSocial(box);
  }

  function init() {
    restore();
    refreshChip();
    const b = $('#acctBtn');
    if (b) b.addEventListener('click', () => { APP.SFX.init(); APP.SFX.ui(); openModal(A.me ? null : A.tab); });
    A.onChange = () => { refreshChip(); refreshCardDom(); };
  }

  global.NBA2K_ACCT = {
    A, S, init, openModal, signup, login, logout, restore, refreshSocial,
    searchUsers, sendRequest, acceptRequest, rejectRequest, removeFriend,
    publishRoom, inviteFriend, clearInvite, friendListHtml, refreshCardDom, bindSocial, refreshChip,
    setAuthHook: fn => { A.authHook = fn; },
    me: () => A.me, sha256Hex
  };
})(window);
