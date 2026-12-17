import {describe,it,expect} from 'vitest'
import {parseNativeWhite,parseFilterRules,validateFilter} from '@/api/fwx-native'
const rule={name:'Gaming 1',mode:2 as const,user_mac:'02:00:00:00:00:01',enabled:1 as const,filter_quic:0 as const,time_rules:[{weekdays:[1,2],start_time:'08:00',end_time:'20:00'}],app_ids:['1001','1002-1005']}
describe('Native FWX management',()=>{
  it('checks success and full list',()=>{
    expect(parseNativeWhite({code:2000,data:{list:[{mac:'02:00:00:00:00:01'}],total_num:1}})).toEqual(['02:00:00:00:00:01'])
    expect(()=>parseNativeWhite({code:4000})).toThrow()
    expect(()=>parseNativeWhite({code:2000,data:{list:[],total_num:1}})).toThrow()
  })
  it('validates rule input and never forwards shell metacharacters',()=>{
    expect(validateFilter(rule)).toEqual(rule)
    expect(()=>validateFilter({...rule,name:"a';id"})).toThrow()
    expect(()=>validateFilter({...rule,app_ids:['1-0']})).toThrow()
    expect(parseFilterRules({code:2000,data:{list:[{...rule,id:123}]}})[0]).toMatchObject({id:123,editable:true})
  })
})
