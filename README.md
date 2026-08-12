# Mudfish Route Picker

미꾸라지(Mudfish)를 쓰는 CS2 유저가 VPN/라우팅 지식 없이도
**지역 프로필을 원클릭으로 전환**하며 최적 경로로 플레이하게 하는 로컬 도구.

"오늘 뭐 할래?" — 홍콩/일본/중국/FACEIT 싱가포르를 필 하나로 고르면,
그 지역 기준 최적 릴레이를 측정·추천·적용한다. ExitLag이 $6.5/월에 하는 걸
미꾸라지 종량제(몇백 원~)로. 게임 중 핑이 튀면 "경로 새로고침" 한 번.

> **비공식 도구.** 미꾸라지 / FACEIT / Valve와 무관하다.
> 사용자 본인의 미꾸라지 계정과 크레딧으로 동작한다.

---

## 현재 상태: **베타 (Tauri 앱 + 자동 모드) — 목·금 실사용 QA**

미꾸라지 v6.5.3을 실측으로 해독하고, 지역 프로필 스위처 + 반응형 자동 모드까지 구현.
베타 기간 앱이 사용 데이터를 로컬에 자동 기록하고(§QA), 토요일에 분석해 QA를 잇는다.

| 단계 | 내용 | 상태 |
|---|---|---|
| **Phase 0** | 미꾸라지 API 해독 | ✅ 판정 GO. [결과](docs/mudfish-api-discovery.md) |
| **Phase 1~2** | 실데이터 연결 + Apply | ✅ 지역 프로필 전환·측정·고정·되돌리기 실동작 |
| **Phase 3** | 자동 모드 + Tauri 배포 | 🔨 **베타** — 서버 감지→자동 전환, exe 빌드 가능 |
| Phase 4 | 멀티아이템 "All Regions", 한섭차단 | ⏸ [백로그](docs/BACKLOG.md) |

**베타 빌드·실행**: [docs/WINDOWS-BUILD.md](docs/WINDOWS-BUILD.md)
브라우저 즉시 테스트: `npm run dev` → `localhost:5173/?client=real`.
데스크톱 앱: `npm run tauri dev` (Rust 필요) / 배포 exe: `npm run tauri build`.

**QA 로깅** (베타): 앱이 `%APPDATA%/mudfish-route-picker/qa-log.jsonl`에
프로필 전환·60초 핑 스냅샷·자동 감지·에러를 남긴다 (IP·JWT·계정 제외).
토요일에 이걸로 "핑 최적화 실효 / 자동 감지 정확도"를 분석한다.

**Phase 0 실측 요약** (미꾸라지 v6.5.3, 2026-08-10):
- 로컬 대시보드 `127.0.0.1:8282`는 **무인증**. `/do/mudrun/status`가 JWT를 제공 → 비밀번호 저장 불필요.
- 읽기: GraphQL `ItemConf`(아이템·추천경로) + `staticNodeStatuses`(노드 662개 건강 — RTT·지터·**패킷로스**·CPU부하·IP).
- 경로는 "노드 세트"가 아니라 **단일 또는 2-hop 순차 경로**. `path`는 sid 체인(`0->401->999999`).
- **Apply 해독 완료**: `itemConf`를 로컬 `/do/db/item_conf` + 클라우드 `/item/conf`(JWT)에 POST.
  `adnSidFrom/To`에 sid를 넣으면 경로 고정, `-1`이면 자동선택 (실측 검증됨).
- 경로 계산·적용은 `api.mudfish.net` 클라우드 경유(미꾸라지 자체 구조). 계정/크레딧은 사용자 것.

<p>
  <img src="docs/img/app-hero.png" width="100%" alt="지역 프로필 스위처 — 실데이터" />
</p>

<p><img src="docs/img/app-auto.png" width="100%" alt="자동 모드" /></p>

*↑ 자동 모드: 붙은 서버 감지 → 프로필 자동 매칭 + 전 지역 라이브 핑 보드.*

*↑ **실제 미꾸라지 데이터.** 히어로에 현재 프로필·체감핑(홍콩 39ms 쾌적), 아래 지역 필로
원클릭 전환, 그 지역 추천 경로. 1군(FACEIT SG·홍콩·일본·상하이·싱가포르)만 보이고
나머지 28개는 "다른 지역"으로 접힘.*

---

## 개발

```bash
npm install
npm run dev        # 브라우저 UI (http://localhost:5173)
npm test           # 추천 알고리즘 유닛 테스트
npm run build      # 타입체크 + 프로덕션 번들
npm run tauri dev  # 데스크톱 셸 (Windows에서 — Rust 필요)
```

**클라이언트 선택** — `src/mudfish/`의 두 구현:
- 기본: **목** (`?client=` 없음) — DevPanel로 예외 시나리오 재현
- `http://localhost:5173/?client=real` — **실제 미꾸라지** (vite 프록시 `/mud` →
  로컬 대시보드. 원격 개발이면 `MUD_TARGET`으로 터널 포트 지정, Windows 로컬이면 8282)

- UI 우측 하단 **개발 모드** 버튼으로 예외 시나리오(Launcher 미실행, 연결 끊김,
  CS2 실행 중, 측정 없음, Apply 실패)를 재현할 수 있다.
- 디자인은 Apple HIG 기반: 시스템 폰트, tabular-nums, 8pt 그리드, 반투명 재질,
  임계 감쇠 스프링, `prefers-reduced-motion`/`reduced-transparency`/`contrast` 대응,
  다크·라이트 자동.
