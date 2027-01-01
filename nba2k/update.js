/* NBA 2K27 Web — update.js : version.json check + patch notes */
(function (global) {
  'use strict';
  const APP = global.NBA2K_APP; if (!APP) return;
  const VERSION = APP.APP_VERSION;
  const PATCH_NOTES = [
    {
      version: '1.0.0', date: '2027-01-02', items: [
        '🏀 NBA 2K27 웹게임 첫 출시 — 30개 팀 · 300명 로스터(보준님 제공 2026년 12월 말 주요 선수 능력치 그대로 반영)',
        'Play Now: 동부/서부 30팀 선택, 코트 프리셋 7종(NBA Today · Eras 1984/1991/2003/2010/2015 · Rucker Park), 쿼터 길이 1/2/3/12분, 난이도 루키/프로/올스타/명예의 전당',
        '실제 5대5 Canvas 2D 엔진: 리듬 슈팅 미터 + 초록 존 Green Release, 자유투 리듬 미터, 5종 테이크오버 게이지(슈팅·피니싱·플레이메이킹·수비·리바운드) 자동 발동 + 오라 연출',
        '공격 조작: 이동·스프린트·포스트업, 레이업/덩크/플로터 자동 판정, 패스·로브(앨리웁)·지정 패스(1~5), 픽앤롤(롤/페이드 전환), 드리블 무브(크로스오버·스텝백·스핀·헤지테이션), 타임아웃',
        '수비 조작: 밀착 수비, 선수 교체, 블록/리바운드 점프, 스틸(남발 시 파울 위험), 핸즈업 견제 강도 배지(녹색 약함 · 노랑 보통 · 빨강 강함)',
        'NBA 공식 룰: 24초 샷클락(공격 리바운드 시 14초 리셋), 8초 백코트, 3초 페인트존, 5초 인바운드, 개인 파울 6개 퇴장, 쿼터 팀 파울 보너스 자유투, 슈팅 파울/앤드원, 블록·스틸·패스 인터셉트, 아웃 오브 바운드, 연장전',
        'MyCAREER: 이름·포지션·6종 아키타입·시대·소속 팀 생성, 외형 커스터마이저(피부톤·헤어·등번호·악세서리) + 2K HQ 페이스 스캔 가이드, 경기 후 VC/XP 획득 → 8개 능력치 강화, localStorage 저장',
        'MyTEAM: 2026년 12월 말 로스터 기반 6등급 카드(에메랄드/사파이어/루비/자수정/다이아몬드/갤럭시 오팔), 3종 팩(기본·프리미엄·갤럭시) 개봉 연출, 5인 스타팅 라인업 편성, 경기 후 카드 XP·레벨업으로 OVR 성장',
        'MyNBA: 30팀 중 GM 1팀 선택 → 82경기 정규시즌 시뮬레이션, 동부/서부 순위표, 트레이드 제안/수락, 드래프트 유망주 픽, 4라운드 플레이오프 토너먼트',
        '2K27 가이드 & 정보 허브: 추천 입문 순서, 버튼 대응표(PS5↔Xbox↔PC↔모바일), 공격/수비 조작 요약, 픽앤롤 4단계, 초보자 실수, 2K27 변경점, NBA 룰, ProPLAY 모션캡처, 페이스 스캔 순서, 30팀 능력치 도감',
        'Web Audio 합성 효과음(드리블·스워시·림·스퀵·휘슬·버저·그린 릴리스·테이크오버) — 로우패스 필터로 고음 배음을 걷어낸 따뜻한 사운드, 음소거 토글',
        '모바일 최적화: 가상 조이스틱 + 8개 터치 버튼(상황에 따라 라벨 자동 변경), 세로/가로 반응형, DPR 대응 캔버스, 60fps 목표 경량 렌더링',
        '앱 아이콘(icon.svg/PNG)·manifest.webmanifest·버전 표기(v1.0.0)·업데이트 확인·패치 노트 모달 포함'
      ]
    }
  ];

  function cmp(a, b) {
    const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const x = pa[i] || 0, y = pb[i] || 0; if (x !== y) return x - y; }
    return 0;
  }
  let latest = null;
  async function check(manual) {
    const chip = document.getElementById('updBtn');
    if (manual && chip) chip.textContent = '확인 중…';
    try {
      const res = await fetch('version.json?ts=' + Date.now(), { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const j = await res.json();
      latest = j;
      const newer = cmp(j.version, VERSION) > 0;
      if (chip) {
        if (newer) { chip.classList.add('upd-new'); chip.textContent = '⬆ 새 버전 v' + j.version; }
        else { chip.classList.remove('upd-new'); chip.textContent = manual ? '최신 버전 ✓' : '업데이트 확인'; }
      }
      if (manual) {
        if (newer) APP.toastGlobal('새 버전 v' + j.version + '이 있습니다 — 새로고침(Ctrl+Shift+R)하세요');
        else APP.toastGlobal('최신 버전입니다 (v' + VERSION + ')');
        if (!newer) setTimeout(() => { const c = document.getElementById('updBtn'); if (c && !c.classList.contains('upd-new')) c.textContent = '업데이트 확인'; }, 2400);
      }
      return j;
    } catch (e) {
      if (chip) chip.textContent = '업데이트 확인';
      if (manual) APP.toastGlobal('업데이트 확인 실패 — 오프라인일 수 있습니다');
      return null;
    }
  }
  function openPatchNotes() {
    const body = `<div class="version-line"><span class="badge o">v${VERSION}</span><span class="small muted">최신 버전 · 2027-01-02</span>${latest && cmp(latest.version, VERSION) > 0 ? `<span class="badge g">새 버전 v${latest.version} 있음</span>` : ''}</div>`
      + PATCH_NOTES.map(n => `<h4 style="margin:12px 0 4px;font-size:14px">v${n.version} <span class="small muted" style="font-weight:400">${n.date}</span></h4>` + n.items.map(i => `<div class="pt-item">${APP.esc(i)}</div>`).join('')).join('');
    APP.modal('📋 패치 노트', body, '<button class="btn ghost" data-close="1" type="button">닫기</button>');
  }
  function init() { setTimeout(() => check(false), 400); }
  global.NBA2K_UPDATE = { check, openPatchNotes, init, VERSION };
})(window);
