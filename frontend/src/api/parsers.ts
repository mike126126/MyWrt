import type {
  ClientDevice,
  CpuSample,
  DeviceConnectionType,
  DiscoveredApplication,
  FirmwareFlavor,
  InstalledPackage,
  InterfaceCounterSample,
  NetworkInterfaceInfo,
  PackageManagerType,
  StorageMount,
  WirelessStatus,
} from '@/types/models'
import pluginRegistry from '@adapters/plugins/registry.json'

/**
 * Compute real CPU percentage from two `/proc/stat` total/idle tick samples.
 * Never derives CPU percentage from load average.
 * Returns null on first sample, non-monotonic counter reset, or zero delta.
 */
export function computeCpuPercent(prev: CpuSample | null, curr: CpuSample | null): number | null {
  if (!prev || !curr) return null
  if (!Number.isFinite(prev.total) || !Number.isFinite(curr.total)) return null
  if (!Number.isFinite(prev.idle) || !Number.isFinite(curr.idle)) return null
  const deltaTotal = curr.total - prev.total
  const deltaIdle = curr.idle - prev.idle
  if (deltaTotal <= 0 || deltaIdle < 0 || deltaIdle > deltaTotal) return null
  const used = ((deltaTotal - deltaIdle) / deltaTotal) * 100
  return Math.max(0, Math.min(100, Math.round(used)))
}

/**
 * Compute bytes/sec throughput from two interface counter snapshots.
 * Handles first sample, interface switch, counter reset/wrap, and non-positive time delta.
 */
export function computeThroughput(
  prev: InterfaceCounterSample | null,
  curr: InterfaceCounterSample | null,
): { rxBytesPerSec: number; txBytesPerSec: number } | null {
  if (!prev || !curr) return null
  if (prev.device !== curr.device) return null
  const dtSec = (curr.timestamp - prev.timestamp) / 1000
  if (dtSec <= 0.05) return null
  const dRx = curr.rxBytes - prev.rxBytes
  const dTx = curr.txBytes - prev.txBytes
  // Counter reset / interface restart: discard this interval instead of emitting negative/bogus spikes.
  if (dRx < 0 || dTx < 0) return null
  return {
    rxBytesPerSec: dRx / dtSec,
    txBytesPerSec: dTx / dtSec,
  }
}

export function detectFirmwareFlavor(
  distro: string | undefined,
  packages: InstalledPackage[] = [],
): FirmwareFlavor {
  const lower = (distro ?? '').toLowerCase()
  if (lower.includes('fanchm')) return 'fanchmwrt'
  if (lower.includes('immortal')) return 'immortalwrt'
  if (
    packages.some((p) => {
      const n = p.name.toLowerCase()
      return n.startsWith('fwx-') || n === 'fwx' || n.startsWith('luci-app-fwx')
    })
  ) {
    return 'fanchmwrt'
  }
  if (lower.includes('openwrt')) return 'openwrt'
  return 'unknown'
}

export function detectPackageManager(reported?: string, version?: string): PackageManagerType {
  if (reported === 'apk' || reported === 'opkg') return reported
  if (version) {
    const m = /^(\d+)\./.exec(version.trim())
    if (m && Number(m[1]) >= 25) return 'apk'
    if (m && Number(m[1]) < 25) return 'opkg'
  }
  return 'unknown'
}

export function parseMemoryInfo(mem: Record<string, unknown> | undefined): {
  totalBytes: number
  usedBytes: number
  availableBytes: number
  usedPercent: number
} | null {
  if (!mem) return null
  const total = Number(mem.total)
  if (!Number.isFinite(total) || total <= 0) return null
  const available = Number.isFinite(Number(mem.available))
    ? Number(mem.available)
    : Number(mem.free ?? 0) + Number(mem.buffered ?? 0) + Number(mem.cached ?? 0)
  const clampedAvail = Math.max(0, Math.min(total, available))
  const used = Math.max(0, total - clampedAvail)
  return {
    totalBytes: total,
    usedBytes: used,
    availableBytes: clampedAvail,
    usedPercent: Math.round((used / total) * 100),
  }
}

