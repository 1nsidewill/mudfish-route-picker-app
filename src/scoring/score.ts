import type { RouteCandidate } from '../mudfish/models'

/**
 * 추천 점수화 — 명세 §5 그대로.
 * 점수는 낮을수록 좋다. 절대값이 아니라 "현재 후보들 사이에서의 상대 순위"만 의미 있다.
 */

export type PresetKey = 'stability' | 'lowping' | 'budget'

export interface Weights {
  rtt: number
  jitter: number
  loss: number
  cost: number
}

export const PRESETS: Record<PresetKey, { label: string; tagline: string; weights: Weights }> = {
  // 명세 §5 기본값
  stability: {
    label: '안정성 추천',
    tagline: '지터·손실 최소. 기본값',
    weights: { rtt: 0.45, jitter: 0.35, loss: 0.15, cost: 0.05 },
  },
  lowping: {
    label: '저핑 추천',
    tagline: 'RTT 최우선',
    weights: { rtt: 0.7, jitter: 0.15, loss: 0.1, cost: 0.05 },
  },
  budget: {
    label: '비용 절약',
    tagline: '크레딧 소모 최소',
    weights: { rtt: 0.3, jitter: 0.2, loss: 0.1, cost: 0.4 },
  },
}

/** 이보다 표본이 적으면 "측정 부족" 라벨 (§5) */
export const MIN_SAMPLES = 10

/**
 * 손실률 패널티 — "손실률이 0보다 크면 큰 패널티" (§5).
 * 정규화 점수(0~1 스케일)에 손실 1%p당 0.5를 더한다.
 * 0.2% 손실이면 +0.1 — 정규화 가중 합의 상당 부분을 상쇄할 만큼 크다.
 */
export const LOSS_PENALTY_PER_PCT = 0.5

/**
 * 안정성 추천에서 지터 이상치 제외 규칙 (§5):
 * "RTT가 1ms 낮아도 지터가 유의미하게 높으면 안정성 추천에서 제외 가능"
 * 판정: 지터가 중앙값의 2배 이상 AND 중앙값보다 1ms 이상 높음.
 */
export const JITTER_OUTLIER_RATIO = 2.0
export const JITTER_OUTLIER_MIN_GAP_MS = 1.0

/**
 * 정규화 스케일 — "이만큼 차이나면 완전히 다른 체급"의 기준값.
 *
 * 순수 min-max는 쓰지 않는다: 후보가 2~3개뿐일 때 1.6ms 같은 미세한 차이도
 * 0→1 풀스케일로 증폭돼 "성능이 비슷하면 싼 세트"(비용 프리셋) 같은
 * 판단이 불가능해진다. 대신 후보 중 최솟값을 0점 기준으로 잡고,
 * 도메인 스케일로 나눠 [0,1]에 클램프한다 — 차이의 '크기'가 보존된다.
 *
 * RTT와 지터는 같은 ms 스케일을 쓴다. 그래야 가중치(0.45 vs 0.35 등)가
 * 곧 "RTT 1ms와 지터 1ms 중 무엇을 더 아끼는가"라는 의미가 된다.
 * 명세 §4 예시(70.9/1.8 vs 71.6/0.7)에서 안정성→후자, 저핑→전자가
 * 나오는 것도 이 성질 덕분이다.
 */
export const SCALE = {
  rttMs: 10, // 10ms 차이 = 완전히 다른 체급
  jitterMs: 10, // RTT와 동일 스케일 (위 설명)
  lossPct: 2, // 손실 2%p면 최악으로 클램프 (별도 패널티도 있음)
  cost: 2, // 배수 합 2 차이 = 완전히 다른 비용 체급
} as const

/** 후보 최솟값 기준 도메인 스케일 정규화 → [0,1] 클램프 */
export function scaleNormalize(values: number[], scale: number): number[] {
  if (values.length === 0) return []
  const min = Math.min(...values)
  return values.map((v) => Math.min(1, Math.max(0, (v - min) / scale)))
}

export function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

/**
 * 후보 전체를 한 번에 점수화한다.
 * (정규화가 후보 집합 기준이므로 후보 하나만 따로 점수화하는 건 의미가 없다)
 */
export function scoreAll(candidates: RouteCandidate[], weights: Weights): number[] {
  const rtt = scaleNormalize(candidates.map((c) => c.metrics.avgRttMs), SCALE.rttMs)
  const jitter = scaleNormalize(candidates.map((c) => c.metrics.jitterMs), SCALE.jitterMs)
  const loss = scaleNormalize(candidates.map((c) => c.metrics.packetLossPct), SCALE.lossPct)
  const cost = scaleNormalize(candidates.map((c) => c.costScore), SCALE.cost)

  return candidates.map((c, i) => {
    const base =
      rtt[i] * weights.rtt + jitter[i] * weights.jitter + loss[i] * weights.loss + cost[i] * weights.cost
    // 정규화와 별개로, 손실은 존재 자체가 감점 (§5 규칙)
    const lossPenalty = c.metrics.packetLossPct > 0 ? c.metrics.packetLossPct * LOSS_PENALTY_PER_PCT : 0
    return base + lossPenalty
  })
}
