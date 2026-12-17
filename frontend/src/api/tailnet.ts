import type {ApiClient} from './client'
import {ApiError} from './errors'
import {configPermissions,exactDeltas,noChanges,uciValues,type UciTransaction} from './uci-transaction'
const obj=(v:unknown):Record<string,unknown>|null=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:null
const str=(v:unknown,max=128)=>typeof v==='string'&&v.length<=max&&!/[\x00-\x1f\x7f]/.test(v)?v:''
const bool=(v:unknown)=>typeof v==='boolean'?v:null
const ips=(v:unknown)=>Array.isArray(v)?v.filter((x):x is string=>typeof x==='string'&&x.length<=45&&/^[0-9a-fA-F:.]+$/.test(x)).slice(0,16):[]
const num=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0?v:null
export function parseTailnetStatus(raw:unknown){
  const s=obj(raw)
  const state=str(s?.BackendState,32)
  if(!s||!['NoState','NeedsLogin','NeedsMachineAuth','Stopped','Starting','Running','InUseOtherUser'].includes(state))throw new ApiError('invalid','Tailscale 状态格式不受支持')
  const peer=obj(s.Peer),all=Object.values(peer??{})
  const nodes=all.slice(0,256).flatMap(v=>{
    const p=obj(v)
    if(!p)return []
    return [{name:str(p.HostName)||str(p.DNSName),os:str(p.OS,32),ips:ips(p.TailscaleIPs),online:bool(p.Online),active:bool(p.Active),rx:num(p.RxBytes),tx:num(p.TxBytes),exitNode:bool(p.ExitNode)}]
  })
  const net=obj(s.CurrentTailnet),exit=obj(s.ExitNodeStatus)
  return {state,version:str(s.Version,160),ips:ips(s.TailscaleIPs),magicDns:bool(net?.MagicDNSEnabled),healthCount:Array.isArray(s.Health)?s.Health.length:null,
    exitOnline:exit?bool(exit.Online):null,nodes,total:all.length,truncated:all.length>256}
}
export function validTailnetSettings(port:string,mode:string,stdout:boolean,stderr:boolean){
  return /^\d{1,5}$/.test(port)&&Number(port)>=1024&&Number(port)<=65535&&['nftables','iptables'].includes(mode)&&typeof stdout==='boolean'&&typeof stderr==='boolean'
}
export function createTailnetApi(client:ApiClient,tx:UciTransaction){
  const read=async()=>uciValues(await client.callRead('uci','get',{config:'tailscale',type:'settings'}))
  return {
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
    async status(signal?:AbortSignal){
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
  }
}
