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

describe('Multi-period FWX schedules',()=>{
  it('preserves distinct schedules and does not mutate the original input',()=>{
    const original={...rule,time_rules:[...rule.time_rules,{weekdays:[0,6],start_time:'09:00',end_time:'12:00'}]}
    const validated=validateFilter(original)
    expect(validated).toEqual(original)
    validated.time_rules[1]!.weekdays.push(3)
    expect(original.time_rules[1]!.weekdays).toEqual([0,6])
    expect(parseFilterRules({code:2000,data:{list:[{...original,id:124}]}})[0]).toMatchObject({editable:true,time_rules:original.time_rules})
  })
  it('rejects empty, malformed, oversized and overnight schedules without silently dropping them',()=>{
    expect(()=>validateFilter({...rule,time_rules:[]})).toThrow()
    expect(()=>validateFilter({...rule,time_rules:Array.from({length:8},()=>rule.time_rules[0]!)})).toThrow()
    expect(()=>validateFilter({...rule,time_rules:[{weekdays:[2],start_time:'23:00',end_time:'01:00'}]})).toThrow()
    expect(()=>validateFilter({...rule,time_rules:[null as unknown as typeof rule.time_rules[number]]})).toThrow()
    expect(parseFilterRules({code:2000,data:{list:[{...rule,id:125,time_rules:[{weekdays:[],start_time:'08:00',end_time:'10:00'}]}]}})[0]?.editable).toBe(false)
  })
})
