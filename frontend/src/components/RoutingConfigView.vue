<script setup lang="ts">
import {computed,onMounted,onBeforeUnmount,ref,watch} from 'vue'
import {api} from '@/api'
import {useAuthStore} from '@/stores/auth'
import {ApiError,describeError} from '@/api/errors'
import type {RoutingMode} from '@/api/routing-config'
const props=defineProps<{mode:RoutingMode}>()
const auth=useAuthStore()
const v6=ref<Awaited<ReturnType<typeof api.routing.ipv6>>|null>(null),wan=ref<Awaited<ReturnType<typeof api.routing.wan>>|null>(null),routes=ref<Awaited<ReturnType<typeof api.routing.routes>>|null>(null),fw=ref<Awaited<ReturnType<typeof api.routing.firewall>>|null>(null)
const lan=ref<Awaited<ReturnType<typeof api.routing.lan>>|null>(null),lanPrefix=ref(24),pppUser=ref(''),pppPass=ref('')
const migration=ref<Awaited<ReturnType<typeof api.routing.lanMigrationCheck>>|null>(null),migrationPrefix=ref(24),checkedAddress=ref(''),checkedPrefix=ref(0)
const v6Address=ref(''),v6Peer=ref(true),v6Dns=ref('')
const lp=ref(''),wp=ref(''),proto=ref(''),address=ref(''),mask=ref(''),gateway=ref(''),target=ref(''),metric=ref('100'),ack=ref(false)
const aclCandidates=ref<Awaited<ReturnType<typeof api.routing.aclCandidates>>>([]),aclMac=ref(''),aclProto=ref('tcp'),aclPort=ref('')
const busy=ref(false),error=ref(''),message=ref('')
const pending=ref(api.transaction.currentPending()),now=ref(Date.now())
const seconds=computed(()=>Math.max(0,Math.ceil(((pending.value?.deadline??0)-now.value)/1000)))
let active=true
let timer:ReturnType<typeof setInterval>|undefined
function clear(){aclCandidates.value=[];aclMac.value='';lan.value=null;migration.value=null;pppUser.value='';pppPass.value='';v6.value=null;wan.value=null;routes.value=null;fw.value=null;ack.value=false}
watch(()=>auth.canManage,v=>{if(!v)clear()})
async function refresh(){
  if(!active||!auth.canManage||auth.isMockMode||busy.value)return
  busy.value=true;error.value='';clear()
  try{
    if(props.mode==='ipv6'){const r=await api.routing.ipv6();if(active&&auth.canManage){v6.value=r;lp.value=r.lanPrefix;wp.value=r.wanPrefix;v6Address.value=r.wanAddress;v6Peer.value=r.wanPeerDns!=='0';v6Dns.value=r.wanDns.join(' ')}}
    else if(props.mode==='wan'){const r=await api.routing.wan();if(active&&auth.canManage){wan.value=r;proto.value=r.proto;address.value=r.address;mask.value=r.mask;gateway.value=r.gateway}}
    else if(props.mode==='lan'){const r=await api.routing.lan();if(active&&auth.canManage){lan.value=r;address.value=r.address;lanPrefix.value=r.prefix;migrationPrefix.value=r.prefix}}
    else if(props.mode==='route'){const r=await api.routing.routes();if(active&&auth.canManage)routes.value=r}
    else{const r=await api.routing.firewall();if(active&&auth.canManage)fw.value=r;if(props.mode==='acl'){const a=await api.routing.aclCandidates();if(active&&auth.canManage)aclCandidates.value=a}}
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
async function checkMigration(){if(busy.value||!auth.canManage)return;busy.value=true;error.value='';migration.value=null;try{const r=await api.routing.lanMigrationCheck(address.value,migrationPrefix.value);if(active&&auth.canManage){migration.value=r;checkedAddress.value=address.value;checkedPrefix.value=migrationPrefix.value}}catch(e){if(active)error.value=e instanceof ApiError?e.message:describeError(e)}finally{if(active)busy.value=false}}
function saveWan(){const u=pppUser.value,p=pppPass.value;pppUser.value='';pppPass.value='';void perform(()=>api.routing.setWan(wan.value!.proto,proto.value,address.value,mask.value,gateway.value,u,p))}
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
      <label v-if="v6||wan||lan||routes||mode==='fastnat'||mode==='acl'||mode==='firewall'" class="row"><input v-model="ack" type="checkbox">已准备备用管理连接，并了解变更可能影响网络。</label>
      <template v-if="v6">
        <p class="sub">仅调整已有静态 LAN 的 IPv6 分配长度及 DHCPv6 WAN 的请求前缀；同时支持标准 DHCPv6 地址请求与 IPv6 DNS，不创建接口、不保证 ISP 分配结果。</p>
        <label>LAN 分配长度<select v-model="lp" :disabled="busy||!v6.lanSupported||!v6.canWrite"><option value="">请选择</option><option v-for="n in ['0','48','56','60','64']" :key="n" :value="n">{{ n }}</option></select></label>
        <button class="primary" :disabled="busy||!ack||!lp||!v6.lanSupported||!v6.canWrite" @click="perform(()=>api.routing.setPrefix('lan',lp))">临时应用 LAN 前缀</button>
        <label>WAN6 请求前缀<select v-model="wp" :disabled="busy||!v6.wanSupported||!v6.canWrite"><option value="">请选择</option><option v-for="n in ['auto','no','48','56','60','64']" :key="n" :value="n">{{ n }}</option></select></label>
        <button class="primary" :disabled="busy||!ack||!wp||!v6.wanSupported||!v6.canWrite" @click="perform(()=>api.routing.setPrefix('wan6',wp))">临时应用 WAN6 前缀</button>
        <label>WAN6 地址请求<select v-model="v6Address" :disabled="busy||!v6.wanSupported"><option value="">请选择</option><option value="try">尝试请求</option><option value="force">强制请求</option><option value="none">不请求地址</option></select></label><button class="pill" :disabled="busy||!ack||!v6.canWrite||!v6.wanSupported||!v6Address" @click="perform(()=>api.routing.setV6Address(v6Address))">临时应用地址请求</button>
        <template v-if="v6.dnsSupported"><label class="row"><input v-model="v6Peer" type="checkbox">使用上游 DNS</label><label>自定义 IPv6 DNS（空格分隔）<textarea v-model="v6Dns" :disabled="busy"></textarea></label><button class="pill" :disabled="busy||!ack||!v6.canWrite" @click="perform(()=>api.routing.setV6Dns(v6Peer,v6Dns))">临时应用 DNS</button></template>
      </template>
      <template v-if="wan">
        <p class="sub">支持标准 DHCP、静态 IPv4 及已安装 PPPoE 的 WAN；不改变物理设备。切换协议保留原其他字段，旧凭据不回显。</p>
        <label>协议<select v-model="proto" :disabled="busy||!wan.supported||!wan.canWrite"><option value="dhcp">DHCP</option><option value="static">静态 IPv4</option><option v-if="wan.pppoe||wan.proto==='pppoe'" value="pppoe">PPPoE</option></select></label>
        <template v-if="proto==='static'">
          <label>IPv4 地址<input v-model="address"></label>
          <label>子网掩码<input v-model="mask"></label>
          <label>上游网关<input v-model="gateway"></label>
        </template>
        <template v-if="proto==='pppoe'"><label>拨号账号<input v-model="pppUser" autocomplete="off"></label><label>新拨号密码<input v-model="pppPass" type="password" autocomplete="new-password"></label></template>
        <button class="primary" :disabled="busy||!ack||!wan.supported||!wan.canWrite||(proto==='pppoe'&&(!wan.pppoe||!pppUser||!pppPass))" @click="saveWan">临时应用 WAN 协议</button>
        <p v-if="!wan.supported" class="sub">当前 WAN 不符合专用编辑条件，使用原生管理页面。</p>
      </template>
      <template v-if="lan">
        <p class="sub">仅允许在原子网内修改管理 IP，避开 DHCP 地址池、静态保留及已知设备。必须从不会随本次操作改变的管理入口确认；若失联等待原生回滚。简单无依赖的私有网段迁移可在下方预检后应用；可迁移明确识别的 MyWrt 静态保留及其端口转发；复杂拓扑与代理插件使用原生迁移。</p>
        <label>管理 IPv4<input v-model="address"></label>
        <p>当前前缀 /{{ lan.prefix }}</p>
        <label>迁移预检前缀<input v-model.number="migrationPrefix" type="number" min="16" max="30" :disabled="busy"></label>
        <button class="pill" :disabled="busy||!address" @click="checkMigration">检查目标子网（只读）</button>
        <div v-if="migration" class="entry"><b>{{ migration.subnet }}</b><div>冲突或无法核对的接口：{{ migration.conflicting.join(', ')||'未发现' }}</div><div>静态保留 {{ migration.reservations }} · 路由 {{ migration.routes }} · 当前租约 {{ migration.leases }}</div><div>原 DHCP 地址池偏移：{{ migration.poolFits?'适配目标范围':'不适配' }}</div><p class="sub">已知依赖：{{ migration.dependencies.join(', ')||'未发现' }}</p><div v-for="c in migration.changes" :key="c.section" class="line"><b>{{ c.section }}</b><div>{{ c.before }} → {{ c.after }}</div></div><p v-for="b in migration.blockers" :key="b" class="sub">{{ b }}</p><p class="sub">迁移会使旧租约及静态客户端失效，请提前备份并准备终端重新获取地址。未知外部依赖需管理员核对。</p><button v-if="migration.canApply" class="primary" :disabled="busy||!ack||checkedAddress!==address||checkedPrefix!==migrationPrefix" @click="perform(()=>api.routing.migrateLan(lan!.address,lan!.prefix,address,migrationPrefix,migration!.changes),'临时迁移 LAN，请从不变接口核对并确认')">临时迁移目标网段</button></div>
        <button class="primary" :disabled="busy||!ack||!lan.canWrite||address===lan.address||migrationPrefix!==lan.prefix" @click="perform(()=>api.routing.setLan(lan!.address,lan!.prefix,address,lanPrefix))">临时应用管理地址</button>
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
          <div v-for="z in fw.zones" :key="z.section" class="entry"><b>{{ z.name||z.section }}</b><div>{{ z.networks.join(', ') }}</div><small>入站 {{ z.input||'默认' }} · 出站 {{ z.output||'默认' }} · 转发 {{ z.forward||'默认' }} · NAT {{ z.masq||'默认' }}</small><div v-if="fw.canZone&&z.canForward" class="row"><button v-if="z.forward!=='REJECT'" class="pill" :disabled="busy||!ack" @click="perform(()=>api.routing.setZoneForward(z.section,z.forward,'REJECT'))">默认转发拒绝</button><button v-if="z.forward!=='DROP'" class="pill" :disabled="busy||!ack" @click="perform(()=>api.routing.setZoneForward(z.section,z.forward,'DROP'))">默认转发丢弃</button></div></div><p class="sub">只调整标准 LAN/guest 区域的默认转发至拒绝或丢弃，不改变入站、出站、NAT 和明确放行规则；不等同于全面隔离。</p>
        </template>
        <template v-else>
          <p class="sub">实际 UCI 通信规则配置，最多 300 项，不等同于运行中的 nftables 规则。</p>
          <div v-for="r in fw.rules" :key="r.section" class="entry"><b>{{ r.name||r.section }}</b><div>{{ r.src||'任意' }} → {{ r.dest||'任意' }} · {{ r.proto.join(', ')||'默认' }} · {{ r.port.join(', ')||'任意' }} · {{ r.target||'未知' }}</div><small>{{ r.enabled==='0'?'配置关闭':'未明确关闭' }}</small><button v-if="r.canToggle" class="pill" :disabled="busy||!ack||!fw.canWrite" @click="perform(()=>api.routing.setRuleEnabled(r.section,r.enabled,r.enabled==='0'))">{{ r.enabled==='0'?'启用':'停用' }}</button><button v-if="r.managed" class="pill" :disabled="busy||!ack||!fw.canRules" @click="perform(()=>api.routing.restrictPort(r.mac,r.proto[0]!,r.port[0]!,true))">临时移除</button></div>
          <div v-if="fw.canRules" class="entry">
            <p class="sub">只新增标准 LAN→WAN 的指定设备 TCP/UDP 目的端口拒绝规则，不改变管理服务或其他规则；已有放行和代理可能绕过。</p>
            <label>设备<select v-model="aclMac"><option value="">请选择</option><option v-for="d in aclCandidates" :key="d.mac" :value="d.mac">{{ d.name||d.mac }} · {{ d.ip }}</option></select></label>
            <label>协议<select v-model="aclProto"><option value="tcp">TCP</option><option value="udp">UDP</option></select></label>
            <label>目的端口<input v-model="aclPort" inputmode="numeric"></label>
            <button class="primary" :disabled="busy||!ack||!aclMac||!aclPort" @click="perform(()=>api.routing.restrictPort(aclMac,aclProto,aclPort))">临时新增拒绝规则</button>
          </div>
        </template>
      </template>
    </template>
  </template>
</template>
