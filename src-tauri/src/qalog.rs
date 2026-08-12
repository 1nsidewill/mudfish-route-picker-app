//! QA 로거 — 베타 기간 자체 모니터링.
//!
//! 프론트가 이벤트(프로필 전환/핑 샘플/자동 감지/에러)를 append_qa로 넘기면
//! %APPDATA%/mudfish-route-picker/qa-log.jsonl 에 한 줄씩 쌓는다.
//! 토요일 QA 재개 때 이 파일을 읽어 분석한다. 개인정보는 안 넣는다(프론트 책임).

use std::fs::{create_dir_all, OpenOptions};
use std::io::Write;
use std::path::PathBuf;

fn qa_log_path() -> Option<PathBuf> {
    // %APPDATA%\mudfish-route-picker\qa-log.jsonl
    let base = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .or_else(|| dirs_home().map(|h| h.join(".config")))?;
    let dir = base.join("mudfish-route-picker");
    create_dir_all(&dir).ok()?;
    Some(dir.join("qa-log.jsonl"))
}

fn dirs_home() -> Option<PathBuf> {
    std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(PathBuf::from)
}

/// JSON 한 줄을 QA 로그에 append. 프론트가 line을 JSON 문자열로 만들어 넘긴다.
#[tauri::command]
pub fn append_qa(line: String) {
    let Some(path) = qa_log_path() else { return };
    if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(&path) {
        let _ = writeln!(f, "{}", line.trim_end());
    }
}

/// QA 로그 파일 경로 (UI에서 "로그 위치 열기"용)
#[tauri::command]
pub fn qa_log_location() -> Option<String> {
    qa_log_path().map(|p| p.to_string_lossy().into_owned())
}

/// QA 로그 전체 읽기 (토요일 분석용). 없으면 빈 문자열.
#[tauri::command]
pub fn read_qa() -> String {
    qa_log_path()
        .and_then(|p| std::fs::read_to_string(p).ok())
        .unwrap_or_default()
}
