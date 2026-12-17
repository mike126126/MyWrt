import type {ApiClient} from './client'
import {ApiError} from './errors'
import {ipv4Dns} from './network-config'
export interface ConnectionRow {
  family:'ipv4'|'ipv6';protocol:string;source:string;destination:string;
  sourcePort:number|null;destinationPort:number|null;bytes:number|null;packets:number|null;timeout:number|null
}
const MAX_ROWS=4096
const count=(v:unknown):number|null=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0?v:null
const port=(v:unknown):number|null=>{const n=count(v);return n!==null&&n<=65535?n:null}
function ip(v:unknown):v is string{
  return typeof v==='string'&&v.length<=45&&(ipv4Dns(v)||/^[0-9a-fA-F:.]+$/.test(v)&&v.includes(':'))
}
export function parseConnections(raw:unknown,address:string){
  if(!ipv4Dns(address))throw new ApiError('invalid','需要有效的当前设备 IPv4 地址')
  const all=(raw as {result?:unknown}|null)?.result
  if(!Array.isArray(all)||all.length>MAX_ROWS)throw new ApiError('invalid','连接表过大或响应格式异常')
  const rows:ConnectionRow[]=[]
  let omitted=0
  for(const item of all){
    if(!item||typeof item!=='object'||(item.layer3!=='ipv4'&&item.layer3!=='ipv6')||
       !ip(item.src)||!ip(item.dst)||typeof item.layer4!=='string'||!/^[A-Za-z0-9_-]{1,20}$/.test(item.layer4)){
      omitted++;continue
    }
    if(item.layer3!=='ipv4'||(item.src!==address&&item.dst!==address))continue
    rows.push({family:item.layer3,protocol:item.layer4,source:item.src,destination:item.dst,
      sourcePort:port(item.sport),destinationPort:port(item.dport),bytes:count(item.bytes),packets:count(item.packets),timeout:count(item.timeout)})
  }
  rows.sort((a,b)=>(b.bytes??-1)-(a.bytes??-1))
  return {rows:rows.slice(0,200),matched:rows.length,scanned:all.length,omitted,truncated:rows.length>200}
}
export function createConnectionsApi(client:ApiClient){
  return {
    async forDevice(address:string,signal?:AbortSignal){
      if(!ipv4Dns(address)||!client.isAuthenticated||client.mode!=='router')throw new ApiError('invalid','需要真实路由器中的有效 IPv4 设备')
      const sid=client.currentSession
      if(!await client.checkAccess('ubus','luci','getConntrackList'))throw new ApiError('permission','缺少原生连接表读取权限')
      const totals=await client.callRead<{count?:unknown}>('mywrt','connection_counts',{},{signal})
      const total=count(totals.count)
      // Do not fetch the entire native connection table on a busy router.
      if(total===null||total>MAX_ROWS)throw new ApiError('unsupported','当前连接表无法确认大小或超过 4096 项，请使用原生诊断页面')
      if(client.currentSession!==sid||signal?.aborted)throw new ApiError('aborted','请求已取消')
      const result=await client.callRead('luci','getConntrackList',{},{signal,timeout:12000})
      return parseConnections(result,address)
    }
  }
}
