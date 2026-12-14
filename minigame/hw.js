'use strict';
/* =========================================================
   히든 워드 (Hidden Word) — 규칙 엔진 + 유사도 엔진 + AI
   · 2라운드, 매 라운드 선부터 한 번씩 출제자 (3~8인)
   · 라운드 시작: 각자 30초 안에 2글자 이상 한글 명사로
     자신의 히든 워드를 직접 적는다 (미입력 시 후보 풀에서 자동)
   · 힌트 제시: 출제자는 유사도 95% 이상 힌트 1개가 나올 때까지,
     또는 95% 미만 힌트 5개를 낼 때까지 계속 힌트를 낸다 (최대 5개)
     · 힌트마다 유사도(%)가 공개된다
   · 정답 유추: 95% 힌트가 나오거나 5개가 차면 그제서야
     출제자 외 플레이어가 제한시간 안에 정답을 적어 동시 공개
     · 피스 1개로 정답을 한 개 더 적을 수 있다 (문제당 1회)
   · 판정
     · 맞춘 사람이 있으면 정답자 각 +1점 · 출제자는 다음 사람으로
     · 아무도 못 맞추면 출제자 +1점 · 같은 출제자가 다시
       '95% 이상 힌트 1개 또는 5개 힌트' 단계를 반복
     · 출제자가 한 차례에 3점(3연속 방어)을 얻으면 다음 사람으로
   ========================================================= */
