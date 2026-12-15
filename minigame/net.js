'use strict';
/* =========================================================
   실시간 통신 — 공개 MQTT(WSS) 브로커 (v3 · 안정화)
   · 접속자 presence (retained + LWT)
   · 방 목록 registry (retained) — 브로커 키를 함께 실어 브로커가 갈라져도 목록이 섞이지 않게
   · 방 채널 브로드캐스트 / 개인 채널(내 패 전용)
   · 지수 백오프 재연결 · 브로커 자동 폴백 · 모바일 복귀(resume) 즉시 복구
   ========================================================= */
(function () {
  const NS = 'kaybo0526-minigame-v1';
  const APP = 'minigame';
  /* 서바이벌 전용 운영 토픽(순위·친구·관리자) — 섯다(kaybo0526-seotda-v2)와 겹치지 않게 분리 */
  const SYSNS = 'kaybo0526-minigame-v2';
  /* 주 브로커 + 예비 브로커. 키는 방 목록에 함께 실려 같은 브로커끼리만 보인다. */
  const BROKERS = [
    { key: 'emqx', url: 'wss://broker.emqx.io:8084/mqtt' },
    { key: 'hivemq', url: 'wss://broker.hivemq.com:8884/mqtt' },
    { key: 'mosq', url: 'wss://test.mosquitto.org:8081/mqtt' },
  ];
  const KEEPALIVE = 20;           /* 모바일 친화 — 20초 */
  const PRESENCE_TTL = 60000;     /* presence 신선도 */
  const ROOM_TTL = 75000;         /* 방장 하트비트 신선도 */
  const STALE_MS = 30000;         /* 연결은 살아있다는데 30초 넘게 아무 패킷도 없으면 의심 */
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
  const CLIENT_ID = 'mg1' + SID + rid(4);

  let client = null;
  let brokerIdx = 0;
  let status = 'idle';
  let nick = '';
  let joinRoomId = null;
  let hostRoomId = null;
  const roomChannels = new Set();
  const subs = new Set();
  const presence = new Map();
  const rooms = new Map();
  /* 순위표 — 계정별 retained 한 줄(오프라인 계정도 남는다) */
  const board = new Map();
  let accId = '';
  let frTopic = '';
  let adminFlag = false;
  let hbTimer = null;
  let watchTimer = null;
  let retryTimer = null;
  let retryNo = 0;
  let failStreak = 0;
  let lastRx = 0;
  let cb = {};
  let connecting = null;
  let gen = 0;                       /* 접속 시도 세대 — 늦게 끝난 옛 시도가 새 상태를 덮지 않게 */
  let wantUp = false;                /* 사용자가 연결을 원하는 상태인가 */
  let hiddenSince = 0;

  const DBG = {
    topics: [], subacks: [], connects: 0, closes: 0, reconnects: 0,
    resumes: 0, failovers: 0, rx: 0, tx: 0, lastErr: '',
  };

  const topic = {
    presence: (id) => `${NS}/presence/${id}`,
    presenceAll: `${NS}/presence/+`,
    rooms: `${NS}/rooms/+`,
    room: (id) => `${NS}/room/${id}`,
    direct: (id, pid) => `${NS}/room/${id}/p/${pid}`,
    registry: (id) => `${NS}/rooms/${id}`,
    /* --- 서바이벌 운영(SYSNS) --- */
    lb: (id) => `${SYSNS}/lb/${id}`,
    lbAll: `${SYSNS}/lb/+`,
    fr: (id) => `${SYSNS}/fr/${id}`,
    sys: `${SYSNS}/sys/config`,
    sysNotice: `${SYSNS}/sys/notice`,
    sysCmd: (id) => `${SYSNS}/sys/cmd/${id}`,
  };

  const brokerKey = () => (BROKERS[brokerIdx % BROKERS.length] || BROKERS[0]).key;
  const brokerUrl = () => (BROKERS[brokerIdx % BROKERS.length] || BROKERS[0]).url;

  function setStatus(s, extra) {
    if (status === s && !extra) return;
    status = s;
    if (cb.onStatus) { try { cb.onStatus(s, extra || {}); } catch (e) { /* ignore */ } }
  }

  function encode(obj) {
    try { return JSON.stringify(obj); } catch (e) { return '{}'; }
  }

  function decode(buf) {
    try {
      const txt = buf.toString();
      if (!txt) return null;
      return JSON.parse(txt);
    } catch (e) { return null; }
  }

  function knowPresence(msg) {
    if (!msg || !msg.sid) return;
    const prev = presence.get(msg.sid);
    const next = {
      sid: msg.sid,
      nick: msg.nick || (prev && prev.nick) || '익명',
      ts: Number(msg.ts) || Date.now(),
      online: msg.online !== false,
      admin: !!msg.admin,
      aid: String(msg.aid || (prev && prev.aid) || ''),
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
      out.push({ sid: p.sid, nick: p.nick, me: p.sid === SID, admin: !!p.admin, id: p.aid || '', lastSeen: Number(p.ts) || 0 });
    }
    out.sort((a, b) => (a.me === b.me ? a.nick.localeCompare(b.nick, 'ko') : (a.me ? -1 : 1)));
    return out;
  }

  /* ---- 순위표 retained 한 줄 ---- */
  function knowBoard(msg) {
    if (!msg || !msg.id) return;
    board.set(String(msg.id), Object.assign({}, msg, { _rx: Date.now() }));
    if (cb.onBoard) { try { cb.onBoard(listBoard()); } catch (e) { /* ignore */ } }
  }
  function dropBoard(id) {
    if (!id || !board.delete(String(id))) return;
    if (cb.onBoard) { try { cb.onBoard(listBoard()); } catch (e) { /* ignore */ } }
  }
  function listBoard() {
    return [...board.values()].filter((r) => r && r.id);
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

  /** retained 가 지워진 방(빈 payload) — 즉시 목록에서 제거 */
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
      /* 다른 브로커에 있는 방은 보이지 않는다 — 목록과 참가가 갈라지지 않게 */
      if (r.b && r.b !== brokerKey()) continue;
      out.push(r);
    }
    out.sort((a, b) => (b.at || b._ts || 0) - (a.at || a._ts || 0));
    return out;
  }

  function startHeartbeat() {
    if (hbTimer) { clearInterval(hbTimer); hbTimer = null; }
    hbTimer = setInterval(() => publishPresence(true), 18000);
    if (watchTimer) { clearInterval(watchTimer); watchTimer = null; }
    watchTimer = setInterval(() => {
      if (!wantUp) return;
      if (!client || !client.connected) return;
      /* 연결은 살아있다는데 오래 조용하면 소켓이 죽은 것 — 스스로 다시 붙는다 */
      if (lastRx && Date.now() - lastRx > STALE_MS) forceReconnect('stale');
    }, 5000);
  }
  function stopHeartbeat() {
    if (hbTimer) { clearInterval(hbTimer); hbTimer = null; }
    if (watchTimer) { clearInterval(watchTimer); watchTimer = null; }
  }

  /** 친구 요청 토픽 — 닉네임(소문자) 기준. 닉네임이 바뀌면 다시 구독한다 */
  function subFriend() {
    if (!client || !client.connected) return;
    if (frTopic) { unsub(topic.fr(frTopic)); frTopic = ''; }
    const key = String(nick || '').trim().toLowerCase();
    if (!key) return;
    frTopic = key;
    sub(topic.fr(key));
  }

  function attach(c, myGen) {
    c.on('message', (t, payload) => {
      if (myGen !== gen) return;
      DBG.topics.push(t);
      if (DBG.topics.length > 40) DBG.topics.shift();
      lastRx = Date.now();
      /* 운영 토픽 — 관리자 설정·공지(retained)와 내 계정 명령 · 친구 · 순위 */
      if (t === topic.sys || t === topic.sysNotice || t.startsWith(`${SYSNS}/sys/cmd/`)) {
        const txt = payload.toString();
        const kind = t === topic.sys ? 'config' : t === topic.sysNotice ? 'notice' : 'cmd';
        const data = txt ? decode(payload) : null;
        if (cb.onSys) { try { cb.onSys(kind, data, t); } catch (e) { /* ignore */ } }
        return;
      }
      if (t.startsWith(`${SYSNS}/lb/`)) {
        const txt = payload.toString();
        if (!txt) { dropBoard(t.slice(`${SYSNS}/lb/`.length)); return; }
        const bmsg = decode(payload);
        if (bmsg) knowBoard(bmsg);
        return;
      }
      if (t.startsWith(`${SYSNS}/fr/`)) {
        const fmsg = decode(payload);
        if (fmsg && cb.onFriend) { try { cb.onFriend(fmsg); } catch (e) { /* ignore */ } }
        return;
      }
      /* 방 목록 토픽은 빈 payload(빈 retained)도 의미가 있다 — 방 파괴 신호 */
      if (t.startsWith(`${NS}/rooms/`)) {
        const txt = payload.toString();
        if (!txt) { dropRoom(t.slice(`${NS}/rooms/`.length)); return; }
        const rmsg = decode(payload);
        if (rmsg) knowRoom(rmsg);
        return;
      }
      const msg = decode(payload);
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
    c.on('packetreceive', () => { if (myGen === gen) lastRx = Date.now(); });
    c.on('connect', () => {
      if (myGen !== gen) return;
      DBG.connects++;
      failStreak = 0; retryNo = 0;
      if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
      lastRx = Date.now();
      setStatus('on', { broker: brokerKey() });
      subs.clear();
      for (const s of [topic.presenceAll, topic.rooms, topic.lbAll, topic.sys, topic.sysNotice]) sub(s);
      subFriend();
      sub(topic.sysCmd(SID));
      if (accId) sub(topic.sysCmd(accId));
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
    c.on('reconnect', () => { if (myGen === gen) DBG.reconnects++; });
    c.on('offline', () => { if (myGen === gen && wantUp) setStatus('retry', { broker: brokerKey() }); });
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

  function teardown() {
    const c = client;
    client = null;
    if (!c) return;
    try { c.removeAllListeners && c.removeAllListeners(); } catch (e) { /* ignore */ }
    try { c.end(true); } catch (e) { /* ignore */ }
  }

  /** 지금 브로커를 버리고 (또는 잠깐 붙었다 끊고) 새로 연결한다 */
  function forceReconnect(why) {
    if (!wantUp) return;
    gen++;
    connecting = null;
    teardown();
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
    const qos = t.includes('/room/') ? 1 : 0;
    client.subscribe(t, { qos }, (err, granted) => {
      DBG.subacks.push({ t, err: err ? String(err.message || err) : '', granted: granted ? granted.length : -1 });
      if (DBG.subacks.length > 24) DBG.subacks.shift();
    });
  }
  function unsub(t) {
    subs.delete(t);
    if (client && client.connected) client.unsubscribe(t, {}, () => {});
  }

  function publish(t, obj, opts) {
    if (!client || !client.connected) return false;
    const o = Object.assign({ qos: 0, retain: false }, opts || {});
    client.publish(t, encode(obj), o);
    DBG.tx++;
    return true;
  }

  function publishPresence(online) {
    if (!nick) return;
    const now = Date.now();
    const body = { sid: SID, nick, ts: now, online: !!online, admin: !!adminFlag, aid: accId || '' };
    /* 내 presence 는 브로커가 나에게 되돌려 주지 않는다 — 로컬에도 적어 둔다 */
    knowPresence(Object.assign({}, body));
    publish(topic.presence(SID), body, { retain: true });
  }

  /** 접속 시도: 브로커를 차례로 시도. 성공하면 끝, 실패하면 백오프 후 다음 브로커 */
  function connect(newNick) {
    nick = newNick || nick || '익명';
    if (!wantUp) wantUp = true;
    if (!connecting && client && client.connected) { publishPresence(true); return Promise.resolve(true); }
    if (connecting) return connecting;
    const myGen = ++gen;
    const url = brokerUrl();
    setStatus('connecting', { broker: brokerKey() });
    connecting = new Promise((resolve) => {
      let settled = false;
      const c = (() => {
        try {
          return window.mqtt.connect(url, {
            clientId: CLIENT_ID,
            clean: true,
            keepalive: KEEPALIVE,
            reconnectPeriod: 0,        /* 재연결은 우리가 직접 (브로커 폴백·백오프) */
            connectTimeout: 9000,
            protocolVersion: 4,
            resubscribe: false,
            will: {
              topic: topic.presence(SID),
              payload: encode({ sid: SID, nick, ts: Date.now(), online: false }),
              qos: 0, retain: true,
            },
          });
        } catch (e) {
          DBG.lastErr = String((e && e.message) || e);
          return null;
        }
      })();
      const done = (ok) => {
        if (settled) return;
        settled = true;
        if (connecting) connecting = null;
        if (ok) { resolve(true); return; }
        if (myGen !== gen) { resolve(false); return; }
        if (c) { try { c.removeAllListeners && c.removeAllListeners(); c.end(true); } catch (e) { /* ignore */ } }
        if (client === c) client = null;
        failStreak++;
        if (failStreak >= 2) {
          /* 두 번 실패하면 다음 브로커로 — 목록·참가가 갈라지지 않게 키를 함께 실어 보낸다 */
          brokerIdx++;
          failStreak = 0;
          DBG.failovers++;
        }
        setStatus('retry', { broker: brokerKey() });
        scheduleReconnect();
        resolve(false);
      };
      if (!c) { done(false); return; }
      client = c;
      attach(c, myGen);
      c.once('connect', () => done(true));
      c.once('error', () => setTimeout(() => { if (!c.connected) done(false); }, 1200));
      setTimeout(() => { if (myGen === gen && !c.connected) done(false); }, 10500);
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
      /* 백그라운드에 오래 있다 돌아오면 소켓은 이미 죽어 있다 — 바로 새로 붙는다 */
      forceReconnect(why || 'resume');
      return;
    }
    if (lastRx && Date.now() - lastRx > STALE_MS) { forceReconnect(why || 'stale'); return; }
    publishPresence(true);
    if (cb.onResume) { try { cb.onResume({ why: why || 'resume', away: since }); } catch (e) { /* ignore */ } }
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { hiddenSince = Date.now(); return; }
      resume('visibility');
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
        lastErr: DBG.lastErr, brokerIdx, broker: brokerKey(), status,
      };
    },
    NS, APP, SID, rid,
    SYSNS,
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
      if (client && client.connected) { subFriend(); publishPresence(true); }
    },
    connect,
    forceReconnect,
    resume,
    publishPresence,
    presenceList: listPresence,
    roomList: listRooms,
    /* ---- 순위 · 친구 · 관리자 (서바이벌 전용 토픽) ---- */
    boardList: listBoard,
    publishLb(rec) {
      if (!rec || !rec.id) return false;
      knowBoard(rec);
      return publish(topic.lb(String(rec.id)), rec, { retain: true });
    },
    publishFriend(obj) {
      if (!obj || !obj.to) return false;
      return publish(topic.fr(String(obj.to).trim().toLowerCase()), obj, { qos: 1 });
    },
    publishSysConfig(cfg) {
      return publish(topic.sys, Object.assign({ src: SID }, cfg || {}), { retain: true });
    },
    publishSysNotice(payload) {
      return publish(topic.sysNotice, Object.assign({ src: SID }, payload || {}), { retain: true });
    },
    publishSysCmd(target, cmd) {
      if (!target) return false;
      return publish(topic.sysCmd(String(target)), Object.assign({ src: SID }, cmd || {}), { qos: 1 });
    },
    setAdmin(on) {
      adminFlag = !!on;
      if (client && client.connected) publishPresence(true);
    },
    /** 로그인한 계정 — 친구·명령 토픽 구독을 이 계정으로 맞춘다 */
    setAccount(id) {
      const next = String(id || '');
      if (next === accId) return;
      const prev = accId;
      accId = next;
      if (!client || !client.connected) return;
      if (prev) unsub(topic.sysCmd(prev));
      subFriend();
      if (accId) sub(topic.sysCmd(accId));
    },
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
    sendRoom(obj) { return joinRoomId ? publish(topic.room(joinRoomId), obj, { qos: 1 }) : false; },    sendDirect(pid, obj) { return joinRoomId ? publish(topic.direct(joinRoomId, pid), obj, { qos: 1 }) : false; },
    /** 지금 들어가 있지 않은 방에도 보낸다 — 관리자 강제 폭파 등 */
    publishToRoom(id, obj) { return id ? publish(topic.room(id), obj, { qos: 1 }) : false; },
    publishRegistry(room) {
      if (!room || !room.id) return false;
      return publish(topic.registry(room.id), Object.assign({}, room, { b: brokerKey(), hb: Date.now(), ts: Date.now() }), { retain: true });
    },
    /** 방 파괴 — retained 를 비워 브로커에서도 완전히 지운다(새 접속자에게 유령 방이 안 뜨게) */
    clearRegistry(roomId) {
      if (!roomId) return false;
      let ok = false;
      if (client && client.connected) {
        try { client.publish(topic.registry(roomId), '', { qos: 0, retain: true }); ok = true; } catch (e) { /* ignore */ }
      }
      dropRoom(roomId);
      return ok;
    },
    /** 로컬 목록에서만 지운다(브로커 retained 는 그대로) */
    forgetRoom(roomId) { dropRoom(roomId); },
    registryOf(roomId) { return roomId ? (rooms.get(roomId) || null) : null; },
    presenceOf(sid) { return sid ? (presence.get(sid) || null) : null; },
    get roomTTL() { return ROOM_TTL; },
    get presenceTTL() { return PRESENCE_TTL; },
    setHostRoom(id) { hostRoomId = id || null; },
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
        try { client.end(true); } catch (e) { /* ignore */ }
      }
      client = null;
      setStatus('idle');
    },
    /** 방장이 방을 닫을 때 */
    closeRoom(roomId) { this.clearRegistry(roomId); },
  };

  /* 새로고침·닫기 — presence 만 내리고 방은 유예(75초 TTL) 뒤에 정리된다.
     모바일에서 앱을 잠깐 벗어나는 것만으로 방이 사라지지 않게 한다. */
  window.addEventListener('pagehide', () => { try { publishPresence(false); } catch (e) { /* ignore */ } });
  window.addEventListener('beforeunload', () => { try { publishPresence(false); } catch (e) { /* ignore */ } });
  window.__NET__ = window.MGNet;
  void hostRoomId;
})();
