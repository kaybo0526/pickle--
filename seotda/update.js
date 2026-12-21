/* ==========================================================================
   update.js — 섯다 · 새 버전 알림 + 화면 내 「업데이트」 버튼 + 📋 패치 노트
   v2.27.0 (2026-12-21)

   · 50초마다 + 탭 복귀(visibilitychange · focus · online) 시 version.json 을
     캐시 없이(no-store) 확인한다.
   · 지금 열려 있는 화면의 버전/빌드와 서버의 version.json 이 다르면
     "새 버전이 업데이트되었어요!" 배너를 띄운다.
   · [🔄 업데이트] 를 누르면 Cache Storage · Service Worker 를 정리하고
     ?v=<build> 로 강제 새로고침한다. (계정·쩐 같은 localStorage 데이터는 건드리지 않음)
   · 화면 구석 버전칩(id="verChip")을 누르면 📋 패치 노트 모달이 열린다.
   ========================================================================== */
(function () {
  'use strict';

  /* ---------- 지금 이 화면의 버전 (index.html 의 meta 로 주입) ---------- */
  const metaV = document.querySelector('meta[name="app-version"]');
  const metaB = document.querySelector('meta[name="app-build"]');
  const APP_VERSION = (metaV && metaV.content ? metaV.content : '2.27.0').trim();
  const APP_BUILD = (metaB && metaB.content ? metaB.content : '20261221a0').trim();

  const VERSION_URL = 'version.json';
  const POLL_MS = 50000;          // 50초마다
  const FIRST_CHECK_MS = 2200;    // 첫 화면 그린 뒤 살짝 늦게
  const DISMISS_KEY = 'seotda.upd.dismiss';

  /* ---------- 패치 노트 (최신이 맨 위) ---------- */
  const NOTES = [
    {
      v: '2.27.0', latest: true,
      items: [
        "🖼️ 상점에 「아바타」 카테고리가 생겼습니다 — 쩐 또는 💎 보석으로 사서 영구 소장하는 고퀄리티 아바타 20종(일반 5 · 고급 5 · 희귀 5 · 전설 5)입니다. 상점 탭에서 등급별로 나뉘어 보이고, 아바타를 누르면 지금 낀 테두리와 함께 크게 미리 보며 그 자리에서 구매·되팔기(기준가 50%)·장착할 수 있습니다",
        "🎨 아바타 20종 — 일반: 타짜 · 복주머니 · 화투 학 · 시바 타짜 · 달빛 도박사 / 고급: 쿨캣 · 갓 선비 · 사이버 여우 · 벚꽃 키츠네 · 황금 두꺼비 / 희귀: 백호 수호신 · 심해 크라켄 · 다크 나이트 · 달토끼 술사 · 매화 검객 / 전설: 천상 불사조 · 황금 용왕 · 은하 마법사 · 흑요석 제왕 · 황혼 구미호",
        "🙂 꾸미기 「아바타」 탭에서 보유 아바타를 고르고 장착·해제합니다 — 장착 해제하거나 기본 아바타를 고르면 닉네임 첫 글자로 만든 금빛 이니셜 기본 아바타로 돌아갑니다 (기존 업적·챕터·관리자 이모지 아바타도 그대로 사용할 수 있습니다)",
        "✨ 장착한 아바타는 홈 프로필·꾸미기·내/타인 계정 정보·순위표·친구 목록·실시간 접속자·게임 좌석(나와 온라인 상대 모두)에 선명하게 보입니다 — 온라인 방 상태와 순위 기록(lb)에 아바타·테두리 ID를 함께 실어 상대 화면에서도 내 아바타와 테두리가 그대로 보입니다",
        "👑 테두리와도 잘 어울립니다 — 챕터2 6도시 올클리어 「천하통일 금관」(fx1) · 무지개 · 홀로그램 같은 테두리를 두르면 아바타 둘레로 테두리 링이 살아나고, 상점·꾸미기·상세 미리보기에서 미리 확인할 수 있습니다",
        "🛡️ 구버전 지갑·순위표처럼 아바타 값이 없거나 알 수 없는 값이 남아 있어도 닉네임 첫 글자 기본 아바타로 안전하게 표시됩니다",
        "⚡ 무거운 비트맵 이미지나 blur 필터 없이 경량 인라인 SVG 와 기존 CSS 효과만 사용해 모바일에서도 가볍고 또렷합니다"
      ]
    },
    {
      v: '2.26.5', latest: false,
      items: [
        "🎴 온라인 대전에서 한 판에 카드가 4장까지 쌓이거나, 카드를 한 번 깠는데 두 번 까지고, 제한시간 초가 왔다갔다하며, 손대지 않은 베팅이 자동으로 체크·다이·승리로 이어지던 버그를 고쳤습니다 — 판이 여러 겹으로 돌거나 재연결 뒤 예전 메시지가 다시 처리되던 문제입니다",
        "🔒 한 판 진행 루프에 세대 토큰을 붙여 새 판·새 테이블·방 이동 때마다 이전 루프·타이머·쪼기·선택 콜백을 전부 정리합니다 — «다음 판»을 두 번 눌러도 판은 한 번만 시작합니다",
        "🃏 카드 장수 상한(2장 패방 2장 · 3장 패방 3장 · 재경기 2장)과 같은 장 중복 배분 금지 가드를 넣어 카드가 4장이 되는 일이 없습니다",
        "📨 방 메시지(액션·카드 선택·확정·쪼기 완료)에 판 번호·라운드·턴 토큰을 실어 지난 턴·다른 판·중복 도착 메시지를 무시합니다 — 재연결로 같은 메시지가 다시 와도 자동 체크/다이·두 번 쪼기가 되지 않습니다",
        "⏱️ 참가자 화면 타이머는 지금 턴·단계에 맞는 메시지만 받고, 남은 시간을 뒤로 되돌리는 늦게 온 메시지는 버립니다 — 제한시간 초가 왔다갔다하지 않습니다",
        "📡 재연결 시 이미 처리한 방 메시지는 다시 전달하지 않고, 끊긴 동안 놓친 메시지만 전달하도록 Firebase 목록 구독을 보강했습니다",
        "🛠️ 채팅·이모티콘이 많은 2~3인 대전에서도 같은 증상이 없도록 방 입장·퇴장·재입장마다 루프·타이머·오버레이를 100% 정리합니다",
      ]
    },
    {
      v: '2.26.4', latest: false,
      items: [
        "💳 대출 최대 한도가 500만 쩐으로 제한됩니다 — 신용 등급 한도와 역대 최고 자금 중 높은 쪽이 500만 쩐을 넘어도 한 번에 빌릴 수 있는 돈은 최대 5,000,000쩐까지입니다",
        "🏠 대출 창의 단위 선택(10만·100만 쩐)·금액 슬라이더·± 버튼·프리셋·「최대 500만」 버튼·한도 안내와 신용 등급 안내 문구, 홈 신용줄까지 모두 500만 쩐 상한으로 맞췄습니다 — 500만 쩐을 넘는 대출은 차단됩니다",
        "👑 서울 「장회장」 대결의 베팅 턴 제한시간이 5초로 짧아집니다 — 1페이즈·2페이즈 모두 5초이고, 시간 바와 남은 초 표시도 5초에 맞춰 줄어들며 시간이 지나면 기존처럼 자동 체크/다이 처리됩니다",
        "🚉 다른 도시 보스(부산~수원)와 일반 AI전·온라인 대전은 기존 제한시간 그대로입니다 — 상경 지도 서울 상세에 「⏱️ 베팅 턴 제한시간 5초」 안내가 추가되었습니다",
        "🏆 졌는데 승리 이펙트가 뜨던 버그를 고쳤습니다 — 상대 올인보다 크게 걸어 초과분을 돌려받았거나(언콜드 베팅 환불) 사이드 팟만 가져간 판까지 '승리'로 세고 있어 결과 문구·승리 효과음·카드 스킨 승리 이펙트·사륜안 카운터 컷인·전적 승수·승률·연승이 잘못 적용되던 문제입니다",
        "✅ 이제 그 판의 메인 팟을 가져간 실제 승자만 승리로 인정합니다 — 결과 카드「승리/패배」·카드 스킨 승리 이펙트(chrome·aurora·rainbow·void·champagne·snowaurora·bell·fireworks·sharingan)·사륜안 카운터 컷인·초특급 승리 연출이 모두 실제 승자 기준으로만 발동하고, 무승부는 승리로 치지 않습니다",
        "🔧 새 대결을 시작할 때 판 번호가 1로 돌아가 직전 대결의 판 번호와 겹치면 초특급 승리 연출이 가려지던 문제도 함께 고쳤습니다",
      ]
    },
    {
      v: '2.26.3', latest: false,
      items: [
        "👑 챕터2 「상경 일지」 6도시 올클리어 전용 보상이 생겼습니다 — 부산·대구·대전·천안·수원·서울을 모두 클리어하면 상점에서는 살 수 없는 한정 칭호 「👑 천하통일」(금빛+크로마 쉬머, ✦ 반짝임)과 한정 테두리 「천하통일 금관」(금빛 금관 링 + 보석빛 코닉 흐름 + ✦ 반짝임)이 자동 지급됩니다",
        "🎉 서울(6번째 도시)을 격파해 여섯 도시가 모두 클리어되는 순간 전용 축하 배너·토스트와 함께 보상이 지급됩니다. 기본 칭호·기본 테두리를 쓰고 있으면 받자마자 바로 자동 장착되고, 이미 다른 칭호·테두리를 쓰고 있으면 덮어쓰지 않고 꾸미기에 NEW 배지로 남습니다 (꾸미기에서 언제든 장착·해제 가능)",
        "🔄 이미 6도시를 모두 클리어해 둔 기존 계정도 접속하거나 상경 지도·꾸미기를 열면 한 번만 자동으로 소급 지급됩니다 — 상경 지도에는 「챕터2 6도시 올클리어 보상」 안내줄이 추가되었습니다",
        "💫 테두리 「천하통일 금관」은 꾸미기·상세 미리보기·홈 프로필·내/타인 계정 정보·게임 좌석(나와 온라인 상대 모두)·순위표에 보이고, 칭호 「👑 천하통일」은 꾸미기·프로필·좌석·순위표에 반짝이는 금빛+크로마 쉬머로 표시되며 온라인 순위 기록과 동기화됩니다",
        "⚡ 무거운 blur·drop-shadow 없이 그라데이션 흐름과 transform/opacity·배경 위치만 움직여 60fps로 가볍게 동작합니다 (모션 줄이기 설정에서는 정적으로 표시)"
      ]
    },
    {
      v: '2.26.2', latest: false,
      items: [
        "🧠 기억상실(3장 섯다) 수정 — 처음 두 장을 3초간 보여준 뒤 뒤집어 가립니다. 세 번째 장은 뒤집지 않고 그대로 공개되고, 세 번째 장을 받고 베팅하는 동안에도 처음 두 장만 가려져 있습니다. 베팅이 끝나 3장 조합을 고르는 단계에 들어서면 세 장 모두 공개되어 평소처럼 족보를 보며 조합을 고릅니다",
        "🌑 깜깜이(밀가루 폭탄, 3장 섯다) 수정 — 처음 두 장을 받았을 때는 아직 가려지지 않아 공개할 카드 1장을 둘 다 보고 고를 수 있습니다. 공개 카드를 고르는 그 순간 🍞 밀가루가 날아와 공개하지 않은 비공개 패 1장을 덮고(대전은 밀가루 폭탄, 나머지 도시는 🌑 깜깜이), 3번째 장을 받고 베팅할 때도·3장 조합 선택 창에서도 그 카드는 계속 가려져 있습니다. 그 카드가 든 조합은 족보·점수 미리보기가 ??로 숨겨지고(★ 최고 표시도 숨김), 조합을 고르고 쇼다운에 들어가면 공개되어 정상 판정됩니다",
        "🔁 재경기(무승부·구사) 판에서 깜깜이가 걸리면 공개 선택 단계가 없으므로 새로 받은 두 장 중 랜덤 1장에 밀가루를 던져 가리고, 쇼다운(결과 판정) 때까지 계속 모르는 상태로 둡니다",
        "🧩 기억상실과 깜깜이가 한 판에 함께 걸려도 카드 가림이 꼬이지 않습니다 — 베팅 중에는 기억상실이 처음 두 장을 가리고, 조합 선택에서 기억상실만 풀리며 깜깜이 1장은 그대로 남습니다. 공개 카드 선택 창에서도 가려진 카드는 뒷면으로 표시됩니다",
        "📜 상경 일지 도시 설명·첫 진입 안내·기믹 설명·업적 문구를 새 규칙(기억상실은 조합 선택 때 공개 · 깜깜이는 조합 선택까지 유지 후 쇼다운 공개)에 맞게 다듬었습니다"
      ]
    },
    {
      v: '2.26.1', latest: false,
      items: [
        "📱 모바일 최적화 — 챕터2 「상경 일지」 지도·도시 상세·보석 부적, 보스전 상단 기믹 HUD·체력바·내 패 영역, 💳 대출 100만 쩐 단위 화면, 업적 「🚉 상경」 탭을 360×640 같은 작은 폰과 가로 화면까지 다시 잡았습니다. 지도 핀·CLEAR 도장·도전 배지가 겹치지 않게 간격을 넓히고, 부적 구매·± 버튼·10만/100만 단위 토글·보상 받기 버튼을 손가락에 맞는 크기(40px 이상)로 키웠습니다",
        "🚉 보스전 챕터2가 여섯 도시 모두 3장 섯다로 통일됩니다 — 부산·대구·대전도 3장 패방으로 치르고(지도·상세의 「2장」 표시도 3장 기준으로 변경), 3장 조합 선택과 기믹(손떨림·기억상실·깜깜이/밀가루 폭탄·판 엎기)이 그대로 자연스럽게 동작합니다",
        "🫨 손떨림 기믹이 걸린 판에서는 베팅 버튼(체크·콜·삥·따당·하프·맥스·올인·다이)이 모두 같은 모양·같은 색으로 통일됩니다 — 색으로 버튼을 구분할 수 없고 글자를 읽고 눌러야 합니다. 손떨림이 걸리지 않은 판으로 넘어가면 원래 색과 모양으로 바로 돌아옵니다",
        "🏆 통계창에 보스전 진행률이 표시됩니다 — 내 전적에는 챕터1 단두대 N/6(%), 챕터2 상경 일지 N/6(%)와 클리어한 도시가, 다른 사람 계정 정보에도 「상경 일지 N/6 (%)」가 함께 보입니다 (챕터2 기록이 없는 예전 데이터는 0/6으로 안전하게 표시)",
        "🚉 상경 일지에 처음 들어가면 첫 진입 안내가 한 번 뜹니다 — 여섯 도시가 모두 3장 섯다이고, 도시 보스마다 손떨림·기억상실·깜깜이·출혈·흡혈·어지러움·판 엎기·분신·분노 침묵 같은 특수 기믹이 걸린다는 점과 🧿 보석 부적으로 대비하는 방법을 알려 줍니다",
        "🔍 상경 지도 아래쪽 설명 글씨를 키웠습니다 — 보스 소개 대사·기믹 설명·클리어 보상·입장료 문구를 모바일에서도 시원하게 읽을 수 있게 폰트와 줄간격을 키웠습니다",
        "🧩 챕터2 보스전에서 3장을 들었을 때 내 패 옆 족보·안내 글씨가 좁게 찌그러지지 않게 줄바꿈 배치를 손봤습니다"
      ]
    },
    {
      v: '2.26.0', latest: false,
      items: [
        "🚉 보스전 챕터2 「상경 일지」가 열렸습니다 — 보스전 챕터1의 1~6단계를 모두 클리어하면 대한민국 상경 루트 지도(부산 → 대구 → 대전 → 천안 → 수원 → 서울)가 열리고, 이전 도시를 클리어해야 다음 도시로 갈 수 있습니다. 클리어한 도시에는 빨간 CLEAR 도장이 찍힙니다",
        "🌉 여섯 보스 — 부산 항구도시 갈매기(입장료 100만 · 보스 200만 · 2장) · 대구 푸른피 에이스(100만 · 200만 · 2장) · 대전 튀김소보로 대마왕(150만 · 300만 · 2장) · 천안 호두 브라더스 형 호·동생 두(200만 · 각 500만 · 3장) · 수원 왕갈비 뱀파이어(300만 · 750만 · 3장) · 서울 장회장(500만 · 1,500만 · 3장) — 보스마다 전용 등장 대사·패배 대사가 있습니다",
        "🎨 도시마다 전용 게임판 배경 — 부산은 밤의 항구 선착장과 출렁이는 나무 갑판, 대구는 밤의 야구장 마운드와 파란 조명, 대전은 빵 진열대와 오븐 불빛이 있는 밀가루 반죽대, 천안은 갈림길과 호두과자 가게(형 쪽은 진한 갈색·동생 쪽은 밝은 갈색), 수원은 성곽과 붉은 달 아래 숯불 갈비 석쇠, 서울은 한강 야경이 보이는 펜트하우스 검은 대리석 금테 테이블입니다",
        "🫨 기믹 9종 — 손떨림(50% 베팅 버튼 뒤섞임·파도에 배가 흔들림) · 기억상실(25% 패를 3초 보여준 뒤 강속구처럼 날아가며 뒤집힘) · 깜깜이(20% 첫 베팅 라운드 패 1장 가림 · 대전은 밀가루 폭탄) · 출혈(70% 판 종료 시 보유 칩 2% 차감) · 흡혈(50% 보스가 이기면 판돈 20% 회복) · 어지러움(10% 3장 조합이 무작위로 정해짐) · 판 엎기(지기 직전 판돈이 보스 자금의 30% 이상이면 판을 무효로 엎음 · 대전은 「다시 굽기」) · 분신(천안 2명과 3인 판 · 협공 베팅) · 분노 침묵(형제 한 명 파산 시 남은 쪽 분노 — 다음 판 확정 침묵, 이후 20% · 침묵 판은 다이 금지·보스 올인 금지, 카드 받기 전 미리 표시)",
        "👑 서울 장회장 — 1페이즈: 손떨림·기억상실·깜깜이·출혈·흡혈 중 2개 랜덤 + 판 엎기 1회. 2페이즈(자금 30% 이하): 체력바가 붉게 변하고 유리창에 금이 가며, 매 베팅을 하프 이상으로 하고 어지러움이 더해집니다",
        "❤️ 보스 남은 자금을 「처음 자금 대비 %」 체력바(남은 자금 %)로 표시하고, 게임 화면 상단에 이번 판에 걸린 기믹을 아이콘과 이름으로 보여 줍니다 — 판 엎기를 쓰면 「판 엎기 사용함」 표시가 남습니다",
        "🧿 보석 부적으로 대비하세요 — 정화 부적(💎60 · 걸린 기믹 1개 해제, 판 엎기·분신은 해제 불가) · 예지 부적(💎40 · 다음 판에 걸릴 기믹 미리 표시). 상경 지도에서 보석으로 사고, 입장 전 최대 2개까지 챙겨 갑니다(입장 시 소모 · 다른 모드에서는 사용 불가)",
        "🏆 업적에 새 탭 「🚉 상경」이 생겼습니다 — 도시 첫 클리어 6종 + 기믹 극복 미션 10종(손떨림·기억상실·깜깜이·어지러움·분노 침묵 판 승리, 판 엎기 당하고도 파산, 출혈·흡혈 극복, 맨몸 상경, 부적 2종 활용, 장회장 2페이즈 격파)까지 16종. 챕터 올클리어 보상은 150만 쩐 + 💎120 + 칭호 「상경의 지배자」, 서울 클리어 보상은 칭호 「서울의 주인」입니다",
        "💳 대출이 100만 쩐 단위로도 가능해졌습니다 — 10만 쩐 / 100만 쩐 단위를 고르고 슬라이더·± 버튼·금액 프리셋·최대로 금액을 정합니다. 대출 한도는 신용 등급 한도와 <b>역대 최고 자금(손+통장 최고 기록)</b> 중 높은 쪽까지 확장되고, 100만 쩐 단위 상환 버튼도 추가했습니다(이자·24시간 기한·연체 규칙은 그대로)",
      ]
    },
    {
      v: '2.25.2', latest: false,
      items: [
        "🚪 나가기 예약이 더 빨라졌습니다 — 이번 판 결과 화면과 «다음 판» 버튼이 뜬 뒤 정확히 1초(1000ms) 만에 자동으로 나갑니다 (AI전 · 보스전 · 온라인 멀티 공통)",
        "👑 온라인 대전에서 방장이 나가기 예약을 켜면 결과 1초 뒤 남은 참가자 중 첫 번째 사람에게 방장을 넘기고 깔끔하게 나갑니다 — 혼자 남았으면 방이 닫힙니다",
        "🔄 결과 화면에서 «다음 판»을 누르면 예약은 취소되고, 판 진행 중 예약을 취소하면 결과가 떠도 나가지 않습니다 — 남은 타이머와 중복 퇴장도 정리했습니다",
        "🧹 서버 정리 — 접속하지 않아 쌓여 있던 죽은 방·개인 채널 메시지와 멈춘 접속 표시를 주기적으로 청소합니다 (실제 유저와 살아 있는 방은 건드리지 않습니다)",
        "🛡️ 실시간 연결 안정화 — 같은 접속 표시를 잇달아 다시 쓰지 않고, 재연결 요청이 겹쳐도 한 번만 연결하며, 통신 오류가 화면을 깨뜨리지 않게 보강했습니다"
      ]
    },
    {
      v: '2.25.1', latest: false,
      items: [
        "🏦 통장 이자율 밸런스를 낮췄습니다 — 보스전 최고 클리어 단계별 기본 이율이 0단계 2% · 1단계 2.5% · 2단계 3% · 3단계 3.5% · 4단계 4% · 5단계 5% · 6단계 올클리어 6% 로 바뀝니다",
        "💳 신용 등급 우대도 함께 조정했습니다 — 2등급 +0.5%p · 1등급 +1%p (3~5등급은 우대 없음 · 6등급은 이자 정지 그대로)",
        "👑 보스전 6단계 올클리어 + 신용 1등급이면 하루 최대 7% 입니다",
        "🏦 통장 창의 이율 구성 · 예상 이자 · 신용 등급 안내 문구가 모두 새 이율로 표시됩니다"
      ]
    },
    {
      v: '2.25.0', latest: false,
      items: [
        "🛒 꾸미기·상점에서 상품을 누르면 «상세보기» 창이 열립니다 — 작은 칸이 아니라 실제 모습 그대로 크게 보여 줍니다(카드 스킨은 앞·뒷면, 게임 판은 중앙 펠트, 테두리·배경·칭호·이름표·아바타·이모티콘도 전부)",
        "✨ 희귀·전설·크로마 카드 스킨에는 «이펙트 미리보기» 버튼이 붙었습니다 — 사기 전에 승리 이펙트를 그 자리에서 그대로 재생해 볼 수 있습니다(사운드 포함)",
        "👁️ 「우치하 사륜안」은 «카운터 컷인 미리보기»도 있습니다 — 실제 게임처럼 어두워지며 각성 움짤 · COUNTER! · 역전 개안 연출이 재생됩니다",
        "⚡ 번거롭지 않게 — 꾸미기 카드 아래 «바로 장착» 칩으로 예전처럼 한 번에 장착하고, 상세보기 창 안에서도 장착·해제·구매·되팔기가 바로 됩니다",
        "📜 누적 업적에 «상점 소비» 계열이 생겼습니다 — 지금까지 상점·상자에서 쓴 쩐(10만 → 100만 → 1,000만 → 5,000만 → 1억)이 소급 반영되고, 마지막 단계에서 칭호 「소비의 제왕」이 열립니다",
        "👑 전설 업적 «삼연재경» — 한 판에서 구사·멍텅구리 구사나 무승부로 재경기가 3번 연속 이어지면 달성됩니다(AI전·온라인전 모두, 판이 새로 시작되거나 승부가 나면 처음부터)",
        "📋 순위표에서 「○ 오프라인 · 3시간 전」 칩을 없앴습니다 — 접속 중이면 닉네임 옆 아주 작은 초록 점 하나만 찍혀 닉네임·칭호·자본이 넓고 선명하게 보입니다(친구 목록의 접속 표시는 그대로)"
      ]
    },
    {
      v: '2.24.1', latest: false,
      items: [
        "👁️ 「우치하 사륜안」을 끼면 렉이 걸리던 문제를 잡았습니다 — 카드가 돌고 빛나던 움직임은 그대로 두고, 매 프레임 다시 칠하던 무거운 효과만 걷어냈습니다(휴대폰 Safari 기준)",
        "🎴 카드 앞면 사륜안 링·프리즘 시머, 뒷면 부채·홀로그램 테두리가 이제 «그림만 움직이는» 방식(transform·opacity)으로 돌아갑니다 — 화면 다시 그리기·필터·혼합 모드 애니메이션을 모두 뺐습니다",
        "🖼️ 각성 움짤을 2.4MB → 약 670KB 로 다시 구웠습니다(460px · 24색 · 35프레임). 그림은 그대로, 첫 프레임부터 재생되는 것도 그대로입니다",
        "⚡ 게임을 시작할 때마다 2.4MB 를 통째로 내려받아 메모리에 붙잡아 두지 않습니다 — 시작할 때는 «미리 알려만 주고», 실제로 컷인이 뜰 때 가볍게 받아 씁니다",
        "🎬 컷인 동안 뒤 화면의 카드 장식은 잠시 멈춥니다(움짤을 푸는 4초 동안 같이 움직이면 가장 버벅였습니다) — 끝나면 멈춘 자리에서 이어집니다",
        "🃏 상점·꾸미기의 크로마 카드 테두리는 여러 칸이 한꺼번에 보이는 화면이라, 도는 시머 대신 멈춘 광택 한 줄로 바꿨습니다",
        "🚫 테스트 계정은 이제 순위표(lb)에 절대 오르지 않습니다 — 테스트 모드(?test=1 · 자동화 브라우저 · 테스트 저장값)와 테스트용 닉네임(테스트·test·dummy·qa·검증·섯다테스트 등)을 코드에서 막았습니다",
        "🧹 서버에서 지워진 계정은 이 기기에 지갑이 남아 있어도 순위표에서 즉시 사라집니다 — 순위표가 서버 기록과 1:1로 맞습니다(지갑·쩐 데이터는 건드리지 않습니다)",
        "🔁 이미 올라가 있던 내 테스트 계정 기록은 접속할 때 스스로 지웁니다"
      ]
    },
    {
      v: '2.24.0', latest: false,
      items: [
        "🌈 전설 위의 새 등급 「크로마(CHROMA)」가 열렸습니다 — 오색 무지개/크림슨 홀로그램 등급 배지에, 상점·꾸미기 카드에는 테두리를 도는 무지개 시머가 붙습니다",
        "👁️ 크로마 1호 카드 스킨 「우치하 사륜안」 — 80,000,000쩐 · 앞면은 다크 오닉스/크림슨 바탕에 사륜안 토모에(곡옥) 링이 천천히 돌고 숫자·光·공산명월이 붉게 빛납니다",
        "🪭 뒷면은 우치하 일족 부채 문양을 카드 가운데 크게 올리고, 크림슨 프레임 위로 크로마 홀로그램 테두리 광택이 흐릅니다",
        "✨ 섯다·승리 순간 전용 이펙트 — 붉은 사륜안 링이 회전하며 크로마 프리즘과 다크크림슨 에너지 파동, 붉은 섬광과 까마귀 깃털·불꽃 파티클이 퍼지고 묵직한 전용 사운드(북·저음 오라·금속 울림·날갯짓)가 함께 터집니다",
        "🩸 역전(카운터) 컷인 — 이 스킨을 장착한 사람이 ① 암행어사 역전 ② 땡잡이 역전 ③ 구사 역전 ④ 무승부(재경기) 판 역전 ⑤ 끗으로 승리 하면, 화면이 어두워지며 사륜안 각성 움짤이 16:9 와이드 프레임에 재생됩니다",
        "🔥 움짤이 눈을 뜨는 순간 「COUNTER! · 역전 개안」 타이포와 함께 붉은 충격파·회전하는 사륜안 링·까마귀 깃털이 터지고, 날카로운 사륜안 개안 효과음이 울립니다 (컷인은 매번 첫 프레임부터 재생)",
        "👀 이 컷인은 스킵할 수 없습니다 — 약 4초 동안 강제로 구경한 뒤에 결과창과 다음 판이 이어집니다. 온라인 대전에서도 방장·참가자 모두 같은 순간에 이 연출을 끝까지 본 뒤 결과를 확인합니다",
        "🎴 일반 땡·광땡·알리 승리처럼 위 다섯 조건이 아닌 승리에서는 평소처럼 사륜안 승리 이펙트만 나옵니다",
        "💎 구매·선물·장착은 그대로 — 상점 › 🃏 카드 스킨, 꾸미기, 내 프로필, SD1 저장 코드, 온라인 상대 화면, 🛠️ 관리자 아이템 지급·가격 조절·특가 목록에 크로마 등급까지 모두 연결했습니다"
      ]
    },
    {
      v: '2.23.0', latest: false,
      items: [
        "🎄 상점 › 🃏 카드 스킨 탭 맨 위에 「🎄 연말 한정!!」 묶음이 생겼습니다 — 한 해의 끝을 담은 10종(일반 3 · 고급 3 · 희귀 2 · 전설 2), 카드 앞·뒷면만 바뀝니다",
        "⚪ 일반 3종 — 첫눈 스노우 20만 쩐(네이비 눈송이 도트) · 홀리 타탄 35만 쩐(호랑가시나무 잎·열매 + 초록/빨강 타탄 체크) · 캔디케인 60만 쩐(빨강/하양 사선 줄무늬)",
        "🟢 고급 3종 — 진저브레드 200만 쩐(쿠키 브라운 + 흰 점선 아이싱 + 컬러 도트) · 노르딕 니트 400만 쩐(크림/버건디 털스웨터 무늬) · 송년 색동 700만 쩐(오방 색동 스트라이프)",
        "🟣 희귀 2종 — 샴페인 카운트다운 💎560(골드 반짝이 + 2027) · 오로라 설원 1,800만 쩐(민트/퍼플 극광 그라데이션), 둘 다 뒷면에 시머 애니메이션",
        "🟡 전설 2종 — 제야의 종 💎1,040(딥네이비 금박 종 문양) · 자정 불꽃놀이 4,000만 쩐(딥퍼플 밤하늘 폭죽)",
        "✨ 희귀·전설 4종은 섯다·승리 순간 전용 이펙트가 터집니다 — 샴페인은 코르크가 터지며 금빛 기포가 솟고, 오로라는 화면 위로 물결이 번지고, 제야의 종은 종이 울리며 금빛 파동과 종소리가 퍼지고, 불꽃놀이는 화면 전체에 축포가 터집니다 (종·폭죽은 Web Audio 효과음 포함)",
        "📅 연말 한정은 Asia/Seoul 기준 12월 31일 23:59까지만 판매합니다 — 2027년 1월 1일 0시부터는 상점에서 「⏳ 판매 종료」로 잠기고 연말 상자도 열리지 않습니다. 이미 산 스킨은 계속 장착·사용할 수 있습니다",
        "🎟️ 🎉 이벤트 탭에 「🎄 연말 카드스킨 상자권」 카드가 열렸습니다 — 계정당 1장, 12월 31일까지만 받을 수 있고, 받자마자 상점 › 🎁 상자 화면으로 넘어갑니다",
        "🎄 「연말 카드스킨 상자」는 상자권으로만 열립니다(판매하지 않습니다) — 상자권이 있으면 「🎟️ 무료 상자권으로 열기 (1개 보유)」 버튼이 맨 위에 뜨고, 연말 한정 10종 중 1종이 확정으로 나옵니다",
        "🎲 확률은 등급 순입니다 — 일반 3종 합 55%(각 18.33%) · 고급 3종 합 30%(각 10%) · 희귀 2종 합 12%(각 6%) · 전설 2종 합 3%(각 1.5%). 상자의 「확률·구성 보기」에 종별 확률과 등급 합계가 함께 나옵니다",
        "♻️ 같은 스킨이 또 나오면 기존 상자처럼 등급별 보석으로 환급됩니다 (일반 💎15 · 고급 💎40 · 희귀 💎100 · 전설 💎250)",
        "🖼️ 장착한 연말 스킨은 온라인 대전 상대 화면·내 프로필·SD1 저장 코드·관리자 아이템 지급/가격 조절 목록에도 그대로 연결됩니다"
      ]
    },
    {
      v: '2.22.0', latest: false,
      items: [
        "🎴 게임 판(테이블 매트) 스킨 12종을 새로 만들었습니다 — 카드가 놓이는 가운데 판이 통째로 바뀝니다. 기본 클래식 딥그린 + 일반 4종(에메랄드 펠트 · 로열 네이비 · 버건디 벨벳 · 모던 슬레이트 — 카드 스킨과 같은 결로 깔맞춤) · 고급 3종(레트로 화투 담요 · 자개 옻칠 · 금박 로열 다마스크) · 희귀 2종(미드나잇 벨벳 · 프리즘 샤인 매트) · 전설 2종(천상 무지개 성운 · 암흑 보이드 진영)",
        "🛒 상점 › 🎴 게임 판에서 쩐·💎 보석으로 사고, 안 쓰는 판은 기준가의 50%에 되팔 수 있습니다. 사면 바로 장착됩니다",
        "🎨 꾸미기 › 🎴 게임 판에서 보유한 판을 미리 보고 눌러서 바로 장착합니다 — 고른 판은 AI 대전·보스전·온라인 대전 모두의 게임 화면 중앙 판에 즉시 깔립니다",
        "🖼️ 내 전적·남의 계정 프로필에서 「장착 중인 카드 스킨」 옆에 「장착 중인 게임 판」이 이름·등급·미니 미리보기와 함께 나란히 보입니다 (좁은 화면은 위아래로)",
        "💾 SD1 저장 코드로 옮길 때 게임 판 장착 상태도 함께 넘어가고, 🛠️ 관리자 콘솔의 아이템 지급 목록·상품 가격 조절 목록에도 「🎴 게임 판」이 들어갔습니다",
        "⭐ 꾸미기 › 😀 이모티콘 탭에서도 즐겨찾기를 설정할 수 있습니다 — 가진 이모티콘 카드를 누르면 ★/☆ 가 바뀌고, 게임 중 😀 팔레트의 ⭐ 탭과 같은 저장값이라 어느 쪽에서 담아도 즉시 함께 반영됩니다",
        "🧭 게임 좌석의 닉네임·유형·배지 정렬을 고쳤습니다 — 닉네임 한 줄, 유형(성향)·연승·관리자·다이/올인 배지 한 줄, 쩐·칭호 한 줄로 가지런히 서고, 사람 자리와 AI 자리가 같은 높이에서 맞습니다. 좌석 위로 떠 있던 연승 배지와 쩐 뒤에 붙어 있던 성향 이름도 이 줄로 옮겼습니다",
        "🎴 좌석 유형 배지는 AI 캐릭터 성향 5종(대범형·안전형·블러퍼·계산형·눈치형)까지 색으로 구분하고, 휴대폰에서도 숨기지 않고 보여 줍니다"
      ]
    },
    {
      v: '2.21.0', latest: false,
      items: [
        "📜 업적에 「누적」 탭(Chapter 5)을 새로 열었습니다 — 같은 기록을 단계로 이어 깨는 누적 체인 업적 12계열 · 63단계",
        "🎴 한 칸이 한 계열입니다 — 「총 플레이」는 10판 → 50판 → 150판 → 400판 → 700판 → 1,000판처럼 한 카드 안에서 [n/m단계]로 이어지고, 받으면 그 자리에서 다음 단계가 열립니다. 카드 수가 늘지 않습니다",
        "🏆 12계열: 총 플레이 · 총 승리 · 누적 획득 쩐 · 올인 승리 · 땡 이상 족보 · 특수패 발동 · 광땡 승리 · 보스전 격파 · 누적 출석 · 보석 선물 · 통장 이자 · 플레이 시간",
        "💰 마지막 단계는 큼직합니다 — 1,000판 50만 쩐 · 600승 70만 쩐 · 누적 5억 쩐 100만 쩐 · 300올인 45만 쩐 등, 보석과 전용 칭호(천판의 주인 · 대승부사 · 올인의 화신 등)도 함께",
        "♻️ 누적 값은 이미 쌓여 있는 전적·출석·이자 기록에서 그대로 읽습니다 — 예전에 이미 쌓아 둔 기록도 소급 반영되어 바로 받을 수 있습니다",
        "⏭️ 이미 조건을 넘겨 둔 단계는 수령하면 다음 단계도 바로 받을 수 있습니다(연달아 수령)",
        "🎁 「모두 받기」를 누르면 받은 보상을 한 줄로 요약해 띄웁니다 — 예: 🎉 업적 4건 수령! +550,000쩐 · 💎 25 · 칭호 1개. 쩐·보석·칭호·아바타·테두리와 챕터 올클리어 보상까지 섞여도 빠짐없이 합산합니다",
        "🔴 체인 단계를 넘기면 「업적」 칸과 누적 탭의 빨간 숫자 배지에 바로 잡힙니다 (업적 목록의 탭 표시도 함께)",
        "🧮 챕터 올클리어 판정은 그대로 1~4챕터의 단발 업적만 봅니다 — 누적 계열 때문에 올클리어가 막히지 않습니다"
      ]
    },
    {
      v: '2.20.2', latest: false,
      items: [
        "💰 통장 이자 기본 이율을 보스전 최고 클리어 단계에 연동했습니다 — 보스전을 안 깨면 2%, 1단계(2만) 3% · 2단계(5만) 4% · 3단계(15만) 5% · 4단계(40만) 7% · 5단계(70만) 8.5% · 6단계 올클리어(100만) 10%",
        "💳 신용 1·2등급 우대는 그대로 기본 이율 위에 더해집니다 — 1등급 +2%p · 2등급 +1%p (보스전을 안 깬 상태에서 1등급 4% · 2등급 3%, 6단계 올클리어면 1등급 12% · 2등급 11%)",
        "🚫 6등급(신용불량·연체)은 보스전 단계와 상관없이 통장 이자가 멈춥니다(0%)",
        "🏦 통장 창에 지금 적용 이율의 구성을 「기본 X% (보스전 N단계) + 신용 우대 +Y%p」로 적고, 다음 보스전 단계를 깨면 기본 이율이 몇 %로 오르는지 함께 안내합니다",
        "📖 신용 등급 안내(1·2·3·6등급)의 통장 이자 문구를 새 공식에 맞게 고쳤습니다"
      ]
    },
    {
      v: '2.20.1', latest: false,
      items: [
        '📱 휴대폰에서 「준비」를 누르기 힘들던 문제를 고쳤습니다 — 대기실 좌석 카드가 발판 위로 흘러넘쳐 준비 버튼을 덮고, 채팅·임티 단추까지 버튼에 겹쳐 있었습니다. 이제 좌석 목록은 자기 칸 안에서만 스크롤되고 버튼 줄은 항상 맨 아래에 고정됩니다',
        '🟢 「준비 / 준비 완료 / 시작」을 한 줄 전체를 쓰는 큰 버튼(높이 56px)으로 키우고, 「친구 초대 · 방 관리」는 그 위 줄에 넓게 두어 엄지로 한 번에 누릅니다 — 390×844·360×640·가로 844×390 모두에서 가려지지 않습니다',
        '🖐️ 게임 상단바(전적·족보표·초대·사운드·나가기)·방 목록 참가 버튼·모달 ✕·방 목록 입장 버튼의 터치 영역을 44px 이상으로 넓혔습니다',
        '👆 더블탭 확대와 탭 지연을 없앴습니다(touch-action: manipulation) — 버튼을 두 번 빠르게 눌러도 화면이 확대되지 않습니다',
        '↩️ 방에서 나갔거나 방장에게 내보내진 뒤에도 같은 방에 다시 들어올 수 있습니다 — 추방당한 방을 기억해 재입장을 막던 기능을 없앴습니다',
        '👻 브라우저를 닫거나 연결이 끊긴 참가자가 좌석에 유령으로 남아 자리만 차지하던 문제를 고쳤습니다 — 방장이 9초 유예 뒤 좌석에서 내리고, 다시 접속하면 그 자리를 그대로 넘겨받습니다',
        '🃏 게임 중에 끊긴 사람은 이번 판을 자동 다이·관전 처리해 판이 멈추지 않고, 판이 끝나면 명단에서 빠집니다',
        '🪙 쩐 상자 보상이 커졌습니다 — 일반 쩐 상자(💎25) 잭팟 25만 → 70만 쩐, 고급 쩐 상자(💎80) 잭팟 70만 → 150만 쩐. 확률 비율은 그대로 두고 모든 구간 금액만 비례해 올렸습니다 (일반 3,000~8,000 / 15,000~28,000 / 40,000~80,000 / 150,000~250,000 / 잭팟 70만 · 고급 10,000~20,000 / 30,000~65,000 / 90,000~170,000 / 300,000~500,000 / 잭팟 150만)'
      ]
    },
    {
      v: '2.20.0', latest: false,
      items: [
        '📺 온라인 대전에서도 베팅(체크·콜·삥·따당·하프·맥스·올인·다이)할 때마다 액션 배지·칩 날아가는 연출·효과음이 방장과 참가자 화면 양쪽에 똑같이 나옵니다',
        '🂠 온라인에서 카드가 배분되고 쇼다운에서 한 장씩 뒤집힐 때도 딜·뒤집기 효과음이 재생되고, 「패 공개」 배너·역대급 올인 연출·승패 효과음까지 방장 화면과 같아졌습니다',
        '🎁 관리자가 지급하거나 전체 뿌리기로 받은 아이템은 상점에서 「지급템 (되팔기 불가)」로 표시되고 되팔 수 없습니다 (저장 코드 SD1 에도 함께 기록)',
        '🔒 비밀 임티는 개별 구매를 없앴습니다 — 🤫 비밀 임티 전용 상자 뽑기 또는 관리자 지급으로만 획득하고, 어떤 경로로 얻었든 되팔기 불가입니다',
        '🎁 일반 구매 아이템·상자 한정 아이템의 되팔기 규칙은 그대로입니다 (일반 구매 아이템은 50% 되팔기 가능)'
      ]
    },
    {
      v: '2.19.2', latest: false,
      items: [
        '👥 순위표·친구창·친구 찾기에서 오프라인 전 접속자도 그대로 보이고, 「● 온라인」 / 「○ 오프라인 · 3분 전」처럼 마지막 접속 시간까지 함께 나옵니다 — 나간 사람이 순위에서 사라지지 않습니다',
        '🕒 앱을 그냥 닫고 나간 사람이 1분 동안 「온라인」으로 보이던 문제를 고쳤습니다 — 이제 접속 표시로만 판단합니다(나간 직후 「방금 전」)',
        '🏅 순위표에서도 같은 칩으로 보여 줍니다 — 접속 중이면 초록 ●, 오프라인이면 흐린 ○ + 마지막 접속',
        '📱 휴대폰 390px 화면에서도 칩이 줄바꿈·넘침 없이 깔끔하게 들어 갑니다'
      ]
    },
    {
      v: '2.19.1', latest: false,
      items: [
        '🃏 온라인 대전에서 카드를 받아도 내 패가 안 보이던 문제를 고쳤습니다 — Firebase 가 「덮인 카드(빈칸)」를 저장하지 않아 카드 장수가 2장→1장→0장으로 줄어들던 것이 원인이었고, 이제 장수를 따로 보내 그대로 되살립니다',
        '🂠 같은 이유로 상대 좌석의 카드 뒷면까지 사라져 상대 패가 몇 장인지 안 보이던 문제도 함께 고쳤습니다',
        '🤝 방에 참가할 때 방장의 옘 방 상태가 먼저 도착하면 「내보내졌다」고 잘못 판단해 방에서 튕겨 나가던 문제(참가 실패)를 고쳤습니다',
        '📨 내 패 쪽지가 늦거나 사라지면 참가자 화면이 방장에게 다시 청해 스스로 복구합니다 — 쪽지 하나가 유실돼도 패가 안 보이는 일이 없습니다',
        '🧪 라이브 서버에서 두 사람이 실제로 2장·3장 판을 끝까지(패 → 공개 선택 → 3번째 장 → 조합 선택 → 베팅 → 쇼다운 → 결과 → 재경기 → 다음 판) 돌리고 양쪽 화면의 패·좌석 카드가 같게 보이는지 확인했습니다'
      ]
    },
    {
      v: '2.19.0', latest: false,
      items: [
        '🚀 실시간 서버를 Firebase Realtime Database(싱가포르)로 옮겼습니다 — 지금까지 쓰던 공개 무료 브로커(emqx·hivemq·mosquitto)는 남의 트래픽과 섞이고 자주 끊겼는데, 이제 우리 전용 서버에서 돌아갑니다',
        '🧹 접속자를 닫으면 서버가 알아서 지웁니다(onDisconnect) — 브라우저를 그냥 닫거나 연결이 뚝 끊겨도 유령 접속자·유령 방이 남지 않습니다. 방장이 나간 방은 목록에서 바로 사라집니다',
        '📉 방 안에서 오가는 대화(베팅·카드·이모티콘·채팅)는 30초가 지나면 서버에서 자동으로 청소합니다 — 오래 켜 두어도 데이터가 쌓이지 않습니다',
        '🔁 끊기면 Firebase 가 스스로 다시 붙고, 돌아오면 방 상태·좌석·패를 그대로 다시 맞춥니다. 친구 요청·보석 선물·관리자 공지·순위 기록은 예전처럼 접속하지 않아도 보관됩니다',
        '🧪 라이브 서버에서 두 사람이 실제로 방을 만들고 한 판을 끝까지 진행해 확인했습니다(베팅·카드·이모티콘·카드 스킨 동기화·관리자 쩐 지급·친구·선물 포함)'
      ]
    },
    {
      v: '2.18.1', latest: false,
      items: [
        '🛠️ 관리자 쩐·보석 지급/차감/직접 설정이 게임 중에도 그대로 먹힙니다 — 원인은 관리자 명령이 「지갑」만 고치고 「지금 앉아 있는 자리(좌석 쩐)」는 그대로 두었던 것. 판이 끝나면 그 좌석 쩐으로 지갑을 덮어써서 다음 판에 조용히 되돌아갔습니다',
        '🎯 이제 지갑·좌석·방 명단(참가자 화면·방장 화면)을 함께 맞춰, 홈·게임 화면·순위표 어디서 봐도 같은 값입니다. 대기방에서 차감해도 게임을 시작할 때 그 값으로 앉습니다',
        '🔁 같은 명령이 두 번 적용되던 경우를 막았습니다 — 모바일 복귀·새로고침 때 서버에 남아 있던 예전 명령이 다시 배달되어도 한 번만 적용됩니다',
        '📉 멀티 렉·끊김 완화 — 접속 표시(presence)에서 최근 10경기를 빼고, 순위 기록(1KB)을 36초마다 통째로 다시 올리던 것을 없앴습니다(접속 여부는 presence 로 판단)',
        '📉 턴마다 보내는 상태 패킷을 다이어트했습니다 — 기본값 필드를 빼고(참가자 1명 822→359바이트), 90ms 안의 중복 상태는 한 번만, 남은 시간(timer)은 1초에 한 번만 보냅니다',
        '🚪 방 목록 하트비트 10초→15초 · 방 명단의 불필요한 필드 제거로 로비 트래픽도 줄였습니다'
      ]
    },
    {
      v: '2.18.0', latest: false,
      items: [
        '🔘 화면 구석 버전·패치 노트 버튼(v2.18.0 📋)을 크게 키웠습니다 — 40px 터치 영역에 글자·아이콘을 키워 휴대폰에서도 누르기 쉽습니다',
        '🃏 희귀·전설 카드 스킨(크롬 실버 메탈 · 프리즘 오로라 · 무지개 천상 스펙트럼 · 암흑 에너지 보이드)을 장착하고 「섯다!」 또는 승리하면 각 스킨 테마 전용 이펙트가 터집니다',
        '✨ 스킨별 이펙트 — 크롬 실버 메탈(은빛 금속 플래시·메탈 스파크) · 프리즘 오로라(오로라 빛 파동) · 무지개 천상 스펙트럼(무지개 천상 버스트) · 암흑 에너지 보이드(어둠의 충격파·보이드 오라)',
        '🏷️ 상점·꾸미기 카드 스킨 설명란에 「- 승리 이펙트 포함」 표기 (희귀 등급 이상 4종)',
        '💎 보석 가치 대폭 상향 — 🪙 쩐 상자 💎5 → 💎25 · 💰 고급 쩐 상자 💎15 → 💎80 · 모든 보석 상품 3~5배(예: 자개 청자 문양 80 → 320 · 크롬 실버 메탈 140 → 560 · 무지개 천상 스펙트럼 260 → 1,040)',
        '🃏 내 전적·계정 정보(프로필) 창에 지금 장착 중인 카드 스킨(이름·등급·작은 카드 미리보기)을 표시합니다 — 기본 스킨이면 「기본 클래식」'
      ]
    },
    {
      v: '2.17.1', latest: false,
      items: [
        '🔐 로그인 · 저장 코드 복원 오류 수정 — 새 기기/브라우저에서 같은 닉네임 계정을 잘못 만들었거나 비밀번호를 바꾼 뒤에도 저장 코드로 계정과 지갑이 그대로 복원됩니다',
        '💾 저장 코드를 붙여넣으면 지갑(쩐·통장·업적·카드 스킨 등)이 항상 코드 내용으로 복원되고, 계정 비밀번호 해시도 코드에 맞춰집니다',
        '🔄 서바이벌(MG1-) 저장 코드로도 섯다 계정을 이어 받을 수 있고, 계정 정보가 없는 예전 SD1 코드도 이 기기 계정으로 복원됩니다',
        '⚠️ 시크릿 모드 · 쿠키 차단 · 저장 공간 부족 등 브라우저에 저장이 안 되는 상황을 숨기지 않고 바로 안내합니다',
        '🧹 저장 코드의 줄바꿈 · 공백 · 스마트 대시 · 영문 소문자 접두사도 자동으로 정리해 읽습니다'
      ]
    },
    {
      v: '2.17.0', latest: false,
      items: [
        '🃏 카드 스킨 11종 신설 — 내 카드(앞·뒷면)에만 적용되고, 온라인 대전 상대 화면에도 내 자리 카드만 이 스킨으로 보입니다',
        '일반 4종 — 에메랄드 펠트 · 로열 네이비 · 버건디 벨벳 · 모던 슬레이트 (깔끔한 단색·그라데이션)',
        '고급 3종 — 전통 레트로 화투(한지 질감·붉은 뒷면·먹 테두리) · 자개 청자 문양 · 금박 로열 문양',
        '희귀 2종 — 크롬 실버 메탈(흐르는 금속 광택) · 프리즘 오로라(무지갯빛 홀로그램)',
        '전설 2종 — 무지개 천상 스펙트럼(흐르는 무지개+빛 스파클) · 암흑 에너지 보이드(맥동하는 다크 퍼플 보이드)',
        '🛒 상점 「🃏 카드 스킨」 탭 · 🎨 꾸미기 「🃏 카드 스킨」 장착 탭(앞·뒷면 미리보기 · NEW 배지) · 되팔기 50% · 저장 코드 연동'
      ]
    },
    {
      v: '2.16.2',
      items: [
        '⚖️ 🪙 쩐 상자 확률·금액 한 번 더 하향 — 일반 구간 비중을 크게 올리고 잭팟 금액도 낮췄습니다',
        '🪙 쩐 상자(💎5) — 일반 82% 1,000~3,000 · 고급 13% 5,000~10,000 · 희귀 4% 15,000~30,000 · 초희귀 0.9% 50,000~90,000 · 잭팟 0.1% 250,000 쩐 (기대값 약 4,400 쩐)',
        '💰 고급 쩐 상자(💎15) — 일반 80% 4,000~10,000 · 고급 14% 15,000~30,000 · 희귀 4.9% 40,000~80,000 · 초희귀 1.0% 120,000~250,000 · 잭팟 0.1% 700,000 쩐 (기대값 약 1.4만 쩐)',
        '📋 상자 카드의 「확률·구성 보기」 표와 실제 드랍 테이블 100% 일치'
      ]
    },
    {
      v: '2.16.1',
      items: [
        '⚖️ 🪙 쩐 상자 확률·기대값 대폭 하향 — 생태계 파괴 수준으로 혜자였던 보상량을 절제했습니다',
        '🪙 쩐 상자(💎5) — 일반 76% 3,000~8,000 · 고급 18% 10,000~25,000 · 희귀 5% 30,000~70,000 · 초희귀 0.85% 100,000~200,000 · 잭팟 0.15% 500,000 쩐 (기대값 약 1.2만 쩐)',
        '💰 고급 쩐 상자(💎15) — 일반 72% 10,000~25,000 · 고급 20% 30,000~70,000 · 희귀 6.5% 80,000~180,000 · 초희귀 1.3% 250,000~500,000 · 잭팟 0.2% 1,500,000 쩐 (기대값 약 3.9만 쩐)',
        '📋 상자 카드의 「확률·구성 보기」 표와 실제 드랍 테이블 100% 일치'
      ]
    },
    {
      v: '2.16.0',
      items: [
        '🌠 전설 최고 희귀 업적 「10배 역전의 신」 — 보스 자금이 내 자금의 10배 이상이던 순간을 넘어 보스 파산 승리! 💰1,500,000쩐 · 💎60 · 반짝이는 칭호 「✨ 10배 역전의 신」',
        '🎁 보스 클리어 보상 — 1~6단계 보스를 깰 때마다 업적과 별도로 쩐 + 💎 즉시 지급 (보스 선택 카드에 표기)',
        '⚔️ 숙련 업적 7종 신규 — 신용불량자 되기 · 신용 회복 · 블러핑의 달인 · 임티 심리전 · 벼랑 끝 부활 · 큰손 입금 · 보석 나눔 천사',
        '🏹 고수 업적 7종 신규 — 3연속 올인 승리 · 특수패 보스 사냥 · 하프·따당의 미학 · 올인 받아치기 · 비밀 수집가 · 일일 백만장자 · 무패 행진 10판',
        '🪙 쩐 상자 신설 — 💎 보석으로 사는 쩐 상자(💎5) · 고급 쩐 상자(💎15), 1회/5연차 · 최대 500만 쩐 잭팟!'
      ]
    },
    {
      v: '2.15.0',
      items: [
        '✨ 새 버전이 나오면 화면 위에 바로 알려 주는 배너가 뜹니다',
        '🔄 「업데이트」 버튼 한 번이면 캐시를 비우고 새 버전으로 바로 바뀝니다',
        '📋 구석 버전 표시를 누르면 이 패치 노트가 열립니다'
      ]
    },
    {
      v: '2.14.0',
      items: [
        '💰 통장에 하루 10% 이자 — 등급 우대는 12%, 복리로 정산되고 연체 시 정지',
        '📖 신용 등급 안내(1~6등급 이점·단점·실제 이자와 한도)와 📈 신용 올리는 방법 체크리스트',
        '🏷️ 성향 「무슨형」 19종 세분화 · 🏆 업적 14종(이자·대출·신용·출석·선물) 추가',
        '🚫 신용불량·연체 상태면 이벤트 이용이 잠깁니다'
      ]
    },
    {
      v: '2.13.0',
      items: [
        '💳 신용·대출 — 이자 50%, 24시간 기한, 10만 쩐 단위',
        '연체하면 신용이 떨어지고 상점이 잠기며 자동 추심이 들어옵니다',
        '🏷️ 닉네임 옆에 플레이 성향 「무슨형」 표시',
        '⏱️ 턴 제한시간 바를 베팅 버튼 원래 자리로 되돌림'
      ]
    },
    {
      v: '2.12.0',
      items: [
        '📬 친구 요청·수락이 오프라인에도 도착하는 메일박스',
        '💎 친구끼리 무료 보석 1개 선물 · 모든 친구에게 한 번에 보내기',
        '🟢 온라인 표시를 계정 단위로 정리(중복·죽은 세션 제거)',
        '🎉 이벤트 창 확대'
      ]
    },
    {
      v: '2.11.0',
      items: [
        '😀 이모티콘 말풍선이 좌석에 고정 · 연승은 순이익 1위만',
        '🔍 계정/비밀번호 찾기(복구 힌트·저장 코드)',
        '⏱️ 턴 제한시간 바 — 넓게, 줄어들고, 마지막에 색이 강조됩니다',
        '🏆 보스전은 보스 완전 파산으로만 클리어 · 최근 10경기 기록 공개'
      ]
    },
    {
      v: '2.10.0',
      items: [
        '🎉 이벤트(미션·미니게임) 신설',
        '🎁 관리자 꾸미기 지급·전체 뿌리기 · 🤫 비밀 상자 무료권',
        '😀 임티 발신자 배지 · 비밀 임티는 게임에서 더 크게',
        '💎/⚡ 글자 잘림 0 정리'
      ]
    },
    {
      v: '2.9.0',
      items: [
        '📅 7일 출석 · 🏷️ 이름표',
        '🎁 무료 상자(3시간/1일/5일) · ⭐ 임티 즐겨찾기 · NEW 배지',
        '종류별 전용 상자와 🤫 비밀 임티 상자',
        '땡 5연승 같은 연속 승리 업적'
      ]
    },
    {
      v: '2.8.0',
      items: [
        '🛒 상점과 🎨 꾸미기를 분리 — 산 것만 장착, 되팔기 50%',
        '🏅 전체 순위를 보유 자본(손+통장) 순 한 줄로',
        '🔥 N연승 불꽃 배지(온라인 동기화) · 🤫 비밀 사진 임티 9종 추가',
        '👥 관리자 계정 정지·닉네임 변경·재화 지급·기록 삭제'
      ]
    }
  ];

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

/* ---------- 📋 패치 노트 모달 ---------- */
.updmodal{
  position:fixed;inset:0;z-index:320;display:flex;align-items:center;justify-content:center;
  padding:16px;background:rgba(2,8,5,.74);
  backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);
}
.updmodal[hidden]{display:none}
.updsheet{
  width:min(430px,100%);max-height:82vh;max-height:82dvh;display:flex;flex-direction:column;
  border-radius:16px;overflow:hidden;
  background:linear-gradient(168deg,#0f2a1e,#07160f);
  border:1px solid rgba(242,214,139,.3);
  box-shadow:0 30px 70px rgba(0,0,0,.7);
  animation:updIn .2s cubic-bezier(.2,.85,.3,1);
}
@keyframes updIn{from{opacity:0;transform:translateY(10px) scale(.985)}to{opacity:1;transform:none}}
.updhead{
  display:flex;align-items:center;gap:8px;padding:13px 14px;
  border-bottom:1px solid rgba(255,255,255,.08);flex:0 0 auto;
}
.updhead h2{font-size:14.5px;font-weight:900;color:#ffeec2;letter-spacing:-.02em}
.updhead .updnow{
  font-size:9.5px;font-weight:900;letter-spacing:.04em;color:#9ff0c0;
  padding:2px 7px;border-radius:999px;background:rgba(70,210,140,.14);
  border:1px solid rgba(110,235,170,.36);font-variant-numeric:tabular-nums;
}
.updhead .updx{
  margin-left:auto;flex:0 0 auto;width:30px;height:30px;border-radius:9px;
  background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.1);
  font-size:12px;font-weight:900;color:#dfe9e2;
}
.updhead .updx:active{background:rgba(255,255,255,.14)}
.updbody{
  flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;
  -webkit-overflow-scrolling:touch;padding:12px 14px 16px;
}
.updlead{margin:0 0 11px;font-size:10.5px;font-weight:700;color:rgba(160,190,175,.75);letter-spacing:-.01em}
.updnote + .updnote{margin-top:13px;padding-top:13px;border-top:1px solid rgba(255,255,255,.06)}
.updnote-h{display:flex;align-items:center;gap:6px;margin-bottom:6px}
.updnote-h b{font-size:12.5px;font-weight:900;color:#f3d995;font-variant-numeric:tabular-nums;letter-spacing:.01em}
.updnote-h .updnew{
  font-size:8.5px;font-weight:900;letter-spacing:.06em;color:#20180a;
  padding:1px 6px;border-radius:999px;background:linear-gradient(180deg,#f6e1a6,#e2bd6c);
}
.updnote ul{display:block}
.updnote li{
  position:relative;padding-left:10px;font-size:11.5px;font-weight:600;line-height:1.6;
  color:#cfe0d6;word-break:keep-all;overflow-wrap:break-word;
}
.updnote li + li{margin-top:3px}
.updnote li::before{
  content:'';position:absolute;left:0;top:.62em;width:3px;height:3px;border-radius:999px;
  background:rgba(242,214,139,.6);
}
@media (max-width:430px){
  .updmodal{padding:12px}
  .updsheet{max-height:84dvh}
  .updbody{padding:11px 12px 14px}
  .updnote li{font-size:11px;line-height:1.58}
}

/* 구석 버전칩을 누를 수 있게 (원래는 pointer-events:none) — v2.18.0 터치 영역 확대 */
.verchip{pointer-events:auto;cursor:pointer;transition:color .15s ease,border-color .15s ease,background .15s ease,transform .1s ease}
.verchip:hover,.verchip:focus-visible{color:#ffe9b8;border-color:rgba(242,214,139,.4);background:rgba(20,40,28,.7)}
.verchip:active{transform:translateY(1px)}
.verchip .vc-ico{font-size:15px;opacity:.95;margin-left:1px;line-height:1}
`;

  function injectStyle() {
    if (document.getElementById('updStyle')) return;
    const st = document.createElement('style');
    st.id = 'updStyle';
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  /* ---------- 유틸 ---------- */
  const $ = (sel) => document.querySelector(sel);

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
  /* 화면 위쪽에 붙은 띠(공지·점검)가 있으면 배너를 그 아래로 내린다 */
  function topOffset() {
    let bottom = 0;
    document.querySelectorAll('.sysbar,.maintbar').forEach((el) => {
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
      /* 두 프레임 뒤에 클래스 — transition 이 먹게 */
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
    /* 계정·쩐·전적(localStorage)은 절대 건드리지 않는다 */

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

  /* ---------- 📋 패치 노트 ---------- */
  let notesModal = null;
  let notesBuilt = false;

  function buildNotes() {
    if (notesBuilt) return notesModal;
    notesBuilt = true;
    const wrap = document.createElement('div');
    wrap.className = 'updmodal';
    wrap.id = 'updNotes';
    wrap.hidden = true;
    const rows = NOTES.map((n) => {
      const li = n.items.map((t) => `<li>${t}</li>`).join('');
      return (
        '<section class="updnote">' +
        '<div class="updnote-h"><b>v' + n.v + '</b>' +
        (n.latest ? '<span class="updnew">최신</span>' : '') +
        '</div><ul>' + li + '</ul></section>'
      );
    }).join('');
    wrap.innerHTML =
      '<div class="updsheet" role="dialog" aria-modal="true" aria-labelledby="updNotesT">' +
      '<div class="updhead"><h2 id="updNotesT">📋 패치 노트</h2>' +
      '<span class="updnow">v' + APP_VERSION + '</span>' +
      '<button class="updx" type="button" aria-label="패치 노트 닫기">✕</button></div>' +
      '<div class="updbody"><p class="updlead">최근 업데이트에서 달라진 점만 모았습니다.</p>' + rows + '</div>' +
      '</div>';
    document.body.appendChild(wrap);
    notesModal = wrap;
    wrap.querySelector('.updx').addEventListener('click', closeNotes);
    wrap.addEventListener('click', (e) => { if (e.target === wrap) closeNotes(); });
    return wrap;
  }

  function openNotes() {
    buildNotes();
    notesModal.hidden = false;
    notesModal.querySelector('.updbody').scrollTop = 0;
    const x = notesModal.querySelector('.updx');
    if (x) { try { x.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
  }
  function closeNotes() {
    if (notesModal) notesModal.hidden = true;
  }

  function bindChip() {
    const chip = document.getElementById('verChip');
    if (!chip) return;
    if (!chip.querySelector('.vc-ico')) {
      chip.insertAdjacentHTML('beforeend', '<span class="vc-ico" aria-hidden="true">📋</span>');
    }
    chip.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (notesModal && !notesModal.hidden) closeNotes();
      else openNotes();
    });
  }

  /* ---------- 시작 ---------- */
  function boot() {
    injectStyle();

    /* 버전칩 표기를 실제 배포 버전으로 맞춘다 (index.html · meta 와 어긋나도 한 곳으로) */
    try {
      const chip = document.getElementById('verChip');
      if (chip) {
        chip.textContent = 'v' + APP_VERSION;
        chip.insertAdjacentHTML('beforeend', '<span class="vc-ico" aria-hidden="true">📋</span>');
        chip.setAttribute('aria-label', '섯다 버전 v' + APP_VERSION + ' · 패치 노트');
        chip.setAttribute('title', '📋 패치 노트');
      }
    } catch (e) { /* ignore */ }

    bindChip();
    buildBar();

    window.addEventListener('focus', check);
    window.addEventListener('online', check);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') check();
    });
    window.addEventListener('resize', placeBar);
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && notesModal && !notesModal.hidden) {
        e.stopPropagation();
        closeNotes();
      }
    }, true);

    setTimeout(check, FIRST_CHECK_MS);
    setInterval(() => {
      if (document.visibilityState === 'visible') check();
    }, POLL_MS);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  /* 테스트·디버그용 */
  window.SeotdaUpdate = {
    version: APP_VERSION,
    build: APP_BUILD,
    check,
    show: showBar,
    hide: hideBar,
    openNotes,
    closeNotes,
    get latest() { return latest; }
  };
})();
