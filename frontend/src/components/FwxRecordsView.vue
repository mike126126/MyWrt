<script setup lang="ts">
import {onMounted,onBeforeUnmount,ref,watch} from 'vue'
import {api} from '@/api'
import {useAuthStore} from '@/stores/auth'
import {ApiError,describeError} from '@/api/errors'
const props=defineProps<{mode:'category'|'history'|'visits'|'classes'|'custom'|'feature'}>()
const auth=useAuthStore()
const category=ref<Awaited<ReturnType<typeof api.fwxRecords.category>>|null>(null),visits=ref<Awaited<ReturnType<typeof api.fwxRecords.visits>>|null>(null),history=ref<Awaited<ReturnType<typeof api.fwxRecords.history>>|null>(null),classes=ref<Awaited<ReturnType<typeof api.fwxRecords.classes>>|null>(null),custom=ref<Awaited<ReturnType<typeof api.fwxRecords.custom>>|null>(null),feature=ref<Awaited<ReturnType<typeof api.fwxRecords.feature>>|null>(null)
const candidates=ref<Awaited<ReturnType<typeof api.fwxRecords.candidates>>>([]),mac=ref(''),period=ref<'daily'|'hourly'>('daily'),historical=ref(false),page=ref(1),busy=ref(false),error=ref('')
let ctrl:AbortController|null=null,active=true
const date=(n:number|null)=>n===null||n===0?'未知':new Date(n*1000).toLocaleString()
function clear(){ctrl?.abort();category.value=null;visits.value=null;history.value=null;classes.value=null;custom.value=null;feature.value=null;candidates.value=[];mac.value=''}
watch(()=>auth.canManage,v=>{if(!v){clear();busy.value=false}})
async function load(){
  if(!active||!auth.canManage||auth.isMockMode||busy.value)return
  ctrl?.abort();const c=new AbortController();ctrl=c;busy.value=true;error.value=''
  const valid=()=>active&&!c.signal.aborted&&auth.canManage
  try{
    if(props.mode==='category'){const r=await api.fwxRecords.category(period.value,c.signal);if(valid())category.value=r}
    else if(props.mode==='visits'){const r=await api.fwxRecords.visits(historical.value,page.value,c.signal);if(valid()){visits.value=r;page.value=r.page}}
    else if(props.mode==='history'){
      if(!candidates.value.length){const r=await api.fwxRecords.candidates();if(valid())candidates.value=r}
      if(mac.value){const r=await api.fwxRecords.history(mac.value,c.signal);if(valid())history.value=r}
    }else if(props.mode==='classes'){const r=await api.fwxRecords.classes(c.signal);if(valid())classes.value=r}
    else if(props.mode==='custom'){const r=await api.fwxRecords.custom(c.signal);if(valid())custom.value=r}
    else {const r=await api.fwxRecords.feature(c.signal);if(valid())feature.value=r}
  }catch(e){if(valid())error.value=e instanceof ApiError?e.message:describeError(e)}
  finally{if(active&&!c.signal.aborted)busy.value=false}
}
onMounted(()=>void load());onBeforeUnmount(()=>{active=false;clear()})
</script>
<template>
  <p v-if="auth.isMockMode" class="sub">仅在真实路由器读取插件记录。</p>
  <template v-else-if="auth.canManage">
    <p class="sub">数据来自当前安装的 FWX 原生接口。无记录不等于无上网活动；代理、卸载、停用记录及特征库差异可能影响覆盖率。</p>
    <p v-if="error" class="banner error">{{ error }}</p>
    <template v-if="mode==='category'">
      <label>统计周期<select v-model="period" :disabled="busy" @change="load"><option value="daily">每日</option><option value="hourly">小时</option></select></label>
      <p class="sub">应用分类累计识别时长，不是字节流量；零值占位不作为实际记录。</p>
      <div v-for="r in category??[]" :key="r.id??r.name" class="row between line"><b>{{ r.name }}</b><span>{{ r.seconds }} 秒</span></div>
      <p v-if="category&&!category.length">无实际非零统计。</p>
    </template>
    <template v-if="mode==='visits'">
      <label>记录范围<select v-model="historical" :disabled="busy" @change="page=1;visits=null;load()"><option :value="false">当前活动</option><option :value="true">最近 7 日历史</option></select></label>
      <div v-for="(r,i) in visits?.rows??[]" :key="i" class="entry">
        <b>{{ r.app||r.appId||'未知应用' }}</b><div>{{ r.name||r.mac }} · {{ r.seconds??'未知' }} 秒</div><small>{{ date(r.start) }} — {{ date(r.end) }}</small>
      </div>
      <div v-if="visits" class="row between"><button class="pill" :disabled="busy||page<=1" @click="page--;load()">上一页</button><small>{{ page }} / {{ visits.pages }} · {{ visits.total }} 项</small><button class="pill" :disabled="busy||page>=visits.pages" @click="page++;load()">下一页</button></div>
    </template>
    <template v-if="mode==='history'">
      <label>设备<select v-model="mac" :disabled="busy" @change="history=null;load()"><option value="">请选择当前 DHCP 设备</option><option v-for="d in candidates" :key="d.mac" :value="d.mac">{{ d.name||d.mac }} · {{ d.ip }}</option></select></label>
      <div v-for="(r,i) in history?.rows??[]" :key="i" class="row between line"><small>{{ r.label||date(r.time) }}</small><span>原生事件类型 {{ r.type??'未知' }} · {{ r.duration??'未知' }} 秒</span></div>
      <p v-if="history" class="sub">共 {{ history.total }} 项，最多显示 200 项。</p>
    </template>
    <template v-if="mode==='classes'"><div v-for="r in classes??[]" :key="r.id??r.name" class="row between line"><b>{{ r.name }}</b><small>ID {{ r.id??'未知' }}</small></div></template>
    <template v-if="mode==='custom'"><div v-for="r in custom??[]" :key="r.id??r.name" class="entry"><b>{{ r.name }}</b><div>应用 ID {{ r.id??'未知' }} · 分类 {{ r.category??'未知' }} · 特征 {{ r.features??'未知' }} 项</div></div><p class="sub">自定义特征编辑仍走原生管理，避免覆盖未识别的匹配字段。</p></template>
    <template v-if="mode==='feature'&&feature"><p>已加载：{{ feature.loaded===null?'未知':feature.loaded?'是':'否' }} · {{ feature.version||'未知版本' }}</p><p>格式 {{ feature.format||'未知' }} · 应用 {{ feature.count??'未知' }}</p><p class="sub">在线更新保留原生插件流程，不读取授权令牌或自动访问第三方服务。</p></template>
    <button class="link" :disabled="busy" @click="load">{{ busy?'读取中…':'重新读取' }}</button>
  </template>
</template>
