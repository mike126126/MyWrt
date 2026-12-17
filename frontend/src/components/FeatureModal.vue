<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import AppIcon from './AppIcon.vue'
import OnlineUpgradeView from './OnlineUpgradeView.vue'
import RouterTelemetryView from './RouterTelemetryView.vue'
import ReservationView from './ReservationView.vue'
import NetworkConfigView from './NetworkConfigView.vue'
import HostAccountingView from './HostAccountingView.vue'
import DeviceConnectionsView from './DeviceConnectionsView.vue'
import RouterFilesView from './RouterFilesView.vue'
import ApplicationDetailsView from './ApplicationDetailsView.vue'
import LocalSettingsView from './LocalSettingsView.vue'
import WirelessConfigView from './WirelessConfigView.vue'
import AdvancedStatusView from './AdvancedStatusView.vue'
import FwxControlView from './FwxControlView.vue'
import FwxRulesView from './FwxRulesView.vue'
import FwxRecordsView from './FwxRecordsView.vue'
import AccessModeView from './AccessModeView.vue'
import RoutingConfigView from './RoutingConfigView.vue'
import MaintenanceView from './MaintenanceView.vue'
import FirmwareView from './FirmwareView.vue'
import OptionalPackagesView from './OptionalPackagesView.vue'
import NetworkProbeView from './NetworkProbeView.vue'
import { formatConnectionType } from '@/api/parsers'
import { FEATURE_BY_ID, FEATURE_GROUPS } from '@/features/catalog'
import { nativeFeaturePath, pluginFeaturePath, examNativePaths } from '@/features/native-compat'
import { pwaState, applyPwaUpdate, promptPwaInstall } from '@/pwa/register'
import { useAuthStore } from '@/stores/auth'
import { useRouterDataStore } from '@/stores/routerData'
import { useUiStore } from '@/stores/ui'
import { formatBytes, formatUptime, statusLabel } from '@/utils/format'
import { NAV_ITEMS } from '@/utils/icons'

const ui = useUiStore()
const data = useRouterDataStore()
const auth = useAuthStore()

const pkgSearch = ref('')
const deviceControl = ref<'reservation'|'black'|'connections'|'fwx'>('reservation')
const blackControl=ref<'wan'|'fwx'>('wan')
const wanControl=ref<'dns'|'protocol'>('dns')
const lanControl=ref<'pool'|'address'>('pool')
const v6Control=ref<'status'|'config'>('status')
const dhcpControl=ref<'lease'|'domains'>('lease')
watch(() => ui.modal.kind, () => { deviceControl.value = 'reservation'; dhcpControl.value='lease'; blackControl.value='wan'; wanControl.value='dns'; lanControl.value='pool'; v6Control.value='status' })
const appVersion = __APP_VERSION__
const gitRevision = __GIT_REVISION__

const activeFeature = computed(() =>
  ui.modal.kind === 'feature' ? FEATURE_BY_ID[ui.modal.featureId] ?? null : null,
)

const nativePath = computed(() => activeFeature.value
  ? pluginFeaturePath(activeFeature.value.id, data.applications) ?? nativeFeaturePath(activeFeature.value.id)
  : undefined)

const examPaths=computed(()=>examNativePaths(data.applications))
const isExamFeature=computed(()=>!!activeFeature.value&&['exam','quiz','scores','wrong','examadv'].includes(activeFeature.value.id))
const activeApplication = computed(() => {
  const modal=ui.modal
  return modal.kind==='application'?data.applications.find(a=>a.id===modal.id):undefined
})
const modalTitle = computed(() => {
  if(ui.modal.kind==='application')return activeApplication.value?.name??'应用详情'
  if (ui.modal.kind === 'feature') return activeFeature.value?.name ?? '功能详情'
  if (ui.modal.kind === 'device') return ui.modal.device.name
  if (ui.modal.kind === 'messages') return '消息中心'
  if (ui.modal.kind === 'account') return '账号与会话'
  return ''
})

