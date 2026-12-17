import {describe,it,expect} from 'vitest'
import {projectIpv6,projectManagement} from '@/api/advanced-status'
describe('Advanced status projections',()=>{
  it('distinguishes assigned prefixes, delegation, addresses and routes',()=>{
    const rows=projectIpv6({interface:[{interface:'wan6',proto:'dhcpv6',up:true,'ipv6-address':[{address:'2001:db8::1',mask:64},{address:'bad::zz',mask:64}],'ipv6-prefix':[{address:'2001:db8:1::',mask:56}],route:[{target:'::',mask:0,nexthop:'fe80::1'}],'dns-server':['1.1.1.1','2001:db8::53']},{interface:'lan','ipv6-prefix-assignment':[{address:'2001:db8:1::',mask:64}]}]})
    expect(rows[0]).toMatchObject({addresses:['2001:db8::1/64'],delegated:['2001:db8:1::/56'],gateways:['fe80::1'],dns:['2001:db8::53']})
    expect(rows[1]?.assigned).toEqual(['2001:db8:1::/64'])
  })
  it('does not expose certificate paths or credentials and preserves unknown values',()=>{
    expect(projectManagement({main:{'.type':'uhttpd',listen_https:['[::]:443'],key:'secret',redirect_https:'1'}},'uhttpd')[0]).toMatchObject({https:['[::]:443'],redirect:true})
    const rows=projectManagement({main:{'.type':'dropbear',Port:'51922',PasswordAuth:'off',private_key:'secret'}},'dropbear')
    expect(rows[0]).toMatchObject({port:'51922',password:false,rootPassword:null})
    expect(JSON.stringify(rows)).not.toContain('secret')
  })
})
