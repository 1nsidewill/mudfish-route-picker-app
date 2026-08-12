import { invokeCmd, isTauri } from './platform'

/**
 * QA 로거 — 베타 기간(목·금) 자체 모니터링.
 * 프로필 전환·핑·자동감지·에러를 한 줄 JSON으로 남긴다. 토요일 분석용.
 *
 * 저장:
 *  - Tauri: %APPDATA%/mudfish-route-picker/qa-log.jsonl (Rust append_qa)
 *  - 브라우저: localStorage 링버퍼 (개발 확인용)
 *
 * 개인정보 금지: IP 전문·JWT·계정 넣지 않는다. rid/지역/핑/시각만.
 */

export type QaType =
  | 'session'
  | 'ping'
  | 'switch' // 수동 프로필 전환
  | 'auto_switch'
  | 'auto_pending'
  | 'detect'
  | 'refresh'
  | 'repick' // "다른 경로로" 재선택
  | 'error'

const LS_KEY = 'mrp:qa'
const LS_MAX = 500

export function qa(type: QaType, data: Record<string, unknown> = {}): void {
  let line: string
  try {
    line = JSON.stringify({ t: Date.now(), type, ...sanitize(data) })
  } catch {
    return
  }
  if (isTauri) {
    void invokeCmd('append_qa', { line })
  } else {
    try {
      const arr = JSON.parse(localStorage.getItem(LS_KEY) ?? '[]') as string[]
      arr.push(line)
      localStorage.setItem(LS_KEY, JSON.stringify(arr.slice(-LS_MAX)))
    } catch {
      /* 무시 */
    }
  }
}

/** 값에서 IP 전문 같은 민감 문자열을 지운다 (프리픽스만 남김) */
function sanitize(data: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(data)) {
    if (typeof v === 'string' && /(\d{1,3}\.){3}\d{1,3}/.test(v)) {
      out[k] = v.replace(/(\d{1,3}\.\d{1,3}\.\d{1,3})\.\d{1,3}/g, '$1.x')
    } else {
      out[k] = v
    }
  }
  return out
}

/** QA 로그 파일 경로 (UI 표시용). 브라우저면 null */
export async function qaLocation(): Promise<string | null> {
  return (await invokeCmd<string>('qa_log_location')) ?? null
}
