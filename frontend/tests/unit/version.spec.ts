import { describe, expect, it } from 'vitest'
import {
  compareVersions,
  inferChannel,
  isDowngrade,
  isNewerVersion,
  parseVersion,
  semverToApkVersion,
} from '@/utils/version'

describe('Unified SemVer & OpenWrt APK version management', () => {
  it('orders alpha, test, beta, and stable versions numerically (never lexicographically)', () => {
    const ordered = [
      '0.1.0-alpha.1-test.1',
      '0.1.0-alpha.1-test.2',
      '0.1.0-alpha.1-test.3',
      '0.1.0-alpha.1-test.10',
      '0.1.0-alpha.2',
      '0.1.0-alpha.10',
      '0.1.0-beta.1',
      '0.1.0-beta.2',
      '0.1.0-rc.1',
      '0.1.0',
      '0.2.0-alpha.1',
      '0.2.0',
    ]

    for (let i = 0; i < ordered.length - 1; i++) {
      const lower = ordered[i]!
      const higher = ordered[i + 1]!
      expect(compareVersions(lower, higher), `${lower} < ${higher}`).toBe(-1)
      expect(compareVersions(higher, lower), `${higher} > ${lower}`).toBe(1)
      expect(isNewerVersion(higher, lower)).toBe(true)
      expect(isDowngrade(lower, higher)).toBe(true)
    }
    expect(compareVersions('v0.1.0-alpha.1-test.2', '0.1.0-alpha.1-test.2')).toBe(0)
  })

  it('maps SemVer to monotonically increasing OpenWrt APK v3 versions', () => {
    expect(semverToApkVersion('0.1.0-alpha.1-test.2')).toEqual({
      pkgVersion: '0.1.0_alpha1',
      pkgRelease: 2,
      apkVersion: '0.1.0_alpha1-r2',
    })
    expect(semverToApkVersion('0.1.0-alpha.1-test.3')).toEqual({
      pkgVersion: '0.1.0_alpha1',
      pkgRelease: 3,
      apkVersion: '0.1.0_alpha1-r3',
    })
    expect(semverToApkVersion('0.1.0-alpha.10')).toEqual({
      pkgVersion: '0.1.0_alpha10',
      pkgRelease: 1,
      apkVersion: '0.1.0_alpha10-r1',
    })
    expect(semverToApkVersion('0.1.0-beta.1')).toEqual({
      pkgVersion: '0.1.0_beta1',
      pkgRelease: 1,
      apkVersion: '0.1.0_beta1-r1',
    })
    expect(semverToApkVersion('0.1.0')).toEqual({
      pkgVersion: '0.1.0',
      pkgRelease: 1,
      apkVersion: '0.1.0-r1',
    })
  })

  it('infers release channels and rejects invalid versions', () => {
    expect(inferChannel('0.1.0-alpha.1-test.2')).toBe('development')
    expect(inferChannel('0.1.0-beta.1')).toBe('beta')
    expect(inferChannel('0.1.0')).toBe('stable')
    expect(parseVersion('not-a-version')).toBeNull()
    expect(() => compareVersions('invalid', '0.1.0')).toThrow()
  })
})
