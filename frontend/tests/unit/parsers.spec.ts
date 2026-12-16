import { describe, expect, it } from 'vitest'
import {
  computeCpuPercent,
  computeThroughput,
  detectFirmwareFlavor,
  detectPackageManager,
  discoverApplications,
  mergeClientDevices,
  parseMemoryInfo,
  parseMounts,
  parseNetworkInterfaces,
  parseWirelessStatus,
} from '@/api/parsers'

describe('CPU and throughput delta calculators', () => {
  it('computes CPU percent from jiffy deltas and returns null on first sample or reset', () => {
    expect(computeCpuPercent(null, { total: 1000, idle: 700, timestamp: 1000 })).toBeNull()
    expect(
      computeCpuPercent(
        { total: 1000, idle: 700, timestamp: 1000 },
        { total: 2000, idle: 1470, timestamp: 2000 },
      ),
    ).toBe(23)
    // Counter reset / non-monotonic
    expect(
      computeCpuPercent(
        { total: 2000, idle: 1500, timestamp: 1000 },
        { total: 500, idle: 400, timestamp: 2000 },
      ),
    ).toBeNull()
    // Zero delta
    expect(
      computeCpuPercent(
        { total: 2000, idle: 1500, timestamp: 1000 },
        { total: 2000, idle: 1500, timestamp: 2000 },
      ),
    ).toBeNull()
  })

  it('computes WAN throughput and handles first sample, interface switch, and counter reset', () => {
    expect(
      computeThroughput(null, { device: 'eth1', rxBytes: 1000, txBytes: 500, timestamp: 1000 }),
    ).toBeNull()
    // Normal 2-second interval
    expect(
      computeThroughput(
        { device: 'eth1', rxBytes: 1_000_000, txBytes: 200_000, timestamp: 1000 },
        { device: 'eth1', rxBytes: 3_000_000, txBytes: 700_000, timestamp: 3000 },
      ),
    ).toEqual({ rxBytesPerSec: 1_000_000, txBytesPerSec: 250_000 })
    // Interface switch
    expect(
      computeThroughput(
        { device: 'eth1', rxBytes: 1_000_000, txBytes: 200_000, timestamp: 1000 },
        { device: 'pppoe-wan', rxBytes: 3_000_000, txBytes: 700_000, timestamp: 3000 },
      ),
    ).toBeNull()
    // Counter reset (interface restart)
    expect(
      computeThroughput(
        { device: 'eth1', rxBytes: 5_000_000, txBytes: 1_000_000, timestamp: 1000 },
        { device: 'eth1', rxBytes: 10_000, txBytes: 2_000, timestamp: 2000 },
      ),
    ).toBeNull()
  })
})

describe('Device deduplication and online state accuracy', () => {
  it('merges duplicate sources by MAC and never marks DHCP-lease-only clients as online', () => {
    const merged = mergeClientDevices({
      neighbors: [
        { ip: '192.168.88.101', mac: 'aa:bb:cc:dd:ee:01', device: 'br-lan', state: 'REACHABLE' },
        { ip: '192.168.88.102', mac: 'AA:BB:CC:DD:EE:02', device: 'br-lan', state: 'STALE' },
      ],
      leases: [
        { ipaddr: '192.168.88.101', macaddr: 'AA:BB:CC:DD:EE:01', hostname: 'MacBook', expires: 3600 },
        { ipaddr: '192.168.88.103', macaddr: 'AA:BB:CC:DD:EE:03', hostname: 'OldPhone', expires: 1200 },
      ],
      hostHints: {
        'aa:bb:cc:dd:ee:02': { name: 'StaleBox', ipaddrs: ['192.168.88.102'] },
      },
      wifiStations: [{ mac: 'aa:bb:cc:dd:ee:01', band: '5g', interface: 'phy0-ap0' }],
    })

    expect(merged).toHaveLength(3)
    const macbook = merged.find((d) => d.mac === 'AA:BB:CC:DD:EE:01')
    expect(macbook?.state).toBe('online')
    expect(macbook?.connectionType).toBe('wifi-5g')
    expect(macbook?.sources).toContain('neigh')
    expect(macbook?.sources).toContain('wifi')
    expect(macbook?.sources).toContain('dhcp')

    const oldPhone = merged.find((d) => d.mac === 'AA:BB:CC:DD:EE:03')
    expect(oldPhone?.state).toBe('lease-only')
  })
})

describe('Firmware, storage, network, wireless, and plugin parsers', () => {
  it('detects firmware flavors and package managers', () => {
    expect(detectFirmwareFlavor('OpenWrt')).toBe('openwrt')
    expect(detectFirmwareFlavor('ImmortalWrt')).toBe('immortalwrt')
    expect(detectFirmwareFlavor('FanchmWrt')).toBe('fanchmwrt')
    expect(detectFirmwareFlavor('OpenWrt', [{ name: 'fwx-appfilter', version: '1.0' }])).toBe('fanchmwrt')
    expect(detectPackageManager(undefined, '25.12.6')).toBe('apk')
    expect(detectPackageManager(undefined, '24.10.0')).toBe('opkg')
  })

  it('parses memory, mounts, interfaces, and empty wireless hardware cleanly', () => {
    expect(parseMemoryInfo({ total: 1000, available: 400 })?.usedPercent).toBe(60)
    expect(parseMemoryInfo(undefined)).toBeNull()
    expect(parseMounts([{ device: '/dev/root', mount: '/', size: 1000, avail: 250 }])[0]?.usedPercent).toBe(75)
    expect(parseWirelessStatus({})).toEqual({ supported: false, radios: [] })

    const ifaces = parseNetworkInterfaces(
      {
        interface: [
          {
            interface: 'wan',
            up: true,
            proto: 'dhcp',
            l3_device: 'eth1',
            'ipv4-address': [{ address: '198.51.100.2', mask: 24 }],
            route: [{ target: '0.0.0.0', mask: 0, nexthop: '198.51.100.1' }],
            'dns-server': ['223.5.5.5'],
          },
        ],
      },
      { eth1: { macaddr: '02:00:00:00:00:01', statistics: { rx_bytes: 123, tx_bytes: 456 } } },
    )
    expect(ifaces[0]?.role).toBe('wan')
    expect(ifaces[0]?.rxBytes).toBe(123)
  })

  it('discovers installed third-party plugins and marks missing ones as not-installed', () => {
    const apps = discoverApplications(
      [
        { name: 'nikki', version: '1.22.0-r1' },
        { name: 'tailscale', version: '1.78.1-r1' },
      ],
      { nikki: { enabled: true, running: true } },
    )
    const nikki = apps.find((a) => a.id === 'nikki')
    const oaf = apps.find((a) => a.id === 'openappfilter')
    expect(nikki?.status).toBe('available')
    expect(nikki?.running).toBe(true)
    expect(oaf?.status).toBe('not-installed')
  })
})
