/**
 * Unified domain models for MyWrt.
 * Page components consume only these normalized types and never depend on
 * firmware-specific ubus response structures.
 */

export type FeatureStatus =
  | 'available'
  | 'unavailable'
  | 'not-installed'
  | 'not-implemented'
  | 'permission-denied'
  | 'offline'
  | 'error'

export type DataSourceMode = 'router' | 'mock'

export type ConnectionState = 'connected' | 'connecting' | 'offline' | 'auth-required' | 'error'

export type FirmwareFlavor = 'openwrt' | 'immortalwrt' | 'fanchmwrt' | 'unknown'

export type PackageManagerType = 'apk' | 'opkg' | 'unknown'

export interface SessionInfo {
  sid: string
  username: string
  timeout: number
  expiresAt: number
  acls: Record<string, unknown>
}

export interface Capabilities {
  flavor: FirmwareFlavor
  distroName: string
  version: string
  revision: string
  target: string
  architecture: string
  kernel: string
  model: string
  hostname: string
  packageManager: PackageManagerType
  hasMywrtCore: boolean
  hasLuciRpc: boolean
  hasLuciUcode: boolean
  hasUci: boolean
  hasWirelessHardware: boolean
  hasHttps: boolean
  luciMenuType: 'js' | 'lua' | 'mixed' | 'unknown'
  installedAdapters: string[]
  permissions: {
    systemRead: boolean
    networkRead: boolean
    devicesRead: boolean
    packagesRead: boolean
    mywrtRead: boolean
  }
}

export interface CpuSample {
  /** Total CPU ticks from /proc/stat */
  total: number
  /** Idle + iowait ticks from /proc/stat */
  idle: number
  /** Sample timestamp in ms */
  timestamp: number
}

export interface StorageMount {
  device: string
  mount: string
  totalBytes: number
  usedBytes: number
  availableBytes: number
  usedPercent: number
}

export interface SystemOverview {
  model: string
  hostname: string
  distro: string
  version: string
  kernel: string
  architecture: string
  uptimeSeconds: number | null
  loadAvg: [number, number, number] | null
  /** Real CPU usage percent computed from /proc/stat counter delta; null on first sample or unavailable */
  cpuPercent: number | null
  /** Temperature in Celsius if thermal sensor exists; null when unavailable */
  temperatureC: number | null
  memory: {
    totalBytes: number
    usedBytes: number
    availableBytes: number
    usedPercent: number
  } | null
  storage: StorageMount | null
  mounts: StorageMount[]
  packageManager: PackageManagerType
}

export interface InterfaceCounterSample {
  device: string
  rxBytes: number
  txBytes: number
  timestamp: number
}

export interface TrafficPoint {
  timestamp: number
  rxBytesPerSec: number
  txBytesPerSec: number
}

export interface NetworkInterfaceInfo {
  name: string
  device: string
  proto: string
  up: boolean
  role: 'wan' | 'lan' | 'other'
  ipv4Addresses: string[]
  ipv6Addresses: string[]
  gateway: string | null
  dnsServers: string[]
  uptimeSeconds: number | null
  rxBytes: number | null
  txBytes: number | null
  macAddress: string | null
}

export interface WirelessStatus {
  supported: boolean
  radios: Array<{
    name: string
    up: boolean
    band: string
    channel: number | null
    ssid: string | null
  }>
}

export interface DhcpStatus {
  enabled: boolean | null
  leaseCount: number
  lanAddress: string | null
  lanNetmask: string | null
}

export interface NetworkSummary {
  wanConnected: boolean
  wanInterface: NetworkInterfaceInfo | null
  lanInterface: NetworkInterfaceInfo | null
  interfaces: NetworkInterfaceInfo[]
  wireless: WirelessStatus
  dhcp: DhcpStatus
  dnsServers: string[]
}

export type DeviceConnectionType = 'wired' | 'wifi-5g' | 'wifi-24g' | 'wifi' | 'unknown'

export type DeviceOnlineState = 'online' | 'lease-only' | 'offline'

export interface ClientDevice {
  id: string
  name: string
  ip: string
  mac: string
  state: DeviceOnlineState
  connectionType: DeviceConnectionType
  interfaceName: string | null
  leaseExpiresSeconds: number | null
  /** Sources that reported this client, e.g. ['neigh', 'dhcp', 'wifi'] */
  sources: Array<'neigh' | 'dhcp' | 'hints' | 'wifi'>
  /** Optional demo-only speed in MB/s (null in production until per-host accounting exists) */
  speedMBps: number | null
  blocked: boolean
}

export type PluginAdapterMode = 'native' | 'luci-js' | 'luci-legacy'

export interface DiscoveredApplication {
  id: string
  name: string
  packageName: string
  version: string | null
  description: string
  category: 'proxy' | 'filter' | 'vpn' | 'fwx' | 'network' | 'system' | 'other'
  adapterMode: PluginAdapterMode
  status: FeatureStatus
  running: boolean | null
  initScripts?: string[]
  luciPath?: string
  nativeMenuPaths?: string[]
  iconIndex: number
}

export interface InstalledPackage {
  name: string
  version: string
}

export type UpdateChannel = 'stable' | 'beta' | 'development'

export type UpdateSource = 'auto' | 'official' | 'mirror'

export type UpdateState =
  | 'idle'
  | 'checking'
  | 'downloading'
  | 'verifying'
  | 'preflight'
  | 'backing-up'
  | 'installing'
  | 'validating'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'rolling-back'
  | 'rolled-back'
  | 'recovery-required'

export interface RouterUpdateStatus {
  available: boolean
  currentVersion: string
  apkVersion: string
  gitRevision: string
  pwaVersion: string
  protocolVersion: string
  channel: UpdateChannel
  source: UpdateSource
  autoCheck: boolean
  checkIntervalSec: number
  previousVersion: string
  rollbackAvailable: boolean
  latestTaskId: string
  state: UpdateState
  progress: number
  message: string
  error: string
}

export interface UpdateCheckResult {
  ok: boolean
  channel: UpdateChannel
  currentVersion: string
  latestVersion: string
  latestApkVersion: string
  pwaVersion: string
  updateAvailable: boolean
  comparison: -1 | 0 | 1
  totalSizeBytes: number
  requiresReboot: boolean
  signingKeyId: string
  releaseNotes: string
  manifestUrl: string
  message?: string
  error?: string
}

export interface UpdateProgressInfo {
  taskId: string
  state: UpdateState
  progress: number
  message: string
  error: string
  targetVersion: string
  updatedAt: string
}

export interface UpdateHistoryItem {
  timestamp: string
  action: string
  from: string
  to: string
  result: string
}

export interface PwaUpdateState {
  supported: boolean
  secureContext: boolean
  registered: boolean
  updateReady: boolean
  installing: boolean
  swVersion: string | null
  pendingVersion: string | null
  canInstall: boolean
}
