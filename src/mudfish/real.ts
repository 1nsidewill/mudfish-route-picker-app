import type { DetectResult, MudfishClient, RegionPing } from './client'
import type {
  AppStatus,
  ApplyProgress,
  ApplyResult,
  Measurement,
  MudfishItem,
  NodeInfo,
  Region,
  RouteCandidate,
} from './models'
import { regionLabel, regionKind, sortRegions } from './regions'
import { detectFromIps } from './sdr'
import { LOCAL_BASE, httpFetch, invokeCmd } from '../platform'

/**
 * 실제 미꾸라지 클라이언트 — Phase 0 실측(docs/mudfish-api-discovery.md) 기반.
 * 모든 엔드포인트·필드는 미꾸라지 v6.5.3에서 관측된 것만 쓴다. 추측 없음.
 *
 * 구조:
 *  - 로컬 대시보드(127.0.0.1:8282)는 무인증. /do/mudrun/status 가 JWT를 준다.
 *  - 클라우드(api.mudfish.net)는 그 JWT로 호출 (GraphQL 읽기, /item/conf 저장).
 *  - 개발 중엔 vite 프록시(/mud → 대시보드)로 CORS를 피한다.
 *    Tauri에서는 Rust 쪽 HTTP로 대체 예정.
 *
 * 주의:
 *  - JWT는 메모리에만 둔다. 로그·저장 금지.
 *  - staticNodeStatuses.usersRttavg 는 "사용자→노드" 구간 RTT다.
 *    목적지까지 전체 RTT는 todayPathes.rttavg 만 쓴다. (실측으로 확인)
 */

const FETCH_TIMEOUT = 6000

/** CS2 아이템 식별 — 이름 매칭. iid를 하드코딩하지 않는다 */
const CS2_NAME_RE = /counter.?strike\s*2/i

// ── 관측된 GraphQL 쿼리 (필드 전부 실측 확인됨) ────────────────────────────

const Q_ITEMS = `{
  user {
    dataPlan payCredits payCurrency
    items {
      iid name active adnmode autorefresh
      confSidfrom confSidto
      destinationName destinationRid
      destinations { rid location isPrivate }
    }
  }
}`

const qMeasure = (iid: number) => `{
  user {
    rttupdateLasttimeEpoch
    item(iid: ${iid}) {
      iid name active adnmode autorefresh
      confSidfrom confSidto
      destinationName destinationRid
      destinations { rid location isPrivate }
      todayPathes { path pathStr rttavg rttstd tCreatedEpoch }
    }
    staticNodeStatuses {
      sid location usersRttavg usersRttstd usersPktloss usersSuccess usersFailure
    }
  }
}`

const qReadback = (iid: number) => `{
  user { item(iid: ${iid}) { adnmode confSidfrom confSidto destinationRid destinationName } }
}`

// ── 응답 타입 (관측 필드만) ────────────────────────────────────────────────

interface MudrunStatus {
  status: number
  api_server: string
  username: string
  jwt: string
  core_running: boolean
  core_ready: boolean
  client_ready: boolean
  isSignedIn: boolean
  need_progrestart: boolean
}

interface GqlItem {
  iid: number
  name: string
  active: number
  adnmode: number
  autorefresh: number
  confSidfrom: number
  confSidto: number
  destinationName: string
  destinationRid: number
  destinations?: { rid: number; location: string; isPrivate: boolean }[]
  todayPathes?: { path: string; pathStr: string; rttavg: number; rttstd: number; tCreatedEpoch: number }[]
}

