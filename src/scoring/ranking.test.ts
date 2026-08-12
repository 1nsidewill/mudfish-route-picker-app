import { describe, expect, it } from 'vitest'
import type { RouteCandidate } from '../mudfish/models'
import { costLabel, rank, recommend } from './ranking'
import { scaleNormalize, scoreAll, PRESETS } from './score'

/** 테스트용 후보 생성 헬퍼 */
function cand(
  id: string,
  m: { rtt: number; jitter: number; loss?: number; samples?: number; cost?: number },
): RouteCandidate {
  return {
    id,
    nodes: [],
    metrics: {
      avgRttMs: m.rtt,
      jitterMs: m.jitter,
      packetLossPct: m.loss ?? 0,
      samples: m.samples ?? 40,
    },
    costScore: m.cost ?? 3,
  }
}

describe('scaleNormalize', () => {
  it('최솟값 기준, 도메인 스케일로 나눈다', () => {
    expect(scaleNormalize([70, 75, 80], 10)).toEqual([0, 0.5, 1])
  })

  it('스케일을 넘는 차이는 1로 클램프한다', () => {
    expect(scaleNormalize([70, 95], 10)).toEqual([0, 1])
  })

  it('미세한 차이는 미세하게 남는다 — 풀스케일로 증폭되지 않는다', () => {
    const [a, b] = scaleNormalize([71.6, 73.2], 10)
    expect(a).toBe(0)
    expect(b).toBeCloseTo(0.16, 5)
  })

  it('전부 같은 값이면 전부 0 — NaN이 나오면 안 된다', () => {
    const out = scaleNormalize([72, 72, 72], 10)
    expect(out).toEqual([0, 0, 0])
    expect(out.every(Number.isFinite)).toBe(true)
  })

  it('빈 배열은 빈 배열', () => {
    expect(scaleNormalize([], 10)).toEqual([])
  })
})

describe('손실 패널티 (§5: 손실률이 0보다 크면 큰 패널티)', () => {
  it('다른 조건이 같으면 손실 있는 후보가 모든 프리셋에서 뒤로 간다', () => {
    const clean = cand('clean', { rtt: 71, jitter: 1 })
    const lossy = cand('lossy', { rtt: 71, jitter: 1, loss: 0.5 })
    for (const preset of ['stability', 'lowping', 'budget'] as const) {
      const ranked = rank([clean, lossy], preset)
      expect(ranked[0].candidate.id).toBe('clean')
      expect(ranked[1].flags.hasLoss).toBe(true)
    }
  })

  it('RTT가 조금 좋아도 손실이 있으면 안정성에서 진다', () => {
    const fastButLossy = cand('fast-lossy', { rtt: 69.5, jitter: 1, loss: 0.4 })
    const stable = cand('stable', { rtt: 71.6, jitter: 0.9 })
    const ranked = rank([fastButLossy, stable], 'stability')
    expect(ranked[0].candidate.id).toBe('stable')
  })
})

describe('지터 이상치 규칙 (§5: RTT 1ms 낮아도 지터 높으면 안정성 제외 가능)', () => {
  // 명세 §4 예시 수치 그대로: 저핑 후보(70.9ms/1.8ms) vs 안정 후보(71.6ms/0.7ms)
  const lowPing = cand('low-ping', { rtt: 70.9, jitter: 1.8 })
  const stable = cand('stable', { rtt: 71.6, jitter: 0.7 })
  const mid = cand('mid', { rtt: 73.2, jitter: 0.8 })

  it('안정성 추천은 RTT보다 지터를 우선한다', () => {
    const rec = recommend([lowPing, stable, mid])
    expect(rec.stability?.candidate.id).toBe('stable')
    expect(rec.lowping?.candidate.id).toBe('low-ping')
  })

  it('지터 이상치는 점수와 무관하게 안정성 순위 뒤로 간다', () => {
    // jitter 3.4 = 중앙값(0.8)의 2배 이상 + 1ms 이상 초과 → outlier
    const outlier = cand('outlier', { rtt: 68.0, jitter: 3.4 })
    const ranked = rank([outlier, stable, mid], 'stability')
    expect(ranked[0].flags.jitterOutlier).toBe(false)
    expect(ranked[ranked.length - 1].candidate.id).toBe('outlier')
    expect(ranked[ranked.length - 1].flags.jitterOutlier).toBe(true)
  })

  it('저핑 프리셋에서는 제외 규칙이 적용되지 않는다', () => {
    const outlier = cand('outlier', { rtt: 65.0, jitter: 3.4 })
    const ranked = rank([outlier, stable, mid], 'lowping')
    expect(ranked[0].candidate.id).toBe('outlier')
  })
})

