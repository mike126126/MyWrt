import {describe,it,expect} from 'vitest'
import {ipv4Network,validWanStatic} from '@/api/routing-config'
import {parseLanSubnet} from '@/api/network-config'
describe('Guarded routing settings',()=>{
  it('requires aligned nondefault network targets',()=>{
    expect(ipv4Network('192.168.10.0/24')?.target).toBe('192.168.10.0/24')
    for(const s of ['0.0.0.0/0','192.168.10.1/24','192.168.10.0/33','192.168.10.0/foo','255.0.0.0/8'])expect(ipv4Network(s)).toBeNull()
  })
  it('checks WAN gateway and rejects LAN overlap',()=>{
    const lan=parseLanSubnet({'.type':'interface',proto:'static',ipaddr:'192.168.88.1',netmask:'255.255.255.0'})
    expect(validWanStatic('192.168.1.2','255.255.255.0','192.168.1.1',lan)).toBe(true)
    expect(validWanStatic('192.168.88.2','255.255.255.0','192.168.88.1',lan)).toBe(false)
    expect(validWanStatic('192.168.1.2','255.255.255.0','192.168.2.1',lan)).toBe(false)
  })
})
