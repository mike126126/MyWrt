<script setup lang="ts">
import {computed,onBeforeUnmount,ref} from 'vue'
import {api} from '@/api'
import {useAuthStore} from '@/stores/auth'
import {useRouterDataStore} from '@/stores/routerData'
import {ApiError,describeError} from '@/api/errors'
import type {ProbeKind} from '@/api/probes'
const props=defineProps<{mode:'check'|ProbeKind}>()
const auth=useAuthStore(),data=useRouterDataStore()
const kind=ref<ProbeKind>(props.mode==='check'?'ping':props.mode)
const target=ref(''),busy=ref(false),error=ref('')
const result=ref<Awaited<ReturnType<typeof api.probes.run>>|null>(null)
const title=computed(()=>kind.value==='ping'?'Ping':kind.value==='trace'?'Traceroute':'DNS 查询')
let ctrl:AbortController|null=null
let active=true
async function run(){
  if(!active||busy.value||!auth.canManage||auth.isMockMode)return
  ctrl?.abort();const c=new AbortController();ctrl=c
  busy.value=true;error.value='';result.value=null
  try{const r=await api.probes.run(kind.value,target.value,c.signal);if(active&&!c.signal.aborted&&auth.canManage)result.value=r}
  catch(e){if(active&&!c.signal.aborted)error.value=e instanceof ApiError?e.message:describeError(e)}
  finally{if(active)busy.value=false}
}
onBeforeUnmount(()=>{active=false;ctrl?.abort();result.value=null})
</script>
<template>
  <p v-if="auth.isMockMode" class="sub">真实诊断仅在路由器模式开放。</p>
  <template v-else-if="auth.canManage">
    <template v-if="mode==='check'">
      <div class="row between line"><small>WAN 接口</small><span>{{ data.network?.wanInterface?.up===true?'已连接':data.network?.wanInterface?'未连接':'未知' }}</span></div>
      <div class="row between line"><small>LAN 接口</small><span>{{ data.network?.lanInterface?.up===true?'已连接':data.network?.lanInterface?'未连接':'未知' }}</span></div>
      <label>检测方式<select v-model="kind" :disabled="busy"><option value="ping">Ping</option><option value="trace">Traceroute</option><option value="lookup">DNS 查询</option></select></label>
    </template>
    <p class="sub">由路由器使用原生 LuCI 诊断权限发起单次检测，反映路由器自身网络路径，不代表每个终端的代理或 DNS 路径。不会自动发起外网检测。</p>
    <label>目标域名或 IPv4 地址<input v-model="target" placeholder="例如 192.168.88.1 或 example.com" :disabled="busy"></label>
    <button class="primary" :disabled="busy||!target.trim()" @click="run">{{ busy?'检测中…':'执行 '+title }}</button>
    <p v-if="error" class="banner error" role="alert">{{ error }}</p>
    <div v-if="result" class="entry">
      <b>工具退出状态：{{ result.code }}</b>
      <p class="sub">退出状态仅反映工具执行结果，请结合实际输出判断网络状态。</p>
      <pre style="max-height:45vh;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere">{{ result.stdout||'无标准输出' }}{{ result.stderr?'\n'+result.stderr:'' }}</pre>
    </div>
  </template>
</template>
