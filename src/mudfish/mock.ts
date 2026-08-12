import type { DetectResult, MudfishClient, RegionPing } from './client'
import type {
  AppStatus,
  ApplyProgress,
  ApplyResult,
  Measurement,
  NodeInfo,
  Region,
  RouteCandidate,
} from './models'
import { detectFromIps } from './sdr'

/** 목 지역 목록 — 실측된 CS2 목적지 구조를 재현 */
const MOCK_REGIONS: Omit<Region, 'current'>[] = [
  { rid: 209427, name: 'Asia (Singapore - Faceit)', label: 'FACEIT 싱가포르', kind: 'faceit' },
  { rid: 193072, name: 'Hong Kong', label: '홍콩', kind: 'official' },
  { rid: 201286, name: 'Japan', label: '일본', kind: 'official' },
  { rid: 220228, name: 'China, Shanghai', label: '중국 상하이', kind: 'official' },
  { rid: 194166, name: 'Singapore', label: '싱가포르', kind: 'official' },
]

/**
 * 목 클라이언트 — Phase 0 실측 전에 UI/알고리즘을 개발하기 위한 가짜 구현.
 * 노드 이름·수치는 전부 그럴듯한 허구다. 실제 미꾸라지 데이터가 아니다.
 *
 * 시나리오 토글(DevPanel)로 명세 §9의 예외 상황을 재현한다.
 */

export interface MockScenario {
  launcherDown: boolean
  disconnected: boolean
  cs2Running: boolean
  noMeasurements: boolean
  applyFails: boolean
}

export const DEFAULT_SCENARIO: MockScenario = {
  launcherDown: false,
  disconnected: false,
  cs2Running: false,
  noMeasurements: false,
  applyFails: false,
}

// 명세 §4 예시 화면의 A/B/C/D에 대응하는 가짜 노드
const NODES: Record<string, NodeInfo> = {
  A: { id: 'mock-sg-a', name: 'Amazon (Singapore)', region: 'Singapore', costMultiplier: 1 },
  B: { id: 'mock-sg-b', name: 'Vultr (Singapore)', region: 'Singapore', costMultiplier: 1 },
  C: { id: 'mock-sg-c', name: 'DigitalOcean (Singapore)', region: 'Singapore', costMultiplier: 1 },
  D: { id: 'mock-sg-d', name: 'Akamai (Singapore)', region: 'Singapore', costMultiplier: 1.5 },
  E: { id: 'mock-sg-e', name: 'OVH (Singapore)', region: 'Singapore', costMultiplier: 2 },
}

function candidate(
  id: string,
  keys: (keyof typeof NODES)[],
  m: { rtt: number; jitter: number; loss: number; samples: number },
): RouteCandidate {
  const nodes = keys.map((k) => NODES[k])
  return {
    id,
    nodes,
    metrics: {
      avgRttMs: m.rtt,
      jitterMs: m.jitter,
      packetLossPct: m.loss,
      samples: m.samples,
    },
    // 실제 클라이언트와 동일: 홉 수 = 상대 비용 근사
    costScore: nodes.length,
  }
}

/**
 * 실측된 미꾸라지 경로 구조를 재현: 단일 노드 또는 2-hop 순차 경로.
 * 수치는 명세 §4 예시 기반의 허구.
 */
