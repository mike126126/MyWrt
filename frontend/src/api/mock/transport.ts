import { ApiError } from '../errors'
import { ANONYMOUS_SID, type CallOptions, type Transport } from '../transport'

/**
 * Isolated development & visual-regression mock transport.
 *
 * NEVER bundled in production builds (`npm run build`): imported only behind
 * `import.meta.env.MODE === 'mock'` in `src/api/index.ts`.
 */
const MOCK_SID = 'mock-session-00000000000000000000'
let cpuTick = 0
let rxCounter = 4_200_000_000
let txCounter = 1_100_000_000

const MOCK_DEVICES = [
  { name: 'MacBook Pro', ip: '192.168.88.101', mac: 'AA:BB:CC:DD:EE:01', iface: 'phy0-ap0', band: '5g', state: 'REACHABLE' },
  { name: 'iPhone 16 Pro', ip: '192.168.88.102', mac: 'AA:BB:CC:DD:EE:02', iface: 'phy0-ap0', band: '5g', state: 'REACHABLE' },
  { name: '客厅电视', ip: '192.168.88.103', mac: 'AA:BB:CC:DD:EE:03', iface: 'br-lan', band: '', state: 'REACHABLE' },
  { name: 'Synology NAS', ip: '192.168.88.104', mac: 'AA:BB:CC:DD:EE:04', iface: 'br-lan', band: '', state: 'REACHABLE' },
  { name: 'iPad Air', ip: '192.168.88.105', mac: 'AA:BB:CC:DD:EE:05', iface: 'phy0-ap0', band: '5g', state: 'REACHABLE' },
  { name: 'HomePod mini', ip: '192.168.88.106', mac: 'AA:BB:CC:DD:EE:06', iface: 'phy1-ap0', band: '24g', state: 'REACHABLE' },
  { name: '扫地机器人', ip: '192.168.88.107', mac: 'AA:BB:CC:DD:EE:07', iface: 'phy1-ap0', band: '24g', state: 'REACHABLE' },
  { name: '小米空调', ip: '192.168.88.108', mac: 'AA:BB:CC:DD:EE:08', iface: 'phy1-ap0', band: '24g', state: 'REACHABLE' },
  { name: 'Apple Watch', ip: '192.168.88.109', mac: 'AA:BB:CC:DD:EE:09', iface: 'phy1-ap0', band: '24g', state: 'REACHABLE' },
  { name: '书房电脑', ip: '192.168.88.110', mac: 'AA:BB:CC:DD:EE:10', iface: 'br-lan', band: '', state: 'REACHABLE' },
  { name: '智能门锁', ip: '192.168.88.111', mac: 'AA:BB:CC:DD:EE:11', iface: 'phy1-ap0', band: '24g', state: 'STALE' },
  { name: '客厅音箱', ip: '192.168.88.112', mac: 'AA:BB:CC:DD:EE:12', iface: 'phy1-ap0', band: '24g', state: 'REACHABLE' },
]

