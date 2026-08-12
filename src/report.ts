import { invokeCmd, isTauri } from './platform'
import type { AppStatus } from './mudfish/models'

/**
 * 문제 신고 — 유저가 "안 돼요"만 해도 추적 가능하게.
 *
 * 원칙(프라이버시): 자동 전송 없음. 유저가 **보고 동의**한 것만 나간다.
 *  - "문제 신고": 버전·OS가 채워진 GitHub 이슈 템플릿을 연다 (재현 단계는 유저가 씀).
 *  - "진단 복사": 최근 QA 로그 요약을 클립보드에 — 유저가 원하면 이슈/디시에 붙여넣기.
 * IP 전문·JWT·계정은 애초에 로그에 없다 (qalog가 마스킹).
 */

export const REPO = '1nsidewill/mudfish-route-picker-app'
export const APP_VERSION = '0.1.0-beta'

/** 진단 요약 텍스트 — 버전/OS/미꾸라지상태 + 최근 QA 로그 tail */
export async function buildDiagnostics(status: AppStatus | null): Promise<string> {
  const lines: string[] = []
  lines.push(`앱: mudfish-route-picker ${APP_VERSION} (${isTauri ? 'desktop' : 'browser'})`)
  lines.push(`OS: ${navigator.userAgent}`)
  lines.push(
    `미꾸라지: 연결=${status?.mudfishConnected ? 'Y' : 'N'} / 지역=${status?.currentRegionName ?? '-'} / 핑=${status?.livePingMs ?? '-'}ms / CS2=${status?.cs2Running ? 'Y' : 'N'}`,
  )

  // 최근 QA 로그 (Tauri=파일 tail, 브라우저=localStorage)
  const tail = await recentLog(25)
  if (tail.length) {
    lines.push('', '--- 최근 로그 (25줄) ---', ...tail)
  }
  return lines.join('\n')
}

async function recentLog(n: number): Promise<string[]> {
  if (isTauri) {
    const all = (await invokeCmd<string>('read_qa')) ?? ''
    return all.trim().split('\n').filter(Boolean).slice(-n)
  }
  try {
    const arr = JSON.parse(localStorage.getItem('mrp:qa') ?? '[]') as string[]
    return arr.slice(-n)
  } catch {
    return []
  }
}

/** GitHub 이슈 새 창 (버전·OS 프리필). 재현 단계는 유저가 채운다. */
export async function reportIssue(status: AppStatus | null): Promise<void> {
  const title = `[버그] `
  const body = [
    '## 무슨 일이 있었나요',
    '(여기에 적어주세요 — 뭘 하려다 뭐가 안 됐는지)',
    '',
    '## 재현 순서',
    '1. ',
    '2. ',
    '',
    '## 환경 (자동)',
    '```',
    `앱: mudfish-route-picker ${APP_VERSION} (${isTauri ? 'desktop' : 'browser'})`,
    `OS: ${navigator.userAgent}`,
    `미꾸라지: 연결=${status?.mudfishConnected ? 'Y' : 'N'} / 지역=${status?.currentRegionName ?? '-'} / 핑=${status?.livePingMs ?? '-'}ms`,
    '```',
    '',
    '> 💡 "진단 복사" 버튼으로 최근 로그를 복사해서 아래에 붙여넣으면 추적이 빨라요.',
  ].join('\n')

  const url = `https://github.com/${REPO}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`
  if (isTauri) {
    await invokeCmd('open_url', { url })
  } else {
    window.open(url, '_blank', 'noopener')
  }
}

/** 진단 요약을 클립보드에 복사. 성공 여부 반환 */
export async function copyDiagnostics(status: AppStatus | null): Promise<boolean> {
  const text = await buildDiagnostics(status)
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}