export function parseMounts(rawMounts: unknown): StorageMount[] {
  if (!Array.isArray(rawMounts)) return []
  const seen = new Set<string>()
  const out: StorageMount[] = []
  for (const item of rawMounts) {
    if (!item || typeof item !== 'object') continue
    const r = item as Record<string, unknown>
    const mount = String(r.mount ?? '')
    const device = String(r.device ?? '')
    const size = Number(r.size ?? r.total ?? 0)
    const avail = Number(r.avail ?? r.available ?? r.free ?? 0)
    if (!mount || !Number.isFinite(size) || size <= 0) continue
    if (seen.has(mount)) continue
    seen.add(mount)
    const clampedAvail = Math.max(0, Math.min(size, avail))
    const used = Math.max(0, size - clampedAvail)
    out.push({
      device,
      mount,
      totalBytes: size,
      usedBytes: used,
      availableBytes: clampedAvail,
      usedPercent: Math.round((used / size) * 100),
    })
  }
  return out
}

export function parseNetworkInterfaces(
  dumpRaw: unknown,
  devStatusRaw: unknown,
): NetworkInterfaceInfo[] {
  const dumpList =
    dumpRaw && typeof dumpRaw === 'object' && Array.isArray((dumpRaw as { interface?: unknown }).interface)
      ? ((dumpRaw as { interface: unknown[] }).interface as Array<Record<string, unknown>>)
      : []
  const devMap =
    devStatusRaw && typeof devStatusRaw === 'object' ? (devStatusRaw as Record<string, Record<string, unknown>>) : {}

  return dumpList.map((iface) => {
    const name = String(iface.interface ?? '')
    const device = String(iface.l3_device ?? iface.device ?? '')
    const proto = String(iface.proto ?? 'none')
    const up = Boolean(iface.up)
    const ipv4Addresses = Array.isArray(iface['ipv4-address'])
      ? (iface['ipv4-address'] as Array<Record<string, unknown>>)
          .map((a) => (a.address ? `${String(a.address)}/${String(a.mask ?? '')}`.replace(/\/$/, '') : ''))
          .filter(Boolean)
      : []
    const ipv6Addresses = Array.isArray(iface['ipv6-address'])
      ? (iface['ipv6-address'] as Array<Record<string, unknown>>)
          .map((a) => (a.address ? `${String(a.address)}/${String(a.mask ?? '')}`.replace(/\/$/, '') : ''))
          .filter(Boolean)
      : []
    const routes = Array.isArray(iface.route) ? (iface.route as Array<Record<string, unknown>>) : []
    const defaultRoute = routes.find((r) => r.target === '0.0.0.0' && Number(r.mask ?? -1) === 0)
    const gateway = defaultRoute?.nexthop ? String(defaultRoute.nexthop) : null
    const dnsServers = Array.isArray(iface['dns-server'])
      ? (iface['dns-server'] as unknown[]).map((d) => String(d)).filter(Boolean)
      : []
    const uptimeSeconds = typeof iface.uptime === 'number' ? iface.uptime : null
    const devInfo = device ? devMap[device] : undefined
    const stats =
      devInfo && typeof devInfo.statistics === 'object' && devInfo.statistics
        ? (devInfo.statistics as Record<string, unknown>)
        : null
    const rxBytes = stats && Number.isFinite(Number(stats.rx_bytes)) ? Number(stats.rx_bytes) : null
    const txBytes = stats && Number.isFinite(Number(stats.tx_bytes)) ? Number(stats.tx_bytes) : null
    const macAddress = devInfo?.macaddr ? String(devInfo.macaddr) : null

    const role: 'wan' | 'lan' | 'other' =
      name === 'wan' || name === 'wan6' || Boolean(gateway)
        ? 'wan'
        : name === 'lan' || device === 'br-lan'
          ? 'lan'
          : 'other'

    return {
      name,
      device,
      proto,
      up,
      role,
      ipv4Addresses,
      ipv6Addresses,
      gateway,
      dnsServers,
      uptimeSeconds,
      rxBytes,
      txBytes,
      macAddress,
    }
  })
}

