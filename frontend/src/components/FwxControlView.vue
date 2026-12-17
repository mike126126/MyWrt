<script setup lang="ts">
import {computed,onMounted,onBeforeUnmount,ref,watch} from 'vue'
import {api} from '@/api'
import {useAuthStore} from '@/stores/auth'
import {ApiError,describeError} from '@/api/errors'
import type {FwxMode} from '@/api/fwx-control'
const props=defineProps<{mode:FwxMode;deviceMac?:string}>()
const auth=useAuthStore()
const black=ref<Awaited<ReturnType<typeof api.fwx.blacklist>>|null>(null),white=ref<Awaited<ReturnType<typeof api.fwxNative.whitelist>>|null>(null),setting=ref<Awaited<ReturnType<typeof api.fwx.setting>>|null>(null)
const busy=ref(false),error=ref(''),message=ref(''),mac=ref(''),ack=ref(false)
const pending=ref(api.transaction.currentPending()),now=ref(Date.now())
const seconds=computed(()=>Math.max(0,Math.ceil(((pending.value?.deadline??0)-now.value)/1000)))
const isWhite=computed(()=>props.mode==='macwhite'||props.mode==='appwhite'||props.mode==='recordwhite')
const candidates=computed(()=>black.value?.candidates.filter(r=>(!props.deviceMac||r.mac===props.deviceMac.toUpperCase())&&!black.value?.macs.includes(r.mac))??[])
const displayed=computed(()=>black.value?.macs.filter(m=>!props.deviceMac||m===props.deviceMac.toUpperCase())??[])
let active=true
let timer:ReturnType<typeof setInterval>|undefined
function clear(){black.value=null;white.value=null;setting.value=null;ack.value=false;mac.value=''}
watch(()=>auth.canManage,v=>{if(!v)clear()})
async function refresh(){
  if(!active||!auth.canManage||auth.isMockMode||busy.value)return
  busy.value=true;error.value='';clear()
  try{
    if(props.mode==='black'){const r=await api.fwx.blacklist();if(active&&auth.canManage){black.value=r;mac.value=candidates.value[0]?.mac??''}}
    else if(props.mode==='macwhite'||props.mode==='appwhite'||props.mode==='recordwhite'){const r=await api.fwxNative.whitelist(props.mode);if(active&&auth.canManage){white.value=r;mac.value=r.candidates.find(d=>!r.macs.some(m=>m.toUpperCase()===d.mac))?.mac??''}}
    else {const r=await api.fwx.setting(props.mode);if(active&&auth.canManage)setting.value=r}
  }catch(e){if(active)error.value=e instanceof ApiError?e.message:describeError(e)}
  finally{if(active)busy.value=false}
}
async function perform(fn:()=>Promise<unknown>,msg:string){
  if(!active||!auth.canManage||auth.isMockMode||busy.value)return
  busy.value=true;error.value='';message.value=''
  try{await fn();if(active){message.value=msg;ack.value=false}}
  catch(e){if(active)error.value=e instanceof ApiError?e.message:describeError(e)}
  finally{if(active){busy.value=false;pending.value=api.transaction.currentPending();now.value=Date.now();if(!pending.value&&!error.value)await refresh()}}
}
function change(m:string,remove:boolean){
  const snapshot=black.value
  if(!snapshot||!ack.value)return
  void perform(()=>api.fwx.changeBlacklist(snapshot.macs,m,remove),'临时配置已应用，请在目标设备验证实际限制后确认。')
}
function changeWhite(m:string,remove:boolean){
  const r=white.value,mode=props.mode
  if(!r||!ack.value||!(mode==='macwhite'||mode==='appwhite'||mode==='recordwhite'))return
  void perform(()=>api.fwxNative.changeWhite(mode,r.macs,m,remove),'已核对原生白名单，实际生效仍需验证。')
}
function toggle(){
  const snapshot=setting.value
  if(!snapshot||!ack.value||!(props.mode==='macsettings'||props.mode==='appadv'||props.mode==='record'))return
  const mode=props.mode
  void perform(()=>api.fwx.changeSetting(mode,snapshot.enabled,!snapshot.enabled),'临时开关已应用，请核对实际效果。')
}
onMounted(()=>{void refresh();timer=setInterval(()=>{now.value=Date.now();pending.value=api.transaction.currentPending()},1000)})
onBeforeUnmount(()=>{active=false;if(timer)clearInterval(timer);clear()})
</script>
<template>
  <p v-if="auth.isMockMode" class="sub">仅真实路由器可读取 FWX。</p>
  <template v-else-if="auth.canManage">
    <p v-if="error" class="banner error" role="alert">{{ error }}</p>
    <p v-if="message" class="banner" role="status">{{ message }}</p>
    <div v-if="pending" class="entry">
      <b>{{ pending.label }}</b>
      <p>剩余确认约 {{ seconds }} 秒。未确认由原生 rpcd 尝试回滚，请勿重启。</p>
      <div class="row" style="gap:8px;flex-wrap:wrap">
        <button class="primary" :disabled="busy||seconds===0" @click="perform(()=>api.transaction.finish(true),'已确认保留')">确认保留</button>
        <button class="pill" :disabled="busy||seconds===0" @click="perform(()=>api.transaction.finish(false),'已回滚，请核对设备')">立即回滚</button>
        <button v-if="seconds===0" class="pill" :disabled="busy||now<pending.recoverAfter" @click="perform(()=>api.transaction.cleanup(),'已清理暂存')">清理暂存</button>
      </div>
    </div>
    <template v-else>
      <button class="link" :disabled="busy" @click="refresh">{{ busy?'读取中…':'重新读取 FWX' }}</button>
      <p class="sub">仅兼容已安装且配置结构匹配的 OpenAppFilter/FWX；不自动安装、不修改插件授权。配置存在不代表内核已执行，代理、IPv6、白名单及固件差异可能影响结果。</p>
      <template v-if="mode==='black'&&black">
        <p class="sub">FWX MAC 过滤：{{ black.enabled?'配置开启':'配置关闭' }}。不同于普通 WAN 转发规则，此处修改 FWX 原生黑名单。</p>
        <label class="row"><input v-model="ack" type="checkbox">我已确认目标设备及备用管理连接，理解可能阻断当前网络。</label>
        <div v-for="m in displayed" :key="m" class="row between line">
          <b>{{ m }}</b><button class="pill" :disabled="busy||!ack||!black.canWrite" @click="change(m,true)">临时移除</button>
        </div>
        <p v-if="!displayed.length" class="sub">无匹配的黑名单记录。</p>
        <label>设备<select v-model="mac" :disabled="busy||!black.canWrite||!black.enabled"><option value="">请选择</option><option v-for="d in candidates" :key="d.mac" :value="d.mac">{{ d.name||d.mac }} · {{ d.ip }}</option></select></label>
        <button class="primary" :disabled="busy||!ack||!mac||!black.canWrite||!black.enabled" @click="change(mac,false)">临时加入黑名单</button>
      </template>
      <template v-if="isWhite&&white">
        <p class="sub">使用插件原生白名单接口触发重载。直接提交，无 UCI 自动回滚。</p>
        <label class="row"><input v-model="ack" type="checkbox">确认白名单例外可能改变设备过滤或记录行为</label>
        <div v-for="m in white.macs" :key="m" class="row between line">{{ m }}<button class="pill" :disabled="busy||!ack||!white.canWrite" @click="changeWhite(m,true)">移除</button></div>
        <p v-if="!white.macs.length" class="sub">白名单为空。</p>
        <label>设备<select v-model="mac"><option value="">请选择</option><option v-for="d in white.candidates.filter(d=>!white!.macs.some(m=>m.toUpperCase()===d.mac))" :key="d.mac" :value="d.mac">{{ d.name||d.mac }} · {{ d.ip }}</option></select></label>
        <button class="primary" :disabled="busy||!ack||!white.canWrite||!mac" @click="changeWhite(mac,false)">加入白名单</button>
      </template>
      <template v-if="setting">
        <p>当前配置：{{ setting.enabled?'开启':'关闭' }}</p>
        <label class="row"><input v-model="ack" type="checkbox">我确认修改此全局开关可能影响所有设备。</label>
        <button class="primary" :disabled="busy||!ack||!setting.canWrite" @click="toggle">临时{{ setting.enabled?'关闭':'开启' }}</button>
      </template>
    </template>
  </template>
</template>
