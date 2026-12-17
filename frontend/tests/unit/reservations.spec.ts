import {createUciTransaction,scalarBatchPlan,exactBatch,type UciBatchEdit} from '@/api/uci-transaction'
import { describe, expect, it, vi } from 'vitest'
import { ApiClient } from '@/api/client'
import type { Transport } from '@/api/transport'
import { createReservationApi, matchesReservationDelta, parseLeaseCandidates, parseReservations } from '@/api/reservations'
const mac = '02:00:00:00:00:01', ip = '192.168.88.101', section = 'mywrt_lease_020000000001'
const delta = { changes: { dhcp: [['set',section,'host'], ['set',section,'mac',mac], ['set',section,'ip',ip]] } }
const lease = { dhcp_leases: [{ macaddr: mac, ipaddr: ip, expires: 600 }] }
function setup(extra: Record<string, unknown> = {}) {
  const calls: { method: string; args: unknown }[] = []
  let staged = false
  let applied = false
  const call = vi.fn(async (_sid: string, object: string, method: string, args?: Record<string, unknown>) => {
    calls.push({ method, args })
    if (object === 'session' && method === 'login') return { ubus_rpc_session: 'sid-test', expires: 1800 }
    if (object === 'session' && method === 'access') return { access: extra.denied !== true }
    if (object === 'luci-rpc') return lease
    if (object === 'mywrt.update' && method === 'status') return { ok: true, state: 'idle' }
    if (method === 'get') return { values: extra.values ?? (applied ? { [section]: { '.type': 'host', mac, ip } } : {}) }
    if (method === 'changes') return extra.changes ?? (staged ? delta : { changes: {} })
    if (method === 'add') { staged = true; return { section } }
    if (method === 'apply') { staged = false; applied = true }
    if (method === 'rollback') { staged = true; applied = false }
    if (method === 'revert') staged = false
    return {}
  })
  const client = new ApiClient({ kind: 'router', call: call as Transport['call'] })
  return { client, calls, api: createReservationApi(client) }
}
describe('native DHCP reservation transaction', () => {
  it('parses existing bindings and rejects duplicate, invalid, expired leases', () => {
    expect(parseReservations({values:{x:{'.type':'host',mac:[mac],ip}}})[0]?.managed).toBe(false)
    expect(parseLeaseCandidates({dhcp_leases:[...lease.dhcp_leases, ...lease.dhcp_leases]})).toEqual([])
    expect(parseLeaseCandidates({dhcp_leases:[{macaddr:mac,ipaddr:'999.1.1.1',expires:1}]})).toEqual([])
    expect(parseLeaseCandidates({dhcp_leases:[{macaddr:mac,ipaddr:ip,expires:0}]})).toEqual([])
    expect(matchesReservationDelta(delta, section, mac, ip, false)).toBe(true)
    expect(matchesReservationDelta({changes:{...delta.changes,network:[['set','lan','ipaddr','x']]}},section,mac,ip,false)).toBe(false)
    expect(matchesReservationDelta({changes:{dhcp:[...delta.changes.dhcp,['set',section,'name','unexpected']]}},section,mac,ip,false)).toBe(false)
  })
  it('uses native rollback-protected apply and only explicit confirmation', async () => {
    const {client,calls,api} = setup()
    await client.login('root','test')
    await api.stage('add',mac,ip)
    expect(calls.find(c=>c.method==='apply')?.args).toEqual({rollback:true,timeout:90})
    expect(calls.some(c=>c.method==='confirm')).toBe(false)
    await api.finish(true)
    expect(calls.filter(c=>c.method==='confirm')).toHaveLength(1)
    expect(calls.some(c=>c.method==='commit')).toBe(false)
  })
  it('refuses existing pending changes, conflicting addresses and denied permissions before any write', async () => {
    for (const extra of [{changes:{changes:{network:[['set','lan','ipaddr','x']]}}},{values:{x:{'.type':'host',mac:'02:00:00:00:00:02',ip}}},{denied:true}]) {
      const {client,calls,api} = setup(extra)
      await client.login('root','test')
      await expect(api.stage('add',mac,ip)).rejects.toThrow()
      expect(calls.some(c=>['add','apply','commit','delete'].includes(c.method))).toBe(false)
    }
  })
  it('explicitly rolls back without confirming', async () => {
    const {client,calls,api} = setup()
    await client.login('root','test')
    await api.stage('add',mac,ip)
    await api.finish(false)
    expect(calls.filter(c=>c.method==='rollback')).toHaveLength(1)
    expect(calls.filter(c=>c.method==='revert')).toHaveLength(1)
    expect(calls.some(c=>c.method==='confirm')).toBe(false)
  })
})

it('stages cross-config scalar migration under one rollback-protected apply',async()=>{
 const edits:UciBatchEdit[]=[{config:'network',section:'lan',type:'interface',before:{ipaddr:'192.168.88.1'},values:{ipaddr:'192.168.90.1'}},{config:'dhcp',section:'host',type:'host',before:{ip:'192.168.88.20'},values:{ip:'192.168.90.20'}}]
 const calls:string[]=[],staged:Record<string,unknown[][]>={};let applied=false
 const call=vi.fn(async(_sid:string,obj:string,method:string,args?:Record<string,unknown>)=>{
  calls.push(method)
  if(obj==='session'&&method==='login')return {ubus_rpc_session:'sid-batch',expires:1800}
  if(obj==='session'&&method==='access')return {access:true}
  if(obj==='mywrt.update')return {ok:true,state:'idle'}
  if(method==='changes')return {changes:applied?{}:staged}
  if(method==='get'){const e=edits.find(e=>e.config===args?.config)!;return {values:{[e.section]:{'.type':e.type,...(applied?e.values:e.before)}}}}
  if(method==='set'){const e=edits.find(e=>e.config===args?.config)!;staged[e.config]=Object.entries(e.values).map(([k,v])=>['set',e.section,k,v])}
  if(method==='apply')applied=true
  if(method==='rollback')applied=false
  if(method==='revert')delete staged[String(args?.config)]
  return {}
 })
 const client=new ApiClient({kind:'router',call:call as Transport['call']});await client.login('root','test')
 const tx=createUciTransaction(client);await tx.run(async()=>scalarBatchPlan(edits,'migration'))
 expect(calls.filter(c=>c==='apply')).toHaveLength(1)
 expect(calls.filter(c=>c==='set')).toHaveLength(2)
 await tx.finish(false)
 expect(calls.filter(c=>c==='revert')).toHaveLength(2)
 expect(exactBatch({changes:{...staged,firewall:[['set','bad','target','ACCEPT']]}},edits)).toBe(false)
})