export function parseWirelessStatus(raw: unknown): WirelessStatus {
  if (!raw || typeof raw !== 'object') return { supported: false, radios: [] }
  const entries = Object.entries(raw as Record<string, unknown>)
  const radios: WirelessStatus['radios'] = []
  for (const [name, val] of entries) {
    if (!val || typeof val !== 'object') continue
    const r = val as Record<string, unknown>
    const cfg = (r.config ?? {}) as Record<string, unknown>
    const ifaces = Array.isArray(r.interfaces) ? (r.interfaces as Array<Record<string, unknown>>) : []
    const firstIfaceCfg = (ifaces[0]?.config ?? {}) as Record<string, unknown>
    const bandRaw = String(cfg.band ?? cfg.hwmode ?? '').toLowerCase()
    const band = bandRaw.includes('5') ? '5 GHz' : bandRaw.includes('6') ? '6 GHz' : bandRaw.includes('2') ? '2.4 GHz' : '未知频段'
    const channelNum = Number(cfg.channel)
    radios.push({
      name,
      up: Boolean(r.up),
      band,
      channel: Number.isFinite(channelNum) && channelNum > 0 ? channelNum : null,
      ssid: firstIfaceCfg.ssid ? String(firstIfaceCfg.ssid) : null,
    })
  }
  return { supported: radios.length > 0, radios }
}

export interface RawNeighborEntry {
  ip: string
  mac: string
  device?: string
  state?: string
}

export interface RawDhcpLease {
  ipaddr?: string
  macaddr?: string
  hostname?: string
  expires?: number
}

export interface RawHostHint {
  ipaddrs?: string[]
  ip6addrs?: string[]
  name?: string
}

export interface RawWifiStation {
  mac: string
  band?: string
  interface?: string
}

const ACTIVE_NEIGH_STATES = new Set(['REACHABLE', 'DELAY', 'PROBE'])

function normalizeMac(mac: string | undefined): string {
  return (mac ?? '').trim().toUpperCase()
}

/**
 * Deduplicate and fuse client records from neighbor table, DHCP leases, LuCI host hints,
 * and wireless association tables.
 *
 * Important invariant: a DHCP lease alone NEVER marks a device as `online`; it is marked
 * `lease-only` until corroborated by an active neighbor entry or wireless association.
 */
