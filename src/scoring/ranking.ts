import type { RouteCandidate } from '../mudfish/models'
import {
  JITTER_OUTLIER_MIN_GAP_MS,
  JITTER_OUTLIER_RATIO,
  MIN_SAMPLES,
  PRESETS,
  median,
  scoreAll,
  type PresetKey,
} from './score'

export interface CandidateFlags {
  /** 표본 수 부족 → "측정 부족" 라벨 (§5) */
  lowSamples: boolean
  /** 패킷 손실 존재 */
  hasLoss: boolean
  /** 지터 이상치 → 안정성 추천에서 제외 (§5) */
  jitterOutlier: boolean
}

export interface ScoredCandidate {
  candidate: RouteCandidate
  score: number
  flags: CandidateFlags
}

export function flagsFor(c: RouteCandidate, jitterMedian: number): CandidateFlags {
  return {
    lowSamples: c.metrics.samples < MIN_SAMPLES,
    hasLoss: c.metrics.packetLossPct > 0,
    jitterOutlier:
      c.metrics.jitterMs >= jitterMedian * JITTER_OUTLIER_RATIO &&
      c.metrics.jitterMs - jitterMedian >= JITTER_OUTLIER_MIN_GAP_MS,
  }
}

/** 프리셋 기준으로 후보 정렬 (좋은 것부터). 점수는 후보 집합 내 상대값이다. */
export function rank(candidates: RouteCandidate[], preset: PresetKey): ScoredCandidate[] {
  if (candidates.length === 0) return []
  const scores = scoreAll(candidates, PRESETS[preset].weights)
  const jitterMedian = median(candidates.map((c) => c.metrics.jitterMs))

  const scored = candidates.map((candidate, i) => ({
    candidate,
    score: scores[i],
    flags: flagsFor(candidate, jitterMedian),
  }))

  return scored.sort((a, b) => {
    // 안정성 프리셋: 지터 이상치는 점수와 무관하게 뒤로 (§5 제외 규칙)
    if (preset === 'stability' && a.flags.jitterOutlier !== b.flags.jitterOutlier) {
      return a.flags.jitterOutlier ? 1 : -1
    }
    return a.score - b.score
  })
}

/** 프리셋별 1순위. 표시용 — 후보가 없으면 null */
export function recommend(
  candidates: RouteCandidate[],
): Record<PresetKey, ScoredCandidate | null> {
  const presets: PresetKey[] = ['stability', 'lowping', 'budget']
  const out = {} as Record<PresetKey, ScoredCandidate | null>
  for (const p of presets) {
    out[p] = rank(candidates, p)[0] ?? null
  }
  return out
}

/** 후보 집합 내 상대 비용 라벨 (§4 "예상 비용: 보통") */
export function costLabel(c: RouteCandidate, all: RouteCandidate[]): '낮음' | '보통' | '높음' {
  const costs = all.map((x) => x.costScore)
  const min = Math.min(...costs)
  const max = Math.max(...costs)
  if (max === min) return '보통'
  const t = (c.costScore - min) / (max - min)
  if (t < 1 / 3) return '낮음'
  if (t < 2 / 3) return '보통'
  return '높음'
}
