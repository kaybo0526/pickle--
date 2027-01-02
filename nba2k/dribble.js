/* NBA 2K27 Web v4.0.0 — dribble.js : 개인기 8방향 휠 정의 · 계정별 배치 저장(localStorage 'dribbleWheel_v1') · 설정 모달
 *  기술 6종 — 크로스오버(1★) · 스텝백(2★) · 인앤아웃(2★) · 비하인드 백(3★) · 턴어라운드(3★) · 더블 클러치(3★)
 *  8방향(12시부터 시계방향): 상 · 우상 · 우 · 우하 · 하 · 좌하 · 좌 · 좌상
 */
(function (global) {
  'use strict';
  const STORE_KEY = 'dribbleWheel_v1';   // { [accId]: [8 skills key or null] }
  const SKILLS = [
    { key: 'crossover', engine: 'cross', name: '크로스오버', icon: '↔️', minStars: 1, desc: '좌우로 크게 찔러 수비를 흔든다' },
    { key: 'stepback', engine: 'stepback', name: '스텝백', icon: '↩️', minStars: 2, desc: '뒤로 빠지며 슈팅 공간을 만든다' },
    { key: 'inandout', engine: 'inandout', name: '인앤아웃', icon: '⤴️', minStars: 2, desc: '안쪽으로 페이크 후 빠르게 밖으로' },
    { key: 'behindback', engine: 'behindback', name: '비하인드 백', icon: '🔄', minStars: 3, desc: '등 뒤로 공을 넘겨 방향을 바꾼다' },
    { key: 'turnaround', engine: 'turnaround', name: '턴어라운드', icon: '🌀', minStars: 3, desc: '빠르게 회전하며 수비를 지나친다' },
    { key: 'doubleclutch', engine: 'doubleclutch', name: '더블 클러치', icon: '⚡', minStars: 3, desc: '두 번 튀기듯 크게 흔들어 앵클 브레이커' }
  ];
  const DIRS = ['↑ 12시(상)', '↗ 우상', '→ 우', '↘ 우하', '↓ 하(6시)', '↙ 좌하', '← 좌', '↖ 좌상'];
  const DIR_SHORT = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'];
  // 기본 배치: 12시부터 시계방향으로 크로스오버, 스텝백, 인앤아웃, 비하인드 백, 턴어라운드, 더블클러치 (나머지 2칸 비움)
  const DEFAULT_WHEEL = ['crossover', 'stepback', 'inandout', 'behindback', 'turnaround', 'doubleclutch', null, null];

  function skillByKey(k) { return SKILLS.find(s => s.key === k) || null; }
  function skillByEngine(e) { return SKILLS.find(s => s.engine === e) || null; }
  function accKey() { try { return (global.NBA2K_CARD && global.NBA2K_CARD.accId && global.NBA2K_CARD.accId()) || 'guest'; } catch (e) { return 'guest'; } }
  function loadMap() {
    try { const r = global.localStorage.getItem(STORE_KEY); const m = r ? JSON.parse(r) : {}; return (m && typeof m === 'object' && !Array.isArray(m)) ? m : {}; }
    catch (e) { return {}; }
  }
  function saveMap(m) { try { global.localStorage.setItem(STORE_KEY, JSON.stringify(m)); } catch (e) { } }
  function normalize(arr) {
    const out = new Array(8).fill(null);
    if (Array.isArray(arr)) for (let i = 0; i < 8; i++) { const s = skillByKey(arr[i]); out[i] = s ? s.key : null; }
    return out;
  }
  function wheelOf(acc) {
    const m = loadMap(); const arr = m[acc || accKey()];
    if (Array.isArray(arr) && arr.length === 8) return normalize(arr);
    return DEFAULT_WHEEL.slice();
  }
  function setSlot(dir, skillKey) {
    dir = Number(dir); if (!(dir >= 0 && dir < 8)) return wheelOf();
    const id = accKey(); const m = loadMap(); const w = wheelOf(id).slice();
    w[dir] = skillByKey(skillKey) ? skillKey : null;
    m[id] = w; saveMap(m); return w;
  }
  function setWheel(arr) {
    const id = accKey(); const m = loadMap(); const w = normalize(arr);
    m[id] = w; saveMap(m); return w;
  }
  function resetWheel() {
    const id = accKey(); const m = loadMap(); m[id] = DEFAULT_WHEEL.slice(); saveMap(m); return DEFAULT_WHEEL.slice();
  }
  // 화면 드래그 벡터 → 8방향 인덱스 (0=12시, 시계방향). 12px 미만은 -1(중앙)
  function dirOfVector(dx, dy) {
    if (Math.hypot(dx, dy) < 12) return -1;
    let a = Math.atan2(dx, -dy); if (a < 0) a += Math.PI * 2;
    return Math.round(a / (Math.PI / 4)) % 8;
  }
  // 별 등급별 잠금 여부
  function lockedFor(skillKey, stars) { const s = skillByKey(skillKey); return !s || (Number(stars) || 1) < s.minStars; }

  // ── 개인기 8방향 설정 모달 ──
  function settingsModal(onSaved) {
    const APP = global.NBA2K_APP; if (!APP) return;
    const { esc, $ } = APP;
    const draw = () => {
      const w = wheelOf();
      const opts = sel => '<option value="">— 비우기 —</option>' + SKILLS.map(s =>
        `<option value="${s.key}" ${sel === s.key ? 'selected' : ''}>${esc(s.icon + ' ' + s.name)} (${'★'.repeat(s.minStars)}${s.minStars < 3 ? ' 이상' : ''})</option>`).join('');
      const rows = [0, 1, 2, 3, 4, 5, 6, 7].map(i => {
        const sk = w[i] ? skillByKey(w[i]) : null;
        return `<label class="dwset-row">
          <span class="dwset-dir d${i}">${DIR_SHORTSAFE(i)} <b>${esc(DIRS[i].replace(/^[^ ]+ /, ''))}</b></span>
          <select data-dwslot="${i}" aria-label="${esc(DIRS[i])} 방향 개인기">${opts(w[i])}</select>
          <small>${sk ? esc(sk.desc) + ' · ' + '★'.repeat(sk.minStars) + (sk.minStars >= 3 ? ' 카드' : ' 이상') : '빈 칸'}</small>
        </label>`;
      }).join('');
      const body = `<p class="small muted" style="margin:0 0 10px">개인기 버튼(공격 가운데)을 누른 채 <b>8방향으로 드래그</b>했다가 떼면 그 방향에 놓인 기술이 발동됩니다.
        방향마다 원하는 기술을 자유롭게 배치하세요 — 계정별로 저장됩니다. <b>★</b> 1성 크로스오버 · <b>★★</b> 2성 스텝백·인앤아웃 · <b>★★★</b> 3성 비하인드 백·턴어라운드·더블 클러치가 해금됩니다.</p>
        <div class="dwset-grid">${rows}</div>
        <p class="small muted" style="margin:10px 0 0">현재 공 핸들러 카드의 성급보다 높은 기술은 휠에서 🔒 로 표시되며 발동되지 않습니다.</p>`;
      APP.modal('⚙️ 개인기 8방향 설정', body, '<button class="btn ghost" id="dwsetReset" type="button">기본 배치로</button><button class="btn good" data-close="1" type="button">완료</button>', () => { if (typeof onSaved === 'function') onSaved(wheelOf()); });
      const root = $('#modalRoot');
      root.querySelectorAll('[data-dwslot]').forEach(sel => sel.addEventListener('change', () => {
        try { APP.SFX && APP.SFX.ui && APP.SFX.ui(); } catch (e) { }
        setSlot(sel.dataset.dwslot, sel.value || null);
        APP.toastGlobal(DIRS[Number(sel.dataset.dwslot)] + ' 방향 → ' + (sel.value ? skillByKey(sel.value).name : '비움') + ' 저장');
        if (typeof onSaved === 'function') onSaved(wheelOf());
        APP.closeModal(); draw();
      }));
      const rs = $('#dwsetReset');
      if (rs) rs.addEventListener('click', () => { resetWheel(); APP.toastGlobal('개인기 휠을 기본 배치로 되돌렸습니다'); APP.closeModal(); draw(); });
    };
    draw();
  }
  function DIR_SHORTSAFE(i) { return DIR_SHORT[i] || '·'; }

  global.NBA2K_DRIBBLE = { STORE_KEY, SKILLS, DIRS, DIR_SHORT, DEFAULT_WHEEL, wheelOf, setSlot, setWheel, resetWheel, skillByKey, skillByEngine, dirOfVector, lockedFor, settingsModal };
})(window);
