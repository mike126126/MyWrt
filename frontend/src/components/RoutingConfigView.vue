<script setup lang="ts">
import {computed,onMounted,onBeforeUnmount,ref,watch} from 'vue'
import {api} from '@/api'
import {useAuthStore} from '@/stores/auth'
import {ApiError,describeError} from '@/api/errors'
import type {RoutingMode} from '@/api/routing-config'
const props=defineProps<{mode:RoutingMode}>()
const auth=useAuthStore()
const v6=ref<Awaited<ReturnType<typeof api.routing.ipv6>>|null>(null),wan=ref<Awaited<ReturnType<typeof api.routing.wan>>|null>(null),routes=ref<Awaited<ReturnType<typeof api.routing.routes>>|null>(null),fw=ref<Awaited<ReturnType<typeof api.routing.firewall>>|null>(null)
const lp=ref(''),wp=ref(''),proto=ref(''),address=ref(''),mask=ref(''),gateway=ref(''),target=ref(''),metric=ref('100'),ack=ref(false)
const busy=ref(false),error=ref(''),message=ref('')
const pending=ref(api.transaction.currentPending()),now=ref(Date.now())
const seconds=computed(()=>Math.max(0,Math.ceil(((pending.value?.deadline??0)-now.value)/1000)))
let active=true
let timer:ReturnType<typeof setInterval>|undefined
function clear(){v6.value=null;wan.value=null;routes.value=null;fw.value=null;ack.value=false}
watch(()=>auth.canManage,v=>{if(!v)clear()})
async function refresh(){
  if(!active||!auth.canManage||auth.isMockMode||busy.value)return
  busy.value=true;error.value='';clear()
  try{
    if(props.mode==='ipv6'){const r=await api.routing.ipv6();if(active&&auth.canManage){v6.value=r;lp.value=r.lanPrefix;wp.value=r.wanPrefix}}
    else if(props.mode==='wan'){const r=await api.routing.wan();if(active&&auth.canManage){wan.value=r;proto.value=r.proto;address.value=r.address;mask.value=r.mask;gateway.value=r.gateway}}
    else if(props.mode==='route'){const r=await api.routing.routes();if(active&&auth.canManage)routes.value=r}
    else{const r=await api.routing.firewall();if(active&&auth.canManage)fw.value=r}
  }catch(e){if(active)error.value=e instanceof ApiError?e.message:describeError(e)}
  finally{if(active)busy.value=false}
}
async function perform(fn:()=>Promise<unknown>,msg='临时配置已应用，请验证网络后确认'){
  if(!active||!auth.canManage||auth.isMockMode||busy.value)return
  busy.value=true;error.value='';message.value=''
  try{await fn();if(active){message.value=msg;ack.value=false}}
  catch(e){if(active)error.value=e instanceof ApiError?e.message:describeError(e)}
  finally{if(active){busy.value=false;pending.value=api.transaction.currentPending();now.value=Date.now();if(!pending.value&&!error.value)await refresh()}}
}
onMounted(()=>{void refresh();timer=setInterval(()=>{now.value=Date.now();pending.value=api.transaction.currentPending()},1000)})
onBeforeUnmount(()=>{active=false;if(timer)clearInterval(timer);clear()})
</script>
<template>
  <p v-if="auth.isMockMode" class="sub">仅真实路由器可读取和配置。</p>
  <template v-else-if="auth.canManage">
    <p v-if="error" class="banner error" role="alert">{{ error }}</p>
    <p v-if="message" class="banner" role="status">{{ message }}</p>
    <div v-if="pending" class="entry">
      <b>{{ pending.label }}</b>
      <p>剩余确认约 {{ seconds }} 秒。未确认由原生 rpcd 尝试回滚，请勿重启。</p>
      <div class="row" style="gap:8px;flex-wrap:wrap">
        <button class="primary" :disabled="busy||seconds===0" @click="perform(()=>api.transaction.finish(true),'已确认保留')">确认保留</button>
        <button class="pill" :disabled="busy||seconds===0" @click="perform(()=>api.transaction.finish(false),'已回滚')">立即回滚</button>
        <button v-if="seconds===0" class="pill" :disabled="busy||now<pending.recoverAfter" @click="perform(()=>api.transaction.cleanup(),'已清理暂存')">清理暂存</button>
      </div>
    </div>
    <template v-else>
      <button class="link" :disabled="busy" @click="refresh">{{ busy?'读取中…':'重新读取' }}</button>
      <label v-if="v6||wan||routes||mode==='fastnat'" class="row"><input v-model="ack" type="checkbox">已准备备用管理连接，并了解变更可能影响网络。</label>
      <template v-if="v6">
        <p class="sub">仅调整已有静态 LAN 的 IPv6 分配长度及 DHCPv6 WAN 的请求前缀；不创建接口、不保证 ISP 分配结果。</p>
        <label>LAN 分配长度<select v-model="lp" :disabled="busy||!v6.lanSupported||!v6.canWrite"><option value="">请选择</option><option v-for="n in ['0','48','56','60','64']" :key="n" :value="n">{{ n }}</option></select></label>
        <button class="primary" :disabled="busy||!ack||!lp||!v6.lanSupported||!v6.canWrite" @click="perform(()=>api.routing.setPrefix('lan',lp))">临时应用 LAN 前缀</button>
        <label>WAN6 请求前缀<select v-model="wp" :disabled="busy||!v6.wanSupported||!v6.canWrite"><option value="">请选择</option><option v-for="n in ['auto','no','48','56','60','64']" :key="n" :value="n">{{ n }}</option></select></label>
        <button class="primary" :disabled="busy||!ack||!wp||!v6.wanSupported||!v6.canWrite" @click="perform(()=>api.routing.setPrefix('wan6',wp))">临时应用 WAN6 前缀</button>
      </template>
      <template v-if="wan">
        <p class="sub">仅支持标准 DHCP / 静态 IPv4 WAN；不改物理设备、拨号凭据或非标准接口。切回 DHCP 时原静态字段保留但通常不生效，请核对原生配置。</p>
        <label>协议<select v-model="proto" :disabled="busy||!wan.supported||!wan.canWrite"><option value="dhcp">DHCP</option><option value="static">静态 IPv4</option></select></label>
        <template v-if="proto==='static'">
          <label>IPv4 地址<input v-model="address"></label>
          <label>子网掩码<input v-model="mask"></label>
          <label>上游网关<input v-model="gateway"></label>
        </template>
        <button class="primary" :disabled="busy||!ack||!wan.supported||!wan.canWrite" @click="perform(()=>api.routing.setWan(wan!.proto,proto,address,mask,gateway))">临时应用 WAN 协议</button>
        <p v-if="!wan.supported" class="sub">当前 WAN 不符合专用编辑条件，使用原生管理页面。</p>
      </template>
      <template v-if="routes">
        <p class="sub">仅新增经 LAN 内其他网关转发的 IPv4 静态路由，不允许默认路由、覆盖当前 LAN 或修改其他工具创建的路由。</p>
        <div v-for="r in routes.rows" :key="r.section" class="entry">
          <b>{{ r.target||r.section }}</b><div>{{ r.iface }} · {{ r.gateway }} · metric {{ r.metric||'默认' }}</div>
          <button v-if="r.managed" class="pill" :disabled="busy||!ack||!routes.canWrite" @click="perform(()=>api.routing.route('lan','','','',r.section))">临时移除</button>
        </div>
        <label>目标网段<input v-model="target" placeholder="192.168.10.0/24"></label>
        <label>LAN 内网关<input v-model="gateway" placeholder="192.168.88.2"></label>
        <label>路由 metric<input v-model="metric"></label>
        <button class="primary" :disabled="busy||!ack||!routes.canWrite||!target||!gateway" @click="perform(()=>api.routing.route('lan',target,gateway,metric))">临时新增</button>
      </template>
      <template v-if="fw">
        <template v-if="mode==='fastnat'">
          <p>软件卸载配置：{{ fw.flow||'未明确配置' }} · 硬件卸载：{{ fw.hardware||'未明确配置' }}</p>
          <p class="sub">只支持关闭原生流量卸载，以便核对过滤和代理；开启需验证设备及插件兼容性。</p>
          <button class="primary" :disabled="busy||!ack||!fw.canWrite" @click="perform(()=>api.routing.offload(false))">临时关闭流量卸载</button>
        </template>
        <template v-else-if="mode==='firewall'">
          <div v-for="z in fw.zones" :key="z.section" class="entry"><b>{{ z.name||z.section }}</b><div>{{ z.networks.join(', ') }}</div><small>入站 {{ z.input||'默认' }} · 出站 {{ z.output||'默认' }} · 转发 {{ z.forward||'默认' }} · NAT {{ z.masq||'默认' }}</small></div>
        </template>
        <template v-else>
          <p class="sub">实际 UCI 通信规则配置，最多 300 项，不等同于运行中的 nftables 规则。</p>
          <div v-for="r in fw.rules" :key="r.section" class="entry"><b>{{ r.name||r.section }}</b><div>{{ r.src||'任意' }} → {{ r.dest||'任意' }} · {{ r.proto.join(', ')||'默认' }} · {{ r.port.join(', ')||'任意' }} · {{ r.target||'未知' }}</div><small>{{ r.enabled==='0'?'配置关闭':'未明确关闭' }}</small></div>
        </template>
      </template>
    </template>
  </template>
</template>
