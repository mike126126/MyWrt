<script setup lang="ts">
import {computed,onMounted,onBeforeUnmount,ref,watch} from 'vue'
import {api} from '@/api'
import {useAuthStore} from '@/stores/auth'
import {ApiError,describeError} from '@/api/errors'
import type {WirelessRow} from '@/api/wireless-config'
const props=defineProps<{guestOnly?:boolean}>()
const auth=useAuthStore()
const state=ref<Awaited<ReturnType<typeof api.wireless.read>>|null>(null)
const selected=ref<WirelessRow|null>(null),ssid=ref(''),hidden=ref(false),isolate=ref(false),ack=ref(false),key=ref(''),encryption=ref(''),toggleAp=ref<WirelessRow|null>(null)
const radios=ref<Awaited<ReturnType<typeof api.wireless.radios>>|null>(null),radio=ref(''),radioDisabled=ref(false),auto=ref(false)
const roaming=ref<Awaited<ReturnType<typeof api.wireless.roaming>>|null>(null),roamSection=ref(''),roamK=ref(false),roamV=ref(false)
const radioAdvanced=ref<Awaited<ReturnType<typeof api.wireless.radioAdvanced>>|null>(null),width=ref(''),dfsChoice=ref('')
const channels=ref<string[]>([]),fixedChannel=ref(''),channelError=ref('')
const guest=ref<Awaited<ReturnType<typeof api.wireless.guestOptions>>|null>(null),guestDevice=ref(''),guestSsid=ref(''),guestKey=ref(''),creating=ref(false)
const busy=ref(false),error=ref(''),message=ref('')
const pending=ref(api.transaction.currentPending()),now=ref(Date.now())
const seconds=computed(()=>Math.max(0,Math.ceil(((pending.value?.deadline??0)-now.value)/1000)))
const rows=computed(()=>state.value?.rows.filter(r=>!props.guestOnly||r.guest)??[])
let active=true
let timer:ReturnType<typeof setInterval>|undefined
function clear(){state.value=null;roaming.value=null;roamSection.value='';selected.value=null;toggleAp.value=null;encryption.value='';ssid.value='';ack.value=false;key.value='';radios.value=null;guest.value=null;guestKey.value='';creating.value=false;radio.value='';channels.value=[];radioAdvanced.value=null;width.value='';dfsChoice.value='';fixedChannel.value='';channelError.value=''}
watch(()=>auth.canManage,v=>{if(!v)clear()})
async function refresh(){
  if(!active||!auth.canManage||auth.isMockMode||busy.value)return
  busy.value=true;error.value='';selected.value=null
  try{const [r,a,g,m]=await Promise.allSettled([api.wireless.read(),api.wireless.radios(),props.guestOnly?api.wireless.guestOptions():Promise.resolve(null),props.guestOnly?Promise.resolve(null):api.wireless.roaming()]);if(active&&auth.canManage){if(r.status==='fulfilled')state.value=r.value;else throw r.reason;if(a.status==='fulfilled')radios.value=a.value;if(g.status==='fulfilled')guest.value=g.value;if(m.status==='fulfilled')roaming.value=m.value}}
  catch(e){if(active)error.value=e instanceof ApiError?e.message:describeError(e)}
  finally{if(active)busy.value=false}
}
function edit(r:WirelessRow){
  if(!r.editable||!state.value?.canWrite||pending.value)return
  selected.value=r;toggleAp.value=null;encryption.value=r.encryption;key.value='';ssid.value=r.ssid;hidden.value=r.hidden===true;isolate.value=r.isolated===true;ack.value=false
}
async function perform(fn:()=>Promise<unknown>,msg:string){
  if(!active||!auth.canManage||auth.isMockMode||busy.value)return
  busy.value=true;error.value='';message.value=''
  try{await fn();if(active){message.value=msg;selected.value=null;toggleAp.value=null;creating.value=false;radio.value='';ack.value=false}}
  catch(e){if(active)error.value=e instanceof ApiError?e.message:describeError(e)}
  finally{if(active){busy.value=false;pending.value=api.transaction.currentPending();now.value=Date.now();if(!pending.value&&!error.value)await refresh()}}
}
async function chooseRadio(section:string,disabled:boolean){
  radio.value=section;radioDisabled.value=disabled;auto.value=false;ack.value=false;channels.value=[];fixedChannel.value='';channelError.value='';busy.value=true
  try{const [rows,adv]=await Promise.allSettled([api.wireless.channels(section),api.wireless.radioAdvanced(section)]);if(active&&auth.canManage&&radio.value===section){if(rows.status==='fulfilled')channels.value=rows.value;if(adv.status==='fulfilled')radioAdvanced.value=adv.value}}catch(e){if(active)channelError.value=describeError(e)}finally{if(active)busy.value=false}
}
function save(){
  const r=selected.value
  if(!r||!ack.value)return
  const nextKey=key.value;key.value=''
  void perform(()=>api.wireless.edit(r,ssid.value,hidden.value,isolate.value,nextKey,encryption.value),'临时配置已应用；请确认无线连接正常后保留。')
}
function chooseRoam(section:string){const r=roaming.value?.rows.find(r=>r.section===section);roamSection.value=section;roamK.value=r?.k??false;roamV.value=r?.v??false;ack.value=false}
function saveRoam(){const r=roaming.value?.rows.find(r=>r.section===roamSection.value);if(!r||!ack.value)return;const {k,neighbor,beacon,v,ft,known}=r;void perform(()=>api.wireless.setRoaming(r.section,{k,neighbor,beacon,v,ft,known},roamK.value,roamV.value),'临时应用漫游辅助，请验证后确认')}
function saveGuest(){if(!ack.value)return;const k=guestKey.value;guestKey.value='';void perform(()=>api.wireless.createGuest(guestDevice.value,guestSsid.value,k),'临时访客 AP 已应用，请验证隔离和网络')}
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
      <p class="sub">支持现有 LAN/guest AP 名称、隐藏、访客客户端隔离和 WPA2/WPA3 密码替换；射频支持启停及自动信道。已有独立 guest 网络时可新增 AP，不自动创建防火墙或 DHCP。隐藏 SSID 不等于安全，客户端隔离不等于防火墙隔离。</p>
      <button class="link" :disabled="busy" @click="refresh">{{ busy?'读取中…':'重新读取无线配置' }}</button>
      <div v-for="r in rows" :key="r.section" class="entry">
        <b>{{ r.ssid||r.section }}</b>
        <div>{{ r.device }} · {{ r.mode }} · {{ r.networks.join(', ')||'未知网络' }}</div>
        <small>隐藏：{{ r.hidden===null?'未明确配置':r.hidden?'是':'否' }} · 客户端隔离：{{ r.isolated===null?'未明确配置':r.isolated?'是':'否' }}</small>
        <button v-if="state?.canWrite&&r.mode==='ap'&&r.networks.length===1&&['lan','guest'].includes(r.networks[0]??'')" class="pill" :disabled="busy" @click="toggleAp=r;selected=null;ack=false">{{ r.disabled?'启用':'停用' }} AP</button>
        <button v-if="state?.canWrite&&r.editable" class="pill" :disabled="busy" @click="edit(r)">编辑</button>
      </div>
      <p v-if="state&&!rows.length" class="sub">没有匹配的无线接口配置。</p>
      <template v-if="!guestOnly&&radios">
        <h3>射频配置</h3>
        <div v-for="r in radios.rows" :key="r.section" class="entry">
          <b>{{ r.section }} · {{ r.band||'未知频段' }}</b><div>信道 {{ r.channel||'未知' }} · {{ r.htmode||'未知' }} · {{ r.country||'未设置国家码' }}</div>
          <button v-if="radios.canWrite" class="pill" :disabled="busy" @click="chooseRadio(r.section,r.disabled===true)">配置射频</button>
        </div>
        <div v-if="radio" class="entry">
          <label class="row"><input v-model="radioDisabled" type="checkbox">禁用射频</label>
          <label class="row"><input v-model="auto" type="checkbox" @change="fixedChannel='';width='';dfsChoice=''">使用自动信道</label>
          <p v-if="channelError" class="sub">{{ channelError }}</p><label v-if="channels.length&&!auto">固定信道（实际硬件支持的 2.4/5 GHz 非 DFS 20 MHz）<select v-model="fixedChannel"><option value="">保持现状</option><option v-for="c in channels" :key="c">{{ c }}</option></select></label>
          <template v-if="radioAdvanced&&(auto||radioAdvanced.auto)&&!fixedChannel"><label v-if="radioAdvanced.widths.length">自动信道带宽<select v-model="width"><option value="">保持现状</option><option v-for="w in radioAdvanced.widths" :key="w">{{ w }}</option></select></label><label v-if="radioAdvanced.dfs!==null">5 GHz DFS 自动选频<select v-model="dfsChoice"><option value="">保持现状</option><option value="exclude">排除 DFS</option><option value="allow">允许原生 DFS/CAC</option></select></label><p class="sub">保留国家码和无线制式；DFS 由驱动执行雷达检查，6 GHz 仅在现有 SAE+PMF 配置满足条件时调整自动选频带宽。不得视为固定 DFS 信道支持。</p></template>
          <label class="row"><input v-model="ack" type="checkbox">已准备备用管理连接</label>
          <button class="primary" :disabled="busy||!ack" @click="perform(()=>api.wireless.setRadio(radio,radioDisabled,auto,fixedChannel,width,dfsChoice?dfsChoice==='exclude':null),'临时应用射频配置')">临时应用</button>
        </div>
      </template>
      <div v-if="!guestOnly&&roaming" class="entry">
        <h3>漫游辅助（802.11k/v）</h3>
        <p class="sub">需完整 hostapd/wpad 及客户端支持。不会自动配置跨 AP 邻居数据库、802.11r 密钥或漫游控制器；保留现有 802.11r 状态。</p>
        <div v-for="r in roaming.rows" :key="r.section" class="line"><b>{{ r.ssid }}</b><div>k {{ r.k?'开':'关' }} · v {{ r.v?'开':'关' }} · r {{ r.ft?'开':'关' }}</div><button v-if="roaming.canWrite&&r.known" class="pill" :disabled="busy" @click="chooseRoam(r.section)">设置 k/v</button></div>
        <div v-if="roamSection"><label class="row"><input v-model="roamK" type="checkbox">802.11k 邻居与信标报告</label><label class="row"><input v-model="roamV" type="checkbox">802.11v BSS 转换</label><label class="row"><input v-model="ack" type="checkbox">准备备用管理连接</label><button class="primary" :disabled="busy||!ack" @click="saveRoam">临时应用</button><button class="pill" :disabled="busy" @click="roamSection=''">取消</button></div>
      </div>
      <template v-if="guestOnly&&guest">
        <button v-if="guest.ready&&guest.canWrite&&guest.radios.length" class="pill" :disabled="busy" @click="creating=true;ack=false">新增访客 AP</button>
        <p v-else class="sub">新建 AP 需要已有独立 guest 网络、拒绝入站/转发的 guest 防火墙区域和 DHCP；不自动改变网络拓扑。</p>
        <div v-if="creating" class="entry">
          <label>射频<select v-model="guestDevice"><option value="">选择</option><option v-for="r in guest.radios" :key="r">{{ r }}</option></select></label>
          <label>名称<input v-model="guestSsid"></label><label>WPA2 密码<input v-model="guestKey" type="password" autocomplete="new-password"></label>
          <label class="row"><input v-model="ack" type="checkbox">确认已有访客网络并准备备用连接</label>
          <button class="primary" :disabled="busy||!ack||!guestDevice||!guestSsid||!guestKey" @click="saveGuest">临时创建</button>
          <button class="pill" @click="creating=false;guestKey=''">取消</button>
        </div>
      </template>
      <div v-if="toggleAp" class="entry"><b>{{ toggleAp.disabled?'启用':'停用' }} {{ toggleAp.ssid }}</b><label class="row"><input v-model="ack" type="checkbox">已准备备用有线管理连接</label><button class="primary" :disabled="busy||!ack" @click="perform(()=>api.wireless.setApEnabled(toggleAp!.section,!toggleAp!.disabled,!!toggleAp!.disabled),'临时修改 AP 状态，请验证后确认')">临时应用</button><button class="pill" :disabled="busy" @click="toggleAp=null;ack=false">取消</button></div>
      <div v-if="selected" class="entry">
        <label>无线名称<input v-model="ssid" :disabled="busy"></label>
        <label v-if="selected.keyEditable">个人加密方式<select v-model="encryption" :disabled="busy"><option value="psk2">WPA2</option><option value="sae-mixed">WPA2/WPA3 混合</option><option value="sae">WPA3</option></select></label>
        <label v-if="selected.keyEditable">新密码（留空不修改）<input v-model="key" type="password" autocomplete="new-password" :disabled="busy"></label>
        <label class="row"><input v-model="hidden" type="checkbox" :disabled="busy">隐藏 SSID</label>
        <label v-if="selected.guest" class="row"><input v-model="isolate" type="checkbox" :disabled="busy">客户端隔离</label>
        <label class="row"><input v-model="ack" type="checkbox" :disabled="busy">我已准备有线或其他管理连接，了解无线重载可能使当前连接断开。</label>
        <button class="primary" :disabled="busy||!ack||!ssid.trim()||(encryption!==selected.encryption&&!key)" @click="save">临时应用</button>
        <button class="pill" :disabled="busy" @click="selected=null;key=''">取消</button>
      </div>
    </template>
  </template>
</template>
