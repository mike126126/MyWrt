import {describe,it,expect} from 'vitest'
import {validWifiKey,projectWireless} from '@/api/wireless-config'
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
