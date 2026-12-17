<script setup lang="ts">
import { computed,onMounted,onBeforeUnmount,ref } from 'vue'
import { api } from '@/api'
import { useAuthStore } from '@/stores/auth'
import { ApiError,describeError } from '@/api/errors'
import type { ConfigMode } from '@/api/network-config'
const props=defineProps<{mode:ConfigMode;deviceMac?:string}>()
const auth=useAuthStore()
const isolation=ref<Awaited<ReturnType<typeof api.configuration.isolation>>|null>(null),isoError=ref(''),isoMac=ref(''),isoAck=ref(false)
const rules=ref<Awaited<ReturnType<typeof api.configuration.restrictions>>|null>(null)
const setting=ref<Awaited<ReturnType<typeof api.configuration.setting>>|null>(null)
const pool=ref<Awaited<ReturnType<typeof api.configuration.pool>>|null>(null)
const ports=ref<Awaited<ReturnType<typeof api.configuration.ports>>|null>(null)
const poolStart=ref(''),poolLimit=ref(''),protocol=ref<'tcp'|'udp'>('tcp'),external=ref(''),internal=ref(''),target=ref(''),exposure=ref(false)
const pending=ref(api.transaction.currentPending())
const busy=ref(false),error=ref(''),message=ref(''),input=ref(''),mac=ref(''),start=ref(''),stop=ref('')
const days=ref([0,1,2,3,4,5,6]),week=['日','一','二','三','四','五','六']
const now=ref(Date.now())
const isRule=computed(()=>props.mode==='black'||props.mode==='mac')
const selectedRules=computed(()=>rules.value?.rules.filter(r=>r.scheduled===(props.mode==='mac')&&(!props.deviceMac||r.mac===props.deviceMac))??[])
const candidates=computed(()=>rules.value?.candidates.filter(c=>(!props.deviceMac||c.mac===props.deviceMac)&&(props.mode==='mac'||!selectedRules.value.some(r=>r.mac===c.mac)))??[])
const seconds=computed(()=>Math.max(0,Math.ceil(((pending.value?.deadline??0)-now.value)/1000)))
let timer:ReturnType<typeof setInterval>|undefined
let active=true
async function refresh(){
  if(!active||!auth.canManage||auth.isMockMode||busy.value)return
  busy.value=true;error.value=''
  try{
    if(isRule.value){const r=await api.configuration.restrictions();if(active&&auth.canManage){rules.value=r;mac.value=candidates.value[0]?.mac??''}if(props.mode==='black'){try{const g=await api.configuration.isolation();if(active&&auth.canManage){isolation.value=g;isoMac.value=g.candidates.find(d=>!props.deviceMac||d.mac===props.deviceMac)?.mac??'';isoError.value=''}}catch(e){if(active){isolation.value=null;isoError.value=describeError(e)}}}}
    else if(props.mode==='pool'){const r=await api.configuration.pool();if(active&&auth.canManage){pool.value=r;poolStart.value=r.start;poolLimit.value=r.limit}}
    else if(props.mode==='ports'){const r=await api.configuration.ports();if(active&&auth.canManage){ports.value=r;target.value=r.candidates[0]?.ip??''}}
    else {const r=await api.configuration.setting(props.mode as 'wan'|'dhcp'|'hostname');if(active&&auth.canManage){setting.value=r;input.value=r.value}}
    if(active)pending.value=api.transaction.currentPending()
  }catch(e){if(active)error.value=e instanceof ApiError?e.message:describeError(e)}
  finally{if(active)busy.value=false}
}
async function execute(fn:()=>Promise<unknown>,status:string){
  if(busy.value||!active||!auth.canManage||auth.isMockMode)return
  busy.value=true;error.value='';message.value=''
  try{await fn();if(active){message.value=status;isoAck.value=false}}
  catch(e){if(active)error.value=(e instanceof ApiError?e.message:describeError(e))+'。结果不明确时不要重复写入。'}
  finally{if(active){busy.value=false;pending.value=api.transaction.currentPending();now.value=Date.now();if(!pending.value&&!error.value)await refresh()}}
}
function addRule(){void execute(()=>api.configuration.restrict(mac.value,props.mode==='mac'?start.value:'',props.mode==='mac'?stop.value:'',false,days.value),'临时规则已应用，核对后确认。')}
function removeRule(r:NonNullable<typeof rules.value>['rules'][number]){void execute(()=>api.configuration.restrict(r.mac,r.start,r.stop,true,r.days,r.section),'临时移除已应用，核对后确认。')}
function save(){void execute(()=>api.configuration.setSetting(props.mode as 'wan'|'dhcp'|'hostname',input.value.trim()),'临时配置已应用，核对后确认。')}
function savePool(){void execute(()=>api.configuration.setPool(String(poolStart.value).trim(),String(poolLimit.value).trim()),'临时地址池已应用，核对后确认。')}
function saveForward(){if(exposure.value)void execute(()=>api.configuration.setForward(protocol.value,Number(external.value),target.value,Number(internal.value)),'临时转发已应用；请核对目标服务和访问范围。')}
function removeForward(r:NonNullable<typeof ports.value>['entries'][number]){void execute(()=>api.configuration.setForward(r.proto as 'tcp'|'udp',Number(r.external),r.ip,Number(r.internal),true),'临时移除转发已应用，核对后确认。')}
onMounted(()=>{void refresh();timer=setInterval(()=>{now.value=Date.now();pending.value=api.transaction.currentPending()},1000)})
onBeforeUnmount(()=>{active=false;if(timer)clearInterval(timer);rules.value=null;isolation.value=null;setting.value=null;pool.value=null;ports.value=null})
</script>
<template>
  <p v-if="auth.isMockMode" class="sub">仅在真实路由器模式可配置。</p>
  <template v-else-if="auth.canManage">
    <p v-if="error" class="banner error" role="alert">{{ error }}</p>
    <p v-if="message" class="banner" role="status">{{ message }}</p>
    <div v-if="pending" class="entry">
      <strong>{{ pending.label }}</strong>
      <p>临时配置 · 剩余确认约 {{ seconds }} 秒。未确认时原生 rpcd 将尝试回滚，请勿断电或重启服务。</p>
      <div class="row" style="flex-wrap:wrap;gap:8px">
        <button class="primary" :disabled="busy||seconds===0" @click="execute(()=>api.transaction.finish(true),'已确认配置')">确认保留</button>
        <button class="pill" :disabled="busy||seconds===0" @click="execute(()=>api.transaction.finish(false),'已回滚，请核对')">立即回滚</button>
        <button v-if="seconds===0" class="pill" :disabled="busy||now<pending.recoverAfter" @click="execute(()=>api.transaction.cleanup(),'已清理暂存，请核对')">清理本次暂存</button>
      </div>
    </div>
    <template v-else>
      <button class="link" :disabled="busy" @click="refresh">{{ busy?'处理中…':'重新读取' }}</button>
      <template v-if="mode==='black'">
        <div class="entry">
          <h3>强制网关隔离（firewall4）</h3>
          <p class="sub">在透明代理、路由及连接跟踪之前丢弃选定 LAN MAC 发往网关的 IPv4/IPv6 流量，包括路由器管理、DNS 和 DHCP；不阻断同一交换网络内的二层直连，也不能覆盖 MAC 更换、其他网关或独立硬件转发。需关闭流量卸载并使用另一台管理设备。</p>
          <p v-if="isoError" class="sub">{{ isoError }}</p>
          <template v-if="isolation">
            <div v-for="r in isolation.rows.filter(v=>!deviceMac||v.mac===deviceMac)" :key="r.section" class="entry"><b>{{ r.mac }}</b><div>{{ r.device }} · {{ r.valid&&r.present?'规则文件已核对且内核链存在':'运行状态未确认' }}</div><button class="pill" :disabled="busy||!isolation.canWrite||!isoAck" @click="execute(()=>api.configuration.setIsolation(r.mac,r.device,true),'临时解除隔离，请验证后确认')">临时解除</button></div>
            <label class="row"><input v-model="isoAck" type="checkbox">确认已准备另一台管理设备，并允许选定设备失去网关访问</label>
            <template v-if="isolation.safe&&isolation.canWrite"><label>设备<select v-model="isoMac"><option v-for="d in isolation.candidates.filter(v=>(!deviceMac||v.mac===deviceMac)&&!isolation?.rows.some(r=>r.mac===v.mac))" :key="d.mac" :value="d.mac">{{ d.name||d.mac }} · {{ d.ip }}</option></select></label><button class="primary" :disabled="busy||!isoAck||!isoMac" @click="execute(()=>api.configuration.setIsolation(isoMac,isolation!.device),'临时网关隔离，请使用另一台设备核对后确认')">临时强制隔离</button></template>
            <p v-else class="sub">当前 firewall4、接口、流量卸载或权限不符合启用条件。</p>
          </template>
        </div>
      </template>
      <template v-if="isRule&&rules">
        <p class="sub">仅限制标准 LAN → WAN 转发的新连接，不阻断路由器管理、局域网或已有连接。代理、VPN、其他区域、提前放行规则或 MAC 随机化可能绕过，不能保证全面禁网。</p>
        <p v-if="mode==='mac'" class="sub">时段为 UTC，可选择星期，每台设备最多 14 个同日时间段。不同时间段独立生效，仍须验证实际网络效果。</p>
        <div v-for="r in selectedRules" :key="r.section" class="entry">
          <div>{{ r.mac }} <small v-if="r.scheduled">{{ r.start }}–{{ r.stop }} UTC · {{ r.days.map(d=>'周'+week[d]).join('、') }}</small></div>
          <small>MyWrt 配置规则存在，实际生效仍需验证</small>
          <button class="pill" :disabled="busy||!rules.canWrite||!rules.supported" @click="removeRule(r)">临时移除</button>
        </div>
        <p v-if="!selectedRules.length" class="sub">暂无 MyWrt 对应规则。</p>
        <template v-if="rules.supported&&rules.canWrite">
          <select v-model="mac" aria-label="选择限制设备" :disabled="busy">
            <option v-for="d in candidates" :key="d.mac" :value="d.mac">{{ d.name||d.mac }} · {{ d.ip }}</option>
          </select>
          <template v-if="mode==='mac'">
            <div class="row" style="flex-wrap:wrap"><label v-for="(day,i) in week" :key="i"><input v-model="days" type="checkbox" :value="i" :disabled="busy">周{{ day }}</label></div>
            <label>开始（UTC）<input v-model="start" type="time"></label>
            <label>结束（UTC）<input v-model="stop" type="time"></label>
          </template>
          <button class="primary" :disabled="busy||!mac||(mode==='mac'&&(!days.length||!start||!stop||start>=stop))" @click="addRule">临时应用 WAN 转发限制</button>
        </template>
        <p v-else class="sub">非标准防火墙区域或账号无写权限，仅可查看。</p>
      </template>
      <template v-else-if="mode==='pool'&&pool">
        <p class="sub">当前 LAN {{ pool.subnet?.address??'未知' }}/{{ pool.subnet?.prefix??'?' }}。以网络地址为起点设置 DHCP 池偏移和地址数量；不修改路由器 LAN IP，不允许排除现有租约或覆盖网关。</p>
        <label>起始偏移<input v-model="poolStart" type="number" min="1" :disabled="busy||!pool.canWrite||!pool.supported"></label>
        <label>地址数量<input v-model="poolLimit" type="number" min="1" max="4096" :disabled="busy||!pool.canWrite||!pool.supported"></label>
        <button class="primary" :disabled="busy||!pool.canWrite||!pool.supported||!poolStart||!poolLimit" @click="savePool">临时应用地址池</button>
        <p v-if="!pool.supported" class="sub">当前 LAN 或 DHCP 结构不支持专用地址池编辑。</p>
      </template>
      <template v-else-if="mode==='ports'&&ports">
        <p class="sub">端口转发可能把内网服务暴露到外网。仅支持标准 WAN→LAN IPv4 单端口 TCP/UDP 转发；不自动开放路由器管理端口，不覆盖其他规则。</p>
        <div v-for="r in ports.entries" :key="r.section" class="entry">
          <strong>{{ r.name }}</strong>
          <div>{{ r.proto }} · WAN:{{ r.external }} → {{ r.ip||'未知' }}:{{ r.internal }}</div>
          <button v-if="r.managed" class="pill" :disabled="busy||!ports.canWrite||!ports.supported" @click="removeForward(r)">临时移除</button>
          <small v-else>原生规则（只读）</small>
        </div>
        <p v-if="!ports.entries.length" class="sub">未配置端口转发。</p>
        <template v-if="ports.supported&&ports.canWrite">
          <label>协议<select v-model="protocol"><option value="tcp">TCP</option><option value="udp">UDP</option></select></label>
          <label>外部端口（1024–65535）<input v-model="external" type="number" min="1024" max="65535"></label>
          <label>目标设备<select v-model="target"><option v-for="d in ports.candidates" :key="d.mac" :value="d.ip">{{ d.name||d.mac }} · {{ d.ip }}</option></select></label>
          <label>目标端口<input v-model="internal" type="number" min="1" max="65535"></label>
          <label class="row"><input v-model="exposure" type="checkbox">我确认目标服务需要对 WAN 暴露，并已设置服务认证及安全防护。</label>
          <button class="primary" :disabled="busy||!exposure||!target||!external||!internal" @click="saveForward">临时应用端口转发</button>
        </template>
        <p v-else class="sub">当前账号权限或网络结构不支持专用编辑。</p>
      </template>
      <template v-else-if="!isRule&&setting">
        <p v-if="mode==='wan'" class="sub">仅修改 DHCP WAN 的 IPv4 DNS；不修改 LAN、IPv6、Nikki 或其他插件 DNS。当前自动 DNS：{{ setting.peerDns?'启用':'关闭' }}。</p>
        <p v-if="mode==='dhcp'" class="sub">只修改 LAN DHCP 租期，不改变地址池、路由器 IP 或现有租约。</p>
        <p v-if="mode==='hostname'" class="sub">只修改系统主机名，不修改时区、域名绑定或账号。</p>
        <label>{{ mode==='wan'?'IPv4 DNS（逗号分隔）':mode==='dhcp'?'DHCP 租期，如 12h':'主机名' }}
          <input v-model="input" :disabled="busy||!setting.canWrite||!setting.supported">
        </label>
        <button class="primary" :disabled="busy||!setting.canWrite||!setting.supported||!input.trim()" @click="save">临时应用配置</button>
        <button v-if="mode==='wan'" class="pill" :disabled="busy||!setting.canWrite||!setting.supported" @click="execute(()=>api.configuration.resetWanDns(),'临时恢复自动 DNS 已应用，核对后确认。')">恢复默认自动 DNS</button>
      </template>
    </template>
  </template>
</template>
