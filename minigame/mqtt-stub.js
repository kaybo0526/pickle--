'use strict';
/* =========================================================
   테스트용 인브라우저 MQTT 스텁 ( ?localbroker=1 일 때만 동작 )
   · 같은 브라우저의 여러 탭 사이를 BroadcastChannel 로 이어 준다
   · 실제 배포에서는 아무 일도 하지 않고 mqtt.min.js 가 그대로 쓰인다
   ========================================================= */
(function () {
  if (!/[?&]localbroker=1/.test(location.search)) return;
  if (!window.BroadcastChannel) { console.warn('[stub] BroadcastChannel 없음'); return; }

  const CH = 'minigame-mqtt-stub';
  const bc = new BroadcastChannel(CH);
  const retained = new Map();  // topic -> payload(string)
  const clients = new Set();

  function match(topic, filter) {
    const t = topic.split('/');
    const f = filter.split('/');
    if (f.length !== t.length) return false;
    for (let i = 0; i < f.length; i++) {
      if (f[i] === '#') return true;
      if (f[i] !== '+' && f[i] !== t[i]) return false;
    }
    return true;
  }

  bc.onmessage = (ev) => {
    const m = ev.data;
    if (!m || typeof m !== 'object') return;
    if (m.type === 'msg') {
      if (m.retain) retained.set(m.topic, m.payload);
      for (const c of clients) c._deliver(m.topic, m.payload);
      return;
    }
    if (m.type === 'retain-req' && m.from !== MYID) {
      for (const [topic, payload] of retained) {
        bc.postMessage({ type: 'msg', topic, payload, retain: false, from: MYID });
      }
      return;
    }
  };

  const MYID = 'stub' + Math.random().toString(36).slice(2, 9);

  class FakeClient {
    constructor(opts) {
      this.opts = opts || {};
      this.connected = false;
      this._ls = {};
      this._subs = new Set();
      this.clientId = this.opts.clientId || MYID;
      setTimeout(() => {
        this.connected = true;
        this._emit('connect');
        bc.postMessage({ type: 'retain-req', from: MYID });
      }, 60);
    }
    on(ev, fn) { (this._ls[ev] = this._ls[ev] || []).push(fn); return this; }
    once(ev, fn) {
      const wrap = (...a) => { this.off(ev, wrap); fn(...a); };
      return this.on(ev, wrap);
    }
    off(ev, fn) {
      const arr = this._ls[ev];
      if (!arr) return this;
      this._ls[ev] = arr.filter((f) => f !== fn);
      return this;
    }
    _emit(ev, ...a) { (this._ls[ev] || []).slice().forEach((f) => { try { f(...a); } catch (e) { console.warn('[stub]', e); } }); }
    _deliver(topic, payload) {
      if (!this.connected) return;
      for (const f of this._subs) {
        if (match(topic, f)) { this._emit('message', topic, { toString: () => payload }); return; }
      }
    }
    subscribe(topic, opts, cb) {
      this._subs.add(topic);
      if (cb) setTimeout(() => cb(null, [{ topic, qos: 0 }]), 5);
      for (const [t, p] of retained) if (match(t, topic)) this._deliver(t, p);
      return this;
    }
    unsubscribe(topic, opts, cb) {
      this._subs.delete(topic);
      if (cb) setTimeout(() => cb(null), 5);
      return this;
    }
    publish(topic, payload, opts, cb) {
      const str = typeof payload === 'string' ? payload : String(payload == null ? '' : payload);
      const keep = !!(opts && opts.retain);
      if (keep) retained.set(topic, str);
      bc.postMessage({ type: 'msg', topic, payload: str, retain: keep, from: MYID });
      if (cb) setTimeout(() => cb(null), 5);
      return this;
    }
    end(force) {
      if (!this.connected) return;
      this.connected = false;
      const will = this.opts.will;
      if (will) {
        const str = typeof will.payload === 'string' ? will.payload : String(will.payload || '');
        if (will.retain) retained.set(will.topic, str);
        bc.postMessage({ type: 'msg', topic: will.topic, payload: str, retain: !!will.retain, from: MYID });
      }
      this._emit('close');
    }
  }

  window.mqtt = {
    connect(url, opts) {
      const c = new FakeClient(opts);
      clients.add(c);
      return c;
    },
  };
  console.log('[stub] 인브라우저 MQTT 브로커로 실행 중');
})();
