import type { FeatureStatus } from '@/types/models'

export type FeatureMode =
  | 'all'
  | 'info'
  | 'disk'
  | 'update'
  | 'wan'
  | 'lan'
  | 'dhcp'
  | 'wireless'
  | 'installed'
  | 'panel'
  | 'planned-readonly'
  | 'planned-write'

export interface FeatureEntry {
  id: string
  tab: 0 | 1 | 2 | 3 | 4
  groupTitle: string
  icon: number
  tone: string
  name: string
  shortName: string
  hint: string
  mode: FeatureMode
  /** Default alpha.1 status before runtime capability refinement. */
  defaultStatus: FeatureStatus
  plannedVersion?: string
}

export interface FeatureGroup {
  tab: 0 | 1 | 2 | 3 | 4
  title: string
  icon: number
  tone: string
  items: FeatureEntry[]
}

const TONES = ['#2165f5', '#087f81', '#7353d5', '#b76516', '#4b638b'] as const

const SHORT_NAMES: Record<string, string> = {
  appfilter: '应用过滤',
  black: '黑名单',
  bind: '固定 IP',
  exam: '答题上网',
  market: '应用中心',
  check: '网络检测',
  harbor: '文件管理',
  update: '在线升级',
  ports: '端口转发',
  installed: '已安装',
  feature: '特征库',
  feeds: '软件源',
  backup: '备份恢复',
  logs: '系统日志',
  traffic: '流量统计',
  peruser: '用户会话',
  history: '上下线',
  mac: '时段管控',
  speed: '网络测速',
  wan: '外网设置',
  wifi: '无线设置',
}

type RawItem = [
  id: string,
  name: string,
  hint: string,
  mode: FeatureMode,
  defaultStatus: FeatureStatus,
  plannedVersion?: string,
]

function buildGroup(
  tab: 0 | 1 | 2 | 3 | 4,
  title: string,
  icon: number,
  toneIdx: 0 | 1 | 2 | 3 | 4,
  items: RawItem[],
): FeatureGroup {
  const tone = TONES[toneIdx]
  return {
    tab,
    title,
    icon,
    tone,
    items: items.map(([id, name, hint, mode, defaultStatus, plannedVersion]) => ({
      id,
      tab,
      groupTitle: title,
      icon,
      tone,
      name,
      shortName: SHORT_NAMES[id] ?? name,
      hint,
      mode,
      defaultStatus,
      plannedVersion,
    })),
  }
}

/**
 * Complete feature catalog migrated verbatim from prototype/v0.1/center.js.
 * Every group and entry is preserved; unimplemented items are honestly marked
 * `not-implemented` with their target roadmap milestone.
 */
