'use strict';
/* =========================================================
   실시간 통신 — Firebase Realtime Database (v4 · v2.3.1)
   · 예전 공개 MQTT 브로커 대신 Firebase RTDB(싱가포르)로 그대로 옮겼다.
     바깥에 보이는 API(MGNet)와 토픽 이름은 그대로라 app.js 호출부는 손대지 않았다.
   · 접속자 presence   survival/presence/{sid}   — onDisconnect().remove() 로 유령 접속자 자동 정리
   · 방 목록 registry  survival/rooms/{id}       — 방장이 나가면 onDisconnect().remove() 로 유령 방 자동 정리
   · 방 채널 survival/room/{방}/m/{키} · 개인 채널 survival/dm/{방}/{사람}/m/{키}
       → 밀어 넣는 목록(push). 30초 지난 메시지는 주기적으로 청소해 DB 가 비대해지지 않는다.
   · Firebase 키에는 . # $ [ ] / 를 쓸 수 없어 %XX 로 피한다(enc/dec).
   · 재연결은 SDK 가 알아서 — .info/connected 로 상태를 따라가고, 실패하면 백오프 재시도.
   ========================================================= */
(function () {
  const NS = 'kaybo0526-minigame-v1';        /* 내부 토픽 이름 — 예전과 같은 모양 유지(호환) */
  const APP = 'minigame';
  const DB_URL = 'https://seotda-3458e-default-rtdb.asia-southeast1.firebasedatabase.app';
  const ROOT = 'survival';                   /* RTDB 안에서 서바이벌이 쓰는 구역 */
  const BROKERS = [{ key: 'Firebase', url: DB_URL }];
  const PRESENCE_TTL = 60000;     /* presence 신선도 */
  const ROOM_TTL = 75000;         /* 방장 하트비트 신선도 */
  const LIST_TTL = 30000;         /* 방·개인 채널 메시지 보관 시간 — 지나면 청소 */
  const PRUNE_MS = 12000;         /* 청소 주기 */
  const BACKOFF = [600, 1200, 2400, 4000, 6500, 9000, 12000];

  function rid(n) {
    const abc = 'abcdefghijkmnpqrstuvwxyz23456789';
    let s = '';
    for (let i = 0; i < n; i++) s += abc[Math.floor(Math.random() * abc.length)];
    return s;
  }

  function sessionId() {
    let s = null;
    try { s = sessionStorage.getItem('minigame.sid'); } catch (e) { /* ignore */ }
    if (!s) {
      s = rid(10);
      try { sessionStorage.setItem('minigame.sid', s); } catch (e) { /* ignore */ }
    }
    return s;
  }

  const SID = sessionId();

  let db = null;
  let client = null;
  let status = 'idle';
  let nick = '';
  let joinRoomId = null;
  let hostRoomId = null;
  const roomChannels = new Set();
  const subs = new Set();
  const presence = new Map();
  const rooms = new Map();
  let hbTimer = null;
  let retryTimer = null;
  let retryNo = 0;
  let failStreak = 0;
  let lastRx = 0;
  let cb = {};
  let connecting = null;
  let gen = 0;
  let wantUp = false;
  let hiddenSince = 0;

  const DBG = {
    topics: [], subacks: [], connects: 0, closes: 0, reconnects: 0,
    resumes: 0, failovers: 0, rx: 0, tx: 0, lastErr: '', prunes: 0,
  };

  const topic = {
    presence: (id) => `${NS}/presence/${id}`,
    presenceAll: `${NS}/presence/+`,
    rooms: `${NS}/rooms/+`,
    room: (id) => `${NS}/room/${id}`,
    direct: (id, pid) => `${NS}/room/${id}/p/${pid}`,
    registry: (id) => `${NS}/rooms/${id}`,
  };

  const brokerKey = () => (BROKERS[0] || {}).key || 'Firebase';
  const brokerUrl = () => (BROKERS[0] || {}).url || DB_URL;

  function setStatus(s, extra) {
    if (status === s && !extra) return;
    status = s;
    if (cb.onStatus) { try { cb.onStatus(s, extra || {}); } catch (e) { /* ignore */ } }
  }

  function encode(obj) {
    try { return JSON.stringify(obj); } catch (e) { return '{}'; }
  }

  /* ---------------------------------------------------------
     토픽 이름 ↔ Firebase 경로
     --------------------------------------------------------- */
  const BAD_KEY = new RegExp('[.#$/\\[\\]%\\x00-\\x1f\\x7f]', 'g');
  function enc(k) {
    if (k === '+') return '+';
    return String(k == null ? '' : k).replace(BAD_KEY, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'));
  }
  function dec(k) {
    return String(k == null ? '' : k).replace(/%([0-9A-Fa-f]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
  }

  let seq = 0;
  function cutoffKey(ts) { return Math.floor(ts).toString(36).padStart(9, '0'); }
  /* 메시지 키 앞 9자리 = 보낸 시각(36진수 ms). 구독 시점보다 이만큼 오래된 것만 「접속 전」으로 본다. */
  const LIST_OLD_MS = 2500;
  function keyTime(k) {
    const head = String(k || '').slice(0, 9);
    if (!/^[0-9a-z]{9}$/.test(head)) return 0;
    const ts = parseInt(head, 36);
    return Number.isFinite(ts) ? ts : 0;
  }
  function msgKey() {
    const ts = cutoffKey(Date.now());
    seq = (seq + 1) % 1296;
    return ts + '-' + seq.toString(36).padStart(2, '0') + Math.floor(Math.random() * 1296).toString(36).padStart(2, '0');
  }

  const KIND = {
    presence: 'map', rooms: 'map',
    room: 'list', dm: 'list',
  };

  function chan(t) {
    const p = String(t).slice(NS.length + 1).split('/');
    const wc = p[p.length - 1] === '+';
    const head = p[0];
    const k = (i) => enc(p[i]);
    let segs;
    if (head === 'room' && p[2] === 'p') segs = [ROOT, 'dm', k(1), k(3)];
    else if (head === 'room') segs = [ROOT, 'room', k(1)];
    else segs = [ROOT, head, k(1)].filter((x) => x !== undefined);
    return { segs, wc, head, kind: KIND[head] || 'value' };
  }

  /* ---------------------------------------------------------
     청소 — 오래된 밀어넣기 메시지 지우기
     --------------------------------------------------------- */
  const prunePaths = new Map();
  let pruneTimer = null;

  function touchPrune(path) {
    if (!path) return;
    if (!prunePaths.has(path)) prunePaths.set(path, 0);
    if (pruneTimer) return;
    pruneTimer = setInterval(runPrune, PRUNE_MS);
  }

  function runPrune() {
    if (!db || !client || !client.connected) return;
    const now = Date.now();
    const cut = cutoffKey(now - LIST_TTL);
    for (const [path, last] of prunePaths) {
      if (now - last < PRUNE_MS - 500) continue;
      prunePaths.set(path, now);
      const ref = db.ref(path);
      ref.orderByKey().endAt(cut).once('value').then((snap) => {
        if (!snap.exists()) return;
        const upd = {};
        let n = 0;
        snap.forEach((ch) => { upd[ch.key] = null; n++; });
        if (!n) return;
        DBG.prunes++;
        ref.update(upd).catch(() => { /* ignore */ });
      }).catch(() => { /* ignore */ });
    }
  }

  /* ---------------------------------------------------------
     연결 객체 — 예전 mqtt 클라이언트와 같은 모양(on/subscribe/publish/end)
     --------------------------------------------------------- */
  function fire(c, ev, a, b) {
    const hs = c._h[ev];
    if (!hs || !hs.length) return;
    for (const fn of hs.slice()) { try { fn(a, b); } catch (e) { /* ignore */ } }
  }

  function safeStr(v) {
    try { return JSON.stringify(v); } catch (e) { return '{}'; }
  }

  function parseJSON(txt) {
    try { return JSON.parse(txt); } catch (e) { return null; }
  }

  function emit(c, t, txt) {
    if (c._dead) return;
    DBG.rx++;
    DBG.topics.push(t);
    if (DBG.topics.length > 40) DBG.topics.shift();
    lastRx = Date.now();
    fire(c, 'message', t, txt);
  }

  function fbDb() {
    try {
      const fb = (typeof window !== 'undefined') ? window.firebase : null;
      if (!fb || !fb.database) return null;
      let app = null;
      try { app = (fb.apps && fb.apps.length) ? fb.apps[0] : fb.initializeApp({ databaseURL: DB_URL }); } catch (e) { app = (fb.apps && fb.apps[0]) || null; }
      if (!app) return null;
      return fb.database(app);
    } catch (e) {
      DBG.lastErr = 'firebase init: ' + ((e && e.message) || e);
      return null;
    }
  }

  /** 밀어넣기 목록 구독 — 접속 전에 쌓여 있던 메시지는 흘려보내고 새 메시지만 전한다.
      v2.3.1 — 메시지 키에 적힌 시각으로 판단한다.
      예전에는 「구독 직전 목록을 한 번 읽어 그 안에 있던 키는 버리기」였는데,
      목록을 읽는 사이에 도착한 메시지까지 버려서 방 상태·내 패가 늦게 붙는 일이 있었다. */
  function subList(c, t, base) {
    const ref = db.ref(base);
    touchPrune(base);
    const since = Date.now() - LIST_OLD_MS;
    const offs = [];
    const seen = new Set();
    const order = [];
    const deliver = (k, v) => {
      if (seen.has(k)) return;
      seen.add(k);
      order.push(k);
      if (order.length > 400) seen.delete(order.shift());
      emit(c, t, safeStr(v));
    };
    const ha = ref.on('child_added', (snap) => {
      if (c._dead) return;
      lastRx = Date.now();
      const ts = keyTime(snap.key);
      if (ts && ts < since) { seen.add(snap.key); return; }   /* 접속 전 메시지 */
      deliver(snap.key, snap.val());
    });
    offs.push(() => ref.off('child_added', ha));
    return () => { for (const f of offs) { try { f(); } catch (e) { /* ignore */ } } };
  }

  function subTopic(c, t) {
    const ch = chan(t);
    const offs = [];
    if (ch.kind === 'list' && !ch.wc) {
      return subList(c, t, ch.segs.join('/') + '/m');
    }
    if (ch.kind === 'map' && ch.wc) {
      const base = ch.segs.slice(0, -1).join('/');
      const ref = db.ref(base);
      const prefix = t.slice(0, -1);
      const isPresence = ch.head === 'presence';
      const add = (snap) => emit(c, prefix + dec(snap.key), safeStr(snap.val()));
      const rem = (snap) => {
        const k = dec(snap.key);
        emit(c, prefix + k, isPresence ? JSON.stringify({ sid: k, nick: '', ts: Date.now(), online: false }) : '');
      };
      const ha = ref.on('child_added', add);
      const hc = ref.on('child_changed', add);
      const hr = ref.on('child_removed', rem);
      offs.push(() => { ref.off('child_added', ha); ref.off('child_changed', hc); ref.off('child_removed', hr); });
      return () => { for (const f of offs) { try { f(); } catch (e) { /* ignore */ } } };
    }
    const ref = db.ref(ch.segs.join('/'));
    const h = ref.on('value', (snap) => {
      const v = snap.val();
      emit(c, t, v == null ? '' : safeStr(v));
    });
    offs.push(() => ref.off('value', h));
    return () => { for (const f of offs) { try { f(); } catch (e) { /* ignore */ } } };
  }

  function makeConn(myGen) {
    const c = {
      connected: false,
      _h: { message: [], connect: [], close: [], error: [], reconnect: [] },
      _subs: new Map(),
      _offs: [],
      _dead: false,
    };
    c.on = (ev, fn) => { (c._h[ev] = c._h[ev] || []).push(fn); return c; };
    c.once = (ev, fn) => {
      const wrap = (a) => {
        try { c.off(ev, wrap); } catch (e) { /* ignore */ }
        try { fn(a); } catch (e) { /* ignore */ }
      };
      return c.on(ev, wrap);
    };
    c.off = (ev, fn) => {
      const hs = c._h[ev];
      if (!hs) return c;
      const i = hs.indexOf(fn);
      if (i >= 0) hs.splice(i, 1);
      return c;
    };
    c.removeAllListeners = () => { for (const k of Object.keys(c._h)) c._h[k] = []; };
    c.subscribe = (t) => {
      if (c._dead || !db || !c.connected) return;
      if (c._subs.has(t)) return;
      c._subs.set(t, subTopic(c, t));
      DBG.subacks.push({ t, err: '', granted: 1 });
      if (DBG.subacks.length > 24) DBG.subacks.shift();
    };
    c.unsubscribe = (t) => {
      const off = c._subs.get(t);
      if (!off) return;
      c._subs.delete(t);
      try { off(); } catch (e) { /* ignore */ }
    };
    c.publish = (t, payload, opts) => {
      if (c._dead || !db || !c.connected) return false;
      return writeTopic(t, payload, opts || {});
    };
    c._armRoom = () => {
      if (!db || !c.connected) return;
      try {
        if (!hostRoomId) return;
        const rRef = db.ref(`${ROOT}/rooms/${enc(hostRoomId)}`);
        if (typeof document !== 'undefined' && document.hidden) rRef.onDisconnect().cancel().catch(() => { /* ignore */ });
        else rRef.onDisconnect().remove().catch(() => { /* ignore */ });
      } catch (e) { /* ignore */ }
    };
    c._arm = () => {
      if (!db || !c.connected) return;
      try { db.ref(`${ROOT}/presence/${enc(SID)}`).onDisconnect().remove().catch(() => { /* ignore */ }); } catch (e) { /* ignore */ }
      c._armRoom();
    };
    c.end = (hard) => {
      if (c._dead) return;
      c._dead = true;
      c.connected = false;
      for (const off of c._subs.values()) { try { off(); } catch (e) { /* ignore */ } }
      c._subs.clear();
      for (const f of c._offs) { try { f(); } catch (e) { /* ignore */ } }
      c._offs.length = 0;
      try { c._h.message = []; c._h.connect = []; c._h.close = []; } catch (e) { /* ignore */ }
      if (hard && db) { try { db.goOffline(); } catch (e) { /* ignore */ } }
    };

    const infoRef = db.ref('.info/connected');
    const onInfo = (snap) => {
      if (c._dead) return;
      const on = snap.val() === true;
      if (on === c.connected) return;
      c.connected = on;
      if (on) {
        lastRx = Date.now();
        failStreak = 0;
        c._arm();
        fire(c, 'connect');
      } else {
        for (const off of c._subs.values()) { try { off(); } catch (e) { /* ignore */ } }
        c._subs.clear();
        if (wantUp) fire(c, 'close');
      }
    };
    infoRef.on('value', onInfo);
    c._offs.push(() => infoRef.off('value', onInfo));
    void myGen;
    return c;
  }

  function writeTopic(t, payload, opts) {
    if (!db) return false;
    const ch = chan(t);
    const path = ch.segs.join('/');
    let txt = payload == null ? '' : String(payload);
    let val = null;
    if (txt && txt !== 'null') {
      try { val = JSON.parse(txt); } catch (e) { return false; }
    }
    const empty = !txt || txt === 'null';
    try {
      if (ch.kind === 'list') {
        if (empty) { db.ref(path).remove(); touchPrune(path + '/m'); return true; }
        db.ref(path + '/m/' + msgKey()).set(val);
        touchPrune(path + '/m');
        DBG.tx++;
        return true;
      }
      if (empty || (typeof val === 'object' && val && !Object.keys(val).length)) db.ref(path).remove();
      else db.ref(path).set(val);
      DBG.tx++;
      return true;
    } catch (e) {
      DBG.lastErr = String((e && e.message) || e);
      return false;
    }
  }

  /* ---------------------------------------------------------
     접속자 · 방 목록
     --------------------------------------------------------- */
  function knowPresence(msg) {
    if (!msg || !msg.sid) return;
    const prev = presence.get(msg.sid);
    const next = {
      sid: msg.sid,
      nick: msg.nick || (prev && prev.nick) || '익명',
      ts: Number(msg.ts) || Date.now(),
      online: msg.online !== false,
    };
    presence.set(msg.sid, next);
    if (cb.onPresence) { try { cb.onPresence(listPresence()); } catch (e) { /* ignore */ } }
  }

  function listPresence() {
    const now = Date.now();
    const out = [];
    for (const p of presence.values()) {
      const live = p.online && now - p.ts < PRESENCE_TTL;
      if (!live) continue;
      out.push({ sid: p.sid, nick: p.nick, me: p.sid === SID });
    }
    out.sort((a, b) => (a.me === b.me ? a.nick.localeCompare(b.nick, 'ko') : (a.me ? -1 : 1)));
    return out;
  }

  function knowRoom(msg) {
    if (!msg || !msg.id) return;
    if (msg.t === 'closed' || msg.closed) {
      rooms.delete(msg.id);
    } else {
      const hb = Number(msg.hb) || Number(msg.ts) || Date.now();
      rooms.set(msg.id, Object.assign({}, msg, { _ts: Date.now(), _hb: hb }));
    }
    if (cb.onRooms) { try { cb.onRooms(listRooms()); } catch (e) { /* ignore */ } }
  }

  function dropRoom(id) {
    if (!id) return;
    if (!rooms.delete(id)) return;
    if (cb.onRooms) { try { cb.onRooms(listRooms()); } catch (e) { /* ignore */ } }
  }

  function listRooms() {
    const now = Date.now();
    const out = [];
    for (const r of rooms.values()) {
      if (now - (r._hb || r._ts || 0) > ROOM_TTL) continue;
      if (r.closed) continue;
      out.push(r);
    }
    out.sort((a, b) => (b.at || b._ts || 0) - (a.at || a._ts || 0));
    return out;
  }

  function startHeartbeat() {
    if (hbTimer) { clearInterval(hbTimer); hbTimer = null; }
    hbTimer = setInterval(() => publishPresence(true), 18000);
  }
  function stopHeartbeat() {
    if (hbTimer) { clearInterval(hbTimer); hbTimer = null; }
  }

  /* ---------------------------------------------------------
     연결 관리
     --------------------------------------------------------- */
  function attach(c, myGen) {
    c.on('message', (t, payload) => {
      if (myGen !== gen) return;
      const txt = payload == null ? '' : String(payload);
      /* 방 목록 — 빈 값은 방이 지워졌다는 신호 */
      if (t.startsWith(`${NS}/rooms/`)) {
        if (!txt) { dropRoom(t.slice(`${NS}/rooms/`.length)); return; }
        const rmsg = parseJSON(txt);
        if (rmsg) knowRoom(rmsg);
        return;
      }
      if (!txt) return;
      const msg = parseJSON(txt);
      if (!msg) return;
      if (t.startsWith(`${NS}/presence/`)) { knowPresence(msg); return; }
      if (joinRoomId && t === topic.direct(joinRoomId, SID)) {
        if (cb.onDirect) { try { cb.onDirect(msg); } catch (e) { /* ignore */ } }
        return;
      }
      if (joinRoomId && t === topic.room(joinRoomId)) {
        if (cb.onRoomEvent) { try { cb.onRoomEvent(msg); } catch (e) { /* ignore */ } }
      }
    });
    c.on('connect', () => {
      if (myGen !== gen) return;
      DBG.connects++;
      failStreak = 0; retryNo = 0;
      if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
      lastRx = Date.now();
      setStatus('on', { broker: brokerKey() });
      subs.clear();
      for (const s of [topic.presenceAll, topic.rooms]) sub(s);
      reSubscribeRoom();
      publishPresence(true);
      startHeartbeat();
      if (cb.onUp) { try { cb.onUp({ reconnect: DBG.connects > 1 }); } catch (e) { /* ignore */ } }
    });
    c.on('close', () => {
      if (myGen !== gen) return;
      DBG.closes++;
      stopHeartbeat();
      subs.clear();
      if (!wantUp) { setStatus('idle'); return; }
      setStatus('retry', { broker: brokerKey() });
      scheduleReconnect();
    });
    c.on('error', (err) => { DBG.lastErr = String((err && err.message) || err || ''); });
  }

  function scheduleReconnect(immediate) {
    if (!wantUp) return;
    if (retryTimer) clearTimeout(retryTimer);
    const base = immediate ? 0 : BACKOFF[Math.min(retryNo, BACKOFF.length - 1)];
    const jitter = immediate ? 0 : Math.floor(Math.random() * 400);
    retryNo++;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (!wantUp) return;
      if (client && client.connected) return;
      connect(nick);
    }, base + jitter);
  }

  function teardown(hard) {
    const c = client;
    client = null;
    if (!c) {
      if (hard && db) { try { db.goOffline(); } catch (e) { /* ignore */ } }
      return;
    }
    try { c.end(hard); } catch (e) { /* ignore */ }
  }

  function forceReconnect(why) {
    if (!wantUp) return;
    gen++;
    connecting = null;
    teardown(true);
    stopHeartbeat();
    retryNo = 0;
    DBG.reconnects++;
    setStatus('connecting', { broker: brokerKey(), why: why || '' });
    connect(nick);
  }

  function sub(t) {
    if (!client || !client.connected) return;
    if (subs.has(t)) return;
    subs.add(t);
    client.subscribe(t);
  }
  function unsub(t) {
    subs.delete(t);
    if (client) client.unsubscribe(t);
  }

  function publish(t, obj, opts) {
    if (!client || !client.connected) return false;
    return client.publish(t, encode(obj), opts || {});
  }

  function publishPresence(online) {
    if (!nick) return;
    const now = Date.now();
    knowPresence({ sid: SID, nick, ts: now, online: !!online });
    publish(topic.presence(SID), { sid: SID, nick, ts: now, online: !!online }, { retain: true });
  }

  function connect(newNick) {
    nick = newNick || nick || '익명';
    if (!wantUp) wantUp = true;
    if (!connecting && client && client.connected) { publishPresence(true); return Promise.resolve(true); }
    if (connecting) return connecting;
    const myGen = ++gen;
    if (client && !client.connected) teardown(false);
    if (!db) db = fbDb();
    if (!db) {
      DBG.lastErr = DBG.lastErr || 'firebase sdk 없음';
      failStreak++;
      setStatus('retry', { broker: brokerKey() });
      scheduleReconnect();
      return Promise.resolve(false);
    }
    setStatus('connecting', { broker: brokerKey() });
    connecting = new Promise((resolve) => {
      let settled = false;
      const c = makeConn(myGen);
      const done = (ok) => {
        if (settled) return;
        settled = true;
        if (connecting) connecting = null;
        if (ok) { resolve(true); return; }
        if (myGen !== gen) { resolve(false); return; }
        if (client === c) teardown(false);
        failStreak++;
        setStatus('retry', { broker: brokerKey() });
        scheduleReconnect();
        resolve(false);
      };
      client = c;
      attach(c, myGen);
      c.once('connect', () => done(true));
      c.once('error', () => setTimeout(() => { if (!c.connected) done(false); }, 1200));
      setTimeout(() => { if (myGen === gen && !c.connected) done(false); }, 10500);
      try { db.goOnline(); } catch (e) { /* ignore */ }
    });
    return connecting;
  }

  function reSubscribeRoom() {
    for (const id of roomChannels) {
      sub(topic.room(id));
      sub(topic.direct(id, SID));
    }
  }

  /* ---- 모바일 복귀 · 네트워크 전환 ---- */
  function resume(why) {
    if (!wantUp) return;
    if (typeof document !== 'undefined' && document.hidden) { hiddenSince = Date.now(); return; }
    const since = hiddenSince ? Date.now() - hiddenSince : 0;
    hiddenSince = 0;
    DBG.resumes++;
    if (!client || !client.connected) {
      forceReconnect(why || 'resume');
      return;
    }
    publishPresence(true);
    if (cb.onResume) { try { cb.onResume({ why: why || 'resume', away: since }); } catch (e) { /* ignore */ } }
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { hiddenSince = Date.now(); if (client && client.connected) client._armRoom(); return; }
      resume('visibility');
      if (client && client.connected) client._arm();
    });
    window.addEventListener('pageshow', (e) => { if (e && e.persisted) resume('pageshow'); });
  }
  window.addEventListener('online', () => { retryNo = 0; resume('online'); });
  window.addEventListener('offline', () => {
    stopHeartbeat();
    if (wantUp) setStatus('off', { reason: 'offline' });
  });
  window.addEventListener('focus', () => { if (hiddenSince) resume('focus'); });

  window.MGNet = {
    get debug() {
      return {
        subs: [...subs], topics: DBG.topics.slice(-12), subacks: DBG.subacks.slice(-12),
        connects: DBG.connects, closes: DBG.closes, reconnects: DBG.reconnects,
        resumes: DBG.resumes, failovers: DBG.failovers, rx: DBG.rx, tx: DBG.tx,
        lastErr: DBG.lastErr, brokerIdx: 0, broker: brokerKey(), status,
        db: DB_URL, root: ROOT, prunes: DBG.prunes,
      };
    },
    NS, APP, SID, rid,
    BROKERS,
    get broker() { return brokerKey(); },
    get brokerUrl() { return brokerUrl(); },
    get status() { return status; },
    get connected() { return !!(client && client.connected); },
    get nick() { return nick; },
    init(handlers) { cb = handlers || {}; },
    setNick(n) {
      const v = String(n || '').slice(0, 10);
      if (v === nick) return;
      nick = v;
      if (client && client.connected) publishPresence(true);
    },
    connect,
    forceReconnect,
    resume,
    publishPresence,
    presenceList: listPresence,
    roomList: listRooms,
    // 방 목록 구독은 접속 시 자동
    enterRoom(roomId) {
      joinRoomId = roomId;
      roomChannels.add(roomId);
      if (client && client.connected) {
        sub(topic.room(roomId));
        sub(topic.direct(roomId, SID));
      }
    },
    leaveRoom() {
      const id = joinRoomId;
      joinRoomId = null;
      if (id) roomChannels.delete(id);
      if (id && client && client.connected) {
        unsub(topic.room(id));
        unsub(topic.direct(id, SID));
      }
    },
    get roomId() { return joinRoomId; },
    sendRoom(obj) { return joinRoomId ? publish(topic.room(joinRoomId), obj) : false; },
    sendDirect(pid, obj) { return joinRoomId ? publish(topic.direct(joinRoomId, pid), obj) : false; },
    publishRegistry(room) {
      if (!room || !room.id) return false;
      return publish(topic.registry(room.id), Object.assign({}, room, { b: brokerKey(), hb: Date.now(), ts: Date.now() }), { retain: true });
    },
    /** 방 파괴 — 노드를 지워 새 접속자에게 유령 방이 안 뜨게 한다 */
    clearRegistry(roomId) {
      if (!roomId) return false;
      let ok = false;
      if (client && client.connected) ok = client.publish(topic.registry(roomId), '', { retain: true });
      dropRoom(roomId);
      return ok;
    },
    /** 로컬 목록에서만 지운다(서버 노드는 그대로) */
    forgetRoom(roomId) { dropRoom(roomId); },
    registryOf(roomId) { return roomId ? (rooms.get(roomId) || null) : null; },
    presenceOf(sid) { return sid ? (presence.get(sid) || null) : null; },
    get roomTTL() { return ROOM_TTL; },
    get presenceTTL() { return PRESENCE_TTL; },
    setHostRoom(id) {
      const next = id ? String(id) : null;
      if (next === hostRoomId) return;
      const prev = hostRoomId;
      hostRoomId = next;
      if (!db || !client || !client.connected) return;
      if (prev && prev !== next) {
        /* 내가 방장이던 방은 내가 다른 방으로 옮겨 간 순간 사라져야 한다.
           다른 사람이 방장을 이어받았으면(hostId 가 나가 아님) 그대로 둔다. */
        const p = `${ROOT}/rooms/${enc(prev)}`;
        try { db.ref(p).onDisconnect().cancel().catch(() => { /* ignore */ }); } catch (e) { /* ignore */ }
        try {
          db.ref(p).once('value').then((s) => {
            const v = s.val();
            if (!v) return;
            const mine = (v.hostId != null) ? String(v.hostId) === SID : String(v.id || '') === prev;
            if (mine) db.ref(p).remove().catch(() => { /* ignore */ });
          }).catch(() => { /* ignore */ });
        } catch (e) { /* ignore */ }
      }
      if (next) client._armRoom();
    },
    setRegStatus(roomId, patch) {
      const r = rooms.get(roomId);
      if (!r) return;
      const next = Object.assign({}, r, patch, { ts: Date.now() });
      rooms.set(roomId, Object.assign(next, { _ts: Date.now() }));
      if (cb.onRooms) cb.onRooms(listRooms());
    },
    disconnect() {
      wantUp = false;
      stopHeartbeat();
      if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
      gen++;
      connecting = null;
      if (client && client.connected) {
        publishPresence(false);
        try { client.publish(topic.presence(SID), '', { retain: true }); } catch (e) { /* ignore */ }
      }
      teardown(true);
      setStatus('idle');
    },
    /** 방장이 방을 닫을 때 */
    closeRoom(roomId) { this.clearRegistry(roomId); },
  };

  window.addEventListener('pagehide', () => { try { publishPresence(false); } catch (e) { /* ignore */ } });
  window.addEventListener('beforeunload', () => { try { publishPresence(false); } catch (e) { /* ignore */ } });
  window.__NET__ = window.MGNet;
})();
