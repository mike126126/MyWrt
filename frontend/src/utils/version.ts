/**
 * Unified MyWrt Version Management Engine.
 * Handles SemVer, prerelease identifiers (alpha.N, beta.N, test.N),
 * release channels (stable / beta / development), and monotonic OpenWrt APK v3 mapping.
 */

export type ReleaseChannel = 'stable' | 'beta' | 'development'

export interface ParsedVersion {
  raw: string
  major: number
  minor: number
  patch: number
  /** Ordered prerelease tokens, e.g. ['alpha', 1, 'test', 2] */
  prerelease: Array<string | number>
}

const SEMVER_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/

export function parseVersion(input: string): ParsedVersion | null {
  const m = SEMVER_RE.exec(input.trim())
  if (!m) return null
  const major = Number(m[1])
  const minor = Number(m[2])
  const patch = Number(m[3])
  const preRaw = m[4]
  const prerelease: Array<string | number> = preRaw
    ? preRaw
        .split(/[.-]/)
        .filter(Boolean)
        .map((tok) => (/^\d+$/.test(tok) ? Number(tok) : tok.toLowerCase()))
    : []
  return { raw: input.trim().replace(/^v/, ''), major, minor, patch, prerelease }
}

const PRE_RANK: Record<string, number> = {
  dev: 1,
  alpha: 2,
  test: 2,
  beta: 3,
  rc: 4,
}

/**
 * Compare two MyWrt SemVer strings.
 * Returns -1 if a < b, 0 if a == b, 1 if a > b.
 * Never uses lexicographical string sorting for numbers (alpha.2 < alpha.10, test.2 < test.3).
 */
export function compareVersions(aRaw: string, bRaw: string): -1 | 0 | 1 {
  const a = parseVersion(aRaw)
  const b = parseVersion(bRaw)
  if (!a || !b) {
    throw new Error(`Invalid version comparison: "${aRaw}" vs "${bRaw}"`)
  }
  if (a.major !== b.major) return a.major < b.major ? -1 : 1
  if (a.minor !== b.minor) return a.minor < b.minor ? -1 : 1
  if (a.patch !== b.patch) return a.patch < b.patch ? -1 : 1

  // Release without prerelease is always higher than any prerelease of the same X.Y.Z
  if (a.prerelease.length === 0 && b.prerelease.length === 0) return 0
  if (a.prerelease.length === 0) return 1
  if (b.prerelease.length === 0) return -1

  const len = Math.max(a.prerelease.length, b.prerelease.length)
  for (let i = 0; i < len; i++) {
    const ta = a.prerelease[i]
    const tb = b.prerelease[i]
    if (ta === undefined) return -1
    if (tb === undefined) return 1
    if (ta === tb) continue

    if (typeof ta === 'number' && typeof tb === 'number') {
      return ta < tb ? -1 : 1
    }
    if (typeof ta === 'string' && typeof tb === 'string') {
      const ra = PRE_RANK[ta]
      const rb = PRE_RANK[tb]
      if (ra !== undefined && rb !== undefined && ra !== rb) {
        return ra < rb ? -1 : 1
      }
      return ta < tb ? -1 : 1
    }
    // Numeric identifiers have lower precedence than non-numeric per SemVer 2.0.0
    return typeof ta === 'number' ? -1 : 1
  }
  return 0
}

export function isNewerVersion(candidate: string, current: string): boolean {
  return compareVersions(candidate, current) === 1
}

export function isDowngrade(candidate: string, current: string): boolean {
  return compareVersions(candidate, current) === -1
}

export function inferChannel(version: string): ReleaseChannel {
  const p = parseVersion(version)
  if (!p) return 'development'
  if (p.prerelease.length === 0) return 'stable'
  const first = String(p.prerelease[0] ?? '')
  if (first === 'beta' || first === 'rc') return 'beta'
  return 'development'
}

/**
 * Deterministic monotonic mapping from MyWrt SemVer to OpenWrt APK v3 version
 * (`PKG_VERSION` + `PKG_RELEASE` => `<pkg_version>-r<pkg_release>`).
 * Verified against OpenWrt 25.12.6 `apk version -t`:
 *   0.1.0-alpha.1-test.2 -> 0.1.0_alpha1-r2
 *   0.1.0-alpha.1-test.3 -> 0.1.0_alpha1-r3
 *   0.1.0-alpha.2        -> 0.1.0_alpha2-r1
 *   0.1.0-alpha.10       -> 0.1.0_alpha10-r1
 *   0.1.0-beta.1         -> 0.1.0_beta1-r1
 *   0.1.0                -> 0.1.0-r1
 */
export function semverToApkVersion(version: string): {
  pkgVersion: string
  pkgRelease: number
  apkVersion: string
} {
  const p = parseVersion(version)
  if (!p) throw new Error(`Invalid SemVer: ${version}`)
  const base = `${p.major}.${p.minor}.${p.patch}`
  if (p.prerelease.length === 0) {
    return { pkgVersion: base, pkgRelease: 1, apkVersion: `${base}-r1` }
  }

  let stage = ''
  let stageNum = 1
  let testNum = 1

  const tokens = p.prerelease
  if (tokens[0] === 'alpha' || tokens[0] === 'beta' || tokens[0] === 'rc') {
    stage = String(tokens[0])
    if (typeof tokens[1] === 'number') stageNum = tokens[1]
    const testIdx = tokens.indexOf('test')
    if (testIdx !== -1 && typeof tokens[testIdx + 1] === 'number') {
      testNum = Number(tokens[testIdx + 1])
    }
  } else {
    stage = 'alpha'
    stageNum = 0
    if (typeof tokens[1] === 'number') testNum = tokens[1]
  }

  const pkgVersion = `${base}_${stage}${stageNum}`
  const pkgRelease = testNum
  return { pkgVersion, pkgRelease, apkVersion: `${pkgVersion}-r${pkgRelease}` }
}
