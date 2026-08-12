import { describe, expect, it } from 'vitest'
import type { Region } from './models'
import { detectFromIps, popOfIp } from './sdr'

const REGIONS: Region[] = [
  { rid: 209427, name: 'Asia (Singapore - Faceit)', label: 'FACEIT 싱가포르', kind: 'faceit', current: false },
  { rid: 193072, name: 'Hong Kong', label: '홍콩', kind: 'official', current: false },
  { rid: 201286, name: 'Japan', label: '일본', kind: 'official', current: true },
  { rid: 220228, name: 'China, Shanghai', label: '중국 상하이', kind: 'official', current: false },
  { rid: 194166, name: 'Singapore', label: '싱가포르', kind: 'official', current: false },
]

describe('popOfIp', () => {
  it('SDR 프리픽스를 POP 코드로 매핑한다', () => {
    expect(popOfIp('45.121.184.6')).toBe('tyo')
    expect(popOfIp('103.28.54.182')).toBe('hkg')
    expect(popOfIp('146.66.152.36')).toBe('seo')
    expect(popOfIp('117.185.19.1')).toBe('pvg')
  })
  it('모르는 IP는 null', () => {
    expect(popOfIp('8.8.8.8')).toBeNull()
    expect(popOfIp('192.168.0.1')).toBeNull()
  })
})

describe('detectFromIps', () => {
  it('홈(서울) + 게임(도쿄) → 게임서버는 일본, rid 매칭', () => {
    const d = detectFromIps(['146.66.152.36', '45.121.184.6'], REGIONS)
    expect(d.code).toBe('tyo')
    expect(d.label).toBe('일본')
    expect(d.rid).toBe(201286)
    expect(d.homeOnly).toBe(false)
  })

  it('서울만 잡히면 homeOnly (국내 서버 or 미접속)', () => {
    const d = detectFromIps(['146.66.152.36'], REGIONS)
    expect(d.homeOnly).toBe(true)
    expect(d.code).toBeNull()
    expect(d.rid).toBeNull()
  })

  it('홍콩 게임서버 → 홍콩 rid', () => {
    const d = detectFromIps(['103.28.54.10'], REGIONS)
    expect(d.code).toBe('hkg')
    expect(d.rid).toBe(193072)
  })

  it('중국 상하이 POP → 미꾸라지 중국(상하이) rid', () => {
    const d = detectFromIps(['117.185.19.9'], REGIONS)
    expect(d.label).toBe('중국 상하이')
    expect(d.rid).toBe(220228)
  })

  it('광저우(tgd) → 홍콩 릴레이로 매핑 (지리적으로 가까움)', () => {
    const d = detectFromIps(['120.233.106.5'], REGIONS)
    expect(d.label).toBe('중국 광동')
    expect(d.rid).toBe(193072) // 홍콩
  })

  it('매칭 목적지가 목록에 없으면 rid는 null (감지만)', () => {
    const noJapan = REGIONS.filter((r) => r.rid !== 201286)
    const d = detectFromIps(['45.121.184.6'], noJapan)
    expect(d.code).toBe('tyo')
    expect(d.label).toBe('일본')
    expect(d.rid).toBeNull()
  })

  it('아무 SDR IP도 없으면 전부 null', () => {
    const d = detectFromIps(['8.8.8.8', '1.1.1.1'], REGIONS)
    expect(d.code).toBeNull()
    expect(d.homeOnly).toBe(false)
    expect(d.pops).toEqual([])
  })
})
