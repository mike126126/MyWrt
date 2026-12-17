import {describe,it,expect} from 'vitest'
import {validSsid,projectWireless} from '@/api/wireless-config'
describe('Wireless AP configuration boundaries',()=>{
  it('validates byte size, not character count',()=>{
    expect(validSsid('访客网络')).toBe(true)
    expect(validSsid('a'.repeat(32))).toBe(true)
    for(const s of ['','   ','a\n','访'.repeat(11),'a'.repeat(33),'\ud800'])expect(validSsid(s)).toBe(false)
  })
  it('projects existing APs without credential material and refuses other interface modes',()=>{
    const base={'.type':'wifi-iface',mode:'ap',device:'radio0',network:'guest',ssid:'Guest',key:'secret'}
    const rows=projectWireless({guest:base,station:{...base,mode:'sta'},mixed:{...base,network:['lan','guest']},disabled:{...base,disabled:'1'}})
    expect(rows.map(r=>r.editable)).toEqual([true,false,false,false])
    expect(rows[0]?.guest).toBe(true)
    expect(JSON.stringify(rows)).not.toContain('secret')
  })
})
