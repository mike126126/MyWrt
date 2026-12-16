<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import AppIcon from './AppIcon.vue'
import { api } from '@/api'
import { formatConnectionType } from '@/api/parsers'
import { FEATURE_BY_ID, FEATURE_GROUPS } from '@/features/catalog'
import { pwaState, applyPwaUpdate, promptPwaInstall } from '@/pwa/register'
import { useAuthStore } from '@/stores/auth'
import { useRouterDataStore } from '@/stores/routerData'
import { useUiStore } from '@/stores/ui'
import type { UpdateChannel } from '@/types/models'
import { formatBytes, formatUptime, statusLabel } from '@/utils/format'
import { NAV_ITEMS } from '@/utils/icons'

const ui = useUiStore()
const data = useRouterDataStore()
const auth = useAuthStore()

const updateChannel = ref<UpdateChannel>('stable')
const pkgSearch = ref('')

const activeFeature = computed(() =>
  ui.modal.kind === 'feature' ? FEATURE_BY_ID[ui.modal.featureId] ?? null : null,
)

const modalTitle = computed(() => {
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

const updateInfo = computed(() => api.updates.getStatus(updateChannel.value))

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
          <small>原生 LuCI 应急入口</small>
          <a class="link" href="/cgi-bin/luci" rel="noopener">打开 /cgi-bin/luci</a>
        </div>
        <button class="primary" @click="handleLogout">退出登录</button>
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
        <div class="banner" style="margin-top: 16px">
          <span>固定 IP、暂停上网、应用过滤与时段控制涉及真实防火墙/DHCP 写入，将在 v0.1.0-alpha.3 安全验收后开放。</span>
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
          {{ activeFeature.groupTitle }}　·　{{ auth.isMockMode ? '开发模拟数据' : 'OpenWrt 实机只读接口' }}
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
          <div class="row between line"><small>MyWrt 版本</small><span>{{ updateInfo.currentVersion }} ({{ updateInfo.gitRevision }})</span></div>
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
            <span>v0.1.0-alpha.1 仅提供只读状态展示，不修改真实 WAN/DNS 配置。</span>
          </div>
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
            <span>v0.1.0-alpha.1 仅提供只读状态展示，不修改真实 LAN 配置。</span>
          </div>
        </template>

        <!-- DHCP readonly -->
        <template v-else-if="activeFeature.mode === 'dhcp'">
          <div class="row between line"><small>DHCP 状态</small><span>{{ data.network?.dhcp.enabled === true ? '运行中' : '未知' }}</span></div>
          <div class="row between line"><small>当前租约数</small><span>{{ data.network?.dhcp.leaseCount ?? 0 }}</span></div>
          <div class="row between line"><small>局域网网关</small><span>{{ data.network?.dhcp.lanAddress ?? '未知' }}</span></div>
          <div class="banner" style="margin-top: 12px">
            <span>v0.1.0-alpha.1 仅提供只读状态展示，不修改 DHCP 地址池。</span>
          </div>
        </template>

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
          <div class="row between line"><small>当前版本</small><span>{{ updateInfo.currentVersion }}</span></div>
          <div class="row between line"><small>构建提交</small><span>{{ updateInfo.gitRevision }}</span></div>
          <div class="row between line"><small>升级状态</small><span class="badge warn">暂未启用</span></div>
          <div class="row between line"><small>签名验证体系</small><span>待发布正式签名公钥</span></div>
          <div class="row between line">
            <small>PWA 静态资源</small>
            <span>{{ pwaState.updateReady ? '有新资源待切换' : pwaState.registered ? '已是当前版本' : '未启用 SW' }}</span>
          </div>
          <label>
            更新渠道
            <select v-model="updateChannel">
              <option value="stable">稳定版 (stable)</option>
              <option value="prerelease">测试版 (prerelease)</option>
            </select>
          </label>
          <div class="banner" style="margin-top: 8px">
            <span>{{ updateInfo.message }}</span>
          </div>
          <button v-if="pwaState.updateReady" class="primary" @click="applyPwaUpdate()">
            切换已下载的 PWA 界面资源
          </button>
          <details style="margin-top: 14px">
            <summary style="cursor: pointer; font-size: 14px; color: var(--blue)">SSH 手动升级说明</summary>
            <pre style="margin-top: 8px">apk add --allow-untrusted ./mywrt-core-*.apk ./luci-theme-mywrt-*.apk</pre>
            <p class="sub">正式版发布后将使用签名密钥验证，无需 --allow-untrusted。详见 docs/UPDATE.md。</p>
          </details>
        </template>

        <!-- Honest not-implemented state -->
        <template v-else>
          <div class="banner">
            <span>
              <strong>{{ statusLabel(activeFeature.defaultStatus) }}</strong>：此功能入口已保留自 MyWrt v0.1 设计基线，当前版本（v0.1.0-alpha.1）不执行未验证的配置修改或模拟成功操作。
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
      </template>
    </div>
  </div>
</template>
