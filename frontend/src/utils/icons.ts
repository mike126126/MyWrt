/**
 * Exact SVG icon paths copied from prototype/v0.1/index.html.
 * Do not redesign or alter icon strokes/paths.
 */
export const BRAND_LOGO_PATH =
  'M4 34V15L20 31L36 15V34M10 9Q20 1 30 9M15 15Q20 11 25 15M20 20h0'

export const ICON_PATHS: readonly string[] = [
  // 0: 概览
  'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  // 1: 设备
  'M13 16H2V4h16v4M6 20h6M9 16v4M16 10h6v11h-6z',
  // 2: 网络
  'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2q-9 10 0 20 9-10 0-20',
  // 3: 应用
  'M4 4h6v6H4z M15 4h5v6h-5z M4 15h6v5H4z M15 15h5v5h-5z',
  // 4: 系统
  'M10 2h4l.7 2.5 2 .9 2.4-1.1 2.2 3.6-1.9 2v4l1.9 2-2.2 3.6-2.4-1.1-2 .9L14 22h-4l-.7-2.7-2-.9-2.4 1.1-2.2-3.6 1.9-2v-4l-1.9-2 2.2-3.6 2.4 1.1 2-.9z M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  // 5: 消息铃铛
  'M5 10a7 7 0 0 1 14 0v5l2 3H3l2-3zM10 21h4',
  // 6: 右箭头
  'M9 5l7 7-7 7',
  // 7: 笔记本/文件
  'M3 16h18L18 5H6zM2 19h20',
  // 8: 手机
  'M7 2h10v20H7zM11 19h2',
  // 9: 显示器/电视
  'M3 4h18v13H3zM8 21h8M12 17v4',
  // 10: 盒子/IoT
  'M4 5h16v14H4zM7 9h10M7 14h4',
  // 11: Wi-Fi
  'M2 8q10-9 20 0M5 12q7-6 14 0M9 16q3-3 6 0M12 20h0',
  // 12: 用户/访客
  'M4 21v-3a8 8 0 0 1 16 0v3M16 6a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  // 13: 仪表盘/测速
  'M3 18a10 10 0 1 1 18 0M12 14l5-6M3 19h18',
  // 14: 电源/重启
  'M12 2v10M6 5a9 9 0 1 0 12 0',
  // 15: 关闭 X
  'M6 6l12 12M6 18L18 6',
  // 16: 刷新
  'M20 9a8 8 0 1 0 0 7M20 3v6h-6',
  // 17: 下载箭头
  'M12 3v17m-6-6 6 6 6-6',
  // 18: 上传箭头
  'M12 21V4m-6 6 6-6 6 6',
] as const

export const NAV_ITEMS = [
  { index: 0, key: 'overview', name: '概览', title: '网络概览', path: '/overview', icon: 0 },
  { index: 1, key: 'devices', name: '设备', title: '设备管理', path: '/devices', icon: 1 },
  { index: 2, key: 'network', name: '网络', title: '网络设置', path: '/network', icon: 2 },
  { index: 3, key: 'applications', name: '应用', title: '应用管理', path: '/applications', icon: 3 },
  { index: 4, key: 'system', name: '系统', title: '系统管理', path: '/system', icon: 4 },
] as const
