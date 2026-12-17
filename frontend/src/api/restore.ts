import type {ApiClient} from './client'
import {ApiError} from './errors'
import {inspectBackup,type BackupEntry} from './backup-inspect'
import {noChanges,type UciTransaction} from './uci-transaction'
const DEST='/tmp/backup.tar.gz'
const invalid=(s:string):never=>{throw new ApiError('invalid',s)}
export function validateRestoreEntries(entries:BackupEntry[],allowed?:Set<string>){
  const kinds=new Map(entries.map(e=>[e.path,e.directory]))
  if(kinds.size!==entries.length)invalid('备份路径重复')
  for(const e of entries){const parts=e.path.split('/');for(let i=1;i<parts.length;i++)if(kinds.get(parts.slice(0,i).join('/'))===false)invalid('备份将普通文件作为父目录')}
  if(allowed){
    const files=entries.filter(e=>!e.directory)
    if(!files.length||files.some(e=>!allowed.has(e.path))||entries.some(e=>e.directory&&!files.some(f=>f.path.startsWith(e.path+'/'))))throw new ApiError('unsupported','完整归档必须匹配当前设备原生备份清单')
    return
  }
  // The first dedicated restore intentionally accepts config-only archives.
  // Full system backups, custom scripts and links remain in native LuCI.
  if(!entries.some(e=>!e.directory&&e.path.startsWith('etc/config/'))||
      entries.some(e=>!(e.directory&&['etc','etc/config'].includes(e.path))&&
        !/^etc\/config\/[A-Za-z0-9_.-]{1,128}$/.test(e.path))||
      entries.some(e=>e.directory&&!['etc','etc/config'].includes(e.path)))
    throw new ApiError('unsupported','专用恢复仅支持 /etc/config 中普通配置文件的归档；完整备份请使用原生恢复')
}
export function parseNativeBackupList(stdout:string){
  if(!stdout.trim()||stdout.length>524288)invalid('原生备份清单无效')
  const result=new Set<string>()
  for(const line of stdout.split(/\r?\n/).filter(Boolean)){
    const path=line.replace(/^\//,'')
    if(!line.startsWith('/')||path.length>512||/[\x00-\x1f\x7f\\]/.test(path)||path.split('/').some(s=>!s||s==='.'||s==='..'))invalid('原生清单路径异常')
    result.add(path)
  }
  return result
}
export function matchTarListing(stdout:string,entries:BackupEntry[]):boolean{
  if(stdout.length>524288)return false
  const names=stdout.split(/\r?\n/).filter(Boolean).map(s=>s.replace(/^\.\//,'').replace(/\/$/,'')).sort()
  const expected=entries.map(e=>e.path).sort()
  return JSON.stringify(names)===JSON.stringify(expected)
}
const sha256=async(file:Blob)=>{
  if(!globalThis.crypto?.subtle)throw new ApiError('unsupported','专用恢复要求受信任 HTTPS 以进行 SHA256 校验')
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('')
}
export function createRestoreApi(client:ApiClient,tx:UciTransaction){
  async function permitted(command:string,args:string[]){
    return await client.checkAccess('ubus','file','exec')&&
      (await client.checkAccess('file',command,'exec')||await client.checkAccess('file',[command,...args].join(' '),'exec'))
  }
  async function exec(command:string,args:string[],timeout=15000){
    if(!await permitted(command,args))throw new ApiError('permission','缺少原生恢复工具权限')
    const r=await client.callWrite<{code?:unknown;stdout?:unknown}>('file','exec',{command,params:args},{timeout})
    if(r.code!==0)invalid('原生恢复工具执行失败，配置可能部分改变，请使用原生页面核对')
    return typeof r.stdout==='string'?r.stdout:''
  }
  async function statAbsent(){
    try{await client.callRead('file','lstat',{path:DEST});return false}
    catch(e){if(e instanceof ApiError&&e.kind==='not-found')return true;throw e}
  }
  async function validate(entries:BackupEntry[]){
    try{validateRestoreEntries(entries);return 'config' as const}catch(e){if(!(e instanceof ApiError)||e.kind!=='unsupported')throw e}
    const allowed=parseNativeBackupList(await exec('/sbin/sysupgrade',['--list-backup']))
    validateRestoreEntries(entries,allowed)
    // The native list is necessary but not sufficient: never restore through existing links or special files.
    const checked=new Set<string>()
    for(const e of entries){let path='';const parts=e.path.split('/');for(let i=0;i<parts.length;i++){
      path+='/'+parts[i];if(checked.has(path))continue
      const expected=i===parts.length-1&&!e.directory?'file':'directory'
      try{const st=await client.callRead<{type?:string}>('file','lstat',{path});if(st.type!==expected)invalid('现有文件或目录类型不匹配：'+path)}catch(err){if(!(err instanceof ApiError)||err.kind!=='not-found')throw err}
      checked.add(path)
    }}
    return 'native-list' as const
  }
  return {
    async prepare(file:Blob,signal?:AbortSignal){
      const entries=await inspectBackup(file,signal)
      const scope=await validate(entries)
      return {entries,scope,sha256:await sha256(file)}
    },
    async restore(file:Blob,expectedDigest:string,confirmation:string,signal?:AbortSignal){
      if(confirmation!=='RESTORE'||!(/^[0-9a-f]{64}$/.test(expectedDigest)))invalid('缺少明确恢复确认')
      return tx.guardUpdate(async()=>{
        const sid=client.currentSession
        if(!sid||!client.isAuthenticated||client.mode!=='router')throw new ApiError('auth','需要真实路由器登录')
        const same=()=>{if(client.currentSession!==sid||signal?.aborted)throw new ApiError('aborted','会话已改变或操作已取消，需核对结果')}
        const status=await client.callRead<Record<string,unknown>>('mywrt.update','status')
        if(status.ok===false||!['idle','completed','failed','cancelled','rolled-back'].includes(String(status.state))||!noChanges(await client.callRead('uci','changes')))invalid('存在软件包操作或未提交配置')
        const entries=await inspectBackup(file,signal);await validate(entries)
        if(await sha256(file)!==expectedDigest)invalid('文件摘要已变化')
        const tar=['-tzf',DEST],apply=['--restore-backup',DEST]
        if(!await client.checkAccess('cgi-io','upload','write')||!await client.checkAccess('file',DEST,'write')||
          !await permitted('/bin/tar',tar)||!await permitted('/sbin/sysupgrade',apply))throw new ApiError('permission','缺少原生恢复权限')
        // Need an independent server-side hash just before extraction.
        const sums=['/usr/bin/sha256sum','/bin/sha256sum']
        let sum=''
        for(const cmd of sums){
          if(!await permitted(cmd,[DEST]))continue
          try{const r=await client.callRead<{type?:string}>('file','lstat',{path:cmd});if(r.type==='file'||r.type==='symlink'){sum=cmd;break}}
          catch(e){if(!(e instanceof ApiError)||e.kind!=='not-found')throw e}
        }
        if(!sum)throw new ApiError('permission','无法核对路由器端 SHA256')
        if(!await statAbsent())invalid('原生备份暂存文件已存在，请通过原生页面核对清理，禁止覆盖')
        same()
        const data=new FormData();data.append('sessionid',sid.sid);data.append('filename',DEST);data.append('filedata',file,'mywrt-restore.tar.gz')
        const res=await fetch('/cgi-bin/cgi-upload',{method:'POST',body:data,cache:'no-store',credentials:'omit',redirect:'error',signal})
        if(!res.ok)invalid('备份上传失败')
        const reply=await res.json() as {failure?:unknown;size?:unknown;sha256sum?:unknown}
        if(reply.failure||Number(reply.size)!==file.size||reply.sha256sum!==expectedDigest)invalid('原生上传摘要或大小不匹配，禁止恢复')
        same()
        const listing=await exec('/bin/tar',tar)
        if(!matchTarListing(listing,entries))invalid('服务器归档列表与本地预检不一致，禁止恢复')
        const digest=(await exec(sum,[DEST])).trim().split(/\s+/)[0]
        if(digest!==expectedDigest)invalid('服务器归档摘要变化，禁止恢复')
        same()
        if(!noChanges(await client.callRead('uci','changes')))invalid('出现其他暂存配置，禁止恢复')
        await validate(entries)
        same()
        await exec('/sbin/sysupgrade',apply,60000)
        // Native success is an extraction acknowledgment, not an operational
        // validation. Reboot is deliberately separate and never automatic.
        return {extracted:true as const}
      })
    }
  }
}
