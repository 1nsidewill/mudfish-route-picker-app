import { motion } from 'motion/react'
import type { AppStatus } from '../mudfish/models'
import { regionLabel } from '../mudfish/regions'
import { useSpring } from './motionPresets'

/**
 * 히어로 상태 카드 — 화면에서 가장 먼저 답해야 할 질문:
 * "지금 어느 프로필로, 핑 몇으로 붙어 있나?" 큰 숫자 하나로 즉답.
 */
export function HeroStatus({ status, measuring }: { status: AppStatus | null; measuring: boolean }) {
  const spring = useSpring()
  const connected = !!status?.mudfishConnected
  const ping = status?.livePingMs ?? null
  const region = status?.currentRegionName ? regionLabel(status.currentRegionName) : null

  // 핑 색: 안정(≤80 녹색) / 주의(≤120 노랑) / 나쁨(빨강). 절대 색만으로 판단하지 않게 라벨 병기.
  const pingTone = ping == null ? 'muted' : ping <= 80 ? 'good' : ping <= 120 ? 'warn' : 'bad'
  const pingWord = ping == null ? '' : ping <= 80 ? '쾌적' : ping <= 120 ? '보통' : '높음'

  return (
    <section className="hero">
      <div className="hero__top">
        <span className={`hero__dot hero__dot--${connected ? 'on' : 'off'}`} aria-hidden />
        <span className="hero__conn">{connected ? '미꾸라지 연결됨' : '연결 안 됨'}</span>
        {region && (
          <span className="hero__region">
            · <strong>{region}</strong>
          </span>
        )}
      </div>

      <div className="hero__ping">
        {ping != null ? (
          <motion.div
            key={Math.round(ping)}
            className={`hero__ping-num hero__ping-num--${pingTone}`}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={spring}
          >
            {Math.round(ping)}
            <span className="hero__ping-unit">ms</span>
          </motion.div>
        ) : (
          <div className="hero__ping-num hero__ping-num--muted">
            {measuring ? '측정 중' : connected ? '—' : '꺼짐'}
            {(measuring || !connected) && <span className="hero__ping-unit" />}
          </div>
        )}
        {pingWord && <span className={`hero__ping-word hero__ping-word--${pingTone}`}>{pingWord}</span>}
      </div>

      <p className="hero__hint">
        {!connected
          ? '미꾸라지 Launcher를 실행하고 연결해 주세요.'
          : '현재 경로로 목적지까지 붙는 실제 핑이에요.'}
      </p>
    </section>
  )
}
