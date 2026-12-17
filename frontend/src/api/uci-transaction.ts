import type { ApiClient } from './client'
import { ApiError } from './errors'
import type { SessionInfo } from '@/types/models'

export type UciSection = Record<string, unknown>
export type UciDelta = unknown[]
export interface UciBatchEdit {config:'network'|'dhcp'|'firewall';section:string;type:string;before:Record<string,string>;values:Record<string,string>}
export interface UciPlan {
  config: 'dhcp' | 'firewall' | 'network' | 'system' | 'nikki' | 'wireless' | 'fwx' | 'mac_blacklist' | 'tailscale' | 'uhttpd' | 'dropbear'
  verifyType?: 'lan_access_control' | 'wifi-iface' | 'macfilter' | 'appfilter' | 'record' | 'wifi-device' | 'settings' | 'proxy' | 'uhttpd' | 'dropbear' | 'subscription' | 'subscription_header' | 'config'
  method: 'add' | 'delete' | 'set' | 'order'
  args: Record<string, unknown>
  label: string
  matches: (raw: unknown) => boolean
  verify: (sections: Record<string, UciSection>) => boolean
  verifyRuntime?: () => Promise<boolean>
  batch?: UciBatchEdit[]
}
export interface PendingConfig { label: string; deadline: number; recoverAfter: number }
type Active = { plan: UciPlan; sid: SessionInfo; status: PendingConfig; confirmedApply: boolean }
const TIMEOUT = 90
export function uciValues(raw: unknown): Record<string, UciSection> {
  const v = (raw as { values?: unknown } | null)?.values
  if (!v || typeof v !== 'object' || Array.isArray(v) ||
      Object.values(v).some(s => !s || typeof s !== 'object' || Array.isArray(s)))
    throw new ApiError('invalid', '无法核对原生 UCI 配置')
  return v as Record<string, UciSection>
}
export function uciChanges(raw: unknown): Record<string, UciDelta[]> {
  const changes = (raw as { changes?: unknown } | null)?.changes
  if (!changes || typeof changes !== 'object' || Array.isArray(changes) ||
      Object.values(changes).some(v => !Array.isArray(v) || v.some(d => !Array.isArray(d))))
    throw new ApiError('invalid', '无法核对暂存配置')
  return changes as Record<string, UciDelta[]>
}
export function noChanges(raw: unknown): boolean {
  return Object.values(uciChanges(raw)).every(d => d.length === 0)
}
export function exactDeltas(raw: unknown, config: string, expected: UciDelta[]): boolean {
  const all = uciChanges(raw)
  if (Object.entries(all).some(([k, v]) => k !== config && v.length)) return false
  const ds = all[config] ?? []
  // Preserve order within an option's list, while allowing independent scalar
  // options to appear in a different order in the native delta.
  const groups = (items: UciDelta[]) => {
    const out = new Map<string, string[]>()
    for (const d of items) {
      const key = JSON.stringify([d[1], d.length >= 4 || (d[0] === 'remove' && d.length === 3) ? d[2] : null])
      const list = out.get(key) ?? []
      list.push(JSON.stringify(d))
      out.set(key, list)
    }
    return JSON.stringify([...out.entries()].sort(([a], [b]) => a.localeCompare(b)))
  }
  return ds.length === expected.length && groups(ds) === groups(expected)
}
export function exactBatch(raw:unknown,edits:readonly UciBatchEdit[]):boolean{
  const all=uciChanges(raw),expected:Record<string,UciDelta[]>={}
  for(const e of edits){const ds=(expected[e.config]??=[]);for(const [k,v] of Object.entries(e.values))ds.push(['set',e.section,k,v])}
  if(Object.entries(all).some(([k,v])=>v.length&&!Object.hasOwn(expected,k)))return false
  return Object.entries(expected).every(([k,v])=>exactDeltas({changes:{[k]:all[k]??[]}},k,v))
}
export function scalarBatchPlan(edits:UciBatchEdit[],label:string):UciPlan{
  if(!edits.length||edits.length>64||new Set(edits.map(e=>e.config+'/'+e.section)).size!==edits.length||edits.some(e=>!['network','dhcp','firewall'].includes(e.config)||! /^[A-Za-z0-9_]{1,64}$/.test(e.section)||!Object.keys(e.values).length||Object.keys(e.values).some(k=>!Object.hasOwn(e.before,k)||typeof e.before[k]!=='string'||typeof e.values[k]!=='string'||e.values[k]===e.before[k])))throw new ApiError('invalid','批量迁移计划无效')
  const first=edits[0]!
  return {config:first.config,method:'set',args:{section:first.section,values:first.values},label,batch:edits,matches:raw=>exactBatch(raw,edits),verify:rows=>rows[first.section]?.['.type']===first.type&&Object.entries(first.values).every(([k,v])=>rows[first.section]?.[k]===v)}
}
export async function configPermissions(client: ApiClient, config: string, methods: string[]): Promise<boolean> {
  const results = await Promise.all([
    client.checkAccess('uci', config, 'write'),
    ...[...new Set(['get','changes','apply','confirm','rollback','revert',...methods])].map(m => client.checkAccess('ubus','uci',m)),
  ])
  return results.every(Boolean)
}
export function createUciTransaction(client: ApiClient) {
  let active: Active | null = null
  let busy = false
  let updateLocked = false
  // One local app instance owns either a native UCI transaction or package
  // mutation. A pending timer must never be interrupted by our own rpcd reload.
  function hasUnresolved(): boolean {
    return busy || updateLocked || !!(active && (active.sid === client.currentSession || Date.now() < active.status.recoverAfter))
  }
  async function guardUpdate<T>(fn:()=>Promise<T>):Promise<T> {
    if (updateLocked || hasUnresolved()) throw new ApiError('invalid','请先完成待确认配置或其他维护操作')
    updateLocked = true
    try { return await fn() } finally { updateLocked = false }
  }
  function session(): SessionInfo {
    const sid = client.currentSession
    if (!sid || !client.isAuthenticated || client.mode !== 'router') throw new ApiError('auth', '需要真实路由器登录')
    return sid
  }
  function same(sid: SessionInfo): void {
    if (client.currentSession !== sid) throw new ApiError('auth', '会话已改变')
  }
  function currentPending(): PendingConfig | null {
    return active && active.sid === client.currentSession ? { ...active.status } : null
  }
  async function verifyPlan(plan:UciPlan):Promise<boolean>{
    if(!plan.batch)return plan.verify(uciValues(await client.callRead('uci','get',{config:plan.config,...(plan.verifyType?{type:plan.verifyType}:{})})))
    for(const config of [...new Set(plan.batch.map(e=>e.config))]){
      const rows=uciValues(await client.callRead('uci','get',{config}))
      if(plan.batch.filter(e=>e.config===config).some(e=>rows[e.section]?.['.type']!==e.type||Object.entries(e.values).some(([k,v])=>rows[e.section]?.[k]!==v)))return false
    }
    return true
  }
  async function revertBatch(plan:UciPlan,sid:SessionInfo,allowPartial:boolean):Promise<void>{
    const raw=await client.callRead('uci','changes');same(sid)
    if(noChanges(raw))return
    const edits=plan.batch!
    const prefix=allowPartial?Array.from({length:edits.length},(_,i)=>edits.slice(0,i+1)).find(v=>exactBatch(raw,v)):exactBatch(raw,edits)?edits:undefined
    if(!prefix)throw new ApiError('invalid','发现其他暂存变化，未清理')
    const remaining=[...prefix]
    for(const config of [...new Set(prefix.map(e=>e.config))].reverse()){
      same(sid)
      if(!exactBatch(await client.callRead('uci','changes'),remaining))throw new ApiError('invalid','暂存变化已改变，停止清理')
      await client.callWrite('uci','revert',{config})
      for(let i=remaining.length-1;i>=0;i--)if(remaining[i]?.config===config)remaining.splice(i,1)
    }
    if(!noChanges(await client.callRead('uci','changes')))throw new ApiError('invalid','暂存清理未核对')
  }
  async function discard(a: Active): Promise<void> {
    if(a.plan.batch)return revertBatch(a.plan,a.sid,false)
    const raw = await client.callRead('uci','changes')
    same(a.sid)
    if (noChanges(raw)) return
    if (!a.plan.matches(raw)) throw new ApiError('invalid','发现其他暂存变化，未清理')
    await client.callWrite('uci','revert',{config:a.plan.config})
  }
  async function run(build: () => Promise<UciPlan>): Promise<PendingConfig> {
    const sid = session()
    if (active && active.sid !== sid && Date.now() >= active.status.recoverAfter) active = null
    if (busy || active || updateLocked) throw new ApiError('invalid','已有配置事务或软件包操作，请先完成')
    busy = true
    let plan: UciPlan | null = null
    let writeAttempted = false
    let applyAttempted = false
    try {
      if (!noChanges(await client.callRead('uci','changes'))) throw new ApiError('invalid','存在未提交配置，请先处理')
      // A package update may have been started before this app instance
      // opened. Refuse writes if its real server-side task is still active.
      const update = await client.callRead<Record<string,unknown>>('mywrt.update','status')
      if (update.ok === false || typeof update.state !== 'string' ||
          !['idle','completed','failed','cancelled','rolled-back'].includes(update.state))
        throw new ApiError('invalid','无法确认 MyWrt 软件包更新处于安全空闲状态')
      plan = await build()
      same(sid)
      if(plan.batch){
        for(const config of [...new Set(plan.batch.map(e=>e.config))])if(!await configPermissions(client,config,['set']))throw new ApiError('permission','缺少迁移涉及的原生配置权限')
        for(const config of [...new Set(plan.batch.map(e=>e.config))]){
          const rows=uciValues(await client.callRead('uci','get',{config}))
          if(plan.batch.filter(e=>e.config===config).some(e=>rows[e.section]?.['.type']!==e.type||Object.entries(e.before).some(([k,v])=>rows[e.section]?.[k]!==v)))throw new ApiError('invalid','迁移依赖已变化')
        }
      }else if (!await configPermissions(client,plan.config,[plan.method])) throw new ApiError('permission','缺少原生配置权限')
      if (!noChanges(await client.callRead('uci','changes'))) throw new ApiError('invalid','存在未提交配置，请先处理')
      same(sid)
      writeAttempted = true
      if(plan.batch){
        for(const [i,e] of plan.batch.entries()){
          same(sid)
          if(!exactBatch(await client.callRead('uci','changes'),plan.batch.slice(0,i)))throw new ApiError('invalid','迁移暂存变化不匹配')
          await client.callWrite('uci','set',{config:e.config,section:e.section,values:e.values})
          same(sid)
          if(!exactBatch(await client.callRead('uci','changes'),plan.batch.slice(0,i+1)))throw new ApiError('invalid','迁移暂存变化与预期不一致')
        }
      }else await client.callWrite('uci',plan.method,{...plan.args,config:plan.config})
      same(sid)
      if (!plan.matches(await client.callRead('uci','changes'))) throw new ApiError('invalid','暂存变化与预期不一致，禁止应用')
      same(sid)
      const now = Date.now()
      active = { plan, sid, status: { label: plan.label, deadline: now + TIMEOUT * 1000, recoverAfter: now + (TIMEOUT+25)*1000 }, confirmedApply:false }
      applyAttempted = true
      await client.callWrite('uci','apply',{rollback:true,timeout:TIMEOUT},{timeout:20_000})
      same(sid)
      if (!noChanges(await client.callRead('uci','changes')) ||
          !await verifyPlan(plan))
        throw new ApiError('invalid','应用结果与预期不一致，禁止确认')
      same(sid)
      active.confirmedApply = true
      return { ...active.status }
    } catch (e) {
      if (writeAttempted && !applyAttempted && plan && client.currentSession === sid) {
        try {
          if(plan.batch)await revertBatch(plan,sid,true)
          else {const raw = await client.callRead('uci','changes');if (plan.matches(raw) && client.currentSession === sid) await client.callWrite('uci','revert',{config:plan.config})}
        } catch { /* fail closed: residual changes block future operations */ }
      }
      if (applyAttempted && active) active.status.deadline = Date.now()
      throw e
    } finally { busy = false }
  }
  async function finish(keep:boolean):Promise<void> {
    const sid = session()
    const a = active
    if (busy || !a || a.sid !== sid || Date.now() >= a.status.deadline) throw new ApiError('invalid','确认窗口已结束或会话不匹配')
    busy = true
    try {
      if (keep) {
        if (!a.confirmedApply || !noChanges(await client.callRead('uci','changes')) ||
          !await verifyPlan(a.plan))
          throw new ApiError('invalid','配置状态不一致，禁止确认')
        if(a.plan.verifyRuntime&&!await a.plan.verifyRuntime())throw new ApiError('invalid','运行规则未核对，禁止确认；请等待原生回滚')
        same(sid)
        if (Date.now() >= a.status.deadline) throw new ApiError('invalid','确认窗口已结束')
      }
      await client.callWrite('uci',keep?'confirm':'rollback',{}, {timeout:20_000})
      same(sid)
      if (!keep) await discard(a)
      active = null
    } catch(e) { a.status.deadline = Date.now(); throw e }
    finally { busy = false }
  }
  async function cleanup():Promise<void> {
    const sid=session(), a=active
    if (busy || !a || a.sid!==sid || Date.now()<a.status.recoverAfter) throw new ApiError('invalid','请等待原生回滚窗口结束')
    busy=true
    try { await discard(a); active=null } finally {busy=false}
  }
  return {run,finish,cleanup,currentPending,hasUnresolved,guardUpdate}
}
export type UciTransaction = ReturnType<typeof createUciTransaction>
