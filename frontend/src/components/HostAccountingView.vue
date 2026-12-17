<script setup lang="ts">
import { computed,onMounted,onBeforeUnmount,ref } from 'vue'
import { api } from '@/api'
import { useAuthStore } from '@/stores/auth'
import { useRouterDataStore } from '@/stores/routerData'
import { accountingReason,type HostAccountingResult } from '@/api/accounting'
import { describeError } from '@/api/errors'
import { formatBytes } from '@/utils/format'
import DeviceConnectionsView from './DeviceConnectionsView.vue'
const props=defineProps<{mode:'ranking'|'peruser'}>()
const auth=useAuthStore(), data=useRouterDataStore()
const result=ref<HostAccountingResult|null>(null), error=ref(''), loading=ref(false), query=ref('')
const view=ref<'accounting'|'connections'>('accounting')
let ctrl:AbortController|null=null
const rows=computed(()=> {
  const q=query.value.toLowerCase().trim()
  const list=result.value?.rows??[]
  return (props.mode==='peruser'?[...list].sort((a,b)=>b.connections-a.connections):list)
    .filter(r=>[r.mac,...r.ips,deviceName(r.mac)].join(' ').toLowerCase().includes(q)).slice(0,100)
})
function deviceName(mac:string){return data.devices.find(d=>d.mac===mac)?.name??''}
async function load(){
  if(!auth.canManage||auth.isMockMode||loading.value)return
  ctrl?.abort();const c=new AbortController();ctrl=c;loading.value=true;error.value='';result.value=null
  try{const r=await api.accounting.hosts(c.signal);if(!c.signal.aborted&&auth.canManage)result.value=r}
  catch(e){if(!c.signal.aborted)error.value=describeError(e)}
  finally{if(!c.signal.aborted)loading.value=false}
}
onMounted(()=>{void load()})
onBeforeUnmount(()=>{ctrl?.abort();result.value=null})
</script>
<template>
  <p v-if="auth.isMockMode" class="sub">终端计量仅在真实路由器模式开放。</p>
  <template v-else-if="auth.canManage">
    <div v-if="mode==='peruser'" class="row" style="gap:8px;flex-wrap:wrap">
      <button :class="['pill',{on:view==='accounting'}]" @click="view='accounting'">累计连接</button>
      <button :class="['pill',{on:view==='connections'}]" @click="view='connections'">当前连接</button>
    </div>
    <DeviceConnectionsView v-if="view==='connections'" />
    <template v-else>
      <p class="sub">nlbwmon 当前记账周期真实记录，按 MAC 汇总；未知 MAC 按 IP 区分。计量范围由已安装服务决定，不是实时速率或当前活跃会话。</p>
      <button class="link" :disabled="loading" @click="load">{{ loading?'读取中…':'刷新' }}</button>
      <p v-if="error" class="banner error">{{ error }}</p>
      <p v-else-if="result&&!result.available" class="banner">{{ accountingReason(result.reason) }}。可在原生软件包管理中自行配置计量服务；MyWrt 不自动安装或启动。</p>
      <template v-else-if="result?.available">
        <input v-model="query" type="search" placeholder="搜索 MAC / IP / 设备名称" aria-label="筛选计量设备">
        <p class="sub">共 {{ result.rows.length }} 个计量条目，显示前 100 项。无法识别条目：{{ result.omitted }}。</p>
        <div v-for="r in rows" :key="r.key" class="entry">
          <b>{{ deviceName(r.mac)||r.mac||r.key }}</b>
          <small class="sub">{{ r.ips.join(', ') }}</small>
          <div class="row between line"><span>下载 {{ formatBytes(r.rx) }}</span><span>上传 {{ formatBytes(r.tx) }}</span></div>
          <small>累计连接 {{ r.connections }}</small>
        </div>
        <p v-if="!rows.length" class="sub">当前计量周期没有匹配记录。</p>
      </template>
    </template>
  </template>
</template>
