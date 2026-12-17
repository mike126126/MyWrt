import {describe,it,expect} from 'vitest'
import {validFirmwareDigest,resetSupported,firmwareValidation} from '@/api/firmware'
describe('Native firmware operation boundaries',()=>{
  it('rejects unvalidated images even if forceable',()=>{
    expect(validFirmwareDigest('a'.repeat(64))).toBe(true)
    expect(validFirmwareDigest('x'.repeat(64))).toBe(false)
    expect(()=>firmwareValidation({valid:false,forceable:true})).toThrow()
    expect(firmwareValidation({valid:true,allow_backup:false})).toEqual({keepAllowed:false})
  })
  it('checks native squashfs reset prerequisites',()=>{
    expect(resetSupported('mtd2: 00010000 00001000 "rootfs_data"','')).toBe(true)
    expect(resetSupported('','overlayfs:/overlay / overlay rw 0 0')).toBe(true)
    expect(resetSupported('','/dev/root / ext4 rw 0 0')).toBe(false)
  })
})
