'use strict';
/* =========================================================
   섯다 실시간 통신 — 공개 MQTT(WSS) 브로커
   · 접속자 presence (retained + LWT)
   · 방 목록 registry (retained)
   · 방 채널 브로드캐스트 / 개인 채널(내 패 전용)
   ========================================================= */
(function () {
  const NS = 'kaybo0526-minigame-v1';
  const BROKERS = [
    'wss://broker.emqx.io:8084/mqtt',
    'wss://broker.hivemq.com:8884/mqtt',
  ];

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
  let roomChannels = new Set();
  const subs = new Set();
  const presence = new Map();
  const rooms = new Map();
  let hbTimer = null;
  let cb = {};
  let connecting = null;

  const DBG = { topics: [], subacks: [], connects: 0, closes: 0, reconnects: 0 };

  const topic = {
    presence: (id) => `${NS}/presence/${id}`,
    presenceAll: `${NS}/presence/+`,
    rooms: `${NS}/rooms/+`,
    room: (id) => `${NS}/room/${id}`,
    direct: (id, pid) => `${NS}/room/${id}/p/${pid}`,
    registry: (id) => `${NS}/rooms/${id}`,
  };

  function setStatus(s, extra) {
    status = s;
    if (cb.onStatus) cb.onStatus(s, extra || {});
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
    };
    presence.set(msg.sid, next);
    if (cb.onPresence) cb.onPresence(listPresence());
  }

  function listPresence() {
    const now = Date.now();
    const out = [];
    for (const p of presence.values()) {
      const live = p.online && now - p.ts < 75000;
      if (!live) continue;
      out.push({ sid: p.sid, nick: p.nick, me: p.sid === SID });
    }
    out.sort((a, b) => (a.me === b.me ? a.nick.localeCompare(b.nick, 'ko') : (a.me ? -1 : 1)));
    return out;
  }

  /* 방 목록 신선도 — 방장이 10초마다 hb(하트비트)를 retained 로 덮어쓴다.
     hb 가 오래된 방은 이미 죽은 방이다(탭 종료·새로고침·크래시). */
  const ROOM_TTL = 75000;

  function knowRoom(msg) {
    if (!msg || !msg.id) return;
    if (msg.t === 'closed' || msg.closed) {
      rooms.delete(msg.id);
    } else {
      const hb = Number(msg.hb) || Number(msg.ts) || Date.now();
      rooms.set(msg.id, Object.assign({}, msg, { _ts: Date.now(), _hb: hb }));
    }
    if (cb.onRooms) cb.onRooms(listRooms());
  }

  /** retained 가 지워진 방(빈 payload) — 즉시 목록에서 제거 */
  function dropRoom(id) {
    if (!id) return;
    if (!rooms.delete(id)) return;
    if (cb.onRooms) cb.onRooms(listRooms());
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

  function attach() {
    client.on('message', (t, payload) => {
      DBG.topics.push(t);
      if (DBG.topics.length > 40) DBG.topics.shift();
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
        if (cb.onDirect) cb.onDirect(msg);
        return;
      }
      if (joinRoomId && t === topic.room(joinRoomId)) {
        if (cb.onRoomEvent) cb.onRoomEvent(msg);
      }
    });
    client.on('connect', () => {
      DBG.connects++;
      setStatus('on');
      subs.clear();
      for (const s of [topic.presenceAll, topic.rooms]) sub(s);
      reSubscribeRoom();
      publishPresence(true);
      startHeartbeat();
      if (cb.onUp) cb.onUp();
    });
    client.on('close', () => {
      DBG.closes++;
      if (status !== 'off') setStatus('off');
      stopHeartbeat();
    });
    client.on('reconnect', () => { DBG.reconnects++; });
    client.on('offline', () => setStatus('off'));
    client.on('error', () => { /* 다음 브로커로 재시도 */ });
  }

  function startHeartbeat() {
    stopHeartbeat();
    hbTimer = setInterval(() => publishPresence(true), 25000);
  }
  function stopHeartbeat() {
    if (hbTimer) { clearInterval(hbTimer); hbTimer = null; }
  }

  function sub(t) {
    if (!client || !client.connected) return;
    const key = t;
    if (subs.has(key)) return;
    subs.add(key);
    client.subscribe(t, { qos: 0 }, (err, granted) => {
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
    client.publish(t, encode(obj), Object.assign({ qos: 0, retain: false }, opts || {}));
    return true;
  }

  function publishPresence(online) {
    if (!nick) return;
    publish(topic.presence(SID), { sid: SID, nick, ts: Date.now(), online: !!online }, { retain: true });
  }

  /** 접속 시도: 브로커를 차례로 시도 */
  function connect(newNick) {
    nick = newNick || nick || '익명';
    if (client && client.connected) { publishPresence(true); return Promise.resolve(true); }
    if (connecting) return connecting;
    const url = BROKERS[brokerIdx % BROKERS.length];
    setStatus('connecting', { broker: url });
    connecting = new Promise((resolve) => {
      let settled = false;
      const done = (ok) => {
        if (settled) return;
        settled = true;
        connecting = null;
        if (!ok) {
          try { if (client) client.end(true); } catch (e) { /* ignore */ }
          client = null;
          brokerIdx++;
          setStatus('fail');
        }
        resolve(ok);
      };
      try {
        client = window.mqtt.connect(url, {
          clientId: CLIENT_ID,
          clean: true,
          keepalive: 30,
          reconnectPeriod: 3000,
          connectTimeout: 9000,
          protocolVersion: 4,
          will: {
            topic: topic.presence(SID),
            payload: encode({ sid: SID, nick, ts: Date.now(), online: false }),
            qos: 0, retain: true,
          },
        });
      } catch (e) {
        done(false);
        return;
      }
      attach();
      client.once('connect', () => done(true));
      client.once('error', () => setTimeout(() => { if (!client || !client.connected) done(false); }, 1500));
      setTimeout(() => { if (!client || !client.connected) done(false); }, 12000);
    });
    return connecting;
  }

  function reSubscribeRoom() {
    for (const id of roomChannels) {
      sub(topic.room(id));
      sub(topic.direct(id, SID));
    }
  }

  window.MGNet = {
    get debug() { return { subs: [...subs], topics: DBG.topics.slice(-12), subacks: DBG.subacks.slice(-12), connects: DBG.connects, closes: DBG.closes, reconnects: DBG.reconnects, brokerIdx }; },
    NS, SID, rid,
    get broker() { return BROKERS[brokerIdx % BROKERS.length]; },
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
    connect, publishPresence,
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
    publishRegistry(room) { return room && room.id ? publish(topic.registry(room.id), Object.assign({}, room, { hb: Date.now(), ts: Date.now() }), { retain: true }) : false; },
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
    disconnect(online) {
      stopHeartbeat();
      if (client && client.connected) {
        publishPresence(online === false ? false : false);
        try { client.end(true); } catch (e) { /* ignore */ }
      }
      client = null;
      setStatus('idle');
    },
    /** 방장이 방을 닫을 때 */
    closeRoom(roomId) { this.clearRegistry(roomId); },
  };

  const PRESENCE_TTL = 75000;
  /* 내가 방장인 방 — 탭을 닫을 때 retained 를 지워 유령 방을 남기지 않는다 */
  let hostRoomId = null;

  window.addEventListener('beforeunload', () => {
    try { publishPresence(false); } catch (e) { /* ignore */ }
    try {
      if (hostRoomId && client) client.publish(topic.registry(hostRoomId), '', { qos: 0, retain: true });
    } catch (e) { /* ignore */ }
  });
})();
