import type { ApiClient } from './client'
import { ApiError } from './errors'
import type { RawDhcpLease } from './parsers'
import { createUciTransaction, type UciTransaction } from './uci-transaction'

type Section = Record<string, unknown>
type Delta = unknown[]
export interface Reservation {
  section: string
  macs: string[]
  ip: string
  name: string
  managed: boolean
}
export interface LeaseCandidate { mac: string; ip: string; name: string }
export interface ReservationSnapshot {
  entries: Reservation[]
  candidates: LeaseCandidate[]
  canWrite: boolean
}
const PREFIX = 'mywrt_lease_'
const validMac = (v: string) => /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(v) && !['00:00:00:00:00:00', 'FF:FF:FF:FF:FF:FF'].includes(v) && !(parseInt(v.slice(0, 2), 16) & 1)
function validIp(v: string): boolean {
  const parts = v.split('.')
  return parts.length === 4 && parts.every(p => /^(0|[1-9][0-9]{0,2})$/.test(p) && Number(p) <= 255) &&
    Number(parts[0]) > 0 && Number(parts[0]) < 224 && Number(parts[0]) !== 127 && !(parts[0] === '169' && parts[1] === '254')
}
function normalizedMac(v: unknown): string { return typeof v === 'string' ? v.trim().toUpperCase() : '' }
function valuesMap(raw: unknown): Record<string, Section> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new ApiError('invalid', '无法读取 DHCP 配置')
  const v = (raw as { values?: unknown }).values
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new ApiError('invalid', 'DHCP 配置响应无效')
  return v as Record<string, Section>
}
export function parseReservations(raw: unknown): Reservation[] {
  return Object.entries(valuesMap(raw)).filter(([, v]) => v && v['.type'] === 'host').map(([section, v]) => {
    const macs = (Array.isArray(v.mac) ? v.mac : typeof v.mac === 'string' ? v.mac.split(/\s+/) : [])
      .map(normalizedMac).filter(Boolean)
    const ip = typeof v.ip === 'string' ? v.ip : ''
    return { section, macs, ip, name: typeof v.name === 'string' ? v.name : '',
      managed: macs.length === 1 && validMac(macs[0]!) && validIp(ip) && typeof v.mac === 'string' &&
        Object.keys(v).every(k => k.startsWith('.') || k === 'mac' || k === 'ip') &&
        section === PREFIX + macs[0]!.replaceAll(':', '').toLowerCase() }
  })
}
export function parseLeaseCandidates(raw: unknown): LeaseCandidate[] {
  const leases = (raw as { dhcp_leases?: RawDhcpLease[] } | null)?.dhcp_leases
  if (!Array.isArray(leases)) throw new ApiError('invalid', '无法确认当前 DHCP 租约')
  const valid = leases.flatMap(l => {
    const mac = normalizedMac(l?.macaddr)
    const ip = typeof l?.ipaddr === 'string' ? l.ipaddr : ''
    return validMac(mac) && validIp(ip) && typeof l.expires === 'number' && l.expires > 0
      ? [{ mac, ip, name: typeof l.hostname === 'string' ? l.hostname : '' }] : []
  })
  const counts = new Map<string, number>()
  for (const l of valid) for (const key of [l.mac, l.ip]) counts.set(key, (counts.get(key) ?? 0) + 1)
  return valid.filter(l => counts.get(l.mac) === 1 && counts.get(l.ip) === 1)
}
function readChanges(raw: unknown): Record<string, Delta[]> {
  const changes = (raw as { changes?: unknown } | null)?.changes
  if (!changes || typeof changes !== 'object' || Array.isArray(changes) ||
      Object.values(changes).some(v => !Array.isArray(v) || v.some(d => !Array.isArray(d))))
    throw new ApiError('invalid', '无法核对暂存配置')
  return changes as Record<string, Delta[]>
}
// rpcd emits UCI_CMD_CHANGE for named sections and UCI_CMD_ADD for anonymous ones.
// Verify each tuple and the exact intended values, never apply unrelated deltas.
export function matchesReservationDelta(raw: unknown, section: string, mac: string, ip: string, remove: boolean): boolean {
  const all = readChanges(raw)
  if (Object.entries(all).some(([k, v]) => k !== 'dhcp' && v.length)) return false
  const ds = all.dhcp ?? []
  if (remove) return ds.length === 1 && ds[0]?.length === 2 && ds[0][0] === 'remove' && ds[0][1] === section
  if (ds.length !== 3) return false
  const type = ds.filter(d => d.length === 3 && (d[0] === 'set' || d[0] === 'add') && d[1] === section && d[2] === 'host')
  const option = (name: string, value: string) => ds.filter(d => d.length === 4 && d[0] === 'set' && d[1] === section && d[2] === name && d[3] === value).length === 1
  return type.length === 1 && option('mac', mac) && option('ip', ip)
}

export function createReservationApi(client: ApiClient, tx: UciTransaction = createUciTransaction(client)) {
  async function snapshot(): Promise<ReservationSnapshot> {
    const sid = client.currentSession
    if (!sid || !client.isAuthenticated || client.mode !== 'router') throw new ApiError('auth', '需要真实路由器登录')
    const [raw, leases, ...access] = await Promise.all([
      client.callRead('uci', 'get', { config: 'dhcp' }),
      client.callRead('luci-rpc', 'getDHCPLeases', { family: 4 }),
      client.checkAccess('uci', 'dhcp', 'write'),
      ...['get', 'changes', 'add', 'delete', 'apply', 'confirm', 'rollback', 'revert'].map(fn => client.checkAccess('ubus', 'uci', fn)),
    ])
    if (client.currentSession !== sid) throw new ApiError('auth', '会话已改变')
    const entries = parseReservations(raw)
    const candidates = parseLeaseCandidates(leases).filter(l => !entries.some(e => e.macs.includes(l.mac) || e.ip === l.ip))
    return { entries, candidates, canWrite: access.every(Boolean) }
  }

  async function stage(action: 'add' | 'remove', macInput: string, ip: string) {
    return tx.run(async () => {
      const mac = normalizedMac(macInput)
      if (!validMac(mac) || !validIp(ip)) throw new ApiError('invalid','无效 MAC 或 IPv4 地址')
      const section = PREFIX + mac.replaceAll(':','').toLowerCase()
      const state = await snapshot()
      if (!state.canWrite) throw new ApiError('permission','缺少原生 DHCP 权限')
      if (action === 'add' && !state.candidates.some(l=>l.mac===mac && l.ip===ip)) throw new ApiError('invalid','租约已变化或绑定冲突')
      if (action === 'remove' && !state.entries.some(e=>e.managed && e.section===section && e.ip===ip)) throw new ApiError('invalid','只允许删除 MyWrt 绑定')
      const raw=await client.callRead('uci','get',{config:'dhcp'})
      const sections=valuesMap(raw)
      if (action==='add' && Object.hasOwn(sections,section)) throw new ApiError('invalid','目标配置段已存在')
      return {
        config:'dhcp', method:action==='add'?'add':'delete',
        args:action==='add'?{type:'host',name:section,values:{mac,ip}}:{section},
        label:(action==='add'?'固定 IP ':'移除固定 IP ')+mac+' · '+ip,
        matches:(delta)=>matchesReservationDelta(delta,section,mac,ip,action==='remove'),
        verify:(values)=>action==='remove' ? !Object.hasOwn(values,section) :
          parseReservations({values}).some(e=>e.managed && e.section===section && e.ip===ip),
      }
    })
  }
  return {snapshot,stage,currentPending:tx.currentPending,finish:tx.finish,cleanup:tx.cleanup}
}
