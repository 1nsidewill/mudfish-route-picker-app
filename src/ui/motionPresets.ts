import { useReducedMotion } from 'motion/react'
import type { Transition } from 'motion/react'

/**
 * 앱 공통 스프링.
 * 기본은 임계 감쇠(bounce 0) — 과하지 않게. 제스처 모멘텀이 없는 UI라
 * 오버슈트를 쓸 이유가 없다. 모션 감소 설정이면 짧은 크로스페이드로 대체.
 */
export function useSpring(): Transition {
  const reduce = useReducedMotion()
  return reduce
    ? { duration: 0.15, ease: 'easeOut' }
    : { type: 'spring', bounce: 0, duration: 0.35 }
}

/** 시트 materialize — 재질이 도착하듯 blur+scale+opacity를 함께. 진입·이탈 대칭 */
export function useSheetMotion() {
  const reduce = useReducedMotion()
  const hidden = reduce
    ? { opacity: 0 }
    : { opacity: 0, scale: 0.96, filter: 'blur(8px)' }
  const visible = reduce
    ? { opacity: 1 }
    : { opacity: 1, scale: 1, filter: 'blur(0px)' }
  const transition: Transition = reduce
    ? { duration: 0.15, ease: 'easeOut' }
    : { type: 'spring', bounce: 0, duration: 0.35 }
  return { hidden, visible, transition }
}
