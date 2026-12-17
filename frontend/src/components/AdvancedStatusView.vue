<script setup lang="ts">
import {onMounted,onBeforeUnmount,ref,watch} from 'vue'
import {api} from '@/api'
import {useAuthStore} from '@/stores/auth'
import {ApiError,describeError} from '@/api/errors'
const props=defineProps<{mode:'ipv6'|'admin'}>()
const auth=useAuthStore()
const ipv6=ref<Awaited<ReturnType<typeof api.advancedStatus.ipv6>>|null>(null)
const admin=ref<Awaited<ReturnType<typeof api.advancedStatus.management>>|null>(null)
const loading=ref(false),error=ref('')
const fmt=(v:boolean|null)=>v===null?'未明确配置':v?'开启':'关闭'
let ctrl:AbortController|null=null
function clear(){ctrl?.abort();ctrl=null;ipv6.value=null;admin.value=null;loading.value=false;error.value=''}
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
onMounted(()=>void load())
onBeforeUnmount(clear)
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
    <template v-if="mode==='admin'&&admin">
      <p class="sub">以下为原生配置值，不等同于公网可达性。不读取证书私钥或 SSH 授权密钥，不修改管理监听端口、认证或 HTTPS 设置。</p>
      <h3>Web 管理</h3>
      <div v-for="r in admin.web??[]" :key="r.section" class="entry">
        <b>{{ r.section }}</b>
        <div>HTTP：{{ r.http.join(', ')||'未明确配置' }}</div>
        <div>HTTPS：{{ r.https.join(', ')||'未明确配置' }}</div>
        <small>HTTPS 重定向：{{ fmt(r.redirect) }}</small>
      </div>
      <p v-if="!admin.web?.length" class="sub">无可读取的 Web 配置或缺少权限。</p>
      <h3>SSH 管理</h3>
      <div v-for="r in admin.ssh??[]" :key="r.section" class="entry">
        <b>{{ r.section }}</b>
        <div>端口：{{ r.port??'未明确配置' }} · 接口：{{ r.interface||'未明确配置' }}</div>
        <div>启用：{{ fmt(r.enabled) }}</div>
        <small>密码认证：{{ fmt(r.password) }} · Root 密码认证：{{ fmt(r.rootPassword) }}</small>
      </div>
      <p v-if="!admin.ssh?.length" class="sub">无可读取的 SSH 配置或缺少权限。</p>
      <p class="sub">当前页面连接：{{ auth.canManage?'已验证':'未验证' }}。实际服务监听状态仍需原生诊断。</p>
    </template>
  </template>
</template>