const searchResults = computed(() => {
  const term = ui.featureSearch.trim().toLowerCase()
  return FEATURE_GROUPS.flatMap((g) => g.items).filter((item) => {
    if (item.id === 'all') return false
    if (!term) return true
    const tabName = NAV_ITEMS[item.tab]?.name ?? ''
    return [item.name, item.hint, item.groupTitle, item.id, tabName].join(' ').toLowerCase().includes(term)
  })
})

const filteredPackages = computed(() => {
  const term = pkgSearch.value.trim().toLowerCase()
  const list = data.installedPackages
  if (!term) return list.slice(0, 80)
  return list.filter((p) => p.name.toLowerCase().includes(term)).slice(0, 80)
})

function onKeyDown(e: KeyboardEvent): void {
  if (e.key === 'Escape' && ui.modal.kind !== 'none') {
    ui.closeModal()
  }
}

async function handleLogout(): Promise<void> {
  data.reset()
  await auth.logout()
  ui.closeModal()
  ui.showToast('已安全退出登录')
}

onMounted(() => window.addEventListener('keydown', onKeyDown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeyDown))
</script>

<template>
  <div
    v-if="ui.modal.kind !== 'none'"
    class="modal-backdrop"
    role="dialog"
    aria-modal="true"
    :aria-label="modalTitle"
    @click.self="ui.closeModal()"
  >
    <div class="modal-card">
      <div class="row between modal-head">
        <h2>{{ modalTitle }}</h2>
        <button aria-label="关闭" @click="ui.closeModal()">
          <AppIcon :index="15" />
        </button>
      </div>

      <!-- Messages Center -->
      <template v-if="ui.modal.kind === 'messages'">
        <div class="row between line">
          <small>连接状态</small>
          <span>{{ auth.isMockMode ? '开发模拟模式' : auth.connectionState === 'connected' ? '已连接路由器' : '连接异常' }}</span>
        </div>
        <div class="row between line">
          <small>PWA 离线框架</small>
          <span>{{ pwaState.registered ? '已激活' : pwaState.secureContext ? '未注册（开发模式）' : '需 HTTPS 环境' }}</span>
        </div>
        <div v-if="pwaState.updateReady" class="banner info" style="margin-top: 12px">
          <span>发现新的 MyWrt 静态资源，可安全刷新生效。</span>
          <button class="pill on" @click="applyPwaUpdate()">立即更新</button>
        </div>
        <div v-if="pwaState.canInstall" style="margin-top: 12px">
          <button class="primary" @click="promptPwaInstall()">安装 MyWrt 到桌面</button>
        </div>
      </template>

      <!-- Account & Session -->
      <template v-else-if="ui.modal.kind === 'account'">
        <div class="row between line">
          <small>当前账号</small>
          <span>{{ auth.username || '未登录' }}</span>
        </div>
        <div class="row between line">
          <small>数据源</small>
          <span>{{ auth.isMockMode ? 'Mock 开发模式' : 'OpenWrt 原生 ubus / rpcd' }}</span>
        </div>
        <div class="row between line">
          <small>会话存储</small>
          <span>仅内存保存（不写入本地缓存）</span>
        </div>
        <div class="row between line">
          <small>主题切换</small>
          <a v-if="auth.canManage" class="link" href="/cgi-bin/luci/admin/system/system" rel="noopener">打开系统主题设置</a>
          <span v-else>连接并验证后可用</span>
        </div>
        <div class="row between line">
          <small>系统兼容功能</small>
          <a v-if="auth.canManage" class="link" href="/cgi-bin/luci/admin/status/overview" rel="noopener">更多管理功能</a>
          <span v-else>连接并验证后可用</span>
        </div>
        <button class="primary" @click="handleLogout">退出登录</button>
      </template>

      <template v-else-if="ui.modal.kind === 'application'">
        <ApplicationDetailsView v-if="auth.canManage && !auth.isMockMode && activeApplication" :key="activeApplication.id" :app="activeApplication" />
        <p v-else class="sub">连接并验证后可读取真实插件状态。</p>
      </template>

      <!-- Client Device Details -->
      <template v-else-if="ui.modal.kind === 'device'">
        <p class="context">{{ ui.modal.device.ip || '未分配 IPv4' }} · {{ ui.modal.device.mac }}</p>
        <div class="row between line">
          <small>连接状态</small>
          <span :class="['badge', ui.modal.device.state === 'online' ? 'ok' : 'warn']">
            {{ ui.modal.device.state === 'online' ? '在线' : ui.modal.device.state === 'lease-only' ? '仅 DHCP 租约' : '离线' }}
          </span>
        </div>
        <div class="row between line">
          <small>接入方式</small>
          <span>{{ formatConnectionType(ui.modal.device.connectionType) }}</span>
        </div>
        <div class="row between line">
          <small>网络接口</small>
          <span>{{ ui.modal.device.interfaceName || '未知' }}</span>
        </div>
        <div class="row between line">
          <small>识别来源</small>
          <span>{{ ui.modal.device.sources.join(', ') || '无' }}</span>
        </div>
        <div v-if="auth.canManage && !auth.isMockMode" class="row" style="gap:8px;flex-wrap:wrap">
          <button :class="['pill',{on:deviceControl==='reservation'}]" @click="deviceControl='reservation'">固定 IP</button>
          <button :class="['pill',{on:deviceControl==='black'}]" @click="deviceControl='black'">设备禁网</button>
          <button :class="['pill',{on:deviceControl==='fwx'}]" @click="deviceControl='fwx'">FWX 禁网</button>
          <button :class="['pill',{on:deviceControl==='connections'}]" @click="deviceControl='connections'">当前连接</button>
        </div>
        <ReservationView v-if="auth.canManage && !auth.isMockMode && deviceControl==='reservation'" :key="ui.modal.device.mac" :device-mac="ui.modal.device.mac" />
        <NetworkConfigView v-else-if="auth.canManage && !auth.isMockMode && deviceControl==='black'" mode="black" :device-mac="ui.modal.device.mac" />
        <FwxControlView v-else-if="auth.canManage && !auth.isMockMode && deviceControl==='fwx'" :key="ui.modal.device.mac" mode="black" :device-mac="ui.modal.device.mac" />
        <DeviceConnectionsView v-else-if="auth.canManage && !auth.isMockMode && deviceControl==='connections'" :key="ui.modal.device.id" :device-ip="ui.modal.device.ip" :device-mac="ui.modal.device.mac" />
        <div class="banner" style="margin-top: 16px">
          <span>可选择普通 WAN 限制或 firewall4 强制网关隔离；实际范围取决于设备与网络拓扑。</span>
        </div>
        <div v-if="auth.canManage && !auth.isMockMode" class="row" style="flex-wrap: wrap; gap: 10px; margin-top: 12px">
          <a class="link" href="/cgi-bin/luci/admin/network/dhcp">静态 IP 分配</a>
          <a class="link" href="/cgi-bin/luci/admin/network/firewall/rules">通信规则（禁网）</a>
          <a v-if="pluginFeaturePath('appfilter', data.applications)" :href="pluginFeaturePath('appfilter', data.applications)" class="link">应用过滤</a>
        </div>
      </template>

      <!-- Feature Modals -->
      <template v-else-if="ui.modal.kind === 'feature' && activeFeature">
        <button
          v-if="ui.modal.fromSearch"
          class="back"
          @click="ui.openFeature('all', false)"
        >
          ‹ 返回搜索结果
        </button>

        <p class="context">
          {{ activeFeature.groupTitle }}　·　{{ auth.isMockMode ? '开发模拟数据' : 'OpenWrt 原生接口' }}
        </p>

        <!-- Search all features -->
        <template v-if="activeFeature.mode === 'all'">
          <input
            v-model="ui.featureSearch"
            type="search"
            aria-label="搜索功能"
            placeholder="搜索功能，如 白名单、WAN、升级"
          />
          <div class="results">
            <button
              v-for="item in searchResults"
              :key="item.id"
              class="action"
              :style="{ '--a': item.tone, '--t': item.tone + '12' }"
              @click="ui.openFeature(item.id, true)"
            >
              <span class="icon"><AppIcon :index="item.icon" /></span>
              <span>
                {{ item.name }}
                <small>{{ NAV_ITEMS[item.tab]?.name }} / {{ item.groupTitle }}</small>
              </span>
              <AppIcon :index="6" />
            </button>
            <p v-if="searchResults.length === 0" class="sub">没有匹配的功能</p>
          </div>
        </template>

        <!-- Dashboard card visibility -->
        <template v-else-if="activeFeature.mode === 'panel'">
          <div class="entry row between">
            <div>系统状态卡片</div>
            <button
              role="switch"
              :aria-checked="data.panelVisibility.systemStatus"
              :class="['switch', { on: data.panelVisibility.systemStatus }]"
              @click="data.panelVisibility.systemStatus = !data.panelVisibility.systemStatus"
            />
          </div>
          <div class="entry row between">
            <div>在线设备卡片</div>
            <button
              role="switch"
              :aria-checked="data.panelVisibility.onlineDevices"
              :class="['switch', { on: data.panelVisibility.onlineDevices }]"
              @click="data.panelVisibility.onlineDevices = !data.panelVisibility.onlineDevices"
            />
          </div>
          <div class="entry row between">
            <div>快捷操作卡片</div>
            <button
              role="switch"
              :aria-checked="data.panelVisibility.quickActions"
              :class="['switch', { on: data.panelVisibility.quickActions }]"
              @click="data.panelVisibility.quickActions = !data.panelVisibility.quickActions"
            />
          </div>
        </template>

        <!-- Keep local navigation available, but do not mount network actions while disconnected. -->
        <template v-else-if="!auth.canManage && !auth.isMockMode">
          <div class="banner" role="status">
            <span>{{ auth.connectionState === 'offline' ? '离线 · 连接路由器后可使用此功能' : '连接并验证身份后可使用此功能' }}</span>
          </div>
        </template>

        <RouterTelemetryView v-else-if="activeFeature.mode === 'traffic' || activeFeature.mode === 'connections' || activeFeature.mode === 'logs'" :key="activeFeature.mode" :mode="activeFeature.mode" />

        <HostAccountingView v-else-if="activeFeature.id === 'ranking' || activeFeature.id === 'peruser'" :key="activeFeature.id" :mode="activeFeature.id" />
        <RouterFilesView v-else-if="activeFeature.id === 'harbor' || activeFeature.id === 'backup'" :key="activeFeature.id" :mode="activeFeature.id" />
        <NetworkProbeView v-else-if="activeFeature.id === 'check' || activeFeature.id === 'ping' || activeFeature.id === 'trace' || activeFeature.id === 'lookup'" :key="activeFeature.id" :mode="activeFeature.id" />
        <OptionalPackagesView v-else-if="activeFeature.id === 'market' || activeFeature.id === 'feeds'" :key="activeFeature.id" :mode="activeFeature.id" />
        <FirmwareView v-else-if="activeFeature.id === 'firmware' || activeFeature.id === 'reset'" :key="activeFeature.id" :mode="activeFeature.id" />
        <MaintenanceView v-else-if="activeFeature.id === 'speed' || activeFeature.id === 'tasks' || activeFeature.id === 'restart'" :key="activeFeature.id" :mode="activeFeature.id" />
        <LocalSettingsView v-else-if="activeFeature.id === 'time' || activeFeature.id === 'services'" :key="activeFeature.id" :mode="activeFeature.id" />
        <ReservationView v-else-if="activeFeature.mode === 'reservation'" />
        <template v-else-if="activeFeature.id === 'black'">
          <div class="row" style="gap:8px;flex-wrap:wrap">
            <button :class="['pill',{on:blackControl==='wan'}]" @click="blackControl='wan'">设备禁网</button>
            <button :class="['pill',{on:blackControl==='fwx'}]" @click="blackControl='fwx'">FWX 黑名单</button>
          </div>
          <NetworkConfigView v-if="blackControl==='wan'" mode="black" />
          <FwxControlView v-else mode="black" />
        </template>
        <AccessModeView v-else-if="activeFeature.id === 'mode' || activeFeature.id === 'roam'" :key="activeFeature.id" :mode="activeFeature.id" />
        <FwxRecordsView v-else-if="activeFeature.id === 'category' || activeFeature.id === 'history' || activeFeature.id === 'visits' || activeFeature.id === 'classes' || activeFeature.id === 'custom' || activeFeature.id === 'feature'" :key="activeFeature.id" :mode="activeFeature.id" />
        <FwxRulesView v-else-if="activeFeature.id === 'appfilter'" />
        <FwxControlView v-else-if="activeFeature.id === 'macwhite' || activeFeature.id === 'appwhite' || activeFeature.id === 'recordwhite' || activeFeature.id === 'macsettings' || activeFeature.id === 'appadv' || activeFeature.id === 'record'" :key="activeFeature.id" :mode="activeFeature.id" />
        <NetworkConfigView v-else-if="activeFeature.id === 'mac' || activeFeature.id === 'hostname' || activeFeature.id === 'ports'" :key="activeFeature.id" :mode="activeFeature.id" />

        <!-- System device info -->
        <template v-else-if="activeFeature.mode === 'info'">
          <div class="row between line"><small>设备型号</small><span>{{ data.overview?.model ?? '不可用' }}</span></div>
          <div class="row between line"><small>主机名</small><span>{{ data.overview?.hostname ?? '不可用' }}</span></div>
          <div class="row between line"><small>系统发行版</small><span>{{ data.overview?.distro ?? '不可用' }} {{ data.overview?.version ?? '' }}</span></div>
          <div class="row between line"><small>内核版本</small><span>{{ data.overview?.kernel ?? '不可用' }}</span></div>
          <div class="row between line"><small>目标架构</small><span>{{ data.overview?.architecture ?? '不可用' }}</span></div>
          <div class="row between line"><small>包管理器</small><span>{{ data.overview?.packageManager ?? 'unknown' }}</span></div>
          <div class="row between line"><small>内存占用</small><span>{{ data.overview?.memory ? `${formatBytes(data.overview.memory.usedBytes)} / ${formatBytes(data.overview.memory.totalBytes)}` : '不可用' }}</span></div>
          <div class="row between line"><small>运行时间</small><span>{{ formatUptime(data.overview?.uptimeSeconds) }}</span></div>
          <div class="row between line"><small>MyWrt 版本</small><span>{{ appVersion }} ({{ gitRevision }})</span></div>
        </template>

        <!-- Storage & mounts -->
        <template v-else-if="activeFeature.mode === 'disk'">
          <template v-if="data.overview && data.overview.mounts.length > 0">
            <div v-for="m in data.overview.mounts" :key="m.mount" class="entry">
              <div class="row between">
                <span>{{ m.mount }} <small>({{ m.device }})</small></span>
                <b>{{ formatBytes(m.usedBytes) }} / {{ formatBytes(m.totalBytes) }}</b>
              </div>
              <div class="bar"><i :style="{ width: `${m.usedPercent}%` }" /></div>
            </div>
          </template>
          <p v-else class="sub">当前无法读取挂载点信息（需要 mywrt-core 或 luci.getMountPoints 权限）。</p>
        </template>

        <!-- WAN readonly -->
        <template v-else-if="activeFeature.mode === 'wan'">
          <template v-if="data.network?.wanInterface">
            <div class="row between line"><small>接口状态</small><span>{{ data.network.wanInterface.up ? '已连接' : '未连接' }}</span></div>
            <div class="row between line"><small>协议</small><span>{{ data.network.wanInterface.proto }}</span></div>
            <div class="row between line"><small>物理设备</small><span>{{ data.network.wanInterface.device || '未知' }}</span></div>
            <div class="row between line"><small>IPv4 地址</small><span>{{ data.network.wanInterface.ipv4Addresses.join(', ') || '无' }}</span></div>
            <div class="row between line"><small>默认网关</small><span>{{ data.network.wanInterface.gateway || '无' }}</span></div>
            <div class="row between line"><small>DNS 服务器</small><span>{{ data.network.wanInterface.dnsServers.join(', ') || '无' }}</span></div>
          </template>
          <p v-else class="sub">未检测到 WAN 接口。</p>
          <div class="banner" style="margin-top: 12px">
            <span>下方支持标准 DHCP / 静态 WAN 协议及 DHCP WAN 的自定义 DNS；其他协议使用原生页面。</span>
          </div>
          <div class="row" style="gap:8px;flex-wrap:wrap">
            <button :class="['pill',{on:wanControl==='dns'}]" @click="wanControl='dns'">DNS</button>
            <button :class="['pill',{on:wanControl==='protocol'}]" @click="wanControl='protocol'">WAN 协议</button>
          </div>
          <NetworkConfigView v-if="wanControl==='dns'" mode="wan" />
          <RoutingConfigView v-else mode="wan" />
        </template>

        <!-- LAN readonly -->
        <template v-else-if="activeFeature.mode === 'lan'">
          <template v-if="data.network?.lanInterface">
            <div class="row between line"><small>接口状态</small><span>{{ data.network.lanInterface.up ? '已启用' : '未启用' }}</span></div>
            <div class="row between line"><small>物理设备</small><span>{{ data.network.lanInterface.device || '未知' }}</span></div>
            <div class="row between line"><small>IPv4 地址</small><span>{{ data.network.lanInterface.ipv4Addresses.join(', ') || '无' }}</span></div>
            <div class="row between line"><small>MAC 地址</small><span>{{ data.network.lanInterface.macAddress || '未知' }}</span></div>
          </template>
          <p v-else class="sub">未检测到 LAN 接口。</p>
          <div class="banner" style="margin-top: 12px">
            <span>支持管理地址、DHCP 地址池调整及符合条件的简单跨子网迁移；复杂拓扑使用原生页面。</span>
          </div>
          <div class="row" style="gap:8px;flex-wrap:wrap"><button :class="['pill',{on:lanControl==='pool'}]" @click="lanControl='pool'">地址池</button><button :class="['pill',{on:lanControl==='address'}]" @click="lanControl='address'">管理地址</button></div>
          <NetworkConfigView v-if="lanControl==='pool'" mode="pool" />
          <RoutingConfigView v-else mode="lan" />
        </template>

        <!-- DHCP readonly -->
        <template v-else-if="activeFeature.mode === 'dhcp'">
          <div class="row between line"><small>DHCP 状态</small><span>{{ data.network?.dhcp.enabled === true ? '运行中' : '未知' }}</span></div>
          <div class="row between line"><small>当前租约数</small><span>{{ data.network?.dhcp.leaseCount ?? 0 }}</span></div>
          <div class="row between line"><small>局域网网关</small><span>{{ data.network?.dhcp.lanAddress ?? '未知' }}</span></div>
          <div class="banner" style="margin-top: 12px">
            <span>地址池仍由原生管理；下方支持 LAN DHCP 租期配置。</span>
          </div>
          <div class="row" style="gap:8px;flex-wrap:wrap">
            <button :class="['pill',{on:dhcpControl==='lease'}]" @click="dhcpControl='lease'">租期设置</button>
            <button :class="['pill',{on:dhcpControl==='domains'}]" @click="dhcpControl='domains'">自定义 DNS</button>
          </div>
          <NetworkConfigView v-if="dhcpControl==='lease'" mode="dhcp" />
          <LocalSettingsView v-else mode="domains" />
        </template>

        <template v-else-if="activeFeature.id === 'ipv6'">
          <div class="row" style="gap:8px;flex-wrap:wrap">
            <button :class="['pill',{on:v6Control==='status'}]" @click="v6Control='status'">状态</button>
            <button :class="['pill',{on:v6Control==='config'}]" @click="v6Control='config'">前缀配置</button>
          </div>
          <AdvancedStatusView v-if="v6Control==='status'" mode="ipv6" />
          <RoutingConfigView v-else mode="ipv6" />
        </template>
        <AdvancedStatusView v-else-if="activeFeature.id === 'admin'" mode="admin" />
        <RoutingConfigView v-else-if="activeFeature.id === 'route' || activeFeature.id === 'firewall' || activeFeature.id === 'acl' || activeFeature.id === 'fastnat'" :key="activeFeature.id" :mode="activeFeature.id" />
        <WirelessConfigView v-else-if="activeFeature.id === 'guest'" guest-only />

        <!-- Wireless readonly -->
        <template v-else-if="activeFeature.mode === 'wireless'">
          <template v-if="data.network?.wireless.supported">
            <div v-for="r in data.network.wireless.radios" :key="r.name" class="entry row between">
              <div>
                {{ r.ssid || r.name }}
                <div class="sub">{{ r.band }} · 信道 {{ r.channel ?? '自动' }}</div>
              </div>
              <span :class="['badge', r.up ? 'ok' : 'warn']">{{ r.up ? '已开启' : '已关闭' }}</span>
            </div>
          </template>
          <div v-else class="banner">
            <span>当前设备未检测到可用 Wi-Fi 硬件或无线配置（例如纯有线设备 Radxa E20C）。</span>
          </div>
          <WirelessConfigView v-if="(activeFeature.id==='wifi'||activeFeature.id==='radio')&&data.network?.wireless.supported" />
        </template>

        <!-- Installed packages readonly -->
        <template v-else-if="activeFeature.mode === 'installed'">
          <input v-model="pkgSearch" type="search" placeholder="筛选已安装软件包名称" />
          <p v-if="!data.packageQuerySupported" class="sub">
            未安装 mywrt-core 或缺少权限，无法列出路由器已安装软件包。
          </p>
          <template v-else>
            <div v-for="pkg in filteredPackages" :key="pkg.name" class="entry row between">
              <div>{{ pkg.name }}</div>
              <small>{{ pkg.version }}</small>
            </div>
            <p v-if="filteredPackages.length === 0" class="sub">没有匹配的软件包</p>
          </template>
        </template>

        <!-- MyWrt Online Update -->
        <template v-else-if="activeFeature.mode === 'update'">
          <OnlineUpgradeView />
        </template>

        <template v-else-if="isExamFeature">
          <p class="sub">答题模块使用本机已安装插件的原生管理页面。仅展示实际发现的菜单，不推断题库、成绩或放行接口。</p>
          <div v-for="path in examPaths" :key="path" class="entry row between">
            <span>{{ path.split('/').slice(5).join(' / ')||'答题管理' }}</span><a :href="path" class="link">打开</a>
          </div>
          <p v-if="!examPaths.length" class="banner">未检测到可用的答题插件菜单，请检查固件插件及账号权限。</p>
        </template>

        <!-- Native LuCI compatibility: original functionality, MyWrt theme. -->
        <template v-else-if="nativePath">
          <div class="banner">
            <span>可尝试打开相关 OpenWrt 原生兼容页面，MyWrt 专用页面尚在开发。具体功能范围取决于固件、插件和账号权限，兼容页面不等同于专用功能已完成。</span>
          </div>
        </template>

        <!-- Honest not-implemented state -->
        <template v-else>
          <div class="banner">
            <span>
              <strong>{{ statusLabel(activeFeature.defaultStatus) }}</strong>：此功能仍需开发，当前没有可确认的原生兼容入口。
            </span>
          </div>
          <div class="row between line">
            <small>计划接入版本</small>
            <span>{{ activeFeature.plannedVersion ?? '后续版本' }}</span>
          </div>
          <div class="row between line">
            <small>功能类型</small>
            <span>{{ activeFeature.mode === 'planned-write' ? '涉及路由器配置写入（需安全回滚机制）' : '只读数据或诊断工具' }}</span>
          </div>
        </template>
        <div v-if="auth.canManage && !auth.isMockMode && nativePath" class="banner info" style="margin-top: 12px">
          <span>相关原生功能入口（可能需要重新验证 LuCI 会话）</span>
          <a :href="nativePath" class="link">打开兼容管理页面</a>
        </div>
      </template>
    </div>
  </div>
</template>
