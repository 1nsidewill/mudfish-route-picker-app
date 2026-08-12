# Windows에서 앱 빌드·실행

이 앱은 **Tauri 2** 데스크톱 앱이다. Windows exe로 만들거나 개발 모드로 바로 실행할 수 있다.
빌드는 **네이티브 Windows**에서 한다 (WSL 아님 — WebView2/MSVC가 Windows용이라).

---

## A. 가장 빠른 테스트 — 브라우저 (Rust 설치 불필요)

앱 UI를 미꾸라지 실데이터로 바로 보고 싶으면:

```powershell
git clone https://github.com/1nsidewill/mudfish-route-picker   # 또는 git pull
cd mudfish-route-picker
npm install
npm run dev
```

브라우저에서 **http://localhost:5173/?client=real** 열기.
vite 프록시가 로컬 미꾸라지 대시보드(127.0.0.1:8282)로 붙는다. 미꾸라지 Launcher가 켜져 있어야 함.

→ 실제 지역 전환·측정·적용까지 다 된다. 데스크톱 창(Tauri)만 아닐 뿐 기능은 동일.

---

## B. 진짜 앱 (Tauri 데스크톱 창)

### 1. 사전 설치 (한 번만)

- **Node.js 18+** — https://nodejs.org
- **Rust** — https://rustup.rs 의 `rustup-init.exe` 실행 (기본값으로 설치)
- **Visual Studio Build Tools** (C++ 빌드 도구) — Rust MSVC 타깃에 필요.
  https://visualstudio.microsoft.com/visual-cpp-build-tools/ →
  설치 시 **"C++를 사용한 데스크톱 개발"** 워크로드 체크.
- **WebView2** — Windows 10/11엔 보통 이미 있음. 없으면 Edge와 함께 자동 설치됨.

설치 확인:
```powershell
node --version
rustc --version
cargo --version
```

### 2. 개발 모드 실행 (창으로 바로 뜸)

```powershell
cd mudfish-route-picker
npm install
npm run tauri dev
```

첫 실행은 Rust 의존성 컴파일로 몇 분 걸린다. 이후엔 빠름.
창이 뜨면 미꾸라지 실데이터로 동작한다 (프록시 없이 Tauri HTTP 플러그인이 직접 호출).

### 3. 설치용 exe 만들기 (친구 배포용)

```powershell
npm run tauri build
```

결과물:
```
src-tauri/target/release/bundle/nsis/Mudfish Route Picker_0.1.0_x64-setup.exe
```

이 setup.exe를 디시/친구에게 주면 설치해서 쓸 수 있다.
(코드 서명은 안 했으니 SmartScreen 경고가 뜬다 — "추가 정보 → 실행"으로 진행. 서명 인증서는 추후.)

---

## 트러블슈팅

| 증상 | 해결 |
|---|---|
| `cargo: command not found` | Rust 미설치 → rustup-init.exe. 설치 후 터미널 새로 열기 |
| `link.exe not found` / MSVC 오류 | VS Build Tools의 C++ 워크로드 설치 |
| 창은 뜨는데 "연결 안 됨" | 미꾸라지 Launcher 실행·로그인 확인. 대시보드가 8282인지 확인 |
| 빌드는 됐는데 HTTP 막힘 | `src-tauri/capabilities/default.json`의 allow URL 확인 |

## 구조 메모

- 프론트는 `src/platform.ts`에서 Tauri 여부를 감지해 HTTP 경로를 바꾼다:
  Tauri면 `@tauri-apps/plugin-http`(Rust 경유, CORS 없음), 개발 브라우저면 vite 프록시.
- CS2 실행 감지는 Rust `is_cs2_running`(sysinfo) 커맨드 — OS 프로세스 목록만 조회, 주입 없음.
- Tauri에선 항상 실제 클라이언트. `?client=real` 플래그 불필요.
