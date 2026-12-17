import {describe,it,expect} from 'vitest'
import {ipv4Network,validWanStatic,ipv6DnsList,subnetReferences,zoneForwardChoice,mapSubnetHost} from '@/api/routing-config'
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

it('validates IPv6 DNS inputs without accepting IPv4, CIDR or multicast',()=>{
  expect(ipv6DnsList('2606:4700:4700::1111 2001:4860:4860::8888')).toHaveLength(2)
  for(const s of ['1.1.1.1','::','ff02::1','2001:db8::/64','2001:db8::zz','::1 ::1'])expect(()=>ipv6DnsList(s)).toThrow()
})

it('detects old subnet references in UCI values, not metadata',()=>{
 const sub=parseLanSubnet({'.type':'interface',proto:'static',ipaddr:'192.168.88.1',netmask:'255.255.255.0'})!
 expect(subnetReferences({dest_ip:'192.168.88.99'},sub)).toBe(true)
 expect(subnetReferences(['6,192.168.88.2','192.168.1.1'],sub)).toBe(true)
 expect(subnetReferences({'.name':'192.168.88.2',target:'192.168.1.0/24'},sub)).toBe(false)
})

it('limits zone policy edits to explicitly configured single LAN or guest zones',()=>{
 const zone={'.type':'zone',name:'lan',network:['lan'],forward:'ACCEPT'}
 expect(zoneForwardChoice(zone,'lan')).toBe(true)
 expect(zoneForwardChoice({...zone,network:['lan','vpn']},'lan')).toBe(false)
 expect(zoneForwardChoice({...zone,name:'wan',network:['wan']},'wan')).toBe(false)
 expect(zoneForwardChoice({...zone,forward:'unknown'},'lan')).toBe(false)
})

it('maps recognized host offsets without mapping router or broadcast addresses',()=>{
 const old=parseLanSubnet({'.type':'interface',proto:'static',ipaddr:'192.168.88.1',netmask:'255.255.255.0'})!,next=parseLanSubnet({'.type':'interface',proto:'static',ipaddr:'192.168.90.1',netmask:'255.255.255.0'})!
 expect(mapSubnetHost('192.168.88.20',old,next)).toBe('192.168.90.20')
 for(const v of ['192.168.88.1','192.168.88.0','192.168.88.255','192.168.99.1'])expect(mapSubnetHost(v,old,next)).toBeNull()
})
