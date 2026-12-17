<script setup lang="ts">
import { computed,onBeforeUnmount,onMounted,ref } from 'vue'
import {useAuthStore} from '@/stores/auth'
import { api } from '@/api'
import type { DiscoveredApplication } from '@/types/models'
import { ApiError,describeError } from '@/api/errors'
import type {PluginSummary,PluginAccessRow} from '@/api/plugin-config'
import { safeNativePluginPath } from '@/features/native-compat'
const props=defineProps<{app:DiscoveredApplication}>()
const rows=ref<Awaited<ReturnType<typeof api.applications.serviceStatus>>>([]),loading=ref(false),error=ref('')
const config=ref<PluginSummary|null>(null),configError=ref('')
const auth=useAuthStore()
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
  try{await fn();if(active){message.value=msg;selected.value=null}}
  catch(e){if(active)configError.value=e instanceof ApiError?e.message:describeError(e)}
  finally{if(active){busy.value=false;pending.value=api.transaction.currentPending();now.value=Date.now();if(!pending.value&&!configError.value)await refresh()}}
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
  selected.value=null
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
    <p v-if="config.kind==='tailscale'" class="sub">仅显示标准 OpenWrt 软件包配置，不读取 state 文件、认证密钥或 Tailnet 节点清单。</p>
    <template v-if="config.kind==='nikki'">
      <h3>LAN 访问控制规则（配置顺序）</h3>
      <p class="sub">代理关闭不代表设备禁网。仅支持编辑已有启用的单 MAC 规则的 DNS 与代理开关，不新增、删除或调整顺序。</p>
      <div v-for="(r,i) in config.rules" :key="r.section" class="entry">
        <b>规则 {{ i+1 }} · {{ fmt(r.enabled) }}</b>
        <div class="sub">{{ [...r.macs,...r.ipv4,...r.ipv6].join(' / ')||'无已识别的地址条件' }}</div>
        <div>DNS：{{ fmt(r.dns) }} · 代理：{{ fmt(r.proxy) }}</div>
        <button v-if="r.editable&&config.canEdit" class="pill" :disabled="busy||loading||!!pending" @click="edit(r)">编辑开关</button>
      </div>
      <div v-if="selected&&!pending" class="entry">
        <b>{{ selected.macs.join(', ') }}</b>
        <label class="row"><input v-model="dns" type="checkbox" :disabled="busy">DNS 接管</label>
        <label class="row"><input v-model="proxy" type="checkbox" :disabled="busy">代理</label>
        <button class="primary" :disabled="busy||loading||(dns===selected.dns&&proxy===selected.proxy)" @click="save">临时应用</button>
        <button class="pill" :disabled="busy" @click="selected=null">取消</button>
      </div>
      <p v-if="config.truncated" class="sub">仅展示前 100 条配置规则。</p>
    </template>
  </div>
  <a v-if="safeNativePluginPath(app.luciPath)" class="primary" :href="safeNativePluginPath(app.luciPath)">打开插件管理</a>
</template>
