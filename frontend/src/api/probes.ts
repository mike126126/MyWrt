import type {ApiClient} from './client'
import {ApiError} from './errors'
import {validHost} from './local-settings'
import {ipv4Dns} from './network-config'
export type ProbeKind='ping'|'trace'|'lookup'
export function probeArgs(kind:ProbeKind,input:string){
  const target=input.trim().replace(/\.$/,'')
  if(!validHost(target)||(/^[0-9.]+$/.test(target)&&!ipv4Dns(target)))throw new ApiError('invalid','仅支持有效域名或 IPv4 地址')
  switch(kind){
    case 'ping':return {paths:['/bin/ping','/usr/bin/ping'],params:['-4','-c','3','-W','1',target]}
    case 'trace':return {paths:['/bin/traceroute','/usr/bin/traceroute'],params:['-4','-q','1','-w','1','-n','-m','10',target]}
    case 'lookup':return {paths:['/usr/bin/nslookup'],params:[target]}
    default:throw new ApiError('invalid','无效诊断类型')
  }
}
export function createProbeApi(client:ApiClient){
  return {
    async run(kind:ProbeKind,target:string,signal?:AbortSignal){
      const session=client.currentSession
      if(!session||!client.isAuthenticated||client.mode!=='router')throw new ApiError('auth','需要登录真实路由器')
      const plan=probeArgs(kind,target)
      if(!await client.checkAccess('ubus','file','exec'))throw new ApiError('permission','缺少原生 LuCI 诊断权限')
      for(const command of plan.paths){
        if(!await client.checkAccess('file',command,'exec'))continue
        if(client.currentSession!==session||signal?.aborted)throw new ApiError('aborted','请求已取消')
        try{
          // Native rpcd executes the fixed binary directly with argv, not a shell.
          // No arbitrary flags, executable, env or repeated probes on timeout.
          const result=await client.callWrite<{code?:unknown;stdout?:unknown;stderr?:unknown}>('file','exec',{command,params:plan.params},{signal,timeout:20000})
          if(typeof result.code!=='number'||!Number.isInteger(result.code))throw new ApiError('invalid','诊断返回无效退出状态')
          return {code:result.code,stdout:typeof result.stdout==='string'?result.stdout.slice(0,32768):'',stderr:typeof result.stderr==='string'?result.stderr.slice(0,8192):''}
        }catch(e){if(!(e instanceof ApiError)||e.kind!=='not-found')throw e}
      }
      throw new ApiError('unsupported','诊断工具不可用或缺少原生权限')
    }
  }
}
