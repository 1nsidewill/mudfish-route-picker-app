import { AnimatePresence, motion } from 'motion/react'
import type { ApplyProgress, ApplyResult, ApplyStage } from '../mudfish/models'
import { useSheetMotion, useSpring } from './motionPresets'

/**
 * Apply 진행 시트 — 모달 작업이므로 스크림으로 배경을 눌러준다.
 * 진입과 이탈이 같은 경로(가운데에서 materialize/dematerialize).
 */

export type ApplyPhase = 'idle' | 'applying' | 'success' | 'failed'

const STAGE_ORDER: ApplyStage[] = ['saving', 'verifying-connection', 'confirming-profile']

const STAGE_LABEL: Record<ApplyStage, string> = {
  'saving': '미꾸라지 설정 저장',
  'verifying-connection': 'Launcher 연결 상태 확인',
  'confirming-profile': 'FACEIT 프로필 반영 확인',
}

function CheckIcon() {
  return (
    <svg width="10" height="8" viewBox="0 0 11 9" fill="none" aria-hidden>
      <path d="M1 4.5L4 7.5L10 1" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function XIcon() {
  return (
    <svg width="9" height="9" viewBox="0 0 10 10" fill="none" aria-hidden>
      <path d="M1.5 1.5L8.5 8.5M8.5 1.5L1.5 8.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}

export function ApplySheet({
  phase,
  progress,
  result,
  onClose,
  canRevert = false,
  onRevert,
}: {
  phase: ApplyPhase
  progress: ApplyProgress[]
  result: ApplyResult | null
  onClose: () => void
  /** 이전 설정 백업이 있어 되돌리기 가능한가 */
  canRevert?: boolean
  onRevert?: () => void
}) {
  const sheet = useSheetMotion()
  const spring = useSpring()
  const open = phase !== 'idle'

  const reachedIdx = progress.length ? STAGE_ORDER.indexOf(progress[progress.length - 1].stage) : -1

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            className="scrim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          />
          <div className="sheet-wrap">
            <motion.div
              className="sheet"
              role="dialog"
              aria-modal="true"
              aria-label="설정 적용"
              initial={sheet.hidden}
              animate={sheet.visible}
              exit={sheet.hidden}
              transition={sheet.transition}
            >
              <h2>
                {phase === 'applying' && '설정 적용 중…'}
                {phase === 'success' && '적용 완료'}
                {phase === 'failed' && '적용 실패'}
              </h2>

              <div className="steps" aria-live="polite">
                {STAGE_ORDER.map((stage, i) => {
                  const started = i <= reachedIdx
                  // 다음 단계가 시작됐거나 최종 성공이면 이 단계는 완료
                  const done = i < reachedIdx || (phase === 'success' && started)
                  const active = phase === 'applying' && i === reachedIdx && !done
                  const failedHere = phase === 'failed' && i === reachedIdx

                  return (
                    <motion.div
                      key={stage}
                      className={`step ${done ? 'step--done' : ''} ${active ? 'step--active' : ''}`}
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: started ? 1 : 0.4, y: 0 }}
                      transition={spring}
                    >
                      <span
                        className={`step__icon ${done ? 'step__icon--done' : ''} ${failedHere ? 'step__icon--fail' : ''}`}
                      >
                        {done ? <CheckIcon /> : failedHere ? <XIcon /> : active ? <span className="spinner" /> : null}
                      </span>
                      {STAGE_LABEL[stage]}
                    </motion.div>
                  )
                })}
              </div>

              {phase === 'success' && result?.profileLabel && (
                <p className="sheet__result">
                  FACEIT 프로필: <strong>{result.profileLabel}</strong>
                </p>
              )}

              {phase === 'failed' && (
                <p className="sheet__result" role="alert">
                  <strong>{result?.error ?? '알 수 없는 오류'}</strong>
                  <br />
                  {result?.rolledBack
                    ? '기존 프로필은 그대로 보존됐어요.'
                    : '설정은 변경되지 않았어요.'}
                </p>
              )}

              <div className="sheet__actions">
                {phase !== 'applying' && canRevert && onRevert && (
                  <button className="btn btn--quiet" onClick={onRevert}>
                    이전 설정으로 되돌리기
                  </button>
                )}
                {phase === 'success' && (
                  <button className="btn btn--secondary" disabled title="Phase 4에서 제공 예정">
                    Steam으로 CS2 실행
                  </button>
                )}
                {phase !== 'applying' && (
                  <button className="btn btn--primary" onClick={onClose}>
                    {phase === 'failed' ? '닫기' : '완료'}
                  </button>
                )}
              </div>
            </motion.div>
          </div>
        </>
      )}
    </AnimatePresence>
  )
}
