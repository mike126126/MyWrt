<script setup lang="ts">
import {onMounted,onBeforeUnmount,ref,watch} from 'vue'
import {api} from '@/api'
import {useAuthStore} from '@/stores/auth'
import {ApiError,describeError} from '@/api/errors'
import type {FirmwarePrepared} from '@/api/firmware'
const props=defineProps<{mode:'firmware'|'reset'}>()
const auth=useAuthStore()
const file=ref<File|null>(null),official=ref(''),local=ref(''),prepared=ref<FirmwarePrepared|null>(null)
const ack=ref(false),keep=ref(true),confirm=ref(''),busy=ref(false),error=ref(''),message=ref(''),supported=ref(false)
let active=true,ctrl:AbortController|null=null
function clear(){ctrl?.abort();file.value=null;prepared.value=null;official.value='';local.value='';ack.value=false;confirm.value='';supported.value=false}
watch(()=>auth.canManage,v=>{if(!v)clear()})
async function work(fn:(c:AbortController)=>Promise<void>){
  if(!active||!auth.canManage||auth.isMockMode||busy.value)return
  const c=new AbortController();ctrl=c;busy.value=true;error.value='';message.value=''
  try{await fn(c)}catch(e){if(active&&!c.signal.aborted)error.value=e instanceof ApiError?e.message:describeError(e)}
  finally{if(active)busy.value=false}
}
function select(e:Event){const el=e.target as HTMLInputElement,f=el.files?.[0];el.value='';clear();if(f)void work(async c=>{const h=await api.firmware.digest(f);if(active&&!c.signal.aborted&&auth.canManage){file.value=f;local.value=h}})}
function prepare(){
  const f=file.value,h=official.value.trim().toLowerCase()
  if(!f||!ack.value||h!==local.value)return
  void work(async c=>{const timer=setTimeout(()=>c.abort(),240000);try{const r=await api.firmware.prepare(f,h,c.signal);if(active&&!c.signal.aborted&&auth.canManage){prepared.value=r;keep.value=r.keepAllowed;ack.value=false;confirm.value='';message.value='原生兼容性与 SHA256 校验通过，尚未刷写。'}}finally{clearTimeout(timer)}})
}
function flash(){
  const r=prepared.value
  if(!r||!ack.value||confirm.value!=='FLASH')return
  const retain=keep.value
  void work(async()=>{ack.value=false;confirm.value='';prepared.value=null;file.value=null
    try{await api.firmware.flash(r,retain,'FLASH');if(active)message.value='已发送原生刷写请求，尚未验证重新启动结果。'}
    catch(e){if(active)message.value='刷写结果可能不明确。请勿断电或重复提交，通过备用入口核对。';throw e}
  })
}
function reset(){
  if(!ack.value||confirm.value!=='RESET'||!supported.value)return
  void work(async()=>{ack.value=false;confirm.value='';supported.value=false
    try{await api.firmware.reset('RESET');if(active)message.value='已发送原生恢复出厂请求，尚未验证重启结果。'}
    catch(e){if(active)message.value='请求结果不明确，请勿断电或重复提交，核对设备。';throw e}
  })
}
onMounted(()=>{if(props.mode==='reset')void work(async c=>{const r=await api.firmware.canReset();if(active&&!c.signal.aborted&&auth.canManage)supported.value=r})})
onBeforeUnmount(()=>{active=false;clear()})
</script>
<template>
  <p v-if="auth.isMockMode" class="sub">仅真实路由器可执行固件维护。</p>
  <template v-else-if="auth.canManage">
    <p v-if="error" class="banner error" role="alert">{{ error }}</p><p v-if="message" class="banner" role="status">{{ message }}</p>
    <template v-if="mode==='firmware'">
      <p class="sub">仅限设备型号和分区兼容的可信 sysupgrade 固件（≤128 MiB）。先核对发布方 SHA256、本机及路由器原生验证；禁止强制刷写。保持稳定供电并备份配置。此操作与 MyWrt 自身在线升级不同。</p>
      <input type="file" :disabled="busy||!!prepared" aria-label="选择固件" @change="select">
      <template v-if="file">
        <b>{{ file.name }}</b><small style="overflow-wrap:anywhere">本地 SHA256 {{ local }}</small>
        <label>发布方官方 SHA256<input v-model="official" :disabled="busy||!!prepared" autocomplete="off"></label>
        <label v-if="!prepared" class="row"><input v-model="ack" type="checkbox">确认固件来源和目标设备，允许上传校验</label>
        <button v-if="!prepared" class="primary" :disabled="busy||!ack||official.trim().toLowerCase()!==local" @click="prepare">上传并验证（不刷写）</button>
      </template>
      <div v-if="prepared" class="entry">
        <b>原生验证已通过</b><small style="overflow-wrap:anywhere">{{ prepared.sha256 }}</small>
        <label class="row"><input v-model="keep" type="checkbox" :disabled="!prepared.keepAllowed||busy">保留原配置（仅原生支持时）</label>
        <p class="sub">再次检查摘要和设备兼容性后才请求刷写。操作可能中断网络、移除 MyWrt；绝不自动强刷。</p>
        <label class="row"><input v-model="ack" type="checkbox">已备份、准备备用入口及稳定供电</label>
        <label>输入 FLASH 确认<input v-model="confirm" autocomplete="off"></label>
        <button class="primary" :disabled="busy||!ack||confirm!=='FLASH'" @click="flash">执行原生固件刷写</button>
        <button class="pill" :disabled="busy" @click="clear">取消（暂存需原生核对）</button>
      </div>
    </template>
    <template v-else>
      <p class="sub">恢复出厂会删除自定义配置和已安装扩展，可能丢失管理地址。只允许原生支持 rootfs_data/overlay 的设备。ext4 等不支持的设备使用其专用恢复流程，不强制擦除。</p>
      <p>{{ supported?'检测到原生恢复支持':'未确认原生恢复支持或权限不足' }}</p>
      <label class="row"><input v-model="ack" type="checkbox" :disabled="busy||!supported">已备份配置并了解不可逆的数据损失</label>
      <label>输入 RESET 确认<input v-model="confirm" :disabled="busy||!supported" autocomplete="off"></label>
      <button class="primary" :disabled="busy||!supported||!ack||confirm!=='RESET'" @click="reset">执行原生恢复出厂</button>
    </template>
  </template>
</template>
