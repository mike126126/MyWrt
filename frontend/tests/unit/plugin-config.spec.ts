import {describe,expect,it} from 'vitest'
import {parseNikki,parseOaf} from '@/api/plugin-config'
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
