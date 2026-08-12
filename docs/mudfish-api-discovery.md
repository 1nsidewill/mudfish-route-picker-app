# 미꾸라지 로컬 Dashboard — API 조사 결과 (Phase 0 산출물)

> **상태: 실측 완료 (2026-08-10). 판정 GO (완전).**
> 아래는 미꾸라지 v6.5.3을 headless Chromium + SSH 터널로 실제 관측한 결과다.
> 읽기·쓰기(Apply) 모두 재현 가능 확인. 원본 요약: [`../captures/PHASE0-FINDINGS-RAW.md`](../captures/PHASE0-FINDINGS-RAW.md)

| | |
|---|---|
| 조사자 | Claude (Windows 실기기, headless 브라우저) |
| 조사 일시 | 2026-08-10 |
| OS / 빌드 | Windows / WSL2 interop (netstat.exe/tasklist.exe) |
| 미꾸라지 Launcher 버전 | **6.5.3** (x86_64) |
| 회선 / ISP | KT |
| 대시보드 주소 | `http://127.0.0.1:8282` (mudrun.exe, pid 소유 확인) — probe로 발견 |

---

## 1. 판정

**판정: GO (완전)**

읽기·쓰기 모두 재현 가능. 저장(Apply) 메커니즘까지 코드(`conf.html` handleSubmit)에서 확정.

**근거**
- 로컬 대시보드 API를 무인증으로 호출 가능하고, `/do/mudrun/status`가 JWT를 제공한다.
- GraphQL `ItemConf`(아이템 설정) + `staticNodeStatuses`(노드 건강·패킷로스·IP)로 전부 읽기 가능.
- **Apply = `itemConf` 객체를 로컬 `/do/db/item_conf` + 클라우드 `/item/conf`(JWT)에 POST** (§7).
- 비밀번호를 앱에 저장하지 않고 동작 가능 (JWT는 로컬 status에서 획득) → 명세 §1 원칙 준수.

**실측 크로스체크**: 사용자가 UI로 Multi Path 적용 → 저장 후 `confSidfrom/to = -1`(자동선택)
확인. 화면의 "선택된 중계서버"(SG→HK 등)는 지정값이 아니라 **자동선택이 실시간으로 고른 경로**.
특정 경로 고정은 `adnSidFrom`/`adnSidTo`에 노드 sid를 명시해야 한다.

**주의로 남긴 것**
- 경로 적용을 저장하는 정확한 mutation/엔드포인트는 아직 미관측 → Phase 2 전 필수.
- "모든 동작이 로컬 PC 범위"는 **부분적으로만** 성립: 경로 계산·적용은 `api.mudfish.net`
  클라우드가 수행한다(미꾸라지 클라이언트 자체가 그렇게 동작). 우리 앱은 로컬 대시보드가
  주는 JWT로 그 API를 호출할 뿐, 계정 공유·주입·후킹은 없다. → [`LEGAL.md`](./LEGAL.md) §1 재검토 항목.

---

## 2. 스파이크 체크리스트 결과

| # | 확인할 것 | 결과 | 근거 |
|---|---|---|---|
| 1 | 현재 아이템 목록 읽기 | ✅ | GraphQL `user.item`, 대시보드 카드 |
| 2 | `CS2` 아이템 상태 읽기 | ✅ | iid=264190, `active/destinationName/confSidto` |
| 3 | FACEIT Multi Path 설정 읽기 | ✅ | `todayPathes`, rttmap_multipath.html |
| 4 | 노드/경로 측정값 읽기 | ⚠️ | RTT avg/std는 있음, **패킷 손실 없음** |
| 5 | Multi Path 노드 세트 변경 | ⚠️ | 경로 계산(`rttmap/advanced`)은 관측, 저장 mutation 미확인 |
| 6 | 변경 Apply/저장 | ❌ 미확인 | 다음 세션 |
| 7 | Launcher 즉시 반영 | ❓ | 연결(core) 미실행 상태라 미확인 |
| 8 | CS2 + FACEIT 동시 활성 우선순위 | ❓ | 미확인 (§9-1) |

