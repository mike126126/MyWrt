import {describe,it,expect} from 'vitest'
import {validateRestoreEntries,matchTarListing,parseNativeBackupList} from '@/api/restore'
describe('Restricted configuration restore',()=>{
  const entries=[{path:'etc/config',size:0,directory:true},{path:'etc/config/network',size:10,directory:false}]
  it('allows config-only ordinary entries and exact server archive listing',()=>{
    expect(()=>validateRestoreEntries(entries)).not.toThrow()
    expect(matchTarListing('./etc/config/\n./etc/config/network\n',entries)).toBe(true)
    expect(matchTarListing('etc/config/network\netc/config/extra\n',entries)).toBe(false)
  })
  it('rejects full backup paths, subdirectory config, and arbitrary system files',()=>{
    for(const path of ['etc/passwd','etc/config/../shadow','etc/config/sub/nested','usr/bin/anything'])expect(()=>validateRestoreEntries([...entries,{path,size:2,directory:false}])).toThrow()
    expect(()=>validateRestoreEntries([{path:'etc/config',size:0,directory:true}])).toThrow()
  })
})

it('accepts additional regular files only when explicitly present in the device backup list',()=>{
  const allowed=parseNativeBackupList('/etc/config/network\n/etc/dropbear/dropbear_rsa_host_key\n')
  expect(()=>validateRestoreEntries([{path:'etc/config/network',size:1,directory:false},{path:'etc/dropbear/dropbear_rsa_host_key',size:2,directory:false}],allowed)).not.toThrow()
  expect(()=>validateRestoreEntries([{path:'etc/shadow',size:3,directory:false}],allowed)).toThrow()
  expect(()=>parseNativeBackupList('/etc/../shadow')).toThrow()
})

it('rejects an archive treating a regular file as a directory in either order',()=>{
  const files=[{path:'etc/custom',size:1,directory:false},{path:'etc/custom/child',size:1,directory:false}]
  const allowed=new Set(files.map(e=>e.path))
  expect(()=>validateRestoreEntries(files,allowed)).toThrow()
  expect(()=>validateRestoreEntries([...files].reverse(),allowed)).toThrow()
})
