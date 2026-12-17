<script setup lang="ts">
import {computed,onMounted,onBeforeUnmount,ref,watch} from 'vue'
import {api} from '@/api'
import {useAuthStore} from '@/stores/auth'
import {ApiError,describeError} from '@/api/errors'
import {formatBytes} from '@/utils/format'
const auth=useAuthStore()
const status=ref<Awaited<ReturnType<typeof api.tailnet.status>>|null>(null)
const busy=ref(false),error=ref(''),message=ref(''),configError=ref('')
const settings=ref<Awaited<ReturnType<typeof api.tailnet.settings>>|null>(null),port=ref(''),mode=ref(''),stdout=ref(false),stderr=ref(false),ack=ref(false)
const pending=ref(api.transaction.currentPending()),now=ref(Date.now()),seconds=computed(()=>Math.max(0,Math.ceil(((pending.value?.deadline??0)-now.value)/1000)))
let active=true,timer:ReturnType<typeof setInterval>|undefined
watch(()=>auth.canManage,v=>{if(!v){ctrl?.abort();status.value=null;settings.value=null;ack.value=false}})
let ctrl:AbortController|null=null
async function load(){
  if(!auth.canManage||auth.isMockMode||busy.value)return
  ctrl?.abort();const c=new AbortController();ctrl=c;busy.value=true;error.value='';status.value=null
  try{const [r,s]=await Promise.allSettled([api.tailnet.status(c.signal),api.tailnet.settings()]);if(!c.signal.aborted&&auth.canManage){if(r.status==='fulfilled')status.value=r.value;else error.value=describeError(r.reason);if(s.status==='fulfilled'){settings.value=s.value;port.value=s.value.port;mode.value=s.value.mode;stdout.value=s.value.stdout;stderr.value=s.value.stderr;configError.value=''}else configError.value=describeError(s.reason)}}
  catch(e){if(!c.signal.aborted)error.value=e instanceof ApiError?e.message:describeError(e)}
  finally{if(!c.signal.aborted)busy.value=false}
}
async function perform(fn:()=>Promise<unknown>,msg:string){
  if(!active||busy.value||!auth.canManage)return
  busy.value=true;configError.value='';message.value=''
  try{await fn();if(active){message.value=msg;ack.value=false}}
  catch(e){if(active)configError.value=e instanceof ApiError?e.message:describeError(e)}
  finally{if(active){busy.value=false;pending.value=api.transaction.currentPending();now.value=Date.now();if(!pending.value&&!configError.value)await load()}}
}
onMounted(()=>{void load();timer=setInterval(()=>{pending.value=api.transaction.currentPending();now.value=Date.now()},1000)})
onBeforeUnmount(()=>{active=false;if(timer)clearInterval(timer);ctrl?.abort();status.value=null;settings.value=null;ack.value=false})
</script>
<template>
  <div class="entry">
    <h3>Tailscale 网络状态</h3>
    <p class="sub">从本机 tailscale status --json 读取实际运行状态及已知节点；不读取认证 URL、密钥、用户资料，不修改 Tailnet 配置。</p>
    <button class="link" :disabled="busy" @click="load">{{ busy?'读取中…':'刷新 Tailnet' }}</button>
    <p v-if="error" class="banner">{{ error }}</p>
    <p v-if="configError" class="banner">{{ configError }}</p><p v-if="message" class="banner">{{ message }}</p>
    <div v-if="pending" class="entry">
      <b>{{ pending.label }}</b><p>确认窗口约 {{ seconds }} 秒</p>
      <button class="primary" :disabled="busy||seconds===0" @click="perform(()=>api.transaction.finish(true),'配置已确认；需要单独重启服务才能应用设置')">确认保留</button>
      <button class="pill" :disabled="busy||seconds===0" @click="perform(()=>api.transaction.finish(false),'已回滚')">回滚</button>
      <button v-if="seconds===0" class="pill" :disabled="busy||now<pending.recoverAfter" @click="perform(()=>api.transaction.cleanup(),'已清理暂存')">清理暂存</button>
    </div>
    <div v-else-if="settings" class="entry">
      <h3>本机服务配置</h3>
      <p class="sub">修改 UDP 监听端口、防火墙模式及日志开关；不改变 Tailnet 账号、路由、密钥或出口节点。先保存并确认，独立重启服务；若通过 Tailscale 管理，可能断开连接。</p>
      <label>UDP 端口<input v-model="port" inputmode="numeric"></label>
      <label>防火墙模式<select v-model="mode"><option value="nftables">nftables</option><option value="iptables">iptables</option></select></label>
      <label class="row"><input v-model="stdout" type="checkbox">标准输出日志</label><label class="row"><input v-model="stderr" type="checkbox">标准错误日志</label>
      <label class="row"><input v-model="ack" type="checkbox">我使用独立于 Tailscale 的备用管理连接</label>
      <button class="primary" :disabled="busy||!ack||!settings.canWrite" @click="perform(()=>api.tailnet.saveSettings(port,mode,stdout,stderr),'临时配置已应用，请核对后确认')">临时保存</button>
      <button class="pill" :disabled="busy||!ack" @click="perform(()=>api.tailnet.restart(),'已执行服务重启并核对运行状态，请检查实际节点连通性')">单独重启服务</button>
    </div>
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
