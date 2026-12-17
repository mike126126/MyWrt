import {describe,it,expect} from 'vitest'
import {speedArgs,speedResult,cronOverview} from '@/api/maintenance'
describe('Bounded native maintenance',()=>{
  it('bounds speed command flags and target',()=>{
    expect(speedArgs('example.com','5201','download','100')).toEqual(['-4','-c','example.com','-p','5201','-t','5','-P','1','-b','100M','--connect-timeout','3000','-J','-R'])
    for(const host of ['-c','a;b','http://example.com','999.1.1.1'])expect(()=>speedArgs(host,'5201','upload','100')).toThrow()
    expect(()=>speedArgs('example.com','65536','upload','100')).toThrow()
    expect(()=>speedArgs('example.com','5201','upload','99999')).toThrow()
  })
  it('reports only complete real speed results and cron schedule fields',()=>{
    expect(speedResult({end:{sum_sent:{bits_per_second:100,bytes:10,seconds:1},sum_received:{bits_per_second:80,bytes:10,seconds:1}}})).toMatchObject({sentBps:100,receivedBps:80})
    expect(()=>speedResult({error:'failed'})).toThrow()
    const result=cronOverview('# comment\n0 3 * * * /bin/something secret\n@reboot /bin/secret')
    expect(result).toEqual([{line:2,schedule:'0 3 * * *',recognized:true,editable:{minute:0,hour:3,days:[0,1,2,3,4,5,6]}},{line:3,schedule:'非标准任务或环境设置',recognized:false,editable:null}])
    expect(JSON.stringify(result)).not.toContain('secret')
  })
})
