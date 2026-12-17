<script setup lang="ts">
import {onMounted,onBeforeUnmount,ref,watch} from 'vue'
import {api} from '@/api'
import {useAuthStore} from '@/stores/auth'
import {ApiError,describeError} from '@/api/errors'
import type {CronAction} from '@/api/maintenance'
const props=defineProps<{mode:'speed'|'tasks'|'restart'}>()
const auth=useAuthStore()
const host=ref(''),port=ref('5201'),direction=ref<'upload'|'download'>('download'),rate=ref('100')
const ack=ref(false),busy=ref(false),error=ref(''),message=ref(''),allowed=ref(false)
const result=ref<Awaited<ReturnType<typeof api.maintenance.speed>>|null>(null)
const tasks=ref<Awaited<ReturnType<typeof api.maintenance.tasks>>|null>(null)
const taskAction=ref<CronAction>('vnstat'),taskTime=ref('03:00'),taskDays=ref([0,1,2,3,4,5,6])
const editing=ref<NonNullable<typeof tasks.value>[number]|null>(null),toggleTask=ref<NonNullable<typeof tasks.value>[number]|null>(null),editTime=ref(''),editDays=ref<number[]>([])
const customAction=ref<'add'|'replace'|'delete'|null>(null),customRow=ref<NonNullable<typeof tasks.value>[number]|null>(null),customCommand=ref(''),customTime=ref('03:00'),customDays=ref([0,1,2,3,4,5,6]),customConfirm=ref(''),emptyRevision=ref('')
const week=['日','一','二','三','四','五','六']
let active=true
function clear(){result.value=null;tasks.value=null;editing.value=null;toggleTask.value=null;customAction.value=null;customCommand.value='';customConfirm.value='';emptyRevision.value='';editTime.value='';editDays.value=[];ack.value=false;allowed.value=false}
watch(()=>auth.canManage,v=>{if(!v)clear()})
async function run(fn:()=>Promise<void>){
  if(!active||busy.value||!auth.canManage||auth.isMockMode)return
  busy.value=true;error.value='';message.value=''
  try{await fn()}catch(e){if(active)error.value=e instanceof ApiError?e.message:describeError(e)}
  finally{if(active)busy.value=false}
}
async function refresh(){
  await run(async()=>{
    if(props.mode==='tasks'){const r=await api.maintenance.tasks();if(active&&auth.canManage){tasks.value=r;emptyRevision.value=r.length?'':await api.maintenance.taskRevision()}}
    else if(props.mode==='restart'){const r=await api.maintenance.rebootAllowed();if(active&&auth.canManage)allowed.value=r}
  })
}
function speed(){if(!ack.value)return;void run(async()=>{result.value=null;const r=await api.maintenance.speed(host.value,port.value,direction.value,rate.value);if(active&&auth.canManage)result.value=r})}
function saveTask(remove=false){if(!ack.value)return;const [h,m]=taskTime.value.split(':').map(Number);void run(async()=>{const r=await api.maintenance.changeTask(taskAction.value,h!,m!,remove,remove?[0,1,2,3,4,5,6]:taskDays.value);if(active&&auth.canManage){tasks.value=r;message.value='已核对计划文件并完成原生 cron 重载，实际调度仍需验证。';ack.value=false}})}
function beginEdit(row:NonNullable<typeof tasks.value>[number]){if(!row.editable||!row.revision)return;toggleTask.value=null;editing.value=row;editTime.value=String(row.editable.hour).padStart(2,'0')+':'+String(row.editable.minute).padStart(2,'0');editDays.value=[...row.editable.days];ack.value=false}
function saveExisting(){const row=editing.value;if(!row||!ack.value)return;const [h,m]=editTime.value.split(':').map(Number);void run(async()=>{const r=await api.maintenance.rescheduleTask(row.line,row.revision,h!,m!,editDays.value);if(active&&auth.canManage){tasks.value=r;editing.value=null;ack.value=false;message.value='已核对原任务时间修改及 cron 重载。原命令保留不变。'}})}
function beginToggle(row:NonNullable<typeof tasks.value>[number]){editing.value=null;toggleTask.value=row;ack.value=false}
function saveToggle(){const row=toggleTask.value;if(!row||!ack.value)return;void run(async()=>{const r=await api.maintenance.rescheduleTask(row.line,row.revision,0,0,[],!!row.paused);if(active&&auth.canManage){tasks.value=r;toggleTask.value=null;ack.value=false;message.value='已核对计划任务状态及 cron 重载，原命令未删除。'}})}
function closeCustom(){customAction.value=null;customRow.value=null;customCommand.value='';customConfirm.value='';ack.value=false}
function beginCustom(action:'add'|'replace'|'delete',row?:NonNullable<typeof tasks.value>[number]){closeCustom();editing.value=null;toggleTask.value=null;customAction.value=action;customRow.value=row??null;customTime.value=row?.editable?String(row.editable.hour).padStart(2,'0')+':'+String(row.editable.minute).padStart(2,'0'):'03:00';customDays.value=row?.editable?[...row.editable.days]:[0,1,2,3,4,5,6]}
function saveCustom(){const action=customAction.value,revision=customRow.value?.revision??tasks.value?.[0]?.revision??emptyRevision.value;if(!action||!revision||!ack.value||customConfirm.value!=='CRON')return;const [h,m]=customTime.value.split(':').map(Number),command=customCommand.value;customCommand.value='';void run(async()=>{try{const r=await api.maintenance.rescheduleTask(customRow.value?.line??0,revision,h!,m!,customDays.value,undefined,{action,command});if(active&&auth.canManage){tasks.value=r;emptyRevision.value=r.length?'':await api.maintenance.taskRevision();message.value='原生计划文件写入及重载已核对；实际执行仍待验证。';closeCustom()}}finally{customConfirm.value='';ack.value=false}})}
function reboot(){
  if(!ack.value||!allowed.value)return
  void run(async()=>{
    ack.value=false;allowed.value=false
    try{await api.maintenance.reboot();if(active)message.value='已发送重启请求。请观察连接恢复及路由器运行时间；尚未确认系统已重启。'}
    catch(e){if(active)message.value='重启请求结果不确定，若连接中断请等待设备恢复，不要重复发送。';throw e}
  })
}
onMounted(()=>{if(props.mode!=='speed')void refresh()})
onBeforeUnmount(()=>{active=false;clear()})
</script>
<template>
  <p v-if="auth.isMockMode" class="sub">仅真实路由器可执行系统维护。</p>
  <template v-else-if="auth.canManage">
    <p v-if="error" class="banner error" role="alert">{{ error }}</p>
    <p v-if="message" class="banner" role="status">{{ message }}</p>
    <template v-if="mode==='speed'">
      <p class="sub">使用已安装的 iperf3 测量路由器至你授权的 iperf3 服务端之间的 TCP 吞吐。单连接、5 秒、指定速率上限；不使用第三方公共测速服务，不等同于手机或所有终端的网速。</p>
      <label>服务端域名或 IPv4<input v-model="host" :disabled="busy" placeholder="iperf.example.com"></label>
      <label>端口<input v-model="port" inputmode="numeric" :disabled="busy"></label>
      <label>方向<select v-model="direction" :disabled="busy"><option value="download">下载（服务端到路由器）</option><option value="upload">上传（路由器到服务端）</option></select></label>
      <label>速率上限（Mbps）<select v-model="rate" :disabled="busy"><option v-for="n in ['10','50','100','200','500','1000']" :key="n" :value="n">{{ n }}</option></select></label>
      <label class="row"><input v-model="ack" type="checkbox" :disabled="busy">我拥有或获授权使用此测速服务器，了解会消耗网络带宽。</label>
      <button class="primary" :disabled="busy||!ack||!host.trim()" @click="speed">{{ busy?'测速中…':'开始单次测速' }}</button>
      <div v-if="result" class="entry">
        <b>接收端实际吞吐 {{ (result.receivedBps/1e6).toFixed(2) }} Mbps</b>
        <div>发送端 {{ (result.sentBps/1e6).toFixed(2) }} Mbps · {{ result.seconds.toFixed(1) }} 秒</div>
        <small>重传 {{ result.retransmits??'未知' }} · 传输 {{ (result.bytes/1e6).toFixed(2) }} MB</small>
        <p class="sub">速率可能受配置上限、链路及服务端限制。延迟请使用 Ping。</p>
      </div>
    </template>
    <template v-else-if="mode==='tasks'">
      <p class="sub">读取路由器 root crontab 实际计划，只展示计划时间，不显示可能包含秘密的命令。支持按星期选择 vnStat/nlbwmon 维护任务执行日期，不显示已有任务命令；新增或替换命令须独立确认。普通现有每日/每周任务可修改时间、暂停及恢复，不显示或改写命令；复杂表达式保留原生管理。</p>
      <button class="link" :disabled="busy" @click="refresh">{{ busy?'读取中…':'重新读取' }}</button>
      <div v-for="t in tasks??[]" :key="t.line" class="row between line"><small>第 {{ t.line }} 行</small><span>{{ t.schedule }}{{ t.managed?' · MyWrt '+t.managed:'' }}{{ t.paused?' · 已暂停':'' }}</span><button v-if="t.editable&&t.revision" class="pill" :disabled="busy" @click="beginEdit(t)">调整时间</button><button v-if="(t.editable||t.paused)&&t.revision" class="pill" :disabled="busy" @click="beginToggle(t)">{{ t.paused?'恢复':'暂停' }}</button><button v-if="t.editable&&t.revision" class="pill" :disabled="busy" @click="beginCustom('replace',t)">替换命令</button><button v-if="(t.editable||t.paused)&&t.revision" class="pill" :disabled="busy" @click="beginCustom('delete',t)">删除</button></div>
      <button v-if="tasks?.[0]?.revision||emptyRevision" class="pill" :disabled="busy" @click="beginCustom('add')">新增自定义计划任务</button>
      <div v-if="customAction" class="entry">
        <b>{{ customAction==='add'?'新增':customAction==='replace'?'替换':'删除' }}自定义任务</b><p class="sub">任务以路由器 root 身份在计划时间执行；仅接受管理员明确输入的单行命令，不显示旧命令。请先核对命令及影响。</p>
        <template v-if="customAction!=='delete'"><label>执行时间<input v-model="customTime" type="time"></label><div class="row" style="flex-wrap:wrap"><label v-for="(day,i) in week" :key="i"><input v-model="customDays" type="checkbox" :value="i">周{{ day }}</label></div><label>新命令<input v-model="customCommand" type="password" autocomplete="new-password" maxlength="2048"></label></template>
        <label>输入 CRON 确认<input v-model="customConfirm" autocomplete="off"></label><label class="row"><input v-model="ack" type="checkbox">确认以 root 身份修改计划任务</label><button class="primary" :disabled="busy||!ack||customConfirm!=='CRON'||(customAction!=='delete'&&(!customCommand||!customTime||!customDays.length))" @click="saveCustom">保存</button><button class="pill" :disabled="busy" @click="closeCustom">取消</button>
      </div>
      <div v-if="toggleTask" class="entry"><b>{{ toggleTask.paused?'恢复':'暂停' }}第 {{ toggleTask.line }} 行任务</b><p class="sub">原命令将保留；请确认任务用途以及暂停或恢复的影响。</p><label class="row"><input v-model="ack" type="checkbox">确认本次操作</label><button class="primary" :disabled="busy||!ack" @click="saveToggle">确认</button><button class="pill" :disabled="busy" @click="toggleTask=null;ack=false">取消</button></div>
      <div v-if="editing" class="entry">
        <b>调整第 {{ editing.line }} 行任务</b><p class="sub">仅更改调度时间，原命令及其他行不变；请确认任务用途，避免在不合适的时间执行现有任务。</p>
        <label>执行时间<input v-model="editTime" type="time" :disabled="busy"></label>
        <div class="row" style="flex-wrap:wrap"><label v-for="(day,i) in week" :key="i"><input v-model="editDays" type="checkbox" :value="i" :disabled="busy">周{{ day }}</label></div>
        <label class="row"><input v-model="ack" type="checkbox">确认修改原任务调度时间</label>
        <button class="primary" :disabled="busy||!ack||!editTime||!editDays.length" @click="saveExisting">保存时间</button><button class="pill" :disabled="busy" @click="editing=null;ack=false">取消</button>
      </div>
      <div v-if="tasks&&!editing&&!toggleTask&&!customAction" class="entry">
        <label>维护服务<select v-model="taskAction"><option value="vnstat">vnStat 重载</option><option value="nlbwmon">nlbwmon 重载</option></select></label>
        <label>执行时间（路由器当地时间）<input v-model="taskTime" type="time"></label>
        <div class="row" style="flex-wrap:wrap"><label v-for="(day,i) in week" :key="i"><input v-model="taskDays" type="checkbox" :value="i" :disabled="busy">周{{ day }}</label></div>
        <label class="row"><input v-model="ack" type="checkbox">确认修改 MyWrt 管理的任务，保留其他任务</label>
        <button class="primary" :disabled="busy||!ack||!taskTime||!taskDays.length" @click="saveTask()">保存计划任务</button>
        <button class="pill" :disabled="busy||!ack||!tasks.some(t=>t.managed===taskAction)" @click="saveTask(true)">移除该任务</button>
      </div>
      <p v-if="tasks&&!tasks.length" class="sub">没有计划任务。</p>
    </template>
    <template v-else>
      <p class="sub">重启会中断路由器网络、代理与管理服务。待确认配置或软件包操作期间拒绝重启；请保存其他会话中的配置。此操作不可自动回滚。</p>
      <label class="row"><input v-model="ack" type="checkbox" :disabled="busy">确认现在重启路由器</label>
      <button class="primary" :disabled="busy||!ack||!allowed" @click="reboot">发送原生重启请求</button>
      <p v-if="!allowed&&!busy" class="sub">重启权限未确认或请求已发起。</p>
    </template>
  </template>
</template>
