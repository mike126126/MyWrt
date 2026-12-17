<script setup lang="ts">
import {onMounted,onBeforeUnmount,ref,watch} from 'vue'
import {api} from '@/api'
import {useAuthStore} from '@/stores/auth'
import {ApiError,describeError} from '@/api/errors'
const props=defineProps<{mode:'speed'|'tasks'|'restart'}>()
const auth=useAuthStore()
const host=ref(''),port=ref('5201'),direction=ref<'upload'|'download'>('download'),rate=ref('100')
const ack=ref(false),busy=ref(false),error=ref(''),message=ref(''),allowed=ref(false)
const result=ref<Awaited<ReturnType<typeof api.maintenance.speed>>|null>(null)
const tasks=ref<Awaited<ReturnType<typeof api.maintenance.tasks>>|null>(null)
let active=true
function clear(){result.value=null;tasks.value=null;ack.value=false;allowed.value=false}
watch(()=>auth.canManage,v=>{if(!v)clear()})
async function run(fn:()=>Promise<void>){
  if(!active||busy.value||!auth.canManage||auth.isMockMode)return
  busy.value=true;error.value='';message.value=''
  try{await fn()}catch(e){if(active)error.value=e instanceof ApiError?e.message:describeError(e)}
  finally{if(active)busy.value=false}
}
async function refresh(){
  await run(async()=>{
    if(props.mode==='tasks'){const r=await api.maintenance.tasks();if(active&&auth.canManage)tasks.value=r}
    else if(props.mode==='restart'){const r=await api.maintenance.rebootAllowed();if(active&&auth.canManage)allowed.value=r}
  })
}
function speed(){if(!ack.value)return;void run(async()=>{result.value=null;const r=await api.maintenance.speed(host.value,port.value,direction.value,rate.value);if(active&&auth.canManage)result.value=r})}
function reboot(){
  if(!ack.value||!allowed.value)return
  void run(async()=>{
    ack.value=false;allowed.value=false
    try{await api.maintenance.reboot();if(active)message.value='已发送重启请求。请观察连接恢复及路由器运行时间；尚未确认系统已重启。'}
    catch(e){if(active)message.value='重启请求结果不确定，若连接中断请等待设备恢复，不要重复发送。';throw e}
  })
}
onMounted(()=>{if(props.mode!=='speed')void refresh()})
onBeforeUnmount(()=>{active=false;clear()})
</script>
<template>
  <p v-if="auth.isMockMode" class="sub">仅真实路由器可执行系统维护。</p>
  <template v-else-if="auth.canManage">
    <p v-if="error" class="banner error" role="alert">{{ error }}</p>
    <p v-if="message" class="banner" role="status">{{ message }}</p>
    <template v-if="mode==='speed'">
      <p class="sub">使用已安装的 iperf3 测量路由器至你授权的 iperf3 服务端之间的 TCP 吞吐。单连接、5 秒、指定速率上限；不使用第三方公共测速服务，不等同于手机或所有终端的网速。</p>
      <label>服务端域名或 IPv4<input v-model="host" :disabled="busy" placeholder="iperf.example.com"></label>
      <label>端口<input v-model="port" inputmode="numeric" :disabled="busy"></label>
      <label>方向<select v-model="direction" :disabled="busy"><option value="download">下载（服务端到路由器）</option><option value="upload">上传（路由器到服务端）</option></select></label>
      <label>速率上限（Mbps）<select v-model="rate" :disabled="busy"><option v-for="n in ['10','50','100','200','500','1000']" :key="n" :value="n">{{ n }}</option></select></label>
      <label class="row"><input v-model="ack" type="checkbox" :disabled="busy">我拥有或获授权使用此测速服务器，了解会消耗网络带宽。</label>
      <button class="primary" :disabled="busy||!ack||!host.trim()" @click="speed">{{ busy?'测速中…':'开始单次测速' }}</button>
      <div v-if="result" class="entry">
        <b>接收端实际吞吐 {{ (result.receivedBps/1e6).toFixed(2) }} Mbps</b>
        <div>发送端 {{ (result.sentBps/1e6).toFixed(2) }} Mbps · {{ result.seconds.toFixed(1) }} 秒</div>
        <small>重传 {{ result.retransmits??'未知' }} · 传输 {{ (result.bytes/1e6).toFixed(2) }} MB</small>
        <p class="sub">速率可能受配置上限、链路及服务端限制。延迟请使用 Ping。</p>
      </div>
    </template>
    <template v-else-if="mode==='tasks'">
      <p class="sub">读取路由器 root crontab 实际计划，只展示计划时间，不显示可能包含秘密的命令。不提供任意命令执行接口；编辑及重载使用原生页面。</p>
      <button class="link" :disabled="busy" @click="refresh">{{ busy?'读取中…':'重新读取' }}</button>
      <div v-for="t in tasks??[]" :key="t.line" class="row between line"><small>第 {{ t.line }} 行</small><span>{{ t.schedule }}</span></div>
      <p v-if="tasks&&!tasks.length" class="sub">没有计划任务。</p>
    </template>
    <template v-else>
      <p class="sub">重启会中断路由器网络、代理与管理服务。待确认配置或软件包操作期间拒绝重启；请保存其他会话中的配置。此操作不可自动回滚。</p>
      <label class="row"><input v-model="ack" type="checkbox" :disabled="busy">确认现在重启路由器</label>
      <button class="primary" :disabled="busy||!ack||!allowed" @click="reboot">发送原生重启请求</button>
      <p v-if="!allowed&&!busy" class="sub">重启权限未确认或请求已发起。</p>
    </template>
  </template>
</template>
