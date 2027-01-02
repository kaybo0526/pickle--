/* NBA 2K27 Web v4.1.0 — bgm.js : 배경음악 (BGM) + 경기 중 2쿼터 후반/클러치 공수 음악
 *  · 메뉴/대기 BGM : window.NBA2K_BGM_LIST = ['bgm1', 'bgm2', 'bgm3'] → 각 곡 종료 후 10초 정적 대기 → 다음 곡 (1→2→3→1…)
 *  · 리그 플레이오프 대기 화면 : playoffs.mp3 단독 반복 (곡 종료 후 10초 대기 → 다시 playoffs)
 *  · 경기 중(game 모드, direct game / friend game 활성 중) :
 *      - 일반 상황은 배경음 완전 정지 (경기에 집중)
 *      - isClutchOrQ2Late(q, clock, hs, as, qLen)
 *          · 2쿼터 후반 : q === 2 && clock <= 45 (2분 쿼터 기준 후반부 — 쿼터 길이에 비례)
 *          · 클러치     : q >= 4 && (clock <= 60 || (|hs-as| <= 8 && clock <= 90)) — 연장(q > 4) 포함
 *      - 발동 시 내 팀 공격(볼 소유) → offense.mp3 반복 / 내 팀 수비 → defense1 ↔ defense2 교대 재생
 *      - 공수 전환·상황 종료·경기 종료 시 0.8~1.2초 볼륨 페이드아웃 후 정지/자연 전환
 *  · 상단 음소거/BGM 토글과 연동 · iOS/모바일 자동재생 정책: 첫 사용자 터치(unlock) 시 안전 재생
 */
