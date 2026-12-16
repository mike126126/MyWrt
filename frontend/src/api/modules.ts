import { ApiError } from './errors'
import type { ApiClient } from './client'
import {
  computeCpuPercent,
  detectFirmwareFlavor,
  detectPackageManager,
  discoverApplications,
  mergeClientDevices,
  parseMemoryInfo,
  parseMounts,
  parseNetworkInterfaces,
  parseWirelessStatus,
  type RawDhcpLease,
  type RawHostHint,
  type RawNeighborEntry,
  type RawWifiStation,
} from './parsers'
import type {
  Capabilities,
  ClientDevice,
  CpuSample,
  DiscoveredApplication,
  InstalledPackage,
  NetworkSummary,
  SystemOverview,
  UpdateChannel,
  UpdateStatusInfo,
} from '@/types/models'

/**
 * Logical business API modules built on top of OpenWrt native ubus/rpcd
 * (`session`, `system`, `network.interface`, `network.device`, `luci-rpc`, `luci`, `uci`)
 * plus optional `mywrt` ucode rpcd extension from `mywrt-core`.
 */
export function createApiModules(client: ApiClient) {
  let lastCpuSample: CpuSample | null = null

  async function tryCall<T>(
    object: string,
    method: string,
    args: Record<string, unknown> = {},
    signal?: AbortSignal,
  ): Promise<T | null> {
    try {
      return await client.callRead<T>(object, method, args, { signal })
    } catch (e) {
      if (e instanceof ApiError && (e.kind === 'not-found' || e.kind === 'unsupported' || e.kind === 'permission')) {
        return null
      }
      throw e
    }
  }

  const auth = {
    login: (username: string, password: string, timeoutSec?: number) =>
      client.login(username, password, timeoutSec),
    logout: () => client.logout(),
    verify: () => client.verifySession(),
    checkAccess: (scope: string, object: string, fn: string) => client.checkAccess(scope, object, fn),
  }

  const capabilities = {
    async detect(signal?: AbortSignal): Promise<Capabilities> {
      const [board, mywrtCaps, wireless, pkgRes, sysPerm, netPerm, devPerm, mywrtPerm] = await Promise.all([
        tryCall<Record<string, unknown>>('system', 'board', {}, signal),
        tryCall<Record<string, unknown>>('mywrt', 'capabilities', {}, signal),
        tryCall<Record<string, unknown>>('luci-rpc', 'getWirelessDevices', {}, signal),
        tryCall<{ packages?: InstalledPackage[]; package_manager?: string }>('mywrt', 'packages', {}, signal),
        client.checkAccess('ubus', 'system', 'info'),
        client.checkAccess('ubus', 'network.interface', 'dump'),
        client.checkAccess('ubus', 'luci-rpc', 'getHostHints'),
        client.checkAccess('ubus', 'mywrt', 'status'),
      ])

      const release = (board?.release ?? {}) as Record<string, unknown>
      const distroName = String(release.distribution ?? mywrtCaps?.distro ?? 'OpenWrt')
      const version = String(release.version ?? mywrtCaps?.version ?? '未知')
      const revision = String(release.revision ?? '')
      const target = String(release.target ?? '')
      const kernel = String(board?.kernel ?? '')
      const model = String(board?.model ?? board?.board_name ?? '未知设备')
      const hostname = String(board?.hostname ?? 'OpenWrt')
      const architecture = String(mywrtCaps?.arch ?? target ?? '未知')
      const packagesList = Array.isArray(pkgRes?.packages) ? pkgRes.packages : []
      const flavor = detectFirmwareFlavor(distroName, packagesList)
      const packageManager = detectPackageManager(
        typeof mywrtCaps?.package_manager === 'string'
          ? mywrtCaps.package_manager
          : pkgRes?.package_manager,
        version,
      )
      const wirelessStatus = parseWirelessStatus(wireless)

      return {
        flavor,
        distroName,
        version,
        revision,
        target,
        architecture,
        kernel,
        model,
        hostname,
        packageManager,
        hasMywrtCore: mywrtCaps !== null,
        hasLuciRpc: wireless !== null || devPerm,
        hasLuciUcode: true,
        hasUci: await client.checkAccess('ubus', 'uci', 'get'),
        hasWirelessHardware: wirelessStatus.supported,
        hasHttps: typeof window !== 'undefined' && window.location.protocol === 'https:',
        luciMenuType: mywrtCaps?.luci_menu_type === 'lua' ? 'lua' : 'js',
        installedAdapters: discoverApplications(packagesList)
          .filter((a) => a.status === 'available')
          .map((a) => a.id),
        permissions: {
          systemRead: sysPerm,
          networkRead: netPerm,
          devicesRead: devPerm || mywrtPerm,
          packagesRead: mywrtPerm,
          mywrtRead: mywrtPerm,
        },
      }
    },
  }

  const system = {
    resetCpuSample(): void {
      lastCpuSample = null
    },

    async getOverview(signal?: AbortSignal): Promise<SystemOverview> {
      const [board, info, mywrtStatus, luciMounts] = await Promise.all([
        client.callRead<Record<string, unknown>>('system', 'board', {}, { signal }),
        client.callRead<Record<string, unknown>>('system', 'info', {}, { signal }),
        tryCall<Record<string, unknown>>('mywrt', 'status', {}, signal),
        tryCall<{ result?: unknown[] }>('luci', 'getMountPoints', {}, signal),
      ])

      const release = (board.release ?? {}) as Record<string, unknown>
      const rawLoad = Array.isArray(info.load) ? info.load : null
      const loadAvg: [number, number, number] | null =
        rawLoad && rawLoad.length >= 3
          ? [
              Number((Number(rawLoad[0]) / 65536).toFixed(2)),
              Number((Number(rawLoad[1]) / 65536).toFixed(2)),
              Number((Number(rawLoad[2]) / 65536).toFixed(2)),
            ]
          : null

      let cpuPercent: number | null = null
      const cpuRaw = mywrtStatus?.cpu as { total?: number; idle?: number } | undefined
      if (cpuRaw && typeof cpuRaw.total === 'number' && typeof cpuRaw.idle === 'number') {
        const sample: CpuSample = { total: cpuRaw.total, idle: cpuRaw.idle, timestamp: Date.now() }
        cpuPercent = computeCpuPercent(lastCpuSample, sample)
        lastCpuSample = sample
      }

      const tempRaw = mywrtStatus?.temperature_c
      const temperatureC =
        typeof tempRaw === 'number' && Number.isFinite(tempRaw) ? Math.round(tempRaw) : null

      const mounts = parseMounts(mywrtStatus?.mounts ?? luciMounts?.result)
      const rootMount = mounts.find((m) => m.mount === '/overlay') ?? mounts.find((m) => m.mount === '/') ?? mounts[0] ?? null

      const version = String(release.version ?? '未知')
      const pkgMgr = detectPackageManager(
        typeof mywrtStatus?.package_manager === 'string' ? mywrtStatus.package_manager : undefined,
        version,
      )

      return {
        model: String(board.model ?? board.board_name ?? '未知设备'),
        hostname: String(board.hostname ?? 'OpenWrt'),
        distro: String(release.distribution ?? 'OpenWrt'),
        version,
        kernel: String(board.kernel ?? '未知'),
        architecture: String(mywrtStatus?.arch ?? release.target ?? '未知'),
        uptimeSeconds: typeof info.uptime === 'number' ? info.uptime : null,
        loadAvg,
        cpuPercent,
        temperatureC,
        memory: parseMemoryInfo(info.memory as Record<string, unknown> | undefined),
        storage: rootMount,
        mounts,
        packageManager: pkgMgr,
      }
    },
  }

  const network = {
    async getSummary(signal?: AbortSignal): Promise<NetworkSummary> {
      const [dump, devStatus, wirelessRaw, leasesRaw] = await Promise.all([
        client.callRead<Record<string, unknown>>('network.interface', 'dump', {}, { signal }),
        tryCall<Record<string, unknown>>('network.device', 'status', {}, signal),
        tryCall<Record<string, unknown>>('luci-rpc', 'getWirelessDevices', {}, signal),
        tryCall<{ dhcp_leases?: RawDhcpLease[] }>('luci-rpc', 'getDHCPLeases', { family: 4 }, signal),
      ])

      const interfaces = parseNetworkInterfaces(dump, devStatus)
      const wanInterface =
        interfaces.find((i) => i.name === 'wan') ?? interfaces.find((i) => i.role === 'wan') ?? null
      const lanInterface =
        interfaces.find((i) => i.name === 'lan') ?? interfaces.find((i) => i.role === 'lan') ?? null
      const wireless = parseWirelessStatus(wirelessRaw)

      const dnsSet = new Set<string>()
      for (const iface of interfaces) {
        for (const d of iface.dnsServers) dnsSet.add(d)
      }

      const lanIp = lanInterface?.ipv4Addresses[0]?.split('/')[0] ?? null
      const leases = Array.isArray(leasesRaw?.dhcp_leases) ? leasesRaw.dhcp_leases : []

      return {
        wanConnected: Boolean(wanInterface?.up),
        wanInterface,
        lanInterface,
        interfaces,
        wireless,
        dhcp: {
          enabled: leasesRaw !== null ? true : null,
          leaseCount: leases.length,
          lanAddress: lanIp,
          lanNetmask: null,
        },
        dnsServers: [...dnsSet],
      }
    },
  }

  const devices = {
    async list(signal?: AbortSignal): Promise<ClientDevice[]> {
      const [mywrtClients, leasesRaw, hintsRaw] = await Promise.all([
        tryCall<{
          neighbors?: RawNeighborEntry[]
          wifi_stations?: RawWifiStation[]
        }>('mywrt', 'clients', {}, signal),
        tryCall<{ dhcp_leases?: RawDhcpLease[] }>('luci-rpc', 'getDHCPLeases', { family: 4 }, signal),
        tryCall<Record<string, RawHostHint>>('luci-rpc', 'getHostHints', {}, signal),
      ])

      return mergeClientDevices({
        neighbors: Array.isArray(mywrtClients?.neighbors) ? mywrtClients.neighbors : [],
        leases: Array.isArray(leasesRaw?.dhcp_leases) ? leasesRaw.dhcp_leases : [],
        hostHints: hintsRaw ?? {},
        wifiStations: Array.isArray(mywrtClients?.wifi_stations) ? mywrtClients.wifi_stations : [],
      })
    },
  }

  const packages = {
    async listInstalled(signal?: AbortSignal): Promise<{
      packageManager: string
      packages: InstalledPackage[]
      supported: boolean
    }> {
      const res = await tryCall<{ package_manager?: string; packages?: InstalledPackage[] }>(
        'mywrt',
        'packages',
        {},
        signal,
      )
      if (!res) {
        return { packageManager: 'unknown', packages: [], supported: false }
      }
      return {
        packageManager: res.package_manager ?? 'unknown',
        packages: Array.isArray(res.packages) ? res.packages : [],
        supported: true,
      }
    },
  }

  const applications = {
    async discover(signal?: AbortSignal): Promise<{
      apps: DiscoveredApplication[]
      installedPackages: InstalledPackage[]
      packageManager: string
      packageQuerySupported: boolean
    }> {
      const [pkgResult, initList] = await Promise.all([
        packages.listInstalled(signal),
        tryCall<Record<string, { enabled?: boolean; running?: boolean }>>('luci', 'getInitList', {}, signal),
      ])
      return {
        apps: discoverApplications(pkgResult.packages, initList ?? {}),
        installedPackages: pkgResult.packages,
        packageManager: pkgResult.packageManager,
        packageQuerySupported: pkgResult.supported,
      }
    },
  }

  const diagnostics = {
    /** Read-only summary of recent system state; active probes (ping/trace) are gated in alpha.1. */
    async getStatus(signal?: AbortSignal): Promise<{ available: boolean; reason?: string }> {
      const ok = await client.checkAccess('ubus', 'mywrt', 'status')
      if (!ok) {
        return { available: false, reason: '未安装 mywrt-core 扩展或权限不足' }
      }
      await tryCall('mywrt', 'status', {}, signal)
      return { available: true }
    },
  }

  const updates = {
    getStatus(channel: UpdateChannel = 'stable'): UpdateStatusInfo {
      return {
        currentVersion: __APP_VERSION__,
        gitRevision: __GIT_REVISION__,
        buildTime: __BUILD_TIME__,
        channel,
        state: 'unconfigured',
        manifestConfigured: false,
        signatureConfigured: false,
        latestVersion: null,
        changelog: [],
        message: '在线升级清单与发布签名尚未启用，当前版本仅提供架构与手动升级指引。',
      }
    },
  }

  return {
    auth,
    capabilities,
    system,
    network,
    devices,
    applications,
    packages,
    diagnostics,
    updates,
  }
}

export type ApiModules = ReturnType<typeof createApiModules>
