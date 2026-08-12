import { AnimatePresence, motion } from 'motion/react'
import type { DetectResult, RegionPing } from '../mudfish/client'
import type { Region } from '../mudfish/models'
import { useSpring } from './motionPresets'

export interface AutoLogEntry {
  at: number
  text: string
  kind: 'switch' | 'pending' | 'info'
}

/**
 * 자동 모드 패널 — "그냥 켜두면 알아서".
 * 붙은 게임서버 지역을 감지해서 프로필을 자동으로 맞춘다 (판 사이에만, 안전).
 * 감지가 안 되는 환경(브라우저/로그 없음)에선 라이브 핑 보드로 수동 판단을 돕는다.
 */
export function AutoPanel({
  on,
  onToggle,
  supported,
  detection,
  gameActive,
  log,
  pings,
  regions,
  currentRid,
}: {
  on: boolean
  onToggle: (v: boolean) => void
  /** 이 환경에서 서버 감지가 되는가 (Tauri) */
  supported: boolean
  detection: DetectResult | null
  gameActive: boolean
  log: AutoLogEntry[]
  pings: RegionPing[]
  regions: Region[]
  currentRid: number | null
}) {
  const spring = useSpring()
  const det = detection?.detection

  return (
    <section className="auto">
      <div className="auto__head">
        <div>
          <div className="auto__title">자동 모드</div>
          <div className="auto__sub">
            붙은 서버를 감지해 프로필을 알아서 맞춰요 · 판 사이에만 전환
          </div>
        </div>
        <button
          className={`toggle ${on ? 'toggle--on' : ''}`}
          role="switch"
          aria-checked={on}
          onClick={() => onToggle(!on)}
        >
          <motion.span className="toggle__knob" layout transition={spring} />
        </button>
      </div>

      {on && (
        <motion.div
          className="auto__body"
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          transition={spring}
        >
          {/* 감지 상태 — 인과(§13): 무엇이 감지됐고 무엇을 했나 */}
          <div className="auto__detect">
            {!supported ? (
              <span className="auto__detect-muted">
                이 환경에선 서버 감지가 안 돼요 (데스크톱 앱에서 동작). 아래 핑 보드로 직접 골라요.
              </span>
            ) : det?.code ? (
              <span>
                감지: <strong>{det.label} 서버</strong>
                {gameActive && <span className="badge badge--muted">매치 중 · 판 끝나면 전환</span>}
              </span>
            ) : det?.homeOnly ? (
              <span className="auto__detect-muted">국내 서버이거나 대기 중 — 전환 안 함</span>
            ) : (
              <span className="auto__detect-muted">서버 감지 대기 중…</span>
            )}
          </div>

          {/* 라이브 핑 보드 — 프로필 전환 없이 전 지역 실시간 핑 */}
          {pings.length > 0 && (
            <div className="pingboard">
              {regions
                .map((r) => ({ r, p: pings.find((x) => x.rid === r.rid)?.ms }))
                .filter((x) => x.p != null)
                .sort((a, b) => (a.p ?? 999) - (b.p ?? 999))
                .slice(0, 6)
                .map(({ r, p }) => {
                  const isCurrent = r.rid === currentRid
                  const isDetected = det?.rid === r.rid
                  const tone = (p ?? 999) <= 80 ? 'good' : (p ?? 999) <= 120 ? 'warn' : 'bad'
                  return (
                    <div
                      key={r.rid}
                      className={`pingboard__row ${isCurrent ? 'pingboard__row--current' : ''}`}
                    >
                      <span className="pingboard__label">
                        {r.label}
                        {isDetected && <span className="pingboard__tag">감지됨</span>}
                        {isCurrent && <span className="pingboard__tag pingboard__tag--cur">현재</span>}
                      </span>
                      <span className={`pingboard__ms pingboard__ms--${tone}`}>{Math.round(p ?? 0)}ms</span>
                    </div>
                  )
                })}
            </div>
          )}

          {/* 동작 로그 */}
          {log.length > 0 && (
            <ul className="auto__log">
              <AnimatePresence initial={false}>
                {log.slice(0, 4).map((e) => (
                  <motion.li
                    key={e.at}
                    className={`auto__log-item auto__log-item--${e.kind}`}
                    initial={{ opacity: 0, x: -8 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0 }}
                    transition={spring}
                  >
                    <span className="auto__log-time">{fmtClock(e.at)}</span>
                    {e.text}
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
          )}
        </motion.div>
      )}
    </section>
  )
}

function fmtClock(ms: number): string {
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