(function (global) {
  'use strict';
  const BASE = 'assets/bgm/';
  const VER = '?v=410';
  const FILE_OF = {
    bgm1: 'bgm1.mp3', bgm2: 'bgm2.mp3', bgm3: 'bgm3.mp3', playoffs: 'playoffs.mp3',
    offense: 'offense.mp3', defense1: 'defense1.mp3', defense2: 'defense2.mp3', defense: 'defense1.mp3'
  };
  if (!Array.isArray(global.NBA2K_BGM_LIST)) global.NBA2K_BGM_LIST = ['bgm1', 'bgm2', 'bgm3'];
  const FADE_OUT = 0.95;   // 0.8~1.2초 페이드아웃
  const FADE_IN = 0.35;
  const clamp = (v, a, b) => (v < a ? a : (v > b ? b : v));

  const B = {
    WAIT_MS: 10000,
    FADE_OUT, FADE_IN, GAME_VOL: 0.42,
    muted: false, unlocked: false, mode: 'default', idx: 0,
    waiting: false, waitTimer: null, waitStart: 0, waitUntil: 0, waitKey: null,
    audio: null, curKey: null, playing: false, blocked: false, volume: 0.45,
    // v4.1.0: 페이드 엔진 (메뉴 BGM · 경기 중 음악 공용) — {a, from, to, t0, dur, stop}
    fades: [], _timer: null,
    // v4.1.0: 경기 중 상황 음악 채널 (교체 시 크로스페이드)
    game: { active: false, desired: null, key: null, phase: 'off', defIdx: -1, lastDesired: null, mySide: 'home' },
    gCur: null, gOld: [],

    list() {
      const l = Array.isArray(global.NBA2K_BGM_LIST) ? global.NBA2K_BGM_LIST : [];
      const out = l.filter(k => !!FILE_OF[k] && k !== 'offense' && k !== 'defense1' && k !== 'defense2' && k !== 'defense');
      return out.length ? out : ['bgm1'];
    },
    setList(list) {
      if (!Array.isArray(list)) return this.list();
      const out = list.filter(k => !!FILE_OF[k]);
      global.NBA2K_BGM_LIST = out.length ? out : ['bgm1'];
      if (this.idx >= this.list().length) this.idx = 0;
      if (this.unlocked && !this.muted && this.mode !== 'game' && !this.waiting) this._playKey(this.desiredKey());
      return this.list();
    },
    desiredKey() { if (this.mode === 'playoffs') return 'playoffs'; const l = this.list(); return l[this.idx % l.length] || l[0]; },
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

    // ── 페이드 엔진 ────────────────────────────────────────────────
    _ensureTimer() { if (this._timer) return; this._timer = setInterval(() => this._fadeTick(), 30); },
    _cancelFade(a) { for (let i = this.fades.length - 1; i >= 0; i--) if (this.fades[i].a === a) this.fades.splice(i, 1); },
    _fadeTrack(a, to, dur, stop) {
      if (!a) return;
      this._cancelFade(a);
      const from = Number(a.volume);
      if (!isFinite(from)) a.volume = 0;
      if (!(dur > 0.02)) { try { a.volume = clamp(to, 0, 1); } catch (e) { } if (stop) this._finishStop(a); return; }
      this.fades.push({ a, from: isFinite(from) ? from : 0, to, t0: Date.now(), dur: dur * 1000, stop: !!stop });
      this._ensureTimer();
    },
    _finishStop(a) {
      this.gOld = this.gOld.filter(t => t.a !== a);
      if (this.gCur && this.gCur.a === a) this.gCur = null;
      try { a.pause(); } catch (e) { }
      try { a.volume = 0; } catch (e) { }
    },
    _fadeTick() {
      const now = Date.now();
      const list = this.fades.slice();
      for (const f of list) {
        const u = clamp((now - f.t0) / f.dur, 0, 1);
        try { f.a.volume = clamp(f.from + (f.to - f.from) * u, 0, 1); } catch (e) { }
        if (u >= 1) {
          const i = this.fades.indexOf(f); if (i >= 0) this.fades.splice(i, 1);
          if (f.stop) this._finishStop(f.a);
        }
      }
      if (!this.fades.length && this._timer) { clearInterval(this._timer); this._timer = null; }
    },
    _stopMenu(dur) {
      const a = this.audio; if (!a) return;
      if (a.paused) { this._cancelFade(a); try { a.volume = 0; } catch (e) { } return; }
      this._fadeTrack(a, 0, dur === undefined ? FADE_OUT : dur, true);
    },

    _clearWait() { if (this.waitTimer) { clearTimeout(this.waitTimer); this.waitTimer = null; } this.waiting = false; this.waitKey = null; },
    _playKey(key, restart) {
      if (!FILE_OF[key]) return;
      this._clearWait();
      const a = this._audio();
      if (!this.unlocked || this.muted || !a) { this.curKey = key; this.playing = false; return; }
      this._cancelFade(a);
      try { a.volume = this.volume; } catch (e) { }
      if (this.curKey !== key || restart || !a.src || a.ended) {
        a.src = BASE + FILE_OF[key] + VER;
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
        if (this.mode === 'game') { this.waitKey = null; return; }
        let k = key;
        if (this.mode === 'playoffs') k = 'playoffs';
        else if (k === 'playoffs') { const l = this.list(); k = l[this.idx % l.length] || l[0]; }
        this.waitKey = null; this._playKey(k);
      }, this.WAIT_MS);
    },
    _onEnded() {
      this.playing = false;
      if (this.mode === 'game') return;
      if (this.mode === 'playoffs') { this._waitThen('playoffs'); return; }
      const l = this.list(); if (!l.length) return;
      this.idx = (this.idx + 1) % l.length;
      this._waitThen(l[this.idx]);
    },
    // 테스트/디버그: 곡이 끝난 것처럼 다음 단계(10초 대기 또는 다음 곡)로 진행
    simulateEnd() { this._onEnded(); },
    unlock() {
      if (this.unlocked) { this._resume(); return; }
      this.unlocked = true;
      this._resume();
    },
    _resume() {
      if (this.muted) return;
      if (this.mode === 'game') { if (this.game.desired && this.game.key && !this.gCur) this._startGameKey(this.game.key); return; }
      if (!this.playing && !this.waiting && !(this.audio && !this.audio.paused)) this._playKey(this.desiredKey());
    },
    setMode(mode) {
      mode = (mode === 'playoffs') ? 'playoffs' : (mode === 'game' ? 'game' : 'default');
      if (this.mode === mode) return;
      const prev = this.mode;
      this.mode = mode;
      if (mode === 'game') {
        // 경기 시작: 메뉴/플레이오프 배경음은 서서히 페이드아웃 후 정지 (경기에 집중)
        this._clearWait();
        this._stopMenu(FADE_OUT);
        this.curKey = null;
        this.game = { active: true, desired: null, key: null, phase: 'off', defIdx: -1, lastDesired: null, mySide: 'home' };
        return;
      }
      // 경기 종료/화면 전환: 경기 중 음악은 페이드아웃 후 정지
      if (prev === 'game') {
        this._stopGameAll(FADE_OUT);
        this.game.active = false; this.game.desired = null; this.game.phase = 'off'; this.game.key = null; this.game.defIdx = -1;
      }
      this._clearWait();
      const want = this.desiredKey();
      if (this.unlocked && !this.muted) this._playKey(want);
      else this.curKey = want;
    },
    setMuted(m) {
      m = !!m; if (this.muted === m) return;
      this.muted = m;
      if (m) {
        // 즉시 음소거: 모든 재생/페이드 정지 (상태는 보존해 해제 시 이어서 재생)
        this.fades = [];
        if (this.audio) { try { this.audio.pause(); } catch (e) { } }
        if (this.gCur) { try { this.gCur.a.pause(); } catch (e) { } }
        for (const t of this.gOld) { try { t.a.pause(); } catch (e) { } }
        this.gOld = [];
        this.playing = false;
      } else if (this.unlocked) {
        if (this.mode === 'game') { if (this.game.desired && this.game.key) this._startGameKey(this.game.key); }
        else if (!this.waiting) this._playKey(this.desiredKey());
      }
    },

    // ── v4.1.0: 경기 중 2쿼터 후반 / 클러치 판정 ────────────────────────────
    isClutchOrQ2Late(q, clock, hs, as, qLen) {
      q = Number(q) || 0; clock = Math.max(0, Number(clock) || 0);
      const L = Number(qLen) || 120;
      const q2Line = Math.max(12, Math.min(60, L * 0.375)); // 2분 쿼터(120초) → 45초
      const q2Late = (q === 2) && clock <= q2Line;
      const margin = Math.abs((Number(hs) || 0) - (Number(as) || 0));
      const clutch = (q >= 4) && (clock <= 60 || (margin <= 8 && clock <= 90)); // q>=4 는 연장(q>4) 포함
      return q2Late || clutch;
    },
    // app.js hudTick 이 매 프레임 호출: { active, q, clock, hs, as, qLen, poss, mySide, over, paused }
    setGameState(st) {
      if (this.mode !== 'game') return;
      const g = this.game; if (!g) return;
      if (!st) return;
      if (st.paused && g.desired) return; // 일시정지 중에는 현재 음악 유지
      g.active = !!(st.active && !st.over);
      g.mySide = (st.mySide === 'away') ? 'away' : 'home';
      let desired = null;
      if (g.active && this.isClutchOrQ2Late(st.q, st.clock, st.hs, st.as, st.qLen)) {
        desired = (st.poss === g.mySide) ? 'offense' : 'defense';
      }
      if (desired === g.desired) return;
      const prev = g.desired;
      g.lastDesired = prev; g.desired = desired;
      if (!desired) {
        g.phase = 'off'; g.key = null;
        this._stopGameAll(FADE_OUT);
        return;
      }
      let key;
      if (desired === 'offense') key = 'offense';
      else {
        // 수비 스틴트마다 defense1 ↔ defense2 교대
        if (prev !== 'defense') g.defIdx = (g.defIdx + 1) % 2;
        key = g.defIdx === 0 ? 'defense1' : 'defense2';
      }
      g.phase = desired; g.key = key;
      this._startGameKey(key);
    },
    _gameAudio(key) {
      if (typeof global.Audio !== 'function') return null;
      try {
        const a = new global.Audio();
        a.preload = 'auto'; a.loop = true; a.volume = 0;
        a.addEventListener('error', () => { /* 404/디코드 오류는 조용히 무시 */ });
        a.src = BASE + FILE_OF[key] + VER;
        try { a.load(); } catch (e) { }
        return a;
      } catch (e) { return null; }
    },
    _startGameKey(key) {
      if (!FILE_OF[key]) return;
      // 기존 재생 곡은 0.95초 페이드아웃하며 다음 곡과 자연스럽게 크로스페이드
      if (this.gCur) { const old = this.gCur; this.gOld.push(old); this._fadeTrack(old.a, 0, FADE_OUT, true); this.gCur = null; }
      const g = this.game; g.key = key;
      if (!this.unlocked || this.muted) { this._pendingKey = key; return; }
      const a = this._gameAudio(key); if (!a) return;
      this._pendingKey = null;
      const tr = { a, key, target: this.GAME_VOL };
      this.gCur = tr;
      this._fadeTrack(a, this.GAME_VOL, FADE_IN, false);
      try {
        const p = a.play();
        if (p && typeof p.catch === 'function') p.catch(() => { /* 자동재생 차단: 첫 터치 unlock 때 재시도 */ });
      } catch (e) { }
    },
    _stopGameAll(dur) {
      const stopOne = tr => { if (!tr) return; this.gOld.push(tr); this._fadeTrack(tr.a, 0, dur === undefined ? FADE_OUT : dur, true); };
      if (this.gCur) { stopOne(this.gCur); this.gCur = null; }
      if (this._pendingKey) this._pendingKey = null;
    },

    state() {
      const a = this.audio; const g = this.game; const ga = this.gCur ? this.gCur.a : null;
      return {
        mode: this.mode, list: this.list(), idx: this.idx, curKey: this.curKey, want: this.desiredKey(),
        waiting: this.waiting, waitMs: this.WAIT_MS, waitRemain: this.waiting ? Math.max(0, this.waitUntil - Date.now()) : 0, waitKey: this.waitKey,
        playing: !!(a && !a.paused && !a.ended), muted: this.muted, unlocked: this.unlocked, blocked: this.blocked,
        src: a ? String(a.src || '') : '', currentTime: a ? Number(a.currentTime || 0) : 0, duration: a && isFinite(a.duration) ? Number(a.duration) : 0,
        volume: a ? Number(a.volume || 0) : 0, fading: this.fades.length,
        game: {
          active: !!(g && g.active), desired: g ? g.desired : null, key: g ? g.key : null, phase: g ? g.phase : 'off', defIdx: g ? g.defIdx : -1, mySide: g ? g.mySide : 'home',
          playing: !!(ga && !ga.paused && !ga.ended), src: ga ? String(ga.src || '') : '', volume: ga ? Number(ga.volume || 0) : 0,
          currentTime: ga ? Number(ga.currentTime || 0) : 0, duration: ga && isFinite(ga.duration) ? Number(ga.duration) : 0, loop: ga ? !!ga.loop : false
        }
      };
    }
  };

  global.NBA2K_BGM = B;
})(window);