interface NodeStatus {
  sid: number
  location: string
  usersRttavg: number
  usersRttstd: number
  usersPktloss: number
  usersSuccess: number
  usersFailure: number
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await httpFetch(url, { ...init, signal: AbortSignal.timeout(FETCH_TIMEOUT) })
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`)
  return (await res.json()) as T
}

/** "SG Asia (Singapore - Amazon EC 2)" → region "Singapore" */
function regionOf(location: string): string {
  const m = /\(([^-)]+)/.exec(location)
  return m ? m[1].trim() : location.slice(0, 2)
}

/** "0->401->999999->" → [401] / "0->653->401->999999->" → [653, 401] */
export function parsePathSids(path: string): number[] {
  return path
    .split('->')
    .filter((seg) => seg && seg !== '0' && seg !== '999999')
    .map(Number)
    .filter(Number.isFinite)
}

/** 되돌리기용 백업 — localStorage에 남겨 앱 재시작 후에도 복원 가능 */
interface ConfBackup {
  iid: number
  adnmode: number
  autorefresh: number
  destinationRid: number
  adnSidFrom: number
  adnSidTo: number
  savedAt: string
}

const BACKUP_KEY = 'mudfish-route-picker:conf-backup'

export class RealMudfishClient implements MudfishClient {
  private jwt: string | null = null
  private apiServer = 'api.mudfish.net'
  private cs2: GqlItem | null = null
  private cachedItems: MudfishItem[] = []
  private lastCandidates = new Map<string, RouteCandidate>()
  private lastRegions: Region[] = []
  private lastCredits: number | null = null

  // ── 내부 헬퍼 ──

  private async mudrunStatus(): Promise<MudrunStatus> {
    const s = await fetchJson<MudrunStatus>(`${LOCAL_BASE}/do/mudrun/status`)
    this.jwt = s.jwt
    this.apiServer = s.api_server || 'api.mudfish.net'
    return s
  }

  /** 현재 경로로 목적지까지 실제 체감 RTT (do/status/pingstat 마지막 샘플) */
  private async livePing(iid: number, rid: number): Promise<number | null> {
    try {
      const rows = await fetchJson<Array<Record<string, number>>>(`${LOCAL_BASE}/do/status/pingstat`)
      const last = rows[rows.length - 1]
      const v = last?.[`${iid}_${rid}`]
      return typeof v === 'number' && v > 0 && v < 3000 ? v : null
    } catch {
      return null
    }
  }

  private async gql<T>(query: string): Promise<T> {
    if (!this.jwt) await this.mudrunStatus()
    const body = await fetchJson<{ data: T }>(`https://${this.apiServer}/graphql`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: this.jwt! },
      body: JSON.stringify({ query }),
    })
    return body.data
  }

  private toItemModel(it: GqlItem): MudfishItem {
    const isAuto = it.confSidfrom === -1 && it.confSidto === -1
    return {
      id: String(it.iid),
      name: it.name,
      kind: CS2_NAME_RE.test(it.name) ? 'cs2' : 'other',
      active: it.active === 1,
      multipath: it.adnmode === 2 ? (isAuto ? 'auto' : 'custom') : 'off',
      profileLabel: it.destinationName || undefined,
    }
  }

  // ── MudfishClient 구현 ──

  async getStatus(): Promise<AppStatus> {
    try {
      const s = await this.mudrunStatus()
      const cs2 = this.cs2
      const livePingMs =
        s.core_running && cs2 ? await this.livePing(cs2.iid, cs2.destinationRid) : null
      // CS2 실행 감지는 Tauri(Rust tasklist)에서. 브라우저 개발 모드에선 항상 false.
      const cs2Running = (await invokeCmd<boolean>('is_cs2_running')) ?? false
      return {
        launcherRunning: true,
        mudfishConnected: !!(s.core_running && s.client_ready),
        cs2Running,
        items: this.cachedItems,
        currentRegionName: cs2?.destinationName ?? null,
        livePingMs,
        creditsKrw: this.lastCredits,
      }
    } catch {
      return {
        launcherRunning: false,
        mudfishConnected: false,
        cs2Running: false,
        items: [],
        currentRegionName: null,
        livePingMs: null,
        creditsKrw: null,
      }
    }
  }

  async listRegions(): Promise<Region[]> {
    if (!this.cs2) await this.measure() // destinations는 measure 쿼리에 포함
    const it = this.cs2
    if (!it?.destinations) return this.lastRegions
    this.lastRegions = sortRegions(
      it.destinations.map((d) => ({
        rid: d.rid,
        name: d.location,
        label: regionLabel(d.location),
        kind: regionKind(d.location),
        current: d.rid === it.destinationRid,
      })),
    )
    return this.lastRegions
  }

  async *switchRegion(rid: number): AsyncGenerator<ApplyProgress, ApplyResult, void> {
    if (!this.cs2) {
      try {
        await this.measure()
      } catch {
        return { ok: false, error: '미꾸라지에서 아이템을 읽지 못했습니다.', rolledBack: false }
      }
    }
    // 지역 전환 = destinationRid 변경, 릴레이는 자동(-1)
    return yield* this.submitConf(-1, -1, undefined, false, rid)
  }

  async *refreshRoute(): AsyncGenerator<ApplyProgress, ApplyResult, void> {
    const cs2 = this.cs2
    if (!cs2) {
      return { ok: false, error: '현재 설정을 읽지 못했습니다. 다시 측정해 주세요.', rolledBack: false }
    }
    // 현재 설정 그대로 재적용 (백업 갱신 안 함 — 되돌릴 이전 상태가 아니므로)
    return yield* this.submitConf(cs2.confSidfrom, cs2.confSidto, undefined, true, cs2.destinationRid)
  }

  async detect(regions: Region[]): Promise<DetectResult | null> {
    // netstat 외부 IP + CS2 콘솔로그 IP (Rust 커맨드). 브라우저면 둘 다 null.
    const [foreign, logIps] = await Promise.all([
      invokeCmd<string[]>('foreign_ips'),
      invokeCmd<string[]>('cs2_log_ips'),
    ])
    if (foreign == null && logIps == null) return null // Tauri 아님 → 감지 불가

    const ips = [...(logIps ?? []), ...(foreign ?? [])]
    const detection = detectFromIps(ips, regions)
    const source: DetectResult['source'] = logIps?.length ? 'log' : foreign?.length ? 'netstat' : null

    // 게임 트래픽 활발 여부 — 터널 rx (연결 시 게임 트래픽이 터널을 탐)
    let gameActive = false
    try {
      const rows = await fetchJson<Array<{ rx?: number }>>(`${LOCAL_BASE}/do/status/netstat`)
      const last = rows[rows.length - 1]
      gameActive = (last?.rx ?? 0) >= 15000 // 15KB/s 이상 = 매치 중
    } catch {
      /* 무시 */
    }
    return { detection, gameActive, source }
  }

  async liveRegionPings(): Promise<RegionPing[]> {
    const cs2 = this.cs2
    if (!cs2) return []
    try {
      const rows = await fetchJson<Array<Record<string, number>>>(`${LOCAL_BASE}/do/status/pingstat`)
      const last = rows[rows.length - 1]
      if (!last) return []
      const out: RegionPing[] = []
      for (const [key, ms] of Object.entries(last)) {
        const m = new RegExp(`^${cs2.iid}_(\\d+)$`).exec(key)
        if (m && typeof ms === 'number' && ms > 0 && ms < 3000) {
          out.push({ rid: Number(m[1]), ms })
        }
      }
      return out
    } catch {
      return []
    }
  }

  async measure(): Promise<Measurement> {
    // 1) 아이템 목록에서 CS2 찾기 (iid 하드코딩 금지)
    const itemsData = await this.gql<{ user: { items: GqlItem[] } }>(Q_ITEMS)
    const items = itemsData.user.items ?? []
    this.cachedItems = items.map((it) => this.toItemModel(it))
    const cs2 = items.find((it) => CS2_NAME_RE.test(it.name))
    if (!cs2) {
      return { measuredAt: new Date().toISOString(), ispLabel: null, candidates: [] }
    }

    // 크레딧은 아이템 쿼리에서
    const u0 = itemsData.user as { payCredits?: number }
    this.lastCredits = typeof u0.payCredits === 'number' ? u0.payCredits : this.lastCredits

    // 2) 경로 + 노드 건강
    const data = await this.gql<{
      user: {
        rttupdateLasttimeEpoch: number
        item: GqlItem
        staticNodeStatuses: NodeStatus[]
      }
    }>(qMeasure(cs2.iid))

    this.cs2 = data.user.item
    const stat = new Map(data.user.staticNodeStatuses.map((n) => [n.sid, n]))

    const candidates: RouteCandidate[] = (data.user.item.todayPathes ?? []).map((p) => {
      const sids = parsePathSids(p.path)
      const nodes: NodeInfo[] = sids.map((sid) => ({
        id: String(sid),
        name: stat.get(sid)?.location ?? `sid ${sid}`,
        region: regionOf(stat.get(sid)?.location ?? ''),
        costMultiplier: 1,
      }))
      const perNode = sids.map((sid) => stat.get(sid)).filter((n): n is NodeStatus => !!n)
      return {
        id: p.path,
        nodes,
        metrics: {
          avgRttMs: p.rttavg,
          jitterMs: p.rttstd,
          // 경로 손실은 미제공 → 구성 노드 손실의 최악값 (없으면 0)
          packetLossPct: perNode.length ? Math.max(...perNode.map((n) => n.usersPktloss)) : 0,
          samples: perNode.length ? Math.min(...perNode.map((n) => n.usersSuccess + n.usersFailure)) : 0,
        },
        // 종량제라 노드 배수 개념이 없다 — 홉 수를 상대 비용 근사로 사용
        costScore: Math.max(1, sids.length),
      }
    })

    this.lastCandidates = new Map(candidates.map((c) => [c.id, c]))
    const epoch = data.user.rttupdateLasttimeEpoch
    return {
      measuredAt: epoch ? new Date(epoch * 1000).toISOString() : new Date().toISOString(),
      ispLabel: null, // 미꾸라지가 회선 정보를 주지 않는다
      candidates,
    }
  }

  hasBackup(): boolean {
    try {
      return !!localStorage.getItem(BACKUP_KEY)
    } catch {
      return false
    }
  }

  private saveBackup(b: ConfBackup) {
    try {
      localStorage.setItem(BACKUP_KEY, JSON.stringify(b))
    } catch {
      /* localStorage 불가 환경 — 되돌리기만 비활성화됨 */
    }
  }

  private loadBackup(): ConfBackup | null {
    try {
      const raw = localStorage.getItem(BACKUP_KEY)
      return raw ? (JSON.parse(raw) as ConfBackup) : null
    } catch {
      return null
    }
  }

  async *apply(candidateId: string): AsyncGenerator<ApplyProgress, ApplyResult, void> {
    const candidate = this.lastCandidates.get(candidateId)
    if (!candidate || !this.cs2) {
      return { ok: false, error: '적용할 경로 정보를 찾지 못했어요. 다시 측정해 주세요.', rolledBack: false }
    }

    // 경로 → 슬롯 매핑 (실측 §8):
    //  2-hop [A,B]: 첫번째=A, 두번째=B
    //  1-hop [A]:   첫번째=자동(-1), 두번째=A — 미꾸라지 권고("두번째는 목적지 가까운 서버")
    const sids = candidate.nodes.map((n) => Number(n.id))
    const adnSidFrom = sids.length >= 2 ? sids[0] : -1
    const adnSidTo = sids.length >= 2 ? sids[1] : sids[0]
    return yield* this.submitConf(adnSidFrom, adnSidTo, candidateId)
  }

  async *revert(): AsyncGenerator<ApplyProgress, ApplyResult, void> {
    const b = this.loadBackup()
    if (!b) {
      return { ok: false, error: '되돌릴 백업이 없습니다.', rolledBack: false }
    }
    if (!this.cs2) {
      // 백업만으로도 되돌리기 가능해야 한다 — cs2 캐시가 없으면 measure로 채움
      try {
        await this.measure()
      } catch {
        /* 아래에서 cs2 검사 */
      }
    }
    if (!this.cs2 || this.cs2.iid !== b.iid) {
      return { ok: false, error: '백업이 현재 아이템과 일치하지 않습니다.', rolledBack: false }
    }
    return yield* this.submitConf(b.adnSidFrom, b.adnSidTo, undefined, /*isRevert*/ true)
  }

  private async *submitConf(
    adnSidFrom: number,
    adnSidTo: number,
    candidateId?: string,
    /** true면 백업을 덮어쓰지 않는다 (되돌리기·경로 새로고침) */
    keepBackup = false,
    /** 목적지 지역 변경. 기본은 현재 유지 */
    destinationRid?: number,
  ): AsyncGenerator<ApplyProgress, ApplyResult, void> {
    let status: MudrunStatus
    try {
      status = await this.mudrunStatus()
    } catch {
      return { ok: false, error: '미꾸라지 Launcher에 연결할 수 없습니다.', rolledBack: false }
    }
    if (!status.isSignedIn) {
      return { ok: false, error: '미꾸라지에 로그인돼 있지 않습니다.', rolledBack: false }
    }

    const cs2 = this.cs2!
    const targetRid = destinationRid ?? cs2.destinationRid
    // 적용 전 현재 설정 백업 (§9: 실패 시 기존 프로필 보존)
    if (!keepBackup) {
      this.saveBackup({
        iid: cs2.iid,
        adnmode: cs2.adnmode,
        autorefresh: cs2.autorefresh ?? 1,
        destinationRid: cs2.destinationRid,
        adnSidFrom: cs2.confSidfrom,
        adnSidTo: cs2.confSidto,
        savedAt: new Date().toISOString(),
      })
    }

    const itemConf = {
      iid: cs2.iid,
      active: 1,
      adnmode: 2, // Multi Path
      autorefresh: cs2.autorefresh ?? 1,
      destinationRid: targetRid,
      sidFrom: -1, // 기본 모드 슬롯 — 멀티패스에선 미사용
      adnSidFrom,
      adnSidTo,
    }

    yield { stage: 'saving', message: '미꾸라지 설정 저장' }
    try {
      // 대시보드와 동일하게: 로컬(히스토리) + 클라우드(실제 저장) 이중 기록
      await fetchJson(`${LOCAL_BASE}/do/db/item_conf`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(itemConf),
      }).catch(() => null) // 로컬 히스토리 실패는 치명적이지 않다

      const resp = await fetchJson<{ status: number; msg?: string; error?: string }>(
        `https://${this.apiServer}/item/conf`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: this.jwt! },
          body: JSON.stringify(itemConf),
        },
      )
      if (resp.status !== 200) {
        return { ok: false, error: resp.msg || resp.error || '저장이 거부됐습니다.', rolledBack: true }
      }
    } catch (e) {
      return { ok: false, error: `저장 실패: ${e instanceof Error ? e.message : e}`, rolledBack: true }
    }

    // 저장은 됐지만, 실행 중인 엔진에 반영하려면 재구성이 필요하다.
    // 대시보드의 "설정 구성 시작"(네) 버튼 = refreshRTAndGo → GET /do/rt/refresh.
    // 이걸 안 부르면 저장값과 실제 경로가 어긋난다 (2026-08-11 실측으로 발견).
    yield { stage: 'verifying-connection', message: 'Launcher 재구성 적용' }
    try {
      const s = await this.mudrunStatus()
      if (s.core_running) {
        // 응답 본문이 비어있을 수 있어 raw fetch (JSON 파싱 안 함)
        await httpFetch(`${LOCAL_BASE}/do/rt/refresh`, {
          signal: AbortSignal.timeout(FETCH_TIMEOUT),
        }).catch(() => null)
        await new Promise((r) => setTimeout(r, 1500)) // 재구성 반영 대기
      }
      // 연결 전(core_running=false)이면 저장만으로 충분 — 다음 연결 때 반영됨
    } catch {
      return { ok: false, error: '저장은 됐지만 Launcher 상태 확인에 실패했습니다.', rolledBack: false }
    }

    yield { stage: 'confirming-profile', message: '설정 반영 확인' }
    try {
      const rb = await this.gql<{ user: { item: GqlItem } }>(qReadback(cs2.iid))
      const it = rb.user.item
      const match =
        it.adnmode === 2 &&
        it.confSidfrom === adnSidFrom &&
        it.confSidto === adnSidTo &&
        it.destinationRid === targetRid
      if (!match) {
        return {
          ok: false,
          error: `반영 확인 실패 (저장 ${it.destinationName} ${it.confSidfrom}→${it.confSidto}, 기대 rid=${targetRid} ${adnSidFrom}→${adnSidTo})`,
          rolledBack: false,
        }
      }
      // 캐시 갱신 — 다음 변경의 백업이 이 상태를 저장하도록
      this.cs2 = {
        ...cs2,
        adnmode: 2,
        confSidfrom: adnSidFrom,
        confSidto: adnSidTo,
        destinationRid: targetRid,
        destinationName: it.destinationName,
      }
      return { ok: true, appliedCandidateId: candidateId, profileLabel: it.destinationName }
    } catch {
      return { ok: false, error: '저장은 됐지만 반영 확인 조회에 실패했습니다.', rolledBack: false }
    }
  }
}