---

## 3. 접속 지점

```text
http://127.0.0.1:8282   (프로세스: mudrun.exe, mudrun_service.exe)
```
- 바인딩: `127.0.0.1` 전용 (LAN 비노출) ✅
- HTTPS: 아니오 (평문 HTTP, 로컬 전용)
- 인증: **없음** — 로컬 대시보드는 무인증. 브라우저로 열면 바로 접근.
- 포트 고정 여부: 8282로 관측. 재부팅 후 재확인 필요(probe로 자동 확인 가능).

---

## 4. 인증 방식

- 로컬 대시보드: **무인증** (127.0.0.1 신뢰 경계).
- 클라우드 API(`api.mudfish.net`): **JWT Bearer**.
  - JWT는 `GET /do/mudrun/status` 응답의 `jwt` 필드(len≈345)로 제공됨.
  - 페이지 JS가 `axios.post(api_server, {...}, {headers:{Authorization: jwt}})` 형태로 사용.
  - `token_v3`(len≈9) 필드도 존재.
- **비밀번호는 어디에도 필요 없음** — Launcher가 로그인 세션을 쥐고 JWT를 로컬로 노출.
  앱은 비밀번호를 저장/요구하지 않고 동작 가능(§1 원칙 준수).
- 값은 이 문서/로그에 절대 기록하지 않는다.

---

## 5. 엔드포인트 목록

### 로컬 (127.0.0.1:8282, 무인증)
| Method | Path | 역할 |
|---|---|---|
| GET | `/do/mudrun/status` | 상태 + JWT + username + core_running |
| GET | `/do/rtt/staticnodes` | 정적 노드 RTT `{sid, rttcnt, success, rttavg, failure, rttstd}` |
| GET | `/do/rtt/vnodes` | 가상 노드 RTT |
| POST | `/do/rtt/icmp_check` `{ip}` | 특정 IP ICMP |
| POST | `/do/axios/cache/get` `{url, data}` | 클라우드 GraphQL 프록시(조회) |
| POST | `/do/axios/cache/put` `{url, data}` | 클라우드 GraphQL 프록시(저장) |
| GET/POST | `/do/noty` | 알림 |

### 클라우드 (api.mudfish.net, JWT) — 앱이 직접 호출하거나 로컬 프록시 경유
| Method | Path | 역할 |
|---|---|---|
| POST | `/graphql` | 읽기 전반 (ItemConf 등) |
| POST | `/item/buy` | 아이템 추가 (종량제 = 비용 0) |
| POST | `/rttmap/advanced` `{iid, rid, sidto}` | Multi Path 경로 계산 |

---

## 6. 데이터 구조 (GraphQL ItemConf, 실측)

### 6-1. user
```
dataPlan: "PPT"            # 종량제 (Pay Per Traffic)
payCredits: 1973.42        # 잔여 크레딧 (KRW). 신규 무료분 추정
payCurrency: "KRW"
staticNodes: [{ sid, location }]   # 전체 노드 목록 (662개)
```

### 6-2. item (iid=264190 = Counter-Strike 2)
```
active, name, price, wfpEnabled
destinationRid, destinationName    # 선택된 목적지 (예: Asia (Singapore - Faceit))
confSidfrom, confSidto             # 현재 설정된 경로 시작/끝 노드 sid
locationFrom, locationTo
destinations: [{ rid, location, isPrivate, protocol, ip, port }]  # 목적지 후보
todayPathes: [{ path, pathStr, rttavg, rttstd, tCreatedEpoch }]    # ★ 추천 경로
```

### 6-3. 노드 건강 — GraphQL `staticNodeStatuses` (⭐ 추천 알고리즘 핵심 입력)

`/status/nodes.html`이 쓰는 쿼리. **노드 662개 전체**의 상태를 준다. (사용자 통찰: 블로그들이
"기본모드 그래프로 노드 확인 후 멀티패스로 사용"하는 게 바로 이 데이터를 눈으로 보는 것)

