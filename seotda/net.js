'use strict';
/* =========================================================
   실시간 통신 — Firebase Realtime Database (v4 · v2.19.1)
   · 예전 공개 MQTT 브로커 대신 Firebase RTDB(싱가포르)로 그대로 옮겼다.
     바깥에 보이는 API(SDNet)와 토픽 이름은 그대로라 app.js 호출부는 손대지 않았다.
   · 접속자 presence   seotda/presence/{sid}      — onDisconnect().remove() 로 유령 접속자 자동 정리
   · 방 목록 registry  seotda/rooms/{id}          — 방장이 나가면 onDisconnect().remove() 로 유령 방 자동 정리
   · 방 채널  seotda/room/{방}/m/{키}  · 개인 채널 seotda/dm/{방}/{사람}/m/{키}
       → 밀어 넣는 목록(push). 30초 지난 메시지는 주기적으로 청소해 DB 가 비대해지지 않는다.
   · 보관(상태) 노드: 설정·공지·이벤트·친구 메일박스·보석 선물·순위·관리자 명령
       → 값을 덮어쓰는 방식이라 새로 접속한 사람도 현재 값을 그대로 받는다.
   · Firebase 키에는 . # $ [ ] / 를 쓸 수 없어 %XX 로 피한다(enc/dec).
   · 재연결은 SDK 가 알아서 — .info/connected 로 상태를 따라가고, 실패하면 백오프 재시도.
   ========================================================= */
