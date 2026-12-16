import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { api } from '@/api'
import { ApiError, describeError } from '@/api/errors'
import { computeThroughput } from '@/api/parsers'
import type {
  Capabilities,
  ClientDevice,
  DiscoveredApplication,
  InstalledPackage,
  InterfaceCounterSample,
  NetworkSummary,
  SystemOverview,
  TrafficPoint,
} from '@/types/models'

const MAX_TRAFFIC_POINTS = 41

export const useRouterDataStore = defineStore('routerData', () => {
  const capabilities = ref<Capabilities | null>(null)
  const overview = ref<SystemOverview | null>(null)
  const network = ref<NetworkSummary | null>(null)
  const devices = ref<ClientDevice[]>([])
  const applications = ref<DiscoveredApplication[]>([])
  const installedPackages = ref<InstalledPackage[]>([])
  const packageQuerySupported = ref(false)
  const trafficHistory = ref<TrafficPoint[]>([])
  const currentRxBytesPerSec = ref<number | null>(null)
  const currentTxBytesPerSec = ref<number | null>(null)

  const loadingInitial = ref(false)
  const refreshing = ref(false)
  const lastError = ref<string | null>(null)
  const lastUpdatedAt = ref<number | null>(null)

  // Dashboard card visibility preferences (matches prototype/v0.1 panel setting)
  const panelVisibility = ref({
    systemStatus: true,
    onlineDevices: true,
    quickActions: true,
  })

  let lastCounter: InterfaceCounterSample | null = null
  let trafficTimer: ReturnType<typeof setInterval> | null = null
  let statusTimer: ReturnType<typeof setInterval> | null = null
  let activeController: AbortController | null = null
  let inFlightTraffic = false
  let inFlightStatus = false
  let dataGeneration = 0

  const onlineDevices = computed(() => devices.value.filter((d) => d.state === 'online'))
  const leaseOnlyDevices = computed(() => devices.value.filter((d) => d.state === 'lease-only'))

  function recordTrafficSample(net: NetworkSummary): void {
    const wan = net.wanInterface
    if (!wan || wan.rxBytes === null || wan.txBytes === null || !wan.device) {
      lastCounter = null
      currentRxBytesPerSec.value = null
      currentTxBytesPerSec.value = null
      return
    }
    const sample: InterfaceCounterSample = {
      device: wan.device,
      rxBytes: wan.rxBytes,
      txBytes: wan.txBytes,
      timestamp: Date.now(),
    }
    const delta = computeThroughput(lastCounter, sample)
    lastCounter = sample
    if (!delta) {
      currentRxBytesPerSec.value = null
      currentTxBytesPerSec.value = null
      trafficHistory.value = []
    }
    if (delta) {
      currentRxBytesPerSec.value = delta.rxBytesPerSec
      currentTxBytesPerSec.value = delta.txBytesPerSec
      const next = [
        ...trafficHistory.value,
        { timestamp: sample.timestamp, rxBytesPerSec: delta.rxBytesPerSec, txBytesPerSec: delta.txBytesPerSec },
      ]
      trafficHistory.value = next.slice(-MAX_TRAFFIC_POINTS)
    }
  }

  async function loadAll(): Promise<void> {
    activeController?.abort()
    activeController = new AbortController()
    const signal = activeController.signal
    loadingInitial.value = !overview.value
    refreshing.value = true
    lastError.value = null
    try {
      const [caps, ov, net, devs, appInfo] = await Promise.all([
        api.capabilities.detect(signal),
        api.system.getOverview(signal),
        api.network.getSummary(signal),
        api.devices.list(signal),
        api.applications.discover(signal),
      ])
      if (signal.aborted) return
      capabilities.value = caps
      overview.value = ov
      network.value = net
      devices.value = devs
      applications.value = appInfo.apps
      installedPackages.value = appInfo.installedPackages
      packageQuerySupported.value = appInfo.packageQuerySupported
      recordTrafficSample(net)
      lastUpdatedAt.value = Date.now()
    } catch (e) {
      if (signal.aborted || (e instanceof ApiError && e.kind === 'aborted')) return
      lastError.value = describeError(e)
    } finally {
      if (!signal.aborted) {
        loadingInitial.value = false
        refreshing.value = false
      }
    }
  }

  async function pollTraffic(): Promise<void> {
    if (inFlightTraffic) return
    if (typeof document !== 'undefined' && document.hidden) return
    inFlightTraffic = true
    const generation = dataGeneration
    try {
      const net = await api.network.getSummary()
      if (generation !== dataGeneration) return
      network.value = net
      recordTrafficSample(net)
    } catch {
      // Errors handled via ApiClient listeners (offline/auth)
    } finally {
      inFlightTraffic = false
    }
  }

  async function pollStatus(): Promise<void> {
    if (inFlightStatus) return
    if (typeof document !== 'undefined' && document.hidden) return
    inFlightStatus = true
    const generation = dataGeneration
    try {
      const [ov, devs] = await Promise.all([api.system.getOverview(), api.devices.list()])
      if (generation !== dataGeneration) return
      overview.value = ov
      devices.value = devs
      lastUpdatedAt.value = Date.now()
      lastError.value = null
    } catch (e) {
      if (generation === dataGeneration && !(e instanceof ApiError && e.kind === 'aborted')) {
        lastError.value = describeError(e)
      }
    } finally {
      inFlightStatus = false
    }
  }

  function startPolling(): void {
    stopPolling()
    // 1s real-time throughput sampling; 4s general system/device status refresh.
    trafficTimer = setInterval(() => {
      void pollTraffic()
    }, 1000)
    statusTimer = setInterval(() => {
      void pollStatus()
    }, 4000)
  }

  function stopPolling(): void {
    dataGeneration++
    if (trafficTimer) {
      clearInterval(trafficTimer)
      trafficTimer = null
    }
    if (statusTimer) {
      clearInterval(statusTimer)
      statusTimer = null
    }
    activeController?.abort()
    activeController = null
    loadingInitial.value = false
    refreshing.value = false
  }

  function reset(): void {
    stopPolling()
    api.system.resetCpuSample()
    capabilities.value = null
    overview.value = null
    network.value = null
    devices.value = []
    applications.value = []
    installedPackages.value = []
    packageQuerySupported.value = false
    trafficHistory.value = []
    currentRxBytesPerSec.value = null
    currentTxBytesPerSec.value = null
    lastCounter = null
    lastError.value = null
    lastUpdatedAt.value = null
  }

  return {
    capabilities,
    overview,
    network,
    devices,
    onlineDevices,
    leaseOnlyDevices,
    applications,
    installedPackages,
    packageQuerySupported,
    trafficHistory,
    currentRxBytesPerSec,
    currentTxBytesPerSec,
    loadingInitial,
    refreshing,
    lastError,
    lastUpdatedAt,
    panelVisibility,
    loadAll,
    pollTraffic,
    pollStatus,
    startPolling,
    stopPolling,
    reset,
  }
})
