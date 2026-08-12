import { useState } from 'react'
import type { MockScenario } from '../mudfish/mock'

/**
 * 개발 모드 패널 — 목 시나리오 토글. 명세 §9 예외 시나리오를 재현한다.
 * 목 클라이언트를 쓸 때만 렌더된다.
 */

const TOGGLES: { key: keyof MockScenario; label: string }[] = [
  { key: 'launcherDown', label: 'Launcher 미실행' },
  { key: 'disconnected', label: '연결 끊김' },
  { key: 'cs2Running', label: 'CS2 실행 중' },
  { key: 'noMeasurements', label: '측정 결과 없음' },
  { key: 'applyFails', label: 'Apply 실패' },
]

export function DevPanel({
  scenario,
  onChange,
}: {
  scenario: MockScenario
  onChange: (s: MockScenario) => void
}) {
  const [open, setOpen] = useState(false)

  if (!open) {
    return (
      <button className="btn btn--secondary devpanel__toggle" onClick={() => setOpen(true)}>
        개발 모드
      </button>
    )
  }

  return (
    <aside className="devpanel">
      <h4>Mock 시나리오</h4>
      {TOGGLES.map(({ key, label }) => (
        <label key={key}>
          <input
            type="checkbox"
            checked={scenario[key]}
            onChange={(e) => onChange({ ...scenario, [key]: e.target.checked })}
          />
          {label}
        </label>
      ))}
      <button className="btn btn--quiet" onClick={() => setOpen(false)} style={{ marginTop: 8 }}>
        접기
      </button>
    </aside>
  )
}
