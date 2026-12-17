<script setup lang="ts">
import { computed,onBeforeUnmount,onMounted,ref } from 'vue'
import {useAuthStore} from '@/stores/auth'
import { api } from '@/api'
import type { DiscoveredApplication } from '@/types/models'
import { ApiError,describeError } from '@/api/errors'
import type {PluginSummary,PluginAccessRow,NikkiSwitch,NikkiMixin} from '@/api/plugin-config'
import { safeNativePluginPath } from '@/features/native-compat'
import TailnetStatusView from './TailnetStatusView.vue'
import NikkiProfilesView from './NikkiProfilesView.vue'
const props=defineProps<{app:DiscoveredApplication}>()
const rows=ref<Awaited<ReturnType<typeof api.applications.serviceStatus>>>([]),loading=ref(false),error=ref('')
const config=ref<PluginSummary|null>(null),configError=ref('')
const auth=useAuthStore()
const adding=ref(false),candidate=ref(''),candidates=ref<Awaited<ReturnType<typeof api.pluginConfig.nikkiCandidates>>>([]),ack=ref(false)
const globalEdit=ref<NikkiSwitch|null>(null),priority=ref<PluginAccessRow|null>(null)
const mixinKey=ref<keyof NikkiMixin>('mode'),mixinValue=ref(''),mixinAck=ref(false)
const mixinChoices:Record<keyof NikkiMixin,string[]>={mode:['rule','global','direct'],log_level:['silent','error','warning','info','debug'],dns_mode:['fake-ip','redir-host'],dns_ipv6:['0','1'],ipv6:['0','1'],selection_cache:['0','1']}
const selected=ref<PluginAccessRow|null>(null),dns=ref(false),proxy=ref(false),busy=ref(false),message=ref('')
const pending=ref(api.transaction.currentPending()),now=ref(Date.now())
const seconds=computed(()=>Math.max(0,Math.ceil(((pending.value?.deadline??0)-now.value)/1000)))
let timer:ReturnType<typeof setInterval>|undefined
let active=true
function edit(r:PluginAccessRow){
  if(!r.editable||r.dns===null||r.proxy===null||!config.value?.canEdit||pending.value)return
  selected.value=r;dns.value=r.dns;proxy.value=r.proxy
}
async function perform(fn:()=>Promise<unknown>,msg:string){
  if(!active||busy.value||loading.value||!auth.canManage||auth.isMockMode)return
  busy.value=true;configError.value='';message.value=''
  try{await fn();if(active){message.value=msg;selected.value=null;globalEdit.value=null;priority.value=null;mixinAck.value=false;ack.value=false}}
  catch(e){if(active)configError.value=e instanceof ApiError?e.message:describeError(e)}
  finally{if(active){busy.value=false;pending.value=api.transaction.currentPending();now.value=Date.now();if(!pending.value&&!configError.value)await refresh()}}
}
async function beginAdd(){
  if(busy.value||loading.value||pending.value||!config.value?.canAddRemove)return
  selected.value=null;adding.value=true;ack.value=false;dns.value=true;proxy.value=true;candidate.value=''
  try{candidates.value=await api.pluginConfig.nikkiCandidates();if(!active)candidates.value=[]}catch(e){configError.value=e instanceof ApiError?e.message:describeError(e)}
}
function saveAdd(){
  if(!adding.value||!ack.value||!candidate.value)return
  const mac=candidate.value
  void perform(()=>api.pluginConfig.addNikkiRule(mac,dns.value,proxy.value),'已临时追加规则，请验证实际 DNS 与代理后确认。')
  adding.value=false
}
function save(){
  const r=selected.value
  if(!r||r.dns===null||r.proxy===null||!r.macs[0])return
  void perform(()=>api.pluginConfig.setNikkiRule(r.section,r.macs[0]!,r.dns!,r.proxy!,dns.value,proxy.value),'临时配置已应用，请在目标设备验证网络和 DNS 后确认。')
}
let ctrl:AbortController|null=null
const fmt=(v:boolean|string|null)=>v===null?'未知':v===true?'启用':v===false?'关闭':v
async function refresh(){
  if(busy.value||!active||!auth.canManage||auth.isMockMode)return
  selected.value=null;globalEdit.value=null;priority.value=null;mixinAck.value=false;mixinValue.value='';adding.value=false;ack.value=false;candidates.value=[]
  ctrl?.abort();const c=new AbortController();ctrl=c;loading.value=true;error.value='';configError.value='';config.value=null
  try{
    const [service,settings]=await Promise.allSettled([api.applications.serviceStatus(props.app.initScripts??[],c.signal),api.pluginConfig.read(props.app.id,c.signal)])
    if(c.signal.aborted)return
    if(service.status==='fulfilled')rows.value=service.value
    else error.value=describeError(service.reason)
    if(settings.status==='fulfilled')config.value=settings.value
    else configError.value=settings.reason instanceof ApiError?settings.reason.message:describeError(settings.reason)
  }finally{if(!c.signal.aborted)loading.value=false}
}
onMounted(()=>{void refresh();timer=setInterval(()=>{now.value=Date.now();pending.value=api.transaction.currentPending()},1000)})
onBeforeUnmount(()=>{active=false;if(timer)clearInterval(timer);ctrl?.abort();config.value=null;rows.value=[];selected.value=null})
</script>
<template>
  <p class="context">{{ app.description }}</p>
  <div class="row between line"><small>软件包</small><span>{{ app.packageName }}</span></div>
  <div class="row between line"><small>版本</small><span>{{ app.version??'未知' }}</span></div>
  <div class="row between line"><small>原生菜单</small><span>{{ safeNativePluginPath(app.luciPath)?'已检测':'未检测' }}</span></div>
  <div class="row between line"><small>初始化脚本状态</small><span>{{ app.running===null?'未知':app.running?'运行中':'未运行' }}</span></div>
  <button class="link" :disabled="loading||busy" @click="refresh">{{ loading?'读取中…':'刷新服务状态' }}</button>
  <p v-if="error" class="banner error">{{ error }}</p>
  <div v-for="row in rows" :key="row.name" class="row between line"><small>{{ row.name }}</small><span>{{ row.state==='running'?'运行中':row.state==='stopped'?'未运行':'未知 / 无权限' }} · {{ row.instances??'—' }} 实例</span></div>
  <p v-if="!rows.length&&!loading" class="sub">未取得可确认的 procd 实例信息，不推断服务状态。</p>
  <p class="sub">服务状态不代表代理可用、过滤规则生效或 VPN 节点在线。完整插件配置仍由其原生管理页面负责。</p>
  <p v-if="configError" class="banner error" role="alert">{{ configError }}</p>
  <p v-if="message" class="banner" role="status">{{ message }}</p>
  <div v-if="pending" class="entry">
    <b>{{ pending.label }}</b>
    <p>临时配置 · 剩余确认约 {{ seconds }} 秒。未确认时原生 rpcd 尝试回滚，请勿重启或执行其他管理操作。</p>
    <div class="row" style="gap:8px;flex-wrap:wrap">
      <button class="primary" :disabled="busy||loading||seconds===0" @click="perform(()=>api.transaction.finish(true),'路由器已确认保留')">确认保留</button>
      <button class="pill" :disabled="busy||loading||seconds===0" @click="perform(()=>api.transaction.finish(false),'路由器已返回回滚成功')">立即回滚</button>
      <button v-if="seconds===0" class="pill" :disabled="busy||loading||now<pending.recoverAfter" @click="perform(()=>api.transaction.cleanup(),'已清理暂存')">清理暂存</button>
    </div>
  </div>
  <div v-if="config" class="entry">
    <h3>{{ config.kind==='nikki'?'Nikki 代理与 DNS 配置':config.kind==='tailscale'?'Tailscale 服务配置':'FWX / OpenAppFilter 配置' }}</h3>
    <p class="sub">以下是实际 UCI 配置值，不是运行效果。未知版本或无权限不推断。</p>
    <div v-for="f in config.flags" :key="f.label" class="row between line"><small>{{ f.label }}</small><b>{{ fmt(f.value) }}</b></div>
    <p v-if="config.kind==='tailscale'" class="sub">仅显示标准 OpenWrt 软件包配置，不读取 state 文件或认证密钥。</p>
    <template v-if="config.kind==='nikki'">
      <h3>全局代理与 DNS 接管</h3>
      <p class="sub">只修改明确保存的标准开关；可能影响所有设备。必须使用备用管理连接并检查实际网络，再确认保留。</p>
      <div v-for="s in config.globalSwitches??[]" :key="s.key" class="row between line"><small>{{ s.key }}</small><button class="pill" :disabled="busy||loading||!!pending||!config.canEdit" @click="globalEdit=s;selected=null;adding=false;ack=false">{{ s.enabled?'关闭':'开启' }}</button></div>
      <div v-if="globalEdit&&!pending" class="entry">
        <b>{{ globalEdit.key }}：{{ globalEdit.enabled?'关闭':'开启' }}</b>
        <label class="row"><input v-model="ack" type="checkbox">确认全局影响，已准备备用管理连接</label>
        <button class="primary" :disabled="busy||!ack" @click="perform(()=>api.pluginConfig.setNikkiSwitch(globalEdit!.key,globalEdit!.enabled,!globalEdit!.enabled),'临时应用，请核对 DNS 与代理后确认')">临时应用</button>
        <button class="pill" :disabled="busy" @click="globalEdit=null;ack=false">取消</button>
      </div>
      <div v-if="config.mixin&&!pending" class="entry">
        <h3>标准混入选项</h3>
        <div v-for="(value,k) in config.mixin" :key="k" class="row between line"><small>{{ k }}</small><span>{{ value||'未识别' }}</span></div>
        <label>设置项<select v-model="mixinKey" @change="mixinValue='';mixinAck=false"><option v-for="(_,k) in mixinChoices" :key="k" :value="k">{{ k }}</option></select></label>
        <label>新值<select v-model="mixinValue"><option value="">选择</option><option v-for="v in mixinChoices[mixinKey]" :key="v">{{ v }}</option></select></label>
        <label class="row"><input v-model="mixinAck" type="checkbox">确认代理/DNS 变更并准备备用管理连接</label>
        <button class="primary" :disabled="busy||loading||!config.canEdit||!mixinAck||!config.mixin[mixinKey]||!mixinValue||mixinValue===config.mixin[mixinKey]" @click="perform(()=>api.pluginConfig.setMixin(mixinKey,config!.mixin![mixinKey],mixinValue),'临时应用混入配置，请实际验证后确认')">临时应用</button>
      </div>
      <h3>LAN 访问控制规则（配置顺序）</h3>
      <p class="sub">代理关闭不代表设备禁网。支持单 MAC 开关编辑、追加 MyWrt 规则及移除 MyWrt 规则。支持明确提升单 MAC 规则到首个 LAN 规则之前；前置规则优先，提升可能改变既有策略。</p>
      <div v-for="(r,i) in config.rules" :key="r.section" class="entry">
        <b>规则 {{ i+1 }} · {{ fmt(r.enabled) }}</b>
        <div class="sub">{{ [...r.macs,...r.ipv4,...r.ipv6].join(' / ')||'无已识别的地址条件' }}</div>
        <div>DNS：{{ fmt(r.dns) }} · 代理：{{ fmt(r.proxy) }}</div>
        <button v-if="r.editable&&config.canEdit" class="pill" :disabled="busy||loading||!!pending" @click="edit(r)">编辑开关</button>
        <button v-if="i>0&&r.editable&&config.canOrder&&!config.truncated" class="pill" :disabled="busy||loading||!!pending" @click="priority=r;ack=false;selected=null;adding=false">提升优先级</button>
        <button v-if="r.managed&&config.canAddRemove" class="pill" :disabled="busy||loading||!!pending" @click="edit(r);adding=false;ack=false">选择规则操作</button>
      </div>
      <div v-if="priority&&!pending" class="entry"><b>{{ priority.macs.join(', ') }}</b><p class="sub">仅移动所选单 MAC 规则到首个 LAN 规则之前，其他配置相对顺序保持不变。实际匹配仍需验证。</p><label class="row"><input v-model="ack" type="checkbox">确认改变此设备的规则优先级</label><button class="primary" :disabled="busy||!ack" @click="perform(()=>api.pluginConfig.prioritizeNikkiRule(priority!.section),'临时提升优先级，请验证后确认')">临时应用</button><button class="pill" :disabled="busy" @click="priority=null;ack=false">取消</button></div>
      <button v-if="config.canAddRemove&&!pending" class="pill" :disabled="busy||loading" @click="beginAdd">新增单 MAC 规则</button>
      <div v-if="adding&&!pending" class="entry">
        <label>设备<select v-model="candidate"><option value="">请选择</option><option v-for="d in candidates" :key="d.mac" :value="d.mac">{{ d.name||d.mac }} · {{ d.ip }}</option></select></label>
        <label class="row"><input v-model="dns" type="checkbox">DNS 接管</label>
        <label class="row"><input v-model="proxy" type="checkbox">代理</label>
        <label class="row"><input v-model="ack" type="checkbox">确认追加规则并验证实际匹配效果</label>
        <button class="primary" :disabled="busy||!ack||!candidate" @click="saveAdd">临时追加</button>
        <button class="pill" :disabled="busy" @click="adding=false">取消</button>
      </div>
      <div v-if="selected&&!pending&&!adding" class="entry">
        <b>{{ selected.macs.join(', ') }}</b>
        <label class="row"><input v-model="dns" type="checkbox" :disabled="busy">DNS 接管</label>
        <label class="row"><input v-model="proxy" type="checkbox" :disabled="busy">代理</label>
        <button class="primary" :disabled="busy||loading||(dns===selected.dns&&proxy===selected.proxy)" @click="save">临时应用</button>
        <template v-if="selected.managed&&config.canAddRemove">
          <label class="row"><input v-model="ack" type="checkbox">确认移除该 MyWrt 规则</label>
          <button class="pill" :disabled="busy||!ack||!selected.macs[0]" @click="perform(()=>api.pluginConfig.removeNikkiRule(selected!.section,selected!.macs[0]!),'已临时移除，请核对实际匹配效果')">临时移除</button>
        </template>
        <button class="pill" :disabled="busy" @click="selected=null">取消</button>
      </div>
      <p v-if="config.truncated" class="sub">仅展示前 100 条配置规则。</p>
    </template>
  </div>
  <NikkiProfilesView v-if="app.id==='nikki'" :blocked="!!pending||busy||loading" />
  <TailnetStatusView v-if="app.id==='tailscale'" />
  <a v-if="safeNativePluginPath(app.luciPath)" class="primary" :href="safeNativePluginPath(app.luciPath)">打开插件管理</a>
</template>
