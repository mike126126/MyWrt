import type {ApiClient} from './client'
import {ApiError} from './errors'
import {noChanges,type UciTransaction} from './uci-transaction'
const TOOL='/usr/libexec/package-manager-call'
export const OPTIONAL_TOOLS=['vnstat2','nlbwmon','iperf3'] as const
export type OptionalTool=typeof OPTIONAL_TOOLS[number]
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
export function packageCommand(action:'update'|'install',name?:OptionalTool){
  if(action==='update'&&name===undefined)return TOOL+' update'
  if(action==='install'&&name!==undefined&&OPTIONAL_TOOLS.includes(name))return TOOL+' install '+name
  throw new ApiError('invalid','仅允许固定可选工具及索引更新')
}
async function boundedJson(res:Response){
  if(!res.ok||!res.body)throw new ApiError('server','原生软件包接口未成功响应')
  const reader=res.body.getReader(),decoder=new TextDecoder();let size=0,text=''
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>524288)throw new ApiError('invalid','软件包输出过大，请在原生管理核对');text+=decoder.decode(value,{stream:true})}text+=decoder.decode();return JSON.parse(text) as {code?:unknown}}
  finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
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
    async market(){const rows=await installed();return {rows:await Promise.all(rows.map(async r=>({...r,canInstall:await allowed(packageCommand('install',r.name))}))),canUpdate:await allowed(packageCommand('update'))}},
    async feeds(){
      const all=await Promise.all(FEEDS.map(async path=>{
        if(!await client.checkAccess('file',path,'read'))return null
        try{
          const raw=await client.callRead<{data?:unknown}>('file','read',{path})
          return typeof raw.data==='string'?{path,hosts:feedHosts(raw.data)}:null
        }catch(e){if(e instanceof ApiError&&['not-found','permission','unsupported'].includes(e.kind))return null;throw e}
      }))
      return {rows:all.filter(r=>r!==null),canUpdate:await allowed(packageCommand('update'))}
    },
    async execute(action:'update'|'install',name?:OptionalTool){
      const command=packageCommand(action,name)
      return tx.guardUpdate(async()=>{
        const sid=client.currentSession
        if(!sid||!client.isAuthenticated||client.mode!=='router')throw new ApiError('auth','需要真实路由器登录')
        if(!await allowed(command))throw new ApiError('permission','缺少原生软件包权限')
        const status=await client.callRead<Record<string,unknown>>('mywrt.update','status')
        if(status.ok===false||!['idle','completed','failed','cancelled','rolled-back'].includes(String(status.state))||!noChanges(await client.callRead('uci','changes')))throw new ApiError('invalid','存在软件包操作或未提交配置')
        if(action==='install'&&(await installed()).some(r=>r.name===name&&r.installed))throw new ApiError('invalid','工具已安装，不自动升级')
        if(client.currentSession!==sid)throw new ApiError('auth','会话已改变')
        const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),180000)
        try{
          const res=await fetch('/cgi-bin/cgi-exec',{method:'POST',body:new URLSearchParams({sessionid:sid.sid,command,stderr:'0'}),cache:'no-store',credentials:'omit',redirect:'error',signal:ctrl.signal})
          const result=await boundedJson(res)
          if(result.code!==0||client.currentSession!==sid)throw new ApiError('invalid','原生软件包操作未核对成功，请勿重复执行')
          const after=await installed()
          if(action==='install'&&!after.some(r=>r.name===name&&r.installed))throw new ApiError('invalid','原生响应成功但未核对到已安装工具')
          return after
        }finally{clearTimeout(timer)}
      })
    }
  }
}
