import { ApiError } from './errors'
import { createReservationApi } from './reservations'
import { createUciTransaction } from './uci-transaction'
import { createNetworkConfigApi } from './network-config'
import { createAccountingApi } from './accounting'
import { createFilesApi } from './router-files'
import { createLocalSettingsApi } from './local-settings'
import { createProbeApi } from './probes'
import { createPluginConfigApi } from './plugin-config'
import { createConnectionsApi } from './connections'
import { createWirelessApi } from './wireless-config'
import {createAdvancedStatusApi} from './advanced-status'
import {createFwxFeatureEditor} from './fwx-feature-editor'
import {createFwxOnlineApi} from './fwx-online'
import {createNikkiProfilesApi} from './nikki-profiles'
import {createFwxApi} from './fwx-control'
import {createFwxNativeApi} from './fwx-native'
import {createHarborMutationApi} from './harbor-mutation'
import {createRoutingApi} from './routing-config'
import {createMaintenanceApi} from './maintenance'
import {createTailnetApi} from './tailnet'
import {createRestoreApi} from './restore'
import {createFirmwareApi} from './firmware'
import {createFwxRecordsApi} from './fwx-records'
import {createOptionalPackagesApi} from './optional-packages'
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
  RouterUpdateStatus,
  SystemOverview,
  UpdateChannel,
  UpdateCheckResult,
  UpdateHistoryItem,
  UpdateProgressInfo,
  UpdateSource,
  UpdateState,
} from '@/types/models'

/**
 * Logical business API modules built on top of OpenWrt native ubus/rpcd
 * (`session`, `system`, `network.interface`, `network.device`, `luci-rpc`, `luci`, `uci`)
 * plus optional `mywrt` ucode rpcd extension from `mywrt-core`.
 */
