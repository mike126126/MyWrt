import type { FeatureStatus } from '@/types/models'

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return '不可用'
  if (bytes < 1024) return `${Math.round(bytes)} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let v = bytes / 1024
  let idx = 0
  while (v >= 1024 && idx < units.length - 1) {
    v /= 1024
    idx += 1
  }
  return `${v >= 100 ? v.toFixed(0) : v.toFixed(1)} ${units[idx]}`
}

export function formatSpeedMBps(bytesPerSec: number | null | undefined): { value: string; unit: string } {
  if (bytesPerSec === null || bytesPerSec === undefined || !Number.isFinite(bytesPerSec) || bytesPerSec < 0) {
    return { value: '--', unit: 'MB/s' }
  }
  const mbps = bytesPerSec / (1024 * 1024)
  if (mbps >= 1) {
    return { value: mbps.toFixed(2), unit: 'MB/s' }
  }
  const kbps = bytesPerSec / 1024
  if (kbps >= 1) {
    return { value: kbps.toFixed(1), unit: 'KB/s' }
  }
  return { value: Math.round(bytesPerSec).toString(), unit: 'B/s' }
}

export function formatUptime(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return '不可用'
  }
  const s = Math.floor(seconds)
  const days = Math.floor(s / 86400)
  const hours = Math.floor((s % 86400) / 3600)
  const mins = Math.floor((s % 3600) / 60)
  if (days > 0) return `${days} 天 ${hours} 小时 ${mins} 分钟`
  if (hours > 0) return `${hours} 小时 ${mins} 分钟`
  return `${mins} 分钟`
}

export function statusLabel(status: FeatureStatus): string {
  switch (status) {
    case 'available':
      return '可用'
    case 'unavailable':
      return '设备不支持'
    case 'not-installed':
      return '未安装'
    case 'not-implemented':
      return '暂未接入'
    case 'permission-denied':
      return '权限不足'
    case 'offline':
      return '未连接'
    case 'error':
      return '读取失败'
  }
}
