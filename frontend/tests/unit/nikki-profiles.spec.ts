import {describe,it,expect} from 'vitest'
import {projectSubscriptions,subscriptionUrl,headerInput,projectHeaders} from '@/api/nikki-profiles'
describe('Nikki subscription boundaries',()=>{
  it('validates native headers without exposing stored values',()=>{
    expect(headerInput('Authorization','Bearer example',true,false)).toMatchObject({for_info:'1',for_content:'0'})
    expect(()=>headerInput('Host','example.com',true,true)).toThrow()
    expect(()=>headerInput('Authorization','x\r\ny',true,true)).toThrow()
    expect(()=>headerInput('Authorization','secret',false,false)).toThrow()
    const rows=projectHeaders({cfg1:{'.type':'subscription_header',subscription:'test',name:'Authorization',value:'secret',for_info:'1',for_content:'0'}})
    expect(rows[0]).toMatchObject({id:'cfg1',configured:true,forInfo:true,forContent:false})
    expect(JSON.stringify(rows)).not.toContain('secret')
  })
  it('only projects non-secret metadata',()=>{
    const rows=projectSubscriptions({test:{'.type':'subscription',url:'https://example.com/token',info_url:'https://secret.example',user_agent:'mihomo',prefer:'remote',used:'1 GB',update:'today'}})
    expect(rows[0]).toMatchObject({id:'test',used:'1 GB',configured:true,editable:true})
    expect(JSON.stringify(rows)).not.toContain('example')
    expect(subscriptionUrl('https://example.com/sub?token=abc')).toBe('https://example.com/sub?token=abc')
    for(const url of ['http://example.com','https://user:pass@example.com','https://example.com/#x','https://example.com/a b'])expect(()=>subscriptionUrl(url)).toThrow()
  })
})
