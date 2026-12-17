<script setup lang="ts">
import {computed,onMounted,onBeforeUnmount,ref,watch} from 'vue'
import {api} from '@/api'
import {useAuthStore} from '@/stores/auth'
import {ApiError,describeError} from '@/api/errors'
const props=defineProps<{mode:'mode'|'roam'}>()
const auth=useAuthStore()
const work=ref<Awaited<ReturnType<typeof api.fwxNative.workMode>>|null>(null),access=ref<Awaited<ReturnType<typeof api.wireless.access>>|null>(null)
const section=ref(''),mac=ref(''),next=ref<0|1>(0),ack=ref(false),busy=ref(false),error=ref(''),message=ref('')
const row=computed(()=>access.value?.rows.find(r=>r.section===section.value)),pending=ref(api.transaction.currentPending()),now=ref(Date.now()),seconds=computed(()=>Math.max(0,Math.ceil(((pending.value?.deadline??0)-now.value)/1000)))
let active=true,timer:ReturnType<typeof setInterval>|undefined
function clear(){work.value=null;access.value=null;ack.value=false;mac.value='';section.value=''}
watch(()=>auth.canManage,v=>{if(!v)clear()})
async function load(){if(!active||busy.value||!auth.canManage||auth.isMockMode)return;busy.value=true;error.value='';try{if(props.mode==='mode'){const r=await api.fwxNative.workMode();if(active&&auth.canManage){work.value=r;next.value=r.mode}}else{const r=await api.wireless.access();if(active&&auth.canManage){access.value=r;section.value=r.rows[0]?.section??'';mac.value=''}}}catch(e){if(active)error.value=e instanceof ApiError?e.message:describeError(e)}finally{if(active)busy.value=false}}
async function perform(fn:()=>Promise<unknown>,msg:string){if(!active||busy.value||!auth.canManage)return;busy.value=true;error.value='';message.value='';try{await fn();if(active){message.value=msg;ack.value=false}}catch(e){if(active)error.value=e instanceof ApiError?e.message:describeError(e)}finally{if(active){busy.value=false;pending.value=api.transaction.currentPending();now.value=Date.now();if(!pending.value&&!error.value)await load()}}}
function change(m:string,remove:boolean){const r=row.value;if(!r||!ack.value)return;void perform(()=>api.wireless.changeAccess(r.section,r.macs,m,remove),'临时配置已应用，请验证无线连接后确认')}
onMounted(()=>{void load();timer=setInterval(()=>{pending.value=api.transaction.currentPending();now.value=Date.now()},1000)});onBeforeUnmount(()=>{active=false;if(timer)clearInterval(timer);clear()})
</script>
<template>
  <p v-if="auth.isMockMode" class="sub">仅真实路由器可配置。</p>
  <template v-else-if="auth.canManage">
    <p v-if="error" class="banner error">{{ error }}</p><p v-if="message" class="banner">{{ message }}</p>
    <div v-if="pending" class="entry">
      <b>{{ pending.label }}</b><p>确认窗口约 {{ seconds }} 秒</p>
      <button class="primary" :disabled="busy||seconds===0" @click="perform(()=>api.transaction.finish(true),'已确认保留')">确认</button>
      <button class="pill" :disabled="busy||seconds===0" @click="perform(()=>api.transaction.finish(false),'已回滚')">回滚</button>
      <button v-if="seconds===0" class="pill" :disabled="busy||now<pending.recoverAfter" @click="perform(()=>api.transaction.cleanup(),'已清理暂存')">清理暂存</button>
    </div>
    <template v-else>
      <button class="link" :disabled="busy" @click="load">重新读取</button>
      <div v-if="work" class="entry">
        <p class="sub">这是 FWX 原生流量处理模式，不是 OpenWrt 网络拓扑自动迁移。旁路模式可能无法统计直接经上游网关转发的下行流量。原生直接提交，无自动回滚。</p>
        <label>工作模式<select v-model.number="next"><option :value="0">网关模式</option><option :value="1">旁路模式</option></select></label>
        <label class="row"><input v-model="ack" type="checkbox">已核对实际网络拓扑和备用管理连接</label>
        <button class="primary" :disabled="busy||!ack||!work.canWrite||work.mode===next" @click="perform(()=>api.fwxNative.setWorkMode(work!.mode,next),'已核对 FWX 模式配置，实际转发仍需验证')">保存模式</button>
      </div>
      <div v-if="access" class="entry">
        <p class="sub">仅现有标准 AP 的 MAC 拒绝列表，不改变已有允许列表。MAC 随机化可绕过，且不会限制有线设备；请准备备用管理连接。</p>
        <label>无线 AP<select v-model="section" @change="mac='';ack=false"><option v-for="r in access.rows" :key="r.section" :value="r.section">{{ r.ssid }}</option></select></label>
        <template v-if="row">
          <p>当前策略 {{ row.mode }}</p>
          <label class="row"><input v-model="ack" type="checkbox">确认目标及备用管理连接</label>
          <div v-for="m in row.macs" :key="m" class="row between line">{{ m }}<button v-if="row.mode==='deny'" class="pill" :disabled="busy||!ack||!access.canWrite" @click="change(m,true)">临时移除</button></div>
          <template v-if="row.mode==='deny'||(row.mode==='disable'&&!row.macs.length)">
            <label>设备<select v-model="mac"><option value="">请选择</option><option v-for="d in access.candidates.filter(d=>!row!.macs.includes(d.mac))" :key="d.mac" :value="d.mac">{{ d.name||d.mac }} · {{ d.ip }}</option></select></label>
            <button class="primary" :disabled="busy||!ack||!access.canWrite||!mac" @click="change(mac,false)">临时拒绝接入</button>
          </template>
          <p v-else class="sub">非标准或允许列表，使用原生管理。</p>
        </template>
        <p v-else class="sub">未检测到受支持的 AP。</p>
      </div>
    </template>
  </template>
</template>
