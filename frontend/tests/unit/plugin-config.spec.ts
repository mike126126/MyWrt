import {nikkiPriorityOrder,projectMixin} from '@/api/plugin-config'
import {describe,expect,it} from 'vitest'
import {parseNikki,parseOaf,editableNikkiRule,parseTailscale,nikkiSwitches} from '@/api/plugin-config'
describe('Plugin config schema projections',()=>{
  it('reports configured Nikki policy without exposing secrets or inferring defaults',()=>{
    const r=parseNikki({values:{config:{'.type':'config',enabled:'1',secret:'never-return'},proxy:{'.type':'proxy',tcp_mode:'tproxy',ipv4_dns_hijack:'1'},r1:{'.type':'lan_access_control',enabled:'1',dns:'0',proxy:'1',mac:['02:00:00:00:00:01'],password:'never-return'}}})
    expect(r.flags.find(f=>f.label==='IPv4 DNS 劫持')?.value).toBe(true)
    expect(r.flags.find(f=>f.label==='IPv6 DNS 劫持')?.value).toBeNull()
    expect(r.rules[0]).toMatchObject({dns:false,proxy:true,macs:['02:00:00:00:00:01']})
    expect(JSON.stringify(r)).not.toContain('never-return')
    expect(()=>parseNikki({values:{}})).toThrow()
  })
  it('reports only recognized FWX flags',()=>{
    expect(parseOaf({values:{appfilter:{'.type':'appfilter',enable:'1'},macfilter:{'.type':'macfilter',enable:'0'}}}).flags.map(f=>f.value)).toEqual([true,false,null])
    expect(()=>parseOaf({values:{appfilter:{'.type':'other',enable:'1'}}})).toThrow()
  })
})

describe('Nikki editable rule boundary',()=>{
  const rule={'.type':'lan_access_control',enabled:'1',mac:['02:00:00:00:00:01'],dns:'0',proxy:'1'}
  it('only allows explicit single-MAC enabled rules without other predicates',()=>{
    expect(editableNikkiRule('cfg001',rule)).toEqual({mac:'02:00:00:00:00:01',dns:false,proxy:true})
    for(const row of [{...rule,ip:['192.168.1.2']},{...rule,mac:['02:00:00:00:00:01','02:00:00:00:00:02']},{...rule,enabled:'0'},{...rule,dns:undefined},{...rule,mac:['01:00:00:00:00:01']},{...rule,unknown:'x'}])expect(editableNikkiRule('cfg001',row)).toBeNull()
    expect(editableNikkiRule('../bad',rule)).toBeNull()
  })
})

it('projects only supported Tailscale settings without state or authentication material',()=>{
  const r=parseTailscale({values:{settings:{'.type':'settings',port:'41641',fw_mode:'nftables',log_stdout:'1',state_file:'/secret',authkey:'secret-value'}}})
  expect(r.flags.map(f=>f.value)).toEqual(['41641','nftables',true,null])
  expect(JSON.stringify(r)).not.toContain('secret')
  expect(()=>parseTailscale({values:{}})).toThrow()
})

it('recognizes only exact MyWrt Nikki ownership',()=>{
  const base={'.type':'lan_access_control',enabled:'1',mac:['02:00:00:00:00:01'],dns:'0',proxy:'1'}
  const r=parseNikki({values:{config:{'.type':'config'},proxy:{'.type':'proxy'},mywrt_nikki_020000000001:base,other:base}})
  expect(r.rules.map(v=>v.managed)).toEqual([true,false])
})

it('only permits explicit standard Nikki global switches',()=>{
  expect(nikkiSwitches({'.type':'proxy',router_proxy:'1',lan_proxy:'0',ipv6_proxy:'auto',enabled:'1',secret:'x'})).toEqual([{key:'router_proxy',enabled:true},{key:'lan_proxy',enabled:false}])
  expect(nikkiSwitches({'.type':'other',router_proxy:'1'})).toEqual([])
})

it('moves one known MAC ahead of the default rule without changing other section order',()=>{
 const rows={config:{'.type':'config','.index':0},fallback:{'.type':'lan_access_control','.index':1,enabled:'1',dns:'1',proxy:'1'},other:{'.type':'mixin','.index':2},device:{'.type':'lan_access_control','.index':3,enabled:'1',dns:'0',proxy:'0',mac:['02:11:22:33:44:55']}}
 expect(nikkiPriorityOrder(rows,'device')).toEqual({after:['config','device','fallback','other'],delta:[['order','device',1]]})
 expect(()=>nikkiPriorityOrder(rows,'fallback')).toThrow()
 expect(projectMixin({'.type':'mixin',mode:'rule',secret:'hidden'})?.mode).toBe('rule')
 expect(JSON.stringify(projectMixin({'.type':'mixin',secret:'hidden'}))).not.toContain('hidden')
})
