<script setup lang="ts">
import {computed,onMounted,onBeforeUnmount,ref,watch} from 'vue'
import {api} from '@/api'
import {useAuthStore} from '@/stores/auth'
import {ApiError,describeError} from '@/api/errors'
import type {FilterRow,FilterInput,FilterSchedule} from '@/api/fwx-native'
const auth=useAuthStore()
const data=ref<Awaited<ReturnType<typeof api.fwxNative.filters>>|null>(null),selected=ref<FilterRow|null>(null),editing=ref(false)
const name=ref(''),scope=ref<1|2>(2),mac=ref(''),enabled=ref(true),quic=ref(false),ids=ref(''),ack=ref(false)
let scheduleKey=0
const defaultSchedule=():FilterSchedule=>({weekdays:[0,1,2,3,4,5,6],start_time:'08:00',end_time:'22:00'})
const schedules=ref<(FilterSchedule & {key:number})[]>([])
function addSchedule(){if(schedules.value.length<7)schedules.value.push({...defaultSchedule(),key:++scheduleKey})}
function removeSchedule(index:number){if(schedules.value.length>1)schedules.value.splice(index,1)}
const busy=ref(false),error=ref(''),message=ref('')
let active=true
function clear(){data.value=null;selected.value=null;editing.value=false;ack.value=false;mac.value='';ids.value='';schedules.value=[]}
watch(()=>auth.canManage,v=>{if(!v)clear()})
async function load(){if(!active||!auth.canManage||busy.value)return;busy.value=true;error.value='';try{const r=await api.fwxNative.filters();if(active&&auth.canManage)data.value=r}catch(e){if(active)error.value=e instanceof ApiError?e.message:describeError(e)}finally{if(active)busy.value=false}}
function begin(r:FilterRow|null){selected.value=r;editing.value=true;name.value=r?.name??'';scope.value=r?.mode??2;mac.value=r?.user_mac??'';enabled.value=r?.enabled!==0;quic.value=r?.filter_quic===1;ids.value=r?.app_ids.join(', ')??'';schedules.value=(r?.time_rules??[defaultSchedule()]).map(t=>({weekdays:[...t.weekdays],start_time:t.start_time,end_time:t.end_time,key:++scheduleKey}));ack.value=false}
const supported=computed(()=>!selected.value||selected.value.editable)
async function perform(fn:()=>Promise<unknown>){if(!ack.value||busy.value||!auth.canManage)return;busy.value=true;error.value='';message.value='';try{await fn();if(active){message.value='已重新读取并核对原生规则配置，请验证实际过滤效果。';editing.value=false;selected.value=null;ack.value=false}}catch(e){if(active)error.value=(e instanceof ApiError?e.message:describeError(e))+'；若结果不明确，不要重复执行。'}finally{if(active){busy.value=false;await load()}}}
function save(){if(!supported.value)return;const input:FilterInput={name:name.value.trim(),mode:scope.value,user_mac:scope.value===1?'':mac.value,enabled:enabled.value?1:0,filter_quic:quic.value?1:0,time_rules:schedules.value.map(t=>({weekdays:[...t.weekdays],start_time:t.start_time,end_time:t.end_time})),app_ids:ids.value.split(/[\s,]+/).filter(Boolean)};void perform(()=>api.fwxNative.saveFilter(selected.value,input))}
onMounted(()=>void load());onBeforeUnmount(()=>{active=false;clear()})
</script>
<template>
  <template v-if="auth.canManage&&!auth.isMockMode">
    <p class="sub">通过 FWX 原生规则 API 编辑最多 7 个同日时间段的规则。应用 ID 必须来自设备实际特征库；不自动猜测应用分类。时间以路由器时区为准。原生插件直接提交，不支持 UCI 自动回滚。</p>
    <p v-if="error" class="banner error">{{ error }}</p><p v-if="message" class="banner">{{ message }}</p>
    <button class="link" :disabled="busy" @click="load">重新读取</button>
    <div v-for="r in data?.rows??[]" :key="r.id" class="entry">
      <b>{{ r.name||'规则 '+r.id }}</b><div>{{ r.mode===1?'全部设备':r.user_mac }} · {{ r.enabled?'启用':'关闭' }}</div>
      <small>{{ r.app_ids.join(', ')||'非标准规则' }}</small>
      <div v-for="(t,i) in r.time_rules" :key="i" class="sub">{{ t.weekdays.map(d=>'周'+['日','一','二','三','四','五','六'][d]).join('、') }} · {{ t.start_time }}–{{ t.end_time }}</div>
      <button v-if="data?.canWrite&&r.editable" class="pill" :disabled="busy" @click="begin(r)">管理</button>
    </div>
    <button v-if="data?.canWrite" class="pill" :disabled="busy" @click="begin(null)">新增规则</button>
    <div v-if="editing" class="entry">
      <template v-if="supported">
        <label>规则名称<input v-model="name" :disabled="busy"></label>
        <label>设备范围<select v-model.number="scope"><option :value="2">单设备</option><option :value="1">全部设备</option></select></label>
        <label v-if="scope===2">MAC<select v-model="mac"><option value="">请选择</option><option v-if="selected?.user_mac&&!data?.candidates.some(d=>d.mac===selected?.user_mac)" :value="selected.user_mac">{{ selected.user_mac }}</option><option v-for="d in data?.candidates??[]" :key="d.mac" :value="d.mac">{{ d.name||d.mac }} · {{ d.ip }}</option></select></label>
        <label>应用 ID（逗号分隔）<input v-model="ids" placeholder="从特征库取得"></label>
        <div v-for="(t,index) in schedules" :key="t.key" class="entry">
          <div class="row between"><b>时间段 {{ index+1 }}</b><button class="pill" :disabled="busy||schedules.length<=1" @click="removeSchedule(index)">移除</button></div>
          <div class="row" style="flex-wrap:wrap"><label v-for="(d,i) in ['日','一','二','三','四','五','六']" :key="i"><input v-model="t.weekdays" type="checkbox" :value="i" :disabled="busy">周{{ d }}</label></div>
          <label>开始<input v-model="t.start_time" type="time" :disabled="busy"></label><label>结束<input v-model="t.end_time" type="time" :disabled="busy"></label>
        </div>
        <button class="pill" :disabled="busy||schedules.length>=7" @click="addSchedule">添加时间段</button>
        <p class="sub">每段至少选择一天，开始须早于结束；不支持跨午夜单段，请拆分日期并使用原生页面核对边界。</p>
        <label class="row"><input v-model="enabled" type="checkbox">启用规则</label><label class="row"><input v-model="quic" type="checkbox">过滤 QUIC</label>
      </template>
      <p v-else class="sub">非标准规则保留原生编辑，不覆盖未知配置。</p>
      <label class="row"><input v-model="ack" type="checkbox">确认修改范围并准备备用管理连接</label>
      <button v-if="supported" class="primary" :disabled="busy||!ack||schedules.some(t=>!t.weekdays.length||!t.start_time||!t.end_time||t.start_time>=t.end_time)" @click="save">保存规则</button>
      <button v-if="selected" class="pill" :disabled="busy||!ack" @click="perform(()=>api.fwxNative.removeFilter(selected!))">删除规则</button>
      <button class="pill" :disabled="busy" @click="editing=false;selected=null">取消</button>
    </div>
  </template>
</template>
