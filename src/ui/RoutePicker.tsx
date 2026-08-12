import { motion } from 'motion/react'
import type { Measurement, RouteCandidate } from '../mudfish/models'
import { costLabel, rank, recommend, type ScoredCandidate } from '../scoring/ranking'
import { PRESETS, type PresetKey } from '../scoring/score'
import { fmtMs, fmtPct, fmtTime, shortNodeName } from './format'
import { useSpring } from './motionPresets'

interface Props {
  measurement: Measurement | null
  measuring: boolean
  locked: boolean // 게임 실행 중 or 연결 안 됨 → 선택/적용 잠금
  /** 현재 지역 라벨 (헤더 표시용) */
  regionLabel: string
  selectedId: string | null
  onSelect: (id: string) => void
  onRefresh: () => void
}

const PRESET_ORDER: PresetKey[] = ['stability', 'lowping', 'budget']

function Flags({ scored }: { scored: ScoredCandidate }) {
  return (
    <>
      {scored.flags.lowSamples && <span className="badge badge--warn">측정 부족</span>}
      {scored.flags.hasLoss && <span className="badge badge--danger">손실 있음</span>}
      {scored.flags.jitterOutlier && <span className="badge badge--muted">지터 높음</span>}
    </>
  )
}

function RecommendCard({
  label,
  tagline,
  scored,
  all,
  selected,
  locked,
  onSelect,
}: {
  label: string
  tagline: string
  scored: ScoredCandidate
  all: RouteCandidate[]
  selected: boolean
  locked: boolean
  onSelect: (id: string) => void
}) {
  const spring = useSpring()
  const { candidate } = scored
  const m = candidate.metrics

  return (
    <motion.button
      className="card"
      aria-pressed={selected}
      disabled={locked}
      onClick={() => onSelect(candidate.id)}
      whileTap={locked ? undefined : { scale: 0.98 }}
      transition={spring}
      layout
    >
      <div className="card__preset">
        <span className="card__preset-label">{label}</span>
        <Flags scored={scored} />
      </div>
      <div className="card__tagline">{tagline}</div>

      <div className="card__nodes">
        {candidate.nodes.map((n) => shortNodeName(n.name)).join(' → ')}
      </div>

      <dl className="metrics">
        <div className="metrics__row">
          <dt>평균 RTT</dt>
          <dd>
            {fmtMs(m.avgRttMs)}
            <span className="unit">ms</span>
          </dd>
        </div>
        <div className="metrics__row">
          <dt>지터</dt>
          <dd>
            {fmtMs(m.jitterMs)}
            <span className="unit">ms</span>
          </dd>
        </div>
        <div className="metrics__row">
          <dt>패킷 손실</dt>
          <dd>
            {fmtPct(m.packetLossPct)}
            <span className="unit">%</span>
          </dd>
        </div>
        <div className="metrics__row">
          <dt>예상 비용</dt>
          <dd>{costLabel(candidate, all)}</dd>
        </div>
      </dl>

      {selected && (
        <motion.span
          className="card__check"
          initial={{ scale: 0.5, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={spring}
          aria-hidden
        >
          <svg width="11" height="9" viewBox="0 0 11 9" fill="none">
            <path d="M1 4.5L4 7.5L10 1" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </motion.span>
      )}
    </motion.button>
  )
}

const PRESET_SHORT: Record<PresetKey, string> = { stability: '안정성', lowping: '저핑', budget: '비용' }

export function RoutePicker({
  measurement,
  measuring,
  locked,
  regionLabel,
  selectedId,
  onSelect,
  onRefresh,
}: Props) {
  const candidates = measurement?.candidates ?? []
  const recs = recommend(candidates)
  // 추천 카드에 이미 나온 후보도 전체 목록에는 그대로 둔다 — 순위 맥락이 보여야 하므로
  const allRanked = rank(candidates, 'stability')

  // 같은 경로가 여러 프리셋의 1위면 카드 하나로 합친다 (실데이터에서 흔함)
  const cardGroups: { key: string; presets: PresetKey[]; scored: ScoredCandidate }[] = []
  for (const preset of PRESET_ORDER) {
    const scored = recs[preset]
    if (!scored) continue
    const g = cardGroups.find((x) => x.key === scored.candidate.id)
    if (g) g.presets.push(preset)
    else cardGroups.push({ key: scored.candidate.id, presets: [preset], scored })
  }

  return (
    <section>
      <div className="header">
        <h2 className="header__title">{regionLabel} 추천 경로</h2>
        <div className="header__meta">
          <span>측정 {measurement ? fmtTime(measurement.measuredAt) : '—'}</span>
          <button className="btn btn--quiet" onClick={onRefresh} disabled={measuring}>
            {measuring ? '측정 중…' : '다시 측정'}
          </button>
        </div>
      </div>

      {candidates.length === 0 ? (
        <div className="empty">
          <h3>{measuring ? '측정 중…' : '측정 결과가 없어요'}</h3>
          <p>
            {measuring
              ? '현재 회선에서 후보 경로를 확인하고 있어요.'
              : '미꾸라지가 노드를 측정할 때까지 잠시 걸릴 수 있어요. 연결 상태를 확인하고 다시 시도해 주세요.'}
          </p>
          {!measuring && (
            <button className="btn btn--secondary" onClick={onRefresh}>
              다시 측정
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="cards">
            {cardGroups.map(({ key, presets, scored }) => (
              <RecommendCard
                key={key}
                label={
                  presets.length > 1
                    ? presets.map((p) => PRESET_SHORT[p]).join('·') + ' 추천'
                    : PRESETS[presets[0]].label
                }
                tagline={
                  presets.length === PRESET_ORDER.length
                    ? '모든 기준에서 1위'
                    : presets.length > 1
                      ? '여러 기준에서 1위'
                      : PRESETS[presets[0]].tagline
                }
                scored={scored}
                all={candidates}
                selected={selectedId === scored.candidate.id}
                locked={locked}
                onSelect={onSelect}
              />
            ))}
          </div>

          <details className="all-candidates">
            <summary>전체 후보 {allRanked.length}개 — 안정성 순</summary>
            <div className="rows">
              {allRanked.map((scored) => {
                const c = scored.candidate
                return (
                  <button
                    key={c.id}
                    className="row"
                    aria-pressed={selectedId === c.id}
                    disabled={locked}
                    onClick={() => onSelect(c.id)}
                  >
                    <span className="row__nodes">
                      {c.nodes.map((n) => shortNodeName(n.name)).join(' → ')}
                      <Flags scored={scored} />
                    </span>
                    <span className="row__metric">
                      {fmtMs(c.metrics.avgRttMs)} ms
                      <small>RTT</small>
                    </span>
                    <span className="row__metric">
                      {fmtMs(c.metrics.jitterMs)} ms
                      <small>지터</small>
                    </span>
                    <span className="row__metric">
                      {fmtPct(c.metrics.packetLossPct)} %
                      <small>손실</small>
                    </span>
                    <span className="row__metric">
                      {costLabel(c, candidates)}
                      <small>비용</small>
                    </span>
                  </button>
                )
              })}
            </div>
          </details>
        </>
      )}
    </section>
  )
}
