import {isolationSpec} from '@/api/network-config'
import {describe,expect,it,vi} from 'vitest'
import {parseLanSubnet,validPool,portConflict,createNetworkConfigApi,restrictionDays} from '@/api/network-config'
import {createUciTransaction,exactDeltas} from '@/api/uci-transaction'
import {ApiClient} from '@/api/client'
import type {Transport} from '@/api/transport'
const lan={'.type':'interface',proto:'static',ipaddr:'192.168.88.1',netmask:'255.255.255.0'}
describe('LAN pool and port-forward safety',()=>{
  it('accepts a single contiguous static LAN subnet only',()=>{
    const s=parseLanSubnet(lan)!
    expect(s.prefix).toBe(24)
    expect(validPool(s,100,100,['192.168.88.101'])).toBe(true)
    expect(validPool(s,1,100,[])).toBe(false)
    expect(validPool(s,250,20,[])).toBe(false)
    expect(validPool(s,100,10,['192.168.88.120'])).toBe(false)
    expect(parseLanSubnet({...lan,netmask:'255.0.255.0'})).toBeNull()
    expect(parseLanSubnet({...lan,ipaddr:['192.168.88.1/24','192.168.89.1/24']})).toBeNull()
  })
  it('rejects ambiguous or overlapping redirects and WAN input accepts',()=>{
    expect(portConflict({a:{'.type':'redirect',src:'wan',proto:'tcp',src_dport:'8000-9000'}},'tcp',8080)).toBe(true)
    expect(portConflict({a:{'.type':'redirect',src:'wan',proto:'udp',src_dport:'8080'}},'tcp',8080)).toBe(false)
    expect(portConflict({a:{'.type':'rule',src:'wan',target:'ACCEPT',proto:'all'}},'tcp',8080)).toBe(true)
    expect(portConflict({a:{'.type':'rule',src:'wan',target:'ACCEPT',proto:'icmp'}},'tcp',8080)).toBe(false)
    expect(portConflict({a:{'.type':'redirect',src:'wan',proto:'tcp',src_dport:'!8080'}},'tcp',8080)).toBe(true)
  })
  it('shares a pending transaction across features and never auto-confirms',async()=>{
    const sections:Record<string,Record<string,unknown>>={system:{'.type':'system',hostname:'old'}}
    let deltas:unknown[][]=[]
    const call=vi.fn(async(_sid:string,obj:string,method:string,args?:Record<string,unknown>)=>{
      if(obj==='session'&&method==='login')return {ubus_rpc_session:'sid-test',expires:1800}
      if(obj==='session'&&method==='access')return {access:true}
      if(obj==='mywrt.update'&&method==='status')return {ok:true,state:'idle'}
      if(method==='get')return {values:sections}
      if(method==='changes')return {changes:deltas.length?{system:deltas}:{}}
      if(method==='set'){deltas=[['set','system','hostname','new']];return {}}
      if(method==='apply'){sections.system!.hostname='new';deltas=[];return {}}
      if(method==='confirm')return {}
      return {args}
    })
    const client=new ApiClient({kind:'router',call:call as Transport['call']})
    const tx=createUciTransaction(client),config=createNetworkConfigApi(client,tx)
    await client.login('root','fixture')
    await config.setSetting('hostname','new')
    expect(tx.currentPending()?.label).toContain('new')
    await expect(config.setSetting('hostname','next')).rejects.toThrow('已有配置事务')
    const upgrade=vi.fn(async()=>true)
    await expect(tx.guardUpdate(upgrade)).rejects.toThrow('待确认配置')
    expect(upgrade).not.toHaveBeenCalled()
    expect(call.mock.calls.some(c=>c[2]==='confirm')).toBe(false)
    await tx.finish(true)
    expect(tx.currentPending()).toBeNull()
    expect(await tx.guardUpdate(upgrade)).toBe(true)
    expect(call.mock.calls.filter(c=>c[2]==='confirm')).toHaveLength(1)
    expect(exactDeltas({changes:{system:[['set','system','hostname','new']]}},'system',[['set','system','hostname','new']])).toBe(true)
  })
})

it('validates weekday restrictions without implicit empty or duplicate schedules',()=>{
  expect(restrictionDays([5,1,3])).toEqual([1,3,5])
  for(const v of [[],[1,1],[7],[-1],[1.5]])expect(()=>restrictionDays(v)).toThrow()
})

it('only generates deterministic firewall include paths for unicast MAC and safe LAN device',()=>{
 expect(isolationSpec('02:11:22:33:44:55','br-lan')).toMatchObject({section:'mywrt_iso_021122334455',values:{type:'nftables',position:'table-pre',path:'/etc/mywrt-isolation/iso_021122334455_br-lan.nft'}})
 for(const mac of ['01:11:22:33:44:55','00:00:00:00:00:00','a;b'])expect(()=>isolationSpec(mac,'br-lan')).toThrow()
 expect(()=>isolationSpec('02:11:22:33:44:55','../etc')).toThrow()
})
