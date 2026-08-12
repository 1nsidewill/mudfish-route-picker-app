import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { DetectResult, MudfishClient, RegionPing } from './mudfish/client'
import type { ApplyProgress, ApplyResult, AppStatus, Measurement, Region } from './mudfish/models'
import { DEFAULT_SCENARIO, MockMudfishClient, type MockScenario } from './mudfish/mock'
import { RealMudfishClient } from './mudfish/real'
import { regionLabel as toRegionLabel } from './mudfish/regions'
import { recommend, rank } from './scoring/ranking'
import { qa } from './qalog'
import { copyDiagnostics, reportIssue } from './report'
import { ApplySheet, type ApplyPhase } from './ui/ApplySheet'
import { AutoPanel, type AutoLogEntry } from './ui/AutoPanel'
import { DevPanel } from './ui/DevPanel'
import { HeroStatus } from './ui/HeroStatus'
import { RegionSwitcher } from './ui/RegionSwitcher'
import { RoutePicker } from './ui/RoutePicker'
import { isTauri } from './platform'

/**
 * 지역 프로필 스위처.
 *  - Tauri(데스크톱 앱): 항상 실제 미꾸라지
 *  - 개발 브라우저 기본: 목 (DevPanel로 예외 재현)
 *  - `?client=real`: 개발 브라우저에서도 실제 (vite 프록시 /mud 경유)
 */
const USE_REAL =
  isTauri ||
  (typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('client') === 'real')

