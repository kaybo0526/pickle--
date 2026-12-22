'use strict';
/* =========================================================
   섯다 카드 — 그림 없는 그라데이션 카드
   1~10월 각각 고유 그라데이션 · 굵은 월 숫자 · 광(1·3·8)만 금색 표시
   ========================================================= */
(function () {
  /* 월별 정체성: 이름 + 그라데이션 두 색 */
  const MONTHS = [
    { m: 1,  name: '송학',     c1: '#ff5867', c2: '#a80f2a' },
    { m: 2,  name: '매조',     c1: '#ff77c8', c2: '#8e0b6a' },
    { m: 3,  name: '벚꽃',     c1: '#b98bff', c2: '#4f16b8' },
    { m: 4,  name: '흑싸리',   c1: '#7d8dff', c2: '#2b2ea8' },
    { m: 5,  name: '난초',     c1: '#4cc4ff', c2: '#075fa8' },
    { m: 6,  name: '모란',     c1: '#34e6c2', c2: '#046b5c' },
    { m: 7,  name: '홍싸리',   c1: '#7fef86', c2: '#127a2f' },
    { m: 8,  name: '공산명월', c1: '#ffd76b', c2: '#a97400' },
    { m: 9,  name: '국화',     c1: '#ffad5e', c2: '#b8490a' },
    { m: 10, name: '단풍',     c1: '#ff6b4a', c2: '#8c1c0f' },
  ];
  const GWANG_MONTHS = [1, 3, 8];

  const byMonth = new Map(MONTHS.map((x) => [x.m, x]));

  function monthOf(card) {
    return byMonth.get(card.month) || MONTHS[0];
  }

  /** v2.17.0 — 카드 스킨 클래스 (기본 cs0 은 클래스 없음) · v2.23.0 — 연말 한정 cs12~cs21 · v2.24.0 — 크로마 cs22 · v2.28.0 — 🏀 NBA 농구 컬렉션 cs23~cs30 · v2.30.0 — 크로마 cs31 (네온 인법) */
  function skinCls(skin) {
    const s = String(skin || '');
    return /^cs(?:[1-9]|[1-9][0-9])$/.test(s) ? ' cskin-' + s : '';
  }

  /** 앞면 HTML — 그라데이션 + 월 숫자 (+광 배지 / 띠 표시). 스킨 장식 레이어 포함 */
  function faceHTML(card) {
    const md = monthOf(card);
    const isGwang = card.type === 'gwang';
    const isTti = card.type === 'tti';
    const cls = 'card-face m' + card.month +
      (isGwang ? ' gwang' : '') +
      (isTti ? ' tti' : '') +
      (card.month === 10 ? ' two' : '');
    return `<div class="${cls}" style="--c1:${md.c1};--c2:${md.c2}">
      <i class="cs-fx a" aria-hidden="true"></i>
      <i class="cs-fx b" aria-hidden="true"></i>
      <div class="cf-sheen"></div>
      <div class="cf-num">${card.month}</div>
      <div class="cf-name">${md.name}</div>
      ${isGwang ? '<div class="cf-gwang"><b>光</b></div>' : ''}
      ${isTti ? '<div class="cf-tti">띠</div>' : ''}
    </div>`;
  }

  /** 뒷면 안쪽 HTML — 스킨 장식 레이어 + ‘섯’ 글자 */
  function backHTML() {
    return '<i class="cs-bk a" aria-hidden="true"></i><i class="cs-bk b" aria-hidden="true"></i><span>섯</span>';
  }

  /** 족보 패널용 작은 카드 */
  function miniHTML(card, skin) {
    const md = monthOf(card);
    const isGwang = card.type === 'gwang';
    return `<div class="mini-face m${card.month}${isGwang ? ' gwang' : ''}${skinCls(skin)}" style="--c1:${md.c1};--c2:${md.c2}">
      <span>${card.month}</span>${isGwang ? '<i>光</i>' : ''}
      <em>${md.name}</em>
    </div>`;
  }

  window.SeotdaCards = { MONTHS, GWANG_MONTHS, byMonth, monthOf, faceHTML, backHTML, miniHTML, skinCls };
})();
