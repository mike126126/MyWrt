<script setup lang="ts">
import {onMounted,onBeforeUnmount,ref} from 'vue'
import {api} from '@/api'
import {useAuthStore} from '@/stores/auth'
import {ApiError,describeError} from '@/api/errors'
import {formatBytes} from '@/utils/format'
const auth=useAuthStore()
const status=ref<Awaited<ReturnType<typeof api.tailnet.status>>|null>(null)
const busy=ref(false),error=ref('')
let ctrl:AbortController|null=null
async function load(){
  if(!auth.canManage||auth.isMockMode||busy.value)return
  ctrl?.abort();const c=new AbortController();ctrl=c;busy.value=true;error.value='';status.value=null
  try{const r=await api.tailnet.status(c.signal);if(!c.signal.aborted&&auth.canManage)status.value=r}
  catch(e){if(!c.signal.aborted)error.value=e instanceof ApiError?e.message:describeError(e)}
  finally{if(!c.signal.aborted)busy.value=false}
}
onMounted(()=>void load())
onBeforeUnmount(()=>{ctrl?.abort();status.value=null})
</script>
<template>
  <div class="entry">
    <h3>Tailscale 网络状态</h3>
    <p class="sub">从本机 tailscale status --json 读取实际运行状态及已知节点；不读取认证 URL、密钥、用户资料，不修改 Tailnet 配置。</p>
    <button class="link" :disabled="busy" @click="load">{{ busy?'读取中…':'刷新 Tailnet' }}</button>
    <p v-if="error" class="banner">{{ error }}</p>
    <template v-if="status">
      <b>{{ status.state }}</b>
      <div>{{ status.ips.join(', ')||'暂无分配地址' }}</div>
      <p class="sub">版本 {{ status.version||'未知' }} · MagicDNS {{ status.magicDns===null?'未知':status.magicDns?'已启用':'关闭' }} · 健康告警 {{ status.healthCount??'未知' }}</p>
      <div v-for="(n,i) in status.nodes" :key="i" class="line">
        <b>{{ n.name||'未知节点' }}</b> <small>{{ n.os }} · {{ n.online===null?'未知':n.online?'在线':'离线' }}</small>
        <div>{{ n.ips.join(', ') }}</div>
        <small>接收 {{ n.rx===null?'未知':formatBytes(n.rx) }} · 发送 {{ n.tx===null?'未知':formatBytes(n.tx) }}{{ n.exitNode?' · 当前出口节点':'' }}</small>
      </div>
      <p class="sub">共 {{ status.total }} 个已知节点，最多显示 256 个。在线状态不代表每个服务均可达。</p>
    </template>
  </div>
</template>
