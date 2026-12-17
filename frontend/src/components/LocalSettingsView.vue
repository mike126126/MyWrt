<script setup lang="ts">
import {computed,onMounted,onBeforeUnmount,ref} from 'vue'
import {api} from '@/api'
import {useAuthStore} from '@/stores/auth'
import {ApiError,describeError} from '@/api/errors'
const props=defineProps<{mode:'domains'|'time'|'services'}>()
const auth=useAuthStore()
const dns=ref<Awaited<ReturnType<typeof api.localSettings.domains>>|null>(null)
const ntp=ref<Awaited<ReturnType<typeof api.localSettings.ntp>>|null>(null)
const timezone=ref<Awaited<ReturnType<typeof api.localSettings.timezone>>|null>(null)
const zone=ref(''),zoneError=ref(''),ntpAck=ref(false)
const services=ref<Awaited<ReturnType<typeof api.localSettings.services>>>([])
const name=ref(''),ip=ref(''),servers=ref(''),search=ref('')
const busy=ref(false),error=ref(''),message=ref('')
const startupEdit=ref<{name:string;enabled:boolean;running?:boolean}|null>(null)
const pending=ref(api.transaction.currentPending()),now=ref(Date.now())
const seconds=computed(()=>Math.max(0,Math.ceil(((pending.value?.deadline??0)-now.value)/1000)))
const shown=computed(()=>services.value.filter(s=>s.name.toLowerCase().includes(search.value.toLowerCase())))
let active=true
let timer:ReturnType<typeof setInterval>|undefined
async function refresh(){
  if(!active||!auth.canManage||auth.isMockMode||busy.value)return
  busy.value=true;error.value='';zoneError.value='';startupEdit.value=null
  try {
    if(props.mode==='domains'){const v=await api.localSettings.domains();if(active&&auth.canManage)dns.value=v}
    else if(props.mode==='time'){
      const [n,z]=await Promise.allSettled([api.localSettings.ntp(),api.localSettings.timezone()])
      if(active&&auth.canManage){
        if(n.status==='fulfilled'){ntp.value=n.value;servers.value=n.value.servers.join('\n')}
        else error.value=describeError(n.reason)
        if(z.status==='fulfilled'){timezone.value=z.value;zone.value=z.value.current}
        else zoneError.value=describeError(z.reason)
      }
    }
    else {const v=await api.localSettings.services();if(active&&auth.canManage)services.value=v}
  }catch(e){if(active)error.value=e instanceof ApiError?e.message:describeError(e)}
  finally{if(active)busy.value=false}
}
async function perform(fn:()=>Promise<unknown>,msg:string){
  if(!active||busy.value||!auth.canManage||auth.isMockMode)return
  busy.value=true;error.value='';message.value=''
  try{await fn();if(active)message.value=msg}
  catch(e){if(active)error.value=e instanceof ApiError?e.message:describeError(e)}
  finally{if(active){busy.value=false;pending.value=api.transaction.currentPending();now.value=Date.now();if(!pending.value&&!error.value)await refresh()}}
}
function saveStartup(){
  const edit=startupEdit.value
  if(!edit)return
  startupEdit.value=null
  if(edit.running!==undefined)void perform(()=>api.localSettings.setAccountingRunning(edit.name,edit.running!,!edit.running),'已重新读取并核对计量服务运行状态。')
  else void perform(()=>api.localSettings.setAccountingStartup(edit.name,edit.enabled,!edit.enabled),'已重新读取并核对自启状态；当前服务运行状态未修改。')
}
onMounted(()=>{void refresh();timer=setInterval(()=>{now.value=Date.now();pending.value=api.transaction.currentPending()},1000)})
onBeforeUnmount(()=>{active=false;if(timer)clearInterval(timer);dns.value=null;ntp.value=null;timezone.value=null;services.value=[]})
</script>
<template>
  <p v-if="auth.isMockMode" class="sub">仅在真实路由器模式开放。</p>
  <template v-else-if="auth.canManage">
    <p v-if="error" class="banner error" role="alert">{{ error }}</p>
    <p v-if="message" class="banner" role="status">{{ message }}</p>
    <div v-if="pending" class="entry">
      <b>{{ pending.label }}</b>
      <p>临时配置，剩余确认时间约 {{ seconds }} 秒。未确认由原生 rpcd 尝试回滚，请勿重启。</p>
      <div class="row" style="gap:8px;flex-wrap:wrap">
        <button class="primary" :disabled="busy||seconds===0" @click="perform(()=>api.transaction.finish(true),'路由器已确认保留')">确认保留</button>
        <button class="pill" :disabled="busy||seconds===0" @click="perform(()=>api.transaction.finish(false),'路由器已返回回滚成功')">立即回滚</button>
        <button v-if="seconds===0" class="pill" :disabled="busy||now<pending.recoverAfter" @click="perform(()=>api.transaction.cleanup(),'已清理本次暂存')">清理暂存</button>
      </div>
    </div>
    <template v-else>
      <button class="link" :disabled="busy" @click="refresh">{{ busy?'读取中…':'重新读取' }}</button>
      <template v-if="mode==='domains'&&dns">
        <h3>局域网自定义 DNS</h3>
        <p class="sub">写入原生 dnsmasq domain 记录（IPv4）。Nikki、DoH 或其他 DNS 接管可能绕过此记录，需在对应插件中另行核对；不自动改动插件配置。</p>
        <div v-for="r in dns.entries" :key="r.section" class="entry">
          <b>{{ r.name||'未知域名' }}</b><div>{{ r.ip||'其他记录格式' }}</div>
          <button v-if="r.managed" class="pill" :disabled="busy||!dns.supported||!dns.canWrite" @click="perform(()=>api.localSettings.removeDomain(r.section,r.name,r.ip),'临时移除，核对后确认')">临时移除</button>
          <small v-else>原生记录（只读）</small>
        </div>
        <p v-if="!dns.entries.length" class="sub">暂无 domain 记录。</p>
        <template v-if="dns.supported&&dns.canWrite">
          <label>完整域名<input v-model="name" placeholder="nas.example.com" :disabled="busy"></label>
          <label>IPv4 地址<input v-model="ip" placeholder="192.168.88.10" :disabled="busy"></label>
          <button class="primary" :disabled="busy||!name.trim()||!ip.trim()" @click="perform(()=>api.localSettings.addDomain(name,ip.trim()),'临时应用，核对解析结果后确认')">临时添加解析</button>
        </template>
        <p v-else class="sub">多实例或非标准配置、无写权限时只读。</p>
      </template>
      <template v-else-if="mode==='time'">
        <template v-if="ntp">
          <div class="row between line"><small>路由器时间（转换为浏览器时区）</small><span>{{ ntp.timestamp?new Date(ntp.timestamp*1000).toLocaleString():'未知' }}</span></div>
          <div class="row between line"><small>NTP 客户端配置</small><span>{{ ntp.enabled===null?'未知':ntp.enabled?'启用':'关闭' }}</span></div>
          <p class="sub">可更换服务器及标准 NTP 客户端开关，不直接修改系统时钟。关闭同步可能影响证书验证和计划任务。</p>
          <label>服务器（每行一个）<textarea v-model="servers" rows="5" :disabled="busy||!ntp.supported||!ntp.canWrite" /></label>
          <button class="primary" :disabled="busy||!ntp.supported||!ntp.canWrite||!servers.trim()" @click="perform(()=>api.localSettings.setNtp(servers),'临时应用，核对后确认')">临时保存 NTP</button>
          <template v-if="ntp.explicitEnabled!==null"><label class="row"><input v-model="ntpAck" type="checkbox">确认修改时间同步状态</label><button class="pill" :disabled="busy||!ntpAck||!ntp.canWrite" @click="perform(()=>api.localSettings.setNtpEnabled(ntp!.explicitEnabled!,!ntp!.explicitEnabled),'临时应用 NTP 开关，请核对后确认');ntpAck=false">{{ ntp.explicitEnabled?'关闭':'启用' }} NTP 客户端</button></template>
        </template>
        <p v-if="zoneError" class="banner">{{ zoneError }}</p>
        <div v-if="timezone" class="entry">
          <h3>系统时区</h3>
          <p class="sub">当前：{{ timezone.current||'未知' }}。修改会影响本地时间显示及按当地时间运行的计划任务，不直接设置系统时钟。</p>
          <select v-model="zone" aria-label="系统时区" :disabled="busy||!timezone.canWrite">
            <option value="">请选择时区</option>
            <option v-for="z in timezone.zones" :key="z.name" :value="z.name">{{ z.name }}</option>
          </select>
          <button class="primary" :disabled="busy||!timezone.canWrite||!zone||zone===timezone.current" @click="perform(()=>api.localSettings.setTimezone(zone),'临时时区配置已应用，请核对后确认')">临时应用时区</button>
        </div>
      </template>
      <template v-else-if="mode==='services'">
        <p class="sub">开机自启不等同于当前运行。仅允许修改已安装 vnStat / nlbwmon 计量服务的开机自启及启动、停止；不会操作网络或核心服务。其他服务使用原生页面。</p>
        <input v-model="search" type="search" placeholder="搜索启动项" aria-label="搜索启动项">
        <div v-for="s in shown" :key="s.name" class="row between line">
          <span>{{ s.name }}</span><small>{{ s.enabled===null?'未知':s.enabled?'已启用':'未启用' }} · 顺序 {{ s.index }}</small>
          <button v-if="s.canChange&&s.enabled!==null" class="pill" :disabled="busy" @click="startupEdit={name:s.name,enabled:s.enabled}">修改自启</button>
          <button v-if="s.canChange&&s.enabled!==null&&s.running!==null" class="pill" :disabled="busy" @click="startupEdit={name:s.name,enabled:s.enabled,running:s.running}">{{ s.running?'停止':'启动' }}</button>
        </div>
        <div v-if="startupEdit" class="entry">
          <b>{{ startupEdit.name }}：{{ startupEdit.running!==undefined?(startupEdit.running?'停止服务':'启动服务'):(startupEdit.enabled?'关闭开机自启':'启用开机自启') }}</b>
          <p class="sub">此操作没有 UCI 自动回滚；停止服务或关闭自启可能中断计量。</p>
          <button class="primary" :disabled="busy" @click="saveStartup">确认修改</button>
          <button class="pill" :disabled="busy" @click="startupEdit=null">取消</button>
        </div>
        <p v-if="!busy&&!shown.length" class="sub">没有匹配的启动项。</p>
      </template>
    </template>
  </template>
</template>
