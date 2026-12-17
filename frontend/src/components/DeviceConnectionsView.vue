<script setup lang="ts">
import {computed,onBeforeUnmount,ref,watch} from 'vue'
import {api} from '@/api'
import {useAuthStore} from '@/stores/auth'
import {useRouterDataStore} from '@/stores/routerData'
import {ApiError,describeError} from '@/api/errors'
import {formatBytes} from '@/utils/format'
import {ipv4Dns} from '@/api/network-config'
const props=defineProps<{deviceIp?:string;deviceMac?:string}>()
const auth=useAuthStore(),data=useRouterDataStore()
const chosen=ref(props.deviceIp??''),busy=ref(false),error=ref('')
const result=ref<Awaited<ReturnType<typeof api.connections.forDevice>>|null>(null)
const queried=ref('')
let ctrl:AbortController|null=null
const candidates=computed(()=>{
  const devices=data.devices.filter(d=>d.state==='online'&&ipv4Dns(d.ip))
  const counts=new Map<string,number>()
  for(const d of devices)counts.set(d.ip,(counts.get(d.ip)??0)+1)
  return devices.filter(d=>counts.get(d.ip)===1)
})
const eligible=computed(()=>candidates.value.some(d=>d.ip===chosen.value&&(!props.deviceMac||d.mac===props.deviceMac)))
function clear(){ctrl?.abort();ctrl=null;result.value=null;queried.value='';busy.value=false;error.value=''}
watch([chosen,()=>auth.canManage,eligible],clear)
watch(()=>props.deviceIp,v=>{chosen.value=v??''})
async function load(){
  if(!auth.canManage||auth.isMockMode||!eligible.value||busy.value)return
  clear();const c=new AbortController();ctrl=c;busy.value=true
  const ip=chosen.value
  try{
    const r=await api.connections.forDevice(ip,c.signal)
    if(!c.signal.aborted&&auth.canManage&&eligible.value&&chosen.value===ip){result.value=r;queried.value=ip}
  }catch(e){if(!c.signal.aborted)error.value=e instanceof ApiError?e.message:describeError(e)}
  finally{if(!c.signal.aborted)busy.value=false}
}
onBeforeUnmount(clear)
</script>
<template>
  <p v-if="auth.isMockMode" class="sub">仅真实路由器可读取连接表。</p>
  <template v-else-if="auth.canManage">
    <p class="sub">按当前在线设备的唯一 IPv4 地址筛选原生 LuCI conntrack 快照。不是历史访问记录；NAT、代理、IPv6、已过期或卸载连接可能不显示。不自动执行反向 DNS 查询。</p>
    <label v-if="!deviceIp">选择设备<select v-model="chosen" :disabled="busy"><option value="">请选择</option><option v-for="d in candidates" :key="d.id" :value="d.ip">{{ d.name }} · {{ d.ip }}</option></select></label>
    <p v-else class="sub">当前地址：{{ deviceIp }}</p>
    <button class="primary" :disabled="busy||!eligible" @click="load">{{ busy?'读取中…':'读取当前连接' }}</button>
    <p v-if="!eligible" class="sub">当前设备没有唯一、有效的在线 IPv4 地址。</p>
    <p v-if="error" class="banner error" role="alert">{{ error }}</p>
    <template v-if="result&&eligible">
      <p class="sub">{{ queried }} · 匹配 {{ result.matched }} 项，读取 {{ result.scanned }} 项；异常条目 {{ result.omitted }}，最多显示 200 项。字节数为原生连接累计计数，可能未启用计数。</p>
      <div v-for="(r,i) in result.rows" :key="i" class="entry">
        <b>{{ r.protocol.toUpperCase() }}</b>
        <div style="overflow-wrap:anywhere">{{ r.source }}{{ r.sourcePort===null?'':':'+r.sourcePort }} → {{ r.destination }}{{ r.destinationPort===null?'':':'+r.destinationPort }}</div>
        <small>{{ r.bytes===null?'流量未知':formatBytes(r.bytes) }} · {{ r.packets===null?'包数未知':r.packets+' 包' }} · 剩余 {{ r.timeout??'未知' }} 秒</small>
      </div>
      <p v-if="!result.matched" class="sub">此次返回的连接表没有匹配项，不代表设备没有上网。</p>
    </template>
  </template>
</template>