export const FEATURE_GROUPS: readonly FeatureGroup[] = [
  buildGroup(0, '流量与会话', 13, 0, [
    ['traffic', '流量统计', '今日流量、历史趋势与上下行分布', 'planned-readonly', 'not-implemented', 'v0.1.0-alpha.2'],
    ['ranking', '终端排行', '按设备查看流量占用', 'planned-readonly', 'not-implemented', 'v0.1.0-alpha.2'],
    ['category', '应用分类统计', '视频、游戏、办公等流量占比', 'planned-readonly', 'not-implemented', 'v0.1.0-alpha.5'],
    ['sessions', '全局会话数', '连接总数与协议分布', 'planned-readonly', 'not-implemented', 'v0.1.0-alpha.2'],
    ['peruser', '用户会话', '活跃连接、历史会话与终端详情', 'planned-readonly', 'not-implemented', 'v0.1.0-alpha.2'],
    ['panel', '仪表盘设置', '调整概览卡片的显示与隐藏', 'panel', 'available'],
  ]),
  buildGroup(1, '家长控制', 12, 2, [
    ['black', '上网黑名单', '暂停或恢复指定设备上网', 'planned-write', 'not-implemented', 'v0.1.0-alpha.3'],
    ['mac', 'MAC 过滤规则', '按终端和时段控制上网', 'planned-write', 'not-implemented', 'v0.1.0-alpha.3'],
    ['macwhite', 'MAC 过滤白名单', '不受 MAC 过滤限制的设备', 'planned-write', 'not-implemented', 'v0.1.0-alpha.3'],
    ['macsettings', 'MAC 过滤设置', '总开关与默认策略', 'planned-write', 'not-implemented', 'v0.1.0-alpha.3'],
    ['appfilter', '应用过滤规则', '按设备、应用和时间段限制使用', 'planned-write', 'not-implemented', 'v0.1.0-alpha.3'],
    ['appwhite', '应用过滤白名单', '排除指定终端', 'planned-write', 'not-implemented', 'v0.1.0-alpha.3'],
    ['appadv', '应用过滤设置', '过滤开关与规则模式', 'planned-write', 'not-implemented', 'v0.1.0-alpha.3'],
  ]),
  buildGroup(1, '终端与记录', 8, 1, [
    ['bind', '静态 IP 分配', '固定设备的局域网地址', 'planned-write', 'not-implemented', 'v0.1.0-alpha.3'],
    ['history', '上下线记录', '按终端查看接入与离线时间', 'planned-readonly', 'not-implemented', 'v0.1.0-alpha.3'],
    ['visits', '应用记录', '实时活动与历史访问', 'planned-readonly', 'not-implemented', 'v0.1.0-alpha.3'],
    ['record', '上网记录设置', '记录范围和保存周期', 'planned-write', 'not-implemented', 'v0.1.0-alpha.3'],
    ['recordwhite', '记录白名单', '排除无需记录的设备', 'planned-write', 'not-implemented', 'v0.1.0-alpha.3'],
  ]),
  buildGroup(1, '答题上网', 10, 3, [
    ['exam', '答题规则', '选择终端、题库和奖励上网时长', 'planned-write', 'not-implemented', 'v0.1.0-alpha.5'],
    ['quiz', '题库管理', '查看、新增与编辑题目', 'planned-write', 'not-implemented', 'v0.1.0-alpha.5'],
    ['scores', '答题记录', '答题结果与放行时间', 'planned-readonly', 'not-implemented', 'v0.1.0-alpha.5'],
    ['wrong', '错题集', '回顾错误答案和正确答案', 'planned-readonly', 'not-implemented', 'v0.1.0-alpha.5'],
    ['examadv', '答题高级设置', '答题开关、重试间隔和记录存储', 'planned-write', 'not-implemented', 'v0.1.0-alpha.5'],
  ]),
  buildGroup(2, '网络接口', 2, 0, [
    ['wan', '互联网 · WAN', '上网协议与 DNS（当前只读）', 'wan', 'available'],
    ['lan', '局域网 · LAN', '路由器地址与子网掩码（当前只读）', 'lan', 'available'],
    ['mode', '工作模式', '路由模式与旁路模式', 'planned-write', 'not-implemented', 'v0.1.0-alpha.4'],
    ['dhcp', 'DHCP 服务', '地址池、租期与网关（当前只读）', 'dhcp', 'available'],
    ['ipv6', 'IPv6', '地址获取与前缀分配', 'planned-write', 'not-implemented', 'v0.1.0-alpha.4'],
    ['route', '静态路由', '目标网段、网关和接口', 'planned-write', 'not-implemented', 'v0.1.0-alpha.4'],
  ]),
  buildGroup(2, '无线网络', 11, 1, [
    ['radio', '无线射频', '频段、信道与带宽（按硬件能力检测）', 'wireless', 'available'],
    ['wifi', '无线接口', '无线名称与接口状态（当前只读）', 'wireless', 'available'],
    ['guest', '访客网络', '访客接入与隔离', 'planned-write', 'not-implemented', 'v0.1.0-alpha.4'],
    ['roam', '接入控制', '按设备管理无线接入权限', 'planned-write', 'not-implemented', 'v0.1.0-alpha.4'],
  ]),
  buildGroup(2, '防火墙与转发', 4, 2, [
    ['firewall', '防火墙设置', '入站、出站与转发策略', 'planned-write', 'not-implemented', 'v0.1.0-alpha.4'],
    ['ports', '端口转发', '外部端口与内网服务映射', 'planned-write', 'not-implemented', 'v0.1.0-alpha.4'],
    ['acl', '通信规则', '按区域、协议与端口控制流量', 'planned-write', 'not-implemented', 'v0.1.0-alpha.4'],
    ['fastnat', 'FastNAT 加速', '转发加速状态与配置', 'planned-write', 'not-implemented', 'v0.1.0-alpha.4'],
  ]),
  buildGroup(2, '网络工具', 13, 3, [
    ['check', '网络检测', '检查网关、外网与 DNS 解析', 'planned-readonly', 'not-implemented', 'v0.1.0-alpha.4'],
    ['ping', 'Ping', '检查目标可达性和延迟', 'planned-readonly', 'not-implemented', 'v0.1.0-alpha.4'],
    ['trace', 'Traceroute', '查看经过的路由节点', 'planned-readonly', 'not-implemented', 'v0.1.0-alpha.4'],
    ['lookup', 'DNS 查询', '查看域名解析结果', 'planned-readonly', 'not-implemented', 'v0.1.0-alpha.4'],
    ['speed', '网络测速', '测试上下行速度与延迟', 'planned-readonly', 'not-implemented', 'v0.1.0-alpha.4'],
  ]),
  buildGroup(3, '应用中心', 3, 0, [
    ['installed', '已安装应用', '查询已安装软件包与服务状态（只读）', 'installed', 'available'],
    ['market', '发现应用', '浏览可安装的软件包', 'planned-write', 'not-implemented', 'v0.1.0-alpha.5'],
    ['feeds', '软件源管理', '查看软件源与更新索引', 'planned-write', 'not-implemented', 'v0.1.0-alpha.5'],
  ]),
  buildGroup(3, '应用识别与特征库', 10, 2, [
    ['feature', '在线特征库', '检查与更新应用识别规则', 'planned-write', 'not-implemented', 'v0.1.0-alpha.5'],
    ['custom', '自定义特征', '维护本地应用和分类', 'planned-write', 'not-implemented', 'v0.1.0-alpha.5'],
    ['classes', '应用分类', '按类别浏览识别范围', 'planned-readonly', 'not-implemented', 'v0.1.0-alpha.5'],
  ]),
  buildGroup(4, '路由器管理', 4, 0, [
    ['info', '设备信息', '固件、资源与运行时间', 'info', 'available'],
    ['hostname', '系统配置', '主机名与时区', 'planned-write', 'not-implemented', 'v0.1.0-alpha.6'],
    ['time', '时间同步', 'NTP 服务与时间服务器', 'planned-write', 'not-implemented', 'v0.1.0-alpha.6'],
    ['admin', '管理访问', 'HTTPS、SSH 和会话超时', 'planned-write', 'not-implemented', 'v0.1.0-alpha.6'],
    ['services', '启动项', '查看服务状态与开机自启', 'planned-readonly', 'not-implemented', 'v0.1.0-alpha.6'],
    ['tasks', '计划任务', '按指定时间执行维护任务', 'planned-write', 'not-implemented', 'v0.1.0-alpha.6'],
  ]),
  buildGroup(4, '文件与维护', 7, 1, [
    ['harbor', '文件管理', 'Harbor File · 浏览目录与预览文件', 'planned-readonly', 'not-implemented', 'v0.1.0-alpha.6'],
    ['disk', '存储与挂载', '查看分区使用情况', 'disk', 'available'],
    ['logs', '系统日志', '系统、内核与服务事件', 'planned-readonly', 'not-implemented', 'v0.1.0-alpha.6'],
    ['backup', '备份与恢复', '备份与恢复路由器配置', 'planned-write', 'not-implemented', 'v0.1.0-alpha.6'],
    ['firmware', '固件升级', '检查并刷写 OpenWrt 固件（独立于 MyWrt 升级）', 'planned-write', 'not-implemented', 'v0.1.0-alpha.6'],
    ['restart', '重启路由器', '安全确认后重新启动系统', 'planned-write', 'not-implemented', 'v0.1.0-alpha.6'],
    ['reset', '恢复出厂设置', '高风险操作，需经专门确认流程', 'planned-write', 'not-implemented', 'v0.1.0-alpha.6'],
  ]),
  buildGroup(4, 'MyWrt', 0, 2, [
    ['update', 'MyWrt 在线升级', '版本信息、更新渠道与签名校验方案', 'update', 'available'],
    ['all', '全部功能', '搜索五个页面的功能入口', 'all', 'available'],
  ]),
]

export const QUICK_LAUNCH_IDS: readonly (readonly string[])[] = [
  ['traffic', 'black', 'check', 'market'],
  ['black', 'appfilter', 'mac', 'exam'],
  ['wan', 'wifi', 'ports', 'speed'],
  ['installed', 'market', 'feeds', 'feature'],
  ['update', 'harbor', 'backup', 'logs'],
]

export const FEATURE_BY_ID: Readonly<Record<string, FeatureEntry>> = Object.fromEntries(
  FEATURE_GROUPS.flatMap((g) => g.items.map((item) => [item.id, item])),
)
