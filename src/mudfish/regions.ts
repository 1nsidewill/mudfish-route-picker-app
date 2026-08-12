import type { Region } from './models'

/**
 * 미꾸라지 목적지 이름 → 한국어 짧은 라벨 + 분류.
 * 실측된 destination.location 문자열 기준 (docs §7, §13).
 * 매칭 안 되면 원문을 그대로 라벨로 쓴다 — 목록에서 사라지지 않게.
 */

export function regionKind(location: string): Region['kind'] {
  if (/faceit/i.test(location)) return 'faceit'
  // 사설 서버(중국 사설 등)는 괄호 안에 사업자명이 붙는 경향. 단순화: faceit 외 괄호+대시는 private로.
  if (/wanmei|5eplay|indovirtue|ransomit|lightnode/i.test(location)) return 'private'
  return 'official'
}

/** 한국 유저가 주로 쓰는 목적지의 짧은 라벨 */
const LABELS: [RegExp, string][] = [
  [/singapore.*faceit/i, 'FACEIT 싱가포르'],
  [/france.*faceit/i, 'FACEIT 프랑스'],
  [/germany.*faceit/i, 'FACEIT 독일'],
  [/istanbul.*faceit/i, 'FACEIT 이스탄불'],
  [/netherlands.*faceit/i, 'FACEIT 네덜란드'],
  [/sweden.*faceit/i, 'FACEIT 스웨덴'],
  [/dallas.*faceit/i, 'FACEIT 댈러스'],
  [/chicago.*faceit/i, 'FACEIT 시카고'],
  [/virginia.*faceit/i, 'FACEIT 버지니아'],
  [/los angeles.*faceit/i, 'FACEIT LA'],
  [/^hong kong$/i, '홍콩'],
  [/^japan$/i, '일본'],
  [/^singapore$/i, '싱가포르'],
  [/china.*shanghai|shanghai/i, '중국 상하이'],
  [/wanmei.*north/i, '중국 (완미 북부)'],
  [/wanmei.*south(?!west)/i, '중국 (완미 남부)'],
  [/wanmei.*southwest/i, '중국 (완미 남서)'],
  [/hangzhou.*5eplay/i, '중국 (항저우 5E)'],
  [/^japan$/i, '일본'],
  [/hong kong/i, '홍콩'],
  [/^sydney$/i, '시드니'],
  [/frankfurt/i, '프랑크푸르트'],
  [/^middle east$/i, '중동'],
]

export function regionLabel(location: string): string {
  for (const [re, label] of LABELS) if (re.test(location)) return label
  // "US, California" → "US 캘리포니아" 정도로만 정리, 매칭 없으면 원문
  return location
}

/**
 * 한국 CS2 유저에게 의미 있는 1군 지역 (핑 밴드 안에 잡히는 곳).
 * 이 순서로 정렬되고, 나머지는 "다른 지역"으로 접힌다. (Apple §16.6: 흔한 경로 먼저)
 */
const PRIMARY = [
  /singapore.*faceit/i, // 친구랑 FACEIT
  /^hong kong$/i,
  /^japan$/i,
  /china,?\s*shanghai/i,
  /^singapore$/i,
]

/** 1군 지역인가 (필로 항상 보임) */
export function isPrimaryRegion(name: string): boolean {
  return PRIMARY.some((re) => re.test(name))
}

export function sortRegions(regions: Region[]): Region[] {
  const score = (r: Region) => {
    const i = PRIMARY.findIndex((re) => re.test(r.name))
    if (i >= 0) return i // 1군: 우선순위 순
    if (r.current) return PRIMARY.length // 현재 지역이 2군이면 1군 바로 뒤
    if (r.kind === 'faceit') return PRIMARY.length + 1 // FACEIT은 그다음
    return PRIMARY.length + 2
  }
  return [...regions].sort((a, b) => {
    const d = score(a) - score(b)
    return d !== 0 ? d : a.name.localeCompare(b.name)
  })
}
