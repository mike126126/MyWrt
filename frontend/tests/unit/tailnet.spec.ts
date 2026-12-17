import {describe,it,expect} from 'vitest'
import {parseTailnetStatus,exitNodeArgs,routePrefs,lanRouteArgs} from '@/api/tailnet'
describe('Tailscale status projection',()=>{
  it('uses actual fields and excludes authentication or node keys',()=>{
    const r=parseTailnetStatus({BackendState:'Running',AuthURL:'https://secret.example',TailscaleIPs:['100.64.0.1'],Peer:{'nodekey:secret':{HostName:'test',Online:true,TailscaleIPs:['100.64.0.2'],RxBytes:12,TxBytes:4,UserID:42}},CurrentTailnet:{MagicDNSEnabled:true},Health:[]})
    expect(r).toMatchObject({state:'Running',ips:['100.64.0.1'],magicDns:true,total:1})
    expect(r.nodes[0]).toMatchObject({name:'test',online:true,rx:12,tx:4})
    expect(JSON.stringify(r)).not.toContain('secret')
    expect(()=>parseTailnetStatus({BackendState:'invented'})).toThrow()
  })
})

it('restricts exit selection to canonical Tailnet IPv4 and exposes capability without keys',()=>{
  expect(exitNodeArgs('100.64.0.2')).toEqual(['set','--exit-node=100.64.0.2'])
  expect(exitNodeArgs('')).toEqual(['set','--exit-node='])
  for(const v of ['192.168.1.1','100.128.0.1','100.64.0.2;id','100.064.0.2'])expect(()=>exitNodeArgs(v)).toThrow()
  expect(parseTailnetStatus({BackendState:'Running',Peer:{a:{TailscaleIPs:['100.64.0.2'],ExitNodeOption:true}}}).nodes[0]).toMatchObject({exitIp:'100.64.0.2',exitOption:true})
})

it('projects route preferences and preserves exit advertisements',()=>{
  expect(routePrefs({RouteAll:true,AdvertiseRoutes:['192.168.88.0/24','::/0','0.0.0.0/0'],Persist:{secret:'hidden'}})).toEqual({accept:true,routes:['0.0.0.0/0','192.168.88.0/24','::/0']})
  expect(routePrefs({RouteAll:false,AdvertiseRoutes:null})).toEqual({accept:false,routes:[]})
  expect(lanRouteArgs(['0.0.0.0/0','::/0'],'192.168.88.0/24',true)).toEqual(['set','--advertise-routes=192.168.88.0/24','--advertise-exit-node=true'])
  expect(()=>lanRouteArgs(['10.0.0.0/8'],'192.168.88.0/24',true)).toThrow()
  expect(()=>routePrefs({RouteAll:true,AdvertiseRoutes:['x;id']})).toThrow()
})
