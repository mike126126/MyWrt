<script setup lang="ts">
import { computed,onMounted,onBeforeUnmount,ref } from 'vue'
import { api } from '@/api'
import { ApiError,describeError } from '@/api/errors'
import { useAuthStore } from '@/stores/auth'
import { FILE_ROOTS,type RouterFile } from '@/api/router-files'
import { formatBytes } from '@/utils/format'
import { inspectBackup,type BackupEntry } from '@/api/backup-inspect'
const props=defineProps<{mode:'harbor'|'backup'}>()
const auth=useAuthStore()
const root=ref<string>(FILE_ROOTS[0].path),path=ref(root.value),entries=ref<RouterFile[]>([]),preview=ref<{name:string;text:string}|null>(null)
const query=ref(''),error=ref(''),message=ref(''),busy=ref(false),allowed=ref(false)
const filtered=computed(()=>entries.value.filter(e=>e.name.toLowerCase().includes(query.value.toLowerCase())).slice(0,500))
let ctrl:AbortController|null=null
let active=true
const archiveEntries=ref<BackupEntry[]>([])
async function inspectLocal(event:Event){
  const el=event.target as HTMLInputElement
  const file=el.files?.[0];el.value='';archiveEntries.value=[]
  if(!file)return
  await work(async c=>{const rows=await inspectBackup(file,c.signal);if(active&&!c.signal.aborted){archiveEntries.value=rows;message.value='本地文件结构预检通过；不代表与当前固件兼容或可安全恢复。'}})
}
async function work(fn:(c:AbortController)=>Promise<void>){
  if(!active||!auth.canManage||auth.isMockMode||busy.value)return
  ctrl?.abort();const c=new AbortController();ctrl=c;busy.value=true;error.value='';message.value=''
  try{await fn(c)}catch(e){if(!c.signal.aborted&&active)error.value=e instanceof ApiError?e.message:describeError(e)}
  finally{if(!c.signal.aborted&&active)busy.value=false}
}
async function list(next:string){
  await work(async c=>{preview.value=null;const rows=await api.files.list(next,c.signal);if(!c.signal.aborted&&auth.canManage){path.value=next;entries.value=rows;query.value=''}})
}
async function changeRoot(){
  const old=FILE_ROOTS.find(r=>path.value===r.path||path.value.startsWith(r.path+'/'))?.path
  await list(root.value)
  if(old&&!path.value.startsWith(root.value))root.value=old
}
function parent(){if(path.value!==root.value)void list(path.value.slice(0,path.value.lastIndexOf('/')))}
function open(e:RouterFile){
  const next=path.value+'/'+e.name
  if(e.type==='directory')void list(next)
  else if(e.type==='file'&&!path.value.startsWith('/etc/config'))void work(async c=>{
    const text=await api.files.preview(next,c.signal)
    if(!c.signal.aborted&&auth.canManage)preview.value={name:e.name,text}
  })
}
async function downloadFile(e:RouterFile){
  await work(async c=>{
    const blob=await api.files.downloadFile(path.value+'/'+e.name,c.signal)
    if(c.signal.aborted||!auth.canManage||!active)return
    const url=URL.createObjectURL(blob)
    try{
      const a=document.createElement('a');a.href=url;a.download=e.name
      document.body.appendChild(a);a.click();a.remove()
      message.value='已发起文件下载，请检查下载目录。'
    }finally{setTimeout(()=>URL.revokeObjectURL(url),1000)}
  })
}
async function download(){
  await work(async c=>{
    const timer=setTimeout(()=>c.abort(),90000)
    try{
      const blob=await api.files.downloadBackup(c.signal)
      if(c.signal.aborted||!auth.canManage)return
      const url=URL.createObjectURL(blob)
      try{
        const a=document.createElement('a');a.href=url;a.download='openwrt-backup-'+new Date().toISOString().slice(0,10)+'.tar.gz'
        document.body.appendChild(a);a.click();a.remove()
        message.value='路由器已返回 gzip 备份，已发起下载；请检查下载目录。是否可恢复仍需独立校验。'
      }finally{setTimeout(()=>URL.revokeObjectURL(url),1000)}
    }catch(e){if(c.signal.aborted&&active){error.value='备份下载已取消或超时';busy.value=false}throw e}
    finally{clearTimeout(timer)}
  })
}
onMounted(()=>{if(props.mode==='harbor')void list(root.value);else void work(async c=>{const ok=await api.files.backupAllowed();if(!c.signal.aborted&&auth.canManage)allowed.value=ok})})
onBeforeUnmount(()=>{active=false;ctrl?.abort();entries.value=[];preview.value=null;archiveEntries.value=[]})
</script>
<template>
  <p v-if="auth.isMockMode" class="sub">仅在真实路由器模式开放。</p>
  <template v-else-if="auth.canManage">
    <p v-if="error" class="banner error" role="alert">{{ error }}</p>
    <p v-if="message" class="banner" role="status">{{ message }}</p>
    <template v-if="mode==='harbor'">
      <p class="sub">Harbor · 原生 ACL 只读浏览。限制目录，不跟随符号链接；最多预览 64 KiB UTF-8 文件，配置目录不预览内容。挂载存储支持 64 KiB 以内普通文件下载。</p>
      <select v-model="root" aria-label="文件管理根目录" :disabled="busy" @change="changeRoot">
        <option v-for="r in FILE_ROOTS" :key="r.path" :value="r.path">{{ r.label }}</option>
      </select>
      <div class="row between line"><small>{{ path }}</small><button class="link" :disabled="busy||path===root" @click="parent">上一级</button></div>
      <input v-model="query" type="search" placeholder="筛选文件">
      <p class="sub">{{ busy?'读取中…':entries.length+' 项，最多显示 500 项' }}</p>
      <div v-for="e in filtered" :key="e.name" class="entry row between">
        <button class="link" :disabled="busy||(e.type!=='directory'&&(e.type!=='file'||path.startsWith('/etc/config')||e.size===null||e.size>65536))" @click="open(e)">{{ e.type==='directory'?'目录 · ':'' }}{{ e.name }}</button>
        <small>{{ e.type==='file'?formatBytes(e.size):e.type }}</small>
        <button v-if="(path==='/mnt'||path.startsWith('/mnt/'))&&e.type==='file'&&e.size!==null&&e.size<=65536" class="link" :disabled="busy" @click="downloadFile(e)">下载</button>
      </div>
      <div v-if="preview" class="entry">
        <div class="row between"><b>{{ preview.name }}</b><button class="link" @click="preview=null">关闭预览</button></div>
        <pre style="max-height:45vh;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere">{{ preview.text }}</pre>
      </div>
    </template>
    <template v-else>
      <p class="sub">使用 OpenWrt 原生配置备份接口，下载文件可能包含 Wi-Fi 密码、证书、代理配置等秘密，请妥善保管。不会写入 PWA 缓存。</p>
      <button class="primary" :disabled="busy||!allowed" @click="download">{{ busy?'生成备份中…':'下载路由器配置备份' }}</button>
      <p v-if="!allowed&&!busy" class="sub">当前账号没有原生备份权限，或接口不可用。</p>
      <div class="entry">
        <b>恢复前本地预检</b>
        <p class="sub">仅在本机检查 gzip/tar 文件头、路径及条目大小，不上传文件、不读取配置内容。</p>
        <input type="file" accept=".gz,.tgz,.tar.gz" :disabled="busy" aria-label="选择备份文件预检" @change="inspectLocal">
        <p v-if="archiveEntries.length" class="sub">共 {{ archiveEntries.length }} 个条目，最多展示 100 项。</p>
        <div v-for="e in archiveEntries.slice(0,100)" :key="e.path" class="row between line"><small>{{ e.path }}</small><small>{{ e.directory ? '目录' : formatBytes(e.size) }}</small></div>
      </div>
      <p class="sub">恢复配置会覆盖路由器设置并可能重启；当前保留原生 LuCI 的备份恢复确认流程，不由 MyWrt 自动执行。</p>
      <a class="link" href="/cgi-bin/luci/admin/system/flash">打开原生备份恢复页面</a>
    </template>
  </template>
</template>
