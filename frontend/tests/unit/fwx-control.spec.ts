import {describe,it,expect} from 'vitest'
import {parseFwxBlacklist,fwxListDeltas,validFwxMac} from '@/api/fwx-control'
describe('FWX blacklist boundaries',()=>{
  it('accepts only known schema and unique valid MACs',()=>{
    expect(parseFwxBlacklist({base:{'.type':'settings',mac_list:['02:00:00:00:00:01']}})).toEqual(['02:00:00:00:00:01'])
    expect(parseFwxBlacklist({base:{'.type':'settings'}})).toEqual([])
    expect(()=>parseFwxBlacklist({base:{'.type':'settings',other:'x'}})).toThrow()
    expect(()=>parseFwxBlacklist({base:{'.type':'settings',mac_list:['02:00:00:00:00:01','02:00:00:00:00:01']}})).toThrow()
    expect(validFwxMac('01:00:00:00:00:01')).toBe(false)
  })
  it('checks exact replacement and last-item deletion deltas',()=>{
    expect(fwxListDeltas({mac_list:['02:00:00:00:00:01']},[])).toEqual([['remove','base','mac_list']])
    expect(fwxListDeltas({},['02:00:00:00:00:01'])).toEqual([['list-add','base','mac_list','02:00:00:00:00:01']])
  })
})
