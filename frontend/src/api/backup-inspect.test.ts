import { describe,it,expect } from 'vitest'
import { inspectTar } from '@/api/backup-inspect'
function tar(path:string,type=48):Uint8Array{
  const b=new Uint8Array(2048),enc=new TextEncoder()
  b.set(enc.encode(path),0)
  b.set(enc.encode('00000000001\0'),124)
  b.fill(32,148,156);b[156]=type
  b.set(enc.encode('ustar\0'),257)
  const sum=b.subarray(0,512).reduce((a,v)=>a+v,0)
  b.set(enc.encode(sum.toString(8).padStart(6,'0')+'\0 '),148)
  b[512]=65
  return b
}
describe('local backup structure inspection',()=>{
  it('reads metadata without extracting content',()=>{expect(inspectTar(tar('etc/config/network'))).toEqual([{path:'etc/config/network',size:1,directory:false}])})
  it('rejects traversal, absolute paths, symlinks and invalid checksums',()=>{
    for(const p of ['../etc/passwd','/etc/passwd','etc/../passwd'])expect(()=>inspectTar(tar(p))).toThrow()
    expect(()=>inspectTar(tar('etc/link',50))).toThrow()
    const corrupt=tar('etc/config/network');corrupt[0]=88;expect(()=>inspectTar(corrupt)).toThrow()
  })
})
