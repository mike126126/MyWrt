import type {ApiClient} from './client'
import {ApiError} from './errors'
import {safeFilePath,safeFileName,patchedCgiIo,HARBOR_UPLOAD_LIMIT,HARBOR_DOWNLOAD_LIMIT} from './router-files'
import {noChanges,type UciTransaction} from './uci-transaction'
type Stat={type?:string;uid?:number;mode?:number;size?:number;inode?:number;mtime?:number;ctime?:number}
const LIMIT=65536
const maxName=180
export function mutableMountPath(path:string):boolean{
  return safeFilePath(path)&&path.startsWith('/mnt/')&&path.split('/').slice(1).every(s=>s.length<=maxName)
}
export function trustedDirectory(s:Stat):boolean{
  return s.type==='directory'&&s.uid===0&&typeof s.mode==='number'&&Number.isInteger(s.mode)&&(s.mode&0o022)===0
}
export function regularRootFile(s:Stat,limit=LIMIT):boolean{
  return s.type==='file'&&s.uid===0&&typeof s.mode==='number'&&(s.mode&0o7022)===0&&
    typeof s.size==='number'&&Number.isSafeInteger(s.size)&&s.size>=0&&s.size<=limit
}
const sameStat=(a:Stat,b:Stat)=>['inode','mtime','ctime'].every(k=>typeof a[k as keyof Stat]==='number'&&Number.isSafeInteger(a[k as keyof Stat]))&&
  ['type','uid','mode','size','inode','mtime','ctime'].every(k=>a[k as keyof Stat]===b[k as keyof Stat])