export function createApiModules(client: ApiClient) {
  let lastCpuSample: CpuSample | null = null
  const transaction = createUciTransaction(client)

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
    async serviceStatus(names:readonly string[],signal?:AbortSignal):Promise<{name:string;state:'running'|'stopped'|'unknown';instances:number|null}[]> {
      const allowed=new Set(['nikki','oaf','openappfilter','appfilter','tailscale','tailscaled','fwx','fwx-appfilter','fwx-macfilter'])
      return Promise.all([...new Set(names)].filter(n=>allowed.has(n)).map(async name=>{
        const raw=await tryCall<Record<string,unknown>>('service','list',{name,verbose:false},signal)
        const service=raw?.[name] as {instances?:Record<string,{running?:unknown}>}|undefined
        const items=service?.instances&&typeof service.instances==='object'?Object.values(service.instances):null
        const state=items?.some(v=>v?.running===true)?'running':items?.length&&items.every(v=>v?.running===false)?'stopped':'unknown'
        return {name,state,instances:items?.length??null}
      }))
    },
    async discover(signal?: AbortSignal): Promise<{
      apps: DiscoveredApplication[]
      installedPackages: InstalledPackage[]
      packageManager: string
      packageQuerySupported: boolean
    }> {
      const [pkgResult, initList, menu] = await Promise.all([
        packages.listInstalled(signal),
        tryCall<Record<string, { enabled?: boolean; running?: boolean }>>('luci', 'getInitList', {}, signal),
        tryCall<{ paths?: string[] }>('mywrt', 'menu_paths', {}, signal),
      ])
      return {
        apps: discoverApplications(pkgResult.packages, initList ?? {}, Array.isArray(menu?.paths) ? menu.paths : []),
        installedPackages: pkgResult.packages,
        packageManager: pkgResult.packageManager,
        packageQuerySupported: pkgResult.supported,
      }
    },
  }

  const telemetry = {
    async connectionCounts(signal?: AbortSignal): Promise<{ count: number | null; max: number | null }> {
      const res = await client.callRead<{ count?: unknown; max?: unknown }>('mywrt', 'connection_counts', {}, { signal })
      const count = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null
      return { count: count(res.count), max: count(res.max) }
    },
    async systemLogs(signal?: AbortSignal): Promise<{ available: boolean; text: string }> {
      const res = await client.callRead<{ available?: unknown; text?: unknown }>('mywrt', 'system_logs', {}, { signal })
      return { available: res.available === true, text: typeof res.text === 'string' ? res.text.slice(-65536) : '' }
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
    async getStatus(signal?: AbortSignal): Promise<RouterUpdateStatus> {
      const res = await tryCall<Record<string, unknown>>('mywrt.update', 'status', {}, signal)
      if (!res || res.ok === false) {
        return {
          available: false,
          currentVersion: __APP_VERSION__,
          apkVersion: 'unknown',
          gitRevision: __GIT_REVISION__,
          pwaVersion: __APP_VERSION__,
          protocolVersion: '1',
          channel: 'development',
          source: 'auto',
          autoCheck: true,
          checkIntervalSec: 21600,
          previousVersion: '',
          rollbackAvailable: false,
          latestTaskId: '',
          state: 'idle',
          progress: 0,
          message: '未检测到路由器端 mywrt-updater 引擎，请确认已安装 mywrt-core >= 0.1.0_alpha1-r2。',
          error: typeof res?.error === 'string' ? res.error : '',
        }
      }
      return {
        available: true,
        currentVersion: String(res.current_version || __APP_VERSION__),
        apkVersion: String(res.apk_version || 'unknown'),
        gitRevision: String(res.git_commit || __GIT_REVISION__),
        pwaVersion: String(res.pwa_version || __APP_VERSION__),
        protocolVersion: String(res.protocol_version || '1'),
        channel: (res.channel as UpdateChannel) || 'development',
        source: (res.source as UpdateSource) || 'auto',
        autoCheck: Boolean(Number(res.auto_check ?? 1)),
        checkIntervalSec: Number(res.check_interval_sec ?? 21600),
        previousVersion: String(res.previous_version || ''),
        rollbackAvailable: Boolean(res.rollback_available),
        latestTaskId: String(res.latest_task_id || ''),
        state: (res.state as UpdateState) || 'idle',
        progress: Number(res.progress ?? 0),
        message: String(res.message || ''),
        error: String(res.error || ''),
      }
    },

    async check(channel: UpdateChannel, version = '', signal?: AbortSignal): Promise<UpdateCheckResult> {
      const res = await client.callRead<Record<string, unknown>>(
        'mywrt.update',
        'check',
        { channel, version },
        { signal, timeout: 30_000 },
      )
      return {
        ok: Boolean(res.ok),
        channel: (res.channel as UpdateChannel) || channel,
        currentVersion: String(res.current_version || __APP_VERSION__),
        latestVersion: String(res.latest_version || ''),
        latestApkVersion: String(res.latest_apk_version || ''),
        pwaVersion: String(res.pwa_version || ''),
        updateAvailable: Boolean(res.update_available),
        comparison: (Number(res.comparison ?? 0) as -1 | 0 | 1) || 0,
        totalSizeBytes: Number(res.total_size_bytes ?? 0),
        requiresReboot: Boolean(res.requires_reboot),
        signingKeyId: String(res.signing_key_id || ''),
        releaseNotes: String(res.release_notes || ''),
        manifestUrl: String(res.manifest_url || ''),
        message: typeof res.message === 'string' ? res.message : undefined,
        error: typeof res.error === 'string' ? res.error : undefined,
      }
    },

    async start(
      channel: UpdateChannel,
      version = '',
      source: UpdateSource = 'auto',
    ): Promise<{ ok: boolean; taskId?: string; error?: string }> {
      const res = await transaction.guardUpdate(() => client.callWrite<Record<string, unknown>>('mywrt.update', 'start', {
        channel,
        version,
        source,
      }))
      return {
        ok: Boolean(res.ok),
        taskId: typeof res.task_id === 'string' ? res.task_id : undefined,
        error: typeof res.error === 'string' ? res.error : undefined,
      }
    },

    async progress(taskId = '', signal?: AbortSignal): Promise<UpdateProgressInfo> {
      const res = await client.callRead<Record<string, unknown>>(
        'mywrt.update',
        'progress',
        { task_id: taskId },
        { signal },
      )
      return {
        taskId: String(res.task_id || taskId),
        state: (res.state as UpdateState) || 'idle',
        progress: Number(res.progress ?? 0),
        message: String(res.message || ''),
        error: String(res.error || ''),
        targetVersion: String(res.target_version || ''),
        updatedAt: String(res.updated_at || ''),
      }
    },

    async logs(taskId = '', signal?: AbortSignal): Promise<string> {
      const res = await client.callRead<{ logs?: string }>(
        'mywrt.update',
        'logs',
        { task_id: taskId },
        { signal },
      )
      return String(res.logs ?? '')
    },

    async cancel(taskId: string): Promise<{ ok: boolean; message?: string; error?: string }> {
      const res = await client.callWrite<Record<string, unknown>>('mywrt.update', 'cancel', {
        task_id: taskId,
      })
      return {
        ok: Boolean(res.ok),
        message: typeof res.message === 'string' ? res.message : undefined,
        error: typeof res.error === 'string' ? res.error : undefined,
      }
    },

    async history(signal?: AbortSignal): Promise<UpdateHistoryItem[]> {
      const res = await tryCall<{ items?: UpdateHistoryItem[] }>('mywrt.update', 'history', {}, signal)
      return Array.isArray(res?.items) ? res.items : []
    },

    async rollback(): Promise<{ ok: boolean; taskId?: string; state?: string; error?: string }> {
      const res = await transaction.guardUpdate(() => client.callWrite<Record<string, unknown>>(
        'mywrt.update',
        'rollback',
        {},
        { timeout: 60_000 },
      ))
      return {
        ok: Boolean(res.ok),
        taskId: typeof res.task_id === 'string' ? res.task_id : undefined,
        state: typeof res.state === 'string' ? res.state : undefined,
        error: typeof res.error === 'string' ? res.error : undefined,
      }
    },

    async savePreferences(prefs: {
      channel?: UpdateChannel
      source?: UpdateSource
      autoCheck?: boolean
    }): Promise<{ ok: boolean; error?: string }> {
      const res = await client.callWrite<Record<string, unknown>>('mywrt.update', 'preferences', {
        channel: prefs.channel ?? '',
        source: prefs.source ?? '',
        auto_check: prefs.autoCheck === undefined ? '' : prefs.autoCheck ? '1' : '0',
      })
      return {
        ok: Boolean(res.ok),
        error: typeof res.error === 'string' ? res.error : undefined,
      }
    },
  }

  return {
    auth,
    capabilities,
    system,
    network,
    devices,
    reservations: createReservationApi(client, transaction),
    configuration: createNetworkConfigApi(client, transaction),
    transaction,
    localSettings: createLocalSettingsApi(client,transaction),
    accounting: createAccountingApi(client),
    connections: createConnectionsApi(client),
    wireless: createWirelessApi(client,transaction),
    advancedStatus: createAdvancedStatusApi(client,transaction),
    fwx: createFwxApi(client,transaction),
    fwxNative: createFwxNativeApi(client,transaction),
    fwxFeatureEditor: createFwxFeatureEditor(client,transaction),
    fwxOnline: createFwxOnlineApi(client,transaction),
    fwxRecords: createFwxRecordsApi(client),
    files: createFilesApi(client),
    harbor: createHarborMutationApi(client,transaction),
    routing: createRoutingApi(client,transaction),
    maintenance: createMaintenanceApi(client,transaction),
    applications,
    pluginConfig: createPluginConfigApi(client,transaction),
    nikkiProfiles: createNikkiProfilesApi(client,transaction),
    tailnet: createTailnetApi(client,transaction),
    restore: createRestoreApi(client,transaction),
    firmware: createFirmwareApi(client,transaction),
    packages,
    optionalPackages: createOptionalPackagesApi(client,transaction),
    diagnostics,
    probes: createProbeApi(client),
    telemetry,
    updates,
  }
}

export type ApiModules = ReturnType<typeof createApiModules>
