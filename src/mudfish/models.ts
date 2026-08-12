/**
 * 앱 도메인 모델.
 *
 * 주의: 이건 미꾸라지 API의 응답 형태가 아니다.
 * Phase 0 실측 후 만들어질 실제 클라이언트가 API 응답을 → 이 모델로 변환한다.
 * UI와 추천 알고리즘은 이 모델만 안다. API가 바뀌어도 변환 계층만 고치면 된다.
 */

export type MultipathMode = 'auto' | 'custom' | 'off'

export interface MudfishItem {
  id: string
  name: string // 대시보드 표기 그대로 (예: "CS2 (FACEIT)")
  kind: 'cs2' | 'cs2-faceit' | 'other'
  active: boolean
  multipath: MultipathMode
  /** 앱이 마지막으로 적용한 프로필 라벨 (예: "Singapore Stable") */
  profileLabel?: string
}

export interface NodeInfo {
  id: string
  name: string
  region: string // 예: "Singapore"
  /** 크레딧 소모 배수. 미꾸라지가 제공할 때만. 기본 1 */
  costMultiplier: number
}

/** 한 후보(노드 세트)의 측정 요약 — 추천 알고리즘(§5)의 입력 */
export interface NodeSetMetrics {
  avgRttMs: number
  /** RTT 표준편차 또는 지터 */
  jitterMs: number
  /** 0~100 (%) */
  packetLossPct: number
  samples: number
  /** 0~1. 제공될 때만 */
  congestion?: number
}

export interface RouteCandidate {
  id: string
  nodes: NodeInfo[]
  metrics: NodeSetMetrics
  /** 상대 비용 — 노드 수 × 배수 합. 절대값이 아니라 후보 간 비교용 */
  costScore: number
}

export interface Measurement {
  measuredAt: string // ISO 8601
  /** 'KT', 'LG U+' 등. 대시보드가 알려줄 때만 — 모르면 null */
  ispLabel: string | null
  candidates: RouteCandidate[]
}

/**
 * 지역 프로필 — 미꾸라지 아이템의 목적지(destination).
 * 이걸 고르면 "어느 지역 서버를 기준으로 릴레이를 최적화할지"가 정해진다 (실측 §13).
 */
export interface Region {
  rid: number
  name: string // "Hong Kong", "Asia (Singapore - Faceit)" 등 표기 그대로
  /** 표시용 짧은 라벨 ("홍콩", "FACEIT 싱가포르") */
  label: string
  kind: 'official' | 'faceit' | 'private'
  /** 지금 활성 목적지인가 */
  current: boolean
}

export interface AppStatus {
  launcherRunning: boolean
  mudfishConnected: boolean
  items: MudfishItem[]
  cs2Running: boolean
  /** 현재 목적지 지역 이름 (없으면 null) */
  currentRegionName: string | null
  /** 현재 실제 사용 중인 경로의 체감 RTT (ms). 측정값 없으면 null */
  livePingMs: number | null
  /** 잔여 크레딧 (KRW). 모르면 null */
  creditsKrw: number | null
}

/** Apply 진행 단계 — UI의 진행 표시와 1:1 */
export type ApplyStage = 'saving' | 'verifying-connection' | 'confirming-profile'

export interface ApplyProgress {
  stage: ApplyStage
  message: string
}

export interface ApplyResult {
  ok: boolean
  appliedCandidateId?: string
  profileLabel?: string
  error?: string
  /** 실패 시 기존 프로필이 보존되었는가 (§9 성공 기준) */
  rolledBack?: boolean
}
