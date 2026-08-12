/**
 * 플랫폼 추상화 — 브라우저(개발) vs Tauri(데스크톱).
 *
 * 왜 필요한가: Tauri webview에서 브라우저 fetch로 127.0.0.1:8282나 api.mudfish.net을
 * 부르면 CORS/mixed-content로 막힌다. Tauri에서는 HTTP 플러그인(Rust 경유)으로 우회한다.
 * 개발 브라우저에서는 vite 프록시(/mud)로 우회한다.
 */

export const isTauri =
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

/**
 * 로컬 대시보드 베이스 URL.
 *  - Tauri: 직접 (플러그인이 CORS 우회)
 *  - 개발 브라우저: vite 프록시 /mud
 */
export const LOCAL_BASE = isTauri
  ? 'http://127.0.0.1:8282'
  : import.meta.env.DEV
    ? '/mud'
    : 'http://127.0.0.1:8282'

/**
 * fetch 어댑터. Tauri면 플러그인 fetch(Rust 경유), 아니면 브라우저 fetch.
 * 시그니처는 표준 fetch와 동일 — 호출부는 신경 쓰지 않는다.
 */
export async function httpFetch(input: string, init?: RequestInit): Promise<Response> {
  if (isTauri) {
    const { fetch: tauriFetch } = await import('@tauri-apps/plugin-http')
    return tauriFetch(input, init)
  }
  return fetch(input, init)
}

/** Tauri 커맨드 호출 (없으면 null 반환) */
export async function invokeCmd<T>(cmd: string, args?: Record<string, unknown>): Promise<T | null> {
  if (!isTauri) return null
  try {
    const { invoke } = await import('@tauri-apps/api/core')
    return await invoke<T>(cmd, args)
  } catch {
    return null
  }
}