```
staticNodeStatuses {
  sid, ip, location, commercialNode, hostname,
  usersRttavg, usersRttstd,          # 글로벌 평균 RTT / 지터
  usersSuccess, usersFailure,        # 측정 성공/실패 표본
  usersPktloss,                      # ★ 패킷 손실 (todayPathes엔 없지만 여기 있다)
  eth0RxBytes, eth0TxBytes,          # 트래픽량
  cpuPiow, cpuPstl,                  # CPU 부하(혼잡도)
  tap0TxDrop, tap0RxDrop, ...        # 패킷 드롭
}
```

### 6-4. 측정값 대조 (명세 §5 알고리즘 입력) — 정정됨
| 필요한 값 | 제공? | 필드 | 비고 |
|---|---|---|---|
| 평균 RTT | ✅ | `todayPathes.rttavg`(경로) / `staticNodeStatuses.usersRttavg`(노드) | ms |
| 지터/표준편차 | ✅ | `.rttstd` / `.usersRttstd` | ms. 지터로 사용 |
| 패킷 손실률 | ✅ | `staticNodeStatuses.usersPktloss` | **노드 단위로 제공.** 경로표(todayPathes)엔 없음 |
| 측정 표본 수 | ✅ | `staticNodeStatuses.usersSuccess/Failure` | 성공/실패 비율 = 안정성 |
| 노드 혼잡도 | ✅ | `cpuPiow, cpuPstl, tap0TxDrop` | CPU·드롭 |
| 내 회선 실측 | ✅ | `/do/rtt/icmp_check {ip}` | 노드 ip로 직접 ping (글로벌 아닌 내 회선) |
| 비용 배수 | △ | 종량제(PPT), 트래픽량 기준 | 멀티패스=트래픽 2~3배(미꾸라지 경고) |

---

## 7. 목적지(FACEIT) rid 맵 — CS2 (iid=264190)

사설 서버:
```
209427  Asia (Singapore - Faceit)     ← 한국 유저 주 타겟
263691  Europe (France - Faceit)
220237  Europe (Germany - Faceit)
297973  Europe (Istanbul - Faceit)
226330  Europe (Netherlands - Faceit)
220238  Europe (Sweden - Faceit)
257610  US Central (Dallas - FaceIT NA)
257420  US East (Chicago - FaceIT NA)
257609  US East (Virginia - FaceIT NA)
257972  US West (Los Angeles - FaceIT NA)
```
→ 앱은 rid를 하드코딩하지 않고 `item.destinations`에서 "Faceit" 필터로 얻는다.

---

## 8. Apply (변경 적용) — ✅ 완료

`conf.html`의 `handleSubmit → submit_item_conf` 함수에서 확정 (JS 코드 직접 분석).

**저장 = `itemConf` 객체를 두 곳에 POST:**
```
1. POST /do/db/item_conf              # 로컬 (무인증). ※ 이 GET은 histories(즐겨찾기)용, 현재값 아님
2. POST https://api.mudfish.net/item/conf   # 클라우드 (Authorization: <jwt>)
   → 성공 시 refreshRTAndGo() 가 재연결까지 자동 처리
```

**itemConf 페이로드 구조** (코드 line 2113~2129):
```json
{
  "iid": 264190,
  "active": 1,
  "adnmode": 2,              // 0=기본 1=고급 2=멀티패스
  "autorefresh": 1,
  "destinationRid": 209427,  // 목적지 (Faceit SG)
  "adnSidFrom": -1,          // 첫번째 중계서버 sid. -1=자동
  "adnSidTo": -1             // 두번째 중계서버 sid. -1=자동
}
```
- 기본모드(adnmode 0)는 `sidFrom` 필드, 고급/멀티패스(1/2)는 `adnSidFrom`/`adnSidTo`.
- **읽기 이름(`confSidfrom/to`) ≠ 쓰기 이름(`adnSidFrom/To`)** — 혼동 주의.
- 경로 계산(미리보기): `POST api.mudfish.net/rttmap/advanced {iid, rid, sidto}` + JWT.
- 자동선택 계산: `POST /do/node/autoselect/multipath`.