- 추천 로직은 `src/scoring/` — 명세 §5의 가중치를 따르되, 정규화는 min-max가 아니라
  **도메인 스케일**(RTT·지터 10ms, 손실 2%p, 비용 배수합 2) 기준이다. 후보가 2~3개일 때
  min-max가 미세한 차이를 풀스케일로 증폭하는 문제를 피하기 위함 — 근거는 유닛 테스트에 있다.

---

## 원칙

**하는 것**
- 전부 로컬에서. `127.0.0.1` 과 사용자의 미꾸라지 Launcher 범위 안에서만.
- 추천은 **각 PC에서 측정한 값** 기준. 친구마다 ISP·지역이 다르므로 고정 노드 조합을 공유하지 않는다.
- 게임이 실행 중이면 설정 변경을 잠근다.

**하지 않는 것**
- CS2/FACEIT 프로세스 주입, 메모리 읽기, 패킷 후킹 — 안 한다.
- 안티치트 우회 — 안 한다.
- 미꾸라지 비밀번호 저장 — 안 한다.
- 라우팅 데이터·계정 정보의 외부 전송 — 안 한다.
- 계정/크레딧 공유 — 안 한다.

배포 전 확인 사항은 [docs/LEGAL.md](docs/LEGAL.md).

---

## 저장소 구조

```
docs/
  PHASE0-RUNBOOK.md        Phase 0 실행 절차 (Windows)
  mudfish-api-discovery.md Phase 0 산출물 — 실측 결과가 들어갈 곳
  LEGAL.md                 배포 전 확인 사항
src/
  mudfish/                 도메인 모델 + MudfishClient 경계 + 목/실제 구현
    real.ts                실제 클라이언트 — Phase 0 실측 API만 사용
  scoring/                 추천 점수화·순위 (유닛 테스트 포함)
  ui/                      Phase 1 화면 (React)
src-tauri/                 Tauri 2 셸 (Windows에서 빌드 — 아직 커맨드 없음)
captures/                  캡처 원본·관찰 로그. git 제외
```

실측 후 실제 미꾸라지 클라이언트는 `src/mudfish/client.ts`의 `MudfishClient`
인터페이스를 구현하는 형태로 들어온다 — UI와 알고리즘은 손대지 않는다.

---

## 검증 기록

| 날짜 | 내용 | 결과 |
|---|---|---|
| 2026-08-10 | probe를 Linux 호스트에서 실행 | 정상. LISTEN 포트 파싱 → TCP 확인 → 시그니처 판정까지 동작. 로컬 서비스 4종을 식별하고 미꾸라지 없음을 올바르게 판정(exit 2) |
| 2026-08-10 | har-analyze를 합성 HAR로 검증 | 정상. 엔드포인트 그룹핑·경로 정규화(`/item/13` → `/item/:id`)·반복 필드 감지(`nodes×2`)·타임라인 생성 확인 |
| 2026-08-10 | 마스킹 검증 | 쿠키/CSRF 토큰/비밀번호/이메일/MAC/공인 IP 모두 치환. form-urlencoded 본문의 짧은 토큰도 키 이름 기준으로 마스킹됨. 로컬 주소는 보존 |
| 2026-08-10 | 추천 알고리즘 유닛 테스트 | 16/16 통과. 손실 패널티·지터 이상치 제외·측정 부족 라벨·비용 프리셋·명세 §4 예시 수치 재현 포함 |
| 2026-08-10 | Phase 1 UI를 headless Chromium으로 검증 | 정상. 다크/라이트 렌더, 카드 선택→Apply 성공 플로우, CS2 실행 중 잠금(버튼·카드 비활성+배너), Apply 실패 시 "기존 프로필 보존" 표시 확인 |
| 2026-08-10 | **미꾸라지 v6.5.3 실측** (Windows 실기기 + headless 브라우저) | ✅ 로컬 API·GraphQL 스키마·경로/RTT·노드건강(`staticNodeStatuses`)·JWT 전부 확인 |
| 2026-08-10 | **Apply 메커니즘 해독 + 실측 검증** | ✅ conf.html JS 분석으로 저장 페이로드 확정. 사용자 UI 적용 후 저장값(`confSid=-1` 자동선택) 크로스체크 일치. **판정 GO(완전)** |
| 2026-08-11 | **실제 클라이언트(real.ts) E2E 검증** | ✅ `?client=real`로 라이브 미꾸라지 연결: 상태바 "연결됨"+아이템 칩, 실측 경로 10개 렌더, 콘솔 에러 0. 관측: 자동선택이 유휴 중에도 경로를 수 분 단위로 갈아탐(SG↔HK) |
| 2026-08-11 | staticNodeStatuses 의미 확정 | `usersRttavg`는 **사용자→노드 구간** RTT (HK 39ms). 목적지까지 전체 RTT는 `todayPathes.rttavg`만 사용 |
| — | **src-tauri 컴파일** | ⏳ Windows에서 `npm run tauri dev` 첫 실행 때 확인 |

Linux에서 검증된 건 `ss`/`ps` 경로다. Windows(`netstat -ano`, `tasklist`)와
macOS(`lsof`) 파싱 경로는 아직 실기기 검증 전 — Phase 0 1단계에서 같이 확인된다.
