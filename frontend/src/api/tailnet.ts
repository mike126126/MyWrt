import type {ApiClient} from './client'
import {ApiError} from './errors'
import {configPermissions,exactDeltas,noChanges,uciValues,type UciTransaction} from './uci-transaction'
import {parseLanSubnet} from './network-config'
import {ipv4Network} from './routing-config'
const obj=(v:unknown):Record<string,unknown>|null=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:null
const str=(v:unknown,max=128)=>typeof v==='string'&&v.length<=max&&!/[\x00-\x1f\x7f]/.test(v)?v:''
const bool=(v:unknown)=>typeof v==='boolean'?v:null
const ips=(v:unknown)=>Array.isArray(v)?v.filter((x):x is string=>typeof x==='string'&&x.length<=45&&/^[0-9a-fA-F:.]+$/.test(x)).slice(0,16):[]
const num=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0?v:null
function tailnetV4(v:unknown):v is string{
  if(typeof v!=='string'||!/^\d{1,3}(\.\d{1,3}){3}$/.test(v))return false
  const a=v.split('.').map(Number)
  return a.every((n,i)=>n>=0&&n<=255&&String(n)===v.split('.')[i])&&a[0]===100&&a[1]!>=64&&a[1]!<=127
}
export function exitNodeArgs(target:string){
  if(target!==''&&!tailnetV4(target))throw new ApiError('invalid','仅支持已知 Tailnet IPv4 出口节点')
  return ['set','--exit-node='+target]
}
export function routePrefs(raw:unknown){
  const s=obj(raw),items=s?.AdvertiseRoutes
  if(!s||typeof s.RouteAll!=='boolean'||(items!==null&&(!Array.isArray(items)||items.length>64)))throw new ApiError('unsupported','Tailscale 路由配置格式未知')
  const routes=items===null?[]:items as unknown[]
  const valid=(v:unknown):v is string=>{
    if(typeof v!=='string'||v.length>64)return false
    if(v==='0.0.0.0/0'||ipv4Network(v))return true
    const m=v.match(/^([0-9a-fA-F:]+)\/(0|[1-9]\d{0,2})$/)
    if(!m||!m[1]!.includes(':')||Number(m[2])>128)return false
    try{new URL('http://['+m[1]+']/');return true}catch{return false}
  }
  if(!routes.every(valid)||new Set(routes).size!==routes.length)throw new ApiError('unsupported','Tailscale 路由列表格式未知')
  return {accept:s.RouteAll,routes:[...routes].sort()}
}
export function lanRouteArgs(current:string[],lan:string,enable:boolean){
  if(!ipv4Network(lan)||typeof enable!=='boolean'||current.includes(lan)===enable)throw new ApiError('invalid','LAN 路由无效或没有变化')
  const defaults:string[]=current.filter(r=>r==='0.0.0.0/0'||r==='::/0')
  const other=current.filter(r=>!defaults.includes(r)&&r!==lan)
  if(other.length||!(defaults.length===0||defaults.length===2))throw new ApiError('unsupported','存在其他子网或非标准出口广告，保留原生编辑')
  return ['set','--advertise-routes='+(enable?lan:''),'--advertise-exit-node='+String(defaults.length===2)]
}
export function parseTailnetStatus(raw:unknown){
  const s=obj(raw)
  const state=str(s?.BackendState,32)
  if(!s||!['NoState','NeedsLogin','NeedsMachineAuth','Stopped','Starting','Running','InUseOtherUser'].includes(state))throw new ApiError('invalid','Tailscale 状态格式不受支持')
  const peer=obj(s.Peer),all=Object.values(peer??{})
  const nodes=all.slice(0,256).flatMap(v=>{
    const p=obj(v)
    if(!p)return []
    return [{name:str(p.HostName)||str(p.DNSName),os:str(p.OS,32),ips:ips(p.TailscaleIPs),online:bool(p.Online),active:bool(p.Active),rx:num(p.RxBytes),tx:num(p.TxBytes),exitNode:bool(p.ExitNode),exitOption:bool(p.ExitNodeOption),exitIp:ips(p.TailscaleIPs).find(tailnetV4)??''}]
  })
  const net=obj(s.CurrentTailnet),exit=obj(s.ExitNodeStatus)
  return {state,version:str(s.Version,160),ips:ips(s.TailscaleIPs),magicDns:bool(net?.MagicDNSEnabled),healthCount:Array.isArray(s.Health)?s.Health.length:null,
    exitOnline:exit?bool(exit.Online):null,exitSelected:!!exit,nodes,total:all.length,truncated:all.length>256}
}
export function validTailnetSettings(port:string,mode:string,stdout:boolean,stderr:boolean){
  return /^\d{1,5}$/.test(port)&&Number(port)>=1024&&Number(port)<=65535&&['nftables','iptables'].includes(mode)&&typeof stdout==='boolean'&&typeof stderr==='boolean'
}
export function createTailnetApi(client:ApiClient,tx:UciTransaction){
  const read=async()=>uciValues(await client.callRead('uci','get',{config:'tailscale',type:'settings'}))
  async function cliPath(args:string[]){
    if(!await client.checkAccess('ubus','file','exec'))throw new ApiError('permission','缺少原生执行权限')
    for(const path of ['/usr/sbin/tailscale','/usr/bin/tailscale']){
      if(!await client.checkAccess('file',[path,...args].join(' '),'exec')&&!await client.checkAccess('file',path,'exec'))continue
      try{const r=await client.callRead<{type?:string}>('file','lstat',{path});if(r.type==='file'||r.type==='symlink')return path}catch(e){if(!(e instanceof ApiError)||e.kind!=='not-found')throw e}
    }
    throw new ApiError('permission','未找到具备原生权限的 Tailscale 命令')
  }
  async function status(signal?:AbortSignal){
      const command='/usr/sbin/tailscale'
      // Only fixed native CLI command. Do not read state/auth URL/key fields.
      if(!await client.checkAccess('ubus','file','exec'))throw new ApiError('permission','缺少原生执行权限')
      const paths=[command,'/usr/bin/tailscale']
      for(const path of paths){
        if(!await client.checkAccess('file',path,'exec'))continue
        try{
          const raw=await client.callWrite<{code?:unknown;stdout?:unknown}>('file','exec',{command:path,params:['status','--json']},{signal,timeout:12000})
          if(raw.code!==0||typeof raw.stdout!=='string'||raw.stdout.length>524288)throw new ApiError('invalid','Tailscale 状态命令失败或结果过大')
          let json:unknown
          try{json=JSON.parse(raw.stdout)}catch{throw new ApiError('invalid','Tailscale 状态 JSON 无效')}
          return parseTailnetStatus(json)
        }catch(e){if(!(e instanceof ApiError)||e.kind!=='not-found')throw e}
      }
      throw new ApiError('unsupported','Tailscale CLI 不可用或缺少权限')
  }
  async function preferences(){
    const args=['debug','prefs'],path=await cliPath(args)
    // LocalAPI GetPrefs returns sanitized preferences. Project only route fields;
    // do not store, log or expose raw preference JSON.
    const r=await client.callWrite<{code?:unknown;stdout?:unknown}>('file','exec',{command:path,params:args},{timeout:12000})
    if(r.code!==0||typeof r.stdout!=='string'||r.stdout.length>131072)throw new ApiError('unsupported','无法读取本机路由配置')
    let parsed:unknown
    try{parsed=JSON.parse(r.stdout)}catch{throw new ApiError('invalid','路由配置格式无效')}
    return routePrefs(parsed)
  }
  async function routeSettings(){
    const prefs=await preferences()
    const lan=parseLanSubnet(uciValues(await client.callRead('uci','get',{config:'network',type:'interface'})).lan)
    const ip=(v:number)=>[24,16,8,0].map(n=>Math.floor(v/2**n)%256).join('.')
    const subnet=lan?ip(lan.base)+'/'+lan.prefix:''
    const defaults:string[]=prefs.routes.filter(r=>r==='0.0.0.0/0'||r==='::/0')
    return {...prefs,subnet,advertised:!!subnet&&prefs.routes.includes(subnet),canAdvertise:!!subnet&&prefs.routes.every(r=>r===subnet||defaults.includes(r))&&(defaults.length===0||defaults.length===2)}
  }
  return {
    routeSettings,
    async changeRoutes(before:Awaited<ReturnType<typeof routeSettings>>,kind:'accept'|'advertise',next:boolean){
      if(typeof next!=='boolean'||!['accept','advertise'].includes(kind))throw new ApiError('invalid','路由操作无效')
      return tx.guardUpdate(async()=>{
        const sid=client.currentSession
        if(!sid||!client.isAuthenticated||client.mode!=='router')throw new ApiError('auth','需要真实路由器登录')
        const update=await client.callRead<Record<string,unknown>>('mywrt.update','status')
        if(update.ok===false||!['idle','completed','failed','cancelled','rolled-back'].includes(String(update.state))||!noChanges(await client.callRead('uci','changes')))throw new ApiError('invalid','存在软件包操作或未提交配置')
        if((await status()).state!=='Running')throw new ApiError('invalid','Tailscale 未运行')
        const current=await routeSettings()
        if(JSON.stringify(current)!==JSON.stringify(before))throw new ApiError('invalid','路由配置已变化，请重新读取')
        const args=kind==='accept'?['set','--accept-routes='+String(next)]:lanRouteArgs(current.routes,current.subnet,next)
        if(kind==='accept'&&next===current.accept||kind==='advertise'&&!current.canAdvertise)throw new ApiError('invalid','没有变化或子网不支持专用编辑')
        const path=await cliPath(args)
        if(client.currentSession!==sid)throw new ApiError('auth','会话已改变')
        const r=await client.callWrite<{code?:unknown}>('file','exec',{command:path,params:args},{timeout:20000})
        if(r.code!==0||client.currentSession!==sid)throw new ApiError('invalid','路由请求结果不明确，请勿重复执行')
        const expected=kind==='accept'?current.routes:next?[...current.routes,current.subnet].sort():current.routes.filter(v=>v!==current.subnet)
        const after=await routeSettings()
        if(client.currentSession!==sid||after.accept!==(kind==='accept'?next:current.accept)||JSON.stringify(after.routes)!==JSON.stringify(expected))throw new ApiError('invalid','未核对路由配置，请通过备用管理连接检查')
      })
    },
    async settings(){
      const s=(await read()).settings
      if(!s||s['.type']!=='settings')throw new ApiError('unsupported','未识别到标准 Tailscale 配置')
      return {port:str(s.port)||'41641',mode:str(s.fw_mode)||'nftables',stdout:s.log_stdout!=='0',stderr:s.log_stderr!=='0',canWrite:await configPermissions(client,'tailscale',['set'])}
    },
    async saveSettings(port:string,mode:string,stdout:boolean,stderr:boolean){
      return tx.run(async()=>{
        if(!validTailnetSettings(port,mode,stdout,stderr))throw new ApiError('invalid','UDP 端口、模式或日志开关无效')
        const s=(await read()).settings
        if(!s||s['.type']!=='settings'||['port','fw_mode','log_stdout','log_stderr'].some(k=>s[k]!==undefined&&typeof s[k]!=='string'))throw new ApiError('unsupported','非标准 Tailscale 设置')
        const values={port:String(Number(port)),fw_mode:mode,log_stdout:stdout?'1':'0',log_stderr:stderr?'1':'0'}
        const delta=Object.entries(values).filter(([k,v])=>s[k]!==v)
        if(!delta.length)throw new ApiError('invalid','没有配置变化')
        return {config:'tailscale',verifyType:'settings',method:'set',args:{section:'settings',values:Object.fromEntries(delta)},label:'Tailscale 服务设置',
          matches:raw=>exactDeltas(raw,'tailscale',delta.map(([k,v])=>['set','settings',k,v])),
          verify:rows=>rows.settings?.['.type']==='settings'&&Object.entries(values).every(([k,v])=>rows.settings?.[k]===v)}
      })
    },
    async restart(){
      return tx.guardUpdate(async()=>{
        const sid=client.currentSession
        if(!sid||!client.isAuthenticated||client.mode!=='router')throw new ApiError('auth','需要真实路由器登录')
        if(!await client.checkAccess('ubus','rc','init')||!await client.checkAccess('ubus','rc','list'))throw new ApiError('permission','缺少原生服务权限')
        const status=await client.callRead<Record<string,unknown>>('mywrt.update','status')
        if(status.ok===false||!['idle','completed','failed','cancelled','rolled-back'].includes(String(status.state))||!noChanges(await client.callRead('uci','changes')))throw new ApiError('invalid','存在软件包操作或未提交配置')
        const before=await client.callRead<Record<string,{running?:unknown}>>('rc','list',{name:'tailscale',skip_running_check:false})
        if(before.tailscale?.running!==true||client.currentSession!==sid)throw new ApiError('invalid','未确认服务处于运行状态')
        await client.callWrite('rc','init',{name:'tailscale',action:'restart'},{timeout:20000})
        const after=await client.callRead<Record<string,{running?:unknown}>>('rc','list',{name:'tailscale',skip_running_check:false})
        if(after.tailscale?.running!==true||client.currentSession!==sid)throw new ApiError('invalid','重启后未确认服务运行，请通过备用管理入口核对')
      })
    },
    status,
    async setExitNode(target:string,before:string){
      const args=exitNodeArgs(target)
      return tx.guardUpdate(async()=>{
        const sid=client.currentSession
        if(!sid||!client.isAuthenticated||client.mode!=='router')throw new ApiError('auth','需要真实路由器登录')
        const update=await client.callRead<Record<string,unknown>>('mywrt.update','status')
        if(update.ok===false||!['idle','completed','failed','cancelled','rolled-back'].includes(String(update.state))||!noChanges(await client.callRead('uci','changes')))throw new ApiError('invalid','存在软件包操作或未提交配置')
        const current=await status()
        const selected=current.nodes.filter(n=>n.exitNode===true)
        if(current.state!=='Running'||current.truncated||selected.length>1||current.exitSelected!==!!selected.length||(selected[0]?.exitIp??'')!==before||target===before)throw new ApiError('invalid','当前出口节点状态已变化或无法核对')
        if(target&&current.nodes.filter(n=>n.exitIp===target&&n.exitOption===true&&n.online===true).length!==1)throw new ApiError('invalid','目标不是唯一在线可用出口节点')
        const path=await cliPath(args)
        if(client.currentSession!==sid)throw new ApiError('auth','会话已改变')
        const r=await client.callWrite<{code?:unknown}>('file','exec',{command:path,params:args},{timeout:20000})
        if(r.code!==0||client.currentSession!==sid)throw new ApiError('invalid','出口节点请求结果不明确，请勿重复执行')
        const after=await status(),active=after.nodes.filter(n=>n.exitNode===true)
        if(after.truncated||after.state!=='Running'||after.exitSelected!==!!target||active.length!==(target?1:0)||(active[0]?.exitIp??'')!==target)throw new ApiError('invalid','未核对出口节点，请通过备用管理连接检查')
      })
    }
  }
}
