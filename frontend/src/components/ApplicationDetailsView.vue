<script setup lang="ts">
import { onBeforeUnmount,onMounted,ref } from 'vue'
import { api } from '@/api'
import type { DiscoveredApplication } from '@/types/models'
import { ApiError,describeError } from '@/api/errors'
import type {PluginSummary} from '@/api/plugin-config'
import { safeNativePluginPath } from '@/features/native-compat'
const props=defineProps<{app:DiscoveredApplication}>()
const rows=ref<Awaited<ReturnType<typeof api.applications.serviceStatus>>>([]),loading=ref(false),error=ref('')
const config=ref<PluginSummary|null>(null),configError=ref('')
let ctrl:AbortController|null=null
const fmt=(v:boolean|string|null)=>v===null?'未知':v===true?'启用':v===false?'关闭':v
async function refresh(){
  ctrl?.abort();const c=new AbortController();ctrl=c;loading.value=true;error.value='';configError.value='';config.value=null
  try{
    const [service,settings]=await Promise.allSettled([api.applications.serviceStatus(props.app.initScripts??[],c.signal),api.pluginConfig.read(props.app.id,c.signal)])
    if(c.signal.aborted)return
    if(service.status==='fulfilled')rows.value=service.value
    else error.value=describeError(service.reason)
    if(settings.status==='fulfilled')config.value=settings.value
    else configError.value=settings.reason instanceof ApiError?settings.reason.message:describeError(settings.reason)
  }finally{if(!c.signal.aborted)loading.value=false}
}
onMounted(()=>void refresh())
onBeforeUnmount(()=>{ctrl?.abort();config.value=null;rows.value=[]})
</script>
<template>
  <p class="context">{{ app.description }}</p>
  <div class="row between line"><small>软件包</small><span>{{ app.packageName }}</span></div>
  <div class="row between line"><small>版本</small><span>{{ app.version??'未知' }}</span></div>
  <div class="row between line"><small>原生菜单</small><span>{{ safeNativePluginPath(app.luciPath)?'已检测':'未检测' }}</span></div>
  <div class="row between line"><small>初始化脚本状态</small><span>{{ app.running===null?'未知':app.running?'运行中':'未运行' }}</span></div>
  <button class="link" :disabled="loading" @click="refresh">{{ loading?'读取中…':'刷新服务状态' }}</button>
  <p v-if="error" class="banner error">{{ error }}</p>
  <div v-for="row in rows" :key="row.name" class="row between line"><small>{{ row.name }}</small><span>{{ row.state==='running'?'运行中':row.state==='stopped'?'未运行':'未知 / 无权限' }} · {{ row.instances??'—' }} 实例</span></div>
  <p v-if="!rows.length&&!loading" class="sub">未取得可确认的 procd 实例信息，不推断服务状态。</p>
  <p class="sub">服务状态不代表代理可用、过滤规则生效或 VPN 节点在线。插件配置仍由其原生管理页面负责。</p>
  <p v-if="configError" class="banner">{{ configError }}</p>
  <div v-if="config" class="entry">
    <h3>{{ config.kind==='nikki'?'Nikki 代理与 DNS 配置':'FWX / OpenAppFilter 配置' }}</h3>
    <p class="sub">以下是实际 UCI 配置值，不是运行效果。未知版本或无权限不推断。</p>
    <div v-for="f in config.flags" :key="f.label" class="row between line"><small>{{ f.label }}</small><b>{{ fmt(f.value) }}</b></div>
    <template v-if="config.kind==='nikki'">
      <h3>LAN 访问控制规则（配置顺序）</h3>
      <p class="sub">代理关闭不代表设备禁网。DNS 劫持与代理需要分别核对，不自动修改 Nikki 规则。</p>
      <div v-for="(r,i) in config.rules" :key="i" class="entry">
        <b>规则 {{ i+1 }} · {{ fmt(r.enabled) }}</b>
        <div class="sub">{{ [...r.macs,...r.ipv4,...r.ipv6].join(' / ')||'无已识别的地址条件' }}</div>
        <div>DNS：{{ fmt(r.dns) }} · 代理：{{ fmt(r.proxy) }}</div>
      </div>
      <p v-if="config.truncated" class="sub">仅展示前 100 条配置规则。</p>
    </template>
  </div>
  <a v-if="safeNativePluginPath(app.luciPath)" class="primary" :href="safeNativePluginPath(app.luciPath)">打开插件管理</a>
</template>