(function (global) {
  const MIN_P = 3, MAX_P = 8;
  const ROUNDS = 2, STAGES = 3;
  const WORD_MS = 30000;
  const HINT_MS = 60000;
  const GUESS_MS = 30000;
  const REVEAL_MS = 3600;
  const HINT_MAX = 5;
  const AUTO_STOP = 95;
  const WRITER_CAP = 3;          /* 출제자가 한 차례에 3점을 얻으면 교대 */

  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  const HANGUL = /^[가-힣]{2,}$/;
  function normWord(w) { return String(w == null ? '' : w).replace(/\s+/g, '').trim(); }
  function validWord(w) {
    const v = normWord(w);
    if (!v) return { ok: false, reason: '단어를 입력해 주세요.' };
    if (v.length < 2) return { ok: false, reason: '2글자 이상의 단어만 입력할 수 있습니다.' };
    if (!HANGUL.test(v)) return { ok: false, reason: '완성형 한글 2글자 이상만 입력할 수 있습니다.' };
    return { ok: true, word: v };
  }

  /* =========================================================
     1. 유사도 엔진
     · 표본 14개 기준단어 × 표적단어는 그대로 재현한다
     · 표본 밖은 한국어 명사 어휘 그래프(범주 · 관계 · 자모)로 계산
     ========================================================= */
  const SAMPLE = {
    '대기': { '열': 95.5, '층': 91.5, '성급함': 42.5, '상태': 85.5, '순서': 95.5 },
    '우비': { '소설': 5, '우산': 96.5 },
    '사고': { '자동차': 91.5, '차': 96.8, '지능': 92.5, '인공지능': 68.5, '테슬라': 52.5, '뇌': 95.5 },
    '손님': { '주인': 96.5, '식당': 82.5, '소유주': 65.5, '주인님': 77.4, '준비': 69, '선물': 78.5, '점포': 82.5, '인사': 78, '고객': 99.8 },
    '이별': { '여행': 68.5, '아름다움': 48.5, '지구': 8.5, '눈물': 94.5, '상처': 92.5, '사망': 82.5, '영원': 62.5, '슬픔': 97.2 },
    '나침반': { '북': 96.5 },
    '수도': { '도시': 96.5, '공사': 91.5, '관리': 63.5, '서울': 99.1 },
    '서점': { '소설': 96.8, '수필': 80, '문학': 91.5, '독서': 92.5, '책': 97.5 },
    '나무': { '삼투압': 48.5, '딱딱함': 54, '바람': 78.5, '물': 78.5, '질책': 2.5, '도토리': 78.5, '버섯': 82, '소나무': 96.5 },
    '도로': { '자동차': 96.5, '버스': 96.5, '길': 99.5 },
    '질문': { '호기심': 84.5, '꾸중': 32.5, '오답': 63, '궁금증': 92.5, '물음표': 84.5, '물음': 99.8 },
    '도장': { '태권도': 97.5, '유도': 97.5 },
    '목욕탕': { '각질': 78.5, '청결': 85.5, '샤워': 97.2, '목욕': 99.5 },
    '대화': { '말': 91.5, '이야기': 99.5 },
  };

  /* 범주 그래프 — 앞이 상위 범주, 뒤로 갈수록 구체적 */
  const LEX = {
    /* 사람 · 관계 */
    '사람': ['human/person'], '손님': ['human/role/guest', 'place/shop/visit'], '고객': ['human/role/guest', 'place/shop/visit'],
    '주인': ['human/role/owner'], '소유주': ['human/role/owner'], '주인님': ['human/role/owner', 'speech/honorific'],
    '친구': ['human/relation/peer'], '가족': ['human/relation/family'], '부모': ['human/relation/family'],
    '아이': ['human/person/young'], '어른': ['human/person/adult'], '학생': ['human/role/study'], '선생': ['human/role/teach'],
    '의사': ['human/role/medical'], '이웃': ['human/relation/neighbor'], '인사': ['speech/greeting', 'human/manner'],
    '선물': ['object/gift', 'human/manner'], '준비': ['action/ready'],
    /* 자연 */
    '나무': ['nature/plant/tree'], '소나무': ['nature/plant/tree'], '버섯': ['nature/plant/fungus'],
    '도토리': ['nature/plant/fruit', 'nature/plant/tree'], '숲': ['nature/place/forest'], '꽃': ['nature/plant/flower'],
    '풀': ['nature/plant/grass'], '잎': ['nature/plant/part'], '뿌리': ['nature/plant/part'], '씨앗': ['nature/plant/part'],
    '물': ['nature/substance/liquid'], '불': ['nature/substance/fire'], '바람': ['nature/weather/wind'],
    '흙': ['nature/substance/soil'], '돌': ['nature/substance/stone'], '공기': ['nature/substance/gas'],
    '하늘': ['nature/place/sky'], '구름': ['nature/weather/cloud'], '비': ['nature/weather/rain'], '눈': ['nature/weather/snow', 'body/part/eye'],
    '지구': ['nature/place/planet'], '바다': ['nature/place/sea'], '강': ['nature/place/river'], '산': ['nature/place/mountain'],
    '태양': ['nature/place/star'], '달': ['nature/place/star'], '별': ['nature/place/star'],
    /* 시간 · 상태 */
    '시간': ['time/abstract'], '아침': ['time/day/morning'], '저녁': ['time/day/evening'], '밤': ['time/day/night'],
    '여름': ['time/season/summer'], '겨울': ['time/season/winter'], '계절': ['time/season'],
    '대기': ['time/abstract/wait', 'action/wait'], '순서': ['time/abstract/order', 'logic/order'],
    '상태': ['state/general'], '성급함': ['state/emotion/haste', 'human/trait'], '딱딱함': ['state/physical/hard'],
    '청결': ['state/physical/clean'], '아름다움': ['state/aesthetic'], '영원': ['time/abstract/eternity'],
    '삼투압': ['science/biology/pressure'], '질책': ['speech/blame'], '관리': ['action/control'],
    '공사': ['action/construct', 'place/city/build'], '열': ['state/physical/heat', 'action/open', 'time/abstract/line'],
    /* 감정 */
    '슬픔': ['emotion/sad'], '눈물': ['emotion/sad', 'body/fluid'], '상처': ['emotion/sad', 'body/hurt'],
    '이별': ['emotion/sad/parting', 'human/relation/break'], '그리움': ['emotion/longing'],
    '기쁨': ['emotion/joy'], '분노': ['emotion/anger'], '두려움': ['emotion/fear'], '사망': ['life/death'],
    '호기심': ['mind/curiosity'], '궁금증': ['mind/curiosity'], '꾸중': ['speech/blame'],
    /* 지식 · 언어 */
    '질문': ['speech/question'], '물음': ['speech/question'], '물음표': ['speech/question', 'object/symbol'],
    '오답': ['knowledge/answer/wrong'], '대화': ['speech/conversation'], '말': ['speech/language'],
    '이야기': ['speech/conversation/story'], '책': ['object/book'], '소설': ['object/book/fiction'],
    '수필': ['object/book/essay'], '문학': ['knowledge/literature'], '독서': ['action/read'],
    '서점': ['place/shop/book'], '단어': ['speech/language/word'], '글': ['speech/language/write'],
    '지능': ['mind/intelligence'], '인공지능': ['mind/intelligence', 'tech/computer'], '뇌': ['body/part/brain'],
    '기억': ['mind/memory'], '생각': ['mind/thinking'],
    /* 장소 · 상업 */
    '식당': ['place/shop/food'], '점포': ['place/shop'], '가게': ['place/shop'], '시장': ['place/shop/market'],
    '카페': ['place/shop/food/drink'], '학교': ['place/build/study'], '병원': ['place/build/medical'],
    '도시': ['place/city'], '수도': ['place/city/capital'], '서울': ['place/city/capital/korea'],
    '시청': ['place/build/admin'], '정부': ['group/admin'], '마을': ['place/city/village'],
    '집': ['place/build/home'], '방': ['place/build/home/room'], '문': ['place/build/part'], '창문': ['place/build/part'],
    '층': ['place/build/floor'], '계단': ['place/build/part'], '엘리베이터': ['place/build/machine'],
    /* 교통 */
    '도로': ['place/road'], '길': ['place/road'], '자동차': ['tech/vehicle/car'], '차': ['tech/vehicle/car'],
    '버스': ['tech/vehicle/bus'], '기차': ['tech/vehicle/train'], '자전거': ['tech/vehicle/bike'],
    '비행기': ['tech/vehicle/air'], '배': ['tech/vehicle/ship', 'body/part/stomach'], '신호등': ['place/road/signal'],
    '주차장': ['place/road/park'], '지하철': ['tech/vehicle/train/subway'],
    /* 사물 · 도구 */
    '우산': ['object/tool/rain'], '우비': ['object/cloth/rain'], '나침반': ['object/tool/direction'],
    '북': ['place/direction/north'], '남': ['place/direction/south'], '동': ['place/direction/east'], '서': ['place/direction/west'],
    '지도': ['object/tool/direction/map'], '시계': ['object/tool/time'], '가방': ['object/cloth/bag'],
    '칼': ['object/tool/cut'], '연필': ['object/tool/write'], '공책': ['object/book/note'], '휴대폰': ['tech/device/phone'],
    '컴퓨터': ['tech/device/computer'], '로봇': ['tech/device/robot'], '테슬라': ['tech/vehicle/car/brand'],
    '사고': ['event/accident', 'mind/thinking/mistake'], '사건': ['event/accident'],
    /* 신체 · 위생 */
    '목욕탕': ['place/build/bath'], '목욕': ['action/wash/bath'], '샤워': ['action/wash/shower'],
    '각질': ['body/part/skin'], '비누': ['object/tool/wash'], '수건': ['object/cloth/towel'],
    '손': ['body/part/hand'], '발': ['body/part/foot'], '머리': ['body/part/head'], '심장': ['body/part/heart'],
    /* 운동 */
    '태권도': ['sport/martial/taekwondo'], '유도': ['sport/martial/judo'], '도장': ['place/build/dojo', 'object/mark/stamp'],
    '체육관': ['place/build/gym'], '운동': ['action/sport'],
  };


  /* 추가 어휘 — 사용자가 직접 적는 단어를 넓게 덮는다 */
  const LEX2 = {
    /* 동물 */
    '개': ['animal/pet/dog'], '강아지': ['animal/pet/dog'], '고양이': ['animal/pet/cat'], '새': ['animal/bird'],
    '물고기': ['animal/water/fish'], '말': ['animal/farm/horse', 'speech/language'], '소': ['animal/farm/cow'],
    '돼지': ['animal/farm/pig'], '호랑이': ['animal/wild/tiger'], '사자': ['animal/wild/lion'],
    '곰': ['animal/wild/bear'], '여우': ['animal/wild/fox'], '토끼': ['animal/wild/rabbit'],
    '쥐': ['animal/wild/mouse'], '뱀': ['animal/wild/snake'], '개미': ['animal/insect/ant'],
    '벌': ['animal/insect/bee'], '나비': ['animal/insect/butterfly'], '거북이': ['animal/water/turtle'],
    '동물': ['animal'], '식물': ['nature/plant'],
    /* 음식 */
    '밥': ['food/grain/rice'], '빵': ['food/grain/bread'], '국': ['food/dish/soup'], '김치': ['food/dish/kimchi'],
    '사과': ['food/fruit/apple'], '바나나': ['food/fruit/banana'], '포도': ['food/fruit/grape'],
    '딸기': ['food/fruit/strawberry'], '수박': ['food/fruit/watermelon'], '귤': ['food/fruit/tangerine'],
    '감자': ['food/veg/potato'], '고구마': ['food/veg/sweetpotato'], '당근': ['food/veg/carrot'],
    '양파': ['food/veg/onion'], '커피': ['food/drink/coffee'], '차': ['food/drink/tea', 'tech/vehicle/car'],
    '우유': ['food/drink/milk'], '주스': ['food/drink/juice'], '케이크': ['food/sweet/cake'],
    '과자': ['food/sweet/snack'], '라면': ['food/dish/noodle'], '피자': ['food/dish/pizza'],
    '치킨': ['food/dish/chicken'], '초콜릿': ['food/sweet/choco'], '소금': ['food/spice/salt'],
    '설탕': ['food/spice/sugar'], '간장': ['food/spice/soy'], '음식': ['food'],
    /* 몸 */
    '코': ['body/part/nose'], '입': ['body/part/mouth'], '귀': ['body/part/ear'], '이': ['body/part/tooth'],
    '목': ['body/part/neck'], '어깨': ['body/part/shoulder'], '무릎': ['body/part/knee'],
    '팔': ['body/part/arm'], '다리': ['body/part/leg'], '피': ['body/fluid/blood'],
    '뼈': ['body/part/bone'], '피부': ['body/part/skin'], '근육': ['body/part/muscle'],
    /* 감정 */
    '웃음': ['emotion/joy'], '놀람': ['emotion/surprise'], '부끄러움': ['emotion/shy'],
    '사랑': ['emotion/love'], '미움': ['emotion/hate'], '외로움': ['emotion/lonely'],
    '행복': ['emotion/joy'], '스트레스': ['state/mind/stress'], '용기': ['mind/courage'],
    /* 날씨 */
    '안개': ['nature/weather/fog'], '천둥': ['nature/weather/thunder'], '번개': ['nature/weather/lightning'],
    '무지개': ['nature/weather/rainbow'], '폭풍': ['nature/weather/storm'], '가뭄': ['nature/weather/dry'],
    '홍수': ['nature/weather/flood'], '날씨': ['nature/weather'],
    /* 학교 */
    '교실': ['place/build/school/room'], '시험': ['action/study/test'], '숙제': ['action/study/homework'],
    '공부': ['action/study'], '칠판': ['object/school/board'], '교과서': ['object/book/textbook'],
    '방학': ['time/school/vacation'], '성적': ['knowledge/study/grade'],
    /* 음악 */
    '노래': ['culture/music/song'], '음악': ['culture/music'], '피아노': ['object/instrument/piano'],
    '기타': ['object/instrument/guitar', 'etc/other'], '드럼': ['object/instrument/drum'],
    '악기': ['object/instrument'], '가수': ['human/role/singer'], '춤': ['culture/dance'],
    '공연': ['culture/show'], '콘서트': ['culture/show/concert'],
    /* 운동 */
    '축구': ['sport/ball/soccer'], '야구': ['sport/ball/baseball'], '농구': ['sport/ball/basketball'],
    '수영': ['sport/water/swim'], '달리기': ['sport/run'], '등산': ['sport/outdoor/hike'],
    '테니스': ['sport/ball/tennis'], '배구': ['sport/ball/volleyball'], '골프': ['sport/ball/golf'],
    /* 기술 */
    '인터넷': ['tech/network'], '이메일': ['tech/network/mail'], '게임': ['culture/game'],
    '화면': ['tech/device/part'], '키보드': ['tech/device/part'], '마우스': ['tech/device/part'],
    '배터리': ['tech/device/part/power'], '전기': ['tech/energy/electric'], '프로그램': ['tech/software'],
    /* 장소 */
    '공원': ['place/outdoor/park'], '도서관': ['place/build/study/library'], '미술관': ['place/build/culture/art'],
    '박물관': ['place/build/culture/museum'], '영화관': ['place/build/culture/cinema'],
    '놀이터': ['place/outdoor/play'], '공항': ['place/build/transport/airport'], '역': ['place/build/transport/station'],
    '항구': ['place/outdoor/transport/port'], '다리': ['place/build/bridge', 'body/part/leg'],
    '빌딩': ['place/build/tall'], '아파트': ['place/build/home/apartment'], '교회': ['place/build/religion'],
    '절': ['place/build/religion/temple'], '방': ['place/build/home/room'],
    /* 사물 */
    '의자': ['object/furniture/chair'], '책상': ['object/furniture/desk'], '침대': ['object/furniture/bed'],
    '냉장고': ['object/home/appliance/fridge'], '텔레비전': ['object/home/appliance/tv'],
    '컵': ['object/kitchen/cup'], '접시': ['object/kitchen/plate'], '숟가락': ['object/kitchen/spoon'],
    '젓가락': ['object/kitchen/chopstick'], '열쇠': ['object/tool/key'], '우표': ['object/paper/stamp'],
    '편지': ['object/paper/letter'], '신문': ['object/paper/news'], '잡지': ['object/paper/magazine'],
    '사진': ['object/image/photo'], '거울': ['object/home/mirror'], '베개': ['object/furniture/pillow'],
    '이불': ['object/furniture/blanket'],
    /* 자연 */
    '모래': ['nature/substance/sand'], '섬': ['nature/place/island'], '호수': ['nature/place/lake'],
    '폭포': ['nature/place/waterfall'], '동굴': ['nature/place/cave'],
    /* 시간 */
    '어제': ['time/day/past'], '오늘': ['time/day/now'], '내일': ['time/day/future'],
    '점심': ['time/day/noon'], '새벽': ['time/day/dawn'], '주말': ['time/week/end'],
    '휴일': ['time/week/holiday'], '생일': ['time/event/birthday'], '봄': ['time/season/spring'],
    '가을': ['time/season/autumn'],
    /* 추상 */
    '꿈': ['mind/dream'], '희망': ['mind/hope'], '약속': ['speech/promise'], '비밀': ['knowledge/secret'],
    '거짓말': ['speech/lie'], '진실': ['knowledge/truth'], '자유': ['state/free'], '평화': ['state/peace'],
    '규칙': ['logic/rule'], '질서': ['logic/order'], '습관': ['human/habit'], '취미': ['culture/hobby'],
    '여행': ['action/travel'], '우정': ['human/relation/friend'], '인내': ['mind/patience'],
    /* 돈 · 일 */
    '돈': ['money/currency'], '월급': ['money/income'], '은행': ['place/build/money/bank'],
    '회사': ['place/build/work/company'], '회의': ['work/meeting'], '보고서': ['work/document'],
    '계약': ['work/contract'], '사장': ['human/role/boss'], '직원': ['human/role/worker'],
    '가격': ['money/price'], '영수증': ['money/receipt'], '시장': ['place/shop/market'],
    /* 상위어 · 범주어 — 힌트로 자주 쓰인다 */
    '과일': ['food/fruit'], '채소': ['food/veg'], '음식': ['food'], '요리': ['food/dish'],
    '동물': ['animal'], '곤충': ['animal/insect'], '새': ['animal/bird'], '식물': ['nature/plant'],
    '탈것': ['tech/vehicle'], '교통': ['tech/vehicle', 'place/road'], '가구': ['object/furniture'],
    '전자제품': ['tech/device'], '악기': ['object/instrument'], '계절': ['time/season'],
    '색깔': ['state/color'], '빨강': ['state/color/red'], '파랑': ['state/color/blue'],
    '노랑': ['state/color/yellow'], '초록': ['state/color/green'], '검정': ['state/color/black'],
    '하양': ['state/color/white'], '냄새': ['sense/smell'], '소리': ['sense/sound'],
    '맛': ['sense/taste'], '감정': ['emotion'], '생각': ['mind/thinking'],
    '직업': ['human/role'], '운동': ['sport'], '놀이': ['culture/play'],
    '문학': ['knowledge/literature'], '예술': ['culture/art'], '과학': ['knowledge/science'],
    '기계': ['tech/machine'], '도구': ['object/tool'], '옷': ['object/cloth'],
    '신발': ['object/cloth/shoes'], '모자': ['object/cloth/hat'], '장소': ['place'],
    '건물': ['place/build'], '나라': ['place/country'], '도시': ['place/city'],
    /* 교통 */
    '택시': ['tech/vehicle/car/taxi'], '오토바이': ['tech/vehicle/motorcycle'],
  };
  Object.keys(LEX2).forEach((w) => { if (!LEX[w]) LEX[w] = LEX2[w]; });

  /* 관계 그래프 — 동의어 · 유의어 · 연상 (0~1) */
  const REL = [
    ['고객', '손님', 0.998], ['주인', '손님', 0.93], ['소유주', '주인', 0.72], ['주인님', '주인', 0.82],
    ['점포', '식당', 0.72], ['점포', '가게', 0.95], ['가게', '식당', 0.85], ['시장', '가게', 0.7],
    ['우산', '우비', 0.965], ['비', '우산', 0.86], ['비', '우비', 0.82],
    ['자동차', '차', 0.99], ['자동차', '버스', 0.9], ['버스', '기차', 0.88], ['도로', '길', 0.995],
    ['도로', '자동차', 0.9], ['도로', '버스', 0.88], ['신호등', '도로', 0.82], ['주차장', '자동차', 0.8],
    ['인공지능', '지능', 0.9], ['지능', '뇌', 0.9], ['인공지능', '로봇', 0.86], ['인공지능', '컴퓨터', 0.85],
    ['테슬라', '자동차', 0.8], ['사고', '자동차', 0.84], ['사고', '사건', 0.9],
    ['슬픔', '눈물', 0.97], ['이별', '슬픔', 0.965], ['이별', '눈물', 0.93], ['이별', '상처', 0.9],
    ['이별', '사망', 0.8], ['이별', '그리움', 0.9], ['이별', '영원', 0.6], ['이별', '여행', 0.66],
    ['나침반', '북', 0.96], ['나침반', '지도', 0.85], ['나침반', '방향', 0.9],
    ['수도', '서울', 0.99], ['수도', '도시', 0.95], ['도시', '서울', 0.9], ['공사', '도시', 0.82],
    ['공사', '수도', 0.82], ['관리', '공사', 0.68],
    ['서점', '책', 0.97], ['서점', '소설', 0.93], ['서점', '독서', 0.9], ['서점', '문학', 0.88],
    ['서점', '수필', 0.78], ['책', '소설', 0.93], ['책', '독서', 0.9], ['문학', '소설', 0.93],
    ['문학', '수필', 0.88], ['독서', '책', 0.9],
    ['나무', '소나무', 0.97], ['나무', '숲', 0.9], ['나무', '도토리', 0.82], ['나무', '버섯', 0.78],
    ['나무', '바람', 0.7], ['나무', '물', 0.72], ['나무', '잎', 0.85], ['나무', '뿌리', 0.82],
    ['질문', '물음', 0.998], ['질문', '궁금증', 0.9], ['질문', '호기심', 0.82], ['질문', '물음표', 0.82],
    ['질문', '오답', 0.6], ['질문', '꾸중', 0.34],
    ['도장', '태권도', 0.96], ['도장', '유도', 0.94], ['태권도', '유도', 0.9],
    ['목욕탕', '목욕', 0.98], ['목욕탕', '샤워', 0.94], ['목욕탕', '비누', 0.8], ['목욕탕', '수건', 0.75],
    ['목욕탕', '각질', 0.76], ['목욕탕', '청결', 0.84], ['샤워', '목욕', 0.93],
    ['대화', '이야기', 0.995], ['대화', '말', 0.9], ['말', '이야기', 0.9],
    ['대기', '순서', 0.95], ['대기', '열', 0.9], ['대기', '상태', 0.84], ['대기', '층', 0.88],
    ['순서', '열', 0.85], ['상태', '성급함', 0.5],
  ];
  const REL2 = [
    ['질문', '대답', 0.92], ['질문', '답', 0.9], ['대답', '답', 0.97],
    ['강아지', '개', 0.98], ['고양이', '개', 0.9], ['사과', '바나나', 0.9], ['사과', '포도', 0.9],
    ['바나나', '포도', 0.9], ['딸기', '포도', 0.9], ['수박', '딸기', 0.85], ['귤', '사과', 0.85],
    ['서울', '부산', 0.9], ['부산', '도시', 0.9], ['부산', '수도', 0.6],
    ['눈물', '웃음', 0.55], ['슬픔', '기쁨', 0.5], ['행복', '기쁨', 0.95], ['웃음', '기쁨', 0.9],
    ['사랑', '미움', 0.55], ['사랑', '그리움', 0.85], ['사랑', '우정', 0.85],
    ['노래', '음악', 0.95], ['피아노', '악기', 0.95], ['기타', '악기', 0.9], ['드럼', '악기', 0.9],
    ['축구', '야구', 0.9], ['축구', '농구', 0.9], ['수영', '운동', 0.9], ['등산', '여행', 0.82],
    ['인터넷', '컴퓨터', 0.9], ['인터넷', '이메일', 0.88], ['키보드', '컴퓨터', 0.88],
    ['의자', '책상', 0.9], ['침대', '베개', 0.92], ['이불', '침대', 0.9], ['컵', '접시', 0.9],
    ['숟가락', '젓가락', 0.93], ['편지', '우표', 0.9], ['신문', '잡지', 0.9], ['사진', '거울', 0.6],
    ['공원', '놀이터', 0.85], ['도서관', '서점', 0.88], ['도서관', '책', 0.88], ['영화관', '공연', 0.8],
    ['박물관', '미술관', 0.93], ['공항', '비행기', 0.92], ['역', '기차', 0.92], ['항구', '배', 0.9],
    ['택시', '자동차', 0.92], ['오토바이', '자전거', 0.88], ['지하철', '버스', 0.9],
    ['어제', '오늘', 0.92], ['오늘', '내일', 0.92], ['아침', '점심', 0.9], ['점심', '저녁', 0.9],
    ['봄', '여름', 0.9], ['가을', '겨울', 0.9], ['생일', '선물', 0.85], ['주말', '휴일', 0.93],
    ['꿈', '희망', 0.85], ['꿈', '잠', 0.8], ['약속', '규칙', 0.7], ['비밀', '거짓말', 0.8],
    ['돈', '은행', 0.88], ['돈', '월급', 0.9], ['회사', '직장', 0.95], ['회사', '회의', 0.85],
    ['사장', '직원', 0.88], ['가격', '돈', 0.85], ['시장', '가격', 0.7],
    ['밥', '국', 0.9], ['김치', '밥', 0.85], ['라면', '국', 0.85], ['빵', '케이크', 0.82],
    ['커피', '차', 0.9], ['우유', '커피', 0.82], ['소금', '설탕', 0.9],
    ['개', '고양이', 0.9], ['호랑이', '사자', 0.92], ['토끼', '쥐', 0.85], ['나비', '벌', 0.88],
    ['교실', '학교', 0.92], ['시험', '공부', 0.9], ['숙제', '공부', 0.92], ['성적', '시험', 0.9],
    ['날씨', '비', 0.85], ['무지개', '비', 0.82], ['천둥', '번개', 0.95], ['안개', '구름', 0.85],
    ['모래', '바다', 0.88], ['섬', '바다', 0.9], ['호수', '강', 0.85], ['동굴', '산', 0.82],
    ['웃음', '행복', 0.9], ['외로움', '슬픔', 0.9], ['놀람', '두려움', 0.7], ['용기', '인내', 0.8],
    ['과일', '사과', 0.9], ['과일', '바나나', 0.9], ['과일', '포도', 0.9], ['과일', '딸기', 0.9],
    ['과일', '수박', 0.88], ['과일', '귤', 0.88], ['채소', '당근', 0.9], ['채소', '양파', 0.9],
    ['채소', '감자', 0.88], ['채소', '고구마', 0.85], ['과일', '채소', 0.6],
    ['동물', '개', 0.9], ['동물', '고양이', 0.9], ['동물', '호랑이', 0.88], ['동물', '새', 0.85],
    ['동물', '곤충', 0.82], ['곤충', '벌', 0.9], ['곤충', '개미', 0.9], ['곤충', '나비', 0.9],
    ['탈것', '자동차', 0.92], ['탈것', '버스', 0.9], ['탈것', '기차', 0.9], ['탈것', '비행기', 0.9],
    ['탈것', '자전거', 0.88], ['탈것', '배', 0.85], ['탈것', '택시', 0.88],
    ['가구', '의자', 0.92], ['가구', '책상', 0.92], ['가구', '침대', 0.9],
    ['악기', '피아노', 0.92], ['악기', '기타', 0.9], ['악기', '드럼', 0.88],
    ['계절', '봄', 0.93], ['계절', '여름', 0.93], ['계절', '가을', 0.93], ['계절', '겨울', 0.93],
    ['색깔', '빨강', 0.95], ['색깔', '파랑', 0.95], ['색깔', '노랑', 0.95], ['색깔', '초록', 0.95],
    ['빨강', '사과', 0.45], ['빨강', '딸기', 0.5], ['노랑', '바나나', 0.5],
    ['감정', '슬픔', 0.9], ['감정', '기쁨', 0.9], ['감정', '분노', 0.9], ['감정', '사랑', 0.85],
    ['직업', '의사', 0.9], ['직업', '선생', 0.9], ['직업', '가수', 0.88],
    ['운동', '축구', 0.9], ['운동', '수영', 0.9], ['운동', '등산', 0.85],
    ['옷', '우비', 0.8], ['옷', '모자', 0.85], ['신발', '옷', 0.7],
    ['기계', '자동차', 0.8], ['기계', '로봇', 0.85], ['기계', '시계', 0.75],
    ['도구', '칼', 0.85], ['도구', '연필', 0.85], ['도구', '나침반', 0.85],

  ];
  REL2.forEach((r) => REL.push(r));
  const RELS = {};
  REL.forEach(([a, b, w]) => {
    (RELS[a] = RELS[a] || {})[b] = w;
    (RELS[b] = RELS[b] || {})[a] = w;
  });

  /* 자모 분해 · 어휘 유사 */
  const CHO = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
  const JUNG = ['ㅏ', 'ㅐ', 'ㅑ', 'ㅒ', 'ㅓ', 'ㅔ', 'ㅕ', 'ㅖ', 'ㅗ', 'ㅗㅏ', 'ㅗㅐ', 'ㅗㅣ', 'ㅛ', 'ㅜ', 'ㅜㅓ', 'ㅜㅔ', 'ㅜㅣ', 'ㅠ', 'ㅡ', 'ㅡㅣ', 'ㅣ'];
  const JONG = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
  function jamo(word) {
    const out = [];
    for (const ch of String(word)) {
      const code = ch.charCodeAt(0);
      if (code < 0xac00 || code > 0xd7a3) { out.push(ch); continue; }
      const i = code - 0xac00;
      const cho = Math.floor(i / 588), jung = Math.floor((i % 588) / 28), jong = i % 28;
      out.push(CHO[cho], JUNG[jung]);
      if (jong) out.push(JONG[jong]);
    }
    return out;
  }
  function lcs(a, b) {
    const n = a.length, m = b.length;
    if (!n || !m) return 0;
    let prev = new Array(m + 1).fill(0), cur = new Array(m + 1).fill(0);
    for (let i = 1; i <= n; i++) {
      for (let j = 1; j <= m; j++) {
        cur[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]);
      }
      const t = prev; prev = cur; cur = t;
      cur.fill(0);
    }
    return prev[m];
  }
  function lexicalScore(a, b) {
    if (a === b) return 1;
    if (a.indexOf(b) >= 0 || b.indexOf(a) >= 0) return 0.88 * (Math.min(a.length, b.length) / Math.max(a.length, b.length)) + 0.06;
    const ja = jamo(a), jb = jamo(b);
    const common = lcs(ja, jb);
    const ratio = (common * 2) / (ja.length + jb.length);
    let prefix = 0;
    while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++;
    return Math.max(0, ratio * 0.82 + prefix * 0.04);
  }
  function conceptScore(a, b) {
    const A = LEX[a], B = LEX[b];
    if (!A || !B) return 0;
    let best = 0;
    for (const t1 of A) {
      for (const t2 of B) {
        if (t1 === t2) { best = Math.max(best, 1); continue; }
        /* 상위어 관계 — 한쪽이 다른 쪽의 범주이면 강한 연상 */
        if (t1.indexOf(t2 + '/') === 0 || t2.indexOf(t1 + '/') === 0) { best = Math.max(best, 0.66); continue; }
        const p1 = t1.split('/'), p2 = t2.split('/');
        let common = 0;
        for (let i = 0; i < Math.min(p1.length, p2.length); i++) { if (p1[i] === p2[i]) common++; else break; }
        if (!common) continue;
        const depth = Math.max(p1.length, p2.length);
        best = Math.max(best, common === 1 ? 0.2 : 0.42 + (common / depth) * 0.45);
      }
    }
    return best;
  }

  /** 0~100 유사도 — 로컬 엔진 */
  function similarity(a, b) {
    const x = normWord(a), y = normWord(b);
    if (!x || !y) return 0;
    if (x === y) return 100;
    if (SAMPLE[x] && SAMPLE[x][y] != null) return SAMPLE[x][y];
    if (SAMPLE[y] && SAMPLE[y][x] != null) return SAMPLE[y][x];
    const rel0 = (RELS[x] && RELS[x][y] != null) ? RELS[x][y] : null;
    const con = conceptScore(x, y);
    const lex = lexicalScore(x, y);
    const rel = rel0 != null ? Math.max(rel0, con) : con;
    let p;
    if (rel >= 0.93) p = 92 + (rel - 0.93) * 110;          /* 동의어 · 강한 유의어 */
    else if (rel >= 0.78) p = 84 + (rel - 0.78) * 55;       /* 같은 갈래 · 강연상 */
    else if (rel >= 0.5) p = 65 + (rel - 0.5) * 73;         /* 범주 · 연상 */
    else if (rel >= 0.25) p = 45 + (rel - 0.25) * 80;       /* 간접 */
    else p = 8 + rel * 90;                                   /* 무관 */
    p += lex * 14;
    if (rel < 0.2 && lex < 0.5) p = Math.min(p, 15 + lex * 20);
    if (rel < 0.45 && p > 70) p = 70;
    return Math.max(1, Math.min(99.8, Math.round(p * 10) / 10));
  }

  /* =========================================================
     2. 단어 풀 — AI · 자동 지정
     ========================================================= */
  const POOL = [
    '손님', '고객', '주인', '친구', '가족', '아이', '어른', '학생', '선생', '의사', '이웃', '인사', '선물', '준비',
    '나무', '소나무', '버섯', '도토리', '숲', '꽃', '풀', '잎', '뿌리', '씨앗', '물', '불', '바람', '흙', '돌', '공기',
    '하늘', '구름', '비', '지구', '바다', '강', '산', '태양', '달', '별',
    '시간', '아침', '저녁', '밤', '여름', '겨울', '계절', '대기', '순서', '상태', '성급함', '딱딱함', '청결',
    '아름다움', '영원', '관리', '공사', '열', '슬픔', '눈물', '상처', '이별', '그리움', '기쁨', '분노', '두려움',
    '호기심', '궁금증', '질문', '물음', '물음표', '오답', '대화', '말', '이야기', '책', '소설', '수필', '문학',
    '독서', '서점', '단어', '글', '지능', '인공지능', '기억', '생각', '식당', '점포', '가게', '시장', '카페',
    '학교', '병원', '도시', '수도', '시청', '정부', '마을', '집', '방', '문', '창문', '계단', '도로', '길',
    '자동차', '버스', '기차', '자전거', '비행기', '신호등', '주차장', '지하철', '우산', '우비', '나침반',
    '지도', '시계', '가방', '칼', '연필', '공책', '휴대폰', '컴퓨터', '로봇', '테슬라', '사고', '사건',
    '목욕탕', '목욕', '샤워', '각질', '비누', '수건', '손', '발', '머리', '심장', '태권도', '유도', '도장',
    '체육관', '운동', '서울', '사망', '여행',
  ];

  /* 2글자 이상 완성형 한글만 — 1글자 단어는 히든 워드도 힌트도 될 수 없다 */
  const POOL_OK = POOL.filter((w) => /^[가-힣]{2,}$/.test(w));
  function isUsable(w) { return /^[가-힣]{2,}$/.test(String(w || '')); }
  function autoWord(rng) {
    const r = rng || Math.random;
    return POOL_OK[Math.floor(r() * POOL_OK.length)];
  }
  function usableNeighbors(word) {
    return neighbors(word).filter((x) => isUsable(x.word) && x.word !== word);
  }

  /* =========================================================
     3. 게임 엔진
     ========================================================= */
  function createGame(seats, opts) {
    const o = opts || {};
    const list = (Array.isArray(seats) ? seats : []).slice(0, MAX_P);
    const names = {}, points = {};
    list.forEach((s) => { names[s.seat] = s.nick || s.seat; points[s.seat] = 0; });
    const g = {
      phase: 'word',                 /* word | hint | guess | reveal | over */
      round: 0,
      totalRounds: o.rounds || ROUNDS,
      order: list.map((s) => s.seat),
      names, points,
      words: {},                     /* 좌석별 히든 워드 */
      used: {},                      /* 좌석별 사용한 단어 */
      submitted: {},                 /* 단어 입력 완료 */
      lead: 0,
      turnIdx: 0,
      turn: null,
      wordUntil: 0,
      hintUntil: 0,
      guessUntil: 0,
      nextAt: 0,
      piece: {},
      extraUsed: {},
      log: [],
      over: null,
      startedAt: Date.now(),
    };
    startRound(g, true);
    return g;
  }

  function startRound(g, first) {
    if (!g || g.over) return false;
    if (!first && g.round >= g.totalRounds) return finish(g);
    g.round += 1;
    g.phase = 'word';
    g.words = {};
    g.submitted = {};
    g.turn = null;
    g.turnIdx = 0;
    if (!first) g.lead = (g.lead + 1) % g.order.length;
    g.wordUntil = Date.now() + WORD_MS;
    g.hintUntil = 0;
    g.guessUntil = 0;
    g.nextAt = 0;
    return true;
  }

  function wordSeatOk(g, seat) {
    return !!g && g.phase === 'word' && g.order.indexOf(seat) >= 0 && !g.submitted[seat];
  }

  function setWord(g, seat, word) {
    if (!wordSeatOk(g, seat)) return { err: '지금은 단어를 정하는 시간이 아닙니다.' };
    const v = validWord(word);
    if (!v.ok) return { err: v.reason };
    if ((g.used[seat] || []).indexOf(v.word) >= 0) return { err: '이미 사용한 단어입니다. 다른 단어를 적어 주세요.' };
    g.words[seat] = v.word;
    g.submitted[seat] = true;
    g.used[seat] = (g.used[seat] || []).concat([v.word]);
    if (g.order.every((s) => g.submitted[s])) beginTurns(g);
    return { ok: true, word: v.word };
  }

  function autoAssignWords(g) {
    g.order.forEach((s) => {
      if (g.words[s]) return;
      let w = autoWord(), guard = 0;
      while (((g.used[s] || []).indexOf(w) >= 0) && guard++ < 40) w = autoWord();
      g.words[s] = w;
      g.used[s] = (g.used[s] || []).concat([w]);
      g.submitted[s] = true;
    });
  }

  function beginTurns(g) {
    g.turnIdx = 0;
    startTurn(g);
  }

  function currentSeat(g) {
    return g.order[(g.lead + g.turnIdx) % g.order.length];
  }

  function startTurn(g) {
    const seat = currentSeat(g);
    g.turn = {
      seat, word: g.words[seat], stage: 1, stint: 0, rotate: false,
      hints: [], guesses: {}, gained: {}, extraUsed: {},
      resolved: false, guessSeats: g.order.filter((s) => s !== seat),
    };
    g.phase = 'hint';
    g.hintUntil = Date.now() + HINT_MS;
    g.nextAt = 0;
    g.log.push({ round: g.round, type: 'turn', seat });
    return g.turn;
  }

  function hint(g, seat, word, simOverride) {
    if (!g || g.phase !== 'hint' || !g.turn || g.turn.seat !== seat) return { err: '지금은 힌트를 낼 차례가 아닙니다.' };
    const v = validWord(word);
    if (!v.ok) return { err: v.reason };
    if (v.word === g.turn.word) return { err: '히든 워드와 같은 단어는 힌트가 될 수 없습니다.' };
    if (g.turn.hints.some((h) => h.word === v.word)) return { err: '이미 낸 힌트입니다.' };
    const stageHints = g.turn.hints.filter((h) => h.stage === g.turn.stage).length;
    if (stageHints >= HINT_MAX) return { err: '이번 차례에서는 힌트 5개까지 낼 수 있습니다.' };
    const sim = Number.isFinite(simOverride) && simOverride != null
      ? Math.max(1, Math.min(99.8, Math.round(Number(simOverride) * 10) / 10))
      : similarity(v.word, g.turn.word);
    g.turn.hints.push({ word: v.word, sim, stage: g.turn.stage, at: Date.now() });
    g.log.push({ round: g.round, type: 'hint', seat, word: v.word, sim });
    /* 95% 이상 힌트가 나왔거나, 95% 미만 힌트 5개가 차면 그제서야 정답 유추 */
    let ended = false;
    if (sim >= AUTO_STOP) ended = true;
    else if (stageHints + 1 >= HINT_MAX) ended = true;
    if (ended) endHintStage(g);
    return { ok: true, sim, ended, open: ended, count: stageHints + 1, hot: sim >= AUTO_STOP };
  }

  function endHintStage(g) {
    if (!g || !g.turn || g.phase !== 'hint') return false;
    g.phase = 'guess';
    g.guessUntil = Date.now() + GUESS_MS;
    g.turn.guesses = {};
    g.turn.extraUsed = {};
    g.nextAt = 0;
    return true;
  }

  function canGuess(g, seat) {
    return !!g && g.phase === 'guess' && g.turn && seat !== g.turn.seat && g.order.indexOf(seat) >= 0 && !g.turn.guesses[seat];
  }

  function guess(g, seat, word, extra) {
    if (!canGuess(g, seat)) return { err: '지금은 정답을 적을 수 없습니다.' };
    const v = validWord(word);
    if (!v.ok) return { err: v.reason };
    if (extra && g.turn.extraUsed[seat]) return { err: '이번 문제에서 추가 입력은 이미 사용했습니다.' };
    const cur = g.turn.guesses[seat] || { words: [], extra: false };
    if (extra) {
      g.piece[seat] = (g.piece[seat] | 0) + 1;
      cur.extra = true;
      cur.extraWord = v.word;
      cur.extraSim = similarity(v.word, g.turn.word);
      g.turn.extraUsed[seat] = true;
      if (cur.extraSim === 100 || cur.words.some((w) => w.word === v.word)) cur.extraSim = similarity(v.word, g.turn.word);
    } else {
      cur.words = cur.words.concat([{ word: v.word, sim: similarity(v.word, g.turn.word), at: Date.now() }]);
    }
    cur.correct = cur.words.some((w) => w.word === g.turn.word) || v.word === g.turn.word;
    cur.submitted = true;
    g.turn.guesses[seat] = cur;
    if (extra) return { ok: true, extra: true, word: v.word };
    /* 출제자를 뺀 모두가 적었으면 바로 공개 */
    const all = g.turn.guessSeats.every((s) => g.turn.guesses[s]);
    if (all) resolveGuesses(g);
    return { ok: true, word: v.word, submitted: true };
  }

  /* 구두 입력이 끝났거나 시간이 다 되면 결과 확정 */
  function resolveGuesses(g) {
    if (!g || !g.turn || (g.phase !== 'guess' && g.phase !== 'hint')) return false;
    const t = g.turn;
    const correct = [];
    t.guessSeats.forEach((seat) => {
      const rec = t.guesses[seat];
      const ok = !!rec && (rec.correct || (rec.extraWord && rec.extraWord === t.word));
      if (ok) correct.push(seat);
    });
    t.correct = correct;
    t.gained = {};
    if (correct.length) {
      /* 정답자 각 +1점 · 출제자는 다음 사람으로 */
      correct.forEach((s) => { t.gained[s] = 1; g.points[s] = (g.points[s] | 0) + 1; });
      t.reason = 'correct';
      t.rotate = true;
    } else {
      /* 아무도 못 맞히면 출제자 +1점 — 3점이 되면 그때 다음 사람으로 */
      t.stint = (t.stint | 0) + 1;
      t.gained[t.seat] = 1;
      g.points[t.seat] = (g.points[t.seat] | 0) + 1;
      t.reason = 'writergain';
      t.rotate = t.stint >= WRITER_CAP;
    }
    t.resolved = true;
    t.solved = correct.length > 0;
    g.phase = 'reveal';
    g.nextAt = Date.now() + REVEAL_MS;
    g.guessUntil = 0;
    g.log.push({ round: g.round, type: 'reveal', seat: t.seat, word: t.word, correct: correct.slice(), gained: Object.assign({}, t.gained), stage: t.stage, stint: t.stint | 0, rotate: !!t.rotate });
    return t;
  }

  function next(g) {
    if (!g) return false;
    if (g.phase === 'word') { autoAssignWords(g); beginTurns(g); return true; }
    if (g.phase === 'reveal') {
      const t = g.turn;
      /* 아무도 못 맞혔고 출제자가 3점에 닿지 않았으면 같은 출제자가 다시 힌트부터 */
      if (t && t.resolved && !t.rotate && t.stage < STAGES) {
        t.stage += 1;
        t.resolved = false;
        t.solved = false;
        t.guesses = {};
        t.extraUsed = {};
        g.phase = 'hint';
        g.hintUntil = Date.now() + HINT_MS;
        g.nextAt = 0;
        g.log.push({ round: g.round, type: 'stage', seat: t.seat, stage: t.stage, stint: t.stint | 0 });
        return true;
      }
      /* 차례 넘김 */
      g.turnIdx += 1;
      if (g.turnIdx >= g.order.length) {
        if (g.round >= g.totalRounds) { finish(g); return true; }
        startRound(g, false);
        return true;
      }
      startTurn(g);
      return true;
    }
    return false;
  }

  function tick(g, now) {
    if (!g || g.phase === 'over') return null;
    const t = now || Date.now();
    if (g.phase === 'word' && t >= g.wordUntil) { autoAssignWords(g); beginTurns(g); return { phase: 'hint' }; }
    if (g.phase === 'hint' && g.hintUntil && t >= g.hintUntil) { endHintStage(g); return { phase: 'guess' }; }
    if (g.phase === 'guess' && g.guessUntil && t >= g.guessUntil) { resolveGuesses(g); return { phase: 'reveal' }; }
    if (g.phase === 'reveal' && g.nextAt && t >= g.nextAt) { next(g); return { phase: g.phase }; }
    return null;
  }

  function finish(g) {
    if (!g || g.over) return false;
    g.phase = 'over';
    g.hintUntil = 0; g.guessUntil = 0; g.nextAt = 0;
    const rows = g.order.map((seat) => ({
      seat, nick: g.names[seat] || seat,
      points: g.points[seat] | 0,
      words: (g.used[seat] || []).slice(),
      piece: g.piece[seat] | 0,
    }));
    rows.sort((a, b) => (b.points - a.points) || (g.order.indexOf(a.seat) - g.order.indexOf(b.seat)));
    let rank = 0, prev = null;
    rows.forEach((r, i) => {
      if (prev == null || r.points !== prev) { rank = i + 1; prev = r.points; }
      r.rank = rank;
    });
    g.over = { ranking: rows, rounds: g.round, reason: 'rounds' };
    return true;
  }

  /* =========================================================
     4. AI
     ========================================================= */
  function neighbors(word) {
    const out = [];
    Object.keys(RELS[word] || {}).forEach((w) => out.push({ word: w, rel: RELS[word][w] }));
    Object.keys(LEX).forEach((w) => {
      if (w === word) return;
      if ((LEX[w] || []).some((t) => (LEX[word] || []).some((u) => t === u || t.split('/')[0] === u.split('/')[0]))) {
        out.push({ word: w, rel: 0.5 });
      }
    });
    out.forEach((x) => { x.sim = similarity(x.word, word); });
    out.sort((a, b) => b.sim - a.sim);
    return out;
  }

  function aiWord(level) {
    return autoWord();
  }

  /** 힌트 — 힌트 순번(1~5)마다 점점 가까워지는 구간에서 고른다 */
  function aiHint(g, seat, level) {
    if (!g || g.phase !== 'hint' || !g.turn || g.turn.seat !== seat) return null;
    const lvl = level || 'normal';
    const word = g.turn.word;
    const cands = usableNeighbors(word).filter((x) => !g.turn.hints.some((h) => h.word === x.word));
    const idx = g.turn.hints.filter((h) => h.stage === g.turn.stage).length;   /* 0부터 */
    /* 마지막 힌트(5번째)에는 가끔 95% 이상을 내 정답 유추를 여는 공격형 출제자 */
    const hot = idx >= HINT_MAX - 1 && Math.random() < 0.3;
    const bands = lvl === 'easy'
      ? [[28, 62], [44, 72], [56, 82], [66, 88], [74, 94.5]]
      : lvl === 'hard'
        ? [[52, 80], [66, 88], [76, 92], [82, 94.5], [86, 94.8]]
        : [[42, 74], [58, 84], [70, 90], [78, 93], [82, 94.8]];
    const band = bands[Math.min(idx, bands.length - 1)];
    let pick = null;
    if (hot) {
      pick = cands.filter((x) => x.sim >= AUTO_STOP).sort((a, b) => a.sim - b.sim)[0] || null;
    }
    if (!pick) pick = cands.find((x) => x.sim >= band[0] && x.sim <= band[1]);
    if (!pick) {
      const mid = (band[0] + band[1]) / 2;
      pick = cands.filter((x) => x.sim <= 94.9)
        .sort((a, b) => Math.abs(a.sim - mid) - Math.abs(b.sim - mid))[0];
    }
    if (!pick) {
      /* 후보가 없으면 풀에서 무관한 단어 = 사전식 힌트 */
      const pool = POOL_OK.filter((w) => w !== word && !g.turn.hints.some((h) => h.word === w));
      pick = { word: pool[Math.floor(Math.random() * pool.length)] || '사람' };
    }
    return { type: 'hint', word: pick.word };
  }

  function aiGuess(g, seat, level) {
    if (!g || g.phase !== 'guess' || !g.turn || g.turn.seat === seat) return null;
    const lvl = level || 'normal';
    const hints = (g.turn.hints || []).slice();
    if (!hints.length) {
      return { type: 'guess', word: POOL_OK[Math.floor(Math.random() * POOL_OK.length)] };
    }
    hints.sort((x, y) => y.sim - x.sim);
    const top = hints.slice(0, 3);
    /* 후보 = 상위 힌트들의 이웃 단어. 힌트 유사도가 높을수록 후보 점수에 크게 반영 */
    const score = {};
    top.forEach((h) => {
      usableNeighbors(h.word).forEach((n) => {
        const bonus = (h.sim / 100) * (n.sim / 100);
        score[n.word] = (score[n.word] || 0) + bonus;
      });
    });
    const ranked = Object.keys(score).sort((x, y) => score[y] - score[x]);
    if (!ranked.length) return { type: 'guess', word: hints[0].word };
    const pick = ranked[0];
    const conf = score[pick];
    if (lvl === 'easy') {
      const alt = ranked.slice(0, 4);
      return { type: 'guess', word: alt[Math.floor(Math.random() * alt.length)] };
    }
    if (lvl === 'normal' && conf < 0.55 && Math.random() < 0.4) {
      const alt = ranked.slice(0, 3);
      return { type: 'guess', word: alt[Math.floor(Math.random() * alt.length)] };
    }
    return { type: 'guess', word: pick };
  }

  /* =========================================================
     5. 뷰
     ========================================================= */
  function publicView(g, opts) {
    if (!g) return null;
    const o = opts || {};
    const seat = o.seat || null;
    const t = g.turn;
    const reveal = g.phase === 'reveal' || g.phase === 'over';
    const turnView = t ? {
      seat: t.seat,
      stage: t.stage,
      resolved: !!t.resolved,
      solved: !!t.solved,
      hints: (t.hints || []).map((h) => ({ word: h.word, sim: h.sim, stage: h.stage })),
      best: (t.hints || []).reduce((m, h) => (h.sim > m ? h.sim : m), 0),
      word: reveal ? t.word : null,
      stint: t.stint | 0,
      cap: WRITER_CAP,
      rotate: !!t.rotate,
      isWriter: seat === t.seat,
      guesses: reveal ? Object.keys(t.guesses || {}).reduce((acc, s) => {
        const r = t.guesses[s];
        acc[s] = { words: (r.words || []).map((w) => ({ word: w.word, sim: w.sim })), extraWord: r.extraWord || null, correct: !!r.correct || r.extraWord === t.word };
        return acc;
      }, {}) : null,
      guessCount: Object.keys(t.guesses || {}).length,
      guessTotal: (t.guessSeats || []).length,
      gained: Object.assign({}, t.gained || {}),
      reason: t.reason || null,
    } : null;
    return {
      phase: g.phase, round: g.round, totalRounds: g.totalRounds,
      order: g.order.slice(), names: Object.assign({}, g.names), points: Object.assign({}, g.points),
      lead: g.lead, turnIdx: g.turnIdx,
      writerSeat: t ? t.seat : null,
      turn: turnView,
      myWord: seat && g.words[seat] ? (g.phase === 'word' ? null : g.words[seat]) : null,
      myWordSet: !!(seat && g.submitted[seat]),
      submitted: g.order.filter((s) => g.submitted[s]).length,
      words: g.phase === 'over' ? Object.assign({}, g.words) : null,
      wordMs: g.wordUntil ? Math.max(0, g.wordUntil - Date.now()) : 0,
      hintMs: g.hintUntil ? Math.max(0, g.hintUntil - Date.now()) : 0,
      guessMs: g.guessUntil ? Math.max(0, g.guessUntil - Date.now()) : 0,
      nextMs: g.nextAt ? Math.max(0, g.nextAt - Date.now()) : 0,
      canWord: !!(seat && g.phase === 'word' && !g.submitted[seat]),
      canHint: !!(seat && g.phase === 'hint' && t && t.seat === seat),
      canGuess: !!(seat && g.phase === 'guess' && t && t.seat !== seat && !(t.guesses || {})[seat]),
      piece: Object.assign({}, g.piece || {}),
      log: (g.log || []).map((e) => Object.assign({}, e)),
      over: g.over,
      startedAt: g.startedAt,
    };
  }

  global.HW = {
    MIN_P, MAX_P, ROUNDS, STAGES, WORD_MS, HINT_MS, GUESS_MS, REVEAL_MS, HINT_MAX, AUTO_STOP, WRITER_CAP,
    createGame, startRound, setWord, autoAssignWords, beginTurns, hint, endHintStage, guess,
    resolveGuesses, next, tick, finish, currentSeat, canGuess, wordSeatOk,
    similarity, aiWord, aiHint, aiGuess, publicView, validWord, normWord, POOL, POOL_OK, SAMPLE, LEX, isUsable,
  };
})(typeof window !== 'undefined' ? window : globalThis);
