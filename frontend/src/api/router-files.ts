import type { ApiClient } from './client'
import { ApiError } from './errors'
export const FILE_ROOTS=[{path:'/etc/config',label:'路由器配置目录'},{path:'/www/luci-static/mywrt',label:'MyWrt 静态资源'},{path:'/mnt',label:'挂载存储'}] as const
export interface RouterFile { name:string; type:string; size:number|null }
export function safeFilePath(path:string):boolean{
  return path.length<=512&&FILE_ROOTS.some(r=>path===r.path||path.startsWith(r.path+'/'))&&
    path.split('/').slice(1).every(s=>!!s&&s!=='.'&&s!=='..'&&!/[\x00-\x1f\x7f\\]/.test(s))
}
export function safeFileName(name:unknown):name is string{
  return typeof name==='string'&&name.length>0&&name.length<=255&&name!=='.'&&name!=='..'&&!/[\/\\\x00-\x1f\x7f]/.test(name)
}
export function parseFileEntries(raw:unknown):RouterFile[]{
  const entries=(raw as {entries?:unknown}|null)?.entries
  if(!Array.isArray(entries)||entries.length>5000)throw new ApiError('invalid','目录过大或响应异常')
  return entries.flatMap(e=>e&&safeFileName(e.name)&&typeof e.type==='string'?[{
    name:e.name,type:e.type,size:typeof e.size==='number'&&Number.isSafeInteger(e.size)&&e.size>=0?e.size:null,
  }]:[]).sort((a,b)=>Number(b.type==='directory')-Number(a.type==='directory')||a.name.localeCompare(b.name))
}
export function filePage(entries:RouterFile[],query:string,page:number,sort:'name'|'size'='name'){
  const q=query.trim().toLowerCase().slice(0,255)
  const rows=entries.filter(e=>e.name.toLowerCase().includes(q)).sort((a,b)=>Number(b.type==='directory')-Number(a.type==='directory')||(sort==='size'?(b.size??-1)-(a.size??-1):0)||a.name.localeCompare(b.name))
  const pages=Math.max(1,Math.ceil(rows.length/50)),current=Math.min(pages,Math.max(1,Number.isSafeInteger(page)?page:1))
  return {rows:rows.slice((current-1)*50,current*50),count:rows.length,pages,page:current}
}
export function createFilesApi(client:ApiClient){
  // Existing rpcd file ACL only, never elevate or use privileged shell commands.
  async function checkPath(path:string,kind:'directory'|'file',signal?:AbortSignal){
    if(!safeFilePath(path))throw new ApiError('invalid','路径超出受限文件管理范围')
    // Check every ancestor, including ancestors of the allowed root. The
    // server's native ACL/realpath checks remain authoritative for every RPC.
    let curr=''
    const paths=path.split('/').slice(1).map(s=>(curr+='/'+s))
    for(let i=0;i<paths.length;i++){
      const s=await client.callRead<{type?:string;size?:number}>('file','lstat',{path:paths[i]},{signal})
      if(s.type!==(i===paths.length-1?kind:'directory'))throw new ApiError('invalid','不跟随符号链接或特殊文件')
      if(i===paths.length-1)return s
    }
    throw new ApiError('invalid','路径不可用')
  }
  return {
    async list(path:string,signal?:AbortSignal){
      await checkPath(path,'directory',signal)
      return parseFileEntries(await client.callRead('file','list',{path},{signal}))
    },
    async preview(path:string,signal?:AbortSignal){
      // Never preview router configuration contents; they may contain secrets.
      if(path.startsWith('/etc/config/'))throw new ApiError('permission','配置目录仅提供文件列表')
      const s=await checkPath(path,'file',signal)
      if(typeof s.size!=='number'||!Number.isSafeInteger(s.size)||s.size<0||s.size>65536)throw new ApiError('invalid','仅支持不超过 64 KiB 的文本文件')
      const r=await client.callRead<{data?:string}>('file','read',{path,base64:true},{signal})
      if(typeof r.data!=='string'||r.data.length>90000)throw new ApiError('invalid','文件超过预览上限')
      try {
        const bytes=Uint8Array.from(atob(r.data),c=>c.charCodeAt(0))
        if(bytes.length>65536)throw new Error('large')
        const value=new TextDecoder('utf-8',{fatal:true}).decode(bytes)
        if(/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value))throw new Error('binary')
        return value
      }catch{throw new ApiError('invalid','当前文件不是受支持的 UTF-8 文本')}
    },
    async downloadFile(path:string,signal?:AbortSignal){
      // Download only from mounted storage; system/config/static asset content
      // is not part of Harbor's downloadable scope.
      if(!path.startsWith('/mnt/'))throw new ApiError('permission','仅支持挂载存储中的普通文件下载')
      const sid=client.currentSession
      const s=await checkPath(path,'file',signal)
      if(typeof s.size!=='number'||!Number.isSafeInteger(s.size)||s.size<0||s.size>65536)throw new ApiError('invalid','仅支持 64 KiB 以内普通文件下载')
      const r=await client.callRead<{data?:unknown}>('file','read',{path,base64:true},{signal})
      if(typeof r.data!=='string'||r.data.length>90000||client.currentSession!==sid||signal?.aborted)throw new ApiError('invalid','文件读取结果无效')
      let bytes:Uint8Array<ArrayBuffer>
      try{bytes=Uint8Array.from(atob(r.data),c=>c.charCodeAt(0))}catch{throw new ApiError('invalid','文件编码无效')}
      if(bytes.length!==s.size)throw new ApiError('invalid','文件大小变化，请重新读取目录')
      return new Blob([bytes],{type:'application/octet-stream'})
    },
    async backupAllowed(){return client.mode==='router'&&client.isAuthenticated&&await client.checkAccess('cgi-io','backup','read')},
    async downloadBackup(signal?:AbortSignal){
      const session=client.currentSession
      if(!session||client.mode!=='router'||!client.isAuthenticated||!await client.checkAccess('cgi-io','backup','read'))throw new ApiError('permission','缺少原生备份权限')
      if(client.currentSession!==session)throw new ApiError('auth','会话已改变')
      // Same authenticated endpoint as LuCI's backup form. Never cache or log SID.
      const res=await fetch('/cgi-bin/cgi-backup',{method:'POST',body:new URLSearchParams({sessionid:session.sid}),cache:'no-store',credentials:'omit',redirect:'error',signal})
      if(!res.ok||!res.headers.get('content-disposition')?.toLowerCase().includes('attachment')||!res.body)throw new ApiError('server','路由器未返回备份文件')
      const reader=res.body.getReader()
      const chunks:Uint8Array<ArrayBuffer>[]=[]
      let length=0
      try{
        for(;;){
          const {done,value}=await reader.read()
          if(done)break
          length+=value.byteLength
          if(length>32*1024*1024||client.currentSession!==session||signal?.aborted)throw new ApiError('invalid','备份超过 32 MiB 上限或会话已改变')
          chunks.push(new Uint8Array(value))
        }
      }catch(e){await reader.cancel().catch(()=>{});throw e}
      finally{reader.releaseLock()}
      const blob=new Blob(chunks,{type:'application/gzip'})
      const header=new Uint8Array(await blob.slice(0,2).arrayBuffer())
      // Header check only: a successful download is not proof the archive can
      // be restored. The native restore workflow must validate it separately.
      if(header[0]!==31||header[1]!==139||client.currentSession!==session||signal?.aborted)throw new ApiError('invalid','未收到 gzip 备份')
      return blob
    },
  }
}
