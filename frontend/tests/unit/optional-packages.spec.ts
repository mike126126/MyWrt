import {describe,it,expect} from 'vitest'
import {packageCommand,feedHosts} from '@/api/optional-packages'
describe('Native package boundaries',()=>{
 it('limits mutating operations to known packages',()=>{
   expect(packageCommand('install','vnstat2')).toBe('/usr/libexec/package-manager-call install vnstat2')
   expect(()=>packageCommand('install','bad;reboot' as 'vnstat2')).toThrow()
   expect(packageCommand('update')).toBe('/usr/libexec/package-manager-call update')
 })
 it('redacts source secrets',()=>{
   expect(feedHosts('src/gz example https://user:secret@example.com/token/path?a=secret\n# https://ignored.test')).toEqual(['https://example.com'])
 })
})