function baseCandidates(): RouteCandidate[] {
  return [
    candidate('mock-path-1', ['A'], { rtt: 71.6, jitter: 0.7, loss: 0, samples: 42 }),
    candidate('mock-path-2', ['D', 'A'], { rtt: 70.4, jitter: 1.8, loss: 0, samples: 38 }),
    candidate('mock-path-3', ['C'], { rtt: 73.2, jitter: 0.8, loss: 0, samples: 45 }),
    candidate('mock-path-4', ['B', 'D'], { rtt: 69.8, jitter: 3.4, loss: 0.2, samples: 31 }),
    candidate('mock-path-5', ['E', 'A'], { rtt: 72.4, jitter: 1.1, loss: 0, samples: 7 }),
    candidate('mock-path-6', ['C', 'B'], { rtt: 75.1, jitter: 0.5, loss: 0, samples: 51 }),
  ]
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export class MockMudfishClient implements MudfishClient {
  private scenario: MockScenario = { ...DEFAULT_SCENARIO }
  private appliedProfile = 'Singapore Stable'
  private backup: string | null = null
  private currentRid = 209427 // FACEIT 싱가포르로 시작

  setScenario(s: MockScenario) {
    this.scenario = { ...s }
  }

  async getStatus(): Promise<AppStatus> {
    await sleep(120)
    const { launcherDown, disconnected, cs2Running } = this.scenario
    const region = MOCK_REGIONS.find((r) => r.rid === this.currentRid)
    if (launcherDown) {
      return {
        launcherRunning: false,
        mudfishConnected: false,
        items: [],
        cs2Running,
        currentRegionName: null,
        livePingMs: null,
        creditsKrw: null,
      }
    }
    return {
      launcherRunning: true,
      mudfishConnected: !disconnected,
      cs2Running,
      items: [
        {
          id: 'mock-item-cs2',
          name: 'Counter-Strike 2',
          kind: 'cs2',
          active: true,
          multipath: 'auto',
          profileLabel: region?.name,
        },
      ],
      currentRegionName: region?.name ?? null,
      livePingMs: disconnected ? null : 66,
      creditsKrw: 1973.42,
    }
  }

  async listRegions(): Promise<Region[]> {
    await sleep(80)
    return MOCK_REGIONS.map((r) => ({ ...r, current: r.rid === this.currentRid }))
  }

  async *switchRegion(rid: number): AsyncGenerator<ApplyProgress, ApplyResult, void> {
    if (this.scenario.cs2Running) {
      return { ok: false, error: '게임 실행 중에는 라우트를 바꾸지 않습니다.', rolledBack: false }
    }
    yield { stage: 'saving', message: '지역 프로필 전환' }
    await sleep(700)
    yield { stage: 'verifying-connection', message: 'Launcher 재구성 적용' }
    await sleep(700)
    yield { stage: 'confirming-profile', message: '설정 반영 확인' }
    await sleep(400)
    this.currentRid = rid
    const region = MOCK_REGIONS.find((r) => r.rid === rid)
    return { ok: true, profileLabel: region?.name }
  }

  async *refreshRoute(): AsyncGenerator<ApplyProgress, ApplyResult, void> {
    yield { stage: 'saving', message: '현재 설정 재적용' }
    await sleep(600)
    yield { stage: 'verifying-connection', message: 'Launcher 재구성 적용' }
    await sleep(700)
    const region = MOCK_REGIONS.find((r) => r.rid === this.currentRid)
    return { ok: true, profileLabel: region?.name }
  }

  // 자동 모드 데모용: 감지 서버를 30초 주기로 순환 (일본→홍콩→중국→미접속)
  private detectSeq = [
    ['146.66.152.9', '45.121.184.6'], // 서울홈 + 도쿄 → 일본
    ['146.66.152.9', '103.28.54.10'], // + 홍콩
    ['146.66.152.9', '117.185.19.3'], // + 상하이
    ['146.66.152.9'], // 서울만 (미접속)
  ]
  async detect(regions: Region[]): Promise<DetectResult | null> {
    await sleep(120)
    if (this.scenario.disconnected || this.scenario.launcherDown) return null
    const idx = Math.floor(Date.now() / 30000) % this.detectSeq.length
    const detection = detectFromIps(this.detectSeq[idx], regions)
    return { detection, gameActive: this.scenario.cs2Running, source: 'netstat' }
  }

  async liveRegionPings(): Promise<RegionPing[]> {
    await sleep(100)
    if (this.scenario.disconnected) return []
    // 지역별 그럴듯한 체감핑
    return [
      { rid: 193072, ms: 61 }, // 홍콩
      { rid: 201286, ms: 35 }, // 일본
      { rid: 220228, ms: 64 }, // 상하이
      { rid: 194166, ms: 74 }, // 싱가포르
      { rid: 209427, ms: 67 }, // FACEIT SG
    ]
  }

  async measure(): Promise<Measurement> {
    await sleep(600) // 측정하는 척
    if (this.scenario.launcherDown || this.scenario.disconnected || this.scenario.noMeasurements) {
      return { measuredAt: new Date().toISOString(), ispLabel: null, candidates: [] }
    }
    // 매 측정마다 수치가 살짝 흔들리게 — 실제 측정처럼 보이도록
    const wobble = (v: number, amp: number) =>
      Math.round((v + (Math.random() - 0.5) * 2 * amp) * 10) / 10
    const candidates = baseCandidates().map((c) => ({
      ...c,
      metrics: {
        ...c.metrics,
        avgRttMs: wobble(c.metrics.avgRttMs, 0.4),
        jitterMs: Math.max(0.1, wobble(c.metrics.jitterMs, 0.15)),
      },
    }))
    return { measuredAt: new Date().toISOString(), ispLabel: 'KT', candidates }
  }

  async *apply(candidateId: string): AsyncGenerator<ApplyProgress, ApplyResult, void> {
    // 어떤 구현체든 지켜야 하는 가드 — UI가 막아도 한 번 더 막는다
    if (this.scenario.cs2Running) {
      return { ok: false, error: '게임 실행 중에는 라우트를 바꾸지 않습니다.', rolledBack: false }
    }
    if (this.scenario.launcherDown || this.scenario.disconnected) {
      return { ok: false, error: '미꾸라지 Launcher에 연결할 수 없습니다.', rolledBack: false }
    }

    yield { stage: 'saving', message: '미꾸라지 설정 저장' }
    await sleep(700)

    if (this.scenario.applyFails) {
      // 실패 시 기존 프로필 보존 (§9 성공 기준)
      return {
        ok: false,
        error: 'Launcher가 응답하지 않습니다. (mock 시나리오)',
        rolledBack: true,
      }
    }

    yield { stage: 'verifying-connection', message: 'Launcher 연결 상태 확인' }
    await sleep(800)

    yield { stage: 'confirming-profile', message: 'FACEIT 프로필 반영 확인' }
    await sleep(500)

    this.backup = this.appliedProfile
    this.appliedProfile = 'Singapore Stable'
    return {
      ok: true,
      appliedCandidateId: candidateId,
      profileLabel: this.appliedProfile,
    }
  }

  hasBackup(): boolean {
    return this.backup !== null
  }

  async *revert(): AsyncGenerator<ApplyProgress, ApplyResult, void> {
    if (this.backup === null) {
      return { ok: false, error: '되돌릴 백업이 없습니다.', rolledBack: false }
    }
    yield { stage: 'saving', message: '이전 설정 복원' }
    await sleep(600)
    yield { stage: 'confirming-profile', message: '반영 확인' }
    await sleep(400)
    this.appliedProfile = this.backup
    this.backup = null
    return { ok: true, profileLabel: this.appliedProfile }
  }
}
