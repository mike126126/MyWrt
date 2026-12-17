import {describe,it,expect} from 'vitest'
import {managedCronLine,editManagedCron,cronOverview} from '@/api/maintenance'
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
