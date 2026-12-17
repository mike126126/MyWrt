import type {ApiClient} from './client'
import {ApiError} from './errors'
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
export function createTailnetApi(client:ApiClient){
  return {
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