**실측 검증**: 사용자가 UI로 적용 → "모든 설정 구성이 완료되었습니다" → `confSidfrom/to=-1` 저장 확인.
자동선택 상태에서도 화면 "선택된 중계서버"는 실시간 최적 경로(KR→SG, SG→HK 등)를 표시.

---

## 9. 미확정 사항

| # | 항목 | 결론 | 비고 |
|---|---|---|---|
| 1 | CS2/FACEIT 동시 활성 우선순위 | ❓ | 연결 후 관측 필요 |
| 2 | FACEIT IP 대역 분리 | 부분확인 | `destinations`에 목적지별 ip/port 존재 |
| 3 | 경로/그래프 API 읽기 | ✅ | `todayPathes` + `staticNodeStatuses` |
| 4 | 변경/Apply 재연결 필요 | ✅ | `refreshRTAndGo()`가 자동 처리 |
| 5 | 버전업 API 호환성 | ❓ | 6.5.3 기준 기록 |
| 6 | 노드 세트 데이터 구조 | ✅ 수정 | "세트"가 아니라 **pathStr(단일/2-hop 순차 경로)**, path=sid체인 |
| 7 | 약관상 자동화/배포 허용 | ❓ | [`LEGAL.md`](./LEGAL.md) |
| 8 | 자동선택 vs 고정 경로 우열 | 🎮 게임테스트 | 자동선택도 70ms대 양호. 고정 이득은 실플레이로 검증(며칠) |

---

## 10. 앱에 주는 영향 (다음 작업)

1. **도메인 모델 수정**: `RouteCandidate.nodes[]` → 미꾸라지는 "노드 세트"가 아니라
   `pathStr`(단일 노드 또는 `A → B` 2-hop 순차 경로)를 준다. `path`는 sid 체인(`0->sid->999999`).
2. **손실률**: `staticNodeStatuses.usersPktloss`로 노드 단위 제공(정정). 경로표엔 없으니
   경로 구성 노드의 pktloss를 크로스체크. 내 회선 실측은 `/do/rtt/icmp_check {ip}`.
3. **클라이언트 구현**: `MudfishClient`를 로컬 대시보드 기반으로.
   - `getStatus` = `/do/mudrun/status` (jwt 포함)
   - `measure` = GraphQL `ItemConf.todayPathes` + `staticNodeStatuses`
   - `apply` = itemConf POST (§8). `adnSidFrom/To`에 최적 sid, 또는 -1(자동)
4. **자동선택 vs 고정**: 앱 기본은 자동선택(-1) 유지. 측정 결과 자동보다 확실히 나은
   고정 경로가 있을 때만 sid 고정 추천. (게임테스트 결과 반영 예정)
5. **일반 데스매치 확장**: 목적지 rid만 바꾸면 됨 (Japan/HK/SG공식 등 `destinations`에서).
6. 크레딧/종량제(payCredits, dataPlan, 트래픽잔량) 상태 노출 → 멀티패스 2~3배 비용 경고.

---

## 11. 캡처 인덱스

원본은 세션 중 메모리 캡처(A~K). 요약은 `captures/PHASE0-FINDINGS-RAW.md`.
캡처에는 JWT·username이 포함될 수 있어 `captures/`는 git 제외.

| 라벨 | 행위 |
|---|---|
| A | 대시보드 로드 (로컬 API 폴링 파악) |
| B/C | 아이템 목록·검색, CS2 검색 |
| D | CS2 아이템 추가 (Singapore-Faceit, POST item/buy) |
| E/F | 아이템 설정 + configuration 탭 (GraphQL ItemConf) |
| G/H/I | Multi Path 모드 진입 |
| J/K | rttmap_multipath: 목적지 선택 → 16개 추천 경로 |

---

## 12. 자동선택 동작 분석 (2026-08-11)

**결론: 자동선택은 "짧은 창의 평균 RTT 추종". 지터/장기 안정성은 안 본다.**

