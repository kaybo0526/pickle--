/* NBA 2K27 Web v2.1.0 — update.js : version.json check + patch notes (ℹ️ modal) */
(function (global) {
  'use strict';
  const APP = global.NBA2K_APP; if (!APP) return;
  const VERSION = APP.APP_VERSION;
  const PATCH_NOTES = [
    {
      version: '2.1.0', date: '2027-01-02', items: [
        '🎮 [최우선 버그 수정] 조이스틱·키보드 이동 방향 반전 수정 — 이제 어느 카메라(2K 캠 공격/수비 180° 스윙, 방송 캠)에서도 조이스틱을 위로 밀면 화면 위(코트 안쪽), 아래로 당기면 화면 아래, 왼쪽/오른쪽으로 밀면 화면의 그 방향으로 선수가 이동합니다 (매 프레임 카메라 forward/right 벡터를 XZ 평면에 투영해 입력을 월드 좌표로 변환, 친구 대전 게스트 입력에도 동일 적용)',
        '🧍 11명 슈퍼스타 프로필·신체 수치 3D 모델링 — 빅터 웸반야마(224cm/106kg/윙스팬 244cm), 루카 돈치치(203/104/206), 야니스 아데토쿤보(211/113/221), 스테픈 커리(188/92/193), 샤이 길저스-알렉산더(198/88/213), 니콜라 요키치(211/128/221), 앤서니 에드워즈(193/101/206), 제이슨 테이텀(203/103/211), 케어드 커닝햄(198/99/213), 케빈 듀란트(211/105/226), 르브론 제임스(206/113/213)의 키·체격(어깨/몸통/허벅지)·윙스팬(팔 길이)·피부톤·헤어(짧은 머리/페이드/곱슬/풍성한 아프로/콘로우 브레이드)·수염(턱/풀비어드)·머리띠를 실제 3D 지오메트리에 반영',
        '📷 11명 실제 얼굴 사진(페이스 온) 적용 — 보준님이 보내주신 사진 11장에서 얼굴을 정밀 크롭·피부색 페더링한 256×256 경량 텍스처(assets/faces/*.webp)를 3D 머리 메쉬에 매핑하고, 프로필/선수 카드 초상화(assets/portraits/*.jpg)에도 사용. 듀란트 흑백 사진은 따뜻한 갈색 피부톤으로 컬러라이즈. 선수 프로필 모달에서 얼굴 사진 업로드/교체·머리띠 토글 가능',
        '🏟️ 홈 구장 코트 대개편 — 선택한 홈팀 컬러·풀네임·약어로 그린 센터코트 대형 기하학 엠블럼, 베이스라인·에이프런 워드마크, 홈팀 컬러 페인트존, 어두운 코트 외곽 에이프런, 고해상도 플랭크 결·우드 그레인',
        '👨‍⚖️ 심판 2명(흑백 줄무늬 유니폼+휘슬)이 볼을 따라 베이스라인·사이드라인을 실제로 이동하며, 파울·바이얼레이션·득점 시 팔을 들어 올리는 심판 모션',
        '🎉 다층 관중석 InstancedMesh — 홈팀 컬러가 섞인 780명(모바일 340명) 3D 관중이 득점/덩크/블록/테이크오버 때 일으켜 일어나 들썩이는 기립 파도 연출 + 코트사이드 벤치(앉은 팀원·감독) + 스코어러 테이블 + 회전 LED 리본보드',
        '💡 시네마틱 라이팅 & 후처리 — PCFSoftShadowMap 실제 방향성 그림자 + 발밑 컨택트 블롭 섀도우(높이따라 축소), 천장 트러스에서 코트로 쏟아지는 반투명 고드레이 빔 4~6개, 하드우드 스펙큘러(Phong) 청소코트 반사 스윕 + 천장 불빛 풀, 선수 메쉬 프레넬 림 라이트(차가운 역광), ACESFilmicToneMapping 컬러 그레이딩 + 시네마틱 비네트/색보정 오버레이',
        '🏃 풍부한 액션 — 달리기 상체 기울기·팔다리 스윙, 드리블 손 싱크(좌우 번갈아), 크로스오버·스핀(몸 회전)·스텝백·헤지테이션 바디 잉글리시, 원핸드/두손 덩크 체공·림 매달림 반동·흔드는 그물·먼지/스파크·충격파 링, 레이업/플로터, 슛 폼(점프→릴리스→팔로스루 유지), 펌프 페이크, 수비 로우 스탠스 사이드 스텝·핸즈업·점프 블록·스틸 런지, 앵클 브레이커 비틀거림, 리바운드 양손 캐치 + 득점 컨페티·플래시·관중 기립·슈퍼스타 시그니처 이펙트',
        '🎁 선수팩 뽑기 부활(나의 팀 서브탭) — 브론즈(1,000 VC)·실버(2,500)·골드(6,000)·슈퍼스타(15,000) 팩, 등급은 에메랄드~갤럭시 오팔, 카드 개봉 레이·오라 연출. 중복 카드는 능력치 조각 +1과 VC 환급, 새 카드는 바로 내 로스터(벤치)에 투입',
        '📈 선수 키우기(MyCAREER) 부활 — 이름·포지션·아키타입·시대(현대/2000/90/80년대)·키(cm)·몸무게(kg)·피부톤·헤어 스타일·수염·등번호로 내 선수 생성 → 경기 후 VC와 XP 획득 → 레벨업(스킬 포인트 +2)과 능력치 조각 3개로 능력치 성장 → 나의 팀 로스터에서 선발로 올려 3D 코트를 직접 플레이',
        '🧠 감독 모드(MyNBA) 부활 — 30팀 중 1팀 GM으로 정규시즌 82경기 시뮬레이션(다음 경기/10경기/시즌 완료), 동·서부 순위표, AI 트레이드 제안 수락/거절, 드래프트 지명, 플레이오프 토너먼트 브래킷, 10·30·50승·플레이오프 진출·우승 마일스톤 달성 시 VC + 무료 선수팩 티켓 지급',
        '⚙️ 성능: DPR 상한 1.5, 모바일은 그림자 해상도·관중·파티클 수 자동 경감, 경량 로컬 텍스처만 사용(외부 CDN 없음). 3개 메인 창(나의 팀/AI 대전/친구 대전) 구성과 Firebase 친구 대전(nba2k/room/*)은 그대로 유지'
      ]
    },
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
    const body = `<div class="version-line"><span class="badge o">v${VERSION}</span><span class="small muted">최신 버전 · 2027-01-02 · build 20270102c</span>${latest && cmp(latest.version, VERSION) > 0 ? `<span class="badge g">새 버전 v${latest.version} 있음</span>` : ''}</div>`
      + PATCH_NOTES.map(n => `<h4 style="margin:14px 0 4px;font-size:14px">v${n.version} <span class="small muted" style="font-weight:400">${n.date}</span></h4>` + n.items.map(i => `<div class="pt-item">${APP.esc(i)}</div>`).join('')).join('');
    APP.modal('ℹ️ 패치 노트 · 버전 정보', body, '<button class="btn ghost" id="updCheck" type="button">🔄 업데이트 확인</button><button class="btn" data-close="1" type="button">닫기</button>');
    const uc = document.getElementById('updCheck'); if (uc) uc.addEventListener('click', () => check(true));
  }
  function init() { setTimeout(() => check(false), 500); }
  global.NBA2K_UPDATE = { check, openPatchNotes, init, VERSION };
})(window);
