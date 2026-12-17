import {describe,it,expect} from 'vitest'
import {validWifiKey,projectWireless,supportedChannels,roamingProjection,supportedWidths} from '@/api/wireless-config'
describe('Wireless credential boundaries',()=>{
  it('validates new keys without projecting current secret',()=>{
    expect(validWifiKey('12345678')).toBe(true)
    expect(validWifiKey('1234567')).toBe(false)
    expect(validWifiKey('a'.repeat(64))).toBe(true)
    expect(validWifiKey('z'.repeat(64))).toBe(false)
    const r=projectWireless({a:{'.type':'wifi-iface',mode:'ap',ssid:'Test',device:'radio0',network:'lan',encryption:'psk2',key:'never-expose-this'}})
    expect(r[0]?.keyEditable).toBe(true)
    expect(JSON.stringify(r)).not.toContain('never-expose-this')
  })
})

it('limits fixed-channel choices to explicitly unrestricted hardware results',()=>{
  const raw={results:[{channel:1,mhz:2412,restricted:false},{channel:6,mhz:2437,restricted:true},{channel:11,mhz:2462,restricted:false},{channel:36,mhz:5180,restricted:false},{channel:13,mhz:2472}]}
  expect(supportedChannels(raw,'2g')).toEqual(['1','11'])
  expect(supportedChannels(raw,'5g')).toEqual([])
})

it('offers only explicitly permitted non-DFS 5 GHz 20 MHz channels',()=>{
  expect(supportedChannels({results:[{band:5,channel:36,mhz:5180,restricted:false,flags:[]},{band:5,channel:52,mhz:5260,restricted:false,flags:[]},{band:5,channel:40,mhz:5200,restricted:false,flags:['NO_IR']},{band:5,channel:149,mhz:5745,restricted:false,flags:['NO_80MHZ']},{band:5,channel:44,mhz:5220,restricted:false}]},'5g')).toEqual(['36','149'])
})

it('projects k/v separately from fast transition and rejects unknown flags',()=>{
 expect(roamingProjection({ieee80211k:'1',rrm_neighbor_report:'1',bss_transition:'0',ieee80211r:'1'})).toEqual({k:true,neighbor:true,beacon:false,v:false,ft:true,known:true})
 expect(roamingProjection({bss_transition:'custom'}).known).toBe(false)
})

it('uses only the current hardware-reported width family and recognizes native lowercase flags',()=>{
 expect(supportedWidths({htmodes:['HE20','HE80','EHT320','VHT160']},'5g','HE20')).toEqual(['HE20','HE80'])
 expect(supportedWidths({htmodes:['EHT20','EHT320']},'6g','EHT20')).toEqual(['EHT20','EHT320'])
 expect(supportedWidths({htmodes:['VHT20']},'6g','VHT20')).toEqual([])
 expect(supportedChannels({results:[{band:5,channel:36,mhz:5180,restricted:false,flags:['no_80mhz']},{band:5,channel:40,mhz:5200,restricted:false,flags:['no_ir']}]},'5g')).toEqual(['36'])
})
