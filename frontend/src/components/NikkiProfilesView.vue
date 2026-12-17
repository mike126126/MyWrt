<script setup lang="ts">
import {onMounted,onBeforeUnmount,ref,watch} from 'vue'
import {api} from '@/api'
import {useAuthStore} from '@/stores/auth'
import {ApiError,describeError} from '@/api/errors'
const props=defineProps<{blocked:boolean}>(),auth=useAuthStore()
const data=ref<Awaited<ReturnType<typeof api.nikkiProfiles.read>>|null>(null)
const id=ref(''),url=ref(''),agent=ref('mihomo'),prefer=ref('remote'),creating=ref(false),editing=ref(false),removing=ref(''),ack=ref(false),busy=ref(false),error=ref(''),message=ref('')
let active=true
function clear(){url.value='';editing.value=false;removing.value='';ack.value=false;id.value=''}
watch(()=>auth.canManage,v=>{if(!v){clear();data.value=null}})
watch(()=>props.blocked,v=>{if(v)clear();else void load()})
async function load(){if(!active||busy.value||props.blocked||!auth.canManage||auth.isMockMode)return;busy.value=true;error.value='';try{const r=await api.nikkiProfiles.read();if(active&&auth.canManage)data.value=r}catch(e){if(active)error.value=e instanceof ApiError?e.message:describeError(e)}finally{if(active)busy.value=false}}
function begin(row?:NonNullable<typeof data.value>['rows'][number]){clear();creating.value=!row;id.value=row?.id??'';agent.value=row?.agent||'mihomo';prefer.value=row?.prefer||'remote';editing.value=true}
async function run(fn:()=>Promise<unknown>,msg:string){if(!active||busy.value||props.blocked||!auth.canManage||!ack.value)return;busy.value=true;error.value='';message.value='';try{await fn();if(active){message.value=msg;clear()}}catch{if(active)error.value='订阅操作未确认成功，请检查输入、权限或插件原生页面；不要重复执行。'}finally{url.value='';ack.value=false;if(active){busy.value=false;if(!api.transaction.currentPending())await load()}}}
function save(){const value=url.value;url.value='';void run(()=>api.nikkiProfiles.save(id.value,value,agent.value,prefer.value,creating.value),'临时订阅配置已应用，请在上方确认或回滚')}
onMounted(()=>void load());onBeforeUnmount(()=>{active=false;clear();data.value=null})
</script>
<template>
  <div class="entry">
    <h3>订阅与配置选择</h3>
    <p class="sub">仅显示订阅名称、流量与时间信息，不回显已有订阅链接、请求头或代理密钥。更新由 Nikki 原生服务执行，可能联网或影响代理，请准备备用管理连接。</p>
    <p v-if="error" class="banner error">{{ error }}</p><p v-if="message" class="banner">{{ message }}</p>
    <button class="link" :disabled="busy||blocked" @click="load">重新读取订阅</button>
    <template v-if="data">
      <p>当前订阅：{{ data.active||'未选择订阅或使用本地配置' }}</p>
      <label class="row"><input v-model="ack" type="checkbox" :disabled="busy||blocked">确认本次操作及备用管理连接</label>
      <div v-for="r in data.rows" :key="r.id" class="entry">
        <b>{{ r.id }}</b><div>已用 {{ r.used||'未知' }} / {{ r.total||'未知' }}</div><small>到期 {{ r.expire||'未知' }} · 更新 {{ r.updated||'未知' }}</small>
        <div class="row" style="flex-wrap:wrap">
          <button v-if="r.editable&&data.canSet" class="pill" :disabled="busy||blocked" @click="begin(r)">更换订阅地址</button>
          <button v-if="r.configured&&data.canUpdate" class="pill" :disabled="busy||blocked||!ack" @click="run(()=>api.nikkiProfiles.update(r.id),'原生更新返回成功，已重新读取订阅；请验证节点可用性')">更新订阅</button>
          <button v-if="r.configured&&data.canSet&&data.active!==r.id" class="pill" :disabled="busy||blocked||!ack" @click="run(()=>api.nikkiProfiles.activate(r.id),'临时切换订阅，请核对后确认')">选择配置</button>
          <button v-if="data.canRemove&&data.active!==r.id" class="pill" :disabled="busy||blocked" @click="clear();removing=r.id">删除订阅</button>
        </div>
      </div>
      <div v-if="removing&&!blocked" class="entry"><b>删除 {{ removing }}</b><p class="sub">只删除未使用且没有请求头的订阅配置，不删除下载文件。请确认已保存订阅地址。</p><button class="primary" :disabled="busy||!ack" @click="run(()=>api.nikkiProfiles.remove(removing),'临时删除订阅，请确认或回滚')">临时删除</button><button class="pill" :disabled="busy" @click="clear">取消</button></div>
      <button v-if="data.canAdd" class="pill" :disabled="busy||blocked" @click="begin()">新增订阅</button>
      <div v-if="editing&&!blocked" class="entry">
        <label>订阅名称<input v-model="id" :disabled="busy||!creating" maxlength="48"></label>
        <label>新 HTTPS 订阅链接<input v-model="url" type="password" autocomplete="new-password" :disabled="busy" maxlength="2048"></label>
        <label>User-Agent<select v-model="agent"><option>mihomo</option><option>clash.meta</option><option>clash</option></select></label>
        <label>优先<select v-model="prefer"><option value="remote">远程</option><option value="local">本地</option></select></label>
        <button class="primary" :disabled="busy||!ack||!id||!url" @click="save">临时保存</button><button class="pill" :disabled="busy" @click="clear">取消</button>
      </div>
      <p class="sub">请求头、正在使用的订阅删除、本地 YAML 及复杂配置保留原生管理。</p>
    </template>
  </div>
</template>
