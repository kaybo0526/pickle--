'use strict';
/* =========================================================
   실시간 통신 — 공개 MQTT(WSS) 브로커 (v3 · 안정화)
   · 접속자 presence (retained + LWT)
   · 방 목록 registry (retained) — 브로커 키를 함께 실어 브로커가 갈라져도 목록이 섞이지 않게
   · 방 채널 브로드캐스트 / 개인 채널(내 패 전용)
   · 지수 백오프 재연결 · 브로커 자동 폴백 · 모바일 복귀(resume) 즉시 복구
   ========================================================= */
(function () {
  const NS = 'kaybo0526-seotda-v2';
  const APP = 'seotda';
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
    try { s = sessionStorage.getItem('seotda.sid'); } catch (e) { /* ignore */ }
    if (!s) {
      s = rid(10);
      try { sessionStorage.setItem('seotda.sid', s); } catch (e) { /* ignore */ }
    }
    return s;
  }

  const SID = sessionId();
  const CLIENT_ID = 'sd2' + SID + rid(4);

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
  /* 리더보드 — 계정별 retained 한 줄(오프라인 계정도 남는다) */
  const board = new Map();
  let lastLb = null;                  /* 마지막으로 올린 내 순위 기록 — 하트비트마다 lastSeen 만 새로 찍어 다시 올린다 */
  let accId = '';
  let adminFlag = false;              /* 이 접속이 관리자 계정인가 — presence 로 함께 알린다 */
  let streakN = 0;                    /* 현재 연승 — presence 로 함께 알려 좌석에 불꽃 배지로 띄운다 */
  let recentN = [];                   /* a211 — 최근 10경기(공개) — presence 로 함께 알린다 */
  let tagN = '';                      /* v2.13.0 — 플레이 성향 「무슨형」 — presence 로 함께 알린다 */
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
    lb: (id) => `${NS}/lb/${id}`,
    lbAll: `${NS}/lb/+`,
    fr: (id) => `${NS}/fr/${id}`,
    /* a212 — 친구 요청·수락은 유저별 retained 메일박스에 남긴다
       · frq/{받는사람}/{보낸사람} : 친구 요청(수락·거절 전까지 브로커에 보관)
       · fra/{받는사람}/{보낸사람} : 수락·거절 답장(보낸 사람이 접속할 때 받는다)
       보낸 사람·받는 사람 한 쌍마다 토픽이 하나라, 여러 명이 요청해도 서로 덮어쓰지 않는다. */
    frq: (toId) => `${NS}/frq/${toId}`,
    fra: (toId) => `${NS}/fra/${toId}`,
    frqTopic: (toId, fromId) => `${NS}/frq/${toId}/${fromId}`,
    fraTopic: (toId, fromId) => `${NS}/fra/${toId}/${fromId}`,
    /* a212 — 친구끼리 무료 💎1 보석 선물(retained) · 받음 확인 */
    gift: (toId) => `${NS}/fg/${toId}`,
    giftTopic: (toId, fromId) => `${NS}/fg/${toId}/${fromId}`,
    giftAck: (toId) => `${NS}/fga/${toId}`,
    giftAckTopic: (toId, fromId) => `${NS}/fga/${toId}/${fromId}`,
    /* 관리자 콘솔 — retained 설정·공지와 계정별 명령 */
    sys: `${NS}/sys/config`,
    sysNotice: `${NS}/sys/notice`,
    sysCmd: (id) => `${NS}/sys/cmd/${id}`,
    /* a210 — 🎁 전체 뿌리기(retained · 1인 1회 수령)와 🎉 이벤트 목록(retained) */
    sysGift: `${NS}/sys/broadcast`,
    sysEvents: `${NS}/sys/events`,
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

  /* 화면에 실제로 보이는 값만 비교하는 지문 — 하트비트(ts)만 바뀐 presence 는 다시 그리지 않는다.
     접속자 20명이 18초마다 하트비트를 쏘면 1분에 60번 넘게 좌석·순위표를 다시 그려 UI 가 버벅였다. */
  let presenceSig = '';
  function presenceStamp(list) {
    return list.length + '|' + list.map((p) => `${p.sid}:${p.accId}:${p.nick}:${p.admin ? 1 : 0}:${p.streak}:${p.tag}`).join(',');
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
      streak: Math.max(0, Math.round(Number(msg.streak) || 0)),
      /* a211 — 최근 10경기(공개 정보). 없으면 직전 값을 그대로 둔다 */
      recent: Array.isArray(msg.recent) ? msg.recent.slice(0, 10).filter((x) => x && typeof x === 'object')
        : ((prev && prev.recent) || []),
      /* a212 — 계정 id. 한 사람이 여러 탭(세션)으로 붙어도 한 명으로 센다 */
      accId: String(msg.accId || (prev && prev.accId) || ''),
      /* v2.13.0 — 플레이 성향 태그(없으면 직전 값 유지) */
      tag: String(msg.tag != null ? msg.tag : ((prev && prev.tag) || '')).slice(0, 8),
    };
    presence.set(msg.sid, next);
    const list = listPresence();
    const sig = presenceStamp(list);
    if (sig === presenceSig) return;          /* 보이는 값이 그대로 — 다시 그리지 않는다 */
    presenceSig = sig;
    if (cb.onPresence) { try { cb.onPresence(list); } catch (e) { /* ignore */ } }
  }

  function listPresence() {
    const now = Date.now();
    const out = [];
    const byAcc = new Map();
    for (const p of presence.values()) {
      const live = p.online === true && now - (Number(p.ts) || 0) < PRESENCE_TTL;
      if (!live) continue;
      const e = {
        sid: p.sid, accId: String(p.accId || ''), nick: p.nick, me: p.sid === SID, admin: !!p.admin,
        streak: Math.max(0, Math.round(Number(p.streak) || 0)), lastSeen: Number(p.ts) || 0, recent: p.recent || [],
        tag: String(p.tag || ''),
      };
      /* a212 — 같은 계정이 여러 탭·기기로 붙어 있어도 한 사람으로 센다(가장 최근 하트비트만 남긴다) */
      if (e.accId) {
        const prev = byAcc.get(e.accId);
        if (prev) {
          if (e.lastSeen > prev.lastSeen) { e.me = e.me || prev.me; byAcc.set(e.accId, e); }
          else { prev.me = prev.me || e.me; }
          continue;
        }
        byAcc.set(e.accId, e);
      }
      out.push(e);
    }
    /* 계정 id 가 없는 옛 기록(이전 버전이 남긴 retained)은 같은 닉네임의 계정 기록이 있으면 겹쳐 보이지 않게 뺀다 */
    const accNicks = new Set(out.filter((e) => e.accId).map((e) => String(e.nick || '').trim().toLowerCase()));
    const list = out.filter((e) => e.accId || !accNicks.has(String(e.nick || '').trim().toLowerCase()));
    list.sort((a, b) => (a.me === b.me ? a.nick.localeCompare(b.nick, 'ko') : (a.me ? -1 : 1)));
    return list;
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

  function knowBoard(msg) {
    if (!msg || !msg.id) return;
    const id = String(msg.id);
    board.set(id, Object.assign({}, msg, { _rx: Date.now() }));
    if (cb.onBoard) { try { cb.onBoard(listBoard()); } catch (e) { /* ignore */ } }
  }
  function dropBoard(id) {
    if (!id || !board.delete(id)) return;
    if (cb.onBoard) { try { cb.onBoard(listBoard()); } catch (e) { /* ignore */ } }
  }
  function listBoard() {
    return [...board.values()].filter((r) => r && r.id);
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

  /** 내 순위 기록의 lastSeen 만 갱신해 다시 올린다 — 접속해 있는 동안 「방금 전」으로 보이게 */
  function refreshLbSeen() {
    if (!lastLb || !accId) return false;
    const now = Date.now();
    const body = Object.assign({}, lastLb, { lastSeen: now, at: now });
    knowBoard(body);
    return publish(topic.lb(accId), body, { retain: true });
  }

  function startHeartbeat() {
    if (hbTimer) { clearInterval(hbTimer); hbTimer = null; }
    hbTimer = setInterval(() => {
      publishPresence(true);
      /* v2.18.1 — presence 만 18초마다. 순위 기록(retained 1KB)은 36초마다 통째로 다시 올리지 않는다.
         접속 중 표시는 presence(ts) 로 판단하므로 기록을 되풀이해 올릴 이유가 없다(트래픽 1/3 절감). */
    }, 18000);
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

  function attach(c, myGen) {
    c.on('message', (t, payload) => {
      if (myGen !== gen) return;
      DBG.topics.push(t);
      if (DBG.topics.length > 40) DBG.topics.shift();
      lastRx = Date.now();
      /* 관리자 콘솔 — 설정·공지(retained)와 내 계정 명령 */
      if (t === topic.sys || t === topic.sysNotice || t === topic.sysGift || t === topic.sysEvents || t.startsWith(`${NS}/sys/cmd/`)) {
        const txt = payload.toString();
        const kind = t === topic.sys ? 'config' : t === topic.sysNotice ? 'notice'
          : t === topic.sysGift ? 'gift' : t === topic.sysEvents ? 'events' : 'cmd';
        const data = txt ? decode(payload) : null;
        if (cb.onSys) { try { cb.onSys(kind, data, t); } catch (e) { /* ignore */ } }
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
      /* 리더보드 · 친구 — 빈 retained 는 지워진 기록 */
      if (t.startsWith(`${NS}/lb/`)) {
        const txt = payload.toString();
        if (!txt) { dropBoard(t.slice(`${NS}/lb/`.length)); return; }
        const bmsg = decode(payload);
        if (bmsg) knowBoard(bmsg);
        return;
      }
      if (t.startsWith(`${NS}/fr/`)) {
        const fmsg = decode(payload);
        if (fmsg && cb.onFriend) { try { cb.onFriend(fmsg, 'fr'); } catch (e) { /* ignore */ } }
        return;
      }
      /* a212 — 친구 메일박스(보관됨): 요청은 frq, 수락·거절 답장은 fra */
      if (t.startsWith(`${NS}/frq/`) || t.startsWith(`${NS}/fra/`)) {
        const txt = payload.toString();
        if (!txt) return;                       /* 지워진 retained — 처리 끝 */
        const parts = t.split('/');
        const fmsg = decode(payload);
        if (!fmsg) return;
        if (cb.onFriend) { try { cb.onFriend(fmsg, parts[1] === 'frq' ? 'q' : 'a'); } catch (e) { /* ignore */ } }
        return;
      }
      /* a212 — 친구끼리 무료 💎1 보석 선물·받음 확인(보관됨) */
      if (t.startsWith(`${NS}/fg/`) || t.startsWith(`${NS}/fga/`)) {
        const txt = payload.toString();
        if (!txt) return;
        const parts = t.split('/');
        const gmsg = decode(payload);
        if (!gmsg) return;
        if (parts[1] === 'fg') { if (cb.onFriendGift) { try { cb.onFriendGift(gmsg); } catch (e) { /* ignore */ } } }
        else if (cb.onFriendGiftAck) { try { cb.onFriendGiftAck(gmsg); } catch (e) { /* ignore */ } }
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
      for (const s of [topic.presenceAll, topic.rooms, topic.lbAll, topic.sys, topic.sysNotice, topic.sysGift, topic.sysEvents]) sub(s);
      if (accId) {
        sub(topic.fr(accId));
        /* a212 — 친구 요청·답장·보석 선물은 오프라인에도 보관되는 retained 메일박스로 받는다 */
        sub(`${topic.frq(accId)}/+`);
        sub(`${topic.fra(accId)}/+`);
        sub(`${topic.gift(accId)}/+`);
        sub(`${topic.giftAck(accId)}/+`);
      }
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
    /* v2.18.1 — presence 는 「지금 접속 중」을 알리는 작은 신호만 싣는다.
       최근 10경기(recent)는 순위 기록(lb)에 이미 있으므로 18초마다 통째로 다시 보내지 않는다. */
    const body = { sid: SID, nick, ts: now, online: !!online, admin: !!adminFlag, streak: streakN, accId: accId || '' };
    if (tagN) body.tag = tagN;
    /* 내 presence 는 브로커가 나에게 되돌려 주지 않는다 — 로컬에도 적어 둔다 */
    knowPresence(Object.assign({}, body));
    publish(topic.presence(SID), body, { retain: true });
  }

  /** a212 — 접속을 내릴 때: 접속 표시(retained)와 순위 기록의 online 을 즉시 내린다 */
  function offlineNow() {
    if (nick) { try { publishPresence(false); } catch (e) { /* ignore */ } }
    if (accId && lastLb) {
      try {
        const now = Date.now();
        const body = Object.assign({}, lastLb, { id: accId, online: false, lastSeen: now, at: now });
        lastLb = body;
        publish(topic.lb(accId), body, { retain: true });
      } catch (e) { /* ignore */ }
    }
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

  window.SDNet = {
    get debug() {
      return {
        subs: [...subs], topics: DBG.topics.slice(-12), subacks: DBG.subacks.slice(-12),
        connects: DBG.connects, closes: DBG.closes, reconnects: DBG.reconnects,
        resumes: DBG.resumes, failovers: DBG.failovers, rx: DBG.rx, tx: DBG.tx,
        lastErr: DBG.lastErr, brokerIdx, broker: brokerKey(), status,
      };
    },
    NS, APP, SID, rid,
    BROKERS,
    get broker() { return brokerKey(); },
    get brokerUrl() { return brokerUrl(); },
    get status() { return status; },
    get connected() { return !!(client && client.connected); },
    /** 접속자 목록·좌석·방 정보에 실을 관리자 표시 */
    setAdmin(v) {
      const on = !!v;
      if (on === adminFlag) return;
      adminFlag = on;
      if (client && client.connected) publishPresence(true);
      else knowPresence({ sid: SID, nick, ts: Date.now(), online: true, admin: on });
    },
    /** 현재 연승을 presence 에 싣는다 — 방 좌석의 불꽃 배지가 이 값을 읽는다 */
    setStreak(n) {
      const v = Math.max(0, Math.round(Number(n) || 0));
      if (v === streakN) return v;
      streakN = v;
      if (client && client.connected) publishPresence(true);
      else knowPresence({ sid: SID, nick, ts: Date.now(), online: true, admin: adminFlag, streak: v });
      return v;
    },
    /** a211 — 최근 10경기(공개 정보). v2.18.1 — 순위 기록(lb)에 실리므로 presence 발행은 하지 않는다
       (판이 끝날 때마다 접속자 전원에게 수백 바이트를 다시 뿌리던 원인) */
    setRecent(list) {
      const arr = Array.isArray(list) ? list.slice(0, 10) : [];
      const sig = JSON.stringify(arr);
      if (sig === JSON.stringify(recentN)) return recentN;
      recentN = arr;
      return recentN;
    },
    /** v2.13.0 — 플레이 성향 「무슨형」을 presence 에 싣는다 — 좌석·접속자·순위 태그가 이 값을 읽는다 */
    setTag(v) {
      const s = String(v || '').slice(0, 8);
      if (s === tagN) return s;
      tagN = s;
      if (client && client.connected) publishPresence(true);
      else knowPresence({ sid: SID, nick, ts: Date.now(), online: true, admin: adminFlag, streak: streakN, tag: tagN });
      return s;
    },
    get tag() { return tagN; },
    get recent() { return recentN; },
    get streak() { return streakN; },
    get isAdmin() { return adminFlag; },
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
    /* ---- 리더보드 ---- */
    /** 내 계정 id — 친구 요청을 받을 주소이자 리더보드 키 */
    setAccount(id) {
      const v = String(id || '');
      if (v === accId) return;
      const was = accId;
      accId = v;
      if (was && client && client.connected) {
        unsub(topic.fr(was)); unsub(topic.sysCmd(was));
        unsub(`${topic.frq(was)}/+`); unsub(`${topic.fra(was)}/+`);
        unsub(`${topic.gift(was)}/+`); unsub(`${topic.giftAck(was)}/+`);
      }
      if (accId && client && client.connected) {
        sub(topic.fr(accId)); sub(topic.sysCmd(accId));
        sub(`${topic.frq(accId)}/+`); sub(`${topic.fra(accId)}/+`);
        sub(`${topic.gift(accId)}/+`); sub(`${topic.giftAck(accId)}/+`);
      }
      /* 접속 표시에도 계정 id 를 실어 다시 올린다 — 한 사람을 계정 단위로 센다 */
      if (nick && client && client.connected) publishPresence(true);
    },
    get accountId() { return accId; },
    /** 내 기록을 retained 로 올린다 — 접속을 끊어도 브로커에 남아 순위에 계속 보인다 */
    publishLb(rec) {
      if (!rec || !accId) return false;
      const now = Date.now();
      const body = Object.assign({}, rec, { id: accId, online: true, lastSeen: now, at: now });
      lastLb = body;
      knowBoard(body);
      return publish(topic.lb(accId), body, { retain: true });
    },
    /** 내 순위 기록의 최근 접속 시각만 갱신(관리자 콘솔의 「N분 전」 표시용) */
    refreshLbSeen,
    /** 내 기록 지우기(로그아웃 등) */
    clearLb() {
      if (!accId) return false;
      let ok = false;
      if (client && client.connected) {
        try { client.publish(topic.lb(accId), '', { qos: 0, retain: true }); ok = true; } catch (e) { /* ignore */ }
      }
      dropBoard(accId);
      lastLb = null;
      return ok;
    },
    /** 관리자 — 남의 순위 기록(rettained)을 지운다 */
    clearBoardOf(id) {
      if (!id) return false;
      let ok = false;
      if (client && client.connected) {
        try { client.publish(topic.lb(String(id)), '', { qos: 0, retain: true }); ok = true; } catch (e) { /* ignore */ }
      }
      dropBoard(String(id));
      return ok;
    },
    boardList: listBoard,
    boardOf(id) { return id ? (board.get(String(id)) || null) : null; },
    /** 친구 요청/수락 — 상대 계정 주소로 보낸다(보관됨: 상대가 나중에 접속해도 남는다) */
    sendFriend(toId, obj) {
      if (!toId || !obj) return false;
      const fromId = accId || (obj.from && obj.from.id) || '';
      const body = Object.assign({}, obj, { fromId: String(fromId), to: String(toId), at: Date.now() });
      if (obj.t === 'req') {
        if (!fromId) return false;
        return publish(topic.frqTopic(String(toId), String(fromId)), body, { qos: 1, retain: true });
      }
      if (obj.t === 'acc' || obj.t === 'rej') {
        if (!fromId) return false;
        return publish(topic.fraTopic(String(toId), String(fromId)), body, { qos: 1, retain: true });
      }
      /* 방 초대는 지금 한 번만 가면 되는 알림 — 보관하지 않는다 */
      return publish(topic.fr(String(toId)), body, { qos: 1 });
    },
    /** a212 — 처리 끝난 친구 요청·답장의 retained 를 비운다 */
    clearFriendReq(fromId) {
      if (!accId || !fromId) return false;
      let ok = false;
      if (client && client.connected) {
        try { client.publish(topic.frqTopic(accId, String(fromId)), '', { qos: 0, retain: true }); ok = true; } catch (e) { /* ignore */ }
      }
      return ok;
    },
    clearFriendAns(fromId) {
      if (!accId || !fromId) return false;
      let ok = false;
      if (client && client.connected) {
        try { client.publish(topic.fraTopic(accId, String(fromId)), '', { qos: 0, retain: true }); ok = true; } catch (e) { /* ignore */ }
      }
      return ok;
    },
    /* ---- a212 — 친구끼리 무료 💎1 보석 선물 ---- */
    /** 친구에게 보석 하나를 보낸다 — 보관되므로 상대가 나중에 접속해도 받는다 */
    sendGift(toId, obj) {
      if (!toId || !obj || !accId) return false;
      const body = Object.assign({}, obj, { fromId: accId, to: String(toId), at: Date.now() });
      return publish(topic.giftTopic(String(toId), accId), body, { qos: 1, retain: true });
    },
    /** 내가 받은 선물의 retained 를 비운다(두 번 지급 금지) */
    clearGift(fromId) {
      if (!accId || !fromId) return false;
      let ok = false;
      if (client && client.connected) {
        try { client.publish(topic.giftTopic(accId, String(fromId)), '', { qos: 0, retain: true }); ok = true; } catch (e) { /* ignore */ }
      }
      return ok;
    },
    /** 받았음을 보낸 친구에게 알린다(보관) */
    sendGiftAck(toId, obj) {
      if (!toId || !accId) return false;
      const body = Object.assign({}, obj || {}, { fromId: accId, to: String(toId), at: Date.now() });
      return publish(topic.giftAckTopic(String(toId), accId), body, { qos: 1, retain: true });
    },
    clearGiftAck(fromId) {
      if (!accId || !fromId) return false;
      let ok = false;
      if (client && client.connected) {
        try { client.publish(topic.giftAckTopic(accId, String(fromId)), '', { qos: 0, retain: true }); ok = true; } catch (e) { /* ignore */ }
      }
      return ok;
    },
    /** a212 — 로그아웃·계정 전환: 내 접속 표시와 순위 기록을 즉시 오프라인으로 내린다 */
    markOffline() {
      offlineNow();
      const prev = presence.get(SID);
      if (nick) {
        /* 내 presence 는 브로커가 돌려주지 않는다 — 로컬 목록에서도 바로 내린다 */
        knowPresence({ sid: SID, nick, ts: Date.now(), online: false, accId: accId || '', admin: adminFlag, streak: 0, recent: (prev && prev.recent) || [] });
      }
      return !!accId;
    },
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
    sendRoom(obj) { return joinRoomId ? publish(topic.room(joinRoomId), obj, { qos: 1 }) : false; },
    sendDirect(pid, obj) { return joinRoomId ? publish(topic.direct(joinRoomId, pid), obj, { qos: 1 }) : false; },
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
    /* ---- 관리자 콘솔 — retained 설정·공지·개인 명령 ---- */
    get sysTopics() { return { config: topic.sys, notice: topic.sysNotice, cmd: topic.sysCmd('{id}'), gift: topic.sysGift, events: topic.sysEvents }; },
    /** a210 — 🎁 전체 뿌리기(retained) — 접속 중인 모두가 즉시, 새 접속자도 1회 받는다 */
    publishSysGift(obj) {
      return publish(topic.sysGift, Object.assign({}, obj, { at: Date.now(), src: SID }), { qos: 1, retain: true });
    },
    /** 뿌리기 지우기 — retained 를 비워 새로 들어온 사람에게 더 이상 지급되지 않게 */
    clearSysGift() {
      let ok = false;
      if (client && client.connected) {
        try { client.publish(topic.sysGift, '', { qos: 0, retain: true }); ok = true; } catch (e) { /* ignore */ }
      }
      return ok;
    },
    /** a210 — 🎉 이벤트 목록(retained) */
    publishSysEvents(obj) {
      return publish(topic.sysEvents, Object.assign({}, obj, { at: Date.now(), src: SID }), { qos: 1, retain: true });
    },
    /** 라이브 설정 발행(retained) — 접속 중인 모두가 즉시, 새 접속자도 받는다 */
    publishSysConfig(obj) {
      return publish(topic.sys, Object.assign({}, obj, { at: Date.now(), src: SID }), { qos: 1, retain: true });
    },
    /** 공지·점검 발행(retained) — 빈 객체를 보내면 내려간다 */
    publishSysNotice(obj) {
      return publish(topic.sysNotice, Object.assign({}, obj, { at: Date.now(), src: SID }), { qos: 1, retain: true });
    },
    /** 계정(또는 접속 세션) 하나에게 명령 — retained 라 나중에 접속해도 한 번은 받는다 */
    publishSysCmd(targetId, obj) {
      if (!targetId || !obj) return false;
      return publish(topic.sysCmd(targetId), Object.assign({}, obj, { at: Date.now(), src: SID }), { qos: 1, retain: true });
    },
    /** 보낸 명령 지우기(retained 비우기) — 같은 명령이 다시 적용되지 않게 */
    clearSysCmd(targetId) {
      if (!targetId) return false;
      let ok = false;
      if (client && client.connected) {
        try { client.publish(topic.sysCmd(targetId), '', { qos: 0, retain: true }); ok = true; } catch (e) { /* ignore */ }
      }
      return ok;
    },
    /** 방에 들어가지 않고도 그 방에 한 줄 보내기 — 관리자 강제 조치용 */
    publishToRoom(roomId, obj) {
      if (!roomId || !obj) return false;
      return publish(topic.room(roomId), obj, { qos: 1 });
    },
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
  window.addEventListener('pagehide', () => { try { offlineNow(); } catch (e) { /* ignore */ } });
  window.addEventListener('beforeunload', () => { try { offlineNow(); } catch (e) { /* ignore */ } });
  window.__NET__ = window.SDNet;
  void hostRoomId;
})();
