/* NBA 2K27 Web v2.0.0 — update.js : version.json check + patch notes (ℹ️ modal) */
(function (global) {
  'use strict';
  const APP = global.NBA2K_APP; if (!APP) return;
  const VERSION = APP.APP_VERSION;
  const PATCH_NOTES = [
    {
      version: '2.0.0', date: '2027-01-02', items: [
        '🏀 v2.0.0 메이저 업그레이드 — 진짜 3D 코트 & 2K 카메라 (Three.js WebGL, 저장소 내 로컬 번들 vendor/three.min.js — 외부 CDN 의존 없음)',
        '메인 화면을 딱 3개 창으로 정리: ① 나의 팀(MY TEAM) ② AI 대전(AI MATCH) ③ 친구 대전(FRIEND MATCH). 가이드/조작법·버튼 대응표·패치노트는 상단 ❓/ℹ️ 아이콘 모달로 유지',
        '3D 코트: 실제 비율 94×50ft 고해상도 텍스처(하드우드 판자 결·페인트존·3점 호·자유투 라인·하프라인 팀 로고), NBA Today / Eras 빈티지 / Rucker Park 야외 아스팔트 분위기',
        '3D 골대(양쪽): 투명 아크릴 백보드+스퀘어 라인, 주황 림, 흔들리는 그물(림 히트 시 진동), 지지대, 백보드 위 디지털 샷클락(24→0)',
        '3D 선수 10명: 머리·피부톤·유니폼 상/하의·등번호·이름 텍스처·팔다리·신발 아티큘레이티드 캐릭터 — 달리기 스윙, 드리블 손 바운스, 슛 점프+팔 뻗기, 덩크 체공, 핸즈업/블록 점프, 발밑 인디케이터 링(내 선수 밝게, 테이크오버 발동 시 발밑 오라 링)',
        '3D 농구공(줄무늬 텍스처·회전), 저폴리 관중석(InstancedMesh) + 스크롤 LED 리본 보드로 NBA 아레나 분위기',
        '2K 다이내믹 카메라: 공격 시 공격하는 골대 뒤에서 코트를 비스듬히 내려다보는 2K 캠(공수 전환 시 부드러운 180° 스윙) ↔ 사이드라인 방송 캠 전환 버튼(🎥/📺)',
        '액션 최적화: 홀드→릴리스 리듬 미터가 3D 선수 머리 위/옆에 DOM 오버레이로 선명하게 표시(GREEN RELEASE!), 자유투 미터, 핸즈업 견제 배지(녹/노랑/빨강), 3초 페인트 경고, 인바운드 안내',
        '덩크·블록·그린 릴리스 시 짧은 히트스탑 + 카메라 펀치(과하지 않게), 스틸 실패/앵클 브레이커 스턴 흔들림, 픽앤롤·앨리웁·스마트 패스·드리블 무브(크로스오버/스텝백/스핀/헤지테이션) 유지',
        '모바일 컨트롤 재설계: 좌하단 부드러운 가상 조이스틱 + 우하단 큼직한 4버튼(슛/블록 · 패스/교체 · 돌파/스프린트 · 스크린/스틸), 공격/수비 상황에 따라 라벨·색상 자동 전환. 돌파 버튼은 길게=스프린트, 톡=크로스오버',
        '나의 팀(MY TEAM) 창: 30개 팀(2026년 12월 말 로스터·OVR 유지) 중 내 팀 선택, 3D 미니 로비 뷰(팀 컬러·에이스 유니폼), 5인 선발 라인업 확인·포지션 스왑·벤치 교체, 선수 카드 & VC 능력치 강화(OVR +1, 최대 +10), 내 선수(MyCAREER) 생성·외형 수정·로스터 추가를 한 창 안의 서브 탭으로 흡수',
        'AI 대전(AI MATCH) 창: 상대 팀 30팀 선택, 코트(NBA Today / Eras 빈티지 / Rucker Park), 쿼터 길이 1·2·3·12분, 난이도 4단계, 큼직한 「경기 시작」 버튼',
        '친구 대전(FRIEND MATCH) 창: 닉네임, 방 만들기(4자리 코드 발급 + 코드 복사), 코드로 참가, 대기실에서 양쪽 팀 선택·준비 → 호스트가 경기 시작',
        '친구 대전 실시간 동기화: 호스트 권한(authoritative) 구조 — 게스트 입력(이동·슛·패스·스틸·블록·스크린 등)을 nba2k/room/{code}/inp로 전송, 호스트가 시뮬레이션해 약 18Hz 스냅샷(선수 10명 위치/상태·공·점수·쿼터·샷클락·테이크오버·이벤트)을 nba2k/room/{code}/st로 브로드캐스트, 게스트는 부드럽게 보간 렌더링. 연결 끊김 시 onDisconnect 정리 + AI 대체 안내',
        'Firebase RTDB `nba2k/room/*` 권한이 없을 때(Security rules Permission denied) UI에 원인과 규칙 안내 문구를 표시하고, 같은 브라우저 두 창에서 검증 가능한 "같은 기기 로컬(테스트)" 모드 제공',
        '성능 최적화: 픽셀비율 상한(모바일 1.35 · 데스크톱 1.6), 그림자맵 대신 blob shadow, 저폴리 관중 InstancedMesh, 공유 지오메트리·재질·등번호 텍스처 캐시, 3D 렌더 루프 분리 — 모바일 발열/렉 최소화',
        'WebGL 미지원 환경은 기존 2D Canvas 렌더러로 자동 폴백 + 안내 문구'
      ]
    },
    {
      version: '1.0.0', date: '2027-01-02', items: [
        '🏀 NBA 2K27 웹게임 첫 출시 — 30개 팀 · 300명 로스터(보준님 제공 2026년 12월 말 주요 선수 능력치 그대로 반영)',
        'Play Now: 동부/서부 30팀 선택, 코트 프리셋 7종(NBA Today · Eras 1984/1991/2003/2010/2015 · Rucker Park), 쿼터 길이 1/2/3/12분, 난이도 루키/프로/올스타/명예의 전당',
        '실제 5대5 Canvas 2D 엔진: 리듬 슈팅 미터 + 초록 존 Green Release, 자유투 리듬 미터, 5종 테이크오버 게이지 자동 발동 + 오라 연출',
        '공격 조작: 이동·스프린트·포스트업, 레이업/덩크/플로터 자동 판정, 패스·로브(앨리웁)·지정 패스(1~5), 픽앤롤(롤/페이드 전환), 드리블 무브, 타임아웃',
        '수비 조작: 밀착 수비, 선수 교체, 블록/리바운드 점프, 스틸(남발 시 파울 위험), 핸즈업 견제 강도 배지(녹색 약함 · 노랑 보통 · 빨강 강함)',
        'NBA 공식 룰: 24초 샷클락(공격 리바운드 시 14초 리셋), 8초 백코트, 3초 페인트존, 5초 인바운드, 개인 파울 6개 퇴장, 팀 파울 보너스, 슈팅 파울/앤드원, 블록·스틸·인터셉트, 아웃 오브 바운드, 연장전',
        'MyCAREER: 이름·포지션·6종 아키타입·외형 커스터마이저 + 8개 능력치 강화',
        'MyTEAM: 6등급 카드 컬렉션·3종 팩·5인 라인업·카드 성장',
        'MyNBA: 30팀 중 GM 1팀 선택 → 82경기 정규시즌 시뮬레이션·순위표·트레이드·드래프트·플레이오프',
        '2K27 가이드 & 정보 허브: 입문 순서, 버튼 대응표, 조작 요약, 픽앤롤 4단계, 초보 실수, 2K27 변경점, NBA 룰, ProPLAY, 페이스 스캔, 30팀 도감',
        'Web Audio 합성 효과음(로우패스 필터로 따뜻한 사운드), 음소거 토글, 앱 아이콘·manifest·버전 표기·업데이트 확인·패치 노트'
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
    const chip = document.getElementById('updCheck');
    if (manual && chip) chip.textContent = '확인 중…';
    try {
      const res = await fetch('version.json?ts=' + Date.now(), { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const j = await res.json();
      latest = j;
      const newer = cmp(j.version, VERSION) > 0;
      if (chip) chip.textContent = newer ? ('⬆ 새 버전 v' + j.version + ' — 새로고침하세요') : (manual ? '최신 버전 ✓' : '업데이트 확인');
      if (manual) {
        if (newer) APP.toastGlobal('새 버전 v' + j.version + '이 있습니다 — 새로고침(Ctrl+Shift+R)하세요');
        else APP.toastGlobal('최신 버전입니다 (v' + VERSION + ')');
      }
      return j;
    } catch (e) {
      if (chip) chip.textContent = '업데이트 확인';
      if (manual) APP.toastGlobal('업데이트 확인 실패 — 오프라인일 수 있습니다');
      return null;
    }
  }
  function openPatchNotes() {
    const body = `<div class="version-line"><span class="badge o">v${VERSION}</span><span class="small muted">최신 버전 · 2027-01-02 · build 20270102b</span>${latest && cmp(latest.version, VERSION) > 0 ? `<span class="badge g">새 버전 v${latest.version} 있음</span>` : ''}</div>`
      + PATCH_NOTES.map(n => `<h4 style="margin:14px 0 4px;font-size:14px">v${n.version} <span class="small muted" style="font-weight:400">${n.date}</span></h4>` + n.items.map(i => `<div class="pt-item">${APP.esc(i)}</div>`).join('')).join('');
    APP.modal('ℹ️ 패치 노트 · 버전 정보', body, '<button class="btn ghost" id="updCheck" type="button">🔄 업데이트 확인</button><button class="btn" data-close="1" type="button">닫기</button>');
    const uc = document.getElementById('updCheck'); if (uc) uc.addEventListener('click', () => check(true));
  }
  function init() { setTimeout(() => check(false), 500); }
  global.NBA2K_UPDATE = { check, openPatchNotes, init, VERSION };
})(window);
