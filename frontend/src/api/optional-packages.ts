import type {ApiClient} from './client'
import {ApiError} from './errors'
import {noChanges,type UciTransaction} from './uci-transaction'
const TOOL='/usr/libexec/package-manager-call'
export const OPTIONAL_TOOLS=['vnstat2','nlbwmon','iperf3'] as const
export type OptionalTool=typeof OPTIONAL_TOOLS[number]
export type PackageAction='update'|'install'|'remove'|'upgrade'
const FEEDS=['/etc/apk/repositories','/etc/apk/repositories.d/distfeeds.list','/etc/apk/repositories.d/customfeeds.list','/etc/opkg.conf','/etc/opkg/distfeeds.conf','/etc/opkg/customfeeds.conf'] as const
export function packageInventory(raw:unknown){
  if(!raw||typeof raw!=='object')throw new ApiError('invalid','无法读取软件包清单')
  const data=raw as {package_manager?:unknown;packages?:unknown}
  if(!['apk','opkg'].includes(String(data.package_manager))||!Array.isArray(data.packages)||data.packages.length>20000)
    throw new ApiError('unsupported','软件包清单不可用或超出显示范围')
  const rows=new Map<string,{name:string;version:string}>()
  for(const item of data.packages){
    if(!item||typeof item!=='object')throw new ApiError('invalid','软件包清单格式无效')
    const {name,version}=item as {name?:unknown;version?:unknown}
    if(typeof name!=='string'||!/^[A-Za-z0-9][A-Za-z0-9+_.-]{0,254}$/.test(name)||typeof version!=='string'||version.length>256||/[\x00-\x1f\x7f]/.test(version))
      throw new ApiError('invalid','软件包名称或版本格式无效')
    if(rows.has(name)&&rows.get(name)?.version!==version)throw new ApiError('invalid','发现重复软件包版本')
    rows.set(name,{name,version})
  }
  return {manager:String(data.package_manager),rows:[...rows.values()].sort((a,b)=>a.name.localeCompare(b.name))}
}
export function searchInventory(rows:ReturnType<typeof packageInventory>['rows'],query:string,page:number,pageSize=30){
  const q=query.trim().toLowerCase().slice(0,256)
  const found=rows.filter(r=>!q||r.name.toLowerCase().includes(q)||r.version.toLowerCase().includes(q))
  const size=Number.isInteger(pageSize)&&pageSize>=1&&pageSize<=100?pageSize:30
  const pages=Math.max(1,Math.ceil(found.length/size))
  const current=Math.min(pages,Math.max(1,Number.isSafeInteger(page)?page:1))
  return {rows:found.slice((current-1)*size,current*size),count:found.length,page:current,pages}
}
export function feedHosts(text:string){
  if(text.length>65536)throw new ApiError('invalid','软件源配置过大')
  const hosts=new Set<string>()
  for(const l of text.split(/\r?\n/)){
    const s=l.trim();if(!s||s.startsWith('#'))continue
    for(const t of s.split(/\s+/)){
      try{const u=new URL(t);if(['https:','http:'].includes(u.protocol)&&u.hostname)hosts.add(u.protocol+'//'+u.host)}catch{/* ignore non-URLs */}
    }
  }
  return [...hosts].sort()
}
const CUSTOM_FEEDS=['/etc/apk/repositories.d/customfeeds.list','/etc/opkg/customfeeds.conf'] as const
type CustomFeed=typeof CUSTOM_FEEDS[number]
export function feedUrl(value:string){
  if(typeof value!=='string'||value.length>512||/[\s\x00-\x1f\x7f\\]/.test(value)||!/^https:\/\//.test(value))throw new ApiError('invalid','软件源必须是无认证信息的 HTTPS URL')
  let u:URL
  try{u=new URL(value)}catch{throw new ApiError('invalid','软件源 URL 无效')}
  if(!u.hostname||u.username||u.password||u.search||u.hash||u.href!==value&&u.href!==value+'/')throw new ApiError('invalid','软件源不允许认证、查询参数或片段')
  return value
}
export function appendCustomFeed(raw:string,path:string,url:string,name:string){
  if(!CUSTOM_FEEDS.includes(path as CustomFeed)||raw.length>65536||raw.includes('\0'))throw new ApiError('invalid','不支持修改该软件源文件')
  const value=feedUrl(url),apk=path===CUSTOM_FEEDS[0]
  if(!apk&&!/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,39}$/.test(name))throw new ApiError('invalid','软件源名称无效')
  const lines=raw.split(/\r?\n/).filter(v=>v.trim()&&!v.trimStart().startsWith('#'))
  if(lines.some(l=>l.split(/\s+/).some(t=>t.replace(/\/$/,'')===value.replace(/\/$/,''))))throw new ApiError('invalid','该软件源已存在')
  if(!apk&&lines.some(l=>l.trim().split(/\s+/)[1]===name))throw new ApiError('invalid','软件源名称重复')
  return raw+(raw&&!raw.endsWith('\n')?'\n':'')+(apk?value:'src/gz '+name+' '+value)+'\n'
}
export function editableFeeds(raw:string,path:string){
  if(!CUSTOM_FEEDS.includes(path as CustomFeed)||raw.length>65536||raw.includes('\0'))return []
  const apk=path===CUSTOM_FEEDS[0]
  return raw.split('\n').flatMap((line,i)=>{
    const disabled=line.startsWith('# mywrt-disabled ')
    const value=disabled?line.slice('# mywrt-disabled '.length):line
    const match=apk?value.match(/^(https:\/\/\S+)$/):value.match(/^src\/gz ([A-Za-z0-9_][A-Za-z0-9_.-]{0,39}) (https:\/\/\S+)$/)
    if(!match)return []
    const url=match[apk?1:2]!
    try{feedUrl(url)}catch{return []}
    return [{line:i+1,name:apk?'APK':match[1]!,host:new URL(url).origin,disabled}]
  })
}
export function editCustomFeed(raw:string,path:string,line:number,action:'replace'|'disable'|'enable'|'delete',url=''){
  if(!Number.isInteger(line)||!['replace','disable','enable','delete'].includes(action))throw new ApiError('invalid','无效软件源操作')
  const item=editableFeeds(raw,path).find(r=>r.line===line)
  if(!item)throw new ApiError('unsupported','仅编辑标准自定义 HTTPS 源')
  const lines=raw.split('\n'),old=lines[line-1]!
  if(action==='delete'&&item.disabled)lines.splice(line-1,1)
  else if(action==='disable'&&!item.disabled)lines[line-1]='# mywrt-disabled '+old
  else if(action==='enable'&&item.disabled)lines[line-1]=old.slice('# mywrt-disabled '.length)
  else if(action==='replace'){
    const value=feedUrl(url),apk=path===CUSTOM_FEEDS[0]
    lines[line-1]=(item.disabled?'# mywrt-disabled ':'')+(apk?value:'src/gz '+item.name+' '+value)
  }else throw new ApiError('invalid','状态没有变化')
  const candidate=lines.join('\n')
  if(candidate===raw)throw new ApiError('invalid','软件源没有变化')
  if(action!=='disable'&&action!=='delete'){
    const enabled=lines.filter(l=>l.trim()&&!l.trimStart().startsWith('#'))
    const selected=lines[line-1]!.replace(/^# mywrt-disabled /,'')
    const url=selected.split(/\s+/).at(-1)!
    if(enabled.filter(l=>l.split(/\s+/).some(v=>v.replace(/\/$/,'')===url.replace(/\/$/,''))).length>(item.disabled&&action==='replace'?0:1))throw new ApiError('invalid','软件源地址重复')
    if(path===CUSTOM_FEEDS[1]&&enabled.filter(l=>l.trim().split(/\s+/)[1]===item.name).length>(item.disabled&&action==='replace'?0:1))throw new ApiError('invalid','软件源名称重复')
  }
  return candidate
}
async function feedRevision(raw:string){
  if(!globalThis.crypto?.subtle)return ''
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw))),b=>b.toString(16).padStart(2,'0')).join('')
}
export function catalogPackageCommand(action:'install'|'upgrade'|'remove',name:string){
  if(!['install','upgrade','remove'].includes(action))throw new ApiError('invalid','软件包操作无效')
  if(typeof name!=='string'||!/^[A-Za-z0-9][A-Za-z0-9+_.-]{0,127}$/.test(name)||/^(?:kernel|kmod-|lib[a-zA-Z0-9_.+-]*|base-files$|busybox$|netifd(?:$|-)|dnsmasq(?:$|-)|odhcp[a-z]*(?:$|-)|uhttpd(?:$|-)|dropbear(?:$|-)|luci-base$|ucode(?:$|-)|fstools(?:$|-)|block-mount$|procd(?:$|-)|ubus(?:$|-)|uci(?:$|-)|rpcd(?:$|-)|firewall[34]?$|nftables(?:$|-)|mywrt(?:$|-)|luci-theme-mywrt$|apk(?:$|-)|opkg(?:$|-))/.test(name))throw new ApiError('invalid','核心系统包或不支持的软件包名称')
  return TOOL+' '+action+' '+name
}
export function catalogInstallCommand(name:string){return catalogPackageCommand('install',name)}
export function packageCommand(action:PackageAction,name?:OptionalTool){
  if(action==='update'&&name===undefined)return TOOL+' update'
  if(['install','remove','upgrade'].includes(action)&&name!==undefined&&OPTIONAL_TOOLS.includes(name))return TOOL+' '+action+' '+name
  throw new ApiError('invalid','仅允许固定可选工具及索引更新')
}
async function boundedText(res:Response,max=524288){
  if(!res.ok||!res.body)throw new ApiError('server','原生软件包接口未成功响应')
  const reader=res.body.getReader(),decoder=new TextDecoder();let size=0,text=''
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max)throw new ApiError('invalid','软件包输出过大，请在原生管理核对');text+=decoder.decode(value,{stream:true})}text+=decoder.decode();return text}
  finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
}
export function availablePackages(raw:string,manager:string){
  if(raw.length>8*1024*1024)throw new ApiError('invalid','软件源索引超出容量')
  let entries:unknown[]
  if(manager==='apk'){
    let json:unknown
    try{json=JSON.parse(raw)}catch{throw new ApiError('invalid','APK 软件索引格式无效')}
    if(!Array.isArray(json))throw new ApiError('invalid','APK 软件索引不是列表')
    entries=json
  }else if(manager==='opkg'){
    entries=raw.split(/\r?\n\r?\n/).filter(s=>s.trim()).map(block=>({name:block.match(/^Package:[ \t]*([^\r\n]+)$/m)?.[1]?.trim(),version:block.match(/^Version:[ \t]*([^\r\n]+)$/m)?.[1]?.trim()}))
  }else throw new ApiError('unsupported','未知软件包管理器')
  if(entries.length>30000)throw new ApiError('invalid','软件源索引条目过多')
  const seen=new Map<string,{name:string;version:string}>()
  for(const e of entries){
    if(!e||typeof e!=='object')throw new ApiError('invalid','软件源条目无效')
    const {name,version}=e as {name?:unknown;version?:unknown}
    if(typeof name!=='string'||!/^[A-Za-z0-9][A-Za-z0-9+_.-]{0,254}$/.test(name)||typeof version!=='string'||!version||version.length>256||/[\x00-\x1f\x7f]/.test(version))throw new ApiError('invalid','软件源名称或版本无效')
    seen.set(name+'\n'+version,{name,version})
  }
  return [...seen.values()].sort((a,b)=>a.name.localeCompare(b.name)||a.version.localeCompare(b.version))
}
export function createOptionalPackagesApi(client:ApiClient,tx:UciTransaction){
  async function installed(){
    const r=await client.callRead<{packages?:{name?:string;version?:string}[]}>('mywrt','packages')
    if(!Array.isArray(r.packages))throw new ApiError('invalid','无法读取已安装软件')
    return OPTIONAL_TOOLS.map(name=>{const p=r.packages!.find(p=>p.name===name);return {name,installed:!!p,version:p?.version??''}})
  }
  async function allowed(command:string){return await client.checkAccess('cgi-io','exec','read')&&await client.checkAccess('file',command,'exec')}
  return {
    async inventory(){return packageInventory(await client.callRead('mywrt','packages'))},
    async catalog(){
      const sid=client.currentSession,command=TOOL+' list-available'
      if(!sid||!client.isAuthenticated||client.mode!=='router'||!await allowed(command))throw new ApiError('permission','缺少原生软件源查询权限')
      const {manager}=packageInventory(await client.callRead('mywrt','packages'))
      const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),60000)
      try{
        if(client.currentSession!==sid)throw new ApiError('auth','会话已改变')
        const res=await fetch('/cgi-bin/cgi-exec',{method:'POST',body:new URLSearchParams({sessionid:sid.sid,command,stderr:'0'}),cache:'no-store',credentials:'omit',redirect:'error',signal:ctrl.signal})
        const raw=await boundedText(res,8*1024*1024)
        if(client.currentSession!==sid)throw new ApiError('auth','会话已改变')
        return {manager,rows:availablePackages(raw,manager)}
      }finally{clearTimeout(timer)}
    },
    async market(){const rows=await installed();return {rows:await Promise.all(rows.map(async r=>({...r,canInstall:await allowed(packageCommand('install',r.name)),canRemove:r.installed&&await allowed(packageCommand('remove',r.name)),canUpgrade:r.installed&&await allowed(packageCommand('upgrade',r.name))}))),canUpdate:await allowed(packageCommand('update')),canCatalog:await allowed(TOOL+' list-available')}},
    async feeds(){
      const all=await Promise.all(FEEDS.map(async path=>{
        if(!await client.checkAccess('file',path,'read'))return null
        try{
          const raw=await client.callRead<{data?:unknown}>('file','read',{path})
          return typeof raw.data==='string'?{path,hosts:feedHosts(raw.data),editable:editableFeeds(raw.data,path),revision:await feedRevision(raw.data),canAppend:CUSTOM_FEEDS.includes(path as CustomFeed)&&await client.checkAccess('file',path,'write')&&await client.checkAccess('ubus','file','write')}:null
        }catch(e){if(e instanceof ApiError&&['not-found','permission','unsupported'].includes(e.kind))return null;throw e}
      }))
      return {rows:all.filter(r=>r!==null),canUpdate:await allowed(packageCommand('update'))}
    },
    async appendFeed(path:string,revision:string,url:string,name:string,edit?:{line:number;action:'replace'|'disable'|'enable'|'delete'}){
      return tx.guardUpdate(async()=>{
        const sid=client.currentSession
        if(!sid||!client.isAuthenticated||client.mode!=='router'||!globalThis.crypto?.subtle||!CUSTOM_FEEDS.includes(path as CustomFeed)||!/^[0-9a-f]{64}$/.test(revision))throw new ApiError('invalid','需要真实 HTTPS 管理会话及现有自定义软件源')
        const state=await client.callRead<Record<string,unknown>>('mywrt.update','status')
        if(state.ok===false||!['idle','completed','failed','cancelled','rolled-back'].includes(String(state.state))||!noChanges(await client.callRead('uci','changes')))throw new ApiError('invalid','存在更新或未提交配置')
        if(!await client.checkAccess('file',path,'read')||!await client.checkAccess('file',path,'write')||!await client.checkAccess('ubus','file','write'))throw new ApiError('permission','缺少原生软件源权限')
        const st=await client.callRead<{type?:string;uid?:number;mode?:number}>('file','lstat',{path})
        if(st.type!=='file'||st.uid!==0||typeof st.mode!=='number'||(st.mode&0o7022)!==0)throw new ApiError('invalid','软件源不是安全普通文件')
        const read=async()=>{const r=await client.callRead<{data?:unknown}>('file','read',{path});if(typeof r.data!=='string')throw new ApiError('invalid','无法读取软件源');return r.data}
        const before=await read()
        if(await feedRevision(before)!==revision)throw new ApiError('invalid','软件源已变化，请重新读取')
        const next=edit?editCustomFeed(before,path,edit.line,edit.action,url):appendCustomFeed(before,path,url,name)
        if(await read()!==before||client.currentSession!==sid)throw new ApiError('invalid','软件源或会话已变化')
        await client.callWrite('file','write',{path,data:next},{timeout:15000})
        if(await read()!==next||client.currentSession!==sid)throw new ApiError('invalid','写入结果不明确，请核对原生页面')
      })
    },
    async installCatalog(name:string,version:string,action:'install'|'upgrade'|'remove'='install'){
      const command=catalogPackageCommand(action,name)
      return tx.guardUpdate(async()=>{
        const sid=client.currentSession
        if(!sid||!client.isAuthenticated||client.mode!=='router'||!await allowed(command))throw new ApiError('permission','缺少原生安装权限')
        const state=await client.callRead<Record<string,unknown>>('mywrt.update','status')
        if(state.ok===false||!['idle','completed','failed','cancelled','rolled-back'].includes(String(state.state))||!noChanges(await client.callRead('uci','changes')))throw new ApiError('invalid','存在更新或未提交配置')
        const before=await this.inventory()
        const installed=before.rows.find(r=>r.name===name)
        if(action==='install'&&installed||action!=='install'&&(!installed||installed.version!==version))throw new ApiError('invalid','安装状态或版本已变化')
        let expected=version
        if(action!=='remove'){
          const catalog=await this.catalog(),versions=catalog.rows.filter(r=>r.name===name)
          if(versions.length!==1||action==='install'&&versions[0]?.version!==version)throw new ApiError('invalid','软件源存在多个版本或索引已变化，请使用原生管理')
          expected=versions[0]!.version
        }
        if(action!=='install'){
          for(const service of name==='vnstat2'?['vnstat','vnstatd']:name==='nlbwmon'?['nlbwmon']:[name]){
            const services=await client.callRead<Record<string,{running?:unknown}>>('rc','list',{name:service,skip_running_check:false})
            if(Object.hasOwn(services,service)&&services[service]?.running!==false)throw new ApiError('invalid','请先停止对应服务')
          }
        }
        if(client.currentSession!==sid)throw new ApiError('auth','会话已改变')
        const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),180000)
        try{
          const res=await fetch('/cgi-bin/cgi-exec',{method:'POST',body:new URLSearchParams({sessionid:sid.sid,command,stderr:'0'}),cache:'no-store',credentials:'omit',redirect:'error',signal:ctrl.signal})
          const result=JSON.parse(await boundedText(res)) as {code?:unknown}
          if(result.code!==0||client.currentSession!==sid)throw new ApiError('invalid','安装结果不明确，请勿重复执行')
          const after=await this.inventory()
          if(action==='remove'?after.rows.some(r=>r.name===name):after.rows.find(r=>r.name===name)?.version!==expected)throw new ApiError('invalid','原生安装版本未核对，请检查软件清单')
          return after
        }finally{clearTimeout(timer)}
      })
    },
    async execute(action:PackageAction,name?:OptionalTool){
      const command=packageCommand(action,name)
      return tx.guardUpdate(async()=>{
        const sid=client.currentSession
        if(!sid||!client.isAuthenticated||client.mode!=='router')throw new ApiError('auth','需要真实路由器登录')
        if(!await allowed(command))throw new ApiError('permission','缺少原生软件包权限')
        const status=await client.callRead<Record<string,unknown>>('mywrt.update','status')
        if(status.ok===false||!['idle','completed','failed','cancelled','rolled-back'].includes(String(status.state))||!noChanges(await client.callRead('uci','changes')))throw new ApiError('invalid','存在软件包操作或未提交配置')
        const before=await installed()
        if(action==='install'&&before.some(r=>r.name===name&&r.installed))throw new ApiError('invalid','工具已安装，不自动升级')
        if((action==='remove'||action==='upgrade')&&!before.some(r=>r.name===name&&r.installed))throw new ApiError('invalid','工具尚未安装')
        if(action==='remove'||action==='upgrade'){
          const services=name==='vnstat2'?['vnstat','vnstatd']:name==='nlbwmon'?['nlbwmon']:[]
          for(const service of services){
            const r=await client.callRead<Record<string,{running?:unknown}>>('rc','list',{name:service,skip_running_check:false})
            if(Object.hasOwn(r,service)&&r[service]?.running!==false)throw new ApiError('invalid','请先停止对应计量服务')
          }
        }
        if(client.currentSession!==sid)throw new ApiError('auth','会话已改变')
        const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),180000)
        try{
          const res=await fetch('/cgi-bin/cgi-exec',{method:'POST',body:new URLSearchParams({sessionid:sid.sid,command,stderr:'0'}),cache:'no-store',credentials:'omit',redirect:'error',signal:ctrl.signal})
          const result=JSON.parse(await boundedText(res)) as {code?:unknown}
          if(result.code!==0||client.currentSession!==sid)throw new ApiError('invalid','原生软件包操作未核对成功，请勿重复执行')
          const after=await installed()
          if((action==='install'||action==='upgrade')&&!after.some(r=>r.name===name&&r.installed))throw new ApiError('invalid','原生响应成功但未核对到已安装工具')
          if(action==='remove'&&after.some(r=>r.name===name&&r.installed))throw new ApiError('invalid','原生响应成功但工具仍在清单中')
          return after
        }finally{clearTimeout(timer)}
      })
    }
  }
}
