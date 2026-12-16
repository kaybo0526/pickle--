/* ==========================================================================
   update.js — 서바이벌 · 새 버전 알림 + 화면 내 「업데이트」 버튼
   v2.3.0 (2026-12-17)

   · 50초마다 + 탭 복귀(visibilitychange · focus · online) 시 version.json 을
     캐시 없이(no-store) 확인한다.
   · 지금 열려 있는 화면의 버전/빌드와 서버의 version.json 이 다르면
     "새 버전이 업데이트되었어요!" 배너를 띄운다.
   · [🔄 업데이트] 를 누르면 Cache Storage · Service Worker 를 정리하고
     ?v=<build> 로 강제 새로고침한다. (계정·전적 같은 localStorage 데이터는 건드리지 않음)
   · 서바이벌에는 패치 노트를 두지 않는다 (보준님 지시).
   ========================================================================== */
(function () {
  'use strict';

  /* ---------- 지금 이 화면의 버전 (index.html 의 meta 로 주입) ---------- */
  const metaV = document.querySelector('meta[name="app-version"]');
  const metaB = document.querySelector('meta[name="app-build"]');
  const APP_VERSION = (metaV && metaV.content ? metaV.content : '2.3.0').trim();
  const APP_BUILD = (metaB && metaB.content ? metaB.content : '20261217f1').trim();

  const VERSION_URL = 'version.json';
  const POLL_MS = 50000;          // 50초마다
  const FIRST_CHECK_MS = 2200;    // 첫 화면 그린 뒤 살짝 늦게
  const DISMISS_KEY = 'survival.upd.dismiss';

  /* ---------- 스타일 주입 (섯다·서바이벌 공통 컴포넌트) ---------- */
  const CSS = `
.updbar{
  position:fixed;left:0;right:0;top:8px;margin:0 auto;width:calc(100% - 16px);max-width:560px;
  z-index:300;display:flex;align-items:center;gap:9px;
  padding:9px 9px 9px 11px;border-radius:14px;
  background:linear-gradient(140deg,rgba(27,58,43,.98),rgba(9,26,19,.985));
  border:1px solid rgba(242,214,139,.42);color:#ffeec2;
  box-shadow:0 16px 38px rgba(0,0,0,.6),inset 0 1px 0 rgba(255,255,255,.07);
  font-size:12.5px;font-weight:800;line-height:1.28;letter-spacing:-.01em;
  opacity:0;transform:translateY(-14px);pointer-events:none;
  transition:opacity .26s ease,transform .28s cubic-bezier(.2,.85,.3,1);
  backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);
}
.updbar.on{opacity:1;transform:none;pointer-events:auto}
.updbar[hidden]{display:none}
.updbar .ub-ic{flex:0 0 auto;font-size:16px;line-height:1;filter:drop-shadow(0 0 6px rgba(242,214,139,.55))}
.updbar .ub-tx{flex:1 1 auto;min-width:0}
.updbar .ub-tt{font-size:12.5px;font-weight:900;color:#fff3cf;word-break:keep-all;overflow-wrap:break-word}
.updbar .ub-sub{
  margin-top:2px;font-size:10.5px;font-weight:700;color:rgba(213,235,222,.72);
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
}
.updbar .ub-btn{
  flex:0 0 auto;padding:8px 11px;border-radius:10px;white-space:nowrap;
  font-size:11.5px;font-weight:900;letter-spacing:-.01em;color:#20180a;
  background:linear-gradient(180deg,#f6e1a6,#e2bd6c);
  border:1px solid rgba(255,236,186,.9);box-shadow:0 4px 12px rgba(0,0,0,.35);
  transition:transform .12s ease,filter .12s ease;
}
.updbar .ub-btn:active{transform:scale(.96)}
.updbar .ub-btn[disabled]{filter:saturate(.5) brightness(.9);opacity:.85}
.updbar .ub-x{
  flex:0 0 auto;width:24px;height:24px;border-radius:8px;
  font-size:11px;font-weight:900;color:rgba(255,238,194,.7);
  background:rgba(0,0,0,.28);border:1px solid rgba(255,255,255,.08);
}
.updbar .ub-x:active{background:rgba(0,0,0,.45)}
@media (max-width:430px){
  .updbar{gap:8px;padding:8px 8px 8px 9px;border-radius:13px;font-size:12px}
  .updbar .ub-tt{font-size:12px;line-height:1.3}
  .updbar .ub-sub{font-size:10px}
  .updbar .ub-btn{font-size:11px;padding:7px 9px}
  .updbar .ub-x{width:22px;height:22px}
}
@media (prefers-reduced-motion:reduce){
  .updbar{transition:none;transform:none}
}
`;

  function injectStyle() {
    if (document.getElementById('updStyle')) return;
    const st = document.createElement('style');
    st.id = 'updStyle';
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  /* ---------- 유틸 ---------- */
  function verParts(v) {
    return String(v || '').split(/[.\-+ ]/).map((n) => {
      const m = parseInt(n, 10);
      return isNaN(m) ? 0 : m;
    });
  }
  function cmpVer(a, b) {
    const A = verParts(a), B = verParts(b);
    for (let i = 0; i < Math.max(A.length, B.length); i++) {
      const x = A[i] || 0, y = B[i] || 0;
      if (x !== y) return x > y ? 1 : -1;
    }
    return 0;
  }
  function isVisible(el) {
    if (!el || el.hidden) return false;
    const cs = getComputedStyle(el);
    return cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0';
  }
  /* 화면 위쪽에 붙은 띠가 있으면 배너를 그 아래로 내린다 */
  function topOffset() {
    let bottom = 0;
    document.querySelectorAll('.sysbar,.maintbar,.queuebar').forEach((el) => {
      if (!isVisible(el)) return;
      const r = el.getBoundingClientRect();
      if (r.height > 0 && r.top <= 2) bottom = Math.max(bottom, r.bottom);
    });
    return Math.round(bottom);
  }

  /* ---------- 배너 ---------- */
  let bar = null, btnUpd = null, txTitle = null, txSub = null;
  let latest = null;
  let checking = false;
  let dismissed = '';
  try { dismissed = sessionStorage.getItem(DISMISS_KEY) || ''; } catch (e) { /* ignore */ }

  function buildBar() {
    if (bar) return bar;
    bar = document.createElement('div');
    bar.className = 'updbar';
    bar.id = 'updBar';
    bar.hidden = true;
    bar.setAttribute('role', 'status');
    bar.setAttribute('aria-live', 'polite');
    bar.innerHTML =
      '<span class="ub-ic" aria-hidden="true">✨</span>' +
      '<div class="ub-tx"><div class="ub-tt"></div><div class="ub-sub"></div></div>' +
      '<button class="ub-btn" type="button">🔄 업데이트</button>' +
      '<button class="ub-x" type="button" aria-label="새 버전 알림 닫기">✕</button>';
    document.body.appendChild(bar);
    txTitle = bar.querySelector('.ub-tt');
    txSub = bar.querySelector('.ub-sub');
    btnUpd = bar.querySelector('.ub-btn');
    btnUpd.addEventListener('click', forceUpdate);
    bar.querySelector('.ub-x').addEventListener('click', () => {
      try {
        if (latest) {
          dismissed = latest.build || latest.version || '';
          sessionStorage.setItem(DISMISS_KEY, dismissed);
        }
      } catch (e) { /* ignore */ }
      hideBar();
    });
    return bar;
  }

  function placeBar() {
    if (!bar) return;
    const off = topOffset();
    /* 위에 붙은 공지 띠가 있으면 그 아래로, 없으면 안전영역(노치)만 비켜서 */
    bar.style.top = off > 0 ? (off + 6) + 'px' : 'calc(8px + env(safe-area-inset-top))';
  }

  function showBar(info) {
    buildBar();
    latest = info;
    const cmp = cmpVer(info.version, APP_VERSION);
    if (cmp > 0) {
      txTitle.textContent = `새 버전(v${info.version})이 업데이트되었어요!`;
    } else if (cmp === 0) {
      txTitle.textContent = `새 빌드(v${info.version})가 올라왔어요!`;
    } else {
      txTitle.textContent = `서버 버전이 v${info.version}(으)로 바뀌었어요`;
    }
    txSub.textContent = info.summary || '눌러서 지금 바로 새 버전으로 바꿀 수 있어요';
    btnUpd.disabled = false;
    btnUpd.textContent = '🔄 업데이트';
    placeBar();
    clearTimeout(hideTimer);
    const wasOn = bar.classList.contains('on');
    bar.hidden = false;
    if (!wasOn) {
      requestAnimationFrame(() => requestAnimationFrame(() => bar.classList.add('on')));
    }
  }

  let hideTimer = 0;
  function hideBar() {
    if (!bar) return;
    bar.classList.remove('on');
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (!bar.classList.contains('on')) bar.hidden = true;
    }, 280);
  }

  /* ---------- 업데이트 실행 ---------- */
  async function forceUpdate() {
    const info = latest || {};
    const build = info.build || String(Date.now());
    if (btnUpd) {
      btnUpd.disabled = true;
      btnUpd.textContent = '⏳ 업데이트 중…';
    }
    /* Service Worker 가 있으면 등록 해제, Cache Storage 는 전부 비운다 */
    try {
      if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister().catch(() => {})));
      }
    } catch (e) { /* ignore */ }
    try {
      if (window.caches && caches.keys) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k).catch(() => {})));
      }
    } catch (e) { /* ignore */ }
    /* 계정·전적(localStorage)은 절대 건드리지 않는다 */

    let next = location.href;
    try {
      const u = new URL(location.href);
      u.searchParams.set('v', build);
      next = u.toString();
    } catch (e) {
      next = location.pathname + '?v=' + encodeURIComponent(build);
    }
    try { history.replaceState(null, '', next); } catch (e) { /* ignore */ }
    location.replace(next);
  }

  /* ---------- version.json 확인 ---------- */
  async function check() {
    if (checking) return;
    checking = true;
    try { dismissed = sessionStorage.getItem(DISMISS_KEY) || ''; } catch (e) { /* ignore */ }
    if (bar && !bar.hidden) placeBar();   // 그 사이 공지 띠가 떠도 겹치지 않게
    try {
      const res = await fetch(VERSION_URL + '?_=' + Date.now(), {
        cache: 'no-store',
        credentials: 'same-origin'
      });
      if (res && res.ok) {
        const j = await res.json();
        if (j && j.version) {
          const sv = String(j.version).trim();
          const sb = String(j.build || '').trim();
          const diff = sv !== APP_VERSION || (sb && sb !== APP_BUILD);
          if (diff) {
            if (dismissed && (dismissed === sb || dismissed === sv)) return; // 이 탭에서 닫음
            showBar({ version: sv, build: sb, summary: String(j.summary || '') });
            return;
          }
        }
      }
      /* 서버가 같은 버전이면 배너를 내린다 */
      if (bar && !bar.hidden) {
        latest = null;
        hideBar();
      }
    } catch (e) {
      /* 오프라인·파일 열기 등 — 조용히 넘어간다 */
    } finally {
      checking = false;
    }
  }

  /* ---------- 시작 ---------- */
  function boot() {
    injectStyle();
    buildBar();

    window.addEventListener('focus', check);
    window.addEventListener('online', check);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') check();
    });
    window.addEventListener('resize', placeBar);

    setTimeout(check, FIRST_CHECK_MS);
    setInterval(() => {
      if (document.visibilityState === 'visible') check();
    }, POLL_MS);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  /* 테스트·디버그용 */
  window.SurvivalUpdate = {
    version: APP_VERSION,
    build: APP_BUILD,
    check,
    show: showBar,
    hide: hideBar,
    get latest() { return latest; }
  };
})();
