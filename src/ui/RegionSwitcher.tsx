import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import type { Region } from '../mudfish/models'
import { isPrimaryRegion } from '../mudfish/regions'
import { useSpring } from './motionPresets'

/**
 * 지역 프로필 선택 — 세그먼트형 필. "오늘 뭐 할래?"의 답.
 * 1군(FACEIT SG·홍콩·일본·상하이·싱가포르)만 항상 보이고, 나머지는 "다른 지역"으로 접는다.
 * 현재 활성 지역은 채워진 필로 표시. 탭하면 그 지역으로 전환한다.
 */
export function RegionSwitcher({
  regions,
  currentRid,
  locked,
  busyRid,
  onSelect,
}: {
  regions: Region[]
  currentRid: number | null
  locked: boolean
  /** 전환 진행 중인 rid (스피너 표시) */
  busyRid: number | null
  onSelect: (rid: number) => void
}) {
  const spring = useSpring()
  const [expanded, setExpanded] = useState(false)
  if (!regions.length) return null

  // 1군 + 현재 지역(2군이어도)은 항상 보인다. 나머지는 접힘.
  const primary = regions.filter((r) => isPrimaryRegion(r.name) || r.rid === currentRid)
  const rest = regions.filter((r) => !isPrimaryRegion(r.name) && r.rid !== currentRid)

  const Pill = (r: Region) => {
    const active = r.rid === currentRid
    const busy = r.rid === busyRid
    return (
      <motion.button
        key={r.rid}
        className={`region-pill ${active ? 'region-pill--active' : ''} region-pill--${r.kind}`}
        role="tab"
        aria-selected={active}
        disabled={locked || busy}
        onClick={() => !active && onSelect(r.rid)}
        whileTap={locked || active ? undefined : { scale: 0.96 }}
        transition={spring}
        layout
      >
        {active && (
          <motion.span className="region-pill__bg" layoutId="region-active-bg" transition={spring} aria-hidden />
        )}
        <span className="region-pill__label">{r.label}</span>
        {busy && <span className="spinner spinner--sm" aria-hidden />}
      </motion.button>
    )
  }

  return (
    <div className="regions" role="tablist" aria-label="지역 프로필">
      {primary.map(Pill)}
      {rest.length > 0 && (
        <button
          className="region-pill region-pill--more"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
        >
          {expanded ? '접기' : `다른 지역 ${rest.length}`}
        </button>
      )}
      <AnimatePresence>
        {expanded &&
          rest.map((r) => (
            <motion.div
              key={r.rid}
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              transition={spring}
              style={{ display: 'contents' }}
            >
              {Pill(r)}
            </motion.div>
          ))}
      </AnimatePresence>
    </div>
  )
}
