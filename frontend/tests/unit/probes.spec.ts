import {describe,expect,it,vi} from 'vitest'
import {probeArgs,createProbeApi} from '@/api/probes'
import {ApiClient} from '@/api/client'
import type {Transport} from '@/api/transport'
describe('Native diagnosis constraints',()=>{
  it('uses a fixed executable and bounded argv',()=>{
    expect(probeArgs('ping','example.com').params).toEqual(['-4','-c','3','-W','1','example.com'])
    expect(probeArgs('trace','1.1.1.1').params).toEqual(['-4','-q','1','-w','1','-n','-m','10','1.1.1.1'])
    for(const v of ['-f','a;id','a b','http://example.com','999.1.1.1','foo/bar'])expect(()=>probeArgs('ping',v)).toThrow()
  })
  it('requires native permission and never repeats a completed probe',async()=>{
    let allow=false
    const call=vi.fn(async(_sid:string,object:string,method:string,args?:Record<string,unknown>)=>{
      if(object==='session'&&method==='login')return {ubus_rpc_session:'sid-test',expires:1800}
      if(object==='session'&&method==='access')return {access:allow}
      if(object==='file'&&method==='exec')return {code:1,stdout:'unreachable',stderr:''}
      return {args}
    })
    const client=new ApiClient({kind:'router',call:call as Transport['call']})
    await client.login('root','fixture')
    const api=createProbeApi(client)
    await expect(api.run('ping','example.com')).rejects.toMatchObject({kind:'permission'})
    expect(call.mock.calls.some(x=>x[1]==='file')).toBe(false)
    allow=true
    expect(await api.run('ping','example.com')).toEqual({code:1,stdout:'unreachable',stderr:''})
    expect(call.mock.calls.filter(x=>x[1]==='file')).toHaveLength(1)
  })
})