(function () {
  const NS = 'kaybo0526-seotda-v2';          /* 내부 토픽 이름 — 예전과 같은 모양 유지(호환) */
  const APP = 'seotda';
  const DB_URL = 'https://seotda-3458e-default-rtdb.asia-southeast1.firebasedatabase.app';
  const ROOT = 'seotda';                     /* RTDB 안에서 섯다가 쓰는 구역 */
  /* 예전 브로커 목록 자리에 Firebase 하나 — Net.broker 는 'Firebase' 로 보인다 */
  const BROKERS = [{ key: 'Firebase', url: DB_URL }];
  const PRESENCE_TTL = 60000;     /* presence 신선도 */
  const ROOM_TTL = 75000;         /* 방장 하트비트 신선도 */
  const LIST_TTL = 30000;         /* 방·개인 채널 메시지 보관 시간 — 지나면 청소 */
  const PRUNE_MS = 12000;         /* 청소 주기 */
  const BACKOFF = [600, 1200, 2400, 4000, 6500, 9000, 12000];
  /* v2.25.2 — 서버 찌꺼기 정리(자니터) · 재연결 안정화 */
  const DEAD_CHANNEL_MS = 10 * 60000;  /* 살아 있는 방도 아니고 마지막 메시지가 이보다 오래된 room/dm 채널만 서버에서 제거 */
  const PRESENCE_STALE_MS = 3 * 60000; /* 하트비트가 이보다 오래된 presence 노드 정리 */
  const JANITOR_MS = 5 * 60000;        /* 서버 정리 주기 */
  const PRESENCE_DEDUPE_MS = 1500;     /* 같은 내용의 presence 를 잇달아 다시 쓰지 않음 */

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

  let db = null;                    /* firebase.database() */
  let client = null;                /* 지금 연결(Conn) */
  let status = 'idle';
  let nick = '';
  let joinRoomId = null;
  let hostRoomId = null;
  const roomChannels = new Set();
  const subs = new Set();
  const presence = new Map();
  const rooms = new Map();
  /* 리더보드 — 계정별 한 줄(오프라인 계정도 남는다) */
  const board = new Map();
  /* v2.24.1 — 이번 접속에서 서버에서 지워진 계정 id — 로컬 지갑이 있어도 순위표에 다시 올리지 않는다 */
  const lbGone = new Set();
  let lbSyncedAt = 0;                /* 순위 구독을 연 시각 — 스냅샷이 다 도착하기 전 삭제 판정을 피한다 */
  let lastLb = null;                  /* 마지막으로 올린 내 순위 기록 — 하트비트마다 lastSeen 만 새로 찍어 다시 올린다 */
  let accId = '';
  let adminFlag = false;              /* 이 접속이 관리자 계정인가 — presence 로 함께 알린다 */
  let streakN = 0;                    /* 현재 연승 — presence 로 함께 알려 좌석에 불꽃 배지로 띄운다 */
  let recentN = [];                   /* a211 — 최근 10경기(공개) — presence 로 함께 알린다 */
  let tagN = '';                      /* v2.13.0 — 플레이 성향 「무슨형」 — presence 로 함께 알린다 */
  let hbTimer = null;
  let retryTimer = null;
  let retryNo = 0;
  let failStreak = 0;
  let lastRx = 0;
  let cb = {};
  let connecting = null;
  let gen = 0;                       /* 접속 시도 세대 — 늦게 끝난 옛 시도가 새 상태를 덮지 않게 */
  let wantUp = false;                /* 사용자가 연결을 원하는 상태인가 */
  let hiddenSince = 0;
  let lastForceAt = 0;               /* 마지막 강제 재연결 시각 — online·focus·resume 중복 방지 */
  let lastPresSig = '';              /* presence 중복 쓰기 방지용 지문 */
  let lastPresAt = 0;
  let janitorTimer = null;           /* 서버 정리 타이머 */
  let janitorBusy = false;
  let janitorAt = 0;

  const DBG = {
    topics: [], subacks: [], connects: 0, closes: 0, reconnects: 0,
    resumes: 0, failovers: 0, rx: 0, tx: 0, lastErr: '', prunes: 0, janitorRemoved: 0,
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
    /* a212 — 친구 요청·수락은 유저별 메일박스에 남긴다
       · frq/{받는사람}/{보낸사람} : 친구 요청(수락·거절 전까지 보관)
       · fra/{받는사람}/{보낸사람} : 수락·거절 답장(보낸 사람이 접속할 때 받는다)
       보낸 사람·받는 사람 한 쌍마다 노드가 하나라, 여러 명이 요청해도 서로 덮어쓰지 않는다. */
    frq: (toId) => `${NS}/frq/${toId}`,
    fra: (toId) => `${NS}/fra/${toId}`,
    frqTopic: (toId, fromId) => `${NS}/frq/${toId}/${fromId}`,
    fraTopic: (toId, fromId) => `${NS}/fra/${toId}/${fromId}`,
    /* a212 — 친구끼리 무료 💎1 보석 선물(보관) · 받음 확인 */
    gift: (toId) => `${NS}/fg/${toId}`,
    giftTopic: (toId, fromId) => `${NS}/fg/${toId}/${fromId}`,
    giftAck: (toId) => `${NS}/fga/${toId}`,
    giftAckTopic: (toId, fromId) => `${NS}/fga/${toId}/${fromId}`,
    /* 관리자 콘솔 — 보관 설정·공지와 계정별 명령 */
    sys: `${NS}/sys/config`,
    sysNotice: `${NS}/sys/notice`,
    sysCmd: (id) => `${NS}/sys/cmd/${id}`,
    /* a210 — 🎁 전체 뿌리기(1인 1회 수령)와 🎉 이벤트 목록 */
    sysGift: `${NS}/sys/broadcast`,
    sysEvents: `${NS}/sys/events`,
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

  /* Firebase 키에 못 쓰는 문자(. # $ [ ] /)와 제어문자를 %XX 로 */
  const BAD_KEY = new RegExp('[.#$/\\[\\]%\\x00-\\x1f\\x7f]', 'g');
  function enc(k) {
    if (k === '+') return '+';
    return String(k == null ? '' : k).replace(BAD_KEY, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'));
  }
  function dec(k) {
    return String(k == null ? '' : k).replace(/%([0-9A-Fa-f]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
  }

  /* 메시지 키 — 보낸 시각을 9자리 36진수로 적어 두면 사전순 = 시간순이라
     오래된 것만 골라 지우는 청소(endAt)가 아주 싸다. */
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
    presence: 'map', rooms: 'map', lb: 'map',
    frq: 'map', fra: 'map', fg: 'map', fga: 'map',
    room: 'list', dm: 'list', fr: 'list',
    sys: 'value', syscmd: 'value',
  };

  /** 토픽 문자열 → { segs: Firebase 경로 조각, kind, wc: 끝이 + 인가, head } */
  function chan(t) {
    const p = String(t).slice(NS.length + 1).split('/');
    const wc = p[p.length - 1] === '+';
    const head = p[0];
    const k = (i) => enc(p[i]);
    let segs;
    if (head === 'room' && p[2] === 'p') segs = [ROOT, 'dm', k(1), k(3)];
    else if (head === 'room') segs = [ROOT, 'room', k(1)];
    else if (head === 'sys' && p[1] === 'cmd') segs = [ROOT, 'syscmd', k(2)];
    else if (head === 'sys') segs = [ROOT, 'sys', p[1]];
    else if (head === 'frq' || head === 'fra' || head === 'fg' || head === 'fga') segs = [ROOT, head, k(1), k(2)];
    else segs = [ROOT, head, k(1)].filter((x) => x !== undefined);
    return { segs, wc, head, kind: KIND[head] || 'value' };
  }

  /* ---------------------------------------------------------
     청소 — 오래된 밀어넣기 메시지 지우기
     --------------------------------------------------------- */
  const prunePaths = new Map();       /* path → 마지막 청소 시각 */
  let pruneTimer = null;

  function touchPrune(path) {
    if (!path) return;
    if (!prunePaths.has(path)) prunePaths.set(path, 0);
    if (pruneTimer) return;
    pruneTimer = setInterval(runPrune, PRUNE_MS);
  }

  function runPrune() {
    if (!db || !client || !client.connected) return;
    if (!prunePaths.size) {
      if (pruneTimer) { clearInterval(pruneTimer); pruneTimer = null; }
      return;
    }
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

  /** 방을 떠나면 그 방의 청소 대상도 치운다 — 안 보는 경로를 12초마다 계속 읽지 않게 */
  function forgetPruneRoom(id) {
    if (!id) return;
    prunePaths.delete(`${ROOT}/room/${enc(id)}/m`);
    prunePaths.delete(`${ROOT}/dm/${enc(id)}/${enc(SID)}/m`);
    if (!prunePaths.size && pruneTimer) { clearInterval(pruneTimer); pruneTimer = null; }
  }

  /* ---------------------------------------------------------
     v2.25.2 — 서버 찌꺼기 정리(자니터)
     · 접속하지 않는 죽은 방의 room/{id}·dm/{id} 메시지는 runPrune 이 닿지 못해 서버에 영원히 남았다.
     · 살아 있는 방(레지스트리 최신·내가 들어간 방)은 절대 건드리지 않고,
       마지막 메시지가 오래된 채널만 지운다. presence 도 하트비트가 끝난 노드만 정리한다.
     · 테스트 모드·오프라인에서는 실행하지 않고, 한 번에 하나씩만 돌린다.
     --------------------------------------------------------- */
  function restJson(path) {
    if (typeof fetch !== 'function') return Promise.resolve(null);
    return fetch(`${DB_URL}${path}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  }
  function lastKeyOf(node) {
    if (!node || typeof node !== 'object') return '';
    let best = '';
    for (const k of Object.keys(node)) if (k > best) best = k;
    return best;
  }
  function dmLatestTime(node) {
    if (!node || typeof node !== 'object') return 0;
    let best = 0;
    for (const pv of Object.values(node)) {
      const t = keyTime(lastKeyOf(pv && pv.m));
      if (t > best) best = t;
    }
    return best;
  }
  function activeRoomIds() {
    const now = Date.now();
    const ids = new Set();
    if (hostRoomId) ids.add(hostRoomId);
    if (joinRoomId) ids.add(joinRoomId);
    for (const [id, r] of rooms) {
      if (!r || r.closed) continue;
      const hb = r._hb || r._ts || 0;
      if (now - hb <= ROOM_TTL) ids.add(id);
    }
    return ids;
  }
  async function janitorRun(why) {
    if (isTestHere() || !db || !client || !client.connected) return;
    if (janitorBusy) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    const now = Date.now();
    if (now - janitorAt < 30000) return;
    janitorAt = now; janitorBusy = true;
    try {
      const active = activeRoomIds();
      const [roomShallow, dmShallow] = await Promise.all([
        restJson(`/${ROOT}/room.json?shallow=true`),
        restJson(`/${ROOT}/dm.json?shallow=true`),
      ]);
      if (!client || !client.connected) return;
      const ids = new Set();
      for (const src of [roomShallow, dmShallow]) {
        if (src && typeof src === 'object') for (const k of Object.keys(src)) ids.add(k);
      }
      for (const id of ids) {
        if (!id || active.has(id) || id === hostRoomId || id === joinRoomId) continue;
        const [roomM, dmNode] = await Promise.all([
          restJson(`/${ROOT}/room/${encodeURIComponent(id)}/m.json`),
          restJson(`/${ROOT}/dm/${encodeURIComponent(id)}.json`),
        ]);
        if (!client || !client.connected) return;
        const latest = Math.max(keyTime(lastKeyOf(roomM)), dmLatestTime(dmNode));
        if (!latest || now - latest < DEAD_CHANNEL_MS) continue;   /* 최근 있던 방 — 보존 */
        if (activeRoomIds().has(id)) continue;                      /* 그사이 살아난 방 — 보존 */
        let removed = 0;
        if (roomM) { removed++; db.ref(`${ROOT}/room/${enc(id)}`).remove().catch(() => { /* ignore */ }); }
        if (dmNode) { removed++; db.ref(`${ROOT}/dm/${enc(id)}`).remove().catch(() => { /* ignore */ }); }
        DBG.janitorRemoved += removed;
      }
      const pres = await restJson(`/${ROOT}/presence.json`);
      if (pres && typeof pres === 'object' && client && client.connected) {
        for (const [sid, p] of Object.entries(pres)) {
          if (sid === SID) continue;
          const t = Number(p && p.ts) || 0;
          if (t && now - t > PRESENCE_STALE_MS) {
            db.ref(`${ROOT}/presence/${enc(sid)}`).remove().catch(() => { /* ignore */ });
            DBG.janitorRemoved++;
          }
        }
      }
    } catch (e) {
      DBG.lastErr = 'janitor: ' + String((e && e.message) || e);
    } finally {
      janitorBusy = false;
    }
    void why;
  }
  function startJanitor() {
    if (janitorTimer) return;
    janitorTimer = setInterval(() => { janitorRun('timer'); }, JANITOR_MS);
    setTimeout(() => { janitorRun('connect'); }, 5000);
  }
  function stopJanitor() {
    if (janitorTimer) { clearInterval(janitorTimer); janitorTimer = null; }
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
      v2.19.1 — 메시지 키에 적힌 시각으로 판단한다.
      예전에는 「구독 직전 목록을 한 번 읽어 그 안에 있던 키는 버리기」였는데,
      목록을 읽는 사이에 도착한 메시지(방장이 방금 보낸 내 패 등)까지 버려서 패가 안 보였다.
      지금은 구독 뒤 도착한 메시지는 언제나 전달하고, 구독 시각보다 아주 오래된 것만 건넌다. */
  /* v2.26.5 — 목록 구독 중복 전달 방지 상태를 토픽별로 유지한다.
     · 재연결로 같은 토픽을 다시 구독해도 이미 처리한 메시지 키는 절대 다시 전달하지 않는다
       (옛 act·pick·lock·jjogiDone·state 가 재처리되어 자동 체크/다이·두 번 쪼기가 되던 문제).
     · 끊긴 동안 놓친(아직 못 본) 메시지는 나이와 상관없이 전달한다 (액션 유실 방지).
     · 방을 떠나면 forgetListTopic 으로 지워 다음에 들어올 때 옛 메시지가 흘러들지 않게 한다. */
  const listSeen = new Map();     // topic -> { seen:Set, order:[], since:number }
  function listTopicState(t) {
    let st = listSeen.get(t);
    if (!st) { st = { seen: new Set(), order: [], since: Date.now() - 400 }; listSeen.set(t, st); }
    return st;
  }
  function forgetListTopic(t) {
    if (!t) return;
    listSeen.delete(t);
  }
  function subList(c, t, base) {
    const ref = db.ref(base);
    touchPrune(base);
    const st = listTopicState(t);
    const since = st.since;
    const offs = [];
    const deliver = (k, v) => {
      if (st.seen.has(k)) return;
      st.seen.add(k);
      st.order.push(k);
      if (st.order.length > 700) st.seen.delete(st.order.shift());
      emit(c, t, safeStr(v));
    };
    const ha = ref.on('child_added', (snap) => {
      if (c._dead) return;
      lastRx = Date.now();
      const ts = keyTime(snap.key);
      if (ts && ts < since) { st.seen.add(snap.key); return; }   /* 방에 들어오기 전 옛 메시지 */
      deliver(snap.key, snap.val());
    });
    offs.push(() => ref.off('child_added', ha));
    return () => { for (const f of offs) { try { f(); } catch (e) { /* ignore */ } } };
  }

  /** 토픽 하나 구독 — kind 에 따라 value / 자식 / 목록 */
  function subTopic(c, t) {
    const ch = chan(t);
    const offs = [];
    if (ch.kind === 'list' && !ch.wc) {
      return subList(c, t, ch.segs.join('/') + '/m');
    }
    if (ch.kind === 'map' && ch.wc) {
      const base = ch.segs.slice(0, -1).join('/');
      const ref = db.ref(base);
      if (ch.head === 'lb') lbSyncedAt = Date.now();
      const prefix = t.slice(0, -1);          /* '.../presence/' */
      const isPresence = ch.head === 'presence';
      const add = (snap) => emit(c, prefix + dec(snap.key), safeStr(snap.val()));
      const rem = (snap) => {
        const k = dec(snap.key);
        /* 접속 표시는 노드가 사라진 것 = 오프라인. 나머지는 빈 값 = 지워짐 신호 */
        emit(c, prefix + k, isPresence ? JSON.stringify({ sid: k, nick: '', ts: Date.now(), online: false }) : '');
      };
      const ha = ref.on('child_added', add);
      const hc = ref.on('child_changed', add);
      const hr = ref.on('child_removed', rem);
      offs.push(() => { ref.off('child_added', ha); ref.off('child_changed', hc); ref.off('child_removed', hr); });
      return () => { for (const f of offs) { try { f(); } catch (e) { /* ignore */ } } };
    }
    /* 값 하나(보관 노드) — 접속하면 지금 값이 곧바로 오고, 바뀔 때마다 다시 온다 */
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
    /* 내 접속 표시·방 등록에 onDisconnect 를 건다 — 브라우저를 닫으면 서버가 알아서 지운다 */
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

  /* ---------------------------------------------------------
     발행 — 토픽을 경로로 옮겨 set / push / remove
     --------------------------------------------------------- */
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
    const track = (p) => { if (p && typeof p.catch === 'function') p.catch((e) => { DBG.lastErr = String((e && e.message) || e); }); };
    try {
      if (ch.kind === 'list') {
        if (empty) { track(db.ref(path).remove()); touchPrune(path + '/m'); return true; }
        track(db.ref(path + '/m/' + msgKey()).set(val));
        touchPrune(path + '/m');
        DBG.tx++;
        return true;
      }
      if (empty || (typeof val === 'object' && val && !Object.keys(val).length)) track(db.ref(path).remove());
      else track(db.ref(path).set(val));
      DBG.tx++;
      return true;
    } catch (e) {
      DBG.lastErr = String((e && e.message) || e);
      return false;
    }
  }

  /* ---------------------------------------------------------
     접속자 · 방 목록 · 순위
     --------------------------------------------------------- */
  /* 화면에 실제로 보이는 값만 비교하는 지문 — 하트비트(ts)만 바뀐 presence 는 다시 그리지 않는다. */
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
    /* 계정 id 가 없는 옛 기록(이전 버전이 남긴 값)은 같은 닉네임의 계정 기록이 있으면 겹쳐 보이지 않게 뺀다 */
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

  /** 지워진 방(빈 값) — 즉시 목록에서 제거 */
  function dropRoom(id) {
    if (!id) return;
    if (!rooms.delete(id)) return;
    if (cb.onRooms) { try { cb.onRooms(listRooms()); } catch (e) { /* ignore */ } }
  }

  function knowBoard(msg) {
    if (!msg || !msg.id) return;
    const id = String(msg.id);
    lbGone.delete(id);                 /* 다시 올라온 기록 — 지워짐 표시를 푼다 */
    board.set(id, Object.assign({}, msg, { _rx: Date.now() }));
    if (cb.onBoard) { try { cb.onBoard(listBoard()); } catch (e) { /* ignore */ } }
  }
  function dropBoard(id) {
    if (!id) return;
    const key = String(id);
    lbGone.add(key);
    if (lastLb && String(lastLb.id) === key) lastLb = null;
    const had = board.delete(key);
    if (cb.onBoardRemoved) { try { cb.onBoardRemoved(key); } catch (e) { /* ignore */ } }
    if (had && cb.onBoard) { try { cb.onBoard(listBoard()); } catch (e) { /* ignore */ } }
  }
  function listBoard() {
    return [...board.values()].filter((r) => r && r.id);
  }

  /* ---------------------------------------------------------
     v2.24.1 — 테스트 계정 차단
     · 테스트 신호(?test=1 · window.__SEOTDA_TEST__ · localStorage 'seotda_test' · navigator.webdriver)가
       켜져 있으면 순위표(lb)에 절대 쓰지 않는다. app.js 도 같은 판정을 하지만,
       publishLb · refreshLbSeen · 접속 내리기 경로 어디로 불려도 세지 않도록 여기서도 막는다.
     --------------------------------------------------------- */
  function isTestHere() {
    try { if (typeof window !== 'undefined' && window.__SEOTDA_TEST__) return true; } catch (e) { /* ignore */ }
    try { if (typeof localStorage !== 'undefined' && localStorage.getItem('seotda_test')) return true; } catch (e) { /* ignore */ }
    try { if (typeof navigator !== 'undefined' && navigator.webdriver) return true; } catch (e) { /* ignore */ }
    try {
      const q = new URLSearchParams((typeof location !== 'undefined' && location.search) || '');
      if (q.has('test')) {
        const v = String(q.get('test') || '').toLowerCase();
        if (v === '' || v === '1' || v === 'true' || v === 'yes') return true;
      }
    } catch (e) { /* ignore */ }
    return false;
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

  /** 내 순위 기록의 lastSeen 만 갱신해 다시 올린다 — 접속해 있는 동안 「방금 전」으로 보이게 */
  function refreshLbSeen() {
    if (!lastLb || !accId) return false;
    if (isTestHere()) return false;              /* v2.24.1 — 테스트 계정은 순위표에 쓰지 않는다 */
    const now = Date.now();
    const body = Object.assign({}, lastLb, { lastSeen: now, at: now });
    knowBoard(body);
    return publish(topic.lb(accId), body, { retain: true });
  }

  function startHeartbeat() {
    if (hbTimer) { clearInterval(hbTimer); hbTimer = null; }
    hbTimer = setInterval(() => {
      publishPresence(true);
      /* v2.18.1 — presence 만 18초마다. 순위 기록은 통째로 다시 올리지 않는다. */
    }, 18000);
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
      /* 관리자 콘솔 — 설정·공지(보관)와 내 계정 명령 */
      if (t === topic.sys || t === topic.sysNotice || t === topic.sysGift || t === topic.sysEvents || t.startsWith(`${NS}/sys/cmd/`)) {
        const kind = t === topic.sys ? 'config' : t === topic.sysNotice ? 'notice'
          : t === topic.sysGift ? 'gift' : t === topic.sysEvents ? 'events' : 'cmd';
        const data = txt ? parseJSON(txt) : null;
        if (cb.onSys) { try { cb.onSys(kind, data, t); } catch (e) { /* ignore */ } }
        return;
      }
      /* 방 목록 — 빈 값은 방이 지워졌다는 신호 */
      if (t.startsWith(`${NS}/rooms/`)) {
        if (!txt) { dropRoom(t.slice(`${NS}/rooms/`.length)); return; }
        const rmsg = parseJSON(txt);
        if (rmsg) knowRoom(rmsg);
        return;
      }
      /* 리더보드 · 친구 — 빈 값은 지워진 기록 */
      if (t.startsWith(`${NS}/lb/`)) {
        if (!txt) { dropBoard(t.slice(`${NS}/lb/`.length)); return; }
        const bmsg = parseJSON(txt);
        if (bmsg) knowBoard(bmsg);
        return;
      }
      if (t.startsWith(`${NS}/fr/`)) {
        if (!txt) return;
        const fmsg = parseJSON(txt);
        if (fmsg && cb.onFriend) { try { cb.onFriend(fmsg, 'fr'); } catch (e) { /* ignore */ } }
        return;
      }
      /* a212 — 친구 메일박스(보관됨): 요청은 frq, 수락·거절 답장은 fra */
      if (t.startsWith(`${NS}/frq/`) || t.startsWith(`${NS}/fra/`)) {
        if (!txt) return;                       /* 지워진 노드 — 처리 끝 */
        const parts = t.split('/');
        const fmsg = parseJSON(txt);
        if (!fmsg) return;
        if (cb.onFriend) { try { cb.onFriend(fmsg, parts[1] === 'frq' ? 'q' : 'a'); } catch (e) { /* ignore */ } }
        return;
      }
      /* a212 — 친구끼리 무료 💎1 보석 선물·받음 확인(보관됨) */
      if (t.startsWith(`${NS}/fg/`) || t.startsWith(`${NS}/fga/`)) {
        if (!txt) return;
        const parts = t.split('/');
        const gmsg = parseJSON(txt);
        if (!gmsg) return;
        if (parts[1] === 'fg') { if (cb.onFriendGift) { try { cb.onFriendGift(gmsg); } catch (e) { /* ignore */ } } }
        else if (cb.onFriendGiftAck) { try { cb.onFriendGiftAck(gmsg); } catch (e) { /* ignore */ } }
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
      lastPresSig = '';                 /* 재연결 뒤에는 presence 를 반드시 다시 올린다 */
      setStatus('on', { broker: brokerKey() });
      subs.clear();
      for (const s of [topic.presenceAll, topic.rooms, topic.lbAll, topic.sys, topic.sysNotice, topic.sysGift, topic.sysEvents]) sub(s);
      if (accId) {
        sub(topic.fr(accId));
        /* a212 — 친구 요청·답장·보석 선물은 오프라인에도 보관되는 메일박스로 받는다 */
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
      startJanitor();
      if (cb.onUp) { try { cb.onUp({ reconnect: DBG.connects > 1 }); } catch (e) { /* ignore */ } }
    });
    c.on('close', () => {
      if (myGen !== gen) return;
      DBG.closes++;
      stopHeartbeat();
      stopJanitor();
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

  /** 지금 연결을 버리고 새로 연결한다 (online·focus·resume 이벤트가 겹쳐도 한 번만) */
  function forceReconnect(why) {
    if (!wantUp) return;
    const now = Date.now();
    if (now - lastForceAt < 1500) return;
    lastForceAt = now;
    gen++;
    connecting = null;
    teardown(true);
    stopHeartbeat();
    stopJanitor();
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
    if (!nick) return false;
    const now = Date.now();
    /* v2.18.1 — presence 는 「지금 접속 중」을 알리는 작은 신호만 싣는다. */
    const body = { sid: SID, nick, ts: now, online: !!online, admin: !!adminFlag, streak: streakN, accId: accId || '' };
    if (tagN) body.tag = tagN;
    /* v2.25.2 — 부팅·상태 변경 때 겹쳐 부르는 같은 내용의 presence 쓰기를 합친다 (18초 하트비트는 그대로) */
    const sig = [body.nick, body.online ? 1 : 0, body.admin ? 1 : 0, body.streak, body.accId, body.tag || ''].join('|');
    if (sig === lastPresSig && now - lastPresAt < PRESENCE_DEDUPE_MS) return true;
    lastPresSig = sig; lastPresAt = now;
    knowPresence(Object.assign({}, body));
    return publish(topic.presence(SID), body, { retain: true });
  }

  /** 접속을 내릴 때: 접속 표시와 순위 기록의 online 을 즉시 내린다.
      (브라우저가 그대로 닫히면 onDisconnect 가 서버에서 노드를 지운다) */
  function offlineNow() {
    if (nick) { try { publishPresence(false); } catch (e) { /* ignore */ } }
    if (accId && lastLb && !isTestHere()) {
      try {
        const now = Date.now();
        const body = Object.assign({}, lastLb, { id: accId, online: false, lastSeen: now, at: now });
        lastLb = body;
        publish(topic.lb(accId), body, { retain: true });
      } catch (e) { /* ignore */ }
    }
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

  window.SDNet = {
    get debug() {
      return {
        subs: [...subs], topics: DBG.topics.slice(-12), subacks: DBG.subacks.slice(-12),
        connects: DBG.connects, closes: DBG.closes, reconnects: DBG.reconnects,
        resumes: DBG.resumes, failovers: DBG.failovers, rx: DBG.rx, tx: DBG.tx,
        lastErr: DBG.lastErr, brokerIdx: 0, broker: brokerKey(), status,
        db: DB_URL, root: ROOT, prunes: DBG.prunes, janitorRemoved: DBG.janitorRemoved,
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
    /** a211 — 최근 10경기(공개 정보). v2.18.1 — 순위 기록(lb)에 실리므로 presence 발행은 하지 않는다 */
    setRecent(list) {
      const arr = Array.isArray(list) ? list.slice(0, 10) : [];
      const sig = JSON.stringify(arr);
      if (sig === JSON.stringify(recentN)) return recentN;
      recentN = arr;
      return recentN;
    },
    /** v2.13.0 — 플레이 성향 「무슨형」을 presence 에 싣는다 */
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
    /** 내 기록을 보관 노드로 올린다 — 접속을 끊어도 남아 순위에 계속 보인다 */
    publishLb(rec) {
      if (!rec || !accId) return false;
      if (isTestHere()) return false;            /* v2.24.1 — 테스트 계정은 순위표에 쓰지 않는다 */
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
      if (client && client.connected) ok = client.publish(topic.lb(accId), '', { retain: true });
      dropBoard(accId);
      lastLb = null;
      return ok;
    },
    /** 관리자 — 남의 순위 기록을 지운다 */
    clearBoardOf(id) {
      if (!id) return false;
      let ok = false;
      if (client && client.connected) ok = client.publish(topic.lb(String(id)), '', { retain: true });
      dropBoard(String(id));
      return ok;
    },
    boardList: listBoard,
    /* v2.24.1 — 서버에서 지워진 계정(이번 접속에 본 삭제) 과 순위 구독 시각 */
    boardGone: (id) => (id ? lbGone.has(String(id)) : false),
    boardSyncAt: () => lbSyncedAt,
    isTestHere,
    boardOf(id) { return id ? (board.get(String(id)) || null) : null; },
    /** 친구 요청/수락 — 상대 계정 주소로 보낸다(보관됨: 상대가 나중에 접속해도 남는다) */
    sendFriend(toId, obj) {
      if (!toId || !obj) return false;
      const fromId = accId || (obj.from && obj.from.id) || '';
      const body = Object.assign({}, obj, { fromId: String(fromId), to: String(toId), at: Date.now() });
      if (obj.t === 'req') {
        if (!fromId) return false;
        return publish(topic.frqTopic(String(toId), String(fromId)), body, { retain: true });
      }
      if (obj.t === 'acc' || obj.t === 'rej') {
        if (!fromId) return false;
        return publish(topic.fraTopic(String(toId), String(fromId)), body, { retain: true });
      }
      /* 방 초대는 지금 한 번만 가면 되는 알림 — 보관하지 않는다 */
      return publish(topic.fr(String(toId)), body);
    },
    /** a212 — 처리 끝난 친구 요청·답장의 보관 노드를 비운다 */
    clearFriendReq(fromId) {
      if (!accId || !fromId) return false;
      let ok = false;
      if (client && client.connected) ok = client.publish(topic.frqTopic(accId, String(fromId)), '', { retain: true });
      return ok;
    },
    clearFriendAns(fromId) {
      if (!accId || !fromId) return false;
      let ok = false;
      if (client && client.connected) ok = client.publish(topic.fraTopic(accId, String(fromId)), '', { retain: true });
      return ok;
    },
    /* ---- a212 — 친구끼리 무료 💎1 보석 선물 ---- */
    /** 친구에게 보석 하나를 보낸다 — 보관되므로 상대가 나중에 접속해도 받는다 */
    sendGift(toId, obj) {
      if (!toId || !obj || !accId) return false;
      const body = Object.assign({}, obj, { fromId: accId, to: String(toId), at: Date.now() });
      return publish(topic.giftTopic(String(toId), accId), body, { retain: true });
    },
    /** 내가 받은 선물의 보관 노드를 비운다(두 번 지급 금지) */
    clearGift(fromId) {
      if (!accId || !fromId) return false;
      let ok = false;
      if (client && client.connected) ok = client.publish(topic.giftTopic(accId, String(fromId)), '', { retain: true });
      return ok;
    },
    /** 받았음을 보낸 친구에게 알린다(보관) */
    sendGiftAck(toId, obj) {
      if (!toId || !accId) return false;
      const body = Object.assign({}, obj || {}, { fromId: accId, to: String(toId), at: Date.now() });
      return publish(topic.giftAckTopic(String(toId), accId), body, { retain: true });
    },
    clearGiftAck(fromId) {
      if (!accId || !fromId) return false;
      let ok = false;
      if (client && client.connected) ok = client.publish(topic.giftAckTopic(accId, String(fromId)), '', { retain: true });
      return ok;
    },
    /** a212 — 로그아웃·계정 전환: 내 접속 표시와 순위 기록을 즉시 오프라인으로 내린다 */
    markOffline() {
      offlineNow();
      const prev = presence.get(SID);
      if (nick) {
        knowPresence({ sid: SID, nick, ts: Date.now(), online: false, accId: accId || '', admin: adminFlag, streak: 0, recent: (prev && prev.recent) || [] });
      }
      return !!accId;
    },
    presenceList: listPresence,
    roomList: listRooms,
    // 방 목록 구독은 접속 시 자동
    enterRoom(roomId) {
      if (joinRoomId && joinRoomId !== roomId) {
        /* 다른 방으로 바로 옮길 때 옛 방 구독·중복 방지 상태를 먼저 정리 */
        const old = joinRoomId;
        roomChannels.delete(old);
        if (client && client.connected) { unsub(topic.room(old)); unsub(topic.direct(old, SID)); }
        forgetListTopic(topic.room(old));
        forgetListTopic(topic.direct(old, SID));
      }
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
      if (id) { forgetListTopic(topic.room(id)); forgetListTopic(topic.direct(id, SID)); }
      forgetPruneRoom(id);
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
    /* ---- 관리자 콘솔 — 보관 설정·공지·개인 명령 ---- */
    get sysTopics() { return { config: topic.sys, notice: topic.sysNotice, cmd: topic.sysCmd('{id}'), gift: topic.sysGift, events: topic.sysEvents }; },
    /** a210 — 🎁 전체 뿌리기 — 접속 중인 모두가 즉시, 새 접속자도 1회 받는다 */
    publishSysGift(obj) {
      return publish(topic.sysGift, Object.assign({}, obj, { at: Date.now(), src: SID }), { retain: true });
    },
    /** 뿌리기 지우기 — 새로 들어온 사람에게 더 이상 지급되지 않게 */
    clearSysGift() {
      let ok = false;
      if (client && client.connected) ok = client.publish(topic.sysGift, '', { retain: true });
      return ok;
    },
    /** a210 — 🎉 이벤트 목록 */
    publishSysEvents(obj) {
      return publish(topic.sysEvents, Object.assign({}, obj, { at: Date.now(), src: SID }), { retain: true });
    },
    /** 라이브 설정 발행 — 접속 중인 모두가 즉시, 새 접속자도 받는다 */
    publishSysConfig(obj) {
      return publish(topic.sys, Object.assign({}, obj, { at: Date.now(), src: SID }), { retain: true });
    },
    /** 공지·점검 발행 — 빈 객체를 보내면 내려간다 */
    publishSysNotice(obj) {
      return publish(topic.sysNotice, Object.assign({}, obj, { at: Date.now(), src: SID }), { retain: true });
    },
    /** 계정(또는 접속 세션) 하나에게 명령 — 나중에 접속해도 한 번은 받는다 */
    publishSysCmd(targetId, obj) {
      if (!targetId || !obj) return false;
      return publish(topic.sysCmd(targetId), Object.assign({}, obj, { at: Date.now(), src: SID }), { retain: true });
    },
    /** 보낸 명령 지우기 — 같은 명령이 다시 적용되지 않게 */
    clearSysCmd(targetId) {
      if (!targetId) return false;
      let ok = false;
      if (client && client.connected) ok = client.publish(topic.sysCmd(targetId), '', { retain: true });
      return ok;
    },
    /** 방에 들어가지 않고도 그 방에 한 줄 보내기 — 관리자 강제 조치용 */
    publishToRoom(roomId, obj) {
      if (!roomId || !obj) return false;
      return publish(topic.room(roomId), obj);
    },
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
      stopJanitor();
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

  /* 새로고침·닫기 — presence 만 내린다. 브라우저가 닫히면 onDisconnect 가 서버에서 지운다. */
  window.addEventListener('pagehide', () => { try { offlineNow(); } catch (e) { /* ignore */ } });
  window.addEventListener('beforeunload', () => { try { offlineNow(); } catch (e) { /* ignore */ } });
  window.__NET__ = window.SDNet;
})();