const encode=(bytes:Uint8Array)=>{if(bytes.length>LIMIT)throw new ApiError('invalid','文件超过 64 KiB');let s='';for(const b of bytes)s+=String.fromCharCode(b);return btoa(s)}
const invalid=(m:string):never=>{throw new ApiError('invalid',m)}
export function createHarborMutationApi(client:ApiClient,tx:UciTransaction){
  const stat=(path:string)=>client.callRead<Stat>('file','lstat',{path})
  async function missing(path:string):Promise<boolean>{
    try{await stat(path);return false}catch(e){if(e instanceof ApiError&&e.kind==='not-found')return true;throw e}
  }
  const parent=(path:string)=>path.slice(0,path.lastIndexOf('/'))
  async function directory(path:string){
    if(!mutableMountPath(path))invalid('只允许在 /mnt 下的已挂载子目录操作，不允许修改 /mnt 根目录')
    let part=''
    for(const name of path.split('/').slice(1)){
      part+='/'+name
      if(!trustedDirectory(await stat(part)))invalid('目录必须由 root 所有、不可被其他用户写入，且不得为符号链接')
    }
  }
  function child(dir:string,name:string){
    if(!safeFileName(name)||name.length>maxName||name.startsWith('.mywrt-tmp-'))invalid('无效文件名或保留名称')
    const path=dir+'/'+name
    if(!mutableMountPath(path))invalid('超出挂载目录范围')
    return path
  }
  async function access(path:string,perm:'write'|'read'|'list'){
    if(!await client.checkAccess('file',path,perm))throw new ApiError('permission','缺少原生文件 '+perm+' 权限')
  }
  async function executable(paths:string[]):Promise<string>{
    if(!await client.checkAccess('ubus','file','exec'))throw new ApiError('permission','缺少原生 file.exec 权限')
    for(const command of paths){
      if(await client.checkAccess('file',command,'exec')){
        try{const v=await stat(command);if(v.type==='file'||v.type==='symlink')return command}catch(e){if(!(e instanceof ApiError)||e.kind!=='not-found')throw e}
      }
    }
    throw new ApiError('permission','工具不存在或当前原生 ACL 未授权：'+paths[0])
  }
  async function execute(command:string,params:string[]){
    const res=await client.callWrite<{code?:number;stdout?:string;stderr?:string}>('file','exec',{command,params},{timeout:15000})
    if(res.code!==0)throw new ApiError('invalid','原生文件工具未返回成功，操作结果需重新核对')
    return res.stdout??''
  }
  async function readBytes(path:string){
    const r=await client.callRead<{data?:unknown}>('file','read',{path,base64:true})
    if(typeof r.data!=='string'||r.data.length>90000)invalid('文件内容无效或过大')
    return r.data as string
  }
  async function mutate<T>(fn:(same:()=>void)=>Promise<T>){
    return tx.guardUpdate(async()=>{
      const session=client.currentSession
      if(!session||!client.isAuthenticated||client.mode!=='router')throw new ApiError('auth','需要真实路由器登录')
      const same=()=>{if(client.currentSession!==session)throw new ApiError('auth','会话已改变，需重新核对结果')}
      const update=await client.callRead<Record<string,unknown>>('mywrt.update','status')
      if(update.ok===false||!['idle','completed','failed','cancelled','rolled-back'].includes(String(update.state))||
        !noChanges(await client.callRead('uci','changes')))invalid('存在软件包操作或未提交配置')
      same()
      return fn(same)
    })
  }
  return {
    async canModify(dir:string){
      try{await directory(dir);await access(dir,'write');return true}catch(e){
        if(e instanceof ApiError&&['permission','invalid','not-found','unsupported'].includes(e.kind))return false
        throw e
      }
    },
    async largeUploadAllowed(dir:string){return await this.canModify(dir)&&!!globalThis.crypto?.subtle&&await client.checkAccess('cgi-io','upload','write')&&patchedCgiIo(await client.callRead('mywrt','packages'))},
    async uploadLarge(dir:string,name:string,file:Blob){
      if(file.size<=LIMIT||file.size>HARBOR_UPLOAD_LIMIT||!globalThis.crypto?.subtle)invalid('大文件上传仅支持受信任 HTTPS 下 64 KiB–8 MiB 文件')
      const dest=child(dir,name)
      return mutate(async same=>{
        const sid=client.currentSession
        if(!sid||!await this.largeUploadAllowed(dir))throw new ApiError('permission','缺少已核对的原生上传能力')
        await directory(dir);await access(dest,'write');await access(dest,'read')
        if(!await missing(dest))invalid('文件已存在，不覆盖')
        const mktemp=await executable(['/bin/mktemp','/usr/bin/mktemp']),mv=await executable(['/bin/mv','/usr/bin/mv']),sum=await executable(['/usr/bin/sha256sum','/bin/sha256sum'])
        const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('')
        same()
        const tmp=(await execute(mktemp,[dir+'/.mywrt-tmp-XXXXXX'])).trim()
        if(parent(tmp)!==dir||!/^\\.mywrt-tmp-[A-Za-z0-9]{6}$/.test(tmp.slice(dir.length+1)))invalid('临时文件路径异常')
        const ts=await stat(tmp)
        if(!regularRootFile(ts)||ts.size!==0||(ts.mode!&0o777)!==0o600)invalid('临时文件不符合安全条件')
        await access(tmp,'write');await access(tmp,'read');same()
        const data=new FormData();data.append('sessionid',sid.sid);data.append('filename',tmp);data.append('filedata',file,'mywrt-upload.bin')
        const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),120000)
        try{
          const res=await fetch('/cgi-bin/cgi-upload',{method:'POST',body:data,cache:'no-store',credentials:'omit',redirect:'error',signal:ctrl.signal})
          if(!res.ok)invalid('上传失败，请检查暂存文件')
          const raw=await res.text()
          if(raw.length>65536)invalid('原生上传响应过大')
          const reply=JSON.parse(raw) as {failure?:unknown;size?:unknown;sha256sum?:unknown}
          if(reply.failure||Number(reply.size)!==file.size||reply.sha256sum!==digest)invalid('上传摘要或大小不匹配')
        }finally{clearTimeout(timer)}
        same();await directory(dir)
        const uploaded=await stat(tmp)
        if(!regularRootFile(uploaded,HARBOR_UPLOAD_LIMIT)||uploaded.size!==file.size||(uploaded.mode!&0o777)!==0o600||(await execute(sum,[tmp])).trim().split(/\\s+/)[0]!==digest||!await missing(dest))invalid('暂存校验失败或目标已存在')
        same();await execute(mv,['-n','-T','--',tmp,dest]);same()
        const final=await stat(dest)
        if(!await missing(tmp)||!regularRootFile(final,HARBOR_UPLOAD_LIMIT)||final.size!==file.size||(await execute(sum,[dest])).trim().split(/\\s+/)[0]!==digest)invalid('未核对最终文件，请勿重复上传')
        return true
      })
    },
    async save(dir:string,name:string,bytes:Uint8Array,original?:string){
      const encoded=encode(bytes),dest=child(dir,name)
      const previous=original===undefined?undefined:encode(new TextEncoder().encode(original))
      return mutate(async same=>{
        await directory(dir);await access(dir,'write');await access(dest,'write');await access(dest,'read')
        if(!await client.checkAccess('ubus','file','write'))throw new ApiError('permission','缺少原生文件写入权限')
        const mktemp=await executable(['/bin/mktemp','/usr/bin/mktemp'])
        const mv=await executable(['/bin/mv','/usr/bin/mv'])
        let old:Stat|undefined
        if(previous===undefined){if(!await missing(dest))invalid('文件已存在，不覆盖')}
        else{
          old=await stat(dest)
          if(!regularRootFile(old)||await readBytes(dest)!==previous)invalid('原文件已变化或不支持安全编辑')
        }
        same()
        // mktemp atomically creates a fresh 0600 file. Only the root-owned
        // directory and explicit native ACL permit writes, never raw dest truncation.
        const template=dir+'/.mywrt-tmp-XXXXXX'
        const tmp=(await execute(mktemp,[template])).trim()
        if(parent(tmp)!==dir||!/^\.mywrt-tmp-[A-Za-z0-9]{6}$/.test(tmp.slice(dir.length+1)))invalid('临时文件路径异常，不继续操作')
        const ts=await stat(tmp)
        if(!regularRootFile(ts)||ts.size!==0||(ts.mode!&0o777)!==0o600)invalid('临时文件不符合安全条件')
        await access(tmp,'write');await access(tmp,'read')
        same()
        await client.callWrite('file','write',{path:tmp,data:encoded,base64:true,mode:384},{timeout:15000})
        if(await readBytes(tmp)!==encoded)invalid('临时文件校验失败，未覆盖目标')
        await directory(dir)
        if(old){if(!sameStat(old,await stat(dest))||await readBytes(dest)!==previous)invalid('原文件已变化，未覆盖')}
        else if(!await missing(dest))invalid('目标已存在，未覆盖')
        same()
        // -T prevents interpreting an unexpected directory as destination;
        // -n protects new uploads. Fail closed if the local tool lacks flags.
        await execute(mv,[...(old?[]:['-n']),'-T','--',tmp,dest])
        same()
        if(!await missing(tmp)||await readBytes(dest)!==encoded)invalid('无法核对最终文件，请重新读取目录')
        return true
      })
    },
    async mkdir(dir:string,name:string){
      const dest=child(dir,name)
      return mutate(async same=>{
        await directory(dir);await access(dir,'write');await access(dest,'write')
        if(!await missing(dest))invalid('名称已存在')
        const cmd=await executable(['/bin/mkdir','/usr/bin/mkdir'])
        same();await execute(cmd,['-m','700','--',dest]);same()
        if(!trustedDirectory(await stat(dest)))invalid('无法确认目录创建结果')
        return true
      })
    },
    async rename(dir:string,from:string,to:string){
      const src=child(dir,from),dest=child(dir,to)
      if(src===dest)invalid('名称无变化')
      return mutate(async same=>{
        await directory(dir);await access(dir,'write');await access(src,'write');await access(dest,'write')
        const old=await stat(src)
        if(!regularRootFile(old,HARBOR_DOWNLOAD_LIMIT)&&!trustedDirectory(old))invalid('只支持普通小文件或 root 所有的安全目录')
        if(!await missing(dest))invalid('目标名称已存在')
        const cmd=await executable(['/bin/mv','/usr/bin/mv'])
        same();await execute(cmd,['-n','-T','--',src,dest]);same()
        const next=await stat(dest)
        if(!await missing(src)||typeof old.inode!=='number'||next.inode!==old.inode||next.type!==old.type)invalid('无法确认重命名结果')
        return true
      })
    },
    async remove(dir:string,name:string){
      const dest=child(dir,name)
      return mutate(async same=>{
        await directory(dir);await access(dir,'write');await access(dest,'write')
        const old=await stat(dest)
        const isDir=trustedDirectory(old)
        if(!isDir&&!regularRootFile(old,HARBOR_DOWNLOAD_LIMIT))invalid('只允许移除普通小文件或空目录，不支持递归删除')
        const cmd=await executable(isDir?['/bin/rmdir','/usr/bin/rmdir']:['/bin/rm','/usr/bin/rm'])
        if(!sameStat(old,await stat(dest)))invalid('目标已变化')
        same();await execute(cmd,['--',dest]);same()
        if(!await missing(dest))invalid('无法确认删除结果')
        return true
      })
    }
  }
}
