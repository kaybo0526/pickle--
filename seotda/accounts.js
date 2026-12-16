'use strict';
/* =========================================================
   계정 저장소 (로컬 계정) — 미니게임 · 섯다 공용
   · 정적 사이트라 서버 없이 localStorage 에 계정을 만든다
   · 비밀번호는 계정마다 다른 salt + SHA-256 해시로만 저장한다
   · 자동 로그인(세션) · 로그아웃 · 계정 전환 지원
   · 섯다(/seotda/)와 미니게임(/minigame/)이 같은 origin 이므로
     하나의 계정 저장소(pickle.accounts.v1)를 함께 쓴다.
     예전에 따로 만든 계정(seotda.accounts.v1 · minigame.accounts.v1)은
     첫 로드 때 잃지 않고 공용 계정으로 합친다(닉네임 기준).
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

  /* ---------------- localStorage 도우미 ---------------- */
  function rawGet(k) {
    try { return localStorage.getItem(k); } catch (e) { return null; }
  }
  function rawSet(k, v) {
    try { localStorage.setItem(k, v); } catch (e) { /* ignore */ }
  }
  function rawDel(k) {
    try { localStorage.removeItem(k); } catch (e) { /* ignore */ }
  }
  function readJSON(k) {
    try {
      const v = JSON.parse(localStorage.getItem(k) || 'null');
      return v && typeof v === 'object' ? v : null;
    } catch (e) { return null; }
  }
  function writeJSON(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignore */ }
  }
  /** 브라우저 저장소에 실제로 쓸 수 있는지 — 시크릿 모드·쿠키 차단·용량 초과를 구분하기 위해 */
  function storageAvailable() {
    try {
      const k = '__pickle_storage_test__';
      localStorage.setItem(k, '1');
      const ok = localStorage.getItem(k) === '1';
      localStorage.removeItem(k);
      return ok;
    } catch (e) { return false; }
  }
  /** 쓰고 바로 다시 읽어 확인한다 — 저장이 조용히 실패해 「로그인했는데 반응 없음」이 되는 것을 막는다 */
  function setItemChecked(k, v) {
    try {
      localStorage.setItem(k, v);
      return localStorage.getItem(k) === v;
    } catch (e) { return false; }
  }
  const STORAGE_ERR = '브라우저 저장 공간에 쓸 수 없습니다 — 시크릿(비공개) 모드이거나 저장 공간이 가득 찼는지 확인해 주세요.';

  /* ---------------- 공용(섯다 ↔ 미니게임) 계정 저장소 ---------------- */
  const SHARED = {
    accountsKey: 'pickle.accounts.v1',
    sessionKey: 'pickle.session.v1',
    markKey: 'pickle.migrated.v1',
    backupKey: 'pickle.backup.v1',
  };
  /* 예전에 앱별로 따로 쓰던 계정·데이터 — 첫 로드 때 한 번만 합친다 */
  const LEGACY_APPS = [
    { app: 'seotda', accountsKey: 'seotda.accounts.v1', sessionKey: 'seotda.session.v1', walletPrefix: 'seotda.v3.' },
    { app: 'minigame', accountsKey: 'minigame.accounts.v1', sessionKey: 'minigame.session.v1', profilesKey: 'minigame.profiles.v1' },
  ];

  function blankStore() { return { ver: 1, current: null, accounts: {} }; }

  function sanitizeStore(d) {
    if (!d || typeof d !== 'object' || !d.accounts || typeof d.accounts !== 'object') return blankStore();
    d.ver = 1;
    if (typeof d.current !== 'string') d.current = null;
    return d;
  }

  function findInStore(d, nick) {
    const key = nickKey(nick);
    for (const a of Object.values(d.accounts || {})) {
      if (a && nickKey(a.nick) === key) return a;
    }
    return null;
  }

  /** 프로필 두 벌을 하나로 — 숫자는 더하고 최근 경기는 합친다 */
  function mergeProfile(a, b) {
    const num = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : 0);
    if (!a || typeof a !== 'object') return b || null;
    if (!b || typeof b !== 'object') return a;
    const out = JSON.parse(JSON.stringify(a));
    const sumKeys = ['played', 'wins', 'losses', 'draws', 'rounds', 'roundWins', 'streak', 'bestStreak',
      'early5', 'zeroCatch', 'zeroCaught', 'bestScore'];
    const sumAll = (src) => {
      for (const k of sumKeys) if (src[k] != null) out[k] = num(out[k]) + num(src[k]);
    };
    sumAll(b);
    out.bestStreak = Math.max(num(a.bestStreak), num(b.bestStreak));
    out.bestScore = Math.max(num(a.bestScore), num(b.bestScore));
    out.streak = num(b.lastAt) > num(a.lastAt) ? num(b.streak) : num(a.streak);
    for (const m of ['duel', 'ai']) {
      const sa = (a[m] || {}), sb = (b[m] || {});
      out[m] = {
        played: num(sa.played) + num(sb.played), wins: num(sa.wins) + num(sb.wins),
        losses: num(sa.losses) + num(sb.losses), draws: num(sa.draws) + num(sb.draws),
      };
    }
    for (const c of ['black', 'white']) {
      const sa = ((a.byColor || {})[c] || {}), sb = ((b.byColor || {})[c] || {});
      out.byColor = out.byColor || {};
      out.byColor[c] = { rounds: num(sa.rounds) + num(sb.rounds), wins: num(sa.wins) + num(sb.wins) };
    }
    if (b.tg && typeof b.tg === 'object') {
      const ta = (a.tg || {}), tb = b.tg;
      out.tg = out.tg || {};
      for (const k of ['played', 'wins', 'losses', 'draws', 'tryWins', 'captureWins', 'tryLost', 'captureLost']) {
        out.tg[k] = num(ta[k]) + num(tb[k]);
      }
      for (const k of ['vsAI', 'vsDuel']) {
        const sa = (ta[k] || {}), sb = (tb[k] || {});
        out.tg[k] = {
          played: num(sa.played) + num(sb.played), wins: num(sa.wins) + num(sb.wins),
          losses: num(sa.losses) + num(sb.losses), draws: num(sa.draws) + num(sb.draws),
        };
      }
      out.tg.recent = [].concat(Array.isArray(ta.recent) ? ta.recent : [], Array.isArray(tb.recent) ? tb.recent : [])
        .slice(0, 20);
    }
    const ra = Array.isArray(a.recent) ? a.recent : [];
    const rb = Array.isArray(b.recent) ? b.recent : [];
    out.recent = ra.concat(rb).sort((x, y) => num(y.at) - num(x.at)).slice(0, 20);
    out.tutoSeen = !!(a.tutoSeen || b.tutoSeen);
    out.tgTutoSeen = !!(a.tgTutoSeen || b.tgTutoSeen);
    out.since = Math.min(num(a.since) || Date.now(), num(b.since) || Date.now());
    out.lastAt = Math.max(num(a.lastAt), num(b.lastAt));
    return out;
  }

  /** 계정 id 가 바뀐 만큼 앱 데이터(미니게임 프로필 · 섯다 지갑)도 옮긴다 */
  function remapAppData(idMap, changed) {
    if (!changed.length) return { profiles: false, wallets: 0 };
    let profiles = false, wallets = 0;
    const profs = readJSON('minigame.profiles.v1');
    if (profs) {
      for (const oldId of changed) {
        if (!profs[oldId]) continue;
        const newId = idMap[oldId];
        profs[newId] = mergeProfile(profs[newId], profs[oldId]);
        delete profs[oldId];
        profiles = true;
      }
      if (profiles) writeJSON('minigame.profiles.v1', profs);
    }
    for (const oldId of changed) {
      const from = 'seotda.v3.' + oldId, to = 'seotda.v3.' + idMap[oldId];
      const src = rawGet(from);
      if (src == null) continue;
      if (rawGet(to) == null) {
        rawSet(to, src);
        rawDel(from);
        wallets += 1;
      }
    }
    return { profiles, wallets };
  }

  /**
   * 섯다·미니게임 계정을 하나로 합친다(최초 1회).
   * 되돌릴 수 있게 합치기 전 원본은 pickle.backup.v1 에 그대로 남긴다.
   */
  function migrateShared() {
    const prev = readJSON(SHARED.markKey);
    if (prev && prev.ver >= 1) return prev;

    const d = sanitizeStore(readJSON(SHARED.accountsKey));
    /* 원본 백업 — 첫 합치기 직전 상태 그대로 */
    if (!readJSON(SHARED.backupKey)) {
      const backup = { ver: 1, at: Date.now(), items: {} };
      const keys = [SHARED.accountsKey, SHARED.sessionKey, 'minigame.profiles.v1'];
      for (const app of LEGACY_APPS) keys.push(app.accountsKey, app.sessionKey);
      const legacy = readJSON('seotda.accounts.v1');
      if (legacy && legacy.accounts) {
        for (const a of Object.values(legacy.accounts)) if (a && a.id) keys.push('seotda.v3.' + a.id);
      }
      keys.push('seotda.v3');
      const seen = new Set();
      for (const k of keys) {
        if (!k || seen.has(k)) continue;
        seen.add(k);
        const v = rawGet(k);
        if (v != null) backup.items[k] = v;
      }
      writeJSON(SHARED.backupKey, backup);
    }

    const idMap = {};
    const merged = [];
    let pick = null;
    for (const app of LEGACY_APPS) {
      const st = sanitizeStore(readJSON(app.accountsKey));
      const has = Object.keys(st.accounts).length > 0;
      if (!has) continue;
      const sess = rawGet(app.sessionKey);
      for (const acc of Object.values(st.accounts)) {
        if (!acc || typeof acc.id !== 'string' || typeof acc.nick !== 'string') continue;
        const existing = findInStore(d, acc.nick);
        if (!existing) {
          d.accounts[acc.id] = Object.assign({}, acc, { seen: Number(acc.seen) || 0 });
          idMap[acc.id] = acc.id;
        } else if (existing.id !== acc.id) {
          idMap[acc.id] = existing.id;
          if (existing.hash !== acc.hash) {
            existing.alts = Array.isArray(existing.alts) ? existing.alts : [];
            const alt = { s: String(acc.salt || ''), h: String(acc.hash || '') };
            if (alt.s && alt.h && !existing.alts.some((x) => x && x.h === alt.h)) existing.alts.push(alt);
          }
          existing.seen = Math.max(Number(existing.seen) || 0, Number(acc.seen) || 0, Number(acc.created) || 0);
          merged.push({ app: app.app, nick: existing.nick, from: acc.id, into: existing.id, alt: existing.hash !== acc.hash });
        } else {
          idMap[acc.id] = existing.id;
        }
        const mapped = idMap[acc.id];
        if (sess && sess === acc.id) {
          const seen = Number(acc.seen) || Number(acc.created) || 0;
          if (!pick || seen > pick.seen) pick = { id: mapped, seen };
        }
      }
    }
    const changed = Object.keys(idMap).filter((k) => idMap[k] !== k);
    const moved = remapAppData(idMap, changed);

    if (!d.current || !d.accounts[d.current]) d.current = pick ? pick.id : null;
    writeJSON(SHARED.accountsKey, d);
    if (d.current) rawSet(SHARED.sessionKey, d.current);
    else rawDel(SHARED.sessionKey);

    const mark = {
      ver: 1, at: Date.now(), idMap, merged,
      moved, accounts: Object.keys(d.accounts).length,
    };
    writeJSON(SHARED.markKey, mark);
    return mark;
  }

  /* ---------------- 계정 저장소 ---------------- */
  function store(opts) {
    const accountsKey = opts.accountsKey;
    const sessionKey = opts.sessionKey;
    const minPw = opts.minPw || 4;

    function read() {
      return sanitizeStore(readJSON(accountsKey));
    }
    function write(d) {
      return setItemChecked(accountsKey, JSON.stringify(d));
    }
    function readSession() { return rawGet(sessionKey) || null; }
    function writeSession(id) {
      if (id) return setItemChecked(sessionKey, id);
      rawDel(sessionKey);
      return true;
    }
    function list() {
      const d = read();
      const cur = readSession();
      return Object.values(d.accounts)
        .filter((a) => a && typeof a.id === 'string')
        .map((a) => ({ id: a.id, nick: a.nick, created: Number(a.created) || 0, seen: Number(a.seen) || 0, current: a.id === cur, isAdmin: !!a.isAdmin }))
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
      return get(id) || null;
    }
    function findNick(nick) {
      return findInStore(read(), nick);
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
        if (!write(d)) return null;
        if (!writeSession(a.id)) return null;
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
      if (!storageAvailable()) return { err: STORAGE_ERR };
      const d = read();
      if (findInStore(d, v.nick)) return { err: '이미 같은 닉네임의 계정이 있습니다. 로그인해 주세요.' };
      const id = 'a' + Date.now().toString(36) + rid(4);
      const salt = rid(16);
      const hash = await hashPw(pw, salt);
      const acc = Object.assign({ id, nick: v.nick, salt, hash, created: Date.now(), seen: Date.now() }, extra || {});
      d.accounts[id] = acc;
      d.current = id;
      if (!write(d)) return { err: STORAGE_ERR };
      if (!writeSession(id)) return { err: STORAGE_ERR };
      return { ok: true, account: acc };
    }

    /** 로그인 — 닉네임 + 비밀번호 확인 (합쳐진 계정은 예전 비밀번호도 받는다) */
    async function login(rawNick, rawPw) {
      const nick = normNick(rawNick);
      if (!nick) return { err: '닉네임을 입력해 주세요.' };
      if (!storageAvailable()) return { err: STORAGE_ERR };
      const acc = findNick(nick);
      if (!acc) return { err: '이 기기에는 그 닉네임의 계정이 없습니다 — 처음이면 「계정 만들기」, 다른 기기에서 만든 계정이면 「저장 코드로 계정 복원」을 해 주세요.' };
      if (!acc.salt || !acc.hash) return { err: '이 계정은 아직 비밀번호가 없습니다 — 로그인된 상태에서 「계정」을 열어 비밀번호를 정해 주세요.' };
      const pw = String(rawPw == null ? '' : rawPw);
      let ok = (await hashPw(pw, acc.salt)) === acc.hash;
      if (!ok) {
        for (const alt of (Array.isArray(acc.alts) ? acc.alts : [])) {
          if (alt && alt.s && alt.h && (await hashPw(pw, alt.s)) === alt.h) { ok = true; break; }
        }
      }
      if (!ok) return { err: '비밀번호가 맞지 않습니다.' };
      if (!touch(acc)) return { err: STORAGE_ERR };
      return { ok: true, account: acc };
    }

    function logout() {
      const d = read();
      d.current = null;
      write(d);
      writeSession(null);
    }

    /* ---------------- a211 — 복구 힌트 · 아이디/비밀번호 찾기 ----------------
       답은 평문으로 두지 않고 계정 비밀번호처럼 salt + SHA-256 해시로만 저장한다.
       그래서 '힌트 답이 맞는지'는 언제나 해시 비교로 확인한다(아이디 찾기도 같다). */
    function normAns(raw) {
      return String(raw == null ? '' : raw).trim().toLowerCase().replace(/\s+/g, '');
    }
    /** 이 계정에 등록된 복구 힌트(질문) — 없으면 null */
    function hintQuizOf(id) {
      const a = get(id);
      if (!a || !a.rq) return null;
      return { q: String(a.rq), at: Number(a.rqAt) || 0 };
    }
    function hasHint(id) { return !!hintQuizOf(id); }
    /** 복구 힌트 등록 · 바꾸기 · 지우기(질문을 빈 값으로) */
    async function setHint(id, q, answer) {
      const d = read();
      const a = d.accounts[id];
      if (!a) return { err: '계정을 찾을 수 없습니다.' };
      const qq = String(q == null ? '' : q).trim().slice(0, 40);
      if (!qq) {
        delete a.rq; delete a.rs; delete a.ra; delete a.rqAt;
        write(d);
        return { ok: true, cleared: true };
      }
      const ans = normAns(answer);
      if (ans.length < 2) return { err: '힌트 답은 2자 이상으로 적어 주세요.' };
      const salt = rid(16);
      a.rq = qq;
      a.rs = salt;
      a.ra = await hashPw(ans, salt);
      a.rqAt = Date.now();
      write(d);
      return { ok: true, q: qq };
    }
    /** 힌트 답 확인 — 맞으면 true */
    async function checkHint(id, answer) {
      const a = get(id);
      if (!a || !a.rq || !a.ra || !a.rs) return false;
      const ans = normAns(answer);
      if (!ans.length) return false;
      return (await hashPw(ans, a.rs)) === a.ra;
    }
    /** 비밀번호를 새로 정한다 — 본인 확인(힌트 답 · 저장 코드 · 기기 기록)을 마친 뒤에만 부른다 */
    async function setPw(id, newPw) {
      const d = read();
      const a = d.accounts[id];
      if (!a) return { err: '계정을 찾을 수 없습니다.' };
      const pw = String(newPw == null ? '' : newPw);
      if (pw.length < minPw) return { err: '비밀번호는 ' + minPw + '자 이상으로 해 주세요.' };
      const salt = rid(16);
      a.salt = salt;
      a.hash = await hashPw(pw, salt);
      delete a.alts;            /* 새 비밀번호로 바꾸면 예전 비밀번호는 더 이상 통하지 않는다 */
      a.pwAt = Date.now();
      if (!write(d)) return { err: STORAGE_ERR };
      return { ok: true, account: a };
    }
    /** 지금 비밀번호를 아는 사람이 바꿔 넣기(계정 관리) */
    async function changePw(id, oldPw, newPw) {
      const a = get(id);
      if (!a) return { err: '계정을 찾을 수 없습니다.' };
      const old = String(oldPw == null ? '' : oldPw);
      let ok = (await hashPw(old, a.salt)) === a.hash;
      if (!ok) {
        for (const alt of (Array.isArray(a.alts) ? a.alts : [])) {
          if (alt && alt.s && alt.h && (await hashPw(old, alt.s)) === alt.h) { ok = true; break; }
        }
      }
      if (!ok) return { err: '지금 비밀번호가 맞지 않습니다.' };
      return setPw(id, newPw);
    }
    /** 이 기기에서 최근에 쓴 계정인지 — 보안 질문이 없는 계정의 재설정 안내에 쓴다 */
    function deviceTrust(id, days) {
      const a = get(id);
      if (!a) return { ok: false };
      const seen = Number(a.seen) || Number(a.created) || 0;
      const span = (Number(days) || 90) * 86400000;
      const cur = readSession() === id;
      return { ok: !!seen && (cur || Date.now() - seen <= span), seen, current: cur };
    }
    /** 아이디 찾기 — 닉네임 조각 · 복구 키워드(힌트 답)로 이 기기의 계정을 찾는다 */
    async function search(query) {
      const q = normNick(query && query.nick).toLowerCase();
      const key = String((query && query.key) == null ? '' : query.key).trim();
      const d = read();
      const cur = readSession();
      const out = [];
      for (const a of Object.values(d.accounts)) {
        if (!a || typeof a.id !== 'string') continue;
        if (q && String(a.nick || '').toLowerCase().indexOf(q) < 0) continue;
        if (key && !(await checkHint(a.id, key))) continue;
        out.push({
          id: a.id, nick: a.nick, seen: Number(a.seen) || 0, created: Number(a.created) || 0,
          hasHint: !!a.rq, hint: a.rq ? String(a.rq) : '', current: a.id === cur,
        });
      }
      out.sort((x, y) => (y.seen || 0) - (x.seen || 0));
      return out;
    }

    /** 관리자 모드 — 계정에 남겨 새로고침·재로그인에도 유지된다 */
    function setAdmin(id, on) {
      const d = read();
      const a = d.accounts[id];
      if (!a) return { err: '계정을 찾을 수 없습니다.' };
      if (on) a.isAdmin = true;
      else delete a.isAdmin;
      write(d);
      return { ok: true, account: a };
    }
    function isAdminOf(id) {
      const a = get(id);
      return !!(a && a.isAdmin);
    }

    function rename(id, rawNick) {
      const v = validateNick(rawNick);
      if (v.err) return { err: v.err };
      const d = read();
      const a = d.accounts[id];
      if (!a) return { err: '계정을 찾을 수 없습니다.' };
      const dup = findInStore(d, v.nick);
      if (dup && dup.id !== id) return { err: '이미 같은 닉네임의 계정이 있습니다.' };
      a.nick = v.nick;
      write(d);
      return { ok: true, nick: v.nick };
    }

    /** 다른 기기에서 만든 계정을 저장 코드로 되살린다
     *  · 이 기기에 같은 닉네임 계정이 이미 있으면: 계정 정보(소금·해시)가 같으면 그대로 쓰고,
     *    다르면(비밀번호 재설정 · 새 기기에서 같은 닉네임을 잘못 만든 경우) 저장 코드 쪽으로 맞춘다.
     *    저장 코드는 계정 전체(비밀번호 해시 포함)를 담은 복원 수단이라 코드가 우선한다. */
    function adopt(obj) {
      const v = validateNick(obj && obj.n);
      if (v.err) return { err: '코드에 닉네임이 없습니다.' };
      if (!obj.s || !obj.h) return { err: '계정 정보가 담기지 않은 코드입니다.' };
      if (!storageAvailable()) return { err: STORAGE_ERR };
      const d = read();
      const dup = findInStore(d, v.nick);
      if (dup) {
        const same = dup.hash === obj.h && dup.salt === obj.s;
        if (!same) {
          dup.salt = String(obj.s);
          dup.hash = String(obj.h);
          delete dup.alts;          /* 새 계정 정보로 맞추면 예전 보조 비밀번호는 버린다 */
          dup.pwAt = Date.now();
        }
        dup.seen = Date.now();
        d.current = dup.id;
        if (!write(d)) return { err: STORAGE_ERR };
        if (!writeSession(dup.id)) return { err: STORAGE_ERR };
        return { ok: true, account: dup, existed: true, updated: !same };
      }
      const id = 'a' + Date.now().toString(36) + rid(4);
      const acc = { id, nick: v.nick, salt: String(obj.s), hash: String(obj.h), created: Number(obj.c) || Date.now(), seen: Date.now() };
      d.accounts[id] = acc;
      d.current = id;
      if (!write(d)) return { err: STORAGE_ERR };
      if (!writeSession(id)) return { err: STORAGE_ERR };
      return { ok: true, account: acc, created: true };
    }

    /** 계정 정보가 없는 아주 예전 저장 코드 — 닉네임만으로 이 기기 계정을 만들고,
     *  비밀번호는 나중에 로그인된 상태에서 정하게 둔다(해시를 비워 둔 계정) */
    function adoptOpen(rawNick) {
      const v = validateNick(rawNick);
      if (v.err) return { err: '코드에 닉네임이 없습니다.' };
      if (!storageAvailable()) return { err: STORAGE_ERR };
      const d = read();
      const dup = findInStore(d, v.nick);
      if (dup) {
        if (!touch(dup)) return { err: STORAGE_ERR };
        return { ok: true, account: dup, existed: true };
      }
      const id = 'a' + Date.now().toString(36) + rid(4);
      const acc = { id, nick: v.nick, salt: rid(16), hash: '', created: Date.now(), seen: Date.now() };
      d.accounts[id] = acc;
      d.current = id;
      if (!write(d)) return { err: STORAGE_ERR };
      if (!writeSession(id)) return { err: STORAGE_ERR };
      return { ok: true, account: acc, created: true };
    }

    return {
      list, get, current, findNick, create, login, logout, rename, adopt, adoptOpen, validateNick, hashPw, touch,
      setAdmin, isAdminOf,
      /* a211 — 복구 힌트 · 아이디/비밀번호 찾기 */
      hintQuizOf, hasHint, setHint, checkHint, setPw, changePw, deviceTrust, search, normAns,
      keys: { accountsKey, sessionKey },
    };
  }

  /** 섯다·미니게임이 함께 쓰는 계정 저장소 — 처음 열 때 예전 계정을 합쳐 둔다 */
  function openShared(opts) {
    const o = opts || {};
    let migration = null;
    try { migration = migrateShared(); } catch (e) { migration = { ver: 1, err: String(e && e.message || e) }; }
    const s = store({ accountsKey: SHARED.accountsKey, sessionKey: SHARED.sessionKey, minPw: o.minPw || 4 });
    s.migration = migration;
    s.shared = SHARED;
    return s;
  }

  global.AccountKit = {
    store, openShared, migrateShared, SHARED, mergeProfile,
    sha256Hex, sha256HexJS, b64enc, b64dec, fnv1a, pack, unpack, rid, normNick,
    storageAvailable, STORAGE_ERR,
  };
})(typeof window !== 'undefined' ? window : globalThis);
