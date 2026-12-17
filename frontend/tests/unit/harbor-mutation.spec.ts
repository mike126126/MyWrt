import {describe,it,expect} from 'vitest'
import {mutableMountPath,trustedDirectory,regularRootFile} from '@/api/harbor-mutation'
import {patchedCgiIo,HARBOR_DOWNLOAD_LIMIT} from '@/api/router-files'
describe('Harbor mutation safety boundaries',()=>{
  it('restricts changes to mounted subdirectories',()=>{
    for(const p of ['/mnt','/mnt/../etc','/etc/config','/mnt//disk','/mnt/disk/../x'])expect(mutableMountPath(p)).toBe(false)
    expect(mutableMountPath('/mnt/disk/documents')).toBe(true)
  })
  it('rejects writable directories, symlinks, nonroot and special files',()=>{
    expect(trustedDirectory({type:'directory',uid:0,mode:0o40700})).toBe(true)
    expect(trustedDirectory({type:'directory',uid:0,mode:0o40777})).toBe(false)
    expect(trustedDirectory({type:'symlink',uid:0,mode:0o40700})).toBe(false)
    expect(regularRootFile({type:'file',uid:0,mode:0o100600,size:12})).toBe(true)
    expect(regularRootFile({type:'file',uid:1,mode:0o100600,size:12})).toBe(false)
    expect(regularRootFile({type:'file',uid:0,mode:0o104755,size:12})).toBe(false)
    expect(regularRootFile({type:'file',uid:0,mode:0o100600,size:65537})).toBe(false)
  })
})

it('gates large files on the known patched CGI build and retains explicit bounds',()=>{
  expect(patchedCgiIo({packages:[{name:'cgi-io',version:'2026.07.21~31cb3c89-r1'}]})).toBe(true)
  expect(patchedCgiIo({packages:[{name:'cgi-io',version:'2026.06.01~658b14b-r1'}]})).toBe(false)
  expect(regularRootFile({type:'file',uid:0,mode:0o100600,size:65537},HARBOR_DOWNLOAD_LIMIT)).toBe(true)
})
