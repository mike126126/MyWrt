import {describe,it,expect} from 'vitest'
import {projectMacAccess} from '@/api/wireless-config'
describe('Wireless MAC access policy',()=>{
  it('preserves whitelist and rejects unknown/duplicate MAC records',()=>{
    expect(projectMacAccess({macfilter:'allow',maclist:['02:00:00:00:00:01']})).toEqual({mode:'allow',macs:['02:00:00:00:00:01']})
    expect(projectMacAccess({macfilter:'deny',maclist:['02:00:00:00:00:01','02:00:00:00:00:01']}).mode).toBe('unknown')
    expect(projectMacAccess({})).toEqual({mode:'disable',macs:[]})
  })
})