export function createMockTransport(): Transport {
  return {
    kind: 'mock',
    async call<T>(
      sid: string,
      object: string,
      method: string,
      args: Record<string, unknown> = {},
      _opts: CallOptions = {},
    ): Promise<T> {
      const target = `${object}.${method}`

      if (object === 'session' && method === 'login') {
        const user = String(args.username ?? '')
        const pass = String(args.password ?? '')
        if (!user || pass === 'wrong') {
          throw new ApiError('auth', '用户名或密码错误', { code: 6, target })
        }
        return {
          ubus_rpc_session: MOCK_SID,
          timeout: 1800,
          expires: 1800,
          acls: { ubus: { '*': ['*'] } },
          data: { username: user },
        } as T
      }

      if (object === 'session' && method === 'destroy') {
        return {} as T
      }

      if (object === 'session' && method === 'access') {
        if (sid === ANONYMOUS_SID) {
          return (args.object && args.function ? { access: false } : {}) as T
        }
        if (sid !== MOCK_SID) {
          throw new ApiError('not-found', '会话不存在', { code: 4, target })
        }
        if (args.object && args.function) {
          return { access: true } as T
        }
        return { ubus: { '*': ['*'] } } as T
      }

      if (sid !== MOCK_SID) {
        throw new ApiError('auth', '会话已过期', { code: -32001, target })
      }

      if (object === 'system' && method === 'board') {
        return {
          kernel: '6.12.60',
          hostname: 'Radxa E20C',
          model: 'Radxa E20C',
          board_name: 'radxa,e20c',
          release: {
            distribution: 'OpenWrt',
            version: '25.12.6',
            revision: 'r33311-981c978eff',
            target: 'rockchip/armv8',
          },
        } as T
      }

      if (object === 'system' && method === 'info') {
        return {
          uptime: 12 * 86400 + 6 * 3600 + 32 * 60,
          load: [Math.round(0.24 * 65536), Math.round(0.18 * 65536), Math.round(0.12 * 65536)],
          memory: {
            total: 1024 * 1024 * 1024,
            free: 410 * 1024 * 1024,
            buffered: 40 * 1024 * 1024,
            cached: 103 * 1024 * 1024,
            available: 553 * 1024 * 1024,
          },
        } as T
      }

      if (object === 'mywrt' && method === 'capabilities') {
        return {
          distro: 'OpenWrt',
          version: '25.12.6',
          arch: 'aarch64_generic',
          package_manager: 'apk',
          luci_menu_type: 'js',
        } as T
      }

      if (object === 'mywrt' && method === 'status') {
        cpuTick += 1
        return {
          cpu: { total: 10000 + cpuTick * 1000, idle: 7700 + cpuTick * 770 },
          temperature_c: 48,
          arch: 'aarch64_generic',
          package_manager: 'apk',
          mounts: [
            { device: '/dev/mmcblk0p2', mount: '/', size: 2 * 1024 * 1024 * 1024, avail: 1216 * 1024 * 1024 },
            { device: 'tmpfs', mount: '/tmp', size: 512 * 1024 * 1024, avail: 448 * 1024 * 1024 },
          ],
        } as T
      }

      if (object === 'network.interface' && method === 'dump') {
        return {
          interface: [
            {
              interface: 'wan',
              up: true,
              proto: 'dhcp',
              l3_device: 'eth1',
              uptime: 12 * 86400 + 6 * 3600 + 30 * 60,
              'ipv4-address': [{ address: '198.51.100.12', mask: 24 }],
              route: [{ target: '0.0.0.0', mask: 0, nexthop: '198.51.100.1' }],
              'dns-server': ['223.5.5.5', '119.29.29.29'],
            },
            {
              interface: 'lan',
              up: true,
              proto: 'static',
              l3_device: 'br-lan',
              uptime: 12 * 86400 + 6 * 3600 + 32 * 60,
              'ipv4-address': [{ address: '192.168.88.1', mask: 24 }],
              route: [],
              'dns-server': [],
            },
          ],
        } as T
      }

      if (object === 'network.device' && method === 'status') {
        rxCounter += 42_620_000
        txCounter += 8_560_000
        return {
          eth1: { up: true, macaddr: '02:11:22:33:44:01', statistics: { rx_bytes: rxCounter, tx_bytes: txCounter } },
          'br-lan': { up: true, macaddr: '02:11:22:33:44:02', statistics: { rx_bytes: txCounter, tx_bytes: rxCounter } },
        } as T
      }

      if (object === 'luci-rpc' && method === 'getWirelessDevices') {
        return {} as T
      }

      if (object === 'luci-rpc' && method === 'getDHCPLeases') {
        return {
          dhcp_leases: MOCK_DEVICES.map((d) => ({
            ipaddr: d.ip,
            macaddr: d.mac,
            hostname: d.name,
            expires: 36000,
          })),
        } as T
      }

      if (object === 'luci-rpc' && method === 'getHostHints') {
        return Object.fromEntries(
          MOCK_DEVICES.map((d) => [d.mac, { name: d.name, ipaddrs: [d.ip] }]),
        ) as T
      }

      if (object === 'mywrt' && method === 'clients') {
        return {
          neighbors: MOCK_DEVICES.map((d) => ({
            ip: d.ip,
            mac: d.mac,
            device: d.iface,
            state: d.state,
          })),
          wifi_stations: MOCK_DEVICES.filter((d) => d.band).map((d) => ({
            mac: d.mac,
            band: d.band,
            interface: d.iface,
          })),
        } as T
      }

      if (object === 'mywrt' && method === 'packages') {
        return {
          package_manager: 'apk',
          packages: [
            { name: 'nikki', version: '1.22.0-r1' },
            { name: 'luci-app-nikki', version: '1.22.0-r1' },
            { name: 'open-app-filter', version: '6.1.2-r1' },
            { name: 'tailscale', version: '1.78.1-r1' },
            { name: 'luci-theme-mywrt', version: '0.1.0-alpha.1' },
            { name: 'mywrt-core', version: '0.1.0-alpha.1' },
          ],
        } as T
      }

      if (object === 'luci' && method === 'getInitList') {
        return {
          nikki: { enabled: true, running: true },
          appfilter: { enabled: true, running: true },
          tailscale: { enabled: true, running: false },
          dnsmasq: { enabled: true, running: true },
          uhttpd: { enabled: true, running: true },
        } as T
      }

      if (object === 'luci' && method === 'getMountPoints') {
        return {
          result: [
            { device: '/dev/mmcblk0p2', mount: '/', size: 2 * 1024 * 1024 * 1024, avail: 1216 * 1024 * 1024 },
          ],
        } as T
      }

      if (object === 'mywrt.update' && method === 'status') {
        return {
          current_version: '0.1.0-alpha.1-test.2',
          apk_version: '0.1.0_alpha1-r2',
          git_commit: 'mock-dev',
          pwa_version: '0.1.0-alpha.1-test.2',
          protocol_version: '1',
          channel: 'development',
          source: 'auto',
          auto_check: 1,
          check_interval_sec: 21600,
          previous_version: '',
          rollback_available: false,
          latest_task_id: '',
          state: 'idle',
          progress: 0,
          message: '',
          error: '',
        } as T
      }

      if (object === 'mywrt.update' && method === 'history') {
        return { ok: true, items: [] } as T
      }

      if (object === 'mywrt.update' && method === 'check') {
        return {
          ok: true,
          channel: String(args.channel || 'development'),
          current_version: '0.1.0-alpha.1-test.2',
          latest_version: '0.1.0-alpha.1-test.2',
          latest_apk_version: '0.1.0_alpha1-r2',
          pwa_version: '0.1.0-alpha.1-test.2',
          update_available: false,
          comparison: 0,
          total_size_bytes: 102400,
          requires_reboot: false,
          signing_key_id: 'mywrt-dev-v1',
          release_notes: '开发模拟模式不伪造远端更新。',
          manifest_url: '',
        } as T
      }

      if (object === 'mywrt.update' && method === 'preferences') {
        return { ok: true } as T
      }

      throw new ApiError('not-found', `Mock 未实现 ${target}`, { code: 3, target })
    },
  }
}