describe('측정 부족 라벨 (§5)', () => {
  it('표본 수가 MIN_SAMPLES 미만이면 lowSamples 플래그', () => {
    const few = cand('few', { rtt: 70, jitter: 0.5, samples: 7 })
    const enough = cand('enough', { rtt: 71, jitter: 0.6, samples: 42 })
    const ranked = rank([few, enough], 'stability')
    const fewScored = ranked.find((r) => r.candidate.id === 'few')!
    expect(fewScored.flags.lowSamples).toBe(true)
    expect(ranked.find((r) => r.candidate.id === 'enough')!.flags.lowSamples).toBe(false)
  })
})

describe('비용 프리셋과 비용 라벨', () => {
  it('성능이 비슷하면 비용 절약 프리셋은 싼 세트를 고른다', () => {
    const cheap = cand('cheap', { rtt: 73.2, jitter: 0.8, cost: 2 })
    const pricey = cand('pricey', { rtt: 71.6, jitter: 0.7, cost: 3.5 })
    const rec = recommend([cheap, pricey])
    expect(rec.budget?.candidate.id).toBe('cheap')
    // 반대로 안정성 프리셋에서는 성능 좋은 쪽
    expect(rec.stability?.candidate.id).toBe('pricey')
  })

  it('costLabel은 후보 집합 내 상대 위치를 말한다', () => {
    const a = cand('a', { rtt: 70, jitter: 1, cost: 2 })
    const b = cand('b', { rtt: 70, jitter: 1, cost: 3 })
    const c = cand('c', { rtt: 70, jitter: 1, cost: 4 })
    expect(costLabel(a, [a, b, c])).toBe('낮음')
    expect(costLabel(b, [a, b, c])).toBe('보통')
    expect(costLabel(c, [a, b, c])).toBe('높음')
    // 전부 같으면 보통
    expect(costLabel(a, [a, a])).toBe('보통')
  })
})

describe('scoreAll 가중치 합성', () => {
  it('명세 기본 가중치(0.45/0.35/0.15/0.05)가 그대로 반영된다', () => {
    const worst = cand('worst', { rtt: 80, jitter: 2, loss: 0, cost: 4 })
    const best = cand('best', { rtt: 70, jitter: 1, loss: 0, cost: 2 })
    const scores = scoreAll([worst, best], PRESETS.stability.weights)
    // worst: rtt (10/10=1)*0.45 + jitter (1/10=0.1)*0.35 + loss 0 + cost (2/2=1)*0.05
    //      = 0.45 + 0.035 + 0.05 = 0.535
    expect(scores[0]).toBeCloseTo(0.535, 5)
    expect(scores[1]).toBeCloseTo(0, 5)
  })
})

describe('빈 입력', () => {
  it('후보가 없으면 rank는 빈 배열, recommend는 null', () => {
    expect(rank([], 'stability')).toEqual([])
    const rec = recommend([])
    expect(rec.stability).toBeNull()
    expect(rec.lowping).toBeNull()
    expect(rec.budget).toBeNull()
  })

  it('후보가 하나면 그 후보가 모든 프리셋의 추천이다', () => {
    const only = cand('only', { rtt: 71, jitter: 1 })
    const rec = recommend([only])
    expect(rec.stability?.candidate.id).toBe('only')
    expect(rec.lowping?.candidate.id).toBe('only')
    expect(rec.budget?.candidate.id).toBe('only')
  })
})
