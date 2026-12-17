import type { ApiClient } from './client'
import { ApiError } from './errors'
import type { RawDhcpLease } from './parsers'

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
type Pending = { section: string; mac: string; ip: string; action: 'add' | 'remove'; deadline: number }
const PREFIX = 'mywrt_lease_'
const TIMEOUT = 90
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
function isEmpty(changes: Record<string, Delta[]>): boolean {
  return Object.values(changes).every(d => d.length === 0)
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

export function createReservationApi(client: ApiClient) {
  // This state is strictly in memory, scoped to the native authenticated SID.
  // rpcd owns the rollback timer even if the browser closes or goes offline.
  let owner = client.currentSession
  let pending: Pending | null = null
  let busy = false
  let uncertainUntil = 0
  function session() {
    const current = client.currentSession
    if (!current || !client.isAuthenticated || client.mode !== 'router') throw new ApiError('auth', '需要真实路由器登录')
    if (owner !== current) {
      owner = current
      pending = null
      uncertainUntil = 0
    }
    return current
  }
  async function snapshot(): Promise<ReservationSnapshot> {
    const sid = session()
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
  async function stage(action: 'add' | 'remove', macInput: string, ip: string): Promise<Pending> {
    const sid = session()
    if (busy || pending || Date.now() < uncertainUntil) throw new ApiError('invalid', '已有配置操作，请先确认或等待自动回滚')
    const mac = normalizedMac(macInput)
    if (!validMac(mac) || !validIp(ip)) throw new ApiError('invalid', '无效的 MAC 或 IPv4 地址')
    const section = PREFIX + mac.replaceAll(':', '').toLowerCase()
    busy = true
    let applyAttempted = false
    let writeAttempted = false
    const checkOwner = () => {
      if (client.currentSession !== sid) throw new ApiError('auth', '会话已改变')
    }
    try {
      const state = await snapshot()
      if (!state.canWrite) throw new ApiError('permission', '当前账号没有原生 DHCP 配置权限')
      if (action === 'add' && !state.candidates.some(l => l.mac === mac && l.ip === ip))
        throw new ApiError('invalid', '当前有效租约已变化，或 MAC/IP 与已有静态绑定冲突')
      if (action === 'remove' && !state.entries.some(e => e.managed && e.section === section && e.ip === ip))
        throw new ApiError('invalid', '只允许移除 MyWrt 创建的对应静态绑定')
      const raw = await client.callRead('uci', 'get', { config: 'dhcp' })
      const sections = valuesMap(raw)
      if (action === 'add' && Object.hasOwn(sections, section)) throw new ApiError('invalid', '目标配置段已存在')
      if (!isEmpty(readChanges(await client.callRead('uci', 'changes'))))
        throw new ApiError('invalid', '当前会话有未提交配置，请先在原生 LuCI 中处理')
      checkOwner()
      writeAttempted = true
      if (action === 'add') {
        await client.callWrite('uci', 'add', { config: 'dhcp', type: 'host', name: section, values: { mac, ip } })
      } else {
        await client.callWrite('uci', 'delete', { config: 'dhcp', section })
      }
      checkOwner()
      if (!matchesReservationDelta(await client.callRead('uci', 'changes'), section, mac, ip, action === 'remove'))
        throw new ApiError('invalid', '暂存变化与预期不一致，已停止应用')
      checkOwner()
      applyAttempted = true
      const started = Date.now()
      uncertainUntil = started + (TIMEOUT + 25) * 1000
      // Start the countdown before the request; never overstate the native window.
      pending = { section, mac, ip, action, deadline: started + TIMEOUT * 1000 }
      await client.callWrite('uci', 'apply', { rollback: true, timeout: TIMEOUT }, { timeout: 20_000 })
      checkOwner()
      if (!isEmpty(readChanges(await client.callRead('uci', 'changes'))))
        throw new ApiError('invalid', '临时应用后仍存在暂存变化，禁止确认')
      checkOwner()
      return pending
    } catch (e) {
      // Never revert another operation's delta, and never retry an uncertain apply.
      if (writeAttempted && !applyAttempted && client.currentSession === sid) {
        try {
          const raw = await client.callRead('uci', 'changes')
          if (matchesReservationDelta(raw, section, mac, ip, action === 'remove') && client.currentSession === sid)
            await client.callWrite('uci', 'revert', { config: 'dhcp' })
        } catch { /* refuse future applies if the staged changes remain */ }
      }
      if (applyAttempted && pending) pending.deadline = Date.now()
      throw e
    } finally {
      busy = false
    }
  }
  function currentPending(): Pending | null {
    session()
    return pending
  }
  async function discardRolledBackDelta(sid: ReturnType<typeof session>, p: Pending): Promise<void> {
    const raw = await client.callRead('uci', 'changes')
    if (client.currentSession !== sid) throw new ApiError('auth', '会话已改变')
    if (isEmpty(readChanges(raw))) return
    if (!matchesReservationDelta(raw, p.section, p.mac, p.ip, p.action === 'remove'))
      throw new ApiError('invalid', '发现不属于本次操作的暂存变化，未清理')
    // Native rollback restores the session delta as well as the config backup.
    // Discard only our own exact delta; never commit it a second time.
    await client.callWrite('uci', 'revert', { config: 'dhcp' })
  }
  async function cleanup(): Promise<void> {
    const sid = session()
    if (busy || !pending || Date.now() < uncertainUntil)
      throw new ApiError('invalid', '请等待路由器原生回滚窗口结束')
    busy = true
    try {
      await discardRolledBackDelta(sid, pending)
      pending = null
      uncertainUntil = 0
    } finally { busy = false }
  }
  async function finish(keep: boolean): Promise<void> {
    const sid = session()
    const p = currentPending()
    if (busy || !p || Date.now() >= p.deadline) throw new ApiError('invalid', '没有可确认的临时配置，需重新读取状态')
    busy = true
    try {
      if (keep) {
        const raw = await client.callRead('uci', 'changes')
        if (!isEmpty(readChanges(raw))) throw new ApiError('invalid', '仍有暂存配置，禁止确认')
        const entries = parseReservations(await client.callRead('uci', 'get', { config: 'dhcp' }))
        const present = entries.some(e => e.managed && e.section === p.section && e.ip === p.ip)
        if (present !== (p.action === 'add')) throw new ApiError('invalid', '路由器配置与预期不一致，禁止确认')
        if (client.currentSession !== sid || Date.now() >= p.deadline) throw new ApiError('auth', '会话或确认窗口已失效')
      }
      await client.callWrite('uci', keep ? 'confirm' : 'rollback', {}, { timeout: 20_000 })
      if (client.currentSession !== sid) throw new ApiError('auth', '会话已改变，请重新读取状态')
      if (!keep) await discardRolledBackDelta(sid, p)
      pending = null
      uncertainUntil = 0
    } catch (e) {
      // Do not repeat a mutating RPC on timeout. Re-read after the native timer.
      p.deadline = Date.now()
      throw e
    } finally { busy = false }
  }
  return { snapshot, stage, currentPending, finish, cleanup }
}
