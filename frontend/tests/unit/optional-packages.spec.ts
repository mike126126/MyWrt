import {catalogPackageCommand} from '@/api/optional-packages'
import {describe,it,expect} from 'vitest'
import {packageCommand,feedHosts,packageInventory,searchInventory,availablePackages,appendCustomFeed,catalogInstallCommand,editableFeeds,editCustomFeed} from '@/api/optional-packages'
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

describe('Installed package inventory',()=>{
  it('sorts and deduplicates actual packages and searches names or versions',()=>{
    const data=packageInventory({package_manager:'apk',packages:[{name:'z-tool',version:'1.0-r1'},{name:'a-tool',version:'2.0-r2'},{name:'a-tool',version:'2.0-r2'}]})
    expect(data.rows.map(r=>r.name)).toEqual(['a-tool','z-tool'])
    expect(searchInventory(data.rows,'R2',1).rows.map(r=>r.name)).toEqual(['a-tool'])
    expect(searchInventory(data.rows,'',99,1)).toMatchObject({page:2,pages:2,count:2,rows:[{name:'z-tool',version:'1.0-r1'}]})
    expect(searchInventory(data.rows,'absent',1).count).toBe(0)
  })
  it('rejects invalid or conflicting records rather than reporting an empty list',()=>{
    expect(()=>packageInventory({package_manager:'unknown',packages:[]})).toThrow()
    expect(()=>packageInventory({package_manager:'apk',packages:[null]})).toThrow()
    expect(()=>packageInventory({package_manager:'apk',packages:[{name:'x',version:'a'},{name:'x',version:'b'}]})).toThrow()
  })
})

it('parses native APK and OPKG catalogs without guessing feed priority',()=>{
  expect(availablePackages('[{"name":"abc","version":"1"},{"name":"abc","version":"2"}]','apk')).toHaveLength(2)
  expect(availablePackages('Package: abc\nVersion: 1\n\nPackage: xyz\nVersion: 2\n','opkg')).toEqual([{name:'abc',version:'1'},{name:'xyz',version:'2'}])
  expect(()=>availablePackages('[{"name":"--force","version":"1"}]','apk')).toThrow()
  expect(packageCommand('remove','iperf3')).toContain(' remove iperf3')
  expect(()=>packageCommand('upgrade','kernel' as 'iperf3')).toThrow()
})

it('appends only explicit HTTPS custom feeds and guards catalog installation',()=>{
  expect(appendCustomFeed('# keep\n','/etc/opkg/customfeeds.conf','https://example.org/feed','custom')).toBe('# keep\nsrc/gz custom https://example.org/feed\n')
  expect(appendCustomFeed('','/etc/apk/repositories.d/customfeeds.list','https://example.org/feed','')).toBe('https://example.org/feed\n')
  for(const url of ['http://example.org','https://u:p@example.org/feed','https://example.org/feed?key=x','https://example.org/a b'])expect(()=>appendCustomFeed('','/etc/opkg/customfeeds.conf',url,'custom')).toThrow()
  expect(()=>appendCustomFeed('','/etc/opkg/distfeeds.conf','https://example.org/feed','custom')).toThrow()
  expect(catalogInstallCommand('htop')).toContain(' install htop')
  for(const name of ['kernel','kmod-test','busybox','--force','mywrt-core','a;b'])expect(()=>catalogInstallCommand(name)).toThrow()
})

it('preserves unrecognized feeds and disables, restores or replaces only standard custom entries',()=>{
  const path='/etc/opkg/customfeeds.conf',raw='# keep\nsrc/gz a https://example.org/feed\nsrc/gz b https://user:secret@example.org/other\n'
  expect(editableFeeds(raw,path)).toEqual([{line:2,name:'a',host:'https://example.org',disabled:false}])
  const disabled=editCustomFeed(raw,path,2,'disable')
  expect(disabled).toContain('# mywrt-disabled src/gz a')
  expect(editCustomFeed(disabled,path,2,'enable')).toBe(raw)
  expect(editCustomFeed(raw,path,2,'replace','https://mirror.example.org/feed')).toBe(raw.replace('https://example.org/feed','https://mirror.example.org/feed'))
  expect(()=>editCustomFeed(raw,path,3,'disable')).toThrow()
  expect(()=>editCustomFeed(raw,'/etc/opkg/distfeeds.conf',2,'disable')).toThrow()
})

it('routes explicit non-core package lifecycle through the native package manager',()=>{
 expect(catalogPackageCommand('remove','htop')).toContain(' remove htop')
 expect(catalogPackageCommand('upgrade','htop')).toContain(' upgrade htop')
 expect(()=>catalogPackageCommand('remove','kernel')).toThrow()
})

it('deletes only previously disabled standard custom feeds',()=>{
 const path='/etc/opkg/customfeeds.conf',raw='# keep\nsrc/gz a https://example.org/feed\nsrc/gz b https://example.org/other\n'
 expect(()=>editCustomFeed(raw,path,2,'delete')).toThrow()
 const disabled=editCustomFeed(raw,path,2,'disable')
 expect(editCustomFeed(disabled,path,2,'delete')).toBe('# keep\nsrc/gz b https://example.org/other\n')
})
