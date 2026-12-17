<script setup lang="ts">
import { onBeforeUnmount,onMounted,ref } from 'vue'
import { api } from '@/api'
import type { DiscoveredApplication } from '@/types/models'
import { describeError } from '@/api/errors'
import { safeNativePluginPath } from '@/features/native-compat'
const props=defineProps<{app:DiscoveredApplication}>()
const rows=ref<Awaited<ReturnType<typeof api.applications.serviceStatus>>>([]),loading=ref(false),error=ref('')
let ctrl:AbortController|null=null
async function refresh(){
  ctrl?.abort();const c=new AbortController();ctrl=c;loading.value=true;error.value=''
  try{const result=await api.applications.serviceStatus(props.app.initScripts??[],c.signal);if(!c.signal.aborted)rows.value=result}
  catch(e){if(!c.signal.aborted)error.value=describeError(e)}
  finally{if(!c.signal.aborted)loading.value=false}
}
onMounted(()=>void refresh())
onBeforeUnmount(()=>ctrl?.abort())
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
  <a v-if="safeNativePluginPath(app.luciPath)" class="primary" :href="safeNativePluginPath(app.luciPath)">打开插件管理</a>
</template>