export default function App() {
  const client = useMemo<MudfishClient>(
    () => (USE_REAL ? new RealMudfishClient() : new MockMudfishClient()),
    [],
  )
  const [scenario, setScenario] = useState<MockScenario>({ ...DEFAULT_SCENARIO })

  const [status, setStatus] = useState<AppStatus | null>(null)
  const [regions, setRegions] = useState<Region[]>([])
  const [measurement, setMeasurement] = useState<Measurement | null>(null)
  const [measuring, setMeasuring] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [busyRid, setBusyRid] = useState<number | null>(null)

  const [applyPhase, setApplyPhase] = useState<ApplyPhase>('idle')
  const [applyProgress, setApplyProgress] = useState<ApplyProgress[]>([])
  const [applyResult, setApplyResult] = useState<ApplyResult | null>(null)

  // 자동 모드
  const [autoOn, setAutoOn] = useState<boolean>(() => {
    try {
      return localStorage.getItem('mrp:auto') === '1'
    } catch {
      return false
    }
  })
  const [autoLog, setAutoLog] = useState<AutoLogEntry[]>([])
  const [detection, setDetection] = useState<DetectResult | null>(null)
  const [regionPings, setRegionPings] = useState<RegionPing[]>([])
  const [autoSupported, setAutoSupported] = useState<boolean>(isTauri)
  const [copied, setCopied] = useState<string | null>(null)
  const lastAutoSwitch = useRef(0)
  const lastPendingRid = useRef<number | null>(null)
  const autoBusy = useRef(false)
  // 감지 확인 카운터 — 같은 지역이 연속 N회 잡혀야 전환 (blip 방지)
  const confirm = useRef<{ rid: number | null; n: number }>({ rid: null, n: 0 })
  const CONFIRM_NEEDED = 2

  const generation = useRef(0)

  const refresh = useCallback(async () => {
    const gen = ++generation.current
    setMeasuring(true)
    try {
      const me = await client.measure() // measure가 items·regions·cs2를 채운다
      const [st, rs] = await Promise.all([client.getStatus(), client.listRegions()])
      if (gen !== generation.current) return
      setMeasurement(me)
      setStatus(st)
      setRegions(rs)
      setSelectedId(null)
    } catch {
      if (gen === generation.current) setStatus(await client.getStatus().catch(() => null))
    } finally {
      if (gen === generation.current) setMeasuring(false)
    }
  }, [client])

  useEffect(() => {
    if (client instanceof MockMudfishClient) client.setScenario(scenario)
    void refresh()
  }, [client, scenario, refresh])

  // 상태·라이브핑 주기 갱신 (CS2 종료 감지 + 핑 변화 반영)
  useEffect(() => {
    const t = setInterval(async () => {
      if (generation.current === 0) return
      const st = await client.getStatus().catch(() => null)
      if (st) setStatus(st)
    }, 6000)
    return () => clearInterval(t)
  }, [client])

  // 세션 시작 로그 (QA)
  useEffect(() => {
    qa('session', { tauri: isTauri, real: USE_REAL, ua: navigator.userAgent.slice(0, 60) })
  }, [])

  const currentRid = useMemo(() => regions.find((r) => r.current)?.rid ?? null, [regions])
  const currentRegion = useMemo(() => regions.find((r) => r.current), [regions])
  const locked =
    !status || !status.launcherRunning || !status.mudfishConnected || status.cs2Running

  // 60초마다 핑 스냅샷 로그 (QA — 목·금 데이터 수집)
  useEffect(() => {
    const t = setInterval(async () => {
      if (generation.current === 0 || !status?.mudfishConnected) return
      const pings = await client.liveRegionPings().catch(() => [])
      qa('ping', {
        rid: currentRid,
        region: status.currentRegionName,
        live: status.livePingMs,
        byRegion: Object.fromEntries(pings.map((p) => [p.rid, p.ms])),
        cs2: status.cs2Running,
      })
    }, 60000)
    return () => clearInterval(t)
  }, [
    client,
    status?.mudfishConnected,
    status?.currentRegionName,
    status?.livePingMs,
    status?.cs2Running,
    currentRid,
  ])

  const runFlow = useCallback(
    async (gen: AsyncGenerator<ApplyProgress, ApplyResult, void>) => {
      setApplyPhase('applying')
      setApplyProgress([])
      setApplyResult(null)
      let result: ApplyResult
      while (true) {
        const step = await gen.next()
        if (step.done) {
          result = step.value
          break
        }
        setApplyProgress((prev) => [...prev, step.value])
      }
      setApplyResult(result)
      setApplyPhase(result.ok ? 'success' : 'failed')
      return result
    },
    [],
  )

  // 지역 전환 → 성공 시 그 지역의 경로를 다시 측정
  const switchRegion = useCallback(
    async (rid: number) => {
      setBusyRid(rid)
      const from = currentRid
      try {
        const result = await runFlow(client.switchRegion(rid))
        qa('switch', { from, to: rid, ok: result.ok, err: result.error })
        if (result.ok) await refresh()
      } finally {
        setBusyRid(null)
      }
    },
    [client, runFlow, refresh, currentRid],
  )

  const runApply = useCallback(
    async (candidateId: string) => {
      const r = await runFlow(client.apply(candidateId))
      qa('repick', { rid: currentRid, ok: r.ok, err: r.error })
      if (r.ok) setStatus(await client.getStatus().catch(() => null))
    },
    [client, runFlow, currentRid],
  )
  const runRefreshRoute = useCallback(async () => {
    const r = await runFlow(client.refreshRoute())
    qa('refresh', { rid: currentRid, ok: r.ok })
    if (r.ok) setStatus(await client.getStatus().catch(() => null))
  }, [client, runFlow, currentRid])

  // "다른 경로로" — 현재 지역에서 다음 순위 후보를 고정 (자동선택 운에 안 맡기고 명시적 교체).
  // 지금 선택/적용된 경로의 다음 순위를 골라 apply. 끝이면 처음으로 순환.
  const repickNext = useCallback(async () => {
    const ranked = rank(measurement?.candidates ?? [], 'stability')
    if (ranked.length === 0) return
    const curIdx = selectedId ? ranked.findIndex((r) => r.candidate.id === selectedId) : -1
    const next = ranked[(curIdx + 1) % ranked.length]
    setSelectedId(next.candidate.id)
    await runApply(next.candidate.id)
  }, [measurement, selectedId, runApply])
  const runRevert = useCallback(async () => {
    const r = await runFlow(client.revert())
    if (r.ok) await refresh()
  }, [client, runFlow, refresh])

  // 자동 전환용 — ApplySheet 없이 조용히 제너레이터 소진
  const runQuiet = useCallback(
    async (gen: AsyncGenerator<ApplyProgress, ApplyResult, void>) => {
      let r: ApplyResult
      while (true) {
        const s = await gen.next()
        if (s.done) {
          r = s.value
          break
        }
      }
      return r
    },
    [],
  )

  const toggleAuto = useCallback((v: boolean) => {
    setAutoOn(v)
    try {
      localStorage.setItem('mrp:auto', v ? '1' : '0')
    } catch {
      /* 무시 */
    }
    if (!v) setAutoLog([])
  }, [])

  const pushLog = useCallback((kind: AutoLogEntry['kind'], text: string) => {
    setAutoLog((l) => [{ at: Date.now(), kind, text }, ...l].slice(0, 10))
  }, [])

  // 자동 모드 루프: 붙은 서버 감지 → 판 사이(트래픽 idle)에만 프로필 전환.
  // 매치 중엔 전환하지 않고 대기(미꾸라지는 세션 중 경로 고정이라 그때가 안전).
  useEffect(() => {
    if (!autoOn) return
    let cancelled = false

    const tick = async () => {
      if (autoBusy.current || cancelled) return
      autoBusy.current = true
      try {
        const [res, pings] = await Promise.all([
          client.detect(regions),
          client.liveRegionPings(),
        ])
        if (cancelled) return
        setRegionPings(pings)
        setDetection(res)
        if (res) setAutoSupported(true)
        if (!res || !status?.mudfishConnected) return

        const { detection: d, gameActive } = res

        // 감지 확인 — 같은 지역 연속 카운트 (blip 무시)
        if (d.rid && d.rid === confirm.current.rid) confirm.current.n += 1
        else confirm.current = { rid: d.rid, n: 1 }

        if (!d.rid || d.rid === currentRid) {
          lastPendingRid.current = null
          return
        }
        if (gameActive) {
          if (lastPendingRid.current !== d.rid) {
            lastPendingRid.current = d.rid
            pushLog('pending', `${d.label} 서버 감지 — 매치 중이라 대기 (판 끝나면 전환)`)
            qa('auto_pending', { detected: d.code, rid: d.rid, current: currentRid })
          }
          return
        }
        // 연속 확인 안 됐으면 대기
        if (confirm.current.n < CONFIRM_NEEDED) return
        // 안전 창(트래픽 idle) — 전환. 디바운스 20초.
        if (Date.now() - lastAutoSwitch.current < 20000 || applyPhase === 'applying') return
        lastAutoSwitch.current = Date.now()
        lastPendingRid.current = null
        const r = await runQuiet(client.switchRegion(d.rid))
        qa('auto_switch', { detected: d.code, from: currentRid, to: d.rid, ok: r.ok, source: res.source })
        if (cancelled) return
        if (r.ok) {
          pushLog('switch', `${d.label} 서버 → ${d.label} 프로필로 전환됨`)
          const [st, rs] = await Promise.all([client.getStatus(), client.listRegions()])
          if (!cancelled) {
            setStatus(st)
            setRegions(rs)
          }
        } else {
          pushLog('info', `전환 실패: ${r.error ?? ''}`)
        }
      } catch {
        /* 다음 틱에 재시도 */
      } finally {
        autoBusy.current = false
      }
    }

    void tick()
    const iv = setInterval(tick, 8000)
    return () => {
      cancelled = true
      clearInterval(iv)
    }
  }, [autoOn, client, regions, currentRid, status?.mudfishConnected, applyPhase, runQuiet, pushLog])

  const applySelected = () => selectedId && runApply(selectedId)
  const applyRecommended = () => {
    const best = recommend(measurement?.candidates ?? []).stability
    if (best) {
      setSelectedId(best.candidate.id)
      void runApply(best.candidate.id)
    }
  }

  const hasCandidates = (measurement?.candidates.length ?? 0) > 0
  const regionLabelText = currentRegion ? currentRegion.label : status?.currentRegionName ? toRegionLabel(status.currentRegionName) : '현재 지역'

  return (
    <div className="app">
      <HeroStatus status={status} measuring={measuring} />

      {status && !status.launcherRunning && (
        <div className="banner banner--error" role="alert">
          <div className="banner__body">
            <strong>미꾸라지 Launcher를 찾을 수 없어요</strong>
            <span>Launcher를 실행하고 로그인한 뒤 다시 시도해 주세요.</span>
          </div>
          <button className="btn btn--secondary" onClick={refresh}>
            다시 확인
          </button>
        </div>
      )}

      {status?.launcherRunning && !status.mudfishConnected && (
        <div className="banner banner--warn" role="alert">
          <div className="banner__body">
            <strong>미꾸라지가 연결되지 않았어요</strong>
            <span>Launcher에서 연결한 뒤 다시 확인해 주세요.</span>
          </div>
          <button className="btn btn--secondary" onClick={refresh}>
            다시 확인
          </button>
        </div>
      )}

      {status?.cs2Running && !autoOn && (
        <div className="banner banner--warn">
          <div className="banner__body">
            <strong>게임 실행 중 — 수동 전환은 잠겨요</strong>
            <span>자동 모드를 켜면 판 사이에 알아서 전환해요.</span>
          </div>
        </div>
      )}

      <AutoPanel
        on={autoOn}
        onToggle={toggleAuto}
        supported={autoSupported}
        detection={detection}
        gameActive={detection?.gameActive ?? false}
        log={autoLog}
        pings={regionPings}
        regions={regions}
        currentRid={currentRid}
      />

      <div className="section-label">
        <span>{autoOn ? '수동 전환 (직접 고르기)' : '어디서 플레이할까요?'}</span>
        {status?.mudfishConnected && (
          <button
            className="btn btn--quiet"
            onClick={runRefreshRoute}
            disabled={applyPhase === 'applying' || status?.cs2Running}
            title="게임 중 핑이 튈 때 현재 경로를 다시 잡습니다"
          >
            경로 새로고침
          </button>
        )}
      </div>

      <RegionSwitcher
        regions={regions}
        currentRid={currentRid}
        locked={locked || applyPhase === 'applying'}
        busyRid={busyRid}
        onSelect={switchRegion}
      />

      <RoutePicker
        measurement={measurement}
        measuring={measuring}
        locked={locked}
        regionLabel={regionLabelText}
        selectedId={selectedId}
        onSelect={(id) => setSelectedId((prev) => (prev === id ? null : id))}
        onRefresh={refresh}
      />

      {hasCandidates && (
        <div className="actions">
          <button
            className="btn btn--primary"
            disabled={locked || !selectedId || applyPhase === 'applying'}
            onClick={applySelected}
          >
            선택 경로로 고정
          </button>
          <button
            className="btn btn--secondary"
            disabled={locked || applyPhase === 'applying'}
            onClick={applyRecommended}
          >
            안정성 추천 바로 고정
          </button>
          <button
            className="btn btn--quiet"
            disabled={locked || applyPhase === 'applying'}
            onClick={repickNext}
            title="지금 경로가 별로면 다음 순위 경로로 바꿔요"
          >
            다른 경로로 ↻
          </button>
          <span className="actions__hint">
            {locked
              ? ''
              : selectedId
                ? '이 경로로 고정해요 (자동선택 대신 확정)'
                : '고정 안 하면 미꾸라지 자동선택이 계속 최적을 쫓아요'}
          </span>
        </div>
      )}

      <footer className="footer">
        <span>비공식 도구 · Mudfish/FACEIT과 무관 · 모든 데이터는 이 PC 안에만 저장</span>
        <button className="btn btn--quiet" onClick={() => reportIssue(status)}>
          문제 신고
        </button>
        <button
          className="btn btn--quiet"
          onClick={async () => {
            const ok = await copyDiagnostics(status)
            setCopied(ok ? '복사됨' : '복사 실패')
            setTimeout(() => setCopied(null), 1800)
          }}
        >
          {copied ?? '진단 복사'}
        </button>
        {status?.creditsKrw != null && (
          <span className="badge badge--muted">크레딧 {Math.round(status.creditsKrw)}원</span>
        )}
        {USE_REAL ? (
          <span className="badge badge--muted">실데이터</span>
        ) : (
          <span className="badge badge--warn">MOCK</span>
        )}
      </footer>

      <ApplySheet
        phase={applyPhase}
        progress={applyProgress}
        result={applyResult}
        onClose={() => setApplyPhase('idle')}
        canRevert={client.hasBackup()}
        onRevert={runRevert}
      />

      {!USE_REAL && <DevPanel scenario={scenario} onChange={setScenario} />}
    </div>
  )
}
