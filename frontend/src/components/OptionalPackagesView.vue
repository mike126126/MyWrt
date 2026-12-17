<script setup lang="ts">
import {onMounted,onBeforeUnmount,ref,watch} from 'vue'
import {api} from '@/api'
import {useAuthStore} from '@/stores/auth'
import {ApiError,describeError} from '@/api/errors'
import type {OptionalTool} from '@/api/optional-packages'
const props=defineProps<{mode:'market'|'feeds'}>()
const auth=useAuthStore()
const market=ref<Awaited<ReturnType<typeof api.optionalPackages.market>>|null>(null),feeds=ref<Awaited<ReturnType<typeof api.optionalPackages.feeds>>|null>(null)
const ack=ref(false),busy=ref(false),error=ref(''),message=ref('')
let active=true
function clear(){market.value=null;feeds.value=null;ack.value=false}
watch(()=>auth.canManage,v=>{if(!v)clear()})
async function load(){if(!active||busy.value||!auth.canManage||auth.isMockMode)return;busy.value=true;error.value='';try{if(props.mode==='market'){const r=await api.optionalPackages.market();if(active&&auth.canManage)market.value=r}else{const r=await api.optionalPackages.feeds();if(active&&auth.canManage)feeds.value=r}}catch(e){if(active)error.value=e instanceof ApiError?e.message:describeError(e)}finally{if(active)busy.value=false}}
function run(action:'update'|'install',name?:OptionalTool){if(!ack.value||busy.value||!auth.canManage)return;busy.value=true;error.value='';message.value='';ack.value=false;void (async()=>{try{await api.optionalPackages.execute(action,name);if(active)message.value=action==='install'?'已重新读取并核对工具安装。请另行配置并启动计量服务。':'原生软件包索引更新报告成功。'}catch(e){if(active)error.value=(e instanceof ApiError?e.message:describeError(e))+'；连接中断时不要重复执行，请检查原生软件包任务。'}finally{if(active){busy.value=false;await load()}}})()}
onMounted(()=>void load());onBeforeUnmount(()=>{active=false;clear()})
</script>
<template>
  <p v-if="auth.isMockMode" class="sub">仅真实路由器可管理软件包。</p>
  <template v-else-if="auth.canManage">
    <p class="sub">复用原生软件包管理器及已配置软件源。不会添加第三方软件源、强制安装、跳过校验或自动升级系统包。工具是否可安装取决于固件和现有软件源。</p>
    <p v-if="error" class="banner error">{{ error }}</p><p v-if="message" class="banner">{{ message }}</p>
    <button class="link" :disabled="busy" @click="load">重新读取</button>
    <label class="row"><input v-model="ack" type="checkbox" :disabled="busy">确认使用当前软件源执行一次操作，不同时运行其他更新任务</label>
    <template v-if="market">
      <div v-for="r in market.rows" :key="r.name" class="entry"><b>{{ r.name }}</b><div>{{ r.name==='vnstat2'?'接口历史统计':r.name==='nlbwmon'?'终端流量计量':'网络吞吐测速' }} · {{ r.installed?'已安装 '+r.version:'未安装' }}</div><button v-if="!r.installed&&r.canInstall" class="primary" :disabled="busy||!ack" @click="run('install',r.name)">安装</button></div>
      <button class="pill" :disabled="busy||!ack||!market.canUpdate" @click="run('update')">更新软件源索引</button>
      <p class="sub">这里只管理 MyWrt 所需的三个可选工具，完整软件包搜索与管理仍走原生页面。</p>
    </template>
    <template v-if="feeds">
      <div v-for="r in feeds.rows" :key="r.path" class="entry"><b>{{ r.path }}</b><div v-for="h in r.hosts" :key="h">{{ h }}</div><small v-if="!r.hosts.length">无已识别的 HTTP(S) 软件源</small></div>
      <p class="sub">只展示来源主机，不显示可能含认证信息的完整 URL。修改源仍使用原生页面。</p>
      <button class="primary" :disabled="busy||!ack||!feeds.canUpdate" @click="run('update')">更新索引</button>
    </template>
  </template>
</template>
