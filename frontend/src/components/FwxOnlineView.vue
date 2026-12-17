<script setup lang="ts">
import {onMounted,onBeforeUnmount,ref,watch} from 'vue'
import {api} from '@/api'
import {useAuthStore} from '@/stores/auth'
import {describeError} from '@/api/errors'
const auth=useAuthStore(),rows=ref<Awaited<ReturnType<typeof api.fwxOnline.list>>>([]),status=ref<Awaited<ReturnType<typeof api.fwxOnline.status>>|null>(null)
const selected=ref<NonNullable<typeof rows.value>[number]|null>(null),allowed=ref(false),ack=ref(false),busy=ref(false),error=ref(''),message=ref('')
let active=true,timer:ReturnType<typeof setInterval>|undefined
function clear(){rows.value=[];status.value=null;selected.value=null;allowed.value=false;ack.value=false}
watch(()=>auth.canManage,v=>{if(!v)clear()})
async function load(){if(!active||busy.value||!auth.canManage||auth.isMockMode)return;busy.value=true;error.value='';try{const [s,r,a]=await Promise.all([api.fwxOnline.status(),api.fwxOnline.list(),api.fwxOnline.allowed()]);if(active&&auth.canManage){status.value=s;rows.value=r;allowed.value=a}}catch(e){if(active)error.value=describeError(e)}finally{if(active)busy.value=false}}
async function poll(){if(!active||busy.value||!auth.canManage||status.value?.state!=='running')return;try{const s=await api.fwxOnline.status();if(active&&auth.canManage)status.value=s}catch(e){if(active)error.value=describeError(e)}}
async function run(refresh:boolean){if(!ack.value||!allowed.value||busy.value||!auth.canManage||status.value?.state==='running')return;busy.value=true;error.value='';message.value='';try{if(refresh){const r=await api.fwxOnline.refresh();if(active&&auth.canManage){rows.value=r;selected.value=null;message.value='已读取原生在线清单'}}else if(selected.value){const s=await api.fwxOnline.start(selected.value);if(active&&auth.canManage){status.value=s;selected.value=null;message.value='已收到原生任务状态，请观察更新结果'}}}catch{if(active)error.value='原生在线操作未确认成功，请检查授权、网络及插件状态；勿重复启动。'}finally{if(active){busy.value=false;ack.value=false}}}
onMounted(()=>{void load();timer=setInterval(()=>void poll(),2500)});onBeforeUnmount(()=>{active=false;if(timer)clearInterval(timer);clear()})
</script>
<template>
  <div class="entry">
    <h3>在线特征库更新</h3>
    <p class="sub">使用 FWX 已配置的授权及原生更新服务。仅在明确点击刷新或更新时联网；原生服务会向其供应商发送已配置授权、设备标识和主机信息。不会显示授权令牌，也不会绕过授权。原生 MD5 为发布清单完整性检查，不等于数字签名。</p>
    <p v-if="error" class="banner error">{{ error }}</p><p v-if="message" class="banner">{{ message }}</p>
    <button class="link" :disabled="busy" @click="load">读取缓存与任务状态</button>
    <template v-if="status">
      <div>原生状态：{{ status.state }} · {{ status.stage }} · 状态码 {{ status.code }}</div>
      <p v-if="status.state==='running'">{{ status.downloaded }} / {{ status.total||'未知' }} 字节 · {{ status.elapsed }} 秒</p>
      <p v-if="status.state==='success'" class="sub">原生服务报告成功，请重新读取当前特征库版本及验证过滤。</p>
      <label class="row"><input v-model="ack" type="checkbox" :disabled="busy||status.state==='running'">确认使用现有授权联网，且未运行其他更新任务</label>
      <button class="pill" :disabled="busy||!ack||!allowed||status.state==='running'" @click="run(true)">刷新在线清单</button>
      <div v-for="r in rows" :key="r.id+' '+r.lang" class="entry"><b>{{ r.version }} · {{ r.lang }}</b><div>{{ r.count }} 项 · {{ r.date||'未知日期' }}</div><small>{{ r.free?'原生标记免费':'需原生授权' }} · {{ r.description }}</small><button class="pill" :disabled="busy||!allowed||!r.md5||status.state==='running'" @click="selected=r;ack=false">选择更新</button></div>
      <div v-if="selected" class="entry"><b>{{ selected.version }}</b><p class="sub">将由原生插件下载并重载特征库，请备份并确认服务影响。</p><button class="primary" :disabled="busy||!ack||status.state==='running'" @click="run(false)">启动原生更新</button><button class="pill" :disabled="busy" @click="selected=null;ack=false">取消</button></div>
    </template>
  </div>
</template>
