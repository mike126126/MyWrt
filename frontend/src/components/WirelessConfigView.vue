<script setup lang="ts">
import {computed,onMounted,onBeforeUnmount,ref,watch} from 'vue'
import {api} from '@/api'
import {useAuthStore} from '@/stores/auth'
import {ApiError,describeError} from '@/api/errors'
import type {WirelessRow} from '@/api/wireless-config'
const props=defineProps<{guestOnly?:boolean}>()
const auth=useAuthStore()
const state=ref<Awaited<ReturnType<typeof api.wireless.read>>|null>(null)
const selected=ref<WirelessRow|null>(null),ssid=ref(''),hidden=ref(false),isolate=ref(false),ack=ref(false)
const busy=ref(false),error=ref(''),message=ref('')
const pending=ref(api.transaction.currentPending()),now=ref(Date.now())
const seconds=computed(()=>Math.max(0,Math.ceil(((pending.value?.deadline??0)-now.value)/1000)))
const rows=computed(()=>state.value?.rows.filter(r=>!props.guestOnly||r.guest)??[])
let active=true
let timer:ReturnType<typeof setInterval>|undefined
function clear(){state.value=null;selected.value=null;ssid.value='';ack.value=false}
watch(()=>auth.canManage,v=>{if(!v)clear()})
async function refresh(){
  if(!active||!auth.canManage||auth.isMockMode||busy.value)return
  busy.value=true;error.value='';selected.value=null
  try{const r=await api.wireless.read();if(active&&auth.canManage)state.value=r}
  catch(e){if(active)error.value=e instanceof ApiError?e.message:describeError(e)}
  finally{if(active)busy.value=false}
}
function edit(r:WirelessRow){
  if(!r.editable||!state.value?.canWrite||pending.value)return
  selected.value=r;ssid.value=r.ssid;hidden.value=r.hidden===true;isolate.value=r.isolated===true;ack.value=false
}
async function perform(fn:()=>Promise<unknown>,msg:string){
  if(!active||!auth.canManage||auth.isMockMode||busy.value)return
  busy.value=true;error.value='';message.value=''
  try{await fn();if(active){message.value=msg;selected.value=null}}
  catch(e){if(active)error.value=e instanceof ApiError?e.message:describeError(e)}
  finally{if(active){busy.value=false;pending.value=api.transaction.currentPending();now.value=Date.now();if(!pending.value&&!error.value)await refresh()}}
}
function save(){
  const r=selected.value
  if(!r||!ack.value)return
  void perform(()=>api.wireless.edit(r,ssid.value,hidden.value,isolate.value),'临时配置已应用；请确认无线连接正常后保留。')
}
onMounted(()=>{void refresh();timer=setInterval(()=>{now.value=Date.now();pending.value=api.transaction.currentPending()},1000)})
onBeforeUnmount(()=>{active=false;if(timer)clearInterval(timer);clear()})
</script>
<template>
  <p v-if="auth.isMockMode" class="sub">仅真实路由器可配置无线网络。</p>
  <template v-else-if="auth.canManage">
    <p v-if="error" class="banner error" role="alert">{{ error }}</p>
    <p v-if="message" class="banner" role="status">{{ message }}</p>
    <div v-if="pending" class="entry">
      <b>{{ pending.label }}</b>
      <p>剩余确认约 {{ seconds }} 秒。未确认由原生 rpcd 尝试回滚，请勿重启路由器。</p>
      <div class="row" style="gap:8px;flex-wrap:wrap">
        <button class="primary" :disabled="busy||seconds===0" @click="perform(()=>api.transaction.finish(true),'路由器已确认保留')">确认保留</button>
        <button class="pill" :disabled="busy||seconds===0" @click="perform(()=>api.transaction.finish(false),'路由器已返回回滚成功')">立即回滚</button>
        <button v-if="seconds===0" class="pill" :disabled="busy||now<pending.recoverAfter" @click="perform(()=>api.transaction.cleanup(),'已清理暂存')">清理暂存</button>
      </div>
    </div>
    <template v-else>
      <p class="sub">仅编辑现有 LAN/guest AP 的 SSID、隐藏状态及 guest 客户端隔离。不更改密码、认证、频段、无线开关或网络归属；不创建访客网络。隐藏 SSID 不等于安全，客户端隔离不等于防火墙隔离。</p>
      <button class="link" :disabled="busy" @click="refresh">{{ busy?'读取中…':'重新读取无线配置' }}</button>
      <div v-for="r in rows" :key="r.section" class="entry">
        <b>{{ r.ssid||r.section }}</b>
        <div>{{ r.device }} · {{ r.mode }} · {{ r.networks.join(', ')||'未知网络' }}</div>
        <small>隐藏：{{ r.hidden===null?'未明确配置':r.hidden?'是':'否' }} · 客户端隔离：{{ r.isolated===null?'未明确配置':r.isolated?'是':'否' }}</small>
        <button v-if="state?.canWrite&&r.editable" class="pill" :disabled="busy" @click="edit(r)">编辑</button>
      </div>
      <p v-if="state&&!rows.length" class="sub">没有匹配的无线接口配置。</p>
      <div v-if="selected" class="entry">
        <label>无线名称<input v-model="ssid" :disabled="busy"></label>
        <label class="row"><input v-model="hidden" type="checkbox" :disabled="busy">隐藏 SSID</label>
        <label v-if="selected.guest" class="row"><input v-model="isolate" type="checkbox" :disabled="busy">客户端隔离</label>
        <label class="row"><input v-model="ack" type="checkbox" :disabled="busy">我已准备有线或其他管理连接，了解无线重载可能使当前连接断开。</label>
        <button class="primary" :disabled="busy||!ack||!ssid.trim()" @click="save">临时应用</button>
        <button class="pill" :disabled="busy" @click="selected=null">取消</button>
      </div>
    </template>
  </template>
</template>
