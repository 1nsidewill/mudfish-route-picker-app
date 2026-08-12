//! Tauri 셸.
//!
//! 하는 것 (전부 OS 조회만 — 주입·메모리읽기·후킹 없음, 명세 §1):
//!  - HTTP 플러그인: 프론트가 127.0.0.1:8282 / api.mudfish.net 을 CORS 없이 호출.
//!  - is_cs2_running: CS2 실행 여부 (게임 중 Apply 잠금).
//!  - foreign_ips: netstat 외부 연결 IP (붙은 게임서버 지역 감지용).
//!  - cs2_log_ips: CS2 콘솔 로그(-condebug)에서 서버 IP 추출 (더 정확한 감지).

mod qalog;

use std::collections::HashSet;
use std::path::PathBuf;
use std::process::Command;
use sysinfo::System;

/// CS2가 실행 중인가. 프로세스 이름으로만 판별.
#[tauri::command]
fn is_cs2_running() -> bool {
    let mut sys = System::new();
    sys.refresh_processes(sysinfo::ProcessesToUpdate::All, true);
    sys.processes().values().any(|p| {
        let name = p.name().to_string_lossy().to_lowercase();
        name == "cs2.exe" || name == "cs2"
    })
}

/// IPv4 토큰만 추출 (사설·루프백 제외).
fn extract_public_ipv4(text: &str) -> HashSet<String> {
    let mut out = HashSet::new();
    let bytes = text.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        // 숫자 시작점 후보
        if bytes[i].is_ascii_digit() {
            let start = i;
            while i < bytes.len() && (bytes[i].is_ascii_digit() || bytes[i] == b'.') {
                i += 1;
            }
            let tok = &text[start..i];
            if is_ipv4(tok) && is_public(tok) {
                out.insert(tok.to_string());
            }
        } else {
            i += 1;
        }
    }
    out
}

fn is_ipv4(s: &str) -> bool {
    let parts: Vec<&str> = s.split('.').collect();
    parts.len() == 4 && parts.iter().all(|p| p.parse::<u8>().is_ok() && !p.is_empty())
}

fn is_public(s: &str) -> bool {
    let o: Vec<u8> = s.split('.').filter_map(|p| p.parse().ok()).collect();
    if o.len() != 4 {
        return false;
    }
    !(o[0] == 10
        || o[0] == 127
        || o[0] == 0
        || (o[0] == 192 && o[1] == 168)
        || (o[0] == 172 && (16..=31).contains(&o[1]))
        || (o[0] == 100 && (64..=127).contains(&o[1])) // CGNAT
        || o[0] >= 224)
}

/// netstat 외부 연결의 공인 IP. 게임서버 릴레이 감지용.
#[tauri::command]
fn foreign_ips() -> Vec<String> {
    let out = Command::new("netstat").arg("-n").output();
    let Ok(out) = out else {
        return vec![];
    };
    // netstat 출력은 cp949 조각이 섞일 수 있으나 IP 구간은 ASCII라 lossy 디코딩 안전.
    let text = String::from_utf8_lossy(&out.stdout);
    extract_public_ipv4(&text).into_iter().collect()
}

/// CS2 콘솔 로그(console.log, -condebug 필요)의 마지막 부분에서 공인 IP 추출.
/// 실제 접속 서버 IP를 담는 가장 정확한 소스. 로그·옵션 없으면 빈 벡터.
#[tauri::command]
fn cs2_log_ips() -> Vec<String> {
    let Some(path) = cs2_console_log_path() else {
        return vec![];
    };
    let Ok(data) = std::fs::read(&path) else {
        return vec![];
    };
    // 로그가 클 수 있으니 마지막 64KB만 본다.
    let tail = if data.len() > 65536 {
        &data[data.len() - 65536..]
    } else {
        &data[..]
    };
    let text = String::from_utf8_lossy(tail);
    // "connect"/"Server"/"SDR" 근처 줄만 — 잡음(업데이트 URL 등) 제거
    let mut ips = HashSet::new();
    for line in text.lines() {
        let l = line.to_lowercase();
        if l.contains("connect") || l.contains("server") || l.contains("sdr") || l.contains("relay") {
            ips.extend(extract_public_ipv4(line));
        }
    }
    ips.into_iter().collect()
}

/// 기본 브라우저로 URL 열기 (문제 신고 → GitHub 이슈). Windows `start`.
#[tauri::command]
fn open_url(url: String) {
    // http(s)만 허용 — 임의 명령 주입 방지
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return;
    }
    #[cfg(windows)]
    {
        let _ = Command::new("cmd").args(["/C", "start", "", &url]).spawn();
    }
    #[cfg(not(windows))]
    {
        let _ = Command::new("xdg-open").arg(&url).spawn();
    }
}

/// Steam 라이브러리에서 CS2 console.log 경로 추정.
/// 기본 Steam 경로만 시도 — 못 찾으면 None (감지는 netstat로 폴백).
fn cs2_console_log_path() -> Option<PathBuf> {
    // 흔한 경로들
    let candidates = [
        r"C:\Program Files (x86)\Steam\steamapps\common\Counter-Strike Global Offensive\game\csgo\console.log",
        r"C:\Program Files\Steam\steamapps\common\Counter-Strike Global Offensive\game\csgo\console.log",
    ];
    for c in candidates {
        let p = PathBuf::from(c);
        if p.exists() {
            return Some(p);
        }
    }
    None
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_http::init())
        .invoke_handler(tauri::generate_handler![
            is_cs2_running,
            foreign_ips,
            cs2_log_ips,
            open_url,
            qalog::append_qa,
            qalog::qa_log_location,
            qalog::read_qa
        ])
        .run(tauri::generate_context!())
        .expect("tauri 실행 실패");
}
