import type { AppStatus, ApplyProgress, ApplyResult, Measurement, Region } from './models'
import type { Detection } from './sdr'

/** 자동 모드용 감지 결과 */
export interface DetectResult {
  detection: Detection
  /** 게임 트래픽이 활발한가 (매치 진행 중). 이때는 자동 전환을 미룬다 */
  gameActive: boolean
  /** 감지 소스 — 'log'(CS2 콘솔로그) / 'netstat' / null(감지 불가) */
  source: 'log' | 'netstat' | null
}

/** 지역별 실시간 체감핑 (자동 모드 대시보드) */
export interface RegionPing {
  rid: number
  ms: number
}

/**
 * 미꾸라지 클라이언트 경계.
 *
 * 구현체:
 *  - MockMudfishClient (mock.ts) — 지금. UI/알고리즘 개발용.
 *  - 실제 클라이언트 — Phase 0 실측(docs/mudfish-api-discovery.md)이 GO로
 *    끝난 뒤에만 작성한다. Tauri에서는 Rust 쪽이 로컬 대시보드에 HTTP를 보내고
 *    프론트는 invoke로 이 인터페이스를 채운다.
 *
 * 어떤 구현체든 지켜야 하는 것:
 *  - cs2Running이면 apply는 거부된다 (게임 중 라우팅 변경 금지)
 *  - apply 실패 시 기존 설정이 보존되어야 한다
 */
export interface MudfishClient {
  getStatus(): Promise<AppStatus>

  /** 선택 가능한 지역 프로필 목록 (미꾸라지 아이템의 목적지들). 현재 활성 표시 포함 */
  listRegions(): Promise<Region[]>

  /**
   * 목적지 지역을 전환한다 (destinationRid 변경 + 엔진 재구성).
   * 릴레이는 자동선택(-1)으로 둔다 — 특정 경로 고정은 apply로.
   */
  switchRegion(rid: number): AsyncGenerator<ApplyProgress, ApplyResult, void>

  /** 현재 목적지 기준 후보 경로 + 측정값. 측정이 없으면 candidates는 빈 배열 */
  measure(): Promise<Measurement>

  /**
   * 경로 적용. 진행 단계를 yield하고 최종 결과를 return한다.
   * 실패해도 throw하지 않는다 — ApplyResult.ok=false로 돌려준다.
   * 구현체는 적용 전 기존 설정을 백업해야 한다 (§9: 실패 시 기존 프로필 보존).
   */
  apply(candidateId: string): AsyncGenerator<ApplyProgress, ApplyResult, void>

  /**
   * 현재 설정을 그대로 다시 적용 (엔진 재구성).
   * 게임 중 핑이 튈 때 "경로 새로고침" — 사용자가 ExitLag에서 손으로 하던 그 절차.
   */
  refreshRoute(): AsyncGenerator<ApplyProgress, ApplyResult, void>

  /**
   * 지금 붙은 게임서버 지역을 감지 (자동 모드).
   * Tauri에서만 동작(netstat/CS2 로그). 브라우저 개발 모드에선 null.
   */
  detect(regions: Region[]): Promise<DetectResult | null>

  /** 지역별 실시간 체감핑 — 프로필 전환 없이 pingstat에서 전 지역 한 번에 */
  liveRegionPings(): Promise<RegionPing[]>

  /** 마지막 변경 이전 설정으로 되돌릴 수 있는가 */
  hasBackup(): boolean

  /** 백업해 둔 이전 설정으로 복원 */
  revert(): AsyncGenerator<ApplyProgress, ApplyResult, void>
}