- 코드 근거: 자동선택 흐름(`POST /do/node/autoselect/multipath {iid}` →
  `POST /do/rtt/staticnode {sid}`)이 쓰는 값은 `last_rttavg` 하나. rttstd는 로컬에
  존재하지만 이 흐름에 등장하지 않음.
- 행동 근거: 유휴 23분 동안 4회 경로 변경, 전부 1~3ms 차이 후보 간 이동(노이즈 추종).
  히스테리시스 없음.
- 반증: 서버측 "오늘의 추천 경로" 순위는 순수 RTT순이 아님(1위 71.26±1.65 > 6위 70.02±1.7).
  서버 랭킹과 런타임 자동선택은 별개 로직.
- 엔진은 `sidfrom`을 배열(최대 3개)로 반환 — 멀티패스는 첫 홉 후보를 3개까지 유지.
  "트래픽 2~3배"의 정체.
- 미꾸라지 문서(가격표 각주): "Once setup configuration is complete, the selected
  mudfish node will not change in the middle" — 활성 세션 중 노드 불변. 매치 중
  악화돼도 못 갈아탈 가능성 → 사전에 안정 경로를 고정하는 우리 앱의 근거.
- 실시간 체감 RTT: `GET /do/status/pingstat` → `{"<iid>_<rid>": ms}` 배열(초 단위 샘플).
  대시보드 실시간 그래프의 원천.

---

## 13. 지역 프로필 = 매칭 조향 (2026-08-11 실측, KT 회선)

**핵심: 목적지 선택이 인게임 매치메이킹 핑 리스트를 왜곡시켜 매칭 지역을 조향한다.**
프로필 지역만 낮게 보이고 나머지는 뻥튀기 → 최대허용핑에 걸러짐 → 그 지역으로만 매칭.

인게임 핑 리스트 실측 (최대 허용 핑 62):

| 목적지 | 미꾸라지 OFF(직결) | HK 프로필 ON |
|---|---|---|
| 홍콩 | 39 | **39** (동일) |
| 중국 광동 | (미표시) | **48** ✅ |
| 중국 상하이 | 72 | **64** (직결보다 개선) |
| 일본 | 32 | 89 (뻥튀기·제외) |
| 대한민국 | 2 | **77 (자동 제외 — 한섭차단 불필요!)** |
| 싱가포르 | 71 | 74 |

- KT 회선 특성(사용자+갤러리 확인): **홍콩·중국 국제망이 나쁨**(저녁 80+). 일본 직결은 양호(32).
  → 미꾸라지 이득은 홍콩/중국행에서 크고, 일본행은 직결이 나을 수 있다.
- HK 프로필 켜면 한국이 77로 밀려 자동 제외 — ServerPicker(한섭차단) 없이도 한섭 회피됨.
- **자동 서버추종은 원천 불가**: 어느 서버에 잡힐지는 매칭 전 핑리스트로 결정되는데
  터널이 그 리스트를 이미 왜곡함. 프로필 선택 = 지역 결정. (ExitLag은 실시간 감지라 가능)
- 상하이 직결 72 → HK 프로필 경유 30~64 (릴레이가 KR 첫홉+좋은 국제망). 중국행도 개선.

**앱 정체성 확정: FACEIT 전용이 아니라 "지역 프로필 원클릭 스위처".**
프로필 = {destinationRid, 최적 릴레이}. "홍콩" / "일본" / "FACEIT SG" / "중국" 등.
앱이 각 프로필의 직결 vs 터널을 지금 시점에 측정 → 이득 있는 것만 추천.

## 14. Apply는 2단계: 저장 + 엔진 재구성 (2026-08-11)

- 저장(`POST /item/conf`)만으론 실행 중 엔진에 반영 안 됨. 저장값과 실제 경로가 어긋남.
- 대시보드 "설정 구성 시작(네)" = `refreshRTAndGo` → `GET /do/rt/refresh` (엔진 재구성).
- core_running일 때만 refresh 필요. 연결 전이면 저장만으로 다음 연결 때 반영.
- 응답 본문 비어있을 수 있음 — raw fetch로 호출, 파싱 금지. 재구성에 ~1-2s 소요.
- `refreshRTAndGo` 실측 확인: 저장 후 인게임 핑 리스트가 새 프로필로 바뀜.

