<script setup lang="ts">
import { computed,onMounted,onBeforeUnmount,ref,watch } from 'vue'
import { api } from '@/api'
import { ApiError,describeError } from '@/api/errors'
import { useAuthStore } from '@/stores/auth'
import { FILE_ROOTS,filePage,HARBOR_DOWNLOAD_LIMIT,HARBOR_UPLOAD_LIMIT,type RouterFile } from '@/api/router-files'
import { formatBytes } from '@/utils/format'
import { inspectBackup,type BackupEntry } from '@/api/backup-inspect'
const props=defineProps<{mode:'harbor'|'backup'}>()
const auth=useAuthStore()
const root=ref<string>(FILE_ROOTS[0].path),path=ref(root.value),entries=ref<RouterFile[]>([]),preview=ref<{name:string;text:string}|null>(null)
const query=ref(''),error=ref(''),message=ref(''),busy=ref(false),allowed=ref(false)
const page=ref(1),sort=ref<'name'|'size'>('name')
const filtered=computed(()=>filePage(entries.value,query.value,page.value,sort.value))
watch([query,sort],()=>{page.value=1})
let ctrl:AbortController|null=null
let active=true
const archiveEntries=ref<BackupEntry[]>([])
const restoreFile=ref<File|null>(null),restoreDigest=ref(''),restoreConfirmation=ref(''),restoreAck=ref(false),restoreError=ref('')
function clearRestore(){restoreFile.value=null;restoreDigest.value='';restoreConfirmation.value='';restoreAck.value=false;restoreError.value=''}
const largeDownload=ref(false),largeUpload=ref(false)
const mutable=ref(false),operation=ref<'upload'|'mkdir'|'edit'|'rename'|'remove'|null>(null)
const target=ref(''),newName=ref(''),content=ref(''),original=ref(''),upload=ref<File|null>(null),ack=ref(false),editReady=ref(false)
function clearEditor(){operation.value=null;target.value='';newName.value='';content.value='';original.value='';upload.value=null;ack.value=false;editReady.value=false}
watch(()=>auth.canManage,v=>{if(!v){ctrl?.abort();entries.value=[];preview.value=null;archiveEntries.value=[];mutable.value=false;largeDownload.value=false;largeUpload.value=false;clearEditor();clearRestore();busy.value=false}})
async function inspectLocal(event:Event){
  const el=event.target as HTMLInputElement
  const file=el.files?.[0];el.value='';archiveEntries.value=[];clearRestore()
  if(!file)return
  await work(async c=>{
    const rows=await inspectBackup(file,c.signal)
    if(!active||c.signal.aborted||!auth.canManage)return
    archiveEntries.value=rows;message.value='本地文件结构预检通过；不代表与当前固件兼容或可安全恢复。'
    try{
      const prep=await api.restore.prepare(file,c.signal)
      if(active&&!c.signal.aborted&&auth.canManage){restoreFile.value=file;restoreDigest.value=prep.sha256}
    }catch(e){if(active&&!c.signal.aborted)restoreError.value=e instanceof ApiError?e.message:describeError(e)}
  })
}
async function restore(){
  const file=restoreFile.value,digest=restoreDigest.value
  if(!file||!digest||!restoreAck.value||restoreConfirmation.value!=='RESTORE')return
  restoreAck.value=false;restoreConfirmation.value=''
  await work(async c=>{
    const timer=setTimeout(()=>c.abort(),180000)
    try{
      await api.restore.restore(file,digest,'RESTORE',c.signal)
      if(active&&!c.signal.aborted){clearRestore();message.value='原生恢复工具报告解包成功。请核对配置，再单独决定是否重启；未验证实际网络恢复。'}
    }catch(e){
      if(active){clearRestore();restoreError.value='恢复结果可能不明确；不要重复执行。通过原生页面检查配置及 /tmp/backup.tar.gz 暂存。'}
      throw e
    }finally{clearTimeout(timer);if(active&&c.signal.aborted)busy.value=false}
  })
}
async function work(fn:(c:AbortController)=>Promise<void>){
  if(!active||!auth.canManage||auth.isMockMode||busy.value)return
  ctrl?.abort();const c=new AbortController();ctrl=c;busy.value=true;error.value='';message.value=''
  try{await fn(c)}catch(e){if(!c.signal.aborted&&active)error.value=e instanceof ApiError?e.message:describeError(e)}
  finally{if(!c.signal.aborted&&active)busy.value=false}
}
async function list(next:string){
  await work(async c=>{preview.value=null;clearEditor();mutable.value=false;largeDownload.value=false;largeUpload.value=false;const rows=await api.files.list(next,c.signal);if(!c.signal.aborted&&auth.canManage){path.value=next;entries.value=rows;query.value='';page.value=1;mutable.value=await api.harbor.canModify(next);if(next==='/mnt'||next.startsWith('/mnt/')){const [dl,ul]=await Promise.allSettled([api.files.largeDownloadAllowed(),api.harbor.largeUploadAllowed(next)]);if(active&&!c.signal.aborted&&auth.canManage){largeDownload.value=dl.status==='fulfilled'&&dl.value;largeUpload.value=ul.status==='fulfilled'&&ul.value}}}})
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
function begin(op:'upload'|'mkdir'|'edit'|'rename'|'remove',e?:RouterFile){
  if(busy.value||!mutable.value)return
  clearEditor();operation.value=op;target.value=e?.name??'';newName.value=e?.name??''
  if(op==='edit'&&e)void work(async c=>{
    const text=await api.files.preview(path.value+'/'+e.name,c.signal)
    if(!c.signal.aborted&&auth.canManage){content.value=text;original.value=text;editReady.value=true}
  })
}
function pickUpload(e:Event){
  const el=e.target as HTMLInputElement
  upload.value=el.files?.[0]??null
  newName.value=upload.value?.name??''
  el.value=''
}
async function submit(){
  if(!operation.value||!ack.value||!mutable.value||(operation.value==='edit'&&!editReady.value))return
  const op=operation.value,dir=path.value
  await work(async c=>{
    if(op==='mkdir')await api.harbor.mkdir(dir,newName.value)
    else if(op==='rename')await api.harbor.rename(dir,target.value,newName.value)
    else if(op==='remove')await api.harbor.remove(dir,target.value)
    else if(op==='upload'){
      if(!upload.value||upload.value.size>(largeUpload.value?HARBOR_UPLOAD_LIMIT:65536))throw new ApiError('invalid','文件超过当前上传容量')
      if(upload.value.size>65536)await api.harbor.uploadLarge(dir,newName.value,upload.value)
      else await api.harbor.save(dir,newName.value,new Uint8Array(await upload.value.arrayBuffer()))
    }else await api.harbor.save(dir,target.value,new TextEncoder().encode(content.value),original.value)
    if(!c.signal.aborted&&auth.canManage){
      clearEditor();preview.value=null
      entries.value=await api.files.list(dir,c.signal)
      message.value='操作已核对，目录已刷新。'
    }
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
        try{const rows=await inspectBackup(blob,c.signal);if(active&&!c.signal.aborted&&auth.canManage)message.value+=' 本地结构预检通过（'+rows.length+' 项）。'}catch{if(active&&!c.signal.aborted&&auth.canManage)message.value+=' 本地预检不支持该归档，请通过原生工具验证。'}
      }finally{setTimeout(()=>URL.revokeObjectURL(url),1000)}
    }catch(e){if(c.signal.aborted&&active){error.value='备份下载已取消或超时';busy.value=false}throw e}
    finally{clearTimeout(timer)}
  })
}
onMounted(()=>{if(props.mode==='harbor')void list(root.value);else void work(async c=>{const ok=await api.files.backupAllowed();if(!c.signal.aborted&&auth.canManage)allowed.value=ok})})
onBeforeUnmount(()=>{active=false;ctrl?.abort();entries.value=[];preview.value=null;archiveEntries.value=[];clearEditor();clearRestore()})
</script>
<template>
  <p v-if="auth.isMockMode" class="sub">仅在真实路由器模式开放。</p>
  <template v-else-if="auth.canManage">
    <p v-if="error" class="banner error" role="alert">{{ error }}</p>
    <p v-if="message" class="banner" role="status">{{ message }}</p>
    <template v-if="mode==='harbor'">
      <p class="sub">Harbor · 原生 ACL 文件管理。系统目录只读；挂载目录支持小文件下载。仅在 root 所有且其他用户不可写的 /mnt 子目录开放写操作，文本编辑上限 64 KiB。已核对原生 CGI 版本时，下载最多 32 MiB、上传最多 8 MiB。</p>
      <select v-model="root" aria-label="文件管理根目录" :disabled="busy" @change="changeRoot">
        <option v-for="r in FILE_ROOTS" :key="r.path" :value="r.path">{{ r.label }}</option>
      </select>
      <div class="row between line"><small>{{ path }}</small><button class="link" :disabled="busy||path===root" @click="parent">上一级</button></div>
      <div v-if="mutable" class="row" style="gap:8px;flex-wrap:wrap">
        <button class="pill" :disabled="busy" @click="begin('upload')">上传文件（{{ largeUpload?'8 MiB':'64 KiB' }}）</button>
        <button class="pill" :disabled="busy" @click="begin('mkdir')">新建目录</button>
      </div>
      <input v-model="query" type="search" placeholder="筛选文件">
      <label>排序<select v-model="sort"><option value="name">名称</option><option value="size">大小（降序）</option></select></label>
      <p class="sub">{{ busy?'读取中…':filtered.count+' 项匹配 / '+entries.length+' 项' }}</p>
      <div v-for="e in filtered.rows" :key="e.name" class="entry row between">
        <button class="link" :disabled="busy||(e.type!=='directory'&&(e.type!=='file'||path.startsWith('/etc/config')||e.size===null||e.size>65536))" @click="open(e)">{{ e.type==='directory'?'目录 · ':'' }}{{ e.name }}</button>
        <small>{{ e.type==='file'?formatBytes(e.size):e.type }}</small>
        <button v-if="(path==='/mnt'||path.startsWith('/mnt/'))&&e.type==='file'&&e.size!==null&&e.size<=(largeDownload?HARBOR_DOWNLOAD_LIMIT:65536)" class="link" :disabled="busy" @click="downloadFile(e)">下载</button>
        <template v-if="mutable&&(e.type==='directory'||(e.type==='file'&&e.size!==null&&e.size<=HARBOR_DOWNLOAD_LIMIT))">
          <button v-if="e.type==='file'&&e.size!==null&&e.size<=65536" class="link" :disabled="busy" @click="begin('edit',e)">编辑</button>
          <button class="link" :disabled="busy" @click="begin('rename',e)">重命名</button>
          <button class="link" :disabled="busy" @click="begin('remove',e)">删除</button>
        </template>
      </div>
      <div class="row between"><button class="pill" :disabled="busy||filtered.page<=1" @click="page=filtered.page-1">上一页</button><small>{{ filtered.page }}/{{ filtered.pages }}</small><button class="pill" :disabled="busy||filtered.page>=filtered.pages" @click="page=filtered.page+1">下一页</button></div>
      <div v-if="operation" class="entry">
        <b>{{ operation==='upload'?'上传文件':operation==='mkdir'?'新建目录':operation==='edit'?'编辑文件':operation==='rename'?'重命名':'删除' }} {{ target }}</b>
        <input v-if="operation==='upload'" type="file" :disabled="busy" aria-label="选择上传文件" @change="pickUpload">
        <label v-if="operation==='upload'||operation==='mkdir'||operation==='rename'">名称<input v-model="newName" :disabled="busy"></label>
        <textarea v-if="operation==='edit'" v-model="content" rows="8" :disabled="busy" aria-label="编辑文件文本" />
        <p class="sub">不会递归删除目录或覆盖同名新文件。编辑采用临时文件校验后替换，文件权限改为 0600；文件操作没有 UCI 自动回滚。请先备份且不要并发修改目录。异常可能留下 .mywrt-tmp 临时文件，需使用原生工具核对清理。</p>
        <label class="row"><input v-model="ack" type="checkbox" :disabled="busy">确认操作目标并了解风险</label>
        <button class="primary" :disabled="busy||!ack||(operation==='upload'&&!upload)||(operation==='edit'&&!editReady)||(operation!=='remove'&&operation!=='edit'&&!newName)" @click="submit">确认执行</button>
        <button class="pill" :disabled="busy" @click="clearEditor">取消</button>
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
      <p v-if="restoreError" class="banner">{{ restoreError }}</p>
      <div v-if="restoreFile&&restoreDigest" class="entry">
        <b>专用备份恢复（配置文件或当前设备原生清单）</b>
        <small style="overflow-wrap:anywhere">SHA256 {{ restoreDigest }}</small>
        <p class="sub">将上传到 OpenWrt 原生恢复暂存路径，并核对服务器 SHA256 与 tar 文件清单，再调用原生 sysupgrade --restore-backup。不自动重启。此操作不可自动回滚，可能覆盖网络及认证配置；必须是你信任的当前设备兼容备份。</p>
        <label class="row"><input v-model="restoreAck" type="checkbox" :disabled="busy">我已下载当前配置备份、有备用管理连接并理解恢复风险</label>
        <label>输入 RESTORE 确认<input v-model="restoreConfirmation" :disabled="busy" autocomplete="off"></label>
        <button class="primary" :disabled="busy||!restoreAck||restoreConfirmation!=='RESTORE'" @click="restore">执行配置恢复</button>
        <button class="pill" :disabled="busy" @click="clearRestore">取消</button>
      </div>
      <p class="sub">包含特殊文件、非标准归档或不匹配当前设备原生备份清单的备份仍使用原生 LuCI 恢复；不要并发执行恢复操作。</p>
      <a class="link" href="/cgi-bin/luci/admin/system/flash">打开原生备份恢复页面</a>
    </template>
  </template>
</template>
