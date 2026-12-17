import {describe,it,expect} from 'vitest'
import {parseTailnetStatus} from '@/api/tailnet'
describe('Tailscale status projection',()=>{
  it('uses actual fields and excludes authentication or node keys',()=>{
    const r=parseTailnetStatus({BackendState:'Running',AuthURL:'https://secret.example',TailscaleIPs:['100.64.0.1'],Peer:{'nodekey:secret':{HostName:'test',Online:true,TailscaleIPs:['100.64.0.2'],RxBytes:12,TxBytes:4,UserID:42}},CurrentTailnet:{MagicDNSEnabled:true},Health:[]})
    expect(r).toMatchObject({state:'Running',ips:['100.64.0.1'],magicDns:true,total:1})
    expect(r.nodes[0]).toMatchObject({name:'test',online:true,rx:12,tx:4})
    expect(JSON.stringify(r)).not.toContain('secret')
    expect(()=>parseTailnetStatus({BackendState:'invented'})).toThrow()
  })
})