export function mergeClientDevices(input: {
  neighbors: RawNeighborEntry[]
  leases: RawDhcpLease[]
  hostHints: Record<string, RawHostHint>
  wifiStations: RawWifiStation[]
}): ClientDevice[] {
  const byMac = new Map<string, ClientDevice>()

  const ensure = (macRaw: string): ClientDevice | null => {
    const mac = normalizeMac(macRaw)
    if (!mac || mac === '00:00:00:00:00:00') return null
    let existing = byMac.get(mac)
    if (!existing) {
      existing = {
        id: mac,
        name: mac,
        ip: '',
        mac,
        state: 'offline',
        connectionType: 'unknown',
        interfaceName: null,
        leaseExpiresSeconds: null,
        sources: [],
        speedMBps: null,
        blocked: false,
      }
      byMac.set(mac, existing)
    }
    return existing
  }

  for (const n of input.neighbors) {
    const dev = ensure(n.mac)
    if (!dev) continue
    if (!dev.sources.includes('neigh')) dev.sources.push('neigh')
    if (n.ip && !dev.ip) dev.ip = n.ip
    if (n.device) dev.interfaceName = n.device
    const st = (n.state ?? '').toUpperCase()
    if (ACTIVE_NEIGH_STATES.has(st)) {
      dev.state = 'online'
    } else if (st === 'STALE' && dev.state === 'offline') {
      dev.state = 'lease-only'
    }
    if (dev.connectionType === 'unknown' && n.device && !n.device.startsWith('wlan') && !n.device.startsWith('phy')) {
      dev.connectionType = 'wired'
    }
  }

  for (const st of input.wifiStations) {
    const dev = ensure(st.mac)
    if (!dev) continue
    if (!dev.sources.includes('wifi')) dev.sources.push('wifi')
    dev.state = 'online'
    const b = (st.band ?? '').toLowerCase()
    dev.connectionType = b.includes('5') ? 'wifi-5g' : b.includes('2') ? 'wifi-24g' : 'wifi'
    if (st.interface) dev.interfaceName = st.interface
  }

  for (const lease of input.leases) {
    const dev = ensure(lease.macaddr ?? '')
    if (!dev) continue
    if (!dev.sources.includes('dhcp')) dev.sources.push('dhcp')
    if (lease.ipaddr && !dev.ip) dev.ip = lease.ipaddr
    if (lease.hostname && lease.hostname !== '*') dev.name = lease.hostname
    if (typeof lease.expires === 'number') dev.leaseExpiresSeconds = lease.expires
    // Do NOT promote a lease-only entry to `online`.
    if (dev.state === 'offline') dev.state = 'lease-only'
  }

  for (const [mac, hint] of Object.entries(input.hostHints)) {
    const dev = ensure(mac)
    if (!dev) continue
    if (!dev.sources.includes('hints')) dev.sources.push('hints')
    if (hint.name && (dev.name === dev.mac || !dev.name)) dev.name = hint.name
    if (!dev.ip && Array.isArray(hint.ipaddrs) && hint.ipaddrs[0]) dev.ip = hint.ipaddrs[0]
  }

  return [...byMac.values()]
    .filter((d) => Boolean(d.ip || d.state === 'online'))
    .sort((a, b) => {
      const rank = (s: ClientDevice['state']) => (s === 'online' ? 0 : s === 'lease-only' ? 1 : 2)
      const diff = rank(a.state) - rank(b.state)
      return diff !== 0 ? diff : a.name.localeCompare(b.name)
    })
}

export function discoverApplications(
  installedPackages: InstalledPackage[],
  initStatus: Record<string, { enabled?: boolean; running?: boolean }> = {},
  menuPaths: string[] = [],
): DiscoveredApplication[] {
  const pkgMap = new Map<string, string>()
  for (const p of installedPackages) {
    pkgMap.set(p.name.toLowerCase(), p.version)
  }

  return pluginRegistry.map((entry) => {
    let matchedPkg: string | null = null
    let version: string | null = null
    for (const candidate of entry.packages) {
      const v = pkgMap.get(candidate.toLowerCase())
      if (v !== undefined) {
        matchedPkg = candidate
        version = v
        break
      }
    }

    let running: boolean | null = null
    if (matchedPkg) {
      for (const initName of entry.initScripts) {
        const st = initStatus[initName]
        if (st) {
          running = typeof st.running === 'boolean' ? st.running : null
          break
        }
      }
    }

    return {
      id: entry.id,
      name: entry.name,
      packageName: matchedPkg ?? entry.packages[0] ?? entry.id,
      version,
      description: entry.description,
      category: entry.category as DiscoveredApplication['category'],
      adapterMode: entry.adapterMode as DiscoveredApplication['adapterMode'],
      status: matchedPkg ? 'available' : 'not-installed',
      running,
      initScripts: [...entry.initScripts],
      luciPath: matchedPkg && menuPaths.includes(entry.luciPath) ? entry.luciPath : undefined,
      nativeMenuPaths: matchedPkg ? [...new Set(menuPaths.filter(path=>typeof path==='string'&&/^\/cgi-bin\/luci\/admin\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(path)&&(path===entry.luciPath||path.startsWith(entry.luciPath+'/'))))].sort().slice(0,128) : [],
      iconIndex: entry.iconIndex,
    }
  })
}

export function formatConnectionType(t: DeviceConnectionType): string {
  switch (t) {
    case 'wired':
      return '有线连接'
    case 'wifi-5g':
      return '5 GHz'
    case 'wifi-24g':
      return '2.4 GHz'
    case 'wifi':
      return '无线连接'
    default:
      return '未知方式'
  }
}
