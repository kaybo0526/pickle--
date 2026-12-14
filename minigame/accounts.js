'use strict';
/* =========================================================
   계정 저장소 (로컬 계정) — 미니게임 · 섯다 공용
   · 정적 사이트라 서버 없이 localStorage 에 계정을 만든다
   · 비밀번호는 계정마다 다른 salt + SHA-256 해시로만 저장한다
   · 자동 로그인(세션) · 로그아웃 · 계정 전환 지원
   ========================================================= */
(function (global) {
  /* ---------------- SHA-256 (WebCrypto 우선, 없으면 순수 JS) ---------------- */
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  function utf8Bytes(str) {
    const out = [];
    for (const ch of String(str)) {
      const cp = ch.codePointAt(0);
      if (cp < 0x80) out.push(cp);
      else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 63));
      else if (cp < 0x10000) out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
      else out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    }
    return out;
  }
  function sha256HexJS(input) {
    const bytes = utf8Bytes(input);
    const len = bytes.length;
    const withOne = bytes.concat([0x80]);
    while (withOne.length % 64 !== 56) withOne.push(0);
    const bits = len * 8;
    const hi = Math.floor(bits / 0x100000000);
    const lo = bits >>> 0;
    withOne.push((hi >>> 24) & 255, (hi >>> 16) & 255, (hi >>> 8) & 255, hi & 255);
    withOne.push((lo >>> 24) & 255, (lo >>> 16) & 255, (lo >>> 8) & 255, lo & 255);
    const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    const w = new Array(64);
    const rotr = (x, n) => ((x >>> n) | (x << (32 - n))) >>> 0;
    for (let i = 0; i < withOne.length; i += 64) {
      for (let j = 0; j < 16; j++) {
        w[j] = ((withOne[i + j * 4] << 24) | (withOne[i + j * 4 + 1] << 16) | (withOne[i + j * 4 + 2] << 8) | withOne[i + j * 4 + 3]) >>> 0;
      }
      for (let j = 16; j < 64; j++) {
        const s0 = (rotr(w[j - 15], 7) ^ rotr(w[j - 15], 18) ^ (w[j - 15] >>> 3)) >>> 0;
        const s1 = (rotr(w[j - 2], 17) ^ rotr(w[j - 2], 19) ^ (w[j - 2] >>> 10)) >>> 0;
        w[j] = (w[j - 16] + s0 + w[j - 7] + s1) >>> 0;
      }
      let [a, b, c, d, e, f, g, h] = H;
      for (let j = 0; j < 64; j++) {
        const S1 = (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) >>> 0;
        const ch = ((e & f) ^ (~e & g)) >>> 0;
        const t1 = (h + S1 + ch + K[j] + w[j]) >>> 0;
        const S0 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) >>> 0;
        const maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
        const t2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0;
        d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    return H.map((x) => x.toString(16).padStart(8, '0')).join('');
  }

  async function sha256Hex(str) {
    const subtle = global.crypto && global.crypto.subtle;
    if (subtle && global.TextEncoder) {
      try {
        const buf = await subtle.digest('SHA-256', new TextEncoder().encode(String(str)));
        return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
      } catch (e) { /* file:// 등 — 순수 JS 로 */ }
    }
    return sha256HexJS(str);
  }

  /* ---------------- 공통 유틸 ---------------- */
  function rid(n) {
    const abc = 'abcdefghijkmnpqrstuvwxyz23456789';
    const a = new Uint8Array(n || 8);
    if (global.crypto && global.crypto.getRandomValues) global.crypto.getRandomValues(a);
    else for (let i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 256);
    let s = '';
    for (const v of a) s += abc[v % abc.length];
    return s;
  }
  function normNick(raw) {
    return String(raw == null ? '' : raw).trim().replace(/\s+/g, ' ');
  }
  function nickKey(nick) { return normNick(nick).toLowerCase(); }

  function b64enc(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function b64dec(s) {
    const t = String(s).replace(/-/g, '+').replace(/_/g, '/');
    const pad = t + '='.repeat((4 - (t.length % 4)) % 4);
    const bin = atob(pad);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }
  function fnv1a(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return (h >>> 0).toString(36);
  }
  /** 저장 코드 만들기 — prefix + base64url(JSON) + 체크섬 */
  function pack(obj, prefix) {
    const body = b64enc(JSON.stringify(obj));
    return (prefix || 'MG1') + '-' + body + '-' + fnv1a(body);
  }
  function unpack(raw, prefix) {
    const p = prefix || 'MG1';
    const txt = String(raw || '').replace(/\s+/g, '');
    if (!txt) return { err: '저장 코드를 붙여넣어 주세요.' };
    const m = txt.match(new RegExp('^' + p + '-([A-Za-z0-9_-]+)-([0-9a-z]{1,10})$'));
    if (!m) return { err: p + ' 로 시작하는 저장 코드 형식이 아닙니다.' };
    if (fnv1a(m[1]) !== m[2]) return { err: '코드가 손상되었습니다. 복사한 코드를 다시 확인해 주세요.' };
    let obj = null;
    try { obj = JSON.parse(b64dec(m[1])); } catch (e) { obj = null; }
    if (!obj || typeof obj !== 'object') return { err: '코드를 읽을 수 없습니다.' };
    return { data: obj };
  }

  /* ---------------- 계정 저장소 ---------------- */
  function store(opts) {
    const accountsKey = opts.accountsKey;
    const sessionKey = opts.sessionKey;
    const minPw = opts.minPw || 4;

    function blank() { return { ver: 1, current: null, accounts: {} }; }
    function read() {
      let d = null;
      try { d = JSON.parse(localStorage.getItem(accountsKey) || 'null'); } catch (e) { d = null; }
      if (!d || typeof d !== 'object' || !d.accounts || typeof d.accounts !== 'object') return blank();
      d.ver = 1;
      return d;
    }
    function write(d) {
      try { localStorage.setItem(accountsKey, JSON.stringify(d)); } catch (e) { /* ignore */ }
    }
    function readSession() {
      try { return localStorage.getItem(sessionKey) || null; } catch (e) { return null; }
    }
    function writeSession(id) {
      try {
        if (id) localStorage.setItem(sessionKey, id);
        else localStorage.removeItem(sessionKey);
      } catch (e) { /* ignore */ }
    }
    function list() {
      const d = read();
      const cur = readSession();
      return Object.values(d.accounts)
        .filter((a) => a && typeof a.id === 'string')
        .map((a) => ({ id: a.id, nick: a.nick, created: Number(a.created) || 0, seen: Number(a.seen) || 0, current: a.id === cur }))
        .sort((a, b) => (Number(b.seen) || 0) - (Number(a.seen) || 0));
    }
    function get(id) {
      if (!id) return null;
      const d = read();
      return d.accounts[id] || null;
    }
    function current() {
      const id = readSession();
      if (!id) return null;
      const a = get(id);
      return a || null;
    }
    function findNick(nick) {
      const key = nickKey(nick);
      const d = read();
      for (const a of Object.values(d.accounts)) {
        if (a && nickKey(a.nick) === key) return a;
      }
      return null;
    }
    function validateNick(raw) {
      const nick = normNick(raw);
      if (nick.length < 2) return { err: '닉네임은 2자 이상으로 정해 주세요.' };
      if (nick.length > 10) return { err: '닉네임은 10자까지 가능합니다.' };
      return { nick };
    }
    async function hashPw(pw, salt) { return sha256Hex(String(salt) + ':' + String(pw)); }

    function touch(a) {
      const d = read();
      if (d.accounts[a.id]) {
        d.accounts[a.id].seen = Date.now();
        d.current = a.id;
        write(d);
        writeSession(a.id);
      }
      return a;
    }

    /**
     * 계정 만들기
     * @returns {{ok:true, account:object}|{err:string}}
     */
    async function create(rawNick, rawPw, extra) {
      const v = validateNick(rawNick);
      if (v.err) return { err: v.err };
      const pw = String(rawPw == null ? '' : rawPw);
      if (pw.length < minPw) return { err: '비밀번호는 ' + minPw + '자 이상으로 해 주세요.' };
      const d = read();
      if (findNick(v.nick)) return { err: '이미 같은 닉네임의 계정이 있습니다. 로그인해 주세요.' };
      const id = 'a' + Date.now().toString(36) + rid(4);
      const salt = rid(16);
      const hash = await hashPw(pw, salt);
      const acc = Object.assign({ id, nick: v.nick, salt, hash, created: Date.now(), seen: Date.now() }, extra || {});
      d.accounts[id] = acc;
      d.current = id;
      write(d);
      writeSession(id);
      return { ok: true, account: acc };
    }

    /** 로그인 — 닉네임 + 비밀번호 확인 */
    async function login(rawNick, rawPw) {
      const nick = normNick(rawNick);
      if (!nick) return { err: '닉네임을 입력해 주세요.' };
      const acc = findNick(nick);
      if (!acc) return { err: '그 닉네임의 계정이 없습니다. 새 계정으로 만들어 주세요.' };
      const hash = await hashPw(String(rawPw == null ? '' : rawPw), acc.salt);
      if (hash !== acc.hash) return { err: '비밀번호가 맞지 않습니다.' };
      touch(acc);
      return { ok: true, account: acc };
    }

    function logout() {
      const d = read();
      d.current = null;
      write(d);
      writeSession(null);
    }

    function rename(id, rawNick) {
      const v = validateNick(rawNick);
      if (v.err) return { err: v.err };
      const d = read();
      const a = d.accounts[id];
      if (!a) return { err: '계정을 찾을 수 없습니다.' };
      const dup = findNick(v.nick);
      if (dup && dup.id !== id) return { err: '이미 같은 닉네임의 계정이 있습니다.' };
      a.nick = v.nick;
      write(d);
      return { ok: true, nick: v.nick };
    }

    /** 다른 기기에서 만든 계정을 저장 코드로 되살린다 */
    function adopt(obj) {
      const v = validateNick(obj && obj.n);
      if (v.err) return { err: '코드에 닉네임이 없습니다.' };
      if (!obj.s || !obj.h) return { err: '계정 정보가 담기지 않은 코드입니다.' };
      const d = read();
      const dup = findNick(v.nick);
      if (dup) {
        if (dup.hash === obj.h && dup.salt === obj.s) {
          touch(dup);
          return { ok: true, account: dup, existed: true };
        }
        return { err: '같은 닉네임의 계정이 이미 있습니다(비밀번호가 다름).' };
      }
      const id = 'a' + Date.now().toString(36) + rid(4);
      const acc = { id, nick: v.nick, salt: String(obj.s), hash: String(obj.h), created: Number(obj.c) || Date.now(), seen: Date.now() };
      d.accounts[id] = acc;
      d.current = id;
      write(d);
      writeSession(id);
      return { ok: true, account: acc, created: true };
    }

    return { list, get, current, findNick, create, login, logout, rename, adopt, validateNick, hashPw, touch, keys: { accountsKey, sessionKey } };
  }

  global.AccountKit = { store, sha256Hex, sha256HexJS, b64enc, b64dec, fnv1a, pack, unpack, rid, normNick };
})(typeof window !== 'undefined' ? window : globalThis);
