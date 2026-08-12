import type { Region } from './models'

/**
 * Valve SDR(Steam Datagram Relay) POP 대역 → 지역 판별.
 * 붙은 게임서버의 릴레이 IP로 "지금 어느 지역 서버에 있나"를 추정한다.
 *
 * 데이터: GetSDRConfig(appid=730) 스냅샷 (2026-08-12). /24 프리픽스 → POP 코드.
 * Valve가 POP을 옮기면 갱신 필요 — 런타임에 fetch로 보강 가능(refreshSdrMap).
 * 아시아 POP은 안정적이라 스냅샷으로 충분하다.
 */

/** /24 프리픽스 → POP 코드 */
export const SDR_PREFIX_MAP: Record<string, string> = {
  '146.66.152': 'seo', // Seoul (한국 홈 릴레이)
  '45.121.184': 'tyo', // Tokyo
  '103.28.54': 'hkg', // Hong Kong
  '103.10.124': 'sgp', // Singapore
  '103.10.125': 'syd', // Sydney
  '117.185.19': 'pvg', // Shanghai (Aliyun mobile)
  '61.152.104': 'pvg', // Shanghai (telecom)
  '180.163.126': 'pvg', // Shanghai
  '140.206.227': 'pvg', // Shanghai (unicom)
  '39.156.182': 'pek', // Beijing
  '114.113.213': 'pek',
  '111.206.90': 'pek',
  '112.45.45': 'ctu', // Chengdu
  '118.123.224': 'ctu',
  '101.206.160': 'ctu',
  '120.233.106': 'tgd', // Guangzhou
  '183.60.122': 'tgd',
  '58.254.163': 'tgd',
  '162.254.196': 'lhr', // London
  '155.133.226': 'fra', // Frankfurt
  '162.254.197': 'fra',
  '185.25.183': 'dxb', // Dubai
}

/** 한국 유저의 홈 릴레이 — 감지에서 게임서버가 아니라 항상 붙어있는 배경. */
export const HOME_POPS = new Set(['seo'])

/** POP 코드 → 표시 라벨 + 미꾸라지 목적지 이름 매칭 패턴 */
interface PopInfo {
  label: string
  /** 이 POP에 최적인 미꾸라지 목적지 이름 패턴 (없으면 자동전환 불가, 감지만) */
  destPattern?: RegExp
}
export const POP_INFO: Record<string, PopInfo> = {
  seo: { label: '한국' }, // 국내 — 릴레이 이득 없음(자동전환 안 함)
  tyo: { label: '일본', destPattern: /^japan$/i },
  hkg: { label: '홍콩', destPattern: /^hong kong$/i },
  sgp: { label: '싱가포르', destPattern: /^singapore$/i },
  pvg: { label: '중국 상하이', destPattern: /shanghai/i },
  pek: { label: '중국 베이징', destPattern: /shanghai/i }, // 미꾸라지 중국 공식=상하이
  ctu: { label: '중국 청두', destPattern: /shanghai/i },
  tgd: { label: '중국 광동', destPattern: /^hong kong$/i }, // 광저우는 홍콩 릴레이가 가까움
  syd: { label: '시드니', destPattern: /^sydney$/i },
  fra: { label: '프랑크푸르트', destPattern: /frankfurt/i },
  lhr: { label: '런던' },
  dxb: { label: '두바이', destPattern: /middle east/i },
}

/** IP → POP 코드 (/24 매칭). 못 찾으면 null */
export function popOfIp(ip: string): string | null {
  const m = /^(\d{1,3}\.\d{1,3}\.\d{1,3})\./.exec(ip)
  if (!m) return null
  return SDR_PREFIX_MAP[m[1]] ?? null
}

export interface Detection {
  /** 감지된 게임서버 지역 POP (홈 제외). 없으면 null */
  code: string | null
  label: string | null
  /** 매칭되는 미꾸라지 목적지 rid (regions에서 찾음). 없으면 null */
  rid: number | null
  /** 홈(한국) 릴레이만 잡혔나 — 국내 서버이거나 게임 미접속 */
  homeOnly: boolean
  /** 감지에 쓰인 POP 코드 전부 (디버그) */
  pops: string[]
}

/**
 * netstat/로그에서 나온 IP 목록 → 게임서버 지역 판별.
 * 홈(seo) 릴레이는 항상 붙어있으므로, 홈이 아닌 POP을 게임서버로 본다.
 */
export function detectFromIps(ips: string[], regions: Region[]): Detection {
  const pops = [...new Set(ips.map(popOfIp).filter((c): c is string => !!c))]
  const foreign = pops.filter((c) => !HOME_POPS.has(c))
  const homeOnly = pops.length > 0 && foreign.length === 0

  // 게임서버 POP: 홈이 아닌 것 중 첫번째 (보통 하나만 잡힘)
  const code = foreign[0] ?? null
  if (!code) return { code: null, label: null, rid: null, homeOnly, pops }

  const info = POP_INFO[code]
  const label = info?.label ?? code
  let rid: number | null = null
  if (info?.destPattern) {
    rid = regions.find((r) => info.destPattern!.test(r.name))?.rid ?? null
  }
  return { code, label, rid, homeOnly, pops }
}
