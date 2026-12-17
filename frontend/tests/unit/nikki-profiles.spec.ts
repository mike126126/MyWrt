import {describe,it,expect} from 'vitest'
import {projectSubscriptions,subscriptionUrl} from '@/api/nikki-profiles'
describe('Nikki subscription boundaries',()=>{
  it('only projects non-secret metadata',()=>{
    const rows=projectSubscriptions({test:{'.type':'subscription',url:'https://example.com/token',info_url:'https://secret.example',user_agent:'mihomo',prefer:'remote',used:'1 GB',update:'today'}})
    expect(rows[0]).toMatchObject({id:'test',used:'1 GB',configured:true,editable:true})
    expect(JSON.stringify(rows)).not.toContain('example')
    expect(subscriptionUrl('https://example.com/sub?token=abc')).toBe('https://example.com/sub?token=abc')
    for(const url of ['http://example.com','https://user:pass@example.com','https://example.com/#x','https://example.com/a b'])expect(()=>subscriptionUrl(url)).toThrow()
  })
})
