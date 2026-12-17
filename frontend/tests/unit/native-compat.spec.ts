import { describe, expect, it } from 'vitest'
import { discoverApplications } from '@/api/parsers'
import { pluginFeaturePath, safeNativePluginPath, examNativePaths } from '@/features/native-compat'

describe('Native plugin route detection', () => {
  it('requires a real menu and installed package, never guesses from package alone', () => {
    const packages = [{ name: 'appfilter', version: '7.0' }]
    const path = '/cgi-bin/luci/admin/services/appfilter'
    const missing = discoverApplications(packages, {}, [])
    expect(pluginFeaturePath('appfilter', missing)).toBeUndefined()
    const installed = discoverApplications(packages, { appfilter: { enabled: true } }, [path])
    expect(pluginFeaturePath('appfilter', installed)).toBe(path)
    expect(installed.find(a => a.id === 'openappfilter')?.running).toBeNull()
    expect(pluginFeaturePath('appfilter', discoverApplications([], {}, [path]))).toBeUndefined()
  })
  it('rejects external and arbitrary URLs', () => {
    for (const url of ['https://evil.invalid/', '/cgi-bin/luci/admin/../x', '/cgi-bin/luci/admin/x?token=y'])
      expect(safeNativePluginPath(url)).toBeUndefined()
  })
})

it('recognizes split FWX packages without inventing a menu', () => {
  const packages = [{ name: 'luci-app-fwx-appfilter', version: '1' }]
  const path = '/cgi-bin/luci/admin/fwx'
  expect(pluginFeaturePath('appfilter', discoverApplications(packages, {}, [path]))).toBe(path)
  expect(pluginFeaturePath('appfilter', discoverApplications(packages, {}, []))).toBeUndefined()
})

it('lists only installed exam plugin menu descendants, even without a root action',()=>{
 const root='/cgi-bin/luci/admin/fwx/exam',paths=[root+'/questions',root+'/scores',root+'2/other',root+'/../evil',root+'/bad?token=x']
 expect(examNativePaths(discoverApplications([{name:'luci-app-fwx-exam',version:'1'}],{},paths))).toEqual([root+'/questions',root+'/scores'])
 expect(examNativePaths(discoverApplications([],{},paths))).toEqual([])
})
