<script setup lang="ts">
import {onMounted,onBeforeUnmount,ref,watch} from 'vue'
import {api} from '@/api'
import {useAuthStore} from '@/stores/auth'
import {ApiError,describeError} from '@/api/errors'
import type {CustomApp,CustomFeature} from '@/api/fwx-feature-editor'
const auth=useAuthStore(),data=ref<Awaited<ReturnType<typeof api.fwxFeatureEditor.read>>|null>(null)
const draft=ref<CustomApp|null>(null),busy=ref(false),error=ref(''),message=ref(''),ack=ref(false)
let active=true
const blank=():CustomFeature=>({protocol:'tcp',dest_port:'',domain:'',uri:'',payload:[]})
function clear(){data.value=null;draft.value=null;ack.value=false}
watch(()=>auth.canManage,v=>{if(!v)clear()})
async function load(){if(!active||busy.value||!auth.canManage||auth.isMockMode)return;busy.value=true;error.value='';try{const r=await api.fwxFeatureEditor.read();if(active&&auth.canManage)data.value=r}catch(e){if(active)error.value=e instanceof ApiError?e.message:describeError(e)}finally{if(active)busy.value=false}}
function begin(row?:CustomApp){if(!data.value?.canWrite||busy.value)return;draft.value=row?{...row,features:row.features.map(f=>({...f,payload:f.payload.map(p=>({...p}))}))}:{appid:0,class_id:data.value.classes[0]?.id??0,name:'',features:[blank()]};ack.value=false}
async function save(remove=false){if(!draft.value||!data.value||!ack.value||busy.value||!auth.canManage)return;busy.value=true;error.value='';message.value='';try{await api.fwxFeatureEditor.save(data.value.apps,draft.value,remove);if(active){message.value='已回读完整自定义特征库；请验证真实应用识别。';draft.value=null;ack.value=false}}catch(e){if(active)error.value=(e instanceof ApiError?e.message:describeError(e))+'；结果不明确时不要重复提交。'}finally{if(active){busy.value=false;await load()}}}
onMounted(()=>void load());onBeforeUnmount(()=>{active=false;clear()})
</script>
<template>
  <p class="sub">通过 FWX 自身接口维护自定义应用及匹配特征。原生插件保存并重载整份自定义清单，不支持 UCI 自动回滚。删除应用可能影响已有规则引用；请先核对过滤规则。不读取在线授权令牌。</p>
  <p v-if="error" class="banner error">{{ error }}</p><p v-if="message" class="banner">{{ message }}</p>
  <button class="link" :disabled="busy" @click="load">重新读取</button>
  <div v-for="r in data?.apps??[]" :key="r.appid" class="entry"><b>{{ r.name }}</b><div>ID {{ r.appid }} · 分类 {{ data?.classes.find(c=>c.id===r.class_id)?.name??r.class_id }} · {{ r.features.length }} 项特征</div><button v-if="data?.canWrite" class="pill" :disabled="busy" @click="begin(r)">编辑</button></div>
  <button v-if="data?.canWrite" class="pill" :disabled="busy||data.apps.length>=64||!data.classes.length" @click="begin()">新增应用</button>
  <div v-if="draft" class="entry">
    <label>应用名称<input v-model="draft.name" :disabled="busy"></label>
    <label>分类<select v-model.number="draft.class_id" :disabled="busy||!!draft.appid"><option v-for="c in data?.classes??[]" :key="c.id" :value="c.id">{{ c.name }}</option></select></label>
    <div v-for="(f,i) in draft.features" :key="i" class="entry">
      <div class="row between"><b>特征 {{ i+1 }}</b><button class="pill" :disabled="busy||draft.features.length<=1" @click="draft.features.splice(i,1)">移除</button></div>
      <label>协议<select v-model="f.protocol" :disabled="busy"><option>tcp</option><option>udp</option></select></label>
      <label>目的端口或范围<input v-model="f.dest_port" placeholder="443 或 8000-9000" :disabled="busy"></label>
      <label>域名匹配<input v-model="f.domain" :disabled="busy"></label><label>URI 匹配<input v-model="f.uri" :disabled="busy"></label>
      <div v-for="(p,j) in f.payload" :key="j" class="entry"><label>字节位置<input v-model.number="p.position" type="number" :disabled="busy"></label><label>十六进制字节<input v-model="p.value" maxlength="2" :disabled="busy"></label><button class="pill" :disabled="busy" @click="f.payload.splice(j,1)">移除字节匹配</button></div>
      <button class="pill" :disabled="busy||f.payload.length>=15" @click="f.payload.push({position:0,value:'00'})">添加字节匹配</button>
    </div>
    <button class="pill" :disabled="busy||draft.features.length>=16" @click="draft.features.push(blank())">添加特征</button>
    <label class="row"><input v-model="ack" type="checkbox">已核对现有规则，确认修改完整自定义特征清单</label>
    <button class="primary" :disabled="busy||!ack||!draft.name.trim()" @click="save()">保存</button><button v-if="draft.appid" class="pill" :disabled="busy||!ack" @click="save(true)">删除应用</button><button class="pill" :disabled="busy" @click="draft=null;ack=false">取消</button>
  </div>
</template>
