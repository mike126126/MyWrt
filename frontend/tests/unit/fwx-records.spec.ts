import {describe,it,expect} from 'vitest'
import {projectCategory,projectVisits,projectHistory} from '@/api/fwx-records'
describe('FWX record projections',()=>{
  it('does not claim zero placeholders are real category observations',()=>{
    expect(projectCategory({code:2000,data:{types:[{app_type:1,name:'Placeholder',total_time:0},{app_type:2,name:'Real',total_time:12}]}})).toEqual([{id:2,name:'Real',seconds:12}])
  })
  it('validates pagination and identity',()=>{
    expect(projectVisits({code:2000,data:{page:1,total_num:0,total_page:1,list:[]}})).toEqual({page:1,total:0,pages:1,rows:[]})
    expect(()=>projectVisits({code:2000,data:{page:0,total_num:0,total_page:1,list:[]}})).toThrow()
    expect(()=>projectHistory({code:2000,data:{mac:'02:00:00:00:00:02',records:[]}},'02:00:00:00:00:01')).toThrow()
  })
})