---

## 15. "All Regions" 멀티아이템 가설 (2026-08-11 조사)

**목표: ExitLag의 "전 지역 동시 최적" 을 미꾸라지로 재현 → 프로필 전환 없는 진짜 auto.**

확인된 building blocks:
- 커스텀 IP 주입: `POST api.mudfish.net/item/simple/special_item/rt {rt_lists:[줄바꿈 대역]}`
  (대시보드 "라우팅테이블 추가" → `handleMySpecialItemRoutingTableSubmit`). JWT 필요.
- 아이템별 독립 릴레이: items[]의 각 원소가 자기 adnmode/confSidfrom/confSidto/destinationRid.
  실측(첫날): Apex/Overwatch/CS2 동시 활성, 각자 다른 목적지+릴레이.
- 지역별 IP 대역: Valve SDR config(tools/detect/sdr-prefix-map.json) 41 POP.

설계 (구현 시):
- 아이템 여러 개, 각각 {지역 SDR 대역, 그 지역 최적 릴레이}, 대역 겹침 없이 분배.
- CS2 트래픽이 목적지 IP 따라 해당 아이템(릴레이)으로 자동 분기 → 전 지역 동시 최적.

미해결(다음 세션):
- simple 모드는 special_item 단수. 멀티 커스텀 아이템은 **expert 모드** 필요 → 실측 안 함.
- 대역 겹침 시 우선순위(longest-prefix? 아이템 순서?) 미확인.
- 자동 구성 복잡도: N개 아이템 생성/대역분배/릴레이최적화/동시관리 → 파워유저 기능(v2).

결론: v1은 프로필 스위처(단순·견고, 95% 커버)로 배포. v2 = 멀티아이템 "All Regions"는 북극성.

---

## 16. 자동 모드 (반응형) — 구현 (2026-08-12)

**설계: ExitLag식 반응형. 붙은 게임서버 지역을 감지 → 프로필 자동 매칭. 판 사이에만 전환.**
검증된 조각만 조립: 서버 감지(SDR IP) + switchRegion(검증됨) + 트래픽 idle 가드.

- 감지 소스 (Rust, OS 조회만 — 주입 없음):
  · `foreign_ips`: netstat 외부 공인 IP → SDR 프리픽스 맵으로 POP 판별.
  · `cs2_log_ips`: CS2 console.log(-condebug)에서 서버 IP 추출 (더 정확, 옵션 필요).
- 홈(seo/한국) 릴레이는 항상 붙어있으므로 제외 → 홈 아닌 POP = 게임서버.
- POP → 미꾸라지 목적지: tyo→일본, hkg→홍콩, sgp→싱가포르, pvg/pek/ctu→상하이,
  tgd(광저우)→홍콩(지리적 인접). SDR 맵/매핑은 src/mudfish/sdr.ts (유닛 테스트 9개).
- 가드레일 (안전):
  · 매치 중(터널 rx ≥ 15KB/s)엔 전환 안 함 — "판 끝나면 전환" 대기 로그만.
    (미꾸라지는 세션 중 경로 고정이라 매치 중 전환은 무의미/위험 — 실측 §12.)
  · 같은 지역 연속 2회 확인돼야 전환 (감지 blip 무시).
  · 전환 후 20초 디바운스.
- 라이브 핑 보드: pingstat이 전 목적지 rid의 체감핑을 한 번에 주므로,
  프로필 전환 없이 지역별 실시간 핑을 보여준다 (수동 판단 보조).

**한계 (정직)**:
- netstat은 UDP 게임 트래픽의 목적지를 못 본다(*:*). TCP 릴레이 시그널링만 잡힘 →
  감지 신뢰도는 CS2 -condebug 콘솔로그가 있을 때 가장 높다. 없으면 netstat 폴백(부분적).
- 진짜 "전 지역 동시"(멀티아이템 expert)는 여전히 미검증 — 반응형이 현실적 최선.
