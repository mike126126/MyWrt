import {describe,expect,it} from 'vitest'
import {canonicalDomain,hasDomainConflict,ntpServers,accountingService,parseTimezones} from '@/api/local-settings'
describe('Local DNS and NTP validation',()=>{
  it('normalizes DNS names and rejects unsafe or ambiguous input',()=>{
    expect(canonicalDomain(' NAS.Example.COM. ')).toBe('nas.example.com')
    for(const v of ['*.test.com','http://example.com','test.com/path','192.168.1.1','-x.test.com','example..com','test.com;id'])expect(()=>canonicalDomain(v)).toThrow()
    expect(hasDomainConflict({a:{'.type':'domain',name:'NAS.example.com.'}},'nas.example.com')).toBe(true)
    expect(hasDomainConflict({a:{'.type':'cname',cname:'nas.example.com'}},'nas.example.com')).toBe(true)
  })
  it('only accepts bounded hostnames and valid IPv4 NTP targets',()=>{
    expect(ntpServers('time.example.com 192.168.1.1 time.example.com')).toEqual(['time.example.com','192.168.1.1'])
    for(const v of ['-a','999.1.1.1','https://example.com','a;b',''])expect(()=>ntpServers(v)).toThrow()
  })
})

it('restricts startup writes to known accounting providers',()=>{
  for(const n of ['vnstat','vnstatd','nlbwmon'])expect(accountingService(n)).toBe(true)
  for(const n of ['network','firewall','rpcd','uhttpd','dropbear','nikki','../vnstat','vnstat;id'])expect(accountingService(n)).toBe(false)
})

it('accepts only actual structured timezone entries',()=>{
  expect(parseTimezones({'Asia/Shanghai':{tzstring:'CST-8',active:true},'../bad path':{tzstring:'x'},'bad':{tzstring:'x\n'}})).toEqual([{name:'Asia/Shanghai',tz:'CST-8',active:true}])
})
