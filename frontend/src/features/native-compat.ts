import type { DiscoveredApplication } from '@/types/models'

// Candidate routes from OpenWrt 25.12 native LuCI menus. A route is not proof
// that a particular firmware ships the module or grants access. Native LuCI
// enforces its own login, ACL and confirmations. No action is executed here.
const ROUTES: Readonly<Record<string, string>> = {
  "sessions": "status/realtime/connections",
  "peruser": "status/realtime/connections",
  "bind": "network/dhcp",
  "black": "network/firewall/rules",
  "mac": "network/firewall/rules",
  "wan": "network/network",
  "lan": "network/network",
  "dhcp": "network/dhcp",
  "ipv6": "network/network",
  "route": "network/routes",
  "radio": "network/wireless",
  "wifi": "network/wireless",
  "guest": "network/wireless",
  "roam": "network/wireless",
  "firewall": "network/firewall/zones",
  "ports": "network/firewall/forwards",
  "acl": "network/firewall/rules",
  "check": "network/diagnostics",
  "ping": "network/diagnostics",
  "trace": "network/diagnostics",
  "lookup": "network/diagnostics",
  "market": "system/package-manager",
  "feeds": "system/package-manager",
  "installed": "system/package-manager",
  "hostname": "system/system",
  "time": "system/system",
  "admin": "system/admin",
  "services": "system/startup",
  "tasks": "system/crontab",
  "disk": "system/mounts",
  "logs": "status/logs/syslog",
  "backup": "system/flash",
  "firmware": "system/flash",
  "restart": "system/reboot",
  "reset": "system/flash"
}

export function nativeFeaturePath(featureId: string): string | undefined {
  const route = Object.hasOwn(ROUTES, featureId) ? ROUTES[featureId] : undefined
  return route ? '/cgi-bin/luci/admin/' + route : undefined
}

export function safeNativePluginPath(value: string | undefined): string | undefined {
  return value && /^\/cgi-bin\/luci\/admin\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(value)
    ? value
    : undefined
}

// Only an installed plugin with a detected native menu route can be opened.
const PLUGIN_FEATURES: Readonly<Record<string, readonly string[]>> = {
  visits: ['fwx-appfilter','openappfilter'],
  history: ['fwx-appfilter','openappfilter'],
  record: ['fwx-appfilter','openappfilter'],
  recordwhite: ['fwx-appfilter','openappfilter'],
  macwhite: ['fwx-appfilter','openappfilter'],
  macsettings: ['fwx-appfilter','openappfilter'],
  appfilter: ['openappfilter', 'fwx-appfilter'],
  appwhite: ['openappfilter', 'fwx-appfilter'],
  appadv: ['openappfilter', 'fwx-appfilter'],
  category: ['openappfilter', 'fwx-appfilter'],
  feature: ['openappfilter', 'fwx-appfilter'],
  custom: ['openappfilter', 'fwx-appfilter'],
  classes: ['openappfilter', 'fwx-appfilter'],
  exam: ['fwx-exam'], quiz: ['fwx-exam'], scores: ['fwx-exam'],
  wrong: ['fwx-exam'], examadv: ['fwx-exam'],
}

export function examNativePaths(apps:DiscoveredApplication[]){
  const app=apps.find(a=>a.id==='fwx-exam'&&a.status==='available')
  const root='/cgi-bin/luci/admin/fwx/exam'
  return [...new Set((app?.nativeMenuPaths??[]).filter(p=>safeNativePluginPath(p)&&(p===root||p.startsWith(root+'/'))))].sort()
}
export function pluginFeaturePath(featureId: string, apps: DiscoveredApplication[]): string | undefined {
  const candidates = Object.hasOwn(PLUGIN_FEATURES, featureId) ? PLUGIN_FEATURES[featureId] : []
  for (const id of candidates ?? []) {
    const app = apps.find((a) => a.id === id && a.status === 'available')
    const path = safeNativePluginPath(app?.luciPath)
    if (path) return path
  }
  return undefined
}
