import {describe,expect,it} from 'vitest'
import {parseConnections} from '@/api/connections'
const row={layer3:'ipv4',layer4:'tcp',src:'192.168.88.2',dst:'1.1.1.1',sport:40000,dport:443,bytes:42,packets:2,timeout:30}
describe('Native connection snapshot',()=>{
  it('matches exact source or destination and does not use prefix or IPv6 matches',()=>{
    const r=parseConnections({result:[row,{...row,src:'192.168.88.20'},{...row,src:'1.1.1.1',dst:'192.168.88.2',bytes:99},{...row,layer3:'ipv6',src:'fd00::1',dst:'fd00::2'},{...row,layer4:'<bad>'}]},'192.168.88.2')
    expect(r.matched).toBe(2);expect(r.omitted).toBe(1);expect(r.rows[0]?.bytes).toBe(99)
  })
  it('bounds responses and keeps absent counters unknown',()=>{
    expect(()=>parseConnections({result:Array(4097).fill(row)},'192.168.88.2')).toThrow()
    const r=parseConnections({result:Array(201).fill({...row,bytes:undefined,packets:undefined})},'192.168.88.2')
    expect(r.matched).toBe(201);expect(r.truncated).toBe(true);expect(r.rows).toHaveLength(200);expect(r.rows[0]?.bytes).toBeNull()
    expect(()=>parseConnections({result:[]},'-f')).toThrow()
  })
})
