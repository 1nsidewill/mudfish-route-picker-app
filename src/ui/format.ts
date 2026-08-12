/** 표시용 포맷 헬퍼 — 숫자는 항상 한 자리 소수로 고정해 자리 흔들림을 막는다 */

export const fmtMs = (v: number) => v.toFixed(1)
export const fmtPct = (v: number) => v.toFixed(1)

export function fmtTime(iso: string): string {
  const d = new Date(iso)
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
}

/**
 * 노드명 축약 — 실제 미꾸라지 명명 규칙 대응.
 *  "SG Asia (Singapore - Amazon EC 2)" → "SG Amazon EC 2"  (국가코드 + 사업자)
 *  "Amazon (Singapore)"                → "Amazon"           (목데이터 형태)
 */
export function shortNodeName(name: string): string {
  const mud = /^([A-Z]{2})\s+\S+\s+\(([^)]+)\)$/.exec(name.trim())
  if (mud) {
    const inner = mud[2] // "Singapore - Amazon EC 2"
    const dash = inner.indexOf(' - ')
    return `${mud[1]} ${dash >= 0 ? inner.slice(dash + 3) : inner}`
  }
  return name.replace(/\s*\([^)]*\)\s*$/, '')
}
