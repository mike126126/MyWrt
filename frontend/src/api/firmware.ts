import type {ApiClient} from './client'
import {ApiError} from './errors'
import {noChanges,type UciTransaction} from './uci-transaction'
const DEST='/tmp/firmware.bin'
const MAX_IMAGE=128*1024*1024
const invalid=(s:string):never=>{throw new ApiError('invalid',s)}
export function validFirmwareDigest(v:string){return /^[a-f0-9]{64}$/.test(v)}
export function resetSupported(mtd:string,mounts:string){
  return /^mtd\d+: [0-9a-f]+ [0-9a-f]+ "rootfs_data"$/im.test(mtd)||/^overlayfs:\/overlay \/ overlay /m.test(mounts)
}
export function firmwareValidation(raw:unknown){
  const v=raw as {valid?:unknown;allow_backup?:unknown}|null
  if(v?.valid!==true)throw new ApiError('unsupported','路由器拒绝此固件；MyWrt 不支持强制刷写')
  return {keepAllowed:v.allow_backup===true}
}
async function digest(blob:Blob){
  if(!blob.size||blob.size>MAX_IMAGE)invalid('固件必须为 128 MiB 以内的非空文件')
  if(!globalThis.crypto?.subtle)throw new ApiError('unsupported','固件验证要求受信任 HTTPS')
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('')
}
export interface FirmwarePrepared{sha256:string;size:number;keepAllowed:boolean}
export function createFirmwareApi(client:ApiClient,tx:UciTransaction){
  const permitted=async(command:string,args:string[])=>await client.checkAccess('ubus','file','exec')&&
    (await client.checkAccess('file',command,'exec')||await client.checkAccess('file',[command,...args].join(' '),'exec'))
  const checked=async(command:string,args:string[],timeout=15000)=>{
    if(!await permitted(command,args))throw new ApiError('permission','缺少原生固件工具权限')
    const r=await client.callWrite<{code?:unknown;stdout?:unknown}>('file','exec',{command,params:args},{timeout})
    if(r.code!==0)invalid('原生工具未返回成功，请核对路由器状态')
    return typeof r.stdout==='string'?r.stdout:''
  }
  const guard=async()=>{
    const sid=client.currentSession
    if(!sid||!client.isAuthenticated||client.mode!=='router')throw new ApiError('auth','需要真实路由器登录')
    const s=await client.callRead<Record<string,unknown>>('mywrt.update','status')
    if(s.ok===false||!['idle','completed','failed','cancelled','rolled-back'].includes(String(s.state))||!noChanges(await client.callRead('uci','changes')))invalid('存在软件包任务或未提交配置')
    if(client.currentSession!==sid)throw new ApiError('auth','会话已改变')
    return sid
  }
  const stat=()=>client.callRead<{type?:unknown;size?:unknown}>('file','lstat',{path:DEST})
  async function absent(){try{await stat();return false}catch(e){if(e instanceof ApiError&&e.kind==='not-found')return true;throw e}}
  async function sumCommand(){
    for(const cmd of ['/usr/bin/sha256sum','/bin/sha256sum']){
      if(!await permitted(cmd,[DEST]))continue
      try{const r=await client.callRead<{type?:unknown}>('file','lstat',{path:cmd});if(r.type==='file'||r.type==='symlink')return cmd}
      catch(e){if(!(e instanceof ApiError)||e.kind!=='not-found')throw e}
    }
    throw new ApiError('permission','没有可验证的路由器 SHA256 工具')
  }
  async function verify(expected:string,size:number){
    const st=await stat()
    if(st.type!=='file'||st.size!==size)invalid('暂存文件类型或大小变化')
    const cmd=await sumCommand()
    if((await checked(cmd,[DEST],30000)).trim().split(/\s+/)[0]!==expected)invalid('路由器固件摘要不一致')
    if(!await client.checkAccess('ubus','system','validate_firmware_image'))throw new ApiError('permission','缺少原生固件校验权限')
    const v=firmwareValidation(await client.callWrite('system','validate_firmware_image',{path:DEST},{timeout:60000}))
    await checked('/sbin/sysupgrade',['--test',DEST],60000)
    return v
  }
  const same=(sid:NonNullable<ApiClient['currentSession']>,signal?:AbortSignal)=>{
    if(client.currentSession!==sid||signal?.aborted)throw new ApiError('aborted','会话已改变或操作取消，需核对暂存')
  }
  async function canReset(){
    if(!await permitted('/sbin/firstboot',['-r','-y']))return false
    const read=async(path:string)=>{
      if(!await client.checkAccess('file',path,'read'))return ''
      try{const r=await client.callRead<{data?:unknown}>('file','read',{path});return typeof r.data==='string'?r.data:''}catch(e){if(e instanceof ApiError&&e.kind==='not-found')return '';throw e}
    }
    const [mtd,mounts]=await Promise.all([read('/proc/mtd'),read('/proc/mounts')])
    return resetSupported(mtd,mounts)
  }
  return {
    digest,
    async prepare(file:Blob,expected:string,signal?:AbortSignal):Promise<FirmwarePrepared>{
      if(!validFirmwareDigest(expected)||await digest(file)!==expected)invalid('文件 SHA256 与发布方提供的摘要不一致')
      return tx.guardUpdate(async()=>{
        const sid=await guard()
        if(!await client.checkAccess('cgi-io','upload','write')||!await client.checkAccess('file',DEST,'write')||!await permitted('/sbin/sysupgrade',['--test',DEST])||
          !await client.checkAccess('ubus','system','validate_firmware_image'))throw new ApiError('permission','缺少原生固件上传或校验权限')
        await sumCommand()
        if(!await absent())invalid('已有固件暂存，请使用原生页面核对，禁止覆盖')
        const info=await client.callRead<{memory?:{available?:unknown;free?:unknown}}>('system','info')
        const mem=info.memory?.available??info.memory?.free
        if(typeof mem!=='number'||!Number.isFinite(mem)||mem<file.size+32*1024*1024)invalid('无法确认路由器有足够的内存暂存固件')
        same(sid,signal)
        const fd=new FormData();fd.append('sessionid',sid.sid);fd.append('filename',DEST);fd.append('filedata',file,'mywrt-firmware.bin')
        const r=await fetch('/cgi-bin/cgi-upload',{method:'POST',body:fd,cache:'no-store',credentials:'omit',redirect:'error',signal})
        if(!r.ok)invalid('固件上传失败')
        const reply=await r.json() as {failure?:unknown;size?:unknown;sha256sum?:unknown}
        if(reply.failure||Number(reply.size)!==file.size||reply.sha256sum!==expected)invalid('固件上传摘要或大小不一致')
        same(sid,signal)
        const v=await verify(expected,file.size)
        same(sid,signal)
        return {sha256:expected,size:file.size,keepAllowed:v.keepAllowed}
      })
    },
    async flash(prepared:FirmwarePrepared,keep:boolean,confirmation:string){
      if(confirmation!=='FLASH'||typeof keep!=='boolean'||!validFirmwareDigest(prepared.sha256)||!Number.isSafeInteger(prepared.size)||prepared.size<=0||prepared.size>MAX_IMAGE)invalid('缺少明确刷写确认')
      return tx.guardUpdate(async()=>{
        const sid=await guard(),v=await verify(prepared.sha256,prepared.size)
        if(keep&&!v.keepAllowed)invalid('当前固件不允许保留配置')
        const args=keep?[DEST]:['-n',DEST]
        if(!await permitted('/sbin/sysupgrade',args))throw new ApiError('permission','缺少原生刷写权限')
        if(!noChanges(await client.callRead('uci','changes')))invalid('存在其他未提交配置')
        same(sid)
        // Do not retry or force. sysupgrade may terminate the connection
        // before replying. Caller must not treat a reply as boot success.
        await checked('/sbin/sysupgrade',args,30000)
      })
    },
    canReset,
    async reset(confirmation:string){
      if(confirmation!=='RESET')invalid('缺少明确恢复出厂确认')
      return tx.guardUpdate(async()=>{
        const sid=await guard()
        if(!await canReset())throw new ApiError('unsupported','未检测到原生支持恢复出厂的 rootfs_data/overlay')
        same(sid)
        await checked('/sbin/firstboot',['-r','-y'],30000)
      })
    }
  }
}
