<script setup lang="ts">
import {onMounted,onBeforeUnmount,ref,watch,computed} from 'vue'
import {api} from '@/api'
import {useAuthStore} from '@/stores/auth'
import {ApiError,describeError} from '@/api/errors'
import {searchInventory,type OptionalTool,type PackageAction} from '@/api/optional-packages'
const props=defineProps<{mode:'market'|'feeds'}>()
const auth=useAuthStore()
const market=ref<Awaited<ReturnType<typeof api.optionalPackages.market>>|null>(null),feeds=ref<Awaited<ReturnType<typeof api.optionalPackages.feeds>>|null>(null)
const ack=ref(false),busy=ref(false),error=ref(''),message=ref('')
const inventory=ref<Awaited<ReturnType<typeof api.optionalPackages.inventory>>|null>(null)
const catalog=ref<Awaited<ReturnType<typeof api.optionalPackages.catalog>>|null>(null),catalogMode=ref(false)
const query=ref(''),page=ref(1),inventoryError=ref('')
const results=computed(()=>searchInventory(catalogMode.value?catalog.value?.rows??[]:inventory.value?.rows??[],query.value,page.value))
watch([query,catalogMode],()=>{page.value=1})
let active=true
function clear(){market.value=null;feeds.value=null;inventory.value=null;catalog.value=null;catalogMode.value=false;query.value='';page.value=1;inventoryError.value='';ack.value=false}
watch(()=>auth.canManage,v=>{if(!v)clear()})
async function load(){if(!active||busy.value||!auth.canManage||auth.isMockMode)return;busy.value=true;error.value='';try{if(props.mode==='market'){const r=await api.optionalPackages.market();if(active&&auth.canManage)market.value=r;inventoryError.value='';try{const list=await api.optionalPackages.inventory();if(active&&auth.canManage){inventory.value=list;page.value=1}}catch(e){if(active&&auth.canManage){inventory.value=null;inventoryError.value=e instanceof ApiError?e.message:describeError(e)}}}else{const r=await api.optionalPackages.feeds();if(active&&auth.canManage)feeds.value=r}}catch(e){if(active)error.value=e instanceof ApiError?e.message:describeError(e)}finally{if(active)busy.value=false}}
async function loadCatalog(){if(busy.value||!auth.canManage||!market.value?.canCatalog)return;busy.value=true;inventoryError.value='';try{const r=await api.optionalPackages.catalog();if(active&&auth.canManage){catalog.value=r;catalogMode.value=true;page.value=1}}catch(e){if(active)inventoryError.value=e instanceof ApiError?e.message:describeError(e)}finally{if(active)busy.value=false}}
function run(action:PackageAction,name?:OptionalTool){if(!ack.value||busy.value||!auth.canManage)return;busy.value=true;error.value='';message.value='';ack.value=false;void (async()=>{try{await api.optionalPackages.execute(action,name);if(active)message.value=action==='install'?'已重新读取并核对工具安装。请另行配置并启动计量服务。':action==='remove'?'已重新读取并核对工具已移除。':action==='upgrade'?'原生升级命令报告成功，已回读安装状态；请核对实际版本。':'原生软件包索引更新报告成功。'}catch(e){if(active)error.value=(e instanceof ApiError?e.message:describeError(e))+'；连接中断时不要重复执行，请检查原生软件包任务。'}finally{if(active){busy.value=false;catalog.value=null;catalogMode.value=false;await load()}}})()}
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
      <div v-for="r in market.rows" :key="r.name" class="entry"><b>{{ r.name }}</b><div>{{ r.name==='vnstat2'?'接口历史统计':r.name==='nlbwmon'?'终端流量计量':'网络吞吐测速' }} · {{ r.installed?'已安装 '+r.version:'未安装' }}</div><button v-if="!r.installed&&r.canInstall" class="primary" :disabled="busy||!ack" @click="run('install',r.name)">安装</button><button v-if="r.canUpgrade" class="pill" :disabled="busy||!ack" @click="run('upgrade',r.name)">升级</button><button v-if="r.canRemove" class="pill" :disabled="busy||!ack" @click="run('remove',r.name)">卸载</button></div>
      <button class="pill" :disabled="busy||!ack||!market.canUpdate" @click="run('update')">更新软件源索引</button>
      <p class="sub">这里只管理三个可选工具；其他软件操作仍走原生页面。升级或卸载前请停止计量服务，原生包管理器可能调整依赖，不进行强制删除。</p>
      <div class="entry">
        <b>{{ catalogMode?'软件源可用软件':'已安装软件包' }}</b>
        <div class="row"><button class="pill" :disabled="busy" @click="catalogMode=false">已安装</button><button class="pill" :disabled="busy||!market.canCatalog" @click="loadCatalog">读取可用软件</button></div>
        <p v-if="inventoryError" class="sub">{{ inventoryError }}</p>
        <template v-if="inventory">
          <p class="sub">{{ inventory.manager }} · 已读取 {{ catalogMode?catalog?.rows.length??0:inventory.rows.length }} 项</p>
          <label>搜索名称或版本<input v-model="query" maxlength="256" placeholder="例如 tailscale"></label>
          <div v-for="r in results.rows" :key="r.name+' '+r.version" class="line"><b>{{ r.name }}</b><div>{{ r.version||'版本未知' }}</div></div>
          <p v-if="!results.count" class="sub">没有匹配的软件包。</p>
          <div class="row between"><button class="pill" :disabled="results.page<=1" @click="page=results.page-1">上一页</button><small>{{ results.count }} 项 · {{ results.page }}/{{ results.pages }}</small><button class="pill" :disabled="results.page>=results.pages" @click="page=results.page+1">下一页</button></div>
        </template>
      </div>
    </template>
    <template v-if="feeds">
      <div v-for="r in feeds.rows" :key="r.path" class="entry"><b>{{ r.path }}</b><div v-for="h in r.hosts" :key="h">{{ h }}</div><small v-if="!r.hosts.length">无已识别的 HTTP(S) 软件源</small></div>
      <p class="sub">只展示来源主机，不显示可能含认证信息的完整 URL。修改源仍使用原生页面。</p>
      <button class="primary" :disabled="busy||!ack||!feeds.canUpdate" @click="run('update')">更新索引</button>
    </template>
  </template>
</template>
