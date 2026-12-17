import {describe,it,expect} from 'vitest'
import {customApps,featureInput,nextCustomApps} from '@/api/fwx-feature-editor'
const feature={protocol:'tcp' as const,dest_port:'443',domain:'example.com',uri:'',payload:[]}
const app={appid:1900,class_id:1,name:'Sample',features:[feature]}
describe('FWX native custom features',()=>{
  it('preserves known feature fields, reserves stable IDs and rejects unknown schema',()=>{
    expect(customApps([{...app,icon:0}])).toEqual([app])
    expect(nextCustomApps([app],{...app,appid:0,name:'Another'}).map(a=>a.appid)).toEqual([1900,1901])
    expect(nextCustomApps([app],{...app,name:'Renamed'})[0]?.appid).toBe(1900)
    expect(()=>nextCustomApps([app],{...app,class_id:2})).toThrow()
    expect(()=>customApps([{...app,extra:'unsupported'}])).toThrow()
    expect(()=>featureInput({...feature,dest_port:'65536'})).toThrow()
    expect(()=>featureInput({...feature,payload:[{position:0,value:'xx'}]})).toThrow()
    expect(nextCustomApps([app],app,true)).toEqual([])
  })
})
