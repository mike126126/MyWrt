import {customCronLine,changeCustomCron} from '@/api/maintenance'
import {describe,it,expect} from 'vitest'
import {managedCronLine,editManagedCron,cronOverview,editExistingSchedule,editableCronSchedule,toggleExistingSchedule} from '@/api/maintenance'
describe('Managed cron operations',()=>{
  it('preserves unrelated jobs and only replaces exact managed commands',()=>{
    const existing='0 1 * * * /bin/example\n'
    const created=editManagedCron(existing,'vnstat',3,5,false)
    expect(created).toBe(existing+'5 3 * * * /etc/init.d/vnstat reload # mywrt-vnstat\n')
    expect(cronOverview(created)[1]?.managed).toBe('vnstat')
    expect(editManagedCron(created,'vnstat',4,0,true)).toBe(existing)
    expect(()=>editManagedCron('0 3 * * * bad # mywrt-vnstat\n','vnstat',3,0,false)).toThrow()
    expect(()=>managedCronLine('vnstat',24,0)).toThrow()
  })
})

describe('Weekly maintenance schedule',()=>{
  it('sorts selected weekdays and recognizes old daily and new weekly jobs',()=>{
    const old='0 3 * * * /etc/init.d/vnstat reload # mywrt-vnstat\n'
    const weekly=editManagedCron(old,'vnstat',4,15,false,[5,1,3])
    expect(weekly).toBe('15 4 * * 1,3,5 /etc/init.d/vnstat reload # mywrt-vnstat\n')
    expect(cronOverview(weekly)[0]?.managed).toBe('vnstat')
    expect(editManagedCron(weekly,'vnstat',0,0,true)).toBe('')
    expect(()=>managedCronLine('vnstat',3,0,[])).toThrow()
    expect(()=>managedCronLine('vnstat',3,0,[1,1])).toThrow()
    expect(()=>editManagedCron('0 3 * * 1-5 /etc/init.d/vnstat reload # mywrt-vnstat\n','vnstat',3,0,false)).toThrow()
  })
})

it('reschedules existing simple jobs while preserving commands and other lines',()=>{
  const raw='# comment\n0 3 * * *   /bin/example --token secret\n1 4 * * * /bin/other\n'
  expect(editExistingSchedule(raw,2,8,5,[2,4])).toBe('# comment\n5 8 * * 2,4   /bin/example --token secret\n1 4 * * * /bin/other\n')
  expect(JSON.stringify(cronOverview(raw))).not.toContain('secret')
  expect(editableCronSchedule('*/5 * * * * /bin/example')).toBeNull()
  expect(()=>editExistingSchedule('0 3 * * * /etc/init.d/vnstat reload # mywrt-vnstat\n',1,8,5,[2])).toThrow()
})

it('pauses and restores existing simple cron commands byte-for-byte',()=>{
  const raw='# other\n0 3 * * * /bin/example --token secret\n'
  const paused=toggleExistingSchedule(raw,2,false)
  expect(paused).toBe('# other\n# mywrt-paused-cron 0 3 * * * /bin/example --token secret\n')
  expect(cronOverview(paused)[0]).toMatchObject({line:2,paused:true,editable:null})
  expect(JSON.stringify(cronOverview(paused))).not.toContain('secret')
  expect(toggleExistingSchedule(paused,2,true)).toBe(raw)
  expect(()=>toggleExistingSchedule(raw,1,true)).toThrow()
  expect(()=>toggleExistingSchedule('*/5 * * * * /bin/example\n',1,false)).toThrow()
})

it('adds replaces and deletes explicitly selected simple root cron jobs',()=>{
 const original='# keep\n0 3 * * * /bin/example\n'
 expect(customCronLine(5,10,[1,3],'/bin/example')).toBe('10 5 * * 1,3 /bin/example')
 expect(changeCustomCron(original,0,'add',5,10,[1,3],'/bin/other')).toBe(original+'10 5 * * 1,3 /bin/other\n')
 expect(changeCustomCron(original,2,'delete',0,0,[],'')).toBe('# keep\n')
 expect(()=>customCronLine(1,0,[1],'/bin/foo\n* * * * * /bin/bar')).toThrow()
})
