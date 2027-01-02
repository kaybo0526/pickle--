/* NBA 2K27 Web v4.0.0 — bgm.js : 배경음악 (BGM)
 *  기본: NBA2K_BGM_LIST 순환 (bgm2 → bgm3 → 10초 정적 대기 → bgm2 …)
 *       bgm1.mp3 를 assets/bgm/ 에 추가하면 window.NBA2K_BGM_LIST 맨 앞에 'bgm1' 만 넣으면 된다 (지금은 파일이 없어 목록에서 제외 → 404 없음).
 *  리그 플레이오프 대기 화면: playoffs.mp3 단독 반복 (곡 종료 후 10초 대기 → 다시 playoffs)
 *  상단 음소거/BGM 토글과 연동 · iOS/모바일 자동재생 정책: 첫 사용자 터치(unlock) 시 안전 재생
 */
(function (global) {
  'use strict';
  const BASE = 'assets/bgm/';
  const FILE_OF = { bgm1: 'bgm1.mp3', bgm2: 'bgm2.mp3', bgm3: 'bgm3.mp3', playoffs: 'playoffs.mp3' };
  if (!Array.isArray(global.NBA2K_BGM_LIST)) global.NBA2K_BGM_LIST = ['bgm2', 'bgm3'];

  const B = {
    WAIT_MS: 10000,
    muted: false, unlocked: false, mode: 'default', idx: 0,
    waiting: false, waitTimer: null, waitStart: 0, waitUntil: 0, waitKey: null,
    audio: null, curKey: null, playing: false, blocked: false, volume: 0.45,

    list() {
      const l = Array.isArray(global.NBA2K_BGM_LIST) ? global.NBA2K_BGM_LIST : [];
      const out = l.filter(k => !!FILE_OF[k]);
      return out.length ? out : ['bgm2'];
    },
    setList(list) {
      if (!Array.isArray(list)) return this.list();
      const out = list.filter(k => !!FILE_OF[k]);
      global.NBA2K_BGM_LIST = out.length ? out : ['bgm2'];
      if (this.idx >= this.list().length) this.idx = 0;
      if (this.unlocked && !this.muted && this.mode !== 'playoffs' && !this.waiting) this._playKey(this.desiredKey());
      return this.list();
    },
    desiredKey() { if (this.mode === 'playoffs') return 'playoffs'; const l = this.list(); return l[this.idx % l.length] || 'bgm2'; },
    _audio() {
      if (this.audio) return this.audio;
      if (typeof global.Audio !== 'function') return null;
      try {
        const a = new global.Audio();
        a.preload = 'auto'; a.volume = this.volume; a.loop = false;
        a.addEventListener('ended', () => this._onEnded());
        a.addEventListener('playing', () => { this.playing = true; this.blocked = false; });
        a.addEventListener('pause', () => { if (!this.waiting) this.playing = false; });
        a.addEventListener('error', () => { this.playing = false; /* 404/디코드 오류는 콘솔 에러 없이 조용히 무시 */ });
        this.audio = a; return a;
      } catch (e) { return null; }
    },
    _clearWait() { if (this.waitTimer) { clearTimeout(this.waitTimer); this.waitTimer = null; } this.waiting = false; this.waitKey = null; },
    _playKey(key, restart) {
      if (!FILE_OF[key]) return;
      this._clearWait();
      const a = this._audio();
      if (!this.unlocked || this.muted || !a) { this.curKey = key; this.playing = false; return; }
      if (this.curKey !== key || restart || !a.src || a.ended) {
        a.src = BASE + FILE_OF[key] + '?v=400';
        try { a.load(); } catch (e) { }
      }
      this.curKey = key; this.playing = true; this.blocked = false;
      try {
        const p = a.play();
        if (p && typeof p.catch === 'function') p.catch(() => { this.playing = false; this.blocked = true; });
      } catch (e) { this.playing = false; this.blocked = true; }
    },
    _waitThen(key) {
      this._clearWait();
      this.waiting = true; this.waitKey = key; this.waitStart = Date.now(); this.waitUntil = this.waitStart + this.WAIT_MS;
      this.waitTimer = setTimeout(() => {
        this.waitTimer = null; this.waiting = false;
        let k = key;
        if (this.mode === 'playoffs') k = 'playoffs';
        else if (k === 'playoffs') { const l = this.list(); k = l[this.idx % l.length] || 'bgm2'; }
        this.waitKey = null; this._playKey(k);
      }, this.WAIT_MS);
    },
    _onEnded() {
      this.playing = false;
      if (this.mode === 'playoffs') { this._waitThen('playoffs'); return; }
      const l = this.list(); if (!l.length) return;
      this.idx = (this.idx + 1) % l.length;
      this._waitThen(l[this.idx]);
    },
    // 테스트/디버그: 곡이 끝난 것처럼 다음 단계(10초 대기 또는 다음 곡)로 진행
    simulateEnd() { this._onEnded(); },
    unlock() {
      if (this.unlocked) { if (!this.muted && !this.playing && !this.waiting) this._playKey(this.desiredKey()); return; }
      this.unlocked = true;
      if (!this.muted && !this.waiting) this._playKey(this.desiredKey());
    },
    setMode(mode) {
      mode = (mode === 'playoffs') ? 'playoffs' : 'default';
      if (this.mode === mode) return;
      this.mode = mode;
      this._clearWait();
      const want = this.desiredKey();
      if (this.unlocked && !this.muted) this._playKey(want);
      else this.curKey = want;
    },
    setMuted(m) {
      m = !!m; if (this.muted === m) return;
      this.muted = m;
      const a = this.audio;
      if (m) { if (a) { try { a.pause(); } catch (e) { } } this.playing = false; }
      else if (this.unlocked) { if (!this.waiting) this._playKey(this.desiredKey()); }
    },
    state() {
      const a = this.audio;
      return {
        mode: this.mode, list: this.list(), idx: this.idx, curKey: this.curKey, want: this.desiredKey(),
        waiting: this.waiting, waitMs: this.WAIT_MS, waitRemain: this.waiting ? Math.max(0, this.waitUntil - Date.now()) : 0, waitKey: this.waitKey,
        playing: !!(a && !a.paused && !a.ended), muted: this.muted, unlocked: this.unlocked, blocked: this.blocked,
        src: a ? String(a.src || '') : '', currentTime: a ? Number(a.currentTime || 0) : 0, duration: a && isFinite(a.duration) ? Number(a.duration) : 0
      };
    }
  };

  global.NBA2K_BGM = B;
})(window);
