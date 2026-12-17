<script setup lang="ts">
import {computed,onMounted,onBeforeUnmount,ref,watch} from 'vue'
import {api} from '@/api'
import {useAuthStore} from '@/stores/auth'
import {ApiError,describeError} from '@/api/errors'
import {canEnableRedirect,managementPort} from '@/api/advanced-status'
const props=defineProps<{mode:'ipv6'|'admin'}>()
const auth=useAuthStore()
const ipv6=ref<Awaited<ReturnType<typeof api.advancedStatus.ipv6>>|null>(null)
const admin=ref<Awaited<ReturnType<typeof api.advancedStatus.management>>|null>(null)
const loading=ref(false),error=ref(''),message=ref(''),ack=ref(false),nextPort=ref(''),edit=ref<{section:string;port:string}|null>(null)
const pending=ref(api.transaction.currentPending()),now=ref(Date.now()),seconds=computed(()=>Math.max(0,Math.ceil(((pending.value?.deadline??0)-now.value)/1000)))
const protocol=location.protocol,webPort=location.port
let timer:ReturnType<typeof setInterval>|undefined,active=true
const fmt=(v:boolean|null)=>v===null?'未明确配置':v?'开启':'关闭'
let ctrl:AbortController|null=null
function clear(){ctrl?.abort();ctrl=null;ipv6.value=null;admin.value=null;loading.value=false;error.value='';edit.value=null;nextPort.value='';ack.value=false}
watch(()=>auth.canManage,v=>{if(!v)clear()})
async function load(){
  if(!auth.canManage||auth.isMockMode||loading.value)return
  clear();const c=new AbortController();ctrl=c;loading.value=true
  try{
    if(props.mode==='ipv6'){const r=await api.advancedStatus.ipv6(c.signal);if(!c.signal.aborted&&auth.canManage)ipv6.value=r}
    else{const r=await api.advancedStatus.management(c.signal);if(!c.signal.aborted&&auth.canManage)admin.value=r}
  }catch(e){if(!c.signal.aborted)error.value=e instanceof ApiError?e.message:describeError(e)}
  finally{if(!c.signal.aborted)loading.value=false}
}
async function perform(fn:()=>Promise<unknown>,msg:string){if(loading.value||!active||!auth.canManage)return;loading.value=true;error.value='';message.value='';try{await fn();if(active){message.value=msg;ack.value=false;edit.value=null}}catch(e){if(active)error.value=e instanceof ApiError?e.message:describeError(e)}finally{if(active){loading.value=false;pending.value=api.transaction.currentPending();now.value=Date.now();if(!pending.value&&!error.value)await load()}}}
onMounted(()=>{void load();timer=setInterval(()=>{pending.value=api.transaction.currentPending();now.value=Date.now()},1000)})
onBeforeUnmount(()=>{active=false;if(timer)clearInterval(timer);clear()})
</script>
<template>
  <p v-if="auth.isMockMode" class="sub">仅在真实路由器读取状态。</p>
  <template v-else-if="auth.canManage">
    <button class="link" :disabled="loading" @click="load">{{ loading?'读取中…':'重新读取' }}</button>
    <p v-if="error" class="banner error" role="alert">{{ error }}</p>
    <template v-if="mode==='ipv6'&&ipv6">
      <p class="sub">来自 netifd 实际接口状态；前缀分配、默认网关及 DNS 分开显示，不推断公网可达性。协议及前缀配置仍使用原生页面。</p>
      <div v-for="r in ipv6" :key="r.name" class="entry">
        <b>{{ r.name }} · {{ r.proto }}</b>
        <small>接口 {{ r.up===null?'未知':r.up?'已连接':'未连接' }}</small>
        <div v-for="f in [{label:'IPv6 地址',values:r.addresses},{label:'委派前缀',values:r.delegated},{label:'已分配前缀',values:r.assigned},{label:'默认网关',values:r.gateways},{label:'DNS',values:r.dns}]" :key="f.label" class="line">
          <small>{{ f.label }}</small><div style="overflow-wrap:anywhere">{{ f.values.join(', ')||'无记录' }}</div>
        </div>
      </div>
      <p v-if="!ipv6.length" class="sub">当前没有检测到 IPv6 接口记录。</p>
    </template>
    <p v-if="message" class="banner">{{ message }}</p>
    <div v-if="mode==='admin'&&pending" class="entry"><b>{{ pending.label }}</b><p>剩余确认约 {{ seconds }} 秒。请从备用连接验证实际服务，未确认尝试自动回滚。</p><button class="primary" :disabled="loading||seconds===0" @click="perform(()=>api.transaction.finish(true),'配置已确认')">确认保留</button><button class="pill" :disabled="loading||seconds===0" @click="perform(()=>api.transaction.finish(false),'已回滚')">回滚</button><button v-if="seconds===0" class="pill" :disabled="loading||now<pending.recoverAfter" @click="perform(()=>api.transaction.cleanup(),'已清理暂存')">清理暂存</button></div>
    <template v-if="mode==='admin'&&admin&&!pending">
      <p class="sub">以下为原生配置值，不等同于公网可达性。不读取证书私钥或 SSH 授权密钥，可修改现有 SSH 监听端口，或从现有 HTTPS 连接开启重定向；不改变认证、证书、防火墙或公网暴露范围。</p>
      <label class="row"><input v-model="ack" type="checkbox">已准备独立管理连接，了解配置可能中断服务</label>
      <h3>Web 管理</h3>
      <div v-for="r in admin.web??[]" :key="r.section" class="entry">
        <b>{{ r.section }}</b>
        <div>HTTP：{{ r.http.join(', ')||'未明确配置' }}</div>
        <div>HTTPS：{{ r.https.join(', ')||'未明确配置' }}</div>
        <small>HTTPS 重定向：{{ fmt(r.redirect) }}</small>
        <button v-if="admin.canWeb&&canEnableRedirect(r,protocol,webPort)" class="pill" :disabled="loading||!ack" @click="perform(()=>api.advancedStatus.enableRedirect(r.section),'临时应用 HTTPS 重定向，请验证后确认')">开启 HTTPS 重定向</button>
      </div>
      <p v-if="!admin.web?.length" class="sub">无可读取的 Web 配置或缺少权限。</p>
      <h3>SSH 管理</h3>
      <div v-for="r in admin.ssh??[]" :key="r.section" class="entry">
        <b>{{ r.section }}</b>
        <div>端口：{{ r.port??'未明确配置' }} · 接口：{{ r.interface||'未明确配置' }}</div>
        <div>启用：{{ fmt(r.enabled) }}</div>
        <small>密码认证：{{ fmt(r.password) }} · Root 密码认证：{{ fmt(r.rootPassword) }}</small>
        <button v-if="admin.canSsh&&r.port&&r.enabled!==false" class="pill" :disabled="loading" @click="edit={section:r.section,port:r.port};nextPort=r.port;ack=false">修改 SSH 端口</button>
      </div>
      <div v-if="edit" class="entry"><b>SSH {{ edit.section }}</b><label>新端口<input v-model="nextPort" inputmode="numeric" :disabled="loading"></label><p class="sub">不自动打开防火墙端口，仍可能与其他运行服务冲突。请通过独立连接实际验证 SSH 后再确认。</p><button class="primary" :disabled="loading||!ack||!managementPort(nextPort)||nextPort===edit.port" @click="perform(()=>api.advancedStatus.setSshPort(edit!.section,edit!.port,nextPort),'临时应用 SSH 端口，请验证后确认')">临时应用</button><button class="pill" :disabled="loading" @click="edit=null;ack=false">取消</button></div>
      <p v-if="!admin.ssh?.length" class="sub">无可读取的 SSH 配置或缺少权限。</p>
      <p class="sub">当前页面连接：{{ auth.canManage?'已验证':'未验证' }}。实际服务监听状态仍需原生诊断。</p>
    </template>
  </template>
</template>
